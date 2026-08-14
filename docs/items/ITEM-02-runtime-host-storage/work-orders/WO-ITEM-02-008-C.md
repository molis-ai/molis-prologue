# WO-ITEM-02-008-C — Permission Snapshot Relation Host/SQLite Topology Delegation

> 本页是docs-only owner delegation：它冻结permission snapshot publication relation所需的最小Host/SQLite物理接缝，并把一次串行产品实现委托给后继WO-ITEM-12-009-A；本页不写产品、不实现snapshot aggregate/context-current/GC。后继现已独立`done/accepted`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-008-C` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | `accepted`；docs-only correction，产品execution allowlist为空 |
| 优先级 / Milestone | `P0` / `M3` |
| 唯一目的 | 为WO-ITEM-12-009 `BLOCK-12-009-05` relation半边登记optional exact4 Host topology、真实SQLite publication marker/edge/guard schema与一次性shared+semantic union31 |
| 迁移分类 | `全新实现`；Adeptify两轮窄域调研只借鉴`BEGIN IMMEDIATE`与retained receipt，复制/vendor文件数=`0` |

## 1. 功能与目标

WO-ITEM-12-004-A已交付唯一permission-rule-set definition content digest，但accepted `AtomicStorePort.commit`一次只能写一个row。Permission snapshot publication必须让一个revision-1 snapshot row和它的全部`snapshot → permission-rule-set exact ref` edges在同一线性化点可见；这些edges只保护content dependency，不表示任何context current。

本页只把这条relation transaction所需的Host/SQLite physical seam冻结给ITEM-12；后继WO-ITEM-12-009-A已据此独立完成实现、重启恢复与真实验证并`done/accepted`。本页产品allowlist为空，仍以docs-only边界独立`done/accepted`。

## 2. 必要背景与系统边界

现有`createNoActiveReferenceTruthAdapter`也必须在第一条edge create path实现前被替换：reference inspect/add/remove、ITEM-06 `AdminReferenceTruthAdapter.commitTombstone`与future GC必须共用ITEM-12语义relation owner；ITEM-02只拥有SQLite connection/schema、typed physical transaction、Host command/bridge与ACL。禁止generic `commitMany`、JS mutex/Map、普通read-then-commit、扫snapshot row、第二reverse-index truth或第15 Admin kind。

明确非目标：完整`PermissionSnapshotValueV1` codec/source resolver/subset、context-current attach/replace/revalidate、public facade/API Report、retention proof、release/GC、PolicyReceipt/sandbox/Effect、Mock security claim与任何产品实现。

Compatibility pin：permission-rule-set `registrationVersion`与outer stored-record `codecVersion`继续exact `1`；snapshot definition、Admin live/tombstone、mutation intent/receipt及ledger bytes/schema都不变。本relation security review不靠codec bump表达，union31没有generic旧row/ledger migration owner。既有v1 live/tombstone必须继续解码，既有prepared/committed ledger必须继续same-command replay。Accepted WO-ITEM-12-009-A已先修CTR-ITEM-12-006：`createPermissionRuleSetAdminRegistration` closed input从`{owner,store,clock}`变为required exact `{owner,store,clock,referenceTruth}`，其中`referenceTruth`必须是`AdminReferenceTruthAdapter<"permission-rule-set",PermissionRuleSetDefinitionV1>`；无default、optional、overload或no-active fallback。Production只由internal `createTauriPermissionSnapshotRelation` factory产生relation Port并显式注入；existing 14/8 Memory test显式注入deterministic count-zero test double，只证明Admin orchestration、不声明Host/SQLite durability。Current governance/API-report中`@prologue/sdk/host/tauri` entrypoint仍为`unavailable`；本delegation虽修改其internal source owner文件，但不激活entrypoint、不改`PrologueHost` field/package/API Report，未来激活只归release owner。

Adeptify第一轮定位到`artifact-lifecycle.ts → commitAtomic → rust/storage/router_atomic.rs`的`BEGIN IMMEDIATE`，另有`secure_content.rs`一对一ref与association/governor owner；没有统一durable active-reference graph、guarded tombstone或publication marker。第二轮对比确认generic `commitAtomic`正是本Contract禁止的commitMany，secure ref/association/current relation也不是snapshot dependency owner；只借鉴transaction与operation-id/request-hash/retained receipt原则。参考路径包括`adeptify-next/client-core/ts/public-api/runtime/artifact-lifecycle.ts`、`rust/storage/src/router_atomic.rs`、`rust/storage/src/sqlite/migrations.rs`、`artifact/association-operation/association-mutation-owner.ts`与`artifact/library/governance/artifact-governor-owner.ts`；不复制源码。

## 3. 架构位置与调用链

```text
future ITEM-12 snapshot issuer
→ permissionSnapshotRelation.publish(candidate row bytes + exact rule-set bindings)
→ typed Tauri command + native live-target preflight
→ one SQLite BEGIN IMMEDIATE
→ atomic snapshot row + publication marker + all edges + guard heads + retained receipts

future ITEM-12 get
→ permissionSnapshotRelation.get(exact ref)
→ marker + row + full edge-set consistency read

