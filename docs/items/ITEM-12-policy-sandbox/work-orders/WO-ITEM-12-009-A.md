# WO-ITEM-12-009-A — Permission Snapshot / Rule-set Relation Transaction

> 本页是唯一implementation spec：一次性实现permission snapshot row与permission-rule-set active-reference edges的typed Host/SQLite transaction，并把Admin delete切到真实reference truth。它不实现完整snapshot aggregate或context current。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-12` / `ACT-ITEM-12-009-A` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | `accepted`；official Vitest 65/65、strict TypeScript、relation 18/18、storage 6/6、plugin 6/6、PolicyReceipt 7/7、Tauri relation 5/5、workspace/fmt/scoped/public gates通过；fresh scoped review Blocker/P1=`0/0` |
| 优先级 / Milestone | `P0` / `M3` |
| 前置 | WO-ITEM-02-008-C、WO-ITEM-12-004-A、ITEM-06 stored-record/delete Contract均`done/accepted` |
| 唯一结果 | typed publish/get/reference-inspect/guarded-tombstone共享一个durable relation truth；row+marker+edges+guard heads+receipts一次COMMIT |
| 迁移分类 | `全新实现`；Adeptify vendor/copy文件数=`0` |

## 1. 功能与目标

Accepted Atomic Store一次只能提交一行，无法证明snapshot row与全部rule-set dependency edges同时可见；本WO开工前ACT-004仍内建`no-active-reference`，第一条durable edge create path上线前必须切到真实truth。Accepted WO-ITEM-02-008-C已冻结optional Host/SQLite physical seam，本WO完成其一次产品实现并修正CTR-ITEM-12-006/011。

用户结果：发布一个candidate后，typed get要么看到完整row+marker+全edge proof，要么看不到；permission-rule-set delete与publish共享guard truth，crash、response loss、restart和并发都不会留下row-only/edge-only或错误重放。

## 2. 必要背景与系统边界

明确非目标：`PermissionSnapshotValueV1` aggregate composition/canonicalizer、source resolve/subset、context attach/replace/current relation、`issue/revalidate`、ITEM-10 verified handoff、release/remove/GC、public facade/API activation、新Admin kind、codec migration。WO-ITEM-12-009整体继续`incomplete/blocked`；本WO只关闭`BLOCK-12-009-05`的relation transaction半边。

Accepted边界来自WO-ITEM-02-008-C exact4/27·9/union31、WO-ITEM-12-004-A唯一definition digest owner，以及ITEM-06 Admin stored-record/delete/ledger Contract；实现者不得从旧no-active source、相邻aggregate draft或generic Atomic补充第二事实源。Shared worktree同一时间只允许本WO一个产品writer。

## 3. 架构位置与调用链

```text
future ITEM-12 candidate owner
→ PermissionSnapshotRelationPort.publish/get
→ internal createTauriPermissionSnapshotRelation
→ exact typed bridge command
→ native live-target proof
→ one SQLite BEGIN IMMEDIATE
→ row + marker + all edges + guard heads + specialized/atomic receipts

permission-rule-set Admin remove
→ shared Admin ledger prepared-r1
→ injected relation inspect/commitTombstone
→ same SQLite relation truth
→ shared Admin ledger committed/rejected-r2
```

CTR-ITEM-12-006 factory必须先改为：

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

Input closed required exact `{owner,store,clock,referenceTruth}`；无optional/default/overload/no-active fallback。Missing/extra或`inspect/commitTombstone`非callable=`ADMIN_INPUT_INVALID`且所有I/O 0。Production internal composition只显式注入`createTauriPermissionSnapshotRelation(...)`生成的同一Port；existing 14-case/8-mutant Memory test只注入deterministic count-zero scripted double，不import production no-active factory、不声称durability。

`permission-snapshot-relation-port.ts`冻结CTR-ITEM-12-011中的`PermissionSnapshotRelationPort`：它extends exact `AdminReferenceTruthAdapter<"permission-rule-set", PermissionRuleSetDefinitionV1>`，另有generic typed `publish({snapshotCommit,ruleSetBindings})`与`get({snapshotRef,codec})`。Commit value必须non-null；bindings item exact `{ruleSetRef,contentDigest}`。`createTauriPermissionSnapshotRelation` closed dependencies固定为`{clock,requireReady,requireCommand,getOwner,getBridge,quarantine}`；`getOwner`只返回attested current owner，`getBridge`只暴露exact four bridge methods，malformed success经`quarantine(HOST_RESPONSE_INVALID)`使whole adapter terminal。它是internal factory，不加`PrologueHost` field、不改public `createTauriHost` signature。

```ts
type PermissionSnapshotRelationBridge = Pick<
  TauriBridge,
  | "permissionRuleSetReferenceInspect"
  | "permissionRuleSetTombstone"
  | "permissionSnapshotGet"
  | "permissionSnapshotPublish"
