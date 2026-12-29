import { createWakeTimer, createPrologueError, isPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { stripUndeclaredArgs } from "../../tool/core/index.js";
import { createWaitObservations, judgeObserved } from "./wait-observations.js";
import { WAIT_ROW_SHAPE, readStoredWait, type createWaitRetention } from "./wait-retention.js";
import { describeCommandProgress, type CommandProgress, type CommandObservation, type BackgroundTask } from "./background.js";
import type { BoardScope, NodeState, WaitSettlement } from "./taskboard.js";
import {
  checkNote, clampSchedule, DEFAULT_EXTERNAL_LIMITS, lookOnce, nextDelay, validateExternal,
  type CheckProgress, type CheckSchedule, type ConditionCheckers, type ExternalCheck, type ExternalLimits,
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
   * on stderr from `stderrCursor`. Registered with a `cursor` and no `stderrCursor`, the wait records where stderr stood then, so
   * what it already held does not count as new.
   */
  | { readonly kind: "command"; readonly task: string; readonly until: "exit" | "output"; readonly match?: string; readonly cursor?: number; readonly stderrCursor?: number }
  /**
   * A question asked of the person is answered, or an effect's approval is decided: allowed is satisfied; denied (or adjusted)
   * fails; answered "later" still waits, on the approval that replaced it.
   */
  | { readonly kind: "pending"; readonly pending: { readonly id: string; readonly revision: number } }
  /** Something outside the Runtime, looked at by a checker the App registered, on a bounded schedule and never by a model. */
  | { readonly kind: "external"; readonly check: ExternalCheck };

interface StepWaitScope extends BoardScope { readonly kind: "board-step"; readonly board: string }
interface SessionWaitScope { readonly kind: "session"; readonly session: ExactRef<"session"> }

interface WaitSettings {
  readonly scope: StepWaitScope | SessionWaitScope;
  readonly on: readonly WaitCondition[];
  readonly mode: "all" | "any";
  /** Wait for success, or for every condition to settle (succeeded or failed alike). */
  readonly until: "success" | "settled";
  /**
   * With `mode: "all"` and `until: "settled"`, for work handed out: go on before the rest is in as soon as one fails, or the
   * holder of a step with `asks` asks something this session has not heard yet. What went well waits for the rest. A step that was called
   * off is no failure and holds nobody up; a step whose subagent has still to report counts as going until the report is in.
   */
  readonly early?: true;
  /** When the group fails: hand it to a person (the step is blocked), or go on to deal with the failure. */
  readonly onFailure?: "block" | "continue";
  /** When the person goes on before it is over: the steps it waits on keep running, or are cancelled with it. */
  readonly onEarlyContinue?: "keep" | "cancel";
  /** Optional absolute wall-clock time in milliseconds. Omit to wait without a deadline. */
  readonly deadlineMs?: number;
  /** May the step go on by itself once satisfied; when not, it stops at eligible for a person. The App can force it off. */
  readonly autoContinue?: boolean;
  /**
   * What follows the wait. `continue` (the default): the step's continuation, as above. `end-step`: the App's wait on a step
   * nobody runs (a job the App watches): no continuation is written, and the wait's end is the step's (satisfied → succeeded,
   * failed or expired → failed, or blocked with `onFailure: "block"`, needs-reconciliation → needs-reconciliation); a
   * cancelled one leaves the step as it was. `autoContinue` and `onEarlyContinue` mean nothing to it.
   */
  readonly afterwards?: "continue" | "end-step";
}

/** Only a board step owns a continuation. Session observation emits one settled event. */
export type WaitArrangement = WaitSettings & (
  | { readonly scope: StepWaitScope; readonly onFailure: "block" | "continue";
      readonly onEarlyContinue: "keep" | "cancel"; readonly autoContinue: boolean }
  | { readonly scope: SessionWaitScope; readonly onFailure?: never; readonly onEarlyContinue?: never;
      readonly autoContinue?: false; readonly afterwards?: never }
);

export type ObservationStatus = "pending" | "satisfied" | "failed" | "unknown";

export interface ConditionObservation {
  readonly status: ObservationStatus;
  readonly atMs: number;
  /** Structured owner fact. Consumers must not infer it from the display note. */
  readonly output?: CommandProgress;
  readonly fact?: "command-output" | "command-exit" | "command-interrupted" | "node-needs-reconciliation" | "node-called-off" | "node-asks";
  /** When the owner's fact itself happened (the step ended, the reply came, the command exited, the answer was given). */
  readonly factAtMs?: number;
  /**
   * A pending node's ref alone identifies the question left for the person. A satisfied node-asks carries the question's ref and revision.
   * For the dispatcher's observed end or a pending step on early continuation without a question, version is the node attempt id.
   */
  readonly source?: { readonly ref?: string; readonly version?: string };
  /** Bounded; never the owner's own content. */
  readonly note?: string;
  /** Why a checker's look came back unknown (it failed, timed out, answered out of turn, or the App refused it). */
  readonly checkerError?: { readonly code: string };
}

export type WaitState = "waiting" | "satisfied" | "failed" | "expired" | "cancelled" | "needs-reconciliation";

export interface HeldWait extends WaitSettings {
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
  readonly checks?: { readonly generation: number; readonly planned: number;
    /** The display budget at registration. Omitted when the whole note was requested. */
    readonly maxNoteChars?: number;
    readonly progress: readonly (CheckProgress | null)[] };
}

export type WaitEvent = { readonly type: "armed" | "observed" | "settled"; readonly wait: HeldWait };

/** Where the registry looks at what it waits on. All reads; nothing here changes them. */
export interface WaitSources {
  command(id: string): BackgroundTask | undefined;
  /** New output since `cursor` (stdout) and `stderrCursor` (stderr; the start when not given). `stderrCursor`: where stderr ends now. */
  commandOutput(id: string, cursor: number, match?: RegExp, stderrCursor?: number, signal?: AbortSignal): Promise<CommandObservation | undefined>;
  envelope(id: string, nowMs?: number): { readonly state: string; readonly from: string; readonly to: string } | undefined;
  /** The first answer to an envelope. */
  replyTo(id: string, nowMs: number): WaitAnswer | undefined | Promise<WaitAnswer | undefined>;
  /** A step, with the session that holds it when one does, and when it ended. */
  node(board: string, node: string, waiter?: string): { readonly state: NodeState; readonly holder?: string; readonly queued?: true; readonly withdrawn?: true; readonly endedAtMs?: number;
    /** The exact attempt, only for the session that dispatched it. */
    readonly attempt?: string;
    /** The session a subagent of this step has still to report to: its run or its last word is not in yet. */
    readonly reportingTo?: string;
    /** The subagent's run went well, though its step came back to the one that dispatched it without being reported on. */
    readonly answered?: true } | undefined;
  /** The latest open question (never an approval) asked by the session that holds a step, when one is open. */
  question?(board: string, node: string, dispatcher?: string): { readonly id: string; readonly revision: number; readonly askedAtMs: number; readonly forPerson?: boolean } | undefined;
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
  arm(input: { readonly scope: StepWaitScope; readonly wait: ExactRef<"wait">; readonly target: ExactRef<"session">; readonly auto: boolean; readonly ends?: true }): Promise<unknown>;
  /** A step the wait was waiting on, cancelled because the person went on early with `onEarlyContinue: "cancel"`. */
  prepareStepCancellation(input: { readonly board: string; readonly node: string }): (() => Promise<unknown>) | undefined;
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
  maxDeadlineMs: Infinity,
  maxConditions: Infinity,
  maxReasonChars: Infinity,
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

type ObservationAccess = { readonly active: true; readonly lastArchive?: number };
export interface StoredWait extends Omit<HeldWait, "ref"> {
  readonly lastArchive?: number;
  readonly id: string;
}

export interface WaitRowStore {
  put(input: { readonly scope: { readonly kind: "global" }; readonly id: string; readonly shape: number; readonly value: StoredWait; readonly expectedAt?: number; readonly beforeCommit?: () => Promise<void | (() => void)> }): Promise<{ readonly at: number }>;
  list(scope: { readonly kind: "global" }): Promise<readonly { readonly at: number; readonly value: StoredWait }[]>;
}

/** The App owns its wait request. Run association, clock and condition observations are held by the SDK. */
export interface AppWaits extends Pick<WaitRegistry, "get" | "list" | "subscribe"> {
  arm(input: { readonly session: ExactRef<"session">; readonly run?: ExactRef<"run">; readonly reason: string; readonly arrangement: WaitArrangement;
    readonly by?: "app" }): Promise<{ readonly wait: HeldWait; readonly already: boolean }>;
  cancel(id: string, note?: string): Promise<HeldWait>;
  continueEarly(id: string, note?: string): Promise<HeldWait>;
  /**
   * What the App answers `startContinuation` by has changed (its starter is there again, a permission came back, the person let
   * the work go on): the continuations it put off or held are asked for now, of one session or of all.
   */
  askAgain(session?: string): Promise<void>;
}

export function appWaits(owner: WaitRegistry, now: () => Promise<number>, ready: () => void, askAgain: (session?: string) => Promise<void>): AppWaits {
  const end = async (id: string, note: string | undefined, how: "cancel" | "continueEarly") => {
    ready();
    if (note !== undefined && typeof note !== "string") invalid("A wait note must be text.");
    const at = await now(); ready();
    return owner[how](id, at, note);
  };
  return Object.freeze<AppWaits>({
    async arm(request) {
      ready();
      if ((request.by !== undefined && request.by !== "app") || "runEnded" in request) {
        invalid("Only the Runtime may arm a wait for an agent or declare a Run finished.");
      }
      const { session, reason, arrangement, run } = request;
      return owner.arm({ session, reason, arrangement, by: "app", ...(run !== undefined && { run }) });
    },
    cancel: (id, note) => end(id, note, "cancel"),
    continueEarly: (id, note) => end(id, note, "continueEarly"),
    async askAgain(session) {
      ready();
      if (session !== undefined && typeof session !== "string") invalid("Name the session by its id.");
      await askAgain(session);
    },
    get: owner.get, list: owner.list, subscribe: owner.subscribe,
  });
}

export interface WaitRegistry {
  /**
   * Register a step's wait. Written in order, each awaited, all or nothing: the board (the step's wait reference and an
   * armed continuation), the wait, then a first look at every condition. When the group is already decided the result
   * comes back at once (`already`), except for a yielding agent's child question: the continuation owns that answer.
   * A wait that ends its step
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
  }, nowMs?: number, admission?: Omit<WaitLimits, "autoContinue" | "external"> & { readonly external?: ExternalLimits }): Promise<{ readonly wait: HeldWait; readonly already: boolean }>;
  hasWaitingSession(session: string): boolean;
  get(id: string): HeldWait | undefined;
  list(filter?: { readonly session?: string; readonly board?: string; readonly node?: string; readonly states?: readonly WaitState[] }): readonly HeldWait[];
  /** Look again at what open waits wait on; the Runtime calls it when a source changes, and on its own for output and deadlines. */
  check(nowMs: number): Promise<void>;
  /** The person (or the App) stops waiting; observations are kept as they were, nothing is counted as satisfied. */
  cancel(id: string, nowMs: number, note?: string): Promise<HeldWait>;
  /**
   * Going on early cancels the wait and makes the step's continuation eligible. Observation states stay as they were.
   * Pending dispatches keep their attempt or question identity. With `onEarlyContinue: "cancel"` the steps it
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
  hydrate(onUnreadable?: () => void, missingBoards?: ReadonlySet<string>): Promise<void>;
  unreadable?(id: string): boolean;
  /** Close the timer. */
  close(): void;
}

/** Generated labels only. Explicit reasons are validated verbatim during registration. */
export function generatedWaitReason(text: string, limit = Infinity): string {
  if (text.length <= limit) return text;
  let end = limit - 1;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end--;
  return text.slice(0, end) + "…";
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
    : condition.kind === "external" ? `${condition.check.source === undefined ? "external check" : `${condition.check.source.kind} ${condition.check.source.id}`} (${condition.check.checker.id})`
    : `question ${condition.pending.id}`;
  return [`wait ${wait.ref.id}: ${wait.state}`, ...wait.on.map((condition, index) => {
    const seen = wait.observations[index];
    return `- ${name(condition)}: ${seen?.status ?? "pending"}${seen?.output ? " " + describeCommandProgress(seen.output) : ""}${seen?.note === undefined ? "" : ` (${seen.note})`}`;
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

/** A Run that just ended can leave questions for the person, in the order of its chosen conditions. */
export type RunWaitRequest = Parameters<WaitRegistry["arm"]>[0] & {
  readonly questionsForPerson?: readonly (string | undefined)[];
};

interface WaitRegistryInput {
  readonly onCommandExitObserved?: (session: string, id: string) => void;
  readonly ownsRun?: (session: string, run: string) => boolean;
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
  authorize(ref: ExactRef<"session">, need?: ObservationAccess): Promise<() => void>;
  present(ref: ExactRef<"session">): Promise<boolean>;
  effect<T>(ref: ExactRef<"session">, work: (current: () => void, lastArchive?: number) => Promise<T>, need?: ObservationAccess | { readonly retire: true }): Promise<T>;
}
interface WaitRecovery {
  readonly wasRunCancelled: (session: string, run: string) => Promise<boolean>;
  readonly access: WaitSessionAccess;
  readonly retention: ReturnType<typeof createWaitRetention>;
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
  const declared = validateExternal(condition.check, checkers, limits).params;
  return { ...condition, check: { ...condition.check, schedule: clampSchedule(condition.check.schedule, limits), params: stripUndeclaredArgs(declared, condition.check.params) } };
}

/** A caller supplied only stdout. Stderr begins at the same instant this wait is registered. */
function needsStderrAnchor(condition: WaitCondition): boolean {
  return condition.kind === "command" && condition.until === "output" &&
    condition.cursor !== undefined && condition.stderrCursor === undefined;
}

export function createWaitRegistry(input: WaitRegistryInput, recovery?: WaitRecovery) {
  const limits = input.limits ?? DEFAULT_WAIT_LIMITS;
  const held = new Map<string, HeldWait>(), listeners = new Set<(event: WaitEvent) => void>(), inFlight = new Map<string, AbortController>();
  const unavailableRows = new Set<string | undefined>();
  const versions = new Map<string, { readonly at: number; readonly lastArchive?: number }>();
  const admissionOf = (wait: Pick<HeldWait, "ref" | "scope">): ObservationAccess | undefined => {
    if (wait.scope.kind !== "session") return undefined;
    return { active: true, lastArchive: versions.get(wait.ref.id)?.lastArchive ?? 0 };
  };
  const active = new Map<string, HeldWait>();
  const remember = (wait: HeldWait) => {
    held.set(wait.ref.id, wait);
    if (wait.state === "waiting") active.set(wait.ref.id, wait);
    else {
      active.delete(wait.ref.id);
      interrupt(wait.ref.id);
      if (wait.by !== "agent" || wait.state === "cancelled") return;
      // On recovery and live delivery acknowledge only a real exit, never a line of output or a missed deadline.
      wait.on.forEach((condition, index) => {
        const observation = wait.observations[index];
        if (condition.kind === "command" && observation?.fact === "command-exit" &&
            (observation.status === "satisfied" || observation.status === "failed")) {
          input.onCommandExitObserved?.(wait.session.id, condition.task);
        }
      });
    }
  };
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
  let checking: Promise<void> = Promise.resolve(), closed = false;
  const announce = (event: WaitEvent): void => {
    for (const listener of listeners) {
      try { listener(event); } catch { /* a listener's failure is its own */ }
    }
  };
  const keep = async (wait: HeldWait, type: WaitEvent["type"], current: () => void, lastArchive?: number): Promise<HeldWait> => {
    current(); const frozen = freezeWait(wait);
    if (input.store !== undefined) {
      const { ref, ...rest } = frozen;
      const prior = versions.get(ref.id);
      const expectedAt = type === "armed" ? 0 : prior?.at ?? 0;
      const period = frozen.scope.kind === "session" ? { lastArchive: lastArchive ?? prior?.lastArchive ?? 0 } : {};
      const value = { id: ref.id, ...rest, ...period };
      let started = false;
      try {
        const written = await input.store.put({ scope, id: ref.id, shape: WAIT_ROW_SHAPE, value,
          expectedAt, beforeCommit: async () => { current(); started = true; return current; } });
        versions.set(ref.id, { at: written.at, ...period });
      } catch (error) {
        // Only a lost acknowledgement of exactly this write can take its place. Never issue the write twice.
        if (!started || !await recovery?.retention.confirms(value, expectedAt)) throw error;
        versions.set(ref.id, { at: expectedAt + 1, ...period });
      }
    }
    // A Session transition can invalidate further work, never a receipt already committed.
    // Remember the row for cleanup and publish its terminal event before checking for more work.
    if (frozen.scope.kind === "board-step") current();
    remember(frozen);
    if (!closed && (type === "settled" || frozen.scope.kind === "board-step")) announce({ type, wait: frozen });
    if (frozen.scope.kind === "session") current();
    return frozen;
  };
  const effect = <T>(wait: Pick<HeldWait, "session"> | HeldWait, work: (current: () => void, lastArchive?: number) => Promise<T>,
    need?: ObservationAccess | { readonly retire: true }): Promise<T> => {
    const guarded = (current: () => void, lastArchive?: number) => work(() => {
      current();
      if (closed) throw createPrologueError("RUNTIME_NOT_READY", "The wait registry is closed.");
    }, lastArchive);
    return recovery === undefined ? guarded(() => undefined) :
      recovery.access.effect(wait.session, guarded, need ?? ("ref" in wait ? admissionOf(wait) : undefined));
  };
  const stillHeld = (wait: HeldWait) => wait.scope.kind === "session" ||
    input.sources.holds(wait.scope.board, wait.scope.node, wait.ref.id);
  const shutdown = new AbortController();
  const { validate, sessionOf, pathBack, assess, interrupt } = createWaitObservations(input, active, held, shutdown.signal);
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
    wake.within(backoff);
  };
  const settleBoard = async (
    ended: HeldWait,
    outcome: WaitSettlement,
    atMs: number,
    nowMs: number,
    current: () => void,
    reason?: { readonly code: string },
  ): Promise<void> => {
    if (ended.scope.kind === "session") return;
    current();
    try {
      await input.board.settle({
        board: ended.scope.board,
        node: ended.scope.node,
        wait: ended.ref,
        outcome,
        onFailure: ended.onFailure!,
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
          onFailure: ended.onFailure!,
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
    const ended = await keep({ ...wait, state, observations, settledAtMs: nowMs, ...(note === undefined ? {} : { note }),
      ...(outcome === "continued" ? { continued: true as const } : {}) }, "settled", current);
    // A rejected cancellation leaves the original check live, including its next scheduled look.
    inFlight.get(wait.ref.id)?.abort(); inFlight.delete(wait.ref.id);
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
  // Relative polling stays independent of a slow Host. Only the Host can
  // establish a business deadline or give an observation its timestamp.
  const wake = createWakeTimer(() => {
    if (closed || (!active.size && !pendingBoardSettle.size)) return;
    void input.now().then(now => runCheckPass(now, true), () => {
      if (!closed) wake.within(OUTPUT_LOOK_MS);
    }).catch(() => undefined);
  });
  const resumeLook = async (id: string): Promise<void> => {
    const wait = active.get(id);
    if (!wait || closed) return;
    if (wait.on.some(one => one.kind === "command" && one.until === "output")) wake.within(OUTPUT_LOOK_MS);
    if (wait.deadlineMs === undefined) return;
    let now: number;
    try { now = await input.now(); }
    catch {
      if (active.get(id) === wait && !closed) wake.within(OUTPUT_LOOK_MS);
      return;
    }
    if (active.get(id) === wait && !closed) wake.within(wait.deadlineMs + 1 - now);
  };
  const plan = async (wait: HeldWait, current: () => void): Promise<HeldWait> => {
    const checks = wait.checks;
    if (checks === undefined || input.checkLane === undefined) return wait;
    let dueAtMs = Infinity;
    for (const one of checks.progress) {
      if (one && !one.stopped && one.nextAtMs !== undefined) dueAtMs = Math.min(dueAtMs, one.nextAtMs);
    }
    if (dueAtMs === Infinity) return wait;
    const planned = checks.planned + 1;
    const kept = await keep({ ...wait, checks: { ...checks, planned } }, "observed", current);
    current(); await input.checkLane.enqueue({ key: `${wait.ref.id}.${String(checks.generation)}.${String(planned)}`, session: wait.session, dueAtMs,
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

  // A restart or a revoked checker can change the descriptor between admission and dispatch.
  const unavailable = (condition: WaitCondition, atMs: number, maxNoteChars: number): ConditionObservation | undefined => {
    if (condition.kind !== "external") return undefined;
    try { validateExternal(condition.check, input.checkers, limits.external); }
    catch (error) {
      const code = isPrologueError(error) ? error.code : "CHECKER_UNAVAILABLE";
      return { atMs, status: "unknown", checkerError: { code }, note: checkNote("The read-only checker is no longer available.", maxNoteChars) };
    }
    return undefined;
  };
  const registry: WaitRegistry = {
    async arm(submitted: RunWaitRequest, at, admission = limits) {
      const request = structuredClone(submitted);
      return inTurn(() => effect(request, async (current, lastArchive) => {
        const nowMs = at ?? await input.now();
        current();
        const arrangement = request.arrangement;
        const { scope: target, mode, until, early, onFailure, onEarlyContinue, autoContinue, afterwards } = arrangement;
        const observe = target?.kind === "session";
        if (!["all", "any"].includes(mode) || !["success", "settled"].includes(until) || !Array.isArray(arrangement.on)) {
          invalid("A wait needs a valid arrangement.");
        }
        if (early !== undefined && (early !== true || mode !== "all" || until !== "settled")) {
          invalid('Going on early belongs to a wait for all of its conditions to settle (mode "all", until "settled").');
        }
        if (observe) {
          if (request.by !== "app" || request.run || request.runEnded || target.session?.kind !== "session" ||
            target.session.id !== request.session.id || target.session.revision !== request.session.revision ||
            (autoContinue !== undefined && autoContinue !== false) || onFailure !== undefined ||
            onEarlyContinue !== undefined || afterwards !== undefined) invalid("A Session observation cannot continue or control a step.");
        } else if (target?.kind !== "board-step" || !onFailure || !["block", "continue"].includes(onFailure) ||
          !onEarlyContinue || !["keep", "cancel"].includes(onEarlyContinue) || typeof autoContinue !== "boolean") {
          invalid("A step wait needs a board scope and continuation settings.");
        }
        if (arrangement.on.length < 1) invalid("A wait names what it waits for.");
        if (arrangement.on.length > admission.maxConditions) invalid(`A step waits on at most ${String(admission.maxConditions)} things at once.`);
        // A run's wait rests only on its own session's work and its lineage's; the App's own call (trusted) is not limited.
        const policy = admission.external ?? limits.external;
        const maxNoteChars = policy.maxNoteChars ?? DEFAULT_EXTERNAL_LIMITS.maxNoteChars!;
        const on = arrangement.on.map(condition => {
          if (condition.kind === "external") return heldExternal(condition, input.checkers, policy);
          validate(condition, request.by !== "agent" ? undefined : { session: request.session.id });
          return condition;
        });
        const { deadlineMs } = arrangement;
        if (deadlineMs !== undefined) {
          if (!Number.isFinite(deadlineMs) || deadlineMs <= nowMs) invalid("A wait's deadline must be a finite time in the future.");
          if (deadlineMs - nowMs > admission.maxDeadlineMs) invalid(`A wait's deadline is at most ${String(admission.maxDeadlineMs)} ms away.`);
        }
        const ends = arrangement.afterwards === "end-step";
        if (arrangement.afterwards !== undefined && !ends && arrangement.afterwards !== "continue") invalid('What follows a wait is "continue" or "end-step".');
        // A run's own wait is for going on from: only the App ends a step with one.
        if (ends && request.by !== "app") invalid("Only the App's wait ends its step; a run's wait goes on from it.");
        const reason = request.reason;
        if (typeof reason !== "string" || !reason.trim()) invalid("Say what the step waits for.");
        if (reason.length > admission.maxReasonChars) invalid(`A wait's reason is at most ${String(admission.maxReasonChars)} characters.`);
        // Waiting on a session that (through others, perhaps) waits on this one would never end: refused, with the circle.
        if (!observe) for (const condition of arrangement.on) {
          const target = sessionOf(condition);
          if (target === undefined || target === request.session.id) continue;
          const circle = pathBack(target, request.session.id);
          if (circle !== undefined) {
            throw createPrologueError("WAIT_CYCLE",
              `Waiting on session ${target} would wait in a circle (${[request.session.id, ...circle].join(" → ")}): it is already waiting on this session. Answer what it waits for first, or go on another way.`);
          }
        }
        const external = on.some((condition) => condition.kind === "external");
        const wait: HeldWait = {
          scope: observe ? { kind: "session", session: request.session } :
            { kind: "board-step", board: target.board, node: target.node, generation: target.generation },
          mode, until, ...(early && { early }), on,
          ...(!observe && { onFailure: onFailure!, onEarlyContinue: onEarlyContinue!, autoContinue: autoContinue! }),
          ...(afterwards === undefined ? {} : { afterwards }), ...(deadlineMs === undefined ? {} : { deadlineMs }),
          ref: mintRef("wait", input.newId()), session: request.session,
          ...(external ? { checks: { generation: 1, planned: 0, ...(Number.isFinite(maxNoteChars) && { maxNoteChars }), progress: on.map((condition) => condition.kind === "external"
            ? { attempt: 0, errors: 0, nextAtMs: nowMs + condition.check.schedule!.firstMs! } : null) } } : {}),
          ...(request.run === undefined ? {} : { run: request.run }), reason, by: request.by ?? "agent", state: "waiting",
          observations: on.map((_, index) => {
            const ref = request.runEnded ? request.questionsForPerson?.[index] : undefined;
            return { status: "pending" as const, atMs: nowMs, ...(ref !== undefined && { source: { ref } }) };
          }), createdAtMs: nowMs,
        };
        const { ref, ...value } = wait;
        readStoredWait({ id: ref.id, shape: WAIT_ROW_SHAPE, value: { id: ref.id, ...value } });
        if (request.by === "app" && request.run && !input.ownsRun?.(request.session.id, request.run.id)) {
          invalid("The originating Run is not active in this Session.");
        }
        // When a caller supplied only stdout, pin stderr before committing the wait.
        // The same observation can satisfy the group, without waiting for unrelated reads.
        const anchored = on.some(needsStderrAnchor) ? await assess(wait, nowMs) : undefined;
        if (anchored && !anchored.end && anchored.on.some((condition, index) =>
          needsStderrAnchor(condition) && anchored.observations[index]?.status !== "satisfied" &&
          anchored.observations[index]?.status !== "failed")) {
          throw createPrologueError("WORKSPACE_READ_FAILED", "The start of the command output could not be established. No wait was registered.");
        }
        // ① the board: the step's wait reference and an armed continuation (refused when the step already waits); for a wait
        // that ends its step, the reference only.
        current(); if (wait.scope.kind === "board-step") await input.board.arm({ scope: wait.scope, wait: wait.ref, target: request.session, auto: autoContinue!, ...(ends ? { ends: true as const } : {}) });
        // ② the wait itself. A write that does not land undoes ①, so nothing is left armed on a wait that does not exist.
        let armed: HeldWait;
        try {
          const initial = anchored ? { ...wait, on: anchored.on, observations: anchored.observations } : wait;
          armed = await keep(initial, "armed", current, lastArchive);
        } catch (error) {
          current(); if (!observe) await input.board.settle({ board: target.board, node: target.node, wait: wait.ref, outcome: "cancelled", onFailure: onFailure!,
            reason: { code: "WAIT_NOT_WRITTEN" } });
          throw error;
        }
        // ③ A completed result already here can be read in this run.
        const first = anchored ?? await assess(armed, nowMs);
        if (first.end === undefined) {
          const observed = await plan(await keep({ ...armed, observations: first.observations }, "observed", current), current);
          void resumeLook(armed.ref.id);
          return { wait: observed, already: false };
        }
        const ended = await keep({ ...armed, state: first.end, observations: first.observations, settledAtMs: first.atMs }, "settled", current);
        // A question is not a finished result. Even if it raced the first look, the yielding
        // run must leave the handoff eligible so the App can verify the original question and grant.
        const yieldQuestion = request.by === "agent" && !!request.run && !request.runEnded && !ends && first.end === "satisfied"
          && on.some((condition, i) => condition.kind === "node" && condition.asks && first.observations[i]?.source?.ref);
        await settleBoard(
          ended,
          ends || request.runEnded === true || yieldQuestion ? OUTCOME[first.end] : "result-first",
          first.atMs,
          first.atMs,
          current,
          ends && first.end === "needs-reconciliation" ? { code: "WAIT_NEEDS_RECONCILIATION" } : undefined,
        );
        return { wait: ended, already: !yieldQuestion };
      }, { active: true }));
    },

    get(id) { return held.get(id); },

    hasWaitingSession(session) {
      for (const item of active.values()) {
        if (item.scope.kind === "board-step" && item.session.id === session) return true;
      }
      return false;
    },
    list(filter) {
      const source = filter?.states?.length === 1 && filter.states[0] === "waiting" ? active : held;
      return [...source.values()]
        .filter((wait) => (filter?.session === undefined || wait.session.id === filter.session)
          && (filter?.board === undefined || wait.scope.kind === "board-step" && wait.scope.board === filter.board) && (filter?.node === undefined || wait.scope.kind === "board-step" && wait.scope.node === filter.node)
          && (filter?.states === undefined || filter.states.includes(wait.state)))
        .sort((a, b) => a.createdAtMs - b.createdAtMs);
    },

    check(nowMs) {
      return runCheckPass(nowMs, false);
    },

    cancel(id, nowMs, note) {
      interrupt(id);
      // Observations stay as they were: stopping is never counted as satisfied.
      return inTurn(() => { const wait = open(id); return effect(wait, current => settle(wait, "cancelled", wait.observations, nowMs, current, note), wait.scope.kind === "session" ? { retire: true } : undefined); });
    },

    async continueEarly(id, nowMs, note) {
      if (active.get(id)?.scope.kind === "session") invalid("A Session observation has no continuation.");
      interrupt(id);
      return inTurn(async () => {
        const wait = open(id);
        return effect(wait, async current => {
          if (wait.afterwards === "end-step") {
            throw createPrologueError("TASKBOARD_CONFLICT", `Wait ${id} ends its step; nothing goes on from it early. Cancel it instead.`);
          }
          const cancellations: (() => Promise<unknown>)[] = [];
          if (wait.onEarlyContinue === "cancel") {
            current();
            for (const [index, condition] of wait.on.entries()) {
              if (condition.kind !== "node" || wait.observations[index]?.status !== "pending") continue;
              const cancel = input.board.prepareStepCancellation(condition);
              if (cancel) cancellations.push(cancel);
            }
          }
          let ended: HeldWait;
          let firstError: unknown;
          let failed = false;
          try {
            // Snapshot the dispatches the person went on from, without reporting a result or replacing a question.
            const observations = wait.observations.map((one, index) => {
              const condition = wait.on[index];
              if (one.status !== "pending" || one.source || condition?.kind !== "node") return one;
              const attempt = input.sources.node(condition.board, condition.node, wait.session.id)?.attempt;
              return attempt === undefined ? one : { ...one, source: { version: attempt } };
            });
            ended = await settle(wait, "cancelled", observations, nowMs, current, note ?? "went on before it was over", "continued");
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
          for (const cancel of cancellations) {
            current();
            try { await cancel(); }
            catch (cancelError) {
              if (!failed) { failed = true; firstError = cancelError; }
            }
          }
          if (failed) throw firstError;
          return ended;
        });
      });
    },

    async runCheck(job) {
      const first = active.get(job.wait);
      if (!first || first.checks?.generation !== job.generation || inFlight.has(job.wait)) return;
      const admitted = recovery === undefined ? () => undefined : await recovery.access.authorize(first.session, admissionOf(first));
      const startedAt = Math.max(await input.now(), job.dueAtMs ?? -Infinity);
      admitted();
      const wait = active.get(job.wait);
      const checks = wait?.checks;
      if (closed || !wait || checks?.generation !== job.generation || inFlight.has(job.wait)) return;
      if (!stillHeld(wait)
        || (wait.deadlineMs !== undefined && startedAt > wait.deadlineMs)) return;
      const maxNoteChars = checks.maxNoteChars ?? Infinity;
      const due = wait.on.flatMap((condition, index) => {
        const progress = checks.progress[index];
        return condition.kind === "external" && progress !== null && progress !== undefined && progress.stopped === undefined && (progress.nextAtMs ?? Infinity) <= startedAt
          ? [{ index, condition, attempt: progress.attempt + 1 }] : [];
      });
      if (due.length < 1) return;
      const controller = new AbortController();
      inFlight.set(wait.ref.id, controller);
      try {
        admitted();
        // Fold all observations already available in the same turn. A slow reader
        // must not keep a decisive result from the wait owner until the deadline.
        const ready: { index: number; attempt: number; look: ConditionObservation & { stop?: { code: string } } }[] = [];
        let remaining = due.length;
        const recordReady = () => inTurn(async () => {
          if (!ready.length || controller.signal.aborted) return;
          const current = held.get(job.wait);
          const now = await input.now();
          // Counts for nothing: the wait ended or moved on to another generation, the step no longer holds it, or past the deadline.
          if (current === undefined || current.state !== "waiting" || current.checks?.generation !== job.generation || controller.signal.aborted) return;
          if (!stillHeld(current) || (current.deadlineMs !== undefined && now > current.deadlineMs)) {
            controller.abort();
            return;
          }
          const looks = ready.splice(0);
          remaining -= looks.length;
          return effect(current, async assertCurrent => {
            const observations = [...current.observations];
            const progress = [...(current.checks?.progress ?? [])];
            for (const { index, attempt, look } of looks) {
              const condition = current.on[index];
              if (condition?.kind !== "external") continue;
              const { stop, ...seen } = look;
              const errors = seen.status === "unknown" ? (progress[index]?.errors ?? 0) + 1 : 0;
              const schedule = condition.check.schedule as CheckSchedule;
              const tooMany = errors >= schedule.maxErrors ? { code: "CHECKER_TOO_MANY_UNKNOWNS" } : undefined;
              const stopped = stop ?? tooMany;
              // A checker only looks: unknown too many times in a row is a failed condition (judged with the group, by onFailure),
              // not something to reconcile, since nothing was sent anywhere. The last error's code stays on it.
              const note = `no answer after ${String(errors)} looks in a row${seen.note === undefined ? "" : `: ${seen.note}`}`;
              observations[index] = stop === undefined && tooMany !== undefined ? { ...seen, status: "failed", note: checkNote(note, maxNoteChars) } : seen;
              // From the later of now and when this round was due: the next round is always later than this one, whatever the clock does.
              progress[index] = { attempt, errors, ...(stopped === undefined ? { nextAtMs: Math.max(now, startedAt) + nextDelay(schedule, attempt) } : { stopped }) };
            }
            const looked: HeldWait = { ...current, observations, checks: { ...current.checks!, progress } };
            const end = judgeObserved(looked, observations, true);
            if (end !== "waiting") {
              await settle(looked, end, observations, now, assertCurrent);
              return;
            }
            const observed = await keep(looked, "observed", assertCurrent);
            if (remaining === 0) {
              // All checks were recorded. The next queue job can start as soon as it is enqueued.
              if (inFlight.get(job.wait) === controller) inFlight.delete(job.wait);
              await plan(observed, assertCurrent);
            }
            if (observed.on.some(condition => condition.kind !== "external")) return now;
          });
        });
        await Promise.all(due.map(async ({ index, condition, attempt }) => {
          const denied = unavailable(condition, startedAt, maxNoteChars);
          const check = condition.check;
          let look: (typeof ready)[number]["look"];
          try {
            look = denied ? { ...denied, stop: denied.checkerError! } : await lookOnce({
              maxNoteChars, checkers: input.checkers!, signal: controller.signal, nowMs: input.now, timeoutMs: check.schedule!.timeoutMs!,
              request: { check, scope: wait.scope,
                wait: { ref: wait.ref, checkGeneration: checks.generation }, attempt },
            });
          } catch (error) {
            if (controller.signal.aborted) return;
            throw error;
          }
          if (controller.signal.aborted) return;
          ready.push({ index, attempt, look });
          if (ready.length !== 1) return;
          const refresh = await recordReady();
          // Non-checker sources use the normal interruptible read outside the single write queue.
          // The next due job no longer belongs to this batch, but the caller must see
          // the refreshed state when both the external and local sources have answered.
          if (refresh !== undefined && !controller.signal.aborted) await checkWait(job.wait, refresh);
        }));
      } finally {
        if (inFlight.get(wait.ref.id) === controller) inFlight.delete(wait.ref.id);
        controller.abort();
      }
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    unreadable: id => unavailableRows.has(id) || unavailableRows.has(undefined),
    async hydrate(onUnreadable, missingBoards) {
      const skip = (id: string | undefined) => { unavailableRows.add(id); onUnreadable?.(); };
      if (input.store === undefined) return;
      const rows = recovery === undefined ? await input.store.list(scope) : await recovery.retention.read(skip);
      const nowMs = await input.now();
      for (const { value: row, at } of rows) {
        const { id, lastArchive, ...rest } = row;
        if (missingBoards && ((rest.scope.kind === "board-step" && missingBoards.has(rest.scope.board)) ||
            rest.on.some(condition => condition.kind === "node" && missingBoards.has(condition.board)))) {
          skip(id);
          continue;
        }
        if (recovery !== undefined && !await recovery.access.present(rest.session)) continue;
        versions.set(id, { at, ...(lastArchive !== undefined && { lastArchive }) });
        const wait: HeldWait = { ref: mintRef("wait", id), ...rest };
        // Honour a committed stop before making this row available to queued checks.
        // Boot reconciles the board from the terminal row after all waits have been read.
        if (recovery && wait.state === "waiting" && wait.scope.kind === "session") {
          try {
            const current = await recovery.access.authorize(wait.session, admissionOf(wait));
            current();
          } catch (error) {
            if (!isPrologueError(error) || error.code !== "SESSION_NOT_ACTIVE") throw error;
            await effect(wait, current => settle(wait, "cancelled", wait.observations, nowMs, current), { retire: true });
            continue;
          }
        }
        if (wait.state === "waiting" && wait.run !== undefined && await recovery?.wasRunCancelled(wait.session.id, wait.run.id)) {
          await effect(wait, current => keep({ ...wait, state: "cancelled", settledAtMs: nowMs, note: RUN_STOPPED_NOTE }, "settled", current));
        } else {
          remember(freezeWait(wait));
        }
      }
      // A look that was in flight when the process went is void (the generation moves on); a waiting wait gets one look now,
      // not the ones it missed.
      for (const wait of [...held.values()]) {
        const checks = wait.checks;
        if (wait.state !== "waiting" || checks === undefined) continue;
        const observations = wait.on.map((condition, i) => checks.progress[i]?.stopped === undefined
          ? unavailable(condition, nowMs, checks.maxNoteChars ?? Infinity) ?? wait.observations[i]! : wait.observations[i]!);
        if (observations.some((one, i) => one !== wait.observations[i])) {
          await effect(wait, current => settle(wait, "needs-reconciliation", observations, nowMs, current));
          continue;
        }
        const progress = checks.progress.map((one) => (one === null || one.stopped !== undefined ? one : { ...one, nextAtMs: nowMs }));
        await effect(wait, async current => plan(await keep({ ...wait, checks: { ...checks, generation: checks.generation + 1, planned: 0, progress } }, "observed", current), current));
      }
    },

    close() {
      closed = true;
      shutdown.abort(createPrologueError("RUNTIME_NOT_READY", "The wait registry is closed."));
      for (const controller of inFlight.values()) controller.abort();
      inFlight.clear();
      pendingBoardSettle.clear();
      wake.cancel();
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
  // One in-flight read per wait. A concurrent notification asks for one fresh look
  // after it, always against the latest committed state.
  const reads = new Map<string, { again?: number; done: Promise<void> }>();
  const checkWait = (id: string, at: number): Promise<void> => {
    const existing = reads.get(id);
    if (existing) {
      existing.again = Math.max(existing.again ?? at, at);
      return existing.done;
    }
    const job: { again?: number; done: Promise<void> } = { again: at, done: Promise.resolve() };
    reads.set(id, job);
    job.done = (async () => {
      try {
        while (job.again !== undefined && !closed) {
          const wait = active.get(id);
          if (!wait) break;
          const requested = job.again;
          delete job.again;
          const nowMs = wait.deadlineMs === undefined ? requested : Math.max(requested, await input.now());
          if (closed || active.get(id) !== wait) continue;
          const holds = () => stillHeld(wait);
          const seen = holds() ? await assess(wait, nowMs) : undefined;
          if (closed || active.get(id) !== wait) continue;
          await inTurn(async () => {
            // Ownership, cancellation, a checker or recovery may have changed while reading.
            if (closed || active.get(id) !== wait) return;
            if (!seen || !holds()) {
              await effect(wait, current => settle(wait, "cancelled", wait.observations, nowMs, current, "the step no longer waits on it"));
              return;
            }
            const end = seen.end;
            if (end !== undefined) {
              await effect(wait, current => settle({ ...wait, on: seen.on }, end, seen.observations, seen.atMs, current));
            } else if (seen.on !== wait.on || seen.observations.some((one, index) => {
              const previous = wait.observations[index];
              return one.status !== previous?.status || one.note !== previous.note || one.fact !== previous.fact
                || one.source?.ref !== previous.source?.ref || one.source?.version !== previous.source?.version;
            })) {
              await effect(wait, current => keep({ ...wait, on: seen.on, observations: seen.observations }, "observed", current));
            }
          });
        }
      } catch (error) {
        // An overdue row still waiting for storage must not spin on a zero-delay timer.
        if (!closed && active.has(id)) wake.within(OUTPUT_LOOK_MS);
        throw error;
      } finally {
        reads.delete(id);
      }
      void resumeLook(id);
    })();
    return job.done;
  };

  const runCheckPass = async (nowMs: number, respectBackoff: boolean): Promise<void> => {
    const errors: unknown[] = [];
    const ids = await inTurn(async () => {
      for (const [id, pending] of [...pendingBoardSettle]) {
        if (respectBackoff && nowMs < pending.nextAtMs) {
          wake.within(pending.nextAtMs - nowMs);
          continue;
        }
        try {
          if (!input.sources.holds(pending.board, pending.node, pending.waitRef.id)) {
            pendingBoardSettle.delete(id);
            continue;
          }
          await retryPendingSettle(pending, nowMs);
        } catch (error) { errors.push(error); }
      }
      return [...active.keys()];
    });
    const due = respectBackoff ? ids.filter(id => !reads.has(id)) : ids;
    const results = await Promise.allSettled(due.map(id => checkWait(id, nowMs)));
    for (const result of results) if (result.status === "rejected") errors.push(result.reason);
    if (errors.length) throw errors[0];
  };
  let recheckQueued = false;
  return {
    registry,
    recheck() {
      if (closed || recheckQueued || active.size === 0) return;
      recheckQueued = true;
      void input.now().then(at => {
        recheckQueued = false;
        if (!closed) return registry.check(at);
      }, () => { recheckQueued = false; }).catch(() => undefined);
    },
    watchedNodes(board: string) {
      const watched = new Set<string>();
      for (const wait of active.values()) for (const condition of wait.on) {
        if (condition.kind === "node" && condition.board === board) watched.add(condition.node);
      }
      return watched;
    },
    cancelRunWaits(session: string, run: string): Promise<void> {
      return inTurn(async () => {
        for (const wait of active.values()) {
          if (wait.session.id === session && wait.run?.id === run) {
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
      for (const wait of held.values()) if (wait.session.id === ref.id) { inFlight.get(wait.ref.id)?.abort(); inFlight.delete(wait.ref.id); pendingBoardSettle.delete(wait.ref.id); interrupt(wait.ref.id); active.delete(wait.ref.id); versions.delete(wait.ref.id); held.delete(wait.ref.id); }
      await recovery?.retention.purgeSession(ref, current);
    },
  };
}

function freezeWait(wait: HeldWait): HeldWait {
  const freeze = (value: unknown): void => { if (value && typeof value === "object") { for (const child of Object.values(value)) freeze(child); Object.freeze(value); } };
  const copy = structuredClone(wait); freeze(copy); return copy;
}

type WaitAnswer = { readonly id: string; readonly atMs?: number };
