# 熔断（已删除）

> 集合：工作引擎 / Agent 的逻辑说明
> 主人：[Agent](../agent.md)
> 状态：**已按 `D-32` 彻底删除**（[第 113-7 批瘦身合同](../../../../slices/slimming-batch-113.md)，2026-11-29）。

## 为什么删

原熔断按连续错误、同一工具同一输入反复出现、生成文本自我重复三个计数到上限就停 Run（`circuit-tripped`）。它不看结果内容，正常的 `edit → test → fix` 调试循环（同一条测试命令反复跑、每次报错不同）会被当成原地打转误杀。它不守 [`AGENTS.md`](../../../../../AGENTS.md) §3.5.1 五条硬安全底线中的任何一条，所以按限制前移原则整块删掉，不改成另一种计数。

## 删了什么

- `agent/core/circuit-breaker.ts`（`createCircuitBreaker`、`DEFAULT_BREAKER_LIMITS`、`BreakerLimits`、`CircuitBreaker`、`Trip`、`TripReason`）与循环里的全部接线。
- `config.agent.breaker` 配置项。
- `circuit-tripped` 事件、`circuit-tripped` Run 终态，以及通知里只对应熔断的 `TerminalOutcome` 档 `"tripped"`。
- `circuit-breaker.test.ts`、`circuit-breaker.live.test.ts`。

## 一跑靠什么停

不需要另加机制，留下的都是各自分册的事：

- 轮次、token、费用、墙钟上限：[Agent 循环](./loop.md)（`config.agent.maxTurns`、`maxWallClockMs` 与预算）。
- 会话目标的卡死上限：[会话目标](../../kernel/session/objective.md)。
- 护栏绊停：[护栏](./guardrail.md)。
- 人随时取消、转向：[控制](./control.md)。
