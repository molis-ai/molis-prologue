import type { AtomicStorePort, StoredEnvelope } from "../../../kernel/store.js";
import type { ClockPort } from "../../../kernel/clock.js";
import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import { validateClockReading } from "../../../kernel/clock.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type OwnerScope } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import {
  AGENT_RUN_STORE_CODEC,
  copyAgentRunStoreValueV1,
  type AgentRunStoreEnvelopeV1,
} from "./start-agent.js";
import { decodeAgentDomainCommandV1 } from "../domain/control-command.js";
import { transitionAgentV1 } from "../domain/lifecycle.js";
import {
  decodeAgentRunRecordV1,
  freezeDeep,
  isDomainId,
  isDomainRevision,
  type AgentLoopDomainErrorCodeV1,
  type AgentRunRecordV1,
  type AgentRunState,
  type CommandFingerprintV1,
} from "../domain/run.js";

export const AGENT_CONTROL_ERROR_CODES = Object.freeze([
  "AGENT_INPUT_INVALID",
  "AGENT_COMMAND_INVALID",
  "INVALID_RUN_TRANSITION",
  "RESOLUTION_DENIED",
  "IDEMPOTENCY_CONFLICT",
  "RUN_REVISION_CONFLICT",
  "RETRY_NOT_SAFE",
  "RETRY_RECONCILIATION_REQUIRED",
] as const);

export type AgentControlErrorCode = (typeof AGENT_CONTROL_ERROR_CODES)[number];
export type AgentControlErrorCategory = "validation" | "policy" | "conflict";
export type AgentControlReasonCode =
  | "unknown_key"
  | "missing_field"
  | "invalid_shape"
  | "retry_not_in_scope"
  | "retry_not_safe"
  | "retry_reconciliation_required"
  | "invalid_run_transition"
  | "resolution_denied"
  | "idempotency_conflict"
  | "revision_conflict";

export type AgentControlSafeContext = Readonly<{
  field: string;
  reasonCode: AgentControlReasonCode;
  currentRevision?: number;
}>;

export type AgentControlError = Readonly<{
  name: "AgentControlError";
  code: AgentControlErrorCode;
  category: AgentControlErrorCategory;
  retryable: false;
  recovery: "none";
  safeContext: AgentControlSafeContext;
}>;

export type AgentControlReceiptV1 = Readonly<{
  previousState: AgentRunState;
  state: AgentRunState;
  runRevision: number;
}>;

export type AgentControlResultV1 =
  | Readonly<{ status: "applied"; receipt: AgentControlReceiptV1 }>
  | Readonly<{ status: "rejected"; error: AgentControlError }>;

const UTF8 = new TextEncoder();
const COMMAND_PREFIX = "prologue-agent-control-v1\0";
const RUN_KIND = "agent-run";
const FIELD_PATTERN = /^\/input(?:\/[A-Za-z0-9._:-]+)*$/;
const REASON_PATTERN = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;
const FINGERPRINT_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

const ENVELOPE_ALLOWLIST = Object.freeze(["store", "clock", "owner", "command", "facts"]);
const ENVELOPE_REQUIRED = Object.freeze(["store", "clock", "owner", "command"]);
const OWNER_ALLOWLIST = Object.freeze(["appId", "ownerSubjectId"]);
const COMMAND_ALLOWLIST = Object.freeze(["kind", "runRef", "idempotencyKey", "reasonCode"]);
const COMMAND_REQUIRED = Object.freeze(["kind", "runRef", "idempotencyKey"]);
const RETRY_COMMAND_ALLOWLIST = Object.freeze([
  "kind",
  "runRef",
  "idempotencyKey",
  "failedTurnRef",
  "turnId",
  "reasonCode",
]);
const RETRY_COMMAND_REQUIRED = Object.freeze([
  "kind",
  "runRef",
  "idempotencyKey",
  "failedTurnRef",
  "turnId",
]);
const RETRY_FACTS_KEYS = Object.freeze([
  "retryable",
  "allEffectsKnownTerminal",
  "budgetReservable",
]);
const CONTROL_KINDS = Object.freeze(["stop", "pause", "resume", "retry"]);

