import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import type {
  M2OperationMutationFactV1,
  M2OperationProjectionContextV1,
  ModelCallOperationPort,
  ModelCallProviderTransitionPort,
  ModelCallResultResourcePort,
  ModelCallStructuredOutputPort,
  ModelCallUsageCommitRuntimePort,
  ModelCallNetworkPort,
} from "../ports/model-call.js";

export type ModelCallDispatchErrorCode = "MODEL_INPUT_INVALID";

export type ModelCallDispatchError = Readonly<{
  readonly name: "ModelDomainError";
  readonly code: ModelCallDispatchErrorCode;
  readonly retry: "never";
  readonly recovery: "fix_input";
}>;

export type ModelCallOpenV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly status: "known_not_dispatched" | "dispatched" | "unknown";
  readonly dispatchReceiptRef?: ExactRef<"model-network-dispatch">;
}>;

export type ModelCallStartResultV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly open?: ModelCallOpenV1;
  readonly resultRef?: ExactRef<"result-resource">;
}>;

export interface ModelCallV1 {
  start(input: unknown): Promise<ModelCallStartResultV1>;
}

const FACTORY_KEYS = Object.freeze(["operations", "modelNetwork", "resources", "adapter", "usage", "structuredOutput"] as const);
const START_KEYS = Object.freeze([
  "schemaVersion",
  "sessionRef",
  "operationId",
  "attemptId",
  "inputFingerprint",
  "idempotencyKey",
  "dispatchFingerprint",
  "execute",
  "state",
  "terminalFingerprint",
] as const);
const OPEN_KEYS = Object.freeze(["schemaVersion", "status", "dispatchReceiptRef", "frames"] as const);
const OPERATION_METHODS = Object.freeze([
  "prepare",
  "prepareAttempt",
  "markDispatched",
  "settleAttempt",
  "markAttemptUnknown",
] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const OPERATION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const OPEN_STATUSES = Object.freeze(["known_not_dispatched", "dispatched", "unknown"] as const);
const M2_RECEIPT_KEYS = Object.freeze([
  "disposition", "commandKind", "commandFingerprint", "committedOperationRef", "changedAttemptRef", "operation",
] as const);
const M2_OPERATION_KEYS = Object.freeze([
  "ref", "kind", "sessionRef", "state", "inputFingerprint", "retryOf", "attemptRefs",
  "terminalResultRef", "errorCode", "createdAtMs", "updatedAtMs",
] as const);
const M2_OPERATION_REQUIRED = Object.freeze([
  "ref", "kind", "sessionRef", "state", "inputFingerprint", "attemptRefs", "createdAtMs", "updatedAtMs",
] as const);
const M2_METHOD_KIND = Object.freeze({
  prepare: "prepare-operation",
  prepareAttempt: "prepare-attempt",
  markDispatched: "mark-dispatched",
  settleAttempt: "settle-attempt",
  markAttemptUnknown: "mark-unknown",
  cancel: "cancel-operation",
  failAttemptPreparation: "fail-preparation",
} as const);
const M2_SETTLEMENT_INTENT_TAG = new TextEncoder().encode("prologue-m2-model-call-settlement-intent-v1\0");
const M2_SETTLEMENT_INTENT_LIMITS = Object.freeze({
  maxDepth: 6,
  maxNodes: 4096,
  maxObjectProperties: 8,
  maxArrayItems: 1024,
  maxStringUtf8Bytes: 512,
  maxCanonicalBytes: 262144,
});
const M2_TERMINAL_TAG = new TextEncoder().encode("prologue-m2-model-call-terminal-v1\0");
const M2_TERMINAL_LIMITS = Object.freeze({
  maxDepth: 6,
  maxNodes: 4096,
  maxObjectProperties: 8,
  maxArrayItems: 1024,
  maxStringUtf8Bytes: 512,
  maxCanonicalBytes: 262144,
});
const M2_PREPARED_COMMAND_TAG = new TextEncoder().encode("prologue-m2-model-prepared-command-v2\0");
const M2_PREPARED_TERMINAL_PROOF_TAG = new TextEncoder().encode("prologue-m2-model-prepared-terminal-proof-v1\0");
const M2_PREPARED_SAFE_RETRY_TAG = new TextEncoder().encode("prologue-m2-model-prepared-safe-retry-v1\0");
const M2_PREPARED_LIMITS = Object.freeze({
  maxDepth: 16,
  maxNodes: 16384,
  maxObjectProperties: 64,
  maxArrayItems: 4096,
  maxStringUtf8Bytes: 262144,
  maxCanonicalBytes: 1048576,
});

type ClosedValues = ReadonlyMap<string, unknown>;

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(input: unknown, required: readonly string[]): ClosedValues | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key)) return undefined;
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of required) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

