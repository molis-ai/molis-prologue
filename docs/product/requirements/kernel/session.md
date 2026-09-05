# Session

> 集合：运行内核
> 模板：模块 / 引擎父分册

## 文档身份

- 拥有：连续交互的范围，以及这个范围内的 Run 与事件账。状态机在下面各逻辑说明里。
- 不拥有：大结果本体、模型协议、Agent 循环怎么用 Session。
- 依赖：Runtime、Host 存储与加密。
- 被谁组合：Function、Agent、编排、所有需要连续对话的场景。

## 这是什么

Session 记住这次对话的范围。每一次「开始改代码」是一次 Run。模型调用、有限函数、Agent、副作用都挂在同一种 Session / Run 上，不各建一套账。

## 逻辑说明

- [Session 生命周期](./session/lifecycle.md)：创建、归档、清除、并行、隐私
- [Run 与事件](./session/run.md)：尝试、事件账、回放、恢复查询
- [导出与导入](./session/export.md)：脱敏可移植，默认不公开上传
- [分支](./session/fork.md)：旁路如何复制已提交历史
- [会话检索](./session/search.md)：搜得到被压缩拿掉的段
- [标签与隐私](./session/metadata.md)：给人用的元数据；界面归 App
- [按消息回退](./session/rewind.md)：视野和工作区一起回到那一刻
- [会话目标](./session/objective.md)：目标还活着时循环不许自然收工

## 不拥有

产品 Thread 页面、任务图节点、大图分块。

## 依赖哪些其他模块

- [Runtime](./runtime.md)、[Host](../modules/host.md)、[Resource](./resource.md)、[副作用与策略](./effect-policy.md)。

## 同名但不是本模块的概念

Agent 何时开始下一轮见 Agent。旁路何时派见编排。
