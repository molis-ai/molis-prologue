# WO-ITEM-04-004 Operation application service / repository

> 本页已完成逐任务 source 审计，但直接前置 WO-ITEM-04-003 尚未 accepted，且 CTR-ITEM-04-002 没有冻结可被 AtomicStore 单记录提交的 aggregate、application/repository API、command-stage fact、lease lifecycle、Clock seam、semantic replay 与 `FX-ITEM-04-003` producer。第 4～8 节给出唯一 source owner 必须接受的闭环目标；这些 gap 关闭前，本页不授权写产品 source、fixture 或测试。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-004` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-04 Contract `1.0.0-rc.8` / operation aggregate target `1` / command preimage target `1` / `FX-ITEM-04-003` target `1` |
| 直接前置 | `WO-ITEM-04-003`：当前 `incomplete / blocked`；必须先交付 accepted pure proposal/result |
| accepted primitive | ITEM-02 `AtomicStorePort`、`LeaseStorePort` 与 Clock Contract；Journal 不参与本 Action |
| 直接后继 | ACT-005/007/009/010/013、ITEM-03/05/08/10/14/16/23/25/27/30 的窄 Operation command/query consumer |

## 0. 当前裁决与 exact blockers

**不可开始开发。** accepted ITEM-02 primitive 能提供单 logical record 的 full-retained Atomic idempotency、optional fenced CAS、owner-bound stable list，以及 current-holder Lease；它不能原子提交两个 record，也不能替 ITEM-04 决定 Operation/Attempt aggregate、command stage、public outcome或恢复语义。

若当前三文件候选直接开工，执行者至少要自行决定一个 aggregate codec、Attempt 定位方式、两阶段 `beginAttempt`、application command facts、lease key/TTL、Clock、error mapping和 retry 语义。这会在 WO 内建立第二 Contract owner，并可能把 Operation 与 Attempt 做成两个顺序写入。因此保持 `incomplete / blocked`。

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-04-004-01` | 直接前置 WO-ITEM-04-003 仍有 12 个 source blocker，没有 accepted `OperationRecordV1`、`AttemptRecordV1`、closed command、atomic proposal/result或 Attempt ref validator | CTR-ITEM-04-002 / WO-ITEM-04-003 owner | 先接受 WO-003 第 5.2 节全部 declaration、cross-ref/revision/preimage/error决策和 fixture；本 WO 只 import，不复制 reducer/state table |
| `BLOCK-04-004-02` | Plan 把不存在的 `FX-ITEM-04-003` 列为 ACT-004 input，仓库没有 producer，ACT-004 output/write scope也没有 fixture path | ITEM-04 `plan.md` ACT-004 owner | 把第 7.1 节 exact fixture path改为 ACT-004 output并加入唯一四文件 allowlist；或建立 accepted 无重叠 predecessor。二选一 |
| `BLOCK-04-004-03` | AtomicStore 一次只提交一个 `(owner,kind,id)` record；current叙述却要求 Operation + Attempt 同事务，没有 aggregate record或 batch Contract | CTR-ITEM-04-002 persistence owner | 接受第 4.2 节推荐的 single `operation.aggregate` record与codec；若拒绝，必须由 ITEM-02 先接受真正 batch primitive。禁止两个顺序 `commit` 冒充 atomic |
| `BLOCK-04-004-04` | `AttemptTransitionInput` 只有 `attemptRef`，没有 owning `operationRef`；Attempt ID grammar也未规定可逆地包含 Operation ID，因此 repository 无法定位 aggregate | CTR-ITEM-04-002 API owner | 推荐给所有 Attempt mutation显式增加 exact `operationRef`；或冻结唯一可逆 Attempt-ID mapping及validator。不能扫描全部 Operation，也不能建非原子第二 index |
| `BLOCK-04-004-05` | `beginAttempt` 注释说“写 dispatch fence”，transition table又要求 prepared Attempt先 durable；一个 command至少两次 aggregate CAS，但 command stage和两次 Store idempotency key均未定义 | CTR-ITEM-04-002 + BEH-ITEM-04-004/005 owner | 冻结 `reserved → dispatch_fenced` 两个durable application stages、每stage fresh Atomic key/fingerprint、response-loss resume规则和最终 outcome；不得在一个Atomic key上换input |
| `BLOCK-04-004-06` | 没有 application source factory、dependency shape、source export set，以及 command/query 是否同object实现的决定 | CTR-ITEM-04-002 application owner | 接受第 5.2 节 exact declaration checklist：factory、service、narrow effects、public-shaped source types和internal-only exports |
| `BLOCK-04-004-07` | 没有 `OperationRepository` Port的方法、aggregate envelope、preimage、commit receipt、lease token、list page或 recovery inspect shape | CTR-ITEM-04-002 repository owner | 接受第 5.3 节 exact declaration checklist；repository只映射 accepted Domain proposal与ITEM-02 primitive，不实现transition |
| `BLOCK-04-004-08` | aggregate `kind/id/codecId/codecVersion`、owner digest、Atomic envelope revision与public Operation/Attempt refs的关系未冻结 | CTR-ITEM-04-002 codec/identity owner | 冻结第 4.2/5.3 节全部值及 canonical encode/decode；relationship mismatch必须 `STORAGE_CORRUPT`且零write |
| `BLOCK-04-004-09` | public raw `idempotencyKey` 如何派生opaque command ID、command fingerprint、per-stage Atomic key与Store `inputFingerprint`均未定义 | CTR-ITEM-04-002 command preimage owner | 接受第 4.4 节 byte-exact domain separator、canonical JSON key order、absence/array/number/digest规则；raw key不得持久化、返回或记录 |
| `BLOCK-04-004-10` | Atomic replay只返 commit receipt，不返旧semantic snapshot；current Contract没有 retained command fact，也没有规定 replay after later revisions返回原outcome还是current projection | CTR-ITEM-04-002 idempotency owner | 冻结 aggregate内bounded/full-retained command fact或其他单owner方案、fact capacity/compaction和 same-key replay output；禁止新增非原子 command ledger |
| `BLOCK-04-004-11` | snapshots含 ExactRef revision，但 command inputs另带expected revisions；aggregate/Attempt revision coupling仍是 WO-003 blocker，repository无法判断合法 postimage | CTR-ITEM-04-002 Domain owner | WO-003先冻结每edge exact before/after refs；repository只验证 proposal/envelope relation，不重算第二套 revision规则 |
| `BLOCK-04-004-12` | `BeginAttemptInput.leaseFence`由caller提供，却没有 lease key、holder、acquire/renew/release capability或 ownership proof；consumer拿不到安全 lease lifecycle | CTR-ITEM-04-002 lease owner | 推荐从 caller input删除raw fence，由 owner-bound repository用runtime instance获取mutation lease；若保留caller fence，必须先新增唯一窄 capability和proof Contract，不能把LeaseStore交给consumer |
| `BLOCK-04-004-13` | lease key derivation、holder、TTL、held interval、renew、post-commit release failure与restart takeover未冻结 | CTR-ITEM-04-002 + BEH-ITEM-04-005/006 owner | 接受第 4.6 节 exact mapping和failure table；建议 holder=`runtimeInstanceId`、TTL=`30000`、lease只覆盖read/propose/commit，release是post-commit cleanup |
| `BLOCK-04-004-14` | Operation timestamps需要一次 deterministic time，但没有 `ClockPort`或same-domain narrow effects seam；lease内部Clock不能当Domain wall time | CTR-ITEM-04-002 Clock/application owner | 接受一个 exact `OperationEffectsPort.sampleClock()` seam或明确依赖 accepted `ClockPort`；new command一次、replay/query零次，continuity规则必须source-defined |
| `BLOCK-04-004-15` | cancel/timeout语义不闭合：Port无 AbortSignal/timeout input，Application也没有 executor abort/status Port；BEH却要求 post-dispatch abort后按receipt决定terminal/reconcile | CTR-ITEM-04-002 + BEH-ITEM-04-003 owner | 明确 ACT-004 只提交哪种 verified cancel fact，谁拥有abort/status I/O，以及 timeout如何成为known-no-dispatch或unknown；无proof不得直接failed/cancelled |
| `BLOCK-04-004-16` | `settleAttempt<T>`允许任意T，不能 closed decode/canonical hash/bound size；terminal typed projection、usage/resource/evidence refs与error strings的schema/bounds未冻结 | CTR-ITEM-04-002 terminal projection owner | 用schema-registered closed safe projection/ref+digest替代unbounded generic，或冻结可验证codec registry owner；正文继续走ResultResource |
| `BLOCK-04-004-17` | public error表漏 `REVISION_CONFLICT` 于 CTR行，且 Domain invalid、foreign/missing、Atomic/Lease/Clock/codec、post-commit unknown的映射和优先级不完整 | CTR-ITEM-04-002 error owner | 接受第 4.5 节 precedence和closed mapping；不得从exception message猜commit或回显owner/holder/raw input |
| `BLOCK-04-004-18` | `get/list/replay` 的 exact-ref stale行为、query fingerprint/filter normalization、sparse page/cursor、terminal decode及 command-fact recovery API未定义 | CTR-ITEM-04-002 query/recovery owner | 冻结第 5.4 节 query/list/replay/inspect exact shape；query零Clock/lease/commit，cursor只透传accepted Atomic cursor语义 |
| `BLOCK-04-004-19` | Architecture说retry新 Attempt，CTR-ITEM-04-008说public retry新 Operation；ITEM-03 failover又需要同Operation内下一Attempt，current Port无该internal command | architecture + CTR-ITEM-04-002/008 owner | 明确 public rerun与internal failover两条命令、eligibility/evidence/budget owner和atomic aggregate edge；unknown永不retry |
| `BLOCK-04-004-20` | Model/Function/Agent/Effect consumer需要 `new/join_running/replay_terminal/reconciliation` 等closed outcome、typed projection与restart seam，current Promise只返回Snapshot，无法安全决定dispatch | CTR-ITEM-04-002 consumer handoff owner | 接受第 2.3/5.2 节 capability/outcome union并逐consumer验证；consumer只得Port，不得得repository或Store |
| `BLOCK-04-004-21` | `FX-ITEM-04-003` 没有closed schema、case count、independent oracle或response-loss/concurrency corpus | ACT-004 fixture owner | 接受第 7.1～7.3 节 exact `104` rows与oracle；fixture literal expected不得由candidate生成 |