const CATEGORY_BY_CODE: Readonly<Record<AgentControlErrorCode, AgentControlErrorCategory>> = Object.freeze({
  AGENT_INPUT_INVALID: "validation",
  AGENT_COMMAND_INVALID: "validation",
  INVALID_RUN_TRANSITION: "validation",
  RESOLUTION_DENIED: "policy",
  IDEMPOTENCY_CONFLICT: "conflict",
  RUN_REVISION_CONFLICT: "conflict",
  RETRY_NOT_SAFE: "policy",
  RETRY_RECONCILIATION_REQUIRED: "policy",
});

const REASON_BY_CODE: Readonly<Record<AgentControlErrorCode, AgentControlReasonCode>> = Object.freeze({
  AGENT_INPUT_INVALID: "invalid_shape",
  AGENT_COMMAND_INVALID: "invalid_shape",
  INVALID_RUN_TRANSITION: "invalid_run_transition",
  RESOLUTION_DENIED: "resolution_denied",
  IDEMPOTENCY_CONFLICT: "idempotency_conflict",
  RUN_REVISION_CONFLICT: "revision_conflict",
  RETRY_NOT_SAFE: "retry_not_safe",
  RETRY_RECONCILIATION_REQUIRED: "retry_reconciliation_required",
});

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

type ControlKind = "stop" | "pause" | "resume" | "retry";

type RetrySafetyFacts = Readonly<{
  retryable: boolean;
  allEffectsKnownTerminal: boolean;
  budgetReservable: boolean;
}>;

type DecodedCommand = Readonly<{
  kind: ControlKind;
  runRef: ExactRef<"agent-run">;
  idempotencyKey: string;
  reasonCode?: string;
  failedTurnRef?: ExactRef<"agent-turn">;
  turnId?: string;
}>;

type DecodedEnvelope = Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
  command: DecodedCommand;
  retryFacts?: RetrySafetyFacts;
}>;

