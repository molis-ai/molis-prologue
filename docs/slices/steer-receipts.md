# 输入回执（一）：补充有身份，读到有回执

> 状态：done（2026-10-11，SDK 侧第一刀；源码、真实 Node Host 与干净包消费者验证通过。消费 App 只接了新的异步 `steer` 返回值，输入回执的产品语义尚未接入；真实 Provider 未跑）。队列项：[控制：停止、转向、排队](../product/requirements/engines/agent/control.md)（第 9 段）新增的「输入回执」必须项，这是第一刀。来源：消费 App Molis Work 的输入回执需求（用户 2026-10-09 决定）。后面三刀各一份合同：会话级持久排队、处理说明与提醒、任务板与待办引用输入。

## 完成后能做什么

App 转向时可以带上三样东西：

- 自己的键；
- 来源：人、应用，或同伴会话；
- 它针对的那条旧输入（`about`）。

拿回来的是这一条的 `steerId`：

- 同一个键、同一份内容再提交一次，回的是原来那一条：账上不再多一笔，也不再打断一次。
- 同一个键换了内容，是冲突。

一条输入在放进模型上下文之前可以撤回，撤回本身也落账。

**读到。** 模型带着这条输入产出的一段回复，如果被留进了循环历史，账上就记一条 `steer-read`，并点名是哪一次模型调用。这个调用编号与同一个 Run 里那次调用的 `usage-recorded.callId` 相同。

**回执。** App 用一个公开纯函数 `projectInputReceipts(events)`，从一本账读出每条输入走到了哪一步：

- 已接收；
- 已放进上下文；
- 已读到；
- 已撤回；
- 没读到，并带上这一跑以什么终态结束。

应用和同伴会话写的话，在模型面前以数据出现，不冒充人说的话。

## 当前问题与证据

- **App 拿不到自己那一条的身份。** `steer()` 返回 void（`agent/core/control.ts:90`）。id 是 `steer-${++steerSequence}`，每个控制面都从 1 数起（`control.ts:172,338`），跨 Run 会重复。App 只能靠文本对上自己发的是哪一条。
- **`steer-applied` 证明不了模型回过话。** 它在 takeSteer 时就发了（`control.ts:396`、`composition/core/agent-run-collaborators.ts:104`），只说明这条进了这一跑的循环历史。之后可能发生三件事，账上都看不出来：
  - 窗口或预算闸门拒发（`agent/core/loop-model-call.ts:121-129`）；
  - 让出路径直接收工（`agent/core/loop.ts:124-128`）；
  - 回复被打断后丢弃（`agent/core/loop-reply.ts:64-71`）。
- **终态时没处理的转向，账上一个字都没有。** 还在队里的，和已进历史但没被读到的，都是这样。它们只在下一跑的 `history:"session"` 里补一句 steer-application-unconfirmed（`context/core/conversation.ts:176-179`）。
- **宿主代写的通知冒充人的话。** 消费 App 的任务图更新、等待唤醒、审查拒绝转告、会话来信，都走同一个 steer。在模型面前，它们和人说的话一模一样。
- 不能撤回。

## 调用链与写主人

```text
App → control.steer({ text, key?, source?, about?, interrupt? })
    → 控制面：校验、按键去重、铸 id（装配根注入：steer-<Runtime id>）、排队
    → onSteer：Run 账写 prompt{ steerId, source?, about?, key? }，落盘后返回 { steerId, replayed: false }
App → control.withdrawSteer(steerId)
    → 控制面：还在队里就同步移出
    → onSteerWithdrawn：账写 steer-withdrawn，落盘后返回
循环 → 模型边界取走（steer-applied，含义不变）→ 调模型 → 回复被留进循环历史
    → control.noteReplyKept(callId) → onSteerRead：账写 steer-read{ steerIds, callId }
App → projectInputReceipts(events) → 每条输入一行回执（纯函数，只读账）
```

