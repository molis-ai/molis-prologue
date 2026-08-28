# ITEM-06 Admin Registry Contracts

Contract version：`1.0.0-rc.22`；command/query/freeze/attachment/conformance schemas：`1`。

ExactRef owner correction：`ExactRef<K>` declaration仍唯一在Kernel identity；canonical value grammar、closed object/byte decode与canonical bytes实现由`kernel/core`持有。ITEM-06现有`validateExactRef/canonicalExactRefBytes`是Admin error-policy adapter，非法输入仍精确为`ADMIN_INPUT_INVALID`；tombstone/freeze reader只消费Kernel canonical-byte decoder并保持既有损坏映射，所有bytes与边界不变。Admin attachment等历史内嵌object reader仍是后续Admin core归位的明确债务，不得据此新增第二reader或宣称035已全仓清零。

## Typed primitives 与 exact methods

```ts
export type DeletePolicy =
  | "preserve_frozen_snapshot"
  | "revoke_on_next_use"
  | "deny_while_referenced"; // P0 Domain classifyDeletePolicyV1({ policy })；未知字面 ADMIN_INPUT_INVALID

export type AdminDeleteCapability = "enabled" | "disabled"; // P0 Domain classifyAdminDeleteCapabilityV1({ capability })；未知字面 ADMIN_INPUT_INVALID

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

/** Internal registration-owned definition → live snapshot state projection. */
export interface AdminMutationStateProjection<T> {
  readonly projectState: (
    definition: Readonly<T>,
  ) => "active" | "disabled";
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

export type AdminFreezeDigest = `sha256:${string}`;

export type FreezeExactInput<K extends string> =
  | Readonly<{
      sessionRef: ExactRef<"session">;
      operationRef?: never;
      resources: readonly Readonly<{
        ref: ExactRef<K>;
        expectedFingerprint: AdminFreezeDigest;
      }>[];
      capabilityContextDigest: AdminFreezeDigest;
      idempotencyKey: string;
    }>
  | Readonly<{
      sessionRef: ExactRef<"session">;
      operationRef: ExactRef<"operation">;
      resources: readonly Readonly<{
        ref: ExactRef<K>;
        expectedFingerprint: AdminFreezeDigest;
      }>[];
      capabilityContextDigest: AdminFreezeDigest;
      idempotencyKey: string;
    }>;

export interface FrozenResourceEntry<K extends string, Definition> {
  readonly snapshot: AdminSnapshot<K, Definition>;
  readonly deletePolicy: DeletePolicy;
  readonly attachment?: Readonly<{
    descriptor: ExecutableAttachmentDescriptor<K>;
  }>;
}

export interface FrozenResourceReceipt<K extends string, Definition> {
  readonly bundleRef: ExactRef<"frozen-resource-bundle">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef?: ExactRef<"operation">;
  readonly resources: readonly FrozenResourceEntry<K, Definition>[];
  readonly capabilityContextDigest: AdminFreezeDigest;
  readonly issuedAtMs: number;
  readonly commandFingerprint: AdminFreezeDigest;
  readonly receiptDigest: AdminFreezeDigest;
}

export interface AdminFrozenBundleRecord<K extends string, Definition> {
  readonly schemaVersion: 1;
  readonly ownerNamespaceDigest: AdminFreezeDigest;
  readonly resourceKind: K;
  readonly storedRecordCodecId: string;
  readonly storedRecordCodecVersion: number;
  readonly attachmentBindingVersion?: string;
  readonly clockReading: ClockReading;
  readonly receipt: FrozenResourceReceipt<K, Definition>;
}

export interface ReadFrozenBundleInput {
  readonly bundleRef: ExactRef<"frozen-resource-bundle">;
  readonly expectedReceiptDigest: AdminFreezeDigest;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef?: ExactRef<"operation">;
  readonly capabilityContextDigest: AdminFreezeDigest;
}

export interface ReadFrozenBundleByCommandKeyInput {
  readonly sessionRef: ExactRef<"session">;
  readonly operationId: string;
  readonly idempotencyKey: string;
}

export type ReadFrozenBundleByCommandKeyResult<
  K extends string,
  Definition,
> =
  | Readonly<{ kind: "absent" }>
  | Readonly<{
      kind: "present";
      receipt: FrozenResourceReceipt<K, Definition>;
    }>;

export interface FrozenResourceUseLease<
  K extends string,
  Definition,
  Callback = never,
> {
  readonly bundleRef: ExactRef<"frozen-resource-bundle">;
  readonly receiptDigest: AdminFreezeDigest;
  readonly resourceRef: ExactRef<K>;
  readonly snapshot: AdminSnapshot<K, Definition>;
  readonly observedRecord: Readonly<{
    ref: ExactRef<K>;
    valueDigest: AdminFreezeDigest;
    recordType: "live" | "tombstone";
  }>;
  readonly capabilityContextDigest: AdminFreezeDigest;
  readonly useDigest: AdminFreezeDigest;
  readonly attachment?: AttachmentUseLease<K, Callback>;
}

export interface AdminFreezeService<K extends string, Definition, Callback = never> {
  freeze(input: FreezeExactInput<K>): Promise<FrozenResourceReceipt<K, Definition>>;
  readBundle(input: ReadFrozenBundleInput): Promise<
    FrozenResourceReceipt<K, Definition>
  >;
  readBundleByCommandKey(
    input: ReadFrozenBundleByCommandKeyInput,
  ): Promise<ReadFrozenBundleByCommandKeyResult<K, Definition>>;
  resolveForUse(input: Readonly<{
    bundleRef: ExactRef<"frozen-resource-bundle">;
    expectedReceiptDigest: AdminFreezeDigest;
    sessionRef: ExactRef<"session">;
    operationRef?: ExactRef<"operation">;
    resourceRef: ExactRef<K>;
    capabilityContextDigest: AdminFreezeDigest;
  }>): Promise<FrozenResourceUseLease<K, Definition, Callback>>;
}

export interface AdminFrozenAttachmentBinding<K extends string, Definition> {
  readonly bindingVersion: string;
  descriptorFor(
    snapshot: Readonly<AdminSnapshot<K, Definition>>,
  ): ExecutableAttachmentDescriptor<K> | null;
}

export function createAdminFreezeService<
  K extends string,
  Definition,
  Callback = never,
>(options: Readonly<{
  owner: OwnerScope;
  resourceKind: K;
  deletePolicy: DeletePolicy;
  store: AtomicStorePort;
  clock: ClockPort;
  storedRecordCodec: CanonicalStoreCodec<AdminStoredRecord<K, Definition>>;
  attachment?: Readonly<{
    binding: AdminFrozenAttachmentBinding<K, Definition>;
    registry: ExecutableAttachmentRegistry<K, Callback>;
  }>;
}>): AdminFreezeService<K, Definition, Callback>;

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

`AdminResourceState`是跨live/tombstone的语义枚举；`AdminSnapshot.state`只允许`active|disabled`。`tombstoned`只能由`AdminStoredRecord.recordType="tombstone"`表达，不能构造含definition value的tombstoned snapshot。`AdminMutationStateProjection`是internal registration seam，不进入public create/update input；concrete registration只可从完整canonical next definition同步派生state，ITEM-06仍验证exact closed enum。

## Freeze / frozen-use exact contract

`createAdminFreezeService`是ITEM-06唯一bundle codec/use algorithm owner；owner、resource kind、delete policy、stored-record codec、Clock与optional attachment binding/registry都由Runtime/concrete registration固定注入，method/public input不得覆盖。`FreezeExactInput`必须含session exact ref，operation只能在session下出现；resources为同kind的`1..64`个exact ref/fingerprint，按ID UTF-16 code unit再按revision numeric canonical排序，拒绝duplicate exact ref及同ID多revision。所有input/options/binding result均为closed own data shape；digest exact为`^sha256:[0-9a-f]{64}$`，idempotency key为UTF-8 `1..256` bytes、binding version为`1..64` bytes，二者分别exact匹配`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`与`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,63}$`。

唯一新增durable fact是现有`AtomicStorePort`中的单row：owner为Runtime-derived scope，kind=`frozen-resource-bundle`，id=`freezeKey`，expected revision=`0`，committed revision=`1`，codec ID=`admin-frozen-resource-bundle-${resourceKind}`，codec version=`storedRecordCodec.codecVersion`，idempotency key=`freezeKey`。row value是`AdminFrozenBundleRecord` schema 1且immutable，header显式保存owner namespace digest、resource kind、stored-record codec ID/version与optional attachment binding version，receipt保存业务`commandFingerprint`；不写shared mutation ledger，不建第二idempotency index、latest cache、multi-row Port或GC owner。完整canonical bundle受AtomicStore 1,048,576-byte上限约束，oversize在commit前以`CONTRACT_MISMATCH`关闭。

Store提交指纹是不同的local fact：先构造完整`AdminFrozenBundleRecord`与private bundle codec，再把exact no-control tuple `{owner,kind:"frozen-resource-bundle",id:freezeKey,expectedRevision:0,value:bundleRecord,codec:bundleCodec}`交给accepted `packages/sdk/src/storage/atomic-store.ts` `computeAtomicCommitFingerprint`，所得`commitFingerprint`才能写入`StoreCommit.inputFingerprint`。helper内部以codec canonical bytes的`valueDigest`绑定完整bundle，因而Clock/snapshots/descriptor/receipt的任何bytes变化都会改变`commitFingerprint`；它不等于只绑定业务request的`commandFingerprint`。`commitFingerprint`、Store receipt和Store ledger不得回填bundle value/receipt/preimage，`commandFingerprint`也不得包含Clock、snapshot、bundle digest或`commitFingerprint`；单向关系只能是`request → commandFingerprint`、`commandFingerprint + frozen facts + Clock → bundleBytes/valueDigest`、`complete Store tuple → commitFingerprint`。bundle envelope/commit receipt必须交叉验证exact bundle ref、derived owner digest、injected codec version、previous/revision `0/1`、receipt `inputFingerprint=commitFingerprint`、`valueDigest=SHA256(bundleBytes)`且无lease fence；record header必须与factory exact。resource envelope同样必须验证owner digest、injected codec version与decoded record/ref cross-link，违反这些不可能关系为ITEM-02 `STORAGE_CORRUPT`。

freeze顺序固定为：closed validation → derive owner namespace/freeze key/command fingerprint → bundle-first replay或conflict → 资源canonical pass A → 每个optional attachment descriptor连续两次确定性binding → 同序pass B → accepted Clock恰好一次 → complete bundle/value digest → accepted helper计算Store commit fingerprint → revision-1 bundle commit。pass A/B的envelope exact ref、value digest、record type与snapshot fingerprint必须逐项相同；同序两遍的稳定区间在pass A最后一次read与pass B第一次read之间重叠，因此产生一个same-kind coherent frozen set，无需新增Host multi-row transaction。existing same command返回原byte-equivalent receipt且resource/Clock/binding/helper/commit调用0；different command为`IDEMPOTENCY_CONFLICT`。

同same-key concurrent caller即使`commandFingerprint`相同，也可因各自的accepted Clock reading不同而产生不同bundle value/`commitFingerprint`；AtomicStore的`IDEMPOTENCY_CONFLICT`在此是预期Store-level conflict，service只重读一次durable winner bundle，winner内业务`commandFingerprint`相同就返回winner original receipt，不同才是Admin `IDEMPOTENCY_CONFLICT`。after-commit response loss不在当次调用自动发第二次commit；Runtime error保持原owner，caller显式same-input retry从bundle-first get开始，若winner已存在则resource/Clock/binding/helper/commit调用全0，若row确定absent则才跑新的完整attempt。该新attempt若与迟到的原commit冲突，仍只按上述winner读和业务fingerprint裁决；不猜结果、不第三遍读取。

`readBundle`只接受bundle ref revision1、expected receipt digest、exact scope与capability context；它读取/验证bundle row恰好一次并返回原detached/deep-frozen receipt，current resource/Clock/binding/attachment调用0且不写新fact。absent或scope/context mismatch同形`RESOLUTION_DENIED`，只有matching scope/context下receipt digest mismatch才`FINGERPRINT_MISMATCH`。session/operation refs与capability digest都只是trusted internal equality binding，不证明Session授权或Policy verdict。它是domain recovery/inspection的唯一窄seam，consumer不得deep-read AtomicStore或复制private codec。

`readBundleByCommandKey`是同一`AdminFreezeService`拥有的internal read-only correction，不是historical resolve success proof、use lease或dispatch authority。input为closed exact三键`sessionRef,operationId,idempotencyKey`：session为exact ref；operationId只按existing operation exact-ref ID grammar复制为stable safe ID，不接受或查询current operation revision；key沿用freeze exact grammar。`capabilityContextDigest`不得作为required、optional、ignored或兼容字段留在DTO。factory在构造期捕获Store `get`方法与original receiver，input的extra/symbol/inherited/accessor/class/array/Proxy/coercion/explicit `undefined`在Store前关闭；运行期不重读dependency property。output closed union仅为frozen`{kind:"absent"}`或`{kind:"present",receipt}`，没有第三态。

owner用captured `ownerNamespaceDigest`、`resourceKind`与incoming key调用existing `computeFreezeKey`，只定位`{kind:"frozen-resource-bundle",id:freezeKey,revision:1}`并至多执行一次exact Store get。absent是合法read result且所有其他dependency调用0。present先逐字复用private bundle codec、canonical envelope、owner/kind/ref/revision、value digest与record header integrity；随后要求stored session exact相等、stored operation ref存在且其`id===operationId`。same key但session或operation ID不同稳定`IDEMPOTENCY_CONFLICT`且不泄漏stored receipt；current operation exact revision无论怎样漂移都不参与比较。

scope ID绑定通过后，owner以stored historical exact `sessionRef`和`operationRef`（包含原revision）、stored resources的exact ref/fingerprint、stored `capabilityContextDigest`、incoming key及captured owner/resource kind/stored-record codec/delete policy/attachment-binding facts重算existing command fingerprint；禁止用current operation revision、current capability digest、current resource或consumer-supplied replacement facts。重算值与stored `commandFingerprint`不等表示durable row/command integrity损坏，保持ITEM-02 Runtime owner `STORAGE_CORRUPT`，不洗成caller conflict。success只从已validated decoded canonical fact返回fresh detached/deep-frozen original receipt，不返回Store alias。present、conflict、corrupt、unavailable、unknown与并发read/freeze visibility每次总get最多1；current resource/Clock/binding/attachment/commit/list/latest调用0，write=0；Store/codec corrupt或dependency unavailable/unknown继续用existing Runtime safe error供consumer映射reconciliation，不fallback `freeze/readBundle/resolveForUse`或current resolve。

这是read-by-key + stored command self-proof，不是incoming command equality：Admin generic row/key owner不解释consumer selection、requirements、payload或它们派生的capability digest。consumer取得present receipt后，必须按自己的owner Contract验证这些incoming facts与receipt内historical facts是否匹配，并在drift时fail/reconcile closed；Admin不得提前接受、拒绝或把这些payload差异映射成`IDEMPOTENCY_CONFLICT`。

`resolveForUse`复用同一private bundle read path且总bundle get仍恰好一次，随后按membership validation → current resource row恰好一次 → registration-fixed live/tombstone matrix → optional唯一registry `resolveUseLease`恰好一次 → detached/deep-frozen lease。current row read是本次use的线性化点；live same/newer revision继续返回bundle内old snapshot，disabled为`RESOURCE_DISABLED`；低于frozen revision或same revision的fingerprint/valueDigest与bundle canonical live bytes不等为`STORAGE_CORRUPT`；preserve tombstone继续，revoke为`RESOURCE_REVOKED`，deny为`RESOLUTION_DENIED`。use read先于update/delete时已签发lease不被追溯撤销；mutation先时按current winner裁决。capability context只绑定trusted internal context，不是Policy allow receipt、approval或Host execution authority；下游ITEM-12/04/10仍各自执行既有职责，但不是本Contract前置。

freeze/use稳定Admin errors完整集合为`ADMIN_INPUT_INVALID`、`IDEMPOTENCY_CONFLICT`、`REF_STALE`、`RESOURCE_TOMBSTONED`、`FINGERPRINT_MISMATCH`、`RESOURCE_DISABLED`、`RESOURCE_REVOKED`、`RESOLUTION_DENIED`、`ATTACHMENT_MISSING`、`ATTACHMENT_MISMATCH`、`CONTRACT_MISMATCH`；command-key read只新增`absent|present`结果，不新增错误码，caller session/operation-ID drift复用`IDEMPOTENCY_CONFLICT`，consumer payload/capability drift不由Admin裁决，durable integrity与Store unavailable/unknown保持Runtime owner。Store/Clock/codec corruption继续由ITEM-02 Runtime error owner产生/安全归一。完整local bundle tuple已验证后accepted fingerprint helper仍拒绝，证明private bundle codec/tuple违约，只是Admin `CONTRACT_MISMATCH`且Store commit调用0；不得将这个implementation defect当成caller `ADMIN_INPUT_INVALID`。catch只接受closed safe projection并经唯一factory重建；仅bundle commit site的coherent Runtime conflict可触发winner reread，CTR-006 resolve只透传`ATTACHMENT_MISSING|ATTACHMENT_MISMATCH`，其他dependency throw/code不得洗成业务结果。bundle/scope/context/member mismatch fail closed且不泄漏foreign facts。accepted `AdminSnapshot.owner`只存在于owner-scoped typed snapshot并须与factory owner exact cross-link；bundle header不另存raw owner，callback、secret、path与raw cause不进入bundle/use metadata、error或log。API无`AbortSignal`/deadline/hidden timeout；outer caller放弃pending结果不推断Store outcome、不执行callback，freeze只以same input/key bundle-first retry。

Mock只可用确定性AtomicStore、injected Clock、typed stored-record codec、deterministic attachment binding与CTR-006 registry跑同一算法/状态机；不得用Map bundle registry、scripted compare-and-commit或mock callback证明Host durability、Policy、dispatch、sandbox或跨进程能力。真实消费者是concrete domain resolver/application service及Agent/Function/Character/Model/Tool/Skill等pre-dispatch composition；consumer只持久化bundle ref/receipt digest，通过`readBundle`恢复receipt，每次dispatch前取得一次process-local lease，不缓存lease、deep-read Store或改读latest。跨kind aggregate由对应consumer组合多个bundle refs，ITEM-06不拥有跨kind atomic receipt。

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

export type AdminConformanceExpectedErrorCaseId =
  | "create-existing" | "get-absent" | "update-absent" | "update-stale"
  | "delete-absent" | "delete-stale" | "get-tombstoned"
  | "delete-tombstoned" | "delete-in-use" | "delete-disabled"
  | "query-invalid" | "cursor-invalid" | "freeze-stale"
  | "freeze-fingerprint" | "freeze-disabled" | "freeze-conflict"
  | "use-disabled" | "use-revoked" | "use-denied"
  | "attachment-missing" | "attachment-mismatch" | "attachment-duplicate";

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
  readonly frozenScope:
    | Readonly<{
        sessionRef: ExactRef<"session">;
        operationRef?: never;
      }>
    | Readonly<{
        sessionRef: ExactRef<"session">;
        operationRef: ExactRef<"operation">;
      }>;
  readonly capabilityContextDigest: `sha256:${string}`;
  readonly alternateCapabilityContextDigest: `sha256:${string}`;
  readonly expectedErrors: readonly Readonly<{
    caseId: AdminConformanceExpectedErrorCaseId;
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
  readonly callCounts: Readonly<{
    serviceCreate: number;
    serviceUpdate: number;
    serviceDelete: number;
    serviceGet: number;
    serviceList: number;
    serviceFreeze: number;
    frozenReadBundle: number;
    frozenResolveForUse: number;
    storeGet: number;
    storeList: number;
    storeCommit: number;
    clockNow: number;
    mutationPrepare: number;
    referenceInspect: number;
    referenceCommit: number;
    attachmentAttach: number;
    attachmentResolve: number;
    attachmentDetach: number;
    callbackExecute: number;
  }>;
}

/**
 * Domain-application recovery/use surface paired with `service.freeze`.
 * It exposes no Store, bundle-row codec, policy evaluator, callback executor,
 * dispatch fence, or repository handle.
 */
export interface AdminConformanceFrozenUseDriver<
  K extends string,
  Definition,
  Callback = never,
> {
  readBundle(input: ReadFrozenBundleInput): Promise<
    FrozenResourceReceipt<K, Definition>
  >;
  resolveForUse(input: Readonly<{
    bundleRef: ExactRef<"frozen-resource-bundle">;
    expectedReceiptDigest: AdminFreezeDigest;
    sessionRef: ExactRef<"session">;
    operationRef?: ExactRef<"operation">;
    resourceRef: ExactRef<K>;
    capabilityContextDigest: AdminFreezeDigest;
  }>): Promise<FrozenResourceUseLease<K, Definition, Callback>>;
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
  readonly frozenUse: AdminConformanceFrozenUseDriver<K, Definition, Callback>;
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

Shared mutation ledger 不以 `instanceof`、constructor、name/message duck typing或对象身份证明 error provenance：accepted `AdminError` / `RuntimeHostError` source都没有公开brand/type guard。callback返回的`error`必须作为unknown按own data descriptor读取closed safe projection，拒绝extra/symbol/accessor/inherited/class/Proxy trap、policy/context drift与非本command phase允许的business code；随后只把该projection交给唯一`createAdminError`重建，持久化/重放的是factory新产出的safe error，而不是caller object。create prepare只允许`RESOURCE_ALREADY_EXISTS|RESOURCE_TOMBSTONED`；update prepare允许`ADMIN_INPUT_INVALID|RESOURCE_NOT_FOUND|RESOURCE_TOMBSTONED|REVISION_CONFLICT`，其中`ADMIN_INPUT_INVALID`只表达registration reducer在exact current/revision fence后确定的invalid next definition，写prepare `rejected-r1`并由domain owner投影自己的issue/path；delete prepare/apply只允许`RESOURCE_NOT_FOUND|RESOURCE_TOMBSTONED|RESOURCE_IN_USE|DELETE_NOT_ALLOWED|REVISION_CONFLICT`。create/delete/apply尝试`ADMIN_INPUT_INVALID`、其他callback code、throw或malformed result仍是`CONTRACT_MISMATCH`且不terminalize。Delete读到exact live revision `2147483647`时也属于revision exhaustion Contract failure：prepare必须以nonterminal `CONTRACT_MISMATCH`退出，ledger保持absent、reference adapter调用0，不得伪装成callback business rejection或扩大delete allowlist。

Store/Clock throw先按closed descriptors投影，再只交给`packages/sdk/src/kernel/runtime-error.ts`唯一factory重建；之后必须按实际调用点的closed allowlist处理，不能写一个跨站点generic Runtime catch。只有包住“一次resource-row `store.commit`”且该commit由validated prepared intent逐项构造的catch，才可把结构有效、`currentRevision`为positive safe integer且严格大于prepared expected revision的`REVISION_CONFLICT`转成fresh Admin business error：create为`RESOURCE_ALREADY_EXISTS`（只带safe kind），update为`REVISION_CONFLICT`（带command-bound kind/ref与Runtime currentRevision），并把shared ledger CAS为`rejected-r2`。同码若来自ledger get/commit、resource get、Clock、codec/callback，或缺/错currentRevision，绝不作此映射；它按下文site matrix归一且ledger保持absent/prepared。`host/errors.ts`只兼容re-export，不是新Kernel consumer的import owner。

OwnerScope 由 Runtime 注入，不存在 public `owner/app/principal` 字段。每个 domain 必须实例化具体 Definition/Patch/Filter/Summary；禁止以 `unknown`/JSON bag 对 App 暴露。

## Conformance kit exact scope

CTR-ITEM-06-007 唯一拥有 conformance kit、exact seven-claim tuple 与 testing surface。为使 production registration 不加载 testing runtime，ITEM-06 把 tuple 与 data-only deep-freeze 的 runtime source 委托到中立 `packages/sdk/src/kernel/admin/conformance-data.ts`；这只是 source-location delegation，不把 owner 转给任何领域 Item。`packages/sdk/src/testing/admin-conformance.ts` 必须保留 `ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS` / `deepFreezeData` 原导出名、类型签名和行为，并只委托该 kernel seam；领域 production registration 可以直接消费 seam，并只以 TypeScript type-only edge 实现 testing 定义的 conformance interface。

委托 seam 的值语义冻结如下：excluded claims 仍是下文七个字符串、原顺序的 frozen readonly tuple；opaque bag 或 function 原样返回，`null`/原始值原样返回，已 frozen 值原样返回，`Uint8Array` 不声称 freeze，array 递归后 freeze，object 只递归 own data descriptor 的 value 后 freeze。不访问 getter、不 clone、不 I/O。此 owner correction 不改变 package export、API Report、schema、error、scenario、descriptor/evidence bytes/digest、runner result 或 testing surface；任一漂移需重开 CTR-ITEM-06-007 review。

`AdminConformanceDescriptor`是registration-owned closed descriptor。`capabilities`按`create,update,delete,get,list,freeze,attachment`的固定顺序出现、不得重复；`create/update/get/list/freeze`必须存在，`delete`只在`deleteCapability="enabled"`时存在，`attachment`只在factory实际返回唯一production registry时存在。schema token使用1～64-byte safe ASCII，`registrationVersion`为positive safe integer，sort tuple只能是`["id","revision"]`。descriptor、factory descriptor与每次adapter返回descriptor必须byte-equivalent；漂移在任何scenario service call前为`CONFORMANCE_SETUP_INVALID`。

Production factory只接收`scenarioId/scenarioSeed/ownerLane/lifecycle/faultPoint`这组test composition坐标。它不得接收raw `OwnerScope`、runtimeInstanceId、repository/Store handle、delete policy/capability override、Clock reading、cursor signer、attachment callback Map或Host claim override。`ownerLane`只要求factory通过真实Runtime composition产生两个隔离namespace；它不是public owner字段。`restart_same_namespace`只允许重开同seed/lane的durable namespace并取得新的Host runtime identity与empty process-local attachment registry，不能由kit mint identity或恢复callback。

Production factory必须返回领域现有typed application service、required `frozenUse` application driver和read-only digest projection；kit的所有mutation/query/freeze调用都经过`TypedAdminService`，bundle recovery/use只经过`frozenUse`，attachment lifecycle只经过该Runtime唯一`ExecutableAttachmentRegistry`。`frozenUse`必须与同一adapter的owner namespace、registration、Store/codec、delete policy和optional registry composition绑定；它不得是第二bundle service、scripted callback或直接Store seam。`inspectDurableState`只能读取现有owner的bounded digest/ref projection与closed nonnegative safe-integer call counters；counter只观察既有service/Port/registry boundary，不提供reset、fault、writer或handle。该方法不得写、修复、seed、purge或暴露definition/body/repository handle。fixture由domain factory按scenario seed构造typed Definition/Patch/Filter/Summary及exact frozen scope/context；它不是repository state。callback A/B只用于process-local identity测试，不进入fixture/evidence digest，也不被kit执行、复制或冻结。

Query conformance对Summary的唯一oracle是fixture-owned完整safe-data值，不是字段名。`list-all.items`必须与detached `[expectedSummaries.initial,expectedSummaries.secondary]`、`list-primary.items`与detached `[expectedSummaries.initial]`逐层exact：own-key及own enumerable data descriptor、array顺序、primitive `Object.is`、nested object与`Uint8Array` bytes全部一致，且不得与fixture共享data object。runner不得读取或宽松接受`summary.id`、`summary.ref.id`、两者union或domain callback；Summary可由每个domain定义任意closed typed shape。identity保持但其他projection字段、key/order/bytes漂移仍是`CONTRACT_MISMATCH`，所以这不是只比ref的弱oracle。该correction不改变fixture/type/seed/observation/outcome/evidence schema。

`AdminConformanceAdapter.frozenUse`是每个production/scripted adapter的required domain-application driver；完整调用链固定为`service.freeze → frozenUse.readBundle → frozenUse.resolveForUse`。driver逐字复用`CTR-ITEM-06-005`的exact input/output/error，不接受`unknown` callback、Store/bundle-row codec或repository handle，也不暴露Policy evaluator、approval、dispatch fence、callback invocation或Host capability。fixture的`frozenScope`只允许session或session+operation二选一，`alternateCapabilityContextDigest`必须与primary digest不同；两者都是typed test composition fact，不是public authority。WO-ITEM-06-005 source已`done/accepted`，WO-ITEM-06-007的原执行前置已经关闭。

`seed`为1～128 UTF-8 bytes safe ASCII，regex exact为`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$`。十个scenario按上方union固定顺序执行；每个scenario seed固定为：

```text
scenarioSeed = SHA256(
  UTF8("prologue-admin-conformance-scenario-v1\0")
  || FRAME(UTF8(rootSeed))
  || FRAME(UTF8(scenarioId))
)
```

同root seed/scenario/descriptor必须产生相同fixture digest和observable outcome digest；不同scenario ID或seed必须改变scenario seed。fixture/data只能是typed safe graph；`fixtureDigest`由domain既有canonical codecs与fixed fixture labels产生，不能hash callback/function identity、owner、Clock、cursor text、path或raw object enumeration。runner不得使用random/Date/environment补seed，也不得在失败时换seed重跑制造通过。

场景覆盖固定为：typed create/get/list/update/delete happy path；全部stable Admin error code/retry/recovery观察；输入输出detached/deep-freeze/no-alias；foreign lane同形not-found与零cross-owner写；shared-ledger replay/crash window与update concurrency；registration-fixed capability和单一delete policy/tombstone行为；one-raw-page sparse/empty query与cursor error mapping；exact freeze/replay/stale/disabled/三policy use；full descriptor attachment retry/duplicate/mismatch/lease/detach/restart。freeze还必须观察同一business command的two-caller candidate即使bundle value/Store fingerprint不同也都返回durable winner，以及after-commit response loss当次保持Runtime error、不automatic winner read/second commit，只有explicit same-input retry从bundle-first get恢复。runner以service/Store/Clock counter delta和durable bundle digest验证这些observable事实；candidate literal digest与accepted Store fingerprint helper tuple仍由WO-005 direct test拥有，kit不复制helper或声称内部实现证据。descriptor不具有某optional capability时只执行对应negative absence assertion，不伪造pass。

`admin-fixtures.ts`只可提供`implementationKind="scripted_test_double"`的ordered scripted call double，用于证明runner会接受正确trace并拒绝错误trace。它不得实现mutation reducer、stored-record repository、query window/cursor、reference transaction、bundle/frozen-use service、attachment slot state machine或durable restart；不得使用Map/Store/Clock/Host/file。scripted result固定`domainMatrixEligible=false`、只pass `CTR-ITEM-06-007`且不pass任何domain Behavior。`runAdminConformanceKit`只接受production factory；类型绕过、cast或descriptor伪装一律`SECURITY_CLAIM_INVALID`。

七个`excludedHostClaims`必须以type中exact顺序完整出现在descriptor和result，不能删除、重命名、标pass或用scripted/Memory result替代。即使production adapter observable scenario通过，kit本身也不证明Host-minted identity authenticity、跨进程durability、cursor密码学/single-use/restart、reference/tombstone transaction、multi-resource Host transaction、dispatch-fence guard或OS sandbox/secret enforcement。CTR-005以same-kind two-pass + one-row bundle完成自己的承诺，并不要求multi-resource Host transaction或dispatch-fence guard；只有其他consumer主动声明这些更强能力时，证据才由其source owner的真实Host/transaction tests提供。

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

`recordType` 只能是 `live|tombstone`。live nested bytes 由 domain snapshot codec产生；tombstone nested bytes由 ACT-ITEM-06-004 的唯一 tombstone codec产生。encode/decode 后必须复验 outer kind/revision 与 nested ref、owner、fingerprint和 codec identity；未知 tag、trailing bytes、non-canonical re-encode或 cross-link drift 是 ITEM-02 `STORAGE_CORRUPT`。record、snapshot与tombstone是detached/deep-frozen safe graph；非空`Uint8Array`不能作为JS frozen object，所有nested/outer bytes因此必须在每次callback ingress、state retention与return边界创建detached copy，永不保留或返回共享buffer，不对bytes声称`Object.isFrozen=true`。

### 统一 command 与 durable mutation ledger

`createAdminMutationService`可选接收factory-fixed `stateProjection: AdminMutationStateProjection<T>`。options上的optional field只认own property：own absent（包括仅原型链同名）表示兼容默认；present时必须是own enumerable data property且value为descriptor，own accessor/显式`undefined`均malformed。descriptor必须是plain closed object，own enumerable data key恰好`projectState`且value callable；无extra/symbol/inherited/accessor/显式`undefined`。factory只捕获该function一次，之后不重读descriptor属性或检查function metadata。descriptor malformed为`ADMIN_INPUT_INVALID`且I/O 0；callback必须同步返回primitive exact `active|disabled`，throw、Promise、`tombstoned`或其他值都是fresh nonterminal `CONTRACT_MISMATCH`。projection不进入public method/command，不能由App提交state、Store、owner或ledger override。

projection control order固定：create在ledger absent且resource已证明absent后，update在exact current live record与closed ready reducer result后，先分别通过accepted immutable definition/snapshot boundary验证并复制完整canonical next definition；malformed ready shape/definition brand/value graph/accessor/proxy在callback前nonterminal关闭且projection call 0。合法时才对detached/deep-frozen validated definition value调用一次projection。两者都在Clock之前验证结果，随后把projected state交给原`createImmutableAdminSnapshot`，所以state自然进入snapshot fingerprint、stored-record bytes、resource Store fingerprint、prepared intent与terminal receipt。resource business rejection、update rejected reducer、prepared recovery和terminal replay均projection call 0。projection failure时ledger保持absent，Clock/resource commit/ledger commit为0；resource get及update已需运行的reducer不回滚也不被terminalize。为保持两文件allowlist，implementation可在mutation service内复用原snapshot constructor形成不持久化validation copy；其临时fingerprint不是第二truth且不得进入durable bytes。

descriptor缺省只保留accepted兼容语义：create=`active`、update=保留current snapshot state。需要阶段化可用性的registration必须显式注入projection，不得依赖默认。generic mutation owner只验证闭集，domain reducer仍唯一决定`active↔disabled`是否由next definition允许。projection必须是registration-fixed、同步、无I/O且只依赖完整canonical definition；mapping或definition/state关系改变必须由domain owner修订Contract并递增`registrationVersion`。state不是独立command input，command/ledger preimage与schema不变；recovery永远使用prepared intent内的state，不重新求值projection，也不创建第二digest/cache。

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

shared ledger使用typed phase codec保存 exact intent bytes与terminal receipt bytes：create/update intent含完整 live stored record、首次 Clock reading和resource commit proof；delete intent含完整 tombstone stored record、reference guard snapshot和guarded commit proof。committed row保存原始 `AdminMutationReceipt` 或 `AdminDeleteReceipt` canonical bytes；rejected只保存上一节closed projection经唯一AdminError factory重建后、且属于current command/phase allowlist的deterministic business verdict。callback/codec contract failure、unknown system failure及除下文coherent resource-CAS mapping外的RuntimeHostError不写成terminal rejection：prepare前保持absent，prepare后保持prepared。ledger不保存patch/callback/raw cause/stack/replay flag；terminal row在owner namespace生命周期内不可静默淘汰、覆盖或被resource delete删除，并计入Host quota。

ACT-ITEM-06-002 的create/update phase codec固定为下表，不能由domain或caller改写；delete phase仍由ACT-ITEM-06-004在同一descriptor Contract下冻结自己的codec：

| command | codecId | codecVersion | maxIntentBytes | maxReceiptBytes |
|---|---|---:|---:|---:|
| create | `admin-mutation-create-phase` | 1 | 491520 | 491520 |
| update | `admin-mutation-update-phase` | 1 | 491520 | 491520 |

任一后续internal phase descriptor的两个max也都必须是integer `1..491520`且和不超过983040；具体codec ID/version与更小max由其owner Contract冻结。shared ledger仍对full row执行1048576-byte最终门，不能因descriptor声明更大值绕过Store上限。

`FRAME`统一为4-byte unsigned big-endian长度后接exact bytes。字符串统一UTF-8；JSON字符串值统一`JSON.stringify`，safe integer统一无`+`、无leading zero的base-10，object按下列键序、无空白、无omitted field；nullable slot必须写literal `null`。create/update durable prefixes exact为：

```text
intentPrefix(create) = UTF8("prologue-admin-create-intent-v1\0")
intentPrefix(update) = UTF8("prologue-admin-update-intent-v1\0")
receiptPrefix        = UTF8("prologue-admin-mutation-receipt-v1\0")
ledgerPrefix         = UTF8("prologue-admin-mutation-ledger-v1\0")
```

create/update intent bytes与receipt bytes exact为：

```text
intentBytes = intentPrefix(commandKind)
  || FRAME(UTF8(intentJson)) || FRAME(storedRecordBytes)

