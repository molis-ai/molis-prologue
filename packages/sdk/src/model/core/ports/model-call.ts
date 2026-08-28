import type { ExactRef } from "../../../kernel/identity.js";
import type { RuntimeIdentity, VerifiedHostIdentity } from "../../../kernel/identity.js";
import type { ModelMessageInputV1, StructuredMode } from "../../../kernel/model-input.js";
import type { CompiledJsonSchemaV1 } from "../../../kernel/contract-schema.js";
import type { ModelInputService } from "../domain/resolved-model-input.js";
import type { ModelCallOptionsV1 } from "../domain/model-call.js";
import type {
  ModelCapabilityRequirementV1,
  ModelResolutionReceiptV1,
  ModelResolutionSource,
  ModelResolvedUseV1,
  ReplayModelResolutionByKeyInputV1,
  ReplayModelResolutionByKeyResultV1,
  ResolveModelInputV1,
  ResolveModelSelectionV1,
} from "../domain/resolution.js";
import type { ModelCallTimeoutsValueV1 } from "../domain/timeouts.js";
import type { ModelNetworkHostPort } from "./model-network-host.js";
import type { ModelNetworkOpenResultV1 } from "./model-network-host.js";

export type ModelCallDigest = `sha256:${string}`;

export type ModelCallOperationReceiptV1 = Readonly<{
  readonly disposition: "applied" | "replayed" | "no_change";
  readonly committedOperationRef?: ExactRef<"operation">;
  readonly changedAttemptRef?: ExactRef<"attempt">;
}>;

export type ModelCallPrepareOperationInputV1 = Readonly<{
  readonly kind: "model_call";
  readonly sessionRef: ExactRef<"session">;
  readonly operationId: string;
  readonly inputFingerprint: ModelCallDigest;
  readonly idempotencyKey: string;
}>;

export type ModelCallPrepareAttemptInputV1 = Readonly<{
  readonly operationRef: ExactRef<"operation">;
  readonly attemptId: string;
  readonly idempotencyKey: string;
}>;

export type ModelCallMarkDispatchedInputV1 = Readonly<{
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly dispatchFingerprint: ModelCallDigest;
  readonly idempotencyKey: string;
}>;

export type ModelCallSettleAttemptInputV1 =
  | Readonly<{
      readonly operationRef: ExactRef<"operation">;
      readonly attemptRef: ExactRef<"attempt">;
      readonly outcome: Readonly<{
        readonly kind: "failed";
        readonly errorCode: "MODEL_NETWORK_NOT_DISPATCHED";
        readonly retryEligible: false;
        readonly final: true;
      }>;
      readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
      readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
      readonly terminalFingerprint: ModelCallDigest;
      readonly idempotencyKey: string;
    }>
  | Readonly<{
      readonly operationRef: ExactRef<"operation">;
      readonly attemptRef: ExactRef<"attempt">;
      readonly outcome: Readonly<{
        readonly kind: "completed";
        readonly terminalResultRef: ExactRef<"result-resource">;
      }>;
      readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
      readonly usageReceiptDigests: readonly ModelCallDigest[];
      readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
      readonly terminalFingerprint: ModelCallDigest;
      readonly idempotencyKey: string;
    }>;

export type ModelCallMarkAttemptUnknownInputV1 = Readonly<{
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly evidenceDigest: ModelCallDigest;
  readonly reasonCode: "unknown";
  readonly idempotencyKey: string;
}>;

export interface ModelCallOperationPort {
  prepare(input: ModelCallPrepareOperationInputV1): Promise<ModelCallOperationReceiptV1>;
  prepareAttempt(input: ModelCallPrepareAttemptInputV1): Promise<ModelCallOperationReceiptV1>;
  markDispatched(input: ModelCallMarkDispatchedInputV1): Promise<ModelCallOperationReceiptV1>;
  settleAttempt(input: ModelCallSettleAttemptInputV1): Promise<ModelCallOperationReceiptV1>;
  markAttemptUnknown(input: ModelCallMarkAttemptUnknownInputV1): Promise<ModelCallOperationReceiptV1>;
}

export interface ModelCallNetworkPort {
  execute(input: unknown): Promise<ModelNetworkOpenResultV1>;
}

export type ModelCallResultResourceCreateInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly resourceId: string;
}>;

export type ModelCallResultResourceCreateReceiptV1 = Readonly<{
  readonly ref: ExactRef<"result-resource">;
}>;

export interface ModelCallResultResourcePort {
  create(input: ModelCallResultResourceCreateInputV1): Promise<ModelCallResultResourceCreateReceiptV1>;
}

export interface ModelCallProviderTransitionPort {
  consume(frame: unknown, state: unknown): unknown;
  finalize(state: unknown): ModelCallResultResourceCreateInputV1;
}

export type ModelCallUsageCommitInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly kind: "usage-receipt";
  readonly attemptRef: ExactRef<"attempt">;
}>;

export type ModelCallUsageCommitReceiptV1 = Readonly<{
  readonly ref: ExactRef<"usage-receipt">;
  readonly receiptDigest: ModelCallDigest;
}>;

export interface ModelCallUsageCommitRuntimePort {
  commit(input: ModelCallUsageCommitInputV1): Promise<ModelCallUsageCommitReceiptV1>;
}

export interface ModelCallUsageCommitPort extends ModelCallUsageCommitRuntimePort {
  readonly contract: "model-call-usage-commit-v1";
}

export interface ModelCallStructuredOutputPort {
  finalize(input: unknown): Promise<unknown>;
}

export type ModelCallDependenciesV1 = Readonly<{
  readonly operations: ModelCallOperationPort;
  readonly modelNetwork: ModelCallNetworkPort;
  readonly resources: ModelCallResultResourcePort;
  readonly adapter: ModelCallProviderTransitionPort;
  readonly usage: ModelCallUsageCommitPort;
  readonly structuredOutput: ModelCallStructuredOutputPort;
}>;

export type M2ModelCallFailureCodeV1 =
  | "MODEL_INPUT_INVALID"
  | "MODEL_INPUT_RESOURCE_STALE"
  | "MODEL_INPUT_RESOURCE_UNSUPPORTED"
  | "MODEL_INPUT_RESOURCE_UNAVAILABLE"
  | "MODEL_RESOLUTION_DENIED"
  | "MODEL_RESOLUTION_AMBIGUOUS"
  | "MODEL_REF_STALE"
  | "MODEL_CAPABILITY_MISMATCH"
  | "MODEL_OPTION_UNSUPPORTED"
  | "MODEL_TOOL_DEFINITION_STALE"
  | "MODEL_TOOL_CHOICE_UNAVAILABLE"
  | "IDEMPOTENCY_CONFLICT"
  | "CREDENTIAL_NOT_FOUND"
  | "REAUTH_REQUIRED"
  | "CREDENTIAL_UNAVAILABLE"
  | "ATTACHMENT_MISSING"
  | "ATTACHMENT_MISMATCH"
  | "NETWORK_DENIED"
  | "NETWORK_ENFORCEMENT_UNAVAILABLE"
  | "PROVIDER_ERROR"
  | "OUTPUT_VALIDATION_FAILED"
  | "USAGE_UNAVAILABLE";

export type M2ModelCallReconciliationStageV1 =
  | "operation_prepare"
  | "attempt_prepare"
  | "resolution"
  | "input"
  | "provider_prepare"
  | "credential_authorize"
  | "dispatch_prepare"
  | "network_prepare"
  | "dispatch_mark"
  | "network_execute"
  | "provider_finalize"
  | "result_resource"
  | "structured_output"
  | "usage_commit"
  | "operation_settle";

