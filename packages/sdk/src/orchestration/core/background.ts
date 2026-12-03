import { armBoundedTimeout, createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import { isSafeRegexSource } from "./safe-regex.js";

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
  read(commandId: string, cursor?: number): Promise<{
    readonly stdout: string;
    readonly stderr: string;
    readonly cursor: number;
    readonly done: boolean;
    readonly exitCode: number | undefined;
    readonly truncated: boolean;
    /** Bytes of stderr that slid out of the Host's window before this read; with it a stderr position stays exact. */
    readonly stderrDroppedBytes?: number;
  }>;
  cancel(commandId: string): Promise<boolean>;
}

export interface BackgroundLimits {
  /**
   * A background command keeps running after the run that started it ends; it belongs to the session. Off: the run
   * stops it when it ends, as before.
   */
  readonly outliveRun: boolean;
  /** Commands one session may have running at once (default 16). Not a finite positive number: the default; a fraction rounds down, to at least one. */
  readonly maxPerSession: number;
  /**
   * How much of a command's new output (stdout and stderr) one wait or look hands back, the latest kept (default 32,000
   * characters). Clamped like `maxPerSession`.
   */
  readonly maxWaitOutputChars?: number;
}

const DEFAULT_WAIT_OUTPUT_CHARS = 32_000;

export const DEFAULT_BACKGROUND_LIMITS: BackgroundLimits = Object.freeze({ outliveRun: false, maxPerSession: 16, maxWaitOutputChars: DEFAULT_WAIT_OUTPUT_CHARS });

/** A count from the App's config: a finite positive number, rounded down to at least one; anything else takes the default. */
function atLeastOne(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.max(1, Math.floor(value)) : fallback;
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
    readonly version: number;
    readonly shape: number;
    readonly value: StoredBackgroundTask;
  }): Promise<unknown>;
  list(scope: { readonly kind: "global" }): Promise<readonly { readonly value: StoredBackgroundTask }[]>;
}

/** What one or more commands did while an agent waited on them. */
export interface BackgroundWaitOutcome {
  readonly changed: readonly {
    readonly task: BackgroundTask;
    /** New output since the cursor it was waited from (bounded), when waiting for output. */
    readonly output?: { readonly text: string; readonly cursor: number; readonly matched?: string; readonly errCursor?: number };
  }[];
  readonly timedOut: boolean;
  /** The wait itself was stopped (the run was stopped or paused). */
  readonly interrupted: boolean;
}

