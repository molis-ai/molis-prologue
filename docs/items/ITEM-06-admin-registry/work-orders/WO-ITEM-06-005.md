# WO-ITEM-06-005 技术任务书

> 这是本 Work Order 的唯一设计入口。frozen snapshot 的目标行为已经收敛，但 source Contract 仍缺少唯一 frozen truth、attachment use lease 与 dispatch-fence guard，因此当前任务不可交给执行者写产品代码。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-06` / `ACT-ITEM-06-005` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |

## 当前结论与精确 blockers

**不可开始开发。** 下表是 source Contract 缺口，不是执行者可在 `freeze-service.ts` 内自行决定的实现细节。

| ID | 缺口 | 为什么当前不能实现 | 最小 source 收敛 |
|---|---|---|---|
| `BLOCK-01` | `CTR-ITEM-06-005` 只有 `bundleRef`/receipt shape，没有 durable frozen registry 的 row/codec/Port、idempotency identity、原子 compare-and-commit 或 resolve method | 无法证明多资源来自同一 freeze boundary；crash/response loss 后无法返回原 `issuedAtMs`/receipt；也无法保证同 key 异 input 在资源读取前冲突。ITEM-07 若顺序提交多个per-kind bundle，同样不能证明跨kind的单一boundary | 在 ITEM-06 Contract 冻结唯一 immutable bundle row、key/command/content preimage、codec 与 narrow `commitIfResourcesMatch`/`get` Port；它是唯一 frozen truth，不复用或复制 mutation ledger。跨kind消费者必须由同一Host transaction一次复验全部kind guards，或由ITEM-07另有accepted aggregate guard transaction |
| `BLOCK-02` | 当前 `FreezeExactInput` 允许 session/operation 两者都缺或 operation-only；digest 仍是普通 `string`；`issuedAtMs` 没有 Clock prerequisite | owner/scope/时间/指纹无法 closed-validate，重放会因重新采时漂移 | 把 scope 改为 `session` 或 `session+operation` 的 closed union；digest 固定 lowercase SHA-256；ACT-005 增加 CTR-ITEM-02-009 Clock prerequisite，并把首次 reading 原子写入唯一 bundle row |
| `BLOCK-03` | `FrozenResourceReceipt.resources` 没有 executable attachment descriptor；ACT-005 不依赖 ACT-006；CTR-006 `resolve/detach` 只收 key+fingerprint，漏掉 version，且没有一次 use 的 process-local lease 语义 | 不能把 callback 与 frozen exact ref/version/fingerprint绑定，也无法定义 detach/restart race；把 callback 放进 receipt 又违反 Contract | 先收敛 WO-006；receipt 只持久化 exact descriptor，不持久化 callback；CTR-006 的 resolve 输入改为 full descriptor，并返回只供当前 pre-dispatch call 持有的 process-local use lease |
| `BLOCK-04` | ITEM-04 Attempt 与 ITEM-10 Effect 有 dispatch fence truth，但 `beginAttempt/beginDispatch` 不能原子复验 ITEM-06 record guards | `resolveForUse` 读 live 后，delete 可先 tombstone，再由旧 decision dispatch；这会违反“delete先赢则下一次未dispatch use必须 revoked” | ITEM-04/10 dispatch owner 增加 narrow frozen-use guard：同一 dispatch-fence transaction 复验 decision 中全部 current Admin row ref/valueDigest；guard drift不写 fence并要求重新 resolve；不能接受 caller boolean 或 JS mutex |
| `BLOCK-05` | `capabilityContextDigest` 没有唯一 producer、proof ref 或 use-time evaluator | 无法判断“capability 仍满足”是 digest equality、重新 Policy 求交还是 Host capability truth；`RESOLUTION_DENIED` 触发不唯一 | ITEM-12/consumer Contract 提供 narrow capability-use evaluator；freeze 只保存 trusted requirement digest，use 保存/返回有界 proof digest，不让 App 提供或扩大 capability |
| `BLOCK-06` | `CTR-ITEM-06-005` 的错误表没有 `RESOURCE_TOMBSTONED`/attachment errors；`deny_while_referenced` 的历史 receipt 与 pre-dispatch use结果未冻结 | 新 freeze 命中 tombstone、existing deny receipt、attachment missing/mismatch 都需要执行者猜错误；`RESOURCE_REVOKED` 的唯一触发会被污染 | 在 Contract/Behavior 增加本页第 4.6 节 error precedence 与 use matrix；`RESOURCE_REVOKED` 只保留给 exact revoke tombstone + 尚无 dispatch fence |
| `BLOCK-07` | `FX-ITEM-06-004` 已列入 Stable fixtures，但 ACT-005 output/allowlist没有该文件；Plan 也没有 ACT-005 focused Vitest/strict tsc ID | 执行者要么越界创建 fixture，要么丢失 race/crash oracle；聚合 VAL-002 无法单独验收本 WO | ACT-005 output 增加 `freeze-races-v1.json`，Plan 新增 focused Vitest 与 ES2024/NodeNext strict tsc 两条 validation |

### 必须先改的 SSOT（本 WO 不代替这些 source）

1. `docs/items/ITEM-06-admin-registry/contract.md`：冻结第 4.1～4.7 节所列 type/Port/preimage/error；将 `content-addressed bundleRef` 收敛为“唯一 immutable key-addressed bundle row + content-bound receipt digest”，或提供同等可证明的单 truth 方案。推荐前者，避免为 public idempotency key 再建第二 ledger/index。
2. `docs/items/ITEM-06-admin-registry/behavior.md`：加入 freeze/delete/update 与 use/delete/dispatch-fence 的线性化矩阵。
3. `docs/items/ITEM-06-admin-registry/plan.md`：补 ACT-005 prerequisites、fixture owner、真实 Host/storage output owner 与 focused validation；不得只在本 WO 偷增 allowlist。
4. `docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-006.md` 与 CTR-ITEM-06-006：先冻结 exact descriptor resolve/use-lease/restart/detach 行为。
5. `docs/items/ITEM-04-session-operation-resource/contract.md`、`docs/items/ITEM-10-hitl-effect-reconcile/contract.md`：dispatch fence 接受并原子复验 frozen-use record guards；真实 source owner应落在既有 `operation-service/repository` 与 `effect-service/ledger-repository` 链路，不另建 dispatch ledger。
6. ITEM-12 的 accepted internal evaluator Contract：明确 trusted capability requirement/proof；ITEM-06 不建第二 Policy evaluator。

上述最小修改尚未 accepted，所以本页后续 signature 是**推荐的待上收 Contract delta**，用于消除歧义，不授权执行者先写代码。

## 1. 功能与目标

为 concrete domain Admin service提供两段能力：

1. `freeze`：把同一 owner、同一 registration kind 的一组 exact refs/fingerprints，在一个可证明的 freeze boundary提交为唯一 immutable bundle；bundle保存 exact snapshots、registration-fixed delete policy、capability requirement digest与需要的 executable attachment descriptor。
2. `resolveForUse`：仅在 ITEM-04/10 尚未写 dispatch fence 时消费已提交 bundle。它永远返回 frozen snapshot，不切换 latest；根据当前 `AdminStoredRecord live|tombstone`、registration-fixed policy、当前 capability proof与exact attachment use lease产生 ephemeral pre-dispatch decision。

用户可观察结果必须唯一：

- resource update发生在freeze之后：后续 use仍使用receipt中的旧exact snapshot，不读取latest definition替换它；
- `preserve_frozen_snapshot` delete：下一次pre-dispatch use在capability/attachment仍满足时继续exact snapshot；
- `revoke_on_next_use` delete：delete前已成功写入dispatch fence的Attempt/Effect按原receipt/reconcile链继续；delete先赢时下一次尚无fence的use稳定`RESOURCE_REVOKED`；
- `deny_while_referenced` delete：合法tombstone表示没有active reference；历史bundle不是active dispatch权，之后pre-dispatch use稳定`RESOLUTION_DENIED`；
- restart后bundle仍可验证；callback不恢复，未重新exact attach时use为`ATTACHMENT_MISSING`；
- same idempotency key/same command、response loss和A→B→A都返回原bundle；同key异command在resource/Clock/capability/attachment调用前`IDEMPOTENCY_CONFLICT`。

## 2. 必要背景与系统边界

### 2.1 Accepted前置（source gaps关闭后的目标集合）

| 前置 | 本任务消费的唯一事实 |
|---|---|
| `WO-ITEM-02-001/002/003/012` | 唯一SHA、`ExactRef/OwnerScope`、AtomicStore types/errors、Clock；本任务不复制 |
| `WO-ITEM-06-001` | 唯一AdminError、exact-ref、immutable snapshot与safe deep-freeze |
| `WO-ITEM-06-002` | 唯一`AdminStoredRecord<K,T> = live|tombstone` outer codec；freeze不建另一resource codec或mutation ledger |
| `WO-ITEM-06-004` | registration-fixed delete policy、typed tombstone及其previous ref/fingerprint/policy；`RESOURCE_REVOKED`留给本任务use path |
| `WO-ITEM-06-006` | full descriptor exact resolve、process-local attachment use lease、restart/detach semantics |
| CTR-ITEM-04-002 / CTR-ITEM-10-004 | Attempt/Effect唯一dispatch-fence owner；已经fenced的truth不由ITEM-06改写 |
| CTR-ITEM-12-001/002/005 | capability requirement、Policy proof与Host enforcement；ITEM-06只消费窄adapter |

实际source、version、preimage或error policy任一漂移时停止；不写shim、近似类型或fallback。

### 2.2 单一 owner

- **ITEM-06 frozen registry：** 唯一拥有bundle key、row codec、immutable bundle commit/get和receipt digest；一条bundle只有这一份durable truth。
- **WO-002 mutation ledger：** 只拥有`create|update|delete` terminal；freeze/use绝不写入、复制或扩展该ledger。
- **Domain registration：** 唯一拥有kind、snapshot/stored-record codec、delete policy和从typed snapshot提取attachment descriptor的pure binding；App不能选择。
- **ITEM-04/10 dispatch owner：** 唯一拥有Attempt/Effect state、dispatch fence与terminal/reconcile receipt；frozen use decision只是fence前的ephemeral guard，不是第二dispatch receipt。
- **WO-006 attachment registry：** 唯一拥有当前process callback与use lease；bundle只保存descriptor。
- **ITEM-12/Host：** 唯一拥有当前capability/Policy/physical enforcement truth；bundle digest不是执行授权。
- **Domain existing reference owner：** `deny_while_referenced` 的active relation仍由WO-004的existing truth链处理；本任务不建global reference index。dispatch guard若形成active use，必须由同一domain transaction owner记账/释放。

### 2.3 明确非目标

- 不实现create/update/delete/query、callback attach/detach、Policy evaluator、Attempt/Effect reducer、reference graph、audit/event或public generic JSON registry。
- 不复制definition到第二latest cache，不创建`frozen-snapshot-map`、Map/mutex、第二receipt ledger或第二reference index。
- 不物理删除Admin row，不用AtomicStore `null`代表tombstone，不修改已dispatch或terminal receipt。
- 不在bundle持久化callback/function/object identity、grant nonce、secret、prompt/body、auth metadata、owner原文、裸路径或raw error。
- 不把MemoryHost/scripted fence测试称为真实cross-record transaction证据。

## 3. 架构位置与调用链

### 3.1 Freeze

```text
Agent/Function/Character concrete resolver
→ concrete domain application Admin service（Runtime派生owner/scope/capability requirement）
→ ITEM-06 AdminFreezeService.freeze
→ unique frozen registry get-by-idempotency identity
→ read exact AdminStoredRecord rows with accepted codec
→ domain pure attachment descriptor binding
→ narrow frozen registry commitIfResourcesMatch
   （同一transaction复验全部 row ref/valueDigest，并只提交一个bundle row）
