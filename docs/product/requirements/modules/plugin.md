# Plugin

> 集合：通用模块
> 模板：模块 / 引擎父分册

## 文档身份

- 拥有：可安装的能力包格式与本地启用停用。状态机在下面各逻辑说明里。
- 不拥有：商店、具体 Skill/Hook 语义、关闭硬边界的权力。
- 依赖：Skill、Tool、Hooks、Host。
- 被谁组合：场景包、工作台。

## 这是什么

一包可安装的声明。它没有独立执行权。

## 逻辑说明

- [Plugin 清单](./plugin/manifest.md)
- [Plugin 安装](./plugin/install.md)
- [目录源](./plugin/catalog.md)：只产待校验草稿，不运营商店

## 不拥有

场景包（更高层组合）、MCP 进程内挂接。

## 依赖哪些其他模块

Skill、Tool、Hooks、MCP、Host、副作用与策略。

## 同名但不是本模块的概念

场景包见场景包机制。
