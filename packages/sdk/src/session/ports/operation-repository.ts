import {
  deriveOwnerNamespaceDigest,
  validateAppIdentity,
  type ExactRef,
  type OwnerScope,
  type RuntimeIdentity,
} from "../../kernel/identity.js";
import { validateClockReading } from "../../kernel/clock.js";
import { canonicalSafeIntegerDecimalBytes } from "../../kernel/canonical-integer.js";
import { sha256Digest, sha256Hex } from "../../kernel/sha256.js";
import { createRuntimeHostError } from "../../host/errors.js";
import type { RuntimeHostErrorCode } from "../../host/errors.js";
import type {
  AtomicStorePort,
  CanonicalStoreCodec,
  LeaseStorePort,
  StoreCommitReceipt,
  StoredEnvelope,
} from "../../host/contract.js";
import { computeAtomicCommitFingerprint } from "../../storage/atomic-store.js";
import {
  isDomainId,
  readClosedDataObject,
  snapshotHas,
  snapshotValue,
  copyExactRefForDomain,
  validateAttemptRef,
} from "../core/index.js";
import { classifyProductFunctionPreparationStageEdgeV1 } from "../domain/preparation-stage-edge.js";
import {
  copyOperationRecordForDomain,
  type OperationRecordV1,
} from "../core/index.js";
import { validateOperationRef } from "../core/index.js";
import {
  validateCanonicalEventIntent,
  type CanonicalEventIntentV1,
} from "../core/index.js";

export interface OperationAcceptedClockV1 {
  readonly wallTimeMs: number;
  readonly monotonicMs: number;
  readonly clockFingerprint: string;
}

export type OperationCommandKindV1 =
  | "prepare-operation"
  | "prepare-attempt"
  | "record-preparation-stage"
  | "finalize-preparation"
  | "begin-product-function-run"
  | "fence-builder-invocation"
  | "record-product-function-prompt"
  | "record-product-function-prepared-attempt"
  | "record-product-function-prepared-request"
  | "record-product-function-dispatch-prepare"
  | "record-product-function-dispatch-route"
  | "record-product-function-dispatch-auth"
  | "record-product-function-dispatch-header"
  | "record-product-function-dispatch-profile"
  | "record-product-function-execute-intent"
  | "mark-dispatched"
  | "mark-receiving"
  | "settle-attempt"
  | "mark-unknown"
  | "reconcile-attempt"
  | "cancel-operation"
  | "fail-validation"
  | "fail-preparation"
  | "retry-as-new";

export interface OperationPreparationFinalizeBindingPayloadV1 {
  readonly expectedStage: "model_resolved";
  readonly bindingDigest: `sha256:${string}`;
  readonly preparedFingerprint: `sha256:${string}`;
  readonly bindingObject?: Readonly<Record<string, unknown>>;
}

export type OperationPreparationStageFactV1 =
  | Readonly<{
      readonly kind: "function_bundle";
      readonly ref: ExactRef<"frozen-resource-bundle">;
      readonly receiptDigest: `sha256:${string}`;
    }>
  | Readonly<{
      readonly kind: "contract_bundle";
      readonly ref: ExactRef<"frozen-resource-bundle">;
      readonly receiptDigest: `sha256:${string}`;
    }>
  | Readonly<{
      readonly kind: "input_resource";
      readonly ref: ExactRef<"result-resource">;
      readonly receiptDigest: `sha256:${string}`;
    }>
  | Readonly<{
      readonly kind: "model_resolution";
      readonly ref: ExactRef<"model-resolution-receipt">;
      readonly receiptDigest: `sha256:${string}`;
    }>;

export interface OperationPreparationStagePayloadV1 {
  readonly currentStage: "operation_prepared" | "function_frozen" | "contracts_frozen" | "input_persisted";
  readonly nextStage: "function_frozen" | "contracts_frozen" | "input_persisted" | "model_resolved";
  readonly fact: OperationPreparationStageFactV1;
}

export interface OperationPreparationBeginTotalPayloadV1 {
  readonly operationTotalMs: number;
}

export interface ProductFunctionRunBeginPayloadV1 {
  readonly runCommandFingerprint: `sha256:${string}`;
}

export interface ProductFunctionPromptPersistPayloadV1 {
  readonly expectedStage: "builder_invocation_fenced";
  readonly resourceRef: ExactRef<"result-resource">;
  readonly contentDigest: `sha256:${string}`;
  readonly messageIntentFingerprint: `sha256:${string}`;
  readonly promptFactDigest: `sha256:${string}`;
}

export interface ProductFunctionPreparedAttemptPayloadV1 {
  readonly expectedStage: "prompt_persisted";
  readonly disposition: "existing_attempt";
  readonly newOperationCount: 0;
  readonly newAttemptCount: 0;
}

export interface ProductFunctionPreparedRequestPayloadV1 {
  readonly expectedStage: "prompt_persisted";
  readonly requestBodyDigest: `sha256:${string}`;
  readonly providerEffect: 0;
}

export interface ProductFunctionDispatchPreparePayloadV1 {
  readonly expectedStage: "prompt_persisted";
  readonly phase: "prepare";
  readonly providerEffect: 0;
}

export interface ProductFunctionDispatchRoutePayloadV1 {
  readonly expectedStage: "prompt_persisted";
  readonly routeKey: "openai.chat-completions.v1" | "anthropic.messages.v1";
  readonly providerEffect: 0;
}

export interface ProductFunctionDispatchAuthPayloadV1 {
  readonly expectedStage: "prompt_persisted";
  readonly method: "POST";
  readonly authScheme: "bearer" | "x-api-key";
  readonly providerEffect: 0;
}

export interface ProductFunctionDispatchHeaderPayloadV1 {
  readonly expectedStage: "prompt_persisted";
  readonly headerName: "content-type";
  readonly headerValue: "application/json";
  readonly providerEffect: 0;
}

export interface ProductFunctionDispatchProfilePayloadV1 {
  readonly expectedStage: "prompt_persisted";
  readonly phase: "prepare";
  readonly routeKey: "openai.chat-completions.v1" | "anthropic.messages.v1";
  readonly method: "POST";
  readonly authScheme: "bearer" | "x-api-key";
  readonly headerName: "content-type";
  readonly headerValue: "application/json";
  readonly providerEffect: 0;
}

export interface ProductFunctionExecuteIntentPayloadV1 {
  readonly expectedStage: "prompt_persisted";
  readonly phase: "execute";
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly connectTimeoutMs: number;
  readonly idleTimeoutMs: number;
  readonly totalTimeoutMs: number;
}

export interface ProductFunctionBuilderFencePayloadV1 {
  readonly expectedStage: "run_reserved";
  readonly fact: ProductFunctionBuilderInvocationFactV1;
}

export interface ProductFunctionBuilderInvocationFactV1 {
  readonly schemaVersion: 1;
  readonly builderDescriptor: Readonly<{
    readonly kind: "prompt_builder_v1";
    readonly fingerprint: `sha256:${string}`;
  }>;
  readonly attachmentReceiptDigest: `sha256:${string}`;
  readonly attachmentLeaseDigest: `sha256:${string}`;
  readonly functionUseDecisionDigest: `sha256:${string}`;
  readonly inputContractUseDecisionDigest: `sha256:${string}`;
  readonly outputContractUseDecisionDigest: `sha256:${string}`;
  readonly modelUseDecisionDigest: `sha256:${string}`;
  readonly builderDeadlineDigest: `sha256:${string}`;
  readonly invocationFingerprint: `sha256:${string}`;
}

