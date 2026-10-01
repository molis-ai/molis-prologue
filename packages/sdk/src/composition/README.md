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

**2026-10-01：`createRuntime` 拆成了十三个具名装配相。** 它原来是 `runtime.ts` 里一个 **4642 行**的函数——约 1600 行装配语句，加一个 3000 行的 `Runtime` 对象字面量（其中 `startAgentRun` 一个成员 1800 行、捕获 61 个外层局部变量），几十个局部变量被闭包彼此捕获着。现在：

- `createRuntime`（`runtime.ts`，**18 行**）只把几相按顺序接起来；**顺序不能换**，第一相是整条链上唯一先碰 Host 的。
- 每一相是 `assemble-*.ts` 里的一个具名函数：`assembleOpening`（握手）、`assembleStorage` / `assembleCatalogs`、`assembleAudit` / `assembleHooksAndMcp` / `assembleModelSurfaces`、`assembleSubagents` / `assembleSessionState` / `assembleDeliveryAndWaits`、`assembleDomains`、`restoreDurableState`、`assembleToolDeps` / `assembleMutation`。读什么写在开头的解构里，产出什么写在返回类型里（`Pick<RuntimeScope, …>`）。握手和读回两相是异步的，其余各相是**同步调用**——装配的同步段和原来一样长，中间没有微任务能插进来；只在那两个 `await` 的边界多了一个微任务回合（那两处原本就刚从 `await` 回来，前面也没有排着别的）。
- 原来的局部变量收进 `runtime-scope.ts` 的 `RuntimeScope`：成员固定、有类型，各相按顺序往里放，`runtime`（句柄自己）最后才放进来。**它不是容器**——没有按名字解析，没有运行期查找；它就是原来那一屋子局部 `const`，被显式化了。三个原来是 `let` 的共享变量（`state`、`lastClock`、`nextId`）收成 `cells`，其余装配完就不再变。`runtime.ts` 里一条类型断言（`EveryNameAssembled`）保证每个 scope 成员都由某一相放进去。
- 句柄在 `runtime-handle.ts` 的 `buildRuntimeHandle`（348 行）；大成员搬到 `start-agent-run.ts`、`runtime-mcp.ts`、`runtime-resources.ts`、`runtime-lifecycle.ts`、`runtime-facades.ts`，各是一个读 `RuntimeScope` 的函数。
- **纯搬家，没有改行为。** 机械比对（以拆分前的 `runtime.ts` 为底本）：十三相的 128 条装配语句、59 个没搬的成员、18 个搬走的成员的函数体、10 个跟着搬的顶层助手，逐条相同；`createRuntime` 内部的 213 条注释一条不少。唯一的改动只有三类：`runtime` → `scope.runtime`（前向引用）、读 scope 名字改成开头解构、无类型标注的形参补 `Parameters<Runtime["…"]>[k]`。全量测试一条没多失败。
- `runtime.ts` 6663 → 1212 行，只剩类型、`CreateRuntimeInput`、`createRuntime`。

**`startAgentRun` 拆成了「编排 + 同步段 + Run 驱动」**（2026-10-01）。它整体搬出 `createRuntime` 之后是 `start-agent-run.ts` 里一个 **1877 行**的函数 `runtimeStartAgentRun`，仓库里最大的一个；现在是 **370 行**的编排（其中 65 行是 `scope` 参数的 `Pick` 清单）。做法分两步，每一步单独验证：

1. **先把会变的七样收成 `runCells`**（`agent-run-launch.ts` 的 `RunCells`）：`currentRunId`、`character`、`currentPrompt`、`requestRunCancel`、`flushRunProgress`、`emitToRun`、`remindedChecks`——它们原来是被内置执行器、`run`、子任务派出三个闭包共享着读写的局部 `let`。`rootRef`（只在准入那一段赋一次）和 `todoSeq`（只在待办那一个闭包里用）本来就不是共享的，没动。
2. **再分段，边界落在原来就有 `await` 的地方**：同步的几段各是一个具名函数，读 `scope`（Runtime 的）和 `launch`（这一次的，`AgentLaunch`：58 个成员、全有类型，每段把自己算出来的放回去）——`admitAgentStart`（准入，`agent-run-admission.ts`）、`freezeAgentRecipe` / `bindAgentTools`（冻配方 / 工具面，`agent-run-recipe.ts`）、`wireRunCollaborators`（控制面、待办、调用器、子任务写回和派出，`agent-run-collaborators.ts`）、`wireToolRunner`（这一轮谁来跑工具，`agent-run-tool-runner.ts`）、`driveAgentRun`（`session.startRun` 的回调函数体，即 Run 开跑之后那一段）与 `watchAgentRun`（终态收尾、父亲取消时孩子一起停，`agent-run-drive.ts`）。