- **控制面**（`agent/core/control.ts`）拥有队列、键表，以及「已放进上下文、待读到」的名单。它不认识时钟，也不碰账。
- **账**：事件只由 Session 这一条线写（经 Run 的 emit）。装配根（`composition/core/agent-run-collaborators.ts`）把控制面的钩子接到 emit 和落盘上。
- **读到由循环报**，只在判定这次回复被留下的五处：
  1. 工具轮记入历史；
  2. 截断续写记入历史；
  3. 收工钩子挡回、记入历史；
  4. 收工前还有排着的转向、记入历史；
  5. 正常完成写终态之前。

  以下几种都不报：打断、失败、空回复重采样、目标未达成被打回、让出收工、输出护栏绊停。
- **回执投影**归 Session（`session/core/input-receipts.ts`），只读 ModelEvent 的形状，不 import agent。
- **事件形状**归 Model（`ModelEvent`）。
- **入模渲染**归 Context：来源是 app 或 peer 的输入，以数据包裹入模，历史里也一样；被撤回的不入模。

## 四层

- **硬边界：**
  - 同一个键换了内容是冲突，不覆盖。
  - 撤回只在放进上下文之前有效。之后明确拒绝（`AGENT_STEER_ALREADY_APPLIED`）；已进上下文的，账上抹不掉。
  - 「读到」只由循环在回复被留下时报，App 写不进来。
  - 应用和同伴的话不以人的身份入模。
  - 终态之后不收转向，也不收撤回（沿用 `RUN_NOT_RUNNING`）。
- **可替换：** 自定义 `agent-loop` 槽如果不调用 `noteReplyKept`，它的转向一律算「没读到」。这是如实，不是猜。
- **App 可配：** 没有新配置。键、来源、针对哪条，都由每次调用给。
- **用户可调：** 撤不撤回、这条算谁说的，归 App 的界面。SDK 只收结果。

## 包含

- `SteerInput` 加三个可选字段：
  - `key`：一个寻址片段，规则同开始输入的幂等键；
  - `source`：`"person" | "app" | "peer"`，缺省是 person；
  - `about`：它针对的那条旧输入。
- `steer()` 返回 `SteerReceipt { steerId, replayed }`。
- `AgentControl` 新增三个方法：
  - `withdrawSteer(steerId)`；
  - `noteReplyKept(callId)`；
  - `takeSteerInput()`：带来源；原有的 `takeSteer()` 保留，仍只返回文字，给自定义循环用。
- `createAgentControl` 新增三个钩子：`newSteerId`、`onSteerWithdrawn`、`onSteerRead`。
- `ModelEvent`：
  - `prompt` 加 `source?`、`about?`、`key?`；
  - 新增 `steer-read { steerIds, callId }`；
  - 新增 `steer-withdrawn { steerId }`。
- 循环：`TurnState.callId` 记下发成功那一次的 Host 句柄 id；在五处调用 `noteReplyKept`。
- `projectInputReceipts(events)`，以及公开类型 `InputReceipt`、`InputReceiptState`。
- Context：
  - 新增 `wrapInputNote`；
  - `historyFromTurns` 处理 app/peer 来源与撤回；
  - Session 的对话投影带上 `source`，跳过被撤回的那一条。
- 错误码 `AGENT_STEER_NOT_FOUND`、`AGENT_STEER_ALREADY_APPLIED`。

## 不包含

- **跨 Run、跨重启的排队，与「带到下一跑」**：归第二刀（会话级持久排队）。本刀里没读到的输入，仍照原样在下一跑的 `history:"session"` 里出现。
- **键跨 Run 去重**：随第二刀一起做。本刀的键表只在一个 Run 内。
- 模型对输入的处理说明与提醒：第三刀。
- 任务板、待办引用输入：第四刀。
- pending 的 `about`，以及已回答 / 已过期事件：推后。另一个分支正在改 effect-policy。
- 子 Agent 的转向（`SubagentControls.steer`）不变。

## 允许修改路径