class DecodeFailure {
  readonly error: AgentControlError;
  constructor(error: AgentControlError) {
    this.error = error;
  }
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function minUtf16(keys: readonly string[]): string | undefined {
  let best: string | undefined;
  for (const key of keys) {
    if (best === undefined || key < best) best = key;
  }
  return best;
}

function extraKey(keys: readonly string[], allow: ReadonlySet<string>): string | undefined {
  const unknown: string[] = [];
  for (const key of keys) {
    if (!allow.has(key)) unknown.push(key);
  }
  return minUtf16(unknown);
}

function firstMissing(values: ReadonlyMap<string, unknown>, required: readonly string[]): string | undefined {
  for (const key of required) {
    if (!values.has(key)) return key;
  }
  return undefined;
}

function childPointer(parent: string, token: string): string {
  return `${parent}/${token.replace(/~/g, "~0").replace(/\//g, "~1")}`;
}

function isControlCode(value: unknown): value is AgentControlErrorCode {
  return typeof value === "string" && (AGENT_CONTROL_ERROR_CODES as readonly string[]).includes(value);
}

function isControlReason(value: unknown): value is AgentControlReasonCode {
  return typeof value === "string" &&
    UTF8.encode(value).byteLength >= 1 &&
    UTF8.encode(value).byteLength <= 128 &&
    REASON_PATTERN.test(value);
}

function isControlField(value: unknown): value is string {
  return typeof value === "string" && FIELD_PATTERN.test(value);
}

export function createAgentControlError(input: unknown): AgentControlError {
  let code: AgentControlErrorCode = "AGENT_INPUT_INVALID";
  let reasonCode: AgentControlReasonCode = "invalid_shape";
  let field = "/input";
  let currentRevision: number | undefined;
  try {
    if (typeof input === "object" && input !== null && Object.getPrototypeOf(input) === Object.prototype) {
      const ownKeys = Reflect.ownKeys(input);
      const values = new Map<string, unknown>();
      let closed = true;
      for (const ownKey of ownKeys) {
        if (
          ownKey !== "code" &&
          ownKey !== "reasonCode" &&
          ownKey !== "field" &&
          ownKey !== "currentRevision"
        ) {
          closed = false;
          break;
        }
        const descriptor = Object.getOwnPropertyDescriptor(input, ownKey);
        if (!descriptor || !isDataDescriptor(descriptor) || descriptor.enumerable !== true) {
          closed = false;
          break;
        }
        values.set(ownKey, descriptor.value);
      }
      if (closed && values.has("code")) {
        const nextCode = values.get("code");
        const nextReason = values.get("reasonCode");
        const nextField = values.get("field");
        const nextRevision = values.get("currentRevision");
        if (isControlCode(nextCode)) code = nextCode;
        if (isControlReason(nextReason)) reasonCode = nextReason;
        if (isControlField(nextField)) field = nextField;
        if (code === "RUN_REVISION_CONFLICT" && isDomainRevision(nextRevision)) {
          currentRevision = nextRevision;
        }
      }
    }
  } catch {
    code = "AGENT_INPUT_INVALID";
    reasonCode = "invalid_shape";
    field = "/input";
    currentRevision = undefined;
  }
  const safeContext: {
    field: string;
    reasonCode: AgentControlReasonCode;
    currentRevision?: number;
  } = { field, reasonCode };
  if (code === "RUN_REVISION_CONFLICT" && currentRevision !== undefined) {
    safeContext.currentRevision = currentRevision;
  }
  return freezeDeep({
    name: "AgentControlError" as const,
    code,
    category: CATEGORY_BY_CODE[code],
    retryable: false as const,
    recovery: "none" as const,
    safeContext: Object.freeze(safeContext),
  });
}

function fail(
  code: AgentControlErrorCode,
  reasonCode: AgentControlReasonCode,
  field: string,
  currentRevision?: number,
): never {
  throw new DecodeFailure(createAgentControlError({
    code,
    reasonCode,
    field,
    ...(code === "RUN_REVISION_CONFLICT" && currentRevision !== undefined ? { currentRevision } : {}),
  }));
}

function failShape(field: string): never {
  fail("AGENT_INPUT_INVALID", "invalid_shape", field);
}

function readClosedObject(value: unknown): ClosedObject | undefined {
  try {
    if (typeof value !== "object" || value === null) return undefined;
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const ownKeys = Reflect.ownKeys(value);
    const keys: string[] = [];
    const values = new Map<string, unknown>();
    for (const key of ownKeys) {
      if (typeof key !== "string") return undefined;
      const descriptor = Reflect.getOwnPropertyDescriptor(value, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      keys.push(key);
      values.set(key, descriptor.value);
    }
    return Object.freeze({ keys: Object.freeze(keys), values });
  } catch {
    return undefined;
  }
}

function requireObject(value: unknown, field: string): ClosedObject {
  const object = readClosedObject(value);
  if (!object) failShape(field);
  return object;
}

function requireMethod(value: unknown, name: string, field: string): (...args: unknown[]) => unknown {
  if (typeof value !== "object" || value === null) failShape(field);
  try {
    const method = Reflect.get(value, name);
    if (typeof method !== "function") failShape(childPointer(field, name));
    return (method as (...args: unknown[]) => unknown).bind(value);
  } catch (error) {
    if (error instanceof DecodeFailure) throw error;
    failShape(field);
  }
}

function ownData(input: unknown, key: string): unknown {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return undefined;
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return descriptor && "value" in descriptor ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

function readErrorCode(error: unknown): string | null {
  const own = ownData(error, "code");
  if (typeof own === "string") return own;
  if (typeof error !== "object" || error === null) return null;
  try {
    const code = Reflect.get(error, "code");
    return typeof code === "string" ? code : null;
  } catch {
    return null;
  }
}

function isControlError(value: unknown): value is AgentControlError {
  return ownData(value, "name") === "AgentControlError" && isControlCode(ownData(value, "code"));
}

function cloneRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function copyExactRef<K extends string>(value: unknown, kind: K, field: string): ExactRef<K> {
  const object = requireObject(value, field);
  const extra = extraKey(object.keys, new Set(["kind", "id", "revision"]));
  if (extra !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer(field, extra));
  }
  const missing = firstMissing(object.values, ["kind", "id", "revision"]);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(field, missing));
  }
  const nextKind = object.values.get("kind");
  const id = object.values.get("id");
  const revision = object.values.get("revision");
  if (nextKind !== kind || !isDomainId(id) || !isDomainRevision(revision)) {
    failShape(field);
  }
  return Object.freeze({ kind, id, revision });
}

