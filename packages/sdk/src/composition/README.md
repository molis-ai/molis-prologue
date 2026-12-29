# composition

原生应用可组合 `createNativeModelHost` 和 `model-only`。运行时把本实例的可选图片领取接口传给 `appResources`。未装配时领取失败，普通文字请求照常运行。

`Runtime.answerAndContinue` 的 `fromParent` 由可信 App 传入。装配根在原问题提交前同步核对同板父子步骤的当前执行者和代次，App 同步核对材料授权。在线和停放恢复共用原 Pending，答复来源随原记录保存。

离线取证句柄（`openNodeRecoveryInspection` / `openNodeRecoveryMaintenance`）已删除（113-7 `HP-32`）：中断的会话删除用同一 Runtime 的 `sessions.purge(preview)` 按原决定重试续完，记忆删除用 `memory.purge` 同 `operationId` 重试确认。

> 层：内核层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/kernel/runtime/`](../../../../docs/product/requirements/kernel/runtime.md)
> 进入队列：第 2 段

## 唯一职责

唯一装配根。`createRuntime` 公开入口：校验公开选项、跟 Host 握手、绑定身份、把模块和 adapter 装进 Runtime。

## 不拥有

不拥有任何领域状态机。任何模块的 `core/` 不得反向 import 本模块。

## 可配与可换

可信子输入与继续沿原 Session 输入/Runtime 幂等/投递主人；精确父子、预期 Run、SDK 签发的任务代次及未知结果不重放是硬边界。无新槽或阈值；App 提供已授权用户输入及请求键，终端用户交互仍归 App。

- **槽（可换执行逻辑）：** 装配根本身不是槽。
- **可配（`config.<模块>`）：** 预设、姿态、规则、权限模式、按模块分组的 `config`。
- **运行中替换记忆配置。** App 调 `runtime.replaceMemoryConfig(config)`，传入和 `createRuntime` 的 `config.memory` 一样的完整数据。装配根在 `assembleMemory` 里先取快照、解析并编译，成功才换掉这一层，失败抛 `RUNTIME_OPTIONS_INVALID` 并保留原配置。重新取 `runtime.memory`、`runtime.memoryCandidates` 或调用 `runtime.bindMemory(context)` 即用新策略，仍共用原来的写主人。显式本机授权未指定上下文时，默认场景随新分类重算。已有 Session 再开 Run 也按 App 显式配置 › 场景包 › 模块默认求解，已开跑的 Run 保留原策略。
- **不可配（硬边界）：** 硬边界名单 `HARD_BOUNDARIES` 不能当槽名传进来。

判据见 [architecture.md §16.5](../../../../docs/product/architecture.md#165-每个模块开工前必答四问写入模块-readme可配与可换与短合同)。**换一个场景这个数会不会变？会变就该配。**

## 装配与调用链

子任务按父 Run 启动时冻结的场景包和动态工具绑定。无包也是快照，父会话运行中首次挂包只影响之后启动的新 Run。

`createRuntime` 依次执行握手、存储与目录、审计和外部协议、子任务与 Session、领域能力、恢复、工具与变更面，最后发布 Runtime 句柄。每一步的入参只包含已经装好的字段，返回类型列出本步产出；TypeScript 从阶段交集推导下一步，不用完整 `RuntimeScope` 强转冒充就绪。

`RuntimeScope` 是装配根内部的具名接线事实，不提供运行期按名字找服务的入口。共享可变格子单列在 `cells`。需要回调 Runtime 的接线只得到延迟读口；句柄发布前调用会明确报 `RUNTIME_NOT_READY`。

| 文件族 | 完整职责 |
|---|---|
| `assemble-*.ts` | 对应阶段的接线；领域规则仍由所属模块拥有 |
| `runtime-handle.ts`、`runtime-*.ts` | 公开句柄及其用例编排，只调用已装配的领域窄口 |
| `start-agent-run.ts` | 准入 → 冻配方 → 装上下文 → 接协作者与工具 → Session 开跑 → 观察收尾 |
| `agent-run-*.ts` | 上述具名阶段；只消费各自所需的 `Pick`，共享变动集中在 `RunCells` |
| `agent-network-boundary.ts` | 本 Run 的四方法网络能力、句柄归属与终态关闭；不暴露完整 Host |
| `session-injection.ts` | Delivery 接受 → Session 幂等收信 → Delivery 完成，允许部分提交后补交 |
| `subagent-writeback.ts` | 子任务每次尝试的结果与用户干预通知交原 Delivery、Session；按原 Run/InputRef 去重 |
| `system-tools-*.ts` | 按真实工具族分派到已有主人；`system-tools.ts` 保持显式闭集 |
| `surfaces.ts`、`session-surface.ts` | 会话编排、子任务派出、技能与 App 的 Session 用例 |

一次 Agent 开跑的阶段也由实际返回值逐步构造。`run`、`packed` 只通过有就绪检查的延迟读口在回调里访问；可变的角色、提示与事件出口有明确初值或首次赋值检查。后端选择在开跑时冻结，循环只得到窄口。取消、墙钟到期和终态都会关闭本轮网络，迟到的帧和继续派出不能重新打开 Run。

工具装配保留一份显式依赖清单，目标裁判、待办、技能调用和子任务都有各自的状态主人；不把清单再切成转发层。EffectChain 的准备、策略、审批、执行、回执保持同一状态机，TaskBoard 的依赖与任务转换保持同一任务主人。行数用于发现热点，是否拆分以独立职责和生命周期为准。

稳定规则以各模块 Contract 和 [`docs/product/architecture.md`](../../../../docs/product/architecture.md) 为准。

装配根在握手前复制 App 传入的 `defaults.retry`。内置 Agent 直接使用解析后的策略。单次 Run 显式配置重试或提供非空备选链时使用同一策略和随机源，其他单次 Run 沿用单发。每次选择由 [Model](../model/README.md) 执行。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

## 旧实现做过什么（行为参考）

下面是 `composition` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **createRuntime。** 输入是 app、host、composition plan、模块 adapter、启动时限。先和 Host 握手，钉死 Runtime 身份，对时钟、租约、schema 迁移。
- **adapter 按模块挂上**，关机时按期限拆掉；超时或拆不干净要诚实说 shutdown incomplete。
- **策略槽，不是随便换内核。** strategy-registry 有固定槽：agent-loop-driver、context-pack-assembler、model-resolution、refinement、tool-scheduler 等，standard-preset 给默认装填。strategy-resolution 算出这次 run 用哪套，core-gate 卡住不许越过的硬边界。缺的槽记 unavailable / fallback，不静默换成别的内核。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。


Skill 调用从普通工具的当前可见集合取得父权限，包含当前 Session/App 贡献工具，并跟随角色接管收紧；不另建工具目录。


## 子任务独立目录接入合同

本 Run 显式冻结可分配的已授权子目录，模型只能选择标识；同一根不并发交给两个会写的孩子（只读可共享）。受信应用在子执行前接上真实 Run 的观察与审批，不能替换执行链。目录来源随原父子关系恢复，未知副作用不重放。

## 续聊执行事实装配

显式会话续聊消费 Session 的有序事实投影，经 Context 数据来源与预算进入同一 Agent opening。旧聚合文字不重复加入，新 Run 只记新 prompt，历史工具不重派。

固定资料消费：Context 负责数据条目的显式 JSON 来源包装及预算，`composition` 两个入模入口复用同一表示；原 pack 正文不变，资料不能伪装成裸用户授权。

## 命令回执消费

命令没做成，它自己的结果说退出码和输出，不另附提醒。只有调用先超时、结果里没有那条命令写过什么时，下一个模型边界另说一句：读同一 EvidenceLedger 的回执，附有界双流数据，标为不可信数据，长度由 reminder 配置控制；它和后台命令的结束一样进事件账，下一跑在原处读到同样的字。它不把超时改成成功，也不替代原持久回执。

内置 run-command 的真实回执通过窄回调交给装配根，先存原 Resource 再发原 Session 事件；没有另建执行账。取消/超时与正常返回等待同一保存 Promise，资源发布失败不能导致命令自动重跑。

## 有根与没有根的 Agent 运行

`startAgentRun` 只有一个可选的 `rootRef`（113-7 `PS-08` / `OM-C01`，没有 `workspace` 模式）。准入（`agent-run-admission.ts`）只核：给了根就得是这台 Runtime 上可用的授权根（否则 `ROOT_NOT_FOUND`）；没有根时路径授权（`grants.paths`）和子任务目录（`subagents.workspaces` / `requireWorkspace` / `parentReads`）这两样本来落在根上的东西照实拒（`AGENT_START_INVALID`）。开始输入、Character 或授权（`grants.toolNames`）点到的工作区工具、需要它们的 Skill（`requiresCapabilities`）不拒：和工具名单同一条宽容规则，滤掉照常开跑，记 `tool-names-ignored` 开发期诊断（授了也什么都不放）。开始指纹总记上有没有根（不记哪一个：重开后同一目录重新授权会换根 id），同一个幂等键有根没根各开一次就冲突。没有根的跑由 `applyRootReadiness`（`system-tool-readiness.ts`）把工作区文件 / 命令那几样（`WORKSPACE_TOOL_NAMES`）在这一跑的闭集里标不可用：不进模型名单，调用器门口报 `TOOL_UNAVAILABLE`，交不到任何执行器（含 Runtime 级执行器）手上，一次 Host 调用都没有。其余——会话包与动态工具、四级执行器让位（`runTool` → Runtime → 包 → 内置）、工具授权、技能、MCP、资料与资产、子任务、界面控制、`board-wait` 与后台叫醒——和有根时同一条路。显式 `toolNames: []` 是纯推理，不需要工具执行器槽。

`board-wait` 和自动等后台子任务的唤醒默认持续等待。Run 正常让出后等待继续，Run 被显式停止时由登记表取消其仍开着的等待。

`board-wait` 仍须绑定当前持有节点的顶层 Run；未绑定时隐藏并拒绝执行。**一次 Run 的等待（`by: "agent"`，含后台叫醒）只能落在自己会话、它的上级与它派出的全部子任务的东西上**（`WaitSources.related`，由 `assemble-orchestration.ts` 按子任务登记表算），以及自己那块板上的步骤；别的会话的后台命令、请求、问题、别的板上别人持有的步骤一律按「不存在」报 `WAIT_CONDITION_INVALID`，登记时就拒、一次都不看。App 自己调 `runtime.waits.arm` 不受此限。外部检查器的只读复核、持久化、取消与接续归现有编排主人，不授予工作目录或 shell 能力。

子任务装配在 `core/subagent-dispatch.ts` 连接原登记、启动屏障和取消；终态订阅、回报和交还在 `subagent-completion.ts`。任务图放置规则通过 orchestration 的窄口调用，装配不持有第二份任务图。

停放子问题的答案交付与原子任务终态投影同步，恢复补做不自启 Run；只读取原终态，迟到恢复不得覆盖新尝试。

`Runtime.subagents.continue` 的返回值包含该次新 Run 已冻结的 `policy`，与 `startAgentRun` 相同；消费 App 用此原引用标记审批来源，并可经 `loadPolicySnapshot(policy.ref.id)` 读回。它不改变权限，也不采用父 Run 的策略。

续跑沿用派出时的窗口设置：派出那一刻的窗口、压缩线、保留比例、微压缩和时区随 `envelope.context` 登记落盘，`continue` 不给 `context` 就按它跑，重启后也一样。`context` 里给了哪一项就换哪一项；换了 `windowTokens`，原来那条压缩线不跟着来（线是照旧窗口画的）。摘要器、写后检查和项目信任、说明文字是 App 当下的东西，不自动沿用：续跑要有，就再给一次 `compactor`、`resolveCheck` 和 `context`。项目信任只能沿用派出时有的：派到另一个授权根上的子任务当时没有，续跑要它就以 `SUBAGENT_ESCALATION` 拒绝，所以别照搬父任务那份 `context`。没给摘要器、槽里也没装时，放不下的历史仍以 `CONTEXT_BUDGET_EXCEEDED` 拒绝开跑，不发请求。

子开场保留唯一 user 委派原文；SDK 板操作协议独立 system（子代理 `heldStepNote` 落入 Dynamic `system` 区），不混入模型生成的标题。Context 将 system 作为 developer 必需项，Run 开场和出网同取 prompt-submit 后输入；显式续聊（`history: "session"`）从历史中不重放旧 Run 的 system 协议、Session 账仍只记录本轮新 `user`，但保留本轮调用方传入的 Static/Dynamic `system` 进入 `packContext` 以维持跨轮 KV-Cache 前缀一致。

## 装配边界（`dynamicInstructions`、`includeUsage` 与 `cacheSafeFork`）

- **有根没根都一样的 `dynamicInstructions`**：`context.dynamicInstructions` 不论这一跑有没有 `rootRef` 都进入 Dynamic `system` 区（保留 `trust: "instruction"`）。
- **按目标协议解析 `config.model.includeUsage`**：单次 Run 通过 `modelDefaultsFor` 按协议能力下发；Agent 循环在每次目标请求前按当前命中的 target 协议判定，支持跨协议 fallback 与中途 `switchModel` 而不误发或漏发。
- **`cacheSafeFork` 跨续跑锁定**：以 `cacheSafeFork: true` 派出的只读子代理会持久化派生权限信封（`envelope`：`mode: "plan"`、`sandbox: "read-only"`、出网跟父亲）与只读工具上界（候选按系统工具、目录 / MCP 工具及会话工具的 `effectKind` 只留 `read` 的），`Runtime.subagents.continue` 继续该子代理时按同一持久化 `envelope` 收窄、不得在续跑中提权放宽；只读分叉继承父级经 `prompt-submit` 钩子后的冻结静态 `system` 消息以共享 KV-Cache 前缀。
- **一跑里的装配杂项（113-7 R4-13）**：
  - 换了 `agent-loop` 槽的循环也能带记忆（`OM-C02`）：开 Run 时不再因「记忆 + 自定义循环」拒跑，召回的记忆照样以数据进它拿到的配方。
  - `await-subagents` 分页读孩子的完整回报（`OM-C09`）：同一个终态尝试在这一跑里只回放一次，之后的页直接读已取出的那段；`reportOffset` 读过结尾回空页（`reportComplete: true`），负数仍拒。
  - 权限快照：同一指纹本进程只落一次盘，之后零读零写；临时会话的快照不落盘、本进程里 `loadPolicySnapshot` 照样取得回。**已知性能边界**：首字前其余几次串行写与 `onSteer` 逐次刷盘及内部 8 KiB 块/合并阈值暂未合并，见 [`docs/slices/requirement-order.md`](../../../../docs/slices/requirement-order.md)「性能取舍」。
  - 子代理结果未知（`OM-C15`）：只把那个孩子标成 `reconcile-required`，父 Run 照常跑完；孩子收场那一刻子树里有未知写时，它的回报另带 `reconcileRequired`（快照，自己的收场原因照旧），同一会话的下一次开跑照常（写停住，见下一条），什么都不自动重做。
  - 一笔未知，整棵树停写（113-7 H1，`effect-tree-pause.ts`）：一棵会话树（按树根认：那条会话、它的祖先、祖先派出的其他孩子，以及树里的模型经 `session-create` / `session-fork` 建出来的会话——它们挂在建它的会话底下，边由 `orchestration/core/session-tree.ts` 记、和子任务登记同一个存储、重启读回，装配根把两种边合成 `sessionTreeEdges` 交给停写、投递作用域与模型的会话面，113-7 R5；App 自己建 / 直接分叉的会话各是一棵树的根）里有一笔结果未知的写（派出去了、没有结果；明确失败、执行前被拒的不算；只认效果链上真正结果未知的那几笔（`reconcile-required`，重启时按 Host 派出栅栏重新分类），而且不认读（`read` 种类的一笔效果链本来就收成 `failed`、不进对账，这里再按种类滤一道兜底）；一个崩掉、没有回报却也没有未知写的孩子不让树停）时，树里每条会话的改写类调用（`read` 之外）与新派出（含模型的 `session-fork`：从这棵树里分叉、或分叉这棵树里的会话，113-7 R5）都停在门口，报 `EFFECT_PAUSED_FOR_RECONCILE`：执行器零调用、不吃工具次数、不把 Run 推进失败或对账态，重复撞上只得到常规的重复提醒；读、提问、会话之间的投递（`session-send` 的回信 / 通知 / 请求与 `session-inject`：只写进投递队列，不是外部写；只认内置执行器答的、`local_write` 那一档的这两样——App 另登记的更严同名工具或 App 自己的执行器答它时算外部写，照停）与给人的最后一段话照常。出现时往树里每一条正在跑的 Run 发 `effect-unknown`（`effectRef`、`session`、`rootSession`、`effectKind`、`summary`）；没有 Run 在跑时没人收到它，App 按 `effects.readRecovery()` 看。人批完、派出之前再查一次，那时树已停写的那一笔撤成 `cancelled`、什么都不派。说给模型的话只带工具名（或动作类别）与副作用档，不带参数或命令行。App 经 `runtime.effects.reconcile` 收口之后同一跑里当场恢复，不重启、不重派；别的会话树不受影响。收成已完成之后（人确认、Host 回执或晚到的结果），树里正在跑的 Run 在下一次工具结果后面读到一句确定性提醒「已经做完，别再做」（只进给模型的那一份、不落账，落盘出错不会弄失败那一跑）。同键重派仍回原孩子。权威的那一道在效果链派出前（写链里、落 `dispatching` 之前，`createEffectChain({ dispatchHold })`）：钩子跑得慢、等人批、排队等文件租约之后才派的那一笔，都在那里撤成 `cancelled`、Host 那边一行都不开；工具调用器门口那一道只是提前停（不进执行器、不吃次数）。停写只管这一棵会话树：同一张任务图上、却不在这棵树里的会话（图上的同伴）不停，停着的会话照样能给它们发信（方案 A 的范围）。树里有未知写时同一会话照常开跑（113-7 R5，原来开跑这一刻报 `EFFECT_RECONCILE_REQUIRED`）：新的一跑读、提问、回答照常，改写与新派出同样停在上面那两道门；一条没人派出的会话自成一棵树，它自己留下的未知写同样只停它的写、不挡它的下一次开跑。人在这条会话里还能问「刚才到底怎么了」。孩子并发 / 深度上限属 Runtime 级治理，按 `App › 模块默认` 生效（场景包中的同名字段在装配时由 `stripRuntimeOnlyFromPack` 剥离）。
  - 坏行隔离，不整机拒跑（113-7 R4-10，`S-02` / `E-04` / `OM-C17` / `OM-C18`）：重启读回时单条读不出的 Run 记录、效果 / 等待记录、会话树的边各自跳过，记一条 `stored-row-skipped`（`runtime.ledgerFailures`），Runtime 照常打开。读不出的 Run 记录按「没结束」算（孩子与板上的尝试按被截断收，`listOpenWork` 单独列出；信封整个读不出的按盘上编号 `<会话>.<跑>` 对上板上的尝试与子任务行），`inspectRecovery` 把它单列在 `unreadable`，没有拦截时 `recoverRun` 墓碑掉它；子任务登记表一行自己坏了也单独跳过、不装回，这时每一笔未知写算进每一棵树、没有已知父边的会话按孩子挂沙箱天花板，App 经 `runtime.subagents.unreadable()` / `clearUnreadable(record)` 收口（任何一笔未知写所在会话的树根说不清时拒、先对账——丢了记录的孩子底下孙子的未知写也算；源级错误照旧让建 Runtime 失败）；读不出、可能是未知写的效果记录（`effects.unreadableRecords()`，`unknownOutcome`）按未知写停它所在的会话树（说不出归属的停每一棵），子任务投影与板上的尝试按有未知写收，`listOpenWork` 把它列进 `effect`，App 经 `effects.clearUnreadable(ref, proof)` 收口（审计记 `effect-reconciled`）；整本效果账读不出时每一棵树都停写；正文读不了是存储的事时按整本读不出算；钥匙解不开先在同一次里重读，仍解不开而别的正文解开了是单条坏行，一条都没解开时整本按读不出、这几条照样带编号列出并带 `whole: true`（可能是健康记录，先修钥匙 / 重启，确认是真坏再清），清掉它们整本当场放行；运行期 `readRecovery` 一时读不通的那一条若在这台 Runtime 手里活着，不改判，`clearUnreadable` 对活着的记录照实拒（`STORAGE_CONFLICT`），按「人确认已经发生」清掉时给那棵树里正在跑的 Run 留一句别再做一遍。挂在哪儿说不清的会话（`unplaced`）两头都算：停写时它自己那棵树也算进每一笔未知写。开跑不再因效果账读不全报 `EFFECT_RECONCILE_REQUIRED`（读、提问、回答照常，改写与新派出停在那两道门）。会话树一行读不出时那条会话（读不出是哪条时为全部）记为 `unplaced`，它的未知写算进每一棵树（停写与 `unknownWritesCheck`；作用域不认它）；清除会话时逐行读、坏行不拦清除，清完按盘上此刻的样子复位 `unplaced`。子任务投影里，整本效果账读不出、说不出归属的坏行、会话树整张读不出时有未知写，每个孩子都投影成 `reconcile-required`（和板上那一道一致）。停放那道题读不出时那一跑不再按停放挡着。`recoverRun` 的查看 / 收口只被本会话（或说不出归属的效果）坏行与整类读不出挡住，收口复用查看那一次读到的账，只有真取消 / 收口了什么才再看一次。孩子历史在恢复时有界地一起读（同时最多 8 条），按原顺序登记；几本账的读回仍一本接一本。
  - 批准时核原 Review（`OM-C16`）：每次只查元数据，整份按块读通只在本进程第一次，读通的引用记下不再重读；读不通的照旧拒批准。模型寄出的每一种信（含 `inject` / `status` / `cancel-request`）先过同一棵会话树或经任务板够得着那一关（`boardsReach`，App 的板规则 `boardAccess`，T4），回信只回原发件人（C-11）；过了才把本进程还没打开、但盘上在（没清除）的收件会话认下，投递没成就撤回，不必先 `open()`；别的应用的、打错的、已清除的照旧收不到。事件一来复查等待：没有在等的就不查，一阵事件只排一次。
  - 开跑带排队输入：Session 只带走此刻还排着的那几条并在驱动器开跑前交回（`onCarried`），开场按真正带走的那几条打；途中被撤回的那一句不进模型、不算读到，开跑也不再失败。
  - 取消一跑（含撤权停跑）时，正在执行的那一下工具的 `abort` 立刻响，`signal` 也一起交给执行器——App 的 `runTool` 不必等到期限才知道；停不停归执行器，终态之后交回的结果照旧进不了 Run；内置 `run-command` 这样停下记 `cancelled`，不记 `timed-out`。
  - 后台钩子（`D-52`）挂了、超时了或说了 `deny`，Runtime 内置总线记一条 `hook-detached-failed` 进 `ledgerFailures` 与 audit sink / exporter（只有钩子 id、触发点和结果码），同一种按第 1、2、4、8……次抽样记（新的 `seq` 与数字 `count`），业务结果不变。
- **子代理默认承接（113-7 `XC-P01`～`XC-P08`）**：Agent `subagent-policy.ts` 的 `childEnvelope` 以父亲这一跑授权的全部工具（`splitSpecs().all`：系统、插件、场景包、动态、MCP，含延后的）为上界；请求不点名就全拿，点名只收窄。`subagent-dispatch.ts` 再把父亲冻住的资料与资产挂载（固定文本资料不带）、技能 / MCP / 护栏名单、执行器覆盖（`runTool`）与受信授权（`grants`：工具以孩子那份为限，路径授权只在同一个根上）交给孩子；同一个根的孩子（含普通子代理）承接 `projectTrusted` / `homeInstructions` / `nestedRules`。场景包与动态工具无论父亲有没有根都绑到孩子会话上。`board-plan` / `board-revise` 留在派发者手里；只读分叉再去掉标了 `read` 却会改状态的几样（停命令、写板、建会话 / 分叉、派子任务、转向、接管、离开计划）。孩子的记忆配方显式定下并记进登记（`envelope.memory`）：带角色的孩子父亲读且角色读才读；不带角色的孩子是助理分身（113-7 `A-04`），父亲读就读，配方照抄父亲那份（场景、格子、点名、事实、预算），永不写。续跑（`subagent-continuation.ts`）落在孩子原来那一步上：先 `boards.resume` 把那一步交回孩子（新一代），再像任何绑板的跑一样开尝试、绑定，板上的开始键带上代次（`<key>#g<代次>`，同键再续仍是新尝试）；起跑被拒或这一跑没报完，经与派出共用的 `handBackStep` 交还派出方，登记表随之记下那一步的新位置（`recordAuthority`），终态等交还落定后才落（113-7 G2）。续跑可以为新一跑重设预算与挂载；记忆不给就照派出时那份、给了只能收窄（孩子不写记忆）；工具 / 出网 / 模式 / 沙箱 / 问题种类仍只收窄；续租目录不再因根标了受信而拒。

