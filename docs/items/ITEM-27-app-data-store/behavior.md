# ITEM-27 AppData Store Behavior

## 1. 状态机

ACT-001 状态表已冻结。签名、projection 与错误以 Contract `1.0.0-draft.7` §0.1 为准。ACT-002 application 派生规则见 §1.3。ACT-003 persist / event 权威见 §1.4；CRUD application 见 §1.5。

`WO-ITEM-27-001-A` 已验收 Domain `dataClass`：`metadata|secure_content|mixed`。未知字面为 `APP_DATA_COLLECTION_INVALID`。collection reducer 仍归 001。008 revision 3已`ready/done/accepted`；009仍blocked。

`WO-ITEM-27-001-B` 已验收 Domain `quarantinePolicy`：`allow_healthy_records|fail_collection`。未知字面为 `APP_DATA_COLLECTION_INVALID`。quarantine reducer 仍归 001。

`WO-ITEM-27-001-C` 已验收 Domain record `state`：`live|tombstone|quarantined`。未知字面为 `APP_DATA_RECORD_INVALID`。record reducer 仍归 001。

`WO-ITEM-27-001-D` 已验收 Domain collection `state`：9 字面闭集。未知字面为 `APP_DATA_COLLECTION_INVALID`。collection reducer 仍归 001。

### 1.1 ACT-ITEM-27-001 collection state

`createRegisteredAppDataCollectionSnapshotV1` 只产生 `registered` 且 `terminal.presence="absent"`。`reduceAppDataCollectionStateV1` 只接受 `current.presence="present"`。表外 intent、owner/ref/definitionFingerprint 漂移、newer-definition 规则失败全部返回 `APP_DATA_COLLECTION_INCOMPATIBLE` 且无 next。成功时 `createdAtMs` 保留，`updatedAtMs=transition.clockMs` 且不得回退。`migration_required` 从 ready 三态带 present newer definition 时，next.definition 换成 newer；其余边保留 current.definition。进入 `purged` 时写 `terminal.presence="present"` 并填 `previousState/purgeOutcome`；离开或未进入 `purged` 的 next 必须 `terminal.presence="absent"`。

| Current | Intent | Next | Extra guard |
|---|---|---|---|
| `registered` | `compatibility_ready` | `ready` | `acceptedNewerDefinition.presence="absent"` |
| `registered` | `migration_required` | `migration_required` | same absent |
| `registered` | `compatibility_failed` | `failed` | same absent |
| `ready` / `ready_with_quarantine` / `failed` | `migration_required` | `migration_required` | newer present；`newer.recordSchemaVersion > current`；`newer.migrationBaseSchemaVersion <= current.recordSchemaVersion`；同 `collectionId`；fingerprint 不同 |
| `migration_required` | `migration_started` | `migrating` | newer absent |
| `migrating` | `migration_completed_clean` | `ready` | newer absent |
| `migrating` | `migration_completed_with_quarantine` | `ready_with_quarantine` | newer absent；`quarantinePolicy="allow_healthy_records"`，否则 incompatible |
| `migrating` | `migration_failed` | `failed` | newer absent |
| `ready` / `ready_with_quarantine` / `failed` | `purge_started` | `purging` | newer absent |
| `purging` | `purge_completed` | `purged` | newer absent |
| `purging` | `purge_uncertain` | `reconciliation_required` | newer absent |
| `reconciliation_required` | `reconciled_destroyed` | `purged` | newer absent |
| `reconciliation_required` | `reconciled_not_destroyed` | `purging` | newer absent |

`purged` 终态。reducer 同步返回 `adminProjection`，但不写 Admin、不开事务、不调用 delete/tombstone codec。

`projectAppDataCollectionAdminStateV1`：

| Domain state | Projection |
|---|---|
| `ready`, `ready_with_quarantine` | `live_state` + `adminState="active"` |
| `registered`, `migration_required`, `migrating`, `failed`, `purging`, `reconciliation_required` | `live_state` + `adminState="disabled"` |
| `purged` | `tombstone_intent`；`previousState` 为进入 `purged` 前的 `purging` 或 `reconciliation_required`；`purgeOutcome` 为 `completed` 或 `reconciled_destroyed` |

后继 WO-007 Application 可以消费 `tombstone_intent` 再走 ITEM-06 delete。Admin 失败/unknown 由 Application 标 `reconciliation_required`，不得由 Domain 重放或假装 tombstone 已提交。

`ready_with_quarantine`：健康 live record 对普通 get/list/mutate 可见；quarantined record 走 §1.2 可见性。

### 1.2 ACT-ITEM-27-001 record state

| Current | Command | Next |
|---|---|---|
| absent | `create` (`expectedRevision=0`) | live revision 1 |
| live N | `update` (`expectedRevision=N`) | live N+1 |
| live N | `delete` (`expectedRevision=N`) | tombstone N+1 |
| live N | `quarantine` (`expectedRevision=N`) | quarantined N+1 |
| quarantined N | `repair` (`expectedRevision=N`) | live N+1 |

