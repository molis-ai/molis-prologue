# WO-ITEM-12-009 Permission Snapshot Aggregate Readiness Design

> 本文件是本 Work Order 的唯一技术需求书。它为ITEM-10 `BLOCK-10-002-02`登记唯一owner并冻结最小正确语义。ITEM-12 已解除 hard-deny corpus（`BLOCK-12-009-03`）与 rule-set relation transaction（`BLOCK-12-009-05`）；content hash 半边已由 [`WO-ITEM-12-009-B`](./WO-ITEM-12-009-B.md) 验收，content persist-intent + exact-ref get 半边已由 [`WO-ITEM-12-009-C`](./WO-ITEM-12-009-C.md) 验收，candidate persist/get 半边已由 [`WO-ITEM-12-009-D`](./WO-ITEM-12-009-D.md) 交付。剩余 `01/02/04/06` 仍属外部 owner，因此当前只允许继续设计纠偏，不允许整页产品实现，也不得改页首为 `ready`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-009` / `CTR-ITEM-12-011` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | `P-01/P-06/P-07/A-17/C-09/SEC-10`；Architecture §9/§10；不新增requirement ID |
| 迁移分类 | `全新实现`；Adeptify没有durable immutable permission snapshot aggregate；只借鉴stable hash、subset与CAS/restart安全姿势，不复制源码 |

## 1. 功能与目标

为每个root Run、child Run或Skill/Subagent执行上下文发布owner-scoped durable permission snapshot content candidate；多个不同hash的historical rows可以合法并存，但content row或rule-set active-reference edge本身都不是current声明。对应context的既有owner必须通过authoritative durable CAS relation把exact context locator原子attach/replace到且只到一个current `ExactRef<"permission-snapshot">`。Runtime/Host重启后可`get(ref)`重算ref↔hash；每次Effect prepare前由ITEM-12同时验证传入ref仍是该context的current binding且所有source仍current，随后ITEM-10只消费verified hash。

这不是“给现有shape补一个hash”。完整结果必须同时包含：aggregate value、六层source membership、算法版本、parent lineage、content-addressed ref relation、typed relation persistence、issue/get/revalidate control order、并发/重启/lifecycle，以及给ITEM-10的最小handoff。任一适用source不能被静默省略，否则ceiling可能改变而Effect identity不变。

明确非目标：实现代码/测试、public permissions API、ITEM-10 Effect/approval/fence/reconcile、ITEM-07/18/20修改、ITEM-06第15个Admin kind、profile CRUD、Host sandbox/lease、hard-deny corpus本身、真实文件/命令/网络executor、额外validation receipt、产品allowlist、roadmap或requirement变更。

## 2. 必要背景与系统边界

### 2.1 现状证据与迁移结论

Prologue current source只有以下拼块，均不能替代本aggregate：

- `ExactRef<"permission-snapshot">` 已有 accepted relation store（WO-009-A）、content hash / ref↔hash（WO-009-B）、Domain persist-intent + exact-ref get（WO-009-C）与 candidate persist/get（WO-009-D）。仍没有 aggregate `issue`、context-current writer 或 current-binding revalidate。ITEM-10 `effect-identity.ts`尚不存在。009-C / 009-D 的 `publication` / candidate row 不是 identity fact。
- ACT-003 profile只投影posture→sandbox/approval+未解引用rule-set refs，没有current/precedence/persistence。
- ACT-004/004-A 已交付 single-row Admin 与唯一 definition content digest；WO-009-A 已把 production delete 切到 required `referenceTruth`。`activeReferenceCreatePaths="none"` 只保留为 legacy prepared compatibility，不再是 current truth。Admin snapshot fingerprint 仍不能替代 content digest。
- ACT-006-A `hard-deny-corpus-v1` 已提供 compile-time current version+digest；ACT-006-B physical enforcement 仍归 BLOCK-02。
- ACT-008 PolicyReceipt是单次capability+target decision，Host process-private、TTL/revoke且restart清空；它不是permission snapshot或durable authority。
- ITEM-02 Host manifest、ITEM-07 execution profile、ITEM-18 Character profile ref、ITEM-20 `effectivePermissionHash`都没有本WO要求的最终aggregate owner。

Adeptify由Grok xhigh只读定位并由本次窄读核证：`decision-gate/hash.ts`有stable JSON SHA-256；`decision-gate/storage-repository.ts`有owner-scoped lock/CAS但immutable evidence含`issuedAt`且record可变；`local-agent/owner-validation.ts#scopeIsWithin`只证明capability/path/duration收窄；`decision-gate-invocation-binding-store.test.ts`证明一种invocation binding可跨restart恢复。仓库没有统一permission profile/snapshot schema，更没有六层求交、source revalidation与permission handoff。因此无可直接迁移代码；classification=`全新实现`，只借fail-closed、subset和CAS行为。