>;

function createTauriPermissionSnapshotRelation(input: Readonly<{
  clock: ClockPort;
  requireReady(): void;
  requireCommand(command: keyof PermissionSnapshotRelationBridge): void;
  getOwner(): OwnerScope;
  getBridge(): PermissionSnapshotRelationBridge;
  quarantine(error: RuntimeHostError): never;
}>): PermissionSnapshotRelationPort;
```

## 4. 技术逻辑

### 4.1 Accepted Host、wire与排序

逐项消费WO-ITEM-02-008-C，不重命名：

- capability `permission-snapshot-relation@1`；
- commands按code-unit exact：`plugin:prologue-host|permission_rule_set_reference_inspect_v1`、`plugin:prologue-host|permission_rule_set_tombstone_v1`、`plugin:prologue-host|permission_snapshot_get_v1`、`plugin:prologue-host|permission_snapshot_publish_v1`；
- bridge exact：`permissionRuleSetReferenceInspect`、`permissionRuleSetTombstone`、`permissionSnapshotGet`、`permissionSnapshotPublish`；
- permission identifier `permission-snapshot-relation`，consumer `prologue-host:permission-snapshot-relation`，只含四个对应`allow-*-v1`；
- topology由23 commands / 8 capabilities additive变27/9；default16、root4、receipt3、relation4 pairwise disjoint。

Outer envelope仍schema 1。以下四个command-specific DTO必须是plain closed exact own enumerable data；key顺序本身不承载语义，但missing/extra/symbol/accessor/inherited/explicit `undefined`、noncanonical base64或wrong scalar均`RUNTIME_OPTIONS_INVALID`、IPC/DB 0：

```text
reference-inspect request  {owner,targetRef,commandFingerprint}
reference-inspect response {targetRef,guardRevision,referenceCount,referenceSetDigest}

tombstone request {owner,policy,prepared,commit,clock}
tombstone response
  {outcome:"committed",storeReceipt,committedGuard}
  | {outcome:"references_present",referenceCount}
  | {outcome:"guard_changed"}
  | {outcome:"resource_conflict",currentRevision}
  | {outcome:"target_tombstoned"}

publish request  {owner,snapshotCommit,ruleSetBindings,clock}
publish response {storeReceipt,edgeCount,edgeSetDigest}

get request  {owner,snapshotRef}
get response {snapshot,ruleSetBindings,edgeCount,edgeSetDigest}
snapshot exact {ref,codecId,codecVersion,value,valueDigest}
```

Nested exact own keys同样封闭：`OwnerWire={appId,ownerSubjectId}`、`ExactRefWire={kind,id,revision}`、`ClockWire={wallTimeMs,monotonicMs,clockFingerprint}`、`GuardWire={targetRef,guardRevision,referenceCount,referenceSetDigest}`、`AtomicReceiptWire={ref,previousRevision,revision,inputFingerprint,valueDigest}`；本切片receipt `valueDigest`必须non-null。

Both commit exact keys=`{kind,id,expectedRevision,value,codecId,codecVersion,idempotencyKey,inputFingerprint}`；`value`是canonical non-null bytes的canonical base64。Owner只在command root，lease fields forbidden。Bindings为0..1024，按exact ref tuple的code-unit严格升序；任何duplicate（包括same ref+same digest）拒绝，不collapse。所有response/arrays/bytes copy后deep-freeze。

Canonical order与digest逐字节复用008-C：

```text
U32 = 4-byte big-endian
FRAME(bytes) = U32(bytes.length) || bytes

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

两个Σ先按exact ref tuple code-unit排序；禁止locale、SQL collation或insert order。
所有digest/fingerprint输出均为lowercase `sha256:<64hex>`；snapshot/ref bytes只复用accepted exact-ref canonical bytes。

### 4.2 Transaction、replay、legacy与错误

SQLite schema、三个table/一个target index、PK/FK/check及open-time `IF NOT EXISTS`必须逐字消费008-C §4.2，不建第二truth。Public Rust `atomic::commit/list`在普通input validation、Clock、connection、SQL前对literal `permission-snapshot`返回`StorageError::OptionsInvalid`；generic `atomic_get_v1`只可raw-observe，不能证明published。Typed get从mandatory marker核对row/full edge set及matching publish/atomic receipts；unmarked row不adopt，碰撞=`STORAGE_CORRUPT`。Absent guard head=revision 0；每个实际改变target edge set的transaction只递增一次并永久保留empty head，overflow rollback/fail closed；count/digest每次从唯一edge table计算。