export type M2ModelCallTerminalV1 =
  | Readonly<{ readonly schemaVersion: 1; readonly kind: "completed"; readonly operationRef: ExactRef<"operation">; readonly attemptRef: ExactRef<"attempt">; readonly resultResourceRef: ExactRef<"result-resource">; readonly usageReceiptRef: ExactRef<"usage-receipt">; readonly receiptDigest: ModelCallDigest }>
  | Readonly<{ readonly schemaVersion: 1; readonly kind: "failed"; readonly operationRef: ExactRef<"operation">; readonly attemptRef: ExactRef<"attempt">; readonly code: M2ModelCallFailureCodeV1; readonly resultResourceRefs: readonly ExactRef<"result-resource">[]; readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[]; readonly receiptDigest: ModelCallDigest }>
  | Readonly<{ readonly schemaVersion: 1; readonly kind: "cancelled"; readonly operationRef: ExactRef<"operation">; readonly attemptRef: ExactRef<"attempt">; readonly code: "MODEL_CANCELLED" | "MODEL_TIMEOUT"; readonly resultResourceRefs: readonly ExactRef<"result-resource">[]; readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[]; readonly receiptDigest: ModelCallDigest }>
  | Readonly<{ readonly schemaVersion: 1; readonly kind: "reconciliation_required"; readonly operationRef: ExactRef<"operation">; readonly attemptRef: ExactRef<"attempt">; readonly stage: M2ModelCallReconciliationStageV1; readonly inspectRefs: Readonly<{ readonly networkPreparationRef?: ExactRef<"model-network-preparation">; readonly dispatchReceiptRef?: ExactRef<"model-network-dispatch">; readonly resultResourceRefs: readonly ExactRef<"result-resource">[]; readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[] }>; readonly receiptDigest: ModelCallDigest }>;

export type M2FrozenModelToolBundleInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly bundleRef: ExactRef<"frozen-resource-bundle">;
  readonly receiptDigest: ModelCallDigest;
  readonly capabilityContextDigest: ModelCallDigest;
  readonly entries: readonly Readonly<{ readonly ref: ExactRef<"tool">; readonly revision: number; readonly name: string; readonly description: string; readonly inputSchemaFingerprint: ModelCallDigest; readonly outputSchemaFingerprint: ModelCallDigest; readonly snapshotDigest: ModelCallDigest; readonly useDigest: ModelCallDigest }>[];
}>;

export type M2FrozenModelToolInputV1 = Readonly<{
  readonly ref: ExactRef<"tool">;
  readonly name: string;
  readonly description: string;
  readonly inputSchemaFingerprint: ModelCallDigest;
  readonly outputSchemaFingerprint: ModelCallDigest;
}>;

export type M2FrozenToolSchemaResolutionInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly bundle: M2FrozenModelToolBundleInputV1;
  readonly tools: readonly M2FrozenModelToolInputV1[];
}>;

export type M2FrozenToolSchemaResolutionResultV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly bundleRef: ExactRef<"frozen-resource-bundle">;
  readonly receiptDigest: ModelCallDigest;
  readonly capabilityContextDigest: ModelCallDigest;
  readonly toolDefinitions: readonly Readonly<{
    readonly toolRef: ExactRef<"tool">;
    readonly name: string;
    readonly description: string;
    readonly inputSchema: CompiledJsonSchemaV1;
    readonly inputSchemaFingerprint: ModelCallDigest;
    readonly outputSchemaFingerprint: ModelCallDigest;
    readonly snapshotDigest: ModelCallDigest;
    readonly useDigest: ModelCallDigest;
  }>[];
}>;

export interface M2FrozenToolSchemaResolverPortV1 {
  resolve(input: M2FrozenToolSchemaResolutionInputV1): Promise<M2FrozenToolSchemaResolutionResultV1>;
}

export type M2StructuredOutputContractResolutionInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly outputContract: ExactRef<"contract">;
}>;

export type M2StructuredOutputContractResolutionResultV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly outputContract: ExactRef<"contract">;
  readonly compiledSchema: CompiledJsonSchemaV1;
  readonly schemaFingerprint: ModelCallDigest;
  readonly definitionFingerprint: ModelCallDigest;
}>;

export interface M2StructuredOutputContractResolverPortV1 {
  resolve(input: M2StructuredOutputContractResolutionInputV1): Promise<M2StructuredOutputContractResolutionResultV1>;
}

export type M2ModelCallStartInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly operationId: string;
  readonly attemptId: string;
  readonly selection: ResolveModelSelectionV1;
  readonly requiredCapabilities: ModelCapabilityRequirementV1;
  readonly messages: readonly ModelMessageInputV1[];
  readonly options: ModelCallOptionsV1;
  readonly structuredMode: StructuredMode;
  readonly timeouts: ModelCallTimeoutsValueV1;
  readonly idempotencyKey: string;
  readonly frozenTools?: Readonly<{ readonly bundle: M2FrozenModelToolBundleInputV1; readonly tools: readonly Readonly<{ readonly ref: ExactRef<"tool">; readonly name: string; readonly description: string; readonly inputSchemaFingerprint: ModelCallDigest; readonly outputSchemaFingerprint: ModelCallDigest }>[] }>;
  readonly signal?: AbortSignal;
}>;

