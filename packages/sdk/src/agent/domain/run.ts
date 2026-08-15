import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef } from "../../kernel/identity.js";
import { isAgentExecutionMode, type AgentExecutionMode } from "./execution-mode.js";

export type AgentRunState =
  | "prepared"
  | "running"
  | "waiting-input"
  | "paused"
  | "completed"
  | "failed"
  | "cancelled"
  | "reconciliation-required";

export type AgentTurnState =
  | "prepared"
  | "model-dispatched"
  | "receiving"
  | "awaiting-tools"
  | "committing"
  | "completed"
  | "failed"
  | "cancelled"
  | "reconciliation-required";

export type AgentControlRequestV1 = "pause-requested" | "cancellation-requested";

export type AgentExternalOutcomeV1 = "none" | "not-dispatched" | "known-in-flight" | "unknown";

export type AgentAlignedOperationState =
  | "prepared"
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "reconciliation_required";

export type AgentAlignedAttemptState =
  | "prepared"
  | "dispatched"
  | "receiving"
  | "committed"
  | "failed"
  | "cancelled"
  | "unknown";

export type AgentLoopDomainErrorCodeV1 =
  | "AGENT_COMMAND_INVALID"
  | "INVALID_RUN_TRANSITION"
  | "RUN_REVISION_CONFLICT"
  | "RUN_NOT_CONTINUABLE"
  | "TURN_ALREADY_ACTIVE"
  | "CONTINUE_INPUT_INVALID"
  | "OBSERVATION_NOT_COMMITTED"
  | "RESOLUTION_DENIED"
  | "RETRY_NOT_SAFE"
  | "RETRY_RECONCILIATION_REQUIRED"
  | "IDEMPOTENCY_CONFLICT"
  | "RUN_NOT_RUNNING"
  | "TURN_NOT_ACTIVE";

export type AgentLoopDomainResultV1<T> =
  | Readonly<{ readonly status: "ok"; readonly value: T }>
  | Readonly<{
    readonly status: "error";
    readonly code: Exclude<AgentLoopDomainErrorCodeV1, "RUN_REVISION_CONFLICT">;
    readonly reason?: "operation_alignment";
  }>
  | Readonly<{
    readonly status: "error";
    readonly code: "RUN_REVISION_CONFLICT";
    readonly currentRevision: number;
  }>;

export type CommandFingerprintV1 = `sha256:${string}`;

export interface AgentLastCommandV1 {
  readonly idempotencyKey: string;
  readonly commandFingerprint: CommandFingerprintV1;
}

