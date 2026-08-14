# WO-ITEM-06-002 技术任务书

> 这是本 Work Order 的唯一开工入口。执行者只需读取本文件和下文列出的 accepted 前置产物；不得从 WO-003/004、未来领域实现或聊天记录补猜 ledger、stored-record 或 delete 语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-06` / `ACT-ITEM-06-002` |
| Design anchor / revision | `admin-mutation-ledger-current-owner-v3` / `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Frozen design | Plan `1.0.0-rc.11`；Contract `1.0.0-rc.9`；Behavior `1.0.0-rc.10` |

**Revision 3 已实现并验收为`ready/done`。** 五文件 allowlist 的 shared mutation ledger、typed stored-record与create/update service已完成；focused 17/17、strict TypeScript和scoped diff-check通过。独立 Grok 复审进一步确认prepared-CAS-loser rejection会canonical finalize为`rejected-r2`，且CASE-10真实驱动CAS-02与CONC-02 resource conflict路径。执行状态据此更新为`done`。

**Accepted-source correction boundary：** revision 3 的create=`active`、update=保留current state只覆盖旧generic默认，不能满足阶段化domain从完整next definition切换`active↔disabled`。该兼容seam由独立[`WO-ITEM-06-002-A`](./WO-ITEM-06-002-A.md)拥有：只增量修改`mutation-service.ts`与原focused test，增加optional registration-fixed closed state projection；本页五文件实现史、command/ledger/stored-record schema和`FX-ITEM-06-001` literal bytes不被追改。任何需要动态state的registration必须等待002-A source accepted并显式注入，不能把state放进App command或另建writer。

## 1. 功能与目标

交付 ITEM-06 唯一的 mutation 底座，供 create、update 和后续 delete 共用：

- 一套 canonical command identity，`commandKind` exact 为 `create | update | delete`；
- 一套 durable mutation ledger，长期保存每个 command 的 prepared intent 与原 terminal receipt/error，支持 A→B→A 重放；
- 一个唯一 `AdminStoredRecord<K,T> = live | tombstone` typed codec owner，使业务 tombstone 是可读、可校验的 union value，而不是 AtomicStore 不可读的 `null`；
- typed create/update service：只把 live union record 写入 resource row，使用 CAS、首次 Clock reading 与 exact Store receipt proof；
- delete 在本任务只获得 canonical command、shared ledger、stored-record 和 terminal receipt seam；policy、tombstone构造、reference guard与delete orchestration由 WO-ITEM-06-004 实现，不能在本任务补猜。

用户可观察结果：create/update并发不丢写；同一command在response loss、重启或后续revision变化后仍返回原结果；tombstone不能被create/update静默复活；delete未来接入时不会建立第二ledger或receipt cache。

## 2. 必要背景与系统边界

### 精确前置

| 前置 | Accepted source | 本任务只消费的事实 |
|---|---|---|
| `WO-ITEM-02-001` | `packages/sdk/src/kernel/sha256.ts` | 全SDK唯一同步browser-safe `sha256Digest` |
| `WO-ITEM-02-002` | `packages/sdk/src/host/contract.ts` | 只拥有`AtomicStorePort`、`CanonicalStoreCodec`、`ClockPort`、`ClockReading`与Store command/receipt types；其identity aliases仅是compatibility re-export |
| `WO-ITEM-02-002-C` / CTR-ITEM-02-009 | `packages/sdk/src/kernel/clock.ts`、`packages/sdk/test/item-02/clock-validation.test.ts` | accepted `validateClockReading`与same-epoch continuity；本任务只需injected ClockPort及单次closed reading，不需要ACT-012 projection/VirtualClock |
| `WO-ITEM-02-002-D` | `packages/sdk/src/kernel/identity.ts` | `ExactRef<K>` / `OwnerScope`唯一declaration owner与`deriveOwnerNamespaceDigest` validation/canonical owner truth；Host不是新consumer import owner |
| `WO-ITEM-02-002-E` | `packages/sdk/src/kernel/runtime-error.ts` | `RuntimeHostError` types/policy/factory唯一implementation owner；`host/errors.ts`仅compatibility re-export |
| `WO-ITEM-02-003` / CTR-ITEM-02-003 | `packages/sdk/src/storage/atomic-store.ts` | typed get/commit、CAS、StoreCommit idempotency、`computeAtomicCommitFingerprint`与稳定Store错误 |
| `WO-ITEM-06-001` | `admin/errors.ts`、`exact-ref.ts`、`snapshot.ts` | 唯一AdminError factory、exact ref、canonical definition、immutable snapshot与deep-freeze规则 |
| CTR-ITEM-06-001/002/003；BEH-ITEM-06-004/005/006 | Item Contract `1.0.0-rc.9` / Behavior `1.0.0-rc.10` | shared ledger、stored-record、create/update/delete replay、literal durable bytes、resource-CAS-site mapping、closed safe-error projection与detached byte-copy边界 |

实际export、canonical bytes、error policy或版本任一不符时停止并进入contract review；不自创alias、shim或宽松分支。开工门只读取current path/export/signature与direct focused tests，不计算普通source SHA、不建立preimage gate、全树snapshot或独立evidence artifact。

### Owner

- ITEM-02唯一拥有SHA、shared identity types/owner canonicalization、RuntimeHostError、Host Port、AtomicStore与Clock；Kernel consumer直接依赖identity/runtime-error owner，不能经Host compatibility path laundering。
- WO-001唯一拥有AdminError、ExactRef validator、definition/snapshot canonicalization。
- 本任务唯一拥有command preimage、`AdminStoredRecord` outer codec、shared ledger codec/reducer、create/update编排与两类terminal receipt持久化机制。
- 各领域Item唯一拥有Definition/Patch validator、snapshot codec、typed payload fingerprint、changed-fields digest、registrationVersion、repository adapter与application service。
- WO-004唯一拥有delete capability/policy evaluator、tombstone codec、reference truth Port与delete service。

### 明确不做

- 不实现delete policy、tombstone fingerprint、reference count/index/transaction、query/cursor、freeze、attachment、public facade、domain registration或audit/event。
- 不把delete command交给App选择policy/capability/owner，不让App提供digest、Clock、ledger ID或phase key。
- 不公开generic repository、Store handle、`Record<string, unknown>`或JSON CRUD。
- 不把AtomicStore `value:null`当Admin tombstone，不物理purge，不实现recreate。
- 不声称MemoryHost/fault wrapper证明SQLite跨进程durability或真实reference transaction。

## 3. 架构位置与调用链

```text
App adapter
→ concrete domain facade
→ domain application Admin service
   ├─ Runtime-derived OwnerScope + registration-fixed kind/policy/version
   ├─ domain typed validation/canonicalization
   └─ createAdminMutationService
→ commands.ts：canonical command / ledger ID / phase key
→ mutation-service.ts：shared ledger first → typed prepare → resource CAS → ledger finalize
→ stored-record.ts：live|tombstone outer codec（Host value opaque）
→ ITEM-02 AtomicStorePort / ClockPort
→ frozen AdminMutationReceipt
```

WO-004后续调用同一个`AdminMutationLedger.execute`，流程为`ledger first → prepared tombstone+guard → guarded commit → same ledger finalize → AdminDeleteReceipt`。

| 文件 | 唯一职责 | 副作用 |
|---|---|---|
| `packages/sdk/src/kernel/admin/commands.ts` | command types、closed validation、target/payload/command/ledger/phase exact digest | pure；只调用accepted SHA/exact-ref helper |
| `packages/sdk/src/kernel/admin/stored-record.ts` | `AdminTombstone`结构类型、`AdminStoredRecord` union、唯一outer `CanonicalStoreCodec` | pure codec；不构造policy/tombstone，不读Store |
| `packages/sdk/src/kernel/admin/mutation-service.ts` | shared ledger codec/reducer/execute；create/update phase与receipt | I/O仅injected Store/Clock；无domain repository之外的writer |
| `packages/sdk/test/fixtures/item-06/mutation-model-v1.json` | exact command/stored-record/ledger/crash/concurrency oracle | project-owned synthetic facts |
| `packages/sdk/test/item-06/mutation-service.test.ts` | focused model/contract test与call-boundary fault wrapper | 不修改生产状态机，不冒充real Host proof |

## 4. 技术逻辑

### 4.1 必须实现的 internal surface

这些类型/函数只供SDK内部消费，本WO不改package export。

