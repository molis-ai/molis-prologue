# session

停放问题的答复按原问题编号交接一次。派出方的补充沿用 `peer` 来源，本人作答沿用 `person`，交接和重启均保留来源。

注入回执与待消费队列由 Session 同一次提交写入；队列消费后仍保留 envelope/beforeRun 回执，重试和重开都回原回执。开始预检或记录失败时保留注入。准备开跑串入同一写链，跨实例竞争消费在派模型前失败，不重复入模。回放等待本 Run 正在进行的终态提交，提交失败由原失败口报告；回放只读已提交事实，失败码保持原合同。

> 层：内核层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/kernel/session/`](../../../../docs/product/requirements/kernel/session.md)
> 进入队列：第 3 段

## 唯一职责

一次连续交互的范围，以及范围内的 Run：状态、尝试、事件顺序与游标、终态、对账分类、分支与导出。

## 不拥有

不发模型请求、不执行工具。Agent 和 Function 请求开始/继续/取消，但不能自己另记一份终态。

Run 启动将端点形状交给 Model 的同一预检窄口，避免与目录登记不一致；预检不替代 Host 网络授权。

原问题等待、持久答案、独立 Run 输入事件与取消/重启的消费合同见 [`effect-policy/README.md`](../effect-policy/README.md) 与 [等人](../../../../docs/product/requirements/kernel/effect-policy/pending.md)。该合同不把 UI 或第二套等待状态搬入模块。

## 可配与可换

`collectRun` 从原 Run 的已提交事件收集有界文本、模型、用量回执与模型的工具调用（`toolCalls`，参数原样；单次调用声明 `start.tools` 时就是它的结构化答案），保留原终态与引用；调用方提供取消/截止 signal、正文与事件数量上限及可选观察器。调用方取消只取消原 Run；超限只停止这次收集、返回截到上限的 `{ text, truncated: true }`，原 Run 照常跑到自己的终态，在那之前调用方的 signal 仍能取消它。不产生第二执行或自动重试。同步回放与实时订阅使用同样清理语义。

- **槽（可换执行逻辑）：** 无。这个模块没有第二家 App 一定要换的执行逻辑。
- **可配（`config.<模块>`）：** `config.session.branchSummaryChars`（默认保留全文，显式选择才按码点截断。生成摘要同时遵守 App 声明的工作快照字节预算）、列表分页；`config.session.maxEntries` / `maxEntryBytes`（默认不淘汰条目、不按字节拒收。App 设定后才按条数先进先出、单条超字节拒）；`config.session.maxObjectiveChars` / `maxObjectiveConditions`（目标预览长度、条件超数拒，默认预览 500 码点，条件数由 App 选择）。这几个上限在用到时夹到合法范围：至少 1、取整，`Infinity` 即不设上限，不是数字的回落到模块默认。目标命令条件的 `argvPrefix: true` 是 App 自选的宽松证据：前缀匹配可能被一次范围更窄的运行满足（例如 `["test"]` 认 `test --grep one`），需要整套通过时不要开。单次 `startRun` 接受按协议感知的 `modelParamDefaults`（`includeUsage` 仅对声明支持该能力的协议生效，不误伤跨协议调用）。
- **不可配（硬边界）：** 导出脱敏正则；事件顺序与游标；单次 Run 的 `singleShotCacheFingerprint` 对齐 Two-Zone 合同——存在 Static `system` 时按 Static `system` 键控缓存前缀（忽略 Dynamic `system` 与尾部用户轮），无 Static `system` 时对全部消息（含仅 Dynamic `system` 块）求哈希，确保仅 Dynamic `system` 变化时正常触发缓存失效。
- **清除：** 原预览、永久结束屏障及无正文回执不可配置，也不增加插件槽。App 固定原决定并选择重试时机；业务删除确认与进度展示归 App。Session 不替 App 清理其业务记录。

判据见 [architecture.md §16.5](../../../../docs/product/architecture.md#165-每个模块开工前必答四问写入模块-readme可配与可换与短合同)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

**场景包只落盘身份**：会话记录上的 `pack.id`（新建时随第一份记录写下，`createSession({ packId })`；换包时 `recordSessionPack` 整份带走只盖这一栏，撞了版本就重读再盖）。包的声明和执行器是 App 的活对象，不进记录；重开时装配根用 `readSessionPackId` 读出它，交给 App 的 `packResolver` 还原。形状不对的当没有，不当损坏。

**分支（`fork`）的实现在 `core/fork.ts`**：选继承哪些 Run、生成或接收分支摘要并设界、开新线、搬账、搬条目，是一个函数 `forkSession`。它只读父线递过来的几样**取值的方法**（活跃检查、已提交的 Run、回放、条目、开一条新线、摘要器与字符上限），不碰 `makeSession` 的内部状态；`session.ts` 里的 `fork` 成员只负责把这几样递过去，并决定排不排父会话的写队：要读父亲已提交的账（带历史、带条目、让引擎生成摘要）时排，读到的是落定的那一份；一样都不读的（`inheritance: "none"`，不生成摘要）不排，不等父亲还没落完的过程块——清除或归档在会话生命周期上一开始就记一笔，建孩子之前最后一刻还在进行就 `SESSION_NOT_ACTIVE`，什么都不建（任务板重构 T6）。孩子会话的第一份记录里就写下父亲（`parent.id`，和 `pack.id` 同一笔，起跑前已落盘、不多一笔写），重开时读回；装配根经 `forkParentOf(session)` 问它，用来判这条会话的权限身份要不要按孩子认。句柄上不加字段。这一栏之前建的会话没有它，按没有父亲处理（零迁移）。

## 旧实现做过什么（行为参考）

下面是 `session` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **会话本身。** 状态 active / archived / purging / purged。持久化 ephemeral 或 encrypted（加密会话绑 secure-content 密钥域）。清空要有密钥销毁证明，不能只把标题改成已删。
- **操作和尝试是两层。** operation：prepared → running → completed / failed / cancelled / reconciliation_required。attempt 是真正派出的那一回：prepared → dispatched → receiving → committed，或 failed / cancelled / unknown。**重试是新 attempt，不是改历史。**
- **事件按序。** event journal 记操作命令、agent-run 迁移、任务板变更，带 cursor，可订阅。载荷是安全值。
- **重启后问清楚。** recovery 看 operation / event / resource / 外部结果各自是齐了、还 pending、还是不可用。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

Run 的取消终态落盘后，装配层据此取消属于该 Run 的步骤等待。重启时只读 Run 元数据即可补上取消。

## 续聊历史合同

Session 从自己已提交的 Run 事件账提供只读、有来源的会话历史投影，不建第二份持久消息。投影保留用户/模型顺序和失败、取消的部分结果，排除 system 指令与隐藏推理。下一跑要接着带的思考另在内存里（`core/kept-thinking.ts`，按会话放，每 Runtime 一份，状态转换和关机时丢掉），不经过这份投影。读取等待本 Session 已开始的提交；提交失败不返回假空历史。投影跳过已撤回的补充，带着非人来源（应用 / 同伴）。

`projectInputReceipts(events)` 从一本 Run 账推出每条补充的回执（已接收 / 已放进上下文 / 已读到 / 已撤回 / 没读到并带终态）。纯函数、只读账，不另存一份；「没读到」不写事件——Session 内部几处终态之前追加不了事件，账以唯一终态结尾，所以推出来的结论完整，重启后同一本账推出同样结论。

## 会话级持久排队合同

混合补充可在外层 `source: "app"` 下携带 `original: { text, source: "person" }`，沿原输入身份和加密记录保留本人原文；来源声明不授予权限。`config.session.maxInputOriginalChars` 限制新接收原件（未配置不设长度上限），不截断或损坏已有记录。含原件的 InputBook / Run 账使用格式 2 封套，导出使用 version 2，旧读改写路径明确拒绝；无原件旧格式继续可读。carry、取消、裁剪恢复与重启保真，终态 InputBook 仍不留正文。

输入原件以本 Session 的 `inputId` / `steerId` 识别，跨 Run 搬运不产生新原件。公开 prompt、输入回执和队列投影的可选 `acceptedAtMs` 是首次 Host 接受时间；`atMs` 保持原事件/队列展示语义。首次接受写入，带入、取消回队、重启和输入记录裁剪后恢复只复制原值。旧直接接受记录能证明其首次时间时可投影，旧 carried 缺少可证明时间则保持未知，不用新 Run 时间补齐。模型对子任务转向固定为 `peer`，App 输入缺省 `person` 不变；普通开场 `role: user` 不是有身份的本人原件。

一跑结束时没读到的补充、App 用 `queueInput` 直接交来的输入，进这条会话的输入记录（种类 `inputs`，正文只在加密体），重启还在；`inputQueue()` 看排着的、离开队列的去哪了、下一跑默认带不带。没读到的先入队、再写终态（崩在中间，收口时再走一遍、不重复），重启收口那一笔里同样入队。带进一跑在开始记录落下之后、与注入消费同一批提交，只带走写链里此刻还排着的那几条：开跑途中被撤回或被别处带走的不带、开跑照常，真正带走的那几条经 `startRun({ onCarried })` 在驱动器开跑前交回装配根，撤回的那一句不进模型。键整条会话去重。**Session 从不因为排队开跑**；带不带由 App 在开跑时说，或由 App 设成 `auto`（子任务唤醒的续跑一律不带，见装配根）。对话投影给 App 标出 `unread`、`carried`；没读到的那一句不进后续入模历史（Context 只留说明）。

Memory 来源消费需要按稳定输入身份重读：`locateInput(inputId)` 仅公开同一本有界输入记录的当前队列/撤回/Run 定位，不扫描历史、不复制正文；未知保留未知。Run 定位不等于本人来源或批准。

输入记录里单独坏掉的一行隔离开：不参与排队、去重与带走，写回时原样照抄；整份读不出来才是 `STORAGE_RECONCILE_REQUIRED`。

- **可配：** `config.session.maxQueuedInputs`（未配置不设业务上限，只限 App 直接交来的）、`config.session.maxInputRecords`（未配置不自动裁剪，已离开队列的记录与键表）。
- **不可配：** 没读到的一律入队、不受上限挡；带走与准备记录在同一原子提交中生效，回执丢失只认原编号和原开场，不能确认则留给恢复；分叉、导入、导出不带队列。

## 关机取消的归属

`Runtime.shutdown()` 首先请求取消的 Run，原 `cancelled` 终态带 `reason: "shutdown"`，订阅和重开后的回放一致。先由调用方停止的 Run 保留无原因的取消回执，即使取消还在等待网络收尾。公开 `Run.cancel()` 不接收原因。归还任务板上的未完成步骤不改变这次尝试的终态。

## 单次 Run 的模型派发

`session.startRun(start)` 使用 [Model 的派发逻辑](../model/README.md)。App 显式配置 `defaults.retry`，就是为整个 Runtime 的单次 Run 选择该重试策略，包括通过单次 Run 生成的压缩摘要。未显式配置时，本次 `start.fallback` 非空就按 Runtime 默认策略重试，缺省或为空则只发一次。切换时按目标协议应用默认参数，结构化答案和声明工具仍由本次 Run 校验。

单次 Run（含压缩摘要）的派发失败现在与 Agent 一样保留具体错误码，例如 `MODEL_NOT_FOUND`、`RUNTIME_OPTIONS_INVALID`、`CONTEXT_BUDGET_EXCEEDED`、`CONTEXT_SOURCE_MISSING`、`RESOURCE_NOT_PUBLISHED`、`SKILL_NOT_FOUND`、`STORAGE_CONFLICT` 和 `MEMORY_*`。过去只处理 `MODEL_NETWORK_FAILED` 的 App 也要识别这些错误。

订阅 `run.subscribe` 时按 `usage-recorded.callId` 对账，`attempt.sequence` 从 1 开始，准备失败可使实际回执的序号不连续。`model-reported` 和已派出的 `fallback` 也带同一 ID。旧账本和工具模型用量允许没有 `attempt`。这些边界事件存下才推，隐私投影和回放沿用原规则。App 拒绝不会新增用量。401、403 等终止性失败从当次回执读取，没有下一次派发检查。

## Run 持久生命周期合同

已接受的会话通知（含子任务与 App 的 Work 回报）复用 Session 的 `injected` 与原信封回执。`Session.startRun` 的 `options.injections` 限定开场实际打包的信封快照，后到通知保留；当前 Run 在模型边界写入 `prompt.injection` 时，原进度写链把装着它的那一块过程块和队列消费同批提交。失败不消费且不把未提交注入写进终态历史；临时 Session 在原内存队列执行同一规则。消费资格只由 Session 已接受清单决定，不要求 SDK 子代理附件或 Delivery 完成补记；该归属与原子性不可配置，消费 App 不提供另一份消息账。

持久 Session 的 Run 在执行前写入同一 Run 记录（种类 `runs`）。**发布顺序分两类（`D-62`）：**

- **流式展示先推后存。** 只有 `text-delta`、`reasoning-delta` 与 `tool-generation` 进账当拍就推给订阅者，不等盘。**已推未存的 = 正在写的那一块，加它之后攒下的流式文字**（只有流式文字时攒到约 8 千字就交去存；不对推送加背压，盘慢时这一段会跟着变长）。崩溃丢的只是这一段已推的文字，没有外部副作用，不进对账态。
- **边界事件与终态存下才推。** 除上面的展示增量以外的每一种事件都要等它所在那一块提交成功才推：开场与补充 `prompt`（含 `steerId` / 注入）、`steer-applied` / `steer-read` / `steer-withdrawn`、`tool-call`、`tool-result`、`command-receipt`、`awaiting-approval`、`awaiting-input`、`pending-settled` / `pending-expired` / `pending-cancelled`、`effect-unknown`、`run-recovered`、`usage` / `usage-recorded` / `compaction-usage-recorded`、`fallback`、`retry-waiting`、`model-switched`、`model-reported`、`turn-changes`、`agent-control`、`handed-off`、`subagent-started` / `subagent-ended`、`todo-changed`、`memory-recalled` / `memory-context`、`inbound-flagged`、`repeat-noticed`、`tools-found`、`history-projected`、`context-truncated`、`model-response-repair`、`compaction-*` / `compacted`、`unknown`；终态（`completed` / `failed` / `cancelled` / `tripped`）要等整本账提交成功，`completed` 仍是「已完成且已保存」。以后新加的事件种类默认归这一类。**唯一例外（改前就有）**：终态那一笔写不下去时（多半紧跟在过程写失败之后），Run 以 `SESSION_LEDGER_COMMIT_FAILED` 失败，还没存下的边界事件会随这个失败的终态一起推出去——它们没有落盘，`replay` 里也不会有。
- **账序不变。** 事件在账里的下标就是它的序号，进缓冲那一刻定下；一条边界事件还没存下时，排在它后面的流式文字也等着，不越过它。现场流、迟到订阅者和回放逐条相同。

转向与撤回回执对应本条事件所在的持久前缀。关机封存时同步关闭旧输入口，已提交的回执保留。写失败不把未确认的转向或撤回收入终账，先前已经确认的转向不因后续进度写失败被拒。块写回执丢失时只核对已写事实，不重放输入。若原块无法核实，报 STORAGE_RECONCILE_REQUIRED，保留未完 Run 及进度块，沿 inspectRecovery / recoverRun 核实。不能凭推测收成终账或清掉原块。

过程以**只追加的过程块**落盘（种类 `run-blocks`，每块一行、CAS 新建、正文加密，明文只有会话、跑和起止号），和「消费注入」同一笔提交；只有流式文字待存时攒到约 8 千字才写一块，边界事件、`flushProgress`、封口立刻写。没并的字节追上 Run 记录本身，或没并的块数到 `max(32, 已并条数 / 8)` 时，从内存里的账并回 Run 记录（带上 `through`：记录正文装了几条，旧记录没有就按正文条数算；`nextBlock`：从第几块接着读，没有就是 0）；停放、终态、恢复收口时也并回，并按块号删块。两条门都随账长长、每次并让记录至少长 1/8，所以**总写量摊还线性**：流式文字为主时约为终账字节的 4 倍，全是边界事件、每块一条时约 11 倍以内；代价是恢复、续读要读的块数上界随账长长，**最多 `max(32, through / 8)` 块**——只在并块成功时成立，一直并不成时块数随之增长，只剩写量线性。并块失败不算写失败：块已存下，留着；这一跑第一次失败经 `onLedgerFailure` 记一条（只有跑的身份与错误码），之后没并的块数翻倍才再试（尝试次数随块数对数长，不每块重写一次整账）。块按块号连续、起止号首尾相接；接不上就读到断口为止，并经账失败口（`onLedgerFailure`，Runtime 上记一条 `ledger-write-failed`、码 `STORAGE_RECONCILE_REQUIRED`、只有跑的身份）报一次，不悄悄少字——判据只看已读到的那几块和下一个块号，不整种列块。读与并块并发（同进程另一条写链，或另一台 Runtime 读同一份存储）：并过的块留两代再删，块从不改写；读完再核 Run 记录，版本没变才认断口，版本变了而读到的块链没断、停下的块号不在新记录起点之前就照收，否则从头重读——不当断口、不外抛。重读 3 遍仍跟不上并块：`Session.readRunProgress` 最后一遍排进会话写链里读（那里没有并块，必然读稳）；跨 Runtime 的读者得到可重试的 `STORAGE_UNAVAILABLE`，不报断口、不交回变短的前缀。已终态的 Run 再收口只解记录正文，不读块。收口那一笔同时以 CAS 新建占住下一块的块号（栅栏，没有起止号、读块时当不在）：另一台 Runtime 上还在写的那一跑落不下下一块、以账失败收场；它若抢先写下，收口整笔失败、重新核对再收。读到断口时不放栅栏（那个号可能正被接不上的坏块占着，放了只会一直冲突），照读到的前缀收口、坏块按号删掉。栅栏在收口后留着，清除会话时一起清（会话层没有跨进程租约，这是收口这一侧能守的）。清除会话连块一起清（只有这里整种列块，含崩在「已并、未删」之间留下的）。已终态的 Run 记录格式不变，导出、分叉、回退、检索都不读块。终态与封口之后再进来的事件不推也不写（`C-09`）。终态等待此前过程写入；Session 从终态提出时就追踪该提交，后续历史读取不能越过它。临时 Session 不落盘。`Session.readRunProgress(runRef)` 只读本会话的非终态持久前缀，不等于终态 replay，也不复活旧进程或决定外部副作用结果；持久 Run 开始记录、终态提交与只读未完恢复遵循同一单链合同。

`Runtime.sessions.inspectRecovery(session)` 组合原 Run、Effect、Host 派出回执与 Pending；有活执行或不可读记录时明确阻塞。消费 App 可按查询到的精确 Run/版本调用 `recoverRun(session, run, expectedVersion)`，只结束中断的轮次。名下有一笔结果未知的写不挡收口：和活着的那一跑碰上时一样以 `EFFECT_RECONCILE_REQUIRED` 收场，`operations` 里那一笔仍写 `unknown`，后续历史照实告诉模型说不清、别再做；它不因此有了结论，效果链上还开着，会话树照旧停写，直到 App 收口。停放在题上的那一跑同时有这样一笔时，题先不能答，也不自动交出。它取消遗留等待、原子写入中断失败和会话目录，不自动重试或补造流式正文；原任务、已知操作与已关闭未回答问题作为运行时事实进入后续历史。这条会话名下一条读不出的 Run 记录（元数据读不出、归属对不上、信封整个读不出）不让整条会话查看失败：它单独列在报告的 `unreadable` 里（按盘上编号认是哪一跑，信封读不出时版本是 `0`），同样算拦截；没有拦截时 `recoverRun(session, 那一跑, 那个版本)` 收掉它名下还在等的效果与等待、把那一条墓碑掉（信封读不出时整条删掉，连同这一跑的过程块；元数据读不出的块只认编号整个对上的），结果未知的那几笔照常挡着（113-7 R4-10）。版本 `0` 只给读不出的那一条：已经删掉的再收一次按已清处理，还读得出的那一跑传 `0` 报 `RUN_NOT_REPLAYABLE`。清除会话时信封读不出的那几条整条删掉。具体交互与未提交草稿仍归 App。

列未结束的 Run（`listUnfinishedRuns(store, onSkipped?)`）时，一条记录的元数据读不出就单独跳过、交给 `onSkipped`（盘上的记录编号，和还读得出的会话 / 跑编号；会话已清除的不报），Host 报信封整个读不出的那几条（`StorageListPage.damaged`）也交给它（只有盘上编号 `<会话>.<跑>`，装配根按板上的尝试与子任务行认出是哪一跑），别的照常列——一条坏记录不再让整次读失败（113-7 `S-02`）。整种列不出来照旧失败。装配根把跳过的那一条按「没结束」算并记一条 `stored-row-skipped`。

正常关机时只在等人回答一道题的那一跑不结束，停放在题上：执行者封口（驱动器经 `onSeal` 得知后就返回，挂在这一跑上的定时器与网络边界随之收掉，进程不被它拖住），Run 记录多一个停放标记（题号和当时绑着的板上一步），题在盘上仍开着；停放期间这条会话开新的一跑得 `SESSION_RUN_PARKED`。`sessions.answerInterrupted(session, run, expectedVersion, pending, answer, { assertBeforeAnswer })` 按回答那一刻的事实判断身份与授权（最后一道是 App 的同步核对，紧挨着第一笔写），先结算题、再一笔写下这一跑的中断终态（题记成已回答）和以题号为键、以人的身份排进会话的答案；两步之间崩了，下一次查看、回答或重开补做，只排一次。答案交出前开新的一跑得 `SESSION_RECOVERY_BUSY`。没有标记的崩溃孤儿不变。

## 执行事实续聊合同

Session 的事实投影按已提交事件顺序保留用户、助手、工具请求与有界结果，并保留资源引用及 Run 终态。旧聚合文字仍供既有消费者查看，新有序投影是续聊唯一输入；不重放工具、不从模型自述推断执行。隐藏推理不进入事实投影。

## 接纳边界与内部职责

导入在首次写入前校验整个包的 Run 身份、完整事件载荷、唯一末尾终态及 App 条目；无效包返回 `SESSION_EXPORT_INVALID`，不创建 Session。包上不再盖非密码学摘要：重排键序、重新格式化的包照常导入，旧包上的 `digest` 当认不得的键忽略。合法包仍按原账回放。

`core/session.ts` 保留 Session 状态与 Run 账提交；`kept-thinking.ts` 替会话在内存里留着上一跑想过的，不落盘、无公开读口；`lifecycle.ts` 管同 Runtime、同 Session 各句柄共享的唯一写链、proof 失效及归档/恢复的转换包裹；`purge.ts` 管原决定接纳、子记录清理与同 key 无正文回执，持久状态仍由 Session 写主人提交；`annotations.ts` 管 App 条目和元数据，`intent.ts` 管目标与回退，`queued-inputs.ts` 管输入队列，`run-journal-callbacks.ts` 连接 Run 过程与终态提交。子职责通过原写入口提交，不另建账本。旧变更句柄在 Runtime 关闭时拒绝操作，异步准备后在提交前再次检查。

## Session 生命周期最终检查

Session 主人每 Runtime 共享按 id 的 generation 与在途转换计数，不缓存持久状态。archive/restore/purge 开始和结束（包括失败）都使既有 proof 失效；所有句柄共用，转换中不发可用 proof。Memory 在持久 active 读取前捕获同一 proof，跨授权/时钟等待保留到最终同步 fence，即使 App 未提供 assertCurrent 也检查；稳定归档的管理读保留例外，永久结束不交正文；删除仍可清理。重启和另一 Runtime 读取已完成的持久状态，不承诺跨进程全时线性化。该失效规则不可配置，不增加槽、Host 协议、表或公开状态查询参数。

记忆只经 Runtime 使用：装配路径统一注入内部 proof，没有绕过它的独立构造口。

## 永久清除的原决定恢复

`Runtime.sessions.purge(preview)` 由 Session 原主人按完整原预览接纳与恢复清除，返回无正文回执；原 `Session.purge(preview): Promise<void>` 委托同一实现。`Session.deleteIfEmpty()` 给还没有内容的会话（没有任何 Run、待收注入、App 条目和输入记录；标签标题不算）一步清除、免预览：空不空在 Session 写链里、紧挨着永久屏障判，判定为空之后才开始生命周期转换，所以回 `false` 时不打断同一会话上并发的读取与开跑；已清除的回 `true`。持久决定与 cleaning / complete 阶段在同一 Session key 内，不新增表、通用执行框架或后台循环。原引用、原版本和原预览不因失败重取；无原回执的 missing / 旧墓碑保持待核对。

沿用 App 独占其 Runtime 存储的前提。同 Runtime、同 Session 各句柄复用一条 Session 写链，清除排在已接纳的子写之后，后继子写先核持久屏障；不新增跨 Runtime 并发写支持。接受清除时整份替换旧 Session 元数据并去掉 secureBody，只保留永久结束与原决定。所有旧句柄的读取、启动及提交都检查当前持久结束事实，不能读到新 storage version 后把它覆盖成 active。清 Run 记录之前，先经两个窄口撤这个会话名下的存盘资源：`reviewResourcesOf`（装配根接到效果链的 `reviewsOf`，只读）列出来源是这个会话或它某一跑的审阅，加上 Run 记录里的 `resources`（命令回执、卸到资源里的工具结果），一起交 `purgeResources`（装配根接到资源模块的撤销，盘上的也删）；还被别的、没落清除屏障的会话的 Run 记录握着的跑（分叉共用同一跑编号）的资源和审阅留着，最后一个握着它的会话清掉时才撤（各自先落屏障再看对方，两条同时清时至少有一条撤掉共用的）；预览的 `resources` 数的是这个会话握着的全部，不扣共用的。临时会话的清除同样撤，「正在清」由 `lifecycle.leaveEphemeral` 标记。一次清一批用 `Runtime.sessions.previewPurgeMany(refs)` / `purgeMany(previews)`：结果与逐个调相同，一批共用一次 Run 记录扫描（逐个清每次都扫整个存储，会话多了成平方级），按会话编号排序依次进各自写链。Run / entries / inputs 由 Session 主人清理，失败按原决定重启续做，完成后只留无正文删除身份；普通 open / list / search / export 不把这份回执当成可用 Session（注意：跨会话共用 `reviewRef` 或临时会话导出后导入为持久会话的共用审阅须待最后一个未落屏障的持有者清除时撤回，且无针对历史遗留孤儿持久资源的离线清扫器）。

## 归档历史读取

稳定 archived Session 的 `terminalRuns`、`replay`、`readRunProgress`、`conversation` 与 `exportPackage` 可只读既有同 Session/Run 事实（开跑仍拒归档会话：`startAgentRun` 读排队键表 `knownInputKeys()` 时就以 `SESSION_NOT_ACTIVE` 拒绝，在历史读取、钩子、召回与幂等提交之前）；不恢复 active、开模型或写账。前后持久刷新与 generation fence 继续拒绝永久结束及在途生命周期变化，异 App/Session 和未终态 replay 仍拒绝。`startRun`、注入、分叉与任务板接续的推送（`createSessionChildAccess().authorize(session, { active: true })`）对已归档与归档中同一口径拒绝（`SESSION_NOT_ACTIVE`）；回写、等待恢复这类子任务效果照收归档的会话。没有新配置或槽，App 拥有查看和恢复交互。


## 永久清除的 Orchestration 子正文

Session 接纳原 preview 后经内部 `purgeOrchestrationRecords(ref, current)` 窄口要求 Orchestration 清同 Session wait 与它在会话树里挂靠的那几行（作为被建的、作为建它的）；Runtime 与清除恢复接同一主人。旧 complete 也沿原 preview 对账并重核清理，不能代表旧版本已清 wait。失败保留原决定，资源 close 仍归原工厂；不新增阶段或第二删除核。wait 与 continuation 的实际写/派出复用原 Session lifecycle 和持久屏障；外部回调不在持 Session lane 时等待。临时 Session 的只读状态仍由原 Session 主人提供，missing 不授可用权。硬门不可配置，归档不清等待，业务记录仍归 App。

旧 wait 的 continuation material 将投递写段交同一 Session lane，并在释放前 drain 原 `delivery.flush`；`acceptInjected` 自身写口与 App 回调在 lane 外等待。已 purged 后不得新写派生正文；此前合法交付 envelope 不在本清理范围；异步持久失败不重放。


## caller 开场与旧历史投影

Agent 只将经原钩子处理的 caller 开场记入 Session；`history: "session"` 只记本轮新 user，执行 recipe 仍是完整 Context。App 可按精确 Session/Run 注入只读 `SessionOpeningReader`，`conversation({ readOpening })` 与 `startAgentRun({ history: "session", readOpening })` 共用原主人投影。Reader 出错、回 `unavailable`、原件形状不对或对不上账时拒绝续聊（`SESSION_HISTORY_UNAVAILABLE`，零派发）——账里的开场是钩子改写后的样子，可能带着旧自动记忆，不能当作人的原话；只有 `not-applicable` 或不给 Reader 才按已落盘的账续聊。原件按账的自然顺序归属：每一句认领最早一条同文开场，重复说同一句不算歧义；此时仅排除无身份额外 opening，peer/steer/carried 与原审计不改，遗漏以本次 `history-projected` 事件落盘后才派发。Reader 在首次等待前固定，不是替代全文历史或授权口。App 选择原件实现和提示，原账保真/明确拒绝不可配置，无新槽或阈值。新 caller-only 视野也不再包含自动日期，实际 Context 日期不变。

接收的 Envelope 无论在当前模型边界还是下一 Run 开场消费，peer prompt 均保留原 injection 引用和原正文；模型开场仍按原规则包装为注入材料。展示可按引用读取原信封，不从模型协议字符串推断来源。

`setObjective` 在入队前固定描述、路径与命令参数。完整原文由 Session 持有，目标预览仅作显示，读取 `descriptionPreview?.text ?? description`。预览按当前配置生成，关闭或重启保留原文与冻结的证据条件。

已存条件的可读形状与证据是否有效分开。原有数字或字符串仍可读、关闭、替换；登记和评判开放目标只接受正整数文件数量与非空命令。

单次声明工具若明确要求必调，未声明工具就不发出。收到正常终态但没有工具调用，沿结构失败返回原答和错误码。已有错误、拒绝与取消优先。Run 不替单次调用执行工具。

tool-generation 走流式展示通道，按会话原有块合并保存。它携带模型调用 ID 与调用内序号，可显示，不供执行器或审批使用。已收到的预览随异常终止，正式调用、等待、审批和终态按原有提交次序发布。

`command-progress` 的生命周期依次提交。带新字节的运行中样本在原订阅上只实时通知，不进入持久日志。慢端合并为一条，不得超越先前的审批、工具、控制和终态。隐私模式不显示命令流。

历史回放从 tool-result 的 outcome 与 rereadable 保留失败的写、授权拒绝、不可重读及缺结果的证据。可重读的只读调用失败不算在内。工具组只作有来源的数据传给 Context，不重新派发。

同目标热压缩仅在装配根建立的临时 Session 使用 Agent 的当前投影、父网络权限与取消，沿原单次模型 Run 执行。公开会话不接受线路历史、私有推理或 Host 替换。

会话同时拥有 compaction-checkpoint。一条会话一份，里面每份摘要各带位置和来源：一份的来源收回，只作废那一份。刷盘前缀、加密正文和条件写由现有存储链保证。与 Session 一起清除，临时会话不写。派生历史的覆盖范围和硬证据见[压缩](../../../../docs/product/requirements/kernel/context/compaction.md)，公开回放不做替换。

会话目标只记声明，不认识任务板。Session 校验 verifier 参数，持有设定、自然收工时有条件写入与关闭权。条件和判定的公共语义见[会话目标](../../../../docs/product/requirements/kernel/session/objective.md)。App 通过注册和 setObjective 配置，用户可关闭或替换，停止当前运行不会关闭目标。

### 回答后接续

`runtime.answerAndContinue({ session, run, pending, answer, assertCurrent })` 只处理属于这个会话和运行的文字题、问卷。原执行者还在就原地交付。停放题要带 `sessions.inspectRecovery` 返回的 `expectedVersion`。仅回答时返回 `queued`，主动指定 `resume: { start, agent, ... }` 时沿 `startAgentRun` 开新跑。`start` 省略 messages，历史与唯一这条排队答案作为开场。新授权、根、工具和模型由 App 提供。`assertCurrent` 是同步权限复核，交付和重新开跑均要通过。

题的精确引用是重送身份。重试不再交第二次，已经携带或撤回不再开跑。新跑被拒时保留已接收的答案，用回执里的 inputId 查询 `session.locateInput`。若关机打断交卷与排队之间的步骤，`inspectRecovery` 从同一等待账补做。审批和未知写仍走原来的审批和对账。原 `pendings.answer`、`sessions.answerInterrupted` 仍可分别使用。

正常重建对话时，从首次提升的 tool-call 的 lifted 区间还原已转成调用的文字位置。只在 entries 的助手正文去掉已提升段，assistant 聚合原文和事件不变。

带任务格的运行先取得会话的原有独占开跑权，才准认领接续、登记本次尝试和启动。无权启动者不写尝试也不能结算获准启动者的记录。起跑失败仍由原持有者释放；不改变 App 的 Session.startRun 参数。

会话取注入时通过只读窄口检查等待通知的登记来源。失效通知不再入模，用户投递和独立报告不被过滤。已经打包的通知在开跑前失效，原批次失效，不消费其他输入。

### 会话交接

持久会话的单一串行通道准备继任、源归档、目标与输入转移，记录直接后继和前驱。交接后的源只读。清除预览覆盖完整继任链。会话不认识板或子代理。 归属与原子性不可配置，Host 仍可替换，App 选择是否移交任务格，用户交接和删除的决定归 App。

`SessionHandoff.checkFirst` 记录交接当时的原 Run、Effect 引用和派出指纹。清单随封存源会话的正文加密保存，元数据只标记有无清单。同键重试按原顺序返回，核销后也不改写。当前结果由原 Effect 提供。带清单的批次在派发前登记停写，确认未提交才撤销。重放按原清单恢复停写。

重启从未核销的写入沿链查找，只有遇到损坏才查目录中的前驱引用，反向定位仅用于停写。若 Host 扫描失败或漏读任一行，损坏会话的继任者按未知处理，保留停写至核销。

会话开始观察发生在建成或恢复活跃之后，分叉或导入等继承的 Run 与条目都已装妥后才通知。交接按同一持久事务关闭前任并启动后任，重放不通知。清除以新写入的终止决定为准，已经归档的会话不会再次结束。观察与业务提交分开，意外退出前未投递的通知不在重启时补发。

受信注入只通过投递主人进入本会话，按原信封号去重。目标活跃性和接收授权在提交前复核。临时会话用生命周期持有的弱关联找回原句柄，不创建第二份收件箱。


## 公开会话与内部写入

Session.startRun 只接收单次请求。自定义模型用 model-protocol 槽，带工具用 startAgentRun 与既有工具槽。Agent 的 onAccepted(runRef) 可同步结束应用仅用于启动的授权检查，后续实际派发仍须自行复核。传入当前 Runtime 创建或重开的原会话。投递箱负责接收，分叉和导入负责采纳终态，回退由会话操作面发起。内部驱动和提交权限不可替换。排队默认决定仍可由应用调用 setQueuedInputCarry，逐次由 startAgentRun 的 queued 指定。

带队列输入的子任务接续与普通开跑共享接受事务。编排提供的本次登记行与开场、显式带入的答案和投递回执同批写入。拒绝时队列仍可取用，确认丢失时按本次 Run 回读，结果未知交给恢复，不重派。

停放回答的接续使用原 inputId 定位本次答案。已带入或已撤回时返回当前位置，不再启动。接续开跑可接收与普通开跑一致的 onAccepted 通知，未接纳的尝试不触发。

单次模型调用按实际目标将合并用量提交 Model，向 App 发送该次结算的最终回执。回放不重估，不重复计费。

单次请求在 Host 准备后、派出前复核共享预算。此时拒绝仍是 MODEL_BUDGET_EXCEEDED，未派出不记用量。

派出检查不可用时，只有已经通过最后授权的请求才按可能派出计入用量。Host 明确未派出不记，检查失败本身不产生重试许可。

工作快照按实际请求窗口和缩短条件校验。只在 App 设置 config.context.compaction.maxSummaryBytes 时附加 UTF-8 包装预算，压缩器请求与恢复同用该声明。

压缩来源保留合法引用，App 或场景可声明 config.context.compaction.maxOriginChars，按 UTF-16 码元计。超出时整条省略来源标签，原材料不动。0 隐去所有标签，Infinity 清除长度限制。绝对路径、越根、伪造标签始终不能进入来源。分支与工作快照用同一来源规则。

落盘分别记录生成摘要和逐字摘录，保存经过过滤的摘录来源，不存临时分隔符。重开以新分隔符包装为数据，按实际模型可见字节累计。恢复失败或新预算不允许时舍弃全部投影及其覆盖进度，按原对话构建。公开 historyFromTurns 只收原会话轮次，覆盖进度仅供运行时使用。

CompactionModelSessions.create 接受可选 beforeSingleDispatch。Runtime 的临时会话在每次明确的 Session.startRun 派出前经同一 Host 复核，可返回同步检查函数，拒绝不出站。不持久化回调，不替代 Agent 的授权链。官方冷热摘要都在实际派出时重新核对源材料，外部会话适配器也应在出站前执行该检查。

交接后，Session 主人可为内部的子任务通知恢复定位历史 Run。只沿双向核实的交接链读取，不复制旧对话，不向调用应用额外开放读权限。

干净交接使用同一批存储提交迁移待收输入，含已接受但还未在运行账消费的注入。信封及其接收回执仍属于原接收方，继任者按信封引用携带未读内容并继续检查携带条件。已经消费不再迁移。

摘要子调用和快照提交沿原本的发送前复核。挂载来源已失效时保留 `SOURCE_REVISION_REVOKED`，不作为临时网络或落盘失败处理。

会话标题和标签由 App 通过 `updateMetadata` 写入，显示长度与数量归 App。SDK 收成单行、去空，按完整标签首次出现顺序去重，保留标题及标签的不同后缀。`sessions.list({ tags, cursor, limit })` 按全标签取交集，给定筛选时分批取至满页或目录结束，按返回游标继续。零条请求返回空页，游标保持不动。模型不能修改这些元数据。

`runtime.sessions.search` 按调用方给出的 `sessions` 点读或按页扫本作用域。`maxSessions` 仅按需声明。`limit` 默认 100，`excerptChars` 默认 240，均接受更大值和 Infinity；摘录可选 0 只返回来源位置。各项正小数按整数部分计，正数不足一个单位取一个，明确给 0 仍按 0。结果返回前仍复核可见性。已移除 experimental 的 SESSION_SEARCH_MAX_SESSIONS，消费者用本次查询的实际扫描预算。

同一查询在读盘前固定选择范围与过滤条件。取消停止新的存储读取，返回时只包含已经复核并仍可见的命中。

输入队列按会话分区。头记录只存带入模式、序列与计数，原文、幂等键和状态分别随每条输入加密。每次变更与头修订原子提交。读取单号只取本会话的该行。交接在同一批次转入新会话并清掉原队列正文。损坏内容行不参与执行或去重，其他行照常可用，完整清除仍覆盖损坏行。直接排队和已离队键保留量仅按应用明确配置限制，允许零。

独立变更排队输入时，提交也核准同一份会话版本，避免交接、归档或清除后新增孤儿输入。未读回队与 Run 的终态一笔提交，失败时由正常恢复入口处理，历史保留为零也遵守这条规则。

maxInputRecords 为零时已撤回的正文及空行均随队列头更新退出。未读带入的恢复依据是未完 Run 与输入头版本。

Run 目录、未读输入归还与终态同一事务。响应丢失后只读回该次提交的终态和目录，不二次入队。带入排队输入在同一事务核对会话。

归档与交接后由原等待主人取消会话观察，清除按原链永久移除。封存会话只允许既有观察的取消结算，不能发起新检查。

会话本身记住最近归档时的存储修订。恢复、修改目标或写入普通记录时保持这个值。纯观察据此判断自己是否仍属于本次活动期。交接仍由原会话的后继引用结束活动期，清除由现有写链处理。

App 可直接调用 `session.purge()`。持久会话还可用 `runtime.sessions.purge(session.ref)` 首次清除或重启后续清。同一交接链上的引用都代表整条链，范围与预览一致。附预览交回时仍逐项核对，过期不会转成直接清除。临时会话只由句柄清除。界面确认由 App 决定，清除一旦开始，关闭界面不撤销已经接受的决定。

恢复清理在去除坏 Run 后中断时，重复 recoverRun(session, run, version) 可清余下的过程块。版本 0 表示原信封不可读，不能用来关闭可读的 Run。保留有效 Run、不同会话及仅前缀相同的块。

会话清除必须重读创建关系，按本次观察逐条清除。整表不可用或版本变化时保持 cleaning，原决定可重试。坏信封由 Host 在事务内确认仍损坏，其他会话的关系不代删。

会话列表从 Host 目录页直接投影，不重开会话或重放历史。无法解码的元数据在列表中单独跳过，按引用打开仍给明确错误。读页期间在本 Runtime 清除、归档或交接的条目不从旧页交付。分页游标和筛选仍属同一个列表。

会话历史一次读取固定已提交的轮次目录，各轮复用 Session 的回执读取口。回调前和交付前核对本次会话生命周期；读取入口与返回处仍复核存储。大于缓存宽度的会话不因保存窗口变化丢掉历史。

导入、分叉的新持久会话目录与全部继承账、条目由 Session 同批创建。任一项准备或提交失败时不能留下空壳或部分会话，提交回执丢失时按新目录复核。开始通知只在创建完成后触发。

临时会话导出再导入为持久会话也可能共享 Run。清除两端复用生命周期内的临时持有者与持久目录，不因先清其中一端撤掉另一端的回执和审阅。

导出及完整分叉只携带本次已提交轮次目录里的关联条目和会话级条目。尚未完成的 Run 及其条目保留在原会话，完成后可一起导出。

带筛选的会话目录在稀疏页后可批量向前查找，超出消费方要求的匹配数时按实际边界取回 Host 游标。无效引用行不妨碍其他会话列出。

单次调用的 running 可以包含派出前检查。关闭统计等待取消收口，再按 Host 实际派出或收到响应认定，前置检查期间取消计作未派出。

回退对照已提交的 turn-changes 与 Host 当前目录、Session 和 Run 归属。缺少目标后的已知检查点时，文件回退整体报 CHECKPOINT_NOT_FOUND。即使 force 确认，也在任何写入前核实全部原件可读；只回对话必须显式选择 conversation-only。

Session 文件回退先逐项预检文字审查材料和应用的单份发布预算，再动盘。force 可忽略当前内容变化，不能换掉每条原件的来源、路径或恢复摘要。预检不预占全局资源，不保证运行中外部故障或撤权后整批原子完成。