export interface AgentTurnRecordV1 {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly revision: number;
  readonly ordinal: number;
  readonly state: AgentTurnState;
  readonly resolutionCommitted: boolean;
  readonly retryEligible?: boolean;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface AgentRunRecordV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"agent-run">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly resolutionReceiptRef: ExactRef<"agent-resolution-receipt">;
  readonly mode: AgentExecutionMode;
  readonly state: AgentRunState;
  readonly revision: number;
  readonly turns: readonly AgentTurnRecordV1[];
  readonly activeTurnId?: string;
  readonly controlRequest?: AgentControlRequestV1;
  readonly waitingInputKey?: string;
  readonly lastCommand?: AgentLastCommandV1;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface AgentRunProjectionV1 {
  readonly ref: ExactRef<"agent-run">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly resolutionReceiptRef: ExactRef<"agent-resolution-receipt">;
  readonly mode: AgentExecutionMode;
  readonly state: AgentRunState;
  readonly revision: number;
  readonly turnRefs: readonly ExactRef<"agent-turn">[];
  readonly activeTurnRef?: ExactRef<"agent-turn">;
}

export interface AgentTurnProjectionV1 {
  readonly ref: ExactRef<"agent-turn">;
  readonly state: AgentTurnState;
  readonly revision: number;
  readonly ordinal: number;
}

export interface AgentDomainFactsV1 {
  readonly nowMs: number;
  readonly commandFingerprint: CommandFingerprintV1;
  readonly expectedRevision: number;
  readonly resolutionCommitted: boolean;
  readonly externalOutcome: AgentExternalOutcomeV1;
  readonly openRequestMatched?: boolean;
  readonly observationsCommitted?: boolean;
  readonly revalidationPassed?: boolean;
  readonly retryable?: boolean;
  readonly allEffectsKnownTerminal?: boolean;
  readonly budgetReservable?: boolean;
  readonly operationState?: AgentAlignedOperationState;
  readonly attemptState?: AgentAlignedAttemptState;
}

export type ClosedDataSnapshot = Readonly<{
  readonly entries: readonly Readonly<{ readonly key: string; readonly value: unknown }>[];
}>;

export const AGENT_RUN_STATES = Object.freeze([
  "prepared",
  "running",
  "waiting-input",
  "paused",
  "completed",
  "failed",
  "cancelled",
  "reconciliation-required",
] as const);

export const AGENT_TURN_STATES = Object.freeze([
  "prepared",
  "model-dispatched",
  "receiving",
  "awaiting-tools",
  "committing",
  "completed",
  "failed",
  "cancelled",
  "reconciliation-required",
] as const);

export const MAX_AGENT_REVISION = 2_147_483_647;
export const MAX_AGENT_TURNS = 256;

const TEXT_ENCODER = new TextEncoder();
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const FINGERPRINT_PATTERN = /^sha256:[a-f0-9]{64}$/;
const REASON_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const RUN_REQUIRED = Object.freeze([
  "schemaVersion",
  "ref",
  "sessionRef",
  "operationRef",
  "resolutionReceiptRef",
  "mode",
  "state",
  "revision",
  "turns",
  "createdAtMs",
  "updatedAtMs",
] as const);

const RUN_OPTIONAL = Object.freeze([
  "activeTurnId",
  "controlRequest",
  "waitingInputKey",
  "lastCommand",
] as const);

const TURN_REQUIRED = Object.freeze([
  "schemaVersion",
  "id",
  "revision",
  "ordinal",
  "state",
  "resolutionCommitted",
  "createdAtMs",
  "updatedAtMs",
] as const);

const TURN_OPTIONAL = Object.freeze(["retryEligible"] as const);

const CREATE_REQUIRED = Object.freeze([
  "runId",
  "sessionRef",
  "operationRef",
  "resolutionReceiptRef",
  "mode",
  "nowMs",
  "resolutionCommitted",
] as const);

const CREATE_OPTIONAL = Object.freeze(["turnId", "idempotencyKey", "commandFingerprint"] as const);

const FACTS_REQUIRED = Object.freeze([
  "nowMs",
  "commandFingerprint",
  "expectedRevision",
  "resolutionCommitted",
  "externalOutcome",
] as const);

const FACTS_OPTIONAL = Object.freeze([
  "openRequestMatched",
  "observationsCommitted",
  "revalidationPassed",
  "retryable",
  "allEffectsKnownTerminal",
  "budgetReservable",
  "operationState",
  "attemptState",
] as const);

const FORBIDDEN_RECORD_KEYS = Object.freeze([
  "pendingRefs",
  "budgetReceiptRef",
  "terminalResultRef",
  "current",
  "relationRevision",
]);

export function freezeDeep<T>(value: T, seen = new Set<object>()): T {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (seen.has(value)) {
    return value;
  }
  seen.add(value);
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, index);
      if (descriptor && "value" in descriptor) {
        freezeDeep(descriptor.value, seen);
      }
    }
  } else {
    for (const key of Reflect.ownKeys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor && "value" in descriptor) {
        freezeDeep(descriptor.value, seen);
      }
    }
  }
  return Object.freeze(value);
}

export function okResult<T>(value: T): AgentLoopDomainResultV1<T> {
  return freezeDeep({ status: "ok" as const, value });
}

export function createAgentLoopErrorV1<T>(
  code: AgentLoopDomainErrorCodeV1,
  extra?: Readonly<{ readonly currentRevision?: number; readonly reason?: "operation_alignment" }>,
): AgentLoopDomainResultV1<T> {
  if (code === "RUN_REVISION_CONFLICT") {
    const currentRevision = extra?.currentRevision;
    if (!isDomainRevision(currentRevision)) {
      return Object.freeze({ status: "error" as const, code: "AGENT_COMMAND_INVALID" as const });
    }
    return Object.freeze({
      status: "error" as const,
      code: "RUN_REVISION_CONFLICT" as const,
      currentRevision,
    });
  }
  if (extra?.reason === "operation_alignment") {
    return Object.freeze({
      status: "error" as const,
      code: "AGENT_COMMAND_INVALID" as const,
      reason: "operation_alignment" as const,
    });
  }
  return Object.freeze({
    status: "error" as const,
    code: code as Exclude<AgentLoopDomainErrorCodeV1, "RUN_REVISION_CONFLICT">,
  });
}

