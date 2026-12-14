import { armBoundedTimeout, checkScan, createPrologueError, scanInput, type ExactRef, type PatternExecutor } from "../../kernel/core/index.js";

/**
 * A command left running in the background, as the session that started it sees it.
 *
 * The Host runs the process; this registry keeps what the session needs to know about it: that it exists, whether it
 * is still going, how it ended. It is what an agent waits on instead of asking again and again ("still running?"),
 * and it outlives the process: after a restart a command that was running is recorded as cut off, not as finished.
 */
export type BackgroundTaskState =
  | "running"
  /** Exited with 0. */
  | "succeeded"
  /** Exited with another code, or could not be followed to its end. */
  | "failed"
  /** Stopped on purpose: by the agent, the person, or the end of the run that owned it. */
  | "stopped"
  /** The process that ran it is gone (a restart): how it ended is not known. */
  | "interrupted";

export interface BackgroundTask {
  /** The handle the model was given; the Host's command id. */
  readonly id: string;
  readonly session: ExactRef<"session">;
  /** The run that started it. */
  readonly run?: ExactRef<"run">;
  /** The command, as the person approved it. */
  readonly summary: string;
  readonly state: BackgroundTaskState;
  readonly exitCode?: number;
  readonly startedAtMs: number;
  readonly endedAtMs?: number;
}

export type BackgroundEvent =
  | { readonly type: "started"; readonly task: BackgroundTask }
  | { readonly type: "ended"; readonly task: BackgroundTask };

/** What the Host already offers for a background command. */
export interface BackgroundHost {
  wait(commandId: string): Promise<{ readonly exitCode: number | undefined; readonly cancelled: boolean; readonly timedOut: boolean }>;
  read(commandId: string, cursor?: number, stderrCursor?: number): Promise<CommandProgress & {
    readonly stdout: string;
    readonly stderr: string;
    readonly exitCode: number | undefined;
    readonly truncated: boolean;
  }>;
  cancel(commandId: string): Promise<boolean>;
}

export interface BackgroundLimits {
  /**
   * A background command keeps running after the run that started it ends; it belongs to the session. Off: the run
   * stops it when it ends, as before.
   */
  readonly outliveRun: boolean;
  /** Optional application budget for starting and running commands in one session. Default Infinity. */
  readonly maxPerSession: number;
  /**
   * How much of a command's new output (stdout and stderr) one wait or look hands back, the latest kept (default 32,000
   * characters). Clamped like `maxPerSession`.
   */
  readonly maxWaitOutputChars?: number;
}

const DEFAULT_WAIT_OUTPUT_CHARS = 32_000;

export const DEFAULT_BACKGROUND_LIMITS: BackgroundLimits = Object.freeze({ outliveRun: false, maxPerSession: Infinity, maxWaitOutputChars: DEFAULT_WAIT_OUTPUT_CHARS });

/** Positive counts round down to at least one. Infinity removes the application limit. */
function atLeastOne(value: unknown, fallback: number): number {
  return typeof value === "number" && value > 0 ? Math.max(1, Math.floor(value)) : fallback;
}

export interface StoredBackgroundTask {
  readonly id: string;
  readonly session: ExactRef<"session">;
  readonly run?: ExactRef<"run">;
  readonly summary: string;
  readonly state: BackgroundTaskState;
  readonly exitCode?: number;
  readonly startedAtMs: number;
  readonly endedAtMs?: number;
}

export interface BackgroundRowStore {
  put(input: {
    readonly scope: { readonly kind: "global" };
    readonly id: string;
    readonly shape: number;
    readonly value: StoredBackgroundTask;
  }): Promise<unknown>;
  list(scope: { readonly kind: "global" }, options?: { readonly onUnreadable: () => void }):
    Promise<readonly { readonly id?: string; readonly value: StoredBackgroundTask }[]>;
}

function combine(stdout: string, stderr: string): string {
  return stdout && stderr && !stdout.endsWith("\n") ? stdout + "\n" + stderr : stdout + stderr;
}