export type M2CurrentAttemptV1 = Readonly<{ readonly sessionRef: ExactRef<"session">; readonly operationRef: ExactRef<"operation">; readonly attemptRef: ExactRef<"attempt">; readonly state: "prepared" | "dispatched" | "unknown" | "cancelled" }>;

export type M2ModelNetworkAuthorityPreparationInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly currentAttempt: M2CurrentAttemptV1 & Readonly<{ readonly state: "prepared" }>;
  readonly target: Readonly<{ readonly kind: "network"; readonly origin: string }>;
  readonly request: Readonly<{ readonly adapterRef: ExactRef<"provider-adapter">; readonly routeProfileRef: ExactRef<"model-network-route-profile">; readonly networkRequestDigest: ModelCallDigest; readonly requestBodyDigest: ModelCallDigest; readonly credentialRef: ExactRef<"credential">; readonly credentialUseTokenRef: string; readonly credentialAuthorizationReceiptDigest: ModelCallDigest; readonly hostCapabilityDigest: ModelCallDigest; readonly expiresAtMs: number }>;
  readonly dispatch: Readonly<{ readonly idempotencyKey: string }>;
}>;

export type M2ModelNetworkAuthorityPreparationResultV1 =
  | Readonly<{ readonly schemaVersion: 1; readonly kind: "authorized"; readonly sandboxLeaseRef: ExactRef<"sandbox-lease">; readonly policyReceiptRef: ExactRef<"policy-receipt">; readonly authorityBindingRef: ExactRef<"model-network-authority-binding">; readonly authorityBindingDigest: ModelCallDigest; readonly originalPreparedEffectRef: ExactRef<"effect">; readonly currentEffectRef: ExactRef<"effect">; readonly dispatchFenceRef: ExactRef<"dispatch-fence">; readonly dispatchFingerprint: ModelCallDigest; readonly targetFingerprint: ModelCallDigest; readonly authorityDigest: ModelCallDigest }>
  | Readonly<{ readonly schemaVersion: 1; readonly kind: "deny"; readonly reasonCode: "HARD_DENY_MATCHED" | "POLICY_RULE_DENY" | "POLICY_DEFAULT_DENY" | "POLICY_APPROVAL_DISABLED"; readonly targetFingerprint: ModelCallDigest; readonly authorityDigest: ModelCallDigest }>
  | Readonly<{ readonly schemaVersion: 1; readonly kind: "ask"; readonly reasonCode: "POLICY_RULE_ASK"; readonly targetFingerprint: ModelCallDigest; readonly authorityDigest: ModelCallDigest }>
  | Readonly<{ readonly schemaVersion: 1; readonly kind: "unavailable"; readonly reasonCode: "POLICY_RECEIPT_UNAVAILABLE" | "SANDBOX_UNAVAILABLE" | "EFFECT_UNAVAILABLE" | "FENCE_UNAVAILABLE" | "HOST_CAPABILITY_MISSING"; readonly targetFingerprint: ModelCallDigest; readonly authorityDigest: ModelCallDigest }>
  | Readonly<{ readonly schemaVersion: 1; readonly kind: "error"; readonly reasonCode: "AUTHORITY_INPUT_INVALID" | "AUTHORITY_RELATION_INVALID" | "AUTHORITY_OUTCOME_UNKNOWN"; readonly targetFingerprint: ModelCallDigest; readonly authorityDigest: ModelCallDigest }>;

