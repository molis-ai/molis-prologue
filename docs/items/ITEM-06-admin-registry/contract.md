# ITEM-06 Admin Registry Contracts

Contract version：`1.0.0-rc.7`；command/query/freeze/attachment/conformance schemas：`1`。

## Typed primitives 与 exact methods

```ts
export type DeletePolicy =
  | "preserve_frozen_snapshot"
  | "revoke_on_next_use"
  | "deny_while_referenced";

export type AdminDeleteCapability = "enabled" | "disabled";

export type AdminResourceState = "active" | "disabled" | "tombstoned";

export interface AdminCreateInput<K extends string, Definition> {
  readonly resourceId: string;
  readonly definition: Readonly<Definition>;
  readonly idempotencyKey: string;
}

export interface AdminUpdateInput<K extends string, Patch> {
  readonly ref: ExactRef<K>;
  readonly expectedRevision: number;
  readonly patch: Readonly<Patch>;
  readonly idempotencyKey: string;
}

export interface AdminDeleteInput<K extends string> {
  readonly ref: ExactRef<K>;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export interface AdminListInput<Filter> {
  readonly filter: Readonly<Filter>;
  readonly limit: number;
  readonly cursor?: string;
}

export interface AdminSnapshot<K extends string, T> {
  readonly ref: ExactRef<K>;
  readonly owner: OwnerScope;
  readonly state: "active" | "disabled";
  readonly fingerprint: string;
  readonly value: Readonly<T>;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface AdminTombstone<K extends string> {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<K>;
  readonly previousRef: ExactRef<K>;
  readonly previousFingerprint: `sha256:${string}`;
  readonly policy: DeletePolicy;
  readonly referenceCountAtCommit: number;
  readonly commandFingerprint: `sha256:${string}`;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
  readonly tombstoneFingerprint: `sha256:${string}`;
}

export type AdminStoredRecord<K extends string, T> =
  | Readonly<{ recordType: "live"; snapshot: AdminSnapshot<K, T> }>
  | Readonly<{ recordType: "tombstone"; tombstone: AdminTombstone<K> }>;

export interface AdminMutationReceipt<K extends string, T = never> {
  readonly receiptRef: ExactRef<"admin-mutation-receipt">;
  readonly ref: ExactRef<K>;
  readonly snapshot: AdminSnapshot<K, T>;
  readonly commandFingerprint: string;
  readonly changedFieldsDigest: string;
}

export interface AdminDeleteReceipt<K extends string> {
  readonly previousRef: ExactRef<K>;
  readonly tombstoneRef: ExactRef<K>;
  readonly policy: DeletePolicy;
  readonly referenceCountAtCommit: number;
  readonly commandFingerprint: string;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
}

export interface ReferenceGuardSnapshot<K extends string> {
  readonly targetRef: ExactRef<K>;
  readonly guardRevision: number;
  readonly referenceCount: number;
  readonly referenceSetDigest: `sha256:${string}`;
}

export type GuardedTombstoneCommitResult<K extends string> =
  | Readonly<{ outcome: "committed"; storeReceipt: StoreCommitReceipt;
      committedGuard: ReferenceGuardSnapshot<K> }>
  | Readonly<{ outcome: "references_present"; referenceCount: number }>
  | Readonly<{ outcome: "guard_changed" }>
  | Readonly<{ outcome: "resource_conflict"; currentRevision: number }>
  | Readonly<{ outcome: "target_tombstoned" }>;

export interface AdminReferenceTruthAdapter<K extends string, T> {
  inspect(input: Readonly<{
    targetRef: ExactRef<K>;
    commandFingerprint: `sha256:${string}`;
  }>): Promise<ReferenceGuardSnapshot<K>>;
  commitTombstone(input: Readonly<{
    policy: DeletePolicy;
    prepared: ReferenceGuardSnapshot<K>;
    commit: StoreCommit<AdminStoredRecord<K, T>>;
  }>): Promise<GuardedTombstoneCommitResult<K>>;
}

/** Registration-owned declaration; never accepted from an App/public command. */
export interface NoActiveReferenceDeclaration<K extends string> {
  readonly schemaVersion: 1;
  readonly kind: K;
  readonly registrationVersion: number;
  readonly contractId: string;
  readonly activeReferenceCreatePaths: "none";
}

/**
 * Production adapter only for a kind whose owning domain Contract proves that no
 * active-reference create path exists. It commits only the target row.
 */
export function createNoActiveReferenceTruthAdapter<K extends string, T>(
  options: Readonly<{
    owner: OwnerScope;
    store: AtomicStorePort;
    declaration: NoActiveReferenceDeclaration<K>;
  }>,
): AdminReferenceTruthAdapter<K, T>;

export interface FreezeExactInput<K extends string> {
  readonly sessionRef?: ExactRef<"session">;
  readonly operationRef?: ExactRef<"operation">;
  readonly resources: readonly Readonly<{
    ref: ExactRef<K>;
    expectedFingerprint: string;
  }>[];
  readonly capabilityContextDigest: string;
  readonly idempotencyKey: string;
}

export interface FrozenResourceReceipt<K extends string, Definition> {
  readonly bundleRef: ExactRef<"frozen-resource-bundle">;
  readonly resources: readonly Readonly<{
    snapshot: AdminSnapshot<K, Definition>;
    deletePolicy: DeletePolicy;
    attachment?: Readonly<{
      descriptor: ExecutableAttachmentDescriptor<K>;
    }>;
  }>[];
  readonly capabilityContextDigest: string;
  readonly issuedAtMs: number;
  readonly receiptDigest: string;
}

export interface ExecutableAttachmentDescriptor<K extends string = string> {
  readonly ref: ExactRef<K>;
  readonly key: string;
  readonly version: string;
  readonly fingerprint: `sha256:${string}`;
}

export interface AttachmentInput<K extends string, Callback> {
  readonly descriptor: ExecutableAttachmentDescriptor<K>;
  readonly callback: Callback;
}

export interface AttachmentReceipt<K extends string> {
  readonly descriptor: ExecutableAttachmentDescriptor<K>;
  readonly runtimeInstanceId: string;
  readonly receiptDigest: `sha256:${string}`;
}

export interface AttachmentUseLease<K extends string, Callback> {
  readonly descriptor: ExecutableAttachmentDescriptor<K>;
  readonly runtimeInstanceId: string;
  readonly attachmentReceiptDigest: `sha256:${string}`;
  readonly leaseDigest: `sha256:${string}`;
  readonly callback: Callback;
}

export interface TypedAdminService<
  K extends string,
  Definition,
  Patch,
  Filter,
  Summary
> {
  create(input: AdminCreateInput<K, Definition>): Promise<AdminMutationReceipt<K, Definition>>;
  update(input: AdminUpdateInput<K, Patch>): Promise<AdminMutationReceipt<K, Definition>>;
  delete(input: AdminDeleteInput<K>): Promise<AdminDeleteReceipt<K>>;
  get(ref: ExactRef<K>): Promise<AdminSnapshot<K, Definition>>;
  list(input: AdminListInput<Filter>): Promise<StablePage<Summary>>;
  freeze(input: FreezeExactInput<K>): Promise<FrozenResourceReceipt<K, Definition>>;
}

export interface ExecutableAttachmentRegistry<K extends string, Callback> {
  attach(input: AttachmentInput<K, Callback>): AttachmentReceipt<K>;
  resolveUseLease(input: Readonly<{
    descriptor: ExecutableAttachmentDescriptor<K>;
  }>): AttachmentUseLease<K, Callback>;
  detach(input: Readonly<{
    descriptor: ExecutableAttachmentDescriptor<K>;
    expectedAttachmentReceiptDigest: `sha256:${string}`;
  }>): void;
}

export function createExecutableAttachmentRegistry<K extends string, Callback>(
  options: Readonly<{ runtimeInstanceId: string }>,
): ExecutableAttachmentRegistry<K, Callback>;
```