/** Next raw byte offsets and bytes skipped since this reader's requested positions. */
export interface CommandProgress {
  readonly cursor: number;
  readonly stderrCursor: number;
  readonly done: boolean;
  readonly droppedBytes?: number;
  readonly stderrDroppedBytes?: number;
}

export type CommandObservation = CommandProgress & { readonly text: string; readonly matched?: string };

export function commandProgress(read: CommandProgress): CommandProgress {
  const { cursor, stderrCursor, done, droppedBytes = 0, stderrDroppedBytes = 0 } = read;
  return { cursor, stderrCursor, done, droppedBytes, stderrDroppedBytes };
}

export function describeCommandProgress(read: CommandProgress): string {
  return `cursor ${read.cursor} stderrCursor ${read.stderrCursor} droppedBytes ${read.droppedBytes ?? 0} stderrDroppedBytes ${read.stderrDroppedBytes ?? 0} done ${read.done}`;
}

/** What one or more commands did while an agent waited on them. */
export interface BackgroundWaitOutcome {
  readonly changed: readonly {
    readonly task: BackgroundTask;
    /** New output since the cursor it was waited from (bounded), when waiting for output. */
    readonly output?: CommandObservation;
  }[];
  readonly timedOut: boolean;
  /** The wait itself was stopped (the run was stopped or paused). */
  readonly interrupted: boolean;
}

export type AppBackground = Pick<BackgroundRegistry, "get" | "list" | "stop" | "wait" | "peek" | "subscribe">;

export function appBackground(owner: BackgroundRegistry, ready: () => void): AppBackground {
  return Object.freeze<AppBackground>({
    get: owner.get, list: owner.list, subscribe: owner.subscribe,
    async stop(id) { ready(); return owner.stop(id); },
    async peek(...args) { ready(); return owner.peek(...args); },
    async wait(request) { ready(); return owner.wait(request); },
  });
}

export interface BackgroundRegistry {
  /** Terminal reminders are taken by the owning Session or acknowledged by a wait carrying the exit. */
  takeEnded(session: string, options?: { readonly peek?: boolean }): readonly BackgroundTask[];
  waitForAgent(session: string, request: Parameters<BackgroundRegistry["wait"]>[0]): Promise<BackgroundWaitOutcome>;
  acknowledgeExit(session: string, id: string): void;
  /** Reserve a place before dispatch. Release once on failure or immediately before recording the handle. */
  admit(session: ExactRef<"session">, maximum?: number): () => void;
  /** A command the Host has started, followed from here to its end. */
  started(input: { readonly id: string; readonly session: ExactRef<"session">; readonly run?: ExactRef<"run">; readonly summary: string }, nowMs: number): BackgroundTask;
  get(id: string): BackgroundTask | undefined;
  list(filter?: { readonly session?: string; readonly running?: boolean }): readonly BackgroundTask[];
  /**
   * Wait, without a model call, until one of the commands ends (`exit`), or prints something new — matching `match`
   * when given (`output`). A command that has already ended answers at once.
   */
  wait(input: {
    readonly ids: readonly string[];
    readonly until: "exit" | "output";
    readonly match?: RegExp;
    /** Positions for one or all commands. With only stdout supplied, anchor stderr on the first look. */
    readonly maxWaitOutputChars?: number;
    readonly stderrCursors?: Readonly<Record<string, number>>;
    readonly stderrCursor?: number;
    readonly cursors?: Readonly<Record<string, number>>;
    readonly cursor?: number;
    readonly timeoutMs: number;
    readonly signal?: AbortSignal;
  }): Promise<BackgroundWaitOutcome>;
  /**
   * New output of a command since `cursor` (stdout) and `stderrCursor` (a stderr position an earlier look handed back; the start
   * when not given), whether it matches, for whoever checks without waiting. `stderrCursor` comes back for the next look.
   */
  peek(id: string, cursor: number, match?: RegExp, stderrCursor?: number, signal?: AbortSignal): Promise<CommandObservation | undefined>;
  stop(id: string): Promise<boolean>;
  subscribe(listener: (event: BackgroundEvent) => void): () => void;
  /** Commands recorded as running by a process that is gone are cut off; how they ended is not known. */
  hydrate(nowMs: number, onUnreadable?: () => void): Promise<void>;
  /**
   * The Runtime is closing: commands still running are cut off (recorded as interrupted), and their ids are handed
   * back so the Host can stop them; whatever they do after this is not an ending.
   */
  close(nowMs: number): readonly string[];
  flush(): Promise<void>;
}