解锁顺序固定为：`WO-003 accepted → CTR/Architecture关闭03/04/05/08/11/15/16/19 → CTR关闭06/07/09/10/12/13/14/17/18/20 → Plan/Behavior关闭02/21 → 重新pin全部source SHA → 设计评审`。即使设计改为 `ready`，执行仍必须等待所有真实 predecessor accepted。

## 1. 功能与目标

### 1.1 最终用户结果

本任务最终应交付 owner-bound Operation application service和唯一 repository Port，使所有执行领域通过同一窄 capability得到以下事实：

- `prepare` 对同一owner、kind、Session、canonical input与key只创建一个Operation；明确返回new、join或terminal replay，不让consumer猜是否可以dispatch。
- 每个Attempt在外部dispatch前先有durable prepared fact，再有durable dispatch fence；fence之后结果不明只能unknown/reconcile。
- Operation与其Attempt作为一个logical aggregate一次fenced CAS发布；不存在一半terminal、一半running的可见窗口。
- same-key/same-fingerprint在commit response loss或restart后恢复同一logical outcome；changed fingerprint稳定 conflict，不能多建Attempt。
- 同Operation mutation在单service FIFO；跨Runtime/process由Lease fence + Atomic CAS裁决；different Operations可并行。
- terminal immutable；public retry创建linked新Operation；若source接受internal failover，每次也必须创建distinct Attempt并保留原Attempt。
- query/replay只返回安全、有界、owner-isolated snapshot/ref/projection；正文、secret、raw provider frame、绝对路径不入aggregate/error/log。

覆盖 `S-04`、`S-05`、`A-03`、`A-13`、`REL-05`、`SEC-05`，实现 CTR-ITEM-04-002 与 BEH-ITEM-04-003～008 的 Application/Repository部分。

### 1.2 明确非目标

- 不实现或复制 WO-003 Domain reducer、Operation/Attempt state table、operation-ref/Attempt-ref validator。
- 不实现 public `runtime.*` facade、package export/API report、event journal/subscription、ResultResource、Provider、Tool、Effect executor、usage ledger或recovery classifier。
- 不修改 ITEM-02 Atomic/Journal/Lease实现，不创建batch transaction，不复制其idempotency/fence/Clock/error算法。
- 不让consumer传OwnerScope、runtime identity、Clock reading、lease key/holder/fence、Atomic key、codec或repository handle。
- 不把 Journal 当command ledger；Journal没有idempotency key且本Action调用数必须为0。
- 不以Memory fake证明跨进程、crash durability、external effect at-most-once、Host安全或真实Clock。
- 不自动retry unknown、timeout、cancel或response-loss；不以新key绕过conflict。
- 不建立额外结果归档目录；验收事实只来自source、fixture、tests、Git diff与CI。

## 2. 必要背景与系统边界

### 2.1 唯一 owner 矩阵

| 事实 / 模块 | 唯一 owner | 本任务行为 |
|---|---|---|
| Runtime identity / OwnerScope / ExactRef结构 | ITEM-02 `kernel/identity.ts` | type/value seam只读消费；owner由factory注入 |
| ClockReading / ClockPort | ITEM-02 Host Contract + clock kernel | 只经accepted Port或same-domain narrow seam消费，不重定义Clock |
| Atomic full-retained idempotency/CAS/codec envelope | accepted ITEM-02 ACT-003 | repository adapter消费；不复制Map/ledger/fingerprint算法 |
| Lease holder/fence/dual expiry | accepted ITEM-02 ACT-004 | repository adapter消费；不公开 `assertCurrentFence` |
| Journal physical offset | accepted ITEM-02 ACT-004 | 本Action零调用；ACT-005之后唯一消费 |
| Operation/Attempt record、transition、proposal | ITEM-04 ACT-003 | direct import accepted exports；Application/Repository不写第二switch |
| Operation application command facts、orchestration、repository mapping | ITEM-04 ACT-004 | 本任务唯一生产，需CTR先冻结 |
| external dispatch/abort/status receipt | ITEM-03/10/14/25等对应executor owner | 本任务只接受accepted safe fact/ref/digest；不执行 |
| event/resource/usage/reconciliation evidence | ITEM-04后续Action及ITEM-03/10 owner | 只保存accepted exact refs/safe projection |

### 2.2 唯一调用链

```text
App adapter
→ public facade（后续 ACT-014）
→ consumer use-case（ITEM-03/05/08/10/14/25/27）
→ OperationCommandPort / OperationQueryApi
→ ACT-004 Operation application service
→ ACT-004 owner-bound OperationRepository
   ├→ accepted LeaseStorePort：mutation lease
   └→ accepted AtomicStorePort：single aggregate fenced CAS
→ accepted ACT-003 pure proposal/projector
→ immutable command outcome / snapshot / stable error
→ 后续 event/resource/recovery owner
```

