import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import { decodeExactRefV1, encodeCanonicalExactRefV1 } from "../../../kernel/core/index.js";
import type { ExactRef } from "../../../kernel/identity.js";
import type { ModelMessageInputV1, StructuredMode } from "../../../kernel/model-input.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import type { ProductFunctionDefinition } from "./product-function.js";
import type { PromptBuilderOutputV1 } from "./prompt-builder.js";
import type { JsonValueValidationIssueV1 } from "./schema-validation.js";

export type M2ProductFunctionDigestV1 = `sha256:${string}`;

export type M2ProductFunctionStageV1 =
  | "caller_decode"
  | "function_catalog"
  | "contract_catalog"
  | "input_validation"
  | "attachment_lease"
  | "model_prepare"
  | "prompt_builder"
  | "model_resume"
  | "result_resource"
  | "output_validation"
  | "semantic_validator"
  | "model_call";

export type M2ProductFunctionIssueRefV1 = Readonly<{
  readonly code: string;
  readonly path: string;
}>;

export type M2ProductFunctionAbandonDispositionV1 =
  | "input_source_failed"
  | "input_source_invalid"
  | "input_source_cancelled"
  | "input_source_timed_out";

export type M2ProductFunctionEvidenceV1 =
  | Readonly<{
      readonly kind: "pair_without_resolution";
      readonly functionRef: ExactRef<"product-function">;
      readonly inputContractRef: ExactRef<"contract">;
      readonly outputContractRef: ExactRef<"contract">;
      readonly modelOperationRef: ExactRef<"operation">;
      readonly modelAttemptRef: ExactRef<"attempt">;
      readonly resultResourceRefs: readonly [];
      readonly usageReceiptRefs: readonly [];
      readonly preparedCommandFingerprint: M2ProductFunctionDigestV1;
      readonly callerInputFingerprint: M2ProductFunctionDigestV1;
      readonly modelCode: string;
      readonly terminalFingerprint: M2ProductFunctionDigestV1;
    }>
  | Readonly<{
      readonly kind: "partial_prepared";
      readonly functionRef: ExactRef<"product-function">;
      readonly inputContractRef: ExactRef<"contract">;
      readonly outputContractRef: ExactRef<"contract">;
      readonly modelOperationRef: ExactRef<"operation">;
      readonly modelAttemptRef: ExactRef<"attempt">;
      readonly resultResourceRefs: readonly [];
      readonly usageReceiptRefs: readonly [];
      readonly modelRef: ExactRef<"model">;
      readonly source: "exact" | "purpose_binding";
      readonly resolutionReceiptDigest: M2ProductFunctionDigestV1;
      readonly preparedCommandFingerprint: M2ProductFunctionDigestV1;
      readonly callerInputFingerprint: M2ProductFunctionDigestV1;
      readonly dispositionDigest?: M2ProductFunctionDigestV1;
    }>
  | Readonly<{
      readonly kind: "full_model_terminal";
      readonly functionRef: ExactRef<"product-function">;
      readonly inputContractRef: ExactRef<"contract">;
      readonly outputContractRef: ExactRef<"contract">;
      readonly modelOperationRef: ExactRef<"operation">;
      readonly modelAttemptRef: ExactRef<"attempt">;
      readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
      readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
      readonly modelReceiptDigest: M2ProductFunctionDigestV1;
      readonly modelRef: ExactRef<"model">;
      readonly source: "exact" | "purpose_binding";
      readonly resolutionReceiptDigest: M2ProductFunctionDigestV1;
    }>;

export type M2ProductFunctionTerminalV1<TOutput = unknown> =
  | Readonly<{
      readonly schemaVersion: 1;
      readonly kind: "completed";
      readonly value: TOutput;
      readonly evidence: Extract<M2ProductFunctionEvidenceV1, { kind: "full_model_terminal" }>;
      readonly outputValidationReceiptDigest: M2ProductFunctionDigestV1;
      readonly receiptDigest: M2ProductFunctionDigestV1;
    }>
  | Readonly<{
      readonly schemaVersion: 1;
      readonly kind: "failed";
      readonly code: string;
      readonly issueRefs: readonly M2ProductFunctionIssueRefV1[];
      readonly receiptDigest: M2ProductFunctionDigestV1;
      readonly evidence?: M2ProductFunctionEvidenceV1;
    }>
  | Readonly<{
      readonly schemaVersion: 1;
      readonly kind: "cancelled";
      readonly code: string;
      readonly receiptDigest: M2ProductFunctionDigestV1;
      readonly evidence?: M2ProductFunctionEvidenceV1;
    }>
  | Readonly<{
      readonly schemaVersion: 1;
      readonly kind: "reconciliation_required";
      readonly stage: M2ProductFunctionStageV1;
      readonly receiptDigest: M2ProductFunctionDigestV1;
      readonly evidence?: M2ProductFunctionEvidenceV1;
    }>;

export type M2ProductFunctionDecodedRunInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly functionRef: ExactRef<"product-function">;
  readonly modelOperationId: string;
  readonly modelAttemptId: string;
  readonly input: unknown;
  readonly idempotencyKey: string;
  readonly signal?: AbortSignal;
}>;

export type M2ProductFunctionCapabilityProfileV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly input: readonly ["text"];
  readonly toolCalls: false;
  readonly nativeStructuredOutput: boolean;
  readonly reasoning: "none";
  readonly minOutputTokens?: number;
  readonly options: Readonly<{
    readonly seed: false;
    readonly toolChoice: "none";
    readonly parallelToolCalls: false;
  }>;
}>;

export type M2ProductFunctionModelSelectionV1 =
  | Readonly<{ readonly kind: "exact"; readonly modelRef: ExactRef<"model"> }>
  | Readonly<{ readonly kind: "purpose"; readonly purpose: string }>;

export type M2ProductFunctionModelOptionsV1 = Readonly<{
  readonly maxOutputTokens?: number;
  readonly toolChoice: Readonly<{ readonly kind: "none" }>;
  readonly parallelToolCalls: false;
}>;

export type M2ProductFunctionModelTimeoutsV1 = Readonly<{
  readonly connectMs: number;
  readonly idleMs: number;
  readonly totalMs: number;
}>;

export type M2ProductFunctionPreparedModelInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly operationId: string;
  readonly attemptId: string;
  readonly selection: M2ProductFunctionModelSelectionV1;
  readonly requiredCapabilities: M2ProductFunctionCapabilityProfileV1;
  readonly options: M2ProductFunctionModelOptionsV1;
  readonly structuredMode: StructuredMode;
  readonly timeouts: M2ProductFunctionModelTimeoutsV1;
  readonly idempotencyKey: string;
  readonly callerInputFingerprint: M2ProductFunctionDigestV1;
  readonly signal?: AbortSignal;
}>;

export type M2ProductFunctionPreparedContextV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly modelRef: ExactRef<"model">;
  readonly source: "exact" | "purpose_binding";
  readonly resolutionReceiptDigest: M2ProductFunctionDigestV1;
  readonly preparedCommandFingerprint: M2ProductFunctionDigestV1;
  readonly callerInputFingerprint: M2ProductFunctionDigestV1;
}>;

export type M2ProductFunctionModelCompletedV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly kind: "completed";
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly resultResourceRef: ExactRef<"result-resource">;
  readonly usageReceiptRef: ExactRef<"usage-receipt">;
  readonly receiptDigest: M2ProductFunctionDigestV1;
}>;