Tombstone 终态。quarantined 拒绝 create/update/delete/quarantine，错误 `APP_DATA_RECORD_QUARANTINED`。repair 只接受 quarantined。owner、collection ref、definition fingerprint 或 envelope fingerprint 漂移在产生 next 前 `APP_DATA_RECORD_INVALID`。revision 不一致 `APP_DATA_REVISION_CONFLICT`。`N=2147483647` 再 +1 为 `APP_DATA_RECORD_INVALID`。

`inspectAppDataRecordVisibilityV1`：live/tombstone 返回 envelope；quarantined 返回 `APP_DATA_RECORD_QUARANTINED`。普通 get/list 必须先走它。quarantine envelope 只含 `sourceValueDigest`、bounded issue code/path、last valid live binding，不含损坏 raw value。

纯 reducer 不做 CAS、I/O、系统 Clock、retry、Operation 或 idempotency ledger。同 revision 两条不同 update 只得到各自 `commandFingerprint`；winner 由后继 single writer / Host CAS 决定。

### 1.3 ACT-ITEM-27-002 collection registry application

Application 不持久化 Domain collection state row。Admin live definition + process-local attachment 是本切片唯一 durable/process 真相。

| Admin | Attachments | Derived Domain state | inspect |
|---|---|---|---|
| live | validator + 全部 migrator resolved | `ready` | readable/writable |
| live | 任一 missing/mismatch | `registered` | inspect only |
| absent / tombstone / 跨 owner | n/a | 无 snapshot | `APP_DATA_COLLECTION_NOT_FOUND` 同形 |

register/update 在 compile+Domain 失败时 Admin mutation=0。Admin commit 成功后 optional attach；attach 失败不回写 definition，返回 `registered`。进程重启清空 attachment 槽，必须 exact reattach 才回到 `ready`。update 升 `recordSchemaVersion` 在 002 第一刀 fail closed（`APP_DATA_MIGRATION_REQUIRED`），不写入 `migration_required` 行。同 fingerprint 非 replay 拒绝。list 不 resolve attachment。本切片不 emit ITEM-04 event，不调用 Admin delete，不发明 Host capability。

### 1.3.2 ACT-ITEM-27-002-C collection schema +1 bump

`update` 允许 `replacement.recordSchemaVersion === current + 1`，且 `migrationBaseSchemaVersion <= current`、`dataClass` 不变。成功走既有 Admin update；attachment 齐则仍 `ready`。不持久化 Domain `migration_*`。gap ≠ 1（含 v1→v3、降档）仍 `APP_DATA_MIGRATION_REQUIRED`，零 mutation。旧 record 003 get 仍可读；006 scan 须用新 collection ref。控制顺序见 §0.2.6。

### 1.4 ACT-ITEM-27-003 persist / event authority

Application 把 Domain `AppDataRecordEnvelopeV1`（`live` / `tombstone` / `quarantined`）写成 generic `AtomicStorePort` 的普通 consumer kind `app-data-record`。这不是新 Host command、不是 reserved-kind fence、不是 `AppDataCommitPort`。`app-data-record` 与 `ExactRef<"app-data-record">` 对齐，地位与 002 的 `app-data-collection` 相同：走已接受的 `get` / `list` / `commit`。

Domain tombstone envelope 必须作为 AtomicStore **live** value 提交（`value.state="tombstone"` 仍可读）。禁止 `commit({ value: null })`：那是 AtomicStore 物理 tombstone，会丢掉 `lastLiveRef` / `lastLiveFingerprint`。list 只消费 Host 一个 raw page + cursor，禁止跨页填满。codec / preimage / `queryFingerprint` 见 Contract §0.3.4。

本切片不创建 ITEM-04 Operation，不 append event。`CTR-ITEM-27-008` 留后继。CAS / idempotency 复用既有 AtomicStore Port。不发明 Host capability。instance 校验只走 `validateJsonValueAgainstCompiledSchemaV1`；Domain 不解释 keyword。

### 1.5 ACT-ITEM-27-003 metadata CAS application

`createAppDataRecordService` 只在同 owner 的 `ready` + `dataClass="metadata"` collection 上做 create/get/list/update/delete。`registered` 在 Store 前 `APP_DATA_ATTACHMENT_MISSING`。create `secureBody` 恒 `absent`；update `secureAction` 恒 `preserve`。metadata 先 instance 校验再 Domain。`clockMs` 只来自注入 `ClockPort.now().wallTimeMs`。

get：Store 缺席 / 跨 owner 同形 `APP_DATA_RECORD_NOT_FOUND`；quarantined → `APP_DATA_RECORD_QUARANTINED`；tombstone 返回 Domain envelope；`ref.revision` 必须等于 current。list：只投影当前 collectionId 且 visibility 为 live/tombstone 的一项 raw page；quarantined 丢弃；稀疏页合法。tombstone 不可再 create 同 id。same-key replay 不增 revision。并发同 id create 只有一个 live revision 1。不调用 validator callback，不发 event。

### 1.5.1 ACT-ITEM-27-003-A write-path getLive

