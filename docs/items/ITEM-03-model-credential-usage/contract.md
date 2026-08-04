# ITEM-03 Model Credential Usage Contracts

Contract version：`1.0.0-rc.1`；canonical call protocol：`1`；usage receipt schema：`1`。

## Public types 与 methods

```ts
export type CredentialState = "ready" | "reauth_required" | "unavailable" | "deleted";
export type StructuredMode =
  | { readonly kind: "none" }
  | { readonly kind: "native_required"; readonly outputContract: ExactRef<"contract"> }
  | { readonly kind: "validated_json"; readonly outputContract: ExactRef<"contract"> };

export interface CredentialSnapshot {
  readonly ref: ExactRef<"credential">;
  readonly providerRef: ExactRef<"provider">;
  readonly label: string;
  readonly state: CredentialState;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface CredentialApi {
  create(input: CredentialCreateInput): Promise<CredentialMutationReceipt>;
  replace(input: CredentialReplaceInput): Promise<CredentialMutationReceipt>;
  inspect(ref: ExactRef<"credential">): Promise<CredentialSnapshot>;
  delete(input: CredentialDeleteInput): Promise<CredentialMutationReceipt>;
}

export interface ModelApi {
  create(input: ModelCreateInput): Promise<ModelMutationReceipt>;
  update(input: ModelUpdateInput): Promise<ModelMutationReceipt>;
  delete(input: ModelDeleteInput): Promise<ModelMutationReceipt>;
  get(ref: ExactRef<"model">): Promise<ModelSnapshot>;
  list(input: ModelListInput): Promise<StablePage<ModelSnapshot>>;
  setPurposeDefault(input: SetPurposeDefaultInput): Promise<ModelMutationReceipt>;
  resolve(input: ResolveModelInput): Promise<ModelResolutionReceipt>;
}

export interface ModelCallApi {
  start<T>(input: ModelCallStartInput<T>): Promise<OperationHandle<T>>;
}

/** Experimental P1 surface；implementation/export 不进入 P0。 */
export interface FailoverPolicyApi {
  freeze(input: FailoverPolicyFreezeInput): Promise<FailoverPolicySnapshot>;
  get(ref: ExactRef<"failover-policy">): Promise<FailoverPolicySnapshot>;
}

export declare const modelCallOutputType: unique symbol;

/** P1 usage detail/trend query surface；implementation/export 不进入 P0。 */
export interface UsageApi {
  list(input: UsageQuery): Promise<StablePage<UsageReceipt>>;
  summarize(input: UsageSummaryQuery): Promise<UsageSummary>;
}

export type ModelAvailabilityState = "ready" | "missing" | "disabled" | "error" | "unknown";

export interface ModelAvailabilitySnapshot {
  readonly modelRef: ExactRef<"model">;
  readonly state: ModelAvailabilityState;
  readonly reasonCode?: string;
  readonly modelFingerprint: string;
  readonly diagnosticRef?: ExactRef<"model-diagnostic">;
  readonly checkedAtMs: number;
}

export interface ModelAvailabilityApi {
  inspect(ref: ExactRef<"model">): Promise<ModelAvailabilitySnapshot>;
  list(input: Readonly<{
    states?: readonly ModelAvailabilityState[];
    limit: number;
    cursor?: string;
  }>): Promise<StablePage<ModelAvailabilitySnapshot>>;
}

/** P1 surface；implementation/export 不进入 P0。 */
export interface ModelDiagnosticApi {
  testConnectivity(input: ModelDiagnosticStartInput): Promise<OperationHandle<ModelDiagnosticReceipt>>;
  get(ref: ExactRef<"model-diagnostic">): Promise<ModelDiagnosticReceipt>;
  list(input: ModelDiagnosticListInput): Promise<StablePage<ModelDiagnosticReceipt>>;
}

/** P1 local/custom OpenAI-compatible endpoint surface；implementation/export 不进入 P0。 */
export interface ModelEndpointApi {
  register(input: ModelEndpointRegisterInput): Promise<ModelEndpointMutationReceipt>;
  update(input: ModelEndpointUpdateInput): Promise<ModelEndpointMutationReceipt>;
  delete(input: ModelEndpointDeleteInput): Promise<ModelEndpointMutationReceipt>;
  get(ref: ExactRef<"model-endpoint">): Promise<ModelEndpointSnapshot>;
  list(input: ModelEndpointListInput): Promise<StablePage<ModelEndpointSnapshot>>;
  bindModel(input: ModelEndpointBindingInput): Promise<ModelMutationReceipt>;
}

/** P1 surface；implementation/export 不进入 P0。 */
export interface ModelFallbackApi {
  advise(input: ModelFallbackAdviceInput): Promise<ModelFallbackAdvice>;
  confirm(input: ModelFallbackConfirmInput): Promise<ModelFallbackConfirmationReceipt>;
}

export interface UsageBudgetApi {
  configure(input: UsageBudgetConfigureInput): Promise<UsageBudgetSnapshot>;
  get(ref: ExactRef<"usage-budget">): Promise<UsageBudgetSnapshot>;
  evaluate(input: UsageBudgetEvaluateInput): Promise<UsageBudgetDecisionReceipt>;
}
```

