# 输入回执（四）：任务图、待办与问题引用输入

> **部分裁撤（2026-11-29）**：随 [113-7](./slimming-batch-113.md) `A-01`，下文 `acknowledge-inputs` 的三种新目标（`board-node` / `todo` / `pending`）、说明账与 `AGENT_INPUT_REF_REJECTED` 已删除，SDK 也不再往模型上下文注入 `[input id]` 编号说明。板工具的 `forInputs` / `inputs`、`ask-user` 的 `about`、问题落定事件与 `questions` 投影、待办编号保留不变；「这一跑读到」的核对改由 Agent 控制面的读到记录（`hasRead`）承担，仍报 `AGENT_INPUT_NOT_READ`。

> 状态：工程通过（2026-10-13；内存 Host 公开入口 19 条、真实 Node Host（含 SIGKILL）2 条、干净包消费者与变异验证通过；真实 Provider、消费 App 生产入口、用户实操未跑；SDK 全量见验收记录）。合同写于 2026-10-12。队列项：[控制：停止、转向、排队](../product/requirements/engines/agent/control.md)「输入回执」第 5 条（任务引用输入）。前三刀 [补充有身份、读到有回执](steer-receipts.md)（S1）、[会话级持久排队](input-queue.md)（S2）、[处理说明与有界提醒](input-handling.md)（S3）是本刀的基础，不重复。字段形状来自 [任务图统一协作](taskboard-collaboration.md)（P1 冻结）的跨线决定 X1、X3 与 P2a；本刀只写**谁把输入引用写进去、怎么核**，不改那几个字段的形状。来源：消费 App Molis Work 输入回执需求书 §3.4、§6.1 第 7、8 项，统筹 2026-10-12 的分工（S4 负责写入路径、`acknowledge-inputs` 的新目标、`pending.about` 与问题落定事件；Molis 投影等 D7）。

> 基点（2026-10-12，统筹定）：`feature/input-receipts-s4` 从 P2a `b160a162`（父 = main `82488fa0`，含 S1–S3 与 P1 合同）切出；P2a 合入 main 后再合一次 main。P2 的其余部分并行做，交界见「与 P2 的交界」。

## 完成后能做什么

- **计划与修订可以说「这一步是因为哪条输入」。** `board-plan` 的每个节点、`board-revise` 的那一次修订可以带 `forInputs: string[]`（输入编号）。引擎把编号换成 `InputRef = { session, input }`（`session` 取这一跑自己的会话，不从参数读），写进节点的 `origins`；`board-report` 可以带 `inputs`，写进那条报告。
- **AI 说「留到第 3 步」时能指到那一步。** `acknowledge-inputs` 的目标多三种：`board-node`（图上的一个节点）、`todo`（这一跑待办清单上的一条）、`pending`（这个会话里的一个待答问题）。引擎核它们真的存在，核不过整次拒绝、零落账。
- **待办的编号稳得住。** `update-todo` 整批换清单时可以带模型自己的编号；同一个编号在换批后还是那一条（状态保留），说明里指向它的目标不会因为重排就失效。
- **问题可以说「我是为哪条输入问的」。** `ask-user` 可以带 `about`（这一跑读到的输入编号）；问题实体上多一个 `about`，随问题落盘。问题落定时，问它的那一跑账上记一条 `pending-settled` / `pending-expired` / `pending-cancelled`；模型拿到的结果（或错误）里带问题编号，可以在说明里指向它。
- **回执能回答「为它问了什么、答了没有」。** `projectInputReceipts` 给每条输入多出 `questions`：指向它的那几个问题各自是 open / settled / expired / cancelled，问它的那一跑结束时还没落定的记 `unresolved`（App 以 Pending 为准）。

## 当前问题与证据

以下都指 `packages/sdk/src/`，基点 `b160a162`。

- **字段有了，没人写。** P2a 给了 `NodeProposal.origins`、`TaskNode.origins`、`NodeReport.inputs` 与存储的写入路径（`orchestration/core/taskboard.ts` 的 `admit` / `addNode` / `rewire` / `reassign` / `report`），但三个板工具的参数解析（`composition/core/system-tools-collaboration.ts:403-515`）不读也不传它们。
- **说明的目标只有两种。** `agent/core/input-handling.ts:50-52` 只收 `input` / `app-ref`，`board-node` / `todo` / `pending` 明确拒掉；公开类型 `InputTarget`（`model/core/types.ts:130`）的 `kind` 只有两值。
- **待办的编号每次换批都重铸。** `agent/core/todo.ts` 的 `replace` 对每一条都 `newId()`，状态一律回 `pending`；`update-todo` 的参数（`tool/core/system.ts` 约 715 行）不收编号。一个指向待办的目标，下一次重排就指空了。
- **问题不知道它为谁而问。** `PendingRequest` / `Pending` / `HeldPending`（`effect-policy/core/pending-state.ts:81-199`）没有 `about`；`ask-user`（`composition/core/system-tools-agent.ts` 的 `askUser`）不收它；账上只有开问时的 `awaiting-input`（`agent/core/loop-state.ts:386-394` 由 `InputQuestion` 经 `onQuestion` 发出，`tool/core/invoke.ts:87-92`），问题落定时没有任何一条（执行体拿到答案后直接交回模型，`system-tools-agent.ts:216-237`）；回给模型的结果里也没有问题编号。
- **待办编号模型看不见。** `update-todo` 换批只回 `todo: N item(s) recorded`（`system-tools-agent.ts:289`），引擎铸的编号（`todo-<n>`，`agent-run-collaborators.ts:210`）模型无从得知。
- **回执看不到问题。** `projectInputReceipts`（`session/core/input-receipts.ts`）只从接收、放进上下文、读到、撤回、终态和 S3 的说明推。

## 调用链与写主人