export function readClosedDataObject(
  input: unknown,
  requiredKeys: readonly string[],
  optionalKeys: readonly string[] = [],
): ClosedDataSnapshot | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length < requiredKeys.length || ownKeys.length > requiredKeys.length + optionalKeys.length) {
      return undefined;
    }
    const entries: Array<Readonly<{ key: string; value: unknown }>> = [];
    const seen = new Set<string>();
    for (const ownKey of ownKeys) {
      if (
        typeof ownKey !== "string" ||
        (!requiredKeys.includes(ownKey) && !optionalKeys.includes(ownKey)) ||
        seen.has(ownKey)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, ownKey);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
        return undefined;
      }
      seen.add(ownKey);
      entries.push(Object.freeze({ key: ownKey, value: descriptor.value }));
    }
    if (requiredKeys.some((key) => !seen.has(key))) {
      return undefined;
    }
    return Object.freeze({ entries: Object.freeze(entries) });
  } catch {
    return undefined;
  }
}

export function snapshotHas(snapshot: ClosedDataSnapshot, key: string): boolean {
  return snapshot.entries.some((entry) => entry.key === key);
}

export function snapshotValue(snapshot: ClosedDataSnapshot, key: string): unknown {
  return snapshot.entries.find((entry) => entry.key === key)?.value;
}

export function isDomainId(value: unknown): value is string {
  return typeof value === "string" &&
    TEXT_ENCODER.encode(value).byteLength >= 1 &&
    TEXT_ENCODER.encode(value).byteLength <= 256 &&
    ID_PATTERN.test(value);
}

export function isDomainRevision(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= MAX_AGENT_REVISION;
}

export function isDomainTime(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER;
}

export function isDomainFingerprint(value: unknown): value is CommandFingerprintV1 {
  return typeof value === "string" && FINGERPRINT_PATTERN.test(value);
}

export function isSafeDomainText(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const length = TEXT_ENCODER.encode(value).byteLength;
  return length >= 1 && length <= 128;
}

export function isReasonCode(value: unknown): value is string {
  return isSafeDomainText(value) && REASON_PATTERN.test(value);
}

export function isAgentRunState(value: unknown): value is AgentRunState {
  return typeof value === "string" && (AGENT_RUN_STATES as readonly string[]).includes(value);
}

export function isAgentTurnState(value: unknown): value is AgentTurnState {
  return typeof value === "string" && (AGENT_TURN_STATES as readonly string[]).includes(value);
}

export function isTerminalTurnState(state: AgentTurnState): boolean {
  return state === "completed" ||
    state === "failed" ||
    state === "cancelled" ||
    state === "reconciliation-required";
}

export function isTerminalRunState(state: AgentRunState): boolean {
  return state === "completed" ||
    state === "failed" ||
    state === "cancelled" ||
    state === "reconciliation-required";
}

export function isControlRequest(value: unknown): value is AgentControlRequestV1 {
  return value === "pause-requested" || value === "cancellation-requested";
}

export function isExternalOutcome(value: unknown): value is AgentExternalOutcomeV1 {
  return value === "none" ||
    value === "not-dispatched" ||
    value === "known-in-flight" ||
    value === "unknown";
}

export function isAlignedOperationState(value: unknown): value is AgentAlignedOperationState {
  return value === "prepared" ||
    value === "running" ||
    value === "completed" ||
    value === "failed" ||
    value === "cancelled" ||
    value === "reconciliation_required";
}

export function isAlignedAttemptState(value: unknown): value is AgentAlignedAttemptState {
  return value === "prepared" ||
    value === "dispatched" ||
    value === "receiving" ||
    value === "committed" ||
    value === "failed" ||
    value === "cancelled" ||
    value === "unknown";
}

export function copyExactRefForAgent<K extends string>(
  input: unknown,
  expectedKind: K,
): ExactRef<K> | undefined {
  try {
    return validateExactRef(input, expectedKind);
  } catch {
    return undefined;
  }
}

export function cloneExactRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

export function nextAgentRevision(current: number): number | undefined {
  if (current >= MAX_AGENT_REVISION) {
    return undefined;
  }
  return current + 1;
}