Application必须先经repository取得owner-bound durable preimage，再调用accepted pure Domain。Domain不import repository；repository不依据state字符串重算transition；consumer不deep import任何一层。

### 2.3 后续 consumer handoff

| Consumer | 只可获得的 capability / outcome | 禁止依赖 |
|---|---|---|
| ITEM-03 Model | prepare/begin/receive/settle/unknown/reconcile；明确new/join/terminal/reconcile outcome；usage/resource exact refs | Operation repository、Atomic/Lease、raw owner/fence；自动retry unknown |
| ITEM-05 Product Function | prepare零Provider、run只经Operation command + Model/Event/Resource Ports | 自建Operation/Attempt或terminal ledger |
| ITEM-08 Agent loop | Run/Turn投影关联exact Operation/Attempt；控制面只提交verified facts | 第二event sequence、直接改Attempt、unknown后continue |
| ITEM-10 Effect | dispatch fence、known receipt或reconciliation fact | 以timeout/abort请求冒充known terminal |
| ITEM-14 Tool | tool execution Operation/Attempt safe refs | Tool executor持有repository或Store |
| ITEM-16 replay/rewind | query/replay snapshot与immutable lineage | mutation capability、terminal reopen |
| ITEM-23 intake、ITEM-27 AppData | operation/result refs与narrow command Port | 产品entity/index进入aggregate |
| ITEM-25 background | background Operation/Attempt fence与recovery state | lease token外泄、lost worker late overwrite |
| ITEM-30 migration | compat mapping只消费public-shaped ref/snapshot/replay | Adeptify ledger双写或复制repository |

consumer source已暴露的额外gap仍由对应owner处理：ITEM-03 terminal usage顺序、diagnostic kind/projection、同Operation failover新Attempt，以及ITEM-08/10当前把CTR-004/005叙述成Operation Port的编号漂移，均不能由本WO暗改。

## 3. 架构位置与调用链

本任务的唯一调用链见第 2.2 节；本节固定该调用链可依赖的 source preimage 与 ITEM-02 primitive 边界。任何实现若改变第 2.2 节依赖方向，须先回到 Architecture / CTR owner，不能用新的import path反向定义架构。

### 3.1 本轮 source pins

| Source | SHA-256 | 本任务可依赖的事实 |
|---|---|---|
| `docs/product/requirements.md` | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` | requirement IDs、安全、幂等、恢复结果 |
| `docs/product/architecture.md` | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` | Application→Port、Operation/Attempt、unknown/reconcile硬边界；retry叙述有gap |
| ITEM-04 `plan.md` | `a023c68912f97416ef29540b8096b68b7c2c007fd90620a88f04096c753106c2` | ACT-004三产品文件owner；fixture producer缺失 |
| ITEM-04 `contract.md` | `2c696f27ba54368fcc9d7d94d87e056e7714560fbde6236cdb03f818bbbe91dd` | public-shaped Port/input/snapshot；application/repository/aggregate未冻结 |
| ITEM-04 `behavior.md` | `baf57d1350b3d008c969533f2d7fcea477647e8d22e81447eeac05c8876af65e` | cancel/idempotency/crash/concurrency/retry目标 |
| `WO-ITEM-04-003.md` | `cbb922ee42f32599822eba13d8bfc6cd33ed95675b95568e8ee031ee012c94a9` | direct predecessor target；当前未accepted |
| ITEM-02 `contract.md` | `58ef4bce754b45abaaa67a51ab142513ca62f77ee02254df7484813e584c601b` | accepted Atomic/Lease/Clock exact Contract |
| `WO-ITEM-02-003.md` | `4a86ed3d4a69336748107ffe44d516ae8c0ff6c93c7b441518709a725ccec9bd` | accepted Atomic implementation/fixture/test handoff |
| `WO-ITEM-02-004.md` | `362020668944c7235c6e8565dd4bad1b81d67efb852213d4aaf94b846c3b7a04` | accepted Journal/Lease implementation/fixture/test handoff |
| `host/contract.ts` | `fb5651f6d587db71ecd5cbdc65b9f49050b954e42b5a873568d425ef14dcea83` | public Port/type唯一source |
| `storage/atomic-store.ts` | `d597793093553a40bf0118b958f1f93aa86b91a697e126b8ee216eec2f30b5d1` | accepted JS Atomic primitive |
| `storage/journal-store.ts` | `3ac83b707aabe619aedfd618d8d200896a16c6ba13f5994a8539fa870ef052ec` | accepted Journal primitive；本Action调用0 |
| `storage/lease-store.ts` | `45e1ea4e3da7d812d186cf85dbc20a834a3c94745a46bee2c4c79e1eaca1ec8e` | accepted JS Lease primitive |

任一source SHA漂移必须先重审语义、consumer与allowlist。未存在的 ACT-003/004 产品文件不拥有反向定义Contract的权力。

### 3.2 accepted AtomicStore closed boundary

本任务只可调用accepted exact methods：

```ts
interface AtomicStorePort {
  get<T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null>;
  list<T extends CanonicalStoreData>(input: StoreList<T>): Promise<StablePage<StoredEnvelope<T>>>;
  commit<T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt>;
}
```

关键不变量：

- 一个 `commit` 只处理一个logical record；不存在multi-key/batch transaction。
- new idempotency key先按 `(ownerDigest,idempotencyKey)`查询full-retained entry；same fingerprint exact replay原receipt，changed fingerprint=`IDEMPOTENCY_CONFLICT`，且在current fence/CAS之前完成。
- new mutation再验证optional exact lease key/fence、expected revision与capacity；record和idempotency publish原子。
- fenced input必须同时带 `leaseKey`与`leaseFence`；receipt必须带exact同fence。lease-less与leaseful branch不可混用。
- repository不得复制Atomic canonical preimage、retention table、revision loop、Map/queue或error factory。

Atomic commit receipt只含ref/revisions/input fingerprint/value digest/fence，**不含旧semantic command output**。因此 semantic replay是ITEM-04仍需冻结的独立问题，不能声称“Atomic full-retained”自动解决第0节 blocker 10。

### 3.3 accepted LeaseStore closed boundary

- key/holder都是safe ASCII UTF-8 `1..256` bytes；TTL exact integer `1000..300000`。
- acquire同holder且active只返回原snapshot、不延长；其他holder=`LEASE_HELD`；exact expiry takeover严格增fence。
- renew/release只接受current holder+fence；late/expired/takeover后调用=`LEASE_LOST`。
- 每次method只取一次Lease内部Clock reading并同时维护wall/monotonic deadline与fingerprint；rollback/drift/overflow=`CLOCK_UNSAFE`且零mutation。
- fenced Atomic commit在其transaction内重检current unexpired fence；应用层不能以cached lease snapshot授权写入。
- `assertCurrentFence`是implementation seam，不是public Port；ACT-004不得导入或公开。

### 3.4 Journal 对本 Action 为真实 N/A

`JournalStorePort.append`没有idempotency key，physical offset属于ACT-005 canonical event owner。本任务不写event/outbox，也不允许借Journal保存command事实。production与test都要求 Journal call count exact `0`；把Journal加入factory/dependency/import即source-conformance失败。

## 4. 技术逻辑与控制顺序

### 4.1 当前 public-shaped API 不是可执行 Application Contract