```text
模型在这一跑里调 board-plan / board-revise（带 forInputs）或 board-report（带 inputs）
  → 板工具执行体（system-tools-collaboration.ts）解析参数；经 TaskBoardSurface（surfaces.ts，原样透传新字段）到存储
  → 输入引用窄口（这一跑的说明账提供）：每个编号必须是这一跑读到的输入 → 换成 { session: 这一跑的会话, input: 编号 }
      任一不过：AGENT_INPUT_NOT_READ，板零调用、零变化
  → 编排存储（P2a 的路径）：形状、去重、合并后 ≤ 8，超了 TASKBOARD_PROPOSAL_INVALID、零变化
模型调 acknowledge-inputs，目标里有 board-node / todo / pending
  → 说明账：形状与闭集（S3 不变）→ 输入已读到 → input 目标（S3）
  → todo：这一跑当前清单上有这一条
  → board-node：经编排的读口，那块板上有这个节点（这一跑绑了节点时，还必须是绑定的那块板）
  → pending：经 Effect-policy 现有的读口（pendings.read(mintRef("pending", id))，问题的 revision 恒为 1），问题存在且属于这个会话
  → app-ref 最后问 App（S3 不变）
  → 全过：inputs-acknowledged（S3 的事件，目标里多三种）；任一不过：整次失败、零落账
模型调 ask-user（带 about）
  → about 必须是这一跑读到的输入 → Pending 写主人记 about: InputRef（随问题落盘）
  → 账：awaiting-input{ …, about? }（InputQuestion 多一个 about，循环照原路发）
  → 问题落定（回答 / 过期 / 取消，含这一跑被取消时 whenSettled 自己取消的那一种）→ 执行体拿到落定结果
  → 经 ToolCall 的新钩子 onQuestionClosed（invoke.ts → loop-state.ts，与 onQuestion 同一条路）→ 账：pending-settled | pending-expired | pending-cancelled{ pendingRef, about? }
  → 再把答案（或带问题编号的错误）交回模型
App → projectInputReceipts(events) → 每条输入的 questions（纯函数，只读账）
App → boards.read(...) → 节点的 origins、报告的 inputs（图是这两样的唯一主人；SDK 不另投一份）
```

| 事实 | 唯一写主人 | 别人只存什么 |
|---|---|---|
| 节点的 `origins`、报告的 `inputs` | 编排（`taskboard.ts`，P2a 的路径） | 板工具只解析参数；说明账只把编号换成引用，不存 |
| 输入的读到、说明（含新目标） | Session 账（经 Run 的 emit）；核对在 Agent 的说明账 | 目标只是指向，不复制节点 / 待办 / 问题的状态 |
| 待办清单与它的编号 | Agent（`todo.ts`，一跑一份） | 说明里的 `todo` 目标只存编号 |
| 问题的 `about` 与落定 | Effect-policy（Pending） | 账上的 `awaiting-input` / `pending-*` 只带引用，不带题目与回答 |

- **输入引用窄口在说明账上**（`agent/core/input-handling.ts`）：`inputRefs(ids): readonly InputRef[]`，核「这一跑读到」后换成引用。这本来就是说明账已有的事实（谁读到了），不另起一份「这一跑有哪些输入」。接线与 S3 的 `acknowledgeInputs` 同一条路：`agent-run-collaborators.ts`（建说明账，约 101 行）→ `agent-run-tool-runner.ts`（约 249 行旁加 `inputRefs`）→ `SystemToolInput.inputRefs?`（`system-tools-context.ts`），板工具和 `ask-user` 都从这里拿，不 import agent 的内部。会话取这一跑的 `session.ref`（板接口已经拿到它，`agent-run-tool-runner.ts:120,164`）。
- **不在一跑里的调用方没有这个口。** `runtime.createSystemToolRunner(rootRef)`（`runtime-facades.ts:306-315`）也暴露板工具和 `ask-user`，但没有说明账：在那里带非空的 `forInputs` / `inputs` / `about` 一律 `AGENT_INPUT_NOT_READ`（「不在一跑里，没有读到的输入」），板零调用、零问题。
- **时机安全。** 板工具是 `mutate-local`、`ask-user` 是 `user-visible`，都不提前开跑（`agent/core/loop-model-call.ts:155-158`），执行时「读到」已经记过，与 `acknowledge-inputs` 一样。
- **核目标存在的两个读口在装配根接线**：板节点用编排已有的读（`board.read({ board, node })`），问题用 Effect-policy 已有的 `pendings.read`；说明账只拿两个函数（`nodeExists`、`pendingOf`），和 S3 的 `resolveAppRef` 同一种注入法，在 `agent-run-collaborators.ts` 建说明账时交进去。待办清单在说明账之后才建（约 208 行），说明账拿一个取当前清单的函数（取用时才读），不拿清单本身。
- **问题落定的事件由问它的执行体发**：`ask-user` 已经在等落定结果（`whenSettled`），拿到后经 `onQuestionClosed` 先发事件、再把答案交回模型。Effect-policy 不知道 Run 账，也不该知道。
- **类型不跨层引用。** `InputRef` 在 `session/core`，而 session 已经引用 model；`model/core/types.ts` 和 `effect-policy` 里的 `about` 写成结构相同的 `Readonly<{ session: string; input: string }>`（`InputRef` 可直接赋给它），不 import session，免得成环（`test/live-tree.test.ts` 的依赖方向检查）。

## 合同

### 板工具的参数

```ts
// board-plan：每个节点自己的来源
{ nodes: Array<{ id, title, dependsOn?, onFailure?, parent?, assignee?, forInputs?: string[] }>, idempotencyKey? }
// board-revise：这一次修订的来源，作用在被修订的那个节点上
{ board, version, node, change: "add" | "depends-on" | "assignee", …现有字段, forInputs?: string[] }
// board-report：这条进展引用的输入
{ board, version, node, note, state?, inputs?: string[] }
```

- `change: "add"` → `addNode` 的提案带 `origins`；`"depends-on"` → `rewire({ origins })`；`"assignee"` → `reassign({ origins })`（后两种是并进节点已有的，合并去重后仍 ≤ 8）。
- 编号必须是这一跑**读到**的输入（与 S3 说明对象同一条规则：模型只认得它读过的编号）。没读到、撤回了、别的跑里的、不存在的：整次 `AGENT_INPUT_NOT_READ`，板零调用。
- 一次调用里同一个编号写两遍：并掉（存储本来就去重）。超过 8：交给存储拒（`TASKBOARD_PROPOSAL_INVALID`），不在工具层另数一遍。
- 形状：不是数组、元素不是非空字符串 → `TOOL_ARGUMENTS_INVALID`（不复用会悄悄滤掉非字符串的 `ids()`，拒绝而不截断）。空数组等于没给。参数里不收 `session`。
- **透传。** `TaskBoardSurface`（`system-tools-context.ts:104-131`）与 `taskBoardSurface`（`composition/core/surfaces.ts:298-361`）现在会丢掉 `rewire` / `reassign` 的 `origins` 和 `report` 的 `inputs`；本刀给这两处加上同名可选字段、原样传给存储，不加任何规则（`plan` / `addNode` 已经随 `NodeProposal` 透传）。

### `acknowledge-inputs` 的目标

```ts
type InputTarget =
  | { kind: "input"; id: string }                 // S3：这一跑放进过上下文的另一条输入
  | { kind: "app-ref"; id: string }               // S3：App 的解析器认可
  | { kind: "board-node"; board: string; id: string } // 本刀：那块板上的节点
  | { kind: "todo"; id: string }                  // 本刀：这一跑当前待办清单上的一条
  | { kind: "pending"; id: string };              // 本刀：这个会话里的一个待答问题
```

