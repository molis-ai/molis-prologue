# 输入回执（三）：处理说明与有界提醒

> **已裁撤（2026-11-29）**：随 [Prologue 第 113-7 批瘦身合同](./slimming-batch-113.md) `A-01` / `PS-14` / `OM-C07`，本刀交付的 `acknowledge-inputs` 系统工具、`unacknowledged-input` 提醒、`holdFinish` 收工前挡、保留到压缩之后的 `[input id]` 编号说明、说明账与 `inputs-acknowledged` 事件、`InputHandling` 投影、`config.agent.inputReminders` 与 `createRuntime({ appRefs })` 已整体删除。人的原话照旧入模，读到回执与会话级排队不变；板工具与 `ask-user` 点名输入的「读到」核对改由 Agent 控制面的读到记录承担。旧账里的 `inputs-acknowledged` 事件读回时丢弃。下文只留作历史对照，不拥有当前解释权。下文提到的 `workspace: "app"`、App-tools 模式、`APP_MODE_SYSTEM_TOOLS` 与 `app-mode.live.test.ts` 也已随 `PS-08` / `OM-C01` 删除：现在只有可选 `rootRef`，没有根的跑只缺工作区文件 / 命令工具（测试见 `optional-root.live.test.ts`）。

> 状态：工程通过（2026-10-12；内存 Host 公开入口、真实 Node Host（含 SIGKILL）、干净包消费者与变异验证通过；真实 Provider、消费 App 生产入口、用户实操未跑；SDK 全量见验收记录）。队列项：[控制：停止、转向、排队](../product/requirements/engines/agent/control.md)「输入回执」第 4 条。前两刀 [补充有身份、读到有回执](steer-receipts.md)（S1）、[会话级持久排队](input-queue.md)（S2）是本刀的基础，不重复；第四刀（任务板与待办引用输入）另写一份合同。来源：消费 App Molis Work 输入回执需求书 §3.2 L2、§3.4、§3.6、§5.2、§6.1 第 5、6 项、§7「读到了但没说明，本轮结束」一行，以及用户 2026-10-09 的 D1（处理说明工具放 Prologue）、D8（必须说明，提醒有界，不挡收工）。

> 基点（2026-10-12，统筹定）：`feature/input-receipts-s3` 从采用线整合末端 `a13bf067`（A0 + S1 + 问卷字段 + main）切出，合入 S2 `a807c2cc` 得 `c0194228`，本刀在它之上实现；合同写于 S2 基点，已按问卷字段改动的文件（`tool/core/system.ts`、`system-tools-agent.ts`）复核，设计不变。

## 完成后能做什么

模型读到一条补充之后，可以经系统工具 `acknowledge-inputs` 说一句「我怎么理解、打算怎么处理」。App 从同一本账上读到这句话，挂在那条输入下面，标「AI 的理解」：

- 每条说明点名一条**这一跑已经读到**的输入，给出处理方式（闭集 8 种）、可选的类型（闭集 5 种）、影响维度（闭集 7 种）、目标（另一条输入，或 App 认可的引用）和一句有界的话。
- 引擎核对：输入属于这一跑且已读到、按处理方式该带的都带了、目标合法。核不过整次调用失败，模型拿到一句读得懂的错误，账上**一笔说明都没有**。
- 核过了账上记一条 `inputs-acknowledged`，点名是哪一次模型调用说的。`projectInputReceipts` 给每条输入多出 `handling`（最新一次说明）和 `handlingRevisions`（说过几次）。**说明不改 `state`**：读到仍是读到，说明不产生「已生效」。
- 读到之后，带着它的那段回复跑完了一批工具却没说明，这一批最后一条观察交回模型之前，引擎附一条确定性的 `unacknowledged-input` 提醒，只写编号、不带正文。每条输入最多提醒 `config.agent.inputReminders.max` 次（默认 2），到上限照常收工，账上就是「读到了、没说明」。
- App 可以把 `config.agent.inputReminders.holdFinish` 打开：模型要自然收工时还有读到未说明的，先挡一次、附同一句提醒，受同一个上限约束；到上限必须放行。默认关。
- 模型看得见每条输入的编号：一条补充（或带进来的排队输入）放进上下文时，紧跟一条不带正文的编号说明。

## 当前问题与证据

- **模型看不见这一跑里输入的编号。** 边界取走补充时只推一条 `steerRecord(text, source)`（`agent/core/compaction-history.ts:541`），带进来的排队输入在 `composition/core/start-agent-run.ts:618` 也只有原文。编号只在**后续**一跑的历史里以 `steer-received` / `input-carried` 说明出现（`context/core/conversation.ts:145-151`）。模型没法点名「我说的是哪一条」。
- **没有地方说。** 系统工具闭集（`tool/core/system.ts:11`）里没有处理说明一项；最近的先例是同为无权威声明的 `update-todo`（`agent/core/todo.ts`），但它不指向输入。`projectInputReceipts`（`session/core/input-receipts.ts`）只从接收、放进上下文、读到、撤回、终态五样推。
- **现有提醒附在每一条观察上。** `withReminders` 在每个工具结果入历史前各算一次（`agent/core/loop-tools.ts:138`），来源闭集只有四种（`context/core/reminder.ts:19`）。一批里先跑别的、后跑说明，提醒会附在前一条观察上，先于这一批里的说明——照这个触发点做，模型做对了也会被提醒。
- **只读工具会在流里提前开跑。** `safe-read` 一档在流还没结束时就开跑（`agent/core/loop-model-call.ts:155`），而「读到」要等回复被留下才记（`agent/core/loop-tools.ts:49`）。一个提前开跑的说明工具会核到「还没读到」；就算放过，它所在那段回复之后被打断丢弃，说明却已经在账上——一句来自作废回复的「AI 的理解」。
- **收工只有一种挡法。** `concludeAnswer` 里只有收工钩子能挡（`agent/core/loop-reply.ts:238`，`MAX_STOP_HOLDS = 2`），没有按输入挡的。

## 调用链与写主人

```text
边界取走补充 / 开场带进排队输入
  → 历史里：原文（人的原样，应用/同伴的数据包裹，同 S1/S2）+ 一条编号说明（不带正文）
回复被留下 → control.noteReplyKept(callId)
  → onSteerRead：账写 steer-read（S1 不变）；说明账记「已读到」
  → onReplyKept：说明账记「最近一段被留下的回复」= callId
这一批工具里模型调 acknowledge-inputs({ items })（不提前开跑，按批内顺序在回复被留下之后执行）
  → 系统工具执行器（composition/core/system-tools-agent.ts）只解析参数
  → 说明账（agent/core/input-handling.ts）：形状、闭集、按处理方式的必填、输入已读到、input 目标合法
  → app-ref 目标：经 App 在 createRuntime 注入的解析器逐个问（没注入一律拒）
  → 全部通过：emit inputs-acknowledged{ callId, toolCallId, items } → Session 写账；任一不过：整次失败、零落账
这一批最后一条观察交回模型之前
  → 说明账.reminder()：有读到未说明、未到上限、这段回复后还没提醒过 → 附 [unacknowledged-input] 提醒（只进历史，不进账）
自然收工之前（holdFinish 打开时）
  → 说明账.holdFinish()：有该提醒的、还剩轮次 → 挡回、附同一句提醒、账写 model-response-repair{ reason: "input-unacknowledged" }
App → projectInputReceipts(events) → 每条输入的 handling / handlingRevisions（纯函数，只读账）
```