export type M2ProductFunctionModelFailedV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly kind: "failed";
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly code: string;
  readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
  readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
  readonly receiptDigest: M2ProductFunctionDigestV1;
}>;

export type M2ProductFunctionModelCancelledV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly kind: "cancelled";
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly code: "MODEL_CANCELLED" | "MODEL_TIMEOUT";
  readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
  readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
  readonly receiptDigest: M2ProductFunctionDigestV1;
}>;

export type M2ProductFunctionModelReconciliationV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly kind: "reconciliation_required";
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly stage: string;
  readonly inspectRefs?: Readonly<{
    readonly resultResourceRefs?: readonly ExactRef<"result-resource">[];
    readonly usageReceiptRefs?: readonly ExactRef<"usage-receipt">[];
  }>;
  readonly receiptDigest: M2ProductFunctionDigestV1;
}>;

export type M2ProductFunctionModelTerminalV1 =
  | M2ProductFunctionModelCompletedV1
  | M2ProductFunctionModelFailedV1
  | M2ProductFunctionModelCancelledV1
  | M2ProductFunctionModelReconciliationV1;

export type M2ProductFunctionPrepareResultV1 =
  | Readonly<{
      readonly kind: "ready";
      readonly context: M2ProductFunctionPreparedContextV1;
      readonly continuation: object;
    }>
  | Readonly<{
      readonly kind: "terminal";
      readonly context: M2ProductFunctionPreparedContextV1;
      readonly terminal: M2ProductFunctionModelTerminalV1;
    }>
  | Readonly<{
      readonly kind: "abandoned";
      readonly context: M2ProductFunctionPreparedContextV1;
      readonly disposition: M2ProductFunctionAbandonDispositionV1;
      readonly dispositionDigest: M2ProductFunctionDigestV1;
    }>
  | Readonly<{
      readonly kind: "terminal_without_context";
      readonly operationRef: ExactRef<"operation">;
      readonly attemptRef: ExactRef<"attempt">;
      readonly code: string;
      readonly terminalFingerprint: M2ProductFunctionDigestV1;
    }>
  | Readonly<{
      readonly kind: "retry_required_without_context";
      readonly operationRef: ExactRef<"operation">;
      readonly attemptRef: ExactRef<"attempt">;
      readonly code: string;
      readonly terminalFingerprint: M2ProductFunctionDigestV1;
      readonly retryEligible: true;
      readonly final: false;
    }>
  | Readonly<{
      readonly kind: "reconciliation_required";
      readonly operationRef: ExactRef<"operation">;
      readonly attemptRef: ExactRef<"attempt"> | null;
      readonly stage: string;
      readonly receiptDigest: M2ProductFunctionDigestV1;
    }>;

export type M2ProductFunctionCapabilityDigestFnV1 = (
  profile: M2ProductFunctionCapabilityProfileV1,
) => M2ProductFunctionDigestV1;

export type M2ProductFunctionFactoryErrorV1 = Error & Readonly<{
  readonly code: "FUNCTION_NOT_EXECUTABLE";
  readonly retry: "never";
  readonly recovery: "recompose_runtime";
}>;

const CALLER_TAG = "prologue-m2-product-function-caller-input-v1\0";
const MESSAGES_TAG = "prologue-m2-product-function-messages-v1\0";
const RECEIPT_TAG = "prologue-m2-product-function-receipt-v1\0";
const COMMAND_TAG = "prologue-m2-product-function-prepared-command-v1\0";
const TEXT_ENCODER = new TextEncoder();
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const RUN_REQUIRED = Object.freeze([
  "schemaVersion",
  "sessionRef",
  "functionRef",
  "modelOperationId",
  "modelAttemptId",
  "input",
  "idempotencyKey",
] as const);
const RUN_OPTIONAL = Object.freeze(["signal"] as const);
const CONTEXT_KEYS = Object.freeze([
  "schemaVersion",
  "operationRef",
  "attemptRef",
  "modelRef",
  "source",
  "resolutionReceiptDigest",
  "preparedCommandFingerprint",
  "callerInputFingerprint",
] as const);
const COMPLETED_KEYS = Object.freeze([
  "schemaVersion",
  "kind",
  "operationRef",
  "attemptRef",
  "resultResourceRef",
  "usageReceiptRef",
  "receiptDigest",
] as const);
const FAILED_KEYS = Object.freeze([
  "schemaVersion",
  "kind",
  "operationRef",
  "attemptRef",
  "code",
  "resultResourceRefs",
  "usageReceiptRefs",
  "receiptDigest",
] as const);
const CANCELLED_KEYS = Object.freeze([
  "schemaVersion",
  "kind",
  "operationRef",
  "attemptRef",
  "code",
  "resultResourceRefs",
  "usageReceiptRefs",
  "receiptDigest",
] as const);
const MODEL_RECON_REQUIRED = Object.freeze([
  "schemaVersion",
  "kind",
  "operationRef",
  "attemptRef",
  "stage",
  "receiptDigest",
] as const);
const MODEL_RECON_OPTIONAL = Object.freeze(["inspectRefs"] as const);
const WITHOUT_CONTEXT_KEYS = Object.freeze([
  "schemaVersion",
  "kind",
  "operationRef",
  "attemptRef",
  "code",
  "terminalFingerprint",
] as const);
const RETRY_KEYS = Object.freeze([
  "schemaVersion",
  "kind",
  "operationRef",
  "attemptRef",
  "code",
  "terminalFingerprint",
  "retryEligible",
  "final",
] as const);
const PREPARE_RECON_KEYS = Object.freeze([
  "schemaVersion",
  "kind",
  "operationRef",
  "attemptRef",
  "stage",
  "receiptDigest",
] as const);
const READY_KEYS = Object.freeze(["schemaVersion", "kind", "context", "continuation"] as const);
const TERMINAL_WITH_CONTEXT_KEYS = Object.freeze(["schemaVersion", "kind", "context", "terminal"] as const);
const ABANDONED_KEYS = Object.freeze([
  "schemaVersion",
  "kind",
  "context",
  "disposition",
  "dispositionDigest",
] as const);
const FINAL_RESOLUTION_CODES = Object.freeze([
  "MODEL_RESOLUTION_DENIED",
  "MODEL_RESOLUTION_AMBIGUOUS",
  "MODEL_REF_STALE",
  "MODEL_CAPABILITY_MISMATCH",
  "IDEMPOTENCY_CONFLICT",
  "CREDENTIAL_NOT_FOUND",
  "ATTACHMENT_MISSING",
  "ATTACHMENT_MISMATCH",
] as const);
const RETRY_RESOLUTION_CODES = Object.freeze([
  "REAUTH_REQUIRED",
  "CREDENTIAL_UNAVAILABLE",
] as const);
const EXECUTION_UNAVAILABLE_CODES = Object.freeze([
  "MODEL_INPUT_INVALID",
  "MODEL_INPUT_RESOURCE_STALE",
  "MODEL_INPUT_RESOURCE_UNSUPPORTED",
  "MODEL_INPUT_RESOURCE_UNAVAILABLE",
  "MODEL_OPTION_UNSUPPORTED",
  "MODEL_TOOL_DEFINITION_STALE",
  "MODEL_TOOL_CHOICE_UNAVAILABLE",
  "NETWORK_DENIED",
  "NETWORK_ENFORCEMENT_UNAVAILABLE",
  "PROVIDER_ERROR",
  "OUTPUT_VALIDATION_FAILED",
  "USAGE_UNAVAILABLE",
] as const);
const INPUT_CLASS_CODES = Object.freeze([
  "MODEL_INPUT_INVALID",
  "MODEL_INPUT_RESOURCE_STALE",
  "MODEL_INPUT_RESOURCE_UNSUPPORTED",
  "MODEL_INPUT_RESOURCE_UNAVAILABLE",
] as const);
const ABANDON_DISPOSITIONS = Object.freeze([
  "input_source_failed",
  "input_source_invalid",
  "input_source_cancelled",
  "input_source_timed_out",
] as const);
const JSON_KINDS = Object.freeze(["json", "text"] as const);
const MAX_ISSUES = 16;
const MAX_RANGE_BYTES = 4_194_304;
const MODEL_TOTAL_MS_MIN = 100;
const MODEL_TOTAL_MS_MAX = 120_000;
const CANONICAL_LIMITS = Object.freeze({
  maxDepth: 16,
  maxNodes: 16384,
  maxObjectProperties: 64,
  maxArrayItems: 4096,
  maxStringUtf8Bytes: 262144,
  maxCanonicalBytes: 1048576,
});

