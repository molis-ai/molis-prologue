import {
  deriveOwnerNamespaceDigest,
  validateAppIdentity,
  type ExactRef,
  type RuntimeIdentity,
} from "../../../kernel/identity.js";
import { assertClockContinuity, validateClockReading } from "../../../kernel/clock.js";
import { canonicalSafeIntegerDecimalBytes } from "../../../kernel/canonical-integer.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import {
  compileUsageSettleBindingV1,
  copyExactRefArrayForDomain,
  copyExactRefForDomain,
  copyFingerprintArrayForDomain,
  copyOperationRecordForDomain,
  createOperation,
  isDomainFingerprint,
  isDomainId,
  isSafeDomainText,
  projectOperationSnapshot,
  readClosedDataObject,
  retryOperationAsNew,
  snapshotHas,
  snapshotValue,
  transitionOperation,
  validateAttemptRef,
  type OperationAttemptCommandV1,
  type OperationDomainResult,
  type OperationKind,
  type OperationSnapshot,
  type OperationState,
} from "../domain/operation-aggregate.js";
import { validateOperationRef } from "../domain/operation-ref.js";
import {
  classifyProductFunctionPreparationDeadlineV1,
  compileProductFunctionPreparationBeginIntentV1,
  proposeProductFunctionPreparationBeginV1,
  proposeProductFunctionPreparationFinalizeV1,
  proposeProductFunctionPreparationStageV1,
  type ProductFunctionPreparationStageFactV1,
  type ProductFunctionPreparationStageV1,
} from "../domain/operation-preparation.js";
import {
  validateCanonicalEventIntent,
  type CanonicalEventId,
  type CanonicalEventIntentV1,
} from "../domain/event.js";
import { computeResultResourceBatchGuardDigest } from "../domain/result-resource.js";
import type {
  OperationDispatchResourceUseV1,
  ResultResourceUseBinding,
  ResourceUsePurposeV1,
} from "../ports/result-resource-use.js";
import type { OperationEffectsPort } from "../ports/operation-effects.js";
import type { OperationDispatchUseFencePort } from "../ports/operation-resource-use.js";
import type {
  OperationAcceptedClockV1,
  OperationCommandFactV1,
  OperationCommandKindV1,
  OperationMutationGuard,
  OperationRepository,
  OperationStoredEnvelope,
  OperationStoredRecordV1,
  ProductFunctionBuilderInvocationFactV1,
  ProductFunctionPromptPersistPayloadV1,
} from "../ports/operation-repository.js";

export type ProductFunctionPreparationCancelledSignalReceipt = Readonly<{
  readonly signal: AbortSignal;
}>;

export type ProductFunctionPreparationLiveSignalReceipt = Readonly<{
  readonly signal: AbortSignal;
}>;

function invalidCancelledSignal(): never {
  throw Object.freeze({
    code: "OPERATION_INVALID" as const,
    retry: "never" as const,
    recovery: "fix_input" as const,
  });
}

export function projectProductFunctionPreparationCancelledSignal(
  raw: unknown,
): ProductFunctionPreparationCancelledSignalReceipt {
  const value = readClosedDataObject(raw, [
    "outcome",
    "facts",
    "operationRef",
    "attemptRef",
    "errorCode",
  ]);
  if (!value) invalidCancelledSignal();
  if (snapshotValue(value, "outcome") !== "cancelled") invalidCancelledSignal();
  if (snapshotValue(value, "errorCode") !== "FUNCTION_CANCELLED") invalidCancelledSignal();
  const facts = snapshotValue(value, "facts");
  if (!Array.isArray(facts) || facts.length !== 0) invalidCancelledSignal();
  const operation = validateOperationRef(snapshotValue(value, "operationRef"));
  const attempt = validateAttemptRef(snapshotValue(value, "attemptRef"));
  if (operation.status !== "valid" || attempt.status !== "valid") invalidCancelledSignal();
  const controller = new AbortController();
  controller.abort();
  return Object.freeze({ signal: controller.signal });
}

interface PreparationLiveSignalRegistry {
  read(operationId: string): ProductFunctionPreparationLiveSignalReceipt;
  abort(operationId: string): void;
}

function createPreparationLiveSignalRegistry(): PreparationLiveSignalRegistry {
  const controllers = new Map<string, AbortController>();
  const read = (operationId: string): ProductFunctionPreparationLiveSignalReceipt => {
    let controller = controllers.get(operationId);
    if (controller === undefined || controller.signal.aborted) {
      controller = new AbortController();
      controllers.set(operationId, controller);
    }
    return Object.freeze({ signal: controller.signal });
  };
  const abort = (operationId: string): void => {
    const controller = controllers.get(operationId);
    if (controller === undefined || controller.signal.aborted) return;
    controller.abort();
  };
  return Object.freeze({ read, abort });
}

interface ProductFunctionRunLeaseRegistry {
  hold(operationId: string, runCommandFingerprint: string): boolean;
  isHeld(operationId: string): boolean;
  release(operationId: string): boolean;
}

function createProductFunctionRunLeaseRegistry(): ProductFunctionRunLeaseRegistry {
  const held = new Map<string, string>();
  const hold = (operationId: string, runCommandFingerprint: string): boolean => {
    if (held.has(operationId)) return false;
    held.set(operationId, runCommandFingerprint);
    return true;
  };
  const isHeld = (operationId: string): boolean => held.has(operationId);
  const release = (operationId: string): boolean => held.delete(operationId);
  return Object.freeze({ hold, isHeld, release });
}
export interface PrepareOperationInput {
  readonly kind: OperationKind;
  readonly sessionRef: ExactRef<"session">;
  readonly operationId: string;
  readonly inputFingerprint: `sha256:${string}`;
  readonly idempotencyKey: string;
}

export interface PrepareAttemptInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptId: string;
  readonly safeRetryFingerprint?: `sha256:${string}`;
  readonly idempotencyKey: string;
}

export interface BeginProductFunctionPreparationInput {
  readonly sessionRef: ExactRef<"session">;
  readonly operationId: string;
  readonly attemptId: string;
  readonly commandFingerprint: `sha256:${string}`;
  readonly inputValueFingerprint: `sha256:${string}`;
  readonly operationTotalMs: number;
  readonly idempotencyKey: string;
}

export interface CheckProductFunctionPreparationDeadlineInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly operationTotalMs: number;
}

export interface ProductFunctionPreparationDeadlineCheckReceipt {
  readonly outcome: "active" | "expired";
}

export interface ProductFunctionPreparationDeadlineClockReceipt {
  readonly startedAtMonotonicMs: number;
  readonly expiresAtMonotonicMs: number;
  readonly clockFingerprint: string;
}

export interface InspectProductFunctionPreparationInput {
  readonly operationRef: ExactRef<"operation">;
}

export interface ProductFunctionPreparationBindingDigestV1 {
  readonly bindingDigest: `sha256:${string}`;
  readonly preparedFingerprint: `sha256:${string}`;
  readonly object?: Readonly<Record<string, unknown>>;
}

export type ProductFunctionPreparedAttemptInspectV1 = Readonly<{
  readonly disposition: "existing_attempt";
  readonly newOperationCount: 0;
  readonly newAttemptCount: 0;
}>;

export type ProductFunctionPreparedRequestInspectV1 = Readonly<{
  readonly requestBodyDigest: `sha256:${string}`;
  readonly providerEffect: 0;
}>;

export type ProductFunctionDispatchPrepareInspectV1 = Readonly<{
  readonly phase: "prepare";
  readonly providerEffect: 0;
}>;

export type ProductFunctionDispatchRouteInspectV1 = Readonly<{
  readonly routeKey: "openai.chat-completions.v1" | "anthropic.messages.v1";
  readonly providerEffect: 0;
}>;

export type ProductFunctionDispatchAuthInspectV1 = Readonly<{
  readonly method: "POST";
  readonly authScheme: "bearer" | "x-api-key";
  readonly providerEffect: 0;
}>;

export type ProductFunctionDispatchHeaderInspectV1 = Readonly<{
  readonly headerName: "content-type";
  readonly headerValue: "application/json";
  readonly providerEffect: 0;
}>;

export type ProductFunctionDispatchProfileInspectV1 = Readonly<{
  readonly phase: "prepare";
  readonly routeKey: "openai.chat-completions.v1" | "anthropic.messages.v1";
  readonly method: "POST";
  readonly authScheme: "bearer" | "x-api-key";
  readonly headerName: "content-type";
  readonly headerValue: "application/json";
  readonly providerEffect: 0;
}>;

export type ProductFunctionRunInspectProjectionV1 = Readonly<{
  readonly stage: "run_reserved" | "builder_invocation_fenced" | "prompt_persisted";
  readonly runCommandFingerprint: `sha256:${string}`;
  readonly invocationFingerprint?: `sha256:${string}`;
  readonly prompt?: ProductFunctionPromptPersistPayloadV1;
  readonly attempt?: ProductFunctionPreparedAttemptInspectV1;
  readonly request?: ProductFunctionPreparedRequestInspectV1;
  readonly prepare?: ProductFunctionDispatchPrepareInspectV1;
  readonly route?: ProductFunctionDispatchRouteInspectV1;
  readonly auth?: ProductFunctionDispatchAuthInspectV1;
  readonly header?: ProductFunctionDispatchHeaderInspectV1;
  readonly profile?: ProductFunctionDispatchProfileInspectV1;
}>;

export type ProductFunctionPreparationInspectReceipt =
  | Readonly<{
      readonly outcome: "resume";
      readonly stage: ProductFunctionPreparationStageV1;
      readonly facts: readonly ProductFunctionPreparationStageFactV1[];
      readonly operationRef: ExactRef<"operation">;
      readonly attemptRef: ExactRef<"attempt">;
      readonly binding?: ProductFunctionPreparationBindingDigestV1;
      readonly run?: ProductFunctionRunInspectProjectionV1;
    }>
  | Readonly<{
      readonly outcome: "failed";
      readonly facts: readonly [];
      readonly operationRef: ExactRef<"operation">;
      readonly attemptRef: ExactRef<"attempt">;
      readonly errorCode: (typeof PREPARATION_FAIL_CODES)[number];
    }>
  | Readonly<{
      readonly outcome: "cancelled";
      readonly facts: readonly [];
      readonly operationRef: ExactRef<"operation">;
      readonly attemptRef: ExactRef<"attempt">;
      readonly errorCode: "FUNCTION_CANCELLED";
    }>;

export interface RecordProductFunctionPreparationStageInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly currentStage: Exclude<ProductFunctionPreparationStageV1, "ready" | "model_resolved">;
  readonly nextStage: Exclude<ProductFunctionPreparationStageV1, "ready" | "operation_prepared">;
  readonly fact: ProductFunctionPreparationStageFactV1;
  readonly stageIdempotencyKey: string;
}

export interface FinalizeProductFunctionPreparationInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly expectedStage: "model_resolved";
  readonly stageIdempotencyKey: string;
}

export interface FinalizeProductFunctionPreparationBindingInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly expectedStage: "model_resolved";
  readonly bindingDigest: `sha256:${string}`;
  readonly preparedFingerprint: `sha256:${string}`;
  readonly stageIdempotencyKey: string;
}

export interface FinalizeProductFunctionPreparationBindingObjectInput
  extends FinalizeProductFunctionPreparationBindingInput {
  readonly bindingObject: Readonly<Record<string, unknown>>;
}

export interface BeginProductFunctionRunInput {
  readonly schemaVersion: 1;
  readonly operationRef: ExactRef<"operation">;
  readonly commandFingerprint: `sha256:${string}`;
  readonly idempotencyKey: string;
}

export interface ReleaseProductFunctionRunLeaseInput {
  readonly operationRef: ExactRef<"operation">;
}

export interface FenceProductFunctionBuilderInvocationInput {
  readonly operationRef: ExactRef<"operation">;
  readonly expectedStage: "run_reserved";
  readonly fact: ProductFunctionBuilderInvocationFactV1;
  readonly stageIdempotencyKey: string;
}

export interface RecordProductFunctionPromptInput {
  readonly operationRef: ExactRef<"operation">;
  readonly expectedStage: "builder_invocation_fenced";
  readonly resourceRef: ExactRef<"result-resource">;
  readonly contentDigest: `sha256:${string}`;
  readonly messageIntentFingerprint: `sha256:${string}`;
  readonly promptFactDigest: `sha256:${string}`;
  readonly stageIdempotencyKey: string;
}

export interface RecordProductFunctionPreparedAttemptInput {
  readonly operationRef: ExactRef<"operation">;
  readonly expectedStage: "prompt_persisted";
  readonly disposition: "existing_attempt";
  readonly newOperationCount: 0;
  readonly newAttemptCount: 0;
  readonly stageIdempotencyKey: string;
}

export interface RecordProductFunctionPreparedRequestInput {
  readonly operationRef: ExactRef<"operation">;
  readonly expectedStage: "prompt_persisted";
  readonly requestBodyDigest: `sha256:${string}`;
  readonly providerEffect: 0;
  readonly stageIdempotencyKey: string;
}

export interface RecordProductFunctionDispatchPrepareInput {
  readonly operationRef: ExactRef<"operation">;
  readonly expectedStage: "prompt_persisted";
  readonly phase: "prepare";
  readonly providerEffect: 0;
  readonly stageIdempotencyKey: string;
}

export interface RecordProductFunctionDispatchRouteInput {
  readonly operationRef: ExactRef<"operation">;
  readonly expectedStage: "prompt_persisted";
  readonly routeKey: "openai.chat-completions.v1" | "anthropic.messages.v1";
  readonly providerEffect: 0;
  readonly stageIdempotencyKey: string;
}

export interface RecordProductFunctionDispatchAuthInput {
  readonly operationRef: ExactRef<"operation">;
  readonly expectedStage: "prompt_persisted";
  readonly method: "POST";
  readonly authScheme: "bearer" | "x-api-key";
  readonly providerEffect: 0;
  readonly stageIdempotencyKey: string;
}

export interface RecordProductFunctionDispatchHeaderInput {
  readonly operationRef: ExactRef<"operation">;
  readonly expectedStage: "prompt_persisted";
  readonly headerName: "content-type";
  readonly headerValue: "application/json";
  readonly providerEffect: 0;
  readonly stageIdempotencyKey: string;
}

export interface RecordProductFunctionDispatchProfileInput {
  readonly operationRef: ExactRef<"operation">;
  readonly expectedStage: "prompt_persisted";
  readonly routeKey: "openai.chat-completions.v1" | "anthropic.messages.v1";
  readonly authScheme: "bearer" | "x-api-key";
  readonly providerEffect: 0;
  readonly stageIdempotencyKey: string;
}

export interface RecordProductFunctionExecuteIntentInput {
  readonly operationRef: ExactRef<"operation">;
  readonly expectedStage: "prompt_persisted";
  readonly attemptRef: ExactRef<"attempt">;
  readonly connectTimeoutMs: number;
  readonly idleTimeoutMs: number;
  readonly totalTimeoutMs: number;
  readonly stageIdempotencyKey: string;
}

export interface MarkDispatchedInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly dispatchFingerprint: `sha256:${string}`;
  readonly resolutionReceiptRef?: string;
  readonly idempotencyKey: string;
  readonly resourceUse?: OperationDispatchResourceUseV1;
}

export interface MarkReceivingInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly acceptedEventDigest: `sha256:${string}`;
  readonly idempotencyKey: string;
}

export type SettleAttemptOutcome =
  | Readonly<{ kind: "completed"; terminalResultRef?: ExactRef<"result-resource"> }>
  | Readonly<{
      kind: "failed";
      errorCode: string;
      causeRef?: string;
      retryEligible: boolean;
      final: boolean;
    }>
  | Readonly<{ kind: "cancelled"; reasonCode?: string }>;

export interface SettleAttemptInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly outcome: SettleAttemptOutcome;
  readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
  readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
  readonly terminalFingerprint: `sha256:${string}`;
  readonly idempotencyKey: string;
  readonly usageReceiptDigests?: readonly `sha256:${string}`[];
}

export interface MarkAttemptUnknownInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly evidenceDigest: `sha256:${string}`;
  readonly reasonCode: string;
  readonly idempotencyKey: string;
}

export type ReconcileAttemptOutcome =
  | Readonly<{ kind: "completed"; terminalResultRef?: ExactRef<"result-resource"> }>
  | Readonly<{ kind: "failed"; errorCode: string; causeRef?: string }>
  | Readonly<{ kind: "cancelled"; reasonCode?: string }>;

export interface ReconcileAttemptInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly evidenceDigest: `sha256:${string}`;
  readonly outcome: ReconcileAttemptOutcome;
  readonly terminalFingerprint: `sha256:${string}`;
  readonly idempotencyKey: string;
}

export interface CancelOperationInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly terminalFingerprint: `sha256:${string}`;
  readonly reasonCode?: string;
  readonly idempotencyKey: string;
}

export interface FailOperationValidationInput {
  readonly operationRef: ExactRef<"operation">;
  readonly terminalFingerprint: `sha256:${string}`;
  readonly errorCode: string;
  readonly idempotencyKey: string;
}

export interface FailProductFunctionPreparationInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly terminalFingerprint: `sha256:${string}`;
  readonly errorCode: string;
  readonly idempotencyKey: string;
}

export interface FailAttemptPreparationInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly errorCode: string;
  readonly retryEligible: boolean;
  readonly final: boolean;
  readonly terminalFingerprint: `sha256:${string}`;
  readonly idempotencyKey: string;
  readonly causeRef?: string;
}

export interface InspectRetryableAttemptFailureInput {
  readonly schemaVersion: 1;
  readonly operationRef: ExactRef<"operation">;
}

export interface RetryableAttemptFailureProjection {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly errorCode: string;
  readonly terminalFingerprint: `sha256:${string}`;
  readonly retryEligible: true;
  readonly final: false;
  readonly usageReceiptRefs: readonly [];
  readonly usageReceiptDigests: readonly [];
  readonly resultResourceRefs: readonly [];
}

export interface RetryOperationInput {
  readonly sourceRef: ExactRef<"operation">;
  readonly newOperationId: string;
  readonly inputFingerprint: `sha256:${string}`;
  readonly allowedOverrideFingerprint?: `sha256:${string}`;
  readonly idempotencyKey: string;
}

export type OperationMutationDisposition = "applied" | "replayed" | "no_change";

export interface OperationMutationReceipt {
  readonly disposition: OperationMutationDisposition;
  readonly commandKind: OperationCommandKindV1;
  readonly commandFingerprint: `sha256:${string}`;
  readonly committedOperationRef: ExactRef<"operation">;
  readonly changedAttemptRef?: ExactRef<"attempt">;
  readonly operation: OperationSnapshot;
}

export type ProductFunctionRunBeginOutcomeV1 = "execute" | "resume" | "join_running";

export interface ProductFunctionRunBeginReceipt extends OperationMutationReceipt {
  readonly runOutcome: ProductFunctionRunBeginOutcomeV1;
}

export type ProductFunctionRunLeaseReleaseReceipt = Readonly<{
  readonly released: true;
}>;

export interface OperationListInput {
  readonly sessionRef?: ExactRef<"session">;
  readonly kinds?: readonly OperationKind[];
  readonly states?: readonly OperationState[];
  readonly limit: number;
  readonly cursor?: string;
}

export interface OperationListPage {
  readonly items: readonly OperationSnapshot[];
  readonly nextCursor?: string;
  readonly snapshotDigest: `sha256:${string}`;
}

export type OperationTerminalProjection =
  | Readonly<{
      state: "completed";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      terminalFingerprint: `sha256:${string}`;
      terminalResultRef?: ExactRef<"result-resource">;
      usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
      usageReceiptDigests: readonly `sha256:${string}`[];
      resultResourceRefs: readonly ExactRef<"result-resource">[];
    }>
  | Readonly<{
      state: "failed";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      terminalFingerprint: `sha256:${string}`;
      errorCode: string;
      causeRef?: string;
      usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
      usageReceiptDigests: readonly `sha256:${string}`[];
      resultResourceRefs: readonly ExactRef<"result-resource">[];
    }>
  | Readonly<{
      state: "failed";
      operationRef: ExactRef<"operation">;
      attemptRef?: never;
      terminalFingerprint: `sha256:${string}`;
      errorCode: string;
      causeRef?: string;
      usageReceiptRefs: readonly [];
      usageReceiptDigests: readonly [];
      resultResourceRefs: readonly [];
    }>
  | Readonly<{
      state: "cancelled";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      terminalFingerprint: `sha256:${string}`;
      reasonCode?: string;
      usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
      usageReceiptDigests: readonly `sha256:${string}`[];
      resultResourceRefs: readonly ExactRef<"result-resource">[];
    }>
  | Readonly<{
      state: "cancelled";
      operationRef: ExactRef<"operation">;
      attemptRef?: never;
      terminalFingerprint: `sha256:${string}`;
      reasonCode?: string;
      usageReceiptRefs: readonly [];
      usageReceiptDigests: readonly [];
      resultResourceRefs: readonly [];
    }>;

export interface OperationCommandPort {
  prepare(input: PrepareOperationInput): Promise<OperationMutationReceipt>;
  prepareAttempt(input: PrepareAttemptInput): Promise<OperationMutationReceipt>;
  beginProductFunctionPreparation(input: BeginProductFunctionPreparationInput): Promise<OperationMutationReceipt>;
  checkProductFunctionPreparationDeadline(
    input: CheckProductFunctionPreparationDeadlineInput,
  ): Promise<ProductFunctionPreparationDeadlineCheckReceipt>;
  readProductFunctionPreparationDeadlineClock(
    input: CheckProductFunctionPreparationDeadlineInput,
  ): Promise<ProductFunctionPreparationDeadlineClockReceipt>;
  inspectProductFunctionPreparation(
    input: InspectProductFunctionPreparationInput,
  ): Promise<ProductFunctionPreparationInspectReceipt>;
  readProductFunctionPreparationLiveSignal(
    input: InspectProductFunctionPreparationInput,
  ): Promise<ProductFunctionPreparationLiveSignalReceipt>;
  recordProductFunctionPreparationStage(
    input: RecordProductFunctionPreparationStageInput,
  ): Promise<OperationMutationReceipt>;
  finalizeProductFunctionPreparation(
    input: FinalizeProductFunctionPreparationInput,
  ): Promise<OperationMutationReceipt>;
  finalizeProductFunctionPreparationBinding(
    input: FinalizeProductFunctionPreparationBindingInput,
  ): Promise<OperationMutationReceipt>;
  finalizeProductFunctionPreparationBindingObject(
    input: FinalizeProductFunctionPreparationBindingObjectInput,
  ): Promise<OperationMutationReceipt>;
  beginProductFunctionRun(input: BeginProductFunctionRunInput): Promise<ProductFunctionRunBeginReceipt>;
  releaseProductFunctionRunLease(
    input: ReleaseProductFunctionRunLeaseInput,
  ): Promise<ProductFunctionRunLeaseReleaseReceipt>;
  fenceProductFunctionBuilderInvocation(
    input: FenceProductFunctionBuilderInvocationInput,
  ): Promise<OperationMutationReceipt>;
  recordProductFunctionPrompt(
    input: RecordProductFunctionPromptInput,
  ): Promise<OperationMutationReceipt>;
  recordProductFunctionPreparedAttempt(
    input: RecordProductFunctionPreparedAttemptInput,
  ): Promise<OperationMutationReceipt>;
  recordProductFunctionPreparedRequest(
    input: RecordProductFunctionPreparedRequestInput,
  ): Promise<OperationMutationReceipt>;
  recordProductFunctionDispatchPrepare(
    input: RecordProductFunctionDispatchPrepareInput,
  ): Promise<OperationMutationReceipt>;
  recordProductFunctionDispatchRoute(
    input: RecordProductFunctionDispatchRouteInput,
  ): Promise<OperationMutationReceipt>;
  recordProductFunctionDispatchAuth(
    input: RecordProductFunctionDispatchAuthInput,
  ): Promise<OperationMutationReceipt>;
  recordProductFunctionDispatchHeader(
    input: RecordProductFunctionDispatchHeaderInput,
  ): Promise<OperationMutationReceipt>;
  recordProductFunctionDispatchProfile(
    input: RecordProductFunctionDispatchProfileInput,
  ): Promise<OperationMutationReceipt>;
  recordProductFunctionExecuteIntent(
    input: RecordProductFunctionExecuteIntentInput,
  ): Promise<OperationMutationReceipt>;
  markDispatched(input: MarkDispatchedInput): Promise<OperationMutationReceipt>;
  markReceiving(input: MarkReceivingInput): Promise<OperationMutationReceipt>;
  settleAttempt(input: SettleAttemptInput): Promise<OperationMutationReceipt>;
  markAttemptUnknown(input: MarkAttemptUnknownInput): Promise<OperationMutationReceipt>;
  reconcileAttempt(input: ReconcileAttemptInput): Promise<OperationMutationReceipt>;
  cancel(input: CancelOperationInput): Promise<OperationMutationReceipt>;
  failValidation(input: FailOperationValidationInput): Promise<OperationMutationReceipt>;
  failProductFunctionPreparation(
    input: FailProductFunctionPreparationInput,
  ): Promise<OperationMutationReceipt>;
  failAttemptPreparation(input: FailAttemptPreparationInput): Promise<OperationMutationReceipt>;
  retryAsNewOperation(input: RetryOperationInput): Promise<OperationMutationReceipt>;
}

export interface OperationQueryApi {
  get(ref: ExactRef<"operation">): Promise<OperationSnapshot>;
  list(input: OperationListInput): Promise<OperationListPage>;
  replayTerminal(ref: ExactRef<"operation">): Promise<OperationTerminalProjection>;
  inspectRetryableAttemptFailure(
    input: InspectRetryableAttemptFailureInput,
  ): Promise<RetryableAttemptFailureProjection>;
}

export interface OperationApplicationService extends OperationCommandPort, OperationQueryApi {}

function freshEmptyTerminalTuple(): readonly [] {
  return Object.freeze([]);
}

type OperationServiceErrorCode =
  | "OPERATION_INVALID"
  | "OPERATION_NOT_FOUND"
  | "ATTEMPT_NOT_FOUND"
  | "REVISION_CONFLICT"
  | "INVALID_TRANSITION"
  | "IDEMPOTENCY_CONFLICT"
  | "RECONCILIATION_REQUIRED"
  | "RETRY_NOT_SAFE"
  | "OPERATION_LIMIT_EXCEEDED"
  | "OPERATION_RESOURCE_STALE"
  | "OPERATION_RESOURCE_EXPIRED"
  | "OPERATION_RESOURCE_UNAVAILABLE"
  | "FUNCTION_RUN_ALREADY_BOUND";

type OperationServiceSafeContext = Readonly<{
  operationRef?: ExactRef<"operation">;
  attemptRef?: ExactRef<"attempt">;
  resourceRef?: ExactRef<"result-resource">;
}>;

type CommandBinding = Readonly<{
  kind: OperationCommandKindV1;
  operationId: string;
  operationRevision: number;
  targetOperationId: string | null;
  attemptId: string | null;
  attemptRevision: number | null;
  payload: object;
  idempotencyKey: string;
}>;