```ts
// commands.ts
export type AdminMutationDigest = `sha256:${string}`;
export type AdminMutationCommandKind = "create" | "update" | "delete";
export type DeletePolicy =
  | "preserve_frozen_snapshot"
  | "revoke_on_next_use"
  | "deny_while_referenced";
export type AdminDeleteCapability = "enabled" | "disabled";

export interface CanonicalAdminCreateCommand<K extends string, T> {
  readonly commandKind: "create";
  readonly owner: OwnerScope;
  readonly resourceKind: K;
  readonly resourceId: string;
  readonly expectedRevision: 0;
  readonly definition: CanonicalAdminDefinition<K, T>;
  readonly typedPayloadFingerprint: AdminMutationDigest;
  readonly changedFieldsDigest: AdminMutationDigest;
  readonly deletePolicy: DeletePolicy;
  readonly idempotencyKey: string;
  readonly commandFingerprint: AdminMutationDigest;
  readonly ledgerId: AdminMutationDigest;
  readonly resourcePhaseKey: AdminMutationDigest;
}

export interface CanonicalAdminUpdateCommand<K extends string> {
  readonly commandKind: "update";
  readonly owner: OwnerScope;
  readonly resourceKind: K;
  readonly ref: ExactRef<K>;
  readonly expectedRevision: number;
  readonly typedPayloadFingerprint: AdminMutationDigest;
  readonly changedFieldsDigest: AdminMutationDigest;
  readonly deletePolicy: DeletePolicy;
  readonly idempotencyKey: string;
  readonly commandFingerprint: AdminMutationDigest;
  readonly ledgerId: AdminMutationDigest;
  readonly resourcePhaseKey: AdminMutationDigest;
}

export interface CanonicalAdminDeleteCommand<K extends string> {
  readonly commandKind: "delete";
  readonly owner: OwnerScope;
  readonly resourceKind: K;
  readonly ref: ExactRef<K>;
  readonly expectedRevision: number;
  readonly typedPayloadFingerprint: AdminMutationDigest;
  readonly changedFieldsDigest: AdminMutationDigest;
  readonly deleteCapability: AdminDeleteCapability;
  readonly deletePolicy: DeletePolicy;
  readonly idempotencyKey: string;
  readonly commandFingerprint: AdminMutationDigest;
  readonly ledgerId: AdminMutationDigest;
  readonly resourcePhaseKey: AdminMutationDigest;
}

export type CanonicalAdminMutationCommand<K extends string, T = never> =
  | CanonicalAdminCreateCommand<K, T>
  | CanonicalAdminUpdateCommand<K>
  | CanonicalAdminDeleteCommand<K>;

export function canonicalizeAdminCreateCommand<K extends string, T>(input: Readonly<{
  owner: OwnerScope; resourceKind: K; resourceId: string;
  definition: CanonicalAdminDefinition<K, T>;
  changedFieldsDigest: AdminMutationDigest; deletePolicy: DeletePolicy;
  idempotencyKey: string;
}>): CanonicalAdminCreateCommand<K, T>;

export function canonicalizeAdminUpdateCommand<K extends string>(input: Readonly<{
  owner: OwnerScope; resourceKind: K; ref: ExactRef<K>; expectedRevision: number;
  typedPayloadFingerprint: AdminMutationDigest; changedFieldsDigest: AdminMutationDigest;
  deletePolicy: DeletePolicy; idempotencyKey: string;
}>): CanonicalAdminUpdateCommand<K>;

export function canonicalizeAdminDeleteCommand<K extends string>(input: Readonly<{
  owner: OwnerScope; resourceKind: K; ref: ExactRef<K>; expectedRevision: number;
  deleteCapability: AdminDeleteCapability; deletePolicy: DeletePolicy;
  idempotencyKey: string;
}>): CanonicalAdminDeleteCommand<K>;
```

```ts
// stored-record.ts
export interface AdminTombstone<K extends string> {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<K>;
  readonly previousRef: ExactRef<K>;
  readonly previousFingerprint: AdminMutationDigest;
  readonly policy: DeletePolicy;
  readonly referenceCountAtCommit: number;
  readonly commandFingerprint: AdminMutationDigest;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
  readonly tombstoneFingerprint: AdminMutationDigest;
}

export type AdminStoredRecord<K extends string, T> =
  | Readonly<{ recordType: "live"; snapshot: AdminSnapshot<K, T> }>
  | Readonly<{ recordType: "tombstone"; tombstone: AdminTombstone<K> }>;

export interface AdminNestedTombstoneCodec<K extends string> {
  readonly codecId: string;
  readonly codecVersion: 1;
  encode(value: Readonly<AdminTombstone<K>>): Uint8Array;
  decode(bytes: Uint8Array): Readonly<AdminTombstone<K>>;
}

export function createLiveAdminStoredRecord<K extends string, T>(
  snapshot: AdminSnapshot<K, T>,
): Readonly<{ recordType: "live"; snapshot: AdminSnapshot<K, T> }>;

export function createTombstoneAdminStoredRecord<K extends string, T = never>(
  tombstone: AdminTombstone<K>,
): Readonly<{ recordType: "tombstone"; tombstone: AdminTombstone<K> }>;

export function createAdminStoredRecordCodec<K extends string, T>(options: Readonly<{
  kind: K;
  registrationVersion: number;
  snapshotCodec: CanonicalStoreCodec<AdminSnapshot<K, T>>;
  tombstoneCodec: AdminNestedTombstoneCodec<K>;
}>): CanonicalStoreCodec<AdminStoredRecord<K, T>>;
```

```ts
// mutation-service.ts
export interface AdminMutationReceipt<K extends string, T> {
  readonly receiptRef: ExactRef<"admin-mutation-receipt">;
  readonly ref: ExactRef<K>;
  readonly snapshot: AdminSnapshot<K, T>;
  readonly commandFingerprint: AdminMutationDigest;
  readonly changedFieldsDigest: AdminMutationDigest;
}

export interface AdminDeleteReceipt<K extends string> {
  readonly previousRef: ExactRef<K>;
  readonly tombstoneRef: ExactRef<K>;
  readonly policy: DeletePolicy;
  readonly referenceCountAtCommit: number;
  readonly commandFingerprint: AdminMutationDigest;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
}

export interface AdminMutationPhaseCodec<Intent, Receipt> {
  readonly codecId: string;
  readonly codecVersion: 1;
  readonly maxIntentBytes: number;
  readonly maxReceiptBytes: number;
  encodeIntent(intent: Readonly<Intent>): Uint8Array;
  decodeIntent(bytes: Uint8Array): Readonly<Intent>;
  encodeReceipt(receipt: Readonly<Receipt>): Uint8Array;
  decodeReceipt(bytes: Uint8Array): Readonly<Receipt>;
}

export type AdminMutationPrepareResult<Intent> =
  | Readonly<{ outcome: "prepared"; intent: Readonly<Intent> }>
  | Readonly<{ outcome: "rejected"; error: AdminError }>;

export type AdminMutationApplyResult<Receipt> =
  | Readonly<{ outcome: "committed"; receipt: Readonly<Receipt> }>
  | Readonly<{ outcome: "rejected"; error: AdminError }>;

export interface AdminMutationLedger {
  execute<K extends string, Intent, Receipt>(input: Readonly<{
    command: CanonicalAdminMutationCommand<K, unknown>;
    phaseCodec: AdminMutationPhaseCodec<Intent, Receipt>;
    prepare(): Promise<AdminMutationPrepareResult<Intent>>;
    apply(intent: Readonly<Intent>): Promise<AdminMutationApplyResult<Receipt>>;
  }>): Promise<Readonly<Receipt>>;
}

export function createAdminMutationLedger(options: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
}>): AdminMutationLedger;

export interface AdminMutationService<K extends string, T> {
  create(input: Readonly<{
    resourceId: string; definition: CanonicalAdminDefinition<K, T>;
    changedFieldsDigest: AdminMutationDigest; idempotencyKey: string;
  }>): Promise<AdminMutationReceipt<K, T>>;
  update(input: Readonly<{
    ref: ExactRef<K>; expectedRevision: number;
    typedPayloadFingerprint: AdminMutationDigest; changedFieldsDigest: AdminMutationDigest;
    idempotencyKey: string;
    prepareNextDefinition(current: AdminSnapshot<K, T>): Promise<
      | Readonly<{ outcome: "ready"; definition: CanonicalAdminDefinition<K, T> }>
      | Readonly<{ outcome: "rejected"; error: AdminError }>
    >;
  }>): Promise<AdminMutationReceipt<K, T>>;
}

export function createAdminMutationService<K extends string, T>(options: Readonly<{
  owner: OwnerScope; resourceKind: K; deletePolicy: DeletePolicy;
  ledger: AdminMutationLedger; store: AtomicStorePort; clock: ClockPort;
  storedRecordCodec: CanonicalStoreCodec<AdminStoredRecord<K, T>>;
}>): AdminMutationService<K, T>;
```

