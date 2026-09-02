# ITEM-03 Model Credential Usage Contracts

Contract version：`1.0.0-rc.37`；credential record schema：`1`；model catalog schema：`1`；resolution receipt schema：`1`；model-message input declaration schema：`1`；StructuredMode declaration schema：`1`；resolved model input schema：`1`；canonical call protocol：`1`；current internal Usage receipt/codec schema：`2`，由`WO-ITEM-03-031`设计修订3实现并accepted；035只调整内部module topology与repository injection，尚未进入029 production composition或public Runtime。

## Public types 与 methods

```ts
export type CredentialState = "ready" | "reauth_required" | "unavailable" | "deleted";
export type StructuredMode =
  | { readonly kind: "none" }
  | { readonly kind: "native_required"; readonly outputContract: ExactRef<"contract"> }
  | { readonly kind: "validated_json"; readonly outputContract: ExactRef<"contract"> };

export type CredentialLiveState = Exclude<CredentialState, "deleted">;

export type CredentialSnapshot =
  | Readonly<{
      ref: ExactRef<"credential">;
      providerId: string;
      label: string;
      state: CredentialLiveState;
      createdAtMs: number;
      updatedAtMs: number;
    }>
  | Readonly<{
      /** The exact same-owner ref supplied to inspect/replay; not recovered metadata. */
      ref: ExactRef<"credential">;
      state: "deleted";
    }>;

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

`StructuredMode`是ITEM-03唯一拥有的source-level named declaration。物理owner已由accepted `WO-ITEM-03-009-C` + `WO-ITEM-05-006-C`迁到`packages/sdk/src/kernel/model-input.ts`；旧`model/domain/model-input.ts`不存在、无re-export shim。该foundation不实现runtime validation、native capability preflight、schema/semantic validation、ModelCall、resolution、Provider mapping或package public export。

`CredentialCreateInput.secret` 与 `CredentialReplaceInput.secret` **直接使用 CTR-ITEM-02-005 唯一拥有的** `SecretIngress { readonly plaintext: Uint8Array }`。accepted `WO-ITEM-02-039` 后唯一物理declaration在`kernel/core/domain/secret-ingress.ts`，Host与Model均从Kernel core type-only消费且Host不re-export。ITEM-03 不声明第二个同名类型、不接受 `bytes/mediaType` alias，也不把 string/base64/env/path 作为 secret 输入。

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
      cleanup: "complete";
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

export type CredentialFilterV1 =
  | Readonly<{ schemaVersion: 1; kind: "all" }>
  | Readonly<{ schemaVersion: 1; kind: "provider"; providerId: string }>
  | Readonly<{ schemaVersion: 1; kind: "phase"; phase: CredentialDefinitionV1["phase"] }>;

export type CredentialLiveSnapshot = Extract<
  CredentialSnapshot,
  Readonly<{ state: CredentialLiveState }>
>;

export type CredentialAdminPortErrorCode =
  | "input_invalid" | "not_found" | "tombstoned"
  | "revision_conflict" | "idempotency_conflict"
  | "unavailable" | "reconciliation_required";

export interface CredentialAdminPortError extends Error {
  readonly name: "CredentialAdminPortError";
  readonly code: CredentialAdminPortErrorCode;
}

export interface CredentialAdminSnapshot {
  readonly ref: ExactRef<"credential">;
  readonly value: Readonly<CredentialDefinitionV1>;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface CredentialAdminMutationReceipt {
  readonly ref: ExactRef<"credential">;
  readonly snapshot: CredentialAdminSnapshot;
}

export interface CredentialAdminDeleteReceipt {
  readonly previousRef: ExactRef<"credential">;
  readonly tombstoneRef: ExactRef<"credential">;
  readonly policy: "revoke_on_next_use";
  readonly referenceCountAtCommit: number;
  readonly commandFingerprint: `sha256:${string}`;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
}

/** Model-owned semantic core Port；generic Admin shape不进入Application。 */
export type CredentialAdminRegistration = Readonly<{
  create(input: Readonly<{
    resourceId: string;
    definition: Readonly<CredentialDefinitionV1>;
    idempotencyKey: string;
  }>): Promise<CredentialAdminMutationReceipt>;
  update(input: Readonly<{
    ref: ExactRef<"credential">;
    expectedRevision: number;
    patch: Readonly<CredentialPatchV1>;
    idempotencyKey: string;
  }>): Promise<CredentialAdminMutationReceipt>;
  delete(input: Readonly<{
    ref: ExactRef<"credential">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<CredentialAdminDeleteReceipt>;
  get(ref: ExactRef<"credential">): Promise<CredentialAdminSnapshot>;
}>;

/** Internal registration factory; not re-exported from `@prologue/sdk`. */
export declare function createCredentialAdminRegistration(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
}>): CredentialAdminRegistration;

export interface CredentialAdminDependencies {
  readonly owner: OwnerScope;
  readonly admin: CredentialAdminRegistration;
  readonly host: CredentialHostPort;
}

/** Internal module factory；not re-exported from `@prologue/sdk`. */
export declare function createCredentialAdminService(
  dependencies: CredentialAdminDependencies,
): CredentialAdminService;
```

`createCredentialAdminRegistration` 是本 Contract 的 concrete production composition owner。它固定 `kind="credential"`、definition/filter/summary schema `"1"`、registration version `1`、stable sort `id,revision`、delete capability `enabled` 与 delete policy `revoke_on_next_use`；同一 factory 内只创建一个 shared mutation ledger，并用同一 stored-record codec组合 accepted ITEM-06 mutation/query/delete services。它必须消费accepted `WO-ITEM-06-002-A` 的registration-fixed state projection seam，不能用WO-002旧hardcode或在application二次改snapshot。它硬编码且验证 declaration `{schemaVersion:1,kind:"credential",registrationVersion:1,contractId:"CTR-ITEM-03-002",activeReferenceCreatePaths:"none"}`，再消费 ITEM-06 唯一 `createNoActiveReferenceTruthAdapter`。当前 Model 对 Credential 仅保存 weak exact selector，create/update 不创建 active reference，ACT-008 在 use 前重验；未来若增加 active-reference create path，必须先改本 Contract，不能继续沿用该 declaration。

registration 的 row ID exact 为 `credential:<credentialId>`。definition、patch、filter、summary与 changed-fields 均由 `model/adapters/credential-admin-registration.ts` 的 closed codec/reducer投影；任何 extra/inherited/accessor/symbol/显式 `undefined`、非法 phase transition、codec round-trip漂移或跨 owner事实均 fail closed。`model/core/ports/credential-admin.ts`只声明上述`create/update/delete/get`四个Model-owned semantic方法；generic raw Admin的`create/update/delete/get/list`五方法只留在production adapter与testing conformance seam，不能进入core Application。`CredentialApi`不暴露generic Admin service、registration factory、Store/Clock或declaration；production oracle调用adapter raw registration的CRUD/get/list证明真实composition，不能用scripted aggregate替代。

raw Admin error必须按当前operation、factory owner与call input closed绑定后才可翻译：create只接受无context的`ADMIN_INPUT_INVALID|IDEMPOTENCY_CONFLICT|CONTRACT_MISMATCH`或只带`kind="credential"`的`RESOURCE_ALREADY_EXISTS|RESOURCE_TOMBSTONED`；update只接受无context的`ADMIN_INPUT_INVALID|IDEMPOTENCY_CONFLICT|CONTRACT_MISMATCH`，或带同call exact ref的`RESOURCE_NOT_FOUND|RESOURCE_TOMBSTONED`，`REVISION_CONFLICT`还必须带不同于expected revision的safe `currentRevision`；固定enabled/no-active的Credential delete只接受无foreign context的`ADMIN_INPUT_INVALID|RESOURCE_NOT_FOUND|RESOURCE_TOMBSTONED|IDEMPOTENCY_CONFLICT|CONTRACT_MISMATCH|REVISION_CONFLICT`，可选current revision不得等于expected revision；get只接受无context `ADMIN_INPUT_INVALID`、只带credential kind的`RESOURCE_NOT_FOUND`或带同call exact ref的`RESOURCE_TOMBSTONED`。其他operation/code组合、foreign kind/ref、causeRef、错误currentRevision或malformed error一律`reconciliation_required`。core只接受adapter唯一factory产生的closed local error shape：`Error.prototype`、frozen、own keys exact `stack,message,name,code`、descriptor/presence/enumerability exact、`message===code`、`name="CredentialAdminPortError"`且code属于七值闭集；foreign/伪造local error与非canonical ModelDomainError不得穿透。

Credential phase到generic Admin state的唯一映射为：`ready|cleanup_pending → active`，`provisioning|reauth_required|rotation_pending|deletion_pending → disabled`。`model/adapters/credential-admin-registration.ts`必须构造closed exact `{projectState}` descriptor并注入同一个`createAdminMutationService` factory；该同步pure function只读取完整canonical `CredentialDefinitionV1.phase`，用exhaustive switch返回上述两值，default/unknown必须throw并由ITEM-06关闭为nonterminal `CONTRACT_MISMATCH`。每次create/reducer update都从next完整definition重新派生，不能读取current snapshot state、Clock、Store、Host、environment或App override；因此generic freeze对不可用phase稳定返回`RESOURCE_DISABLED`，而public projection仍只使用本Contract的Credential state语义。shared ledger terminal replay/prepared recovery不重新调用projection，state只来自原durable intent。

完整conformance activation现由`model/testing/credential-admin-conformance.ts`单独提供，并只消费production adapter的exact source-internal composition seam：

```ts
/** Internal/testing activation; never re-exported from the App package root. */
export declare const credentialAdminConformanceFactory:
  AdminConformanceProductionAdapterFactory<
    "credential",
    CredentialDefinitionV1,
    CredentialPatchV1,
    CredentialFilterV1,
    CredentialLiveSnapshot,
    never
  >;
```

该factory descriptor固定kind/schema/registration=`credential/1/1`、capabilities按ITEM-06顺序为`create,update,delete,get,list,freeze`、delete=`enabled/revoke_on_next_use`、sort=`id,revision`且attachment absent；必须组合真实registration与CTR-ITEM-06-005 freeze/read/resolve，direct消费CTR-ITEM-06-007 runner并保留全部Host-only exclusions。scripted factory、CRUD focused pass或伪造freeze driver都不能成为domain conformance。

`CredentialSnapshot` 与 `CredentialMutationReceipt` 均不得返回 `activeSecureContentRef`、`pendingSecureContentRef`、`retiringSecureContentRef` 或其他 secure-content ref；这些 ref 只存在于 internal record、Port 调用与 Host receipt 中。

`provisioning`、`rotation_pending` 与 `deletion_pending` 对外投影 `unavailable`，且 `authorizeUse` 必须为零 Host call；`cleanup_pending` 已有新的 `activeSecureContentRef`，对外投影 `ready`，只允许新调用使用该 ref，同时后台/重放继续销毁 `retiringSecureContentRef`；`reauth_required` 对外同名并拒绝 use。delete 必须先 CAS 为 `deletion_pending` 保留待销毁 opaque ref并阻断新 use，Host key destruction 已证明后才提交 ITEM-06 tombstone；ITEM-06 tombstone 是 `deleted` 的唯一 durable truth，不在 `CredentialDefinitionV1` 复制第二个 `tombstoned` phase。

same-owner exact get 对 live record 投影完整 live variant；对 tombstone 只依据 accepted `RESOURCE_TOMBSTONED` 与已验证的调用 ref投影 `{ref,state:"deleted"}`。deleted variant不伪造或保留 `providerId`、`label`、`createdAtMs`、`updatedAtMs`；absent、cross-owner与无法归属当前调用 ref的事实仍同形映射 `CREDENTIAL_NOT_FOUND`。

delete 的 public terminal receipt只从 durable `AdminDeleteReceipt` 派生，不依赖已丢失的 Host destroy receipt。domain-separated preimage exact 为 UTF-8 `"prologue-credential-delete-receipt-v1\0" + canonicalJson({previousRef,tombstoneRef,policy,referenceCountAtCommit,commandFingerprint,mutationReceiptRef,keyDestroyed:true,cleanup:"complete"})`，key order如写、exact ref field order固定为 `kind,id,revision`；SHA-256结果写入`receiptDigest`，public `ref`为`tombstoneRef`。这里的 `cleanup:"complete"` 表示 Credential logical cleanup（Host已证明key destruction且Admin tombstone已durable commit），不覆盖或伪造 SecureContent Port 自己的physical cleanup状态。Host destroy receipt的`cleanup:"pending"|"complete"`仍按Host Contract验证，但不进入最终public delete receipt。

delete恢复顺序固定为：live可用phase先CAS到`deletion_pending`；该phase只用原destroy step key重放Host destroy；`keyDestroyed:true`成立后才用原final-delete key调用Admin delete。若crash/response loss发生在Admin delete前，重试继续相同Host step后提交delete；若Admin delete已提交，exact get只见tombstone，重试必须以原final-delete key重放durable Admin ledger且Host调用数为0，再从重放的`AdminDeleteReceipt`重建byte-equivalent public receipt。不同idempotency key不能借tombstone恢复原命令，仍稳定拒绝；不得扩展generic tombstone、建立第二store或再次调用Host。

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

当真实 Tauri Host 被使用时，本adapter唯一调用的native commands仍是accepted 16-command ACL中的`secure_write_v1`、`secure_authorize_use_v1`、`secure_destroy_v1`；新增的`secure_provision_key_scope_v1`不由本adapter消费。consumer只显式授权`prologue-host:default`；本 Item 不增加 `credential_*` command、permission、Rust module、Keychain service/account或第二 Host state owner。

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

export interface ModelCapabilityRequirementV1 {
  readonly schemaVersion: 1;
  readonly input: readonly ("text" | "image")[];
  readonly toolCalls: boolean;
  readonly nativeStructuredOutput: boolean;
  readonly reasoning: "none" | "optional" | "required";
  readonly minInputTokens?: number;
  readonly minOutputTokens?: number;
  readonly options: Readonly<{
    readonly temperature?: number;
    readonly topP?: number;
    readonly stopSequenceCount?: number;
    readonly maxStopSequenceUtf8Bytes?: number;
    readonly seed: boolean;
    readonly toolChoice?: "auto" | "none" | "required" | "exact_tool";
    readonly parallelToolCalls: boolean;
    readonly reasoningEffort?: "minimal" | "low" | "medium" | "high" | "xhigh"; // P0 Domain classifyModelReasoningEffortV1({ effort })；未知字面 MODEL_INPUT_INVALID
  }>;
}

export interface ResolveModelInput {
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef?: ExactRef<"operation">;
  readonly selection:
    | Readonly<{ kind: "exact"; modelRef: ExactRef<"model"> }>
    | Readonly<{ kind: "purpose"; purpose: string }>;
  readonly requiredCapabilities: ModelCapabilityRequirementV1;
  readonly idempotencyKey: string;
}

export type ResolveModelInputV1 = ResolveModelInput;

export interface ModelResolutionReceipt {
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef?: ExactRef<"operation">;
  readonly source: "exact" | "purpose_binding";
  readonly modelRef: ExactRef<"model">;
  readonly modelFingerprint: `sha256:${string}`;
  readonly providerId: string;
  readonly credentialRef: ExactRef<"credential">;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly adapterDescriptorDigest: `sha256:${string}`;
  readonly providerModelName: string;
  readonly capabilityRequirementDigest: `sha256:${string}`;
  readonly capabilityFingerprint: `sha256:${string}`;
  readonly frozenBundleRef: ExactRef<"frozen-resource-bundle">;
  readonly frozenBundleReceiptDigest: `sha256:${string}`;
  readonly purposeBinding?: Readonly<{
    readonly purpose: string;
    readonly catalogRef: ExactRef<"model">;
    readonly catalogFingerprint: `sha256:${string}`;
    readonly bindingFingerprint: `sha256:${string}`;
  }>;
  readonly receiptDigest: `sha256:${string}`;
}

export type ModelResolutionReceiptV1 = ModelResolutionReceipt;

/** Process-local pre-dispatch projection. Not durable, not a public facade method. */
export interface ModelResolvedUseV1 {
  readonly schemaVersion: 1;
  readonly receipt: ModelResolutionReceiptV1;
  readonly frozenModel: ModelSnapshot;
  readonly modelUseDigest: `sha256:${string}`;
  readonly providerLeaseDigest: `sha256:${string}`;
  readonly providerUseLease: ProviderAdapterUseLease;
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

export interface ModelCatalogAdminPort {
  create(input: Readonly<{
    resourceId: string;
    definition: Readonly<ModelCatalogDefinitionV1>;
    idempotencyKey: string;
  }>): Promise<AdminMutationReceipt<"model", ModelCatalogDefinitionV1>>;
  update(input: Readonly<{
    ref: ExactRef<"model">;
    expectedRevision: number;
    patch: Readonly<ModelCatalogPatchV1>;
    idempotencyKey: string;
  }>): Promise<AdminMutationReceipt<"model", ModelCatalogDefinitionV1>>;
  delete(input: Readonly<{
    ref: ExactRef<"model">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<AdminDeleteReceipt<"model">>;
  get(ref: ExactRef<"model">): Promise<
    AdminSnapshot<"model", ModelCatalogDefinitionV1>
  >;
  list(input: Readonly<{
    filter: Readonly<ModelCatalogFilterV1>;
    limit: number;
    cursor?: string;
  }>): Promise<StablePage<ModelCatalogSummaryV1>>;
}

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

export interface ModelResolutionService {
  resolve(input: ResolveModelInputV1): Promise<ModelResolutionReceiptV1>;
  prepareUse(receipt: ModelResolutionReceiptV1): Promise<ModelResolvedUseV1>;
}

export declare function createModelResolutionService(input: Readonly<{
  owner: OwnerScope;
  models: Pick<ModelAdminService, "get" | "getPurposeBinding">;
  credentials: Pick<CredentialAdminService, "inspect">;
  freeze: AdminFreezeService<"model", ModelCatalogDefinitionV1>;
  attachments: Pick<ProviderAdapterRegistry, "resolveUseLease">;
  expectedSessionRef?: ExactRef<"session">;
}>): ModelResolutionService;

export declare function createModelResolutionError(code: ModelResolutionErrorCode): ModelDomainError;
```

`createModelResolutionService` 与 `prepareUse` 是 Runtime / ACT-010 内部 seam，不进入 public `ModelApi`。factory 的 `owner`、`freeze` 与 `expectedSessionRef` 由 composition 注入；public/input 不得携带 owner、proof、digest、callback、lease 或 guard。

### CTR-ITEM-03-003 exact Model catalog semantics

`ACT-ITEM-03-007` 只拥有 typed catalog CRUD 与 purpose binding；它不 resolve adapter、不检查 Credential readiness、不 freeze、不创建 attachment use lease，也不 dispatch。`WO-ITEM-06-005` 因此不是 ACT-007 的直接前置；exact freeze/use guard 是 ACT-008 的前置和唯一职责。

#### Durable identity 与唯一 owner

- `providerId` 是 CTR-ITEM-03-001 descriptor 中的稳定业务 identity，不存在、也不得新增 `ExactRef<"provider">` registry。Credential只持久化同规则 `providerId`；Model持久化完整 `ProviderAdapterBindingV1`。
- `ProviderAdapterBindingV1` 由 `createProviderAdapterBinding` 从 validated descriptor确定性生成；`adapterRef` 必须等于 CTR-ITEM-03-001 的 `providerId + semanticVersion` ref，`descriptorDigest`必须重算相等。只允许 descriptor/ref/digest进入 durable row；adapter callback、object identity、`runtimeInstanceId`、attachment receipt/use token不得持久化。
- catalog restart 后 binding仍可验证，但不表示 callback 已重附着。ACT-008 必须要求同一完整 descriptor exact reattach；missing/mismatch fail closed。不得按 providerId、modelId、registry iteration order或最新版本另选 adapter。
- Model create/update只验证其行内 binding、credential exact-ref syntax与 capability narrowing，不读取 Credential row或process registry，也不声称跨资源完整性。ACT-008 在使用前 exact读 Credential并验证 `credential.providerId === model.provider.descriptor.providerId`。missing/stale/mismatch只令 resolution失败，不回写catalog。
- 唯一 Admin registration 是 kind=`"model"`、definition/filter/summary schema=`"1"`、registrationVersion=`1`、stable sort=`["id","revision"]`、delete capability=`"enabled"`、delete policy=`"preserve_frozen_snapshot"`。`model/adapters/model-catalog-admin-registration.ts`是codec/registration与Model no-active declaration唯一owner；target-row production adapter factory只来自accepted ITEM-06 `createNoActiveReferenceTruthAdapter`，core application不得直取Store。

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
- `ModelCatalogDefinitionV1` canonical bytes为 UTF-8 prefix `prologue-model-catalog-definition-v1\0` + variant canonical JSON；model variant固定键序`schemaVersion,entryType,model`，purpose-catalog variant固定`schemaVersion,entryType,bindings`，entry固定`purpose,modelRef`。这里的`\0`是canonical bytes自身包含的一个literal NUL byte `0x00`；`domainDefinitionDigest` exact为对该完整canonical byte array直接做一次SHA-256，不得再次拼separator、frame或JSON编码。最大65536 bytes。
- patch canonical bytes为 UTF-8 prefix `prologue-model-catalog-patch-v1\0` + exact patch canonical JSON：Model variant固定键序`schemaVersion,entryType,replacement`且replacement使用model definition canonical JSON；purpose variant固定键序`schemaVersion,entryType,operation`，bind operation键序`kind,purpose,modelRef`，clear键序`kind,purpose`。`\0`同样是canonical bytes自身的literal NUL；patch fingerprint exact为对该完整canonical byte array直接做一次SHA-256，不得二次加入separator。update不允许variant转换；Model `replacement.modelId`必须与current modelId一致；purpose reducer对current sorted entries应用bind/clear后重建完整sorted/unique/bounded definition，new-key no-op稳定拒绝。
- changed field names表示typed command的replacement intent，不要求ledger前读取current：Model create固定=`modelId,provider,credentialRef,providerModelName,capabilities,pricing,enabled`；Model full-replacement update固定=`provider,credentialRef,providerModelName,capabilities,pricing,enabled`；purpose catalog create/update固定=`bindings`。digest exact为 SHA-256 of UTF-8 `"prologue-model-changed-fields-v1\0" + JSON.stringify(names)`。actual no-op只由ledger miss后的prepare reducer比较current判定；不得为计算digest先读resource。
- filter canonical JSON固定`schemaVersion,entryType,enabled,providerId,adapterRef`，不适用/缺省字段写null；最大4096 bytes。summary canonical JSON固定`schemaVersion,entryType,snapshot,purposeCatalog`，不适用variant写null；最大65536 bytes。query只按definition facts exact match，不读registry/credential；public Model list只构造model variant filter。
- 每个public binding projection的`bindingFingerprint` exact为SHA-256 of `UTF8("prologue-model-purpose-binding-v1\0") || FRAME(canonicalExactRefBytes(purposeCatalogRef,"model")) || FRAME(UTF8(purpose)) || FRAME(canonicalExactRefBytes(modelRef,"model"))`。`canonicalExactRefBytes`必须直接消费accepted `packages/sdk/src/kernel/admin/exact-ref.ts` owner的返回bytes；ITEM-03不得复制canonicalizer、以`JSON.stringify(ref)`替代或再包一层ExactRef separator，purpose binding只对accepted bytes做本式规定的single `FRAME`。`bindingRevision=purposeCatalogRef.revision`、`catalogFingerprint=AdminSnapshot.fingerprint`。clear receipt只含`state="unbound"`且没有`modelRef/bindingFingerprint`。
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

#### ACT-008 Model resolution

ACT-008 把 ACT-007 已持久化的 exact Model 或 purpose binding 投影成不可 silent-latest 的 resolution receipt。唯一 durable truth 是 accepted ITEM-06 same-kind `frozen-resource-bundle`；ITEM-03 **不**创建 `ExactRef<"model-resolution-receipt">`、resolution repository、第二 bundle codec 或 lookup Port。architecture 里 Tokenizer 草图的该 kind 不得反向要求本 Item 开第二 ledger。

**Closed input。** `ResolveModelInput` 必须是 plain closed own-enumerable data graph；拒绝 missing/extra/symbol/inherited/accessor/class/Proxy/coercion/显式 `undefined`/cycle/nonfinite/unsafe integer。public 不接受 owner、providerId、credentialRef、adapter descriptor、Policy proof/digest、attachment、callback 或 guard。`sessionRef` 必填；`operationRef` 只能作为 session 下的 optional ExactRef 出现。若 factory 注入 `expectedSessionRef`，input.sessionRef 必须逐字段 exact 相等，否则 `MODEL_RESOLUTION_DENIED` 且 Model/freeze/Credential/attachment 调用 0。本任务不调用 ITEM-04 Session/Operation repository；scope 只做 closed ExactRef + 可选 trusted equality。`idempotencyKey` 沿用 accepted ITEM-06 safe key（UTF-8 `1..256` bytes，`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`）。purpose 沿用 CTR-003。`requiredCapabilities` 不是 `Partial<ModelCapabilities>`。

Requirement 封闭语法：`input` 按 `text,image` 固定顺序、无重复、长度 `1..2`；`toolCalls` / `nativeStructuredOutput` / `options.seed` / `options.parallelToolCalls` 为 required boolean，`true` 表示本次要求支持，`false` 表示不要求；`reasoning` 为 `"none"|"optional"|"required"`；`minInputTokens` / `minOutputTokens` 若出现则为 integer `1..2147483647`；`temperature` 若出现则 finite 且 `0..2`；`topP` 若出现则 finite 且 `0..1`；`stopSequenceCount` 与 `maxStopSequenceUtf8Bytes` 必须同时缺省或同时为 positive safe integer；`toolChoice` 若出现则属于 closed enum；`reasoningEffort` 若出现则属于 closed enum。缺省 option 不由 Provider 默认补齐。

**唯一 bundle 投影。** exact 一次 freeze 一个 Model row；purpose 在同一次 same-kind bundle 内 freeze purpose singleton（`id="model-purpose-bindings"`）与 target Model 两 row。pre-read 只用于构造 `FreezeExactInput.resources[].expectedFingerprint`，不是最终 truth。freeze 之后只消费 bundle 内 frozen snapshots，并重证 purpose→Model 唯一映射。delete policy 固定复用 ACT-007 `preserve_frozen_snapshot`。Model freeze **无** attachment binding；Provider callback 不进入 bundle。

`capabilityContextDigest` 由 ITEM-03 内部计算，只做 ITEM-06 trusted equality binding，**不是** ITEM-12 Policy / approval / Host capability / dispatch proof。`resolve` 与 `prepareUse` 必须得到 byte-identical digest；二者只是输入投影不同，公式本身只有一份。

```text
capabilityContextDigest = SHA256(
  UTF8("prologue-model-resolution-capability-context-v1\0")
  || FRAME(canonicalExactRefBytes(sessionRef,"session"))
  || FRAME(operationRef ? canonicalExactRefBytes(operationRef,"operation") : EMPTY)
  || FRAME(UTF8(selectionKindForDigest))
  || FRAME(selectorBytes)
  || FRAME(UTF8(capabilityRequirementDigest))
)
```

`FRAME` 为 4-byte unsigned big-endian length + bytes；`EMPTY` 为零长度 frame payload；ExactRef 直接消费 accepted `canonicalExactRefBytes`。`selectionKindForDigest` 只允许 UTF-8 `"exact"` 或 `"purpose"`，**禁止** `"purpose_binding"`。

**`resolve` 从 closed input 取帧：**

| `input.selection.kind` | `selectionKindForDigest` | `selectorBytes` |
|---|---|---|
| `"exact"` | `"exact"` | `canonicalExactRefBytes(input.selection.modelRef,"model")` |
| `"purpose"` | `"purpose"` | `UTF8(input.selection.purpose)` |

**`prepareUse` 从 closed receipt 重算同一 digest，不得读 live `models.get` / `getPurposeBinding`，也不得把 `receipt.source` 原样写入 FRAME：**

| `receipt.source` | `purposeBinding` | `selectionKindForDigest` | `selectorBytes` |
|---|---|---|---|
| `"exact"` | **必须缺省**（own key 不存在）。purpose 缺省时 receipt digest 的 purposeBinding 帧为 `EMPTY` | `"exact"` | `canonicalExactRefBytes(receipt.modelRef,"model")` |
| `"purpose_binding"` | **必填**且 closed：`purpose` / `catalogRef` / `catalogFingerprint` / `bindingFingerprint` 四键齐全 | `"purpose"`（**不是** `"purpose_binding"`） | `UTF8(receipt.purposeBinding.purpose)` |

`prepareUse` 在重算前若发现：`source` 非上述两值、`source==="exact"` 却带 `purposeBinding`、`source==="purpose_binding"` 却缺 `purposeBinding` 或其 `purpose`，一律 `MODEL_INPUT_INVALID`，`readBundle` / `resolveForUse` / attachment = 0。`readBundle` 与 `resolveForUse` 的 `capabilityContextDigest` 参数必须是这次重算值，禁止 caller 注入、禁止 `UTF8(receipt.source)`、禁止把缺省 purpose 误写成 `EMPTY` selector（exact 的 selector 是 `modelRef`，不是 `EMPTY`）。

same key / same closed input 走 ITEM-06 bundle-first replay；same key / different command（含不同 selection、requirement 或 scope）在 freeze 处 `IDEMPOTENCY_CONFLICT`，Credential/prepareUse=0。ITEM-03 不另建 idempotency row。

**Receipt 不含 Policy proof。** `ModelResolutionReceipt` 没有 `policyReceipt` / `proofDigest` / `decision` 字段。Model/Provider 能力只做 ITEM-03 纯比较：`required ⊆ frozen Model.capabilities`，并重验 frozen Model.capabilities ⊆ frozen Provider descriptor（token maxima 除外，descriptor 不声明 window）。比较失败 `MODEL_CAPABILITY_MISMATCH`。ITEM-12 PolicyReceipt / enforcement lease 是 ACT-010/012 在 dispatch 前另取的独立事实，不得由本 receipt 伪造或回填。

逐字段比较：`required.input ⊆ model.input`；`toolCalls/nativeStructuredOutput/options.seed/options.parallelToolCalls` 仅当 required 为 `true` 时要求 Model 同字段为 `true`；`reasoning="none"` 总满足，`"optional"` 要求 Model `optional|required`，`"required"` 要求 Model `required`；`minInputTokens`/`minOutputTokens` 要求对应 Model `max*` 存在且 `>=`；`temperature`/`topP` 要求 Model range 存在且包含该值；两个 stop 字段要求 Model `stopSequences` 存在且 `maxItems>=count`、`maxUtf8BytesPerItem>=bytes`；`toolChoice`/`reasoningEffort` 必须属于 Model 对应 closed set。boolean `false` 与缺省 option 不构成要求。

```text
capabilityRequirementDigest = SHA256(
  UTF8("prologue-model-capability-requirement-v1\0")
  || FRAME(fixedCanonicalRequirementBytes)
)

capabilityFingerprint = SHA256(
  UTF8("prologue-model-capability-fingerprint-v1\0")
  || FRAME(fixedCanonicalModelCapabilitiesBytes)
)

resolutionReceiptDigest = SHA256(
  UTF8("prologue-model-resolution-receipt-v1\0")
  || FRAME(canonicalExactRefBytes(sessionRef,"session"))
  || FRAME(operationRef ? canonicalExactRefBytes(operationRef,"operation") : EMPTY)
  || FRAME(UTF8(source))
  || FRAME(canonicalExactRefBytes(modelRef,"model"))
  || FRAME(UTF8(modelFingerprint))
  || FRAME(UTF8(providerId))
  || FRAME(canonicalExactRefBytes(credentialRef,"credential"))
  || FRAME(canonicalExactRefBytes(adapterRef,"provider-adapter"))
  || FRAME(UTF8(adapterDescriptorDigest))
  || FRAME(UTF8(providerModelName))
  || FRAME(UTF8(capabilityRequirementDigest))
  || FRAME(UTF8(capabilityFingerprint))
  || FRAME(canonicalExactRefBytes(frozenBundleRef,"frozen-resource-bundle"))
  || FRAME(UTF8(frozenBundleReceiptDigest))
  || FRAME(purposeBinding ? fixedCanonicalPurposeBindingBytes : EMPTY)
)
```

requirement canonical bytes 与 ACT-007 definition bytes 同一编码器：无空白、UTF-8、ECMAScript `JSON.stringify` 的 string / finite-number lexical form。禁止 pretty-print、BOM、platform newline、`toJSON`、getter 或依赖对象插入顺序的 `JSON.stringify(requirement)`（除非该对象已是下列固定键序且缺省已写成 `null`）。固定键序 `schemaVersion,input,toolCalls,nativeStructuredOutput,reasoning,minInputTokens,minOutputTokens,options`；options 固定 `temperature,topP,stopSequenceCount,maxStopSequenceUtf8Bytes,seed,toolChoice,parallelToolCalls,reasoningEffort`；optional 缺省写 literal `null`。`input` 按 requirement 语法 `text,image` 排序；整数用十进制、无前导零、与 `JSON.stringify(n)` / `String(n)` 相同。`fixedCanonicalRequirementBytes` 就是该 JSON 字符串的 UTF-8 bytes，不再包第二层 JSON。

Model capabilities bytes 复用 ACT-007 已冻结 `capabilitiesJson` 键序（`input` 为 ACT-007 `image,text`，**不要**改成 requirement 的 `text,image`），不新造第二 capabilities codec。purpose binding bytes = `UTF8("prologue-model-resolution-purpose-binding-v1\0") || FRAME(UTF8(purpose)) || FRAME(canonicalExactRefBytes(catalogRef,"model")) || FRAME(UTF8(catalogFingerprint)) || FRAME(UTF8(bindingFingerprint))`。`bindingFingerprint` 复用 CTR-003 已接受公式。SHA 只调用 accepted `sha256Digest`。receipt 是 detached/deep-frozen 内存投影；不持久化 callback、use lease、credential token/secret、endpoint/header、prompt/body、owner 原文。

**Receipt 字段来源（禁止 live get）。** `resolve` 在 `freeze` 返回后只读 bundle 内 frozen snapshots 投影 receipt。下列字段不得取自 freeze 前的 `models.get` / `getPurposeBinding`、不得取自 live Credential inspect 以外的 catalog 重读，也不得在 `prepareUse` 时改读 latest：

| Receipt 字段 | 唯一来源 | 禁止 |
|---|---|---|
| `sessionRef` / `operationRef` | closed input | live Session/Operation |
| `source` | `input.selection.kind==="purpose"` → `"purpose_binding"`，否则 `"exact"` | live catalog |
| `modelRef` | frozen bundle **model variant** ExactRef | live `models.get` |
| `modelFingerprint` | 同一 frozen model variant 的 `AdminSnapshot.fingerprint` | live get fingerprint |
| `providerId` | frozen model `provider.descriptor.providerId` | live descriptor / inspect |
| `credentialRef` | frozen model `credentialRef` | live get / inspect 回填 |
| `adapterRef` | frozen model `provider.adapterRef` | live registry |
| `adapterDescriptorDigest` | frozen model `provider.descriptorDigest` | 用 current descriptor 重算 |
| `providerModelName` | frozen model `providerModelName` | live get |
| `capabilityRequirementDigest` | closed input requirement canonical bytes | live |
| `capabilityFingerprint` | frozen model `capabilities` 的 ACT-007 bytes | live capabilities |
| `frozenBundleRef` / `frozenBundleReceiptDigest` | 当次 ITEM-06 freeze receipt | 自造第二 ledger |
| `purposeBinding.purpose` | frozen purpose catalog 命中 entry | 只信 input.purpose |
| `purposeBinding.catalogRef` | frozen purpose catalog row ExactRef（`id="model-purpose-bindings"`） | live `getPurposeBinding` |
| `purposeBinding.catalogFingerprint` | 同一 frozen purpose row 的 `AdminSnapshot.fingerprint` | live |
| `purposeBinding.bindingFingerprint` | CTR-003 公式，参数全部来自 frozen catalogRef + frozen purpose + frozen modelRef | live |
| `receiptDigest` | 上表字段代入 `resolutionReceiptDigest` | live |

exact receipt **不得**带 `purposeBinding`（purpose 缺省，`resolutionReceiptDigest` 最后一帧 `EMPTY`）。purpose receipt 四键必填。`prepareUse` 返回的 `receipt` 必须与输入 receipt byte-equivalent，不得用 live 字段替换。

**resolve 控制顺序。** closed-validate input → scope equality → exact `models.get` 一次，或 purpose `getPurposeBinding` + `get(target)` 各一次 → 一次 `freeze`（exact 1 row / purpose 2 row）→ 只读 frozen snapshots 并重证 purpose 映射、enabled、binding ref/descriptor/digest/providerId → `credentials.inspect(exact credentialRef)` 恰好一次 → 纯能力比较 → 投影 receipt。`inspect` 必须 `state="ready"` 且 `providerId` 与 frozen descriptor exact 相同；本任务不调用 `authorizeUse`。freeze replay 后仍必须重跑 inspect 与能力比较，不得因 bundle 已存在而跳过。

**prepareUse 与 lease 语义。** `prepareUse` 是 ACT-010 消费的 ITEM-03 内部 seam，不是 public API，也不写 ITEM-04/10 fence。顺序固定：closed-validate receipt 与 `receiptDigest` → 按上表从 receipt 重算 `capabilityContextDigest` → `readBundle` 一次（exact scope + 该重算 digest + `frozenBundleReceiptDigest`）→ 对 receipt.modelRef `resolveForUse` 一次（同一 digest）→ 从 **frozen** Provider binding 构造 CTR-001 full descriptor 并 `attachments.resolveUseLease` 一次。返回的 `frozenModel` 必须是 bundle 内 frozen **model variant** 经 ACT-007 `projectModelSnapshot` 得到的 public snapshot，不得改读 latest，也不得投影 purpose catalog row；`modelUseDigest` / `providerLeaseDigest` 逐字投影 ITEM-06 / ACT-001-A owner digest。已签发的 Model frozen-use 与 Provider attachment lease 采用 accepted CTR-ITEM-06-005 / CTR-ITEM-06-006：**不追溯撤销**；use-read 先赢则 issued lease 继续有效，mutation 先赢则按 live/tombstone/disabled 固定矩阵裁决。本 WO 不发明 `recordGuardDigest` / caller boolean / JS mutex，也不在 receipt 上增加 fence 字段。ACT-010 必须每次 dispatch 重新 `prepareUse`，再把 `receiptDigest + frozenBundleRef + frozenBundleReceiptDigest + capabilityRequirementDigest + capabilityFingerprint + modelUseDigest + providerLeaseDigest` 纳入它自己的 Attempt command fingerprint；唯一 dispatch fence 仍是 ITEM-04 `prepareAttempt`/`markDispatched`。ITEM-10 Effect fence 不适用于 Model resolution。Credential authorize 与 Provider execute 仍为 0，直到 ACT-010 fence 成功。

**ITEM-04/10/12 消费缝（本 Item 只声明，不实现对方 producer）。**

| 下游 | 本 receipt / prepareUse 提供的唯一事实 | 明确不提供 |
|---|---|---|
| ACT-010 / ITEM-04 | 上列 bundle 坐标 + requirement/capability digest + `frozenModel` + 当次 process-local `modelUseDigest`/`providerLeaseDigest`/`providerUseLease` | `ExactRef<"model-resolution-receipt">`、`recordGuardDigest`、Attempt/dispatch fence |
| ACT-010 / ITEM-12 | 无。Policy proof 不在 ACT-008 receipt 上 | PolicyReceipt、evaluatePolicy 调用、capability-use proof digest |
| ITEM-10 | 无。ModelCall 不是 Effect | Effect identity / grant / dispatch fence |

**错误优先级（resolve / prepareUse）。** 唯一 factory 为 `createModelResolutionError`。

| 顺序 | condition | code | 后续调用 |
|---:|---|---|---|
| 1 | malformed input/receipt/ref/key | `MODEL_INPUT_INVALID` | 全部 0 |
| 2 | scope absent/foreign/mismatch | `MODEL_RESOLUTION_DENIED` | Model 及以后 0 |
| 3 | purpose absent/cleared/non-unique/corrupt | `MODEL_RESOLUTION_AMBIGUOUS` | freeze 及以后 0 |
| 4 | Model absent/stale/tombstone、freeze drift、purpose→Model 重证失败 | `MODEL_REF_STALE` | Credential/prepareUse 0 |
| 5 | frozen Model disabled | `MODEL_RESOLUTION_DENIED` | Credential/prepareUse 0 |
| 6 | Durable Model row 的 definition/provider digest 与 stored snapshot fingerprint 不自洽；production codec 在 freeze decode/roundtrip 拒绝 | `RECONCILIATION_REQUIRED` | frozen bundle commit/Credential/prepareUse 0；无 raw cause/context |
| 7 | Credential absent / deleted | `CREDENTIAL_NOT_FOUND` | prepareUse 0 |
| 8 | Credential `reauth_required` | `REAUTH_REQUIRED` | prepareUse 0 |
| 9 | Credential `unavailable` | `CREDENTIAL_UNAVAILABLE` | prepareUse 0 |
| 10 | Credential providerId 不匹配 | `ATTACHMENT_MISMATCH` | prepareUse 0 |
| 11 | 纯 Model/Provider 能力不足 | `MODEL_CAPABILITY_MISMATCH` | prepareUse 0 |
| 12 | same key / different freeze command | `IDEMPOTENCY_CONFLICT` | Credential/prepareUse 0 |
| 13 | Provider callback 未 reattach | `ATTACHMENT_MISSING` | dispatch 0 |
| 14 | Provider descriptor/version/fingerprint 漂移 | `ATTACHMENT_MISMATCH` | dispatch 0 |
| 15 | Store/Clock/codec/source contract failure | `RECONCILIATION_REQUIRED` 或 accepted Admin/Runtime 投影 | dispatch 0 |

resolution error policy：`MODEL_INPUT_INVALID=(never,fix_input)`、`MODEL_RESOLUTION_DENIED=(never,refresh_ref)`、`MODEL_RESOLUTION_AMBIGUOUS=(never,refresh_ref)`、`MODEL_REF_STALE=(never,refresh_ref)`、`MODEL_CAPABILITY_MISMATCH=(never,fix_input)`、`IDEMPOTENCY_CONFLICT=(never,fix_input)`、`CREDENTIAL_NOT_FOUND=(never,refresh_ref)`、`REAUTH_REQUIRED=(after_reauth,reauthenticate)`、`CREDENTIAL_UNAVAILABLE=(same_operation,reconcile)`、`ATTACHMENT_MISSING=(never,recompose_runtime)`、`ATTACHMENT_MISMATCH=(never,recompose_runtime)`、`RECONCILIATION_REQUIRED=(never,reconcile)`。freeze/use Admin 投影：`ADMIN_INPUT_INVALID→MODEL_INPUT_INVALID`；`IDEMPOTENCY_CONFLICT` 原样；`REF_STALE|RESOURCE_TOMBSTONED|FINGERPRINT_MISMATCH|RESOURCE_REVOKED→MODEL_REF_STALE`；`RESOURCE_DISABLED|RESOLUTION_DENIED→MODEL_RESOLUTION_DENIED`；`ATTACHMENT_MISSING` 原样；其余 `ATTACHMENT_*|CONTRACT_MISMATCH` 与 Host 完整性错误按上表。error/log/event 不含 owner、catalog 正文、Model definition、credential label/secret/token、callback、endpoint/header、prompt/body 或 path。cross-owner 与 absent 同形。

**恢复。** crash 在 bundle commit 前无 bundle；commit outcome unknown 只用原 closed input/key 显式重进，不自动 second commit。bundle 后 / receipt 前不得新增 resolution row。restart 后 `readBundle` 可恢复 bundle，但 Provider registry 为空；exact reattach 前 `prepareUse` 为 `ATTACHMENT_MISSING`。本任务无 timer/signal；取消不回滚 bundle、不撤销已发 lease、不伪称 detach。

**Composition。** freeze service 必须与 ACT-007 共用同一 owner/Store/Clock，`resourceKind="model"`，`deletePolicy="preserve_frozen_snapshot"`，stored-record codec为`model/adapters/model-catalog-admin-registration.ts`唯一`createModelCatalogStoredRecordCodec()`；test/Runtime只消费该accepted factory，不重建第二byte-compatible codec。Mock与production共用validator、preimage、错误和race语义；Mock不声称Host durability、Policy、fence、attachment authenticity或secret安全。

##### FX-ITEM-03-024 closed oracle

路径：`packages/sdk/test/fixtures/item-03/model-resolution-use-v1.json`。writer 必须手写该 JSON；禁止 production helper 生成 expected。根 own keys 恰好按字母序核验为 `concurrencyCases,fixtureId,localSeeds,negativeCases,pinned,positiveCases,recoveryCases,schemaVersion`。`schemaVersion=1`，`fixtureId="FX-ITEM-03-024"`。四组长度恰好 `4/18/4/12`，合计 38 行，`caseId` 全局唯一且顺序固定为下表。

`pinned` 字面量（全部 positive 与未改写的 row 必须逐字复用；不得换 Clock/owner/session）：

```text
owner = { appId: "prologue.test.item03", ownerSubjectId: "item03-res-008" }
clock = { wallTimeMs: 1700000000000, monotonicMs: 1000, clockFingerprint: "item03-res-008-clock-v1" }
sessionRef = { kind: "session", id: "session:res-008", revision: 1 }
expectedSessionRef = sessionRef
```

`localSeeds` 只允许下列三项；FX-005 只读复用 `model-a` / `model-b` / `model-disabled` / `credential-a` / `credential-b` / `credential-foreign` / purpose `chat`。不得改 FX-005 catalog schema 或 preimage。

| seedId | 安装 | 关键事实 |
|---|---|---|
| `model-full` | ACT-007 create | `id="model:gpt-4-full"` rev 1；provider/credential 同 `model-a`；`enabled=true`；capabilities `input=["image","text"]`，`toolCalls/nativeStructuredOutput=true`，`reasoning="required"`，`maxInputTokens=128000`，`maxOutputTokens=4096`，options `temperature={0,2}`，`topP={0,1}`，`stopSequences={maxItems:8,maxUtf8BytesPerItem:64}`，`seed=true`，`toolChoice=["auto","exact_tool","none","required"]`，`parallelToolCalls=true`，`reasoningEfforts=["high","low","medium","minimal","xhigh"]` |
| `model-tokens` | ACT-007 create | `id="model:gpt-4-tokens"` rev 1；provider/credential/capabilities 同 `model-a`，另加 `maxInputTokens=8192`，`maxOutputTokens=1024` |
| `purpose-draft` | ACT-007 bind | singleton 增加 `{purpose:"draft", modelRef:{kind:"model",id:"model:gpt-4-tokens",revision:1}}`；不得改 `chat→model:gpt-4@1` |

**Closed row schema。** 每行 own keys 恰好：`caseId,category,input,seed,requirement,clock,owner,digestInputs,expectedCode,expectedSource,frozenResourceCount,expectedFreezeCalls,expectedCredentialCalls,expectedAttachmentCalls,expectedProofCalls,expectedDispatchCalls,expectedFenceWrites,expectedProviderReplay,winner,fault`。JSON 中不得出现 `undefined`；缺省用 `null`。

```text
input = closed ResolveModelInput 或 null（仅 prepareUse-only 行；此时 seed.priorReceiptCaseId 必填）
seed = {
  catalogBase: "FX-ITEM-03-005",
  modelSeedId,
  purposeSeedId: "purpose-chat" | "purpose-draft" | "absent" | "cleared",
  credentialSeedId,
  credentialState: "ready" | "reauth_required" | "unavailable" | "deleted" | "absent",
  credentialProviderIdOverride: string | null,
  attachmentState: "attached" | "missing" | "mismatch" | "detached",
  liveGetOverlay: null | "stale-target" | "stale-revision" | "disabled" | "binding-digest-drift" | "raw-store-overlay",
  priorReceiptCaseId: caseId | null
}
requirement = closed ModelCapabilityRequirementV1 或 null（input 已含 requirement 时仍必须再写同一对象，便于 VAL 对账）
clock = "pinned" | 与 pinned.clock 逐字段相等的对象
owner = "pinned" | "foreign"
digestInputs = null | {
  owner, clock, seedId, idempotencyKey, sessionRef,
  operationRef: ExactRef<"operation"> | null,
  selectionKindForDigest: "exact" | "purpose",
  selector: ExactRef<"model"> | purpose string,
  requirementCanonicalJson
}
expectedCode = null（成功）或 ModelResolutionErrorCode
expectedSource = "exact" | "purpose_binding" | null
frozenResourceCount = 0 | 1 | 2
expectedFreezeCalls / expectedCredentialCalls / expectedAttachmentCalls = 0 | 1
expectedProofCalls = 0
expectedDispatchCalls = 0
expectedFenceWrites = 0
expectedProviderReplay = 0
winner = "left" | "right" | null
fault = null | 下表 fault 字面量
```

四个 positive 的 `digestInputs` 必填；`selectionKindForDigest` 在 purpose 行必须是 `"purpose"`，禁止 `"purpose_binding"`。`requirementCanonicalJson` 必须是下表无空白 JSON。bundle 坐标不手写 hex：`frozenBundleRef = {kind:"frozen-resource-bundle", id: ITEM-06 freezeKey(ownerNamespaceDigest(pinned.owner), resourceKind="model", idempotencyKey), revision:1}`；`frozenBundleReceiptDigest` / `modelFingerprint` / `catalogFingerprint` / `receiptDigest` 由 focused test 用 pinned Clock/owner/seed + accepted ITEM-06 / ACT-007 / 本页公式独立重算，禁止调用 production resolution helper 生成 expected。

**固定 requirement canonical JSON（无空白）：**

- `REQ-MINIMAL`：`{"schemaVersion":1,"input":["text"],"toolCalls":false,"nativeStructuredOutput":false,"reasoning":"none","minInputTokens":null,"minOutputTokens":null,"options":{"temperature":null,"topP":null,"stopSequenceCount":null,"maxStopSequenceUtf8Bytes":null,"seed":false,"toolChoice":null,"parallelToolCalls":false,"reasoningEffort":null}}`
- `REQ-FULL`：`{"schemaVersion":1,"input":["text","image"],"toolCalls":true,"nativeStructuredOutput":true,"reasoning":"required","minInputTokens":1,"minOutputTokens":1,"options":{"temperature":0.7,"topP":0.9,"stopSequenceCount":2,"maxStopSequenceUtf8Bytes":16,"seed":true,"toolChoice":"auto","parallelToolCalls":true,"reasoningEffort":"high"}}`
- `REQ-TOKENS`：`{"schemaVersion":1,"input":["text"],"toolCalls":false,"nativeStructuredOutput":false,"reasoning":"none","minInputTokens":1000,"minOutputTokens":256,"options":{"temperature":null,"topP":null,"stopSequenceCount":null,"maxStopSequenceUtf8Bytes":null,"seed":false,"toolChoice":null,"parallelToolCalls":false,"reasoningEffort":null}}`
- `REQ-CAP-INPUT`：`{"schemaVersion":1,"input":["image"],"toolCalls":false,"nativeStructuredOutput":false,"reasoning":"none","minInputTokens":null,"minOutputTokens":null,"options":{"temperature":null,"topP":null,"stopSequenceCount":null,"maxStopSequenceUtf8Bytes":null,"seed":false,"toolChoice":null,"parallelToolCalls":false,"reasoningEffort":null}}`
- `REQ-CAP-OPTION`：`{"schemaVersion":1,"input":["text"],"toolCalls":false,"nativeStructuredOutput":false,"reasoning":"none","minInputTokens":null,"minOutputTokens":null,"options":{"temperature":0.5,"topP":null,"stopSequenceCount":null,"maxStopSequenceUtf8Bytes":null,"seed":false,"toolChoice":null,"parallelToolCalls":false,"reasoningEffort":null}}`
- `REQ-CAP-TOKEN`：`{"schemaVersion":1,"input":["text"],"toolCalls":false,"nativeStructuredOutput":false,"reasoning":"none","minInputTokens":1,"minOutputTokens":null,"options":{"temperature":null,"topP":null,"stopSequenceCount":null,"maxStopSequenceUtf8Bytes":null,"seed":false,"toolChoice":null,"parallelToolCalls":false,"reasoningEffort":null}}`

**38 行字面 oracle。** 列 `code` 为 `expectedCode`（`ok` = JSON `null`）。`src` 为 `expectedSource`。`n` 为 `frozenResourceCount`。`F/C/A` 为 freeze / credential inspect / attachment。`proof/dispatch/fence/replay` 全表恒 0，不再占列。positive 含 `resolve` 后立刻 `prepareUse`。`left` = mutation 先赢；`right` = resolve / prepareUse 先赢。

| caseId | 触发（seed / input / fault） | code | src | n | F | C | A | winner | fault |
|---|---|---|---|---:|---:|---:|---:|---|---|
| `RES-POS-exact-one-row` | FX-005 `model-a`；exact `{kind:model,id:model:gpt-4,revision:1}`；`REQ-MINIMAL`；key=`res-pos-exact-one-row`；无 operationRef；cred ready；adapter attached | ok | exact | 1 | 1 | 1 | 1 | null | null |
| `RES-POS-purpose-two-row` | purpose `"chat"` → `model-a`；`REQ-MINIMAL`；key=`res-pos-purpose-two-row`；无 operationRef；digestInputs.selectionKindForDigest=`purpose`，selector=`chat` | ok | purpose_binding | 2 | 1 | 1 | 1 | null | null |
| `RES-POS-exact-full-option` | local `model-full`；exact `{id:model:gpt-4-full,revision:1}`；`REQ-FULL`；key=`res-pos-exact-full-option`；`operationRef={kind:operation,id:operation:res-008-full,revision:1}` | ok | exact | 1 | 1 | 1 | 1 | null | null |
| `RES-POS-purpose-min-tokens` | local `purpose-draft` + `model-tokens`；purpose `"draft"`；`REQ-TOKENS`；key=`res-pos-purpose-min-tokens`；无 operationRef；selectionKindForDigest=`purpose` | ok | purpose_binding | 2 | 1 | 1 | 1 | null | null |
| `RES-NEG-input-invalid` | closed input 多一个 own key `providerId` | MODEL_INPUT_INVALID | null | 0 | 0 | 0 | 0 | null | `input_extra_key` |
| `RES-NEG-scope-denied` | input.sessionRef 与 factory `expectedSessionRef` 不等 | MODEL_RESOLUTION_DENIED | null | 0 | 0 | 0 | 0 | null | `scope_mismatch` |
| `RES-NEG-purpose-absent` | purpose `"missing"`；catalog 仅 `chat` | MODEL_RESOLUTION_AMBIGUOUS | null | 0 | 0 | 0 | 0 | null | `purpose_absent` |
| `RES-NEG-purpose-cleared` | purpose `"chat"`；`purposeSeedId="cleared"`（bindings=[]） | MODEL_RESOLUTION_AMBIGUOUS | null | 0 | 0 | 0 | 0 | null | `purpose_cleared` |
| `RES-NEG-purpose-drift` | purpose `"chat"` 仍指向 `{id:model:gpt-4,revision:1}`，live 该 ref 已不存在（`liveGetOverlay="stale-target"`）；getPurposeBinding 成功，`models.get` 失败 | MODEL_REF_STALE | null | 0 | 0 | 0 | 0 | null | `purpose_target_stale` |
| `RES-NEG-model-stale` | exact `{id:model:gpt-4,revision:1}`，live 已是 revision 2（`liveGetOverlay="stale-revision"`） | MODEL_REF_STALE | null | 0 | 0 | 0 | 0 | null | `model_ref_stale` |
| `RES-NEG-model-disabled` | exact FX-005 `model-disabled`；`freeze()` 调用后 ITEM-06 `RESOURCE_DISABLED` → 本码 | MODEL_RESOLUTION_DENIED | null | 0 | 1 | 0 | 0 | null | `model_disabled` |
| `RES-NEG-binding-digest-drift` | `liveGetOverlay="raw-store-overlay"`：live model-a 的 `descriptorDigest` 改为 `sha256:`+64 个 `0`，descriptor 字节不变且保留旧snapshot fingerprint；production codec在freeze首次读取时拒绝storage corruption，无bundle commit | RECONCILIATION_REQUIRED | null | 0 | 1 | 0 | 0 | null | `binding_digest_drift` |
| `RES-NEG-credential-missing` | `credentialState="absent"`；inspect `CREDENTIAL_NOT_FOUND` | CREDENTIAL_NOT_FOUND | null | 1 | 1 | 1 | 0 | null | `credential_absent` |
| `RES-NEG-credential-reauth` | `credentialState="reauth_required"` | REAUTH_REQUIRED | null | 1 | 1 | 1 | 0 | null | `credential_reauth` |
| `RES-NEG-credential-unavailable` | `credentialState="unavailable"` | CREDENTIAL_UNAVAILABLE | null | 1 | 1 | 1 | 0 | null | `credential_unavailable` |
| `RES-NEG-credential-provider-mismatch` | model-a + `credentialProviderIdOverride="anthropic"` | ATTACHMENT_MISMATCH | null | 1 | 1 | 1 | 0 | null | `credential_provider_mismatch` |
| `RES-NEG-capability-input` | model-a + `REQ-CAP-INPUT` | MODEL_CAPABILITY_MISMATCH | null | 1 | 1 | 1 | 0 | null | `capability_input` |
| `RES-NEG-capability-option` | model-a + `REQ-CAP-OPTION` | MODEL_CAPABILITY_MISMATCH | null | 1 | 1 | 1 | 0 | null | `capability_option` |
| `RES-NEG-capability-token` | model-a + `REQ-CAP-TOKEN` | MODEL_CAPABILITY_MISMATCH | null | 1 | 1 | 1 | 0 | null | `capability_token` |
| `RES-NEG-idempotency-conflict` | 先跑 `RES-POS-exact-one-row` 同 key，再 exact `model-b` / 同 key | IDEMPOTENCY_CONFLICT | null | 0 | 1 | 0 | 0 | null | `idempotency_conflict` |
| `RES-NEG-attachment-missing` | 已有 POS-01 receipt；同进程从未 attach；`prepareUse` | ATTACHMENT_MISSING | exact | 1 | 0 | 0 | 1 | null | `attachment_never` |
| `RES-NEG-attachment-mismatch` | 已有 POS-01 receipt；slot 上 descriptor/version/fingerprint 漂移；`prepareUse` | ATTACHMENT_MISMATCH | exact | 1 | 0 | 0 | 1 | null | `attachment_drift` |
| `RES-REC-bundle-commit-response-loss` | freeze Store commit 已成功，当次抛 Runtime transport；禁止 second commit | RECONCILIATION_REQUIRED | null | 1 | 1 | 0 | 0 | null | `bundle_commit_response_loss` |
| `RES-REC-receipt-response-loss` | bundle 已在；receipt 投影丢失后同 input 重进；inspect/capability 仍跑；同一 bundle | ok | exact | 1 | 1 | 1 | 0 | null | `receipt_response_loss` |
| `RES-REC-restart-before-reattach` | 已有 POS-01 bundle；新进程 registry 空；`prepareUse` | ATTACHMENT_MISSING | exact | 1 | 0 | 0 | 1 | null | `restart_before_reattach` |
| `RES-REC-explicit-retry-after-bundle-commit` | 接 `bundle_commit_response_loss` 后同 key 显式重进；bundle-first 原 winner | ok | exact | 1 | 1 | 1 | 0 | null | `explicit_retry_after_bundle_commit` |
| `RES-CON-purpose-vs-freeze-left` | purpose clear 先提交；resolve freeze 见 catalog fingerprint 变 | MODEL_REF_STALE | null | 0 | 1 | 0 | 0 | left | `purpose_vs_freeze` |
| `RES-CON-purpose-vs-freeze-right` | freeze 先捕获旧 purpose+model | ok | purpose_binding | 2 | 1 | 1 | 0 | right | `purpose_vs_freeze` |
| `RES-CON-model-update-vs-freeze-left` | model update 先提交；freeze `FINGERPRINT_MISMATCH` | MODEL_REF_STALE | null | 0 | 1 | 0 | 0 | left | `model_update_vs_freeze` |
| `RES-CON-model-update-vs-freeze-right` | freeze 先捕获旧 snapshot | ok | exact | 1 | 1 | 1 | 0 | right | `model_update_vs_freeze` |
| `RES-CON-model-delete-vs-use-left` | 已有 POS-01 receipt；delete 先，`preserve_frozen_snapshot`；`prepareUse` 仍 old snapshot | ok | exact | 1 | 0 | 0 | 1 | left | `model_delete_vs_use` |
| `RES-CON-model-delete-vs-use-right` | `prepareUse` 先发 lease，再 delete；lease 不追溯撤销 | ok | exact | 1 | 0 | 0 | 1 | right | `model_delete_vs_use` |
| `RES-CON-credential-replace-vs-inspect-left` | replace 先进入 `rotation_pending/unavailable`；inspect 见 unavailable | CREDENTIAL_UNAVAILABLE | null | 1 | 1 | 1 | 0 | left | `credential_replace_vs_inspect` |
| `RES-CON-credential-replace-vs-inspect-right` | inspect 先见 ready | ok | exact | 1 | 1 | 1 | 0 | right | `credential_replace_vs_inspect` |
| `RES-CON-credential-delete-vs-inspect-left` | delete 先；inspect absent/deleted | CREDENTIAL_NOT_FOUND | null | 1 | 1 | 1 | 0 | left | `credential_delete_vs_inspect` |
| `RES-CON-credential-delete-vs-inspect-right` | inspect 先见 ready | ok | exact | 1 | 1 | 1 | 0 | right | `credential_delete_vs_inspect` |
| `RES-CON-attachment-detach-vs-lease-left` | 已有 POS-01 receipt；detach 先；`prepareUse` | ATTACHMENT_MISSING | exact | 1 | 0 | 0 | 1 | left | `attachment_detach_vs_lease` |
| `RES-CON-attachment-detach-vs-lease-right` | lease 先发；detach 后当次 lease 仍有效 | ok | exact | 1 | 0 | 0 | 1 | right | `attachment_detach_vs_lease` |

positive `digestInputs` 字面量：

| caseId | seedId | idempotencyKey | operationRef | selectionKindForDigest | selector | requirementCanonicalJson |
|---|---|---|---|---|---|---|
| `RES-POS-exact-one-row` | `model-a` | `res-pos-exact-one-row` | null | `exact` | `{kind:model,id:model:gpt-4,revision:1}` | `REQ-MINIMAL` |
| `RES-POS-purpose-two-row` | `model-a` | `res-pos-purpose-two-row` | null | `purpose` | `chat` | `REQ-MINIMAL` |
| `RES-POS-exact-full-option` | `model-full` | `res-pos-exact-full-option` | `{kind:operation,id:operation:res-008-full,revision:1}` | `exact` | `{kind:model,id:model:gpt-4-full,revision:1}` | `REQ-FULL` |
| `RES-POS-purpose-min-tokens` | `model-tokens` | `res-pos-purpose-min-tokens` | null | `purpose` | `draft` | `REQ-TOKENS` |

VAL-ITEM-03-033 必须核验：根键、`fixtureId`、38 个 `caseId` 顺序、每行 required keys、上表 `expectedCode/source/n/F/C/A/winner/fault`、四条 positive 的 `digestInputs` 键与 `selectionKindForDigest∈{exact,purpose}`，以及 fixture 全文不含 secret/callback/prompt/endpoint/raw owner/绝对路径。不得只数 4/18/4/12。

```ts
type ModelMessageTextInputPartV1 = Readonly<{
  kind: "text";
  text: string;
}>;

type ModelMessageResourceInputPartV1 = Readonly<{
  kind: "resource";
  ref: ExactRef<"result-resource">;
}>;

type ModelMessageToolCallInputPartV1 = Readonly<{
  kind: "tool_call";
  toolCallId: string;
  name: string;
  argumentsText: string;
}>;

type ModelMessageToolResultInputPartV1 =
  | Readonly<{
      kind: "tool_result";
      toolCallId: string;
      text: string;
      resourceRef?: ExactRef<"result-resource">;
    }>
  | Readonly<{
      kind: "tool_result";
      toolCallId: string;
      text?: never;
      resourceRef: ExactRef<"result-resource">;
    }>;

export type ModelMessageInputPartV1 =
  | ModelMessageTextInputPartV1
  | ModelMessageResourceInputPartV1
  | ModelMessageToolCallInputPartV1
  | ModelMessageToolResultInputPartV1;

export type ModelMessageInputV1 =
  | Readonly<{ role: "system"; parts: readonly ModelMessageTextInputPartV1[] }>
  | Readonly<{
      role: "user";
      parts: readonly (ModelMessageTextInputPartV1 | ModelMessageResourceInputPartV1)[];
    }>
  | Readonly<{
      role: "assistant";
      parts: readonly (ModelMessageTextInputPartV1 | ModelMessageToolCallInputPartV1)[];
    }>
  | Readonly<{ role: "tool"; parts: readonly ModelMessageToolResultInputPartV1[] }>;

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
  readonly messages: readonly ModelMessageInputV1[];
  readonly toolDefinitions: readonly ModelToolDefinition[];
  readonly structuredMode: StructuredMode;
  readonly options: ModelCallOptions;
  readonly timeouts: Readonly<{ connectMs: number; idleMs: number; totalMs: number }>; // P0 Domain classifyModelCallTimeoutsV1({ connectMs, idleMs, totalMs })；越界/形状 MODEL_INPUT_INVALID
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

### CTR-ITEM-03-016 Empty-tools option preflight（010-A）

`WO-ITEM-03-010-A` 只拥有纯 Domain `preflightModelCallOptionsV1`。不创建 Operation，不调用 ITEM-14，不实现 transport。当前实现对 malformed `modelRef` / `adapterRef` 仍经Admin validator泄漏`ADMIN_INPUT_INVALID`，偏离本CTR已冻结的malformed input=`MODEL_INPUT_INVALID`；`WO-ITEM-03-033`只在迁移Kernel ExactRef seam时纠正这两个触点，不改变本CTR。

- **Surface：** `packages/sdk/src/model/core/domain/model-call.ts#preflightModelCallOptionsV1`，由`model/core/index.ts`named投影。无 public export。
- **输入 / 输出：** closed options + 空 `toolDefinitions` + Model/adapter capability → frozen `ModelOptionResolutionReceipt`。空 tools 的 effective `toolChoice` 固定 `{kind:"none"}`，`parallelToolCalls=false`。
- **稳定错误：** `MODEL_INPUT_INVALID`、`MODEL_OPTION_UNSUPPORTED`、`MODEL_TOOL_CHOICE_UNAVAILABLE`。
- **Mock / 消费方：** focused `FX-ITEM-03-016` Domain 行。后继 010 application。
- **版本：** `1`。非空 Tool 或 dispatch 进入本切片为 breaking。CTR-ITEM-03-062 领取 leftover 非空 consume。

### CTR-ITEM-03-062 FrozenModelToolBundle consume（010 leftover remaining）

`WO-ITEM-03-010` leftover 剩余唯一产品已交付：`projectFrozenModelToolsForCallV1`。duck-type 已冻 `FrozenModelToolBundleV1`。不得调用 `freezeModelToolBundleV1`。`call-model.ts` / execute / sink / typed `T` out of scope。禁止 `010-H` / `010-L`。

- **Surface：** `packages/sdk/src/model/core/domain/frozen-model-tools.ts#projectFrozenModelToolsForCallV1`，由`model/core/index.ts`named投影。无 public export。
- **输入 / 输出：** closed `{ bundle, tools, toolChoice? }`。`tools` `1..128` 与 `bundle.entries` 同序。成功 `{ schemaVersion:1, toolDefinitionsFingerprint, bundleRef, receiptDigest, count }`。
- **稳定错误：** `MODEL_INPUT_INVALID`、`MODEL_TOOL_DEFINITION_STALE`、`MODEL_TOOL_CHOICE_UNAVAILABLE`。
- **Mock / 消费方：** focused `FX-ITEM-03-054`。010-A 回归。不得占用 `FX-ITEM-03-022`。
- **版本：** `1`。freeze / `010-H` / `010-L` / public 进入本切片为 breaking。CTR-ITEM-03-063 领取 leftover `call-model.ts` dispatch。

### CTR-ITEM-03-063 ModelCall prepare→markDispatched→execute（010 leftover remaining）

`WO-ITEM-03-010` leftover 剩余唯一产品已交付：`createModelCallV1`。duck-type `prepare(kind=model_call)` → `prepareAttempt` → `markDispatched` → 一次 `ModelNetworkHostPort.execute`。wrapping 05-008 Function execute 过薄（008 不新建 `model_call`）。sink / typed `T` / 12-005 out of scope。禁止 `010-H` / `010-L`。

- **Surface：** `packages/sdk/src/model/application/call-model.ts#createModelCallV1`。无 public export。
- **输入 / 输出：** factory `{ operations, modelNetwork }`；`start` 闭集八键 → `{ schemaVersion, operationRef, attemptRef, open }`。`open` 为 Host 三态。
- **稳定错误：** `MODEL_INPUT_INVALID`。prepare 非 applied 或 markDispatched 非 applied → execute=0。
- **Mock / 消费方：** focused `FX-ITEM-03-055`。consume leftover 回归。不得占用 `FX-ITEM-03-022`。
- **版本：** `1`。sink leftover 由 CTR-ITEM-03-064 领取。`010-H` / `010-L` / public / Function 发网进入本切片为 breaking。

### CTR-ITEM-03-064 ModelCall dispatched create + settleAttempt（010 leftover remaining）

`WO-ITEM-03-010` leftover 剩余唯一产品已交付：dispatched 后一次 duck-type `resources.create` 再 `settleAttempt`。unknown → `markAttemptUnknown` 且 create=0。typed `T` / incremental writer out of scope。禁止 `010-H` / `010-L`。

- **Surface：** `packages/sdk/src/model/application/call-model.ts#createModelCallV1`。无 public export。
- **输入 / 输出：** factory `{ operations, modelNetwork, resources }`；`start` 增 `finalize` + `terminalFingerprint`。成功可含 `resultRef`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-03-056`。`FX-ITEM-03-055` 回归。不得占用 `FX-ITEM-03-022`。
- **版本：** `1`。typed `T` / incremental writer / `010-H` / `010-L` / public 进入本切片为 breaking。adapter.finalize leftover 由 CTR-ITEM-03-065 领取。

### CTR-ITEM-03-065 ModelCall dispatched adapter.finalize（010 leftover remaining）

`WO-ITEM-03-010` leftover 剩余唯一产品已交付：factory duck-type `adapter.consume` + `adapter.finalize`。dispatched 后 `finalize` 恰好一次，`resources.create` 吃 finalize 输出。start `finalize` blob 作废，改 opaque `state`。`copyOpen` 允许 dispatched extra `frames` iterable。unknown / known_not_dispatched finalize=0。typed `T` / usage / public / Host Channel 译帧 out of scope。禁止 `010-H` / `010-L`。

- **Surface：** `packages/sdk/src/model/application/call-model.ts#createModelCallV1`。无 public export。
- **输入 / 输出：** factory `{ operations, modelNetwork, resources, adapter }`；`start` 闭集含 `state` 不含 `finalize` blob。成功可含 `resultRef`。对外 `open` 不含 `frames`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-03-057`。`FX-ITEM-03-055` / `056` 回归。不得占用 `FX-ITEM-03-022`。
- **版本：** `1`。typed `T` / Channel 运输 / `010-H` / `010-L` / public 进入本切片为 breaking。usage.commit leftover 由 CTR-ITEM-03-067 领取。

### CTR-ITEM-03-066 JS Channel → AsyncIterable（012 leftover remaining）

`WO-ITEM-03-012` leftover 剩余唯一产品已交付：`createTauriModelNetworkHostPort.execute` dispatched 把 Channel 译成 `AsyncIterable`。Host send 已关。012-H 脚本化 execute 仍不可达。05-008 copyOpen leftover-pin 忽略 extra `frames`。禁止 `012-Z`。无第五 command。

- **Surface：** `packages/sdk/src/model/adapters/tauri-model-network.ts#createTauriModelNetworkHostPort`。无 public export。
- **输入 / 输出：** 十九键 execute 不变。dispatched open 可含 `frames`。known_not_dispatched / unknown 无 frames。
- **稳定错误：** 既有 `MODEL_INPUT_INVALID` / 三态。gap/reorder 停 iterate，不改已返回开结果。
- **Mock / 消费方：** focused `FX-ITEM-03-058`。`FX-ITEM-03-053` 回归。不得占用 `FX-ITEM-03-022`。
- **版本：** `1`。第五 command / `012-Z` / 把 Channel 塞进 payload 为 breaking。

### CTR-ITEM-03-067 ModelCall dispatched usage.commit（010 leftover remaining）

`WO-ITEM-03-010` leftover 剩余唯一产品已交付：factory duck-type `usage.commit`。dispatched finalize 后 `commit` 恰好一次 leftover-pin `{schemaVersion, kind:"usage-receipt", attemptRef}`。unknown / known_not_dispatched commit=0。仍 `usageReceiptRefs:[]`。production 不得 import `commit-usage`。禁止 `010-H` / `010-L` / `013-F`。

- **Surface：** `packages/sdk/src/model/application/call-model.ts#createModelCallV1`。无 public export。
- **输入 / 输出：** factory 闭集加 `usage.commit`。dispatched → commit 一次再 settle；缺 usage → `MODEL_INPUT_INVALID`。commit throw → `MODEL_INPUT_INVALID` settle=0。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-03-059`。`FX-ITEM-03-055` / `056` / `057` 回归。不得占用 `FX-ITEM-03-022`。
- **版本：** `1`。terminal CAS / typed `T` / `010-H` / `010-L` / `013-F` / public 进入本切片为 breaking。usageReceiptRefs leftover 由 CTR-ITEM-03-068 领取。

### CTR-ITEM-03-068 ModelCall leftover-pin usageReceiptRefs（010 leftover remaining）

`WO-ITEM-03-010` leftover 剩余唯一产品已交付：dispatched `usage.commit` 输出 leftover-pin `{ref}` 后 `settleAttempt.usageReceiptRefs` 恰好一枚 ExactRef `"usage-receipt"`。unknown 不写；known_not_dispatched 仍 `[]`。缺 ref → `MODEL_INPUT_INVALID` settle=0。不传 `usageReceiptDigests`。production 不得 import `commit-usage`。禁止 `010-H` / `010-L` / `013-F`。

- **Surface：** `packages/sdk/src/model/application/call-model.ts#createModelCallV1`。无 public export。
- **输入 / 输出：** commit 输出 duck-type `{ref}`。dispatched settle `usageReceiptRefs:[ref]`；缺 ref → `MODEL_INPUT_INVALID`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-03-060`。`FX-ITEM-03-055` / `056` / `057` / `059` 回归。不得占用 `FX-ITEM-03-022`。
- **版本：** `1`。013-B source / Clock / digest pairing / typed `T` / `010-H` / `010-L` / `013-F` / public 进入本切片为 breaking。usageReceiptDigests leftover 由 CTR-ITEM-03-069 领取。

### CTR-ITEM-03-069 ModelCall leftover-pin usageReceiptDigests pairing（010 leftover remaining）

`WO-ITEM-03-010` leftover 剩余唯一产品已交付：dispatched commit 输出 leftover-pin `{ref, receiptDigest}` 后 `settleAttempt.usageReceiptDigests` 与 refs 同长度 1。unknown 不写；known_not_dispatched 不传非空 digests。缺 / 非法 digest → `MODEL_INPUT_INVALID` settle=0。不构造 013-B FRAME。不调 004-AT get。production 不得 import `commit-usage`。禁止 `010-H` / `010-L` / `013-F`。

- **Surface：** `packages/sdk/src/model/application/call-model.ts#createModelCallV1`。无 public export。
- **输入 / 输出：** commit 输出 duck-type `{ref, receiptDigest}`。`receiptDigest` 为 `sha256:`+64 小写 hex。dispatched settle 同长度 pairing；缺 digest → `MODEL_INPUT_INVALID`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-03-061`。`FX-ITEM-03-055` / `056` / `057` / `059` / `060` 回归。不得占用 `FX-ITEM-03-022`。
- **版本：** `1`。013-B FRAME / Clock / 004-AT get / typed `T` / `010-H` / `010-L` / `013-F` / public 进入本切片为 breaking。structuredOutput.finalize leftover 由 CTR-ITEM-03-072 领取。

### CTR-ITEM-03-072 ModelCall leftover structuredOutput.finalize（010 leftover remaining）

`WO-ITEM-03-010` leftover 剩余唯一产品已交付：factory duck-type `structuredOutput.finalize`。dispatched `resources.create` 后 leftover-pin `{schemaVersion, resultRef}` 恰好一次，再 leftover usage.commit。unknown / known_not_dispatched finalize=0。缺 structuredOutput → `MODEL_INPUT_INVALID`。production 不得 import `structured-output-service`。禁止 `010-H` / `010-L` / `013-F`。不得占用 `FX-ITEM-03-007`。

- **Surface：** `packages/sdk/src/model/application/call-model.ts#createModelCallV1`。无 public export。
- **输入 / 输出：** factory 闭集加 `structuredOutput.finalize`。dispatched create 后 finalize leftover-pin `{schemaVersion, resultRef}`；throw → `MODEL_INPUT_INVALID` commit=0 settle=0。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-03-064`。FX-055 / 056 / 057 / 059 / 060 / 061 回归。不得占用 `FX-ITEM-03-022` / `FX-ITEM-03-007`。
- **版本：** `1`。iterate 正文 / typed `T` / public / `010-H` / `010-L` / `013-F` 进入本切片为 breaking。

### CTR-ITEM-03-073 Credential P0 type leftover（019 leftover remaining）

`WO-ITEM-03-019` leftover type-only `CredentialP0ApiV1`：create/replace/inspect/delete；`authorizeUse` exact-absent。`CredentialAdminService` assignable。无 value export。无 `@prologue/sdk/model`。

- **Surface：** `packages/sdk/src/model/public/credential-p0-api.ts`。type-only。
- **稳定错误：** N/A（无 runtime）。
- **Mock / 消费方：** focused `FX-ITEM-03-065`。不得占用 `FX-ITEM-03-022`。
- **版本：** `1`。`authorizeUse` / `runtime.models` / package subpath / `019-A` 进入本切片为 breaking。

### CTR-ITEM-03-074 Model catalog P0 type leftover（019 leftover remaining）

`WO-ITEM-03-019` leftover type-only `ModelCatalogP0ApiV1`：catalog+purpose 八方法；`resolve` / `prepareUse` exact-absent。`ModelAdminService` assignable。无 value export。无 `StablePage`。

- **Surface：** `packages/sdk/src/model/public/model-catalog-p0-api.ts`。type-only。
- **稳定错误：** N/A（无 runtime）。
- **Mock / 消费方：** focused `FX-ITEM-03-066`。不得占用 `FX-ITEM-03-022` / `065`。
- **版本：** `1`。`resolve` / `runtime.models` / package subpath / `019-A` 进入本切片为 breaking。

### CTR-ITEM-03-075 ModelCall P0 type leftover（019 leftover remaining）

`WO-ITEM-03-019` leftover type-only `ModelCallP0ApiV1`：`start` 对齐 shipped `ModelCallV1.start(unknown)`；generic `T` / `OperationHandle` / `ModelCallStartInput` / `failoverPolicyRef` exact-absent。`ModelCallV1` assignable。

- **Surface：** `packages/sdk/src/model/public/model-call-p0-api.ts`。type-only。
- **稳定错误：** N/A（无 runtime）。
- **Mock / 消费方：** focused `FX-ITEM-03-067`。不得占用 `FX-ITEM-03-022`。
- **版本：** `1`。typed `T` / `OperationHandle` / package subpath / `019-A` 进入本切片为 breaking。

### CTR-ITEM-03-076 Model resolution P0 type leftover（019 leftover remaining）

`WO-ITEM-03-019` leftover type-only `ModelResolutionP0ApiV1`：只 `resolve`；`prepareUse` exact-absent。`ModelResolutionService` assignable。不改 `public/resolution.ts`。

- **Surface：** `packages/sdk/src/model/public/model-resolution-p0-api.ts`。type-only。
- **稳定错误：** N/A（无 runtime）。
- **Mock / 消费方：** focused `FX-ITEM-03-068`。不得占用 `FX-ITEM-03-022` / `065`～`067`。
- **版本：** `1`。`prepareUse` / package subpath / `019-A` 进入本切片为 breaking。

### CTR-ITEM-03-077 Model runtime P0 partial type leftover（019 leftover remaining）

`WO-ITEM-03-019` leftover type-only `ModelRuntimeP0PartialV1`：三键 `credentials` / `models` / `modelCalls` 绑定已验收 P0 producer types。`modelAvailability` / `modelUsageBudgets` exact-absent。无 value export。无 `createRuntime`。

- **Surface：** `packages/sdk/src/model/public/model-runtime-p0-partial.ts`。type-only。
- **稳定错误：** N/A（无 runtime）。
- **Mock / 消费方：** focused `FX-ITEM-03-069`。不得占用 `FX-ITEM-03-022` / `065`～`068`。
- **版本：** `1`。五键 `ModelRuntimeApi` / package subpath / `runtime.models` / `019-A` 进入本切片为 breaking。

2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 之后；不冻）：wrapping leftover-pin finalize 当 typed `T` / iterate / public / Clock / `013-F` / 014 probe / 017 reserve **过薄**。03-011 leftover remaining unique 仍不 iterate。03-019 Runtime publication / P1 leak / ITEM-01 unavailable 仍开。shipped `createModelCallV1` factory 无 availability / budget / reserve。KEEP_BLOCKED 011 / 013 / 014 / 017 / 019 再开 leftover remaining unique。禁止 `010-H` / `010-L` / `011-A` / `013-F`。不得占用 `FX-ITEM-03-022` / `FX-ITEM-03-007`。不得把 03-010 / 03-011 / 03-013 / 03-019 / 04-011 / 05-009 整页标 ready。

### CTR-ITEM-03-070 ModelCall leftover contracts.validate（011 leftover remaining）

`WO-ITEM-03-011` leftover 剩余唯一产品已交付：factory duck-type `contracts.validate`。`finalize({schemaVersion, resultRef})` 后 validate leftover-pin `{schemaVersion, kind:"output-contract", resultRef}` 恰好一次。缺 contracts → `MODEL_INPUT_INVALID`。production 不得 import ITEM-05 schema engine。禁止 `011-A`。不得占用 `FX-ITEM-03-007`。

- **Surface：** `packages/sdk/src/model/extensions/structured-output/application/structured-output-service.ts#createStructuredOutputServiceV1`。未装配，不从Model core或public导出。
- **输入 / 输出：** factory `{ contracts }`；finalize 闭集 `{ schemaVersion, resultRef }` → `{ schemaVersion:1, status:"valid" }`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-03-062`。不得占用 `FX-ITEM-03-007` / `FX-ITEM-03-022`。
- **版本：** `1`。OutputContractValidationPort 整表 / Resource 正文 / semantic / typed `T` / `011-A` / public 进入本切片为 breaking。resources.readBounded leftover 由 CTR-ITEM-03-071 领取。

### CTR-ITEM-03-071 ModelCall leftover resources.readBounded（011 leftover remaining）

`WO-ITEM-03-011` leftover 剩余唯一产品已交付：factory duck-type `resources.readBounded`。finalize 先 leftover-pin `{schemaVersion, kind:"validation-read", resultRef}` 恰好一次，再 leftover `contracts.validate`。缺 resources → `MODEL_INPUT_INVALID`。不 iterate 正文。production 不得 import `resource-service`。禁止 `011-A`。不得占用 `FX-ITEM-03-007`。

- **Surface：** `packages/sdk/src/model/extensions/structured-output/application/structured-output-service.ts#createStructuredOutputServiceV1`。未装配，不从Model core或public导出。
- **输入 / 输出：** factory 闭集加 `resources.readBounded`。finalize 闭集不变。readBounded throw → `MODEL_INPUT_INVALID` validate=0。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-03-063`。FX-062 回归。不得占用 `FX-ITEM-03-007` / `FX-ITEM-03-022`。
- **版本：** `1`。iterate 正文 / 04-007 实现体 / semantic / typed `T` / `011-A` / public 进入本切片为 breaking。

### CTR-ITEM-03-017 Usage cost Domain（013-A）

`WO-ITEM-03-013-A` 只拥有纯 Domain `prepareUsageCostV1`。不写 Store，不 settle Attempt，不读 current Model。

- **Surface：** current owner `packages/sdk/src/model/core/domain/usage.ts#prepareUsageCostV1`。无 public export。
- **输入 / 输出：** closed `{ tokenUsage, pricing? }` → frozen `UsageCostV1`。unknown 的 `amountMicros` 为 `null`。
- **稳定错误：** 形状非法 = `MODEL_INPUT_INVALID`。cost unknown 不是错误。
- **Mock / 消费方：** focused `FX-ITEM-03-008` Domain 行。后继 [`013-B`](./work-orders/WO-ITEM-03-013-B.md) identity / 013 repository。
- **版本：** `1`。Store / settle 进入本切片为 breaking。

### CTR-ITEM-03-052 Usage receipt identity + receiptDigest Domain（013-B）

`WO-ITEM-03-013-B` 只拥有纯 Domain `prepareUsageReceiptV1`。必须调用已验收 `prepareUsageCostV1`。不写 Store，不 settle Attempt，不读 Clock / current Model / Tokenizer。不读完整 `ModelResolutionReceiptV1` 正文。

- **Surface：** current owner `packages/sdk/src/model/core/domain/usage.ts#prepareUsageReceiptV1`。无 public export。
- **输入 / 输出：** closed `{schemaVersion, tokenUsage, operationRef, attemptRef, terminalFingerprint, resolution:{ref,digest,modelRef,modelFingerprint,providerId}, recordedAtMs, clockFingerprint, pricing?}` → frozen `UsageReceiptV1`（含 §4.2 `ref` 与 §4.3 `receiptDigest`）。
- **稳定错误：** 形状非法 = `MODEL_INPUT_INVALID`。cost unknown 不是错误。
- **Mock / 消费方：** focused `FX-ITEM-03-044`。013-A 回归。后继 [`013-C`](./work-orders/WO-ITEM-03-013-C.md) stored-record decimal / 013 repository。不得当 ledger / settle 已通。
- **版本：** `1`。改 identity / receipt tag / 字段序 / Store / settle / 标 013 ready 为 breaking。

`receiptDigest` FRAME 已从已列字段闭合，见 [`WO-ITEM-03-013-B`](./work-orders/WO-ITEM-03-013-B.md) §4.3：tag `prologue-model-usage-receipt-v1`；字段序取 013 §4.5；`canonicalCostBytes` 为 `UsageCostV1` 七槽；不含 `receiptDigest` 自身、HMAC、queryDigest、012 网络 digest。

### CTR-ITEM-03-078 Token usage observation digest binding correction（013-I）

`WO-ITEM-03-013-I` 收紧 013-A/B 共用的 `TokenUsageObservationV1` closed-copy：reported / estimated / unknown 的 caller `observationDigest` 必须逐字等于按已冻结 tag `prologue-model-token-usage-observation-v1` 与六个 FRAME（provenance、inputTokens、outputTokens、estimateRuleVersion、estimatorFingerprint、reasonCode；tag 不计入槽）从同一 observation 字段复算的 canonical digest。mismatch 在 cost、receipt 与 Store I/O 前 fail closed 为既有 `MODEL_INPUT_INVALID`；不得 canonical replace。

- **Surface：** current owner仍为 `packages/sdk/src/model/core/domain/usage.ts#prepareUsageCostV1` / `#prepareUsageReceiptV1`；无新 export、Port 或 schema 字段。
- **输入 / 输出：** canonical observation 保持原字段与 digest；矛盾 observation 无输出。receipt identity、receipt FRAME、pricing digest、cost half-up 与 unknown policy不变。
- **稳定错误：** digest 形状非法或内容 mismatch均为 `MODEL_INPUT_INVALID`（`retry="never"`、`recovery="fix_input"`）。013-E 必须在 persist 前原样传播，Store调用数为0。
- **Mock / 消费方：** focused ITEM-03 usage Domain/identity/store/commit regressions；后继 Budget/query只可能消费已绑定 observation。
- **版本：** validation correction，usage schema仍为`1`；合法canonical输入兼容。若允许consumer重签或静默替换，必须Contract/version review。

### CTR-ITEM-03-079 Admin conformance production consumer correction（023）

ITEM-06 的 CTR-ITEM-06-007 唯一拥有 Admin conformance kit、exact seven-claim tuple、data-only deep-freeze 与 testing surface，并把 runtime source 委托到中立 `packages/sdk/src/kernel/admin/conformance-data.ts`。ITEM-03 不拥有或复制这些值；Credential production owner为`packages/sdk/src/model/adapters/credential-admin-registration.ts`，Model Catalog production owner为`packages/sdk/src/model/adapters/model-catalog-admin-registration.ts`，testing activation单独位于`packages/sdk/src/model/testing/credential-admin-conformance.ts`并只消费production source-internal seam。

- **Runtime edge：** 从上述两个production adapter出发递归解析runtime module graph；任一直接或传递到`packages/sdk/src/model/testing/`或`packages/sdk/src/testing/`的value/runtime edge必须失败。Credential testing可以单向import production adapter，production不得反向import testing。门必须基于TypeScript AST与module resolution，覆盖static import、export-from、`import = require`、dynamic `import()`与`require()`；不得用specifier substring或只查顶层`ImportDeclaration`。
- **Surface / 版本：** consumer import-direction correction；ITEM-06 的 tuple identity、helper semantics、testing export、package export、API Report、schema、error code、fixture、descriptor/evidence bytes/digest 与 runner result全部不变。
- **Mock / 消费方：** Credential/Model production registration 是本 Contract 唯一生产消费方；ITEM-06 conformance runner、`admin-fixtures.ts` 与 canonical values 的 owner/行为只由 CTR-ITEM-06-007 冻结。

### CTR-ITEM-03-080 Model input typecheck discovery correction（024）

Accepted `ModelMessageInputPartV1`、`ModelMessageInputV1` 与 `StructuredMode` 的 `TYPE-01～06` / `SMODE-TYPE-01～06` compile-time assertions逐字保留在`packages/sdk/test/item-03/model-input-declaration.typecheck.ts`。Runtime Vitest只发现`.test.ts/.test.mts`且每个文件必须从`vitest`注册direct/aliased `it|test` case；compile-time文件由继承root strict选项的`tsconfig.typecheck.json`与Vitest typecheck pool覆盖。009-A/B中的旧`.test.ts` argv保留为accepted历史记录，当前可执行门以024为准。

- **Surface：** repository-only test classification/config；无SDK export、runtime value、schema或API Report变化。
- **输入 / 输出：** repository TypeScript files与diagnostics → runtime discovery、typecheck pool与governance verdict；零产品状态。
- **稳定错误：** 空runtime test报告相对路径；类型漂移、unused `@ts-expect-error`或typecheck零输入令strict tsc失败。
- **Mock / 消费方：** scanner语法正负/alias/table samples + 真实全树scan/direct tsc；常规Vitest、CI与维护者消费。
- **版本：** governance contract `1`；Model input/StructuredMode declaration schema仍为`1`。

### CTR-ITEM-03-081 Model Catalog module-local core 与 Admin adapter boundary（025）

- **Surface：** source-internal `model/core/index.ts`，只用显式 named export交付本切片的 Model/Provider domain、Model Catalog application与Model-owned Port/DTO；不是package public export。旧`model/domain/model.ts`、`model/domain/provider.ts`、`model/application/model-admin.ts`、`model/ports/model-admin.ts`物理删除且不保留shim。
- **输入 / 输出：** `ModelAdminService`八方法、Model/Provider canonical value、Model/Purpose snapshot、mutation/delete/binding receipt、cursor和所有canonical bytes/digest逐字段保持CTR-ITEM-03-001/003原值。core Port只收发Model-owned command、snapshot/page/receipt/error，不import或alias Admin/Host/Storage DTO。`model/adapters/model-catalog-admin-registration.ts`唯一组合accepted Admin mutation/query/delete，并在边界完成结构复制与错误映射；不得建立第二Store、ledger、registration或write owner。
- **依赖：** core只依赖Kernel core/stable Kernel seam与同一Model core；不得反向依赖`model/adapters|public|testing|extensions`、Admin、Host、Storage、Composition或foreign Application。模块外生产消费者只能经`model/core/index.ts`或owner冻结的独立public/Port seam消费，不deep-import core子目录。
- **错误：** raw Admin/Runtime error的closed decoder与映射从Model domain移至Model catalog adapter；core application只接受`ModelAdminError`，unknown仍投影`RECONCILIATION_REQUIRED`。既有`MODEL_INPUT_INVALID`、`MODEL_ALREADY_EXISTS`、`MODEL_NOT_FOUND`、`MODEL_REVISION_CONFLICT`、`MODEL_ADMIN_UNAVAILABLE`、`IDEMPOTENCY_CONFLICT`、`CURSOR_INVALID`与reconciliation触点、retry/recovery不变。
- **兼容 / 能力：** 本切片只改变source-internal topology；`@prologue/sdk/model`、API Report、Runtime `facadeBound:false`、public type-only surface与clean-installed-package结果不变。Model Catalog成熟度仍为`internal_implemented`，不声称`composed/public/consumer_proven`。
- **版本：** topology revision`1`，Model/Provider/catalog schema仍为`1`。新增旧路径shim、core反向边、第二raw error decoder/write owner，或改变任一public/Port产品Contract、canonical bytes、状态机、安全/恢复语义均须Contract review。

### CTR-ITEM-03-082 Provider protocol core 与 attachment registry adapter boundary（026）

- **Surface：** source-internal `model/core/index.ts`显式named export canonical Provider protocol、ProviderAdapter、ProviderAdapterRegistry与lease types；registry factory只由`model/adapters/provider-adapter-registry.ts`实现，不进入package public surface。旧flat canonical domain、ProviderAdapter Port与registry Application物理删除且无shim。
- **输入 / 输出：** canonical request/wire/event/result/failure、ProviderAdapter六成员、五个stream phase、registry三方法与receipt/lease/ref/digest逐字段保持CTR-ITEM-03-001。Built-in adapter deterministic body/header/frame/SSE/usage/terminal bytes与fixture不变。
- **依赖 / owner：** core只依赖Model core与Kernel exact stable seams；Admin attachment registry只在adapter。Registry interface、factory与ITEM-06 attachment owner各唯一；factory保持captured receiver/method及original adapter object identity，不重读、bind、decorate、cache或创建第二state。
- **错误 / 恢复：** Provider五个稳定错误、detach guard、ABA、已签lease不追溯撤销、restart exact reattach与dispatch unknown不自动重放均不变。Malformed/accessor/Proxy与identity/wire drift仍fail closed且不泄漏raw body/header/secret。
- **兼容 / 能力：** 只改变source topology；Resolution、ModelCall、live network、package/API/Runtime capability truth不升级。Topology revision`2`，Provider protocol/binding/registry schema与built-in adapter版本不变。

### CTR-ITEM-03-083 Model Resolution core 与 freeze/Credential adapter boundary（027）

- **Surface：** source-internal `model/core/index.ts`显式named export Resolution domain/application、`ModelResolutionFreezePort`、`ModelResolutionCredentialPort`及Model-owned DTO；两个factory只由`model/adapters/model-resolution-freeze.ts`与`model-resolution-credential.ts`实现，不进入package public surface。旧flat Resolution domain/application/receipt source物理删除且无shim。
- **输入 / 输出：** `resolve/prepareUse`、exact/purpose selection、receipt schema/digest与provider lease保持CTR-ITEM-03-003/ACT-008原值；38-row中仅`RES-NEG-binding-digest-drift`显式纠正历史test-only codec误分类为`RECONCILIATION_REQUIRED`且frozen resource 0，其余37行逐字段不变。Freeze Port只收发Model-owned input、`ModelCatalogSnapshot`、bundle ref/receipt digest/use digest；Credential Port只投影requested exact ref、readiness与ready providerId。Core不得import或aliasAdminFreeze/AdminSnapshot/CredentialAdmin/CredentialSnapshot。
- **Adapter / owner：** freeze adapter内部固定组合accepted ITEM-06 freeze service与`owner/store/clock`；Model Catalog registration和freeze adapter必须共同消费`model-catalog-admin-registration.ts`唯一`createModelCatalogStoredRecordCodec()`。底层stored-record codec construction、codec literal、Store/ledger/write owner不得复制或进入core/composition。Credential adapter只调用注入的single `inspect`，不缓存、不创建第二Credential状态。
- **Trust boundary：** 两个adapter在投影前完整closed decode raw DTO/error及所有request/response cross-link；plain/frozen exact own data keys、dense arrays、owner/session/operation/context/ref/fingerprint/policy/attachment/observed row、Credential requested ref/state/provider/time均须验证。Accessor不得触发；Proxy、extra/symbol/inherited/mutable/foreign/malformed/unknown一律`RECONCILIATION_REQUIRED`且不泄漏raw context。
- **错误 / 恢复：** ACT-008十二个Resolution稳定错误集合、retry/recovery、response-loss/restart、purpose/model/credential/attachment races保持不变。Durable definition/fingerprint不自洽属于storage integrity并映射`RECONCILIATION_REQUIRED (never,reconcile)`；只有分别通过canonical validation的Credential provider或runtime attachment事实不一致才是`ATTACHMENT_MISMATCH`。Admin/Runtime/Credential合法错误只在各自adapter按冻结映射表转换；core不再按raw Admin/Credential code猜边界。结果不确定仍不自动重放。
- **Mock / 消费方：** real ITEM-06 freeze service、Credential Admin inspect、Provider registry adapter与38-row`FX-ITEM-03-024`；public P0 type facade、ModelCall helper和ITEM-05 direct tests。Mock共享同Port/validator但不声称真实Host/secret安全。本刀没有production value composition consumer，成熟度仍为`internal_implemented`。
- **版本：** topology revision`3`；Model catalog、Resolution receipt、Provider与Credential schema均不变。新增旧路径shim、第二codec/raw decoder/store/ledger，或改变public/Port产品Contract、canonical digest、状态机、安全/恢复语义均须Contract review。

Model-owned Port exact surface如下；所有对象/array/ref为exact own data keys与plain deep-frozen值，`operationRef`缺省时不得以present-undefined替代：

```ts
type Digest = `sha256:${string}`;
type ModelResolutionFreezeInput =
  | Readonly<{ sessionRef: ExactRef<"session">; operationRef?: never;
      resources: readonly Readonly<{ ref: ExactRef<"model">; expectedFingerprint: Digest }>[];
      capabilityContextDigest: Digest; idempotencyKey: string }>
  | Readonly<{ sessionRef: ExactRef<"session">; operationRef: ExactRef<"operation">;
      resources: readonly Readonly<{ ref: ExactRef<"model">; expectedFingerprint: Digest }>[];
      capabilityContextDigest: Digest; idempotencyKey: string }>;

type ModelResolutionReadBundleInput =
  | Readonly<{ bundleRef: ExactRef<"frozen-resource-bundle">; expectedReceiptDigest: Digest;
      sessionRef: ExactRef<"session">; operationRef?: never; capabilityContextDigest: Digest }>
  | Readonly<{ bundleRef: ExactRef<"frozen-resource-bundle">; expectedReceiptDigest: Digest;
      sessionRef: ExactRef<"session">; operationRef: ExactRef<"operation">;
      capabilityContextDigest: Digest }>;

type ModelResolutionResolveForUseInput =
  | Readonly<{ bundleRef: ExactRef<"frozen-resource-bundle">; expectedReceiptDigest: Digest;
      sessionRef: ExactRef<"session">; operationRef?: never; resourceRef: ExactRef<"model">;
      capabilityContextDigest: Digest }>
  | Readonly<{ bundleRef: ExactRef<"frozen-resource-bundle">; expectedReceiptDigest: Digest;
      sessionRef: ExactRef<"session">; operationRef: ExactRef<"operation">;
      resourceRef: ExactRef<"model">; capabilityContextDigest: Digest }>;

type ModelResolutionFrozenReceipt = Readonly<{
  bundleRef: ExactRef<"frozen-resource-bundle">;
  resources: readonly Readonly<{ snapshot: ModelCatalogSnapshot }>[];
  receiptDigest: Digest;
}>;
type ModelResolutionFrozenUse = Readonly<{ snapshot: ModelCatalogSnapshot; useDigest: Digest }>;

interface ModelResolutionFreezePort {
  freeze(input: ModelResolutionFreezeInput): Promise<ModelResolutionFrozenReceipt>;
  readBundle(input: ModelResolutionReadBundleInput): Promise<void>;
  resolveForUse(input: ModelResolutionResolveForUseInput): Promise<ModelResolutionFrozenUse>;
}

type ModelResolutionCredentialSnapshot =
  | Readonly<{ ref: ExactRef<"credential">; state: "ready"; providerId: string }>
  | Readonly<{ ref: ExactRef<"credential">; state: "reauth_required" | "unavailable" | "deleted" }>;
interface ModelResolutionCredentialPort {
  inspect(ref: ExactRef<"credential">): Promise<ModelResolutionCredentialSnapshot>;
}
```

Credential raw error exact映射为：`CREDENTIAL_NOT_FOUND→CREDENTIAL_NOT_FOUND`、`REAUTH_REQUIRED→REAUTH_REQUIRED`、`CREDENTIAL_UNAVAILABLE→CREDENTIAL_UNAVAILABLE`、`CREDENTIAL_INVALID→MODEL_INPUT_INVALID`、`IDEMPOTENCY_CONFLICT→IDEMPOTENCY_CONFLICT`；`CREDENTIAL_REVISION_CONFLICT|RECONCILIATION_REQUIRED`及malformed/foreign/unknown统一`RECONCILIATION_REQUIRED`。

### CTR-ITEM-03-084 ModelCall application core 与 typed dependency boundary（028）

- **Surface：** source-internal `model/core/index.ts`显式named export `createModelCallV1`、ModelCall result/error types、六个Model-owned dependency interfaces，以及Tauri-facing `ModelNetworkHostPort`五个types。旧`model/application/call-model.ts`与`model/ports/model-network-host-port.ts`物理删除且无shim；package public surface与API Report不增加value export。
- **输入 / 输出：** `createModelCallV1(unknown)`和`start(unknown)`继续runtime validate；factory root/start/open保持既有closed data-key规则。Operation command payload、ModelNetwork三态、frame consume、ResultResource/StructuredOutput/Usage调用顺序、terminal settlement与返回对象逐字段保持CTR-ITEM-03-004和ACT-010已验收行为。ResultResource冻结当前call-side `{schemaVersion,resourceId}`输入/`{ref}`回执；Usage冻结当前call-side `{schemaVersion,kind,attemptRef}`输入/`{ref,receiptDigest}`回执，并以static assembly discriminator要求显式adapter。两条compile-time negative必须拒绝真实ResultResource/Usage owner service直接赋给ModelCall Port；这些DTO不补写或重解释foreign Contract。
- **依赖 / owner：** core只依赖Model core与Kernel stable ref seam；Operation角色以Model-owned consumer Port DTO表达本用例实际发出的五类command及所读回执字段，不复制Operation entity/repository/service实现，也不deep-import Session Application。ResultResource、Usage、Structured Output与network执行仍由各自owner实现，ModelCall只经Port调用；production composition必须由adapter证明这些DTO与owner Contract兼容。Host/Tauri从`model/core/index.ts`消费canonical network Port；不得再声明第二个同名Tauri-facing Host Port。当前`model/ports/network-host.ts`中的legacy preparation factory不是本Contract的production transport owner，后继network consolidation必须删除或重命名其重复抽象，不得让ModelCall依赖它。
- **能力诚实性：** 本刀没有production value composition consumer，成熟度仅`internal_implemented`。后继唯一集成WO必须先冻结四个blocker：`CanonicalModelResult → ResultResourceCreateInput` adapter、Provider usage observation → Usage commit input、Host network attachment/exposure、production ResultResource Store；还需把Resolution/provider prepare链接到start。`src/testing`内存实现不得作为production evidence。上述未关闭前，Runtime `facadeBound:false`保持不变，package/API capability projection与clean-installed consumer结果零漂移。
- **错误 / 恢复：** `known_not_dispatched`、`dispatched`、`unknown`三态，unknown→`markAttemptUnknown`、known-not-dispatched→failed settle、dispatched→resource/structured/usage/completed settle顺序与call count不变；不新增自动retry/failover。结果不确定仍进入既有reconciliation路径。Factory root/start/open继续按既有closed reader fail closed为`MODEL_INPUT_INVALID`；dependency method discovery仍保持历史Reflect行为，foreign回执只验证本用例实际消费字段。本刀不虚构全面dependency/raw DTO accessor-safe closure；该边界由后继integration adapter Contract关闭。
- **版本：** topology revision`4`；ModelCall/Operation/Attempt/ResultResource/Usage/network schema和public/API/runtime capability均不变。改变六个角色的业务payload、引入production composition、移动option/prepared/network factory，或解决上述foreign blocker，必须进入后继Contract/WO，不得静默混入028。

### CTR-ITEM-03-085 ModelCall production composition dependency gate（029）

本节保留029 dependency-gate的历史审计；current Contract只读`CTR-ITEM-03-092`与WO revision 28。ResultResource、artifact、Usage terminal、module consolidation、R-F、02-015-B accepted SQLite baseline、10-011 implementation与04-033 terminal replay均已accepted；Tool schema owner的ITEM-14 manifest/frozen-use source与Contract schema owner的`WO-ITEM-05-023` resolver也已accepted，direct predecessor checkpoint=`cf1c73f1`。revision 19 candidate implementation fresh review=`REJECT 0/6/1`，revision 20/21/22 fresh Contract review依次为`REJECT 0/2/0`、`REJECT 0/1/1`与`REJECT 0/1/0`。revision 23 Contract review=`ACCEPT 0/0/0`，但candidate implementation review=`REJECT 0/2/0`；revision 24/25/26 fresh Contract review依次为`REJECT 0/3/1`、`REJECT 0/1/1`与`REJECT 0/1/1`；revision 27 Contract review=`ACCEPT 0/0/0`后仍由全局topology发现Function↔Model SCC。current revision 28首次implementation review=`REJECT 0/1/0`（revoked Proxy raw TypeError），correction review=`ACCEPT 0/0/0`，现`ready/done/accepted`；Model production Function specifier=`0`且05-023 diff=`0`。Model source只接opaque Runtime binding与Model-owned窄schema resolver；01-026 trusted root封闭创建authority `prepare/inspectBinding/recoverPrepared/complete` orchestration、10-011 owner Port及actual Function resolver object injection，029固定提供durable Host authority-binding/dispatch/receipt projection owner及schema anti-corruption adapter；Session仍是current Attempt与terminal evidence唯一owner，public caller没有Port/identity/binding/inspection/schema注入面，`PrologueHost`不持feature Port。public/composition仍unavailable，01-026唯一拥有激活。

- **目标调用链：** future production composition只经Model-owned六个consumer Ports调用ITEM-04 Operation/ResultResource、Host network、Provider transition、Structured Output与Usage owner。唯一dispatch前顺序为Operation `prepare`→`prepareAttempt`→Resolution/`prepareUse` + Provider/request/options/input prepare→Credential authorize + Policy/Sandbox/Effect + Host network prepare→`markDispatched(applied)`→`execute`。不依赖Attempt的pure resolution可以更早计算，但network prepare必须后于prepareAttempt并消费attempt ref；markDispatched必须封住全部request/input/authorization/policy/sandbox/effect/network preparation事实，只有`applied`可execute。Operation receipt按disposition投影new/historical/current refs，不统一当作latest pair。`known_not_dispatched`只失败settle，Host open=`unknown`只`markAttemptUnknown`并reconciliation，不自动重放。
- **ResultResource 退出条件（owner ITEM-04，已满足）：** `WO-ITEM-04-025`已accepted production `ResultResourceSessionBindingPort`、`ResultResourceAttemptBindingPort`及唯一Application composition source，把`WO-ITEM-04-024`的production Store与canonical Session/Attempt revision/fence组合并证明restart/current-revision。ITEM-03不实现或复制这两个foreign binding owner。
- **artifact 退出条件（owner ITEM-03 Provider/ModelCall）：** accepted typed mapping必须把canonical Provider event/terminal result变为完整`ResultResourceCreateInput`，冻结bounded body/chunks、kind/media type、declared/max bytes、content digest、lineage、session/attempt ref、idempotency/cancel/response-loss。现有`CanonicalModelResult`无body且ModelCall丢弃`consume(...).events`，所以不得从`resourceId`、raw frame或terminal fingerprint猜正文；raw frame和组装后大正文不复制进error/log/终结event，accepted bounded canonical delta不变。
- **Usage 退出条件（owner ITEM-03 Usage，terminal owner ITEM-04）：** accepted correction必须解决已删除的durable `model-resolution-receipt` identity与bundle-backed Resolution的冲突，并由trusted source提供token observation、operation/attempt ref、terminal fingerprint、resolution/model/provider、Host Clock、冻结pricing及idempotency。唯一Usage owner以CAS/response-loss语义commit `{ref,receiptDigest}`，Operation terminal在同一顺序验证并绑定它；不得用attempt-only DTO、Map/cache或第二ledger补源。
- **Host/preparation current correction：** 029不把canonical `ModelNetworkHostPort`挂进`PrologueHost`，也不向public暴露Host/Tauri bridge；factory只接private brand/WeakSet active opaque binding，并由payload捕获authority `prepare/inspectBinding/recoverPrepared/complete`与Host `prepare/execute/inspect/cancel`原receiver。WeakSet只证明binding由Model factory创建；Runtime/Host/Port关联由01-026 trusted construction root保证。authority/network prepare消费current Attempt；markDispatched绑定prepared request、credential、authority与network preparation digests；21键execute只能由source组装，caller不得提供。legacy `ModelNetworkHostPort.inspect(preparationRef)`只检查network preparation，绝不能代替authority `inspectBinding(stable authorityBindingRef)`。plain copy/clone/cast不是active member且call=0；factory后替换原始输入不会改变已捕获receiver；attachment失效后由Model映射`RECONCILIATION_REQUIRED`。
- **Operation revision propagation 029 内部开工门与DoD（owner ITEM-03 ModelCall core/consumer Port）：** 现有core在`prepareAttempt`后只读attempt ref，仍用初始prepare的operation ref调`markDispatched`，并在dispatch后继续用旧operation/attempt refs调unknown/settle，与real service不兼容。Ready revision必须把Model-owned receipt改为按disposition的closed union：`applied`返当次新commit `committedOperationRef`，且会改Attempt的command必须返当次新`changedAttemptRef`；`replayed`只返原command fact的historical `committedOperationRef/changedAttemptRef?`，这是response-loss/idempotency lineage，不是latest/current承诺也不得传给新different command当latest pair；`no_change`返owner receipt的current `committedOperationRef`且`changedAttemptRef` exact absent。Terminal `settleAttempt/markAttemptUnknown` no-change另必须显式返Model-owned `verifiedAttemptRef`；adapter只能在closed decode terminal command input后，用owner `operation` projection验证同id/revision Attempt存在且状态与terminal/no-change一致，然后投影该input ref。缺少/畸形/不一致时进reconciliation；不得latest lookup、adapter closure、Map/cache、foreign repository read、第二owner或伪造`changedAttemptRef`。Applied链用prepareAttempt新commit refs进markDispatched，再用markDispatched applied新commit refs进terminal；terminal applied/replayed/no-change分别投影new/historical/current+verified refs，保留response-loss语义。Core/Port纠偏实现与真实revision-conflict/replay/no-change/terminal验证属于029 DoD，不新增foreign predecessor。
- **terminal matrix：** Provider terminal=`finished`时才按artifact create→Structured Output（当前模式适用）→Usage commit（owner Contract适用）→Operation completed settle，只在全链确定提交后产typed success。Provider terminal=`failed`或output validation failed进canonical failed settle；terminal=`cancelled`进canonical cancelled settle。非成功路径只按ResultResource/Usage/Operation owner Contract保留已确定evidence/ref，不产typed success。Provider terminal、artifact/Usage commit或Operation terminal结果不可判定时进reconciliation且不重放；usage/evidence仍归各owner，本blocked revision不冻fixture。
- **composition/package 边界：** Operation窄adapter可以组合accepted repository/service与同一Host的AtomicStore/LeaseStore/Clock，但不得deep import ITEM-04 core子层或持久第二份Operation状态。Structured Output只能组装ready revision当时已accepted的模式；`WO-ITEM-03-011`完整owner未accepted的模式必须显式unavailable，不得用当前leftover service过门。public/API/Runtime默认不激活；clean-installed consumer只验证unavailable投影不漂移，不deep import内部composition。真实public消费必须另有accepted activation Contract。
- **错误、安全与证据：** foreign raw DTO在各adapter trust boundary只closed decode一次；secret、request/response body、绝对路径不进error/event/log。无真实Provider key时，只许用脱敏合成credential加planted/fake transport验证真实Host command与durable Store链，该smoke不等于外部Provider/TLS证据；真实Provider smoke必须显式opt-in且key只从Host安全配置读取。
- **版本 / breaking：** dependency-gate revision`4`已退休；current design revision`28`完整保留revision 18的caller/schema/Host/wire/terminal、revision 19 core index topology与revision 20七项correction。revision 21删除authorized authorityDigest中的current Effect；guard/preparation/fingerprint/authorityDigest/binding digest均只绑定original Effect，original prepared Attempt进入network request/fingerprint/durable row/M2 preparation，mark owner返回的same-id direct successor进入Host 21键execute/dispatch receipt/后继terminal。revision 22要求original revision`<=2_147_483_646`，Host以checked `original+1`核对execute并只在validated active/terminal phase投影相同receipt；revision 23再要求本source/Host bind的original Attempt ID UTF-8 `<=249` bytes；revision 24新增独立settlement-intent helper、accepted CTR-128 terminal replay与真实case runner；revision 25闭合authority-bound cancel intent、七方法/replay顺序与错误例外及completed singleton recovery；revision 26补齐Usage digest duplicate与exact-ref uniqueness oracle；revision 27明确双ref同digest正例只属于failed/cancelled；revision 28仅把Structured Output foreign consumer改为05-023 unknown-object injection并消除Function↔Model SCC。Model与Session owner current exact核对；不扩24列row、不回写stable row、不产生第二Attempt owner。该internal Port/security relation不改变public/API、Host command/capability/ACL/bridge或21键key set。revision 28 correction implementation review=`ACCEPT 0/0/0`，当前`ready/done/accepted`。

### CTR-ITEM-03-086 Canonical Provider artifact → ResultResource create（030）

#### 086.1 唯一 executable surface 与类型

canonical-model owner新增且只新增以下validator；它复用同文件closed readers、`validateProviderFailure`与`createProviderProtocolError("PROVIDER_INVALID")`，finished exact keys=`terminal,finishReason,resultFingerprint[,usage]`，failed=`terminal,failure,resultFingerprint`，cancelled=`terminal,reason,resultFingerprint`。usage exact三键及token上限与event一致。返回fresh recursively frozen copy，extra/inherited/accessor/Proxy/undefined-as-field均拒绝；`model/core/index.ts` named export，禁止artifact文件声明第二个result grammar。

```ts
validateCanonicalModelResult(input: unknown): Readonly<CanonicalModelResult>

type ProviderArtifactDigestV1 = `sha256:${string}`;
interface ProviderArtifactIdentityV1 {
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly identityFingerprint: ProviderArtifactDigestV1;
}
interface ProviderArtifactTextLaneV1 {
  readonly text: string; readonly utf8Bytes: number;
  readonly contentDigest: ProviderArtifactDigestV1;
}
interface ProviderArtifactReasoningLaneV1 {
  readonly summaries: readonly string[]; readonly utf8Bytes: number;
  readonly reasoningDigest: ProviderArtifactDigestV1;
}
interface ProviderArtifactToolCallV1 {
  readonly callId: string; readonly name: string; readonly argumentsText: string;
  readonly argumentsUtf8Bytes: number;
}
interface ProviderArtifactToolLaneV1 {
  readonly calls: readonly ProviderArtifactToolCallV1[];
  readonly argumentsUtf8Bytes: number; readonly toolDigest: ProviderArtifactDigestV1;
}
interface ProviderArtifactUsageObservationV1 {
  readonly inputTokens: number | null; readonly outputTokens: number | null;
  readonly provenance: "reported" | "estimated" | "unknown";
}
type ProviderArtifactUsageLaneV1 =
  | Readonly<{ readonly present: false; readonly observation?: never; readonly usageDigest: ProviderArtifactDigestV1 }>
  | Readonly<{ readonly present: true; readonly observation: ProviderArtifactUsageObservationV1; readonly usageDigest: ProviderArtifactDigestV1 }>;
type ProviderArtifactTerminalEventV1 =
  | Readonly<{ readonly terminal: "finished"; readonly finishReason: "stop" | "length" | "tool_calls" }>
  | Readonly<{ readonly terminal: "failed"; readonly failure: Readonly<ProviderFailure> }>
  | Readonly<{ readonly terminal: "cancelled"; readonly reason: ProviderCancellationReason }>;
interface ProviderArtifactStateV1 {
  readonly schemaVersion: 1; readonly identity: ProviderArtifactIdentityV1;
  readonly phase: "awaiting_start" | "streaming" | "finished" | "failed" | "cancelled";
  readonly started: boolean; readonly batchCount: number; readonly eventCount: number;
  readonly deltaCount: number; readonly text: ProviderArtifactTextLaneV1;
  readonly reasoning: ProviderArtifactReasoningLaneV1; readonly tools: ProviderArtifactToolLaneV1;
  readonly usage: ProviderArtifactUsageLaneV1; readonly terminal?: ProviderArtifactTerminalEventV1;
  readonly stateFingerprint: ProviderArtifactDigestV1;
}
type ProviderArtifactTerminalV1 =
  | Readonly<ProviderArtifactCommonV1 & { readonly terminal: "finished"; readonly finishReason: "stop" | "length" | "tool_calls" }>
  | Readonly<ProviderArtifactCommonV1 & { readonly terminal: "failed"; readonly failure: Readonly<ProviderFailure> }>
  | Readonly<ProviderArtifactCommonV1 & { readonly terminal: "cancelled"; readonly reason: ProviderCancellationReason }>;
interface ProviderArtifactCommonV1 {
  readonly schemaVersion: 1; readonly identity: ProviderArtifactIdentityV1;
  readonly text: ProviderArtifactTextLaneV1; readonly reasoning: ProviderArtifactReasoningLaneV1;
  readonly tools: ProviderArtifactToolLaneV1; readonly usage: ProviderArtifactUsageLaneV1;
  readonly resultFingerprint: ProviderDigest; readonly terminalDigest: ProviderArtifactDigestV1;
  readonly artifactFingerprint: ProviderArtifactDigestV1;
  readonly resourceId: string; readonly idempotencyKey: string;
}
type ProviderArtifactFinishedV1 = Extract<ProviderArtifactTerminalV1, { readonly terminal: "finished" }>;
validateProviderArtifactFinishedV1(input: unknown): ProviderArtifactFinishedV1;
interface ProviderArtifactDecoderV1 {
  create(input: unknown): ProviderArtifactStateV1;
  consume(batch: unknown, state: unknown): ProviderArtifactStateV1;
  finalize(result: unknown, state: unknown): ProviderArtifactTerminalV1;
}
createProviderArtifactDecoderV1(): ProviderArtifactDecoderV1;

interface ProviderArtifactResultResourceWriteInputV1 {
  readonly schemaVersion: 1; readonly artifact: ProviderArtifactFinishedV1;
  readonly signal?: AbortSignal;
}
interface ProviderArtifactResultResourceReceiptV1 {
  readonly schemaVersion: 1; readonly resourceRef: ExactRef<"result-resource">;
  readonly artifactFingerprint: ProviderArtifactDigestV1;
  readonly contentDigest: ProviderArtifactDigestV1; readonly byteLength: number;
}
mapProviderArtifactToResultResourceCreateInputV1(input: unknown): ResultResourceCreateInput;
interface ProviderArtifactResultResourceWriterV1 {
  create(input: unknown): Promise<ProviderArtifactResultResourceReceiptV1>;
}
createProviderArtifactResultResourceWriterV1(input: unknown): ProviderArtifactResultResourceWriterV1;
```

decoder factory要求`arguments.length===0`。`decoder.create`只接受exact `{schemaVersion:1,sessionRef,operationRef,attemptRef}`；三个ref由Kernel exact decoder fresh-copy。state、terminal artifact和所有嵌套数组/对象递归frozen；consume/finalize把`state: unknown` closed-decode，重算bytes/digests/count relation和`stateFingerprint`后才使用。artifact decoder只接受`ProviderTransition.events`与`ProviderAdapter.finalize`结果，不接收wire frame、HTTP body/header/raw object。`validateCanonicalModelResult`自身仍抛safe `PROVIDER_INVALID`；decoder.finalize必须捕获validator rejection并唯一投影为`PROVIDER_ARTIFACT_INVALID`，不得把ProviderProtocolError或raw cause穿透artifact boundary。

`provider-artifact.ts`唯一拥有并实现`validateProviderArtifactFinishedV1(input: unknown): ProviderArtifactFinishedV1`；它与decoder factory、artifact types都必须由`model/core/index.ts` named export，canonical result validator也只从该index转出。finished validator对整个artifact graph做一次closed decode：fresh-copy三个ExactRef；从text重新生成不可达caller的private UTF-8 bytes并重算`utf8Bytes/contentDigest`；按first-seen/event order重算每Tool及总arguments bytes、tool/reasoning/usage/terminal/identity/artifact fingerprints；重算并核对`resourceId/idempotencyKey`；同时执行全部schema、relation与累计上限。任一字段、optional presence、ref、byte count、digest、ID/key不一致都抛`PROVIDER_ARTIFACT_INVALID`，返回值为fresh recursively frozen graph。adapter不得声明第二artifact reader、digest helper或relationship grammar。

mapper/writer及其write input/receipt/interface只由`model/adapters/provider-result-resource.ts` source-internal named export，不得从Model core、package public或Runtime facade导出。该adapter只从`../core/index.js`与`../../session/core/index.js`消费accepted seams；core不反向import Session。standalone mapper在closed-copy两键/三键write root与capture optional signal后，必须先调用finished validator恰好一次，再交private `mapValidated`；writer同样先调用validator恰好一次，再交同一private projection并调用Resource，不能调用public mapper造成二次validation。forged body/lane/ref/terminal/fingerprint/resourceId/key任一row均`PROVIDER_ARTIFACT_INVALID`且`resources.create=0`。

writer factory只接受exact `{resources}`，其中`resources`为`Pick<ResultResourceApi,"create">`且`create`必须是可捕获data method；它不import Session Application实现。writer input与mapper input都是exact `ProviderArtifactResultResourceWriteInputV1`，只接受finished artifact；factory/map/writer raw input、foreign result snapshot只在各自边界读取一次。writer在一次validator与private projection后调用captured `resources.create(mapped)`恰好一次，无retry/inspect。它closed-copy完整published snapshot的exact keys `ref,sessionRef,state,kind,mediaType,byteLength,contentDigest,lineage,producedByAttemptRef,retention,retentionRevision,createdAtMs,updatedAtMs`，并要求ref=`{kind:"result-resource",id:mapped.resourceId,revision:1}`、其余projection逐项等于mapped input，revision/timestamps为safe integer；成功才投影上述五键receipt。

#### 086.2 state machine、Tool规则与全调用上限

每个batch先唯一调用`validateCanonicalModelEvents`，其单批0..256不变。全调用固定：`batchCount<=4,096`、`eventCount<=8,192`、`deltaCount<=4,096`；delta只计text/reasoning/tool event。空batch合法并计batch；present空`text|summary|argumentsText`合法、计event/delta且增加0 byte；name-only repeated Tool delta也计delta。terminal后只接受空batch，仍受batch总限；任一非空batch拒绝。

transcript上限为text UTF-8总计`1,048,576`、reasoning总计`262,144`、distinct callId总计`128`、单call arguments总计`262,144`、全calls arguments总计`1,048,576`。越过任一数量/bytes上限=`PROVIDER_ARTIFACT_TOO_LARGE`；shape/order/equality错误=`PROVIDER_ARTIFACT_INVALID`。usage最多一次。

terminal table：

| 当前phase | batch event | 结果 |
|---|---|---|
| `awaiting_start` | empty | 保持；只加batch |
| `awaiting_start` | `started`为首项，后接非terminal/terminal | `streaming`或对应terminal |
| `awaiting_start` | 单个末尾`failed|cancelled` | 合法pre-start terminal |
| `awaiting_start` | 其他 | invalid |
| `streaming` | text/reasoning/tool/usage，末尾可任一terminal | 原序消费；terminal后转对应phase |
| `finished|failed|cancelled` | empty | 保持terminal；只加batch |
| `finished|failed|cancelled` | non-empty | invalid |

`started`恰好一次且必须是首个非terminal event；finished必须started，failed/cancelled允许pre-start或post-start。finalize要求state已有且只有一个terminal；result先由唯一result validator closed-copy，再要求terminal branch一致：finished `finishReason` exact相等，failed的`code,retryEligible,dispatchKnown,status?,retryAfterMs?,causeRef?`按optional presence和值全相等，cancelled `reason`相等。finished还要求stream usage与result usage同时absent或同时present且三字段全相等；failed/cancelled result无usage字段，但可保留terminal前已accepted observation。本Contract不把它升级为Usage source/commit input。

Tool calls按callId第一次出现的event排序；distinct callId最多128。第一次出现必须带name，argumentsText absent视为空串、present（包括空串）直接append；重复name可absent，present必须与第一次逐字相等；重复arguments fragment按全局event原序直接拼接。canonical event没有completed marker，故finished的可执行完整条件只有“每个first-seen call已有稳定name”（首次规则已经保证）；arguments可空且不parse JSON，也不从`finishReason`反推call数。这逐项兼容当前OpenAI与Anthropic production adapter真实transition；failed/cancelled沿用同一个有界typed Tool lane，不伪造完成标记。

#### 086.3 canonical digest、ID/key 与 literal

全部字符串为strict UTF-8；`U32BE(n)`为4-byte unsigned big-endian；`FRAME(x)=U32BE(x.byteLength)||x`；`B(false)=00`,`B(true)=01`；`OPT(x)=00` absent或`01||FRAME(x)` present。`D(tag,parts)=SHA-256(UTF8(tag)||parts)`，输出lowercase `sha256:`+64hex。ExactRef bytes必须调用`encodeCanonicalExactRefV1(ref,kind).bytes`，不得手写JSON。以下顺序是唯一preimage：

```text
identityFingerprint = D("prologue.provider-artifact.identity.v1\0",
  FRAME(sessionRefBytes), FRAME(operationRefBytes), FRAME(attemptRefBytes))
contentDigest = SHA-256(UTF8(exact visible text))
reasoningDigest = D("prologue.provider-artifact.reasoning.v1\0",
  U32BE(summaryCount), each summary in event order: FRAME(UTF8(summary)))
toolDigest = D("prologue.provider-artifact.tools.v1\0",
  U32BE(callCount), each call in first-seen order:
  FRAME(UTF8(callId)), FRAME(UTF8(name)), FRAME(UTF8(argumentsText)))
usageDigest absent = D("prologue.provider-artifact.usage.v1\0", 00)
usageDigest present = D("prologue.provider-artifact.usage.v1\0", 01,
  FRAME(UTF8(inputTokens===null ? "null" : base10)),
  FRAME(UTF8(outputTokens===null ? "null" : base10)), FRAME(UTF8(provenance)))
failureDigest = D("prologue.provider-artifact.failure.v1\0",
  FRAME(UTF8(code)), B(retryEligible), B(dispatchKnown),
  OPT(UTF8(status base10)), OPT(UTF8(retryAfterMs base10)), OPT(UTF8(causeRef)))
terminalDigest = D("prologue.provider-artifact.terminal.v1\0",
  FRAME(UTF8(terminal)), FRAME(UTF8(finished?finishReason:failed?failureDigest:reason)))
artifactFingerprint = D("prologue.provider-artifact.v1\0",
  FRAME(UTF8(identityFingerprint)), FRAME(UTF8(resultFingerprint)),
  FRAME(UTF8(contentDigest)), FRAME(UTF8(toolDigest)), FRAME(UTF8(reasoningDigest)),
  FRAME(UTF8(usageDigest)), FRAME(UTF8(terminalDigest)))
resourceId = "model-output:" + identityFingerprint.slice(7)
idempotencyKey = "provider-artifact:" + artifactFingerprint.slice(7)
stateFingerprint = D("prologue.provider-artifact.state.v1\0",
  FRAME(UTF8(identityFingerprint)), FRAME(UTF8(phase)), B(started),
  U32BE(batchCount), U32BE(eventCount), U32BE(deltaCount),
  FRAME(UTF8(contentDigest)), FRAME(UTF8(toolDigest)), FRAME(UTF8(reasoningDigest)),
  FRAME(UTF8(usageDigest)), FRAME(UTF8(terminal absent ?
    D("prologue.provider-artifact.terminal.v1\0",FRAME(UTF8("none"))) : terminalDigest)))
```

`failureDigest`的三个optional严格保留presence；`OPT` absent时只有`00`。literal基线 identity=`session:s1@1 / operation:o1@1 / attempt:a1@1`，finished/tool_calls，body=`Aβ`，reasoning=`["r1"]`，Tool=`c1/lookup/{}`，usage=`1/2/reported`，result fingerprint=`sha256:`+64个`1`：

| row | changed value | resourceId | content / tool digest | artifactFingerprint / idempotencyKey |
|---|---|---|---|---|
| positive | baseline | `model-output:62e1eabe195beac12be0cb8dd55f8086235c1092075fc7265a55d437448fc517` | `sha256:da5be4b572950258807b9edc853f0662a0bef70cbf1f13e7b62d3f143f7a7fa3` / `sha256:14ca8afe216ae1404358c06eaecc2724bfb69057d3bc0f9ac295390761d37c80` | `sha256:5004def0ddd3e035219fd03562958f37862cb765cb38bbcdff257ccee4178788` / `provider-artifact:5004def0ddd3e035219fd03562958f37862cb765cb38bbcdff257ccee4178788` |
| body drift | body=`Aγ` | same | `sha256:6e33c6c57623797d689a6bb88a1a2b145887d5723cc8163d450fbed6770b13a1` / same | `sha256:fe9cd451ba2c862539ac4051a8814d098ab2c90a17afef639514a137440ba9ef` / `provider-artifact:fe9cd451ba2c862539ac4051a8814d098ab2c90a17afef639514a137440ba9ef` |
| control drift | args=`{"x":1}` | same | same / `sha256:1e7343bb1aeb02676bf58ab89e272f8469be6a949f687f41abe1b1d064853c8f` | `sha256:2aa41cb32135973cb9657fd3f6e17e2a4569b163af752a5ca91448114beb7ff5` / `provider-artifact:2aa41cb32135973cb9657fd3f6e17e2a4569b163af752a5ca91448114beb7ff5` |
| result drift | result fingerprint=`sha256:`+64个`2` | same | same / same | `sha256:290b49d6ffca3beabc1dc7abef9a9ed91ec95780c871f73b920dd1e2fac3bb39` / `provider-artifact:290b49d6ffca3beabc1dc7abef9a9ed91ec95780c871f73b920dd1e2fac3bb39` |

positive的identity/reasoning/usage/terminal digests依次为`sha256:62e1eabe195beac12be0cb8dd55f8086235c1092075fc7265a55d437448fc517`、`sha256:7dfc6318878df71c1753d1c903a1f7df2d6bd5177d9d7d2c471584e62e7be698`、`sha256:fdb59d159b631a76e5c92fc7f76eed700fe420381977d3958bfe9c12ffff9804`、`sha256:73a77d8e3f85ae91bee4c8b96ee94dfc7e993400e7586f9c5fc6aa90d1b4f4ed`。literal必须由实现独立计算，不允许fixture expected驱动candidate。

#### 086.4 ResultResource投影、response-loss与terminal owner

mapper先取得唯一finished validator的closed frozen结果，再从validated text生成不可达caller的private UTF-8 copy与re-iterable chunks；每次iteration每段`1..262,144` fresh bytes，空正文零段。输出exact：validated `resourceId`、identity.sessionRef、`kind="text"`、`mediaType="text/plain"`、`declaredBytes=text.utf8Bytes`、`maxBytes=1,048,576`、`expectedContentDigest=text.contentDigest`、`lineage=[]`、paired `producedByOperationRef/producedByAttemptRef`、`retention={kind:"session"}`、validated `idempotencyKey`及optional captured signal。Tool/reasoning/usage不进正文或ResultResource字段；它们已由artifact fingerprint/key绑定，交future ModelCall terminal消费。

writer是本WO明确的production combination seam，确实调用`ResultResourceApi.create`，不是只返回DTO的test mapper。ITEM-04无public inspect；writer也不得deep import/private inspect或retry。每次writer invocation `map=1, resources.create=1`：首次absent或staging正文iterator acquisition=1；同一次create内部begin/publish response-loss由ITEM-04 private inspection恢复且总acquisition仍=1；已published后byte-identical显式重调仍create=1但acquisition=0；staging后显式重调create=1、acquisition=1并由ITEM-04校验durable prefix。owner返回无法证明published的unknown原样`RECONCILIATION_REQUIRED`，不自动重发Provider/create/Usage/settle。

同identity的body/control/result drift保持同resourceId但产生不同idempotencyKey。positive已经published后，以上三个literal drift各调用writer/create一次，ITEM-04 initial inspection为new key absent，begin revision 1 head与expected 0冲突，唯一observable error=`REVISION_CONFLICT`、`currentRevision=1`、body acquisition=0；明确不是`IDEMPOTENCY_CONFLICT`。same key/different Resource command只可能绕过本validated mapper，归ITEM-04自己的`IDEMPOTENCY_CONFLICT` Contract，不是本producer drift row。

finished才create；failed/cancelled create=0。output-validation-failed发生在raw Resource已经published后，保留同ref且不delete/regenerate；Host open=`unknown`时producer不finalize；artifact create/receipt、Usage或Operation terminal任一unknown均进reconciliation且不重放。Host拥有secret/network/raw frame；Provider adapter拥有wire→canonical；decoder拥有canonical transcript/artifact；writer只投影/call；ITEM-04拥有body acquisition、encrypt/persist、private inspection/replay。

artifact safe error exact codes=`PROVIDER_ARTIFACT_INVALID|PROVIDER_ARTIFACT_TOO_LARGE|RECONCILIATION_REQUIRED`；own keys集合恰为`name,message,stack,code,retry,recovery`，其中enumerable恰为`code,retry,recovery`。前两码均为`retry="never",recovery="fix_input"`，后者只用于malformed foreign writer receipt且为`retry="after_reconcile",recovery="reconcile"`；own `name="ProviderArtifactError"`、`message=code`、`stack=undefined`均non-enumerable，object frozen，无context/cause/body/Tool/reasoning/raw frame/header/secret/path。`resources.create`抛出的accepted ITEM-04 owner error原样传播，不重包。

production组合必须使OpenAI与Anthropic各至少一条真实production transition经过decoder→writer，并把writer注入真实`createResultResourceApplicationService`，再read回exact body/digest；仅Store/binding prerequisite允许deterministic Port fake。Memory/TestKit/scripted create不能替代。本WO不实现ModelCall consume/finalize接线；future 029必须把每个adapter transition的`events`按序送`decoder.consume(events,state)`，frames结束后把唯一`adapter.finalize(providerState)`送`decoder.finalize(result,artifactState)`，并消费上述terminal union/writer receipt。Usage terminal source仍为独立predecessor。

### CTR-ITEM-03-087 Provider Usage terminal source 与 bundle-backed receipt schema 2（031）

`WO-ITEM-03-031`设计修订3已`done/accepted`并交付029最后一份Usage source Contract。它原子纠正013-B/E仍要求`ExactRef<"model-resolution-receipt">`的过期schema：accepted ACT-008/027只有`frozen-resource-bundle` durable truth，禁止伪ref、第二resolution ledger或process cache补洞。V1 internal receipt/store/commit surface已删除且无shim；schema/codec 1 row稳定`STORAGE_CORRUPT`。Store kind=`model.usage-receipt`、codec id=`prologue.model.usage-receipt`与operation+attempt的v1 ref identity公式保持不变，codec version为`2`。

#### 087.1 executable surface、receipt与digest

Usage Domain exact新增/替换surface为`createTokenUsageObservationV1`、`prepareFrozenUsagePricingV1`、`computeUsageReceiptRefV1`、`computeUsageTerminalSourceIdentityV1`、`prepareUsageReceiptV2`、`validateUsageReceiptV2`。exact command graph为：observation input是三variant closed union——reported四键`schemaVersion,provenance,inputTokens,outputTokens`；estimated再且只多`estimateRuleVersion,estimatorFingerprint`；unknown再且只多`reasonCode`并要求双count null，三者都不收observationDigest；output为各variant原键再加`observationDigest`。pricing input exact五键`schemaVersion=1,currency,inputUsdMicrosPerMillion,outputUsdMicrosPerMillion,priceVersion`，output exact为`{currency,inputUsdMicrosPerMillion,outputUsdMicrosPerMillion,priceVersion,pricingSnapshotDigest}`，不保留command schemaVersion。receipt-ref input exact三键`schemaVersion=1,operationRef,attemptRef`，output exact=`{kind:"usage-receipt",id,revision:1}`。

source identity input required exact=`schemaVersion=1,sessionRef,operationRef,attemptRef,terminalFingerprint,resolutionReceiptDigest,frozenBundleRef,frozenBundleReceiptDigest,modelRef,modelFingerprint,providerId,adapterRef,adapterDescriptorDigest,observationDigest`，唯一optional own key=`pricing:FrozenUsagePricingV1`；output exact=`{schemaVersion:1,sourceDigest,idempotencyKey}`。receipt prepare input exact required=`schemaVersion=2,tokenUsage,operationRef,attemptRef,terminalFingerprint,resolution,recordedAtMs,recordedMonotonicMs,clockFingerprint`，唯一optional=`pricing`；resolution nested exact八键对应`UsageReceiptResolutionBindingV2`。prepare不接ref/cost/receiptDigest/key/sourceDigest/Clock object，输出`UsageReceiptV2`。validate直接接`UsageReceiptV2`完整graph，required为该type除pricing外全部keys、唯一optional=pricing，无wrapper，返回fresh frozen same type。

Application/Port exact为`UsageReceiptRepositoryV2`与`bindUsageReceiptStoreV2(input:unknown):UsageReceiptRepositoryV2` / `bindUsageReceiptCommitV2(input:unknown):UsageReceiptCommitApplicationV2`。persist request exact=`{schemaVersion:1,receipt:UsageReceiptV2,idempotencyKey}`→`UsageReceiptV2`；get/inspect request exact=`{schemaVersion:1,ref}`，get→`UsageReceiptV2`，inspect→`{state:"absent"}|{state:"present",receipt}`。`bindUsageReceiptStoreV2` input仍为`BindUsageReceiptStoreInputV2={schemaVersion:1,store:{get:AtomicStorePort["get"],commit:AtomicStorePort["commit"]},owner:OwnerScope}`；Store允许accepted Atomic Store其它own methods但只各捕获own-data get/commit一次，owner exact为`{appId,ownerSubjectId}`，返回exact frozen`{persist,get,inspect}`。`WO-ITEM-03-035`/CTR-090把commit Application的内部composition seam修订为`BindUsageReceiptCommitInputV2={schemaVersion:1,repository:UsageReceiptRepositoryV2}`：repository exact仅own-data`persist/get/inspect`，构造时各捕获一次并保留original receiver，返回exact frozen`{commit,get,inspect}`；三方法requests/outputs逐字等于前述persist/get/inspect，commit request/output逐字等于persist。**不存在Application commit `source`、Store、owner或Clock字段**：Store binding只在adapter；terminal source唯一采Host Clock、prepare receipt；Domain source-identity唯一mint key；commit只validate receipt/key并委托repository。

`UsageReceiptStoredRecordV2`逐键镜像V2 receipt（含pricing与两种Clock time），仅cost用accepted decimal stored variant，不存sourceDigest/idempotencyKey。command/bind schemaVersion继续1，receipt/stored codec才是2，以保持ITEM-04 `usageReceipts.get({schemaVersion:1,ref})` seam。inspect present必须先validate，同一Atomic Store不是第二ledger/list/cache。Provider adapter exact为：

```ts
type ProviderUsageTerminalCommitInputV1 = Readonly<{schemaVersion:1,
  artifact:ProviderArtifactFinishedV1,sessionRef:ExactRef<"session">,
  operationRef:ExactRef<"operation">,attemptRef:ExactRef<"attempt">,
  resolution:Readonly<{receipt:ModelResolutionReceiptV1,frozenModel:ModelSnapshot}>}>;
type CreateProviderUsageTerminalSourceInputV1 = Readonly<{schemaVersion:1,
  clock:Readonly<{now:ClockPort["now"]}>,usage:UsageReceiptCommitApplicationV2}>;
createProviderUsageTerminalSourceV1(input:unknown)
  :Readonly<{commit(input:ProviderUsageTerminalCommitInputV1):Promise<UsageReceiptV2>}>;
```

factory根exact只有`schemaVersion,clock,usage`；clock nested exact仅own-data `{now}`、usage nested exact仅own-data `{commit,get,inspect}`，extra同样拒绝。构造时各恰好一次捕获四个function及original receiver；调用只经captured receiver+method，不重读、不bind/decorate/fallback。accessor/inherited/extra/Proxy/malformed依赖在任何call前`MODEL_INPUT_INVALID`。source不接受pricing、Clock reading、idempotency key、current Model getter、Attempt getter或raw Provider usage。

artifact必须先经030实际named export `validateProviderArtifactFinishedV1`；resolution receipt经027 `parseModelResolutionReceipt`。输入中的frozen Model必须直接来自accepted `prepareUse`，boundary只closed-copy exact `ModelSnapshot` keys、把其中definition交给ACT-007 `parseModelDefinition`，并逐字段cross-link；不得把flat snapshot错误地再次交给catalog projector，也不得重算catalog fingerprint。ref关系exact为`artifact.identity.sessionRef=input.sessionRef=resolution.receipt.sessionRef`、`artifact.identity.operationRef=input.operationRef`、`artifact.identity.attemptRef=input.attemptRef`；resolution operationRef必须present、同Operation id且revision不大于input/artifact current Operation revision。三current refs由future 029 disposition-aware producer提供，031不查latest或另证Attempt parent。receipt/frozenModel的model ref/fingerprint、providerId、adapter ref/descriptor digest任一不一致为`RECONCILIATION_REQUIRED`，Clock/Store=0。

`UsageReceiptV2` exact字段为`schemaVersion=2,ref,operationRef,attemptRef,terminalFingerprint,resolutionReceiptDigest,frozenBundleRef,frozenBundleReceiptDigest,modelRef,modelFingerprint,providerId,adapterRef,adapterDescriptorDigest,tokenUsage,pricing?,cost,recordedAtMs,recordedMonotonicMs,clockFingerprint,receiptDigest`。不存在`resolutionRef`；process-local provider callback/object identity、`runtimeInstanceId`、attachment receipt/use token与完整Model也不得持久化，Provider durable identity只来自validated frozen binding。`terminalFingerprint`必须逐字等于`artifact.artifactFingerprint`，future 029只能把同一值交Operation terminal。

canonical bytes唯一规则：`U32BE(n)`是4-byte unsigned big-endian；`FRAME(B)=U32BE(B.byteLength)||B`；`EMPTY`为零字节payload；text与canonical base-10 decimal用UTF-8。每个ExactRef槽只用accepted `canonicalExactRefBytes(ref,expectedKind)`返回bytes并包一个FRAME，禁止JSON stringify、二次separator或裸字段编码。receipt ref exact保留`SHA256_HEX(UTF8("prologue-model-usage-identity-v1\0") || FRAME(REF(operation)) || FRAME(REF(attempt)))`，id=`usage-receipt:`+hex、revision=1。

`PRICING(P?)`固定连续五帧：currency、input rate decimal、output rate decimal、priceVersion、pricingSnapshotDigest；P缺省时是**五个**`FRAME(EMPTY)`，不得缩为一个empty/null/缺帧。receipt digest唯一preimage为：

```text
SHA256(UTF8("prologue-model-usage-receipt-v2\0")
 || FRAME(REF(ref,"usage-receipt")) || FRAME(REF(operationRef,"operation"))
 || FRAME(REF(attemptRef,"attempt")) || FRAME(UTF8(terminalFingerprint))
 || FRAME(UTF8(resolutionReceiptDigest))
 || FRAME(REF(frozenBundleRef,"frozen-resource-bundle"))
 || FRAME(UTF8(frozenBundleReceiptDigest)) || FRAME(REF(modelRef,"model"))
 || FRAME(UTF8(modelFingerprint)) || FRAME(UTF8(providerId))
 || FRAME(REF(adapterRef,"provider-adapter")) || FRAME(UTF8(adapterDescriptorDigest))
 || FRAME(UTF8(tokenUsage.observationDigest)) || PRICING(pricing)
 || FRAME(canonicalCostBytes(cost)) || FRAME(UTF8(decimal(recordedAtMs)))
 || FRAME(UTF8(decimal(recordedMonotonicMs))) || FRAME(UTF8(clockFingerprint)))
```

`canonicalCostBytes`逐字复用013-B七个内部FRAME。`validateUsageReceiptV2`重算ref、observation/pricing/cost/digest并fresh recursively freeze；Store persist/get/inspect全部调用它。Clock fingerprint遵守accepted Host safe-token grammar，不再误写成sha256-only；Clock reading必须经`validateClockReading`。

#### 087.2 token、pricing与source identity

030 usage lane映射闭集：absent→unknown/`provider_missing`；present但任一count为null或provenance=`unknown`→unknown/`provider_partial`且两count都为null；reported+双count→reported；estimated+双count→estimated，immutable `estimateRuleVersion="provider-adapter-estimate-v1"`且`estimatorFingerprint=resolution.adapterDescriptorDigest`。`createTokenUsageObservationV1`按013-I既有tag+六FRAME自行mint observation digest，caller不能提交/替换digest；artifact fingerprint另行绑定030 `usageDigest`，不得把usageDigest冒充estimator identity。

pricing只来自resolution `frozenModel.pricing`。`prepareFrozenUsagePricingV1`按既有`prologue-model-usage-pricing-v1`公式生成digest并把rates/version完整写入receipt；无pricing则省略并得到`price_unavailable`，unknown token仍`usage_unknown`。source不读current catalog，因此Model/price后续更新不改变receipt；coherent frozen Model/receipt漂移必须在Clock前reconciliation。

terminal source durable idempotency identity唯一tag=`prologue-model-usage-terminal-source-v1\0`，caller没有key字段：

```text
sourceDigest = SHA256(TAG || FRAME(REF(sessionRef,"session"))
 || FRAME(REF(operationRef,"operation")) || FRAME(REF(attemptRef,"attempt"))
 || FRAME(UTF8(artifact.artifactFingerprint))
 || FRAME(UTF8(resolution.receipt.receiptDigest))
 || FRAME(REF(resolution.receipt.frozenBundleRef,"frozen-resource-bundle"))
 || FRAME(UTF8(resolution.receipt.frozenBundleReceiptDigest))
 || FRAME(REF(resolution.receipt.modelRef,"model"))
 || FRAME(UTF8(resolution.receipt.modelFingerprint))
 || FRAME(UTF8(resolution.receipt.providerId))
 || FRAME(REF(resolution.receipt.adapterRef,"provider-adapter"))
 || FRAME(UTF8(resolution.receipt.adapterDescriptorDigest))
 || FRAME(UTF8(tokenUsage.observationDigest)) || PRICING(pricing))
idempotencyKey = "usage-terminal:" + sourceDigest.slice(7)
```

唯一实现为Usage Domain `computeUsageTerminalSourceIdentityV1`；closed input exact为`schemaVersion,sessionRef,operationRef,attemptRef,terminalFingerprint,resolutionReceiptDigest,frozenBundleRef,frozenBundleReceiptDigest,modelRef,modelFingerprint,providerId,adapterRef,adapterDescriptorDigest,observationDigest,pricing?`，output exact frozen=`{schemaVersion:1,sourceDigest,idempotencyKey}`。adapter只投影validated facts调用一次，不复制tag/FRAME。相同semantic source跨response-loss/restart稳定同key，同Attempt不同source仍由唯一Store拒绝。FX-070至少一组`literal.facts/expected`必须由test-local独立UTF-8/U32BE/FRAME/ExactRef公式验证，不得调用product identity/receipt helper；具体固定值与fixture closed shape见031 §6。

#### 087.3 control、recovery、consumer与错误

顺序固定：全部pure validation/关系校验→deterministic ref→same Store initial inspect。present已经通过`validateUsageReceiptV2`，同stable source facts返回stored，drift=`IDEMPOTENCY_CONFLICT`；比较忽略首次winner Clock派生的`recordedAtMs,recordedMonotonicMs,clockFingerprint,receiptDigest`。absent才Clock.now一次，再prepare receipt→commit一次。V2 Store在Atomic commit throw后零post-read/零retry；terminal source是唯一post-inspect owner且恰好一次。inspect只可能返回validated absent/present：present same→winner，present different→conflict；corruption只会throw `STORAGE_CORRUPT`并由source fresh同码；absent或其它任何Usage/foreign/unknown throw→fresh `RECONCILIATION_REQUIRED`。不存在`present corrupt`状态。两个concurrent absent caller可以各Clock/commit一次，但Atomic CAS仅一winner、loser只由source inspect。

稳定安全码集合=`MODEL_INPUT_INVALID|STORAGE_CORRUPT|IDEMPOTENCY_CONFLICT|USAGE_UNAVAILABLE|RECONCILIATION_REQUIRED`；分别为`never/fix_input`、`never/manual_storage_repair`、`never/fix_input`、`same_operation/reconcile`、`never/reconcile`。唯一Usage error factory own keys=`name,message,stack,code,retry,recovery`，enumerable只`name,code,retry,recovery`，`name="ModelDomainError"`、`message===code`、stack undefined且object frozen、无cause/context；每次foreign projection重建新frozen error，不传播foreign object/message/stack/context。

foreign projection exact为：030 `PROVIDER_ARTIFACT_INVALID|PROVIDER_ARTIFACT_TOO_LARGE`、Resolution parser `MODEL_INPUT_INVALID`、frozen Model closed parse failure→`MODEL_INPUT_INVALID`；030 validator `RECONCILIATION_REQUIRED`/unknown、Resolution parser reconciliation/其它码/unknown、任一valid graph cross-link drift→`RECONCILIATION_REQUIRED`。initial inspect的`MODEL_INPUT_INVALID|STORAGE_CORRUPT`同码；initial `USAGE_UNAVAILABLE`/storage/unknown→`USAGE_UNAVAILABLE`；initial `IDEMPOTENCY_CONFLICT`或其它自相矛盾码→`RECONCILIATION_REQUIRED`。Store absent后Clock throw、Host `HOST_RESPONSE_INVALID|CLOCK_UNSAFE`或unknown→`USAGE_UNAVAILABLE`且commit=0。commit throw本身不决定final：唯一post-inspect validated present same→success、present different→`IDEMPOTENCY_CONFLICT`；inspect throw `STORAGE_CORRUPT`→fresh同码；absent或throw `MODEL_INPUT_INVALID|USAGE_UNAVAILABLE|IDEMPOTENCY_CONFLICT|RECONCILIATION_REQUIRED`、foreign/unknown→fresh`RECONCILIATION_REQUIRED`。错误/log/event不得含正文、Tool arguments、reasoning、raw frame、Model全文、secret/header/path/owner或cause。

031自己不调用Operation。production组合将Usage source直接注入exact Host Clock `{now}`；Operation不能接该shape，而由test-local零state adapter捕获同一Host Clock `now`+receiver并暴露exact `{sampleClock}`，每次用captured receiver委托，零缓存/第二Clock。Usage source仍注入完整同一个真实`UsageReceiptCommitApplicationV2={commit,get,inspect}`并按前述规则捕获三方法。accepted Operation exact只收`usageReceipts:{get}`，所以test-local另构造receiver-preserving窄view：对原Application own enumerable data `get`只capture一次并保存original receiver，view exact frozen=`{get(input){return capturedGet.call(originalUsageApplication,input)}}`。禁止把完整Application原样注入Operation，也禁止view bind/decorate、运行时重读、第二Application或第二Store。组合测试必须证明source与view最终消费同一真实Application/Store authority，同时两种输入各自满足closed shape。

settle schedule exact：首次用pre-terminal refs + key A→`applied`，Usage get=1、Operation Clock=1、CAS=1，并返current committed/changed refs；同command/key A与原refs重进→`replayed`，Usage get=1但Clock/CAS=0；owner no_change另用首次receipt current refs + 相同terminal projection + 新key B→`no_change`，Usage get=1、Clock=1、CAS=0且changedAttemptRef absent。因此Usage commit Clock 1 + Operation两次Clock = 同一底层Host sequence总3 calls/同receiver；Operation CAS总1、Usage get总3。不得把same-key replay称no_change。forged digest在Operation Clock/CAS前拒绝。failed/cancelled/Host unknown没有finished artifact，Usage source=0。029只有在031 done/accepted后才关闭foreign source。

### CTR-ITEM-03-088 Model input / call primitive module-core归位

`WO-ITEM-03-033`迁移八条accepted input/call primitive与两条未装配extension实现，原子换向全部真实consumer并删除旧路径。`model/core/index.ts`named投影六个Domain source既有surface、`createModelInputService`与ResultResource use-binding Port；core内部aggregate保持direct relative source import。三个仍被架构门分类为Model Domain、将在034归位的timeout consumer暂时direct import同模块`model/core/domain/timeouts.ts`，不得经Application-classified core index越层；availability与structured output只留在各自extension direct source，不进入core/public/Runtime/composition。四条ExactRef consumer直接使用Kernel core result seam；其中`model-call.ts` malformed model/adapter ref从当前错误泄漏`ADMIN_INPUT_INVALID`纠正回accepted `MODEL_INPUT_INVALID`，其他invalid映射与合法canonical bytes逐字不变。

- **Surface：** `model/core/domain/{frozen-model-tools,model-call,model-input-intent,resolved-model-input,reasoning-effort,timeouts}.ts`、`model/core/application/resolve-model-input.ts`、`model/core/ports/result-resource-model-input.ts`经`model/core/index.ts`named投影；两个extension不从index导出。
- **输入 / 输出：** 现有message/option/tool/timeout/availability/structured-output schema、refs、binding metadata、result、digest与调用顺序不变；只改变内部module specifier，并纠正下一项两类现存错误偏离。
- **稳定错误：** malformed `modelRef` / `adapterRef` 必须返回`MODEL_INPUT_INVALID(never,fix_input)`与Model既有safe error shape，不得泄漏`ADMIN_INPUT_INVALID`、Kernel result、cause或context。除此之外，现有`MODEL_INPUT_INVALID|MODEL_INPUT_RESOURCE_*|MODEL_OPTION_UNSUPPORTED|MODEL_TOOL_*|RECONCILIATION_REQUIRED`、retry/recovery与优先级不变。
- **Mock / 消费方：** consumer closure原子换向，但按边界分别处理：三条core-internal edge保持direct relative source import；三个legacy Model Domain timeout consumer direct import同模块`model/core/domain/timeouts.ts`且不经core index；96份static-import test consumer按testing规则direct import各自目标source；ITEM-04 source oracle的两处literal更新为新路径。`model-call-options.test.ts`新增两类invalid-ref黑盒回归与Admin error non-leak断言；Mock/TestKit不因此增加Host/Storage/dispatch安全声明。
- **版本：** topology revision=`2`；public/API、Port、schema、wire、codec、canonical bytes、digest preimage、既有fixture与capability maturity不变。除两类accepted error correction外，任一行为或公开表面变化需另做Contract review。

### CTR-ITEM-03-089 Network preparation module-core归位

`WO-ITEM-03-034`把十三个accepted deterministic network intent/digest迁入`model/core/domain`，把九个raw dependency wrapper与三个prepare/inspect/cancel factory归入`model/adapters/network-preparation`，并把旧三个声明/实现混合文件拆成唯一`model/core/ports/model-network-preparation.ts`与adapter factory。迁移映射为25旧source→26 target；排除target内部边与core index到14个core target的唯一named projector后，外部production behavior/composition consumer为0，97个static-import consumer全部是测试；因此本刀只达到`internal_implemented`，不改变public/API、Runtime、composition、Host attachment或capability availability。

- **Surface：** core index只named投影十三个Domain既有surface与prepare/inspect/cancel Port声明，不导出adapter factory。028 canonical `model/core/ports/model-network-host.ts#ModelNetworkHostPort`保持唯一；legacy prepare-only同名声明显式改为`ModelNetworkPreparationPort`且无alias/shim，其他方法与DTO逐字段不变。
- **输入 / 输出：** CTR-ITEM-03-027～042的closed input、frozen output、schema、route/profile/ref/digest、timeout、inspect/cancel status/reason与调用次数不变；OpenAI/Anthropic route合法，compatible继续unavailable。Prepare-only仍`providerEffect=0`且`execute`稳定不可用。
- **稳定错误 / 调用：** factory dependency shape非法继续抛安全`RUNTIME_OPTIONS_INVALID`；业务输入、dependency throw/reject或malformed result继续返回无raw cause的`MODEL_INPUT_INVALID`。十个prepare/compile method保持own-data capture、original receiver、sync/Promise resolve/reject语义与至多一次调用；inspect/cancel的native seam保持同步callback、无options receiver Contract，throw或Promise-like/malformed result安全失败，且不dispatch、不重放。
- **ExactRef / digest owner：** 四个digest Domain、两个prepared-attempt Domain与inspect/cancel adapter共八个触点只用Kernel core `decodeExactRefV1`并先判status，invalid只映射既有安全`MODEL_INPUT_INVALID`且下游调用为0；Admin ExactRef与本地`kind/id/revision` grammar清零。四个digest与model-call只内部消费decoder copy、不返回ref；execute-intent-bound验证后仍返回caller原`operationRef/attemptRef` identity；inspect/cancel把input ref的fresh frozen decoder copy交给native，inspect把native dispatch ref的fresh frozen decoder copy放入结果。四个digest Domain仍直接调用唯一`kernel/canonical-json.ts#encodeCanonicalJsonValueV1`与`kernel/sha256.ts#sha256Digest`，decoder不改变canonical JSON字段、值、顺序、FRAME、tag、preimage或literal digest；Kernel ExactRef canonical bytes不得进入network digest preimage。
- **版本：** topology revision=`1`；wire、schema、fixture、digest tag/FRAME/字段序/preimage、错误、安全与恢复语义不变。唯一source-level命名纠偏为legacy `ModelNetworkHostPort → ModelNetworkPreparationPort`。

### CTR-ITEM-03-090 Usage module-core topology

`WO-ITEM-03-035`把Usage Domain、repository Port与commit Application分别迁入`model/core/domain`、`model/core/ports`与`model/core/application`，把Atomic Store codec/CAS owner迁入`model/adapters/usage-receipt-store.ts`，把五个未装配Budget pure fragments迁入`model/extensions/usage-budget/domain`。九个旧flat source删除且无shim；排除十个target内部边与core index到三个Usage core target的唯一named projector后，external production incoming consumer仍为0，十二个static-import consumer全部是测试。Usage与Budget成熟度保持`internal_implemented`，不新增public/API、Runtime、composition或Host attachment。

- **Core Port / Application：** `model/core/ports/usage-repository.ts`只拥有persist/read/inspect DTO与`UsageReceiptRepositoryV2`，不导入Atomic Store/OwnerScope或拥有Store常量；`model/core/application/commit-usage.ts`拥有`BindUsageReceiptCommitInputV2`、`UsageReceiptCommitApplicationV2`与binder，按CTR-087修订后的repository injection捕获三方法与receiver。Application对Store/adapter实现的runtime或type edge为0。
- **Adapter / extension：** `model/adapters/usage-receipt-store.ts`唯一拥有Store kind、codec id/version、Store bind input、stored record、codec、CAS与factory；`provider-usage-terminal.ts`仍是唯一artifact→usage→Clock→commit及response-loss post-inspect owner。Budget extension只保留codec/limits/config/accounting/terminal-visible-ref intersection，不建barrel，不进入core/public/Runtime/composition，也不新增ledger/service/reservation。
- **ExactRef owner：** Usage Domain、terminal adapter、Budget config与visibility四个production site改用Kernel core checked decoder；Usage canonical digest bytes另用checked encoder。live invalid仍`MODEL_INPUT_INVALID`，stored Budget config invalid仍`STORAGE_CORRUPT`；invalid时Clock/Store/SHA/repository call为0。Admin ExactRef import、本地ref grammar与unchecked result为0，成功ref继续fresh frozen且既有identity语义不变。
- **行为与版本：** receipt/stored codec schema 2、command/factory schema 1、Store kind/id/version、Operation+Attempt ref identity、terminal/receipt/observation/pricing digest、FRAME、pricing empty frames、half-up cost、Clock/CAS/response-loss、五码安全错误与Operation `applied→replayed→new-key no_change`逐字不变。唯一内部Contract修订是commit binder从`{store,owner}`改为`{repository}`；repository Port方法、public surface、wire/schema/fixture和能力可用性不变。

### CTR-ITEM-03-091 Model Host-contract / Tauri network detach（036）

`WO-ITEM-03-036` 把 `createTauriModelNetworkHostPort` 迁入 `model/adapters/tauri-model-network.ts`。Host `createTauriBridge` 的 modelNetwork* 走 generic `decodeTransport`，Host production 零 `model/` specifier。Clock/Store 类型 owner 是 Kernel。`SecureContentHostPort` 仍是 Host-owned Port。不改变 prepare/execute/inspect/cancel 行为与错误码；无 public export、无旧路径 shim。

- **Surface：** `packages/sdk/src/model/adapters/tauri-model-network.ts#createTauriModelNetworkHostPort`。不是 package public。
- **输入 / 输出：** 既有函数/类型/错误保持；只改 specifier 与文件位置。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-03 model-network suites + Host exact-ref kernel list。
- **版本：** topology revision `1`。恢复 `host/tauri/model-network.ts`、Host 再 import Model core 为 breaking。

### CTR-ITEM-03-053 Usage cost stored-record decimal Domain（013-C）

`WO-ITEM-03-013-C` 只拥有纯 Domain `encodeUsageCostStoredRecordV1` / `decodeUsageCostStoredRecordV1`。不写 Store，不 settle Attempt，不读 Clock / current Model。不发明 HMAC / queryDigest / list Port。

- **Surface：** current owner `packages/sdk/src/model/core/domain/usage.ts#encodeUsageCostStoredRecordV1`、`#decodeUsageCostStoredRecordV1`。无 public export。无 Port。
- **输入 / 输出：** 活 `UsageCostV1`（estimated `amountMicros` 为 bigint）→ frozen `UsageCostStoredRecordV1`（estimated `amountMicros` 为 `/^(0|[1-9][0-9]{0,19})$/` 字符串）；durable stored → frozen `UsageCostV1`。unknown 的 `amountMicros` 恒 `null`。
- **稳定错误：** encode 形状/关系非法 = `MODEL_INPUT_INVALID`（recovery `fix_input`）。decode 畸形/非 canonical/关系漂移 = `STORAGE_CORRUPT`（recovery `manual_storage_repair`）。`createUsageDomainError` 无参默认仍为前者。cost unknown 不是错误。不得在本切片映射 `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-03-045`。013-A / 013-B 回归。后继 [`013-D`](./work-orders/WO-ITEM-03-013-D.md) persist/get。不得当 ledger / settle 已通。
- **版本：** `1`。改 decimal grammar、unknown=`null`、错误分界、Store / settle / 标 013 ready 为 breaking。

encode 两次 stored decimal 字符串必须 `===`。decode 不得把 `"01"` / `"+1"` / `"1.0"` / `"1e2"` / 21 位 / bigint live graph normalize 成合法 bigint。不得占用 `FX-ITEM-03-008` / `044`。

### CTR-ITEM-03-054 Usage receipt persist/get Application（013-D）

`WO-ITEM-03-013-D` 只拥有 Application `bindUsageReceiptStoreV1`。捕获 AtomicStore `get`/`commit`。persist 必须先 013-C encode cost 再 CAS `expectedRevision=0`。get 必须 decode cost 后再交 `UsageReceiptV1`。caller 给已冻 013-B receipt。不写 Host。无 list / update / delete。不接线 terminal / Clock / 008 pricing。

- **Surface：** current owner `packages/sdk/src/model/adapters/usage-receipt-store.ts`；semantic repository类型current owner为`packages/sdk/src/model/core/ports/usage-repository.ts`。本段V1 symbol已被CTR-087 schema2 surface替代，无 public export。
- **输入 / 输出：** `{schemaVersion, store, owner}` → `{ persist, get }`。persist `{schemaVersion, receipt, idempotencyKey}` → frozen `UsageReceiptV1`。get `{schemaVersion, ref}` → frozen `UsageReceiptV1`。
- **稳定错误：** 形状非法 = `MODEL_INPUT_INVALID`。013-C encode 失败原样 `MODEL_INPUT_INVALID`。013-C decode 失败原样 `STORAGE_CORRUPT`。same Attempt 不同 `receiptDigest` = `IDEMPOTENCY_CONFLICT`。get miss = `USAGE_UNAVAILABLE`。不得在本切片映射 `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-03-046`。测试注入 `createAtomicStoreKernel`。013-A / 013-B / 013-C 回归。后继 [`013-E`](./work-orders/WO-ITEM-03-013-E.md) commit Application / terminal。不得当 ledger / settle 已通。
- **版本：** `1`。改 kind/codec/`expectedRevision=0`、digest 冲突规则、加 list、标 013 ready 为 breaking。

不得占用 `FX-ITEM-03-008` / `044` / `045`。

### CTR-ITEM-03-056 Budget 只见 terminal Usage refs（013-G）

`WO-ITEM-03-013-G` 已交付 Domain `selectBudgetVisibleUsageReceiptsV1`：闭集三键，候选 ∩ terminal `usage-receipt` rev `1`，保持候选序。空 terminal → `[]`。不查 Store。不写 ledger。

- **Surface：** current owner `packages/sdk/src/model/extensions/usage-budget/domain/usage-budget-visibility.ts#selectBudgetVisibleUsageReceiptsV1`。无 public export。
- **输入 / 输出：** `{schemaVersion, candidateRefs, terminalUsageReceiptRefs}` → 冻结交集数组。
- **稳定错误：** 仅 `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-03-048`。后继 Budget Application。不得当 017 ledger 已通。
- **版本：** `1`。让 orphan 进输出 / 查 Store / 标 013 或 017 整页 ready 为 breaking。

### CTR-ITEM-03-057 UsageBudget limit stored-record decimal Domain（017-A）

`WO-ITEM-03-017-A` 只拥有纯 Domain `encodeUsageBudgetLimitStoredRecordV1` / `decodeUsageBudgetLimitStoredRecordV1`。不写 ledger，不 reserve/settle，不读 Clock / current Model / Tokenizer。不发明 HMAC / queryDigest / list Port。013-C `CANONICAL_DECIMAL` 未导出：本刀在 `usage-budget-codec.ts` 字面复制 `/^(0|[1-9][0-9]{0,19})$/`，不改 `usage.ts`。

- **Surface：** current owner `packages/sdk/src/model/extensions/usage-budget/domain/usage-budget-codec.ts#encodeUsageBudgetLimitStoredRecordV1`、`#decodeUsageBudgetLimitStoredRecordV1`。无 public export。无 Port。
- **输入 / 输出：** 活 `{ maxCostMicros: bigint | null }` → frozen `{ maxCostMicros: string | null }`（known 为 `/^(0|[1-9][0-9]{0,19})$/` 字符串；unknown 为 JSON `null`）；durable stored → frozen live（known 重建 bigint）。unknown 的 `maxCostMicros` 恒 `null`，永不 `"0"` / `0` / `0n`。
- **稳定错误：** encode 形状非法 = `MODEL_INPUT_INVALID`（recovery `fix_input`）。decode 畸形/非 canonical = `STORAGE_CORRUPT`（recovery `manual_storage_repair`）。`createUsageDomainError` 从 `usage.ts` 导入；无参默认仍为前者。limit unknown 不是错误。不得在本切片映射 `RECONCILIATION_REQUIRED` / `USAGE_BUDGET_LEDGER_CORRUPT`。
- **Mock / 消费方：** focused `FX-ITEM-03-049`。013-C 回归。后继 017 ledger stored envelope。不得当 ledger / reserve / settle 已通。
- **版本：** `1`。改 decimal grammar、unknown=`null`、错误分界、ledger / reserve / 标 017 ready 为 breaking。

encode 两次 stored decimal 字符串必须 `===`。decode 不得把 `"01"` / `"+1"` / `"1.0"` / `"1e2"` / 21 位 / bigint live graph normalize 成合法 bigint。不得占用 `FX-ITEM-03-008` / `044`～`048`。

### CTR-ITEM-03-058 UsageBudget limits 四槽闭集 + limitsStored Domain（017-B）

`WO-ITEM-03-017-B` 只拥有纯 Domain `validateUsageBudgetLimitsV1` / `encodeUsageBudgetLimitsStoredV1` / `decodeUsageBudgetLimitsStoredV1`。不写 ledger，不 reserve/settle，不读 Clock / current Model / Tokenizer。必须调用已验收 017-A cost codec，不改 `usage-budget-codec.ts`。配置层 cost 为 `1n..99999999999999999999n`，不得 `0n` / `null`。

- **Surface：** current owner `packages/sdk/src/model/extensions/usage-budget/domain/usage-budget-limits.ts#validateUsageBudgetLimitsV1`、`#encodeUsageBudgetLimitsStoredV1`、`#decodeUsageBudgetLimitsStoredV1`。无 public export。无 Port。
- **输入 / 输出：** 活四槽闭集（`maxInputTokens` / `maxOutputTokens` / `maxTotalTokens` / `maxCostMicros`）至少一键 → frozen live；live → frozen stored（token 仍 number；cost 为 017-A canonical decimal 字符串）；durable stored → frozen live。`maxTotalTokens` 不得小于已给 input/output；input+output safe-add overflow 拒绝。
- **稳定错误：** 活形状/范围/空 limits/关系 = `MODEL_INPUT_INVALID`（recovery `fix_input`）。stored 畸形/0/null/overflow/关系 = `STORAGE_CORRUPT`（recovery `manual_storage_repair`）。`createUsageDomainError` 从 `usage.ts` 导入。不得在本切片映射 `USAGE_BUDGET_INPUT_INVALID` / `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-03-050`。017-A 回归。后继 017 ledger stored envelope。不得当 ledger / reserve / settle 已通。
- **版本：** `1`。改四槽闭集、范围、total 关系、cost 不得 0/null、错误分界、ledger / 标 017 ready 为 breaking。

不得占用 `FX-ITEM-03-008` / `044`～`049`。

### CTR-ITEM-03-059 UsageBudget 配置 stored envelope Domain（017-C）

`WO-ITEM-03-017-C` 只拥有纯 Domain `encodeUsageBudgetConfigStoredV1` / `decodeUsageBudgetConfigStoredV1`。必须调用 017-B。digest 只验注入 `sha256:` 形，不计算 preimage。不写 accountingStored。不写 ledger。

- **Surface：** current owner `packages/sdk/src/model/extensions/usage-budget/domain/usage-budget-config.ts#encodeUsageBudgetConfigStoredV1`、`#decodeUsageBudgetConfigStoredV1`。无 public export。
- **输入 / 输出：** 活九键（`schemaVersion,budgetId,scope,revision,limits,enabled,unknownUsagePolicy,configDigest,activeIndexDigest`）→ frozen stored（`limits` 变 `limitsStored`）；stored → frozen live。
- **稳定错误：** 活失败 `MODEL_INPUT_INVALID`；stored 失败 `STORAGE_CORRUPT`。017-B 失败原样。
- **Mock / 消费方：** focused `FX-ITEM-03-051`。017-B 回归。后继 ledger。不得当 reserve/settle 已通。
- **版本：** `1`。改 budgetId 文法、digest 计算、accounting、标 017 ready 为 breaking。

不得占用 `FX-ITEM-03-008` / `044`～`050`。

### CTR-ITEM-03-060 UsageBudget accountingStored Domain（017-D）

`WO-ITEM-03-017-D` 只拥有纯 Domain `encodeUsageBudgetAccountingStoredV1` / `decodeUsageBudgetAccountingStoredV1`。必须调用 017-A。digest 只验注入形。会计 known-zero 合法。`costMicros` 不得 `null`。

- **Surface：** current owner `packages/sdk/src/model/extensions/usage-budget/domain/usage-budget-accounting.ts#encodeUsageBudgetAccountingStoredV1`、`#decodeUsageBudgetAccountingStoredV1`。无 public export。
- **输入 / 输出：** 活九键（计数 `0..9007199254740991` + `costMicros` bigint + 注入 digest）→ frozen stored（cost 为 017-A decimal）；stored → frozen live。
- **稳定错误：** 活失败 `MODEL_INPUT_INVALID`；stored 失败 `STORAGE_CORRUPT`。017-A 失败原样。
- **Mock / 消费方：** focused `FX-ITEM-03-052`。017-A 回归。后继 ledger。不得当 reserve/settle 已通。
- **版本：** `1`。改九键、cost 不得 null、digest 计算、标 017 ready 为 breaking。

不得占用 `FX-ITEM-03-008` / `044`～`051`。

### CTR-ITEM-03-055 Usage commit Application（013-E）

`WO-ITEM-03-013-E` 已 `ready / done`（待独立评审）：只拥有 Application `bindUsageReceiptCommitV1`。必须调用已验收 `bindUsageReceiptStoreV1` 与 `prepareUsageReceiptV1`。commit 先 prepare source 再 persist。不写 Host。无 list。不 settle。不读 Clock Port / current Model / Tokenizer。不接线 terminal / 008 pricing。

- **Surface：** current owner `packages/sdk/src/model/core/application/commit-usage.ts`；本段V1 symbol已被CTR-087/090的`bindUsageReceiptCommitV2`替代。无 public export。无新 Port。
- **输入 / 输出：** `{schemaVersion, store, owner}` → `{ commit, get }`。commit `{schemaVersion, source, idempotencyKey}` → frozen `UsageReceiptV1`。get `{schemaVersion, ref}` → frozen `UsageReceiptV1`。`source` 对齐 013-B 已冻键。
- **稳定错误：** 形状非法 = `MODEL_INPUT_INVALID`。013-B 失败原样 `MODEL_INPUT_INVALID`。013-D persist/get 失败原样。不得在本切片映射 `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-03-047`。测试注入 `createAtomicStoreKernel`。013-A / 013-B / 013-C / 013-D 回归。后继 terminal。不得当 ledger / settle 已通。
- **版本：** `1`。改 prepare-then-persist 顺序、加 settle / list、标 013 ready 为 breaking。

不得占用 `FX-ITEM-03-008` / `044` / `045` / `046`。

### CTR-ITEM-03-018 Availability classify（014-A）

`WO-ITEM-03-014-A` 只拥有纯 Domain `classifyModelAvailabilityV1`。不 probe、不 inspect、不读 Clock。

- **Surface：** `packages/sdk/src/model/extensions/availability/domain/availability.ts#classifyModelAvailabilityV1`。未装配，不从Model core或public导出。
- **输入 / 输出：** closed `{ outcome }` → frozen `{ state, reasonCode }`，映射 014 §4.4。
- **稳定错误：** 形状非法 = `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-03-010` Domain 行。后继 014 service。
- **版本：** `1`。probe / public list 进入本切片为 breaking。

### CTR-ITEM-03-019 Reasoning-effort domain（010-B）

`WO-ITEM-03-010-B` 已验收 `classifyModelReasoningEffortV1` 的五字面。不实现 adapter 求交或 dispatch。

- **Surface：** `packages/sdk/src/model/core/domain/reasoning-effort.ts#classifyModelReasoningEffortV1`，由`model/core/index.ts`named投影。无 public export。
- **输入 / 输出：** closed `{ effort }` → frozen `{ effort }`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-03-025`。后继 07-009 / 010-A。
- **版本：** `1`。adapter 求交 / 010 整页进入本切片为 breaking。

### CTR-ITEM-03-027 dispatch P0 method and authScheme（012-D）

`WO-ITEM-03-012-D` 交付 Domain `compileModelDispatchRouteAuthIntentV1` 与 Application `createModelDispatchRouteAuthPrepare`：已冻 `method=POST` 与 P0 `authScheme`，`providerEffect=0`。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/model/core/domain/dispatch-route-auth-intent.ts#compileModelDispatchRouteAuthIntentV1` 与 `packages/sdk/src/model/adapters/network-preparation/dispatch-route-auth-prepare.ts#createModelDispatchRouteAuthPrepare`。无 public export。
- **输入 / 输出：** `{schemaVersion,requestBodyDigest,routeKey,providerEffect:0}` → `{phase:"prepare",routeKey,method:"POST",authScheme,providerEffect:0}`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** 组合测试。后继 008 auth 编排 / 012-E。
- **版本：** `1`。origin / Host / execute / 012 整页进入本切片为 breaking。

### CTR-ITEM-03-028 dispatch P0 content-type（012-E）

`WO-ITEM-03-012-E` 交付 Domain `compileModelDispatchRouteHeaderIntentV1` 与 Application `createModelDispatchRouteHeaderPrepare`：已冻唯一 public header `content-type: application/json`，`providerEffect=0`。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/model/core/domain/dispatch-route-header-intent.ts#compileModelDispatchRouteHeaderIntentV1` 与 `packages/sdk/src/model/adapters/network-preparation/dispatch-route-header-prepare.ts#createModelDispatchRouteHeaderPrepare`。无 public export。
- **输入 / 输出：** `{schemaVersion,requestBodyDigest,routeKey,providerEffect:0}` → `{phase:"prepare",routeKey,method:"POST",authScheme,headerName:"content-type",headerValue:"application/json",providerEffect:0}`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** 组合测试。后继 012-F / 008 header 编排。
- **版本：** `1`。origin / Host / execute / 012 整页进入本切片为 breaking。

### CTR-ITEM-03-029 dispatch Host-owned P0 profileRef（012-F）

`WO-ITEM-03-012-F` 交付 Domain `compileModelDispatchRouteProfileIntentV1` 与 Application `createModelDispatchRouteProfilePrepare`：冻 Host-owned P0 origin/path 表，JS 只交不透明 `profileRef`，`providerEffect=0`。不调 Host / execute。不把 origin / path / digest 放进 JS 输出。compatible 保持 P0 unavailable。

- **Surface：** `packages/sdk/src/model/core/domain/dispatch-route-profile-intent.ts#compileModelDispatchRouteProfileIntentV1` 与 `packages/sdk/src/model/adapters/network-preparation/dispatch-route-profile-prepare.ts#createModelDispatchRouteProfilePrepare`。无 public export。
- **输入 / 输出：** `{schemaVersion,requestBodyDigest,routeKey,providerEffect:0}` → 012-E 七键 + `{profileRef:{kind:"model-network-route-profile",id:"mnrp:<routeKey>",revision:1}}`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** 组合测试。后继 012-H / 008 核验 `profileRef`。
- **版本：** `1`。origin 进入 JS 输出 / Host execute / 012 整页进入本切片为 breaking。

### CTR-ITEM-03-030 JS two-stage Host-prepare Port（012-H）

`WO-ITEM-03-012-H` 交付 `createModelNetworkHostPrepare`：用两阶段 `prepare` + 不可达 `execute` 替换一阶段 `dispatch()`，`providerEffect=0`。不调 Host / 发网。不把 origin / path / digest 放进 JS 输出。

- **Surface：** `packages/sdk/src/model/adapters/network-preparation/host-prepare.ts#createModelNetworkHostPrepare`；Port声明由`packages/sdk/src/model/core/ports/model-network-preparation.ts#ModelNetworkPreparationPort`唯一拥有。无 public export。
- **输入 / 输出：** 四键 prepare → 012-F 值；execute 任意 → `MODEL_INPUT_INVALID`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** 组合测试。后继 008-DOCK / 010-F。
- **版本：** `1`。execute 三态 / Host 发网 / origin 进入 JS / 012 整页进入本切片为 breaking。

### CTR-ITEM-03-031 existing-attempt two-stage prepare（010-F）

`WO-ITEM-03-010-F` 已验收 Application `createPreparedAttemptNetworkHostPrepare`：010-E 后再 012-H，`providerEffect=0`。不调 Host / 发网。`execute` 不可达。已关闭 `BLOCK-03-010-07` prepare 消费半边。

- **Surface：** `packages/sdk/src/model/adapters/network-preparation/prepared-attempt-network-host-prepare.ts#createPreparedAttemptNetworkHostPrepare`。无 public export。
- **输入 / 输出：** `{intent,request,routeKey}` → `{request,requestBodyDigest,profileRef,providerEffect:0}`；execute 任意 → `MODEL_INPUT_INVALID`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** 组合测试。后继 [`WO-ITEM-05-008-SPLICE`](../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SPLICE.md) 与 [`WO-ITEM-03-010-G`](./work-orders/WO-ITEM-03-010-G.md) 已 `done`。不要冻 Host execute。
- **版本：** `1`。execute 三态 / origin 进入 JS / 010 整页进入本切片为 breaking。

### CTR-ITEM-03-032 existing-attempt intent + official prepare（010-G）

`WO-ITEM-03-010-G` 已验收 Application `createPreparedAttemptIntentNetworkPrepare`：010-D 后再整把 010-F，`providerEffect=0`。不调 Host / 发网。`execute` 不可达。已关闭 010 `runPreparedAttempt` prepare 收口半边。

- **Surface：** `packages/sdk/src/model/adapters/network-preparation/prepared-attempt-intent-network-prepare.ts#createPreparedAttemptIntentNetworkPrepare`。无 public export。
- **输入 / 输出：** 十键 → `{intent,request,requestBodyDigest,profileRef,providerEffect:0}`；execute 任意 → `MODEL_INPUT_INVALID`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** 组合测试。后继 [`WO-ITEM-05-008-FUSE`](../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-FUSE.md) 与 [`WO-ITEM-03-010-I`](./work-orders/WO-ITEM-03-010-I.md) 已 `done`。不要冻 Host execute。
- **版本：** `1`。execute 三态 / origin 进入 JS / 010 整页进入本切片为 breaking。

### CTR-ITEM-03-033 existing-attempt official profile projection（010-I）

`WO-ITEM-03-010-I` 已验收 Application `createPreparedAttemptIntentProfilePrepare`：010-G 后再外层 012-H，交出 004-AN 已验收的 `profile` 七键，`providerEffect=0`。不调 Host / 发网。`execute` 不可达。字母跳过 `010-H`。已关闭官方 010 Port 的 012-E 闭集投影半边。

- **Surface：** `packages/sdk/src/model/adapters/network-preparation/prepared-attempt-intent-profile-prepare.ts#createPreparedAttemptIntentProfilePrepare`。无 public export。
- **输入 / 输出：** 十键 → `{intent,request,requestBodyDigest,profileRef,profile,providerEffect:0}`；execute 任意 → `MODEL_INPUT_INVALID`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** 组合测试。后继 [`WO-ITEM-05-008-WELD`](../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-WELD.md)、[`WO-ITEM-05-008-SEIZE`](../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SEIZE.md)、[`WO-ITEM-05-008-BELAY`](../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-BELAY.md) 与 [`WO-ITEM-05-008-ATTEST`](../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-ATTEST.md) 已 `done`。[`WO-ITEM-03-010-J`](./work-orders/WO-ITEM-03-010-J.md) 已 `done`。不要冻 Host execute / 004-AO。
- **版本：** `1`。execute 三态 / origin 进入 JS / 010 整页进入本切片为 breaking。

### CTR-ITEM-03-034 existing-attempt official execute-intent compile（010-J）

`WO-ITEM-03-010-J` 已验收 Domain `compilePreparedAttemptExecuteIntentV1`：只编译 execute-intent 闭集，输入必须是 ATTEST 已冻的 digest + `profile` 七键。不调 Host / 发网。无 `execute()`。不 persist `profileRef`。已关闭 `BLOCK-05-008-05` / 010 `runPreparedAttempt` 的 execute-intent 编译半边。

- **Surface：** `packages/sdk/src/model/core/domain/prepared-attempt-execute-intent.ts#compilePreparedAttemptExecuteIntentV1`。无 public export。
- **输入 / 输出：** digest + profile 七键 → existing-attempt execute-intent；digest 与七键原样透传。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused 测试。后继 [`WO-ITEM-03-010-K`](./work-orders/WO-ITEM-03-010-K.md) 已 `done`。不要冻 Host execute / 004-AO / 004-AP。
- **版本：** `1`。execute 三态 / origin 进入 JS / persist `profileRef` / 010 整页进入本切片为 breaking。

### CTR-ITEM-03-035 existing-attempt execute-intent bind timeouts and refs（010-K）

`WO-ITEM-03-010-K` 已验收 Domain `compilePreparedAttemptExecuteIntentBoundV1`：010-C 后再 010-J，交出 execute-intent + 两 ref + 三 timeout。不调 Host / 发网。无 `execute()`。不 persist。已关闭 `BLOCK-05-008-05` / 010 `runPreparedAttempt` 的 execute-intent 绑定 timeout 三界与 existing-attempt 身份半边。

- **Surface：** `packages/sdk/src/model/core/domain/prepared-attempt-execute-intent-bound.ts#compilePreparedAttemptExecuteIntentBoundV1`。无 public export。
- **输入 / 输出：** 010-J 形 + 两 ref + 三 timeout → execute-intent 闭集加绑定键。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused 测试。后继 [`WO-ITEM-04-004-AP`](../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AP.md) 已 `done`。不要冻 Host execute / 004-AO。
- **版本：** `1`。execute 三态 / persist / origin 进入 JS / 010 整页进入本切片为 breaking。

### CTR-ITEM-03-036 JS Host-inspect Port（012-I）

`WO-ITEM-03-012-I` 已验收 `createModelNetworkHostInspect`：012-H prepare/execute + `inspect`。inspect 只投影脚本化 native `ModelDispatchInspectionV1`，永不重发。execute 仍不可达。不发明 digest。已关闭 `BLOCK-03-012-01` JS inspect 投影半边。

- **Surface：** `packages/sdk/src/model/adapters/network-preparation/host-inspect.ts#createModelNetworkHostInspect`；Port声明在`model/core/ports/model-network-preparation.ts`。无 public export。
- **输入 / 输出：** `{profilePrepare, inspectNative}` → `{prepare, execute, inspect}`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-03-028`。012-H 回归。不要冻 012 整页。
- **版本：** `1`。Host execute / 012 整页进入本切片为 breaking。

### CTR-ITEM-03-037 JS Host-cancel Port（012-J）

`WO-ITEM-03-012-J` 已验收 `createModelNetworkHostCancel`：012-I prepare/execute/inspect + `cancel`。cancel 只投影脚本化 native `ModelDispatchCancelReceiptV1`，永不重发。execute 仍不可达。不发明 digest。已关闭 `BLOCK-03-012-01` JS cancel 投影半边。

- **Surface：** `packages/sdk/src/model/adapters/network-preparation/host-cancel.ts#createModelNetworkHostCancel`；Port声明在`model/core/ports/model-network-preparation.ts`。无 public export。
- **输入 / 输出：** `{profilePrepare, inspectNative, cancelNative}` → `{prepare, execute, inspect, cancel}`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-03-029`。012-I / 012-H 回归。不要冻 012 整页。
- **版本：** `1`。Host execute / Host cancel / 012 整页进入本切片为 breaking。

### CTR-ITEM-03-038 networkRequestDigest 公式（012-K）

`WO-ITEM-03-012-K` 已验收 Domain `computeNetworkRequestDigestV1`：按 012.md §4.3 已写死 tag `prologue-model-network-request-v1\0` 与 FRAME 链复算 `networkRequestDigest`。不消费 token。不发网。不发明第二套 tag。已关闭 `BLOCK-03-012-06` 公式半边。

- **Surface：** `packages/sdk/src/model/core/domain/network-request-digest.ts#computeNetworkRequestDigestV1`。无 public export。
- **输入 / 输出：** 14 键闭集 → `{schemaVersion:1,networkRequestDigest}`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-03-030`。010-C 回归。不要冻 012 整页。
- **版本：** `1`。改 tag / FRAME 序 / Host consume / 012 整页进入本切片为 breaking。

### CTR-ITEM-03-039 guardDigest 公式（012-L）

`WO-ITEM-03-012-L` 已验收 Domain `computeModelNetworkGuardDigestV1`：按 012.md §4.3 已写死 tag `prologue-model-network-guard-v1\0` 与 FRAME 链复算 `guardDigest`。`targetFingerprint` / `hostCapabilityDigest` 原样绑定。不消费 token。不发网。不发明第二套 tag。已关闭 `BLOCK-03-012-06` guardDigest 公式半边。

- **Surface：** `packages/sdk/src/model/core/domain/network-guard-digest.ts#computeModelNetworkGuardDigestV1`。无 public export。
- **输入 / 输出：** 10 键闭集 → `{schemaVersion:1,guardDigest}`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-03-031`。012-K 回归。不要冻 012 整页。
- **版本：** `1`。改 tag / FRAME 序 / 发明 targetFingerprint / Host consume / 012 整页进入本切片为 breaking。

### CTR-ITEM-03-040 dispatchFingerprint 公式（012-M）

`WO-ITEM-03-012-M` 已验收 Domain `computeModelNetworkDispatchFingerprintV1`：按 012.md §4.3 已写死 tag `prologue-model-network-dispatch-v1\0` 与 FRAME 链复算 `dispatchFingerprint`。`dispatchFenceRef` 只校验 ExactRef 形。不实现 fence 产品。不发网。已关闭 `BLOCK-03-012-07` dispatchFingerprint 公式半边。

- **Surface：** `packages/sdk/src/model/core/domain/network-dispatch-fingerprint.ts#computeModelNetworkDispatchFingerprintV1`。无 public export。
- **输入 / 输出：** 5 键闭集 → `{schemaVersion:1,dispatchFingerprint}`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-03-032`。012-L 回归。不要冻 012 整页。
- **版本：** `1`。改 tag / FRAME 序 / fence 产品 / Host execute / 012 整页进入本切片为 breaking。

### CTR-ITEM-03-041 preparationReceiptDigest 公式（012-N）

`WO-ITEM-03-012-N` 已验收 Domain `computeModelNetworkPreparationReceiptDigestV1`：按 012.md §4.3 已写死 tag `prologue-model-network-preparation-receipt-v1\0`，对 preparation 闭集去掉 `receiptDigest` 做一次 house canonical + FRAME。不消费 token。不发网。已关闭 `BLOCK-03-012-06` preparationReceiptDigest 公式半边。

- **Surface：** `packages/sdk/src/model/core/domain/network-preparation-receipt-digest.ts#computeModelNetworkPreparationReceiptDigestV1`。无 public export。
- **输入 / 输出：** 17 键闭集 → `{schemaVersion:1,receiptDigest}`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-03-033`。012-M 回归。不要冻 012 整页。
- **版本：** `1`。改 tag / 键序 / Host consume / 012 整页进入本切片为 breaking。

### CTR-ITEM-03-042 prepare 三 digest 组合（012-O）

`WO-ITEM-03-012-O` 已验收 Domain `computeModelNetworkPreparationDigestsV1`：012-K → 012-L → 012-N，一次交出三 digest。不消费 token。不发网。不发明 tag。已关闭 `BLOCK-03-012-06` prepare 三 digest 收口半边。

- **Surface：** `packages/sdk/src/model/core/domain/network-preparation-digests.ts#computeModelNetworkPreparationDigestsV1`。无 public export。
- **输入 / 输出：** 22 键闭集 → `{schemaVersion:1,networkRequestDigest,guardDigest,receiptDigest}`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-03-034`。012-N/L/K 回归。不要冻 012 整页。
- **版本：** `1`。Host consume / execute / 012 整页进入本切片为 breaking。

### CTR-ITEM-03-043 Host-private model-network prepare 表（012-P）

`WO-ITEM-03-012-P` 已验收 Host-private `ModelNetworkState` + `HostState.model_network` + handshake `bind_transport` + private `assert_prepared`。不登记 JS command。34/11 不变。`execute` 不可达。零 HTTP。已关闭 `BLOCK-03-012-03` Host-private prepare 表半边。

- **Surface：** `crates/prologue-host-tauri/src/model_network.rs#ModelNetworkState` 与 `HostState.model_network`。无 public JS export。无 Tauri command。
- **输入 / 输出：** 七键 prepare / 两键 inspect / 九键 snapshot。assert 无 IPC。
- **稳定错误：** `MODEL_INPUT_INVALID`、`MODEL_NETWORK_IDEMPOTENCY_CONFLICT`、`MODEL_NETWORK_NOT_FOUND`、`MODEL_NETWORK_AUTHORITY_INVALID`、`MODEL_NETWORK_UNAVAILABLE`、`MODEL_NETWORK_MISMATCH`。
- **Mock / 消费方：** focused `FX-ITEM-03-035` + Rust 表测试。Mock 不能证明 ACL 或发网。JS command 接线由 [`WO-ITEM-03-012-S`](./work-orders/WO-ITEM-03-012-S.md) 领取，不得由本页预领。
- **版本：** `1`。改 34/11 / 加 JS command / 发网 / execute 可达 / 012 整页进入本切片为 breaking。

### CTR-ITEM-03-044 Host-private revoke prepared 行（012-Q）

`WO-ITEM-03-012-Q` 交付 Host-private `ModelNetworkState.revoke`：三键把 `prepared` 推成 `revoked`。inspect 仍两键，可读 revoked。`assert_prepared` 遇 revoked 在 mismatch 前返回 `MODEL_NETWORK_REVOKED`。不登记 JS command。34/11 不变。`execute` 不可达。零 HTTP。已关闭 `BLOCK-03-012-01` Host-private cancel-prepared（revoke prepared 行）半边。after-dispatch Host cancel / 真实三态 / ledger 仍开。

- **Surface：** `crates/prologue-host-tauri/src/model_network.rs#ModelNetworkState.revoke`。无 public JS export。无 Tauri command。
- **输入 / 输出：** 三键 revoke `{schemaVersion,ref,idempotencyKey}` → 九键 snapshot（`status=revoked`）。inspect 两键可读 revoked。assert 无 IPC。
- **稳定错误：** `MODEL_INPUT_INVALID`、`MODEL_NETWORK_IDEMPOTENCY_CONFLICT`、`MODEL_NETWORK_NOT_FOUND`、`MODEL_NETWORK_AUTHORITY_INVALID`、`MODEL_NETWORK_UNAVAILABLE`、`MODEL_NETWORK_MISMATCH`、`MODEL_NETWORK_REVOKED`。
- **Mock / 消费方：** focused `FX-ITEM-03-036` + 既有 `item_03_model_network` / `FX-ITEM-03-035` 回归。Mock 不能证明 ACL 或发网。JS command 接线由 [`WO-ITEM-03-012-S`](./work-orders/WO-ITEM-03-012-S.md) 领取。after-dispatch cancel 不得由本页预领。
- **版本：** `1`。改 34/11 / 加 JS command / 发网 / execute 可达 / 发明 after-dispatch 状态 / 012 整页进入本切片为 breaking。

### CTR-ITEM-03-045 JS command 产品接线（012-S）

`WO-ITEM-03-012-S` 已领取并实现 02-018 §4.3：`createTauriModelNetworkHostPort` + 四 typed command + `HostState.model_network`。prepare/inspect/cancel 到达已验收 012-P/Q 表。`execute` command 1:1 登记；当时任意输入 `MODEL_INPUT_INVALID`。handshake bind 已存在，不改 bind 语义。012-S 当时拓扑 **42/13**。**13-004 后当前 accepted 为 44/14**。不解 012 整页。不得改 012-H 产品语义。execute 任意恒拒已由 [`012-T`](./work-orders/WO-ITEM-03-012-T.md) 收窄，见 CTR-ITEM-03-046。

- **Surface：** `ModelNetworkHostPort` + `createTauriModelNetworkHostPort` + 四 Tauri command + `HostState.model_network`。无 public export。无 `PrologueHost` field。
- **输入 / 输出：** prepare=012-P 七键 → 九键 snapshot；inspect=两键 → 九键；cancel=012-Q 三键 → 九键 `status=revoked`；execute=任意 → `MODEL_INPUT_INVALID`。JS 无 origin/path。
- **稳定错误：** `MODEL_INPUT_INVALID`、`MODEL_NETWORK_IDEMPOTENCY_CONFLICT`、`MODEL_NETWORK_NOT_FOUND`、`MODEL_NETWORK_AUTHORITY_INVALID`、`MODEL_NETWORK_UNAVAILABLE`、`MODEL_NETWORK_MISMATCH`、`MODEL_NETWORK_REVOKED` + existing `HOST_*`。
- **Mock / 消费方：** focused `FX-ITEM-03-037` + plugin 当时 42/13。Mock 不能证明 ACL 或发网。012-04/08 不得把本页当 execute 已通。
- **版本：** `1`。第五 command / Host field / 改 default16 / 发网 / execute 可达外呼 / 012 整页进入本切片为 breaking。本切片 accepted 当时拓扑是 42/13；当前 accepted 为 44/14。

### CTR-ITEM-03-046 fail-closed HTTP/TLS client（012-T）

`WO-ITEM-03-012-T` 已交付 02-022 crate 登记：`http` + `rustls` 直接依赖 + fail-closed client。Tauri factory `execute` 当时六键 decode 后 `assert_prepared`，再 `MODEL_NETWORK_SEND_CLOSED`。invoke 可达 handler。mint/行不变。request byte=0。不解 consume / 三态 / live send。不得改 012-H 产品语义。合法输入已由 [`012-U`](./work-orders/WO-ITEM-03-012-U.md) 收窄为七键，见 CTR-ITEM-03-047；六键现为 `MODEL_INPUT_INVALID` invoke=0。

- **Surface：** `ModelNetworkState.refuse_request_bytes` + factory `execute` + `http`/`rustls` 直接依赖。无 public export。无 `PrologueHost` field。
- **输入 / 输出：** 012-T 当时六键 → `MODEL_NETWORK_SEND_CLOSED`。012-U 后六键 invoke=0。形错 invoke=0。JS 无 origin/path。
- **稳定错误：** 012-S 七码 + `MODEL_NETWORK_SEND_CLOSED` + existing `HOST_*`。
- **Mock / 消费方：** focused `FX-ITEM-03-038`。Mock 不能证明 ACL 或外网。不得把本页当可 send。
- **版本：** `1`。live I/O / 三态 / 写 P/Q 为 `dispatching_ambiguous` / 012 整页进入本切片为 breaking。

### CTR-ITEM-03-047 execute 接到 durable claimed（012-U）

`WO-ITEM-03-012-U` 已交付 execute 七键 + Host `claim_dispatch` + 仍 `MODEL_NETWORK_SEND_CLOSED`。合法输入已由 [`012-V`](./work-orders/WO-ITEM-03-012-V.md) 收窄为八键，见 CTR-ITEM-03-048；七键现为 `MODEL_INPUT_INVALID` invoke=0。P/Q 仍 `prepared|revoked`。不解 live send / 012 整页。不得改 012-H 产品语义。本切片未改拓扑；当前 accepted 为 44/14。

- **Surface：** 七键 execute + `prologue_storage::model_network_dispatch::{claim_dispatch,inspect_dispatch,DispatchClaim}`。无 public export。无新 command。
- **输入 / 输出：** 012-U 当时七键 + prepared → `SEND_CLOSED` 且 durable `claimed`。012-V 后七键 invoke=0。六键 / 形错 invoke=0。同 attempt 异 fingerprint → `MODEL_NETWORK_IDEMPOTENCY_CONFLICT`。缺行 / revoked / mismatch 用 012-P/Q 码且不写 claim。
- **稳定错误：** 012-T 码 + `MODEL_NETWORK_IDEMPOTENCY_CONFLICT`。StorageError：`IdempotencyConflict` → `MODEL_NETWORK_IDEMPOTENCY_CONFLICT`；`OptionsInvalid` → `MODEL_INPUT_INVALID`；其它 durable 失败 → `MODEL_NETWORK_UNAVAILABLE`。不发三态。
- **Mock / 消费方：** focused `FX-ITEM-03-039` + 012-T 回归。不得当 consume / send 已通。
- **版本：** `1`。consume / 写 `dispatching_ambiguous` / live send / 标 012 ready 为 breaking。合法输入已由 012-V 收窄为八键。

### CTR-ITEM-03-048 execute 接到 consume + dispatching_ambiguous（012-V）

`WO-ITEM-03-012-V` 已交付 execute 八键 + `claim_dispatch` + `promote_dispatch_ambiguous` + 仍 `MODEL_NETWORK_SEND_CLOSED`。合法八键 + prepared + matching token：invoke=1 → `authority_for` → decode → `assert_prepared` → `claim_dispatch` → `promote_dispatch_ambiguous`（`request_digest=networkRequestDigest`，`now` 来自 HostClock）→ `SEND_CLOSED`。token `consumed=1`。0 request byte。P/Q 仍 `prepared|revoked`。不解 live send / streaming / 012 整页。不得改 012-H 产品语义。本切片未改拓扑；当前 accepted 为 44/14。

- **Surface：** 八键 execute + `prologue_storage::model_network_dispatch::{claim_dispatch,promote_dispatch_ambiguous,inspect_dispatch}`。无 public export。无新 command。
- **输入 / 输出：** `schemaVersion, attemptRef, ref, networkRequestDigest, guardDigest, receiptDigest, dispatchFingerprint, useTokenRef` + prepared + matching token → `SEND_CLOSED` 且 durable `dispatching_ambiguous`。七键 / 六键 / `{schemaVersion:1}` invoke=0。同八键 replay 不再二次 consume。错 token / 过期 = `MODEL_INPUT_INVALID`（`KEY_NOT_FOUND` / `NotFound`），行仍 `claimed`（若 claim 已成功），token 未烧。同 attempt 异 fingerprint → `MODEL_NETWORK_IDEMPOTENCY_CONFLICT`。
- **稳定错误：** 012-U 码。consume 失败=`MODEL_INPUT_INVALID`。`IdempotencyConflict` → `MODEL_NETWORK_IDEMPOTENCY_CONFLICT`；`OptionsInvalid` / `KEY_NOT_FOUND` / `NotFound` → `MODEL_INPUT_INVALID`；其它 durable 失败 → `MODEL_NETWORK_UNAVAILABLE`。clock 失败 = `CLOCK_UNSAFE`，不进 promote。不发三态 JS 值。
- **Mock / 消费方：** focused `FX-ITEM-03-040` + 012-U/T 回归。不得当 live send 已通。
- **版本：** `1`。live send / 写 streaming / 标 012 ready 为 breaking。

### CTR-ITEM-03-049 Host IP hard-deny 分类（012-W）

`WO-ITEM-03-012-W` 已交付 Host-private `classify_network_address`。只吃 4 或 16 字节 octet 数组。IPv4-mapped 先抽出 v4 再按 v4 规则。十个 deny class 先匹配先赢：`metadata | unspecified | loopback | private | link_local | carrier_nat | multicast | documentation | benchmark | reserved`。其余 `Public`。其它长度 `MODEL_INPUT_INVALID`。无 JS。无新 command。不解 DNS / connect / send。不得改 012-H / 012-V 产品语义。本切片未改拓扑；当前 accepted 为 44/14。

- **Surface：** Host-private `crates/prologue-host-tauri/src/network_address.rs#classify_network_address`。无 public export。无新 command。
- **输入 / 输出：** 4 或 16 字节 → `Public` | `Denied(class)`。其它长度 → `MODEL_INPUT_INVALID`。
- **稳定错误：** 仅 `MODEL_INPUT_INVALID`。本页不发 `SEND_CLOSED` / 三态。
- **Mock / 消费方：** focused `FX-ITEM-03-041`。后继 fake resolver / 012 execute。不得当 live DNS 已通。
- **版本：** `1`。改 range / class 名 / 把 execute 发网 / 标 012 ready 为 breaking。

### CTR-ITEM-03-050 Host-private P0 route profile 表（012-X）

`WO-ITEM-03-012-X` 已交付 Host-private `lookup_route_profile`。两行 P0 routeKey → origin/path/method/auth/extra/redirect 字面。`openai-compatible.chat-completions.v1` 与其它字符串 `MODEL_INPUT_INVALID`。无 JS。无新 command。不查 DNS / 不装配 Authorization / 不接线 execute / 不发网。不得改 012-H / 012-V / 012-W 产品语义。本切片未改拓扑；当前 accepted 为 44/14。

- **Surface：** Host-private `crates/prologue-host-tauri/src/route_profile.rs#lookup_route_profile`。无 public export。无新 command。
- **输入 / 输出：** `openai.chat-completions.v1` / `anthropic.messages.v1` → 表内字面；`profile_id` 恒 `mnrp:<routeKey>`；`redirect_policy` 恒 `deny`。其它 → `MODEL_INPUT_INVALID`。
- **稳定错误：** 仅 `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** crate fixture `FX-ITEM-03-042`。后继 fake resolver。不得当 DNS/send 已通。
- **版本：** `1`。origin 进 JS / 改两行字面 / execute 发网 / 标 012 ready 为 breaking。

### CTR-ITEM-03-051 Host-private planted resolver（012-Y）

`WO-ITEM-03-012-Y` 已交付 Host-private `origin_host` + `PlantedResolver`。先 `lookup_route_profile` 再从 origin 抽 host。两 P0 host：`api.openai.com` / `api.anthropic.com`。种植全 Public → 原序 octet。空 / 任一 Denied / 混合 → `MODEL_NETWORK_TARGET_DENIED`。非法 routeKey / 非法 origin 形 / 非法 octet 长度 → `MODEL_INPUT_INVALID`。无 JS。无新 command。不查 live DNS / 不接线 execute / 不发网。不得改 012-H / 012-V / 012-W / 012-X 产品语义。本切片未改拓扑；当前 accepted 为 44/14。

- **Surface：** Host-private `crates/prologue-host-tauri/src/planted_resolver.rs#origin_host` 与 `PlantedResolver`。无 public export。无新 command。
- **输入 / 输出：** `openai.chat-completions.v1` → `api.openai.com`；`anthropic.messages.v1` → `api.anthropic.com`。种植全 Public → 原序 octet。空 / 任一 Denied / 混合 → `MODEL_NETWORK_TARGET_DENIED`。非法 routeKey / 非法 origin 形 / 非法 octet 长度 → `MODEL_INPUT_INVALID`。
- **稳定错误：** `MODEL_INPUT_INVALID` | `MODEL_NETWORK_TARGET_DENIED`。
- **Mock / 消费方：** crate fixture `FX-ITEM-03-043`。后继 execute 接线。不得当 live DNS/send 已通。
- **版本：** `1`。改 host 抽取 / 改 empty-mixed 语义 / 调用 getaddrinfo / execute 发网 / 标 012 ready 为 breaking。

### CTR-ITEM-03-061 父页 live send + Channel frames

`WO-ITEM-03-012` 已交付 remaining send 产品。02-030 Channel `value` 归本 CTR（**不是** P1 usage query `CTR-ITEM-03-012`）。same-command `model_network_execute_v1`：十九键 payload + invoke sibling `frames`（02-030 Tauri 2.11 Channel）。`assert_active`（lease/policy `{kind:"network",operation:"connect"}`/fence）在 **DNS 前** 及每个 connect/write 前。测试 planted DNS（012-Y）。012-W 分类。fake write 后 Channel 帧。合法十九键不再 `SEND_CLOSED`。无第五 command。拓扑 **44/14**。012-H 脚本化 execute 仍不可达。不得把 12-005 / 04-011 / 05-008 / 03-010 标 ready。

- **Surface：** `createTauriModelNetworkHostPort().execute` 三态 + Channel `value`；Host `model_network.rs` send；additive `open_consumed_provider_auth`。无 public export。无 `PrologueHost` field。
- **输入 / 输出：** 十九键见父页 §0.7.2。八键 invoke=0。合法 + planted Public → 开结果 `dispatched`（execute `value` 无 body）+ Channel `value` `{schemaVersion,dispatchReceiptRef,sequence,frame}`。`dispatchReceiptRef.id="mndisp:"+attempt_id`。body frame `1..65536`；累计 `8388608`。缺 `frames` 在 DNS 前 fail-closed。`known_not_dispatched`：零 send，仍 drop Channel。
- **稳定错误：** 012-V 码 + `MODEL_NETWORK_TARGET_DENIED` + `SANDBOX_LEASE_*` / `SANDBOX_ASSERT_MISMATCH` + `NETWORK_DENIED` / `NETWORK_ENFORCEMENT_UNAVAILABLE` 投影 + `MODEL_NETWORK_TIMEOUT` / `MODEL_NETWORK_CANCELLED` + existing `HOST_*`。合法十九键不再 `SEND_CLOSED`。raw DNS/TLS/Authorization 不进 error。
- **Mock / 消费方：** `FX-ITEM-03-053`（24 case）。Mock 不能证明 ACL / 外网 / Keychain。after-dispatch cancel inspect-wins（02-030 drop + `model_network_cancel_v1`）。
- **版本：** `1`。第五 command / plugin event / 把 Channel 塞进 payload / 标 12-005 ready / 占用 `FX-ITEM-03-022` 为 breaking。

2026-08-23 leftover（已关）：02-030 已关 ITEM-02 Channel 半边。父页现 `ready/ready`。`FX-ITEM-03-022` 仍归 ACT-019。不得 `012-Z`。不得第五 command。`osAdapter="none"`。

### CTR-ITEM-03-026 dispatch P0 routeKey（012-C）

`WO-ITEM-03-012-C` 交付 Domain `compileModelDispatchRouteIntentV1` 与 Application `createModelDispatchRoutePrepare`：已冻结 P0 `routeKey` 闭集，`providerEffect=0`。不调 Host / execute。不发明 origin / digest。

- **Surface：** `packages/sdk/src/model/core/domain/dispatch-route-intent.ts#compileModelDispatchRouteIntentV1` 与 `packages/sdk/src/model/adapters/network-preparation/dispatch-route-prepare.ts#createModelDispatchRoutePrepare`。无 public export。
- **输入 / 输出：** `{schemaVersion,requestBodyDigest,routeKey,providerEffect:0}` → `{phase:"prepare",routeKey,providerEffect:0}`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** 组合测试。后继 008-ROUTE。
- **版本：** `1`。origin / Host / execute / 012 整页进入本切片为 breaking。

### CTR-ITEM-03-025 dispatch prepare Port（012-B）

`WO-ITEM-03-012-B` 交付 Application `createModelDispatchPrepare`：注入 012-A compile，`providerEffect=0`。不调 Host / execute。

- **Surface：** `packages/sdk/src/model/adapters/network-preparation/dispatch-prepare.ts#createModelDispatchPrepare`。无 public export。
- **输入 / 输出：** `{schemaVersion,requestBodyDigest,providerEffect:0}` → `{phase:"prepare",providerEffect:0}`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** 组合测试。后继 008-HOOK。
- **版本：** `1`。调用 execute / Host / 012 整页进入本切片为 breaking。

### CTR-ITEM-03-024 dispatch prepare intent（012-A）

`WO-ITEM-03-012-A` 交付 Domain `compileModelDispatchPrepareIntentV1`：prepare 阶段闭集 intent，`providerEffect=0`。不调 Host / execute。

- **Surface：** `packages/sdk/src/model/core/domain/dispatch-prepare-intent.ts#compileModelDispatchPrepareIntentV1`。无 public export。
- **输入 / 输出：** `{schemaVersion,requestBodyDigest,providerEffect:0}` → `{phase:"prepare",providerEffect:0}`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused。后继 008-PREP / 012-B。
- **版本：** `1`。调用 execute / Host / 012 整页进入本切片为 breaking。

### CTR-ITEM-03-023 existing-attempt adapter.prepare（010-E）

`WO-ITEM-03-010-E` 交付 Application `createPreparedAttemptRequestPrepare`：注入 adapter.prepare，Provider effect=0。不调 Host / execute。

- **Surface：** `packages/sdk/src/model/adapters/network-preparation/prepared-attempt-request-prepare.ts#createPreparedAttemptRequestPrepare`。无 public export。
- **输入 / 输出：** `{intent,request}` → `{request,requestBodyDigest,providerEffect:0}`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** 组合测试。后继 008-WIRE / 012 prepare。
- **版本：** `1`。调用 execute / Host / 010 整页进入本切片为 breaking。

### CTR-ITEM-03-022 existing-attempt ModelCall intent（010-D）

`WO-ITEM-03-010-D` 交付 Domain `compilePreparedAttemptModelCallIntentV1`：existing Attempt 闭集 intent，新 Operation/Attempt 计数恒 0。不调 transport。

- **Surface：** `packages/sdk/src/model/core/domain/prepared-attempt-model-call.ts#compilePreparedAttemptModelCallIntentV1`。无 public export。
- **输入 / 输出：** 八键 → `{schemaVersion:1,disposition:"existing_attempt",newOperationCount:0,newAttemptCount:0}`。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused。后继 010-E / 008 编排。
- **版本：** `1`。调用 execute / 010 整页进入本切片为 breaking。

### CTR-ITEM-03-021 Model message intent codec（009-D）

`WO-ITEM-03-009-D` 交付 Domain `compileModelInputIntentV1` / `parseModelInputIntentV1`：009-A messages → durable JSON + codec fingerprint。不调用 `bindForUse`。

- **Surface：** `packages/sdk/src/model/core/domain/model-input-intent.ts#compileModelInputIntentV1` / `parseModelInputIntentV1`，由`model/core/index.ts`named投影。无 public export。
- **输入 / 输出：** compile `{schemaVersion,messages}` → compiled intent；parse `{source,expectedMessageIntentFingerprint}` → 同一 compiled intent。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-03-027`。后继 05 parse。
- **版本：** `1`。session 进入 codec fingerprint / bindForUse / 009 整页进入本切片为 breaking。

### CTR-ITEM-03-020 Model-call-timeouts domain（010-C）

`WO-ITEM-03-010-C` 已验收 `classifyModelCallTimeoutsV1` 的三整数界。不实现 Clock、Host 计时或 010 整页。

- **Surface：** `packages/sdk/src/model/core/domain/timeouts.ts#classifyModelCallTimeoutsV1`，由`model/core/index.ts`named投影。无 public export。
- **输入 / 输出：** closed `{ connectMs, idleMs, totalMs }` → frozen 同形。
- **稳定错误：** `MODEL_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-03-026`。后继 010 / 012。
- **版本：** `1`。Clock / 010 整页进入本切片为 breaking。

`ModelMessageInputPartV1`与`ModelMessageInputV1`是accepted public-shaped untrusted declaration schema 1。语义owner仍为ITEM-03；唯一物理source是`packages/sdk/src/kernel/model-input.ts`。Source始终精确named export三个type且不修改package root/subpath，最终public package投影仍归WO-ITEM-03-019。ITEM-05 `prompt-builder.ts`与Product Function只能direct type-import kernel owner；不得重声明alias、复制union/grammar、保留旧path shim或import resolved/resource-binding metadata。

Credential与Model Admin的application依赖只允许经同域Ports：`CredentialAdminRegistration`唯一声明owner为`model/core/ports/credential-admin.ts`，并只暴露Model-owned semantic `create/update/delete/get`四方法；generic raw Admin `create/update/delete/get/list`五方法只属于`model/adapters/credential-admin-registration.ts`与testing conformance seam。current `ModelCatalogAdminPort`唯一声明owner为`model/core/ports/model-admin.ts`，`model/adapters/model-catalog-admin-registration.ts`组合现有Admin primitives并把raw Admin/Runtime结果映射为Model-owned DTO/error，core application只消费该Port。Domain/core不得导入composition、Host或Admin。Credential secret-bearing command与copy/validate/zeroize逻辑归Application，并从`CredentialHostPort.writeSecret`参数派生ITEM-02 accepted `SecretIngress` identity；Model service/list page projection归core Application并从Model Admin Port list返回值派生，不建立第二page owner。

Canonical Model与Provider adapter只允许从accepted `kernel/contract-schema.ts`消费共享schema declarations；ITEM-05 compiler仍是schema语义与runtime唯一owner。Model不得从Function Domain绕行import，也不得复算第二schema fingerprint。

Declaration在类型层冻结四个role的part vocabulary：system只含text，user只含text/resource exact ref，assistant只含text/tool call，tool只含至少有text或resourceRef之一的tool result；resource input除discriminant `kind: "resource"`与exact ref外，没有`mediaType|inputKind|byteLength|contentDigest|bytes|path|base64|url` authority。TypeScript structural assignability不是untrusted runtime validator：plain closed own-data graph、non-empty/bounds、Tool call/result时序、strict arguments JSON、detached copy、resource resolve/guard、canonical bytes/error仍归WO-ITEM-03-009，不能因declaration accepted而提前声称ModelCall可执行。

现有`CanonicalModelPart/CanonicalModelMessage`不再是`ModelCallStartInput.messages`的public input owner。Runtime resolved schema由`WO-ITEM-03-009`拥有，当前唯一声明在`packages/sdk/src/model/core/domain/resolved-model-input.ts`：`ResolvedModelInputV1`携带 resolved messages、`ModelInputResourceBindingV1[]`、`batchGuardDigest`、`messageIntentFingerprint`（Port 调用前）与`messagesFingerprint`；Application与consumer Port当前分别位于`model/core/application/resolve-model-input.ts`和`model/core/ports/result-resource-model-input.ts`，均由`model/core/index.ts`named投影。kernel 三 type 保持 runtime-zero，不得并入 resolved/runtime。ITEM-03 same-domain consumer Port 必须与 accepted `packages/sdk/src/session/ports/resource-prerequisites.ts` 的 `ResultResourceUseBindingPort` 结构逐字相同；`purpose` 恒 `"model-input"`；只读 manifest metadata，body/path/read=0。该 Port 的 type 与 metadata-only `bindForUse` 已由 `WO-ITEM-04-007-B` accepted；`markDispatched` same-txn use fence 已由 `WO-ITEM-04-004-B` accepted。ACT-009 只消费、不实现 bind/fence/purge。`1.0.0` adapter 继续拒绝 resource；Provider media capability 归 ACT-010。

`createModelInputError` 是 resolved input 唯一 factory。closed codes：`MODEL_INPUT_INVALID=(never,fix_input)`、`MODEL_INPUT_RESOURCE_STALE=(never,refresh_ref)`、`MODEL_INPUT_RESOURCE_UNSUPPORTED=(never,fix_input)`、`MODEL_INPUT_RESOURCE_UNAVAILABLE=(same_operation,reconcile)`、`RECONCILIATION_REQUIRED=(never,reconcile)`。ITEM-04 `RESOURCE_NOT_FOUND|RESOURCE_EXPIRED` 投影为 `STALE`，`RESOURCE_UNAVAILABLE` 投影为 `UNAVAILABLE`，integrity/shape drift 投影为 `RECONCILIATION_REQUIRED`。error/log 不含 text、Tool arguments、resource metadata 原文、digest、path、body。`inputKind` 只按 WO-009 第 4.3 节从 Port `kind`+`mediaType` 分类，不 sniff、不按 Provider/model 名猜。

所有 mutation input 都包含 `idempotencyKey`；update/replace/delete包含`expectedRevision`，bind/clear包含`expectedBindingRevision`。Owner/principal 由 Runtime 注入，不是 public input。

## Canonical Provider port

```ts
export interface ProviderAdapterDescriptor {
  readonly protocolVersion: 1;
  readonly providerId: string;
  readonly semanticVersion: string;
  readonly implementationFingerprint: `sha256:${string}`;
  readonly capabilities: ProviderAdapterCapabilities;
}

export interface ProviderAdapterCapabilities {
  readonly input: readonly ("image" | "text")[];
  readonly streaming: true;
  readonly toolCalls: boolean;
  readonly nativeStructuredOutput: boolean;
  readonly reasoningMetadata: boolean;
  readonly options: ProviderOptionCapabilities;
}

export interface ProviderOptionCapabilities {
  readonly temperature?: Readonly<{ min: number; max: number }>;
  readonly topP?: Readonly<{ min: number; max: number }>;
  readonly stopSequences?: Readonly<{ maxItems: number; maxUtf8BytesPerItem: number }>;
  readonly seed: boolean;
  readonly toolChoice: readonly ("auto" | "exact_tool" | "none" | "required")[];
  readonly parallelToolCalls: boolean;
  readonly reasoningEfforts: readonly ("high" | "low" | "medium" | "minimal" | "xhigh")[];
}

export interface ProviderAttachmentReceipt {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"provider-adapter">;
  readonly runtimeInstanceId: string;
  readonly descriptorDigest: `sha256:${string}`;
  readonly implementationFingerprint: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}

export interface ProviderAdapterUseLease {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"provider-adapter">;
  readonly runtimeInstanceId: string;
  readonly descriptorDigest: `sha256:${string}`;
  readonly implementationFingerprint: `sha256:${string}`;
  readonly attachmentReceiptDigest: `sha256:${string}`;
  readonly leaseDigest: `sha256:${string}`;
  readonly adapter: ProviderAdapter;
}

export type ProviderProtocolErrorCode =
  | "PROVIDER_INVALID"
  | "PROVIDER_VERSION_CONFLICT"
  | "PROVIDER_CAPABILITY_INVALID"
  | "ATTACHMENT_MISSING"
  | "ATTACHMENT_MISMATCH";

export interface ProviderProtocolError extends Error {
  readonly code: ProviderProtocolErrorCode;
  readonly retry: "never";
  readonly recovery: "fix_input" | "recompose_runtime";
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
export declare function validateCanonicalModelRequest(
  input: unknown
): Readonly<CanonicalModelRequest>;
export declare function validateProviderWireRequest(
  input: unknown
): Readonly<ProviderWireRequest>;
export declare function validateProviderWireFrame(input: unknown): Readonly<ProviderWireFrame>;
export declare function validateCanonicalModelEvents(
  input: unknown
): readonly CanonicalModelEvent[];
export declare function validateProviderFailure(input: unknown): Readonly<ProviderFailure>;

export type ProviderMessagePart =
  | Readonly<{ kind: "text"; text: string }>
  | Readonly<{ kind: "resource"; ref: ExactRef<"result-resource">; mediaType: string }>
  | Readonly<{ kind: "tool_call"; toolCallId: string; name: string; argumentsText: string }>
  | Readonly<{ kind: "tool_result"; toolCallId: string; resourceRef?: ExactRef<"result-resource">; text?: string }>;

export interface ProviderMessage {
  readonly role: "system" | "user" | "assistant" | "tool";
  readonly parts: readonly ProviderMessagePart[];
}

/** ITEM-05 owns JsonSchema, CompiledJsonSchemaV1 and schemaFingerprint. */
export interface ProviderToolDefinition {
  readonly toolRef: ExactRef<"tool">;
  readonly name: string;
  readonly description: string;
  readonly inputSchema: CompiledJsonSchemaV1;
}

export type ProviderToolChoice =
  | Readonly<{ kind: "auto" | "none" | "required" }>
  | Readonly<{ kind: "exact_tool"; toolRef: ExactRef<"tool"> }>;

export type ProviderStructuredOutput =
  | Readonly<{ kind: "none" }>
  | Readonly<{
      kind: "native_required" | "validated_json";
      outputContract: ExactRef<"contract">;
      compiledSchema: CompiledJsonSchemaV1;
    }>;

export interface ProviderRequestOptions {
  readonly maxOutputTokens?: number;
  readonly temperature?: number;
  readonly topP?: number;
  readonly stopSequences?: readonly string[];
  readonly seed?: number;
  readonly toolChoice?: ProviderToolChoice;
  readonly parallelToolCalls?: boolean;
  readonly reasoningEffort?: "high" | "low" | "medium" | "minimal" | "xhigh";
}

export interface CanonicalModelRequest {
  readonly schemaVersion: 1;
  readonly callId: string;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly adapterDescriptorDigest: `sha256:${string}`;
  readonly providerModelName: string;
  readonly messages: readonly ProviderMessage[];
  readonly toolDefinitions: readonly ProviderToolDefinition[];
  readonly structuredOutput: ProviderStructuredOutput;
  readonly options: ProviderRequestOptions;
  readonly modelCapabilityFingerprint: `sha256:${string}`;
  readonly optionResolutionFingerprint: `sha256:${string}`;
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
  readonly phase: "awaiting_response" | "streaming" | "ended" | "failed" | "cancelled";
  readonly nextWireSequence: number;
  readonly bufferedBytes: number;
  readonly terminalEventEmitted: boolean;
  readonly stateDigest: `sha256:${string}`;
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
  | Readonly<{ kind: "cancelled"; reason: ProviderCancellationReason }>;

export type ProviderCancellationReason = "caller" | "connect_timeout" | "idle_timeout" | "total_timeout";

export type CanonicalModelResult =
  | Readonly<{ terminal: "finished"; finishReason: "stop" | "length" | "tool_calls"; usage?: Readonly<{ inputTokens: number | null; outputTokens: number | null; provenance: "reported" | "estimated" | "unknown" }>; resultFingerprint: `sha256:${string}` }>
  | Readonly<{ terminal: "failed"; failure: ProviderFailure; resultFingerprint: `sha256:${string}` }>
  | Readonly<{ terminal: "cancelled"; reason: ProviderCancellationReason; resultFingerprint: `sha256:${string}` }>;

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
  cancel(reason: ProviderCancellationReason, state: State): Readonly<{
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
    descriptor: ProviderAdapterDescriptor;
    expectedDescriptorDigest: `sha256:${string}`;
    expectedAttachmentReceiptDigest: `sha256:${string}`;
  }>): void;
  resolveUseLease(input: Readonly<{
    descriptor: ProviderAdapterDescriptor;
    expectedDescriptorDigest: `sha256:${string}`;
  }>): ProviderAdapterUseLease;
}

export declare function createProviderAdapterRegistry(input: Readonly<{
  attachments: ExecutableAttachmentRegistry<"provider-adapter", ProviderAdapter>;
}>): ProviderAdapterRegistry;
```

### Descriptor, attachment 与 stream exact semantics

- 所有 validator input 必须是 plain closed exact object/array；missing/extra/symbol/inherited/accessor/class/proxy/coercion 都拒绝。返回 object与普通array必须重建并递归冻结。非空 `Uint8Array` 在 JavaScript 中不可物理 freeze；每个 byte view 必须 copy、绝不保留 caller-owned buffer/view、纳入相邻 request/state digest，并由下一消费者在使用前复算。只写 `Readonly<Uint8Array>`、只 freeze 外层对象或信任未复算 digest 均不满足不可变合同。
- `providerId` 是 1～128 UTF-8 bytes 的 lowercase ASCII stable id，exact regex `^[a-z0-9]+(?:[._-][a-z0-9]+)*$`；`semanticVersion` 是 1～64 bytes 的 exact SemVer 2.0.0且build metadata必须absent，形成与CTR-ITEM-06-006 `version` grammar的exact intersection；prerelease仍按SemVer合法，`1.0.0+build`必须在attachment调用前`PROVIDER_INVALID`，不得encode/replace/hash或丢弃`+build`。`implementationFingerprint`必须是 lowercase `sha256:<64 hex>`。不 trim、不接受 `v` prefix/range/leading-zero/coercion。
- `capabilities.input` 是按 UTF-16 code-unit 升序且无重复的 closed set；`options.toolChoice` 与 `reasoningEfforts` 也必须排序且无重复。range 两端必须 finite，`min <= max`；limit 必须 safe integer。未声明即不支持，不得用 provider/model name 补默认。
- descriptor digest 用 UTF-8 `"prologue-provider-adapter-descriptor-v1\0" + canonical-json(descriptor)` 做 SHA-256。canonical JSON 键顺序固定为 `protocolVersion,providerId,semanticVersion,implementationFingerprint,capabilities`，capabilities 与 options 也按合同声明顺序逐项连接；数组使用已验证的 code-unit 顺序。禁止 locale sort、通用 serializer 自决定键顺序或平台换行。
- attachment identity digest 用 UTF-8 `"prologue-provider-adapter-ref-v1\0" + providerId + "\0" + semanticVersion`；ref 固定为 `{kind:"provider-adapter",id:"provider-adapter:" + <64 lowercase hex>,revision:1}`。Provider不再拥有attachment receipt/lease preimage：`ProviderAttachmentReceipt.receiptDigest`逐字投影ITEM-06 `AttachmentReceipt.receiptDigest`，`ProviderAdapterUseLease.attachmentReceiptDigest/leaseDigest`逐字投影ITEM-06 lease；generation、sequence与domain separation只由CTR-ITEM-06-006拥有。
- `canonicalProviderAdapterDescriptorBytes`只返回上项descriptor canonical JSON的fresh copied bytes；`createProviderAdapterBinding`重用同一validator/bytes/ref算法并返回deep-frozen `{schemaVersion:1,adapterRef,descriptor,descriptorDigest}`。`validateProviderAdapterBinding`必须closed-parse persisted shape、重算三项并拒绝任一漂移。它们不捕获adapter object、runtimeInstanceId、receipt或registry状态，也不public export。
- `createProviderAdapterRegistry` closed input只接受Runtime composition注入的同一ITEM-06 registry object，或composition-owned、direct-forward、零state的closed typing view，surface为 `ExecutableAttachmentRegistry<"provider-adapter", ProviderAdapter>`；两者都指向每Runtime唯一slot owner，不得保存/替换adapter identity。factory不再接收/mint `runtimeInstanceId`，捕获其三个own enumerable data method references一次，并以captured original registry/view为receiver调用；不重读或`bind` method，不创建、clone、decorate或fallback到第二registry。malformed/accessor/inherited/extra/proxy dependency在slot调用前安全关闭。
- Provider full descriptor唯一映射为 `{ref:providerAdapterRef(descriptor),key:"provider-adapter",version:descriptor.semanticVersion,fingerprint:descriptor.implementationFingerprint}`。attach先验证input descriptor与`adapter.descriptor` canonical bytes相等，再把原adapter object identity直接交给ITEM-06；不wrap/bind/clone/cache。same identity retry、different identity duplicate与version/fingerprint mismatch由ITEM-06唯一slot线性化；Provider不得读取current slot。旧attach的`PROVIDER_VERSION_CONFLICT`trigger明确移除，slot duplicate/mismatch经closed projection统一为`ATTACHMENT_MISMATCH`；该code只可留给ITEM-03已同时持有两份validated descriptor/binding的pure comparison。
- `resolveUseLease`与detach都必须提交full Provider descriptor及matching descriptor digest。resolve逐字投影ITEM-06 lease并以`adapter`返回同一opaque object reference，不调用、不freeze、不cache；detach还必须提交current `expectedAttachmentReceiptDigest`。first detach删除ITEM-06 slot，repeat为`ATTACHMENT_MISSING`；exact reattach产生new receipt，old guard不能删除new generation；已发lease不追溯撤销。restart的新registry在exact reattach前missing，不恢复callback/receipt/lease。
- dependency error不靠`instanceof`/constructor/name，必须从unknown读取accepted ITEM-06 error的closed enumerable own-data `code,retry,recovery`与optional safe `ref` projection；extra enumerable/symbol/accessor/inherited field或Proxy trap拒绝，standard non-enumerable Error metadata不读不传。随后由ITEM-03 factory重建：`ATTACHMENT_MISSING→ATTACHMENT_MISSING`，`ATTACHMENT_MISMATCH|ATTACHMENT_DUPLICATE|ADMIN_INPUT_INVALID|CONTRACT_MISMATCH|unknown/malformed→ATTACHMENT_MISMATCH`，recovery均为`recompose_runtime`；raw dependency error/cause不穿透。Provider自身validation仍只产生`PROVIDER_INVALID|PROVIDER_CAPABILITY_INVALID`。Registry facade不持久化、不联网、不读 environment/path/clock/random，不拥有Map/WeakMap/tombstone/counter/receipt mint。
- `CanonicalModelRequest.providerModelName` 必须由 future ModelCall 从 accepted exact Model revision复制；长度 `1..128` UTF-8 bytes，符合 `^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$`，不 trim/default，不得从 `modelRef.id`、provider id、endpoint或环境推导。Adapter只消费该值，不查询 Model registry。
- `ProviderMessage` 的 role/part 组合由 closed validator冻结：`tool_call` 只允许 assistant，`tool_result` 只允许 tool；`toolCallId` 为 `1..128` safe ASCII且同一 request 内唯一，Tool name符合 `^[A-Za-z_][A-Za-z0-9_-]{0,63}$`。Public/upstream `ModelMessageInputV1` 先经WO-ITEM-03-009 runtime resolver，再由后续 ModelCall owner单向转换到`ProviderMessage`；declaration foundation不能直通adapter。concrete adapter只接收本协议的一种 message type。Tool与structured output只携带accepted ITEM-05 `CompiledJsonSchemaV1`及其唯一`schemaFingerprint`；wire只消费`compiled.schema`，request/state/result关联沿用`compiled.schemaFingerprint`，ITEM-03不得重声明schema dialect/canonicalizer或复算第二schema fingerprint。
- `structuredOutput.kind="none"` 不携带schema；其他variant必须有exact Contract ref与compiled schema。Adapter不能自行读取 Contract registry、附件或 callback，也不能把 `native_required` 静默降级。
- `prepare` 必须产生 copied/frozen `ProviderWireRequest` 和 initial state：`phase="awaiting_response"`、`nextWireSequence=0`、`bufferedBytes=0`、`terminalEventEmitted=false`；`adapterRef` 与 `callId` exact 等于request字段。caller不能另行mint state。
- `ProviderWireRequest.body` 是 `1..1,048,576` bytes 的 copied `Uint8Array`；`bodyDigest` exact 为 lowercase SHA-256 of UTF-8/bytes `"prologue-provider-wire-body-v1\0" + body`。Host dispatch 前必须复算 digest；body view 被 caller 改过即零 network dispatch。routeKey、public headers与body都必须由 adapter确定性产生；不得携带 endpoint、credential、authorization、cookie或任意 Host header。
- wire envelope 必须严格为 `response_start(sequence=0) → body(sequence+1)* → response_end(sequence+1)`。status 是 integer `100..599`；public header 最多 64 个，name 符合 `^[a-z0-9][a-z0-9-]{0,127}$`，value 为 0～4096 safe ASCII bytes 且禁 `authorization|proxy-authorization|cookie|set-cookie|x-api-key`；body frame 是 1～65536 bytes 的 copied `Uint8Array`。
- duplicate/gap/reorder/body-before-start/second-start/frame-after-terminal 必须产生 terminal `failed(PROTOCOL)`，不调用 provider retry、不丢帧或调整 sequence。partial buffer 不得超 262144 bytes，单次 consume 不得产生超过 256 events；超限同样 terminal PROTOCOL。`cancel`在awaiting/streaming只发一次cancelled，cancel先发生时late frame无新event；finish先发生时cancel no-op。`finalize`只接受`ended|failed|cancelled`，提前finalize是PROTOCOL。
- canonical event/failure 是 closed discriminant。token/status/retryAfter/sequence/buffer count 必须为 bounded safe integer；`causeRef` 为 1～256 safe ASCII opaque ref。`ProviderFailure` 不得含 message/stack/raw error/header/body/prompt/response；`classify` 对任意 unknown 只返回 closed safe failure，不抛 raw cause。
- ACT-001 不把上述 internal types/registry 从 `@prologue/sdk`或子路径导出。它们只由 Runtime composition 与 ITEM-03 后续 Actions 使用；ACT-019 仍不得 public-export adapter registry/raw wire/protocol fixture。
- process restart只从durable `ProviderAdapterBindingV1`与Runtime composition exact reattach；binding不证明callback attached。prepare后但network dispatch前可由future orchestrator重建；dispatch可能发生后崩溃必须交ITEM-04/12标记unknown/reconciliation，Provider protocol自身不得自动重放。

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
- top-level required keys：`messages`、`model=request.providerModelName`、`n=1`、`stream=true`、`stream_options={include_usage:true}`。Optional keys只按 closed option存在：`max_completion_tokens`、`parallel_tool_calls`、`reasoning_effort`、`response_format`、`seed`、`stop`、`temperature`、`tool_choice`、`tools`、`top_p`；没有其他 body key、provider default或 hostname/model-name special case。
- system/user text parts按原顺序转为 `{type:"text",text}` array。assistant只接受 text + `tool_call`：text array或无 text 时 `content=null`，tool call为 `{id,type:"function",function:{name,arguments}}`。tool role必须恰好一个 text-bearing `tool_result`且无 resourceRef，映射 `{role:"tool",tool_call_id,content}`。v1.0任何 `resource`、resource-only tool result、空/错误 role组合、duplicate call id/name/ref均 `PROVIDER_INVALID`且不产生 request。
- Tool definitions保持输入顺序，使用accepted `inputSchema.schemaFingerprint`关联request/state/result，并 exact mapping为 `{type:"function",function:{name,description,parameters:inputSchema.schema,strict:true}}`。adapter不得对compiled envelope或raw schema复算`prologue-model-tool-schema-v1`等第二schema fingerprint。`tool_choice` 的 auto/none/required为同名string；`exact_tool`必须按 exact toolRef找到唯一 Tool并映射 `{type:"function",function:{name}}`，找不到/重复为 `PROVIDER_CAPABILITY_INVALID`。
- `native_required` 直接使用accepted `compiledSchema.schemaFingerprint`关联request/state/result，并映射 `response_format={type:"json_schema",json_schema:{name,schema:compiledSchema.schema,strict:true}}`；name为 `schema_` 加 `sha256("prologue-openai-json-schema-name-v1\0" + canonicalJson(exact outputContract ref))` 前32 hex，它只是Provider字段名而不是第二schema identity。`validated_json`映射 `{type:"json_object"}`但不改变下游强制验证。compiled envelope/ref缺失、非法或不满足capability都 `PROVIDER_CAPABILITY_INVALID`、request=0。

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
- body是strict canonical JSON UTF-8且不带BOM/whitespace/newline；required keys exact 为`max_tokens/messages/model/stream`。`model=request.providerModelName`；`stream=true`；`max_tokens=request.options.maxOutputTokens`且字段必须存在、为`1..2147483647` safe integer。缺失、推断、clamp或Provider default均`PROVIDER_CAPABILITY_INVALID`、request=0。
- optional top-level keys只允许`output_config/stop_sequences/system/temperature/tool_choice/tools/top_p`。temperature与topP不能同时出现；stop保持输入顺序；seed拒绝。reasoning effort映射为`output_config.effort`且仅接受`low|medium|high|xhigh`；structured output存在时与`format`共享同一个`output_config`。
- system只接受request最前连续system messages且每个part均为text；它们保持message/part顺序映射top-level `system:[{type:"text",text}]`。其余第一项与最后一项均必须为user映射，user/assistant交替；不让Anthropic隐式combine consecutive roles。连续canonical tool messages唯一允许合为同一个user content array，且所有tool_result block保持原序。
- user message只接受text part并映射`{type:"text",text}`；assistant只接受text与tool_call并分别映射`text`/`tool_use` block。tool message每个part必须是有text、无resourceRef的tool_result，映射`{type:"tool_result",tool_use_id,content:text,is_error:false}`。所有call id必须在request内唯一且每个tool_result恰好引用一个先前未消费的assistant tool_call；missing/duplicate/result-before-call/result-twice都`PROVIDER_INVALID`。
- historical tool_call的`argumentsText`由内置strict JSON tokenizer解析：UTF-8/深度/节点有界，拒绝duplicate key、non-JSON number、trailing token与非object root；成功后把重建plain object映射为`tool_use.input`。它不按Tool schema执行/补值/重排；stream输出仍保持原始partial text。
- Tool definition保持输入顺序，以accepted `inputSchema.schemaFingerprint`关联request/state/result，并 exact映射`{name,description,input_schema:inputSchema.schema,strict:true}`；不得复算第二schema fingerprint。tool choice mapping为auto→`{type:"auto"}`、none→`{type:"none"}`、required→`{type:"any"}`、exact_tool→`{type:"tool",name}`；显式parallel字段加入`disable_parallel_tool_use=!parallelToolCalls`。non-none choice无Tool、exact ref非唯一、none与parallel并存均`PROVIDER_CAPABILITY_INVALID`。
- `native_required`与`validated_json`均沿用accepted `compiledSchema.schemaFingerprint`，并映射`output_config.format={type:"json_schema",schema:compiledSchema.schema}`；不得复算第二schema fingerprint，validated_json仍必须经过ACT-011下游验证。adapter/model未声明native或compiled envelope/ref非法时不得降级为prompt、Tool或普通text。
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
- body沿 shared core 的 UTF-16 code-unit strict canonical JSON、UTF-8、1,048,576-byte上限与 `prologue-provider-wire-body-v1` digest。required keys exact为`messages/model/n/stream/stream_options`，值固定 `model=request.providerModelName`、`n=1`、`stream=true`、`stream_options={include_usage:true}`。optional keys只允许`max_tokens/response_format/stop/temperature/tool_choice/tools/top_p`。
- 每条 system/user/assistant message 的 text parts 按 canonical part顺序无分隔拼接为一个 content string；assistant 可同时有 historical tool_calls，只有无text时content为null。tool message必须恰好一个含text、无resourceRef的tool_result并映射`tool_call_id`。empty messages/parts、resource、错误role-part、duplicate/unmatched call id、越界text均 `PROVIDER_INVALID`、零 request。portable v1.0不得按 endpoint 自动切到 typed content-part array。
- Tool definitions保持冻结顺序，以accepted `inputSchema.schemaFingerprint`关联request/state/result，并把`inputSchema.schema`映射为`{type:"function",function:{name,description,parameters}}`，**不发送**`strict`，也不复算第二schema fingerprint。tool choice使用OpenAI形状，`exact_tool`必须按exact ref唯一解析；unsupported/model-disabled Tool在dispatch前拒绝，不能因为DeepSeek或其他品牌名启用。
- `maxOutputTokens`映射`max_tokens`；temperature/topP/stop只有在adapter + exact Model capability receipt共同允许时按原值发送。seed、parallelToolCalls、reasoningEffort不受支持，显式出现即`PROVIDER_CAPABILITY_INVALID`、request=0；不得丢弃或把reasoning effort映射到当前供应商私有`thinking`字段。reasoningMetadata只声明**解析输出**能力，不声明可控制thinking。
- `native_required`稳定`PROVIDER_CAPABILITY_INVALID`且request=0。`validated_json`沿用accepted `compiledSchema.schemaFingerprint`关联request/state/result，只映射`response_format={type:"json_object"}`并由ACT-011完成最终syntax/schema/semantic验证；不得复算第二schema fingerprint，不得把native_required降级为json_object/Tool/prompt，或发送`json_schema`/strict扩展。

### Reasoning delta、SSE、usage 与 failure

- compatible profile完整继承 CTR-ITEM-03-013 的 copied/frozen/tamper-evident state、config/state/output digest、strict wire sequence、fatal UTF-8、consistent LF/CRLF、single `data: ` line、choice/tool/id drift、usage、`[DONE]`、response_end、HTTP/redaction与 single-terminal规则。shared core必须根据 frozen config分支，而不是读取payload/brand/model/endpoint来选择dialect。
- choice index0 的 `delta.reasoning_content`若存在必须是string且单delta ≤262,144 UTF-8 bytes；先发一个 `reasoning_metadata{summary}`，随后才发同delta的`text_delta`与Tool delta。缺失可接受；null只作为无delta；其他type、finish后reasoning、reasoning正文进入failure/evidence均terminal`PROTOCOL`或redaction failure。reasoning/text/Tool正文只进入受控 canonical event与domain-separated output digest。
- complete success顺序为start → zero or more reasoning/text/Tool deltas → stable finish → optional final empty-choices usage → `[DONE]` emits one reported/unknown usage → exact response_end emits one finished。`completion_tokens_details.reasoning_tokens`若存在只验证non-negative bounded integer并作为ignored digest-covered metadata；canonical outputTokens仍是provider报告的completion_tokens，不能另加或减。
- `finish_reason="insufficient_system_resource"`立即产生单一`failed(UNAVAILABLE,retryEligible=true)`且不公开raw message/body；`stop|length|tool_calls|content_filter`沿CTR-013，未知finish为`PROTOCOL`。401/403→AUTH、408→TIMEOUT、429→RATE_LIMIT、4xx→INVALID_REQUEST、5xx→UNAVAILABLE；只有唯一十进制retry-after seconds `0..86400`可进入safe failure。
- accepted `FX-ITEM-03-003` 必须是 complete synthetic DeepSeek-shaped stream：metadata/start/reasoning/text/stop/empty-choices usage/[DONE]/end。`brandHint="deepseek-fixture-only"`不得在候选source或runtime control flow出现。它证明compatible profile的closed mapping，不证明任一current model、endpoint、key、Host policy、live connectivity或所有OpenAI-compatible实现。

### Compatible v1.0 明确非目标

- 不承诺任意OpenAI-compatible endpoint的自动兼容；不做hostname/model/provider品牌识别、protocol sniff、payload-driven capability升级、fallback parser或per-endpoint silent patch。
- 不实现image/audio/file/resource input、native JSON Schema、seed、parallel Tool、reasoning effort/thinking control、strict Tool schema、prompt cache、service tier、logprobs或provider-specificbeta字段。
- 不做network、endpoint、credential/header注入、timeout/cancel/retry/failover、Operation/Event/ResultResource持久化。供应商字段或SSE语义变化须新semantic version + Contract review；真实smoke不能替代focused synthetic fixture regression、strict TypeScript与scoped whitespace门。

```ts
export interface ModelNetworkHostPort {
  prepare(input: {
    readonly schemaVersion: 1;
    readonly requestBodyDigest: `sha256:${string}`;
    readonly routeKey: "openai.chat-completions.v1" | "anthropic.messages.v1";
    readonly providerEffect: 0;
  }): ModelNetworkHostPrepareResultV1 | Promise<ModelNetworkHostPrepareResultV1>;
  execute(input: unknown): ModelNetworkHostExecuteResultV1 | Promise<ModelNetworkHostExecuteResultV1>;
}
```

`WO-ITEM-03-012-H` 已关闭 `BLOCK-03-012-01` Contract prepare 半边：一阶段 `dispatch(): AsyncIterable` 被两阶段 Port 替换。`prepare` 零 Provider effect。`execute` 当前任意输入都是 `MODEL_INPUT_INVALID`，不得返回 `known_not_dispatched | dispatched | unknown`，不得发网。三态仍归 012-03/04/08。

`WO-ITEM-03-012-I` 已关闭 `BLOCK-03-012-01` JS inspect 投影半边：`inspect` 只投影脚本化 native 事实，永不重发。`execute` 仍不可达。真实三态仍归 012-03/04/08。

`WO-ITEM-03-012-J` 已关闭 `BLOCK-03-012-01` JS cancel 投影半边：`cancel` 只投影脚本化 native 事实，永不重发。`execute` 仍不可达。Host cancel / 真实三态仍归 012-03/04/08。

`ProviderWireRequest/Frame` 是 adapter-internal、不能从 public entrypoint 导出或进入 event/error/evidence。

```ts
export type ModelResolutionErrorCode =
  | "MODEL_INPUT_INVALID"
  | "MODEL_RESOLUTION_DENIED"
  | "MODEL_RESOLUTION_AMBIGUOUS"
  | "MODEL_REF_STALE"
  | "MODEL_CAPABILITY_MISMATCH"
  | "IDEMPOTENCY_CONFLICT"
  | "CREDENTIAL_NOT_FOUND"
  | "REAUTH_REQUIRED"
  | "CREDENTIAL_UNAVAILABLE"
  | "ATTACHMENT_MISSING"
  | "ATTACHMENT_MISMATCH"
  | "RECONCILIATION_REQUIRED";

export interface ModelDomainError extends Error {
  readonly code:
    | "PROVIDER_INVALID" | "PROVIDER_VERSION_CONFLICT" | "PROVIDER_CAPABILITY_INVALID"
    | "ATTACHMENT_MISSING" | "ATTACHMENT_MISMATCH" | "CREDENTIAL_INVALID" | "CREDENTIAL_NOT_FOUND"
    | "CREDENTIAL_UNAVAILABLE" | "CREDENTIAL_REVISION_CONFLICT" | "REAUTH_REQUIRED"
    | "IDEMPOTENCY_CONFLICT" | "MODEL_ALREADY_EXISTS" | "MODEL_NOT_FOUND"
    | "MODEL_REVISION_CONFLICT" | "MODEL_ADMIN_UNAVAILABLE" | "MODEL_RESOLUTION_DENIED"
    | "MODEL_RESOLUTION_AMBIGUOUS"
    | "MODEL_CAPABILITY_MISMATCH" | "MODEL_REF_STALE" | "REVISION_CONFLICT"
    | "MODEL_INPUT_INVALID" | "MODEL_INPUT_RESOURCE_STALE" | "MODEL_INPUT_RESOURCE_UNSUPPORTED"
    | "MODEL_INPUT_RESOURCE_UNAVAILABLE" | "MODEL_OPTION_UNSUPPORTED" | "MODEL_TOOL_DEFINITION_STALE"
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
  readonly recovery: "fix_input" | "refresh_ref" | "reauthenticate" | "retry_as_new" | "reconcile" | "contract_review" | "recompose_runtime";
  readonly providerId?: string;
  readonly modelRef?: ExactRef<"model">;
  readonly operationRef?: ExactRef<"operation">;
  readonly causeRef?: string;
}
```

## Contract 表

| Contract ID | Surface | Exact input/output | Error codes | Mock / consumers | Version |
|---|---|---|---|---|---|
| CTR-ITEM-03-001 | Provider canonical protocol + attachment facade | exact Provider descriptor → durable binding；Runtime composition注入同一个CTR-ITEM-06-006 registry，Provider descriptor exact映射并委托`attach/resolveUseLease/detach`，receipt/lease/error只做closed projection且adapter保持原object identity；Model-independent canonical request + ITEM-05 compiled schema → wire request；ordered frame/cancel → canonical events/result | `PROVIDER_INVALID`、`PROVIDER_VERSION_CONFLICT`（仅pure validated descriptor/binding comparison）、`PROVIDER_CAPABILITY_INVALID`、`ATTACHMENT_MISSING`、`ATTACHMENT_MISMATCH`；stream failure为closed `ProviderFailure` | real ITEM-06 registry + scripted adapter/stream；Runtime composition、Model Admin、ACT-008 Model resolution、ModelCall、三个built-in adapter | adapter protocol `1.0`; binding/Provider projection schema 1；internal factory/resolve/detach correction breaking且consumer handoff required；不改public API Report |
| CTR-ITEM-03-002 | `runtime.credentials` + internal `CredentialHostPort` | create/replace直接复用CTR-ITEM-02-005 one-way `SecretIngress`；typed Admin阶段化commit；credential adapter只映射accepted SecureContent三方法并返回opaque ref/token、Host原生安全字段与domain `receiptDigest`；inspect/delete exact ref；无read/export/private input fingerprint | `CREDENTIAL_INVALID`、`CREDENTIAL_NOT_FOUND`、`CREDENTIAL_UNAVAILABLE`、`CREDENTIAL_REVISION_CONFLICT`、`REAUTH_REQUIRED`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED` | scripted CredentialHost / SecureContent Port只证明parity；Settings、accepted Tauri Host、ModelCall、ITEM-30 | credential record schema 1；Credential Host protocol 1；SecureContent capability `secure-content@1`；public SemVer |
| CTR-ITEM-03-003 | `runtime.models` typed catalog + purpose binding；ACT-008 exact resolve | ACT-007持久化exact `ProviderAdapterBindingV1`、credential ref、Model definition及同一`model` registration内唯一weak purpose-catalog singleton；ACT-008消费 ITEM-06 freeze/readBundle/resolveForUse 与 ACT-001-A Provider lease，投影 closed `ResolveModelInput`/`ModelResolutionReceipt`（bundle 为唯一 durable truth，无 Policy proof 字段、无第二 resolution ledger）；内部 `prepareUse` 只发当次 process-local lease | Admin：`MODEL_INPUT_INVALID`、`MODEL_ALREADY_EXISTS`、`MODEL_NOT_FOUND`、`MODEL_REVISION_CONFLICT`、`MODEL_ADMIN_UNAVAILABLE`、`IDEMPOTENCY_CONFLICT`、`CURSOR_INVALID`、`RECONCILIATION_REQUIRED`；resolution另含`MODEL_RESOLUTION_DENIED`、`MODEL_RESOLUTION_AMBIGUOUS`、`MODEL_CAPABILITY_MISMATCH`、`MODEL_REF_STALE`、`ATTACHMENT_MISSING`、`ATTACHMENT_MISMATCH` 及 Credential inspect 三码 | deterministic typed catalog + freeze/inspect doubles；Function/Agent/ACT-010/four consumers；Mock同codec/CAS但不声称Host durability、Policy、fence或attachment authenticity | model catalog/definition/filter/summary/purpose catalog schema 1；registration 1；resolution input/requirement/receipt schema 1 |
| CTR-ITEM-03-097 | public `runtime.model.start` pair-后、mark-前分类（041） | 01-109 closed `start`；pair 已 applied 后 Resolution 未组装 | `failAttemptPreparation` 后 `kind=failed` `ATTACHMENT_MISSING`；真实 resolve 码透传；mark applied 或 execute 已发出仍 reconcile。禁止 `settleAttempt(prepared)` | focused `FX-ITEM-03-072` 驱动 shipped `createM2ModelCallSourceV1.start`；01-109 WebView 观察。Memory Host ≠ 本条 | `1`；对该窗口 reconcile 或伪造成功为 breaking |
| CTR-ITEM-03-098 | production `replayTerminal` ExactRef seam（042） | Model `{schemaVersion:1, operationRef}` → composition 解包 → ITEM-04 `replayTerminal(ExactRef)` | 解包后未组装 Resolution → `ATTACHMENT_MISSING`；wrapper 直传不得留在生产路径；inspect 损坏仍 `dispatch_prepare` | `FX-ITEM-03-073` 真实 OperationApplicationService；01-109 WebView 后继观察。Memory Host ≠ 本条 | `1`；生产不解包为 breaking |
| CTR-ITEM-03-099 | public `model.prepare` 未组装 Resolution leftover-pin（043） | Function `run` 的 closed `prepare`；pair 后 Resolution 未组装 | `failPreparedAttempt` 后 `terminal_without_context` `ATTACHMENT_MISSING`；run 投影同码；缺 inspect 仍 pair 前 throw；未分类码仍 recon。禁止 `settleAttempt(prepared)` | `FX-ITEM-03-074`；01-110 Pick 十键；Node composition create→contract→run；01-109 WebView。Memory Host ≠ 本条 | `1`；对该窗口 recon/`MODEL_RESOLUTION_FAILED` 为 breaking |
| CTR-ITEM-03-100 | public catalog/Provider/Resolution leftover-pin（044） | 空 catalog purpose/exact；create+bindPurpose+attachProvider+createCredential | `model` 空 catalog `AMBIGUOUS`/`STALE` 不是 stub `ATTACHMENT_MISSING`；缺 credential `CREDENTIAL_NOT_FOUND`；缺 lease 才是 BEH-034 `ATTACHMENT_MISSING`。`functions.run` 未 attach PromptBuilder 的码归 05-183 | `FX-ITEM-03-075` shipped `createRuntime`；01-109 WebView。Memory Host ≠ 本条 | `3`；生产留 stub resolve 为 breaking |
| CTR-ITEM-03-101 | JSC thrown Error extra keys leftover-pin（045） | 非枚举 `line`/`column`/`sourceURL` + `RESOURCE_NOT_FOUND`/`MODEL_NOT_FOUND` | purpose `AMBIGUOUS`；exact `STALE`；enumerable extra 仍 recon | focused stamp；01-109 WebView。Memory Host ≠ 本条 | `1`；继续把 JSC 三键当 unknown extra 为 breaking |
| CTR-ITEM-03-102 | JSC credential inspect extra keys leftover-pin（046） | 非枚举 `line`/`column`/`sourceURL` + Admin `RESOURCE_NOT_FOUND` / domain `CREDENTIAL_NOT_FOUND` | Resolution `CREDENTIAL_NOT_FOUND`；enumerable extra 仍 recon | focused stamp；01-109 WebView。Memory Host ≠ 本条 | `1`；继续把 JSC 三键当 unknown extra 为 breaking |
| CTR-ITEM-03-103 | start pair-after-prepare missing attach leftover-pin（047） | 非枚举 JSC 三键 + `prepareUse` `ATTACHMENT_MISSING` | start `kind=failed` `ATTACHMENT_MISSING`；settle=0；execute=0 | focused start harness；01-109 WebView。Memory Host `dispatch_prepare` ≠ 本条 | `1`；继续把 JSC 三键当 unknown extra 为 breaking |
| CTR-ITEM-03-104 | catalog seed maxOutputTokens leftover-pin（048） | seed `maxOutputTokens>=256` + Function budget=256 | `functions.run` 不得 `MODEL_CAPABILITY_MISMATCH`；缺字段仍 MISMATCH。空 catalog `functions.run` 未 attach 归 05-183，不再钉 STALE | `FX-ITEM-03-075` compose；01-109 WebView。Memory Host 可关本条 | `2`；seed 缺字段却声称过 capability 为 breaking |
| CTR-ITEM-03-105 | public createOpenAIProvider leftover-pin（049） | `createOpenAIProvider()`；`attachProvider(pair)`；composition 构造 | frozen `{descriptor,adapter}`；descriptor exact 002 OpenAI；attach 得 receipt；构造时 attach=0；未 attach 仍 BEH-034 | `FX-ITEM-03-075` shipped `createRuntime`；01-109 WebView。tarball 计数归 01-116 | `1`；自动 attach / entrypoint re-export 为 breaking |
| CTR-ITEM-03-106 | ModelCall credential.authorizeUse leftover-pin（050） | createCredential+attach 后 start/run；stub UNAVAILABLE | wrap Admin authorizeUse；不得因 stub 得 ATTACHMENT_MISSING；未 attach 仍 BEH-034 | `FX-ITEM-03-075` compose `functions.run`；01-109 WebView。Memory Host start ≠ 本条 | `1`；生产留 stub / 解冻 03-012 为 breaking |
| CTR-ITEM-03-107 | pre-dispatch authority failAttemptPreparation leftover-pin（051） | pair 后 authority `deny|ask|unavailable`；prepared settleAttempt | `failAttemptPreparation` 后 `kind=failed` NETWORK_*；run 投影 `FUNCTION_NOT_EXECUTABLE`；throw/malformed 仍 `dispatch_prepare`。禁止 `settleAttempt(prepared)` | `FX-ITEM-03-072` 扩展 start（lease+wire+authorizeUse+authority）；`FX-ITEM-03-075` compose。Memory Host start ≠ 本条 | `1`；对该窗口 recon / 解冻 03-012 为 breaking |
| CTR-ITEM-03-108 | M2 authority dispatchFingerprint leftover-pin（052） | 012 persist `network_prepare`；authority execute-tag hash vs start dispatch-v1 compute | fence 后 `dispatchFingerprint`=`computeModelNetworkDispatchFingerprintV1`；start 不得因该比较停在 `network_prepare`。Memory bindPrepared throw ≠ 本条 | `FX-ITEM-03-075` compose；01-109 WebView。Memory Host start / bindPrepared ≠ 本条 | `1`；收回 execute-tag hash / 解冻 03-012 为 breaking |
| CTR-ITEM-03-109 | M2 model-network prepare leftover-pin（053） | 052 persist 仍 `network_prepare`；prepare throw/缺九键 | in-memory prepare 九键 `status=prepared`；execute throw；persist 离开 `network_prepare`。Memory bindPrepared throw ≠ 本条 | `FX-ITEM-03-075` compose；01-109 WebView。Memory bindPrepared ≠ 本条 | `1`；收回 closedUnavailable prepare / 解冻 03-012 为 breaking |
| CTR-ITEM-03-110 | M2 in-memory bindPrepared leftover-pin（054） | Memory compose bindPrepared throw；053 persist `network_execute` | 八键 → 十三键 `phase=bound`；persist 不得 `dispatch_prepare`；Gate 0 `{}` 仍 `RUNTIME_OPTIONS_INVALID` | `FX-ITEM-03-075` compose；01-109 WebView | `1`；收回 Tauri bind / 解冻 03-012 / 改 Gate 0 为空对象成功 为 breaking |
| CTR-ITEM-03-004 | `ModelMessageInputV1` / `StructuredMode` declarations + ACT-009 `ResolvedModelInputV1` + `runtime.modelCalls.start` | declaration foundations：closed role/text/resource-ref/Tool compile-time input与closed三variant structured mode，kernel runtime-zero；ACT-009 消费 kernel types + ITEM-04 `ResultResourceUseBindingPort.bindForUse({purpose:"model-input"})`，产出 resolved messages/bindings/`messageIntentFingerprint`/`messagesFingerprint`/`batchGuardDigest`，body/path/read=0。后续start消费session ref、resolution receipt、untrusted messages、frozen exact Tool definitions、closed options/structured mode/timeouts/budget/key，经runtime resolution与capability preflight后走 ITEM-04 `prepare`/`prepareAttempt`/`markDispatched`，返回 option receipt + `committedOperationRef`（public handle 后置 ACT-019/014） | declarations无runtime error；ACT-009 另含`MODEL_INPUT_INVALID`、`MODEL_INPUT_RESOURCE_STALE`、`MODEL_INPUT_RESOURCE_UNSUPPORTED`、`MODEL_INPUT_RESOURCE_UNAVAILABLE`、`RECONCILIATION_REQUIRED`；后续call另含`MODEL_OPTION_UNSUPPORTED`、`MODEL_TOOL_DEFINITION_STALE`、`MODEL_TOOL_CHOICE_UNAVAILABLE`、`NETWORK_DENIED`、`NETWORK_ENFORCEMENT_UNAVAILABLE`、`MODEL_TIMEOUT`、`MODEL_CANCELLED`、`PROVIDER_ERROR`、`OUTPUT_VALIDATION_FAILED` | compile-time type test；Function只type-import；ACT-009 scripted UseBinding Port；后续scripted resolver/provider + virtual clock、Agent/direct/ITEM-11 | message/StructuredMode declaration schema 1；resolved input schema 1；call/options/receipt schema 1；package export后置；Operation schema from ITEM-04；禁止 `beginAttempt`/`recordGuardDigest`；bindForUse 与 dispatch fence 已 accepted，ACT-009 只消费 |
| CTR-ITEM-03-080 | Model input compile-time test classification | accepted 177行assertions逐字位于`.typecheck.ts`；root strict tsc与Vitest typecheck pool编译；runtime `.test.ts/.test.mts`必须注册`it|test` | TypeScript diagnostic、unused expectation、零typecheck input或空runtime test令治理门失败；无SDK runtime error | full-tree AST scanner + direct tsc；常规Vitest/CI/维护者 | governance contract 1；Model input/StructuredMode schema 1不变 |
| CTR-ITEM-03-081 | Model Catalog module-local core + Admin adapter | Model/Provider domain + Catalog application/Model-owned Port经explicit core index；Admin adapter映射raw DTO/error并组合唯一existing store/ledger；旧四条flat source删除无shim | 既有Model Admin错误逐码不变；unknown仍`RECONCILIATION_REQUIRED`；topology/duplicate-owner违反architecture gate | real Admin mutation/query/delete + AtomicStore/Clock；Resolution/ModelCall/public type consumer；clean-installed package保持unavailable truth | topology 1；Model/Provider/catalog schema 1；package/API/runtime capability不变 |
| CTR-ITEM-03-082 | Provider protocol core + attachment registry adapter | canonical protocol + ProviderAdapter/Registry Ports经explicit core index；adapter组合唯一ITEM-06 registry并保持callback identity；旧三条flat source删除无shim | Provider五码、wire/stream/terminal/cancel/attachment错误不变；topology/duplicate registry违反architecture gate | real ITEM-06 attachment registry + built-in adapters；Resolution/prepared ModelCall consumer；clean-installed package不变 | topology 2；Provider protocol/binding/registry与adapter版本不变 |
| CTR-ITEM-03-083 | Model Resolution core + freeze/Credential adapters | Resolution domain/application + Model-owned Ports经explicit core index；freeze/Credential adapters完整decode raw DTO/error；Catalog/freeze共用唯一stored codec；旧三条Resolution source删除无shim | 十二个Resolution错误集合/retry/recovery不变；durable definition/fingerprint corruption纠正为reconciliation；malformed/foreign/unknown统一reconciliation；topology/duplicate codec/decoder违反architecture gate | real ITEM-06 freeze + Credential inspect + Provider registry；38-row fixture（37行等价+1行显式纠偏）、public/ModelCall/ITEM-05 consumer；clean-installed package不变 | topology 3；Model/Resolution/Provider/Credential schema与package/API/runtime capability不变 |
| CTR-ITEM-03-084 | ModelCall application core + typed dependency Ports | `createModelCallV1`与Tauri-facing ModelNetwork Host Port经explicit core index；六个调用角色具名化；旧两条flat source删除无shim | 既有`MODEL_INPUT_INVALID`与network三态/terminal错误不变；旧路径、core反向边、重复Tauri-facing Port或能力误报违反architecture/capability gate | scripted dispatch baseline + real Tauri Host factory consumer；Operation core types、public type facade；clean-installed package/API projection不变 | topology 4；ModelCall/network/Operation/Resource/Usage schema与package/API/runtime capability不变 |
| CTR-ITEM-03-085 | ModelCall production composition dependency gate（历史，已由CTR-ITEM-03-092/WO-029 revision 28取代） | historical前置审计 | 全部产品前置accepted；current只读CTR-092 revision 28 | 不得作为current开工入口；029 current=`ready/done/accepted`，correction implementation review=`ACCEPT 0/0/0` | dependency-gate 4 retired；029 rev23 implementation review=`REJECT 0/2/0`，04-033已accepted，rev24/25/26 Contract review=`REJECT 0/3/1`、`REJECT 0/1/1`与`REJECT 0/1/1`，rev27 Contract review=`ACCEPT 0/0/0`后topology发现Function↔Model SCC；current revision 28消费05-023 checkpoint `cf1c73f1` |
| CTR-ITEM-03-086 | canonical Provider artifact producer + ResultResource writer | unique canonical result validator + decoder create/consume/finalize + unique finished-artifact full-graph validator；immutable bounded lanes/三terminal union；validated mapper/writer；canonical digest/ID/key literal | canonical validator `PROVIDER_INVALID`只在decoder投影为`PROVIDER_ARTIFACT_INVALID`；forged artifact create=0；too-large/reconciliation与Resource owner错误不变；coherent published drift exact `REVISION_CONFLICT(currentRevision=1)` | OpenAI+Anthropic production transitions→decoder/finished validator/writer→real ResultResource Application；future 029；Usage observation非terminal source | artifact schema/digest 1；design revision 3；04-025 create revision 2已accepted；Provider wire/Resource manifest/public/API不变 |
| CTR-ITEM-03-087 | Provider Usage terminal source + bundle-backed receipt correction | exact Domain/Repository/Application commands；finished artifact + Session/Operation/Attempt + resolution/frozen Model + captured Host Clock→schema/codec 2 receipt；唯一source/receipt identity | 完整foreign→五Usage码；Store envelope绑定owner/ref/codec/value digest且零post-read；source唯一post-inspect且corrupt throw；Operation只收同一真实Usage Application的receiver-preserving exact get view；无latest/cache/第二Application/Store/ledger/Clock/pricing | FX-070 independent literal与结构驱动cases；同Host Clock与Usage Store authority的real Usage+Operation applied/replayed/new-key no_change；future 029 | source contract 1、receipt/codec 2、design revision 3；031`done/accepted`、fresh review `0/0/0`；public/API/runtime不变 |
| CTR-ITEM-03-005 | Usage/cost receipt ledger（P0） | terminal Attempt + exact Model ref + stable providerId + reported/estimated/unknown values/rule version；append immutable receipt、按 exact ref read；不含 time/filter/trend query | `USAGE_UNAVAILABLE`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED` | deterministic append ledger；budget/ModelCall | 历史schema 1已由CTR-087原子替代；current receipt/codec schema 2，P0 canonical usage truth |
| CTR-ITEM-03-006 | `runtime.modelFailoverPolicies`（P1, disabled-by-default） | `freeze/get`；ordered exact resolution receipts、closed eligible codes、`maxAttempts ∈ [1,8]`、positive total budget、explicit `enabled`；返回 immutable exact-ref snapshot；P1 `ModelCallStartInput.failoverPolicyRef` 的首项须等于 active resolution | `FAILOVER_POLICY_INVALID`、`FAILOVER_EXHAUSTED`、`FAILOVER_NOT_ALLOWED`、`IDEMPOTENCY_CONFLICT` | deterministic multi-provider driver；future Agent policy | experimental schema 1；P0 不实现/不 export |
| CTR-ITEM-03-007 | model availability | exact Model ref 或 owner-bound page；derived five-state snapshot | `MODEL_NOT_FOUND`、`MODEL_AVAILABILITY_UNAVAILABLE` | isolated-source availability；native App/ITEM-24 | availability schema 1；P0；no UI route |
| CTR-ITEM-03-008 | explicit fallback advice / confirmation（P1） | canonical failed Operation+Attempt+Model evidence、required capabilities、retry digest；returns exact ready candidates/revision then no-dispatch confirmation receipt | `MODEL_FALLBACK_OWNER_UNAVAILABLE`、`MODEL_FALLBACK_SOURCE_NOT_RETRYABLE`、`MODEL_FALLBACK_NO_CANDIDATE`、`MODEL_FALLBACK_CANDIDATE_STALE`、`MODEL_FALLBACK_NOT_AUTHORIZED` | changing catalog fixture；Function/Agent/ITEM-30 | advice schema 1；P1；never silent/automatic |
| CTR-ITEM-03-009 | usage budget | Runtime/session scope、CAS/key、closed limits + unknown policy；evaluation binds immutable usage refs and proposed maximum | `USAGE_BUDGET_NOT_FOUND`、`USAGE_BUDGET_REVISION_CONFLICT`、`USAGE_BUDGET_EXCEEDED`、`USAGE_BUDGET_UNKNOWN`、`IDEMPOTENCY_CONFLICT` | monotonic usage ledger；ModelCall/Function/Agent | budget/decision schema 1；denial before dispatch |
| CTR-ITEM-03-010 | model diagnostic（P1） | exact Model ref、fixed minimal connectivity probe、session/key/deadline；through normal Operation/Host policy；durable receipt/history | `MODEL_DIAGNOSTIC_NOT_FOUND`、`MODEL_DIAGNOSTIC_CAPABILITY_UNSUPPORTED`、`MODEL_DIAGNOSTIC_DENIED`、`MODEL_DIAGNOSTIC_TIMEOUT`、`MODEL_DIAGNOSTIC_CANCELLED`、`MODEL_DIAGNOSTIC_INTERRUPTED`、`MODEL_DIAGNOSTIC_PERSISTENCE_FAILED` | scripted diagnostic；native App/ITEM-24 | diagnostic schema 1；P1 independent release gate；no UI route |
| CTR-ITEM-03-011 | local/custom OpenAI-compatible endpoint（P1） | typed locator + exact adapter/model refs + CAS/key → Host-issued opaque endpoint snapshot/binding receipt；HTTPS public或 HTTP(S) loopback only | `MODEL_ENDPOINT_INVALID`、`MODEL_ENDPOINT_DENIED`、`MODEL_ENDPOINT_NOT_FOUND`、`MODEL_ENDPOINT_REVISION_CONFLICT`、`MODEL_ENDPOINT_BINDING_STALE`、`MODEL_ENDPOINT_UNAVAILABLE` | Host URL-policy matrix + loopback server；local model/custom provider | endpoint schema 1；P1；M-09 owner |
| CTR-ITEM-03-012 | usage detail/trend query（P1） | Runtime-derived owner、time/model/provider filter、`limit ∈ [1,200]`、cursor；只读 CTR-ITEM-03-005 receipts → stable page/summary | `USAGE_QUERY_INVALID`、`CURSOR_INVALID`、`USAGE_UNAVAILABLE` | deterministic ledger projection；diagnostics/App analytics adapter | query schema 1；P1；U-01 owner；不改变 receipt truth |
| CTR-ITEM-03-013 | internal OpenAI Chat Completions adapter | exact canonical request + text/tool/native-structured capability receipt → deterministic route/body/state；strict SSE→canonical delta/usage/terminal + safe status/error mapping | `PROVIDER_INVALID`、`PROVIDER_CAPABILITY_INVALID` and closed `ProviderFailure` codes including `CONTENT_FILTER|PROTOCOL` | focused fixture regression + strict TypeScript/scoped whitespace；scripted frames、ModelCall composition | provider `openai` adapter `1.0.0`；Responses API/多模态须新version |
| CTR-ITEM-03-014 | internal Anthropic Messages adapter | exact canonical text/client-tool/native-structured request + required max tokens → deterministic route/body/state；strict named SSE/content-block/cumulative usage/terminal + bounded unknown-event/error mapping | `PROVIDER_INVALID`、`PROVIDER_CAPABILITY_INVALID` and closed `ProviderFailure` codes including `CONTENT_FILTER|PROTOCOL|UNKNOWN` | focused fixture regression + strict TypeScript/scoped whitespace；scripted frames、ModelCall composition | provider `anthropic` adapter `1.0.0`；thinking/server Tool/resource须新version |
| CTR-ITEM-03-015 | internal portable OpenAI-compatible Chat Completions adapter | exact canonical text/tool/validated-json request + conservative capability receipt → deterministic legacy-compatible route/body over accepted shared core；strict reasoning/text/tool/usage/SSE→canonical events and safe failure | `PROVIDER_INVALID`、`PROVIDER_CAPABILITY_INVALID` and closed `ProviderFailure` codes including `CONTENT_FILTER|UNAVAILABLE|PROTOCOL` | focused fixture regression + strict TypeScript/scoped whitespace；complete DeepSeek-shaped fixture、ModelCall/custom endpoint composition | provider `openai-compatible` adapter `1.0.0`；native schema/reasoning control/provider extensions须新version |
| CTR-ITEM-03-061 | Tauri factory `execute` live send + Channel frames（ACT-012 父页） | 十九键 payload + invoke `schemaVersion`/`payload`/`frames`；assert_active 在 DNS 前；planted 或 live DNS；012-W 分类；TLS/HTTP write；Channel `value` `{schemaVersion,dispatchReceiptRef,sequence,frame}`；body 1..65536、累计 8388608 | `MODEL_INPUT_INVALID`、`NETWORK_DENIED`、`NETWORK_ENFORCEMENT_UNAVAILABLE`、`MODEL_TIMEOUT`、`MODEL_CANCELLED`、`MODEL_NETWORK_TIMEOUT`、`MODEL_NETWORK_CANCELLED`、`RECONCILIATION_REQUIRED`、012-V/`HOST_*` | `FX-ITEM-03-053` planted/fake I/O；不得当 012-H 脚本化 execute 已通 | send schema 1；无第五 command；44/14；`FX-ITEM-03-022` 禁止占用 |

## Model Call ownership 与状态

1. `ModelCallApi.start` 调用 ITEM-04 `OperationCommandPort.prepare(kind="model_call")`。same-key replay 由 `disposition` + `operation.state` 判定 join/terminal replay；ITEM-03 不发明 `prepareOrReplay`。public `OperationHandle<T>` 由 ACT-019/014 包装 `committedOperationRef`。
2. 每次 dispatch 重跑 ACT-008 `prepareUse`。ITEM-03 把 `receiptDigest + frozenBundleRef + frozenBundleReceiptDigest + capabilityRequirementDigest + capabilityFingerprint + modelUseDigest + providerLeaseDigest` 纳入自己的 `dispatchFingerprint`。receipt 无 Policy proof，也不发明 `recordGuardDigest`。
3. dispatch fence 固定为 `prepareAttempt` 之后的 `markDispatched`；只有 `disposition="applied"` 授权该 caller 一次 transport execute。禁止 `beginAttempt`。
4. ITEM-03 不 append journal、不 mint sequence/cursor。safe event 由 ITEM-04 从 command fact 派生 eventIntent。Provider 正文只在 adapter `finalize` 后一次 `ResultResourceApi.create`。
5. terminal result/usage/resource refs 通过 ITEM-04 `settleAttempt` 原子提交。dispatch 后结果未知时只能 `markAttemptUnknown`。
6. 若 Runtime/Session 有 active UsageBudget，ITEM-03 在 `markDispatched` 前自动计算 CTR-ITEM-03-009 decision；`deny` 不 dispatch，`allow_with_warning` 必须进入安全 event metadata。该 budget 切片属于 ACT-017，不是 ACT-010 P0 实现范围。

## Limits、errors 与版本

- message count `∈ [1, 1024]`；inline UTF-8 part 每项最大 256 KiB；更大或 binary 必须 exact ResultResource ref；总 canonical request metadata 最大 1 MiB。
- timeout：connect `∈ [100, 120000]ms`、idle `∈ [100, 300000]ms`、total `∈ [100, 1800000]ms`，且 `connect≤total`、`idle≤total`。
- stream canonical event 顺序：`started`，零或多 `text_delta|reasoning_metadata|tool_call_delta`，零或一 `usage`，恰好一个 `finished|failed|cancelled|reconciliation_required`。
- `ModelCallOptions` 是 closed input。`maxOutputTokens` integer `1..2147483647`；`temperature` finite `0..2`；`topP` finite `0..1`；`seed` integer `-2147483648..2147483647` 且非 `-0`。显式 `stopSequences` items `1..64`、每项 UTF-8 `1..1024`、总 bytes `1..16384`，保持顺序与 duplicate。absence 不等于 provider default；空 Tool 的 effective choice 固定 `none` 且 parallel=false，非空且未给 choice 时固定 `auto` 且 parallel=false。`options.maxOutputTokens` 是 Provider request 值，`budget.maxOutputTokens` 只是上限，前者必须 `<=` 后者且 budget 不 clamp。adapter/model capability 必须逐字段声明范围；显式字段缺失支持、超范围、required max absent、exact toolRef 不在 frozen definitions、`parallelToolCalls=true` 不受支持或 reasoning effort 不受支持，均在 `markDispatched` 前稳定拒绝，provider call count=0。success `unsupportedFields` exact `[]`。禁止删字段、改默认、按 provider 名猜支持或把 required tool choice 降为 auto。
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

### CTR-ITEM-03-092 — M2 ModelCall production source

**Surface：** source-internal `model/adapters/m2-model-call-source.ts#createM2ModelCallSourceV1`、`createM2AcceptedModelRuntimeBindingV1`、`invalidateM2AcceptedModelRuntimeBindingV1`、opaque `M2AcceptedModelRuntimeBindingV1`、`M2ModelCallSourceV1`、`M2ModelCallStartInputV1`与`M2ModelCallTerminalV1`；`model/adapters/m2-model-call-schema-resolution.ts`只导出source-internal `createM2FrozenToolSchemaResolverV1/createM2StructuredOutputContractResolverV1`。Model-owned `M2FrozenToolSchemaResolverPortV1`、`M2StructuredOutputContractResolverPortV1`、schema-bearing DTO、`M2ModelNetworkAuthorityPreparationPortV1`、Operation anti-corruption union及receipt/input纠偏只属于`model/core/ports/model-call.ts`与`model/core/application/call-model.ts`。无package export、global composition、`PrologueHost` feature Port或Runtime capability。

**输入 / 输出：** `start`输入是exact schema-1 object，required keys恰为`schemaVersion,sessionRef,operationId,attemptId,selection,requiredCapabilities,messages,options,structuredMode,timeouts,idempotencyKey`，optional只允许`frozenTools,signal`。`frozenTools` present时exact keys=`bundle,tools`，且只能携带accepted ITEM-14 metadata/ref/fingerprints/digests，caller不得携带`CompiledJsonSchemaV1`。029的bundle DTO没有operation scope字段，因此只接受可由`resolveForUse`以operationRef absent验证的session-scoped Tool bundle；ITEM-14 operation-scoped owner receipt在本source必须closed拒绝，不得拿current Operation ref猜scope。source必须在包括`operations.prepare`在内的第一次dependency call前closed project并fresh freeze整个nested graph，拒绝extra/symbol/accessor/inherited/Proxy/cycle/sparse array与非法optional presence；`signal`只允许真实`AbortSignal`。validated frozen bundle/tools先进入accepted metadata projector，再经`toolSchemas.resolve`从same accepted frozen-use snapshot取得完整input schema并按原序形成Provider tool definitions；non-none `structuredMode.outputContract`经Model-owned `contractSchemas.resolve`调用composition注入的05-023 owner resolver object，从closed五键owner result取得完整compiled schema并形成Provider structured output。source保留validated mode/Contract relation，Resource发布后仍只按accepted `structuredOutput.finalize({schemaVersion,resultRef})`调用既有Contract-bound service，不扩张foreign finalize签名。frozenTools absent或structured none才分别得到`[]/{kind:"none"}`，对应resolver call=0；禁止占位覆盖合法输入或凭fingerprint/fixture造schema。caller不含`operationRef/attemptRef`、resolved model/provider、compiled schema、receipt、21键Host execute、secret、Host/bridge/fetch/callback；这些值只从accepted owner输出生成。terminal exact union为：`completed{schemaVersion,kind,operationRef,attemptRef,resultResourceRef,usageReceiptRef,receiptDigest}`；`failed{schemaVersion,kind,operationRef,attemptRef,code,resultResourceRefs,usageReceiptRefs,receiptDigest}`；`cancelled{schemaVersion,kind,operationRef,attemptRef,code,resultResourceRefs,usageReceiptRefs,receiptDigest}`；`reconciliation_required{schemaVersion,kind,operationRef,attemptRef,stage,inspectRefs,receiptDigest}`，其中`inspectRefs` exact required keys=`resultResourceRefs,usageReceiptRefs`、optional只允许`networkPreparationRef,dispatchReceiptRef`。拿到owner-confirmed Operation/Attempt前的invalid/reconciliation以safe error reject；其后只返回terminal union。

Factory exact keys恰为`schemaVersion,runtimeBinding,operations,resolution,modelInput,toolSchemas,contractSchemas,credential,resultResources,usage,structuredOutput`。nested exact method sets分别为Operation=`prepare,prepareAttempt,markDispatched,settleAttempt,markAttemptUnknown,cancel,replayTerminal`、Resolution=`resolve,prepareUse`、Input/ToolSchemas/ContractSchemas=`resolve`、Credential=`authorizeUse`、ResultResource=`create`、Usage=`commit`、Structured Output=`finalize`；factory只接受own enumerable data methods、构造时捕获method+original receiver并冻结，拒绝extra/symbol/inherited/accessor/Proxy。`cancel`只投影accepted Session `OperationCommandPort.cancel`的running+prepared Attempt terminal edge；`replayTerminal`只投影accepted CTR-ITEM-04-128只读use case，不是mutation method且不进入command-kind union。Provider不是factory dependency：source只从`resolution.prepareUse`返回的validated provider lease closed decode exact `descriptor,prepare,consume,cancel,finalize,classify`并捕获当次adapter+receiver。Resolution/Input/Credential直接使用accepted owner窄DTO；ResultResource、Usage、Structured Output分别使用accepted writer/terminal/finalize signature，不重新声明foreign payload。

Tool resolver input exact四键=`schemaVersion,sessionRef,bundle,tools`；result exact五键=`schemaVersion,bundleRef,receiptDigest,capabilityContextDigest,toolDefinitions`；definition exact八键=`toolRef,name,description,inputSchema,inputSchemaFingerprint,outputSchemaFingerprint,snapshotDigest,useDigest`。`createM2FrozenToolSchemaResolverV1({schemaVersion:1,toolUse})`只接受一方法窄Port；production trusted root从accepted ITEM-14 `createToolFreezeService`捕获`resolveForUse`与original receiver后构造该Port。resolver按caller frozen order逐项以same bundle/session/ref/context调用一次，operationRef absent，故只允许session-scoped frozen bundle；operation-scoped owner receipt必须closed拒绝且不得猜current Operation ref。它closed decode live `FrozenResourceUseLease<"tool",CanonicalToolManifestV1>`，核对bundle/receipt/resource/context/use、snapshot ref/fingerprint、manifest id/title/input+output fingerprints，再以Kernel `validateCompiledJsonSchemaOutputV1`验证manifest完整input schema。不得读Tool Store、用catalog/latest、接受caller schema或从fingerprint合成schema。任一stale/missing/tombstone/mismatch/malformed=`MODEL_TOOL_DEFINITION_STALE`且Provider prepare=0。

Contract resolver input exact两键=`schemaVersion,outputContract`；result exact五键=`schemaVersion,outputContract,compiledSchema,schemaFingerprint,definitionFingerprint`。`createM2StructuredOutputContractResolverV1` factory input exact keys=`schemaVersion,outputContractSchemas`；`outputContractSchemas`在Model本地只按unknown一方法object处理，closed要求direct own enumerable data key恰为`resolve`且为function，factory捕获method+original receiver。01-026 trusted composition从accepted `createOutputContractSchemaResolverV1({schemaVersion:1,contracts:actual ContractAdminServiceV1})`构造actual Function resolver，再以object注入本factory；029不改composition。Model resolver把原始exact `{schemaVersion:1,outputContract}`交foreign `resolve`恰一次，不在await后重读object/method。success必须closed decode exact五键、要求schemaVersion=1、same exact outputContract、Kernel `validateCompiledJsonSchemaOutputV1`通过、`compiledSchema.schemaFingerprint===schemaFingerprint`且`definitionFingerprint`为canonical sha256；随后按值fresh-copy/freeze返回现有M2五键DTO。Model不得读取definition/limits，不得调用或捕获Contract get/compiler，不得维护第二schema reader/canonicalizer，也不得从static value/type import、export-from、TypeScript `importType`、dynamic import或`require`产生任何Function module specifier；`import type`不例外。

Foreign error只closed读取safe三元组`code,retry,recovery`，不读取message/stack/cause/raw body。exact `OUTPUT_CONTRACT_STALE/never/refresh_ref`唯一映射existing `MODEL_INPUT_RESOURCE_STALE`；exact `OUTPUT_CONTRACT_RESOLVER_INVALID/never/recompose_runtime`、`OUTPUT_CONTRACT_INPUT_INVALID/never/fix_input`、`OUTPUT_CONTRACT_RELATION_MISMATCH/never/reconcile`以及unknown/malformed/hostile throw统一映射existing `M2_SCHEMA_OWNER_RELATION_MISMATCH`，由owner-confirmed pair进入`reconciliation_required/input`。任何失败Provider prepare/credential/authority/network=0且无raw body/cause泄漏。direct integration test必须actual构造05-023 resolver+actual Contract Admin service覆盖active output success与active input-direction relation mismatch；structured none必须Function resolve=0。fixture只提供owner mutation/input，不返回candidate expected schema。

上述Model-owned adapter只映射accepted foreign owner，不改变owner：Tool manifest/schema/frozen-use归ITEM-14，Contract schema/compiler/get/relation归ITEM-05的05-023 owner resolver，terminal durable replay evidence归ITEM-04。direct predecessor `WO-ITEM-05-023`已`done/accepted`且checkpoint=`cf1c73f1`；revision 28已`ready/done/accepted`，首次implementation review=`REJECT 0/1/0`（revoked Proxy raw TypeError），correction review=`ACCEPT 0/0/0`。实现证明accepted resolver兑现exact DTO，Model Function specifier=0且05-023 diff=0。

dispatch前顺序唯一为whole-input projection→Operation prepare/prepareAttempt pair→一次`replayTerminal`→Resolution/Input→optional Tool/Contract resolver→schema-bearing Provider request prepare。replay success直接按final pair/evidence返回且后续owner/mutation call=0；只有该exact read的accepted `INVALID_TRANSITION`继续。任一resolver未取得owner-valid完整schema时Provider prepare/Credential/authority/network call=`0`。dispatched终态控制顺序唯一为`Provider consume/finalize → authority complete → ResultResource create → structuredOutput finalize → Usage commit → Operation settle`；Provider finished/failed/cancelled/stream-loss均先finalize为canonical terminal artifact，再完成authority。authority未settled或reconciliation-required时后三个durable owner和Operation call=`0`。authority、ResultResource、Usage、Operation四个durable owner的commit response-loss只用各owner same-key replay/inspection证明，保留已closed确认的refs/digests/evidence，不把throw当未提交、不越过unknown前驱、不重跑network或Provider finalize。Structured Output不确定保留Resource evidence并进`structured_output` reconciliation；Operation settle永远最后，settle不确定只进`operation_settle` reconciliation。

新增authority Port exact methods=`prepare,inspectBinding,recoverPrepared,complete`。prepare input root=`schemaVersion,currentAttempt,target,request,dispatch`，其中dispatch exact一键=`idempotencyKey`；closed字段与reason闭集逐字以WO revision 23为准。`inspectBinding` input exact=`schemaVersion,authorityBindingRef`，success exact十三键=`schemaVersion,kind,authorityBindingRef,authorityBindingDigest,attemptRef,sandboxLeaseRef,policyReceiptRef,originalPreparedEffectRef,dispatchFenceRef,dispatchFingerprint,phase,receiptDigest,storeRevision`，phase闭集逐字归WO。prepare result仍为closed `authorized|deny|ask|unavailable|error`，authorized exact十二键并携带stable `authorityBindingRef/authorityBindingDigest`、`originalPreparedEffectRef`、owner-returned `currentEffectRef`及stored唯一`dispatchFingerprint`；其他variant不含fingerprint。recoverPrepared input exact=`schemaVersion,currentAttempt,authorityBindingRef,originalPreparedEffectRef,currentEffectRef`；complete input另带stored binding digest、Fence/fingerprint/idempotency key。Model source必须用accepted guard/dispatch owners，以authorized返回的original Effect/Fence重算fingerprint并逐字核对后才可network prepare；先调captured `authority.inspectBinding`取得stored digest/original lineage，才调10-011 lineage inspector并进入recoverPrepared/complete。legacy `ModelNetworkHostPort.inspect(preparationRef)`不得代替该步骤。transport/SQLite failure不能伪装not-found，caller/provider不能提供fingerprint、任一authority/lifecycle ref或Host receipt fact。

01-026只用accepted Effect APIs与同一个captured `store/runtimeOwner`。顺序固定：Effect prepared→Policy；deny/ask只terminal prepared。allow先Sandbox capabilities/apply/assert，再issue/inspect绑定`prepared.revision+2` planned dispatching ref与execute hash的Fence；此时以revision-1 `originalPreparedEffectRef`、Sandbox/Policy、target/request、`originalPreparedAttemptRef`与Fence调用accepted guard/dispatch owners，只产生一个canonical fingerprint。original prepared Attempt revision必须`<=2_147_483_646`，max revision在durable bind前fail closed。随后必须调用029 Host owner把original prepared Attempt、Sandbox/Policy/original Effect/Fence refs与该fingerprint durable bind为`bound@1`并inspect exact stored relation，才可authorize-by-policy到expected revision+1、`persistEffectBeginDispatchV1`到expected revision+2并exact inspect `dispatching+fenceRef`。authorized result返回stored fingerprint，Model用相同original facts重算核对；current successor Effect不进入guard/preparation/fingerprint/authorityDigest/binding digest，仅进入Host execute live-check。markDispatched applied返回的live Attempt只进入Host execute及后继terminal；Host checked核对same id + direct successor，不改stable row。active/terminal durable receipt由Host validated phase+stored original checked successor投影，Model再与Session owner current exact核对。current Sandbox none在authorize前稳定unavailable。prepared阶段失败才可Fence→Sandbox→Policy revoke再cancel；authorize后禁止prepared-terminal cleanup，authorize/begin-dispatch response-loss只用same-key replay与prepared/expected authorized/expected dispatching exact refs分类，保留authority并resume。

JS producer逐字验证cross-owner facts，Host execute仍live-check四ref。production truth固定在SQLite `model_network_dispatch_claims`唯一row；prepared与normal dispatch先以`ownerDigest+authorityBindingRef`调用`inspectBinding`，由stored snapshot取得唯一`authorityBindingDigest+originalPreparedEffectRef`，再用same stable ref/digest进入dispatch inspection/complete。caller不预知digest，current Effect revision、current Runtime/Attempt revision、receipt与latest均不得成为key。row immutable保存revision-1 original Effect ref、Fence/fingerprint与Sandbox/Policy refs；current Effect exact ref不写第二row/key。stored original runtime只约束prepare/execute mutation。new Runtime只发inspection request，没有dispatch/settle authority；若row active且attested Host epoch已变化，Host row owner在inspect transaction内部唯一CAS `active@4→unknown/HOST_RESTARTED@5`，并发loser/retry只reload stored terminal或unknown。Host dispatch ref不能冒充Effect receipt或current lineage。

durable producer逐字以WO revision 23 §6.1为准：existing inspect command保留legacy分支并增加`bind_prepared_authority|inspect_authority_binding|inspect_dispatch`三种closed operation；Tauri durable adapter method set=`bindPrepared,inspectBinding,inspect`，authority producer的`inspectBinding`只委托该adapter method。existing `model_network_prepare_v1`只接受两个互斥closed key set：legacy七键逐字不变；M2十键只add `authorityBindingRef,authorityBindingDigest,dispatchFingerprint`，key set自身就是discriminator。M2 bind/prepare以UTF-8 ID `1..249` bytes且revision`1..2_147_483_646`的original prepared Attempt exact核对`bound@1`；250-byte ID与max revision均在row mutation前拒绝。21键execute的Attempt必须是same-id direct successor，Host在外网写前checked核对revision `stored+1`，但不写回row或改变任何stable digest。active/terminal durable inspection只在phase证明同一Host execute已过direct-successor门后，以receipt-safe stored original id和checked `revision+1`投影与live execute byte-exact相同的`dispatchReceiptRef`；它不恢复current Attempt，Model仍以Session owner current ref exact核对。overflow、250-byte retained id、foreign runtime/missing/corrupt/non-bound/digest/relation均closed，不scan Attempt、不latest/list/heuristic。`inspectBinding({schemaVersion,authorityBindingRef})`只凭closed stable ref精确读取任意row phase，返回stored digest/original Effect/Attempt/Sandbox/Policy/Fence/fingerprint/receipt/revision safe snapshot，不要求caller digest、不做latest/list/scan；foreign/missing/corrupt/response-loss逐字closed。command/capability/ACL/bridge与counts不变。

row为exact二十四列、one partial unique authority-binding index；fresh database直接建current shape，legacy exact六列open原子追加十八nullable列+index，current exact shape只核对，三路各自在单个`BEGIN IMMEDIATE` transaction内完成exact table/PK/column/index验证后commit。unknown/half shape/DDL failure整事务rollback，禁止fresh两阶段commit或command-time migration。`model_network_dispatch.rs`唯一拥有authority binding/receipt digest、SQL/CAS与outward四态。每次bind replay、prepare exact-bound assertion、binding/dispatch inspect与mutation都从stored immutable columns重算authority digest并与stored column逐字一致，不能只信stored digest。七phase exact为`bound@1|claimed@2|dispatching_ambiguous@3|known_not_dispatched@4|active@4|terminal@5|unknown@5`，逐phase terminal/reason/receipt/epoch presence服从WO exact表；active/terminal另要求stored original revision可checked-add one，并只投影receipt，不写live ref column或修改stable digest；任一漂移/overflow closed。terminal receipt preimage仍绑定同一stable original facts。composition/citation/ref/consumer/Mock不能生成或覆盖Host事实。

Host execute internal DTO exact升级为21键并按此序closed decode：`schemaVersion,attemptRef,ref,networkRequestDigest,guardDigest,receiptDigest,dispatchFingerprint,authorityBindingRef,authorityBindingDigest,useTokenRef,credentialRef,sandboxLeaseRef,policyReceiptRef,effectRef,dispatchFenceRef,targetFingerprint,connectTimeoutMs,idleTimeoutMs,totalTimeoutMs,requestBodyDigest,body`。existing `effectRef`保留，仅供accepted Fence/Effect current live-check；新增stable binding二键仅供durable row lookup/CAS。Host先验证stored binding/immutable facts与original revision可checked-add one，再验证request Attempt等于same-id checked successor、`effectRef.id`与original lineage相同，最后由Tauri `lib.rs` existing touch验证current Effect revision/Fence；old19、missing/extra/malformed、overflow或relation drift都在外网写前拒绝。live execute receipt用request Attempt；active/terminal inspection receipt用validated phase+stored checked successor，二者byte-exact且均不构成Attempt authority。schemaVersion、command、capability、ACL、bridge method、public/API不变。

`createM2AcceptedModelRuntimeBindingV1` exact input=`schemaVersion,runtimeIdentity,verifiedHostIdentity,modelNetworkHost,authorityPreparation,effectLineage`。它对已由trusted composition root验证并本地持有的两个identity制作frozen closed copy，捕获Host `prepare/execute/inspect/cancel`、authority `prepare/inspectBinding/recoverPrepared/complete`与10-011 `effectLineage.inspectCurrent` original receivers，再以Model模块私有`unique symbol` brand + active `WeakSet` + payload `WeakMap`创建opaque binding；outward enumerable仅`schemaVersion:1`。01-026只能调用accepted ITEM-10 factory取得lineage Port，不能import Effect codec/decoder或直读Atomic Store row。WeakSet只证明Model factory origin，不声称结构型identity/Port有额外provenance。其余plain-copy、capture、invalidate、new attachment与错误语义不变；029不向`PrologueHost`加字段。

七个既有runtime role保持，新增两个只读schema role；`networkAuthority`消费captured `prepare/inspectBinding/recoverPrepared/complete`，opaque payload另捕获10-011 Effect lineage inspection。新增Model core declarations全部经`model/core/index.ts` exact named投影；两个M2 adapter不得deep import`model/core/application|ports|domain`。`runtimeBinding` internal type exact为`M2AcceptedModelRuntimeBindingV1`。whole-input projector在任何dependency前要求caller Attempt ID UTF-8 `<=249` bytes；normal complete与restart都先以original idempotency key只重建stable ref并调用`authority.inspectBinding`取得stored original facts，再由ITEM-10 owner投影current exact Effect。completion live Attempt只与stored original比较kind+id并由Session owner state证明。active/terminal inspection的Host receipt还必须逐字段等于从Session current Attempt投影的`mndisp:<id>@revision`，Model不得从stored original自行加一。Operation每个receipt都更新current pair；receipt historical refs不得进入后续命令，mark前显式冻结的original prepared Attempt仅用于stable network authority。replayed/no-change current prepared命中bound时用Model cancelled terminal fingerprint和domain-separated key调用accepted Session cancel，owner receipt确认current cancelled pair后authority complete，schema resolver/network prepare/mark/execute=`0`。无bound才走普通prepare；bind/mark/execute response-loss与restart matrix逐字归WO revision 23。

恢复证据严格分lane：Rust storage/Host integration runner直接用`model-network-dispatch-inspection.v1.json`驱动file-backed SQLite，真实drop/reopen Store+Host并更换attested epoch，只证明durable row/schema/digest/phase/epoch、active/terminal checked-successor receipt、overflow门与Host adapter行为；TypeScript runner只用`model-call-prepared-authority-recovery.v1.json`录制的Host/Effect owner closed snapshots，销毁旧source/binding后创建new Runtime identity/new opaque binding，只证明production source的bootstrap→lineage→recover/complete、Session-current→Host-receipt exact核对、cancel与zero-execute控制流及closed adapter parity。TS不证明SQLite/Host durability，也不得做revision arithmetic；Rust不证明TS source恢复或current Attempt authority。两者不得合写成单一cross-language end-to-end，也不得按case-name选择expected。现有Vitest与Cargo integration targets足够，不新增runner/state source。

owner `OperationMutationReceipt`只由`model/core/application/call-model.ts#projectM2OperationMutationFactV1`closed decode并投影Model union：`applied{schemaVersion,disposition,commandKind,commandFingerprint,currentOperationRef,currentAttemptRef?}`；`replayed{schemaVersion,disposition,commandKind,commandFingerprint,historicalOperationRef,historicalAttemptRef?,currentOperationRef,verifiedAttemptRef?}`；`no_change{schemaVersion,disposition,commandKind,commandFingerprint,currentOperationRef,verifiedAttemptRef?}`。command kind闭集恰为`prepare-operation|prepare-attempt|mark-dispatched|settle-attempt|mark-unknown|cancel-operation`，method逐项映射；cancel只消费accepted五键input并证明current cancelled pair。command fingerprint只验证canonical sha256并原样保留ITEM-04 owner值，Model不重算foreign private preimage。`prepare`所有Attempt字段absent；其余五个Attempt命令分别要求applied current、replayed historical+verified、no_change verified字段present。算法必须核对expected command kind、Model operation/session关系与dense unique `operation.attemptRefs`；applied要求committed等于current projection且changed ref包含于projection，replayed只把committed/changed当historical并从同一current projection按本命令Attempt id恰好匹配一次，no_change要求committed等于current且changed absent后同法验证。不得调用latest/get/list/repository或按最大revision选择；新命令只消费current/verified pair，historical ref永不授权dispatch。markDispatched非applied时execute=0并inspect/reconcile。adapter不得复制method-kind、receipt/presence table或projector。

pre-settle command的opaque `terminalFingerprint`唯一由`model/core/application/call-model.ts#computeM2ModelCallSettlementIntentFingerprintV1`计算，tag=`prologue-m2-model-call-settlement-intent-v1\0`；它与public terminal helper使用相同FRAME/encoder limit数值但独立tag/常量。exact preimage为：completed=`[1,"settle-attempt","completed",preOperationRef,preAttemptRef,terminalResultRef,resultResourceRefs,usageReceiptRefs,usageReceiptDigests]`；failed=`[1,"settle-attempt","failed",preOperationRef,preAttemptRef,errorCode,false,true,resultResourceRefs,usageReceiptRefs,usageReceiptDigests]`；cancelled=`[1,"settle-attempt","cancelled",preOperationRef,preAttemptRef,reasonCode,resultResourceRefs,usageReceiptRefs,usageReceiptDigests]`；authority-bound cancel=`[1,"cancel-operation","authority-bound-not-dispatched",preOperationRef,preAttemptRef,"MODEL_CANCELLED","model-authority-bound-not-dispatched",authorityBindingRef,authorityBindingDigest,[],[],[]]`。exact-ref arrays必须fresh frozen、dense、unique并保持owner-confirmed顺序；Usage digest arrays只要求fresh frozen、dense/bounded、canonical sha256 grammar并与Usage refs等长，允许不同Usage refs按位置携带相同digest。authority-bound cancel与其他pre-settle command都不得调用public terminal helper。该intent只绑定same-command幂等，不返回caller、不作为Host/Policy/Effect/Fence authority，也不得与public digest比较相等。

public terminal `receiptDigest`只由`model/core/application/call-model.ts#computeM2ModelCallTerminalDigestV1`计算，绝不接受caller/owner/Host digest；adapter不得复制tag/FRAME/limits/hash实现：`sha256(UTF8("prologue-m2-model-call-terminal-v1\0") || FRAME(encodeCanonicalJsonValueV1(preimage).bytes))`。preimage保持dense tuple：completed=`[1,"completed",operationRef,attemptRef,resultResourceRef,usageReceiptRef]`，failed/cancelled=`[1,kind,operationRef,attemptRef,code,resultResourceRefs,usageReceiptRefs]`，reconciliation=`[1,"reconciliation_required",operationRef,attemptRef,stage,[networkPreparationRef|null,dispatchReceiptRef|null,resultResourceRefs,usageReceiptRefs]]`，absent optional编码`null`。refs arrays沿owner-verified frozen order且无duplicate。completed/failed/cancelled只在Operation owner确认final pair、全部适用后置owner闭合后、return前算一次；settle/cancel command构造路径禁止调用该helper。response-loss/restart用同durable final facts重建同preimage，replay byte-identical。该digest只证明Model terminal内容，不是ITEM-04 command fingerprint或任何安全authority。

跨进程restart固定在`prepare + prepareAttempt`取得owner-confirmed current pair后、任何Resolution/Schema/Credential/authority/network前调用一次`operations.replayTerminal({schemaVersion:1,operationRef:currentOperationRef})`。仅该exact read返回accepted `INVALID_TRANSITION`时表示nonterminal且该错误不向外返回；其他Operation transition error仍进入reconciliation。success必须closed decode CTR-128且Operation/Attempt exact等于current pair。Model terminal不接受zero-attempt。completed要求`terminalResultRef` present、`resultResourceRefs`恰为长度1且唯一元素逐字段等于它、`usageReceiptRefs`与`usageReceiptDigests`各恰为长度1并按位置绑定；failed/cancelled保留owner顺序的有界arrays。所有exact-ref arrays fresh frozen、dense、unique；Usage digest array fresh frozen、dense/bounded、canonical sha256 grammar且与refs等长，允许不同Usage refs按位置携带相同digest。cancel reason只允许`MODEL_TIMEOUT`、`MODEL_CANCELLED`或internal `model-authority-bound-not-dispatched→MODEL_CANCELLED`。任一malformed/foreign/unknown code或relation drift只返回reconciliation；成功直接用final pair/evidence计算public terminal并返回，其他dependency/mutation call=0。stored settlement fingerprint由ITEM-04验证为aggregate/Attempt terminal relation，只作为opaque evidence，Model不从final refs反推pre-settle pair或重算intent。

**稳定错误：** factory raw dependency或非member copied binding唯一映射现有Model错误`MODEL_INPUT_INVALID`；active binding失效由Model source统一映射`RECONCILIATION_REQUIRED`。`RUNTIME_NOT_READY`只属于01 Runtime facade在调用进入Model之前关闭ready gate的结果，不是03 module failure；03不得返回`RUNTIME_IDENTITY_REJECTED`。outward failure闭集恰为`MODEL_INPUT_INVALID | MODEL_INPUT_RESOURCE_STALE | MODEL_INPUT_RESOURCE_UNSUPPORTED | MODEL_INPUT_RESOURCE_UNAVAILABLE | MODEL_RESOLUTION_DENIED | MODEL_RESOLUTION_AMBIGUOUS | MODEL_REF_STALE | MODEL_CAPABILITY_MISMATCH | MODEL_OPTION_UNSUPPORTED | MODEL_TOOL_DEFINITION_STALE | MODEL_TOOL_CHOICE_UNAVAILABLE | IDEMPOTENCY_CONFLICT | CREDENTIAL_NOT_FOUND | REAUTH_REQUIRED | CREDENTIAL_UNAVAILABLE | ATTACHMENT_MISSING | ATTACHMENT_MISMATCH | NETWORK_DENIED | NETWORK_ENFORCEMENT_UNAVAILABLE | PROVIDER_ERROR | OUTPUT_VALIDATION_FAILED | USAGE_UNAVAILABLE`；cancelled只允许`MODEL_CANCELLED | MODEL_TIMEOUT`；reconciliation stage闭集为`operation_prepare | attempt_prepare | resolution | input | provider_prepare | credential_authorize | dispatch_prepare | network_prepare | dispatch_mark | network_execute | provider_finalize | result_resource | structured_output | usage_commit | operation_settle`。逐码映射：input/timeout-option/tool与Credential/Operation/Provider invalid→`MODEL_INPUT_INVALID`；input resource、resolution/ref/capability、option/tool、credential、attachment本域码同码；任一idempotency conflict→`IDEMPOTENCY_CONFLICT`；network revoked→`NETWORK_DENIED`，authority/unavailable/send-closed→`NETWORK_ENFORCEMENT_UNAVAILABLE`，timeout/cancel→对应cancelled；Provider failed/artifact invalid或too-large→`PROVIDER_ERROR`；structured/Resource invalid、too-large、integrity→`OUTPUT_VALIDATION_FAILED`；Usage unavailable同码；exact `operations.replayTerminal` read的accepted `INVALID_TRANSITION`仅表示nonterminal并继续；network not-found/mismatch、storage corrupt、Operation not-found/revision、除该exact replay exception外的transition/retry、其余owner/raw unknown/malformed→`RECONCILIATION_REQUIRED`。source只重建frozen safe `ModelDomainError`，不透传cause/context；safe context只有bounded refs/digests/stage，不含secret、正文、request body、raw frame、URL query、header或绝对路径。

**Mock / 消费方：** production source与deterministic Mock/TestKit共用schema/factory/terminal/error/ordering/recovery conformance；Mock不证明Host secret、TLS、DNS/SSRF或OS sandbox。直接消费者为`WO-ITEM-05-021`与唯一integration writer`WO-ITEM-01-026`；01-026前clean-installed capability稳定unavailable。

**版本：** schema/source version`1`，design revision`28`；revision 18是产品行为baseline，revision 19追加internal core index topology，revision 20修正authority fingerprint循环与实现/证据偏差，revision 21修正mutable Effect摘要与Attempt双角色，revision 22修正durable dispatch receipt事实源、overflow门与恢复证据，revision 23补齐receipt-safe source/Host 249-byte Attempt ID边界，revision 24分离settlement-intent/public-terminal digest、消费CTR-128跨进程terminal replay并把TS/Rust fixtures改成真实case runners，revision 25冻结authority-bound cancel intent、七方法/replay顺序与错误例外、completed singleton recovery和current metadata，revision 26补齐Usage digest duplicate与exact-ref uniqueness oracle及历史修订过去时，revision 27明确双ref同digest正例只属于failed/cancelled，revision 28只消费05-023 checkpoint并把Structured Output consumer改为zero-Function-specifier unknown-object seam；revision 27其余27-file candidate、public/API与状态机均不变。改变factory/input closed keys、Tool/Contract resolver input/result、structured Contract output-direction relation、authority prepare/inspectBinding/recoverPrepared/complete、stable authority binding/current Effect lineage separation、Effect lifecycle/citation、durable binding/四态/digest/receipt projection、opaque binding、terminal union/digest、failure/stage闭集、七runtime role+两个schema role mapping、Operation anti-corruption、terminal sequencing或core index唯一投影为breaking。prepare的legacy七键与M2十键是同schema command内互斥closed variants；不得引入第三variant或显式discriminator。

任何外部或durable terminal outcome unknown均不重放，只返回exact inspect/reconciliation refs；Structured Output finalize没有inspection Contract，throw/reject恰调用一次后直接`reconciliation_required/structured_output`并保留Resource evidence。literal test/type/static/docs命令与allowlist以WO revision 28为唯一执行入口。029与02-015-B共享`crates/prologue-storage/src/sqlite.rs`、`crates/prologue-host-tauri/src/lib.rs`及`crates/prologue-host-tauri/tests/plugin_contract.rs`，02-015-B、10-011与04-033已accepted且writer退出；revision 28未改这些foreign/Host文件，只消费05-023 checkpoint `cf1c73f1`。current revision 28状态=`ready/done/accepted`：focused schema+boundary=`93/93`、canonical topology=`5/5`、ITEM-03=`71 files / 1018 tests`，Cargo沿用candidate storage=`6/6`与Host=`48/48`，strict/architecture/write-owner/API/docs/diff全绿；public/composition仍unavailable，01-026唯一激活owner。029不改Model command registry/ACL/bridge topology或24列row shape。

## CTR-ITEM-03-093 — Model prepared-call internal seam（03-037）

**Owner / version / consumer：** ITEM-03 Model core owns schema/source version `1`。同一`M2ModelCallSourceV1`、同一factory frozen object的exact method set扩为`start,prepare,resume,abandon`；legacy `start`的DTO、full-input fingerprint、call counts、terminal与replay逐字不变且不转调prepared path。新增类型只由`model/core/index.ts` named export，直接消费者只有05-021与后继01-026；不进入public/package/API Report，不形成第二source、state machine、pair、ledger或row。

**Prepare input / fingerprint revision 3：** input required/optional keys保持上一版。`preparedCommandFingerprint`升级v2，tag=`prologue-m2-model-prepared-command-v2\0`；preimage按序为schema/sessionRef/operationId/selection/requirements/options/structuredMode/timeouts/base key/caller fingerprint/frozenTools|null，明确排除attemptId与signal。attemptId仍required且由caller提供。Operation prepare key绑定`attemptId=null`；prepareAttempt/fail/settle/cancel key各以method tag绑定actual attemptId；所有retry Attempt的Resolution复用base resolution key。legacy full-input tag不变，混用稳定conflict。

**Pair / retry / authority：** control不变。fresh caller attemptId由Model以`[preparedCommandFingerprint,currentOperationRef,priorAttemptRef,priorTerminalFingerprint,priorErrorCode,nextAttemptId]`算safeRetryFingerprint；04 owner只closed投影这些inputs，aggregate只验证fingerprint present并绑定new prepare command，不直接重算/比较prior fingerprint。64上限、并发、stale与response loss仍fail closed。

**Terminal context replay / proof：** proof tag不变。Operation terminal binding排除owner `terminalFingerprint`、`retryEligible`、`final`与pre-settle exact revisions，且禁止从hidden Operation state注入flags；terminal projection kind本身证明Operation terminal。preimage只绑定fresh legacy DTO可见kind、errorCode/causeRef或reasonCode、terminalResult、result/usage refs/digests，加prepared/caller fingerprints、stable IDs与null/non-null resolutionBinding。首次04 final fail调用仍传`retryEligible=false,final=true`，但flags不进proof；fresh terminal replay不重证hidden flags。retryable非终态 preparation proof/result的`retryEligible=true,final=false`只从`inspectRetryableAttemptFailure`显式projection逐字读取。首次算digest并写作terminalFingerprint；fresh replay以对应可见来源重算后比较，避免self-hash。null/non-null分类与038 gate不变。

**Pre-resolution failure：** permanent set exact为`MODEL_RESOLUTION_DENIED|MODEL_RESOLUTION_AMBIGUOUS|MODEL_REF_STALE|MODEL_CAPABILITY_MISMATCH|IDEMPOTENCY_CONFLICT|CREDENTIAL_NOT_FOUND|ATTACHMENT_MISSING|ATTACHMENT_MISMATCH`，调用04-034 `failAttemptPreparation(final=true,retryEligible=false)`并投影required `terminal_without_context`；该result不含retryEligible/final。`REAUTH_REQUIRED|CREDENTIAL_UNAVAILABLE`调用`failAttemptPreparation(final=false,retryEligible=true)`并投影required `retry_required_without_context`，其true/false逐字来自inspect；same attempt由inspect replay，fresh attempt才retry。两支resolutionBinding均null且038=0。`MODEL_INPUT_INVALID|RECONCILIATION_REQUIRED`、throw/malformed/unknown保持`reconciliation_required/stage=resolution`且不做failure mutation。

**Resume：** `M2ModelCallResumeInputV1` required keys恰为`schemaVersion,continuation,context,callerInputFingerprint,messages`，optional恰为`signal`。任何dependency前完成brand/runtime/provenance、active single-consumption CAS、same context、caller fingerprint、original prepared command与owned closed messages copy/digest核对；任一失败使dependency/dispatch=0，并发只有一个winner。winner不可逆消费handle，复用captured resolution receipt，从existing `resolution.prepareUse → modelInput.resolve`继续CTR-092下游；不得重建pair、再次resolve Model或改用legacy fingerprint。messages只有被existing durable authority/network request relation绑定后才owner-proven；绑定前crash/response loss只返回reconciliation且builder不得再获authority，绑定后仅按CTR-092 inspect/recover/terminal恢复。dispatch必须等待owner-confirmed binding与existing mark applied。

**Abandon：** failed两类禁止settle，分别用`MODEL_INPUT_SOURCE_FAILED|MODEL_INPUT_SOURCE_INVALID`调用04-034 `failAttemptPreparation(final=true,retryEligible=false,causeRef=reasonDigest)`；cancelled两类继续cancel+distinct bounded reasonCode。fresh replay按failed code+causeRef或cancelled reasonCode恢复四类，并用non-null binding重算proof。Model不持久化Function业务码。

**Security / compatibility / stop gate：** 五窗口、retry response loss/concurrency/64-limit与same/different inputs按BEH-057冻结；全局builder≤1且durable binding前dispatch=0。Model→Function imports=`0`；01-026唯一composition owner。03-038与04-034 accepted后，03-037 revision 3已经actual preflight、实现与fresh复核完成，当前状态=`ready/done/accepted`（`8c8d02c4`）；任何后继若需要改Session/Host/Admin/schema/row/public/composition，仍须另行设计并保持blocked。

## CTR-ITEM-03-094 — Model Resolution durable replay-by-key（03-038）

**Owner / surface revision 2：** Admin seam完全归06-018；038只在Model freeze Port新增`readByCommandKey`并在Resolution service新增internal `replayByKey`。operation-scoped ordinary `resolve`改为bundle-first，session-scoped legacy与`prepareUse`保持现状。无public/package/API Report/composition或新row/schema/ledger/cache。

**Admin consumption：** adapter capture 06-018 `readBundleByCommandKey`与receiver，并只传`sessionRef,current operationRef.id,base idempotencyKey`。raw present先closed project original receipt/historical refs。Admin负责三键same-command row read；Model负责selection、requirements、purpose与capability-context relation，禁止修改Admin代码。

**Model projection：** adapter用historical refs重算digest并重证selection/purpose。ordinary present不读current catalog/purpose/freeze；current Credential只重验exact ref/state/provider relation，requirements继续对original frozen Model capabilities与frozen Provider descriptor执行existing `assertRequirementMatch`，不存在Credential capabilities。本Contract中的capability drift只指original frozen Model/Provider关系，不指Credential字段。以historical refs投影receipt；ordinary absent才current resolve/freeze。

**Historical replay / no authorization：** historical replay共用same read但Credential/prepareUse/current reads/dispatch均0；只有该historical path的absent/corrupt/uncertain无fallback。ordinary resolve absent在所有情形（包括并发freeze尚未可见）都合法继续current catalog/purpose→freeze，winner/replay/conflict由existing freeze/idempotency owner裁决；ordinary present/invalid不得fallback。06-018与04-034均已实现并accepted；03-038 revision 2随后完成actual preflight、实现与fresh复核，当前状态=`ready/done/accepted`（`1594f77c`）。

## CTR-ITEM-03-095 — Internal network-origin oracle correction（03-039）

`CTR-ITEM-03-050/051` 的Host-private route profile、origin host、planted resolver、Public/Denied/mixed/clear与无live DNS/send Contract完整保留。仅 `WO-ITEM-03-012-X/Y` 历史切片中的两处whole-tree test oracle已经过时：accepted `CTR-ITEM-03-092/093` 要求trusted Model source把accepted provider routeKey映射为internal authority `target:{kind:"network",origin}`。当前边界是untrusted/public/profile input不得携带origin/path/url/authorization或任意自定义header；profile output不得泄露origin/path/url/authorization，但继续逐字保留accepted `method/authScheme/headerName/headerValue/profileRef`等安全字段与固定`content-type: application/json` header。OpenAI exact internal origin=`https://api.openai.com`，Anthropic exact internal origin=`https://api.anthropic.com`。

本纠偏无production、Port、public/package/API、wire、schema、error、state、digest、Host command/ACL、Policy或持久化变化。测试必须删除两处whole-tree negative source scan，同时在existing production ModelCall harness让legacy `start`与prepared `prepare → resume`两条独立路径都对OpenAI/Anthropic exact authority target做positive oracle；不得用字符串拼接、source scanner exemption或fixture expected规避。Mock只证明internal control flow，不证明DNS/TLS/SSRF/Host enforcement。

## CTR-ITEM-03-096 — Model private-root strict correction（03-040）

**Owner / surface：** ITEM-03只拥有真实`m2-runtime.ts` strict program中`packages/sdk/src/model/**`的诊断与本节reason correction；composition、public/Port/API、wire/schema version、persistence与错误集合不变。compiler profile固定为ES2024+DOM+DOM.Iterable、NodeNext、strict、noUncheckedIndexedAccess、exactOptionalPropertyTypes、useUnknownInCatchVariables、verbatimModuleSyntax、isolatedModules、types=[]、skipLibCheck=false。baseline Model diagnostics exact为22条；其他owner诊断不属于本Contract，也不能被吞掉后宣称full root通过。

**Capture / closed boundary：** factory dependency只captured一次并保留原receiver/method identity、调用次数与顺序；统一closed guard后可建立非空alias供nested helpers消费，但不得重新读取getter、使用cast/non-null assertion或改变异常边界。missing initial Attempt在terminal replay、Resolution、Schema、Credential、authority/network前进入existing reconciliation。hostile schema owner的`outputContract`必须present、kind/id/revision与request exact相等，两个digest均经existing grammar guard后才能返回；否则保持`M2_SCHEMA_OWNER_RELATION_MISMATCH → reconciliation_required/input`且后续I/O为0。malformed Provider lease/adapter在legacy `start`由existing catch转换为resolved `failed {code:"MODEL_INPUT_INVALID"}`：normal window settle invocation=1/mutation=1；known loss-before-commit或commit-before-response只以同一frozen command invocation≤2且durable mutation=1；两次均失败=`reconciliation_required/operation_settle`并停止。prepared `resume`保持`reconciliation_required/input`且settle=0；两支Provider invocation、Credential、authority、network均0。

**Cancellation / terminal proof：** `ProviderCancellationReason`穷尽映射唯一为`caller→MODEL_CANCELLED`、`connect_timeout|idle_timeout|total_timeout→MODEL_TIMEOUT`，legacy与prepared路径共用同一owner helper。legacy `start`的completed/failed/cancelled及authority-bound cancel继续写CTR-092 settlement-intent，tag/preimage/顺序逐字不变；本切片不新增prepared authority-bound recovery/cancel。prepared `resume`的completed/failed/cancelled必须恢复CTR-093统一proof：exact preimage=`[preparedCommandFingerprint,callerInputFingerprint,sessionRef,operationId,attemptId,resolutionBinding,terminalBinding]`，其中resolutionBinding只从continuation已captured/closed的`payload.receipt`取non-null`[modelRef,source,resolutionReceiptDigest]`，不得改取foreign`prepareUse`结果；terminalBinding只含DTO-visible kind、code/cause或reason、terminal result、result/usage refs与digests，排除stored fingerprint、retryEligible、final与pre-settle exact revisions。digest作为Operation opaque `terminalFingerprint`；Operation自己的command fingerprint/idempotency仍独立绑定pre-settle pair、outcome与evidence，Model不复制其owner。

**Recovery / compatibility：** legacy early replay继续接受CTR-092 facts。prepared reopen先读actual Operation terminal，再仅由existing`resolution.replayByKey`恢复non-null binding，重算same CTR-093 proof后投影context；proof mismatch只reconciliation。durable settlement facts不迁移、不改写，public terminal/digest从final reason/ref/evidence确定性重建。修正前错误写入CTR-092 intent的prepared terminal无法由final facts安全恢复pre-settle tuple，保持fail-closed reconciliation；不得新增第二tag/helper、双算法fallback、row/schema/storage migration、Port或public字段。

**Verification / compatibility：** strict gate必须从真实`m2-runtime.ts`建Program，并只断言Model-owned syntactic+semantic diagnostics为0；不得只root adapter、固定其他owner数量或放宽options。两路径×四reason、hostile schema ref、两种malformed lease与missing Attempt必须证明exact terminal/error/calls/order。prepared completed/failed/cancel/timeout必须通过actual Operation owner的settle→reopen→fresh prepare roundtrip证明captured-receipt CTR-093 proof、normal/response-loss same command与single durable mutation、byte-identical context/terminal/digest、zero replay mutation/I/O及command/caller/resolution/terminal drift fail closed；禁止手工terminal DTO替代。legacy malformed response-loss分别断言invocation与mutation。Contract/source version保持`1`；03-040已由focused `103/103`、ITEM-03 `73 files / 1109 tests`与fresh A级implementation review `REJECT 0/1/0 → ACCEPT 0/0/0`验收，真实root diagnostics为Model `22→0`、全图`36→14`。accepted也只表示Model owner strict closure，不表示private root、package、tarball、真实Provider/Host或M2完成。

## CTR-ITEM-03-097 — public Model start pre-dispatch classification（03-041）

- **Surface：** 无新 public export、command、ACL。`runtime.model.start` / `M2ModelCallSourceV1.start` 输入闭集不变。
- **输入 / 输出：** 01-109 closed `start`。CTR-092 不变：pair 前可 throw；pair 后只返回 terminal。pair 后、`markDispatched` 未 applied、Host execute 未发出：Resolution 第一次 `RUNTIME_CAPABILITY_UNAVAILABLE`/`HOST_CAPABILITY_MISSING`/`HOST_COMMAND_MISSING` → `failAttemptPreparation` 后 `kind=failed` `ATTACHMENT_MISSING`。真实 resolve 的 DENIED/AMBIGUOUS/STALE 原码透传为 `kind=failed`。`markDispatched` applied 或 Host execute 已发出后未知仍 `kind=reconciliation_required`。`authority.prepare` / `inspectBinding` / `modelNetworkHost.prepare` 损坏保持现有 reconTerminal。
- **稳定错误：** 不新增码。禁止对 `prepared` 走 `settleAttempt`。禁止把 missing Provider / 未组装 Resolution 写成 reconcile 或 `completed`。`PROVIDER_ERROR` 只表示已解析到 adapter 后的 Provider 失败。
- **Mock / 消费方：** `FX-ITEM-03-072` 驱动 shipped `createM2ModelCallSourceV1.start`（focused `11/11`）。01-109 真实 WebView 是观察，尚未重跑。Memory Host 不能关闭本条。Host/Provider smoke 默认 `not_run`。
- **版本：** 澄清 CTR-ITEM-03-092：reconcile 只约束 dispatch 后未知。改变该分界或新增 public 码为 breaking。

## CTR-ITEM-03-098 — production replayTerminal ExactRef seam（03-042）

- **Surface：** 无新 public export、command、ACL。`runtime.model.start` 输入闭集不变。ITEM-04 `replayTerminal(ExactRef<"operation">)` 不变。
- **输入 / 输出：** 生产 composition 对 Model 传入的 `{schemaVersion:1, operationRef}` 做 closed 解包，只把 ExactRef 交给 ITEM-04。pair 后 prepared/running、Resolution 未组装、binding missing → `kind=failed` `ATTACHMENT_MISSING`。`inspectBinding` 损坏仍 `kind=reconciliation_required` `stage=dispatch_prepare`。
- **稳定错误：** 不新增 public 码。禁止生产路径把 wrapper 直传 ITEM-04。禁止把 inspect 损坏改成 MISSING。
- **Mock / 消费方：** `FX-ITEM-03-073` 驱动真实 `OperationApplicationService` + 生产 `projectM2ModelReplayTerminalRefV1`。禁止测试替身解包、禁止 scripted `INVALID_TRANSITION` 关闭本条。01-109 WebView 是后继观察。Memory Host 不能关闭本条。
- **版本：** 澄清 CTR-097 的生产消费者依赖 ITEM-04 replay 之后。生产不解包为 breaking。

## CTR-ITEM-03-099 — public Model prepare 未组装 Resolution leftover-pin（03-043）

- **Surface：** 无新 public export、command、ACL。`runtime.model.start` 与 Function 映射表不变。`M2ModelCallSourceV1.prepare` 输入闭集不变。ITEM-04 `inspectRetryableAttemptFailure({schemaVersion:1, operationRef})` 不变。
- **输入 / 输出：** Function `run` 的 closed `prepare`。pair 前缺 `failAttemptPreparation` 或 `inspectRetryableAttemptFailure` 仍可 throw `RECONCILIATION_REQUIRED`。pair 后、Resolution 第一次 `RUNTIME_CAPABILITY_UNAVAILABLE`/`HOST_CAPABILITY_MISSING`/`HOST_COMMAND_MISSING` → `failPreparedAttempt` 后 `kind=terminal_without_context` `code=ATTACHMENT_MISSING`。真实 resolve 的 DENIED/AMBIGUOUS/STALE 原码透传。未分类码仍 `kind=reconciliation_required` `stage=resolution`。public `functions.run` 对 `ATTACHMENT_MISSING` 投影 `kind=failed` 同码。
- **稳定错误：** 不新增码。禁止对 `prepared` 走 `settleAttempt`。禁止把 missing Provider / 未组装 Resolution 写成 reconcile、`MODEL_RESOLUTION_FAILED` 或 `completed`。禁止把 inspect 入参解包成 ExactRef。
- **Mock / 消费方：** `FX-ITEM-03-074` 驱动 shipped `createM2ModelCallSourceV1.prepare`。source oracle：ITEM-04 Pick 与 `m2-runtime.ts` 必须投影/透传 `inspectRetryableAttemptFailure`；Resolution stub 不变。01-110 必须把 operations Pick 冻成十键（含 `failAttemptPreparation` 与 `inspectRetryableAttemptFailure`），kit-cache 把这两键 bind 与 042 `replayTerminal` helper 认作 owner callable。Node composition 与 01-109 WebView 是观察。Memory Host 不能关闭本条。Host/Provider smoke 默认 `not_run`。
- **版本：** 把 CTR-097 的 pre-dispatch 三码表延伸到 `prepare`/`resolveAndMint`。该窗口 recon 或伪造成功为 breaking。

## CTR-ITEM-03-100 — public Model catalog/Provider/Resolution leftover-pin（03-044）

- **Surface：** 无新 package specifier。不新增 `runtime.models`。`runtime.model` 增加 `create` / `bindPurpose` / `attachProvider` / `createCredential`。
- **输入 / 输出：** `runtime.model` 空 catalog purpose=`chat` → `MODEL_RESOLUTION_AMBIGUOUS`。exact 缺行 → `MODEL_REF_STALE`。Resolution credentials 必须经 `createModelResolutionCredentialAdapter`。缺 credential → `CREDENTIAL_NOT_FOUND`。缺 lease → BEH-034 `ATTACHMENT_MISSING`。四 leftover-pin 方法闭集键见 WO §4，抛 Admin/registry 错，不返回 ModelCall terminal。`attachProvider` 成功观察是 `ProviderAttachmentReceipt`。`functions.run` 未 attach PromptBuilder 的码归 CTR-ITEM-05-183，不再钉 `MODEL_REF_STALE`。
- **稳定错误：** 不新增码。禁止 stub `RUNTIME_CAPABILITY_UNAVAILABLE` 顶替真实 Resolution。禁止发网。
- **Mock / 消费方：** `FX-ITEM-03-075` 驱动 shipped `createRuntime`。01-109 WebView 是观察。Memory Host 不能关闭本条。Host/Provider smoke 默认 `not_run`。
- **版本：** `3`。组装 catalog/Resolution 相对 03-043 stub 为 breaking。解冻 03-012 为 breaking。空 catalog `functions.run` 继续钉 `MODEL_REF_STALE` 为 breaking（归 05-183）。

## CTR-ITEM-03-101 — JSC thrown Error extra keys leftover-pin（03-045）

- **Surface：** 无新 public/command/ACL。catalog/Resolution 错误解码忽略 JSC 非枚举 `line`/`column`/`sourceURL`。
- **输入 / 输出：** 带这三键的 `RESOURCE_NOT_FOUND`/`MODEL_NOT_FOUND` → purpose `MODEL_RESOLUTION_AMBIGUOUS`、exact `MODEL_REF_STALE`。enumerable 同名键或未知 extra 仍 `RECONCILIATION_REQUIRED`。
- **稳定错误：** 不新增码。freeze Admin `RESOURCE_NOT_FOUND` 映射表不变。
- **Mock / 消费方：** focused 在 Node stamp JSC 三键。01-109 WebView 观察。Memory Host 不能关闭。Host/Provider smoke 默认 `not_run`。
- **版本：** `1`。继续把 JSC 三键当 unknown extra 为 breaking。

## CTR-ITEM-03-102 — JSC credential inspect extra keys leftover-pin（03-046）

- **Surface：** 无新 public/command/ACL。credential inspect 错误解码忽略 JSC 非枚举 `line`/`column`/`sourceURL`。
- **输入 / 输出：** 带这三键的 Admin `RESOURCE_NOT_FOUND` / domain `CREDENTIAL_NOT_FOUND` → Resolution `CREDENTIAL_NOT_FOUND`。enumerable 同名键或未知 extra 仍 `RECONCILIATION_REQUIRED`。
- **稳定错误：** 不新增码。`CREDENTIAL_REVISION_CONFLICT` 仍 recon。分类表其余行不变。
- **Mock / 消费方：** focused 在 Node stamp JSC 三键。01-109 WebView 观察。Memory Host 不能关闭。Host/Provider smoke 默认 `not_run`。
- **版本：** `1`。继续把 JSC 三键当 unknown extra 为 breaking。

## CTR-ITEM-03-103 — start pair-after-prepare missing attach leftover-pin（03-047）

- **Surface：** 无新 public/command/ACL。`model.start` pair 后 `prepareUse` attachment 解码忽略 JSC 三键。
- **输入 / 输出：** 带非枚举 `line`/`column`/`sourceURL` 的 `ATTACHMENT_MISSING` → `kind=failed` `ATTACHMENT_MISSING`。enumerable extra 不得当该码。
- **稳定错误：** 不新增码。BEH-034 不变。malformed lease `MODEL_INPUT_INVALID` 仍 `settleFailed`。
- **Mock / 消费方：** focused start harness（inspectBinding=`MODEL_NETWORK_NOT_FOUND`）。01-109 WebView 观察。Memory Host `dispatch_prepare` 不能关闭。Host/Provider smoke 默认 `not_run`。
- **版本：** `1`。继续把 JSC 三键当 unknown extra 为 breaking。

## CTR-ITEM-03-104 — catalog seed maxOutputTokens leftover-pin（03-048）

- **Surface：** 无新 public/command/ACL。catalog seed `ModelCapabilities.maxOutputTokens` 满足 Function `minOutputTokens`。
- **输入 / 输出：** seed `maxOutputTokens>=256` 且 Function `budget.maxOutputTokens=256` 时，`functions.run` 不得再是 `MODEL_CAPABILITY_MISMATCH`。缺该字段仍 MISMATCH。空 catalog `functions.run` 未 attach PromptBuilder 归 CTR-ITEM-05-183。`runtime.model.prepare`/`start` 空 catalog 仍 `AMBIGUOUS`/`STALE`。
- **稳定错误：** 不新增码。ITEM-05 `budget.maxOutputTokens → minOutputTokens` 映射不变。未 attach 的 `prepareUse` 仍 BEH-034 `ATTACHMENT_MISSING`。
- **Mock / 消费方：** `FX-ITEM-03-075` shipped `createRuntime` compose。01-109 WebView 观察。Memory Host 走 `prepare`，可关闭本条。Host/Provider smoke 默认 `not_run`。
- **版本：** `2`。seed 继续缺 `maxOutputTokens` 却声称 Function 主链过 capability 为 breaking。空 catalog `functions.run` 继续钉 STALE 为 breaking（归 05-183）。

## CTR-ITEM-03-105 — public createOpenAIProvider leftover-pin（03-049）

- **Surface：** 无新 package specifier、无新 Runtime 键。`runtime.model` 增加 `createOpenAIProvider`。`attachProvider` 闭集仍恰好 `{descriptor,adapter}`。
- **输入 / 输出：** `createOpenAIProvider()` 无输入，返回 frozen object，own enumerable keys 恰好 `{descriptor,adapter}`。`descriptor` 是 ACT-002 `OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR`（`providerId="openai"`，`implementationFingerprint="sha256:bfb5653717578fd8fdb104487afe8e7e246d9d341411bff0121d2064ca92cd39"`）。`adapter` 是当次 `createOpenAIChatCompletionsAdapter()`。随后 `attachProvider(pair)` 返回 `ProviderAttachmentReceipt`。composition `attach()` 不得自动 `registry.attach`。未 attach 的 `prepareUse` 仍 BEH-034 `ATTACHMENT_MISSING`。
- **稳定错误：** 不新增 public 码。畸形 `attachProvider` 仍 `PROVIDER_INVALID`，不包 ModelCall terminal。`credential.authorizeUse` 保持 UNAVAILABLE stub。禁止用随后 `start`/`run` 证明 attach。禁止 package entrypoint re-export。
- **Mock / 消费方：** `FX-ITEM-03-075` shipped `createRuntime` compose。01-109 WebView 是观察。Memory Host 不能关闭 WebView 后继。tarball 557→559 / 620→622 归 `WO-ITEM-01-116`。Host/Provider smoke 默认 `not_run`。
- **版本：** `1`。composition 自动 attach、entrypoint re-export、或本页改 builder 计数均为 breaking。

## CTR-ITEM-03-106 — ModelCall credential.authorizeUse leftover-pin（03-050）

- **Surface：** 无新 public/command/ACL。ModelCall factory `credential.authorizeUse` 接到已组装 Credential Admin。
- **输入 / 输出：** `{ref,requestDigest}` → `CredentialUseReceipt`。createCredential+attach 后 `functions.run` 不得因 stub 得 `ATTACHMENT_MISSING`。未 createCredential 仍 `CREDENTIAL_NOT_FOUND`。未 attach 的 `prepareUse` 仍 BEH-034 `ATTACHMENT_MISSING`。
- **稳定错误：** 不新增码。禁止 stub `RUNTIME_CAPABILITY_UNAVAILABLE` 顶替真实 authorizeUse。Host execute 失败仍既有 NETWORK_* / recon。
- **Mock / 消费方：** `FX-ITEM-03-075` shipped `createRuntime` compose（`functions.run`）。01-109 WebView 观察。Memory Host `start` `dispatch_prepare` 不能关闭。Host/Provider smoke 默认 `not_run`。
- **版本：** `1`。生产留 authorizeUse stub、或解冻 03-012 均为 breaking。

## CTR-ITEM-03-107 — pre-dispatch authority failAttemptPreparation leftover-pin（03-051）

- **Surface：** 无新 public/command/ACL。`model.start` / `resume` pair 后、mark 前对 `authority.prepare` 闭集三态的失败出口。
- **输入 / 输出：** `kind=unavailable` → `kind=failed` `NETWORK_ENFORCEMENT_UNAVAILABLE`。`kind=deny|ask` → `kind=failed` `NETWORK_DENIED`。`failAttemptPreparation=1`，`settleAttempt=0`，`host.execute=0`。public `functions.run` 投影 `FUNCTION_NOT_EXECUTABLE`，`issueRefs` 含 `{code:NETWORK_ENFORCEMENT_UNAVAILABLE, path:"/model"}`。
- **稳定错误：** 不新增码。throw/malformed/`kind=error` 仍 `dispatch_prepare` recon。mark/execute 后未知仍 recon。禁止 `settleAttempt(prepared)`。
- **Mock / 消费方：** `FX-ITEM-03-072` 扩展 start classification：`inspectBinding=MODEL_NETWORK_NOT_FOUND` + 完整 `providerUseLease` + adapter.prepare 合法 wire + closed `authorizeUse`，再驱动 `authority.prepare` 三态与 throw/`kind=error`/malformed。`FX-ITEM-03-075` shipped `createRuntime` compose（`functions.run`）。01-109 WebView 观察。Memory Host `start` `dispatch_prepare` 不能关闭。Host/Provider smoke 默认 `not_run`。
- **版本：** `1`。对该窗口 recon、或解冻 03-012 均为 breaking。

## CTR-ITEM-03-108 — M2 authority dispatchFingerprint leftover-pin（03-052）

- **Surface：** 无新 public/command/ACL。composition `authority.prepare` 签发与 start 同式的 dispatch fingerprint。
- **输入 / 输出：** fence active 后 `dispatchFingerprint` = `computeModelNetworkDispatchFingerprintV1` ok digest。start 不得因该比较失败停在 `network_prepare`。Memory compose `bindPrepared` throw 仍 051 error recon。
- **稳定错误：** 不新增码。guard/fingerprint compute 失败仍 `AUTHORITY_RELATION_INVALID`。禁止把 execute-tag hash 当 dispatch fingerprint。禁止发网。不解冻 03-012。
- **Mock / 消费方：** `FX-ITEM-03-075` shipped `createRuntime` compose。01-109 WebView 观察。Memory Host `start` `dispatch_prepare` 与 Memory `bindPrepared` throw ≠ 本条。
- **版本：** `1`。把 fingerprint 收回 execute-tag hash、或解冻 03-012 均为 breaking。

## CTR-ITEM-03-109 — M2 model-network prepare leftover-pin（03-053）

- **Surface：** 无新 public/command/ACL。composition 装配 in-memory model-network prepare Port。
- **输入 / 输出：** M2 十键 prepare → 九键 `status=prepared`。`execute` throw。persist `model.start` 不得停在 `network_prepare`。Memory compose bindPrepared throw 仍 051 error recon。
- **稳定错误：** 不新增码。prepare 非法仍 `HOST_CAPABILITY_MISSING`。禁止把 in-memory prepare 写成 Host execute 成功。禁止发网。不解冻 03-012。
- **Mock / 消费方：** `FX-ITEM-03-075` shipped `createRuntime` compose。01-109 WebView 观察。Memory Host bindPrepared throw ≠ 本条。
- **版本：** `1`。把 prepare 收回 `closedUnavailablePort`、或解冻 03-012 均为 breaking。

## CTR-ITEM-03-110 — M2 in-memory bindPrepared leftover-pin（03-054）

- **Surface：** 无新 public/command/ACL。composition 装配 in-memory bindPrepared Port。
- **输入 / 输出：** 八键 bindPrepared → 十三键 `phase=bound`。`inspect` throw。persist 不得 `dispatch_prepare`。Gate 0 `createRuntime({})` 仍 `RUNTIME_OPTIONS_INVALID`。
- **稳定错误：** 不新增码。非法 bind throw `HOST_CAPABILITY_MISSING`。禁止把 in-memory bind 写成 Host execute 成功。禁止发网。不解冻 03-012。
- **Mock / 消费方：** `FX-ITEM-03-075` shipped `createRuntime` compose。01-109 WebView 观察。
- **版本：** `1`。把 bind 收回 Tauri Host、或解冻 03-012、或把 Gate 0 空对象改成成功均为 breaking。
