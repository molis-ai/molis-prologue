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

`createRuntime` 现在 **3805 行**（1388–5193），整个文件 5645 行。下面这些命名步骤是从它里面抽出去的：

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

**App 手上的会话那一族**（`session-surface.ts`，230 → 23 行调用）
- `sessionSurface`：建、找、翻、回退、导入。判据和 `surfaces.ts` 一样——不闭包捕获装配根的任何局部，十来样全靠参数拿。搬得动是因为那 230 行里**有行为**（列表要接着往下翻到凑够一页、墓碑的不列、回退先动盘再记账），不只是接线；留在装配根那边只剩「谁接给了它」。
- 场景包装在这一层：`create({ pack, executors })`，以及原 Session 的 `open(ref, { pack, executors })`。执行器按 Session 持有，Run 开始冻结；显式重新绑定只影响下一次 Run，兼容包复用共享目录登记。见 [消费合同](../../../../docs/slices/session-pack-bindings.md) 和 [`scenario-pack/README.md`](../scenario-pack/README.md)。

**目标裁判**（`objectiveJudge`，44 → 2 行调用）
- 循环每轮问一次「达成了没、是不是原地打转」。它自己记着上次量到几份回执——**有状态，而那点状态是它自己的事**，不该摊在装配根的躯干里。窄口只要它真碰的两样（`Pick<Session, "objective" | "noteObjective">`、`Pick<EvidenceLedger, "settle">`）。

剩下的是接线 + 入口对象本身（`Runtime` 接口 544 行、66 个成员，大半是一行转发）。

**债还了一部分，但 `createRuntime` 的行数没降。** 搬走 274 行的同时 Session 级装配又加进来约 270 行，所以那一刀之后这个数字从 2781 走到 2783。**行数不是进展的度量**——「会话怎么来、怎么找、怎么回到之前那一刻」现在有了自己的落点，这才是。

**此后又长了一千行**（2783 → 3805）：出图、搜索、说话听写、界面控制、以及对着别家 harness 补的那几个按钮，每一样都在这里加了一段接线。下面那张表里的行数是**那一次量的**，不是现在的——`startAgentRun` 现在是 1314 行（3804–5118）。结论没变（它长是因为主链长），但**再动这个文件之前该重新量一遍**，别照着一张旧表下判断。

**剩下最大的一块是 `startAgentRun`（878 行，2985–3862）**，它不是下一刀。量过每一段真正要传的东西之后：

| 段 | 行 | 得当参数传的 |
|---|---|---|
| 目标裁判 | 44 | 2 ✅ 已抽 |
| 冻这一轮的配方 | 77 | 4 |
| 模式 ∩ 档位 | 83 | 6 |
| 装上下文 | 80 | 7 |
| 收尾 | 77 | 10 |
| 系统工具接线 | 209 | 13 |

对照已经抽干净的 `sharedSystemToolDeps`：它只要 **2** 个（`rootRef`、`mutator`），Runtime 级的域靠闭包拿。那才是能抽的形状。

那 209 行接线要 13 个 Run 级字段外加 21 个 Runtime 级的域——按 [AGENTS.md §3.6](../../../../AGENTS.md)「**不该拆**：拆开后必须把整个上下文传来传去才能干活」，给这堆依赖起个名字（`RuntimeDomains` 之类）并不改变它就是整个装配根。

**所以 `startAgentRun` 长，是因为主链本来就长**，不是因为它混了几件事：冻配方 → 装上下文 → 接工具 → 开跑 → 收尾，这是一条能画清的状态变化。能独立说清、依赖又少的段（`gatherMaterial`、`subagentDispatcher`、`visibleToolSpecs`、`sessionControlSurface`、`skillInvoker`、`sharedSystemToolDeps`、`objectiveJudge`）都已经抽走了。往下再抽要先证明它不是「把上下文传来传去」，别为了让这个数字变小而拆。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

## 旧实现做过什么（行为参考）

下面是 `composition` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **createRuntime。** 输入是 app、host、composition plan、模块 adapter、启动时限。先和 Host 握手，钉死 Runtime 身份，对时钟、租约、schema 迁移。
- **adapter 按模块挂上**，关机时按期限拆掉；超时或拆不干净要诚实说 shutdown incomplete。
- **策略槽，不是随便换内核。** strategy-registry 有固定槽：agent-loop-driver、context-pack-assembler、model-resolution、refinement、tool-scheduler 等，standard-preset 给默认装填。strategy-resolution 算出这次 run 用哪套，core-gate 卡住不许越过的硬边界。缺的槽记 unavailable / fallback，不静默换成别的内核。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。


Skill 调用从普通工具的当前可见集合取得父权限，包含当前 Session/App 贡献工具，并跟随角色接管收紧；不另建工具目录。见 [消费修复合同](../../../../docs/slices/skill-contributed-tools.md)。


## 子任务独立目录接入合同

本 Run 显式冻结可分配的已授权子目录，模型只能选择标识；同一根不并发交给两个孩子。受信应用在子执行前接上真实 Run 的观察与审批，不能替换执行链。目录来源随原父子关系恢复，未知副作用不重放。详见 [消费合同](../../../../docs/slices/subagent-workspaces.md)。

## 续聊执行事实装配

显式会话续聊消费 Session 的有序事实投影，经 Context 数据来源与预算进入同一 Agent opening。旧聚合文字不重复加入，新 Run 只记新 prompt，历史工具不重派。见 [消费修复合同](../../../../docs/slices/session-tool-history.md)。

固定资料消费补充（2026-09-16）：按 [资料合同](../../../../docs/slices/agent-text-materials.md) 的线路修复，Context负责数据条目的显式JSON来源包装及预算，composition两个入模入口复用同一表示；原pack正文不变，资料不能伪装成裸用户授权。

## 命令回执消费

失败检查的既有诊断提醒读取同一 EvidenceLedger，区分非零、超时、取消与未知退出码，并附有界双流数据。输出标为不可信数据、转义提醒定界符；长度由既有 reminder 配置控制。诊断不把超时改成成功，也不替代原持久回执。

内置 run-command 的真实回执通过窄回调交给装配根，先存原 Resource 再发原 Session 事件；没有另建执行账。取消/超时与正常返回等待同一保存 Promise，资源发布失败不能导致命令自动重跑。
