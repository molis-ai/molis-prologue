# WO-ITEM-06-004 技术任务书

> 这是本 Work Order 的唯一开工入口。delete/tombstone 与“Contract明确无active reference create path”的production adapter设计均已闭合；执行只等待页首列出的accepted predecessor source，不再反向等待任何领域registration。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-06` / `ACT-ITEM-06-004` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |

**实现验收：** 本任务已更新为 `ready / done`。六文件 allowlist 已完成；focused Vitest 22/22、strict TypeScript 与 scoped boundary 检查均通过。独立 Grok 复审确认三类 delete policy、no-active declaration/adapter、WO-002 shared ledger 控制序、tombstone codec/preimage、reference truth、CAS/幂等/并发/四个 crash window、错误归属与 redaction 均符合 Contract；live revision `2147483646` 可删除至最大值，`2147483647` 连续调用均为 fresh nonterminal `CONTRACT_MISMATCH` 且 ledger/reference effect 为 0。未决项为无。独立切片 [`WO-ITEM-06-004-A`](./WO-ITEM-06-004-A.md) 已验收 `DeletePolicy` 三字面。独立切片 [`WO-ITEM-06-004-B`](./WO-ITEM-06-004-B.md) 已验收 `AdminDeleteCapability` 二字面。本页状态不变。不得把 008 / 010 整页标 ready。

本WO自己交付唯一production `createNoActiveReferenceTruthAdapter`，以scripted linearization + real AtomicStore contract test验收target-row语义，从而没有Model registration互等。已有active relation的kind仍必须由领域owner交付真实transaction adapter：ITEM-23在`packages/sdk/src/artifact/ports/admin-reference-truth.ts`与`packages/sdk/src/artifact/adapters/host-artifact-reference-truth.ts`接入其relation repository transaction；ITEM-27在`packages/sdk/src/app-data/ports/admin-reference-truth.ts`、`packages/sdk/src/app-data/adapters/host-admin-reference-truth.ts`与`crates/prologue-storage/src/app_data/admin_reference_truth.rs`接入现有AppData transaction owner。它们只阻塞各自registration activation/conformance，不阻塞本WO；scripted active-relation adapter仍不得冒充真实原子性。

## 1. 功能与目标

实现typed Admin delete/unregister的唯一generic机制：public只提交exact ref、同值expected revision与idempotency key；Runtime注入owner，domain registration固定delete capability/policy。存在active relation时，domain已有relation/repository owner注入窄reference truth adapter；owner Contract明确不存在任何active reference create path时，registration硬编码declaration并消费本WO唯一production target-row adapter。系统复用WO-002的同一durable ledger，把live revision N变为typed minimal tombstone revision N+1并返回可长期重放的`AdminDeleteReceipt`。

用户结果：

- `preserve_frozen_snapshot`：删除成功；已签发frozen snapshot在attachment/capability仍满足时继续，不能换latest；
- `revoke_on_next_use`：删除成功；已dispatch effect truth不改写，下一次未dispatch use由WO-005返回`RESOURCE_REVOKED`；
- `deny_while_referenced`：active reference存在时原子拒绝；count=0时，reference add与delete只能一方先线性化；
- Contract-declared no-active kind：不造global index或等待domain adapter，guard固定为0/0且只对target row做durable CAS；不声称cross-record reference原子性；
- duplicate delete、A→B→A、prepare/apply/finalize response loss都由shared ledger返回原terminal fact；
- tombstone无definition/body/secret/auth/callback/owner/reference IDs/path，不能被create/update复活或原地回滚。

## 2. 必要背景与系统边界

### Accepted前置

| 前置 | 本任务消费 |
|---|---|
| WO-ITEM-02-001 | `packages/sdk/src/kernel/sha256.ts`唯一同步SHA |
| WO-ITEM-02-002 | `packages/sdk/src/host/contract.ts`拥有真实AtomicStore command/codec/receipt types；identity alias仅是compatibility re-export |
| WO-ITEM-02-002-D | `packages/sdk/src/kernel/identity.ts`拥有`ExactRef/OwnerScope`唯一declaration与owner canonical truth |
| WO-ITEM-02-002-E | `packages/sdk/src/kernel/runtime-error.ts`拥有Runtime error types/policy/factory；`host/errors.ts`仅compatibility re-export |
| WO-ITEM-02-003 | `packages/sdk/src/storage/atomic-store.ts`的CTR-ITEM-02-003 `1.0.0-rc.16` typed Store、commit fingerprint与Store errors |
| WO-ITEM-06-001 | 唯一AdminError factory、exact-ref canonical bytes、immutable snapshot |
| WO-ITEM-06-002 | 已`done/accepted`的`CanonicalAdminDeleteCommand`、`AdminStoredRecord/AdminTombstone` types、唯一outer codec、`AdminMutationLedger`、`AdminDeleteReceipt` |
| Item Contract `1.0.0-rc.9` / Behavior `1.0.0-rc.10` | capability/policy/error唯一触发、shared-ledger state、same-owner tombstone、active-reference linearization与no-active declaration factory |

任一actual export或schema与本文不同即停止；ACT-004不能修改predecessor source来临时补接口。

### Owner边界

- domain registration唯一固定`kind,deleteCapability,deletePolicy,storedRecordCodec`；App/executor不能覆盖。
- WO-002唯一拥有command identity、ledger codec/reducer和terminal receipt persistence；本任务只调用`ledger.execute`。
- 本任务拥有pure capability/policy verdict、tombstone codec/fingerprint、delete phase codec/orchestration，以及唯一generic `NoActiveReferenceDeclaration` validator + target-row production adapter factory。
- 有active create path时，domain现有relation/repository application owner拥有reference truth与真实transaction；本任务不存reference graph、不扫描其他领域。无active create path时，domain只拥有source-hardcoded declaration，本WO factory只提交target row。
- WO-005/future execution owner根据tombstone policy处理frozen use；本任务不执行callback/effect。

### 明确不做

- 不物理purge、GC、级联删除、secure key destroy、blob cleanup、audit/event delivery或recreate。
- 不实现domain relation/index/repository、public facade、query/freeze/attachment或registration；不替domain判断是否存在active create path。
- 不使用AtomicStore `value:null`，不建第二ledger/receipt cache/global reverse index，不用JS mutex/Map/lease模拟cross-record transaction。
- 不读取Date/random/environment/path，不把MemoryHost scripted race称为production proof。

## 3. 架构位置与调用链

```text
App adapter
→ concrete domain facade
→ domain application Admin service
   ├─ Runtime OwnerScope
   ├─ registration-fixed capability/policy/storedRecordCodec
   └─ exact one AdminReferenceTruthAdapter
      ├─ active path: domain-existing transaction adapter
      └─ no-active path: ITEM-06 factory + registration-hardcoded declaration
