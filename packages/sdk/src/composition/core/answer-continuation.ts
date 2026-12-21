import { assertBeforeAnswer, answeredQuestion, parentAnswer, submittedAnswer, requireAgentQuestion } from "../../effect-policy/core/index.js";
import { assertSubagentAuthority, runningAttemptOf } from "../../orchestration/core/index.js";
import { createPrologueError, isPrologueError, validateExactRef } from "../../kernel/core/index.js";
import { answerInputId, answerDisposition } from "../../session/core/index.js";
import type { Runtime } from "./runtime.js";
import type { RuntimeScope } from "./runtime-scope.js";
import { assertReady } from "./runtime-support.js";
import { runtimeStartAgentRun, snapshotAgentRecipe } from "./start-agent-run.js";

type Request = Parameters<Runtime["answerAndContinue"]>[0];
type Result = Awaited<ReturnType<Runtime["answerAndContinue"]>>;

/** Freeze declarations at admission. Keep executable callbacks as live ports. */
function snapshotResume(input: Request["resume"]) {
  if (!input) return;
  try {
    // Copy submitted declarations now, validate registrations against the current catalog only when starting a Run.
    const tools = input.tools?.map(tool => {
      const { subjectOf, concurrentRead, ...data } = tool.registration;
      return { ...tool, registration: {
        ...structuredClone(data), ...(subjectOf && { subjectOf }),
        ...(concurrentRead !== undefined && { concurrentRead }),
      } };
    });
    return snapshotAgentRecipe({ ...input, ...(tools && { tools }), start: { ...input.start, messages: [] } });
  } catch (error) {
    if (isPrologueError(error)) throw error;
    throw createPrologueError("AGENT_START_INVALID", "A continuation needs serializable run declarations.");
  }
}