Import owner固定：`ExactRef/OwnerScope`只从`../identity.js` type-import，owner closed validation/canonical truth只消费同文件`deriveOwnerNamespaceDigest`；`RuntimeHostError` types与`createRuntimeHostError`只从`../runtime-error.js`；`validateClockReading`只从`../clock.js`。`AtomicStorePort/CanonicalStoreCodec/ClockPort/ClockReading/StoreGet/StoreCommit/StoreCommitReceipt`等真实Port types只从`../../host/contract.js` type-import；不得从Host compatibility path取得identity或error。SHA只从`../sha256.js`；Store commit fingerprint只从`../../storage/atomic-store.js`；AdminError/type/factory只从`./errors.js`；exact-ref helper只从`./exact-ref.js`；canonical definition/snapshot只从`./snapshot.js`。三个production文件可互相import本WO明确导出的类型/函数，但不得反向importWO-003/004未来outputs。

`AdminMutationLedger`是唯一ledger state owner；Runtime composition创建一个实例，并只注入ITEM-06 create/update service与accepted WO-004 delete service。它不作为domain/public generic transaction API导出，领域不能自带phase callback绕过application owner。`prepare/apply`是internal lazy callback，不持久化、不进入digest/receipt/log；prepared row只保存其typed phase codec产生的detached bytes。ledger在prepared恢复时不得再次调用prepare。

accepted error source没有公开brand/type guard，因此ledger不得声称能从对象身份证明“原error由factory产生”。callback显式返回`{outcome:"rejected",error}`时，error按unknown处理：source必须`Object.getPrototypeOf(error)===Error.prototype`且`Object.isFrozen(error)===true`，own keys恰好为`stack,message,code,retry,recovery`加可选`kind/ref/currentRevision/causeRef`；每项均为data descriptor，`stack/message` non-enumerable且值分别为`undefined/code`，其余字段enumerable。optional `ref`自身必须是plain frozen exact `{kind,id,revision}` data object；code policy、safe bounds、command-bound kind/ref与`REVISION_CONFLICT` currentRevision逐项验证。extra/symbol/accessor/subclass/prototype/descriptor/policy/context drift都拒绝；terminal business error不得携带只属于`CONTRACT_MISMATCH|SECURITY_CLAIM_INVALID`的causeRef。closed projection再交给唯一`createAdminError`重建fresh frozen error，只有重建结果与projection exact一致才可持久化。允许terminalize的business code按command kind固定：create=`RESOURCE_ALREADY_EXISTS|RESOURCE_TOMBSTONED`；update=`RESOURCE_NOT_FOUND|RESOURCE_TOMBSTONED|REVISION_CONFLICT`；delete=`RESOURCE_NOT_FOUND|RESOURCE_TOMBSTONED|RESOURCE_IN_USE|DELETE_NOT_ALLOWED|REVISION_CONFLICT`。其他Admin code、callback throw/malformed result或phase codec违约为`CONTRACT_MISMATCH`：prepare前ledger保持absent，prepared后保持prepared，不能把系统故障永久写成业务terminal。

Store/Clock throw同样不依赖constructor/name/message duck typing。实现descriptor-read closed Runtime projection：source必须`Object.getPrototypeOf(error)===Error.prototype`且`Object.isFrozen(error)===true`，own keys恰好为`stack,message,name,code,retry,recovery`加可选`safeRef/causeRef/currentRevision`；每项均为data descriptor，`stack/name/message` non-enumerable且值分别为`undefined/RuntimeHostError/code`，其余字段enumerable，并逐项满足accepted code policy、safe-ref bounds及`REVISION_CONFLICT` currentRevision规则。任何extra/symbol/accessor/subclass/prototype/descriptor/policy/context drift都按unknown。closed projection只交给kernel `createRuntimeHostError`重建，且fresh结果须与projection exact一致。hostile thrown Proxy在catch中不得直接读取任意字段，safe reader自身trap失败即走调用点unknown fallback。

错误provenance来自调用点而非error对象。每个catch必须只包一个`store.get`、`store.commit`或`clock.now`调用；不能把codec callback、phase callback、success receipt validation、另一Port call或ledger/resource两种commit放进同一catch。只有包住“一次由validated prepared intent逐字段构造的resource-row `store.commit`”的catch可作business映射；其他site即使收到同码也禁止映射。closed site matrix如下：

| Site | accepted Runtime projection | Exact handling / ledger state |
|---|---|---|
| ledger/resource `store.get` | `STORAGE_CORRUPT` / `STORAGE_UNAVAILABLE` | 用kernel factory重建same code；state unchanged |
| ledger/resource `store.get` | `HOST_TRANSPORT_UNAVAILABLE` | fresh `STORAGE_UNAVAILABLE`；state unchanged |
| ledger/resource `store.get` | 其余valid Runtime code，含`REVISION_CONFLICT` | fresh `STORAGE_CORRUPT`；绝不Admin mapping |
| ledger `store.commit` | `REVISION_CONFLICT` | 仅CAS-loser control；重读winner并closed validate；不terminalize、不Admin mapping |
| ledger `store.commit` | `STORAGE_CORRUPT` / `STORAGE_UNAVAILABLE` / `HOST_TRANSPORT_UNAVAILABLE` | 前两者same code；transport→fresh `STORAGE_UNAVAILABLE`；不猜winner |
| ledger `store.commit` | 其余valid Runtime code，含`IDEMPOTENCY_CONFLICT` | fresh `STORAGE_CORRUPT`；不terminalize |
| resource `store.commit` | coherent `REVISION_CONFLICT` | create→fresh Admin `RESOURCE_ALREADY_EXISTS` with safe kind；update→fresh Admin `REVISION_CONFLICT` with command-bound kind/ref/currentRevision；随后ledger CAS `rejected-r2` |
| resource `store.commit` | `STORAGE_CORRUPT` / `STORAGE_UNAVAILABLE` / `HOST_TRANSPORT_UNAVAILABLE` | 前两者same code；transport→fresh `STORAGE_UNAVAILABLE`；prepared remains |
| resource `store.commit` | 其余valid Runtime code，含`IDEMPOTENCY_CONFLICT` | fresh `STORAGE_CORRUPT`；prepared remains |
| `clock.now` / `validateClockReading` | `CLOCK_UNSAFE` / `HOST_RESPONSE_INVALID` | 用kernel factory重建same code；absent remains |
| `clock.now` / `validateClockReading` | 其余valid Runtime code | fresh `CLOCK_UNSAFE`；absent remains |

Store站点unsafe/unknown thrown value统一fresh `STORAGE_UNAVAILABLE`；Clock站点统一fresh `CLOCK_UNSAFE`。coherent resource conflict还必须有exact Runtime descriptors、positive safe `currentRevision`且严格大于prepared expected revision；缺失、0、相等、更小或越界都与prepare后AtomicStore单调revision矛盾，按unknown Store failure且不能terminalize。resource commit `IDEMPOTENCY_CONFLICT`说明固定`resourcePhaseKey`与固定Store input fingerprint自相矛盾，因此是`STORAGE_CORRUPT`而非Admin同名错误。resource-CAS映射出的AdminError是本service用唯一factory新建的确定性apply verdict，必须写canonical `errorJson`并terminalize `rejected-r2`；若该ledger finalize本身response loss，retry仍先读/验证ledger winner。其余Runtime errors绝不写terminal rejection。

### 4.2 Closed validation 与错误优先级

1. factory/options必须是plain closed object。owner、kind、policy、registrationVersion、codec metadata复制/冻结；public method不能出现owner/app/principal/policy/capability/Clock/ledger/digest override。
2. method input closed-validate；拒绝missing/extra/symbol/accessor/inherited/proxy/coercion。kind、ID、key、ref、revision、digest均沿用accepted exact规则。update/delete必须`ref.revision===expectedRevision`；update最大current revision为`2147483646`。
3. command先完整canonicalize，再读ledger。validation错误优先于ledger；ledger fingerprint conflict优先于resource/reference/Clock。
4. ledger absent后才读resource；resource确定性错误优先于patch/Clock。update只有exact live base才调用一次`prepareNextDefinition`；unknown throw、非closed result、非acceptedAdminError或无brand definition为`CONTRACT_MISMATCH`。
5. 合法create/update intent才调用一次`clock.now()`，并把返回值交给accepted `validateClockReading`；不直接读取未知对象字段。Clock/Store throw逐调用点按上一表处理，不能generic preserve或cross-site laundering。malformed Clock reading保持validator的`HOST_RESPONSE_INVALID`。prepare callback的throw/shape/codec contract failure不写ledger；apply contract/Host failure保留prepared供same-command对账；唯一例外是proven resource CAS conflict转换为fresh Admin apply verdict并写`rejected-r2`。
6. prepared后只运行apply；任何success-looking receipt/cross-link drift为`STORAGE_CORRUPT`，不finalize。