permission-rule-set Admin delete
→ shared Admin ledger prepared-r1
→ reference inspect / exact guarded tombstone command
→ same SQLite relation transaction
→ replayed result
→ shared Admin ledger committed/rejected-r2
```

## 4. 技术逻辑

### 4.1 Exact additive Host topology

Capability ID固定为`permission-snapshot-relation@1`。Exact command IDs按code-unit为：

1. `plugin:prologue-host|permission_rule_set_reference_inspect_v1`
2. `plugin:prologue-host|permission_rule_set_tombstone_v1`
3. `plugin:prologue-host|permission_snapshot_get_v1`
4. `plugin:prologue-host|permission_snapshot_publish_v1`

Exact TS bridge methods按code-unit为`permissionRuleSetReferenceInspect`、`permissionRuleSetTombstone`、`permissionSnapshotGet`、`permissionSnapshotPublish`，一一对应，无alias或generic invoke。Permission set identifier固定为`permission-snapshot-relation`，consumer显式授权字符串为`prologue-host:permission-snapshot-relation`，只含四个对应`allow-*-v1`。

WO-ITEM-12-009-A已从此前accepted 23 commands / 8 capabilities additive推进并验收27/9。`default16`、`authorized-root4`、`policy-receipt3`、`permission-snapshot-relation4`四组pairwise disjoint；新permission不获得storage/root/receipt/sandbox/file/process/network/core/fs/shell/window/global authority。Missing capability/command在semantic method前失败；missing ACL在Rust handler/SQLite前失败。

四命令是最小闭集：

- `publish`负责create-or-verify row+edges并保留receipt；same-input replay就是response-loss/restart inspect，不再增加publication-inspect命令。
- `get`必须独立存在。它只从relation owner读取并核对publication marker；`PermissionSnapshotStorePort.get`不得调用generic `atomic_get_v1`。`permission-snapshot`同时成为ITEM-02 physical reserved kind：production `atomic_commit_v1`与`atomic_list_v1`在SQLite mutation/query前以既有`RUNTIME_OPTIONS_INVALID` fail closed，default16与command count不变；relation Rust transaction只能调用crate-private in-transaction helper。Generic `atomic_get_v1`可观察已存在/legacy raw row，但没有marker/edges、不能产生published candidate authority，zero-edge snapshot同样必须有marker。
- `reference inspect`只返回ITEM-06 exact target guard；`tombstone`只执行prepared guarded StoreCommit及closed outcome。
- 本切片没有release/remove/GC command或Port。Future retention Contract accepted后，GC只能扩展同一ITEM-12 owner、同一edge/guard/receipt truth并原子撤销edges+row；当前提前增加remove会让未冻结的Run/Effect/reconcile/audit retention失去保护。

#### 4.1.1 Closed wire DTO

Existing outer request/success/error envelope schema 1逐项不变。下列command-specific value全部是plain closed exact own-data；key顺序不承载语义，missing/extra/symbol/accessor/inherited/explicit `undefined`/noncanonical base64或wrong scalar均为`RUNTIME_OPTIONS_INVALID`。`OwnerWire={appId,ownerSubjectId}`、`ExactRefWire={kind,id,revision}`、`ClockWire={wallTimeMs,monotonicMs,clockFingerprint}`复用accepted validators；`GuardWire={targetRef,guardRevision,referenceCount,referenceSetDigest}`复用ITEM-06 exact keys；`AtomicReceiptWire={ref,previousRevision,revision,inputFingerprint,valueDigest}`复用Atomic exact keys且本切片valueDigest non-null。

```text
permission_rule_set_reference_inspect_v1 request
  {owner,targetRef,commandFingerprint}
response
  GuardWire

permission_rule_set_tombstone_v1 request
  {owner,policy,prepared,commit,clock}
  commit exact keys =
    {kind,id,expectedRevision,value,codecId,codecVersion,idempotencyKey,inputFingerprint}
response exact closed union =
  {outcome:"committed",storeReceipt,committedGuard}
  | {outcome:"references_present",referenceCount}
  | {outcome:"guard_changed"}
  | {outcome:"resource_conflict",currentRevision}
  | {outcome:"target_tombstoned"}

permission_snapshot_publish_v1 request
  {owner,snapshotCommit,ruleSetBindings,clock}
  snapshotCommit uses the same eight exact commit keys above
  ruleSetBindings item exact keys = {ruleSetRef,contentDigest}
response
  {storeReceipt,edgeCount,edgeSetDigest}

permission_snapshot_get_v1 request
  {owner,snapshotRef}
response
  {snapshot,ruleSetBindings,edgeCount,edgeSetDigest}
  snapshot exact keys = {ref,codecId,codecVersion,value,valueDigest}