/** How often a wait for output looks at what a command printed. Waiting for its end needs no looking. */
export const BACKGROUND_OUTPUT_POLL_MS = 500;

export function createBackgroundRegistry(input: {
  readonly patterns: PatternExecutor;
  readonly host: BackgroundHost;
  readonly now: () => Promise<number>;
  readonly limits?: BackgroundLimits;
  readonly store?: BackgroundRowStore;
}): BackgroundRegistry {
  const maxPerSession = atLeastOne(input.limits?.maxPerSession, DEFAULT_BACKGROUND_LIMITS.maxPerSession);
  const maxOutputChars = atLeastOne(input.limits?.maxWaitOutputChars, DEFAULT_WAIT_OUTPUT_CHARS);
  const held = new Map<string, BackgroundTask>();
  const unread = new Map<string, Map<string, BackgroundTask>>();
  const occupied = new Map<string, number>();
  function count(id: string, delta: 1 | -1): void {
    const total = (occupied.get(id) ?? 0) + delta;
    if (total > 0) occupied.set(id, total);
    else occupied.delete(id);
  }
  function remember(task: BackgroundTask): void {
    const prior = held.get(task.id);
    if (prior?.state === "running") count(prior.session.id, -1);
    if (task.state === "running") count(task.session.id, 1);
    held.set(task.id, task);
    if (task.state === "running") return;
    const notices = unread.get(task.session.id) ?? new Map<string, BackgroundTask>();
    notices.set(task.id, task);
    unread.set(task.session.id, notices);
  }
  const listeners = new Set<(event: BackgroundEvent) => void>();
  const scope = { kind: "global" } as const;
  interface WriteBatch {
    tail: Promise<void>;
    count: number;
    failed: boolean;
    firstError: unknown;
  }
  let writeTail: Promise<void> = Promise.resolve();
  const newBatch = (): WriteBatch => ({ tail: writeTail, count: 0, failed: false, firstError: undefined });
  let currentBatch: WriteBatch = newBatch();
  let inflightFlush: WriteBatch | undefined;
  const onClose = new Set<() => void>();
  let closing = false;
  const keep = (task: BackgroundTask): void => {
    const store = input.store;
    if (store === undefined) return;
    const batch = currentBatch;
    const id = task.id;
    const op = writeTail.then(() => store.put({ scope, id, shape: 1, value: { ...task } })).then(
      () => undefined,
      (error: unknown) => {
        if (!batch.failed) {
          batch.failed = true;
          batch.firstError = error;
        }
      },
    );
    writeTail = op;
    batch.tail = op;
    batch.count += 1;
  };
  const announce = (event: BackgroundEvent): void => {
    for (const listener of listeners) {
      try { listener(event); } catch { /* a listener's failure is its own */ }
    }
  };
  const end = async (id: string, receipt: { exitCode: number | undefined; cancelled: boolean; timedOut: boolean } | undefined): Promise<void> => {
    const task = held.get(id);
    if (task === undefined || task.state !== "running") return;
    let endedAtMs: number | undefined;
    try { endedAtMs = await input.now(); }
    catch { /* The Host's exit receipt remains authoritative without a timestamp. */ }
    // `await input.now()` 期间 `close()` 可能已将任务置为 `interrupted` 并广播，必须复查状态。
    const current = held.get(id);
    if (current !== task) return;
    const state: BackgroundTaskState = closing ? "interrupted"
      : receipt === undefined ? "failed"
      : receipt.cancelled || receipt.timedOut ? "stopped"
      : receipt.exitCode === 0 ? "succeeded" : "failed";
    const ended: BackgroundTask = Object.freeze({ ...current, state, ...(receipt?.exitCode === undefined ? {} : { exitCode: receipt.exitCode }), ...(endedAtMs !== undefined && { endedAtMs }) });
    remember(ended);
    keep(ended);
    announce({ type: "ended", task: ended });
  };
  const bounded = (text: string, limit = maxOutputChars): string => {
    if (text.length <= limit) return text;
    const start = text.length - limit;
    return "…" + text.slice(start + (/[\udc00-\udfff]/.test(text[start]!) ? 1 : 0));
  };
  const matchIn = async (text: string, match: RegExp | undefined, signal: AbortSignal, limit = maxOutputChars): Promise<string | undefined> => {
    if (!text) return undefined;
    if (!match) return "";
    const scan = input.patterns.open([match.source], signal, match.flags);
    try {
      const [first] = await scan.match(text, 1, Math.min(limit, text.length), true);
      return first?.text;
    } finally {
      await scan.close();
      checkScan(signal);
    }
  };

  return {
    admit(session, maximum) {
      if (closing) throw createPrologueError("RUNTIME_NOT_READY", "The background registry is closed.");
      const limit = atLeastOne(maximum, maxPerSession);
      const id = session.id;
      const total = occupied.get(id) ?? 0;
      if (total >= limit) {
        throw createPrologueError(
          "BACKGROUND_LIMIT",
          `This session already has ${String(total)} background commands starting or running (at most ${String(limit)}). Stop one with command-stop, or wait for one to end.`,
        );
      }
      count(id, 1);
      let reserved = true;
      return () => {
        if (!reserved) return;
        reserved = false;
        count(id, -1);
      };
    },

    started(one, nowMs) {
      if (closing) throw createPrologueError("RUNTIME_NOT_READY", "The background registry is closed.");
      const task: BackgroundTask = Object.freeze({ id: one.id, session: Object.freeze({ ...one.session }), ...(one.run === undefined ? {} : { run: Object.freeze({ ...one.run }) }), summary: one.summary, state: "running", startedAtMs: nowMs });
      remember(task);
      keep(task);
      announce({ type: "started", task });
      // Followed to its end by the Host's own wait: nothing looks at it in the meantime.
      void input.host.wait(one.id).then((receipt) => end(one.id, receipt), () => end(one.id, undefined));
      return task;
    },

    takeEnded(session, options) {
      const notices = unread.get(session);
      if (!notices) return [];
      if (!options?.peek) unread.delete(session);
      return [...notices.values()].sort((a, b) => a.startedAtMs - b.startedAtMs);
    },
    async waitForAgent(session, request) {
      const result = await this.wait(request);
      if (!request.signal?.aborted) for (const { task } of result.changed) {
        if (task.state !== "running") this.acknowledgeExit(session, task.id);
      }
      return result;
    },
    acknowledgeExit(session, id) {
      const notices = unread.get(session);
      if (notices?.delete(id) && notices.size === 0) unread.delete(session);
    },
    get(id) { return held.get(id); },

    list(filter) {
      return [...held.values()]
        .filter((task) => (filter?.session === undefined || task.session.id === filter.session) && (filter?.running === undefined || (task.state === "running") === filter.running))
        .sort((a, b) => a.startedAtMs - b.startedAtMs);
    },

    async wait(submitted) {
      const { signal, ...data } = submitted;
      const limit = atLeastOne(data.maxWaitOutputChars, maxOutputChars);
      const request = { ...structuredClone(data), signal };
      if (request.ids.length < 1) throw createPrologueError("TOOL_ARGUMENTS_INVALID", "Name at least one background command to wait on.");
      if (request.match !== undefined && !(request.match instanceof RegExp)) {
        throw createPrologueError("TOOL_ARGUMENTS_INVALID", "Expected a regular expression.");
      }
      for (const id of request.ids) {
        if (!held.has(id)) throw createPrologueError("TOOL_ARGUMENTS_INVALID", `There is no background command ${id}.`);
      }
      const ids = new Set(request.ids);
      const ended = (): BackgroundTask[] => Array.from(ids, id => held.get(id)!).filter(task => task.state !== "running");
      const stop = new AbortController();
      const active = AbortSignal.any([stop.signal, input.patterns.signal]);
      let settled = false;
      // What has already happened answers at once.
      const exited = ended();
      if (exited.length > 0 && request.until === "exit") return { changed: exited.map((task) => ({ task })), timedOut: false, interrupted: false };
      return new Promise<BackgroundWaitOutcome>((resolve, reject) => {
        const disarms = new Set<() => void>();
        const arm = (delayMs: number, fire: () => void): void => {
          let cancel: (() => void) | undefined;
          cancel = armBoundedTimeout(delayMs, () => {
            if (cancel !== undefined) disarms.delete(cancel);
            fire();
          });
          disarms.add(cancel);
        };
        const finish = (outcome: BackgroundWaitOutcome | undefined, failure?: unknown): void => {
          if (settled) return;
          settled = true;
          stop.abort();
          for (const disarm of disarms) disarm();
          disarms.clear();
          onClose.delete(release);
          unsubscribe();
          request.signal?.removeEventListener("abort", onAbort);
          if (outcome) resolve(outcome);
          else reject(failure);
        };
        const failed = (error: unknown): void => {
          if (active.aborted) release();
          else finish(undefined, error);
        };
        const release = (reason: "close" | "deadline" = "close") => {
          // Exit is authoritative even while a last output read is still pending.
          const changed = ended().map(task => ({ task }));
          finish({
            changed,
            timedOut: !changed.length && reason === "deadline",
            interrupted: !changed.length && reason === "close",
          });
        };
        const onAbort = (): void => finish({ changed: [], timedOut: false, interrupted: true });
        // Independent reads let any command satisfy the wait. One observer serializes
        // a command's timer and exit event, including the last read after it ends.
        const observers = new Map<string, () => void>();
        function observe(id: string): () => void {
          const from = request.cursors?.[id] ?? request.cursor;
          let cursor = from ?? 0;
          let stderrCursor = request.stderrCursors?.[id] ?? request.stderrCursor ?? (from === undefined ? 0 : Number.MAX_SAFE_INTEGER);
          let busy = false;
          let droppedBytes = 0, stderrDroppedBytes = 0;
          let stdoutTail = "", stderrTail = "";
          async function poll(): Promise<void> {
            while (!settled) {
              const wasRunning = held.get(id)!.state === "running";
              let read: Awaited<ReturnType<BackgroundHost["read"]>> | undefined;
              try { read = await scanInput(input.host.read(id, cursor, stderrCursor), active); }
              catch { checkScan(active); } // A command that is still running can be checked again.
              if (settled) return;
              if (read) {
                droppedBytes += read.droppedBytes ?? 0;
                stderrDroppedBytes += read.stderrDroppedBytes ?? 0;
                const fresh = combine(read.stdout, read.stderr);
                let text = fresh;
                if (request.match && text) {
                  if (read.droppedBytes) stdoutTail = "";
                  if (read.stderrDroppedBytes) stderrTail = "";
                  const out = read.stdout ? stdoutTail + read.stdout : "";
                  const err = read.stderr ? stderrTail + read.stderr : "";
                  if (out) stdoutTail = out.slice(out.lastIndexOf("\n") + 1);
                  if (err) stderrTail = err.slice(err.lastIndexOf("\n") + 1);
                  text = combine(out, err);
                }
                cursor = read.cursor;
                stderrCursor = read.stderrCursor;
                const matched = await matchIn(text, request.match, active, limit);
                if (settled) return;
                if (matched !== undefined) {
                  const output = { text: bounded(fresh, limit), cursor, stderrCursor, done: read.done, droppedBytes, stderrDroppedBytes, ...(request.match === undefined ? {} : { matched }) };
                  finish({ changed: [{ task: held.get(id)!, output }], timedOut: false, interrupted: false });
                  return;
                }
              }
              const task = held.get(id)!;
              if (task.state !== "running") {
                if (wasRunning && !read?.done) continue;
                finish({ changed: [{ task, ...(read && { output: { cursor, stderrCursor, done: read.done, droppedBytes, stderrDroppedBytes, text: bounded(combine(read.stdout, read.stderr), limit) } }) }], timedOut: false, interrupted: false });
              } else {
                busy = false;
                arm(BACKGROUND_OUTPUT_POLL_MS, look);
              }
              return;
            }
          }
          function look(): void {
            if (busy || settled) return;
            busy = true;
            void poll().catch(failed);
          }
          return look;
        }
        const listener = (event: BackgroundEvent): void => {
          if (event.type !== "ended" || !ids.has(event.task.id)) return;
          if (request.until === "exit" || closing) {
            finish({ changed: [{ task: event.task }], timedOut: false, interrupted: false });
          } else observers.get(event.task.id)?.();
        };
        listeners.add(listener);
        const unsubscribe = () => listeners.delete(listener);
        if (closing) { release(); return; }
        onClose.add(release);
        if (request.signal?.aborted) { onAbort(); return; }
        request.signal?.addEventListener("abort", onAbort);
        if (request.timeoutMs > 0) {
          arm(request.timeoutMs, () => release("deadline"));
        }
        if (request.until === "output") {
          for (const id of ids) observers.set(id, observe(id));
          for (const look of observers.values()) look();
        }
      });
    },

    async peek(id, cursor, match, stderrCursor, signal) {
      if (match !== undefined && !(match instanceof RegExp)) {
        throw createPrologueError("TOOL_ARGUMENTS_INVALID", "Expected a regular expression.");
      }
      const active = signal ? AbortSignal.any([signal, input.patterns.signal]) : input.patterns.signal;
      checkScan(active);
      if (!held.has(id)) return undefined;
      let read;
      try { read = await scanInput(input.host.read(id, cursor, stderrCursor), active); } catch { checkScan(active); return undefined; }
      const text = combine(read.stdout, read.stderr);
      const matched = await matchIn(text, match, active);
      return { text: bounded(text), ...commandProgress(read), ...(matched === undefined ? {} : { matched }) };
    },

    async stop(id) {
      const task = held.get(id);
      if (task === undefined) throw createPrologueError("TOOL_ARGUMENTS_INVALID", `There is no background command ${id}.`);
      if (task.state !== "running") return false;
      return input.host.cancel(id);
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    async hydrate(nowMs, onUnreadable) {
      if (input.store === undefined) return;
      for (const row of await input.store.list(scope, { onUnreadable: () => onUnreadable?.() })) {
        const value = row.value;
        if (!value || typeof value.id !== "string" || (row.id !== undefined && row.id !== value.id) ||
            value.session?.kind !== "session" || typeof value.session.id !== "string" ||
            (value.run !== undefined && (value.run?.kind !== "run" || typeof value.run.id !== "string")) ||
            !["running", "succeeded", "failed", "stopped", "interrupted"].includes(value.state)) {
          onUnreadable?.();
          continue;
        }
        // The process that ran it went with the one that recorded it running.
        const task: BackgroundTask = Object.freeze({ ...value, session: Object.freeze({ ...value.session }),
          ...(value.run ? { run: Object.freeze({ ...value.run }) } : {}),
          ...(value.state === "running" ? { state: "interrupted" as const, endedAtMs: nowMs } : {}) });
        remember(task);
        if (value.state === "running") keep(task);
      }
    },

    close(nowMs) {
      closing = true;
      const cut: string[] = [];
      for (const task of [...held.values()]) {
        if (task.state !== "running") continue;
        const ended: BackgroundTask = Object.freeze({ ...task, state: "interrupted", endedAtMs: nowMs });
        remember(ended);
        keep(ended);
        announce({ type: "ended", task: ended });
        cut.push(task.id);
      }
      // An already-ended command may still have a last output read stuck at the Host.
      for (const release of onClose) release();
      return cut;
    },

    async flush() {
      let target: WriteBatch | undefined;
      if (currentBatch.count > 0) {
        target = currentBatch;
        currentBatch = newBatch();
        inflightFlush = target;
      } else if (inflightFlush !== undefined) {
        target = inflightFlush;
      } else {
        return;
      }
      const cutoff = target.tail;
      try {
        await cutoff;
      } finally {
        if (inflightFlush === target) inflightFlush = undefined;
      }
      if (target.failed) {
        throw target.firstError;
      }
    },
  };
}