## 3. 架构位置与调用链

```text
authoritative composition exact ref
→ ITEM-12 composition source resolver
→ resolve current Host physical semantic fact + hard-deny fact
→ exact-get rule sets + Character/Skill/Subagent/Start facts + parent snapshot
→ transient materialize/intersect complete ceiling + prove child subset
→ pre-commit revalidate every source
→ canonical PermissionSnapshotValueV1
→ sha256 → ref.id=hash, revision=1
→ owner-scoped AtomicStore CAS create-or-verify
→ atomically publish content row + rule-set dependency edges
→ post-publication integrity/source revalidate
→ PublishedPermissionSnapshotV1 {candidateRef, contentHash} (not current)
→ context owner CAS attach/replace exact context → current ref
→ ITEM-12 revalidate exact current binding + all sources
→ VerifiedPermissionSnapshotV1 {ref, hash}
→ ITEM-10 application prepares Effect
→ ITEM-10 Domain binds hash; later Host still asserts live receipt/fence/lease/physical truth
```

ITEM-12是value/hash/content store/service唯一writer。Profile/rule-set/Host/island/Start/hard-deny owner继续生产各自canonical facts，ITEM-12只通过窄Port读取并冻结ref/version/digest，不复制资源或成为第二权限事实源。Context-current mutable relation由context既有owner唯一写入；ITEM-12只经其read Port复验，不attach、不replace、不扫描content latest推断current。ITEM-10不接受caller hash，也不反查这些source。

### 3.1 一个还是两个snapshot

Architecture §9 Effect identity为单数`permission snapshot hash`，§10定义一个最终交集；A-18/C-09要求child只收窄。因此裁决为“一个可执行context一个authoritative current snapshot relation”，不是“store只能有一个snapshot row”。Root snapshot的`parent=null`；child/Skill/Subagent snapshot包含parent ref+hash并签发新effective candidate。Parent是lineage，不是并行execution profile。ITEM-07 current双字段`permissionSnapshotRef/executionPermissionSnapshotRef`必须由其owner在本WO ready前收敛，并冻结exact context locator、initial attach/replace CAS、relation revision与restart restore；不得在ITEM-12实现两个issuer/current writers或要求ITEM-10选择。

## 4. 技术逻辑

### 4.1 Contract 摘要

完整type、canonical frame与error owner见CTR-ITEM-12-011。Persisted `PermissionSnapshotValueV1`固定按以下顺序包含：

1. `schemaVersion/snapshotVersion`；
2. authoritative `composition` binding；
3. canonical optional `parent ref+hash`；
4. stable Host physical semantic binding；
5. `sandboxMode/approvalPolicy`；
6. sorted exact rule-set ref+definition-content-digest，以及managed/user/project/runtime四个rule-layer digest；
7. explicit Character/Skill/Subagent island lists；
8. explicit StartInput override binding或null；
9. required hard-deny corpus version+digest。