```ts
export interface SecretIngress {
  readonly bytes: Uint8Array;
  readonly mediaType: "text/plain";
}

export interface CredentialCreateInput {
  readonly providerRef: ExactRef<"provider">;
  readonly credentialId: string;
  readonly label: string;
  readonly secret: SecretIngress;
  readonly idempotencyKey: string;
}

export interface CredentialReplaceInput {
  readonly ref: ExactRef<"credential">;
  readonly expectedRevision: number;
  readonly secret: SecretIngress;
  readonly idempotencyKey: string;
}

export interface CredentialDeleteInput {
  readonly ref: ExactRef<"credential">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export interface CredentialMutationReceipt {
  readonly ref: ExactRef<"credential">;
  readonly state: CredentialState;
  readonly secureContentRef?: ExactRef<"secure-content">;
  readonly inputFingerprint: string;
  readonly keyDestroyed?: boolean;
  readonly cleanup?: "pending" | "complete";
}

export interface ModelCapabilities {
  readonly input: readonly ("text" | "image")[];
  readonly toolCalls: boolean;
  readonly nativeStructuredOutput: boolean;
  readonly reasoning: "none" | "optional" | "required";
  readonly maxInputTokens?: number;
  readonly maxOutputTokens?: number;
}

export interface ModelDefinition {
  readonly modelId: string;
  readonly providerRef: ExactRef<"provider">;
  readonly credentialRef: ExactRef<"credential">;
  readonly providerModelName: string;
  readonly capabilities: ModelCapabilities;
  readonly pricing?: Readonly<{
    currency: "USD";
    inputPerMillion: number;
    outputPerMillion: number;
    priceVersion: string;
  }>;
  readonly purposes: readonly string[];
  readonly enabled: boolean;
}

export interface ModelSnapshot extends ModelDefinition {
  readonly ref: ExactRef<"model">;
  readonly fingerprint: string;
}

export interface ModelCreateInput {
  readonly definition: ModelDefinition;
  readonly idempotencyKey: string;
}

export interface ModelUpdateInput {
  readonly ref: ExactRef<"model">;
  readonly expectedRevision: number;
  readonly replacement: ModelDefinition;
  readonly idempotencyKey: string;
}

export interface ModelDeleteInput {
  readonly ref: ExactRef<"model">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export interface SetPurposeDefaultInput {
  readonly purpose: string;
  readonly modelRef: ExactRef<"model">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export interface ModelListInput {
  readonly enabled?: boolean;
  readonly providerRef?: ExactRef<"provider">;
  readonly purpose?: string;
  readonly limit: number;
  readonly cursor?: string;
}

export interface ResolveModelInput {
  readonly selection:
    | Readonly<{ kind: "exact"; modelRef: ExactRef<"model"> }>
    | Readonly<{ kind: "purpose"; purpose: string }>;
  readonly requiredCapabilities: Readonly<Partial<ModelCapabilities>>;
}

export interface ModelResolutionReceipt {
  readonly schemaVersion: 1;
  readonly modelRef: ExactRef<"model">;
  readonly providerRef: ExactRef<"provider">;
  readonly credentialRef: ExactRef<"credential">;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly modelFingerprint: string;
  readonly capabilityFingerprint: string;
  readonly source: "exact" | "purpose_default";
  readonly receiptDigest: string;
}

export interface ModelMutationReceipt {
  readonly ref: ExactRef<"model">;
  readonly inputFingerprint: string;
  readonly changedFieldsDigest: string;
}
```