function utf8(value: string): Uint8Array {
  return TEXT_ENCODER.encode(value);
}

function frame(bytes: Uint8Array): Uint8Array {
  const output = new Uint8Array(4 + bytes.byteLength);
  new DataView(output.buffer, output.byteOffset, output.byteLength).setUint32(0, bytes.byteLength, false);
  output.set(bytes, 4);
  return output;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function isDigest(value: unknown): value is M2ProductFunctionDigestV1 {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isSafeId(value: unknown, maxBytes = 256): value is string {
  return typeof value === "string" &&
    SAFE_ID.test(value) &&
    utf8(value).byteLength >= 1 &&
    utf8(value).byteLength <= maxBytes &&
    !value.includes("/");
}

function isDataDescriptor(descriptor: PropertyDescriptor | undefined): descriptor is PropertyDescriptor & {
  value: unknown;
} {
  return descriptor !== undefined &&
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function";
}

function readClosed(
  input: unknown,
  allowed: readonly string[],
  required: readonly string[] = allowed,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowed.includes(key)) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!isDataDescriptor(descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    return required.every((key) => values.has(key)) ? values : undefined;
  } catch {
    return undefined;
  }
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const decoded = decodeExactRefV1(input, kind);
  return decoded.status === "ok"
    ? Object.freeze({ kind: decoded.value.kind, id: decoded.value.id, revision: decoded.value.revision })
    : undefined;
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function refBytes(input: ExactRef<string>, kind: string): Uint8Array | undefined {
  const encoded = encodeCanonicalExactRefV1(input, kind);
  return encoded.status === "ok" ? encoded.bytes : undefined;
}

function canonicalValueBytes(value: unknown): Uint8Array | undefined {
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1,
    value,
    limits: CANONICAL_LIMITS,
  }));
  return encoded.status === "valid" ? encoded.bytes : undefined;
}

function taggedDigest(tag: string, parts: readonly Uint8Array[]): M2ProductFunctionDigestV1 | undefined {
  try {
    return sha256Digest(concat([utf8(tag), ...parts.map(frame)]));
  } catch {
    return undefined;
  }
}

function freezeIssue(code: string, path: string): M2ProductFunctionIssueRefV1 {
  return Object.freeze({ code, path });
}

export function boundM2ProductFunctionIssueRefsV1(
  issues: readonly Readonly<{ code: string; path: string }>[],
): readonly M2ProductFunctionIssueRefV1[] {
  const output: M2ProductFunctionIssueRefV1[] = [];
  const limit = issues.length < MAX_ISSUES ? issues.length : MAX_ISSUES;
  for (let index = 0; index < limit; index += 1) {
    const issue = issues[index];
    if (issue === undefined) continue;
    const path = typeof issue.path === "string" && utf8(issue.path).byteLength <= 256 ? issue.path : "";
    const code = typeof issue.code === "string" ? issue.code : "FUNCTION_INPUT_INVALID";
    output.push(freezeIssue(code, path));
  }
  return Object.freeze(output);
}

export function createM2ProductFunctionFactoryErrorV1(): M2ProductFunctionFactoryErrorV1 {
  const error = new Error("FUNCTION_NOT_EXECUTABLE") as M2ProductFunctionFactoryErrorV1;
  Object.defineProperties(error, {
    name: { value: "Error", enumerable: false, configurable: false, writable: false },
    message: { value: "FUNCTION_NOT_EXECUTABLE", enumerable: false, configurable: false, writable: false },
    stack: { value: undefined, enumerable: false, configurable: false, writable: false },
    code: { value: "FUNCTION_NOT_EXECUTABLE", enumerable: true, configurable: false, writable: false },
    retry: { value: "never", enumerable: true, configurable: false, writable: false },
    recovery: { value: "recompose_runtime", enumerable: true, configurable: false, writable: false },
  });
  Object.setPrototypeOf(error, Error.prototype);
  return Object.freeze(error);
}

export function decodeM2ProductFunctionRunInputV1(
  input: unknown,
): Readonly<{ status: "ok"; value: M2ProductFunctionDecodedRunInputV1 }> | Readonly<{
  status: "error";
  path: string;
}> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return Object.freeze({ status: "error", path: "/" });
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return Object.freeze({ status: "error", path: "/" });
    }
    const allowed = new Set<string>([...RUN_REQUIRED, ...RUN_OPTIONAL]);
    const keys = Reflect.ownKeys(input);
    for (const key of keys) {
      if (typeof key !== "string" || !allowed.has(key)) {
        return Object.freeze({ status: "error", path: typeof key === "string" ? `/${key}` : "/" });
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!isDataDescriptor(descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
        return Object.freeze({ status: "error", path: `/${key}` });
      }
    }
    const values = new Map<string, unknown>();
    for (const key of RUN_REQUIRED) {
      if (!keys.includes(key)) return Object.freeze({ status: "error", path: `/${key}` });
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!isDataDescriptor(descriptor)) return Object.freeze({ status: "error", path: `/${key}` });
      values.set(key, descriptor.value);
    }
    if (values.get("schemaVersion") !== 1) {
      return Object.freeze({ status: "error", path: "/schemaVersion" });
    }
    const sessionRef = copyRef(values.get("sessionRef"), "session");
    if (!sessionRef) return Object.freeze({ status: "error", path: "/sessionRef" });
    const functionRef = copyRef(values.get("functionRef"), "product-function");
    if (!functionRef) return Object.freeze({ status: "error", path: "/functionRef" });
    const modelOperationId = values.get("modelOperationId");
    if (!isSafeId(modelOperationId)) return Object.freeze({ status: "error", path: "/modelOperationId" });
    const modelAttemptId = values.get("modelAttemptId");
    if (!isSafeId(modelAttemptId, 249)) return Object.freeze({ status: "error", path: "/modelAttemptId" });
    const idempotencyKey = values.get("idempotencyKey");
    if (!isSafeId(idempotencyKey)) return Object.freeze({ status: "error", path: "/idempotencyKey" });
    let signal: AbortSignal | undefined;
    if (keys.includes("signal")) {
      const descriptor = Object.getOwnPropertyDescriptor(input, "signal");
      if (!isDataDescriptor(descriptor) || !(descriptor.value instanceof AbortSignal)) {
        return Object.freeze({ status: "error", path: "/signal" });
      }
      signal = descriptor.value;
    }
    const decoded: Record<string, unknown> = {
      schemaVersion: 1,
      sessionRef,
      functionRef,
      modelOperationId,
      modelAttemptId,
      input: values.get("input"),
      idempotencyKey,
    };
    if (signal !== undefined) decoded.signal = signal;
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze(decoded) as M2ProductFunctionDecodedRunInputV1,
    });
  } catch {
    return Object.freeze({ status: "error", path: "/" });
  }
}

