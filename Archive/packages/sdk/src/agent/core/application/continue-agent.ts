import type { AtomicStorePort, StoredEnvelope } from "../../../kernel/store.js";
import type { ClockPort } from "../../../kernel/clock.js";
import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import { validateClockReading } from "../../../kernel/clock.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type OwnerScope } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { computeAtomicCommitFingerprint } from "../../../kernel/atomic-commit-fingerprint.js";
import { mergeContinueResolutionV1 } from "./resolution-continue.js";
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
  projectAgentRunV1,
  type AgentDomainFactsV1,
  type AgentLoopDomainErrorCodeV1,
  type AgentRunRecordV1,
  type CommandFingerprintV1,
} from "../domain/run.js";

export const AGENT_CONTINUE_RUN_ERROR_CODES = Object.freeze([
  "CONTINUE_INPUT_INVALID",
  "RUN_NOT_CONTINUABLE",
  "TURN_ALREADY_ACTIVE",
  "RESOLUTION_DENIED",
  "OBSERVATION_NOT_COMMITTED",
  "IDEMPOTENCY_CONFLICT",
  "RUN_REVISION_CONFLICT",
  "AGENT_CONTINUE_TIMEOUT",
] as const);

export type AgentContinueRunErrorCode = (typeof AGENT_CONTINUE_RUN_ERROR_CODES)[number];
export type AgentContinueRunErrorCategory = "validation" | "policy" | "timeout" | "conflict";
export type AgentContinueRunReasonCode =
  | "invalid_shape"
  | "unknown_key"
  | "missing_field"
  | "run_not_continuable"
  | "turn_already_active"
  | "continue_input_invalid"
  | "resolution_denied"
  | "observation_not_committed"
  | "idempotency_conflict"
  | "revision_conflict"
  | "cancelled"
  | "retry_not_in_scope"
  | "user_message_forbidden";

export type AgentContinueRunSafeContext = Readonly<{
  field: string;
  reasonCode: AgentContinueRunReasonCode;
  currentRevision?: number;
}>;

export type AgentContinueRunError = Readonly<{
  name: "AgentContinueRunError";
  code: AgentContinueRunErrorCode;
  category: AgentContinueRunErrorCategory;
  retryable: false;
  recovery: "none";
  safeContext: AgentContinueRunSafeContext;
}>;

export type AgentContinueHandleV1 = Readonly<{
  runRef: ExactRef<"agent-run">;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  state: "running";
  revision: number;
  turnRef: ExactRef<"agent-turn">;
  activeTurnRef?: ExactRef<"agent-turn">;
}>;

export type AgentContinueResultV1 =
  | Readonly<{ status: "continued"; handle: AgentContinueHandleV1 }>
  | Readonly<{ status: "rejected"; error: AgentContinueRunError }>;

const UTF8 = new TextEncoder();
const COMMAND_PREFIX = "prologue-agent-continue-v1\0";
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

const ENVELOPE_ALLOWLIST = Object.freeze([
  "schemaVersion",
  "runtime",
  "store",
  "clock",
  "command",
  "ceiling",
  "remainingBudget",
  "facts",
  "signal",
]);
const ENVELOPE_REQUIRED = Object.freeze([
  "schemaVersion",
  "runtime",
  "store",
  "clock",
  "command",
]);
const CONTINUE_COMMAND_ALLOWLIST = Object.freeze([
  "kind",
  "schemaVersion",
  "runRef",
  "sessionRef",
  "expectedRunRevision",
  "turnIdempotencyKey",
  "continuation",
  "overrides",
]);
const CONTINUE_COMMAND_REQUIRED = Object.freeze([
  "kind",
  "schemaVersion",
  "runRef",
  "sessionRef",
  "expectedRunRevision",
  "turnIdempotencyKey",
  "continuation",
]);
const PENDING_COMMAND_ALLOWLIST = Object.freeze([
  "kind",
  "runRef",
  "expectedRevision",
  "idempotencyKey",
  "pendingKind",
  "responseReceiptRef",
  "observationRefs",
]);
const PENDING_COMMAND_REQUIRED = Object.freeze([
  "kind",
  "runRef",
  "expectedRevision",
  "idempotencyKey",
  "pendingKind",
]);
const FACTS_ALLOWLIST = Object.freeze([
  "externalOutcome",
  "openRequestMatched",
  "observationsCommitted",
]);
const USER_MESSAGE_KEYS = Object.freeze(["message", "prompt", "userMessage", "text"]);
const PRODUCT_DTO_KEYS = Object.freeze(["taskCommand", "viewModel", "buttonId"]);
const OVERRIDE_LIST_KEYS = Object.freeze([
  "skillRefs",
  "toolAllowlist",
  "toolDenylist",
  "mcpServerRefs",
  "contextSourceRefs",
]);
const OVERRIDE_ALLOWLIST = Object.freeze([
  "modelResolution",
  "mode",
  "modeTransitionReceiptRef",
  "skillRefs",
  "toolAllowlist",
  "toolDenylist",
  "mcpServerRefs",
  "memory",
  "contextSourceRefs",
  "budgetCeiling",
]);
const BUDGET_ALLOWLIST = Object.freeze([
  "maxIterations",
  "maxInputTokens",
  "maxOutputTokens",
  "maxCostMicrounits",
  "wallTimeMs",
]);
const BUDGET_REQUIRED = Object.freeze([
  "maxIterations",
  "maxInputTokens",
  "maxOutputTokens",
  "wallTimeMs",
]);
const EXTERNAL_OUTCOMES = Object.freeze(["none", "not-dispatched", "known-in-flight", "unknown"]);
const PASSTHROUGH_CODES = Object.freeze([
  "RUN_NOT_CONTINUABLE",
  "TURN_ALREADY_ACTIVE",
  "CONTINUE_INPUT_INVALID",
  "RESOLUTION_DENIED",
  "OBSERVATION_NOT_COMMITTED",
  "IDEMPOTENCY_CONFLICT",
  "RUN_REVISION_CONFLICT",
]);

