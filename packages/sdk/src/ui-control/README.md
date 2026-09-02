# ui-control

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/ui-control/`](../../../../docs/product/requirements/modules/ui-control.md)
> 进入队列：第 19 段

## 唯一职责

受控地观察界面并动作：看、点、打字。

## 不拥有

不是产品自己的 UI 框架。换执行位置不改语义，不因「在容器里」跳过门。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**未开工。目录只占名字，不是开工理由。** 由执行队列 第 19 段 带进来；在那之前这里只有本文件，不建 `core/`、`api/`、`plugin/`，也不放代码。

## 旧实现做过什么（行为参考）

下面是 `ui-control` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **观察。** observation-kind：dom、accessibility-tree、screenshot、window-metadata。observe 留下回执，**不是把整棵 DOM 当聊天记录存**。
- **动作。** pointer、key、text、navigate、wait。先 prepare 成 action-intent（带过期），再 commit。回执记对哪一个 view、产生了什么 effect。文本走资源引用，不把长文散在意图里。
- **动作仍然是副作用**，要过策略/审批，不因为是「点一下」就跳过授权。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
