# agent

`ask-user` 返回的 `answeredBy` 标识派出方提供的资料和依据引用。它与答案同属工具数据，不代表人的指示或批准。

可信 App 可在 `startAgentRun` 返回后调用 `started.memory.expand({ references, signal? })`，把已授权 `explicit` 记忆排入下一模型边界。工具执行器只返回无正文回执，正文由 Runtime 私有待用集合进入原 history 和 compaction；工具名称不授予 `explicit` 许可。`queued` 不代表已发送，具体请求沿 `memory-context` 回执确认。初始与展开共用累计额度，摘要/删除不退款，终态后不再装入。

连续整理沿用 App 的 `compactAboveTokens`：首次按完整上下文触发，实际整理后按新增量再次触发，避免保护内容引起逐工具调用。窗口硬检查和 Provider 溢出不等待新增量；无新槽、持久状态或用户设置。

> 层：引擎层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/engines/agent/`](../../../../docs/product/requirements/engines/agent.md)
> 进入队列：第 9 段

## 唯一职责

单 Agent 怎么从开始跑到停：开始输入与冻结、执行模式、轮次编排、观察屏障、停止转向排队。

## 不拥有

不直接读文件、不持有密钥、不自己批准写入。真正执行在 `workspace/` 与 `effect-policy/`。

可替换循环（`agent-loop` 槽）在运行时只得到独立的四方法 `ModelNetworkPort`，仅允许 model 通道并校验本 Run 句柄归属；窄口不能携带完整 Host 对象。文件、命令、凭据与授权只能由原主人经既有链路处理。

原问题等待、持久答案、独立 Run 输入事件与取消/重启的消费合同见 [`effect-policy/README.md`](../effect-policy/README.md) 与 [等人](../../../../docs/product/requirements/kernel/effect-policy/pending.md)。该合同不把 UI 或第二套等待状态搬入模块。

## 可配与可换

`recipe.receiveInjections` 是装配根在模型边界交来已获准的子任务更新的窄口；原 Session/Run 先提交消费，再按 peer 数据进入历史，不能经有裁剪预算的提醒器提前确认。执行后端可替换，但不能伪造消费回执或把跨会话数据当成人的指令。

- **槽（可换执行逻辑）：** `agent-loop`——一轮怎么编排：轮次、观察屏障、停止转向；`guardrail`——**放不放行**这一段输入/输出（合同在 `core/guardrail.ts`）。
  - **可用性：** `agent-loop` ✅ 已建（`slots["agent-loop"].impl` 收一份 `AgentLoop`）；`guardrail` ✅ 已建（`slots.guardrail.impl` 收一组 `Guardrail`）。**SDK 不内置任何一条具体规则**——内置规则会变成产品判断，所以没挂就照实报 `unavailable`，而不是给一条「默认放行」的假护栏。**可选官方默认件**（`D-46`）只是机制：`createTermGuardrail({ name, terms, stages?, why?, timeoutMs? })`（`plugin/term-guardrail.ts`）——词由 App 给，文本与词都做 NFKC + `toLowerCase()` 后字面匹配（不收正则，没有回溯可炸），空白词跳过；绊线的 `why` 默认只报「第几条词」（按 App 给的数组原始下标），不含原文；`stages` 只核点名的那一头。NFKC + 小写不是完整的大小写折叠，也不去零宽字符——夹一个零宽字符就能绕过，要更强的判定 App 自己写一条 `Guardrail`。扫描是同步的，`timeoutMs` 拦不住一次已开始的长扫描，文本长度由调用方先截。入参分五组之后它才当得了合同——平铺二十个字段时读的人分不出哪几个是配方、哪几个是内部接线。完整槽位状态表见 [architecture.md §16.2](../../../../docs/product/architecture.md#162-插件槽形态与当前落地状态)。
- **可配（`config.<模块>`）：** `config.agent.maxTurns`（默认 20；用完且还需下一轮以 `AGENT_BUDGET_EXCEEDED` 收尾，话里说清用了几轮、怎么放宽）；`config.agent.sleep.maxMs`（一次自节奏休眠最长多久，默认 10 分钟；超了夹到上限，`sleep` 回 `{ untilMs, ms }`，`ms` 是实际睡多久）；`config.agent.todo = { maxItems, maxChars }`（待办清单默认 100 条 / 1000 字，超了截断并在工具结果里说清）；`config.tool.surface = { maxTextChars, maxPathChars }`（界面动作一次打字 / 路径的上限，默认不额外限制）。数值写坏的夹到至少一，不拒装配。`config.agent.repeatNotice = { consecutiveErrors, repeatedCalls, repeatedText }`（重复提醒阈值，默认 5 / 4 / 4，某类设 `Infinity` 即不提醒；到阈值只发非终态 `repeat-noticed` 并只给紧接着的那一次请求拼一句运行时事实（不进历史、不写工具名），**不停 Run**，见 [重复提醒](../../../../docs/product/requirements/engines/agent/circuit-breaker.md)）。模式只有两档：`read-only`（别名 `plan`，改文件与工具出网为零，命令只跑 `DEFAULT_DIAGNOSTIC_COMMANDS` 点名的只读那几条——`git status` / `git diff` / `git log` 这一类，工作区的 `prepareCommand` 也照同一把尺 `isNamedCommand` 拦；不收 `env`，`$` 结尾的只认整条，git 查看命令拒 `--output*` / `--ext-diff` / `--textconv` 并由 `readOnlyArgv` 补上 `--no-ext-diff --no-textconv`；有 `leave-plan` 出口）与 `build`。`readAgentMode` 认这两档和 `plan`（`read-only` 的别名）；退役的 `ask` / `debug` 和拼错的名字一样报 `AGENT_MODE_UNKNOWN`（零迁移）。问不问人归 `ApprovalPolicy`：要每件事都问，把 Runtime 的 `tier` 设成 `ask-all`。
- **不可配（硬边界）：** 冻结后的配方不可改；观察屏障不可绕。

判据见 [architecture.md §16.5](../../../../docs/product/architecture.md#165-每个模块开工前必答四问写入模块-readme可配与可换与短合同)。**换一个场景这个数会不会变？会变就该配。**

开场记忆由可信 App 在 `AgentStartInput.memory` 选择：`resident` 给具体范围、引用及可选版本，`task: true` 同时启用任务召回；常驻、点名和文本查询可组合，提供引用时默认不再搜索文本。`readMode` 选择点名和文本的读取意图，驻留独立复验。角色和 Run 的 `recall` 总开关仍是上限（不绑角色时与没写偏好的角色同一条：App 给了 `consumer` + `currentScene` 就读，永不写），`skip: true` 使本次自动开场零读取；显式回忆保持独立的旧入口。`filter: { namespace }` 是这一跑的范围单（一个值、`null` 或名单）：开场三条召回路与 `started.memory.expand` 都按它筛，名单外的常驻与点名引用静默拿不到（`pinned` 与 `filter` 可同给，点名读取按同一 namespace 名单与 `scopes` 过滤），空名单一条都不读；派出的孩子原样继承，续跑不给名单沿用派发时的、给了只能是子集（否则 `SUBAGENT_ESCALATION`）。所有来源共用完整包装 token 预算，最终派发按每条记忆原有的读取模式一次性核验当前授权。用户选择留在 App UI，自定义 pack/loop 不能绕过上述门；准备阶段取消沿既有 `startAgentRun` 合同，不以 Run 创建后的取消测试替代它。

## 指令归属

内置循环不替消费 App 设定本地代码检查人格或 `list/search/read` 等固定工具流程（文件工具只返回真实执行结果，不替调用方编排工具顺序）。
本次配方来自原 Context/Character/项目与 App 指令；工具可用性来自冻结名单和实际规格。
没有 Character 时仍可运行，但不暗加另一个角色。提示不是授权，Host、工具名单和审批继续强制执行。
运行中 `SessionObjective` 评判遵循 `park > stalled > continue > met` 优先级（见 [`session/README.md`](../session/README.md) 与 [目标](../../../../docs/product/requirements/kernel/session/objective.md)）。

## 循环怎么分的

`runAgentLoop` 过去是一个 1400 行的闭包：十几个会变的局部变量，被一千多行里的十几个闭包共同读写。现在按「一轮」的几个阶段分成并列文件，**阶段之间只传两样东西**：作用域 `scope`（这一跑的账、历史，和围绕它们的几条小规则）和这一轮自己的状态 `turnState`。

| 文件 | 管什么 |
|---|---|
| `loop-contract.ts` | 入参五组与 `AgentLoop` 窄口（`agent-loop` 槽的合同）。只有类型 |
| `loop.ts` | 逐轮的骨架：模型边界 → 让出 → 发出前的检查 → 调模型 → 读回复 → 收尾（没有工具调用）或跑工具。输入护栏和预算起点也在这里 |
| `loop-state.ts` | 会变的格子（`LoopState` 跨轮、`TurnState` 本轮）、作用域 `LoopScope`，和停机 / 前缀 / 可见 token 数 / 工具调用这几条小规则 |
| `loop-boundary.ts` | 模型边界：等暂停结束、认取消、一次吃掉排队的转向、落地中途换模型 |
| `loop-compaction.ts` | 压缩一次：旧段收成摘要，原子换上；没有摘要时丢掉旧内容（`createRelease`） |
| `segmented-compaction.ts` | 按事情分段压缩：照账找出还没写过的地方，同时写各段和「现在的情况」，换上写成的，超过上限时动最早的几段 |
| `release-history.ts` | 装满了收哪些、按什么顺序收。不调模型，同样的历史总是收成同样的样子 |
| `compact-stored.ts` | 停着的会话现在就整理：同一套规则，没有循环 |
| `loop-model-call.ts` | 准备本轮上下文，委托 Model 发送，处理工具流、中断与上下文溢出 |
| `loop-reply.ts` | 读回复（失败 / 打断 / 明文工具调用，同步）和没有工具调用时的收尾 |
| `loop-tools.ts` | 跑这一轮要调的那一批工具：按原序一条条交回结果、发事件、写历史 |
| `loop-concurrency.ts` | 流里提前开跑和流后补跑共用 Tool 的 `runsConcurrently`。每次调用只判定一次，预算不足时也保留判定。连续可并发的读按 `config.tool.maxParallel`（默认 4）执行。遇到屏障先交回前面的结果，再独占执行。结果按模型顺序交回，`tool-result.group` 标识并发段，与观察能否重新读取无关。 |

**每轮模型调用。** `callModel` 把当前目标、备选链和 Runtime 重试策略交给 [Model](../model/README.md)。同一目标的重试沿用同一份提示词、工具和记忆投影，每次派发前仍复核授权、来源与预算。换目标重建投影。首个非空回答帧或 Host 的派发事实才能确认已送达的输入。工具执行后的下一轮从序号 1 开始，临时备选不会改写主目标。控制面取消会唤醒退避并终止整条链。

**停机时的工具结果。** 模型响应收尾时，如果 Run 已因取消、撤权或需对账而停止，`stopIfHalted` 会为本轮每个待处理的 `tool-call` 发一条 `TOOL_INTERRUPTED`。这包括解析器在响应收完时才交出的最后一条。提前执行的读丢弃结果，排队中的调用不启动。仅有 `tool-generation` 进度的草稿不补结果。

**会变的东西为什么分成两个类型。** `LoopState` 跨轮（续写 / 重采样 / 纠正计数、当前目标、飞着的请求句柄、当前轮次……）；`TurnState` 每轮新开一份。流解析器的回调绑在**那一轮**的 `TurnState` 上——迟到的帧只会碰到它所属那一轮，碰不到已经开始的下一轮。轮次本身（`state.turn`）也是共享状态：续写和重采样不扣轮次，要从阶段里往回拨一格。

**一轮接着怎么走。** 每个阶段返回 `TurnStep`：`proceed`（往下一阶段）、`next`（这一轮到此为止，回循环头）、`end`（整次运行结束，终态已经写回控制面）。原来的 `return` / `continue` / `continue turns` 就是这三个值；语句本身一字未动。

**微任务。** 异步阶段的边界（发出前、调模型、收尾或跑工具）比原来多一个微任务回合——JS 里 `await` 一个 `async` 函数就是这样，没有办法在拆开之后保持不变；阶段内部、阶段里的每一个 `await` 都在原来的位置。可观察的后果只在「外部命令与另一条异步链在**同一个同步回调里**并发注入」时出现：两条链谁先到，可能差一个检查点。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

## 旧实现做过什么（行为参考）

下面是 `agent` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **Run 和 Turn。** agent-run 绑 session / operation：prepared → running，可 waiting-input / paused，终态 completed / failed / cancelled 或 reconciliation-required。Turn 是一圈「叫模型 → 收流 → 等工具 → 提交」，内部还有 activate-turn、settle-turn 节拍。公开命令 start / continue / steer / pause / resume / stop / retry。
- **副作用先记账再动手。** 读写文件、跑命令、调工具都先变成一条 effect：prepared → 可能 awaiting-approval → authorized → dispatching → 终态。Host 执行前要 dispatch-fence 把 effect 版本和输入哈希钉死；撤销或对不上就不能执行。
- **等人拍板。** pending 可以是文本、单选、确认，或「这个副作用能不能干」。用户可以允许、拒绝、改输入、或 later。批准和 effect 成对落下，不能只改一边。
- **跑完可以验证。** verification 是独立的过/不过/跳过/可修/预算耗尽，**不是 Agent 自己宣布成功**。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

## 同 Session 显式续聊

`startAgentRun` 显式选择会话历史时，由装配层从 Session 公开投影取已提交双方文本，按原角色加入同一循环；不让 App 拼接第二份聊天账、不重放历史工具。上一跑的步骤照它当时的写法送（见 [`context/README.md`](../context/README.md#历史工具数据合同)），下一跑第一次请求的前面因此和上一跑最后一次请求一个字节不差。**从下面这几样开始就不一样了，是有意的：** 只属于那一跑的开场资料（App 没给它起 `stays` 名字的那些）、没说 `stays` 的记忆、附件和每轮会变的指令（含 `params.dynamicSystem` 排在任务前面的那一段）不带走，排在它们后面的步骤因此也读不到缓存；技能正文、收回的输出换成一句说明；提醒只进当时那份观察，不进账。**仍按数据带的步骤：** 换了协议线或模型的；事件账说不出是哪次回复写的，包括从正文里提升出来的调用；调用和结果配不成对、次序不对的；编号在前面用过的；这一跑一个工具都不给的；对方要思考、而那一段不在手上的（重启过、看过的东西撤了、丢掉过；Messages 协议上只有想过的那几步算，App 开了 `params.reasoningReplay` 的端点上说不清就算）。**照原样送、但从那里开始和上一跑不一样的（签过名的思考从那里往后也就不带了）：** 被打断的半句（那一跑自己不再看它，下一跑看得到）。上下文包改动过历史时整段按它给的带。未选择仍维持独立 Run 起跑语义。

开场说过、说好留下的（`textResources[].stays`、`memory.stays`、运行时那一行任务板）由 `opening-told.ts` 管：账上记引用，下一跑重读后排回说它的地方，字没变就不再说。这一跑挂着的压缩拿不走，压过之后还在的由检查点按名字记着。中途收回的，这一跑从下一次请求起不带它、接着做：已经拼好还没发的那次由 `loop-model-call.ts` 作废重写。什么时候用见[分册](../../../../docs/product/requirements/kernel/context/pack.md)。

想过的跟着步骤一起带，只放内存：留着的那一份在 [`session/core/kept-thinking.ts`](../session/core/kept-thinking.ts)，能不能带、什么时候丢由 `thinking-carry.ts` 判，历史上的接上、拿掉、改用数据说在 `thinking.ts`。它走 `runAgentLoop` 的第三个参数，不在 `AgentLoopInput` 上，App 换的循环拿不到。规矩见[同目标原生响应续接](../../../../docs/product/requirements/kernel/model/protocol.md#同目标原生响应续接)。

本轮事件只记录新 prompt，历史不再次记作用户新说的话。

## 压缩原文与来源合同

本 Run 用户原话与已生效 steer 在同一份当前上下文中原序保留。Agent 维护历史来源与原子候选，Context 校验摘录，Runtime 提供真实 `ContextPack` 来源及窗口预算；不改 Provider 消息协议或执行账。失败/取消不提交。

Runtime 返回的 `control.steer(input)` 是异步接收回执：持久 Session 在原 Run 保存用户 prompt 后才成功，调用方应 await 后确认收到。下一模型边界依提交顺序消费，并发出 `steer-applied`；只表示加入上下文，不表示模型已遵循。收工前检查排队要求，失败和停止不复活旧 Run。`createRunControl` 未装接收 hook 时同步排队并返回已完成 Promise；用异步 hook 时，装配根先 `waitForSteers()`。

混合补充的 `original` 只允许可信 App 在 `source: "app"` 下声明 person 原文；控制面在接收前深快照并纳入同键身份，受装配的原件字符限额约束。它随持久回执保留，不加入 `TakenSteer` 或第二份模型消息；模型 `steer-subagent` 仍固定 `peer` 且不能附该字段。来源声明不替代当前权限。

输入回执：`steer` 收 App 的键、来源（人 / 应用 / 同伴）与针对的旧输入，返回 `{ steerId, replayed }`；编号由装配根铸、跨 Run 不重复，同键同内容只算一次、同键异内容冲突且不污染接收链。`withdrawSteer` 只在放进上下文之前有效（同步移出、账上一笔 `steer-withdrawn`），不抛错，回 `{ steerId, outcome }`：`withdrawn`（同一编号再撤也回它）、`already-applied`（已进上下文，要改口再发一条）、`not-found`（这一跑没有这一条还排着；跑已经结束时一律按读没读到回 `already-applied` / `not-found`，没读到的那几条在会话排队里，去会话那一层撤）。「读到」由循环在回复被留进历史的六处调 `noteReplyKept(callId)` 报（`steer-read`，`callId` 与那次调用的 `usage-recorded.callId` 相同，含目标未达成打回继续的那一次；收场不论是做完了、停下来等结果还是卡死到上限，都先把排着的话读完再报）；打断、失败、重采样与让出收工都不报——自定义循环不调它，补充就如实算「没读到」。应用与同伴的话以数据入模。没有新配置。

板工具（`forInputs`、`inputs`）与 `ask-user`（`about`）点名的输入编号经 `SystemToolInput.inputsRead` 核——只认控制面 `hasRead(steerId)` 为真的（这一跑被一次留下的回复读到过），换成 `{ session: 这一跑的会话, input }` 再交给任务图 / Pending，模型给不了别的会话；没读到整次 `AGENT_INPUT_NOT_READ`、零变化。SDK 不往模型上下文注入输入编号（原 `acknowledge-inputs` 机制已整体裁撤）。待办清单 `replace` 收模型给的 `id`，同一个 id 是同一条、状态保留，铸号避开已有的。

## 同 Run 原生响应历史

Agent 通过 Model 窄口保留当前 Run 完整原生响应，并仅向原协议、地址和模型续接。工具执行仍只走原 Tool/Effect 链；签名不发公开事件、不入便携事实历史。原生块按实际内容计入预算，与工具批次一并压缩或保留。跨 Run 沿 Session 事实投影。

上下文整理器可通过既有输入的 `reportUsage` 转交同 Runtime 已结算调用；父 Run 只记录归属与本轮预算，不重复记录 Runtime 总预算。无新增阈值或用户设置。

### Runs with or without a root

`Runtime.startAgentRun` takes an optional `rootRef` (113-7 `PS-08` / `OM-C01`; there is no `workspace` mode). With it the run has a local workspace and file and command tools work on that root through the Host path cage and the side-effect chain, exactly as before. Without it only the workspace file and command tools (`WORKSPACE_TOOL_NAMES`) are unavailable for that run: still in the closed set, never offered to the model, `TOOL_UNAVAILABLE` at the invoker gate, zero Host calls. Character, text resources, history, loop, control, budget, Session ledger, the Session pack, dynamic tools, `runTool`, tool grants, skills, MCP, sources, artifacts, subagents, interface control and waits are the same. Only what lives on a root is refused at start without one: a path grant (`grants.paths: ["."]`) and subagent workspaces (`subagents.workspaces` / `requireWorkspace` / `parentReads`). Workspace tools named in `agent.toolNames`, a Character, `grants.toolNames`, and skills that need one (`requiresCapabilities`) are filtered out with a `tool-names-ignored` diagnostic, never refused: they would grant nothing here. The start fingerprint records whether the run has a root (not which one: a directory re-authorized after a restart gets a new root id), so the same idempotency key with and without a root conflicts. A run's wait (`board-wait`, background wake) rests only on its own session, its ancestors and the subagents below it, and on steps of its own board; anything else answers `WAIT_CONDITION_INVALID` as if it did not exist. An explicit `agent.toolNames: []` is pure inference and needs no tool executor.

Loop defaults (113-7 `A-06`, `A-08`, `A-11`, `D-46`): an early compaction (`compactAboveTokens`) that fails no longer ends the run while what it has still fits the window: `compaction-failed` is emitted, the run goes on with the uncompacted history and tries again once another `compactAboveTokens` has come in; `context.continueWhenCompactionFails: false` restores the old "fail on the spot". A history that no longer fits the window, or an overflow the provider reports, does not end the run either: older content is taken out in place (`release-history.ts`, `compacted` with `withoutSummary`; see [compaction](../../../../docs/product/requirements/kernel/context/compaction.md)). What this run cannot do without being too big on its own, and a memory recheck or projection refresh that is denied before the compactor runs (the old history itself may no longer be sent, `C-09`) still fail. Running out of turns (`budget.maxTurns`, default `config.agent.maxTurns` = 20) fails with `AGENT_BUDGET_EXCEEDED`, saying how many turns were used and how to raise the limit. Resampling, continuation and overflow-compaction bounds stay fixed (they bound work that does not consume turns). A guardrail's default `timeoutMs` is now 30 s (`DEFAULT_GUARDRAIL_TIMEOUT_MS`, was 5 s); a rail that does not answer in time counts as failed, like one that throws, and follows `config.agent.guardrailOnError` (default `trip`; `allow` skips it and the next rail runs). Cancelling the run while a rail is still thinking ends the guardrail step at once (`runGuardrails` takes the run's `signal`) and the run ends `cancelled`, not tripped. A fixed text resource (`mount.textResources`) is bounded only by `config.resource.publish.maxBytes`: when the App declares a per-item untrusted cap (`config.context.maxUntrustedChars`; there is no default, and without one the whole text is one part with its plain origin), text longer than the cap enters the pack as consecutive required `source-hit` data parts (`resource:<id>@<rev>#<n>/<total>`, keeping each Unicode scalar intact, including at a one-unit cap) instead of being refused; the whole text is screened first (`inboundHoldSpans`) and a cut is moved before any suspicious phrase, when it fits. Otherwise the first affected part retains the original rule and only its own local excerpt; whether it fits is the window's call (it does not fit: `CONTEXT_BUDGET_EXCEEDED`, zero egress). The pack check after a replaced packer only requires each part's origin as required data, so a packer may chunk or summarise but may not drop a part or lift it to an instruction.

