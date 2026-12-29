# orchestration

> 层：引擎层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/engines/orchestration/`](../../../../docs/product/requirements/engines/orchestration.md)
> 进入队列：第 14 段（子 Agent）、第 15 段、第 18 段、第 21 段

## 唯一职责

多个执行单元怎么协作：子 Agent、任务图、模型可见编排入口、本机队列、外部执行后端、隔离评审。

## 不拥有

不复制第二套 Session/Run/Effect 内核——必须复用现有语义。图本身不执行工具。

## 可配与可换

可信子输入与继续沿原 Session 输入/Runtime 幂等/投递主人；精确父子、预期 Run、SDK 签发的任务代次及未知结果不重放是硬边界。无新槽或阈值；App 提供已授权用户输入及请求键，终端用户交互仍归 App。

App 在 `subagents.onStarted` 里可以调用一次 `defer(reservation, ready)`。登记表保存非敏感的排队引用，父跑立即拿到子任务，子跑在首次执行前等待。获取名额后由 `ready` 提供同步复核函数，移除排队标记落盘前后均核对。撤销或复核失败结束原子跑。模型每次派出前可由 `collaborationHost.beforeChildDispatch` 重新申请名额并复核，包含补答、审批和恢复后的请求。App 应按原会话和运行幂等处理。

关机封住尚未执行的排队子跑。重开后只在原登记带有 `queued` 且无未知写时，App 可用 `subagents.continue`、`expected`、`resumeReservation` 和 `assertBeforeAccept` 接续原任务，或用 `subagents.cancel` 撤回。原登记使用的运行号由 `unstartedRun` 标识，恢复时不当作失败结果补送。执行结果不明的任务仍须核实。调度、授权和原输入的重新装配由 App 负责。自动等待一组子任务时，撤回其中一项不会抢走其他在办项的唤醒机会。其余子项提问、成功或失败时仍会唤醒派出方，全部撤回则结束等待。显式等待按原条件判定。派发时选择 `yield` 也会在子任务提问时唤醒，即使登记等待前问题已经提出。已完成的结果仍由当前轮直接读取。子任务先在任务板报完成、后交最终正文时，父步骤仍会收到完整回报。按各自的子步骤记录已唤醒过的问题，等待领取期间新出现的其他问题仍能触发下一轮。判重依据是原问题引用。重开后，停放在问题上的子跑和有排队记录的子跑仍属于父步骤。父续轮最后一次模型请求期间收到的结果按原会话未消费回执唤醒，不重复交付已读结果。

同步子任务在关系提交后先收口原派出 Effect，再由执行器 `afterDispatch` 收取原结果；Host 许可不跨越子任务执行与人工等待。子 Run 仍拥有预算、审批和取消，无新阈值或权限。

`runtime.waits.arm` 可省略 `arrangement.deadlineMs`。作业跨重启仍可等待条件，`waits.cancel` 或显式停止所属 Run 会结束等待。`config.waits` 的 `maxDeadlineMs`、`maxConditions`、`maxReasonChars` 默认不设额外上限，调用者写的理由保留首尾空白。SDK 自动生成的等待说明按显式额度缩短，任务、信件、进程及其回执由原引用关联。显式设限时，模型的期限按配置缩短，App 超限登记明确拒绝。传入的截止须为有限的未来墙钟毫秒值，过期按 `onFailure` 处理。模型调用和子任务自动等待按该 Run 的 App > 场景包配置，App 直接登记按 Runtime 配置。

App 自己的等待可以了结它挂着的步骤（`afterwards: "end-step"`）：不写接续，等待的终态就是步骤的终态，挂着时步骤上不开跑；用于没有人跑、只由 App 看着的作业。

一次 Run 登记的等待（`by: "agent"`）只能落在自己会话、它的上级与它派出的子任务的东西上（`WaitSources.related`；不给就只认自己会话），别的会话的后台命令、请求、问题，登记时按「不存在」报 `WAIT_CONDITION_INVALID`，一次也不看。步骤按 App 的板规则：任何一张许这条会话读的板上的步骤都等得（`WaitSources.readsBoard`；不给规则就是每一张板），不许的报 `TASKBOARD_ACCESS_DENIED`、什么都不登记。App 自己的登记（`by` 为 `"app"` 或不给）不受此限。

`await-subagents` 可省略目标等本轮全部直接孩子，或点名一组，数量由调用者决定。父 Session、Run 和引用都按精确身份取回。空批次无需等待，显式空引用列表是参数错误。等待取消释放订阅和计时器，孩子仍可继续。运行中快照不扫描全局效果账，终态仍复核写入对账。

子报告默认回有界摘要；`await-subagents` 的 `reportOffset` 从原终态 Run 分页读取最后一段助手结果正文。页长沿用 `config.orchestration.maxReportSummaryChars`；精确父 Session/Run 归属不可放宽，无额外结果存储或执行循环，终端验收仍归消费 App。

- **槽（可换执行逻辑）：** `collaboration`——多单元怎么协作、怎么派活。
  - **可用性：** `collaboration` ✅ 已建（`slots.collaboration.impl` 收一份 `SessionControlSurface`）。窄口见 [composition/README](../composition/README.md)，完整槽位状态表见 [architecture.md §16.2](../../../../docs/product/architecture.md#162-插件槽形态与当前落地状态)。
- **可配（`config.<模块>`）：** `config.orchestration.subagent`（深度与并发；`maxSteerChars` 仅按父 Run 显式配置缩短模型转向，默认全文，超了截断不拒并告知，原常量退役）、`config.orchestration.board`（节点、进展条数与长度、尝试、输入引用默认全部保留，应用可按需指定 `maxNodes`、`maxReportsPerNode`、`maxReportChars`、`maxAttemptsPerNode`、`maxInputRefs`；装配根交给 Runtime 的那块板，App 直接调 `runtime.boards` 也按它，单次调用带的 `limits` 盖过它）、`config.orchestration.maxReportSummaryChars`（默认 2000）。**换个场景这几个数会变**：写代码的一张图十几个节点，客服排班能上百；进展写一句话够，写复盘不够。
- **App 给的规则（第 2 层实现注入，不是槽）：** `createRuntime({ boardAccess })`——模型这一侧谁能读、改哪张板，SDK 不内置判断，不给就是都许。
- **不可配（硬边界）：** 派出深度与并发上限，超限稳定失败。板上**谁报的由引擎填**（模型点不到那个字段，所以它冒充不了别人）；**只报得了自己名下的**；节点写着别人时开跑、报进展都是 `TASKBOARD_NOT_ASSIGNED`（没定负责人的，开跑那一步认领给开跑的会话）；**有人在干的（在跑、在等、待核对）不换负责人也不换依赖**；结果未知的不重试；换代后旧那一跑的迟到写被拒（`TASKBOARD_STALE_GENERATION`）；写板过副作用链。

判据见 [architecture.md §16.5](../../../../docs/product/architecture.md#165-每个模块开工前必答四问写入模块-readme可配与可换与短合同)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/taskboard.ts` — 任务图。**一种板**：按键开（`open({ key, keepFinished? })`，同一个键回同一张，键跟着板落盘），步骤一组一组加（`add`，可带交过来的来处 `from: { board, node }`）。**整组成功或整组为零**：环、悬空依赖、重名（组内或和板上已有的）、超预算、缺失败策略，一个节点都不写、版本号不变；重复列的依赖只算一条（进图、加节点、改依赖都去重）。失败策略**进图时冻住**。改节点要带当前版本，**后写赢会静默丢掉一次转换**。**板没有终态**：步骤都结束了、整张取消了，照样收新的一组；给了 `keepFinished` 就只留最近几个已结束的（被等着的、底下还有没结束步骤的、还在等的等待以步骤条件盯着的不裁；最后一种由装配根经 `createRunBoard` 的 `watched` 口从等待登记答，等待了结后下一次写照常裁）。**父步骤等底下的步骤**：底下还有没结束的、或有失败的，它报不成成功（`TASKBOARD_CONFLICT`）；已经成功的步骤底下不能再加步骤；取消一步时它底下没结束的一起取消、各自换一代。依赖没满足不得调度，也开不了尝试；`block-for-human` 不连带——它既没成功也没失败。**这块板是共用的**：模型经闭集那四个工具提案，App 和人走同一个写入口，所以「谁负责这个节点」和「这个节点上有哪几条进展」都在图上而不在某一次 Run 里。**有人在干的不换负责人**——它已经在干了，副作用也已经在外面，事后写上另一个名字等于说这活是那个人干的（那种换手走 `handOver`，进展里留下谁交给谁）；卡住等人（`blocked`）、被取消（`cancelled`）的没有人在干，可以改派、换依赖（换依赖回到「还没开工」重新算），也可以和失败的一样 `retry`，都换代。子任务续跑走 `resume`（113-7 G2）：把那一步交回孩子的子会话、每次都换代（同一会话前一跑的迟到写因此被拒）；已结束的（含做成了的）和 `blocked` 回到没开工，**只有这条路重开做成了的那一步**；等核对、挂着等待的报 `TASKBOARD_CONFLICT`；整张板被取消过的，那一步照样重开（问题 11）。续跑把那一步交回孩子之后一次尝试都没开成（起跑被拒），`abandonResume` 把它放回续跑之前的样子（状态、负责人、结束时刻），只多一代和一条进展：做成了的还是做成了，父步骤不被它挂住。进展和状态是**同一次改动**，状态挪不动就连那句话一起不留。App 自己报进展带 `app: true`：谁名下的步骤都报得上，进展上记作 App 报的；模型的板工具不带它。一条说明（进展、交接、重试）可以是空串，超过 `maxReportChars` 截断、以 `…` 收尾，不整条拒。
- `core/queue.ts` — 本机后台队列（第 18 段）。**跨重启还在**，所以它落盘、用墙钟（单调钟一重启就从头，「今晚三点」会变成「开机三小时后」）。**能不能说「关窗口仍在跑」问的是握手回执里的 `detached`**，不是这一册猜的。一条任务只跑一次；只有明确失败才有限次重试（指数退避，默认 1s → 4s → 16s …、封顶 15 分钟；自建队列经 `QueueDeps.retry` 换，Runtime 自带的那条用默认），结果未知的永远不自动再派；上一个进程死在半路的那一条读回来是待对账。待对账的出口是 `resolveReconcile(ref, "retry" | "cancel")`：只有人明确选了 `retry` 才再排一次（立刻到点），`cancel` 作罢。`cancel()` 叫到正在跑的那一条时触发它那一次的 `AbortSignal`（`QueueDeps.runner` 第二参；Runtime 自带的那条交给 `onQueuedWork(task, signal)`），停下后记 `cancelled`、不重试；跑完了是 `done`，报结果未知仍进对账。`retry` 再排时次数从头算；同一条的两次裁定排队落定（先到的算数，后到的按落定后的状态判，再排过的再叫 `retry` 原样回；等的时候它已又跑过一次的，那个 `retry` 也原样回，不跨过一整跑），裁定先落盘、落了才生效。取消排着的那一条同样先落盘再算（写不下去照实报错、仍排着）；开跑那一笔没写下去时被叫停的，次数全退回、`cancelled` 先落盘，重启读回来不会照跑。**执行器要用任务的 `key`（加载荷）推出稳定的副作用 `inputFingerprint`**：`retry` 之后同一笔外部写在副作用链上回到原来那一笔（已完成或待对账的不会再派），而不是新写一遍。同一轮到点的并发执行，一条等外部条件的不堵后面的；定时器跨过 24.85 天时分段挂接（`armBoundedTimeout`），不提前触发。
- `core/subagent.ts` — 求交、上限、回报。**有效权限 = 父亲 ∩ 请求 ∩ Host ∩ 策略，只收窄**；多要的部分直接不给而不是报错（子任务本来就不知道父亲有什么）；**空名单的意思是「什么都不要」，不是「都给我」**——写成「为空就继承父亲」正好是泄漏；深度与并发超限稳定失败；回报只有摘要和引用，超长就是把全文搬回来，拒。仅在配置转向长度时超长截断后照样送到（113-7 `OM-O03`）。分到的目录根是读写锁：派出时冻住 `sandbox: "read-only"` 的孩子同根共享，会写的独占（`SUBAGENT_ROOT_OCCUPIED`）；这把锁只管 SDK 工作区里的写（`read-only` 沙箱下改文件、跑命令的工具本就不给），App 自带执行器或 MCP 在工作区之外的写不归它管。`wait` 由登记表自己的事件叫醒，超时只挂一个定时器，不按时间片轮询。**终态 ≠ 做对了 ≠ 会话目标已满足**，三件事分开。
- `core/background.ts` — 会话的后台命令登记。上限在 `config.background`（模块默认 `DEFAULT_BACKGROUND_LIMITS`）：`maxPerSession` 一个会话同时跑几条（App > 场景包，未指定或 Infinity 无额外限制）。含已发起而未完成登记的启动，失败立即归还，终态不占用。取不到结束时刻仍保存退出结果，省略 `endedAtMs`。`maxWaitOutputChars` 一次等待或查看交回多少新输出（默认 32,000 字，留最新一段）；不是正数的回默认，小数向下取整、至少 1。`peek`（等待条件 `command` / `output` 看的那一口）和 `wait` 一样同时看 stdout（从游标起）与 Host 仍留着的 stderr，报错写在 stderr 的命令也等得到。Host 按原始字节分别返回 `cursor` 和 `stderrCursor`。App 可传 `cursors`、`stderrCursors` 指定每条命令的位置。只给 stdout 游标的等待登记时从当时的 stderr 起算，两个都省略则从头算。滑窗跳过量各自看 `droppedBytes` 与 `stderrDroppedBytes`。条件观察只持久化两路进度和有界匹配摘要。
- `core/waits.ts` / `core/wait-observations.ts` / `core/external-checks.ts` — 步骤上的等待。外部条件只看不写：检查器单次出错、超时、答非所问记 `unknown`；连着 `maxErrors` 次就停查，这一项记 `failed`（带最后那次的 `checkerError`），由组判定与 `onFailure` 收场，不进对账——在 `until: "settled"` 下它算已落定；到期时外部条件最后一眼还是 `unknown` 的记到期（`expired`）。App 复核不通过（`refused`）仍停查并要对账。`pending` 条件可以指向副作用审批：装配根的读口顺着那一笔副作用当前的审批走，「稍后」仍在等，批准满足，拒绝或调整这一项 `failed`（`WaitSources.pending` 的可选 `denied`）。`core/wait-retention.ts` 清会话时逐页核每条身份都是本主人写的等待（外来或坏的照旧拒），不再因同页其他行在两次读之间变动就整页报冲突；每行的删除仍按它自己的版本号（`expectedAt`）核。
- `core/session-tree.ts` — 会话树（113-7 R5，方案 A）。**树只由两种边连起来**：子任务派出（登记表那一行），和模型经系统工具 `session-create` / `session-fork` 新建（新会话挂在这一跑所在的会话底下）。App 自己建的（`runtime.sessions.create`）和 App 直接分叉的（`session.fork()`）不挂在谁底下，各是一棵树的根。树按根认（`sessionTreeRoot` / `sameSessionTree` / `sessionTreeDescendants`），同一作用域、整棵树停写、`effect-unknown.rootSession` 都按它。模型新建那一种边（`createSessionCreatorLinks`）先进本进程再落盘，和子任务登记同一个 Host 存储（种类 `session-links`，只存两个会话引用），重启读回；落盘失败那次 `session-create` / `session-fork` 报错、模型拿不到新编号。没有这条边的会话就是自己一棵树的根，不做旧行映射。会话被清除时（`purgeOrchestrationRecords`，和它的等待一起），它作为被建的、作为建它的那几行都删掉，盘上不留；它建过的会话从此各自一棵树。会话谱系（等待条件、后台命令、界面目标够得着的「上级 + 自己 + 派出的孩子」）仍只认子任务派出，不含模型新建的会话。边只在这台 Runtime（这个 App 的存储作用域）里记、两端都是本 App 的会话，连不到别的应用（C-11）。读回时一行坏了（形状不对，或整张表读不出）不拦住启动，也不静默少一条边：那条会话（读不出是哪条时为全部）记进 `unplaced`，装配根记一条 `stored-row-skipped`；停写与 `unknownWritesCheck` 把它（按已知的边找到的根）的未知写算进每一棵树，停写时它自己那棵树也算进每一笔未知写，作用域不认它。读与清除都逐行容错（登记表 `list(scope, { onUnreadable })`，只对单行坏了，源级错误照旧失败）：清除会话不因别的坏行失败，清完先装回读到的边、再按盘上此刻的样子复位 `unplaced`（113-7 R4-10）。