Publish先做retained replay，再对每个target做native preflight和transaction内CAS proof，然后一个`BEGIN IMMEDIATE`依次create-or-verify snapshot row、marker、全部edges、每个实际改变target的guard head恰增1、specialized与`operation='commit'` atomic receipts，最后COMMIT。没有externally committed staging。Target必须是same-owner current live `admin-stored-record-permission-rule-set@1` exact revision/content。Rust只decode accepted stored-record FRAME → nested snapshot fixed-key JSON → embedded definition fixed-key JSON，再对`UTF8("prologue-permission-rule-set-definition-v1\0") || compact fixed-key definition JSON`重算004-A direct SHA-256；严禁复制rule validator/fingerprint/sort/dedupe canonicalizer。

Retained fingerprints exact：

```text
publish key = "permission-snapshot-publish:" + snapshotRef.id
publish fingerprint = SHA256(
  UTF8("prologue-permission-snapshot-publish-operation-v1\0")
  || FRAME(UTF8(snapshotAtomicInputFingerprint))
  || FRAME(UTF8(edgeSetDigest))
)

tombstone key = prepared commit.idempotencyKey
tombstone fingerprint = SHA256(
  UTF8("prologue-permission-rule-set-tombstone-operation-v1\0")
  || FRAME(UTF8(policy)) || FRAME(targetRefBytes)
  || U32(guardRevision) || U32(referenceCount)
  || FRAME(UTF8(referenceSetDigest))
  || FRAME(UTF8(commit.inputFingerprint))
)
```

两类operation fingerprint也使用lowercase `sha256:<64hex>`编码；`clock`不进入fingerprint，使restart replay可提交later valid reading，而native retained lookup仍先于clock validation。

Replay必须早于Clock/fence/current target/guard。Publish same fingerprint交叉验证specialized receipt、matching atomic receipt、row、marker、全edges与digest后返回原结果；changed=`IDEMPOTENCY_CONFLICT`。Committed tombstone必须有matching atomic receipt；current still at receipt revision时核对tombstone digest，later revision不改判，missing/lower或same revision wrong digest=`STORAGE_CORRUPT`。Non-committed outcome只留specialized receipt且atomic必须absent。除下述legacy same-command completion外，specialized/atomic/row/marker/edge/head任一half-state、collision或durable drift都`STORAGE_CORRUPT`，不repair/adopt。

Legacy只接受prepared `guardRevision=0`、`referenceCount=0`，且digest来自exact declaration `{schemaVersion:1,kind:"permission-rule-set",registrationVersion:1,contractId:"CTR-ITEM-12-006",activeReferenceCreatePaths:"none"}`：

```text
legacyDeclarationFingerprint = "sha256:" + lowercaseHex(SHA256(
  UTF8("prologue-admin-no-active-reference-declaration-v1\0")
  || FRAME(UTF8("permission-rule-set")) || FRAME(UTF8("1"))
  || FRAME(UTF8("CTR-ITEM-12-006")) || FRAME(UTF8("none"))
))
legacyReferenceSetDigest = "sha256:" + lowercaseHex(SHA256(
  UTF8("prologue-admin-no-active-reference-set-v1\0")
  || FRAME(UTF8(legacyDeclarationFingerprint)) || FRAME(targetRefBytes)
))
```

只有current edges=0且guard head absent时等价empty；成功仍返回原prepared作`committedGuard`。Matching old atomic receipt只补齐这一same command的specialized receipt；任一edge/head/digest drift=`guard_changed`。Old committed Admin ledger由ledger-first直接replay、relation calls=0。Registration/stored-record codec保持`1/1`；禁止codec bump、migration、ledger scan或raw row adoption。

Error matrix exact：wire/base64/bounds/order/duplicate/caller binding digest错=`RUNTIME_OPTIONS_INVALID`且DB 0；typed marker miss及initial target missing/tombstoned=`NOT_FOUND`；live revision错或preflight后变化/消失=`REVISION_CONFLICT(currentRevision)`（消失=0）；durable FRAME/JSON/codec/ref/digest malformed、unmarked collision和half-state=`STORAGE_CORRUPT`；same-key drift=`IDEMPOTENCY_CONFLICT`；SQLite open/transaction failure=`STORAGE_UNAVAILABLE`。Transport仅existing Host errors；日志/error不含owner、row bytes、rule/body、absolute path或DB path。

Publish-delete race仅两种：publish先则delete看到新guard/count；delete先则publish live proof失败且row/marker/edges全0。不同snapshot add由SQLite串行，guard单调；same publish replay不增guard。

