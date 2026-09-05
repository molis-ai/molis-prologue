# model

> 层：内核层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/kernel/model/`](../../../../docs/product/requirements/kernel/model.md)
> 进入队列：第 4 段

## 唯一职责

对一个已解析的模型目标准备、发出、收流、结束或失败。协议翻译、模型目录、Prompt cache、用量账。

## 不拥有

不持有密钥（Host 在最后边界注入），不拥有 Run 状态，不做协议探测或失败换格式。

## 可配与可换

- **槽（可换执行逻辑）：** `model-protocol`——协议翻译：请求体与流解析。内置实现在 `plugin/`。
  - **可用性：** `model-protocol` ✅ 已建（`slots["model-protocol"].impl`，自带的盖掉同名内置）。**别读成「今天就能换」**——判据和整张表见 [AGENTS.md §3.7.1](../../../../AGENTS.md)。
- **可配（`config.<模块>`）：** `defaults.retry`、超时三档、`config.model.tokenBudget`、备选链。
- **不可配（硬边界）：** 旋钮闭集：协议不支持哪个就在发出前失败，不静默降级。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

## 旧实现做过什么（行为参考）

下面是 `model` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **凭证只写。** 创建/替换把 SecretIngress 交给 Host；inspect 只能看到 provider、标签和状态（ready / reauth_required / unavailable / deleted），看不到明文。轮换和删除有独立阶段，删完要能证明 keyDestroyed。
- **这次用哪台模型。** resolution 可以指定模型或按 purpose 绑，会冻住目录快照和凭证状态；凭证要重登就不能假装还能调。
- **先准备，再让 Host 发网。** prepare 把路由、鉴权方案、头、请求体收成 digest 和 dispatch 意图。Host 用 use token 去发，不把 Key 带回 JS。可以 inspect 进行到哪、可以 cancel。
- **协议 adapter 不是平台 SDK。** 把内部规范请求/事件翻成线上格式（流式文本、工具调用、失败）。用户显式选协议。
- **用量分两路。** provider 上报与本地估算；对不上就记 unknown 原因，**不编数字**。一次调用可以冻住工具表，避免跑到一半工具清单变了。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