113-7 整删了几个零消费者外壳（`PS-12` / `PS-15` / `PS-16` / `OM-O09`）：逐字复制 Session 目标求值的 `acceptance.ts`（完成检查只剩 `session/core/objective.ts` 一份）、重复 `Host.acquireLease` 的 `claim.ts`、`refine.ts`（隔离评审）、`collaborate.ts`（合并策略）、`harness.ts`（外部执行后端登记表与 `runtime.harnesses`；换循环只走 `agent-loop` 槽），以及 `checker-params.ts`（检查器参数形状改由装配根原样交给 `board-wait`、登记时按 schema 宽容核对，不再拿模型结构化输出的关键字子集卡 Runtime 启动）。`CollaborationHost`（`collaboration-host.ts`）不在其列。

## 旧实现做过什么（行为参考）

下面是 旧 `subagent` + `taskboard` + `headless` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

**子 Agent**
- spawn 绑父 session / operation，带预算和幂等键。可指定角色、一次分出几个（fanout）、合成策略 require_all / allow_partial / fail_fast。
- 工人租约：claim / renew / release，状态 active / released / lost。**丢了租约就不能继续当这个子 Agent。**
- 分支 active / promoted / archived，promote 才把结果抬回父侧。人可以 intervene（准备意图、看权限影响、留回执）。
- 结果信封带摘要、结构化结果、引用资源、证据；outcome completed / failed / cancelled / reconciliation_required。