type ExistingCommand = Readonly<{
  binding: CommandBinding;
  operationRef: ExactRef<"operation">;
  attemptRef?: ExactRef<"attempt">;
  createCommand(nowMs: number): OperationAttemptCommandV1;
  resourceUse?: OperationDispatchResourceUseV1;
  closeOpenUsesOnLeave?: boolean;
}>;

const TEXT_ENCODER = new TextEncoder();
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const CURSOR_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const HOST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const OPERATION_KINDS: readonly OperationKind[] = Object.freeze([
  "model_call",
  "product_function",
  "agent_run",
  "tool_execution",
  "effect",
  "app_data",
  "background",
]);
const OPERATION_STATES: readonly OperationState[] = Object.freeze([
  "prepared",
  "running",
  "completed",
  "failed",
  "cancelled",
  "reconciliation_required",
]);
const ZERO_DIGEST = `sha256:${"0".repeat(64)}` as const;
const PREPARATION_CURRENT_BY_STAGE_FACTS = Object.freeze([
  "operation_prepared",
  "function_frozen",
  "contracts_frozen",
  "input_persisted",
] as const);
const PREPARATION_INSPECT_STAGE_BY_FACTS = Object.freeze([
  "operation_prepared",
  "function_frozen",
  "contracts_frozen",
  "input_persisted",
  "model_resolved",
] as const);
const PREPARATION_FACT_KIND_BY_INDEX = Object.freeze([
  "function_bundle",
  "contract_bundle",
  "input_resource",
  "model_resolution",
] as const);

function copyPreparationStageFact(
  fact: ProductFunctionPreparationStageFactV1,
): ProductFunctionPreparationStageFactV1 {
  if (fact.kind === "function_bundle") {
    return Object.freeze({
      kind: fact.kind,
      ref: Object.freeze({ ...fact.ref }),
      receiptDigest: fact.receiptDigest,
    });
  }
  if (fact.kind === "contract_bundle") {
    return Object.freeze({
      kind: fact.kind,
      ref: Object.freeze({ ...fact.ref }),
      receiptDigest: fact.receiptDigest,
    });
  }
  if (fact.kind === "input_resource") {
    return Object.freeze({
      kind: fact.kind,
      ref: Object.freeze({ ...fact.ref }),
      receiptDigest: fact.receiptDigest,
    });
  }
  return Object.freeze({
    kind: fact.kind,
    ref: Object.freeze({ ...fact.ref }),
    receiptDigest: fact.receiptDigest,
  });
}
const RESOURCE_USE_PURPOSES: readonly ResourceUsePurposeV1[] = Object.freeze([
  "model-input",
  "function-input",
  "tool-input",
  "artifact-read",
  "export",
]);
const RESOURCE_KINDS = Object.freeze(["text", "binary", "json", "multimodal", "evidence"] as const);
const BINDING_KEYS = Object.freeze([
  "ref",
  "sessionRef",
  "kind",
  "mediaType",
  "byteLength",
  "contentDigest",
  "manifestDigest",
  "useGuardDigest",
]);
const EVENT_KIND_BY_COMMAND = Object.freeze({
  "mark-receiving": "operation.mark_receiving",
  "settle-attempt": "operation.settle_attempt",
  "mark-unknown": "operation.mark_unknown",
  "reconcile-attempt": "operation.reconcile_attempt",
  "cancel-operation": "operation.cancel",
  "fail-validation": "operation.fail_validation",
} as const satisfies Partial<Record<OperationCommandKindV1, string>>);
const PREPARATION_FAIL_CODES = Object.freeze([
  "FUNCTION_REVISION_UNAVAILABLE",
  "FUNCTION_NOT_EXECUTABLE",
  "MODEL_RESOLUTION_FAILED",
  "FUNCTION_TIMEOUT",
  "FUNCTION_CANCELLED",
  "FUNCTION_PREPARE_UNAVAILABLE",
  "RECONCILIATION_REQUIRED",
] as const);

function isPreparationFailCode(
  value: unknown,
): value is (typeof PREPARATION_FAIL_CODES)[number] {
  return typeof value === "string" && (PREPARATION_FAIL_CODES as readonly string[]).includes(value);
}

class OperationServiceError extends Error {
  readonly code: OperationServiceErrorCode;
  readonly retry = "never" as const;
  readonly recovery: "fix_input" | "retry_with_current_state" | "reduce_input";
  readonly currentRevision?: number;
  readonly safeContext?: OperationServiceSafeContext;

  constructor(
    code: OperationServiceErrorCode,
    currentRevision?: number,
    safeContext?: OperationServiceSafeContext,
  ) {
    super(code);
    this.code = code;
    this.recovery = code === "OPERATION_LIMIT_EXCEEDED"
      ? "reduce_input"
      : code === "REVISION_CONFLICT" || code === "OPERATION_NOT_FOUND" ||
          code === "ATTEMPT_NOT_FOUND" || code === "RECONCILIATION_REQUIRED" ||
          code === "OPERATION_RESOURCE_STALE" || code === "OPERATION_RESOURCE_EXPIRED" ||
          code === "OPERATION_RESOURCE_UNAVAILABLE"
        ? "retry_with_current_state"
        : "fix_input";
    if (currentRevision !== undefined) {
      this.currentRevision = currentRevision;
    }
    if (safeContext) {
      this.safeContext = safeContext;
    }
    Object.defineProperty(this, "stack", {
      configurable: false,
      enumerable: false,
      value: undefined,
      writable: false,
    });
    Object.freeze(this);
  }
}

function fail(
  code: OperationServiceErrorCode,
  currentRevision?: number,
  safeContext?: OperationServiceSafeContext,
): never {
  throw new OperationServiceError(code, currentRevision, safeContext);
}

function invalid(): never {
  return fail("OPERATION_INVALID");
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

function ownMethod<T>(input: unknown, key: string): T | undefined {
  const value = ownData(input, key);
  return typeof value === "function" ? value as T : undefined;
}

function captureUsageReceiptGet(
  value: unknown,
): ((input: unknown) => Promise<unknown>) | undefined {
  if (!readClosedDataObject(value, ["get"])) {
    return undefined;
  }
  const method = ownMethod<(input: unknown) => Promise<unknown>>(value, "get");
  if (!method) {
    return undefined;
  }
  return Function.prototype.bind.call(method, value) as (input: unknown) => Promise<unknown>;
}

function readEnumerableOwnString(input: unknown, key: string): string | undefined {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return undefined;
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (
      !descriptor ||
      !("value" in descriptor) ||
      descriptor.enumerable !== true ||
      typeof descriptor.value !== "string"
    ) {
      return undefined;
    }
    return descriptor.value;
  } catch {
    return undefined;
  }
}

async function verifyUsageReceiptStoreDigests(
  get: (input: unknown) => Promise<unknown>,
  refs: readonly ExactRef<"usage-receipt">[],
  digests: readonly `sha256:${string}`[],
): Promise<void> {
  for (let index = 0; index < refs.length; index += 1) {
    const ref = refs[index];
    const digest = digests[index];
    if (ref === undefined || digest === undefined) {
      invalid();
    }
    let stored: unknown;
    try {
      stored = await get(Object.freeze({
        schemaVersion: 1,
        ref,
      }));
    } catch {
      invalid();
    }
    if (readEnumerableOwnString(stored, "receiptDigest") !== digest) {
      invalid();
    }
  }
}

function copySafeRef<K extends "operation" | "attempt" | "result-resource">(
  input: unknown,
  kind: K,
): ExactRef<K> | undefined {
  return copyExactRefForDomain(input, kind);
}

function copySafeContext(error: unknown): OperationServiceSafeContext | undefined {
  const raw = ownData(error, "safeContext");
  if (raw === undefined) {
    return undefined;
  }
  const operationRef = copySafeRef(ownData(raw, "operationRef"), "operation");
  const attemptRef = copySafeRef(ownData(raw, "attemptRef"), "attempt");
  const resourceRef = copySafeRef(ownData(raw, "resourceRef"), "result-resource");
  if (!operationRef && !attemptRef && !resourceRef) {
    return undefined;
  }
  return Object.freeze({
    ...(operationRef ? { operationRef } : {}),
    ...(attemptRef ? { attemptRef } : {}),
    ...(resourceRef ? { resourceRef } : {}),
  });
}

function normalizeFailure(error: unknown): Error {
  if (error instanceof OperationServiceError) {
    return error;
  }
  const code = ownData(error, "code");
  const safeContext = copySafeContext(error);
  if (code === "REVISION_CONFLICT") {
    const currentRevision = ownData(error, "currentRevision");
    return typeof currentRevision === "number" && Number.isInteger(currentRevision) &&
        !Object.is(currentRevision, -0) && currentRevision >= 0 && currentRevision <= 2_147_483_647
      ? new OperationServiceError("REVISION_CONFLICT", currentRevision, safeContext)
      : createRuntimeHostError("STORAGE_CORRUPT");
  }
  if (code === "RESOURCE_NOT_FOUND") {
    return new OperationServiceError("OPERATION_RESOURCE_STALE", undefined, safeContext);
  }
  if (code === "RESOURCE_EXPIRED") {
    return new OperationServiceError("OPERATION_RESOURCE_EXPIRED", undefined, safeContext);
  }
  if (code === "RESOURCE_IN_USE") {
    return new OperationServiceError("OPERATION_RESOURCE_STALE", undefined, safeContext);
  }
  if (
    code === "OPERATION_INVALID" || code === "OPERATION_NOT_FOUND" ||
    code === "ATTEMPT_NOT_FOUND" || code === "INVALID_TRANSITION" ||
    code === "IDEMPOTENCY_CONFLICT" || code === "RECONCILIATION_REQUIRED" ||
    code === "RETRY_NOT_SAFE" || code === "OPERATION_LIMIT_EXCEEDED" ||
    code === "OPERATION_RESOURCE_STALE" || code === "OPERATION_RESOURCE_EXPIRED" ||
    code === "OPERATION_RESOURCE_UNAVAILABLE" || code === "FUNCTION_RUN_ALREADY_BOUND"
  ) {
    return new OperationServiceError(code, undefined, safeContext);
  }
  if (code === "RUNTIME_OPTIONS_INVALID") {
    return ownData(error, "name") === "ResourceReferenceTxnError"
      ? new OperationServiceError("OPERATION_INVALID", undefined, safeContext)
      : createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  if (
    code === "LEASE_HELD" || code === "LEASE_LOST" || code === "CLOCK_UNSAFE" ||
    code === "STORAGE_CORRUPT" || code === "CURSOR_INVALID" || code === "HOST_RESPONSE_INVALID"
  ) {
    return createRuntimeHostError(code);
  }
  if (code === "STORAGE_UNAVAILABLE") {
    return ownData(error, "name") === "ResourceReferenceTxnError"
      ? new OperationServiceError("OPERATION_RESOURCE_UNAVAILABLE", undefined, safeContext)
      : createRuntimeHostError("STORAGE_UNAVAILABLE");
  }
  return createRuntimeHostError("STORAGE_UNAVAILABLE");
}

function isOperationKind(value: unknown): value is OperationKind {
  return typeof value === "string" && (OPERATION_KINDS as readonly string[]).includes(value);
}

function isOperationState(value: unknown): value is OperationState {
  return typeof value === "string" && (OPERATION_STATES as readonly string[]).includes(value);
}

function isIdempotencyKey(value: unknown): value is string {
  return typeof value === "string" &&
    TEXT_ENCODER.encode(value).byteLength >= 1 &&
    TEXT_ENCODER.encode(value).byteLength <= 256 &&
    IDEMPOTENCY_PATTERN.test(value);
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

function copyBuilderFenceFact(input: unknown): ProductFunctionBuilderInvocationFactV1 | undefined {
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
  const descriptorInput = snapshotValue(snapshot, "builderDescriptor");
  if (typeof descriptorInput !== "object" || descriptorInput === null) return undefined;
  const kind = Object.getOwnPropertyDescriptor(descriptorInput, "kind");
  const fingerprint = Object.getOwnPropertyDescriptor(descriptorInput, "fingerprint");
  if (
    snapshotValue(snapshot, "schemaVersion") !== 1 ||
    kind?.value !== "prompt_builder_v1" ||
    !isDomainFingerprint(fingerprint?.value) ||
    !isDomainFingerprint(snapshotValue(snapshot, "attachmentReceiptDigest")) ||
    !isDomainFingerprint(snapshotValue(snapshot, "attachmentLeaseDigest")) ||
    !isDomainFingerprint(snapshotValue(snapshot, "functionUseDecisionDigest")) ||
    !isDomainFingerprint(snapshotValue(snapshot, "inputContractUseDecisionDigest")) ||
    !isDomainFingerprint(snapshotValue(snapshot, "outputContractUseDecisionDigest")) ||
    !isDomainFingerprint(snapshotValue(snapshot, "modelUseDecisionDigest")) ||
    !isDomainFingerprint(snapshotValue(snapshot, "builderDeadlineDigest")) ||
    !isDomainFingerprint(snapshotValue(snapshot, "invocationFingerprint"))
  ) {
    return undefined;
  }
  const builderDescriptor: Record<string, unknown> = {};
  for (const key of Reflect.ownKeys(descriptorInput)) {
    if (typeof key !== "string") return undefined;
    const item = Object.getOwnPropertyDescriptor(descriptorInput, key);
    if (item === undefined || !("value" in item) || item.enumerable !== true) return undefined;
    builderDescriptor[key] = item.value;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    builderDescriptor: Object.freeze(builderDescriptor) as ProductFunctionBuilderInvocationFactV1["builderDescriptor"],
    attachmentReceiptDigest: snapshotValue(snapshot, "attachmentReceiptDigest") as `sha256:${string}`,
    attachmentLeaseDigest: snapshotValue(snapshot, "attachmentLeaseDigest") as `sha256:${string}`,
    functionUseDecisionDigest: snapshotValue(snapshot, "functionUseDecisionDigest") as `sha256:${string}`,
    inputContractUseDecisionDigest: snapshotValue(snapshot, "inputContractUseDecisionDigest") as `sha256:${string}`,
    outputContractUseDecisionDigest: snapshotValue(snapshot, "outputContractUseDecisionDigest") as `sha256:${string}`,
    modelUseDecisionDigest: snapshotValue(snapshot, "modelUseDecisionDigest") as `sha256:${string}`,
    builderDeadlineDigest: snapshotValue(snapshot, "builderDeadlineDigest") as `sha256:${string}`,
    invocationFingerprint: snapshotValue(snapshot, "invocationFingerprint") as `sha256:${string}`,
  });
}

function isHostIdentifier(value: unknown): value is string {
  return typeof value === "string" &&
    TEXT_ENCODER.encode(value).byteLength >= 1 &&
    TEXT_ENCODER.encode(value).byteLength <= 256 &&
    HOST_ID_PATTERN.test(value);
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
      !isDomainFingerprint(namespaceDigest) ||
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

function operationRef(input: unknown): ExactRef<"operation"> {
  const verdict = validateOperationRef(input);
  return verdict.status === "valid" ? verdict.ref : invalid();
}

function attemptRef(input: unknown): ExactRef<"attempt"> {
  const verdict = validateAttemptRef(input);
  return verdict.status === "valid" ? verdict.ref : invalid();
}

function operationCommandFactFingerprintIntent(
  eventIntent: CanonicalEventIntentV1,
) {
  const source = eventIntent.source;
  if (source.kind !== "operation-command-fact") {
    return invalid();
  }
  const safePayload = readClosedDataObject(
    eventIntent.safePayload,
    [
      "commandKind",
      "commandPayloadDigest",
      "operationKind",
      "operationRevision",
      "operationState",
    ],
    ["attemptRevision"],
  );
  if (!safePayload) {
    return invalid();
  }
  return Object.freeze({
    schemaVersion: eventIntent.schemaVersion,
    eventId: eventIntent.eventId,
    streamRef: eventIntent.streamRef,
    occurredAtMs: eventIntent.occurredAtMs,
    kind: eventIntent.kind,
    ...(eventIntent.operationRef ? { operationRef: eventIntent.operationRef } : {}),
    ...(eventIntent.attemptRef ? { attemptRef: eventIntent.attemptRef } : {}),
    safePayload: Object.freeze({
      commandKind: snapshotValue(safePayload, "commandKind"),
      commandPayloadDigest: snapshotValue(safePayload, "commandPayloadDigest"),
      operationKind: snapshotValue(safePayload, "operationKind"),
      operationRevision: snapshotValue(safePayload, "operationRevision"),
      operationState: snapshotValue(safePayload, "operationState"),
      ...(snapshotHas(safePayload, "attemptRevision")
        ? { attemptRevision: snapshotValue(safePayload, "attemptRevision") }
        : {}),
    }),
    payloadSchemaVersion: eventIntent.payloadSchemaVersion,
    source: Object.freeze({
      kind: source.kind,
      ref: source.ref,
      commandId: source.commandId,
    }),
  });
}

function commandDigests(
  namespaceDigest: `sha256:${string}`,
  binding: CommandBinding,
  eventIntent?: CanonicalEventIntentV1,
): Readonly<{ commandId: `sha256:${string}`; commandFingerprint: `sha256:${string}` }> {
  const source = eventIntent?.source;
  if (source && source.kind !== "operation-command-fact") {
    return invalid();
  }
  const canonicalJson = JSON.stringify({
    schemaVersion: 1,
    ownerNamespaceDigest: namespaceDigest,
    commandKind: binding.kind,
    operationId: binding.operationId,
    operationRevision: binding.operationRevision,
    targetOperationId: binding.targetOperationId,
    attemptId: binding.attemptId,
    attemptRevision: binding.attemptRevision,
    payload: binding.payload,
    ...(eventIntent && source ? {
      eventIntent: operationCommandFactFingerprintIntent(eventIntent),
    } : {}),
  });
  return Object.freeze({
    commandId: sha256Digest(TEXT_ENCODER.encode(
      `prologue-operation-command-id-v1\0${namespaceDigest}\0${binding.idempotencyKey}`,
    )),
    commandFingerprint: sha256Digest(TEXT_ENCODER.encode(
      `prologue-operation-command-v1\0${canonicalJson}`,
    )),
  });
}

function commandFactProjection(
  namespaceDigest: `sha256:${string}`,
  binding: CommandBinding,
  commandId: `sha256:${string}`,
  acceptedClock: OperationCommandFactV1["acceptedClock"],
  operation: OperationStoredRecordV1["operation"],
  changedAttemptRef?: ExactRef<"attempt">,
): Readonly<{
  commandFingerprint: `sha256:${string}`;
  eventIntent?: CanonicalEventIntentV1;
}> {
  const eventKind = EVENT_KIND_BY_COMMAND[binding.kind as keyof typeof EVENT_KIND_BY_COMMAND];
  if (!eventKind) {
    return Object.freeze({
      commandFingerprint: commandDigests(namespaceDigest, binding).commandFingerprint,
    });
  }
  const source = Object.freeze({
    kind: "operation-command-fact" as const,
    ref: Object.freeze({ ...operation.ref }),
    commandId,
    commandFingerprint: ZERO_DIGEST,
  });
  const provisional: CanonicalEventIntentV1 = Object.freeze({
    schemaVersion: 1,
    eventId: `evt_${commandId.slice("sha256:".length)}` as CanonicalEventId,
    streamRef: Object.freeze({
      kind: "event-stream" as const,
      id: operation.sessionRef.id,
      revision: 1,
    }),
    occurredAtMs: acceptedClock.wallTimeMs,
    kind: eventKind,
    operationRef: Object.freeze({ ...operation.ref }),
    ...(changedAttemptRef ? { attemptRef: Object.freeze({ ...changedAttemptRef }) } : {}),
    safePayload: Object.freeze({
      commandKind: binding.kind,
      commandPayloadDigest: commandPayloadDigest(binding.kind, operation, changedAttemptRef),
      operationKind: operation.kind,
      operationRevision: operation.ref.revision,
      operationState: operation.state,
      ...(changedAttemptRef ? { attemptRevision: changedAttemptRef.revision } : {}),
    }),
    payloadSchemaVersion: 1,
    source,
  });
  const commandFingerprint = commandDigests(namespaceDigest, binding, provisional).commandFingerprint;
  const verdict = validateCanonicalEventIntent(Object.freeze({
    ...provisional,
    source: Object.freeze({ ...source, commandFingerprint }),
  }));
  if (!verdict.ok) {
    return invalid();
  }
  return Object.freeze({ commandFingerprint, eventIntent: verdict.value });
}

function commandPayloadDigest(
  kind: OperationCommandKindV1,
  operation: OperationStoredRecordV1["operation"],
  changedAttemptRef?: ExactRef<"attempt">,
): `sha256:${string}` {
  const attempt = changedAttemptRef
    ? operation.attempts.find((candidate) => candidate.id === changedAttemptRef.id)
    : undefined;
  const payload = kind === "mark-receiving"
    ? Object.freeze({
        attemptState: attempt?.state ?? null,
        resolutionReceiptRef: attempt?.resolutionReceiptRef ?? null,
      })
    : kind === "settle-attempt" || kind === "reconcile-attempt"
      ? Object.freeze({
          resultResourceRefs: attempt?.resultResourceRefs ?? Object.freeze([]),
          terminal: attempt?.terminal ?? null,
          usageReceiptRefs: attempt?.usageReceiptRefs ?? Object.freeze([]),
        })
      : kind === "mark-unknown"
        ? Object.freeze({
            evidenceDigest: attempt?.evidenceDigest ?? null,
            reasonCode: attempt?.reasonCode ?? null,
          })
        : kind === "cancel-operation" || kind === "fail-validation"
          ? Object.freeze({ terminal: operation.terminal ?? null })
          : Object.freeze({});
  return sha256Digest(TEXT_ENCODER.encode(JSON.stringify(payload)));
}

function project(record: OperationStoredRecordV1["operation"]): OperationSnapshot {
  const result = projectOperationSnapshot(record);
  return result.status === "ok" ? result.value : fail("OPERATION_INVALID");
}

function domainValue<T>(result: OperationDomainResult<T>): Readonly<T> {
  if (result.status === "error") {
    return result.code === "REVISION_CONFLICT"
      ? fail(result.code, result.currentRevision)
      : fail(result.code);
  }
  return result.value;
}

function receipt(
  disposition: OperationMutationDisposition,
  kind: OperationCommandKindV1,
  commandFingerprint: `sha256:${string}`,
  committedOperationRef: ExactRef<"operation">,
  operation: OperationSnapshot,
  changedAttemptRef?: ExactRef<"attempt">,
): OperationMutationReceipt {
  return Object.freeze({
    disposition,
    commandKind: kind,
    commandFingerprint,
    committedOperationRef,
    ...(changedAttemptRef ? { changedAttemptRef } : {}),
    operation,
  });
}

function copyResourceUseBinding(input: unknown): ResultResourceUseBinding | undefined {
  const snapshot = readClosedDataObject(input, BINDING_KEYS);
  if (!snapshot) {
    return undefined;
  }
  const ref = copyExactRefForDomain(snapshotValue(snapshot, "ref"), "result-resource");
  const sessionRef = copyExactRefForDomain(snapshotValue(snapshot, "sessionRef"), "session");
  const kind = snapshotValue(snapshot, "kind");
  const mediaType = snapshotValue(snapshot, "mediaType");
  const byteLength = snapshotValue(snapshot, "byteLength");
  const contentDigest = snapshotValue(snapshot, "contentDigest");
  const manifestDigest = snapshotValue(snapshot, "manifestDigest");
  const useGuardDigest = snapshotValue(snapshot, "useGuardDigest");
  if (
    !ref ||
    !sessionRef ||
    typeof kind !== "string" ||
    !(RESOURCE_KINDS as readonly string[]).includes(kind) ||
    typeof mediaType !== "string" ||
    TEXT_ENCODER.encode(mediaType).byteLength < 1 ||
    TEXT_ENCODER.encode(mediaType).byteLength > 256 ||
    typeof byteLength !== "number" ||
    !Number.isInteger(byteLength) ||
    Object.is(byteLength, -0) ||
    byteLength < 0 ||
    !isDomainFingerprint(contentDigest) ||
    !isDomainFingerprint(manifestDigest) ||
    !isDomainFingerprint(useGuardDigest)
  ) {
    return undefined;
  }
  return Object.freeze({
    ref,
    sessionRef,
    kind: kind as ResultResourceUseBinding["kind"],
    mediaType,
    byteLength,
    contentDigest,
    manifestDigest,
    useGuardDigest,
  });
}

function copyResourceUse(input: unknown): OperationDispatchResourceUseV1 | undefined {
  const snapshot = readClosedDataObject(input, ["purpose", "bindings", "batchGuardDigest"]);
  if (!snapshot) {
    return undefined;
  }
  const purpose = snapshotValue(snapshot, "purpose");
  const batchGuardDigest = snapshotValue(snapshot, "batchGuardDigest");
  const bindingsRaw = snapshotValue(snapshot, "bindings");
  if (
    typeof purpose !== "string" ||
    !(RESOURCE_USE_PURPOSES as readonly string[]).includes(purpose) ||
    !isDomainFingerprint(batchGuardDigest) ||
    !Array.isArray(bindingsRaw) ||
    Object.getPrototypeOf(bindingsRaw) !== Array.prototype ||
    bindingsRaw.length < 1 ||
    bindingsRaw.length > 32
  ) {
    return undefined;
  }
  const ownKeys = Reflect.ownKeys(bindingsRaw);
  const expectedKeys = Array.from({ length: bindingsRaw.length }, (_, index) => String(index));
  expectedKeys.push("length");
  if (ownKeys.length !== expectedKeys.length || ownKeys.some((key) => !expectedKeys.includes(String(key)))) {
    return undefined;
  }
  const bindings: ResultResourceUseBinding[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < bindingsRaw.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(bindingsRaw, String(index));
    const binding = descriptor && "value" in descriptor && descriptor.enumerable === true
      ? copyResourceUseBinding(descriptor.value)
      : undefined;
    if (!binding) {
      return undefined;
    }
    const key = `${binding.ref.id}\0${binding.ref.revision}`;
    if (seen.has(key)) {
      return undefined;
    }
    seen.add(key);
    bindings.push(binding);
  }
  return Object.freeze({
    purpose: purpose as ResourceUsePurposeV1,
    bindings: Object.freeze(bindings),
    batchGuardDigest,
  });
}

function attemptLeavesOpenUse(
  current: OperationStoredEnvelope,
  next: OperationStoredRecordV1["operation"],
  attemptRef: ExactRef<"attempt"> | undefined,
): boolean {
  if (!attemptRef) {
    return false;
  }
  const previous = current.record.operation.attempts.find((candidate) => candidate.id === attemptRef.id);
  const after = next.attempts.find((candidate) => candidate.id === attemptRef.id);
  if (!previous || !after) {
    return false;
  }
  const holdsUse = (state: string): boolean =>
    state === "dispatched" || state === "receiving" || state === "unknown";
  return holdsUse(previous.state) && !holdsUse(after.state);
}

function recomputeBatchGuard(
  namespaceDigest: `sha256:${string}`,
  sessionRef: ExactRef<"session">,
  resourceUse: OperationDispatchResourceUseV1,
): `sha256:${string}` | undefined {
  try {
    return computeResultResourceBatchGuardDigest(Object.freeze({
      ownerScopeDigest: namespaceDigest,
      purpose: resourceUse.purpose,
      sessionRef,
      useGuardDigests: Object.freeze(resourceUse.bindings.map((binding) => binding.useGuardDigest)),
    }));
  } catch {
    return undefined;
  }
}

function findAttempt(
  current: OperationStoredEnvelope,
  ref: ExactRef<"attempt"> | undefined,
): void {
  if (!ref) {
    return;
  }
  const found = current.record.operation.attempts.find((candidate) => candidate.id === ref.id);
  if (!found) {
    return fail("ATTEMPT_NOT_FOUND");
  }
  if (found.revision !== ref.revision) {
    return fail("REVISION_CONFLICT", found.revision);
  }
}

function replayFromFact(
  current: OperationStoredEnvelope,
  fact: OperationCommandFactV1,
  kind: OperationCommandKindV1,
  commandFingerprint: `sha256:${string}`,
): OperationMutationReceipt {
  if (fact.kind !== kind || fact.commandFingerprint !== commandFingerprint) {
    return fail("IDEMPOTENCY_CONFLICT");
  }
  return receipt(
    "replayed",
    fact.kind,
    fact.commandFingerprint,
    fact.committedOperationRef,
    project(current.record.operation),
    fact.changedAttemptRef,
  );
}

function nextStoredRecord(
  current: OperationStoredEnvelope | null,
  operation: OperationStoredRecordV1["operation"],
  fact: OperationCommandFactV1,
): OperationStoredRecordV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    operation,
    lastAcceptedClock: fact.acceptedClock,
    commandFacts: Object.freeze([...(current?.record.commandFacts ?? []), fact]),
  });
}

