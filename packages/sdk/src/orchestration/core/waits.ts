import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import type { BackgroundTask } from "./background.js";
import type { NodeState } from "./taskboard.js";

/**
 * A session waiting for something, with its run over.
 *
 * An agent that depends on something not done yet — a background command, an answer from another session, another
 * session's work — does not keep asking. It says what it waits for and ends its run; the wait is kept here, outlives a
 * restart, and fires once what it waits for changes. Whoever runs the session (the App) hears the firing and starts
 * the next run with it; a session running right now hears it at its next model boundary. Nothing is spent while it
 * waits.
 */
export type WaitCondition =
  /** A background command ends (`exit`), or prints a line — matching `match` when given (`output`). */
  | { readonly kind: "command"; readonly task: string; readonly until: "exit" | "output"; readonly match?: string; readonly cursor?: number }
  /** An envelope is answered, or settled without an answer. */
  | { readonly kind: "envelope"; readonly envelope: string }
  /** A node of a task board ends. */
  | { readonly kind: "board-node"; readonly board: string; readonly node: string };

export type WaitState =
  | "waiting"
  /** What it waited for happened; the App has not taken it up yet. */
  | "fired"
  /** Taken up: the session went on (woken, or started by the person). */
  | "resumed"
  | "cancelled"
  | "expired";

export interface WaitFiring {
  readonly condition: WaitCondition;
  /** What happened, for the woken agent and for the person. */
  readonly outcome:
    | "succeeded" | "failed" | "stopped" | "interrupted" | "output"
    | "answered" | "settled" | "withdrawn"
    | "done" | "not-done";
  /** A bounded account of it: exit code and last output, the answer, the node's end. */
  readonly text: string;
  readonly atMs: number;
  /** The answering envelope, for `answered`. */
  readonly reply?: string;
}

export interface ParkedWait {
  readonly ref: ExactRef<"wait">;
  readonly session: ExactRef<"session">;
  /** The run that parked it. */
  readonly run?: ExactRef<"run">;
  /** Fires when any of these happens. */
  readonly on: readonly WaitCondition[];
  /** What the session waits for, in its own words. */
  readonly reason: string;
  /** Whatever the App keeps with it to go on later (bounded JSON). */
  readonly data?: unknown;
  /** The agent parked itself, or the App parked the session (the person chose to wait). */
  readonly by: "agent" | "app";
  readonly state: WaitState;
  readonly createdAtMs: number;
  readonly expiresAtMs: number;
  readonly fired?: WaitFiring;
  readonly closedAtMs?: number;
  /** Why it was cancelled or resumed without firing. */
  readonly note?: string;
}

export type WaitEvent = { readonly type: "parked" | "fired" | "resumed" | "cancelled" | "expired"; readonly wait: ParkedWait };

/** Where the registry looks for what it waits on. All reads; nothing here changes them. */
export interface WaitSources {
  command(id: string): BackgroundTask | undefined;
  commandOutput(id: string, cursor: number, match?: RegExp): Promise<{ readonly text: string; readonly cursor: number; readonly matched?: string } | undefined>;
  envelope(id: string): { readonly state: string; readonly from: string; readonly to: string } | undefined;
  /** The first answer to an envelope. */
  replyTo(id: string): { readonly id: string; readonly body: string } | undefined;
  /** A node, with the session that holds it (its assignee) when a session does. */
  node(board: string, node: string): { readonly state: NodeState; readonly title: string; readonly holder?: string } | undefined;
}

export interface WaitLimits {
  readonly defaultTtlMs: number;
  readonly maxConditions: number;
  readonly maxReasonChars: number;
  readonly maxDataBytes: number;
}

export const DEFAULT_WAIT_LIMITS: WaitLimits = Object.freeze({
  defaultTtlMs: 7 * 24 * 60 * 60 * 1000,
  maxConditions: 8,
  maxReasonChars: 2_000,
  maxDataBytes: 64 * 1024,
});