export function digestM2ProductFunctionCallerInputV1(input: Readonly<{
  sessionRef: ExactRef<"session">;
  functionRef: ExactRef<"product-function">;
  modelOperationId: string;
  canonicalInput: unknown;
  idempotencyKey: string;
}>): M2ProductFunctionDigestV1 | undefined {
  const sessionBytes = refBytes(input.sessionRef, "session");
  const functionBytes = refBytes(input.functionRef, "product-function");
  const canonicalBytes = canonicalValueBytes(input.canonicalInput);
  if (!sessionBytes || !functionBytes || !canonicalBytes) return undefined;
  return taggedDigest(CALLER_TAG, [
    utf8("1"),
    sessionBytes,
    functionBytes,
    utf8(input.modelOperationId),
    canonicalBytes,
    utf8(input.idempotencyKey),
  ]);
}

export function digestM2ProductFunctionMessagesV1(
  messages: readonly ModelMessageInputV1[],
): M2ProductFunctionDigestV1 | undefined {
  const bytes = canonicalValueBytes(messages);
  if (!bytes) return undefined;
  return taggedDigest(MESSAGES_TAG, [bytes]);
}

export function digestM2ProductFunctionPreparedCommandV1(
  prepared: Omit<M2ProductFunctionPreparedModelInputV1, "attemptId" | "signal">,
): M2ProductFunctionDigestV1 | undefined {
  const bytes = canonicalValueBytes(Object.freeze({
    schemaVersion: prepared.schemaVersion,
    sessionRef: prepared.sessionRef,
    operationId: prepared.operationId,
    selection: prepared.selection,
    requiredCapabilities: prepared.requiredCapabilities,
    options: prepared.options,
    structuredMode: prepared.structuredMode,
    timeouts: prepared.timeouts,
    idempotencyKey: prepared.idempotencyKey,
    callerInputFingerprint: prepared.callerInputFingerprint,
  }));
  if (!bytes) return undefined;
  return taggedDigest(COMMAND_TAG, [bytes]);
}

export function digestM2ProductFunctionReceiptV1(input: Readonly<{
  kind: M2ProductFunctionTerminalV1["kind"];
  codeOrStage: string | null;
  evidenceKind: M2ProductFunctionEvidenceV1["kind"] | null;
  issueRefs: readonly M2ProductFunctionIssueRefV1[];
  relatedDigest: M2ProductFunctionDigestV1 | null;
}>): M2ProductFunctionDigestV1 | undefined {
  const bytes = canonicalValueBytes(Object.freeze({
    schemaVersion: 1,
    kind: input.kind,
    codeOrStage: input.codeOrStage,
    evidenceKind: input.evidenceKind,
    issueRefs: input.issueRefs,
    relatedDigest: input.relatedDigest,
  }));
  if (!bytes) return undefined;
  return taggedDigest(RECEIPT_TAG, [bytes]);
}

export function projectM2ProductFunctionCapabilityProfileV1(
  definition: ProductFunctionDefinition,
): M2ProductFunctionCapabilityProfileV1 {
  const nativeStructuredOutput = definition.structuredMode.kind === "native_required";
  const profile: {
    schemaVersion: 1;
    input: readonly ["text"];
    toolCalls: false;
    nativeStructuredOutput: boolean;
    reasoning: "none";
    minOutputTokens?: number;
    options: Readonly<{ seed: false; toolChoice: "none"; parallelToolCalls: false }>;
  } = {
    schemaVersion: 1,
    input: Object.freeze(["text"] as const),
    toolCalls: false,
    nativeStructuredOutput,
    reasoning: "none",
    options: Object.freeze({
      seed: false as const,
      toolChoice: "none" as const,
      parallelToolCalls: false as const,
    }),
  };
  if (Object.prototype.hasOwnProperty.call(definition.budget, "maxOutputTokens") &&
    definition.budget.maxOutputTokens !== undefined) {
    profile.minOutputTokens = definition.budget.maxOutputTokens;
  }
  return Object.freeze(profile);
}

export function projectM2ProductFunctionModelSelectionV1(
  definition: ProductFunctionDefinition,
): M2ProductFunctionModelSelectionV1 {
  if (definition.modelSelection.kind === "exact") {
    return Object.freeze({
      kind: "exact" as const,
      modelRef: Object.freeze({ ...definition.modelSelection.modelRef }),
    });
  }
  return Object.freeze({
    kind: "purpose" as const,
    purpose: definition.modelSelection.purpose,
  });
}

export function projectM2ProductFunctionModelOptionsV1(
  definition: ProductFunctionDefinition,
): M2ProductFunctionModelOptionsV1 {
  const options: {
    maxOutputTokens?: number;
    toolChoice: Readonly<{ kind: "none" }>;
    parallelToolCalls: false;
  } = {
    toolChoice: Object.freeze({ kind: "none" as const }),
    parallelToolCalls: false,
  };
  if (Object.prototype.hasOwnProperty.call(definition.budget, "maxOutputTokens") &&
    definition.budget.maxOutputTokens !== undefined) {
    options.maxOutputTokens = definition.budget.maxOutputTokens;
  }
  return Object.freeze(options);
}

export function projectM2ProductFunctionModelTimeoutsV1(
  modelTotalMs: number,
): M2ProductFunctionModelTimeoutsV1 {
  return Object.freeze({
    connectMs: modelTotalMs,
    idleMs: modelTotalMs,
    totalMs: modelTotalMs,
  });
}

export function evaluateM2ProductFunctionTimeoutGateV1(
  modelTotalMs: number,
): Readonly<{ ok: true }> | Readonly<{ ok: false; issue: M2ProductFunctionIssueRefV1 }> {
  if (!Number.isSafeInteger(modelTotalMs) || modelTotalMs < MODEL_TOTAL_MS_MIN || modelTotalMs > MODEL_TOTAL_MS_MAX) {
    return Object.freeze({
      ok: false as const,
      issue: freezeIssue("FUNCTION_TIMEOUT_INVALID", "/timeouts/modelTotalMs"),
    });
  }
  return Object.freeze({ ok: true as const });
}

export function evaluateM2ProductFunctionBudgetGateV1(
  definition: ProductFunctionDefinition,
): Readonly<{ ok: true }> | Readonly<{ ok: false; issue: M2ProductFunctionIssueRefV1 }> {
  if (Object.prototype.hasOwnProperty.call(definition.budget, "maxCostMicros") &&
    definition.budget.maxCostMicros !== undefined) {
    return Object.freeze({
      ok: false as const,
      issue: freezeIssue("FUNCTION_BUDGET_INVALID", "/budget/maxCostMicros"),
    });
  }
  return Object.freeze({ ok: true as const });
}