- **核法：**
  - `todo`：调用这一刻，这一跑的清单上有这个编号（任何状态都算，做完的也能指）。
  - `board-node`：那块板上有这个节点（经板接口的 `read({ board, node })` 读得到）。这一跑绑了节点时（P2 的 `collaboration`），`board` 必须就是绑定的那块；没绑定时只核存在。不核节点状态，也不要求是这个会话的节点——说明只是指向。
  - `pending`：问题存在，且 `origin.session` 是这个会话。不要求还 open（先问后说明是常见顺序：`ask-user` 会挡住这一跑直到落定）。模型从 `ask-user` 的结果或错误里拿到问题编号（见「问题的 `about`」）。读用现有的 `pendings.read(mintRef("pending", id))`：问题的 `revision` 恒为 1（`pending.ts:229-232`），盘上的记录也读得到；不新增读口。
  - 不存在、读不到、不属于这个会话：`AGENT_INPUT_REF_REJECTED`（与 S3 的 app-ref 不认同一个码），整次失败、零落账。读口抛错按拒绝算，错误文字由引擎写。
- 目标总数仍 ≤ 8（`MAX_HANDLING_TARGETS`），去重按 `(kind, board?, id)`，`id` 与 `board` 都沿用 S3 的长度上限。参数形状里目标条目的 `additionalProperties: false` 加上 `board`（`tool/core/system.ts:1400-1406`）；`board-node` 缺 `board`、其余四种带了 `board`，都是 `TOOL_ARGUMENTS_INVALID`。
- S3 用例 `e-board`（`test/input-handling.test.ts:367`）原来测「这一种目标还不收」，改成测「`board-node` 缺 `board`」这个形状错误，不让它碰巧照常通过。
- **按处理方式的必填**（S3 的 H14 在这一刀的取舍，见 I6）：

  | treatment | S3 | S4 |
  |---|---|---|
  | `later-step` | 一个 `app-ref` 或 `note` | 一个 `board-node` / `todo` / `app-ref` 目标，或 `note`（没有可指的步骤时仍可用 `note`） |
  | `new-task` | `note` | `note`，或一个 `board-node` / `app-ref` 目标（已经建了） |
  | `needs-clarification` | `note` | 一个 `pending` 目标，或 `note`（还没问） |
  | 其余 | 不变 | 不变 |

- 校验顺序：形状与闭集 → 输入已读到 → `input` 目标 → 这一轮不收的种类 → `todo` → `board-node` → `pending` → `app-ref`（问 App 的放最后，前面任何一项不过就不白叫）。每个不同的节点 / 问题只读一次，不跨调用缓存。
- **这一轮只提收的目标（I16，2026-10-18 补）：** `app-ref` 只在 App 注入了 `appRefs` 解析器时收，`board-node` 只在这一轮给模型的名单里有任务图工具（`board-read` / `board-plan` / `board-revise` / `board-report` / `board-wait`，只列名字的延后工具也算）时收，`todo` 只在这一轮的名单里有 `update-todo`、或者组这一次请求时这一跑的清单不是空的时收（统筹 2026-10-18 改定）；`input` / `pending` 照旧总是收。不收的那一种不出现在目标的 enum、`later-step` / `new-task` / `targets` 的说明和 `board` 字段里，按处理方式必填的报错与「目标种类写错」的报错也只点收的那几种。硬写进来照旧 `AGENT_INPUT_REF_REJECTED`，整次零落账，不问解析器、不读板、不读清单。三种都收时参数就是登记的那一份，一个字节不差。
  - 判据只有一处：`acknowledgementTargets({ toolNames, appRefs, todos })`（`tool/core/system.ts`），只看这一轮实际注入了什么、列了哪些工具、清单里有没有项，不看角色或宿主是谁。这一轮的参数由 `acknowledgeInputsParameters(targets)` 现算（`bindAgentTools` 的 `splitSpecs`，`composition/core/agent-run-recipe.ts`）。登记的那一份照旧全列，`runtime.systemTools` 上看到的不变。
  - **说明和校验认同一次请求。** 循环组请求（`prepareWire`）时取工具名单走 `recipe.requestTools`（重试、换备选各一次），它和 `toolSpecs` 是同一份名单，顺手把同一次算出的 `targets` 冻进 `runCells.acknowledgementTargets`；`agent-run-tool-runner.ts` 交给说明账 `acknowledge` 的就是这一份，不在调用时另算。所以一轮中途 App 才写进清单的、同一批里接管或授权换了名单的，这一轮照样按请求里那一份：说明里没有 `todo`，硬写就拒；下一次请求才提、才收。这是保守的做法：宁可拒一次说明里没提的，也不收说明之外的。换掉了 `agent-loop`、又从不调 `requestTools` 的循环，校验才退回调用时现算。
  - **三种都不收时 `later-step` 只剩 `note`：** 说明写「say which step in note」，不带目标也不带 `note` 的报错写「needs a note saying which step」。处理方式本身照旧提（I6 的理由不变：没有可指的步骤时 `note` 仍是对的写法）。

### 待办的编号

```ts
// update-todo 整批换清单
{ items: Array<{ text: string; nodeRef?: string; id?: string }> }
```

- `id` 可选，`[A-Za-z0-9._-]{1,40}`；形状不对或一批里重复：`AGENT_CONTROL_INVALID`（与清单的其他规则同一个码），清单不变。不给就由引擎铸，铸的时候跳过这一批和旧清单里已有的编号，不会撞上模型给的。
- **结果回编号。** 换批的结果从 `todo: N item(s) recorded` 改成逐条列出 `id` 与文字（有界：清单本来 ≤ 20 条、每条 ≤ 200 字）；不回编号的话模型只能指它自己给过编号的那几条，今天的「改一条状态」也一样指不到。
- **换批时同一个编号是同一条：** 新清单里某一条的 `id` 与旧清单上的一条相同，就保留旧的状态（文字可以改）；新编号从 `pending` 起；旧清单上没出现在新批里的，就没有了。做完的不会因为重排倒回进行中（`todo.ts` 「终态不回退」的那条规则不破）。
- 改一条状态（`{ id, state }`）的用法不变。

### 问题的 `about`

```ts
// effect-policy/core/pending-state.ts
type InputPointer = Readonly<{ session: string; input: string }>; // 与 InputRef 同形，不 import session
interface PendingRequest { /* 现有 */ readonly about?: InputPointer }
interface Pending        { /* 现有 */ readonly about?: InputPointer }  // 可选字段：没有就没有这一栏，不改旧记录的形状
interface HeldPending    { /* 现有 */ readonly about?: InputPointer }  // 随记录落盘
// ask-user 的参数（蓝图与按问题类型生成的那份 typedAskUserParameters 两处都加，tool/core/system.ts:363、1534-1539）
{ why, questions?, about?: string } // 这一跑读到的输入编号
```

