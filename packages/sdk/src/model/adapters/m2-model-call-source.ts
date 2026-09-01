import { decodeExactRefV1 } from "../../kernel/core/index.js";
import { encodeCanonicalJsonValueV1 } from "../../kernel/canonical-json.js";
import { validateCompiledJsonSchemaOutputV1 } from "../../kernel/compiled-schema.js";
import {
  deriveOwnerNamespaceDigest,
  validateAppIdentity,
  type ExactRef,
  type RuntimeIdentity,
  type VerifiedHostIdentity,
} from "../../kernel/identity.js";
import { sha256Digest } from "../../kernel/sha256.js";
import type { ModelMessageInputV1, StructuredMode } from "../../kernel/model-input.js";
import {
  computeM2ModelCallPreparedCommandFingerprintV1,
  computeM2ModelCallPreparedSafeRetryFingerprintV1,
  computeM2ModelCallPreparedTerminalProofV1,
  computeM2ModelCallSettlementIntentFingerprintV1,
  computeM2ModelCallTerminalDigestV1,
  copyModelInputRequest,
  computeModelNetworkDispatchFingerprintV1,
  computeModelNetworkGuardDigestV1,
  computeModelNetworkPreparationDigestsV1,
  computeNetworkRequestDigestV1,
  createProviderArtifactDecoderV1,
  projectM2OperationMutationFactV1,
  projectFrozenModelToolsForCallV1,
  validateCanonicalModelRequest,
  validateProviderWireFrame,
  validateUsageReceiptV2,
  type M2AcceptedModelRuntimeBindingFactoryInputV1,
  type M2AcceptedModelRuntimeBindingV1,
  type M2EffectCurrentLineagePortV1,
  type M2FrozenModelToolBundleInputV1,
  type M2FrozenToolSchemaResolutionResultV1,
  type M2FrozenToolSchemaResolverPortV1,
  type M2ModelCallAbandonDispositionV1,
  type M2ModelCallAbandonInputV1,
  type M2ModelCallFactoryDependenciesV1,
  type M2ModelCallFailureCodeV1,
  type M2ModelCallPreparedContextV1,
  type M2ModelCallPreparedContinuationV1,
  type M2ModelCallPreparedInputV1,
  type M2ModelCallPrepareResultV1,
  type M2ModelCallReconciliationStageV1,
  type M2ModelCallResumeInputV1,
  type M2ModelCallSourceV1,
  type M2ModelCallStartInputV1,
  type M2ModelCallTerminalV1,
  type M2ModelNetworkAuthorityBindingInspectionResultV1,
  type M2ModelNetworkAuthorityCompletionResultV1,
  type M2ModelNetworkAuthorityPreparationPortV1,
  type M2ModelNetworkAuthorityPreparationResultV1,
  type M2ModelNetworkAuthorityPreparedRecoveryResultV1,
  type M2OperationMutationFactV1,
  type M2OperationSourceV1,
  type M2StructuredOutputContractResolutionResultV1,
  type M2StructuredOutputContractResolverPortV1,
  type ModelCallOptionsV1,
  type ModelNetworkHostPort,
  type ModelResolutionReceiptV1,
  type ModelResolutionSource,
  type ProviderAdapter,
  type ProviderCancellationReason,
} from "../core/index.js";

type Digest = `sha256:${string}`;
type ModelErrorCode = M2ModelCallFailureCodeV1 | "MODEL_CANCELLED" | "MODEL_TIMEOUT" | "RECONCILIATION_REQUIRED";
type Retry = "never" | "same_operation" | "after_reauth";
type Recovery = "fix_input" | "refresh_ref" | "reconcile" | "reauthenticate" | "recompose_runtime";
type ModelError = Error & Readonly<{ name: "ModelDomainError"; code: ModelErrorCode; retry: Retry; recovery: Recovery }>;

type Captured<T extends object> = Readonly<{ receiver: T; methods: Readonly<Record<string, (...args: unknown[]) => unknown>> }>;
type BindingPayload = Readonly<{
  runtimeIdentity: RuntimeIdentity;
  verifiedHostIdentity: VerifiedHostIdentity;
  modelNetworkHost: Captured<ModelNetworkHostPort>;
  authorityPreparation: Captured<M2ModelNetworkAuthorityPreparationPortV1>;
  effectLineage: Captured<M2EffectCurrentLineagePortV1>;
}>;

const ACTIVE_BINDINGS = new WeakSet<object>();
const BINDING_PAYLOADS = new WeakMap<object, BindingPayload>();
const BINDING_BRAND: unique symbol = Symbol("M2AcceptedModelRuntimeBindingV1");
type BrandedBinding = M2AcceptedModelRuntimeBindingV1 & Readonly<{ readonly [BINDING_BRAND]: true }>;
const CONTINUATION_BRAND: unique symbol = Symbol("M2ModelCallPreparedContinuationV1");
type BrandedContinuation = M2ModelCallPreparedContinuationV1 & Readonly<{ readonly [CONTINUATION_BRAND]: true }>;
type ContinuationPayload = Readonly<{
  source: object;
  runtimeBinding: unknown;
  prepared: M2ModelCallPreparedInputV1;
  context: M2ModelCallPreparedContextV1;
  receipt: ModelResolutionReceiptV1;
  preparedCommandFingerprint: Digest;
  callerInputFingerprint: Digest;
  sessionRef: ExactRef<"session">;
  operationId: string;
  attemptId: string;
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
  baseIdempotencyKey: string;
}>;
const CONTINUATION_PAYLOADS = new WeakMap<object, ContinuationPayload>();
const CONSUMED_CONTINUATIONS = new WeakSet<object>();
type OperationMutationMethod = "prepare" | "prepareAttempt" | "markDispatched" | "settleAttempt" | "markAttemptUnknown" | "cancel" | "failAttemptPreparation";
type RetryableInspectProjection = Readonly<{
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
  errorCode: string;
  terminalFingerprint: Digest;
  retryEligible: true;
  final: false;
  usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
  usageReceiptDigests: readonly Digest[];
  resultResourceRefs: readonly ExactRef<"result-resource">[];
}>;
type OperationTerminalFacts = Readonly<{
  kind: "completed" | "failed" | "cancelled";
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
  storedFingerprint: Digest;
  terminalBinding: Readonly<Record<string, unknown>>;
  modelTerminal: M2ModelCallTerminalV1;
}>;
const DIGEST = /^sha256:[0-9a-f]{64}$/;
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const START_KEYS = Object.freeze([
  "schemaVersion", "sessionRef", "operationId", "attemptId", "selection", "requiredCapabilities",
  "messages", "options", "structuredMode", "timeouts", "idempotencyKey", "frozenTools", "signal",
] as const);
const START_REQUIRED = Object.freeze(START_KEYS.filter((key) => key !== "frozenTools" && key !== "signal"));
const PREPARED_KEYS = Object.freeze([
  "schemaVersion", "sessionRef", "operationId", "attemptId", "selection", "requiredCapabilities",
  "options", "structuredMode", "timeouts", "idempotencyKey", "callerInputFingerprint", "frozenTools", "signal",
] as const);
const PREPARED_REQUIRED = Object.freeze(PREPARED_KEYS.filter((key) => key !== "frozenTools" && key !== "signal"));
const RESUME_KEYS = Object.freeze([
  "schemaVersion", "continuation", "context", "callerInputFingerprint", "messages", "signal",
] as const);
const RESUME_REQUIRED = Object.freeze(RESUME_KEYS.filter((key) => key !== "signal"));
const ABANDON_KEYS = Object.freeze([
  "schemaVersion", "continuation", "context", "callerInputFingerprint", "disposition", "reasonDigest",
] as const);
const CONTEXT_KEYS = Object.freeze([
  "schemaVersion", "operationRef", "attemptRef", "modelRef", "source", "resolutionReceiptDigest",
  "preparedCommandFingerprint", "callerInputFingerprint",
] as const);
const OPERATION_CAPTURE_REQUIRED = Object.freeze([
  "prepare", "prepareAttempt", "markDispatched", "settleAttempt", "markAttemptUnknown", "cancel", "replayTerminal",
] as const);
const OPERATION_CAPTURE_OPTIONAL = Object.freeze(["failAttemptPreparation", "inspectRetryableAttemptFailure"] as const);
const RESOLUTION_CAPTURE_REQUIRED = Object.freeze(["resolve", "prepareUse"] as const);
const RESOLUTION_CAPTURE_OPTIONAL = Object.freeze(["replayByKey"] as const);
const FINAL_RESOLUTION_CODES = Object.freeze([
  "MODEL_RESOLUTION_DENIED", "MODEL_RESOLUTION_AMBIGUOUS", "MODEL_REF_STALE", "MODEL_CAPABILITY_MISMATCH",
  "IDEMPOTENCY_CONFLICT", "CREDENTIAL_NOT_FOUND", "ATTACHMENT_MISSING", "ATTACHMENT_MISMATCH",
] as const);
const RETRY_RESOLUTION_CODES = Object.freeze(["REAUTH_REQUIRED", "CREDENTIAL_UNAVAILABLE"] as const);
const ABANDON_DISPOSITIONS = Object.freeze([
  "input_source_failed", "input_source_invalid", "input_source_cancelled", "input_source_timed_out",
] as const);
const FINAL_RESOLUTION_CODE_SET = new Set<string>(FINAL_RESOLUTION_CODES);
const RETRY_RESOLUTION_CODE_SET = new Set<string>(RETRY_RESOLUTION_CODES);
const BEARING_TERMINAL_CODES = new Set<string>([
  "MODEL_INPUT_SOURCE_FAILED", "MODEL_INPUT_SOURCE_INVALID", "PROVIDER_ERROR", "MODEL_CANCELLED", "MODEL_TIMEOUT",
  "MODEL_OPTION_UNSUPPORTED", "MODEL_TOOL_DEFINITION_STALE", "MODEL_TOOL_CHOICE_UNAVAILABLE",
  "NETWORK_DENIED", "NETWORK_ENFORCEMENT_UNAVAILABLE", "OUTPUT_VALIDATION_FAILED", "USAGE_UNAVAILABLE",
]);
const FACTORY_KEYS = Object.freeze([
  "schemaVersion", "runtimeBinding", "operations", "resolution", "modelInput", "toolSchemas", "contractSchemas", "credential",
  "resultResources", "usage", "structuredOutput",
] as const);
const BINDING_KEYS = Object.freeze([
  "schemaVersion", "runtimeIdentity", "verifiedHostIdentity", "modelNetworkHost", "authorityPreparation", "effectLineage",
] as const);
const TEXT_ENCODER = new TextEncoder();
const CANONICAL_LIMITS = Object.freeze({ maxDepth: 16, maxNodes: 16384, maxObjectProperties: 64, maxArrayItems: 4096, maxStringUtf8Bytes: 262144, maxCanonicalBytes: 1048576 });
const TERMINAL_FAILURE_CODES = new Set<M2ModelCallFailureCodeV1>([
  "MODEL_INPUT_INVALID", "MODEL_INPUT_RESOURCE_STALE", "MODEL_INPUT_RESOURCE_UNSUPPORTED",
  "MODEL_INPUT_RESOURCE_UNAVAILABLE", "MODEL_RESOLUTION_DENIED", "MODEL_RESOLUTION_AMBIGUOUS",
  "MODEL_REF_STALE", "MODEL_CAPABILITY_MISMATCH", "MODEL_OPTION_UNSUPPORTED",
  "MODEL_TOOL_DEFINITION_STALE", "MODEL_TOOL_CHOICE_UNAVAILABLE", "IDEMPOTENCY_CONFLICT",
  "CREDENTIAL_NOT_FOUND", "REAUTH_REQUIRED", "CREDENTIAL_UNAVAILABLE", "ATTACHMENT_MISSING",
  "ATTACHMENT_MISMATCH", "NETWORK_DENIED", "NETWORK_ENFORCEMENT_UNAVAILABLE", "PROVIDER_ERROR",
  "OUTPUT_VALIDATION_FAILED", "USAGE_UNAVAILABLE",
]);

function policy(code: ModelErrorCode): Readonly<{ retry: Retry; recovery: Recovery }> {
  if (code === "RECONCILIATION_REQUIRED") return Object.freeze({ retry: "never", recovery: "reconcile" });
  if (code === "REAUTH_REQUIRED") return Object.freeze({ retry: "after_reauth", recovery: "reauthenticate" });
  if (code === "MODEL_INPUT_RESOURCE_STALE" || code === "MODEL_REF_STALE" || code === "CREDENTIAL_NOT_FOUND") return Object.freeze({ retry: "never", recovery: "refresh_ref" });
  if (code === "ATTACHMENT_MISSING" || code === "ATTACHMENT_MISMATCH") return Object.freeze({ retry: "never", recovery: "recompose_runtime" });
  if (code === "MODEL_INPUT_RESOURCE_UNAVAILABLE" || code === "CREDENTIAL_UNAVAILABLE" || code === "NETWORK_ENFORCEMENT_UNAVAILABLE" || code === "USAGE_UNAVAILABLE") return Object.freeze({ retry: "same_operation", recovery: "reconcile" });
  return Object.freeze({ retry: "never", recovery: "fix_input" });
}

function modelError(code: ModelErrorCode): ModelError {
  const selected = policy(code);
  const error = new Error(code) as ModelError;
  Object.defineProperties(error, {
    name: { value: "ModelDomainError", enumerable: true },
    message: { value: code, enumerable: false },
    stack: { value: undefined, enumerable: false },
    code: { value: code, enumerable: true },
    retry: { value: selected.retry, enumerable: true },
    recovery: { value: selected.recovery, enumerable: true },
  });
  return Object.freeze(error);
}

function invalid(): never { throw modelError("MODEL_INPUT_INVALID"); }
function reconcile(): never { throw modelError("RECONCILIATION_REQUIRED"); }

function isData(descriptor: PropertyDescriptor | undefined): descriptor is PropertyDescriptor & { value: unknown } {
  return descriptor !== undefined && Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" && typeof descriptor.set !== "function";
}

function readClosed(input: unknown, allowed: readonly string[], required: readonly string[] = allowed): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowed.includes(key)) return undefined;
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
      if (!isData(descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) return undefined;
      values.set(key, descriptor.value);
    }
    return required.every((key) => values.has(key)) ? values : undefined;
  } catch { return undefined; }
}

function capture<T extends object>(input: unknown, keys: readonly string[]): Captured<T> | undefined {
  return captureWithOptional(input, keys, Object.freeze([]));
}

function captureWithOptional<T extends object>(
  input: unknown,
  required: readonly string[],
  optional: readonly string[],
): Captured<T> | undefined {
  const values = readClosed(input, Object.freeze([...required, ...optional]), required);
  if (!values) return undefined;
  const methods: Record<string, (...args: unknown[]) => unknown> = {};
  for (const key of required) {
    const method = values.get(key);
    if (typeof method !== "function") return undefined;
    methods[key] = method as (...args: unknown[]) => unknown;
  }
  for (const key of optional) {
    if (!values.has(key)) continue;
    const method = values.get(key);
    if (typeof method !== "function") return undefined;
    methods[key] = method as (...args: unknown[]) => unknown;
  }
  return Object.freeze({ receiver: input as T, methods: Object.freeze(methods) });
}

function captureProvider(input: unknown): Captured<ProviderAdapter> | undefined {
  const keys = ["descriptor", "prepare", "consume", "cancel", "finalize", "classify"] as const;
  const values = readClosed(input, keys);
  if (!values || typeof values.get("descriptor") !== "object" || values.get("descriptor") === null) return undefined;
  const methods: Record<string, (...args: unknown[]) => unknown> = {};
  for (const key of keys.slice(1)) {
    const method = values.get(key);
    if (typeof method !== "function") return undefined;
    methods[key] = method as (...args: unknown[]) => unknown;
  }
  return Object.freeze({ receiver: input as ProviderAdapter, methods: Object.freeze(methods) });
}

function invoke(captured: Captured<object>, name: string, argument: unknown): unknown {
  const method = captured.methods[name];
  if (!method) return invalid();
  return Reflect.apply(method, captured.receiver, [argument]);
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const decoded = decodeExactRefV1(input, kind);
  return decoded.status === "ok" ? decoded.value : undefined;
}
function sameRef(left: ExactRef<string> | undefined, right: ExactRef<string> | undefined): boolean {
  return left !== undefined && right !== undefined && left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}
function isDigest(input: unknown): input is Digest { return typeof input === "string" && DIGEST.test(input); }
function isSafeId(input: unknown): input is string { return typeof input === "string" && SAFE_ID.test(input) && TEXT_ENCODER.encode(input).byteLength <= 256; }
function isReceiptSafeAttemptId(input: unknown): input is string {
  return isSafeId(input) && TEXT_ENCODER.encode(input).byteLength <= 249;
}
function errorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  try { const descriptor = Reflect.getOwnPropertyDescriptor(error, "code"); return isData(descriptor) && typeof descriptor.value === "string" ? descriptor.value : undefined; }
  catch { return undefined; }
}

function deepDataPreflight(input: unknown, active = new WeakSet<object>()): boolean {
  if (input === null || (typeof input !== "object" && typeof input !== "function")) return true;
  if (typeof input === "function" || active.has(input)) return false;
  if (typeof AbortSignal !== "undefined" && input instanceof AbortSignal) return true;
  try {
    const prototype = Object.getPrototypeOf(input);
    if (prototype !== Object.prototype && prototype !== Array.prototype && !(input instanceof Uint8Array)) return false;
    active.add(input);
    for (const key of Reflect.ownKeys(input)) {
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
      if (!isData(descriptor)) return false;
      if (!deepDataPreflight(descriptor.value, active)) return false;
    }
    active.delete(input);
    return true;
  } catch { return false; }
}

function canonicalDigest(tag: string, value: unknown): Digest | undefined {
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({ schemaVersion: 1, value, limits: CANONICAL_LIMITS }));
  if (encoded.status !== "valid") return undefined;
  const frame = new Uint8Array(4 + encoded.bytes.byteLength);
  new DataView(frame.buffer).setUint32(0, encoded.bytes.byteLength, false);
  frame.set(encoded.bytes, 4);
  const tagBytes = TEXT_ENCODER.encode(tag);
  const input = new Uint8Array(tagBytes.byteLength + frame.byteLength);
  input.set(tagBytes); input.set(frame, tagBytes.byteLength);
  return sha256Digest(input);
}

function copyRuntimeIdentity(input: unknown): RuntimeIdentity | undefined {
  const values = readClosed(input, ["app", "ownerSubjectId", "runtimeInstanceId", "namespaceDigest"]);
  if (!values) return undefined;
  try {
    const app = validateAppIdentity(values.get("app"));
    const ownerSubjectId = values.get("ownerSubjectId");
    const runtimeInstanceId = values.get("runtimeInstanceId");
    const namespaceDigest = values.get("namespaceDigest");
    if (!isSafeId(ownerSubjectId) || !isSafeId(runtimeInstanceId) || !isDigest(namespaceDigest) ||
      namespaceDigest !== deriveOwnerNamespaceDigest({ appId: app.appId, ownerSubjectId })) return undefined;
    return Object.freeze({ app: Object.freeze({ ...app }), ownerSubjectId, runtimeInstanceId, namespaceDigest });
  } catch { return undefined; }
}

function copyVerifiedHost(input: unknown): VerifiedHostIdentity | undefined {
  const values = readClosed(input, ["ownerSubjectId", "runtimeInstanceId", "hostInstanceId", "proofRef"]);
  if (!values || !isSafeId(values.get("ownerSubjectId")) || !isSafeId(values.get("runtimeInstanceId")) ||
    !isSafeId(values.get("hostInstanceId")) || !isSafeId(values.get("proofRef"))) return undefined;
  return Object.freeze({ ownerSubjectId: values.get("ownerSubjectId") as string, runtimeInstanceId: values.get("runtimeInstanceId") as string, hostInstanceId: values.get("hostInstanceId") as string, proofRef: values.get("proofRef") as string });
}

export function createM2AcceptedModelRuntimeBindingV1(input: M2AcceptedModelRuntimeBindingFactoryInputV1): M2AcceptedModelRuntimeBindingV1 {
  const values = readClosed(input, BINDING_KEYS);
  const runtimeIdentity = copyRuntimeIdentity(values?.get("runtimeIdentity"));
  const verifiedHostIdentity = copyVerifiedHost(values?.get("verifiedHostIdentity"));
  const modelNetworkHost = capture<ModelNetworkHostPort>(values?.get("modelNetworkHost"), ["prepare", "execute", "inspect", "cancel"]);
  const authorityPreparation = capture<M2ModelNetworkAuthorityPreparationPortV1>(values?.get("authorityPreparation"), ["prepare", "inspectBinding", "recoverPrepared", "complete"]);
  const effectLineage = capture<M2EffectCurrentLineagePortV1>(values?.get("effectLineage"), ["inspectCurrent"]);
  if (!values || values.get("schemaVersion") !== 1 || !runtimeIdentity || !verifiedHostIdentity || !modelNetworkHost || !authorityPreparation || !effectLineage ||
    runtimeIdentity.ownerSubjectId !== verifiedHostIdentity.ownerSubjectId || runtimeIdentity.runtimeInstanceId !== verifiedHostIdentity.runtimeInstanceId) return invalid();
  const target = { schemaVersion: 1 as const } as { schemaVersion: 1; [BINDING_BRAND]?: true };
  Object.defineProperty(target, BINDING_BRAND, { configurable: false, enumerable: false, value: true, writable: false });
  const binding = Object.freeze(target) as BrandedBinding;
  ACTIVE_BINDINGS.add(binding);
  BINDING_PAYLOADS.set(binding, Object.freeze({ runtimeIdentity, verifiedHostIdentity, modelNetworkHost, authorityPreparation, effectLineage }));
  return binding;
}

export function invalidateM2AcceptedModelRuntimeBindingV1(binding: M2AcceptedModelRuntimeBindingV1): void {
  if (typeof binding !== "object" || binding === null || !BINDING_PAYLOADS.has(binding)) return invalid();
  ACTIVE_BINDINGS.delete(binding);
}

function requireBinding(binding: unknown): BindingPayload {
  if (typeof binding !== "object" || binding === null || !BINDING_PAYLOADS.has(binding)) return invalid();
  if (!ACTIVE_BINDINGS.has(binding)) return reconcile();
  return BINDING_PAYLOADS.get(binding)!;
}

function stableAuthorityBindingRef(idempotencyKey: string): ExactRef<"model-network-authority-binding"> {
  const bytes = TEXT_ENCODER.encode(idempotencyKey);
  const frame = new Uint8Array(4 + bytes.byteLength);
  new DataView(frame.buffer).setUint32(0, bytes.byteLength, false); frame.set(bytes, 4);
  const tag = TEXT_ENCODER.encode("prologue-m2-model-authority-binding-ref-v1\0");
  const input = new Uint8Array(tag.byteLength + frame.byteLength); input.set(tag); input.set(frame, tag.byteLength);
  return Object.freeze({ kind: "model-network-authority-binding", id: `m2authority.${sha256Digest(input).slice(7)}`, revision: 1 });
}

function operationCommandKey(
  idempotencyKey: string,
  stage: "prepare" | "prepare-attempt" | "mark-dispatched" | "mark-unknown" | "settle-attempt" | "fail-preparation",
): Digest {
  return canonicalDigest(
    "prologue-m2-model-call-operation-command-key-v1\0",
    Object.freeze([1, stage, idempotencyKey]),
  ) ?? reconcile();
}

function cancelKey(digest: Digest, operationRef: ExactRef<"operation">, attemptRef: ExactRef<"attempt">): string {
  const values = [digest, operationRef.id, attemptRef.id].map((value) => {
    const bytes = TEXT_ENCODER.encode(value); const frame = new Uint8Array(4 + bytes.byteLength);
    new DataView(frame.buffer).setUint32(0, bytes.byteLength, false); frame.set(bytes, 4); return frame;
  });
  const tag = TEXT_ENCODER.encode("prologue-m2-model-bound-cancel-v1\0");
  const length = tag.byteLength + values.reduce((sum, value) => sum + value.byteLength, 0);
  const input = new Uint8Array(length); let offset = 0; input.set(tag); offset += tag.byteLength;
  for (const value of values) { input.set(value, offset); offset += value.byteLength; }
  return `m2.bound-cancel.${sha256Digest(input).slice(7)}`;
}