`create` / `update` / `delete` / `list` 改走 `collections.getLive`。create 新行嵌 live collectionRef。旧行 schema 落后于 live definition → `APP_DATA_MIGRATION_REQUIRED`，不得再误报 collection `NOT_FOUND`。003 get record 不调 collection。控制顺序见 §0.3.8。

### 1.6 ACT-ITEM-27-004 unpublished stage + header

`createAppDataSecureRecordCommitService` 只服务 `ready` 且 `dataClass ∈ {secure_content, mixed}`。控制顺序见 Contract §0.4.2。成功 envelope 只带 SecureContent ref。Mock 未注入 / Tauri `HOST_COMMAND_MISSING` → `APP_DATA_SECURE_CONTENT_UNAVAILABLE`。header unknown → `APP_DATA_RECONCILIATION_REQUIRED`，automatic replay = 0。不创建 Operation、不写 ResultResource、不调用 `write()`。

### 1.6.1 ACT-ITEM-27-004-A secure commit fence

可选 `fence` 与 003/005-A 同一 Port。校验成功后、`beginStage` / header commit 前 `assertWritable`。未注入时 004 行为不变。控制顺序见 §0.4.5。006-D 已允许对 secure collection `applyFence`。

### 1.6.2 ACT-ITEM-27-004-B secure commit getLive

004 create/replace/purge 改走 `getLive`。bump 后 stale collection revision 不再 `NOT_FOUND`。create 按 live schema 建行并嵌 live collectionRef；旧行 replace/purge → `APP_DATA_MIGRATION_REQUIRED`，`beginStage=0`。fence 用 live collectionRef。控制顺序见 §0.4.6。

### 1.7 ACT-ITEM-27-005 metadata atomic batch

`createAppDataBatchService` 只服务 `ready` 且 `dataClass="metadata"`。控制顺序见 Contract §0.5.2。全部 header 经一次 `commitAtomic` 可见，或全部仍旧。缺 capability → `APP_DATA_BATCH_UNSUPPORTED`。unknown → `APP_DATA_RECONCILIATION_REQUIRED`，automatic replay = 0。不创建 Operation、不发明 `AppDataCommitPort`、不对 batch header 调用 `store.commit`。secure/mixed mutation 不在本刀。

### 1.7.1 ACT-ITEM-27-005-A batch fence

可选 `fence` 与 003 同一 Port。校验成功后、`commitAtomic` 前 `assertWritable`。未注入时 005 行为不变。控制顺序见 §0.5.5。

### 1.7.2 ACT-ITEM-27-005-B batch getLive

005 `commit` 改走 `getLive`。bump 后 stale collection revision 不再 `NOT_FOUND`。create 按 live v2 schema 建行；旧行 update/delete → `APP_DATA_MIGRATION_REQUIRED`，`commitAtomic=0`。fence 与 receipt 用 live collectionRef。控制顺序见 §0.5.6。

### 1.8 ACT-ITEM-27-006 compatibility scan + isolate

`createAppDataCompatibilityService` 只服务 `ready` 且 `dataClass="metadata"`。控制顺序见 Contract §0.6.3。scan 只读一页。同版本 semantic corrupt 可 isolate 成 quarantined；unknown newer fail closed；older 只报 `migration_required`，不升级。不创建 Operation、不调用 migrator、不半迁移。

### 1.8.1 ACT-ITEM-27-006-B compatibility fence

`applyFence` 先 scan 再把 `open | migration_required | incompatible` 写入 generic kind `app-data-compatibility-fence`。`assertWritable` 无行视为 open。003 仅在注入 `fence` 时于 create/update/delete 前 enforce。get/list 不受 fence。不持久化 Domain collection state，不建 Operation。控制顺序见 §0.6.6。

### 1.8.2 ACT-ITEM-27-006-C quarantined repair

`createAppDataRepairService.repair` 只把 quarantined 修回 live。metadata 必须过 003 schema instance。不改 schema version，不建 Operation。控制顺序见 §0.6.7。

### 1.8.3 ACT-ITEM-27-006-E metadata 单步 migrate

`createAppDataMigrationService.migrateRecord` 只把恰好落后一档的 live metadata record 迁到当前 collection definition。process-local function migrator；目标 schema 用 003 同一 instance 校验；Domain `projectMigratedLiveRecordV1` 写出新 fingerprint。不对 migrate 调 fence。gap ≠ 1、非 function、半迁移均 fail closed。不建 Operation，不改 collection Admin。控制顺序见 §0.6.8。

### 1.8.4 ACT-ITEM-27-006-F live-by-id collection

`collections.getLive` 只按 id 取当前 live snapshot，忽略输入 revision。`get` 仍 exact-ref。`migrateRecord` 改走 `getLive`，因此 002-C +1 bump 之后旧行仍可单步迁移。缺席/tombstone/跨 owner 与 `get` 同形 `NOT_FOUND`。控制顺序见 §0.2.7 / §0.6.9。

### 1.8.5 ACT-ITEM-27-006-G isolate/repair getLive