const CATEGORY_BY_CODE: Readonly<Record<AgentContinueRunErrorCode, AgentContinueRunErrorCategory>> = Object.freeze({
  CONTINUE_INPUT_INVALID: "validation",
  RUN_NOT_CONTINUABLE: "validation",
  TURN_ALREADY_ACTIVE: "conflict",
  RESOLUTION_DENIED: "policy",
  OBSERVATION_NOT_COMMITTED: "validation",
  IDEMPOTENCY_CONFLICT: "conflict",
  RUN_REVISION_CONFLICT: "conflict",
  AGENT_CONTINUE_TIMEOUT: "timeout",
});

const REASON_BY_CODE: Readonly<Record<AgentContinueRunErrorCode, AgentContinueRunReasonCode>> = Object.freeze({
  CONTINUE_INPUT_INVALID: "continue_input_invalid",
  RUN_NOT_CONTINUABLE: "run_not_continuable",
  TURN_ALREADY_ACTIVE: "turn_already_active",
  RESOLUTION_DENIED: "resolution_denied",
  OBSERVATION_NOT_COMMITTED: "observation_not_committed",
  IDEMPOTENCY_CONFLICT: "idempotency_conflict",
  RUN_REVISION_CONFLICT: "revision_conflict",
  AGENT_CONTINUE_TIMEOUT: "cancelled",
});

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

type EnvelopeFacts = Readonly<{
  externalOutcome: "none" | "not-dispatched" | "known-in-flight" | "unknown";
  openRequestMatched?: boolean;
  observationsCommitted?: boolean;
}>;

type DecodedContinueCommand = Readonly<{
  kind: "continue";
  raw: ClosedObject;
  runRef: ExactRef<"agent-run">;
  expectedRunRevision: number;
  turnIdempotencyKey: string;
  continuationKind: "user-input";
  overrides?: unknown;
}>;

type DecodedPendingCommand = Readonly<{
  kind: "continue-pending";
  raw: ClosedObject;
  runRef: ExactRef<"agent-run">;
  expectedRevision: number;
  idempotencyKey: string;
  pendingKind: "resolved-input" | "committed-observations";
  responseReceiptRef?: ExactRef<"response-receipt">;
  observationRefs?: readonly ExactRef<"tool-observation">[];
}>;

type DecodedEnvelope = Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
  command: DecodedContinueCommand | DecodedPendingCommand;
  ceiling?: unknown;
  remainingBudget?: unknown;
  facts: EnvelopeFacts;
  signal?: AbortSignal;
}>;

class DecodeFailure {
  readonly error: AgentContinueRunError;
  constructor(error: AgentContinueRunError) {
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

function isContinueCode(value: unknown): value is AgentContinueRunErrorCode {
  return typeof value === "string" && (AGENT_CONTINUE_RUN_ERROR_CODES as readonly string[]).includes(value);
}

function isContinueReason(value: unknown): value is AgentContinueRunReasonCode {
  return typeof value === "string" &&
    UTF8.encode(value).byteLength >= 1 &&
    UTF8.encode(value).byteLength <= 128 &&
    REASON_PATTERN.test(value);
}

function isContinueField(value: unknown): value is string {
  return typeof value === "string" && FIELD_PATTERN.test(value);
}

export function createAgentContinueRunError(input: unknown): AgentContinueRunError {
  let code: AgentContinueRunErrorCode = "CONTINUE_INPUT_INVALID";
  let reasonCode: AgentContinueRunReasonCode = "invalid_shape";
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
        if (isContinueCode(nextCode)) code = nextCode;
        if (isContinueReason(nextReason)) reasonCode = nextReason;
        if (isContinueField(nextField)) field = nextField;
        if (code === "RUN_REVISION_CONFLICT" && isDomainRevision(nextRevision)) {
          currentRevision = nextRevision;
        }
      }
    }
  } catch {
    code = "CONTINUE_INPUT_INVALID";
    reasonCode = "invalid_shape";
    field = "/input";
    currentRevision = undefined;
  }
  const safeContext: {
    field: string;
    reasonCode: AgentContinueRunReasonCode;
    currentRevision?: number;
  } = { field, reasonCode };
  if (code === "RUN_REVISION_CONFLICT" && currentRevision !== undefined) {
    safeContext.currentRevision = currentRevision;
  }
  return freezeDeep({
    name: "AgentContinueRunError" as const,
    code,
    category: CATEGORY_BY_CODE[code],
    retryable: false as const,
    recovery: "none" as const,
    safeContext: Object.freeze(safeContext),
  });
}

function fail(
  code: AgentContinueRunErrorCode,
  reasonCode: AgentContinueRunReasonCode,
  field: string,
  currentRevision?: number,
): never {
  throw new DecodeFailure(createAgentContinueRunError({
    code,
    reasonCode,
    field,
    ...(code === "RUN_REVISION_CONFLICT" && currentRevision !== undefined ? { currentRevision } : {}),
  }));
}