`AdminResourceState`是跨live/tombstone的语义枚举；`AdminSnapshot.state`只允许`active|disabled`。`tombstoned`只能由`AdminStoredRecord.recordType="tombstone"`表达，不能构造含definition value的tombstoned snapshot。

```ts
export type AdminConformanceCapability =
  | "create" | "update" | "delete" | "get" | "list" | "freeze" | "attachment";

export type AdminConformanceScenarioId =
  | "happy-crud"
  | "validation-error-parity"
  | "copy-freeze-immutability"
  | "owner-isolation"
  | "idempotency-crash-replay"
  | "mutation-concurrency"
  | "tombstone-policy"
  | "query-window-cursor"
  | "frozen-resolution"
  | "attachment-lifecycle-restart";

export type AdminConformanceFaultPoint =
  | "none"
  | "mutation-after-prepare"
  | "mutation-after-resource-commit"
  | "mutation-after-finalize"
  | "freeze-after-bundle-commit";

export type AdminConformanceHostClaim =
  | "host_runtime_identity_authenticity"
  | "cross_process_mutation_durability"
  | "host_cursor_unforgeability_single_use_restart"
  | "cross_record_reference_tombstone_atomicity"
  | "multi_resource_freeze_transaction_atomicity"
  | "dispatch_fence_record_guard_atomicity"
  | "os_sandbox_and_secret_enforcement";

export type AdminConformanceExcludedHostClaims = readonly [
  "host_runtime_identity_authenticity",
  "cross_process_mutation_durability",
  "host_cursor_unforgeability_single_use_restart",
  "cross_record_reference_tombstone_atomicity",
  "multi_resource_freeze_transaction_atomicity",
  "dispatch_fence_record_guard_atomicity",
  "os_sandbox_and_secret_enforcement",
];

export interface AdminConformanceDescriptor<K extends string> {
  readonly suiteVersion: "1";
  readonly evidenceScope: "typed_adapter_contract_and_behavior";
  readonly kind: K;
  readonly definitionSchemaVersion: string;
  readonly filterSchemaVersion: string;
  readonly summarySchemaVersion: string;
  readonly registrationVersion: number;
  readonly capabilities: readonly AdminConformanceCapability[];
  readonly deleteCapability: AdminDeleteCapability;
  readonly deletePolicy: DeletePolicy;
  readonly stableSortFields: readonly ["id", "revision"];
  readonly excludedHostClaims: AdminConformanceExcludedHostClaims;
}

export interface AdminConformanceFactoryInput {
  readonly suiteVersion: "1";
  readonly scenarioId: AdminConformanceScenarioId;
  readonly scenarioSeed: `sha256:${string}`;
  readonly ownerLane: "primary" | "foreign";
  readonly lifecycle: "fresh" | "restart_same_namespace";
  readonly faultPoint: AdminConformanceFaultPoint;
}

export interface AdminConformanceScenarioFixture<
  K extends string,
  Definition,
  Patch,
  Filter,
  Summary,
  Callback,
> {
  readonly fixtureVersion: "1";
  readonly scenarioId: AdminConformanceScenarioId;
  readonly scenarioSeed: `sha256:${string}`;
  readonly fixtureDigest: `sha256:${string}`;
  readonly resourceIds: Readonly<{
    primary: string;
    secondary: string;
  }>;
  readonly definitions: Readonly<{
    initial: Readonly<Definition>;
    updated: Readonly<Definition>;
    alternate: Readonly<Definition>;
    disabled: Readonly<Definition>;
  }>;
  readonly patches: Readonly<{
    update: Readonly<Patch>;
    conflicting: Readonly<Patch>;
    disable: Readonly<Patch>;
  }>;
  readonly filters: Readonly<{
    all: Readonly<Filter>;
    none: Readonly<Filter>;
    primary: Readonly<Filter>;
  }>;
  readonly expectedSummaries: Readonly<{
    initial: Readonly<Summary>;
    updated: Readonly<Summary>;
    secondary: Readonly<Summary>;
  }>;
  readonly idempotencyKeys: Readonly<{
    createPrimary: string;
    createSecondary: string;
    updatePrimary: string;
    deletePrimary: string;
    freezePrimary: string;
  }>;
  readonly capabilityContextDigest: `sha256:${string}`;
  readonly expectedErrors: readonly Readonly<{
    caseId: string;
    code: AdminError["code"];
  }>[];
  readonly attachment: null | Readonly<{
    descriptor: ExecutableAttachmentDescriptor<K>;
    callbackA: Callback;
    callbackB: Callback;
  }>;
}

export interface AdminConformanceDurableProjection<K extends string> {
  readonly live: readonly Readonly<{
    ref: ExactRef<K>;
    snapshotFingerprint: `sha256:${string}`;
    valueDigest: `sha256:${string}`;
  }>[];
  readonly tombstones: readonly Readonly<{
    ref: ExactRef<K>;
    tombstoneFingerprint: `sha256:${string}`;
  }>[];
  readonly mutationReceiptDigests: readonly `sha256:${string}`[];
  readonly frozenBundleDigests: readonly `sha256:${string}`[];
}

export interface AdminConformanceAdapter<
  I extends "production_adapter" | "scripted_test_double",
  K extends string,
  Definition,
  Patch,
  Filter,
  Summary,
  Callback,
> {
  readonly implementationKind: I;
  readonly descriptor: AdminConformanceDescriptor<K>;
  readonly fixture: AdminConformanceScenarioFixture<
    K, Definition, Patch, Filter, Summary, Callback
  >;
  readonly service: TypedAdminService<K, Definition, Patch, Filter, Summary>;
  readonly attachments?: ExecutableAttachmentRegistry<K, Callback>;
  inspectDurableState(): Promise<AdminConformanceDurableProjection<K>>;
}

export interface AdminConformanceProductionAdapterFactory<
  K extends string,
  Definition,
  Patch,
  Filter,
  Summary,
  Callback = never,
> {
  readonly implementationKind: "production_adapter";
  readonly descriptor: AdminConformanceDescriptor<K>;
  create(input: AdminConformanceFactoryInput): Promise<
    AdminConformanceAdapter<
      "production_adapter", K, Definition, Patch, Filter, Summary, Callback
    >
  >;
}

export interface AdminConformanceScriptedAdapterFactory<
  K extends string,
  Definition,
  Patch,
  Filter,
  Summary,
  Callback = never,
> {
  readonly implementationKind: "scripted_test_double";
  readonly descriptor: AdminConformanceDescriptor<K>;
  create(input: AdminConformanceFactoryInput): Promise<
    AdminConformanceAdapter<
      "scripted_test_double", K, Definition, Patch, Filter, Summary, Callback
    >
  >;
}

export interface AdminConformanceRunOptions {
  readonly suiteVersion: "1";
  readonly seed: string;
}

export interface AdminConformanceResultBase {
  readonly suiteVersion: "1";
  readonly kind: string;
  readonly seed: string;
  readonly scenarioDigests: readonly Readonly<{
    scenarioId: AdminConformanceScenarioId;
    scenarioSeed: `sha256:${string}`;
    outcomeDigest: `sha256:${string}`;
  }>[];
  readonly passedContractIds: readonly string[];
  readonly passedBehaviorIds: readonly string[];
  readonly excludedHostClaims: AdminConformanceExcludedHostClaims;
  readonly evidenceDigest: `sha256:${string}`;
}

export type AdminConformanceResult =
  | Readonly<AdminConformanceResultBase & {
      evidenceKind: "production_adapter";
      domainMatrixEligible: true;
    }>
  | Readonly<AdminConformanceResultBase & {
      evidenceKind: "scripted_test_double_self_test";
      domainMatrixEligible: false;
      passedContractIds: readonly ["CTR-ITEM-06-007"];
      passedBehaviorIds: readonly [];
    }>;

export function runAdminConformanceKit<
  K extends string,
  Definition,
  Patch,
  Filter,
  Summary,
  Callback = never,
>(
  factory: AdminConformanceProductionAdapterFactory<
    K, Definition, Patch, Filter, Summary, Callback
  >,
  options: AdminConformanceRunOptions,
): Promise<Extract<AdminConformanceResult, { evidenceKind: "production_adapter" }>>;

export function runAdminConformanceScriptedSelfTest<
  K extends string,
  Definition,
  Patch,
  Filter,
  Summary,
  Callback = never,
>(
  factory: AdminConformanceScriptedAdapterFactory<
    K, Definition, Patch, Filter, Summary, Callback
  >,
  options: AdminConformanceRunOptions,
): Promise<Extract<AdminConformanceResult, {
  evidenceKind: "scripted_test_double_self_test";
}>>;

export interface AdminError extends Error {
  readonly code:
    | "ADMIN_INPUT_INVALID" | "RESOURCE_ALREADY_EXISTS" | "RESOURCE_NOT_FOUND"
    | "REVISION_CONFLICT" | "RESOURCE_TOMBSTONED" | "RESOURCE_IN_USE"
    | "DELETE_NOT_ALLOWED" | "RESOURCE_REVOKED" | "QUERY_INVALID"
    | "CURSOR_INVALID" | "REF_STALE" | "FINGERPRINT_MISMATCH"
    | "RESOURCE_DISABLED" | "RESOLUTION_DENIED" | "ATTACHMENT_MISSING"
    | "ATTACHMENT_MISMATCH" | "ATTACHMENT_DUPLICATE" | "IDEMPOTENCY_CONFLICT"
    | "CONFORMANCE_SETUP_INVALID" | "CONTRACT_MISMATCH" | "SECURITY_CLAIM_INVALID";
  readonly kind?: string;
  readonly ref?: Readonly<{ kind: string; id: string; revision: number }>;
  readonly currentRevision?: number;
  readonly retry: "never" | "same_input" | "after_refresh";
  readonly recovery: "fix_input" | "refresh_ref" | "reattach" | "remove_references" | "contract_review";
  readonly causeRef?: string;
}
```