- 代码：
  - `packages/sdk/src/agent/core/` 下的 `control.ts`、`loop.ts`、`loop-reply.ts`、`loop-tools.ts`、`loop-model-call.ts`、`loop-state.ts`、`loop-boundary.ts`、`compaction-history.ts`；
  - `model/core/types.ts`、`kernel/core/error.ts`；
  - `composition/core/agent-run-collaborators.ts`、`composition/core/start-agent-run.ts`；
  - `session/core/input-receipts.ts`（新）、`session/core/conversation.ts`、`session/core/index.ts`、`session/api/index.ts`；
  - `context/core/conversation.ts`、`context/core/index.ts`；
  - `agent/api/index.ts`、`agent/core/index.ts`、`model/api/index.ts`、`model/core/index.ts`、`index.ts`。
- 测试：
  - 新增 `packages/sdk/test/steer-receipts.test.ts`、`packages/sdk/test/steer-receipts-node.live.test.ts`；
  - 受影响的既有用例，以及 public-surface 快照。
  - S1 收尾的干净包消费者：`packages/sdk/test/fixtures/steer-receipts-consumer.mjs`，由包外临时目录运行，只 import 已安装的公开包。
- 文档：`control.md`、`requirement-order.md`、`docs/slices/README.md`、本文件。

## 正常 / 失败 / 取消 / 恢复

- **正常：**
  - 转向返回 `steerId`。边界取走时发 `steer-applied`；回复被留下时发 `steer-read`，其中的 `callId` 等于紧邻的那条 `usage-recorded.callId`。
  - 同一边界取走的几条，由同一次调用读到。
  - 来源为 app 的，以数据包裹入模。
- **失败：**
  - 键不是一个寻址片段：`AGENT_CONTROL_INVALID`，零变化。
  - 同一个键换了内容：`RUNTIME_IDEMPOTENCY_CONFLICT`，零变化；不让这一跑失败，也不污染后续转向。
  - 撤回一条不存在的：`AGENT_STEER_NOT_FOUND`。
  - 撤回已放进上下文的：`AGENT_STEER_ALREADY_APPLIED`，零变化。
  - 撤回落盘失败：撤回调用被拒绝，这一跑在下一边界失败。与接收落盘失败同一条规则：账不可信就不往下走。
- **取消：** 停止或取消之后，还在队里的和进了历史没读到的，都没有 `steer-read`。投影给出 `unread`，并带上这一跑的终态。
- **恢复：**
  - 回执只从账上推，所以重启后用同一本账推出来的结论不变。
  - 恢复收口追加的 `run-recovered` + `failed(RUN_INTERRUPTED)`，同样让没读到的那几条变成 `unread`，原因带着 `RUN_INTERRUPTED`。

## 验证与完成标准

1. 两份 `tsc`。
2. `vitest run`：新增的 `steer-receipts.test.ts`，以及控制面、待办、会话续接、Run 恢复的既有用例。
3. **公开入口证据**（内存 Host）：
   - 返回的 id 跨 Run 不重复；
   - 同键同文返回原 id，账上只有一条 prompt；同键异文冲突，且之后的转向照常；
   - 撤回后这一条不进请求，账上有 `steer-withdrawn`；撤回已放进上下文的被拒；
   - `steer-read` 的 `callId` 等于同一次调用的 `usage-recorded.callId`；
   - 被打断的那一轮不报读到，下一次被留下的回复才报；
   - 让出收工、取消时投影给出 `unread`；
   - 来源为 app 的那条，在请求体里是数据包裹。
4. **真实 Node Host**（`steer-receipts-node.live.test.ts`，回环真实 HTTP 流）：
   - 真实请求体里带着转向文本；
   - 读到、撤回与重放都与账一致；
   - 强杀后用新 Runtime 打开同一会话，投影结论不变。
5. **变异**：去掉「回复被留下才报」，改成取走就报，打断用例必须变红；去掉撤回的同步移出，撤回用例必须变红。
6. 真实 Provider：本机无 Key 时写「未跑」。