→ immutable FrozenResourceReceipt
→ outer ITEM-07/Function resolution receipt只保存bundleRef/digest，不复制snapshot truth
```

### 3.2 Pre-dispatch use

```text
ITEM-04 Attempt / ITEM-10 Effect application owner（state仍pre-dispatch）
→ AdminFreezeService.resolveForUse
→ unique bundle get + owner/scope/digest校验
→ current AdminStoredRecord live|tombstone read
→ delete-policy decision
→ ITEM-12 capability-use adapter
→ WO-006 exact attachment resolve → process-local use lease
→ ephemeral FrozenUseDecision(snapshot + current-row guard + proof/descriptor digests)
→ ITEM-04/10 beginAttempt/beginDispatch
   （同一fence transaction复验全部current-row guards并持久化decisionDigest）
→ fence success后才可调用held callback / Host executor
→ existing receipt/reconcile chain
```

若Attempt/Effect已有dispatch fence，application owner必须在调用ITEM-06前直接走existing fence/receipt/reconcile路径；`resolveForUse`调用数为0，也不得重新resolve callback后重复execute。

## 4. 技术逻辑（待上收的精确设计）

### 4.1 Exact public/internal types

推荐把当前optional scope收敛为以下closed union；每次bundle只属于一个registration kind。跨kind的Agent resolution由ITEM-07 aggregate receipt保存多个bundle refs，不能把不同Definition塞进`unknown` bag。

仅“保存多个bundle refs”不等于共同freeze boundary：ITEM-07 ACT-004在commit aggregate receipt时还必须通过accepted Host transaction一次复验所有per-kind bundle的source guards。若该transaction不存在，就必须把`BLOCK-01`继续记在ITEM-07，不能以顺序调用本service宣称BEH-ITEM-07-009通过。

```ts
export type AdminDigest = `sha256:${string}`;