**任务图**
- 节点种类 agent / tool / approval / checkpoint / synthesis，可开始/完成/失败/取消，整板也可取消。
- 依赖是 DAG，dag-reduce 算出谁能跑。失败策略：连带失败、连带取消、或堵住依赖者。
- plan-ingest 把某次 run/turn 的计划图灌进板，带哈希和幂等，避免同一份计划灌两次。
- **两面（任务板重构 T2）**：板存储只有一份实现（`core/taskboard*.ts`，唯一写主人），给出两面。`TaskBoardStore` 是 App 那一面（`runtime.boards`，17 个方法：开板、加步骤、改状态、报进展、重试、放下、交接、取消、删板、读、订阅）；`RunBoard` 是主流程那一面（再加开 / 绑 / 收尝试、预留、等待、接续、续跑与放回、重启读回、还没起跑的续跑记录、核位置这 14 个）。装配根用 `createRunBoard` 建它、拿着它，主流程只经它碰板；`appBoards(run)` 按 `taskboard.ts` 里唯一一份名单（`APP_FACE`）收窄出一个只有那 17 个方法的新对象给 App，主流程的方法运行时就不在上面。没有不经 Runtime 的公开建板入口。
- **落盘（任务板重构 T5）**：板头一行（键、`keepFinished`、格的顺序与下一个格号）加每一步一行（步骤、它的尝试与执行记录、续跑记录），存在 Host 的 `taskboards` 登记里。一次改动只写板头和动到的格（`stamp` 按草稿和原样逐格比身份得出），经 `RegistryStore.putBatch` 一批提交、全成或全不成，每行按自己的存储版本核；裁掉的格事后删它那一行（删不掉留到下次读回时清）。格号在板内只增不复用。读回只认板头列着的格：列着却没有的那张板不读回、行原样留着，经 `hydrate(onUnreadable)` 由恢复记一条 `stored-row-skipped`，键空着；没人列着的格与旧的整板一行都删掉。`remove(ref)` 删板头与每一格，板上还有在跑的就拒（`TASKBOARD_CONFLICT`：那一跑还在的尝试、等人裁定的 `needs-reconciliation` 步骤、挂着的等待或已被认领的接续），没做完但没在跑的步骤不挡；没有那张板照样成功。续跑记录随那一格落盘，重启时一次尝试都没开成的由 `attempt-recovery.ts` 的 `restoreUnstartedResumes` 经 `abandonResume` 放回，孩子在登记表里的权威跟到新的一代。
- 节点有执行代次 `generation` 与有界的 `attempts`（P2b）：代次只在权威换手时加（交接 / 改派 / 取消 / 重试 / 子任务续跑），来自执行的改图带 `scope: { node, generation }`，对不上报 `TASKBOARD_STALE_GENERATION`；`attemptOf(run)` 从 Run 找回节点与尝试；`waiting` / `needs-reconciliation` 两个新状态；明确失败的节点可 `retry`。
- 一跑可以绑在一个节点上（P2c，`startAgentRun({ collaboration })`）：开跑前核节点与负责人，开尝试、Run 绑上、终态收场由 `core/run-collaboration.ts` 编排，板在 `RunBoard` 上提供 `beginAttempt` / `bindAttempt` / `settleAttempt` / `assertScope`；绑定的跑每次改图都带它那一代（`RunBinding`）。`collaboration` 只取 `board` 与 `node`，别的键不看。没定负责人的节点，开尝试那一次写入就认领给开跑的会话（`beginAttempt({ claim: true })`：换代、进展里留一条交接）；开尝试前在同一个同步段里再核一遍负责人并按当时的代次写，准入之后被改派给别人就零写入、零绑定；绑 Run 与把节点带到 `running` 是同一次写入（`bindAttempt({ start: true })`）。后台子代理多于等待条件上限时，已经结束却还没告诉这一跑的排在前面挂上。
- 没绑的跑里 `dispatch-subagent` 与 `board-plan` / `board-revise` / `board-report` 不进名单、直调报 `TASKBOARD_NOT_BOUND`（P2d）。一跑可以只绑板、不持步骤（`collaboration: { board }`），跑中途经 `takeUpStep`（`core/run-collaboration.ts`，模型的 `board-open`）接一步：先收掉手上那一步的尝试，再加步骤（新的）、开尝试、绑上 Run；同一时刻持一步（板存储的 Run → 尝试索引只拒「上一次还活着或待对账」），`board-report` 报持着的那一步，或它直接底下、归本会话、没有活着尝试的一步（板存储按 `scope` 判，和放下同一条范围；T3a）。失败的子步骤可以放下（`abandon`：App 任何一步，或持着它直接上面那一步的 `scope`），放下的不再挡上面那一步成功、不满足依赖；派子任务给孩子一个步骤（`node` 点名，或在自己的步骤底下新建；只绑板、没持步骤时在板顶层，T3b），孩子绑它，没做完的在孩子结束时回到父亲。孩子的权威（`SubagentAuthority`）由 `assertSubagentAuthority` 逐层核到根：根是顶层派出那一跑的尝试，派出时没持步骤的记 `fromBoard`、根就是那张板（T3b）。
- 派出是有序的四步（P2e）：意图（孩子的步骤 + `dispatching` 的尝试）先上板，再问 App 协作口 `admitDispatch`，再起孩子的 Run（同一个开始键，接过那次尝试），Run 绑上去之后才有首个请求；App 拒绝（或抛错、认不出是同意还是拒绝）就把步骤原样退回、尝试记 `refused`、零派出。答复里只有给人看的说明宽容读（超长截断、不是字符串就丢掉，不改判）；预留引用、原因码这类 App 会拿去和自己编号比对的标识原样收，超长或不是字符串照旧按拒绝算（`HOST_FAILED`，零派出），不返回截短的标识（`readDispatchVerdict`，113-7 `OM-O11`；接续的 `startContinuation` 答复同一口径，带了 `refused` 却码不合规整条按 `HOST_FAILED`，不改按 `later` 读）。孩子新建的那一步跟着派出方那一步的失败策略走（113-7 `OM-O07`）；只看得到自己那一步或它上面几步的板事件才去核孩子的任务凭据，别的板、别的步骤的改动不触发。「上面几步」按板上的 `parent` 链走，核凭据按登记表里的派出链走；两处等价靠派出时的不变量（`planStep`：孩子的步骤总在派出方那一步底下、同一块板上），改这条不变量要一起改这个过滤。
- 重启后（P2f）板上没收场的尝试对账：被截断的 Run 底下有结果未知的写（这一跑自己的，或尝试所在会话往下整棵子树——派出的孩子、孙辈与模型新建的会话——里效果链上还开着、不是读的；效果账读不全按有算，`unknownWritesCheck`）→ 尝试与节点进 `needs-reconciliation` 等人裁定；子树里没有未知写 → 尝试 `settled`（`RUN_INTERRUPTED`）、节点回 `blocked`（`retry` / 改派收它）、孩子的步骤交还派出方（113-7 `OM-O10`，底线 #3：纯只读、纯流式中断不进对账）；停放的跑的题过期、被取消或不带答案关掉，按此刻的子树同样判；收场先动节点、再交还、最后收尝试，中途断了下一次恢复照样走完（节点已进对账的，尝试跟着节点收，113-7 R4-10）；Run 其实已结束（终态落盘、收场那一笔没写）同样过 `unknownWritesCheck`：子树里有未知写 → 节点与尝试进 `needs-reconciliation`、不交还，没有 → `settled` 并交还（113-7 R4-10）；读不出的效果记录（可能是未知写的那一条在子树里或说不出归属）与会话树里读不出挂在哪儿的会话的未知写都按有算；绑定之前就断了的 `dispatching` → `refused` 并把孩子的步骤交还派出方；读不清哪些 Run 没结束就不动、留一条痕。若取消已收场却没来得及交还，只处理原帮手同一跑、同一代仍持有的运行中、阻塞或就绪步骤。首次、续跑和恢复都按原派出的步骤归还，保留原尝试结果。写入结果未知时不交还，已答入队的步骤仍留给帮手。只关账，不替节点定成败。
- 说不清的一步不换会话树重做（底线 #3）：开尝试时（`beginAttempt`，起跑、`board-open`、派子任务都从这里过）看上一次真的跑过它的是哪条会话，那条会话所在的树停着写（派新孩子问的同一份 `pausedNotice`）、而这次来的会话不在那棵树里，就报 `EFFECT_PAUSED_FOR_RECONCILE`、零写入。不看步骤是怎么到这条会话手里的（写给角色、交接、改派都一样），也不改步骤和尝试的状态；App 收了口马上开得了。同一棵树里的照常：那棵树自己停着写。按整棵树算，所以那笔写在别的一步里时也先等着。从没被开过的一步（只在上面那一步里顺手做了）不知道谁做过，不在内；`maxAttemptsPerNode` 裁掉的那次也看不到。
- **App 的板规则（`createRuntime({ boardAccess })`，`core/board-access.ts`，任务板重构 T4）。** 谁能读、改哪张板只有 App 说得清（项目、账号 SDK 都不认识），所以这里只有一个问 App 的同步口 `(who, board, "read" | "write") => boolean`，不内置任何判断；不给就是每一张板都可读可写，规则抛错按不许算。问它的只有模型那一侧：板工具（`board-read` 读；`board-plan` / `board-revise` / `board-open` / `board-report` / 放下 / 交接写，在工具面 `taskBoardSurface` 一处问）、派子任务（`SubagentPlacement.planStep` 写）、`board-wait` 等别的板上的一步（`WaitSources.readsBoard`）、会话之间够不够得着（`boardsReach`）。不许就 `TASKBOARD_ACCESS_DENIED`（寄信是 `DELIVERY_SCOPE_REFUSED`），零写入。App 自己调 `runtime.boards`（含 `remove` 删板）是受信的调用方，不问它。规则只收窄，换不掉板自己的规矩（负责人、代次、报告人由 Runtime 填）。
- **跨板交办**走 `board-plan` 点名另一张板：加上的每一步记下 `from`（这一跑持着的那一步，只是指向，不授权），负责人可以写角色（`assignee`）或会话（`session`）；点名的会话要在这台 Runtime 里、规则要许它改那张板（它要在那儿报进展），一组里有一个不行整组零写入；不给规则时任何一条真有的会话都能被点名（同一 Runtime 一个作用域，要隔开就给规则）。发起方可以 `board-wait` 等它（等一步算读）。`session-send` 的交接只在同一张板上换手，规则要许两边都改那张板。
- **派子任务、`board-open` 放下的步骤和开尝试是同一次写入**（`beginAttempt` 的 `add` / `take`，经 `openCollaborationAttempt` 的 `placing`，任务板重构 T4）：新的一步（`add`）连同尝试一起加上；派子任务点名的一步（`take`）连同尝试一起交给孩子，写着的已不是派出方就 `TASKBOARD_NOT_ASSIGNED`。放不上或开不了，板一个字节不动；开了之后起不来的，尝试记 `refused`、新步骤取消、点名的交回。
- **App 的可达判定（`createRuntime({ sessionsReach })`，`core/envelope-scope.ts` 的 `SessionsReach` / `sendReaches`，113 换包前补的一刀）。** 谁能给谁寄信由产品定，SDK 只负责送。给了它时，寄信（模型 `session-send` / `session-inject` 发的各种信、投递箱 `admitScope` 核的 request / notice / reply，App 与模型两条路）够得着 = 同一棵会话树，或它回 `true`；不再看双方在板上有没有持有步骤，于是没占格、没在跑的对话也收得到（信留在投递箱等它下一轮）。同步口；抛错、回的不是 `true`（含 Promise）按够不着：`DELIVERY_SCOPE_REFUSED`、零入队。它只回答够不够得着：信的位置仍按绑定派生，主体与权限不变；两端来自受信的一侧，模型给不了。交接（`handoff`）不受它影响，仍是同一张板上换手；归档、分叉、等信仍按下面的作用域。不给时与原来逐条一致。
- 同一作用域里的会话之间默认互通（113-7 `OM-O06`）：作用域按结构说——同一棵会话树（`sameSessionTree`：同一个顶层会话和它底下的全部子任务，以及这棵树里的模型经 `session-create` / `session-fork` 建出来的会话，113-7 R5），或经任务板够得着（`boardsReach`：双方各在板上持有步骤，App 的板规则 `boardAccess` 许双方改对方持步骤的那张板；不给规则就是都许，任务板重构 T4）；交接是同一张板上换手（两条会话在同一张板上持有步骤、规则许两边都改它），跨板交办走 `board-plan`。投递箱的 `admitScope` 对 agents 受众的 request / notice / reply / handoff（App 与模型两条路）都核这一条，不在作用域里 `DELIVERY_SCOPE_REFUSED`、零入队。信在任务图上的位置是可选的追踪标签。`session-send` / `session-inject` 仍要求绑定，位置从绑定和收件会话派生（收件会话持有几步就取最近活跃的那一步；一步都没有时只有够得着的会话收得到、不带位置）；带了位置的信由投递箱的 `admitScope` 核它说得准（板与步骤在、收件人是那一步的负责人、回信反向、撤回同向），不准就 `DELIVERY_SCOPE_REFUSED`、零入队；交接必须点名自己的未完成步骤。 模型的 `session-archive` / `session-fork` 点名的那条会话也过同一个判据（`modelReaches`：同一棵会话树或经任务板够得着，113-7 R5，C-11）：够不着就 `DELIVERY_SCOPE_REFUSED`，在打开那条会话之前拒，不归档、不分叉；`session-wait` 只读得到自己是一端、或有一端够得着的信。这一跑或被分叉那条会话所在的树停着写（有开着的未知写）时，`session-fork` 按新派出算，报 `EFFECT_PAUSED_FOR_RECONCILE`、不分叉。App 直接调的入口不受此限。
- 板上改动的事实归因（`BoardRunStamp = { run, modelCall? }`，113 换包前补的一刀）：`add` / `rewire` / `reassign` / `abandon` / `report` 收可选 `madeIn`，写进节点的 `addedIn`（新增）、`revisedIn`（最近一次改动；没有 `madeIn` 的改动去掉它）与进展的 `madeIn`。Runtime 的板工具从调用归属（`EffectOrigin.run` / `modelCall`）盖，不读参数；App 自己的调用不给。`modelCall` 与 `steer-read.callId` 同值，App 用它把补充对到格上。随格一行落盘，旧行没有这几栏。
- 任务板键、尝试键和预留引用按原非空字符串保留。输入引用按完整的 Session 和输入编号去重。公开的 `BOARD_KEY_CHARS`、`MAX_BOARD_INPUT_REFS` 用 `Infinity` 表示没有默认上限，消费方不必据此截断。显式输入条数超限时整次拒绝，显式限制尝试为一条时保留最新一次。