`AdminConformanceDescriptor.deleteCapability`是delete授权的canonical discriminant；`capabilities`只用于通用kit枚举，必须满足`deleteCapability="enabled"`当且仅当数组恰好含一次`"delete"`。不一致为`CONFORMANCE_SETUP_INVALID`，不得在运行时任选一个字段继续。

`packages/sdk/src/kernel/admin/errors.ts` 是上述 `AdminError` 的唯一 source owner。所有 Admin primitive、mutation、query、delete、freeze、attachment 与 conformance 实现都必须导入同一个 factory；领域 Item 只能映射自己的 domain error，不能复制或改写这张表：

| Code | retry | recovery |
|---|---|---|
| `ADMIN_INPUT_INVALID` | `never` | `fix_input` |
| `RESOURCE_ALREADY_EXISTS` | `never` | `fix_input` |
| `RESOURCE_NOT_FOUND` | `after_refresh` | `refresh_ref` |
| `REVISION_CONFLICT` | `after_refresh` | `refresh_ref` |
| `RESOURCE_TOMBSTONED` | `never` | `refresh_ref` |
| `RESOURCE_IN_USE` | `after_refresh` | `remove_references` |
| `DELETE_NOT_ALLOWED` | `never` | `fix_input` |
| `RESOURCE_REVOKED` | `never` | `refresh_ref` |
| `QUERY_INVALID` | `never` | `fix_input` |
| `CURSOR_INVALID` | `after_refresh` | `refresh_ref` |
| `REF_STALE` | `after_refresh` | `refresh_ref` |
| `FINGERPRINT_MISMATCH` | `after_refresh` | `refresh_ref` |
| `RESOURCE_DISABLED` | `after_refresh` | `refresh_ref` |
| `RESOLUTION_DENIED` | `after_refresh` | `refresh_ref` |
| `ATTACHMENT_MISSING` | `after_refresh` | `reattach` |
| `ATTACHMENT_MISMATCH` | `after_refresh` | `reattach` |
| `ATTACHMENT_DUPLICATE` | `never` | `reattach` |
| `IDEMPOTENCY_CONFLICT` | `never` | `fix_input` |
| `CONFORMANCE_SETUP_INVALID` | `never` | `fix_input` |
| `CONTRACT_MISMATCH` | `never` | `contract_review` |
| `SECURITY_CLAIM_INVALID` | `never` | `contract_review` |

Factory 输出必须是 copied/frozen safe error，`message` exact 等于 code，stack/raw cause 不可枚举或跨边界。`kind` 只有在已通过 safe kind validation 后才可带；`ref` 只能回显 caller 已提供且已验证的 exact ref；`currentRevision` 只对同 owner 已证明的 revision conflict 可带；`causeRef` 必须是有界 safe ref，不得携带正文、callback stack、secret 或路径。ITEM-02 的 `RuntimeHostError`（包括 storage/clock）保持自己的唯一 owner，不包装进 `AdminError`。

OwnerScope 由 Runtime 注入，不存在 public `owner/app/principal` 字段。每个 domain 必须实例化具体 Definition/Patch/Filter/Summary；禁止以 `unknown`/JSON bag 对 App 暴露。

