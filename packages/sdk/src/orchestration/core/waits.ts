import { armBoundedTimeout, createPrologueError, isPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { stripUndeclaredArgs } from "../../tool/core/index.js";
import { createWaitObservations } from "./wait-observations.js";
import { WAIT_ROW_VERSION, WAIT_ROW_SHAPE, readStoredWait } from "./wait-retention.js";
import type { BackgroundTask } from "./background.js";
import type { BoardScope, NodeState, WaitSettlement } from "./taskboard.js";
import {
  clampSchedule, DEFAULT_EXTERNAL_LIMITS, lookOnce, nextDelay,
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
  /**
   * A step of a task board ends. With `asks`, the step's holder asking a question (an open question of its session, never an
   * approval) prepared at or after `since` counts as well: the one waiting hears of it rather than waiting until the end.
   */
  | { readonly kind: "node"; readonly board: string; readonly node: string; readonly asks?: { readonly since?: number } }
  /** A request envelope is answered (or turned down). */
  | { readonly kind: "envelope"; readonly envelope: ExactRef<"envelope"> }
  /**
   * A background command exits (`exit`), or prints a line matching `match` when given (`output`): on stdout from `cursor`, or
   * on stderr from `errCursor`. Registered with a `cursor` and no `errCursor`, the wait records where stderr stood then, so
   * what it already held does not count as new.
   */
  | { readonly kind: "command"; readonly task: string; readonly until: "exit" | "output"; readonly match?: string; readonly cursor?: number; readonly errCursor?: number }
  /**
   * A question asked of the person is answered, or an effect's approval is decided: allowed is satisfied; denied (or adjusted)
   * fails; answered "later" still waits, on the approval that replaced it.
   */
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
  /** Optional absolute wall-clock time in milliseconds. Omit to wait without a deadline. */
  readonly deadlineMs?: number;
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
  /** New output since `cursor` (stdout) and `errCursor` (stderr; the start when not given). `errCursor`: where stderr ends now. */
  commandOutput(id: string, cursor: number, match?: RegExp, errCursor?: number): Promise<{ readonly text: string; readonly cursor: number; readonly matched?: string; readonly errCursor?: number } | undefined>;
  envelope(id: string): { readonly state: string; readonly from: string; readonly to: string } | undefined;
  /** The first answer to an envelope. */
  replyTo(id: string): { readonly id: string; readonly atMs?: number } | undefined;
  /** A step, with the session that holds it when one does, and when it ended. */
  node(board: string, node: string): { readonly state: NodeState; readonly holder?: string; readonly endedAtMs?: number } | undefined;
  /** The latest open question (never an approval) asked by the session that holds a step, when one is open. */
  question?(board: string, node: string): { readonly id: string; readonly revision: number; readonly askedAtMs: number } | undefined;
  /**
   * A question's state. `session`: the session that asked it, when one did. For an effect's approval, the state of its effect's
   * current approval (one answered "later" stays open), and `denied` when it was settled without being given.
   */
  pending(id: string): { readonly kind: string; readonly state: "open" | "settled" | "expired" | "cancelled"; readonly session?: string; readonly denied?: true } | undefined;
  /** Whether the step still holds this wait. A step that changed hands, or arms another, no longer does. */
  holds(board: string, node: string, wait: string): boolean;
  /**
   * The sessions a run's wait may rest on: its own, the ones it descends from, and the subagents it dispatched (directly
   * or not). Without it a run's wait rests on its own session's work only. The App's own waits are not limited by it.
   */
  related?(session: string): ReadonlySet<string>;
  /** The App's board rule (`createRuntime({ boardAccess })`): may a run in this session wait on a step of this board. Without it, any board. */
  readsBoard?(session: string, board: string): boolean;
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
  /** How far ahead an explicitly requested deadline may be. */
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
  put(input: { readonly scope: { readonly kind: "global" }; readonly id: string; readonly version: number; readonly shape: number; readonly value: StoredWait; readonly expectedAt?: number; readonly beforeCommit?: () => Promise<void | (() => void)> }): Promise<unknown>;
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
    /** The run arming it has already ended: a result already in makes the continuation eligible, not one that came first. */
    readonly runEnded?: boolean;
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
const RUN_STOPPED_NOTE = "the run was stopped";
const MAX_BOARD_SETTLE_ATTEMPTS = 8;
const MAX_BOARD_SETTLE_BACKOFF_MS = 60_000;
const PERMANENT_BOARD_SETTLE_CODES = new Set([
  "TASKBOARD_CONFLICT",
  "TASKBOARD_NOT_FOUND",
  "TASKBOARD_STALE_GENERATION",
  "TASKBOARD_ACCESS_DENIED",
  "TASKBOARD_CONTINUATION_CONFLICT",
  "PERMISSION_DENIED",
  "SESSION_PURGED",
  "SESSION_NOT_ACTIVE",
  "RUNTIME_NOT_READY",
]);

function isPermanentBoardSettleError(error: unknown): boolean {
  return isPrologueError(error) && PERMANENT_BOARD_SETTLE_CODES.has(error.code);
}

const invalid = (message: string): never => { throw createPrologueError("WAIT_CONDITION_INVALID", message); };

/** A wait in a few lines for the model and the person: how it stands, and each condition with what was last seen of it. */
export function describeWait(wait: HeldWait): string {
  const name = (condition: WaitCondition): string => condition.kind === "node"
    ? `step ${condition.node} of board ${condition.board}${condition.asks === undefined ? "" : " (or a question it asks)"}`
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
    // Any: the first to settle decides (a success among those settled wins). All: every one settles, and any failure fails it.
    if (mode === "any") {
      if (statuses.some((status) => status === "satisfied")) return "satisfied";
      return statuses.some((status) => status === "failed") ? "failed" : "waiting";
    }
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

interface WaitRegistryInput {
  readonly newId: () => string;
  readonly sources: WaitSources;
  readonly board: WaitBoard;
  readonly now: () => Promise<number>;
  readonly limits?: WaitLimits;
  readonly store?: WaitRowStore;
  /** The App's checkers; without them no wait rests on anything external. */
  readonly checkers?: ConditionCheckers;
  readonly checkLane?: CheckLane;
}
interface WaitSessionAccess {
  authorize(ref: ExactRef<"session">): Promise<() => void>;
  present(ref: ExactRef<"session">): Promise<boolean>;
  effect<T>(ref: ExactRef<"session">, work: (current: () => void) => Promise<T>): Promise<T>;
}
interface WaitRecovery {
  readonly wasRunCancelled: (session: string, run: string) => Promise<boolean>;
  readonly access: WaitSessionAccess;
  readonly retention: { read(): Promise<readonly StoredWait[]>; purgeSession(ref: ExactRef<"session">, current: () => void): Promise<void> };
}

const OUTCOME: Readonly<Record<Exclude<WaitState, "waiting">, WaitSettlement>> = {
  satisfied: "satisfied", failed: "failed", expired: "expired", cancelled: "cancelled", "needs-reconciliation": "needs-reconciliation",
};

export function createStandaloneWaitRegistry(input: WaitRegistryInput): WaitRegistry { return createWaitRegistry(input).registry; }

/**
 * An external condition as a wait holds it: the schedule clamped to the App's bounds, and the parameters stripped to what
 * the checker's closed schema declares (the same whitelist a tool's arguments go through).
 */
function heldExternal(condition: Extract<WaitCondition, { kind: "external" }>, checkers: ConditionCheckers | undefined, limits: ExternalLimits): WaitCondition {
  const declared = checkers?.describe(condition.check.checker.id, condition.check.checker.version)?.params;
  return { ...condition, check: { ...condition.check, schedule: clampSchedule(condition.check.schedule, limits), params: stripUndeclaredArgs(declared, condition.check.params) } };
}

export function createWaitRegistry(input: WaitRegistryInput, recovery?: WaitRecovery) {
  /** A wait for new output from a stdout cursor: stderr counts from where it stands now (read once; unread, from the start). */
  const stderrFrom = async (condition: Extract<WaitCondition, { kind: "command" }>): Promise<WaitCondition> => {
    if (condition.until !== "output" || condition.cursor === undefined || condition.errCursor !== undefined) return condition;
    const now = await input.sources.commandOutput(condition.task, condition.cursor, undefined, Number.MAX_SAFE_INTEGER).catch(() => undefined);
    return now?.errCursor === undefined ? condition : { ...condition, errCursor: now.errCursor };
  };
  const limits = input.limits ?? DEFAULT_WAIT_LIMITS;
  const held = new Map<string, HeldWait>(), listeners = new Set<(event: WaitEvent) => void>(), inFlight = new Map<string, AbortController>();
  interface PendingBoardSettle {
    readonly board: string;
    readonly node: string;
    readonly waitRef: ExactRef<"wait">;
    readonly onFailure: "block" | "continue";
    readonly session?: ExactRef<"session">;
    readonly outcome: WaitSettlement;
    readonly atMs?: number;
    readonly reason?: { readonly code: string };
    readonly attempts: number;
    readonly nextAtMs: number;
  }
  /** 等待已落盘为终态但 `board.settle()` 暂未落地：按有限指数退避重试，区分瞬态错误与永久冲突，避免 1s 永久风暴或裂脑死锁。 */
  const pendingBoardSettle = new Map<string, PendingBoardSettle>();
  const scope = { kind: "global" } as const;
  let checking: Promise<void> = Promise.resolve(), disarmTimer: (() => void) | undefined, closed = false;
  const announce = (event: WaitEvent): void => {
    for (const listener of listeners) {
      try { listener(event); } catch { /* a listener's failure is its own */ }
    }
  };
  const keep = async (wait: HeldWait, type: WaitEvent["type"], current: () => void): Promise<HeldWait> => {
    current(); const frozen = freezeWait(wait);
    if (input.store !== undefined) {
      const { ref, ...rest } = frozen;
      await input.store.put({ scope, id: ref.id, version: WAIT_ROW_VERSION, shape: WAIT_ROW_SHAPE, value: { id: ref.id, ...rest },
        ...(type === "armed" ? { expectedAt: 0 } : {}), beforeCommit: async () => { current(); return current; } });
    }
    current(); held.set(frozen.ref.id, frozen);
    announce({ type, wait: frozen });
    return frozen;
  };
  const effect = <T>(wait: Pick<HeldWait, "session">, work: (current: () => void) => Promise<T>): Promise<T> => {
    const guarded = (current: () => void) => work(() => { current(); if (closed) throw createPrologueError("RUNTIME_NOT_READY", "The wait registry is closed."); });
    return recovery === undefined ? guarded(() => undefined) : recovery.access.effect(wait.session, guarded);
  };
  const { validate, sessionOf, pathBack, assess } = createWaitObservations(input, held, limits);
  const enqueueBoardSettle = (
    item: Omit<PendingBoardSettle, "attempts" | "nextAtMs">,
    nowMs: number,
  ): void => {
    if (closed) return;
    if (item.session !== undefined && !held.has(item.waitRef.id)) return;
    const prev = pendingBoardSettle.get(item.waitRef.id);
    const attempts = (prev?.attempts ?? 0) + 1;
    if (attempts > MAX_BOARD_SETTLE_ATTEMPTS) {
      pendingBoardSettle.delete(item.waitRef.id);
      return;
    }
    const backoff = Math.min(MAX_BOARD_SETTLE_BACKOFF_MS, OUTPUT_LOOK_MS * (2 ** (attempts - 1)));
    pendingBoardSettle.set(item.waitRef.id, { ...item, attempts, nextAtMs: nowMs + backoff });
    schedule(nowMs);
  };
  const settleBoard = async (
    ended: HeldWait,
    outcome: WaitSettlement,
    atMs: number,
    nowMs: number,
    current: () => void,
    reason?: { readonly code: string },
  ): Promise<void> => {
    current();
    try {
      await input.board.settle({
        board: ended.scope.board,
        node: ended.scope.node,
        wait: ended.ref,
        outcome,
        onFailure: ended.onFailure,
        atMs,
        ...(reason === undefined ? {} : { reason }),
      });
      pendingBoardSettle.delete(ended.ref.id);
    } catch (error) {
      if (isPermanentBoardSettleError(error)) {
        pendingBoardSettle.delete(ended.ref.id);
      } else {
        // 等待已落盘为终态且遇瞬态错误：仅当未关闭且等待仍在 held 中时入队有限指数退避重试，并在所有入口点挂表。
        enqueueBoardSettle({
          board: ended.scope.board,
          node: ended.scope.node,
          waitRef: ended.ref,
          onFailure: ended.onFailure,
          session: ended.session,
          outcome,
          atMs,
          ...(reason === undefined ? {} : { reason }),
        }, nowMs);
      }
      throw error;
    }
  };
  const settle = async (wait: HeldWait, state: Exclude<WaitState, "waiting">, observations: readonly ConditionObservation[], nowMs: number, current: () => void, note?: string,
    outcome: WaitSettlement = OUTCOME[state]): Promise<HeldWait> => {
    inFlight.get(wait.ref.id)?.abort(); inFlight.delete(wait.ref.id);
    const ended = await keep({ ...wait, state, observations, settledAtMs: nowMs, ...(note === undefined ? {} : { note }),
      ...(outcome === "continued" ? { continued: true as const } : {}) }, "settled", current);
    await settleBoard(
      ended,
      outcome,
      nowMs,
      nowMs,
      current,
      state === "needs-reconciliation" ? { code: "WAIT_NEEDS_RECONCILIATION" } : undefined,
    );
    return ended;
  };
  const schedule = (nowMs: number): void => {
    if (closed) return;
    disarmTimer?.();
    disarmTimer = undefined;
    const open = [...held.values()].filter((wait) => wait.state === "waiting");
    if (open.length < 1 && pendingBoardSettle.size < 1) return;
    const output = open.some((wait) => wait.on.some((one) => one.kind === "command" && one.until === "output"));
    const earliestDeadline = open.reduce((earliest, wait) => Math.min(earliest, wait.deadlineMs ?? Infinity), Infinity);
    const nextDeadline = earliestDeadline + 1 - nowMs;
    const nextPending = pendingBoardSettle.size > 0
      ? Math.min(...[...pendingBoardSettle.values()].map((one) => one.nextAtMs)) - nowMs
      : Number.POSITIVE_INFINITY;
    const next = Math.min(output ? OUTPUT_LOOK_MS : Number.POSITIVE_INFINITY, nextDeadline, nextPending);
    if (!Number.isFinite(next)) return;
    const delay = Math.max(0, Math.min(next, 60 * 60 * 1000));
    disarmTimer = armBoundedTimeout(delay, () => {
      disarmTimer = undefined;
      void input.now().then((at) => runCheckPass(at, true)).catch(() => undefined);
    });
  };
  const plan = async (wait: HeldWait, current: () => void): Promise<HeldWait> => {
    const checks = wait.checks;
    if (checks === undefined || input.checkLane === undefined) return wait;
    const due = checks.progress.flatMap((one) => (one === null || one.stopped !== undefined || one.nextAtMs === undefined ? [] : [one.nextAtMs]));
    if (due.length < 1) return wait;
    const planned = checks.planned + 1;
    const kept = await keep({ ...wait, checks: { ...checks, planned } }, "observed", current);
    current(); await input.checkLane.enqueue({ key: `${wait.ref.id}.${String(checks.generation)}.${String(planned)}`, session: wait.session, dueAtMs: Math.min(...due),
      wait: wait.ref.id, generation: checks.generation });
    return kept;
  };
  const open = (id: string): HeldWait => {
    const wait = held.get(id);
    if (wait === undefined) return invalid(`There is no wait ${id}.`);
    if (wait.state !== "waiting") throw createPrologueError("TASKBOARD_CONFLICT", `Wait ${id} is already ${wait.state}.`);
    return wait;
  };
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const run = checking.then(work);
    checking = run.then(() => undefined, () => undefined);
    return run;
  };

  const registry: WaitRegistry = {
    async arm(submitted, nowMs) {
      const request = structuredClone(submitted);
      return inTurn(() => effect(request, async current => {
        const arrangement = request.arrangement;
        if (arrangement.on.length < 1) invalid("A wait names what it waits for.");
        if (arrangement.on.length > limits.maxConditions) invalid(`A step waits on at most ${String(limits.maxConditions)} things at once.`);
        // A run's wait rests only on its own session's work and its lineage's; the App's own call (trusted) is not limited.
        for (const condition of arrangement.on) validate(condition, request.by !== "agent" ? undefined : { session: request.session.id });
        const { deadlineMs } = arrangement;
        if (deadlineMs !== undefined && (!Number.isFinite(deadlineMs) || deadlineMs <= nowMs || deadlineMs - nowMs > limits.maxDeadlineMs)) {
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
        const on = await Promise.all(arrangement.on.map(async (condition) => condition.kind === "external" ? heldExternal(condition, input.checkers, limits.external)
          : condition.kind === "command" ? stderrFrom(condition) : condition));
        const external = on.some((condition) => condition.kind === "external");
        const wait: HeldWait = {
          ...arrangement, on, ref: mintRef("wait", input.newId()), session: request.session,
          ...(external ? { checks: { generation: 1, planned: 0, progress: on.map((condition) => condition.kind === "external"
            ? { attempt: 0, errors: 0, nextAtMs: nowMs + clampSchedule(condition.check.schedule, limits.external).firstMs } : null) } } : {}),
          ...(request.run === undefined ? {} : { run: request.run }), reason, by: request.by ?? "agent", state: "waiting",
          observations: arrangement.on.map(() => ({ status: "pending" as const, atMs: nowMs })), createdAtMs: nowMs,
        };
        const { ref, ...value } = wait;
        readStoredWait({ id: ref.id, version: WAIT_ROW_VERSION, shape: WAIT_ROW_SHAPE, value: { id: ref.id, ...value } });
        // ① the board: the step's wait reference and an armed continuation (refused when the step already waits); for a wait
        // that ends its step, the reference only.
        current(); await input.board.arm({ scope: arrangement.scope, wait: wait.ref, target: request.session, auto: arrangement.autoContinue, ...(ends ? { ends: true as const } : {}) });
        // ② the wait itself. A write that does not land undoes ①, so nothing is left armed on a wait that does not exist.
        let armed: HeldWait;
        try {
          armed = await keep(wait, "armed", current);
        } catch (error) {
          current(); await input.board.settle({ board: arrangement.scope.board, node: arrangement.scope.node, wait: wait.ref, outcome: "cancelled", onFailure: arrangement.onFailure,
            reason: { code: "WAIT_NOT_WRITTEN" } });
          throw error;
        }
        // ③ a first look: what is already decided comes back now, and the run does not yield.
        const first = await assess(armed, nowMs);
        if (first.end === undefined) {
          const observed = await plan(await keep({ ...armed, observations: first.observations }, "observed", current), current);
          schedule(nowMs);
          return { wait: observed, already: false };
        }
        const ended = await keep({ ...armed, state: first.end, observations: first.observations, settledAtMs: nowMs }, "settled", current);
        // No run to hand the result to (a wait that ends its step, or one armed after its run ended): it settles as its own.
        await settleBoard(
          ended,
          ends || request.runEnded === true ? OUTCOME[first.end] : "result-first",
          nowMs,
          nowMs,
          current,
          ends && first.end === "needs-reconciliation" ? { code: "WAIT_NEEDS_RECONCILIATION" } : undefined,
        );
        return { wait: ended, already: true };
      }));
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
      return runCheckPass(nowMs, false);
    },

    cancel(id, nowMs, note) {
      // Observations stay as they were: stopping is never counted as satisfied.
      return inTurn(() => { const wait = open(id); return effect(wait, current => settle(wait, "cancelled", wait.observations, nowMs, current, note)); });
    },

    continueEarly(id, nowMs, note) {
      return inTurn(async () => {
        const wait = open(id);
        return effect(wait, async current => {
          if (wait.afterwards === "end-step") {
            throw createPrologueError("TASKBOARD_CONFLICT", `Wait ${id} ends its step; nothing goes on from it early. Cancel it instead.`);
          }
          let ended: HeldWait;
          let firstError: unknown;
          let failed = false;
          try {
            ended = await settle(wait, "cancelled", wait.observations, nowMs, current, note ?? "went on before it was over", "continued");
          } catch (error) {
            // 若等待本身尚未落盘为 cancelled(continued)，直接抛出；若仅 settleBoard 暂败，照常执行子步骤取消。
            const stored = held.get(id);
            if (stored === undefined || stored.state !== "cancelled" || stored.continued !== true) {
              throw error;
            }
            ended = stored;
            failed = true;
            firstError = error;
          }
          if (wait.onEarlyContinue === "cancel") {
            for (const [index, condition] of wait.on.entries()) {
              if (condition.kind !== "node" || wait.observations[index]?.status !== "pending") continue;
              current();
              try {
                await input.board.cancelStep({ board: condition.board, node: condition.node, note: `cancelled: the step waiting on it went on (${wait.reason})` });
              } catch (cancelError) {
                if (!failed) { failed = true; firstError = cancelError; }
              }
            }
          }
          if (failed) throw firstError;
          return ended;
        });
      });
    },

    async runCheck(job) {
      const wait = held.get(job.wait);
      const checks = wait?.checks;
      if (wait === undefined || checks === undefined || wait.state !== "waiting" || checks.generation !== job.generation || input.checkers === undefined) return;
      if (inFlight.has(wait.ref.id)) return;
      // Due as of the job's own time at least: the lane fires a job once its time has come by the lane's clock.
      const admitted = recovery === undefined ? () => undefined : await recovery.access.authorize(wait.session);
      const startedAt = Math.max(await input.now(), job.dueAtMs ?? -Infinity);
      admitted(); if (closed || held.get(wait.ref.id) !== wait) return;
      const due = wait.on.flatMap((condition, index) => {
        const progress = checks.progress[index];
        return condition.kind === "external" && progress !== null && progress !== undefined && progress.stopped === undefined && (progress.nextAtMs ?? Infinity) <= startedAt
          ? [{ index, check: condition.check, attempt: progress.attempt + 1 }] : [];
      });
      if (due.length < 1) return;
      const controller = new AbortController();
      inFlight.set(wait.ref.id, controller);
      let looks: { index: number; attempt: number; look: Awaited<ReturnType<typeof lookOnce>> }[];
      try {
        admitted();
        looks = await Promise.all(due.map(({ index, check, attempt }) => lookOnce({
          checkers: input.checkers as ConditionCheckers, signal: controller.signal, nowMs: input.now, timeoutMs: clampSchedule(check.schedule, limits.external).timeoutMs,
          request: { check, scope: { board: wait.scope.board, node: wait.scope.node, generation: wait.scope.generation }, wait: { ref: wait.ref, checkGeneration: checks.generation }, attempt },
        }).then((look) => ({ index, attempt, look }))));
      } finally { if (inFlight.get(wait.ref.id) === controller) inFlight.delete(wait.ref.id); }
      await inTurn(async () => {
        const current = held.get(job.wait);
        const now = await input.now();
        // Counts for nothing: the wait ended or moved on to another generation, the step no longer holds it, or past the deadline.
        if (current === undefined || current.state !== "waiting" || current.checks?.generation !== job.generation || controller.signal.aborted) return;
        if (!input.sources.holds(current.scope.board, current.scope.node, current.ref.id) || (current.deadlineMs !== undefined && now > current.deadlineMs)) return;
        await effect(current, async assertCurrent => {
          const observations = [...current.observations];
          const progress = [...(current.checks?.progress ?? [])];
          for (const { index, attempt, look } of looks) {
            const condition = current.on[index];
            if (condition?.kind !== "external") continue;
            const { stop, ...seen } = look;
            const errors = seen.status === "unknown" ? (progress[index]?.errors ?? 0) + 1 : 0;
            const schedule = clampSchedule(condition.check.schedule, limits.external);
            const tooMany = errors >= schedule.maxErrors ? { code: "CHECKER_TOO_MANY_UNKNOWNS" } : undefined;
            const stopped = stop ?? tooMany;
            // A checker only looks: unknown too many times in a row is a failed condition (judged with the group, by onFailure),
            // not something to reconcile, since nothing was sent anywhere. The last error's code stays on it.
            const note = `no answer after ${String(errors)} looks in a row${seen.note === undefined ? "" : `: ${seen.note}`}`;
            observations[index] = stop === undefined && tooMany !== undefined ? { ...seen, status: "failed", note: note.slice(0, 400) } : seen;
            // From the later of now and when this round was due: the next round is always later than this one, whatever the clock does.
            progress[index] = { attempt, errors, ...(stopped === undefined ? { nextAtMs: Math.max(now, startedAt) + nextDelay(schedule, attempt) } : { stopped }) };
          }
          const looked: HeldWait = { ...current, observations, checks: { ...current.checks!, progress } };
          const verdict = await assess(looked, now);
          if (verdict.end !== undefined) {
            await settle(looked, verdict.end, verdict.observations, now, assertCurrent);
            return;
          }
          await plan(await keep({ ...looked, observations: verdict.observations }, "observed", assertCurrent), assertCurrent);
        });
      });
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    async hydrate() {
      if (input.store === undefined) return;
      const rows = recovery === undefined ? (await input.store.list(scope)).map(row => row.value) : await recovery.retention.read();
      const nowMs = await input.now();
      for (const row of rows) {
        const { id, ...rest } = row;
        if (recovery !== undefined && !await recovery.access.present(rest.session)) continue;
        const wait: HeldWait = { ref: mintRef("wait", id), ...rest };
        // Honour a committed stop before making this row available to queued checks.
        // Boot reconciles the board from the terminal row after all waits have been read.
        if (wait.state === "waiting" && wait.run !== undefined && await recovery?.wasRunCancelled(wait.session.id, wait.run.id)) {
          await effect(wait, current => keep({ ...wait, state: "cancelled", settledAtMs: nowMs, note: RUN_STOPPED_NOTE }, "settled", current));
        } else {
          held.set(id, freezeWait(wait));
        }
      }
      // A look that was in flight when the process went is void (the generation moves on); a waiting wait gets one look now,
      // not the ones it missed.
      for (const wait of [...held.values()]) {
        const checks = wait.checks;
        if (wait.state !== "waiting" || checks === undefined) continue;
        const progress = checks.progress.map((one) => (one === null || one.stopped !== undefined ? one : { ...one, nextAtMs: nowMs }));
        await effect(wait, async current => plan(await keep({ ...wait, checks: { generation: checks.generation + 1, planned: 0, progress } }, "observed", current), current));
      }
    },

    close() {
      closed = true;
      for (const controller of inFlight.values()) controller.abort();
      inFlight.clear();
      pendingBoardSettle.clear();
      disarmTimer?.();
      disarmTimer = undefined;
    },
  };
  const retryPendingSettle = async (pending: PendingBoardSettle, nowMs: number): Promise<void> => {
    const attempt = async (current: () => void): Promise<void> => {
      current();
      try {
        await input.board.settle({
          board: pending.board,
          node: pending.node,
          wait: pending.waitRef,
          outcome: pending.outcome,
          onFailure: pending.onFailure,
          ...(pending.atMs === undefined ? {} : { atMs: pending.atMs }),
          ...(pending.reason === undefined ? {} : { reason: pending.reason }),
        });
        pendingBoardSettle.delete(pending.waitRef.id);
      } catch (error) {
        if (isPermanentBoardSettleError(error)) {
          pendingBoardSettle.delete(pending.waitRef.id);
        } else {
          enqueueBoardSettle(pending, nowMs);
        }
        throw error;
      }
    };
    if (pending.session !== undefined) {
      await effect({ session: pending.session }, attempt);
    } else {
      await attempt(() => {
        if (closed) throw createPrologueError("RUNTIME_NOT_READY", "The wait registry is closed.");
      });
    }
  };
  const runCheckPass = (nowMs: number, respectBackoff: boolean): Promise<void> => {
    const run = checking.then(async () => {
      let firstError: unknown;
      let failed = false;
      try {
        for (const [id, pending] of [...pendingBoardSettle]) {
          if (respectBackoff && nowMs < pending.nextAtMs) continue;
          try {
            if (!input.sources.holds(pending.board, pending.node, pending.waitRef.id)) {
              pendingBoardSettle.delete(id);
              continue;
            }
            await retryPendingSettle(pending, nowMs);
          } catch (error) { if (!failed) { failed = true; firstError = error; } }
        }
        for (const wait of [...held.values()]) {
          if (wait.state !== "waiting") continue;
          try {
            if (!input.sources.holds(wait.scope.board, wait.scope.node, wait.ref.id)) {
              await effect(wait, current => settle(wait, "cancelled", wait.observations, nowMs, current, "the step no longer waits on it"));
              continue;
            }
            const now = await assess(wait, nowMs);
            if (held.get(wait.ref.id)?.state !== "waiting") continue;
            const end = now.end;
            if (end !== undefined) await effect(wait, current => settle(wait, end, now.observations, nowMs, current));
            else if (JSON.stringify(now.observations.map((one) => [one.status, one.note])) !== JSON.stringify(wait.observations.map((one) => [one.status, one.note]))) {
              await effect(wait, current => keep({ ...wait, observations: now.observations }, "observed", current));
            }
          } catch (error) { if (!failed) { failed = true; firstError = error; } }
        }
      } finally { schedule(nowMs); }
      if (failed) throw firstError;
    });
    checking = run.catch(() => undefined);
    return run;
  };
  return {
    registry,
    cancelRunWaits(session: string, run: string): Promise<void> {
      return inTurn(async () => {
        for (const wait of held.values()) {
          if (wait.state === "waiting" && wait.session.id === session && wait.run?.id === run) {
            await effect(wait, async current => settle(wait, "cancelled", wait.observations, await input.now(), current, RUN_STOPPED_NOTE));
          }
        }
      });
    },
    queueBoardSettle(entry: {
      readonly board: string;
      readonly node: string;
      readonly waitRef: ExactRef<"wait">;
      readonly onFailure: "block" | "continue";
      readonly session?: ExactRef<"session">;
      readonly outcome: WaitSettlement;
      readonly atMs?: number;
      readonly reason?: { readonly code: string };
      readonly nowMs: number;
      readonly error?: unknown;
    }): void {
      if (entry.error !== undefined && isPermanentBoardSettleError(entry.error)) return;
      enqueueBoardSettle({
        board: entry.board,
        node: entry.node,
        waitRef: entry.waitRef,
        onFailure: entry.onFailure,
        ...(entry.session === undefined ? {} : { session: entry.session }),
        outcome: entry.outcome,
        ...(entry.atMs === undefined ? {} : { atMs: entry.atMs }),
        ...(entry.reason === undefined ? {} : { reason: entry.reason }),
      }, entry.nowMs);
    },
    async purgeSession(ref: ExactRef<"session">, current: () => void): Promise<void> {
      current();
      for (const wait of held.values()) if (wait.session.id === ref.id) { inFlight.get(wait.ref.id)?.abort(); inFlight.delete(wait.ref.id); pendingBoardSettle.delete(wait.ref.id); held.delete(wait.ref.id); }
      await recovery?.retention.purgeSession(ref, current);
    },
  };
}

function freezeWait(wait: HeldWait): HeldWait {
  const freeze = (value: unknown): void => { if (value && typeof value === "object") { for (const child of Object.values(value)) freeze(child); Object.freeze(value); } };
  const copy = structuredClone(wait); freeze(copy); return copy;
}
