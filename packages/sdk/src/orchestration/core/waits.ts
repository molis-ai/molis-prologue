import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import type { BackgroundTask } from "./background.js";
import type { BoardScope, NodeState, WaitSettlement } from "./taskboard.js";
import {
  clampSchedule, DEFAULT_EXTERNAL_LIMITS, lookOnce, nextDelay, validateExternal,
  type CheckProgress, type ConditionCheckers, type ExternalCheck, type ExternalLimits,
} from "./external-checks.js";

/**
 * A step of a task board waiting for a group of things, with its run over (docs/slices/taskboard-collaboration.md, 等待).
 *
 * A run bound to a step that has nothing it can push on says what the step waits for and yields. The arrangement hangs on
 * that step: one at a time, frozen when it is registered. Each condition is observed in four states (pending, satisfied,
 * failed, unknown), the group is judged by its mode, and the wait is the authority on how it ended: the step's
 * continuation follows from it. Nothing is spent while it waits; nothing a condition's owner holds is copied here, only
 * the latest observation of it.
 */
export type WaitCondition =
  /** A step of a task board ends. */
  | { readonly kind: "node"; readonly board: string; readonly node: string }
  /** A request envelope is answered (or turned down). */
  | { readonly kind: "envelope"; readonly envelope: ExactRef<"envelope"> }
  /** A background command exits (`exit`), or prints a line matching `match` when given (`output`). */
  | { readonly kind: "command"; readonly task: string; readonly until: "exit" | "output"; readonly match?: string; readonly cursor?: number }
  /** A question asked of the person is answered. Questions only: an approval is the decision of its own effect. */
  | { readonly kind: "pending"; readonly pending: { readonly id: string; readonly revision: number } }
  /** Something outside the Runtime, looked at by a checker the App registered, on a bounded schedule and never by a model. */
  | { readonly kind: "external"; readonly check: ExternalCheck };

/** What a step waits for, as registered. Frozen: changing it is cancelling and registering again. */
export interface WaitArrangement {
  /** The step it hangs on, at the generation of the run that registered it. */
  readonly scope: { readonly board: string } & BoardScope;
  readonly on: readonly WaitCondition[];
  readonly mode: "all" | "any";
  /** Wait for success, or for every condition to settle (succeeded or failed alike). */
  readonly until: "success" | "settled";
  /** When the group fails: hand it to a person (the step is blocked), or go on to deal with the failure. */
  readonly onFailure: "block" | "continue";
  /** When the person goes on before it is over: the steps it waits on keep running, or are cancelled with it. */
  readonly onEarlyContinue: "keep" | "cancel";
  /** Absolute; always set, bounded by the App. */
  readonly deadlineMs: number;
  /** May the step go on by itself once satisfied; when not, it stops at eligible for a person. The App can force it off. */
  readonly autoContinue: boolean;
  /**
   * What follows the wait. `continue` (the default): the step's continuation, as above. `end-step`: the App's wait on a step
   * nobody runs (a job the App watches): no continuation is written, and the wait's end is the step's (satisfied → succeeded,
   * failed or expired → failed, or blocked with `onFailure: "block"`, needs-reconciliation → needs-reconciliation); a
   * cancelled one leaves the step as it was. `autoContinue` and `onEarlyContinue` mean nothing to it.
   */
  readonly afterwards?: "continue" | "end-step";
}

export type ObservationStatus = "pending" | "satisfied" | "failed" | "unknown";

export interface ConditionObservation {
  readonly status: ObservationStatus;
  readonly atMs: number;
  /** When the owner's fact itself happened (the step ended, the reply came, the command exited, the answer was given). */
  readonly factAtMs?: number;
  readonly source?: { readonly ref?: string; readonly version?: string };
  /** Bounded; never the owner's own content. */
  readonly note?: string;
  /** Why a checker's look came back unknown (it failed, timed out, answered out of turn, or the App refused it). */
  readonly checkerError?: { readonly code: string };
}

export type WaitState = "waiting" | "satisfied" | "failed" | "expired" | "cancelled" | "needs-reconciliation";