- `ask-user` 的 `about`：经输入引用窄口核「这一跑读到」，换成 `InputRef` 再交给 Pending。没读到：`AGENT_INPUT_NOT_READ`，**零问题**（不开 Pending、不发 `awaiting-input`）。
- App 自己经 `effects.pendings.open` 开问题时也可以带 `about`：App 是受信的装配者，只核形状（两个非空、≤ 200 字的字符串，与 P2a 的规则一致），不核读到。核形状的代码在 Effect-policy 自己（`createHeldPending` 一带），不 import 编排的校验。形状不对：与 `assertOpenRequest` 现有的入参错误同一个码（`PENDING_KIND_MISMATCH`），零问题。
- **`ask-user` 的结果带问题编号**：现在回给模型的是 `{ kind, value }` / `{ kind, picked }`，加一项 `answered: <id>`（这份答案答的是哪道题；2026-10-19 改，原来叫 `pending`，见 I17）；过期、取消、无可恢复答案的错误文字里也带上编号。模型才能在说明里指向这个问题。只加编号，不加别的。停放的跑交给下一跑的答案是同一份结果（`session-recovery.ts` 的 `answerInput` 调同一个 `formatAskUserAnswer`），开头那句写 `question <id>`。
- 落盘与读回：`about` 跟着问题记录走（`stored-policy.ts` 的 `pendingBody` 写、`parseHeldPending` 读）；旧记录没有这一栏就是没有；有这一栏却形状不对，按现有对 `origin` 损坏的处理（`stored-policy.ts:343-344`）记为损坏记录，不悄悄丢掉。
- 「稍后」重开只有审批（`effect-approval`）才有（`pending-state.ts:79`、`425-445`），`ask-user` 的问题不会被重开，审批也不带 `about`，所以本刀没有「重开沿用 `about`」这一条。

### 账上的事件

```ts
// model/core/types.ts（about 写成结构类型，不 import session）
| { type: "awaiting-input"; /* 现有字段 */ about?: Readonly<{ session: string; input: string }> }
| { type: "pending-settled";   pendingRef: ExactRef<"pending">; about?: Readonly<{ session: string; input: string }> }
| { type: "pending-expired";   pendingRef: ExactRef<"pending">; about?: Readonly<{ session: string; input: string }> }
| { type: "pending-cancelled"; pendingRef: ExactRef<"pending">; about?: Readonly<{ session: string; input: string }> }
```

- 只由 `ask-user` 的执行体在问它的那一跑里发：拿到落定结果之后、把答案（或错误）交回模型之前。**不带题目、不带回答**——回答归 Pending，App 经公开入口读。
- **路径：** `ToolCall` 加一个与 `onQuestion` 并列的 `onQuestionClosed`，经 `tool/core/invoke.ts` 交给循环，`agent/core/loop-state.ts` 照 `awaiting-input` 的样子发；`InputQuestion` 多一个 `about`。不另开一条从执行体直通 Run 账的路。
- **每个问题在一跑的账上最多一条落定事件，执行体拿到落定结果就发：** 回答了 → `pending-settled`（含「没有可恢复的答案」那一种，`system-tools-agent.ts:217-221`，它在 Pending 上就是 settled）；过期 → `pending-expired`；取消 → `pending-cancelled`，**包括这一跑被取消时 `whenSettled` 自己把问题取消的那一种**（`pending-wait.ts:144-147、171-181`）和关机时 `endLiveWaits` 取消的那一种——它们在 Pending 上都是真的取消了，账上照实记。
- 宿主崩溃这一类执行体根本没拿到结果的：账上没有落定事件，投影按下面的 `unresolved` 处理。
- 审批（`effect-approval`）的等待不在这里：它们没有 `about`，也不发这三条（审批的结局在 Effect 回执上）。

### 投影

```ts
// session/core/input-receipts.ts
interface InputReceipt {
  /* 现有：S1–S3 */
  readonly questions?: readonly { readonly pending: string; readonly state: "open" | "settled" | "expired" | "cancelled" | "unresolved" }[];
}
```

- 从账推：`awaiting-input{ about.input === steerId }` 记 open，同一个 `pendingRef.id` 的 `pending-*` 改成对应终态；账上已经有这一跑的终态（含 `run-recovered` 收口）而它还是 open 的，记 `unresolved`——意思是「这本账说不清，以 Pending 为准」，不猜成取消。按开问顺序，没有就不给这一栏。**`state` 与 `handling` 的推法一个字不改。**
- 节点的 `origins`、报告的 `inputs` **不进这个投影**：它们的主人是图，App 经 `boards.read` 读（Molis 在 `services/agent-inputs` 把两边拼起来，D7 之后）。SDK 不另造一份「输入 → 节点」的索引。

## 与 P2 的交界

- `orchestration/core/taskboard.ts`：**不改**。只调用 P2a 的写入路径；需要别的形状先发给采用线（抄送统筹）。
- `composition/core/system-tools-collaboration.ts`：只改 `board-plan`、`board-revise`、`board-report` 三处的参数解析，各加一行取引用、一个字段传下去；不重排格式。P2 也会动这三个函数体，后合的一方解冲突。
- `composition/core/surfaces.ts`、`system-tools-context.ts`：板接口加三个可选字段、原样透传（不加规则）。P2 也在改这两个文件。
- `composition/core/agent-run-collaborators.ts`、`agent-run-tool-runner.ts`：建说明账时多交几个依赖、多接一个 `inputRefs`。P2 也在改这两个文件（协作者、绑定）。
- `tool/core/invoke.ts`、`agent/core/loop-state.ts`：`onQuestionClosed` 与 `InputQuestion.about`。P2 不在它的允许路径里列这两个。
- `tool/core/system.ts`：本刀改 `board-plan` / `board-revise` / `board-report` / `acknowledge-inputs` / `ask-user` / `update-todo` 六个参数形状；P2 会加 `board-wait`、改 `dispatch-subagent`。各改各的条目，后合的一方解冲突。
- `effect-policy/core/`：本刀加 `about`；P2 加「问题现在什么状态、稍后重开成了哪个」的只读口。不同字段、不同函数。
- `model/core/types.ts`：本刀加三条事件与 `awaiting-input.about`；P2 加协作事件。各加各的成员。
- `agent/core/input-handling.ts`、`agent/core/todo.ts`、`session/core/input-receipts.ts`：归本刀，P2 不碰。
- **绑定上下文：** 说明账的 `acknowledge(items, at)` 的 `at` 多一个可选的 `binding: { board }`（P2c 把 `{ board, node, generation }` 每次调用现取、经 `agent-run-tool-runner.ts` 原样透传；代次 P2c 在写板处已核，S4 不再核）。绑定了的跑，`board-node` 目标的 `board` 必须等于 `binding.board`，没绑定只核存在。P2c 已合入 main（`c0121069`）并合进本分支：`system-tools-agent.ts` 经 `input.collaboration?.()` 现取、原样放进 `at.binding`，本刀的类型仍用结构类型 `{ board: string }`（`RunBinding` 可直接赋给它；agent 模块不为一个字段去 import 编排的类型），既有直接带 `at.binding` 的单元用例，也有真实绑定一跑（`startAgentRun({ collaboration })`）的用例。
- **P2 落地之后**：没有绑定的跑里板工具不进名单（P1），于是 `forInputs` / `inputs` 自然只在绑定的跑里出现；本刀的板工具用例到时要给跑绑上节点（合 main 时一并改夹具）。`board-node` 目标「必须是绑定的那块板」从 P2 合入那一刻起生效（同一条核法，不另开路径）。
- P1 合同第 188 行「回答『稍后』重开成新问题时……仍是 pending」假定文本 / 问卷问题能被「稍后」重开；代码里只有审批能（见上）。不影响本刀，提给采用线核一下。