export type FreezeExactInput<K extends string> =
  | Readonly<{
      sessionRef: ExactRef<"session">;
      operationRef?: never;
      resources: readonly Readonly<{
        ref: ExactRef<K>;
        expectedFingerprint: AdminDigest;
      }>[];
      capabilityContextDigest: AdminDigest;
      idempotencyKey: string;
    }>
  | Readonly<{
      sessionRef: ExactRef<"session">;
      operationRef: ExactRef<"operation">;
      resources: readonly Readonly<{
        ref: ExactRef<K>;
        expectedFingerprint: AdminDigest;
      }>[];
      capabilityContextDigest: AdminDigest;
      idempotencyKey: string;
    }>;

export interface FrozenAttachmentBinding {
  readonly descriptor: ExecutableAttachmentDescriptor;
}

export interface FrozenResourceEntry<K extends string, Definition> {
  readonly snapshot: AdminSnapshot<K, Definition>;
  readonly deletePolicy: DeletePolicy;
  readonly attachment?: FrozenAttachmentBinding;
}

export interface FrozenResourceReceipt<K extends string, Definition> {
  readonly bundleRef: ExactRef<"frozen-resource-bundle">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef?: ExactRef<"operation">;
  readonly resources: readonly FrozenResourceEntry<K, Definition>[];
  readonly capabilityContextDigest: AdminDigest;
  readonly issuedAtMs: number;
  readonly commandFingerprint: AdminDigest;
  readonly receiptDigest: AdminDigest;
}

export interface AdminFrozenBundleRecord<K extends string, Definition> {
  readonly schemaVersion: 1;
  readonly ownerNamespaceDigest: AdminDigest;
  readonly clockReading: ClockReading;
  readonly receipt: FrozenResourceReceipt<K, Definition>;
}

export interface FrozenAdminRecordGuard<K extends string> {
  readonly ref: ExactRef<K>;
  readonly valueDigest: AdminDigest;
  readonly recordType: "live" | "tombstone";
}

export interface AttachmentUseLease<K extends string, Callback> {
  readonly ref: ExactRef<K>;
  readonly descriptor: ExecutableAttachmentDescriptor;
  readonly runtimeInstanceId: string;
  readonly leaseDigest: AdminDigest;
  readonly callback: Callback; // process-local only；never encoded/frozen into durable bytes
}

export interface FrozenUseDecision<K extends string, Definition, Callback> {
  readonly bundleRef: ExactRef<"frozen-resource-bundle">;
  readonly resourceRef: ExactRef<K>;
  readonly snapshot: AdminSnapshot<K, Definition>;
  readonly recordGuard: FrozenAdminRecordGuard<K>;
  readonly capabilityProofDigest: AdminDigest;
  readonly attachment?: AttachmentUseLease<K, Callback>;
  readonly decisionDigest: AdminDigest;
}

export interface AdminFreezeService<K extends string, Definition, Callback = never> {
  freeze(input: FreezeExactInput<K>): Promise<FrozenResourceReceipt<K, Definition>>;
  resolveForUse(input: Readonly<{
    bundleRef: ExactRef<"frozen-resource-bundle">;
    expectedReceiptDigest: AdminDigest;
    resourceRef: ExactRef<K>;
    sessionRef: ExactRef<"session">;
    operationRef?: ExactRef<"operation">;
  }>): Promise<FrozenUseDecision<K, Definition, Callback>>;
}
```

`resolveForUse`是internal application capability，不进入App-friendly root。它故意不接受`alreadyDispatched` boolean、policy、capability result、owner、current record、attachment descriptor或callback override。ITEM-04/10只有在pre-dispatch state才可调用；已有fence时必须short-circuit。

### 4.2 必须由 source Contract 新增的窄 Ports

```ts
export type FrozenBundleCommitResult<K extends string, Definition> =
  | Readonly<{ outcome: "committed"; record: AdminFrozenBundleRecord<K, Definition> }>
  | Readonly<{ outcome: "existing"; record: AdminFrozenBundleRecord<K, Definition> }>
  | Readonly<{ outcome: "idempotency_conflict" }>
  | Readonly<{ outcome: "resource_changed"; ref: ExactRef<K> }>;

export interface AdminFrozenRegistryPort<K extends string, Definition> {
  get(input: Readonly<{
    owner: OwnerScope;
    bundleId: AdminDigest;
  }>): Promise<AdminFrozenBundleRecord<K, Definition> | null>;

  commitIfResourcesMatch(input: Readonly<{
    owner: OwnerScope;
    bundleId: AdminDigest;
    commandFingerprint: AdminDigest;
    expectedRows: readonly FrozenAdminRecordGuard<K>[];
    record: AdminFrozenBundleRecord<K, Definition>;
    storeIdempotencyKey: AdminDigest;
  }>): Promise<FrozenBundleCommitResult<K, Definition>>;
}