current Contract列出 `OperationCommandPort.prepare/beginAttempt/markReceiving/settleAttempt/markAttemptUnknown/reconcileAttempt/cancel/retryAsNewOperation` 和 `OperationQueryApi.get/list/replay`。但只返回snapshot，未说明：

- prepare是new、join active还是replay terminal；
- begin是prepared reserve、dispatch fence还是两者；
- same-key replay后是否继续外部dispatch；
- expected revision来自ref还是独立number，二者冲突谁优先；
- unknown/reconcile、cancel/timeout所需proof；
- generic terminal result的canonical encoding；
- response-loss/restart应读取什么command fact。

因此 implementation不能把这些interface直接转成一组`switch + atomic.commit`。CTR必须先接受第 5 节 declaration与第 4.3～4.8 节顺序。

### 4.2 single aggregate 是最小可行 persistence decision

在不修改 accepted ITEM-02 的前提下，唯一能满足 Operation+Attempt atomic visibility的最小方案是一个 owner-bound logical record：

```text
Atomic kind target       = operation.aggregate
Atomic record id target  = exact Operation id
codec id target          = prologue.operation.aggregate
codec version target     = 1
public Operation ref     = {kind:"operation", id:<same id>, revision:<envelope revision>}
```

aggregate target必须包含 accepted Domain Operation record、全部有界 Attempt records、accepted durable command facts和schema version，并被一次codec encode成一个CanonicalStoreData object。是否采用上述exact strings仍必须由CTR接受；未接受前它们只是最小修订target，不是开工授权。

此方案的强制结果：

1. 一个Domain proposal的完整postimage只对应一个Atomic `commit`，expectedRevision等于aggregate envelope current revision。
2. Store receipt `ref.kind`是storage kind，不能直接cast为public Operation ref；repository按accepted mapping fresh创建public ref并验证revision/value关系。
3. Attempt mutation输入必须能直接确定owning Operation id；推荐显式带operationRef。
4. list只按single aggregate kind读取，project后保持Atomic page顺序/cursor；不得在页面后过滤再伪装满页。
5. command facts必须位于同aggregate或由另一个真正atomic primitive支持；不能额外写command row后期补齐。
6. aggregate/command fact的最大Attempts、最大facts、encoded bytes与terminal retention必须source-defined；无界array不是accepted方案。

若source owner选择two-record Operation/Attempt，必须先扩展ITEM-02为真正bounded atomic batch并给Rust/JS parity；本WO不能自行实现transaction coordinator、redo log或“失败再补写”。

### 4.3 command stage 与唯一 control order target

每个mutation method必须遵循同一outer顺序；method-specific Domain steps由accepted WO-003决定：

1. closed capture method/input；拒绝missing/extra/symbol/inherited/accessor/class/array/Proxy/coercion/explicit undefined。getter call exact `0`。
2. 验证所有primitive/ref/digest/bounds；先验证operationRef，再验证attemptRef；不做I/O。
3. 用injected Runtime identity和raw key在内存中派生opaque command ID与canonical command fingerprint；raw key此后不可进入value/error/log。
4. owner-bound read aggregate/command fact。same command ID + changed fingerprint立即conflict；accepted terminal/replay fact直接返回，Clock/Lease/commit皆0。
5. 对new/resumable command进入same-operation FIFO；入队后重读aggregate/fact，避免排队期间state漂移。
6. 新command只取一次accepted Clock reading并closed validate；restart/resume已有accepted time时Clock call=0。query永远0。
7. 通过repository acquire mutation lease；获得的key/holder/fence必须exact验证。`LEASE_HELD/LOST/CLOCK_UNSAFE`前Domain/commit皆0。
8. lease内再次read；再次执行command fact/revision/state/preimage检查。changed/malformed/corrupt停止。
9. 调accepted WO-003 pure Domain得到proposal；proposal error按第4.5节map，write-set为空。
10. repository验证proposal preimage、aggregate codec、owner/ref/revision/command-stage relation，并执行一次fenced Atomic commit。
11. 验证receipt exact ref/revisions/fingerprint/valueDigest/leaseFence；不从exception猜commit。response unknown转入same-key inspect路径。
12. 若该application command还有下一durable stage，使用fresh stage Atomic key/fingerprint从第8步继续；不得复用前一Store idempotency key。
13. 生成fresh deep-frozen semantic outcome。commit已成功后release lease；release只做cleanup，不回滚/改写结果。
14. 退出FIFO。caller输入后续mutation不得改变result；error只含safe context。

`beginAttempt`的minimum stage target是：

```text
stage reserve_attempt
→ aggregate CAS：Operation running + new Attempt prepared + command fact reserved
→ response loss可same-key继续，external dispatch count仍0
stage fence_dispatch
→ aggregate CAS：Attempt dispatched + dispatch binding + lease fence fact
→ 返回 dispatch-ready outcome
→ caller才可调用其executor
```

若Domain source选择一次proposal直接到dispatched，则必须同时修正“Attempt prepared durable”与crash-resumable要求；ACT-004不能自行跳过第一fence。

### 4.4 canonical command/preimage target

CTR必须冻结两层不同fingerprint，且测试逐byte独立计算：

1. **Application command identity/fingerprint**：决定raw idempotency key是否同一logical command及semantic replay。
2. **Atomic Store input fingerprint**：由accepted ITEM-02 StoreCommit frame决定每个aggregate CAS stage replay。

推荐的application frame target是：

```text
commandId = "operation-command:" + HEX_LOWER(
  SHA256(UTF8("prologue-operation-command-id-v1\0" +
    JSON({"idempotencyKey":<raw>,"ownerDigest":<owner digest>})))
)

commandFingerprint = "sha256:" + HEX_LOWER(
  SHA256(UTF8("prologue-operation-command-v1\0" +
    JSON({"command":<discriminant>,"ownerDigest":<owner digest>,"payload":<closed payload>})))
)

stageAtomicKey = "operation-store:" + <command digest hex> + ":" + <closed stage>
```

JSON要求UTF-8、无BOM/空白、fixed key order、optional absence不编码、禁止undefined/non-finite/-0/bigint；bigint若source需要必须以accepted canonical decimal string编码。payload每个command的exact key order、array去重/排序、nested projection codec和size bounds尚未冻结，因此上述target不可直接实现。

至少必须分别冻结：prepare、reserve-attempt、dispatch-fence、mark-receiving、settle、mark-unknown、reconcile、cancel、public-retry、internal-next-attempt的closed payload。`inputFingerprint`/`terminalFingerprint`/`evidenceDigest`不能只验证“像字符串”；必须是accepted canonical digest且绑定exact operation/attempt refs、schema和所有durable facts。

### 4.5 error precedence 与映射 target

source owner必须接受以下唯一precedence；执行者不能调换顺序来迎合实现：

1. malformed outer descriptor / primitive / digest / ref grammar；
2. Runtime identity / owner scope validation；
3. aggregate/codec/command fact/ref relation corrupt；
4. missing / foreign / purged operation统一 `OPERATION_NOT_FOUND`；
5. exact ref或explicit expected revision mismatch → `REVISION_CONFLICT(currentRevision)`；
6. same opaque command ID + changed canonical fingerprint → `IDEMPOTENCY_CONFLICT`；
7. lease acquire/current fence/Clock failure → accepted `LEASE_HELD | LEASE_LOST | CLOCK_UNSAFE`；
8. Domain invalid transition / terminal / reconciliation/retry guard；
9. Atomic CAS race → `REVISION_CONFLICT(currentRevision)`，不silent rebase；
10. commit/receipt/transport result不能证明 → stable storage/reconciliation outcome，不能从exception guess；
11. success/replay outcome。

