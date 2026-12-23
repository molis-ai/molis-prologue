import { isDefaultExecutor, type FrozenCharacter } from "../../character/core/index.js";
import { observeDispatchedWrites, type Effect, type EffectKind, type EffectChain } from "../../effect-policy/core/index.js";
import { createPrologueError, fingerprintText, type ExactRef } from "../../kernel/core/index.js";
import { assertBoardAccess, observeObjectiveBoard, type AgentCollaboration, type BoardAccess, type CollaborationCell, type RunBoard, type TaskBoard, type TaskNode } from "../../orchestration/core/index.js";
import { observeSessionObjective, type ObjectiveReader, judgeObjective, type EntryValue, type ObjectiveCheck, type ObjectiveEvidence,
  type ObjectiveVerification, type RunDriver, type Session } from "../../session/core/index.js";
import type { CheckEvidence, EvidenceLedger } from "../../observability/core/index.js";
import type { ModelEvent } from "../../model/core/index.js";
import type { AgentControl } from "./control.js";

export interface ObjectiveVerifierInput {
  readonly session: ExactRef<"session">;
  readonly run: ExactRef<"run">;
  readonly evidence: ObjectiveEvidence & {
    readonly writes: readonly { readonly ref: ExactRef<"effect">; readonly kind: EffectKind; readonly toolCall?: string }[];
  };
  readonly board?: TaskBoard;
  readonly boundNode?: TaskNode;
  readonly params?: EntryValue;
  readonly signal: AbortSignal;
}

export type ObjectiveVerifier = (input: ObjectiveVerifierInput) => ObjectiveVerification | Promise<ObjectiveVerification>;

export function freezeObjectiveVerifiers(input: Readonly<Record<string, ObjectiveVerifier>>) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Objective verifiers need a mapping by id.");
  }
  const entries = Object.entries(input);
  if (entries.some(([id, fn]) => !id.trim() || typeof fn !== "function")) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A verifier needs an id and a check function.");
  }
  return Object.freeze(Object.fromEntries(entries));
}

async function verify(fn: ObjectiveVerifier, input: ObjectiveVerifierInput): Promise<ObjectiveVerification> {
  const { signal } = input;
  let abort!: () => void;
  const stopped = new Promise<never>((_, reject) => {
    abort = () => reject(createPrologueError("CANCELLED", "The objective check was cancelled."));
    signal.addEventListener("abort", abort, { once: true });
  });
  try {
    signal.throwIfAborted();
    const { status, progressDigest } = await Promise.race([fn(Object.freeze(input)), stopped]);
    if (!["met", "continue", "park", "stalled"].includes(status) ||
        (progressDigest !== undefined && typeof progressDigest !== "string")) throw new TypeError();
    return { status, ...(progressDigest === undefined ? {} : { progressDigest }) };
  } catch {
    if (signal.aborted) throw createPrologueError("CANCELLED", "The objective check was cancelled.");
    throw createPrologueError("SESSION_OBJECTIVE_INVALID", "An application objective check failed or returned an invalid result.");
  } finally { signal.removeEventListener("abort", abort); }
}

const finish = { mayFinish: true, missing: [], giveUp: false } as const;

type ToolResult = Pick<Extract<ModelEvent, { type: "tool-result" }>, "callId" | "text" | "outcome" | "resourceRef">;

/** 一次用时、一个时刻。 */
const TIMING = /\b\d{4}-\d\d-\d\d(?:[T ]\d\d:\d\d(?::\d\d(?:[.,]\d+)?)?(?:Z|[+-]\d\d:?\d\d)?)?\b|\b\d{1,2}:\d\d(?::\d\d(?:[.,]\d+)?)?\b|\b\d+(?:[.,]\d+)?\s?(?:ns|[uµ]s|ms|s|secs?|seconds?|m|mins?|minutes?)\b|\bduration(?:_ms)?\s*[:=]?\s*\d+(?:\.\d+)?/gi;

/**
 * 又跑了命令算不算进展：**同一条命令、同样的结果不算**。跑出了别的结果才算。
 *
 * 用时和时刻不比：同一次测试每次报的都不同。别的数字照比，「失败 5 个」到「失败 1 个」就是进展。
 * App 自己登记的命令工具没有命令回执，比的是它交回的结果。放到后台的命令没有结果可比，起了一条不同的才算。
 */