## 装配：资源 / MCP / 探活 / 配置（113-7 R4-09）

- **数值配置一律夹紧、记开发期诊断，不拒装配（`OM-C13`）。** `config.tool.maxTimeoutMs` / `quickTimeoutMs` 写坏（不是数、不到 1、带小数）按下层的值或取整，原来抛裸 `RangeError`；`skill.maxSummaryChars`、`session.maxInputOriginalChars`、`memory.maxRevisionsPerEntry`、`source.*` 写坏的夹到至少 1（并发夹到 64）；原来后两项拒装配。夹过的每一项都记一条 `ledgerFailures` 的 `tool-timeout-clamped`（沿用这一个出口，不开新的 `AuditKind`）。`askUserReferenceKinds` 列了而题型名单里没有 `reference` 时自动补上，题型名单重复的去重。
- **问卷上界进 `config.tool.questionnaire`**：逐项覆写，缺省 `QUESTIONNAIRE_LIMITS`，装配根把解析好的那一份交给副作用链（开问卷、收答案）、`ask-user` 和开跑时 `agent.askUserReferenceKinds` 的核对（同一份上界）；读回旧的不按当前上界拒（上界调低之后，以前存下的照样读回）。**只读 App / Runtime 这一层**：问卷存储与工具都是 Runtime 级的，场景包 `config` 里写的这一项在 `configWith` 里剥掉、不生效。
- **`config.source` 真的交给资料源注册表**（原来配了不生效）；`ingestSourceFrom` 递归（列一层读一层，满了同时停列）、整份读、长文件 `chunkText` 切块、按 `maxParallelReads` 有界并发（`OM-C12`）；`.git` 无条件不进；单份读不了计进 `skipped`，根不可用 / 取消 / 关停照实抛、不建更少的一版；读取不记「看过」（`observe: false`）。
- **探活可取消、可限时**：`probeModel({ signal?, timeoutMs? })`，取消就取消那一次网络调用、抛 `CANCELLED`。
- Skill 按声明的凭据名查询 Host 当前元数据，Runtime 不缓存名字。空声明无枚举开销。
- **资源与 MCP**：`parseDocument` 单次读 + 嗅探、未知类型的类文本按 UTF-8 读（`OM-C12`，详见 [resource](../resource/README.md)）；MCP 首调可分页、只有 uri 消失才报错、提示按快照复用、收工具的超时跟 `config.tool.maxTimeoutMs`（`OM-C10`，详见 [mcp](../mcp/README.md)）。
- **探活（`OM-C11`）**：只带协议认的旋钮、等多久跟 `config.model.timeoutMs`，请求体 / 鉴权 / 额外头由协议 adapter 给。场景包里认不出的技能早已记进 `missingSkills` 跳过、包照常启用；「Runtime 级带分派的执行器」不在这一刀。