## Conformance kit exact scope

`AdminConformanceDescriptor`是registration-owned closed descriptor。`capabilities`按`create,update,delete,get,list,freeze,attachment`的固定顺序出现、不得重复；`create/update/get/list/freeze`必须存在，`delete`只在`deleteCapability="enabled"`时存在，`attachment`只在factory实际返回唯一production registry时存在。schema token使用1～64-byte safe ASCII，`registrationVersion`为positive safe integer，sort tuple只能是`["id","revision"]`。descriptor、factory descriptor与每次adapter返回descriptor必须byte-equivalent；漂移在任何scenario service call前为`CONFORMANCE_SETUP_INVALID`。

Production factory只接收`scenarioId/scenarioSeed/ownerLane/lifecycle/faultPoint`这组test composition坐标。它不得接收raw `OwnerScope`、runtimeInstanceId、repository/Store handle、delete policy/capability override、Clock reading、cursor signer、attachment callback Map或Host claim override。`ownerLane`只要求factory通过真实Runtime composition产生两个隔离namespace；它不是public owner字段。`restart_same_namespace`只允许重开同seed/lane的durable namespace并取得新的Host runtime identity与empty process-local attachment registry，不能由kit mint identity或恢复callback。

Production factory必须返回领域现有typed application service和read-only digest projection；kit的所有mutation/query/freeze调用都经过`TypedAdminService`，attachment调用只经过该Runtime唯一`ExecutableAttachmentRegistry`。`inspectDurableState`只能读取现有owner的bounded digest/ref projection，不得写、修复、seed、purge或暴露definition/body/repository handle。fixture由domain factory按scenario seed构造typed Definition/Patch/Filter/Summary；它不是repository state。callback A/B只用于process-local identity测试，不进入fixture/evidence digest，也不被kit执行、复制或冻结。

当前conformance type block故意没有为`AdminConformanceAdapter`声明candidate `frozenUse` callback：`CTR-ITEM-06-005`的`resolveForUse` source surface尚未accepted，`WO-ITEM-06-007`因此保持`incomplete`。关闭该blocker时必须把accepted typed internal freeze/use application interface作为required adapter字段加入这里；不得用`unknown` callback、Store/frozen-registry handle或test-only boolean替代。其余descriptor/factory/seed/result字段已经冻结。

`seed`为1～128 UTF-8 bytes safe ASCII，regex exact为`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$`。十个scenario按上方union固定顺序执行；每个scenario seed固定为：

```text
scenarioSeed = SHA256(
  UTF8("prologue-admin-conformance-scenario-v1\0")
  || FRAME(UTF8(rootSeed))
  || FRAME(UTF8(scenarioId))
)
```

同root seed/scenario/descriptor必须产生相同fixture digest和observable outcome digest；不同scenario ID或seed必须改变scenario seed。fixture/data只能是typed safe graph；`fixtureDigest`由domain既有canonical codecs与fixed fixture labels产生，不能hash callback/function identity、owner、Clock、cursor text、path或raw object enumeration。runner不得使用random/Date/environment补seed，也不得在失败时换seed重跑制造通过。

场景覆盖固定为：typed create/get/list/update/delete happy path；全部stable Admin error code/retry/recovery观察；输入输出detached/deep-freeze/no-alias；foreign lane同形not-found与零cross-owner写；shared-ledger replay/crash window与update concurrency；registration-fixed capability和单一delete policy/tombstone行为；one-raw-page sparse/empty query与cursor error mapping；exact freeze/replay/stale/disabled/三policy use；full descriptor attachment retry/duplicate/mismatch/lease/detach/restart。descriptor不具有某optional capability时只执行对应negative absence assertion，不伪造pass。

`admin-fixtures.ts`只可提供`implementationKind="scripted_test_double"`的ordered scripted call double，用于证明runner会接受正确trace并拒绝错误trace。它不得实现mutation reducer、stored-record repository、query window/cursor、reference transaction、frozen registry、attachment slot state machine或durable restart；不得使用Map/Store/Clock/Host/file。scripted result固定`domainMatrixEligible=false`、只pass `CTR-ITEM-06-007`且不pass任何domain Behavior。`runAdminConformanceKit`只接受production factory；类型绕过、cast或descriptor伪装一律`SECURITY_CLAIM_INVALID`。

七个`excludedHostClaims`必须以type中exact顺序完整出现在descriptor和result，不能删除、重命名、标pass或用scripted/Memory result替代。即使production adapter observable scenario通过，kit本身也不证明Host-minted identity authenticity、跨进程durability、cursor密码学/single-use/restart、reference/tombstone transaction、multi-resource freeze transaction、dispatch-fence guard或OS sandbox/secret enforcement；这些证据只来自各source owner的真实Host/transaction tests。

runner只在全部applicable scenario通过后返回一次frozen result。scenario semantic mismatch、receipt/ref/error/copy/freeze/digest/call-count drift为`CONTRACT_MISMATCH`；malformed options/descriptor/factory/fixture或capability不一致为`CONFORMANCE_SETUP_INVALID`；扩大证据、scripted冒充production或host exclusion漂移为`SECURITY_CLAIM_INVALID`。被测service产生的expected Admin/RuntimeHost error只是oracle输入，不由runner包装或持久化。失败不返回partial result、不更新domain matrix；error/evidence只含safe kind、seed digest、scenario ID、CTR/BEH IDs与digest，不含definition、patch、filter/cursor、owner、callback、raw cause、stack或路径。

## Mutation/query algorithms

### 唯一 stored-record owner

`packages/sdk/src/kernel/admin/stored-record.ts` 是 `AdminStoredRecord<K,T>` 与其唯一 `CanonicalStoreCodec` owner。Admin resource row 永远提交非 `null` 的 union value：create/update 写 `{recordType:"live",snapshot}`，delete 写 `{recordType:"tombstone",tombstone}`。ITEM-06 禁止调用 AtomicStore 的 `commit(value:null)` 表示业务删除；Host 的不可读 physical tombstone 不能承载 Admin delete receipt，也不能满足 same-owner `RESOURCE_TOMBSTONED`。

stored-record codec 的 `codecId` 固定为 `admin-stored-record-<kind>`，`codecVersion` 等于 registration-owned positive integer `registrationVersion`。registrationVersion 必须在 nested snapshot codec identity/version、tombstone schema 或 outer encoding变化时递增。outer bytes 固定为：

```text
UTF8("prologue-admin-stored-record-v1\0")
|| FRAME(UTF8(recordType))
|| FRAME(UTF8(kind))
|| FRAME(UTF8(base10RegistrationVersion))
|| FRAME(UTF8(nestedCodecId))
|| FRAME(UTF8(base10NestedCodecVersion))
|| FRAME(nestedCanonicalBytes)
```