function commandProgress() {
  const outcomes = new Map<string, string>();
  let through: string | undefined;
  const results = new Map<string, string>();
  const judged = new Set<string>();
  const isNew = (command: string, outcome: string): boolean => {
    const before = outcomes.get(command);
    outcomes.set(command, outcome);
    return before !== outcome;
  };
  return { noteResult({ callId, text, outcome, resourceRef }: ToolResult): void {
    const said = resourceRef === undefined ? text : text.replaceAll(resourceRef.id, "");
    results.set(callId, fingerprintText(`${outcome ?? ""}\n${said.replace(TIMING, "·")}`));
  }, ranSomethingNew(checks: readonly CheckEvidence[], effects: readonly Pick<Effect, "ref" | "proposal">[]): boolean {
    const from = through === undefined ? 0 : checks.findIndex(check => check.commandId === through) + 1;
    through = checks.at(-1)?.commandId ?? through;
    let progressed = false;
    for (const { executable, argv, exitCode, timedOut, cancelled, stdout, stderr } of checks.slice(from)) {
      const command = JSON.stringify([executable, argv]);
      const outcome = fingerprintText(JSON.stringify([exitCode, timedOut, cancelled]) + `${stdout}\n${stderr}`.replace(TIMING, "·"));
      if (isNew(command, outcome)) progressed = true;
    }
    const reported = new Set(checks.map(check => check.effectRef.id));
    for (const { ref, proposal } of effects) {
      if (proposal.kind !== "exec" || reported.has(ref.id) || judged.has(ref.id)) continue;
      judged.add(ref.id);
      const result = proposal.subject.what === "tool" ? results.get(proposal.origin?.toolCall ?? "") : undefined;
      if (isNew(fingerprintText(JSON.stringify([proposal.subject, proposal.summary])), result ?? "")) progressed = true;
    }
    return progressed;
  } };
}