派出子代理复用当前 Run 的授权检查，跨过启动钩子、准备与 App 准入时重新核对。板主人在开尝试的写序列内复核代次。失败时仅派出方收束已开的尝试并归还位置。关机时不再接纳派发或接续，已开跑的子任务在取消后仍用内部时钟归还自己持有的那一代节点。

createRuntime 按 id 固定 objectiveVerifiers。只读回执、授权的任务板快照和取消信号在装配处接入。校验结果和停滞规则归 Session，板范围由应用声明，没有内置业务校验器。

### 回答后接续

`runtime.answerAndContinue({ session, run, pending, answer, assertCurrent })` 只处理属于这个会话和运行的文字题、问卷。原执行者还在就原地交付。停放题要带 `sessions.inspectRecovery` 返回的 `expectedVersion`。仅回答时返回 `queued`，主动指定 `resume: { start, agent, ... }` 时沿 `startAgentRun` 开新跑。`start` 省略 messages，历史与唯一这条排队答案作为开场。新授权、根、工具和模型由 App 提供。`assertCurrent` 是同步权限复核，交付和重新开跑均要通过。

题的精确引用是重送身份。重试不再交第二次，已经携带或撤回不再开跑。新跑被拒时保留已接收的答案，用回执里的 inputId 查询 `session.locateInput`。若关机打断交卷与排队之间的步骤，`inspectRecovery` 从同一等待账补做。审批和未知写仍走原来的审批和对账。原 `pendings.answer`、`sessions.answerInterrupted` 仍可分别使用。