`isolate` / `repair` / `scan` / `applyFence` 改走 `getLive`。bump 后 stale collection revision 不再 `NOT_FOUND`；older isolate 仍 `APP_DATA_MIGRATION_REQUIRED`。未 bump 的同版本 corrupt isolate 不变。控制顺序见 §0.6.10。

### 1.9 ACT-ITEM-27-007 export inventory

`createAppDataPortabilityService.exportInventory` 只读一页，输出 ref/state/fingerprint/version。无 metadata/body。不写 ResultResource，不 import/purge。控制顺序见 Contract §0.7.2。

### 1.9.1 ACT-ITEM-27-007-B import metadata

`createAppDataPortabilityService.importMetadata` 把 closed metadata entries 经 005 `batches.commit` 原子写入 ready metadata collection。缺 `batches` → `APP_DATA_BATCH_UNSUPPORTED`。entry 带 owner/appId/secureBody → `APP_DATA_IMPORT_INCOMPATIBLE`。receipt 无 metadata/body。不 purge，不建 Operation。控制顺序见 Contract §0.7.4.2。

### 1.9.2 ACT-ITEM-27-007-C purge metadata headers

`createAppDataPortabilityService.purgeHeaders` 对点名 metadata record 做 `store.commit(value=null)`。003 tombstone 只是 application 行；本刀之后 get=null、export 不再列出。无 key，`keyDestroyed=true`。不改 collection Admin。中途未知 → `APP_DATA_PURGE_UNCERTAIN`。控制顺序见 Contract §0.7.5.2。

### 1.9.3 ACT-ITEM-27-007-D portability getLive

`exportInventory` / `importMetadata` / `purgeHeaders` 改走 `getLive`。bump 后 stale collection revision 不再 `NOT_FOUND`。import / purge 的 fence 与 import 交给 005 的 `collectionRef` 用 live snapshot。控制顺序见 §0.7.6。

### 1.3.1 ACT-ITEM-27-002-B collection Admin delete

`purgeCollection` 在 header 计数为 0 时把 collection Admin 行 tombstone。仍有 header → `APP_DATA_COLLECTION_INCOMPATIBLE`。使用 Memory `AdminReferenceTruthAdapter` 清点同一 store 的 `app-data-record`；禁止 no-active factory；不得声称 Host 跨行事务。控制顺序见 §0.2.5.2。

### 1.10 ACT-ITEM-27-009-A application module

`createAppDataApplicationModule` 用同一 deps 装配 collections/records/batches/compatibility/portability。不进入 public package。竖切 register→create→export→purgeHeaders→purgeCollection。控制顺序见 §0.9.1.2。

### 1.10.1 ACT-ITEM-27-009-B wire migration

module 增加可枚举第六键 `migration`，装配已验收的 `createAppDataMigrationService`。deps 闭集不变。第二条竖切：register v1 → create v1 → 002-C +1 bump → `module.migration.migrateRecord`。控制顺序见 §0.9.1.2 / §0.9.1.4。

### 1.10.2 ACT-ITEM-27-009-C optional secure

deps 追加可选 `secureContent`。缺省六键不变。注入合法 port 后第七键 `secure` 装配已验收的 004 服务。bump 后经 `module.secure.create` 可建 live-v2 行。不调用 `write()`。控制顺序见 §0.9.1.5。

### 1.10.3 ACT-ITEM-27-009-D optional memory commit

deps 追加可选 `memoryCommit: true`。缺省键集不变。为 true 时在已有键之后追加可枚举 `commit`，装配 008-A `createMemoryAppDataCommitPort`。`commit.hostAdapter` 仍是 `"unavailable"`。控制顺序见 §0.9.1.6。

### 1.11 ACT-ITEM-27-008-A Memory commit port

`createMemoryAppDataCommitPort` 是 source-internal 门面。`hostAdapter` 恒为 `"unavailable"`。`commitRecord` / `commitBatch` / `scan` / `quarantine` 只转发 003/005/006，不直连 Store，不发明 Host command。控制顺序见 §0.8.2。

### 1.12 ACT-ITEM-27-008 production metadata atomic-batch adapter

validated Host manifest缺少exact `storage.atomic-batch@1`时，adapter的005 commit Port稳定`unavailable`，不得探测hidden symbol；005正常路径返回unsupported，direct commit不读input并reject fresh `HOST_CAPABILITY_MISSING`，inspection不读input并返回`reconciliation`。`validateHostManifest`失败保持accepted `HOST_MANIFEST_INVALID|HOST_PROTOCOL_INCOMPATIBLE|HOST_COMMAND_MISSING`三码。capability存在时，factory一次捕获同一store上的frozen hidden companion；descriptor malformed、getter或extra/missing method为`RUNTIME_OPTIONS_INVALID`，全部发生在任何codec/Host/Clock/state effect前。

