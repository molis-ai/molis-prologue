# 输入回执（二）：会话级持久排队

> 状态：工程通过（2026-10-12；内存 Host 公开入口、真实 Node Host、干净包消费者与变异验证通过；真实 Provider、消费 App 生产入口、用户实操未跑；待采用线整合）。队列项：[控制：停止、转向、排队](../product/requirements/engines/agent/control.md)「输入回执」第 3 条。前一刀 [补充有身份、读到有回执](steer-receipts.md)（S1）是本刀的基础，不重复；后面两刀（处理说明与提醒、任务板与待办引用输入）各一份合同。来源：消费 App Molis Work 输入回执需求书 §6.1 第 4 项、§7，以及用户 2026-10-09 的 D4「一轮结束还有没处理的输入：先询问；会话里可以设成自动」。

## 完成后能做什么

一句话在一跑里没被读到，这一跑结束后它**留在这条会话里**，重启还在；App 也可以在没有合适的一跑时，直接把一句话交给会话排着。下一跑要不要带上它，由 App 明说：

- 一跑结束（完成、失败、取消、停止、重启收口）时还没读到的补充，自动进会话排队，**身份不变**（还是原来那个 `steerId`）。
- App 直接交来的一句：`session.queueInput({ text, key?, source?, about? })`，回执是这一条的 `inputId`。同键同内容只算一次，同键异内容冲突。
- `session.inputQueue()` 看现在排着什么、排了多久、从哪一跑留下来、离开队列的去哪了。
- `session.withdrawQueuedInput(inputId)` 撤回一条还排着的。
- 开跑时 `startAgentRun({ queued: "carry" })` 或点名几条，把它们带进这一跑；**不说就不带**。会话可以显式设成自动（`setQueuedInputCarry("auto")`），之后 App 开的 Agent 跑默认全带。
- 带进去的那几条：在这一跑的账上以同一个身份出现、标着是带进来的；这一跑的第一段被留下的回复把它们记成「读到」。这一跑又没读到，结束时再回队列，身份还是那一个。

SDK **从不因为排队而自己开跑**。

## 原输入身份与接收时间

2026-10-23 的 Memory 来源消费前置沿本队列主人修复，不增加来源账、槽或版本状态机。真实 Node/回环反例中，原时间 1000 的输入两次 carry 后回执变为 3000；`maxInputRecords:1` 裁掉 carried 记录后，取消回队还把原时间持久改为 2000。另一个真实父模型 `steer-subagent` 调用因缺省来源把派生文字记成了 person。

- **公开字段：** prompt、`InputReceipt`、`QueuedInput`、`SettledInput` 与会话 user 投影增加可选 `acceptedAtMs`，只表示首次 Host 收下原件的时间。现 `atMs` 不改为原时间：prompt 仍为本次 Run 事件时间，settled 仍为离开队列时间，queued 保留既有展示时间。
- **单一事实：** 新 queue / steer / 停放回答在原接受主人处写入；既有 InputRecord 和 Run prompt 保存同一原值。carry、取消、重启、裁剪后的回队从原记录/事件复制，不读当前钟补造。内容在同一编号下不可变，消费者以 Session＋inputId 去重，不把新 Run 或 `carried.from` 当成独立来源。
- **旧记录：** 非 carried 的有编号 prompt、从未入 Run 的直接 queued 可由其原 `atMs` 证明接受时间。缺新字段的旧 carried / 从 Run 返回的 queued 不能仅凭其展示时间作证明；无法证明时公开字段省略，后续搬运仍未知。既有历史不重写、来源不倒推。
- **来源：** SDK 内部模型 `steer-subagent` 明确传 `source:"peer"`，经原数据包装入模；App 公开输入的默认 person 保持。普通 opening messages 没有输入编号，不能仅由 user 角色自证本人原件；`about` 也不自动变成已确认纠正。
- **范围与非目标：** 仅修改 Session 的输入记录/回执/对话投影、Model prompt 类型与入账校验、Runtime steer/子任务接线，以及对应公开类型快照、测试和合同。不改模型协议、队列许可、撤回/CAS、自动唤醒、来源提炼或 Molis。
- **四层与验收：** 原身份/来源/时间保真不可配置；无新可替换槽，仍沿现 queue/Run；保留数量由现 session config 控制，带入/撤回由 App UI 决定。真实公开 Runtime＋Node＋回环覆盖直接 steer/queue、两次 carry、取消、重启、记录裁剪、撤回、同键重试及模型 peer 转向；旧字段缺失保持可读且不伪造时间。最后运行类型、相关回归、完整 quality 与独立安装包。

状态：工程验证通过（2026-10-23；Node 24.19.0 / pnpm 11.9.0，仓库声明 Node 24.14.0）。新增真实 Node 专项 10 项、相关 10 文件 102 项通过，含真实 SIGKILL、旧输入缺字段、停放回答及导入/导出；完整 `pnpm quality` 的 67 文件 679 项、API/结构/文档、通用干净包与 Rust 门通过，输入队列专用独立安装包亦通过真实 HTTP/磁盘重开。旧实现原 7 项反例失败，新字段与 peer 修复后通过。真实 Provider 与消费 App 接线不由本片代验。