**后台调度**
- missed-run-policy：skip / run_latest / catch_up_bounded。
- 夏令时空掉那一小时：skip 或 next_valid；重复那一小时：first / second / both。
- 这几条是调度语义，**防止「错过了就随便补一百次」**。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

## 子任务深度与恢复补充合同

父子登记必须带精确父 Session/Run 身份并可从 Host 事实恢复；真实深度由引擎传递，不能依靠模型输入或幂等键形状。恢复不自动重派：没有可靠终态的孩子（被截断、会话已不在、历史读不出）收成 `failed`（`RUN_INTERRUPTED`），落盘时已记终态的照它的终态；子树里（派出边与模型新建边同一份）有结果未知的写（或效果账读不全、或子树里一条读不出的效果记录可能是未知写）时投影为 `reconcile-required`，停放在题上的等回答交出。**已知保守边界**：(a) `unknownWritesCheck` 按会话子树保守判定（同会话另一跑或模型新建子会话的未知写也会使被截断尝试进对账）；(b) 停放在题上的孩子在问题过期后步骤收为 `blocked`，孩子自身仍需 App 调 `recoverRun` 写下终态。


## 子任务独立目录接入合同

本 Run 显式冻结可分配的已授权子目录，模型只能选择标识；同一根不并发交给两个会写的孩子（只读的可以共享）。受信应用在子执行前接上真实 Run 的观察与审批，不能替换执行链。目录来源随原父子关系恢复，未知副作用不重放。

