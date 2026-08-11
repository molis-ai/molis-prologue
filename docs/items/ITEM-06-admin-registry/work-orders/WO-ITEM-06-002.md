# WO-ITEM-06-002 技术任务书

> 这是本 Work Order 的唯一开工入口。执行者只需读取本文件和下文列出的 accepted 前置产物；不得从 WO-003/004、未来领域实现或聊天记录补猜 ledger、stored-record 或 delete 语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-06` / `ACT-ITEM-06-002` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |

**当前 blocker 只有前置实现：** `WO-ITEM-02-001/002/003/012` 与 `WO-ITEM-06-001` 尚未全部完成并验收。前置完成前不得复制 SHA、`ExactRef`、`OwnerScope`、AtomicStore、Clock、AdminError 或 immutable snapshot；不得用 Map、系统时间或临时 JSON repository 绕过。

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
| `WO-ITEM-02-002` | `packages/sdk/src/host/contract.ts`、`host/errors.ts` | 唯一 `ExactRef`、`OwnerScope`、`AtomicStorePort`、`CanonicalStoreCodec`、`ClockPort`、`ClockReading`、Store receipt/error types |
| `WO-ITEM-02-003` / CTR-ITEM-02-003 | `packages/sdk/src/storage/atomic-store.ts` | typed get/commit、CAS、StoreCommit idempotency、`computeAtomicCommitFingerprint`与稳定Store错误 |
| `WO-ITEM-02-012` / CTR-ITEM-02-009 | accepted Clock source/tests | `clock.now()` closed reading与`CLOCK_UNSAFE`；无第二时间源 |
| `WO-ITEM-06-001` | `admin/errors.ts`、`exact-ref.ts`、`snapshot.ts` | 唯一AdminError factory、exact ref、canonical definition、immutable snapshot与deep-freeze规则 |
| CTR-ITEM-06-001/002/003；BEH-ITEM-06-004/005/006 | Item Contract/Behavior `1.0.0-rc.4` | shared ledger、stored-record、create/update/delete replay与错误边界 |

实际export、canonical bytes、error policy或版本任一不符时停止并进入contract review；不自创alias、shim或宽松分支。

### Owner

- ITEM-02唯一拥有SHA、identity、Host Port、AtomicStore与Clock。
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

Import owner固定：Host/Store/Clock types只从`../../host/contract.js` type-import，RuntimeHostError factory只从`../../host/errors.js`；SHA只从`../sha256.js`；Store commit fingerprint只从`../../storage/atomic-store.js`；AdminError只从`./errors.js`；exact-ref helper只从`./exact-ref.js`；canonical definition/snapshot只从`./snapshot.js`。三个production文件可互相import本WO明确导出的类型/函数，但不得反向importWO-003/004未来outputs。

`AdminMutationLedger`是唯一ledger state owner；Runtime composition创建一个实例，并只注入ITEM-06 create/update service与accepted WO-004 delete service。它不作为domain/public generic transaction API导出，领域不能自带phase callback绕过application owner。`prepare/apply`是internal lazy callback，不持久化、不进入digest/receipt/log；prepared row只保存其typed phase codec产生的bytes。ledger在prepared恢复时不得再次调用prepare。只有callback显式返回closed `{outcome:"rejected",error}`且error确由accepted AdminError factory产生时，ledger才持久化deterministic rejection；callback throw、malformed result、unknown error或phase codec违约直接fail closed，prepare前保持ledger absent，prepared后保持prepared，不能把系统故障永久写成业务terminal。

### 4.2 Closed validation 与错误优先级

1. factory/options必须是plain closed object。owner、kind、policy、registrationVersion、codec metadata复制/冻结；public method不能出现owner/app/principal/policy/capability/Clock/ledger/digest override。
2. method input closed-validate；拒绝missing/extra/symbol/accessor/inherited/proxy/coercion。kind、ID、key、ref、revision、digest均沿用accepted exact规则。update/delete必须`ref.revision===expectedRevision`；update最大current revision为`2147483646`。
3. command先完整canonicalize，再读ledger。validation错误优先于ledger；ledger fingerprint conflict优先于resource/reference/Clock。
4. ledger absent后才读resource；resource确定性错误优先于patch/Clock。update只有exact live base才调用一次`prepareNextDefinition`；unknown throw、非closed result、非acceptedAdminError或无brand definition为`CONTRACT_MISMATCH`。
5. 合法create/update intent才调用一次Clock；Clock/Store `RuntimeHostError`保持原factory policy，不包装成AdminError。unknown Store throw归一为accepted `STORAGE_UNAVAILABLE`。prepare callback的throw/shape/codec contract failure不写ledger；apply contract/Host failure保留prepared供same-command对账。
6. prepared后只运行apply；任何success-looking receipt/cross-link drift为`STORAGE_CORRUPT`，不finalize。

所有返回command、record、intent、receipt、safe error projection和nested value都detached/deep-frozen。raw error、stack、definition body、patch、owner、Clock reading、Store bytes和callback不进入public receipt/error/log。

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

所有`SHA256`记法在生产代码都必须调用accepted `sha256Digest`，不能复制算法或导入另一hash。ledger prepare/reject/finalize Store key分别用`SHA256(UTF8("prologue-admin-ledger-phase-v1\0"+ledgerId+"\0"+phase))`，phase exact为`prepare|reject|finalize`。每个StoreCommit的`inputFingerprint`仍由accepted `computeAtomicCommitFingerprint`产生，不能用Admin digest冒充。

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

live只接受deep-frozen `AdminSnapshot`且ref.kind等于kind；nested codec是domain snapshot codec。tombstone只接受schema1 `AdminTombstone`；nested codec是WO-004 tombstone codec。两个constructor都只做detached closed union包装，不产生业务fact；outer decoder按tag选择exact nested codec，拒绝unknown tag、extra/trailing frame、codec drift、noncanonical re-encode、ref/kind/revision/fingerprint cross-link。它不解释definition字段或reference policy。create/update只调用`createLiveAdminStoredRecord`；`createTombstoneAdminStoredRecord`只供accepted WO-004调用。

### 4.5 Shared ledger bytes与状态机

ledger Store codec ID=`admin-mutation-ledger`、version=`1`、storage kind=`admin-mutation-receipt`、logical id=`ledgerId`。phase codec descriptor exact字段为第4.1节六项，codecId safe token、version exact1、两个max为integer `1..2097152`、四个functions callable。intent/receipt encode各连续两次并立即copy，必须byte-identical且长度`1..max`；decode后re-encode必须identical。

```text
headerJson =
  {"schemaVersion":1,"state":state,"appId":appId,
   "ownerSubjectId":ownerSubjectId,"ledgerId":ledgerId,
   "commandKind":commandKind,"commandFingerprint":commandFingerprint,
   "resourceKind":resourceKind,"resourceId":resourceId,
   "expectedRevision":expectedRevision,"deletePolicy":deletePolicy,
   "changedFieldsDigest":changedFieldsDigest,"resourcePhaseKey":resourcePhaseKey}