## 验收记录（2026-10-09）

- 两份 `tsc`、SDK 构建通过。
- 新用例 `steer-receipts.test.ts` 7 条（内存 Host，公开入口）全过：编号跨 Run 不重复；同键同文回原条、账上一笔、不再打断；同键异文冲突且之后照常；键 / 指向 / 来源不合法零变化；撤回同步移出、请求体里没有、账上一笔、再撤不多记；已放进上下文报 `AGENT_STEER_ALREADY_APPLIED`、没有这一条报 `AGENT_STEER_NOT_FOUND`；同一边界两条由同一次调用读到且 `callId` 等于那次的 `usage-recorded`、在终态之前；被打断的一轮不算读到；取消时「一直在队里」与「进了上下文没等到回复」分得开；应用的话在请求体里是数据包裹、下一跑历史里同样是数据、撤回的不出现。
- 真实 Node Host `steer-receipts-node.live.test.ts` 2 条全过：回环真实 HTTP 流上补充、重放、冲突、撤回、应用通知，第二次真实请求体里有留下的、没有撤回的、通知是数据包裹；`steer-read.callId` 等于真实那次调用；关掉 Runtime 用同一块盘重开，账回放后回执一致。真实子进程收下两条补充后 SIGKILL，新 Runtime 收口前回执是「已接收」，收口后两条都是「没读到」、`endedBy` 为 `failed / RUN_INTERRUPTED`，零模型调用。
- 变异：把「读到」改成取走就报，5 条变红（含打断、取消两条）；去掉撤回的同步移出，撤回用例变红。均已复原。
- SDK 全量：320 个文件通过、6 个跳过；3647 条通过、20 条跳过（缺 Key / 环境），零失败。public-surface 快照有意更新，只多出 `InputReceipt`、`InputReceiptState`、`SteerReceipt`、`SteerSource`、`TakenSteer`、`projectInputReceipts` 六个名字。
- 既有用例一处预期变化：`agent-control-settlement.live.test.ts` 原断言字面量 `steer-1` / `steer-2`，编号改由 Runtime 铸后改为对回执返回的编号断言（仍断言按收下顺序放进上下文）。
- 未跑：真实 Provider（本机无 Key）。

## 2026-10-11 收尾范围与验收

本轮只收尾 S1，不实现 S2、TaskBoard 等待或接续，不改消费 App。原有未提交差异已在仓库外保存，保留 10-09 的验证记录，以下结果单独记录。

- S1-08：提交时固定已经校验的正文、键、来源、about 和 interrupt；调用方提交后修改自己的对象，不得改变异步落账内容。队列、幂等比较、Run 账和后续历史必须指向同一条输入。测试通过公开 Runtime 入口，在持久接收完成前改写原对象，再检查事件、回执和真实生成请求。
- S1-09：Run 活跃时重复撤回返回原回执；Run 终态后，即使此前已撤回，也拒绝为 RUN_NOT_RUNNING，不补写事件。沿用本切片既有终态规则，不扩展撤回范围。
- S1-10：从本轮构建的 SDK 包安装到独立临时消费者，只用公开包入口及真实 Node Host 验身份、去重、撤回、读到调用引用和持久回放；不把源码导入测试当作包消费证明。

（2026-10-12 第二刀起，这一段描述的跨 Run 行为已由 [会话级持久排队](input-queue.md) 取代：没读到的补充进会话排队、在后续入模历史里只留不带正文的说明、键跨 Run 去重。下面保留 S1 当时的边界原文。）

S1 边界保持：同键去重只在当前 Run 内；普通开场输入不在 projectInputReceipts 里；未读补充仍按现有 history:"session" 进入后续历史，不能据此宣称持久排队或授权自动消费已经实现。S2 必须区分历史材料与获准带到下一 Run 的输入，消费 App 的 D4 默认先询问不能被自动唤醒绕过。本轮不改变这段跨 Run 行为。