function failShape(field: string): never {
  fail("CONTINUE_INPUT_INVALID", "invalid_shape", field);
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

function isContinueRunError(value: unknown): value is AgentContinueRunError {
  return ownData(value, "name") === "AgentContinueRunError" && isContinueCode(ownData(value, "code"));
}

function cloneRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function copyExactRef<K extends string>(value: unknown, kind: K, field: string): ExactRef<K> {
  const object = requireObject(value, field);
  const extra = extraKey(object.keys, new Set(["kind", "id", "revision"]));
  if (extra !== undefined) {
    fail("CONTINUE_INPUT_INVALID", "unknown_key", childPointer(field, extra));
  }
  const missing = firstMissing(object.values, ["kind", "id", "revision"]);
  if (missing !== undefined) {
    fail("CONTINUE_INPUT_INVALID", "missing_field", childPointer(field, missing));
  }
  const nextKind = object.values.get("kind");
  const id = object.values.get("id");
  const revision = object.values.get("revision");
  if (nextKind !== kind || !isDomainId(id) || !isDomainRevision(revision)) {
    failShape(field);
  }
  return Object.freeze({ kind, id, revision });
}

function copyExactRefArray<K extends string>(
  value: unknown,
  kind: K,
  field: string,
): readonly ExactRef<K>[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    failShape(field);
  }
  const refs: ExactRef<K>[] = [];
  for (let index = 0; index < value.length; index += 1) {
    refs.push(copyExactRef(value[index], kind, `${field}/${index}`));
  }
  return Object.freeze(refs);
}

function sortRefs<K extends string>(items: readonly ExactRef<K>[]): readonly ExactRef<K>[] {
  const copy = items.map((item) => cloneRef(item));
  copy.sort((left, right) => {
    if (left.kind !== right.kind) return left.kind < right.kind ? -1 : 1;
    if (left.id !== right.id) return left.id < right.id ? -1 : 1;
    return left.revision - right.revision;
  });
  return Object.freeze(copy);
}