current `SessionOperationError`与CTR行未闭合invalid-input code、`LEASE_HELD`、storage/clock codes、revision context和operation-specific retry hints。CTR必须给byte-exact closed mapping。至少满足：

- `currentRevision`必须且只出现在`REVISION_CONFLICT`；foreign owner不带current ref/revision。
- `LEASE_HELD/LOST`不回显holder；raw key、owner digest、input、result正文、cause、path不出现在error。
- `STORAGE_CORRUPT`永不自动retry；Store response unknown不映射成确定failed/cancelled。
- malformed Domain record与invalid caller input必须可区分为internal corruption和safe input error；不能都用arbitrary string `INVALID_TRANSITION`。

### 4.6 lease / FIFO / concurrency target

推荐的最小mapping，需由CTR/BEH接受后才生效：

```text
lease key    = "operation.mutation:" + SHA256_HEX(
                 UTF8("prologue-operation-mutation-lease-v1\0" +
                   JSON({"operationId":<id>,"ownerDigest":<digest>})))
lease holder = RuntimeIdentity.runtimeInstanceId
lease ttlMs  = 30000
held range   = second read → Domain proposal → Atomic commit receipt validation
```

- lease key/holder必须满足accepted safe ASCII `1..256`；owner只由factory注入。
- same service按Operation id维护FIFO mutation queue；queue仅是进程内顺序，不是durable truth，不复制Atomic queue/ledger。
- FIFO任务取消只在尚未取得lease且未写任何stage时可确定取消；一旦stage durable，必须same-key inspect/resume或reconcile。
- two concurrent same-key same-fingerprint共享同logical promise或一个执行、一个fact replay；changed fingerprint稳定conflict。
- same Operation different commands严格FIFO；跨service/runtime由lease+CAS一winner。loser不silent reload并应用旧command到新state。
- different Operations不共享global mutex/lease，可并行；同Session也不串行化。
- acquire response loss：same holder active reacquire可返回same snapshot但不延长；无法验证snapshot时不commit。
- commit成功后release response loss不回滚command。same holder可在下一显式command重获原snapshot并release；进程重启只能等expiry/takeover。此cleanup语义及caller outcome仍须CTR明确。
- operation executor若需要跨provider-call长lease，必须是另一个accepted capability；本mutation lease不得暗中续租或当provider ownership token。

### 4.7 cancellation / timeout / terminal

| Situation | ACT-004可安全提交的事实 | 禁止行为 |
|---|---|---|
| prepared Operation，尚无Attempt | accepted cancel command → cancelled，dispatch 0 | 先建Attempt再cancel |
| prepared Attempt，dispatch fence未提交 | cancel prepared Attempt/Operation；executor 0 | 把排队/lease wait timeout写成post-dispatch failure |
| dispatch fence已提交、executor明确not-dispatched | 只有accepted proof owner允许确定cancel/fail | 仅凭AbortSignal或timeout猜proof |
| dispatched/receiving，abort有known terminal receipt | settle cancelled/failed，绑定receipt digest | 先terminal再补receipt |
| dispatched/receiving，abort/timeout response unknown | Attempt unknown + Operation reconciliation_required | 自动retry、新Attempt或写cancelled |
| terminal | identical replay零write；different binding conflict | reopen、覆盖error/result或追加事实 |

ACT-004本身没有external executor，因此 timeout timer、abort invocation与status query对source execution是N/A；它只验证并提交由唯一executor/reconciliation owner生产的closed fact。若产品要求Operation Port主动abort，必须先新增accepted narrow executor control Port及allowlist，不能在现有三文件里调用Provider/Tool/Host。

### 4.8 crash / response-loss / restart

| Failure point | durable truth | same-key recovery | external dispatch rule |
|---|---|---|---|
| input validation / command derive前 | none | full restart | 0 |
| FIFO等待 / lease acquire前 | none | full restart | 0 |
| lease acquired、first aggregate commit前 | none；lease可能active | reacquire same holder或expiry/takeover；重读 | 0 |
| Domain proposal后、Atomic commit前 | none | 重读+重算proposal | 0 |
| `reserve_attempt` commit后response loss | prepared Attempt + command stage durable | inspect stage并继续fresh `fence_dispatch` stage | 0 |
| `fence_dispatch` commit后response loss | dispatched fence durable | 返回same dispatch-ready fact；**不得自动调用executor** | restart视为可能已dispatch |
| caller收到fence后、executor call前崩溃 | 与上一行不可区分 | recovery classifier要求status/evidence；不足即reconcile | auto dispatch 0 |
| executor已dispatch、terminal receipt前崩溃 | Attempt dispatched/receiving | status/evidence owner对账；未知→unknown | auto replay 0 |
| mark unknown commit response loss | reconciliation_required durable | same key返回same state | retry/dispatch 0 |
| terminal aggregate commit response loss | terminal durable | command fact/repository inspect返回same terminal outcome | Provider/Tool call 0 |
| release response loss | commit truth不变，lease可能active | same holder cleanup或exact expiry | 不改变semantic result |
| new Runtime instance restart | old holder不能release/renew | owner-bound read；等lease expiry/takeover；command fact决定resume/replay | unknown始终0 auto dispatch |
| aggregate/command fact corrupt | no new write | `STORAGE_CORRUPT`，交repair owner | 0 |

Application不创建background restart loop。任何恢复动作只由caller显式same-key调用或后续Recovery API分类；没有durable proof时不使用新key试探。

## 5. Contract closure target

### 5.1 Contract 六要素

| Surface | Input | Output | Stable errors | Mock / consumer | Versioning |
|---|---|---|---|---|---|
| Operation application command | closed public-shaped command + injected owner/dependencies | closed `new/joined/replayed/applied/reconciliation` outcome | source gap；第4.5节 | literal driver；ITEM-03/05/08/10/14/25/27 | command/preimage schema 1；method/outcome/error change breaking |
| Operation query/replay | exact Operation ref或closed stable list query | immutable snapshot/page/terminal projection | source gap | memory repository；App/replay/migration | query fingerprint/cursor/projection schema 1 |
| OperationRepository | owner-bound aggregate get/list + lease acquire/release + proposal commit/inspect | frozen aggregate/lease/commit fact/page | accepted Store/Lease codes + mapped operation codes | accepted Atomic/Lease kernels | aggregate/codec/relation schema 1 |
| command fact/stage | opaque command identity + canonical fingerprint + stage | retained safe semantic outcome/preimage | idempotency/corrupt | response-loss fixture | fact schema/capacity/retention breaking |
| mutation lease | derived Operation key + injected holder/TTL | opaque internal lease fact | lease/clock errors | accepted Lease kernel | derivation/TTL/held range breaking |

### 5.2 Application source exact declaration checklist

CTR-ITEM-04-002必须在 `contract.md` byte-exact冻结以下source exports；本页不把自然语言候选当可编码签名：