`recordType` 只能是 `live|tombstone`。live nested bytes 由 domain snapshot codec产生；tombstone nested bytes由 ACT-ITEM-06-004 的唯一 tombstone codec产生。encode/decode 后必须复验 outer kind/revision 与 nested ref、owner、fingerprint和 codec identity；未知 tag、trailing bytes、non-canonical re-encode或 cross-link drift 是 ITEM-02 `STORAGE_CORRUPT`。record、snapshot、tombstone与 bytes均 detached/deep-frozen。

### 统一 command 与 durable mutation ledger

- canonical command kind 固定为 `create | update | delete`；三者共用唯一 command fingerprint、ledger key、ledger codec/reducer和 terminal receipt owner。create 使用 expected revision `0`；update/delete要求 exact ref revision等于expected/current revision。
- public idempotency identity固定为 `owner × commandKind × idempotencyKey`。资源target、typed payload fingerprint、expected revision、registration-fixed delete capability/policy和changed-fields digest进入command fingerprint；同 identity 异 fingerprint在任何resource/reference/Clock调用前返回 `IDEMPOTENCY_CONFLICT`。
- delete typed payload fingerprint固定绑定 exact target与policy；delete changed-fields digest固定绑定 `live→tombstone`。App不能提供这两个digest、policy、capability或owner。
- mutation ledger storage kind固定 `admin-mutation-receipt`，schema `1`。ledger ID exact bytes为：

```text
UTF8("prologue-admin-mutation-key-v1\0" +
  "{\"appId\":" + JSON.stringify(appId) +
  ",\"ownerSubjectId\":" + JSON.stringify(ownerSubjectId) +
  ",\"commandKind\":" + JSON.stringify("create" | "update" | "delete") +
  ",\"idempotencyKey\":" + JSON.stringify(idempotencyKey) + "}")
```

ID是上述bytes的lowercase `sha256:<64 hex>`。状态机唯一为：

```text
absent -- deterministic rejection before intent --> rejected revision 1 (terminal)
absent -- complete intent CAS ------------------> prepared revision 1
prepared revision 1 -- exact phase proven ------> committed revision 2 (terminal)
prepared revision 1 -- deterministic conflict --> rejected revision 2 (terminal)
```

shared ledger使用typed phase codec保存 exact intent bytes与terminal receipt bytes：create/update intent含完整 live stored record、首次 Clock reading和resource commit proof；delete intent含完整 tombstone stored record、reference guard snapshot和guarded commit proof。committed row保存原始 `AdminMutationReceipt` 或 `AdminDeleteReceipt` canonical bytes；rejected只保存同一个AdminError factory产生的、已证明为deterministic business verdict的allowlisted safe projection。callback/codec contract failure、RuntimeHostError与unknown system failure不写成terminal rejection：prepare前保持absent，prepare后保持prepared。ledger不保存patch/callback/raw cause/stack/replay flag；terminal row在owner namespace生命周期内不可静默淘汰、覆盖或被resource delete删除，并计入Host quota。

每次 mutation严格执行：

1. closed-validate并canonicalize command；失败时ledger/resource/reference/Clock均为0。
2. 先读deterministic ledger。terminal same fingerprint返回原byte-equivalent receipt/error；任一state different fingerprint为`IDEMPOTENCY_CONFLICT`；prepared same fingerprint跳过业务prepare，直接从durable intent恢复exact phase。
3. ledger absent时才读取current `AdminStoredRecord`并执行typed preparation。确定existing/absent/tombstone/stale/capability/reference拒绝时写rejected r1；只有完整合法intent才能CAS prepared r1。CAS loser重读winner，不覆盖。
4. 只从prepared bytes重建exact phase。create/update重放相同StoreCommit；delete重放相同reference-guarded StoreCommit。不得重新采Clock、运行patch、选择policy、读取另一guard或创建新receipt。
5. exact phase receipt与prepared ref/revision/valueDigest/inputFingerprint以及delete guard proof逐项一致后，ledger才CAS committed r2。确定性race写rejected r2；unknown/corrupt/unavailable不猜成功。
6. terminal返回frozen copy。command A、command B完成后replay A仍读取A自己的terminal row；资源最新revision不参与重建旧结果。

create/update必须注入CTR-ITEM-02-009 `ClockPort`，不得读取`Date`、timer、environment或调用方时间。合法create intent只采样一次，`createdAtMs=updatedAtMs`；合法update保留createdAt，只用首次reading的wall time更新updatedAt。delete不采Clock。并发caller可能构造loser本地intent，但只有ledger CAS winner的Clock/intent成为durable truth；恢复不再次采样。

create/update的resource codec固定为`CanonicalStoreCodec<AdminStoredRecord<K,T>>`。create只接受absent，生成live revision1；current live为`RESOURCE_ALREADY_EXISTS`，current tombstone为`RESOURCE_TOMBSTONED`，不得用create复活。update只接受same-owner exact live record，生成live revision+1；absent/cross-owner-shaped absent为`RESOURCE_NOT_FOUND`，tombstone为`RESOURCE_TOMBSTONED`，stale revision为`REVISION_CONFLICT`。补偿或recreate若未来允许，必须是新的显式Contract，不由当前create/update猜测。

### Get/list/query exact semantics

`CTR-ITEM-06-004`只在concrete domain repository adapter内消费`AtomicStorePort`；public facade不暴露owner、kind、codec、sort或Store handle。`get(ref)`用Runtime-derived owner和registration-fixed `CanonicalStoreCodec<AdminStoredRecord<K,T>>`恰好读取一次：

- Store `null`或cross-owner-shaped absent：`RESOURCE_NOT_FOUND`，无current revision/owner。
- live record且nested snapshot ref exact等于caller ref：返回deep-frozen snapshot；live current ref不同：同形`RESOURCE_NOT_FOUND`。
- tombstone record且caller ref exact等于`tombstone.previousRef`或`tombstone.ref`：`RESOURCE_TOMBSTONED`；其他revision同形`RESOURCE_NOT_FOUND`。
- envelope、stored-record、nested snapshot/tombstone的owner/kind/id/revision/fingerprint不自洽：ITEM-02 `STORAGE_CORRUPT`。

domain query codec是plain closed exact descriptor，字段恰好`kind,filterSchemaVersion,summarySchemaVersion,maxCanonicalFilterBytes,maxCanonicalSummaryBytes,stableSortFields,parseFilter,canonicalFilterBytes,matches,projectSummary,canonicalSummaryBytes`。两个max bytes都是integer `1..65536`；sort exact为`readonly ["id","revision"]`；五个executable member必须callable。cursor如存在必须是1～4096 UTF-8 bytes、无C0/DEL control的exact opaque string；不trim/normalize/decode，缺省与`cursor:undefined`不等价。

list query identity使用domain typed filter codec与唯一同步SHA。`FRAME(bytes)`是4-byte unsigned big-endian length后接exact bytes：