export interface AdminCapabilityUseAdapter<K extends string> {
  evaluate(input: Readonly<{
    sessionRef: ExactRef<"session">;
    operationRef?: ExactRef<"operation">;
    resourceRef: ExactRef<K>;
    frozenRequirementDigest: AdminDigest;
  }>): Promise<
    | Readonly<{ outcome: "satisfied"; proofDigest: AdminDigest }>
    | Readonly<{ outcome: "denied" }>
  >;
}

export interface AdminFreezeScopeTruthAdapter {
  validate(input: Readonly<{
    owner: OwnerScope;
    sessionRef: ExactRef<"session">;
    operationRef?: ExactRef<"operation">;
  }>): Promise<
    | Readonly<{ outcome: "valid" }>
    | Readonly<{ outcome: "denied" }>
  >;
}

export interface AdminFrozenAttachmentBinding<K extends string, Definition> {
  descriptorFor(
    snapshot: Readonly<AdminSnapshot<K, Definition>>,
  ): ExecutableAttachmentDescriptor | null;
}

export interface ExecutableAttachmentUseRegistry<K extends string, Callback> {
  resolveUse(input: Readonly<{
    ref: ExactRef<K>;
    descriptor: ExecutableAttachmentDescriptor;
  }>): AttachmentUseLease<K, Callback>;
}

export function createAdminFreezeService<K extends string, Definition, Callback = never>(
  options: Readonly<{
    owner: OwnerScope;
    resourceKind: K;
    deletePolicy: DeletePolicy;
    store: AtomicStorePort;
    clock: ClockPort;
    storedRecordCodec: CanonicalStoreCodec<AdminStoredRecord<K, Definition>>;
    frozenRegistry: AdminFrozenRegistryPort<K, Definition>;
    scopeTruth: AdminFreezeScopeTruthAdapter;
    capabilityUse: AdminCapabilityUseAdapter<K>;
    attachment?: Readonly<{
      binding: AdminFrozenAttachmentBinding<K, Definition>;
      registry: ExecutableAttachmentUseRegistry<K, Callback>;
    }>;
  }>,
): AdminFreezeService<K, Definition, Callback>;
```

`AdminFrozenRegistryPort`必须由真实Host/storage transaction实现：同一线性化点复验所有expected rows并提交一个bundle row；普通循环`get`后单独commit、JS lock、lease或Map不满足。Port不接收callback，也不成为generic multi-row transaction API。

ITEM-04/10 的 dispatch command需消费`FrozenUseDecision.decisionDigest + recordGuard`，并在写fence的同一transaction逐项复验guards。guard drift返回其existing conflict，不写fence；application owner重新调用`resolveForUse`。若当前Host依赖无法提供这项真正原子guard，本WO必须继续blocked；不能以“先check再dispatch”交付。

### 4.3 Closed validation、canonical order与 scope binding

1. factory options必须closed exact，固定owner/kind/deletePolicy/storedRecordCodec/frozenRegistry/Clock/capability adapter/optional attachment binder+registry；App method不得出现这些字段。
2. `sessionRef`必需；`operationRef`若有，scope truth必须证明其同owner且属于该session。cross-owner/foreign scope与不存在同形`RESOLUTION_DENIED`，不带owner/current revision。
3. resources数量`1..256`；全部kind等于factory kind；ref/fingerprint exact；禁止duplicate exact ref或同ID多个revision。先按`id` UTF-16 code-unit、再revision numeric排序并detached/deep-freeze；receipt沿用这一canonical order，不保留caller order。
4. key是1～256 UTF-8 bytes safe token、无control/NUL/path；所有digest exact lowercase`sha256:<64 hex>`；descriptor key/version使用CTR-006 safe token，fingerprint exact SHA。
5. capability digest必须来自trusted resolver/application composition；concrete public facade不得让App提交raw digest。若现有`TypedAdminService.freeze`保留public形状，domain facade必须先移除该字段并在application layer注入。
6. bundle、entry、snapshot、descriptor、guard、decision与safe proof都detached/deep-frozen。callback只在`AttachmentUseLease` process-local对象中保留，不进入任何codec/digest/error/log。

### 4.4 Freeze key、command、row与receipt preimages

`FRAME(bytes)`是4-byte unsigned big-endian length + exact bytes；`EMPTY`是zero-length byte string；SHA只调用accepted `sha256Digest`；owner只使用accepted owner namespace digest，不把raw owner写入receipt/log。

```text
scopeBytes = UTF8("prologue-admin-freeze-scope-v1\0")
  || FRAME(canonicalExactRefBytes(sessionRef, "session"))
  || FRAME(operationRef ? canonicalExactRefBytes(operationRef, "operation") : EMPTY)

requestEntryBytes = UTF8("prologue-admin-freeze-request-entry-v1\0")
  || FRAME(canonicalExactRefBytes(resource.ref, kind))
  || FRAME(UTF8(resource.expectedFingerprint))

freezeKey = SHA256(
  UTF8("prologue-admin-freeze-key-v1\0")
  || FRAME(UTF8(ownerNamespaceDigest))
  || FRAME(UTF8(idempotencyKey))
)

commandFingerprint = SHA256(
  UTF8("prologue-admin-freeze-command-v1\0")
  || FRAME(UTF8(ownerNamespaceDigest))
  || FRAME(scopeBytes)
  || FRAME(UTF8(kind))
  || FRAME(UTF8(storedRecordCodecId))
  || FRAME(UTF8(base10StoredRecordCodecVersion))
  || FRAME(UTF8(registrationDeletePolicy))
  || FRAME(UTF8(capabilityContextDigest))
  || FRAME(requestEntryBytes[0]) ... FRAME(requestEntryBytes[n-1])
  || FRAME(UTF8(idempotencyKey))
)

attachmentBytes = descriptor absent ? UTF8("none") :
  UTF8("prologue-admin-frozen-attachment-v1\0")
  || FRAME(UTF8(descriptor.key))
  || FRAME(UTF8(descriptor.version))
  || FRAME(UTF8(descriptor.fingerprint))