function encodeFacts(value: object): Uint8Array {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value,
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") {
    fail("CONTINUE_INPUT_INVALID", "invalid_shape", "/input");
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
  const object = requireObject(value, "/input/runtime/owner");
  if (object.values.get("appId") === undefined) {
    fail("CONTINUE_INPUT_INVALID", "missing_field", "/input/runtime/owner/appId");
  }
  if (object.values.get("ownerSubjectId") === undefined) {
    fail("CONTINUE_INPUT_INVALID", "missing_field", "/input/runtime/owner/ownerSubjectId");
  }
  const extra = extraKey(object.keys, new Set(["appId", "ownerSubjectId"]));
  if (extra !== undefined) {
    fail("CONTINUE_INPUT_INVALID", "unknown_key", childPointer("/input/runtime/owner", extra));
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
    fail("CONTINUE_INPUT_INVALID", "missing_field", "/input/runtime/owner");
  }
  const extra = extraKey(object.keys, new Set(["schemaVersion", "owner"]));
  if (extra !== undefined) {
    fail("CONTINUE_INPUT_INVALID", "unknown_key", childPointer("/input/runtime", extra));
  }
  return decodeOwner(object.values.get("owner"));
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

function hasUserMessageKey(keys: readonly string[]): boolean {
  return keys.some((key) => (USER_MESSAGE_KEYS as readonly string[]).includes(key));
}

function scanForbiddenKeys(keys: readonly string[], parent: string): void {
  for (const key of keys) {
    if (
      (PRODUCT_DTO_KEYS as readonly string[]).includes(key) ||
      key.startsWith("permission") ||
      key === "current"
    ) {
      fail("CONTINUE_INPUT_INVALID", "unknown_key", childPointer(parent, key));
    }
  }
}

function decodeContinuationKind(value: unknown): "user-input" {
  const object = requireObject(value, "/input/command/continuation");
  const kind = object.values.get("kind");
  if (kind === "retry-boundary") {
    fail("CONTINUE_INPUT_INVALID", "retry_not_in_scope", "/input/command/continuation");
  }
  if (kind !== "user-input") {
    fail("CONTINUE_INPUT_INVALID", "invalid_shape", "/input/command/continuation/kind");
  }
  return "user-input";
}

function decodeContinueCommand(object: ClosedObject): DecodedContinueCommand {
  const extra = extraKey(object.keys, new Set(CONTINUE_COMMAND_ALLOWLIST));
  if (extra !== undefined) {
    fail("CONTINUE_INPUT_INVALID", "unknown_key", childPointer("/input/command", extra));
  }
  const missing = firstMissing(object.values, CONTINUE_COMMAND_REQUIRED);
  if (missing !== undefined) {
    fail("CONTINUE_INPUT_INVALID", "missing_field", childPointer("/input/command", missing));
  }
  if (object.values.get("schemaVersion") !== 1) {
    failShape("/input/command/schemaVersion");
  }
  const runRef = copyExactRef(object.values.get("runRef"), "agent-run", "/input/command/runRef");
  const turnIdempotencyKey = object.values.get("turnIdempotencyKey");
  const expectedRunRevision = object.values.get("expectedRunRevision");
  if (!isDomainId(turnIdempotencyKey)) {
    failShape("/input/command/turnIdempotencyKey");
  }
  if (!isDomainRevision(expectedRunRevision)) {
    failShape("/input/command/expectedRunRevision");
  }
  const continuationKind = decodeContinuationKind(object.values.get("continuation"));
  const decoded: {
    kind: "continue";
    raw: ClosedObject;
    runRef: ExactRef<"agent-run">;
    expectedRunRevision: number;
    turnIdempotencyKey: string;
    continuationKind: "user-input";
    overrides?: unknown;
  } = {
    kind: "continue",
    raw: object,
    runRef,
    expectedRunRevision,
    turnIdempotencyKey,
    continuationKind,
  };
  if (object.values.has("overrides")) {
    decoded.overrides = object.values.get("overrides");
  }
  return Object.freeze(decoded);
}

function decodePendingCommand(object: ClosedObject): DecodedPendingCommand {
  if (hasUserMessageKey(object.keys)) {
    fail("CONTINUE_INPUT_INVALID", "user_message_forbidden", "/input/command");
  }
  const extra = extraKey(object.keys, new Set(PENDING_COMMAND_ALLOWLIST));
  if (extra !== undefined) {
    fail("CONTINUE_INPUT_INVALID", "unknown_key", childPointer("/input/command", extra));
  }
  const missing = firstMissing(object.values, PENDING_COMMAND_REQUIRED);
  if (missing !== undefined) {
    fail("CONTINUE_INPUT_INVALID", "missing_field", childPointer("/input/command", missing));
  }
  const runRef = copyExactRef(object.values.get("runRef"), "agent-run", "/input/command/runRef");
  const expectedRevision = object.values.get("expectedRevision");
  const idempotencyKey = object.values.get("idempotencyKey");
  const pendingKind = object.values.get("pendingKind");
  if (!isDomainRevision(expectedRevision)) {
    failShape("/input/command/expectedRevision");
  }
  if (!isDomainId(idempotencyKey)) {
    failShape("/input/command/idempotencyKey");
  }
  if (pendingKind === "resolved-input") {
    if (!object.values.has("responseReceiptRef")) {
      fail("CONTINUE_INPUT_INVALID", "missing_field", "/input/command/responseReceiptRef");
    }
    if (object.values.has("observationRefs")) {
      fail("CONTINUE_INPUT_INVALID", "unknown_key", "/input/command/observationRefs");
    }
    return Object.freeze({
      kind: "continue-pending" as const,
      raw: object,
      runRef,
      expectedRevision,
      idempotencyKey,
      pendingKind: "resolved-input" as const,
      responseReceiptRef: copyExactRef(
        object.values.get("responseReceiptRef"),
        "response-receipt",
        "/input/command/responseReceiptRef",
      ),
    });
  }
  if (pendingKind === "committed-observations") {
    if (!object.values.has("observationRefs")) {
      fail("CONTINUE_INPUT_INVALID", "missing_field", "/input/command/observationRefs");
    }
    if (object.values.has("responseReceiptRef")) {
      fail("CONTINUE_INPUT_INVALID", "unknown_key", "/input/command/responseReceiptRef");
    }
    const observationRefs = copyExactRefArray(
      object.values.get("observationRefs"),
      "tool-observation",
      "/input/command/observationRefs",
    );
    if (observationRefs.length < 1) {
      failShape("/input/command/observationRefs");
    }
    return Object.freeze({
      kind: "continue-pending" as const,
      raw: object,
      runRef,
      expectedRevision,
      idempotencyKey,
      pendingKind: "committed-observations" as const,
      observationRefs,
    });
  }
  failShape("/input/command/pendingKind");
}

function decodeEnvelopeFacts(value: unknown | undefined): EnvelopeFacts {
  if (value === undefined) {
    return Object.freeze({ externalOutcome: "none" as const });
  }
  const object = requireObject(value, "/input/facts");
  const extra = extraKey(object.keys, new Set(FACTS_ALLOWLIST));
  if (extra !== undefined) {
    fail("CONTINUE_INPUT_INVALID", "unknown_key", childPointer("/input/facts", extra));
  }
  const externalOutcome = object.values.has("externalOutcome")
    ? object.values.get("externalOutcome")
    : "none";
  if (typeof externalOutcome !== "string" || !(EXTERNAL_OUTCOMES as readonly string[]).includes(externalOutcome)) {
    failShape("/input/facts/externalOutcome");
  }
  const facts: {
    externalOutcome: EnvelopeFacts["externalOutcome"];
    openRequestMatched?: boolean;
    observationsCommitted?: boolean;
  } = { externalOutcome: externalOutcome as EnvelopeFacts["externalOutcome"] };
  if (object.values.has("openRequestMatched")) {
    const matched = object.values.get("openRequestMatched");
    if (typeof matched !== "boolean") failShape("/input/facts/openRequestMatched");
    facts.openRequestMatched = matched;
  }
  if (object.values.has("observationsCommitted")) {
    const committed = object.values.get("observationsCommitted");
    if (typeof committed !== "boolean") failShape("/input/facts/observationsCommitted");
    facts.observationsCommitted = committed;
  }
  return Object.freeze(facts);
}

function decodeEnvelope(value: unknown): DecodedEnvelope {
  const object = requireObject(value, "/input");
  scanForbiddenKeys(object.keys, "/input");
  if (hasUserMessageKey(object.keys)) {
    fail("CONTINUE_INPUT_INVALID", "user_message_forbidden", "/input");
  }
  const unknown = extraKey(object.keys, new Set(ENVELOPE_ALLOWLIST));
  if (unknown !== undefined) {
    fail("CONTINUE_INPUT_INVALID", "unknown_key", childPointer("/input", unknown));
  }
  const missing = firstMissing(object.values, ENVELOPE_REQUIRED);
  if (missing !== undefined) {
    fail("CONTINUE_INPUT_INVALID", "missing_field", childPointer("/input", missing));
  }
  if (object.values.get("schemaVersion") !== 1) {
    failShape("/input/schemaVersion");
  }
  const commandObject = requireObject(object.values.get("command"), "/input/command");
  scanForbiddenKeys(commandObject.keys, "/input/command");
  const commandKind = commandObject.values.get("kind");
  if (commandKind !== "continue" && commandKind !== "continue-pending") {
    fail("CONTINUE_INPUT_INVALID", "invalid_shape", "/input/command/kind");
  }
  const command = commandKind === "continue"
    ? decodeContinueCommand(commandObject)
    : decodePendingCommand(commandObject);
  if (command.kind === "continue") {
    if (!object.values.has("ceiling")) {
      fail("CONTINUE_INPUT_INVALID", "missing_field", "/input/ceiling");
    }
    if (!object.values.has("remainingBudget")) {
      fail("CONTINUE_INPUT_INVALID", "missing_field", "/input/remainingBudget");
    }
  } else {
    if (object.values.has("ceiling") || object.values.has("remainingBudget")) {
      fail("CONTINUE_INPUT_INVALID", "unknown_key", object.values.has("ceiling") ? "/input/ceiling" : "/input/remainingBudget");
    }
  }
  const decoded: {
    owner: OwnerScope;
    store: AtomicStorePort;
    clock: ClockPort;
    command: DecodedContinueCommand | DecodedPendingCommand;
    ceiling?: unknown;
    remainingBudget?: unknown;
    facts: EnvelopeFacts;
    signal?: AbortSignal;
  } = {
    owner: decodeRuntime(object.values.get("runtime")),
    store: decodeStore(object.values.get("store")),
    clock: decodeClock(object.values.get("clock")),
    command,
    facts: decodeEnvelopeFacts(object.values.has("facts") ? object.values.get("facts") : undefined),
  };
  if (object.values.has("ceiling")) decoded.ceiling = object.values.get("ceiling");
  if (object.values.has("remainingBudget")) decoded.remainingBudget = object.values.get("remainingBudget");
  if (object.values.has("signal")) {
    const signal = decodeSignal(object.values.get("signal"));
    if (signal.aborted === true) {
      fail("AGENT_CONTINUE_TIMEOUT", "cancelled", "/input");
    }
    decoded.signal = signal;
  }
  return Object.freeze(decoded);
}

function copyBudget(value: unknown): Record<string, number> | undefined {
  const object = readClosedObject(value);
  if (!object) return undefined;
  if (extraKey(object.keys, new Set(BUDGET_ALLOWLIST)) !== undefined) return undefined;
  if (firstMissing(object.values, BUDGET_REQUIRED) !== undefined) return undefined;
  const copied: Record<string, number> = {};
  for (const key of BUDGET_ALLOWLIST) {
    if (!object.values.has(key)) continue;
    const next = object.values.get(key);
    if (typeof next !== "number" || !Number.isInteger(next) || Object.is(next, -0)) return undefined;
    copied[key] = next;
  }
  return copied;
}

function copyOverrideLists(value: unknown): Record<string, unknown> | undefined {
  const object = readClosedObject(value);
  if (!object) return undefined;
  if (extraKey(object.keys, new Set(OVERRIDE_ALLOWLIST)) !== undefined) return undefined;
  const copied: Record<string, unknown> = {};
  for (const key of object.keys) {
    const item = object.values.get(key);
    if ((OVERRIDE_LIST_KEYS as readonly string[]).includes(key)) {
      if (!Array.isArray(item)) return undefined;
      const refs: Array<{ kind: string; id: string; revision: number }> = [];
      for (const entry of item) {
        const ref = readClosedObject(entry);
        if (!ref) return undefined;
        const kind = ref.values.get("kind");
        const id = ref.values.get("id");
        const revision = ref.values.get("revision");
        if (typeof kind !== "string" || !isDomainId(id) || !isDomainRevision(revision)) return undefined;
        refs.push({ kind, id, revision });
      }
      copied[key] = sortRefs(refs as readonly ExactRef<string>[]);
      continue;
    }
    copied[key] = item;
  }
  return copied;
}

function ceilingMode(value: unknown): string | undefined {
  const object = readClosedObject(value);
  if (!object) return undefined;
  const mode = object.values.get("mode");
  return typeof mode === "string" ? mode : undefined;
}

type FingerprintFacts = Readonly<{
  schemaVersion: 1;
  op: "continue" | "continue-pending";
  runId: string;
  expectedRunRevision: number;
  continuationKind: "user-input" | "resolved-input" | "committed-observations";
  observationRefs?: readonly ExactRef<"tool-observation">[];
  responseReceiptRef?: ExactRef<"response-receipt">;
  overrides?: Record<string, unknown>;
  ceilingMode?: string;
  remainingBudget?: Record<string, number>;
}>;

function decodeFingerprintFacts(input: unknown): FingerprintFacts {
  const object = requireObject(input, "/input");
  const extra = extraKey(object.keys, new Set([
    "schemaVersion",
    "op",
    "runId",
    "expectedRunRevision",
    "continuationKind",
    "observationRefs",
    "responseReceiptRef",
    "overrides",
    "ceilingMode",
    "remainingBudget",
  ]));
  if (extra !== undefined) {
    fail("CONTINUE_INPUT_INVALID", "unknown_key", childPointer("/input", extra));
  }
  const missing = firstMissing(object.values, [
    "schemaVersion",
    "op",
    "runId",
    "expectedRunRevision",
    "continuationKind",
  ]);
  if (missing !== undefined) {
    fail("CONTINUE_INPUT_INVALID", "missing_field", childPointer("/input", missing));
  }
  if (object.values.get("schemaVersion") !== 1) failShape("/input/schemaVersion");
  const op = object.values.get("op");
  const runId = object.values.get("runId");
  const expectedRunRevision = object.values.get("expectedRunRevision");
  const continuationKind = object.values.get("continuationKind");
  if (
    (op !== "continue" && op !== "continue-pending") ||
    !isDomainId(runId) ||
    !isDomainRevision(expectedRunRevision) ||
    (
      continuationKind !== "user-input" &&
      continuationKind !== "resolved-input" &&
      continuationKind !== "committed-observations"
    )
  ) {
    failShape("/input");
  }
  const facts: {
    schemaVersion: 1;
    op: "continue" | "continue-pending";
    runId: string;
    expectedRunRevision: number;
    continuationKind: "user-input" | "resolved-input" | "committed-observations";
    observationRefs?: readonly ExactRef<"tool-observation">[];
    responseReceiptRef?: ExactRef<"response-receipt">;
    overrides?: Record<string, unknown>;
    ceilingMode?: string;
    remainingBudget?: Record<string, number>;
  } = {
    schemaVersion: 1,
    op,
    runId,
    expectedRunRevision,
    continuationKind,
  };
  if (object.values.has("observationRefs")) {
    facts.observationRefs = sortRefs(copyExactRefArray(
      object.values.get("observationRefs"),
      "tool-observation",
      "/input/observationRefs",
    ));
  }
  if (object.values.has("responseReceiptRef")) {
    facts.responseReceiptRef = copyExactRef(
      object.values.get("responseReceiptRef"),
      "response-receipt",
      "/input/responseReceiptRef",
    );
  }
  if (object.values.has("overrides")) {
    const overrides = copyOverrideLists(object.values.get("overrides"));
    if (!overrides) failShape("/input/overrides");
    facts.overrides = overrides;
  }
  if (object.values.has("ceilingMode")) {
    const mode = object.values.get("ceilingMode");
    if (typeof mode !== "string") failShape("/input/ceilingMode");
    facts.ceilingMode = mode;
  }
  if (object.values.has("remainingBudget")) {
    const budget = copyBudget(object.values.get("remainingBudget"));
    if (!budget) failShape("/input/remainingBudget");
    facts.remainingBudget = budget;
  }
  return Object.freeze(facts);
}

function fingerprintBytes(facts: FingerprintFacts): Uint8Array {
  const value: Record<string, unknown> = {
    schemaVersion: facts.schemaVersion,
    op: facts.op,
    runId: facts.runId,
    expectedRunRevision: facts.expectedRunRevision,
    continuationKind: facts.continuationKind,
  };
  if (facts.observationRefs !== undefined) value.observationRefs = facts.observationRefs;
  if (facts.responseReceiptRef !== undefined) value.responseReceiptRef = cloneRef(facts.responseReceiptRef);
  if (facts.overrides !== undefined) value.overrides = facts.overrides;
  if (facts.ceilingMode !== undefined) value.ceilingMode = facts.ceilingMode;
  if (facts.remainingBudget !== undefined) value.remainingBudget = facts.remainingBudget;
  return encodeFacts(value);
}

export function computeAgentContinueCommandFingerprint(input: unknown): `sha256:${string}` {
  return prefixedDigest(COMMAND_PREFIX, fingerprintBytes(decodeFingerprintFacts(input)));
}

function commandFingerprintFromEnvelope(envelope: DecodedEnvelope): CommandFingerprintV1 {
  const command = envelope.command;
  const facts: {
    schemaVersion: 1;
    op: "continue" | "continue-pending";
    runId: string;
    expectedRunRevision: number;
    continuationKind: "user-input" | "resolved-input" | "committed-observations";
    observationRefs?: readonly ExactRef<"tool-observation">[];
    responseReceiptRef?: ExactRef<"response-receipt">;
    overrides?: Record<string, unknown>;
    ceilingMode?: string;
    remainingBudget?: Record<string, number>;
  } = {
    schemaVersion: 1,
    op: command.kind,
    runId: command.runRef.id,
    expectedRunRevision: command.kind === "continue" ? command.expectedRunRevision : command.expectedRevision,
    continuationKind: command.kind === "continue" ? command.continuationKind : command.pendingKind,
  };
  if (command.kind === "continue-pending" && command.observationRefs !== undefined) {
    facts.observationRefs = sortRefs(command.observationRefs);
  }
  if (command.kind === "continue-pending" && command.responseReceiptRef !== undefined) {
    facts.responseReceiptRef = command.responseReceiptRef;
  }
  if (command.kind === "continue" && command.overrides !== undefined) {
    const overrides = copyOverrideLists(command.overrides);
    if (!overrides) failShape("/input/command/overrides");
    facts.overrides = overrides;
  }
  if (command.kind === "continue") {
    const mode = ceilingMode(envelope.ceiling);
    if (mode !== undefined) facts.ceilingMode = mode;
    const budget = copyBudget(envelope.remainingBudget);
    if (budget) facts.remainingBudget = budget;
  }
  return prefixedDigest(COMMAND_PREFIX, fingerprintBytes(Object.freeze(facts)));
}

function mergeContinue(envelope: DecodedEnvelope): void {
  if (envelope.command.kind !== "continue") {
    fail("CONTINUE_INPUT_INVALID", "invalid_shape", "/input/command/kind");
  }
  const commandValues = envelope.command.raw.values;
  const mergeCommand: Record<string, unknown> = {
    schemaVersion: commandValues.get("schemaVersion"),
    runRef: commandValues.get("runRef"),
    sessionRef: commandValues.get("sessionRef"),
    expectedRunRevision: commandValues.get("expectedRunRevision"),
    turnIdempotencyKey: commandValues.get("turnIdempotencyKey"),
    continuation: commandValues.get("continuation"),
  };
  if (commandValues.has("overrides")) {
    mergeCommand.overrides = commandValues.get("overrides");
  }
  const merged = mergeContinueResolutionV1(Object.freeze({
    schemaVersion: 1,
    command: Object.freeze(mergeCommand),
    ceiling: envelope.ceiling,
    remainingBudget: envelope.remainingBudget,
  }));
  if (merged.status === "merged") return;
  if (merged.error.code === "OVERRIDE_NOT_ALLOWED" || merged.error.code === "MODE_TRANSITION_REQUIRED") {
    fail("RESOLUTION_DENIED", merged.error.safeContext.reasonCode === "mode_transition_required"
      ? "resolution_denied"
      : "resolution_denied", merged.error.safeContext.field);
  }
  const reason = merged.error.safeContext.reasonCode;
  fail(
    "CONTINUE_INPUT_INVALID",
    reason === "unknown_key" || reason === "missing_field" || reason === "invalid_shape"
      ? reason
      : "continue_input_invalid",
    merged.error.safeContext.field,
  );
}

function mapDomainCode(
  code: AgentLoopDomainErrorCodeV1,
  currentRevision?: number,
): never {
  if (code === "RUN_REVISION_CONFLICT") {
    fail("RUN_REVISION_CONFLICT", "revision_conflict", "/input/command", currentRevision);
  }
  if (code === "AGENT_COMMAND_INVALID" || code === "INVALID_RUN_TRANSITION") {
    fail("CONTINUE_INPUT_INVALID", "continue_input_invalid", "/input");
  }
  if ((PASSTHROUGH_CODES as readonly string[]).includes(code)) {
    const mapped = code as AgentContinueRunErrorCode;
    fail(mapped, REASON_BY_CODE[mapped], "/input");
  }
  fail("CONTINUE_INPUT_INVALID", "continue_input_invalid", "/input");
}

function handleFromRecord(
  record: AgentRunRecordV1,
  mode: "continue" | "continue-pending",
): AgentContinueHandleV1 {
  const projected = projectAgentRunV1(record);
  if (projected.status !== "ok") {
    fail("CONTINUE_INPUT_INVALID", "invalid_shape", "/input");
  }
  if (projected.value.state !== "running") {
    fail("CONTINUE_INPUT_INVALID", "invalid_shape", "/input");
  }
  const turnRef = mode === "continue-pending"
    ? projected.value.activeTurnRef ?? projected.value.turnRefs[projected.value.turnRefs.length - 1]
    : projected.value.turnRefs[projected.value.turnRefs.length - 1];
  if (!turnRef) {
    fail("CONTINUE_INPUT_INVALID", "invalid_shape", "/input");
  }
  const handle: {
    runRef: ExactRef<"agent-run">;
    sessionRef: ExactRef<"session">;
    operationRef: ExactRef<"operation">;
    state: "running";
    revision: number;
    turnRef: ExactRef<"agent-turn">;
    activeTurnRef?: ExactRef<"agent-turn">;
  } = {
    runRef: cloneRef(projected.value.ref),
    sessionRef: cloneRef(projected.value.sessionRef),
    operationRef: cloneRef(projected.value.operationRef),
    state: "running",
    revision: projected.value.revision,
    turnRef: cloneRef(turnRef),
  };
  if (mode === "continue-pending") {
    if (!projected.value.activeTurnRef) {
      fail("CONTINUE_INPUT_INVALID", "invalid_shape", "/input");
    }
    handle.activeTurnRef = cloneRef(projected.value.activeTurnRef);
  }
  return freezeDeep(handle);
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

function domainCommand(envelope: DecodedEnvelope, record: AgentRunRecordV1): unknown {
  if (envelope.command.kind === "continue") {
    return Object.freeze({
      kind: "continue" as const,
      runRef: cloneRef(envelope.command.runRef),
      idempotencyKey: envelope.command.turnIdempotencyKey,
      turnId: `turn-${record.turns.length + 1}`,
    });
  }
  if (envelope.command.pendingKind === "resolved-input") {
    return Object.freeze({
      kind: "continue-pending" as const,
      runRef: cloneRef(envelope.command.runRef),
      idempotencyKey: envelope.command.idempotencyKey,
      pendingKind: "resolved-input" as const,
      responseReceiptRef: cloneRef(envelope.command.responseReceiptRef!),
    });
  }
  return Object.freeze({
    kind: "continue-pending" as const,
    runRef: cloneRef(envelope.command.runRef),
    idempotencyKey: envelope.command.idempotencyKey,
    pendingKind: "committed-observations" as const,
    observationRefs: envelope.command.observationRefs,
  });
}

function domainFacts(
  envelope: DecodedEnvelope,
  record: AgentRunRecordV1,
  commandFingerprint: CommandFingerprintV1,
  nowMs: number,
  resolutionCommitted: boolean,
): AgentDomainFactsV1 {
  const facts: {
    nowMs: number;
    commandFingerprint: CommandFingerprintV1;
    expectedRevision: number;
    resolutionCommitted: boolean;
    externalOutcome: EnvelopeFacts["externalOutcome"];
    openRequestMatched?: boolean;
    observationsCommitted?: boolean;
  } = {
    nowMs,
    commandFingerprint,
    expectedRevision: record.revision,
    resolutionCommitted,
    externalOutcome: envelope.facts.externalOutcome,
  };
  if (envelope.facts.openRequestMatched !== undefined) {
    facts.openRequestMatched = envelope.facts.openRequestMatched;
  }
  if (envelope.facts.observationsCommitted !== undefined) {
    facts.observationsCommitted = envelope.facts.observationsCommitted;
  }
  return Object.freeze(facts);
}

function idempotencyKeyOf(command: DecodedContinueCommand | DecodedPendingCommand): string {
  return command.kind === "continue" ? command.turnIdempotencyKey : command.idempotencyKey;
}

function expectedRevisionOf(command: DecodedContinueCommand | DecodedPendingCommand): number {
  return command.kind === "continue" ? command.expectedRunRevision : command.expectedRevision;
}

function replayIfLastCommand(
  record: AgentRunRecordV1,
  key: string,
  fingerprint: CommandFingerprintV1,
  mode: "continue" | "continue-pending",
): AgentContinueHandleV1 | undefined {
  const last = record.lastCommand;
  if (!last || last.idempotencyKey !== key) return undefined;
  if (last.commandFingerprint === fingerprint) {
    return handleFromRecord(record, mode);
  }
  fail("IDEMPOTENCY_CONFLICT", "idempotency_conflict", "/input/command");
}

async function commitAfter(
  envelope: DecodedEnvelope,
  row: StoredEnvelope<AgentRunStoreEnvelopeV1>,
  after: AgentRunRecordV1,
  key: string,
  fingerprint: CommandFingerprintV1,
): Promise<AgentContinueHandleV1> {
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
          const replayed = replayIfLastCommand(decoded.value, key, fingerprint, envelope.command.kind);
          if (replayed) return replayed;
        }
      }
      fail("RUN_REVISION_CONFLICT", "revision_conflict", "/input/command", row.value.run.revision);
    }
    throw error;
  }
  return handleFromRecord(after, envelope.command.kind);
}