export interface StoredWait {
  readonly id: string;
  readonly session: ExactRef<"session">;
  readonly run?: ExactRef<"run">;
  readonly on: readonly WaitCondition[];
  readonly reason: string;
  readonly data?: unknown;
  readonly by: "agent" | "app";
  readonly state: WaitState;
  readonly createdAtMs: number;
  readonly expiresAtMs: number;
  readonly fired?: WaitFiring;
  readonly closedAtMs?: number;
  readonly note?: string;
}

export interface WaitRowStore {
  put(input: {
    readonly scope: { readonly kind: "global" };
    readonly id: string;
    readonly version: number;
    readonly shape: number;
    readonly value: StoredWait;
  }): Promise<unknown>;
  list(scope: { readonly kind: "global" }): Promise<readonly { readonly value: StoredWait }[]>;
}

export interface WaitRegistry {
  /**
   * Park a session. A session has one open wait: parking again while it waits adds to what it waits for (whichever
   * happens first fires it).
   */
  park(input: {
    readonly session: ExactRef<"session">;
    readonly run?: ExactRef<"run">;
    readonly on: readonly WaitCondition[];
    readonly reason: string;
    readonly data?: unknown;
    readonly by?: "agent" | "app";
    readonly ttlMs?: number;
  }, nowMs: number): Promise<ParkedWait>;
  /** Whether any of these has already happened, without parking anything: an agent about to park goes on instead. */
  happened(on: readonly WaitCondition[], nowMs: number): Promise<WaitFiring | undefined>;
  get(id: string): ParkedWait | undefined;
  list(filter?: { readonly session?: string; readonly states?: readonly WaitState[] }): readonly ParkedWait[];
  /** Look again at what open waits wait on; the Runtime calls this when a source changes. */
  check(nowMs: number): Promise<void>;
  /** The session went on: woken by the firing, or started anyway. */
  resume(id: string, nowMs: number, note?: string): ParkedWait;
  cancel(id: string, nowMs: number, note?: string): ParkedWait;
  subscribe(listener: (event: WaitEvent) => void): () => void;
  hydrate(): Promise<void>;
  flush(): Promise<void>;
  /** Stop looking on a timer. */
  close(): void;
}

const OUTPUT_LOOK_MS = 1_000;
const MAX_FIRING_CHARS = 4_000;

