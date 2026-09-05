# 跨 Session 投递

> 集合：通用模块
> 模板：模块 / 引擎父分册

## 文档身份

- 拥有：同一 App 内向精确接收方投递。状态机在 [投递信封](./delivery/envelope.md)。
- 不拥有：App Thread、多人聊天、远程传输产品。以后有类型的目的地和多端同步仍写在信封里，不另开主人。
- 依赖：Session、Resource、编排可投影同一事实。
- 被谁组合：工作台、需要会话间协作的场景。

## 这是什么

投出不等于对方接受，更不等于事情做完。

## 逻辑说明

- [投递信封](./delivery/envelope.md)
- [完成通知](./delivery/notify.md)：有类型的目的地；不接受任意网址

## 不拥有

Agent 转向、子 Agent 交回摘要（通常不是本信封）。

## 依赖哪些其他模块

Session、Resource、编排、Context、副作用与策略。

## 同名但不是本模块的概念

IM 通道归 App。