Start input and run control (113-7 `A-02`, `A-04`, `A-05`, `A-10`, `A-11`, `HP-03`): `idempotencyKey` is optional and takes any non-empty text, normalised by `agentStartKey` into one addressable segment (legal segments unchanged, anything else `h-` plus a 128-bit digest; `findAgentStart` normalises the same way); omitted, the run never touches the idempotency ledger (nothing to replay, nothing for `findAgentStart`) and its frozen recipe carries a random in-run identity. `mount` left out mounts nothing; `mount.sources` / `mount.artifacts` set to `"all"` mount every source (searchable at start: ready index, not revoked) or artifact registered on this Runtime, and the start fingerprint records `"all"` itself so a same-key retry replays the stored list; named lists are still intersected and widening is refused; a subagent always gets its parent run's frozen mount. A named Skill this run cannot use is filtered out with a `tool-names-ignored` diagnostic; a named guardrail that is not installed is `GUARDRAIL_NOT_FOUND`. An unnamed `mode` is `read-only` when the session's pack plans first, otherwise `build` on a writable frozen sandbox and `read-only` on a read-only one. `AgentRunGrants.paths` takes `"."` or any normalised relative subdirectory. `resume()` on a running run is a no-op. `hand-off` to the current character answers `unchanged: true` and emits nothing (its `drop` is still checked against the closed set but drops nothing; for a switch to a different character the loop applies the recorded filter at the next model boundary while retaining the original ledger). A model tool call runs only when its name was offered in that request (`toolSpecs()` ∪ `listedToolNames()`) and `isToolCallable` holds (`mayRunCall`, in `loop-tools.ts` and the early-start check); otherwise that one call gets a failed `tool-result` with `AGENT_TOOL_NOT_ALLOWED`, is not executed and not counted against tool budgets, and the rest of the batch runs. Todos: any non-empty id, several in progress, done / abandoned can be reopened. `fetch-page` takes `http://` too; both schemes go through the Host's web-channel address gate (loopback, private, link-local and metadata refused regardless of the Runtime-wide loopback flag; only hosts the App named in Host configuration get through, plaintext included: LAN hosts, or loopback hosts named with their port such as `127.0.0.1:8888`). `find-skills` ranks by matched-word count. The after-write check ignores extra keys and clamps its `timeoutMs` to `config.tool.maxTimeoutMs`. `start.credentialRef` is optional: without it the loop sends `authScheme: "none"`, which the Host accepts only for an App-allowed loopback or an App-named host (Tauri: loopback only) and refuses at prepare otherwise, with zero egress; a switched or fallback target without its own key reuses the start key only when its origin (scheme, host and port, not the model name) is the same as the start endpoint's; a different origin gets no key (C-02), so it works only as a keyless local model and is otherwise refused at prepare with a `MODEL_NETWORK_FAILED` that says the run's key is not sent there.

