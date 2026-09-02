# 有限函数

> 集合：纵向场景
> 模板：场景

## 文档身份

- 拥有：App 只定义输入、输出、提示和校验，就能跑完拿到类型化结果，重启可回放。
- 不拥有：Function、AppData、Session 的定义。
- 组合：Runtime、Function、Session、Model、必要时 AppData。

## 用户完成后能看到什么

开发者写自己的形状、提示和校验，不改 Prologue 源码。跑一次得到类型化结果，可预览、接受或丢掉。同样输入再要，不再打模型。产品对象仍是 App 的。

## 怎样把横向能力串起来

1. [Runtime](../kernel/runtime.md) 用有限函数预设启动，测试 Host 与真实 Host 可替换。
2. App 登记约定；[Function](../engines/function.md) 执行。
3. [Session](../kernel/session.md) 承载这次执行和终态回放。
4. [Model](../kernel/model.md) 出网。
5. 需要存产品对象时用 [AppData](../modules/app-data.md)，正文走加密体。

不经过 Agent 循环，不调用 Tool。

## 只有这个场景才有的约束

- 改提示、形状或校验只改 App。
- 主人身份只能由握手派生，App 不能自己传「我是谁」。

## 本场景不拥有什么

不定义校验引擎、Session 回放、加密存储。不把旅程、信件等产品类型写进 SDK。

## 怎样验收

干净安装的消费者只引入公开包，跑通一个真实函数。无效输入不出网；终态回放模型调用为零。真实 Host 的加密和重启单独证明。