export function createModelCallDispatchError(
  code: ModelCallDispatchErrorCode = "MODEL_INPUT_INVALID",
): ModelCallDispatchError {
  return Object.freeze({
    name: "ModelDomainError",
    code,
    retry: "never",
    recovery: "fix_input",
  });
}

function invalid(): never {
  throw createModelCallDispatchError();
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> {
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") return invalid();
  return decoded.value;
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function ownValue(input: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(input, key);
  if (descriptor === undefined || !isDataDescriptor(descriptor)) return undefined;
  return descriptor.value;
}

function readClosedOptional(
  input: unknown,
  allowed: readonly string[],
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set(allowed);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key)) return undefined;
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !isDataDescriptor(descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) return undefined;
      values.set(key, descriptor.value);
    }
    return required.every((key) => values.has(key)) ? values : undefined;
  } catch {
    return undefined;
  }
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function copyDenseAttemptRefs(input: unknown): readonly ExactRef<"attempt">[] | undefined {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return undefined;
  const refs: ExactRef<"attempt">[] = [];
  const seen = new Set<string>();
  try {
    if (Reflect.ownKeys(input).length !== input.length + 1) return undefined;
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Reflect.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !isDataDescriptor(descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) return undefined;
      const decoded = decodeExactRefV1(descriptor.value, "attempt");
      if (decoded.status !== "ok") return undefined;
      const key = `${decoded.value.id}\0${decoded.value.revision}`;
      if (seen.has(key)) return undefined;
      seen.add(key);
      refs.push(decoded.value);
    }
  } catch {
    return undefined;
  }
  return Object.freeze(refs);
}

/** Closed anti-corruption projection for accepted Session Operation receipts. */
export function projectM2OperationMutationFactV1(
  receipt: unknown,
  context: M2OperationProjectionContextV1,
): M2OperationMutationFactV1 | undefined {
  const values = readClosedOptional(receipt, M2_RECEIPT_KEYS, [
    "disposition", "commandKind", "commandFingerprint", "committedOperationRef", "operation",
  ]);
  const operation = values ? readClosedOptional(values.get("operation"), M2_OPERATION_KEYS, M2_OPERATION_REQUIRED) : undefined;
  if (!values || !operation || values.get("commandKind") !== M2_METHOD_KIND[context.method] || !isDigest(values.get("commandFingerprint"))) return undefined;
  const disposition = values.get("disposition");
  if (disposition !== "applied" && disposition !== "replayed" && disposition !== "no_change") return undefined;
  const operationRef = decodeExactRefV1(operation.get("ref"), "operation");
  const sessionRef = decodeExactRefV1(operation.get("sessionRef"), "session");
  const committed = decodeExactRefV1(values.get("committedOperationRef"), "operation");
  const attemptRefs = copyDenseAttemptRefs(operation.get("attemptRefs"));
  if (operationRef.status !== "ok" || sessionRef.status !== "ok" || committed.status !== "ok" || !attemptRefs ||
    operation.get("kind") !== "model_call" || operationRef.value.id !== context.operationId || !sameRef(sessionRef.value, context.sessionRef) ||
    !isDigest(operation.get("inputFingerprint")) || !Number.isSafeInteger(operation.get("createdAtMs")) || !Number.isSafeInteger(operation.get("updatedAtMs"))) return undefined;
  const hasAttempt = values.has("changedAttemptRef");
  const changed = hasAttempt ? decodeExactRefV1(values.get("changedAttemptRef"), "attempt") : undefined;
  if (changed !== undefined && changed.status !== "ok") return undefined;
  const needsAttempt = context.method !== "prepare";
  const matches = context.attemptId === undefined ? [] : attemptRefs.filter((ref) => ref.id === context.attemptId);
  if (needsAttempt ? matches.length !== 1 : hasAttempt || context.attemptId !== undefined) return undefined;
  const verified = matches[0];
  if (disposition === "applied") {
    if (!sameRef(committed.value, operationRef.value) || (needsAttempt && (!changed || changed.status !== "ok" || !verified || !sameRef(changed.value, verified)))) return undefined;
    return Object.freeze({ schemaVersion: 1 as const, disposition, commandKind: M2_METHOD_KIND[context.method], commandFingerprint: values.get("commandFingerprint") as `sha256:${string}`, currentOperationRef: operationRef.value, ...(verified ? { currentAttemptRef: verified } : {}) });
  }
  if (disposition === "no_change") {
    if (!sameRef(committed.value, operationRef.value) || hasAttempt || (needsAttempt && !verified)) return undefined;
    return Object.freeze({ schemaVersion: 1 as const, disposition, commandKind: M2_METHOD_KIND[context.method], commandFingerprint: values.get("commandFingerprint") as `sha256:${string}`, currentOperationRef: operationRef.value, ...(verified ? { verifiedAttemptRef: verified } : {}) });
  }
  if (needsAttempt && (!changed || changed.status !== "ok" || !verified)) return undefined;
  return Object.freeze({ schemaVersion: 1 as const, disposition, commandKind: M2_METHOD_KIND[context.method], commandFingerprint: values.get("commandFingerprint") as `sha256:${string}`, historicalOperationRef: committed.value, ...(changed?.status === "ok" ? { historicalAttemptRef: changed.value } : {}), currentOperationRef: operationRef.value, ...(verified ? { verifiedAttemptRef: verified } : {}) });
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const length = parts.reduce((total, part) => total + part.byteLength, 0);
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) { output.set(part, offset); offset += part.byteLength; }
  return output;
}