function stableProviderCallId(operationId: string, attemptId: string): string {
  const operation = TEXT_ENCODER.encode(operationId);
  const attempt = TEXT_ENCODER.encode(attemptId);
  const input = new Uint8Array(operation.byteLength + 1 + attempt.byteLength);
  input.set(operation);
  input[operation.byteLength] = 0;
  input.set(attempt, operation.byteLength + 1);
  return `m2call.${sha256Digest(input).slice(7)}`;
}

function callOperation(
  operations: Captured<M2OperationSourceV1>,
  method: OperationMutationMethod,
  input: unknown,
  context: Readonly<{ sessionRef: ExactRef<"session">; operationId: string; attemptId?: string }>,
): Promise<M2OperationMutationFactV1> {
  return Promise.resolve(invoke(operations, method, input)).then((receipt) => {
    const fact = projectM2OperationMutationFactV1(receipt, Object.freeze({ method, ...context }));
    if (!fact) return reconcile();
    return fact;
  });
}

function attemptFrom(fact: M2OperationMutationFactV1): ExactRef<"attempt"> | undefined {
  return fact.disposition === "applied" ? fact.currentAttemptRef : fact.disposition === "replayed" ? fact.verifiedAttemptRef : fact.verifiedAttemptRef;
}

function closedBindingSnapshot(input: unknown): M2ModelNetworkAuthorityBindingInspectionResultV1 | undefined {
  const keys = ["schemaVersion", "kind", "authorityBindingRef", "authorityBindingDigest", "attemptRef", "sandboxLeaseRef", "policyReceiptRef", "originalPreparedEffectRef", "dispatchFenceRef", "dispatchFingerprint", "phase", "receiptDigest", "storeRevision"];
  const values = readClosed(input, keys);
  const authorityBindingRef = copyRef(values?.get("authorityBindingRef"), "model-network-authority-binding");
  const attemptRef = copyRef(values?.get("attemptRef"), "attempt");
  const sandboxLeaseRef = copyRef(values?.get("sandboxLeaseRef"), "sandbox-lease");
  const policyReceiptRef = copyRef(values?.get("policyReceiptRef"), "policy-receipt");
  const originalPreparedEffectRef = copyRef(values?.get("originalPreparedEffectRef"), "effect");
  const dispatchFenceRef = copyRef(values?.get("dispatchFenceRef"), "dispatch-fence");
  const phase = values?.get("phase"); const storeRevision = values?.get("storeRevision");
  if (!values || values.get("schemaVersion") !== 1 || values.get("kind") !== "binding" || !authorityBindingRef || !attemptRef || !sandboxLeaseRef || !policyReceiptRef || !originalPreparedEffectRef || !dispatchFenceRef ||
    !isDigest(values.get("authorityBindingDigest")) || !isDigest(values.get("dispatchFingerprint")) || !isDigest(values.get("receiptDigest")) ||
    !["bound", "claimed", "dispatching_ambiguous", "known_not_dispatched", "active", "terminal", "unknown"].includes(phase as string) ||
    typeof storeRevision !== "number" || !Number.isSafeInteger(storeRevision) || storeRevision < 1) return undefined;
  return Object.freeze({ schemaVersion: 1, kind: "binding", authorityBindingRef, authorityBindingDigest: values.get("authorityBindingDigest") as Digest, attemptRef, sandboxLeaseRef, policyReceiptRef, originalPreparedEffectRef, dispatchFenceRef, dispatchFingerprint: values.get("dispatchFingerprint") as Digest, phase: phase as M2ModelNetworkAuthorityBindingInspectionResultV1["phase"], receiptDigest: values.get("receiptDigest") as Digest, storeRevision });
}

function closedAuthority(input: unknown): M2ModelNetworkAuthorityPreparationResultV1 | undefined {
  const header = readClosed(input, ["schemaVersion", "kind", "sandboxLeaseRef", "policyReceiptRef", "authorityBindingRef", "authorityBindingDigest", "originalPreparedEffectRef", "currentEffectRef", "dispatchFenceRef", "dispatchFingerprint", "reasonCode", "targetFingerprint", "authorityDigest"], ["schemaVersion", "kind", "targetFingerprint", "authorityDigest"]);
  if (!header || header.get("schemaVersion") !== 1 || !isDigest(header.get("targetFingerprint")) || !isDigest(header.get("authorityDigest"))) return undefined;
  const kind = header.get("kind");
  if (kind === "authorized") {
    const root = readClosed(input, ["schemaVersion", "kind", "sandboxLeaseRef", "policyReceiptRef", "authorityBindingRef", "authorityBindingDigest", "originalPreparedEffectRef", "currentEffectRef", "dispatchFenceRef", "dispatchFingerprint", "targetFingerprint", "authorityDigest"]);
    if (!root) return undefined;
    if (root.size !== 12) return undefined;
    const sandboxLeaseRef = copyRef(root.get("sandboxLeaseRef"), "sandbox-lease"); const policyReceiptRef = copyRef(root.get("policyReceiptRef"), "policy-receipt");
    const authorityBindingRef = copyRef(root.get("authorityBindingRef"), "model-network-authority-binding"); const originalPreparedEffectRef = copyRef(root.get("originalPreparedEffectRef"), "effect");
    const currentEffectRef = copyRef(root.get("currentEffectRef"), "effect"); const dispatchFenceRef = copyRef(root.get("dispatchFenceRef"), "dispatch-fence");
    if (!sandboxLeaseRef || !policyReceiptRef || !authorityBindingRef || !originalPreparedEffectRef || !currentEffectRef || !dispatchFenceRef || !isDigest(root.get("authorityBindingDigest")) || !isDigest(root.get("dispatchFingerprint"))) return undefined;
    return Object.freeze({ schemaVersion: 1, kind, sandboxLeaseRef, policyReceiptRef, authorityBindingRef, authorityBindingDigest: root.get("authorityBindingDigest") as Digest, originalPreparedEffectRef, currentEffectRef, dispatchFenceRef, dispatchFingerprint: root.get("dispatchFingerprint") as Digest, targetFingerprint: root.get("targetFingerprint") as Digest, authorityDigest: root.get("authorityDigest") as Digest });
  }
  const variants: Record<string, readonly string[]> = { deny: ["HARD_DENY_MATCHED", "POLICY_RULE_DENY", "POLICY_DEFAULT_DENY", "POLICY_APPROVAL_DISABLED"], ask: ["POLICY_RULE_ASK"], unavailable: ["POLICY_RECEIPT_UNAVAILABLE", "SANDBOX_UNAVAILABLE", "EFFECT_UNAVAILABLE", "FENCE_UNAVAILABLE", "HOST_CAPABILITY_MISSING"], error: ["AUTHORITY_INPUT_INVALID", "AUTHORITY_RELATION_INVALID", "AUTHORITY_OUTCOME_UNKNOWN"] };
  const withReason = readClosed(input, ["schemaVersion", "kind", "reasonCode", "targetFingerprint", "authorityDigest"]);
  if (!withReason || typeof kind !== "string" || !variants[kind]?.includes(withReason.get("reasonCode") as string)) return undefined;
  return Object.freeze({ schemaVersion: 1, kind, reasonCode: withReason.get("reasonCode"), targetFingerprint: header.get("targetFingerprint"), authorityDigest: header.get("authorityDigest") }) as M2ModelNetworkAuthorityPreparationResultV1;
}

function closedRecovery(input: unknown): M2ModelNetworkAuthorityPreparedRecoveryResultV1 | undefined {
  const keys = ["schemaVersion", "kind", "attemptRef", "authorityBindingRef", "authorityBindingDigest", "sandboxLeaseRef", "policyReceiptRef", "originalPreparedEffectRef", "currentEffectRef", "dispatchFenceRef", "dispatchFingerprint", "receiptDigest", "storeRevision"];
  const values = readClosed(input, keys);
  if (!values || values.get("schemaVersion") !== 1 || values.get("kind") !== "bound_known_not_dispatched" || !isDigest(values.get("authorityBindingDigest")) || !isDigest(values.get("dispatchFingerprint")) || !isDigest(values.get("receiptDigest")) ||
    typeof values.get("storeRevision") !== "number" || !Number.isSafeInteger(values.get("storeRevision")) || (values.get("storeRevision") as number) < 1) return undefined;
  const attemptRef = copyRef(values.get("attemptRef"), "attempt"); const authorityBindingRef = copyRef(values.get("authorityBindingRef"), "model-network-authority-binding");
  const sandboxLeaseRef = copyRef(values.get("sandboxLeaseRef"), "sandbox-lease"); const policyReceiptRef = copyRef(values.get("policyReceiptRef"), "policy-receipt");
  const originalPreparedEffectRef = copyRef(values.get("originalPreparedEffectRef"), "effect"); const currentEffectRef = copyRef(values.get("currentEffectRef"), "effect"); const dispatchFenceRef = copyRef(values.get("dispatchFenceRef"), "dispatch-fence");
  if (!attemptRef || !authorityBindingRef || !sandboxLeaseRef || !policyReceiptRef || !originalPreparedEffectRef || !currentEffectRef || !dispatchFenceRef) return undefined;
  return Object.freeze({ schemaVersion: 1, kind: "bound_known_not_dispatched", attemptRef, authorityBindingRef, authorityBindingDigest: values.get("authorityBindingDigest") as Digest, sandboxLeaseRef, policyReceiptRef, originalPreparedEffectRef, currentEffectRef, dispatchFenceRef, dispatchFingerprint: values.get("dispatchFingerprint") as Digest, receiptDigest: values.get("receiptDigest") as Digest, storeRevision: values.get("storeRevision") as number });
}

function closedCompletion(input: unknown): M2ModelNetworkAuthorityCompletionResultV1 | undefined {
  const first = readClosed(input, ["schemaVersion", "kind", "outcome", "currentEffectRef", "effectReceiptRef", "storeRevision", "reasonCode"], ["schemaVersion", "kind"]);
  if (!first || first.get("schemaVersion") !== 1) return undefined;
  if (first.get("kind") === "settled") {
    const values = readClosed(input, ["schemaVersion", "kind", "outcome", "currentEffectRef", "effectReceiptRef", "storeRevision"]);
    const currentEffectRef = copyRef(values?.get("currentEffectRef"), "effect"); const effectReceiptRef = copyRef(values?.get("effectReceiptRef"), "effect-receipt");
    if (!values || (values.get("outcome") !== "succeeded" && values.get("outcome") !== "failed") || !currentEffectRef || !effectReceiptRef || typeof values.get("storeRevision") !== "number" || !Number.isSafeInteger(values.get("storeRevision"))) return undefined;
    return Object.freeze({ schemaVersion: 1, kind: "settled", outcome: values.get("outcome") as "succeeded" | "failed", currentEffectRef, effectReceiptRef, storeRevision: values.get("storeRevision") as number });
  }
  if (first.get("kind") === "reconciliation_required") {
    const values = readClosed(input, ["schemaVersion", "kind", "currentEffectRef", "storeRevision"]); const currentEffectRef = copyRef(values?.get("currentEffectRef"), "effect");
    if (!values || !currentEffectRef || typeof values.get("storeRevision") !== "number" || !Number.isSafeInteger(values.get("storeRevision"))) return undefined;
    return Object.freeze({ schemaVersion: 1, kind: "reconciliation_required", currentEffectRef, storeRevision: values.get("storeRevision") as number });
  }
  const error = readClosed(input, ["schemaVersion", "kind", "reasonCode"]);
  if (!error || error.get("kind") !== "error" || (error.get("reasonCode") !== "LIFECYCLE_RELATION_INVALID" && error.get("reasonCode") !== "LIFECYCLE_OUTCOME_UNKNOWN")) return undefined;
  return Object.freeze({ schemaVersion: 1, kind: "error", reasonCode: error.get("reasonCode") as "LIFECYCLE_RELATION_INVALID" | "LIFECYCLE_OUTCOME_UNKNOWN" });
}

function closedResultResourceReceipt(
  input: unknown,
  expected: Readonly<{ artifactFingerprint: Digest; contentDigest: Digest; byteLength: number }>,
): Readonly<{ resourceRef: ExactRef<"result-resource"> }> | undefined {
  const values = readClosed(input, ["schemaVersion", "resourceRef", "artifactFingerprint", "contentDigest", "byteLength"]);
  const resourceRef = copyRef(values?.get("resourceRef"), "result-resource");
  return values && values.get("schemaVersion") === 1 && resourceRef && isDigest(values.get("artifactFingerprint")) && isDigest(values.get("contentDigest"))
    && values.get("artifactFingerprint") === expected.artifactFingerprint
    && values.get("contentDigest") === expected.contentDigest
    && values.get("byteLength") === expected.byteLength
    ? Object.freeze({ resourceRef }) : undefined;
}

function closedUsageReceipt(
  input: unknown,
  expected: Readonly<{
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    terminalFingerprint: Digest;
    resolutionReceiptDigest: Digest;
    frozenBundleRef: ExactRef<"frozen-resource-bundle">;
    frozenBundleReceiptDigest: Digest;
    modelRef: ExactRef<"model">;
    modelFingerprint: Digest;
    providerId: string;
    adapterRef: ExactRef<"provider-adapter">;
    adapterDescriptorDigest: Digest;
  }>,
): Readonly<{ ref: ExactRef<"usage-receipt">; receiptDigest: Digest }> | undefined {
  try {
    const receipt = validateUsageReceiptV2(input);
    if (!sameRef(receipt.operationRef, expected.operationRef) || !sameRef(receipt.attemptRef, expected.attemptRef)
      || receipt.terminalFingerprint !== expected.terminalFingerprint
      || receipt.resolutionReceiptDigest !== expected.resolutionReceiptDigest
      || !sameRef(receipt.frozenBundleRef, expected.frozenBundleRef)
      || receipt.frozenBundleReceiptDigest !== expected.frozenBundleReceiptDigest
      || !sameRef(receipt.modelRef, expected.modelRef)
      || receipt.modelFingerprint !== expected.modelFingerprint
      || receipt.providerId !== expected.providerId
      || !sameRef(receipt.adapterRef, expected.adapterRef)
      || receipt.adapterDescriptorDigest !== expected.adapterDescriptorDigest) return undefined;
    return Object.freeze({ ref: receipt.ref, receiptDigest: receipt.receiptDigest });
  } catch { return undefined; }
}

function closedNetworkPreparation(
  input: unknown,
  expected: Readonly<{
    attemptRef: ExactRef<"attempt">;
    routeKey: string;
    routeProfileRef: ExactRef<"model-network-route-profile">;
    networkRequestDigest: Digest;
    guardDigest: Digest;
    receiptDigest: Digest;
  }>,
): Readonly<{ ref: ExactRef<"model-network-preparation"> }> | undefined {
  const values = readClosed(input, ["schemaVersion", "status", "ref", "attemptRef", "routeKey", "routeProfileRef", "networkRequestDigest", "guardDigest", "receiptDigest"]);
  const ref = copyRef(values?.get("ref"), "model-network-preparation");
  const attemptRef = copyRef(values?.get("attemptRef"), "attempt");
  const routeProfileRef = copyRef(values?.get("routeProfileRef"), "model-network-route-profile");
  return values && values.get("schemaVersion") === 1 && values.get("status") === "prepared" && ref
    && sameRef(attemptRef, expected.attemptRef) && values.get("routeKey") === expected.routeKey
    && sameRef(routeProfileRef, expected.routeProfileRef) && values.get("networkRequestDigest") === expected.networkRequestDigest
    && values.get("guardDigest") === expected.guardDigest && values.get("receiptDigest") === expected.receiptDigest
    ? Object.freeze({ ref }) : undefined;
}

async function inspectLineage(
  binding: BindingPayload,
  originalPreparedEffectRef: ExactRef<"effect">,
  sessionRef: ExactRef<"session">,
  operationRef: ExactRef<"operation">,
  expectedAuthority?: Readonly<{ policyReceiptRef: ExactRef<"policy-receipt">; dispatchFenceRef: ExactRef<"dispatch-fence"> }>,
): Promise<ExactRef<"effect">> {
  const raw = await Promise.resolve(invoke(binding.effectLineage, "inspectCurrent", Object.freeze({ schemaVersion: 1, originalPreparedEffectRef })));
  const outer = readClosed(raw, ["status", "value"], ["status"]);
  if (!outer || outer.get("status") !== "ok" || !outer.has("value")) return reconcile();
  const value = readClosed(outer.get("value"), ["schemaVersion", "originalPreparedEffectRef", "currentEffectRef", "state", "sessionRef", "operationRef", "inputHash", "policyReceiptRef", "fenceRef", "terminalReceiptRef", "storeRevision"], ["schemaVersion", "originalPreparedEffectRef", "currentEffectRef", "state", "sessionRef", "operationRef", "inputHash", "storeRevision"]);
  if (!value) return reconcile();
  const original = copyRef(value.get("originalPreparedEffectRef"), "effect"); const current = copyRef(value.get("currentEffectRef"), "effect");
  const projectedSession = copyRef(value.get("sessionRef"), "session"); const projectedOperation = copyRef(value.get("operationRef"), "operation");
  const state = value.get("state"); const states = ["prepared", "awaiting-approval", "authorized", "dispatching", "succeeded", "failed", "reconciliation-required", "cancelled", "denied"] as const;
  const hasPolicyRef = value.has("policyReceiptRef"); const hasFenceRef = value.has("fenceRef"); const hasTerminalRef = value.has("terminalReceiptRef");
  const policyRef = hasPolicyRef ? copyRef(value.get("policyReceiptRef"), "policy-receipt") : undefined;
  const fenceRef = hasFenceRef ? copyRef(value.get("fenceRef"), "dispatch-fence") : undefined;
  const terminalRef = hasTerminalRef ? copyRef(value.get("terminalReceiptRef"), "effect-receipt") : undefined;
  const storeRevision = value.get("storeRevision");
  if (value.get("schemaVersion") !== 1 || !original || original.revision !== 1 || !current || !projectedSession || !projectedOperation ||
    !states.includes(state as typeof states[number]) || !sameRef(original, originalPreparedEffectRef) || original.id !== current.id || !sameRef(projectedSession, sessionRef) || !sameRef(projectedOperation, operationRef) ||
    !isDigest(value.get("inputHash")) || typeof storeRevision !== "number" || !Number.isSafeInteger(storeRevision) || storeRevision < 1 ||
    (hasPolicyRef && !policyRef) || (hasFenceRef && !fenceRef) || (hasTerminalRef && !terminalRef)
    || (expectedAuthority && ((policyRef !== undefined && !sameRef(policyRef, expectedAuthority.policyReceiptRef))
      || (fenceRef !== undefined && !sameRef(fenceRef, expectedAuthority.dispatchFenceRef))))) return reconcile();
  return current;
}

function toBase64(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index]!; const b = bytes[index + 1]; const c = bytes[index + 2];
    output += alphabet[a >> 2];
    output += alphabet[((a & 3) << 4) | ((b ?? 0) >> 4)];
    output += b === undefined ? "=" : alphabet[((b & 15) << 2) | ((c ?? 0) >> 6)];
    output += c === undefined ? "=" : alphabet[c & 63];
  }
  return output;
}

function reconTerminal(
  operationRef: ExactRef<"operation">,
  attemptRef: ExactRef<"attempt">,
  stage: M2ModelCallReconciliationStageV1,
  preparationRef?: ExactRef<"model-network-preparation">,
  dispatchReceiptRef?: ExactRef<"model-network-dispatch">,
  resultResourceRefs: readonly ExactRef<"result-resource">[] = Object.freeze([]),
  usageReceiptRefs: readonly ExactRef<"usage-receipt">[] = Object.freeze([]),
): M2ModelCallTerminalV1 {
  resultResourceRefs = Object.freeze([...resultResourceRefs]); usageReceiptRefs = Object.freeze([...usageReceiptRefs]);
  const receiptDigest = computeM2ModelCallTerminalDigestV1(Object.freeze([1, "reconciliation_required", operationRef, attemptRef, stage, Object.freeze([preparationRef ?? null, dispatchReceiptRef ?? null, resultResourceRefs, usageReceiptRefs])])) ?? reconcile();
  return Object.freeze({ schemaVersion: 1, kind: "reconciliation_required", operationRef, attemptRef, stage, inspectRefs: Object.freeze({ ...(preparationRef ? { networkPreparationRef: preparationRef } : {}), ...(dispatchReceiptRef ? { dispatchReceiptRef } : {}), resultResourceRefs, usageReceiptRefs }), receiptDigest });
}

function failedTerminal(
  operationRef: ExactRef<"operation">,
  attemptRef: ExactRef<"attempt">,
  code: M2ModelCallFailureCodeV1,
  resultResourceRefs: readonly ExactRef<"result-resource">[] = Object.freeze([]),
  usageReceiptRefs: readonly ExactRef<"usage-receipt">[] = Object.freeze([]),
): M2ModelCallTerminalV1 {
  resultResourceRefs = Object.freeze([...resultResourceRefs]); usageReceiptRefs = Object.freeze([...usageReceiptRefs]);
  const receiptDigest = computeM2ModelCallTerminalDigestV1(Object.freeze([1, "failed", operationRef, attemptRef, code, resultResourceRefs, usageReceiptRefs])) ?? reconcile();
  return Object.freeze({ schemaVersion: 1, kind: "failed", operationRef, attemptRef, code, resultResourceRefs, usageReceiptRefs, receiptDigest });
}

function cancelledTerminal(
  operationRef: ExactRef<"operation">,
  attemptRef: ExactRef<"attempt">,
  code: "MODEL_CANCELLED" | "MODEL_TIMEOUT",
  resultResourceRefs: readonly ExactRef<"result-resource">[] = Object.freeze([]),
  usageReceiptRefs: readonly ExactRef<"usage-receipt">[] = Object.freeze([]),
): M2ModelCallTerminalV1 {
  resultResourceRefs = Object.freeze([...resultResourceRefs]); usageReceiptRefs = Object.freeze([...usageReceiptRefs]);
  const receiptDigest = computeM2ModelCallTerminalDigestV1(Object.freeze([1, "cancelled", operationRef, attemptRef, code, resultResourceRefs, usageReceiptRefs])) ?? reconcile();
  return Object.freeze({ schemaVersion: 1, kind: "cancelled", operationRef, attemptRef, code, resultResourceRefs, usageReceiptRefs, receiptDigest });
}

function copyDense<T>(input: unknown, copy: (value: unknown) => T | undefined): readonly T[] | undefined {
  if (!Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Array.prototype || Reflect.ownKeys(input).length !== input.length + 1) return undefined;
    const result: T[] = [];
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Reflect.getOwnPropertyDescriptor(input, String(index));
      if (!isData(descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) return undefined;
      const value = copy(descriptor.value);
      if (value === undefined) return undefined;
      result.push(value);
    }
    return Object.freeze(result);
  } catch { return undefined; }
}

function copyDenseUniqueRefs<K extends string>(input: unknown, kind: K): readonly ExactRef<K>[] | undefined {
  const refs = copyDense(input, (value) => copyRef(value, kind));
  if (!refs || refs.length > 64) return undefined;
  const seen = new Set<string>();
  for (const ref of refs) {
    const key = `${ref.kind}\0${ref.id}\0${ref.revision}`;
    if (seen.has(key)) return undefined;
    seen.add(key);
  }
  return refs;
}

function copyDenseUsageDigests(input: unknown): readonly Digest[] | undefined {
  const digests = copyDense(input, (value) => isDigest(value) ? value : undefined);
  return digests && digests.length <= 64 ? digests : undefined;
}