### 4.3 Exact write allowlist（union31）

单一产品writer一次性领取以下无glob集合；shared长期owner不转移：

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
19. `crates/prologue-storage/src/lib.rs`
20. `crates/prologue-storage/src/sqlite.rs`
21. `crates/prologue-storage/src/atomic.rs`
22. `crates/prologue-storage/src/permission_relation.rs`
23. `crates/prologue-storage/tests/storage_conformance.rs`
24. `packages/sdk/src/policy/admin-registration.ts`
25. `packages/sdk/src/policy/ports/permission-snapshot-relation-port.ts`
26. `packages/sdk/src/host/tauri/permission-snapshot-relation.ts`
27. `packages/sdk/test/item-12/p0/permission-rule-set-admin.test.ts`
28. `packages/sdk/test/fixtures/item-12/permission-snapshot-relation.v1.json`
29. `packages/sdk/test/item-12/p0/permission-snapshot-relation.test.ts`
30. `crates/prologue-host-tauri/src/permission_snapshot_relation.rs`
31. `crates/prologue-host-tauri/tests/item_12_permission_snapshot_relation.rs`

禁止Cargo manifests/lock、package/public/API files、permission-rule-set existing fixture、default/root/receipt permissions、generated schema、ITEM-02/06文档及aggregate/context source。四command TOML和`reference.md`只由accepted `build.rs` exact27生成；其他generated output zero diff。`item_12_policy_receipt.rs`只可改两个23→27 length literals。`admin-registration.ts`只做required injection与删除production no-active construction，不改CRUD/digest/codec。Public API保持unavailable。

## 5. Contract

### CTR-ITEM-12-006

**Surface：** `createPermissionRuleSetAdminRegistration`的closed input required exact `{owner,store,clock,referenceTruth}`；`referenceTruth` exact type为`AdminReferenceTruthAdapter<"permission-rule-set", PermissionRuleSetDefinitionV1>`。Production只显式注入internal Tauri relation；无default、optional、overload或no-active fallback。

**输入 / 输出：** CRUD/get/list与accepted ACT-004逐项不变；remove把shared prepared guard和tombstone commit交给injected `inspect/commitTombstone`，成功返回原prepared作`committedGuard`。Existing 14/8 Memory harness显式传count-zero scripted double。

**稳定错误：** factory missing/extra/noncallable=`ADMIN_INPUT_INVALID`且Clock/Store/relation I/O 0；relation closed outcomes沿ITEM-06，不改成Policy异常。Exact legacy drift=`guard_changed`，old committed ledger直接replay。

**Mock / 消费方：** Memory double只证明Admin orchestration；不证明SQLite durability、ACL、crash或race。唯一production consumer wiring是internal permission-rule-set registration；public/App不能注入reference truth。

**版本：** permission-rule-set registration与stored-record codec继续exact `1/1`；snapshot/tombstone/ledger bytes、14/8 fixture及CRUD surface不变。Legacy exception不是migration/adoption。

### CTR-ITEM-12-011

**Surface：** internal `PermissionSnapshotRelationPort`提供typed `publish/get`并extends CTR-006 exact Admin adapter；Host只additive optional `permission-snapshot-relation@1` exact4。Typed get是唯一published read；generic Atomic commit/list reserved、generic get无authority。

**输入 / 输出：** semantic exact `publish({snapshotCommit,ruleSetBindings})`、`get({snapshotRef,codec})`；wire four DTO、0..1024 strict sorted unique bindings、digests、single `BEGIN IMMEDIATE`与closed tombstone union只取§3–4。Output copy/deep-freeze，只表示published candidate/dependency或Admin guard，不表示context current/verified handoff。

**稳定错误：** exact physical matrix为`RUNTIME_OPTIONS_INVALID/NOT_FOUND/REVISION_CONFLICT(currentRevision)/IDEMPOTENCY_CONFLICT/STORAGE_CORRUPT/STORAGE_UNAVAILABLE`；transport沿existing Host errors。Durable malformed/collision/half-state只可corrupt，caller/wire/order/duplicate只可options-invalid。

**Mock / 消费方：** direct consumers只有future ITEM-12 content candidate owner与CTR-006 registration；fixture fake只证明shape/order。ITEM-10、context owner、AtomicStore、public App及Mock不得直接调用Host commands或把candidate当authority。

**版本：** relation/wire/schema/digests/marker/guard/receipts均v1；topology exact27/9、registration/codec 1/1、`PrologueHost`零field、public Tauri API unavailable。改变exact4、transaction order、reserved fence、legacy branch或新增release/GC需Contract review。

