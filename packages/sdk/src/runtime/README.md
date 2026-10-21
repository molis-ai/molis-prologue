# runtime

> 层：内核层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/kernel/runtime/`](../../../../docs/product/requirements/kernel/runtime.md)
> 进入队列：第 2 段

## 唯一职责

Runtime 自己的事实：状态、能力表、应用身份与幂等键。回答「这个 Runtime 能干什么」。

幂等键先由 Host CAS 占用，再执行回调，最后保存完成结果。占用但没有完成结果时明确需对账，不自动重放；命令/键用无歧义地址保存身份；无歧义的旧格式完成结果仍可回放，缺身份且地址有歧义的旧记录需对账。见 [身份合同](../../../../docs/product/requirements/kernel/runtime/identity.md)。

## 不拥有

不做装配接线（那是 `composition/`），不 import 任何 adapter 或 plugin。

## 可配与可换

- **槽（可换执行逻辑）：** 槽的**闭集与状态**归本模块；实现归各自模块。
- **可配（`config.<模块>`）：** `defaults`、`slots` 声明。
- **不可配（硬边界）：** `HARD_BOUNDARIES` 不是槽，关不掉。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

## 旧实现做过什么（行为参考）

下面是 旧 `composition` 的能力侧 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **这台引擎开了哪些模块。** capability presets（`model_only` / `finite_ai_workflow` / `local_agent`）加 enable/disable。每个模块相对 Host 能力是 ready、disabled 还是 unavailable（缺实现或缺 Host 能力）。
- **capability-truth 是一张对账收据。** 计划、模块登记、Host manifest 各自的摘要，以及真正生效的模块。
- **生命周期。** runtime-lifecycle：starting → ready → stopping → stopped / failed。失败就 starting → failed，不假装 ready。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

关闭先执行既有 Run/Pending 结算，再封闭作用域存储的新写派出。旧句柄不能在关闭后新增提交；已交给 Host 的 I/O 不能撤回，也不因一个挂起的 Host 调用无限拖住 shutdown。