任务板实现按职责组织：`taskboard-repository.ts` 独占图状态、CAS 和串行持久化；`taskboard-graph.ts` 提供纯图规则，编辑、所有权、进展、尝试、等待、接续和查询经窄仓库口操作；`taskboard.ts` 只连接公开门面。子任务节点放置在 `subagent-placement.ts`，只依赖任务板与会话引用，不依赖装配根。


## Wait 的 Session 永久结束合同

wait 主人保存登记身份、reason、note、检查状态与观察，Session purge 经内部 retention Port 精确清同 canonical Session 的正文。现 Registry CAS 保留无正文身份并拒绝新建复用 ID；不新增表、phase 或清整个 board/queue。Runtime 同步移除 live wait 并 abort 原 checker，持久清理由同一主人执行；不在 Session lane 内等待 checking 链。wait effect 和 continuation 实际派出接受同一 Session generation/current 与持久屏障；checker/App 回调留 lane 外，迟到结果不能写回。hydrate 不调度已 purged 的 wait/continuation，普通 archived 保留。

旧 wait 的 continuation material 将投递写段交同一 Session lane，并在释放前 drain 原 delivery.flush；acceptInjected 自身写口与 App 回调在 lane 外等待。已 purged 后不得新写派生正文；此前合法交付 envelope 不在本清理范围。异步持久失败不重放，见上述短合同的独审补正。