Binding只含source version、optional exact source ref与lowercase SHA-256 content digest。Preimage使用`prologue-permission-snapshot-v1\0`和U32 big-endian length frames；ref canonical bytes复用ITEM-06，hash复用ITEM-02 synchronous SHA-256，不依赖ITEM-05 JCS。`hash=sha256Digest(preimage)`，`ref={kind:"permission-snapshot",id:hash,revision:1}`；accepted `packages/sdk/src/kernel/admin/exact-ref.ts` 的`ID_PATTERN=/^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/`允许冒号与至多256字符，因此71字符`sha256:<64hex>`合法，本WO不修改该语义。Preimage不含自身ref/hash、owner/plain identity、time、decision、PolicyReceipt、grant/fence/lease、Host/runtime instance、某次Effect capability/target、raw path/argv/network body或secret。

Rule-set content digest严格等于ACT-004 canonical definition bytes的SHA-256，不等于Admin snapshot fingerprint。Rule-layer digest只哈希source literal与sorted `rule ref + accepted rule fingerprint`；empty layer也产生独立digest。Host binding必须是跨Host instance稳定的permission-ceiling semantic digest，不能在未经证明时直接复用current manifest digest。

## 5. Contract

### 5.1 Port、签发与持久化

Source Port按authority分开。ITEM-12 已有 accepted source 的 exact consume shape 见 CTR-ITEM-12-011：`PermissionRuleSetExactContentResolver` 与 `HardDenyCurrentResolver`。其余只冻结 ITEM-12 将读取的字段，不冻结外部 write API：composition exact resolver 只接受 `compositionRef` 并要求 immutable composition binding（`sourceRef` 必填）加每个适用 slot 的 selected-or-canonical-absent；Host current semantic resolver 必须返回跨 instance 稳定的 `PermissionSourceBindingV1`；island/Start exact resolver 的 present member 必须带 owner exact locator + digest，empty/null 是 canonical absent。`PermissionSnapshotCurrentBindingReadPort.inspect` 只读 `{contextRef,currentRef,relationRevision}`，无 attach/replace/list/latest。slot kinds、Host digest、`contextRef` kind 与 write CAS 仍分别属 BLOCK-01/02/04/06。

它们返回的raw canonical permission bodies只在issue/revalidate调用栈中用于完整性、intersection与subset，不能写入snapshot/Event/Effect/error。

第六个 Port 已是 accepted `PermissionSnapshotRelationPort`（owner=`packages/sdk/src/policy/ports/permission-snapshot-relation-port.ts`，adapter=`packages/sdk/src/host/tauri/permission-snapshot-relation.ts` 的 `createTauriPermissionSnapshotRelation`，SQLite=`crates/prologue-storage/src/permission_relation.rs`）。它不是 generic `AtomicStorePort`，也不是 Admin registration。Store row固定`kind=permission-snapshot`、`id=hash`、revision 1、expectedRevision 0、`permission-snapshot-value-v1@1` codec；codec bytes就是snapshot canonical bytes。Internal idempotency key与input fingerprint由hash确定。Same-content并发只能create-or-verify同一row；same id/different bytes是integrity failure，禁止update/replace/last-write-wins。`issue`/`get` 只调用 typed `publish`/`get`；row+marker+全体 rule-set edges+guard heads+receipts 在一个 `BEGIN IMMEDIATE` 内 all-or-none，并与 ACT-004 tombstone 共用同一 relation truth。这些edges只保护published content的rule-set依赖，不声明context current。普通read-then-write、JS mutex、row scan、generic Atomic commit/list 或第二reverse index均禁止。Crash recovery只允许all-or-none content publication。Port不提供public list/delete；future GC由同一reference-aware owner撤销edges并清理unreferenced row，且尊重context/Run/Effect/reconcile/audit retention。

Content publication之后，context owner才可在自己的context transaction中把已published、已复验candidate initial attach或CAS replace为唯一current ref；replace winner线性化后旧ref只保留historical/audit身份，loser不得覆盖。Publication后attach前crash允许留下unattached candidate，但不得留下current或verified handoff。该mutable relation必须与context state/lineage、relation revision及restart restore一致；ITEM-12不建立shadow current row或latest index。

Service语义固定：

