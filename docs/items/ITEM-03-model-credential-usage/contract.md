# ITEM-03 Model Credential Usage Contracts

Contract version：`1.0.0-rc.10`；credential record schema：`1`；model catalog schema：`1`；canonical call protocol：`1`；usage receipt schema：`1`。

## Public types 与 methods

```ts
export type CredentialState = "ready" | "reauth_required" | "unavailable" | "deleted";
export type StructuredMode =
  | { readonly kind: "none" }
  | { readonly kind: "native_required"; readonly outputContract: ExactRef<"contract"> }
  | { readonly kind: "validated_json"; readonly outputContract: ExactRef<"contract"> };

export interface CredentialSnapshot {
  readonly ref: ExactRef<"credential">;
  readonly providerId: string;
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
  delete(input: ModelDeleteInput): Promise<ModelDeleteReceipt>;
  get(ref: ExactRef<"model">): Promise<ModelSnapshot>;
  list(input: ModelListInput): Promise<StablePage<ModelSnapshot>>;
  getPurposeBinding(purpose: string): Promise<ModelPurposeBindingSnapshot>;
  bindPurpose(input: BindModelPurposeInput): Promise<ModelPurposeBindingReceipt>;
  clearPurposeBinding(input: ClearModelPurposeBindingInput): Promise<ModelPurposeBindingReceipt>;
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

`CredentialCreateInput.secret` 与 `CredentialReplaceInput.secret` **直接使用 CTR-ITEM-02-005 唯一拥有的** `SecretIngress { readonly plaintext: Uint8Array }`。ITEM-03 不声明第二个同名类型、不接受 `bytes/mediaType` alias，也不把 string/base64/env/path 作为 secret 输入。

```ts