Continuation 的 material 是起跑前置，投递/flush/注入失败沿原 push 或 claimAtStart 返回并停止派出，不改错误码；失败的那一次不缓存，同请求键的下一次 push 或开跑重新放（每一笔按键只放一次，重来不会放两份，113-7 `OM-O11`）。独立子任务写回的附加物失败语义不变。


## 队列首次提交控制

`enqueue(input, { signal, beforeCommit })` 的检查只作用本次接纳，不落盘或交给 timer；未确认保存的同 key 共用 Promise，`find`/`list`/`tick` 不可见。未知保存经原 `TaskRowStore.get` 精确核实并保留身份、输入和真实终态，不能自动重放。无 store 仍先检查，Promise 同步尾检拒绝。App 提供 control、调度参数与当前授权 runner，原 Host/store 可换，未知不重放和未提交不执行不可配置；终端交互归 App，无新槽或阈值。

恢复投影只向原 registry 非 live、缺回报且精确父子/Run 未变的条目补确证终态，保留当前 authority、attempts 和已有回报。子问题停放及原队列接续沿用同一身份与代次边界。

## 只读 Cache-Safe Fork 与子代理动态区提示

- **硬边界**：子代理的 `heldStepNote` 落入 Dynamic `system` 区（保留 `role: "system"` 与 `trust: "instruction"`），避免每步唯一的 `{ board, node }` 污染静态系统缓存；`SubagentRequest.cacheSafeFork: true` 只留 `effectKind === "read"` 的工具（写 / 命令 / 往外送的候选滤掉，不报错），强制 `mode: "plan"`、`sandbox: "read-only"` 与确定性工具排序；读网页算读，父亲开着就留着。同批只读分叉共享同一静态前缀缓存。

定时器只负责唤醒。队列在回调中向 Host 取当前墙钟，忽略被替换或已拆除的回调，唤醒时读钟失败复用现有重试间隔。首次提交后读钟或恢复读钟失败则显式报错，保留原任务；人工重排须先取得有效时刻，失败仍待对账。传入 tick 的非有限时间拒绝执行。App 控制到期时间和执行器，任务内容与返回视图隔离。

子代理的授权以派出时板格代次为准。初派和接续沿同一运行入口监听交接，下钻或回到原格时不能借后来的新代次写入。继续派出后代时同样复核原格和当前格，失效的父跑不能再开尝试或申请准入。

会话目标只读取已授权的任务板快照。绑定节点、本人持有的节点或这次执行造成的变动才计入本次运行的板进展。等待和对账优先。校验器不取得写口。

Host 暂不能起跑时，驱动记录目标会话在本次请求和放回落盘期间的空闲通知。放回后重新校验请求、会话授权和步骤代次，按原键唤醒。其他会话空闲、过期认领或单纯放回不触发重试，重启仍以原板上记录恢复。

任务板用同一条接续的身份、状态、修订号一起做条件更新。公开视图的任务格是按变更生成的只读快照，未变格跨视图共享。标为自动的旧等待不会替新等待申请开跑。会话占用和接续认领顺序见 Session 合同。

等待的 `early`、`startContinuation` 的 `later.again` 与 `held`、`runtime.waits.askAgain` 见[任务板](../../../../docs/product/requirements/engines/orchestration/taskboard.md)：等齐与再问都只在 `core/wait-observations.ts` 的 `judgeEarly` 和 `core/continuations.ts` 里判，App 不另写一套。

等待观察记有原尝试时，接续只取该尝试的回报。即使在等待结束与接续启动之间原步骤已重试，接续也不会等新一轮结束或把它的回报当成先前的结果。

Runtime 级 `config.orchestration.continuationCoalesceMs` 只合并同一会话的自动接续通知，默认关闭（取消、撤权、归档或交接后合并窗口零派发）。已在跑的绑定、手动续跑、显式 all 等待和每一步的请求键不变。首个已认领步骤的 Host 请求可带 `coalesced`。附带步骤只记录同一次有效唤醒，不共享权限或尝试。详见[任务板](../../../../docs/product/requirements/engines/orchestration/taskboard.md)。