`dispatch-subagent` takes an optional `tools` list (113-7 `XC-P01`–`XC-P08`): omitted, the child keeps every tool this run is authorized for (system, plugin, pack, dynamic, MCP, deferred ones included) and its network allowance; named, it is narrowed to those; it is never wider than the parent. `network: { web: false }` turns a channel off for the child; nothing turns one on. `board-plan` / `board-revise` stay with the dispatcher, and a read-only fork also loses the `read`-declared tools that change state (`command-stop`, board writes, session create/fork, dispatch, steer, hand-off, leave-plan). `session-send` / `session-inject` reach only the session tree (one top-level session and every subagent below it) and sessions holding a step on the run's board; a handoff only the latter. Interface targets (`surface-*`) and background commands are shared along a run's lineage — the sessions that dispatched it, itself and the subagents below it (`SystemToolInput.lineage`, `background.find`) — and nowhere else. Subagent workspace ids may be letters and digits of any script.

墙钟在 Agent 执行入口冻结截止时间，覆盖在途请求、退避和控制等待，替换循环也不能绕过；费用未知且设置 maxCost 时禁止继续模型派出，未设置费用上限仍如实记未知。

Model switches accept a transient synchronous `beforeAccept` callback after asynchronous validation and before queuing the target. Rejection preserves an earlier accepted switch.