所有返回command、record、intent、receipt、safe error projection和nested value都detached/deep-frozen。非空`Uint8Array`不做不可构造的freeze声明：codec callback result、durable intent/receipt bytes与encode return都必须逐边界copy，caller mutation不能改变后续digest/decode/replay。raw error、stack、definition body、patch、owner、Clock reading、Store bytes和callback不进入public receipt/error/log。

### 4.3 Exact command preimages

`FRAME(bytes)`为4-byte unsigned big-endian length + exact bytes。target bytes：

```text
createTarget = UTF8("prologue-admin-create-target-v1\0" +
  "{\"kind\":" + JSON.stringify(kind) +
  ",\"id\":" + JSON.stringify(id) + ",\"revision\":0}")

updateTarget = canonicalExactRefBytes(ref, kind)
deleteTarget = canonicalExactRefBytes(ref, kind)
```

create typed payload fingerprint是definition fingerprint；update由领域typed patch schema提供；delete固定为：

```text
deletePayloadFingerprint = SHA256(
  UTF8("prologue-admin-delete-payload-v1\0")
  || FRAME(deleteTarget)
  || FRAME(UTF8(deletePolicy))
)

deleteChangedFieldsDigest = SHA256(
  UTF8("prologue-admin-delete-changed-fields-v1\0live-to-tombstone")
)
```

common command fingerprint：

```text
capabilityToken = commandKind == "delete" ? deleteCapability : "not-applicable"

commandFingerprint = SHA256(
  UTF8("prologue-admin-command-v1\0")
  || FRAME(UTF8(ownerJson))
  || FRAME(UTF8(commandKind))
  || FRAME(targetBytes)
  || FRAME(UTF8(typedPayloadFingerprint))
  || FRAME(UTF8(base10ExpectedRevision))
  || FRAME(UTF8(deletePolicy))
  || FRAME(UTF8(capabilityToken))
  || FRAME(UTF8(idempotencyKey))
  || FRAME(UTF8(changedFieldsDigest))
)
```

`ownerJson`固定键序`{"appId":...,"ownerSubjectId":...}`。public ledger identity与resource phase key：

```text
ledgerId = SHA256(UTF8(
  "prologue-admin-mutation-key-v1\0" +
  "{\"appId\":" + JSON.stringify(appId) +
  ",\"ownerSubjectId\":" + JSON.stringify(ownerSubjectId) +
  ",\"commandKind\":" + JSON.stringify(commandKind) +
  ",\"idempotencyKey\":" + JSON.stringify(idempotencyKey) + "}"
))

resourcePhaseKey = SHA256(UTF8(
  "prologue-admin-resource-phase-v1\0" + ledgerId + "\0" + commandFingerprint
))
```

所有`SHA256`记法在生产代码都必须调用accepted `sha256Digest`，不能复制算法或导入另一hash。ledger row的Store `kind/id`始终为`admin-mutation-receipt/ledgerId`；prepare/reject/finalize phase digest分别为`SHA256(UTF8("prologue-admin-ledger-phase-v1\0"+ledgerId+"\0"+phase))`、phase exact为`prepare|reject|finalize`，它们只作为对应ledger `StoreCommit.idempotencyKey`，不是第二row ID。每个StoreCommit的`inputFingerprint`仍由accepted `computeAtomicCommitFingerprint`产生，不能用Admin digest冒充。

### 4.4 Stored-record exact codec

outer codec ID=`admin-stored-record-${kind}`；若UTF-8超过128bytes则factory `CONTRACT_MISMATCH`。codecVersion exact等于positive integer registrationVersion。bytes：

```text
UTF8("prologue-admin-stored-record-v1\0")
|| FRAME(UTF8("live" | "tombstone"))
|| FRAME(UTF8(kind))
|| FRAME(UTF8(base10RegistrationVersion))
|| FRAME(UTF8(nestedCodecId))
|| FRAME(UTF8(base10NestedCodecVersion))
|| FRAME(nestedCanonicalBytes)
```

live只接受deep-frozen `AdminSnapshot`且ref.kind等于kind；nested codec是domain snapshot codec。tombstone只接受schema1 `AdminTombstone`；nested codec是WO-004 tombstone codec。两个constructor都只做detached closed union包装，不产生业务fact；outer decoder按tag选择exact nested codec，拒绝unknown tag、extra/trailing frame、codec drift、noncanonical re-encode、ref/kind/revision/fingerprint cross-link。record/snapshot/tombstone返回graph deep-frozen；nested/outer bytes在callback ingress、internal retention与return三处各自copy且无alias，不断言non-empty typed array frozen。它不解释definition字段或reference policy。create/update只调用`createLiveAdminStoredRecord`；`createTombstoneAdminStoredRecord`只供accepted WO-004调用。

### 4.5 Shared ledger bytes与状态机

ledger Store codec ID=`admin-mutation-ledger`、version=`1`、storage kind=`admin-mutation-receipt`、logical id=`ledgerId`。`FRAME(bytes)`仍为4-byte unsigned big-endian length + exact bytes；所有string用UTF-8，JSON string用`JSON.stringify`，safe integer用无`+`/leading zero的base-10。JSON object只按下列tuple拼接且无空白；不存在generic object serializer、key sort或optional omission，nullable slot必须写literal `null`。

phase codec descriptor own enumerable data key顺序恰好`codecId,codecVersion,maxIntentBytes,maxReceiptBytes,encodeIntent,decodeIntent,encodeReceipt,decodeReceipt`，无extra/symbol/accessor/inherited/explicit undefined；四个method必须callable。create/update descriptor固定为：

| command | codecId | codecVersion | maxIntentBytes | maxReceiptBytes |
|---|---|---:|---:|---:|
| create | `admin-mutation-create-phase` | 1 | 491520 | 491520 |
| update | `admin-mutation-update-phase` | 1 | 491520 | 491520 |

generic shared-ledger validation要求任一后续internal phase的两个max均为integer `1..491520`且和不超过983040；具体delete codec ID/version与更小max由WO-004冻结。caller/domain不能覆盖create/update descriptor，也不能以更大声明绕过full-row 1048576-byte Store门。

两个prefix与intent bytes exact为：

```text
createIntentPrefix = UTF8("prologue-admin-create-intent-v1\0")
updateIntentPrefix = UTF8("prologue-admin-update-intent-v1\0")

intentBytes = intentPrefix(commandKind)
  || FRAME(UTF8(intentJson))
  || FRAME(storedRecordBytes)

intentJson =
  {"schemaVersion":1,
   "commandKind":commandKind,
   "resourceKind":resourceKind,
   "resourceId":resourceId,
   "expectedRevision":expectedRevision,
   "targetRevision":targetRevision,
   "clock":{"wallTimeMs":wallTimeMs,
            "monotonicMs":monotonicMs,
            "clockFingerprint":clockFingerprint},
   "storedRecordCodecId":storedRecordCodecId,
   "storedRecordCodecVersion":storedRecordCodecVersion,
   "storedRecordDigest":storedRecordDigest,
   "resourcePhaseKey":resourcePhaseKey,
   "resourceCommitInputFingerprint":resourceCommitInputFingerprint}
```

`targetRevision=expectedRevision+1`；clock是首次accepted reading的detached primitive tuple。`storedRecordDigest=SHA256(storedRecordBytes)`，并必须等于resource Store success的non-null valueDigest。resource StoreCommit full tuple只能从header+intent重建为：`owner={appId,ownerSubjectId}`、`kind=resourceKind`、`id=resourceId`、`expectedRevision`、`value=decode(storedRecordBytes)`、`codec={storedRecordCodecId,storedRecordCodecVersion}`、`idempotencyKey=resourcePhaseKey`、无lease；`resourceCommitInputFingerprint`必须等于accepted `computeAtomicCommitFingerprint`对该exact tuple的结果。intent不含`intentDigest/receiptDigest/receiptRef`、ledger envelope/valueDigest/Store receipt、patch/callback或replay flag。

create/update `AdminMutationReceipt` bytes exact为：

```text
receiptPrefix = UTF8("prologue-admin-mutation-receipt-v1\0")

receiptBytes = receiptPrefix
  || FRAME(UTF8(receiptJson))
  || FRAME(storedRecordBytes)

receiptJson =
  {"schemaVersion":1,
   "commandKind":commandKind,
   "receiptRef":{"kind":"admin-mutation-receipt","id":ledgerId,"revision":2},
   "ref":{"kind":resourceKind,"id":resourceId,"revision":targetRevision},
   "commandFingerprint":commandFingerprint,
   "changedFieldsDigest":changedFieldsDigest,
   "storedRecordCodecId":storedRecordCodecId,
   "storedRecordCodecVersion":storedRecordCodecVersion,
   "storedRecordDigest":storedRecordDigest}
```