## 四层

- **硬边界：**
  - **引擎盖章，不收模型给的会话。** `InputRef.session` 一律取这一跑自己的会话；模型只给编号。
  - **只认这一跑读到的输入**（`forInputs`、`inputs`、`about`）；目标只认真的存在、属于这个会话的东西。核不过整次失败：板零变化、零落账、零问题。
  - **引用不是授权。** `origins`、`inputs`、目标、`about` 都只是指向：不改输入的状态，不改节点 / 待办 / 问题的状态，不让任何东西开跑或被批准。
  - **上限是硬的。** 每个节点 / 报告 ≤ 8 条（P2a），每次说明 ≤ 8 个目标（S3）；超出拒绝，不截断。
  - **事件不带正文。** 问题落定事件只带引用，不带题目与回答。
- **可替换：** 不新增槽。换掉 `tool-executor` 槽时这几个系统工具跟着换走（S3 同一条规则）；自定义 `agent-loop` 不影响这些核对（核对在工具执行体与说明账里，不在循环里）。
- **App 可配：** 无新增。上限都是账的有界性，不是场景习惯（见四问 2）。
- **用户可调（归 App 界面）：** 纠正 AI 指的步骤（「改关联」）仍是一条带 `about` 的新输入，由 App 记；SDK 不提供「人改目标」的写入口。

### §3.7.4 四问

1. **另一家 App 几乎一定要换的执行逻辑？** 没有新的。节点 / 待办 / 问题存在与否是 SDK 自己的事实；App 的对象仍走 S3 的 `appRefs`。
2. **场景习惯的数？** 没有。8 条引用、8 个目标、待办编号 40 字符是账的有界性，换场景不变；留作模块常量。
3. **绝对不能配掉的？** 上面「硬边界」五条。
4. **人在界面上能改的？** 见「用户可调」。

## 包含

- 板工具：`board-plan` 的 `nodes[].forInputs`、`board-revise` 的 `forInputs`、`board-report` 的 `inputs`（参数形状、解析、经输入引用窄口换成引用、传给 P2a 的写入路径）。
- 说明账：`inputRefs(ids)` 窄口；`InputTarget` 加三种；三种目标的核对与两个注入的读口；按处理方式的必填按上表放宽。
- 待办：`update-todo` 的 `items[].id`；`replace` 按编号保留状态、铸号避让；换批结果回编号。
- 问题：`PendingRequest` / `Pending` / `HeldPending` 的 `about`（形状核对、落盘、读回、损坏记录）；`ask-user` 的 `about`（两份参数形状）与结果 / 错误里的问题编号；`InputQuestion.about` 与 `awaiting-input.about`；`onQuestionClosed` 与三条落定事件。
- 投影：`InputReceipt.questions`（含 `unresolved`）。
- 板接口透传：`TaskBoardSurface` 与 `surfaces.ts` 的 `rewire` / `reassign` 的 `origins`、`report` 的 `inputs`。
- 不在一跑里的系统工具执行器（`createSystemToolRunner`）：带非空引用一律拒。
- 公开类型：`InputTarget` 的新成员、`InputReceipt.questions` 的元素类型；public-surface 快照同步。
- 文档：本合同；`docs/slices/README.md`、`requirement-order.md` 的输入回执一行；控制分册「输入回执」第 5 条的状态；`modules/tool/system.md` 里六个工具的参数说明。

## 不包含

- `taskboard.ts` 的任何形状与写入规则（P2a 定，采用线拥有）。
- 节点绑定、代次、等待、接续（P2）。`pending` 作为等待条件（`kind: "pending"`）由 P2 做，本刀的事件不是它的依据（X3：等待经 Effect-policy 的只读口读问题状态）。
- `dispatch-subagent` 自动建的子节点带 `origins`（统筹的分工里没有；需要时另议）。
- 「输入 → 节点」的反向索引或投影（图是主人，App 拼）。
- 回答作为一条输入的身份（D13：Molis `services/agent-inputs` 定义）。
- Molis 侧 `services/agent-inputs` 的投影与界面（D7 之后，另一份 Molis 合同）。
- 审批等待的 `about`。
- 停放后恢复记录里的实体引用：`session/core/conversation.ts` 拼给下一跑的 `run-recovered` 记录里，答上了的题仍带 `"ref":{"kind":"pending",…}`（旁边有 `state: "answered-after-interruption"` 和说明句）。本刀只改结果、错误文字和交接句，落盘事件不动；要改只在拼给模型的这段文字里改。

## 允许修改路径

- `packages/sdk/src/agent/core/`：`input-handling.ts`、`todo.ts`、`index.ts`。
- `packages/sdk/src/composition/core/`：`system-tools-collaboration.ts`（只限三处参数解析）、`system-tools-agent.ts`（`askUser`、`updateTodo`）、`system-tools-context.ts`（窄口字段、板接口三个透传字段）、`surfaces.ts`（板接口透传）、`agent-run-collaborators.ts`（说明账的依赖）、`agent-run-tool-runner.ts`（`inputRefs` 接线）、`runtime-facades.ts`（只在 `createSystemToolRunner` 不给 `inputRefs` 时如实拒，如需）。
- `packages/sdk/src/tool/core/invoke.ts`（`onQuestionClosed`、`InputQuestion.about`）；`packages/sdk/src/agent/core/loop-state.ts`（发两条事件）。
- `packages/sdk/src/effect-policy/core/`：`pending-state.ts`、`pending.ts`、`stored-policy.ts`（`about` 的形状、落盘、读回、沿用）。
- `packages/sdk/src/model/core/types.ts`（`InputTarget`、三条事件、`awaiting-input.about`）。
- `packages/sdk/src/session/core/input-receipts.ts`。
- `packages/sdk/src/tool/core/system.ts`（六个参数形状，含 `typedAskUserParameters`）。
- `packages/sdk/src/index.ts`、公开面快照；对应测试与夹具；本合同、`docs/slices/README.md`、`requirement-order.md`、控制分册、`modules/tool/system.md`。

