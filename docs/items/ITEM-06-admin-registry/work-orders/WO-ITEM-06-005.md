# WO-ITEM-06-005 技术任务书（frozen-use lease revision 2）

> 这是本 Work Order 的唯一开工入口。Revision 2 删除旧稿把 ITEM-04/10 dispatch fence、ITEM-12 Policy evaluator、ITEM-07 跨 kind aggregate 与不存在的 generic multi-row Host transaction当作反向前置的设计；本任务只交付 ITEM-06 自有的 same-kind immutable bundle 与一次 pre-dispatch frozen-use lease。Revision 2 correction 又把业务`commandFingerprint`与AtomicStore `commitFingerprint`分层，不改public/internal service API、state owner或三文件实现allowlist。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-06` / `ACT-ITEM-06-005` |
| Design anchor / revision | `admin-frozen-use-lease-v2` / `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Frozen design | Plan `1.0.0-rc.14`；Contract `1.0.0-rc.12`；Behavior `1.0.0-rc.13` |

**当前完成裁决：** 三文件实现已经完成 Terra 自测与 Grok 交叉验收。focused Vitest `16/16`、exact strict TypeScript 与 scoped diff-check 均通过；Grok 复验未发现 Blocker/P1，且未修改候选代码。bundle-first replay、dual fingerprint、same-kind two-pass、readBundle recovery、frozen-use linearization、三种 tombstone policy 与 attachment use lease 均已由行为测试驱动。因此本页为`ready/done`，并正式解除 `WO-ITEM-06-007` 的唯一执行前置。独立切片 [`WO-ITEM-06-005-A`](./WO-ITEM-06-005-A.md) 收口 ProductFunction 1+2 freeze 计划，不改本页 persist。独立切片 [`WO-ITEM-06-005-B`](./WO-ITEM-06-005-B.md) 经本页已有 `freeze()` persist 该 1+2 计划，不改本页 source。独立切片 [`WO-ITEM-06-005-C`](./WO-ITEM-06-005-C.md) 已验收声称 1+2 entries 对账，不改本页 source。本页状态不变。不得把 008 / 010 整页标 ready。

## 1. 功能与目标

为 concrete domain Admin service交付三个 internal capability：

1. `freeze`：把同一 owner、同一 registration kind 的 `1..64` 个 exact live refs/fingerprints冻结成一个 durable、immutable、revision-1 bundle。首次成功读取采用 canonical same-order two-pass；两遍 ref/valueDigest完全相同就证明存在一个所有资源同时为该组 facts 的重叠窗口。bundle随后写入现有 `AtomicStorePort` 单 row，不要求新增 multi-row Port。
2. `readBundle`：持有exact bundle ref/receipt digest/scope/context的domain recovery只读恢复原receipt，不deep-read AtomicStore或复制private codec。
3. `resolveForUse`：从 bundle 取一个 exact frozen snapshot，读取一次 current `AdminStoredRecord`并按 registration-fixed delete policy签发一次 process-local frozen-use lease；有 executable descriptor 时同时消费 WO-006 的 current-process attachment use lease。

用户可观察结果固定为：

- freeze 后 resource update：use始终返回 bundle 内旧 exact snapshot，不切换 latest；
- readBundle在restart/recovery只返回原receipt，resource/Clock/binding/attachment调用0；
- `preserve_frozen_snapshot` tombstone：新 use仍可取得旧 snapshot；
- `revoke_on_next_use` tombstone：tombstone read先线性化时新 use唯一返回 `RESOURCE_REVOKED`；
- `deny_while_referenced` tombstone：历史 bundle 不是 active reference，新 use返回 `RESOLUTION_DENIED`；
- use read先于 update/delete线性化时，已签发 frozen-use lease不被后续 mutation追溯撤销；这与 WO-006 已签发 attachment lease不被 detach追溯撤销一致；
- restart后 durable bundle仍可读取，但 callback registry为空；exact reattach前有descriptor的use为`ATTACHMENT_MISSING`；
- same idempotency key + same command、commit response loss的显式retry与 A→B→A 均返回原 bundle；same key + different command在resource/Clock/attachment binding前`IDEMPOTENCY_CONFLICT`；same command即使因各自accepted Clock reading不同生成不同bundle和Store commit fingerprint，也只返回durable winner。

## 2. 必要背景与系统边界

### 2.1 精确前置

| 前置 | 本任务消费的唯一事实 | 当前状态 |
|---|---|---|
| `WO-ITEM-02-001` | `kernel/sha256.ts` 唯一同步 SHA | `done/accepted` |
| `WO-ITEM-02-002-C/002-D/002-E` | accepted Clock reading validator；`ExactRef/OwnerScope`与 Runtime error唯一 kernel owner | `done/accepted` |
| `WO-ITEM-02-003` / `CTR-ITEM-02-003` | owner-bound AtomicStore get/commit、single-row CAS/idempotency、1 MiB canonical value、accepted `computeAtomicCommitFingerprint`与stable errors | `done/accepted` |
| `WO-ITEM-06-001` | 唯一 AdminError、exact-ref、immutable snapshot/deep-copy helpers | `done/accepted` |
| `WO-ITEM-06-002` | 唯一 `AdminStoredRecord<K,T> = live|tombstone` codec owner；bundle只嵌入其 canonical live bytes | `done/accepted` |
| `WO-ITEM-06-004` | registration-fixed delete policy与已验证 typed tombstone事实 | `done/accepted` |
| `WO-ITEM-06-006` | full executable descriptor、唯一 process-local registry与 attachment use lease | `done/accepted` |