每次available调用先冻结1..100个metadata header，验证ID唯一、同一key、envelope owner/id/next revision/same collection/metadata-only state、ordinary fingerprint与canonical digest，再生成ordered batch fingerprint。commit只调用一次`commitBatch`：closed committed receipt投影005 `ok`，closed且current!=expected的revision conflict投影005 `conflict`，foreign idempotency error只按own data code重建fresh stable码，其他throw/malformed投影005 `unknown`；commit路径不inspect、不retry、不逐条fallback。显式`inspectAtomic`只读同一digest identity：只有等长同序且每项exact pre-state的absent为`not_committed`，matching ledger=`committed`，different fingerprint=`conflict`，其他relation均`reconciliation`；它不写、不采Clock、不repair。revision 3已`ready/done/accepted`，fresh ownership与implementation correction review均`ACCEPT 0/0/0`。public Operation/event/recovery handle、secure/mixed batch与009 composition仍未关闭。精确Contract见§0.8.4与WO-ITEM-27-008 revision 3。

## 2. Behaviors

### BEH-ITEM-27-001 — 正常 CRUD 与 secure body

Given 当前 owner 的 ready collection、有效 validator 和 Host secure capability，When create→get→list→update→delete，Then snapshot revision 单调、list 稳定、secure body 只以 ref 出现在 header，读取正文必须走显式 bounded stream，事件/错误不含正文。

### BEH-ITEM-27-002 — Validation / deny

Given schema 不合法、attachment 缺失、跨 owner ref、metadata 夹带正文/credential、超限 body 或 stale collection，When command，Then在 secure stage/record journal 前 fail closed，写入次数为零，并返回稳定安全错误。

### BEH-ITEM-27-003 — Cancel / timeout

Given secure upload、list、migration、import/export 或 purge 正在执行，When取消或 deadline 到达，Then停止后续 batch；未发布 stage 成 orphan，已提交单元按 receipt 保留，未知 commit 进入 reconcile，不能回滚已销毁 key。

### BEH-ITEM-27-004 — Idempotency

Given相同 owner、command、idempotencyKey 与 canonical fingerprint 重试，Then返回原 snapshot/receipt；同 key 异输入返回 `IDEMPOTENCY_CONFLICT`。terminal replay 不新增 record、body stage、revision 或 Host write。

### BEH-ITEM-27-005 — Crash / recovery

Given crash 位于 secure stage、header commit、batch journal、migration fence、key destroy 或 event append 的任一点，When Runtime 重启，Then只恢复完整旧/新 snapshot；staged orphan 可清理；header 结果未知只对账；key 已销毁只继续 cleanup，不重建 key。

### BEH-ITEM-27-006 — Concurrency

Given两个 Runtime 以同一 expectedRevision 更新同 record 或迁移同 collection，Then CAS/lease/fence 只允许一个 writer；失败方读取当前安全 revision 后显式重试。不同 collection 可并行，但 batch 内仍是单一 atomic commit。

### BEH-ITEM-27-007 — Atomic batch

Given一个 batch 同时 create/update/delete 多个 record，When任一 schema/CAS/body stage 失败，Then所有 header 保持原值、无部分 success，已 stage body 成 orphan。When commit 成功，所有 record 共享一个 batch operation/receipt 且可原子观察。

### BEH-ITEM-27-008 — Security / redaction

Given metadata/body/schema issue/Host cause 含 secret、个人信息、绝对路径或正文，When list/event/error/audit/export summary，Then只保留 ref、schema/version、bounded redacted issue path、hash、大小、计数和 redaction marker；`message` 不含 path；普通 metadata query 不能读取 secure body。

### BEH-ITEM-27-009 — Mock parity

Given相同 collection/CRUD/batch/migration/crash fixture，When运行 production reducer 与 TestKit，Then command、snapshot、revision、error、event 和 recovery decision 对等；Mock 未注入能力时明确 unavailable，不证明 encryption、atomic Host 或跨进程 durability。

### BEH-ITEM-27-010 — Consumer boundary

Given Flyleaf/Elsewhere/Pocket Museum/Collision 的 typed adapter，When保存各自产品 projection，Then App 拥有 product identity/schema/生命周期，Prologue 只拥有 collection/record/receipt；consumer 无法取得 repository、SQL、路径、key 或其他 owner 数据。

### BEH-ITEM-27-011 — Schema migration / corruption

Given v1→v2→v3 migration、单个 corrupt record 和一个未知 v4 record，When启动 compatibility scan，Then合法链可重启幂等迁移，坏 record 按冻结 policy 隔离，未知新版本 fail closed；未受影响 collection 仍可用，不猜测降级 schema。

### BEH-ITEM-27-012 — Export/import/purge 与旧数据迁移

Given ITEM-30 提供已验证 legacy manifest，When通过 public import/migrate 导入，Then source identity、schema、count、digest 与 new exact refs 有 receipt，credential/root grant 被排除，旧 owner 仍只读直到 cutover。rollback window 内可切回旧 read；一旦 key-first purge committed，只能按 manifest 恢复备份，不能伪称原地回滚。

### BEH-ITEM-27-013 — Flyleaf-shaped local-first conformance