phaseJson =
  {"codecId":phaseCodecId,"codecVersion":1,
   "intentDigest":intentDigest,"receiptDigest":receiptDigestOrNull}

preparedBytes = UTF8("prologue-admin-mutation-ledger-v1\0")
  || FRAME(UTF8(headerJson)) || FRAME(UTF8(phaseJson)) || FRAME(intentBytes)

committedBytes = UTF8("prologue-admin-mutation-ledger-v1\0")
  || FRAME(UTF8(headerJson)) || FRAME(UTF8(phaseJson))
  || FRAME(intentBytes) || FRAME(receiptBytes)

rejectedBytes = UTF8("prologue-admin-mutation-ledger-v1\0")
  || FRAME(UTF8(headerJson)) || FRAME(UTF8(errorJson))
```

JSON是validated primitives的固定键序无空白拼接，不对arbitrary object做generic serialize。prepared exact3 frames、committed4、rejected2；trailing bytes、state/revision不符、owner/ledger/command/codec/digest漂移为`STORAGE_CORRUPT`。direct rejected为ledger revision1；prepared为r1；committed/rejected after intent为r2。committed receipt中任何`receiptRef/mutationReceiptRef`必须exact等于`{kind:"admin-mutation-receipt",id:ledgerId,revision:2}`。

`execute`固定顺序：validate→ledger get→terminal replay/conflict→prepare once→prepared CAS→apply exact durable intent→committed/rejected finalize CAS→terminal return。prepared CAS loser丢弃本地intent并重读winner。apply response loss只可由same public command重进，读取prepared并重放same phase。finalize response loss读取terminal；不能再次apply。

### 4.6 Create/update resource phase

- create current `null`才合法；live→`RESOURCE_ALREADY_EXISTS`，tombstone→`RESOURCE_TOMBSTONED`。合法intent采Clock一次、构造revision1 active snapshot与live stored record；createdAt=updatedAt=reading.wallTimeMs。
- update current必须是same-owner exact live record。absent/cross-owner→`RESOURCE_NOT_FOUND`；tombstone→`RESOURCE_TOMBSTONED`；ref/expected/current drift→`REVISION_CONFLICT`；current revision2147483647→`CONTRACT_MISMATCH`。合法时prepare callback一次、Clock一次，保留createdAt/state，以wallTimeMs设updatedAt并构造revision+1 live record。
- prepared intent保存完整ClockReading、live stored-record bytes、resource codec identity、expected valueDigest与Store inputFingerprint。恢复可用stored-record codec重现相同bytes，但不能再运行domain definition/patch/Clock。
- StoreCommitReceipt必须ref kind/id、previousRevision、revision、valueDigest、inputFingerprint与prepared逐项相等。resource CAS race：create→`RESOURCE_ALREADY_EXISTS`；update→`REVISION_CONFLICT`，只含same-owner safe currentRevision。malformed success→`STORAGE_CORRUPT`。
- receipt snapshot只来自committed live record；receiptRef为ledger r2；无replay flag。resource row不是receipt owner，后续mutation不能影响旧ledger。

## 5. Contract

### CTR-ITEM-06-001

- **Surface：** internal canonical create command、shared ledger、typed live stored-record与`AdminMutationService.create`。
- **输入 / 输出：** factory-bound owner/kind/policy/Store/Clock/codec + typed canonical definition/changed digest/key → ledger prepared r1、resource live revision1、ledger committed r2与frozen `AdminMutationReceipt`。
- **稳定错误：** `ADMIN_INPUT_INVALID`、`RESOURCE_ALREADY_EXISTS`、`RESOURCE_TOMBSTONED`、`IDEMPOTENCY_CONFLICT`、`CONTRACT_MISMATCH`；ITEM-02 `CLOCK_UNSAFE/STORAGE_CORRUPT/STORAGE_UNAVAILABLE`原样保持。
- **Mock / 消费方：** synthetic typed codec、deterministic Clock、accepted AtomicStore；14个domain Admin service与ITEM-27 collection registration。Mock不声称real Host durability。
- **版本：** create command、stored-record、ledger、receipt schema均1；preimage/owner/state/error改变为breaking review。

### CTR-ITEM-06-002

- **Surface：** internal canonical update command、shared ledger与`AdminMutationService.update`。
- **输入 / 输出：** exact live ref/same expectedRevision、typed patch fingerprint/changed digest/key、lazy typed preparation → revision+1 live stored record与original durable receipt。
- **稳定错误：** `ADMIN_INPUT_INVALID`、`RESOURCE_NOT_FOUND`、`RESOURCE_TOMBSTONED`、`REVISION_CONFLICT`、`IDEMPOTENCY_CONFLICT`、`CONTRACT_MISMATCH`；ITEM-02 Clock/Store errors原样保持。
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
- **稳定错误：** `NOT_FOUND`、`REVISION_CONFLICT`、`IDEMPOTENCY_CONFLICT`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE`；本任务只在已证明domain事实后映射Admin conflict。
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