```ts
export type CanonicalModelPart =
  | Readonly<{ kind: "text"; text: string }>
  | Readonly<{ kind: "resource"; ref: ExactRef<"result-resource">; mediaType: string }>
  | Readonly<{ kind: "tool_result"; toolCallId: string; resourceRef?: ExactRef<"result-resource">; text?: string }>;

export interface CanonicalModelMessage {
  readonly role: "system" | "user" | "assistant" | "tool";
  readonly parts: readonly CanonicalModelPart[];
}

export interface ModelCallStartInput<T> {
  readonly sessionRef: ExactRef<"session">;
  readonly resolution: ModelResolutionReceipt;
  readonly messages: readonly CanonicalModelMessage[];
  readonly structuredMode: StructuredMode;
  readonly timeouts: Readonly<{ connectMs: number; idleMs: number; totalMs: number }>;
  readonly budget: Readonly<{ maxOutputTokens?: number; maxCostMicros?: bigint }>;
  /** P1 only；未提供即禁止 automatic failover。首个 resolution 必须等于 input.resolution。 */
  readonly failoverPolicyRef?: ExactRef<"failover-policy">;
  readonly idempotencyKey: string;
  readonly outputValidator?: Readonly<{
    contractRef: ExactRef<"contract">;
    schemaFingerprint: string;
    attachmentFingerprint?: string;
  }>;
  readonly signal?: AbortSignal;
  readonly [modelCallOutputType]?: T; // declaration-only phantom；runtime 无字段
}

export interface ModelDiagnosticStartInput {
  readonly sessionRef: ExactRef<"session">;
  readonly modelRef: ExactRef<"model">;
  readonly timeoutMs: number;
  readonly idempotencyKey: string;
  readonly signal?: AbortSignal;
}

export interface ModelDiagnosticReceipt {
  readonly ref: ExactRef<"model-diagnostic">;
  readonly operationRef: ExactRef<"operation">;
  readonly modelRef: ExactRef<"model">;
  readonly status: "reachable" | "unreachable" | "denied" | "timed_out" | "cancelled" | "interrupted";
  readonly latencyMs?: number;
  readonly providerCode: string;
  readonly checkedAtMs: number;
  readonly sideEffectState: "none" | "committed" | "unknown";
  readonly causeRef?: string;
}

export interface ModelDiagnosticListInput {
  readonly modelRef?: ExactRef<"model">;
  readonly statuses?: readonly ModelDiagnosticReceipt["status"][];
  readonly limit: number;
  readonly cursor?: string;
}

export type ModelEndpointLocator = Readonly<{
  scheme: "https" | "http";
  host: string;
  port: number;
  pathPrefix: string;
}>;

export interface ModelEndpointRegisterInput {
  readonly endpointId: string;
  readonly locator: ModelEndpointLocator;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly idempotencyKey: string;
}

export interface ModelEndpointUpdateInput extends ModelEndpointRegisterInput {
  readonly ref: ExactRef<"model-endpoint">;
  readonly expectedRevision: number;
}

export interface ModelEndpointDeleteInput {
  readonly ref: ExactRef<"model-endpoint">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export interface ModelEndpointBindingInput {
  readonly modelRef: ExactRef<"model">;
  readonly expectedModelRevision: number;
  readonly endpointRef: ExactRef<"model-endpoint">;
  readonly idempotencyKey: string;
}

export interface ModelEndpointListInput {
  readonly states?: readonly ModelEndpointSnapshot["state"][];
  readonly limit: number;
  readonly cursor?: string;
}

export interface ModelEndpointSnapshot {
  readonly ref: ExactRef<"model-endpoint">;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly opaqueEndpointRef: ExactRef<"network-endpoint">;
  readonly class: "public-https" | "loopback-http" | "loopback-https";
  readonly safeOrigin: string;
  readonly locatorFingerprint: string;
  readonly policyFingerprint: string;
  readonly state: "ready" | "denied" | "unavailable" | "reauth-required";
}

export interface ModelEndpointMutationReceipt {
  readonly ref: ExactRef<"model-endpoint">;
  readonly inputFingerprint: string;
  readonly policyFingerprint: string;
  readonly state: ModelEndpointSnapshot["state"];
}

export interface ModelFallbackAdviceInput {
  readonly sourceOperationRef: ExactRef<"operation">;
  readonly sourceAttemptRef: ExactRef<"attempt">;
  readonly failedModelRef: ExactRef<"model">;
  readonly failure: Readonly<{
    code: string;
    retryEligible: true;
    recovery: "retry_as_new";
  }>;
  readonly requiredCapabilities: Readonly<Partial<ModelCapabilities>>;
  readonly retryContextDigest: string;
}

export interface ModelFallbackCandidate {
  readonly resolution: ModelResolutionReceipt;
  readonly compatibilityReason: "runtime_compatible_exact_revision";
}

export type ModelFallbackAdvice = Readonly<{
  sourceOperationRef: ExactRef<"operation">;
  failedModelRef: ExactRef<"model">;
  candidates: readonly ModelFallbackCandidate[];
  suggestionRevision: string;
  confirmationRequired: true;
}>;

export interface ModelFallbackConfirmInput extends ModelFallbackAdviceInput {
  readonly selectedResolution: ModelResolutionReceipt;
  readonly suggestionRevision: string;
  readonly idempotencyKey: string;
}

export interface ModelFallbackConfirmationReceipt {
  readonly sourceOperationRef: ExactRef<"operation">;
  readonly selectedResolution: ModelResolutionReceipt;
  readonly suggestionRevision: string;
  readonly retryContextDigest: string;
  readonly receiptDigest: string;
  readonly idempotencyReplay: boolean;
}

export type FailoverEligibleCode =
  | "MODEL_TIMEOUT"
  | "PROVIDER_ERROR"
  | "CREDENTIAL_UNAVAILABLE"
  | "MODEL_AVAILABILITY_UNAVAILABLE";

export interface FailoverPolicyFreezeInput {
  readonly orderedResolutions: readonly ModelResolutionReceipt[];
  readonly eligibleFailureCodes: readonly FailoverEligibleCode[];
  readonly maxAttempts: number;
  readonly totalBudget: Readonly<{ maxOutputTokens?: number; maxCostMicros?: bigint; maxDurationMs: number }>;
  readonly enabled: boolean;
  readonly idempotencyKey: string;
}

export interface FailoverPolicySnapshot {
  readonly ref: ExactRef<"failover-policy">;
  readonly schemaVersion: 1;
  readonly orderedResolutions: readonly ModelResolutionReceipt[];
  readonly eligibleFailureCodes: readonly FailoverEligibleCode[];
  readonly maxAttempts: number;
  readonly totalBudget: Readonly<{ maxOutputTokens?: number; maxCostMicros?: bigint; maxDurationMs: number }>;
  readonly enabled: boolean;
  readonly policyFingerprint: string;
}

export type UsageBudgetScope =
  | Readonly<{ kind: "runtime" }>
  | Readonly<{ kind: "session"; sessionRef: ExactRef<"session"> }>;

export interface UsageBudgetLimits {
  readonly maxInputTokens?: number;
  readonly maxOutputTokens?: number;
  readonly maxTotalTokens?: number;
  readonly maxCostMicros?: bigint;
}

export interface UsageBudgetConfigureInput {
  readonly budgetId: string;
  readonly scope: UsageBudgetScope;
  readonly expectedRevision: number;
  readonly limits: UsageBudgetLimits;
  readonly enabled: boolean;
  readonly unknownUsagePolicy: "fail_closed" | "allow_with_warning";
  readonly idempotencyKey: string;
}

export interface UsageBudgetSnapshot {
  readonly ref: ExactRef<"usage-budget">;
  readonly scope: UsageBudgetScope;
  readonly limits: UsageBudgetLimits;
  readonly enabled: boolean;
  readonly unknownUsagePolicy: "fail_closed" | "allow_with_warning";
  readonly state: "active" | "limit_reached" | "usage_unknown" | "disabled";
  readonly observedReceiptRefs: readonly ExactRef<"usage-receipt">[];
  readonly aggregateDigest: string;
}

export interface UsageBudgetEvaluateInput {
  readonly budgetRef: ExactRef<"usage-budget">;
  readonly expectedRevision: number;
  readonly proposedMaximum: UsageBudgetLimits;
  readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
  readonly idempotencyKey: string;
}

export interface UsageBudgetDecisionReceipt {
  readonly budgetRef: ExactRef<"usage-budget">;
  readonly decision: "allow" | "deny" | "allow_with_warning";
  readonly reasonCode: "within_limit" | "limit_reached" | "usage_unknown";
  readonly observedAggregateDigest: string;
  readonly proposedMaximumDigest: string;
  readonly receiptDigest: string;
}

export interface UsageReceipt {
  readonly ref: ExactRef<"usage-receipt">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly modelRef: ExactRef<"model">;
  readonly providerRef: ExactRef<"provider">;
  readonly provenance: "reported" | "estimated" | "unknown";
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly costMicros: bigint | null;
  readonly estimateRuleVersion?: string;
}

export interface UsageQuery {
  readonly fromMs: number;
  readonly toMs: number;
  readonly modelRef?: ExactRef<"model">;
  readonly providerRef?: ExactRef<"provider">;
  readonly limit: number;
  readonly cursor?: string;
}

export interface UsageSummaryQuery extends Omit<UsageQuery, "limit" | "cursor"> {}
export interface UsageSummary {
  readonly receiptCount: number;
  readonly reportedCostMicros: bigint;
  readonly estimatedCostMicros: bigint;
  readonly unknownCostCount: number;
}
```

