# ITEM-27 AppData Store Behavior

## 1. 状态机

Collection：`registered → migration_required → migrating → ready | ready_with_quarantine | failed`；`ready → purging → purged | reconciliation_required`。Record mutation 复用 Operation/Attempt；record revision 单调增加，delete 产生 tombstone，purge 不改写历史 receipt。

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

Given metadata/body/schema issue/Host cause 含 secret、个人信息、绝对路径或正文，When list/event/error/audit/export summary，Then只保留 ref、schema/version、field path、hash、大小、计数和 redaction marker；普通 metadata query 不能读取 secure body。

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