### 本轮验收结果（2026-10-11，独立于 10-09 记录）

- S1-08、S1-09：先加断言，原实现稳定失败两条（回执被调用方改写、终态撤回返回旧成功）；只修控制面的输入快照与终态检查顺序后通过。既有身份、读到、取消、来源、撤回和打断行为一并通过。
- `pnpm exec tsc -p tsconfig.typecheck.json`：通过。
- `pnpm --filter @prologue/sdk run build`：通过；运行前核对整机实际构建进程，无另一构建。其他工作树的测试未干预，本轮没有浏览器与全量回归。
- `pnpm exec vitest run packages/sdk/test/steer-receipts.test.ts packages/sdk/test/agent-control-settlement.live.test.ts --maxWorkers=1`：16/16 通过。
- `steer-receipts-node.live.test.ts` 与 `public-surface.test.ts`：6/6 通过，含真实回环 HTTP、磁盘重开、SIGKILL 后收口且零模型调用。实际命令还带了不存在的 `session-continuity.test.ts` 过滤项，Vitest 没选到该文件；不将其计入结果。重现有效命令：`pnpm exec vitest run packages/sdk/test/steer-receipts-node.live.test.ts packages/sdk/test/public-surface.test.ts --maxWorkers=1 --typecheck.enabled=false`。
- S1-10：本轮构建后 `pnpm pack` 出包，独立临时目录通过 `file:` 依赖和 `pnpm install --offline --ignore-scripts` 安装，复制消费者脚本为 `verify.mjs`，`node verify.mjs` 通过。消费者检查真实请求正文、来源、去重、冲突、撤回、终态拒绝、readBy 对应 usage-recorded 和磁盘回放。没有使用 SDK 源码或源码目录的软链接。
- `git diff --check`、消费者脚本 `node --check`：通过。
- 未跑：SDK 全量、真实 Provider、Molis 生产入口、用户体验验收。上面的真实 HTTP 对端为本地脚本服务，不是外部模型。

干净包重现方法：先构建；在 `packages/sdk` 下执行 `pnpm pack --out <绝对临时路径>/prologue-sdk.tgz`；在另一个空目录写 `package.json`（`private: true`、`type: "module"`、依赖 `"@prologue/sdk": "file:<绝对临时路径>/prologue-sdk.tgz"`），执行 `pnpm install --offline --ignore-scripts`；将 `packages/sdk/test/fixtures/steer-receipts-consumer.mjs` 复制到该目录，执行 `node steer-receipts-consumer.mjs`。不在测试里隐式重建 SDK。

本切片原在 `4f7110fe` 上开发，与 [消费 App 升级时补的三处](./micro-compaction-receipts.md)（`c4b9fde3`）组合成同一提交线一并上游。消费 App 正式换包从具名提交重新构建，安装与回归记录归消费方。

### 与 `c4b9fde3` 组合（2026-10-11）

组合只在 `loop-tools.ts` 出现文本冲突：同时保留不可重复执行回执的微压缩保护（只有能再读的观察可被替换）与回复被留进历史后的读到回执。其他共改文件（`compaction-history.ts`、`agent-run-collaborators.ts`、切片索引）按两项语义逐处核查。

- `pnpm exec tsc -p tsconfig.typecheck.json`、`pnpm --filter @prologue/sdk run build`：通过。
- `host-storage-concurrency.live`、`steer-receipts-node.live`、`packaged-consumer` 三文件 11 项通过（`--maxWorkers=1`）。
- S1-10 的干净包消费者用组合后的包重跑通过：只经 `@prologue/sdk` 与 `@prologue/sdk/node` 公开入口，真实回环 HTTP 上的身份、去重、撤回、读到调用引用与磁盘回放一致。
- 同一提交线随后并入 [带类型的问卷](./ask-user-fields.md)（`a06ae62e`，2026-10-12），合成后的复验记在那份合同。不含 Computer Use、S2 会话级持久排队或任务板等待；那些各自另走合同。