export type OperationCommandFactPayloadV1 =
  | OperationPreparationFinalizeBindingPayloadV1
  | OperationPreparationStagePayloadV1
  | OperationPreparationBeginTotalPayloadV1
  | ProductFunctionRunBeginPayloadV1
  | ProductFunctionBuilderFencePayloadV1
  | ProductFunctionPromptPersistPayloadV1
  | ProductFunctionPreparedAttemptPayloadV1
  | ProductFunctionPreparedRequestPayloadV1
  | ProductFunctionDispatchPreparePayloadV1
  | ProductFunctionDispatchRoutePayloadV1
  | ProductFunctionDispatchAuthPayloadV1
  | ProductFunctionDispatchHeaderPayloadV1
  | ProductFunctionDispatchProfilePayloadV1
  | ProductFunctionExecuteIntentPayloadV1;

export interface OperationCommandFactV1 {
  readonly schemaVersion: 1;
  readonly commandId: `sha256:${string}`;
  readonly commandFingerprint: `sha256:${string}`;
  readonly kind: OperationCommandKindV1;
  readonly acceptedClock: OperationAcceptedClockV1;
  readonly committedOperationRef: ExactRef<"operation">;
  readonly changedAttemptRef?: ExactRef<"attempt">;
  readonly eventIntent?: CanonicalEventIntentV1;
  readonly payload?: OperationCommandFactPayloadV1;
}

export interface OperationStoredRecordV1 {
  readonly schemaVersion: 1;
  readonly operation: OperationRecordV1;
  readonly lastAcceptedClock: OperationAcceptedClockV1;
  readonly commandFacts: readonly OperationCommandFactV1[];
}

export interface OperationStoredEnvelope {
  readonly ref: ExactRef<"operation.aggregate">;
  readonly ownerDigest: `sha256:${string}`;
  readonly valueDigest: `sha256:${string}`;
  readonly record: OperationStoredRecordV1;
}

export interface OperationRepositoryListInput {
  readonly queryFingerprint: `sha256:${string}`;
  readonly limit: number;
  readonly cursor?: string;
}

export interface OperationRepositoryPage {
  readonly items: readonly OperationStoredEnvelope[];
  readonly nextCursor?: string;
  readonly snapshotDigest: `sha256:${string}`;
}

export interface OperationMutationGuard {
  readonly current: OperationStoredEnvelope | null;
  commit(next: OperationStoredRecordV1): Promise<OperationStoredEnvelope>;
  close(): Promise<void>;
}

export interface OperationRepository {
  get(operationId: string): Promise<OperationStoredEnvelope | null>;
  list(input: OperationRepositoryListInput): Promise<OperationRepositoryPage>;
  openMutation(operationId: string): Promise<OperationMutationGuard>;
}

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });
export const OPERATION_AGGREGATE_KIND_V1 = "operation.aggregate";
const CODEC_ID = "prologue.operation.aggregate";
const CODEC_VERSION = 1;
const LEASE_TTL_MS = 30_000;
const MAX_ENCODED_BYTES = 1_048_576;
const MAX_FACTS = 258;
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const SAFE_CURSOR_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const HOST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;

const COMMAND_KINDS = Object.freeze([
  "prepare-operation",
  "prepare-attempt",
  "record-preparation-stage",
  "finalize-preparation",
  "begin-product-function-run",
  "fence-builder-invocation",
  "record-product-function-prompt",
  "record-product-function-prepared-attempt",
  "record-product-function-prepared-request",
  "record-product-function-dispatch-prepare",
  "record-product-function-dispatch-route",
  "record-product-function-dispatch-auth",
  "record-product-function-dispatch-header",
  "record-product-function-dispatch-profile",
  "record-product-function-execute-intent",
  "mark-dispatched",
  "mark-receiving",
  "settle-attempt",
  "mark-unknown",
  "reconcile-attempt",
  "cancel-operation",
  "fail-validation",
  "fail-preparation",
  "retry-as-new",
] as const);

const EVENT_KIND_BY_COMMAND = Object.freeze({
  "mark-receiving": "operation.mark_receiving",
  "settle-attempt": "operation.settle_attempt",
  "mark-unknown": "operation.mark_unknown",
  "reconcile-attempt": "operation.reconcile_attempt",
  "cancel-operation": "operation.cancel",
  "fail-validation": "operation.fail_validation",
} as const satisfies Partial<Record<OperationCommandKindV1, string>>);

const EVENT_OPERATION_STATES = Object.freeze([
  "prepared",
  "running",
  "completed",
  "failed",
  "cancelled",
  "reconciliation_required",
] as const);

const HOST_CODES = Object.freeze([
  "LEASE_HELD",
  "LEASE_LOST",
  "CLOCK_UNSAFE",
  "STORAGE_CORRUPT",
  "STORAGE_UNAVAILABLE",
  "CURSOR_INVALID",
  "HOST_RESPONSE_INVALID",
  "REVISION_CONFLICT",
  "IDEMPOTENCY_CONFLICT",
] as const satisfies readonly RuntimeHostErrorCode[]);

type PreservedHostCode = (typeof HOST_CODES)[number];

class OperationRepositoryLimitError extends Error {
  readonly code = "OPERATION_LIMIT_EXCEEDED" as const;
  readonly retry = "never" as const;
  readonly recovery = "reduce_input" as const;

  constructor() {
    super("OPERATION_LIMIT_EXCEEDED");
    Object.defineProperty(this, "stack", {
      configurable: false,
      enumerable: false,
      value: undefined,
      writable: false,
    });
    Object.freeze(this);
  }
}

function storageCorrupt(): never {
  throw createRuntimeHostError("STORAGE_CORRUPT");
}

function invalidFactory(): never {
  throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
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

function isPreservedHostCode(input: unknown): input is PreservedHostCode {
  return typeof input === "string" && (HOST_CODES as readonly string[]).includes(input);
}

function normalizeFailure(error: unknown): Error {
  if (ownData(error, "code") === "OPERATION_LIMIT_EXCEEDED") {
    return new OperationRepositoryLimitError();
  }
  const code = ownData(error, "code");
  if (!isPreservedHostCode(code)) {
    return createRuntimeHostError("STORAGE_UNAVAILABLE");
  }
  if (code === "REVISION_CONFLICT") {
    const currentRevision = ownData(error, "currentRevision");
    if (
      typeof currentRevision === "number" &&
      Number.isInteger(currentRevision) &&
      currentRevision >= 0 &&
      currentRevision <= 2_147_483_647
    ) {
      return createRuntimeHostError("REVISION_CONFLICT", Object.freeze({ currentRevision }));
    }
    return createRuntimeHostError("STORAGE_CORRUPT");
  }
  return createRuntimeHostError(code);
}

function isDigest(input: unknown): input is `sha256:${string}` {
  return typeof input === "string" && DIGEST_PATTERN.test(input);
}

function isHostIdentifier(input: unknown): input is string {
  return typeof input === "string" &&
    TEXT_ENCODER.encode(input).byteLength >= 1 &&
    TEXT_ENCODER.encode(input).byteLength <= 256 &&
    HOST_ID_PATTERN.test(input);
}

function copyBindingObject(
  input: unknown,
  bindingDigest: `sha256:${string}`,
  preparedFingerprint: `sha256:${string}`,
): Readonly<Record<string, unknown>> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const copied: Record<string, unknown> = {};
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string") return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !("value" in descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      copied[key] = descriptor.value;
    }
    if (
      copied.schemaVersion !== 1 ||
      copied.bindingKind !== "product_function_v1" ||
      copied.bindingDigest !== bindingDigest ||
      copied.preparedFingerprint !== preparedFingerprint
    ) {
      return undefined;
    }
    return Object.freeze(copied);
  } catch {
    return undefined;
  }
}

