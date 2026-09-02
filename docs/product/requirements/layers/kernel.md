# 运行内核层

> 集合：层
> 模板：层

## 这层解决什么问题

给上层一个可恢复、可观察的执行内核：谁在跑、跑到哪、模型怎么调、副作用怎么过门、上下文和大结果怎么放。

## 本层有哪些模块

- [Runtime](../kernel/runtime.md)
- [Session](../kernel/session.md)（[Run 与事件](../kernel/session/run.md)）
- [Model](../kernel/model.md)
- [副作用与策略](../kernel/effect-policy.md)
- [Context](../kernel/context.md)
- [Resource](../kernel/resource.md)

## 向上提供什么 / 向下要求什么

向上：Session / Run、公开事件、模型调用、审批与回执、资源引用。  
向下：Host 的密钥、网络、存储和能力声明。

## 本层禁止做什么

不实现具体 Tool、不读改项目文件、不定义 Character 人格、不写产品 UI 状态。