- `issue({schemaVersion:1,compositionRef})`：caller不提供owner/hash/digest；两次source read夹住canonicalize/content publication，post-publication再做integrity/source复验，成功只返回published candidate，不读写context-current relation。
- `get({schemaVersion:1,ref})`：owner-scoped durable read、strict decode、重算value hash与ref relation；不声称source current或context attached。
- `revalidate({schemaVersion:1,contextRef,ref})`：get后先要求authoritative exact `contextRef → ref` current binding匹配，再由所有owner重算binding/digest、递归验证parent与subset，返回前确认同一binding/ref/relation revision未变化；成功才返回deep-frozen `{schemaVersion,snapshotVersion,ref,hash}`，不落validation receipt/cache。

跨source没有伪造的全局transaction。Resolve与content publication间任一漂移都放弃candidate并显式从current重签；same facts response-loss replay得到同ref，changed facts得到可并存的新ref。Context owner用独立durable CAS选择唯一attach/replace winner，不能用content latest代替。Runtime/Host restart后snapshot rows仍可get，current binding只从context owner relation恢复；PolicyReceipt/grant/fence/lease不恢复，每次use重新revalidate exact binding与sources。

## 6. 行为与边界

### 6.1 精确 blockers 与解除动作

| Blocker | Current evidence | 最短owner解锁；不得替代 |
|---|---|---|
| `BLOCK-12-009-01` authoritative composition/current attachment不存在 | ACT-003无current/precedence/deref；ITEM-07/18均incomplete；content row没有context locator或current writer | ITEM-07/08/17/18既有context owner冻结profile current/precedence、root/child/Skill exact locator与完整slot selection，并实现 CTR-ITEM-12-011 `PermissionSnapshotCurrentBindingReadPort.inspect`；该owner对`context → current snapshot ref` relation 唯一写入，随context state/lineage原子initial attach CAS。不得让caller交digest或让ITEM-12从row猜current |
| `BLOCK-12-009-02` Host stable permission ceiling digest不存在 | ITEM-02 manifest含instance/attestation字段；所选authorized-root revision/boundary无stable aggregate digest；WO-005仍blocked | ITEM-02/13 owner冻结跨instance semantic content bytes/digest，并向 ITEM-12 提供 current `PermissionSourceBindingV1`；绑定opaque root revision及实际可证明process/network/sandbox boundary。不得用manifest shape、raw path、grant或PolicyReceipt替代 |
| `BLOCK-12-009-03` hard-deny pure corpus | **已解除**：WO-006-A `done/accepted`，owner=`packages/sdk/src/policy/domain/hard-deny.ts`；`getCurrentHardDenyCorpus()` 提供 compile-time current version、canonical digest 与 `sourceRef=null`。ACT-006-B physical enforcement truth仍归BLOCK-02 | 保持required slot不可absent或由dangerous/never关闭；不得把catalog identity冒充Host enforcement evidence |
| `BLOCK-12-009-04` island/Start/subset fact未冻结 | ITEM-07/18/20只有refs/hash shape，未有canonical contribution owner | 各owner冻结Character/Skill/Subagent/Start exact locator、content digest、transient ceiling与subset算法，并向 ITEM-12 提供 exact-get 或 canonical absent；Plugin通过runtime rules或Skill island，不新增authority layer |
| `BLOCK-12-009-05` rule-set relation transaction | **已解除**：WO-004-A `done/accepted`，digest owner=`packages/sdk/src/policy/domain/rule-set.ts`（`digestPermissionRuleSetDefinition`）；WO-ITEM-02-008-C accepted Host/SQLite exact4 seam；WO-009-A `done/accepted`，Port=`packages/sdk/src/policy/ports/permission-snapshot-relation-port.ts`，adapter=`packages/sdk/src/host/tauri/permission-snapshot-relation.ts`（`createTauriPermissionSnapshotRelation`），SQLite=`crates/prologue-storage/src/permission_relation.rs`。Admin factory required `referenceTruth`；legacy `activeReferenceCreatePaths="none"` 只作 old prepared compatibility | 保持 edge 只是 content dependency 而非 context current；不得新增第15 Admin kind、generic Atomic publication 或第二 reverse index |
| `BLOCK-12-009-06` singular lineage/current lifecycle未被consumer接受 | ITEM-07有双snapshot字段且无authoritative current relation；lineage bound、replace/restart语义未知；ITEM-20 hash无owner | ITEM-07/08/17/20 context owner收敛为单current ref与parent lineage，冻结relation revision、CAS replace winner、response-loss inspect/replay、restart restore、ITEM-12 before/after `inspect` 及bounded traversal；ITEM-20只消费ITEM-12 verified hash，不另建issuer/current writer |