export function createOperationApplicationService(input: Readonly<{
  runtimeIdentity: RuntimeIdentity;
  repository: OperationRepository;
  effects: OperationEffectsPort;
  resourceUseFence?: OperationDispatchUseFencePort;
  usageReceipts?: Readonly<{
    readonly get: (input: unknown) => Promise<unknown>;
  }>;
}>): OperationApplicationService {
  const factory = readClosedDataObject(
    input,
    ["runtimeIdentity", "repository", "effects"],
    ["resourceUseFence", "usageReceipts"],
  );
  const runtimeIdentity = copyRuntimeIdentity(factory && snapshotValue(factory, "runtimeIdentity"));
  const repositoryValue = factory && snapshotValue(factory, "repository");
  const effectsValue = factory && snapshotValue(factory, "effects");
  const hasResourceUseFence = Boolean(factory && snapshotHas(factory, "resourceUseFence"));
  const resourceUseFenceValue = hasResourceUseFence
    ? snapshotValue(factory!, "resourceUseFence")
    : undefined;
  const repositoryGet = ownMethod<OperationRepository["get"]>(repositoryValue, "get");
  const repositoryList = ownMethod<OperationRepository["list"]>(repositoryValue, "list");
  const repositoryOpen = ownMethod<OperationRepository["openMutation"]>(repositoryValue, "openMutation");
  const effectClock = ownMethod<OperationEffectsPort["sampleClock"]>(effectsValue, "sampleClock");
  if (!runtimeIdentity || !repositoryGet || !repositoryList || !repositoryOpen || !effectClock) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const resourceUseCommit = hasResourceUseFence
    ? ownMethod<OperationDispatchUseFencePort["commitDispatchedWithUse"]>(
        resourceUseFenceValue,
        "commitDispatchedWithUse",
      )
    : undefined;
  const resourceUseClose = hasResourceUseFence
    ? ownMethod<OperationDispatchUseFencePort["closeAttemptUses"]>(
        resourceUseFenceValue,
        "closeAttemptUses",
      )
    : undefined;
  if (hasResourceUseFence && (!resourceUseCommit || !resourceUseClose)) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const dispatchUse = hasResourceUseFence
    ? Object.freeze({
        commitDispatchedWithUse: (command: Parameters<OperationDispatchUseFencePort["commitDispatchedWithUse"]>[0]) =>
          resourceUseCommit!.call(resourceUseFenceValue, command),
        closeAttemptUses: (command: Parameters<OperationDispatchUseFencePort["closeAttemptUses"]>[0]) =>
          resourceUseClose!.call(resourceUseFenceValue, command),
      })
    : undefined;
  let usageReceiptGet: ((input: unknown) => Promise<unknown>) | undefined;
  if (factory && snapshotHas(factory, "usageReceipts")) {
    usageReceiptGet = captureUsageReceiptGet(snapshotValue(factory, "usageReceipts"));
    if (!usageReceiptGet) {
      throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
    }
  }
  const namespaceDigest = runtimeIdentity.namespaceDigest;
  const tails = new Map<string, Promise<void>>();
  const liveSignals = createPreparationLiveSignalRegistry();
  const runLeases = createProductFunctionRunLeaseRegistry();

  const normalize = async <T>(operation: () => Promise<T>): Promise<T> => {
    try {
      return await operation();
    } catch (error) {
      throw normalizeFailure(error);
    }
  };

  const enqueue = <T>(operationId: string, operation: () => Promise<T>): Promise<T> => {
    const previous = tails.get(operationId) ?? Promise.resolve();
    const next = previous.then(operation, operation);
    const settled = next.then(() => undefined, () => undefined);
    tails.set(operationId, settled);
    void settled.then(() => {
      if (tails.get(operationId) === settled) {
        tails.delete(operationId);
      }
    });
    return next;
  };

  const sampleClock = (current: OperationStoredEnvelope | null) => {
    let raw: unknown;
    try {
      raw = effectClock.call(effectsValue);
    } catch {
      throw createRuntimeHostError("CLOCK_UNSAFE");
    }
    const clock = validateClockReading(raw);
    return current
      ? assertClockContinuity({ previous: current.record.lastAcceptedClock, current: clock })
      : clock;
  };

  const closeGuard = async (
    guard: OperationMutationGuard,
    primary: unknown,
    committed: boolean,
  ): Promise<void> => {
    try {
      await guard.close();
    } catch (closeError) {
      if (primary === undefined && !committed) {
        throw closeError;
      }
    }
    if (primary !== undefined) {
      throw primary;
    }
  };

  const mutate = async <T>(
    operationId: string,
    action: (guard: OperationMutationGuard, markCommitted: () => void) => Promise<T>,
  ): Promise<T> => enqueue(operationId, async () => {
    const guard = await repositoryOpen.call(repositoryValue, operationId);
    let committed = false;
    let primary: unknown;
    let outcome: Readonly<{ value: T }> | undefined;
    try {
      outcome = Object.freeze({ value: await action(guard, () => { committed = true; }) });
    } catch (error) {
      primary = error;
    }
    await closeGuard(guard, primary, committed);
    if (!outcome) {
      throw createRuntimeHostError("STORAGE_CORRUPT");
    }
    return outcome.value;
  });

  const copyIdempotency = (snapshot: NonNullable<ReturnType<typeof readClosedDataObject>>): string => {
    const value = snapshotValue(snapshot, "idempotencyKey");
    return isIdempotencyKey(value) ? value : invalid();
  };

  const executeExisting = async (prepared: ExistingCommand): Promise<OperationMutationReceipt> => {
    const digests = commandDigests(namespaceDigest, prepared.binding);
    return mutate(prepared.binding.operationId, async (guard, markCommitted) => {
      const current = guard.current;
      if (!current || current.record.operation.ref.id !== prepared.operationRef.id) {
        return fail("OPERATION_NOT_FOUND");
      }
      const prior = current.record.commandFacts.find((fact) => fact.commandId === digests.commandId);
      if (prior) {
        const replayFingerprint = commandDigests(
          namespaceDigest,
          prepared.binding,
          prior.eventIntent,
        ).commandFingerprint;
        return replayFromFact(current, prior, prepared.binding.kind, replayFingerprint);
      }
      if (current.record.operation.ref.revision !== prepared.operationRef.revision) {
        return fail("REVISION_CONFLICT", current.record.operation.ref.revision);
      }
      findAttempt(current, prepared.attemptRef);
      const acceptedClock = sampleClock(current);
      const result = transitionOperation({
        record: current.record.operation,
        command: prepared.createCommand(acceptedClock.wallTimeMs),
      });
      if (result.status === "error") {
        return result.code === "REVISION_CONFLICT"
          ? fail(result.code, result.currentRevision)
          : fail(result.code);
      }
      const proposal = result.value;
      if (result.status === "no_change") {
        return receipt(
          "no_change",
          prepared.binding.kind,
          digests.commandFingerprint,
          current.record.operation.ref,
          project(current.record.operation),
        );
      }
      const projection = commandFactProjection(
        namespaceDigest,
        prepared.binding,
        digests.commandId,
        acceptedClock,
        proposal.after,
        proposal.changedAttemptRef,
      );
      const fact: OperationCommandFactV1 = Object.freeze({
        schemaVersion: 1,
        commandId: digests.commandId,
        commandFingerprint: projection.commandFingerprint,
        kind: prepared.binding.kind,
        acceptedClock: Object.freeze({ ...acceptedClock }),
        committedOperationRef: Object.freeze({ ...proposal.after.ref }),
        ...(proposal.changedAttemptRef
          ? { changedAttemptRef: Object.freeze({ ...proposal.changedAttemptRef }) }
          : {}),
        ...(projection.eventIntent ? { eventIntent: projection.eventIntent } : {}),
      });
      const nextRecord = nextStoredRecord(current, proposal.after, fact);
      const commandRefs = Object.freeze({
        operationRef: Object.freeze({ ...proposal.after.ref }),
        ...(prepared.attemptRef ? { attemptRef: Object.freeze({ ...prepared.attemptRef }) } : {}),
      });
      if (prepared.resourceUse) {
        if (!dispatchUse) {
          return fail("OPERATION_RESOURCE_UNAVAILABLE", undefined, commandRefs);
        }
        const recomputed = recomputeBatchGuard(
          namespaceDigest,
          current.record.operation.sessionRef,
          prepared.resourceUse,
        );
        if (recomputed !== prepared.resourceUse.batchGuardDigest) {
          const resourceRef = prepared.resourceUse.bindings[0]?.ref;
          return fail("RECONCILIATION_REQUIRED", undefined, {
            ...commandRefs,
            ...(resourceRef ? { resourceRef } : {}),
          });
        }
        const fenced = await dispatchUse.commitDispatchedWithUse(Object.freeze({
          expectedAggregateRevision: current.ref.revision,
          nextAggregate: nextRecord,
          resourceUse: prepared.resourceUse,
          acceptedClock: Object.freeze({ ...acceptedClock }),
          attemptRef: prepared.attemptRef as ExactRef<"attempt">,
          sessionRef: current.record.operation.sessionRef,
          idempotencyKey: `operation-fence:${digests.commandId.slice(7)}`,
          inputFingerprint: projection.commandFingerprint,
        }));
        markCommitted();
        return receipt(
          "applied",
          prepared.binding.kind,
          projection.commandFingerprint,
          fenced.envelope.record.operation.ref,
          project(fenced.envelope.record.operation),
          proposal.changedAttemptRef,
        );
      }
      if (
        prepared.closeOpenUsesOnLeave &&
        dispatchUse &&
        prepared.attemptRef &&
        attemptLeavesOpenUse(current, proposal.after, prepared.attemptRef)
      ) {
        const closed = await dispatchUse.closeAttemptUses(Object.freeze({
          expectedAggregateRevision: current.ref.revision,
          nextAggregate: nextRecord,
          acceptedClock: Object.freeze({ ...acceptedClock }),
          attemptRef: prepared.attemptRef,
          idempotencyKey: `operation-close:${digests.commandId.slice(7)}`,
          inputFingerprint: projection.commandFingerprint,
        }));
        markCommitted();
        return receipt(
          "applied",
          prepared.binding.kind,
          projection.commandFingerprint,
          closed.record.operation.ref,
          project(closed.record.operation),
          proposal.changedAttemptRef,
        );
      }
      const committedEnvelope = await guard.commit(nextRecord);
      markCommitted();
      return receipt(
        "applied",
        prepared.binding.kind,
        projection.commandFingerprint,
        committedEnvelope.record.operation.ref,
        project(committedEnvelope.record.operation),
        proposal.changedAttemptRef,
      );
    });
  };

  const prepare = (raw: PrepareOperationInput): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(
      raw,
      ["kind", "sessionRef", "operationId", "inputFingerprint", "idempotencyKey"],
    );
    if (!value) invalid();
    const kind = snapshotValue(value, "kind");
    const sessionRef = copyExactRefForDomain(snapshotValue(value, "sessionRef"), "session");
    const operationId = snapshotValue(value, "operationId");
    const inputFingerprint = snapshotValue(value, "inputFingerprint");
    const idempotencyKey = copyIdempotency(value);
    if (!isOperationKind(kind) || !sessionRef || !isDomainId(operationId) || !isDomainFingerprint(inputFingerprint)) {
      invalid();
    }
    const binding: CommandBinding = Object.freeze({
      kind: "prepare-operation",
      operationId,
      operationRevision: 0,
      targetOperationId: null,
      attemptId: null,
      attemptRevision: null,
      payload: Object.freeze({ inputFingerprint, kind, sessionRef }),
      idempotencyKey,
    });
    const digests = commandDigests(namespaceDigest, binding);
    return mutate(operationId, async (guard, markCommitted) => {
      const current = guard.current;
      if (current) {
        const prior = current.record.commandFacts.find((fact) => fact.commandId === digests.commandId);
        return prior
          ? replayFromFact(current, prior, binding.kind, digests.commandFingerprint)
          : fail("IDEMPOTENCY_CONFLICT");
      }
      const acceptedClock = sampleClock(null);
      const operation = domainValue(createOperation({
        operationId,
        kind,
        sessionRef,
        inputFingerprint,
        createdAtMs: acceptedClock.wallTimeMs,
      }));
      const fact: OperationCommandFactV1 = Object.freeze({
        schemaVersion: 1,
        commandId: digests.commandId,
        commandFingerprint: digests.commandFingerprint,
        kind: binding.kind,
        acceptedClock: Object.freeze({ ...acceptedClock }),
        committedOperationRef: Object.freeze({ ...operation.ref }),
      });
      const committed = await guard.commit(nextStoredRecord(null, operation, fact));
      markCommitted();
      return receipt(
        "applied",
        binding.kind,
        digests.commandFingerprint,
        committed.record.operation.ref,
        project(committed.record.operation),
      );
    });
  });

  const prepareAttempt = (raw: PrepareAttemptInput): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, ["operationRef", "attemptId", "idempotencyKey"], ["safeRetryFingerprint"]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const attemptId = snapshotValue(value, "attemptId");
    const hasRetry = snapshotHas(value, "safeRetryFingerprint");
    const safeRetryFingerprint = snapshotValue(value, "safeRetryFingerprint");
    if (!isDomainId(attemptId) || (hasRetry && !isDomainFingerprint(safeRetryFingerprint))) invalid();
    const binding: CommandBinding = Object.freeze({
      kind: "prepare-attempt",
      operationId: opRef.id,
      operationRevision: opRef.revision,
      targetOperationId: null,
      attemptId,
      attemptRevision: null,
      payload: Object.freeze({ attemptId, ...(hasRetry ? { safeRetryFingerprint } : {}) }),
      idempotencyKey: copyIdempotency(value),
    });
    return executeExisting({
      binding,
      operationRef: opRef,
      createCommand: (nowMs) => Object.freeze({
        kind: "prepare-attempt",
        operationRef: opRef,
        attemptId,
        nowMs,
        ...(hasRetry ? { safeRetryFingerprint: safeRetryFingerprint as `sha256:${string}` } : {}),
      }),
    });
  });

  const beginProductFunctionPreparation = (
    raw: BeginProductFunctionPreparationInput,
  ): Promise<OperationMutationReceipt> => normalize(async () => {
    const compiled = compileProductFunctionPreparationBeginIntentV1(raw);
    if (compiled.status !== "ok") invalid();
    const intent = compiled.value;
    const closedIntent = Object.freeze({
      sessionRef: intent.sessionRef,
      operationId: intent.operationId,
      attemptId: intent.attemptId,
      commandFingerprint: intent.commandFingerprint,
      inputValueFingerprint: intent.inputValueFingerprint,
      operationTotalMs: intent.operationTotalMs,
      idempotencyKey: intent.idempotencyKey,
    });
    const prepareBinding: CommandBinding = Object.freeze({
      kind: "prepare-operation",
      operationId: intent.operationId,
      operationRevision: 0,
      targetOperationId: null,
      attemptId: null,
      attemptRevision: null,
      payload: Object.freeze({
        inputFingerprint: intent.inputValueFingerprint,
        kind: "product_function",
        sessionRef: intent.sessionRef,
      }),
      idempotencyKey: intent.idempotencyKey,
    });
    const attemptBinding: CommandBinding = Object.freeze({
      kind: "prepare-attempt",
      operationId: intent.operationId,
      operationRevision: 1,
      targetOperationId: null,
      attemptId: intent.attemptId,
      attemptRevision: null,
      payload: Object.freeze({ attemptId: intent.attemptId }),
      idempotencyKey: intent.attemptId,
    });
    const prepareDigests = commandDigests(namespaceDigest, prepareBinding);
    const attemptDigests = commandDigests(namespaceDigest, attemptBinding);
    return mutate(intent.operationId, async (guard, markCommitted) => {
      const current = guard.current;
      if (current) {
        const facts = current.record.commandFacts;
        const first = facts[0];
        const second = facts[1];
        const attempt = current.record.operation.attempts[0];
        const matchesBegin = facts.length === 2 &&
          first !== undefined &&
          second !== undefined &&
          first.kind === "prepare-operation" &&
          first.commandId === prepareDigests.commandId &&
          first.commandFingerprint === prepareDigests.commandFingerprint &&
          second.kind === "prepare-attempt" &&
          second.commandId === attemptDigests.commandId &&
          second.commandFingerprint === attemptDigests.commandFingerprint &&
          current.record.operation.state === "running" &&
          current.record.operation.ref.revision === 2 &&
          current.record.operation.kind === "product_function" &&
          attempt !== undefined &&
          attempt.id === intent.attemptId &&
          attempt.state === "prepared" &&
          attempt.ordinal === 1;
        if (matchesBegin) {
          return replayFromFact(current, second, "prepare-attempt", attemptDigests.commandFingerprint);
        }
        if (first?.commandId === prepareDigests.commandId) {
          return fail("RECONCILIATION_REQUIRED");
        }
        return fail("IDEMPOTENCY_CONFLICT");
      }
      const acceptedClock = sampleClock(null);
      const nowMs = acceptedClock.wallTimeMs;
      const oracle = proposeProductFunctionPreparationBeginV1(Object.freeze({
        intent: closedIntent,
        nowMs,
      }));
      const created = createOperation({
        operationId: intent.operationId,
        kind: "product_function",
        sessionRef: intent.sessionRef,
        inputFingerprint: intent.inputValueFingerprint,
        createdAtMs: nowMs,
      });
      if (created.status !== "ok") {
        return fail("RECONCILIATION_REQUIRED");
      }
      const transitioned = transitionOperation({
        record: created.value,
        command: {
          kind: "prepare-attempt",
          operationRef: created.value.ref,
          attemptId: intent.attemptId,
          nowMs,
        },
      });
      if (transitioned.status !== "ok") {
        return fail("RECONCILIATION_REQUIRED");
      }
      const after = transitioned.value.after;
      const afterAttempt = after.attempts[0];
      if (
        oracle.status !== "ok" ||
        after.state !== "running" ||
        after.ref.revision !== 2 ||
        after.kind !== "product_function" ||
        afterAttempt === undefined ||
        afterAttempt.state !== "prepared" ||
        afterAttempt.ordinal !== 1 ||
        afterAttempt.id !== intent.attemptId ||
        oracle.value.operationRef.id !== after.ref.id ||
        oracle.value.operationRef.revision !== after.ref.revision ||
        oracle.value.attemptRef.id !== afterAttempt.id ||
        oracle.value.attemptRef.revision !== afterAttempt.revision ||
        oracle.value.inputFingerprint !== intent.inputValueFingerprint ||
        oracle.value.createdAtMs !== nowMs ||
        after.inputFingerprint !== intent.inputValueFingerprint
      ) {
        return fail("RECONCILIATION_REQUIRED");
      }
      const changedAttemptRef = Object.freeze({
        kind: "attempt" as const,
        id: afterAttempt.id,
        revision: afterAttempt.revision,
      });
      const prepareFact: OperationCommandFactV1 = Object.freeze({
        schemaVersion: 1,
        commandId: prepareDigests.commandId,
        commandFingerprint: prepareDigests.commandFingerprint,
        kind: "prepare-operation",
        acceptedClock: Object.freeze({ ...acceptedClock }),
        committedOperationRef: Object.freeze({ ...created.value.ref }),
        payload: Object.freeze({ operationTotalMs: intent.operationTotalMs }),
      });
      const attemptFact: OperationCommandFactV1 = Object.freeze({
        schemaVersion: 1,
        commandId: attemptDigests.commandId,
        commandFingerprint: attemptDigests.commandFingerprint,
        kind: "prepare-attempt",
        acceptedClock: Object.freeze({ ...acceptedClock }),
        committedOperationRef: Object.freeze({ ...after.ref }),
        changedAttemptRef,
      });
      const committed = await guard.commit(Object.freeze({
        schemaVersion: 1 as const,
        operation: after,
        lastAcceptedClock: Object.freeze({ ...acceptedClock }),
        commandFacts: Object.freeze([prepareFact, attemptFact]),
      }));
      markCommitted();
      return receipt(
        "applied",
        "prepare-attempt",
        attemptDigests.commandFingerprint,
        committed.record.operation.ref,
        project(committed.record.operation),
        changedAttemptRef,
      );
    });
  });

  const markDispatched = (raw: MarkDispatchedInput): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(
      raw,
      ["operationRef", "attemptRef", "dispatchFingerprint", "idempotencyKey"],
      ["resolutionReceiptRef", "resourceUse"],
    );
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const attRef = attemptRef(snapshotValue(value, "attemptRef"));
    const dispatchFingerprint = snapshotValue(value, "dispatchFingerprint");
    const hasResolution = snapshotHas(value, "resolutionReceiptRef");
    const resolutionReceiptRef = snapshotValue(value, "resolutionReceiptRef");
    const hasResourceUse = snapshotHas(value, "resourceUse");
    const resourceUse = hasResourceUse ? copyResourceUse(snapshotValue(value, "resourceUse")) : undefined;
    if (
      !isDomainFingerprint(dispatchFingerprint) ||
      (hasResolution && !isSafeDomainText(resolutionReceiptRef)) ||
      (hasResourceUse && !resourceUse)
    ) invalid();
    const binding: CommandBinding = Object.freeze({
      kind: "mark-dispatched", operationId: opRef.id, operationRevision: opRef.revision,
      targetOperationId: null, attemptId: attRef.id, attemptRevision: attRef.revision,
      payload: Object.freeze({
        dispatchFingerprint,
        ...(hasResolution ? { resolutionReceiptRef } : {}),
        ...(resourceUse ? { resourceUse } : {}),
      }),
      idempotencyKey: copyIdempotency(value),
    });
    return executeExisting({
      binding,
      operationRef: opRef,
      attemptRef: attRef,
      ...(resourceUse ? { resourceUse } : {}),
      createCommand: (nowMs) => Object.freeze({
        kind: "mark-dispatched", operationRef: opRef, attemptRef: attRef, dispatchFingerprint, nowMs,
        ...(hasResolution ? { resolutionReceiptRef: resolutionReceiptRef as string } : {}),
      }),
    });
  });

  const markReceiving = (raw: MarkReceivingInput): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, ["operationRef", "attemptRef", "acceptedEventDigest", "idempotencyKey"]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const attRef = attemptRef(snapshotValue(value, "attemptRef"));
    const acceptedEventDigest = snapshotValue(value, "acceptedEventDigest");
    if (!isDomainFingerprint(acceptedEventDigest)) invalid();
    const binding: CommandBinding = Object.freeze({
      kind: "mark-receiving", operationId: opRef.id, operationRevision: opRef.revision,
      targetOperationId: null, attemptId: attRef.id, attemptRevision: attRef.revision,
      payload: Object.freeze({ acceptedEventDigest }), idempotencyKey: copyIdempotency(value),
    });
    return executeExisting({ binding, operationRef: opRef, attemptRef: attRef, createCommand: (nowMs) => Object.freeze({
      kind: "mark-receiving", operationRef: opRef, attemptRef: attRef, acceptedEventDigest, nowMs,
    }) });
  });

  const copySettleOutcome = (raw: unknown): SettleAttemptOutcome => {
    const value = readClosedDataObject(raw, ["kind"], ["terminalResultRef", "errorCode", "causeRef", "retryEligible", "final", "reasonCode"]);
    if (!value) invalid();
    const kind = snapshotValue(value, "kind");
    if (kind === "completed") {
      const hasRef = snapshotHas(value, "terminalResultRef");
      const ref = hasRef ? copyExactRefForDomain(snapshotValue(value, "terminalResultRef"), "result-resource") : undefined;
      if (value.entries.length !== (hasRef ? 2 : 1) || (hasRef && !ref)) invalid();
      return Object.freeze({ kind, ...(ref ? { terminalResultRef: ref } : {}) });
    }
    if (kind === "failed") {
      const errorCode = snapshotValue(value, "errorCode");
      const hasCause = snapshotHas(value, "causeRef");
      const causeRef = snapshotValue(value, "causeRef");
      const retryEligible = snapshotValue(value, "retryEligible");
      const final = snapshotValue(value, "final");
      if (!isSafeDomainText(errorCode) || (hasCause && !isSafeDomainText(causeRef)) || typeof retryEligible !== "boolean" || typeof final !== "boolean" || (!final && !retryEligible) || value.entries.length !== (hasCause ? 5 : 4)) invalid();
      return Object.freeze({ kind, errorCode, ...(hasCause ? { causeRef: causeRef as string } : {}), retryEligible, final });
    }
    if (kind === "cancelled") {
      const hasReason = snapshotHas(value, "reasonCode");
      const reasonCode = snapshotValue(value, "reasonCode");
      if (value.entries.length !== (hasReason ? 2 : 1) || (hasReason && !isSafeDomainText(reasonCode))) invalid();
      return Object.freeze({ kind, ...(hasReason ? { reasonCode: reasonCode as string } : {}) });
    }
    return invalid();
  };

  const settleAttempt = (raw: SettleAttemptInput): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(
      raw,
      ["operationRef", "attemptRef", "outcome", "usageReceiptRefs", "resultResourceRefs", "terminalFingerprint", "idempotencyKey"],
      ["usageReceiptDigests"],
    );
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const attRef = attemptRef(snapshotValue(value, "attemptRef"));
    const outcome = copySettleOutcome(snapshotValue(value, "outcome"));
    const resultResourceRefs = copyExactRefArrayForDomain(snapshotValue(value, "resultResourceRefs"), "result-resource");
    const terminalFingerprint = snapshotValue(value, "terminalFingerprint");
    if (!resultResourceRefs || !isDomainFingerprint(terminalFingerprint)) invalid();
    const compiled = compileUsageSettleBindingV1(Object.freeze({
      schemaVersion: 1,
      usageReceiptRefs: snapshotValue(value, "usageReceiptRefs"),
      usageReceiptDigests: snapshotHas(value, "usageReceiptDigests")
        ? snapshotValue(value, "usageReceiptDigests")
        : Object.freeze([]),
    }));
    if (compiled.status !== "ok") invalid();
    const usageReceiptRefs = compiled.value.usageReceiptRefs;
    const usageReceiptDigests = compiled.value.usageReceiptDigests;
    if (usageReceiptGet) {
      await verifyUsageReceiptStoreDigests(
        usageReceiptGet,
        usageReceiptRefs,
        usageReceiptDigests,
      );
    }
    const binding: CommandBinding = Object.freeze({
      kind: "settle-attempt", operationId: opRef.id, operationRevision: opRef.revision,
      targetOperationId: null, attemptId: attRef.id, attemptRevision: attRef.revision,
      payload: Object.freeze({ outcome, resultResourceRefs, terminalFingerprint, usageReceiptRefs, usageReceiptDigests }),
      idempotencyKey: copyIdempotency(value),
    });
    return executeExisting({
      binding, operationRef: opRef, attemptRef: attRef, closeOpenUsesOnLeave: true,
      createCommand: (nowMs) => Object.freeze({
        kind: "settle-attempt", operationRef: opRef, attemptRef: attRef, outcome,
        usageReceiptRefs, resultResourceRefs, terminalFingerprint, usageReceiptDigests, nowMs,
      }),
    });
  });

  const markAttemptUnknown = (raw: MarkAttemptUnknownInput): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, ["operationRef", "attemptRef", "evidenceDigest", "reasonCode", "idempotencyKey"]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const attRef = attemptRef(snapshotValue(value, "attemptRef"));
    const evidenceDigest = snapshotValue(value, "evidenceDigest");
    const reasonCode = snapshotValue(value, "reasonCode");
    if (!isDomainFingerprint(evidenceDigest) || !isSafeDomainText(reasonCode)) invalid();
    const binding: CommandBinding = Object.freeze({
      kind: "mark-unknown", operationId: opRef.id, operationRevision: opRef.revision,
      targetOperationId: null, attemptId: attRef.id, attemptRevision: attRef.revision,
      payload: Object.freeze({ evidenceDigest, reasonCode }), idempotencyKey: copyIdempotency(value),
    });
    return executeExisting({ binding, operationRef: opRef, attemptRef: attRef, createCommand: (nowMs) => Object.freeze({
      kind: "mark-unknown", operationRef: opRef, attemptRef: attRef, evidenceDigest, reasonCode, nowMs,
    }) });
  });

  const copyReconcileOutcome = (raw: unknown): ReconcileAttemptOutcome => {
    const value = readClosedDataObject(raw, ["kind"], ["terminalResultRef", "errorCode", "causeRef", "reasonCode"]);
    if (!value) invalid();
    const kind = snapshotValue(value, "kind");
    if (kind === "completed") {
      const hasRef = snapshotHas(value, "terminalResultRef");
      const ref = hasRef ? copyExactRefForDomain(snapshotValue(value, "terminalResultRef"), "result-resource") : undefined;
      if (value.entries.length !== (hasRef ? 2 : 1) || (hasRef && !ref)) invalid();
      return Object.freeze({ kind, ...(ref ? { terminalResultRef: ref } : {}) });
    }
    if (kind === "failed") {
      const errorCode = snapshotValue(value, "errorCode");
      const hasCause = snapshotHas(value, "causeRef");
      const causeRef = snapshotValue(value, "causeRef");
      if (!isSafeDomainText(errorCode) || (hasCause && !isSafeDomainText(causeRef)) || value.entries.length !== (hasCause ? 3 : 2)) invalid();
      return Object.freeze({ kind, errorCode, ...(hasCause ? { causeRef: causeRef as string } : {}) });
    }
    if (kind === "cancelled") {
      const hasReason = snapshotHas(value, "reasonCode");
      const reasonCode = snapshotValue(value, "reasonCode");
      if (value.entries.length !== (hasReason ? 2 : 1) || (hasReason && !isSafeDomainText(reasonCode))) invalid();
      return Object.freeze({ kind, ...(hasReason ? { reasonCode: reasonCode as string } : {}) });
    }
    return invalid();
  };

  const reconcileAttempt = (raw: ReconcileAttemptInput): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, ["operationRef", "attemptRef", "evidenceDigest", "outcome", "terminalFingerprint", "idempotencyKey"]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const attRef = attemptRef(snapshotValue(value, "attemptRef"));
    const evidenceDigest = snapshotValue(value, "evidenceDigest");
    const outcome = copyReconcileOutcome(snapshotValue(value, "outcome"));
    const terminalFingerprint = snapshotValue(value, "terminalFingerprint");
    if (!isDomainFingerprint(evidenceDigest) || !isDomainFingerprint(terminalFingerprint)) invalid();
    const binding: CommandBinding = Object.freeze({
      kind: "reconcile-attempt", operationId: opRef.id, operationRevision: opRef.revision,
      targetOperationId: null, attemptId: attRef.id, attemptRevision: attRef.revision,
      payload: Object.freeze({ evidenceDigest, outcome, terminalFingerprint }), idempotencyKey: copyIdempotency(value),
    });
    return executeExisting({
      binding, operationRef: opRef, attemptRef: attRef, closeOpenUsesOnLeave: true,
      createCommand: (nowMs) => Object.freeze({
        kind: "reconcile-attempt", operationRef: opRef, attemptRef: attRef, evidenceDigest, outcome, terminalFingerprint, nowMs,
      }),
    });
  });

  const cancel = (raw: CancelOperationInput): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, ["operationRef", "terminalFingerprint", "idempotencyKey"], ["attemptRef", "reasonCode"]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const hasAttempt = snapshotHas(value, "attemptRef");
    const attRef = hasAttempt ? attemptRef(snapshotValue(value, "attemptRef")) : undefined;
    const terminalFingerprint = snapshotValue(value, "terminalFingerprint");
    const hasReason = snapshotHas(value, "reasonCode");
    const reasonCode = snapshotValue(value, "reasonCode");
    if (!isDomainFingerprint(terminalFingerprint) || (hasReason && !isSafeDomainText(reasonCode))) invalid();
    const binding: CommandBinding = Object.freeze({
      kind: "cancel-operation", operationId: opRef.id, operationRevision: opRef.revision,
      targetOperationId: null, attemptId: attRef?.id ?? null, attemptRevision: attRef?.revision ?? null,
      payload: Object.freeze({ ...(hasReason ? { reasonCode } : {}), terminalFingerprint }), idempotencyKey: copyIdempotency(value),
    });
    const cancelled = await executeExisting({
      binding, operationRef: opRef, ...(attRef ? { attemptRef: attRef } : {}), closeOpenUsesOnLeave: true,
      createCommand: (nowMs) => Object.freeze({
        kind: "cancel-operation", operationRef: opRef, ...(attRef ? { attemptRef: attRef } : {}), terminalFingerprint,
        ...(hasReason ? { reasonCode: reasonCode as string } : {}), nowMs,
      }),
    });
    if (cancelled.disposition === "applied") {
      liveSignals.abort(cancelled.committedOperationRef.id);
    }
    return cancelled;
  });

  const failValidation = (raw: FailOperationValidationInput): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, ["operationRef", "terminalFingerprint", "errorCode", "idempotencyKey"]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const terminalFingerprint = snapshotValue(value, "terminalFingerprint");
    const errorCode = snapshotValue(value, "errorCode");
    if (!isDomainFingerprint(terminalFingerprint) || !isSafeDomainText(errorCode)) invalid();
    const binding: CommandBinding = Object.freeze({
      kind: "fail-validation", operationId: opRef.id, operationRevision: opRef.revision,
      targetOperationId: null, attemptId: null, attemptRevision: null,
      payload: Object.freeze({ errorCode, terminalFingerprint }), idempotencyKey: copyIdempotency(value),
    });
    return executeExisting({
      binding, operationRef: opRef, closeOpenUsesOnLeave: true,
      createCommand: (nowMs) => Object.freeze({
        kind: "fail-validation", operationRef: opRef, terminalFingerprint, errorCode, nowMs,
      }),
    });
  });

  const failAttemptPreparation = (
    raw: FailAttemptPreparationInput,
  ): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(
      raw,
      [
        "operationRef",
        "attemptRef",
        "errorCode",
        "retryEligible",
        "final",
        "terminalFingerprint",
        "idempotencyKey",
      ],
      ["causeRef"],
    );
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const attRef = attemptRef(snapshotValue(value, "attemptRef"));
    const errorCode = snapshotValue(value, "errorCode");
    const retryEligible = snapshotValue(value, "retryEligible");
    const final = snapshotValue(value, "final");
    const terminalFingerprint = snapshotValue(value, "terminalFingerprint");
    const hasCause = snapshotHas(value, "causeRef");
    const causeRef = snapshotValue(value, "causeRef");
    if (
      !isDomainFingerprint(terminalFingerprint) ||
      !isSafeDomainText(errorCode) ||
      typeof retryEligible !== "boolean" ||
      typeof final !== "boolean"
    ) {
      invalid();
    }
    const legalFinal = final === true && retryEligible === false;
    const legalRetry = final === false && retryEligible === true;
    if (!legalFinal && !legalRetry) invalid();
    if (hasCause && (!legalFinal || !isSafeDomainText(causeRef))) invalid();
    if (legalRetry && hasCause) invalid();
    const idempotencyKey = copyIdempotency(value);
    const payload = legalRetry
      ? Object.freeze({ terminalFingerprint, errorCode, retryEligible: true as const, final: false as const })
      : hasCause
        ? Object.freeze({ terminalFingerprint, errorCode, causeRef: causeRef as string })
        : Object.freeze({ terminalFingerprint, errorCode });
    const commandId = sha256Digest(TEXT_ENCODER.encode(
      `prologue-operation-command-id-v1\0${namespaceDigest}\0${idempotencyKey}`,
    ));
    return mutate(opRef.id, async (guard, markCommitted) => {
      const current = guard.current;
      if (!current || current.record.operation.ref.id !== opRef.id) fail("OPERATION_NOT_FOUND");
      const facts = current.record.commandFacts;
      const lastAttempt = current.record.operation.attempts[current.record.operation.attempts.length - 1];
      const prior = facts.find((item) => item.commandId === commandId);
      if (prior) {
        if (!prior.changedAttemptRef) fail("RECONCILIATION_REQUIRED");
        const replayBinding: CommandBinding = Object.freeze({
          kind: "fail-preparation",
          operationId: opRef.id,
          operationRevision: prior.committedOperationRef.revision - 1,
          targetOperationId: null,
          attemptId: attRef.id,
          attemptRevision: prior.changedAttemptRef.revision - 1,
          payload,
          idempotencyKey,
        });
        return replayFromFact(
          current,
          prior,
          "fail-preparation",
          commandDigests(namespaceDigest, replayBinding).commandFingerprint,
        );
      }
      const binding: CommandBinding = Object.freeze({
        kind: "fail-preparation",
        operationId: opRef.id,
        operationRevision: current.record.operation.ref.revision,
        targetOperationId: null,
        attemptId: attRef.id,
        attemptRevision: lastAttempt !== undefined ? lastAttempt.revision : attRef.revision,
        payload,
        idempotencyKey,
      });
      const digests = commandDigests(namespaceDigest, binding);
      const acceptedClock = sampleClock(current);
      const result = transitionOperation({
        record: current.record.operation,
        command: Object.freeze({
          kind: "fail-preparation" as const,
          operationRef: opRef,
          attemptRef: attRef,
          terminalFingerprint,
          errorCode,
          nowMs: acceptedClock.wallTimeMs,
          retryEligible,
          final,
          ...(hasCause ? { causeRef: causeRef as string } : {}),
        }),
      });
      if (result.status === "error") {
        return result.code === "REVISION_CONFLICT"
          ? fail(result.code, result.currentRevision)
          : fail(result.code);
      }
      if (result.status === "no_change") {
        return receipt(
          "no_change",
          "fail-preparation",
          digests.commandFingerprint,
          current.record.operation.ref,
          project(current.record.operation),
        );
      }
      const proposal = result.value;
      if (!proposal.changedAttemptRef) fail("RECONCILIATION_REQUIRED");
      const changedAttemptRef = Object.freeze({
        kind: "attempt" as const,
        id: proposal.changedAttemptRef.id,
        revision: proposal.changedAttemptRef.revision,
      });
      const failFact: OperationCommandFactV1 = Object.freeze({
        schemaVersion: 1 as const,
        commandId: digests.commandId,
        commandFingerprint: digests.commandFingerprint,
        kind: "fail-preparation" as const,
        acceptedClock: Object.freeze({ ...acceptedClock }),
        committedOperationRef: Object.freeze({ ...proposal.after.ref }),
        changedAttemptRef,
      });
      const committed = await guard.commit(nextStoredRecord(current, proposal.after, failFact));
      markCommitted();
      return receipt(
        "applied",
        "fail-preparation",
        digests.commandFingerprint,
        committed.record.operation.ref,
        project(committed.record.operation),
        changedAttemptRef,
      );
    });
  });

  const failProductFunctionPreparation = (
    raw: FailProductFunctionPreparationInput,
  ): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, [
      "operationRef",
      "attemptRef",
      "terminalFingerprint",
      "errorCode",
      "idempotencyKey",
    ]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const attRef = attemptRef(snapshotValue(value, "attemptRef"));
    const terminalFingerprint = snapshotValue(value, "terminalFingerprint");
    const errorCode = snapshotValue(value, "errorCode");
    if (!isDomainFingerprint(terminalFingerprint) || !isPreparationFailCode(errorCode)) invalid();
    return failAttemptPreparation(Object.freeze({
      operationRef: opRef,
      attemptRef: attRef,
      errorCode,
      retryEligible: false,
      final: true,
      terminalFingerprint,
      idempotencyKey: copyIdempotency(value),
    }));
  });

  const retryAsNewOperation = (raw: RetryOperationInput): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, ["sourceRef", "newOperationId", "inputFingerprint", "idempotencyKey"], ["allowedOverrideFingerprint"]);
    if (!value) invalid();
    const sourceRef = operationRef(snapshotValue(value, "sourceRef"));
    const newOperationId = snapshotValue(value, "newOperationId");
    const inputFingerprint = snapshotValue(value, "inputFingerprint");
    const hasOverride = snapshotHas(value, "allowedOverrideFingerprint");
    const allowedOverrideFingerprint = snapshotValue(value, "allowedOverrideFingerprint");
    if (!isDomainId(newOperationId) || newOperationId === sourceRef.id || !isDomainFingerprint(inputFingerprint) || (hasOverride && !isDomainFingerprint(allowedOverrideFingerprint))) invalid();
    const binding: CommandBinding = Object.freeze({
      kind: "retry-as-new", operationId: sourceRef.id, operationRevision: sourceRef.revision,
      targetOperationId: newOperationId, attemptId: null, attemptRevision: null,
      payload: Object.freeze({ ...(hasOverride ? { allowedOverrideFingerprint } : {}), inputFingerprint }),
      idempotencyKey: copyIdempotency(value),
    });
    const digests = commandDigests(namespaceDigest, binding);
    return mutate(newOperationId, async (guard, markCommitted) => {
      if (guard.current) {
        const prior = guard.current.record.commandFacts.find((fact) => fact.commandId === digests.commandId);
        return prior
          ? replayFromFact(guard.current, prior, binding.kind, digests.commandFingerprint)
          : fail("IDEMPOTENCY_CONFLICT");
      }
      const source = await repositoryGet.call(repositoryValue, sourceRef.id);
      if (!source) fail("OPERATION_NOT_FOUND");
      if (source.record.operation.ref.revision !== sourceRef.revision) fail("REVISION_CONFLICT", source.record.operation.ref.revision);
      const acceptedClock = sampleClock(null);
      const operation = domainValue(retryOperationAsNew({
        source: source.record.operation, newOperationId, inputFingerprint,
        ...(hasOverride ? { allowedOverrideFingerprint } : {}), createdAtMs: acceptedClock.wallTimeMs,
      }));
      const fact: OperationCommandFactV1 = Object.freeze({
        schemaVersion: 1, commandId: digests.commandId, commandFingerprint: digests.commandFingerprint,
        kind: binding.kind, acceptedClock: Object.freeze({ ...acceptedClock }),
        committedOperationRef: Object.freeze({ ...operation.ref }),
      });
      const committed = await guard.commit(nextStoredRecord(null, operation, fact));
      markCommitted();
      return receipt("applied", binding.kind, digests.commandFingerprint, committed.record.operation.ref, project(committed.record.operation));
    });
  });

  const get = (raw: ExactRef<"operation">): Promise<OperationSnapshot> => normalize(async () => {
    const ref = operationRef(raw);
    const current = await repositoryGet.call(repositoryValue, ref.id);
    if (!current) fail("OPERATION_NOT_FOUND");
    if (current.record.operation.ref.revision !== ref.revision) fail("REVISION_CONFLICT", current.record.operation.ref.revision);
    return project(current.record.operation);
  });

  const copyFilter = <T extends string>(raw: unknown, predicate: (value: unknown) => value is T): readonly T[] | undefined => {
    try {
      if (!Array.isArray(raw) || Object.getPrototypeOf(raw) !== Array.prototype || raw.length < 1 || raw.length > 64) return undefined;
      const values: T[] = [];
      const ownKeys = Reflect.ownKeys(raw);
      const expected = [...raw.keys()].map(String).concat("length");
      if (ownKeys.length !== expected.length || ownKeys.some((key) => !expected.includes(String(key)))) return undefined;
      for (let index = 0; index < raw.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(raw, String(index));
        if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || !predicate(descriptor.value)) return undefined;
        values.push(descriptor.value);
      }
      if (new Set(values).size !== values.length) return undefined;
      return Object.freeze([...values].sort());
    } catch {
      return undefined;
    }
  };

  const list = (raw: OperationListInput): Promise<OperationListPage> => normalize(async () => {
    const value = readClosedDataObject(raw, ["limit"], ["sessionRef", "kinds", "states", "cursor"]);
    if (!value) invalid();
    const limit = snapshotValue(value, "limit");
    const sessionRef = snapshotHas(value, "sessionRef")
      ? copyExactRefForDomain(snapshotValue(value, "sessionRef"), "session")
      : undefined;
    const kinds = snapshotHas(value, "kinds") ? copyFilter(snapshotValue(value, "kinds"), isOperationKind) : undefined;
    const states = snapshotHas(value, "states") ? copyFilter(snapshotValue(value, "states"), isOperationState) : undefined;
    const cursor = snapshotValue(value, "cursor");
    if ((snapshotHas(value, "sessionRef") && !sessionRef) || (snapshotHas(value, "kinds") && !kinds) || (snapshotHas(value, "states") && !states) || typeof limit !== "number" || !Number.isInteger(limit) || Object.is(limit, -0) || limit < 1 || limit > 200 || (snapshotHas(value, "cursor") && (typeof cursor !== "string" || !CURSOR_PATTERN.test(cursor)))) invalid();
    const queryFingerprint = sha256Digest(TEXT_ENCODER.encode(`prologue-operation-list-v1\0${JSON.stringify({
      namespaceDigest, sessionRef: sessionRef ?? null, kinds: kinds ?? null, states: states ?? null,
    })}`));
    const page = await repositoryList.call(repositoryValue, { queryFingerprint, limit, ...(typeof cursor === "string" ? { cursor } : {}) });
    const items = page.items
      .map((item) => item.record.operation)
      .filter((operation) => (!sessionRef || (operation.sessionRef.id === sessionRef.id && operation.sessionRef.revision === sessionRef.revision)) && (!kinds || kinds.includes(operation.kind)) && (!states || states.includes(operation.state)))
      .map(project);
    return Object.freeze({ items: Object.freeze(items), ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}), snapshotDigest: page.snapshotDigest });
  });

  const replayTerminal = (raw: ExactRef<"operation">): Promise<OperationTerminalProjection> => normalize(async () => {
    const ref = operationRef(raw);
    const current = await repositoryGet.call(repositoryValue, ref.id);
    if (!current) fail("OPERATION_NOT_FOUND");
    const operation = current.record.operation;
    if (operation.ref.id !== ref.id) throw createRuntimeHostError("STORAGE_CORRUPT");
    if (operation.ref.revision !== ref.revision) fail("REVISION_CONFLICT", operation.ref.revision);
    if (operation.state === "reconciliation_required") fail("RECONCILIATION_REQUIRED");
    if (operation.state === "prepared" || operation.state === "running") fail("INVALID_TRANSITION");
    const terminal = operation.terminal;
    const operationRefCopy = copyExactRefForDomain(operation.ref, "operation");
    if (!terminal || !operationRefCopy || !isDomainFingerprint(terminal.terminalFingerprint) || terminal.kind !== operation.state) {
      throw createRuntimeHostError("STORAGE_CORRUPT");
    }
    const attempts = operation.attempts;
    if (!Array.isArray(attempts) || Object.getPrototypeOf(attempts) !== Array.prototype || attempts.length > 64) {
      throw createRuntimeHostError("STORAGE_CORRUPT");
    }
    const attemptKeys = Reflect.ownKeys(attempts);
    const expectedAttemptKeys = Array.from({ length: attempts.length }, (_, index) => String(index)).concat("length");
    if (attemptKeys.length !== expectedAttemptKeys.length || attemptKeys.some((key) => !expectedAttemptKeys.includes(String(key)))) {
      throw createRuntimeHostError("STORAGE_CORRUPT");
    }
    const lastDescriptor = attempts.length === 0
      ? undefined
      : Object.getOwnPropertyDescriptor(attempts, String(attempts.length - 1));
    if (attempts.length > 0 && (!lastDescriptor || !("value" in lastDescriptor) || lastDescriptor.enumerable !== true)) {
      throw createRuntimeHostError("STORAGE_CORRUPT");
    }
    const last = lastDescriptor && "value" in lastDescriptor ? lastDescriptor.value : undefined;
    const attemptRefCopy = last
      ? copyExactRefForDomain(Object.freeze({ kind: "attempt", id: last.id, revision: last.revision }), "attempt")
      : undefined;
    if (last && !attemptRefCopy) throw createRuntimeHostError("STORAGE_CORRUPT");
    const copyEvidence = () => {
      if (!last) throw createRuntimeHostError("STORAGE_CORRUPT");
      const usageReceiptRefs = copyExactRefArrayForDomain(last.usageReceiptRefs, "usage-receipt");
      const usageReceiptDigests = copyFingerprintArrayForDomain(last.usageReceiptDigests);
      const resultResourceRefs = copyExactRefArrayForDomain(last.resultResourceRefs, "result-resource");
      if (!usageReceiptRefs || !usageReceiptDigests || !resultResourceRefs || usageReceiptRefs.length !== usageReceiptDigests.length) {
        throw createRuntimeHostError("STORAGE_CORRUPT");
      }
      return Object.freeze({ usageReceiptRefs, usageReceiptDigests, resultResourceRefs });
    };
    if (terminal.kind === "completed") {
      if (!last || !attemptRefCopy || last.state !== "committed" || last.terminal?.kind !== "committed" || last.terminal.terminalFingerprint !== terminal.terminalFingerprint) {
        throw createRuntimeHostError("STORAGE_CORRUPT");
      }
      const evidence = copyEvidence();
      const hasTerminalResult = Object.hasOwn(terminal, "terminalResultRef");
      const terminalResultRef = hasTerminalResult
        ? copyExactRefForDomain(terminal.terminalResultRef, "result-resource")
        : undefined;
      if ((hasTerminalResult && !terminalResultRef) || (terminalResultRef && !evidence.resultResourceRefs.some((candidate) =>
        candidate.kind === terminalResultRef.kind && candidate.id === terminalResultRef.id && candidate.revision === terminalResultRef.revision
      ))) {
        throw createRuntimeHostError("STORAGE_CORRUPT");
      }
      return Object.freeze({ state: "completed", operationRef: operationRefCopy, attemptRef: attemptRefCopy,
        terminalFingerprint: terminal.terminalFingerprint,
        ...(terminalResultRef ? { terminalResultRef } : {}),
        ...evidence,
      });
    }
    if (terminal.kind === "failed") {
      const hasCause = Object.hasOwn(terminal, "causeRef");
      if (!isSafeDomainText(terminal.errorCode) || typeof terminal.retryEligible !== "boolean" || (hasCause && !isSafeDomainText(terminal.causeRef))) {
        throw createRuntimeHostError("STORAGE_CORRUPT");
      }
      if (!last) {
        if (terminal.retryEligible !== false) throw createRuntimeHostError("STORAGE_CORRUPT");
        return Object.freeze({ state: "failed", operationRef: operationRefCopy,
          terminalFingerprint: terminal.terminalFingerprint, errorCode: terminal.errorCode,
          ...(hasCause ? { causeRef: terminal.causeRef as string } : {}),
          usageReceiptRefs: freshEmptyTerminalTuple(), usageReceiptDigests: freshEmptyTerminalTuple(), resultResourceRefs: freshEmptyTerminalTuple(),
        });
      }
      const attemptHasCause = last.terminal?.kind === "failed" && Object.hasOwn(last.terminal, "causeRef");
      if (!attemptRefCopy || last.state !== "failed" || last.terminal?.kind !== "failed" ||
        last.terminal.terminalFingerprint !== terminal.terminalFingerprint || last.terminal.errorCode !== terminal.errorCode ||
        attemptHasCause !== hasCause || last.terminal.causeRef !== terminal.causeRef || last.terminal.retryEligible !== terminal.retryEligible) {
        throw createRuntimeHostError("STORAGE_CORRUPT");
      }
      return Object.freeze({ state: "failed", operationRef: operationRefCopy, attemptRef: attemptRefCopy,
        terminalFingerprint: terminal.terminalFingerprint, errorCode: terminal.errorCode,
        ...(hasCause ? { causeRef: terminal.causeRef as string } : {}), ...copyEvidence(),
      });
    }
    const hasReason = Object.hasOwn(terminal, "reasonCode");
    if (hasReason && !isSafeDomainText(terminal.reasonCode)) {
      throw createRuntimeHostError("STORAGE_CORRUPT");
    }
    if (!last) {
      return Object.freeze({ state: "cancelled", operationRef: operationRefCopy,
        terminalFingerprint: terminal.terminalFingerprint,
        ...(hasReason ? { reasonCode: terminal.reasonCode as string } : {}),
        usageReceiptRefs: freshEmptyTerminalTuple(), usageReceiptDigests: freshEmptyTerminalTuple(), resultResourceRefs: freshEmptyTerminalTuple(),
      });
    }
    const attemptHasReason = last.terminal?.kind === "cancelled" && Object.hasOwn(last.terminal, "reasonCode");
    if (!attemptRefCopy || last.state !== "cancelled" || last.terminal?.kind !== "cancelled" ||
      last.terminal.terminalFingerprint !== terminal.terminalFingerprint || attemptHasReason !== hasReason ||
      last.terminal.reasonCode !== terminal.reasonCode) {
      throw createRuntimeHostError("STORAGE_CORRUPT");
    }
    return Object.freeze({ state: "cancelled", operationRef: operationRefCopy, attemptRef: attemptRefCopy,
      terminalFingerprint: terminal.terminalFingerprint,
      ...(hasReason ? { reasonCode: terminal.reasonCode as string } : {}), ...copyEvidence(),
    });
  });

  const inspectRetryableAttemptFailure = (
    raw: InspectRetryableAttemptFailureInput,
  ): Promise<RetryableAttemptFailureProjection> => normalize(async () => {
    const value = readClosedDataObject(raw, ["schemaVersion", "operationRef"]);
    if (!value) invalid();
    if (snapshotValue(value, "schemaVersion") !== 1) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const current = await repositoryGet.call(repositoryValue, opRef.id);
    if (!current) fail("OPERATION_NOT_FOUND");
    const storedOperation = current.record.operation;
    if (storedOperation.ref.id !== opRef.id) throw createRuntimeHostError("STORAGE_CORRUPT");
    if (storedOperation.ref.revision !== opRef.revision) fail("REVISION_CONFLICT", storedOperation.ref.revision);
    if (storedOperation.state === "reconciliation_required") fail("RECONCILIATION_REQUIRED");
    const operation = copyOperationRecordForDomain(storedOperation);
    if (!operation) throw createRuntimeHostError("STORAGE_CORRUPT");
    const facts = current.record.commandFacts;
    if (
      !Array.isArray(facts) ||
      Object.getPrototypeOf(facts) !== Array.prototype ||
      facts.length < 1 ||
      facts.length > 256 ||
      facts.length !== operation.ref.revision
    ) {
      throw createRuntimeHostError("STORAGE_CORRUPT");
    }
    const factKeys = Reflect.ownKeys(facts);
    const expectedFactKeys = Array.from({ length: facts.length }, (_, index) => String(index)).concat("length");
    if (factKeys.length !== expectedFactKeys.length || factKeys.some((key) => !expectedFactKeys.includes(String(key)))) {
      throw createRuntimeHostError("STORAGE_CORRUPT");
    }
    const lastFactDescriptor = Object.getOwnPropertyDescriptor(facts, String(facts.length - 1));
    if (!lastFactDescriptor || !("value" in lastFactDescriptor) || lastFactDescriptor.enumerable !== true) {
      throw createRuntimeHostError("STORAGE_CORRUPT");
    }
    const lastFact = lastFactDescriptor.value as OperationCommandFactV1;
    if (operation.state !== "running" || operation.terminal !== undefined) fail("INVALID_TRANSITION");
    const last = operation.attempts[operation.attempts.length - 1];
    const lastTerminal = last?.terminal;
    if (
      last === undefined ||
      last.state !== "failed" ||
      lastTerminal === undefined ||
      lastTerminal.kind !== "failed" ||
      lastTerminal.retryEligible !== true
    ) {
      fail("INVALID_TRANSITION");
    }
    if (lastFact.kind !== "fail-preparation") fail("INVALID_TRANSITION");
    const committed = copyExactRefForDomain(lastFact.committedOperationRef, "operation");
    const changed = lastFact.changedAttemptRef === undefined
      ? undefined
      : copyExactRefForDomain(lastFact.changedAttemptRef, "attempt");
    if (
      lastFact.schemaVersion !== 1 ||
      !isDomainFingerprint(lastFact.commandId) ||
      !isDomainFingerprint(lastFact.commandFingerprint) ||
      committed === undefined ||
      changed === undefined ||
      committed.id !== operation.ref.id ||
      committed.revision !== operation.ref.revision ||
      changed.id !== last.id ||
      changed.revision !== last.revision
    ) {
      throw createRuntimeHostError("STORAGE_CORRUPT");
    }
    const failedTerminal = last.terminal;
    if (
      failedTerminal === undefined ||
      failedTerminal.kind !== "failed" ||
      last.dispatchFingerprint !== undefined ||
      last.resolutionReceiptRef !== undefined ||
      last.usageReceiptRefs.length !== 0 ||
      last.usageReceiptDigests.length !== 0 ||
      last.resultResourceRefs.length !== 0 ||
      last.evidenceDigest !== undefined ||
      Object.hasOwn(failedTerminal, "causeRef") ||
      !isSafeDomainText(failedTerminal.errorCode) ||
      !isDomainFingerprint(failedTerminal.terminalFingerprint)
    ) {
      throw createRuntimeHostError("STORAGE_CORRUPT");
    }
    const operationRefCopy = copyExactRefForDomain(operation.ref, "operation");
    const attemptRefCopy = copyExactRefForDomain(
      Object.freeze({ kind: "attempt" as const, id: last.id, revision: last.revision }),
      "attempt",
    );
    if (!operationRefCopy || !attemptRefCopy) throw createRuntimeHostError("STORAGE_CORRUPT");
    return Object.freeze({
      operationRef: operationRefCopy,
      attemptRef: attemptRefCopy,
      errorCode: failedTerminal.errorCode,
      terminalFingerprint: failedTerminal.terminalFingerprint,
      retryEligible: true as const,
      final: false as const,
      usageReceiptRefs: freshEmptyTerminalTuple(),
      usageReceiptDigests: freshEmptyTerminalTuple(),
      resultResourceRefs: freshEmptyTerminalTuple(),
    });
  });

  const resolvePreparationDeadlineClock = async (
    raw: CheckProductFunctionPreparationDeadlineInput,
  ): Promise<Readonly<{
    current: NonNullable<Awaited<ReturnType<typeof repositoryGet>>>;
    startedAtMonotonicMs: number;
    expiresAtMonotonicMs: number;
    clockFingerprint: string;
  }>> => {
    const value = readClosedDataObject(raw, ["operationRef", "attemptRef", "operationTotalMs"]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const attRef = attemptRef(snapshotValue(value, "attemptRef"));
    const totalMs = snapshotValue(value, "operationTotalMs");
    if (
      canonicalSafeIntegerDecimalBytes(totalMs) === undefined ||
      typeof totalMs !== "number" ||
      !Number.isInteger(totalMs) ||
      Object.is(totalMs, -0) ||
      totalMs < 1 ||
      totalMs > 900000
    ) {
      invalid();
    }
    const current = await repositoryGet.call(repositoryValue, opRef.id);
    if (!current) fail("OPERATION_NOT_FOUND");
    const operation = current.record.operation;
    const facts = current.record.commandFacts;
    const attempt = operation.attempts[0];
    let stageFacts = 0;
    for (const item of facts) {
      if (item.kind === "record-preparation-stage") stageFacts += 1;
    }
    if (
      operation.kind !== "product_function" ||
      operation.state !== "running" ||
      facts.length !== 2 + stageFacts ||
      facts[0]?.kind !== "prepare-operation" ||
      facts[1]?.kind !== "prepare-attempt" ||
      stageFacts > 4 ||
      attempt === undefined ||
      attempt.state !== "prepared" ||
      attempt.ordinal !== 1 ||
      attempt.revision !== operation.ref.revision - 1 ||
      operation.ref.revision !== facts.length
    ) {
      fail("RECONCILIATION_REQUIRED");
    }
    if (attempt.id !== attRef.id || attempt.revision !== attRef.revision) {
      fail("ATTEMPT_NOT_FOUND");
    }
    if (operation.ref.revision !== opRef.revision || operation.ref.id !== opRef.id) {
      fail("RECONCILIATION_REQUIRED");
    }
    const beginFact = facts[0];
    if (beginFact === undefined) fail("RECONCILIATION_REQUIRED");
    const beginPayload = beginFact.payload;
    if (
      !beginPayload ||
      !("operationTotalMs" in beginPayload) ||
      beginPayload.operationTotalMs !== totalMs
    ) {
      fail("RECONCILIATION_REQUIRED");
    }
    const startedAtMonotonicMs = beginFact.acceptedClock.monotonicMs;
    const expiresAtMonotonicMs = startedAtMonotonicMs + beginPayload.operationTotalMs;
    if (
      !Number.isSafeInteger(expiresAtMonotonicMs) ||
      Object.is(expiresAtMonotonicMs, -0) ||
      expiresAtMonotonicMs < startedAtMonotonicMs
    ) {
      invalid();
    }
    return Object.freeze({
      current,
      startedAtMonotonicMs,
      expiresAtMonotonicMs,
      clockFingerprint: beginFact.acceptedClock.clockFingerprint,
    });
  };

  const checkProductFunctionPreparationDeadline = (
    raw: CheckProductFunctionPreparationDeadlineInput,
  ): Promise<ProductFunctionPreparationDeadlineCheckReceipt> => normalize(async () => {
    const resolved = await resolvePreparationDeadlineClock(raw);
    const clock = sampleClock(resolved.current);
    const classified = classifyProductFunctionPreparationDeadlineV1(Object.freeze({
      startedAtMonotonicMs: resolved.startedAtMonotonicMs,
      expiresAtMonotonicMs: resolved.expiresAtMonotonicMs,
      nowMonotonicMs: clock.monotonicMs,
    }));
    if (classified.status !== "ok") invalid();
    return Object.freeze({ outcome: classified.value.outcome });
  });

  const readProductFunctionPreparationDeadlineClock = (
    raw: CheckProductFunctionPreparationDeadlineInput,
  ): Promise<ProductFunctionPreparationDeadlineClockReceipt> => normalize(async () => {
    const resolved = await resolvePreparationDeadlineClock(raw);
    return Object.freeze({
      startedAtMonotonicMs: resolved.startedAtMonotonicMs,
      expiresAtMonotonicMs: resolved.expiresAtMonotonicMs,
      clockFingerprint: resolved.clockFingerprint,
    });
  });

  const inspectProductFunctionPreparation = (
    raw: InspectProductFunctionPreparationInput,
  ): Promise<ProductFunctionPreparationInspectReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, ["operationRef"]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const current = await repositoryGet.call(repositoryValue, opRef.id);
    if (!current) fail("OPERATION_NOT_FOUND");
    const operation = current.record.operation;
    const facts = current.record.commandFacts;
    const attempt = operation.attempts[0];
    let stageFacts = 0;
    for (const item of facts) {
      if (item.kind === "record-preparation-stage") stageFacts += 1;
    }
    const lastFact = facts[facts.length - 1];
    if (lastFact?.kind === "fail-preparation") {
      const terminal = operation.terminal;
      const failOk = facts[0]?.kind === "prepare-operation" &&
        facts[1]?.kind === "prepare-attempt" &&
        operation.kind === "product_function" &&
        operation.state === "failed" &&
        operation.ref.id === opRef.id &&
        operation.ref.revision === facts.length &&
        operation.ref.revision === opRef.revision &&
        attempt !== undefined &&
        attempt.state === "failed" &&
        attempt.ordinal === 1 &&
        attempt.revision === operation.ref.revision - 1 &&
        terminal?.kind === "failed" &&
        isPreparationFailCode(terminal.errorCode) &&
        attempt.terminal?.kind === "failed" &&
        attempt.terminal.errorCode === terminal.errorCode;
      if (!failOk || !attempt || terminal?.kind !== "failed") fail("RECONCILIATION_REQUIRED");
      return Object.freeze({
        outcome: "failed" as const,
        facts: Object.freeze([]) as readonly [],
        operationRef: Object.freeze({ ...operation.ref }),
        attemptRef: Object.freeze({ kind: "attempt" as const, id: attempt.id, revision: attempt.revision }),
        errorCode: terminal.errorCode,
      });
    }
    if (lastFact?.kind === "cancel-operation") {
      const terminal = operation.terminal;
      const cancelOk = facts[0]?.kind === "prepare-operation" &&
        facts[1]?.kind === "prepare-attempt" &&
        operation.kind === "product_function" &&
        operation.state === "cancelled" &&
        operation.ref.id === opRef.id &&
        operation.ref.revision === facts.length &&
        operation.ref.revision === opRef.revision &&
        attempt !== undefined &&
        attempt.state === "cancelled" &&
        attempt.ordinal === 1 &&
        attempt.revision === operation.ref.revision - 1 &&
        terminal?.kind === "cancelled" &&
        attempt.terminal?.kind === "cancelled";
      if (!cancelOk || !attempt || terminal?.kind !== "cancelled") fail("RECONCILIATION_REQUIRED");
      return Object.freeze({
        outcome: "cancelled" as const,
        facts: Object.freeze([]) as readonly [],
        operationRef: Object.freeze({ ...operation.ref }),
        attemptRef: Object.freeze({ kind: "attempt" as const, id: attempt.id, revision: attempt.revision }),
        errorCode: "FUNCTION_CANCELLED" as const,
      });
    }
    const finalizeFact = facts.length >= 7 ? facts[6] : undefined;
    const finalized = finalizeFact?.kind === "finalize-preparation";
    const runFact = facts.length >= 8 ? facts[7] : undefined;
    const reserved = runFact?.kind === "begin-product-function-run";
    const fenceFact = facts.length >= 9 ? facts[8] : undefined;
    const fenced = fenceFact?.kind === "fence-builder-invocation";
    const promptFact = facts.length >= 10 ? facts[9] : undefined;
    const prompted = promptFact?.kind === "record-product-function-prompt";
    const preparedAttemptFact = facts.length >= 11 ? facts[10] : undefined;
    const preparedAttempt = preparedAttemptFact?.kind === "record-product-function-prepared-attempt";
    const preparedRequestFact = facts.length >= 12 ? facts[11] : undefined;
    const preparedRequest = preparedRequestFact?.kind === "record-product-function-prepared-request";
    const dispatchPrepareFact = facts.length >= 13 ? facts[12] : undefined;
    const dispatchPrepared = dispatchPrepareFact?.kind === "record-product-function-dispatch-prepare";
    const dispatchRouteFact = facts.length >= 14 ? facts[13] : undefined;
    const dispatchRouted = dispatchRouteFact?.kind === "record-product-function-dispatch-route";
    const dispatchAuthFact = facts.length >= 15 ? facts[14] : undefined;
    const dispatchAuthed = dispatchAuthFact?.kind === "record-product-function-dispatch-auth";
    const dispatchHeaderFact = facts.length >= 16 ? facts[15] : undefined;
    const dispatchHeadered = dispatchHeaderFact?.kind === "record-product-function-dispatch-header";
    const dispatchProfileFact = facts.length >= 17 ? facts[16] : undefined;
    const dispatchProfiled = dispatchProfileFact?.kind === "record-product-function-dispatch-profile";
    const executeIntentFact = facts.length >= 18 ? facts[17] : undefined;
    const executeIntented = executeIntentFact?.kind === "record-product-function-execute-intent";
    const stage = finalized
      ? "ready" as const
      : stageFacts <= 4 ? PREPARATION_INSPECT_STAGE_BY_FACTS[stageFacts] : undefined;
    const prefixOk = facts[0]?.kind === "prepare-operation" &&
      facts[1]?.kind === "prepare-attempt" &&
      operation.kind === "product_function" &&
      operation.state === "running" &&
      operation.ref.id === opRef.id &&
      operation.ref.revision === facts.length &&
      operation.ref.revision === opRef.revision &&
      attempt !== undefined &&
      attempt.state === "prepared" &&
      attempt.ordinal === 1 &&
      attempt.revision === operation.ref.revision - 1 &&
      (
        finalized
          ? stageFacts === 4 &&
            (facts.length === 7 ||
              (facts.length === 8 && reserved === true) ||
              (facts.length === 9 && reserved === true && fenced === true) ||
              (facts.length === 10 && reserved === true && fenced === true && prompted === true) ||
              (facts.length === 11 && reserved === true && fenced === true && prompted === true &&
                preparedAttempt === true) ||
              (facts.length === 12 && reserved === true && fenced === true && prompted === true &&
                preparedAttempt === true && preparedRequest === true) ||
              (facts.length === 13 && reserved === true && fenced === true && prompted === true &&
                preparedAttempt === true && preparedRequest === true && dispatchPrepared === true) ||
              (facts.length === 14 && reserved === true && fenced === true && prompted === true &&
                preparedAttempt === true && preparedRequest === true && dispatchPrepared === true &&
                dispatchRouted === true) ||
              (facts.length === 15 && reserved === true && fenced === true && prompted === true &&
                preparedAttempt === true && preparedRequest === true && dispatchPrepared === true &&
                dispatchRouted === true && dispatchAuthed === true) ||
              (facts.length === 16 && reserved === true && fenced === true && prompted === true &&
                preparedAttempt === true && preparedRequest === true && dispatchPrepared === true &&
                dispatchRouted === true && dispatchAuthed === true && dispatchHeadered === true) ||
              (facts.length === 17 && reserved === true && fenced === true && prompted === true &&
                preparedAttempt === true && preparedRequest === true && dispatchPrepared === true &&
                dispatchRouted === true && dispatchAuthed === true && dispatchHeadered === true &&
                dispatchProfiled === true) ||
              (facts.length === 18 && reserved === true && fenced === true && prompted === true &&
                preparedAttempt === true && preparedRequest === true && dispatchPrepared === true &&
                dispatchRouted === true && dispatchAuthed === true && dispatchHeadered === true &&
                dispatchProfiled === true && executeIntented === true))
          : facts.length === 2 + stageFacts
      );
    if (!prefixOk || stage === undefined) fail("RECONCILIATION_REQUIRED");
    const projected: ProductFunctionPreparationStageFactV1[] = [];
    for (const item of facts) {
      if (item.kind !== "record-preparation-stage") continue;
      const stagePayload = item.payload;
      if (
        !stagePayload ||
        !("fact" in stagePayload) ||
        !("currentStage" in stagePayload) ||
        !("nextStage" in stagePayload)
      ) {
        fail("RECONCILIATION_REQUIRED");
      }
      const expectedKind = PREPARATION_FACT_KIND_BY_INDEX[projected.length];
      if (expectedKind === undefined || stagePayload.fact.kind !== expectedKind) {
        fail("RECONCILIATION_REQUIRED");
      }
      projected.push(copyPreparationStageFact(stagePayload.fact));
    }
    if (projected.length !== stageFacts) fail("RECONCILIATION_REQUIRED");
    const payload = finalizeFact?.payload;
    const binding = finalized && payload && "bindingDigest" in payload
      ? Object.freeze({
          bindingDigest: payload.bindingDigest,
          preparedFingerprint: payload.preparedFingerprint,
          ...("bindingObject" in payload && payload.bindingObject !== undefined
            ? { object: payload.bindingObject }
            : {}),
        })
      : undefined;
    const runPayload = runFact?.payload;
    const fencePayload = fenceFact?.payload;
    const promptPayload = promptFact?.payload;
    const preparedAttemptPayload = preparedAttemptFact?.payload;
    const preparedRequestPayload = preparedRequestFact?.payload;
    const dispatchPreparePayload = dispatchPrepareFact?.payload;
    const dispatchRoutePayload = dispatchRouteFact?.payload;
    const dispatchAuthPayload = dispatchAuthFact?.payload;
    const dispatchHeaderPayload = dispatchHeaderFact?.payload;
    const dispatchProfilePayload = dispatchProfileFact?.payload;
    const executeIntentPayload = executeIntentFact?.payload;
    const run = reserved && runPayload && "runCommandFingerprint" in runPayload
      ? Object.freeze({
          stage: prompted
            ? "prompt_persisted" as const
            : fenced ? "builder_invocation_fenced" as const : "run_reserved" as const,
          runCommandFingerprint: runPayload.runCommandFingerprint,
          ...(fenced && fencePayload && "fact" in fencePayload && "expectedStage" in fencePayload &&
            fencePayload.expectedStage === "run_reserved"
            ? { invocationFingerprint: fencePayload.fact.invocationFingerprint }
            : {}),
          ...(prompted && promptPayload && "promptFactDigest" in promptPayload
            ? {
                prompt: Object.freeze({
                  expectedStage: promptPayload.expectedStage,
                  resourceRef: Object.freeze({ ...promptPayload.resourceRef }),
                  contentDigest: promptPayload.contentDigest,
                  messageIntentFingerprint: promptPayload.messageIntentFingerprint,
                  promptFactDigest: promptPayload.promptFactDigest,
                }),
              }
            : {}),
          ...(preparedAttempt && preparedAttemptPayload && "disposition" in preparedAttemptPayload
            ? {
                attempt: Object.freeze({
                  disposition: preparedAttemptPayload.disposition,
                  newOperationCount: preparedAttemptPayload.newOperationCount,
                  newAttemptCount: preparedAttemptPayload.newAttemptCount,
                }),
              }
            : {}),
          ...(preparedRequest && preparedRequestPayload && "requestBodyDigest" in preparedRequestPayload
            ? {
                request: Object.freeze({
                  requestBodyDigest: preparedRequestPayload.requestBodyDigest,
                  providerEffect: preparedRequestPayload.providerEffect,
                }),
              }
            : {}),
          ...(dispatchPrepared && dispatchPreparePayload && "phase" in dispatchPreparePayload &&
            "providerEffect" in dispatchPreparePayload && dispatchPreparePayload.phase === "prepare"
            ? {
                prepare: Object.freeze({
                  phase: dispatchPreparePayload.phase,
                  providerEffect: dispatchPreparePayload.providerEffect,
                }),
              }
            : {}),
          ...(dispatchRouted && dispatchRoutePayload && "routeKey" in dispatchRoutePayload
            ? {
                route: Object.freeze({
                  routeKey: dispatchRoutePayload.routeKey,
                  providerEffect: dispatchRoutePayload.providerEffect,
                }),
              }
            : {}),
          ...(dispatchAuthed && dispatchAuthPayload && "authScheme" in dispatchAuthPayload
            ? {
                auth: Object.freeze({
                  method: dispatchAuthPayload.method,
                  authScheme: dispatchAuthPayload.authScheme,
                  providerEffect: dispatchAuthPayload.providerEffect,
                }),
              }
            : {}),
          ...(dispatchHeadered && dispatchHeaderPayload && "headerName" in dispatchHeaderPayload
            ? {
                header: Object.freeze({
                  headerName: dispatchHeaderPayload.headerName,
                  headerValue: dispatchHeaderPayload.headerValue,
                  providerEffect: dispatchHeaderPayload.providerEffect,
                }),
              }
            : {}),
          ...(dispatchProfiled && dispatchProfilePayload && "phase" in dispatchProfilePayload &&
            "routeKey" in dispatchProfilePayload && "authScheme" in dispatchProfilePayload &&
            "headerName" in dispatchProfilePayload
            ? {
                profile: Object.freeze({
                  phase: "prepare" as const,
                  routeKey: dispatchProfilePayload.routeKey,
                  method: "POST" as const,
                  authScheme: dispatchProfilePayload.authScheme,
                  headerName: "content-type" as const,
                  headerValue: "application/json" as const,
                  providerEffect: 0 as const,
                }),
              }
            : {}),
          ...(executeIntented && executeIntentPayload && "phase" in executeIntentPayload &&
            executeIntentPayload.phase === "execute" &&
            "operationRef" in executeIntentPayload &&
            "attemptRef" in executeIntentPayload &&
            "connectTimeoutMs" in executeIntentPayload
            ? {
                executeIntent: Object.freeze({
                  phase: "execute" as const,
                  operationRef: Object.freeze({ ...executeIntentPayload.operationRef }),
                  attemptRef: Object.freeze({ ...executeIntentPayload.attemptRef }),
                  connectTimeoutMs: executeIntentPayload.connectTimeoutMs,
                  idleTimeoutMs: executeIntentPayload.idleTimeoutMs,
                  totalTimeoutMs: executeIntentPayload.totalTimeoutMs,
                }),
              }
            : {}),
        })
      : undefined;
    return Object.freeze({
      outcome: "resume" as const,
      stage,
      facts: Object.freeze(projected),
      operationRef: Object.freeze({ ...operation.ref }),
      attemptRef: Object.freeze({ kind: "attempt" as const, id: attempt.id, revision: attempt.revision }),
      ...(binding ? { binding } : {}),
      ...(run ? { run } : {}),
    });
  });

  const recordProductFunctionPreparationStage = (
    raw: RecordProductFunctionPreparationStageInput,
  ): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, [
      "operationRef",
      "attemptRef",
      "currentStage",
      "nextStage",
      "fact",
      "stageIdempotencyKey",
    ]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const attRef = attemptRef(snapshotValue(value, "attemptRef"));
    const currentStage = snapshotValue(value, "currentStage");
    const nextStage = snapshotValue(value, "nextStage");
    const fact = snapshotValue(value, "fact");
    const stageIdempotencyKey = snapshotValue(value, "stageIdempotencyKey");
    if (!isIdempotencyKey(stageIdempotencyKey)) invalid();
    const commandId = sha256Digest(TEXT_ENCODER.encode(
      `prologue-operation-command-id-v1\0${namespaceDigest}\0${stageIdempotencyKey}`,
    ));
    return mutate(opRef.id, async (guard, markCommitted) => {
      const current = guard.current;
      if (!current) fail("OPERATION_NOT_FOUND");
      const facts = current.record.commandFacts;
      const attempt = current.record.operation.attempts[0];
      const prior = facts.find((item) => item.commandId === commandId);
      if (prior) {
        if (!prior.changedAttemptRef) fail("RECONCILIATION_REQUIRED");
        const replayBinding: CommandBinding = Object.freeze({
          kind: "record-preparation-stage",
          operationId: opRef.id,
          operationRevision: prior.committedOperationRef.revision - 1,
          targetOperationId: null,
          attemptId: attRef.id,
          attemptRevision: prior.changedAttemptRef.revision - 1,
          payload: Object.freeze({
            currentStage,
            nextStage,
            fact,
          }),
          idempotencyKey: stageIdempotencyKey,
        });
        return replayFromFact(
          current,
          prior,
          "record-preparation-stage",
          commandDigests(namespaceDigest, replayBinding).commandFingerprint,
        );
      }
      let stageFacts = 0;
      for (const item of facts) {
        if (item.kind === "record-preparation-stage") stageFacts += 1;
      }
      const derivedCurrent = stageFacts <= 3 ? PREPARATION_CURRENT_BY_STAGE_FACTS[stageFacts] : undefined;
      const prefixOk = facts.length === 2 + stageFacts &&
        facts[0]?.kind === "prepare-operation" &&
        facts[1]?.kind === "prepare-attempt" &&
        current.record.operation.kind === "product_function" &&
        current.record.operation.state === "running" &&
        current.record.operation.ref.id === opRef.id &&
        current.record.operation.ref.revision === facts.length &&
        current.record.operation.ref.revision === opRef.revision &&
        attempt !== undefined &&
        attempt.state === "prepared" &&
        attempt.ordinal === 1 &&
        attempt.revision === current.record.operation.ref.revision - 1;
      if (!prefixOk || derivedCurrent === undefined) fail("RECONCILIATION_REQUIRED");
      if (currentStage !== derivedCurrent) fail("RECONCILIATION_REQUIRED");
      if (attempt.id !== attRef.id || attempt.revision !== attRef.revision) fail("ATTEMPT_NOT_FOUND");
      const binding: CommandBinding = Object.freeze({
        kind: "record-preparation-stage",
        operationId: opRef.id,
        operationRevision: current.record.operation.ref.revision,
        targetOperationId: null,
        attemptId: attRef.id,
        attemptRevision: attempt.revision,
        payload: Object.freeze({
          currentStage,
          nextStage,
          fact,
        }),
        idempotencyKey: stageIdempotencyKey,
      });
      const digests = commandDigests(namespaceDigest, binding);
      const acceptedClock = sampleClock(current);
      const proposed = proposeProductFunctionPreparationStageV1(Object.freeze({
        record: current.record.operation,
        currentStage,
        nextStage,
        fact,
        nowMs: acceptedClock.wallTimeMs,
      }));
      if (proposed.status !== "ok") invalid();
      if (
        proposed.value.after.ref.revision !== current.record.operation.ref.revision + 1 ||
        proposed.value.after.state !== "running" ||
        proposed.value.attemptRef.revision !== attempt.revision + 1 ||
        proposed.value.preparationStage !== nextStage
      ) {
        fail("RECONCILIATION_REQUIRED");
      }
      const changedAttemptRef = Object.freeze({
        kind: "attempt" as const,
        id: proposed.value.attemptRef.id,
        revision: proposed.value.attemptRef.revision,
      });
      const stageFact: OperationCommandFactV1 = Object.freeze({
        schemaVersion: 1 as const,
        commandId: digests.commandId,
        commandFingerprint: digests.commandFingerprint,
        kind: "record-preparation-stage" as const,
        acceptedClock: Object.freeze({ ...acceptedClock }),
        committedOperationRef: Object.freeze({ ...proposed.value.after.ref }),
        changedAttemptRef,
        payload: Object.freeze({
          currentStage: derivedCurrent,
          nextStage: proposed.value.preparationStage,
          fact: proposed.value.fact,
        }),
      });
      const committed = await guard.commit(Object.freeze({
        schemaVersion: 1 as const,
        operation: proposed.value.after,
        lastAcceptedClock: Object.freeze({ ...acceptedClock }),
        commandFacts: Object.freeze([...facts, stageFact]),
      }));
      markCommitted();
      return receipt(
        "applied",
        "record-preparation-stage",
        digests.commandFingerprint,
        committed.record.operation.ref,
        project(committed.record.operation),
        changedAttemptRef,
      );
    });
  });

  const finalizeProductFunctionPreparation = (
    raw: FinalizeProductFunctionPreparationInput,
  ): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, [
      "operationRef",
      "attemptRef",
      "expectedStage",
      "stageIdempotencyKey",
    ]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const attRef = attemptRef(snapshotValue(value, "attemptRef"));
    const expectedStage = snapshotValue(value, "expectedStage");
    const stageIdempotencyKey = snapshotValue(value, "stageIdempotencyKey");
    if (expectedStage !== "model_resolved" || !isIdempotencyKey(stageIdempotencyKey)) invalid();
    const commandId = sha256Digest(TEXT_ENCODER.encode(
      `prologue-operation-command-id-v1\0${namespaceDigest}\0${stageIdempotencyKey}`,
    ));
    return mutate(opRef.id, async (guard, markCommitted) => {
      const current = guard.current;
      if (!current) fail("OPERATION_NOT_FOUND");
      const facts = current.record.commandFacts;
      const attempt = current.record.operation.attempts[0];
      const prior = facts.find((item) => item.commandId === commandId);
      if (prior) {
        if (!prior.changedAttemptRef) fail("RECONCILIATION_REQUIRED");
        const replayBinding: CommandBinding = Object.freeze({
          kind: "finalize-preparation",
          operationId: opRef.id,
          operationRevision: prior.committedOperationRef.revision - 1,
          targetOperationId: null,
          attemptId: attRef.id,
          attemptRevision: prior.changedAttemptRef.revision - 1,
          payload: Object.freeze({ expectedStage }),
          idempotencyKey: stageIdempotencyKey,
        });
        return replayFromFact(
          current,
          prior,
          "finalize-preparation",
          commandDigests(namespaceDigest, replayBinding).commandFingerprint,
        );
      }
      let stageFacts = 0;
      for (const item of facts) {
        if (item.kind === "record-preparation-stage") stageFacts += 1;
      }
      const prefixOk = facts.length === 6 &&
        stageFacts === 4 &&
        facts[0]?.kind === "prepare-operation" &&
        facts[1]?.kind === "prepare-attempt" &&
        current.record.operation.kind === "product_function" &&
        current.record.operation.state === "running" &&
        current.record.operation.ref.id === opRef.id &&
        current.record.operation.ref.revision === 6 &&
        current.record.operation.ref.revision === opRef.revision &&
        attempt !== undefined &&
        attempt.state === "prepared" &&
        attempt.ordinal === 1 &&
        attempt.revision === 5 &&
        attempt.id === attRef.id;
      if (!prefixOk) fail("RECONCILIATION_REQUIRED");
      if (attempt.revision !== attRef.revision) fail("ATTEMPT_NOT_FOUND");
      const binding: CommandBinding = Object.freeze({
        kind: "finalize-preparation",
        operationId: opRef.id,
        operationRevision: current.record.operation.ref.revision,
        targetOperationId: null,
        attemptId: attRef.id,
        attemptRevision: attempt.revision,
        payload: Object.freeze({ expectedStage }),
        idempotencyKey: stageIdempotencyKey,
      });
      const digests = commandDigests(namespaceDigest, binding);
      const acceptedClock = sampleClock(current);
      const proposed = proposeProductFunctionPreparationFinalizeV1(Object.freeze({
        record: current.record.operation,
        nowMs: acceptedClock.wallTimeMs,
      }));
      if (proposed.status !== "ok") invalid();
      if (
        proposed.value.after.ref.revision !== 7 ||
        proposed.value.after.state !== "running" ||
        proposed.value.attemptRef.revision !== 6 ||
        proposed.value.preparationStage !== "ready"
      ) {
        fail("RECONCILIATION_REQUIRED");
      }
      const changedAttemptRef = Object.freeze({
        kind: "attempt" as const,
        id: proposed.value.attemptRef.id,
        revision: proposed.value.attemptRef.revision,
      });
      const finalizeFact: OperationCommandFactV1 = Object.freeze({
        schemaVersion: 1 as const,
        commandId: digests.commandId,
        commandFingerprint: digests.commandFingerprint,
        kind: "finalize-preparation" as const,
        acceptedClock: Object.freeze({ ...acceptedClock }),
        committedOperationRef: Object.freeze({ ...proposed.value.after.ref }),
        changedAttemptRef,
      });
      const committed = await guard.commit(Object.freeze({
        schemaVersion: 1 as const,
        operation: proposed.value.after,
        lastAcceptedClock: Object.freeze({ ...acceptedClock }),
        commandFacts: Object.freeze([...facts, finalizeFact]),
      }));
      markCommitted();
      return receipt(
        "applied",
        "finalize-preparation",
        digests.commandFingerprint,
        committed.record.operation.ref,
        project(committed.record.operation),
        changedAttemptRef,
      );
    });
  });

  const finalizeProductFunctionPreparationBinding = (
    raw: FinalizeProductFunctionPreparationBindingInput,
  ): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, [
      "operationRef",
      "attemptRef",
      "expectedStage",
      "bindingDigest",
      "preparedFingerprint",
      "stageIdempotencyKey",
    ]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const attRef = attemptRef(snapshotValue(value, "attemptRef"));
    const expectedStage = snapshotValue(value, "expectedStage");
    const bindingDigest = snapshotValue(value, "bindingDigest");
    const preparedFingerprint = snapshotValue(value, "preparedFingerprint");
    const stageIdempotencyKey = snapshotValue(value, "stageIdempotencyKey");
    if (
      expectedStage !== "model_resolved" ||
      !isIdempotencyKey(stageIdempotencyKey) ||
      !isDomainFingerprint(bindingDigest) ||
      !isDomainFingerprint(preparedFingerprint)
    ) {
      invalid();
    }
    const commandId = sha256Digest(TEXT_ENCODER.encode(
      `prologue-operation-command-id-v1\0${namespaceDigest}\0${stageIdempotencyKey}`,
    ));
    const payload = Object.freeze({
      expectedStage,
      bindingDigest,
      preparedFingerprint,
    });
    return mutate(opRef.id, async (guard, markCommitted) => {
      const current = guard.current;
      if (!current) fail("OPERATION_NOT_FOUND");
      const facts = current.record.commandFacts;
      const attempt = current.record.operation.attempts[0];
      const prior = facts.find((item) => item.commandId === commandId);
      if (prior) {
        if (!prior.changedAttemptRef) fail("RECONCILIATION_REQUIRED");
        const replayBinding: CommandBinding = Object.freeze({
          kind: "finalize-preparation",
          operationId: opRef.id,
          operationRevision: prior.committedOperationRef.revision - 1,
          targetOperationId: null,
          attemptId: attRef.id,
          attemptRevision: prior.changedAttemptRef.revision - 1,
          payload,
          idempotencyKey: stageIdempotencyKey,
        });
        return replayFromFact(
          current,
          prior,
          "finalize-preparation",
          commandDigests(namespaceDigest, replayBinding).commandFingerprint,
        );
      }
      let stageFacts = 0;
      for (const item of facts) {
        if (item.kind === "record-preparation-stage") stageFacts += 1;
      }
      const prefixOk = facts.length === 6 &&
        stageFacts === 4 &&
        facts[0]?.kind === "prepare-operation" &&
        facts[1]?.kind === "prepare-attempt" &&
        current.record.operation.kind === "product_function" &&
        current.record.operation.state === "running" &&
        current.record.operation.ref.id === opRef.id &&
        current.record.operation.ref.revision === 6 &&
        current.record.operation.ref.revision === opRef.revision &&
        attempt !== undefined &&
        attempt.state === "prepared" &&
        attempt.ordinal === 1 &&
        attempt.revision === 5 &&
        attempt.id === attRef.id;
      if (!prefixOk) fail("RECONCILIATION_REQUIRED");
      if (attempt.revision !== attRef.revision) fail("ATTEMPT_NOT_FOUND");
      const binding: CommandBinding = Object.freeze({
        kind: "finalize-preparation",
        operationId: opRef.id,
        operationRevision: current.record.operation.ref.revision,
        targetOperationId: null,
        attemptId: attRef.id,
        attemptRevision: attempt.revision,
        payload,
        idempotencyKey: stageIdempotencyKey,
      });
      const digests = commandDigests(namespaceDigest, binding);
      const acceptedClock = sampleClock(current);
      const proposed = proposeProductFunctionPreparationFinalizeV1(Object.freeze({
        record: current.record.operation,
        nowMs: acceptedClock.wallTimeMs,
      }));
      if (proposed.status !== "ok") invalid();
      if (
        proposed.value.after.ref.revision !== 7 ||
        proposed.value.after.state !== "running" ||
        proposed.value.attemptRef.revision !== 6 ||
        proposed.value.preparationStage !== "ready"
      ) {
        fail("RECONCILIATION_REQUIRED");
      }
      const changedAttemptRef = Object.freeze({
        kind: "attempt" as const,
        id: proposed.value.attemptRef.id,
        revision: proposed.value.attemptRef.revision,
      });
      const finalizeFact: OperationCommandFactV1 = Object.freeze({
        schemaVersion: 1 as const,
        commandId: digests.commandId,
        commandFingerprint: digests.commandFingerprint,
        kind: "finalize-preparation" as const,
        acceptedClock: Object.freeze({ ...acceptedClock }),
        committedOperationRef: Object.freeze({ ...proposed.value.after.ref }),
        changedAttemptRef,
        payload,
      });
      const committed = await guard.commit(Object.freeze({
        schemaVersion: 1 as const,
        operation: proposed.value.after,
        lastAcceptedClock: Object.freeze({ ...acceptedClock }),
        commandFacts: Object.freeze([...facts, finalizeFact]),
      }));
      markCommitted();
      return receipt(
        "applied",
        "finalize-preparation",
        digests.commandFingerprint,
        committed.record.operation.ref,
        project(committed.record.operation),
        changedAttemptRef,
      );
    });
  });

  const finalizeProductFunctionPreparationBindingObject = (
    raw: FinalizeProductFunctionPreparationBindingObjectInput,
  ): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, [
      "operationRef",
      "attemptRef",
      "expectedStage",
      "bindingDigest",
      "preparedFingerprint",
      "stageIdempotencyKey",
      "bindingObject",
    ]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const attRef = attemptRef(snapshotValue(value, "attemptRef"));
    const expectedStage = snapshotValue(value, "expectedStage");
    const bindingDigest = snapshotValue(value, "bindingDigest");
    const preparedFingerprint = snapshotValue(value, "preparedFingerprint");
    const stageIdempotencyKey = snapshotValue(value, "stageIdempotencyKey");
    if (
      expectedStage !== "model_resolved" ||
      !isIdempotencyKey(stageIdempotencyKey) ||
      !isDomainFingerprint(bindingDigest) ||
      !isDomainFingerprint(preparedFingerprint)
    ) {
      invalid();
    }
    const bindingObject = copyBindingObject(
      snapshotValue(value, "bindingObject"),
      bindingDigest,
      preparedFingerprint,
    );
    if (bindingObject === undefined) invalid();
    const commandId = sha256Digest(TEXT_ENCODER.encode(
      `prologue-operation-command-id-v1\0${namespaceDigest}\0${stageIdempotencyKey}`,
    ));
    const payload = Object.freeze({
      expectedStage,
      bindingDigest,
      preparedFingerprint,
      bindingObject,
    });
    return mutate(opRef.id, async (guard, markCommitted) => {
      const current = guard.current;
      if (!current) fail("OPERATION_NOT_FOUND");
      const facts = current.record.commandFacts;
      const attempt = current.record.operation.attempts[0];
      const prior = facts.find((item) => item.commandId === commandId);
      if (prior) {
        if (!prior.changedAttemptRef) fail("RECONCILIATION_REQUIRED");
        const replayBinding: CommandBinding = Object.freeze({
          kind: "finalize-preparation",
          operationId: opRef.id,
          operationRevision: prior.committedOperationRef.revision - 1,
          targetOperationId: null,
          attemptId: attRef.id,
          attemptRevision: prior.changedAttemptRef.revision - 1,
          payload,
          idempotencyKey: stageIdempotencyKey,
        });
        return replayFromFact(
          current,
          prior,
          "finalize-preparation",
          commandDigests(namespaceDigest, replayBinding).commandFingerprint,
        );
      }
      let stageFacts = 0;
      for (const item of facts) {
        if (item.kind === "record-preparation-stage") stageFacts += 1;
      }
      const prefixOk = facts.length === 6 &&
        stageFacts === 4 &&
        facts[0]?.kind === "prepare-operation" &&
        facts[1]?.kind === "prepare-attempt" &&
        current.record.operation.kind === "product_function" &&
        current.record.operation.state === "running" &&
        current.record.operation.ref.id === opRef.id &&
        current.record.operation.ref.revision === 6 &&
        current.record.operation.ref.revision === opRef.revision &&
        attempt !== undefined &&
        attempt.state === "prepared" &&
        attempt.ordinal === 1 &&
        attempt.revision === 5 &&
        attempt.id === attRef.id;
      if (!prefixOk) fail("RECONCILIATION_REQUIRED");
      if (attempt.revision !== attRef.revision) fail("ATTEMPT_NOT_FOUND");
      const binding: CommandBinding = Object.freeze({
        kind: "finalize-preparation",
        operationId: opRef.id,
        operationRevision: current.record.operation.ref.revision,
        targetOperationId: null,
        attemptId: attRef.id,
        attemptRevision: attempt.revision,
        payload,
        idempotencyKey: stageIdempotencyKey,
      });
      const digests = commandDigests(namespaceDigest, binding);
      const acceptedClock = sampleClock(current);
      const proposed = proposeProductFunctionPreparationFinalizeV1(Object.freeze({
        record: current.record.operation,
        nowMs: acceptedClock.wallTimeMs,
      }));
      if (proposed.status !== "ok") invalid();
      if (
        proposed.value.after.ref.revision !== 7 ||
        proposed.value.after.state !== "running" ||
        proposed.value.attemptRef.revision !== 6 ||
        proposed.value.preparationStage !== "ready"
      ) {
        fail("RECONCILIATION_REQUIRED");
      }
      const changedAttemptRef = Object.freeze({
        kind: "attempt" as const,
        id: proposed.value.attemptRef.id,
        revision: proposed.value.attemptRef.revision,
      });
      const finalizeFact: OperationCommandFactV1 = Object.freeze({
        schemaVersion: 1 as const,
        commandId: digests.commandId,
        commandFingerprint: digests.commandFingerprint,
        kind: "finalize-preparation" as const,
        acceptedClock: Object.freeze({ ...acceptedClock }),
        committedOperationRef: Object.freeze({ ...proposed.value.after.ref }),
        changedAttemptRef,
        payload,
      });
      const committed = await guard.commit(Object.freeze({
        schemaVersion: 1 as const,
        operation: proposed.value.after,
        lastAcceptedClock: Object.freeze({ ...acceptedClock }),
        commandFacts: Object.freeze([...facts, finalizeFact]),
      }));
      markCommitted();
      return receipt(
        "applied",
        "finalize-preparation",
        digests.commandFingerprint,
        committed.record.operation.ref,
        project(committed.record.operation),
        changedAttemptRef,
      );
    });
  });

  const beginProductFunctionRun = (
    raw: BeginProductFunctionRunInput,
  ): Promise<ProductFunctionRunBeginReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, [
      "schemaVersion",
      "operationRef",
      "commandFingerprint",
      "idempotencyKey",
    ]);
    if (!value) invalid();
    const schemaVersion = snapshotValue(value, "schemaVersion");
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const commandFingerprint = snapshotValue(value, "commandFingerprint");
    const idempotencyKey = snapshotValue(value, "idempotencyKey");
    if (
      schemaVersion !== 1 ||
      !isIdempotencyKey(idempotencyKey) ||
      !isDomainFingerprint(commandFingerprint)
    ) {
      invalid();
    }
    const commandId = sha256Digest(TEXT_ENCODER.encode(
      `prologue-operation-command-id-v1\0${namespaceDigest}\0${idempotencyKey}`,
    ));
    const payload = Object.freeze({
      runCommandFingerprint: commandFingerprint,
    });
    const mutation = await mutate(opRef.id, async (guard, markCommitted) => {
      const current = guard.current;
      if (!current) fail("OPERATION_NOT_FOUND");
      const facts = current.record.commandFacts;
      const attempt = current.record.operation.attempts[0];
      const prior = facts.find((item) => item.commandId === commandId);
      if (prior) {
        if (!prior.changedAttemptRef) fail("RECONCILIATION_REQUIRED");
        const replayBinding: CommandBinding = Object.freeze({
          kind: "begin-product-function-run",
          operationId: opRef.id,
          operationRevision: prior.committedOperationRef.revision - 1,
          targetOperationId: null,
          attemptId: attempt?.id ?? null,
          attemptRevision: prior.changedAttemptRef.revision - 1,
          payload,
          idempotencyKey,
        });
        return replayFromFact(
          current,
          prior,
          "begin-product-function-run",
          commandDigests(namespaceDigest, replayBinding).commandFingerprint,
        );
      }
      const reserved = facts.find((item) => item.kind === "begin-product-function-run");
      if (reserved) fail("FUNCTION_RUN_ALREADY_BOUND");
      const finalizeFact = facts.length === 7 ? facts[6] : undefined;
      const finalizePayload = finalizeFact?.payload;
      const prefixOk = facts.length === 7 &&
        finalizeFact?.kind === "finalize-preparation" &&
        facts[0]?.kind === "prepare-operation" &&
        facts[1]?.kind === "prepare-attempt" &&
        current.record.operation.kind === "product_function" &&
        current.record.operation.state === "running" &&
        current.record.operation.ref.id === opRef.id &&
        current.record.operation.ref.revision === 7 &&
        current.record.operation.ref.revision === opRef.revision &&
        attempt !== undefined &&
        attempt.state === "prepared" &&
        attempt.ordinal === 1 &&
        attempt.revision === 6 &&
        finalizePayload !== undefined &&
        "bindingObject" in finalizePayload &&
        finalizePayload.bindingObject !== undefined;
      if (!prefixOk || !attempt) fail("RECONCILIATION_REQUIRED");
      const binding: CommandBinding = Object.freeze({
        kind: "begin-product-function-run",
        operationId: opRef.id,
        operationRevision: current.record.operation.ref.revision,
        targetOperationId: null,
        attemptId: attempt.id,
        attemptRevision: attempt.revision,
        payload,
        idempotencyKey,
      });
      const digests = commandDigests(namespaceDigest, binding);
      const acceptedClock = sampleClock(current);
      const proposed = proposeProductFunctionPreparationFinalizeV1(Object.freeze({
        record: current.record.operation,
        nowMs: acceptedClock.wallTimeMs,
      }));
      if (proposed.status !== "ok") invalid();
      if (
        proposed.value.after.ref.revision !== 8 ||
        proposed.value.after.state !== "running" ||
        proposed.value.attemptRef.revision !== 7 ||
        proposed.value.after.attempts[0]?.state !== "prepared"
      ) {
        fail("RECONCILIATION_REQUIRED");
      }
      const changedAttemptRef = Object.freeze({
        kind: "attempt" as const,
        id: proposed.value.attemptRef.id,
        revision: proposed.value.attemptRef.revision,
      });
      const runFact: OperationCommandFactV1 = Object.freeze({
        schemaVersion: 1 as const,
        commandId: digests.commandId,
        commandFingerprint: digests.commandFingerprint,
        kind: "begin-product-function-run" as const,
        acceptedClock: Object.freeze({ ...acceptedClock }),
        committedOperationRef: Object.freeze({ ...proposed.value.after.ref }),
        changedAttemptRef,
        payload,
      });
      const committed = await guard.commit(Object.freeze({
        schemaVersion: 1 as const,
        operation: proposed.value.after,
        lastAcceptedClock: Object.freeze({ ...acceptedClock }),
        commandFacts: Object.freeze([...facts, runFact]),
      }));
      markCommitted();
      return receipt(
        "applied",
        "begin-product-function-run",
        digests.commandFingerprint,
        committed.record.operation.ref,
        project(committed.record.operation),
        changedAttemptRef,
      );
    });
    const operationId = mutation.committedOperationRef.id;
    if (mutation.disposition === "applied") {
      runLeases.hold(operationId, commandFingerprint);
      return Object.freeze({
        ...mutation,
        runOutcome: "execute" as const,
      });
    }
    if (runLeases.isHeld(operationId)) {
      return Object.freeze({
        ...mutation,
        runOutcome: "join_running" as const,
      });
    }
    runLeases.hold(operationId, commandFingerprint);
    return Object.freeze({
      ...mutation,
      runOutcome: "resume" as const,
    });
  });

  const releaseProductFunctionRunLease = (
    raw: ReleaseProductFunctionRunLeaseInput,
  ): Promise<ProductFunctionRunLeaseReleaseReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, ["operationRef"]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const current = await repositoryGet(opRef.id);
    if (!current) fail("OPERATION_NOT_FOUND");
    const reserved = current.record.commandFacts.some(
      (item) => item.kind === "begin-product-function-run",
    );
    if (!reserved) fail("RECONCILIATION_REQUIRED");
    runLeases.release(opRef.id);
    return Object.freeze({
      released: true as const,
    });
  });

  const fenceProductFunctionBuilderInvocation = (
    raw: FenceProductFunctionBuilderInvocationInput,
  ): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, [
      "operationRef",
      "expectedStage",
      "fact",
      "stageIdempotencyKey",
    ]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const expectedStage = snapshotValue(value, "expectedStage");
    const stageIdempotencyKey = snapshotValue(value, "stageIdempotencyKey");
    const fact = copyBuilderFenceFact(snapshotValue(value, "fact"));
    if (expectedStage !== "run_reserved" || !isIdempotencyKey(stageIdempotencyKey) || fact === undefined) {
      invalid();
    }
    const commandId = sha256Digest(TEXT_ENCODER.encode(
      `prologue-operation-command-id-v1\0${namespaceDigest}\0${stageIdempotencyKey}`,
    ));
    const payload = Object.freeze({
      expectedStage,
      fact,
    });
    return mutate(opRef.id, async (guard, markCommitted) => {
      const current = guard.current;
      if (!current) fail("OPERATION_NOT_FOUND");
      const facts = current.record.commandFacts;
      const attempt = current.record.operation.attempts[0];
      const prior = facts.find((item) => item.commandId === commandId);
      if (prior) {
        if (!prior.changedAttemptRef) fail("RECONCILIATION_REQUIRED");
        const replayBinding: CommandBinding = Object.freeze({
          kind: "fence-builder-invocation",
          operationId: opRef.id,
          operationRevision: prior.committedOperationRef.revision - 1,
          targetOperationId: null,
          attemptId: attempt?.id ?? null,
          attemptRevision: prior.changedAttemptRef.revision - 1,
          payload,
          idempotencyKey: stageIdempotencyKey,
        });
        return replayFromFact(
          current,
          prior,
          "fence-builder-invocation",
          commandDigests(namespaceDigest, replayBinding).commandFingerprint,
        );
      }
      const already = facts.find((item) => item.kind === "fence-builder-invocation");
      if (already) invalid();
      const prefixOk = facts.length === 8 &&
        facts[7]?.kind === "begin-product-function-run" &&
        facts[6]?.kind === "finalize-preparation" &&
        facts[0]?.kind === "prepare-operation" &&
        facts[1]?.kind === "prepare-attempt" &&
        current.record.operation.kind === "product_function" &&
        current.record.operation.state === "running" &&
        current.record.operation.ref.id === opRef.id &&
        current.record.operation.ref.revision === 8 &&
        current.record.operation.ref.revision === opRef.revision &&
        attempt !== undefined &&
        attempt.state === "prepared" &&
        attempt.ordinal === 1 &&
        attempt.revision === 7;
      if (!prefixOk || !attempt) fail("RECONCILIATION_REQUIRED");
      const binding: CommandBinding = Object.freeze({
        kind: "fence-builder-invocation",
        operationId: opRef.id,
        operationRevision: current.record.operation.ref.revision,
        targetOperationId: null,
        attemptId: attempt.id,
        attemptRevision: attempt.revision,
        payload,
        idempotencyKey: stageIdempotencyKey,
      });
      const digests = commandDigests(namespaceDigest, binding);
      const acceptedClock = sampleClock(current);
      const proposed = proposeProductFunctionPreparationFinalizeV1(Object.freeze({
        record: current.record.operation,
        nowMs: acceptedClock.wallTimeMs,
      }));
      if (proposed.status !== "ok") invalid();
      if (
        proposed.value.after.ref.revision !== 9 ||
        proposed.value.after.state !== "running" ||
        proposed.value.attemptRef.revision !== 8 ||
        proposed.value.after.attempts[0]?.state !== "prepared"
      ) {
        fail("RECONCILIATION_REQUIRED");
      }
      const changedAttemptRef = Object.freeze({
        kind: "attempt" as const,
        id: proposed.value.attemptRef.id,
        revision: proposed.value.attemptRef.revision,
      });
      const fenceFact: OperationCommandFactV1 = Object.freeze({
        schemaVersion: 1 as const,
        commandId: digests.commandId,
        commandFingerprint: digests.commandFingerprint,
        kind: "fence-builder-invocation" as const,
        acceptedClock: Object.freeze({ ...acceptedClock }),
        committedOperationRef: Object.freeze({ ...proposed.value.after.ref }),
        changedAttemptRef,
        payload,
      });
      const committed = await guard.commit(Object.freeze({
        schemaVersion: 1 as const,
        operation: proposed.value.after,
        lastAcceptedClock: Object.freeze({ ...acceptedClock }),
        commandFacts: Object.freeze([...facts, fenceFact]),
      }));
      markCommitted();
      return receipt(
        "applied",
        "fence-builder-invocation",
        digests.commandFingerprint,
        committed.record.operation.ref,
        project(committed.record.operation),
        changedAttemptRef,
      );
    });
  });

  const recordProductFunctionPrompt = (
    raw: RecordProductFunctionPromptInput,
  ): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, [
      "operationRef",
      "expectedStage",
      "resourceRef",
      "contentDigest",
      "messageIntentFingerprint",
      "promptFactDigest",
      "stageIdempotencyKey",
    ]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const expectedStage = snapshotValue(value, "expectedStage");
    const resourceRef = copyExactRefForDomain(snapshotValue(value, "resourceRef"), "result-resource");
    const contentDigest = snapshotValue(value, "contentDigest");
    const messageIntentFingerprint = snapshotValue(value, "messageIntentFingerprint");
    const promptFactDigest = snapshotValue(value, "promptFactDigest");
    const stageIdempotencyKey = snapshotValue(value, "stageIdempotencyKey");
    if (
      expectedStage !== "builder_invocation_fenced" ||
      resourceRef === undefined ||
      !isIdempotencyKey(stageIdempotencyKey) ||
      !isDomainFingerprint(contentDigest) ||
      !isDomainFingerprint(messageIntentFingerprint) ||
      !isDomainFingerprint(promptFactDigest)
    ) {
      invalid();
    }
    const commandId = sha256Digest(TEXT_ENCODER.encode(
      `prologue-operation-command-id-v1\0${namespaceDigest}\0${stageIdempotencyKey}`,
    ));
    const payload = Object.freeze({
      expectedStage,
      resourceRef,
      contentDigest,
      messageIntentFingerprint,
      promptFactDigest,
    });
    return mutate(opRef.id, async (guard, markCommitted) => {
      const current = guard.current;
      if (!current) fail("OPERATION_NOT_FOUND");
      const facts = current.record.commandFacts;
      const attempt = current.record.operation.attempts[0];
      const prior = facts.find((item) => item.commandId === commandId);
      if (prior) {
        if (!prior.changedAttemptRef) fail("RECONCILIATION_REQUIRED");
        const replayBinding: CommandBinding = Object.freeze({
          kind: "record-product-function-prompt",
          operationId: opRef.id,
          operationRevision: prior.committedOperationRef.revision - 1,
          targetOperationId: null,
          attemptId: attempt?.id ?? null,
          attemptRevision: prior.changedAttemptRef.revision - 1,
          payload,
          idempotencyKey: stageIdempotencyKey,
        });
        return replayFromFact(
          current,
          prior,
          "record-product-function-prompt",
          commandDigests(namespaceDigest, replayBinding).commandFingerprint,
        );
      }
      const already = facts.find((item) => item.kind === "record-product-function-prompt");
      if (already) invalid();
      const prefixOk = facts.length === 9 &&
        facts[8]?.kind === "fence-builder-invocation" &&
        facts[7]?.kind === "begin-product-function-run" &&
        facts[6]?.kind === "finalize-preparation" &&
        facts[0]?.kind === "prepare-operation" &&
        facts[1]?.kind === "prepare-attempt" &&
        current.record.operation.kind === "product_function" &&
        current.record.operation.state === "running" &&
        current.record.operation.ref.id === opRef.id &&
        current.record.operation.ref.revision === 9 &&
        current.record.operation.ref.revision === opRef.revision &&
        attempt !== undefined &&
        attempt.state === "prepared" &&
        attempt.ordinal === 1 &&
        attempt.revision === 8;
      if (!prefixOk || !attempt) fail("RECONCILIATION_REQUIRED");
      const binding: CommandBinding = Object.freeze({
        kind: "record-product-function-prompt",
        operationId: opRef.id,
        operationRevision: current.record.operation.ref.revision,
        targetOperationId: null,
        attemptId: attempt.id,
        attemptRevision: attempt.revision,
        payload,
        idempotencyKey: stageIdempotencyKey,
      });
      const digests = commandDigests(namespaceDigest, binding);
      const acceptedClock = sampleClock(current);
      const proposed = proposeProductFunctionPreparationFinalizeV1(Object.freeze({
        record: current.record.operation,
        nowMs: acceptedClock.wallTimeMs,
      }));
      if (proposed.status !== "ok") invalid();
      if (
        proposed.value.after.ref.revision !== 10 ||
        proposed.value.after.state !== "running" ||
        proposed.value.attemptRef.revision !== 9 ||
        proposed.value.after.attempts[0]?.state !== "prepared"
      ) {
        fail("RECONCILIATION_REQUIRED");
      }
      const changedAttemptRef = Object.freeze({
        kind: "attempt" as const,
        id: proposed.value.attemptRef.id,
        revision: proposed.value.attemptRef.revision,
      });
      const promptRecord: OperationCommandFactV1 = Object.freeze({
        schemaVersion: 1 as const,
        commandId: digests.commandId,
        commandFingerprint: digests.commandFingerprint,
        kind: "record-product-function-prompt" as const,
        acceptedClock: Object.freeze({ ...acceptedClock }),
        committedOperationRef: Object.freeze({ ...proposed.value.after.ref }),
        changedAttemptRef,
        payload,
      });
      const committed = await guard.commit(Object.freeze({
        schemaVersion: 1 as const,
        operation: proposed.value.after,
        lastAcceptedClock: Object.freeze({ ...acceptedClock }),
        commandFacts: Object.freeze([...facts, promptRecord]),
      }));
      markCommitted();
      return receipt(
        "applied",
        "record-product-function-prompt",
        digests.commandFingerprint,
        committed.record.operation.ref,
        project(committed.record.operation),
        changedAttemptRef,
      );
    });
  });

  const recordProductFunctionPreparedAttempt = (
    raw: RecordProductFunctionPreparedAttemptInput,
  ): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, [
      "operationRef",
      "expectedStage",
      "disposition",
      "newOperationCount",
      "newAttemptCount",
      "stageIdempotencyKey",
    ]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const expectedStage = snapshotValue(value, "expectedStage");
    const disposition = snapshotValue(value, "disposition");
    const newOperationCount = snapshotValue(value, "newOperationCount");
    const newAttemptCount = snapshotValue(value, "newAttemptCount");
    const stageIdempotencyKey = snapshotValue(value, "stageIdempotencyKey");
    if (
      expectedStage !== "prompt_persisted" ||
      disposition !== "existing_attempt" ||
      newOperationCount !== 0 ||
      newAttemptCount !== 0 ||
      !isIdempotencyKey(stageIdempotencyKey)
    ) {
      invalid();
    }
    const commandId = sha256Digest(TEXT_ENCODER.encode(
      `prologue-operation-command-id-v1\0${namespaceDigest}\0${stageIdempotencyKey}`,
    ));
    const payload = Object.freeze({
      expectedStage: "prompt_persisted" as const,
      disposition: "existing_attempt" as const,
      newOperationCount: 0 as const,
      newAttemptCount: 0 as const,
    });
    return mutate(opRef.id, async (guard, markCommitted) => {
      const current = guard.current;
      if (!current) fail("OPERATION_NOT_FOUND");
      const facts = current.record.commandFacts;
      const attempt = current.record.operation.attempts[0];
      const prior = facts.find((item) => item.commandId === commandId);
      if (prior) {
        if (!prior.changedAttemptRef) fail("RECONCILIATION_REQUIRED");
        const replayBinding: CommandBinding = Object.freeze({
          kind: "record-product-function-prepared-attempt",
          operationId: opRef.id,
          operationRevision: prior.committedOperationRef.revision - 1,
          targetOperationId: null,
          attemptId: attempt?.id ?? null,
          attemptRevision: prior.changedAttemptRef.revision - 1,
          payload,
          idempotencyKey: stageIdempotencyKey,
        });
        return replayFromFact(
          current,
          prior,
          "record-product-function-prepared-attempt",
          commandDigests(namespaceDigest, replayBinding).commandFingerprint,
        );
      }
      const already = facts.find((item) => item.kind === "record-product-function-prepared-attempt");
      if (already) invalid();
      const prefixOk = facts.length === 10 &&
        facts[9]?.kind === "record-product-function-prompt" &&
        facts[8]?.kind === "fence-builder-invocation" &&
        facts[7]?.kind === "begin-product-function-run" &&
        facts[6]?.kind === "finalize-preparation" &&
        facts[0]?.kind === "prepare-operation" &&
        facts[1]?.kind === "prepare-attempt" &&
        current.record.operation.kind === "product_function" &&
        current.record.operation.state === "running" &&
        current.record.operation.ref.id === opRef.id &&
        current.record.operation.ref.revision === 10 &&
        current.record.operation.ref.revision === opRef.revision &&
        attempt !== undefined &&
        attempt.state === "prepared" &&
        attempt.ordinal === 1 &&
        attempt.revision === 9;
      if (!prefixOk || !attempt) fail("RECONCILIATION_REQUIRED");
      const binding: CommandBinding = Object.freeze({
        kind: "record-product-function-prepared-attempt",
        operationId: opRef.id,
        operationRevision: current.record.operation.ref.revision,
        targetOperationId: null,
        attemptId: attempt.id,
        attemptRevision: attempt.revision,
        payload,
        idempotencyKey: stageIdempotencyKey,
      });
      const digests = commandDigests(namespaceDigest, binding);
      const acceptedClock = sampleClock(current);
      const proposed = proposeProductFunctionPreparationFinalizeV1(Object.freeze({
        record: current.record.operation,
        nowMs: acceptedClock.wallTimeMs,
      }));
      if (proposed.status !== "ok") invalid();
      if (
        proposed.value.after.ref.revision !== 11 ||
        proposed.value.after.state !== "running" ||
        proposed.value.attemptRef.revision !== 10 ||
        proposed.value.after.attempts[0]?.state !== "prepared"
      ) {
        fail("RECONCILIATION_REQUIRED");
      }
      const changedAttemptRef = Object.freeze({
        kind: "attempt" as const,
        id: proposed.value.attemptRef.id,
        revision: proposed.value.attemptRef.revision,
      });
      const preparedAttemptRecord: OperationCommandFactV1 = Object.freeze({
        schemaVersion: 1 as const,
        commandId: digests.commandId,
        commandFingerprint: digests.commandFingerprint,
        kind: "record-product-function-prepared-attempt" as const,
        acceptedClock: Object.freeze({ ...acceptedClock }),
        committedOperationRef: Object.freeze({ ...proposed.value.after.ref }),
        changedAttemptRef,
        payload,
      });
      const committed = await guard.commit(Object.freeze({
        schemaVersion: 1 as const,
        operation: proposed.value.after,
        lastAcceptedClock: Object.freeze({ ...acceptedClock }),
        commandFacts: Object.freeze([...facts, preparedAttemptRecord]),
      }));
      markCommitted();
      return receipt(
        "applied",
        "record-product-function-prepared-attempt",
        digests.commandFingerprint,
        committed.record.operation.ref,
        project(committed.record.operation),
        changedAttemptRef,
      );
    });
  });

  const recordProductFunctionPreparedRequest = (
    raw: RecordProductFunctionPreparedRequestInput,
  ): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, [
      "operationRef",
      "expectedStage",
      "requestBodyDigest",
      "providerEffect",
      "stageIdempotencyKey",
    ]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const expectedStage = snapshotValue(value, "expectedStage");
    const requestBodyDigest = snapshotValue(value, "requestBodyDigest");
    const providerEffect = snapshotValue(value, "providerEffect");
    const stageIdempotencyKey = snapshotValue(value, "stageIdempotencyKey");
    if (
      expectedStage !== "prompt_persisted" ||
      providerEffect !== 0 ||
      !isIdempotencyKey(stageIdempotencyKey) ||
      !isDomainFingerprint(requestBodyDigest)
    ) {
      invalid();
    }
    const commandId = sha256Digest(TEXT_ENCODER.encode(
      `prologue-operation-command-id-v1\0${namespaceDigest}\0${stageIdempotencyKey}`,
    ));
    const payload = Object.freeze({
      expectedStage: "prompt_persisted" as const,
      requestBodyDigest,
      providerEffect: 0 as const,
    });
    return mutate(opRef.id, async (guard, markCommitted) => {
      const current = guard.current;
      if (!current) fail("OPERATION_NOT_FOUND");
      const facts = current.record.commandFacts;
      const attempt = current.record.operation.attempts[0];
      const prior = facts.find((item) => item.commandId === commandId);
      if (prior) {
        if (!prior.changedAttemptRef) fail("RECONCILIATION_REQUIRED");
        const replayBinding: CommandBinding = Object.freeze({
          kind: "record-product-function-prepared-request",
          operationId: opRef.id,
          operationRevision: prior.committedOperationRef.revision - 1,
          targetOperationId: null,
          attemptId: attempt?.id ?? null,
          attemptRevision: prior.changedAttemptRef.revision - 1,
          payload,
          idempotencyKey: stageIdempotencyKey,
        });
        return replayFromFact(
          current,
          prior,
          "record-product-function-prepared-request",
          commandDigests(namespaceDigest, replayBinding).commandFingerprint,
        );
      }
      const already = facts.find((item) => item.kind === "record-product-function-prepared-request");
      if (already) invalid();
      const prefixOk = facts.length === 11 &&
        facts[10]?.kind === "record-product-function-prepared-attempt" &&
        facts[9]?.kind === "record-product-function-prompt" &&
        facts[8]?.kind === "fence-builder-invocation" &&
        facts[7]?.kind === "begin-product-function-run" &&
        facts[6]?.kind === "finalize-preparation" &&
        facts[0]?.kind === "prepare-operation" &&
        facts[1]?.kind === "prepare-attempt" &&
        current.record.operation.kind === "product_function" &&
        current.record.operation.state === "running" &&
        current.record.operation.ref.id === opRef.id &&
        current.record.operation.ref.revision === 11 &&
        current.record.operation.ref.revision === opRef.revision &&
        attempt !== undefined &&
        attempt.state === "prepared" &&
        attempt.ordinal === 1 &&
        attempt.revision === 10;
      if (!prefixOk || !attempt) fail("RECONCILIATION_REQUIRED");
      const binding: CommandBinding = Object.freeze({
        kind: "record-product-function-prepared-request",
        operationId: opRef.id,
        operationRevision: current.record.operation.ref.revision,
        targetOperationId: null,
        attemptId: attempt.id,
        attemptRevision: attempt.revision,
        payload,
        idempotencyKey: stageIdempotencyKey,
      });
      const digests = commandDigests(namespaceDigest, binding);
      const acceptedClock = sampleClock(current);
      const proposed = proposeProductFunctionPreparationFinalizeV1(Object.freeze({
        record: current.record.operation,
        nowMs: acceptedClock.wallTimeMs,
      }));
      if (proposed.status !== "ok") invalid();
      if (
        proposed.value.after.ref.revision !== 12 ||
        proposed.value.after.state !== "running" ||
        proposed.value.attemptRef.revision !== 11 ||
        proposed.value.after.attempts[0]?.state !== "prepared"
      ) {
        fail("RECONCILIATION_REQUIRED");
      }
      const changedAttemptRef = Object.freeze({
        kind: "attempt" as const,
        id: proposed.value.attemptRef.id,
        revision: proposed.value.attemptRef.revision,
      });
      const preparedRequestRecord: OperationCommandFactV1 = Object.freeze({
        schemaVersion: 1 as const,
        commandId: digests.commandId,
        commandFingerprint: digests.commandFingerprint,
        kind: "record-product-function-prepared-request" as const,
        acceptedClock: Object.freeze({ ...acceptedClock }),
        committedOperationRef: Object.freeze({ ...proposed.value.after.ref }),
        changedAttemptRef,
        payload,
      });
      const committed = await guard.commit(Object.freeze({
        schemaVersion: 1 as const,
        operation: proposed.value.after,
        lastAcceptedClock: Object.freeze({ ...acceptedClock }),
        commandFacts: Object.freeze([...facts, preparedRequestRecord]),
      }));
      markCommitted();
      return receipt(
        "applied",
        "record-product-function-prepared-request",
        digests.commandFingerprint,
        committed.record.operation.ref,
        project(committed.record.operation),
        changedAttemptRef,
      );
    });
  });

  const recordProductFunctionDispatchPrepare = (
    raw: RecordProductFunctionDispatchPrepareInput,
  ): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, [
      "operationRef",
      "expectedStage",
      "phase",
      "providerEffect",
      "stageIdempotencyKey",
    ]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const expectedStage = snapshotValue(value, "expectedStage");
    const phase = snapshotValue(value, "phase");
    const providerEffect = snapshotValue(value, "providerEffect");
    const stageIdempotencyKey = snapshotValue(value, "stageIdempotencyKey");
    if (
      expectedStage !== "prompt_persisted" ||
      phase !== "prepare" ||
      providerEffect !== 0 ||
      !isIdempotencyKey(stageIdempotencyKey)
    ) {
      invalid();
    }
    const commandId = sha256Digest(TEXT_ENCODER.encode(
      `prologue-operation-command-id-v1\0${namespaceDigest}\0${stageIdempotencyKey}`,
    ));
    const payload = Object.freeze({
      expectedStage: "prompt_persisted" as const,
      phase: "prepare" as const,
      providerEffect: 0 as const,
    });
    return mutate(opRef.id, async (guard, markCommitted) => {
      const current = guard.current;
      if (!current) fail("OPERATION_NOT_FOUND");
      const facts = current.record.commandFacts;
      const attempt = current.record.operation.attempts[0];
      const prior = facts.find((item) => item.commandId === commandId);
      if (prior) {
        if (!prior.changedAttemptRef) fail("RECONCILIATION_REQUIRED");
        const replayBinding: CommandBinding = Object.freeze({
          kind: "record-product-function-dispatch-prepare",
          operationId: opRef.id,
          operationRevision: prior.committedOperationRef.revision - 1,
          targetOperationId: null,
          attemptId: attempt?.id ?? null,
          attemptRevision: prior.changedAttemptRef.revision - 1,
          payload,
          idempotencyKey: stageIdempotencyKey,
        });
        return replayFromFact(
          current,
          prior,
          "record-product-function-dispatch-prepare",
          commandDigests(namespaceDigest, replayBinding).commandFingerprint,
        );
      }
      const already = facts.find((item) => item.kind === "record-product-function-dispatch-prepare");
      if (already) invalid();
      const prefixOk = facts.length === 12 &&
        facts[11]?.kind === "record-product-function-prepared-request" &&
        facts[10]?.kind === "record-product-function-prepared-attempt" &&
        facts[9]?.kind === "record-product-function-prompt" &&
        facts[8]?.kind === "fence-builder-invocation" &&
        facts[7]?.kind === "begin-product-function-run" &&
        facts[6]?.kind === "finalize-preparation" &&
        facts[0]?.kind === "prepare-operation" &&
        facts[1]?.kind === "prepare-attempt" &&
        current.record.operation.kind === "product_function" &&
        current.record.operation.state === "running" &&
        current.record.operation.ref.id === opRef.id &&
        current.record.operation.ref.revision === 12 &&
        current.record.operation.ref.revision === opRef.revision &&
        attempt !== undefined &&
        attempt.state === "prepared" &&
        attempt.ordinal === 1 &&
        attempt.revision === 11;
      if (!prefixOk || !attempt) fail("RECONCILIATION_REQUIRED");
      const binding: CommandBinding = Object.freeze({
        kind: "record-product-function-dispatch-prepare",
        operationId: opRef.id,
        operationRevision: current.record.operation.ref.revision,
        targetOperationId: null,
        attemptId: attempt.id,
        attemptRevision: attempt.revision,
        payload,
        idempotencyKey: stageIdempotencyKey,
      });
      const digests = commandDigests(namespaceDigest, binding);
      const acceptedClock = sampleClock(current);
      const proposed = proposeProductFunctionPreparationFinalizeV1(Object.freeze({
        record: current.record.operation,
        nowMs: acceptedClock.wallTimeMs,
      }));
      if (proposed.status !== "ok") invalid();
      if (
        proposed.value.after.ref.revision !== 13 ||
        proposed.value.after.state !== "running" ||
        proposed.value.attemptRef.revision !== 12 ||
        proposed.value.after.attempts[0]?.state !== "prepared"
      ) {
        fail("RECONCILIATION_REQUIRED");
      }
      const changedAttemptRef = Object.freeze({
        kind: "attempt" as const,
        id: proposed.value.attemptRef.id,
        revision: proposed.value.attemptRef.revision,
      });
      const dispatchPrepareRecord: OperationCommandFactV1 = Object.freeze({
        schemaVersion: 1 as const,
        commandId: digests.commandId,
        commandFingerprint: digests.commandFingerprint,
        kind: "record-product-function-dispatch-prepare" as const,
        acceptedClock: Object.freeze({ ...acceptedClock }),
        committedOperationRef: Object.freeze({ ...proposed.value.after.ref }),
        changedAttemptRef,
        payload,
      });
      const committed = await guard.commit(Object.freeze({
        schemaVersion: 1 as const,
        operation: proposed.value.after,
        lastAcceptedClock: Object.freeze({ ...acceptedClock }),
        commandFacts: Object.freeze([...facts, dispatchPrepareRecord]),
      }));
      markCommitted();
      return receipt(
        "applied",
        "record-product-function-dispatch-prepare",
        digests.commandFingerprint,
        committed.record.operation.ref,
        project(committed.record.operation),
        changedAttemptRef,
      );
    });
  });

  const recordProductFunctionDispatchRoute = (
    raw: RecordProductFunctionDispatchRouteInput,
  ): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, [
      "operationRef",
      "expectedStage",
      "routeKey",
      "providerEffect",
      "stageIdempotencyKey",
    ]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const expectedStage = snapshotValue(value, "expectedStage");
    const routeKey = snapshotValue(value, "routeKey");
    const providerEffect = snapshotValue(value, "providerEffect");
    const stageIdempotencyKey = snapshotValue(value, "stageIdempotencyKey");
    if (
      expectedStage !== "prompt_persisted" ||
      (routeKey !== "openai.chat-completions.v1" && routeKey !== "anthropic.messages.v1") ||
      providerEffect !== 0 ||
      !isIdempotencyKey(stageIdempotencyKey)
    ) {
      invalid();
    }
    const commandId = sha256Digest(TEXT_ENCODER.encode(
      `prologue-operation-command-id-v1\0${namespaceDigest}\0${stageIdempotencyKey}`,
    ));
    const payload = Object.freeze({
      expectedStage: "prompt_persisted" as const,
      routeKey: routeKey as "openai.chat-completions.v1" | "anthropic.messages.v1",
      providerEffect: 0 as const,
    });
    return mutate(opRef.id, async (guard, markCommitted) => {
      const current = guard.current;
      if (!current) fail("OPERATION_NOT_FOUND");
      const facts = current.record.commandFacts;
      const attempt = current.record.operation.attempts[0];
      const prior = facts.find((item) => item.commandId === commandId);
      if (prior) {
        if (!prior.changedAttemptRef) fail("RECONCILIATION_REQUIRED");
        const replayBinding: CommandBinding = Object.freeze({
          kind: "record-product-function-dispatch-route",
          operationId: opRef.id,
          operationRevision: prior.committedOperationRef.revision - 1,
          targetOperationId: null,
          attemptId: attempt?.id ?? null,
          attemptRevision: prior.changedAttemptRef.revision - 1,
          payload,
          idempotencyKey: stageIdempotencyKey,
        });
        return replayFromFact(
          current,
          prior,
          "record-product-function-dispatch-route",
          commandDigests(namespaceDigest, replayBinding).commandFingerprint,
        );
      }
      const already = facts.find((item) => item.kind === "record-product-function-dispatch-route");
      if (already) invalid();
      const prefixOk = facts.length === 13 &&
        facts[12]?.kind === "record-product-function-dispatch-prepare" &&
        facts[11]?.kind === "record-product-function-prepared-request" &&
        facts[10]?.kind === "record-product-function-prepared-attempt" &&
        facts[9]?.kind === "record-product-function-prompt" &&
        facts[8]?.kind === "fence-builder-invocation" &&
        facts[7]?.kind === "begin-product-function-run" &&
        facts[6]?.kind === "finalize-preparation" &&
        facts[0]?.kind === "prepare-operation" &&
        facts[1]?.kind === "prepare-attempt" &&
        current.record.operation.kind === "product_function" &&
        current.record.operation.state === "running" &&
        current.record.operation.ref.id === opRef.id &&
        current.record.operation.ref.revision === 13 &&
        current.record.operation.ref.revision === opRef.revision &&
        attempt !== undefined &&
        attempt.state === "prepared" &&
        attempt.ordinal === 1 &&
        attempt.revision === 12;
      if (!prefixOk || !attempt) fail("RECONCILIATION_REQUIRED");
      const binding: CommandBinding = Object.freeze({
        kind: "record-product-function-dispatch-route",
        operationId: opRef.id,
        operationRevision: current.record.operation.ref.revision,
        targetOperationId: null,
        attemptId: attempt.id,
        attemptRevision: attempt.revision,
        payload,
        idempotencyKey: stageIdempotencyKey,
      });
      const digests = commandDigests(namespaceDigest, binding);
      const acceptedClock = sampleClock(current);
      const proposed = proposeProductFunctionPreparationFinalizeV1(Object.freeze({
        record: current.record.operation,
        nowMs: acceptedClock.wallTimeMs,
      }));
      if (proposed.status !== "ok") invalid();
      if (
        proposed.value.after.ref.revision !== 14 ||
        proposed.value.after.state !== "running" ||
        proposed.value.attemptRef.revision !== 13 ||
        proposed.value.after.attempts[0]?.state !== "prepared"
      ) {
        fail("RECONCILIATION_REQUIRED");
      }
      const changedAttemptRef = Object.freeze({
        kind: "attempt" as const,
        id: proposed.value.attemptRef.id,
        revision: proposed.value.attemptRef.revision,
      });
      const dispatchRouteRecord: OperationCommandFactV1 = Object.freeze({
        schemaVersion: 1 as const,
        commandId: digests.commandId,
        commandFingerprint: digests.commandFingerprint,
        kind: "record-product-function-dispatch-route" as const,
        acceptedClock: Object.freeze({ ...acceptedClock }),
        committedOperationRef: Object.freeze({ ...proposed.value.after.ref }),
        changedAttemptRef,
        payload,
      });
      const committed = await guard.commit(Object.freeze({
        schemaVersion: 1 as const,
        operation: proposed.value.after,
        lastAcceptedClock: Object.freeze({ ...acceptedClock }),
        commandFacts: Object.freeze([...facts, dispatchRouteRecord]),
      }));
      markCommitted();
      return receipt(
        "applied",
        "record-product-function-dispatch-route",
        digests.commandFingerprint,
        committed.record.operation.ref,
        project(committed.record.operation),
        changedAttemptRef,
      );
    });
  });

  const recordProductFunctionDispatchAuth = (
    raw: RecordProductFunctionDispatchAuthInput,
  ): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, [
      "operationRef",
      "expectedStage",
      "method",
      "authScheme",
      "providerEffect",
      "stageIdempotencyKey",
    ]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const expectedStage = snapshotValue(value, "expectedStage");
    const method = snapshotValue(value, "method");
    const authScheme = snapshotValue(value, "authScheme");
    const providerEffect = snapshotValue(value, "providerEffect");
    const stageIdempotencyKey = snapshotValue(value, "stageIdempotencyKey");
    if (
      expectedStage !== "prompt_persisted" ||
      method !== "POST" ||
      (authScheme !== "bearer" && authScheme !== "x-api-key") ||
      providerEffect !== 0 ||
      !isIdempotencyKey(stageIdempotencyKey)
    ) {
      invalid();
    }
    const commandId = sha256Digest(TEXT_ENCODER.encode(
      `prologue-operation-command-id-v1\0${namespaceDigest}\0${stageIdempotencyKey}`,
    ));
    const payload = Object.freeze({
      expectedStage: "prompt_persisted" as const,
      method: "POST" as const,
      authScheme: authScheme as "bearer" | "x-api-key",
      providerEffect: 0 as const,
    });
    return mutate(opRef.id, async (guard, markCommitted) => {
      const current = guard.current;
      if (!current) fail("OPERATION_NOT_FOUND");
      const facts = current.record.commandFacts;
      const attempt = current.record.operation.attempts[0];
      const prior = facts.find((item) => item.commandId === commandId);
      if (prior) {
        if (!prior.changedAttemptRef) fail("RECONCILIATION_REQUIRED");
        const replayBinding: CommandBinding = Object.freeze({
          kind: "record-product-function-dispatch-auth",
          operationId: opRef.id,
          operationRevision: prior.committedOperationRef.revision - 1,
          targetOperationId: null,
          attemptId: attempt?.id ?? null,
          attemptRevision: prior.changedAttemptRef.revision - 1,
          payload,
          idempotencyKey: stageIdempotencyKey,
        });
        return replayFromFact(
          current,
          prior,
          "record-product-function-dispatch-auth",
          commandDigests(namespaceDigest, replayBinding).commandFingerprint,
        );
      }
      const already = facts.find((item) => item.kind === "record-product-function-dispatch-auth");
      if (already) invalid();
      const prefixOk = facts.length === 14 &&
        facts[13]?.kind === "record-product-function-dispatch-route" &&
        facts[12]?.kind === "record-product-function-dispatch-prepare" &&
        facts[11]?.kind === "record-product-function-prepared-request" &&
        facts[10]?.kind === "record-product-function-prepared-attempt" &&
        facts[9]?.kind === "record-product-function-prompt" &&
        facts[8]?.kind === "fence-builder-invocation" &&
        facts[7]?.kind === "begin-product-function-run" &&
        facts[6]?.kind === "finalize-preparation" &&
        facts[0]?.kind === "prepare-operation" &&
        facts[1]?.kind === "prepare-attempt" &&
        current.record.operation.kind === "product_function" &&
        current.record.operation.state === "running" &&
        current.record.operation.ref.id === opRef.id &&
        current.record.operation.ref.revision === 14 &&
        current.record.operation.ref.revision === opRef.revision &&
        attempt !== undefined &&
        attempt.state === "prepared" &&
        attempt.ordinal === 1 &&
        attempt.revision === 13;
      if (!prefixOk || !attempt) fail("RECONCILIATION_REQUIRED");
      const binding: CommandBinding = Object.freeze({
        kind: "record-product-function-dispatch-auth",
        operationId: opRef.id,
        operationRevision: current.record.operation.ref.revision,
        targetOperationId: null,
        attemptId: attempt.id,
        attemptRevision: attempt.revision,
        payload,
        idempotencyKey: stageIdempotencyKey,
      });
      const digests = commandDigests(namespaceDigest, binding);
      const acceptedClock = sampleClock(current);
      const proposed = proposeProductFunctionPreparationFinalizeV1(Object.freeze({
        record: current.record.operation,
        nowMs: acceptedClock.wallTimeMs,
      }));
      if (proposed.status !== "ok") invalid();
      if (
        proposed.value.after.ref.revision !== 15 ||
        proposed.value.after.state !== "running" ||
        proposed.value.attemptRef.revision !== 14 ||
        proposed.value.after.attempts[0]?.state !== "prepared"
      ) {
        fail("RECONCILIATION_REQUIRED");
      }
      const changedAttemptRef = Object.freeze({
        kind: "attempt" as const,
        id: proposed.value.attemptRef.id,
        revision: proposed.value.attemptRef.revision,
      });
      const dispatchAuthRecord: OperationCommandFactV1 = Object.freeze({
        schemaVersion: 1 as const,
        commandId: digests.commandId,
        commandFingerprint: digests.commandFingerprint,
        kind: "record-product-function-dispatch-auth" as const,
        acceptedClock: Object.freeze({ ...acceptedClock }),
        committedOperationRef: Object.freeze({ ...proposed.value.after.ref }),
        changedAttemptRef,
        payload,
      });
      const committed = await guard.commit(Object.freeze({
        schemaVersion: 1 as const,
        operation: proposed.value.after,
        lastAcceptedClock: Object.freeze({ ...acceptedClock }),
        commandFacts: Object.freeze([...facts, dispatchAuthRecord]),
      }));
      markCommitted();
      return receipt(
        "applied",
        "record-product-function-dispatch-auth",
        digests.commandFingerprint,
        committed.record.operation.ref,
        project(committed.record.operation),
        changedAttemptRef,
      );
    });
  });

  const recordProductFunctionDispatchHeader = (
    raw: RecordProductFunctionDispatchHeaderInput,
  ): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, [
      "operationRef",
      "expectedStage",
      "headerName",
      "headerValue",
      "providerEffect",
      "stageIdempotencyKey",
    ]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const expectedStage = snapshotValue(value, "expectedStage");
    const headerName = snapshotValue(value, "headerName");
    const headerValue = snapshotValue(value, "headerValue");
    const providerEffect = snapshotValue(value, "providerEffect");
    const stageIdempotencyKey = snapshotValue(value, "stageIdempotencyKey");
    if (
      expectedStage !== "prompt_persisted" ||
      headerName !== "content-type" ||
      headerValue !== "application/json" ||
      providerEffect !== 0 ||
      !isIdempotencyKey(stageIdempotencyKey)
    ) {
      invalid();
    }
    const commandId = sha256Digest(TEXT_ENCODER.encode(
      `prologue-operation-command-id-v1\0${namespaceDigest}\0${stageIdempotencyKey}`,
    ));
    const payload = Object.freeze({
      expectedStage: "prompt_persisted" as const,
      headerName: "content-type" as const,
      headerValue: "application/json" as const,
      providerEffect: 0 as const,
    });
    return mutate(opRef.id, async (guard, markCommitted) => {
      const current = guard.current;
      if (!current) fail("OPERATION_NOT_FOUND");
      const facts = current.record.commandFacts;
      const attempt = current.record.operation.attempts[0];
      const prior = facts.find((item) => item.commandId === commandId);
      if (prior) {
        if (!prior.changedAttemptRef) fail("RECONCILIATION_REQUIRED");
        const replayBinding: CommandBinding = Object.freeze({
          kind: "record-product-function-dispatch-header",
          operationId: opRef.id,
          operationRevision: prior.committedOperationRef.revision - 1,
          targetOperationId: null,
          attemptId: attempt?.id ?? null,
          attemptRevision: prior.changedAttemptRef.revision - 1,
          payload,
          idempotencyKey: stageIdempotencyKey,
        });
        return replayFromFact(
          current,
          prior,
          "record-product-function-dispatch-header",
          commandDigests(namespaceDigest, replayBinding).commandFingerprint,
        );
      }
      const already = facts.find((item) => item.kind === "record-product-function-dispatch-header");
      if (already) invalid();
      const prefixOk = facts.length === 15 &&
        facts[14]?.kind === "record-product-function-dispatch-auth" &&
        facts[13]?.kind === "record-product-function-dispatch-route" &&
        facts[12]?.kind === "record-product-function-dispatch-prepare" &&
        facts[11]?.kind === "record-product-function-prepared-request" &&
        facts[10]?.kind === "record-product-function-prepared-attempt" &&
        facts[9]?.kind === "record-product-function-prompt" &&
        facts[8]?.kind === "fence-builder-invocation" &&
        facts[7]?.kind === "begin-product-function-run" &&
        facts[6]?.kind === "finalize-preparation" &&
        facts[0]?.kind === "prepare-operation" &&
        facts[1]?.kind === "prepare-attempt" &&
        current.record.operation.kind === "product_function" &&
        current.record.operation.state === "running" &&
        current.record.operation.ref.id === opRef.id &&
        current.record.operation.ref.revision === 15 &&
        current.record.operation.ref.revision === opRef.revision &&
        attempt !== undefined &&
        attempt.state === "prepared" &&
        attempt.ordinal === 1 &&
        attempt.revision === 14;
      if (!prefixOk || !attempt) fail("RECONCILIATION_REQUIRED");
      const binding: CommandBinding = Object.freeze({
        kind: "record-product-function-dispatch-header",
        operationId: opRef.id,
        operationRevision: current.record.operation.ref.revision,
        targetOperationId: null,
        attemptId: attempt.id,
        attemptRevision: attempt.revision,
        payload,
        idempotencyKey: stageIdempotencyKey,
      });
      const digests = commandDigests(namespaceDigest, binding);
      const acceptedClock = sampleClock(current);
      const proposed = proposeProductFunctionPreparationFinalizeV1(Object.freeze({
        record: current.record.operation,
        nowMs: acceptedClock.wallTimeMs,
      }));
      if (proposed.status !== "ok") invalid();
      if (
        proposed.value.after.ref.revision !== 16 ||
        proposed.value.after.state !== "running" ||
        proposed.value.attemptRef.revision !== 15 ||
        proposed.value.after.attempts[0]?.state !== "prepared"
      ) {
        fail("RECONCILIATION_REQUIRED");
      }
      const changedAttemptRef = Object.freeze({
        kind: "attempt" as const,
        id: proposed.value.attemptRef.id,
        revision: proposed.value.attemptRef.revision,
      });
      const dispatchHeaderRecord: OperationCommandFactV1 = Object.freeze({
        schemaVersion: 1 as const,
        commandId: digests.commandId,
        commandFingerprint: digests.commandFingerprint,
        kind: "record-product-function-dispatch-header" as const,
        acceptedClock: Object.freeze({ ...acceptedClock }),
        committedOperationRef: Object.freeze({ ...proposed.value.after.ref }),
        changedAttemptRef,
        payload,
      });
      const committed = await guard.commit(Object.freeze({
        schemaVersion: 1 as const,
        operation: proposed.value.after,
        lastAcceptedClock: Object.freeze({ ...acceptedClock }),
        commandFacts: Object.freeze([...facts, dispatchHeaderRecord]),
      }));
      markCommitted();
      return receipt(
        "applied",
        "record-product-function-dispatch-header",
        digests.commandFingerprint,
        committed.record.operation.ref,
        project(committed.record.operation),
        changedAttemptRef,
      );
    });
  });

  const recordProductFunctionDispatchProfile = (
    raw: RecordProductFunctionDispatchProfileInput,
  ): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, [
      "operationRef",
      "expectedStage",
      "routeKey",
      "authScheme",
      "providerEffect",
      "stageIdempotencyKey",
    ]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const expectedStage = snapshotValue(value, "expectedStage");
    const routeKey = snapshotValue(value, "routeKey");
    const authScheme = snapshotValue(value, "authScheme");
    const providerEffect = snapshotValue(value, "providerEffect");
    const stageIdempotencyKey = snapshotValue(value, "stageIdempotencyKey");
    if (
      expectedStage !== "prompt_persisted" ||
      (routeKey !== "openai.chat-completions.v1" && routeKey !== "anthropic.messages.v1") ||
      (authScheme !== "bearer" && authScheme !== "x-api-key") ||
      providerEffect !== 0 ||
      !isIdempotencyKey(stageIdempotencyKey)
    ) {
      invalid();
    }
    const commandId = sha256Digest(TEXT_ENCODER.encode(
      `prologue-operation-command-id-v1\0${namespaceDigest}\0${stageIdempotencyKey}`,
    ));
    const payload = Object.freeze({
      expectedStage: "prompt_persisted" as const,
      phase: "prepare" as const,
      routeKey,
      method: "POST" as const,
      authScheme,
      headerName: "content-type" as const,
      headerValue: "application/json" as const,
      providerEffect: 0 as const,
    });
    return mutate(opRef.id, async (guard, markCommitted) => {
      const current = guard.current;
      if (!current) fail("OPERATION_NOT_FOUND");
      const facts = current.record.commandFacts;
      const attempt = current.record.operation.attempts[0];
      const prior = facts.find((item) => item.commandId === commandId);
      if (prior) {
        if (!prior.changedAttemptRef) fail("RECONCILIATION_REQUIRED");
        const replayBinding: CommandBinding = Object.freeze({
          kind: "record-product-function-dispatch-profile",
          operationId: opRef.id,
          operationRevision: prior.committedOperationRef.revision - 1,
          targetOperationId: null,
          attemptId: attempt?.id ?? null,
          attemptRevision: prior.changedAttemptRef.revision - 1,
          payload,
          idempotencyKey: stageIdempotencyKey,
        });
        return replayFromFact(
          current,
          prior,
          "record-product-function-dispatch-profile",
          commandDigests(namespaceDigest, replayBinding).commandFingerprint,
        );
      }
      const already = facts.find((item) => item.kind === "record-product-function-dispatch-profile");
      if (already) invalid();
      const routePayload = facts[13]?.payload;
      const authPayload = facts[14]?.payload;
      const prefixOk = facts.length === 16 &&
        facts[15]?.kind === "record-product-function-dispatch-header" &&
        facts[14]?.kind === "record-product-function-dispatch-auth" &&
        facts[13]?.kind === "record-product-function-dispatch-route" &&
        facts[12]?.kind === "record-product-function-dispatch-prepare" &&
        facts[11]?.kind === "record-product-function-prepared-request" &&
        facts[10]?.kind === "record-product-function-prepared-attempt" &&
        facts[9]?.kind === "record-product-function-prompt" &&
        facts[8]?.kind === "fence-builder-invocation" &&
        facts[7]?.kind === "begin-product-function-run" &&
        facts[6]?.kind === "finalize-preparation" &&
        facts[0]?.kind === "prepare-operation" &&
        facts[1]?.kind === "prepare-attempt" &&
        current.record.operation.kind === "product_function" &&
        current.record.operation.state === "running" &&
        current.record.operation.ref.id === opRef.id &&
        current.record.operation.ref.revision === 16 &&
        current.record.operation.ref.revision === opRef.revision &&
        attempt !== undefined &&
        attempt.state === "prepared" &&
        attempt.ordinal === 1 &&
        attempt.revision === 15 &&
        routePayload !== undefined &&
        "routeKey" in routePayload &&
        routePayload.routeKey === routeKey &&
        authPayload !== undefined &&
        "authScheme" in authPayload &&
        authPayload.authScheme === authScheme;
      if (!prefixOk || !attempt) fail("RECONCILIATION_REQUIRED");
      const binding: CommandBinding = Object.freeze({
        kind: "record-product-function-dispatch-profile",
        operationId: opRef.id,
        operationRevision: current.record.operation.ref.revision,
        targetOperationId: null,
        attemptId: attempt.id,
        attemptRevision: attempt.revision,
        payload,
        idempotencyKey: stageIdempotencyKey,
      });
      const digests = commandDigests(namespaceDigest, binding);
      const acceptedClock = sampleClock(current);
      const proposed = proposeProductFunctionPreparationFinalizeV1(Object.freeze({
        record: current.record.operation,
        nowMs: acceptedClock.wallTimeMs,
      }));
      if (proposed.status !== "ok") invalid();
      if (
        proposed.value.after.ref.revision !== 17 ||
        proposed.value.after.state !== "running" ||
        proposed.value.attemptRef.revision !== 16 ||
        proposed.value.after.attempts[0]?.state !== "prepared"
      ) {
        fail("RECONCILIATION_REQUIRED");
      }
      const changedAttemptRef = Object.freeze({
        kind: "attempt" as const,
        id: proposed.value.attemptRef.id,
        revision: proposed.value.attemptRef.revision,
      });
      const dispatchProfileRecord: OperationCommandFactV1 = Object.freeze({
        schemaVersion: 1 as const,
        commandId: digests.commandId,
        commandFingerprint: digests.commandFingerprint,
        kind: "record-product-function-dispatch-profile" as const,
        acceptedClock: Object.freeze({ ...acceptedClock }),
        committedOperationRef: Object.freeze({ ...proposed.value.after.ref }),
        changedAttemptRef,
        payload,
      });
      const committed = await guard.commit(Object.freeze({
        schemaVersion: 1 as const,
        operation: proposed.value.after,
        lastAcceptedClock: Object.freeze({ ...acceptedClock }),
        commandFacts: Object.freeze([...facts, dispatchProfileRecord]),
      }));
      markCommitted();
      return receipt(
        "applied",
        "record-product-function-dispatch-profile",
        digests.commandFingerprint,
        committed.record.operation.ref,
        project(committed.record.operation),
        changedAttemptRef,
      );
    });
  });

  const recordProductFunctionExecuteIntent = (
    raw: RecordProductFunctionExecuteIntentInput,
  ): Promise<OperationMutationReceipt> => normalize(async () => {
    const value = readClosedDataObject(raw, [
      "operationRef",
      "expectedStage",
      "attemptRef",
      "connectTimeoutMs",
      "idleTimeoutMs",
      "totalTimeoutMs",
      "stageIdempotencyKey",
    ]);
    if (!value) invalid();
    const opRef = operationRef(snapshotValue(value, "operationRef"));
    const expectedStage = snapshotValue(value, "expectedStage");
    const attRef = attemptRef(snapshotValue(value, "attemptRef"));
    const connectTimeoutMs = snapshotValue(value, "connectTimeoutMs");
    const idleTimeoutMs = snapshotValue(value, "idleTimeoutMs");
    const totalTimeoutMs = snapshotValue(value, "totalTimeoutMs");
    const stageIdempotencyKey = snapshotValue(value, "stageIdempotencyKey");
    if (
      expectedStage !== "prompt_persisted" ||
      !isIdempotencyKey(stageIdempotencyKey) ||
      typeof connectTimeoutMs !== "number" ||
      typeof idleTimeoutMs !== "number" ||
      typeof totalTimeoutMs !== "number" ||
      !Number.isInteger(connectTimeoutMs) ||
      !Number.isInteger(idleTimeoutMs) ||
      !Number.isInteger(totalTimeoutMs) ||
      !Number.isSafeInteger(connectTimeoutMs) ||
      !Number.isSafeInteger(idleTimeoutMs) ||
      !Number.isSafeInteger(totalTimeoutMs) ||
      Object.is(connectTimeoutMs, -0) ||
      Object.is(idleTimeoutMs, -0) ||
      Object.is(totalTimeoutMs, -0) ||
      connectTimeoutMs < 100 ||
      connectTimeoutMs > 120000 ||
      idleTimeoutMs < 100 ||
      idleTimeoutMs > 300000 ||
      totalTimeoutMs < 100 ||
      totalTimeoutMs > 1800000 ||
      connectTimeoutMs > totalTimeoutMs ||
      idleTimeoutMs > totalTimeoutMs
    ) {
      invalid();
    }
    const commandId = sha256Digest(TEXT_ENCODER.encode(
      `prologue-operation-command-id-v1\0${namespaceDigest}\0${stageIdempotencyKey}`,
    ));
    const payload = Object.freeze({
      expectedStage: "prompt_persisted" as const,
      phase: "execute" as const,
      operationRef: Object.freeze({ ...opRef }),
      attemptRef: Object.freeze({ ...attRef }),
      connectTimeoutMs,
      idleTimeoutMs,
      totalTimeoutMs,
    });
    return mutate(opRef.id, async (guard, markCommitted) => {
      const current = guard.current;
      if (!current) fail("OPERATION_NOT_FOUND");
      const facts = current.record.commandFacts;
      const attempt = current.record.operation.attempts[0];
      const prior = facts.find((item) => item.commandId === commandId);
      if (prior) {
        if (!prior.changedAttemptRef) fail("RECONCILIATION_REQUIRED");
        const replayBinding: CommandBinding = Object.freeze({
          kind: "record-product-function-execute-intent",
          operationId: opRef.id,
          operationRevision: prior.committedOperationRef.revision - 1,
          targetOperationId: null,
          attemptId: attempt?.id ?? null,
          attemptRevision: prior.changedAttemptRef.revision - 1,
          payload,
          idempotencyKey: stageIdempotencyKey,
        });
        return replayFromFact(
          current,
          prior,
          "record-product-function-execute-intent",
          commandDigests(namespaceDigest, replayBinding).commandFingerprint,
        );
      }
      const already = facts.find((item) => item.kind === "record-product-function-execute-intent");
      if (already) invalid();
      const prefixOk = facts.length === 17 &&
        facts[16]?.kind === "record-product-function-dispatch-profile" &&
        facts[15]?.kind === "record-product-function-dispatch-header" &&
        facts[14]?.kind === "record-product-function-dispatch-auth" &&
        facts[13]?.kind === "record-product-function-dispatch-route" &&
        facts[12]?.kind === "record-product-function-dispatch-prepare" &&
        facts[11]?.kind === "record-product-function-prepared-request" &&
        facts[10]?.kind === "record-product-function-prepared-attempt" &&
        facts[9]?.kind === "record-product-function-prompt" &&
        facts[8]?.kind === "fence-builder-invocation" &&
        facts[7]?.kind === "begin-product-function-run" &&
        facts[6]?.kind === "finalize-preparation" &&
        facts[0]?.kind === "prepare-operation" &&
        facts[1]?.kind === "prepare-attempt" &&
        current.record.operation.kind === "product_function" &&
        current.record.operation.state === "running" &&
        current.record.operation.ref.id === opRef.id &&
        current.record.operation.ref.revision === 17 &&
        current.record.operation.ref.revision === opRef.revision &&
        attempt !== undefined &&
        attempt.state === "prepared" &&
        attempt.ordinal === 1 &&
        attempt.revision === 16;
      if (!prefixOk || !attempt) fail("RECONCILIATION_REQUIRED");
      if (attempt.id !== attRef.id || attempt.revision !== attRef.revision) invalid();
      const binding: CommandBinding = Object.freeze({
        kind: "record-product-function-execute-intent",
        operationId: opRef.id,
        operationRevision: current.record.operation.ref.revision,
        targetOperationId: null,
        attemptId: attempt.id,
        attemptRevision: attempt.revision,
        payload,
        idempotencyKey: stageIdempotencyKey,
      });
      const digests = commandDigests(namespaceDigest, binding);
      const acceptedClock = sampleClock(current);
      const proposed = proposeProductFunctionPreparationFinalizeV1(Object.freeze({
        record: current.record.operation,
        nowMs: acceptedClock.wallTimeMs,
      }));
      if (proposed.status !== "ok") invalid();
      if (
        proposed.value.after.ref.revision !== 18 ||
        proposed.value.after.state !== "running" ||
        proposed.value.attemptRef.revision !== 17 ||
        proposed.value.after.attempts[0]?.state !== "prepared"
      ) {
        fail("RECONCILIATION_REQUIRED");
      }
      const changedAttemptRef = Object.freeze({
        kind: "attempt" as const,
        id: proposed.value.attemptRef.id,
        revision: proposed.value.attemptRef.revision,
      });
      const executeIntentRecord: OperationCommandFactV1 = Object.freeze({
        schemaVersion: 1 as const,
        commandId: digests.commandId,
        commandFingerprint: digests.commandFingerprint,
        kind: "record-product-function-execute-intent" as const,
        acceptedClock: Object.freeze({ ...acceptedClock }),
        committedOperationRef: Object.freeze({ ...proposed.value.after.ref }),
        changedAttemptRef,
        payload,
      });
      const committed = await guard.commit(Object.freeze({
        schemaVersion: 1 as const,
        operation: proposed.value.after,
        lastAcceptedClock: Object.freeze({ ...acceptedClock }),
        commandFacts: Object.freeze([...facts, executeIntentRecord]),
      }));
      markCommitted();
      return receipt(
        "applied",
        "record-product-function-execute-intent",
        digests.commandFingerprint,
        committed.record.operation.ref,
        project(committed.record.operation),
        changedAttemptRef,
      );
    });
  });

  const readProductFunctionPreparationLiveSignal = (
    raw: InspectProductFunctionPreparationInput,
  ): Promise<ProductFunctionPreparationLiveSignalReceipt> => normalize(async () => {
    const inspected = await inspectProductFunctionPreparation(raw);
    if (inspected.outcome !== "resume") fail("RECONCILIATION_REQUIRED");
    return liveSignals.read(inspected.operationRef.id);
  });

  return Object.freeze({ prepare, prepareAttempt, beginProductFunctionPreparation, checkProductFunctionPreparationDeadline,
    readProductFunctionPreparationDeadlineClock,
    inspectProductFunctionPreparation,
    readProductFunctionPreparationLiveSignal,
    recordProductFunctionPreparationStage, finalizeProductFunctionPreparation,
    finalizeProductFunctionPreparationBinding,
    finalizeProductFunctionPreparationBindingObject,
    beginProductFunctionRun,
    releaseProductFunctionRunLease,
    fenceProductFunctionBuilderInvocation,
    recordProductFunctionPrompt,
    recordProductFunctionPreparedAttempt,
    recordProductFunctionPreparedRequest,
    recordProductFunctionDispatchPrepare,
    recordProductFunctionDispatchRoute,
    recordProductFunctionDispatchAuth,
    recordProductFunctionDispatchHeader,
    recordProductFunctionDispatchProfile,
    recordProductFunctionExecuteIntent,
    markDispatched, markReceiving, settleAttempt,
    markAttemptUnknown, reconcileAttempt, cancel, failValidation, failProductFunctionPreparation,
    failAttemptPreparation, retryAsNewOperation, get, list, replayTerminal, inspectRetryableAttemptFailure });
}
