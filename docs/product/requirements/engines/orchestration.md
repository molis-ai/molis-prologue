# 编排

> 集合：工作引擎
> 模板：模块 / 引擎父分册

## 文档身份

- 拥有：把一件大事拆成可跟踪的步骤，必要时派出去再收回来。状态机在下面各逻辑说明里。
- 不拥有：单 Agent 循环细节、跨 Session 投递信封、App 自己的产品任务。
- 依赖：Agent、Session、副作用链、Character。
- 被谁组合：工作台、研究、无界面 / 后台、需要拆任务或子 Agent 的场景。

## 这是什么

任务图拥有执行计划。跨会话业务目标和验收留给 App。子 Agent 有自己的上下文和更窄的权限，只把摘要和引用交回父亲。

## 逻辑说明

- [固定 Goal 树退役说明](./orchestration/goal.md)
- [任务图](./orchestration/taskboard.md)：DAG、进图、计划器只出提案、图上记下计划门、快照与恢复
- [子 Agent](./orchestration/subagent.md)：权限岛、派出、等本轮派出的孩子、工人与汇总
- [心跳退役说明](./orchestration/heartbeat.md)
- [本地后台队列与定时](./orchestration/queue.md)：可脱离前台的本机队列；资料定时拉取也走这里
- [模型可见编排入口](./orchestration/control-surface.md)：薄包装，不建第二主人
- [计划器](./orchestration/planner.md)：只出提案，不确认会改世界的变更（实现已于 2026-12-01 删除，要用时重做）

## 不拥有

App 的 Goal/Milestone、无界面 Host 进程本身、投递状态机、Artifact 里名叫 Goal 的类型。

## 依赖哪些其他模块

- [Agent](./agent.md)、[Function](./function.md)、[Host](../modules/host.md)、[Session](../kernel/session.md)、[副作用与策略](../kernel/effect-policy.md)、[Character](../modules/character.md)、[跨 Session 投递](../modules/delivery.md)、[Context](../kernel/context.md)。

## 同名但不是本模块的概念

周期执行和单次执行共用本机队列。Agent 的 plan 模式见 Agent。

### 会话观察

消费 App 观察同一会话的工作时，不必创建任务板。等待使用 [编排合同](../../../../packages/sdk/src/orchestration/README.md) 的 session 范围，结束只发 settled。自动接续和子代理仍在 board-step 上。归档、交接和清除后，迟到观察不能触发工作。