receipt中的`storedRecordBytes`必须与intent frame byte-identical；decoder从该live record重建snapshot并复验ref/revision/owner/state/fingerprint/timestamps与header/intent exact。receipt不含`receiptDigest`、Clock、ledger envelope、AtomicStore receipt/inputFingerprint、finalize fingerprint或replay flag。`AdminDeleteReceipt` canonical bytes由WO-004冻结，但仍必须使用同一ledger terminal ref与本节frame/state rules。

ledger三类JSON tuple与bytes exact为：

```text
headerJson =
  {"schemaVersion":1,
   "state":state,
   "ledgerRevision":ledgerRevision,
   "appId":appId,
   "ownerSubjectId":ownerSubjectId,
   "ledgerId":ledgerId,
   "commandKind":commandKind,
   "idempotencyKey":idempotencyKey,
   "commandFingerprint":commandFingerprint,
   "resourceKind":resourceKind,
   "resourceId":resourceId,
   "expectedRevision":expectedRevision,
   "typedPayloadFingerprint":typedPayloadFingerprint,
   "deletePolicy":deletePolicy,
   "capabilityToken":capabilityToken,
   "changedFieldsDigest":changedFieldsDigest,
   "resourcePhaseKey":resourcePhaseKey}

phaseJson =
  {"codecId":phaseCodecId,
   "codecVersion":1,
   "maxIntentBytes":maxIntentBytes,
   "maxReceiptBytes":maxReceiptBytes,
   "intentDigest":intentDigest,
   "receiptDigest":receiptDigestOrNull}

errorJson =
  {"schemaVersion":1,
   "errorType":"AdminError",
   "phase":errorPhase,
   "code":code,
   "message":code,
   "retry":retry,
   "recovery":recovery,
   "kind":kindOrNull,
   "ref":refOrNull,
   "currentRevision":currentRevisionOrNull,
   "causeRef":causeRefOrNull}

ledgerPrefix = UTF8("prologue-admin-mutation-ledger-v1\0")

preparedBytes = ledgerPrefix
  || FRAME(UTF8(headerJson)) || FRAME(UTF8(phaseJson)) || FRAME(intentBytes)
committedBytes = ledgerPrefix
  || FRAME(UTF8(headerJson)) || FRAME(UTF8(phaseJson))
  || FRAME(intentBytes) || FRAME(receiptBytes)
rejectedBytes = ledgerPrefix
  || FRAME(UTF8(headerJson)) || FRAME(UTF8(errorJson))
```

header own key order逐字等于上式且全部present。`state=prepared|committed|rejected`；`ledgerRevision`分别为prepared=1、committed=2、direct rejected=1、after-intent rejected=2，并必须与Store envelope revision exact一致。`capabilityToken`对create/update exact为`"not-applicable"`、delete为registration-fixed capability。phase全部字段present；prepared `receiptDigest=null`，committed=`SHA256(receiptBytes)`。`intentDigest=SHA256(intentBytes)`。error全部字段present；`errorPhase="prepare"|"apply"`，optional slot缺省写`null`，non-null ref固定键序`kind,id,revision`。code/message/retry/recovery/context必须与closed projection经唯一`createAdminError`重建的fresh error exact；terminal business error的`causeRef`恒为null。direct business rejection使用prepare/rejected-r1；proven resource CAS mapping使用apply/rejected-r2。

header UTF-8最多16384 bytes，phase/error JSON各最多4096 bytes，intent/receipt各为`1..491520` bytes，full ledger value最多1048576 bytes；`491520*2`为committed row给prefix/header/phase/frame保留至少65536 bytes。任何component或full-row超限在该Store commit前抛fresh `CONTRACT_MISMATCH`，prepare前保持absent、prepare后保持prepared；不得截断、降级为rejected或写partial row。intent/receipt encode各连续两次、每次raw result立即验证并detached copy，两次必须byte-identical；decode使用copy并要求re-encode exact。callback result mutation不能改变retained bytes。

每层禁止自指：header不含ledger valueDigest、ledger Store commit fingerprint/receipt；phase不含自身digest或ledger valueDigest；intent/receipt exclusions见上；error不含error digest、raw cause/stack、Runtime error或ledger envelope。full ledger bytes形成后才构造ledger StoreCommit full tuple：`owner={appId,ownerSubjectId}`、`kind="admin-mutation-receipt"`、`id=ledgerId`、expected revision为0（prepare/direct reject）或1（finalize/apply reject）、`value`为相应ledger object、codec=`admin-mutation-ledger@1`、idempotency key为对应`prepare|reject|finalize` phase digest、无lease；accepted `computeAtomicCommitFingerprint`只对该exact tuple计算，所得valueDigest/inputFingerprint永不回填ledger value。decoder逐项复验owner、ledger/command/codec/digest/ref/revision/receipt context、frame count与canonical re-encode；prepared exact3 frames、committed4、rejected2。trailing/alternate JSON、self-field、cross-link或Store envelope drift均`STORAGE_CORRUPT`。

`execute`固定顺序：validate→ledger get→terminal replay/conflict→prepare once→prepared CAS→apply exact durable intent→committed/rejected finalize CAS→terminal return。prepared CAS loser丢弃本地intent并重读winner。apply response loss只可由same public command重进，读取prepared并重放same phase。finalize response loss读取terminal；不能再次apply。ledger CAS `REVISION_CONFLICT`只触发winner reread，不作resource conflict映射。

### 4.6 Create/update resource phase

- create current `null`才合法；live→`RESOURCE_ALREADY_EXISTS`，tombstone→`RESOURCE_TOMBSTONED`。合法intent采Clock一次、构造revision1 active snapshot与live stored record；createdAt=updatedAt=reading.wallTimeMs。
- update current必须是same-owner exact live record。absent/cross-owner→`RESOURCE_NOT_FOUND`；tombstone→`RESOURCE_TOMBSTONED`；ref/expected/current drift→`REVISION_CONFLICT`；current revision2147483647→`CONTRACT_MISMATCH`。合法时prepare callback一次、Clock一次，保留createdAt/state，以wallTimeMs设updatedAt并构造revision+1 live record。
- service-owned create/update business error context固定如下；表中缺省slot在`errorJson`写literal null。callback-owned safe error仍须满足4.1 command binding，不得扩大这些service事实：create existing/tombstoned只带`kind`；update not-found/tombstoned带`kind + caller ref`但不带currentRevision；update stale与coherent resource-CAS conflict带`kind + caller ref + proven currentRevision`。前三类resource pre-read verdict写`rejected-r1/phase=prepare`；resource-CAS verdict写`rejected-r2/phase=apply`。所有terminal business error `causeRef=null`。
- prepared intent保存完整ClockReading、live stored-record bytes、resource codec identity、expected valueDigest与Store inputFingerprint。恢复可用stored-record codec重现相同bytes，但不能再运行domain definition/patch/Clock。
- StoreCommitReceipt必须ref kind/id、previousRevision、revision、valueDigest、inputFingerprint与prepared逐项相等。只有exact resource-row commit catch收到coherent Runtime `REVISION_CONFLICT`才映射：create新建只带kind的`RESOURCE_ALREADY_EXISTS`，update新建带command ref与Runtime positive currentRevision的Admin `REVISION_CONFLICT`；两者都以canonical apply error写shared ledger `rejected-r2`。其他site/shape/code不映射，按4.1 site matrix保持prepared或归一Runtime error。malformed success→`STORAGE_CORRUPT`并保持prepared。
- receipt snapshot只来自committed live record；receiptRef为ledger r2；无replay flag。resource row不是receipt owner，后续mutation不能影响旧ledger。

## 5. Contract

### CTR-ITEM-06-001

- **Surface：** internal canonical create command、shared ledger、typed live stored-record与`AdminMutationService.create`。
- **输入 / 输出：** factory-bound owner/kind/policy/Store/Clock/codec + typed canonical definition/changed digest/key → ledger prepared r1、resource live revision1、ledger committed r2与frozen `AdminMutationReceipt`。
- **稳定错误：** `ADMIN_INPUT_INVALID`、`RESOURCE_ALREADY_EXISTS`、`RESOURCE_TOMBSTONED`、`IDEMPOTENCY_CONFLICT`、`CONTRACT_MISMATCH`；ITEM-02 `HOST_RESPONSE_INVALID/CLOCK_UNSAFE/STORAGE_CORRUPT/STORAGE_UNAVAILABLE`按4.1 site matrix保持或fresh归一，resource-CAS mapping例外逐字受限。
- **Mock / 消费方：** synthetic typed codec、deterministic Clock、accepted AtomicStore；14个domain Admin service与ITEM-27 collection registration。Mock不声称real Host durability。
- **版本：** create command、stored-record、ledger、receipt schema均1；preimage/owner/state/error改变为breaking review。