→ canonicalizeAdminDeleteCommand（WO-002）
→ shared AdminMutationLedger.execute（WO-002）
   ├─ prepare：current live read → reference inspect → policy verdict → typed tombstone intent
   ├─ apply：active adapter guarded transaction，或no-active adapter target-row CAS
   └─ finalize：same ledger committed/rejected terminal
→ immutable AdminDeleteReceipt
→ future WO-005 frozen-use resolution / optional ITEM-24 async audit projection
```

| 文件 | 唯一职责 | 副作用 |
|---|---|---|
| `delete-policy.ts` | capability/policy exact types、reference snapshot/result/Port、pure verdict | pure；Port interface不持久化第二truth |
| `no-active-reference.ts` | closed declaration validation/fingerprint与唯一target-row production adapter factory | 只调用同factory AtomicStore `commit`；不读/写第二row |
| `tombstone.ts` | minimal tombstone constructor、canonical bytes/fingerprint、nested codec | pure；只调用accepted SHA/exact-ref |
| `delete-service.ts` | shared ledger prepare/apply/finalize driver与stable error mapping | I/O为Store get、shared ledger和domain reference adapter |
| `delete-policies-v1.json` | capability/policy/tombstone/replay/crash/race exact oracle | synthetic/project-owned |
| `delete-policy.test.ts` | focused contract tests + scripted active-relation adapter + production no-active factory/real Store seam | scripted分支不代替active-relation production evidence |

## 4. 技术逻辑

### 4.1 Exact internal surface

```ts
// delete-policy.ts
export interface ReferenceGuardSnapshot<K extends string> {
  readonly targetRef: ExactRef<K>;
  readonly guardRevision: number;
  readonly referenceCount: number;
  readonly referenceSetDigest: `sha256:${string}`;
}

export type DeletePolicyVerdict<K extends string> =
  | Readonly<{ outcome: "allow_tombstone"; policy: DeletePolicy; guard: ReferenceGuardSnapshot<K> }>
  | Readonly<{ outcome: "deny_in_use"; policy: "deny_while_referenced";
      guard: ReferenceGuardSnapshot<K>; error: AdminError }>;

export function evaluateDeletePolicy<K extends string>(input: Readonly<{
  policy: DeletePolicy;
  guard: ReferenceGuardSnapshot<K>;
}>): DeletePolicyVerdict<K>;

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
```

```ts
// no-active-reference.ts
export interface NoActiveReferenceDeclaration<K extends string> {
  readonly schemaVersion: 1;
  readonly kind: K;
  readonly registrationVersion: number;
  readonly contractId: string;
  readonly activeReferenceCreatePaths: "none";
}

export function createNoActiveReferenceTruthAdapter<K extends string, T>(
  options: Readonly<{
    owner: OwnerScope;
    store: AtomicStorePort;
    declaration: NoActiveReferenceDeclaration<K>;
  }>,
): AdminReferenceTruthAdapter<K, T>;
```

```ts
// tombstone.ts
export function createAdminTombstone<K extends string>(input: Readonly<{
  previous: AdminSnapshot<K, unknown>;
  policy: DeletePolicy;
  guard: ReferenceGuardSnapshot<K>;
  commandFingerprint: `sha256:${string}`;
  mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
}>): AdminTombstone<K>;

