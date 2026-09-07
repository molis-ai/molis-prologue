# composition

> 层：内核层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/kernel/runtime/`](../../../../docs/product/requirements/kernel/runtime.md)
> 进入队列：第 2 段

## 唯一职责

唯一装配根。`createRuntime` 公开入口：校验公开选项、跟 Host 握手、绑定身份、把模块和 adapter 装进 Runtime。

## 不拥有

不拥有任何领域状态机。任何模块的 `core/` 不得反向 import 本模块。

## 可配与可换

- **槽（可换执行逻辑）：** 装配根本身不是槽。
- **可配（`config.<模块>`）：** 预设、姿态、规则、权限模式、按模块分组的 `config`。
- **不可配（硬边界）：** 硬边界名单 `HARD_BOUNDARIES` 不能当槽名传进来。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 装配根拆成了哪几步

`createRuntime` 现在 **2781 行**（1068–3849），整个文件 4263 行。下面这些命名步骤是从它里面抽出去的：

**握手前后两相**（判据 vs 装配，失败方式不同）
- `resolveJudgement`：姿态、权限模式、配置、规则。**全在碰 Host 之前算完**——非法组合要在握手之前失败，那样外部副作用是真的为零。
- `resolveAssemblyPhase`：护栏、按槽的回执、运行默认。要握手回执才算得出来（槽和 Host 能力求交）。

**各缝的装配**
- `assembleProtocols`：协议线合并。自带的盖掉同名内置，去重在**进注册表之前**做，覆盖看得见。
- `pendingStoreOn`：等待账落盘，含按 id 排队（并发 CAS 会互撞）。

**`collaboration` 那一槽的三半**（`startAgentRun` 331 → 176 行）
- `sessionControlSurface`：模型可见的会话编排面。每一个方法**只调用已有主人**。
- `subagentDispatcher`：派子任务。父亲的有效名单是**本 Run 真正开着的那些**，子任务权限跟它求交、只能更窄。
- `skillInvoker`：调技能。可用集由本 Run 开着的工具求交，接受前复验指纹。

这三半抽出来之后，`collaboration` 才有窄口——它现在是**真槽**（`slots.collaboration.impl` 收一份 `SessionControlSurface`）。

剩下的是接线 + 入口对象本身（`Runtime` 接口 544 行、66 个成员，大半是一行转发）。

**这仍然是一笔没还的债。** 「唯一装配根」解释得了它为什么是**一个**文件，解释不了 2781 行的单函数：按 [AGENTS.md §3.6](../../../../AGENTS.md) 的判据，「继续往里加就必须先读完全文」就是该拆。这一节以前写着「933 行……不是待拆的债」——那个数字是几轮抽取之前的，拿它当理由等于用旧账反对还债。真要还，就照上面那几步继续往外抽，别再往里加。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

## 旧实现做过什么（行为参考）

下面是 `composition` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **createRuntime。** 输入是 app、host、composition plan、模块 adapter、启动时限。先和 Host 握手，钉死 Runtime 身份，对时钟、租约、schema 迁移。
- **adapter 按模块挂上**，关机时按期限拆掉；超时或拆不干净要诚实说 shutdown incomplete。
- **策略槽，不是随便换内核。** strategy-registry 有固定槽：agent-loop-driver、context-pack-assembler、model-resolution、refinement、tool-scheduler 等，standard-preset 给默认装填。strategy-resolution 算出这次 run 用哪套，core-gate 卡住不许越过的硬边界。缺的槽记 unavailable / fallback，不静默换成别的内核。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