### CTR-ITEM-06-002

- **Surface：** internal canonical update command、shared ledger与`AdminMutationService.update`。
- **输入 / 输出：** exact live ref/same expectedRevision、typed patch fingerprint/changed digest/key、lazy typed preparation → revision+1 live stored record与original durable receipt。
- **稳定错误：** `ADMIN_INPUT_INVALID`、`RESOURCE_NOT_FOUND`、`RESOURCE_TOMBSTONED`、`REVISION_CONFLICT`、`IDEMPOTENCY_CONFLICT`、`CONTRACT_MISMATCH`；ITEM-02 `HOST_RESPONSE_INVALID/CLOCK_UNSAFE/STORAGE_CORRUPT/STORAGE_UNAVAILABLE`按4.1 site matrix保持或fresh归一，resource-CAS mapping例外逐字受限。
- **Mock / 消费方：** deterministic update preparer + CAS/fault Store；domain update/binding application services；callback/patch不持久化或公开。
- **版本：** update envelope/ledger schema1；patch schema由domain拥有；generic preimage或receipt变化breaking。

### CTR-ITEM-06-003

- **Surface：** delete canonical command、`AdminDeleteReceipt` type与可被WO-004复用的同一`AdminMutationLedger.execute`；本任务不实现delete policy/guard。
- **输入 / 输出：** registration-bound owner/kind/capability/policy + exact ref/revision/key → canonical delete identity/ledgerId/phaseKey；未来WO-004通过phase codec写prepared tombstone intent与terminal delete receipt。
- **稳定错误：** canonical input为`ADMIN_INPUT_INVALID`；same ledger identity drift为`IDEMPOTENCY_CONFLICT`；phase/codec违约为`CONTRACT_MISMATCH`；具体delete业务错误由WO-004提供且仍写入此ledger。
- **Mock / 消费方：** synthetic delete phase只验证shared ledger terminal replay，不模拟reference transaction；WO-004 delete service、14个domain application services与conformance kit消费。
- **版本：** commandKind闭集、ledger/delete receipt schema1；新增command state或第二ledger/receipt owner为breaking review。

### CTR-ITEM-02-003

- **Surface：** accepted `AtomicStorePort.get/commit`、`CanonicalStoreCodec`、commit fingerprint、CAS/idempotency receipt。
- **输入 / 输出：** owner-bound ledger/resource key、expected revision、canonical non-null union bytes、phase key/fingerprint → exact envelope或StoreCommitReceipt。
- **稳定错误：** accepted AtomicStore codes由4.1逐site收窄；只有validated prepared resource-row commit的coherent `REVISION_CONFLICT`映射command-specific Admin verdict，ledger CAS同码只重读winner，其他site/code保持或归一Runtime error。
- **Mock / 消费方：** accepted deterministic Store与后续real Host；shared ledger、create/update和WO-004 delete。Memory implementation不证明multi-process durability。
- **版本：** storage envelope1 / `storage.atomic@1`；本任务不修改Port或使用`null`业务tombstone。

## 6. 行为与边界

| 类别 | 场景 | 固定结果 |
|---|---|---|
| 正常 | typed create→update | live union revision1→2；snapshot timestamps exact；ledger各自r1→r2 |
| Idempotency / BEH-004 | duplicate create/update/synthetic delete；A→B→A | same ledger返回原receipt/error；resource/Clock/prepare call0；different fingerprint conflict |
| Crash / BEH-005 | prepare/resource/finalize response loss | 只从absent/prepared/terminal恢复；prepared只apply exact bytes；无第二revision |
| Concurrency / BEH-006 | same key并发；不同key同resource/revision | same key共享winner；不同key只有一个resource winner，无last-write-wins |
| Tombstone boundary | create/update读取same-owner tombstone union | `RESOURCE_TOMBSTONED`；不复活、不运行patch/Clock |
| Owner isolation | 两owner复用kind/id/key | Store namespace与command/ledger digest分离；foreign与absent同形 |
| Cancel/timeout | caller停止等待 | 不伪造cancel rollback；显式same-command retry按ledger恢复 |
| Security | input/callback/Store error含private marker | receipt/error/log无body/patch/owner/Clock/raw cause/path；facts deep-frozen |

### 允许修改（恰好五个文件）

- `packages/sdk/src/kernel/admin/commands.ts`
- `packages/sdk/src/kernel/admin/stored-record.ts`
- `packages/sdk/src/kernel/admin/mutation-service.ts`
- `packages/sdk/test/fixtures/item-06/mutation-model-v1.json`
- `packages/sdk/test/item-06/mutation-service.test.ts`

### 禁止修改

- ITEM-02 source/test、WO-001 outputs、其他ITEM-06 source/test/fixture、package exports/API report、domain files与docs。
- `delete-policy.ts`、`tombstone.ts`、`delete-service.ts`、`queries.ts`、freeze/attachment/public files。
- 第二SHA/AdminError/ExactRef/OwnerScope/Clock/Store/ledger/receipt cache；Map durability、system time/random/path、AtomicStore null tombstone、generic JSON serializer/repository。

## 7. 验收

### Fixture

`FX-ITEM-06-001`是UTF-8/LF/final-LF JSON；顶层own key顺序恰好`schemaVersion,fixtureId,phaseCodecs,commandVectors,storedRecordVectors,ledgerCases,resourceCasCases,crashCases,concurrencyCases,invalidCases`，其中`schemaVersion=1`、`fixtureId="FX-ITEM-06-001"`。parser对每层拒绝missing/extra/wrong-order/duplicate semantic ID、错误primitive、显式`null`替代非nullable值、非法digest/hex/ref与unsorted case ID；test必须另构造symbol/accessor/inherited/class/Proxy runtime mutants。所有digest exact `^sha256:[a-f0-9]{64}$`；hex exact lowercase even-length；revision/counter/call-count为JSON safe nonnegative integer。literal SHA、canonical JSON/intent/receipt/error/ledger hex由fixture作者用test-only Node crypto离线算出并手写；candidate test运行时不得调用production encoder、`sha256Digest`或`computeAtomicCommitFingerprint`动态生成/修复expected，也不得更新fixture。

八组数组的case ID集合、顺序与closed row如下，不能增删/skip/alias：

