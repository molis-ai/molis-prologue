# 可观察性

> 集合：通用模块
> 模板：模块 / 引擎父分册

## 文档身份

- 拥有：安全摘要、错误投影、完成证据、回放夹具。状态机在下面各逻辑说明里。
- 不拥有：产品文案、密钥、用检查清单冒充功能已完成、旧治理证据链。
- 依赖：Session、副作用链、Model 用量事实。
- 被谁组合：所有需要给 App 展示「发生了什么」的场景。

## 这是什么

让 App 看见 Run、工具、审批、副作用和错误的安全摘要。它消费已经发生的事实，不另建一套执行账。

## 逻辑说明

- [审计与错误](./observability/audit.md)
- [完成证据](./observability/evidence.md)
- [回放夹具](./observability/fixtures.md)
- [事件账](./observability/event-log.md)：游标、背压、溢出；不允许第二套真相
- [卡片事件](./observability/card.md)：有 schema 的结果与 `card.action`；不管渲染
- [打开中的操作](./observability/open-work.md)：只分类，不自动接着派

## 不拥有

Session 事件流本身、产品状态栏、工单账。

## 依赖哪些其他模块

Session、Model、副作用与策略、工作区。

## 同名但不是本模块的概念

旧治理的证据清单不恢复。