## 混合补充的本人原件

2026-10-23 Memory 来源消费前置：App 把本人补充与文件、@引用等材料合成 `source:"app"` 正文时，来源消费仍需精确读取本人原文。沿既有输入身份、InputBook 与 Run prompt 保存原件，不新增来源账、正文表、槽或形成路径。

- **公开输入：** `SteerInput`、`QueuedInputRequest` 可带 `original:{text,source:"person"}`，仅允许外层显式 `source:"app"`。这是可信 App 的来源声明，不是 SDK 证明了真人或授予 Memory 权限；消费 App 仍须由其 Host 核验。纯 person 输入缺省行为不变，peer 不能附原件，模型系统工具不接此字段。
- **身份与快照：** 原件与外层正文共用同一个 Session/inputId、首次 `acceptedAtMs`，不另铸原件版本。接收前复制并冻结普通数据，拒绝访问器；有原件时同键指纹包含原文与来源，缺省沿旧算法。同键换原件冲突，零接收/零写。原件不是语义 explicit 证明，`about` 不解释为纠正。
- **保存与复制：** queued 记录、Run prompt、InputReceipt 和用户对话投影保留原件；carry、取消、重启及 InputBook 裁剪后由 prompt 重建 queued 都只复制。carried/withdrawn/delivered 的 InputBook 终态记录仍无正文。旧无原件数据不猜、不补，精确定位入口不变。
- **入模边界：** 仍只发送外层 text/source，原件不额外进 TakenSteer、模型消息、摘要或工具参数；回执持有原件不等于模型另读一次。现 grant、撤回、CAS 和读取许可不变。
- **有界配置：** 唯一 `config.session.maxInputOriginalChars` 默认 100000，沿 Session 与 Agent 控制面装配；只限制新接收的原件，不改变既有外层正文限制。超限拒绝、不截断；下调限额不损坏已接受记录的读取。默认来自当前最长消费输入，App 可调整；原身份、来源限制和不额外入模不可关闭，UI 仍归 App。
- **格式保护：** 仅含原件的 InputBook 安全体用 `{formatVersion:2,inputRecords}`，Run 账用 `{formatVersion:2,events}`；新读者兼容旧 `{records}` / events 数组，未知版本拒绝。含原件的 Session 导出用 version 2，新读者兼容 version 1，version 1 不接受偷带原件。无原件仍沿旧格式，不迁移历史。旧包相关 carry/recovery/import 因不识别正文格式而拒绝，避免读改写丢原件；不声称所有旧 SDK 无关写都停止，不借 App ledger 保证其它 SDK 消费者。
- **范围：** Model 类型、输入身份/校验；Agent control；Session input-queue/queued-inputs/input-receipts/conversation/export；Runtime config 与既有输入装配；必要公开导出/API 快照和测试；本文、三个模块 README、唯一队列。不改 Memory formation、Provider、Host 或消费 App。
- **验收：** 真实公开 Runtime、Node、HTTP 覆盖 steer/queue、两次 carry、取消、裁剪 fallback、重启/进程中断、撤回、key 冲突、深快照、peer/非法/超限零写、外层模型正文与原件分离、导入导出。实际上一版包验证相关读改写/恢复/导入拒绝且持久原件不变；完整 quality 与干净安装验证后才称工程通过，不代消费 App/真实模型/真人验收。

本刀工程验证通过（2026-10-23）：真实 Node/HTTP 6 项、既有输入队列与强杀恢复 13 项、完整 quality 684 项及干净安装通过。实际 PR92 包对队列读写/设置、Run 回放/导出、v2 导入拒绝，6 入口零提交；其中断恢复会先取消 1 个独立 Pending，再拒绝新事件封套，InputBook/Run 原件字节未变，新包仍能恢复。运行环境 Node 24.19.0（仓库声明 24.14.0）、pnpm 11.9.0；真实 Provider、消费 App 采用和真人验收未运行。

## 按输入身份定位原件

2026-10-23 Memory 来源消费前置：Molis 以 actor/Session/inputId/version 识别独立原件，不能把 Run/job 当作来源身份。当前 `inputQueue()` 只投影 queued/carried/withdrawn，直接补充到 Run 的带键输入已由同一本 InputBook 的 delivered 记录保存归属，但未公开；消费 App 因此无法在重启后精确重读，只有遍历整条会话或另造索引。当前必须的是公开现有定位事实，不是新建存储或更改形成策略。