- **说明账是这一跑内存里的一份状态，写主人是 Agent**（`agent/core/input-handling.ts`，新）：已放进上下文的、已读到的（带读到它的调用）、已说明的、每条提醒过几次、最近一段被留下的回复。它不碰时钟、不碰存储；事件经装配根交来的 `emit` 出去，和待办清单同一条路。
- **账的写主人仍是 Session**（经 Run 的 emit）。说明落账只有 `inputs-acknowledged` 一种；提醒不进账；挡收工记一条已有的 `model-response-repair`。
- **「读到」仍只由循环报**（S1 不变）。说明账从控制面的 `onSteerRead` 得知读到，从新钩子 `onReplyKept` 得知最近一段被留下的回复——两者都跟着 `noteReplyKept` 那一个漏斗走，循环里不多一处调用点。
- **循环只拿一个窄口**：`guards.inputHandling?: { reminder(): string | undefined; holdFinish(): boolean }`。循环不认识工具名，也不认识处理方式；「这一轮名单里有没有 `acknowledge-inputs`」由装配根在这个窄口外面判，名单上没有就两样都回空。
- **事件形状与类型归 Model**（`model/core/types.ts`）；**投影归 Session**（`session/core/input-receipts.ts`，只读 ModelEvent，不 import agent）；**提醒格式归 Context**（`context/core/reminder.ts` 的闭集加一种，仍用 `buildReminders` 的有界拼法）；**闭集名字和参数形状归 Tool**（`tool/core/system.ts`）。
- **app-ref 解析归 App**：SDK 只问「认不认」，不解释引用指什么。

## 说明与事实分开

| 事实 | 谁写 | 它说明了什么 | 它不说明什么 |
|---|---|---|---|
| 读到：某次被留下的回复带着它 | 循环（S1） | 模型看过这句话 | 遵循了、做了 |
| 处理说明：`inputs-acknowledged` | 模型声明，引擎核过、落账、盖调用编号 | 模型**自称**怎么理解、打算怎么处理 | 做了、生效了、目标被改了。不改 `state`，不授权，不调度任何东西 |
| 提醒：`unacknowledged-input` | 引擎 | 这条读到了还没说明 | 不进账；不是人说的话 |
| 已生效 | 各回执的主人（S4 起的任务板、文件变更、动作调用） | 真发生了 | 本刀不产生它 |

## 四层

