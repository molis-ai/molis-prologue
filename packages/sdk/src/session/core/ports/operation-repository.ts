import type { ExactRef } from "../../../kernel/identity.js";
import type { CanonicalEventIntentV1 } from "../domain/event.js";
import type { OperationRecordV1 } from "../domain/operation-aggregate.js";
import type { ProductFunctionPreparationStageFactV1 } from "../domain/operation-preparation.js";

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

export type OperationPreparationStageFactV1 = ProductFunctionPreparationStageFactV1;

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