function closedTerminalReplay(
  input: unknown,
  expectedOperationRef: ExactRef<"operation">,
  expectedAttemptRef: ExactRef<"attempt">,
): M2ModelCallTerminalV1 | undefined {
  const header = readClosed(
    input,
    ["state", "operationRef", "attemptRef", "terminalFingerprint", "terminalResultRef", "errorCode", "causeRef", "reasonCode", "usageReceiptRefs", "usageReceiptDigests", "resultResourceRefs"],
    ["state", "operationRef", "attemptRef", "terminalFingerprint", "usageReceiptRefs", "usageReceiptDigests", "resultResourceRefs"],
  );
  const operationRef = copyRef(header?.get("operationRef"), "operation");
  const attemptRef = copyRef(header?.get("attemptRef"), "attempt");
  const usageReceiptRefs = copyDenseUniqueRefs(header?.get("usageReceiptRefs"), "usage-receipt");
  const usageReceiptDigests = copyDenseUsageDigests(header?.get("usageReceiptDigests"));
  const resultResourceRefs = copyDenseUniqueRefs(header?.get("resultResourceRefs"), "result-resource");
  if (!header || !operationRef || !attemptRef || !sameRef(operationRef, expectedOperationRef) || !sameRef(attemptRef, expectedAttemptRef)
    || !isDigest(header.get("terminalFingerprint")) || !usageReceiptRefs || !usageReceiptDigests || !resultResourceRefs
    || usageReceiptRefs.length !== usageReceiptDigests.length) return undefined;
  if (header.get("state") === "completed") {
    const exact = readClosed(input, ["state", "operationRef", "attemptRef", "terminalFingerprint", "terminalResultRef", "usageReceiptRefs", "usageReceiptDigests", "resultResourceRefs"]);
    const terminalResultRef = copyRef(exact?.get("terminalResultRef"), "result-resource");
    if (!exact || !terminalResultRef || resultResourceRefs.length !== 1 || !sameRef(resultResourceRefs[0], terminalResultRef)
      || usageReceiptRefs.length !== 1 || usageReceiptDigests.length !== 1) return undefined;
    const receiptDigest = computeM2ModelCallTerminalDigestV1(Object.freeze([1, "completed", operationRef, attemptRef, terminalResultRef, usageReceiptRefs[0]]));
    return receiptDigest ? Object.freeze({ schemaVersion: 1, kind: "completed", operationRef, attemptRef, resultResourceRef: terminalResultRef, usageReceiptRef: usageReceiptRefs[0]!, receiptDigest }) : undefined;
  }
  if (header.get("state") === "failed") {
    const exact = readClosed(input, ["state", "operationRef", "attemptRef", "terminalFingerprint", "errorCode", "causeRef", "usageReceiptRefs", "usageReceiptDigests", "resultResourceRefs"], ["state", "operationRef", "attemptRef", "terminalFingerprint", "errorCode", "usageReceiptRefs", "usageReceiptDigests", "resultResourceRefs"]);
    const code = exact?.get("errorCode");
    const causeRef = exact?.get("causeRef");
    if (!exact || typeof code !== "string" || !TERMINAL_FAILURE_CODES.has(code as M2ModelCallFailureCodeV1)
      || (exact.has("causeRef") && (typeof causeRef !== "string" || TEXT_ENCODER.encode(causeRef).byteLength > 256))) return undefined;
    return failedTerminal(operationRef, attemptRef, code as M2ModelCallFailureCodeV1, resultResourceRefs, usageReceiptRefs);
  }
  if (header.get("state") === "cancelled") {
    const exact = readClosed(input, ["state", "operationRef", "attemptRef", "terminalFingerprint", "reasonCode", "usageReceiptRefs", "usageReceiptDigests", "resultResourceRefs"], ["state", "operationRef", "attemptRef", "terminalFingerprint", "reasonCode", "usageReceiptRefs", "usageReceiptDigests", "resultResourceRefs"]);
    const reasonCode = exact?.get("reasonCode");
    if (!exact || (reasonCode !== "MODEL_TIMEOUT" && reasonCode !== "MODEL_CANCELLED" && reasonCode !== "model-authority-bound-not-dispatched")) return undefined;
    return cancelledTerminal(operationRef, attemptRef, reasonCode === "MODEL_TIMEOUT" ? "MODEL_TIMEOUT" : "MODEL_CANCELLED", resultResourceRefs, usageReceiptRefs);
  }
  return undefined;
}

function copySelection(input: unknown): M2ModelCallStartInputV1["selection"] | undefined {
  const header = readClosed(input, ["kind", "modelRef", "purpose"], ["kind"]);
  if (!header) return undefined;
  if (header.get("kind") === "exact") {
    const values = readClosed(input, ["kind", "modelRef"]); const modelRef = copyRef(values?.get("modelRef"), "model");
    return values && modelRef ? Object.freeze({ kind: "exact" as const, modelRef }) : undefined;
  }
  const values = readClosed(input, ["kind", "purpose"]); const purpose = values?.get("purpose");
  return values && values.get("kind") === "purpose" && isSafeId(purpose)
    ? Object.freeze({ kind: "purpose" as const, purpose }) : undefined;
}

function copyRequirement(input: unknown): M2ModelCallStartInputV1["requiredCapabilities"] | undefined {
  const values = readClosed(input, ["schemaVersion", "input", "toolCalls", "nativeStructuredOutput", "reasoning", "minInputTokens", "minOutputTokens", "options"], ["schemaVersion", "input", "toolCalls", "nativeStructuredOutput", "reasoning", "options"]);
  const rawInput = copyDense(values?.get("input"), (value) => value === "text" || value === "image" ? value : undefined);
  const options = readClosed(values?.get("options"), ["temperature", "topP", "stopSequenceCount", "maxStopSequenceUtf8Bytes", "seed", "toolChoice", "parallelToolCalls", "reasoningEffort"], ["seed", "parallelToolCalls"]);
  if (!values || values.get("schemaVersion") !== 1 || !rawInput || rawInput.length < 1 || new Set(rawInput).size !== rawInput.length
    || typeof values.get("toolCalls") !== "boolean" || typeof values.get("nativeStructuredOutput") !== "boolean"
    || !["none", "optional", "required"].includes(values.get("reasoning") as string) || !options
    || typeof options.get("seed") !== "boolean" || typeof options.get("parallelToolCalls") !== "boolean") return undefined;
  const positive = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
  if ((values.has("minInputTokens") && !positive(values.get("minInputTokens"))) || (values.has("minOutputTokens") && !positive(values.get("minOutputTokens")))
    || (options.has("temperature") && (typeof options.get("temperature") !== "number" || !Number.isFinite(options.get("temperature")) || (options.get("temperature") as number) < 0 || (options.get("temperature") as number) > 2))
    || (options.has("topP") && (typeof options.get("topP") !== "number" || !Number.isFinite(options.get("topP")) || (options.get("topP") as number) < 0 || (options.get("topP") as number) > 1))
    || (options.has("stopSequenceCount") !== options.has("maxStopSequenceUtf8Bytes"))
    || (options.has("stopSequenceCount") && (!positive(options.get("stopSequenceCount")) || !positive(options.get("maxStopSequenceUtf8Bytes"))))
    || (options.has("toolChoice") && !["auto", "none", "required", "exact_tool"].includes(options.get("toolChoice") as string))
    || (options.has("reasoningEffort") && !["minimal", "low", "medium", "high", "xhigh"].includes(options.get("reasoningEffort") as string))) return undefined;
  const copiedOptions = Object.freeze({
    ...(options.has("temperature") ? { temperature: options.get("temperature") as number } : {}),
    ...(options.has("topP") ? { topP: options.get("topP") as number } : {}),
    ...(options.has("stopSequenceCount") ? { stopSequenceCount: options.get("stopSequenceCount") as number, maxStopSequenceUtf8Bytes: options.get("maxStopSequenceUtf8Bytes") as number } : {}),
    seed: options.get("seed") as boolean,
    ...(options.has("toolChoice") ? { toolChoice: options.get("toolChoice") as "auto" | "none" | "required" | "exact_tool" } : {}),
    parallelToolCalls: options.get("parallelToolCalls") as boolean,
    ...(options.has("reasoningEffort") ? { reasoningEffort: options.get("reasoningEffort") as "minimal" | "low" | "medium" | "high" | "xhigh" } : {}),
  });
  return Object.freeze({ schemaVersion: 1, input: rawInput, toolCalls: values.get("toolCalls") as boolean, nativeStructuredOutput: values.get("nativeStructuredOutput") as boolean, reasoning: values.get("reasoning") as "none" | "optional" | "required", ...(values.has("minInputTokens") ? { minInputTokens: values.get("minInputTokens") as number } : {}), ...(values.has("minOutputTokens") ? { minOutputTokens: values.get("minOutputTokens") as number } : {}), options: copiedOptions });
}

function copyMessagePart(input: unknown): ModelMessageInputV1["parts"][number] | undefined {
  const header = readClosed(input, ["kind", "text", "ref", "toolCallId", "name", "argumentsText", "resourceRef"], ["kind"]);
  if (!header) return undefined;
  const kind = header.get("kind");
  if (kind === "text") { const values = readClosed(input, ["kind", "text"]); return values && typeof values.get("text") === "string" ? Object.freeze({ kind, text: values.get("text") as string }) : undefined; }
  if (kind === "resource") { const values = readClosed(input, ["kind", "ref"]); const ref = copyRef(values?.get("ref"), "result-resource"); return values && ref ? Object.freeze({ kind, ref }) : undefined; }
  if (kind === "tool_call") { const values = readClosed(input, ["kind", "toolCallId", "name", "argumentsText"]); return values && isSafeId(values.get("toolCallId")) && isSafeId(values.get("name")) && typeof values.get("argumentsText") === "string" ? Object.freeze({ kind, toolCallId: values.get("toolCallId") as string, name: values.get("name") as string, argumentsText: values.get("argumentsText") as string }) : undefined; }
  if (kind !== "tool_result") return undefined;
  const values = readClosed(input, ["kind", "toolCallId", "text", "resourceRef"], ["kind", "toolCallId"]);
  const resourceRef = values?.has("resourceRef") ? copyRef(values.get("resourceRef"), "result-resource") : undefined;
  if (!values || !isSafeId(values.get("toolCallId")) || (values.has("text") && typeof values.get("text") !== "string") || (values.has("resourceRef") && !resourceRef) || (!values.has("text") && !resourceRef)) return undefined;
  return Object.freeze({ kind, toolCallId: values.get("toolCallId") as string, ...(values.has("text") ? { text: values.get("text") as string } : {}), ...(resourceRef ? { resourceRef } : {}) });
}

function copyMessage(input: unknown): ModelMessageInputV1 | undefined {
  const values = readClosed(input, ["role", "parts"]); const role = values?.get("role");
  const parts = copyDense(values?.get("parts"), copyMessagePart);
  if (!values || !parts || !["system", "user", "assistant", "tool"].includes(role as string)) return undefined;
  const valid = parts.every((part) => role === "system" ? part.kind === "text" : role === "user" ? part.kind === "text" || part.kind === "resource" : role === "assistant" ? part.kind === "text" || part.kind === "tool_call" : part.kind === "tool_result");
  return valid ? Object.freeze({ role, parts }) as ModelMessageInputV1 : undefined;
}

function copyOptions(input: unknown): ModelCallOptionsV1 | undefined {
  const values = readClosed(input, ["maxOutputTokens", "temperature", "topP", "stopSequences", "seed", "toolChoice", "parallelToolCalls", "reasoningEffort"], []);
  if (!values) return undefined;
  const finite = (value: unknown, min: number, max: number): value is number => typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
  const integer = (value: unknown, min: number, max: number): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
  const stopSequences = values.has("stopSequences") ? copyDense(values.get("stopSequences"), (value) => typeof value === "string" && value.length > 0 ? value : undefined) : undefined;
  let toolChoice: ModelCallOptionsV1["toolChoice"];
  if (values.has("toolChoice")) {
    const choice = readClosed(values.get("toolChoice"), ["kind", "toolRef"], ["kind"]); const kind = choice?.get("kind");
    if (!choice) return undefined;
    if (kind === "exact_tool") { const exact = readClosed(values.get("toolChoice"), ["kind", "toolRef"]); const toolRef = copyRef(exact?.get("toolRef"), "tool"); if (!exact || !toolRef) return undefined; toolChoice = Object.freeze({ kind, toolRef }); }
    else { const simple = readClosed(values.get("toolChoice"), ["kind"]); if (!simple || !["auto", "none", "required"].includes(kind as string)) return undefined; toolChoice = Object.freeze({ kind: kind as "auto" | "none" | "required" }); }
  }
  const stopBytes = stopSequences?.map((value) => TEXT_ENCODER.encode(value).byteLength);
  if ((values.has("maxOutputTokens") && !integer(values.get("maxOutputTokens"), 1, 2147483647))
    || (values.has("temperature") && !finite(values.get("temperature"), 0, 2)) || (values.has("topP") && !finite(values.get("topP"), 0, 1))
    || (values.has("stopSequences") && (!stopSequences || stopSequences.length < 1 || stopSequences.length > 64 || !stopBytes || stopBytes.some((size) => size > 1024) || stopBytes.reduce((sum, size) => sum + size, 0) > 16384))
    || (values.has("seed") && (!integer(values.get("seed"), -2147483648, 2147483647) || Object.is(values.get("seed"), -0)))
    || (values.has("parallelToolCalls") && typeof values.get("parallelToolCalls") !== "boolean")
    || (values.has("reasoningEffort") && !["minimal", "low", "medium", "high", "xhigh"].includes(values.get("reasoningEffort") as string))) return undefined;
  return Object.freeze({ ...(values.has("maxOutputTokens") ? { maxOutputTokens: values.get("maxOutputTokens") as number } : {}), ...(values.has("temperature") ? { temperature: values.get("temperature") as number } : {}), ...(values.has("topP") ? { topP: values.get("topP") as number } : {}), ...(stopSequences ? { stopSequences } : {}), ...(values.has("seed") ? { seed: values.get("seed") as number } : {}), ...(toolChoice ? { toolChoice } : {}), ...(values.has("parallelToolCalls") ? { parallelToolCalls: values.get("parallelToolCalls") as boolean } : {}), ...(values.has("reasoningEffort") ? { reasoningEffort: values.get("reasoningEffort") as "minimal" | "low" | "medium" | "high" | "xhigh" } : {}) });
}

function copyStructuredMode(input: unknown): StructuredMode | undefined {
  const header = readClosed(input, ["kind", "outputContract"], ["kind"]); const kind = header?.get("kind");
  if (!header) return undefined;
  if (kind === "none") return readClosed(input, ["kind"]) ? Object.freeze({ kind }) : undefined;
  const values = readClosed(input, ["kind", "outputContract"]); const outputContract = copyRef(values?.get("outputContract"), "contract");
  return values && outputContract && (kind === "native_required" || kind === "validated_json") ? Object.freeze({ kind, outputContract }) : undefined;
}

function copyFrozenTools(input: unknown): M2ModelCallStartInputV1["frozenTools"] | undefined {
  const root = readClosed(input, ["bundle", "tools"]); const bundleValues = readClosed(root?.get("bundle"), ["schemaVersion", "bundleRef", "receiptDigest", "capabilityContextDigest", "entries"]);
  const bundleRef = copyRef(bundleValues?.get("bundleRef"), "frozen-resource-bundle");
  const entries = copyDense(bundleValues?.get("entries"), (entry) => {
    const values = readClosed(entry, ["ref", "revision", "name", "description", "inputSchemaFingerprint", "outputSchemaFingerprint", "snapshotDigest", "useDigest"]); const ref = copyRef(values?.get("ref"), "tool");
    if (!values || !ref || values.get("revision") !== ref.revision || typeof values.get("name") !== "string" || typeof values.get("description") !== "string" || ![values.get("inputSchemaFingerprint"), values.get("outputSchemaFingerprint"), values.get("snapshotDigest"), values.get("useDigest")].every(isDigest)) return undefined;
    return Object.freeze({ ref, revision: ref.revision, name: values.get("name") as string, description: values.get("description") as string, inputSchemaFingerprint: values.get("inputSchemaFingerprint") as Digest, outputSchemaFingerprint: values.get("outputSchemaFingerprint") as Digest, snapshotDigest: values.get("snapshotDigest") as Digest, useDigest: values.get("useDigest") as Digest });
  });
  const tools = copyDense(root?.get("tools"), (tool) => { const values = readClosed(tool, ["ref", "name", "description", "inputSchemaFingerprint", "outputSchemaFingerprint"]); const ref = copyRef(values?.get("ref"), "tool"); return values && ref && typeof values.get("name") === "string" && typeof values.get("description") === "string" && isDigest(values.get("inputSchemaFingerprint")) && isDigest(values.get("outputSchemaFingerprint")) ? Object.freeze({ ref, name: values.get("name") as string, description: values.get("description") as string, inputSchemaFingerprint: values.get("inputSchemaFingerprint") as Digest, outputSchemaFingerprint: values.get("outputSchemaFingerprint") as Digest }) : undefined; });
  if (!root || !bundleValues || bundleValues.get("schemaVersion") !== 1 || !bundleRef || !isDigest(bundleValues.get("receiptDigest")) || !isDigest(bundleValues.get("capabilityContextDigest")) || !entries || !tools) return undefined;
  const bundle = Object.freeze({ schemaVersion: 1 as const, bundleRef, receiptDigest: bundleValues.get("receiptDigest") as Digest, capabilityContextDigest: bundleValues.get("capabilityContextDigest") as Digest, entries });
  try { projectFrozenModelToolsForCallV1(Object.freeze({ bundle, tools })); } catch { return undefined; }
  return Object.freeze({ bundle, tools });
}

function isRealAbortSignal(input: unknown): input is AbortSignal {
  if (typeof AbortSignal === "undefined" || typeof input !== "object" || input === null) return false;
  try {
    if (Object.getPrototypeOf(input) !== AbortSignal.prototype) return false;
    const getter = Reflect.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")?.get;
    return typeof getter === "function" && typeof Reflect.apply(getter, input, []) === "boolean";
  } catch { return false; }
}

function copyToolSchemaResolution(input: unknown, expected: NonNullable<M2ModelCallStartInputV1["frozenTools"]>): M2FrozenToolSchemaResolutionResultV1 | undefined {
  const values = readClosed(input, ["schemaVersion", "bundleRef", "receiptDigest", "capabilityContextDigest", "toolDefinitions"]);
  const bundleRef = copyRef(values?.get("bundleRef"), "frozen-resource-bundle");
  const definitions = copyDense(values?.get("toolDefinitions"), (definition) => {
    const row = readClosed(definition, ["toolRef", "name", "description", "inputSchema", "inputSchemaFingerprint", "outputSchemaFingerprint", "snapshotDigest", "useDigest"]);
    const toolRef = copyRef(row?.get("toolRef"), "tool");
    const schema = validateCompiledJsonSchemaOutputV1(row?.get("inputSchema"));
    if (!row || !toolRef || typeof row.get("name") !== "string" || typeof row.get("description") !== "string"
      || schema.status !== "valid" || ![row.get("inputSchemaFingerprint"), row.get("outputSchemaFingerprint"), row.get("snapshotDigest"), row.get("useDigest")].every(isDigest)
      || schema.schema.schemaFingerprint !== row.get("inputSchemaFingerprint")) return undefined;
    return Object.freeze({ toolRef, name: row.get("name") as string, description: row.get("description") as string, inputSchema: schema.schema, inputSchemaFingerprint: row.get("inputSchemaFingerprint") as Digest, outputSchemaFingerprint: row.get("outputSchemaFingerprint") as Digest, snapshotDigest: row.get("snapshotDigest") as Digest, useDigest: row.get("useDigest") as Digest });
  });
  if (!values || values.get("schemaVersion") !== 1 || !bundleRef || !definitions || definitions.length !== expected.tools.length
    || !sameRef(bundleRef, expected.bundle.bundleRef) || values.get("receiptDigest") !== expected.bundle.receiptDigest
    || values.get("capabilityContextDigest") !== expected.bundle.capabilityContextDigest) return undefined;
  for (let index = 0; index < definitions.length; index += 1) {
    const definition = definitions[index]!; const tool = expected.tools[index]!; const entry = expected.bundle.entries[index]!;
    if (!sameRef(definition.toolRef, tool.ref) || !sameRef(definition.toolRef, entry.ref) || definition.name !== tool.name || definition.name !== entry.name
      || definition.description !== tool.description || definition.description !== entry.description || definition.inputSchemaFingerprint !== tool.inputSchemaFingerprint
      || definition.inputSchemaFingerprint !== entry.inputSchemaFingerprint || definition.outputSchemaFingerprint !== tool.outputSchemaFingerprint
      || definition.outputSchemaFingerprint !== entry.outputSchemaFingerprint || definition.snapshotDigest !== entry.snapshotDigest || definition.useDigest !== entry.useDigest) return undefined;
  }
  return Object.freeze({ schemaVersion: 1, bundleRef, receiptDigest: values.get("receiptDigest") as Digest, capabilityContextDigest: values.get("capabilityContextDigest") as Digest, toolDefinitions: definitions });
}

function copyContractSchemaResolution(input: unknown, expected: ExactRef<"contract">): M2StructuredOutputContractResolutionResultV1 | undefined {
  const values = readClosed(input, ["schemaVersion", "outputContract", "compiledSchema", "schemaFingerprint", "definitionFingerprint"]);
  const outputContract = copyRef(values?.get("outputContract"), "contract");
  const schema = validateCompiledJsonSchemaOutputV1(values?.get("compiledSchema"));
  if (!values || values.get("schemaVersion") !== 1 || !sameRef(outputContract, expected) || schema.status !== "valid"
    || values.get("schemaFingerprint") !== schema.schema.schemaFingerprint || !isDigest(values.get("definitionFingerprint"))) return undefined;
  return Object.freeze({ schemaVersion: 1, outputContract: outputContract!, compiledSchema: schema.schema, schemaFingerprint: values.get("schemaFingerprint") as Digest, definitionFingerprint: values.get("definitionFingerprint") as Digest });
}

function preparedOperationKey(stage: string, baseKey: string, attemptId: string | null): Digest {
  return canonicalDigest(
    "prologue-m2-model-prepared-operation-command-key-v1\0",
    Object.freeze([1, stage, baseKey, attemptId]),
  ) ?? reconcile();
}

function commandFingerprintFor(prepared: M2ModelCallPreparedInputV1): Digest {
  const digest = computeM2ModelCallPreparedCommandFingerprintV1(Object.freeze([
    prepared.schemaVersion,
    prepared.sessionRef,
    prepared.operationId,
    prepared.selection,
    prepared.requiredCapabilities,
    prepared.options,
    prepared.structuredMode,
    prepared.timeouts,
    prepared.idempotencyKey,
    prepared.callerInputFingerprint,
    prepared.frozenTools ?? null,
  ]));
  if (!digest) return invalid();
  return digest;
}

function safeRetryFingerprintFor(
  preparedCommandFingerprint: Digest,
  currentOperationRef: ExactRef<"operation">,
  priorAttemptRef: ExactRef<"attempt">,
  priorTerminalFingerprint: Digest,
  priorErrorCode: string,
  nextAttemptId: string,
): Digest {
  const digest = computeM2ModelCallPreparedSafeRetryFingerprintV1(Object.freeze([
    preparedCommandFingerprint, currentOperationRef, priorAttemptRef, priorTerminalFingerprint, priorErrorCode, nextAttemptId,
  ]));
  if (!digest) return reconcile();
  return digest;
}

function terminalProofFor(
  preparedCommandFingerprint: Digest,
  callerInputFingerprint: Digest,
  sessionRef: ExactRef<"session">,
  operationId: string,
  attemptId: string,
  resolutionBinding: null | readonly [ExactRef<"model">, ModelResolutionSource, Digest],
  terminalBinding: object,
): Digest {
  const digest = computeM2ModelCallPreparedTerminalProofV1(Object.freeze([
    preparedCommandFingerprint, callerInputFingerprint, sessionRef, operationId, attemptId, resolutionBinding, terminalBinding,
  ]));
  if (!digest) return reconcile();
  return digest;
}

function operationTerminalBindingKeys(binding: object): readonly string[] {
  return Object.freeze(Reflect.ownKeys(binding).filter((key): key is string => typeof key === "string"));
}

function assertOperationTerminalBinding(binding: object): void {
  for (const key of operationTerminalBindingKeys(binding)) {
    if (key === "terminalFingerprint" || key === "retryEligible" || key === "final") return reconcile();
  }
}

function failedOperationBinding(
  errorCode: string,
  causeRef: string | undefined,
  resultResourceRefs: readonly ExactRef<"result-resource">[] = Object.freeze([]),
  usageReceiptRefs: readonly ExactRef<"usage-receipt">[] = Object.freeze([]),
  usageReceiptDigests: readonly Digest[] = Object.freeze([]),
): Readonly<Record<string, unknown>> {
  const binding = Object.freeze({
    kind: "failed",
    errorCode,
    ...(causeRef !== undefined ? { causeRef } : {}),
    resultResourceRefs,
    usageReceiptRefs,
    usageReceiptDigests,
  });
  assertOperationTerminalBinding(binding);
  return binding;
}