除已解除的 BLOCK-03/05 外，剩余 `BLOCK-12-009-01/02/04/06` 必须全部由各自 owner 以 accepted Contract/source 解除后，主 Session 才能按 current source 修订本 WO 为 `ready`。Mock、shape-valid ExactRef、process-private receipt/grant、caller object、聊天约定或 candidate type 都不能解除 blocker。009-C 的 persist-intent / exact-ref get 与 009-D 的 candidate persist/get 也不解除这些 blocker。

## 7. 验收

### 7.1 写范围与验证计划

当前整页仍不得改页首为 `ready`。独立切片 009-A / 009-B / 009-C 已验收；独立切片 [`009-D`](./WO-ITEM-12-009-D.md) 已 `done`（candidate persist/get）。009-C 只交付 Domain persist-intent + exact-ref get；009-D 只把该 intent 交给 009-A 形 Port。二者都不授权本页 aggregate / issue / current。禁止本页产品代码、roadmap、requirements、ITEM-07/18/20、ITEM-06 topology与vendor文件；不提交。

当前不冻结future product file allowlist、fixture path/case count或test argv，也不提前冻 01/02/04/06 外国 owner 的 exact fixture。Blocker解除后，implementation-ready修订必须按真实owner symbols给出互不冲突的exact paths，并先构造independent oracle；oracle不能按caseId分派、从candidate读expected、复刻production实现或用PolicyReceipt/Mock Host自证权限。

风险匹配的最低验证面是：

1. 正常issue→published candidate→context owner attach→get→revalidate，独立计算canonical preimage/hash/ref；未attach candidate handoff为0；
2. 每个required slot与canonical absent变化都改变hash，caller digest/receipt/fingerprint替代被拒；
3. ref id/revision、stored bytes、parent relation、rule-set/source digest与context-current binding mismatch fail closed；valid historical row不得被误报为integrity corruption；
4. production codec/store与context relation在新的Runtime/service实例上跨真实restart读回相同value/hash和唯一current ref，且live authority为0；
5. same-content concurrent CAS、source drift、response loss、same-id divergent bytes、snapshot row+dependency edges crash all-or-none recovery，以及不同candidate并发attach/replace只一个context CAS winner；
6. publication后attach前crash留下candidate但handoff为0；replace loser/旧ref可get审计但不能通过current revalidate；
7. child equal subset成功、expand失败，ITEM-10只消费current-binding+source revalidated single hash；
8. source tombstone、hard-deny升级、Host capability loss后get可审计而revalidate/Effect prepare为0。

当前可运行且必须通过的只有：

```bash
node scripts/check-docs.mjs
git diff --check -- docs/product/architecture.md docs/items/ITEM-12-policy-sandbox/README.md docs/items/ITEM-12-policy-sandbox/plan.md docs/items/ITEM-12-policy-sandbox/contract.md docs/items/ITEM-12-policy-sandbox/behavior.md
git diff --no-index --check /dev/null docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-009.md
```

最后一条因为比较对象不同，预期exit为`1`且stdout/stderr为空；其余预期exit为`0`。这些命令只证明文档结构/scoped patch，不证明产品行为。

### 7.2 Definition of Done