export interface BackgroundRegistry {
  /** Refuse a new command when the session already has as many running as it may. */
  admit(session: ExactRef<"session">): void;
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
    /**
     * Where to look for new output from, per command, or for all; the start when not given. stderr has no cursor of its own
     * from the Host: given a stdout cursor, stderr counts from the moment of the call (what it held before is old); without
     * one, from the start too.
     */
    readonly cursors?: Readonly<Record<string, number>>;
    readonly cursor?: number;
    readonly timeoutMs: number;
    readonly signal?: AbortSignal;
  }): Promise<BackgroundWaitOutcome>;
  /**
   * New output of a command since `cursor` (stdout) and `errCursor` (a stderr position an earlier look handed back; the start
   * when not given), whether it matches, for whoever checks without waiting. `errCursor` comes back for the next look.
   */
  peek(id: string, cursor: number, match?: RegExp, errCursor?: number): Promise<{ readonly text: string; readonly cursor: number; readonly matched?: string; readonly errCursor?: number } | undefined>;
  stop(id: string): Promise<boolean>;
  subscribe(listener: (event: BackgroundEvent) => void): () => void;
  /** Commands recorded as running by a process that is gone are cut off; how they ended is not known. */
  hydrate(nowMs: number): Promise<void>;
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
  readonly host: BackgroundHost;
  readonly now: () => Promise<number>;
  readonly limits?: BackgroundLimits;
  readonly store?: BackgroundRowStore;
}): BackgroundRegistry {
  const maxPerSession = atLeastOne(input.limits?.maxPerSession, DEFAULT_BACKGROUND_LIMITS.maxPerSession);
  const maxOutputChars = atLeastOne(input.limits?.maxWaitOutputChars, DEFAULT_WAIT_OUTPUT_CHARS);
  const encoder = new TextEncoder(), decoder = new TextDecoder();
  const held = new Map<string, BackgroundTask>();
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
  let closing = false;
  const keep = (task: BackgroundTask): void => {
    const store = input.store;
    if (store === undefined) return;
    const batch = currentBatch;
    const id = task.id;
    const op = writeTail.then(() => store.put({ scope, id, version: 1, shape: 1, value: { ...task } })).then(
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
    const endedAtMs = await input.now();
    // `await input.now()` 期间 `close()` 可能已将任务置为 `interrupted` 并广播，必须复查状态。
    const current = held.get(id);
    if (current === undefined || current.state !== "running") return;
    const state: BackgroundTaskState = closing ? "interrupted"
      : receipt === undefined ? "failed"
      : receipt.cancelled || receipt.timedOut ? "stopped"
      : receipt.exitCode === 0 ? "succeeded" : "failed";
    const ended: BackgroundTask = Object.freeze({ ...current, state, ...(receipt?.exitCode === undefined ? {} : { exitCode: receipt.exitCode }), endedAtMs });
    held.set(id, ended);
    keep(ended);
    announce({ type: "ended", task: ended });
  };
  /**
   * stdout from its cursor, and stderr after `errFrom`: a position in bytes from the start of the command's stderr, counted
   * across what slid out of the Host's window, so it does not drift when the window moves. Hands back where stderr ends.
   */
  const newText = (read: { stdout: string; stderr: string; stderrDroppedBytes?: number }, errFrom: number): { text: string; errCursor: number } => {
    const bytes = encoder.encode(read.stderr);
    const dropped = read.stderrDroppedBytes ?? 0;
    const err = decoder.decode(bytes.subarray(Math.min(bytes.length, Math.max(0, errFrom - dropped))));
    return { text: `${read.stdout}${err ? `${read.stdout ? "\n" : ""}${err}` : ""}`, errCursor: dropped + bytes.length };
  };
  const bounded = (text: string): string => text.length > maxOutputChars ? `…${text.slice(-maxOutputChars)}` : text;
  const assertSafeMatch = (match: RegExp | undefined): void => {
    if (match !== undefined && !isSafeRegexSource(match.source)) {
      throw createPrologueError(
        "TOOL_ARGUMENTS_INVALID",
        "That regular expression is not allowed because it may cause catastrophic backtracking.",
      );
    }
  };
  const matchIn = (text: string, match: RegExp | undefined): string | undefined => {
    if (match === undefined) return text.length > 0 ? "" : undefined;
    assertSafeMatch(match);
    const lines = text.split("\n");
    return lines.find((line) => { match.lastIndex = 0; return match.test(line); });
  };

  return {
    admit(session) {
      const running = [...held.values()].filter((task) => task.session.id === session.id && task.state === "running").length;
      if (running >= maxPerSession) {
        throw createPrologueError(
          "BACKGROUND_LIMIT",
          `This session already has ${String(running)} background commands running (at most ${String(maxPerSession)}). Stop one with command-stop, or wait for one to end.`,
        );
      }
    },

    started(one, nowMs) {
      const task: BackgroundTask = Object.freeze({ id: one.id, session: one.session, ...(one.run === undefined ? {} : { run: one.run }), summary: one.summary, state: "running", startedAtMs: nowMs });
      held.set(one.id, task);
      keep(task);
      announce({ type: "started", task });
      // Followed to its end by the Host's own wait: nothing looks at it in the meantime.
      void input.host.wait(one.id).then((receipt) => end(one.id, receipt), () => end(one.id, undefined));
      return task;
    },

    get(id) { return held.get(id); },

    list(filter) {
      return [...held.values()]
        .filter((task) => (filter?.session === undefined || task.session.id === filter.session) && (filter?.running === undefined || (task.state === "running") === filter.running))
        .sort((a, b) => a.startedAtMs - b.startedAtMs);
    },

    async wait(request) {
      if (request.ids.length < 1) throw createPrologueError("TOOL_ARGUMENTS_INVALID", "Name at least one background command to wait on.");
      assertSafeMatch(request.match);
      for (const id of request.ids) {
        if (!held.has(id)) throw createPrologueError("TOOL_ARGUMENTS_INVALID", `There is no background command ${id}.`);
      }
      const cursors = new Map(request.ids.map((id) => [id, request.cursors?.[id] ?? request.cursor ?? 0]));
      const seenErr = new Map(request.ids.map((id) => [id, 0]));
      // Given a stdout cursor, the stderr already there is old: count stderr from now (one read each).
      if (request.until === "output") {
        for (const id of request.ids) {
          if ((request.cursors?.[id] ?? request.cursor) === undefined) continue;
          try { seenErr.set(id, newText(await input.host.read(id, cursors.get(id)), Number.MAX_SAFE_INTEGER).errCursor); } catch { /* unread: from the start */ }
        }
      }
      const ended = (): BackgroundTask[] => request.ids.map((id) => held.get(id)!).filter((task) => task.state !== "running");
      let lookTail: Promise<void> = Promise.resolve();
      const readOutput = async (): Promise<BackgroundWaitOutcome["changed"]> => {
        const changed: { task: BackgroundTask; output: { text: string; cursor: number; matched?: string; errCursor: number } }[] = [];
        for (const id of request.ids) {
          let read;
          try { read = await input.host.read(id, cursors.get(id)); } catch { continue; }
          const fresh = newText(read, seenErr.get(id) ?? 0);
          cursors.set(id, read.cursor);
          seenErr.set(id, fresh.errCursor);
          const matched = matchIn(fresh.text, request.match);
          if (matched !== undefined) changed.push({ task: held.get(id)!, output: { text: bounded(fresh.text), cursor: read.cursor, errCursor: fresh.errCursor, ...(request.match === undefined ? {} : { matched }) } });
        }
        return changed;
      };
      // 串行化输出读取，避免定时轮询与 `ended` 回调并发读写共享 `cursors`/`seenErr`。
      const lookForOutput = (): Promise<BackgroundWaitOutcome["changed"]> => {
        const next = lookTail.then(readOutput, readOutput);
        lookTail = next.then(() => undefined, () => undefined);
        return next;
      };
      // What has already happened answers at once.
      const already = ended();
      if (already.length > 0 && request.until === "exit") return { changed: already.map((task) => ({ task })), timedOut: false, interrupted: false };
      if (request.until === "output") {
        const found = await lookForOutput();
        if (found.length > 0 || already.length > 0) return { changed: [...found, ...already.filter((task) => !found.some((one) => one.task.id === task.id)).map((task) => ({ task }))], timedOut: false, interrupted: false };
      }
      return new Promise<BackgroundWaitOutcome>((resolve) => {
        let settled = false;
        const disarms = new Set<() => void>();
        const arm = (delayMs: number, fire: () => void): void => {
          let cancel: (() => void) | undefined;
          cancel = armBoundedTimeout(delayMs, () => {
            if (cancel !== undefined) disarms.delete(cancel);
            fire();
          });
          disarms.add(cancel);
        };
        const finish = (outcome: BackgroundWaitOutcome): void => {
          if (settled) return;
          settled = true;
          for (const disarm of disarms) disarm();
          disarms.clear();
          unsubscribe();
          request.signal?.removeEventListener("abort", onAbort);
          resolve(outcome);
        };
        const onAbort = (): void => finish({ changed: [], timedOut: false, interrupted: true });
        const unsubscribe = (() => {
          const listener = (event: BackgroundEvent): void => {
            if (event.type !== "ended" || !request.ids.includes(event.task.id)) return;
            if (request.until === "exit") { finish({ changed: [{ task: event.task }], timedOut: false, interrupted: false }); return; }
            // Waiting for output, the end counts too, with whatever it printed last.
            void lookForOutput().then((found) => {
              if (settled) return;
              finish({ changed: [...found.filter((one) => one.task.id !== event.task.id), { task: event.task, ...(found.find((one) => one.task.id === event.task.id)?.output ? { output: found.find((one) => one.task.id === event.task.id)!.output } : {}) }], timedOut: false, interrupted: false });
            });
          };
          listeners.add(listener);
          return () => { listeners.delete(listener); };
        })();
        if (request.signal?.aborted) { onAbort(); return; }
        request.signal?.addEventListener("abort", onAbort);
        if (request.timeoutMs > 0) {
          arm(request.timeoutMs, () => finish({ changed: [], timedOut: true, interrupted: false }));
        }
        if (request.until === "output") {
          const look = (): void => {
            if (settled) return;
            void lookForOutput().then((found) => {
              if (settled) return;
              if (found.length > 0) { finish({ changed: found, timedOut: false, interrupted: false }); return; }
              arm(BACKGROUND_OUTPUT_POLL_MS, look);
            });
          };
          arm(BACKGROUND_OUTPUT_POLL_MS, look);
        }
      });
    },

    async peek(id, cursor, match, errCursor) {
      assertSafeMatch(match);
      if (!held.has(id)) return undefined;
      let read;
      try { read = await input.host.read(id, cursor); } catch { return undefined; }
      const fresh = newText(read, errCursor ?? 0);
      const matched = matchIn(fresh.text, match);
      return { text: bounded(fresh.text), cursor: read.cursor, errCursor: fresh.errCursor, ...(matched === undefined ? {} : { matched }) };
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

    async hydrate(nowMs) {
      if (input.store === undefined) return;
      for (const row of await input.store.list(scope)) {
        const value = row.value;
        // The process that ran it went with the one that recorded it running.
        const task: BackgroundTask = Object.freeze(value.state === "running" ? { ...value, state: "interrupted" as const, endedAtMs: nowMs } : { ...value });
        held.set(task.id, task);
        if (value.state === "running") keep(task);
      }
    },

    close(nowMs) {
      closing = true;
      const cut: string[] = [];
      for (const task of [...held.values()]) {
        if (task.state !== "running") continue;
        const ended: BackgroundTask = Object.freeze({ ...task, state: "interrupted", endedAtMs: nowMs });
        held.set(task.id, ended);
        keep(ended);
        announce({ type: "ended", task: ended });
        cut.push(task.id);
      }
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
