# 只调模型

> 集合：纵向场景
> 模板：场景

## 文档身份

- 拥有：用户填好服务地址、密钥、模型后，能看到真实流式输出、能取消、能看懂失败。
- 不拥有：Model、Host、Session 的定义。
- 组合：Runtime、Host、Model、Session。

## 用户完成后能看到什么

打开 App，填 endpoint、API Key、模型名，点开始。字一个个出来。可以取消。失败原因能看懂，里面没有密钥。JavaScript 读不回 Key。不必开 Agent，也不必授权项目。

## 怎样把横向能力串起来

1. [Runtime](../kernel/runtime.md) 创建引擎，只装配模型能力。
2. [Host](../modules/host.md) 握手，只写密钥。
3. [Session](../kernel/session.md) 打开会话，开始一次 Run。
4. [Model](../kernel/model.md) 按用户选的协议流式调用，事件经 Session 送给 App。

同一用户配置应能分别走 OpenAI 兼容和 Anthropic 兼容。协议由用户选，不探测。

## 只有这个场景才有的约束

- 第一刀可以不持久化 Session：进程内跑通即可。跨重启恢复不是本场景的完成条件。
- 不包含工具、编码、审批写入。

## 本场景不拥有什么

不定义密钥如何保存、协议如何解析、事件如何编号。那些在 Host、Model、Session。

## 怎样验收

真实 Host 打真实地址，看到流式文本、一次取消、一次失败。没有密钥时标明未跑，不得用 Mock 充完成。App 只从公开包根引入。