export function evaluateM2ProductFunctionPurposeDigestGateV1(input: Readonly<{
  definition: ProductFunctionDefinition;
  profile: M2ProductFunctionCapabilityProfileV1;
  digestCapabilities: M2ProductFunctionCapabilityDigestFnV1;
}>): Readonly<{ ok: true; digest: M2ProductFunctionDigestV1 }> | Readonly<{
  ok: false;
  issue: M2ProductFunctionIssueRefV1;
}> {
  let digest: M2ProductFunctionDigestV1;
  try {
    digest = input.digestCapabilities(input.profile);
  } catch {
    return Object.freeze({
      ok: false as const,
      issue: freezeIssue("FUNCTION_MODEL_SELECTION_INVALID", "/modelSelection/requirementsFingerprint"),
    });
  }
  if (!isDigest(digest)) {
    return Object.freeze({
      ok: false as const,
      issue: freezeIssue("FUNCTION_MODEL_SELECTION_INVALID", "/modelSelection/requirementsFingerprint"),
    });
  }
  if (input.definition.modelSelection.kind === "purpose" &&
    input.definition.modelSelection.requirementsFingerprint !== digest) {
    return Object.freeze({
      ok: false as const,
      issue: freezeIssue("FUNCTION_MODEL_SELECTION_INVALID", "/modelSelection/requirementsFingerprint"),
    });
  }
  return Object.freeze({ ok: true as const, digest });
}

export function resultPolicyByteLimitV1(definition: ProductFunctionDefinition): number {
  return definition.resultPolicy.kind === "inline_bounded"
    ? definition.resultPolicy.maxEncodedBytes
    : definition.resultPolicy.maxBytes;
}

export function resourceReadLimitV1(input: Readonly<{
  snapshotByteLength: number;
  contractMaxValueBytes: number;
  resultPolicyBytes: number;
}>): number {
  let limit = input.snapshotByteLength;
  if (input.contractMaxValueBytes < limit) limit = input.contractMaxValueBytes;
  if (input.resultPolicyBytes < limit) limit = input.resultPolicyBytes;
  return limit;
}

export const M2_PRODUCT_FUNCTION_MAX_RANGE_BYTES = MAX_RANGE_BYTES;

export function isJsonCompatibleResourceKindV1(kind: string): boolean {
  return (JSON_KINDS as readonly string[]).includes(kind);
}

function copyRefList<K extends string>(
  input: unknown,
  kind: K,
): readonly ExactRef<K>[] | undefined {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return undefined;
  const output: ExactRef<K>[] = [];
  for (let index = 0; index < input.length; index += 1) {
    const ref = copyRef(input[index], kind);
    if (!ref) return undefined;
    output.push(ref);
  }
  return Object.freeze(output);
}

function decodeContext(input: unknown): M2ProductFunctionPreparedContextV1 | undefined {
  const values = readClosed(input, CONTEXT_KEYS);
  if (!values || values.get("schemaVersion") !== 1) return undefined;
  const operationRef = copyRef(values.get("operationRef"), "operation");
  const attemptRef = copyRef(values.get("attemptRef"), "attempt");
  const modelRef = copyRef(values.get("modelRef"), "model");
  const source = values.get("source");
  if (!operationRef || !attemptRef || !modelRef) return undefined;
  if (source !== "exact" && source !== "purpose_binding") return undefined;
  const resolutionReceiptDigest = values.get("resolutionReceiptDigest");
  const preparedCommandFingerprint = values.get("preparedCommandFingerprint");
  const callerInputFingerprint = values.get("callerInputFingerprint");
  if (!isDigest(resolutionReceiptDigest) || !isDigest(preparedCommandFingerprint) || !isDigest(callerInputFingerprint)) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    operationRef,
    attemptRef,
    modelRef,
    source,
    resolutionReceiptDigest,
    preparedCommandFingerprint,
    callerInputFingerprint,
  });
}

function decodeModelTerminal(input: unknown): M2ProductFunctionModelTerminalV1 | undefined {
  const header = readClosed(
    input,
    [
      "schemaVersion",
      "kind",
      "operationRef",
      "attemptRef",
      "resultResourceRef",
      "usageReceiptRef",
      "receiptDigest",
      "code",
      "resultResourceRefs",
      "usageReceiptRefs",
      "stage",
      "inspectRefs",
    ],
    ["schemaVersion", "kind", "operationRef", "receiptDigest"],
  );
  if (!header || header.get("schemaVersion") !== 1) return undefined;
  const kind = header.get("kind");
  const operationRef = copyRef(header.get("operationRef"), "operation");
  if (!operationRef) return undefined;
  if (kind === "completed") {
    const values = readClosed(input, COMPLETED_KEYS);
    const attemptRef = copyRef(values?.get("attemptRef"), "attempt");
    const resultResourceRef = copyRef(values?.get("resultResourceRef"), "result-resource");
    const usageReceiptRef = copyRef(values?.get("usageReceiptRef"), "usage-receipt");
    const receiptDigest = values?.get("receiptDigest");
    if (!values || !attemptRef || !resultResourceRef || !usageReceiptRef || !isDigest(receiptDigest)) return undefined;
    return Object.freeze({
      schemaVersion: 1 as const,
      kind: "completed" as const,
      operationRef,
      attemptRef,
      resultResourceRef,
      usageReceiptRef,
      receiptDigest,
    });
  }
  if (kind === "failed") {
    const values = readClosed(input, FAILED_KEYS);
    const attemptRef = copyRef(values?.get("attemptRef"), "attempt");
    const code = values?.get("code");
    const resultResourceRefs = copyRefList(values?.get("resultResourceRefs"), "result-resource");
    const usageReceiptRefs = copyRefList(values?.get("usageReceiptRefs"), "usage-receipt");
    const receiptDigest = values?.get("receiptDigest");
    if (!values || !attemptRef || typeof code !== "string" || !resultResourceRefs || !usageReceiptRefs || !isDigest(receiptDigest)) {
      return undefined;
    }
    return Object.freeze({
      schemaVersion: 1 as const,
      kind: "failed" as const,
      operationRef,
      attemptRef,
      code,
      resultResourceRefs,
      usageReceiptRefs,
      receiptDigest,
    });
  }
  if (kind === "cancelled") {
    const values = readClosed(input, CANCELLED_KEYS);
    const attemptRef = copyRef(values?.get("attemptRef"), "attempt");
    const code = values?.get("code");
    const resultResourceRefs = copyRefList(values?.get("resultResourceRefs"), "result-resource");
    const usageReceiptRefs = copyRefList(values?.get("usageReceiptRefs"), "usage-receipt");
    const receiptDigest = values?.get("receiptDigest");
    if (!values || !attemptRef || (code !== "MODEL_CANCELLED" && code !== "MODEL_TIMEOUT") ||
      !resultResourceRefs || !usageReceiptRefs || !isDigest(receiptDigest)) {
      return undefined;
    }
    return Object.freeze({
      schemaVersion: 1 as const,
      kind: "cancelled" as const,
      operationRef,
      attemptRef,
      code,
      resultResourceRefs,
      usageReceiptRefs,
      receiptDigest,
    });
  }
  if (kind === "reconciliation_required") {
    const values = readClosed(input, [...MODEL_RECON_REQUIRED, ...MODEL_RECON_OPTIONAL], MODEL_RECON_REQUIRED);
    const attemptRef = copyRef(values?.get("attemptRef"), "attempt");
    const stage = values?.get("stage");
    const receiptDigest = values?.get("receiptDigest");
    if (!values || !attemptRef || typeof stage !== "string" || !isDigest(receiptDigest)) return undefined;
    const inspectRaw = values.has("inspectRefs")
      ? readClosed(
        values.get("inspectRefs"),
        ["networkPreparationRef", "dispatchReceiptRef", "resultResourceRefs", "usageReceiptRefs"],
        ["resultResourceRefs", "usageReceiptRefs"],
      )
      : undefined;
    if (values.has("inspectRefs")) {
      const resultResourceRefs = copyRefList(inspectRaw?.get("resultResourceRefs"), "result-resource");
      const usageReceiptRefs = copyRefList(inspectRaw?.get("usageReceiptRefs"), "usage-receipt");
      if (!inspectRaw || !resultResourceRefs || !usageReceiptRefs) return undefined;
      return Object.freeze({
        schemaVersion: 1 as const,
        kind: "reconciliation_required" as const,
        operationRef,
        attemptRef,
        stage,
        inspectRefs: Object.freeze({ resultResourceRefs, usageReceiptRefs }),
        receiptDigest,
      });
    }
    return Object.freeze({
      schemaVersion: 1 as const,
      kind: "reconciliation_required" as const,
      operationRef,
      attemptRef,
      stage,
      receiptDigest,
    });
  }
  return undefined;
}