1. `OperationCommandPort`与`OperationQueryApi`最终method set；标出public-export与internal-only method。
2. 每个method input exact keys/bounds/optional absence；Attempt mutation必须能定位owning aggregate；caller不能提供owner/Clock/lease/storage字段。
3. `PrepareOperationOutcome`至少closed区分new、joined-active、replayed-terminal、reconciliation-required；每variant exact snapshot/handle/ref字段。
4. `BeginAttemptOutcome`至少区分reserved-resumed与dispatch-fenced replay，并明确哪一variant授权caller开始一次external dispatch。
5. receiving/settle/unknown/reconcile/cancel/retry/internal-next-attempt的closed outcome与no-op/replay语义。
6. schema-registered bounded terminal projection，取代unbounded generic T；safe projection/ref/digest owner、codec和max bytes/items。
7. `OperationEffectsPort`（若采用）exact source owner和method：建议只含 `sampleClock(): ClockReading`，不允许raw/generic invoke、Store/Lease/Provider/error factory或public export。
8. `createOperationService` exact dependency：verified `RuntimeIdentity`、typed `OperationRepository`、narrow effects；closed factory validation和fresh frozen service。
9. `OperationRecoveryInspection` / inspect method：只读command stage/aggregate，不取Clock/lease、不commit、不dispatch；或明确交给ACT-009且本WO如何response-loss replay。
10. stable application error union、safe context、precedence、retry/recovery hint；所有Store/Lease/Clock错误的唯一mapping。

`OperationCommandPort` future public consumer只能拿到窄object；factory、Repository、aggregate/command fact/lease types全部internal，不通过package root/subpath export。

### 5.3 Repository source exact declaration checklist

CTR必须冻结 `packages/sdk/src/session/ports/operation-repository.ts` 的exact exports与以下语义：

1. `OperationAggregateRecordV1` exact keys、schemaVersion、owner/ownerDigest、Operation/Attempt records、command facts、sort/order/capacity/encoded byte cap。
2. single kind/id/codec exact strings与codec encode/decode canonical bytes；prototype/descriptor、numbers、bigints、optional fields、arrays、digest与UTF-8规则。
3. envelope relation：owner digest、storage ref kind/id/revision、public Operation ref、all Attempt refs/backlinks及record revision必须怎样一致。
4. owner-bound `getAggregate`：input exact operation ref/id semantics、missing/foreign/corrupt/stale结果；不返回mutable alias。
5. `listAggregates`：exact normalized query/kinds/states/session filter、query fingerprint、limit/cursor、projection与sparse page策略。
6. `inspectCommand`：opaque ID+fingerprint查找，返回absent/same/changed/corrupt closed result；raw key永不进入Port。
7. `acquireMutationLease` / `releaseMutationLease`：input只含derived operation identity，repository内部固定owner/key/holder/TTL；返回opaque internal token，consumer不可构造。
8. `commitProposal`：exact accepted Domain proposal、aggregate preimage digest/revision、command stage/fingerprint、lease token；一次fenced Atomic commit；返回closed applied/replayed receipt。
9. receipt validation：kind/id/previous/revision/input fingerprint/value digest/lease fence exact；malformed或relation mismatch=`STORAGE_CORRUPT`。
10. no-op/terminal replay：是否零commit，以及如何取得original semantic outcome；later aggregate revision后仍保持规则。
11. same application command的multi-stage Atomic idempotency key derivation；每stage unique，same stage same bytes replay，stage跳转/回退/rewrite fail closed。
12. response-loss inspect、restart与command fact compaction；任何删除必须不破坏公开idempotency lifetime，不能用bounded cache冒充full retention。

repository factory minimum dependency target是verified Runtime identity、accepted `AtomicStorePort`与`LeaseStorePort`；`JournalStorePort`、Host object、Provider/Tool/Effect adapter、filesystem/network均禁止。若Clock只用于Application timestamp，不应注入repository；Lease自己的Clock仍由LeaseStore实现拥有。

### 5.4 query / list / replay target

- `get`先closed validateexact operation ref，再owner-bound aggregate read。missing/foreign统一`OPERATION_NOT_FOUND`；可见current revision不同=`REVISION_CONFLICT(currentRevision)`；不得返回latest。
- `list`要求limit exact bound、kinds/states去重code-unit排序、session exact ref、cursor optional；query fingerprint固定绑定owner+filter+sort+schema。AtomicStore已按kind分页，若repository post-filter产生sparse page，必须保留raw next cursor且不得overscan或伪造end。
- `replay`只接受terminal Operation exact ref；completed返回accepted bounded typed projection/ref，failed/cancelled返回safe code/ref。running/prepared/unknown=`OPERATION_NOT_TERMINAL`或accepted equivalent；Provider/Tool/Clock/lease/commit call exact 0。
- identical query在same durable state byte-equivalent；caller mutation不改变result；所有arrays fresh copied/deep-frozen。
- command response-loss inspect与产品Recovery classifier分离：前者只判断本command durable stage/result，后者属于ACT-009。两者不得各自写state。

### 5.5 preimage / CAS table

| Command family | required preimage | atomic postimage | replay fact |
|---|---|---|---|
| prepare | aggregate absent / expected revision 0；Session ref已由callerowner验证 | prepared Operation aggregate revision 1 + command fact | original prepare outcome |
| reserve Attempt | exact Operation current + no conflicting active/unknown Attempt | Operation running + distinct prepared Attempt + reserved stage | prepared stage，可继续fence |
| dispatch fence | exact reserved stage + prepared Attempt + current lease | Attempt dispatched + binding/fence stage | dispatch-ready fact；不自动dispatch |
| mark receiving | exact dispatched Attempt + accepted first-event fact | Attempt receiving | original Attempt snapshot |
| settle | exact active Attempt + closed terminal projection/refs/digest | paired terminal Operation+Attempt in one aggregate | terminal outcome |
| mark unknown | exact dispatched/receiving Attempt + bounded evidence summary | unknown + reconciliation_required | reconciliation outcome |
| reconcile | exact unknown pair + accepted evidence digest | paired terminal postimage | terminal outcome |
| cancel | exact accepted pre/post-dispatch state + proof | prepared cancel或proof-backed terminal/reconcile | cancel/reconcile outcome |
| public retry | exact failed/cancelled source read；target aggregate absent | new prepared target aggregate with retryOf；source unchanged | target prepare outcome |
| internal next Attempt | only ifarchitecture/CTR accepted eligibility | same aggregate appends distinct prepared Attempt，old immutable | new Attempt outcome |

每一行的exact Domain proposal、refs/revisions/digests必须来自accepted WO-003/CTR；repository不能自己构造postimage。

## 6. 行为与边界

- 所有 application/repository/codec入口是closed own-data descriptor；getter/Proxy trap异常转closed reject，getter call 0，输出fresh recursively frozen、无alias。
- Operation aggregate只保存schema-registered safe metadata、exact refs、canonical digest和bounded error/reason code。正文、binary、raw Model/Tool/Provider frame、full reasoning、secret、credential、token、env、绝对路径、native handle禁止进入。
- raw idempotency key仅在调用栈内参与command ID hash；aggregate、fixture expected、error、log、event、receipt均不得保存/回显。
- owner由Runtime identity注入；foreign owner的id/ref/key不能用于probe existence、revision、state、holder或fence。
- caller-supplied `leaseFence`不能作为authorization；只有repository从accepted LeaseStore获得并在Atomic transaction重检的fence有效。
- terminal/evidence/dispatch digest必须绑定schema与exact refs，不能只按任意caller字符串判replay。
- repository不读ResultResource内容、不验证usage/evidence存在性、不resolve latest ref；这些ref由各owner先验证。
- Memory repository/fake只证明Contract编排；不广告Host kind、durability、encryption、cross-process或external at-most-once。
- source不得使用 `Record<string, unknown>`、`any`、double cast、`Date.now`、`Math.random`、timer、fetch、process/fs/path/SQL或silent catch。

## 7. 验收设计

### 7.1 `FX-ITEM-04-003` closed target

在 `BLOCK-04-004-02/21` accepted后，fixture唯一path：