App 可通过 `AgentStartInput.memory.facts` 传入可信 `plugins` / `objectKinds` / `goals`，复用 `MemoryCallerContext` 的字段与有界校验。Run 在首个 await 前深快照并计入幂等指纹；模型查询不能改写，子任务只继承父冻结范围并继续服从自身角色，当前授权仍在使用前核验；恢复只沿既有配方回执。

## 可寻址 Memory 的压缩保留

`agent.memory.addressable` 为按 Run 冻结的 App 选择，默认 `false`。已验证的可寻址单源 Memory entry 保持不可信 `context-data` / `preserve=false`，但在 `string` / `excerpts` 压缩中保留原块，不进入摘要器任何输入分区；不新增 history 状态。`refresh` / `retire` 优先，失效整块退出，最终发送前门与失败/取消原子性不变。原 Memory 额度不退款，保留块每次继续占窗口；不足时先丢别的旧内容，仍不足才明确失败。用户是否启用归 App 界面，compactor 仍可换，身份同源与授权门不可配。

## KV-Cache、Two-Zone `system` 与请求观测

- **Two-Zone 缓存指纹与 `visibleTokens`**：内置循环的缓存指纹基于目标身份、Static `system` 前缀哈希（`prefixHash`）、工具面哈希（`toolsFingerprint`）、`compactionEpoch` 与阶梯微压缩切点（`microCompactionCutKey`），不含逐轮递增的 `history.length` 与 Dynamic `system`；`visibleTokens` 按微压缩后的 `sentHistory` 计量而非原始未压历史。
- **动态指令、附件锚点与静态工具面**：`AgentContextOptions.dynamicInstructions` 将易变指令放进 Dynamic `system` 区并保持 `trust: "instruction"`，`zone` 只在 `system` 消息上有意义：认不出的值按静态读，`user` / `assistant` 上带的一律忽略、不报错——Context 打包（`contextItem` / `assembleAgentContext`）、开跑入口（`session.startRun`）和协议线路（`systemZoneOf`）同一口径，那段话仍是原来的角色和来源，不会被搬进 system 块；开场原始 `user` 任务标记 `attachHere: true`（含全量压缩后保留任务），使 `start.attachments` 不漂移至后续数据块、`tool_result` 或 steer；`recipe.defaultIncludeUsage` 在每轮按实际命中 target 的协议能力决定是否下发 `includeUsage`。
- **请求观测边界**：`ModelRequestObserved` 在结算时提供脱敏标量观测字段（`ttftMs`、`durationMs`、`httpStatus`、`prefixHash`、`toolsHash`、`promptIncludesCache`）；若在 `executeModelNetwork` 尚未真正调用 `host.executeModelNetwork` 前（如读取时钟等待期间）关闭边界，状态准确报 `not-dispatched` 而非 `dispatched-or-unknown`。