## 6. 行为与边界

`FX-ITEM-12-008` root exact keys=`schemaVersion,fixtureId,relationVersion,cases,mutants`，values固定`1`、`"FX-ITEM-12-008"`、`"permission-snapshot-relation-v1"`；`cases/mutants`为dense arrays，item exact keys分别`{id,operation,request,response,expectedError,expectedCalls}`与`{id,baseCaseId,mutation,expectedError,expectedCalls}`。IDs唯一并按code-unit严格升序，不维护fixed count。Literal request/response/digest独立hand-authored，不能从candidate helper生成expected；production/fake不得按case ID返回结果。

Fixture至少含sorted IDs：`acl-absent`、`get-published-zero-edge`、`get-unmarked`、`legacy-atomic-completion`、`legacy-committed-ledger`、`legacy-drift`、`publish-delete-delete-first`、`publish-delete-publish-first`、`publish-replay`、`publish-response-loss`、`publish-target-digest-mismatch`、`publish-target-race`、`publish-zero-edge`、`storage-child-abort`、`storage-half-state`。Mutants至少含`dto-accessor`、`dto-extra-key`、`dto-inherited`、`dto-symbol-key`、`edge-duplicate`、`edge-unsorted`、`malformed-durable-frame`、`receipt-drift`。

Focused tests还必须直接证明：四DTO positive+missing/extra/accessor；27/9与四ACL集合exact/disjoint；ACL absent handler/DB 0；reserved fence先于Clock/DB；real child abort/SQL fault reopen all-none；response loss/restart replay；every specialized/atomic/durable half-state；Rust decoder与independent 004-A digest parity且无第二canonicalizer；Admin prepared response-loss不re-inspect、legacy exact success/drift、old committed ledger relation 0；publish/delete双线性化；public/API/package zero diff。Mock只证明shape/order，不能关闭Rust durability/crash gate。

## 7. 验收

`cwd=/Users/yijunwang/code/prologue`；下列11门expected exit 0，且与accepted WO-ITEM-02-008-C §7 argv逐字相同：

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

## 8. 失败与恢复

- COMMIT前validation/SQL error/abort必须rollback成row/marker/edges/heads/receipts全0；private child-process abort重启后只允许all-none。
- COMMIT后response loss/restart必须先命中same specialized fingerprint，再交叉核对atomic receipt与durable relation；不能因current target/guard后来变化改判原closed result。
- 除exact legacy prepared same-command completion外，任一half-state、digest漂移或unmarked collision稳定`STORAGE_CORRUPT`；禁止扫描别的snapshot、补边、删孤儿、adopt raw row或自动重发。
- Publish/delete并发只接受§4.2两种线性化结果。不能完整证明时返回closed error，不写补偿transaction。
- 若需要第5命令、第二truth、codec升版、generic migration、aggregate/context/revalidate/release/GC或第32文件，立即停止并回Contract review。

## 9. 开工顺序

按项目规则已用Grok CLI `xhigh`、read-only、无`--max-turns`做两轮Adeptify窄查。第一轮定位`adeptify-next/client-core/rust/storage/src/router_atomic.rs`、`secure_content.rs`、`sqlite/migrations.rs`、`tests/atomic_commit_test.rs`、`tests/secure_content_reference_test.rs`、`modules/cognia/service/source-repository.ts`及association/governor delete paths；第二轮逐项与本Contract对比。Generic atomic缺owner-scoped specialized receipt与marker/guard graph，secure content是two-phase一对一ref，association delete不是single publication transaction，canonical JSON也不兼容004-A bytes。结论：直接迁移=0、部分直接迁移=0、vendor=0；只借鉴`BEGIN IMMEDIATE`、retained receipt、fail-closed/read-after-commit安全姿势。

执行顺序固定：preflight确认无shared Host writer → additive protocol/ACL exact27 → SQLite schema/private transaction与reserved fence → Rust handlers/decoder → TS typed adapter/Admin required injection → fixture/focused tests → gates 1–7 → workspace/fmt → scoped/public zero-diff → fresh scoped review。

- [x] exact union31内完成，额外产品/文档文件为0。
- [x] 四DTO、27/9、ACL disjoint、reserved fence与public unavailable通过。
- [x] publish/get/inspect/tombstone replay、CAS、crash/restart、half-state、race与security门通过。
- [x] legacy prepared/old receipt/old committed ledger保持closed compatibility，codec仍1/1、existing fixture仍14/8。
- [x] 11个validation全部exit 0；scoped review无Blocker/P1。
- [x] Handoff只报告changed files、test结果、未运行项与剩余风险；不生成evidence/artifact/checksum目录。