`WO-ITEM-02-012`不是前置：本任务只消费已accepted injected `ClockPort`与`validateClockReading`。WO-003 query service不会返回 Store `valueDigest`/tombstone，因此本任务不把它伪装成source dependency；它只是现已通过的Item正常顺序门。

### 2.2 单一 owner

| Fact | 唯一 owner | 本任务行为 |
|---|---|---|
| current resource row与single-row CAS/idempotency | ITEM-02 AtomicStore / concrete domain adapter | 只按 accepted codec get/commit |
| resource definition、registrationVersion、delete policy、attachment binding | concrete domain registration | factory固定注入，不接受 method/public override |
| immutable frozen bundle row/codec/use algorithm | ITEM-06 `freeze-service.ts` | 本任务唯一生产 owner |
| create/update/delete terminal ledger | WO-002 | freeze/read/use不读写、不扩展该ledger |
| typed tombstone/reference transaction | WO-004 / domain owner | 本任务只读已提交 tombstone，不写 reference truth |
| callback slot与attachment use lease | WO-006 registry | bundle只保存descriptor；不复制callback |
| Policy/approval/Host capability/dispatch fence/effect receipt | ITEM-12 / ITEM-10 / ITEM-04 | downstream仍须各自执行；不是本任务前置或证据 |
| 跨 kind Agent/Function aggregate receipt | 对应 consumer Item | 组合多个bundle refs；不得把其跨 kind 原子性反推给本 service |

### 2.3 明确非目标

- 不实现 create/update/delete/query、reference graph、Policy evaluator、approval、Attempt/Effect reducer、dispatch fence、callback invocation、audit/event或public generic JSON registry。
- 不建第二 mutation ledger、latest cache、reference index、cursor、Map/mutex durability、multi-row Host Port或bundle外的idempotency index。
- 不让 App 提供 owner、delete policy、codec、Clock、attachment registry或 callback。session/operation refs与`capabilityContextDigest`都只是trusted internal equality binding，不验证Session授权，也不是Policy allow receipt或Host execution authority。
- 不声称 Memory/scripted tests证明SQLite、跨进程、Policy、dispatch或OS sandbox；本任务只证明 generic observable algorithm与现有 AtomicStore single-row Contract。

## 3. 架构位置与调用链

```text
concrete domain resolver/application service
→ createAdminFreezeService（Runtime owner + registration facts）
→ freeze(input)
   → bundle row first-read（idempotency replay/conflict）
   → canonical resource pass A → pass B
   → accepted Clock once
   → AtomicStore revision-1 immutable bundle row
→ concrete resolution receipt保存 bundleRef + receiptDigest

domain recovery / inspection
→ readBundle(bundle/scope/context/receiptDigest)
→ bundle row only → original immutable receipt

pre-dispatch consumer（尚未取得本次 use lease）
→ resolveForUse(bundle/scope/resource/context)
→ bundle row → current resource row（use linearization point）
→ preserve/revoke/deny + disabled decision
→ optional WO-006 resolveUseLease(full descriptor)
→ process-local FrozenResourceUseLease
→ downstream Policy/approval/dispatch owner继续自己的既有流程
```

`resolveForUse`返回成功即表示本次use已在current row read处线性化；后续delete/detach不追溯撤销该lease。consumer不得持久化、跨attempt缓存或在已有dispatch truth时重新resolve；这些是consumer Contract，不需要 ITEM-04/10 扩大 fence input来完成本Action。

## 4. 技术逻辑

下列surface只供SDK内部/concrete domain service使用，本WO不修改package export或API Report：

```ts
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
```

Import owner固定：identity/runtime error/Clock validator/SHA直接从kernel owner消费；Port/Clock/codec/envelope types从Host contract type-import；Store commit fingerprint从accepted AtomicStore source；AdminError/exact-ref/snapshot/stored-record/commands/attachment只从各自accepted sibling消费。不得import Host error compatibility re-export、WO-003 query实现或WO-004 delete service。

## 5. Contract

### CTR-ITEM-06-005

- **Surface：** SDK internal `createAdminFreezeService`与`AdminFreezeService.freeze/readBundle/resolveForUse`；不进入App-friendly package export或API Report。
- **输入 / 输出：** Runtime/concrete registration固定owner、kind、delete policy、stored-record codec、Clock与optional attachment binding/registry；closed exact scope/resources/context/key → immutable same-kind bundle receipt、只读recovery receipt或一次process-local frozen-use lease。
- **稳定错误：** `ADMIN_INPUT_INVALID`、`IDEMPOTENCY_CONFLICT`、`REF_STALE`、`RESOURCE_TOMBSTONED`、`FINGERPRINT_MISMATCH`、`RESOURCE_DISABLED`、`RESOURCE_REVOKED`、`RESOLUTION_DENIED`、`ATTACHMENT_MISSING`、`ATTACHMENT_MISMATCH`、`CONTRACT_MISMATCH`；ITEM-02 Store/Clock errors保持Runtime owner。
- **Mock / 消费方：** deterministic AtomicStore/Clock/codec/binding + accepted CTR-006 registry跑同一算法；concrete domain recovery/resolver及Agent/Function/Character/Model/Tool/Skill pre-dispatch composition消费，不声明Host/Policy/dispatch能力。
- **版本：** bundle/receipt/use schema `1`；scope/preimage/two-pass/read/use-linearization/delete-policy/attachment-binding变化为breaking Contract review。

