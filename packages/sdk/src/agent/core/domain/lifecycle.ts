import type { ExactRef } from "../../../kernel/identity.js";
import {
  type AgentDomainCommandV1,
  commandIdempotencyKey,
  decodeAgentDomainCommandV1,
  isPublicCommandKind,
} from "./control-command.js";
import {
  type AgentDomainFactsV1,
  type AgentLastCommandV1,
  type AgentLoopDomainResultV1,
  type AgentRunRecordV1,
  type AgentTurnRecordV1,
  type AgentTurnState,
  alignedAttemptState,
  alignedOperationState,
  buildPreparedRun,
  cloneRunRecord,
  cloneTurnRecord,
  copyAgentRunRecordV1,
  createAgentLoopErrorV1,
  decodeAgentDomainFactsV1,
  isTerminalTurnState,
  makePreparedTurn,
  nextAgentRevision,
  nonTerminalTurns,
  okResult,
  readClosedDataObject,
  snapshotValue,
} from "./run.js";

export type AgentTransitionAppliedV1 = Readonly<{
  readonly status: "applied" | "no_change";
  readonly write: boolean;
  readonly beforeRef: ExactRef<"agent-run"> | null;
  readonly after: AgentRunRecordV1;
}>;

export type AgentTransitionSteerV1 = Readonly<{
  readonly status: "steer-eligible";
  readonly write: false;
  readonly beforeRef: ExactRef<"agent-run">;
  readonly turnRef: ExactRef<"agent-turn">;
}>;

export type AgentTransitionValueV1 = AgentTransitionAppliedV1 | AgentTransitionSteerV1;

function invalid<T>(): AgentLoopDomainResultV1<T> {
  return createAgentLoopErrorV1("AGENT_COMMAND_INVALID");
}

function invalidEdge<T>(): AgentLoopDomainResultV1<T> {
  return createAgentLoopErrorV1("INVALID_RUN_TRANSITION");
}

function lastCommandFrom(
  command: AgentDomainCommandV1,
  facts: AgentDomainFactsV1,
): AgentLastCommandV1 | undefined {
  const idempotencyKey = commandIdempotencyKey(command);
  if (!idempotencyKey) {
    return undefined;
  }
  return Object.freeze({
    idempotencyKey,
    commandFingerprint: facts.commandFingerprint,
  });
}

function activeTurn(record: AgentRunRecordV1): AgentTurnRecordV1 | undefined {
  if (record.activeTurnId === undefined) {
    return undefined;
  }
  return record.turns.find((turn) => turn.id === record.activeTurnId);
}

function latestTurn(record: AgentRunRecordV1): AgentTurnRecordV1 | undefined {
  return record.turns[record.turns.length - 1];
}

function targetTurn(record: AgentRunRecordV1, turnId: string | undefined): AgentTurnRecordV1 | undefined {
  if (turnId !== undefined) {
    return record.turns.find((turn) => turn.id === turnId);
  }
  return activeTurn(record) ?? nonTerminalTurns(record.turns)[0];
}

function replaceTurn(
  turns: readonly AgentTurnRecordV1[],
  nextTurn: AgentTurnRecordV1,
): readonly AgentTurnRecordV1[] {
  return Object.freeze(turns.map((turn) => turn.id === nextTurn.id ? nextTurn : cloneTurnRecord(turn)));
}

function mapNonTerminalTurns(
  turns: readonly AgentTurnRecordV1[],
  nowMs: number,
  state: AgentTurnState,
  retryEligible?: boolean,
): readonly AgentTurnRecordV1[] {
  return Object.freeze(turns.map((turn) => {
    if (isTerminalTurnState(turn.state)) {
      return cloneTurnRecord(turn);
    }
    const nextRevision = nextAgentRevision(turn.revision);
    if (nextRevision === undefined) {
      return cloneTurnRecord(turn);
    }
    return cloneTurnRecord(turn, {
      revision: nextRevision,
      state,
      updatedAtMs: nowMs,
      ...(retryEligible !== undefined ? { retryEligible } : { omitRetryEligible: true }),
    });
  }));
}