intentJson key order =
  schemaVersion,commandKind,resourceKind,resourceId,expectedRevision,
  targetRevision,clock,storedRecordCodecId,storedRecordCodecVersion,
  storedRecordDigest,resourcePhaseKey,resourceCommitInputFingerprint

clock key order = wallTimeMs,monotonicMs,clockFingerprint

receiptBytes = receiptPrefix
  || FRAME(UTF8(receiptJson)) || FRAME(storedRecordBytes)

receiptJson key order =
  schemaVersion,commandKind,receiptRef,ref,commandFingerprint,
  changedFieldsDigest,storedRecordCodecId,storedRecordCodecVersion,
  storedRecordDigest

receiptRef/ref key order = kind,id,revision
```

上述两个`schemaVersion`都exact为1；commandKind只为对应codec的`create|update`。`targetRevision=expectedRevision+1`。`storedRecordDigest=SHA256(storedRecordBytes)`，并exact等于resource Store success的non-null `valueDigest`；resource commit tuple只能由ledger header+intent重建为`owner,resourceKind,resourceId,expectedRevision,storedRecord value+codec,resourcePhaseKey,resourceCommitInputFingerprint,no lease`，且`resourceCommitInputFingerprint`必须由accepted `computeAtomicCommitFingerprint`对该exact tuple产生。receipt的stored-record frame必须与intent frame byte-identical；解码出的live snapshot必须与command kind/ref/revision/fingerprint/timestamps交叉一致，`receiptRef` exact为`{kind:"admin-mutation-receipt",id:ledgerId,revision:2}`。intent不嵌入intent/receipt digest、receipt ref、ledger envelope或replay flag；receipt不嵌入receipt digest、Clock、ledger/Store receipt、finalize fingerprint或replay flag。

ledger JSON/bytes exact为：

```text
headerJson key order =
  schemaVersion,state,ledgerRevision,appId,ownerSubjectId,ledgerId,
  commandKind,idempotencyKey,commandFingerprint,resourceKind,resourceId,
  expectedRevision,typedPayloadFingerprint,deletePolicy,capabilityToken,
  changedFieldsDigest,resourcePhaseKey