`FX-ITEM-06-001`顶层closed字段恰好`schemaVersion,commandVectors,storedRecordVectors,ledgerCases,crashCases,concurrencyCases,invalidCases`。literal SHA和canonical hex由test-only Node crypto离线写入fixture，运行时不得用production helper动态改expected。fixture必须包含create/update/delete三种ledger identity与terminal receipt kind；delete只用synthetic phase bytes验证shared ledger，不包含policy/guard/tombstone oracle（这些归FX-003）。不得放产品entity、secret、callback、owner凭据或路径。

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | valid create | prepared r1→live resource r1→committed r2；createdAt=updatedAt；exact receiptRef |
| `CASE-02` | exact update | resource r2；createdAt保留、updatedAt取首次reading；receipt frozen |
| `CASE-03` | command vectors | create/update/delete改变owner/kind/target/payload/revision/policy/capability/key/changed digest | 对应fingerprint改变；literal vector exact |
| `CASE-04` | malformed/extra/coerced input或public authority override | `ADMIN_INPUT_INVALID`；ledger/resource/Clock/preparer 0 |
| `CASE-05` | live/tombstone outer codec roundtrip与caller mutation | exact bytes、deep-frozen、no alias；tag/codec/cross-link drift corrupt |
| `CASE-06` | create existing/tombstone；update absent/foreign/tombstone/stale | exact stable rejected r1；Clock/preparer 0 |
| `CASE-07` | same key/same fingerprint replay；A→B→A | original byte-equivalent terminal；无resource revision增加 |
| `CASE-08` | same ledger identity/different fingerprint | `IDEMPOTENCY_CONFLICT`；resource/Clock/preparer 0 |
| `CASE-09` | same-key concurrent absent ledger | 一个prepared winner；其他重读；最终同receipt |
| `CASE-10` | two updates different keys/same expected revision | 一committed、一rejected r2 conflict；无last-write-wins |
| `CASE-11` | after prepared response loss | retry不prepare/Clock，只applydurable intent |
| `CASE-12` | resource commit response loss | same StoreCommit replay原receipt，不生成revision+1 |
| `CASE-13` | ledger finalize response loss | retry只读terminal，不apply |
| `CASE-14` | synthetic delete phase through shared ledger | commandKind delete使用同一r1→r2 reducer，receipt bytes长期replay，无第二cache |
| `CASE-15` | Clock/Store stable error与malformed success | RuntimeHostError保持；malformed success corrupt且不finalize |
| `CASE-16` | update current revision2147483647 | Clock/preparer/ledger前`CONTRACT_MISMATCH`，不overflow |
| `CASE-17` | source scan | 无第二SHA/error/type/ledger、null tombstone、Date/random/Map durability或未来delete implementation |