```text
filterDigest = SHA256(
  UTF8("prologue-admin-filter-v1\0")
  || FRAME(UTF8(kind))
  || FRAME(UTF8(filterSchemaVersion))
  || FRAME(canonicalFilterBytes)
)

sortDigest = SHA256(
  UTF8("prologue-admin-sort-v1\0")
  || FRAME(UTF8(kind))
  || FRAME(UTF8("[\"id\",\"revision\"]"))
)

ownerBytes = UTF8(
  "{\"appId\":" + JSON.stringify(owner.appId) +
  ",\"ownerSubjectId\":" + JSON.stringify(owner.ownerSubjectId) + "}"
)

queryFingerprint = SHA256(
  UTF8("prologue-admin-query-v1\0")
  || FRAME(ownerBytes)
  || FRAME(UTF8(kind))
  || FRAME(UTF8(filterSchemaVersion))
  || FRAME(UTF8(summarySchemaVersion))
  || FRAME(UTF8(filterDigest))
  || FRAME(UTF8(sortDigest))
)
```

`limit`和cursor text不进入identity；Host另行绑定stored-record codec identity。filter/summary schema、canonical filter或fixed order变化使旧cursor invalid。

每次list严格：

1. Store前closed-validate owner/registration/query codec/filter/limit/cursor；filter canonical bytes连续两次byte-identical。public input malformed为`QUERY_INVALID`，codec违约为`CONTRACT_MISMATCH`，Store call 0。
2. 使用stored-record codec恰好调用一次`AtomicStorePort.list`；不能扫第二raw page。
3. 逐条验证envelope与stored record。tombstone row只跳过，不调用`matches/projectSummary`；live row按Host顺序执行typed matches和allowlist projection，不重排、不缓存。
4. matches必须exact boolean；summary必须detached/deep-frozen，canonical bytes连续两次相同。callback throw、unsafe graph、非确定/超限为`CONTRACT_MISMATCH`，不返回partial page。
5. 原样保留Host snapshotDigest/optional nextCursor。live filter与tombstone过滤都可产生sparse或empty non-terminal page；只有nextCursor缺省表示raw window结束。

Host/AtomicStore是window/cursor唯一owner；ITEM-06不签发、解析、缓存、持久化或包装第二token。token tamper/replay/expiry/restart或binding drift映射为Admin `CURSOR_INVALID`，不fallback。cursor消费后response loss、取消或projection失败时不猜、不自动replay；丢弃token，从无cursor开始新window。

### Delete policy、reference truth 与错误唯一触发

Delete使用与create/update相同ledger/stored-record codec。存在active reference create path时，`AdminReferenceTruthAdapter`必须由领域**现有**relation/repository owner实现，不是ITEM-06 global index。它先返回`targetRef,guardRevision,referenceCount,referenceSetDigest`，再在一个线性化点复验exact guard和resource revision并提交prepared tombstone StoreCommit。所有reference add/remove也必须经过同一领域transaction owner；AtomicStore普通`get`后再`commit`、JS mutex、process Map或第二reverse index都不满足Contract。

唯一例外是领域source Contract明确证明该kind不存在任何active-reference create path。该registration可硬编码`NoActiveReferenceDeclaration`并消费ITEM-06唯一`createNoActiveReferenceTruthAdapter`；declaration不能来自public/App/runtime option，own enumerable字段closed为`schemaVersion=1,kind,registrationVersion,contractId,activeReferenceCreatePaths="none"`，其中registrationVersion为integer `1..2147483647`，contractId exact匹配`^CTR-ITEM-[0-9]{2}-[0-9]{3}$`。缺失/extra/symbol/inherited/accessor/class/proxy/coercion/显式undefined、factory validation或Store wiring drift为`CONTRACT_MISMATCH`，不允许fallback为count=0；public delete试图注入/覆盖declaration为`ADMIN_INPUT_INVALID`且所有I/O 0。

```text
declarationFingerprint = "sha256:" + lowercaseHex(SHA256(
  UTF8("prologue-admin-no-active-reference-declaration-v1\0")
  || FRAME(UTF8(kind))
  || FRAME(UTF8(base10RegistrationVersion))
  || FRAME(UTF8(contractId))
  || FRAME(UTF8("none"))
))

referenceSetDigest = "sha256:" + lowercaseHex(SHA256(
  UTF8("prologue-admin-no-active-reference-set-v1\0")
  || FRAME(UTF8(declarationFingerprint))
  || FRAME(canonicalExactRefBytes(targetRef, kind))
))
```

该adapter的`inspect`固定返回`guardRevision=0,referenceCount=0`，不调用Store；same declaration+target跨factory/restart产生byte-equivalent digest。`commitTombstone`复验declaration-bound digest、target ref、commit owner/kind/id/expected revision、non-null typed tombstone与`leaseKey/leaseFence`同时缺省后，恰好调用一次同一factory Store的`commit`：success只返回`committed`与原guard；accepted revision conflict返回`resource_conflict(currentRevision)`；其他accepted Host error原样退出；malformed/unknown fail closed。它永不读/写第二row，永不返回`references_present|guard_changed|target_tombstoned`，因此只证明“target-row delete在该已声明无reference的domain可线性化”，不声称cross-record reference原子性。

使用该factory的每个domain registration必须在自身Contract/negative test列出为何没有active create path，并固定declaration。新增第一条active path前必须先替换为领域transaction adapter；仅有frozen snapshot、weak selector、analytics或历史receipt不自动算active reference。`artifact`与`app-data-collection`已存在active relation，禁止使用此factory，仍必须由ITEM-23/27真实transaction owner提供adapter。generic factory不内置随domain演化的kind denylist；eligibility由owner Contract、registration source review与domain conformance约束，不能由declaration shape验证代替。

| Policy | guarded delete | 已签发 frozen receipt 的后续 use | 新 resolve/mutate |
|---|---|---|---|
| `preserve_frozen_snapshot` | exact guard recheck后允许tombstone；记录commit-time count | attachment/capability仍满足时继续exact snapshot，不换latest | `RESOURCE_TOMBSTONED` |
| `revoke_on_next_use` | exact guard recheck后允许tombstone；记录commit-time count | 已dispatch truth不变；下一次未dispatch use由WO-005返回`RESOURCE_REVOKED` | `RESOURCE_TOMBSTONED` |
| `deny_while_referenced` | count>0为`RESOURCE_IN_USE`；count=0且commit-time exact recheck才允许tombstone | 合法commit时没有active reference；历史receipt不等于active reference | `RESOURCE_TOMBSTONED` |

reference add与deny-delete并发只有两种合法结果：add先线性化则delete `RESOURCE_IN_USE`；delete先线性化则add `RESOURCE_TOMBSTONED`。reference guard drift但没有active reference时delete为`REVISION_CONFLICT`并要求新command/key；不得在prepared command中换guard snapshot。

`DELETE_NOT_ALLOWED`唯一触发是registration-fixed `deleteCapability="disabled"`；它由shared ledger保存为deterministic rejected terminal，不能由caller/policy/当前reference状态触发。`RESOURCE_REVOKED`唯一触发是WO-005处理`revoke_on_next_use` tombstone后的下一次未dispatch frozen use；delete/create/update/get/list本身都不返回它。already tombstoned + same ledger identity是原terminal replay；different delete identity返回`RESOURCE_TOMBSTONED`，不得从当前tombstone合成winner receipt。