当次日期取 Host 墙钟。App 可传 `context: { timeZone: "America/Los_Angeles" }`，子代理沿用。缺省取运行环境时区，无法解析时标明 UTC。日期只进动态区，与静态指令隔开。

请求观察者通常获得发往 Host 的副本。含私有续接的工具轮改报 `bodyRedacted: true`，body 仅含省略原因和原始字节数。记忆计量和公开文本只看便携正文与工具事实。换目标后不再使用先前目标的原生续接，重开同理。

系统工具 read 仅在显式窗口中标出原行号。edit 仍只接受精确原文，失败时可提示区分显示标记，不自动改写或重试。

系统工具可以在原观察预算内分页读取已授权长文本和查找字面命中位置。分页只交数据，模型不能用资源编号扩展当前角色的工具权限或工作区。

组合执行通过真实步骤上报读回所需的工具身份，回执展示文字不作为权限来源。

压缩原样保留人的话、附件锚点、固定资料和结局不明的批次，做完的写入、命令和失败各留一行。按窗口和 token 计数决定尾部，旧工作快照可替换。控制面停止和进入对账会撤销在途摘要，旧前缀不改。

可选 beforeCompaction 只在正常 Run 有写权且声明调用场景时执行，停止、撤权与超时不接收迟到结果。没有跨任务原件不提炼。