## 正常 / 失败 / 取消 / 恢复

| 场景 | 应有结果 |
|---|---|
| 读到「顺便把注册接口也测了」后 `board-revise{ change: add, forInputs: [它] }` | 新节点 `origins = [{ session: 这个会话, input: 它 }]`；板版本 +1 |
| `board-plan` 两个节点各带不同的 `forInputs` | 各自的 `origins` 只有自己那几条 |
| `forInputs` 里有一条还没读到 / 已撤回 / 别的跑的 | `AGENT_INPUT_NOT_READ`；板版本不变、零调用 |
| 修订把节点的 `origins` 合并到 9 条 | `TASKBOARD_PROPOSAL_INVALID`；板零变化 |
| `board-report{ inputs }` | 那条报告带引用；节点 `origins` 不变 |
| 说明 `later-step` 指向 `board-node` / `todo` | 落账，目标原样；`state` 不变 |
| 目标节点不存在 / 待办编号不在清单上 / 问题属于别的会话 | `AGENT_INPUT_REF_REJECTED`；零落账 |
| 绑定了节点的跑指向另一块板的节点（P2 合入后） | `AGENT_INPUT_REF_REJECTED` |
| 读口抛错 | 按拒绝；错误文字由引擎写，不带读口的异常正文 |
| `update-todo` 换批，第 2 条沿用编号 `t2`（原来 done） | 新清单里 `t2` 仍 done，文字可变；指向 `t2` 的旧说明仍指得到 |
| 换批时同一批里编号重复 | `AGENT_CONTROL_INVALID`；清单不变 |
| `ask-user{ about: 读到的输入 }`，人回答 | Pending 带 `about`；账：`awaiting-input{ about }` → `pending-settled{ about }`；模型拿到的结果带问题编号；投影 `questions: [{ settled }]`；随后 `needs-clarification` 指向这个问题落账 |
| 问题过期 / 被 App 取消 | `pending-expired` / `pending-cancelled`；模型拿到原有的错误；投影对应终态 |
| `ask-user{ about: 没读到的编号 }` | `AGENT_INPUT_NOT_READ`；零问题、零 `awaiting-input` |
| 等回答时这一跑被取消 | `whenSettled` 把问题取消 → `pending-cancelled`，再是这一跑的终态；投影 `cancelled` |
| 等回答时宿主崩溃，重开收口 | 账上没有落定事件；投影 `unresolved`；App 读 Pending |
| 问题过期后模型想指向它 | 过期错误里带编号；`needs-clarification` 指向它照常落账（不要求还 open） |
| 在 `createSystemToolRunner` 上带 `forInputs` | `AGENT_INPUT_NOT_READ`；板零调用 |
| `forInputs` 里有一个数字 / 空串 | `TOOL_ARGUMENTS_INVALID`；板零调用 |
| `update-todo` 换批不给编号 | 引擎铸号，避开已有编号；结果逐条回编号 |
| 盘上问题记录的 `about` 形状坏了 | 记为损坏记录（与 `origin` 坏了同一处理），不悄悄丢掉这一栏 |
| 宿主重启后读问题 | `about` 从盘上读回 |
| 换掉 `tool-executor` 槽 | 这几个工具跟着换走；引擎的核对不在别人的执行器里，不假装生效 |

## 验证与完成标准

1. 两份 `tsc`；`pnpm --filter @prologue/sdk build`。
2. 内存 Host 公开入口：上表每一行一条；断言板版本、节点 / 报告字段、账上事件、投影，不只查返回字符串。S3 的说明用例与 P2a 的 `taskboard-input-refs` 用例照常通过。
3. 真实 Node Host（`*.live.test.ts`）：真实磁盘上 `about` 落盘重开读回；`forInputs` 写进的 `origins` 重开读回；一跑里问题被回答后账上的 `pending-settled` 重开读回；子进程在等回答时被 SIGKILL，重开后投影是 `unresolved`。
4. 变异：去掉「读到」核对、模型给的 `session` 被采纳、目标存在核对去掉、待办换批不保留状态、铸号不避让、板接口不透传 `origins`、取消时不发 `pending-cancelled`、落定事件带上回答正文——各自让对应用例变红。
5. 依赖方向：`test/live-tree.test.ts` 照常通过（model / effect-policy 不 import session）。
6. 干净包消费者：本轮构建后打包，独立目录离线安装，只 import 公开包，真实 Node Host + 回环 HTTP：`forInputs` → `origins`、`board-node` / `todo` / `pending` 目标、`ask-user{ about }` → 落定事件与投影、重开读回。
7. SDK 全量与干净包消费者检查由本线自己跑（`--maxWorkers=2`，统筹批量跑的是 Molis 的全量回归），写进 PR 证据；真实 Provider 无 Key 写「未跑」。

## 验收记录（2026-10-13）

**做了什么。** 按本合同实现：板工具 `forInputs` / `inputs` 经说明账的 `inputRefs` 盖章后透传到 P2a 的写入路径；`acknowledge-inputs` 多 `board-node`（带 `board`）/ `todo` / `pending` 三种目标；`update-todo` 收模型给的 `id`；`ask-user` 的 `about`、结果与错误里的问题编号；`pending-settled` / `pending-expired` / `pending-cancelled` 三条事件；`InputReceipt.questions`（含 `unresolved`）。

**与草稿的差异（实现时定，已回写正文）。**
- 没有新增 `PendingLedger.find`：读用现有的 `pendings.read(mintRef("pending", id))`（revision 恒为 1，盘上记录也读得到）。
- `Pending` / `HeldPending` 的 `about` 是可选字段（没有就没有这一栏），不是 `… | undefined`，旧记录与旧构造点不用改。
- 绑定的板不走 `boundBoard` 注入，改成 `acknowledge(items, at)` 的 `at.binding?.board`（统筹转 adoption 的 P2c 约定：每次调用现取、原样透传；代次 P2c 已核）。P2c 已合入 main 并合进本分支，`system-tools-agent.ts` 现取的 `binding` 原样落到这里；类型仍用结构类型 `{ board: string }`（`RunBinding` 可直接赋给它，agent 模块不为一个字段 import 编排的类型）。
- 形状不对的 `forInputs` / `inputs` / `about`（不是字符串数组、有空串、给了对象）是 `TOOL_ARGUMENTS_INVALID`，不复用会悄悄滤掉非字符串的 `ids()`。
- 板接口透传的两处（`TaskBoardSurface`、`surfaces.ts`）只加字段、不加规则；`createSystemToolRunner` 在跑外带非空引用一律 `AGENT_INPUT_NOT_READ`。