- **公开入口与主人：** `session.locateInput(inputId)` 经现 SessionInputQueue 读取同一 InputBook，返回 `SessionInputLocation | undefined`。queued 返回 `{ state: "queued", input: QueuedInput }`；withdrawn 返回 `{ state: "withdrawn", inputId }`；carried/delivered 有归属时返回 `{ state: "run", inputId, run: ExactRef<"run"> }`。Run 正文、首次时间及读到/撤回状态仍由原 Run 回执读取，定位不是来源批准。
- **现有职责归位：** Session 的输入命令与投影合同统一声明为 `SessionInputs`，现 SessionInputQueue 交付同一 `surface`，Session 直接组合。它仍是原写主人和原 InputBook，不增转发层、状态或存储；其余 Session 生命周期不动。
- **边界与复杂度：** 同 Session 精确查找，不枚举其它 Session 或历史 Run，不加表、索引、缓存、body 副本、槽或版本迁移。保留窗口裁剪、旧无键已送达输入、尚未落定的直接补充、缺 run 的记录均返回 unknown (`undefined`)，不猜来源或从旧 Run 复活已撤回队列。当前 Run 可由 App 已有当前轮引用精确核验；本口不遍历活跃/历史 Run。
- **四层：** 同 Session 主人及不伪造事实是硬边界；沿现 Host 存储无新插件；保留窗口仍由 `config.session.maxInputRecords` 决定；展示未知、撤回或继续是 App UI 决定。这个读取不改变排队、消耗、撤回、自动开跑或 Memory 权限。
- **失败/恢复：** 非字符串或空 id 使用已有 `SESSION_INPUT_INVALID`；purged Session 保持原读拒绝；读取故障如实失败。等待当前已开始的终态提交，与 `inputQueue()` 一致；定位本身不调用写门。重开后只读现存输入账。
- **2026-10-24 永久清除屏障补充：** 与 [Session 永久清除的原决定恢复](memory-strategy.md#session-永久清除的原决定恢复) 同步：`inputQueue` / `locateInput` / `knownInputKeys` 沿 Session 同一读取窄口，在输入账读取前后核 canonical Session 元数据和生命周期 proof。Queue 先做本地参数/状态校验，非法定位 id 与已知 purged 句柄仍零 I/O；旧 active 句柄不能跳过持久结束屏障，`knownInputKeys` 在刷新后仍要求 active。正常定位只增加同一 Session 的两次元数据 get，InputBook 仍为一次 get、一次 readSecure；不读 Session 正文、Run，不 list、不写、不走历史回退。输入账读取失败直接传播，无正文交付或历史回退。此为本片合同调整，验证结果由永久清除切片统一记录，不沿用上一次工程通过结论。
- **允许路径：** `session/core/{input-queue,queued-inputs,session,index}.ts`、`session/api/index.ts`、SDK根导出、对应行为/真实Node测试及公开快照；本文、Session README 与现执行队列。
- **验收：** 真实 Runtime/Node/HTTP 完成 keyed direct steer 后重启能精确定位；排队、carry、再次取消回队、撤回均返回当前状态；陌生/跨Session/裁剪 id unknown，未知读零写；输入类型/清除拒绝保持。相关回归、完整 quality、干净安装公开入口通过后才称工程通过，不代 Molis形成、实际Provider或用户验收。
- **工程验证（2026-10-23）：** 新定位专项 5 条真实 Node/HTTP 用例通过，含终态提交屏障与存储调用观察（定位只读同一 inputs 记录、不读 Run、不枚举、不写）；原身份/时间 10 条回归通过。完整 `pnpm quality` 通过（68 文件、684 条稳定测试，干净包与 Rust 检查）；额外 tarball 离线安装沿原 `input-queue-consumer.mjs` 验 queued/withdrawn/run 定位、carry 和磁盘重开。运行 Node 24.19.0 / pnpm 11.9.0，仓库声明 Node 24.14.0；无真实 Provider 或 Molis 形成验收。

## 当前问题与证据

- **没读到的话只剩一句「未确认应用」。** S1 之后，终态时没读到的补充只在下一跑 `history:"session"` 的历史里，以人的原话加一条 `steer-application-unconfirmed` 出现（`context/core/conversation.ts` 的 `historyFromTurns`）。它既不在任何队列里，也没有「要不要处理」的决定点。
- **历史可见被当成了获准消费。** 正因为原话以人的身份留在历史里，任何一次带 `history:"session"` 的后续跑都会让模型看见并照做——包括子任务完成后 SDK 自己发起的唤醒续跑（`agent-run-collaborators.ts` 的 `wakeRun` 用 `history:"session"` 和父跑原来的开始输入）。人没同意，这句话就被消费了。
- **没有活动 Run 时 App 交不进来。** `control.steer` 对已结束的跑报 `RUN_NOT_RUNNING`（原话「keep the input for a new run」），SDK 没有地方收着它。
- **键只在一跑里。** S1 的键表在控制面里，跨 Run 不去重（S1「不包含」第 2 条明写留给本刀）。
- **终态落盘是两笔。** Run 记录写成终态、再把它记进会话目录（`session.ts` 的 `recordTerminal`）。本刀不改这两笔，只在它们**之前**先把没读到的入队：崩在任何两笔之间，要么那一跑在盘上仍是未结束的（收口时再入队一次，不重复），要么已经入队。

## 调用链与写主人

```text
一跑走到终态
  → Session.recordTerminal：先写输入记录（没读到的入队，带键的进键表），再照旧写 Run 终态、记进会话目录
重启收口 recoverRun
  → closeInterruptedRun：同一批里同样入队
App → session.queueInput / withdrawQueuedInput / setQueuedInputCarry / inputQueue
  → Session 写链（同实例串行，跨实例按版本 CAS）→ 输入记录（加密正文）
App → startAgentRun({ queued })
  → 编排：读输入记录（设置、排着的、键表）→ 决定带哪几条
  → 控制面起头：带进来的记为「已放进上下文、待读到」；已知的键进键表
  → 开场：历史 → 本轮包 → 带进来的几条（人的原样、应用/同伴的按数据包裹）
  → Session.startRun(…, { carry })：写链内核一次都还排着 → 写开始记录 → 再核一次，与注入消费同一批写「已带走」；失败撤掉开始记录
子任务唤醒续跑 wakeRun → startAgentRun({ queued: "leave" })：一律不带
```

- **输入记录的写主人是 Session**（`session/core/input-queue.ts` 定形状与纯规则，`session.ts` 只接写链）。一条会话一份，种类 `inputs`，正文加密；明文元数据只有会话身份、条数和自动设置，**不含任何正文**。
- **「读到」仍只由循环报**（S1 不变）。带进来的那几条由装配根交给控制面起头，循环照旧在回复被留下时调 `noteReplyKept`。
- **决定带不带归 App**（D4 的询问、逐条处理、界面），SDK 只收结果；「自动」是 App 交给会话的一个已决定的设置，不是 SDK 替人决定。
- **历史投影**（Session 的 `conversation()`）照旧给 App 完整事实，只在 user 条目上多标 `unread` 与 `carried`；**入模渲染**（Context 的 `historyFromTurns`）对没读到的那几条只留一条不带正文的说明。

## 四件事分开

| 事实 | 谁写 | 授予了什么 |
|---|---|---|
| 历史材料：一句话出现在某一跑的账上 | Session（事件账） | 什么都不授予。没读到的那几条在后续入模历史里**只剩一条不带正文的说明**，不以任何身份把原话交给模型 |
| 读到回执：某次被留下的回复带着它 | 循环（S1） | 只说明那一跑读到了。不让它在别的跑里再出现，也不触发任何东西 |
| 子任务完成：孩子交回、父亲被叫醒 | 编排（写回、唤醒） | 只交回孩子的结果（注入区）。唤醒续跑一律 `queued:"leave"`，会话设成自动也不带 |
| 获准消费：这一跑带上排着的输入 | App（开跑时 `queued`，或会话设置 `auto` 下 App 开的跑） | 只有这一种。带走在开始记录之后、再核一次才写，失败撤掉开始记录；一条只被一跑带走 |

## 四层

- **硬边界：**
  - 不自己开跑。重启、收口、入队、子任务完成都不开新的一跑。
  - 没有明确授权不消费：默认 `ask`；`auto` 只作用于 App 开的 Agent 跑；子任务唤醒续跑一律不带。
  - 没读到的话不以任何身份进后续模型历史，只有被带进来的那一跑以它原来的来源入模（人的原样，应用 / 同伴的数据包裹，同 S1）。
  - 输入不静默消失：终态、取消、失败、重启收口时没读到的都进队列；入队写在终态之前，进不去就整个终态落盘失败（`onLedgerFailure`），那一跑在盘上仍是未结束的，收口时再入队。
  - 同键同内容只算一次，同键异内容冲突，零变化。
  - 一条只被一跑带走：在 Session 写链里只带走此刻还排着的那几条、按版本提交；开跑途中被撤回或被别的一跑带走的那一条这一跑不带（113-7 R4-13），装配根按 Session 交回的「真正带走的那几条」打开场——撤回的那一句不进模型，开跑照常。
  - 正文只进加密体，不进明文元数据。
- **可替换：** 无新槽。自定义 `agent-loop` 不调 `noteReplyKept` 时，带进来的那几条结束后照样回到队列——如实，不是猜。
- **App 可配：** `config.session.maxQueuedInputs`（默认 100，排着的上限，只限 App 直接交来的；一跑留下的不受它挡，不能因为满了就丢人说过的话）；`config.session.maxInputRecords`（默认 1000，已离开队列的记录与键表保留多少条，超了丢最老的，键的去重窗口就是这么长）。
- **用户可调（归 App 界面）：** 带不带、带哪几条、撤回哪条、这条会话要不要设成自动。

## 包含

- Session（公开）：
  - `queueInput(input: QueuedInputRequest): Promise<QueuedInputReceipt>`，`QueuedInputRequest = { text, key?, source?, about? }`（校验同 S1 的补充：正文非空，键与指向是一个寻址片段——收的时候和落盘读回时是同一条规则，来源三选一），回执 `{ inputId, replayed }`。新铸的编号是 `input-<Runtime id>`，与补充编号同一个身份空间。
  - `inputQueue(): Promise<InputQueueView>`：`{ carry, queued, settled }`。`queued` 每条 `{ inputId, text, source, key?, about?, atMs, acceptedAtMs?, from? }`，`from` 是留下它的那一跑 `{ run, applied, endedBy }`；`settled` 每条 `{ inputId, outcome: "carried" | "withdrawn", run?, atMs, acceptedAtMs? }`。
  - `withdrawQueuedInput(inputId)`：排着的撤回；已撤回的再撤回原样成功；带走了的、不认识的报 `SESSION_INPUT_NOT_QUEUED`，零变化。
  - `setQueuedInputCarry("ask" | "auto")`。
  - 装配根用：`knownInputKeys()`（开跑时给控制面的键表起头）；`startRun` 第三个参数 `{ carry?: readonly string[] }`。
- `startAgentRun` 输入加 `queued?: "carry" | "leave" | readonly string[]`。不给按会话设置；点名的每一条必须正排着，否则 `AGENT_START_INVALID`、零变化。
- 控制面 `createAgentControl` 第三个参数 `seed?: { applied?, keys? }`；键的比较改用 `inputFingerprint`（Model，和 Session 的键表同一个算法）。
- `ModelEvent` 的 `prompt` 加 `carried?: { from?: string }`；`InputReceipt` 加 `carried?`。
- 会话的 `ConversationFact` / `ConversationUserMessage` 的 user 条目加 `unread?: true`、`carried?`。
- Context `historyFromTurns`：没读到的那几条换成 `{ kind: "input-unread", steerId }` 的说明，不带正文、不带它的 `steer-applied` 说明；带进来的那几条读到后以原文入模，跟一条 `input-carried` 说明。原来的 `steer-application-unconfirmed` 说明被它取代（「收下但没放进上下文」是「没读到」的子集）。
- 唤醒续跑显式 `queued: "leave"`。
- 终态：没读到的先入队再写终态；重启收口与终态、目录同一批里入队；开跑：开始记录之后，注入消费与带走排队同一批，失败撤掉开始记录。清除会话一并清掉输入记录。
- 错误码 `SESSION_INPUT_INVALID`、`SESSION_INPUT_NOT_QUEUED`、`SESSION_INPUT_QUEUE_FULL`。
- 配置 `config.session.maxQueuedInputs`、`maxInputRecords`。

## 不包含

- **处理说明与提醒**（第三刀）、**任务板与待办引用输入**（第四刀）。
- **自动开跑。** 任何情况都不。
- **分叉与导入不带队列。** 和打开中的批准一样，排着的输入属于原会话的那一条线；分叉出的会话在历史里看到的是不带正文的说明。导出包里也没有队列。
- **跨方式同键并发。** 同一个键在同一跑进行中先 `queueInput`、再作为补充交给这一跑：开跑时的键表看不到它，两条各有完整回执，终态合并时补充那条不再重复入队，但若它已被读到，排着的那条仍在——这是 App 用错键，本刀不加跨方式的实时锁。跨 Runtime 实例的同类并发同理，只靠存储版本兜住「不覆盖」。
- 插件化、新槽、新模块。

## 允许修改路径

- 代码：
  - `packages/sdk/src/session/core/`：`input-queue.ts`（新）、`session.ts`、`records.ts`、`run.ts`、`run-journal.ts`、`recovery.ts`、`conversation.ts`、`input-receipts.ts`、`index.ts`；`session/api/index.ts`。
  - `packages/sdk/src/model/core/`：`types.ts`、`input-identity.ts`（新）、`index.ts`；`model/api/index.ts`。
  - `packages/sdk/src/agent/core/control.ts`、`agent/core/index.ts`、`agent/api/index.ts`。
  - `packages/sdk/src/context/core/conversation.ts`。
  - `packages/sdk/src/composition/core/`：`start-agent-run.ts`、`agent-run-launch.ts`、`agent-run-admission.ts`、`agent-run-collaborators.ts`、`agent-run-inputs.ts`（新）、`runtime.ts`、`config.ts`、`assemble-storage.ts`（若会话依赖在那里组装）。
  - `packages/sdk/src/kernel/core/error.ts`；`packages/sdk/src/index.ts`。
- 测试：新增 `packages/sdk/test/input-queue.test.ts`、`packages/sdk/test/input-queue-node.live.test.ts`、`packages/sdk/test/fixtures/input-queue-consumer.mjs`；受影响的既有用例（`run-recovery.live.test.ts` 的未读补充入模断言、public-surface 快照），每一处在验收记录里写明为什么变。
- 文档：本文件、`control.md`、`requirement-order.md`、`docs/slices/README.md`、`session/README.md`。

## 正常 / 失败 / 取消 / 恢复

对应消费 App 需求书 §7 的几行：

- **正常：** 一跑里两条补充，一条读到、一条没读到就完成了（或被取消）；没读到的那条进队列，`from.applied` 分得清「一直在队里」与「进了上下文没等到回复」。App 不说带，下一跑的请求体里没有它的原话，只有一条说明；队列不变。App 说带，下一跑请求体里有它，账上是同一个编号、标着带进来，第一段被留下的回复之后是「读到」，队列里它变成「已带走 → 那一跑」。
- **轮次刚结束时发补充（竞态）：** `control.steer` 报 `RUN_NOT_RUNNING`；App 用同一个键 `queueInput`。若那条补充其实已经落账（回执丢了），终态合并后键表里有它：同内容回原编号、`replayed: true`，不多一条；终态合并还没写完时先进了队列，合并时补充那条不再重复入队。
- **页面断线重发：** 同键同内容回原编号，账上和队列里都只有一条；同键异内容 `RUNTIME_IDEMPOTENCY_CONFLICT`，零变化。
- **失败：**
  - 正文空、键或指向不是一个寻址片段、来源不认识：`SESSION_INPUT_INVALID`，零变化。
  - App 直接交来的已满：`SESSION_INPUT_QUEUE_FULL`，零变化。一跑留下的不受这个上限挡。
  - 撤回不在队列里的：`SESSION_INPUT_NOT_QUEUED`，零变化。
  - 开跑点名一条不在队列里的：`AGENT_START_INVALID`，零变化、零出网。
  - 开跑途中那几条刚被撤回或被别处带走：这一跑不带它们、照常开跑，模型看不到它们（113-7 R4-13 起不再 `STORAGE_CONFLICT`）。
  - 输入记录写不下去：终态落盘失败（与原来的终态落盘失败同一条规则：`onLedgerFailure`，回放不出来但有人知道，盘上那一跑仍是未结束的）；开跑时带走失败，撤掉开始记录，什么都没派出去。
- **取消：** 带进来的那几条在一跑里被取消时还没读到，终态时回到队列，身份不变，`from` 指向这一跑。
- **恢复：**
  - 真实子进程收下补充后被 SIGKILL：重开后、收口前，队列里还没有它们（那一跑在盘上是未结束，回执是「已接收」）；`recoverRun` 收口那一笔里它们进队列，`endedBy` 是 `failed / RUN_INTERRUPTED`；收口零模型调用、不开新的一跑。
  - 队列落盘后关掉 Runtime、用同一块盘重开：`inputQueue()` 一致；键表照样去重。
  - 带着排队输入开跑后被 SIGKILL：收口时它们又回到队列，编号不变。
  - 子任务完成唤醒父亲：队列原样、唤醒那一跑的请求体里没有排队的原话，会话设成 `auto` 也一样。

## 验证与完成标准

1. 两份 `tsc`；SDK 构建。
2. `vitest run`：新增 `input-queue.test.ts`（内存 Host，公开入口）；S1 的 `steer-receipts.test.ts`、`agent-control-settlement.live.test.ts`；会话续接、Run 恢复、子任务写回、AskUser 的既有用例。
3. **公开入口证据**（内存 Host）：
   - 没读到的进队列、读到的不进；`from.applied` 与 `endedBy` 正确；
   - 默认不带：下一跑（含 `history:"session"`）请求体里没有原话，只有不带正文的说明，队列不变；
   - 带：请求体里有、账上同编号且标带进来、第一段留下的回复后读到；队列里成「已带走」；只带一次，第二跑再要带同一条报错；
   - 点名带一部分、撤回一部分；
   - `auto` 下 App 开的跑全带；子任务唤醒续跑不带；
   - 键：同键同文回原编号（队列内、跨 Run、落账后丢回执再排队三种）；同键异文冲突零变化；开跑后以已知的键再作补充回原编号、不进账；
   - 并发两跑抢同一条：一跑成、一跑 `STORAGE_CONFLICT`，模型只见一次。
4. **真实 Node Host**（`input-queue-node.live.test.ts`，回环真实 HTTP 流、真实磁盘）：
   - 队列与设置落盘后关 Runtime、重开一致；重开后带上，真实请求体里有原话、账上同编号；
   - 真实子进程收下补充后 SIGKILL，新 Runtime 收口那一笔里入队，`RUN_INTERRUPTED`，零模型调用；之后不带续跑请求体里没有原话，带上续跑有；
   - 子任务唤醒续跑（真实磁盘 Session）不带排队的原话。
5. **干净包消费者**：本轮构建后 `pnpm pack`，独立临时目录离线安装，`input-queue-consumer.mjs` 只 import 已安装的公开包，真实 Node Host + 回环 HTTP：入队、去重、冲突、撤回、关掉重开后队列一致、带上后请求体有原话且回执同编号读到、不带时没有。
6. **变异**：去掉「默认不带」（默认改成全带），默认不带用例必须变红；去掉入模历史里的正文隐藏，历史材料用例必须变红；去掉唤醒续跑的 `leave`，子任务用例必须变红；终态落盘去掉入队，没读到的入队用例必须变红。
7. 真实 Provider：本机无 Key 时写「未跑」。

## 实现中的取舍（2026-10-12）

- **落盘没有改成一笔。** 起初把终态写成「Run 终态 + 目录 + 输入记录」一次 `commitBatch`、开跑写成「开始记录 + 注入消费 + 带走」一次，三条既有用例（终态提交失败、终态提交中续聊、并发开跑只消费一次注入）挂在 `storage.commit` 上做故障注入，换了写法就测不到。合同要的是「输入不丢、只带一次」，靠**顺序**就够：没读到的先入队、再写终态（崩在中间，盘上那一跑是未结束的，收口时再走一遍，已经排着的只刷新 `from`）；开始记录先落、再与注入消费同一批带走（带走前再核一次，失败撤掉开始记录）。所以「会话目录与终态账两笔之间崩溃」这个旧缺口仍在，不归本刀。
- **收口要能重复走。** 一跑之后已经离开队列的（带进了别的一跑、撤回了）不被迟到的收口改回去；带进了**这一跑**又没读到的才回队列。
- **入模历史只看账。** 没读到的正文不进后续模型历史，判据只有「这一跑里有没有 `steer-read`」，不查队列——分叉、导入、旧账一样处理。代价：S1 之前的旧账没有读到事件，里面的补充在续聊历史里也只剩说明。消费 App 目前只装在开发机上，按它「不兜底历史取值」的规矩不加兼容。
- **自动设置在 SDK 会话里。** D4 的「会话设成自动」是 App 交来的已决定结果；放在会话里，App 的几个入口（页面、助理、MCP）看到同一份，子任务唤醒不带也在 SDK 一处保证。
- **换基点。** 按统筹要求从 `feature/handoff-input-receipts-s1` 的 S1 换到采用线的干净 S1：`edb8ec86` = `c4b9fde3` + S1 `4acfb445` + main `69ccfa94`。`c4b9fde3` 带来「让出的续跑可以归 App」（`onYieldSettled`）：那条路 SDK 不开跑，由 App 开、由 App 说带不带；SDK 自己叫醒的那条仍是 `queued: "leave"`。代码零冲突，只有两份索引文档的文字冲突。

## 验收记录（2026-10-12）

### 工程通过

- `pnpm exec tsc -p tsconfig.typecheck.json`、`pnpm --filter @prologue/sdk run build`：通过（换基点后重跑）。
- 新增 `input-queue.test.ts` 10 条（内存 Host，公开入口）：没读到的两条进队列、编号不变、`from.applied` 分得清，读到的不进；默认不带时请求体没有原话、只有两条 `input-unread` 说明、队列不变；说带时原话在本轮任务之后、只出现一次，账上同编号标 `carried`、第一次被留下的回复读到、带进来的撤不回（`AGENT_STEER_ALREADY_APPLIED`），队列成「已带走 → 那一跑」，再点名带它 `AGENT_START_INVALID` 且零出网，之后续聊里它以原话加 `input-carried` 说明出现；带进来又没读到回队列、时刻是最初那一刻；点名带一部分、撤回幂等、带走后撤回与不认识的都 `SESSION_INPUT_NOT_QUEUED`、提交后改调用方对象不影响；`auto` / `ask` / 显式 `leave`；同实例与跨实例两跑抢同一条，一跑 `STORAGE_CONFLICT`、模型只见一次、无遗留未结束跑；键：队列内、跨 Run、补充落账后回执丢失再排队三种都回原编号，开跑后以已知的键作补充回原编号且不进账，同键异文冲突零变化；不合法 `SESSION_INPUT_INVALID`，满了 `SESSION_INPUT_QUEUE_FULL`，一跑留下的不受上限挡。
- 新增 `input-queue-node.live.test.ts` 3 条（真实 Node Host、真实磁盘）：回环真实 HTTP 流上停下留两条、再排一条、设 `auto`，关掉 Runtime 同盘重开后 `inputQueue()` 完全一致、键表照样去重；`auto` 下开跑真实请求体带着三条原话（应用那条是数据包裹）、原话只出现一次，回放账上同编号、读到点名真实那一次调用。真实子进程收下两条补充后 SIGKILL：收口前队列为空，收口那一笔里两条入队、`RUN_INTERRUPTED`、零模型请求、不开新跑；之后不说带的续跑请求体没有原话，说带的有、读到。真磁盘上父跑让出、孩子完成后 SDK 叫醒父亲：会话 `auto`、父跑当初 `queued: "carry"`，唤醒那一跑请求体里没有排队的原话，队列原样，`ledgerFailures` 为空。
- 既有用例一处预期变化：`run-recovery.live.test.ts` 的「steer：强杀后的新请求…」原断言两条未读补充以原话加 `steer-received` / `steer-application-unconfirmed` 进续聊请求；本刀起改为断言原话**不在**请求体、有两条 `input-unread`、三种旧说明都没有，并且两条在队列里、`from` 为 `RUN_INTERRUPTED`。比原来更严，不是放宽。`public-surface` 快照有意更新，只多 `InputQueueView`、`QueuedInput`、`QueuedInputCarry`、`QueuedInputReceipt`、`QueuedInputRequest`、`SettledInput` 六个类型名。
- 换基点后定向回归 32 个文件 317 条通过：S1 两份、S2 两份、控制面三份、Run 恢复、续聊两份、会话投影与注入、子任务写回两份、AskUser 两份、会话生命周期、工具历史、App 条目、终态、公开面、导入终态、结构守卫、长会话、回退、目标、元数据、迁移守卫等。
- 变异（各自复原后确认源码无残留）：默认改成全带 → 4 条红；去掉入模历史的正文隐藏 → 5 条红；去掉唤醒续跑的 `leave` → 1 条红；终态不入队 → 7 条红；收口不入队 → 2 条红；带进来的不在控制面起头（读不到）→ 3 条红。
- 干净包：换基点后构建、`pnpm pack`，在仓库外的空目录 `file:` 依赖 + `pnpm install --offline --ignore-scripts` 安装（`node_modules/@prologue/sdk` 指向 pnpm 存储里的 tarball 副本，不是源码），`input-queue-consumer.mjs` 通过（入队、去重、冲突、撤回、关掉重开一致、不带时没有原话、带上后同编号读到、带走后再点名起不来），S1 的 `steer-receipts-consumer.mjs` 同包通过。
- SDK 全量：换基点前一次 330 个文件，3653 条通过、15 条失败、20 条跳过（缺 Key / 环境）。15 条中 12 条单独重跑即过；另 3 个文件（`app-mode-surfaces.live`、`checkpoint-review.live`、`observability-exporter.live`）在**换基点前的干净基线工作树**（不含本刀）上同样间歇失败（基线 3 次中 1 次失败，本分支 3 次中 2 次），是整机负载下的计时问题，不是本刀引入。换基点后全量：见下一条。
- 换基点后 SDK 全量：330 个文件，3644 条通过、28 条失败、20 条跳过；失败集中在 12 个文件，全部是真实进程 / 命令 / 计时类 live 用例，抓到的机器负载均值在 30–76（其他会话同时在构建）。把这 12 个文件在**同一台机器、较低负载下**单独重跑：本分支 9 个文件 15 条失败，**不含本刀的干净基线 `edb8ec86`（已构建）9 个同样的文件 16 条失败**，两边失败的文件集合完全相同（`agent-budget`、`agent-scopes`、`agent-sleep`、`app-mode-surfaces`、`checkpoint-durable`、`checkpoint-review`、`command-control`、`effect-pending-recovery`、`workspace-find-search`）。结论：这些是负载下的既有间歇失败，不是本刀引入；**但 SDK 全量没有全绿，不能写成全量通过**。本刀新增 / 触及的用例（`input-queue*`、`steer-receipts*`、`run-recovery.live`、子任务写回、续聊、会话投影、公开面）在全量里全部通过。

### 合入整合末端后的复验（2026-10-12）

统筹定：S2 合进采用线整合末端 `a13bf067`（A0 + S1 + 问卷字段 + main），合并提交 `c0194228` 在 `feature/input-receipts-s3` 上，作为「S2 进统一包」的候选。

- 冲突只有 `public-surface` 快照（两边各改计数行）：从源码重新生成，相对 `a13bf067` 只多 S2 的 6 个类型名。另外 5 个聚合文件（`requirement-order.md`、`steer-receipts.md`、`config.ts`、`runtime-facades.ts`、`src/index.ts`）自动合并，逐处核过：问卷加的是 `config.tool.askUserQuestionTypes`，S2 加的是 `config.session` 两项与收口的上限，互不相干。
- 两份 `tsc`、SDK 构建通过；定向 20 个文件 172 条通过（含 `ask-user-fields` 两份、S1、S2、Run 恢复、续聊、子任务写回、会话投影、公开面、结构守卫、模块配置）。
- SDK 全量：332 个文件，3652 条通过、30 条失败、23 条跳过，跑时机器负载均值 17–200（其他会话同时在跑构建与浏览器用例）。14 个失败文件单独重跑剩 8 个文件 13 条；**不含 S2 的干净基线 `a13bf067`（已构建）跑这 8 个文件，同样 8 个文件 13 条失败**。不是 S2 引入；全量仍未全绿，不写成通过。

### 真实产品实操

未跑。真实 Provider（本机无 Key）、Molis 生产入口（D7 未满足，Molis 侧只改需求书）都没有跑；上面的 HTTP 对端是本地脚本服务。

### 用户验收

未进行。