Given ITEM-01 签发的 exact `flyleaf-shaped-adapter` starter manifest/capability truth、project-owned synthetic Project/Document/Thread fixture 和各 owning Item 的 public exact refs，When build/test harness 依次执行 AppData projection 写入、typed Product Function、bounded Source/ResultResource、Change prepare/checkpoint/commit、exact executable+argv Command、Thread↔Session/Run 投影、restart recovery 与 migration，Then 每步只出现一条 `App adapter → public facade → application/state machine → Port → Host/Provider → receipt/event` 调用链；Project/Document/Thread 仍由 App 拥有，SDK 只持有运行时 exact ref/receipt；terminal replay 的 Provider/Host 调用数为零，unknown 进入 reconciliation，migration 只可见完整旧/新 projection。

Given starter/public ref 漂移、required capability 缺失、raw Host/repository/SQL/path/key、deep import、`@adeptify/*`、memory fallback、第二 writer、产品 DTO 下沉或跳过 public facade，When harness 执行正向/负向 matrix，Then 在发布 conformance receipt 前 fail closed；缺 capability 精确返回 `FLYLEAF_CONFORMANCE_CAPABILITY_UNAVAILABLE`，副作用计数为零，不 fallback、不降级为内存成功、不把 Mock 冒充真实 Host。

### BEH-ITEM-27-014 — M2 AppData production CRUD与恢复

本行为由 `CTR-ITEM-27-019` 冻结。其revision 5/9/10产品、Policy与owner边界继续有效。revision 15已关闭secure service单实例/direct tracker topology、明确未提交Atomic header conflict、publish revision conflict reconciliation、prune caller ref binding与四个test Admin core import；`WO-ITEM-06-017-A` checkpoint `054da0ec`已满足硬前置，fresh scoped A级implementation correction review=`ACCEPT 0/0/0`，当前`ready / done / accepted`。下列phase-aware mapping、secure recovery companion与ITEM-27 tracker产品行为不放宽。

Given 一个 closed `M2AppDataCreateInputV1`，When `mode="metadata"`，Then source 原样消费 `AppDataRecordCreateInputV1`；When `mode="secure"`，Then原样消费 `AppDataSecureCreateInputV1`，只允许 collection 的 current `dataClass ∈ {secure_content,mixed}`。accepted secure service仍唯一保持 validate → observer `before_stage` → `beginStage` → observer `after_stage_before_header` → header CAS → observer `after_header_before_publish` → `publish` → observer `after_publish` 控制顺序；M2 source factory构造唯一tracker后恰构造一次secure service，并把tracker本身作为`recoveryObserver`直接注入，create/replace复用该实例。不能per-mutation重建service、增加wrapper/tee observer、第二attempted/acknowledged状态机或复制任何一步。两臂均从 current collection snapshot 取得 `definitionFingerprint` / record schema version，调用方不得提供或覆盖另一份 schema digest。

Given 一个 closed `M2AppDataReplaceInputV1`，When metadata arm，Then原样消费 `AppDataRecordUpdateInputV1`；When secure arm，Then原样消费 `AppDataSecureReplaceInputV1`。Given `M2AppDataDeleteInputV1`，Then本切片只在metadata collection复用 `AppDataRecordDeleteInputV1` 的 canonical tombstone；secure/mixed collection在首个effect前返回 `APP_DATA_RECORD_INVALID`。secure-content key destruction、physical purge 与 portability purge 仍 unavailable，不得把 `AppDataSecurePurgeInputV1` 伪装成 record delete。Given get/query，Then输出 `AppDataRecordEnvelopeV1` 或 `StablePage<AppDataRecordEnvelopeV1>`；page只消费一个 accepted AtomicStore window，按 accepted cursor 保序，quarantined row丢弃，secure body只保留 ExactRef binding，不返回 plaintext。

Given invalid closed shape、definition/owner/data-class mismatch、stale revision、missing attachment、invalid cursor、corrupt/quarantined row或idempotency conflict，Then逐码按 `CTR-ITEM-27-019` fail closed，且在对应 validation gate 前 SecureContent/Atomic mutation count 为零。Given source factory dependency root或required `secureRecoveryInspection`存在missing/extra/inherited/accessor/explicit-undefined/malformed/non-frozen/proxy-throw，Then factory第一步同步`RUNTIME_OPTIONS_INVALID`；collection/service/tracker construction、tracker load/CAS、secure/Atomic recovery inspection与stage/header/publish product mutation均为0。valid projection必须是fresh frozen exact two-key `inspectSecureStage|inspectSecurePublish`，两个own descriptor为enumerable/non-writable/non-configurable data-function；factory一次读取并bind到projection，再冻结captured copy，后续不读取caller object。Given factory收到validated lifecycle/Host manifest派生的closed`secureAvailability.state="known_not_dispatched"`，Then只有service、tracker、stage/header/publish调用全为0才返回`APP_DATA_SECURE_CONTENT_UNAVAILABLE + recovery.absent`；该proof union只含readiness/command/capability/secure-content/clock failure，刻意不含`HOST_TRANSPORT_UNAVAILABLE`，也不能由raw exception反推。raw Host code、cause、body、schema value、owner、key、SQL与path不进入error/event/log。