### 会话交接

App 的单一交接入口协调空闲检查、会话与可选任务格及已结束子代理，复用 scoped Host 批量提交。运行前 App 更新新会话授权，不继承旧临时能力。 归属与原子性不可配置，Host 仍可替换，App 选择是否移交任务格，用户交接和删除的决定归 App。

`handoffSession` 在可信 App 逐项提供 `acknowledgeUnknown` 时，复核源子树，授权后在事务外尽力查询派出状态，同批比较原 Effect 的版本。清单格式错误报 `SESSION_INPUT_INVALID`。遗漏、变化、原 Effect 未加载和未决审批仍按忙碌处理。交接、重放与恢复都沿前驱关系延续停写，未知写入和对账权留在原链。

Session 恢复将当前会话交给操作账与问题账。时钟仍由 Runtime 提供，索引、到期、坏行和写版本由原主人管理。

App 可选 `config.workspace.retainAllowedReviews`，只影响免审批补丁与命令的审阅快照留存，工作区和操作账仍拥有内容与准备顺序。

应用投递由装配根提供当前 Host 时钟、Session 权限与可达关系，投递模块处理确认及原件补交。保持 `runtime.acceptInjection` 为接收者的审批入口。

`resolveCheck` 与 `resolveBatchChecks` 随 Agent 开跑参数快照交给系统工具，随本次派发传给子 Run。规则选择交应用，命令审查和结果归原工作区与 Agent 链，装配根不解析工具结果。