receiptEntryBytes = UTF8("prologue-admin-frozen-entry-v1\0")
  || FRAME(canonicalExactRefBytes(snapshot.ref, kind))
  || FRAME(UTF8(snapshot.fingerprint))
  || FRAME(UTF8(deletePolicy))
  || FRAME(attachmentBytes)

receiptDigest = SHA256(
  UTF8("prologue-admin-frozen-bundle-v1\0")
  || FRAME(UTF8(freezeKey))
  || FRAME(UTF8(commandFingerprint))
  || FRAME(scopeBytes)
  || FRAME(UTF8(kind))
  || FRAME(UTF8(capabilityContextDigest))
  || FRAME(UTF8(base10IssuedAtMs))
  || FRAME(UTF8(base10ClockMonotonicMs))
  || FRAME(UTF8(clockFingerprint))
  || FRAME(receiptEntryBytes[0]) ... FRAME(receiptEntryBytes[n-1])
)

storeIdempotencyKey = SHA256(
  UTF8("prologue-admin-freeze-store-phase-v1\0")
  || FRAME(UTF8(freezeKey))
  || FRAME(UTF8(commandFingerprint))
  || FRAME(UTF8(base10IssuedAtMs))
  || FRAME(UTF8(base10ClockMonotonicMs))
  || FRAME(UTF8(clockFingerprint))
)