export function copyExactRefArrayForAgent<K extends string>(
  input: unknown,
  expectedKind: K,
  maxLength = 64,
): readonly ExactRef<K>[] | undefined {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype || input.length > maxLength) {
    return undefined;
  }
  try {
    const ownKeys = Reflect.ownKeys(input);
    const expectedKeys = Array.from({ length: input.length }, (_, index) => String(index));
    expectedKeys.push("length");
    if (ownKeys.length !== expectedKeys.length || ownKeys.some((key) => !expectedKeys.includes(String(key)))) {
      return undefined;
    }
    const refs: ExactRef<K>[] = [];
    const tuples = new Set<string>();
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      const ref = copyExactRefForAgent(descriptor.value, expectedKind);
      if (!ref) {
        return undefined;
      }
      const tuple = `${ref.kind}\u0000${ref.id}\u0000${ref.revision}`;
      if (tuples.has(tuple)) {
        return undefined;
      }
      tuples.add(tuple);
      refs.push(ref);
    }
    return Object.freeze(refs);
  } catch {
    return undefined;
  }
}

function copyLastCommand(input: unknown): AgentLastCommandV1 | undefined {
  const snapshot = readClosedDataObject(input, ["idempotencyKey", "commandFingerprint"]);
  if (!snapshot) {
    return undefined;
  }
  const idempotencyKey = snapshotValue(snapshot, "idempotencyKey");
  const commandFingerprint = snapshotValue(snapshot, "commandFingerprint");
  if (!isDomainId(idempotencyKey) || !isDomainFingerprint(commandFingerprint)) {
    return undefined;
  }
  return Object.freeze({ idempotencyKey, commandFingerprint });
}

export function copyAgentTurnRecordV1(input: unknown): AgentTurnRecordV1 | undefined {
  const snapshot = readClosedDataObject(input, TURN_REQUIRED, TURN_OPTIONAL);
  if (!snapshot) {
    return undefined;
  }
  const schemaVersion = snapshotValue(snapshot, "schemaVersion");
  const id = snapshotValue(snapshot, "id");
  const revision = snapshotValue(snapshot, "revision");
  const ordinal = snapshotValue(snapshot, "ordinal");
  const state = snapshotValue(snapshot, "state");
  const resolutionCommitted = snapshotValue(snapshot, "resolutionCommitted");
  const createdAtMs = snapshotValue(snapshot, "createdAtMs");
  const updatedAtMs = snapshotValue(snapshot, "updatedAtMs");
  if (
    schemaVersion !== 1 ||
    !isDomainId(id) ||
    !isDomainRevision(revision) ||
    typeof ordinal !== "number" ||
    !Number.isInteger(ordinal) ||
    Object.is(ordinal, -0) ||
    ordinal < 1 ||
    ordinal > MAX_AGENT_TURNS ||
    !isAgentTurnState(state) ||
    typeof resolutionCommitted !== "boolean" ||
    !isDomainTime(createdAtMs) ||
    !isDomainTime(updatedAtMs) ||
    updatedAtMs < createdAtMs
  ) {
    return undefined;
  }
  const hasRetry = snapshotHas(snapshot, "retryEligible");
  const retryEligible = snapshotValue(snapshot, "retryEligible");
  if (hasRetry && typeof retryEligible !== "boolean") {
    return undefined;
  }
  if (hasRetry && state !== "failed") {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    id,
    revision,
    ordinal,
    state,
    resolutionCommitted,
    ...(hasRetry ? { retryEligible: retryEligible as boolean } : {}),
    createdAtMs,
    updatedAtMs,
  });
}

function copyTurnArray(input: unknown): readonly AgentTurnRecordV1[] | undefined {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype || input.length > MAX_AGENT_TURNS) {
    return undefined;
  }
  try {
    const ownKeys = Reflect.ownKeys(input);
    const expectedKeys = Array.from({ length: input.length }, (_, index) => String(index));
    expectedKeys.push("length");
    if (ownKeys.length !== expectedKeys.length || ownKeys.some((key) => !expectedKeys.includes(String(key)))) {
      return undefined;
    }
    const turns: AgentTurnRecordV1[] = [];
    const ids = new Set<string>();
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      const turn = copyAgentTurnRecordV1(descriptor.value);
      if (!turn || turn.ordinal !== index + 1 || ids.has(turn.id)) {
        return undefined;
      }
      ids.add(turn.id);
      turns.push(turn);
    }
    return Object.freeze(turns);
  } catch {
    return undefined;
  }
}

export function nonTerminalTurns(turns: readonly AgentTurnRecordV1[]): readonly AgentTurnRecordV1[] {
  return turns.filter((turn) => !isTerminalTurnState(turn.state));
}