- [x] Requirement与Architecture证据裁决为existing IDs足够，无新增requirement；architecture登记ITEM-12唯一owner。
- [x] 冻结“historical content可并存、context current恰好一个”的语义分离，以及完整source membership、value/version、canonical preimage与content-addressed ref↔hash。
- [x] 冻结 typed relation content publication owner、issue只返回published candidate、get不声明current、revalidate核对context binding后才给ITEM-10 handoff；不新增Admin kind或第二权限事实源。
- [x] Adeptify窄调研完成并登记`全新实现`，无vendor copy。
- [x] `BLOCK-12-009-03` 由 WO-006-A、`BLOCK-12-009-05` 由 WO-004-A + WO-ITEM-02-008-C + WO-009-A 以 accepted Contract/source 解除。
- [x] content hash 可调用半边由 [`WO-ITEM-12-009-B`](./WO-ITEM-12-009-B.md) 验收；不关闭 01/02/04/06，不把本页标 ready。
- [x] content persist-intent + exact-ref get 半边由 [`WO-ITEM-12-009-C`](./WO-ITEM-12-009-C.md) 验收；不 attach current，不关闭 `BLOCK-10-002-02`，不把本页标 ready。
- [ ] 剩余 `BLOCK-12-009-01/02/04/06` 全部由各自owner以accepted Contract/source解除，尤其01/06必须冻结authoritative context-current owner、exact attach/replace CAS、relation revision/restart restore与revalidate `inspect` 语义。
- [ ] Exact source-ref kinds/cardinality、parent traversal bound、transient ceiling/subset representation和error class/category按accepted source补齐。
- [ ] Future exact product allowlist、independent fixture/oracle、direct commands与ITEM-10 integration gate冻结后，设计/执行状态才能改`ready`。
- [ ] 实现通过focused、strict、real AtomicStore restart、source-owner regression、ITEM-10 integration与scoped diff；fresh reviewer无Blocker/P1。

## 8. 失败与恢复

当前正确恢复是保持blocked，不创建“临时shape hash”、process cache、snapshot Admin kind或兼容双字段。若任何owner只能提供mutable latest、含timestamps/instance的fingerprint、无法exact revalidate的opaque digest，主Session应回到该owner补Contract，不能在ITEM-12加allowlist/exception绕过。

未来运行时：source漂移前不发布candidate；content publication不自动attach，attach/replace失败或current mismatch都不返回usable handoff；store corruption/ref mismatch quarantine并fail closed，合法historical/unattached row则不是corruption。旧source失效或旧ref被replace时snapshot仍保留审计identity但不能授权下一次use。已dispatch external effect只交ITEM-10 reconcile，snapshot不回滚、不自动重放。目标达到且剩余 01/02/04/06 未解除时停止设计扩张，不提前猜文件、fixture、bounds、context owner write API 或 Host protocol。

## 9. 开工顺序

### 9.1 Handoff

2026-08-18 leftover：009-C 已验收 content persist-intent + exact-ref get。未另开空 WO 的两半边仍被外国 owner 卡住——`issue` 信封要 `compositionRef` kind（01）；revalidate 纯函数若收“当前 source digest”会提前冻 01/02/04 exact fixture，current-binding 则属 01/06。下一步只核对剩余 `BLOCK-12-009-01/02/04/06`。01/06 仍由 ITEM-07/08/17/18/20 冻结 composition locator、context-current write 与 replace/restart/revalidate lifecycle；02 由 ITEM-02/13 冻结 Host semantic ceiling；04 由 ITEM-07/18/20 冻结 island/Start/subset。不要提前冻这些外国 owner 的 exact fixture。`PermissionSnapshotCurrentBindingReadPort.inspect` 的 `{contextRef,currentRef,relationRevision}` **仍不构成实现授权**：`contextRef` kind、write CAS、restart restore 与 lifecycle stale code 未由那些 owner accepted。ITEM-12 不得从 content row 猜 current，也不得另开 inspect 微 WO。ITEM-12 只发布这些 owner 必须满足的 consume-side Port，不提前猜其 write API、locator kind 或实现。真实依赖可并行设计，但共享文档与product writer串行。最后一个blocker解除后，用fresh context重新读取CTR-ITEM-12-011与current source，只补exact locator/bounds/error mapping/allowlist/tests，然后才把WO状态改为`ready`。ITEM-10随后在application边界接current-binding revalidated handoff，Domain只接hash；不要让ITEM-10把 009-C candidate 当 identity fact，也不要让它重新设计permission source、current relation或digest。