```

Both commit `value` fields are canonical non-null bytes encoded as canonical base64; owner sits only at the command root, both commit kinds/ids/revisions must equal their typed target, lease keys/fences are forbidden, and `clock` is outside the fingerprint so a restart replay can present a later valid reading while retained lookup still runs first. `ruleSetBindings` is a 0..1024 strictly code-unit-sorted array; any duplicate exact ref, including same-digest duplicate, is input invalid rather than silently collapsed. All response objects/arrays/bytes are copied then deep-frozen; malformed success is`HOST_RESPONSE_INVALID` and terminal-quarantines the whole adapter.

### 4.2 Physical SQLite seam

`SqliteStore`继续是唯一connection owner，所有relation mutation使用其`BEGIN IMMEDIATE`。新增exact schema：

```sql
CREATE TABLE IF NOT EXISTS permission_snapshot_publications (
  owner_digest TEXT NOT NULL,
  snapshot_id TEXT NOT NULL,
  snapshot_revision INTEGER NOT NULL CHECK (snapshot_revision = 1),
  snapshot_value_digest TEXT NOT NULL,
  edge_count INTEGER NOT NULL CHECK (edge_count BETWEEN 0 AND 2147483647),
  edge_set_digest TEXT NOT NULL,
  publication_input_fingerprint TEXT NOT NULL,
  PRIMARY KEY (owner_digest, snapshot_id, snapshot_revision)
);
CREATE TABLE IF NOT EXISTS permission_snapshot_rule_set_edges (
  owner_digest TEXT NOT NULL,
  snapshot_id TEXT NOT NULL,
  snapshot_revision INTEGER NOT NULL CHECK (snapshot_revision = 1),
  rule_set_id TEXT NOT NULL,
  rule_set_revision INTEGER NOT NULL CHECK (rule_set_revision BETWEEN 1 AND 2147483647),
  rule_set_content_digest TEXT NOT NULL,
  PRIMARY KEY (owner_digest, snapshot_id, snapshot_revision, rule_set_id, rule_set_revision),
  FOREIGN KEY (owner_digest, snapshot_id, snapshot_revision)
    REFERENCES permission_snapshot_publications(owner_digest, snapshot_id, snapshot_revision)
    ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS permission_snapshot_rule_set_edges_by_target
  ON permission_snapshot_rule_set_edges
  (owner_digest, rule_set_id, rule_set_revision, snapshot_id, snapshot_revision);
CREATE TABLE IF NOT EXISTS permission_rule_set_reference_guards (
  owner_digest TEXT NOT NULL,
  rule_set_id TEXT NOT NULL,
  rule_set_revision INTEGER NOT NULL CHECK (rule_set_revision BETWEEN 1 AND 2147483647),
  guard_revision INTEGER NOT NULL CHECK (guard_revision BETWEEN 1 AND 2147483647),
  PRIMARY KEY (owner_digest, rule_set_id, rule_set_revision)
);
```

三个table/一个index都用`IF NOT EXISTS`接入existing open-time physical migration；digest/ID canonical grammar仍在typed semantic decoder复验，SQL只承担非空、revision/count、PK/FK与lookup约束。Edge target不对mutable `atomic_records`建FK：publish/tombstone transaction必须对same connection current row做exact revision/valueDigest proof，historical exact edge不会因target revision前进而被物理级联删除。Target index只是同一edge table的SQL access path，不是第二truth。

Absent guard head等价revision 0；每个实际改变该target edge set的transaction只递增一次并永久保留空集head，overflow fail closed。Count与reference-set digest每次从edge table target index内计算，不在第二summary/index复制。

Reserved-kind fence只判断literal physical kind，不解析snapshot bytes/ref/hash/source：public Rust `atomic::commit`与`atomic::list`函数入口必须在其普通input validation、Clock/connection lock/`BEGIN IMMEDIATE`/SQL之前，对`kind == "permission-snapshot"`直接返回`StorageError::OptionsInvalid`；Tauri handler可做同一defense-in-depth check但不能成为唯一fence。由此`atomic_commit_v1`不能先占位或在relation publish后写revision 2，`atomic_list_v1`不能建立latest/GC/list语义；两者对其他kind逐项不变。`atomic_get_v1`保留raw compatibility，但future ITEM-12 production consumer只走typed relation get。Existing/legacy unmarked row不会被adopt为publication，不能因其存在补写marker；publish遇到unmarked collision稳定`STORAGE_CORRUPT`。

`U32`为四字节big-endian，`FRAME(bytes)=U32(bytes.length)||bytes`，ref bytes复用accepted `canonicalExactRefBytes`。Exact digests为：

```text
edgeSetDigest = SHA256(
  UTF8("prologue-permission-snapshot-rule-set-edge-set-v1\0")
  || FRAME(snapshotRefBytes) || U32(edgeCount)
  || Σ(FRAME(ruleSetRefBytes) || FRAME(UTF8(ruleSetContentDigest)))
)
referenceSetDigest = SHA256(
  UTF8("prologue-permission-rule-set-reference-set-v1\0")
  || FRAME(targetRefBytes) || U32(referenceCount)
  || Σ(FRAME(snapshotRefBytes))
)
```

两个Σ都先按exact ref tuple code-unit排序并拒绝duplicate/conflicting binding，输出lowercase`sha256:<64hex>`；不得用locale order、row insertion order或SQL collation猜canonical order。

Retained operation receipt复用现有`atomic_idempotency`唯一table，不建第二ledger：publication写`operation='permission-snapshot-publish-v1'`，guarded delete写`operation='permission-rule-set-tombstone-v1'`；成功写atomic row时还在同一transaction写现有`operation='commit'` receipt。Publish specialized key固定为`"permission-snapshot-publish:" + snapshotRef.id`，fingerprint固定为SHA-256 of `UTF8("prologue-permission-snapshot-publish-operation-v1\0") || FRAME(UTF8(snapshotAtomicInputFingerprint)) || FRAME(UTF8(edgeSetDigest))`。Tombstone specialized key复用prepared `commit.idempotencyKey`，fingerprint固定为SHA-256 of `UTF8("prologue-permission-rule-set-tombstone-operation-v1\0") || FRAME(UTF8(policy)) || FRAME(targetRefBytes) || U32(guardRevision) || U32(referenceCount) || FRAME(UTF8(referenceSetDigest)) || FRAME(UTF8(commit.inputFingerprint))`。所有operation replay lookup都必须在Clock/fence、target current revision、target live、guard与edge检查之前：same key+same fingerprint返回原closed receipt，different fingerprint=`IDEMPOTENCY_CONFLICT`；specialized/atomic receipt、marker、row或edges出现half state=`STORAGE_CORRUPT`。非committed tombstone outcome也保留specialized receipt，避免response loss后把同一prepared Admin command改判。

Replay不能只信specialized JSON。Publish replay必须同时验证specialized row、matching `operation='commit'` atomic receipt、snapshot row、marker、全edge set与digest。Committed tombstone replay必须验证specialized row与matching atomic receipt；若current target仍等于receipt revision则再核对exact tombstone digest，若current revision更高则保留合法later mutation并仍返回原receipt，missing/lower revision或same revision wrong digest才是`STORAGE_CORRUPT`。Specialized missing而new-protocol atomic receipt存在、atomic missing而specialized outcome=`committed`、receipt fingerprint/body/durable relation任一非法都稳定`STORAGE_CORRUPT`，不以later current改判原outcome。Tombstone non-committed outcome只允许specialized receipt且same-key atomic receipt必须absent。唯一例外是§4.3.2的exact legacy-prepared completion：它可消费旧no-active path已经写下的matching atomic receipt并在同一relation transaction补齐specialized closed receipt；该narrow same-command recovery不允许publication raw-row adoption或任意ledger migration。

### 4.3 Transaction control order

#### 4.3.1 Publish / get

ITEM-12 semantic adapter先closed-validate一个bounded candidate：snapshot exact ref revision 1、`permission-snapshot-value-v1@1` canonical row bytes（沿用Atomic `0..1_048_576` byte bound）、0..1024个sorted/deduped exact rule-set bindings与lowercase content digests。这个1024只是Host transaction ceiling，不定义snapshot source composition；future aggregate可取更小上限，扩大须Contract review。

Native preflight必须从same owner current Atomic row读取每个target，并用exact `codec_id='admin-stored-record-permission-rule-set'`、`codec_version=1`证明outer row与nested ref exact匹配且`recordType='live'`；按WO-ITEM-12-004-A唯一definition digest算法重算并要求它exact等于binding `contentDigest`。Rust只实现bounded stored-record frame decoder、nested snapshot fixed-key JSON decoder与embedded definition fixed-key byte extractor，再对exact `UTF8("prologue-permission-rule-set-definition-v1\0") || compact fixed-key definition JSON`做004-A direct SHA-256；不得复制/分叉JS rule validator、fingerprint、dedupe或sort canonicalizer。Outer/nested/frame/base64/UTF-8/JSON/ref/codec/digest round-trip任一malformed durable fact=`STORAGE_CORRUPT`，不能当missing或重新canonicalize修复。Admin tombstone row即使revision/ref形状合法也拒绝。Preflight产生Host-private exact `{revision,valueDigest}` proof。Publication transaction先做retained replay，再对所有target重新CAS核对same current revision/valueDigest/codec/live proof，随后在一个`BEGIN IMMEDIATE`内：create-or-verify snapshot atomic row revision 1 → insert marker → insert all edges → update each guard head once → insert specialized + atomic commit receipts → COMMIT。没有externally committed staging，generic get在COMMIT前看不到row；crash只能全无或全有。

`permission_snapshot_get_v1`按exact ref bounded读取marker、atomic row和该snapshot全部edges，复算row digest、edge count/set digest并核对revision/codec。Marker absent时绝不返回published row；marker present而任一row/edge/receipt缺失或漂移为corrupt。Get不要求target仍current/live，因此历史published content可读；source tombstone/staleness由future ITEM-12 revalidate判断，不能把get当verified handoff。

Physical error classification固定如下，不从row存在差异泄漏额外状态：malformed/extra/missing wire value、bad exact ref/digest/base64/bounds、unsorted binding或任何duplicate binding=`RUNTIME_OPTIONS_INVALID`且DB call 0；typed get marker absent（无raw row或只有unmarked raw row同形）=`NOT_FOUND`；publish initial preflight的rule-set target absent或已是valid Admin tombstone=`NOT_FOUND`，live target revision不等于binding ref=`REVISION_CONFLICT(currentRevision)`；target present但durable codec/frame/snapshot/definition malformed=`STORAGE_CORRUPT`；caller binding contentDigest与decoded live definition digest不同=`RUNTIME_OPTIONS_INVALID`；preflight后transaction中target revision变化/变tombstone/消失=`REVISION_CONFLICT(currentRevision)`，消失时`currentRevision=0`；unmarked snapshot collision、marker without exact row、row/marker/edge/receipt/head half state=`STORAGE_CORRUPT`。Same-key changed fingerprint始终优先`IDEMPOTENCY_CONFLICT`；SQLite open/transaction failure=`STORAGE_UNAVAILABLE`。`NOT_FOUND`与`STORAGE_CORRUPT`不带target body、owner或raw existence safe context。

#### 4.3.2 Reference inspect / guarded tombstone

Inspect在一个relation read linearization内返回ITEM-06 exact `{targetRef,guardRevision,referenceCount,referenceSetDigest}`，不返回reference IDs/body/owner。Admin service把它与tombstone StoreCommit一起冻结到shared mutation ledger prepared-r1；recovery不得重新inspect。

Tombstone command先查retained specialized/atomic receipts，再在同一`BEGIN IMMEDIATE`复算exact guard并检查target current row revision。`deny_while_referenced`且count>0返回`references_present`；guard漂移返回`guard_changed`；live current revision漂移返回`resource_conflict(currentRevision)`；current Admin tombstone返回`target_tombstoned`。成功时只提交prepared non-null tombstone StoreCommit、atomic commit receipt与specialized committed outcome；existing edges不删除，`revoke_on_next_use`由ITEM-12后续source revalidation生效。Transaction后response丢失时，Admin ledger仍prepared；same command重放必须先命中原relation/atomic receipt，再由Admin完成r2，不读新guard、不产生revision+1。

Upgrade compatibility只接受一个closed legacy prepared形态：`targetRef` exact，`guardRevision=0`、`referenceCount=0`，且`referenceSetDigest`必须exact按accepted declaration `{schemaVersion:1,kind:"permission-rule-set",registrationVersion:1,contractId:"CTR-ITEM-12-006",activeReferenceCreatePaths:"none"}`与ITEM-06 grammar计算：

```text
legacyDeclarationFingerprint = "sha256:" + lowercaseHex(SHA256(
  UTF8("prologue-admin-no-active-reference-declaration-v1\0")
  || FRAME(UTF8("permission-rule-set")) || FRAME(UTF8("1"))
  || FRAME(UTF8("CTR-ITEM-12-006")) || FRAME(UTF8("none"))))
legacyReferenceSetDigest = "sha256:" + lowercaseHex(SHA256(
  UTF8("prologue-admin-no-active-reference-set-v1\0")
  || FRAME(UTF8(legacyDeclarationFingerprint)) || FRAME(targetRefBytes)))
```

在同一transaction中current relation必须edge count=0且guard head row absent（等价revision 0）；此时才把legacy prepared等价为empty，提交或same-input replay其exact tombstone commit，并在`committed`结果逐字段返回原prepared作为`committedGuard`。Matching old no-active atomic receipt可在这个branch补写specialized receipt以完成同一prepared command；target仍在receipt revision时核对exact tombstone digest，later revision不改判，missing/lower revision或same revision wrong digest corrupt。Already committed old Admin ledger在Admin ledger-first路径直接replay，根本不调用relation。Prepared digest不等于exact legacy digest、任一edge或任一present guard head（即使current count又回到0）一律返回`guard_changed`且target/receipt不变。该exception不扫描/改写旧ledger，不建head/edge，不adopt raw snapshot row，也不是generic migration；registration/codec仍`1/1`。

Publish/add与delete race只有两种结果：publish先线性化时delete看到新guard/count；delete先线性化时publish的live proof复验失败且row/marker/edges全为0。不同snapshot并发add由SQLite串行，每个target guard单调；same publish replay不增guard。

### 4.4 Required injection 与一次性 implementation union31

本correction产品allowlist为空。ITEM-12 owner已创建并接受后继implementation WO-ITEM-12-009-A，并先修订CTR-ITEM-12-006：

```ts
createPermissionRuleSetAdminRegistration(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
  referenceTruth: AdminReferenceTruthAdapter<
    "permission-rule-set",
    PermissionRuleSetDefinitionV1
  >;
}>): PermissionRuleSetAdminPort;
```

Input必须closed且`referenceTruth.inspect/commitTombstone` required callable；missing/extra/no-active default=`ADMIN_INPUT_INVALID`、all I/O 0。Production composition调用internal-only `createTauriPermissionSnapshotRelation(...)`得到同时实现publish/get与上述Admin adapter的single relation Port，再把同一object显式注入registration；不得给`PrologueHost`或public `createTauriHost`增加field。Existing permission-rule-set 14/8 Memory suite只注入deterministic count-zero scripted test double，不能import production no-active factory、不能把scripted race称Host/SQLite durability。CTR-ITEM-12-011同时删除generic-get/staging authority后，accepted单一writer已一次性领取以下无glob union；shared长期owner未转移。

Shared Host/plugin/regression 18：

1. `packages/sdk/src/host/contract.ts`
2. `packages/sdk/src/host/manifest.ts`
3. `packages/sdk/src/host/tauri/bridge.ts`
4. `packages/sdk/src/host/tauri/adapter.ts`
5. `packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts`
6. `crates/prologue-host-contract/src/lib.rs`
7. `crates/prologue-host-contract/tests/fixtures/protocol-v1.bundle.json`
8. `crates/prologue-host-contract/tests/protocol_v1.rs`
9. `crates/prologue-host-tauri/build.rs`
10. `crates/prologue-host-tauri/permissions/autogenerated/commands/permission_rule_set_reference_inspect_v1.toml`
11. `crates/prologue-host-tauri/permissions/autogenerated/commands/permission_rule_set_tombstone_v1.toml`
12. `crates/prologue-host-tauri/permissions/autogenerated/commands/permission_snapshot_get_v1.toml`
13. `crates/prologue-host-tauri/permissions/autogenerated/commands/permission_snapshot_publish_v1.toml`
14. `crates/prologue-host-tauri/permissions/autogenerated/reference.md`
15. `crates/prologue-host-tauri/permissions/permission-snapshot-relation.toml`
16. `crates/prologue-host-tauri/src/lib.rs`
17. `crates/prologue-host-tauri/tests/plugin_contract.rs`
18. `crates/prologue-host-tauri/tests/item_12_policy_receipt.rs`

ITEM-02 physical storage 5：

19. `crates/prologue-storage/src/lib.rs`
20. `crates/prologue-storage/src/sqlite.rs`
21. `crates/prologue-storage/src/atomic.rs`
22. `crates/prologue-storage/src/permission_relation.rs`
23. `crates/prologue-storage/tests/storage_conformance.rs`

ITEM-12 semantic/focused 8：

24. `packages/sdk/src/policy/admin-registration.ts`
25. `packages/sdk/src/policy/ports/permission-snapshot-relation-port.ts`
26. `packages/sdk/src/host/tauri/permission-snapshot-relation.ts`
27. `packages/sdk/test/item-12/p0/permission-rule-set-admin.test.ts`
28. `packages/sdk/test/fixtures/item-12/permission-snapshot-relation.v1.json`
29. `packages/sdk/test/item-12/p0/permission-snapshot-relation.test.ts`
30. `crates/prologue-host-tauri/src/permission_snapshot_relation.rs`
31. `crates/prologue-host-tauri/tests/item_12_permission_snapshot_relation.rs`

`Cargo.toml`/lock、package/API files、`packages/sdk/test/fixtures/item-12/permission-rule-set-admin.v1.json`、`permissions/default.toml`、`authorized-root.toml`、`policy-receipt.toml`、generated schema及ITEM-12 aggregate/context docs不在产品allowlist。四个generated command TOML与`reference.md`只能由accepted `build.rs` exact27 input生成并纳入same diff，不手改description/command membership；其他generated output必须zero diff。`atomic.rs`只允许crate-private typed in-transaction helper，并在public commit/list入口实现reserved fence，不得导出raw transaction或generic multi-row API；`admin-registration.ts`删除production no-active declaration/import/construction，改为required injected `referenceTruth`，但不改accepted CRUD/digest/codec、`REGISTRATION_VERSION=1`、stored-record `codecVersion=1`或outer/nested bytes；既有permission-rule-set fixture继续exact `caseCount=14,mutantCount=8`。`lib.rs`只additive module/state/four handlers/registration，其他existing23 handler语义不变。`item_12_policy_receipt.rs`只允许两个topology length literal由23→27，PolicyReceipt case/mutant/authority语义与default16逐项不变。`@prologue/sdk/host/tauri`在current API report仍`unavailable`，union31不得修改public source/package/API fixture或宣称release entrypoint激活。

## 5. Contract

### CTR-ITEM-02-002

**Surface：** additive optional capability=`permission-snapshot-relation@1`、§4.1 exact four typed commands/bridge methods、explicit `prologue-host:permission-snapshot-relation` ACL；不新增public export、generic invoke或default/root/receipt membership。四个wire envelope沿existing schema 1，owner必须来自已attested Runtime binding；ITEM-12 adapter只把accepted `StoreCommit`、`ExactRef`、`ReferenceGuardSnapshot`、`GuardedTombstoneCommitResult`及bounded rule-set exact binding投影到§4.1.1 closed own-data DTO，不接收raw SQL/table/transaction handle。`PrologueHost`与public `createTauriHost`零field变化，production relation只由internal Tauri factory构造并注入required Admin factory input。Current `@prologue/sdk/host/tauri` API-report entrypoint保持`unavailable`，本internal wiring不等于release activation。

**输入 / 输出：** exact request/response own keys只取§4.1.1。`reference inspect`输入exact permission-rule-set target ref+Admin command fingerprint，输出exact guard snapshot；`tombstone`输入accepted delete policy+prepared guard+non-null typed tombstone commit bytes，输出accepted closed guarded outcome；`publish`输入一个revision-1 snapshot commit bytes与0..1024个strictly sorted/unique `{ruleSetRef,contentDigest}`，输出原snapshot receipt+marker digest；`get`输入snapshot exact ref，输出published atomic bytes+完整sorted binding set+marker digest。所有Port返回值copied/deep-frozen；`get`/`publish`都不输出context current、verified handoff、raw owner、rule body或SQL metadata。

**稳定错误：** shared transport只产生existing `HOST_RESPONSE_INVALID`、`HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING`、`HOST_TRANSPORT_UNAVAILABLE`；§4.3.1 physical matrix唯一分类`RUNTIME_OPTIONS_INVALID/NOT_FOUND/REVISION_CONFLICT(currentRevision)/IDEMPOTENCY_CONFLICT/STORAGE_CORRUPT/STORAGE_UNAVAILABLE`。Initial target tombstone与missing同为`NOT_FOUND`，unmarked get miss=`NOT_FOUND`，unmarked publication collision/half receipt=`STORAGE_CORRUPT`，duplicate=`RUNTIME_OPTIONS_INVALID`；不能best-effort换码。ITEM-06 closed tombstone outcomes不是异常；ITEM-12 semantic adapter只按后继Contract显式映射，不从raw Rust/JS cause猜code。

**Mock / 消费方：** Production permission-rule-set registration required注入internal Tauri relation factory的real adapter，无no-active fallback。Existing 14/8 Memory test必须注入count-zero scripted `AdminReferenceTruthAdapter`且只证明Admin orchestration；任何Mock都不能声称SQLite durability、crash atomicity或Host ACL。直接消费者只能是ITEM-12 relation adapter和permission-rule-set Admin registration，future GC也必须经过同一语义owner；AtomicStore、ITEM-06、ITEM-10或public App不能直接调用四命令。

**版本：** capability/command/permission和wire schema均为v1；permission-rule-set registration/stored-record codec继续`1/1`且existing live/tombstone/ledger bytes可读可重放，不以relation变化升版；exact4 set、27/9 topology、reserved-kind fence、publication marker、transaction order、digest frame、codec pin、API availability或ACL membership变化均需ITEM-02/12及对应release owner Contract review。

### CTR-ITEM-02-003

**Surface：** `SqliteStore`是唯一physical mutation/connection owner，§4.2三table一index和existing `atomic_records/atomic_idempotency`的single `BEGIN IMMEDIATE` union是唯一publication/reference truth。Literal `permission-snapshot`只能由relation crate-private transaction写；public Rust atomic commit/list函数在ordinary validation/DB前拒绝，handler只可defense in depth；generic get不验证marker且没有publication authority。Typed relation get必须从marker出发核对exact row/hash/edge set，即使edge count为0也不能省marker；unmarked row永不自动adopt。

Relation add、inspect、guarded tombstone与future release/GC共用ITEM-12 semantic owner；当前Port只有publish/get/inspect/tombstone，没有list/update/release。Edge只表示published snapshot对exact rule-set content的dependency，不表示context current。Retained replay必须先于Clock/fence、target revision/live、guard/count检查；same-input在restart/response loss后返回原closed result，不能被后来的target或edge变化改判。

**输入 / 输出：** physical mutation只接收CTR-ITEM-02-002已closed验证的snapshot commit、rule-set bindings、prepared guard与tombstone commit；输出只含existing store receipt、publication proof、guard snapshot或guarded outcome。SQLite row/table/transaction、raw owner digest和unpublished row均不越过crate/Host boundary。

**稳定错误：** physical validator/CAS/replay逐项遵循§4.3.1 matrix；SQLite open/transaction失败=`STORAGE_UNAVAILABLE`，malformed durable bytes或new-protocol specialized/atomic receipt half state=`STORAGE_CORRUPT`。Exact legacy-prepared atomic-only completion仅按§4.3.2收口同一command，不扩大half-state例外；SQL message/path/table body不上送。

**Mock / 消费方：** deterministic fake只能验证shape/order，不关闭transaction/crash/restart门；真实消费者是ITEM-12 relation Rust handler，其他crate不得取得connection或private helper。

**版本：** relation schema/marker/edge/guard/receipt digest均为v1；DDL key、FK/index、operation key/fingerprint、guard revision或replay顺序改变需storage migration与ITEM-02/12 Contract review。

## 6. 行为与边界

- 正常publication只有一个COMMIT可见点：row、marker、全部edges、guard heads与两类receipts同时出现；typed get随后返回同一row与完整edge proof。
- Target必须在native preflight和transaction内均为exact revision/digest/codec的live Admin row；tombstone bytes不能成为edge target。Publish/delete并发严格落入§4.3两种结果，不产生row-only或edge-only candidate。
- Admin delete先把inspect guard与StoreCommit写入shared prepared-r1；relation response loss后只same-input replay并finalize r2，禁止重新inspect。Replay-before-current-check使后来新增edge、target tombstone或revision前进不能改写已closed result；committed specialized outcome必须有matching atomic receipt，non-committed outcome必须无atomic receipt。
- Relation上线不迁移permission-rule-set value：registration/stored-record codec固定`1/1`，旧v1 live/tombstone与prepared/committed ledger按原codec解码/replay；existing 14 behavior / 8 mutant fixture literals不变。Admin factory required注入`referenceTruth`且没有default no-active；production注入internal Tauri relation，Memory test注入count-zero scripted double。Exact legacy `0/0+no-active digest` prepared只在edges0/head absent时收口同一command并返回原guard；其他drift=`guard_changed`。不能把scripted evidence或relation security review伪装成Host durability/codec v2/generic migration。
- Historical published snapshot可被typed get读取但不因此current/verified；source staleness与`revoke_on_next_use`只由future ITEM-12 revalidate判断。当前没有release/GC，不能因“尚未attach”或latest scan擅自撤销edge。
- Malformed envelope/typed response使existing whole Tauri adapter terminal quarantine；ACL/capability/command缺失在handler/DB前失败。日志/error只保留operation、安全ref/digest prefix/count/revision，不泄露owner、row bytes、rule/body或数据库路径。Internal Host/bridge修改不改变current API-report `@prologue/sdk/host/tauri=unavailable`，也不授予consumer release entrypoint。

## 7. 验收

Accepted后继WO-ITEM-12-009-A已运行以下固定门（`cwd=/Users/yijunwang/code/prologue`，expected exit 0）：

1. `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/api-report.test.ts packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts packages/sdk/test/item-12/p0/permission-rule-set-admin.test.ts packages/sdk/test/item-12/p0/permission-snapshot-relation.test.ts`
2. `node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest packages/sdk/src/host/contract.ts packages/sdk/src/host/manifest.ts packages/sdk/src/host/tauri/bridge.ts packages/sdk/src/host/tauri/adapter.ts packages/sdk/src/policy/admin-registration.ts packages/sdk/src/policy/ports/permission-snapshot-relation-port.ts packages/sdk/src/host/tauri/permission-snapshot-relation.ts packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts packages/sdk/test/item-12/p0/permission-rule-set-admin.test.ts packages/sdk/test/item-12/p0/permission-snapshot-relation.test.ts`
3. `cargo test --manifest-path crates/Cargo.toml -p prologue-storage permission_relation::tests -- --nocapture --test-threads=1`
4. `cargo test --manifest-path crates/Cargo.toml -p prologue-storage --test storage_conformance -- --nocapture`
5. `cargo test --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test plugin_contract -- --nocapture`
6. `cargo test --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_12_policy_receipt -- --nocapture`
7. `cargo test --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_12_permission_snapshot_relation -- --nocapture`
8. `cargo test --manifest-path crates/Cargo.toml --workspace --all-targets`
9. `cargo fmt --manifest-path crates/Cargo.toml --all -- --check`
10. `git diff --check -- packages/sdk/src/host/contract.ts packages/sdk/src/host/manifest.ts packages/sdk/src/host/tauri/bridge.ts packages/sdk/src/host/tauri/adapter.ts packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts crates/prologue-host-contract/src/lib.rs crates/prologue-host-contract/tests/fixtures/protocol-v1.bundle.json crates/prologue-host-contract/tests/protocol_v1.rs crates/prologue-host-tauri/build.rs crates/prologue-host-tauri/permissions/autogenerated/commands/permission_rule_set_reference_inspect_v1.toml crates/prologue-host-tauri/permissions/autogenerated/commands/permission_rule_set_tombstone_v1.toml crates/prologue-host-tauri/permissions/autogenerated/commands/permission_snapshot_get_v1.toml crates/prologue-host-tauri/permissions/autogenerated/commands/permission_snapshot_publish_v1.toml crates/prologue-host-tauri/permissions/autogenerated/reference.md crates/prologue-host-tauri/permissions/permission-snapshot-relation.toml crates/prologue-host-tauri/src/lib.rs crates/prologue-host-tauri/tests/plugin_contract.rs crates/prologue-host-tauri/tests/item_12_policy_receipt.rs crates/prologue-storage/src/lib.rs crates/prologue-storage/src/sqlite.rs crates/prologue-storage/src/atomic.rs crates/prologue-storage/src/permission_relation.rs crates/prologue-storage/tests/storage_conformance.rs packages/sdk/src/policy/admin-registration.ts packages/sdk/src/policy/ports/permission-snapshot-relation-port.ts packages/sdk/src/host/tauri/permission-snapshot-relation.ts packages/sdk/test/item-12/p0/permission-rule-set-admin.test.ts packages/sdk/test/fixtures/item-12/permission-snapshot-relation.v1.json packages/sdk/test/item-12/p0/permission-snapshot-relation.test.ts crates/prologue-host-tauri/src/permission_snapshot_relation.rs crates/prologue-host-tauri/tests/item_12_permission_snapshot_relation.rs`
11. `git diff --exit-code -- packages/sdk/src/host/tauri.ts packages/sdk/package.json packages/sdk/test/fixtures/item-01/export-manifest.v2.json api-report/@prologue-sdk.api.md packages/sdk/test/fixtures/item-12/permission-rule-set-admin.v1.json crates/prologue-host-tauri/permissions/default.toml crates/prologue-host-tauri/permissions/schemas/schema.json`

Focused gates至少证明：27/9与四ACL集合exact/disjoint；四generated command TOML+reference exact且其他generated output zero diff；ACL absent时handler/DB call=0；public Rust atomic commit/list在ordinary validation/DB前拒绝reserved kind且其他kind/default16不变；`item_12_policy_receipt.rs`只改两个23→27 length literals；§4.1.1四request/response exact-key positive+missing/extra/accessor/malformed success；§4.3.1每个error branch；legacy/unmarked raw row（含zero-edge）即使被generic get观察也不能被typed get读取或被publish adopt；Rust fixed-frame decoder与004-A digest parity且rule canonicalizer没有复制；publish/get正向与same/different fingerprint；中途SQL failure和private `#[cfg(test)]` child-process abort后重启只有all-none；commit后response loss、target随后变化、Host reopen仍先replay原receipt；specialized/atomic missing/drift每种half state；malicious tombstone target无法publish；guard/target revision race；publish-vs-delete两种线性化结果；Admin prepared-r1在relation response loss后same commit replay并finalize r2，inspect不重跑；exact legacy prepared edges0/head absent success与matching old atomic receipt completion，bad digest/edge/head drift均`guard_changed`；committed old ledger relation calls=0；permission-rule-set factory missing referenceTruth或藏default均fail closed，production injects internal relation而14/8 Memory injects count-zero double且无durability claim；registration/stored-record codec exact`1/1`、pre-existing v1 live+tombstone读、prepared+committed ledger replay通过、existing fixture root仍`caseCount=14,mutantCount=8`；governance oracle仍判`@prologue/sdk/host/tauri` entrypoint`unavailable`、`PrologueHost`field/API/package diff为0。