export function decodeM2ProductFunctionPrepareResultV1(
  input: unknown,
): M2ProductFunctionPrepareResultV1 | undefined {
  const header = readClosed(
    input,
    [
      "schemaVersion",
      "kind",
      "context",
      "continuation",
      "terminal",
      "disposition",
      "dispositionDigest",
      "operationRef",
      "attemptRef",
      "code",
      "terminalFingerprint",
      "retryEligible",
      "final",
      "stage",
      "receiptDigest",
    ],
    ["schemaVersion", "kind"],
  );
  if (!header || header.get("schemaVersion") !== 1) return undefined;
  const kind = header.get("kind");
  if (kind === "ready") {
    const values = readClosed(input, READY_KEYS);
    const context = decodeContext(values?.get("context"));
    const continuation = values?.get("continuation");
    if (!values || !context || typeof continuation !== "object" || continuation === null) return undefined;
    return Object.freeze({ kind: "ready" as const, context, continuation });
  }
  if (kind === "terminal") {
    const values = readClosed(input, TERMINAL_WITH_CONTEXT_KEYS);
    const context = decodeContext(values?.get("context"));
    const terminal = decodeModelTerminal(values?.get("terminal"));
    if (!values || !context || !terminal) return undefined;
    return Object.freeze({ kind: "terminal" as const, context, terminal });
  }
  if (kind === "abandoned") {
    const values = readClosed(input, ABANDONED_KEYS);
    const context = decodeContext(values?.get("context"));
    const disposition = values?.get("disposition");
    const dispositionDigest = values?.get("dispositionDigest");
    if (!values || !context || typeof disposition !== "string" ||
      !(ABANDON_DISPOSITIONS as readonly string[]).includes(disposition) || !isDigest(dispositionDigest)) {
      return undefined;
    }
    return Object.freeze({
      kind: "abandoned" as const,
      context,
      disposition: disposition as M2ProductFunctionAbandonDispositionV1,
      dispositionDigest,
    });
  }
  if (kind === "terminal_without_context") {
    const values = readClosed(input, WITHOUT_CONTEXT_KEYS);
    const operationRef = copyRef(values?.get("operationRef"), "operation");
    const attemptRef = copyRef(values?.get("attemptRef"), "attempt");
    const code = values?.get("code");
    const terminalFingerprint = values?.get("terminalFingerprint");
    if (!values || !operationRef || !attemptRef || typeof code !== "string" || !isDigest(terminalFingerprint)) {
      return undefined;
    }
    return Object.freeze({
      kind: "terminal_without_context" as const,
      operationRef,
      attemptRef,
      code,
      terminalFingerprint,
    });
  }
  if (kind === "retry_required_without_context") {
    const values = readClosed(input, RETRY_KEYS);
    const operationRef = copyRef(values?.get("operationRef"), "operation");
    const attemptRef = copyRef(values?.get("attemptRef"), "attempt");
    const code = values?.get("code");
    const terminalFingerprint = values?.get("terminalFingerprint");
    if (!values || !operationRef || !attemptRef || typeof code !== "string" || !isDigest(terminalFingerprint) ||
      values.get("retryEligible") !== true || values.get("final") !== false) {
      return undefined;
    }
    return Object.freeze({
      kind: "retry_required_without_context" as const,
      operationRef,
      attemptRef,
      code,
      terminalFingerprint,
      retryEligible: true as const,
      final: false as const,
    });
  }
  if (kind === "reconciliation_required") {
    const values = readClosed(input, PREPARE_RECON_KEYS);
    const operationRef = copyRef(values?.get("operationRef"), "operation");
    const attemptRaw = values?.get("attemptRef");
    const attemptRef = attemptRaw === null ? null : copyRef(attemptRaw, "attempt");
    const stage = values?.get("stage");
    const receiptDigest = values?.get("receiptDigest");
    if (!values || !operationRef || attemptRef === undefined || typeof stage !== "string" || !isDigest(receiptDigest)) {
      return undefined;
    }
    return Object.freeze({
      kind: "reconciliation_required" as const,
      operationRef,
      attemptRef,
      stage,
      receiptDigest,
    });
  }
  return undefined;
}

export function decodeM2ProductFunctionModelTerminalV1(
  input: unknown,
): M2ProductFunctionModelTerminalV1 | undefined {
  return decodeModelTerminal(input);
}