export function createWaitRegistry(input: {
  readonly newId: () => string;
  readonly sources: WaitSources;
  readonly now: () => Promise<number>;
  readonly limits?: WaitLimits;
  readonly store?: WaitRowStore;
}): WaitRegistry {
  const limits = input.limits ?? DEFAULT_WAIT_LIMITS;
  const held = new Map<string, ParkedWait>();
  const listeners = new Set<(event: WaitEvent) => void>();
  const scope = { kind: "global" } as const;
  let writes: Promise<void> = Promise.resolve();
  let failed: unknown;
  let checking: Promise<void> = Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  const keep = (wait: ParkedWait): void => {
    const store = input.store;
    if (store === undefined) return;
    const { ref, ...rest } = wait;
    const value: StoredWait = { id: ref.id, ...rest };
    writes = writes.then(() => store.put({ scope, id: ref.id, version: 1, shape: 1, value })).then(
      () => undefined,
      (error: unknown) => { failed ??= error; },
    );
  };
  const announce = (event: WaitEvent): void => {
    for (const listener of listeners) {
      try { listener(event); } catch { /* a listener's failure is its own */ }
    }
  };
  const put = (wait: ParkedWait, type: WaitEvent["type"] | undefined): ParkedWait => {
    const frozen = Object.freeze(wait);
    held.set(wait.ref.id, frozen);
    keep(frozen);
    if (type !== undefined) announce({ type, wait: frozen });
    return frozen;
  };
  const bounded = (text: string): string => text.length > MAX_FIRING_CHARS ? `…${text.slice(-MAX_FIRING_CHARS)}` : text;
  const pattern = (match: string | undefined): RegExp | undefined => {
    if (match === undefined) return undefined;
    try { return new RegExp(match); } catch { return undefined; }
  };
  const validate = (condition: WaitCondition): void => {
    if (condition.kind === "command") {
      if (typeof condition.task !== "string" || condition.task.length < 1) throw createPrologueError("TOOL_ARGUMENTS_INVALID", "A wait on a command names its handle.");
      if (condition.until !== "exit" && condition.until !== "output") throw createPrologueError("TOOL_ARGUMENTS_INVALID", 'A wait on a command is until "exit" or "output".');
      if (condition.match !== undefined && pattern(condition.match) === undefined) throw createPrologueError("TOOL_ARGUMENTS_INVALID", `"${condition.match}" is not a valid regular expression.`);
      if (input.sources.command(condition.task) === undefined) throw createPrologueError("TOOL_ARGUMENTS_INVALID", `There is no background command ${condition.task}.`);
    } else if (condition.kind === "envelope") {
      if (input.sources.envelope(condition.envelope) === undefined) throw createPrologueError("TOOL_ARGUMENTS_INVALID", `There is no envelope ${condition.envelope}.`);
    } else if (condition.kind === "board-node") {
      if (input.sources.node(condition.board, condition.node) === undefined) throw createPrologueError("TOOL_ARGUMENTS_INVALID", `There is no node ${condition.node} on board ${condition.board}.`);
    } else {
      throw createPrologueError("TOOL_ARGUMENTS_INVALID", "Unknown wait condition.");
    }
  };
  const same = (a: WaitCondition, b: WaitCondition): boolean => JSON.stringify(a) === JSON.stringify(b);
  /** The session a condition waits on: an envelope's recipient, a node's holder. A command waits on no session. */
  const sessionOf = (condition: WaitCondition): string | undefined =>
    condition.kind === "envelope" ? input.sources.envelope(condition.envelope)?.to
    : condition.kind === "board-node" ? input.sources.node(condition.board, condition.node)?.holder
    : undefined;
  /**
   * A path of open waits from `from` back to `to`, if there is one: parking `to` on `from` would then close a circle
   * and neither would ever go on.
   */
  const pathBack = (from: string, to: string): string[] | undefined => {
    const seen = new Set<string>();
    const walk = (at: string, path: string[]): string[] | undefined => {
      if (at === to) return path;
      if (seen.has(at)) return undefined;
      seen.add(at);
      for (const wait of held.values()) {
        if (wait.state !== "waiting" || wait.session.id !== at) continue;
        for (const condition of wait.on) {
          const next = sessionOf(condition);
          if (next === undefined) continue;
          const found = walk(next, [...path, next]);
          if (found !== undefined) return found;
        }
      }
      return undefined;
    };
    return walk(from, [from]);
  };

  /** Whether one condition has happened, and what happened. */
  const look = async (condition: WaitCondition, nowMs: number): Promise<WaitFiring | undefined> => {
    if (condition.kind === "command") {
      const task = input.sources.command(condition.task);
      if (task === undefined) return { condition, outcome: "interrupted", text: `background command ${condition.task} is no longer known`, atMs: nowMs };
      if (condition.until === "output") {
        const seen = await input.sources.commandOutput(condition.task, condition.cursor ?? 0, pattern(condition.match));
        if (seen?.matched !== undefined && (condition.match !== undefined || seen.text.length > 0)) {
          return { condition, outcome: "output", text: bounded(condition.match === undefined ? seen.text : `matched: ${seen.matched}\n${seen.text}`), atMs: nowMs };
        }
      }
      if (task.state === "running") return undefined;
      const tail = await input.sources.commandOutput(condition.task, condition.cursor ?? 0).catch(() => undefined);
      const exit = task.exitCode === undefined ? "" : ` (exit ${String(task.exitCode)})`;
      return { condition, outcome: task.state, text: bounded(`${task.summary}: ${task.state}${exit}${tail?.text ? `\n${tail.text}` : ""}`), atMs: nowMs };
    }
    if (condition.kind === "envelope") {
      const reply = input.sources.replyTo(condition.envelope);
      if (reply !== undefined) return { condition, outcome: "answered", text: bounded(reply.body), atMs: nowMs, reply: reply.id };
      const envelope = input.sources.envelope(condition.envelope);
      if (envelope === undefined) return { condition, outcome: "withdrawn", text: "the envelope is gone", atMs: nowMs };
      if (envelope.state === "completed") return { condition, outcome: "settled", text: "settled without an answer", atMs: nowMs };
      if (["rejected", "cancelled", "expired"].includes(envelope.state)) return { condition, outcome: "withdrawn", text: envelope.state, atMs: nowMs };
      return undefined;
    }
    const node = input.sources.node(condition.board, condition.node);
    if (node === undefined) return { condition, outcome: "not-done", text: "the node is gone", atMs: nowMs };
    if (node.state === "succeeded") return { condition, outcome: "done", text: `${node.title}: succeeded`, atMs: nowMs };
    if (node.state === "failed" || node.state === "cancelled") return { condition, outcome: "not-done", text: `${node.title}: ${node.state}`, atMs: nowMs };
    return undefined;
  };

  /** Look again later while a wait for output, or an expiry, needs it. */
  const schedule = (nowMs: number): void => {
    if (closed) return;
    if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
    const open = [...held.values()].filter((wait) => wait.state === "waiting");
    if (open.length < 1) return;
    const output = open.some((wait) => wait.on.some((one) => one.kind === "command" && one.until === "output"));
    const nextExpiry = Math.min(...open.map((wait) => wait.expiresAtMs)) - nowMs;
    const delay = Math.max(0, Math.min(output ? OUTPUT_LOOK_MS : Number.POSITIVE_INFINITY, nextExpiry, 60 * 60 * 1000));
    timer = setTimeout(() => { timer = undefined; void input.now().then((at) => registry.check(at)).catch(() => undefined); }, delay);
    (timer as { unref?: () => void }).unref?.();
  };

  const registry: WaitRegistry = {
    async park(request, nowMs) {
      if (request.on.length < 1) throw createPrologueError("TOOL_ARGUMENTS_INVALID", "A wait names what it waits for.");
      for (const condition of request.on) validate(condition);
      const reason = request.reason.trim();
      if (reason.length < 1) throw createPrologueError("TOOL_ARGUMENTS_INVALID", "Say what the session waits for.");
      if (reason.length > limits.maxReasonChars) throw createPrologueError("TOOL_ARGUMENTS_INVALID", `A wait's reason is at most ${String(limits.maxReasonChars)} characters.`);
      if (request.data !== undefined && new TextEncoder().encode(JSON.stringify(request.data)).byteLength > limits.maxDataBytes) {
        throw createPrologueError("TOOL_ARGUMENTS_INVALID", `A wait keeps at most ${String(limits.maxDataBytes)} bytes of App data.`);
      }
      // Waiting on a session that (through others, perhaps) waits on this one would never end: refused, with the circle.
      for (const condition of request.on) {
        const target = sessionOf(condition);
        if (target === undefined || target === request.session.id) continue;
        const circle = pathBack(target, request.session.id);
        if (circle !== undefined) {
          throw createPrologueError(
            "WAIT_CYCLE",
            `Waiting on session ${target} would wait in a circle (${[request.session.id, ...circle].join(" → ")}): it is already waiting on this session. Answer what it waits for first, or go on another way.`,
          );
        }
      }
      const open = [...held.values()].find((wait) => wait.session.id === request.session.id && wait.state === "waiting");
      let parked: ParkedWait;
      if (open !== undefined) {
        const on = [...open.on, ...request.on.filter((one) => !open.on.some((had) => same(had, one)))];
        if (on.length > limits.maxConditions) throw createPrologueError("TOOL_ARGUMENTS_INVALID", `A session waits on at most ${String(limits.maxConditions)} things at once.`);
        parked = put({ ...open, on, reason: open.reason === reason ? reason : `${open.reason}\n${reason}`.slice(-limits.maxReasonChars),
          ...(request.data === undefined ? {} : { data: request.data }), ...(request.run === undefined ? {} : { run: request.run }) }, "parked");
      } else {
        if (request.on.length > limits.maxConditions) throw createPrologueError("TOOL_ARGUMENTS_INVALID", `A session waits on at most ${String(limits.maxConditions)} things at once.`);
        parked = put({
          ref: mintRef("wait", input.newId()), session: request.session, ...(request.run === undefined ? {} : { run: request.run }),
          on: [...request.on], reason, ...(request.data === undefined ? {} : { data: request.data }), by: request.by ?? "agent",
          state: "waiting", createdAtMs: nowMs, expiresAtMs: nowMs + (request.ttlMs ?? limits.defaultTtlMs),
        }, "parked");
      }
      // What has already happened fires it at once.
      await registry.check(nowMs);
      return held.get(parked.ref.id)!;
    },

    async happened(on, nowMs) {
      for (const condition of on) validate(condition);
      for (const condition of on) {
        const firing = await look(condition, nowMs).catch(() => undefined);
        if (firing !== undefined) return firing;
      }
      return undefined;
    },

    get(id) { return held.get(id); },

    list(filter) {
      return [...held.values()]
        .filter((wait) => (filter?.session === undefined || wait.session.id === filter.session) && (filter?.states === undefined || filter.states.includes(wait.state)))
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
    },

    check(nowMs) {
      // One look at a time: two overlapping looks could fire the same wait twice.
      checking = checking.then(async () => {
        for (const wait of [...held.values()]) {
          if (wait.state !== "waiting") continue;
          if (nowMs >= wait.expiresAtMs) { put({ ...wait, state: "expired", closedAtMs: nowMs }, "expired"); continue; }
          for (const condition of wait.on) {
            let firing: WaitFiring | undefined;
            try { firing = await look(condition, nowMs); } catch { firing = undefined; }
            if (firing === undefined) continue;
            if (held.get(wait.ref.id)?.state === "waiting") put({ ...wait, state: "fired", fired: firing }, "fired");
            break;
          }
        }
        schedule(nowMs);
      });
      return checking;
    },

    resume(id, nowMs, note) {
      const wait = held.get(id);
      if (wait === undefined) throw createPrologueError("TOOL_ARGUMENTS_INVALID", `There is no wait ${id}.`);
      if (wait.state !== "waiting" && wait.state !== "fired") throw createPrologueError("TOOL_ARGUMENTS_INVALID", `Wait ${id} is already ${wait.state}.`);
      return put({ ...wait, state: "resumed", closedAtMs: nowMs, ...(note === undefined ? {} : { note }) }, "resumed");
    },

    cancel(id, nowMs, note) {
      const wait = held.get(id);
      if (wait === undefined) throw createPrologueError("TOOL_ARGUMENTS_INVALID", `There is no wait ${id}.`);
      if (wait.state !== "waiting" && wait.state !== "fired") throw createPrologueError("TOOL_ARGUMENTS_INVALID", `Wait ${id} is already ${wait.state}.`);
      return put({ ...wait, state: "cancelled", closedAtMs: nowMs, ...(note === undefined ? {} : { note }) }, "cancelled");
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    async hydrate() {
      if (input.store === undefined) return;
      for (const row of await input.store.list(scope)) {
        const { id, ...rest } = row.value;
        held.set(id, Object.freeze({ ref: mintRef("wait", id), ...rest }));
      }
    },

    async flush() {
      await checking;
      await writes;
      if (failed !== undefined) {
        const error = failed;
        failed = undefined;
        throw error;
      }
    },

    close() {
      closed = true;
      if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
    },
  };
  return registry;
}