Resource-kind capability/policy只允许plan registration matrix固定值。改变capability/policy、stored-record/tombstone schema、reference linearization或ledger receipt形状是breaking/security review。

### Executable attachment registry 与 use lease

Executable attachment 是 Runtime process 内 callback 的唯一绑定表，不是 definition repository、durable ledger 或 Host capability。每个 Runtime instance / owner composition 必须只创建一个 `ExecutableAttachmentRegistry`；registry factory 内恰好一个 private slot map 是 `exact ref × attachment key` 的唯一 callback mapping owner。禁止 module-global singleton、第二 callback map、lease map、Store row、filesystem serialization、WeakMap side channel或由各domain另建registry。`runtimeInstanceId`必须取自CTR-ITEM-02-002已验证`RuntimeIdentity.runtimeInstanceId`：Host在每次new adapter handshake中mint并绑定receipt；ITEM-06只复制其1～256-byte safe ASCII值，不mint、不认证、不从App/clock/random/environment/path/history补造。

`ExecutableAttachmentDescriptor`是full descriptor，closed字段恰好`ref,key,version,fingerprint`：

- `ref`先验证为plain closed exact object，并只通过own property descriptor取得`kind`：descriptor必须是`enumerable=true`的string data property且没有getter/setter；实现不得为获得expectedKind直接求值`ref.kind`。随后按WO-001 kind规则校验、复制该字符串，再把detached kind作为`validateExactRef(ref, kind)`的expectedKind；因此revision是exact事实。`ownKeys/getOwnPropertyDescriptor`等任一Proxy trap异常都在lookup前拒绝；registry不做latest/name lookup，也不验证definition是否durable存在。
- `key`为1～128 UTF-8 bytes，`version`为1～64 UTF-8 bytes；两者都必须exact匹配`^[A-Za-z0-9][A-Za-z0-9._:@-]*$`，不trim、不Unicode normalize、不接受slash/control/alias。
- `fingerprint`必须是exact lowercase `sha256:<64 hex>`。它绑定domain定义的executable protocol/content；callback identity不进入fingerprint。
- descriptor、ref、receipt、lease metadata必须detached/deep-frozen。callback只验证`typeof callback === "function"`，随后作为opaque reference保存在唯一slot；registry不得读取其name/prototype/property、调用、clone、bind、freeze、serialize、hash或写入error/log。`AttachmentUseLease` outer object与metadata冻结，但callback本身不被registry改写。

slot key使用collision-free canonical bytes，而不是caller object identity：

```text
slotKeyBytes = UTF8("prologue-admin-attachment-slot-v1\0")
  || FRAME(canonicalExactRefBytes(ref, ref.kind))
  || FRAME(UTF8(key))

descriptorBytes = UTF8("prologue-admin-attachment-descriptor-v1\0")
  || FRAME(canonicalExactRefBytes(ref, ref.kind))
  || FRAME(UTF8(key))
  || FRAME(UTF8(version))
  || FRAME(UTF8(fingerprint))
```

registry拥有两个从`1n`开始、每次成功后`+1n`的process-local positive `bigint` counter：successful new attachment generation与successful use-lease sequence。counter只用于同一registry instance内区分attach incarnation/lease；不持久化、不从时钟或随机源恢复，也不暴露为JSON/number。preimage使用其无前导零base-10文本，因此没有number wrap或精度丢失分支。

```text
receiptDigest = SHA256(
  UTF8("prologue-admin-attachment-receipt-v1\0")
  || FRAME(UTF8(runtimeInstanceId))
  || FRAME(UTF8(base10AttachmentGeneration))
  || FRAME(descriptorBytes)
)

leaseDigest = SHA256(
  UTF8("prologue-admin-attachment-use-lease-v1\0")
  || FRAME(UTF8(runtimeInstanceId))
  || FRAME(UTF8(attachmentReceiptDigest))
  || FRAME(UTF8(base10LeaseSequence))
  || FRAME(descriptorBytes)
)
```

全部SHA只消费ITEM-02唯一同步`sha256Digest`；callback identity、function text、object address、clock、random、owner、path不进入preimage。receipt/lease digest是process-local binding evidence，不是durable authorization、idempotency key、dispatch fence或可跨restart恢复的token。

三个方法都是无I/O同步operation，validation完成后在registry的一次不可分割state transition线性化；没有await、background cleanup、timer或callback invocation：

1. `attach`在slot absent时分配下一generation、保存full descriptor + opaque callback + frozen original receipt并返回receipt。slot已有exact descriptor且`Object.is(input.callback, storedCallback)`时是safe retry，返回同一个byte-equivalent receipt且counter不变；descriptor exact但callback identity不同唯一返回`ATTACHMENT_DUPLICATE`；同exact ref+key但version或fingerprint不同返回`ATTACHMENT_MISMATCH`。任何失败都不替换现有callback。
2. `resolveUseLease`只接受full descriptor。slot absent返回`ATTACHMENT_MISSING`；同slot descriptor version/fingerprint drift返回`ATTACHMENT_MISMATCH`；exact match分配下一lease sequence并返回当前generation绑定的process-local lease。它不调用callback、不检查resource latest、不持久化lease。consumer只可把lease交给当前pre-dispatch call；dispatch/receipt/reconcile仍由ITEM-04/10 owner处理。
3. `detach`必须同时提交full descriptor和当前`expectedAttachmentReceiptDigest`。slot absent返回`ATTACHMENT_MISSING`；descriptor或receipt digest不等于current generation返回`ATTACHMENT_MISMATCH`；exact match删除slot。expected receipt guard阻止旧detach在same-descriptor detach→reattach ABA后删除新generation。方法同步返回，因此不存在process仍存活但detach response outcome未知的durable reconciliation；process crash则整个registry消失。

并发结果只由上述线性化顺序决定：

- 两个different-callback attach竞争empty slot：一个成功，loser exact descriptor为`ATTACHMENT_DUPLICATE`，descriptor drift为`ATTACHMENT_MISMATCH`。
- `resolveUseLease`先线性化时返回的lease继续持有当时callback，之后detach不能追溯撤销；该lease只授权其既定pre-dispatch call。detach先线性化时后续resolve为`ATTACHMENT_MISSING`。
- detach后允许exact reattach并创建new generation/receipt；old lease仍指向old callback，old detach receipt guard不能删除new generation。registry不保留detached tombstone或第二lease owner。
- restart创建empty registry；durable definition/frozen descriptor仍可inspect，但任何resolve在exact reattach前为`ATTACHMENT_MISSING`。旧receipt/lease/runtimeInstanceId不能恢复callback。

