import { createPrologueError } from "../../kernel/core/index.js";
import { validateExternal, type ConditionCheckers } from "./external-checks.js";
import { isSafeRegexSource } from "./safe-regex.js";
import { judgeWait, type WaitSources, type WaitLimits, type HeldWait, type WaitCondition, type ConditionObservation, type WaitState } from "./waits.js";
const invalid = (message: string): never => { throw createPrologueError("WAIT_CONDITION_INVALID", message); };
const STEP_NEEDS_RECONCILIATION = "the step needs reconciliation";

/** Observations and cycle checks share only the wait's declared sources; they perform no wait effects. */
export function createWaitObservations(input: { readonly sources: WaitSources; readonly checkers?: ConditionCheckers },
  held: ReadonlyMap<string, HeldWait>, limits: WaitLimits) {


  /**
   * `run`: the waiter when a run arms the wait (the App's own call passes none). A run's command, envelope and question
   * waits rest only on what belongs to its own session or its lineage (`sources.related`): anything else answers exactly
   * like something that does not exist, so arming it never reveals another session's command output, request or question.
   * A step on any board the App's board rule lets this session read (`sources.readsBoard`; every board without a rule).
   */
  const validate = (condition: WaitCondition, run?: { readonly session: string }): void => {
    const reach = run === undefined ? undefined : input.sources.related?.(run.session) ?? new Set([run.session]);
    const mine = (session: string | undefined): boolean => reach === undefined || (session !== undefined && reach.has(session));
    if (condition.kind === "command") {
      if (typeof condition.task !== "string" || condition.task.length < 1) invalid("A wait on a command names its handle.");
      if (condition.until !== "exit" && condition.until !== "output") invalid('A wait on a command is until "exit" or "output".');
      if (condition.match !== undefined && pattern(condition.match) === undefined) invalid(`"${condition.match}" is not a valid regular expression.`);
      const task = input.sources.command(condition.task);
      if (task === undefined || !mine(task.session.id)) invalid(`There is no background command ${condition.task}.`);
    } else if (condition.kind === "envelope") {
      const envelope = input.sources.envelope(condition.envelope.id);
      if (envelope === undefined || !mine(envelope.from) && !mine(envelope.to)) invalid(`There is no envelope ${condition.envelope.id}.`);
    } else if (condition.kind === "node") {
      if (run !== undefined && input.sources.readsBoard?.(run.session, condition.board) === false) {
        throw createPrologueError("TASKBOARD_ACCESS_DENIED", `This session may not read task board ${condition.board}; the app's board rule refuses it. Nothing was armed.`);
      }
      if (input.sources.node(condition.board, condition.node) === undefined) invalid(`There is no step ${condition.node} on board ${condition.board}.`);
      const asks = condition.asks as unknown;
      if (asks !== undefined && (asks === null || typeof asks !== "object" || Array.isArray(asks)
        || Object.keys(asks).some((key) => key !== "since")
        || (asks as { since?: unknown }).since !== undefined && !Number.isSafeInteger((asks as { since?: unknown }).since))) {
        invalid("A wait on a step's questions is { since? } with since a time in milliseconds.");
      }
    } else if (condition.kind === "pending") {
      const question = input.sources.pending(condition.pending.id);
      if (question === undefined || !mine(question.session)) invalid(`There is no question ${condition.pending.id}.`);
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

  const observe = createObserver(input.sources);
  /**
   * Where a waiting wait stands now: its new observations, and whether it ended and how. A fact that happened by the
   * deadline counts even when it is seen after it; at the deadline what is still unknown needs reconciliation and what is
   * still pending has expired. An interrupted command will not say anything again, so it needs reconciliation at once.
   * An external condition only looks: its unknown at the deadline is not known yet (expired), and one that failed to
   * answer too many times in a row is already failed.
   */
  const assess = async (wait: HeldWait, nowMs: number): Promise<{ readonly observations: ConditionObservation[]; readonly end?: Exclude<WaitState, "waiting" | "cancelled"> }> => {
    const looked = await Promise.all(wait.on.map((condition, index) => observe(condition, nowMs, wait.session.id, wait.observations[index])));
    const { deadlineMs } = wait;
    const past = deadlineMs !== undefined && nowMs > deadlineMs;
    // After the deadline a fact counts only when it happened by it (when the owner says when it happened).
    const observations = looked.map((one) => past && (one.status === "satisfied" || one.status === "failed") && one.factAtMs !== undefined && one.factAtMs > deadlineMs
      ? { ...one, status: "pending" as const, note: "happened after the deadline" } : one);
    const verdict = judgeWait(wait.mode, wait.until, observations.map((one) => one.status));
    if (verdict !== "waiting") return { observations, end: verdict };
    // An interrupted command, or a waited-on step whose run did not survive a restart: neither will say anything again.
    const interrupted = wait.on.some((condition, index) => observations[index]?.status === "unknown" && (
      condition.kind === "command" && observations[index]?.note === "interrupted"
      || condition.kind === "node" && observations[index]?.note === STEP_NEEDS_RECONCILIATION));
    // A checker the App stopped (refused) while what it saw is still unknown will not say anything again either.
    const stopped = wait.checks?.progress.some((one, index) => one?.stopped !== undefined && observations[index]?.status === "unknown") === true;
    if (interrupted || stopped) return { observations, end: "needs-reconciliation" };
    if (past) {
      const unsettled = observations.some((one, index) => one.status === "unknown" && wait.on[index]?.kind !== "external");
      return { observations, end: unsettled ? "needs-reconciliation" : "expired" };
    }
    return { observations };
  };

  return { validate, sessionOf, pathBack, assess };
}

function createObserver(sources: WaitSources) {
  const bounded = (text: string): string => text.length > 400 ? `${text.slice(0, 399)}…` : text;
  /** One condition, in four states. A failure to look is unknown, said so, never swallowed into "not yet". */
  return async (condition: WaitCondition, nowMs: number, waiter: string, last: ConditionObservation | undefined): Promise<ConditionObservation> => {
    try {
      // Looked at by its checker on its own schedule, never here: what the last look saw stands.
      if (condition.kind === "external") return last ?? { status: "pending", atMs: nowMs };
      if (condition.kind === "node") {
        const node = sources.node(condition.board, condition.node);
        if (node === undefined) return { status: "unknown", atMs: nowMs, note: "the step is gone" };
        const fact = node.endedAtMs === undefined ? {} : { factAtMs: node.endedAtMs };
        if (node.state === "succeeded") return { status: "satisfied", atMs: nowMs, ...fact };
        if (node.state === "failed" || node.state === "cancelled") return { status: "failed", atMs: nowMs, ...fact, note: node.state };
        if (node.state === "needs-reconciliation") return { status: "unknown", atMs: nowMs, note: STEP_NEEDS_RECONCILIATION };
        // Back with the one waiting on it, unfinished (a subagent ended without finishing it): nobody else will end it.
        if (node.holder === waiter) return { status: "failed", atMs: nowMs, note: "back with you unfinished" };
        if (condition.asks !== undefined) {
          const question = sources.question?.(condition.board, condition.node);
          if (question !== undefined && question.askedAtMs >= (condition.asks.since ?? 0)) {
            return { status: "satisfied", atMs: nowMs, factAtMs: question.askedAtMs, note: `asks question ${question.id}`,
              source: { ref: question.id, version: String(question.revision) } };
          }
        }
        return { status: "pending", atMs: nowMs };
      }
      if (condition.kind === "envelope") {
        const reply = sources.replyTo(condition.envelope.id);
        if (reply !== undefined) return { status: "satisfied", atMs: nowMs, ...(reply.atMs === undefined ? {} : { factAtMs: reply.atMs }), source: { ref: reply.id } };
        const envelope = sources.envelope(condition.envelope.id);
        if (envelope === undefined) return { status: "unknown", atMs: nowMs, note: "the envelope is gone" };
        if (["rejected", "cancelled", "expired", "completed"].includes(envelope.state)) return { status: "failed", atMs: nowMs, note: envelope.state === "completed" ? "settled without an answer" : envelope.state };
        return { status: "pending", atMs: nowMs };
      }
      if (condition.kind === "command") {
        const task = sources.command(condition.task);
        if (task === undefined) return { status: "unknown", atMs: nowMs, note: `background command ${condition.task} is no longer known` };
        if (condition.until === "output") {
          const compiled = condition.match === undefined ? undefined : pattern(condition.match);
          if (condition.match !== undefined && compiled === undefined) {
            return { status: "failed", atMs: nowMs, note: "match regular expression is invalid or unsafe" };
          }
          const seen = condition.errCursor === undefined ? await sources.commandOutput(condition.task, condition.cursor ?? 0, compiled)
            : await sources.commandOutput(condition.task, condition.cursor ?? 0, compiled, condition.errCursor);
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
      const question = sources.pending(condition.pending.id);
      if (question === undefined) return { status: "unknown", atMs: nowMs, note: "the question is gone" };
      if (question.state === "settled" && question.denied === true) return { status: "failed", atMs: nowMs, note: "denied" };
      if (question.state === "settled") return { status: "satisfied", atMs: nowMs, source: { ref: condition.pending.id, version: String(condition.pending.revision) } };
      if (question.state === "open") return { status: "pending", atMs: nowMs };
      return { status: "failed", atMs: nowMs, note: question.state };
    } catch (error) {
      return { status: "unknown", atMs: nowMs, note: bounded(`could not look: ${error instanceof Error ? error.message : String(error)}`) };
    }
  };


}

function pattern(match: string | undefined): RegExp | undefined {
  if (match === undefined || !isSafeRegexSource(match)) return undefined;
  try { return new RegExp(match); } catch { return undefined; }
}
