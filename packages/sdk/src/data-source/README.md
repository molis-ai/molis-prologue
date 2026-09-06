# data-source

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/data-source/`](../../../../docs/product/requirements/modules/data-source.md)
> 进入队列：第 17 段

## 唯一职责

可查数据源的登记与语句分类：查看结构、只读查询、改写。

## 不拥有

不收 SQL 字符串当万能通道。改写仍走副作用链。

## 可配与可换

**开工前按 [AGENTS.md §3.7.4](../../../../AGENTS.md) 四问回答，答案写在这一节。** 答不上来就是还没想清楚。

1. 有没有一段执行逻辑，第二家 App 或另一个场景几乎一定要换掉？→ 属于哪个槽。
2. 哪些阈值、清单、档位是当前场景的习惯而不是语义本身？→ 进 `config.<模块>`。
3. 哪几样绝对不能配掉？→ 点名。
4. 人在界面上能改的是哪几样？→ 归消费 App 的 UI。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**整段已开工**（第 17 段）：登记、能力真相、健康探测、结构快照与指纹在 `core/registry.ts`；语句形状检查（挖骨架、数占位符、认领头动词）在 `core/statement.ts`，只读查询和改写共用；有界参数化查询、结果分块落 Resource、可序列化游标在 `core/query.ts`；改写的准备/预览/归档在 `core/mutate.ts`——**过门、栅栏、对账都在副作用链上**，这一册不自己开一条。

**驱动合同在 `core/registry.ts` 一处**：`DataSourceDriver` 的 `capabilities` / `probe` / `describe` 必答；`read`、`explain`、`mutate` 可选——没有就是「这套驱动干不了这件事」，当场失败而不是拿别的顶上。App 实现驱动只看这一个接口。

驱动由 App 或插件提供——**SDK 自己不带任何一个**。这一册只管「登记、看结构、判能力」：连不连得上、结构长什么样，都是问驱动要的。

## 旧实现做过什么（行为参考）

下面是 `data-source` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **定义。** id、是否启用、挂哪个 driver；definition-policy 再钉一条 permission-snapshot，**查询必须带着这份权限快照，不能临时换一套**。
- **这条源现在能不能用。** registered / disabled / ready / degraded / unavailable。
- **语句先分类。** statement-kind 只认 read / mutation / unknown。分类和语句正文分开：**本模块不收 SQL 字符串，也就谈不上拼接**。mutation 和 unknown 走更严的策略。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