export interface HeldWait extends WaitArrangement {
  readonly ref: ExactRef<"wait">;
  /** The session that goes on once the wait is over. */
  readonly session: ExactRef<"session">;
  /** The run that registered it. */
  readonly run?: ExactRef<"run">;
  /** What the step waits for, in the words of whoever registered it. */
  readonly reason: string;
  readonly by: "agent" | "app";
  readonly state: WaitState;
  /** One per condition, in the order of `on`. */
  readonly observations: readonly ConditionObservation[];
  readonly createdAtMs: number;
  readonly settledAtMs?: number;
  readonly note?: string;
  /** Cancelled because the person went on before it was over: the step's continuation is eligible, not cancelled. */
  readonly continued?: true;
  /**
   * The external conditions' looking: a generation (raised on every reopen, so a look that was in flight is void) and, per
   * condition in the order of `on`, where its looking stands (`null` for a condition that is not external).
   */
  readonly checks?: { readonly generation: number; readonly planned: number; readonly progress: readonly (CheckProgress | null)[] };
}

export type WaitEvent = { readonly type: "armed" | "observed" | "settled"; readonly wait: HeldWait };

/** Where the registry looks at what it waits on. All reads; nothing here changes them. */
export interface WaitSources {
  command(id: string): BackgroundTask | undefined;
  commandOutput(id: string, cursor: number, match?: RegExp): Promise<{ readonly text: string; readonly cursor: number; readonly matched?: string } | undefined>;
  envelope(id: string): { readonly state: string; readonly from: string; readonly to: string } | undefined;
  /** The first answer to an envelope. */
  replyTo(id: string): { readonly id: string; readonly atMs?: number } | undefined;
  /** A step, with the session that holds it when one does, and when it ended. */
  node(board: string, node: string): { readonly state: NodeState; readonly holder?: string; readonly endedAtMs?: number } | undefined;
  /** A question's state; its kind decides whether a wait may rest on it. */
  pending(id: string): { readonly kind: string; readonly state: "open" | "settled" | "expired" | "cancelled" } | undefined;
  /** Whether the step still holds this wait. A step that changed hands, or arms another, no longer does. */
  holds(board: string, node: string, wait: string): boolean;
}

/** The board's side of a wait: arming the step's continuation (or, for a wait that ends its step, only its reference), and settling it once the wait is over. */
export interface WaitBoard {
  arm(input: { readonly scope: WaitArrangement["scope"]; readonly wait: ExactRef<"wait">; readonly target: ExactRef<"session">; readonly auto: boolean; readonly ends?: true }): Promise<unknown>;
  /** A step the wait was waiting on, cancelled because the person went on early with `onEarlyContinue: "cancel"`. */
  cancelStep(input: { readonly board: string; readonly node: string; readonly note: string }): Promise<unknown>;
  settle(input: { readonly board: string; readonly node: string; readonly wait: ExactRef<"wait">; readonly outcome: WaitSettlement;
    readonly onFailure: "block" | "continue"; readonly reason?: { readonly code: string; readonly note?: string }; readonly atMs?: number }): Promise<unknown>;
}

export interface WaitLimits {
  /** How far ahead a wait's deadline may be; also the deadline of a wait that names none. */
  readonly maxDeadlineMs: number;
  readonly maxConditions: number;
  readonly maxReasonChars: number;
  /** Whether a satisfied wait may let its step go on by itself. False holds every continuation at eligible for a person. */
  readonly autoContinue: boolean;
  /** The bounds on every external condition's schedule and parameters. */
  readonly external: ExternalLimits;
}

export const DEFAULT_WAIT_LIMITS: WaitLimits = Object.freeze({
  maxDeadlineMs: 7 * 24 * 60 * 60 * 1000,
  maxConditions: 8,
  maxReasonChars: 2_000,
  autoContinue: true,
  external: DEFAULT_EXTERNAL_LIMITS,
});

/**
 * The lane the external looks run in: the Runtime's own kind of the local queue, apart from the App's queued work. An entry
 * holds only the wait, the looks' generation and when it is due; nothing of the thing looked at.
 */
export interface CheckLane {
  enqueue(job: { readonly key: string; readonly session: ExactRef<"session">; readonly dueAtMs: number; readonly wait: string; readonly generation: number }): Promise<void>;
}

export interface StoredWait extends Omit<HeldWait, "ref"> {
  readonly id: string;
}

export interface WaitRowStore {
  put(input: { readonly scope: { readonly kind: "global" }; readonly id: string; readonly version: number; readonly shape: number; readonly value: StoredWait }): Promise<unknown>;
  list(scope: { readonly kind: "global" }): Promise<readonly { readonly value: StoredWait }[]>;
}