function copyFinalizeBindingPayload(
  input: unknown,
): OperationPreparationFinalizeBindingPayloadV1 | undefined {
  const snapshot = readClosedDataObject(
    input,
    ["expectedStage", "bindingDigest", "preparedFingerprint"],
    ["bindingObject"],
  );
  if (!snapshot) return undefined;
  const expectedStage = snapshotValue(snapshot, "expectedStage");
  const bindingDigest = snapshotValue(snapshot, "bindingDigest");
  const preparedFingerprint = snapshotValue(snapshot, "preparedFingerprint");
  if (
    expectedStage !== "model_resolved" ||
    !isDigest(bindingDigest) ||
    !isDigest(preparedFingerprint)
  ) {
    return undefined;
  }
  if (!snapshotHas(snapshot, "bindingObject")) {
    return Object.freeze({
      expectedStage,
      bindingDigest,
      preparedFingerprint,
    });
  }
  const bindingObject = copyBindingObject(
    snapshotValue(snapshot, "bindingObject"),
    bindingDigest,
    preparedFingerprint,
  );
  if (bindingObject === undefined) return undefined;
  return Object.freeze({
    expectedStage,
    bindingDigest,
    preparedFingerprint,
    bindingObject,
  });
}

function copyStageFact(input: unknown): OperationPreparationStageFactV1 | undefined {
  const snapshot = readClosedDataObject(input, ["kind", "ref", "receiptDigest"]);
  if (!snapshot) return undefined;
  const kind = snapshotValue(snapshot, "kind");
  const receiptDigest = snapshotValue(snapshot, "receiptDigest");
  if (!isDigest(receiptDigest)) return undefined;
  if (kind === "function_bundle" || kind === "contract_bundle") {
    const ref = copyExactRefForDomain(snapshotValue(snapshot, "ref"), "frozen-resource-bundle");
    if (!ref) return undefined;
    return Object.freeze({ kind, ref, receiptDigest });
  }
  if (kind === "input_resource") {
    const ref = copyExactRefForDomain(snapshotValue(snapshot, "ref"), "result-resource");
    if (!ref) return undefined;
    return Object.freeze({ kind, ref, receiptDigest });
  }
  if (kind === "model_resolution") {
    const ref = copyExactRefForDomain(snapshotValue(snapshot, "ref"), "model-resolution-receipt");
    if (!ref) return undefined;
    return Object.freeze({ kind, ref, receiptDigest });
  }
  return undefined;
}

function copyStagePayload(
  input: unknown,
): OperationPreparationStagePayloadV1 | undefined {
  const snapshot = readClosedDataObject(input, ["currentStage", "nextStage", "fact"]);
  if (!snapshot) return undefined;
  const currentStage = snapshotValue(snapshot, "currentStage");
  const nextStage = snapshotValue(snapshot, "nextStage");
  const fact = copyStageFact(snapshotValue(snapshot, "fact"));
  if (!fact) return undefined;
  const edge = classifyProductFunctionPreparationStageEdgeV1(Object.freeze({
    currentStage,
    nextStage,
    factKind: fact.kind,
  }));
  if (edge.status !== "ok") return undefined;
  if (
    edge.value.currentStage !== "operation_prepared" &&
    edge.value.currentStage !== "function_frozen" &&
    edge.value.currentStage !== "contracts_frozen" &&
    edge.value.currentStage !== "input_persisted"
  ) {
    return undefined;
  }
  if (
    edge.value.nextStage !== "function_frozen" &&
    edge.value.nextStage !== "contracts_frozen" &&
    edge.value.nextStage !== "input_persisted" &&
    edge.value.nextStage !== "model_resolved"
  ) {
    return undefined;
  }
  return Object.freeze({
    currentStage: edge.value.currentStage,
    nextStage: edge.value.nextStage,
    fact,
  });
}

function copyBeginTotalPayload(
  input: unknown,
): OperationPreparationBeginTotalPayloadV1 | undefined {
  const snapshot = readClosedDataObject(input, ["operationTotalMs"]);
  if (!snapshot) return undefined;
  const operationTotalMs = snapshotValue(snapshot, "operationTotalMs");
  if (
    canonicalSafeIntegerDecimalBytes(operationTotalMs) === undefined ||
    typeof operationTotalMs !== "number" ||
    !Number.isInteger(operationTotalMs) ||
    Object.is(operationTotalMs, -0) ||
    operationTotalMs < 1 ||
    operationTotalMs > 900000
  ) {
    return undefined;
  }
  return Object.freeze({ operationTotalMs });
}

function copyRunBeginPayload(
  input: unknown,
): ProductFunctionRunBeginPayloadV1 | undefined {
  const snapshot = readClosedDataObject(input, ["runCommandFingerprint"]);
  if (!snapshot) return undefined;
  const runCommandFingerprint = snapshotValue(snapshot, "runCommandFingerprint");
  if (!isDigest(runCommandFingerprint)) return undefined;
  return Object.freeze({ runCommandFingerprint });
}

function copyBuilderDescriptor(
  input: unknown,
): ProductFunctionBuilderInvocationFactV1["builderDescriptor"] | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    const kind = Object.getOwnPropertyDescriptor(input, "kind");
    const fingerprint = Object.getOwnPropertyDescriptor(input, "fingerprint");
    if (
      kind === undefined ||
      fingerprint === undefined ||
      kind.value !== "prompt_builder_v1" ||
      !isDigest(fingerprint.value)
    ) {
      return undefined;
    }
    const copied: Record<string, unknown> = {};
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string") return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !("value" in descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      copied[key] = descriptor.value;
    }
    return Object.freeze(copied) as ProductFunctionBuilderInvocationFactV1["builderDescriptor"];
  } catch {
    return undefined;
  }
}

function copyBuilderFact(
  input: unknown,
): ProductFunctionBuilderInvocationFactV1 | undefined {
  const snapshot = readClosedDataObject(input, [
    "schemaVersion",
    "builderDescriptor",
    "attachmentReceiptDigest",
    "attachmentLeaseDigest",
    "functionUseDecisionDigest",
    "inputContractUseDecisionDigest",
    "outputContractUseDecisionDigest",
    "modelUseDecisionDigest",
    "builderDeadlineDigest",
    "invocationFingerprint",
  ]);
  if (!snapshot) return undefined;
  const schemaVersion = snapshotValue(snapshot, "schemaVersion");
  const builderDescriptor = copyBuilderDescriptor(snapshotValue(snapshot, "builderDescriptor"));
  const attachmentReceiptDigest = snapshotValue(snapshot, "attachmentReceiptDigest");
  const attachmentLeaseDigest = snapshotValue(snapshot, "attachmentLeaseDigest");
  const functionUseDecisionDigest = snapshotValue(snapshot, "functionUseDecisionDigest");
  const inputContractUseDecisionDigest = snapshotValue(snapshot, "inputContractUseDecisionDigest");
  const outputContractUseDecisionDigest = snapshotValue(snapshot, "outputContractUseDecisionDigest");
  const modelUseDecisionDigest = snapshotValue(snapshot, "modelUseDecisionDigest");
  const builderDeadlineDigest = snapshotValue(snapshot, "builderDeadlineDigest");
  const invocationFingerprint = snapshotValue(snapshot, "invocationFingerprint");
  if (
    schemaVersion !== 1 ||
    builderDescriptor === undefined ||
    !isDigest(attachmentReceiptDigest) ||
    !isDigest(attachmentLeaseDigest) ||
    !isDigest(functionUseDecisionDigest) ||
    !isDigest(inputContractUseDecisionDigest) ||
    !isDigest(outputContractUseDecisionDigest) ||
    !isDigest(modelUseDecisionDigest) ||
    !isDigest(builderDeadlineDigest) ||
    !isDigest(invocationFingerprint)
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    builderDescriptor,
    attachmentReceiptDigest,
    attachmentLeaseDigest,
    functionUseDecisionDigest,
    inputContractUseDecisionDigest,
    outputContractUseDecisionDigest,
    modelUseDecisionDigest,
    builderDeadlineDigest,
    invocationFingerprint,
  });
}

