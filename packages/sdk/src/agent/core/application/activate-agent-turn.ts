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
import { readAttachedBindingV1 } from "../domain/permission-current.js";
import {
  decodeAgentRunRecordV1,
  freezeDeep,
  isDomainId,
  isDomainRevision,
  type AgentLoopDomainErrorCodeV1,
  type AgentRunRecordV1,
  type CommandFingerprintV1,
} from "../domain/run.js";

export const AGENT_ACTIVATE_TURN_ERROR_CODES = Object.freeze([
  "AGENT_INPUT_INVALID",
  "INVALID_RUN_TRANSITION",
  "PERMISSION_CURRENT_NOT_FOUND",
  "RESOLUTION_DENIED",
  "IDEMPOTENCY_CONFLICT",
  "RUN_REVISION_CONFLICT",
] as const);

export type AgentActivateTurnErrorCode = (typeof AGENT_ACTIVATE_TURN_ERROR_CODES)[number];
export type AgentActivateTurnErrorCategory = "validation" | "policy" | "conflict";
export type AgentActivateTurnReasonCode =
  | "unknown_key"
  | "missing_field"
  | "invalid_shape"
  | "invalid_run_transition"
  | "not_found"
  | "resolution_denied"
  | "idempotency_conflict"
  | "revision_conflict";

export type AgentActivateTurnSafeContext = Readonly<{
  field: string;
  reasonCode: AgentActivateTurnReasonCode;
  currentRevision?: number;
}>;

export type AgentActivateTurnError = Readonly<{
  name: "AgentActivateTurnError";
  code: AgentActivateTurnErrorCode;
  category: AgentActivateTurnErrorCategory;
  retryable: false;
  recovery: "none";
  safeContext: AgentActivateTurnSafeContext;
}>;

export type AgentActivateTurnHandleV1 = Readonly<{
  runRef: ExactRef<"agent-run">;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  state: "running";
  revision: number;
  activeTurnRef: ExactRef<"agent-turn">;
}>;

export type AgentActivateTurnResultV1 =
  | Readonly<{ status: "activated"; handle: AgentActivateTurnHandleV1 }>
  | Readonly<{ status: "rejected"; error: AgentActivateTurnError }>;

const UTF8 = new TextEncoder();
const COMMAND_PREFIX = "prologue-agent-activate-turn-v1\0";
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

const ENVELOPE_ALLOWLIST = Object.freeze(["store", "clock", "owner", "command"]);
const ENVELOPE_REQUIRED = ENVELOPE_ALLOWLIST;
const OWNER_ALLOWLIST = Object.freeze(["appId", "ownerSubjectId"]);
const COMMAND_ALLOWLIST = Object.freeze(["runRef", "idempotencyKey", "turnId"]);
const COMMAND_REQUIRED = Object.freeze(["runRef", "idempotencyKey"]);
const FORBIDDEN_COMMAND_KEYS = Object.freeze([
  "origin",
  "path",
  "fetch",
  "execute",
  "model",
  "broker",
  "Date",
  "authorization",
  "url",
  "callback",
  "kind",
]);

const CATEGORY_BY_CODE: Readonly<Record<AgentActivateTurnErrorCode, AgentActivateTurnErrorCategory>> = Object.freeze({
  AGENT_INPUT_INVALID: "validation",
  INVALID_RUN_TRANSITION: "validation",
  PERMISSION_CURRENT_NOT_FOUND: "validation",
  RESOLUTION_DENIED: "policy",
  IDEMPOTENCY_CONFLICT: "conflict",
  RUN_REVISION_CONFLICT: "conflict",
});

const REASON_BY_CODE: Readonly<Record<AgentActivateTurnErrorCode, AgentActivateTurnReasonCode>> = Object.freeze({
  AGENT_INPUT_INVALID: "invalid_shape",
  INVALID_RUN_TRANSITION: "invalid_run_transition",
  PERMISSION_CURRENT_NOT_FOUND: "not_found",
  RESOLUTION_DENIED: "resolution_denied",
  IDEMPOTENCY_CONFLICT: "idempotency_conflict",
  RUN_REVISION_CONFLICT: "revision_conflict",
});

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

type DecodedCommand = Readonly<{
  runRef: ExactRef<"agent-run">;
  idempotencyKey: string;
  turnId?: string;
}>;

type DecodedEnvelope = Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
  command: DecodedCommand;
}>;