### 5.1 Factory 与 method input

- factory options、optional attachment block、binding descriptor与三个method input都是plain closed own-enumerable data object；拒绝missing/extra/symbol/inherited/accessor/class/array/Proxy/coercion/explicit `undefined`。
- owner、kind、refs、stored-record codec与Clock沿用accepted validators。`storedRecordCodec.codecId` exact为`admin-stored-record-${resourceKind}`；version为positive safe integer。
- delete policy是factory固定三值。attachment `bindingVersion`为UTF-8 `1..64` bytes且exact匹配`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,63}$`；`descriptorFor`与registry `resolveUseLease`必须callable。
- resources数量`1..64`；kind必须等于factory kind；fingerprint与所有digest exact lowercase SHA。禁止duplicate exact ref和同一ID多个revision；按`id` UTF-16 code-unit、再revision numeric排序，receipt不保留caller顺序。
- sessionRef必需，operationRef只能与sessionRef同时存在；idempotency key为UTF-8 `1..256` bytes且exact匹配`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`。public/concrete facade不得暴露owner/policy/codec/Clock/binding/registry覆盖。

### 5.2 Durable state

唯一新durable fact是 AtomicStore row：

```text
owner = Runtime-derived OwnerScope
kind = "frozen-resource-bundle"
id = freezeKey
expectedRevision = 0
codecId = "admin-frozen-resource-bundle-" + resourceKind
codecVersion = storedRecordCodec.codecVersion
idempotencyKey = freezeKey
value = AdminFrozenBundleRecord schema 1
commitFingerprint = computeAtomicCommitFingerprint(exact no-control tuple above)
inputFingerprint = commitFingerprint
```

bundle row只创建revision1，永不update/delete/GC；retention若未来需要由scope owner另立Contract。bundle row不写WO-002 mutation ledger，且没有第二key index。`bundleRef` exact为`{kind:"frozen-resource-bundle",id:freezeKey,revision:1}`。

`commandFingerprint`是业务request/idempotency事实，在resource read/Clock前确定并保存于bundle receipt。`commitFingerprint`是Store-local fact，必须直接import `../../storage/atomic-store.js` 的accepted `computeAtomicCommitFingerprint`，并在完整bundle构造后对exact tuple `{owner,kind:"frozen-resource-bundle",id:freezeKey,expectedRevision:0,value:bundleRecord,codec:bundleCodec}`计算；tuple无lease、无`idempotencyKey`、无caller-supplied fingerprint。helper会用bundle codec计算canonical `valueDigest`，再按accepted CTR-ITEM-02-003 owner/kind/id/revision/codec/valueDigest/null-lease preimage生成fingerprint，不得在ITEM-06复制算法。

bundle `get` envelope必须满足ref exact=`bundleRef`、ownerDigest exact=`ownerNamespaceDigest`、codecVersion exact=`storedRecordCodec.codecVersion`、valueDigest=`SHA256(bundleBytes)`；record header的owner/kind/stored-record codec ID/version/optional attachment binding version必须与factory exact。commit receipt必须满足同一ref、previousRevision=`0`、revision=`1`、inputFingerprint=`commitFingerprint`、同一non-null valueDigest且无leaseFence。resource `get` envelope的ownerDigest必须匹配factory owner，codecVersion必须匹配injected stored-record codec，decoded snapshot/tombstone ref必须与envelope ref cross-link；违反这些Host/codec不可能关系为ITEM-02 `STORAGE_CORRUPT`，不降级成stale或not-found。

bundle codec用accepted stored-record codec把每个snapshot编码为`AdminStoredRecord.live` canonical bytes；不声明第二snapshot/stored-record codec。full encoded bundle必须在AtomicStore 1,048,576-byte上限内；超限在commit前`CONTRACT_MISMATCH`，无partial row。

指纹关系必须无环：`request → commandFingerprint`，`commandFingerprint + snapshots/descriptors + Clock → receiptPreimage/bundleBytes/valueDigest`，`complete bundle Store tuple → commitFingerprint`。`commitFingerprint`、Store receipt/ledger不得进入`AdminFrozenBundleRecord`、`FrozenResourceReceipt`、receipt preimage或bundle bytes；`commandFingerprint`不得包含Clock、snapshot、bundle/value digest或`commitFingerprint`。

## 6. 行为与边界

### 6.1 Canonical bytes 与 digest

`FRAME(bytes)`为4-byte unsigned big-endian length + exact bytes；`EMPTY`为zero-length bytes；SHA只调用accepted `sha256Digest`。bundle header/key只使用`deriveOwnerNamespaceDigest`；raw owner不另行复制到header/error/log。embedded canonical live record仍保留accepted `AdminSnapshot.owner`，decoder必须验证它与factory owner exact一致。