export interface CredentialCreateInput {
  readonly providerId: string;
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

export type CredentialMutationReceipt =
  | Readonly<{
      ref: ExactRef<"credential">;
      state: "ready";
      /** Safe domain receipt digest；never a plaintext/private Host-input fingerprint. */
      receiptDigest: `sha256:${string}`;
      keyDestroyed?: never;
      cleanup?: never;
    }>
  | Readonly<{
      ref: ExactRef<"credential">;
      state: "deleted";
      receiptDigest: `sha256:${string}`;
      keyDestroyed: true;
      cleanup: "pending" | "complete";
    }>;

export type CredentialErrorCode =
  | "CREDENTIAL_INVALID"
  | "CREDENTIAL_NOT_FOUND"
  | "CREDENTIAL_UNAVAILABLE"
  | "CREDENTIAL_REVISION_CONFLICT"
  | "REAUTH_REQUIRED"
  | "IDEMPOTENCY_CONFLICT"
  | "RECONCILIATION_REQUIRED";

/** Internal single error-policy owner；not exported from any public SDK entrypoint. */
export declare function createCredentialDomainError(code: CredentialErrorCode): ModelDomainError;

/** Internal application Port；not exported from any public SDK entrypoint. */
export interface CredentialHostPort {
  writeSecret(input: Readonly<{
    owner: OwnerScope;
    credentialRef: ExactRef<"credential">;
    secret: SecretIngress;
    idempotencyKey: string;
  }>): Promise<Readonly<{
    secureContentRef: ExactRef<"secure-content">;
    /** Domain-separated digest over safe SecureContent receipt fields；not a secret fingerprint. */
    receiptDigest: `sha256:${string}`;
  }>>;
  authorizeUse(input: Readonly<{
    owner: OwnerScope;
    credentialRef: ExactRef<"credential">;
    secureContentRef: ExactRef<"secure-content">;
    purpose: "provider_auth";
    requestDigest: `sha256:${string}`;
  }>): Promise<Readonly<{
    credentialUseTokenRef: string;
    expiresAtMs: number;
    receiptDigest: `sha256:${string}`;
  }>>;
  destroySecret(input: Readonly<{
    owner: OwnerScope;
    credentialRef: ExactRef<"credential">;
    secureContentRef: ExactRef<"secure-content">;
    idempotencyKey: string;
  }>): Promise<Readonly<{
    keyDestroyed: true;
    cleanup: "pending" | "complete";
    receiptDigest: `sha256:${string}`;
  }>>;
}

/** Internal-only adapter；not exported from any public SDK entrypoint. */
export declare function createCredentialHostTauriAdapter(input: Readonly<{
  secureContent: SecureContentHostPort;
}>): CredentialHostPort;

/** Durable domain definition stored through the accepted ITEM-06 typed Admin service. */
export interface CredentialDefinitionV1 {
  readonly schemaVersion: 1;
  readonly providerId: string;
  readonly label: string;
  readonly phase: "provisioning" | "ready" | "reauth_required" | "rotation_pending" | "cleanup_pending" | "deletion_pending";
  readonly activeSecureContentRef?: ExactRef<"secure-content">;
  readonly pendingSecureContentRef?: ExactRef<"secure-content">;
  readonly retiringSecureContentRef?: ExactRef<"secure-content">;
  readonly hostReceiptDigest?: `sha256:${string}`;
  readonly lastSafeFailureRef?: string;
}

/** Closed reducer input for the concrete Credential Admin registration. */
export type CredentialPatchV1 =
  | Readonly<{ kind: "commit_provision"; activeSecureContentRef: ExactRef<"secure-content">; hostReceiptDigest: `sha256:${string}` }>
  | Readonly<{ kind: "record_provision_failure"; lastSafeFailureRef: string }>
  | Readonly<{ kind: "begin_rotation"; activeSecureContentRef: ExactRef<"secure-content"> }>
  | Readonly<{ kind: "commit_rotation"; activeSecureContentRef: ExactRef<"secure-content">; retiringSecureContentRef: ExactRef<"secure-content">; hostReceiptDigest: `sha256:${string}` }>
  | Readonly<{ kind: "restore_rotation"; activeSecureContentRef: ExactRef<"secure-content">; lastSafeFailureRef: string }>
  | Readonly<{ kind: "complete_cleanup"; destroyedSecureContentRef: ExactRef<"secure-content">; hostReceiptDigest: `sha256:${string}` }>
  | Readonly<{ kind: "begin_delete"; activeSecureContentRef: ExactRef<"secure-content"> }>
  | Readonly<{ kind: "require_reauth"; lastSafeFailureRef: string }>;

/** Durable internal record；public inspect projects only CredentialSnapshot. */
export interface CredentialRecordV1 extends CredentialDefinitionV1 {
  readonly ref: ExactRef<"credential">;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface CredentialUseReceipt {
  readonly credentialRef: ExactRef<"credential">;
  readonly credentialUseTokenRef: string;
  readonly expiresAtMs: number;
  readonly receiptDigest: `sha256:${string}`;
}

/** Internal application service；only CredentialApi is exported by the public facade. */
export interface CredentialAdminService extends CredentialApi {
  authorizeUse(input: Readonly<{
    ref: ExactRef<"credential">;
    requestDigest: `sha256:${string}`;
  }>): Promise<CredentialUseReceipt>;
}

export type CredentialTypedAdminPort = Pick<
  TypedAdminService<"credential", CredentialDefinitionV1, CredentialPatchV1, never, CredentialSnapshot>,
  "create" | "update" | "delete" | "get"
>;

export interface CredentialAdminDependencies {
  readonly owner: OwnerScope;
  readonly admin: CredentialTypedAdminPort;
  readonly host: CredentialHostPort;
}

/** Internal module factory；not re-exported from `@prologue/sdk`. */
export declare function createCredentialAdminService(
  dependencies: CredentialAdminDependencies,
): CredentialAdminService;
```

`CredentialSnapshot` 与 `CredentialMutationReceipt` 均不得返回 `activeSecureContentRef`、`pendingSecureContentRef`、`retiringSecureContentRef` 或其他 secure-content ref；这些 ref 只存在于 internal record、Port 调用与 Host receipt 中。

`provisioning`、`rotation_pending` 与 `deletion_pending` 对外投影 `unavailable`，且 `authorizeUse` 必须为零 Host call；`cleanup_pending` 已有新的 `activeSecureContentRef`，对外投影 `ready`，只允许新调用使用该 ref，同时后台/重放继续销毁 `retiringSecureContentRef`；`reauth_required` 对外同名并拒绝 use。delete 必须先 CAS 为 `deletion_pending` 保留待销毁 opaque ref并阻断新 use，Host key destruction 已证明后才提交 ITEM-06 tombstone；ITEM-06 tombstone 是 `deleted` 的唯一 durable truth，不在 `CredentialDefinitionV1` 复制第二个 `tombstoned` phase。

### Credential → SecureContent Host adapter exact semantics

`createCredentialHostTauriAdapter` 只是 ITEM-03 domain port 到 accepted CTR-ITEM-02-005 `SecureContentHostPort` 的无状态绑定；它不直接调用 Tauri `invoke`，不拥有 Keychain/AEAD/SQLite/token/idempotency state，也不证明传入的 Port 一定来自真实 Tauri Host。生产 composition 只有在 accepted WO-ITEM-02-008 的 `createTauriHost().secureContent` 与真实 Host 验收同时成立时，才能声称 macOS Keychain/AEAD 证据；scripted Port 只证明映射 parity。

- factory input 必须是 closed exact plain `{secureContent}`；构造时分别捕获并 bind `write`、`authorizeUse`、`destroy`，之后不重新读取可变方法属性。返回 object own methods exact 为 `writeSecret|authorizeUse|destroySecret` 并冻结；无 generic dispatch、read/export/debug 或 test control。
- 每个 command 重新验证 closed exact owner、`ExactRef<"credential">`、`ExactRef<"secure-content">`、request digest、idempotency key 与 `SecretIngress` shape。它不重新读取、复制、hash、base64 encode、比较或缓存 plaintext；ACT-005 的 working copy、CTR-ITEM-02-005 的 transport copy与 ACT-008 native copy各由自己的 `finally`/native guard zeroize。
- `writeSecret` 的 AAD 是固定 UTF-8 string：`prologue-credential-aad-v1:{"kind":"credential","id":<JSON credentialRef.id>,"revision":<credentialRef.revision>}`，JSON key order exact 如写；owner 不重复进入该字符串，因为 CTR-ITEM-02-005 会独立把 owner namespace、secure-content ref/revision 与 AAD 绑定进 AEAD。caller 不能传 AAD/header/endpoint。
- `writeSecret` 一一调用 `secureContent.write({owner,aad,secret,idempotencyKey})`，把 returned `ref` 投影为 `secureContentRef`。`receiptDigest` exact 为 SHA-256 of UTF-8 `"prologue-credential-host-write-receipt-v1\0" + canonicalJson({credentialRef,secureContentRef,secureContentReceiptDigest})`；canonical JSON 使用固定 key order、exact ref field order `kind,id,revision`、无空白。SecureContent private plaintext-input HMAC、AAD digest、ciphertext digest与 key 永不返回 Credential/JS。
- `authorizeUse` 一一调用 `secureContent.authorizeUse({owner,ref:secureContentRef,purpose:"provider_auth",requestDigest})`。输出只含原 credential ref、opaque `credentialUseTokenRef=useTokenRef`、Host expiry 与 SHA-256 of UTF-8 `"prologue-credential-host-authorize-receipt-v1\0" + canonicalJson({credentialRef,credentialUseTokenRef,expiresAtMs,requestDigest})`；adapter不能读取、消费、延长或缓存 token。
- `destroySecret` 一一调用 `secureContent.destroy({owner,ref:secureContentRef,expectedRevision:secureContentRef.revision,idempotencyKey})`，要求返回 ref 同 id、revision exact `N+1`、`keyDestroyed=true`、cleanup closed 且 key exact 相等。输出的 digest是 SHA-256 of UTF-8 `"prologue-credential-host-destroy-receipt-v1\0" + canonicalJson({credentialRef,secureContentRef,destroyedSecureContentRef,keyDestroyed,cleanup,idempotencyKey})`；adapter不把 cleanup pending 误报 complete，也不自行继续 cleanup。
- 同 key/same native-ledger input identity 时，adapter允许再次调用同一 native command并返回原 SecureContent receipt；不可逆 write/destroy effect count不得增加。同 key/different secret仍由 native private HMAC ledger返回`IDEMPOTENCY_CONFLICT`。JS 无 secret fingerprint，不能在 Host 前 shortcut、比较或伪造 replay。
- adapter 没有 signal/timeout/timer/queue/retry。Host Promise settle前调用保持 pending；transport loss、malformed success、purge uncertain或其他无法证明的 native outcome不自动发第二 command。Runtime restart后旧 use token不得恢复；只可由上层基于 durable credential phase用新 Runtime重新 authorize。

Host safe error 必须经唯一 `createCredentialDomainError` 重建为 `ModelDomainError`，不得复制第二 error class/policy，也不得把 raw RuntimeHostError、message、stack、safeRef、causeRef、currentRevision、AAD、secret、token 或 command payload透出。exact mapping如下；未列出的 unknown/contract-violating rejection按该 operation 的 `RECONCILIATION_REQUIRED` 处理，且不自动 retry：

| Host code | `writeSecret` | `authorizeUse` | `destroySecret` |
|---|---|---|---|
| `RUNTIME_OPTIONS_INVALID` | `CREDENTIAL_INVALID` | `CREDENTIAL_INVALID` | `CREDENTIAL_INVALID` |
| `HOST_CAPABILITY_MISSING` / `HOST_COMMAND_MISSING` / `RUNTIME_NOT_READY` / `SECURE_CONTENT_UNAVAILABLE` / `CLOCK_UNSAFE` | `CREDENTIAL_UNAVAILABLE` | `CREDENTIAL_UNAVAILABLE` | `CREDENTIAL_UNAVAILABLE` |
| `KEY_NOT_FOUND` / `AAD_MISMATCH` | `RECONCILIATION_REQUIRED` | `REAUTH_REQUIRED` | `RECONCILIATION_REQUIRED` |
| `IDEMPOTENCY_CONFLICT` | `IDEMPOTENCY_CONFLICT` | `IDEMPOTENCY_CONFLICT` | `IDEMPOTENCY_CONFLICT` |
| `PURGE_UNCERTAIN` / `HOST_TRANSPORT_UNAVAILABLE` / `HOST_RESPONSE_INVALID` | `RECONCILIATION_REQUIRED` | `RECONCILIATION_REQUIRED` | `RECONCILIATION_REQUIRED` |

`createCredentialDomainError` 对七个 code 的 exact policy如下；返回错误不得含 `providerId/modelRef/operationRef/causeRef`，并由同一 domain module统一冻结安全 shape：

| Credential code | `retry` | `recovery` |
|---|---|---|
| `CREDENTIAL_INVALID` | `never` | `fix_input` |
| `CREDENTIAL_NOT_FOUND` | `never` | `refresh_ref` |
| `CREDENTIAL_UNAVAILABLE` | `same_operation` | `reconcile` |
| `CREDENTIAL_REVISION_CONFLICT` | `never` | `refresh_ref` |
| `REAUTH_REQUIRED` | `after_reauth` | `reauthenticate` |
| `IDEMPOTENCY_CONFLICT` | `never` | `fix_input` |
| `RECONCILIATION_REQUIRED` | `never` | `reconcile` |

当真实 Tauri Host 被使用时，唯一 native command 仍是 accepted 15-command ACL中的 `secure_write_v1`、`secure_authorize_use_v1`、`secure_destroy_v1`，consumer只显式授权`prologue-host:default`；本 Item 不增加 `credential_*` command、permission、Rust module、Keychain service/account或第二 Host state owner。

```ts

export interface ModelCapabilities {
  readonly input: readonly ("text" | "image")[];
  readonly toolCalls: boolean;
  readonly nativeStructuredOutput: boolean;
  readonly reasoning: "none" | "optional" | "required";
  readonly maxInputTokens?: number;
  readonly maxOutputTokens?: number;
  readonly options: ModelOptionCapabilities;
}

export interface ModelOptionCapabilities {
  readonly temperature?: Readonly<{ min: number; max: number }>;
  readonly topP?: Readonly<{ min: number; max: number }>;
  readonly stopSequences?: Readonly<{ maxItems: number; maxUtf8BytesPerItem: number }>;
  readonly seed: boolean;
  readonly toolChoice: readonly ("auto" | "none" | "required" | "exact_tool")[];
  readonly parallelToolCalls: boolean;
  readonly reasoningEfforts: readonly ("minimal" | "low" | "medium" | "high" | "xhigh")[];
}

/** Safe, durable data derived from an accepted ProviderAdapterDescriptor. No callback/runtime id. */
export interface ProviderAdapterBindingV1 {
  readonly schemaVersion: 1;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly descriptor: Readonly<ProviderAdapterDescriptor>;
  readonly descriptorDigest: `sha256:${string}`;
}

export interface ModelDefinition {
  readonly modelId: string;
  readonly provider: ProviderAdapterBindingV1;
  readonly credentialRef: ExactRef<"credential">;
  readonly providerModelName: string;
  readonly capabilities: ModelCapabilities;
  readonly pricing?: Readonly<{
    currency: "USD";
    inputUsdMicrosPerMillion: number;
    outputUsdMicrosPerMillion: number;
    priceVersion: string;
  }>;
  readonly enabled: boolean;
}

export interface ModelSnapshot extends ModelDefinition {
  readonly ref: ExactRef<"model">;
  readonly fingerprint: `sha256:${string}`;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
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

export interface BindModelPurposeInput {
  readonly purpose: string;
  readonly modelRef: ExactRef<"model">;
  /** 0 creates the unique durable row; 1..2147483646 CAS-updates it. */
  readonly expectedBindingRevision: number;
  readonly idempotencyKey: string;
}

export interface ClearModelPurposeBindingInput {
  readonly purpose: string;
  /** Positive exact revision of the singleton purpose catalog. */
  readonly expectedBindingRevision: number;
  readonly idempotencyKey: string;
}

export interface ModelPurposeBindingSnapshot {
  readonly purpose: string;
  readonly modelRef: ExactRef<"model">;
  readonly bindingRevision: number;
  readonly bindingFingerprint: `sha256:${string}`;
  readonly catalogFingerprint: `sha256:${string}`;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface ModelListInput {
  readonly enabled?: boolean;
  readonly providerId?: string;
  readonly adapterRef?: ExactRef<"provider-adapter">;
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
  readonly providerId: string;
  readonly credentialRef: ExactRef<"credential">;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly adapterDescriptorDigest: `sha256:${string}`;
  /** Exact provider-side model name copied from the accepted Model revision. */
  readonly providerModelName: string;
  readonly modelFingerprint: string;
  readonly capabilityFingerprint: string;
  readonly source: "exact" | "purpose_binding";
  readonly purposeBindingRevision?: number;
  readonly receiptDigest: `sha256:${string}`;
}

export interface ModelMutationReceipt {
  readonly ref: ExactRef<"model">;
  readonly snapshot: ModelSnapshot;
  readonly commandFingerprint: `sha256:${string}`;
  readonly changedFieldsDigest: `sha256:${string}`;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
}

export interface ModelDeleteReceipt {
  readonly previousRef: ExactRef<"model">;
  readonly tombstoneRef: ExactRef<"model">;
  readonly commandFingerprint: `sha256:${string}`;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
}

export type ModelPurposeBindingReceipt =
  | Readonly<ModelPurposeBindingSnapshot & {
      state: "bound";
      commandFingerprint: `sha256:${string}`;
      changedFieldsDigest: `sha256:${string}`;
      mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
    }>
  | Readonly<{
      purpose: string;
      state: "unbound";
      bindingRevision: number;
      catalogFingerprint: `sha256:${string}`;
      createdAtMs: number;
      updatedAtMs: number;
      commandFingerprint: `sha256:${string}`;
      changedFieldsDigest: `sha256:${string}`;
      mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
    }>;

export interface ModelPurposeBindingEntryV1 {
  readonly purpose: string;
  readonly modelRef: ExactRef<"model">;
}

/** The single durable codec registered under Admin kind "model". */
export type ModelCatalogDefinitionV1 =
  | Readonly<{
      schemaVersion: 1;
      entryType: "model";
      model: ModelDefinition;
    }>
  | Readonly<{
      schemaVersion: 1;
      entryType: "purpose_catalog";
      bindings: readonly ModelPurposeBindingEntryV1[];
    }>;

export type ModelCatalogPatchV1 =
  | Readonly<{
      schemaVersion: 1;
      entryType: "model";
      replacement: ModelDefinition;
    }>
  | Readonly<{
      schemaVersion: 1;
      entryType: "purpose_catalog";
      operation:
        | Readonly<{ kind: "bind"; purpose: string; modelRef: ExactRef<"model"> }>
        | Readonly<{ kind: "clear"; purpose: string }>;
    }>;

export type ModelCatalogFilterV1 =
  | Readonly<{
      schemaVersion: 1;
      entryType: "model";
      enabled?: boolean;
      providerId?: string;
      adapterRef?: ExactRef<"provider-adapter">;
    }>
  | Readonly<{
      schemaVersion: 1;
      entryType: "purpose_catalog";
    }>;

export type ModelCatalogSummaryV1 =
  | Readonly<{
      schemaVersion: 1;
      entryType: "model";
      snapshot: ModelSnapshot;
    }>
  | Readonly<{
      schemaVersion: 1;
      entryType: "purpose_catalog";
      purposeCatalog: Readonly<{
        ref: ExactRef<"model">;
        fingerprint: `sha256:${string}`;
        bindings: readonly ModelPurposeBindingEntryV1[];
        createdAtMs: number;
        updatedAtMs: number;
      }>;
    }>;

export type ModelAdminErrorCode =
  | "MODEL_INPUT_INVALID"
  | "MODEL_ALREADY_EXISTS"
  | "MODEL_NOT_FOUND"
  | "MODEL_REVISION_CONFLICT"
  | "MODEL_ADMIN_UNAVAILABLE"
  | "IDEMPOTENCY_CONFLICT"
  | "CURSOR_INVALID"
  | "RECONCILIATION_REQUIRED";

/** Source-internal single Model Admin policy owner; never exported by a package entrypoint. */
export declare function createModelAdminError(code: ModelAdminErrorCode): ModelDomainError;

export type ModelCatalogAdminPort = Pick<
  TypedAdminService<
    "model",
    ModelCatalogDefinitionV1,
    ModelCatalogPatchV1,
    ModelCatalogFilterV1,
    ModelCatalogSummaryV1
  >,
  "create" | "update" | "delete" | "get" | "list"
>;

/** Internal registration/composition; owner/store/clock are Runtime-derived and never public input. */
export declare function createModelAdminRegistration(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
}>): ModelCatalogAdminPort;

export interface ModelAdminService {
  create(input: ModelCreateInput): Promise<ModelMutationReceipt>;
  update(input: ModelUpdateInput): Promise<ModelMutationReceipt>;
  delete(input: ModelDeleteInput): Promise<ModelDeleteReceipt>;
  get(ref: ExactRef<"model">): Promise<ModelSnapshot>;
  list(input: ModelListInput): Promise<StablePage<ModelSnapshot>>;
  getPurposeBinding(purpose: string): Promise<ModelPurposeBindingSnapshot>;
  bindPurpose(input: BindModelPurposeInput): Promise<ModelPurposeBindingReceipt>;
  clearPurposeBinding(input: ClearModelPurposeBindingInput): Promise<ModelPurposeBindingReceipt>;
}

export declare function createModelAdminService(input: Readonly<{
  admin: ModelCatalogAdminPort;
}>): ModelAdminService;
```

### CTR-ITEM-03-003 exact Model catalog semantics

`ACT-ITEM-03-007` 只拥有 typed catalog CRUD 与 purpose binding；它不 resolve adapter、不检查 Credential readiness、不 freeze、不创建 attachment use lease，也不 dispatch。`WO-ITEM-06-005` 因此不是 ACT-007 的直接前置；exact freeze/use guard 是 ACT-008 的前置和唯一职责。

#### Durable identity 与唯一 owner

- `providerId` 是 CTR-ITEM-03-001 descriptor 中的稳定业务 identity，不存在、也不得新增 `ExactRef<"provider">` registry。Credential只持久化同规则 `providerId`；Model持久化完整 `ProviderAdapterBindingV1`。
- `ProviderAdapterBindingV1` 由 `createProviderAdapterBinding` 从 validated descriptor确定性生成；`adapterRef` 必须等于 CTR-ITEM-03-001 的 `providerId + semanticVersion` ref，`descriptorDigest`必须重算相等。只允许 descriptor/ref/digest进入 durable row；adapter callback、object identity、`runtimeInstanceId`、attachment receipt/use token不得持久化。
- catalog restart 后 binding仍可验证，但不表示 callback 已重附着。ACT-008 必须要求同一完整 descriptor exact reattach；missing/mismatch fail closed。不得按 providerId、modelId、registry iteration order或最新版本另选 adapter。
- Model create/update只验证其行内 binding、credential exact-ref syntax与 capability narrowing，不读取 Credential row或process registry，也不声称跨资源完整性。ACT-008 在使用前 exact读 Credential并验证 `credential.providerId === model.provider.descriptor.providerId`。missing/stale/mismatch只令 resolution失败，不回写catalog。
- 唯一 Admin registration 是 kind=`"model"`、definition/filter/summary schema=`"1"`、registrationVersion=`1`、stable sort=`["id","revision"]`、delete capability=`"enabled"`、delete policy=`"preserve_frozen_snapshot"`。`admin-registration.ts` 是 codec/registration与Model no-active declaration唯一 owner；target-row production adapter factory只来自accepted ITEM-06 `createNoActiveReferenceTruthAdapter`，application不得直取Store。

#### Resource identity、purpose binding 与 CAS

- Model row ID exact 为 `"model:" + modelId`。`modelId` 为 1～128 UTF-8 bytes、regex `^[a-z0-9]+(?:[._-][a-z0-9]+)*$`。create只产生revision 1；update/delete要求 `ref.id` exact匹配该前缀且 `ref.revision===expectedRevision`。
- purpose为 1～64 UTF-8 bytes、同一regex。唯一purpose truth是kind=`"model"`、ID exact=`"model-purpose-bindings"`的singleton `purpose_catalog` row；其`bindings`最多128项，按purpose UTF-16 code-unit严格升序且唯一，每项closed `{purpose,modelRef}`。它与Model row共享同一codec、Store与ITEM-06 mutation ledger，不是JS Map、第二registry或第二transaction owner。
- purpose binding 是**弱选择事实**，不是active reference/use授权。首次`bindPurpose`要求`expectedBindingRevision=0`并创建singleton；之后bind/clear把closed purpose operation和由expected revision构成的singleton exact ref直接交给同一Admin update，prepare reducer只在shared ledger判定非replay之后读取current row并对整个singleton做单-row CAS。bind插入/替换一项，clear删除一项但保留空singleton，永不tombstone，因此之后可重新绑定；new-key no-op稳定拒绝，same-key A→B→A replay在任何catalog query/resource read前由ITEM-06 ledger返回原receipt。application不得先query current catalog再决定mutation。
- `getPurposeBinding`和ACT-008只以internal filter `{schemaVersion:1,entryType:"purpose_catalog"}`、limit=1、无cursor读取首个raw row。ID `model-purpose-bindings`按accepted code-unit sort严格早于所有`model:` IDs，所以首个raw page的one-row match或empty就是singleton的完整current truth；不得跟随cursor、overscan或latest/name lookup。
- bind/clear不预读或更新目标Model。它可与Model delete同时各自提交，故允许留下stale entry；ACT-008读到missing/disabled/stale target必须拒绝。Model delete无需跨行更新catalog，也不得以普通多行transaction伪造原子性。
- purpose binding不阻止Model delete，且ACT-007没有其他active reference creation path；P0 Model registration因此硬编码closed declaration `{schemaVersion:1,kind:"model",registrationVersion:1,contractId:"CTR-ITEM-03-003",activeReferenceCreatePaths:"none"}`，并消费accepted ITEM-06 `createNoActiveReferenceTruthAdapter({owner,store,declaration})`。guard/digest/target-row commit语义及其唯一实现owner均为 ITEM-06；ITEM-03 不复制preimage、Store mapping或第二adapter。未来新增active relation前必须先改此Contract并替换为domain transaction adapter，不能继续声称no-active。

#### Closed validation 与 canonical bytes

所有public/internal input、codec value、summary和receipt必须是plain closed own-data-property graph；missing/extra/symbol/inherited/accessor/class/proxy/coercion、显式`undefined`、non-finite或mutable alias全部拒绝。返回值detached/deep-frozen。公共optional字段只能缺省，不能显式为`undefined`。

- `providerModelName`沿用CTR-ITEM-03-001的1～128-byte safe规则。Credential/adapter refs使用accepted exact-ref validator。
- `ModelCapabilities.input`、`toolChoice`、`reasoningEfforts`须按CTR-ITEM-03-001固定enum order排序且无重复；tokens是integer `1..2147483647`；temperature范围在`0..2`、topP在`0..1`且`min<=max`；所有limits为positive safe integer。逐字段narrowing exact为：input/toolChoice/reasoningEfforts均为descriptor集合子集；`toolCalls/nativeStructuredOutput/seed/parallelToolCalls`只有descriptor同字段true时Model才可true；Model reasoning=`optional|required`要求descriptor `reasoningMetadata=true`，`none`总允许；Model temperature/topP range存在时descriptor range必须存在且完整包住；stop limits不得超过descriptor。Model token maxima是model-specific bounded事实，因为descriptor不声明token window；不能反向扩大其他能力。
- pricing缺省或exact `{currency:"USD",inputUsdMicrosPerMillion,outputUsdMicrosPerMillion,priceVersion}`；两个金额是integer `0..Number.MAX_SAFE_INTEGER`，version是1～64-byte safe token。无float currency arithmetic。
- definition canonical JSON固定键序为 `modelId,provider,credentialRef,providerModelName,capabilities,pricing,enabled`；binding固定 `schemaVersion,adapterRef,descriptor,descriptorDigest`；capabilities固定 `input,toolCalls,nativeStructuredOutput,reasoning,maxInputTokens,maxOutputTokens,options`；options固定 `temperature,topP,stopSequences,seed,toolChoice,parallelToolCalls,reasoningEfforts`。optional缺省在canonical JSON中写literal `null`。ExactRef键序固定`kind,id,revision`，descriptor沿用CTR-ITEM-03-001；无空白、UTF-8、ECMAScript `JSON.stringify` string/finite-number lexical form。
- `ModelCatalogDefinitionV1` canonical bytes为 UTF-8 prefix `prologue-model-catalog-definition-v1\0` + variant canonical JSON；model variant固定键序`schemaVersion,entryType,model`，purpose-catalog variant固定`schemaVersion,entryType,bindings`，entry固定`purpose,modelRef`。最大65536 bytes。
- patch canonical bytes为 UTF-8 prefix `prologue-model-catalog-patch-v1\0` + exact patch canonical JSON：Model variant固定键序`schemaVersion,entryType,replacement`且replacement使用model definition canonical JSON；purpose variant固定键序`schemaVersion,entryType,operation`，bind operation键序`kind,purpose,modelRef`，clear键序`kind,purpose`。patch fingerprint是其SHA-256。update不允许variant转换；Model `replacement.modelId`必须与current modelId一致；purpose reducer对current sorted entries应用bind/clear后重建完整sorted/unique/bounded definition，new-key no-op稳定拒绝。
- changed field names表示typed command的replacement intent，不要求ledger前读取current：Model create固定=`modelId,provider,credentialRef,providerModelName,capabilities,pricing,enabled`；Model full-replacement update固定=`provider,credentialRef,providerModelName,capabilities,pricing,enabled`；purpose catalog create/update固定=`bindings`。digest exact为 SHA-256 of UTF-8 `"prologue-model-changed-fields-v1\0" + JSON.stringify(names)`。actual no-op只由ledger miss后的prepare reducer比较current判定；不得为计算digest先读resource。
- filter canonical JSON固定`schemaVersion,entryType,enabled,providerId,adapterRef`，不适用/缺省字段写null；最大4096 bytes。summary canonical JSON固定`schemaVersion,entryType,snapshot,purposeCatalog`，不适用variant写null；最大65536 bytes。query只按definition facts exact match，不读registry/credential；public Model list只构造model variant filter。
- 每个public binding projection的`bindingFingerprint` exact为SHA-256 of `UTF8("prologue-model-purpose-binding-v1\0") || FRAME(canonicalExactRefBytes(purposeCatalogRef,"model")) || FRAME(UTF8(purpose)) || FRAME(canonicalExactRefBytes(modelRef,"model"))`；`bindingRevision=purposeCatalogRef.revision`、`catalogFingerprint=AdminSnapshot.fingerprint`。clear receipt只含`state="unbound"`且没有`modelRef/bindingFingerprint`。
- ITEM-06 generic command、definition/snapshot/query/delete fingerprints与ledger identity保持其accepted preimage；本domain只提供上述canonical definition、patch fingerprint与changed-fields digest，不能复制或改写generic preimage。

#### Projection、错误与 failure policy

Model public CRUD只接受/返回model variant；crafted singleton exact ref对`get/update/delete`与absent同形 `MODEL_NOT_FOUND`。Purpose API只经上述one-row first-page query访问purpose-catalog variant。public Model list恰好投影ITEM-06一个raw page，允许因跳过singleton/tombstone得到sparse/empty page，并原样保留Host cursor；不得overscan或缓存第二cursor。

| Source code | Model code |
|---|---|
| Admin `ADMIN_INPUT_INVALID|QUERY_INVALID`；Host `RUNTIME_OPTIONS_INVALID` | `MODEL_INPUT_INVALID` |
| Admin `RESOURCE_ALREADY_EXISTS` | `MODEL_ALREADY_EXISTS` |
| Admin `RESOURCE_NOT_FOUND|RESOURCE_TOMBSTONED`；Host `NOT_FOUND` | `MODEL_NOT_FOUND` |
| Admin `REVISION_CONFLICT|REF_STALE|FINGERPRINT_MISMATCH`；Host `REVISION_CONFLICT` | `MODEL_REVISION_CONFLICT` |
| Admin/Host `IDEMPOTENCY_CONFLICT` | `IDEMPOTENCY_CONFLICT` |
| Admin/Host `CURSOR_INVALID` | `CURSOR_INVALID` |
| Host `STORAGE_UNAVAILABLE|CLOCK_UNSAFE|HOST_TRANSPORT_UNAVAILABLE` | `MODEL_ADMIN_UNAVAILABLE` |
| Admin `CONTRACT_MISMATCH|RESOURCE_IN_USE|DELETE_NOT_ALLOWED`；Host `STORAGE_CORRUPT|HOST_RESPONSE_INVALID`；foreign/malformed/unknown error | `RECONCILIATION_REQUIRED` |

`createModelAdminError`唯一冻结policy：`MODEL_INPUT_INVALID=(never,fix_input)`、`MODEL_ALREADY_EXISTS=(never,fix_input)`、`MODEL_NOT_FOUND=(never,refresh_ref)`、`MODEL_REVISION_CONFLICT=(never,refresh_ref)`、`MODEL_ADMIN_UNAVAILABLE=(same_operation,reconcile)`、`IDEMPOTENCY_CONFLICT=(never,fix_input)`、`CURSOR_INVALID=(never,refresh_ref)`、`RECONCILIATION_REQUIRED=(never,reconcile)`。返回Admin error own enumerable keys exact为`name,code,retry,recovery`，其中`name="ModelDomainError"`、`message===code`、`stack=undefined`且object frozen。错误不得含definition/filter/cursor、owner、raw ref/currentRevision/cause、path、callback或secret；same-owner/cross-owner/absent同形。结果不确定不自动重放；caller只可用原idempotency key重新进入ITEM-06 durable ledger并接受原terminal receipt或显式对账错误。

```ts
export type CanonicalModelPart =
  | Readonly<{ kind: "text"; text: string }>
  | Readonly<{ kind: "resource"; ref: ExactRef<"result-resource">; mediaType: string }>
  | Readonly<{ kind: "tool_call"; toolCallId: string; name: string; argumentsText: string }>
  | Readonly<{ kind: "tool_result"; toolCallId: string; resourceRef?: ExactRef<"result-resource">; text?: string }>;

export interface CanonicalModelMessage {
  readonly role: "system" | "user" | "assistant" | "tool";
  readonly parts: readonly CanonicalModelPart[];
}

export interface ModelToolDefinition {
  readonly toolRef: ExactRef<"tool">;
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonSchema;
  readonly schemaFingerprint: string;
}

export type ModelToolChoice =
  | Readonly<{ kind: "auto" | "none" | "required" }>
  | Readonly<{ kind: "exact_tool"; toolRef: ExactRef<"tool"> }>;

export interface ModelCallOptions {
  readonly maxOutputTokens?: number;
  readonly temperature?: number;
  readonly topP?: number;
  readonly stopSequences?: readonly string[];
  readonly seed?: number;
  readonly toolChoice?: ModelToolChoice;
  readonly parallelToolCalls?: boolean;
  readonly reasoningEffort?: "minimal" | "low" | "medium" | "high" | "xhigh";
}

export interface ModelOptionResolutionReceipt {
  readonly schemaVersion: 1;
  readonly modelRef: ExactRef<"model">;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly requestedOptionsFingerprint: string;
  readonly effectiveOptionsFingerprint: string;
  readonly toolDefinitionsFingerprint: string;
  readonly capabilityFingerprint: string;
  readonly unsupportedFields: readonly string[];
}

export interface ModelCallStartInput<T> {
  readonly sessionRef: ExactRef<"session">;
  readonly resolution: ModelResolutionReceipt;
  readonly messages: readonly CanonicalModelMessage[];
  readonly toolDefinitions: readonly ModelToolDefinition[];
  readonly structuredMode: StructuredMode;
  readonly options: ModelCallOptions;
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
  readonly providerId: string;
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
  readonly providerId?: string;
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

所有 mutation input 都包含 `idempotencyKey`；update/replace/delete包含`expectedRevision`，bind/clear包含`expectedBindingRevision`。Owner/principal 由 Runtime 注入，不是 public input。

## Canonical Provider port

```ts
export interface ProviderAdapterDescriptor {
  readonly protocolVersion: 1;
  readonly providerId: string;
  readonly semanticVersion: string;
  readonly implementationFingerprint: string;
  readonly capabilities: ProviderAdapterCapabilities;
}

export interface ProviderAdapterCapabilities {
  readonly input: readonly ("text" | "image")[];
  readonly streaming: boolean;
  readonly toolCalls: boolean;
  readonly nativeStructuredOutput: boolean;
  readonly reasoningMetadata: boolean;
  readonly options: ModelOptionCapabilities;
}

export interface ProviderAttachmentReceipt {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"provider-adapter">;
  readonly runtimeInstanceId: string;
  readonly descriptorDigest: `sha256:${string}`;
  readonly implementationFingerprint: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}

export declare function validateProviderAdapterDescriptor(
  input: unknown
): Readonly<ProviderAdapterDescriptor>;
export declare function providerAdapterDescriptorDigest(
  input: ProviderAdapterDescriptor
): `sha256:${string}`;
export declare function canonicalProviderAdapterDescriptorBytes(
  input: ProviderAdapterDescriptor
): Uint8Array;
export declare function createProviderAdapterBinding(
  input: ProviderAdapterDescriptor
): Readonly<ProviderAdapterBindingV1>;
export declare function validateProviderAdapterBinding(
  input: unknown
): Readonly<ProviderAdapterBindingV1>;
export declare function validateProviderWireFrame(input: unknown): Readonly<ProviderWireFrame>;
export declare function validateCanonicalModelEvents(
  input: unknown
): readonly CanonicalModelEvent[];
export declare function validateProviderFailure(input: unknown): Readonly<ProviderFailure>;

export interface ResolvedStructuredOutput {
  readonly kind: "native_required" | "validated_json";
  readonly outputContract: ExactRef<"contract">;
  readonly schema: JsonSchema;
  readonly schemaFingerprint: `sha256:${string}`;
}

export interface CanonicalModelRequest {
  readonly callId: string;
  readonly resolution: ModelResolutionReceipt;
  readonly messages: readonly CanonicalModelMessage[];
  readonly toolDefinitions: readonly ModelToolDefinition[];
  readonly structuredMode: StructuredMode;
  /** Present iff structuredMode is not none; produced by the Contract owner, never by an adapter. */
  readonly resolvedStructuredOutput?: ResolvedStructuredOutput;
  readonly options: ModelCallOptions;
  readonly optionResolution: ModelOptionResolutionReceipt;
}

export interface ProviderWireRequest {
  readonly routeKey: string;
  readonly method: "POST";
  readonly publicHeaders: readonly Readonly<{ name: string; value: string }>[];
  readonly body: Uint8Array;
  readonly bodyDigest: `sha256:${string}`;
}

export type ProviderWireFrame =
  | Readonly<{ sequence: number; kind: "response_start"; status: number; publicHeaders: readonly Readonly<{ name: string; value: string }>[] }>
  | Readonly<{ sequence: number; kind: "body"; bytes: Uint8Array }>
  | Readonly<{ sequence: number; kind: "response_end" }>;

export interface ProviderStreamState {
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly callId: string;
  readonly phase: "awaiting_response" | "streaming" | "ended" | "failed";
  readonly nextWireSequence: number;
  readonly bufferedBytes: number;
  readonly stateDigest: string;
}

export interface PreparedProviderCall<State extends ProviderStreamState = ProviderStreamState> {
  readonly request: ProviderWireRequest;
  readonly state: State;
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
  readonly code: "AUTH" | "RATE_LIMIT" | "INVALID_REQUEST" | "CONTENT_FILTER" | "UNAVAILABLE" | "TIMEOUT" | "PROTOCOL" | "UNKNOWN";
  readonly retryEligible: boolean;
  readonly dispatchKnown: boolean;
  readonly status?: number;
  readonly retryAfterMs?: number;
  readonly causeRef?: string;
}

export interface ProviderAdapter<State extends ProviderStreamState = ProviderStreamState> {
  readonly descriptor: ProviderAdapterDescriptor;
  prepare(input: CanonicalModelRequest): PreparedProviderCall<State>;
  consume(frame: ProviderWireFrame, state: State): Readonly<{
    state: State;
    events: readonly CanonicalModelEvent[];
  }>;
  finalize(state: State): CanonicalModelResult;
  classify(error: unknown): ProviderFailure;
}

export interface ProviderAdapterRegistry {
  attach(input: Readonly<{
    descriptor: ProviderAdapterDescriptor;
    adapter: ProviderAdapter;
  }>): ProviderAttachmentReceipt;
  detach(input: Readonly<{
    ref: ExactRef<"provider-adapter">;
    expectedFingerprint: string;
  }>): void;
  resolve(input: Readonly<{
    ref: ExactRef<"provider-adapter">;
    expectedFingerprint: string;
  }>): ProviderAdapter;
}

export declare function createProviderAdapterRegistry(input: Readonly<{
  runtimeInstanceId: string;
}>): ProviderAdapterRegistry;
```

### Descriptor, attachment 与 stream exact semantics

- 所有 validator input 必须是 plain closed exact object/array；missing/extra/symbol/inherited/accessor/class/proxy/coercion 都拒绝。返回 object与普通array必须重建并递归冻结。非空 `Uint8Array` 在 JavaScript 中不可物理 freeze；每个 byte view 必须 copy、绝不保留 caller-owned buffer/view、纳入相邻 request/state digest，并由下一消费者在使用前复算。只写 `Readonly<Uint8Array>`、只 freeze 外层对象或信任未复算 digest 均不满足不可变合同。
- `providerId` 是 1～128 UTF-8 bytes 的 lowercase ASCII stable id，exact regex `^[a-z0-9]+(?:[._-][a-z0-9]+)*$`；`semanticVersion` 是 1～64 bytes 的 exact SemVer 2.0.0；`implementationFingerprint`必须是 lowercase `sha256:<64 hex>`。不 trim、不接受 `v` prefix/range/leading-zero/coercion。
- `capabilities.input` 是按 UTF-16 code-unit 升序且无重复的 closed set；`options.toolChoice` 与 `reasoningEfforts` 也必须排序且无重复。range 两端必须 finite，`min <= max`；limit 必须 safe integer。未声明即不支持，不得用 provider/model name 补默认。
- descriptor digest 用 UTF-8 `"prologue-provider-adapter-descriptor-v1\0" + canonical-json(descriptor)` 做 SHA-256。canonical JSON 键顺序固定为 `protocolVersion,providerId,semanticVersion,implementationFingerprint,capabilities`，capabilities 与 options 也按合同声明顺序逐项连接；数组使用已验证的 code-unit 顺序。禁止 locale sort、通用 serializer 自决定键顺序或平台换行。
- attachment identity digest 用 UTF-8 `"prologue-provider-adapter-ref-v1\0" + providerId + "\0" + semanticVersion`；ref 固定为 `{kind:"provider-adapter",id:"provider-adapter:" + <64 lowercase hex>,revision:1}`。`receiptDigest` 用域隔离前缀 `prologue-provider-attachment-receipt-v1\0` 绑定 ref、runtimeInstanceId、descriptorDigest 和 implementationFingerprint。
- `canonicalProviderAdapterDescriptorBytes`只返回上项descriptor canonical JSON的fresh copied bytes；`createProviderAdapterBinding`重用同一validator/bytes/ref算法并返回deep-frozen `{schemaVersion:1,adapterRef,descriptor,descriptorDigest}`。`validateProviderAdapterBinding`必须closed-parse persisted shape、重算三项并拒绝任一漂移。它们不捕获adapter object、runtimeInstanceId、receipt或registry状态，也不public export。
- `createProviderAdapterRegistry` 只接受 CTR-ITEM-02-002 已验证的 safe ASCII `runtimeInstanceId`。attach 必须先验证 input descriptor 与 `adapter.descriptor` canonical bytes 相等，再记录 object identity。同 adapter object/同 descriptor 重放返回原 receipt；同 providerId+version/不同 fingerprint 返回 `PROVIDER_VERSION_CONFLICT`；同 fingerprint 但 descriptor 或 object 不同返回 `ATTACHMENT_MISMATCH`。
- detach 保留 tombstone；同 ref+fingerprint 重复 detach 是无副作用幂等，其他 mismatch 一律 `ATTACHMENT_MISMATCH`。detached ref 的 resolve/重 attach 永久拒绝，只能用新 Runtime/registry 重新组装。Registry 不持久化、不联网、不读 environment/path/clock/random。
- `ModelResolutionReceipt.providerModelName` 必须由 accepted exact Model revision复制并进入 resolution `receiptDigest`；长度 `1..128` UTF-8 bytes，符合 `^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$`，不 trim/default，不得从 `modelRef.id`、provider id、endpoint或环境推导。Adapter只消费该值，不查询 Model registry。
- `CanonicalModelPart` 的 role/part 组合由 closed validator冻结：`tool_call` 只允许 assistant，`tool_result` 只允许 tool；`toolCallId` 为 `1..128` safe ASCII且同一 request 内唯一，Tool name符合 `^[A-Za-z_][A-Za-z0-9_-]{0,63}$`。每个 Tool `schemaFingerprint` exact 为 `sha256("prologue-model-tool-schema-v1\0" + canonicalJson(inputSchema))`；Adapter可以进一步收窄自身能力，但不能重新解释 canonical part或自行选择schema hash。
- `structuredMode.kind="none"` 时 `resolvedStructuredOutput` 必须缺失；其他 mode 时必须存在、exact ref相等、schema为已由 Contract owner closed/canonical验证的复制值且 `schemaFingerprint` exact 为 `sha256("prologue-model-output-schema-v1\0" + canonicalJson(schema))`。Adapter不能自行读取 Contract registry、附件或 callback，也不能把 `native_required` 静默降级。
- `prepare` 必须产生 copied/frozen `ProviderWireRequest` 和 initial state：`phase="awaiting_response"`、`nextWireSequence=0`、`bufferedBytes=0`；`adapterRef` exact 等于 request.resolution.adapterRef，`callId` exact 等于 request.callId。caller 不能另行 mint state。
- `ProviderWireRequest.body` 是 `1..1,048,576` bytes 的 copied `Uint8Array`；`bodyDigest` exact 为 lowercase SHA-256 of UTF-8/bytes `"prologue-provider-wire-body-v1\0" + body`。Host dispatch 前必须复算 digest；body view 被 caller 改过即零 network dispatch。routeKey、public headers与body都必须由 adapter确定性产生；不得携带 endpoint、credential、authorization、cookie或任意 Host header。
- wire envelope 必须严格为 `response_start(sequence=0) → body(sequence+1)* → response_end(sequence+1)`。status 是 integer `100..599`；public header 最多 64 个，name 符合 `^[a-z0-9][a-z0-9-]{0,127}$`，value 为 0～4096 safe ASCII bytes 且禁 `authorization|proxy-authorization|cookie|set-cookie|x-api-key`；body frame 是 1～65536 bytes 的 copied `Uint8Array`。
- duplicate/gap/reorder/body-before-start/second-start/frame-after-end 必须产生 terminal `failed(PROTOCOL)`，不调用 provider retry、不丢帧或调整 sequence。partial buffer 不得超 262144 bytes，单次 consume 不得产生超过 256 events；超限同样 terminal PROTOCOL。`finalize` 只在 `ended|failed` 调用，提前 finalize 是 PROTOCOL。
- canonical event/failure 是 closed discriminant。token/status/retryAfter/sequence/buffer count 必须为 bounded safe integer；`causeRef` 为 1～256 safe ASCII opaque ref。`ProviderFailure` 不得含 message/stack/raw error/header/body/prompt/response；`classify` 对任意 unknown 只返回 closed safe failure，不抛 raw cause。
- ACT-001 不把上述 internal types/registry 从 `@prologue/sdk`或子路径导出。它们只由 Runtime composition 与 ITEM-03 后续 Actions 使用；ACT-019 仍不得 public-export adapter registry/raw wire/protocol fixture。

## Built-in OpenAI Chat Completions adapter `1.0.0`

```ts
export interface OpenAIChatToolAccumulator {
  readonly index: number;
  readonly callId: string;
  readonly name: string;
  readonly argumentsText: string;
}

export interface OpenAIChatStreamState extends ProviderStreamState {
  readonly pendingSseBytes: Uint8Array;
  readonly responseId?: string;
  readonly finishReason?: "stop" | "length" | "tool_calls" | "content_filter";
  readonly refusalSeen: boolean;
  readonly usage?: Readonly<{ inputTokens: number; outputTokens: number }>;
  readonly toolCalls: readonly OpenAIChatToolAccumulator[];
  readonly doneSeen: boolean;
  readonly terminalEventEmitted: boolean;
  readonly outputDigest: `sha256:${string}`;
}

/** Internal-only shared engine configuration; not exported from any package entrypoint. */
export interface OpenAIChatCompletionsDialectConfig {
  readonly schemaVersion: 1;
  readonly dialectId: "openai-chat-completions-v1" | "openai-compatible-chat-completions-v1";
  readonly descriptor: Readonly<ProviderAdapterDescriptor>;
  readonly routeKey: "openai.chat-completions.v1" | "openai-compatible.chat-completions.v1";
  readonly messageContentMode: "typed_text_parts" | "concatenated_text";
  readonly maxOutputTokensField: "max_completion_tokens" | "max_tokens";
  readonly toolDefinitionStrict: boolean;
  readonly structuredOutputMode: "json_schema_and_json_object" | "json_object_only";
  readonly reasoningDeltaField: null | "reasoning_content";
  readonly insufficientSystemResourceFailure: boolean;
}

export declare function createOpenAIChatCompletionsDialectAdapter(
  config: Readonly<OpenAIChatCompletionsDialectConfig>
): ProviderAdapter<OpenAIChatStreamState>;

export declare const OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR:
  Readonly<ProviderAdapterDescriptor>;

export declare function createOpenAIChatCompletionsAdapter():
  ProviderAdapter<OpenAIChatStreamState>;
```

### Descriptor 与 request bytes

- `openai-chat-completions-core.ts` 是该协议族唯一 request/SSE/state/error engine；`openai.ts` 只是 exact descriptor/config wrapper。config 是 plain closed object，两个 dialect discriminant 与所有 enum/boolean/descriptor/route 组合都必须严格验证并复制冻结；config canonical digest进入 state/result fingerprint。它不能携带 callback、endpoint、header、credential、arbitrary field mapper或动态 parser hook。该 core 是 internal module，不得从 `@prologue/sdk` 或任一 public subpath 导出。
- descriptor exact identity 是 `providerId="openai"`、`semanticVersion="1.0.0"`、`implementationFingerprint="sha256:bfb5653717578fd8fdb104487afe8e7e246d9d341411bff0121d2064ca92cd39"`。Capabilities exact：`input=["text"]`、`streaming=true`、`toolCalls=true`、`nativeStructuredOutput=true`、`reasoningMetadata=false`；temperature `0..2`、topP `0..1`、stop最多4项/每项1..1024 UTF-8 bytes、seed=true、toolChoice=`["auto","exact_tool","none","required"]` code-unit排序、parallelToolCalls=true、reasoningEfforts=`["high","low","medium","minimal","xhigh"]` code-unit排序。它不声称 image/audio/document、Responses API 或可见 reasoning summary。
- `prepare` 返回 `routeKey="openai.chat-completions.v1"`、POST、唯一 public header `{name:"content-type",value:"application/json"}`。body 是下面映射的 strict canonical JSON UTF-8；任意 object keys 用 UTF-16 code-unit 升序、array 保持语义顺序、primitive用标准 JSON lexical form、无 whitespace/BOM/newline。禁止调用 input `toJSON`/getter或序列化未验证 object。
- top-level required keys：`messages`、`model=resolution.providerModelName`、`n=1`、`stream=true`、`stream_options={include_usage:true}`。Optional keys只按 closed option存在：`max_completion_tokens`、`parallel_tool_calls`、`reasoning_effort`、`response_format`、`seed`、`stop`、`temperature`、`tool_choice`、`tools`、`top_p`；没有其他 body key、provider default或 hostname/model-name special case。
- system/user text parts按原顺序转为 `{type:"text",text}` array。assistant只接受 text + `tool_call`：text array或无 text 时 `content=null`，tool call为 `{id,type:"function",function:{name,arguments}}`。tool role必须恰好一个 text-bearing `tool_result`且无 resourceRef，映射 `{role:"tool",tool_call_id,content}`。v1.0任何 `resource`、resource-only tool result、空/错误 role组合、duplicate call id/name/ref均 `PROVIDER_INVALID`且不产生 request。
- Tool definitions保持输入顺序，先复算 `sha256("prologue-model-tool-schema-v1\0" + canonicalJson(inputSchema))`，再 exact mapping为 `{type:"function",function:{name,description,parameters:inputSchema,strict:true}}`。`tool_choice` 的 auto/none/required为同名string；`exact_tool`必须按 exact toolRef找到唯一 Tool并映射 `{type:"function",function:{name}}`，找不到/重复为 `PROVIDER_CAPABILITY_INVALID`。
- `native_required` 先复算 `sha256("prologue-model-output-schema-v1\0" + canonicalJson(schema))`，再映射 `response_format={type:"json_schema",json_schema:{name,schema,strict:true}}`；name为 `schema_` 加 `sha256("prologue-openai-json-schema-name-v1\0" + canonicalJson(exact outputContract ref))` 前32 hex。`validated_json`映射 `{type:"json_object"}`但不改变下游强制验证。resolved schema/ref/fingerprint缺失或漂移都 `PROVIDER_CAPABILITY_INVALID`、request=0。

### SSE、Tool、usage 与终态

- state object/普通array每次 consume均重建、递归冻结；nested typed bytes每次copy且不共享buffer。pending SSE bytes最大262,144；adapter只能保存 partial SSE、safe ids/counts、Tool argument正文与digest，不保存 Error/header或向公共层暴露raw body。`stateDigest`用 `prologue-openai-chat-state-v1\0` 绑定safe字段、pending-bytes digest、Tool accumulator digest与outputDigest；每次 consume 入口先重算，不匹配即单一PROTOCOL且不解析tampered bytes。
- 200 `response_start` 只在存在恰好一个 `content-type` 且 value exact 为 `text/event-stream` 或 `text/event-stream; charset=utf-8` 时产生一次 `started`；缺失、重复、大小写/空白修复或其他 media type 均terminal `PROTOCOL`。body bytes可以在任意 frame/UTF-8位置切分。Parser用fatal UTF-8，接受一致的LF或CRLF event delimiter；每个event恰好一个 `data: ` line。`[DONE]`是唯一control payload。bare CR、delimiter混用、comment/`event|id|retry`、multiline data、空payload、invalid JSON、trailing payload或DONE后body均terminal `PROTOCOL`。
- raw ChatCompletionChunk只消费bounded字段：id、choice index0 的 assistant role/content/tool_calls/finish_reason、final empty-choices usage。请求固定n=1，因此multiple/nonzero choice拒绝；deprecated function_call、finish后delta、response id drift、Tool index gap、id/name drift、duplicate finish/usage/DONE都terminal `PROTOCOL`。其他bounded provider metadata可以忽略但不得复制到canonical值或evidence。
- text按chunk原序产生 `text_delta`。Tool call index范围0..127且首次必须连续从0出现并给出safe id/name；后续delta复用已验证id/name并append argumentsText。每个delta产生一个 `tool_call_delta`；arguments仍是正文string，不在adapter中parse为可执行Tool input。
- finish只接受 `stop|length|tool_calls|content_filter`。stop/length/tool_calls先存入state；final usage chunk可在finish后到达。`[DONE]`时产生恰好一个usage：有final counts为reported，无则两个null且unknown，并只把 `doneSeen=true`；唯一 exact next-sequence `response_end` 才产生一个finished并把wire phase变为ended。这样DONE后body/trailing data会在尚未成功终态时产生单一PROTOCOL。content_filter或任意refusal不输出refusal正文，只产生单一 `failed(CONTENT_FILTER)`；failed state的后续frame不再解析且events为空。DONE前end、duplicate end/DONE、frame-after-ended均不修复。
- usage input/output必须non-negative safe integer；可选total必须等于二者之和。usage null/缺失不等于0。`resultFingerprint`是 `sha256("prologue-openai-chat-result-v1\0" + outputDigest + terminal + canonicalUsage)`，不包含raw chunk。
- 非200 status在response_start终止：401/403 AUTH，408 TIMEOUT，429 RATE_LIMIT，其他400..499 INVALID_REQUEST，500..599 UNAVAILABLE，其他 PROTOCOL。408/429/5xx `retryEligible=true`，其余false；adapter绝不执行retry。只允许从safe public `retry-after`读取十进制seconds `0..86400`并转ms；HTTP-date、overflow、重复或非法值忽略。
- `classify`只读取本adapter内部closed branded failure；任意foreign Error/object/string统一UNKNOWN且不读取/序列化message、stack、cause、header、body、prompt、response或secret。`causeRef`只能是本adapter从bounded raw bytes产生的domain-separated digest。

### OpenAI v1.0 明确非目标

- 不实现OpenAI Responses API、audio/image/file input、remote Tool、web search、prompt cache/service tier/store/metadata、endpoint URL、credential/header注入或SDK client。
- 不做网络、timeout、cancel、retry/failover、Operation/Event/ResultResource持久化；这些分别由ITEM-12、ACT-010/012和ITEM-04拥有。
- M-07 image/resource由后续独立 `1.1.0` adapter slice实现；不能修改1.0 descriptor冒充向后兼容，也不能在text-only adapter把ResultResource读成base64。

## Built-in Anthropic Messages adapter `1.0.0`

```ts
export interface AnthropicToolBlockAccumulator {
  readonly index: number;
  readonly callId: string;
  readonly name: string;
  readonly argumentsText: string;
}

export interface AnthropicMessagesStreamState extends ProviderStreamState {
  readonly pendingSseBytes: Uint8Array;
  readonly newlineStyle?: "lf" | "crlf";
  readonly providerModelName: string;
  readonly messageId?: string;
  readonly messageStartSeen: boolean;
  readonly nextContentIndex: number;
  readonly activeBlock?: Readonly<
    | { index: number; kind: "text" }
    | ({ kind: "tool_use" } & AnthropicToolBlockAccumulator)
  >;
  readonly finishReason?: "stop" | "length" | "tool_calls" | "content_filter";
  readonly usage?: Readonly<{ inputTokens: number; outputTokens: number }>;
  readonly messageStopSeen: boolean;
  readonly ignoredEventCount: number;
  readonly ignoredEventDigest: `sha256:${string}`;
  readonly terminalEventEmitted: boolean;
  readonly outputDigest: `sha256:${string}`;
}

export declare const ANTHROPIC_MESSAGES_V1_DESCRIPTOR:
  Readonly<ProviderAdapterDescriptor>;

export declare function createAnthropicMessagesAdapter():
  ProviderAdapter<AnthropicMessagesStreamState>;
```

### Descriptor 与 canonical request bytes

- descriptor exact identity 为 `providerId="anthropic"`、`semanticVersion="1.0.0"`、`implementationFingerprint="sha256:a0715258a70486f71853d0c22fbb3ebb2dc430babe6d50bd5a42edf5c95fffa2"`。Capabilities exact：`input=["text"]`、`streaming=true`、`toolCalls=true`、`nativeStructuredOutput=true`、`reasoningMetadata=false`；temperature/topP各`0..1`、stop最多4项/每项1..1024 UTF-8 bytes、seed=false、toolChoice=`["auto","exact_tool","none","required"]`、parallelToolCalls=true、reasoningEfforts=`["high","low","medium","xhigh"]`，所有set按code-unit排序。
- `prepare`固定 `routeKey="anthropic.messages.v1"`、POST、唯一public header `{name:"content-type",value:"application/json"}`。`x-api-key`、`anthropic-version`、`anthropic-beta`、user-profile、endpoint和任意authorization/cookie header都归Host route配置；adapter不得读取或产生。
- body是strict canonical JSON UTF-8且不带BOM/whitespace/newline；required keys exact 为`max_tokens/messages/model/stream`。`model=resolution.providerModelName`；`stream=true`；`max_tokens=options.maxOutputTokens`且字段必须存在、为`1..2147483647` safe integer。缺失、推断、clamp或Provider default均`PROVIDER_CAPABILITY_INVALID`、request=0。
- optional top-level keys只允许`output_config/stop_sequences/system/temperature/tool_choice/tools/top_p`。temperature与topP不能同时出现；stop保持输入顺序；seed拒绝。reasoning effort映射为`output_config.effort`且仅接受`low|medium|high|xhigh`；structured output存在时与`format`共享同一个`output_config`。
- system只接受request最前连续system messages且每个part均为text；它们保持message/part顺序映射top-level `system:[{type:"text",text}]`。其余第一项与最后一项均必须为user映射，user/assistant交替；不让Anthropic隐式combine consecutive roles。连续canonical tool messages唯一允许合为同一个user content array，且所有tool_result block保持原序。
- user message只接受text part并映射`{type:"text",text}`；assistant只接受text与tool_call并分别映射`text`/`tool_use` block。tool message每个part必须是有text、无resourceRef的tool_result，映射`{type:"tool_result",tool_use_id,content:text,is_error:false}`。所有call id必须在request内唯一且每个tool_result恰好引用一个先前未消费的assistant tool_call；missing/duplicate/result-before-call/result-twice都`PROVIDER_INVALID`。
- historical tool_call的`argumentsText`由内置strict JSON tokenizer解析：UTF-8/深度/节点有界，拒绝duplicate key、non-JSON number、trailing token与非object root；成功后把重建plain object映射为`tool_use.input`。它不按Tool schema执行/补值/重排；stream输出仍保持原始partial text。
- Tool definition保持输入顺序并复算`prologue-model-tool-schema-v1`，exact映射`{name,description,input_schema,strict:true}`。tool choice mapping为auto→`{type:"auto"}`、none→`{type:"none"}`、required→`{type:"any"}`、exact_tool→`{type:"tool",name}`；显式parallel字段加入`disable_parallel_tool_use=!parallelToolCalls`。non-none choice无Tool、exact ref非唯一、none与parallel并存均`PROVIDER_CAPABILITY_INVALID`。
- `native_required`与`validated_json`均复算`prologue-model-output-schema-v1`并映射`output_config.format={type:"json_schema",schema}`；validated_json仍必须经过ACT-011下游验证。adapter/model未声明native、resolved ref/schema/fingerprint缺失或漂移时不得降级为prompt、Tool或普通text。
- body最大1,048,576 bytes且digest exact沿用`prologue-provider-wire-body-v1`。所有input object已由canonical validator冻结；adapter仍重建Provider body，禁止调用input getter/toJSON、通用SDK serializer、locale排序或按Model名注入字段。

### Named SSE、content block、usage 与终态

- state与普通array每次重建并递归freeze；typed bytes逐seam copy并digest复验。`stateDigest`以`prologue-anthropic-messages-state-v1\0`绑定公共state、expected model、安全message/block字段、pending bytes digest、usage、finish、ignored-event与output digest。任意caller mutation只产生一次`PROTOCOL`且不解析tampered bytes。
- 200 response_start要求恰好一个content-type且value exact 为`text/event-stream`或`text/event-stream; charset=utf-8`，随后产生一次`started`。Parser用fatal UTF-8，接受全stream一致LF或CRLF；每个SSE record必须exact两行：`event: <name>`与`data: <JSON object>`，且name exact等于payload.type。bare CR、delimiter混用、空行外多行、comment/id/retry、多data、空payload、invalid JSON、trailing token都terminal`PROTOCOL`。
- `message_start`是第一条非ignored/ping语义event且只能一次。message exact 为safe id、`type="message"`、`role="assistant"`、`content=[]`、`model=prepared providerModelName`、null stop_reason/stop_sequence；usage必须有non-negative safe `input_tokens/output_tokens`。cache token metadata若存在只验证non-negative且不进入canonical usage。
- content index从0连续到127，同一时刻最多一个open block。text start必须`{type:"text",text:""}`；client tool start必须safe unique id/name与`input:{}`。text delta只用于text block；input_json_delta只用于tool block，partial原样发`tool_call_delta.argumentsText`并累计≤262144 bytes；stop时strict-parse累计JSON且root必须object。block kind/index/gap/drift、unknown delta、thinking/citation/server-tool/fallback block均`PROTOCOL`。
- ping exact payload `{type:"ping"}`可在HTTP start后任意出现且不发canonical event。新增未知**顶层event**只有在name符合`^[a-z][a-z0-9_]{0,63}$`、name=data.type、record≤65536 bytes、JSON深度≤16/节点≤4096、总数≤128时被忽略并纳入`ignoredEventDigest`；已知event malformed或未知content语义不能走此分支。
- 一个或多个message_delta必须给出non-negative cumulative output_tokens，值不得下降；stop reason一旦出现必须稳定。`end_turn|stop_sequence`→stop，`max_tokens|model_context_window_exceeded`→length，`tool_use`→tool_calls，`refusal`→先发reported usage再发单一`failed(CONTENT_FILTER)`，`pause_turn`因v1排除server Tool而为`PROTOCOL`。stop_sequence只在对应reason时可为1..1024-byte string，其他reason必须null。
- exact message_stop要求message_start存在、无open block、finish已定、未stop；它发恰好一个reported usage并只设置`messageStopSeen=true`。唯一next-sequence response_end才发一个finished并进入ended。message_stop后body、duplicate stop/end、early end、frame after ended都不repair；成功terminal在response_end前不可见。
- SSE error event只消费bounded`error.type`，从不读取/保存/序列化message：`authentication_error`→AUTH、`rate_limit_error`→RATE_LIMIT、`overloaded_error|api_error`→UNAVAILABLE、`timeout_error`→TIMEOUT、`invalid_request_error|not_found_error|request_too_large`→INVALID_REQUEST、其他safe type→UNKNOWN。dispatchKnown=true；retryEligible只对rate/overloaded/api/timeout为true，但adapter绝不执行retry。
- 非200 status在response_start终止：401/403 AUTH、408 TIMEOUT、429 RATE_LIMIT、400/404/413/422及其他4xx INVALID_REQUEST、529及其他5xx UNAVAILABLE、其他PROTOCOL。只从唯一safe public retry-after读取十进制seconds`0..86400`；HTTP-date/duplicate/overflow/invalid忽略。
- `resultFingerprint=sha256("prologue-anthropic-messages-result-v1\0" + outputDigest + terminal + canonicalUsage + ignoredEventDigest)`；raw SSE/error/refusal/tool正文不进入failure、receipt或evidence。`classify`只识别adapter内部branded failure，foreign unknown统一UNKNOWN且不读message/stack/cause。

### Anthropic v1.0 明确非目标

- 不实现image/PDF/resource、thinking/signature/redacted-thinking、citation、server Tool/web search/fallback event语义、prompt cache、batch、Files、service tier、speed或beta header。
- 不做SDK client、网络、endpoint/version/header/key注入、timeout/cancel/retry/failover、Operation/Event/ResultResource持久化。
- 新content block/delta需要新的adapter semantic version与Contract review；顶层未知event的有界忽略不构成支持其语义。真实Provider smoke不替代synthetic protocol 验收测试。

## Portable OpenAI-compatible Chat Completions adapter `1.0.0`

```ts
export type OpenAICompatibleChatStreamState = OpenAIChatStreamState;

export declare const OPENAI_COMPATIBLE_CHAT_COMPLETIONS_V1_DESCRIPTOR:
  Readonly<ProviderAdapterDescriptor>;

export declare function createOpenAICompatibleChatCompletionsAdapter():
  ProviderAdapter<OpenAICompatibleChatStreamState>;
```

### Descriptor、shared-core 与 request bytes

- descriptor exact identity 为 `providerId="openai-compatible"`、`semanticVersion="1.0.0"`、`implementationFingerprint="sha256:14a45b48c0f0607d4de0fd84c5071e7c5f15fb823b7fa49b31deb7f9b845c48f"`。Capabilities exact：`input=["text"]`、`streaming=true`、`toolCalls=true`、`nativeStructuredOutput=false`、`reasoningMetadata=true`；temperature `0..2`、topP `0..1`、stop最多4项/每项1..1024 UTF-8 bytes、seed=false、toolChoice=`["auto","exact_tool","none","required"]`、parallelToolCalls=false、reasoningEfforts=`[]`，所有set按code-unit排序。Descriptor 表示 portable protocol upper bound；每个 exact Model revision仍可进一步收窄，二者不一致时 dispatch=0。
- `openai-compatible.ts` 必须只构造上述 descriptor 与 exact frozen compatible dialect config，然后调用 accepted ACT-002 `createOpenAIChatCompletionsDialectAdapter`。config exact：`schemaVersion=1`、`dialectId="openai-compatible-chat-completions-v1"`、`routeKey="openai-compatible.chat-completions.v1"`、`messageContentMode="concatenated_text"`、`maxOutputTokensField="max_tokens"`、`toolDefinitionStrict=false`、`structuredOutputMode="json_object_only"`、`reasoningDeltaField="reasoning_content"`、`insufficientSystemResourceFailure=true`。wrapper 不得出现第二套 TextDecoder/SSE/JSON-record/Tool/state/status/retry-after parser。
- prepared request 固定 route、POST 与唯一 `{name:"content-type",value:"application/json"}`；endpoint、base URL、route path resolution、authorization/key/cookie/arbitrary header归 ACT-ITEM-03-022/ITEM-12。adapter source、body、state、failure、fixture output和evidence均不得出现它们，也不得从 environment、providerModelName、brandHint或hostname推断。
- body沿 shared core 的 UTF-16 code-unit strict canonical JSON、UTF-8、1,048,576-byte上限与 `prologue-provider-wire-body-v1` digest。required keys exact为`messages/model/n/stream/stream_options`，值固定 `model=resolution.providerModelName`、`n=1`、`stream=true`、`stream_options={include_usage:true}`。optional keys只允许`max_tokens/response_format/stop/temperature/tool_choice/tools/top_p`。
- 每条 system/user/assistant message 的 text parts 按 canonical part顺序无分隔拼接为一个 content string；assistant 可同时有 historical tool_calls，只有无text时content为null。tool message必须恰好一个含text、无resourceRef的tool_result并映射`tool_call_id`。empty messages/parts、resource、错误role-part、duplicate/unmatched call id、越界text均 `PROVIDER_INVALID`、零 request。portable v1.0不得按 endpoint 自动切到 typed content-part array。
- Tool definitions保持冻结顺序并复算`prologue-model-tool-schema-v1`，映射为`{type:"function",function:{name,description,parameters}}`，**不发送**`strict`。tool choice使用OpenAI形状，`exact_tool`必须按exact ref唯一解析；unsupported/model-disabled Tool在dispatch前拒绝，不能因为DeepSeek或其他品牌名启用。
- `maxOutputTokens`映射`max_tokens`；temperature/topP/stop只有在adapter + exact Model capability receipt共同允许时按原值发送。seed、parallelToolCalls、reasoningEffort不受支持，显式出现即`PROVIDER_CAPABILITY_INVALID`、request=0；不得丢弃或把reasoning effort映射到当前供应商私有`thinking`字段。reasoningMetadata只声明**解析输出**能力，不声明可控制thinking。
- `native_required`稳定`PROVIDER_CAPABILITY_INVALID`且request=0。`validated_json`必须先复算 resolved schema/ref/fingerprint，再只映射`response_format={type:"json_object"}`并由ACT-011完成最终syntax/schema/semantic验证；不得把native_required降级为json_object/Tool/prompt，或发送`json_schema`/strict扩展。

### Reasoning delta、SSE、usage 与 failure

- compatible profile完整继承 CTR-ITEM-03-013 的 copied/frozen/tamper-evident state、config/state/output digest、strict wire sequence、fatal UTF-8、consistent LF/CRLF、single `data: ` line、choice/tool/id drift、usage、`[DONE]`、response_end、HTTP/redaction与 single-terminal规则。shared core必须根据 frozen config分支，而不是读取payload/brand/model/endpoint来选择dialect。
- choice index0 的 `delta.reasoning_content`若存在必须是string且单delta ≤262,144 UTF-8 bytes；先发一个 `reasoning_metadata{summary}`，随后才发同delta的`text_delta`与Tool delta。缺失可接受；null只作为无delta；其他type、finish后reasoning、reasoning正文进入failure/evidence均terminal`PROTOCOL`或redaction failure。reasoning/text/Tool正文只进入受控 canonical event与domain-separated output digest。
- complete success顺序为start → zero or more reasoning/text/Tool deltas → stable finish → optional final empty-choices usage → `[DONE]` emits one reported/unknown usage → exact response_end emits one finished。`completion_tokens_details.reasoning_tokens`若存在只验证non-negative bounded integer并作为ignored digest-covered metadata；canonical outputTokens仍是provider报告的completion_tokens，不能另加或减。
- `finish_reason="insufficient_system_resource"`立即产生单一`failed(UNAVAILABLE,retryEligible=true)`且不公开raw message/body；`stop|length|tool_calls|content_filter`沿CTR-013，未知finish为`PROTOCOL`。401/403→AUTH、408→TIMEOUT、429→RATE_LIMIT、4xx→INVALID_REQUEST、5xx→UNAVAILABLE；只有唯一十进制retry-after seconds `0..86400`可进入safe failure。
- accepted `FX-ITEM-03-003` 必须是 complete synthetic DeepSeek-shaped stream：metadata/start/reasoning/text/stop/empty-choices usage/[DONE]/end。`brandHint="deepseek-fixture-only"`不得在候选source或runtime control flow出现。它证明compatible profile的closed mapping，不证明任一current model、endpoint、key、Host policy、live connectivity或所有OpenAI-compatible实现。

### Compatible v1.0 明确非目标

- 不承诺任意OpenAI-compatible endpoint的自动兼容；不做hostname/model/provider品牌识别、protocol sniff、payload-driven capability升级、fallback parser或per-endpoint silent patch。
- 不实现image/audio/file/resource input、native JSON Schema、seed、parallel Tool、reasoning effort/thinking control、strict Tool schema、prompt cache、service tier、logprobs或provider-specificbeta字段。
- 不做network、endpoint、credential/header注入、timeout/cancel/retry/failover、Operation/Event/ResultResource持久化。供应商字段或SSE语义变化须新semantic version + Contract review；真实smoke不能替代static/runtime 验收测试。

```ts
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
    | "IDEMPOTENCY_CONFLICT" | "MODEL_ALREADY_EXISTS" | "MODEL_NOT_FOUND"
    | "MODEL_REVISION_CONFLICT" | "MODEL_ADMIN_UNAVAILABLE" | "MODEL_RESOLUTION_AMBIGUOUS"
    | "MODEL_CAPABILITY_MISMATCH" | "MODEL_REF_STALE" | "REVISION_CONFLICT"
    | "MODEL_INPUT_INVALID" | "MODEL_OPTION_UNSUPPORTED" | "MODEL_TOOL_DEFINITION_STALE"
    | "MODEL_TOOL_CHOICE_UNAVAILABLE" | "NETWORK_DENIED" | "NETWORK_ENFORCEMENT_UNAVAILABLE"
    | "MODEL_TIMEOUT" | "MODEL_CANCELLED" | "PROVIDER_ERROR"
    | "OUTPUT_VALIDATION_FAILED" | "RECONCILIATION_REQUIRED" | "USAGE_QUERY_INVALID"
    | "CURSOR_INVALID" | "USAGE_UNAVAILABLE" | "FAILOVER_POLICY_INVALID"
    | "FAILOVER_EXHAUSTED" | "FAILOVER_NOT_ALLOWED" | "MODEL_AVAILABILITY_UNAVAILABLE"
    | "MODEL_DIAGNOSTIC_NOT_FOUND" | "MODEL_DIAGNOSTIC_CAPABILITY_UNSUPPORTED"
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
  readonly providerId?: string;
  readonly modelRef?: ExactRef<"model">;
  readonly operationRef?: ExactRef<"operation">;
  readonly causeRef?: string;
}
```

## Contract 表

| Contract ID | Surface | Exact input/output | Error codes | Mock / consumers | Version |
|---|---|---|---|---|---|
| CTR-ITEM-03-001 | Provider adapter attachment | exact provider id + semantic adapter version + capabilities + implementation fingerprint；返回 process-local exact attachment receipt | `PROVIDER_INVALID`、`PROVIDER_VERSION_CONFLICT`、`PROVIDER_CAPABILITY_INVALID`、`ATTACHMENT_MISMATCH` | scripted adapter/stream；composition | adapter protocol `1.0`; implementation exact |
| CTR-ITEM-03-002 | `runtime.credentials` + internal `CredentialHostPort` | create/replace直接复用CTR-ITEM-02-005 one-way `SecretIngress`；typed Admin阶段化commit；credential adapter只映射accepted SecureContent三方法并返回opaque ref/token、Host原生安全字段与domain `receiptDigest`；inspect/delete exact ref；无read/export/private input fingerprint | `CREDENTIAL_INVALID`、`CREDENTIAL_NOT_FOUND`、`CREDENTIAL_UNAVAILABLE`、`CREDENTIAL_REVISION_CONFLICT`、`REAUTH_REQUIRED`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED` | scripted CredentialHost / SecureContent Port只证明parity；Settings、accepted Tauri Host、ModelCall、ITEM-30 | credential record schema 1；Credential Host protocol 1；SecureContent capability `secure-content@1`；public SemVer |
| CTR-ITEM-03-003 | `runtime.models` typed catalog + purpose binding；ACT-008 exact resolve | ACT-007持久化exact `ProviderAdapterBindingV1`、credential ref、Model definition及同一`model` registration内唯一weak purpose-catalog singleton；ACT-008才消费freeze/use guard并生成resolution receipt | Admin：`MODEL_INPUT_INVALID`、`MODEL_ALREADY_EXISTS`、`MODEL_NOT_FOUND`、`MODEL_REVISION_CONFLICT`、`MODEL_ADMIN_UNAVAILABLE`、`IDEMPOTENCY_CONFLICT`、`CURSOR_INVALID`、`RECONCILIATION_REQUIRED`；resolution另含`MODEL_RESOLUTION_AMBIGUOUS`、`MODEL_CAPABILITY_MISMATCH`、`MODEL_REF_STALE` | deterministic typed catalog；Function/Agent/four consumers；Mock同codec/CAS但不声称Host durability或attachment authenticity | model catalog/definition/filter/summary/purpose catalog schema 1；registration 1；resolution receipt 1 |
| CTR-ITEM-03-004 | `runtime.modelCalls.start` | session ref、resolution receipt、canonical messages/resource refs、frozen exact Tool definitions、closed `ModelCallOptions`、structured mode、timeouts/budget/key；逐字段 capability preflight 后返回 option-resolution receipt + ITEM-04 OperationHandle/cursor | `MODEL_INPUT_INVALID`、`MODEL_OPTION_UNSUPPORTED`、`MODEL_TOOL_DEFINITION_STALE`、`MODEL_TOOL_CHOICE_UNAVAILABLE`、`NETWORK_DENIED`、`NETWORK_ENFORCEMENT_UNAVAILABLE`、`MODEL_TIMEOUT`、`MODEL_CANCELLED`、`PROVIDER_ERROR`、`OUTPUT_VALIDATION_FAILED`、`RECONCILIATION_REQUIRED` | scripted option/capability provider + virtual clock；Function/Agent/direct consumer/ITEM-11 tokenizer | call protocol 1；options/option-receipt schema 1；Operation schema from ITEM-04 |
| CTR-ITEM-03-005 | Usage/cost receipt ledger（P0） | terminal Attempt + exact Model ref + stable providerId + reported/estimated/unknown values/rule version；append immutable receipt、按 exact ref read；不含 time/filter/trend query | `USAGE_UNAVAILABLE`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED` | deterministic append ledger；budget/ModelCall | receipt schema 1；P0 canonical usage truth |
| CTR-ITEM-03-006 | `runtime.modelFailoverPolicies`（P1, disabled-by-default） | `freeze/get`；ordered exact resolution receipts、closed eligible codes、`maxAttempts ∈ [1,8]`、positive total budget、explicit `enabled`；返回 immutable exact-ref snapshot；P1 `ModelCallStartInput.failoverPolicyRef` 的首项须等于 active resolution | `FAILOVER_POLICY_INVALID`、`FAILOVER_EXHAUSTED`、`FAILOVER_NOT_ALLOWED`、`IDEMPOTENCY_CONFLICT` | deterministic multi-provider driver；future Agent policy | experimental schema 1；P0 不实现/不 export |
| CTR-ITEM-03-007 | model availability | exact Model ref 或 owner-bound page；derived five-state snapshot | `MODEL_NOT_FOUND`、`MODEL_AVAILABILITY_UNAVAILABLE` | isolated-source availability；native App/ITEM-24 | availability schema 1；P0；no UI route |
| CTR-ITEM-03-008 | explicit fallback advice / confirmation（P1） | canonical failed Operation+Attempt+Model evidence、required capabilities、retry digest；returns exact ready candidates/revision then no-dispatch confirmation receipt | `MODEL_FALLBACK_OWNER_UNAVAILABLE`、`MODEL_FALLBACK_SOURCE_NOT_RETRYABLE`、`MODEL_FALLBACK_NO_CANDIDATE`、`MODEL_FALLBACK_CANDIDATE_STALE`、`MODEL_FALLBACK_NOT_AUTHORIZED` | changing catalog fixture；Function/Agent/ITEM-30 | advice schema 1；P1；never silent/automatic |
| CTR-ITEM-03-009 | usage budget | Runtime/session scope、CAS/key、closed limits + unknown policy；evaluation binds immutable usage refs and proposed maximum | `USAGE_BUDGET_NOT_FOUND`、`USAGE_BUDGET_REVISION_CONFLICT`、`USAGE_BUDGET_EXCEEDED`、`USAGE_BUDGET_UNKNOWN`、`IDEMPOTENCY_CONFLICT` | monotonic usage ledger；ModelCall/Function/Agent | budget/decision schema 1；denial before dispatch |
| CTR-ITEM-03-010 | model diagnostic（P1） | exact Model ref、fixed minimal connectivity probe、session/key/deadline；through normal Operation/Host policy；durable receipt/history | `MODEL_DIAGNOSTIC_NOT_FOUND`、`MODEL_DIAGNOSTIC_CAPABILITY_UNSUPPORTED`、`MODEL_DIAGNOSTIC_DENIED`、`MODEL_DIAGNOSTIC_TIMEOUT`、`MODEL_DIAGNOSTIC_CANCELLED`、`MODEL_DIAGNOSTIC_INTERRUPTED`、`MODEL_DIAGNOSTIC_PERSISTENCE_FAILED` | scripted diagnostic；native App/ITEM-24 | diagnostic schema 1；P1 independent release gate；no UI route |
| CTR-ITEM-03-011 | local/custom OpenAI-compatible endpoint（P1） | typed locator + exact adapter/model refs + CAS/key → Host-issued opaque endpoint snapshot/binding receipt；HTTPS public或 HTTP(S) loopback only | `MODEL_ENDPOINT_INVALID`、`MODEL_ENDPOINT_DENIED`、`MODEL_ENDPOINT_NOT_FOUND`、`MODEL_ENDPOINT_REVISION_CONFLICT`、`MODEL_ENDPOINT_BINDING_STALE`、`MODEL_ENDPOINT_UNAVAILABLE` | Host URL-policy matrix + loopback server；local model/custom provider | endpoint schema 1；P1；M-09 owner |
| CTR-ITEM-03-012 | usage detail/trend query（P1） | Runtime-derived owner、time/model/provider filter、`limit ∈ [1,200]`、cursor；只读 CTR-ITEM-03-005 receipts → stable page/summary | `USAGE_QUERY_INVALID`、`CURSOR_INVALID`、`USAGE_UNAVAILABLE` | deterministic ledger projection；diagnostics/App analytics adapter | query schema 1；P1；U-01 owner；不改变 receipt truth |
| CTR-ITEM-03-013 | internal OpenAI Chat Completions adapter | exact canonical request + text/tool/native-structured capability receipt → deterministic route/body/state；strict SSE→canonical delta/usage/terminal + safe status/error mapping | `PROVIDER_INVALID`、`PROVIDER_CAPABILITY_INVALID` and closed `ProviderFailure` codes including `CONTENT_FILTER|PROTOCOL` | independent static/runtime 验收测试 + scripted frames；ModelCall composition | provider `openai` adapter `1.0.0`；Responses API/多模态须新version |
| CTR-ITEM-03-014 | internal Anthropic Messages adapter | exact canonical text/client-tool/native-structured request + required max tokens → deterministic route/body/state；strict named SSE/content-block/cumulative usage/terminal + bounded unknown-event/error mapping | `PROVIDER_INVALID`、`PROVIDER_CAPABILITY_INVALID` and closed `ProviderFailure` codes including `CONTENT_FILTER|PROTOCOL|UNKNOWN` | independent static/runtime 验收测试 + scripted frames；ModelCall composition | provider `anthropic` adapter `1.0.0`；thinking/server Tool/resource须新version |
| CTR-ITEM-03-015 | internal portable OpenAI-compatible Chat Completions adapter | exact canonical text/tool/validated-json request + conservative capability receipt → deterministic legacy-compatible route/body over accepted shared core；strict reasoning/text/tool/usage/SSE→canonical events and safe failure | `PROVIDER_INVALID`、`PROVIDER_CAPABILITY_INVALID` and closed `ProviderFailure` codes including `CONTENT_FILTER|UNAVAILABLE|PROTOCOL` | independent static/runtime 验收测试 + complete DeepSeek-shaped fixture；ModelCall/custom endpoint composition | provider `openai-compatible` adapter `1.0.0`；native schema/reasoning control/provider extensions须新version |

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
- `ModelCallOptions` 是 closed input。adapter/model capability 必须逐字段声明范围；显式字段缺失支持、超范围、exact toolRef 不在 frozen definitions、`parallelToolCalls=true` 不受支持或 reasoning effort 不受支持，均在创建 dispatch fence 前稳定拒绝，provider call count=0。禁止删字段、改默认、按 provider 名猜支持或把 required tool choice 降为 auto。
- usage provenance closed union `reported|estimated|unknown`；unknown value 必须 `null`，不能填 0。Estimate 包含 immutable rule version。
- P0 Usage owner 只 append/read exact immutable receipt；time/model/provider pagination 与 summarize/trend 是 P1 CTR-ITEM-03-012。P1 query 失败不能改变 Attempt/receipt/budget state，P0 public facade 不导出 `UsageApi`。
- `native_required` capability 不足在 dispatch fence 前失败；`validated_json` 依次执行 syntax→schema→semantic validation。
- Public errors 只有 stable code、optional safe providerId/model/operation refs、retry/recovery 与 causeRef；无 prompt、response、header、endpoint userinfo、secret/raw frame。
- Availability 的五态逐 Model 隔离计算：一个 credential/provider/diagnostic source 失败只能令相关 Model `error|unknown`，不得把其他项清空或把 unknown 投影成 ready。Diagnostic 固定最小 probe、走 ITEM-12 policy 与 ITEM-04 Operation；crash 后 unknown 不自动重发。
- Diagnostic probe payload 是 SDK 内部固定常量，adapter-internal dispatch option 固定为 `maxOutputTokens=1` 与 `reasoningDisposition="disabled"`；该 option 不进入 public diagnostic input。即使 Model 声明 reasoning=`optional|required`，连接性探测也不得切到 reasoning 输出或让 provider 的 reasoning budget 吞掉唯一输出 token。不支持显式关闭 reasoning 的 adapter 必须在 dispatch 前返回 `MODEL_DIAGNOSTIC_CAPABILITY_UNSUPPORTED`，不能静默扩大 token；public input 不能提供 prompt、reasoning override、endpoint 或 network relaxation。Receipt `providerCode` 必须匹配 `[A-Z0-9_.:-]{1,64}`，cause body/stack 只以 `causeRef` 保存。
- ModelEndpoint locator 禁止 userinfo/query/fragment、raw header/credential 与 arbitrary request path。public HTTPS 每次 DNS/redirect 重验并拒绝 private/link-local/metadata；HTTP 仅允许 literal loopback/`localhost` 且 Host 在 connect 时复验目标仍为 loopback。非 loopback private network 永远拒绝。Snapshot 只暴露 safe origin/fingerprint/opaque ref；binding 与 Model resolution 冻结 exact endpoint revision。endpoint unavailable 不 fallback 到 provider default，diagnostic 不能扩大 endpoint policy。
- Fallback advice 是可丢弃的只读派生物；candidate 只含非 failed ref、`ready`、authorized、capability-compatible exact resolution，按 `(providerId code-unit, modelRef.id, modelRef.revision)` 排序。`suggestionRevision` 绑定 source refs/failure/retry digest/完整 candidate fingerprints；confirmation 全量重验。它不 dispatch、不 reopen old Operation，只有消费者显式调用 ITEM-04 retry/new Operation。
- UsageBudget aggregate 对 usage ref 去重并只消费 immutable receipts；unknown 永不计为 0。所有 active Runtime-scope 与 matching Session-scope budget 取交集：任一 `deny` 即 deny，否则保留全部 warning refs。active token budget 下 call 必须给 `maxOutputTokens`；active cost budget 下缺 pricing 得 `usage_unknown`。`fail_closed` 返回 deny，`allow_with_warning` 返回显式 warning，任一结果都不自行 pause/stop Agent，避免成为第二 Run owner。
- NX-MDL/DLG model picker、diagnostic dialog、fallback banner 与 status-bar presentation 不进入 Model domain。App 通过本 Item immutable snapshots/receipts + ITEM-04 status + ITEM-27 typed AppData/view profile 组合；排除 route/UI state 不得削弱 connectivity、effective availability、diagnostic history 或 explicit fallback recovery。
- `ModelDomainError.code`、credential state、structured mode、canonical event kind 与 receipt schema version 都是 closed discriminant；新增成员为 additive minor，删除或改变既有语义触发 contract review。