所有 mutation input 都包含 `idempotencyKey`；update/replace/delete/default 都包含 `expectedRevision`。Owner/principal 由 Runtime 注入，不是 public input。

## Canonical Provider port

```ts
export interface ProviderAdapterDescriptor {
  readonly providerId: string;
  readonly semanticVersion: string;
  readonly implementationFingerprint: string;
  readonly capabilities: Readonly<{
    streaming: boolean;
    toolCalls: boolean;
    nativeStructuredOutput: boolean;
    reasoningMetadata: boolean;
  }>;
}

export interface CanonicalModelRequest {
  readonly callId: string;
  readonly resolution: ModelResolutionReceipt;
  readonly messages: readonly CanonicalModelMessage[];
  readonly structuredMode: StructuredMode;
  readonly maxOutputTokens?: number;
}

export interface ProviderWireRequest {
  readonly routeKey: string;
  readonly method: "POST";
  readonly publicHeaders: readonly Readonly<{ name: string; value: string }>[];
  readonly body: Uint8Array;
  readonly bodyDigest: string;
}

export type ProviderWireFrame =
  | Readonly<{ sequence: number; kind: "response_start"; status: number; publicHeaders: readonly Readonly<{ name: string; value: string }>[] }>
  | Readonly<{ sequence: number; kind: "body"; bytes: Uint8Array }>
  | Readonly<{ sequence: number; kind: "response_end" }>;

export interface ProviderStreamState {
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly callId: string;
  readonly nextWireSequence: number;
  readonly stateDigest: string;
}

export type CanonicalModelEvent =
  | Readonly<{ kind: "started" }>
  | Readonly<{ kind: "text_delta"; text: string }>
  | Readonly<{ kind: "reasoning_metadata"; summary: string }>
  | Readonly<{ kind: "tool_call_delta"; callId: string; name?: string; argumentsText?: string }>
  | Readonly<{ kind: "usage"; inputTokens: number | null; outputTokens: number | null; provenance: "reported" | "estimated" | "unknown" }>
  | Readonly<{ kind: "finished"; finishReason: "stop" | "length" | "tool_calls" }>
  | Readonly<{ kind: "failed"; failure: ProviderFailure }>
  | Readonly<{ kind: "cancelled" }>
  | Readonly<{ kind: "reconciliation_required"; reasonCode: string }>;

export interface CanonicalModelResult {
  readonly terminal: "finished" | "failed" | "cancelled" | "reconciliation_required";
  readonly textResourceRef?: ExactRef<"result-resource">;
  readonly usage?: Readonly<{ inputTokens: number | null; outputTokens: number | null; provenance: "reported" | "estimated" | "unknown" }>;
  readonly resultFingerprint: string;
}

export interface ProviderFailure {
  readonly code: "AUTH" | "RATE_LIMIT" | "INVALID_REQUEST" | "UNAVAILABLE" | "TIMEOUT" | "PROTOCOL" | "UNKNOWN";
  readonly retryEligible: boolean;
  readonly dispatchKnown: boolean;
  readonly status?: number;
  readonly retryAfterMs?: number;
  readonly causeRef?: string;
}

export interface ProviderAdapter {
  readonly descriptor: ProviderAdapterDescriptor;
  normalizeRequest(input: CanonicalModelRequest): ProviderWireRequest;
  consume(frame: ProviderWireFrame, state: ProviderStreamState): Readonly<{
    state: ProviderStreamState;
    events: readonly CanonicalModelEvent[];
  }>;
  finalize(state: ProviderStreamState): CanonicalModelResult;
  classify(error: unknown): ProviderFailure;
}


export interface ProviderAdapterRegistry {
  attach(input: Readonly<{
    descriptor: ProviderAdapterDescriptor;
    adapter: ProviderAdapter;
  }>): Promise<Readonly<{
    ref: ExactRef<"provider-adapter">;
    runtimeInstanceId: string;
    implementationFingerprint: string;
    receiptDigest: string;
  }>>;
  detach(input: Readonly<{
    ref: ExactRef<"provider-adapter">;
    expectedFingerprint: string;
  }>): Promise<void>;
  resolve(input: Readonly<{
    ref: ExactRef<"provider-adapter">;
    expectedFingerprint: string;
  }>): ProviderAdapter;
}

export interface ModelNetworkHostPort {
  dispatch(input: {
    readonly adapterRef: ExactRef<"provider-adapter">;
    readonly credentialUseTokenRef: string;
    readonly enforcementLeaseRef: string;
    readonly request: ProviderWireRequest;
    readonly connectTimeoutMs: number;
    readonly idleTimeoutMs: number;
    readonly totalTimeoutMs: number;
    readonly signal?: AbortSignal;
  }): AsyncIterable<ProviderWireFrame>;
}
```