Docs-only direct gates：

1. `['node','scripts/check-docs.mjs']`，exit 0。
2. `['git','diff','--check','--','docs/items/ITEM-02-runtime-host-storage/README.md','docs/items/ITEM-02-runtime-host-storage/plan.md','docs/items/ITEM-02-runtime-host-storage/contract.md','docs/items/ITEM-02-runtime-host-storage/behavior.md']`，exit 0。
3. `['git','diff','--no-index','--check','/dev/null','docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-008-C.md']`，exit 1且stdout/stderr为空（untracked add的正常no-index状态）。

- [x] 本页产品allowlist为空，008-C可独立`done/accepted`。
- [x] Exact4 command/bridge/ACL、27/9 topology与union31已冻结。
- [x] Typed get marker、atomic replay-before-current、live target、Admin ledger、restart/crash/receipt-loss/race门已冻结。
- [x] Permission-rule-set `registrationVersion/codecVersion=1/1`、旧row/tombstone/ledger兼容、14/8 fixture与Host/Tauri API-report unavailable状态已冻结为零漂移。
- [x] Release/GC与context-current没有提前实现，并明确保留同一owner。
- [x] ITEM-12 owner correction、后继WO-ITEM-12-009-A implementation及产品门已独立完成并`done/accepted`；008-C的docs acceptance仍不冒充产品通过。