Given ordinary validation/conflict error，Then `M2AppDataMutationResultV1.recovery.presence="absent"`。Given metadata create/replace/delete，Then accepted record service先完成唯一closed decode、collection/fence/schema/load与Domain reducer，一次创建frozen `{commit,recovery}`，再构造exact六键frozen `M2AppDataInlineRecoveryV1`；`event.expectedEnvelope===commit.value`且所有Atomic binding逐字段相同。service必须在`store.commit`前串行await本次调用的optional observer，observer ACK时commit count=0；observer reject时commit=0，observer absent时既有行为逐字不变。M2 source每次调用使用独立lexical capture，禁止global Map或第二ledger，因此same-key并发不覆盖。success或明确`REVISION_CONFLICT|IDEMPOTENCY_CONFLICT`返回`recovery.absent`；observer reject、before-commit transport、after-commit response-loss、timeout或raw unknown返回当前capture的`source="inline"` frozen request且mutation replay=0。新source用同一request inspection：Atomic absent=`not_committed`，exact committed receipt=`committed`，conflict/unknown保持reconciliation。

Given secure stage、Atomic header或publish outcome unknown，Then error精确为`APP_DATA_RECONCILIATION_REQUIRED`且只返回`source="tracker"` key：`stage_call`保存ITEM-02 owner的body-free`phase="stage"` input；`header_call|publish_call|published`保存`phase="header_or_publish"` expected envelope、command fingerprint、完整`AtomicCommitRecoveryInput`与owner publish input。caller不能传入或覆盖secure recovery body。Given recovery inspection，Then source先从ITEM-27 tracker load最近ACK checkpoint；secure stage/publish只调用factory captured `MutationRecoveryInspectionPort.inspectSecureStage|inspectSecurePublish`窄投影，Atomic只调用同一store的recovery inspection；ordinary `SecureContentHostPort.inspectStage`不得替代或fallback。stage owner union `absent|committed/unpublished`只投影AppData `not_committed`供调用方显式重试，`committed/active|destroyed|conflict|unknown`保持reconciliation；header phase Atomic committed必须逐字段匹配ref/revision/valueDigest/inputFingerprint与frozen header relation，secure arm还须publish owner inspection=`committed`，且stage inspection receipt、publish input/receipt、expected envelope secure ref的exact kind/id/revision、publish expectedRevision与`definitionFingerprint` binding一致，才用冻结expected envelope + command fingerprint采用原receipt。stage与publish receipt使用不同canonical tag/preimage：各digest只由ITEM-02 owner验证各自input fingerprint，即使两个digest不同也可adopt；禁止跨tag比较相等、相互重算或新增Host relation proof。Atomic absent也只有stage仍exact committed/unpublished时为`not_committed`；其余mismatch/conflict/unknown返回reconciliation。不得自动`beginStage`、`publish`或header commit，不生成第二record/body。Memory/TestKit只证明decision；上述真实Host owner facts已由accepted 015-B Tauri conformance提供，Host implementation blocker已关闭。Policy/Approval applicability已由ITEM-12/02 owner amendment关闭：本内部persistence新增Effect/Policy/Approval调用数为0，但外层命令所需authority仍必须先成立。

Given `recoveryObserver`缺省，When现有caller执行create/replace/purge，Then callback count=`0`且accepted输入输出、错误、stage/header/publish顺序与call count不变；purge即使observer存在也callback=`0`。Given M2 source factory，Then它用current owner与同一`RecoveryInspectableAtomicStore`构造一次`createAtomicM2AppDataRecoveryTrackerV1`，不能接收caller/01-026 tracker repository；同一instance实现observer、restart load、owner-proof terminalize与explicit prune。tracker在独立`app-data-secure-commit-recovery` kind以`(operation,idempotencyKey)`串行/CAS持久化body-free `stage_call|header_call|publish_call|published`，closed codec/fingerprint必须通过；same key/same input幂等或低态no-op，same key/different binding冲突，phase只能单调前进，CAS conflict只re-read一次。`published`必须额外保存由current owner facts绑定的`terminalProofFingerprint`；它不保存plaintext/SecretIngress/Host raw object，不写`app-data-record` header或SecureContent body，不是第二AppData record owner/Host ledger。

Given observer在`before_stage`返回typed`IDEMPOTENCY_CONFLICT`，Then原样返回且effect=0。Given任一tracker checkpoint commit发生transport/timeout/raw response-loss，Thentracker只用同一frozen Atomic recovery input inspect：exact committed receipt才adopt并resolve；absent/conflict/inspection unknown返回typed reconciliation与该key，commit retry=0。若已有较早ACK，load仍返回最近checkpoint；若`before_stage`尚无ACK，load absent也保持reconciliation，不能因secure effect=0就降级ordinary unavailable。Given observer在`after_stage_before_header`失败，Then header/publish=0且返回reconciliation与`stage_call` lookup。Given observer在`after_header_before_publish`失败，Then publish=0且返回reconciliation与`header_call` lookup。Given observer在`after_publish`失败，Then stage/header/publish各最多一次，返回reconciliation与最近ACK lookup；after_publish ACK必须durably写terminal `published`、保存owner-proof fingerprint并保留header recovery，service才可返回success。