供价函数和 token 总预算仅由 Runtime 的 config.model 装配给同一本用量账。场景包不覆盖价格和总上限。

装配根按冻结输入为每个 Agent Run 建立独立预算，模型循环和内置付费工具共享一份，在 Host 派出前复核并归集实际用量。

App 的模块配置在 createRuntime 第一次异步操作前取得独立声明快照。带包会话仍按包再叠同一份 App 声明，计价函数保留注入实例。调整后续 Runtime 可继续复用或修改原入参。

工作快照按实际请求窗口和缩短条件校验。只在 App 设置 config.context.compaction.maxSummaryBytes 时附加 UTF-8 包装预算，压缩器请求与恢复同用该声明。

压缩来源保留合法引用，App 或场景可声明 config.context.compaction.maxOriginChars，按 UTF-16 码元计。超出时整条省略来源标签，原材料不动。0 隐去所有标签，Infinity 清除长度限制。绝对路径、越根、伪造标签始终不能进入来源。分支与工作快照用同一来源规则。

CompactionModelSessions.create 接受可选 beforeSingleDispatch。Runtime 的临时会话在每次明确的 Session.startRun 派出前经同一 Host 复核，可返回同步检查函数，拒绝不出站。不持久化回调，不替代 Agent 的授权链。官方冷热摘要都在实际派出时重新核对源材料，外部会话适配器也应在出站前执行该检查。

context-pack 可投影当前模型所读历史，不接收或写入持久化覆盖位置和未包装的摘要。只有保留历史顺序、内容、来源与生命周期的视图可继续更新原检查点。改写或精简历史只影响本次 Run。Session 仍是唯一持久化主人。

启动并行读取独立存储种类，资源恢复后再读产物。调度在启动期间保持暂停，依赖方恢复完成后才读等待并核实原条件。并行工作全部结束后才让启动失败返回。
