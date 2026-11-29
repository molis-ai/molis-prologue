# Agent

> 集合：工作引擎
> 模板：模块 / 引擎父分册

## 文档身份

- 拥有：一次 Run 里的多步循环与执行剖面。状态机在下面各逻辑说明里。
- 不拥有：TaskBoard 与 Goal、Tool 定义、文件命令、审批状态机、Character 档案本身。
- 依赖：Session、Model、Context、副作用链。
- 被谁组合：编码 Agent、工作台、研究、无界面后台。

## 这是什么

Agent 编排轮次：看模型事件、请求工具、观察结果、再继续。它不直接读文件、不持有密钥、不自己批准写入。

## 逻辑说明

- [Agent 循环](./agent/loop.md)：续跑、并行工具请求、预算
- [执行模式](./agent/modes.md)：plan / build / ask / debug 与离开计划
- [开始时指定](./agent/start-input.md)：精确引用、只能收紧
- [控制：停止、转向、排队](./agent/control.md)：steer ≠ 等人 ≠ 插入
- [待办清单](./agent/todo.md)：Run 内的无权威意图声明；不是任务图的投影
- [重复提醒（原熔断）](./agent/circuit-breaker.md)：连续失败、重复调用、重复文本到阈值只提醒一次，不停 Run
- [同 Run 接管](./agent/handoff.md)：同一条对话换角色接着跑
- [护栏](./agent/guardrail.md)：输入绊停整次；输出绊停这次终态

## 不拥有

任务图、长期 Goal、子 Agent 权限岛、产品待办列表。

## 依赖哪些其他模块

- [Session](../kernel/session.md)、[Model](../kernel/model.md)、[Context](../kernel/context.md)、[副作用与策略](../kernel/effect-policy.md)、[Tool](../modules/tool.md)、[Character](../modules/character.md)、[编排](./orchestration.md)。

## 同名但不是本模块的概念

Function 是一次有限类型化调用。文件读写见工作区。