function encodeFacts(value: object): Uint8Array {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value,
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") {
    fail("AGENT_INPUT_INVALID", "invalid_shape", "/input");
  }
  return encoded.bytes;
}

function prefixedDigest(prefix: string, bytes: Uint8Array): CommandFingerprintV1 {
  const prefixBytes = UTF8.encode(prefix);
  const combined = new Uint8Array(prefixBytes.byteLength + bytes.byteLength);
  combined.set(prefixBytes, 0);
  combined.set(bytes, prefixBytes.byteLength);
  return sha256Digest(combined);
}

function decodeOwner(value: unknown): OwnerScope {
  const object = requireObject(value, "/input/owner");
  const extra = extraKey(object.keys, new Set(OWNER_ALLOWLIST));
  if (extra !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input/owner", extra));
  }
  const missing = firstMissing(object.values, OWNER_ALLOWLIST);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input/owner", missing));
  }
  const appId = object.values.get("appId");
  const ownerSubjectId = object.values.get("ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") {
    failShape("/input/owner");
  }
  const owner = Object.freeze({ appId, ownerSubjectId });
  try {
    deriveOwnerNamespaceDigest(owner);
  } catch {
    failShape("/input/owner");
  }
  return owner;
}

function decodeStore(value: unknown): AtomicStorePort {
  requireMethod(value, "get", "/input/store");
  requireMethod(value, "commit", "/input/store");
  return value as AtomicStorePort;
}

function decodeClock(value: unknown): ClockPort {
  requireMethod(value, "now", "/input/clock");
  return value as ClockPort;
}

function isControlKind(value: unknown): value is ControlKind {
  return typeof value === "string" && (CONTROL_KINDS as readonly string[]).includes(value);
}

function decodeRetryFacts(value: unknown): RetrySafetyFacts {
  const object = requireObject(value, "/input/facts");
  const extra = extraKey(object.keys, new Set(RETRY_FACTS_KEYS));
  if (extra !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input/facts", extra));
  }
  const missing = firstMissing(object.values, RETRY_FACTS_KEYS);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input/facts", missing));
  }
  const retryable = object.values.get("retryable");
  const allEffectsKnownTerminal = object.values.get("allEffectsKnownTerminal");
  const budgetReservable = object.values.get("budgetReservable");
  if (
    typeof retryable !== "boolean" ||
    typeof allEffectsKnownTerminal !== "boolean" ||
    typeof budgetReservable !== "boolean"
  ) {
    failShape("/input/facts");
  }
  return Object.freeze({ retryable, allEffectsKnownTerminal, budgetReservable });
}

function decodeCommand(value: unknown): DecodedCommand {
  const object = requireObject(value, "/input/command");
  const kind = object.values.get("kind");
  const retry = kind === "retry";
  const extra = extraKey(object.keys, new Set(retry ? RETRY_COMMAND_ALLOWLIST : COMMAND_ALLOWLIST));
  if (extra !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input/command", extra));
  }
  const missing = firstMissing(object.values, retry ? RETRY_COMMAND_REQUIRED : COMMAND_REQUIRED);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input/command", missing));
  }
  if (!isControlKind(kind)) {
    failShape("/input/command/kind");
  }
  const runRef = copyExactRef(object.values.get("runRef"), "agent-run", "/input/command/runRef");
  const idempotencyKey = object.values.get("idempotencyKey");
  if (!isDomainId(idempotencyKey)) {
    failShape("/input/command/idempotencyKey");
  }
  const decoded = decodeAgentDomainCommandV1(value);
  if (decoded.status !== "ok" || decoded.value.kind !== kind) {
    failShape("/input/command");
  }
  const command: {
    kind: ControlKind;
    runRef: ExactRef<"agent-run">;
    idempotencyKey: string;
    reasonCode?: string;
    failedTurnRef?: ExactRef<"agent-turn">;
    turnId?: string;
  } = { kind, runRef, idempotencyKey };
  if (object.values.has("reasonCode") && "reasonCode" in decoded.value) {
    command.reasonCode = decoded.value.reasonCode;
  }
  if (retry && decoded.value.kind === "retry") {
    command.failedTurnRef = cloneRef(decoded.value.failedTurnRef);
    command.turnId = decoded.value.turnId;
  }
  return Object.freeze(command);
}