同前缀摘要沿原工具清单和对话投影构建。目标、密钥引用、授权、取消、窗口、用量都经现有主人；不把线路前缀交给摘要插件。

成功压缩在替换历史前交给 Session 持久化。消费方选 history: "session" 才允许回灌，同一授权范围、真实历史、原始工具回合和失败证据是硬边界。压缩器仅返回材料。

### 在哪一轮接收输入

在跑的 Agent 用 `control.steer({ text, key, mode: "next-boundary" })` 等下个模型边界，也可指定 `"interrupt"` 立即中断当前生成。同键重送返回原回执，不再次打断。旧 `interrupt: boolean` 与 mode 表达同一选择，若同时给出须相符。实际应用后在下次请求前清除目标停滞次数，撤回、等待与中止不会虚构消费。只给后面的运行用 `session.queueInput({ text, key })`，App 开跑时用 `queued` 指定要带的输入。两条路径共用原文、身份和已读回执。

### 运行内接管后的可见材料

内置循环在下一次模型请求或压缩前按成功接管回执过滤历史。`reasoning` 移除原生推理和私有续传块，`tool-results` 去除工具调用及其回执和资源引用，`reminders` 去除引擎追加的提醒，保留观察本身。不能分离来源的旧压缩摘要或私有上下文不能跨越相应过滤。原始用户指示与 Session 事件仍保留。失败和交给自己都不消费过滤条件。自定义 agent-loop 可通过 `recipe.takeHistoryFilter?.()` 取得这轮交接选项，`filterHistory` 从 `@prologue/sdk` 导入。

接管完成即结束原角色的调用批次。自定义循环须检查 recipe.handoffPending，并在下一模型边界消费 takeHistoryFilter。脚本与技能的嵌套步骤共用这一约束，不给旧批次新身份。提升的 XML / JSON 以工具调用入账，工作历史只保留相邻的普通文字，原始 text-delta 仍可查。

Skill 行内调用只将已授权材料送入本轮对应工具结果，权限与窗口在实际派发前复核。详见[调用](../../../../docs/product/requirements/modules/skill/invoke.md)。

Agent 在下一模型边界取走 switchModel 才切换，验证和排队使用同一份不可变输入。这一刻更新后续派发所继承的主模型。临时回落和还在排队的切换不改变派发所用的主目标。显式切换没有另给凭据时，仍遵循同源继承，异源不带原凭据。子任务的候选再按当前账户、角色、参数与能力求交。

派出的子任务与直接创建的根任务使用同一份冻住的沙箱上限。工作区在执行时再与实际授权根求交，选择 build 模式不会扩大只读授权。

按次授权包装保持原操作账的按需审阅能力，发布后及提交前复核授权仍在，工作区计划和执行方式随同一次 Run 使用。

目标检查随 Agent 这一跑起止。Agent 收集关联步骤、已完成写入与命令、插话和等待的只读事实，调用 App 验证器，复核当前代次和权限，再将判定交给 Session 有条件地提交。任务图观察与回执仍由原主人持有。没有目标就不订阅图或派发记录。关闭或替换目标后，旧验证结果不提交。

派发与接续的角色、工具、记忆、根目录授权、上下文继承由 Agent 在 subagent-policy 和 subagent-workspaces 统一处理。App 从父任务允许的范围选角色、工具与工作区。继续或续授目录仍绑定原子任务和上次 Run。任务格、准入认领和最终回报归编排，派发与续跑共用该回报合同。