- **硬边界：**
  - **说明没有权威。** 它不晋升为事实：不改 `InputReceiptState`，不产生「已生效」，没有任何东西从它调度；`new-task` 不建任务，`needs-clarification` 不开问题，`merged` 不改另一条输入。
  - **不扩权。** `acknowledge-inputs` 是 `safe-read`，只改这一跑内存里的说明账，不出网不落盘（事件由 Session 照常落账）；它不能撤回输入、改输入的正文 / 来源 / `about`，也不能给输入改关联人——那些是人的动作，归 App。
  - **只说读到了的。** 没读到的（还在队里、放进上下文还没等到被留下的回复、撤回的、排在会话队列里没带进来的、别的跑里的）一律拒。
  - **不提前开跑。** 它所在那段回复被留下之后才执行；回复被打断丢弃，这一批里的说明一笔都不落。
  - **app-ref 只经 App 注入的解析器。** 没注入就全拒，解析调用为零；解析器抛错按拒绝算，错误文字由引擎写，不把 App 的异常正文交给模型。没注入时参数里也不提 app-ref（第四刀 [I16](input-board-refs.md#决策记录)）。
  - **校验失败零落账。** 一次调用里有一项不过，整次失败；不存在「前三条记上、第四条没记」。
  - **提醒有界、不带正文。** 每条输入最多 `max` 次；提醒里只有编号和引擎的固定措辞，不引用任何输入正文，所以应用/同伴的话不会以引擎的口吻出现；拼进来的总长仍受 `DEFAULT_REMINDER_LIMITS` 约束。
  - **不挡死收工。** `holdFinish` 受同一个上限约束，且只在还剩轮次时挡；到上限或没轮次了必须放行，结局照常是 `completed`，不因为没说明写成失败。
  - **不跨 Run。** 只认这一跑放进过上下文的输入；子 Agent、子任务、续跑各有自己的说明账。
- **可替换：** **不新增槽。**
  - 自定义 `agent-loop` 不调这个窄口时，它的跑里没有提醒也没有挡——如实，不是猜；它不调 `noteReplyKept` 的话输入本来就读不到，也就说明不了。
  - App 整个换掉工具执行器（`tool-executor` 槽）时，`acknowledge-inputs` 跟着换走，和 `update-todo` 同一条规则：它的执行器接不到说明账，说明为零。
  - app-ref 的解析是 App 的业务：在 `createRuntime({ appRefs })` 注入一个对象（同 `onQueuedWork`、`memoryPromotion` 那一类第 2 层实现注入），不是槽——SDK 没有内置实现可换，也不该有。
- **App 可配：** `config.agent.inputReminders = { max, holdFinish }`。默认值 `DEFAULT_INPUT_REMINDERS = { max: 2, holdFinish: false }` 放在 Agent 模块（`agent/core/input-handling.ts`），`composition/core/config.ts` 的表里只挂引用。`max` 取 0 到 `DEFAULT_REMINDER_LIMITS.maxCount`（8）的整数；0 = 不提醒也不挡（工具仍可用）。场景包 config 能配，App 显式 config 压得住包（§3.7.3 那条链）。
- **用户可调（归 App 界面）：** 纠正 AI 的理解、改关联、「我来归类」、「下一轮先让 AI 说明」。SDK 只收已决定的结果：纠正是一条新输入（`about` 指向原输入），由 App 写在它自己的会话条目里；SDK 不提供「人改说明」的写入口。

### §3.7.4 四问

1. **有没有一段执行逻辑，另一家 App 几乎一定要换？** 有一段：app-ref 认不认，归 App 注入。闭集里没有对应的槽，也不需要——它不是「换掉内置实现」，是 App 提供它自己的产品对象真值；按第 2 层实现注入落在 `createRuntime` 顶层。核对、闭集、提醒判据是笼子，不换。
2. **哪些数是当前场景的习惯？** 提醒上限、收工前挡不挡——换一个场景（写代码要它说清，客服对话可能一次都不想提醒）会变，进 `config.agent.inputReminders`。一句说明多长（500 字）、一条最多几个目标（8）、编号说明的措辞——换场景不变，是账的有界性，留作 Agent 模块常量。
3. **哪几样绝对不能配掉？** 说明无权威、不改 `state`；只说读到了的；不提前开跑；校验失败零落账；app-ref 只经解析器；提醒不带正文；`holdFinish` 到上限放行；系统工具闭集里有这一项（插件关不掉）。
4. **人在界面上能改的？** 见上「用户可调」。

## 谁看得见 `acknowledge-inputs`

- **常驻，和别的系统工具同一条求交：** 这台 Runtime 装了 Agent 模块 ∩ 这一跑的工具名单 ∩ 这一次的 Character ∩ 模式。没有输入的跑里它也在。理由见 H6（提示缓存）。
- **plan / ask 模式里可用。** 它是 `safe-read`，不改世界；人在计划阶段最常插话，那时正需要 AI 说清怎么理解。
- **App-tools 模式（`workspace: "app"`）里可用**：加进 `APP_MODE_SYSTEM_TOOLS`——它不读不写任何工作区，而全局助理这类场景正跑在这个模式里。
- **名单上没有它就不写编号说明、不提醒、不挡。** 不绕过 Character 或开跑名单——App 自己列了工具名单而没列它，等于这一跑不要说明；提醒一个看不见的工具只会把模型推向「调用未声明的工具」。编号说明的正文点名了 `acknowledge-inputs`，同一条理由（H16）。
- **工作区为零的 Agent（不带任何工具）**：没有它，同上。

## 包含

- **系统工具 `acknowledge-inputs`**（`tool/core/system.ts` 闭集与蓝图；`composition/core/system-tools.ts` 分派；`system-tools-agent.ts` 执行体；`system-tools-context.ts` 的 `SystemToolInput.inputHandling?`）：
  - `effectKind: "safe-read"`、`needs: "agent"`；登记上新增可选字段 `startsEarly: false`（`tool/core/catalog.ts` 的 `ToolRegistration`），`startEarly` 判据多一条：登记明说不提前的不提前。闭集里只有它一项带这个字段。
  - 入参：

    ```ts
    {
      items: Array<{                       // ≥ 1 条；同一次调用里同一条输入只出现一次
        input: string;                     // 这一跑读到的那条输入的编号（steer-… / 带进来的 input-…）
        treatment: "apply-now" | "later-step" | "new-task" | "needs-clarification"
                 | "not-adopted" | "answered" | "noted" | "merged";
        kind?: "supplement" | "correction" | "constraint" | "request" | "question";
        targets?: Array<{ kind: "input" | "app-ref"; id: string }>;   // ≤ 8，去重
        impacts?: Array<"objective" | "scope" | "priority" | "approach"
                      | "acceptance" | "outputs" | "constraint">;     // 去重
        note?: string;                     // 1–500 字
      }>;
    }
    ```

  - 按处理方式的必填（对应 Molis 需求书 §3.4「必须带」；S3 能做到的那一部分）：

    | treatment | 需求书要求 | S3 的核法 |
    |---|---|---|
    | `apply-now` | 当前步骤或本轮 | 本轮是隐含目标（说明本身落在这一跑的账上），不必另带；可带 `app-ref` |
    | `later-step` | 目标步骤 | S3 没有可寻址的步骤：至少带一个 `app-ref` 目标，或在 `note` 写明哪一步 |
    | `new-task` | 新任务提议 | `note` 必填，写提议；只记声明，不建任何东西 |
    | `needs-clarification` | 关联的问题 | `note` 必填，写要问什么；问题引用（pending）留 S4 |
    | `not-adopted` | 理由 | `note` 必填 |
    | `answered`、`noted` | 无 | 无 |
    | `merged` | 另一条输入 | 至少一个 `input` 目标 |

  - 目标：`input` 必须是**这一跑放进过上下文的另一条输入**（含带进来的），不是自己；`app-ref` 经解析器认可。`board-node` / `todo` / `pending` 现在不收：报 `TOOL_ARGUMENTS_INVALID`，原话说明「这一种目标还不接受」，参数形状的枚举里也不列它们。
  - 成功时回给模型一句有界的话：记下了哪几条、各是什么处理方式，并说明「这是你的声明，不是已发生的记录」。
- **说明账** `agent/core/input-handling.ts`（新）：`createInputHandling({ emit, resolveAppRef?, limits })`，方法 `noteApplied(ids)`、`noteRead(ids, callId)`、`noteReplyKept(callId)`、`acknowledge(items, { toolCallId? })`、`reminder()`、`holdFinish()`；导出 `DEFAULT_INPUT_REMINDERS`、`MAX_HANDLING_NOTE_CHARS`（500）、`MAX_HANDLING_TARGETS`（8）。开跑时带进来的那几条作为已放进上下文起头。纯规则与这一跑的状态在一处，不拆成校验器 / 状态 / 提醒三个文件。
- **控制面**（`agent/core/control.ts`）：钩子加 `onReplyKept?(callId: string | undefined)`，每次 `noteReplyKept` 都调，不论这一次有没有读到。`AgentControl` 接口不变。
- **循环**（`agent/core/loop-contract.ts` 的 `guards.inputHandling?`；`loop-tools.ts`：一批跑完、最后一条观察入历史之前取 `reminder()` 附上；`loop-reply.ts`：收工钩子之后、提记忆候选之前取 `holdFinish()`，挡的样子和收工钩子一样——这段回答留进历史、`noteReplyKept`、附提醒、发 `model-response-repair{ reason: "input-unacknowledged" }`、回 `next`；挡的判据把这段回复将要读到的那几条一并算上，且只在 `state.turn + 1 < maxTurns` 时挡；`loop-model-call.ts`：`startsEarly === false` 不提前）。
- **编号说明**（`agent/core/compaction-history.ts` 新增 `inputIdRecord(id)`；`loop-boundary.ts` 取走每条补充后紧跟一条；`composition/core/start-agent-run.ts` 每条带进来的输入后紧跟一条）：`source: "runtime"`、`preserve: true`（压缩后仍在，否则压缩之后模型认不出编号），正文是固定措辞加编号，不带输入正文。后续一跑的历史渲染（`historyFromTurns`）不变——那里早已带编号。
- **提醒**（`context/core/reminder.ts`）：`ReminderKind` 闭集加 `"unacknowledged-input"`，`REMINDER_KINDS` 同步；`ReminderSources` 不加成员（它是每条观察各算一次的那条路，这一种只在一批末尾算）。措辞固定：哪几条编号读到了还没说明、请调 `acknowledge-inputs`、它只是声明不改任何东西、这句来自引擎不是人。
- **事件**（`model/core/types.ts`）：
  - 新增 `inputs-acknowledged { callId?: string; toolCallId?: string; items: readonly InputHandlingItem[] }`，`InputHandlingItem = { steerId, treatment, kind?, targets, impacts, note? }`。`callId` 与这段回复的 `usage-recorded.callId` 相同；回复没有调用身份时不写（与 S1「没有调用身份不报读到」同一口径）。`toolCallId` 与同一笔 `tool-call` 事件的 `callId` 相同。
  - `model-response-repair.reason` 加 `"input-unacknowledged"`。
  - 公开类型 `InputTreatment`、`InputKind`、`InputImpact`、`InputTarget`、`InputHandling`。
- **投影**（`session/core/input-receipts.ts`）：`InputReceipt` 加 `handling?: InputHandling`（最新一次：`treatment`、`kind?`、`targets`、`impacts`、`note?`、`callId?`、`toolCallId?`）与 `handlingRevisions?: number`（说明过几次，没有就不给）。**`state` 的推法一个字不改。**「读到了、没说明」= `state === "read" && handling === undefined`，不另起字段。投影不重核（核在引擎），账上有什么就投什么。
- **配置**（`composition/core/config.ts`）：`config.agent.inputReminders`，分层合并与校验同 `agent.sleep`；不合法沿用现有配置错误码。
- **App 注入**（`composition/core/runtime.ts`、`runtime-scope.ts`）：`createRuntime({ appRefs?: AppRefResolver })`，`interface AppRefResolver { resolve(ref: string, at: { readonly session: string; readonly run: string }): Promise<boolean> }`。每次调用里每个不同的引用问一次，不跨调用缓存（App 的真值会变）。`ref` 1–256 字、无控制字符，其余由解析器判。
- **装配**（`agent-run-collaborators.ts` 建说明账、接三个钩子与 `emit`；`agent-run-tool-runner.ts` 交给系统工具执行器；`agent-run-drive.ts` 给循环那个窄口，并在窄口外判这一轮名单里有没有 `acknowledge-inputs`；`agent-run-launch.ts` 类型；`runtime-support.ts` 的 `APP_MODE_SYSTEM_TOOLS` 加一项）。
- **错误码**（`kernel/core/error.ts`）：`AGENT_INPUT_NOT_READ`（不是这一跑读到的输入；原话分清「不在这一跑」「还没读到」「已撤回」）、`AGENT_INPUT_REF_REJECTED`（原话分清「这台 Runtime 没接解析器」「App 不认这个引用」）。形状与必填沿用 `TOOL_ARGUMENTS_INVALID`。

## 不包含

- **`board-node` / `todo` / `pending` 目标**，以及 `later-step` 指向真实步骤、`needs-clarification` 指向真实问题：第四刀（任务板与待办引用输入）与 pending 的 `about`（已推后）。
- **任务板、`new-task` 的实际建任务或提议入板**（D2 的「先提议、你点头才进」归第四刀与 App）。
- **跨 Run 的说明**：上一跑读到没说明的，这一跑不能补说明；App 的「下一轮先让 AI 说明」走一条新输入（`about` 指向旧的），模型说明新的那条，可用 `merged` 指向本跑里的另一条。
- **说明的撤销、人改说明的写入口与界面**：归 App。
- **提醒进账、提醒次数进投影**。
- **子 Agent 的转向**（`SubagentControls.steer`）不变；父跑不替子跑说明，子跑也不替父跑说明。
- **开场输入的说明**：开场那几句不是补充，不在 `projectInputReceipts` 里（S1 口径），也不能被说明。
- Molis 的任何代码；新槽、新模块、新目录。

## 允许修改路径

- 代码：
  - `packages/sdk/src/agent/core/`：`input-handling.ts`（新）、`control.ts`、`loop-contract.ts`、`loop-tools.ts`、`loop-reply.ts`、`loop-model-call.ts`、`loop-boundary.ts`、`compaction-history.ts`、`index.ts`；`agent/api/index.ts`。
  - `packages/sdk/src/tool/core/`：`system.ts`、`catalog.ts`。
  - `packages/sdk/src/context/core/`：`reminder.ts`、`index.ts`（若导出变）。
  - `packages/sdk/src/model/core/`：`types.ts`、`index.ts`；`model/api/index.ts`。
  - `packages/sdk/src/session/core/`：`input-receipts.ts`、`index.ts`；`session/api/index.ts`。
  - `packages/sdk/src/composition/core/`：`system-tools.ts`、`system-tools-agent.ts`、`system-tools-context.ts`、`agent-run-collaborators.ts`、`agent-run-tool-runner.ts`、`agent-run-drive.ts`、`agent-run-launch.ts`、`start-agent-run.ts`、`runtime-support.ts`、`runtime.ts`、`runtime-scope.ts`、`config.ts`。
  - `packages/sdk/src/kernel/core/error.ts`；`packages/sdk/src/index.ts`。
  - `tool/core/system.ts` 在整合基点上已近 1500 行（问卷字段又加了 85 行），是蓝图登记表；本刀只加一份蓝图，不借机拆它。`system-tools-agent.ts` 合入问卷后 485 行，本刀在那里只加参数解析与转交，判据都在 `agent/core/input-handling.ts`。
- 测试：新增 `packages/sdk/test/input-handling.test.ts`、`packages/sdk/test/input-handling-node.live.test.ts`、`packages/sdk/test/fixtures/input-handling-consumer.mjs`。受影响的既有用例，每一处在验收记录里写明为什么变：`system-tools-closed-set.test.ts`（闭集多一项）、`app-mode.live.test.ts`（`APP_MODE_SYSTEM_TOOLS` 的字面断言）、`public-surface` 快照（只多本刀的类型与常量名）、`agent-streaming-tools.test.ts`（多一条「不提前」判据，原有断言不变）、断言补充入模后请求体精确形状的用例（多一条编号说明）、`module-config.test.ts`（新配置组）。
- 文档：本文件；`control.md`「输入回执」第 4 条链到本文件；`modules/tool/system.md`（闭集加「处理说明」一项，写清 `safe-read`、无权威、不提前开跑）；`kernel/context/reminder.md`（来源闭集加第五种及其「只附在一批末尾」的触发点）；`engines/agent/loop.md`「流式边收边跑」加第四条判据；`requirement-order.md`；`docs/slices/README.md`；`packages/sdk/src/agent/README.md` 的「可配与可换」一节（`config.agent.inputReminders`）。

## 正常 / 失败 / 取消 / 恢复

对应消费 App 需求书 §7 的几行：

- **正常：**
  - 一条补充在边界放进上下文，请求体里原文之后紧跟它的编号说明。模型这一段回复里调 `acknowledge-inputs` 说明它：账上 `steer-read` 之后有一条 `inputs-acknowledged`，`callId` 等于那一次 `usage-recorded.callId`；投影 `state: "read"`、`handling` 是那条说明、`handlingRevisions: 1`；这一批末尾没有提醒。说明放在这一批第一条还是最后一条，结果相同。
  - 同一条再说明一次（改了主意）：再落一条，投影取最新，`handlingRevisions: 2`，`state` 不变。
  - `merged`：两条同一边界进来，说明一条并入另一条，两条各自的 `handling` 都在。
  - 带进来的排队输入：开场即在上下文、编号说明在原文之后，第一段被留下的回复读到后可以说明，规则相同。
- **读到了但没说明：**
  - 带着它的那段回复跑了一批工具、没说明 → 这一批最后一条观察后面附 `[unacknowledged-input]`，只有编号；账上的 `tool-result` 正文没有它。下一段回复仍没说明 → 再附一次。到 `max` 次后不再提醒。
  - 一段回复后只提醒一次：压缩后、暂停恢复后再过边界，不重复附。
  - 这一跑以一段不带工具的回答收工：`holdFinish` 关着就照常 `completed`，投影是「读到了、没说明」。打开着：挡回、附同一句提醒、账上一条 `model-response-repair{ reason: "input-unacknowledged" }`；模型说明了就照常收工；一直不说明，挡满上限后照常 `completed`；只剩最后一轮时不挡。
  - 这一轮名单里没有 `acknowledge-inputs`（Character 或开跑名单没列它）：不提醒、不挡，照常收工。
- **失败**（都是这一次工具调用失败、回给模型一句读得懂的错误，这一跑接着走，账上没有 `inputs-acknowledged`）：
  - 处理方式 / 类型 / 维度不在闭集、`items` 为空、同一条输入出现两次、目标重复或超过 8 个、`note` 为空或超过 500 字、按处理方式该带的没带、`merged` 没有 `input` 目标或指向自己、`input` 目标不是这一跑放进过上下文的、目标种类是 `board-node` / `todo` / `pending`：`TOOL_ARGUMENTS_INVALID`。
  - 点名的输入不在这一跑（会话队列里没带进来的、别的跑里的、编出来的）、还没读到、已撤回：`AGENT_INPUT_NOT_READ`。
  - `app-ref` 没有解析器（解析调用为零）、解析器说不认、解析器抛错：`AGENT_INPUT_REF_REJECTED`。
  - 一次调用里一项不过，整次失败，前面核过的也不落。
  - 说明事件落盘失败：与这一跑其他进度落盘失败同一条规则（S1）：账不可信就不往下走。
- **取消：**
  - 解析器等待中这一跑被取消：不落账（终态之后的事件不收）；投影是「读到了、没说明」，`endedBy` 照 S1。
  - 回复被打断：这段回复里的说明一笔都不落——它不提前开跑，打断后整批不执行。
  - 取消 / 停止时还有读到未说明的：不新增事件，投影照实。
- **恢复：**
  - 读到之后、说明之前真实子进程被 SIGKILL：重启收口照 S1/S2 写 `run-recovered` + `failed(RUN_INTERRUPTED)`；那条输入是 `read`、没有 `handling`；收口零模型调用、不提醒、不开新跑；读到了的不进会话队列（S2 只收没读到的）。
  - 说明落盘后关掉 Runtime、同盘重开：投影的 `handling`、`handlingRevisions` 一致。
  - 续跑（`history: "session"`）：上一跑的说明以那次 `acknowledge-inputs` 的工具调用出现在历史里（数据），上一跑读到没说明的不在这一跑提醒、也不能在这一跑说明。

## 验证与完成标准

1. 两份 `tsc`；SDK 构建（由统筹在锁内跑）。
2. `vitest run`：新增 `input-handling.test.ts`；S1、S2 四份；`agent-streaming-tools`、`system-tools-closed-set`、`app-mode.live`、`module-config`、`public-surface`、`agent-control-settlement.live`、`run-recovery.live`、待办与提醒的既有用例。
3. **公开入口证据**（内存 Host，脚本化模型发真实工具调用帧）：
   - 请求体：补充与带进来的输入后各有一条编号说明，不带正文以外的东西；工具名单里有 `acknowledge-inputs`，且同一跑每一次请求的工具名单逐字节相同（有无输入、说明前后）；plan、ask、App-tools 模式里可用。
   - 说明：`inputs-acknowledged` 的 `callId` 等于同一次 `usage-recorded.callId`、`toolCallId` 等于同一笔 `tool-call`；投影 `handling` / `handlingRevisions` 正确、`state` 始终是 `read`；批内先后顺序不影响「没有提醒」；改口后取最新。
   - 失败矩阵：上一节每一种各一条，断言错误码、账上零 `inputs-acknowledged`、这一跑照常走完；`app-ref` 没解析器时解析调用计数为零；解析器认 / 不认 / 抛错三种。
   - 不提前开跑：用「流后半段等工具跑过才放」的 Host（同 `agent-streaming-tools`），流结束前说明工具零调用；带说明的那段回复被打断，账上没有说明。
   - 提醒：不说明时恰好 `max` 次（默认 2；配 1、配 0 各一条），每次只有编号、不含输入正文（含一条应用来源的输入），`tool-result` 事件正文里没有提醒；一段回复后过两次边界（压缩）只提醒一次；名单没有它时零提醒。
   - 收工：`holdFinish` 关——不说明照常 `completed`、零挡；开——挡次数等于 `model-response-repair{ reason: "input-unacknowledged" }` 条数且不超过上限，最终 `completed` 不是失败，只剩一轮时不挡；说明后立刻放行。
   - 范围：会话队列里没带进来的编号、上一跑的编号、撤回的编号都 `AGENT_INPUT_NOT_READ`；带进来的读到后可说明；子 Agent 那一跑的输入父跑说明不了。
4. **真实 Node Host**（`input-handling-node.live.test.ts`，回环真实 HTTP 流、真实磁盘）：
   - 真实请求体里有编号说明；真实 `tool_use` 帧调 `acknowledge-inputs`，账与投影一致，`callId` 对得上真实那次调用；关掉 Runtime 同盘重开，投影一致。
   - 真实子进程读到之后、说明之前 SIGKILL：新 Runtime 收口前后投影都是 `read` 无 `handling`，收口后 `endedBy` 为 `failed / RUN_INTERRUPTED`、零模型请求；之后的续跑请求体里没有针对旧输入的提醒。
   - `holdFinish` 打开时，一次真实 HTTP 的收工被挡、第二次请求体里有提醒、说明后完成。
5. **干净包消费者**：本轮构建后 `pnpm pack`，独立临时目录离线安装，`input-handling-consumer.mjs` 只 import 已安装的公开包，真实 Node Host + 回环 HTTP：编号说明、说明落账与投影、改口、未读到拒绝、app-ref 解析器注入、提醒上限、重开一致。
6. **变异**（各自复原后确认无残留）：
   - 去掉「必须已读到」（只核编号存在于这一跑或干脆不核）→ 未读到 / 别的跑 / 队列编号几条必须变红；
   - 去掉提醒上限 → 上限与 `holdFinish` 放行几条必须变红；
   - 说明改变 `state`（例如投影在有说明时改成别的状态，或说明时补一笔读到）→ `state` 不变的断言必须变红；
   - 让它提前开跑 → 不提前与打断几条必须变红；
   - 提醒里带上输入正文 → 提醒不带正文那条必须变红；
   - `holdFinish` 不看剩余轮次 → 只剩一轮时不挡那条必须变红。
7. 真实 Provider：本机无 Key 时写「未跑」。**观察项（不进本刀完成门）**：真实模型下读到后本轮结束前的说明率、与人工标注的归类一致率，属于 Molis 需求书 §12.3 / §12.5「先观察两周再定门」，由消费 App 侧跑。

## 实现中的取舍（2026-10-12）

与合同草稿的差别，每处都是实现时才碰到的：

- **`holdFinish()` 回提醒文字，不回布尔。** 合同写的是 `{ reminder(): string | undefined; holdFinish(): boolean }`。挡的同时要把那句提醒拿出来并**计入次数**，分成两个调用会让「判断挡不挡」和「取提醒」各算一遍次数、或要在循环里记一个中间状态。回 `string | undefined` 一次做完；循环里「还剩轮次」的判断仍在调用之前，所以没轮次时次数不被白白消耗。
- **说明账的类型叫 `InputHandlingLedger`。** 公开类型 `InputHandling`（投影里的 `handling`）占了 `InputHandling` 这个名字，账本身不公开，改叫 Ledger。
- **多了两个控制面钩子的接线，没多钩子。** 合同只加 `onReplyKept`；为了区分「还在队里」「放进上下文还没读到」「撤回了」三种不同的拒绝原话，装配根还把已有的 `onSteer` / `onSteerWithdrawn` 同时喂给说明账（`noteAccepted` / `noteWithdrawn`），没有新增钩子。
- **一次调用最多说明 32 条（`MAX_HANDLING_ITEMS`）。** 合同没写上限；账与事件要有界，这一跑的输入数本来就有界，32 够用且是账的有界性，不随场景变，留作 Agent 模块常量。
- **`app-ref` 解析器收到的 `at.run` 在 Run 开跑前是空串。** 解析只发生在工具执行时，那时 `currentRunId` 一定已填；空串只是类型上的兜底，没有实际路径会用到它。
- **变异「提醒里带上输入正文」不适用。** 说明账结构上拿不到输入正文（只有编号），要让提醒带正文得先改数据流。换成同样守「提醒位置」的变异：**每条观察都提醒**（而不是一批的最后一条）→ 「先看一眼再说明」那条变红。
- **既有用例的预期变化。** `reminder.test.ts`（来源闭集四种→五种）、`app-mode.live.test.ts`（`APP_MODE_SYSTEM_TOOLS` 的字面断言多一项）、`public-surface` 快照（只多本刀的 9 个名字：`AppRefResolver`、`InputHandling`、`InputHandlingItem`、`InputImpact`、`InputKind`、`InputRemindersConfig`、`InputTarget`、`InputTreatment`、`DEFAULT_INPUT_REMINDERS`）。其余断言补充入模后请求体精确形状的既有用例没有变（没有哪条断言整个 messages 数组的全等）。
- **没有改 `tool/core/system.ts` 的结构。** 只加了一个名字、一份蓝图和 `startsEarly` 的一行透传，没有借机拆它。
- **常驻工具的代价。** 每次请求多一份约 700 字符的 schema（可被提示缓存）；换来的是跑中不切换工具名单。`App-tools` 模式的名单（`APP_MODE_SYSTEM_TOOLS`）多了这一项，只是上限：开跑仍要点名才有。

## 验收记录（2026-10-12）

### 工程通过

- 两份 `tsc`、SDK 构建通过。
- 新增 `input-handling.test.ts` 22 条（内存 Host，公开入口；模型是按请求体回帧的脚本函数，回复里点名真实的输入编号）：
  - 请求体里补充之后紧跟一条只有编号的说明（说明里没有正文）；说明工具常驻，每次请求的工具名单逐字节相同；
  - 说明落账：`callId` 等于说这句话的那段回复的 `usage-recorded.callId`，`toolCallId` 等于那笔 `tool-call`；投影有 `handling` / `handlingRevisions`，**`state` 仍是 `read`**；去掉说明事件后同一本账推出的 `state` / `readBy` 一样；重放同一本账投影相等；
  - 改口：两次都落账、取最新、`handlingRevisions: 2`；`merged` 并入另一条，两条各自的 `handling` 都在；
  - 失败矩阵 14 笔一口气：空 `items`、处理方式不在闭集、`not-adopted` 没 `note`、`merged` 没 `input` 目标、`later-step` 什么都没带、`board-node` 目标、同一次调用里同一条输入出现两次、`input` 目标不在这一跑、`input` 目标指向自己、`note` 超长 → `TOOL_ARGUMENTS_INVALID`；点名编造的 / 已撤回的输入 → `AGENT_INPUT_NOT_READ`；没解析器的 `app-ref` → `AGENT_INPUT_REF_REJECTED`；同一次调用里一项合格一项不合格 → 整次失败。**账上一条 `inputs-acknowledged` 都没有**，这一跑照常走完；
  - 会话队列里没带进来的、别的跑里的输入都说明不了；带进来的（S2）读到后可以说明，投影同时带着 `carried`；
  - `app-ref`：认 → 落账带目标，同一次调用里同一个引用只问一次，解析器收到会话与 Run；不认和抛错 → `AGENT_INPUT_REF_REJECTED`，抛错的原文（`SECRET-INTERNAL-DETAIL`）不出现在账里；没注入 → 一律拒；
  - 不提前开跑：流里拼完整的说明调用，在 `[DONE]` 之前 60ms 内账上没有说明也没有工具结果，放行后才执行；回复被打断丢弃时说明一笔不落，账上只有 `TOOL_INTERRUPTED` 占位；
  - 提醒：不说明时默认恰好 2 次（请求体里 `[unacknowledged-input]` 的累计数 0、0、1、2、2）、只有编号不含输入正文（含应用来源）、事件账里 `tool-result` 正文没有提醒；`max` 配 1 只提醒一次、配 0 一次不提醒；不合法的配置（9、−1、1.5、`holdFinish: "yes"`）创建 Runtime 当场 `RUNTIME_OPTIONS_INVALID`；批内先看一眼再说明、说明在前或在后都没有提醒；名单里没有说明工具时不提醒、不挡；
  - 收工：`holdFinish` 关着零挡、打开时挡次数等于上限（2）、最终 `completed`、提醒只写编号；挡后说明了就放行；只剩最后一轮（`maxTurns: 2`）时不挡；
  - 模式：plan、ask、`workspace: "app"` 里工具名单都有它；
  - 说明账的状态矩阵（确定性）：还在队里 / 放进上下文还没读到 / 撤回 / 编造 → `AGENT_INPUT_NOT_READ` 零落账；解析器等待中被取消 → 不落账；同一段回复只提醒一次、说明过的不再提醒、`holdFinish` 把这段回复将要读到的也算上且受同一上限。
- 新增 `input-handling-node.live.test.ts` 3 条（真实 Node Host、真实磁盘、本机回环真实 HTTP 流）：
  - 真实请求体里补充之后跟编号说明、每次请求都带说明工具；真实 `tool_use` 帧调说明工具，`callId` 对得上真实那次调用；关掉 Runtime 同盘重开，投影与回放一致；
  - `holdFinish` 打开：第一次想收工被挡，第二次请求体里有只写编号的提醒，说明后完成，`model-response-repair{ input-unacknowledged }` 一条；
  - 真实子进程里补充已被读到（回复被留下）、说明之前被 SIGKILL：收口前 `readRunProgress` 投影是「读到、没说明」；`recoverRun` 零模型请求、`failed / RUN_INTERRUPTED`；读到了的**不进**会话队列；收口没开新跑；之后换一个能出网的新 Runtime 续跑（`history: "session"`），请求体里没有提醒，投影为空。
- 干净包：本轮构建后 `pnpm pack`，在仓库外空目录 `file:` 依赖 + `pnpm install --offline --ignore-scripts`，`input-handling-consumer.mjs` 通过（编号说明、说明落账与投影、未读到拒绝、`app-ref` 认 / 不认且解析器收到会话与 Run、改口、`max: 1` 的提醒只一次且不带正文、重开回放一致），同包上 S2、S1 的消费者也通过。
- 定向回归 33 个文件 301 条通过（1 条跳过）：S1、S2、本刀各两份，闭集、模块配置、提醒、公开面、结构守卫、流式工具、待办、错误码、App-tools 模式、控制面三份、Run 恢复、续聊两份、子任务写回两份、会话投影与注入、AskUser 与问卷字段、钩子、迁移守卫、循环边界、会话生命周期。
- 变异（各自复原后确认源码无残留）：不核「已读到」→ 3 条红；去掉提醒上限 → 4 条红；说明改 `state` → 1 条红；让说明工具提前开跑 → 10 条红；每条观察都提醒 → 1 条红；`holdFinish` 不看剩余轮次 → 1 条红。
- **全量发现的一处真回归，已修：** 全量里 `compaction-retention.test.ts` 红了一条——编号说明 `preserve: true`（压缩后要仍在），而「保留的记录」都会作为「必须记住的指示」交给摘要器，于是摘要器的 `instructions` 里多出两条 `[input id] …`。编号说明不是人交代的话：`partitionCompactible` 里 `source === "runtime"` 的保留记录仍留在历史里、但不进摘要器的 `instructions`。新增 `压缩之后编号仍在` 一条（压缩发生后请求体里编号说明还在、晚到的说明照常落账、摘要器拿到的指示里没有编号说明）；变异（把编号说明也交给摘要器）→ 这一条与 `compaction-retention` 共 2 条变红，复原后绿。
- **SDK 全量**（静默时段改走低优先级侧道：分 9 批、每批先拿 lane 且 1 分钟负载 < 8、`nice -n 19`、`--maxWorkers=2`）：332 个文件、3 700 余条；上面那一条回归之外只有 `agent-budget.live.test.ts` 的「墙钟到点取消正在等待的第二次请求」一条失败。它单独重跑 8/8 通过，且在不含 S2 / S3 的基线上整机满载时同样出现过（第一次全量的失败集里就有它）：整机负载下的计时问题，不是本刀引入。**修复回归后没有再整体重跑一遍全量**，只重跑了受影响的 7 个文件（压缩相关、输入回执三刀）76 条与 4 个真实 Host 文件 25 条。
- 修复后重建、重新 `pnpm pack`，S3、S2、S1 三份干净包消费者在同一个包上再次通过。

### 真实产品实操

未跑。真实 Provider（本机无 Key）、Molis 生产入口（D7 未满足）都没有跑；上面的 HTTP 对端是本地脚本服务。真实模型下的说明率与归类一致率属 Molis 需求书 §12.3 / §12.5 的观察项，由消费 App 侧跑，不进本刀完成门。

### 用户验收

未进行。

## 决策记录

**H1 说明点名的输入必须已在这一跑读到。**
- 决定：只收这一跑里 `state` 为 `read` 的输入；放进上下文还没读到、撤回的、会话队列里没带进来的、别的跑里的一律 `AGENT_INPUT_NOT_READ`。
- 理由：「读到」是 S1 定下的唯一事实；说明挂在一条模型可能没看过的输入上，就是一句没有依据的话（Molis 不变量 1）。单一事实主人：读到只由循环报，说明账只消费它。
- 放弃：放进上下文即可说明（会出现「AI 的理解」挂在一段被打断丢弃的回复上）；按会话范围认编号（跨 Run，见 H8）。

**H2 `acknowledge-inputs` 不在流里提前开跑。**
- 决定：登记上 `startsEarly: false`，提前开跑的判据多一条；它总在所在那段回复被留下、读到已记之后执行。
- 理由：只读工具提前开跑时回复还没被留下，读到还没记，核会误拒；就算放过，回复被打断后说明已经落账，账上就有一句来自作废回复的话。这是收紧，不是放宽门禁。
- 放弃：把「已放进上下文」也当可说明并暂存到回复被留下再提交（多一套暂存和撤销，状态翻倍）；把它改成 `user-visible`（那一档会升级审批，plan 模式里也受限）；按工具名在循环里特判（循环不该认识工具名）。

**H3 同一条输入可以再说明；都落账，投影取最新。**
- 决定：每次成功的说明都是一条 `inputs-acknowledged`；`handling` 取最新，`handlingRevisions` 计数；完整历史在账上。不另设每条的改口上限，轮次与工具预算已经封顶。
- 理由：模型做着做着改主意是真实情况；只记第一次会让界面显示过时的理解，只留最后一次又抹掉「AI 改过口」这个对人有用的事实。不加数字。
- 放弃：后一次覆盖前一次不留痕；第二次报冲突（逼模型撒谎或沉默）。

**H4 一次调用一条事件，整次原子。**
- 决定：`inputs-acknowledged { callId?, toolCallId?, items }`，一项不过整次失败、零落账。
- 理由：工具调用是模型的一次声明，账跟着调用走才对得上 `tool-call` / `tool-result`；部分落账会让模型和账对不上「到底记了哪几条」。
- 放弃：每条输入一条事件（Molis §6.1 的单数写法）——拆开之后部分成功无法避免，且同一调用的几条之间失去关联。

**H5 提醒附在一批工具的最后一条观察上；收工挡回用同一句。**
- 决定：一批跑完、最后一条观察交回模型之前，若有读到未说明、未到上限、这段回复后还没提醒过的，附一条 `unacknowledged-input`；自然收工时（`holdFinish` 打开）挡回并附同一句。读到它的那段回复就是第一次机会，没说明就在它这一批末尾提醒。
- 理由：沿用「工具执行完之后、观察交回模型之前」这个已有触发点，不另开第二条提醒通道；放在一批末尾，这一批里的说明先算进去，做对的不被冤枉。读到即是那段回复被留下的时刻，「读到后的下一次回复」与那段回复本身重合；再宽限一段，人看到「AI 的理解」要晚一整轮工具往返。
- 放弃：每条观察各算一次（会抢在批内说明之前）；放在模型边界单独推一条运行时消息（改动提醒册的固定触发点，且压缩、暂停恢复都会多过边界）；宽限一段回复再提醒。

**H6 工具常驻，不按有没有输入切换。**
- 决定：和其他系统工具一样按名单、Character、模式求交，一跑里名单不变。
- 理由：工具定义在请求前缀最前面，跑到一半加进来或摘掉，会让这一跑之后每一次请求的提示缓存整段失效，代价远大于一份约两百 token、可被缓存的 schema；跨 Run 的缓存也因为名单稳定而能复用。`find-tools` 那种「没延后就摘掉」是按装配一次定死，不是跑中切换，不构成先例。
- 放弃：只在存在读到未说明的输入时暴露（每次切换整段缓存失效，且模型在读到前不知道有这个工具）；开跑时按有没有带进来的输入决定（补充多数在跑中才到）。

**H7 名单上没有它就不提醒、不挡；不绕过 Character 或开跑名单。**
- 决定：提醒和挡都以「这一轮名单里有 `acknowledge-inputs`」为前提，判在装配根。
- 理由：门禁不放宽——App 列了名单就是 App 的决定；提醒一个看不见的工具会把模型推向调用未声明的工具（`MODEL_TOOL_NOT_DECLARED`）。
- 放弃：系统强制把它塞进每一跑（绕过 App 的名单与 Character）。

**H8 只认这一跑放进过上下文的输入，不跨 Run。**
- 决定：`input` 目标与说明对象都限于这一跑放进过上下文的输入（含带进来的）；`about` 指向的旧编号不能作为目标（S1 的 `about` 只是一个寻址片段，不保证是 SDK 的输入）。
- 理由：每一跑有自己的控制面和账，投影按一本 Run 账推；跨 Run 要查会话全量，就多了一个第二事实源。App 的「下一轮先让 AI 说明」用一条新输入加 `about` 就能表达。
- 放弃：按会话范围认编号；允许把 `about` 当目标。

**H9 app-ref 解析器在 `createRuntime` 顶层注入，不是槽、不在 Session 级。**
- 决定：`appRefs?: { resolve(ref, { session, run }): Promise<boolean> }`；没注入一律拒且零调用；抛错按拒；不缓存。
- 理由：SDK 没有内置实现可换，槽的意义（换掉一段内置执行逻辑）不成立，加槽还要改 `SLOT_NAMES` 规格；产品对象的真值在 App 一处，按 Runtime 注入一次即可，解析器自己按 `session` 分流。Session 级只装得下可落盘的声明，装不下活对象（§3.7.2）。
- 放弃：新增 `input-ref` 槽；随场景包或 `sessions.create({ executors })` 交；不经解析器直接收任何字符串（等于让模型凭空编关联）。

**H10 提醒只写编号，不引用输入正文。**
- 决定：提醒正文 = 引擎固定措辞 + 编号，不带任何输入原文。
- 理由：引擎口吻的提醒看起来比工具输出更可信；把应用 / 同伴写的话搬进提醒，就是让它们换了身份。编号说明已经紧跟在原文后面，模型对得上。也省 token。
- 放弃：引用前几十个字帮模型认（要为应用 / 同伴来源另做数据包裹，且与原文重复）。

**H11 模型经编号说明认输入，编号就是真实的 `steerId`。**
- 决定：输入放进上下文时紧跟一条 `preserve: true` 的运行时说明，写它的编号；不另铸短编号。
- 理由：单一身份——账、投影、App 和模型用同一个编号，不多一张映射表；编号本身很短（`steer-<序号>-<随机>`）。人的原文一个字不改，和后续一跑的历史渲染（早已带编号）一致。
- 放弃：给人的原文加前缀（改了人的话）；按一跑内的顺序铸 `i1`、`i2` 短号（第二个身份，压缩和续跑后对不上）；只在提醒里列编号（模型对不上是哪一条）。

**H12 `holdFinish` 默认关；开着也只在还剩轮次、未到上限时挡。**
- 决定：默认 `false`；挡的判据含这段回复将要读到的输入；`state.turn + 1 < maxTurns` 才挡；结局仍是 `completed`。
- 理由：D8「不阻塞收工」；挡掉最后一轮会把一次本来完成的跑变成轮次耗尽，那等于用一句声明改写了结局。
- 放弃：默认打开（多数场景没必要多一轮往返）；单独一个挡次数上限（与提醒上限重复，两个数说同一件事）。

**H13 类型（`kind`）是 5 值闭集。**
- 决定：`supplement` / `correction` / `constraint` / `request` / `question`，对应 Molis 需求书 §3.1 的补充、纠正、约束、新需求、提问。
- 理由：自由文本的类型界面没法画、也没法统计归类一致率（§12.5）；这五种在写代码、写文章、客服里都成立，不是某一个产品的语言。
- 放弃：自由字符串；由 App 注册类型表（多一个配置面，而产品语言的映射本来就在 App 那一侧）。

**H14 S3 里 `later-step` / `new-task` / `needs-clarification` 用 `note` 补足「必须带」。**
- 决定：没有可寻址的步骤和问题时，`later-step` 要一个 `app-ref` 或 `note`，`new-task`、`needs-clarification`、`not-adopted` 要 `note`；`apply-now` 的「本轮」是隐含目标。
- 理由：让模型能如实表达真实意图（「这条留到第 4 步」），而不是因为 SDK 还没有任务板就被迫选错处理方式或沉默；第四刀有了 `board-node` / `todo` / `pending` 再收紧。
- 放弃：S3 里直接拒 `later-step` 等三种（模型会改用不准确的 `noted`，账上是错的理解）。

**H15 说明账与提醒判据放在 Agent 模块一个文件里。**
- 决定：`agent/core/input-handling.ts` 一份，持有这一跑的说明状态、核对规则、提醒与挡的判据；工具执行体只解析参数，循环只拿两个方法的窄口。
- 理由：三样共用同一份「谁读到、谁说明了、提醒过几次」的状态，拆开就得来回传整份上下文（§3.6 的「不该拆」）；放进 `control.ts` 会让控制面又当写主人又当策略（它已有 600 行）。
- 放弃：塞进控制面；拆成校验器 / 状态 / 提醒三个文件。

**H16 名单上没有 `acknowledge-inputs` 的那一轮，不写编号说明。**
- 决定：补充在模型边界放进上下文、排队输入开场带进来时，只有这一轮给模型的名单里有 `acknowledge-inputs` 才紧跟编号说明；判据与提醒、挡收工共用 `offersAcknowledgement(toolSpecs)`（`agent/core/input-handling.ts`）。原文照样进上下文，「读到」照样记。
- 理由：编号说明的正文是「Use it to refer to that input in acknowledge-inputs」。提醒早已按名单关掉（同一节「谁看得见」），说明却没关，模型在看不见那个工具的一跑里被指向它。2026-10-13 换包进 Molis 时发现：Molis 的角色还没有列这个工具，每一条补充都会带一句指向不存在工具的话。
- 放弃：改措辞不提工具名（编号对模型就没有用途，仍是一句无用的话）；在 App 侧过滤（App 看不见引擎写进历史的东西，也不该看）。

## 待统筹或用户决定

- **采用线要做的接线（不是本刀的决定，统筹排期）：** Molis 若在 Character 或开跑名单里显式列工具，要把 `acknowledge-inputs` 列进去，否则那几条线上没有说明也没有提醒（H7）；`app-ref` 要在 Molis 的 `createRuntime` 注入解析器，对接 Context Ledger 的对象引用（H9）；补充入模后请求体多一条编号说明，Molis 侧若有断言请求体形状的用例会随之变化（H11）。
- **与 Molis 需求书对齐（统筹）：** §3.4 没有给「类型」定值，本刀定成 5 值闭集（H13），需要 Molis 需求书照此补一行；§6.1 第 5 项写的是每条一件事件，本刀是一次调用一条事件带 `items`（H4），Molis 的 `handling` 从投影取，不受影响，但需求书草案的事件名与形状要按 SDK 合同改写（同 S2 的改写方式）。
- **与第四刀的接口点（S4 合同里定）：** S4 加 `board-node` / `todo` / `pending` 目标时，是否把 `later-step` 的「`note` 补足」收紧为必须带步骤目标（H14）；目标枚举扩大会改 `acknowledge-inputs` 的参数形状，升级那一次提示缓存失效一回。
