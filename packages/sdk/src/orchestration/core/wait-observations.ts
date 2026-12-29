import { armBoundedTimeout, awaitWhileActive, createPrologueError, parsePattern } from "../../kernel/core/index.js";
import { commandProgress, type CommandProgress } from "./background.js";
import { judgeWait, type WaitSources, type HeldWait, type WaitCondition, type ConditionObservation, type WaitState } from "./waits.js";
import type { RunBinding } from "./taskboard-contract.js";
const invalid = (message: string): never => { throw createPrologueError("WAIT_CONDITION_INVALID", message); };
const STEP_NEEDS_RECONCILIATION = "the step needs reconciliation";

// A late question can also be pending at the deadline. It still carries its revision and was never delivered.
function leftForPerson(one: ConditionObservation | undefined) {
  return one?.status === "pending" && one.source?.version === undefined ? one.source?.ref : undefined;
}

/** A sibling may have woken the parent while a question was left for the person. Only a satisfied question was delivered. */
export function priorQuestions(history: Iterable<HeldWait>, session: string, binding: RunBinding) {
  const questions = new Map<string, Map<string, "satisfied" | "pending">>();
  for (const previous of history) {
    const { scope } = previous;
    // Going on early on a failure told of the questions open at that moment as well.
    const told = previous.state === "satisfied" || previous.early && previous.state === "failed";
    if ((!told && !previous.continued) || (previous.by !== "agent" && !previous.early) || previous.session.id !== session
      || scope.kind !== "board-step" || scope.board !== binding.board || scope.node !== binding.node || scope.generation !== binding.generation) continue;
    previous.on.forEach((condition, i) => {
      const one = previous.observations[i];
      if (condition.kind !== "node" || !condition.asks || condition.board !== binding.board || !one?.source?.ref) return;
      const status = leftForPerson(one) ? "pending" : told && one.status === "satisfied" ? "satisfied" : undefined;
      if (!status) return;
      const refs = questions.get(condition.node) ?? new Map<string, "satisfied" | "pending">();
      if (refs.get(one.source.ref) !== "satisfied") refs.set(one.source.ref, status);
      questions.set(condition.node, refs);
    });
  }
  return questions;
}

/** A question can settle a wait without ending the step or delivering a report. */
export const observedEnd = (one: ConditionObservation | undefined): boolean =>
  one?.fact !== "node-asks" && (one?.status === "satisfied" || one?.status === "failed");

/** A helper can finish again in the same clock tick. Remember each attempt this parent already went on from. */
export function goneOnFrom(history: Iterable<HeldWait>, session: string, binding: RunBinding) {
  const seen = new Map<string, Set<string>>();
  for (const { scope, settledAtMs, session: waiter, on, observations } of history) {
    if (settledAtMs === undefined || waiter.id !== session || scope.kind !== "board-step" || scope.board !== binding.board || scope.node !== binding.node
      || scope.generation !== binding.generation) continue;
    on.forEach((condition, i) => {
      const one = observations[i];
      if (condition.kind !== "node" || condition.board !== binding.board || !one?.source?.version || !observedEnd(one)) return;
      const attempts = seen.get(condition.node) ?? new Set<string>();
      attempts.add(one.source.version);
      seen.set(condition.node, attempts);
    });
  }
  return seen;
}