export function runAggregateInvariant(record: AgentRunRecordV1): boolean {
  if (record.revision !== record.ref.revision || record.updatedAtMs < record.createdAtMs) {
    return false;
  }
  if (record.turns.length > MAX_AGENT_TURNS) {
    return false;
  }
  const open = nonTerminalTurns(record.turns);
  if (open.length > 1) {
    return false;
  }
  const openTurn = open[0];
  if (record.activeTurnId !== undefined) {
    if (!openTurn || openTurn.id !== record.activeTurnId) {
      return false;
    }
  }
  if (record.state === "waiting-input") {
    if (record.activeTurnId === undefined || record.waitingInputKey === undefined || record.controlRequest !== undefined) {
      return false;
    }
  } else if (record.waitingInputKey !== undefined && record.state !== "paused") {
    return false;
  }
  if (isTerminalRunState(record.state)) {
    if (record.activeTurnId !== undefined || record.controlRequest !== undefined) {
      return false;
    }
  }
  if (record.controlRequest !== undefined && record.state !== "running") {
    return false;
  }
  for (const turn of record.turns) {
    if (turn.createdAtMs < record.createdAtMs || turn.updatedAtMs > record.updatedAtMs) {
      return false;
    }
  }
  return true;
}

export function copyAgentRunRecordV1(input: unknown): AgentRunRecordV1 | undefined {
  try {
    if (typeof input === "object" && input !== null) {
      const keys = Reflect.ownKeys(input);
      for (const key of keys) {
        if (typeof key === "string" && (
          (FORBIDDEN_RECORD_KEYS as readonly string[]).includes(key) ||
          key.startsWith("permission") ||
          key === "current" ||
          key === "relationRevision"
        )) {
          return undefined;
        }
      }
    }
    const snapshot = readClosedDataObject(input, RUN_REQUIRED, RUN_OPTIONAL);
    if (!snapshot) {
      return undefined;
    }
    const schemaVersion = snapshotValue(snapshot, "schemaVersion");
    const ref = copyExactRefForAgent(snapshotValue(snapshot, "ref"), "agent-run");
    const sessionRef = copyExactRefForAgent(snapshotValue(snapshot, "sessionRef"), "session");
    const operationRef = copyExactRefForAgent(snapshotValue(snapshot, "operationRef"), "operation");
    const resolutionReceiptRef = copyExactRefForAgent(
      snapshotValue(snapshot, "resolutionReceiptRef"),
      "agent-resolution-receipt",
    );
    const mode = snapshotValue(snapshot, "mode");
    const state = snapshotValue(snapshot, "state");
    const revision = snapshotValue(snapshot, "revision");
    const turns = copyTurnArray(snapshotValue(snapshot, "turns"));
    const createdAtMs = snapshotValue(snapshot, "createdAtMs");
    const updatedAtMs = snapshotValue(snapshot, "updatedAtMs");
    if (
      schemaVersion !== 1 ||
      !ref ||
      !sessionRef ||
      !operationRef ||
      !resolutionReceiptRef ||
      !isAgentExecutionMode(mode) ||
      !isAgentRunState(state) ||
      !isDomainRevision(revision) ||
      !turns ||
      !isDomainTime(createdAtMs) ||
      !isDomainTime(updatedAtMs)
    ) {
      return undefined;
    }
    const hasActive = snapshotHas(snapshot, "activeTurnId");
    const activeTurnId = snapshotValue(snapshot, "activeTurnId");
    const hasControl = snapshotHas(snapshot, "controlRequest");
    const controlRequest = snapshotValue(snapshot, "controlRequest");
    const hasWaiting = snapshotHas(snapshot, "waitingInputKey");
    const waitingInputKey = snapshotValue(snapshot, "waitingInputKey");
    const hasLast = snapshotHas(snapshot, "lastCommand");
    const lastCommand = hasLast ? copyLastCommand(snapshotValue(snapshot, "lastCommand")) : undefined;
    if (
      (hasActive && !isDomainId(activeTurnId)) ||
      (hasControl && !isControlRequest(controlRequest)) ||
      (hasWaiting && !isDomainId(waitingInputKey)) ||
      (hasLast && !lastCommand)
    ) {
      return undefined;
    }
    const record: AgentRunRecordV1 = Object.freeze({
      schemaVersion: 1 as const,
      ref,
      sessionRef,
      operationRef,
      resolutionReceiptRef,
      mode,
      state,
      revision,
      turns,
      ...(hasActive ? { activeTurnId: activeTurnId as string } : {}),
      ...(hasControl ? { controlRequest: controlRequest as AgentControlRequestV1 } : {}),
      ...(hasWaiting ? { waitingInputKey: waitingInputKey as string } : {}),
      ...(lastCommand ? { lastCommand } : {}),
      createdAtMs,
      updatedAtMs,
    });
    return runAggregateInvariant(record) ? record : undefined;
  } catch {
    return undefined;
  }
}

