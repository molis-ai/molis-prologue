# artifact

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/artifact/`](../../../../docs/product/requirements/modules/artifact.md)
> 进入队列：第 15 段

## 唯一职责

工作产物的类型与查询、变更意图、收获与晋升。

## 不拥有

不写文件（`workspace/` 写），不做资料库页面。变更仍过副作用链。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**未开工。目录只占名字，不是开工理由。** 由执行队列 第 15 段 带进来；在那之前这里只有本文件，不建 `core/`、`api/`、`plugin/`，也不放代码。

## 旧实现做过什么（行为参考）

下面是 `artifact` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **快照长什么样。** 类型、标题、publication（draft / published / archived）、引用、snapshot-owner、时间戳，最后挂 snapshot-asset（内容是 result-resource）。字段闭集，不夹带路径、授权或可执行回调。
- **改之前先立意图。** mutation-intent 对着某一版产物，要对上期望版本和策略版本，带过期时间；preview 也是一份 result-resource，再用 mutation-intent-hash 把改动钉死。**预览和哈希对不上，意图就不成立。**

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