function copyPromptPersistPayload(
  input: unknown,
): ProductFunctionPromptPersistPayloadV1 | undefined {
  const snapshot = readClosedDataObject(input, [
    "expectedStage",
    "resourceRef",
    "contentDigest",
    "messageIntentFingerprint",
    "promptFactDigest",
  ]);
  if (!snapshot) return undefined;
  const expectedStage = snapshotValue(snapshot, "expectedStage");
  const resourceRef = copyExactRefForDomain(snapshotValue(snapshot, "resourceRef"), "result-resource");
  const contentDigest = snapshotValue(snapshot, "contentDigest");
  const messageIntentFingerprint = snapshotValue(snapshot, "messageIntentFingerprint");
  const promptFactDigest = snapshotValue(snapshot, "promptFactDigest");
  if (
    expectedStage !== "builder_invocation_fenced" ||
    resourceRef === undefined ||
    !isDigest(contentDigest) ||
    !isDigest(messageIntentFingerprint) ||
    !isDigest(promptFactDigest)
  ) {
    return undefined;
  }
  return Object.freeze({
    expectedStage,
    resourceRef,
    contentDigest,
    messageIntentFingerprint,
    promptFactDigest,
  });
}

function copyPreparedAttemptPayload(
  input: unknown,
): ProductFunctionPreparedAttemptPayloadV1 | undefined {
  const snapshot = readClosedDataObject(input, [
    "expectedStage",
    "disposition",
    "newOperationCount",
    "newAttemptCount",
  ]);
  if (!snapshot) return undefined;
  const expectedStage = snapshotValue(snapshot, "expectedStage");
  const disposition = snapshotValue(snapshot, "disposition");
  const newOperationCount = snapshotValue(snapshot, "newOperationCount");
  const newAttemptCount = snapshotValue(snapshot, "newAttemptCount");
  if (
    expectedStage !== "prompt_persisted" ||
    disposition !== "existing_attempt" ||
    newOperationCount !== 0 ||
    newAttemptCount !== 0
  ) {
    return undefined;
  }
  return Object.freeze({
    expectedStage: "prompt_persisted" as const,
    disposition: "existing_attempt" as const,
    newOperationCount: 0 as const,
    newAttemptCount: 0 as const,
  });
}

function copyPreparedRequestPayload(
  input: unknown,
): ProductFunctionPreparedRequestPayloadV1 | undefined {
  const snapshot = readClosedDataObject(input, [
    "expectedStage",
    "requestBodyDigest",
    "providerEffect",
  ]);
  if (!snapshot) return undefined;
  const expectedStage = snapshotValue(snapshot, "expectedStage");
  const requestBodyDigest = snapshotValue(snapshot, "requestBodyDigest");
  const providerEffect = snapshotValue(snapshot, "providerEffect");
  if (
    expectedStage !== "prompt_persisted" ||
    !isDigest(requestBodyDigest) ||
    providerEffect !== 0
  ) {
    return undefined;
  }
  return Object.freeze({
    expectedStage: "prompt_persisted" as const,
    requestBodyDigest,
    providerEffect: 0 as const,
  });
}

function copyBuilderFencePayload(
  input: unknown,
): ProductFunctionBuilderFencePayloadV1 | undefined {
  const snapshot = readClosedDataObject(input, ["expectedStage", "fact"]);
  if (!snapshot) return undefined;
  const expectedStage = snapshotValue(snapshot, "expectedStage");
  const fact = copyBuilderFact(snapshotValue(snapshot, "fact"));
  if (expectedStage !== "run_reserved" || fact === undefined) return undefined;
  return Object.freeze({
    expectedStage,
    fact,
  });
}

function copyDispatchRoutePayload(
  input: unknown,
): ProductFunctionDispatchRoutePayloadV1 | undefined {
  const snapshot = readClosedDataObject(input, [
    "expectedStage",
    "routeKey",
    "providerEffect",
  ]);
  if (!snapshot) return undefined;
  const expectedStage = snapshotValue(snapshot, "expectedStage");
  const routeKey = snapshotValue(snapshot, "routeKey");
  const providerEffect = snapshotValue(snapshot, "providerEffect");
  if (
    expectedStage !== "prompt_persisted" ||
    (routeKey !== "openai.chat-completions.v1" && routeKey !== "anthropic.messages.v1") ||
    providerEffect !== 0
  ) {
    return undefined;
  }
  return Object.freeze({
    expectedStage: "prompt_persisted" as const,
    routeKey,
    providerEffect: 0 as const,
  });
}

function copyDispatchAuthPayload(
  input: unknown,
): ProductFunctionDispatchAuthPayloadV1 | undefined {
  const snapshot = readClosedDataObject(input, [
    "expectedStage",
    "method",
    "authScheme",
    "providerEffect",
  ]);
  if (!snapshot) return undefined;
  const expectedStage = snapshotValue(snapshot, "expectedStage");
  const method = snapshotValue(snapshot, "method");
  const authScheme = snapshotValue(snapshot, "authScheme");
  const providerEffect = snapshotValue(snapshot, "providerEffect");
  if (
    expectedStage !== "prompt_persisted" ||
    method !== "POST" ||
    (authScheme !== "bearer" && authScheme !== "x-api-key") ||
    providerEffect !== 0
  ) {
    return undefined;
  }
  return Object.freeze({
    expectedStage: "prompt_persisted" as const,
    method: "POST" as const,
    authScheme,
    providerEffect: 0 as const,
  });
}

function isPersistTimeoutInteger(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0);
}

function copyExecuteIntentPayload(
  input: unknown,
): ProductFunctionExecuteIntentPayloadV1 | undefined {
  const snapshot = readClosedDataObject(input, [
    "expectedStage",
    "phase",
    "operationRef",
    "attemptRef",
    "connectTimeoutMs",
    "idleTimeoutMs",
    "totalTimeoutMs",
  ]);
  if (!snapshot) return undefined;
  const expectedStage = snapshotValue(snapshot, "expectedStage");
  const phase = snapshotValue(snapshot, "phase");
  const operationVerdict = validateOperationRef(snapshotValue(snapshot, "operationRef"));
  const attemptVerdict = validateAttemptRef(snapshotValue(snapshot, "attemptRef"));
  const connectTimeoutMs = snapshotValue(snapshot, "connectTimeoutMs");
  const idleTimeoutMs = snapshotValue(snapshot, "idleTimeoutMs");
  const totalTimeoutMs = snapshotValue(snapshot, "totalTimeoutMs");
  if (
    expectedStage !== "prompt_persisted" ||
    phase !== "execute" ||
    operationVerdict.status !== "valid" ||
    attemptVerdict.status !== "valid" ||
    !isPersistTimeoutInteger(connectTimeoutMs) ||
    !isPersistTimeoutInteger(idleTimeoutMs) ||
    !isPersistTimeoutInteger(totalTimeoutMs) ||
    connectTimeoutMs < 100 ||
    connectTimeoutMs > 120000 ||
    idleTimeoutMs < 100 ||
    idleTimeoutMs > 300000 ||
    totalTimeoutMs < 100 ||
    totalTimeoutMs > 1800000 ||
    connectTimeoutMs > totalTimeoutMs ||
    idleTimeoutMs > totalTimeoutMs
  ) {
    return undefined;
  }
  return Object.freeze({
    expectedStage: "prompt_persisted" as const,
    phase: "execute" as const,
    operationRef: operationVerdict.ref,
    attemptRef: attemptVerdict.ref,
    connectTimeoutMs,
    idleTimeoutMs,
    totalTimeoutMs,
  });
}