export function decodeAgentDomainFactsV1(input: unknown): AgentDomainFactsV1 | undefined {
  const snapshot = readClosedDataObject(input, FACTS_REQUIRED, FACTS_OPTIONAL);
  if (!snapshot) {
    return undefined;
  }
  const nowMs = snapshotValue(snapshot, "nowMs");
  const commandFingerprint = snapshotValue(snapshot, "commandFingerprint");
  const expectedRevision = snapshotValue(snapshot, "expectedRevision");
  const resolutionCommitted = snapshotValue(snapshot, "resolutionCommitted");
  const externalOutcome = snapshotValue(snapshot, "externalOutcome");
  if (
    !isDomainTime(nowMs) ||
    !isDomainFingerprint(commandFingerprint) ||
    !isDomainRevision(expectedRevision) ||
    typeof resolutionCommitted !== "boolean" ||
    !isExternalOutcome(externalOutcome)
  ) {
    return undefined;
  }
  const optionalBooleans = [
    "openRequestMatched",
    "observationsCommitted",
    "revalidationPassed",
    "retryable",
    "allEffectsKnownTerminal",
    "budgetReservable",
  ] as const;
  const extras: {
    openRequestMatched?: boolean;
    observationsCommitted?: boolean;
    revalidationPassed?: boolean;
    retryable?: boolean;
    allEffectsKnownTerminal?: boolean;
    budgetReservable?: boolean;
    operationState?: AgentAlignedOperationState;
    attemptState?: AgentAlignedAttemptState;
  } = {};
  for (const key of optionalBooleans) {
    if (snapshotHas(snapshot, key)) {
      const value = snapshotValue(snapshot, key);
      if (typeof value !== "boolean") {
        return undefined;
      }
      extras[key] = value;
    }
  }
  if (snapshotHas(snapshot, "operationState")) {
    const operationState = snapshotValue(snapshot, "operationState");
    if (!isAlignedOperationState(operationState)) {
      return undefined;
    }
    extras.operationState = operationState;
  }
  if (snapshotHas(snapshot, "attemptState")) {
    const attemptState = snapshotValue(snapshot, "attemptState");
    if (!isAlignedAttemptState(attemptState)) {
      return undefined;
    }
    extras.attemptState = attemptState;
  }
  return Object.freeze({
    nowMs,
    commandFingerprint,
    expectedRevision,
    resolutionCommitted,
    externalOutcome,
    ...extras,
  });
}

export function alignedOperationState(state: AgentRunState): AgentAlignedOperationState {
  if (state === "running" || state === "waiting-input" || state === "paused") {
    return "running";
  }
  if (state === "reconciliation-required") {
    return "reconciliation_required";
  }
  return state;
}

export function alignedAttemptState(state: AgentTurnState): AgentAlignedAttemptState {
  if (state === "model-dispatched") {
    return "dispatched";
  }
  if (state === "receiving" || state === "awaiting-tools" || state === "committing") {
    return "receiving";
  }
  if (state === "completed") {
    return "committed";
  }
  if (state === "reconciliation-required") {
    return "unknown";
  }
  return state;
}

export function cloneTurnRecord(
  turn: AgentTurnRecordV1,
  patch: Readonly<{
    readonly revision?: number;
    readonly state?: AgentTurnState;
    readonly retryEligible?: boolean;
    readonly omitRetryEligible?: boolean;
    readonly updatedAtMs?: number;
  }> = {},
): AgentTurnRecordV1 {
  const retryEligible = patch.omitRetryEligible
    ? undefined
    : patch.retryEligible ?? turn.retryEligible;
  return Object.freeze({
    schemaVersion: 1 as const,
    id: turn.id,
    revision: patch.revision ?? turn.revision,
    ordinal: turn.ordinal,
    state: patch.state ?? turn.state,
    resolutionCommitted: turn.resolutionCommitted,
    ...(retryEligible !== undefined ? { retryEligible } : {}),
    createdAtMs: turn.createdAtMs,
    updatedAtMs: patch.updatedAtMs ?? turn.updatedAtMs,
  });
}