decisionDigest = SHA256(
  UTF8("prologue-admin-frozen-use-decision-v1\0")
  || FRAME(canonicalExactRefBytes(bundleRef, "frozen-resource-bundle"))
  || FRAME(UTF8(receiptDigest))
  || FRAME(canonicalExactRefBytes(resourceRef, kind))
  || FRAME(UTF8(snapshot.fingerprint))
  || FRAME(canonicalExactRefBytes(recordGuard.ref, kind))
  || FRAME(UTF8(recordGuard.valueDigest))
  || FRAME(UTF8(recordGuard.recordType))
  || FRAME(UTF8(capabilityProofDigest))
  || FRAME(attachmentBytes)
  || FRAME(attachmentUseLease ? UTF8(attachmentUseLease.leaseDigest) : EMPTY)
)
```

`bundleRef` exact为`{kind:"frozen-resource-bundle",id:freezeKey,revision:1}`。它是owner×idempotency-key寻址的唯一immutable row；`receiptDigest`才是content digest。这样retry可在resource/Clock前get原row并比较`commandFingerprint`，不需要第二freeze ledger。若维护者坚持`bundleRef.id=content digest`，必须另给唯一idempotency lookup owner；在该owner冻结前本WO仍blocked。

bundle codec ID=`admin-frozen-resource-bundle-${kind}`、version1。canonical bytes必须编码完整`AdminFrozenBundleRecord`：上述全部非callback receipt字段、由accepted stored-record codec对`{recordType:"live",snapshot}`编码得到的exact bytes、首次Clock reading的`wallTimeMs/monotonicMs/clockFingerprint`与receipt digest；不得另声明snapshot codec。`issuedAtMs`必须exact等于`clockReading.wallTimeMs`。decode复验owner namespace、scope、refs、canonical order、stored-record/snapshot/descriptor/policy/Clock/digests并exact re-encode。unknown tag、trailing bytes、noncanonical或cross-link drift为ITEM-02 `STORAGE_CORRUPT`。

### 4.5 Freeze固定控制顺序

1. closed-validate factory/method/scope/resources/digests/key；失败`ADMIN_INPUT_INVALID`，所有Port/Clock调用0。
2. 调用`scopeTruth.validate`恰好一次，证明session/operation同owner且彼此绑定；denied为`RESOLUTION_DENIED`，frozen registry/resource/Clock/capability/attachment调用0。malformed result为`CONTRACT_MISMATCH`。
3. 计算freezeKey/command fingerprint，先`frozenRegistry.get`。existing record中receipt同fingerprint返回原byte-equivalent receipt；异fingerprint=`IDEMPOTENCY_CONFLICT`；两者resource/Clock/capability/attachment调用0。
4. 按canonical order读每个resource的当前`AdminStoredRecord`：
   - `null`/foreign-shaped absent或live current ref不同：`REF_STALE`；
   - tombstone：这是新的freeze/resolve，返回`RESOURCE_TOMBSTONED`，不从tombstone伪造snapshot；
   - exact live但fingerprint不等于expected：`FINGERPRINT_MISMATCH`；
   - exact live state disabled：`RESOURCE_DISABLED`；
   - exact active live：保存snapshot与Store envelope ref/valueDigest guard。
5. 若registration有attachment binding，对每个snapshot连续调用`descriptorFor`两次并立即复制；两次必须都为null或full descriptor byte-equivalent。freeze不resolve callback，因此restart/missing callback不妨碍bundle commit。binder throw/shape/非确定为`CONTRACT_MISMATCH`。
6. 所有资源准备完成后Clock恰好调用一次；构造完整receipt与`AdminFrozenBundleRecord`。Clock/Store RuntimeHostError保留accepted policy，不包装AdminError。
7. `commitIfResourcesMatch`在一个transaction复验全部guards并写revision1 row。resource changed返回`REF_STALE`，公开receipt为0；concurrent同command winner返回existing original；同key异fingerprint冲突。
8. commit response loss后retry从步骤3读取原row；不重新取Clock/资源/descriptor。A→B→A用各自freezeKey读取各自row，B不覆盖A。

### 4.6 Pre-dispatch use、policy与唯一错误触发

固定顺序：input shape → scope authority → bundle integrity → current stored record → delete policy/state → capability → attachment → ephemeral decision。ITEM-04/10已有fence时在进入本顺序前short-circuit，所有ITEM-06调用0。

1. `resolveForUse`只接受exact bundle/resource/scope/expected receipt digest；shape通过后先调用`scopeTruth.validate`，denied同形`RESOLUTION_DENIED`且bundle/resource/capability/attachment调用0。
2. 读取唯一bundle并复验owner/scope/kind/entry/receiptDigest。bundle absent/foreign为`RESOLUTION_DENIED`；caller digest mismatch为`FINGERPRINT_MISMATCH`；corrupt row为ITEM-02 `STORAGE_CORRUPT`。
3. 读取当前same-owner `AdminStoredRecord`并保留envelope ref/valueDigest作为dispatch guard。frozen snapshot自身永远来自bundle，不被current live value替换。
4. current live：同kind/id的revision可高于frozen revision；active继续使用旧snapshot，disabled唯一返回`RESOURCE_DISABLED`。live ref/valueDigest只用于fence前guard，不改变receipt。
5. current tombstone：其kind/id必须等于frozen resource，且`tombstone.previousRef.revision >= frozen snapshot.ref.revision`；policy必须等于bundle registration policy，否则`STORAGE_CORRUPT`。

| Tombstone policy | 尚无dispatch fence的use | 已有dispatch fence |
|---|---|---|
| `preserve_frozen_snapshot` | 继续exact frozen snapshot，再过capability/attachment；guard绑定当前tombstone | ITEM-04/10只replay existing fence/receipt；ITEM-06调用0 |
| `revoke_on_next_use` | **唯一**返回`RESOURCE_REVOKED`；capability/attachment/executor调用0 | existing truth不改写，不重新execute或返回revoked |
| `deny_while_referenced` | `RESOLUTION_DENIED`；历史bundle不等于active reference | existing truth不改写 |

6. `AdminCapabilityUseAdapter`返回denied时唯一映射`RESOLUTION_DENIED`；它不能返回`RESOURCE_REVOKED`，也不能扩大frozen requirement。malformed proof=`CONTRACT_MISMATCH`。
7. 有descriptor时用full`ref + key + version + fingerprint`向WO-006 resolve一次。restart/未attach=`ATTACHMENT_MISSING`；同key但version/fingerprint不符=`ATTACHMENT_MISMATCH`；callback不进入decision digest或durable row。无descriptor时registry调用0。
8. 构造ephemeral decision；decision digest绑定bundle/ref/snapshot fingerprint/current record guard/capability proof/descriptor+lease digest，但不绑定callback identity。ITEM-04/10原子写fence前必须复验record guard；失败不dispatch并重新resolve。

`REF_STALE`只属于新freeze时expected exact ref不再current或fence guard drift后刷新；`FINGERPRINT_MISMATCH`只属于caller expected fingerprint/receipt digest与same exact fact不符；`RESOURCE_DISABLED`只属于current live disabled；`RESOURCE_REVOKED`只属于上表唯一cell。delete/create/update/get/list和capability/attachment错误都不得借用`RESOURCE_REVOKED`。

### 4.7 Concurrency、crash、cancel与禁止实现

- freeze vs update/delete：bundle transaction先线性化则提交完整old exact set；resource mutation先线性化则guard drift，freeze零commit并`REF_STALE/RESOURCE_TOMBSTONED`。不能提交一个不曾同时current的混合set。
- use vs revoke-delete：fence transaction先复验并提交则use已dispatch；delete先commit tombstone则old live guard失败，重新resolve得到`RESOURCE_REVOKED`。两边不能都以“先check后写”成功。
- use vs preserve-delete：两种顺序都可继续old snapshot；fence guard必须对应winner后的live或tombstone row，不能忽略race。
- attachment detach vs use：exact use lease先取得则只授权这一attempt的held callback；detach先赢则missing/mismatch。process crash丢lease，尚无fence可重新attach后resolve；已有fence按ITEM-04/10 unknown/reconcile，绝不自动重新execute。
- cancel/timeout在bundle commit/fence前可零事实结束；commit/fence开始后不能伪造rollback。bundle outcome unknown按same key get；dispatch outcome unknown按ITEM-04/10 receipt/reconcile。
- 禁止用mutation ledger保存freeze、用reference index保存bundle、用bundle row保存use decision、用Map/mutex模拟transaction、用caller boolean判断dispatch、用latest lookup替换snapshot、或在test中接受“继续/失败均可”。

## 5. Contract 映射

### CTR-ITEM-06-005（待source修订）

- **Surface：** concrete domain internal `AdminFreezeService.freeze/resolveForUse`、unique frozen registry codec/Port与ephemeral use decision；不作为generic public repository export。
- **输入 / 输出：** Runtime-derived owner/scope + same-kind exact refs/fingerprints + trusted capability requirement + registration binding/key → one immutable revision1 bundle；pre-dispatch exact bundle/ref/scope → frozen snapshot + current-row guard + capability proof + optional attachment use lease。
- **稳定错误：** `ADMIN_INPUT_INVALID`、`IDEMPOTENCY_CONFLICT`、`REF_STALE`、`FINGERPRINT_MISMATCH`、`RESOURCE_TOMBSTONED`、`RESOURCE_DISABLED`、`RESOURCE_REVOKED`、`RESOLUTION_DENIED`、`ATTACHMENT_MISSING`、`ATTACHMENT_MISMATCH`、`CONTRACT_MISMATCH`；ITEM-02 Clock/Store errors保持accepted policy。
- **Mock / 消费方：** scripted atomic frozen registry、deterministic Clock、scripted capability/attachment/fence guard；Agent/Function/Character与ITEM-04/10 dispatch owner。Mock不证明real cross-record transaction。
- **版本：** freeze command、bundle row/receipt、decision digest schema1；scope、preimage、policy/error trigger、dispatch guard或attachment binding变化为breaking/security review。

### CTR-ITEM-06-003 / BEH-ITEM-06-007

- 本任务只读取accepted `AdminStoredRecord`/tombstone policy；不写tombstone、不调用reference inspect/commit、不改delete receipt。
- preserve/revoke/deny按第4.6节唯一matrix；new freeze见tombstone不创建receipt；already dispatched事实只由ITEM-04/10拥有。
- `RESOURCE_REVOKED`不进入delete matrix；只有pre-dispatch existing receipt + current revoke tombstone触发。

### CTR-ITEM-06-006（前置）

- bundle只保存descriptor；use按full key/version/fingerprint取得process-local lease。callback永不codec/persist/hash/log。
- restart后bundle可get，attachment lease不可恢复；重新exact attach前`ATTACHMENT_MISSING`。

### CTR-ITEM-04-002 / CTR-ITEM-10-004（跨Item source blocker）

- dispatch owner先调用resolve，再在同一fence transaction复验decision record guards并持久化decision digest。
- fence成功后registry delete/update不改写已有Attempt/Effect truth；fence失败executor call0，不能拿旧decision重试。

## 6. 行为与边界

| 类别 | 场景 | 固定结果 |
|---|---|---|
| Happy | exact active set freeze→pre-dispatch use | one immutable bundle；old exact snapshot + capability proof + optional attachment lease；fence后才execute |
| Update | freeze后resource update | receipt不变；use old snapshot；current row只做fence guard，不silent latest |
| Preserve delete | delete前后use race | fence先则existing truth；delete先则tombstone guard+old snapshot；capability/attachment仍必须通过 |
| Revoke delete | delete前后use race | fence先不改写；delete先则唯一`RESOURCE_REVOKED`；无both-success ambiguity |
| Deny delete | historical bundle在合法tombstone后use | `RESOLUTION_DENIED`；不把历史bundle当active relation |
| Idempotency | same/different/A→B→A | original bundle或pre-read conflict；无Clock/resource重复读取、无第二ledger |
| Crash | before commit、commit response loss、after decision、after fence | absent重做；row replay；ephemeral decision丢弃；fence后只reconcile，不自动execute |
| Restart | callback未reattach | bundle inspect/verify正常；pre-dispatch use `ATTACHMENT_MISSING` |
| Security | body/secret/path/raw error/callback marker | durable bundle公开projection/error/log无marker；owner只用于namespace binding |

### 目标 allowlist（BLOCK-07关闭后恰好三个文件）

- `packages/sdk/src/kernel/admin/freeze-service.ts` (`create_or_modify`)
- `packages/sdk/test/fixtures/item-06/freeze-races-v1.json` (`create_or_modify`)
- `packages/sdk/test/item-06/freeze-service.test.ts` (`create_or_modify`)

当前Plan只授权前后两个文件，未授权fixture；所以在Plan正式补齐前，上述目标allowlist仍不生效。

### 永久禁止修改

- WO-002/004 predecessor：`commands.ts`、`stored-record.ts`、`mutation-service.ts`、`delete-policy.ts`、`tombstone.ts`、`delete-service.ts`。
- WO-006 predecessor：`attachment-registry.ts`；缺seam时停止，不从本WO偷改。
- ITEM-02/04/10/12 source、Rust/Tauri/Host transaction、domain registration/repository、package exports/API report与其他fixture/test/docs；source gap由对应owner先单独修订。
- 第二SHA/AdminError/ExactRef/OwnerScope/Clock/ledger/frozen truth/reference index/cursor、AtomicStore null tombstone、Date/random/path、callback serialization。

## 7. 验收设计

### 7.1 FX-ITEM-06-004 目标 schema（待Plan授权）

```ts
interface FreezeRacesFixtureV1 {
  readonly schemaVersion: 1;
  readonly kind: "synthetic-resource";
  readonly freezeCases: readonly Readonly<{
    caseId: string;
    scope: "session" | "operation";
    resourceRevisions: readonly number[];
    expectedFingerprints: readonly `sha256:${string}`[];
    capabilityContextDigest: `sha256:${string}`;
    attachment: "none" | "exact";
    expectedCommandFingerprint: `sha256:${string}`;
    expectedReceiptDigest: `sha256:${string}`;
  }>[];
  readonly useCases: readonly Readonly<{
    caseId: string;
    current: "live-same" | "live-newer" | "live-disabled" |
      "tombstone-preserve" | "tombstone-revoke" | "tombstone-deny";
    dispatch: "not-fenced" | "fenced";
    capability: "satisfied" | "denied";
    attachment: "none" | "attached" | "missing" | "mismatch";
    expected: "READY" | "EXISTING_DISPATCH" | "RESOURCE_DISABLED" |
      "RESOURCE_REVOKED" | "RESOLUTION_DENIED" |
      "ATTACHMENT_MISSING" | "ATTACHMENT_MISMATCH";
  }>[];
  readonly raceCases: readonly Readonly<{
    caseId: string;
    race: "freeze-vs-update" | "freeze-vs-delete" |
      "use-fence-vs-preserve-delete" | "use-fence-vs-revoke-delete" |
      "attachment-detach-vs-use";
    winner: "freeze" | "mutation" | "fence" | "delete" | "attach-use" | "detach";
    expectedFreeze: "SUCCESS" | "REF_STALE" | "RESOURCE_TOMBSTONED";
    expectedUse: "READY" | "RESOURCE_REVOKED" | "ATTACHMENT_MISSING";
    expectedFenceWrites: 0 | 1;
    expectedExecutorCalls: 0 | 1;
  }>[];
  readonly crashCases: readonly Readonly<{
    caseId: string;
    point: "before-bundle-commit" | "bundle-commit-response-loss" |
      "after-use-decision" | "after-dispatch-fence";
    expectedBundleRows: 0 | 1;
    expectedResourceReadsOnRetry: 0 | 1;
    expectedExecutorReplay: 0;
  }>[];
  readonly invalidCases: readonly Readonly<{
    caseId: string;
    variant: "scope-missing" | "operation-without-session" | "foreign-scope" |
      "duplicate-ref" | "mixed-revision-same-id" | "fingerprint-shape" |
      "receipt-digest-mismatch" | "bundle-cross-link" | "policy-drift" |
      "attachment-version-drift" | "guard-drift" | "private-marker";
    expectedCode: "ADMIN_INPUT_INVALID" | "RESOLUTION_DENIED" |
      "FINGERPRINT_MISMATCH" | "STORAGE_CORRUPT" |
      "ATTACHMENT_MISMATCH" | "REF_STALE";
  }>[];
}
```

fixture必须至少覆盖2/256资源边界、canonical order、same/different/A→B→A、三个policy、live newer/disabled、full attachment descriptor、capability deny、五类race和四个crash point。literal SHA/hex由test-only Node crypto离线生成后写入fixture；test运行时不调用production helper改expected。无产品entity、secret、prompt、owner凭据、callback或真实Host token。

### 7.2 Focused cases

| Case | 触发 | 必须观察到 |
|---|---|---|
| `CASE-01` | 1/256个exact active resources freeze | one revision1 bundle；canonical order、fingerprints、issuedAt与literal digest exact |
| `CASE-02` | missing/operation-only/foreign scope，duplicate/mixed ref，malformed digest/key | stable pre-I/O error；所有Port/Clock call0 |
| `CASE-03` | source absent/stale/tombstone/fingerprint mismatch/disabled | `REF_STALE/RESOURCE_TOMBSTONED/FINGERPRINT_MISMATCH/RESOURCE_DISABLED`唯一映射；零bundle |
| `CASE-04` | same key same/different command、A→B→A | pre-read original/conflict；原receipt byte-equivalent；无第二ledger |
| `CASE-05` | resource update/delete between prepare and bundle commit | transaction只允许完整set或零commit；无mixed epoch |
| `CASE-06` | bundle commit response loss/restart | same key先get原row；Clock/resource/binder call0 |
| `CASE-07` | use current live newer | 返回old frozen snapshot；guard绑定current live；不返回latest value |
| `CASE-08` | preserve tombstone | capability/attachment满足时ready；guard绑定tombstone；snapshot仍old |
| `CASE-09` | revoke tombstone not-fenced | 唯一`RESOURCE_REVOKED`；capability/attachment/fence/executor call0 |
| `CASE-10` | deny tombstone not-fenced | `RESOLUTION_DENIED`；不新建reference/index |
| `CASE-11` | capability deny；attachment missing/version/fingerprint mismatch | exact error precedence；无fence/executor；callback/marker不泄漏 |
| `CASE-12` | revoke delete vs dispatch fence | fence first→existing truth；delete first→guard drift后revoked；无both-success |
| `CASE-13` | preserve delete vs fence | 两种winner均可继续，但decision guard必须对应winner current row；旧guard不能写fence |
| `CASE-14` | crash after decision/before fence；after fence/before executor receipt | 前者丢弃decision并重resolve；后者不reexecute，进入existing unknown/reconcile链 |
| `CASE-15` | restart attachment absent/reattach exact | bundle可get；前者missing，后者ready；mismatch不silent replace |
| `CASE-16` | source scan | 无mutation ledger/reference index/second frozen truth/Map/mutex/caller dispatch boolean/latest/callback persistence |

### 7.3 目标必跑命令（source/Plan收敛后）

全部`cwd=/Users/yijunwang/code/prologue`、expected exit0。

Focused Vitest（建议新增Plan validation，timeout 180s）：

```bash
corepack pnpm exec vitest run packages/sdk/test/item-06/freeze-service.test.ts
```

Exact two-file strict typecheck（建议新增Plan validation，timeout 120s）：

```bash
corepack pnpm exec tsc --noEmit --noEmitOnError --target ES2024 --lib ES2024 --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/kernel/admin/freeze-service.ts packages/sdk/test/item-06/freeze-service.test.ts
```

当前没有配置好的lint script；本WO不新增lint依赖。真实Host/storage race evidence必须由source owner自己的测试提供，不能用本focused scripted Port代替。

### Definition of Done（当前均不可勾选）

- [ ] `DOD-01` `BLOCK-01～07`全部由对应SSOT/source owner关闭，本页更新为`ready`且前置均accepted。
- [ ] `DOD-02` 恰好三个最终allowlist文件修改；无predecessor、public export、domain、Host或其他docs夹带。
- [ ] `DOD-03` 唯一bundle row/key/command/receipt codec与literal vectors exact；same/different/A→B→A和三crash window通过，无第二ledger/frozen truth。
- [ ] `DOD-04` freeze transaction证明全部resource guards同一线性化点；update/delete race不存在mixed revision set。
- [ ] `DOD-05` live/update与三tombstone policy、capability、attachment/restart/error precedence全部通过；`RESOURCE_REVOKED`只有一个触发cell。
- [ ] `DOD-06` dispatch fence原子复验record guards；revoke/preserve delete race与already-dispatched truth通过真实owner evidence，executor不自动replay。
- [ ] `DOD-07` callback/secret/body/owner/path/raw cause不进入bundle/decision/error/log；所有facts deep-frozen且不alias。
- [ ] `DOD-08` focused Vitest、strict tsc、Item聚合测试和真实Host/storage race测试全部exit0。

## 8. 失败与恢复

- 当前blocker未关闭时零产品写入；本页只允许维护者继续source设计，不允许执行者先做“可跑的内存版本”。
- bundle commit前失败不发布row；commit outcome unknown以samefreezeKey读取唯一row。无法证明old/new时保持RuntimeHost error，不猜success。
- use decision是ephemeral：fence前crash可重新resolve；fence后crash只走ITEM-04/10 receipt/reconciliation，不能拿decision再次调用callback。
- committed bundle和dispatch receipt不可回滚/覆盖。Session purge/retention若未来删除bundle，必须由scope owner显式Contract处理，不能在本WO加GC。
- 若实现要求改变scope/public surface、preimage、Port、policy/error trigger、dispatch linearization或allowlist，停止并先修订Item Contract/Behavior/Plan及本页。
- rollback只限最终三个allowlist文件，不覆盖用户或并行任务改动。

## 9. 开工顺序

1. 先按页首清单收敛 ITEM-06 Contract/Behavior/Plan、WO-006、ITEM-04/10 dispatch guard与ITEM-12 capability adapter；当前不得写产品代码。
2. 维护者确认真实Host/storage可实现multi-row bundle compare-and-commit与dispatch-fence record-guard transaction；若不能，保持本WO blocked并只修改对应source Contract，不降级语义。
3. source accepted后，把本页type/preimage与actual exports逐项核对；一致才改`设计状态=ready`，全部实现前置完成才改`执行状态=ready`。
4. 实现顺序固定为bundle validation/codec → freeze transaction → use policy/capability/attachment → dispatch guard fixture/tests；只改最终allowlist。
5. 运行第7节全部验证；失败不删case、不放宽race oracle、不用mock替代production evidence。
6. 交付只报告三个文件、命令结果、真实transaction evidence与未决项；维护者审查后更新状态。