function copyDispatchProfilePayload(
  input: unknown,
): ProductFunctionDispatchProfilePayloadV1 | undefined {
  const snapshot = readClosedDataObject(input, [
    "expectedStage",
    "phase",
    "routeKey",
    "method",
    "authScheme",
    "headerName",
    "headerValue",
    "providerEffect",
  ]);
  if (!snapshot) return undefined;
  const expectedStage = snapshotValue(snapshot, "expectedStage");
  const phase = snapshotValue(snapshot, "phase");
  const routeKey = snapshotValue(snapshot, "routeKey");
  const method = snapshotValue(snapshot, "method");
  const authScheme = snapshotValue(snapshot, "authScheme");
  const headerName = snapshotValue(snapshot, "headerName");
  const headerValue = snapshotValue(snapshot, "headerValue");
  const providerEffect = snapshotValue(snapshot, "providerEffect");
  if (
    expectedStage !== "prompt_persisted" ||
    phase !== "prepare" ||
    (routeKey !== "openai.chat-completions.v1" && routeKey !== "anthropic.messages.v1") ||
    method !== "POST" ||
    (authScheme !== "bearer" && authScheme !== "x-api-key") ||
    headerName !== "content-type" ||
    headerValue !== "application/json" ||
    providerEffect !== 0
  ) {
    return undefined;
  }
  return Object.freeze({
    expectedStage: "prompt_persisted" as const,
    phase: "prepare" as const,
    routeKey,
    method: "POST" as const,
    authScheme,
    headerName: "content-type" as const,
    headerValue: "application/json" as const,
    providerEffect: 0 as const,
  });
}

function copyDispatchHeaderPayload(
  input: unknown,
): ProductFunctionDispatchHeaderPayloadV1 | undefined {
  const snapshot = readClosedDataObject(input, [
    "expectedStage",
    "headerName",
    "headerValue",
    "providerEffect",
  ]);
  if (!snapshot) return undefined;
  const expectedStage = snapshotValue(snapshot, "expectedStage");
  const headerName = snapshotValue(snapshot, "headerName");
  const headerValue = snapshotValue(snapshot, "headerValue");
  const providerEffect = snapshotValue(snapshot, "providerEffect");
  if (
    expectedStage !== "prompt_persisted" ||
    headerName !== "content-type" ||
    headerValue !== "application/json" ||
    providerEffect !== 0
  ) {
    return undefined;
  }
  return Object.freeze({
    expectedStage: "prompt_persisted" as const,
    headerName: "content-type" as const,
    headerValue: "application/json" as const,
    providerEffect: 0 as const,
  });
}

function copyDispatchPreparePayload(
  input: unknown,
): ProductFunctionDispatchPreparePayloadV1 | undefined {
  const snapshot = readClosedDataObject(input, [
    "expectedStage",
    "phase",
    "providerEffect",
  ]);
  if (!snapshot) return undefined;
  const expectedStage = snapshotValue(snapshot, "expectedStage");
  const phase = snapshotValue(snapshot, "phase");
  const providerEffect = snapshotValue(snapshot, "providerEffect");
  if (
    expectedStage !== "prompt_persisted" ||
    phase !== "prepare" ||
    providerEffect !== 0
  ) {
    return undefined;
  }
  return Object.freeze({
    expectedStage: "prompt_persisted" as const,
    phase: "prepare" as const,
    providerEffect: 0 as const,
  });
}

function copyCommandFactPayload(
  input: unknown,
): OperationCommandFactPayloadV1 | undefined {
  return copyFinalizeBindingPayload(input) ??
    copyStagePayload(input) ??
    copyBeginTotalPayload(input) ??
    copyRunBeginPayload(input) ??
    copyBuilderFencePayload(input) ??
    copyPromptPersistPayload(input) ??
    copyPreparedAttemptPayload(input) ??
    copyPreparedRequestPayload(input) ??
    copyDispatchPreparePayload(input) ??
    copyDispatchRoutePayload(input) ??
    copyDispatchAuthPayload(input) ??
    copyDispatchHeaderPayload(input) ??
    copyDispatchProfilePayload(input) ??
    copyExecuteIntentPayload(input);
}

function isCommandKind(input: unknown): input is OperationCommandKindV1 {
  return typeof input === "string" && (COMMAND_KINDS as readonly string[]).includes(input);
}

function sameClock(left: OperationAcceptedClockV1, right: OperationAcceptedClockV1): boolean {
  return left.wallTimeMs === right.wallTimeMs &&
    left.monotonicMs === right.monotonicMs &&
    left.clockFingerprint === right.clockFingerprint;
}

function copyClock(input: unknown): OperationAcceptedClockV1 | undefined {
  try {
    const reading = validateClockReading(input);
    return Object.freeze({
      wallTimeMs: reading.wallTimeMs,
      monotonicMs: reading.monotonicMs,
      clockFingerprint: reading.clockFingerprint,
    });
  } catch {
    return undefined;
  }
}

function copyRuntimeIdentity(input: unknown): Readonly<RuntimeIdentity> | undefined {
  const snapshot = readClosedDataObject(
    input,
    ["app", "ownerSubjectId", "runtimeInstanceId", "namespaceDigest"],
  );
  if (!snapshot) {
    return undefined;
  }
  try {
    const app = validateAppIdentity(snapshotValue(snapshot, "app"));
    const ownerSubjectId = snapshotValue(snapshot, "ownerSubjectId");
    const runtimeInstanceId = snapshotValue(snapshot, "runtimeInstanceId");
    const namespaceDigest = snapshotValue(snapshot, "namespaceDigest");
    if (
      !isHostIdentifier(ownerSubjectId) ||
      !isHostIdentifier(runtimeInstanceId) ||
      !isDigest(namespaceDigest) ||
      namespaceDigest !== deriveOwnerNamespaceDigest({ appId: app.appId, ownerSubjectId })
    ) {
      return undefined;
    }
    return Object.freeze({
      app: Object.freeze({ ...app }),
      ownerSubjectId,
      runtimeInstanceId,
      namespaceDigest,
    });
  } catch {
    return undefined;
  }
}

function copyFact(input: unknown): OperationCommandFactV1 | undefined {
  const snapshot = readClosedDataObject(
    input,
    ["schemaVersion", "commandId", "commandFingerprint", "kind", "acceptedClock", "committedOperationRef"],
    ["changedAttemptRef", "eventIntent", "payload"],
  );
  if (!snapshot) {
    return undefined;
  }
  const schemaVersion = snapshotValue(snapshot, "schemaVersion");
  const commandId = snapshotValue(snapshot, "commandId");
  const commandFingerprint = snapshotValue(snapshot, "commandFingerprint");
  const kind = snapshotValue(snapshot, "kind");
  const acceptedClock = copyClock(snapshotValue(snapshot, "acceptedClock"));
  const operationVerdict = validateOperationRef(snapshotValue(snapshot, "committedOperationRef"));
  const hasAttempt = snapshotHas(snapshot, "changedAttemptRef");
  const attemptVerdict = hasAttempt
    ? validateAttemptRef(snapshotValue(snapshot, "changedAttemptRef"))
    : undefined;
  const hasEventIntent = snapshotHas(snapshot, "eventIntent");
  const eventIntentVerdict = hasEventIntent
    ? validateCanonicalEventIntent(snapshotValue(snapshot, "eventIntent"))
    : undefined;
  const hasPayload = snapshotHas(snapshot, "payload");
  const payload = hasPayload
    ? copyCommandFactPayload(snapshotValue(snapshot, "payload"))
    : undefined;
  if (
    schemaVersion !== 1 ||
    !isDigest(commandId) ||
    !isDigest(commandFingerprint) ||
    !isCommandKind(kind) ||
    !acceptedClock ||
    operationVerdict.status !== "valid" ||
    (hasAttempt && attemptVerdict?.status !== "valid") ||
    (hasEventIntent && eventIntentVerdict?.ok !== true) ||
    (hasPayload && payload === undefined)
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1,
    commandId,
    commandFingerprint,
    kind,
    acceptedClock,
    committedOperationRef: operationVerdict.ref,
    ...(attemptVerdict?.status === "valid" ? { changedAttemptRef: attemptVerdict.ref } : {}),
    ...(eventIntentVerdict?.ok === true ? { eventIntent: eventIntentVerdict.value } : {}),
    ...(payload ? { payload } : {}),
  });
}

function sameExactRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function expectedEventPayloadDigest(
  fact: OperationCommandFactV1,
  operation: OperationRecordV1,
): `sha256:${string}` | undefined {
  const attempt = fact.changedAttemptRef
    ? operation.attempts.find((candidate) => candidate.id === fact.changedAttemptRef?.id)
    : undefined;
  if (fact.changedAttemptRef && (!attempt || attempt.revision < fact.changedAttemptRef.revision)) {
    return undefined;
  }
  const payload = fact.kind === "mark-receiving"
    ? Object.freeze({
        attemptState: attempt?.state ?? null,
        resolutionReceiptRef: attempt?.resolutionReceiptRef ?? null,
      })
    : fact.kind === "settle-attempt" || fact.kind === "reconcile-attempt"
      ? Object.freeze({
          resultResourceRefs: attempt?.resultResourceRefs ?? Object.freeze([]),
          terminal: attempt?.terminal ?? null,
          usageReceiptRefs: attempt?.usageReceiptRefs ?? Object.freeze([]),
        })
      : fact.kind === "mark-unknown"
        ? Object.freeze({
            evidenceDigest: attempt?.evidenceDigest ?? null,
            reasonCode: attempt?.reasonCode ?? null,
          })
        : fact.kind === "cancel-operation" || fact.kind === "fail-validation"
          ? Object.freeze({ terminal: operation.terminal ?? null })
          : undefined;
  return payload === undefined
    ? undefined
    : sha256Digest(TEXT_ENCODER.encode(JSON.stringify(payload)));
}

function hasValidEventRelation(
  fact: OperationCommandFactV1,
  operation: OperationRecordV1,
): boolean {
  const expectedKind = EVENT_KIND_BY_COMMAND[fact.kind as keyof typeof EVENT_KIND_BY_COMMAND];
  const intent = fact.eventIntent;
  if (!expectedKind) {
    return intent === undefined;
  }
  const payload = intent && readClosedDataObject(
    intent.safePayload,
    ["commandKind", "commandPayloadDigest", "operationKind", "operationRevision", "operationState"],
    ["attemptRevision"],
  );
  const expectedPayloadDigest = expectedEventPayloadDigest(fact, operation);
  const isLastFact = fact.committedOperationRef.revision === operation.ref.revision;
  if (!intent || intent.source.kind !== "operation-command-fact" || !payload ||
    intent.kind !== expectedKind || intent.payloadSchemaVersion !== 1 ||
    intent.eventId !== `evt_${fact.commandId.slice("sha256:".length)}` ||
    intent.streamRef.id !== operation.sessionRef.id || intent.streamRef.revision !== 1 ||
    intent.occurredAtMs !== fact.acceptedClock.wallTimeMs ||
    !intent.operationRef || !sameExactRef(intent.operationRef, fact.committedOperationRef) ||
    !sameExactRef(intent.source.ref, fact.committedOperationRef) ||
    intent.source.commandId !== fact.commandId ||
    intent.source.commandFingerprint !== fact.commandFingerprint ||
    snapshotValue(payload, "commandKind") !== fact.kind ||
    !expectedPayloadDigest || snapshotValue(payload, "commandPayloadDigest") !== expectedPayloadDigest ||
    snapshotValue(payload, "operationKind") !== operation.kind ||
    snapshotValue(payload, "operationRevision") !== fact.committedOperationRef.revision ||
    typeof snapshotValue(payload, "operationState") !== "string" ||
    !(EVENT_OPERATION_STATES as readonly string[]).includes(snapshotValue(payload, "operationState") as string) ||
    (isLastFact && snapshotValue(payload, "operationState") !== operation.state)) {
    return false;
  }
  if (fact.changedAttemptRef) {
    return intent.attemptRef !== undefined &&
      sameExactRef(intent.attemptRef, fact.changedAttemptRef) &&
      snapshotHas(payload, "attemptRevision") &&
      snapshotValue(payload, "attemptRevision") === fact.changedAttemptRef.revision;
  }
  return intent.attemptRef === undefined && !snapshotHas(payload, "attemptRevision");
}

function copyFactArray(input: unknown, operation: OperationRecordV1): readonly OperationCommandFactV1[] | undefined {
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype || input.length > MAX_FACTS) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    const expectedKeys = Array.from({ length: input.length }, (_, index) => String(index));
    expectedKeys.push("length");
    if (ownKeys.length !== expectedKeys.length || ownKeys.some((key) => !expectedKeys.includes(String(key)))) {
      return undefined;
    }
    const output: OperationCommandFactV1[] = [];
    const ids = new Set<string>();
    let previousClock: OperationAcceptedClockV1 | undefined;
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      const fact = descriptor && "value" in descriptor && descriptor.enumerable
        ? copyFact(descriptor.value)
        : undefined;
      if (
        !fact ||
        ids.has(fact.commandId) ||
        fact.committedOperationRef.id !== operation.ref.id ||
        fact.committedOperationRef.revision !== index + 1 ||
        !hasValidEventRelation(fact, operation) ||
        (previousClock !== undefined && (
          fact.acceptedClock.clockFingerprint !== previousClock.clockFingerprint ||
          fact.acceptedClock.wallTimeMs < previousClock.wallTimeMs ||
          fact.acceptedClock.monotonicMs < previousClock.monotonicMs
        ))
      ) {
        return undefined;
      }
      if (fact.changedAttemptRef) {
        const currentAttempt = operation.attempts.find((candidate) => candidate.id === fact.changedAttemptRef?.id);
        if (!currentAttempt || currentAttempt.revision < fact.changedAttemptRef.revision) {
          return undefined;
        }
      }
      ids.add(fact.commandId);
      previousClock = fact.acceptedClock;
      output.push(fact);
    }
    return Object.freeze(output);
  } catch {
    return undefined;
  }
}

function copyStoredRecord(input: unknown): OperationStoredRecordV1 | undefined {
  const snapshot = readClosedDataObject(
    input,
    ["schemaVersion", "operation", "lastAcceptedClock", "commandFacts"],
  );
  if (!snapshot || snapshotValue(snapshot, "schemaVersion") !== 1) {
    return undefined;
  }
  const operation = copyOperationRecordForDomain(snapshotValue(snapshot, "operation"));
  const lastAcceptedClock = copyClock(snapshotValue(snapshot, "lastAcceptedClock"));
  if (!operation || !lastAcceptedClock) {
    return undefined;
  }
  const commandFacts = copyFactArray(snapshotValue(snapshot, "commandFacts"), operation);
  const lastFact = commandFacts?.[commandFacts.length - 1];
  if (
    !commandFacts ||
    commandFacts.length === 0 ||
    operation.ref.revision !== commandFacts.length ||
    !lastFact ||
    !sameClock(lastAcceptedClock, lastFact.acceptedClock)
  ) {
    return undefined;
  }
  return Object.freeze({ schemaVersion: 1, operation, lastAcceptedClock, commandFacts });
}

