# Tool

> 集合：通用模块
> 模板：模块 / 引擎父分册

## 文档身份

- 拥有：有名字、有形状、有风险说明的动作目录与调用经纪人。状态机在下面各逻辑说明里。
- 不拥有：文件和命令如何在磁盘上发生、审批状态机、Skill 包、MCP 连接。
- 依赖：副作用链、Resource、Session。
- 被谁组合：Agent、有界工作流、Skill、MCP。

## 这是什么

系统自带的、App 自己的、从 MCP 来的，都走同一套调用和回执。

## 逻辑说明

- [工具目录](./tool/catalog.md)
- [工具调用](./tool/invoke.md)
- [系统工具闭集](./tool/system.md)
- [工具按需带形状](./tool/deferral.md)：大量工具延后声明、按需查找加载，不撑爆首轮上下文
- [Code mode](./tool/code-mode.md)：有界解释器里编排已批准的工具

## 不拥有

Skill、MCP 连接、审批、工作区写盘。

## 依赖哪些其他模块

工作区、编排、浏览器控制、Skill、MCP、Artifact、Resource、Session、副作用与策略。

## 同名但不是本模块的概念

调用 Skill 是系统工具之一，包语义在 Skill。