phaseJson key order =
  codecId,codecVersion,maxIntentBytes,maxReceiptBytes,intentDigest,receiptDigest

errorJson key order =
  schemaVersion,errorType,phase,code,message,retry,recovery,kind,ref,
  currentRevision,causeRef

preparedBytes = ledgerPrefix
  || FRAME(UTF8(headerJson)) || FRAME(UTF8(phaseJson)) || FRAME(intentBytes)
committedBytes = ledgerPrefix
  || FRAME(UTF8(headerJson)) || FRAME(UTF8(phaseJson))
  || FRAME(intentBytes) || FRAME(receiptBytes)
rejectedBytes = ledgerPrefix
  || FRAME(UTF8(headerJson)) || FRAME(UTF8(errorJson))
```

header全部字段present：`schemaVersion=1`，`state=prepared|committed|rejected`，`ledgerRevision`必须与该state及Store envelope exact一致，non-delete `capabilityToken="not-applicable"`，delete为registration-fixed capability。phase全部字段present；prepared的`receiptDigest=null`，committed为`SHA256(receiptBytes)`。error全部字段present：`schemaVersion=1`、`errorType="AdminError"`、`phase="prepare"|"apply"`，optional `kind/ref/currentRevision/causeRef`缺省都编码为`null`；非null ref仍按`kind,id,revision`键序。其余值必须与fresh `createAdminError` output exact，terminal business error的causeRef因此恒为null。header最多16384 bytes，phase/error JSON各最多4096 bytes，intent/receipt各为`1..491520` bytes且full ledger最多1048576 bytes；任一超限在相应Store commit前为`CONTRACT_MISMATCH`，不得截断或写partial row。

每个持久层级禁止自指：header不含ledger valueDigest/Store commit fingerprint/Store receipt；phase不含自身digest或ledger valueDigest；intent/receipt exclusions如上；error不含自身digest、raw cause/stack或ledger envelope。完成full ledger value后才构造ledger StoreCommit full tuple：`owner={appId,ownerSubjectId}`、`kind="admin-mutation-receipt"`、`id=ledgerId`、expected revision为0（prepare/direct reject）或1（finalize/apply reject）、value为相应ledger object、codec=`admin-mutation-ledger@1`、idempotency key为对应`prepare|reject|finalize` phase digest、无lease；`computeAtomicCommitFingerprint`只对该exact tuple计算，所得fingerprint永不回填value。decoder还必须复验frame count、canonical re-encode、全部cross-link与self-exclusion；prepared exact三frame、committed四frame、rejected两frame，任何trailing/alternate encoding都是`STORAGE_CORRUPT`。

每次 mutation严格执行：

1. closed-validate并canonicalize command；失败时ledger/resource/reference/Clock均为0。
2. 先读deterministic ledger。terminal same fingerprint返回原byte-equivalent receipt/error；任一state different fingerprint为`IDEMPOTENCY_CONFLICT`；prepared same fingerprint跳过业务prepare，直接从durable intent恢复exact phase。
3. ledger absent时才读取current `AdminStoredRecord`并执行typed preparation。确定existing/absent/tombstone/stale/capability/reference的phase-allowlisted business拒绝时写rejected r1；create/update只有在resource/reducer已产生完整canonical next definition后才调用registration state projection，并在Clock前验证`active|disabled`。delete revision exhaustion、state projection/callback/codec/adapter Contract failure都以`CONTRACT_MISMATCH`退出且ledger保持absent。只有完整合法intent才能CAS prepared r1。CAS loser重读winner，不覆盖。
4. 只从prepared bytes重建exact phase。create/update重放相同StoreCommit；delete重放相同reference-guarded StoreCommit。不得重新采Clock、运行patch、选择policy、读取另一guard或创建新receipt。
5. exact phase receipt与prepared ref/revision/valueDigest/inputFingerprint以及delete guard proof逐项一致后，ledger才CAS committed r2。确定性race写rejected r2；unknown/corrupt/unavailable不猜成功。
6. terminal返回frozen copy。command A、command B完成后replay A仍读取A自己的terminal row；资源最新revision不参与重建旧结果。

Store/Clock错误按调用点固定处理；每个catch只包一次外部调用，codec、callback、cross-link检查和另一Port调用不得共用catch：

| 调用点 | accepted Runtime projection | 固定结果 |
|---|---|---|
| ledger/resource `store.get` | `STORAGE_CORRUPT|STORAGE_UNAVAILABLE` | fresh factory重建后保持同code；ledger state不变 |
| ledger/resource `store.get` | `HOST_TRANSPORT_UNAVAILABLE` | fresh `STORAGE_UNAVAILABLE`；ledger state不变 |
| ledger/resource `store.get` | 其他结构有效Runtime code（含`REVISION_CONFLICT`） | fresh `STORAGE_CORRUPT`；绝不映射Admin |
| ledger `store.commit` | `REVISION_CONFLICT` | 仅作为ledger CAS loser：重读winner并closed validate；自身不terminalize、不映射Admin |
| ledger `store.commit` | `STORAGE_CORRUPT|STORAGE_UNAVAILABLE` / `HOST_TRANSPORT_UNAVAILABLE` | 前两者保持；transport归一`STORAGE_UNAVAILABLE`；state按已证明current row保持 |
| ledger `store.commit` | 其他结构有效Runtime code（含`IDEMPOTENCY_CONFLICT`） | fresh `STORAGE_CORRUPT`；不猜winner |
| resource `store.commit` | coherent `REVISION_CONFLICT` | 只在本site按command映射fresh Admin error并CAS `rejected-r2` |
| resource `store.commit` | `STORAGE_CORRUPT|STORAGE_UNAVAILABLE` / `HOST_TRANSPORT_UNAVAILABLE` | 前两者保持；transport归一`STORAGE_UNAVAILABLE`；prepared保持 |
| resource `store.commit` | 其他结构有效Runtime code（含`IDEMPOTENCY_CONFLICT`） | fresh `STORAGE_CORRUPT`；prepared保持 |
| `clock.now` / accepted reading validator | `CLOCK_UNSAFE|HOST_RESPONSE_INVALID` | fresh factory重建后保持；prepare前absent |
| `clock.now` / accepted reading validator | 其他结构有效Runtime code | fresh `CLOCK_UNSAFE`；prepare前absent |

任一Store站点的unknown/unsafe thrown value归一fresh `STORAGE_UNAVAILABLE`；Clock站点归一fresh `CLOCK_UNSAFE`。resource commit 的 coherent conflict必须来自那一次exact resource commit，且`currentRevision`为positive safe integer并严格大于prepared expected revision；0、相等或更小都与prepare后AtomicStore单调revision矛盾，按unknown Store failure处理并保持prepared。resource commit的`IDEMPOTENCY_CONFLICT`表示冻结的phase key/fingerprint自相矛盾，只能是`STORAGE_CORRUPT`，不能变成Admin同名错误。callback/phase codec/receipt validator的错误仍按自己的Contract处理，不能进入此Runtime matrix。

create/update必须注入CTR-ITEM-02-009 `ClockPort`，不得读取`Date`、timer、environment或调用方时间。`ClockPort/ClockReading` public type仍由Host contract拥有；closed reading validation/continuity source已由ACT-ITEM-02-002-C在`kernel/clock.ts`交付，ACT-ITEM-02-012的projection/VirtualClock/parity不是本Action前置。mutation service对`clock.now()`恰好调用一次并把返回值交给accepted `validateClockReading`，不直接求值未知getter；合法create intent只采样一次，`createdAtMs=updatedAtMs`，合法update保留createdAt并只用该reading的wall time更新updatedAt。delete不采Clock。并发caller可能构造loser本地intent，但只有ledger CAS winner的Clock/intent成为durable truth；恢复不再次采样。

create/update的resource codec固定为`CanonicalStoreCodec<AdminStoredRecord<K,T>>`。create只接受absent，生成live revision1；current live为`RESOURCE_ALREADY_EXISTS`，current tombstone为`RESOURCE_TOMBSTONED`，不得用create复活。update只接受same-owner exact live record，生成live revision+1；absent/cross-owner-shaped absent为`RESOURCE_NOT_FOUND`，tombstone为`RESOURCE_TOMBSTONED`，stale revision为`REVISION_CONFLICT`。显式state projection存在时，create与update都从各自完整next definition派生state，允许domain reducer驱动`active↔disabled`；缺省才分别采用active/保留current的兼容行为。补偿或recreate若未来允许，必须是新的显式Contract，不由当前create/update猜测。

service-owned terminal context也固定：create existing/tombstoned只带safe kind；update not-found/tombstoned带safe kind与caller exact ref；update stale或coherent resource-CAS conflict带safe kind、caller ref与same-owner proven currentRevision。resource pre-read verdict写prepare/rejected-r1，resource-CAS verdict写apply/rejected-r2；缺省errorJson slots为literal null，terminal business error不带causeRef。

### Get/list/query exact semantics

`CTR-ITEM-06-004`只在concrete domain repository adapter内消费`AtomicStorePort`；public facade不暴露owner、kind、codec、sort或Store handle。`get(ref)`用Runtime-derived owner和registration-fixed `CanonicalStoreCodec<AdminStoredRecord<K,T>>`恰好读取一次：

- Store `null`或cross-owner-shaped absent：`RESOURCE_NOT_FOUND`，无current revision/owner。
- live record且nested snapshot ref exact等于caller ref：返回deep-frozen snapshot；live current ref不同：同形`RESOURCE_NOT_FOUND`。
- tombstone record且caller ref exact等于`tombstone.previousRef`或`tombstone.ref`：`RESOURCE_TOMBSTONED`；其他revision同形`RESOURCE_NOT_FOUND`。
- envelope、stored-record、nested snapshot/tombstone的owner/kind/id/revision/fingerprint不自洽：ITEM-02 `STORAGE_CORRUPT`。

domain query codec是plain closed exact descriptor，字段恰好`kind,filterSchemaVersion,summarySchemaVersion,maxCanonicalFilterBytes,maxCanonicalSummaryBytes,stableSortFields,parseFilter,canonicalFilterBytes,matches,projectSummary,canonicalSummaryBytes`。`maxCanonicalFilterBytes`是integer `1..65536`，`maxCanonicalSummaryBytes`是integer `1..524288`；两者必须分别校验，不能因summary放宽而接受更大的filter。sort exact为`readonly ["id","revision"]`；五个executable member必须callable。cursor如存在必须是1～4096 UTF-8 bytes、无C0/DEL control的exact opaque string；不trim/normalize/decode，缺省与`cursor:undefined`不等价。summary ceiling不豁免既有safe-value graph/depth/node/prototype/cycle检查，也不改变query fingerprint、raw-page或cursor schema。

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

Current accepted topology中，ITEM-12注册的durable kind是single-row aggregate `permission-rule-set`，不是逐rule `permission-rule`。它固定`registrationVersion=1`、`contractId="CTR-ITEM-12-006"`、`activeReferenceCreatePaths="none"`，因此当前可消费上述factory；pure/ephemeral profile与evaluator输入不产生durable active relation。该资格只对current source成立：ITEM-12未来增加任何durable profile/Character/Runtime reference create path前，必须先替换为同一relation transaction adapter。ITEM-06不拥有其definition、row、registration source或第二Store。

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
- descriptor、ref、receipt、lease metadata必须detached/deep-frozen。callback runtime allowlist精确为function或non-null object：只允许`typeof callback === "function" || (typeof callback === "object" && callback !== null)`，`undefined/null/string/number/boolean/bigint/symbol`全部拒绝。随后原reference作为opaque identity保存在唯一slot；registry只可用`Object.is`比较identity，不得读取其name/prototype/property/ownKeys、调用、clone、bind、freeze、serialize、hash或写入error/log。object与function走同一slot/generation/receipt/lease/detach/restart状态机；`AttachmentUseLease` outer object与metadata冻结，但callback本身不被registry改写。该runtime widening不新增type/export，也不改变现有function callback行为。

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

malformed factory/options/method input、null或primitive callback identity、unsafe descriptor或extra/accessor/inherited/proxy shape为`ADMIN_INPUT_INVALID`；合法opaque object/function本体不做shape/proxy/property检查。accepted primitive出现不可能的internal违约为`CONTRACT_MISMATCH`。`ATTACHMENT_MISSING`只说明caller提供的exact ref+key在当前registry无active slot；`ATTACHMENT_MISMATCH`只说明同slot的version/fingerprint/current receipt不等；`ATTACHMENT_DUPLICATE`只说明exact descriptor已有不同callback identity。error只能由ITEM-06唯一factory构造，message exact等于code，可带caller已验证safe ref；不得回显key/version/fingerprint/callback/raw cause/stack/runtimeInstanceId或其他slot。

## Contract 表

| Contract ID | Surface | Exact input/output | Error codes | Mock / consumers | Version |
|---|---|---|---|---|---|
| CTR-ITEM-06-001 | typed create/register | Runtime owner + typed definition + key；optional registration-fixed next-definition state projection；shared ledger prepared→`AdminStoredRecord.live` CAS→committed；revision-1 snapshot + exact receipt | `ADMIN_INPUT_INVALID`、`CONTRACT_MISMATCH`、`RESOURCE_ALREADY_EXISTS`、`RESOURCE_TOMBSTONED`、`IDEMPOTENCY_CONFLICT`；ITEM-02 `HOST_RESPONSE_INVALID/STORAGE_CORRUPT/STORAGE_UNAVAILABLE/CLOCK_UNSAFE`保持Runtime owner | memory repo + injected Clock；domain Admin/ITEM-27 | command/ledger/stored-record schema 1；state mapping由registrationVersion owns codec evolution |
| CTR-ITEM-06-002 | typed update/replace | exact live ref + typed patch/replacement + expectedRevision + key；optional registration-fixed完整next-definition state projection；shared ledger prepared→next live union CAS→committed；next snapshot + changed digest + exact receipt | `ADMIN_INPUT_INVALID`、`CONTRACT_MISMATCH`、`RESOURCE_NOT_FOUND`、`REVISION_CONFLICT`、`RESOURCE_TOMBSTONED`、`IDEMPOTENCY_CONFLICT`；ITEM-02 `HOST_RESPONSE_INVALID/STORAGE_CORRUPT/STORAGE_UNAVAILABLE/CLOCK_UNSAFE`保持Runtime owner | conflict repo + injected Clock；domain Admin/binding | update/ledger/stored-record schema1；state/safe-error projection变化需Contract review |
| CTR-ITEM-06-003 | delete/unregister | exact live ref/revision/key + registration-fixed capability/policy +（有active path时）domain transaction truth adapter，或（domain Contract声明无active path时）ITEM-06 no-active factory；shared ledger + guarded revision+1 typed tombstone + exact receipt | `ADMIN_INPUT_INVALID`、`RESOURCE_NOT_FOUND`、`REVISION_CONFLICT`、`RESOURCE_TOMBSTONED`、`RESOURCE_IN_USE`、`DELETE_NOT_ALLOWED`、`IDEMPOTENCY_CONFLICT`、`CONTRACT_MISMATCH`；ITEM-02/transaction Host errors原样保持；不返回`RESOURCE_REVOKED` | production no-active target-row adapter + scripted atomic guard；active relation的real conformance仍由domain owner提供 | delete command/tombstone/receipt/no-active declaration schema 1；guard/declaration/linearization/capability/policy变化breaking/security review |
| CTR-ITEM-06-004 | get/list/query | exact ref 或 Runtime owner + registration-fixed kind/stored-record codec + typed filter + limit/opaque Host cursor；get区分same-owner tombstone；list恰好读取一个fixed `(id,revision)` raw page并跳过tombstone、原序filter/project live records，允许sparse/empty并保留Host digest/cursor | `ADMIN_INPUT_INVALID`、`RESOURCE_NOT_FOUND`、`RESOURCE_TOMBSTONED`、`QUERY_INVALID`、`CURSOR_INVALID`、`CONTRACT_MISMATCH`；ITEM-02 `STORAGE_CORRUPT/STORAGE_UNAVAILABLE` 原样保持 | deterministic AtomicStore + typed stored-record/domain query codec；14 domain Admin services/App/catalog/Agent | query envelope 1；stored-record registrationVersion/filter additive/fixed raw-order/cursor ownership改变breaking |
| CTR-ITEM-06-005 | freeze/read/resolve exact | required session + optional operation exact scope、同kind `1..64` exact refs/fingerprints、trusted capability digest/key；bundle-first业务idempotency + same-order two-pass后形成complete bundle，accepted helper再产生不回填value的Store commit fingerprint并只提交一个immutable AtomicStore bundle row；`readBundle`只恢复原receipt，pre-dispatch `resolveForUse`读取一次current record并按fixed policy签process-local lease；entry只持久化optional full descriptor、不持久callback；ACT-007 required `frozenUse` driver逐字复用read/resolve surface | `ADMIN_INPUT_INVALID`、`IDEMPOTENCY_CONFLICT`、`REF_STALE`、`RESOURCE_TOMBSTONED`、`FINGERPRINT_MISMATCH`、`RESOURCE_DISABLED`、`RESOURCE_REVOKED`、`RESOLUTION_DENIED`、`ATTACHMENT_MISSING`、`ATTACHMENT_MISMATCH`、`CONTRACT_MISMATCH`；ITEM-02 Store/Clock errors保持Runtime owner | deterministic AtomicStore/Clock/codec/binding + CTR-006 registry跑同一算法；concrete domain recovery/resolver及Agent/Function/Character/Model/Tool/Skill pre-dispatch consumer；ACT-007只经typed driver观察，不声明Policy/dispatch/Host能力 | bundle/receipt/use schema 1；scope/preimage/two-pass/read/use-linearization/delete-policy/attachment-binding变化breaking；WO-005 source accepted只作为WO-007 execution prerequisite |
| CTR-ITEM-06-006 | executable attachment | Runtime instance ID + full descriptor（exact ref/key/version/fingerprint）+ opaque non-null object-or-function identity；single process-local registry `attach → resolveUseLease → detach`，identity只用`Object.is`，receipt guard防ABA，restart为空 | `ADMIN_INPUT_INVALID`、`ATTACHMENT_MISSING`、`ATTACHMENT_MISMATCH`、`ATTACHMENT_DUPLICATE`、`CONTRACT_MISMATCH` | production factory + hand-authored restart/race fixture；Contract/Tool/Skill/Hook/Provider及WO-005 pre-dispatch use | protocol 1；descriptor/preimage/error trigger/linearization/lease或detach guard变化breaking；object/function widening兼容existing function consumer；callback/lease never persisted |
| CTR-ITEM-06-007 | Admin conformance kit | production typed adapter factory + exact registration descriptor + deterministic root/scenario seed + typed fixture；十类scenario经existing service/registry产生machine result；scripted ordered-call self-test固定不可用于domain matrix | `CONFORMANCE_SETUP_INVALID`、`CONTRACT_MISMATCH`、`SECURITY_CLAIM_INVALID`；被测Admin/RuntimeHost errors只作expected oracle且保持原owner | shared harness；14 production registrations + ACT-008 delivery/UI-control N/A assertions/CI；scripted double只自测runner | suite major 1；scenario additions minor；factory input/descriptor/evidence scope/exclusion集合变化breaking/security review |
| CTR-ITEM-06-009 | current-tree write-owner graph | declared kind→application `writeOwner` + optional `delegates`；value-import `createAdminMutationService` / `createAdminMutationLedger` / `createAdminDeleteService` 只允许 owner/delegate/generic/kit；`import type` 一律允许；不改写源文件；不消费 008 matrix | `WRITE_OWNER_BYPASS`、`WRITE_OWNER_GRAPH_INVALID` | `scripts/check-write-owners.mjs` + `FX-ITEM-06-006`；CI / ITEM-30 只读 | graph schema 1；新增 kind 另开 correction |
| CTR-ITEM-06-010 | delete-policy domain（004-A） | closed `{ policy }` → frozen `{ policy }`；`preserve_frozen_snapshot\|revoke_on_next_use\|deny_while_referenced` | `ADMIN_INPUT_INVALID` | focused `FX-ITEM-06-008`；后继 004 evaluator | `1`；reference count / 008 整页进入本切片为 breaking |
| CTR-ITEM-06-011 | delete-capability domain（004-B） | closed `{ capability }` → frozen `{ capability }`；`enabled\|disabled` | `ADMIN_INPUT_INVALID` | focused `FX-ITEM-06-009`；后继 004 delete service | `1`；DELETE_NOT_ALLOWED 应用语义 / 008 整页进入本切片为 breaking |
| CTR-ITEM-06-012 | prepare-freeze-plan domain（005-A） | closed 六键 → Function 1 + Contract 2 distinct sorted entries | `ADMIN_INPUT_INVALID` | focused `FX-ITEM-06-010`；后继 freeze Port | `1`；persist / capability digest / 007 整页进入本切片为 breaking |
| CTR-ITEM-06-013 | prepare-freeze persist application（005-B） | closed 十键 → 两次已有 `freeze()`；Function 1 + Contract 2 | `ADMIN_INPUT_INVALID`；其余转发 `freeze()` | focused `FX-ITEM-06-011`；后继 05-007 freeze Port | `1`；改 freeze-service / callContext / 007 整页进入本切片为 breaking |
| CTR-ITEM-06-014 | prepare-freeze entry reconcile（005-C） | 005-A 六键 + 1+2 claimed entries → exact 对账 | `ADMIN_INPUT_INVALID` | focused `FX-ITEM-06-012`；后继 BindingV1 消费 | `1`；改 005-A / freeze-service / 007 整页进入本切片为 breaking |
| CTR-ITEM-06-015 | Admin module-core dependency inversion | foreign core/domain只持有same-module domain DTO或Kernel ref；foreign core/application消费same-module Port；local adapter映射Admin internal use-case，composition只负责注入；Admin core只依赖本域core+Kernel，Host/Storage/Clock/registry只在adapter/extension | 设计期不新增error；迁移后保持既有Admin/Runtime/Host error mapping | current import graph + architecture scanner；M2/M3 module consumers、Admin adapters与testing | topology `1`；scanner exemption、compat shim、cross-domain core import、第二physical owner或public/API变化均breaking |
| CTR-ITEM-06-020 | 外国 production 经 Admin core index 消费 Application（016） | 外国 production 只从 `admin/core/index.ts` 取 mutation/query/delete/freeze/attachment/no-active；零 `admin/core/application/` specifier | 不新增产品错误码 | 外国 Admin adapters；ITEM-06 owner tests 仍可深路径 | topology `1`；恢复外国 Application deep import 为 breaking |
| CTR-ITEM-06-021 | 外国 production 经 Admin core index 消费 Domain（017） | 外国 production 只从 `admin/core/index.ts` 取 Domain error/ref/snapshot/command/stored-record/tombstone/delete-policy；零 `admin/core/domain/` specifier | 不新增产品错误码 | 外国 Admin adapters；ITEM-06 owner tests 仍可深路径 | topology `1`；恢复外国 Domain deep import 为 breaking |
| CTR-ITEM-06-022 | frozen bundle command-key read | closed exact `sessionRef,operationId,idempotencyKey`；captured owner/kind+key定位revision-1 bundle，one get后用stored historical exact scope/resources/capability digest与factory facts做row command self-proof；frozen `absent|present{receipt}` | invalid=`ADMIN_INPUT_INVALID`；same-key session/operation-ID drift=`IDEMPOTENCY_CONFLICT`；consumer payload/capability drift不由Admin裁决；corrupt/unavailable/unknown保持ITEM-02 Runtime owner | deterministic AtomicStore + `FX-ITEM-06-013`；direct foreign recovery adapter拿receipt后验证selection/requirements/payload，不把receipt当resolve proof/use authority | internal correction `2`；重新加入capability input、operation ID替换为current exact ref、增加row/schema/ledger/current read或改变existing three methods均breaking |

### CTR-ITEM-06-022 Frozen bundle command-key read（018）

`WO-ITEM-06-018` revision 2只给accepted `AdminFreezeService`增加internal `readBundleByCommandKey`与core index named declarations；fresh joint scoped A级Contract review=`ACCEPT 0/0/0`，fresh scoped A级implementation review=`ACCEPT 0/0/2`，执行状态为`done`。`freeze/readBundle/resolveForUse`的DTO、fingerprint、错误、调用顺序和observable behavior逐字不变。它解决foreign recovery只保存stable operation ID与original freeze key、无法构造historical exact operation revision的问题；新method从stored bundle读取原revision与stored capability digest，不访问current operation owner。actual consumer capability digest包含exact operation revision，因此它不得进入本method DTO，否则合法same-operation retry会被current digest错误拒绝。

- **Surface：** `packages/sdk/src/admin/core/application/freeze-service.ts`与`packages/sdk/src/admin/core/index.ts` named internal export；不进入package/public/API Report或conformance driver。
- **输入 / 输出：** closed三键 → frozen`absent|present{receipt}`。different key只定位自己的derived row，row absent即`absent`；same key的session/operation ID drift为conflict；stored command drift为corrupt。capability、selection、requirements与payload drift由consumer验证。
- **控制与依赖：** factory捕获`get`与receiver；validate → derive key/ref → one get → existing envelope/header decode → stored binding → historical command fingerprint → fresh receipt copy。任何分支write/current resource/Clock/binding/attachment/commit/list/latest均0。
- **稳定错误：** `ADMIN_INPUT_INVALID`、`IDEMPOTENCY_CONFLICT`；ITEM-02 `STORAGE_CORRUPT/STORAGE_UNAVAILABLE`及existing safe normalization保持owner。absent不是error。
- **Mock / 消费方：** deterministic AtomicStore与hand-authored `FX-ITEM-06-013`；foreign consumer必须自己先证明historical owner terminal、验证receipt对应的selection/requirements/payload并把absent/Runtime failure映射reconciliation，不能直接`prepareUse`或dispatch。
- **版本：** internal correction `2`；revision 2删除错误的incoming capability equality，bundle/schema/preimage仍不变。回滚只移除未公开method/types/test fixture，existing durable row不迁移。

### CTR-ITEM-06-021 外国 production 经 Admin core index 消费 Domain（017）

`WO-ITEM-06-017` 把外国 production adapter 的 Admin Domain specifier 从 `admin/core/domain/*` 改到 `admin/core/index.ts`，并补齐 index 已消费的 named projector。Admin core 内部路径与 ITEM-06 owner tests 深路径保持。不改变 snapshot/command/error 行为与错误码；无 public export、无旧路径 shim。

- **Surface：** `packages/sdk/src/admin/core/index.ts`。不是 package public。
- **输入 / 输出：** 既有 Domain factory/type 保持；只改外国 specifier 与 index projector。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** 外国 Admin adapters；ITEM-06 owner tests 仍可深路径。
- **版本：** topology revision `1`。外国 production 恢复 `admin/core/domain/` 为 breaking。

### CTR-ITEM-06-020 外国 production 经 Admin core index 消费 Application（016）

`WO-ITEM-06-016` 把外国 production adapter 的 Admin Application specifier 从 `admin/core/application/*` 改到 `admin/core/index.ts`。Admin core 内部路径与 ITEM-06 owner tests 深路径保持。不改变 mutation/query/delete/freeze/attachment 行为与错误码；无 public export、无旧路径 shim。

- **Surface：** `packages/sdk/src/admin/core/index.ts`。不是 package public。
- **输入 / 输出：** 既有 factory/type 保持；只改外国 specifier。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** 外国 Admin adapters；ITEM-06 owner tests 仍可深路径。
- **版本：** topology revision `1`。外国 production 恢复 `admin/core/application/` 为 breaking。

### CTR-ITEM-06-015 Admin module-core dependency inversion（011）

Admin是shared internal management capability，不是Kernel或RuntimeModuleId。foreign core/domain不得依赖Port或直接import `admin/core/**`，只消费本域domain DTO或Kernel；foreign core/ports只使用这些本域DTO/Kernel stable type声明窄边界；foreign core/application消费该Port，由本模块registration/adapter映射到Admin internal use-case，唯一composition root只负责构造和注入。generic ExactRef一律消费Kernel core result seam并在本领域映射错误。

Admin core application只能依赖Admin domain/ports与Kernel。AtomicStore、Clock、Store codec/receipt/fingerprint、reference truth和executable attachment都必须先收窄为Admin-owned Port；Host/Storage/registry implementation只在Admin adapter/extension出现，不能type re-export foreign Contract进入core。`admin/core/index.ts`只做精选Admin内部named export，不是foreign Domain工具箱或package public surface。

迁移按consumer detachment→Admin owner relocation→platform closure执行。Phase A consumer gate要求foreign core/domain/application/ports与module-owned testing旧Admin import为0，只保留各实现WO冻结的adapter/registration/composition importer，以及Admin-owned `packages/sdk/src/testing/admin-conformance.ts`、`admin-fixtures.ts`连接唯一旧owner；Phase B原子改写这些边并以AST/import-resolution focused gate证明旧路径和双owner为0。未达到consumer gate前，物理迁移保持blocked；不允许`kernel/admin` re-export壳、scanner exemption或旧新双owner。最终必须删除`packages/sdk/src/kernel/admin`与旧testing路径，production/test current import为0；历史accepted WO文字可保留旧路径。

### CTR-ITEM-06-010 Delete-policy domain（004-A）

`WO-ITEM-06-004-A` 已验收 `classifyDeletePolicyV1` 的三字面。不实现 `evaluateDeletePolicy`、reference count 或 Host。

- **Surface：** `packages/sdk/src/kernel/admin/delete-policy-kind.ts#classifyDeletePolicyV1`。无 public export。
- **输入 / 输出：** closed `{ policy }` → frozen `{ policy }`。
- **稳定错误：** `ADMIN_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-06-008`。后继 004 evaluator。
- **版本：** `1`。evaluateDeletePolicy / 008 整页进入本切片为 breaking。

### CTR-ITEM-06-011 Delete-capability domain（004-B）

`WO-ITEM-06-004-B` 已验收 `classifyAdminDeleteCapabilityV1` 的二字面。不实现 `DELETE_NOT_ALLOWED` 应用语义或 Host。

- **Surface：** `packages/sdk/src/kernel/admin/delete-capability.ts#classifyAdminDeleteCapabilityV1`。无 public export。
- **输入 / 输出：** closed `{ capability }` → frozen `{ capability }`。
- **稳定错误：** `ADMIN_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-06-009`。后继 004 delete service。
- **版本：** `1`。DELETE_NOT_ALLOWED 应用语义 / 008 整页进入本切片为 breaking。

### CTR-ITEM-06-012 Prepare-freeze-plan domain（005-A）

`WO-ITEM-06-005-A` 已验收 `compileProductFunctionPrepareFreezePlanV1` 的 05-007 §3.5 1+2 组合。不实现 persist、capability digest 或 007 整页。当前架构owner由ITEM-05 `WO-ITEM-05-017`纠正为Function core Domain；历史accepted WO保留旧路径。

- **Surface：** current owner为`packages/sdk/src/function/core/domain/prepare-freeze-plan.ts#compileProductFunctionPrepareFreezePlanV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen `{ functionResources, contractResources }`。
- **稳定错误：** `ADMIN_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-06-010`。后继 freeze Port。
- **版本：** `1`。persist / capability digest / 007 整页进入本切片为 breaking。

### CTR-ITEM-06-013 Prepare-freeze persist application（005-B）

`WO-ITEM-06-005-B` 已验收 `createProductFunctionPrepareFreezePersist`：005-A 计划经已有 `freeze()` persist Function 1 + Contract 2。capability digest 只由 factory 注入。不改 `freeze-service.ts`。当前架构owner由ITEM-05 `WO-ITEM-05-017`纠正为Function core Application并经Function-owned freeze-only Port结构化消费Admin service；当前无production composition，不创建unused adapter，历史accepted WO保留旧路径。

- **Surface：** current owner为`packages/sdk/src/function/core/application/prepare-freeze-persist.ts#createProductFunctionPrepareFreezePersist`；Admin service结构化实现`function/core/ports/prepare-freeze.ts`的freeze-only Port。无 public export。
- **输入 / 输出：** closed 十键 → frozen `{ functionReceipt, contractReceipt }`。
- **稳定错误：** `ADMIN_INPUT_INVALID`；其余转发 `freeze()`。
- **Mock / 消费方：** focused `FX-ITEM-06-011`。后继 05-007 freeze Port。
- **版本：** `1`。改 freeze-service / callContext / 007 整页进入本切片为 breaking。

### CTR-ITEM-06-014 Prepare-freeze entry reconcile（005-C）

`WO-ITEM-06-005-C` 已验收 `verifyProductFunctionPrepareFreezeEntriesV1`。不打开 FrozenResourceReceipt。当前架构owner由ITEM-05 `WO-ITEM-05-017`纠正为Function core Domain；历史accepted WO保留旧路径。

- **Surface：** current owner为`packages/sdk/src/function/core/domain/prepare-freeze-entries.ts#verifyProductFunctionPrepareFreezeEntriesV1`。无 public export。
- **输入 / 输出：** 005-A 六键 + `functionEntries` + `contractEntries` → `{ status:"ok", value:{ functionResources, contractResources } }` 或 `{ status:"error", code:"ADMIN_INPUT_INVALID" }`。
- **稳定错误：** `ADMIN_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-06-012`。后继 BindingV1 消费。
- **版本：** `1`。改 005-A / freeze-service / 007 整页进入本切片为 breaking。

### CTR-ITEM-06-009 ACT-ITEM-06-009 write-owner gate

本小节冻结 **当前树** write-owner 图。不实现 008 十四 factory。不自动 rewrite import。

##### 选定

| 选择 | 裁决 |
|---|---|
| 008 manifest | **N/A** |
| 未落地 kind | **out of scope** |
| type-only import | **允许** |
| 自动改 import | **禁止** |

##### 当前图

`model` / `credential` → `packages/sdk/src/model/admin-registration.ts`  
`permission-rule-set` → `packages/sdk/src/policy/admin-registration.ts`  
`tool` → `packages/sdk/src/tool/admin-registration.ts`  
`app-data-collection` → `packages/sdk/src/app-data/admin-registration.ts`（delegate：`memory-collection-reference-truth.ts`）  
`contract` → `packages/sdk/src/function/adapters/contract-admin-repository.ts`  
generic：`kernel/admin/mutation-service.ts`、`kernel/admin/delete-service.ts`  
kit：`testing/admin-conformance.ts`、`testing/admin-fixtures.ts`

##### `FX-ITEM-06-006`

路径：`packages/sdk/test/fixtures/item-06/write-owner-violations-v1.json`。`fixtureId==="FX-ITEM-06-006"`。root 恰好 `schemaVersion,fixtureId,graph,cases`。

| id | from | form | expected |
|---|---|---|---|
| `CAS-01-owner-ok` | app-data `admin-registration.ts` | value `createAdminMutationService` | allow |
| `CAS-02-type-only` | model `domain/model.ts` | `import type` receipt | allow |
| `CAS-03-delegate-ok` | app-data `memory-collection-reference-truth.ts` | value `createAdminDeleteService` | allow |
| `NEG-01-compat-bypass` | `packages/sdk/src/compat/adeptify-registry.ts` | value factory | `WRITE_OWNER_BYPASS` |
| `NEG-02-tool-execute-bypass` | `packages/sdk/src/tool/application/tool-execute.ts` | value factory | `WRITE_OWNER_BYPASS` |
| `NEG-03-migration-bypass` | `packages/sdk/src/migration/adeptify-admin.ts` | value factory | `WRITE_OWNER_BYPASS` |

## Error、安全与 version invariants

`AdminError` 固定含 code、kind、safe exact ref（若 caller 已知）、currentRevision（仅同 owner）、retry/recovery、causeRef；跨 owner get 与不存在均为相同 `RESOURCE_NOT_FOUND` 且无 current revision。

Tombstone、list、error、audit 不含 secret、prompt/body、auth metadata、callback stack、产品 entity 或裸路径。list 只返回 domain allowlist summary；filter/cursor 原文、未命中 definition 和 owner 不进入 page/error/log。Attachment callback与use lease只在唯一registry/process memory；descriptor/receipt/lease metadata copied/frozen但callback保持opaque，restart 后必需full-descriptor exact reattach。Mock 与 production 共用 fingerprint、command reducer、query compiler、fixed raw-page projection、delete policy、attachment factory和errors；cursor/snapshot consumption 仍只属于各自 Host，Host-only capabilities 显式 excluded。

ITEM-30 compat adapter 只能调用具体 domain application service，不能拿 `TypedAdminService` generic repository handle。ITEM-27 只把 collection definition 注册为 `app-data-collection`；App records 不属于本 registry。