function canonicalBytes(input: OperationStoredRecordV1): Uint8Array {
  const copied = copyStoredRecord(input);
  if (!copied) {
    return storageCorrupt();
  }
  const json = JSON.stringify(copied);
  return TEXT_ENCODER.encode(json);
}

export const OPERATION_STORED_RECORD_CODEC_V1: CanonicalStoreCodec<OperationStoredRecordV1> = Object.freeze({
  codecId: CODEC_ID,
  codecVersion: CODEC_VERSION,
  encode(value: Readonly<OperationStoredRecordV1>): Uint8Array {
    return canonicalBytes(value);
  },
  decode(bytes: Uint8Array): Readonly<OperationStoredRecordV1> {
    try {
      if (!(bytes instanceof Uint8Array) || bytes.byteLength > MAX_ENCODED_BYTES) {
        return storageCorrupt();
      }
      const text = TEXT_DECODER.decode(bytes);
      const parsed: unknown = JSON.parse(text);
      const copied = copyStoredRecord(parsed);
      if (!copied || TEXT_DECODER.decode(canonicalBytes(copied)) !== text) {
        return storageCorrupt();
      }
      return copied;
    } catch {
      return storageCorrupt();
    }
  },
});

export function encodeOperationStoredRecordV1(input: OperationStoredRecordV1): Uint8Array {
  return OPERATION_STORED_RECORD_CODEC_V1.encode(input);
}

function copyEnvelope(
  input: StoredEnvelope<OperationStoredRecordV1>,
  namespaceDigest: `sha256:${string}`,
): OperationStoredEnvelope {
  const snapshot = readClosedDataObject(
    input,
    ["ref", "ownerDigest", "codecVersion", "value", "valueDigest"],
  );
  if (!snapshot) {
    return storageCorrupt();
  }
  const refSnapshot = readClosedDataObject(snapshotValue(snapshot, "ref"), ["kind", "id", "revision"]);
  const ownerDigest = snapshotValue(snapshot, "ownerDigest");
  const codecVersion = snapshotValue(snapshot, "codecVersion");
  const valueDigest = snapshotValue(snapshot, "valueDigest");
  const record = copyStoredRecord(snapshotValue(snapshot, "value"));
  if (
    !refSnapshot ||
    snapshotValue(refSnapshot, "kind") !== OPERATION_AGGREGATE_KIND_V1 ||
    !isDomainId(snapshotValue(refSnapshot, "id")) ||
    typeof snapshotValue(refSnapshot, "revision") !== "number" ||
    ownerDigest !== namespaceDigest ||
    codecVersion !== CODEC_VERSION ||
    !isDigest(valueDigest) ||
    !record
  ) {
    return storageCorrupt();
  }
  const id = snapshotValue(refSnapshot, "id") as string;
  const revision = snapshotValue(refSnapshot, "revision") as number;
  const bytes = canonicalBytes(record);
  if (
    !Number.isInteger(revision) ||
    Object.is(revision, -0) ||
    revision < 1 ||
    revision > record.operation.ref.revision ||
    id !== record.operation.ref.id ||
    sha256Digest(bytes) !== valueDigest
  ) {
    return storageCorrupt();
  }
  return Object.freeze({
    ref: Object.freeze({ kind: OPERATION_AGGREGATE_KIND_V1, id, revision }),
    ownerDigest,
    valueDigest,
    record,
  });
}

function validateListInput(input: unknown): OperationRepositoryListInput | undefined {
  const snapshot = readClosedDataObject(input, ["queryFingerprint", "limit"], ["cursor"]);
  if (!snapshot) {
    return undefined;
  }
  const queryFingerprint = snapshotValue(snapshot, "queryFingerprint");
  const limit = snapshotValue(snapshot, "limit");
  const hasCursor = snapshotHas(snapshot, "cursor");
  const cursor = snapshotValue(snapshot, "cursor");
  if (
    !isDigest(queryFingerprint) ||
    typeof limit !== "number" ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 200 ||
    (hasCursor && (typeof cursor !== "string" || !SAFE_CURSOR_PATTERN.test(cursor)))
  ) {
    return undefined;
  }
  return Object.freeze({ queryFingerprint, limit, ...(hasCursor ? { cursor: cursor as string } : {}) });
}

function validateReceipt(
  receipt: StoreCommitReceipt,
  expected: Readonly<{
    id: string;
    previousRevision: number;
    revision: number;
    inputFingerprint: `sha256:${string}`;
    valueDigest: `sha256:${string}`;
    leaseFence: bigint;
  }>,
): void {
  const snapshot = readClosedDataObject(
    receipt,
    ["ref", "previousRevision", "revision", "inputFingerprint", "valueDigest", "leaseFence"],
  );
  const ref = snapshot && readClosedDataObject(snapshotValue(snapshot, "ref"), ["kind", "id", "revision"]);
  if (
    !snapshot ||
    !ref ||
    snapshotValue(ref, "kind") !== OPERATION_AGGREGATE_KIND_V1 ||
    snapshotValue(ref, "id") !== expected.id ||
    snapshotValue(ref, "revision") !== expected.revision ||
    snapshotValue(snapshot, "previousRevision") !== expected.previousRevision ||
    snapshotValue(snapshot, "revision") !== expected.revision ||
    snapshotValue(snapshot, "inputFingerprint") !== expected.inputFingerprint ||
    snapshotValue(snapshot, "valueDigest") !== expected.valueDigest ||
    snapshotValue(snapshot, "leaseFence") !== expected.leaseFence
  ) {
    return storageCorrupt();
  }
}

function sameRetainedFacts(
  previous: readonly OperationCommandFactV1[],
  next: readonly OperationCommandFactV1[],
): boolean {
  if (previous.length === 0) {
    return next.length === 1 || next.length === 2;
  }
  if (next.length !== previous.length + 1) {
    return false;
  }
  return JSON.stringify(next.slice(0, -1)) === JSON.stringify(previous);
}