function decodeEnvelope(value: unknown): DecodedEnvelope {
  const object = requireObject(value, "/input");
  const unknown = extraKey(object.keys, new Set(ENVELOPE_ALLOWLIST));
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input", unknown));
  }
  const missing = firstMissing(object.values, ENVELOPE_REQUIRED);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input", missing));
  }
  const commandObject = requireObject(object.values.get("command"), "/input/command");
  const kind = commandObject.values.get("kind");
  if (kind === "retry" && !object.values.has("facts")) {
    fail("AGENT_INPUT_INVALID", "retry_not_in_scope", "/input/command/kind");
  }
  if (kind !== "retry" && object.values.has("facts")) {
    fail("AGENT_INPUT_INVALID", "unknown_key", "/input/facts");
  }
  const command = decodeCommand(object.values.get("command"));
  const envelope: {
    owner: OwnerScope;
    store: AtomicStorePort;
    clock: ClockPort;
    command: DecodedCommand;
    retryFacts?: RetrySafetyFacts;
  } = {
    owner: decodeOwner(object.values.get("owner")),
    store: decodeStore(object.values.get("store")),
    clock: decodeClock(object.values.get("clock")),
    command,
  };
  if (command.kind === "retry") {
    envelope.retryFacts = decodeRetryFacts(object.values.get("facts"));
  }
  return Object.freeze(envelope);
}

type FingerprintFacts = Readonly<{
  schemaVersion: 1;
  op: "control";
  kind: ControlKind;
  runId: string;
  idempotencyKey: string;
  reasonCode?: string;
  failedTurnId?: string;
  failedTurnRevision?: number;
  turnId?: string;
}>;

function decodeFingerprintFacts(input: unknown): FingerprintFacts {
  const object = requireObject(input, "/input");
  const extra = extraKey(object.keys, new Set([
    "schemaVersion",
    "op",
    "kind",
    "runId",
    "idempotencyKey",
    "reasonCode",
    "failedTurnId",
    "failedTurnRevision",
    "turnId",
  ]));
  if (extra !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input", extra));
  }
  const missing = firstMissing(object.values, ["schemaVersion", "op", "kind", "runId", "idempotencyKey"]);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input", missing));
  }
  if (object.values.get("schemaVersion") !== 1 || object.values.get("op") !== "control") {
    failShape("/input");
  }
  const kind = object.values.get("kind");
  const runId = object.values.get("runId");
  const idempotencyKey = object.values.get("idempotencyKey");
  if (!isControlKind(kind) || !isDomainId(runId) || !isDomainId(idempotencyKey)) {
    failShape("/input");
  }
  const facts: {
    schemaVersion: 1;
    op: "control";
    kind: ControlKind;
    runId: string;
    idempotencyKey: string;
    reasonCode?: string;
    failedTurnId?: string;
    failedTurnRevision?: number;
    turnId?: string;
  } = { schemaVersion: 1, op: "control", kind, runId, idempotencyKey };
  if (object.values.has("reasonCode")) {
    const reasonCode = object.values.get("reasonCode");
    if (typeof reasonCode !== "string") failShape("/input/reasonCode");
    facts.reasonCode = reasonCode;
  }
  if (kind === "retry") {
    const failedTurnId = object.values.get("failedTurnId");
    const failedTurnRevision = object.values.get("failedTurnRevision");
    const turnId = object.values.get("turnId");
    if (!isDomainId(failedTurnId) || !isDomainRevision(failedTurnRevision) || !isDomainId(turnId)) {
      failShape("/input");
    }
    facts.failedTurnId = failedTurnId;
    facts.failedTurnRevision = failedTurnRevision;
    facts.turnId = turnId;
  }
  return Object.freeze(facts);
}

function fingerprintBytes(facts: FingerprintFacts): Uint8Array {
  const value: Record<string, unknown> = {
    schemaVersion: facts.schemaVersion,
    op: facts.op,
    kind: facts.kind,
    runId: facts.runId,
    idempotencyKey: facts.idempotencyKey,
  };
  if (facts.reasonCode !== undefined) value.reasonCode = facts.reasonCode;
  if (facts.failedTurnId !== undefined) value.failedTurnId = facts.failedTurnId;
  if (facts.failedTurnRevision !== undefined) value.failedTurnRevision = facts.failedTurnRevision;
  if (facts.turnId !== undefined) value.turnId = facts.turnId;
  return encodeFacts(value);
}