## 8. 失败与恢复

本correction没有产品副作用。Accepted relation transaction在COMMIT前遇到SQL error/abort必须rollback成row/marker/edge/guard/receipt全无；COMMIT后response loss或Host restart以specialized receipt先行、再验证atomic receipt与durable relation后重放原结果。除§4.3.2 exact legacy same-command completion外，reopen看到marker/row/edges/atomic receipt/specialized receipt任一half state或digest漂移时稳定`STORAGE_CORRUPT`，不得扫描别的snapshot补边、删除孤儿、adopt legacy row或自动重发mutation。Tombstone non-committed closed outcome同样retained且atomic receipt必须absent，Admin prepared-r1可恢复到唯一r2；old committed ledger由Admin ledger-first直接replay。

若accepted实现的后续correction需要第五命令、超出本页literal commit/list fence的generic Atomic special-case、第二relation table truth、公开delete、raw SQL/transaction、完整aggregate/context-current、新的Admin kind、permission-rule-set codec/registration升版或Host/Tauri API activation，立即停止并回到对应ITEM-02/12/release Contract review；不得用兼容层绕过。

## 9. 开工顺序

1. 本docs-only correction以本页direct gates完成`done/accepted`，不写任何产品文件。
2. 已完成：主Session在ITEM-12 owner内修正CTR-ITEM-12-006/011并建立后继WO-ITEM-12-009-A；roadmap/status由main串行维护。
3. 已完成：前置docs accepted且shared Host writer退出后，单一产品writer一次性领取§4.4 union31，按protocol/generated ACL → schema/private transaction → internal Tauri relation injection/Admin wiring → crash/restart/race gates顺序实现，没有拆出第二relation owner。
4. 已完成：focused与§7完整相关门、scoped review及最终相关门通过，WO-ITEM-12-009-A现为`done/accepted`。