function applied(
  record: AgentRunRecordV1 | null,
  after: AgentRunRecordV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  return okResult(Object.freeze({
    status: "applied" as const,
    write: true,
    beforeRef: record ? Object.freeze({ ...record.ref }) : null,
    after,
  }));
}

function noChange(
  record: AgentRunRecordV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  const after = cloneRunRecord(record, {});
  if (!after) {
    return invalid();
  }
  return okResult(Object.freeze({
    status: "no_change" as const,
    write: false,
    beforeRef: Object.freeze({ ...record.ref }),
    after,
  }));
}

function bumpRun(
  record: AgentRunRecordV1,
  facts: AgentDomainFactsV1,
  command: AgentDomainCommandV1,
  patch: Parameters<typeof cloneRunRecord>[1],
): AgentRunRecordV1 | undefined {
  const revision = nextAgentRevision(record.revision);
  if (revision === undefined || facts.nowMs < record.updatedAtMs) {
    return undefined;
  }
  const lastCommand = lastCommandFrom(command, facts) ?? record.lastCommand;
  return cloneRunRecord(record, {
    ...patch,
    revision,
    updatedAtMs: facts.nowMs,
    ...(lastCommand ? { lastCommand } : {}),
  });
}

function noActiveDispatch(outcome: AgentDomainFactsV1["externalOutcome"]): boolean {
  return outcome === "none" || outcome === "not-dispatched";
}

function requirePastPreparedExternal(record: AgentRunRecordV1, facts: AgentDomainFactsV1): boolean {
  const turn = activeTurn(record) ?? latestTurn(record);
  if (!turn || turn.state === "prepared") {
    return true;
  }
  return facts.externalOutcome !== undefined;
}

