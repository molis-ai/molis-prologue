# 命令期限的真实收尾与事件顺序

本合同修复 Flyleaf 消费已实现命令路径时复现的故障；不新增场景。主会话维护合同，Grok CLI / grok-4.6 / xhigh 是唯一生产 writer。

## 工具超时事件早于真实收尾（2026-09-10，已修并集成）

独立 Flyleaf adapter + SDK + 真实 Node 的默认 30 秒期限暴露了第二个具体缺口：Coding 终态无命令摘要，Review 仍为 dispatching；200ms 后投影仍未更新。进一步用公开 SDK 在事件回调的同一时刻取样，`tool-result` 与 `completed` 两次回调均为 Host receipts=0、CheckEvidence=0、Effect=dispatching；稍后的轮询已能读到真实回执及 completed Effect。之前的轮询断言只能证明“终态附近最终有回执”，不能证明终态事件发布前真实收尾已完成。

根因是 ToolInvoker 的 deadline.race 在发出同步 ToolAbort 通知后立即拒绝。系统执行器异步取消进程、等待 Host、完成 Effect 和记录 CheckEvidence 的工作还没结束，Agent 已拿到超时失败并派出下一次模型请求。Flyleaf 只在真实事件上读取证据，因此最后回执没有对应的投影更新；不能通过 App 延时轮询或猜测状态掩盖执行层的顺序错误。

冻结修正：

- ToolAbort.subscribe 接受返回 void 或 Promise<void> 的监听器。异步返回值代表该执行者确认停止并完成本次结果记录；同步监听器保持原行为。工具期限仍立即发出停止意图，但等待已登记的异步收尾完成后才把本次 TOOL_TIMEOUT 交给 Agent。
- 系统 run-command 监听器请求取消当前 commandId，并确认本次执行已结束、实际回执已写入 Evidence 后完成异步收尾。超时已发生时仍输出 TOOL_TIMEOUT，不能因取消导致工作 Promise 正常返回就把超时改为成功。真实 stopReason、stdout/stderr、Effect 归属继续保留。
- 未登记异步收尾、忽略取消的普通工具仍按既有期限失败，不无条件等待任意工具工作 Promise。不要为本问题引入新的 Run 状态机、全局队列、轮询、固定延时或 Host IPC。
- 超时 `tool-result`、后续模型请求、Run 终态均晚于实际命令收尾及 CheckEvidence 可读。普通完成、人工取消、待审零派出、两次独立命令和既有审批停表规则保持不变。

本修正与正在进行的控制/压缩 writer 串行；不改其六个生产文件。精确生产范围为 `packages/sdk/src/tool/core/invoke.ts`、`packages/sdk/src/composition/core/system-tools.ts`，测试范围为现有 `tool-timeout-hooks.test.ts`、`command-control.live.test.ts` 及必要的新 `command-timeout-order.test.ts`。若这两个生产文件无法完整满足合同，先报告证据并更新范围，不顺手改 Native、暂停、压缩、检查点或 Flyleaf 时序。

验收在公开 Run 订阅回调内同步检查 Host 回执、Effect 和 CheckEvidence，而非等终态后轮询：人为延迟命令取消回执，确认期间零下一次模型请求，释放真实收尾后才收到超时事件，输出、原因及终态一致。另跑真实默认 30 秒 Node 子进程，事件回调内已能读到真实结果，原定迟到磁盘写入不发生。Flyleaf 原有事件消费者无等待补丁即可显示 Timed out 和两路输出。保留未响应取消的普通工具期限测试，确保未把通用超时变成无限等工作完成。

### 顺序修正集成验收

两个 SDK 生产文件及两个测试文件已审查集成，原仓 SDK 重建通过。三套定向测试共 18 项通过，涵盖异步停止确认、期限后正常返回不能改成成功、普通挂起工具仍有界、审批等待停表，以及延迟真实 Node 回执期间零工具结果/后续模型/终态。

主会话独立默认 30 秒 Node 检查通过：在 tool-result 与 completed 的同步回调中均已有一份真实 Host 回执、一份 CheckEvidence，Effect 已 completed；原始 cancelled=true、timedOut=false 和 stopReason=timed-out 保留。Flyleaf adapter 六个真实命令场景全部通过，含 Review 的 Timed out、stdout/stderr 可读以及原定迟到写入未发生；无需 Flyleaf 生产等待补丁。

验收配置已明确加载候选 SDK 的四个公开入口，避免共享 node_modules 链接仍加载未集成旧版本。修正集成后又在原仓 SDK 路径重跑 9 个独立控制/压缩场景，全部通过。真实 Tauri 界面仍等待 Mac 解锁，本节不关闭该门或父项。