**验证。**
- 内存 Host 公开入口（`input-board-refs.test.ts` 19 条）：`forInputs` / `inputs` 盖章与透传、`rewire` / `reassign` 合并去重、没读到 / 形状 / 想自己填会话 / 超 8 条整次拒绝且板版本不变、`todo` / `board-node` / `pending` 目标的认与拒、待办换批保状态与铸号避让、`ask-user` 的 `about` / 取消 / 过期 / 这一跑被停下、投影 `questions` 与 `unresolved`、跑外执行器、绑定板的单元用例（`at.binding`）与真实绑定一跑（`startAgentRun({ collaboration })`，指别的板的节点拒绝）、App 开问题带 `about` 只核形状。
- 真实 Node Host（`input-queue-node.live.test.ts` 的 `input-board-refs-node` 段 2 条）：真实回环 HTTP 的 `tool_use` 帧走完「revise 带 `forInputs` → 待办 → 带 `about` 的提问被回答 → 说明指向节点 / 待办 / 问题」，同盘重开读回 `origins`、`about` 与回放投影；真实子进程在问题等回答时被 SIGKILL，同盘重开问题上的 `about` 还在、账上没有落定事件、`recoverRun` 后投影是 `unresolved`、零模型调用。
- 干净包：合入 main（P2e 与夹具修复）之后重新构建 dist、`pnpm pack`，仓库外空目录离线安装，`input-board-refs-consumer.mjs` 通过，同包上 S3、S2、S1 与 P2 的 `taskboard-consumer`、`taskboard-binding-consumer`、`taskboard-dispatch-consumer` 共七份消费者也通过。
- 变异（各自复原后确认源码无残留，各让对应用例变红）：去掉「读到」核对（2 条）、待办换批不保状态（2）、铸号不避让（1）、`rewire` 丢 `origins`（1）、`report` 丢 `inputs`（1）、不发落定事件（3）、节点存在核对恒真（1）、问题归属不核会话（1）、`unresolved` 不标（1）、`ask-user` 不盖 `about`（3）、绑定板不核（1）、App 开问题不核 `about` 形状（1）。
- 已有用例按新合同改了三处期望（`ask-user` 的结果多带 `pending` 编号：`ask-user.test.ts` 四条、`ask-user-fields.test.ts` 一条）；S3 的 `e-board` 用例注释改成「缺 `board` 是形状错」，断言不变。公开面快照多 `InputPointer`、`InputQuestionClosed`、`InputQuestionReceipt` 三个类型。
- 定向回归（合入 P2c 之前）30 个文件 305 条通过（S1–S4 各两份、`ask-user*`、待办、板工具、`taskboard*`、闭集、依赖方向、公开面、effect / pending）。
- **SDK 全量**（合入 P2a–P2e 与夹具修复 #13，main `80d8d8d3` 之后的末端；先重建 dist，9 批、每批 40 个文件、`nice -n 19`、两个 worker、整机负载最高 136 的时段）：340 个文件，3 770 条通过、21 条跳过、1 条失败——`public-surface.test.ts` 的快照名字总数一行（合并两边的导出后总数没更新），已更新，该文件 4 条重跑通过；**这一次修完之后没有再整体重跑全量**。更早的几轮全量（合 P2c 之前后）里 `app-mode-surfaces.live` 与 `mcp-lifecycle.live` 各一条高负载下的计时失败，单独重跑与后来的全量里都通过。

**P2d 之后的改动。** 板工具只给绑定了节点的跑用：本刀的内存 Host、真实 Node Host 与干净包里凡是调板工具的跑都先备一块板和一个归这条会话的根节点并绑定（`startAgentRun({ collaboration })`，参考 `test/support/bound.ts`）。断言原义不变：脚本里的板版本改成请求那一刻现取；「图一个字节不动」比对被拒调用前后的版本；跑外执行器（`createSystemToolRunner`）上板工具现在先是 `TASKBOARD_NOT_BOUND`（P2d 的门在引用核对之前），带 `about` 的 `ask-user` 仍是 `AGENT_INPUT_NOT_READ`、零问题。

**没跑 / 没覆盖。** 真实 Provider（无 Key）；消费 App 的生产入口；用户实操；盘上 `about` 形状损坏时「整笔记录算损坏」的解析分支只有实现、没有直接用例（需要手造坏的盘上记录）。

## 决策记录