async function continueInner(raw: unknown): Promise<AgentContinueResultV1> {
  const envelope = decodeEnvelope(raw);
  const fingerprint = commandFingerprintFromEnvelope(envelope);
  const key = idempotencyKeyOf(envelope.command);
  const row = await loadRow(envelope.store, envelope.owner, envelope.command.runRef.id);
  if (row === null) {
    fail("RUN_NOT_CONTINUABLE", "run_not_continuable", "/input/command/runRef");
  }
  const decoded = decodeAgentRunRecordV1(row.value.run);
  if (decoded.status !== "ok" || decoded.value.ref.id !== envelope.command.runRef.id) {
    fail("RUN_NOT_CONTINUABLE", "run_not_continuable", "/input/command/runRef");
  }
  const record = decoded.value;
  const replayed = replayIfLastCommand(record, key, fingerprint, envelope.command.kind);
  if (replayed) {
    return freezeDeep({ status: "continued" as const, handle: replayed });
  }
  if (expectedRevisionOf(envelope.command) !== record.revision) {
    fail("RUN_REVISION_CONFLICT", "revision_conflict", "/input/command", record.revision);
  }
  if (envelope.command.kind === "continue") {
    mergeContinue(envelope);
  } else if (envelope.command.pendingKind === "resolved-input") {
    if (envelope.facts.openRequestMatched !== true) {
      fail("CONTINUE_INPUT_INVALID", "continue_input_invalid", "/input/facts/openRequestMatched");
    }
  } else if (envelope.facts.observationsCommitted !== true) {
    fail("OBSERVATION_NOT_COMMITTED", "observation_not_committed", "/input/facts/observationsCommitted");
  }
  const clock = validateClockReading(envelope.clock.now());
  const command = domainCommand(envelope, record);
  const decodedCommand = decodeAgentDomainCommandV1(command);
  if (decodedCommand.status !== "ok") {
    fail("CONTINUE_INPUT_INVALID", "invalid_shape", "/input/command");
  }
  const transition = transitionAgentV1(Object.freeze({
    record,
    command: decodedCommand.value,
    facts: domainFacts(
      envelope,
      record,
      fingerprint,
      clock.wallTimeMs,
      true,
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
      status: "continued" as const,
      handle: handleFromRecord(record, envelope.command.kind),
    });
  }
  if (transition.value.status !== "applied") {
    fail("CONTINUE_INPUT_INVALID", "continue_input_invalid", "/input");
  }
  return freezeDeep({
    status: "continued" as const,
    handle: await commitAfter(envelope, row, transition.value.after, key, fingerprint),
  });
}

function rejected(error: AgentContinueRunError): AgentContinueResultV1 {
  return freezeDeep({ status: "rejected" as const, error });
}

export async function continueAgentRunV1(input: unknown): Promise<AgentContinueResultV1> {
  try {
    return await continueInner(input);
  } catch (caught) {
    if (caught instanceof DecodeFailure) return rejected(caught.error);
    if (isContinueRunError(caught)) return rejected(caught);
    throw caught;
  }
}