export async function answerAndContinue(scope: RuntimeScope, request: Request): Promise<Result> {
  assertReady(scope.cells);
  const session = validateExactRef(request.session, "session");
  const run = validateExactRef(request.run, "run");
  const pending = validateExactRef(request.pending, "pending");
  const submitted = submittedAnswer(request.answer);
  const parent = request.fromParent === undefined ? undefined : validateExactRef(request.fromParent?.run, "run");
  const basis = request.fromParent?.basis;
  const { expectedVersion, assertCurrent } = request;
  const responder = parent && scope.liveRuns.get(parent.id)?.session;
  if (parent && (parent.revision !== 1 || !responder || !assertCurrent || typeof basis !== "string" || !basis.trim())) {
    throw createPrologueError("RUN_NOT_REPLAYABLE", "A live parent, evidence and a final authorization check are required.");
  }
  const by = parent && responder && basis ? { kind: "parent" as const, session: responder, run: parent.id, basis } : undefined;
  const answer = by ? parentAnswer(submitted, by) : submitted;
  const resume = snapshotResume(request.resume);
  const ledger = scope.effects.pendings;
  const { runtime } = scope;
  const owner = scope.sessionDeps().lifecycle.capture(session);
  const parentOwner = by && scope.sessionDeps().lifecycle.capture({ kind: "session", id: by.session, revision: 1 });
  const held = await ledger.readSettlement(pending);
  requireAgentQuestion(held, session, run, answer);
  const assigned = held.pending.questionParent;
  let accepted = held.pending.state === "settled", continued = false;
  const checkParent = () => {
    if (!parent || !by) return;
    const origin = runningAttemptOf(scope.boards, parent);
    const at = scope.boards.attemptOf(run);
    const child = at && scope.boards.get(at.board).nodes.find(node => node.id === at.node);
    const attempt = child?.attempts.find(item => item.id === at?.attempt);
    const issuer = scope.liveRuns.get(parent.id);
    const recipient = scope.liveRuns.get(run.id);
    const link = scope.subagentRegistry.linkForSession(session.id, run.id);
    if (link) assertSubagentAuthority(scope.boards, link, scope.subagentRegistry);
    // After admission the new run owns its lifetime. Normal completion of either
    // step no longer invalidates it, but an actual transfer or cancellation does.
    if (continued) {
      const root = at && scope.boards.get(at.board).nodes.find(node => node.id === child?.parent);
      if (!at || !child || !root || child.generation !== at.generation || root.generation !== assigned?.generation) {
        throw createPrologueError("TASKBOARD_STALE_GENERATION", "The step changed hands after the answer.");
      }
      return;
    }
    if (!parentOwner?.() || issuer?.session !== by.session || !issuer.canAct() || session.id === by.session
      || (recipient && (recipient.session !== session.id || !recipient.canAct()))
      || !origin || !at || !child || origin.ref.id !== at.board.id || child.parent !== origin.node.id
      || assigned?.session !== by.session || assigned.generation !== origin.node.generation || (link && link.parentSession.id !== by.session)
      || [origin.node, child].some(node => ["succeeded", "failed", "cancelled", "needs-reconciliation"].includes(node.state))
      || origin.attempt.session.id !== by.session || (!accepted && (attempt?.state !== "running" || attempt.session.id !== session.id))
      || origin.node.generation !== origin.attempt.generation || child.generation !== at.generation
      || origin.node.assignee?.kind !== "session" || origin.node.assignee.id !== by.session
      || child.assignee?.kind !== "session" || child.assignee.id !== session.id) {
      throw createPrologueError("TASKBOARD_CONFLICT", "Only the current direct parent may supply information.");
    }
  };
  const current = () => {
    assertReady(scope.cells);
    if (!owner()) throw createPrologueError("SESSION_NOT_ACTIVE", "The session changed while the question was being answered.");
    if (assertCurrent) assertBeforeAnswer({ assertBeforeAnswer: assertCurrent });
    checkParent();
  };
  if (by && held.pending.purpose !== "information") {
    throw createPrologueError("PENDING_KIND_MISMATCH", "This question requires the person.");
  }
  const prior = held.pending.answeredBy;
  if (held.pending.state === "settled" && (prior?.session !== by?.session || prior?.run !== by?.run || prior?.basis !== by?.basis)) {
    throw createPrologueError("PENDING_ALREADY_SETTLED", "This question already has another answer.");
  }
  checkParent();
  const live = () => scope.liveRuns.get(run.id)?.session === session.id && ledger.hasLiveWaiter(pending);
  if (held.pending.state === "open" && live()) {
    await ledger.answer(pending, answer, await runtime.readClock(), { assertBeforeAnswer() {
      current();
      if (!live()) throw createPrologueError("RUN_NOT_RUNNING", "The original run no longer accepts this answer.");
    } });
    return { status: "delivered" };
  }

  const inputId = answerInputId(pending.id);
  let replayed = held.pending.state === "settled";
  if (!replayed) {
    if (held.pending.state !== "open") throw createPrologueError("PENDING_ALREADY_SETTLED", "This question is closed.");
    if (expectedVersion === undefined) throw createPrologueError("SESSION_HISTORY_UNAVAILABLE", "Inspect the parked run before answering.");
    await runtime.sessions.answerInterrupted(session, run, expectedVersion, pending, answer, { assertBeforeAnswer: current });
    accepted = true;
  } else {
    if (!answeredQuestion(held, answer)) throw createPrologueError("PENDING_ALREADY_SETTLED", "This question already has another answer.");
    current();
    if (scope.sessionLifecycle.ephemeral(session.id)) return { status: "already-answered" };
    if (scope.parkedRuns.byRun.has(run.id)) await runtime.sessions.inspectRecovery(session);
  }

  const opened = await runtime.sessions.open(session);
  if (!opened) throw createPrologueError("SESSION_NOT_ACTIVE", "The session is no longer available.");
  const location = async (): Promise<Result | undefined> => {
    const place = await opened.locateInput(inputId);
    return answerDisposition(inputId, place, !replayed || scope.parkedRuns.byRun.has(run.id));
  };
  const existing = await location();
  if (existing) return existing;
  if (!resume) return { status: "queued", inputId };

  // A new model call requires the caller's fresh launch parameters. No text, tooling or grants from the old wire.
  try {
    current();
    const started = await runtimeStartAgentRun(scope, { ...resume, session: opened, history: "session", queued: [inputId],
      ...(by && { onAccepted(ref) { continued = true; return resume.onAccepted?.(ref); } }) },
      current, { submitted: true, assertBeforeAccept: assertCurrent ? current : undefined, requiredInput: inputId });
    return { status: "continued", inputId, started };
  } catch (error) {
    replayed = true;
    return await location() ?? { status: "queued", inputId, startError: isPrologueError(error) ? error.code : "AGENT_START_INVALID" };
  }
}