function computeM2TaggedDigestV1(
  tag: Uint8Array,
  limits: Readonly<{
    maxDepth: number;
    maxNodes: number;
    maxObjectProperties: number;
    maxArrayItems: number;
    maxStringUtf8Bytes: number;
    maxCanonicalBytes: number;
  }>,
  preimage: unknown,
): `sha256:${string}` | undefined {
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({ schemaVersion: 1, value: preimage, limits }));
  if (encoded.status !== "valid") return undefined;
  const frame = new Uint8Array(4 + encoded.bytes.byteLength);
  new DataView(frame.buffer).setUint32(0, encoded.bytes.byteLength, false);
  frame.set(encoded.bytes, 4);
  return sha256Digest(concatBytes([tag, frame]));
}

function readDenseArray(input: unknown, maxItems = 64): readonly unknown[] | undefined {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype || input.length > maxItems) return undefined;
  try {
    if (Reflect.ownKeys(input).length !== input.length + 1) return undefined;
    const output: unknown[] = [];
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Reflect.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !isDataDescriptor(descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) return undefined;
      output.push(descriptor.value);
    }
    return Object.freeze(output);
  } catch {
    return undefined;
  }
}

function validUniqueRefs(input: unknown, kind: "result-resource" | "usage-receipt"): boolean {
  const values = readDenseArray(input);
  if (!values) return false;
  const seen = new Set<string>();
  for (const value of values) {
    const decoded = decodeExactRefV1(value, kind);
    if (decoded.status !== "ok") return false;
    const key = `${decoded.value.kind}\0${decoded.value.id}\0${decoded.value.revision}`;
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

function validUsageDigests(input: unknown): boolean {
  const values = readDenseArray(input);
  return values !== undefined && values.every(isDigest);
}

/** Domain-separated pre-settle fingerprint owner for M2 Operation commands. */
export function computeM2ModelCallSettlementIntentFingerprintV1(preimage: unknown): `sha256:${string}` | undefined {
  const values = readDenseArray(preimage, 16);
  if (!values || values[0] !== 1 || typeof values[1] !== "string") return undefined;
  const operationRef = decodeExactRefV1(values[3], "operation");
  const attemptRef = decodeExactRefV1(values[4], "attempt");
  if (operationRef.status !== "ok" || attemptRef.status !== "ok") return undefined;
  if (values[1] === "settle-attempt" && values[2] === "completed") {
    if (values.length !== 9 || decodeExactRefV1(values[5], "result-resource").status !== "ok"
      || !validUniqueRefs(values[6], "result-resource") || !validUniqueRefs(values[7], "usage-receipt")
      || !validUsageDigests(values[8]) || (values[6] as readonly unknown[]).length !== 1
      || (values[7] as readonly unknown[]).length !== 1 || (values[8] as readonly unknown[]).length !== 1
      || (values[7] as readonly unknown[]).length !== (values[8] as readonly unknown[]).length) return undefined;
    const terminalResult = decodeExactRefV1(values[5], "result-resource");
    const singletonResult = decodeExactRefV1((values[6] as readonly unknown[])[0], "result-resource");
    if (terminalResult.status !== "ok" || singletonResult.status !== "ok"
      || terminalResult.value.kind !== singletonResult.value.kind || terminalResult.value.id !== singletonResult.value.id
      || terminalResult.value.revision !== singletonResult.value.revision) return undefined;
  } else if (values[1] === "settle-attempt" && values[2] === "failed") {
    if (values.length !== 11 || typeof values[5] !== "string" || values[5].length < 1 || values[6] !== false || values[7] !== true
      || !validUniqueRefs(values[8], "result-resource") || !validUniqueRefs(values[9], "usage-receipt")
      || !validUsageDigests(values[10]) || (values[9] as readonly unknown[]).length !== (values[10] as readonly unknown[]).length) return undefined;
  } else if (values[1] === "settle-attempt" && values[2] === "cancelled") {
    if (values.length !== 9 || typeof values[5] !== "string" || values[5].length < 1
      || !validUniqueRefs(values[6], "result-resource") || !validUniqueRefs(values[7], "usage-receipt")
      || !validUsageDigests(values[8]) || (values[7] as readonly unknown[]).length !== (values[8] as readonly unknown[]).length) return undefined;
  } else if (values[1] === "cancel-operation" && values[2] === "authority-bound-not-dispatched") {
    const bindingRef = decodeExactRefV1(values[7], "model-network-authority-binding");
    if (values.length !== 12 || values[5] !== "MODEL_CANCELLED" || values[6] !== "model-authority-bound-not-dispatched"
      || bindingRef.status !== "ok" || !isDigest(values[8])
      || !validUniqueRefs(values[9], "result-resource") || !validUniqueRefs(values[10], "usage-receipt")
      || !validUsageDigests(values[11]) || (values[10] as readonly unknown[]).length !== (values[11] as readonly unknown[]).length) return undefined;
  } else {
    return undefined;
  }
  return computeM2TaggedDigestV1(M2_SETTLEMENT_INTENT_TAG, M2_SETTLEMENT_INTENT_LIMITS, preimage);
}

/** Exact Model terminal digest owner. */
export function computeM2ModelCallTerminalDigestV1(preimage: unknown): `sha256:${string}` | undefined {
  return computeM2TaggedDigestV1(M2_TERMINAL_TAG, M2_TERMINAL_LIMITS, preimage);
}

/** Prepared-command v2 fingerprint. Preimage excludes attemptId and signal. */
export function computeM2ModelCallPreparedCommandFingerprintV1(preimage: unknown): `sha256:${string}` | undefined {
  const values = readDenseArray(preimage, 16);
  if (!values || values.length !== 11 || values[0] !== 1) return undefined;
  return computeM2TaggedDigestV1(M2_PREPARED_COMMAND_TAG, M2_PREPARED_LIMITS, preimage);
}

/** Prepared terminal proof over DTO-visible facts plus null/non-null resolutionBinding. */
export function computeM2ModelCallPreparedTerminalProofV1(preimage: unknown): `sha256:${string}` | undefined {
  const values = readDenseArray(preimage, 16);
  if (!values || values.length !== 7 || !isDigest(values[0]) || !isDigest(values[1])) return undefined;
  return computeM2TaggedDigestV1(M2_PREPARED_TERMINAL_PROOF_TAG, M2_PREPARED_LIMITS, preimage);
}

/** Model-computed successor fingerprint. ITEM-04 only requires the digest present. */
export function computeM2ModelCallPreparedSafeRetryFingerprintV1(preimage: unknown): `sha256:${string}` | undefined {
  const values = readDenseArray(preimage, 16);
  if (!values || values.length !== 6 || !isDigest(values[0]) || !isDigest(values[3])) return undefined;
  return computeM2TaggedDigestV1(M2_PREPARED_SAFE_RETRY_TAG, M2_PREPARED_LIMITS, preimage);
}

function isOperations(value: unknown): value is ModelCallOperationPort {
  if (typeof value !== "object" || value === null) return false;
  for (const name of OPERATION_METHODS) {
    try {
      if (typeof Reflect.get(value, name) !== "function") return false;
    } catch {
      return false;
    }
  }
  return true;
}

function isHostPort(value: unknown): value is ModelCallNetworkPort {
  if (typeof value !== "object" || value === null) return false;
  try {
    return typeof Reflect.get(value, "execute") === "function";
  } catch {
    return false;
  }
}

function isResourcePort(value: unknown): value is ModelCallResultResourcePort {
  if (typeof value !== "object" || value === null) return false;
  try {
    return typeof Reflect.get(value, "create") === "function";
  } catch {
    return false;
  }
}

function isAdapter(value: unknown): value is ModelCallProviderTransitionPort {
  if (typeof value !== "object" || value === null) return false;
  try {
    return typeof Reflect.get(value, "consume") === "function"
      && typeof Reflect.get(value, "finalize") === "function";
  } catch {
    return false;
  }
}

function isUsage(value: unknown): value is ModelCallUsageCommitRuntimePort {
  if (typeof value !== "object" || value === null) return false;
  try {
    return typeof Reflect.get(value, "commit") === "function";
  } catch {
    return false;
  }
}

function isStructuredOutput(value: unknown): value is ModelCallStructuredOutputPort {
  if (typeof value !== "object" || value === null) return false;
  try {
    return typeof Reflect.get(value, "finalize") === "function";
  } catch {
    return false;
  }
}

function readTransitionState(input: unknown): unknown {
  if (typeof input !== "object" || input === null) return invalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
  } catch {
    return invalid();
  }
  if (!Object.prototype.hasOwnProperty.call(input, "state")) return invalid();
  return ownValue(input, "state");
}

async function consumeFrames(
  adapter: ModelCallProviderTransitionPort,
  frames: unknown,
  initial: unknown,
): Promise<unknown> {
  if (frames === undefined) return initial;
  if (typeof frames !== "object" || frames === null) return invalid();
  const asyncIterator = Reflect.get(frames, Symbol.asyncIterator);
  const iterator = Reflect.get(frames, Symbol.iterator);
  let current = initial;
  if (typeof asyncIterator === "function") {
    for await (const frame of frames as AsyncIterable<unknown>) {
      current = readTransitionState(adapter.consume(frame, current));
    }
    return current;
  }
  if (typeof iterator === "function") {
    for (const frame of frames as Iterable<unknown>) {
      current = readTransitionState(adapter.consume(frame, current));
    }
    return current;
  }
  return invalid();
}

function publicOpen(open: ModelCallOpenV1): ModelCallOpenV1 {
  if (open.status === "dispatched" && open.dispatchReceiptRef !== undefined) {
    return Object.freeze({
      schemaVersion: 1 as const,
      status: "dispatched" as const,
      dispatchReceiptRef: open.dispatchReceiptRef,
    });
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    status: open.status,
  });
}