**全部 10 个顶层 `await` 都留在编排里**——历史、固定文本资料、幂等提交、召回材料、已接受的注入、`prompt-submit` 钩子、打包、策略快照的两步、`startRun`。每个同步段是同步函数、里面没有顶层 `await`，所以拆开前后每一步的先后和微任务次数一样（把带 `await` 的段也搬走，每个函数边界都会多出一拍，这就是「边界落在原来就有 `await` 的地方」的理由）。上下文那一段（召回材料 → 策略快照，199 行）一半 `await` 一半同步，也留在编排里。

**纯搬家，没有改行为。** 以第 1 步之后的函数体为底本机械比对：122 处（每条语句、`startRun` 回调的每条语句、6 个原样保留的模块级助手……）逐条相同，顺序不变，顶层 `await` 数 10 → 10，注释 170 条一条不少（旧的文件头说明「没有再拆」已按新结构重写）；对比器用 7 处各自独立的注入改动验证过抓得到。唯一的改动：七格读写改成 `runCells.<名>`、读别的段的名字改成段开头的解构、`run` / `packed` 两个前向引用改成 `launch.<名>`（只在闭包里读，调用的时候它们早就有了）。全量测试没有多出失败。

`wireToolRunner` 仍有约 550 行，因为内置工具执行器那一处是一个长对象字面量——它在**列一份依赖清单**（系统工具闭集每一样要的外部件，各归各的主人），不是流程；拆开只会把一份清单撕成两半。`driveAgentRun`（约 380 行）是 Run 的函数体，主链本来就长。

下面这些命名步骤是更早从 `createRuntime` 里抽出去的（行数是当时量的，不是现在的）：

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

**系统工具执行器**（`system-tools.ts` 加 `system-tools-*.ts`，2026-10-01）
- `createSystemToolRunner` 原来是一个 1820 行的函数：330 行的内联入参类型、几个小闭包，加一个 47 个分支的 `switch`，分支之间几乎不共享东西（只捕获 9 个外层 helper）。现在 `system-tools.ts` 只剩分派——**每个名字一条明写的分支**，`system-tools-closed-set.test.ts` 守着闭集里不漏、也没有一个靠兜底。
- 函数体按族放在 `system-tools-{workspace,agent,collaboration,outward,surface}.ts`：工作区里的读写与命令 / Agent 自己回合里用的 / 派子任务、会话编排与任务板 / 往外够的（网页、媒体、MCP）/ 操作 App 界面。入参合同（`SystemToolInput`、两个模型可见的面）和每一族都要用的核对 / 读口 / 变更口在 `system-tools-context.ts`。
- **纯搬家，没有改行为**：36 个函数体逐行相同、47 个标签顺序不变，各族的状态（命令句柄表、前台命令次序）只活在它那一族里。

**目标裁判**（`objectiveJudge`，44 → 2 行调用）
- 循环每轮问一次「达成了没、是不是原地打转」。它自己记着上次量到几份回执——**有状态，而那点状态是它自己的事**，不该摊在装配根的躯干里。窄口只要它真碰的两样（`Pick<Session, "objective" | "noteObjective">`、`Pick<EvidenceLedger, "settle">`）。

剩下的是接线 + 入口对象本身（`Runtime` 接口 544 行、66 个成员，大半是一行转发）——2026-10-01 以后这部分在 `runtime-handle.ts`。

**债还了一部分，但 `createRuntime` 的行数没降。** 搬走 274 行的同时 Session 级装配又加进来约 270 行，所以那一刀之后这个数字从 2781 走到 2783。**行数不是进展的度量**——「会话怎么来、怎么找、怎么回到之前那一刻」现在有了自己的落点，这才是。

**此后又长了一千行**（2783 → 3805）：出图、搜索、说话听写、界面控制、以及对着别家 harness 补的那几个按钮，每一样都在这里加了一段接线。下面那张表里的行数是**那一次量的**，不是现在的——`startAgentRun` 现在是 1314 行（3804–5118）。结论没变（它长是因为主链长），但**再动这个文件之前该重新量一遍**，别照着一张旧表下判断。

**剩下最大的一块是 `startAgentRun`（那次量到 878 行，2985–3862；2026-10-01 已整体搬到 `start-agent-run.ts`，后来又拆成了编排 + 同步段，见上）**，当时的结论是它不是下一刀。下面是**当时**量每一段真正要传的东西：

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

**所以 `startAgentRun` 长，是因为主链本来就长**，不是因为它混了几件事：冻配方 → 装上下文 → 接工具 → 开跑 → 收尾，这是一条能画清的状态变化。能独立说清、依赖又少的段（`gatherMaterial`、`subagentDispatcher`、`visibleToolSpecs`、`sessionControlSurface`、`skillInvoker`、`sharedSystemToolDeps`、`objectiveJudge`）都已经抽走了。往下再抽要先证明它不是「把上下文传来传去」，别为了让这个数字变小而拆。**2026-10-01 证明了**：先把共享的九个（实际七个）局部变量收成显式状态，再把带 `await` 的几步留在编排里，同步的几段就能各自成函数，不必把上下文传来传去——它们读的是一个有类型的 `launch`，不是几十个位置参数。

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