export type M2ModelNetworkAuthorityBindingInspectionInputV1 = Readonly<{ readonly schemaVersion: 1; readonly authorityBindingRef: ExactRef<"model-network-authority-binding"> }>;
export type M2ModelNetworkAuthorityBindingInspectionResultV1 = Readonly<{ readonly schemaVersion: 1; readonly kind: "binding"; readonly authorityBindingRef: ExactRef<"model-network-authority-binding">; readonly authorityBindingDigest: ModelCallDigest; readonly attemptRef: ExactRef<"attempt">; readonly sandboxLeaseRef: ExactRef<"sandbox-lease">; readonly policyReceiptRef: ExactRef<"policy-receipt">; readonly originalPreparedEffectRef: ExactRef<"effect">; readonly dispatchFenceRef: ExactRef<"dispatch-fence">; readonly dispatchFingerprint: ModelCallDigest; readonly phase: "bound" | "claimed" | "dispatching_ambiguous" | "known_not_dispatched" | "active" | "terminal" | "unknown"; readonly receiptDigest: ModelCallDigest; readonly storeRevision: number }>;
export type M2ModelNetworkAuthorityPreparedRecoveryInputV1 = Readonly<{ readonly schemaVersion: 1; readonly currentAttempt: M2CurrentAttemptV1 & Readonly<{ readonly state: "prepared" }>; readonly authorityBindingRef: ExactRef<"model-network-authority-binding">; readonly originalPreparedEffectRef: ExactRef<"effect">; readonly currentEffectRef: ExactRef<"effect"> }>;
export type M2ModelNetworkAuthorityPreparedRecoveryResultV1 = Readonly<{ readonly schemaVersion: 1; readonly kind: "bound_known_not_dispatched"; readonly attemptRef: ExactRef<"attempt">; readonly authorityBindingRef: ExactRef<"model-network-authority-binding">; readonly authorityBindingDigest: ModelCallDigest; readonly sandboxLeaseRef: ExactRef<"sandbox-lease">; readonly policyReceiptRef: ExactRef<"policy-receipt">; readonly originalPreparedEffectRef: ExactRef<"effect">; readonly currentEffectRef: ExactRef<"effect">; readonly dispatchFenceRef: ExactRef<"dispatch-fence">; readonly dispatchFingerprint: ModelCallDigest; readonly receiptDigest: ModelCallDigest; readonly storeRevision: number }>;
export type M2ModelNetworkAuthorityCompletionInputV1 = Readonly<{ readonly schemaVersion: 1; readonly currentAttempt: M2CurrentAttemptV1 & Readonly<{ readonly state: "dispatched" | "unknown" | "cancelled" }>; readonly authorityBindingRef: ExactRef<"model-network-authority-binding">; readonly authorityBindingDigest: ModelCallDigest; readonly originalPreparedEffectRef: ExactRef<"effect">; readonly currentEffectRef: ExactRef<"effect">; readonly dispatchFenceRef: ExactRef<"dispatch-fence">; readonly dispatchFingerprint: ModelCallDigest; readonly idempotencyKey: string }>;
export type M2ModelNetworkAuthorityCompletionResultV1 = Readonly<{ readonly schemaVersion: 1; readonly kind: "settled"; readonly outcome: "succeeded" | "failed"; readonly currentEffectRef: ExactRef<"effect">; readonly effectReceiptRef: ExactRef<"effect-receipt">; readonly storeRevision: number }> | Readonly<{ readonly schemaVersion: 1; readonly kind: "reconciliation_required"; readonly currentEffectRef: ExactRef<"effect">; readonly storeRevision: number }> | Readonly<{ readonly schemaVersion: 1; readonly kind: "error"; readonly reasonCode: "LIFECYCLE_RELATION_INVALID" | "LIFECYCLE_OUTCOME_UNKNOWN" }>;

export interface M2ModelNetworkAuthorityPreparationPortV1 {
  prepare(input: M2ModelNetworkAuthorityPreparationInputV1): Promise<M2ModelNetworkAuthorityPreparationResultV1>;
  inspectBinding(input: M2ModelNetworkAuthorityBindingInspectionInputV1): Promise<M2ModelNetworkAuthorityBindingInspectionResultV1>;
  recoverPrepared(input: M2ModelNetworkAuthorityPreparedRecoveryInputV1): Promise<M2ModelNetworkAuthorityPreparedRecoveryResultV1>;
  complete(input: M2ModelNetworkAuthorityCompletionInputV1): Promise<M2ModelNetworkAuthorityCompletionResultV1>;
}