function readSnapshotRef(input: unknown): ExactRef<"result-resource"> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const decoded = decodeExactRefV1(ownValue(input, "ref"), "result-resource");
    return decoded.status === "ok" ? decoded.value : undefined;
  } catch {
    return undefined;
  }
}

function readUsageRef(input: unknown): ExactRef<"usage-receipt"> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const decoded = decodeExactRefV1(ownValue(input, "ref"), "usage-receipt");
    return decoded.status === "ok" ? decoded.value : undefined;
  } catch {
    return undefined;
  }
}

function readUsageDigest(input: unknown): `sha256:${string}` | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const digest = ownValue(input, "receiptDigest");
    if (!isDigest(digest)) return undefined;
    return digest;
  } catch {
    return undefined;
  }
}

function readDisposition(input: unknown): "applied" | "replayed" | "no_change" | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
  } catch {
    return undefined;
  }
  const disposition = ownValue(input, "disposition");
  if (disposition === "applied" || disposition === "replayed" || disposition === "no_change") {
    return disposition;
  }
  return undefined;
}

function readCommitted(input: unknown): ExactRef<"operation"> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const decoded = decodeExactRefV1(ownValue(input, "committedOperationRef"), "operation");
    return decoded.status === "ok" ? decoded.value : undefined;
  } catch {
    return undefined;
  }
}