```text
scopeBytes = UTF8("prologue-admin-freeze-scope-v1\0")
  || FRAME(canonicalExactRefBytes(sessionRef, "session"))
  || FRAME(operationRef ? canonicalExactRefBytes(operationRef, "operation") : EMPTY)

requestEntryBytes = UTF8("prologue-admin-freeze-request-entry-v1\0")
  || FRAME(canonicalExactRefBytes(ref, resourceKind))
  || FRAME(UTF8(expectedFingerprint))

attachmentBindingToken = attachment binding absent
  ? UTF8("absent")
  : UTF8("present:" + attachmentBindingVersion)

freezeKey = SHA256(
  UTF8("prologue-admin-freeze-key-v1\0")
  || FRAME(UTF8(ownerNamespaceDigest))
  || FRAME(UTF8(resourceKind))
  || FRAME(UTF8(idempotencyKey))
)

commandFingerprint = SHA256(
  UTF8("prologue-admin-freeze-command-v1\0")
  || FRAME(UTF8(ownerNamespaceDigest))
  || FRAME(scopeBytes)
  || FRAME(UTF8(resourceKind))
  || FRAME(UTF8(storedRecordCodec.codecId))
  || FRAME(UTF8(base10CodecVersion))
  || FRAME(UTF8(deletePolicy))
  || FRAME(attachmentBindingToken)
  || FRAME(UTF8(capabilityContextDigest))
  || FRAME(requestEntryBytes[0]) ... FRAME(requestEntryBytes[n-1])
  || FRAME(UTF8(idempotencyKey))
)

frozenAttachmentBytes = descriptor absent ? EMPTY :
  UTF8("prologue-admin-frozen-attachment-v1\0")
  || FRAME(canonicalExactRefBytes(descriptor.ref, resourceKind))
  || FRAME(UTF8(descriptor.key))
  || FRAME(UTF8(descriptor.version))
  || FRAME(UTF8(descriptor.fingerprint))

frozenEntryBytes = UTF8("prologue-admin-frozen-entry-v1\0")
  || FRAME(storedLiveRecordBytes)
  || FRAME(UTF8(deletePolicy))
  || FRAME(frozenAttachmentBytes)

receiptPreimage = UTF8("prologue-admin-frozen-bundle-receipt-v1\0")
  || FRAME(UTF8(freezeKey))
  || FRAME(UTF8(commandFingerprint))
  || FRAME(scopeBytes)
  || FRAME(UTF8(resourceKind))
  || FRAME(UTF8(capabilityContextDigest))
  || FRAME(UTF8(base10WallTimeMs))
  || FRAME(UTF8(base10MonotonicMs))
  || FRAME(UTF8(clockFingerprint))
  || FRAME(frozenEntryBytes[0]) ... FRAME(frozenEntryBytes[n-1])

receiptDigest = SHA256(receiptPreimage)

bundleBytes = UTF8("prologue-admin-frozen-bundle-record-v1\0")
  || FRAME(UTF8(ownerNamespaceDigest))
  || FRAME(UTF8(resourceKind))
  || FRAME(UTF8(storedRecordCodec.codecId))
  || FRAME(UTF8(base10CodecVersion))
  || FRAME(attachmentBindingToken)
  || FRAME(receiptPreimage)
  || FRAME(UTF8(receiptDigest))

bundleValueDigest = SHA256(bundleBytes)

bundleCommitBase = exact {
  owner: Runtime-derived OwnerScope,
  kind: "frozen-resource-bundle",
  id: freezeKey,
  expectedRevision: 0,
  value: AdminFrozenBundleRecord schema 1,
  codec: private bundleCodec
}

commitFingerprint = computeAtomicCommitFingerprint(bundleCommitBase)

useDigest = SHA256(
  UTF8("prologue-admin-frozen-use-lease-v1\0")
  || FRAME(canonicalExactRefBytes(bundleRef, "frozen-resource-bundle"))
  || FRAME(UTF8(receiptDigest))
  || FRAME(canonicalExactRefBytes(resourceRef, resourceKind))
  || FRAME(UTF8(snapshot.fingerprint))
  || FRAME(canonicalExactRefBytes(observedRecord.ref, resourceKind))
  || FRAME(UTF8(observedRecord.valueDigest))
  || FRAME(UTF8(observedRecord.recordType))
  || FRAME(UTF8(capabilityContextDigest))
  || FRAME(attachment ? UTF8(attachment.leaseDigest) : EMPTY)
)
```

bundle decoder必须复验prefix/frame count、header owner/kind/codec/binding、scope/Clock/refs/order/policy/descriptors/stored live record、command/receipt digests与canonical re-encode。unknown/trailing/alternate bytes、tombstone entry、cross-link或self-field drift为ITEM-02 `STORAGE_CORRUPT`。

`bundleCommitBase`只是交给accepted helper的no-control object；Store实际commit只在其后additive加`idempotencyKey: freezeKey`与`inputFingerprint: commitFingerprint`。fixture/test必须以literal `expectedBundleValueDigest`与`expectedCommitFingerprint`交叉验证helper输入/输出，不调用production helper生成expected。

### 6.2 固定控制顺序

#### 6.2.1 Freeze

