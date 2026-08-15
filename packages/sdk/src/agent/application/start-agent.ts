import type { AtomicStorePort, CanonicalStoreCodec, ClockPort, StoredEnvelope } from "../../host/contract.js";
import { encodeCanonicalJsonValueV1 } from "../../kernel/canonical-json.js";
import { validateClockReading } from "../../kernel/clock.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type OwnerScope } from "../../kernel/identity.js";
import { sha256Digest, sha256Hex } from "../../kernel/sha256.js";
import { computeAtomicCommitFingerprint } from "../../storage/atomic-store.js";
import type { SessionSnapshot } from "../../session/domain/session.js";
import { isAgentExecutionMode, type AgentExecutionMode } from "../domain/execution-mode.js";
import {
  copyExactRefArrayForAgent,
  copyExactRefForAgent,
  createAgentRunV1,
  decodeAgentRunRecordV1,
  freezeDeep,
  isDomainFingerprint,
  isDomainId,
  projectAgentRunV1,
  type AgentRunRecordV1,
  type CommandFingerprintV1,
} from "../domain/run.js";

export const AGENT_START_ERROR_CODES = Object.freeze([
  "AGENT_INPUT_INVALID",
  "AGENT_START_DENIED",
  "AGENT_START_TIMEOUT",
  "IDEMPOTENCY_CONFLICT",
] as const);

export type AgentStartErrorCode = (typeof AGENT_START_ERROR_CODES)[number];
export type AgentStartErrorCategory = "validation" | "policy" | "timeout" | "conflict";
export type AgentStartReasonCode =
  | "unknown_key"
  | "missing_field"
  | "invalid_shape"
  | "receipt_not_committed"
  | "session_ref_stale"
  | "cancelled"
  | "idempotency_conflict";

export type AgentStartSafeContext = Readonly<{
  field: string;
  reasonCode: AgentStartReasonCode;
}>;

export type AgentStartError = Readonly<{
  name: "AgentStartError";
  code: AgentStartErrorCode;
  category: AgentStartErrorCategory;
  retryable: false;
  recovery: "none";
  safeContext: AgentStartSafeContext;
}>;

export type AgentStartHandleV1 = Readonly<{
  runRef: ExactRef<"agent-run">;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  state: "prepared";
  revision: number;
}>;

export type AgentStartResultV1 =
  | Readonly<{ status: "started"; handle: AgentStartHandleV1 }>
  | Readonly<{ status: "rejected"; error: AgentStartError }>;

export type AgentRunStoreEnvelopeV1 = Readonly<{
  schemaVersion: 1;
  run: AgentRunRecordV1;
}>;

const UTF8 = new TextEncoder();
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });
const RUN_KIND = "agent-run";
const RUN_ID_PREFIX = "prologue-agent-run-id-v1\0";
const OPERATION_ID_PREFIX = "prologue-agent-start-operation-id-v1\0";
const COMMAND_PREFIX = "prologue-agent-start-v1\0";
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

const ENVELOPE_ALLOWLIST = Object.freeze([
  "schemaVersion",
  "receipt",
  "runtime",
  "session",
  "operations",
  "store",
  "clock",
  "idempotencyKey",
  "signal",
]);
const ENVELOPE_REQUIRED = Object.freeze([
  "schemaVersion",
  "receipt",
  "runtime",
  "session",
  "operations",
  "store",
  "clock",
  "idempotencyKey",
]);
const RECEIPT_ALLOWLIST = Object.freeze([
  "ref",
  "sessionRef",
  "state",
  "executor",
  "skillRefs",
  "toolRefs",
  "mcpServerRefs",
  "contextMountRefs",
  "mode",
  "inputFingerprint",
  "receiptFingerprint",
  "schemaVersion",
  "budget",
]);
const RECEIPT_REQUIRED = Object.freeze([
  "ref",
  "sessionRef",
  "state",
  "executor",
  "skillRefs",
  "toolRefs",
  "mcpServerRefs",
  "contextMountRefs",
  "mode",
  "inputFingerprint",
  "receiptFingerprint",
  "schemaVersion",
]);
const FORBIDDEN_RECEIPT_EXACT = Object.freeze(["operationRef", "current", "compositionRef"]);
const CATEGORY_BY_CODE: Readonly<Record<AgentStartErrorCode, AgentStartErrorCategory>> = Object.freeze({
  AGENT_INPUT_INVALID: "validation",
  AGENT_START_DENIED: "policy",
  AGENT_START_TIMEOUT: "timeout",
  IDEMPOTENCY_CONFLICT: "conflict",
});