export function createAdminTombstoneCodec<K extends string>(
  kind: K,
): AdminNestedTombstoneCodec<K>;
```

```ts
// delete-service.ts
export interface AdminDeleteService<K extends string> {
  delete(input: Readonly<{
    ref: ExactRef<K>;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<AdminDeleteReceipt<K>>;
}

export function createAdminDeleteService<K extends string, T>(options: Readonly<{
  owner: OwnerScope;
  resourceKind: K;
  deleteCapability: AdminDeleteCapability;
  deletePolicy: DeletePolicy;
  ledger: AdminMutationLedger;
  store: AtomicStorePort;
  storedRecordCodec: CanonicalStoreCodec<AdminStoredRecord<K, T>>;
  referenceTruth: AdminReferenceTruthAdapter<K, T>;
}>): AdminDeleteService<K>;
```

Import owner固定：`ExactRef/OwnerScope`只从`../identity.js` type-import；`AtomicStorePort/CanonicalStoreCodec/StoreCommit/StoreCommitReceipt`只从`../../host/contract.js` type-import；`RuntimeHostError` type与`createRuntimeHostError`只从`../runtime-error.js`消费，`host/errors.ts`仅是compatibility re-export；`AdminError/createAdminError`只从`./errors.js`；`validateExactRef/canonicalExactRefBytes`只从`./exact-ref.js`；`AdminSnapshot`只从`./snapshot.js`；capability/policy/delete command/digest只从`./commands.js`；`AdminStoredRecord/AdminTombstone/AdminNestedTombstoneCodec/createTombstoneAdminStoredRecord`只从`./stored-record.js`；`AdminMutationLedger/AdminDeleteReceipt`只从`./mutation-service.js`；`sha256Digest`只从`../sha256.js`；`computeAtomicCommitFingerprint`只从accepted`../../storage/atomic-store.js`。不得重声明、复制或用近似helper替换。

所有options/method/result是plain closed exact object；输入/输出detached/deep-frozen。Port methods和codec functions可保留引用但不进入digest、tombstone、receipt或log。public delete中出现owner/app/principal/policy/capability/guard/count/digest/phase/receipt override一律`ADMIN_INPUT_INVALID`且所有Port call0。

### 4.2 Reference truth Port的不可破坏Contract

`inspect`返回bounded snapshot：target ref exact；guardRevision integer `0..2147483647`；referenceCount integer `0..2147483647`；digest exact lowercase SHA。它不返回reference ID、owner、body或repository handle。

inspect throw accepted RuntimeHostError时原样退出且ledger保持absent；unknown throw、malformed/extra result、target ref或digest drift为`CONTRACT_MISMATCH`且不写direct rejected ledger。只有合法guard上的deterministic capability/policy/resource verdict才写shared rejected terminal，防止修复broken adapter后仍被旧contract error永久遮蔽。

存在active reference create path时，`commitTombstone`必须由领域现有relation/repository owner实现，并保证：

1. 在同一个transaction/linearization owner内复验current owner-bound target仍为prepared live revision、guardRevision/referenceCount/referenceSetDigest exact相同；
2. `deny_while_referenced`只在count仍为0时提交；
3. 将传入的exact non-null `AdminStoredRecord.tombstone` StoreCommit与transaction idempotency receipt一起提交；
4. reference add/remove也通过同一owner：add必须在transaction内验证target仍live；delete先赢后add返回domain映射的`RESOURCE_TOMBSTONED`；
5. same resourcePhaseKey+inputFingerprint重放返回byte-equivalent原Store receipt；异fingerprint为accepted idempotency/contract error；
6. 结果只能使用第4.1节closed union。deterministic race不throw；真实storage/transaction unavailable/corrupt使用其accepted RuntimeHostError factory。

result mapping固定：`references_present→RESOURCE_IN_USE`；`guard_changed→REVISION_CONFLICT`（不带current resource revision）；`resource_conflict→REVISION_CONFLICT`（只可带same-owner safe currentRevision）；`target_tombstoned→RESOURCE_TOMBSTONED`。`committed`必须返回与prepared guard逐字段相同的`committedGuard`；否则`STORAGE_CORRUPT`。

普通AtomicStore read后commit、process lock、lease只锁delete caller、eventual index或测试barrier都不满足active-relation语义。此Port不授权ITEM-06创建表/index；唯一target-row例外只在第4.3节的closed declaration成立时适用。

### 4.3 No-active declaration 与唯一production factory

`NoActiveReferenceDeclaration`是source-internal registration事实，不是App/public command、environment、runtime option、fixture override或mutable config。own enumerable keys必须恰好按语义为`schemaVersion,kind,registrationVersion,contractId,activeReferenceCreatePaths`；`schemaVersion=1`，`kind`为factory generic exact kind，`registrationVersion`为integer `1..2147483647`，`contractId`匹配`^CTR-ITEM-[0-9]{2}-[0-9]{3}$`，最后一项exact为`"none"`。缺失/extra/symbol/inherited/accessor/class/proxy/coercion/显式undefined或store/owner/kind wiring drift均在factory构造时`CONTRACT_MISMATCH`，Store/ledger call 0；不能fallback为count 0。

`FRAME`为4-byte unsigned big-endian length + bytes；base10 registration version无符号、无前导零。两个digest均带`sha256:` + lowercase hex：

```text
declarationFingerprintPreimage =
  UTF8("prologue-admin-no-active-reference-declaration-v1\0")
  || FRAME(UTF8(kind))
  || FRAME(UTF8(base10RegistrationVersion))
  || FRAME(UTF8(contractId))
  || FRAME(UTF8("none"))

declarationFingerprint = "sha256:" + lowercaseHex(SHA256(declarationFingerprintPreimage))

referenceSetDigestPreimage =
  UTF8("prologue-admin-no-active-reference-set-v1\0")
  || FRAME(UTF8(declarationFingerprint))
  || FRAME(canonicalExactRefBytes(targetRef, kind))

referenceSetDigest = "sha256:" + lowercaseHex(SHA256(referenceSetDigestPreimage))
```

factory构造时copy/freeze declaration并关闭owner/store；不把declaration或fingerprint暴露给public result/error/log。`inspect` closed-validate `{targetRef,commandFingerprint}`，验证exact kind/ref和lowercase command SHA，返回detached/deep-frozen `{targetRef,guardRevision:0,referenceCount:0,referenceSetDigest}`；不调用Store，same declaration+target跨factory/restart byte-equivalent。

`commitTombstone` closed-validate input并逐项复验：policy为accepted三值之一；prepared target/ref、`0/0`和重算digest exact；commit owner等于factory owner，kind/id等于target，expectedRevision等于target revision，value必须为non-null typed tombstone，且`leaseKey/leaseFence`同时缺省。任何漂移在Store前`CONTRACT_MISMATCH`。合法调用恰好执行一次同一factory `store.commit(commit)`：accepted success映射`{outcome:"committed",storeReceipt,committedGuard:preparedCopy}`；accepted revision conflict映射`{outcome:"resource_conflict",currentRevision}`；其他accepted RuntimeHostError原样抛出；malformed success/unknown throw为accepted contract/storage failure。它永不返回`references_present|guard_changed|target_tombstoned`，不读/写第二row、不维护Map/index/receipt cache，也不声称`cross_record_reference_tombstone_atomicity`。

每个consumer registration必须在自己的owner Contract逐字证明当前没有active reference create path并硬编码declaration。Model可以使用该factory，因为purpose binding是stale-tolerant weak selector且frozen bundle是snapshot；`artifact`、`app-data-collection`已经有active relation，明确禁止使用。generic factory故意不内置会随domain变化的kind denylist；资格由owner Contract、registration source review和domain conformance共同约束，不能由“shape合法”推导。新增第一条active create path之前必须先由domain transaction owner替换adapter并更新Contract；旧declaration不能作为迁移宽限。

### 4.4 Capability与三policy唯一判定

错误优先级：method shape/ref/revision/key → canonical command/ledger replay/conflict → registration capability → current stored record → reference guard → policy → prepared commit。

- `deleteCapability="disabled"`唯一产生`DELETE_NOT_ALLOWED`。它通过shared ledger保存为direct rejected r1，resource/reference调用0。当前十四个正式registration均enabled；disabled synthetic case用于conformance。
- `preserve_frozen_snapshot`与`revoke_on_next_use`不因referenceCount>0拒绝，但guard仍需在commit线性化点exact复验，以确保receipt的`referenceCountAtCommit`真实。
- `deny_while_referenced` inspect count>0直接`RESOURCE_IN_USE` rejected r1；count0才prepare。commit前新增reference产生`references_present`，delete rejected r2且resource不变。
- `RESOURCE_REVOKED`不由本WO任何方法返回；唯一owner是WO-005对`revoke_on_next_use` tombstone执行下一次未dispatch frozen use。已dispatch effect truth仍由ITEM-04/10 receipt拥有。

### 4.5 Minimal tombstone与nested codec

前置约束：previous ref revision只能`1..2147483646`；tombstone ref与previous同kind/id且revision+1；policy/guard/command digest exact；mutationReceiptRef exact为当前ledger ID revision2。tombstone不含owner、Clock、definition、referenceSetDigest、reference IDs、body或replay flag。

`FRAME`为4-byte unsigned big-endian length + bytes：

```text
tombstoneFingerprintPreimage =
  UTF8("prologue-admin-tombstone-v1\0")
  || FRAME(canonicalExactRefBytes(tombstoneRef, kind))
  || FRAME(canonicalExactRefBytes(previousRef, kind))
  || FRAME(UTF8(previousFingerprint))
  || FRAME(UTF8(policy))
  || FRAME(UTF8(base10ReferenceCountAtCommit))
  || FRAME(UTF8(commandFingerprint))
  || FRAME(canonicalExactRefBytes(mutationReceiptRef, "admin-mutation-receipt"))

tombstoneFingerprint = sha256Digest(tombstoneFingerprintPreimage)

tombstoneCanonicalBytes =
  UTF8("prologue-admin-tombstone-record-v1\0")
  || FRAME(tombstoneFingerprintPreimage)
  || FRAME(UTF8(tombstoneFingerprint))
```

nested codec ID=`admin-tombstone-${kind}`、version=1。decode必须parse exact frame/key order，重算fingerprint、复验refs/revisions/policy/count/digests并canonical re-encode；unknown/trailing/drift为`STORAGE_CORRUPT`。生产只调用accepted SHA，不复制算法或使用Node/WebCrypto。

### 4.6 Delete phase intent与shared ledger

`createAdminDeleteService`先调用WO-002 `canonicalizeAdminDeleteCommand`。ledger receipt ref可在prepare前确定为`{kind:"admin-mutation-receipt",id:command.ledgerId,revision:2}`。

delete phase codec ID=`admin-delete-phase-${kind}`、version1。prepared intent exact包含：command fingerprint/target/expected revision/policy/capability；full guard snapshot；full minimal tombstone；stored-record codec identity；tombstone record valueDigest；Store inputFingerprint；resourcePhaseKey。它不保存previous snapshot value，只保存tombstone中的previous fingerprint/ref。

传给reference adapter的StoreCommit必须逐字段为`{owner:factoryOwner,kind:resourceKind,id:ref.id,expectedRevision:ref.revision,value:createTombstoneAdminStoredRecord(tombstone),codec:storedRecordCodec,idempotencyKey:resourcePhaseKey,inputFingerprint}`；`leaseKey/leaseFence`均缺省。`inputFingerprint`只由accepted `computeAtomicCommitFingerprint`针对上述完整commit计算。prepared恢复重建后必须重新算出same valueDigest/inputFingerprint，否则`STORAGE_CORRUPT`且不调用adapter。

```text
guardJson =
  {"targetKind":kind,"targetId":id,"targetRevision":revision,
   "guardRevision":guardRevision,"referenceCount":referenceCount,
   "referenceSetDigest":referenceSetDigest}

commitJson =
  {"kind":kind,"id":id,"expectedRevision":expectedRevision,
   "codecId":storedRecordCodec.codecId,"codecVersion":storedRecordCodec.codecVersion,
   "valueDigest":valueDigest,"inputFingerprint":inputFingerprint,
   "resourcePhaseKey":resourcePhaseKey}

intentBytes = UTF8("prologue-admin-delete-intent-v1\0")
  || FRAME(UTF8(guardJson))
  || FRAME(UTF8(commitJson))
  || FRAME(tombstoneCodec.encode(tombstone))

receiptJson =
  {"previousKind":kind,"previousId":id,"previousRevision":previousRevision,
   "tombstoneKind":kind,"tombstoneId":id,"tombstoneRevision":tombstoneRevision,
   "policy":policy,"referenceCountAtCommit":referenceCount,
   "commandFingerprint":commandFingerprint,
   "mutationReceiptKind":"admin-mutation-receipt",
   "mutationReceiptId":ledgerId,"mutationReceiptRevision":2}

receiptBytes = UTF8("prologue-admin-delete-receipt-v1\0")
  || FRAME(UTF8(receiptJson))
```

phase codec双encode/decode/re-encode必须canonical。shared ledger是唯一terminal owner；reference transaction receipt只是apply proof，不是第二public receipt，不能用于A→B→A业务重建。

### 4.7 固定控制顺序

1. closed-validate input并canonicalize delete command；invalid为`ADMIN_INPUT_INVALID`，所有I/O 0。
2. shared ledger first：terminal same fingerprint返回原receipt/error；different fingerprint=`IDEMPOTENCY_CONFLICT`且resource/reference 0；prepared same fingerprint直接进入步骤6。
3. ledger absent且capability disabled→rejected r1 `DELETE_NOT_ALLOWED`，resource/reference 0。
4. Store get current union：null/foreign→`RESOURCE_NOT_FOUND`；tombstone→`RESOURCE_TOMBSTONED`；live ref/expected drift→`REVISION_CONFLICT`；这三类phase-allowlisted business verdict写shared ledger rejected r1且reference 0。exact live revision `2147483647`无法构造revision+1 tombstone，必须在reference inspect前以nonterminal `CONTRACT_MISMATCH`退出：ledger保持absent、reference 0，不得返回`{outcome:"rejected",error:CONTRACT_MISMATCH}`、扩大WO-002 delete allowlist或写rejected r1。same original delete identity不会到这里，因为步骤2已replay terminal。
5. exact live时调用referenceTruth.inspect一次并validate。RuntimeHost/contract failure按4.2退出且ledger仍absent；deny+count>0→`RESOURCE_IN_USE` rejected r1。否则构造tombstone/StoreCommit/intent并shared ledger prepared r1；prepared CAS loser丢弃本地guard并读winner。
6. 只从durable intent重建same StoreCommit，调用`referenceTruth.commitTombstone`一次。不能重新inspect、换guard/policy/count、重建别的tombstone或新key。
7. committed result逐项证明Store receipt/guard/valueDigest/inputFingerprint/ref/revision；构造receipt并shared ledger committed r2。deterministic result按4.2映射并rejected r2。Host unknown/corrupt/unavailable不finalize、不猜成功。
8. finalize response loss重读ledger；terminal返回原frozen fact。后续mutation、audit或frozen use不修改此row。

### 4.8 并发、crash与恢复

- same key/same fingerprint并发：一个ledger intent winner，所有caller最终同terminal；different fingerprint在ledger层拒绝。
- two deletes不同key/same revision：两者可prepared，guarded resource commit只允许一个；loser`RESOURCE_TOMBSTONED`，不能返回winner receipt。
- deny reference add vs delete：add先线性化→delete `RESOURCE_IN_USE`；delete先→add `RESOURCE_TOMBSTONED`；绝不双方成功。
- reference remove或non-deny reference mutation使prepared guard drift→delete `REVISION_CONFLICT`，原commandterminal rejected；caller刷新后用新key。
- before prepared crash：无intent，可重新判定。after prepared：只apply durable intent。guarded commit response loss：same phase由domain transaction owner返回原receipt；不能证明old/new则保持RuntimeHost error。after finalize：只读terminal。
- committed tombstone不可rollback/physical delete。领域若未来允许补偿，必须new explicit Contract/revision，不复活旧ref。

## 5. Contract

### CTR-ITEM-06-003

- **Surface：** internal`evaluateDeletePolicy`、`AdminReferenceTruthAdapter`、`NoActiveReferenceDeclaration/createNoActiveReferenceTruthAdapter`、tombstone codec/constructor与`AdminDeleteService.delete`；复用shared ledger/stored-record，不公开Store/reference handle/declaration。
- **输入 / 输出：** Runtime-bound owner + registration-fixed kind/capability/policy/codec +（active path的domain transaction adapter，或Contract-declared no-active factory）+ public exact ref/same revision/key → guarded revision+1 typed tombstone与immutable durable`AdminDeleteReceipt`，或terminal stable error。
- **稳定错误：** `ADMIN_INPUT_INVALID`、`RESOURCE_NOT_FOUND`、`REVISION_CONFLICT`、`RESOURCE_TOMBSTONED`、`RESOURCE_IN_USE`、`DELETE_NOT_ALLOWED`、`IDEMPOTENCY_CONFLICT`、`CONTRACT_MISMATCH`；不返回`RESOURCE_REVOKED`；Store/transaction RuntimeHost errors保持owner policy。
- **Mock / 消费方：** scripted active-relation adapter只证明generic orchestration；production no-active factory以real AtomicStore seam证明target-row语义；14个domain application services、ITEM-30 concrete compat与WO-005消费。active relation的production conformance仍必须有domain transaction proof。
- **版本：** delete command/tombstone/intent/receipt/declaration schema1；capability/policy/error trigger、guard/result union、declaration/digest preimage或linearization变化breaking/security review。

### CTR-ITEM-02-003

- **Surface：** accepted AtomicStore get、StoreCommit types/fingerprint与Store receipt proof；本WO不修改Port。
- **输入 / 输出：** owner-bound current union read与prepared non-null tombstone StoreCommit → exact revision+1 receipt；真正guarded commit由domain transaction adapter消费同typed commit。
- **稳定错误：** `REVISION_CONFLICT`、`IDEMPOTENCY_CONFLICT`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE`；unknown/malformed receipt不映射delete success。
- **Mock / 消费方：** deterministic Store/fault wrapper与real Host/domain transaction；delete service/repository adapter。Memory result不替代multi-process proof。
- **版本：** envelope1/`storage.atomic@1`；不使用Host null tombstone，不增加cross-record通用Port。

## 6. 行为与边界

| 类别 | 场景 | 固定结果 |
|---|---|---|
| Happy / BEH-001 | exact live + enabled + allow policy | same ledger r1→guarded typed tombstone→r2 receipt；all refs exact/frozen |
| Validation / BEH-002 | malformed/authority override | I/O 0，safe input error |
| Idempotency / BEH-004 | duplicate delete、A→B→A | original terminal；不重新inspect/commit，不加revision |
| Crash / BEH-005 | prepare/apply/finalize response loss | only durable intent/terminal recovery；unknown不猜 |
| Policy / BEH-007 | capability disabled；三policy×0/1/N refs | unique verdict/error；executor无选择 |
| No-active / BEH-007 | valid declaration、restart、target CAS conflict；invalid/public/mismatched declaration | 0/0 guard + stable digest + one target commit，或Store前`CONTRACT_MISMATCH`；无第二row/cross-record claim |
| Concurrency | two deletes；reference add/remove vs delete | exact result matrix；single linearization winner |
| Cancel/timeout | caller停止等待 | before I/O zero；after I/O只能absent/prepared/terminal，same-command retry |
| Redaction / BEH-010 | private marker在definition/reference/raw cause | tombstone/receipt/error/log无marker、owner、reference IDs |
| Frozen use | preserve/revoke/new resolve | 本WO只持久化policy；WO-005执行use；query/create/update见tombstone |

### 允许修改（恰好六个文件）

- `packages/sdk/src/kernel/admin/delete-policy.ts`
- `packages/sdk/src/kernel/admin/no-active-reference.ts`
- `packages/sdk/src/kernel/admin/tombstone.ts`
- `packages/sdk/src/kernel/admin/delete-service.ts`
- `packages/sdk/test/fixtures/item-06/delete-policies-v1.json`
- `packages/sdk/test/item-06/delete-policy.test.ts`

### 禁止修改

- WO-002 predecessor source：`commands.ts`、`stored-record.ts`、`mutation-service.ts`；缺seam时contract review，不偷改。
- ITEM-02、其他ITEM-06 source/test、domain registration/repository/transaction、package exports/API report与docs。
- 第二ledger/receipt owner/SHA/AdminError/ref/owner type/global index、Map/mutex/ordinary precheck、AtomicStore null tombstone、Date/random/path、definition/reference IDs持久化。

## 7. 验收

### FX-ITEM-06-003 exact schema

路径`packages/sdk/test/fixtures/item-06/delete-policies-v1.json`，top-level closed字段恰好：

```ts
interface DeletePoliciesFixtureV1 {
  readonly schemaVersion: 1;
  readonly kind: "synthetic-resource";
  readonly capabilityCases: readonly Readonly<{
    caseId: string; capability: "enabled" | "disabled";
    expected: "continue" | "DELETE_NOT_ALLOWED";
  }>[];
  readonly policyCases: readonly Readonly<{
    caseId: string; policy: DeletePolicy; referenceCount: number;
    guardRevision: number; referenceSetDigest: `sha256:${string}`;
    expectedDelete: "SUCCESS" | "RESOURCE_IN_USE";
    expectedFrozenUse: "preserve_exact" | "RESOURCE_REVOKED" | "no_active_reference";
  }>[];
  readonly tombstoneVectors: readonly Readonly<{
    caseId: string; previousRevision: number; commandFingerprint: `sha256:${string}`;
    previousFingerprint: `sha256:${string}`; mutationReceiptId: string;
    referenceCountAtCommit: number; expectedCanonicalHex: string;
    expectedTombstoneFingerprint: `sha256:${string}`;
  }>[];
  readonly replayCases: readonly Readonly<{
    caseId: string;
    crashPoint: "before_prepare" | "after_prepare" | "after_guarded_commit" | "after_finalize";
    commandRelation: "same_fingerprint" | "different_fingerprint" | "a_b_a";
    expectedCode: "SUCCESS" | "IDEMPOTENCY_CONFLICT" | "RESOURCE_IN_USE" | "RESOURCE_TOMBSTONED";
    expectedGuardCalls: number; expectedCommitCalls: number;
  }>[];
  readonly raceCases: readonly Readonly<{
    caseId: string;
    race: "delete-vs-delete" | "reference-add-vs-delete" | "reference-remove-vs-delete";
    winner: "delete" | "reference";
    expectedDelete: "SUCCESS" | "RESOURCE_IN_USE" | "RESOURCE_TOMBSTONED" | "REVISION_CONFLICT";
    expectedReference: "SUCCESS" | "RESOURCE_TOMBSTONED";
  }>[];
  readonly noActiveCases: readonly Readonly<{
    caseId: string;
    declarationVariant: "valid" | "extra-field" | "bad-kind" |
      "bad-registration-version" | "bad-contract-id" | "runtime-override";
    targetId: string;
    targetRevision: number;
    storeOutcome: "success" | "revision-conflict" | "unavailable" | "not-called";
    expectedCode: "SUCCESS" | "ADMIN_INPUT_INVALID" | "REVISION_CONFLICT" |
      "STORAGE_UNAVAILABLE" | "CONTRACT_MISMATCH";
    expectedGuardRevision: 0;
    expectedReferenceCount: 0;
    expectedStoreCommitCalls: 0 | 1;
    expectedDeclarationFingerprint?: `sha256:${string}`;
    expectedReferenceSetDigest?: `sha256:${string}`;
  }>[];
  readonly invalidCases: readonly Readonly<{
    caseId: string;
    variant: "extra-authority" | "ref-revision-mismatch" | "max-revision" |
      "guard-shape" | "guard-digest" | "guard-receipt-mismatch" |
      "store-receipt-mismatch" | "codec-nondeterministic" | "private-marker";
    expectedCode: "ADMIN_INPUT_INVALID" | "CONTRACT_MISMATCH" | "STORAGE_CORRUPT";
  }>[];
}
```

`noActiveCases`的两个optional digest字段只允许在`declarationVariant="valid"`时同时出现，其他variant必须同时absent；valid declaration固定`{schemaVersion:1,kind:"synthetic-resource",registrationVersion:1,contractId:"CTR-ITEM-06-003",activeReferenceCreatePaths:"none"}`，runtime-override case验证public/delete input不能注入或改变它。fixture至少覆盖capability两值、三policy各0/1/N refs、revision1/2147483646/2147483647、三种digest drift、四crash point、same/different/A→B→A、two delete与reference add/remove race，以及no-active success/restart/revision-conflict/unavailable/六种declaration variant。revision `2147483647`的focused driver还必须断言shared ledger仍absent、ledger commit 0、reference inspect/commit 0，并以same command重试证明它不会replay terminal row。literal SHA/hex用test-only Node crypto离线写入；运行时不动态生成expected。无definition、reference IDs、owner、secret、prompt、path或真实Host token。

### Focused cases

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | capability disabled | shared ledger rejected r1 `DELETE_NOT_ALLOWED`；resource/reference 0 |
| `CASE-02` | preserve + refs | guarded tombstone成功；count exact；future preserve |
| `CASE-03` | revoke + refs | guarded tombstone成功；future next-use revoked；delete不返回revoked |
| `CASE-04` | deny + count1/N | rejected r1 `RESOURCE_IN_USE`；resource不变 |
| `CASE-05` | deny + count0 | exact guard/resource one linearization commit |
| `CASE-06` | reference add vs deny delete | 恰好一侧成功；无0-count穿透 |
| `CASE-07` | reference remove/guard drift | `REVISION_CONFLICT`；prepared guard不替换 |
| `CASE-08` | two deletes same revision/different key | 一个success，loser`RESOURCE_TOMBSTONED`；无winner receipt leak |
| `CASE-09` | same key/same fingerprint、A→B→A | original receipt/error；guard/commit不重复 |
| `CASE-10` | same identity/different target/revision/policy/capability | `IDEMPOTENCY_CONFLICT`；resource/reference 0 |
| `CASE-11` | prepare/apply/finalize response loss | exact shared-ledger recovery；无第二tombstone/revision |
| `CASE-12` | absent/foreign/stale/already tombstoned different key | not-found/conflict/tombstoned exact；无owner/body leak |
| `CASE-13` | revision2147483646/2147483647 | 前者生成max ref；后者reference前nonterminal `CONTRACT_MISMATCH`、ledger保持absent且same-command retry重做safe check，不写rejected r1 |
| `CASE-14` | tombstone encode/decode/caller mutation | literal bytes/fingerprint exact；deep-frozen/no alias |
| `CASE-15` | malformed guard/result/Store receipt/digest drift | contract/storage fail closed；不finalize |
| `CASE-16` | private marker | tombstone/receipt/error/log无marker/reference IDs |
| `CASE-17` | RuntimeHost error | accepted policy原样；unknown不猜success |
| `CASE-18` | valid no-active declaration + exact target | literal declaration/reference digest exact；inspect Store 0；commit Store恰好1并返回0/0 guard |
| `CASE-19` | same declaration+target new factory/restart | guard byte-equivalent；无persisted adapter state/Map/cache |
| `CASE-20` | target revision conflict / unavailable | conflict映射`REVISION_CONFLICT`；accepted unavailable原样；均无第二row |
| `CASE-21` | malformed/extra/mismatched declaration；public delete declaration override | 前者factory Store/ledger 0且`CONTRACT_MISMATCH`；后者command所有I/O 0且`ADMIN_INPUT_INVALID`；无count=0 fallback |
| `CASE-22` | source scan | 无第二ledger/index/SHA/error/type、null tombstone、Map/mutex/Date/random/path；factory只在唯一文件定义；本WO不编码domain kind denylist |

### 必跑命令

全部`cwd=/Users/yijunwang/code/prologue`、network off、expected exit0；使用仓库已安装的Node/Vitest/TypeScript direct argv，不调用package manager，不创建cache/coverage/snapshot/evidence：

```text
["node","node_modules/vitest/vitest.mjs","run","--no-cache",
 "packages/sdk/test/item-06/delete-policy.test.ts"]
```

```text
["node","node_modules/typescript/bin/tsc",
 "--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess",
 "--exactOptionalPropertyTypes","--useUnknownInCatchVariables",
 "--verbatimModuleSyntax","--isolatedModules","--noEmitOnError",
 "--forceConsistentCasingInFileNames","--skipLibCheck","false",
 "--target","ES2024","--module","NodeNext","--moduleResolution","NodeNext",
 "--lib","ES2024,DOM,DOM.Iterable","--types","node,vitest","--resolveJsonModule",
 "packages/sdk/src/kernel/admin/delete-policy.ts",
 "packages/sdk/src/kernel/admin/no-active-reference.ts",
 "packages/sdk/src/kernel/admin/tombstone.ts",
 "packages/sdk/src/kernel/admin/delete-service.ts",
 "packages/sdk/test/item-06/delete-policy.test.ts"]
```

当前无配置好的lint script；不为本WO引入依赖。Item聚合与SDK typecheck由维护者集成时另跑。

### Definition of Done

- [x] `DOD-01` 页首三个done predecessor复核无漂移、WO-ITEM-06-001/002新近accepted；恰好六个allowlist文件修改，不等待任何domain registration/adapter。
- [x] `DOD-02` delete复用WO-002唯一command/ledger/stored-record与terminal receipt owner，无predecessor patch或第二cache。
- [x] `DOD-03` capability/error唯一触发、三policy、minimal tombstone exact bytes/fingerprint与deep immutability通过。
- [x] `DOD-04` active path的scripted adapter证明generic guarded control order；production no-active factory exact验证declaration、稳定产生0/0 guard且只提交target row，明确不声称active relation原子性。
- [x] `DOD-05` four crash windows、same/different/A→B→A、two deletes与Store/guard proof全部通过。
- [x] `DOD-06` tombstone/receipt/error/log无definition/private/reference IDs/owner，`RESOURCE_REVOKED`只留给WO-005。
- [x] `DOD-07` 两条focused命令与集成typecheck/test全部exit0；production no-active factory通过real Store seam，scripted adapter未被当作active-relation production evidence。

## 8. 失败与恢复

- 历史 blocker `WO-ITEM-06-002` source已`done/accepted`；本WO仍不要求领域owner实现registration/reference transaction adapter。
- validation/direct rejection在prepared前，只有可重放的ledger rejected terminal或零状态；不写resource。
- prepared后只信durable intent与domain transaction fact；不重新inspect/换guard/policy/tombstone/key。
- guarded commit outcome unknown时以same phase key向同一transaction owner对账。无法证明old/new保持RuntimeHost error；不返回success、不建revision+2。
- committed tombstone与ledger terminal不可回滚/物理删除/改写。补偿必须future explicit Contract/new revision。
- 若实现需要改变Port/public Contract、preimage、error trigger、linearization、file owner或allowlist，立即停止并先修订设计。
- rollback只限六个allowlist文件，不覆盖用户/并行改动。

## 9. 开工顺序

1. 页首与Item README已同步为`ready/done`；ITEM-02、WO-ITEM-06-001与WO-ITEM-06-002前置均已accepted，本WO已完成全部DoD。
2. 维护者已核对accepted WO-002 shared ledger/stored-record actual surface并完成本WO验收；不再重放历史状态切换。
3. 先实现pure policy与`no-active-reference.ts` declaration factory，再实现tombstone/delete service，最后fixture/test；只改六文件。
4. 运行第7节命令；active relation race用scripted linearization验证generic control order，no-active production factory用real Store seam验证。不能删case、放宽declaration或把scripted证据升级为domain production proof。
5. 交付只报告六个文件、命令结果、no-active factory evidence与真实未决项；Artifact/AppData adapter仍由对应owner另行报告，不进入本WO DoD。