function cancelledOperationBinding(
  reasonCode: string,
  resultResourceRefs: readonly ExactRef<"result-resource">[] = Object.freeze([]),
  usageReceiptRefs: readonly ExactRef<"usage-receipt">[] = Object.freeze([]),
  usageReceiptDigests: readonly Digest[] = Object.freeze([]),
): Readonly<Record<string, unknown>> {
  const binding = Object.freeze({
    kind: "cancelled",
    reasonCode,
    resultResourceRefs,
    usageReceiptRefs,
    usageReceiptDigests,
  });
  assertOperationTerminalBinding(binding);
  return binding;
}

function completedOperationBinding(
  terminalResult: ExactRef<"result-resource">,
  resultResourceRefs: readonly ExactRef<"result-resource">[],
  usageReceiptRefs: readonly ExactRef<"usage-receipt">[],
  usageReceiptDigests: readonly Digest[],
): Readonly<Record<string, unknown>> {
  const binding = Object.freeze({
    kind: "completed",
    terminalResult,
    resultResourceRefs,
    usageReceiptRefs,
    usageReceiptDigests,
  });
  assertOperationTerminalBinding(binding);
  return binding;
}

function retryPreparationBinding(inspect: RetryableInspectProjection): Readonly<Record<string, unknown>> {
  return Object.freeze({
    kind: "retryable_preparation_failure",
    errorCode: inspect.errorCode,
    retryEligible: inspect.retryEligible,
    final: inspect.final,
    resultResourceRefs: inspect.resultResourceRefs,
    usageReceiptRefs: inspect.usageReceiptRefs,
    usageReceiptDigests: inspect.usageReceiptDigests,
  });
}

function resolutionBindingFrom(receipt: ModelResolutionReceiptV1): readonly [ExactRef<"model">, ModelResolutionSource, Digest] {
  return Object.freeze([receipt.modelRef, receipt.source, receipt.receiptDigest]);
}

function cancellationCodeFor(reason: ProviderCancellationReason): "MODEL_CANCELLED" | "MODEL_TIMEOUT" {
  switch (reason) {
    case "caller": return "MODEL_CANCELLED";
    case "connect_timeout": return "MODEL_TIMEOUT";
    case "idle_timeout": return "MODEL_TIMEOUT";
    case "total_timeout": return "MODEL_TIMEOUT";
  }
}

function familyCanBear(code: string | undefined, reasonCode: string | undefined, kind: string): boolean {
  if (kind === "completed") return true;
  if (code !== undefined && FINAL_RESOLUTION_CODE_SET.has(code)) return false;
  if (code !== undefined && RETRY_RESOLUTION_CODE_SET.has(code)) return false;
  if (code !== undefined && BEARING_TERMINAL_CODES.has(code)) return true;
  if (reasonCode !== undefined && reasonCode.startsWith("m2-abandon:")) return true;
  if (reasonCode === "MODEL_CANCELLED" || reasonCode === "MODEL_TIMEOUT" || reasonCode === "model-authority-bound-not-dispatched") return true;
  return false;
}

function abandonDispositionFromTerminal(code: string | undefined, causeRef: string | undefined, reasonCode: string | undefined): M2ModelCallAbandonDispositionV1 | undefined {
  if (code === "MODEL_INPUT_SOURCE_FAILED") return "input_source_failed";
  if (code === "MODEL_INPUT_SOURCE_INVALID") return "input_source_invalid";
  if (typeof reasonCode === "string" && reasonCode.startsWith("m2-abandon:input_source_cancelled:")) return "input_source_cancelled";
  if (typeof reasonCode === "string" && reasonCode.startsWith("m2-abandon:input_source_timed_out:")) return "input_source_timed_out";
  void causeRef;
  return undefined;
}

function closedRetryableInspect(input: unknown): RetryableInspectProjection | undefined {
  const keys = Object.freeze([
    "operationRef", "attemptRef", "errorCode", "terminalFingerprint", "retryEligible", "final",
    "usageReceiptRefs", "usageReceiptDigests", "resultResourceRefs",
  ]);
  const values = readClosed(input, keys);
  const operationRef = copyRef(values?.get("operationRef"), "operation");
  const attemptRef = copyRef(values?.get("attemptRef"), "attempt");
  const usageReceiptRefs = copyDenseUniqueRefs(values?.get("usageReceiptRefs"), "usage-receipt");
  const usageReceiptDigests = copyDenseUsageDigests(values?.get("usageReceiptDigests"));
  const resultResourceRefs = copyDenseUniqueRefs(values?.get("resultResourceRefs"), "result-resource");
  const errorCode = values?.get("errorCode");
  if (!values || !operationRef || !attemptRef || typeof errorCode !== "string" || errorCode.length < 1
    || !isDigest(values.get("terminalFingerprint")) || values.get("retryEligible") !== true || values.get("final") !== false
    || !usageReceiptRefs || !usageReceiptDigests || !resultResourceRefs) return undefined;
  return Object.freeze({
    operationRef,
    attemptRef,
    errorCode,
    terminalFingerprint: values.get("terminalFingerprint") as Digest,
    retryEligible: true as const,
    final: false as const,
    usageReceiptRefs,
    usageReceiptDigests,
    resultResourceRefs,
  });
}

function readOperationTerminalFacts(
  input: unknown,
  expectedOperationRef: ExactRef<"operation">,
): OperationTerminalFacts | undefined {
  const header = readClosed(
    input,
    ["state", "operationRef", "attemptRef", "terminalFingerprint", "terminalResultRef", "errorCode", "causeRef", "reasonCode", "usageReceiptRefs", "usageReceiptDigests", "resultResourceRefs"],
    ["state", "operationRef", "attemptRef", "terminalFingerprint", "usageReceiptRefs", "usageReceiptDigests", "resultResourceRefs"],
  );
  const operationRef = copyRef(header?.get("operationRef"), "operation");
  const attemptRef = copyRef(header?.get("attemptRef"), "attempt");
  const usageReceiptRefs = copyDenseUniqueRefs(header?.get("usageReceiptRefs"), "usage-receipt");
  const usageReceiptDigests = copyDenseUsageDigests(header?.get("usageReceiptDigests"));
  const resultResourceRefs = copyDenseUniqueRefs(header?.get("resultResourceRefs"), "result-resource");
  if (!header || !operationRef || !attemptRef || !sameRef(operationRef, expectedOperationRef)
    || !isDigest(header.get("terminalFingerprint")) || !usageReceiptRefs || !usageReceiptDigests || !resultResourceRefs
    || usageReceiptRefs.length !== usageReceiptDigests.length) return undefined;
  const storedFingerprint = header.get("terminalFingerprint") as Digest;
  if (header.get("state") === "completed") {
    const exact = readClosed(input, ["state", "operationRef", "attemptRef", "terminalFingerprint", "terminalResultRef", "usageReceiptRefs", "usageReceiptDigests", "resultResourceRefs"]);
    const terminalResultRef = copyRef(exact?.get("terminalResultRef"), "result-resource");
    if (!exact || !terminalResultRef || resultResourceRefs.length !== 1 || !sameRef(resultResourceRefs[0], terminalResultRef)
      || usageReceiptRefs.length !== 1 || usageReceiptDigests.length !== 1) return undefined;
    const terminalBinding = completedOperationBinding(terminalResultRef, resultResourceRefs, usageReceiptRefs, usageReceiptDigests);
    const modelTerminal = closedTerminalReplay(input, expectedOperationRef, attemptRef);
    if (!modelTerminal || modelTerminal.kind !== "completed") return undefined;
    return Object.freeze({ kind: "completed" as const, operationRef, attemptRef, storedFingerprint, terminalBinding, modelTerminal });
  }
  if (header.get("state") === "failed") {
    const exact = readClosed(input, ["state", "operationRef", "attemptRef", "terminalFingerprint", "errorCode", "causeRef", "usageReceiptRefs", "usageReceiptDigests", "resultResourceRefs"], ["state", "operationRef", "attemptRef", "terminalFingerprint", "errorCode", "usageReceiptRefs", "usageReceiptDigests", "resultResourceRefs"]);
    const code = exact?.get("errorCode");
    const causeRef = exact?.get("causeRef");
    if (!exact || typeof code !== "string"
      || (exact.has("causeRef") && (typeof causeRef !== "string" || TEXT_ENCODER.encode(causeRef).byteLength > 256))) return undefined;
    const terminalBinding = failedOperationBinding(
      code,
      exact.has("causeRef") ? causeRef as string : undefined,
      resultResourceRefs,
      usageReceiptRefs,
      usageReceiptDigests,
    );
    const modelTerminal = failedTerminal(operationRef, attemptRef, (TERMINAL_FAILURE_CODES.has(code as M2ModelCallFailureCodeV1) ? code as M2ModelCallFailureCodeV1 : "PROVIDER_ERROR"), resultResourceRefs, usageReceiptRefs);
    return Object.freeze({ kind: "failed" as const, operationRef, attemptRef, storedFingerprint, terminalBinding, modelTerminal });
  }
  if (header.get("state") === "cancelled") {
    const exact = readClosed(input, ["state", "operationRef", "attemptRef", "terminalFingerprint", "reasonCode", "usageReceiptRefs", "usageReceiptDigests", "resultResourceRefs"], ["state", "operationRef", "attemptRef", "terminalFingerprint", "reasonCode", "usageReceiptRefs", "usageReceiptDigests", "resultResourceRefs"]);
    const reasonCode = exact?.get("reasonCode");
    if (!exact || typeof reasonCode !== "string") return undefined;
    const terminalBinding = cancelledOperationBinding(reasonCode, resultResourceRefs, usageReceiptRefs, usageReceiptDigests);
    const modelTerminal = cancelledTerminal(operationRef, attemptRef, reasonCode === "MODEL_TIMEOUT" ? "MODEL_TIMEOUT" : "MODEL_CANCELLED", resultResourceRefs, usageReceiptRefs);
    return Object.freeze({ kind: "cancelled" as const, operationRef, attemptRef, storedFingerprint, terminalBinding, modelTerminal });
  }
  return undefined;
}

function copyContext(input: unknown): M2ModelCallPreparedContextV1 | undefined {
  const values = readClosed(input, CONTEXT_KEYS);
  const operationRef = copyRef(values?.get("operationRef"), "operation");
  const attemptRef = copyRef(values?.get("attemptRef"), "attempt");
  const modelRef = copyRef(values?.get("modelRef"), "model");
  const source = values?.get("source");
  if (!values || values.get("schemaVersion") !== 1 || !operationRef || !attemptRef || !modelRef
    || (source !== "exact" && source !== "purpose_binding")
    || !isDigest(values.get("resolutionReceiptDigest"))
    || !isDigest(values.get("preparedCommandFingerprint"))
    || !isDigest(values.get("callerInputFingerprint"))) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    operationRef,
    attemptRef,
    modelRef,
    source,
    resolutionReceiptDigest: values.get("resolutionReceiptDigest") as Digest,
    preparedCommandFingerprint: values.get("preparedCommandFingerprint") as Digest,
    callerInputFingerprint: values.get("callerInputFingerprint") as Digest,
  });
}

function sameContext(left: M2ModelCallPreparedContextV1, right: M2ModelCallPreparedContextV1): boolean {
  return sameRef(left.operationRef, right.operationRef) && sameRef(left.attemptRef, right.attemptRef)
    && sameRef(left.modelRef, right.modelRef) && left.source === right.source
    && left.resolutionReceiptDigest === right.resolutionReceiptDigest
    && left.preparedCommandFingerprint === right.preparedCommandFingerprint
    && left.callerInputFingerprint === right.callerInputFingerprint
    && left.schemaVersion === right.schemaVersion;
}

function mintContinuation(payload: ContinuationPayload): M2ModelCallPreparedContinuationV1 {
  const target = { schemaVersion: 1 as const } as { schemaVersion: 1; [CONTINUATION_BRAND]?: true };
  Object.defineProperty(target, CONTINUATION_BRAND, { configurable: false, enumerable: false, value: true, writable: false });
  const continuation = Object.freeze(target) as BrandedContinuation;
  CONTINUATION_PAYLOADS.set(continuation, payload);
  return continuation;
}

function readContinuation(input: unknown, source: object, runtimeBinding: unknown): ContinuationPayload {
  if (typeof input !== "object" || input === null || !CONTINUATION_PAYLOADS.has(input)) return invalid();
  const payload = CONTINUATION_PAYLOADS.get(input)!;
  if (payload.source !== source) return reconcile();
  if (payload.runtimeBinding !== runtimeBinding) return reconcile();
  requireBinding(runtimeBinding);
  if (CONSUMED_CONTINUATIONS.has(input)) return reconcile();
  return payload;
}

function consumeContinuation(input: object): void {
  if (CONSUMED_CONTINUATIONS.has(input)) return reconcile();
  CONSUMED_CONTINUATIONS.add(input);
}

function preparedContextFrom(
  operationRef: ExactRef<"operation">,
  attemptRef: ExactRef<"attempt">,
  receipt: ModelResolutionReceiptV1,
  preparedCommandFingerprint: Digest,
  callerInputFingerprint: Digest,
): M2ModelCallPreparedContextV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    operationRef,
    attemptRef,
    modelRef: receipt.modelRef,
    source: receipt.source,
    resolutionReceiptDigest: receipt.receiptDigest,
    preparedCommandFingerprint,
    callerInputFingerprint,
  });
}

function readyResult(context: M2ModelCallPreparedContextV1, continuation: M2ModelCallPreparedContinuationV1): M2ModelCallPrepareResultV1 {
  return Object.freeze({ schemaVersion: 1, kind: "ready", context, continuation });
}

function abandonedResult(
  context: M2ModelCallPreparedContextV1,
  disposition: M2ModelCallAbandonDispositionV1,
  dispositionDigest: Digest,
): M2ModelCallPrepareResultV1 {
  return Object.freeze({ schemaVersion: 1, kind: "abandoned", context, disposition, dispositionDigest });
}

function terminalWithContextResult(context: M2ModelCallPreparedContextV1, terminal: M2ModelCallTerminalV1): M2ModelCallPrepareResultV1 {
  return Object.freeze({ schemaVersion: 1, kind: "terminal", context, terminal });
}

function terminalWithoutContextResult(
  operationRef: ExactRef<"operation">,
  attemptRef: ExactRef<"attempt">,
  code: M2ModelCallFailureCodeV1,
  terminalFingerprint: Digest,
): M2ModelCallPrepareResultV1 {
  return Object.freeze({ schemaVersion: 1, kind: "terminal_without_context", operationRef, attemptRef, code, terminalFingerprint });
}

function retryRequiredResult(inspect: RetryableInspectProjection): M2ModelCallPrepareResultV1 {
  return Object.freeze({
    schemaVersion: 1,
    kind: "retry_required_without_context",
    operationRef: inspect.operationRef,
    attemptRef: inspect.attemptRef,
    code: inspect.errorCode,
    terminalFingerprint: inspect.terminalFingerprint,
    retryEligible: inspect.retryEligible,
    final: inspect.final,
  });
}

function preparedRecon(
  operationRef: ExactRef<"operation">,
  attemptRef: ExactRef<"attempt"> | null,
  stage: M2ModelCallReconciliationStageV1,
): M2ModelCallPrepareResultV1 {
  const receiptDigest = computeM2ModelCallTerminalDigestV1(Object.freeze([1, "reconciliation_required", operationRef, attemptRef, stage])) ?? reconcile();
  return Object.freeze({ schemaVersion: 1, kind: "reconciliation_required", operationRef, attemptRef, stage, receiptDigest });
}

function abandonReasonCode(disposition: M2ModelCallAbandonDispositionV1, reasonDigest: Digest): string {
  const reason = `m2-abandon:${disposition}:${reasonDigest}`;
  if (TEXT_ENCODER.encode(reason).byteLength > 128) return invalid();
  return reason;
}

function closedResolutionReceipt(input: unknown): ModelResolutionReceiptV1 | undefined {
  const allowed = Object.freeze([
    "schemaVersion", "sessionRef", "operationRef", "source", "modelRef", "modelFingerprint",
    "providerId", "credentialRef", "adapterRef", "adapterDescriptorDigest", "providerModelName",
    "capabilityRequirementDigest", "capabilityFingerprint", "frozenBundleRef",
    "frozenBundleReceiptDigest", "purposeBinding", "receiptDigest",
  ]);
  const required = Object.freeze([
    "schemaVersion", "sessionRef", "source", "modelRef", "modelFingerprint", "providerId",
    "credentialRef", "adapterRef", "adapterDescriptorDigest", "providerModelName",
    "capabilityRequirementDigest", "capabilityFingerprint", "frozenBundleRef",
    "frozenBundleReceiptDigest", "receiptDigest",
  ]);
  const values = readClosed(input, allowed, required);
  const sessionRef = copyRef(values?.get("sessionRef"), "session");
  const modelRef = copyRef(values?.get("modelRef"), "model");
  const credentialRef = copyRef(values?.get("credentialRef"), "credential");
  const adapterRef = copyRef(values?.get("adapterRef"), "provider-adapter");
  const frozenBundleRef = copyRef(values?.get("frozenBundleRef"), "frozen-resource-bundle");
  const source = values?.get("source");
  const providerId = values?.get("providerId");
  const providerModelName = values?.get("providerModelName");
  if (!values || values.get("schemaVersion") !== 1 || !sessionRef || !modelRef || !credentialRef || !adapterRef || !frozenBundleRef
    || (source !== "exact" && source !== "purpose_binding") || typeof providerId !== "string" || typeof providerModelName !== "string"
    || !isDigest(values.get("modelFingerprint")) || !isDigest(values.get("adapterDescriptorDigest"))
    || !isDigest(values.get("capabilityRequirementDigest")) || !isDigest(values.get("capabilityFingerprint"))
    || !isDigest(values.get("frozenBundleReceiptDigest")) || !isDigest(values.get("receiptDigest"))) return undefined;
  const operationRef = values.has("operationRef") ? copyRef(values.get("operationRef"), "operation") : undefined;
  if (values.has("operationRef") && !operationRef) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    sessionRef,
    ...(operationRef ? { operationRef } : {}),
    source,
    modelRef,
    modelFingerprint: values.get("modelFingerprint") as Digest,
    providerId,
    credentialRef,
    adapterRef,
    adapterDescriptorDigest: values.get("adapterDescriptorDigest") as Digest,
    providerModelName,
    capabilityRequirementDigest: values.get("capabilityRequirementDigest") as Digest,
    capabilityFingerprint: values.get("capabilityFingerprint") as Digest,
    frozenBundleRef,
    frozenBundleReceiptDigest: values.get("frozenBundleReceiptDigest") as Digest,
    receiptDigest: values.get("receiptDigest") as Digest,
  });
}

function validatePrepared(raw: unknown): M2ModelCallPreparedInputV1 {
  if (!deepDataPreflight(raw)) return invalid();
  const values = readClosed(raw, PREPARED_KEYS, PREPARED_REQUIRED);
  const sessionRef = copyRef(values?.get("sessionRef"), "session");
  const operationId = values?.get("operationId");
  const attemptId = values?.get("attemptId");
  const idempotencyKey = values?.get("idempotencyKey");
  const selection = copySelection(values?.get("selection"));
  const requiredCapabilities = copyRequirement(values?.get("requiredCapabilities"));
  const options = copyOptions(values?.get("options"));
  const structuredMode = copyStructuredMode(values?.get("structuredMode"));
  const timeouts = readClosed(values?.get("timeouts"), ["connectMs", "idleMs", "totalMs"]);
  const timeoutValues = timeouts ? [timeouts.get("connectMs"), timeouts.get("idleMs"), timeouts.get("totalMs")] : [];
  const frozenTools = values?.has("frozenTools") ? copyFrozenTools(values.get("frozenTools")) : undefined;
  const signal = values?.has("signal") ? values.get("signal") : undefined;
  const callerInputFingerprint = values?.get("callerInputFingerprint");
  if (!values || values.get("schemaVersion") !== 1 || !sessionRef || !isSafeId(operationId) || (operationId as string).includes("/")
    || !isReceiptSafeAttemptId(attemptId) || (attemptId as string).includes("/") || !isSafeId(idempotencyKey)
    || !isDigest(callerInputFingerprint) || !selection || !requiredCapabilities || !options || !structuredMode || !timeouts
    || (values.has("frozenTools") && !frozenTools) || (values.has("signal") && !isRealAbortSignal(signal))
    || !timeoutValues.every((value) => typeof value === "number" && Number.isSafeInteger(value))
    || (timeoutValues[0] as number) < 100 || (timeoutValues[0] as number) > 120000
    || (timeoutValues[1] as number) < 100 || (timeoutValues[1] as number) > 300000
    || (timeoutValues[2] as number) < 100 || (timeoutValues[2] as number) > 1800000
    || (timeoutValues[0] as number) > (timeoutValues[2] as number) || (timeoutValues[1] as number) > (timeoutValues[2] as number)) return invalid();
  return Object.freeze({
    schemaVersion: 1,
    sessionRef,
    operationId: operationId as string,
    attemptId: attemptId as string,
    selection,
    requiredCapabilities,
    options,
    structuredMode,
    timeouts: Object.freeze({ connectMs: timeoutValues[0] as number, idleMs: timeoutValues[1] as number, totalMs: timeoutValues[2] as number }),
    idempotencyKey: idempotencyKey as string,
    callerInputFingerprint: callerInputFingerprint as Digest,
    ...(frozenTools ? { frozenTools } : {}),
    ...(signal ? { signal: signal as AbortSignal } : {}),
  });
}

function validateStart(raw: unknown): M2ModelCallStartInputV1 {
  if (!deepDataPreflight(raw)) return invalid();
  const values = readClosed(raw, START_KEYS, START_REQUIRED);
  const sessionRef = copyRef(values?.get("sessionRef"), "session"); const operationId = values?.get("operationId"); const attemptId = values?.get("attemptId"); const idempotencyKey = values?.get("idempotencyKey");
  if (sessionRef && values) {
    try { copyModelInputRequest(Object.freeze({ sessionRef, messages: values.get("messages") })); }
    catch { return invalid(); }
  }
  const selection = copySelection(values?.get("selection")); const requiredCapabilities = copyRequirement(values?.get("requiredCapabilities")); const messages = copyDense(values?.get("messages"), copyMessage); const options = copyOptions(values?.get("options")); const structuredMode = copyStructuredMode(values?.get("structuredMode"));
  const timeouts = readClosed(values?.get("timeouts"), ["connectMs", "idleMs", "totalMs"]);
  const timeoutValues = timeouts ? [timeouts.get("connectMs"), timeouts.get("idleMs"), timeouts.get("totalMs")] : [];
  const frozenTools = values?.has("frozenTools") ? copyFrozenTools(values.get("frozenTools")) : undefined;
  const signal = values?.has("signal") ? values.get("signal") : undefined;
  if (!values || values.get("schemaVersion") !== 1 || !sessionRef || !isSafeId(operationId) || (operationId as string).includes("/") || !isReceiptSafeAttemptId(attemptId) || (attemptId as string).includes("/") || !isSafeId(idempotencyKey)
    || !selection || !requiredCapabilities || !messages || !options || !structuredMode || !timeouts || (values.has("frozenTools") && !frozenTools) || (values.has("signal") && !isRealAbortSignal(signal))
    || !timeoutValues.every((value) => typeof value === "number" && Number.isSafeInteger(value))
    || (timeoutValues[0] as number) < 100 || (timeoutValues[0] as number) > 120000 || (timeoutValues[1] as number) < 100 || (timeoutValues[1] as number) > 300000 || (timeoutValues[2] as number) < 100 || (timeoutValues[2] as number) > 1800000
    || (timeoutValues[0] as number) > (timeoutValues[2] as number) || (timeoutValues[1] as number) > (timeoutValues[2] as number)) return invalid();
  return Object.freeze({ schemaVersion: 1, sessionRef, operationId, attemptId, selection, requiredCapabilities, messages, options, structuredMode, timeouts: Object.freeze({ connectMs: timeoutValues[0] as number, idleMs: timeoutValues[1] as number, totalMs: timeoutValues[2] as number }), idempotencyKey, ...(frozenTools ? { frozenTools } : {}), ...(signal ? { signal: signal as AbortSignal } : {}) });
}