```text
packages/sdk/test/fixtures/item-04/operation-service-v1.json
```

root exact keys/order target：

```ts
interface OperationServiceFixtureV1 {
  readonly schemaVersion: 1;
  readonly sourceContractVersion: string;
  readonly aggregate: Readonly<{
    kind: string;
    codecId: string;
    codecVersion: 1;
    leaseTtlMs: number;
  }>;
  readonly commandCases: readonly CommandCaseV1[];
  readonly recoveryCases: readonly RecoveryCaseV1[];
  readonly concurrencyCases: readonly ConcurrencyCaseV1[];
  readonly queryCases: readonly QueryCaseV1[];
  readonly descriptorCases: readonly DescriptorCaseV1[];
}
```

每case exact common keys为 `caseId/category/initialAggregate/command/schedule/expected`；不适用值必须用对应union的literal `null`，不能missing/extra。`command`、`initialAggregate`、`schedule`、`expected`必须是CTR接受的closed discriminated unions，而非generic object/path/patch/eval。schedule只允许：

```text
read | clock | lease.acquire | domain.propose | atomic.commit |
atomic.response_lost | lease.release | restart | query | return
```

expected必须literal列出：result variant/error code+safe context、Clock/Lease/Atomic/Journal/Domain call counts、每次Atomic expected/current/after revision和stage、lease fence、final aggregate digest/state/refs/command facts、external dispatch count。不得只列`success:true`或candidate生成的hash。

### 7.2 exact case counts

- `commandCases`: exact `32` rows。覆盖prepare new/join/terminal/conflict、reserve/fence、receiving、三settle、unknown、三reconcile、pre/post dispatch cancel、public retry、internal-next-attempt gated、stale revisions、terminal no-op与multi-stage replay。
- `recoveryCases`: exact `20` rows。逐一覆盖第4.8节每个fence的before/after response loss、same/new Runtime restart、release loss、storage unknown、corrupt fact与no-auto-dispatch。
- `concurrencyCases`: exact `16` rows。same-key same/different fingerprint、same Operation FIFO、two Runtime lease race、CAS loser、late fence、exact expiry takeover、different Operation并行、terminal/unknown late completion。
- `queryCases`: exact `12` rows。exact get、missing/foreign/stale、list filter/cursor/sparse page、terminal completed/failed/cancelled replay、nonterminal deny、query no-I/O mutation。
- `descriptorCases`: exact `24` rows。missing/extra/symbol/inherited/accessor/class/array/throwing Proxy/getter0/explicit undefined/caller mutation/output freeze、invalid operation/attempt refs、revision 0/-0/max+1/float、invalid digest/key, oversized safe projection、forged owner/fence/receipt、aggregate relation corrupt。
- total exact `104` fixture rows；root aggregate constants/set equality另验，不计rows。JSON不能表示getter/Proxy/symbol/-0/bigint时，row用closed constructor discriminant，test boundary构造该值，仍只计对应caseId一次。

### 7.3 independent oracle

- fixture hand-authored；loader先验证exact root/case keys、counts、unique/sorted case IDs、closed enum和每row全部expected counters/facts。
- expected aggregate/ref/revision/stage/error/call counts均来自fixture literal；不得调用candidate service/repository/Domain/codec/hash生成expected。
- canonical command hash使用test内最小UTF-8 frame builder + Node `createHash`独立计算；它不能importcandidate hash helper。
- aggregate codec oracle用literal canonical bytes/digests与accepted Atomic codec envelope对比；decode→encode必须byte exact，corrupt/extra/alias fail closed。
- production service在test中消费accepted WO-003 reducer；test通过spy只观察Domain calls，不复制transition switch。若WO-003尚不存在，focused suite不得用fake reducer冒充accepted前置。
- repository正向/CAS/lease cases使用accepted `createAtomicStore`/`createLeaseStore` primitive；response-loss cases用typed wrapper在真实commit后丢弃response。wrapper不能伪造不同postimage。
- Journal spy exact调用0。external executor/Provider/Tool spy exact调用0；fixture的dispatch count表示consumer handoff授权，不表示ACT-004执行effect。
- source-conformance静态证明service不importStore/Lease/Journal，repository不importProvider/Tool/Effect/Journal或声明Domain state table，consumer无法获得repository。

### 7.4 验收矩阵

| 类别 | 必须通过 |
|---|---|
| positive | prepare→reserve→fence→receiving→terminal / unknown→reconcile；exact outcomes、refs、revisions、facts |
| negative | descriptor/ref/owner/revision/digest/state/receipt/codec错误按第4.5节，下一I/O 0 |
| idempotency | same key/fingerprint每stage replay原logical outcome；changed conflict；raw key不durable |
| CAS/lease | sameOperation一winner；old/expired fence不能commit；differentOperation并行；FIFO deterministic |
| cancel/timeout | pre-dispatch zero external call；post-dispatch只按proof terminal，unknown必reconcile |
| crash/response loss | 每commit/release fence显式same-key inspect；newRuntime不自动dispatch/retry |
| query/replay | exact ref、stable cursor/filter、terminal projection；Clock/Lease/Atomic commit/Journal 0 |
| security | owner isolation、descriptor trap、no alias；secret/body/path/raw frame/raw key/holder无泄漏 |

### 7.5 唯一 write allowlist / denylist

Plan接受fixture producer后，execution唯一allowlist建议为：

```text
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/test/fixtures/item-04/operation-service-v1.json
packages/sdk/test/item-04/operation-service.test.ts
```

current Plan只列其中三个并误把fixture当input，因此上述allowlist当前**不生效**。设计阶段本轮只允许维护本 `WO-ITEM-04-004.md` 与ITEM-04 `README.md`状态投影。

execution exact denylist：

```text
packages/sdk/src/session/domain/**
packages/sdk/test/item-04/operation-state.test.ts
packages/sdk/test/fixtures/item-04/operation-attempt-transitions-v1.json
packages/sdk/src/kernel/**
packages/sdk/src/host/**
packages/sdk/src/storage/**
packages/sdk/src/testing/**
packages/sdk/src/model/**
packages/sdk/src/function/**
packages/sdk/src/agent/**
packages/sdk/src/tool/**
packages/sdk/src/effect/**
packages/sdk/src/index.ts
packages/sdk/etc/**
packages/sdk/api/**
crates/**
docs/product/**
docs/items/ITEM-*/**
```

例外只有未来执行前已accepted并pin的WO-003 source是read-only predecessor，以及当前设计阶段本页/README。不得新增barrel/public facade、Memory adapter、Rust Host、batch Store、Journal command ledger或其他fixture/test。

### 7.6 direct validation argv

下列命令仅在全部blockers关闭、四个ACT-004文件和accepted ACT-003文件存在后运行。cwd固定 `/Users/yijunwang/code/prologue`，env固定 `CI=1`、`NO_COLOR=1`；executor逐元素原样传参，不经shell重组。

#### 7.6.1 focused Vitest

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/operation-service.test.ts"]
```

- timeout `240000 ms`；success exit `0`，exact `104` fixture rows全部执行，no skip/todo/only。

#### 7.6.2 predecessor regression

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/operation-ref.test.ts","packages/sdk/test/item-04/operation-state.test.ts"]
```

- timeout `240000 ms`；success exit `0`，accepted ref与pure Domain suite无回归。