export interface WaitRegistry {
  /**
   * Register a step's wait. Written in order, each awaited, all or nothing: the board (the step's wait reference and an
   * armed continuation), the wait, then a first look at every condition. When the group is already decided the result
   * comes back at once (`already`), the continuation is cancelled and the run does not yield. A wait that ends its step
   * (`afterwards: "end-step"`, the App's only) writes no continuation; already decided, it ends the step at once.
   */
  arm(input: {
    readonly session: ExactRef<"session">;
    readonly run?: ExactRef<"run">;
    readonly arrangement: WaitArrangement;
    readonly reason: string;
    readonly by?: "agent" | "app";
  }, nowMs: number): Promise<{ readonly wait: HeldWait; readonly already: boolean }>;
  get(id: string): HeldWait | undefined;
  list(filter?: { readonly session?: string; readonly board?: string; readonly node?: string; readonly states?: readonly WaitState[] }): readonly HeldWait[];
  /** Look again at what open waits wait on; the Runtime calls it when a source changes, and on its own for output and deadlines. */
  check(nowMs: number): Promise<void>;
  /** The person (or the App) stops waiting; observations are kept as they were, nothing is counted as satisfied. */
  cancel(id: string, nowMs: number, note?: string): Promise<HeldWait>;
  /**
   * The person goes on before it is over: the wait is cancelled the same way (observations as they were, nothing counted
   * as satisfied), and the step's continuation becomes eligible at once. With `onEarlyContinue: "cancel"` the steps it
   * waited on that have not ended are cancelled too. A wait that ends its step has nothing to go on with: refused.
   */
  continueEarly(id: string, nowMs: number, note?: string): Promise<HeldWait>;
  /**
   * One round of looks at a wait's external conditions that are due (the check lane runs it). A look whose wait is no
   * longer waiting, whose generation is past, whose step no longer holds it, or that came back after the deadline, counts
   * for nothing.
   */
  runCheck(job: { readonly wait: string; readonly generation: number; readonly dueAtMs?: number }): Promise<void>;
  subscribe(listener: (event: WaitEvent) => void): () => void;
  hydrate(): Promise<void>;
  /** Close the timer. */
  close(): void;
}

const OUTPUT_LOOK_MS = 1_000;
const MAX_NOTE_CHARS = 400;
const ROW_VERSION = 1;
const SHAPE = 2;

const invalid = (message: string): never => { throw createPrologueError("WAIT_CONDITION_INVALID", message); };

/** A wait in a few lines for the model and the person: how it stands, and each condition with what was last seen of it. */
export function describeWait(wait: HeldWait): string {
  const name = (condition: WaitCondition): string => condition.kind === "node" ? `step ${condition.node} of board ${condition.board}`
    : condition.kind === "envelope" ? `the answer to envelope ${condition.envelope.id}`
    : condition.kind === "command" ? `background command ${condition.task} (${condition.until === "exit" ? "exit" : "output"})`
    : condition.kind === "external" ? `${condition.check.source === undefined ? "external check" : `${condition.check.source.kind} ${condition.check.source.id}`} (${condition.check.checker.id}@${condition.check.checker.version})`
    : `question ${condition.pending.id}`;
  return [`wait ${wait.ref.id}: ${wait.state}`, ...wait.on.map((condition, index) => {
    const seen = wait.observations[index];
    return `- ${name(condition)}: ${seen?.status ?? "pending"}${seen?.note === undefined ? "" : ` (${seen.note})`}`;
  })].join("\n");
}

/** How the group stands on what is known now (docs/slices/taskboard-collaboration.md, 组判定). */
export function judgeWait(mode: WaitArrangement["mode"], until: WaitArrangement["until"], statuses: readonly ObservationStatus[]): "waiting" | "satisfied" | "failed" {
  if (until === "settled") {
    if (!statuses.every((status) => status === "satisfied" || status === "failed")) return "waiting";
    return statuses.some((status) => status === "failed") ? "failed" : "satisfied";
  }
  if (mode === "any") {
    if (statuses.some((status) => status === "satisfied")) return "satisfied";
    return statuses.every((status) => status === "failed") ? "failed" : "waiting";
  }
  if (statuses.every((status) => status === "satisfied")) return "satisfied";
  return statuses.some((status) => status === "failed") ? "failed" : "waiting";
}