function mapBeforePair(error: unknown): never {
  const code = errorCode(error);
  const stable = ["MODEL_INPUT_INVALID", "MODEL_INPUT_RESOURCE_STALE", "MODEL_INPUT_RESOURCE_UNSUPPORTED", "MODEL_INPUT_RESOURCE_UNAVAILABLE", "MODEL_RESOLUTION_DENIED", "MODEL_RESOLUTION_AMBIGUOUS", "MODEL_REF_STALE", "MODEL_CAPABILITY_MISMATCH", "MODEL_OPTION_UNSUPPORTED", "MODEL_TOOL_DEFINITION_STALE", "MODEL_TOOL_CHOICE_UNAVAILABLE", "IDEMPOTENCY_CONFLICT", "CREDENTIAL_NOT_FOUND", "REAUTH_REQUIRED", "CREDENTIAL_UNAVAILABLE", "ATTACHMENT_MISSING", "ATTACHMENT_MISMATCH"];
  if (code === "CREDENTIAL_INVALID" || code === "OPERATION_INVALID" || code === "PROVIDER_INVALID" || code === "PROVIDER_VERSION_CONFLICT" || code === "PROVIDER_CAPABILITY_INVALID") return invalid();
  if (stable.includes(code ?? "")) throw modelError(code as M2ModelCallFailureCodeV1);
  return reconcile();
}

function classifyPreDispatchResolutionError(error: unknown): M2ModelCallFailureCodeV1 | undefined {
  let code = errorCode(error);
  if (!code && typeof error === "object" && error !== null) {
    try {
      const value = (error as { code?: unknown }).code;
      if (typeof value === "string") code = value;
    } catch { /* own-descriptor miss still allows [[Get]] fallback */ }
  }
  if (!code && error instanceof Error && typeof error.message === "string") code = error.message;
  if (code === "RUNTIME_CAPABILITY_UNAVAILABLE" || code === "HOST_CAPABILITY_MISSING" || code === "HOST_COMMAND_MISSING") return "ATTACHMENT_MISSING";
  if (code && (FINAL_RESOLUTION_CODE_SET.has(code) || RETRY_RESOLUTION_CODE_SET.has(code))) return code as M2ModelCallFailureCodeV1;
  return undefined;
}