type PrepareOperationInput = Readonly<{
  kind: "agent_run";
  sessionRef: ExactRef<"session">;
  operationId: string;
  inputFingerprint: CommandFingerprintV1;
  idempotencyKey: string;
}>;

type OperationMutationReceipt = Readonly<{
  committedOperationRef: unknown;
}>;

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

type DecodedReceipt = Readonly<{
  ref: ExactRef<"agent-resolution-receipt">;
  sessionRef: ExactRef<"session">;
  mode: AgentExecutionMode;
  inputFingerprint: CommandFingerprintV1;
  receiptFingerprint: CommandFingerprintV1;
}>;

type DecodedEnvelope = Readonly<{
  receipt: unknown;
  owner: OwnerScope;
  session: { get(ref: ExactRef<"session">): Promise<SessionSnapshot> };
  operations: { prepare(input: PrepareOperationInput): Promise<OperationMutationReceipt> };
  store: AtomicStorePort;
  clock: ClockPort;
  idempotencyKey: string;
  signal?: AbortSignal;
}>;

class DecodeFailure {
  readonly error: AgentStartError;
  constructor(error: AgentStartError) {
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

function isStartCode(value: unknown): value is AgentStartErrorCode {
  return typeof value === "string" && (AGENT_START_ERROR_CODES as readonly string[]).includes(value);
}

function isStartReason(value: unknown): value is AgentStartReasonCode {
  return typeof value === "string" &&
    UTF8.encode(value).byteLength >= 1 &&
    UTF8.encode(value).byteLength <= 128 &&
    REASON_PATTERN.test(value);
}

function isStartField(value: unknown): value is string {
  return typeof value === "string" && FIELD_PATTERN.test(value);
}

export function createAgentStartError(input: unknown): AgentStartError {
  let code: AgentStartErrorCode = "AGENT_INPUT_INVALID";
  let reasonCode: AgentStartReasonCode = "invalid_shape";
  let field = "/input";
  try {
    if (typeof input === "object" && input !== null && Object.getPrototypeOf(input) === Object.prototype) {
      const ownKeys = Reflect.ownKeys(input);
      if (ownKeys.length === 3) {
        const values = new Map<string, unknown>();
        let closed = true;
        for (const ownKey of ownKeys) {
          if (ownKey !== "code" && ownKey !== "reasonCode" && ownKey !== "field") {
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
        if (closed && values.size === 3) {
          const nextCode = values.get("code");
          const nextReason = values.get("reasonCode");
          const nextField = values.get("field");
          if (isStartCode(nextCode)) code = nextCode;
          if (isStartReason(nextReason)) reasonCode = nextReason;
          if (isStartField(nextField)) field = nextField;
        }
      }
    }
  } catch {
    code = "AGENT_INPUT_INVALID";
    reasonCode = "invalid_shape";
    field = "/input";
  }
  return freezeDeep({
    name: "AgentStartError" as const,
    code,
    category: CATEGORY_BY_CODE[code],
    retryable: false as const,
    recovery: "none" as const,
    safeContext: Object.freeze({ field, reasonCode }),
  });
}

function fail(code: AgentStartErrorCode, reasonCode: AgentStartReasonCode, field: string): never {
  throw new DecodeFailure(createAgentStartError({ code, reasonCode, field }));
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

function isAgentStartError(value: unknown): value is AgentStartError {
  return ownData(value, "name") === "AgentStartError" && isStartCode(ownData(value, "code"));
}

function isForbiddenReceiptKey(key: string): boolean {
  return (FORBIDDEN_RECEIPT_EXACT as readonly string[]).includes(key) ||
    key.startsWith("permission") ||
    key.startsWith("candidate");
}

function cloneRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function refsEqual<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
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

function prefixedHex(prefix: string, bytes: Uint8Array): string {
  const prefixBytes = UTF8.encode(prefix);
  const combined = new Uint8Array(prefixBytes.byteLength + bytes.byteLength);
  combined.set(prefixBytes, 0);
  combined.set(bytes, prefixBytes.byteLength);
  return sha256Hex(combined);
}

function prefixedDigest(prefix: string, bytes: Uint8Array): CommandFingerprintV1 {
  const prefixBytes = UTF8.encode(prefix);
  const combined = new Uint8Array(prefixBytes.byteLength + bytes.byteLength);
  combined.set(prefixBytes, 0);
  combined.set(bytes, prefixBytes.byteLength);
  return sha256Digest(combined);
}

function decodeOwner(value: unknown): OwnerScope {
  const object = requireObject(value, "/input/runtime/owner");
  if (object.values.get("appId") === undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", "/input/runtime/owner/appId");
  }
  if (object.values.get("ownerSubjectId") === undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", "/input/runtime/owner/ownerSubjectId");
  }
  const extra = extraKey(object.keys, new Set(["appId", "ownerSubjectId"]));
  if (extra !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input/runtime/owner", extra));
  }
  const appId = object.values.get("appId");
  const ownerSubjectId = object.values.get("ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") {
    failShape("/input/runtime/owner");
  }
  const owner = Object.freeze({ appId, ownerSubjectId });
  try {
    deriveOwnerNamespaceDigest(owner);
  } catch {
    failShape("/input/runtime/owner");
  }
  return owner;
}

function decodeRuntime(value: unknown): OwnerScope {
  const object = requireObject(value, "/input/runtime");
  if (object.values.get("schemaVersion") !== 1) {
    failShape("/input/runtime/schemaVersion");
  }
  if (!object.values.has("owner")) {
    fail("AGENT_INPUT_INVALID", "missing_field", "/input/runtime/owner");
  }
  const extra = extraKey(object.keys, new Set(["schemaVersion", "owner"]));
  if (extra !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input/runtime", extra));
  }
  return decodeOwner(object.values.get("owner"));
}

function decodeSession(value: unknown): DecodedEnvelope["session"] {
  const get = requireMethod(value, "get", "/input/session");
  return Object.freeze({
    get(ref: ExactRef<"session">): Promise<SessionSnapshot> {
      return get(ref) as Promise<SessionSnapshot>;
    },
  });
}

function decodeOperations(value: unknown): DecodedEnvelope["operations"] {
  const prepare = requireMethod(value, "prepare", "/input/operations");
  return Object.freeze({
    prepare(input: PrepareOperationInput): Promise<OperationMutationReceipt> {
      return prepare(input) as Promise<OperationMutationReceipt>;
    },
  });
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

function decodeSignal(value: unknown): AbortSignal {
  try {
    if (value instanceof AbortSignal) return value;
  } catch {
    failShape("/input/signal");
  }
  failShape("/input/signal");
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
  if (object.values.get("schemaVersion") !== 1) {
    failShape("/input/schemaVersion");
  }
  const idempotencyKey = object.values.get("idempotencyKey");
  if (!isDomainId(idempotencyKey)) {
    failShape("/input/idempotencyKey");
  }
  const decoded: {
    receipt: unknown;
    owner: OwnerScope;
    session: DecodedEnvelope["session"];
    operations: DecodedEnvelope["operations"];
    store: AtomicStorePort;
    clock: ClockPort;
    idempotencyKey: string;
    signal?: AbortSignal;
  } = {
    receipt: object.values.get("receipt"),
    owner: decodeRuntime(object.values.get("runtime")),
    session: decodeSession(object.values.get("session")),
    operations: decodeOperations(object.values.get("operations")),
    store: decodeStore(object.values.get("store")),
    clock: decodeClock(object.values.get("clock")),
    idempotencyKey,
  };
  if (object.values.has("signal")) {
    const signal = decodeSignal(object.values.get("signal"));
    if (signal.aborted === true) {
      fail("AGENT_START_TIMEOUT", "cancelled", "/input");
    }
    decoded.signal = signal;
  }
  return Object.freeze(decoded);
}

function copyBudget(input: unknown): boolean {
  const object = readClosedObject(input);
  if (!object) return false;
  const allow = new Set(["maxIterations", "maxInputTokens", "maxOutputTokens", "wallTimeMs", "maxCostMicrounits"]);
  if (extraKey(object.keys, allow) !== undefined) return false;
  for (const key of ["maxIterations", "maxInputTokens", "maxOutputTokens", "wallTimeMs"] as const) {
    if (!object.values.has(key)) return false;
    const value = object.values.get(key);
    if (typeof value !== "number" || !Number.isInteger(value) || Object.is(value, -0)) return false;
  }
  if (object.values.has("maxCostMicrounits")) {
    const value = object.values.get("maxCostMicrounits");
    if (typeof value !== "number" || !Number.isInteger(value) || Object.is(value, -0)) return false;
  }
  return true;
}

function copyExecutor(input: unknown): boolean {
  const object = readClosedObject(input);
  if (!object) return false;
  const kind = object.values.get("kind");
  if (kind === "default") {
    return extraKey(object.keys, new Set(["kind"])) === undefined;
  }
  if (kind === "character") {
    if (extraKey(object.keys, new Set(["kind", "ref"])) !== undefined) return false;
    return copyExactRefForAgent(object.values.get("ref"), "character") !== undefined;
  }
  return false;
}

function decodeReceipt(value: unknown): DecodedReceipt {
  const object = requireObject(value, "/input/receipt");
  for (const key of object.keys) {
    if (isForbiddenReceiptKey(key) || !(RECEIPT_ALLOWLIST as readonly string[]).includes(key)) {
      fail("AGENT_INPUT_INVALID", "unknown_key", "/input/receipt");
    }
  }
  const missing = firstMissing(object.values, RECEIPT_REQUIRED);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", "/input/receipt");
  }
  if (object.values.get("schemaVersion") !== 1) {
    failShape("/input/receipt");
  }
  const ref = copyExactRefForAgent(object.values.get("ref"), "agent-resolution-receipt");
  const sessionRef = copyExactRefForAgent(object.values.get("sessionRef"), "session");
  const mode = object.values.get("mode");
  const inputFingerprint = object.values.get("inputFingerprint");
  const receiptFingerprint = object.values.get("receiptFingerprint");
  const skillRefs = copyExactRefArrayForAgent(object.values.get("skillRefs"), "skill");
  const toolRefs = copyExactRefArrayForAgent(object.values.get("toolRefs"), "tool");
  const mcpServerRefs = copyExactRefArrayForAgent(object.values.get("mcpServerRefs"), "mcp-server");
  const contextMountRefs = copyExactRefArrayForAgent(object.values.get("contextMountRefs"), "context-source");
  if (
    !ref ||
    !sessionRef ||
    !isAgentExecutionMode(mode) ||
    !isDomainFingerprint(inputFingerprint) ||
    !isDomainFingerprint(receiptFingerprint) ||
    !skillRefs ||
    !toolRefs ||
    !mcpServerRefs ||
    !contextMountRefs ||
    !copyExecutor(object.values.get("executor")) ||
    (object.values.has("budget") && !copyBudget(object.values.get("budget")))
  ) {
    failShape("/input/receipt");
  }
  const state = object.values.get("state");
  if (state !== "committed") {
    fail("AGENT_START_DENIED", "receipt_not_committed", "/input/receipt");
  }
  return Object.freeze({
    ref,
    sessionRef,
    mode,
    inputFingerprint,
    receiptFingerprint,
  });
}

type IdentityFactsInput = Readonly<{
  owner: OwnerScope;
  sessionRef: ExactRef<"session">;
  idempotencyKey: string;
}>;

type CommandFactsInput = Readonly<{
  receiptRef: ExactRef<"agent-resolution-receipt">;
  receiptFingerprint: CommandFingerprintV1;
  sessionRef: ExactRef<"session">;
  mode: AgentExecutionMode;
  inputFingerprint: CommandFingerprintV1;
}>;

function decodeIdentityFacts(input: unknown): IdentityFactsInput {
  const object = requireObject(input, "/input");
  const extra = extraKey(object.keys, new Set(["owner", "sessionRef", "idempotencyKey"]));
  if (extra !== undefined) fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input", extra));
  const missing = firstMissing(object.values, ["owner", "sessionRef", "idempotencyKey"]);
  if (missing !== undefined) fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input", missing));
  const owner = decodeOwner(object.values.get("owner"));
  const sessionRef = copyExactRefForAgent(object.values.get("sessionRef"), "session");
  const idempotencyKey = object.values.get("idempotencyKey");
  if (!sessionRef || !isDomainId(idempotencyKey)) failShape("/input");
  return Object.freeze({ owner, sessionRef, idempotencyKey });
}

function decodeCommandFacts(input: unknown): CommandFactsInput {
  const object = requireObject(input, "/input");
  const extra = extraKey(object.keys, new Set([
    "receiptRef",
    "receiptFingerprint",
    "sessionRef",
    "mode",
    "inputFingerprint",
  ]));
  if (extra !== undefined) fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input", extra));
  const missing = firstMissing(object.values, [
    "receiptRef",
    "receiptFingerprint",
    "sessionRef",
    "mode",
    "inputFingerprint",
  ]);
  if (missing !== undefined) fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input", missing));
  const receiptRef = copyExactRefForAgent(object.values.get("receiptRef"), "agent-resolution-receipt");
  const sessionRef = copyExactRefForAgent(object.values.get("sessionRef"), "session");
  const receiptFingerprint = object.values.get("receiptFingerprint");
  const inputFingerprint = object.values.get("inputFingerprint");
  const mode = object.values.get("mode");
  if (
    !receiptRef ||
    !sessionRef ||
    !isDomainFingerprint(receiptFingerprint) ||
    !isDomainFingerprint(inputFingerprint) ||
    !isAgentExecutionMode(mode)
  ) {
    failShape("/input");
  }
  return Object.freeze({
    receiptRef,
    receiptFingerprint,
    sessionRef,
    mode,
    inputFingerprint,
  });
}

function identityBytes(input: IdentityFactsInput): Uint8Array {
  return encodeFacts({
    ownerNamespaceDigest: deriveOwnerNamespaceDigest(input.owner),
    sessionRef: cloneRef(input.sessionRef),
    idempotencyKey: input.idempotencyKey,
  });
}

export function computeAgentStartRunId(input: unknown): string {
  return prefixedHex(RUN_ID_PREFIX, identityBytes(decodeIdentityFacts(input)));
}

export function computeAgentStartOperationId(input: unknown): string {
  return prefixedHex(OPERATION_ID_PREFIX, identityBytes(decodeIdentityFacts(input)));
}

export function computeAgentStartCommandFingerprint(input: unknown): CommandFingerprintV1 {
  const facts = decodeCommandFacts(input);
  return prefixedDigest(COMMAND_PREFIX, encodeFacts({
    schemaVersion: 1,
    receiptRef: cloneRef(facts.receiptRef),
    receiptFingerprint: facts.receiptFingerprint,
    sessionRef: cloneRef(facts.sessionRef),
    mode: facts.mode,
    inputFingerprint: facts.inputFingerprint,
  }));
}

function readStoreEnvelope(value: unknown): AgentRunStoreEnvelopeV1 | undefined {
  const object = readClosedObject(value);
  if (!object) return undefined;
  if (extraKey(object.keys, new Set(["schemaVersion", "run"])) !== undefined) return undefined;
  if (object.values.get("schemaVersion") !== 1) return undefined;
  const decoded = decodeAgentRunRecordV1(object.values.get("run"));
  if (decoded.status !== "ok") return undefined;
  return Object.freeze({ schemaVersion: 1 as const, run: decoded.value });
}

export const AGENT_RUN_STORE_CODEC: CanonicalStoreCodec<AgentRunStoreEnvelopeV1> = Object.freeze({
  codecId: "agent-run-v1",
  codecVersion: 1,
  encode(value: Readonly<AgentRunStoreEnvelopeV1>): Uint8Array {
    const envelope = readStoreEnvelope(value);
    if (!envelope) {
      throw createAgentStartError({
        code: "AGENT_INPUT_INVALID",
        reasonCode: "invalid_shape",
        field: "/input",
      });
    }
    return UTF8.encode(JSON.stringify(envelope));
  },
  decode(bytes: Uint8Array): Readonly<AgentRunStoreEnvelopeV1> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(UTF8_DECODER.decode(bytes));
    } catch {
      throw createAgentStartError({
        code: "AGENT_INPUT_INVALID",
        reasonCode: "invalid_shape",
        field: "/input",
      });
    }
    const envelope = readStoreEnvelope(parsed);
    if (!envelope) {
      throw createAgentStartError({
        code: "AGENT_INPUT_INVALID",
        reasonCode: "invalid_shape",
        field: "/input",
      });
    }
    return envelope;
  },
});

function handleFromRecord(record: AgentRunRecordV1): AgentStartHandleV1 {
  const projected = projectAgentRunV1(record);
  if (projected.status !== "ok") {
    fail("AGENT_INPUT_INVALID", "invalid_shape", "/input");
  }
  if (projected.value.state !== "prepared") {
    fail("AGENT_INPUT_INVALID", "invalid_shape", "/input");
  }
  return freezeDeep({
    runRef: cloneRef(projected.value.ref),
    sessionRef: cloneRef(projected.value.sessionRef),
    operationRef: cloneRef(projected.value.operationRef),
    state: "prepared" as const,
    revision: projected.value.revision,
  });
}

function isReplayMatch(
  run: AgentRunRecordV1,
  input: Readonly<{
    idempotencyKey: string;
    commandFingerprint: CommandFingerprintV1;
    receiptRef: ExactRef<"agent-resolution-receipt">;
    sessionRef: ExactRef<"session">;
  }>,
): boolean {
  const last = run.lastCommand;
  return last !== undefined &&
    last.idempotencyKey === input.idempotencyKey &&
    last.commandFingerprint === input.commandFingerprint &&
    refsEqual(run.resolutionReceiptRef, input.receiptRef) &&
    refsEqual(run.sessionRef, input.sessionRef);
}

async function loadRun(
  store: AtomicStorePort,
  owner: OwnerScope,
  runId: string,
): Promise<AgentRunRecordV1 | null> {
  const row: StoredEnvelope<AgentRunStoreEnvelopeV1> | null = await store.get({
    owner,
    kind: RUN_KIND,
    id: runId,
    codec: AGENT_RUN_STORE_CODEC,
  });
  return row === null ? null : row.value.run;
}

function replayOrConflict(
  run: AgentRunRecordV1,
  input: Readonly<{
    idempotencyKey: string;
    commandFingerprint: CommandFingerprintV1;
    receiptRef: ExactRef<"agent-resolution-receipt">;
    sessionRef: ExactRef<"session">;
  }>,
): AgentStartHandleV1 {
  if (isReplayMatch(run, input)) {
    return handleFromRecord(run);
  }
  fail("IDEMPOTENCY_CONFLICT", "idempotency_conflict", "/input/idempotencyKey");
}

async function requireActiveSession(
  session: DecodedEnvelope["session"],
  sessionRef: ExactRef<"session">,
): Promise<void> {
  try {
    const snapshot = await session.get(sessionRef);
    const state = ownData(snapshot, "state");
    if (state !== "active") {
      fail("AGENT_START_DENIED", "session_ref_stale", "/input/sessionRef");
    }
  } catch (error) {
    if (error instanceof DecodeFailure) throw error;
    const code = readErrorCode(error);
    if (code === "SESSION_NOT_FOUND" || code === "REVISION_CONFLICT" || code === "SESSION_INVALID") {
      fail("AGENT_START_DENIED", "session_ref_stale", "/input/sessionRef");
    }
    throw error;
  }
}

async function prepareOperation(
  operations: DecodedEnvelope["operations"],
  input: PrepareOperationInput,
): Promise<ExactRef<"operation">> {
  try {
    const receipt = await operations.prepare(input);
    const operationRef = copyExactRefForAgent(ownData(receipt, "committedOperationRef"), "operation");
    if (!operationRef) failShape("/input");
    return operationRef;
  } catch (error) {
    if (error instanceof DecodeFailure) throw error;
    const code = readErrorCode(error);
    if (code === "IDEMPOTENCY_CONFLICT") {
      fail("IDEMPOTENCY_CONFLICT", "idempotency_conflict", "/input/idempotencyKey");
    }
    if (code === "OPERATION_INVALID") {
      fail("AGENT_INPUT_INVALID", "invalid_shape", "/input");
    }
    throw error;
  }
}

function createPreparedRun(input: Readonly<{
  runId: string;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  resolutionReceiptRef: ExactRef<"agent-resolution-receipt">;
  mode: AgentExecutionMode;
  nowMs: number;
  idempotencyKey: string;
  commandFingerprint: CommandFingerprintV1;
}>): AgentRunRecordV1 {
  const created = createAgentRunV1(Object.freeze({
    runId: input.runId,
    sessionRef: cloneRef(input.sessionRef),
    operationRef: cloneRef(input.operationRef),
    resolutionReceiptRef: cloneRef(input.resolutionReceiptRef),
    mode: input.mode,
    nowMs: input.nowMs,
    resolutionCommitted: true,
    turnId: "turn-1",
    idempotencyKey: input.idempotencyKey,
    commandFingerprint: input.commandFingerprint,
  }));
  if (created.status === "error") {
    if (created.code === "RESOLUTION_DENIED") {
      fail("AGENT_START_DENIED", "receipt_not_committed", "/input/receipt");
    }
    fail("AGENT_INPUT_INVALID", "invalid_shape", "/input");
  }
  return created.value;
}

async function commitPreparedRun(input: Readonly<{
  store: AtomicStorePort;
  owner: OwnerScope;
  runId: string;
  record: AgentRunRecordV1;
  idempotencyKey: string;
  match: Readonly<{
    idempotencyKey: string;
    commandFingerprint: CommandFingerprintV1;
    receiptRef: ExactRef<"agent-resolution-receipt">;
    sessionRef: ExactRef<"session">;
  }>;
}>): Promise<AgentStartHandleV1> {
  const value = Object.freeze({ schemaVersion: 1 as const, run: input.record });
  const commitInput = Object.freeze({
    owner: input.owner,
    kind: RUN_KIND,
    id: input.runId,
    expectedRevision: 0,
    value,
    codec: AGENT_RUN_STORE_CODEC,
  });
  try {
    await input.store.commit(Object.freeze({
      ...commitInput,
      idempotencyKey: input.idempotencyKey,
      inputFingerprint: computeAtomicCommitFingerprint(commitInput),
    }));
  } catch (error) {
    const code = readErrorCode(error);
    if (code === "REVISION_CONFLICT") {
      const winner = await loadRun(input.store, input.owner, input.runId);
      if (winner !== null) {
        return replayOrConflict(winner, input.match);
      }
    }
    throw error;
  }
  return handleFromRecord(input.record);
}

function started(handle: AgentStartHandleV1): AgentStartResultV1 {
  return freezeDeep({ status: "started" as const, handle });
}

function rejected(error: AgentStartError): AgentStartResultV1 {
  return freezeDeep({ status: "rejected" as const, error });
}

async function startInner(raw: unknown): Promise<AgentStartResultV1> {
  const envelope = decodeEnvelope(raw);
  const receipt = decodeReceipt(envelope.receipt);
  const identity = Object.freeze({
    owner: envelope.owner,
    sessionRef: receipt.sessionRef,
    idempotencyKey: envelope.idempotencyKey,
  });
  const runId = computeAgentStartRunId(identity);
  const operationId = computeAgentStartOperationId(identity);
  const commandFingerprint = computeAgentStartCommandFingerprint(Object.freeze({
    receiptRef: receipt.ref,
    receiptFingerprint: receipt.receiptFingerprint,
    sessionRef: receipt.sessionRef,
    mode: receipt.mode,
    inputFingerprint: receipt.inputFingerprint,
  }));
  const match = Object.freeze({
    idempotencyKey: envelope.idempotencyKey,
    commandFingerprint,
    receiptRef: receipt.ref,
    sessionRef: receipt.sessionRef,
  });
  const existing = await loadRun(envelope.store, envelope.owner, runId);
  if (existing !== null) {
    return started(replayOrConflict(existing, match));
  }
  await requireActiveSession(envelope.session, receipt.sessionRef);
  const operationRef = await prepareOperation(envelope.operations, Object.freeze({
    kind: "agent_run",
    sessionRef: cloneRef(receipt.sessionRef),
    operationId,
    inputFingerprint: commandFingerprint,
    idempotencyKey: envelope.idempotencyKey,
  }));
  const afterPrepare = await loadRun(envelope.store, envelope.owner, runId);
  if (afterPrepare !== null) {
    return started(replayOrConflict(afterPrepare, match));
  }
  const clock = validateClockReading(envelope.clock.now());
  const record = createPreparedRun({
    runId,
    sessionRef: receipt.sessionRef,
    operationRef,
    resolutionReceiptRef: receipt.ref,
    mode: receipt.mode,
    nowMs: clock.wallTimeMs,
    idempotencyKey: envelope.idempotencyKey,
    commandFingerprint,
  });
  return started(await commitPreparedRun({
    store: envelope.store,
    owner: envelope.owner,
    runId,
    record,
    idempotencyKey: envelope.idempotencyKey,
    match,
  }));
}

export async function startAgentRunV1(input: unknown): Promise<AgentStartResultV1> {
  try {
    return await startInner(input);
  } catch (caught) {
    if (caught instanceof DecodeFailure) return rejected(caught.error);
    if (isAgentStartError(caught)) return rejected(caught);
    throw caught;
  }
}