### 9.2 2026-08-19 leftover 核对（009-D 之后；本轮不冻）

对照 `03-012-S` / `012-T` / `02-023`：只有「独立可观察半边 + 外国 blocker 可诚实标 out of scope」才能冻字母页。009-D 已关 candidate persist/get。**本 leftover 不解 `01/02/04/06`，不把页首改为 ready，不新建 `009-E`。** 否决 issue / inspect 微 WO。不得占用 `FX-ITEM-12-003` / `017` / `018` / `023`。不得把 12-009 / 10-002 / 12-005 / 07-010 / 08-011 整页标 ready。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| 再包 009-D persist/get | **过薄，不新建** | 009-D 已把 009-C intent 交给 009-A 形 Port。再包一层 kit / 改名 factory 无新可观察行为 |
| `issue({compositionRef})` | **不能冻** | compositionRef **kind** 由 [`07-010-COMP`](../../ITEM-07-agent-start-input/work-orders/WO-ITEM-07-010-COMP.md) leftover 钉。07-010 整页仍 `incomplete/blocked`：slot DTO、source-ref kind/cardinality、ITEM-18 Character contribution、ITEM-20 Skill slot 未冻。issue 不能把这些诚实标 out of scope 还声称读 composition。**禁止** 12 实现 issue |
| `inspect` 微 WO / current-binding Domain | **否决** | inspect **输入** `contextRef` kind 由 [`08-011-CUR`](../../ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-011-CUR.md) leftover 钉。write CAS、restart restore、`relationRevision` bound、stale code 仍归 01/06。CTR-011 inspect **view** 不是实现授权。**禁止** 12 另开 inspect 微 WO |
| revalidate 纯函数 | **不能冻** | 若收“当前 source digest”会提前冻 01/02/04 exact fixture；若读 current 则属 01/06 |
| rule-layer digest 单函数 / HardDeny resolver 再包 `getCurrentHardDenyCorpus` | **微 WO，不新建** | 009-B 已编外层 preimage；inner formula 不解 issue。再包 006-A 过薄 |
| 把 009-D `publication` 当 10-002 identity | **禁止** | `BLOCK-10-002-02` 仍要 current-binding revalidate + verified hash。candidate row ≠ current ≠ handoff |
| verified 四键值形状 | **closed** by [`009-HAND`](./WO-ITEM-12-009-HAND.md) | 只编译 `VerifiedPermissionSnapshotV1`。不读 current。不关 `BLOCK-10-002-02` |
| PermissionSnapshot 五键自洽 | **closed** by [`009-VIEW`](./WO-ITEM-12-009-VIEW.md) | 必须调用 009-B CAS。不读 current。不关 `BLOCK-10-002-02` |

外国事实仍缺：

| 缺口 | 唯一 owner | 当前事实 |
|---|---|---|
| composition locator + slot DTO | [`WO-ITEM-07-010`](../../ITEM-07-agent-start-input/work-orders/WO-ITEM-07-010.md) | locator **kind** 由 [`07-010-COMP`](../../ITEM-07-agent-start-input/work-orders/WO-ITEM-07-010-COMP.md) leftover 钉；slot DTO / source-ref kind/cardinality 明确未冻。不解 `issue` |
| root current attach surface | [`WO-ITEM-08-011`](../../ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-011.md) | inspect 输入 `contextRef` **kind** 由 [`08-011-CUR`](../../ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-011-CUR.md) leftover 钉；relationRevision bound / write CAS / inspect Port 明确未冻。不解 `inspect` |
| Host semantic ceiling digest | ITEM-02/13 | manifest 含 instance/attestation；authorized-root 无跨 instance semantic digest。不得用 005-D lease 或 PolicyReceipt 替代 |
| island/Start/subset | ITEM-07/18/20 | 只有 refs/hash shape，无 canonical contribution owner |

本 leftover 没有产品 allowlist、没有新 CTR/FX。页首保持 `incomplete/blocked`。