1. `phaseCodecs`恰好`PHASE-01-create,PHASE-02-update`。row exact `{caseId,commandKind,codecId,codecVersion,maxIntentBytes,maxReceiptBytes,intentPrefixHex,receiptPrefixHex,ledgerPrefixHex}`；逐row分别固定codec ID=`admin-mutation-create-phase|admin-mutation-update-phase`、version=1、两个max=491520。literal prefix hex exact：create intent=`70726f6c6f6775652d61646d696e2d6372656174652d696e74656e742d763100`，update intent=`70726f6c6f6775652d61646d696e2d7570646174652d696e74656e742d763100`，receipt=`70726f6c6f6775652d61646d696e2d6d75746174696f6e2d726563656970742d763100`，ledger=`70726f6c6f6775652d61646d696e2d6d75746174696f6e2d6c65646765722d763100`。
2. `commandVectors`恰好按`CMD-01-create-base,CMD-02-update-base,CMD-03-delete-base,CMD-04-owner,CMD-05-resource-kind,CMD-06-target-id,CMD-07-target-revision,CMD-08-payload,CMD-09-policy,CMD-10-capability,CMD-11-idempotency-key,CMD-12-changed-fields`排序。row exact `{caseId,baseCaseId,commandKind,input,expected}`；`baseCaseId`逐row固定为CMD-01/02/03=`null`，CMD-04/05/06/08/09/11/12=`CMD-01`，CMD-07=`CMD-02`，CMD-10=`CMD-03`；每个mutant除名称所指字段外必须与base的literal input相同。`input`按command kind分别closed为create=`{owner,resourceKind,resourceId,definitionLabel,changedFieldsDigest,deletePolicy,idempotencyKey}`、update=`{owner,resourceKind,ref,expectedRevision,typedPayloadFingerprint,changedFieldsDigest,deletePolicy,idempotencyKey}`、delete=`{owner,resourceKind,ref,expectedRevision,deleteCapability,deletePolicy,idempotencyKey}`；`definitionLabel`只为`definition-a|definition-b`并由test走accepted canonical definition issuer。`expected` exact `{targetHex,typedPayloadFingerprint,changedFieldsDigest,commandFingerprint,ledgerId,resourcePhaseKey}`，全部是literal。
3. `storedRecordVectors`恰好`REC-01-live,REC-02-tombstone`；row exact `{caseId,recordType,kind,registrationVersion,nestedCodecId,nestedCodecVersion,expectedRef,nestedBytesHex,outerBytesHex}`。`recordType`与nested codec一一对应，`expectedRef` exact closed ref；test必须对literal outer bytes做decode/re-encode、cross-link mutant与caller/nested/returned buffer mutation。
4. `ledgerCases`恰好`LED-01-create-commit,LED-02-update-commit,LED-03-delete-commit,LED-04-create-reject,LED-05-update-reject,LED-06-delete-reject,LED-07-a-b-a`；row exact `{caseId,commandVectorIds,phaseCodecCaseId,initialResource,prepareOutcome,applyOutcome,expectedLedgerStates,expectedHeaderJsonHexes,expectedPhaseJsonHexes,expectedIntentHexes,expectedReceiptHexes,expectedErrorJsonHexes,expectedLedgerHexes,expectedLedgerStoreInputFingerprints,expectedResourceRevisions,expectedTerminalKinds,expectedErrorCodes,expectedCalls}`。所有plural字段是literal ordered arrays且同长度；不存在的phase/intent/receipt/error slot必须explicit `null`。create/update row的phaseCodecCaseId分别为PHASE-01/02；synthetic delete row为`null`，只验证同一ledger reducer，不携带policy evaluator/reference guard/tombstone codec oracle。ledger Store input fingerprints也必须是hand-authored literal digest，driver不能用candidate result回填。`expectedCalls` exact `CallCounts`。
5. `resourceCasCases`恰好`CAS-01-create-resource-conflict,CAS-02-update-resource-conflict`；row exact `{caseId,commandVectorId,phaseCodecCaseId,thrownRuntimeCode,thrownCurrentRevision,expectedAdminCode,expectedAdminContext,expectedLedgerState,expectedHeaderJsonHex,expectedErrorJsonHex,expectedLedgerHex,expectedLedgerStoreInputFingerprint,expectedCalls}`。两row `thrownRuntimeCode="REVISION_CONFLICT"`，currentRevision为literal positive safe integer且严格大于command expected；create expected code=`RESOURCE_ALREADY_EXISTS`且context exact `{kind,ref:null,currentRevision:null}`，update expected code=`REVISION_CONFLICT`且context exact `{kind,ref,currentRevision}`；两row state exact `rejected-r2`。driver必须令唯一resource `store.commit`实际抛出kernel factory error，断言fresh Admin对象非throw source、canonical error/ledger hex/input fingerprint exact、resource未写且ledger finalize一次。
6. `crashCases`恰好`CRASH-01-after-prepare,CRASH-02-after-resource-commit,CRASH-03-after-finalize`；row exact `{caseId,faultPoint,commandVectorId,firstAttempt,retryAttempt,expectedLedgerStates,expectedResourceRevisions,expectedTerminalKind,expectedReceiptHex,expectedCalls}`。`faultPoint`只为`after_prepare|after_resource_commit|after_finalize`；两个attempt与calls均是literal closed结果，证明retry分别跳过prepare/Clock、重放same StoreCommit或只读terminal。
7. `concurrencyCases`恰好`CONC-01-same-ledger-key,CONC-02-different-update-keys`；row exact `{caseId,schedule,commandVectorIds,expectedOutcomes,expectedLedgerStates,expectedResourceRevisions,expectedReceiptHexes,expectedErrorCodes,expectedCalls}`。`schedule`只为`same_ledger_key|different_keys_same_revision`；outcome/receipt/error数组按caller A/B固定顺序，不能按winner运行时重排expected。CONC-02 loser必须经过CAS-02同一resource-commit mapping，而不是test double直接返回AdminError。
8. `invalidCases`恰好`INV-01-input-extra,INV-02-input-accessor,INV-03-input-hostile-proxy,INV-04-public-authority-override,INV-05-forged-admin-error,INV-06-admin-error-accessor,INV-07-admin-error-hostile-proxy,INV-08-runtime-error-hostile-proxy,INV-09-malformed-clock-return,INV-10-malformed-store-success,INV-11-revision-max,INV-12-ledger-get-revision-conflict,INV-13-resource-get-revision-conflict,INV-14-clock-revision-conflict,INV-15-resource-conflict-invalid-current`；row exact `{caseId,target,mutation,expectedCode,expectedLedgerState,expectedCalls,expectedProbeCalls,privateMarker}`。ID与`target/mutation/expectedCode/expectedLedgerState`固定为：INV-01=`command_input/extra_key/ADMIN_INPUT_INVALID/absent`、INV-02=`command_input/accessor/ADMIN_INPUT_INVALID/absent`、INV-03=`command_input/hostile_proxy/ADMIN_INPUT_INVALID/absent`、INV-04=`public_method/authority_override/ADMIN_INPUT_INVALID/absent`、INV-05=`prepare_error/forged_shape/CONTRACT_MISMATCH/absent`、INV-06=`prepare_error/accessor/CONTRACT_MISMATCH/absent`、INV-07=`prepare_error/hostile_proxy/CONTRACT_MISMATCH/absent`、INV-08=`resource_commit/throw_hostile_proxy/STORAGE_UNAVAILABLE/prepared`、INV-09=`clock_now/malformed_return/HOST_RESPONSE_INVALID/absent`、INV-10=`resource_commit/malformed_success/STORAGE_CORRUPT/prepared`、INV-11=`update_input/revision_max/CONTRACT_MISMATCH/absent`、INV-12=`ledger_get/runtime_revision_conflict/STORAGE_CORRUPT/absent`、INV-13=`resource_get/runtime_revision_conflict/STORAGE_CORRUPT/absent`、INV-14=`clock_now/runtime_revision_conflict/CLOCK_UNSAFE/absent`、INV-15=`resource_commit/revision_conflict_current_zero/STORAGE_UNAVAILABLE/prepared`。INV-05必须构造frozen `Error`，令`message/code=RESOURCE_NOT_FOUND`但`retry=never`（与accepted policy drift）；INV-06/07/08分别构造零调用计数getter与所有reflection trap抛出private marker的Proxy。INV-12..15必须由对应Port method实际throw kernel factory error，不能直接调用projection helper；INV-15的valid Runtime error使用currentRevision=0，证明resource site本身不足以business mapping。`expectedProbeCalls` exact `{accessorGet,proxyTrap,callbackMetadataGet}`：INV-03/07/08为`{accessorGet:0,proxyTrap:1,callbackMetadataGet:0}`（只允许首次safe reflection trap），其余十二row均全0。`privateMarker`固定`private-fixture-marker`并断言marker不出现在error/receipt/serialized ledger。

所有nested fixture值也closed：`CallCounts`恰好为`{ledgerGet,ledgerCommit,resourceGet,resourceCommit,clockNow,prepare,apply}`七个nonnegative safe integers；ledger/resource-CAS/invalid row的`expectedCalls`是一个`CallCounts`，crash row恰好`{first,retry}`两个`CallCounts`，concurrency row恰好`{callerA,callerB,total}`三个`CallCounts`。`initialResource`只为`null|REC-01|REC-02`；`prepareOutcome`只为`{outcome:"prepared",intentHex}`或`{outcome:"rejected",errorCode}`，`applyOutcome`只为`{outcome:"committed",receiptHex}`或`{outcome:"rejected",errorCode}`。ledger-state slot只为`absent|prepared-r1|committed-r2|rejected-r1|rejected-r2`，terminal-kind slot只为`null|committed|rejected`，resource-revision slot只为`null`或positive safe integer，JSON/intent/receipt/ledger hex slot只为`null`或valid hex，error slot只为`null`或本WO列出的stable Admin/Runtime code。crash `firstAttempt/retryAttempt`各恰好`{result,errorCode,receiptHex}`，result只为`fault|committed`且nullable slots与result一致；concurrency `expectedOutcomes`按A/B只为`committed|rejected`。所有parallel arrays必须同长度且与row声明顺序一一对应；parser不得把缺失slot归一成`null`。

