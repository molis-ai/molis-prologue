# runtime

> 层：内核层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/kernel/runtime/`](../../../../docs/product/requirements/kernel/runtime.md)
> 进入队列：第 2 段

## 唯一职责

Runtime 自己的事实：状态、能力表、应用身份与幂等键。回答「这个 Runtime 能干什么」。

## 不拥有

不做装配接线（那是 `composition/`），不 import 任何 adapter 或 plugin。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**未开工。目录只占名字，不是开工理由。** 由执行队列 第 2 段 带进来；在那之前这里只有本文件，不建 `core/`、`api/`、`plugin/`，也不放代码。

## 旧实现做过什么（行为参考）

下面是 旧 `composition` 的能力侧 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **这台引擎开了哪些模块。** capability presets（`model_only` / `finite_ai_workflow` / `local_agent`）加 enable/disable。每个模块相对 Host 能力是 ready、disabled 还是 unavailable（缺实现或缺 Host 能力）。
- **capability-truth 是一张对账收据。** 计划、模块登记、Host manifest 各自的摘要，以及真正生效的模块。
- **生命周期。** runtime-lifecycle：starting → ready → stopping → stopped / failed。失败就 starting → failed，不假装 ready。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
