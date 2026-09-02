# 工作台

> 集合：纵向场景
> 模板：场景

## 文档身份

- 拥有：在编码闭环之上组合任务图、角色、记忆、资产和跨会话交接，仍保持产品和执行各有一个写的人。
- 不拥有：编排、Character、Memory、Artifact、投递的定义。
- 组合：编码 Agent 场景所用模块，加上编排、Character、Memory、Artifact、投递。

## 用户完成后能看到什么

长期工作台：项目、目标、文档、线程仍是 App 的。执行上可以看到任务图、多角色、记忆召回、候选资产、会话间请求。关 App 再开，已完成的不重做，未知的要对账。不会出现两套任务状态。

## 怎样把横向能力串起来

在 [编码 Agent](./coding-agent.md) 之上：

1. [编排](../engines/orchestration.md) 提供 [任务图](../engines/orchestration/taskboard.md) 和 [长期 Goal](../engines/orchestration/goal.md)；App 的产品 Task 只存引用。子 Agent 见 [子 Agent](../engines/orchestration/subagent.md)。本场景不定义这些状态机。
2. [Character](../modules/character.md) 可选；可关掉。
3. [Memory](../modules/memory.md) 召回进 [Context](../kernel/context.md)，当作不可信数据；默认不静默写。
4. [Artifact](../modules/artifact.md) 收获默认为候选，确认才发布。
5. [跨 Session 投递](../modules/delivery.md) 负责请求和交接；任务图只投影同一事实。
6. [资料源](../modules/source.md) 若打开，引用钉死版本。
7. [Hooks](../modules/hooks.md) / [Plugin](../modules/plugin.md) / [场景包机制](../modules/scenario-pack.md) 按需装配。

## 只有这个场景才有的约束

- 产品对象与执行对象必须分开，用引用和回执连，禁止双写。
- 子 Agent 大输出不得撑爆父对话。
- 完成证据只引用真实回执，缺测试标未解决。

## 本场景不拥有什么

不定义任务图状态机、记忆存储、投递信封。不把 Nexus 页面或工作台壳做进 SDK。

## 怎样验收

同一真实编码任务能拆到任务图、可选多角色、记忆注入和一次投递，重启后回执唯一。产品 Task 与执行图状态不互相覆盖。Character 可完全关闭仍能干活。