/** Dynamic role, binding and steer count are read at each boundary, including the final storage fence. */
export function bindRunObjective(input: {
  readonly session: Session;
  readonly signal: AbortSignal;
  readonly control: Pick<AgentControl, "shouldStop" | "queuedSteers" | "state">;
  readonly evidence: Pick<EvidenceLedger, "settle">;
  readonly effects: Pick<EffectChain, "get">;
  readonly boards: Pick<RunBoard, "get" | "subscribe">;
  readonly access: BoardAccess | undefined;
  readonly verifiers: Readonly<Record<string, ObjectiveVerifier>> | undefined;
  readonly initial: AgentCollaboration | undefined;
  readonly hasPending: () => boolean;
  readonly paused: () => boolean;
  readonly hasChild: () => boolean;
  readonly hasWait: () => boolean;
}, cells: {
  readonly collaboration: CollaborationCell | undefined;
  readonly character: FrozenCharacter;
  readonly appliedSteers: number;
  readonly assertCurrent?: () => void;
}, ctx: Pick<Parameters<RunDriver>[0], "runRef" | "emit" | "isCancelled">) {
  const { session, signal, control, evidence, effects, boards } = input;
  let active: ReturnType<typeof startAssessment> | undefined;
  const commands = commandProgress();
  let admission = true;
  const detach = observeSessionObjective(session, read => { active = startAssessment(read, !admission); });
  admission = false;
  return {
    dispose() { detach(); active?.dispose(); },
    async check() { return active?.check() ?? finish; },
    flushSteers() { return active?.flushSteers(); },
    /** What a tool handed back. Only an objective looks at it. */
    noteResult: commands.noteResult,
  };

  function startAssessment(read: ObjectiveReader, late: boolean) {
    const run = ctx.runRef;
    const target = () => cells.collaboration?.binding ?? input.initial;
    let disposed = false;
    const writes = observeDispatchedWrites(effects, origin => origin?.run === run.id && origin.session === session.ref.id, late);
    const progress = observeObjectiveBoard(boards, target, run.id, session.ref.id);
    let lastChange: string | undefined, lastWrite: string | undefined, lastSteer = 0;
    let resetThrough = 0;
    const digests = new Map<number, string>();
    const park = () => {
      ctx.emit({ type: "objective-checked", status: "park" });
      return { ...finish, parked: true };
    };
    function current() {
      if (disposed || signal.aborted || ctx.isCancelled() || control.shouldStop())
        throw createPrologueError("CANCELLED", "The objective check was cancelled.");
      cells.assertCurrent?.();
    }
    function access() {
      const focus = target();
      if (!focus) return;
      const actor = cells.character;
      assertBoardAccess(input.access, { session: session.ref,
        ...(!isDefaultExecutor(actor) && { character: actor.ref }) }, focus.board, "read");
    }
    function waiting() {
      return input.hasPending() || control.state === "reconcile-required" || input.paused() ||
        writes.hasUnknownOutcome() || input.hasChild() || input.hasWait();
    }
    return {
      dispose() { disposed = true; writes.dispose(); progress.dispose(); },
      async flushSteers() {
        const upto = cells.appliedSteers;
        if (upto === resetThrough || control.shouldStop() || signal.aborted) return;
        const assessment = await read();
        if (assessment && assessment.objective.stalledTurns > 0) {
          try {
            await assessment.accept({ ...assessment.objective, stalledTurns: 0 }, current);
          } catch (error) {
            if (!signal.aborted && !control.shouldStop() && !ctx.isCancelled()) throw error;
          }
        }
        resetThrough = upto;
      },
      async check() {
        current();
        const assessment = await read();
        if (!assessment) return finish;
        current();
        const focus = target();
        const hasVerifier = assessment.objective.conditions.some(c => c.kind === "verifier");
        let receiptProgress = false;
        evaluate: for (let refreshed = false; ; refreshed = true) {
          current();
          access();
          if (waiting()) return park();
          const { board, changed } = progress.take();
          const boundNode = focus?.node ? board?.nodes.find(node => node.id === focus.node) : undefined;
          if (focus?.node && (!boundNode || boundNode.state === "waiting" || boundNode.state === "needs-reconciliation" ||
              (cells.collaboration && boundNode.generation !== cells.collaboration.binding.generation))) return park();

          const { changes, checks } = evidence.settle([]);
          const completed = writes.completed();
          const change = changes.at(-1)?.checkpointId;
          // Commands are judged by what came of them, never by having been dispatched. One that was started in the
          // background leaves no receipt here: only starting a different one is news.
          const write = completed.findLast(one => one.proposal.kind !== "exec")?.ref.id;
          const ranNew = commands.ranSomethingNew(checks, completed);
          receiptProgress ||= change !== lastChange || ranNew || write !== lastWrite ||
            lastSteer !== cells.appliedSteers || changed;
          lastChange = change; lastWrite = write; lastSteer = cells.appliedSteers;
          let progressed = receiptProgress;
          const nextDigests = new Map<number, string>();
          const decisions = new Map<number, ObjectiveCheck>();
          let view: ObjectiveVerifierInput | undefined;
          for (const [index, condition] of assessment.objective.conditions.entries()) {
            if (condition.kind !== "verifier") continue;
            if (!assessment.unchanged()) return park();
            const registry = input.verifiers;
            const fn = registry && Object.hasOwn(registry, condition.verifierId) ? registry[condition.verifierId] : undefined;
            if (!fn) throw createPrologueError("SESSION_OBJECTIVE_INVALID", "This runtime has no matching objective verifier.");
            current();
            access();
            if (waiting()) return park();
            view ??= {
              session: Object.freeze({ ...session.ref }), run: Object.freeze({ ...run }), signal,
              ...(board && { board }), ...(boundNode && { boundNode }),
              evidence: Object.freeze({
                changes: Object.freeze(changes.map(({ path }) => Object.freeze({ path }))),
                checks: Object.freeze(checks.map(({ executable, argv, exitCode, timedOut, cancelled }) =>
                  Object.freeze({ executable, argv: Object.freeze([...argv]), exitCode, timedOut, cancelled }))),
                writes: Object.freeze(completed.map(({ ref, proposal }) => Object.freeze({ ref: Object.freeze({ ...ref }), kind: proposal.kind,
                  ...(proposal.origin?.toolCall && { toolCall: proposal.origin.toolCall }) }))),
              }),
            };
            const result = await verify(fn, { ...view, ...(condition.params === undefined ? {} : { params: condition.params }) });
            current();
            if (!assessment.unchanged() || waiting()) return park();
            access();
            if (board && boards.get(board.ref).version !== board.version) {
              if (refreshed) throw createPrologueError("STORAGE_CONFLICT", "The board kept changing during the objective check.");
              continue evaluate;
            }
            if (result.status === "park") return park();
            decisions.set(index, result.status);
            if (result.progressDigest !== undefined) {
              if (digests.has(index) && digests.get(index) !== result.progressDigest) progressed = true;
              nextDigests.set(index, result.progressDigest);
            }
          }
          if (waiting()) return park();
          if (!assessment.unchanged()) return park();
          const verdict = judgeObjective({ objective: assessment.objective, evidence: { changes, checks }, decisions, progressed });
          if (control.queuedSteers) return { mayFinish: false, giveUp: false, missing: ["consider the new input"] };
          let invalid: "park" | "steer" | "refresh" | undefined;
          let accepted;
          try {
            accepted = await assessment.accept(verdict.next, () => {
              current();
              access();
              if (control.queuedSteers) invalid = "steer";
              else if (waiting()) invalid = "park";
              else if (board && boards.get(board.ref).version !== board.version &&
                  (hasVerifier || progress.changed())) invalid = "refresh";
              if (invalid) {
                throw createPrologueError("STORAGE_CONFLICT", "The objective evidence changed while it was being checked.");
              }
            });
          } catch (failure) {
            current();
            if (!invalid) throw failure;
            if (invalid === "refresh") {
              if (refreshed) throw failure;
              continue;
            }
            if (invalid === "steer") return { mayFinish: false, giveUp: false, missing: ["consider the new input"] };
            return park();
          }
          if (!accepted) return park();
          nextDigests.forEach((value, index) => digests.set(index, value));
          ctx.emit({ type: "objective-checked", status: verdict.status });
          return { mayFinish: verdict.mayFinish, giveUp: verdict.giveUp, missing: verdict.missing };
        }
      },
    };
  }
}
