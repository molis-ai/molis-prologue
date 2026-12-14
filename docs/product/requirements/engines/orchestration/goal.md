# 长期 Goal 注册表已退役

固定目标树、计划器和跨图验收属于消费应用的选择。应用保存业务目标和验收决定，按需关联执行引用。SDK 不再提供 `runtime.goals`、`createGoalRegistry` 或其专有类型、错误码。

一次会话要追踪完成条件时，使用 [Session](../../kernel/session.md) 的 `setObjective`、`objective`、`closeObjective`。执行计划归[任务图](./taskboard.md)。所有节点完成只说明图内动作的结果，不能代替应用验收。产物分类、记忆范围和用户自己的目标不随该注册表删除。