17个top-level test必须消费literal rows：CASE-01=`PHASE-01+CMD-01+REC-01+LED-01`；CASE-02=`PHASE-02+CMD-02+LED-02`；CASE-03=`CMD-01..12`；CASE-04=`INV-01..04`；CASE-05=`REC-01..02`；CASE-06=`LED-04..06`；CASE-07=`LED-07`；CASE-08使用same ledger identity的`CMD-01/CMD-08`冲突组合；CASE-09=`CONC-01`；CASE-10=`CAS-01..02+CONC-02`；CASE-11..13分别=`CRASH-01..03`；CASE-14=`CMD-03+LED-03/06`；CASE-15=`INV-05..10+INV-12..15`；CASE-16=`INV-11`；CASE-17静态扫描且断言前16个case均真实执行。fixture parser closure、literal expected provenance与case-consumption集合本身都要被测试；fixture不得放产品entity、secret、callback、真实owner凭据或路径。本revision冻结v1 bytes；开工后schema/row集合变化必须新fixture version与Contract review。

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | valid create + PHASE-01 literal oracle | create intent/receipt/header/phase/ledger hex exact；prepared r1→live resource r1→committed r2；createdAt=updatedAt；exact receiptRef |
| `CASE-02` | exact update + PHASE-02 literal oracle | update intent/receipt/header/phase/ledger hex exact；resource r2；createdAt保留、updatedAt取首次reading；receipt frozen |
| `CASE-03` | command vectors | create/update/delete改变owner/kind/target/payload/revision/policy/capability/key/changed digest | 对应fingerprint改变；literal vector exact |
| `CASE-04` | malformed/extra/coerced input或public authority override | `ADMIN_INPUT_INVALID`；ledger/resource/Clock/preparer 0 |
| `CASE-05` | live/tombstone outer codec roundtrip与caller/nested/returned-buffer mutation | record graph deep-frozen；exact bytes在ingress/retention/return各自detached、no alias；不要求non-empty typed array frozen；tag/codec/cross-link drift corrupt |
| `CASE-06` | create existing/tombstone；update absent/foreign/tombstone/stale | exact stable rejected r1；Clock/preparer 0 |
| `CASE-07` | same key/same fingerprint replay；A→B→A | original byte-equivalent terminal；无resource revision增加 |
| `CASE-08` | same ledger identity/different fingerprint | `IDEMPOTENCY_CONFLICT`；resource/Clock/preparer 0 |
| `CASE-09` | same-key concurrent absent ledger | 一个prepared winner；其他重读；最终同receipt |
| `CASE-10` | create/update resource CAS mutants + two updates different keys/same expected revision | 只有实际resource commit的coherent Runtime conflict被映射；create=`RESOURCE_ALREADY_EXISTS`、update=`REVISION_CONFLICT`，fresh Admin context/errorJson/ledger hex exact且`rejected-r2`；无last-write-wins |
| `CASE-11` | after prepared response loss | retry不prepare/Clock，只applydurable intent |
| `CASE-12` | resource commit response loss | same StoreCommit replay原receipt，不生成revision+1 |
| `CASE-13` | ledger finalize response loss | retry只读terminal，不apply |
| `CASE-14` | synthetic delete phase through shared ledger | commandKind delete使用同一r1→r2 reducer，receipt bytes长期replay，无第二cache |
| `CASE-15` | Clock/Store逐site stable error、hostile thrown Proxy、invalid resource conflict与malformed success | safe Runtime projection由kernel factory重建；ledger/resource get的conflict→`STORAGE_CORRUPT`，Clock conflict→`CLOCK_UNSAFE`，resource conflict current0→`STORAGE_UNAVAILABLE`；均不Admin mapping/terminalize；malformed Clock=`HOST_RESPONSE_INVALID`，malformed Store success corrupt且不finalize |
| `CASE-16` | update current revision2147483647 | Clock/preparer/ledger前`CONTRACT_MISMATCH`，不overflow |
| `CASE-17` | source scan | 无第二SHA/error/type/ledger、null tombstone、Date/random/Map durability或未来delete implementation |

### 必跑命令

全部`cwd=/Users/yijunwang/code/prologue`、network off、expected exit0；使用已安装Node/Vitest/TypeScript direct argv，不调用package manager、不创建cache/coverage/snapshot/evidence。当前不存在`packages/sdk/tsconfig.json`，不得恢复该假gate。

```text
["node","node_modules/vitest/vitest.mjs","run","--no-cache",
 "packages/sdk/test/item-06/mutation-service.test.ts"]

["node","node_modules/typescript/bin/tsc",
 "--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess",
 "--exactOptionalPropertyTypes","--useUnknownInCatchVariables",
 "--verbatimModuleSyntax","--isolatedModules","--noEmitOnError",
 "--forceConsistentCasingInFileNames","--skipLibCheck","false",
 "--target","ES2024","--module","NodeNext","--moduleResolution","NodeNext",
 "--lib","ES2024,DOM,DOM.Iterable","--types","node,vitest","--resolveJsonModule",
 "packages/sdk/src/kernel/admin/commands.ts",
 "packages/sdk/src/kernel/admin/stored-record.ts",
 "packages/sdk/src/kernel/admin/mutation-service.ts",
 "packages/sdk/test/item-06/mutation-service.test.ts"]

["node","node_modules/vitest/vitest.mjs","run","--no-cache",
 "packages/sdk/test/item-02/clock-validation.test.ts",
 "packages/sdk/test/item-02/atomic-contract-amendment.test.ts",
 "packages/sdk/test/item-02/atomic-store.contract.test.ts",
 "packages/sdk/test/item-06/exact-ref.test.ts",
 "packages/sdk/test/item-06/mutation-service.test.ts"]

["git","diff","--check","--",
 "packages/sdk/src/kernel/admin/commands.ts",
 "packages/sdk/src/kernel/admin/stored-record.ts",
 "packages/sdk/src/kernel/admin/mutation-service.ts",
 "packages/sdk/test/fixtures/item-06/mutation-model-v1.json",
 "packages/sdk/test/item-06/mutation-service.test.ts"]
```

focused test必须恰好17个top-level CASE，无`.only/.skip/.todo`；source scan通过TypeScript/compiler或exact import/export oracle验证owner，不能用会误伤accepted type name的宽regex。当前无lint script；不为本WO引入依赖。

### Definition of Done

- [x] `DOD-01` 恰好五个allowlist文件修改，无public/domain/delete/query输出。
- [x] `DOD-02` command/target/delete-payload与create/update phase codec IDs/max/prefix/full durable tuple/self-exclusions均与hand-authored literal fixture exact，只调用accepted SHA/Store fingerprint owner。
- [x] `DOD-03` `AdminStoredRecord`唯一outer codec覆盖live/tombstone roundtrip、canonicality/cross-link、safe graph deep-freeze与typed-array三边界detached copy；create/update不使用null且不复活tombstone。
- [x] `DOD-04` shared ledger覆盖三command kind、literal prepared/committed/rejected bytes、direct rejected r1、resource-CAS rejected r2、A→B→A和原receipt bytes；无第二cache/last receipt。
- [x] `DOD-05` create/update Clock/CAS/receipt proof、三crash window、same/different-key并发、resource-CAS-only mapping与owner isolation全部通过。
- [x] `DOD-06` phase-allowlisted Admin safe projection经唯一factory重建；Runtime safe projection逐调用点closed处理，hostile/unknown/cross-site conflict不terminalize且redaction通过；代码搜索无重复primitive/system time/random/Map durability。
- [x] `DOD-07` 四条direct gate全部exit0，focused test恰好17 CASE且不加载未来query/delete files。

## 8. 失败与恢复

- validation/canonicalization失败在ledger前，零durable影响。
- ledger absent可重试完整command；prepared只能重放exact phase；terminal只返回原fact。exception或当前resource最新版都不能重建旧结果。
- `STORAGE_UNAVAILABLE`按ITEM-02策略由调用方显式same-command重试；`STORAGE_CORRUPT`不删row、不重建intent；`CLOCK_UNSAFE`不fallback。
- resource CAS coherent conflict是唯一转为Admin rejected-r2的Runtime path；其他Runtime/unknown失败按4.1 site matrix保持absent/prepared，不可为清理prepared而伪造terminal error。
- committed resource与terminal ledger不可回滚/覆盖。补偿只能是具体领域新的typed command/new key/new revision；本WO不实现recreate。
- 实现若需要改变Port/public Contract、preimage、state machine、stored-record owner、error/recovery或allowlist，立即停止并先修订设计。
- rollback只限本WO五个文件，不覆盖并行或用户改动。

## 9. 开工顺序

1. 页首与Item README已同步为`ready/done`，本WO已完成全部DoD并accepted；后续只能由新WO修订行为。
2. 确认全部前置完成，核对实际export/signature/canonical rules；漂移即停。
3. 先实现commands exact vectors，再实现stored-record codec，再实现shared ledger，最后接create/update phase。
4. 只写五个allowlist文件，运行第7节四条direct gate；不得删case或改fixture expected制造通过。
5. 交付只报告五个文件、命令结果和真实未决项；维护者审查后更新状态。