class DecodeFailure {
  readonly error: AgentActivateTurnError;
  constructor(error: AgentActivateTurnError) {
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

function isActivateCode(value: unknown): value is AgentActivateTurnErrorCode {
  return typeof value === "string" && (AGENT_ACTIVATE_TURN_ERROR_CODES as readonly string[]).includes(value);
}

function isActivateReason(value: unknown): value is AgentActivateTurnReasonCode {
  return typeof value === "string" &&
    UTF8.encode(value).byteLength >= 1 &&
    UTF8.encode(value).byteLength <= 128 &&
    REASON_PATTERN.test(value);
}

function isActivateField(value: unknown): value is string {
  return typeof value === "string" && FIELD_PATTERN.test(value);
}

export function createAgentActivateTurnError(input: unknown): AgentActivateTurnError {
  let code: AgentActivateTurnErrorCode = "AGENT_INPUT_INVALID";
  let reasonCode: AgentActivateTurnReasonCode = "invalid_shape";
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
        if (isActivateCode(nextCode)) code = nextCode;
        if (isActivateReason(nextReason)) reasonCode = nextReason;
        if (isActivateField(nextField)) field = nextField;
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
    reasonCode: AgentActivateTurnReasonCode;
    currentRevision?: number;
  } = { field, reasonCode };
  if (code === "RUN_REVISION_CONFLICT" && currentRevision !== undefined) {
    safeContext.currentRevision = currentRevision;
  }
  return freezeDeep({
    name: "AgentActivateTurnError" as const,
    code,
    category: CATEGORY_BY_CODE[code],
    retryable: false as const,
    recovery: "none" as const,
    safeContext: Object.freeze(safeContext),
  });
}

function fail(
  code: AgentActivateTurnErrorCode,
  reasonCode: AgentActivateTurnReasonCode,
  field: string,
  currentRevision?: number,
): never {
  throw new DecodeFailure(createAgentActivateTurnError({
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

function isActivateError(value: unknown): value is AgentActivateTurnError {
  return ownData(value, "name") === "AgentActivateTurnError" && isActivateCode(ownData(value, "code"));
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

function decodeCommand(value: unknown): DecodedCommand {
  const object = requireObject(value, "/input/command");
  const forbidden = extraKey(object.keys, new Set(FORBIDDEN_COMMAND_KEYS));
  if (forbidden !== undefined && (FORBIDDEN_COMMAND_KEYS as readonly string[]).includes(forbidden)) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input/command", forbidden));
  }
  const extra = extraKey(object.keys, new Set(COMMAND_ALLOWLIST));
  if (extra !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input/command", extra));
  }
  const missing = firstMissing(object.values, COMMAND_REQUIRED);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input/command", missing));
  }
  const runRef = copyExactRef(object.values.get("runRef"), "agent-run", "/input/command/runRef");
  const idempotencyKey = object.values.get("idempotencyKey");
  if (!isDomainId(idempotencyKey)) {
    failShape("/input/command/idempotencyKey");
  }
  const command: {
    runRef: ExactRef<"agent-run">;
    idempotencyKey: string;
    turnId?: string;
  } = { runRef, idempotencyKey };
  if (object.values.has("turnId")) {
    const turnId = object.values.get("turnId");
    if (!isDomainId(turnId)) failShape("/input/command/turnId");
    command.turnId = turnId;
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
  return Object.freeze({
    owner: decodeOwner(object.values.get("owner")),
    store: decodeStore(object.values.get("store")),
    clock: decodeClock(object.values.get("clock")),
    command: decodeCommand(object.values.get("command")),
  });
}

type FingerprintFacts = Readonly<{
  schemaVersion: 1;
  op: "activate-turn";
  runId: string;
  idempotencyKey: string;
  turnId?: string;
}>;

function decodeFingerprintFacts(input: unknown): FingerprintFacts {
  const object = requireObject(input, "/input");
  const extra = extraKey(object.keys, new Set([
    "schemaVersion",
    "op",
    "runId",
    "idempotencyKey",
    "turnId",
  ]));
  if (extra !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input", extra));
  }
  const missing = firstMissing(object.values, ["schemaVersion", "op", "runId", "idempotencyKey"]);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input", missing));
  }
  if (object.values.get("schemaVersion") !== 1 || object.values.get("op") !== "activate-turn") {
    failShape("/input");
  }
  const runId = object.values.get("runId");
  const idempotencyKey = object.values.get("idempotencyKey");
  if (!isDomainId(runId) || !isDomainId(idempotencyKey)) {
    failShape("/input");
  }
  const facts: {
    schemaVersion: 1;
    op: "activate-turn";
    runId: string;
    idempotencyKey: string;
    turnId?: string;
  } = { schemaVersion: 1, op: "activate-turn", runId, idempotencyKey };
  if (object.values.has("turnId")) {
    const turnId = object.values.get("turnId");
    if (!isDomainId(turnId)) failShape("/input/turnId");
    facts.turnId = turnId;
  }
  return Object.freeze(facts);
}

function fingerprintBytes(facts: FingerprintFacts): Uint8Array {
  const value: Record<string, unknown> = {
    schemaVersion: facts.schemaVersion,
    op: facts.op,
    runId: facts.runId,
    idempotencyKey: facts.idempotencyKey,
  };
  if (facts.turnId !== undefined) value.turnId = facts.turnId;
  return encodeFacts(value);
}

export function computeAgentActivateTurnCommandFingerprint(input: unknown): CommandFingerprintV1 {
  return prefixedDigest(COMMAND_PREFIX, fingerprintBytes(decodeFingerprintFacts(input)));
}

function commandFingerprintFrom(command: DecodedCommand): CommandFingerprintV1 {
  const facts: {
    schemaVersion: 1;
    op: "activate-turn";
    runId: string;
    idempotencyKey: string;
    turnId?: string;
  } = {
    schemaVersion: 1,
    op: "activate-turn",
    runId: command.runRef.id,
    idempotencyKey: command.idempotencyKey,
  };
  if (command.turnId !== undefined) facts.turnId = command.turnId;
  return prefixedDigest(COMMAND_PREFIX, fingerprintBytes(Object.freeze(facts)));
}

function domainCommand(command: DecodedCommand): unknown {
  const value: {
    kind: "activate-turn";
    turnId?: string;
  } = { kind: "activate-turn" };
  if (command.turnId !== undefined) value.turnId = command.turnId;
  return Object.freeze(value);
}

function domainFacts(
  record: AgentRunRecordV1,
  fingerprint: CommandFingerprintV1,
  nowMs: number,
): object {
  return Object.freeze({
    nowMs,
    commandFingerprint: fingerprint,
    expectedRevision: record.revision,
    resolutionCommitted: true,
    externalOutcome: "none",
  });
}

function handleFrom(record: AgentRunRecordV1): AgentActivateTurnHandleV1 {
  const turnId = record.activeTurnId;
  if (turnId === undefined) {
    fail("INVALID_RUN_TRANSITION", "invalid_run_transition", "/input/command");
  }
  const turn = record.turns.find((item) => item.id === turnId);
  if (!turn) {
    fail("INVALID_RUN_TRANSITION", "invalid_run_transition", "/input/command");
  }
  if (record.state !== "running") {
    fail("INVALID_RUN_TRANSITION", "invalid_run_transition", "/input/command");
  }
  return freezeDeep({
    runRef: cloneRef(record.ref),
    sessionRef: cloneRef(record.sessionRef),
    operationRef: cloneRef(record.operationRef),
    state: "running" as const,
    revision: record.revision,
    activeTurnRef: Object.freeze({
      kind: "agent-turn" as const,
      id: turn.id,
      revision: turn.revision,
    }),
  });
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
        if (decoded.status === "ok" && decoded.value.state === "running" && decoded.value.activeTurnId) {
          return;
        }
      }
      fail("RUN_REVISION_CONFLICT", "revision_conflict", "/input/command", row.value.run.revision);
    }
    throw error;
  }
}

function mapDomainCode(code: AgentLoopDomainErrorCodeV1, currentRevision?: number): never {
  if (isActivateCode(code)) {
    fail(
      code,
      REASON_BY_CODE[code],
      "/input/command",
      code === "RUN_REVISION_CONFLICT" ? currentRevision : undefined,
    );
  }
  fail("AGENT_INPUT_INVALID", "invalid_shape", "/input/command");
}

async function activateInner(raw: unknown): Promise<AgentActivateTurnResultV1> {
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
  if (readAttachedBindingV1(row.value) === undefined) {
    fail("PERMISSION_CURRENT_NOT_FOUND", "not_found", "/input");
  }
  const clock = validateClockReading(envelope.clock.now());
  const decodedCommand = decodeAgentDomainCommandV1(domainCommand(envelope.command));
  if (decodedCommand.status !== "ok") {
    fail("AGENT_INPUT_INVALID", "invalid_shape", "/input/command");
  }
  const transition = transitionAgentV1(Object.freeze({
    record,
    command: decodedCommand.value,
    facts: domainFacts(record, fingerprint, clock.wallTimeMs),
  }));
  if (transition.status !== "ok") {
    mapDomainCode(
      transition.code,
      transition.code === "RUN_REVISION_CONFLICT" ? transition.currentRevision : undefined,
    );
  }
  if (transition.value.status === "no_change") {
    return freezeDeep({
      status: "activated" as const,
      handle: handleFrom(transition.value.after),
    });
  }
  if (transition.value.status !== "applied") {
    fail("AGENT_INPUT_INVALID", "invalid_shape", "/input/command");
  }
  await commitAfter(envelope, row, transition.value.after, key);
  return freezeDeep({
    status: "activated" as const,
    handle: handleFrom(transition.value.after),
  });
}

function rejected(error: AgentActivateTurnError): AgentActivateTurnResultV1 {
  return freezeDeep({ status: "rejected" as const, error });
}

export async function activateAgentTurnV1(input: unknown): Promise<AgentActivateTurnResultV1> {
  try {
    return await activateInner(input);
  } catch (caught) {
    if (caught instanceof DecodeFailure) return rejected(caught.error);
    if (isActivateError(caught)) return rejected(caught);
    throw caught;
  }
}