export function createOperationRepository(input: Readonly<{
  runtimeIdentity: RuntimeIdentity;
  atomicStore: AtomicStorePort;
  leaseStore: LeaseStorePort;
}>): OperationRepository {
  const factory = readClosedDataObject(input, ["runtimeIdentity", "atomicStore", "leaseStore"]);
  const runtimeIdentity = copyRuntimeIdentity(factory && snapshotValue(factory, "runtimeIdentity"));
  const atomicStore = factory && snapshotValue(factory, "atomicStore");
  const leaseStore = factory && snapshotValue(factory, "leaseStore");
  const atomicGet = ownData(atomicStore, "get");
  const atomicList = ownData(atomicStore, "list");
  const atomicCommit = ownData(atomicStore, "commit");
  const leaseAcquire = ownData(leaseStore, "acquire");
  const leaseRelease = ownData(leaseStore, "release");
  if (
    !runtimeIdentity ||
    typeof atomicStore !== "object" || atomicStore === null ||
    typeof leaseStore !== "object" || leaseStore === null ||
    typeof atomicGet !== "function" ||
    typeof atomicList !== "function" ||
    typeof atomicCommit !== "function" ||
    typeof leaseAcquire !== "function" ||
    typeof leaseRelease !== "function"
  ) {
    return invalidFactory();
  }
  const capturedRuntimeIdentity = runtimeIdentity;
  const capturedAtomicStore = atomicStore;
  const capturedLeaseStore = leaseStore;
  const capturedAtomicGet = atomicGet as AtomicStorePort["get"];
  const capturedAtomicList = atomicList as AtomicStorePort["list"];
  const capturedAtomicCommit = atomicCommit as AtomicStorePort["commit"];
  const capturedLeaseAcquire = leaseAcquire as LeaseStorePort["acquire"];
  const capturedLeaseRelease = leaseRelease as LeaseStorePort["release"];
  const owner: OwnerScope = Object.freeze({
    appId: capturedRuntimeIdentity.app.appId,
    ownerSubjectId: capturedRuntimeIdentity.ownerSubjectId,
  });

  async function get(operationId: string): Promise<OperationStoredEnvelope | null> {
    if (!isDomainId(operationId)) {
      throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
    }
    try {
      const envelope = await capturedAtomicGet.call(capturedAtomicStore, {
        owner,
        kind: OPERATION_AGGREGATE_KIND_V1,
        id: operationId,
        codec: OPERATION_STORED_RECORD_CODEC_V1,
      }) as StoredEnvelope<OperationStoredRecordV1> | null;
      return envelope === null ? null : copyEnvelope(envelope, capturedRuntimeIdentity.namespaceDigest);
    } catch (error) {
      throw normalizeFailure(error);
    }
  }

  async function list(inputValue: OperationRepositoryListInput): Promise<OperationRepositoryPage> {
    const prepared = validateListInput(inputValue);
    if (!prepared) {
      throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
    }
    try {
      const page = await capturedAtomicList.call(capturedAtomicStore, {
        owner,
        kind: OPERATION_AGGREGATE_KIND_V1,
        queryFingerprint: prepared.queryFingerprint,
        limit: prepared.limit,
        ...(prepared.cursor ? { cursor: prepared.cursor } : {}),
        codec: OPERATION_STORED_RECORD_CODEC_V1,
      }) as Readonly<{
        items: readonly StoredEnvelope<OperationStoredRecordV1>[];
        nextCursor?: string;
        snapshotDigest: string;
      }>;
      const snapshot = readClosedDataObject(page, ["items", "snapshotDigest"], ["nextCursor"]);
      if (!snapshot) {
        return storageCorrupt();
      }
      const itemsValue = snapshotValue(snapshot, "items");
      const snapshotDigest = snapshotValue(snapshot, "snapshotDigest");
      const hasCursor = snapshotHas(snapshot, "nextCursor");
      const nextCursor = snapshotValue(snapshot, "nextCursor");
      if (
        !Array.isArray(itemsValue) ||
        !isDigest(snapshotDigest) ||
        (hasCursor && (typeof nextCursor !== "string" || !SAFE_CURSOR_PATTERN.test(nextCursor)))
      ) {
        return storageCorrupt();
      }
      const items = Object.freeze(itemsValue.map((item) =>
        copyEnvelope(item as StoredEnvelope<OperationStoredRecordV1>, capturedRuntimeIdentity.namespaceDigest)
      ));
      return Object.freeze({
        items,
        ...(hasCursor ? { nextCursor: nextCursor as string } : {}),
        snapshotDigest,
      });
    } catch (error) {
      throw normalizeFailure(error);
    }
  }

  async function openMutation(operationId: string): Promise<OperationMutationGuard> {
    if (!isDomainId(operationId)) {
      throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
    }
    const leaseKey = `operation:${sha256Hex(TEXT_ENCODER.encode(
      `prologue-operation-lease-v1\0${capturedRuntimeIdentity.namespaceDigest}\0${operationId}`,
    ))}`;
    let lease: Readonly<{ key: string; holder: string; fence: bigint }>;
    try {
      const rawLease = await capturedLeaseAcquire.call(capturedLeaseStore, {
        owner,
        key: leaseKey,
        holder: capturedRuntimeIdentity.runtimeInstanceId,
        ttlMs: LEASE_TTL_MS,
      });
      const snapshot = readClosedDataObject(
        rawLease,
        ["key", "holder", "fence", "expiresAtMs", "expiresAtMonotonicMs", "clockFingerprint"],
      );
      if (!snapshot) {
        return storageCorrupt();
      }
      const fence = snapshotValue(snapshot, "fence");
      if (
        snapshotValue(snapshot, "key") !== leaseKey ||
        snapshotValue(snapshot, "holder") !== capturedRuntimeIdentity.runtimeInstanceId ||
        typeof fence !== "bigint" ||
        fence < 1n
      ) {
        return storageCorrupt();
      }
      lease = Object.freeze({ key: leaseKey, holder: capturedRuntimeIdentity.runtimeInstanceId, fence });
    } catch (error) {
      throw normalizeFailure(error);
    }

    let current: OperationStoredEnvelope | null;
    try {
      current = await get(operationId);
    } catch (error) {
      try {
        await capturedLeaseRelease.call(capturedLeaseStore, {
          owner,
          key: lease.key,
          holder: lease.holder,
          fence: lease.fence,
        });
      } catch {
        // The read failure is authoritative; cleanup cannot make it a success.
      }
      throw normalizeFailure(error);
    }
    let committed = false;
    let closed = false;

    async function commit(nextValue: OperationStoredRecordV1): Promise<OperationStoredEnvelope> {
      if (closed || committed) {
        throw createRuntimeHostError("STORAGE_CORRUPT");
      }
      const next = copyStoredRecord(nextValue);
      const previousRevision = current?.ref.revision ?? 0;
      const previousFacts = current?.record.commandFacts ?? Object.freeze([]);
      const previousDomainRevision = current?.record.operation.ref.revision ?? 0;
      const addedFacts = next ? next.commandFacts.length - previousFacts.length : 0;
      if (
        !next ||
        next.operation.ref.id !== operationId ||
        addedFacts < 1 ||
        addedFacts > (previousFacts.length === 0 ? 2 : 1) ||
        next.operation.ref.revision !== previousDomainRevision + addedFacts ||
        next.operation.ref.revision !== next.commandFacts.length ||
        !sameRetainedFacts(previousFacts, next.commandFacts)
      ) {
        throw createRuntimeHostError("STORAGE_CORRUPT");
      }
      const bytes = canonicalBytes(next);
      if (bytes.byteLength > MAX_ENCODED_BYTES) {
        throw new OperationRepositoryLimitError();
      }
      const core = Object.freeze({
        owner,
        kind: OPERATION_AGGREGATE_KIND_V1,
        id: operationId,
        expectedRevision: previousRevision,
        value: next,
        codec: OPERATION_STORED_RECORD_CODEC_V1,
        leaseKey: lease.key,
        leaseFence: lease.fence,
      });
      const inputFingerprint = computeAtomicCommitFingerprint(core);
      const lastFact = next.commandFacts[next.commandFacts.length - 1];
      if (!lastFact) {
        throw createRuntimeHostError("STORAGE_CORRUPT");
      }
      const valueDigest = sha256Digest(bytes);
      try {
        const receipt = await capturedAtomicCommit.call(capturedAtomicStore, {
          ...core,
          idempotencyKey: `operation-store:${lastFact.commandId.slice(7)}`,
          inputFingerprint,
        }) as StoreCommitReceipt;
        validateReceipt(receipt, {
          id: operationId,
          previousRevision,
          revision: previousRevision + 1,
          inputFingerprint,
          valueDigest,
          leaseFence: lease.fence,
        });
      } catch (error) {
        throw normalizeFailure(error);
      }
      committed = true;
      return Object.freeze({
        ref: Object.freeze({ kind: OPERATION_AGGREGATE_KIND_V1, id: operationId, revision: previousRevision + 1 }),
        ownerDigest: capturedRuntimeIdentity.namespaceDigest,
        valueDigest,
        record: next,
      });
    }

    async function close(): Promise<void> {
      if (closed) {
        return;
      }
      closed = true;
      try {
        await capturedLeaseRelease.call(capturedLeaseStore, {
          owner,
          key: lease.key,
          holder: lease.holder,
          fence: lease.fence,
        });
      } catch (error) {
        throw normalizeFailure(error);
      }
    }

    return Object.freeze({ current, commit, close });
  }

  return Object.freeze({ get, list, openMutation });
}
