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

**未开工。目录只占名字，不是开工理由。** 由执行队列 第 17 段 带进来；在那之前这里只有本文件，不建 `core/`、`api/`、`plugin/`，也不放代码。

## 旧实现做过什么（行为参考）

下面是 `data-source` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **定义。** id、是否启用、挂哪个 driver；definition-policy 再钉一条 permission-snapshot，**查询必须带着这份权限快照，不能临时换一套**。
- **这条源现在能不能用。** registered / disabled / ready / degraded / unavailable。
- **语句先分类。** statement-kind 只认 read / mutation / unknown。分类和语句正文分开：**本模块不收 SQL 字符串，也就谈不上拼接**。mutation 和 unknown 走更严的策略。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