### 必跑命令

全部`cwd=/Users/yijunwang/code/prologue`，expected exit0：

```bash
corepack pnpm exec vitest run packages/sdk/test/item-06/mutation-service.test.ts
```

```bash
corepack pnpm exec tsc -p packages/sdk/tsconfig.json --noEmit
```

```bash
corepack pnpm exec tsc --noEmit --strict --skipLibCheck --target ES2022 --module NodeNext --moduleResolution NodeNext --types node,vitest/globals packages/sdk/src/kernel/admin/commands.ts packages/sdk/src/kernel/admin/stored-record.ts packages/sdk/src/kernel/admin/mutation-service.ts packages/sdk/test/item-06/mutation-service.test.ts
```

当前无配置好的lint script；不为本WO引入依赖。

### Definition of Done

- [ ] `DOD-01` 恰好五个allowlist文件修改，无public/domain/delete/query输出。
- [ ] `DOD-02` command/target/delete-payload/ledger/phase vectors与fixture exact，只调用accepted SHA。
- [ ] `DOD-03` `AdminStoredRecord`唯一outer codec覆盖live/tombstone roundtrip、canonicality/cross-link/immutability；create/update不使用null且不复活tombstone。
- [ ] `DOD-04` shared ledger覆盖三command kind、direct rejected r1、prepared r1、committed/rejected r2、A→B→A和原receipt bytes；无第二cache/last receipt。
- [ ] `DOD-05` create/update Clock/CAS/receipt proof、三crash window、same/different-key并发与owner isolation全部通过。
- [ ] `DOD-06` stable Admin/RuntimeHost errors与redaction通过；代码搜索无重复primitive/system time/random/Map durability。
- [ ] `DOD-07` 三条必跑命令全部exit0，focused test不加载未来query/delete files。

## 8. 失败与恢复

- validation/canonicalization失败在ledger前，零durable影响。
- ledger absent可重试完整command；prepared只能重放exact phase；terminal只返回原fact。exception或当前resource最新版都不能重建旧结果。
- `STORAGE_UNAVAILABLE`按ITEM-02策略由调用方显式same-command重试；`STORAGE_CORRUPT`不删row、不重建intent；`CLOCK_UNSAFE`不fallback。
- committed resource与terminal ledger不可回滚/覆盖。补偿只能是具体领域新的typed command/new key/new revision；本WO不实现recreate。
- 实现若需要改变Port/public Contract、preimage、state machine、stored-record owner、error/recovery或allowlist，立即停止并先修订设计。
- rollback只限本WO五个文件，不覆盖并行或用户改动。

## 9. 开工顺序

1. 页首必须`ready/ready`；当前blocked时零产品写入。
2. 确认全部前置完成，核对实际export/signature/canonical rules；漂移即停。
3. 先实现commands exact vectors，再实现stored-record codec，再实现shared ledger，最后接create/update phase。
4. 只写五个allowlist文件，运行第7节三条命令；不得删case或改fixture expected制造通过。
5. 交付只报告五个文件、命令结果和真实未决项；维护者审查后更新状态。