export function cloneRunRecord(
  record: AgentRunRecordV1,
  patch: Readonly<{
    readonly revision?: number;
    readonly state?: AgentRunState;
    readonly turns?: readonly AgentTurnRecordV1[];
    readonly activeTurnId?: string;
    readonly clearActiveTurnId?: boolean;
    readonly controlRequest?: AgentControlRequestV1;
    readonly clearControlRequest?: boolean;
    readonly waitingInputKey?: string;
    readonly clearWaitingInputKey?: boolean;
    readonly lastCommand?: AgentLastCommandV1;
    readonly updatedAtMs?: number;
  }>,
): AgentRunRecordV1 | undefined {
  const revision = patch.revision ?? record.revision;
  if (!isDomainRevision(revision)) {
    return undefined;
  }
  const activeTurnId = patch.clearActiveTurnId
    ? undefined
    : patch.activeTurnId ?? record.activeTurnId;
  const controlRequest = patch.clearControlRequest
    ? undefined
    : patch.controlRequest ?? record.controlRequest;
  const waitingInputKey = patch.clearWaitingInputKey
    ? undefined
    : patch.waitingInputKey ?? record.waitingInputKey;
  const lastCommand = patch.lastCommand ?? record.lastCommand;
  const next: AgentRunRecordV1 = Object.freeze({
    schemaVersion: 1 as const,
    ref: Object.freeze({ kind: "agent-run" as const, id: record.ref.id, revision }),
    sessionRef: cloneExactRef(record.sessionRef),
    operationRef: cloneExactRef(record.operationRef),
    resolutionReceiptRef: cloneExactRef(record.resolutionReceiptRef),
    mode: record.mode,
    state: patch.state ?? record.state,
    revision,
    turns: Object.freeze((patch.turns ?? record.turns).map((turn) => cloneTurnRecord(turn))),
    ...(activeTurnId !== undefined ? { activeTurnId } : {}),
    ...(controlRequest !== undefined ? { controlRequest } : {}),
    ...(waitingInputKey !== undefined ? { waitingInputKey } : {}),
    ...(lastCommand !== undefined ? { lastCommand: Object.freeze({ ...lastCommand }) } : {}),
    createdAtMs: record.createdAtMs,
    updatedAtMs: patch.updatedAtMs ?? record.updatedAtMs,
  });
  return runAggregateInvariant(next) ? next : undefined;
}

export function makePreparedTurn(input: Readonly<{
  readonly id: string;
  readonly ordinal: number;
  readonly nowMs: number;
}>): AgentTurnRecordV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    id: input.id,
    revision: 1,
    ordinal: input.ordinal,
    state: "prepared" as const,
    resolutionCommitted: true,
    createdAtMs: input.nowMs,
    updatedAtMs: input.nowMs,
  });
}

export function buildPreparedRun(input: Readonly<{
  readonly runId: string;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly resolutionReceiptRef: ExactRef<"agent-resolution-receipt">;
  readonly mode: AgentExecutionMode;
  readonly nowMs: number;
  readonly turnId: string;
  readonly lastCommand?: AgentLastCommandV1 | undefined;
}>): AgentRunRecordV1 | undefined {
  const ref = copyExactRefForAgent({ kind: "agent-run", id: input.runId, revision: 1 }, "agent-run");
  if (!ref) {
    return undefined;
  }
  const record: AgentRunRecordV1 = Object.freeze({
    schemaVersion: 1 as const,
    ref,
    sessionRef: cloneExactRef(input.sessionRef),
    operationRef: cloneExactRef(input.operationRef),
    resolutionReceiptRef: cloneExactRef(input.resolutionReceiptRef),
    mode: input.mode,
    state: "prepared" as const,
    revision: 1,
    turns: Object.freeze([makePreparedTurn({ id: input.turnId, ordinal: 1, nowMs: input.nowMs })]),
    ...(input.lastCommand ? { lastCommand: Object.freeze({ ...input.lastCommand }) } : {}),
    createdAtMs: input.nowMs,
    updatedAtMs: input.nowMs,
  });
  return runAggregateInvariant(record) ? record : undefined;
}