#### 保存与执行写后检查

`checkAfterWriteCommand(command, limits?)` 是静态判定。成功为 `{ ok: true, command }`，含规范相对目录、独立参数列表和有效毫秒数。拒绝为 `{ ok: false, reason }`。`limits` 接收已生效的 `maxTimeoutMs` 和 `commandTimeoutMs`，分别对应工具上限与工作区缺省。它不读取文件、探测 PATH、授予权限或运行命令。实际检查仍须通过当前授权、命令审查和 Host。遇到静态拒绝、失败或取消，已发生的文件写入仍保留。

每次 `startAgentRun({ resolveCheck, ... })` 拿到一份应用回调。`resolveCheck({ path, rootRef, session, run, operationKey, writeCallId, signal })` 返回 `CheckCommand` 或 `{ unchecked: string }`。`path` 来自写入回执，`rootRef` 是此次写入所在的授权根。脚本直接调用时可缺 Session、Run、写工具调用编号。解析超时沿用 `config.tool.quickTimeoutMs`，实际命令使用保存时同一套静态判断和本轮有效限额。未装配时零调用。应用可按根选规则，子任务继承回调并使用子任务自己的身份和权限。重新开跑或手动接续子任务时重新提供。

执行在本次写工具返回前结束。审批键保留 `isAfterWriteCheckOperationKey`，回执键保留 `afterWriteCheckReceiptKey(writeCallId)`，有调用编号时经 `onCommandReceipt` 送出。应用不能借此要求扩权。原输入的策略与审批不影响后一条命令的独立判断。取消和解析超时后不启动命令。没有检查或检查失败不会撤销已经落盘的文件。

#### 一次回复之后的检查

要看整个项目的命令（类型检查、测试）用 `startAgentRun({ resolveBatchChecks, ... })`。模型这一次回复里的工具全部跑完后问一次，`resolveBatchChecks({ changes, commands, rootRef, session, run, keyOf, receiptKeyOf, signal })` 返回按次序跑的一组 `CheckCommand`，或 `{ unchecked: string }`。空表什么都不跑，也不告诉模型。它和 `resolveCheck` 互不影响，可以只给一个，也可以都给。

- `changes` 来自写入回执，每个文件一条，留最后一次写的 `digest`。`commands` 是这次回复里跑完的前台命令条数；它们改了哪些文件 SDK 不知道，由 App 判断。只读的回复不问。检查自己改的文件（格式化）不算改动，不引出下一次检查。
- 几条命令依次跑，前一条改的文件后一条看得到。一条被静态判定拒绝、没批或跑失败，只影响那一条。
- 结果合成一份，跟在最后一条工具结果后面交回模型，按 `config.tool.observation` 截断；每条命令的完整输出在它自己的回执里，键是 `receiptKeyOf(index)`。
- 每条都走普通命令的审查和策略，键是 `keyOf(index)`，`isAfterWriteCheckOperationKey` 认得出。它不对应某一次写入，所以「预先同意某一项写后检查」的匹配对它不生效，要按普通命令授权。
- 这一跑停下、或有结果不明的改动要对账时不问。检查自己的结果丢了，这一跑停在对账，后面的检查不跑。
- 子任务继承这份回调，按它自己的每次回复问。重新开跑或接续子任务时重新提供。

`CheckCommand.stdin` 整段写进命令的标准输入后关闭，两种检查都能用。它写在审查里，换了内容就是另一笔；常驻的命令规则不看它。

模型问卷只读取题型适用的字段。App 关闭 `config.tool.allowModelTextLimit` 后，即使模型强传 `maxLength` 也不设置文本上限。有效的题型、引用范围和其他答案约束照常执行，等待与恢复继续通过 Pending。

模型的 `board-plan`、`board-revise` 新增步骤省略失败策略时，进板前用 `block-for-human`。直接 API 和 `board-open` 的要求不变。显式的无效策略仍然失败。

费用上限使用 Model 已结算的最终回执，与明细和回放相同。没有费用上限时可继续，设置上限后未知、混币、已达上限都在下一次派出前停止。无有效数字或币种的上限在开跑时拒绝。

每次派出失败也按实际目标提交用量，之后才决定是否重试、换目标或压缩。重试复核两本账，预算耗尽由 Model 返回失败终态，Agent 优先处理已有的取消或对账要求。

明确的上下文溢出且未收到回答字节时，Agent 可压缩一次并重采样同一轮。是否收到回答由 Model 在收帧时记录。即使 `inspectModelNetwork` 失败，仍可压缩。收到过回答字节就不能靠压缩重发。

同币种已结费用按十进制累加，避免小数相加偏小导致抵达上限后多发。

模型工具在发出前复核本次预算，接收父调用取消，费用计入同一 Run。agent-loop 装配时可收到本次 Run 的预算，直接使用内置循环时由入口创建。

脚本与配方的付费工具归到外层工具调用，不共享内层执行重放键。最后派出前按 Run 和 Runtime 复核，超时待核期间继续遵守显式开支约束。

派出检查不可用时，只有已经通过最后授权的请求才按可能派出计入用量。Host 明确未派出不记，检查失败本身不产生重试许可。

开跑时只有开发者指令跳过入站筛查。保留的命中项用 inbound-flagged 交给 App，context:序号 从 0 对应本次 pack.items，路径与片段不进事件。项目说明仍需独立的 projectTrusted 授权。

按 Run 的实际 windowTokens 推导一次外来正文上限。挂载文本按同一个上限分段不删内容，跨会话信件材料截断后仍可按 ContextItem.envelope 回读。

开场召回与运行中主动展开同用冻结的 maxUntrustedChars，先构造带引用的条目再由记忆总预算选择，进入上下文时分别通知截断。不会在记忆库中截短原文。