export function computeAgentControlCommandFingerprint(input: unknown): CommandFingerprintV1 {
  return prefixedDigest(COMMAND_PREFIX, fingerprintBytes(decodeFingerprintFacts(input)));
}

function commandFingerprintFrom(command: DecodedCommand): CommandFingerprintV1 {
  const facts: {
    schemaVersion: 1;
    op: "control";
    kind: ControlKind;
    runId: string;
    idempotencyKey: string;
    reasonCode?: string;
    failedTurnId?: string;
    failedTurnRevision?: number;
    turnId?: string;
  } = {
    schemaVersion: 1,
    op: "control",
    kind: command.kind,
    runId: command.runRef.id,
    idempotencyKey: command.idempotencyKey,
  };
  if (command.reasonCode !== undefined) facts.reasonCode = command.reasonCode;
  if (command.kind === "retry" && command.failedTurnRef && command.turnId) {
    facts.failedTurnId = command.failedTurnRef.id;
    facts.failedTurnRevision = command.failedTurnRef.revision;
    facts.turnId = command.turnId;
  }
  return prefixedDigest(COMMAND_PREFIX, fingerprintBytes(Object.freeze(facts)));
}

function domainCommand(command: DecodedCommand): unknown {
  const value: {
    kind: ControlKind;
    runRef: ExactRef<"agent-run">;
    idempotencyKey: string;
    reasonCode?: string;
    failedTurnRef?: ExactRef<"agent-turn">;
    turnId?: string;
  } = {
    kind: command.kind,
    runRef: cloneRef(command.runRef),
    idempotencyKey: command.idempotencyKey,
  };
  if (command.reasonCode !== undefined) value.reasonCode = command.reasonCode;
  if (command.kind === "retry" && command.failedTurnRef && command.turnId) {
    value.failedTurnRef = cloneRef(command.failedTurnRef);
    value.turnId = command.turnId;
  }
  return Object.freeze(value);
}

function domainFacts(
  record: AgentRunRecordV1,
  command: DecodedCommand,
  fingerprint: CommandFingerprintV1,
  nowMs: number,
  retryFacts: RetrySafetyFacts | undefined,
): object {
  const facts: {
    nowMs: number;
    commandFingerprint: CommandFingerprintV1;
    expectedRevision: number;
    resolutionCommitted: true;
    externalOutcome: "none";
    revalidationPassed?: true;
    retryable?: boolean;
    allEffectsKnownTerminal?: boolean;
    budgetReservable?: boolean;
  } = {
    nowMs,
    commandFingerprint: fingerprint,
    expectedRevision: record.revision,
    resolutionCommitted: true,
    externalOutcome: "none",
  };
  if (command.kind === "resume") facts.revalidationPassed = true;
  if (command.kind === "retry" && retryFacts) {
    facts.retryable = retryFacts.retryable;
    facts.allEffectsKnownTerminal = retryFacts.allEffectsKnownTerminal;
    facts.budgetReservable = retryFacts.budgetReservable;
  }
  return Object.freeze(facts);
}

function receiptFrom(
  previousState: AgentRunState,
  state: AgentRunState,
  runRevision: number,
): AgentControlReceiptV1 {
  return freezeDeep({ previousState, state, runRevision });
}

function replayIfLastCommand(
  record: AgentRunRecordV1,
  key: string,
  fingerprint: CommandFingerprintV1,
): AgentControlReceiptV1 | undefined {
  const last = record.lastCommand;
  if (!last || last.idempotencyKey !== key) return undefined;
  if (last.commandFingerprint === fingerprint) {
    return receiptFrom(record.state, record.state, record.revision);
  }
  fail("IDEMPOTENCY_CONFLICT", "idempotency_conflict", "/input/command");
}

async function loadRow(
  store: AtomicStorePort,
  owner: OwnerScope,
  runId: string,
): Promise<StoredEnvelope<AgentRunStoreEnvelopeV1> | null> {
  try {
    return await store.get({
      owner,
      kind: RUN_KIND,
      id: runId,
      codec: AGENT_RUN_STORE_CODEC,
    });
  } catch {
    return null;
  }
}

