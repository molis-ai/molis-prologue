# 编排

> 集合：工作引擎
> 模板：模块 / 引擎父分册

## 文档身份

- 拥有：把一件大事拆成可跟踪的步骤，必要时派出去再收回来。状态机在下面各逻辑说明里。
- 不拥有：单 Agent 循环细节、跨 Session 投递信封、App 自己的产品任务。
- 依赖：Agent、Session、副作用链、Character。
- 被谁组合：工作台、研究、无界面 / 后台、需要拆任务或子 Agent 的场景。

## 这是什么

任务图是执行计划的真相；长期 Goal 是跨多次执行仍稳定的结果承诺。子 Agent 有自己的上下文和更窄的权限，只把摘要和引用交回父亲。

## 逻辑说明

- [长期 Goal](./orchestration/goal.md)：跨图的结果承诺和验收
- [任务图](./orchestration/taskboard.md)：DAG、进图、计划器只出提案、图上记下计划门、快照与恢复
- [子 Agent](./orchestration/subagent.md)：权限岛、派出、等待（一批最多 8 个）、工人与汇总
- [运行中心跳](./orchestration/heartbeat.md)：Runtime 存活期内续跑
- [本地后台队列与定时](./orchestration/queue.md)：可脱离前台的本机队列；资料定时拉取也走这里
- [隔离评审](./orchestration/detached-refine.md)：显式打开的别人审
- [模型可见编排入口](./orchestration/control-surface.md)：薄包装，不建第二主人
- [外部执行后端](./orchestration/harness.md)：可换循环实现，核心门不能换
- [计划器](./orchestration/planner.md)：只出提案，不确认会改世界的变更
- [认领与租约](./orchestration/claim.md)：过期不等于可以自动重跑
- [插入动作](./orchestration/intervene.md)：在锚点插一次干预
- [协作策略](./orchestration/collaboration.md)：只出决定和意图，不读子原文

## 不拥有

App 的 Goal/Milestone、无界面 Host 进程本身、投递状态机、Artifact 里名叫 Goal 的类型。

## 依赖哪些其他模块

- [Agent](./agent.md)、[Function](./function.md)、[Host](../modules/host.md)、[Session](../kernel/session.md)、[副作用与策略](../kernel/effect-policy.md)、[Character](../modules/character.md)、[跨 Session 投递](../modules/delivery.md)、[Context](../kernel/context.md)。

## 同名但不是本模块的概念

心跳 ≠ 队列。Agent 的 plan 模式见 Agent。