export function readClosedOwnerCodeV1(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(error, "code");
    return isDataDescriptor(descriptor) && typeof descriptor.value === "string" ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

export function readClosedOwnerIssuesV1(error: unknown): readonly M2ProductFunctionIssueRefV1[] {
  if (typeof error !== "object" || error === null) return Object.freeze([]);
  try {
    const descriptor = Object.getOwnPropertyDescriptor(error, "issueRefs");
    if (!isDataDescriptor(descriptor) || !Array.isArray(descriptor.value)) return Object.freeze([]);
    const issues: M2ProductFunctionIssueRefV1[] = [];
    for (const entry of descriptor.value) {
      const values = readClosed(entry, ["code", "path"]);
      const code = values?.get("code");
      const path = values?.get("path");
      if (!values || typeof code !== "string" || typeof path !== "string") continue;
      issues.push(freezeIssue(code, path));
    }
    return boundM2ProductFunctionIssueRefsV1(issues);
  } catch {
    return Object.freeze([]);
  }
}

export function mapFunctionGetCodeV1(code: string | undefined): "FUNCTION_NOT_FOUND" | "FUNCTION_REVISION_UNAVAILABLE" | "FUNCTION_INVALID" | "reconciliation" {
  if (code === "FUNCTION_NOT_FOUND" || code === "RESOURCE_NOT_FOUND" || code === "NOT_FOUND") {
    return "FUNCTION_NOT_FOUND";
  }
  if (
    code === "FUNCTION_REVISION_UNAVAILABLE" ||
    code === "REF_STALE" ||
    code === "RESOURCE_TOMBSTONED" ||
    code === "FINGERPRINT_MISMATCH" ||
    code === "FUNCTION_REVISION_CONFLICT"
  ) {
    return "FUNCTION_REVISION_UNAVAILABLE";
  }
  if (code === "FUNCTION_INVALID") return "FUNCTION_INVALID";
  return "reconciliation";
}

export function mapContractGetCodeV1(code: string | undefined): "CONTRACT_NOT_FOUND" | "CONTRACT_INVALID" | "CONTRACT_MISMATCH" | "reconciliation" {
  if (code === "CONTRACT_NOT_FOUND" || code === "RESOURCE_NOT_FOUND" || code === "NOT_FOUND") {
    return "CONTRACT_NOT_FOUND";
  }
  if (code === "CONTRACT_INVALID") return "CONTRACT_INVALID";
  if (code === "CONTRACT_MISMATCH") return "CONTRACT_MISMATCH";
  return "reconciliation";
}

export function mapPromptLeaseCodeV1(code: string | undefined): string | undefined {
  if (
    code === "FUNCTION_INVALID" ||
    code === "PROMPT_BUILDER_MISSING" ||
    code === "PROMPT_BUILDER_FINGERPRINT_MISMATCH" ||
    code === "PROMPT_BUILDER_DUPLICATE" ||
    code === "CONTRACT_MISMATCH"
  ) {
    return code;
  }
  return undefined;
}

export function mapValidatorLeaseCodeV1(code: string | undefined): string | undefined {
  if (
    code === "CONTRACT_INVALID" ||
    code === "VALIDATOR_MISSING" ||
    code === "VALIDATOR_FINGERPRINT_MISMATCH" ||
    code === "VALIDATOR_DUPLICATE" ||
    code === "CONTRACT_MISMATCH"
  ) {
    return code;
  }
  return undefined;
}

export function mapFinalResolutionFunctionCodeV1(modelCode: string): string {
  if (modelCode === "IDEMPOTENCY_CONFLICT") return "IDEMPOTENCY_CONFLICT";
  if (modelCode === "ATTACHMENT_MISSING" || modelCode === "ATTACHMENT_MISMATCH") return "ATTACHMENT_MISSING";
  return "MODEL_RESOLUTION_FAILED";
}

export function isFinalResolutionCodeV1(code: string): boolean {
  return (FINAL_RESOLUTION_CODES as readonly string[]).includes(code);
}

export function isRetryResolutionCodeV1(code: string): boolean {
  return (RETRY_RESOLUTION_CODES as readonly string[]).includes(code);
}

export function isExecutionUnavailableCodeV1(code: string): boolean {
  return (EXECUTION_UNAVAILABLE_CODES as readonly string[]).includes(code);
}

export function isInputClassModelCodeV1(code: string): boolean {
  return (INPUT_CLASS_CODES as readonly string[]).includes(code);
}

export function mapResumeReconciliationStageV1(modelStage: string): M2ProductFunctionStageV1 {
  if (modelStage === "result_resource") return "result_resource";
  return "model_resume";
}

export function schemaIssuesFromValidationV1(
  issues: readonly JsonValueValidationIssueV1[],
): readonly M2ProductFunctionIssueRefV1[] {
  return boundM2ProductFunctionIssueRefsV1(issues);
}

function receiptOrEmpty(digest: M2ProductFunctionDigestV1 | undefined): M2ProductFunctionDigestV1 {
  return digest ?? `sha256:${"0".repeat(64)}`;
}

export function completedM2ProductFunctionTerminalV1<TOutput>(input: Readonly<{
  value: TOutput;
  evidence: Extract<M2ProductFunctionEvidenceV1, { kind: "full_model_terminal" }>;
  outputValidationReceiptDigest: M2ProductFunctionDigestV1;
  relatedDigest: M2ProductFunctionDigestV1;
}>): M2ProductFunctionTerminalV1<TOutput> {
  return Object.freeze({
    schemaVersion: 1 as const,
    kind: "completed" as const,
    value: input.value,
    evidence: input.evidence,
    outputValidationReceiptDigest: input.outputValidationReceiptDigest,
    receiptDigest: receiptOrEmpty(digestM2ProductFunctionReceiptV1({
      kind: "completed",
      codeOrStage: null,
      evidenceKind: "full_model_terminal",
      issueRefs: Object.freeze([]),
      relatedDigest: input.relatedDigest,
    })),
  });
}

export function failedM2ProductFunctionTerminalV1(input: Readonly<{
  code: string;
  issueRefs: readonly M2ProductFunctionIssueRefV1[];
  evidence?: M2ProductFunctionEvidenceV1;
  relatedDigest?: M2ProductFunctionDigestV1 | null;
}>): Extract<M2ProductFunctionTerminalV1, { kind: "failed" }> {
  const issueRefs = boundM2ProductFunctionIssueRefsV1(input.issueRefs);
  const evidenceKind = input.evidence === undefined ? null : input.evidence.kind;
  const terminal: {
    schemaVersion: 1;
    kind: "failed";
    code: string;
    issueRefs: readonly M2ProductFunctionIssueRefV1[];
    receiptDigest: M2ProductFunctionDigestV1;
    evidence?: M2ProductFunctionEvidenceV1;
  } = {
    schemaVersion: 1,
    kind: "failed",
    code: input.code,
    issueRefs,
    receiptDigest: receiptOrEmpty(digestM2ProductFunctionReceiptV1({
      kind: "failed",
      codeOrStage: input.code,
      evidenceKind,
      issueRefs,
      relatedDigest: input.relatedDigest ?? null,
    })),
  };
  if (input.evidence !== undefined) terminal.evidence = input.evidence;
  return Object.freeze(terminal);
}

export function cancelledM2ProductFunctionTerminalV1(input: Readonly<{
  code: string;
  evidence?: M2ProductFunctionEvidenceV1;
  relatedDigest?: M2ProductFunctionDigestV1 | null;
}>): Extract<M2ProductFunctionTerminalV1, { kind: "cancelled" }> {
  const evidenceKind = input.evidence === undefined ? null : input.evidence.kind;
  const terminal: {
    schemaVersion: 1;
    kind: "cancelled";
    code: string;
    receiptDigest: M2ProductFunctionDigestV1;
    evidence?: M2ProductFunctionEvidenceV1;
  } = {
    schemaVersion: 1,
    kind: "cancelled",
    code: input.code,
    receiptDigest: receiptOrEmpty(digestM2ProductFunctionReceiptV1({
      kind: "cancelled",
      codeOrStage: input.code,
      evidenceKind,
      issueRefs: Object.freeze([]),
      relatedDigest: input.relatedDigest ?? null,
    })),
  };
  if (input.evidence !== undefined) terminal.evidence = input.evidence;
  return Object.freeze(terminal);
}

export function reconM2ProductFunctionTerminalV1(input: Readonly<{
  stage: M2ProductFunctionStageV1;
  evidence?: M2ProductFunctionEvidenceV1;
  relatedDigest?: M2ProductFunctionDigestV1 | null;
}>): Extract<M2ProductFunctionTerminalV1, { kind: "reconciliation_required" }> {
  const evidenceKind = input.evidence === undefined ? null : input.evidence.kind;
  const terminal: {
    schemaVersion: 1;
    kind: "reconciliation_required";
    stage: M2ProductFunctionStageV1;
    receiptDigest: M2ProductFunctionDigestV1;
    evidence?: M2ProductFunctionEvidenceV1;
  } = {
    schemaVersion: 1,
    kind: "reconciliation_required",
    stage: input.stage,
    receiptDigest: receiptOrEmpty(digestM2ProductFunctionReceiptV1({
      kind: "reconciliation_required",
      codeOrStage: input.stage,
      evidenceKind,
      issueRefs: Object.freeze([]),
      relatedDigest: input.relatedDigest ?? null,
    })),
  };
  if (input.evidence !== undefined) terminal.evidence = input.evidence;
  return Object.freeze(terminal);
}

export function pairEvidenceV1(input: Readonly<{
  functionRef: ExactRef<"product-function">;
  inputContractRef: ExactRef<"contract">;
  outputContractRef: ExactRef<"contract">;
  modelOperationRef: ExactRef<"operation">;
  modelAttemptRef: ExactRef<"attempt">;
  preparedCommandFingerprint: M2ProductFunctionDigestV1;
  callerInputFingerprint: M2ProductFunctionDigestV1;
  modelCode: string;
  terminalFingerprint: M2ProductFunctionDigestV1;
}>): Extract<M2ProductFunctionEvidenceV1, { kind: "pair_without_resolution" }> {
  return Object.freeze({
    kind: "pair_without_resolution" as const,
    functionRef: Object.freeze({ ...input.functionRef }),
    inputContractRef: Object.freeze({ ...input.inputContractRef }),
    outputContractRef: Object.freeze({ ...input.outputContractRef }),
    modelOperationRef: Object.freeze({ ...input.modelOperationRef }),
    modelAttemptRef: Object.freeze({ ...input.modelAttemptRef }),
    resultResourceRefs: Object.freeze([]) as readonly [],
    usageReceiptRefs: Object.freeze([]) as readonly [],
    preparedCommandFingerprint: input.preparedCommandFingerprint,
    callerInputFingerprint: input.callerInputFingerprint,
    modelCode: input.modelCode,
    terminalFingerprint: input.terminalFingerprint,
  });
}

export function partialEvidenceV1(input: Readonly<{
  context: M2ProductFunctionPreparedContextV1;
  functionRef: ExactRef<"product-function">;
  inputContractRef: ExactRef<"contract">;
  outputContractRef: ExactRef<"contract">;
  dispositionDigest?: M2ProductFunctionDigestV1;
}>): Extract<M2ProductFunctionEvidenceV1, { kind: "partial_prepared" }> {
  const evidence: {
    kind: "partial_prepared";
    functionRef: ExactRef<"product-function">;
    inputContractRef: ExactRef<"contract">;
    outputContractRef: ExactRef<"contract">;
    modelOperationRef: ExactRef<"operation">;
    modelAttemptRef: ExactRef<"attempt">;
    resultResourceRefs: readonly [];
    usageReceiptRefs: readonly [];
    modelRef: ExactRef<"model">;
    source: "exact" | "purpose_binding";
    resolutionReceiptDigest: M2ProductFunctionDigestV1;
    preparedCommandFingerprint: M2ProductFunctionDigestV1;
    callerInputFingerprint: M2ProductFunctionDigestV1;
    dispositionDigest?: M2ProductFunctionDigestV1;
  } = {
    kind: "partial_prepared",
    functionRef: Object.freeze({ ...input.functionRef }),
    inputContractRef: Object.freeze({ ...input.inputContractRef }),
    outputContractRef: Object.freeze({ ...input.outputContractRef }),
    modelOperationRef: Object.freeze({ ...input.context.operationRef }),
    modelAttemptRef: Object.freeze({ ...input.context.attemptRef }),
    resultResourceRefs: Object.freeze([]) as readonly [],
    usageReceiptRefs: Object.freeze([]) as readonly [],
    modelRef: Object.freeze({ ...input.context.modelRef }),
    source: input.context.source,
    resolutionReceiptDigest: input.context.resolutionReceiptDigest,
    preparedCommandFingerprint: input.context.preparedCommandFingerprint,
    callerInputFingerprint: input.context.callerInputFingerprint,
  };
  if (input.dispositionDigest !== undefined) evidence.dispositionDigest = input.dispositionDigest;
  return Object.freeze(evidence);
}

export function fullEvidenceFromCompletedV1(input: Readonly<{
  functionRef: ExactRef<"product-function">;
  inputContractRef: ExactRef<"contract">;
  outputContractRef: ExactRef<"contract">;
  context: M2ProductFunctionPreparedContextV1;
  terminal: M2ProductFunctionModelCompletedV1;
}>): Extract<M2ProductFunctionEvidenceV1, { kind: "full_model_terminal" }> {
  return Object.freeze({
    kind: "full_model_terminal" as const,
    functionRef: Object.freeze({ ...input.functionRef }),
    inputContractRef: Object.freeze({ ...input.inputContractRef }),
    outputContractRef: Object.freeze({ ...input.outputContractRef }),
    modelOperationRef: Object.freeze({ ...input.terminal.operationRef }),
    modelAttemptRef: Object.freeze({ ...input.terminal.attemptRef }),
    resultResourceRefs: Object.freeze([Object.freeze({ ...input.terminal.resultResourceRef })]),
    usageReceiptRefs: Object.freeze([Object.freeze({ ...input.terminal.usageReceiptRef })]),
    modelReceiptDigest: input.terminal.receiptDigest,
    modelRef: Object.freeze({ ...input.context.modelRef }),
    source: input.context.source,
    resolutionReceiptDigest: input.context.resolutionReceiptDigest,
  });
}

export function fullEvidenceFromFailedOrCancelledV1(input: Readonly<{
  functionRef: ExactRef<"product-function">;
  inputContractRef: ExactRef<"contract">;
  outputContractRef: ExactRef<"contract">;
  context: M2ProductFunctionPreparedContextV1;
  terminal: M2ProductFunctionModelFailedV1 | M2ProductFunctionModelCancelledV1;
}>): Extract<M2ProductFunctionEvidenceV1, { kind: "full_model_terminal" }> {
  return Object.freeze({
    kind: "full_model_terminal" as const,
    functionRef: Object.freeze({ ...input.functionRef }),
    inputContractRef: Object.freeze({ ...input.inputContractRef }),
    outputContractRef: Object.freeze({ ...input.outputContractRef }),
    modelOperationRef: Object.freeze({ ...input.terminal.operationRef }),
    modelAttemptRef: Object.freeze({ ...input.terminal.attemptRef }),
    resultResourceRefs: Object.freeze(input.terminal.resultResourceRefs.map((ref) => Object.freeze({ ...ref }))),
    usageReceiptRefs: Object.freeze(input.terminal.usageReceiptRefs.map((ref) => Object.freeze({ ...ref }))),
    modelReceiptDigest: input.terminal.receiptDigest,
    modelRef: Object.freeze({ ...input.context.modelRef }),
    source: input.context.source,
    resolutionReceiptDigest: input.context.resolutionReceiptDigest,
  });
}

export function decodePromptBuilderOutputV1(input: unknown): PromptBuilderOutputV1 | undefined {
  const values = readClosed(input, ["schemaVersion", "messages"]);
  if (!values || values.get("schemaVersion") !== 1 || !Array.isArray(values.get("messages"))) return undefined;
  const messages = values.get("messages") as readonly ModelMessageInputV1[];
  return Object.freeze({
    schemaVersion: 1 as const,
    messages: Object.freeze([...messages]),
  });
}

export function resolutionContextFromEvidenceV1(
  evidence: Extract<M2ProductFunctionEvidenceV1, { kind: "full_model_terminal" }>,
): Readonly<{
  schemaVersion: 1;
  modelRef: ExactRef<"model">;
  source: "exact" | "purpose_binding";
  resolutionReceiptDigest: M2ProductFunctionDigestV1;
}> {
  return Object.freeze({
    schemaVersion: 1 as const,
    modelRef: evidence.modelRef,
    source: evidence.source,
    resolutionReceiptDigest: evidence.resolutionReceiptDigest,
  });
}

export function snapshotAttemptMatchesV1(
  producedByAttemptRef: ExactRef<"attempt"> | undefined,
  expected: ExactRef<"attempt">,
): boolean {
  return producedByAttemptRef === undefined || sameRef(producedByAttemptRef, expected);
}

export function snapshotSessionMatchesV1(
  snapshotSessionRef: ExactRef<"session">,
  expected: ExactRef<"session">,
): boolean {
  return sameRef(snapshotSessionRef, expected);
}