function checkAlignment(
  record: AgentRunRecordV1 | null,
  facts: AgentDomainFactsV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> | undefined {
  if (record === null) {
    if (facts.operationState !== undefined && facts.operationState !== "prepared") {
      return createAgentLoopErrorV1("AGENT_COMMAND_INVALID", { reason: "operation_alignment" });
    }
    if (facts.attemptState !== undefined && facts.attemptState !== "prepared") {
      return createAgentLoopErrorV1("AGENT_COMMAND_INVALID", { reason: "operation_alignment" });
    }
    return undefined;
  }
  if (facts.operationState !== undefined && facts.operationState !== alignedOperationState(record.state)) {
    return createAgentLoopErrorV1("AGENT_COMMAND_INVALID", { reason: "operation_alignment" });
  }
  if (facts.attemptState !== undefined) {
    const turn = activeTurn(record) ?? latestTurn(record);
    if (!turn || facts.attemptState !== alignedAttemptState(turn.state)) {
      return createAgentLoopErrorV1("AGENT_COMMAND_INVALID", { reason: "operation_alignment" });
    }
  }
  return undefined;
}

function checkIdempotency(
  record: AgentRunRecordV1,
  command: AgentDomainCommandV1,
  facts: AgentDomainFactsV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> | undefined {
  const key = commandIdempotencyKey(command);
  if (!key || !record.lastCommand || record.lastCommand.idempotencyKey !== key) {
    return undefined;
  }
  if (record.lastCommand.commandFingerprint === facts.commandFingerprint) {
    return noChange(record);
  }
  return createAgentLoopErrorV1("IDEMPOTENCY_CONFLICT");
}

function commandRunRef(command: AgentDomainCommandV1): ExactRef<"agent-run"> | undefined {
  return "runRef" in command ? command.runRef : undefined;
}

function applyStart(
  record: AgentRunRecordV1 | null,
  command: Extract<AgentDomainCommandV1, { kind: "start" }>,
  facts: AgentDomainFactsV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  if (record !== null) {
    return invalidEdge();
  }
  if (!facts.resolutionCommitted) {
    return createAgentLoopErrorV1("RESOLUTION_DENIED");
  }
  const lastCommand = lastCommandFrom(command, facts);
  const after = buildPreparedRun({
    runId: command.runId,
    sessionRef: command.sessionRef,
    operationRef: command.operationRef,
    resolutionReceiptRef: command.resolutionReceiptRef,
    mode: command.mode,
    nowMs: facts.nowMs,
    turnId: command.turnId ?? "turn-1",
    lastCommand,
  });
  if (!after) {
    return invalid();
  }
  return applied(null, after);
}

function applyContinue(
  record: AgentRunRecordV1,
  command: Extract<AgentDomainCommandV1, { kind: "continue" }>,
  facts: AgentDomainFactsV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  if (record.state === "prepared") {
    return createAgentLoopErrorV1("RUN_NOT_CONTINUABLE");
  }
  if (record.state === "waiting-input") {
    return createAgentLoopErrorV1("CONTINUE_INPUT_INVALID");
  }
  if (record.state !== "running") {
    return invalidEdge();
  }
  if (facts.externalOutcome === "unknown") {
    return invalidEdge();
  }
  if (nonTerminalTurns(record.turns).length > 0) {
    return createAgentLoopErrorV1("TURN_ALREADY_ACTIVE");
  }
  if (facts.externalOutcome === "known-in-flight") {
    return invalidEdge();
  }
  if (!facts.resolutionCommitted) {
    return createAgentLoopErrorV1("RESOLUTION_DENIED");
  }
  if (record.turns.length >= 256 || record.turns.some((turn) => turn.id === command.turnId)) {
    return invalid();
  }
  const nextTurn = makePreparedTurn({
    id: command.turnId,
    ordinal: record.turns.length + 1,
    nowMs: facts.nowMs,
  });
  const after = bumpRun(record, facts, command, {
    turns: Object.freeze([...record.turns.map((turn) => cloneTurnRecord(turn)), nextTurn]),
    clearActiveTurnId: true,
    clearControlRequest: true,
  });
  return after ? applied(record, after) : invalid();
}

function applyContinuePending(
  record: AgentRunRecordV1,
  command: Extract<AgentDomainCommandV1, { kind: "continue-pending" }>,
  facts: AgentDomainFactsV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  if (record.state !== "waiting-input") {
    return createAgentLoopErrorV1("CONTINUE_INPUT_INVALID");
  }
  if (command.pendingKind === "resolved-input") {
    if (facts.openRequestMatched !== true) {
      return createAgentLoopErrorV1("CONTINUE_INPUT_INVALID");
    }
  } else if (facts.observationsCommitted !== true) {
    return createAgentLoopErrorV1("OBSERVATION_NOT_COMMITTED");
  }
  const turn = activeTurn(record);
  if (!turn) {
    return invalid();
  }
  const after = bumpRun(record, facts, command, {
    state: "running",
    clearWaitingInputKey: true,
    activeTurnId: turn.id,
    clearControlRequest: true,
  });
  return after ? applied(record, after) : invalid();
}

function applySteer(
  record: AgentRunRecordV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  if (record.state !== "running") {
    return createAgentLoopErrorV1("RUN_NOT_RUNNING");
  }
  const turn = activeTurn(record);
  if (!turn || (turn.state !== "receiving" && turn.state !== "awaiting-tools")) {
    return createAgentLoopErrorV1("TURN_NOT_ACTIVE");
  }
  return okResult(Object.freeze({
    status: "steer-eligible" as const,
    write: false as const,
    beforeRef: Object.freeze({ ...record.ref }),
    turnRef: Object.freeze({
      kind: "agent-turn" as const,
      id: turn.id,
      revision: turn.revision,
    }),
  }));
}

function cancelRun(
  record: AgentRunRecordV1,
  facts: AgentDomainFactsV1,
  command: AgentDomainCommandV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  const turns = mapNonTerminalTurns(record.turns, facts.nowMs, "cancelled");
  const after = bumpRun(record, facts, command, {
    state: "cancelled",
    turns,
    clearActiveTurnId: true,
    clearControlRequest: true,
    clearWaitingInputKey: true,
  });
  return after ? applied(record, after) : invalid();
}

function pauseRun(
  record: AgentRunRecordV1,
  facts: AgentDomainFactsV1,
  command: AgentDomainCommandV1,
  keepWaitingKey: boolean,
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  const after = bumpRun(record, facts, command, {
    state: "paused",
    clearActiveTurnId: true,
    clearControlRequest: true,
    ...(keepWaitingKey ? {} : { clearWaitingInputKey: true }),
  });
  return after ? applied(record, after) : invalid();
}

function requestControl(
  record: AgentRunRecordV1,
  facts: AgentDomainFactsV1,
  command: AgentDomainCommandV1,
  request: "pause-requested" | "cancellation-requested",
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  if (record.controlRequest === request) {
    return noChange(record);
  }
  if (record.controlRequest !== undefined) {
    return invalidEdge();
  }
  const after = bumpRun(record, facts, command, {
    state: "running",
    controlRequest: request,
  });
  return after ? applied(record, after) : invalid();
}

function reconcileRun(
  record: AgentRunRecordV1,
  facts: AgentDomainFactsV1,
  command: AgentDomainCommandV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  const turns = mapNonTerminalTurns(record.turns, facts.nowMs, "reconciliation-required");
  const after = bumpRun(record, facts, command, {
    state: "reconciliation-required",
    turns,
    clearActiveTurnId: true,
    clearControlRequest: true,
    clearWaitingInputKey: true,
  });
  return after ? applied(record, after) : invalid();
}

function applyStop(
  record: AgentRunRecordV1,
  command: Extract<AgentDomainCommandV1, { kind: "stop" | "pause" | "resume" }>,
  facts: AgentDomainFactsV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  if (record.state === "completed" || record.state === "failed" || record.state === "cancelled" ||
    record.state === "reconciliation-required") {
    return noChange(record);
  }
  if (record.state === "prepared" || record.state === "waiting-input" || record.state === "paused") {
    return cancelRun(record, facts, command);
  }
  if (record.state !== "running") {
    return invalidEdge();
  }
  if (facts.externalOutcome === "unknown") {
    return reconcileRun(record, facts, command);
  }
  if (noActiveDispatch(facts.externalOutcome)) {
    return cancelRun(record, facts, command);
  }
  return requestControl(record, facts, command, "cancellation-requested");
}

function applyPause(
  record: AgentRunRecordV1,
  command: Extract<AgentDomainCommandV1, { kind: "stop" | "pause" | "resume" }>,
  facts: AgentDomainFactsV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  if (record.state === "paused") {
    return noChange(record);
  }
  if (record.state === "waiting-input") {
    return pauseRun(record, facts, command, true);
  }
  if (record.state !== "running") {
    return invalidEdge();
  }
  if (facts.externalOutcome === "unknown") {
    return reconcileRun(record, facts, command);
  }
  if (noActiveDispatch(facts.externalOutcome)) {
    return pauseRun(record, facts, command, false);
  }
  return requestControl(record, facts, command, "pause-requested");
}

function applyResume(
  record: AgentRunRecordV1,
  command: Extract<AgentDomainCommandV1, { kind: "stop" | "pause" | "resume" }>,
  facts: AgentDomainFactsV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  if (record.state !== "paused") {
    return invalidEdge();
  }
  if (facts.revalidationPassed !== true) {
    return createAgentLoopErrorV1("RESOLUTION_DENIED");
  }
  const open = nonTerminalTurns(record.turns)[0];
  if (record.waitingInputKey !== undefined) {
    if (!open) {
      return invalid();
    }
    const after = bumpRun(record, facts, command, {
      state: "waiting-input",
      activeTurnId: open.id,
    });
    return after ? applied(record, after) : invalid();
  }
  const after = bumpRun(record, facts, command, {
    state: "running",
    ...(open ? { activeTurnId: open.id } : { clearActiveTurnId: true }),
    clearControlRequest: true,
  });
  return after ? applied(record, after) : invalid();
}

function applyRetry(
  record: AgentRunRecordV1,
  command: Extract<AgentDomainCommandV1, { kind: "retry" }>,
  facts: AgentDomainFactsV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  if (record.state === "reconciliation-required") {
    return createAgentLoopErrorV1("RETRY_RECONCILIATION_REQUIRED");
  }
  if (record.state !== "failed") {
    return invalidEdge();
  }
  const failed = record.turns.find((turn) => turn.id === command.failedTurnRef.id);
  if (!failed || failed.state !== "failed" || command.failedTurnRef.revision !== failed.revision) {
    return invalid();
  }
  if (
    facts.retryable !== true ||
    facts.allEffectsKnownTerminal !== true ||
    facts.budgetReservable !== true ||
    failed.retryEligible === false
  ) {
    return createAgentLoopErrorV1("RETRY_NOT_SAFE");
  }
  if (record.turns.length >= 256 || record.turns.some((turn) => turn.id === command.turnId)) {
    return invalid();
  }
  const nextTurn = makePreparedTurn({
    id: command.turnId,
    ordinal: record.turns.length + 1,
    nowMs: facts.nowMs,
  });
  const after = bumpRun(record, facts, command, {
    state: "prepared",
    turns: Object.freeze([...record.turns.map((turn) => cloneTurnRecord(turn)), nextTurn]),
    clearActiveTurnId: true,
    clearControlRequest: true,
    clearWaitingInputKey: true,
  });
  return after ? applied(record, after) : invalid();
}

function applyActivate(
  record: AgentRunRecordV1,
  command: Extract<AgentDomainCommandV1, { kind: "activate-turn" | "mark-model-dispatched" | "mark-receiving" | "mark-awaiting-tools" | "mark-committing" }>,
  facts: AgentDomainFactsV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  if (record.state !== "prepared" && record.state !== "running") {
    return invalidEdge();
  }
  const turn = targetTurn(record, command.turnId);
  if (!turn || turn.state !== "prepared") {
    return invalidEdge();
  }
  if (record.activeTurnId === turn.id && record.state === "running") {
    return noChange(record);
  }
  const after = bumpRun(record, facts, command, {
    state: "running",
    activeTurnId: turn.id,
    clearControlRequest: record.state === "prepared",
  });
  return after ? applied(record, after) : invalid();
}

function applyMark(
  record: AgentRunRecordV1,
  command: Extract<
    AgentDomainCommandV1,
    { kind: "activate-turn" | "mark-model-dispatched" | "mark-receiving" | "mark-awaiting-tools" | "mark-committing" }
  >,
  facts: AgentDomainFactsV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  if (record.state !== "running") {
    return invalidEdge();
  }
  const turn = targetTurn(record, command.turnId);
  if (!turn || record.activeTurnId !== turn.id) {
    return invalidEdge();
  }
  const nextState: AgentTurnState | undefined = command.kind === "mark-model-dispatched"
    ? (turn.state === "prepared" ? "model-dispatched" : turn.state === "model-dispatched" ? "model-dispatched" : undefined)
    : command.kind === "mark-receiving"
    ? (turn.state === "model-dispatched" ? "receiving" : turn.state === "receiving" ? "receiving" : undefined)
    : command.kind === "mark-awaiting-tools"
    ? (turn.state === "receiving" ? "awaiting-tools" : turn.state === "awaiting-tools" ? "awaiting-tools" : undefined)
    : (turn.state === "receiving" || turn.state === "awaiting-tools" || turn.state === "committing")
    ? "committing"
    : undefined;
  if (nextState === undefined) {
    return invalidEdge();
  }
  if (nextState === turn.state) {
    return noChange(record);
  }
  const nextRevision = nextAgentRevision(turn.revision);
  if (nextRevision === undefined) {
    return invalid();
  }
  const nextTurn = cloneTurnRecord(turn, {
    revision: nextRevision,
    state: nextState,
    updatedAtMs: facts.nowMs,
  });
  const after = bumpRun(record, facts, command, {
    turns: replaceTurn(record.turns, nextTurn),
    activeTurnId: nextTurn.id,
  });
  return after ? applied(record, after) : invalid();
}

function applyEnterWaiting(
  record: AgentRunRecordV1,
  command: Extract<AgentDomainCommandV1, { kind: "enter-waiting-input" }>,
  facts: AgentDomainFactsV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  if (record.state === "waiting-input" && record.waitingInputKey === command.waitingInputKey) {
    return noChange(record);
  }
  if (record.state !== "running") {
    return invalidEdge();
  }
  const turn = activeTurn(record);
  if (!turn || (turn.state !== "receiving" && turn.state !== "awaiting-tools")) {
    return invalidEdge();
  }
  const after = bumpRun(record, facts, command, {
    state: "waiting-input",
    waitingInputKey: command.waitingInputKey,
    activeTurnId: turn.id,
    clearControlRequest: true,
  });
  return after ? applied(record, after) : invalid();
}

function applySettle(
  record: AgentRunRecordV1,
  command: Extract<AgentDomainCommandV1, { kind: "settle-turn" }>,
  facts: AgentDomainFactsV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  const turn = targetTurn(record, command.turnId) ?? latestTurn(record);
  if (!turn) {
    return invalidEdge();
  }
  if (isTerminalTurnState(turn.state)) {
    if (turn.state === command.outcome) {
      return noChange(record);
    }
    return invalidEdge();
  }
  if (record.state !== "running" || record.activeTurnId !== turn.id) {
    return invalidEdge();
  }
  if (command.outcome === "completed" && turn.state !== "committing") {
    return invalidEdge();
  }
  const nextRevision = nextAgentRevision(turn.revision);
  if (nextRevision === undefined) {
    return invalid();
  }
  const nextTurn = cloneTurnRecord(turn, {
    revision: nextRevision,
    state: command.outcome,
    updatedAtMs: facts.nowMs,
    ...(command.outcome === "failed"
      ? { retryEligible: facts.retryable === true }
      : { omitRetryEligible: true }),
  });
  const nextRunState = command.outcome === "completed"
    ? "running"
    : command.outcome === "failed"
    ? "failed"
    : "cancelled";
  const after = bumpRun(record, facts, command, {
    state: nextRunState,
    turns: replaceTurn(record.turns, nextTurn),
    clearActiveTurnId: true,
    clearControlRequest: true,
    clearWaitingInputKey: true,
  });
  return after ? applied(record, after) : invalid();
}

function applyMarkUnknown(
  record: AgentRunRecordV1,
  command: Extract<AgentDomainCommandV1, { kind: "mark-unknown" | "commit-control" }>,
  facts: AgentDomainFactsV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  if (record.state === "reconciliation-required") {
    return noChange(record);
  }
  if (record.state !== "running" && record.state !== "waiting-input") {
    return invalidEdge();
  }
  const turn = activeTurn(record) ?? nonTerminalTurns(record.turns)[0];
  if (!turn) {
    return invalidEdge();
  }
  return reconcileRun(record, facts, command);
}

function applyCommitControl(
  record: AgentRunRecordV1,
  command: Extract<AgentDomainCommandV1, { kind: "mark-unknown" | "commit-control" }>,
  facts: AgentDomainFactsV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  if (record.state !== "running" || record.controlRequest === undefined) {
    return invalidEdge();
  }
  if (facts.externalOutcome === "unknown") {
    return reconcileRun(record, facts, command);
  }
  if (!noActiveDispatch(facts.externalOutcome)) {
    return invalidEdge();
  }
  if (record.controlRequest === "pause-requested") {
    return pauseRun(record, facts, command, false);
  }
  return cancelRun(record, facts, command);
}

function applyPublic(
  record: AgentRunRecordV1 | null,
  command: AgentDomainCommandV1,
  facts: AgentDomainFactsV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  if (command.kind === "start") {
    return applyStart(record, command, facts);
  }
  if (record === null) {
    return invalid();
  }
  if (command.kind === "continue") {
    return applyContinue(record, command, facts);
  }
  if (command.kind === "continue-pending") {
    return applyContinuePending(record, command, facts);
  }
  if (command.kind === "steer") {
    return applySteer(record);
  }
  if (command.kind === "stop") {
    return applyStop(record, command, facts);
  }
  if (command.kind === "pause") {
    return applyPause(record, command, facts);
  }
  if (command.kind === "resume") {
    return applyResume(record, command, facts);
  }
  if (command.kind === "retry") {
    return applyRetry(record, command, facts);
  }
  return invalidEdge();
}

function applyLifecycle(
  record: AgentRunRecordV1,
  command: AgentDomainCommandV1,
  facts: AgentDomainFactsV1,
): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  if (command.kind === "activate-turn") {
    return applyActivate(record, command, facts);
  }
  if (
    command.kind === "mark-model-dispatched" ||
    command.kind === "mark-receiving" ||
    command.kind === "mark-awaiting-tools" ||
    command.kind === "mark-committing"
  ) {
    return applyMark(record, command, facts);
  }
  if (command.kind === "enter-waiting-input") {
    return applyEnterWaiting(record, command, facts);
  }
  if (command.kind === "settle-turn") {
    return applySettle(record, command, facts);
  }
  if (command.kind === "mark-unknown") {
    return applyMarkUnknown(record, command, facts);
  }
  if (command.kind === "commit-control") {
    return applyCommitControl(record, command, facts);
  }
  return invalidEdge();
}

export function transitionAgentV1(input: unknown): AgentLoopDomainResultV1<AgentTransitionValueV1> {
  try {
    const outer = readClosedDataObject(input, ["record", "command", "facts"]);
    if (!outer) {
      return invalid();
    }
    const commandResult = decodeAgentDomainCommandV1(snapshotValue(outer, "command"));
    if (commandResult.status !== "ok") {
      return commandResult;
    }
    const facts = decodeAgentDomainFactsV1(snapshotValue(outer, "facts"));
    if (!facts) {
      return invalid();
    }
    const rawRecord = snapshotValue(outer, "record");
    if (rawRecord === null) {
      if (commandResult.value.kind !== "start") {
        return invalid();
      }
      const aligned = checkAlignment(null, facts);
      if (aligned) {
        return aligned;
      }
      return applyStart(null, commandResult.value, facts);
    }
    const record = copyAgentRunRecordV1(rawRecord);
    if (!record) {
      return invalid();
    }
    if (!requirePastPreparedExternal(record, facts)) {
      return invalid();
    }
    const runRef = commandRunRef(commandResult.value);
    if (runRef && (runRef.id !== record.ref.id || runRef.kind !== record.ref.kind)) {
      return invalid();
    }
    if (facts.nowMs < record.updatedAtMs) {
      return invalid();
    }
    if (facts.expectedRevision !== record.revision) {
      return createAgentLoopErrorV1("RUN_REVISION_CONFLICT", { currentRevision: record.revision });
    }
    const idempotent = checkIdempotency(record, commandResult.value, facts);
    if (idempotent) {
      return idempotent;
    }
    const aligned = checkAlignment(record, facts);
    if (aligned) {
      return aligned;
    }
    if (isPublicCommandKind(commandResult.value.kind)) {
      return applyPublic(record, commandResult.value, facts);
    }
    return applyLifecycle(record, commandResult.value, facts);
  } catch {
    return invalid();
  }
}