async function commitAfter(
  envelope: DecodedEnvelope,
  row: StoredEnvelope<AgentRunStoreEnvelopeV1>,
  after: AgentRunRecordV1,
  key: string,
  fingerprint: CommandFingerprintV1,
): Promise<void> {
  const value = copyAgentRunStoreValueV1(row, after);
  const commitInput = Object.freeze({
    owner: envelope.owner,
    kind: RUN_KIND,
    id: envelope.command.runRef.id,
    expectedRevision: row.ref.revision,
    value,
    codec: AGENT_RUN_STORE_CODEC,
  });
  try {
    await envelope.store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey: key,
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") {
      const winner = await loadRow(envelope.store, envelope.owner, envelope.command.runRef.id);
      if (winner !== null) {
        const decoded = decodeAgentRunRecordV1(winner.value.run);
        if (decoded.status === "ok") {
          const replayed = replayIfLastCommand(decoded.value, key, fingerprint);
          if (replayed) return;
        }
      }
      fail("RUN_REVISION_CONFLICT", "revision_conflict", "/input/command", row.value.run.revision);
    }
    throw error;
  }
}

function mapDomainCode(code: AgentLoopDomainErrorCodeV1, currentRevision?: number): never {
  if (isControlCode(code)) {
    fail(
      code,
      REASON_BY_CODE[code],
      code === "RETRY_NOT_SAFE" ? "/input/facts" : "/input/command",
      code === "RUN_REVISION_CONFLICT" ? currentRevision : undefined,
    );
  }
  fail("AGENT_INPUT_INVALID", "invalid_shape", "/input/command");
}

async function controlInner(raw: unknown): Promise<AgentControlResultV1> {
  const envelope = decodeEnvelope(raw);
  const fingerprint = commandFingerprintFrom(envelope.command);
  const key = envelope.command.idempotencyKey;
  const row = await loadRow(envelope.store, envelope.owner, envelope.command.runRef.id);
  if (row === null) {
    fail("AGENT_INPUT_INVALID", "missing_field", "/input/command/runRef");
  }
  const decoded = decodeAgentRunRecordV1(row.value.run);
  if (decoded.status !== "ok" || decoded.value.ref.id !== envelope.command.runRef.id) {
    fail("AGENT_INPUT_INVALID", "invalid_shape", "/input/command/runRef");
  }
  const record = decoded.value;
  const replayed = replayIfLastCommand(record, key, fingerprint);
  if (replayed) {
    return freezeDeep({ status: "applied" as const, receipt: replayed });
  }
  const clock = validateClockReading(envelope.clock.now());
  const decodedCommand = decodeAgentDomainCommandV1(domainCommand(envelope.command));
  if (decodedCommand.status !== "ok") {
    fail("AGENT_INPUT_INVALID", "invalid_shape", "/input/command");
  }
  const transition = transitionAgentV1(Object.freeze({
    record,
    command: decodedCommand.value,
    facts: domainFacts(
      record,
      envelope.command,
      fingerprint,
      clock.wallTimeMs,
      envelope.retryFacts,
    ),
  }));
  if (transition.status !== "ok") {
    mapDomainCode(
      transition.code,
      transition.code === "RUN_REVISION_CONFLICT" ? transition.currentRevision : undefined,
    );
  }
  if (transition.value.status === "no_change") {
    return freezeDeep({
      status: "applied" as const,
      receipt: receiptFrom(record.state, record.state, record.revision),
    });
  }
  if (transition.value.status !== "applied") {
    fail("AGENT_INPUT_INVALID", "invalid_shape", "/input/command");
  }
  await commitAfter(envelope, row, transition.value.after, key, fingerprint);
  return freezeDeep({
    status: "applied" as const,
    receipt: receiptFrom(record.state, transition.value.after.state, transition.value.after.revision),
  });
}

function rejected(error: AgentControlError): AgentControlResultV1 {
  return freezeDeep({ status: "rejected" as const, error });
}

export async function controlAgentRunV1(input: unknown): Promise<AgentControlResultV1> {
  try {
    return await controlInner(input);
  } catch (caught) {
    if (caught instanceof DecodeFailure) return rejected(caught.error);
    if (isControlError(caught)) return rejected(caught);
    throw caught;
  }
}