function readAttempt(input: unknown): ExactRef<"attempt"> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const decoded = decodeExactRefV1(ownValue(input, "changedAttemptRef"), "attempt");
    return decoded.status === "ok" ? decoded.value : undefined;
  } catch {
    return undefined;
  }
}

type InternalOpen = ModelCallOpenV1 & Readonly<{ readonly frames?: unknown }>;

function copyOpen(input: unknown): InternalOpen {
  if (typeof input !== "object" || input === null) return invalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
  } catch {
    return invalid();
  }
  const allow = new Set<string>(OPEN_KEYS);
  for (const key of Reflect.ownKeys(input)) {
    if (typeof key !== "string" || !allow.has(key)) return invalid();
  }
  const schemaVersion = ownValue(input, "schemaVersion");
  const status = ownValue(input, "status");
  if (schemaVersion !== 1 || typeof status !== "string" || !(OPEN_STATUSES as readonly string[]).includes(status)) {
    return invalid();
  }
  const hasReceipt = Object.prototype.hasOwnProperty.call(input, "dispatchReceiptRef");
  const hasFrames = Object.prototype.hasOwnProperty.call(input, "frames");
  if (status !== "dispatched" && (hasReceipt || hasFrames)) return invalid();
  const typedStatus = status as ModelCallOpenV1["status"];
  if (typedStatus !== "dispatched") {
    return Object.freeze({
      schemaVersion: 1 as const,
      status: typedStatus,
    });
  }
  const frames = hasFrames ? ownValue(input, "frames") : undefined;
  if (hasFrames && (typeof frames !== "object" || frames === null)) return invalid();
  if (hasReceipt && hasFrames) {
    return Object.freeze({
      schemaVersion: 1 as const,
      status: "dispatched" as const,
      dispatchReceiptRef: copyRef(ownValue(input, "dispatchReceiptRef"), "model-network-dispatch"),
      frames,
    });
  }
  if (hasReceipt) {
    return Object.freeze({
      schemaVersion: 1 as const,
      status: "dispatched" as const,
      dispatchReceiptRef: copyRef(ownValue(input, "dispatchReceiptRef"), "model-network-dispatch"),
    });
  }
  if (hasFrames) {
    return Object.freeze({
      schemaVersion: 1 as const,
      status: "dispatched" as const,
      frames,
    });
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    status: "dispatched" as const,
  });
}