**结果交回与归档拦截规则**：
- **跑后已结等待（RR-10）**：Run 结束后才挂上的等待若目标结果已落定，直接收成 `satisfied` 且接续置为 `eligible`（跑内挂上的仍遵循「结果先到」）。
- **已归档会话接续拦截（RR-11）**：接续推送仅面向活动状态会话——推送撞上已归档会话与正在归档同一口径（通过 `createSessionChildAccess().authorize(session, { active: true })` 拒绝）：不问 App、不起新跑、记 `continuation-failed` / `SESSION_NOT_ACTIVE`、接续留在 `eligible`，待会话恢复后按原请求键照常接上（子任务回写与等待恢复照旧收归档会话）。

### 尝试的证据

`RunBoard.recordReceipt` 只供运行编排调用。尝试与板格、代次、会话、Run 相符且仍在执行时，按 effect 串行登记 `NodeAttempt.receipts`。文件取 Host 检查点，命令取命令号及已保存的资源引用。App 只读，沿用原授权读取。记录失败进运行诊断，不能重做已产生的副作用。这是固定的归属规则，没有额外开关或插件。

### 会话交接

交接在 RunBoard 内部串行准备，按实际归属和原代次更新，子代理登记只迁移已核实的父归属和代次。外部 TaskBoardStore 没有 transferSession。未起跑、在等和已认领接续先处理，不杀进程，不授权额外能力。 归属与原子性不可配置，Host 仍可替换，App 选择是否移交任务格，用户交接和删除的决定归 App。

已有终态报告的孩子可随父会话交接，子树未知写由交接入口逐笔核实。没有报告的孩子仍会阻止交接。停写和待对账投影把前驱的未知写计入继任者，`sameSessionTree` 的通信与分叉授权不沿这层关系扩大。

父或已完成的孩子交接时，子代理登记与会话一起提交。`SubagentHandle.session` 指向当前执行会话。若 `runSession` 存在，最近一次 Run 的历史、回执仍在这个前驱里，下一次绑定后指针消失。即使 App 省略 `expected`，续跑也要核对原板格代次。需要重新分配时先通过任务板主人按当前授权安排新尝试。

角色派出的权限上限由实际角色工具名单、任务步骤必需的两项板工具、派出请求、父授权和工作区共同确定。登记和新尝试沿用这份上限。续跑不填的记忆读取、沙箱档与默认工具再与当前角色求交，原来未给的工具不会随改角色出现。App 显式要求超过原上限时明确拒绝。角色偏好模型需要支持本轮显式参数和必需能力。

### 本机队列的调用合同

`runtime.queue` 只让 App 安排、取消、查询、决定待对账项和检查当前到期项。执行结果、重复间隔、期号和恢复见[队列分册](../../../../docs/product/requirements/engines/orchestration/queue.md)。任务工作描述由 SDK 快照，App 提供 `onQueuedWork`，计时器与内部检查队列不交给 App。普通异常不会被当成可重试信号，写入未知不会被当成失败。`everyMs` 与 `maxAttempts` 按任务传入，退避参数归 `config.orchestration.queueRetry`，未设置沿用模块默认。

队列在 Runtime 完成恢复后激活，提交和派发占位由关机屏障保护。墙钟变动后不提前派发，awaitingClock 期间只校时。执行回执按实际调用计数。详见[本地后台队列](../../../../docs/product/requirements/engines/orchestration/queue.md)。

已移除[固定目标树](../../../../docs/product/requirements/engines/orchestration/goal.md)和[独立心跳](../../../../docs/product/requirements/engines/orchestration/heartbeat.md)。会话目标、任务图、持久队列各自只有一个写主人。

关机准备停放时，按这条会话与 Run 查原问题。若来源不可读，记录该 Run 的停放失败并沿原有关闭路径处理，其他 Run 的停放独立判断。

### 等待和后台命令的公开入口

应用只通过 `Runtime.waits.arm({ session, reason, arrangement })` 登记自己的等待，可以给出本会话仍在运行的 `run` 引用让等待随其取消，`cancel(id, note?)` 或 `continueEarly(id, note?)` 由人或应用决定，读取 `get/list/subscribe`。等待编号、检查排程、当前时间、Run 来源和结束事实由原主人传递。过期、关机、清除和已结束等待仍按本模块的状态与失败路径处理。等待所依赖的外部条件、会话、任务板、审批与收件按其主人提供的事实判断。

`Runtime.background` 提供 `get/list/peek/wait/subscribe/stop`。启动走工作区授权和真实命令执行链，不能伪造已运行的后台任务。生命周期管理、关闭和恢复只在装配期接线。继续支持原有 Host、协作口、外部检查器和限制配置，用户的终止选择由应用传入。

组合等待按同一身份、代次与仍在等待的事实派发。外部检查器在恢复和派发前复核版本、只读声明和参数，失去资格的检查进入需核对。截止后到达的输出若无可证实的按时观察，不会倒填成成功。取消和提前继续按已读版本持久化，只有确认终态后才撤销原检查。后台命令的等待从首次读取开始可取消，关闭释放尚在进行的等待，保留已知终态。

子任务登记、接续认领、同一尝试的发布和结束归编排模块。应用从 Runtime 的 subagents 读取、监听、定向发送、取消及接续。首次派发和接续只认当前 Run 的有界回报，登记未成功不能对外发布尝试，不能用回滚中的取消回执改写旧结果。角色及任务约束归 Agent，交接前后仍复核任务格代次。装配根不另存认领表。

等待观察用 fact 区分打印内容、实际退出、进程中断与步骤需对账。展示文字可以调整，不决定状态。后台命令的结束提醒由后台任务登记器按 Session 交出。已确认匹配的输出保留原始时间，滑窗、后续退出和重启不推翻它。只看到输出不能取走后续退出。App 观察或其他会话等待不消费本会话的提醒，同会话工具直接拿到退出结果才消耗。未确认的中断交给对账，明确的退出在同一 Runtime 中只提醒一次。

子运行授权通过登记表内部的 `linkForSession(session, run?)` 查不可变的派出关系。它不提供运行状态投影。会话索引与幂等键、引用共用登记项，交接提交才换会话，接续和回滚直接跟随登记项的当前尝试。祖先按派出时的运行核实。没有第二本状态账或持久化数据。

批量状态投影只取一次未决写和一次会话边。登记表向组合层提供不触发状态刷新的只读关系，避免从待对账查询回调状态投影。单次计算只持有会话集合，不缓存跨调用结果。

派出方提前继续时，仍在执行或排队的步骤按当时的任务板尝试编号记入等待观察的 `source.version`，状态仍为 `pending`，不算已交付。留给本人的问题保留原 `source.ref`。等待提前继续只按板上当代尝试取消对应子任务。异步落板后由登记表复核 Session 与 Run，不能按负责会话猜当前的取消对象。

