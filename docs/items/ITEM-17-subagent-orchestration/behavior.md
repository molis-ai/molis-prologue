# ITEM-17 Subagent 与编排行为

## BEH-ITEM-17-001 Happy path：子任务摘要回传

Given 父 Run、Task assignment 和受限工具集，When spawn 并完成 child，Thenchild 使用独立 Session/Context/预算执行，父只收到有界 summary、structured/resource/evidence refs 和 usage。

## BEH-ITEM-17-002 Validation 与 deny

Given child 请求父没有的 root、network、Tool、Skill 或更宽 sandbox，When spawn，Then返回 SUBAGENT_CAPABILITY_ESCALATION且不创建 child。非法/非当前 assignment 同样原子拒绝。

## BEH-ITEM-17-003 Cancel 与 timeout

Given queued child 被取消，Then不会 claim。Given running child 被父取消或预算/timeout 触发，Then停止新 turn/tool，传播 AbortSignal；已 dispatch unknown Effect 仍进入 reconcile而不是 cancelled。

## BEH-ITEM-17-004 Idempotency

Given同一 assignment/idempotencyKey 已 spawn，When重复请求，Then返回原 child handle；同 key 不同 resolution 返回冲突。terminal child result 重放不重新执行。

## BEH-ITEM-17-005 Crash 与 recovery

Given Runtime crash 时 child queued/waiting/paused，Then可安全恢复。Given running child 无 unknown Effect，Then按 Agent continuation 恢复。Given任何 Effect dispatching 无 receipt，Thenchild 与父关联任务进入 reconciliation_required。

## BEH-ITEM-17-006 Concurrency

Given P1 两个 child 同工程并行，Then预算先预留、读可并行、同 path mutation 由 ITEM-13 串行并复验。TaskBoard 依赖未满足的 child 不可 claim；完成顺序不改变 Synthesis logical order。

## BEH-ITEM-17-007 Redaction

Given child transcript、reasoning、Tool output 含敏感内容，When返回父或发公共事件，Then仅输出安全 summary、分类、hash、usage 和 refs；父无权限的资源 ref 也不得返回。

## BEH-ITEM-17-008 Worker lease

Given worker lease 到期，When新 worker 尝试 reclaim，Then先检查 durable state、heartbeat、Effect ledger 和 resumability；未知副作用存在时拒绝自动 reclaim。

## BEH-ITEM-17-009 Parent/child cancel 竞态

Given child 正在提交 terminal receipt 时父取消，Then journal/CAS 决定唯一 terminal truth；已 completed 不回退为 cancelled，父仍收到终态 envelope。

## BEH-ITEM-17-010 无 Character 模式

Given未提供 characterRef 且 Runtime 允许 default executor，When spawn，Then冻结匿名 executor 的 model/tool/policy snapshot并正常执行；不得伪造 Character entity。

## BEH-ITEM-17-011 Intervention anchor 与权限

Given intervention 锚点已过期、目标已终态或 action 扩大权限，When commit，Then零 child state/context mutation并返回稳定 stale/deny。Given合法 pause/narrow/inject-source，Then只生成一个 revision/receipt，重启 replay 不重复注入。

## BEH-ITEM-17-012 Branch 隔离与 promote

Given从父 turn 创建 Branch，When child branch 运行并 promote，Then branch 拥有独立 Session/journal/budget，父只接收选定 refs 与 receipt；父 pending approval/unknown Effect 不被复制，迟到 branch event 不写入已切换的父 turn。

## BEH-ITEM-17-013 Synthesis 缺失与稳定顺序

Given children 以不同 wall-clock 顺序完成且含 failed/missing/reconciliation，When按三个 policy 分别 synthesis，Then consumed order 始终来自 TaskBoard logical order；`require_all` 稳定失败，`allow_partial` 明列 gaps，`fail_fast` 不启动新的 child/外部 effect；重复调用本地 replay。

## BEH-ITEM-17-014 Waiting input owner 与父取消传播

Given child 进入 waiting_input，When未授权 worker/模型尝试代答，Then响应为零且 pending input 保持。授权 App/parent 通过 ITEM-10 exact pending-input/revision 响应后才继续。Given parent cancel 与 child response/terminal 并发，Then CAS 决定唯一事实；nonterminal direct child 停止新工作，unknown Effect child 保持 reconciliation_required 并在父 receipt 明列 gap。

## BEH-ITEM-17-015 Replay / Side Session 边界

Given spawn、Intervention、Branch create/promote 或 Synthesis 使用相同 key/fingerprint 重放，Then返回原 child/intent/branch/result receipt，不创建第二 Session、注入或 synthesis。Side Session 的 event/replay cursor 独立；父只消费 selected result/evidence/resource refs，UI navigation、Shell routing 与产品 DTO 不进入 runtime truth。

## BEH-ITEM-17-016 Runtime/Mock/consumer parity

Given 相同 assignment、capability intersection、budget、lease、intervention、branch 与 synthesis fixture 进入 Runtime 与 Mock，When正常、cancel、stale、unknown Effect、reclaim 和 partial synthesis 路径执行，Then状态、稳定错误、logical order、result envelope 与 receipt fingerprint 相同；Mock 只可声明脚本化 worker/model/tool，不得宣称 OS isolation。Given parent consumer 只经 public facade，Then不得取得 child raw transcript、worker queue handle、TaskBoard write handle 或扩大 permission island。

## BEH-ITEM-17-017 Long-task / retry / restart / replay identity

Given long-running child 在 Turn/Iteration/Model Call/Tool 边界 stop、lease expiry 或 crash，When restart/reclaim/retry，Then只消费 ITEM-04/08 recovery 与 retry receipts：已提交 Call/Turn 不重放，new retry 使用新 Operation/Turn，unknown Effect 禁止 reclaim。Given从中间 event 创建 Branch，Then Branch 记录 exact anchor/cursor 与独立 Session lineage；partial/event gap 使 create/promote fail closed，不能把历史 replay 当作新的父 Run truth。

## BEH-ITEM-17-018 External / Local Agent connector consumption（P2）

Given ITEM-26 connector 未装配、attestation invalid、逐能力 grant 被拒绝或 parent ceiling 在 dispatch 前收紧，When prepare/dispatch external child，Then invoke count=0 且返回稳定 unavailable/deny，不回退为本地 child 或更宽权限。Given dispatch receipt 不确定，Then external child 与 assignment 进入 `reconciliation-required`，重启只 status/reconcile 不自动 invoke；collect 只接受 exact attempt/result refs并投影 bounded `SubagentResultEnvelope`，不接收 raw transcript、secret、裸路径或 connector repository handle。