export interface M2OperationSourceV1 {
  prepare(input: unknown): Promise<unknown>;
  prepareAttempt(input: unknown): Promise<unknown>;
  markDispatched(input: unknown): Promise<unknown>;
  settleAttempt(input: unknown): Promise<unknown>;
  markAttemptUnknown(input: unknown): Promise<unknown>;
  cancel(input: unknown): Promise<unknown>;
  replayTerminal(input: unknown): Promise<unknown>;
  failAttemptPreparation(input: unknown): Promise<unknown>;
  inspectRetryableAttemptFailure(input: unknown): Promise<unknown>;
}

export type M2OperationCommandKindV1 =
  | "prepare-operation"
  | "prepare-attempt"
  | "mark-dispatched"
  | "settle-attempt"
  | "mark-unknown"
  | "cancel-operation"
  | "fail-preparation";

export type M2OperationMutationFactV1 =
  | Readonly<{
      readonly schemaVersion: 1;
      readonly disposition: "applied";
      readonly commandKind: M2OperationCommandKindV1;
      readonly commandFingerprint: ModelCallDigest;
      readonly currentOperationRef: ExactRef<"operation">;
      readonly currentAttemptRef?: ExactRef<"attempt">;
    }>
  | Readonly<{
      readonly schemaVersion: 1;
      readonly disposition: "replayed";
      readonly commandKind: M2OperationCommandKindV1;
      readonly commandFingerprint: ModelCallDigest;
      readonly historicalOperationRef: ExactRef<"operation">;
      readonly historicalAttemptRef?: ExactRef<"attempt">;
      readonly currentOperationRef: ExactRef<"operation">;
      readonly verifiedAttemptRef?: ExactRef<"attempt">;
    }>
  | Readonly<{
      readonly schemaVersion: 1;
      readonly disposition: "no_change";
      readonly commandKind: M2OperationCommandKindV1;
      readonly commandFingerprint: ModelCallDigest;
      readonly currentOperationRef: ExactRef<"operation">;
      readonly verifiedAttemptRef?: ExactRef<"attempt">;
    }>;

export type M2OperationProjectionContextV1 = Readonly<{
  readonly method: "prepare" | "prepareAttempt" | "markDispatched" | "settleAttempt" | "markAttemptUnknown" | "cancel" | "failAttemptPreparation";
  readonly sessionRef: ExactRef<"session">;
  readonly operationId: string;
  readonly attemptId?: string;
}>;

export interface M2AcceptedModelRuntimeBindingV1 {
  readonly schemaVersion: 1;
}

export type M2ModelCallPreparedInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly operationId: string;
  readonly attemptId: string;
  readonly selection: ResolveModelSelectionV1;
  readonly requiredCapabilities: ModelCapabilityRequirementV1;
  readonly options: ModelCallOptionsV1;
  readonly structuredMode: StructuredMode;
  readonly timeouts: ModelCallTimeoutsValueV1;
  readonly idempotencyKey: string;
  readonly callerInputFingerprint: ModelCallDigest;
  readonly frozenTools?: M2ModelCallStartInputV1["frozenTools"];
  readonly signal?: AbortSignal;
}>;

export type M2ModelCallPreparedContextV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly modelRef: ExactRef<"model">;
  readonly source: ModelResolutionSource;
  readonly resolutionReceiptDigest: ModelCallDigest;
  readonly preparedCommandFingerprint: ModelCallDigest;
  readonly callerInputFingerprint: ModelCallDigest;
}>;

export interface M2ModelCallPreparedContinuationV1 {
  readonly schemaVersion: 1;
}

export type M2ModelCallAbandonDispositionV1 =
  | "input_source_failed"
  | "input_source_invalid"
  | "input_source_cancelled"
  | "input_source_timed_out";