登记表在已有尝试列表记录每次结束时已确认的待对账提示。恢复回报只重建那一刻的事实，不能拿重启时最新状态反填。现场是否仍需停写始终由当时的效果账决定。

后台命令的输出等待和恢复检查由 BackgroundRegistry 持有观察游标，WaitRegistry 保存条件与已触发事实。按行匹配只经 Runtime 注入的 PatternExecutor，应用传入的正则标志保留，取消或超时不改变命令的执行状态。缺执行器或匹配失败不得被当成已经命中。

停泊登记和恢复检查都按声明的判定条件取结果。`any` 等成功时，确认一项在期限内满足即可停止其他在途观察。`background.peek` 的可选末参 `signal` 取消本次读与匹配，不停止命令。显式 stdout 起点配套的 stderr 位置与首次观察一起保存，过期或未知的命中不能提前结算。

若停泊条件明确给出 stdout 游标，读取失败且无法建立对应的 stderr 起点，在仍需等待时返回 `WORKSPACE_READ_FAILED`，不会挂起或把后来的输出当成旧内容。截止时间由调用方给出。截止、取消或关闭释放在途观察，不替代进程退出事实。

外部条件由应用只读检查器判断。应用可在 `config.waits.external` 里设 `maxParamsChars` 限定序列化参数长度，省略时按声明和实际规则校验。`maxNoteChars` 只管展示说明，默认 400，0 省去内容，Infinity 保留全部。来源引用、版本和拒绝码保持完整，异常只记录原因码。取消、撤权和换代停止等待当前检查，迟回不再写入。检查器应响应 AbortSignal 以释放自身资源。

外部条件按发起 Run 的有效配置登记，App 配置高于场景包。登记时保存具体排程和说明展示预算，重启不借用其他场景的配置。每次实际派发前复查持有、截止、登记版本、只读声明和应用准入，检查器仍对当时的授权负责。

同一轮等待在原登记表依次接收已返回的检查。已报告的授权拒绝先于普通结果处理。条件组已有结论时立即结算并停止其余只读检查，尚未达成时保存各自的观察和下次到期时间，整轮只排一次下一轮。已经结束的等待不接纳迟回。

后台退出由所属会话保管。内部循环先只读待报项，再按实际展示的任务逐个确认。主动等待收到终态时走同一确认入口，其他会话或 App 读取不代为消费。

进入模型准备的任务板接续仍处于 claimed。收到本次派发证据后按原修订记 started，否则离开时按原请求键归还 eligible。

`boards.page` 与 `board-read` 返回同次读取的版本和节点。未传页长时取 50，显式更大页长生效。先在板上定位末项 id，再按当前状态筛选。已被清理的节点作游标时报 TASKBOARD_CONFLICT，刷新后重新翻页。

等待由同一个 WaitRegistry 负责。任务格指定 scope.kind 为 board-step，继续使用 board、node、generation 与原失败和接续设置。App 也可通过 waits.arm 指定 scope 为 { kind: "session", session: session.ref }，外层 session 仍给同一引用。此时不传 Run 和任务格控制项。只在终态发 settled，get/list 可读当前投影，cancel 可撤销。无派活、无续跑、无等待环边。归档或交接结束观察，恢复不会唤醒旧请求。自定义检查器按 scope.kind 读取对应来源，App 原有条件、期限和展示选择不变。

检查器以 App 提供的完整 id 识别。ConditionCheckers.describe(id) 和 list() 共享这一标识，ExternalCheck.checker 传 { id }。若实现不兼容，App 可另发一个 id。来源版本和任务格代次仍有独立含义。恢复按实际数据、拥有者及当前只读声明复核，单纯形状编号不同不影响读取。

等待行只在会话纯观察时关联登记时的最近归档修订。归档与登记回执交错，按已提交的位置退出。重新打开已恢复的会话也不得重排旧观察。该关联不进入工具或消费方参数。

恢复停放题时只按原 Session、Run、题引用与题型判定。读不到题仍保留等待与板格尝试，下次开始或重启会重读。只有原题确认取消、过期或显式完成交接才解停。

启动从板头列出的格恢复。损坏或身份不符的头与格不进入运行态，其他板照常。清单不完整时整轮跳过孤儿回收，避免删除仍归坏头所有的格。

重启时逐条隔离不可读记录并在 Runtime 留下脱敏诊断。局部读取不授权清除、覆盖或自动重放。坏等待绑定的任务格仍等原记录，清除继续严格复核全表。

队列与等待检查按幂等键在各自的存储种类内寻址，公开任务引用独立于存储地址。写入按读回版本提交，未赢得派出权的实例不执行。单行损坏保留原键，其他任务可继续。后台命令只恢复同一身份的记录。

板或等待本身不可读时保留相应等待与接续，不按目标消失结算，不补材料或请求启动，修复原记录后重新打开。

派出时的实际深度随登记写入。恢复结合父链和已记录深度，缺父行不让后代变浅。整类认证失败可在 subagents.unreadable 查看，临时拿不到密钥仍报告源故障。清除前复核版本、可读性和未知写，已恢复的记录须重开装回。

重开时其他实例可能在板和等待两次读取之间完成决定。结算 CAS 冲突由板仓在原写队列内点读该板，板头稳定才采用，复用原等待身份检查，已结算或换绑不再写。持续冲突交原恢复路径。

子任务初次派出和后续尝试在 Run 终态就把步骤交还登记进关机等待范围。续跑报告和交回后的代次同笔写入，按当前尝试核对后才落地。Runtime 关闭会排空已有交接及其登记写入。重启仍核对实际任务板、根授权、子任务和原角色，失配不会自动派发。

子任务使用继承预设中的角色时，`SubagentHandle.packRole` 随登记保存预设 id 与角色名。重启续跑按恢复后的同一预设和角色查本地档案，重新与派发时的权限求交，接纳后更新 `character`。若角色不可用，应用可恢复对应预设后再续跑。同名应用档案不参与代替。直接按应用档案派出的子任务继续按其档案引用解析。

入队的 work.payload 采用可无损保存的 JSON 对象。日期请显式选择时间戳或字符串，映射请转对象或条目，不可保存的输入不入队。查阅、入队回执和运行回调获得独立任务快照，修改其中任何引用不改变队列归属。

任务板按应用键开板。首次提交缺回执时，通过原编号读回同键的初始板头。读回仍失败的键在重试时先核实原编号。跨页读到的孤格清理前复查板头，无法判定则保留。应用仍负责独占存储。

排队任务的会话引用在首次写入前遵循内核精确引用协议。恢复时不可铸成公开引用的行保持占位并单独报告，其余任务继续。

任务板恢复对板头使用与新建相同的引用格式。异常记录保留在盘上并报告 skipped，不影响其他板。尝试展示额度只给一条时保留最近一次，运行关联仍可查询。