记忆展开与开场使用同一出处投影。App 选择 modelOrigin 为 label 时只把 memory 标签给模型。

工作快照按实际请求窗口和缩短条件校验。只在 App 设置 config.context.compaction.maxSummaryBytes 时附加 UTF-8 包装预算，压缩器请求与恢复同用该声明。

跨 Run 命令在后台登记完成后才交付。若登记失败，按已返回的句柄立即请求停止，不把未交付的命令留在后台。

压缩来源保留合法引用，App 或场景可声明 config.context.compaction.maxOriginChars，按 UTF-16 码元计。超出时整条省略来源标签，原材料不动。0 隐去所有标签，Infinity 清除长度限制。绝对路径、越根、伪造标签始终不能进入来源。分支与工作快照用同一来源规则。

落盘分别记录生成摘要和逐字摘录，保存经过过滤的摘录来源，不存临时分隔符。重开以新分隔符包装为数据，按实际模型可见字节累计。恢复失败或新预算不允许时舍弃全部投影及其覆盖进度，按原对话构建。公开 historyFromTurns 只收原会话轮次，覆盖进度仅供运行时使用。

AgentLoopInput 不下发可直接改写检查点的写口。循环由装配选择，压缩算法由 context-compaction 替换，快照提交由调用链持有。需要自定义工作快照请注入压缩器。

createSameModelCompactor 的冷请求没有独立默认字数、块数或尝试次数。可选 maxInputChars 按系统文字、换行和用户材料合计 UTF-16 码元。Agent 同时交入真实窗口计量，复用前缀仍由父请求核账。超出预算或 Provider 报明确窗口溢出则按完整码点逐段送入，保留来源和前次工作快照。已成功部分不因后续溢出重跑。连分隔符、前次快照和一个码点也放不下时保留原文并报告失败。分块可能发生多次收费调用，每次都应服从调用方的预算与取消。

CompactionModelSessions.create 接受可选 beforeSingleDispatch。Runtime 的临时会话在每次明确的 Session.startRun 派出前经同一 Host 复核，可返回同步检查函数，拒绝不出站。不持久化回调，不替代 Agent 的授权链。官方冷热摘要都在实际派出时重新核对源材料，外部会话适配器也应在出站前执行该检查。

context-pack 可投影当前模型所读历史，不接收或写入持久化覆盖位置和未包装的摘要。只有保留历史顺序、内容、来源与生命周期的视图可继续更新原检查点。改写或精简历史只影响本次 Run。Session 仍是唯一持久化主人。

冷摘要借用临时 Session 时，派发前同样受发起 Run 的动态授权、未确认费用和预算约束。授权复核也覆盖模型返回后到摘要生效前。取消、撤权不能追加新请求或覆盖旧检查点。

模型可见的 Skill 预载与查找共用本轮名单和授权根，预载的仓库元数据按低信任材料装入。Skill 的实时授权绑定覆盖派发和后续压缩。find-skills 未指定 limit 时可取完整可见目录。提醒只写可见的应用内声明。

一次 Run 只有一本工具预算。外层调用和脚本、配方中每次实际申请工具在派发前各记一次，只有显式 maxToolCalls 会因次数阻断。

`SystemToolInput.fetchPage(url, timeoutMs?, signal?)` 收本次工具有效期限和合并取消信号，原仅接收 URL 的实现可以继续使用，由适配器负责终止实际 IO。

挂载检索保留实际入包的来源引用，协议发送与摘要沿同一条 Run 有效性检查复核。交给自定义打包器的原始命中都算其输入。来源失效后不重试、不切换模型，依赖这些资料的摘要不跨 Run 复用。

`FrozenStart.mountedSourceRefs` 是实际选中来源的精确登记引用，未选择时可省略。子任务与开始键重发按引用过滤失效项，不将同名重建视为原授权。App 传入的 `mount.sources` 仍为名称或 `"all"`。

`await-commands` 和 `board-wait` 的 match 接受合法 JS 正则。等待按工具调用和调用方指定的期限结算，实际输出判定归编排。表达式长度或量词形式不决定能否等待。

await-subagents 区分历史回报与当前未知写。系统执行器等待和读取原文时接受取消，取消不转成对子任务的操作。交接后父任务仍按确切的子 Run 所在会话读取，旧回报不会变成新会话的输出。

等待接续与已确认写入在下一次模型输入边界作为宿主材料领取。关闭提醒不影响这两类事实。工具正文退为按需读取的引用时保留提示及清理位置。

普通生成实际携带材料时，收到首个非空帧即确认接续和被动命令退出，无帧时依实际派发回执。仅准备、给摘要器、换掉整条观察或没有下一轮均不代替派发。派发确认随当前历史存活，不进协议或持久化。

App 或场景包通过 config.agent.reply 调整每次 Run 的空回复额外尝试次数 maxResamples（有限，默认 2）与单次回答有效续写次数 maxContinuations（默认 8，Infinity 取消单独的续写次数限制）。0 表示该项不再发起额外请求。持续空回复按 MODEL_OUTPUT_TRUNCATED 失败，既有用量与正文保留。session-stop 是否放行始终由 Hook 决定，未放行仍占用原轮次。这几种情况下运行时说给模型的那一句，和重复提醒一样，说在哪就留在哪（事件 `runtime-said`），这一跑后面的请求和下一跑的历史里都在原处，后来的话排在它后面。它不钉住、不交给摘要器，压缩盖过它时拿走。

开场查询 taskText 保留全文，省略时读取本轮开场消息。明确的 budgetChars、budgetTokens 可为零，不指定时由读取策略与当前上下文计算。不对点名条数、空间个数或查询长度另设业务上限。停用 recall 不会因为给了标签而开启读取。

board-wait 将模型给出的 checker 原样作为 App 声明的 id，参数校验和只读授权仍由编排模块执行。
