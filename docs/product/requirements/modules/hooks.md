# Hooks

> 集合：通用模块
> 模板：模块 / 引擎父分册

## 文档身份

- 拥有：确定会触发的钩子总线。状态机在 [钩子总线](./hooks/bus.md)。
- 不拥有：Skill、审批最终判定。
- 依赖：Agent、Tool、Session、副作用链。
- 被谁组合：编码 Agent、Plugin。

## 这是什么

生命周期到了就触发，不是等模型想起。

## 逻辑说明

- [钩子总线](./hooks/bus.md)
- [钩子执行器](./hooks/transport.md)：命令 / HTTP / Prompt 三种，同样过门

## 不拥有

Skill、Plugin 包格式。

## 依赖哪些其他模块

Tool、Agent、Session、Context、编排、副作用与策略。

## 同名但不是本模块的概念

Skill 是模型选用的能力包。