1. closed-validate/copy/canonical-sort factory与input；失败`ADMIN_INPUT_INVALID`，Store/Clock/binding调用0。
2. 计算freezeKey/业务command fingerprint，先读bundle row。existing same fingerprint返回原byte-equivalent receipt；different fingerprint=`IDEMPOTENCY_CONFLICT`；resource/Clock/binding/commit-fingerprint-helper/Store commit调用0。
3. pass A按canonical order逐个`store.get` current resource：先验证owner/codec/envelope/record cross-link；不可能关系=`STORAGE_CORRUPT`。null或current live ref不同=`REF_STALE`；tombstone=`RESOURCE_TOMBSTONED`；fingerprint不同=`FINGERPRINT_MISMATCH`；live disabled=`RESOURCE_DISABLED`；exact active保存snapshot、envelope ref/valueDigest与canonical live bytes。
4. 有attachment binding时，对每个snapshot连续调用`descriptorFor`两次；每次立即closed copy。两次必须同为null或full descriptor byte-equivalent，且descriptor ref exact等于snapshot ref；否则`CONTRACT_MISMATCH`。freeze不resolve callback。
5. pass B以同一order再次逐row读取。每个 envelope ref/valueDigest/recordType/snapshot fingerprint必须与pass A exact；任一缺失、tombstone或变化统一`REF_STALE`，bundle/Clock写0。两遍同序读取的全部稳定区间在 pass A last read 与 pass B first read之间相交，因此该组snapshot存在同一可线性化窗口。
6. Clock恰好一次并交给accepted reading validator；构造完整bundle/receipt/value并确认`issuedAtMs === clockReading.wallTimeMs`。`commandFingerprint`已在receipt内，但bundle/receipt/preimage都不得有`commitFingerprint`或Store receipt字段。
7. 构造第5.2/6.1节exact `bundleCommitBase`，恰好一次调用accepted `computeAtomicCommitFingerprint`得到`commitFingerprint`；以expectedRevision0、idempotencyKey=freezeKey、inputFingerprint=commitFingerprint提交唯一bundle row，并复验Store receipt的ref、`0/1`、`inputFingerprint=commitFingerprint`、`valueDigest=bundleValueDigest`与leaseFence absent。helper或private bundle codec在此无法产生exact tuple为`CONTRACT_MISMATCH`，Store commit 0。concurrent commit在该exact site返回结构有效`REVISION_CONFLICT|IDEMPOTENCY_CONFLICT`时只重读bundle winner恰好一次：winner业务`commandFingerprint`相同即返回winner original，即使败者候选bundle/value/`commitFingerprint`不同；不同才返回Admin `IDEMPOTENCY_CONFLICT`；winner缺失/畸形为`STORAGE_CORRUPT`。
8. after-commit response loss保持该Runtime error，当次不自动重读或发第二次commit。caller显式same-input retry从步骤2进行bundle-first inspection；row已存在则返回原winner，resource/Clock/binding/helper/commit调用0；row absent才跑完整新attempt。新attempt若与迟到旧commit产生Store conflict，只按步骤7 winner业务fingerprint裁决。A→B→A按各自freezeKey读取各自row。

#### 6.2.2 Read bundle

1. closed-validate bundle ref revision1、expected digest与scope/context，读取bundle row恰好一次并按5.2/6节完整复验。
2. row absent、scope/context不等=`RESOLUTION_DENIED`；只有owner/scope/context exact后expected receipt digest不等才=`FINGERPRINT_MISMATCH`。resource/current row/Clock/binding/attachment调用0。
3. 返回bundle内原detached/deep-frozen receipt；不重新签发receipt、不改issuedAt、不读latest。该seam只供持有bundle fact的domain recovery/inspection，避免consumer deep-read AtomicStore/private codec。

#### 6.2.3 Resolve for use

1. closed-validate bundle/receipt/scope/resource/context；以7.2相同private read path读取bundle恰好一次。absent、foreign-shaped absent、scope或resource membership不匹配=`RESOLUTION_DENIED`；只有scope/member exact后expected receipt digest不符=`FINGERPRINT_MISMATCH`。
2. capability context必须与bundle exact相等；不等=`RESOLUTION_DENIED`，current resource/attachment调用0。这里仅做 frozen context binding，不求值Policy。
3. current resource row恰好读取一次；该read是本次use的线性化点。null、owner/kind/id/ref/valueDigest/cross-link不可能关系为`STORAGE_CORRUPT`；frozen snapshot永远来自bundle。
4. current live可为同ID更高revision；state active继续old snapshot，disabled=`RESOURCE_DISABLED`。比frozen revision更低，或same revision的snapshot fingerprint/valueDigest不等于bundle内canonical live bytes digest，均=`STORAGE_CORRUPT`。
5. current tombstone必须同kind/id、previous revision不小于frozen revision且policy与bundle一致。preserve继续；revoke=`RESOURCE_REVOKED`；deny=`RESOLUTION_DENIED`。
6. entry有descriptor时调用同一Runtime唯一registry `resolveUseLease`恰好一次；missing/mismatch原样保持。无descriptor时registry调用0。
7. 返回detached/frozen `FrozenResourceUseLease`。callback只存在optional attachment lease，绝不进入bundle/use digest/error/log。use lease签发后current mutation或detach不追溯撤销；新use必须重新走本顺序。

### 6.3 Error、并发、恢复与安全

| 触发 | 稳定结果 | 状态 / 调用 |
|---|---|---|
| malformed/authority override/duplicate resource | `ADMIN_INPUT_INVALID` | 所有I/O 0 |
| existing same freeze identity、different business command | `IDEMPOTENCY_CONFLICT` | resource/Clock/binding/helper/commit 0；原bundle不变 |
| concurrent same business command、different bundle/Store fingerprint | winner original receipt | loser只在Store conflict后winner get一次；候选value不重放、不误报Admin conflict |
| after-commit response loss | 当次Runtime error；explicit retry返回winner original receipt | 当次automatic reread/second commit 0；retry只bundle-first get一次，resource/Clock/binding/helper/commit 0 |
| freeze first pass absent/stale/tombstone/fingerprint/disabled | `REF_STALE` / `RESOURCE_TOMBSTONED` / `FINGERPRINT_MISMATCH` / `RESOURCE_DISABLED` | bundle/Clock 0 |
| pass B任一row变化 | `REF_STALE` | bundle/Clock 0；不重试第三遍 |
| bundle absent/scope/resource/context mismatch | `RESOLUTION_DENIED` | fail closed；不泄漏owner/其他entry |
| readBundle exact bundle fact | original frozen receipt | current resource/Clock/binding/attachment调用0；无新durable fact |
| current revoke/deny tombstone | `RESOURCE_REVOKED` / `RESOLUTION_DENIED` | attachment 0 |
| current live disabled | `RESOURCE_DISABLED` | attachment 0 |
| attachment missing/mismatch | `ATTACHMENT_MISSING` / `ATTACHMENT_MISMATCH` | bundle/current row不改；不silent reattach |
| codec/binder/result/cross-link违约 | `CONTRACT_MISMATCH`或ITEM-02 `STORAGE_CORRUPT` | 不发布partial bundle/lease |
| Store/Clock accepted failure | 保持 kernel Runtime error policy；transport/unknown按调用点安全归一 | 不包装为Admin业务success，不猜commit |