| 编号 | 决定 | 理由 | 放弃 |
|---|---|---|---|
| I1 | 模型只给输入编号，引擎换成 `InputRef`，`session` 取这一跑的会话 | 单一身份（S3 的 H11）；P1 写明 `origins` 由引擎盖章；模型能编会话 id 就能把别人的输入挂到自己的节点上 | 参数里收整个 `InputRef` |
| I2 | `forInputs` / `inputs` / `about` 只认这一跑**读到**的输入 | 与 S3 说明对象同一条规则（H8）：模型只认得它读过的编号；跨 Run 要查会话全量，是第二事实源 | 按会话范围认编号；只要求「放进过上下文」 |
| I3 | 输入引用窄口放在说明账上 | 「这一跑谁读到了」只在说明账有一份；板工具和 `ask-user` 经装配根拿同一个口 | 板工具自己读 Run 账推读到（第二份推法） |
| I4 | `board-node` 目标显式带 `board` | P2 的绑定落地之前，跑里没有「当前板」可推；显式带板，形状在 P2 前后不变，P2 合入后只多一条「必须是绑定的那块板」的核法，不改参数、不让提示缓存再失效一次 | 只带节点 id、从绑定推板（P2 前用不了）；拼成 `board/node` 一个字符串 |
| I5 | 待办编号可由模型给，换批按编号保留状态，换批结果回编号 | 需求书 §6.1 第 7 项；不保留的话「指向待办」在下一次重排就指空；保留状态守住「终态不回退」 | 编号保留但状态重置（做完的倒回 pending）；不让模型给编号（引擎没法知道新批里哪条是旧的哪条） |
| I6 | S3 的「`note` 补足」不收紧，只多给几种可指的目标 | 没绑板、名单里也没有 `update-todo` 的跑里没有可指的步骤；强制带步骤目标会把模型推向错的处理方式（H14 的原理由仍成立）；界面能区分「指到步骤」和「只说了一句」 | 有了新目标就要求 `later-step` 必带步骤（按工具可见性分情况的规则太绕） |
| I7 | 问题落定加 `pending-cancelled`（需求书只写了已回答 / 已过期）；跑被取消时 `whenSettled` 取消的问题也照实记 | 被取消的问题在投影里不能永远是 open；三种终态与 `PendingState` 一一对应；跑被取消时问题在 Pending 上就是取消了，不记就和事实对不上。需求书 §6.1 第 8 项同批补这一行（本线自己的需求书） | 只有两条事件、取消靠这一跑的终态推；跑被取消时不发 |
| I8 | 问题落定事件由 `ask-user` 执行体发，Effect-policy 不碰 Run 账 | 问题的主人是 Pending，Run 账的写主人是 Session；执行体本来就在等落定，在它那里发不多一个监听者 | Pending 落定时广播、由 Runtime 写进所有相关的跑 |
| I9 | 节点 / 报告的输入引用不进 `projectInputReceipts` | 图是唯一主人；投影只读 Run 账；App 用 `boards.read` 拼（Molis 在 `services/agent-inputs`） | SDK 给一份「输入 → 节点」索引（第二事实源） |
| I10 | 目标不存在与 app-ref 不认用同一个码 `AGENT_INPUT_REF_REJECTED` | 对模型是同一件事：指了一个认不出的东西；少一个码 | 新增 `AGENT_INPUT_TARGET_UNKNOWN` |
| I11 | App 经公开入口开问题带 `about` 只核形状 | App 是受信装配者，问题可能来自 App 自己的流程（不在任何一跑里），没有「读到」可核 | 要求 App 也给 Run 引用再核读到 |
| I12 | `ask-user` 的结果与错误里加问题编号 | 模型看不到 `awaiting-input`（那是给 App 的事件），不给编号它就没法在说明里指向自己刚问的问题；只加编号，不加题目回显 | 让模型凭题目文字指问题；`pending` 目标改收「这一跑最近一个问题」这种隐含指代 |
| I13 | 账上说不清的问题记 `unresolved`，不猜 | 宿主崩溃时执行体没拿到结果，账上没有落定事件；记成 open 会永远挂着，记成 cancelled 是猜。`unresolved` 如实说「这本账不知道，以 Pending 为准」 | 投影里读 Pending（投影是纯函数，只读账） |
| I14 | `about` 在 model 与 effect-policy 里写成结构类型 | `InputRef` 在 session，session 已依赖 model；类型引用也算依赖方向，成环会被现行结构测试拒 | 把 `InputRef` 挪到 kernel（改 P2a 的形状，归采用线） |
| I15 | 「稍后」重开不在本刀 | 代码里只有审批能被「稍后」重开，`ask-user` 的问题不能；审批不带 `about` | 为对称预先在重开路径上抄 `about`（没有能走到的用例） |
| I16 | `acknowledge-inputs` 只写这一轮收的目标种类：注入了解析器才有 `app-ref`，名单里有任务图工具才有 `board-node`，名单里有 `update-todo` 或组这一次请求时清单不是空的才有 `todo`；不收的硬写进来 `AGENT_INPUT_REF_REJECTED`；校验认组请求时冻住的那一份（2026-10-18 补，`todo` 同日改定） | 说明只写校验收的（统筹 2026-10-18 定，与 prologue#46 同一条原则）。Molis 没有注入解析器，业务角色的名单里也没有板工具，原来的参数却照样教模型「指一个 app-ref / board-node」，一指就整次被拒，模型只能从报错里才知道；条件只看这一轮实际有什么，同一份名单就是同一份参数，不额外让提示缓存失效。`todo` 先定照旧提（prologue#49），统筹同日改成只在这一轮收得下时才提：不列 `update-todo` 的一轮自己写不了清单，清单又空着时，提了就是教模型去指一个不存在的东西（molis-work#723 的计数里，两个不列 `update-todo` 的角色硬写的 `todo` 目标 9 次全拒，编号都是模型编的） | 照旧全列、只靠报错纠正（模型先付一次失败）；按角色名或宿主名分支；由 App 注入一个什么都认的解析器（说明会指向不存在的对象）；`todo` 只看 `update-todo` 列没列（App 写的清单就指不到了）；校验在调用时现算（一轮中途写进清单的会被收下，而模型这一轮的说明里没有它） |
| I17 | 答上了的题，结果里编号的键叫 `answered`，不叫 `pending`（2026-10-19 改，取代 I12 写的 `pending: <id>`）；停放的跑交出答案时开头那句也写 `question <id>`。错误文字（过期、取消、无可恢复答案）也不带 `pending`，写成 `Question <id> …`：「无可恢复答案」那一支的题其实已经结算，只是盘上没有答案，带 `pending` 会读成还在等；`acknowledge-inputs` 的目标种类仍叫 `pending`（它收的是这个会话里的任一道题，答上了的也收） | 模型把 `"pending": <id>` 照字面读成「还在等」：Molis Work T5 评测（Coding builder，MiniMax-M3）8 跑有 3 跑拿到回答后没往下写，回复里引用这个编号说还在等（molis-work BL-176）。SDK 自己给模型的话里 `pending` 本来就是「还没到」：`board-wait` 的观察状态、待办状态都这么用。改的是名字不是提示词，答案本身在 `picked` / `value` 里本来就对。`answered` 和恢复记录里的 `answeredQuestions` 同一个说法；只认现行形状，没有读回旧键的路：代码里读这份结果的只有 `answerInput`，它读的是刚生成的那一份；旧跑的账与排队里留下的旧形状只作为文字回放给模型，不被代码解析 | `question`（问卷每一项的 `picked[].question` 已经是题在问卷里的序号）；`questionId`（带类型的题自己有 `id`，`picked[].id` 已经叫这个）；`inReplyTo`（Prologue 里它指信封，`session-send` 的参数也叫它，同一个名字会指两种对象）；`pendingId`（仍带「还在等」）；在 App 的提示词里补一句「pending 不是还在等」（每家 App 各补一遍，SDK 的形状仍会误导） |

## 待统筹或用户决定

- **跨线（发采用线、抄统筹）：** 无需改 P2a 的形状。`board-node` 目标「绑定的跑必须指绑定的那块板」依赖 P2 的绑定上下文在工具执行时可取（`{ board, node, generation }`）；P2 落地时请把这份上下文也交到 `acknowledge-inputs` 的执行体（与板工具同一处）。
- **请统筹确认范围：** `InputReceipt.questions`（含 `unresolved`）比分工单里列的多一项。理由：没有它，`pending-*` 事件对回执没有消费方，「需要你澄清 → 答了没有」画不出来；它只读账、不改 `state`。不同意就从本刀拿掉，事件照留。
- **提给采用线核一下（不阻塞本刀）：** P1 合同第 188 行假定文本 / 问卷问题能被「稍后」重开（I15）。
- **本线自定、记在这里：** I4–I7、I12–I15。I7 同批改本线的 Molis 需求书 §6.1 第 8 项。
- **`todo` 改为只在这一轮收得下时才提（统筹 2026-10-18 改定，取代 prologue#49 记的「照旧提」）：** 判据按每一轮算，「这一轮列了 `update-todo`，或者清单此刻不是空的」，写进 I16。一轮中途 App 才写进清单的这一轮照样不提，是有意的保守做法。