`ProviderWireRequest/Frame` 是 adapter-internal、不能从 public entrypoint 导出或进入 event/error/evidence。

```ts
export interface ModelDomainError extends Error {
  readonly code:
    | "PROVIDER_INVALID" | "PROVIDER_VERSION_CONFLICT" | "PROVIDER_CAPABILITY_INVALID"
    | "ATTACHMENT_MISMATCH" | "CREDENTIAL_INVALID" | "CREDENTIAL_NOT_FOUND"
    | "CREDENTIAL_UNAVAILABLE" | "CREDENTIAL_REVISION_CONFLICT" | "REAUTH_REQUIRED"
    | "IDEMPOTENCY_CONFLICT" | "MODEL_NOT_FOUND" | "MODEL_RESOLUTION_AMBIGUOUS"
    | "MODEL_CAPABILITY_MISMATCH" | "MODEL_REF_STALE" | "REVISION_CONFLICT"
    | "MODEL_INPUT_INVALID" | "NETWORK_DENIED" | "NETWORK_ENFORCEMENT_UNAVAILABLE"
    | "MODEL_TIMEOUT" | "MODEL_CANCELLED" | "PROVIDER_ERROR"
    | "OUTPUT_VALIDATION_FAILED" | "RECONCILIATION_REQUIRED" | "USAGE_QUERY_INVALID"
    | "CURSOR_INVALID" | "USAGE_UNAVAILABLE" | "FAILOVER_POLICY_INVALID"
    | "FAILOVER_EXHAUSTED" | "FAILOVER_NOT_ALLOWED" | "MODEL_AVAILABILITY_UNAVAILABLE"
    | "MODEL_DIAGNOSTIC_NOT_FOUND"
    | "MODEL_DIAGNOSTIC_DENIED" | "MODEL_DIAGNOSTIC_TIMEOUT"
    | "MODEL_DIAGNOSTIC_CANCELLED" | "MODEL_DIAGNOSTIC_INTERRUPTED"
    | "MODEL_DIAGNOSTIC_PERSISTENCE_FAILED" | "MODEL_FALLBACK_OWNER_UNAVAILABLE"
    | "MODEL_FALLBACK_SOURCE_NOT_RETRYABLE"
    | "MODEL_FALLBACK_NO_CANDIDATE" | "MODEL_FALLBACK_CANDIDATE_STALE"
    | "MODEL_FALLBACK_NOT_AUTHORIZED" | "USAGE_BUDGET_NOT_FOUND"
    | "USAGE_BUDGET_REVISION_CONFLICT" | "USAGE_BUDGET_EXCEEDED"
    | "USAGE_BUDGET_UNKNOWN" | "MODEL_ENDPOINT_INVALID" | "MODEL_ENDPOINT_DENIED"
    | "MODEL_ENDPOINT_NOT_FOUND" | "MODEL_ENDPOINT_REVISION_CONFLICT"
    | "MODEL_ENDPOINT_BINDING_STALE" | "MODEL_ENDPOINT_UNAVAILABLE";
  readonly retry: "never" | "same_operation" | "new_operation" | "after_reauth" | "after_policy_change";
  readonly recovery: "fix_input" | "refresh_ref" | "reauthenticate" | "retry_as_new" | "reconcile" | "contract_review";
  readonly providerRef?: ExactRef<"provider">;
  readonly modelRef?: ExactRef<"model">;
  readonly operationRef?: ExactRef<"operation">;
  readonly causeRef?: string;
}
```