Given tracker已经ACK `header_call`，When secure service的Atomic header Store明确返回not-committed `REVISION_CONFLICT`并投影typed `APP_DATA_REVISION_CONFLICT`，Then source必须保留该ordinary result并返回`recovery.absent`，publish、recovery inspection和mutation replay均为0；durable attempted fact不能把确定未提交的conflict升级为reconciliation。只有不能证明disposition的conflict、transport/timeout/raw/malformed才按phase返回tracker reconciliation。

Given tracker仍为`publish_call`且publish effect已committed但`after_publish` observer ACK丢失，When caller以closed key显式调用`terminalizeRecovery`，Then source忽略此前inspection/ref/citation的授权含义，重新load current tracker ref、读取current collection definition，以captured companion执行stage/publish recovery inspection、以同一store执行Atomic recovery inspection；`secureContent.inspectStage`调用数必须为0。只有tracker recovery fingerprint仍合法、stage=`committed/active`、Atomic=`committed`、publish=`committed`，且owner/operation/idempotency、definition fingerprint、stage/publish各自input fingerprint、exact secure ref/revision、expected envelope及Atomic header receipt关系全部closed-valid时，source才构造仅在adapter内部流转的owner proof，并以load得到的tracker ref作为CAS fence推进`publish_call→published`。stage receipt digest与publish receipt digest各自只验证自己的canonical input，禁止跨tag比较；整个terminalize路径`beginStage/header commit/publish` replay=`0`。CAS response-loss只以同一frozen tracker Atomic recovery input inspection确认；exact committed terminal record可adopt，absent/conflict/unknown保持reconciliation且CAS retry=`0`。restart重复同一key会重新取owner facts：同proof已published返回idempotent terminal receipt；并发同proof只允许一个CAS winner，loser reread相同proof adopted；different proof、stale ref、owner conflict或证据不完整均保持`APP_DATA_RECONCILIATION_REQUIRED`，不得terminalize。

Given caller已durably接纳service success或`terminalizeRecovery` terminal receipt，When显式`pruneRecovery`匹配terminal ref，Then source必须重新load并验证state=`published`、stored `terminalProofFingerprint`及matching expected ref，再由tracker以CAS prune并对response-loss用同一frozen Atomic input inspection分类；`publish_call`、仅有committed inspection/citation/ref、proof invalid或ref stale都不能prune。若response-loss后restart load已absent，tracker先要求caller `expectedRef.id===recordId(key)`，再从相同closed prune input重建该inspection：exact committed返回原safe receipt，absent/conflict/inspection failure保持reconciliation，commit replay=`0`。same key/revision/idempotency但另一个结构合法id的expected ref必须在Atomic inspection/commit前返回reconciliation，不能用key-derived id覆盖它后采用旧receipt。same prune replay返回原safe receipt；在成功prune前terminal checkpoint跨restart保留，source不能隐式清除。

Given durable state=`stage_call|header_call|publish_call|published`，When对应stage/header/publish/response window出现`HOST_TRANSPORT_UNAVAILABLE`、timeout/abort unknown disposition、raw throw、malformed response、before-commit transport或after-commit response-loss，Then初始结果一律为现有`APP_DATA_RECONCILIATION_REQUIRED`并携带最近ACK key，即使底层错误字面是command/capability/unavailable也不降级。When restart，Then新source从同一tracker load checkpoint，只执行ITEM-02/Atomic owner inspections，mutation count=0：stage before-commit absent或after-commit committed/unpublished均可在inspection后成为`not_committed`；header before-commit只有Atomic absent+stage exact unpublished为`not_committed`；header/publish after-commit只有全部receipt/header relationexact时成为`committed`，其余conflict/unknown保持reconciliation。不得根据exception class猜未派发。

literal fixture `FX-ITEM-27-M2-RECOVERY-V1`必须覆盖default/purge callback=0、四boundary、callback failure/response-loss、五个crash window、tracker create/get/CAS/idempotency/conflict/单调phase/load/terminalize/prune/terminal retention、known-not-dispatched、stage/header/publish各自before-commit transport与after-commit response-loss、timeout/raw unknown + restart，以及stage/publish digest刻意不同但合法relation成功adopt。`DEP-01..06`逐项覆盖secure recovery projection missing/extra/inherited/accessor/explicit-undefined/malformed-method，均`RUNTIME_OPTIONS_INVALID`且tracker load/CAS、secure/Atomic recovery inspection、stage/header/publish/terminalize/prune全0。literal `REC-05-publish-call-committed-terminalize-prune`必须执行`publish_call → committed inspection → terminalizeRecovery → published → prune`，`terminalizeCalls=1`、`pruneCalls=1`、`restartMutationCalls=0`且SecureContent/header mutation replay=`0`；其conflict/incomplete-proof siblings保持reconciliation。runner按`dependencyFault/faultAt/faultWindow/terminalize/prune`驱动真实service/FaultHost/tracker，不得按caseId反向配置expected。

Given batch、migration、export/import、physical purge或package/global Runtime调用，Then本 source exact absent或 capability truth 为 unavailable，不 fallback、不改变相邻 accepted state machine。