所有catch只按own enumerable data descriptors读取closed safe projection，再交给kernel唯一Runtime/Admin error factory重建；禁止`instanceof`、constructor/name/message duck typing或透传raw cause。只有bundle-row commit site结构有效的Runtime `REVISION_CONFLICT|IDEMPOTENCY_CONFLICT`允许在当次调用进入winner reread；同码来自bundle/resource get、Clock、codec或binding时不得洗成idempotency结果。commit transport/response loss不触发当次winner read或automatic replay，保持Runtime owner；只有caller后续显式same-input invocation才按步骤2进行inspection。CTR-006 `resolveUseLease`只透传accepted `ATTACHMENT_MISSING|ATTACHMENT_MISMATCH`；其余throw/code在已验证descriptor下都是`CONTRACT_MISMATCH`。

Concurrency唯一结果：

- freeze vs update/delete：两遍内mutation→freeze `REF_STALE`；两遍之后mutation→freeze先在线性化窗口成功并保存old snapshot；无mixed set。
- two same-key freeze：一个bundle row winner。same command的两个candidate可因各自accepted Clock reading不同而有不同bundle value/Store fingerprint，loser观察Store conflict后以winner内业务fingerprint返回同winner receipt；different command才有一个Admin `IDEMPOTENCY_CONFLICT`。
- use vs update/delete：current read先→use lease有效且old snapshot不变；mutation先→read current winner并按live/tombstone matrix；没有dispatch-fence反向依赖。
- use vs detach：WO-006 resolve先→held attachment lease有效；detach先→missing/mismatch。
- crash before bundle commit无bundle；commit outcome unknown用same key读取；bundle committed后不可覆盖。use lease是process-local，crash后丢失并重新resolve；下游已dispatch truth仍由其receipt/reconciliation owner处理。
- API故意不接收`AbortSignal`、deadline或hidden timeout。caller在调用前取消则不得调用service；调用中的outer取消/超时不推断Store outcome，freeze只允许same input/key bundle-first retry。被放弃的resolve结果不执行callback、不写durable fact；至多已消费一个CTR-006 process-local lease sequence，后续use仍重新resolve。

所有bundle/receipt/entry/snapshot/descriptor/observed record/use metadata copied/deep-frozen；非空`Uint8Array`逐seam detached copy，不声称物理freeze。definition body与owner只存在于owner-scoped durable typed snapshot及internal lease，不进入error/log/summary；callback、raw cause、cursor、secret、auth metadata、绝对路径永不进入bundle或use metadata、error或log。

## 7. 验收

### 7.1 文件范围

#### 允许修改（恰好三个文件）

- `packages/sdk/src/kernel/admin/freeze-service.ts` (`create_or_modify`)
- `packages/sdk/test/fixtures/item-06/freeze-races-v1.json` (`create_or_modify`)
- `packages/sdk/test/item-06/freeze-service.test.ts` (`create_or_modify`)

#### 永久禁止修改

- WO-001/002/003/004/006 predecessor source与tests；缺seam时停止，不偷改。
- ITEM-02/03/04/07/10/12、domain registration/repository、Rust/Tauri/Host adapter、package export/API report与任何其他docs。
- 第二SHA/AdminError/ExactRef/OwnerScope/Clock/stored-record/mutation ledger/attachment registry；multi-row Port、Map/mutex durability、Date/random/path、latest lookup、callback persistence/invocation。
- spec/evidence/artifact/result/checksum/full-tree snapshot、模型/Runtime gating或额外fixture。

### 7.2 Closed fixture 与 focused cases

`FX-ITEM-06-004`路径固定为`packages/sdk/test/fixtures/item-06/freeze-races-v1.json`，是 hand-authored project-owned JSON。top-level own key顺序恰好：