export function createM2ModelCallSourceV1(input: M2ModelCallFactoryDependenciesV1): M2ModelCallSourceV1 {
  const root = readClosed(input, FACTORY_KEYS);
  if (!root || root.get("schemaVersion") !== 1) return invalid();
  const runtimeBinding = root.get("runtimeBinding"); const bindingPayload = requireBinding(runtimeBinding);
  const operations = captureWithOptional<M2OperationSourceV1>(root.get("operations"), OPERATION_CAPTURE_REQUIRED, OPERATION_CAPTURE_OPTIONAL);
  const resolution = captureWithOptional<object>(root.get("resolution"), RESOLUTION_CAPTURE_REQUIRED, RESOLUTION_CAPTURE_OPTIONAL); const modelInput = capture<object>(root.get("modelInput"), ["resolve"]);
  const toolSchemas = capture<M2FrozenToolSchemaResolverPortV1>(root.get("toolSchemas"), ["resolve"]);
  const contractSchemas = capture<M2StructuredOutputContractResolverPortV1>(root.get("contractSchemas"), ["resolve"]);
  const credential = capture<object>(root.get("credential"), ["authorizeUse"]); const resultResources = capture<object>(root.get("resultResources"), ["create"]);
  const usage = capture<object>(root.get("usage"), ["commit"]); const structuredOutput = capture<object>(root.get("structuredOutput"), ["finalize"]);
  if (!operations || !resolution || !modelInput || !toolSchemas || !contractSchemas || !credential || !resultResources || !usage || !structuredOutput) return invalid();
  const capturedOperations = operations;
  const capturedResolution = resolution;
  const capturedModelInput = modelInput;
  const capturedToolSchemas = toolSchemas;
  const capturedContractSchemas = contractSchemas;
  const capturedCredential = credential;
  const capturedResultResources = resultResources;
  const capturedUsage = usage;
  const capturedStructuredOutput = structuredOutput;

  const source: M2ModelCallSourceV1 = Object.freeze({
    async start(raw: M2ModelCallStartInputV1): Promise<M2ModelCallTerminalV1> {
      requireBinding(runtimeBinding);
      const start = validateStart(raw);
      const startValues = readClosed(start, START_KEYS, START_REQUIRED)!;
      const sessionRef = copyRef(startValues.get("sessionRef"), "session")!;
      const operationId = startValues.get("operationId") as string; const attemptId = startValues.get("attemptId") as string; const idempotencyKey = startValues.get("idempotencyKey") as string;
      const operationKeys = Object.freeze({
        prepare: operationCommandKey(idempotencyKey, "prepare"),
        prepareAttempt: operationCommandKey(idempotencyKey, "prepare-attempt"),
        markDispatched: operationCommandKey(idempotencyKey, "mark-dispatched"),
        markUnknown: operationCommandKey(idempotencyKey, "mark-unknown"),
        settleAttempt: operationCommandKey(idempotencyKey, "settle-attempt"),
        failPreparation: operationCommandKey(idempotencyKey, "fail-preparation"),
      });
      const fingerprintInput: Record<string, unknown> = {};
      for (const key of START_REQUIRED) fingerprintInput[key] = startValues.get(key);
      if (startValues.has("frozenTools")) fingerprintInput.frozenTools = startValues.get("frozenTools");
      const inputFingerprint = canonicalDigest("prologue-m2-model-call-input-v1\0", Object.freeze(fingerprintInput));
      if (!inputFingerprint) return invalid();
      let operationFact: M2OperationMutationFactV1;
      try {
        operationFact = await callOperation(capturedOperations, "prepare", Object.freeze({ kind: "model_call", sessionRef, operationId, inputFingerprint, idempotencyKey: operationKeys.prepare }), { sessionRef, operationId });
      } catch (error) { return mapBeforePair(error); }
      let operationRef = operationFact.currentOperationRef;
      let attemptFact: M2OperationMutationFactV1;
      try {
        attemptFact = await callOperation(capturedOperations, "prepareAttempt", Object.freeze({ operationRef, attemptId, idempotencyKey: operationKeys.prepareAttempt }), { sessionRef, operationId, attemptId });
      } catch { return reconcile(); }
      operationRef = attemptFact.currentOperationRef;
      const initialAttemptRef = attemptFrom(attemptFact); if (!initialAttemptRef) return reconcile();
      let attemptRef = initialAttemptRef;
      let originalPreparedAttemptRef = initialAttemptRef;
      try {
        const replayed = await Promise.resolve(invoke(capturedOperations, "replayTerminal", Object.freeze({ schemaVersion: 1, operationRef })));
        return closedTerminalReplay(replayed, operationRef, attemptRef) ?? reconTerminal(operationRef, attemptRef, "attempt_prepare");
      } catch (error) {
        if (errorCode(error) !== "INVALID_TRANSITION") return reconTerminal(operationRef, attemptRef, "attempt_prepare");
      }
      const acceptCurrentPair = (fact: M2OperationMutationFactV1): ExactRef<"attempt"> | undefined => {
        const nextAttempt = attemptFrom(fact);
        if (!nextAttempt) return undefined;
        operationRef = fact.currentOperationRef;
        attemptRef = nextAttempt;
        return nextAttempt;
      };
      const settleOperationWithReplay = async (command: unknown): Promise<M2OperationMutationFactV1> => {
        let fact: M2OperationMutationFactV1;
        try { fact = await callOperation(capturedOperations, "settleAttempt", command, { sessionRef, operationId, attemptId }); }
        catch { fact = await callOperation(capturedOperations, "settleAttempt", command, { sessionRef, operationId, attemptId }); }
        if (!acceptCurrentPair(fact)) return reconcile();
        return fact;
      };
      const settleFailed = async (
        code: M2ModelCallFailureCodeV1,
        resultResourceRefs: readonly ExactRef<"result-resource">[] = Object.freeze([]),
        usageReceiptRefs: readonly ExactRef<"usage-receipt">[] = Object.freeze([]),
        usageReceiptDigests: readonly Digest[] = Object.freeze([]),
      ): Promise<M2ModelCallTerminalV1> => {
        const preOperationRef = operationRef; const preAttemptRef = attemptRef;
        const frozenResults = Object.freeze([...resultResourceRefs]); const frozenUsageRefs = Object.freeze([...usageReceiptRefs]); const frozenUsageDigests = Object.freeze([...usageReceiptDigests]);
        const settlementIntentFingerprint = computeM2ModelCallSettlementIntentFingerprintV1(Object.freeze([1, "settle-attempt", "failed", preOperationRef, preAttemptRef, code, false, true, frozenResults, frozenUsageRefs, frozenUsageDigests]));
        if (!settlementIntentFingerprint) return reconcile();
        const command = Object.freeze({ operationRef: preOperationRef, attemptRef: preAttemptRef, outcome: Object.freeze({ kind: "failed", errorCode: code, retryEligible: false, final: true }), usageReceiptRefs: frozenUsageRefs, usageReceiptDigests: frozenUsageDigests, resultResourceRefs: frozenResults, terminalFingerprint: settlementIntentFingerprint, idempotencyKey: operationKeys.settleAttempt });
        try {
          await settleOperationWithReplay(command);
          return failedTerminal(operationRef, attemptRef, code, resultResourceRefs, usageReceiptRefs);
        } catch { return reconTerminal(operationRef, attemptRef, "operation_settle", undefined, undefined, resultResourceRefs, usageReceiptRefs); }
      };
      const failPreparedStart = async (code: M2ModelCallFailureCodeV1): Promise<M2ModelCallTerminalV1> => {
        const preOperationRef = operationRef; const preAttemptRef = attemptRef;
        const frozenResults = Object.freeze([]) as readonly ExactRef<"result-resource">[];
        const frozenUsageRefs = Object.freeze([]) as readonly ExactRef<"usage-receipt">[];
        const frozenUsageDigests = Object.freeze([]) as readonly Digest[];
        const settlementIntentFingerprint = computeM2ModelCallSettlementIntentFingerprintV1(Object.freeze([1, "settle-attempt", "failed", preOperationRef, preAttemptRef, code, false, true, frozenResults, frozenUsageRefs, frozenUsageDigests]));
        if (!settlementIntentFingerprint) return reconTerminal(operationRef, attemptRef, "attempt_prepare");
        try {
          const failed = await callOperation(capturedOperations, "failAttemptPreparation", Object.freeze({
            operationRef: preOperationRef, attemptRef: preAttemptRef, errorCode: code, retryEligible: false, final: true,
            terminalFingerprint: settlementIntentFingerprint, idempotencyKey: operationKeys.failPreparation,
          }), { sessionRef, operationId, attemptId });
          if (!acceptCurrentPair(failed)) return reconTerminal(operationRef, attemptRef, "attempt_prepare");
          return failedTerminal(operationRef, attemptRef, code);
        } catch { return reconTerminal(operationRef, attemptRef, "attempt_prepare"); }
      };
      const settleCancelled = async (
        code: "MODEL_CANCELLED" | "MODEL_TIMEOUT",
        resultResourceRefs: readonly ExactRef<"result-resource">[] = Object.freeze([]),
        usageReceiptRefs: readonly ExactRef<"usage-receipt">[] = Object.freeze([]),
        usageReceiptDigests: readonly Digest[] = Object.freeze([]),
      ): Promise<M2ModelCallTerminalV1> => {
        const preOperationRef = operationRef; const preAttemptRef = attemptRef;
        const frozenResults = Object.freeze([...resultResourceRefs]); const frozenUsageRefs = Object.freeze([...usageReceiptRefs]); const frozenUsageDigests = Object.freeze([...usageReceiptDigests]);
        const settlementIntentFingerprint = computeM2ModelCallSettlementIntentFingerprintV1(Object.freeze([1, "settle-attempt", "cancelled", preOperationRef, preAttemptRef, code, frozenResults, frozenUsageRefs, frozenUsageDigests]));
        if (!settlementIntentFingerprint) return reconcile();
        const command = Object.freeze({ operationRef: preOperationRef, attemptRef: preAttemptRef, outcome: Object.freeze({ kind: "cancelled", reasonCode: code }), usageReceiptRefs: frozenUsageRefs, usageReceiptDigests: frozenUsageDigests, resultResourceRefs: frozenResults, terminalFingerprint: settlementIntentFingerprint, idempotencyKey: operationKeys.settleAttempt });
        try {
          await settleOperationWithReplay(command);
          return cancelledTerminal(operationRef, attemptRef, code, resultResourceRefs, usageReceiptRefs);
        } catch { return reconTerminal(operationRef, attemptRef, "operation_settle", undefined, undefined, resultResourceRefs, usageReceiptRefs); }
      };
      const authorityBindingRef = stableAuthorityBindingRef(idempotencyKey);
      const completeAuthoritySnapshot = async (
        snapshot: M2ModelNetworkAuthorityBindingInspectionResultV1,
        state: "dispatched" | "unknown" | "cancelled",
        completionKey = idempotencyKey,
      ): Promise<M2ModelNetworkAuthorityCompletionResultV1 | undefined> => {
        const currentEffectRef = await inspectLineage(bindingPayload, snapshot.originalPreparedEffectRef, sessionRef, operationRef, Object.freeze({ policyReceiptRef: snapshot.policyReceiptRef, dispatchFenceRef: snapshot.dispatchFenceRef }));
        requireBinding(runtimeBinding);
        const completed = closedCompletion(await Promise.resolve(invoke(bindingPayload.authorityPreparation, "complete", Object.freeze({
          schemaVersion: 1,
          currentAttempt: Object.freeze({ sessionRef, operationRef, attemptRef, state }),
          authorityBindingRef: snapshot.authorityBindingRef,
          authorityBindingDigest: snapshot.authorityBindingDigest,
          originalPreparedEffectRef: snapshot.originalPreparedEffectRef,
          currentEffectRef,
          dispatchFenceRef: snapshot.dispatchFenceRef,
          dispatchFingerprint: snapshot.dispatchFingerprint,
          idempotencyKey: completionKey,
        }))));
        return completed && completed.kind !== "error" && !sameRef(completed.currentEffectRef, currentEffectRef) ? undefined : completed;
      };
      const inspectAndCompleteAuthority = async (
        state: "dispatched" | "unknown" | "cancelled",
        expected?: Readonly<{ authorityBindingDigest: Digest; originalPreparedEffectRef: ExactRef<"effect"> }>,
      ): Promise<M2ModelNetworkAuthorityCompletionResultV1 | undefined> => {
        requireBinding(runtimeBinding);
        const snapshot = closedBindingSnapshot(await Promise.resolve(invoke(bindingPayload.authorityPreparation, "inspectBinding", Object.freeze({ schemaVersion: 1, authorityBindingRef }))));
        if (!snapshot || !sameRef(snapshot.authorityBindingRef, authorityBindingRef) || !sameRef(snapshot.attemptRef, originalPreparedAttemptRef) ||
          (expected && (snapshot.authorityBindingDigest !== expected.authorityBindingDigest || !sameRef(snapshot.originalPreparedEffectRef, expected.originalPreparedEffectRef)))) return undefined;
        return completeAuthoritySnapshot(snapshot, state);
      };

      let storedBinding: M2ModelNetworkAuthorityBindingInspectionResultV1 | undefined;
      requireBinding(runtimeBinding);
      try {
        const inspectCommand = Object.freeze({ schemaVersion: 1, authorityBindingRef });
        try { storedBinding = closedBindingSnapshot(await Promise.resolve(invoke(bindingPayload.authorityPreparation, "inspectBinding", inspectCommand))); }
        catch (error) {
          if (errorCode(error) === "MODEL_NETWORK_NOT_FOUND") throw error;
          storedBinding = closedBindingSnapshot(await Promise.resolve(invoke(bindingPayload.authorityPreparation, "inspectBinding", inspectCommand)));
        }
        if (!storedBinding || !sameRef(storedBinding.authorityBindingRef, authorityBindingRef)
          || storedBinding.attemptRef.kind !== attemptRef.kind || storedBinding.attemptRef.id !== attemptRef.id) return reconTerminal(operationRef, attemptRef, "dispatch_prepare");
        originalPreparedAttemptRef = storedBinding.attemptRef;
      } catch (error) {
        if (errorCode(error) !== "MODEL_NETWORK_NOT_FOUND") return reconTerminal(operationRef, attemptRef, "dispatch_prepare");
      }

      if (storedBinding) {
        if (storedBinding.phase === "dispatching_ambiguous" || storedBinding.phase === "unknown" || storedBinding.phase === "active" || storedBinding.phase === "terminal") {
          let ownerCurrent: M2OperationMutationFactV1;
          try {
            ownerCurrent = await callOperation(capturedOperations, "markDispatched", Object.freeze({
              operationRef,
              attemptRef: originalPreparedAttemptRef,
              dispatchFingerprint: storedBinding.dispatchFingerprint,
              idempotencyKey: operationKeys.markDispatched,
            }), { sessionRef, operationId, attemptId });
          } catch { return reconTerminal(operationRef, attemptRef, "dispatch_mark"); }
          const currentAttempt = acceptCurrentPair(ownerCurrent);
          if (!currentAttempt || currentAttempt.kind !== originalPreparedAttemptRef.kind || currentAttempt.id !== originalPreparedAttemptRef.id
            || ownerCurrent.disposition === "applied") return reconTerminal(operationRef, attemptRef, "dispatch_mark");
          try {
            await completeAuthoritySnapshot(storedBinding, storedBinding.phase === "dispatching_ambiguous" || storedBinding.phase === "unknown" ? "unknown" : "dispatched");
          } catch { /* the stable reconciliation terminal below remains authoritative */ }
          return reconTerminal(operationRef, attemptRef, "network_execute");
        }
        if (storedBinding.phase !== "bound" && storedBinding.phase !== "claimed" && storedBinding.phase !== "known_not_dispatched") return reconTerminal(operationRef, attemptRef, "network_execute");
        if (!sameRef(attemptRef, originalPreparedAttemptRef)) return reconTerminal(operationRef, attemptRef, "network_execute");
        let currentEffectRef: ExactRef<"effect">;
        try { currentEffectRef = await inspectLineage(bindingPayload, storedBinding.originalPreparedEffectRef, sessionRef, operationRef, Object.freeze({ policyReceiptRef: storedBinding.policyReceiptRef, dispatchFenceRef: storedBinding.dispatchFenceRef })); }
        catch { return reconTerminal(operationRef, attemptRef, "network_execute"); }
        requireBinding(runtimeBinding);
        let recovered: M2ModelNetworkAuthorityPreparedRecoveryResultV1 | undefined;
        try {
          recovered = closedRecovery(await Promise.resolve(invoke(bindingPayload.authorityPreparation, "recoverPrepared", Object.freeze({ schemaVersion: 1, currentAttempt: Object.freeze({ sessionRef, operationRef, attemptRef, state: "prepared" }), authorityBindingRef, originalPreparedEffectRef: storedBinding.originalPreparedEffectRef, currentEffectRef }))));
        } catch { return reconTerminal(operationRef, attemptRef, "network_execute"); }
        if (!recovered || !sameRef(recovered.attemptRef, originalPreparedAttemptRef) || !sameRef(recovered.authorityBindingRef, storedBinding.authorityBindingRef)
          || recovered.authorityBindingDigest !== storedBinding.authorityBindingDigest || !sameRef(recovered.sandboxLeaseRef, storedBinding.sandboxLeaseRef)
          || !sameRef(recovered.policyReceiptRef, storedBinding.policyReceiptRef) || !sameRef(recovered.originalPreparedEffectRef, storedBinding.originalPreparedEffectRef)
          || !sameRef(recovered.currentEffectRef, currentEffectRef) || !sameRef(recovered.dispatchFenceRef, storedBinding.dispatchFenceRef)
          || recovered.dispatchFingerprint !== storedBinding.dispatchFingerprint || recovered.storeRevision < storedBinding.storeRevision) return reconTerminal(operationRef, attemptRef, "network_execute");
        const preOperationRef = operationRef; const preAttemptRef = attemptRef;
        const settlementIntentFingerprint = computeM2ModelCallSettlementIntentFingerprintV1(Object.freeze([1, "cancel-operation", "authority-bound-not-dispatched", preOperationRef, preAttemptRef, "MODEL_CANCELLED", "model-authority-bound-not-dispatched", recovered.authorityBindingRef, recovered.authorityBindingDigest, Object.freeze([]), Object.freeze([]), Object.freeze([])]));
        if (!settlementIntentFingerprint) return reconcile();
        const key = cancelKey(recovered.authorityBindingDigest, preOperationRef, preAttemptRef);
        try {
          const cancelCommand = Object.freeze({ operationRef: preOperationRef, attemptRef: preAttemptRef, terminalFingerprint: settlementIntentFingerprint, reasonCode: "model-authority-bound-not-dispatched", idempotencyKey: key });
          let cancelled: M2OperationMutationFactV1;
          try { cancelled = await callOperation(capturedOperations, "cancel", cancelCommand, { sessionRef, operationId, attemptId }); }
          catch { cancelled = await callOperation(capturedOperations, "cancel", cancelCommand, { sessionRef, operationId, attemptId }); }
          if (!acceptCurrentPair(cancelled)) return reconTerminal(operationRef, attemptRef, "operation_settle");
          const refreshedEffectRef = await inspectLineage(bindingPayload, recovered.originalPreparedEffectRef, sessionRef, operationRef, Object.freeze({ policyReceiptRef: recovered.policyReceiptRef, dispatchFenceRef: recovered.dispatchFenceRef }));
          requireBinding(runtimeBinding);
          const completeCommand = Object.freeze({ schemaVersion: 1, currentAttempt: Object.freeze({ sessionRef, operationRef, attemptRef, state: "cancelled" }), authorityBindingRef, authorityBindingDigest: recovered.authorityBindingDigest, originalPreparedEffectRef: recovered.originalPreparedEffectRef, currentEffectRef: refreshedEffectRef, dispatchFenceRef: recovered.dispatchFenceRef, dispatchFingerprint: recovered.dispatchFingerprint, idempotencyKey: key });
          let complete: M2ModelNetworkAuthorityCompletionResultV1 | undefined;
          try { complete = closedCompletion(await Promise.resolve(invoke(bindingPayload.authorityPreparation, "complete", completeCommand))); }
          catch { complete = closedCompletion(await Promise.resolve(invoke(bindingPayload.authorityPreparation, "complete", completeCommand))); }
          return complete?.kind === "settled" ? cancelledTerminal(operationRef, attemptRef, "MODEL_CANCELLED") : reconTerminal(operationRef, attemptRef, "network_execute");
        } catch { return reconTerminal(operationRef, attemptRef, "operation_settle"); }
      }

      let resolvedUse: any; let resolvedInput: any; let provider: Captured<ProviderAdapter>;
      try {
        const resolutionReceipt = await Promise.resolve(invoke(capturedResolution, "resolve", Object.freeze({ schemaVersion: 1, sessionRef, operationRef, selection: startValues.get("selection"), requiredCapabilities: startValues.get("requiredCapabilities"), idempotencyKey })));
        resolvedUse = await Promise.resolve(invoke(capturedResolution, "prepareUse", resolutionReceipt));
        resolvedInput = await Promise.resolve(invoke(capturedModelInput, "resolve", Object.freeze({ sessionRef, messages: startValues.get("messages") })));
        const lease = readClosed(resolvedUse, ["schemaVersion", "receipt", "frozenModel", "modelUseDigest", "providerLeaseDigest", "providerUseLease"]);
        const providerLease = lease ? readClosed(lease.get("providerUseLease"), ["schemaVersion", "ref", "runtimeInstanceId", "descriptorDigest", "implementationFingerprint", "attachmentReceiptDigest", "leaseDigest", "adapter"]) : undefined;
        const capturedProvider = captureProvider(providerLease?.get("adapter"));
        if (!lease || !providerLease || !capturedProvider) return invalid();
        provider = capturedProvider;
      } catch (error) {
        const classified = classifyPreDispatchResolutionError(error);
        if (classified) return failPreparedStart(classified);
        return settleFailed((() => { try { mapBeforePair(error); } catch (mapped) { const code = errorCode(mapped); return code && code !== "RECONCILIATION_REQUIRED" ? code as M2ModelCallFailureCodeV1 : "PROVIDER_ERROR"; } return "PROVIDER_ERROR"; })());
      }

      const receipt = resolvedUse.receipt; const adapter = provider.receiver as ProviderAdapter; const descriptor = adapter.descriptor;
      const routeKey = descriptor.providerId === "anthropic" ? "anthropic.messages.v1" : "openai.chat-completions.v1";
      const routeProfileRef = Object.freeze({ kind: "model-network-route-profile" as const, id: `mnrp:${routeKey}`, revision: 1 });
      const optionsFingerprint = canonicalDigest("prologue-m2-model-call-options-v1\0", startValues.get("options")); if (!optionsFingerprint) return settleFailed("MODEL_INPUT_INVALID");
      let toolDefinitions: M2FrozenToolSchemaResolutionResultV1["toolDefinitions"] = Object.freeze([]);
      let structuredOutputRequest: Readonly<{ kind: "none" }> | Readonly<{ kind: "native_required" | "validated_json"; outputContract: ExactRef<"contract">; compiledSchema: M2StructuredOutputContractResolutionResultV1["compiledSchema"] }> = Object.freeze({ kind: "none" });
      try {
        if (start.frozenTools) {
          const resolved = copyToolSchemaResolution(await Promise.resolve(invoke(capturedToolSchemas, "resolve", Object.freeze({ schemaVersion: 1, sessionRef, bundle: start.frozenTools.bundle, tools: start.frozenTools.tools }))), start.frozenTools);
          if (!resolved) return reconTerminal(operationRef, attemptRef, "input");
          toolDefinitions = resolved.toolDefinitions;
        }
        if (start.structuredMode.kind !== "none") {
          const resolved = copyContractSchemaResolution(await Promise.resolve(invoke(capturedContractSchemas, "resolve", Object.freeze({ schemaVersion: 1, outputContract: start.structuredMode.outputContract }))), start.structuredMode.outputContract);
          if (!resolved) return reconTerminal(operationRef, attemptRef, "input");
          structuredOutputRequest = Object.freeze({ kind: start.structuredMode.kind, outputContract: resolved.outputContract, compiledSchema: resolved.compiledSchema });
        }
      } catch (error) {
        const code = errorCode(error);
        if (code === "MODEL_TOOL_DEFINITION_STALE" || code === "MODEL_INPUT_RESOURCE_STALE") return settleFailed(code);
        return reconTerminal(operationRef, attemptRef, "input");
      }
      let prepared: any;
      try {
        const request = validateCanonicalModelRequest(Object.freeze({ schemaVersion: 1, callId: stableProviderCallId(operationId, attemptId), adapterRef: receipt.adapterRef, adapterDescriptorDigest: receipt.adapterDescriptorDigest, providerModelName: receipt.providerModelName, messages: resolvedInput.messages, toolDefinitions: toolDefinitions.map((definition) => Object.freeze({ toolRef: definition.toolRef, name: definition.name, description: definition.description, inputSchema: definition.inputSchema })), structuredOutput: structuredOutputRequest, options: start.options, modelCapabilityFingerprint: receipt.capabilityFingerprint, optionResolutionFingerprint: optionsFingerprint }));
        prepared = Reflect.apply(provider.methods.prepare!, provider.receiver, [request]);
      } catch { return settleFailed("MODEL_INPUT_INVALID"); }
      const wire = prepared?.request; const wireState = prepared?.state;
      if (!wire || !(wire.body instanceof Uint8Array) || !isDigest(wire.bodyDigest) || wire.routeKey !== routeKey) return reconTerminal(operationRef, attemptRef, "provider_prepare");
      const runtimeInstanceRef = Object.freeze({ kind: "runtime-instance" as const, id: bindingPayload.runtimeIdentity.runtimeInstanceId, revision: 1 });
      const timeouts = startValues.get("timeouts") as { connectMs: number; idleMs: number; totalMs: number };
      const networkDigest = computeNetworkRequestDigestV1(Object.freeze({ schemaVersion: 1, runtimeInstanceRef, operationRef, attemptRef: originalPreparedAttemptRef, resolutionUseReceiptDigest: receipt.receiptDigest, adapterRef: receipt.adapterRef, routeProfileRef, routeKey, headerName: "content-type", headerValue: "application/json", requestBodyDigest: wire.bodyDigest, connectTimeoutMs: timeouts.connectMs, idleTimeoutMs: timeouts.idleMs, totalTimeoutMs: timeouts.totalMs }));
      if (networkDigest.status !== "ok") return reconTerminal(operationRef, attemptRef, "provider_prepare");
      let credentialUse: any;
      try { credentialUse = await Promise.resolve(invoke(capturedCredential, "authorizeUse", Object.freeze({ ref: receipt.credentialRef, requestDigest: networkDigest.value.networkRequestDigest }))); }
      catch (error) {
        const classified = classifyPreDispatchResolutionError(error);
        if (classified) return failPreparedStart(classified);
        const code = errorCode(error);
        return settleFailed(code === "REAUTH_REQUIRED" || code === "CREDENTIAL_NOT_FOUND" || code === "CREDENTIAL_UNAVAILABLE" ? code : "CREDENTIAL_UNAVAILABLE");
      }
      if (!sameRef(copyRef(credentialUse?.credentialRef, "credential"), copyRef(receipt.credentialRef, "credential")) || !isSafeId(credentialUse?.credentialUseTokenRef) || !isDigest(credentialUse?.receiptDigest) || !Number.isSafeInteger(credentialUse?.expiresAtMs)) return reconTerminal(operationRef, attemptRef, "credential_authorize");
      const origin = routeKey.startsWith("anthropic") ? "https://api.anthropic.com" : "https://api.openai.com";
      requireBinding(runtimeBinding);
      let authority: M2ModelNetworkAuthorityPreparationResultV1 | undefined;
      const authorityPrepareCommand = Object.freeze({ schemaVersion: 1, currentAttempt: Object.freeze({ sessionRef, operationRef, attemptRef, state: "prepared" }), target: Object.freeze({ kind: "network", origin }), request: Object.freeze({ adapterRef: receipt.adapterRef, routeProfileRef, networkRequestDigest: networkDigest.value.networkRequestDigest, requestBodyDigest: wire.bodyDigest, credentialRef: receipt.credentialRef, credentialUseTokenRef: credentialUse.credentialUseTokenRef, credentialAuthorizationReceiptDigest: credentialUse.receiptDigest, hostCapabilityDigest: bindingPayload.runtimeIdentity.namespaceDigest, expiresAtMs: credentialUse.expiresAtMs }), dispatch: Object.freeze({ idempotencyKey }) });
      try { authority = closedAuthority(await Promise.resolve(invoke(bindingPayload.authorityPreparation, "prepare", authorityPrepareCommand))); }
      catch {
        try { authority = closedAuthority(await Promise.resolve(invoke(bindingPayload.authorityPreparation, "prepare", authorityPrepareCommand))); }
        catch { return reconTerminal(operationRef, attemptRef, "dispatch_prepare"); }
      }
      if (!authority) return reconTerminal(operationRef, attemptRef, "dispatch_prepare");
      if (authority.kind === "deny" || authority.kind === "ask") return failPreparedStart("NETWORK_DENIED");
      if (authority.kind === "unavailable") return failPreparedStart("NETWORK_ENFORCEMENT_UNAVAILABLE");
      if (authority.kind !== "authorized") return reconTerminal(operationRef, attemptRef, "dispatch_prepare");
      if (!sameRef(authority.authorityBindingRef, authorityBindingRef) || authority.currentEffectRef.id !== authority.originalPreparedEffectRef.id) return reconTerminal(operationRef, attemptRef, "dispatch_prepare");
      const digests = computeModelNetworkPreparationDigestsV1(Object.freeze({ schemaVersion: 1, runtimeInstanceRef, operationRef, attemptRef: originalPreparedAttemptRef, resolutionUseReceiptDigest: receipt.receiptDigest, adapterRef: receipt.adapterRef, routeProfileRef, routeKey, headerName: "content-type", headerValue: "application/json", requestBodyDigest: wire.bodyDigest, connectTimeoutMs: timeouts.connectMs, idleTimeoutMs: timeouts.idleMs, totalTimeoutMs: timeouts.totalMs, credentialUseTokenRef: credentialUse.credentialUseTokenRef, credentialAuthorizationReceiptDigest: credentialUse.receiptDigest, enforcementLeaseRef: authority.sandboxLeaseRef, policyReceiptRef: authority.policyReceiptRef, effectRef: authority.originalPreparedEffectRef, targetFingerprint: authority.targetFingerprint, hostCapabilityDigest: bindingPayload.runtimeIdentity.namespaceDigest, expiresAtMs: credentialUse.expiresAtMs }));
      if (digests.status !== "ok" || digests.value.networkRequestDigest !== networkDigest.value.networkRequestDigest) return reconTerminal(operationRef, attemptRef, "network_prepare");
      const guardCheck = computeModelNetworkGuardDigestV1(Object.freeze({ schemaVersion: 1, networkRequestDigest: networkDigest.value.networkRequestDigest, credentialUseTokenRef: credentialUse.credentialUseTokenRef, credentialAuthorizationReceiptDigest: credentialUse.receiptDigest, enforcementLeaseRef: authority.sandboxLeaseRef, policyReceiptRef: authority.policyReceiptRef, effectRef: authority.originalPreparedEffectRef, targetFingerprint: authority.targetFingerprint, hostCapabilityDigest: bindingPayload.runtimeIdentity.namespaceDigest, expiresAtMs: credentialUse.expiresAtMs }));
      const dispatchCheck = computeModelNetworkDispatchFingerprintV1(Object.freeze({ schemaVersion: 1, attemptRef: originalPreparedAttemptRef, dispatchFenceRef: authority.dispatchFenceRef, networkRequestDigest: digests.value.networkRequestDigest, guardDigest: digests.value.guardDigest }));
      if (guardCheck.status !== "ok" || guardCheck.value.guardDigest !== digests.value.guardDigest || dispatchCheck.status !== "ok" || dispatchCheck.value.dispatchFingerprint !== authority.dispatchFingerprint) return reconTerminal(operationRef, attemptRef, "network_prepare");
      requireBinding(runtimeBinding);
      let networkPreparation: Readonly<{ ref: ExactRef<"model-network-preparation"> }> | undefined;
      try { networkPreparation = closedNetworkPreparation(await Promise.resolve(invoke(bindingPayload.modelNetworkHost, "prepare", Object.freeze({ schemaVersion: 1, attemptRef: originalPreparedAttemptRef, routeKey, profileRef: routeProfileRef, networkRequestDigest: digests.value.networkRequestDigest, guardDigest: digests.value.guardDigest, receiptDigest: digests.value.receiptDigest, authorityBindingRef: authority.authorityBindingRef, authorityBindingDigest: authority.authorityBindingDigest, dispatchFingerprint: authority.dispatchFingerprint }))), Object.freeze({ attemptRef: originalPreparedAttemptRef, routeKey, routeProfileRef, networkRequestDigest: digests.value.networkRequestDigest, guardDigest: digests.value.guardDigest, receiptDigest: digests.value.receiptDigest })); }
      catch { return reconTerminal(operationRef, attemptRef, "network_prepare"); }
      if (!networkPreparation) return reconTerminal(operationRef, attemptRef, "network_prepare");
      let marked: M2OperationMutationFactV1;
      const markCommand = Object.freeze({ operationRef, attemptRef, dispatchFingerprint: authority.dispatchFingerprint, idempotencyKey: operationKeys.markDispatched });
      try { marked = await callOperation(capturedOperations, "markDispatched", markCommand, { sessionRef, operationId, attemptId }); }
      catch {
        try {
          const snapshot = closedBindingSnapshot(await Promise.resolve(invoke(bindingPayload.authorityPreparation, "inspectBinding", Object.freeze({ schemaVersion: 1, authorityBindingRef }))));
          if (!snapshot || !sameRef(snapshot.authorityBindingRef, authorityBindingRef) || !sameRef(snapshot.attemptRef, originalPreparedAttemptRef)
            || snapshot.authorityBindingDigest !== authority.authorityBindingDigest || snapshot.dispatchFingerprint !== authority.dispatchFingerprint) return reconTerminal(operationRef, attemptRef, "dispatch_mark", networkPreparation.ref);
        } catch { /* response loss remains inspection/reconciliation-only */ }
        return reconTerminal(operationRef, attemptRef, "dispatch_mark", networkPreparation.ref);
      }
      if (marked.disposition !== "applied") {
        const ownerCurrent = acceptCurrentPair(marked);
        if (!ownerCurrent || ownerCurrent.kind !== originalPreparedAttemptRef.kind || ownerCurrent.id !== originalPreparedAttemptRef.id) return reconTerminal(operationRef, attemptRef, "dispatch_mark", networkPreparation.ref);
        try {
          const snapshot = closedBindingSnapshot(await Promise.resolve(invoke(bindingPayload.authorityPreparation, "inspectBinding", Object.freeze({ schemaVersion: 1, authorityBindingRef }))));
          if (!snapshot || !sameRef(snapshot.attemptRef, originalPreparedAttemptRef) || snapshot.authorityBindingDigest !== authority.authorityBindingDigest
            || snapshot.dispatchFingerprint !== authority.dispatchFingerprint) return reconTerminal(operationRef, attemptRef, "dispatch_mark", networkPreparation.ref);
        } catch { /* non-applied mark never gains execute authority */ }
        return reconTerminal(operationRef, attemptRef, "dispatch_mark", networkPreparation.ref);
      }
      const liveAttemptRef = acceptCurrentPair(marked);
      if (!liveAttemptRef || liveAttemptRef.kind !== originalPreparedAttemptRef.kind || liveAttemptRef.id !== originalPreparedAttemptRef.id) return reconTerminal(operationRef, attemptRef, "dispatch_mark", networkPreparation.ref);
      requireBinding(runtimeBinding);
      let open: any;
      try { open = await Promise.resolve(invoke(bindingPayload.modelNetworkHost, "execute", Object.freeze({ schemaVersion: 1, attemptRef: liveAttemptRef, ref: networkPreparation.ref, networkRequestDigest: digests.value.networkRequestDigest, guardDigest: digests.value.guardDigest, receiptDigest: digests.value.receiptDigest, dispatchFingerprint: authority.dispatchFingerprint, authorityBindingRef: authority.authorityBindingRef, authorityBindingDigest: authority.authorityBindingDigest, useTokenRef: credentialUse.credentialUseTokenRef, credentialRef: receipt.credentialRef, sandboxLeaseRef: authority.sandboxLeaseRef, policyReceiptRef: authority.policyReceiptRef, effectRef: authority.currentEffectRef, dispatchFenceRef: authority.dispatchFenceRef, targetFingerprint: authority.targetFingerprint, connectTimeoutMs: timeouts.connectMs, idleTimeoutMs: timeouts.idleMs, totalTimeoutMs: timeouts.totalMs, requestBodyDigest: wire.bodyDigest, body: toBase64(wire.body) }))); }
      catch {
        try {
          await inspectAndCompleteAuthority("unknown", Object.freeze({ authorityBindingDigest: authority.authorityBindingDigest, originalPreparedEffectRef: authority.originalPreparedEffectRef }));
        } catch { /* response loss is never converted into replay authority */ }
        const terminal = reconTerminal(operationRef, attemptRef, "network_execute", networkPreparation.ref);
        try { await callOperation(capturedOperations, "markAttemptUnknown", Object.freeze({ operationRef, attemptRef, evidenceDigest: terminal.receiptDigest, reasonCode: "unknown", idempotencyKey: operationKeys.markUnknown }), { sessionRef, operationId, attemptId }); } catch { /* durable reconciliation terminal remains unchanged */ }
        return terminal;
      }
      if (open?.status === "unknown") {
        try {
          const completion = await inspectAndCompleteAuthority("unknown", Object.freeze({ authorityBindingDigest: authority.authorityBindingDigest, originalPreparedEffectRef: authority.originalPreparedEffectRef }));
          if (!completion || completion.kind !== "reconciliation_required") return reconTerminal(operationRef, attemptRef, "network_execute", networkPreparation.ref, open.dispatchReceiptRef);
        } catch { return reconTerminal(operationRef, attemptRef, "network_execute", networkPreparation.ref, open.dispatchReceiptRef); }
        const terminal = reconTerminal(operationRef, attemptRef, "network_execute", networkPreparation.ref, open.dispatchReceiptRef);
        try { await callOperation(capturedOperations, "markAttemptUnknown", Object.freeze({ operationRef, attemptRef, evidenceDigest: terminal.receiptDigest, reasonCode: "unknown", idempotencyKey: operationKeys.markUnknown }), { sessionRef, operationId, attemptId }); } catch { /* the same reconciliation terminal remains authoritative */ }
        return terminal;
      }
      if (open?.status === "known_not_dispatched") {
        try {
          const completion = await inspectAndCompleteAuthority("cancelled", Object.freeze({ authorityBindingDigest: authority.authorityBindingDigest, originalPreparedEffectRef: authority.originalPreparedEffectRef }));
          if (!completion || completion.kind !== "settled") return reconTerminal(operationRef, attemptRef, "network_execute", networkPreparation.ref, open.dispatchReceiptRef);
        } catch { return reconTerminal(operationRef, attemptRef, "network_execute", networkPreparation.ref, open.dispatchReceiptRef); }
        return settleFailed("NETWORK_ENFORCEMENT_UNAVAILABLE");
      }
      if (open?.status !== "dispatched") {
        try { await inspectAndCompleteAuthority("unknown", Object.freeze({ authorityBindingDigest: authority.authorityBindingDigest, originalPreparedEffectRef: authority.originalPreparedEffectRef })); } catch { /* stable reconciliation below */ }
        return reconTerminal(operationRef, attemptRef, "network_execute", networkPreparation.ref);
      }
      const liveDispatchReceiptRef = copyRef(open.dispatchReceiptRef, "model-network-dispatch");
      if (!liveDispatchReceiptRef || liveDispatchReceiptRef.id !== `mndisp:${attemptRef.id}` || liveDispatchReceiptRef.revision !== attemptRef.revision) {
        try { await inspectAndCompleteAuthority("unknown", Object.freeze({ authorityBindingDigest: authority.authorityBindingDigest, originalPreparedEffectRef: authority.originalPreparedEffectRef })); } catch { /* malformed Host receipt stays reconciliation-only */ }
        return reconTerminal(operationRef, attemptRef, "network_execute", networkPreparation.ref);
      }
      const artifactDecoder = createProviderArtifactDecoderV1(); let artifactState = artifactDecoder.create(Object.freeze({ schemaVersion: 1, sessionRef, operationRef, attemptRef })); let providerState = wireState;
      let artifact: ReturnType<typeof artifactDecoder.finalize> | undefined;
      try {
        if (open.frames) for await (const rawFrame of open.frames as AsyncIterable<unknown>) { const transition = Reflect.apply(provider.methods.consume!, provider.receiver, [validateProviderWireFrame(rawFrame), providerState]) as any; providerState = transition.state; artifactState = artifactDecoder.consume(transition.events, artifactState); }
        const result = Reflect.apply(provider.methods.finalize!, provider.receiver, [providerState]);
        artifact = artifactDecoder.finalize(result, artifactState);
      } catch { /* foreign Provider finalize has no inspection Contract and is never replayed */ }
      if (!artifact) {
        try { await inspectAndCompleteAuthority("dispatched", Object.freeze({ authorityBindingDigest: authority.authorityBindingDigest, originalPreparedEffectRef: authority.originalPreparedEffectRef })); } catch { /* stable reconciliation below */ }
        return reconTerminal(operationRef, attemptRef, "provider_finalize", networkPreparation.ref, open.dispatchReceiptRef);
      }

      let completion: M2ModelNetworkAuthorityCompletionResultV1 | undefined;
      try { completion = await inspectAndCompleteAuthority("dispatched", Object.freeze({ authorityBindingDigest: authority.authorityBindingDigest, originalPreparedEffectRef: authority.originalPreparedEffectRef })); }
      catch {
        try { completion = await inspectAndCompleteAuthority("dispatched", Object.freeze({ authorityBindingDigest: authority.authorityBindingDigest, originalPreparedEffectRef: authority.originalPreparedEffectRef })); }
        catch { return reconTerminal(operationRef, attemptRef, "network_execute", networkPreparation.ref, open.dispatchReceiptRef); }
      }
      if (!completion || completion.kind !== "settled") return reconTerminal(operationRef, attemptRef, "network_execute", networkPreparation.ref, open.dispatchReceiptRef);

      const resourceCommand = Object.freeze({ schemaVersion: 1, artifact, ...(start.signal ? { signal: start.signal } : {}) });
      let resource: unknown;
      try { resource = await Promise.resolve(invoke(capturedResultResources, "create", resourceCommand)); }
      catch {
        try { resource = await Promise.resolve(invoke(capturedResultResources, "create", resourceCommand)); }
        catch { return reconTerminal(operationRef, attemptRef, "result_resource", networkPreparation.ref, open.dispatchReceiptRef); }
      }
      const resourceReceipt = closedResultResourceReceipt(resource, Object.freeze({ artifactFingerprint: artifact.artifactFingerprint, contentDigest: artifact.text.contentDigest, byteLength: artifact.text.utf8Bytes }));
      if (!resourceReceipt) return reconTerminal(operationRef, attemptRef, "result_resource", networkPreparation.ref, open.dispatchReceiptRef);
      const resultResourceRef = resourceReceipt.resourceRef;
      const resultRefs = Object.freeze([resultResourceRef]);

      if (artifact.terminal === "finished" && start.structuredMode.kind !== "none") {
        const structuredCommand = Object.freeze({ schemaVersion: 1, resultRef: resultResourceRef });
        try { await Promise.resolve(invoke(capturedStructuredOutput, "finalize", structuredCommand)); }
        catch { return reconTerminal(operationRef, attemptRef, "structured_output", networkPreparation.ref, open.dispatchReceiptRef, resultRefs); }
      }

      const usageCommand = Object.freeze({ schemaVersion: 1, artifact, sessionRef, operationRef, attemptRef, resolution: Object.freeze({ receipt: resolvedUse.receipt, frozenModel: resolvedUse.frozenModel }) });
      let usageReceipt: unknown;
      try { usageReceipt = await Promise.resolve(invoke(capturedUsage, "commit", usageCommand)); }
      catch (error) {
        try { usageReceipt = await Promise.resolve(invoke(capturedUsage, "commit", usageCommand)); }
        catch { return errorCode(error) === "USAGE_UNAVAILABLE" ? settleFailed("USAGE_UNAVAILABLE", resultRefs) : reconTerminal(operationRef, attemptRef, "usage_commit", networkPreparation.ref, open.dispatchReceiptRef, resultRefs); }
      }
      const expectedFrozenBundleRef = copyRef(receipt.frozenBundleRef, "frozen-resource-bundle");
      const expectedModelRef = copyRef(receipt.modelRef, "model");
      const expectedAdapterRef = copyRef(receipt.adapterRef, "provider-adapter");
      const decodedUsageReceipt = expectedFrozenBundleRef && expectedModelRef && expectedAdapterRef && isDigest(receipt.receiptDigest)
        && isDigest(receipt.frozenBundleReceiptDigest) && isDigest(receipt.modelFingerprint) && typeof receipt.providerId === "string"
        && isDigest(receipt.adapterDescriptorDigest)
        ? closedUsageReceipt(usageReceipt, Object.freeze({
            operationRef,
            attemptRef,
            terminalFingerprint: artifact.artifactFingerprint,
            resolutionReceiptDigest: receipt.receiptDigest,
            frozenBundleRef: expectedFrozenBundleRef,
            frozenBundleReceiptDigest: receipt.frozenBundleReceiptDigest,
            modelRef: expectedModelRef,
            modelFingerprint: receipt.modelFingerprint,
            providerId: receipt.providerId,
            adapterRef: expectedAdapterRef,
            adapterDescriptorDigest: receipt.adapterDescriptorDigest,
          }))
        : undefined;
      if (!decodedUsageReceipt) return reconTerminal(operationRef, attemptRef, "usage_commit", networkPreparation.ref, open.dispatchReceiptRef, resultRefs);
      const usageReceiptRef = decodedUsageReceipt.ref;
      const usageReceiptDigest = decodedUsageReceipt.receiptDigest;
      const usageRefs = Object.freeze([usageReceiptRef]);

      const usageDigests = Object.freeze([usageReceiptDigest]);
      if (artifact.terminal === "failed") return settleFailed("PROVIDER_ERROR", resultRefs, usageRefs, usageDigests);
      if (artifact.terminal === "cancelled") return settleCancelled(cancellationCodeFor(artifact.reason), resultRefs, usageRefs, usageDigests);
      const preOperationRef = operationRef; const preAttemptRef = attemptRef;
      const settlementIntentFingerprint = computeM2ModelCallSettlementIntentFingerprintV1(Object.freeze([1, "settle-attempt", "completed", preOperationRef, preAttemptRef, resultResourceRef, resultRefs, usageRefs, usageDigests])); if (!settlementIntentFingerprint) return reconcile();
      const settleCommand = Object.freeze({ operationRef: preOperationRef, attemptRef: preAttemptRef, outcome: Object.freeze({ kind: "completed", terminalResultRef: resultResourceRef }), usageReceiptRefs: usageRefs, usageReceiptDigests: usageDigests, resultResourceRefs: resultRefs, terminalFingerprint: settlementIntentFingerprint, idempotencyKey: operationKeys.settleAttempt });
      try { await settleOperationWithReplay(settleCommand); }
      catch { return reconTerminal(operationRef, attemptRef, "operation_settle", networkPreparation.ref, open.dispatchReceiptRef, resultRefs, usageRefs); }
      const receiptDigest = computeM2ModelCallTerminalDigestV1(Object.freeze([1, "completed", operationRef, attemptRef, resultResourceRef, usageReceiptRef])); if (!receiptDigest) return reconcile();
      return Object.freeze({ schemaVersion: 1, kind: "completed", operationRef, attemptRef, resultResourceRef, usageReceiptRef, receiptDigest });
    },

    async prepare(raw: M2ModelCallPreparedInputV1): Promise<M2ModelCallPrepareResultV1> {
      requireBinding(runtimeBinding);
      const prepared = validatePrepared(raw);
      const sessionRef = prepared.sessionRef;
      const operationId = prepared.operationId;
      const attemptId = prepared.attemptId;
      const baseKey = prepared.idempotencyKey;
      const callerFp = prepared.callerInputFingerprint;
      const commandFp = commandFingerprintFor(prepared);
      const prepareKey = preparedOperationKey("prepare", baseKey, null);
      if (!capturedOperations.methods.failAttemptPreparation || !capturedOperations.methods.inspectRetryableAttemptFailure) return reconcile();
      let operationFact: M2OperationMutationFactV1;
      try {
        operationFact = await callOperation(capturedOperations, "prepare", Object.freeze({
          kind: "model_call", sessionRef, operationId, inputFingerprint: commandFp, idempotencyKey: prepareKey,
        }), { sessionRef, operationId });
      } catch (error) { return mapBeforePair(error); }
      let operationRef = operationFact.currentOperationRef;
      const recon = (stage: M2ModelCallReconciliationStageV1, attempt: ExactRef<"attempt"> | null = null): M2ModelCallPrepareResultV1 => preparedRecon(operationRef, attempt, stage);

      try {
        const replayed = await Promise.resolve(invoke(capturedOperations, "replayTerminal", Object.freeze({ schemaVersion: 1, operationRef })));
        const facts = readOperationTerminalFacts(replayed, operationRef);
        if (!facts) return recon("operation_prepare");
        return await projectPreparedTerminal(prepared, commandFp, callerFp, operationRef, facts);
      } catch (error) {
        if (errorCode(error) !== "INVALID_TRANSITION") return recon("operation_prepare");
      }

      let inspectProjection: RetryableInspectProjection | undefined;
      try {
        inspectProjection = closedRetryableInspect(await Promise.resolve(invoke(capturedOperations, "inspectRetryableAttemptFailure", Object.freeze({ schemaVersion: 1, operationRef }))));
        if (!inspectProjection) return recon("attempt_prepare");
      } catch (error) {
        if (errorCode(error) !== "INVALID_TRANSITION") return recon("attempt_prepare");
      }

      if (inspectProjection) {
        if (inspectProjection.retryEligible !== true || inspectProjection.final !== false) return recon("attempt_prepare");
        if (inspectProjection.attemptRef.id === attemptId) {
          const replayProof = terminalProofFor(
            commandFp, callerFp, sessionRef, operationId, attemptId, null, retryPreparationBinding(inspectProjection),
          );
          if (replayProof !== inspectProjection.terminalFingerprint) return recon("attempt_prepare", inspectProjection.attemptRef);
          return retryRequiredResult(inspectProjection);
        }
        const retryFp = safeRetryFingerprintFor(
          commandFp, inspectProjection.operationRef, inspectProjection.attemptRef,
          inspectProjection.terminalFingerprint, inspectProjection.errorCode, attemptId,
        );
        let successor: M2OperationMutationFactV1;
        try {
          successor = await callOperation(capturedOperations, "prepareAttempt", Object.freeze({
            operationRef: inspectProjection.operationRef, attemptId, safeRetryFingerprint: retryFp,
            idempotencyKey: preparedOperationKey("prepare-attempt", baseKey, attemptId),
          }), { sessionRef, operationId, attemptId });
        } catch { return recon("attempt_prepare", inspectProjection.attemptRef); }
        operationRef = successor.currentOperationRef;
        const nextAttempt = attemptFrom(successor);
        if (successor.disposition !== "applied" || !nextAttempt || nextAttempt.id !== attemptId) return recon("attempt_prepare", nextAttempt ?? inspectProjection.attemptRef);
        return await resolveAndMint(prepared, commandFp, callerFp, sessionRef, operationId, attemptId, operationRef, nextAttempt, baseKey);
      }

      let attemptFact: M2OperationMutationFactV1;
      try {
        attemptFact = await callOperation(capturedOperations, "prepareAttempt", Object.freeze({
          operationRef, attemptId, idempotencyKey: preparedOperationKey("prepare-attempt", baseKey, attemptId),
        }), { sessionRef, operationId, attemptId });
      } catch { return recon("attempt_prepare"); }
      operationRef = attemptFact.currentOperationRef;
      const attemptRef = attemptFrom(attemptFact);
      if (!attemptRef) return recon("attempt_prepare");
      if (attemptFact.disposition !== "applied") return recon("attempt_prepare", attemptRef);
      return await resolveAndMint(prepared, commandFp, callerFp, sessionRef, operationId, attemptId, operationRef, attemptRef, baseKey);
    },

    async resume(raw: M2ModelCallResumeInputV1): Promise<M2ModelCallTerminalV1> {
      requireBinding(runtimeBinding);
      if (!deepDataPreflight(raw)) return invalid();
      const values = readClosed(raw, RESUME_KEYS, RESUME_REQUIRED);
      if (!values || values.get("schemaVersion") !== 1) return invalid();
      const context = copyContext(values.get("context"));
      const callerFp = values.get("callerInputFingerprint");
      const signal = values.has("signal") ? values.get("signal") : undefined;
      if (!context || !isDigest(callerFp) || (values.has("signal") && !isRealAbortSignal(signal))) return invalid();
      const payload = readContinuation(values.get("continuation"), source, runtimeBinding);
      if (!sameContext(context, payload.context) || callerFp !== payload.callerInputFingerprint || callerFp !== payload.context.callerInputFingerprint) return invalid();
      let copiedMessages: ReturnType<typeof copyModelInputRequest>;
      try { copiedMessages = copyModelInputRequest(Object.freeze({ sessionRef: payload.sessionRef, messages: values.get("messages") })); }
      catch { return invalid(); }
      consumeContinuation(values.get("continuation") as object);
      let resolvedUse: any; let resolvedInput: any; let provider: Captured<ProviderAdapter> | undefined;
      try {
        resolvedUse = await Promise.resolve(invoke(capturedResolution, "prepareUse", payload.receipt));
        resolvedInput = await Promise.resolve(invoke(capturedModelInput, "resolve", Object.freeze({ sessionRef: payload.sessionRef, messages: copiedMessages.messages })));
        const lease = readClosed(resolvedUse, ["schemaVersion", "receipt", "frozenModel", "modelUseDigest", "providerLeaseDigest", "providerUseLease"]);
        const providerLease = lease ? readClosed(lease.get("providerUseLease"), ["schemaVersion", "ref", "runtimeInstanceId", "descriptorDigest", "implementationFingerprint", "attachmentReceiptDigest", "leaseDigest", "adapter"]) : undefined;
        provider = captureProvider(providerLease?.get("adapter"));
        if (!lease || !providerLease || !provider) return reconTerminal(payload.operationRef, payload.attemptRef, "input");
      } catch { return reconTerminal(payload.operationRef, payload.attemptRef, "input"); }
      return resumeAfterResolution(payload, resolvedUse, resolvedInput, provider, signal as AbortSignal | undefined);
    },

    async abandon(raw: M2ModelCallAbandonInputV1): Promise<M2ModelCallPrepareResultV1> {
      requireBinding(runtimeBinding);
      if (!deepDataPreflight(raw)) return invalid();
      const values = readClosed(raw, ABANDON_KEYS);
      if (!values || values.get("schemaVersion") !== 1) return invalid();
      const context = copyContext(values.get("context"));
      const callerFp = values.get("callerInputFingerprint");
      const disposition = values.get("disposition");
      const reasonDigest = values.get("reasonDigest");
      if (!context || !isDigest(callerFp) || !isDigest(reasonDigest)
        || typeof disposition !== "string" || !ABANDON_DISPOSITIONS.includes(disposition as M2ModelCallAbandonDispositionV1)) return invalid();
      const payload = readContinuation(values.get("continuation"), source, runtimeBinding);
      if (!sameContext(context, payload.context) || callerFp !== payload.callerInputFingerprint) return invalid();
      if (!capturedOperations.methods.failAttemptPreparation) return reconcile();
      consumeContinuation(values.get("continuation") as object);
      const typedDisposition = disposition as M2ModelCallAbandonDispositionV1;
      const resolutionBinding = resolutionBindingFrom(payload.receipt);
      const attemptKey = preparedOperationKey(
        typedDisposition === "input_source_failed" || typedDisposition === "input_source_invalid" ? "fail-preparation" : "cancel",
        payload.baseIdempotencyKey,
        payload.attemptId,
      );
      if (typedDisposition === "input_source_failed" || typedDisposition === "input_source_invalid") {
        const code = typedDisposition === "input_source_failed" ? "MODEL_INPUT_SOURCE_FAILED" : "MODEL_INPUT_SOURCE_INVALID";
        const terminalBinding = failedOperationBinding(code, reasonDigest as Digest);
        const proof = terminalProofFor(
          payload.preparedCommandFingerprint, payload.callerInputFingerprint, payload.sessionRef,
          payload.operationId, payload.attemptId, resolutionBinding, terminalBinding,
        );
        try {
          await callOperation(capturedOperations, "failAttemptPreparation", Object.freeze({
            operationRef: payload.operationRef, attemptRef: payload.attemptRef, errorCode: code,
            retryEligible: false, final: true, terminalFingerprint: proof, causeRef: reasonDigest, idempotencyKey: attemptKey,
          }), { sessionRef: payload.sessionRef, operationId: payload.operationId, attemptId: payload.attemptId });
        } catch { return preparedRecon(payload.operationRef, payload.attemptRef, "operation_settle"); }
        return abandonedResult(payload.context, typedDisposition, proof);
      }
      const reasonCode = abandonReasonCode(typedDisposition, reasonDigest as Digest);
      const terminalBinding = cancelledOperationBinding(reasonCode);
      const proof = terminalProofFor(
        payload.preparedCommandFingerprint, payload.callerInputFingerprint, payload.sessionRef,
        payload.operationId, payload.attemptId, resolutionBinding, terminalBinding,
      );
      try {
        await callOperation(capturedOperations, "cancel", Object.freeze({
          operationRef: payload.operationRef, attemptRef: payload.attemptRef, terminalFingerprint: proof,
          reasonCode, idempotencyKey: attemptKey,
        }), { sessionRef: payload.sessionRef, operationId: payload.operationId, attemptId: payload.attemptId });
      } catch { return preparedRecon(payload.operationRef, payload.attemptRef, "operation_settle"); }
      return abandonedResult(payload.context, typedDisposition, proof);
    },
  });
  return source;

  async function projectPreparedTerminal(
    prepared: M2ModelCallPreparedInputV1,
    commandFp: Digest,
    callerFp: Digest,
    operationRef: ExactRef<"operation">,
    facts: OperationTerminalFacts,
  ): Promise<M2ModelCallPrepareResultV1> {
    const nullProof = terminalProofFor(commandFp, callerFp, prepared.sessionRef, prepared.operationId, facts.attemptRef.id, null, facts.terminalBinding);
    if (nullProof === facts.storedFingerprint) {
      const abandonDisposition = facts.kind === "failed"
        ? abandonDispositionFromTerminal((facts.terminalBinding.errorCode as string | undefined), facts.terminalBinding.causeRef as string | undefined, undefined)
        : facts.kind === "cancelled"
          ? abandonDispositionFromTerminal(undefined, undefined, facts.terminalBinding.reasonCode as string | undefined)
          : undefined;
      if (abandonDisposition) return preparedRecon(operationRef, facts.attemptRef, "operation_prepare");
      if (facts.kind === "failed" && typeof facts.terminalBinding.errorCode === "string" && FINAL_RESOLUTION_CODE_SET.has(facts.terminalBinding.errorCode)) {
        return terminalWithoutContextResult(facts.operationRef, facts.attemptRef, facts.terminalBinding.errorCode as M2ModelCallFailureCodeV1, facts.storedFingerprint);
      }
      return preparedRecon(operationRef, facts.attemptRef, "operation_prepare");
    }
    const failedCode = facts.kind === "failed" ? facts.terminalBinding.errorCode as string | undefined : undefined;
    const reasonCode = facts.kind === "cancelled" ? facts.terminalBinding.reasonCode as string | undefined : undefined;
    if (!familyCanBear(failedCode, reasonCode, facts.kind) || !capturedResolution.methods.replayByKey) return preparedRecon(operationRef, facts.attemptRef, "resolution");
    let replayed: unknown;
    try {
      replayed = await Promise.resolve(invoke(capturedResolution, "replayByKey", Object.freeze({
        schemaVersion: 1, sessionRef: prepared.sessionRef, operationRef, selection: prepared.selection,
        requiredCapabilities: prepared.requiredCapabilities, idempotencyKey: prepared.idempotencyKey,
      })));
    } catch { return preparedRecon(operationRef, facts.attemptRef, "resolution"); }
    const header = readClosed(replayed, ["kind", "receipt"], ["kind"]);
    if (!header || header.get("kind") !== "present") return preparedRecon(operationRef, facts.attemptRef, "resolution");
    const receipt = closedResolutionReceipt(header.get("receipt"));
    if (!receipt) return preparedRecon(operationRef, facts.attemptRef, "resolution");
    const binding = resolutionBindingFrom(receipt);
    const nonNullProof = terminalProofFor(commandFp, callerFp, prepared.sessionRef, prepared.operationId, facts.attemptRef.id, binding, facts.terminalBinding);
    if (nonNullProof !== facts.storedFingerprint) return preparedRecon(operationRef, facts.attemptRef, "resolution");
    const context = preparedContextFrom(facts.operationRef, facts.attemptRef, receipt, commandFp, callerFp);
    const abandonDisposition = abandonDispositionFromTerminal(failedCode, facts.terminalBinding.causeRef as string | undefined, reasonCode);
    if (abandonDisposition) return abandonedResult(context, abandonDisposition, nonNullProof);
    return terminalWithContextResult(context, facts.modelTerminal);
  }

  async function resolveAndMint(
    prepared: M2ModelCallPreparedInputV1,
    commandFp: Digest,
    callerFp: Digest,
    sessionRef: ExactRef<"session">,
    operationId: string,
    attemptId: string,
    operationRef: ExactRef<"operation">,
    attemptRef: ExactRef<"attempt">,
    baseKey: string,
  ): Promise<M2ModelCallPrepareResultV1> {
    let receipt: ModelResolutionReceiptV1 | undefined;
    try {
      receipt = closedResolutionReceipt(await Promise.resolve(invoke(capturedResolution, "resolve", Object.freeze({
        schemaVersion: 1, sessionRef, operationRef, selection: prepared.selection,
        requiredCapabilities: prepared.requiredCapabilities, idempotencyKey: baseKey,
      }))));
      if (!receipt) return preparedRecon(operationRef, attemptRef, "resolution");
    } catch (error) {
      const classified = classifyPreDispatchResolutionError(error);
      if (classified) {
        const retry = RETRY_RESOLUTION_CODE_SET.has(classified);
        return failPreparedAttempt(commandFp, callerFp, sessionRef, operationId, attemptId, operationRef, attemptRef, baseKey, classified, retry, !retry);
      }
      return preparedRecon(operationRef, attemptRef, "resolution");
    }
    const context = preparedContextFrom(operationRef, attemptRef, receipt, commandFp, callerFp);
    const continuation = mintContinuation(Object.freeze({
      source, runtimeBinding, prepared, context, receipt, preparedCommandFingerprint: commandFp,
      callerInputFingerprint: callerFp, sessionRef, operationId, attemptId, operationRef, attemptRef, baseIdempotencyKey: baseKey,
    }));
    return readyResult(context, continuation);
  }

  async function failPreparedAttempt(
    commandFp: Digest,
    callerFp: Digest,
    sessionRef: ExactRef<"session">,
    operationId: string,
    attemptId: string,
    operationRef: ExactRef<"operation">,
    attemptRef: ExactRef<"attempt">,
    baseKey: string,
    code: string,
    retryEligible: boolean,
    final: boolean,
  ): Promise<M2ModelCallPrepareResultV1> {
    const proofBinding = retryEligible
      ? Object.freeze({
          kind: "retryable_preparation_failure",
          errorCode: code,
          retryEligible: true as const,
          final: false as const,
          resultResourceRefs: Object.freeze([]),
          usageReceiptRefs: Object.freeze([]),
          usageReceiptDigests: Object.freeze([]),
        })
      : failedOperationBinding(code, undefined);
    const proof = terminalProofFor(commandFp, callerFp, sessionRef, operationId, attemptId, null, proofBinding);
    let failed: M2OperationMutationFactV1;
    try {
      failed = await callOperation(capturedOperations, "failAttemptPreparation", Object.freeze({
        operationRef, attemptRef, errorCode: code, retryEligible, final, terminalFingerprint: proof,
        idempotencyKey: preparedOperationKey("fail-preparation", baseKey, attemptId),
      }), { sessionRef, operationId, attemptId });
    } catch { return preparedRecon(operationRef, attemptRef, "attempt_prepare"); }
    const currentOperationRef = failed.currentOperationRef;
    const currentAttemptRef = attemptFrom(failed) ?? attemptRef;
    if (retryEligible) {
      let inspect: RetryableInspectProjection | undefined;
      try {
        inspect = closedRetryableInspect(await Promise.resolve(invoke(capturedOperations, "inspectRetryableAttemptFailure", Object.freeze({ schemaVersion: 1, operationRef: currentOperationRef }))));
      } catch { return preparedRecon(currentOperationRef, currentAttemptRef, "attempt_prepare"); }
      if (!inspect || inspect.retryEligible !== true || inspect.final !== false) return preparedRecon(currentOperationRef, currentAttemptRef, "attempt_prepare");
      if (proof !== inspect.terminalFingerprint) return preparedRecon(currentOperationRef, currentAttemptRef, "attempt_prepare");
      return retryRequiredResult(inspect);
    }
    return terminalWithoutContextResult(currentOperationRef, currentAttemptRef, code as M2ModelCallFailureCodeV1, proof);
  }

  async function resumeAfterResolution(
    payload: ContinuationPayload,
    resolvedUse: any,
    resolvedInput: any,
    provider: Captured<ProviderAdapter>,
    signal: AbortSignal | undefined,
  ): Promise<M2ModelCallTerminalV1> {
    const sessionRef = payload.sessionRef;
    const operationId = payload.operationId;
    const attemptId = payload.attemptId;
    let operationRef = payload.operationRef;
    let attemptRef = payload.attemptRef;
    const originalPreparedAttemptRef = payload.attemptRef;
    const idempotencyKey = payload.baseIdempotencyKey;
    const resolutionBinding = resolutionBindingFrom(payload.receipt);
    const operationKeys = Object.freeze({
      markDispatched: preparedOperationKey("mark-dispatched", idempotencyKey, attemptId),
      markUnknown: preparedOperationKey("mark-unknown", idempotencyKey, attemptId),
      settleAttempt: preparedOperationKey("settle-attempt", idempotencyKey, attemptId),
      failPreparation: preparedOperationKey("fail-preparation", idempotencyKey, attemptId),
    });
    const acceptCurrentPair = (fact: M2OperationMutationFactV1): ExactRef<"attempt"> | undefined => {
      const nextAttempt = attemptFrom(fact);
      if (!nextAttempt) return undefined;
      operationRef = fact.currentOperationRef;
      attemptRef = nextAttempt;
      return nextAttempt;
    };
    const settleOperationWithReplay = async (command: unknown): Promise<M2OperationMutationFactV1> => {
      let fact: M2OperationMutationFactV1;
      try { fact = await callOperation(capturedOperations, "settleAttempt", command, { sessionRef, operationId, attemptId }); }
      catch { fact = await callOperation(capturedOperations, "settleAttempt", command, { sessionRef, operationId, attemptId }); }
      if (!acceptCurrentPair(fact)) return reconcile();
      return fact;
    };
    const settleFailed = async (
      code: M2ModelCallFailureCodeV1,
      resultResourceRefs: readonly ExactRef<"result-resource">[] = Object.freeze([]),
      usageReceiptRefs: readonly ExactRef<"usage-receipt">[] = Object.freeze([]),
      usageReceiptDigests: readonly Digest[] = Object.freeze([]),
    ): Promise<M2ModelCallTerminalV1> => {
      const preOperationRef = operationRef; const preAttemptRef = attemptRef;
      const frozenResults = Object.freeze([...resultResourceRefs]); const frozenUsageRefs = Object.freeze([...usageReceiptRefs]); const frozenUsageDigests = Object.freeze([...usageReceiptDigests]);
      const terminalBinding = failedOperationBinding(code, undefined, frozenResults, frozenUsageRefs, frozenUsageDigests);
      const terminalFingerprint = terminalProofFor(
        payload.preparedCommandFingerprint, payload.callerInputFingerprint, sessionRef,
        operationId, attemptId, resolutionBinding, terminalBinding,
      );
      const command = Object.freeze({ operationRef: preOperationRef, attemptRef: preAttemptRef, outcome: Object.freeze({ kind: "failed", errorCode: code, retryEligible: false, final: true }), usageReceiptRefs: frozenUsageRefs, usageReceiptDigests: frozenUsageDigests, resultResourceRefs: frozenResults, terminalFingerprint, idempotencyKey: operationKeys.settleAttempt });
      try {
        await settleOperationWithReplay(command);
        return failedTerminal(operationRef, attemptRef, code, resultResourceRefs, usageReceiptRefs);
      } catch { return reconTerminal(operationRef, attemptRef, "operation_settle", undefined, undefined, resultResourceRefs, usageReceiptRefs); }
    };
    const settleCancelled = async (
      code: "MODEL_CANCELLED" | "MODEL_TIMEOUT",
      resultResourceRefs: readonly ExactRef<"result-resource">[] = Object.freeze([]),
      usageReceiptRefs: readonly ExactRef<"usage-receipt">[] = Object.freeze([]),
      usageReceiptDigests: readonly Digest[] = Object.freeze([]),
    ): Promise<M2ModelCallTerminalV1> => {
      const preOperationRef = operationRef; const preAttemptRef = attemptRef;
      const frozenResults = Object.freeze([...resultResourceRefs]); const frozenUsageRefs = Object.freeze([...usageReceiptRefs]); const frozenUsageDigests = Object.freeze([...usageReceiptDigests]);
      const terminalBinding = cancelledOperationBinding(code, frozenResults, frozenUsageRefs, frozenUsageDigests);
      const terminalFingerprint = terminalProofFor(
        payload.preparedCommandFingerprint, payload.callerInputFingerprint, sessionRef,
        operationId, attemptId, resolutionBinding, terminalBinding,
      );
      const command = Object.freeze({ operationRef: preOperationRef, attemptRef: preAttemptRef, outcome: Object.freeze({ kind: "cancelled", reasonCode: code }), usageReceiptRefs: frozenUsageRefs, usageReceiptDigests: frozenUsageDigests, resultResourceRefs: frozenResults, terminalFingerprint, idempotencyKey: operationKeys.settleAttempt });
      try {
        await settleOperationWithReplay(command);
        return cancelledTerminal(operationRef, attemptRef, code, resultResourceRefs, usageReceiptRefs);
      } catch { return reconTerminal(operationRef, attemptRef, "operation_settle", undefined, undefined, resultResourceRefs, usageReceiptRefs); }
    };
    const failPreparedResume = async (code: M2ModelCallFailureCodeV1): Promise<M2ModelCallTerminalV1> => {
      const preOperationRef = operationRef; const preAttemptRef = attemptRef;
      const terminalBinding = failedOperationBinding(code, undefined);
      const terminalFingerprint = terminalProofFor(
        payload.preparedCommandFingerprint, payload.callerInputFingerprint, sessionRef,
        operationId, attemptId, resolutionBinding, terminalBinding,
      );
      try {
        const failed = await callOperation(capturedOperations, "failAttemptPreparation", Object.freeze({
          operationRef: preOperationRef, attemptRef: preAttemptRef, errorCode: code, retryEligible: false, final: true,
          terminalFingerprint, idempotencyKey: operationKeys.failPreparation,
        }), { sessionRef, operationId, attemptId });
        if (!acceptCurrentPair(failed)) return reconTerminal(operationRef, attemptRef, "attempt_prepare");
        return failedTerminal(operationRef, attemptRef, code);
      } catch { return reconTerminal(operationRef, attemptRef, "attempt_prepare"); }
    };
    const authorityBindingRef = stableAuthorityBindingRef(idempotencyKey);
    const completeAuthoritySnapshot = async (
      snapshot: M2ModelNetworkAuthorityBindingInspectionResultV1,
      state: "dispatched" | "unknown" | "cancelled",
      completionKey = idempotencyKey,
    ): Promise<M2ModelNetworkAuthorityCompletionResultV1 | undefined> => {
      const currentEffectRef = await inspectLineage(bindingPayload, snapshot.originalPreparedEffectRef, sessionRef, operationRef, Object.freeze({ policyReceiptRef: snapshot.policyReceiptRef, dispatchFenceRef: snapshot.dispatchFenceRef }));
      requireBinding(runtimeBinding);
      const completed = closedCompletion(await Promise.resolve(invoke(bindingPayload.authorityPreparation, "complete", Object.freeze({
        schemaVersion: 1,
        currentAttempt: Object.freeze({ sessionRef, operationRef, attemptRef, state }),
        authorityBindingRef: snapshot.authorityBindingRef,
        authorityBindingDigest: snapshot.authorityBindingDigest,
        originalPreparedEffectRef: snapshot.originalPreparedEffectRef,
        currentEffectRef,
        dispatchFenceRef: snapshot.dispatchFenceRef,
        dispatchFingerprint: snapshot.dispatchFingerprint,
        idempotencyKey: completionKey,
      }))));
      return completed && completed.kind !== "error" && !sameRef(completed.currentEffectRef, currentEffectRef) ? undefined : completed;
    };
    const inspectAndCompleteAuthority = async (
      state: "dispatched" | "unknown" | "cancelled",
      expected?: Readonly<{ authorityBindingDigest: Digest; originalPreparedEffectRef: ExactRef<"effect"> }>,
    ): Promise<M2ModelNetworkAuthorityCompletionResultV1 | undefined> => {
      requireBinding(runtimeBinding);
      const snapshot = closedBindingSnapshot(await Promise.resolve(invoke(bindingPayload.authorityPreparation, "inspectBinding", Object.freeze({ schemaVersion: 1, authorityBindingRef }))));
      if (!snapshot || !sameRef(snapshot.authorityBindingRef, authorityBindingRef) || !sameRef(snapshot.attemptRef, originalPreparedAttemptRef) ||
        (expected && (snapshot.authorityBindingDigest !== expected.authorityBindingDigest || !sameRef(snapshot.originalPreparedEffectRef, expected.originalPreparedEffectRef)))) return undefined;
      return completeAuthoritySnapshot(snapshot, state);
    };
    const receipt = resolvedUse.receipt; const adapter = provider.receiver as ProviderAdapter; const descriptor = adapter.descriptor;
    const routeKey = descriptor.providerId === "anthropic" ? "anthropic.messages.v1" : "openai.chat-completions.v1";
    const routeProfileRef = Object.freeze({ kind: "model-network-route-profile" as const, id: `mnrp:${routeKey}`, revision: 1 });
    const optionsFingerprint = canonicalDigest("prologue-m2-model-call-options-v1\0", payload.prepared.options); if (!optionsFingerprint) return settleFailed("MODEL_INPUT_INVALID");
    let toolDefinitions: M2FrozenToolSchemaResolutionResultV1["toolDefinitions"] = Object.freeze([]);
    let structuredOutputRequest: Readonly<{ kind: "none" }> | Readonly<{ kind: "native_required" | "validated_json"; outputContract: ExactRef<"contract">; compiledSchema: M2StructuredOutputContractResolutionResultV1["compiledSchema"] }> = Object.freeze({ kind: "none" });
    try {
      if (payload.prepared.frozenTools) {
        const resolved = copyToolSchemaResolution(await Promise.resolve(invoke(capturedToolSchemas, "resolve", Object.freeze({ schemaVersion: 1, sessionRef, bundle: payload.prepared.frozenTools.bundle, tools: payload.prepared.frozenTools.tools }))), payload.prepared.frozenTools);
        if (!resolved) return reconTerminal(operationRef, attemptRef, "input");
        toolDefinitions = resolved.toolDefinitions;
      }
      if (payload.prepared.structuredMode.kind !== "none") {
        const resolved = copyContractSchemaResolution(await Promise.resolve(invoke(capturedContractSchemas, "resolve", Object.freeze({ schemaVersion: 1, outputContract: payload.prepared.structuredMode.outputContract }))), payload.prepared.structuredMode.outputContract);
        if (!resolved) return reconTerminal(operationRef, attemptRef, "input");
        structuredOutputRequest = Object.freeze({ kind: payload.prepared.structuredMode.kind, outputContract: resolved.outputContract, compiledSchema: resolved.compiledSchema });
      }
    } catch (error) {
      const code = errorCode(error);
      if (code === "MODEL_TOOL_DEFINITION_STALE" || code === "MODEL_INPUT_RESOURCE_STALE") return settleFailed(code);
      return reconTerminal(operationRef, attemptRef, "input");
    }
    let preparedWire: any;
    try {
      const request = validateCanonicalModelRequest(Object.freeze({ schemaVersion: 1, callId: stableProviderCallId(operationId, attemptId), adapterRef: receipt.adapterRef, adapterDescriptorDigest: receipt.adapterDescriptorDigest, providerModelName: receipt.providerModelName, messages: resolvedInput.messages, toolDefinitions: toolDefinitions.map((definition) => Object.freeze({ toolRef: definition.toolRef, name: definition.name, description: definition.description, inputSchema: definition.inputSchema })), structuredOutput: structuredOutputRequest, options: payload.prepared.options, modelCapabilityFingerprint: receipt.capabilityFingerprint, optionResolutionFingerprint: optionsFingerprint }));
      preparedWire = Reflect.apply(provider.methods.prepare!, provider.receiver, [request]);
    } catch { return settleFailed("MODEL_INPUT_INVALID"); }
    const wire = preparedWire?.request; const wireState = preparedWire?.state;
    if (!wire || !(wire.body instanceof Uint8Array) || !isDigest(wire.bodyDigest) || wire.routeKey !== routeKey) return reconTerminal(operationRef, attemptRef, "provider_prepare");
    const runtimeInstanceRef = Object.freeze({ kind: "runtime-instance" as const, id: bindingPayload.runtimeIdentity.runtimeInstanceId, revision: 1 });
    const timeouts = payload.prepared.timeouts;
    const networkDigest = computeNetworkRequestDigestV1(Object.freeze({ schemaVersion: 1, runtimeInstanceRef, operationRef, attemptRef: originalPreparedAttemptRef, resolutionUseReceiptDigest: receipt.receiptDigest, adapterRef: receipt.adapterRef, routeProfileRef, routeKey, headerName: "content-type", headerValue: "application/json", requestBodyDigest: wire.bodyDigest, connectTimeoutMs: timeouts.connectMs, idleTimeoutMs: timeouts.idleMs, totalTimeoutMs: timeouts.totalMs }));
    if (networkDigest.status !== "ok") return reconTerminal(operationRef, attemptRef, "provider_prepare");
    let credentialUse: any;
    try { credentialUse = await Promise.resolve(invoke(capturedCredential, "authorizeUse", Object.freeze({ ref: receipt.credentialRef, requestDigest: networkDigest.value.networkRequestDigest }))); }
    catch (error) { const code = errorCode(error); return settleFailed(code === "REAUTH_REQUIRED" || code === "CREDENTIAL_NOT_FOUND" || code === "CREDENTIAL_UNAVAILABLE" ? code : "CREDENTIAL_UNAVAILABLE"); }
    if (!sameRef(copyRef(credentialUse?.credentialRef, "credential"), copyRef(receipt.credentialRef, "credential")) || !isSafeId(credentialUse?.credentialUseTokenRef) || !isDigest(credentialUse?.receiptDigest) || !Number.isSafeInteger(credentialUse?.expiresAtMs)) return reconTerminal(operationRef, attemptRef, "credential_authorize");
    const networkOrigin = routeKey.startsWith("anthropic") ? "https://api.anthropic.com" : "https://api.openai.com";
    requireBinding(runtimeBinding);
    let authority: M2ModelNetworkAuthorityPreparationResultV1 | undefined;
    const authorityPrepareCommand = Object.freeze({ schemaVersion: 1, currentAttempt: Object.freeze({ sessionRef, operationRef, attemptRef, state: "prepared" }), target: Object.freeze({ kind: "network", origin: networkOrigin }), request: Object.freeze({ adapterRef: receipt.adapterRef, routeProfileRef, networkRequestDigest: networkDigest.value.networkRequestDigest, requestBodyDigest: wire.bodyDigest, credentialRef: receipt.credentialRef, credentialUseTokenRef: credentialUse.credentialUseTokenRef, credentialAuthorizationReceiptDigest: credentialUse.receiptDigest, hostCapabilityDigest: bindingPayload.runtimeIdentity.namespaceDigest, expiresAtMs: credentialUse.expiresAtMs }), dispatch: Object.freeze({ idempotencyKey }) });
    try { authority = closedAuthority(await Promise.resolve(invoke(bindingPayload.authorityPreparation, "prepare", authorityPrepareCommand))); }
    catch {
      try { authority = closedAuthority(await Promise.resolve(invoke(bindingPayload.authorityPreparation, "prepare", authorityPrepareCommand))); }
      catch { return reconTerminal(operationRef, attemptRef, "dispatch_prepare"); }
    }
    if (!authority) return reconTerminal(operationRef, attemptRef, "dispatch_prepare");
    if (authority.kind === "deny" || authority.kind === "ask") return failPreparedResume("NETWORK_DENIED");
    if (authority.kind === "unavailable") return failPreparedResume("NETWORK_ENFORCEMENT_UNAVAILABLE");
    if (authority.kind !== "authorized") return reconTerminal(operationRef, attemptRef, "dispatch_prepare");
    if (!sameRef(authority.authorityBindingRef, authorityBindingRef) || authority.currentEffectRef.id !== authority.originalPreparedEffectRef.id) return reconTerminal(operationRef, attemptRef, "dispatch_prepare");
    const digests = computeModelNetworkPreparationDigestsV1(Object.freeze({ schemaVersion: 1, runtimeInstanceRef, operationRef, attemptRef: originalPreparedAttemptRef, resolutionUseReceiptDigest: receipt.receiptDigest, adapterRef: receipt.adapterRef, routeProfileRef, routeKey, headerName: "content-type", headerValue: "application/json", requestBodyDigest: wire.bodyDigest, connectTimeoutMs: timeouts.connectMs, idleTimeoutMs: timeouts.idleMs, totalTimeoutMs: timeouts.totalMs, credentialUseTokenRef: credentialUse.credentialUseTokenRef, credentialAuthorizationReceiptDigest: credentialUse.receiptDigest, enforcementLeaseRef: authority.sandboxLeaseRef, policyReceiptRef: authority.policyReceiptRef, effectRef: authority.originalPreparedEffectRef, targetFingerprint: authority.targetFingerprint, hostCapabilityDigest: bindingPayload.runtimeIdentity.namespaceDigest, expiresAtMs: credentialUse.expiresAtMs }));
    if (digests.status !== "ok" || digests.value.networkRequestDigest !== networkDigest.value.networkRequestDigest) return reconTerminal(operationRef, attemptRef, "network_prepare");
    const guardCheck = computeModelNetworkGuardDigestV1(Object.freeze({ schemaVersion: 1, networkRequestDigest: networkDigest.value.networkRequestDigest, credentialUseTokenRef: credentialUse.credentialUseTokenRef, credentialAuthorizationReceiptDigest: credentialUse.receiptDigest, enforcementLeaseRef: authority.sandboxLeaseRef, policyReceiptRef: authority.policyReceiptRef, effectRef: authority.originalPreparedEffectRef, targetFingerprint: authority.targetFingerprint, hostCapabilityDigest: bindingPayload.runtimeIdentity.namespaceDigest, expiresAtMs: credentialUse.expiresAtMs }));
    const dispatchCheck = computeModelNetworkDispatchFingerprintV1(Object.freeze({ schemaVersion: 1, attemptRef: originalPreparedAttemptRef, dispatchFenceRef: authority.dispatchFenceRef, networkRequestDigest: digests.value.networkRequestDigest, guardDigest: digests.value.guardDigest }));
    if (guardCheck.status !== "ok" || guardCheck.value.guardDigest !== digests.value.guardDigest || dispatchCheck.status !== "ok" || dispatchCheck.value.dispatchFingerprint !== authority.dispatchFingerprint) return reconTerminal(operationRef, attemptRef, "network_prepare");
    requireBinding(runtimeBinding);
    let networkPreparation: Readonly<{ ref: ExactRef<"model-network-preparation"> }> | undefined;
    try { networkPreparation = closedNetworkPreparation(await Promise.resolve(invoke(bindingPayload.modelNetworkHost, "prepare", Object.freeze({ schemaVersion: 1, attemptRef: originalPreparedAttemptRef, routeKey, profileRef: routeProfileRef, networkRequestDigest: digests.value.networkRequestDigest, guardDigest: digests.value.guardDigest, receiptDigest: digests.value.receiptDigest, authorityBindingRef: authority.authorityBindingRef, authorityBindingDigest: authority.authorityBindingDigest, dispatchFingerprint: authority.dispatchFingerprint }))), Object.freeze({ attemptRef: originalPreparedAttemptRef, routeKey, routeProfileRef, networkRequestDigest: digests.value.networkRequestDigest, guardDigest: digests.value.guardDigest, receiptDigest: digests.value.receiptDigest })); }
    catch { return reconTerminal(operationRef, attemptRef, "network_prepare"); }
    if (!networkPreparation) return reconTerminal(operationRef, attemptRef, "network_prepare");
    let marked: M2OperationMutationFactV1;
    const markCommand = Object.freeze({ operationRef, attemptRef, dispatchFingerprint: authority.dispatchFingerprint, idempotencyKey: operationKeys.markDispatched });
    try { marked = await callOperation(capturedOperations, "markDispatched", markCommand, { sessionRef, operationId, attemptId }); }
    catch { return reconTerminal(operationRef, attemptRef, "dispatch_mark", networkPreparation.ref); }
    if (marked.disposition !== "applied") return reconTerminal(operationRef, attemptRef, "dispatch_mark", networkPreparation.ref);
    const liveAttemptRef = acceptCurrentPair(marked);
    if (!liveAttemptRef || liveAttemptRef.kind !== originalPreparedAttemptRef.kind || liveAttemptRef.id !== originalPreparedAttemptRef.id) return reconTerminal(operationRef, attemptRef, "dispatch_mark", networkPreparation.ref);
    requireBinding(runtimeBinding);
    let open: any;
    try { open = await Promise.resolve(invoke(bindingPayload.modelNetworkHost, "execute", Object.freeze({ schemaVersion: 1, attemptRef: liveAttemptRef, ref: networkPreparation.ref, networkRequestDigest: digests.value.networkRequestDigest, guardDigest: digests.value.guardDigest, receiptDigest: digests.value.receiptDigest, dispatchFingerprint: authority.dispatchFingerprint, authorityBindingRef: authority.authorityBindingRef, authorityBindingDigest: authority.authorityBindingDigest, useTokenRef: credentialUse.credentialUseTokenRef, credentialRef: receipt.credentialRef, sandboxLeaseRef: authority.sandboxLeaseRef, policyReceiptRef: authority.policyReceiptRef, effectRef: authority.currentEffectRef, dispatchFenceRef: authority.dispatchFenceRef, targetFingerprint: authority.targetFingerprint, connectTimeoutMs: timeouts.connectMs, idleTimeoutMs: timeouts.idleMs, totalTimeoutMs: timeouts.totalMs, requestBodyDigest: wire.bodyDigest, body: toBase64(wire.body) }))); }
    catch { return reconTerminal(operationRef, attemptRef, "network_execute", networkPreparation.ref); }
    if (open?.status !== "dispatched") return reconTerminal(operationRef, attemptRef, "network_execute", networkPreparation.ref);
    const liveDispatchReceiptRef = copyRef(open.dispatchReceiptRef, "model-network-dispatch");
    if (!liveDispatchReceiptRef || liveDispatchReceiptRef.id !== `mndisp:${attemptRef.id}` || liveDispatchReceiptRef.revision !== attemptRef.revision) return reconTerminal(operationRef, attemptRef, "network_execute", networkPreparation.ref);
    const artifactDecoder = createProviderArtifactDecoderV1(); let artifactState = artifactDecoder.create(Object.freeze({ schemaVersion: 1, sessionRef, operationRef, attemptRef })); let providerState = wireState;
    let artifact: ReturnType<typeof artifactDecoder.finalize> | undefined;
    try {
      if (open.frames) for await (const rawFrame of open.frames as AsyncIterable<unknown>) { const transition = Reflect.apply(provider.methods.consume!, provider.receiver, [validateProviderWireFrame(rawFrame), providerState]) as any; providerState = transition.state; artifactState = artifactDecoder.consume(transition.events, artifactState); }
      const result = Reflect.apply(provider.methods.finalize!, provider.receiver, [providerState]);
      artifact = artifactDecoder.finalize(result, artifactState);
    } catch { /* provider finalize is never replayed */ }
    if (!artifact) return reconTerminal(operationRef, attemptRef, "provider_finalize", networkPreparation.ref, open.dispatchReceiptRef);
    let completion: M2ModelNetworkAuthorityCompletionResultV1 | undefined;
    try { completion = await inspectAndCompleteAuthority("dispatched", Object.freeze({ authorityBindingDigest: authority.authorityBindingDigest, originalPreparedEffectRef: authority.originalPreparedEffectRef })); }
    catch { return reconTerminal(operationRef, attemptRef, "network_execute", networkPreparation.ref, open.dispatchReceiptRef); }
    if (!completion || completion.kind !== "settled") return reconTerminal(operationRef, attemptRef, "network_execute", networkPreparation.ref, open.dispatchReceiptRef);
    const resourceCommand = Object.freeze({ schemaVersion: 1, artifact, ...(signal ? { signal } : {}) });
    let resource: unknown;
    try { resource = await Promise.resolve(invoke(capturedResultResources, "create", resourceCommand)); }
    catch { return reconTerminal(operationRef, attemptRef, "result_resource", networkPreparation.ref, open.dispatchReceiptRef); }
    const resourceReceipt = closedResultResourceReceipt(resource, Object.freeze({ artifactFingerprint: artifact.artifactFingerprint, contentDigest: artifact.text.contentDigest, byteLength: artifact.text.utf8Bytes }));
    if (!resourceReceipt) return reconTerminal(operationRef, attemptRef, "result_resource", networkPreparation.ref, open.dispatchReceiptRef);
    const resultResourceRef = resourceReceipt.resourceRef;
    const resultRefs = Object.freeze([resultResourceRef]);
    if (artifact.terminal === "finished" && payload.prepared.structuredMode.kind !== "none") {
      try { await Promise.resolve(invoke(capturedStructuredOutput, "finalize", Object.freeze({ schemaVersion: 1, resultRef: resultResourceRef }))); }
      catch { return reconTerminal(operationRef, attemptRef, "structured_output", networkPreparation.ref, open.dispatchReceiptRef, resultRefs); }
    }
    const usageCommand = Object.freeze({ schemaVersion: 1, artifact, sessionRef, operationRef, attemptRef, resolution: Object.freeze({ receipt: resolvedUse.receipt, frozenModel: resolvedUse.frozenModel }) });
    let usageReceipt: unknown;
    try { usageReceipt = await Promise.resolve(invoke(capturedUsage, "commit", usageCommand)); }
    catch (error) { return errorCode(error) === "USAGE_UNAVAILABLE" ? settleFailed("USAGE_UNAVAILABLE", resultRefs) : reconTerminal(operationRef, attemptRef, "usage_commit", networkPreparation.ref, open.dispatchReceiptRef, resultRefs); }
    const expectedFrozenBundleRef = copyRef(receipt.frozenBundleRef, "frozen-resource-bundle");
    const expectedModelRef = copyRef(receipt.modelRef, "model");
    const expectedAdapterRef = copyRef(receipt.adapterRef, "provider-adapter");
    const decodedUsageReceipt = expectedFrozenBundleRef && expectedModelRef && expectedAdapterRef && isDigest(receipt.receiptDigest)
      && isDigest(receipt.frozenBundleReceiptDigest) && isDigest(receipt.modelFingerprint) && typeof receipt.providerId === "string"
      && isDigest(receipt.adapterDescriptorDigest)
      ? closedUsageReceipt(usageReceipt, Object.freeze({
          operationRef, attemptRef, terminalFingerprint: artifact.artifactFingerprint, resolutionReceiptDigest: receipt.receiptDigest,
          frozenBundleRef: expectedFrozenBundleRef, frozenBundleReceiptDigest: receipt.frozenBundleReceiptDigest, modelRef: expectedModelRef,
          modelFingerprint: receipt.modelFingerprint, providerId: receipt.providerId, adapterRef: expectedAdapterRef, adapterDescriptorDigest: receipt.adapterDescriptorDigest,
        }))
      : undefined;
    if (!decodedUsageReceipt) return reconTerminal(operationRef, attemptRef, "usage_commit", networkPreparation.ref, open.dispatchReceiptRef, resultRefs);
    const usageRefs = Object.freeze([decodedUsageReceipt.ref]);
    const usageDigests = Object.freeze([decodedUsageReceipt.receiptDigest]);
    if (artifact.terminal === "failed") return settleFailed("PROVIDER_ERROR", resultRefs, usageRefs, usageDigests);
    if (artifact.terminal === "cancelled") return settleCancelled(cancellationCodeFor(artifact.reason), resultRefs, usageRefs, usageDigests);
    const terminalBinding = completedOperationBinding(resultResourceRef, resultRefs, usageRefs, usageDigests);
    const terminalFingerprint = terminalProofFor(
      payload.preparedCommandFingerprint, payload.callerInputFingerprint, sessionRef,
      operationId, attemptId, resolutionBinding, terminalBinding,
    );
    try { await settleOperationWithReplay(Object.freeze({ operationRef, attemptRef, outcome: Object.freeze({ kind: "completed", terminalResultRef: resultResourceRef }), usageReceiptRefs: usageRefs, usageReceiptDigests: usageDigests, resultResourceRefs: resultRefs, terminalFingerprint, idempotencyKey: operationKeys.settleAttempt })); }
    catch { return reconTerminal(operationRef, attemptRef, "operation_settle", networkPreparation.ref, open.dispatchReceiptRef, resultRefs, usageRefs); }
    const terminalDigest = computeM2ModelCallTerminalDigestV1(Object.freeze([1, "completed", operationRef, attemptRef, resultResourceRef, decodedUsageReceipt.ref])); if (!terminalDigest) return reconcile();
    return Object.freeze({ schemaVersion: 1, kind: "completed", operationRef, attemptRef, resultResourceRef, usageReceiptRef: decodedUsageReceipt.ref, receiptDigest: terminalDigest });
  }
}