#### 7.6.3 accepted Atomic/Lease regression

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-02/atomic-store.contract.test.ts","packages/sdk/test/item-02/journal-lease.contract.test.ts"]
```

- timeout `240000 ms`；success exit `0`。Journal regression只保护accepted primitive；ACT-004 production call count仍为0。

#### 7.6.4 direct ES2024 strict TypeScript

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/host/contract.ts","packages/sdk/src/storage/atomic-store.ts","packages/sdk/src/storage/journal-store.ts","packages/sdk/src/storage/lease-store.ts","packages/sdk/src/session/domain/operation-ref.ts","packages/sdk/src/session/domain/operation.ts","packages/sdk/src/session/domain/attempt.ts","packages/sdk/src/session/domain/transitions.ts","packages/sdk/src/session/application/operation-service.ts","packages/sdk/src/session/ports/operation-repository.ts","packages/sdk/test/item-04/operation-service.test.ts"]
```

- timeout `240000 ms`；success exit `0`，no emit/diagnostic/ambient tsconfig drift。

#### 7.6.5 direct source-conformance Node

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const service=fs.readFileSync('packages/sdk/src/session/application/operation-service.ts','utf8');const repo=fs.readFileSync('packages/sdk/src/session/ports/operation-repository.ts','utf8');for(const q of ['JournalStorePort','journalStore','Date.now','Math.random','fetch(','node:fs','node:path','Record<string, unknown>',': any',' as any','as unknown as']){if(service.includes(q)||repo.includes(q))throw new Error(q);}for(const q of ['AtomicStorePort','LeaseStorePort','.commit(','.acquire('])if(service.includes(q))throw new Error('service:'+q);for(const q of ['Provider','ToolExecutor','EffectPipeline','OperationState =','AttemptState ='])if(repo.includes(q))throw new Error('repo:'+q);"]
```

- timeout `60000 ms`；success exit `0`。accepted source最终若使用不同format，先修订本argv，不能删gate。

#### 7.6.6 fixture JSON parse / exact counts

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const x=JSON.parse(fs.readFileSync('packages/sdk/test/fixtures/item-04/operation-service-v1.json','utf8'));const keys=['schemaVersion','sourceContractVersion','aggregate','commandCases','recoveryCases','concurrencyCases','queryCases','descriptorCases'];if(JSON.stringify(Object.keys(x))!==JSON.stringify(keys))throw new Error('root keys');const expected={commandCases:32,recoveryCases:20,concurrencyCases:16,queryCases:12,descriptorCases:24};for(const [k,n] of Object.entries(expected))if(!Array.isArray(x[k])||x[k].length!==n)throw new Error(k);const ids=Object.keys(expected).flatMap(k=>x[k].map(v=>v.caseId));if(new Set(ids).size!==104)throw new Error('case ids');"]
```

- timeout `60000 ms`；success exit `0`，root/count/ID exact。

#### 7.6.7 scoped whitespace

```json
["git","diff","--check","--","packages/sdk/src/session/application/operation-service.ts","packages/sdk/src/session/ports/operation-repository.ts","packages/sdk/test/fixtures/item-04/operation-service-v1.json","packages/sdk/test/item-04/operation-service.test.ts"]
```

- timeout `60000 ms`；success exit `0`。

本Action无Rust output、无直接Rust consumer，因此Rust compile/test为真实N/A；新增Rust文件或gate属于越界。lint必须使用未来ITEM-01 accepted direct tooling，不能在本WO发明package script。

### 7.7 Definition of Done / handoff

#### 7.7.1 设计解锁 DoD

- [ ] `BLOCK-04-004-01～21`由唯一source owners全部accepted。
- [ ] WO-003 accepted并pin exact records/commands/proposal/result/ref/revision/error/preimage。
- [ ] CTR接受single aggregate或先提供accepted true batch primitive；不存在two-commit partial visibility。
- [ ] application/repository/command fact/codec/lease/Clock/query/recovery declarations byte-exact冻结。
- [ ] cancellation/timeout、public retry/internal failover、generic terminal projection与consumer outcomes闭合。
- [ ] `FX-ITEM-04-003` producer、schema、104 rows和四文件allowlist唯一。
- [ ] source SHA重新审计回填；本页评审后才可改 `设计状态=ready`。

#### 7.7.2 execution DoD（仅解锁后适用）

- [ ] exact四文件patch；diff无Domain/Host/Store/Journal/public/package/Rust/其他Item改动。
- [ ] service只编排accepted Domain+Repository+narrow effects；repository只映射Atomic/Lease；Journal/external effect call 0。
- [ ] Operation+Attempt+command stage一次aggregate fenced CAS可见；无second record/index/ledger或silent compensation。
- [ ] every command preimage/stage/receipt/ref/revision/codec relationexact；same replay、changed conflict、raw key不durable。
- [ ] same-operation FIFO + cross-runtime lease/CAS一winner；different Operations可并行；old fence late write 0。
- [ ] crash/response-loss/restart/cancel/timeout/unknown/reconcile矩阵全部通过；auto external dispatch/retry exact 0。
- [ ] exact `32+20+16+12+24=104` fixture rows与independent oracle通过；no skip/todo/only。
- [ ] 七组direct argv按cwd/env/timeout执行并exit 0；Rust N/A。
- [ ] stable error/snapshot/outcome fresh frozen、no alias、no secret/body/path/raw key/holder/provider frame泄漏。

#### 7.7.3 handoff

ACT-004只向consumer交付accepted `OperationCommandPort` / `OperationQueryApi`窄capability与closed immutable outcomes。它向ACT-005/007/009交付exact Operation/Attempt refs、durable fence/terminal/reconciliation facts，不交付repository、aggregate、command facts、lease token、Store receipt或raw key。

如果consumer要求新kind、typed terminal projection、internal next Attempt、event/resource/usage原子联动或executor abort/status，先修订对应CTR/BEH与owner Action；不得在ACT-004增加provider-specific branch、跨Item import或第二状态机。

## 8. 失败与恢复边界

- 当前 `incomplete / blocked` 时，任何四产品/fixture/test文件写入都越界；试验代码只能作为审计输入，不能替代source Contract。
- source SHA漂移、WO-003未accepted、aggregate不能单commit、需要Attempt index/command row、需要第五产品文件或public API变化时立即停止；不使用cast、Map、Journal或顺序commit绕过。
- Atomic commit前失败无durable mutation；commit response未知只按same stage/key inspect/replay。不能更换key、猜success或回滚已提交terminal/fence。
- dispatch fence后任何crash/timeout/abort无known receipt都进入unknown/reconcile；restart auto Provider/Tool/Effect call exact 0。
- lease release/cleanup失败不改变已提交aggregate；旧holder late commit必须被accepted fence拒绝。具体public outcome仍待CTR接受。
- corrupt aggregate/command fact/ref/revision/codec/receipt fail closed为storage repair路径；Application不自修复、不latest-resolve、不删除事实。

## 9. 开工顺序

1. 先接受 WO-ITEM-04-003 的pure Domain fixed point和fixture；不写ACT-004产品。
2. ITEM-04/Architecture owners按第0节顺序接受single aggregate、API、preimage、lease、Clock、error、retry/timeout与consumer outcome。
3. Plan接受 `FX-ITEM-04-003`唯一producer和四文件allowlist，Behavior接受every-fence/FIFO/release/restart语义。
4. 设计Agent重新pin source、逐字投影accepted declarations、解析全部argv并评审为design ready。
5. 所有前置accepted且README execution row明确ready后，执行者领取exact四文件。
6. 实现中发现需要新字段、第二owner、第二record/index/ledger、不同error/transition、I/O或额外文件，停止并交回唯一source owner。
7. 完成交付只报告改动文件、direct checks和未决Contract；不创建额外结果目录。
