# composition

> 层：内核层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/kernel/runtime/`](../../../../docs/product/requirements/kernel/runtime.md)
> 进入队列：第 2 段

## 唯一职责

唯一装配根。`createRuntime` 公开入口：校验公开选项、跟 Host 握手、绑定身份、把模块和 adapter 装进 Runtime。

## 不拥有

不拥有任何领域状态机。任何模块的 `core/` 不得反向 import 本模块。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

## 旧实现做过什么（行为参考）

下面是 `composition` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **createRuntime。** 输入是 app、host、composition plan、模块 adapter、启动时限。先和 Host 握手，钉死 Runtime 身份，对时钟、租约、schema 迁移。
- **adapter 按模块挂上**，关机时按期限拆掉；超时或拆不干净要诚实说 shutdown incomplete。
- **策略槽，不是随便换内核。** strategy-registry 有固定槽：agent-loop-driver、context-pack-assembler、model-resolution、refinement、tool-scheduler 等，standard-preset 给默认装填。strategy-resolution 算出这次 run 用哪套，core-gate 卡住不许越过的硬边界。缺的槽记 unavailable / fallback，不静默换成别的内核。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