export function createAgentRunV1(input: unknown): AgentLoopDomainResultV1<AgentRunRecordV1> {
  try {
    const snapshot = readClosedDataObject(input, CREATE_REQUIRED, CREATE_OPTIONAL);
    if (!snapshot) {
      return createAgentLoopErrorV1("AGENT_COMMAND_INVALID");
    }
    const runId = snapshotValue(snapshot, "runId");
    const sessionRef = copyExactRefForAgent(snapshotValue(snapshot, "sessionRef"), "session");
    const operationRef = copyExactRefForAgent(snapshotValue(snapshot, "operationRef"), "operation");
    const resolutionReceiptRef = copyExactRefForAgent(
      snapshotValue(snapshot, "resolutionReceiptRef"),
      "agent-resolution-receipt",
    );
    const mode = snapshotValue(snapshot, "mode");
    const nowMs = snapshotValue(snapshot, "nowMs");
    const resolutionCommitted = snapshotValue(snapshot, "resolutionCommitted");
    const hasTurnId = snapshotHas(snapshot, "turnId");
    const turnId = hasTurnId ? snapshotValue(snapshot, "turnId") : "turn-1";
    const hasKey = snapshotHas(snapshot, "idempotencyKey");
    const idempotencyKey = snapshotValue(snapshot, "idempotencyKey");
    const hasFp = snapshotHas(snapshot, "commandFingerprint");
    const commandFingerprint = snapshotValue(snapshot, "commandFingerprint");
    if (
      !isDomainId(runId) ||
      !sessionRef ||
      !operationRef ||
      !resolutionReceiptRef ||
      !isAgentExecutionMode(mode) ||
      !isDomainTime(nowMs) ||
      typeof resolutionCommitted !== "boolean" ||
      !isDomainId(turnId) ||
      (hasKey && !isDomainId(idempotencyKey)) ||
      (hasFp && !isDomainFingerprint(commandFingerprint)) ||
      hasKey !== hasFp
    ) {
      return createAgentLoopErrorV1("AGENT_COMMAND_INVALID");
    }
    if (!resolutionCommitted) {
      return createAgentLoopErrorV1("RESOLUTION_DENIED");
    }
    const lastCommand = hasKey && hasFp
      ? Object.freeze({
        idempotencyKey: idempotencyKey as string,
        commandFingerprint: commandFingerprint as CommandFingerprintV1,
      })
      : undefined;
    const record = buildPreparedRun({
      runId,
      sessionRef,
      operationRef,
      resolutionReceiptRef,
      mode,
      nowMs,
      turnId,
      lastCommand,
    });
    if (!record) {
      return createAgentLoopErrorV1("AGENT_COMMAND_INVALID");
    }
    return okResult(record);
  } catch {
    return createAgentLoopErrorV1("AGENT_COMMAND_INVALID");
  }
}

export function decodeAgentRunRecordV1(input: unknown): AgentLoopDomainResultV1<AgentRunRecordV1> {
  try {
    const record = copyAgentRunRecordV1(input);
    return record ? okResult(record) : createAgentLoopErrorV1("AGENT_COMMAND_INVALID");
  } catch {
    return createAgentLoopErrorV1("AGENT_COMMAND_INVALID");
  }
}

export function projectAgentRunV1(input: unknown): AgentLoopDomainResultV1<AgentRunProjectionV1> {
  try {
    const record = copyAgentRunRecordV1(input);
    if (!record) {
      return createAgentLoopErrorV1("AGENT_COMMAND_INVALID");
    }
    const turnRefs = Object.freeze(record.turns.map((turn) => Object.freeze({
      kind: "agent-turn" as const,
      id: turn.id,
      revision: turn.revision,
    })));
    const activeTurn = record.activeTurnId
      ? record.turns.find((turn) => turn.id === record.activeTurnId)
      : undefined;
    const projection: AgentRunProjectionV1 = Object.freeze({
      ref: cloneExactRef(record.ref),
      sessionRef: cloneExactRef(record.sessionRef),
      operationRef: cloneExactRef(record.operationRef),
      resolutionReceiptRef: cloneExactRef(record.resolutionReceiptRef),
      mode: record.mode,
      state: record.state,
      revision: record.revision,
      turnRefs,
      ...(activeTurn
        ? {
          activeTurnRef: Object.freeze({
            kind: "agent-turn" as const,
            id: activeTurn.id,
            revision: activeTurn.revision,
          }),
        }
        : {}),
    });
    return okResult(projection);
  } catch {
    return createAgentLoopErrorV1("AGENT_COMMAND_INVALID");
  }
}