malformed factory/options/method input、non-callable callback、unsafe descriptor或extra/accessor/inherited/proxy shape为`ADMIN_INPUT_INVALID`；accepted primitive出现不可能的internal违约为`CONTRACT_MISMATCH`。`ATTACHMENT_MISSING`只说明caller提供的exact ref+key在当前registry无active slot；`ATTACHMENT_MISMATCH`只说明同slot的version/fingerprint/current receipt不等；`ATTACHMENT_DUPLICATE`只说明exact descriptor已有不同callback identity。error只能由ITEM-06唯一factory构造，message exact等于code，可带caller已验证safe ref；不得回显key/version/fingerprint/callback/raw cause/stack/runtimeInstanceId或其他slot。

## Contract 表

| Contract ID | Surface | Exact input/output | Error codes | Mock / consumers | Version |
|---|---|---|---|---|---|
| CTR-ITEM-06-001 | typed create/register | Runtime owner + typed definition + key；shared ledger prepared→`AdminStoredRecord.live` CAS→committed；revision-1 snapshot + exact receipt | `ADMIN_INPUT_INVALID`、`CONTRACT_MISMATCH`、`RESOURCE_ALREADY_EXISTS`、`RESOURCE_TOMBSTONED`、`IDEMPOTENCY_CONFLICT`；ITEM-02 `STORAGE_CORRUPT/STORAGE_UNAVAILABLE/CLOCK_UNSAFE` 原样保持 | memory repo + injected Clock；domain Admin/ITEM-27 | command/ledger/stored-record schema 1；registrationVersion owns codec evolution |
| CTR-ITEM-06-002 | typed update/replace | exact live ref + typed patch/replacement + expectedRevision + key；shared ledger prepared→next live union CAS→committed；next snapshot + changed digest + exact receipt | `ADMIN_INPUT_INVALID`、`CONTRACT_MISMATCH`、`RESOURCE_NOT_FOUND`、`REVISION_CONFLICT`、`RESOURCE_TOMBSTONED`、`IDEMPOTENCY_CONFLICT`；ITEM-02 `STORAGE_CORRUPT/STORAGE_UNAVAILABLE/CLOCK_UNSAFE` 原样保持 | conflict repo + injected Clock；domain Admin/binding | update/ledger/stored-record schema 1 |
| CTR-ITEM-06-003 | delete/unregister | exact live ref/revision/key + registration-fixed capability/policy +（有active path时）domain transaction truth adapter，或（domain Contract声明无active path时）ITEM-06 no-active factory；shared ledger + guarded revision+1 typed tombstone + exact receipt | `ADMIN_INPUT_INVALID`、`RESOURCE_NOT_FOUND`、`REVISION_CONFLICT`、`RESOURCE_TOMBSTONED`、`RESOURCE_IN_USE`、`DELETE_NOT_ALLOWED`、`IDEMPOTENCY_CONFLICT`、`CONTRACT_MISMATCH`；ITEM-02/transaction Host errors原样保持；不返回`RESOURCE_REVOKED` | production no-active target-row adapter + scripted atomic guard；active relation的real conformance仍由domain owner提供 | delete command/tombstone/receipt/no-active declaration schema 1；guard/declaration/linearization/capability/policy变化breaking/security review |
| CTR-ITEM-06-004 | get/list/query | exact ref 或 Runtime owner + registration-fixed kind/stored-record codec + typed filter + limit/opaque Host cursor；get区分same-owner tombstone；list恰好读取一个fixed `(id,revision)` raw page并跳过tombstone、原序filter/project live records，允许sparse/empty并保留Host digest/cursor | `ADMIN_INPUT_INVALID`、`RESOURCE_NOT_FOUND`、`RESOURCE_TOMBSTONED`、`QUERY_INVALID`、`CURSOR_INVALID`、`CONTRACT_MISMATCH`；ITEM-02 `STORAGE_CORRUPT/STORAGE_UNAVAILABLE` 原样保持 | deterministic AtomicStore + typed stored-record/domain query codec；14 domain Admin services/App/catalog/Agent | query envelope 1；stored-record registrationVersion/filter additive/fixed raw-order/cursor ownership改变breaking |
| CTR-ITEM-06-005 | freeze/resolve exact | run/session refs + exact refs + fingerprints + capability digest；bundle entry持久化optional full attachment descriptor而非callback，pre-dispatch resolve消费CTR-006 process-local use lease | `REF_STALE`、`FINGERPRINT_MISMATCH`、`RESOURCE_DISABLED`、`RESOURCE_REVOKED`、`RESOLUTION_DENIED`、`ATTACHMENT_MISSING`、`ATTACHMENT_MISMATCH` | frozen registry + executable attachment registry；Agent/Function/Character | receipt schema 1；attachment binding变化breaking；其余尚未闭合source见WO-005 blockers |
| CTR-ITEM-06-006 | executable attachment | Runtime instance ID + full descriptor（exact ref/key/version/fingerprint）+ opaque callback；single process-local registry `attach → resolveUseLease → detach`，receipt guard防ABA，restart为空 | `ADMIN_INPUT_INVALID`、`ATTACHMENT_MISSING`、`ATTACHMENT_MISMATCH`、`ATTACHMENT_DUPLICATE`、`CONTRACT_MISMATCH` | production factory + hand-authored restart/race fixture；Contract/Tool/Skill/Hook/Provider及WO-005 pre-dispatch use | protocol 1；descriptor/preimage/error trigger/linearization/lease或detach guard变化breaking；callback/lease never persisted |
| CTR-ITEM-06-007 | Admin conformance kit | production typed adapter factory + exact registration descriptor + deterministic root/scenario seed + typed fixture；十类scenario经existing service/registry产生machine result；scripted ordered-call self-test固定不可用于domain matrix | `CONFORMANCE_SETUP_INVALID`、`CONTRACT_MISMATCH`、`SECURITY_CLAIM_INVALID`；被测Admin/RuntimeHost errors只作expected oracle且保持原owner | shared harness；14 production registrations + ACT-008 delivery/UI-control N/A assertions/CI；scripted double只自测runner | suite major 1；scenario additions minor；factory input/descriptor/evidence scope/exclusion集合变化breaking/security review |

## Error、安全与 version invariants

`AdminError` 固定含 code、kind、safe exact ref（若 caller 已知）、currentRevision（仅同 owner）、retry/recovery、causeRef；跨 owner get 与不存在均为相同 `RESOURCE_NOT_FOUND` 且无 current revision。

Tombstone、list、error、audit 不含 secret、prompt/body、auth metadata、callback stack、产品 entity 或裸路径。list 只返回 domain allowlist summary；filter/cursor 原文、未命中 definition 和 owner 不进入 page/error/log。Attachment callback与use lease只在唯一registry/process memory；descriptor/receipt/lease metadata copied/frozen但callback保持opaque，restart 后必需full-descriptor exact reattach。Mock 与 production 共用 fingerprint、command reducer、query compiler、fixed raw-page projection、delete policy、attachment factory和errors；cursor/snapshot consumption 仍只属于各自 Host，Host-only capabilities 显式 excluded。

ITEM-30 compat adapter 只能调用具体 domain application service，不能拿 `TypedAdminService` generic repository handle。ITEM-27 只把 collection definition 注册为 `app-data-collection`；App records 不属于本 registry。