export function createWaitRegistry(input: {
  readonly newId: () => string;
  readonly sources: WaitSources;
  readonly board: WaitBoard;
  readonly now: () => Promise<number>;
  readonly limits?: WaitLimits;
  readonly store?: WaitRowStore;
  /** The App's checkers; without them no wait rests on anything external. */
  readonly checkers?: ConditionCheckers;
  readonly checkLane?: CheckLane;
}): WaitRegistry {
  const limits = input.limits ?? DEFAULT_WAIT_LIMITS;
  const held = new Map<string, HeldWait>();
  const listeners = new Set<(event: WaitEvent) => void>();
  const scope = { kind: "global" } as const;
  let checking: Promise<void> = Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  const announce = (event: WaitEvent): void => {
    for (const listener of listeners) {
      try { listener(event); } catch { /* a listener's failure is its own */ }
    }
  };
  /** Written before it is held: a wait the disk does not have is not one anybody may rely on. */
  const keep = async (wait: HeldWait, type: WaitEvent["type"]): Promise<HeldWait> => {
    const frozen = Object.freeze({ ...wait });
    if (input.store !== undefined) {
      const { ref, ...rest } = frozen;
      await input.store.put({ scope, id: ref.id, version: ROW_VERSION, shape: SHAPE, value: { id: ref.id, ...rest } });
    }
    held.set(frozen.ref.id, frozen);
    announce({ type, wait: frozen });
    return frozen;
  };
  const pattern = (match: string | undefined): RegExp | undefined => {
    if (match === undefined) return undefined;
    try { return new RegExp(match); } catch { return undefined; }
  };
  const bounded = (text: string): string => text.length > MAX_NOTE_CHARS ? `${text.slice(0, MAX_NOTE_CHARS - 1)}…` : text;

  const validate = (condition: WaitCondition): void => {
    if (condition.kind === "command") {
      if (typeof condition.task !== "string" || condition.task.length < 1) invalid("A wait on a command names its handle.");
      if (condition.until !== "exit" && condition.until !== "output") invalid('A wait on a command is until "exit" or "output".');
      if (condition.match !== undefined && pattern(condition.match) === undefined) invalid(`"${condition.match}" is not a valid regular expression.`);
      if (input.sources.command(condition.task) === undefined) invalid(`There is no background command ${condition.task}.`);
    } else if (condition.kind === "envelope") {
      if (input.sources.envelope(condition.envelope.id) === undefined) invalid(`There is no envelope ${condition.envelope.id}.`);
    } else if (condition.kind === "node") {
      if (input.sources.node(condition.board, condition.node) === undefined) invalid(`There is no step ${condition.node} on board ${condition.board}.`);
    } else if (condition.kind === "pending") {
      const question = input.sources.pending(condition.pending.id);
      if (question === undefined) invalid(`There is no question ${condition.pending.id}.`);
      // An approval answered "later" settles itself and opens a new one with no link back: it is not something to wait on.
      if (question?.kind === "effect-approval") invalid(`${condition.pending.id} is an approval of an effect, not a question; a wait rests on questions only.`);
    } else if (condition.kind === "external") {
      validateExternal(condition.check, input.checkers, limits.external);
    } else {
      invalid("Unknown wait condition.");
    }
  };

  /** The session a condition waits on: a request's recipient, a step's holder. A command or a question waits on none. */
  const sessionOf = (condition: WaitCondition): string | undefined =>
    condition.kind === "envelope" ? input.sources.envelope(condition.envelope.id)?.to
    : condition.kind === "node" ? input.sources.node(condition.board, condition.node)?.holder
    : undefined;
  /** A path of open waits from `from` back to `to`: waiting `to` on `from` would then close a circle nobody leaves. */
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

  /** One condition, in four states. A failure to look is unknown, said so, never swallowed into "not yet". */
  const observe = async (condition: WaitCondition, nowMs: number, waiter: string, last: ConditionObservation | undefined): Promise<ConditionObservation> => {
    try {
      // Looked at by its checker on its own schedule, never here: what the last look saw stands.
      if (condition.kind === "external") return last ?? { status: "pending", atMs: nowMs };
      if (condition.kind === "node") {
        const node = input.sources.node(condition.board, condition.node);
        if (node === undefined) return { status: "unknown", atMs: nowMs, note: "the step is gone" };
        const fact = node.endedAtMs === undefined ? {} : { factAtMs: node.endedAtMs };
        if (node.state === "succeeded") return { status: "satisfied", atMs: nowMs, ...fact };
        if (node.state === "failed" || node.state === "cancelled") return { status: "failed", atMs: nowMs, ...fact, note: node.state };
        if (node.state === "needs-reconciliation") return { status: "unknown", atMs: nowMs, note: "the step needs reconciliation" };
        // Back with the one waiting on it, unfinished (a subagent ended without finishing it): nobody else will end it.
        if (node.holder === waiter) return { status: "failed", atMs: nowMs, note: "back with you unfinished" };
        return { status: "pending", atMs: nowMs };
      }
      if (condition.kind === "envelope") {
        const reply = input.sources.replyTo(condition.envelope.id);
        if (reply !== undefined) return { status: "satisfied", atMs: nowMs, ...(reply.atMs === undefined ? {} : { factAtMs: reply.atMs }), source: { ref: reply.id } };
        const envelope = input.sources.envelope(condition.envelope.id);
        if (envelope === undefined) return { status: "unknown", atMs: nowMs, note: "the envelope is gone" };
        if (["rejected", "cancelled", "expired", "completed"].includes(envelope.state)) return { status: "failed", atMs: nowMs, note: envelope.state === "completed" ? "settled without an answer" : envelope.state };
        return { status: "pending", atMs: nowMs };
      }
      if (condition.kind === "command") {
        const task = input.sources.command(condition.task);
        if (task === undefined) return { status: "unknown", atMs: nowMs, note: `background command ${condition.task} is no longer known` };
        if (condition.until === "output") {
          const seen = await input.sources.commandOutput(condition.task, condition.cursor ?? 0, pattern(condition.match));
          if (seen?.matched !== undefined && (condition.match !== undefined || seen.text.length > 0)) {
            return { status: "satisfied", atMs: nowMs, note: bounded(condition.match === undefined ? "printed output" : `matched: ${seen.matched}`) };
          }
        }
        const fact = task.endedAtMs === undefined ? {} : { factAtMs: task.endedAtMs };
        if (task.state === "running") return { status: "pending", atMs: nowMs };
        if (task.state === "interrupted") return { status: "unknown", atMs: nowMs, ...fact, note: "interrupted" };
        if (task.state === "succeeded" && condition.until === "exit") return { status: "satisfied", atMs: nowMs, ...fact };
        const exit = task.exitCode === undefined ? "" : ` (exit ${String(task.exitCode)})`;
        return { status: "failed", atMs: nowMs, ...fact, note: bounded(`${task.state}${exit}`) };
      }
      const question = input.sources.pending(condition.pending.id);
      if (question === undefined) return { status: "unknown", atMs: nowMs, note: "the question is gone" };
      if (question.state === "settled") return { status: "satisfied", atMs: nowMs, source: { ref: condition.pending.id, version: String(condition.pending.revision) } };
      if (question.state === "open") return { status: "pending", atMs: nowMs };
      return { status: "failed", atMs: nowMs, note: question.state };
    } catch (error) {
      return { status: "unknown", atMs: nowMs, note: bounded(`could not look: ${error instanceof Error ? error.message : String(error)}`) };
    }
  };

  /**
   * Where a waiting wait stands now: its new observations, and whether it ended and how. A fact that happened by the
   * deadline counts even when it is seen after it; at the deadline what is still unknown needs reconciliation and what is
   * still pending has expired. An interrupted command will not say anything again, so it needs reconciliation at once.
   */
  const assess = async (wait: HeldWait, nowMs: number): Promise<{ readonly observations: ConditionObservation[]; readonly end?: Exclude<WaitState, "waiting" | "cancelled"> }> => {
    const looked = await Promise.all(wait.on.map((condition, index) => observe(condition, nowMs, wait.session.id, wait.observations[index])));
    const past = nowMs > wait.deadlineMs;
    // After the deadline a fact counts only when it happened by it (when the owner says when it happened).
    const observations = looked.map((one) => past && (one.status === "satisfied" || one.status === "failed") && one.factAtMs !== undefined && one.factAtMs > wait.deadlineMs
      ? { ...one, status: "pending" as const, note: "happened after the deadline" } : one);
    const verdict = judgeWait(wait.mode, wait.until, observations.map((one) => one.status));
    if (verdict !== "waiting") return { observations, end: verdict };
    const interrupted = wait.on.some((condition, index) => condition.kind === "command" && observations[index]?.status === "unknown" && observations[index]?.note === "interrupted");
    // A checker that stopped looking (refused, or unknown too many times in a row) will not say anything again either.
    const stopped = wait.checks?.progress.some((one) => one?.stopped !== undefined) === true;
    if (interrupted || stopped) return { observations, end: "needs-reconciliation" };
    if (past) return { observations, end: observations.some((one) => one.status === "unknown") ? "needs-reconciliation" : "expired" };
    return { observations };
  };

  const OUTCOME: Readonly<Record<Exclude<WaitState, "waiting">, WaitSettlement>> = {
    satisfied: "satisfied", failed: "failed", expired: "expired", cancelled: "cancelled", "needs-reconciliation": "needs-reconciliation",
  };
  /** The wait ended: written, then the step's continuation follows from it. */
  const settle = async (wait: HeldWait, state: Exclude<WaitState, "waiting">, observations: readonly ConditionObservation[], nowMs: number, note?: string,
    outcome: WaitSettlement = OUTCOME[state]): Promise<HeldWait> => {
    inFlight.get(wait.ref.id)?.abort();
    inFlight.delete(wait.ref.id);
    const ended = await keep({ ...wait, state, observations, settledAtMs: nowMs, ...(note === undefined ? {} : { note }),
      ...(outcome === "continued" ? { continued: true as const } : {}) }, "settled");
    await input.board.settle({ board: wait.scope.board, node: wait.scope.node, wait: wait.ref, outcome, onFailure: wait.onFailure, atMs: nowMs,
      ...(state === "needs-reconciliation" ? { reason: { code: "WAIT_NEEDS_RECONCILIATION" } } : {}) });
    return ended;
  };

  /** Look again later while a wait for output, or a deadline, needs it. */
  const schedule = (nowMs: number): void => {
    if (closed) return;
    if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
    const open = [...held.values()].filter((wait) => wait.state === "waiting");
    if (open.length < 1) return;
    const output = open.some((wait) => wait.on.some((one) => one.kind === "command" && one.until === "output"));
    const nextDeadline = Math.min(...open.map((wait) => wait.deadlineMs)) + 1 - nowMs;
    const delay = Math.max(0, Math.min(output ? OUTPUT_LOOK_MS : Number.POSITIVE_INFINITY, nextDeadline, 60 * 60 * 1000));
    timer = setTimeout(() => { timer = undefined; void input.now().then((at) => registry.check(at)).catch(() => undefined); }, delay);
    (timer as { unref?: () => void }).unref?.();
  };

  /** Looks in flight, by wait: aborted when the wait ends. At most one round per wait at a time. */
  const inFlight = new Map<string, AbortController>();
  /** The next round of looks at a wait's external conditions, in the check lane, when the first of them is due. */
  const plan = async (wait: HeldWait): Promise<HeldWait> => {
    const checks = wait.checks;
    if (checks === undefined || input.checkLane === undefined) return wait;
    const due = checks.progress.flatMap((one) => (one === null || one.stopped !== undefined || one.nextAtMs === undefined ? [] : [one.nextAtMs]));
    if (due.length < 1) return wait;
    const planned = checks.planned + 1;
    const kept = await keep({ ...wait, checks: { ...checks, planned } }, "observed");
    await input.checkLane.enqueue({ key: `${wait.ref.id}.${String(checks.generation)}.${String(planned)}`, session: wait.session, dueAtMs: Math.min(...due),
      wait: wait.ref.id, generation: checks.generation });
    return kept;
  };

  /** An open wait, or the reason it is not one. */
  const open = (id: string): HeldWait => {
    const wait = held.get(id);
    if (wait === undefined) return invalid(`There is no wait ${id}.`);
    if (wait.state !== "waiting") throw createPrologueError("TASKBOARD_CONFLICT", `Wait ${id} is already ${wait.state}.`);
    return wait;
  };
  /** After the look in progress, never beside it. */
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const run = checking.then(work);
    checking = run.then(() => undefined, () => undefined);
    return run;
  };

  const registry: WaitRegistry = {
    async arm(request, nowMs) {
      const arrangement = request.arrangement;
      if (arrangement.on.length < 1) invalid("A wait names what it waits for.");
      if (arrangement.on.length > limits.maxConditions) invalid(`A step waits on at most ${String(limits.maxConditions)} things at once.`);
      for (const condition of arrangement.on) validate(condition);
      if (!Number.isFinite(arrangement.deadlineMs) || arrangement.deadlineMs <= nowMs || arrangement.deadlineMs - nowMs > limits.maxDeadlineMs) {
        invalid(`A wait's deadline is in the future and at most ${String(limits.maxDeadlineMs)} ms away.`);
      }
      const ends = arrangement.afterwards === "end-step";
      if (arrangement.afterwards !== undefined && !ends && arrangement.afterwards !== "continue") invalid('What follows a wait is "continue" or "end-step".');
      // A run's own wait is for going on from: only the App ends a step with one.
      if (ends && request.by !== "app") invalid("Only the App's wait ends its step; a run's wait goes on from it.");
      const reason = request.reason.trim();
      if (reason.length < 1) invalid("Say what the step waits for.");
      if (reason.length > limits.maxReasonChars) invalid(`A wait's reason is at most ${String(limits.maxReasonChars)} characters.`);
      // Waiting on a session that (through others, perhaps) waits on this one would never end: refused, with the circle.
      for (const condition of arrangement.on) {
        const target = sessionOf(condition);
        if (target === undefined || target === request.session.id) continue;
        const circle = pathBack(target, request.session.id);
        if (circle !== undefined) {
          throw createPrologueError("WAIT_CYCLE",
            `Waiting on session ${target} would wait in a circle (${[request.session.id, ...circle].join(" → ")}): it is already waiting on this session. Answer what it waits for first, or go on another way.`);
        }
      }
      const on = arrangement.on.map((condition) => condition.kind === "external"
        ? { ...condition, check: { ...condition.check, schedule: clampSchedule(condition.check.schedule, limits.external) } } : condition);
      const external = on.some((condition) => condition.kind === "external");
      const wait: HeldWait = {
        ...arrangement, on, ref: mintRef("wait", input.newId()), session: request.session,
        ...(external ? { checks: { generation: 1, planned: 0, progress: on.map((condition) => condition.kind === "external"
          ? { attempt: 0, errors: 0, nextAtMs: nowMs + clampSchedule(condition.check.schedule, limits.external).firstMs } : null) } } : {}),
        ...(request.run === undefined ? {} : { run: request.run }), reason, by: request.by ?? "agent", state: "waiting",
        observations: arrangement.on.map(() => ({ status: "pending" as const, atMs: nowMs })), createdAtMs: nowMs,
      };
      // ① the board: the step's wait reference and an armed continuation (refused when the step already waits); for a wait
      // that ends its step, the reference only.
      await input.board.arm({ scope: arrangement.scope, wait: wait.ref, target: request.session, auto: arrangement.autoContinue, ...(ends ? { ends: true as const } : {}) });
      // ② the wait itself. A write that does not land undoes ①, so nothing is left armed on a wait that does not exist.
      let armed: HeldWait;
      try {
        armed = await keep(wait, "armed");
      } catch (error) {
        await input.board.settle({ board: arrangement.scope.board, node: arrangement.scope.node, wait: wait.ref, outcome: "cancelled", onFailure: arrangement.onFailure,
          reason: { code: "WAIT_NOT_WRITTEN" } });
        throw error;
      }
      // ③ a first look: what is already decided comes back now, and the run does not yield.
      const first = await assess(armed, nowMs);
      if (first.end === undefined) {
        const observed = await plan(await keep({ ...armed, observations: first.observations }, "observed"));
        schedule(nowMs);
        return { wait: observed, already: false };
      }
      const ended = await keep({ ...armed, state: first.end, observations: first.observations, settledAtMs: nowMs }, "settled");
      // Nobody runs a step its wait ends, so there is no run to hand the result to: the step ends with it now.
      await input.board.settle({ board: arrangement.scope.board, node: arrangement.scope.node, wait: wait.ref, outcome: ends ? OUTCOME[first.end] : "result-first",
        onFailure: arrangement.onFailure, atMs: nowMs, ...(ends && first.end === "needs-reconciliation" ? { reason: { code: "WAIT_NEEDS_RECONCILIATION" } } : {}) });
      return { wait: ended, already: true };
    },

    get(id) { return held.get(id); },

    list(filter) {
      return [...held.values()]
        .filter((wait) => (filter?.session === undefined || wait.session.id === filter.session)
          && (filter?.board === undefined || wait.scope.board === filter.board) && (filter?.node === undefined || wait.scope.node === filter.node)
          && (filter?.states === undefined || filter.states.includes(wait.state)))
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
    },

    check(nowMs) {
      // One look at a time: two overlapping looks could settle the same wait twice. A failure to write is the caller's to hear.
      const run = checking.then(async () => {
        for (const wait of [...held.values()]) {
          if (wait.state !== "waiting") continue;
          if (!input.sources.holds(wait.scope.board, wait.scope.node, wait.ref.id)) {
            await settle(wait, "cancelled", wait.observations, nowMs, "the step no longer waits on it");
            continue;
          }
          const now = await assess(wait, nowMs);
          if (held.get(wait.ref.id)?.state !== "waiting") continue;
          if (now.end !== undefined) await settle(wait, now.end, now.observations, nowMs);
          else if (JSON.stringify(now.observations.map((one) => [one.status, one.note])) !== JSON.stringify(wait.observations.map((one) => [one.status, one.note]))) {
            await keep({ ...wait, observations: now.observations }, "observed");
          }
        }
        schedule(nowMs);
      });
      checking = run.catch(() => undefined);
      return run;
    },

    cancel(id, nowMs, note) {
      // Observations stay as they were: stopping is never counted as satisfied.
      return inTurn(() => settle(open(id), "cancelled", open(id).observations, nowMs, note));
    },

    continueEarly(id, nowMs, note) {
      return inTurn(async () => {
        const wait = open(id);
        if (wait.afterwards === "end-step") {
          throw createPrologueError("TASKBOARD_CONFLICT", `Wait ${id} ends its step; nothing goes on from it early. Cancel it instead.`);
        }
        const ended = await settle(wait, "cancelled", wait.observations, nowMs, note ?? "went on before it was over", "continued");
        if (wait.onEarlyContinue === "cancel") {
          for (const [index, condition] of wait.on.entries()) {
            if (condition.kind !== "node" || wait.observations[index]?.status !== "pending") continue;
            await input.board.cancelStep({ board: condition.board, node: condition.node, note: `cancelled: the step waiting on it went on (${wait.reason})` });
          }
        }
        return ended;
      });
    },

    async runCheck(job) {
      const wait = held.get(job.wait);
      const checks = wait?.checks;
      if (wait === undefined || checks === undefined || wait.state !== "waiting" || checks.generation !== job.generation || input.checkers === undefined) return;
      if (inFlight.has(wait.ref.id)) return;
      // Due as of the job's own time at least: the lane fires a job once its time has come by the lane's clock.
      const startedAt = Math.max(await input.now(), job.dueAtMs ?? -Infinity);
      const due = wait.on.flatMap((condition, index) => {
        const progress = checks.progress[index];
        return condition.kind === "external" && progress !== null && progress !== undefined && progress.stopped === undefined && (progress.nextAtMs ?? Infinity) <= startedAt
          ? [{ index, check: condition.check, attempt: progress.attempt + 1 }] : [];
      });
      if (due.length < 1) return;
      const controller = new AbortController();
      inFlight.set(wait.ref.id, controller);
      const looks = await Promise.all(due.map(({ index, check, attempt }) => lookOnce({
        checkers: input.checkers as ConditionCheckers, signal: controller.signal, nowMs: input.now, timeoutMs: clampSchedule(check.schedule, limits.external).timeoutMs,
        request: { check, scope: { board: wait.scope.board, node: wait.scope.node, generation: wait.scope.generation }, wait: { ref: wait.ref, checkGeneration: checks.generation }, attempt },
      }).then((look) => ({ index, attempt, look }))));
      if (inFlight.get(wait.ref.id) === controller) inFlight.delete(wait.ref.id);
      await inTurn(async () => {
        const current = held.get(job.wait);
        const now = await input.now();
        // Counts for nothing: the wait ended or moved on to another generation, the step no longer holds it, or past the deadline.
        if (current === undefined || current.state !== "waiting" || current.checks?.generation !== job.generation || controller.signal.aborted) return;
        if (!input.sources.holds(current.scope.board, current.scope.node, current.ref.id) || now > current.deadlineMs) return;
        const observations = [...current.observations];
        const progress = [...(current.checks?.progress ?? [])];
        for (const { index, attempt, look } of looks) {
          const condition = current.on[index];
          if (condition?.kind !== "external") continue;
          const { stop, ...seen } = look;
          observations[index] = seen;
          const errors = seen.status === "unknown" ? (progress[index]?.errors ?? 0) + 1 : 0;
          const schedule = clampSchedule(condition.check.schedule, limits.external);
          const tooMany = errors >= schedule.maxErrors ? { code: "CHECKER_TOO_MANY_UNKNOWNS" } : undefined;
          const stopped = stop ?? tooMany;
          // From the later of now and when this round was due: the next round is always later than this one, whatever the clock does.
          progress[index] = { attempt, errors, ...(stopped === undefined ? { nextAtMs: Math.max(now, startedAt) + nextDelay(schedule, attempt) } : { stopped }) };
        }
        const looked: HeldWait = { ...current, observations, checks: { ...current.checks!, progress } };
        const verdict = await assess(looked, now);
        if (verdict.end !== undefined) {
          await settle(looked, verdict.end, verdict.observations, now);
          return;
        }
        await plan(await keep({ ...looked, observations: verdict.observations }, "observed"));
      });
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
      // A look that was in flight when the process went is void (the generation moves on); a waiting wait gets one look now,
      // not the ones it missed.
      const nowMs = await input.now();
      for (const wait of [...held.values()]) {
        if (wait.state !== "waiting" || wait.checks === undefined) continue;
        const progress = wait.checks.progress.map((one) => (one === null || one.stopped !== undefined ? one : { ...one, nextAtMs: nowMs }));
        await plan(await keep({ ...wait, checks: { generation: wait.checks.generation + 1, planned: 0, progress } }, "observed"));
      }
    },

    close() {
      closed = true;
      if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
    },
  };
  return registry;
}