export function createModelCallV1(input: unknown): ModelCallV1 {
  const factory = readClosed(input, FACTORY_KEYS);
  if (!factory) return invalid();
  const operations = factory.get("operations");
  const modelNetwork = factory.get("modelNetwork");
  const resources = factory.get("resources");
  const adapter = factory.get("adapter");
  const usage = factory.get("usage");
  const structuredOutput = factory.get("structuredOutput");
  if (
    !isOperations(operations)
    || !isHostPort(modelNetwork)
    || !isResourcePort(resources)
    || !isAdapter(adapter)
    || !isUsage(usage)
    || !isStructuredOutput(structuredOutput)
  ) {
    return invalid();
  }
  return Object.freeze({
    async start(raw: unknown): Promise<ModelCallStartResultV1> {
      const root = readClosed(raw, START_KEYS);
      if (!root || root.get("schemaVersion") !== 1) return invalid();
      const sessionRef = copyRef(root.get("sessionRef"), "session");
      const operationId = root.get("operationId");
      const attemptId = root.get("attemptId");
      const inputFingerprint = root.get("inputFingerprint");
      const idempotencyKey = root.get("idempotencyKey");
      const dispatchFingerprint = root.get("dispatchFingerprint");
      const terminalFingerprint = root.get("terminalFingerprint");
      if (typeof operationId !== "string" || !OPERATION_ID_PATTERN.test(operationId)) return invalid();
      if (typeof attemptId !== "string" || !OPERATION_ID_PATTERN.test(attemptId)) return invalid();
      if (!isDigest(inputFingerprint) || !isDigest(dispatchFingerprint) || !isDigest(terminalFingerprint)) {
        return invalid();
      }
      if (typeof idempotencyKey !== "string" || idempotencyKey.length < 1 || idempotencyKey.length > 128) {
        return invalid();
      }
      const prepared = await operations.prepare(Object.freeze({
        kind: "model_call",
        sessionRef,
        operationId,
        inputFingerprint,
        idempotencyKey,
      }));
      const prepareDisposition = readDisposition(prepared);
      const operationRef = readCommitted(prepared);
      if (!prepareDisposition || !operationRef) return invalid();
      if (prepareDisposition !== "applied") {
        return Object.freeze({
          schemaVersion: 1 as const,
          operationRef,
        });
      }
      const attempted = await operations.prepareAttempt(Object.freeze({
        operationRef,
        attemptId,
        idempotencyKey,
      }));
      const attemptRef = readAttempt(attempted);
      if (!attemptRef) return invalid();
      const dispatched = await operations.markDispatched(Object.freeze({
        operationRef,
        attemptRef,
        dispatchFingerprint,
        idempotencyKey,
      }));
      if (readDisposition(dispatched) !== "applied") {
        return Object.freeze({
          schemaVersion: 1 as const,
          operationRef,
          attemptRef,
        });
      }
      const open = copyOpen(await modelNetwork.execute(root.get("execute")));
      const published = publicOpen(open);
      if (open.status === "unknown") {
        await operations.markAttemptUnknown(Object.freeze({
          operationRef,
          attemptRef,
          evidenceDigest: terminalFingerprint,
          reasonCode: "unknown",
          idempotencyKey,
        }));
        return Object.freeze({
          schemaVersion: 1 as const,
          operationRef,
          attemptRef,
          open: published,
        });
      }
      if (open.status === "known_not_dispatched") {
        await operations.settleAttempt(Object.freeze({
          operationRef,
          attemptRef,
          outcome: Object.freeze({
            kind: "failed" as const,
            errorCode: "MODEL_NETWORK_NOT_DISPATCHED" as const,
            retryEligible: false as const,
            final: true as const,
          }),
          usageReceiptRefs: Object.freeze([]),
          resultResourceRefs: Object.freeze([]),
          terminalFingerprint,
          idempotencyKey,
        }));
        return Object.freeze({
          schemaVersion: 1 as const,
          operationRef,
          attemptRef,
          open: published,
        });
      }
      const current = await consumeFrames(
        adapter,
        Object.prototype.hasOwnProperty.call(open, "frames") ? open.frames : undefined,
        root.get("state"),
      );
      const snapshot = await resources.create(adapter.finalize(current));
      const resultRef = readSnapshotRef(snapshot);
      if (!resultRef) return invalid();
      try {
        await structuredOutput.finalize(Object.freeze({
          schemaVersion: 1 as const,
          resultRef: Object.freeze({
            kind: resultRef.kind,
            id: resultRef.id,
            revision: resultRef.revision,
          }),
        }));
      } catch {
        return invalid();
      }
      let committed: unknown;
      try {
        committed = await usage.commit(Object.freeze({
          schemaVersion: 1 as const,
          kind: "usage-receipt" as const,
          attemptRef: Object.freeze({
            kind: attemptRef.kind,
            id: attemptRef.id,
            revision: attemptRef.revision,
          }),
        }));
      } catch {
        return invalid();
      }
      const usageRef = readUsageRef(committed);
      const usageDigest = readUsageDigest(committed);
      if (!usageRef || !usageDigest) return invalid();
      await operations.settleAttempt(Object.freeze({
        operationRef,
        attemptRef,
        outcome: Object.freeze({
          kind: "completed" as const,
          terminalResultRef: resultRef,
        }),
        usageReceiptRefs: Object.freeze([usageRef]),
        usageReceiptDigests: Object.freeze([usageDigest]),
        resultResourceRefs: Object.freeze([resultRef]),
        terminalFingerprint,
        idempotencyKey,
      }));
      return Object.freeze({
        schemaVersion: 1 as const,
        operationRef,
        attemptRef,
        open: published,
        resultRef,
      });
    },
  });
}
