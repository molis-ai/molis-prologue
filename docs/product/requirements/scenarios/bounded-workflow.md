# 有界工作流

> 集合：纵向场景
> 模板：场景

## 文档身份

- 拥有：步骤由 App 固定，模型不能自己加步；可以调用 Tool / Skill / MCP，副作用仍走同一条审批链。
- 不拥有：开放 Agent 循环、各横向模块定义。
- 组合：Function、Tool、Skill、MCP、副作用与策略。

## 用户完成后能看到什么

一个固定步骤的产品：例如概念生成。文本、图片、公开网页三类来源进得去。工具、有限 Skill、MCP 各最多按产品规定的次数出现。需要审批的步骤，确认前没有外部动作。用户保留或丢弃候选。不会突然变成开放 Agent。

## 怎样把横向能力串起来

1. App 工作流选定精确能力。
2. [Tool](../modules/tool.md) / [Skill](../modules/skill.md) / [MCP](../modules/mcp.md) 校验精确引用和形状。
3. [副作用与策略](../kernel/effect-policy.md) 准备、求值、必要时等人。
4. 执行一次，回执或对账。
5. 观察进入 [Function](../engines/function.md) 或产品校验。
6. 大结果走 [Resource](../kernel/resource.md)。

MCP 若用进程内挂接，按 MCP 模块：重启重挂，不存回调。

## 只有这个场景才有的约束

- 步骤顺序由 App 写死，模型不能自行加步。
- 产品可规定每类能力在一次流程里最多几次。
- 多候选的语义校验、保留偏好，归 App；可放 AppData，不强塞进 Memory。

## 本场景不拥有什么

不定义 Tool 目录、MCP 协议、审批状态机。不升级成 ReAct 开放规划。

## 怎样验收

三类来源都能走通；审批前执行次数为零；MCP 参数对不上活会话里当前的形状就零外发失败（`TOOL_ARGUMENTS_INVALID`），工具已不再提供是 `TOOL_UNAVAILABLE`；未知结果不自动重放。不出现 Agent 循环。