```ts
interface FreezeCallCountsV1 {
  readonly bundleFirstGet: number;
  readonly resourceGet: number;
  readonly descriptorFor: number;
  readonly clockNow: number;
  readonly commitFingerprint: number;
  readonly bundleCommit: number;
  readonly winnerGet: number;
}

type FreezeStoreAttemptV1 =
  | Readonly<{
      phase: "candidate";
      candidateId: "candidate-a" | "candidate-b";
      expectedCommandFingerprint: AdminFreezeDigest;
      expectedReceiptDigest: AdminFreezeDigest;
      expectedBundleValueDigest: AdminFreezeDigest;
      expectedCommitFingerprint: AdminFreezeDigest;
      expectedStoreResult: "COMMITTED" | "IDEMPOTENCY_CONFLICT" |
        "RECEIPT_LOST";
      expectedServiceResult: "WINNER_RECEIPT" | "IDEMPOTENCY_CONFLICT" |
        "HOST_TRANSPORT_UNAVAILABLE";
      expectedCalls: FreezeCallCountsV1;
    }>
  | Readonly<{
      phase: "explicit-retry";
      expectedStoreResult: "NOT_CALLED";
      expectedServiceResult: "WINNER_RECEIPT";
      expectedCalls: FreezeCallCountsV1;
    }>;

interface FreezeRacesFixtureV1 {
  readonly schemaVersion: 1;
  readonly kind: "synthetic-resource";
  readonly bundleCases: readonly Readonly<{
    caseId: string;
    scope: "session" | "operation";
    resourceRevisions: readonly number[];
    expectedFingerprints: readonly AdminFreezeDigest[];
    capabilityContextDigest: AdminFreezeDigest;
    attachment: "none" | "exact";
    expectedFreezeKey: AdminFreezeDigest;
    expectedCommandFingerprint: AdminFreezeDigest;
    expectedReceiptDigest: AdminFreezeDigest;
    expectedBundleValueDigest: AdminFreezeDigest;
    expectedCommitFingerprint: AdminFreezeDigest;
    expectedBundleHex: string;
    expectedFirstCalls: FreezeCallCountsV1;
    expectedExistingReplayCalls: FreezeCallCountsV1;
  }>[];
  readonly storeCases: readonly Readonly<{
    caseId: string;
    scenario: "same-command-different-bundle" |
      "different-command-same-key" | "after-commit-response-loss";
    attempts: readonly FreezeStoreAttemptV1[];
  }>[];
  readonly useCases: readonly Readonly<{
    caseId: string;
    current: "live-same" | "live-newer" | "live-disabled" |
      "tombstone-preserve" | "tombstone-revoke" | "tombstone-deny";
    capability: "same" | "different";
    attachment: "none" | "attached" | "missing" | "mismatch";
    expected: "READY" | "RESOURCE_DISABLED" | "RESOURCE_REVOKED" |
      "RESOLUTION_DENIED" | "ATTACHMENT_MISSING" | "ATTACHMENT_MISMATCH";
    expectedUseDigest?: AdminFreezeDigest;
  }>[];
  readonly raceCases: readonly Readonly<{
    caseId: string;
    race: "freeze-vs-update" | "freeze-vs-delete" |
      "use-vs-update" | "use-vs-delete" | "attachment-detach-vs-use";
    winner: "freeze" | "mutation" | "use" | "detach";
    expectedFreeze: "SUCCESS" | "REF_STALE";
    expectedUse: "READY" | "RESOURCE_REVOKED" | "ATTACHMENT_MISSING";
  }>[];
  readonly invalidCases: readonly Readonly<{
    caseId: string;
    variant: "scope-missing" | "operation-without-session" | "duplicate-ref" |
      "mixed-revision-same-id" | "digest-shape" | "same-key-different-command" |
      "pass-b-ref-drift" | "pass-b-value-digest-drift" | "bundle-cross-link" |
      "receipt-digest-mismatch" | "policy-drift" | "binding-nondeterministic" |
      "bundle-oversize" | "private-marker";
    expectedCode: "ADMIN_INPUT_INVALID" | "IDEMPOTENCY_CONFLICT" |
      "REF_STALE" | "FINGERPRINT_MISMATCH" | "CONTRACT_MISMATCH" |
      "STORAGE_CORRUPT";
  }>[];
}
```

`FreezeCallCountsV1`的七个key顺序如上，每个值是nonnegative safe integer，并按单个service invocation计数：`bundleFirstGet`是步骤2的初始inspection，`winnerGet`只是步骤7 Store structured conflict后的一次读，二者不得混合。`commitFingerprint`是accepted helper的逻辑调用次数；test以captured Store input与literal fingerprint证明它，不注入或复制第二helper。first freeze固定`bundleFirstGet=1/resourceGet=2*n/descriptorFor=attachment ? 2*n : 0/clockNow=1/commitFingerprint=1/bundleCommit=1/winnerGet=0`；existing replay固定`1/0/0/0/0/0/0`。

fixture至少覆盖1/64资源、canonical order、session/session+operation、same/different/A→B→A、两个read pass、三个policy、live newer/disabled、full descriptor/restart、五类race，以及三个exact Store cases：（1）same business command + different bundle value/commit fingerprint时Store loser conflict但两个service result同为winner receipt；（2）different business command + same key时一winner/一Admin conflict；（3）after-commit response loss的candidate返回`HOST_TRANSPORT_UNAVAILABLE`且winnerGet/automatic second commit为0，explicit retry只有bundleFirstGet=1并返回winner。每个candidate必须携带literal command/receipt/bundle-value/commit fingerprints；前两个case还必须显式断言same-command的command fingerprint相同而value/commit fingerprint不同，different-command的command fingerprint不同。literal digest/hex由作者以test-only Node crypto离线计算后写入；candidate test不得调用production encoder/digest/helper或更新模式生成expected。fixture无产品entity、owner credential、callback、secret、prompt、path或真实Host token。

Focused test固定16个top-level case：

