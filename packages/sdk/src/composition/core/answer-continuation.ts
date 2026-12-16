import { assertBeforeAnswer, answeredQuestion, submittedAnswer, requireAgentQuestion } from "../../effect-policy/core/index.js";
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
  const answer = submittedAnswer(request.answer);
  const { expectedVersion, assertCurrent } = request;
  const resume = snapshotResume(request.resume);
  const ledger = scope.effects.pendings;
  const { runtime } = scope;
  const owner = scope.sessionDeps().lifecycle.capture(session);
  const current = () => {
    assertReady(scope.cells);
    if (!owner()) throw createPrologueError("SESSION_NOT_ACTIVE", "The session changed while the question was being answered.");
    if (assertCurrent) assertBeforeAnswer({ assertBeforeAnswer: assertCurrent });
  };
  const held = await ledger.readSettlement(pending);
  requireAgentQuestion(held, session, run, answer);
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
    const started = await runtimeStartAgentRun(scope, { ...resume, session: opened, history: "session", queued: [inputId] },
      current, { submitted: true, assertBeforeAccept: assertCurrent ? current : undefined, requiredInput: inputId });
    return { status: "continued", inputId, started };
  } catch (error) {
    replayed = true;
    return await location() ?? { status: "queued", inputId, startError: isPrologueError(error) ? error.code : "AGENT_START_INVALID" };
  }
}