export type M2ModelCallPrepareResultV1 =
  | Readonly<{
      readonly schemaVersion: 1;
      readonly kind: "ready";
      readonly context: M2ModelCallPreparedContextV1;
      readonly continuation: M2ModelCallPreparedContinuationV1;
    }>
  | Readonly<{
      readonly schemaVersion: 1;
      readonly kind: "terminal";
      readonly context: M2ModelCallPreparedContextV1;
      readonly terminal: M2ModelCallTerminalV1;
    }>
  | Readonly<{
      readonly schemaVersion: 1;
      readonly kind: "abandoned";
      readonly context: M2ModelCallPreparedContextV1;
      readonly disposition: M2ModelCallAbandonDispositionV1;
      readonly dispositionDigest: ModelCallDigest;
    }>
  | Readonly<{
      readonly schemaVersion: 1;
      readonly kind: "terminal_without_context";
      readonly operationRef: ExactRef<"operation">;
      readonly attemptRef: ExactRef<"attempt">;
      readonly code: M2ModelCallFailureCodeV1;
      readonly terminalFingerprint: ModelCallDigest;
    }>
  | Readonly<{
      readonly schemaVersion: 1;
      readonly kind: "retry_required_without_context";
      readonly operationRef: ExactRef<"operation">;
      readonly attemptRef: ExactRef<"attempt">;
      readonly code: string;
      readonly terminalFingerprint: ModelCallDigest;
      readonly retryEligible: true;
      readonly final: false;
    }>
  | Readonly<{
      readonly schemaVersion: 1;
      readonly kind: "reconciliation_required";
      readonly operationRef: ExactRef<"operation">;
      readonly attemptRef: ExactRef<"attempt"> | null;
      readonly stage: M2ModelCallReconciliationStageV1;
      readonly receiptDigest: ModelCallDigest;
    }>;

export type M2ModelCallResumeInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly continuation: M2ModelCallPreparedContinuationV1;
  readonly context: M2ModelCallPreparedContextV1;
  readonly callerInputFingerprint: ModelCallDigest;
  readonly messages: readonly ModelMessageInputV1[];
  readonly signal?: AbortSignal;
}>;

export type M2ModelCallAbandonInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly continuation: M2ModelCallPreparedContinuationV1;
  readonly context: M2ModelCallPreparedContextV1;
  readonly callerInputFingerprint: ModelCallDigest;
  readonly disposition: M2ModelCallAbandonDispositionV1;
  readonly reasonDigest: ModelCallDigest;
}>;

export interface M2ModelCallSourceV1 {
  start(input: M2ModelCallStartInputV1): Promise<M2ModelCallTerminalV1>;
  prepare(input: M2ModelCallPreparedInputV1): Promise<M2ModelCallPrepareResultV1>;
  resume(input: M2ModelCallResumeInputV1): Promise<M2ModelCallTerminalV1>;
  abandon(input: M2ModelCallAbandonInputV1): Promise<M2ModelCallPrepareResultV1>;
}

export type M2AcceptedModelRuntimeBindingFactoryInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly runtimeIdentity: RuntimeIdentity;
  readonly verifiedHostIdentity: VerifiedHostIdentity;
  readonly modelNetworkHost: ModelNetworkHostPort;
  readonly authorityPreparation: M2ModelNetworkAuthorityPreparationPortV1;
  readonly effectLineage: M2EffectCurrentLineagePortV1;
}>;

export type M2EffectCurrentLineagePortV1 = Readonly<{
  readonly inspectCurrent: (input: unknown) => Promise<unknown>;
}>;

export type M2ModelCallFactoryDependenciesV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly runtimeBinding: M2AcceptedModelRuntimeBindingV1;
  readonly operations: M2OperationSourceV1;
  readonly resolution: Readonly<{
    readonly resolve: (input: ResolveModelInputV1) => Promise<ModelResolutionReceiptV1>;
    readonly prepareUse: (input: ModelResolutionReceiptV1) => Promise<ModelResolvedUseV1>;
    readonly replayByKey?: (input: ReplayModelResolutionByKeyInputV1) => Promise<ReplayModelResolutionByKeyResultV1>;
  }>;
  readonly modelInput: Pick<ModelInputService, "resolve">;
  readonly toolSchemas: M2FrozenToolSchemaResolverPortV1;
  readonly contractSchemas: M2StructuredOutputContractResolverPortV1;
  readonly credential: Readonly<{ readonly authorizeUse: (input: unknown) => Promise<unknown> }>;
  readonly resultResources: Readonly<{ readonly create: (input: unknown) => Promise<unknown> }>;
  readonly usage: Readonly<{ readonly commit: (input: unknown) => Promise<unknown> }>;
  readonly structuredOutput: Readonly<{ readonly finalize: (input: unknown) => Promise<unknown> }>;
}>;