| Case | 必须观察到 |
|---|---|
| `CASE-01` | 1/64 active resources exact freeze；canonical order与literal bundle hex/value digest/business command fingerprint/Store commit fingerprint；commit receipt只回显Store fingerprint |
| `CASE-02` | closed input/scope/digest/key/duplicate validation，I/O 0 |
| `CASE-03` | first pass stale/tombstone/fingerprint/disabled唯一error |
| `CASE-04` | pass A/B overlap proof；drift统一REF_STALE，无第三遍 |
| `CASE-05` | deterministic optional descriptor binding；freeze不resolve callback |
| `CASE-06` | same/different key与A→B→A；bundle-first replay/readBundle recovery的literal per-invocation call counts，existing replay的helper/commit为0 |
| `CASE-07` | concurrent same-key same-command/different-bundle的Store conflict→winner receipt；different command→Admin conflict；after-commit response loss当次无auto replay、explicit retry只inspection |
| `CASE-08` | live same/newer use返回old snapshot与current observation |
| `CASE-09` | preserve/revoke/deny tombstone exact matrix |
| `CASE-10` | capability mismatch在current row前deny；不冒充Policy proof |
| `CASE-11` | attachment attached/missing/mismatch/restart与callback redaction |
| `CASE-12` | freeze-vs-mutation与use-vs-mutation唯一linearization |
| `CASE-13` | use-vs-detach沿用WO-006已签发lease语义 |
| `CASE-14` | bundle codec roundtrip/cross-link/1 MiB bound/typed-array detach；commit fingerprint/Store receipt不回填bundle、fingerprint DAG无环 |
| `CASE-15` | Store/Clock/codec/binder/helper hostile error安全归一、receipt input/value digest mismatch fail closed、无partial fact |
| `CASE-16` | source scan直接import/call accepted helper且无本地Atomic fingerprint copy、第二owner/latest/Map/multi-row Port/dispatch或Policy实现 |

### 7.3 Direct validation 与 Definition of Done

全部`cwd=/Users/yijunwang/code/prologue`、network off、expected exit0；使用已安装Node/Vitest/TypeScript direct argv，不经package manager、package script或wrapper。

Focused Vitest，timeout 180s：

```text
["node","node_modules/vitest/vitest.mjs","run","--no-cache",
 "packages/sdk/test/item-06/freeze-service.test.ts"]
```

Exact strict TypeScript，timeout 120s：

```text
["node","node_modules/typescript/bin/tsc",
 "--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess",
 "--exactOptionalPropertyTypes","--useUnknownInCatchVariables",
 "--verbatimModuleSyntax","--isolatedModules","--noEmitOnError",
 "--forceConsistentCasingInFileNames","--skipLibCheck","false",
 "--target","ES2024","--module","NodeNext","--moduleResolution","NodeNext",
 "--lib","ES2024,DOM,DOM.Iterable","--types","node,vitest","--resolveJsonModule",
 "packages/sdk/src/kernel/admin/freeze-service.ts",
 "packages/sdk/test/item-06/freeze-service.test.ts"]
```

当前仓库无配置好的lint script；本WO不新增依赖。

- [x] `DOD-01` WO-003/004已`done/accepted`，恰好三个allowlist文件修改。
- [x] `DOD-02` exact API/import owner/closed validation与fixture schema一致；无public/export/domain/Host改动。
- [x] `DOD-03` bundle-first业务identity、two-pass overlap、single-row immutable bundle、business/Store dual fingerprints、same-command/different-bundle Store conflict、same/different/A→B→A与after-commit response-loss explicit retry通过。
- [x] `DOD-04` readBundle exact recovery、live/update与三tombstone policy、use-read linearization、capability context equality与attachment/restart通过。
- [x] `DOD-05` owner只存在于owner-scoped typed snapshot且cross-link exact；callback保持opaque且不被复制/冻结/codec/digest/log；其余metadata graph frozen、bytes detached，secret/path/raw cause不进入bundle/use metadata、error/log。
- [x] `DOD-06` focused 16/16与strict tsc均exit0；无skip/todo/only、dynamic expected或Mock Host claim。

## 8. 失败与恢复

- `WO-ITEM-06-003/004`现已accepted；若执行前其accepted source/status发生真实回退或漂移，零产品写入并报告该唯一predecessor blocker。
- validation/first/second pass失败无bundle；complete bundle前不得计算Store fingerprint。bundle commit outcome unknown保持Runtime failure，当次无automatic reread/second commit；只允许caller以same input/key显式重进并bundle-first读取。row absent时新attempt从新的complete bundle经accepted helper产生自己Store fingerprint；若与迟到旧commit冲突，只以durable winner内业务fingerprint裁决，不猜success。
- committed bundle immutable。use lease只在当前process/call有效；crash后重新resolve，已有downstream dispatch truth只走其existing receipt/reconciliation，不自动execute。
- 若实现需要改变API/preimage/state/error/allowlist、增加multi-row Port/second ledger、或修改predecessor/其他Item，停止并先回到ITEM-06设计review。
- rollback只限三个allowlist文件，不覆盖用户或并行任务改动。

## 9. 开工顺序

1. 已确认 WO-003/004 source `done/accepted`，本页与Item README均已投影为`ready/done/accepted`。
2. 实现closed input/bundle codec与bundle-first replay，再实现two-pass freeze/readBundle；complete bundle后直接调accepted helper构造Store fingerprint，最后实现use-policy/attachment lease。
3. 只写三个allowlist文件，运行两条direct gate；失败不删case、不动态重算expected、不扩大范围。
4. handoff只报告三个文件、16/16 case、两条命令结果和真实未决项；不生成checksum/evidence/artifact/full-tree snapshot，不报告模型或reasoning门。