## Contract 表

| Contract ID | Surface | Exact input/output | Error codes | Mock / consumers | Version |
|---|---|---|---|---|---|
| CTR-ITEM-03-001 | Provider adapter attachment | exact provider id + semantic adapter version + capabilities + implementation fingerprint；返回 process-local exact attachment receipt | `PROVIDER_INVALID`、`PROVIDER_VERSION_CONFLICT`、`PROVIDER_CAPABILITY_INVALID`、`ATTACHMENT_MISMATCH` | scripted adapter/stream；composition | adapter protocol `1.0`; implementation exact |
| CTR-ITEM-03-002 | `runtime.credentials` | create/replace one-way secret ingress；inspect/delete exact ref；返回 opaque snapshot/mutation receipt | `CREDENTIAL_INVALID`、`CREDENTIAL_NOT_FOUND`、`CREDENTIAL_UNAVAILABLE`、`CREDENTIAL_REVISION_CONFLICT`、`REAUTH_REQUIRED`、`IDEMPOTENCY_CONFLICT` | opaque vault；settings/Host/ITEM-30 | credential schema 1；public SemVer |
| CTR-ITEM-03-003 | `runtime.models` / resolve | typed model CRUD/default；resolve exact ref 或 purpose+requirements；返回 immutable snapshot/receipt | `MODEL_NOT_FOUND`、`MODEL_RESOLUTION_AMBIGUOUS`、`MODEL_CAPABILITY_MISMATCH`、`MODEL_REF_STALE`、`REVISION_CONFLICT` | deterministic catalog；Function/Agent/four consumers | model schema 1；receipt schema 1 |
| CTR-ITEM-03-004 | `runtime.modelCalls.start` | session ref、resolution receipt、canonical messages/resource refs、structured mode、timeouts/budget/key；返回 ITEM-04 OperationHandle + canonical event cursor | `MODEL_INPUT_INVALID`、`NETWORK_DENIED`、`NETWORK_ENFORCEMENT_UNAVAILABLE`、`MODEL_TIMEOUT`、`MODEL_CANCELLED`、`PROVIDER_ERROR`、`OUTPUT_VALIDATION_FAILED`、`RECONCILIATION_REQUIRED` | scripted provider + virtual clock；Function/Agent/direct consumer | call protocol 1；Operation schema from ITEM-04 |
| CTR-ITEM-03-005 | Usage/cost receipt ledger（P0） | terminal Attempt + exact Model/Provider refs + reported/estimated/unknown values/rule version；append immutable receipt、按 exact ref read；不含 time/filter/trend query | `USAGE_UNAVAILABLE`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED` | deterministic append ledger；budget/ModelCall | receipt schema 1；P0 canonical usage truth |
| CTR-ITEM-03-006 | `runtime.modelFailoverPolicies`（P1, disabled-by-default） | `freeze/get`；ordered exact resolution receipts、closed eligible codes、`maxAttempts ∈ [1,8]`、positive total budget、explicit `enabled`；返回 immutable exact-ref snapshot；P1 `ModelCallStartInput.failoverPolicyRef` 的首项须等于 active resolution | `FAILOVER_POLICY_INVALID`、`FAILOVER_EXHAUSTED`、`FAILOVER_NOT_ALLOWED`、`IDEMPOTENCY_CONFLICT` | deterministic multi-provider driver；future Agent policy | experimental schema 1；P0 不实现/不 export |
| CTR-ITEM-03-007 | model availability | exact Model ref 或 owner-bound page；derived five-state snapshot | `MODEL_NOT_FOUND`、`MODEL_AVAILABILITY_UNAVAILABLE` | isolated-source availability；native App/ITEM-24 | availability schema 1；P0；no UI route |
| CTR-ITEM-03-008 | explicit fallback advice / confirmation（P1） | canonical failed Operation+Attempt+Model evidence、required capabilities、retry digest；returns exact ready candidates/revision then no-dispatch confirmation receipt | `MODEL_FALLBACK_OWNER_UNAVAILABLE`、`MODEL_FALLBACK_SOURCE_NOT_RETRYABLE`、`MODEL_FALLBACK_NO_CANDIDATE`、`MODEL_FALLBACK_CANDIDATE_STALE`、`MODEL_FALLBACK_NOT_AUTHORIZED` | changing catalog fixture；Function/Agent/ITEM-30 | advice schema 1；P1；never silent/automatic |
| CTR-ITEM-03-009 | usage budget | Runtime/session scope、CAS/key、closed limits + unknown policy；evaluation binds immutable usage refs and proposed maximum | `USAGE_BUDGET_NOT_FOUND`、`USAGE_BUDGET_REVISION_CONFLICT`、`USAGE_BUDGET_EXCEEDED`、`USAGE_BUDGET_UNKNOWN`、`IDEMPOTENCY_CONFLICT` | monotonic usage ledger；ModelCall/Function/Agent | budget/decision schema 1；denial before dispatch |
| CTR-ITEM-03-010 | model diagnostic（P1） | exact Model ref、fixed minimal connectivity probe、session/key/deadline；through normal Operation/Host policy；durable receipt/history | `MODEL_DIAGNOSTIC_NOT_FOUND`、`MODEL_DIAGNOSTIC_DENIED`、`MODEL_DIAGNOSTIC_TIMEOUT`、`MODEL_DIAGNOSTIC_CANCELLED`、`MODEL_DIAGNOSTIC_INTERRUPTED`、`MODEL_DIAGNOSTIC_PERSISTENCE_FAILED` | scripted diagnostic；native App/ITEM-24 | diagnostic schema 1；P1 independent release gate；no UI route |
| CTR-ITEM-03-011 | local/custom OpenAI-compatible endpoint（P1） | typed locator + exact adapter/model refs + CAS/key → Host-issued opaque endpoint snapshot/binding receipt；HTTPS public或 HTTP(S) loopback only | `MODEL_ENDPOINT_INVALID`、`MODEL_ENDPOINT_DENIED`、`MODEL_ENDPOINT_NOT_FOUND`、`MODEL_ENDPOINT_REVISION_CONFLICT`、`MODEL_ENDPOINT_BINDING_STALE`、`MODEL_ENDPOINT_UNAVAILABLE` | Host URL-policy matrix + loopback server；local model/custom provider | endpoint schema 1；P1；M-09 owner |
| CTR-ITEM-03-012 | usage detail/trend query（P1） | Runtime-derived owner、time/model/provider filter、`limit ∈ [1,200]`、cursor；只读 CTR-ITEM-03-005 receipts → stable page/summary | `USAGE_QUERY_INVALID`、`CURSOR_INVALID`、`USAGE_UNAVAILABLE` | deterministic ledger projection；diagnostics/App analytics adapter | query schema 1；P1；U-01 owner；不改变 receipt truth |

## Model Call ownership 与状态

1. `ModelCallApi.start` 调用 ITEM-04 `OperationCommandPort.prepare(kind="model_call")`；ITEM-04 返回唯一 Operation。
2. dispatch 前，ITEM-03 取得 exact resolution、credential use token 和 ITEM-12 enforcement lease，再调用 ITEM-04 `beginAttempt` 写 dispatch fence。
3. canonical frames 通过 ITEM-04 EventJournal append；ITEM-03 不创建 sequence/cursor/emitter。
4. terminal result/usage/resource refs 通过 ITEM-04 `settleAttempt` 原子提交。dispatch 后结果未知时只能 `markAttemptUnknown`。
5. 若 Runtime/Session 有 active UsageBudget，ITEM-03 在 `beginAttempt` 前自动计算 CTR-ITEM-03-009 decision；`deny` 不 dispatch，`allow_with_warning` 必须进入安全 event metadata。

## Limits、errors 与版本

- message count `∈ [1, 1024]`；inline UTF-8 part 每项最大 256 KiB；更大或 binary 必须 exact ResultResource ref；总 canonical request metadata 最大 1 MiB。
- timeout：connect `∈ [100, 120000]ms`、idle `∈ [100, 300000]ms`、total `∈ [100, 1800000]ms`，且 `connect≤total`、`idle≤total`。
- stream canonical event 顺序：`started`，零或多 `text_delta|reasoning_metadata|tool_call_delta`，零或一 `usage`，恰好一个 `finished|failed|cancelled|reconciliation_required`。
- usage provenance closed union `reported|estimated|unknown`；unknown value 必须 `null`，不能填 0。Estimate 包含 immutable rule version。
- P0 Usage owner 只 append/read exact immutable receipt；time/model/provider pagination 与 summarize/trend 是 P1 CTR-ITEM-03-012。P1 query 失败不能改变 Attempt/receipt/budget state，P0 public facade 不导出 `UsageApi`。
- `native_required` capability 不足在 dispatch fence 前失败；`validated_json` 依次执行 syntax→schema→semantic validation。
- Public errors 只有 stable code、provider/model/operation refs、retry/recovery 与 causeRef；无 prompt、response、header、endpoint userinfo、secret/raw frame。
- Availability 的五态逐 Model 隔离计算：一个 credential/provider/diagnostic source 失败只能令相关 Model `error|unknown`，不得把其他项清空或把 unknown 投影成 ready。Diagnostic 固定最小 probe、走 ITEM-12 policy 与 ITEM-04 Operation；crash 后 unknown 不自动重发。
- Diagnostic probe payload 是 SDK 内部固定常量，`maxOutputTokens=1`；public input 不能提供 prompt、endpoint 或 network relaxation。Receipt `providerCode` 必须匹配 `[A-Z0-9_.:-]{1,64}`，cause body/stack 只以 `causeRef` 保存。
- ModelEndpoint locator 禁止 userinfo/query/fragment、raw header/credential 与 arbitrary request path。public HTTPS 每次 DNS/redirect 重验并拒绝 private/link-local/metadata；HTTP 仅允许 literal loopback/`localhost` 且 Host 在 connect 时复验目标仍为 loopback。非 loopback private network 永远拒绝。Snapshot 只暴露 safe origin/fingerprint/opaque ref；binding 与 Model resolution 冻结 exact endpoint revision。endpoint unavailable 不 fallback 到 provider default，diagnostic 不能扩大 endpoint policy。
- Fallback advice 是可丢弃的只读派生物；candidate 只含非 failed ref、`ready`、authorized、capability-compatible exact resolution，按 `(providerRef.id, modelRef.id, modelRef.revision)` 排序。`suggestionRevision` 绑定 source refs/failure/retry digest/完整 candidate fingerprints；confirmation 全量重验。它不 dispatch、不 reopen old Operation，只有消费者显式调用 ITEM-04 retry/new Operation。
- UsageBudget aggregate 对 usage ref 去重并只消费 immutable receipts；unknown 永不计为 0。所有 active Runtime-scope 与 matching Session-scope budget 取交集：任一 `deny` 即 deny，否则保留全部 warning refs。active token budget 下 call 必须给 `maxOutputTokens`；active cost budget 下缺 pricing 得 `usage_unknown`。`fail_closed` 返回 deny，`allow_with_warning` 返回显式 warning，任一结果都不自行 pause/stop Agent，避免成为第二 Run owner。
- NX-MDL/DLG model picker、diagnostic dialog、fallback banner 与 status-bar presentation 不进入 Model domain。App 通过本 Item immutable snapshots/receipts + ITEM-04 status + ITEM-27 typed AppData/view profile 组合；排除 route/UI state 不得削弱 connectivity、effective availability、diagnostic history 或 explicit fallback recovery。
- `ModelDomainError.code`、credential state、structured mode、canonical event kind 与 receipt schema version 都是 closed discriminant；新增成员为 additive minor，删除或改变既有语义触发 contract review。
