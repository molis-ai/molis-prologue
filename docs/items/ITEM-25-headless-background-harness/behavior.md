# ITEM-25 Headless / Background / Harness 行为

`WO-ITEM-25-001-A` 已验收 Domain missed-run policy：`skip|run_latest|catch_up_bounded`。未知字面为 `SCHEDULE_INVALID`。`catch_up_bounded` 在本刀只是字面，不读 `maxRuns`。cron / tzdb / TickId / oldest-first 仍归 001/005 整页。

`WO-ITEM-25-001-B` 已验收 Domain DST repeated policy：`first|second|both`。未知字面为 `SCHEDULE_INVALID`。nonexistent / tzdb / TickId 仍归 001/005 整页。

`WO-ITEM-25-001-C` 只证明 Domain DST nonexistent policy：`skip|next_valid`。未知字面为 `SCHEDULE_INVALID`。cron / tzdb / TickId 仍归 001/005 整页。

### BEH-ITEM-25-001 — happy path

Given 一个单用户 Workspace、有效 schedule 与可执行 Harness
When cron tick enqueue、worker claim 并`执行者`
Then 返回唯一 Job/lease、明确 requested/effective Harness receipt，完成后 notification 经 Effect Ledger 发出。

### BEH-ITEM-25-002 — validation / deny

Given cron 非法、owner 不匹配、Headless 无强 sandbox 或 Harness 缺所需能力
When create/start
Then 在 enqueue/dispatch 前返回稳定 validation/deny 错误，不降级权限、不 fallback 到别的 Harness。

### BEH-ITEM-25-003 — cancel / timeout

Given Job queued、claimed 或 Harness running
When cancel/deadline
Then queued Job 不 dispatch；running attempt 传播取消并等待有界时间。远端结果不明时标 reconciliation_required，不重建 Job。

### BEH-ITEM-25-004 — idempotency

Given cron 重复 tick或 enqueue 重试
When tick identity/idempotencyKey 与指纹一致
Then 返回同一 Job receipt；不同 template 使用相同 key 则拒绝。

### BEH-ITEM-25-005 — crash / recovery

Given worker 在 claim、Harness dispatch 或 notification receipt 前崩溃
When lease 到期并由 reaper 恢复
Then 未 dispatch 的 Job 可重新 claim；已 dispatch 且未知的 attempt 进入 reconciliation_required，先对账而非自动重放。

### BEH-ITEM-25-006 — concurrency

Given 多 worker 同时 claim 或 cancel/complete 竞态
When CAS/lease 求值
Then 只有一个有效 lease；lost lease 的 worker 不能 commit。终态只写一次，late completion 记录为对账事件。

### BEH-ITEM-25-007 — redaction

Given Harness stdout、notification endpoint、workspace metadata 含 secret/路径/正文
When 发事件或错误
Then 只记录 refs、adapter id、状态、hash、大小与 redaction marker；opaque session、endpoint token、stdout 正文不外泄。

### BEH-ITEM-25-008 — capability truth

Given requested Harness 状态为 undetermined 或 adapter session 已失效
When resolve/continue
Then 返回 capability mismatch/session lost，effective 不伪填可执行；只有显式 auto policy 可以重新 resolve，且会产生新 receipt。

### BEH-ITEM-25-009 — DST/missed-run deterministic ticks

Given spring-forward nonexistent time、fall-back repeated hour、worker 离线 30 ticks 与 `catch_up_bounded(maxRuns=3)`，When相同 tzdb/policy 重启 scheduler，Then按 nonexistent/repeated policy 生成确定 TickIds，catch-up 只取 oldest 3；重复扫描返回原 enqueue receipts。tzdb/policy revision 变化不补算旧 schedule，invalid vendor cron 在创建时拒绝。

### BEH-ITEM-25-010 — dispatch fence / reclaim

Given worker lease在dispatch fence前过期，When reaper运行，ThenJob可回queued且旧token不能commit。Given fence已durable但Harness receipt前worker崩溃，When恢复，Then只以frozen attempt/status对账，Job进入running或reconciliation-required，第二次Harness start=0；late lost-lease completion不能覆盖terminal。

### BEH-ITEM-25-011 — notification outbox

Given Agent Job已completed、notification outbox已commit但callback receipt前崩溃，When恢复，Then先status/idempotency receipt对账；unknown保持notification reconciliation且不改变Job completed。safe summary/ref可见，stdout/transcript/endpoint token/path不出现在outbox/event/error。

### BEH-ITEM-25-012 — Harness explicit/auto and session loss

Given explicit Harness unavailable或capability不足，When start，Then稳定拒绝且其他adapter dispatch=0。Given auto policy选中adapter后session丢失，When continue/recover，Then只对账原effective adapter；不得silent re-resolve另一adapter/模型/权限，未知进入reconcile。

### BEH-ITEM-25-013 — Personal Workspace isolation

Given两个Runtime owner创建同名Workspace，When list/update/archive，Then各自只能看见当前owner集合；public subject override被类型/validator拒绝。Workspace archive不删除Session/Memory/Artifact，不创建team/channel/grant或remote sync副作用。

### BEH-ITEM-25-014 — Nexus automation boundary

Given Nexus `NX-AUT-*` local schedule/background/worker evidence，When映射Prologue，Then保留cron/tzdb/missed-run、job lease/fence、restart/reconcile与notification Effect；cloud reliability、remote destination、multi-device sync、Worker UI/Settings/产品DTO转ITEM-26 P2或排除。Nexus N/A/退役不能删除本地通用机制。

### BEH-ITEM-25-015 — Runtime-attached Heartbeat happy/state gate

Given active Runtime/Session/Run 且无 active Turn，When nominal tick 到达，Then 只经 ITEM-08 continuation boundary 提交一个 heartbeat trigger fact，同 ordinal replay 不新建 Turn。Given active Turn，Then 重复 tick coalesce 为最多一个 pending wake。Given Pending/paused/terminal/reconciliation-required，Then model/Tool/Host dispatch=0 并返回稳定 skipped reason，不替人回复或绕过对账。

### BEH-ITEM-25-016 — Heartbeat shutdown/restart/parity

Given Runtime shutdown/detach 与 tick 竞态，When lifecycle fence commit，Then 之后新 tick count=0，未消费 tick 不 catch up/不入 BackgroundQueue。Given process restart，Then App 未重新 attach 前 heartbeat unavailable，不伪造 Headless 存活。Runtime/Mock 对同 virtual-clock fixture 产生相同 coalescing/state receipts，Mock capability truth 明示仅证明进程内语义。