/** Observations and cycle checks share only the wait's declared sources; they perform no wait effects. */
export function createWaitObservations(input: { readonly sources: WaitSources; readonly now: () => Promise<number> },
  active: ReadonlyMap<string, HeldWait>, history: ReadonlyMap<string, HeldWait>, closed: AbortSignal) {


  /**
   * `run`: the waiter when a run arms the wait (the App's own call passes none). A run's command, envelope and question
   * waits rest only on what belongs to its own session or its lineage (`sources.related`): anything else answers exactly
   * like something that does not exist, so arming it never reveals another session's command output, request or question.
   * A step on any board the App's board rule lets this session read (`sources.readsBoard`; every board without a rule).
   */
  const validate = (condition: Exclude<WaitCondition, { kind: "external" }>, run?: { readonly session: string }): void => {
    const reach = run === undefined ? undefined : input.sources.related?.(run.session) ?? new Set([run.session]);
    const mine = (session: string | undefined): boolean => reach === undefined || (session !== undefined && reach.has(session));
    if (condition.kind === "command") {
      if (typeof condition.task !== "string" || condition.task.length < 1) invalid("A wait on a command names its handle.");
      if (condition.until !== "exit" && condition.until !== "output") invalid('A wait on a command is until "exit" or "output".');
      if (condition.match !== undefined) parsePattern(condition.match, "WAIT_CONDITION_INVALID");
      const task = input.sources.command(condition.task);
      if (task === undefined || !mine(task.session.id)) invalid(`There is no background command ${condition.task}.`);
    } else if (condition.kind === "envelope") {
      if (condition.envelope.kind !== "envelope" || condition.envelope.revision !== 1) invalid("Wait for the exact envelope version.");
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
      if (condition.pending.revision !== 1) invalid("Wait for the exact question version.");
      const question = input.sources.pending(condition.pending.id);
      if (question === undefined || !mine(question.session)) invalid(`There is no question ${condition.pending.id}.`);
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
      for (const wait of active.values()) {
        if (wait.scope.kind === "session" || wait.state !== "waiting" || wait.session.id !== at) continue;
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

  // The registry serializes writes, not observations of unrelated waits.
  const observing = new Map<string, Set<AbortController>>();
  const interrupt = (id: string) => { for (const controller of observing.get(id) ?? []) controller.abort(); };
  const observe = createObserver(input.sources);
  /**
   * Where a waiting wait stands now: its new observations, and whether it ended and how. A fact that happened by the
   * deadline counts even when it is seen after it; at the deadline what is still unknown needs reconciliation and what is
   * still pending has expired. An interrupted command will not say anything again, so it needs reconciliation at once.
   * An external condition only looks: its unknown at the deadline is not known yet (expired), and one that failed to
   * answer too many times in a row is already failed.
   */
  const assess = async (wait: HeldWait, nowMs: number): Promise<{ readonly on: readonly WaitCondition[]; readonly atMs: number; readonly observations: ConditionObservation[]; readonly end?: Exclude<WaitState, "waiting" | "cancelled"> }> => {
    const { deadlineMs } = wait;
    // A read may cross the deadline. Timestamp each result separately so a slow neighbour cannot backdate or
    // invalidate another observation. The checker and the original fact owner supply their own timestamps.
    let anchored: WaitCondition[] | undefined;
    const firstWins = wait.mode === "any" && wait.until === "success";
    const done = new AbortController();
    const signal = AbortSignal.any([closed, done.signal]);
    const readers = observing.get(wait.ref.id) ?? new Set();
    readers.add(done);
    observing.set(wait.ref.id, readers);
    // The deadline is inclusive; mirror the registry scheduler's next representable millisecond.
    let timerFired = false;
    const disarm = deadlineMs === undefined ? undefined : armBoundedTimeout(Math.max(0, deadlineMs + 1 - nowMs), () => {
      timerFired = true;
      done.abort();
    });
    let questions: ReturnType<typeof priorQuestions> | undefined;
    const look = async (condition: WaitCondition, index: number): Promise<ConditionObservation> => {
      const prior = wait.observations[index];
      const check = async (): Promise<ConditionObservation> => {
        // A confirmed line survives exit and a moving output window.
        if (condition.kind === "command" && condition.until === "output" &&
            prior?.status === "satisfied" && prior.fact === "command-output") return prior;
        const anchor = condition.kind === "command" && condition.cursor !== undefined && condition.stderrCursor === undefined
          ? (stderrCursor: number) => {
            if (signal.aborted) return;
            anchored ??= [...wait.on];
            anchored[index] = { ...condition, stderrCursor };
          } : undefined;
        const one = await observe(condition, nowMs, wait, prior, signal, anchor);
        if (condition.kind === "node" && condition.asks && condition.asks.since === undefined
          && (wait.by === "agent" || wait.early) && wait.scope.kind === "board-step" && wait.scope.board === condition.board) {
          // A new question can arrive at the same clock reading, or an earlier one. Only the original decision stays with the person.
          const left = leftForPerson(prior);
          if (prior && left && ((one.status === "pending" && !one.source?.ref) || one.source?.ref === left)) return prior;
          if (one.source?.ref) {
            questions ??= priorQuestions(history.values(), wait.session.id, wait.scope);
            const previous = questions.get(condition.node)?.get(one.source.ref);
            if (previous) return { status: "pending", atMs: nowMs, ...(previous === "pending" && { source: { ref: one.source.ref } }) };
          }
        }
        if (deadlineMs === undefined || condition.kind === "external" || signal.aborted) return one;
        return { ...one, atMs: Math.max(nowMs, await input.now()) };
      };
      let one: ConditionObservation;
      try { one = await awaitWhileActive(check(), signal); }
      catch (error) {
        if (!done.signal.aborted || closed.aborted) throw error;
        return prior ?? { status: "pending", atMs: nowMs };
      }
      if (firstWins && one.status === "satisfied" && (deadlineMs === undefined || (one.factAtMs ?? one.atMs) <= deadlineMs)) done.abort();
      return one;
    };
    let looked: ConditionObservation[];
    try { looked = await Promise.all(wait.on.map(look)); }
    finally {
      disarm?.();
      readers.delete(done);
      if (!readers.size) observing.delete(wait.ref.id);
      done.abort();
    }
    const on = anchored ?? wait.on;
    // The physical timer may run ahead of the Host clock. If the clock is
    // unavailable, retain the last confirmed time and let the next look decide.
    let through = nowMs;
    if (timerFired && deadlineMs !== undefined && nowMs <= deadlineMs) {
      through = Math.max(nowMs, await awaitWhileActive(input.now().catch(() => nowMs), closed));
    }
    const atMs = looked.reduce((at, one) => Math.max(at, one.atMs), through);
    const past = deadlineMs !== undefined && atMs > deadlineMs;
    // After the deadline a fact counts only when it happened by it (when the owner says when it happened).
    const observations = looked.map((one, index) => {
      if (!past || (one.status !== "satisfied" && one.status !== "failed") || (one.factAtMs ?? one.atMs) <= deadlineMs) return one;
      const prior = wait.observations[index];
      if (one.factAtMs === undefined && prior?.status === one.status && (prior.factAtMs ?? prior.atMs) <= deadlineMs
        && prior.source?.ref === one.source?.ref && prior.source?.version === one.source?.version) return prior;
      return { ...one, status: "pending" as const, note: "not confirmed by the deadline" };
    });
    const verdict = judgeObserved(wait, observations);
    if (verdict !== "waiting") return { on, atMs, observations, end: verdict };
    // An interrupted command, or a waited-on step whose run did not survive a restart: neither will say anything again.
    const interrupted = wait.on.some((condition, index) => observations[index]?.status === "unknown" && (
      condition.kind === "command" && observations[index]?.fact === "command-interrupted"
      || condition.kind === "node" && observations[index]?.fact === "node-needs-reconciliation"));
    if (interrupted) return { on, atMs, observations, end: "needs-reconciliation" };
    if (past) {
      const unsettled = observations.some((one, index) => one.status === "unknown" && wait.on[index]?.kind !== "external");
      return { on, atMs, observations, end: unsettled ? "needs-reconciliation" : "expired" };
    }
    return { on, atMs, observations };
  };

  return { validate, sessionOf, pathBack, assess, interrupt };
}

/** Outside a source refresh only external observations are current.
 * A stale answer to a question or an old step must not decide a mixed wait. */
export function judgeObserved(wait: HeldWait, observations: readonly ConditionObservation[], externalOnly = false) {
  if (wait.checks?.progress.some((one, index) => one?.stopped && observations[index]?.status === "unknown")) {
    return "needs-reconciliation" as const;
  }
  const statuses = observations.map((one, index) => externalOnly && wait.on[index]?.kind !== "external" ? "pending" as const : one.status);
  return wait.early ? judgeEarly(statuses, observations) : judgeWait(wait.mode, wait.until, statuses);
}

/**
 * Work handed out: over once all of it has settled, or before that once one failed or asked. A step that was called off
 * brings nothing and holds nobody up, so it counts only when every one of them was: then there is nothing left to wait for.
 */
function judgeEarly(statuses: readonly ConditionObservation["status"][], observations: readonly ConditionObservation[]) {
  const left = statuses.flatMap((status, index) => observations[index]?.fact === "node-called-off" ? [] : [{ status, asked: observations[index]?.fact === "node-asks" }]);
  if (left.length < 1 || left.some(one => one.status === "failed")) return "failed" as const;
  return left.some(one => one.status === "satisfied" && one.asked) || left.every(one => one.status === "satisfied") ? "satisfied" as const : "waiting" as const;
}

function createObserver(sources: WaitSources) {
  const bounded = (text: string): string => text.length > 400 ? `${text.slice(0, 399)}…` : text;
  /** One condition, in four states. A failure to look is unknown, said so, never swallowed into "not yet". */
  return async (condition: WaitCondition, nowMs: number, wait: HeldWait, last: ConditionObservation | undefined, signal: AbortSignal, anchor?: (stderrCursor: number) => void): Promise<ConditionObservation> => {
    try {
      const waiter = wait.session.id, early = wait.early === true;
      // Looked at by its checker on its own schedule, never here: what the last look saw stands.
      if (condition.kind === "external") return last ?? { status: "pending", atMs: nowMs };
      if (condition.kind === "node") {
        const node = sources.node(condition.board, condition.node, waiter);
        if (node === undefined) return { status: "unknown", atMs: nowMs, note: "the step is gone" };
        const end = { atMs: nowMs, ...(node.attempt !== undefined && { source: { version: node.attempt } }) };
        const fact = node.endedAtMs === undefined ? {} : { factAtMs: node.endedAtMs };
        // The step can already show success when the person withdraws the unfinished reply.
        if (early && node.withdrawn && (node.state === "succeeded" || node.state === "failed"))
          return { status: "failed", ...end, fact: "node-called-off", note: "cancelled" };
        const reporting = early && node.reportingTo === waiter;
        if (!reporting && node.state === "succeeded") return { status: "satisfied", ...end, ...fact };
        if ((!reporting && node.state === "failed") || node.state === "cancelled") {
          return { status: "failed", ...end, ...fact, ...(node.state === "cancelled" && { fact: "node-called-off" as const }), note: node.state };
        }
        if (node.state === "needs-reconciliation") return { status: "unknown", atMs: nowMs, fact: "node-needs-reconciliation", note: STEP_NEEDS_RECONCILIATION };
        // Reopening returns the interrupted attempt to its owner. An unstarted reservation is still pending.
        if (node.queued || reporting) return { status: "pending", atMs: nowMs };
        // Back with the one waiting on it, unfinished (a subagent ended without finishing it): nobody else will end it.
        if (node.holder === waiter) {
          if (early && node.answered) return { status: "satisfied", ...end, note: "back with you, its answer is in" };
          return { status: "failed", ...end, ...(node.withdrawn && { fact: "node-called-off" as const }), note: "back with you unfinished" };
        }
        if (condition.asks !== undefined) {
          const background = early && wait.scope.kind === "board-step" && wait.scope.board === condition.board
            && wait.afterwards !== "end-step" && wait.autoContinue && condition.asks.since === undefined;
          const question = sources.question?.(condition.board, condition.node, background ? waiter : undefined);
          if (question?.forPerson) return { status: "pending", atMs: nowMs, source: { ref: question.id } };
          if (question !== undefined && question.askedAtMs >= (condition.asks.since ?? 0)) {
            return { status: "satisfied", atMs: nowMs, fact: "node-asks", factAtMs: question.askedAtMs, note: `asks question ${question.id}`,
              source: { ref: question.id, version: String(question.revision) } };
          }
        }
        return { status: "pending", atMs: nowMs };
      }
      if (condition.kind === "envelope") {
        const reply = await sources.replyTo(condition.envelope.id, nowMs);
        if (reply !== undefined) return { status: "satisfied", atMs: nowMs, ...(reply.atMs === undefined ? {} : { factAtMs: reply.atMs }), source: { ref: reply.id } };
        const envelope = sources.envelope(condition.envelope.id, nowMs);
        if (envelope === undefined) return { status: "unknown", atMs: nowMs, note: "the envelope is gone" };
        if (["rejected", "cancelled", "expired", "completed"].includes(envelope.state)) return { status: "failed", atMs: nowMs, note: envelope.state === "completed" ? "settled without an answer" : envelope.state };
        return { status: "pending", atMs: nowMs };
      }
      if (condition.kind === "command") {
        const task = sources.command(condition.task);
        if (task === undefined) return { status: "unknown", atMs: nowMs, note: `background command ${condition.task} is no longer known` };
        let output: CommandProgress | undefined;
        if (condition.until === "output") {
          let compiled: RegExp | undefined;
          try {
            if (condition.match !== undefined) compiled = parsePattern(condition.match, "WAIT_CONDITION_INVALID");
          } catch {
            return { status: "failed", atMs: nowMs, note: "match regular expression is invalid" };
          }
          // The read that pins stderr already has stdout. Do not sample the two streams twice.
          const seen = await sources.commandOutput(condition.task, condition.cursor ?? 0, compiled,
            anchor ? Number.MAX_SAFE_INTEGER : condition.stderrCursor, signal);
          if (seen) { anchor?.(seen.stderrCursor); output = commandProgress(seen); }
          if (seen?.matched !== undefined && seen.text.length > 0) {
            return { status: "satisfied", atMs: nowMs, fact: "command-output", ...(output && { output }), note: bounded(condition.match === undefined ? "printed output" : `matched: ${seen.matched}`) };
          }
        }
        const fact = { ...(task.endedAtMs !== undefined && { factAtMs: task.endedAtMs }), ...(output && { output }) };
        if (task.state === "running") return { status: "pending", atMs: nowMs };
        if (task.state === "interrupted") return { status: "unknown", atMs: nowMs, ...fact, fact: "command-interrupted", note: "interrupted" };
        if (task.state === "succeeded" && condition.until === "exit") return { status: "satisfied", atMs: nowMs, ...fact, fact: "command-exit" };
        const exit = task.exitCode === undefined ? "" : ` (exit ${String(task.exitCode)})`;
        return { status: "failed", atMs: nowMs, ...fact, fact: "command-exit", note: bounded(`${task.state}${exit}`) };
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
