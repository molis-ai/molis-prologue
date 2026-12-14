# 任务图统一协作：每次 Agent 协作都落在节点上，等待、检查与接续只有一份账

> 状态：合同（P1 冻结，2026-10-12）。只冻结合同，不含实现；实现是下一刀 P2（同一份合同，不另写）。跨线的几处（输入引用、待答问题、操作卡、对外合同落点、常驻板、无板协作的删除）已由消费 App 统筹按「技术决策看防腐后果」确认，见文末决策记录 X1–X6；冻结前做过一次对照代码的独立审查，审查意见已并入（决策记录 R1–R7）。来源：消费 App Molis Work 的 [Prologue 采用需求](https://github.com/molis-ai/molis-work/blob/feature/handoff-prologue-adoption/specs/prologue-adoption/spec.md) §4.6（用户 2026-10-11 定：TaskBoard 是所有 Agent 协作的唯一事实源；简单分工系统自动建少量节点；外部条件由可信非模型检查器等待，满足后统一接续）。队列项：[任务图](../product/requirements/engines/orchestration/taskboard.md) 新增一条 `必须`（见「需求册的变化」）。

## 完成后能做什么

- **协作都有节点。** App 开跑时把这一跑绑到图上的一个节点（`collaboration: { board, node }`）。这一跑里派子任务、给别的会话发请求、登记等待，都在这个节点下面发生：派子任务时没点名节点，Runtime 在调用者节点下自动建一个子节点，人不用先画图、也不会多一次确认；没有绑定的跑里，这几样工具明确不可用，零派出、零投递、零等待。
- **谁在干、第几代。** 节点上有一个执行代次（`generation`）和执行尝试（哪个 Session / Run 在干、由哪个父 Run 派出）。只有权威换手才让代次加一：交接、接管、取消、重试。旧代次的回调、迟到的工具调用、旧持有者的报告一律被拒，不改图、不起接续。
- **等一组东西。** 一个节点同时最多一个等待安排：一组条件（子节点、请求的回信、后台命令、待答问题、外部条件），`all` 或 `any`，等成功还是等落定，失败怎么办，以及可选的截止时间。每个条件的最近观察是四态之一：`pending`、`satisfied`、`failed`、`unknown`。检查器出错、超时、给了读不懂的结果，一律 `unknown`，从不当成成功；连着 `maxErrors` 次 `unknown` 才停查、这一项记 `failed`（检查器只读，没有要对账的外部写，113-7 OM-O09）。
- **外部条件零模型等待。** App 登记可信的非模型检查器。等待期间只有检查器按有界退避跑，不发任何模型请求。
- **接续只有一份账。** 等待满足之后，节点上的接续记录走 `armed → eligible → claimed → started`；同时到达的几个结果、加上人点的「继续」，只有一个占得到。父 Run 还活着就把结果交给它，等它在模型边界真的吃下才算 started；它没吃就回到 eligible。起新 Run 只经 App 的协作口，按同一请求键；崩溃在任何一步之后重开，都按这个键核对，不另造键、不重派。
- **派出也先过 App。** 每次派子任务在首个子 Provider 请求之前先问 App（身份、角色、目录、模型、预算预留），拒绝就零派出。
- **输入、问题、操作卡挂在同一张图上。** 节点可以记下它因哪几条输入而来、报告引用了哪几条输入（`InputRef`）；节点可以等一个待答问题；App 自己的产品对象（比如操作卡）不进图，App 通过「这个 Run 是哪个节点的哪次尝试」把它们挂回节点。

## 当前问题与证据

以下都指 `packages/sdk/src/`，基线 main `f5ef12e6`。

- **协作可以不绑节点。** `orchestration/core/subagent.ts:26` 的 `SubagentRequest.claims?` 是可选的；`composition/core/system-tools-collaboration.ts:291` 写明「不带计划步骤交接，就省掉 board 和 steps」；请求 / 通知 / 回信从不碰图；`delivery/core/envelope.ts:30` 的信封没有节点引用。
- **节点上没有「谁在干」。** `orchestration/core/taskboard.ts:117` 的 `TaskNode` 只有 `assignee` 和 `reports`：没有执行尝试、没有 Run 绑定、没有代次，版本只在整块板上。子任务身份由父 Session / Run 拼成（`subagent.ts:376-390`），换一个 Run 就管不了原来的孩子，接续的 Run 用同一个子键再派就会多出一个孩子。
- **派出没有落盘意图。** `subagent.ts` 先建会话和 Run（`:919`）、后落记录（`:976`）；崩在中间，重开后说不清派没派。App 在子任务首个模型请求之前没有复核口（`subagent-workspaces.ts:41-61` 只有事后观察）。
- **子任务拿走的步骤，重启后没人还。** `composition/core/surfaces.ts:873-884` 只在进程内把子任务没做完的步骤交还父会话；`subagent-recovery.ts` 不碰图。
- **等待只认「任何一个」，而且吞掉检查异常。** `orchestration/core/waits.ts:50`「任何一个发生就触发」；同一个会话只有一个等待，再登记就把条件合进去（L309-315）；`L354` 的 `catch { firing = undefined }` 和 `L332` 的 `.catch(() => undefined)` 把检查失败当成「没看到」。子节点不见了被读成 `not-done`（L267-271）；到期先于条件判断（L351），截止前已经发生、截止后才看到的结果被判过期。
- **等待与图分开写，且不保证落盘。** 等待的持久化是「发出去不等」，错误只在 `flush` 里冒出来（`waits.ts:171-180`）；板的改动先改内存、后 `await save`（`taskboard.ts` 交接约 L973、转换约 L1117），保存失败时内存里已经变了。
- **没有外部条件；队列不退避、不分道。** 条件闭集只有 `command`、`envelope`、`board-node`（L14）；`orchestration/core/queue.ts:347-352` 失败后立即重排；`tick` 一次只跑一条（L326-336），慢的检查会挡住 App 自己的排队工作；重开时把 running 改成 `reconcile-required` 且不再派（L408-416）。
- **接续分三处。** `ParkedWait` 由 App 自己听 `fired` 再起跑（`runtime.ts:321-325`）；子任务让出后的叫醒在内存里的 `SubagentWake`（`subagent.ts:70`，不落盘），默认 `wakeRun` 用父 Run 内存里的开跑参数（`agent-run-collaborators.ts:255-277`，重开后就没了），或交给 App 的 `onYieldSettled`（`subagent-writeback.ts:93-102`）；再加上回灌信封。三处各有各的「要不要起跑」判据。
- **没有根的跑里的协作（本刀已实现；2026-11-29 113-7 `PS-08` 起不再叫 App-tools 模式）。** 带 `collaboration`、不带 `rootRef` 的跑可以派有界子任务：子会话用自己的 Session、受信 actor / 项目 / 安装绑定，工具仍是这一条会话的包工具与父亲开着的系统工具（工作区文件 / 命令那几样没有根就不可用）；子任务拿到自己那一步的 `board-read` / `board-report`，并受 `dispatch` 的四步意图（板上尝试 → Host 准入 → 子 Run → 绑定）约束。**不放宽的仍是：目录、命令、工作区、记忆写。**
- **输入、问题没有挂图的位置。** `agent/core/input-handling.ts:52` 把 `board-node` / `todo` / `pending` 目标明确拒掉，留给输入回执第四刀（本刀不改它）；`TaskNode` 没有输入引用字段。

## 调用链与写主人

```text
App（受信）建工作：open({ key }) 开板 + add 根节点（第一跑之前）
App 开跑：startAgentRun({ collaboration: { board, node } })
  → 编排：节点存在、未终态、负责人是这个会话（没定负责人的同一次写入认领给它）→ 按当前代次追加尝试（dispatching，请求键）→ 首个 Provider 请求前 running + Run 引用（同一次写入）
跑里派子任务 dispatch-subagent（可点名 node；不点名就在调用者节点下自动建子节点）
  ① 编排写板：子节点（若自动建）+ 尝试 dispatching（请求键 = f(board, node, 子键)）——等落盘
  ② App 协作口 admitDispatch：身份、角色、目录、模型、预算预留 → 拒绝：尝试 refused，零派出
  ③ 按请求键幂等建子会话与 Run（开跑记录落盘，带 Run 引用）
  ④ 编排写板：尝试 running + Run 引用
跑里发请求 session-send（agents 受众）
  → Delivery：信封带 scope（发送节点、接收节点）→ 编排窄口核：同一张图、父子或兄弟、发送方当前代次 → 才投递
父 Agent 没有可推进的工作：board-wait（或 dispatch-subagent yield / await-commands park / session-send wait 的简写）
  ① 编排写板：节点 wait 引用（预先铸好 id）+ 接续 armed ——等落盘
  ② 等待登记写入 ——等落盘
  ③ 按每个条件复查一次：已经满足就把结果直接交回这次调用，不让出、接续记 cancelled（结果先到）
  ④ 否则父 Run 让出；节点（没有活着的尝试时）→ waiting
条件到达（子 Run 终态 / 回信 / 命令退出 / 问题落定 / 检查器返回）
  → 各自主人先落事实；等待按组判定 satisfied / failed / expired / needs-reconciliation（等待是结果的权威）
  → 编排：接续 → eligible（由等待的终态推出）
占用（接续自己的修订号 CAS，不动代次）
  → 父会话有活着的跑：claimed{deliver: 这一跑} → 它在模型边界吃下结果 → started；它没吃就结束 → 回 eligible（同一请求键）
  → 没有活着的跑且 auto：claimed{start} → App 协作口 startContinuation（同一请求键开跑）→ started + Run 引用；被拒 → blocked
```

| 事实 | 唯一写主人 | 别人只存什么 |
|---|---|---|
| 节点、层级、依赖、负责人、协作状态、代次、执行尝试、输入来源与报告引用、结果引用、接续记录、Run → 尝试索引 | 编排（`taskboard.ts`） | 引用 |
| 等待条件组、每个条件的最近观察、期限、检查代次、下一次检查时刻、等待的终态（结果的权威） | 编排（`waits.ts`），按节点的 wait 引用工作 | 节点只存 wait 引用；接续的 eligible 由等待终态推出 |
| Session / Run 生命周期、真实终态、用量、工具 / Effect 回执、输入的读到与说明、开跑记录 | Session / Agent / Effect | 尝试只存 Run 引用与请求键，不抄终态 |
| 信封正文、投递、接受、回信关系 | Delivery | 等待只存信封引用 |
| 待答问题的冻结、回答、过期、取消 | Effect-policy（Pending） | 等待只存问题引用 |
| 外部条件的真值（作业状态、文件、进程） | App / Host 的原主人 | 检查器只回一次观察；等待只存最近一次 |
| 谁有权、预算与预留、模型、审批 | App（Host） | 尝试只存 App 给的不透明预留引用；SDK 只收协作口的结果 |

窄口（都在装配根接线）：Effect-policy 提供「问题现在什么状态」的只读口，编排使用；编排提供「这个 scope 能不能发给那个节点」的只读口，Delivery 使用；等待读后台命令、信封、节点都走各主人的公开读口，不读别人的存储。

## 合同

### 节点上多出的东西

```ts
// orchestration/core/taskboard.ts（名字在 P2 落代码时可以更短，语义不变）
interface TaskNode {
  // 现有：id、title、dependsOn、parent、onFailure、state、assignee、reports
  readonly generation: number;                 // 执行代次；只在权威换手时 +1（交接、改派、接管、取消、重试）
  readonly attempts: readonly NodeAttempt[];   // 有界：保留第一次和最近 N 次（N 由 App 配，缺省 10）；Run → 尝试另有索引，不随裁剪丢
  readonly origins?: readonly InputRef[];      // 这个节点因哪几条输入而新增或修订：最多 8 条
  readonly results?: readonly NodeResultRef[]; // 结果引用：Runtime 的资源，或 App 对象（经 App 的引用解析器认过）
  readonly wait?: { readonly ref: ExactRef<"wait"> }; // 当前等待安排（重登记换新引用）
  readonly continuation?: Continuation;        // 当前接续记录（最多一个未结束的）
}
type NodeState = "not-started" | "ready" | "running" | "waiting" | "blocked"
  | "needs-reconciliation" | "succeeded" | "failed" | "cancelled";

interface NodeAttempt {
  readonly id: string;
  readonly generation: number;                 // 这次尝试开在哪一代
  readonly session: ExactRef<"session">;
  readonly run?: ExactRef<"run">;              // 首个 Provider 请求前绑定
  readonly origin?: { readonly session: ExactRef<"session">; readonly run: ExactRef<"run"> }; // 谁派出的：只作来源，不作授权
  readonly requestKey: string;                 // 稳定的派出 / 开跑 / 接续请求键
  readonly reservation?: string;               // App 协作口给的不透明预算预留引用
  readonly state: "dispatching" | "running" | "settled" | "refused" | "needs-reconciliation";
  readonly reason?: { readonly code: string; readonly note?: string }; // refused / needs-reconciliation 的原因
  readonly startedAtMs: number;
  readonly settledAtMs?: number;
}
interface NodeReport { /* 现有字段 */ readonly inputs?: readonly InputRef[] } // 最多 8 条
type NodeResultRef = ExactRef<"resource"> | { readonly kind: "app"; readonly type: string; readonly id: string; readonly version?: string };
```

状态与转换（在现有 `ALLOWED` 上加）：

| 从 | 到 | 条件 |
|---|---|---|
| running | waiting | 登记了等待，且节点上没有活着的尝试（父 Run 让出了） |
| waiting | running | 接续 started 起了新跑，或同一持有者开了新一轮（等待照旧挂着） |
| running（挂着等待） | waiting | 活着的跑结束而等待未落定（不是 succeeded） |
| waiting | blocked | 等待失败 / 过期且 `onFailure: block`；接续被协作口拒绝 |
| running / waiting | needs-reconciliation | 尝试结果说不清：工具 / Effect 结果未知；开跑或派出应答丢失且查不到 |
| needs-reconciliation | ready / failed / cancelled | 只由人裁定（`resolve-reconciliation`） |
| failed | ready | 只由人或 App 显式重试：代次 +1，保留前一次尝试 |

- **`waiting` 的意思**是「挂着等待、此刻没有活着的尝试」。同一持有者在等待期间又开了一轮（例如人又说了一句），节点显示 `running`、等待照旧挂着；那一轮结束而等待没落定，节点回 `waiting`。
- **Run 结束不等于节点成功。** Run 终态到了，编排看：有没有工具 / Effect 结果未知 → `needs-reconciliation`；有没有挂着的等待 → `waiting`；都没有，才按 `board-report` 或人修订走到终态。
- **挂着等待时不能报完成。** 等待未落定时，`board-report` 把节点报成 succeeded 被拒（`TASKBOARD_CONFLICT`），先取消等待；同一节点再登记一个等待也被拒（`WAIT_ALREADY_ARMED`），要换就先取消。
- **重启截断不冤枉健康的等待。** 一个被重启截断的跑，如果它已经登记了等待、且没有结果未知的工具 / Effect，尝试记 settled、节点留在 `waiting`；只有真的有未知才进 `needs-reconciliation`。
- **板没有终态。** 只有一种板（任务板重构 T1 删掉常驻板 / 计划板之分）：节点全终态、整张取消，都不让板终止，所以重试、追加、续跑都可以继续。

### 代次与授权

- **代次什么时候加。** 只在权威换手时加：交接与改派（`handOver` / `reassign`）、接管、取消（节点或它的跑）、重试（`failed → ready`）。接续占用、同一持有者开下一轮、结果交给活着的跑，都不加。新建的节点从第 1 代开始；点名的已有节点保留原代次。
- **代次检查。** 每一次来自执行的改图（`board-report`、`board-plan`、`board-revise`、派子任务、发请求、登记等待）都带着它所在跑的 scope `{ board, node, generation }`（从受信的跑上下文取，不从模型参数读）；`generation` 不等于节点当前代次就报 `TASKBOARD_STALE_GENERATION`，图零变化。子任务的写回、报告只核**它自己节点**的代次；父节点代次变了不影响仍在跑的孩子。
- **跨 Run 管理孩子。** 管孩子靠持有父节点的当前代次，不靠「我是派出它的那个 Run」；`origin` 只说明来历。接续起来的新跑与原来的跑是同一持有者、同一代次，可以照常管、等、取消原来的孩子。换另一个会话 / 角色接手要走显式交接（代次 +1），不能凭猜到的 id 接管。
- **交接会让等待失效。** 挂着等待的节点被交接或改派时，等待与接续一起取消（代次 +1），新持有者自己重新登记。
- **子任务身份按节点算。** 子任务的幂等身份由 `(board, node, 子键)` 推出，不再含父 Run；接续的跑用同一个子键再派，拿到的是原来那个孩子，不会多出一个。

### 板的写法：按节点判冲突（P2k）

一张板常被几方同时写：几个会话各在自己那一块干活（消费 App 把一个项目的会话放在同一张板上，见决策记录 X5），Runtime 自己的记账（开尝试、绑定、收场、登记与落定等待）也不停地写。P2h 起写入在每块板上排队、落盘后才换进内存；但带版本的改图原来拿整张板的版本比，别处一次写入就让手上的版本作废，模型几乎每次报告都撞 `TASKBOARD_CONFLICT`，而且只开一个会话时，孩子派出、登记等待也会顶掉父亲手上的版本。

- **每一步记它最后被改时的版本**（`TaskNode.changedAt`）。节点不可变，改了就是换一个对象；每次落盘时，这一版里换了的节点都记成这一版。新建的板，每一步都是第 1 版。P2k 之前落盘的节点读回时没有这一栏，按「在落盘那一版刚被改过」算。
- **带版本的改图只看它碰到的那几步**：给的版本之后，碰到的步骤里有一步被改过（`changedAt` 大于给的版本），才是冲突，报 `TASKBOARD_CONFLICT` 并说出是哪一步，图零变化；碰到的步骤都没动，别处怎么动都照样落下。给的版本比现在还新，也是冲突。
- **碰到的步骤，逐个操作**：
  - `report`（模型的 `board-report`、人的修订）、`reassign`（`board-revise` 的 assignee）、`handOver`、`retry`、`transition`：那一步。
  - `add`（`board-plan`、`board-revise` 的 add）：组里每一步的父步骤和它依赖的步骤；不挂在谁下面、不依赖谁的新步骤不比版本（只核编号不重复）。
  - `rewire`（`board-revise` 的 depends-on）：这一步和它的新依赖。
  - 开尝试、绑定、收场、预留（Runtime 内部记账）：那一步；Runtime 自己调时不带版本（P2i），只靠代次与状态检查。
  - `cancelBoard`（改整张板）：照旧比整张板的版本。
  - `board-report` 把受阻的一步报回 `ready`：那一步此刻是 `blocked`，且在给的版本之后没被改过。
- **工具的形状不变**：模型照旧带它上次读到（或上次改图回来）的版本；一次改图回来的版本仍是整张板的新版本。
- **代次照旧**：代次检查（`TASKBOARD_STALE_GENERATION`）与版本检查各管各的；换手仍然让代次加一。

### 绑定、自动建节点与派出

- **板先于第一跑。** App 建工作（例如一个编码会话、一项助理工作）时就按键开板（`open({ key })`）、加上根节点（`add`）；第一跑开跑时绑定根节点。
- `startAgentRun({ collaboration?: { board: string; node?: string } })`：App 开跑时给（受信装配，不从模型参数读）。只给 `board`（任务板重构 T3a）：这一跑绑在板上、不持步骤、不开尝试，跑中途用 `board-open` 接一步，同一时刻持一步。给了 `node`：核对：节点存在、未终态、负责人是这个会话（或交给这个会话的角色）；写着别人是 `TASKBOARD_NOT_ASSIGNED`。没定负责人的放行，开尝试那一次写入里认领给这个会话（113-7 `OM-O12`：换代、进展留一条交接）。`collaboration` 只取 `board` 与 `node`，别的键不看。通过后按当前代次追加尝试。
- **板跟着工作走，不跟着会话走。** 一个会话被别的工作派出来干活，它的跑绑在派出方那块板的子节点上，它自己再分的步骤也落在这个子节点下面。
- 没有 `collaboration` 的跑：`board-open`、`dispatch-subagent`、agents 受众的 `session-send`、`session-inject`、`board-plan`、`board-revise`、`board-report`、`board-wait` 都不进这一跑的工具名单；绕过名单直接调用报 `TASKBOARD_NOT_BOUND`，零派出、零投递、零等待。`board-read` 仍可读。（和 `collaboration` 槽没装配时的 `TOOL_UNAVAILABLE` 是两回事：槽没装是这台 Runtime 没有协作，`TASKBOARD_NOT_BOUND` 是这一跑没绑节点。）绑在板上就都列出来；其中 `board-report`（报持着的那一步，或它直接底下、交回本会话、没人在做的一步）、`board-wait`、`session-send`、`session-inject` 要持着一步，没持时同样报 `TASKBOARD_NOT_BOUND`（T3a）；`dispatch-subagent` 只要绑板，没持步骤时孩子的步骤开在板顶层（T3b）。
- `dispatch-subagent` 点名 `node` 时，节点必须是调用者节点的后代、`not-started` 或 `ready`、没有别人持有；不点名时，Runtime 在调用者节点下建一个子节点（标题取指令开头，有界），失败策略取 App 配置（缺省 `block-for-human`）。调用者只绑板、没持步骤时（T3b）：点名的必须是板顶层的，不点名就在板顶层建一步（编号就是子键）。
- **自动建节点对人无感：** 不额外提问、不出新的确认、不改原来派出要过的审查；它只是把这次派出记到图上。
- **派出的四步**（见调用链）：①写板（子节点 + 尝试 `dispatching`，等落盘）→ ② App 协作口 `admitDispatch`（拒绝 → 尝试 `refused`，零派出，预留不建）→ ③按请求键幂等建子会话与 Run（开跑记录落盘，带 Run 引用）→ ④写板（尝试 `running`）。不假定跨主人的原子事务。
- **派出的崩溃恢复：** 重开时逐个看 `dispatching` 的尝试，按请求键查开跑记录（`findAgentStart`）：有 → 补 `running` 并接回 Run；明确没有 → 尝试 `refused{interrupted}`、节点 `blocked`（交给持有父节点的一方决定要不要再派，不自动重派）；读不清 → `needs-reconciliation`。
- **子任务持有的步骤：** 子任务的尝试结束或被重启截断时，编排（在线时由写回、重开时由恢复）把它名下没做完的节点交还父节点的当前持有者，不再只在进程内交还。
- 删掉：`SubagentRequest.claims?`（改成上面的节点绑定）；`session-send` 的「不带计划步骤交接」路径（交接必须点名节点，走 `handOver`）。
- **人与人的信不在这里。** `audience: "people"` 的信封是人之间的协作，不要求节点。

### 受限通信

- `EnvelopeInput` 加 `scope?: { board: string; from: string; to: string }`。agents 受众的 `request` / `notice` / `reply` / `handoff` 必须带；Delivery 投递前经编排窄口核：同一张图；`from` 是发送跑当前持有的节点（核**发送方**的代次）；`to` 是 `from` 的父、子或兄弟（同一父节点下）；回信的 `inReplyTo` 指向的请求，其 `to` 正是这个发送节点。不核接收方的代次（父节点换手后，孩子仍能回信给父节点，由父节点的新持有者接收）。跨图、越级、伪造身份、伪回信一律拒，零投递。
- 查收件人也按这个范围过滤；知道 Session id、同一个 Home 都不构成授权。
- 通知只投递，不挂起、不开新跑；请求可以另登记等待回信。回信和进展是候选材料，不是人的指令，不提升任何权限。

### 等待：条件组与四态观察

```ts
// orchestration/core/waits.ts
type WaitCondition =
  | { kind: "node"; board: string; node: string }                   // 子节点结果
  | { kind: "envelope"; envelope: ExactRef<"envelope"> }           // 请求的回信
  | { kind: "command"; task: string; until: "exit" | "output"; match?: string; cursor?: string } // 后台命令
  | { kind: "pending"; pending: { id: string; revision: number } } // 待答问题落定
  | { kind: "external"; check: ExternalCheck };                    // 外部条件
interface WaitArrangement {
  readonly scope: { board: string; node: string; generation: number }; // 必填：等待挂在哪个节点的哪一代
  readonly on: readonly WaitCondition[];      // 冻结；改集合 = 取消再登记
  readonly mode: "all" | "any";
  readonly until: "success" | "settled";      // 等成功，还是等每一个都落定（成功或失败都算）
  readonly onFailure: "block" | "continue";   // 组失败后：交人（节点 blocked），或照样接续去处理失败
  readonly onEarlyContinue: "keep" | "cancel";// 人提前继续时：没完成的子节点继续跑，还是一并取消（缺省 keep）
  readonly deadlineMs?: number;               // 可选的绝对墙钟毫秒值，省略时持续等待
  readonly autoContinue: boolean;             // 满足后能不能自动接续；不能就停在 eligible 等人；App 配置可以把它强制为 false
}
type ObservationStatus = "pending" | "satisfied" | "failed" | "unknown";
interface ConditionObservation {
  readonly status: ObservationStatus;
  readonly atMs: number;                      // 观察时刻
  readonly factAtMs?: number;                 // 原主人事实自己的时刻（子节点终态、回信、退出、回答）
  readonly source?: { readonly ref?: string; readonly version?: string };
  readonly note?: string;                     // 有界，不带原主人的正文
  readonly checkerError?: { readonly code: string }; // 只在 unknown 时可能有
}
type WaitState = "waiting" | "satisfied" | "failed" | "expired" | "cancelled" | "needs-reconciliation";
```

内置条件的四态：

| 条件 | satisfied | failed | pending | unknown |
|---|---|---|---|---|
| node | 子节点 succeeded | failed / cancelled | 其他非终态（含 waiting、blocked） | needs-reconciliation；节点不见了、读不到 |
| envelope | 收到回信 | rejected / expired / cancelled | 已投递未回 | 信封不见了 |
| command | `until:exit` 且退出码 0；`until:output` 且命中 | 退出码非 0、被停 | 还在跑 | interrupted（宿主重启截断）、句柄不见了 |
| pending | 已回答（settled） | expired / cancelled | open | 问题不见了 |
| external | 检查器回 satisfied | 检查器回 failed（有依据的外部失败） | 检查器回 pending | 检查器抛错、超时、结果不合法、被 App 拒绝复核 → unknown + checkerError |

- **`node` 条件可以带 `asks: { since? }`**：那一步的持有会话在 `since`（毫秒，含）之后开了一个问题（只算问题，审批不算）也算这一项有了结果——satisfied，`source` 是那个问题的引用，`note` 写明「asks question …」。等的人由此在孩子问的时候就听到，不必等到孩子做完；答完再登记一次（`since` 取那一刻）接着等。见 [结果回流](./result-return.md)。
- **`pending` 条件接待答问题与副作用审批**（113-7 `OM-O09`）：问题（`text` / `single-choice` / `confirmation` / `questionnaire`）回答即落定。审批（`effect-approval`）回答 `later` 会落定旧的、另开一笔新的，旧引用上没有去向，所以「问题现在什么状态」的只读口对审批顺着那一笔副作用当前的审批走：被「稍后」换掉的仍算 `open`（不是已答）；批准算满足；拒绝或调整（副作用 `denied`）算这一项 `failed`，按 `onFailure` 走；审批被取消或过期也是 `failed`。读不到那一笔副作用或它当前的审批记 `unknown`，不回退到原来那一笔。见 T7。

组判定：

- `any` + `success`：任一 satisfied → satisfied；全部 failed → failed。
- `all` + `success`：全部 satisfied → satisfied；任一 failed → failed。
- `all` + `settled`：每个条件都是 satisfied 或 failed → 落定；落定后按 `onFailure` 与有没有 failed 决定走向。
- `any` + `settled`：先落定的那个就定——有 satisfied 的 → satisfied，否则有 failed 的 → failed（2026-11 回流，见 [结果回流](./result-return.md)：等几个孩子里先有结果的那个，不必等齐）。
- `unknown` 永远不算 satisfied，也不算 failed（外部条件例外：连着 `maxErrors` 次 unknown 停查，这一项记 failed，见下面「调度」）。只剩 unknown 挡着时，外部条件按有界重查、其他条件等事件；command 的 interrupted 不会再有事件，立刻 `needs-reconciliation`。
- **可选期限。** 省略 `deadlineMs` 的等待跨重启保留，条件到达时照常落定。取消等待或显式停止登记它的 Run 会收掉等待。若给了期限，原主人事实自己的时刻（`factAtMs`）在截止前（含）的，算数，即使截止后才看到；截止后才回来的检查器结果作废；到截止时还有 unknown → `needs-reconciliation`（外部条件除外：检查器只读，它最后一眼还是 unknown 不算要对账，按 pending 记到期）；还有 pending → `expired`，按 `onFailure` 处理。过期不当成功。

登记、持久化与并发：

- 模型的登记工具 `board-wait`：`{ on, mode, until, onFailure, onEarlyContinue, deadlineMinutes? }`，`external` 条件只能点名 App 登记过的检查器；`autoContinue` 由 App 配置决定，模型不能把它打开。`dispatch-subagent` 的 `yield` 等于「派出 + 登记一个 `node` 条件 + 让出」；`await-commands park`、`session-send wait` 是单条件的简写。子任务的跑不能登记等待（与现在一样，在跑内用 `await-subagents`）；只有绑定在节点上的顶层跑可以让出。
- 一个节点同时最多一个 `waiting` 的安排（不再是一个会话一个，也不再合并条件）。
- **写入顺序**（都等落盘，失败就整次失败、零变化）：①写板（节点 wait 引用 + 接续 `armed`，wait id 预先铸好）→ ②写等待 → ③按每个条件复查。复查已满足：结果直接交回这次调用，等待记 `satisfied`、接续记 `cancelled`、不让出（保留现在 `happened()` 的语义）。板的改动先算出新版本、落盘成功后才换进内存（不再先改内存后保存）；等待的写入不再「发出去不等」。
- **重开对账：** 有 `armed` 接续却没有等待记录 → 接续 `cancelled`、节点按有没有活着的尝试回 `running` / `ready`；等待已终态而接续还是 `armed` → 按等待终态推出 `eligible` / `blocked`。
- 循环等待检查覆盖节点依赖和回信等待（沿用 `WAIT_CYCLE`，范围扩到节点）。
- 删掉：`waits.ts:354` 和 `L332` 的吞异常；`board-node` 改名 `node`，「不见了」从 `not-done` 改成 unknown；`resumed` 状态（接续归节点的接续记录）；到期先于条件的判断顺序。

### 外部条件：检查器口

```ts
interface ExternalCheck {
  readonly checker: { readonly id: string; readonly version: string }; // App 登记过的检查器
  readonly params: JsonValue;                  // 有界，按检查器声明的 schema 校验
  readonly source?: { readonly kind: string; readonly id: string; readonly version?: string }; // 被观察的原对象
  readonly schedule: { firstMs: number; maxIntervalMs: number; timeoutMs: number; maxErrors: number };
}
// createRuntime({ conditionCheckers }) —— App 注入（第 2 层实现注入，同 appRefs、onQueuedWork 一类）
interface ConditionCheckers {
  describe(id: string, version: string): CheckerDescriptor | undefined; // 在不在、参数 schema、是否只读
  check(request: CheckRequest, signal: AbortSignal): Promise<CheckerResult>;
}
interface CheckRequest {
  readonly check: ExternalCheck;
  readonly scope: { readonly board: string; readonly node: string; readonly generation: number }; // App 据此每次复核授权
  readonly wait: { readonly ref: ExactRef<"wait">; readonly checkGeneration: number };
  readonly attempt: number;                    // 第几次检查
}
interface CheckerResult {
  status: ObservationStatus;
  factAtMs?: number;
  source?: { ref?: string; version?: string };
  note?: string;
  refused?: { code: string };                  // App 复核不通过（例如授权已收回）：记 unknown + checkerError，停止检查
}
```

- 登记时检查器必须存在、版本对上、声明只读，参数按它的 schema 校验通过；否则登记失败（`WAIT_CHECKER_UNKNOWN` / `WAIT_CONDITION_INVALID`），零等待。没注入 `conditionCheckers` → `external` 条件不可用。
- **每次检查都复核。** `check` 收到 scope，App 每次按当前授权复核；不通过就回 `refused`：观察记 unknown（checkerError 原样），停止再查，等待进 `needs-reconciliation`（界面上是「需要授权」）。授权、安装、角色在等待期间变了，靠这一条生效，不靠登记时的那一次。
- **调度：** 首查 `firstMs` 后指数退避到 `maxIntervalMs`；每次查有 `timeoutMs`；连续 unknown（抛错、超时、不合法、显式 unknown 都算）达 `maxErrors` 停查、这一项记 `failed`（带最后那次的 `checkerError`；检查器只读，不进对账；在 `until: "settled"` 下它算已落定，113-7 `OM-O09`）；所有数都被 App 上限夹住（`config.orchestration.waits.external`）。
- **队列：** 技术检查经现有本机持久队列（LocalQueue）派出，用 Runtime 保留前缀的作业种类（`prologue:wait-check`，App 的种类不能用这个前缀），不经 App 的 `onQueuedWork`；检查走自己的一道，不和 App 的排队工作串在一起；作业键含检查代次（队列重开时把 running 记成 `reconcile-required` 且不再派，新代次的键才能再排）。队列条目只存 wait 引用、检查代次与到期时刻，不存期望条件或业务结果。
- 每个等待同时最多一次检查在途；检查回来先核：等待还在 `waiting`、检查代次对得上、节点代次没变、没过截止；任何一项不对，这次结果作废。取消、撤权、节点代次变化时，在途检查的 `signal` 被中止。
- **零模型。** 检查器口不经过模型模块，Runtime 不为检查器打开任何模型 / AI 能力；App 的检查器实现也不得调用模型（这条由 App 守，SDK 在登记时只收声明为只读的检查器）。`pending` 只更新观察和下一次检查时刻，不起跑、不发事件给模型。
- **重启：** 宿主重开后，上一笔在途检查一律作废（检查代次 +1），对仍在 `waiting` 的等待只补一次当前检查，不追赶错过的轮询；被观察的外部工作从不重做。

### 接续：节点上的唯一记录

```ts
interface Continuation {
  readonly ref: ExactRef<"continuation">;
  readonly revision: number;                   // 占用用它做 CAS，不用整块板的版本，也不动节点代次
  readonly wait: { readonly ref: ExactRef<"wait"> };
  readonly target: { readonly session: ExactRef<"session"> };
  readonly requestKey: string;                 // 稳定：由 board、node、wait 推出，不随重试变化
  readonly state: "armed" | "eligible" | "claimed" | "started" | "blocked" | "cancelled" | "needs-reconciliation";
  readonly claim?: { readonly mode: "deliver"; readonly run: ExactRef<"run"> } | { readonly mode: "start" };
  readonly auto: boolean;
  readonly run?: ExactRef<"run">;              // started 时绑定
  readonly reason?: { readonly code: string; readonly note?: string }; // blocked / needs-reconciliation 的原因
}
// createRuntime({ collaborationHost }) —— App 注入；没注入就没有派出复核、也没有自动接续
interface CollaborationHost {
  admitDispatch(request: DispatchRequest, signal: AbortSignal):
    Promise<{ admitted: true; reservation?: string } | { refused: { code: string; note?: string } }>;
  startContinuation(request: { continuation: Continuation; scope: { board: string; node: string; generation: number } }):
    Promise<{ run: ExactRef<"run"> } | { refused: { code: string; note?: string } }>; // App 用 requestKey 作开跑的幂等键
}
```

- **等待是结果的权威。** 接续的 `eligible` 由等待的终态推出：`satisfied`，或 `failed` / `expired` 且 `onFailure: continue`；重开时也按这条重新推出。
- **占用。** 用接续自己的 `revision` 做 CAS → `claimed`。几个结果同时到、加上人点「继续」，只有一个占得到；板上别的节点同时变了引起的 `TASKBOARD_CONFLICT` 要重读再试，只有接续已经不是 `eligible` 时才报 `TASKBOARD_CONTINUATION_CONFLICT`。
- **父 Run 还活着（`claim.mode: deliver`）。** 不起新跑：结果在它下一个模型边界作为宿主来源的材料交给它（不冒充人的话）；它真的在边界吃下了才记 `started`、`run` = 这一跑；它没吃到就结束了 → 回 `eligible`（同一请求键），再按 `auto` 走。同一会话同时只起一轮。
- **起新跑（`claim.mode: start`）。** 只在没有活着的跑、那个会话此刻没有一跑在跑或正在开（一个会话一轮，开跑口拒 `SESSION_RUN_ACTIVE`）且 `auto` 为真时自动发生；App 可以答 `later`：接续回 `eligible`、等那个会话空下来再问（见 [结果回流](./result-return.md)）；调用 App 协作口 `startContinuation`，App 用 `requestKey` 作开跑的幂等键。拿到 Run → `started`、追加尝试、节点 `running`；被拒（没权限、预算不够、模型不可用、撤权）→ `blocked`，原因照抄。
- **起跑材料失败。** continuation 的 material 必须成功交给 Session 后才进入 App 起跑；投递、持久 flush 或注入失败原样返回，不把缺材料当成功。自动 push 未占用时保持 eligible 并报告 continuation-failed；同进程同请求键保留原失败 Promise，不自动重放未知持久写。此门不改已结束子 Run 的独立写回失败语义，也不新增接续状态。
- **绑定前复核。** 协作口返回 Run 时，先复核接续还是 `claimed`、节点代次没变；已经被取消就立刻取消这个 Run，不绑定。
- **没有 App 协作口。** 自动接续不可用：接续停在 `eligible`，Runtime 发事件，App 自己用 `startAgentRun({ idempotencyKey: requestKey, collaboration })` 起跑时，编排在开跑时按 `requestKey` 认出这个接续并完成占用与绑定。Runtime 不带自己的「第二种」起跑实现（也就不需要在重开后复原父 Run 的开跑参数）。
- **提前继续。** 人选择不再等：经同一个占用口；等待记 `cancelled`（保留未满足 / 未知的观察，不伪造 satisfied），按 `onEarlyContinue` 处理没完成的子节点，接续直接 `eligible` 再占。
- **取消 / 撤权。** 先让等待和接续失效、节点代次 +1，再取消关联的 Run 和子任务；取消一个子节点不默认取消兄弟（按冻结的失败策略阻塞父依赖）；已提交的结果保留。之后到达的回调、检查、子任务写回，代次对不上，全部作废。交接同理（见「代次与授权」）。
- **崩溃恢复。** 重开时先装配同一个协作口，再读接续：`claimed{start}` 的按 `requestKey` 查开跑记录（`findAgentStart`）——有就补成 `started`（Run 引用取自开跑记录）；明确没有 → 回 `eligible`；读不清 → `needs-reconciliation` 交人。`claimed{deliver}` 的那一跑已经不在了 → 回 `eligible`。都不另造键、不重起。
- **单一起跑路径。** 删掉 `subagents.onYieldSettled` 与子任务写回里「写回后自己 wakeRun」的判定（`subagent-writeback.ts`）：子任务的报告仍由 Delivery 回灌，「父节点要不要接着跑」只由父节点上的等待与接续决定。让出（`completed{yielded}`）只是父 Run 的终态，不再自带叫醒。

### 重试

- 只对没做成的节点：`failed`，以及卡住等人的 `blocked`、被取消的 `cancelled`（113-7 `OM-O05`）；结果未知的先核对，不能直接重试。
- 由人或 App 经同一入口发起：回到 `not-started`（依赖满足即 `ready`），代次 +1，保留前一次尝试；之后的派出照常走 `admitDispatch`，不自动得到额外预算。
- 新尝试用原节点身份；新的输入请求沿输入回执的键，不改写旧 Run。

### 输入、问题、App 对象怎样挂到图上（跨线，X1–X3）

| 东西 | 身份（主人） | 图上存什么 | 不存什么 |
|---|---|---|---|
| 输入（补充、带进来的排队输入、回答） | `InputRef = { session: string; input: string }`，`input` 是 `steerId` / `inputId`（同一身份空间）；Session 拥有（`session/core`） | `node.origins`：节点因它新增 / 修订（引擎盖章）；`report.inputs`：报告引用了它 | 读到、说明、带走、撤回——这些在 Run 账上；App 的键（`key`）只是幂等键，不进图 |
| 待答问题 | `{ id, revision }`；Effect-policy 拥有 | 只在等待条件里（`kind: "pending"`） | 题目、回答、过期、重开——由 Pending 主人结算；`pending.about?: InputRef` 归输入回执第四刀 |
| App 对象（操作卡、成果、作业） | App 自己的键；App 拥有 | 不进图；结果可以作为 `results` 里的 `{ kind: "app" }` 引用（经 App 的引用解析器认过） | 卡的状态、执行、撤销、失效 |

- **输入引用的上限。** `origins` 与一次报告的 `inputs` 各最多 `config.orchestration.board.maxInputRefs` 条（默认 `MAX_BOARD_INPUT_REFS` = 8；同一节点累计的 `origins` 同一上限，113-7 `OM-O05` 进配置）；超出时整次拒绝（`TASKBOARD_PROPOSAL_INVALID`），图零变化，不截断、不挑前几条。
- **推出来的关系：** 任何带 Run 的东西（问题的 `origin.run`、App 记下的操作卡所属 Run、动作调用编号）都能经「这个 Run 是哪个节点的哪次尝试」挂回节点。Runtime 给 `boards.attemptOf(run)` → `{ board, node, attempt, generation } | undefined`，读的是编排维护的 Run → 尝试索引（不随尝试列表裁剪丢失，跟节点同生命周期）。App 用它投影，不在图上另存一份。
- 操作卡不是等待条件：一个节点需要人做决定，用 `ask-user`（待答问题），不用卡来阻塞；卡执行不给任何节点或 Run 加权限。
- 本刀冻结 `InputRef` 的形状和 `origins` / `report.inputs` 两个字段；谁把它们写进去（`board-plan` / `board-revise` / `addNode` 的 `forInputs`、`board-report` 的 `inputs`、`acknowledge-inputs` 的 `board-node` / `todo` / `pending` 目标、`pending.about`）是 [输入回执](input-handling.md) 第四刀，沿这里的形状实现。

### 没有根的跑里的协作（本刀已实现）

- 带 `collaboration`、不带 `rootRef` 的跑可以派子任务（`agent-run-admission.ts` 只拒需要根的那几项：路径授权、子目录授权、必需子工作区、父读取子）。子会话用自己的 Session、受信 actor / 项目 / 安装绑定、经收窄的业务工具目录；不继承父聊天全文、密钥、工作区、命令权。
- 需要文件执行权的子任务（例如全局助理把一项工作交给编码角色）**不走** `dispatch-subagent`：无根的父与任何子求交还是无根，不能放宽。它由 App 自己做：`add`（或复用节点）→ `handOver` 给编码会话 → `startAgentRun({ collaboration })` 用 App 已获准的那份目标角色 / 工作区授权开跑。父节点照样用 `node` 条件等它。

## 对所有消费方的公共行为变化

这一刀（实现于 P2）改的是 SDK 的公共行为，不留旧路径（目前唯一的消费方是 Molis Work，按其「只认现行合同」的规则一次切换）：

- 没有节点绑定的跑不能再协作：`dispatch-subagent`、agents 受众的 `session-send`、`board-plan` / `board-revise` / `board-report` / `board-wait` 都不可用。
- `session-send` 不带图的交接取消；交接必须点名节点，走 `handOver`。
- `dispatch-subagent` 不带 `claims` 时自动建子节点（`SubagentRequest.claims?` 删除，换成节点点名）；子任务的幂等身份不再含父 Run。
- 子任务派出前多一步 App 复核（`collaborationHost.admitDispatch`）；没注入协作口时只做 Runtime 自己的核对。
- `subagents.onYieldSettled` 与默认的让出叫醒（`wakeRun`）由节点上的等待与接续、加上 App 的协作口取代；没注入协作口时没有自动接续。让出只是父 Run 的终态。
- 等待：一个会话一个、合并条件的旧语义改成一个节点一个条件组；新增模型工具 `board-wait`；`board-node` 条件改名 `node`；`resumed` 状态去掉；检查异常不再当「没看到」；登记与板的写入都等落盘。
- 人与人的信封（`audience: "people"`）不在范围内，行为不变。
- 带版本的改图按节点判冲突（P2k）：只有碰到的步骤在给的版本之后被改过才是 `TASKBOARD_CONFLICT`；`TaskNode` 多一栏 `changedAt`。原来「整张板的版本一变就冲突」的用例改成按节点断言。
- 删掉的公开名字（`claims`、`onYieldSettled`、`SubagentYieldObserver` 等）在 public-surface 快照里体现，新名字同批加入。

## 四层

- **硬边界：**
  - 没有绑定就没有协作：零派出、零投递、零等待。
  - 代次对不上就零变化：旧持有者、旧回调、旧检查结果都不能改图、起跑或提交结果。
  - `unknown` 永不当成功；结果未知不重派；被重启截断的执行先核对。
  - 外部条件只经登记过的只读检查器，每次检查都复核授权；等待期间零模型请求。
  - 同一节点同一时刻最多一个未结束的接续；同一会话同时只起一轮；同一请求键只起一次；交给活着的跑要等它真吃下。
  - 通信只在同一张图的父子 / 兄弟之间；回信、进展不是人的指令，不扩权。
  - 每次外部检查仍受单次超时约束，独立于整个等待的可选期限。
  - 写入先落盘、后生效：派出、登记、占用的每一步都等持久化。
- **可替换（第 2 层注入，不新增槽）：** `conditionCheckers`（App 的可信检查器）；`collaborationHost`（App 的派出复核与接续起跑）。两者都没有内置的另一种实现：检查器是 App 的业务真值，派出复核与起跑是 App 的授权链。没注入时：外部条件不可用；派出只做 Runtime 自己的核对；没有自动接续（App 用 `startAgentRun` 加请求键自己起）。模型看得见的协作工具仍在现有 `collaboration` 槽里，换实现也要守上面的硬边界。
- **App 可配：** `config.orchestration.collaboration`（自动建节点的失败策略、每个节点保留的尝试数、`results` 上限、协作角色上限、是否允许自动接续）；`config.waits`（显式期限上限、外部检查的首查 / 最大间隔 / 单次超时 / 出错上限、条件数上限）。缺省值放在编排模块，`composition/core/config.ts` 只挂引用。
- **用户可调（归 App 界面）：** 取消等待、提前继续（含没完成的子节点要不要一并停）、裁定需核对、重试失败节点、修订计划（带图版本）。SDK 只收已决定的结果。

### §3.7.4 四问

1. 另一家 App 几乎一定要换的执行逻辑：外部条件的检查（App 的真值）、派出复核与接续起跑（App 的授权链）。以注入口给，不加槽。
2. 场景习惯的数：期限、退避、检查超时、保留数量、是否允许自动接续——进配置。
3. 绝对不能配掉的：上面「硬边界」八条。
4. 人在界面上能改的：上面「用户可调」。

## 包含

- 节点：`generation`、`attempts`（含 `reservation`）、`origins`、`results`、`wait`、`continuation`；状态加 `waiting`、`needs-reconciliation`，`failed → ready` 的显式重试；对应的事件；Run → 尝试索引与 `boards.attemptOf(run)`。
- 绑定：`startAgentRun({ collaboration })`；无绑定时协作工具不可用；`dispatch-subagent` 的节点点名与自动建节点；按节点算的子任务身份；派出四步与恢复；子任务持有步骤的收回；删掉 `claims?` 与无步骤交接。
- 通信：信封 `scope`、编排窄口核对（只核发送方代次）、收件人按范围过滤。
- 等待：条件组、四态观察、`pending` 与 `external` 两种新条件、模型工具 `board-wait` 与三个简写、一个节点一个等待、写入顺序与落盘、重开对账、去掉吞异常与 `resumed`、期限规则。
- 外部检查器口（每次复核）、队列里的技术检查（保留前缀、单独一道、有界退避、键含检查代次）、重启只补一次。
- 接续记录（修订号 CAS、deliver / start 两种占用、绑定前复核）、App 协作口（`admitDispatch`、`startContinuation`）、按 `findAgentStart` 恢复（开跑记录带 Run 引用）；删掉 `onYieldSettled` 与写回里的 `wakeRun` 判定。
- 重试规则；App-tools 模式（113-7 `PS-08` 起即没有 `rootRef` 的跑）下带绑定的协作；需要文件执行权的委派走 `add` + `handOver` + `startAgentRun`。
- `InputRef` 类型与两个输入引用字段（形状）；`attemptOf` 供 App 把自己的对象挂回节点。

## 不包含

- 输入回执第四刀的工具参数、`acknowledge-inputs` 的新目标、`pending.about` 与问题落定事件（沿本刀形状由第四刀做；`agent/core/input-handling.ts` 本刀不改）。
- App 的产品对象（操作卡、成果、作业）的状态与界面；App 的预算账（SDK 只带它的不透明预留引用）。
- 认领与租约（`claim.ts`，经 `host/lease`）：节点权威用图上的代次，不用租约（见 T1）。
- 子任务的跑登记等待 / 让出（它们仍在跑内用 `await-subagents`）。
- 人与人的协作信（`audience: "people"`）。
- 计划器、Goal 语义、协作策略剖面的合并规则——不变。

## 允许修改路径（P2）

- `packages/sdk/src/orchestration/core/`：`taskboard.ts`、`waits.ts`、`queue.ts`（Runtime 保留前缀的作业种类、单独一道、退避）、`subagent.ts`、`subagent-persistence.ts`、`index.ts`；`orchestration/api/index.ts`。
- `packages/sdk/src/delivery/core/envelope.ts`（`scope`）。
- `packages/sdk/src/effect-policy/`：只读窄口（问题的当前状态与种类）。
- `packages/sdk/src/session/core/`：`InputRef` 类型与导出。
- `packages/sdk/src/composition/core/`：`assemble-orchestration.ts`、`assemble-recovery.ts`、`agent-run-admission.ts`、`agent-run-tool-runner.ts`、`start-agent-run.ts`（开跑记录带 Run 引用、按请求键认出接续）、`system-tools.ts`、`system-tools-collaboration.ts`、`system-tools-workspace.ts`、`surfaces.ts`、`subagent-writeback.ts`、`agent-run-collaborators.ts`、`subagent-workspaces.ts`、`subagent-recovery.ts`、`runtime.ts`、`config.ts`。
- `packages/sdk/src/index.ts`、公开面快照；对应测试；本合同、需求册、`docs/slices/README.md` 与队列。

## 正常 / 失败 / 取消 / 恢复

| 场景 | 应有结果 |
|---|---|
| 正常：派两个子任务，`all` 等它们，子都成功 | 一个接续、一个新父 Run；父 Run 读到两个子结果；节点各有尝试记录 |
| 登记时子已经完成 | 结果直接交回登记的那次调用，不让出、不起接续 |
| 两个子同时完成 + 人点「继续」 | 只有一个占用成功，一个新父 Run |
| 父 Run 还活着时子完成 | 不起新跑；结果在下一个边界交给它，它吃下才 started；它没吃就结束 → 回 eligible 再走 |
| 人在等待期间又发了一句 | 同一持有者开新一轮，代次不变；节点 running、等待照旧；这一轮结束而未落定，节点回 waiting |
| 检查器抛错 / 超时 / 结果不合法 | 观察 unknown + checkerError；有界重查；到上限这一项 failed（不进对账）；到期仍 unknown 记 expired |
| 检查时授权已收回 | App 回 refused：unknown + checkerError，停查，needs-reconciliation |
| 外部作业被证实失败 | 观察 failed；按 `onFailure`：交人（blocked）或起一次处理失败的接续 |
| 截止前已发生、截止后才看到的子结果 | 按原事实时刻算数，不判过期 |
| 期限到，仍是 pending | `expired`，按 `onFailure`；不当成功 |
| 没有绑定的跑调协作工具 | `TASKBOARD_NOT_BOUND`，零派出 / 零投递 / 零等待 |
| 旧代次的回调 / 子任务写回 / 检查结果 | `TASKBOARD_STALE_GENERATION` 或静默作废；图零变化 |
| 父节点换手后，孩子回信、报告自己的节点 | 照常（只核孩子自己的节点代次与发送方代次） |
| 越图 / 越级发信、伪回信 | 拒，零投递 |
| App 拒绝派出 | 尝试 refused，零派出，不建预留 |
| 协作口拒绝接续（权限、预算、模型） | 接续 blocked，原因原样；已有结果保留 |
| 派出写板后、建子会话前崩溃 | 重开查开跑记录：有 → running；明确没有 → refused + 节点 blocked；读不清 → needs-reconciliation |
| 登记等待后、让出前崩溃（没有未知 Effect） | 尝试 settled，节点 waiting，等待照旧 |
| 有 armed 接续却没有等待记录 | 接续 cancelled，节点回 running / ready |
| 占用后、起跑前崩溃 | 重开按请求键查：有 → started；明确没有 → eligible；读不清 → needs-reconciliation |
| 起跑后、回写图前崩溃 | 重开查到开跑记录，补 started，不重起 |
| 取消与起跑撞上 | 绑定前复核到已取消：立刻取消这个 Run，不绑定 |
| 宿主停在检查中途 | 在途检查作废；重开只补一次当前检查 |
| 子任务持有步骤时宿主重启 | 恢复把没做完的节点交还父节点的当前持有者 |
| 明确失败后重试 | `failed → ready`，代次 +1，保留前一次尝试，派出照常复核 |
| 用户取消整个协作 | 等待 / 接续失效、代次 +1、取消关联 Run 与子任务；已有结果保留；无关的独立节点不受影响 |

## 验证与完成标准（P2）

1. 两份 `tsc`；`pnpm --filter @prologue/sdk build`。
2. 内存 Host 公开入口：上表每一行各一条；代次、占用、四态、组判定、期限、复查竞态、写入顺序都有断言（不只查字段）。
3. 真实 Node Host（`*.live.test.ts`）：真实磁盘落盘重开，覆盖派出 / 登记 / 占用 / 起跑每一步之后的崩溃、子任务持有步骤重启收回、在途检查作废只补一次；真实子进程的后台命令条件；真实文件的外部条件检查器样本（只读、有界）。
4. 零模型：可计数的 Provider 接缝，外部条件多次 `pending` 期间 Provider 请求数增量为 0；满足后恰好一轮接续。
5. 变异：去掉代次检查、恢复吞异常、去掉占用 CAS、让 unknown 计作 satisfied、去掉登记后复查、交给活着的跑不等吃下就记 started——各自让对应用例变红。
6. 干净包消费者：只经公开入口跑一遍「派出 → 等待 → 接续」。
7. SDK 全量。真实 Provider 无 Key 时写「未跑」。

## P2 进度

- **P2a（2026-10-12，分支 `feature/p2a-input-refs`）：输入引用字段。** Session 模块的 `InputRef = { session, input }`（只导出类型）；任务图 `NodeProposal.origins`、`TaskNode.origins`、`NodeReport.inputs`，上限 `MAX_BOARD_INPUT_REFS = 8`；写入路径 `admit` / `addNode`（提案里的 `origins`）、`rewire` / `reassign`（可选 `origins`，并进节点、合并去重后仍不得超 8）、`report`（可选 `inputs`）；形状不对（缺字段、空串、非字符串、过长）或超上限整次拒绝（`TASKBOARD_PROPOSAL_INVALID`），图一个字节不动；多余的键丢掉、重复的并掉，调用方事后改自己的数组不影响图；字段随板落盘，重开读回；同一个幂等键换了 `origins` 是冲突。不做：工具参数（`forInputs`、`inputs`）、`acknowledge-inputs` 的新目标、`pending.about`、Molis 投影——都是输入回执第四刀沿这些字段做。证据：`taskboard-input-refs.test.ts` 9 条、`taskboard-node.live.test.ts`（真实 Node Host 重开）1 条；五个变异（上限改 9、去重去掉、修订不累计、报告丢 inputs、不查形状）各让用例变红；`board-claims`、`board-tools`、`board-shared.live`、`taskboard-schedule`、`registry-store.live`、`reachability` 83 条通过；public-surface 只多 `InputRef`、`MAX_BOARD_INPUT_REFS`。
- **P2b（2026-10-12，分支 `feature/p2b-generation`，叠在 P2a 上）：代次、尝试、新状态、重试（存储层，不动工具）。** 节点多了 `generation`（从 1 开始，只在权威换手时加：`handOver`、`reassign`、取消——含 `transition` 到 `cancelled`、`cancel-dependents` 的连带取消、`cancelBoard`——和 `retry`）与有界的 `attempts`；`NodeState` 加 `waiting`、`needs-reconciliation`（转换：`running → waiting | needs-reconciliation`，`waiting → running | blocked | cancelled | needs-reconciliation`，`needs-reconciliation → ready | failed | cancelled`；二者都不是终态）；`TaskBoardStore` 多 `beginAttempt` / `bindAttempt` / `settleAttempt`（请求键幂等、别人持有或不是负责人明确失败）、`retry`（只对 `failed`，说明必填且有界，回到没开工、依赖满足就 `ready`，代次加一）、`attemptOf(run)`（跨板查，Run → 尝试索引随板落盘、不随尝试裁剪丢，节点被常驻板裁掉时一起清）；`report` / `addNode` / `rewire` / `reassign` / `handOver` / `transition` / `beginAttempt` 可带 `scope: { node, generation }`，代次对不上报 `TASKBOARD_STALE_GENERATION`、图一个字节不动；`BoardLimits.maxAttemptsPerNode`（缺省 10，保留第一次加最近 9 次）；事件多 `attempt`、`retried`；`board-read` 的状态筛选能看到新状态（模型仍不能把节点报成这两个状态）；P2b 之前存下的行读回来是第 1 代、没有尝试。合同的一处细化：重试后节点是 `not-started`（依赖满足即规范成 `ready`），不是无条件 `ready`。不做：工具层的绑定与门禁、`TASKBOARD_NOT_BOUND`、派出四步、等待——后面几刀。证据：`taskboard-generation.test.ts` 15 条、`taskboard-node.live.test.ts`（真实 Node Host 重开、含旧行）2 条；八个变异（交接不加代次、不查位置、取消不加代次、裁剪丢掉第一次、裁剪不清 Run 索引、不查别的会话的活着的尝试、读回不补默认、重试不加代次）各让用例变红；neighbouring 121 条通过；public-surface 只多 `AttemptState`、`BoardScope`、`NodeAttempt`、`RunEntry`。
- **P2c（2026-10-13，分支 `feature/p2c-binding`，叠在 P2b 上）：运行绑定（只加不改：没绑的跑一字不变）。** `startAgentRun({ collaboration: { board, node } })`（类型 `AgentCollaboration`，只收这两个字符串，多一个键整次拒绝——代次不是 App 能给的）。**开跑前同步核**（在第一次 `await` 之前，核不过这一次起不来、不消耗开始键、零出网、图不动）：板在且没终态（`TASKBOARD_TERMINAL`）、节点在（`TASKBOARD_NOT_FOUND`）、节点此刻是 `ready` / `running` / `waiting`（`TASKBOARD_CONFLICT`）、负责人是这个会话或这一跑的角色，没有负责人也拒绝（`TASKBOARD_NOT_ASSIGNED`，T8）。绑定进 `FrozenStart.collaboration`，所以进开始指纹：同一个键换了节点是 `RUNTIME_IDEMPOTENCY_CONFLICT`。**尝试在要开跑的前一刻才开**（前面任何一步失败都不在图上留东西）：请求键 `start:<开始键>`，状态 `dispatching`；同一个键只能开一次，回来的必须还是 `dispatching` 且在节点现在这一代（T9）；`session.startRun` 失败就收成 `refused{code}`。**Run 在驱动器开跑的第一件事绑上去**（早于首个 Provider 请求），节点从 `ready` / `waiting` 带到 `running`；绑不上（节点已换手）这一跑以失败收场、一个请求都没发。**终态事件之后尝试紧跟着异步收成 `settled`**（失败 `RUN_FAILED`、取消 `RUN_CANCELLED`，成功不带原因），节点自己的状态不动；收场没记上不改变这一跑的结果，记进 `ledgerFailures`（`collaboration-attempt-failed`）。**绑定的跑每一次改图都带着它那一代**：`board-report`、`board-revise`（`addNode` / `rewire` / `reassign`）、`handOver` 改的就是绑定的那块板时，位置交给存储、和写入同一步核；改的是别的板（例如这一跑自己新开的计划板）、以及 `board-plan`，先在同一个同步段里问绑定的那块板认不认这一代（新方法 `TaskBoardStore.assertScope`）。绑定位置（`RunBinding`：板、节点、开尝试那一刻的代次）经 `SystemToolInput.collaboration()` 每次现取，板工具和 `acknowledge-inputs` 的执行体读同一处；后者把它放在 `at.binding` 交给说明账的执行体。同时核对了回执线的疑问（T7）：「稍后」重开只有审批有，已把合同里 `pending` 条件的重开假定改掉。不做：没绑的跑里这些工具不进名单、直调报 `TASKBOARD_NOT_BOUND`（下一刀同批翻开，因为翻开要同时改 `dispatch-subagent` 与所有走旧路径的用例）；子任务的节点点名与自动建节点；`claims` 的删除；派出四步与恢复；重启截断的尝试收场；信封 `scope`。证据：`agent-collaboration.test.ts` 10 条（内存）、`taskboard-node.live.test.ts` 1 条（真实 Node Host 重开）；九个变异（改图不带位置、`board-plan` 不核位置、驱动器不绑 Run、终态不收场、准入不核、指纹不含绑定、`acknowledge-inputs` 丢绑定、已用过的键被接受、旧一代的尝试被接受）各让用例变红。

- **P2d（2026-10-13，分支 `feature/p2d-gating`，叠在 P2c 上）：翻开门禁，重做派出。** 没绑任务图节点的跑里，`dispatch-subagent`、`board-plan`、`board-revise`、`board-report` **不进这一跑的工具名单**（`board-read` 仍在；新名单 `BOUND_ONLY_TOOL_NAMES`，只收窄列出来的，不动天花板——点名这些工具的角色在没绑的跑里照样冻得出来，只是模型看不见），绕过名单直接调用报 **`TASKBOARD_NOT_BOUND`**（新错误码），零派出、零改图（执行体第一道核，所以 `runTool` / 脚本 / 公开执行器的路径也挡）；绑了的跑全在。**派出**：`claims` 整个删掉（工具参数、`SubagentRequest.claims`、`boardClaims`、派出里认领与归还的整段），换成 `node?`：点名的步骤必须在这一跑绑定的步骤底下、`ready`（T10）、归这一跑或没人（交给孩子会话，代次 +1，孩子的尝试开在新一代上）；不点名就在自己的步骤底下新建一步 `<自己的步骤>.<子键>`（标题取指令第一行，失败策略 `block-for-human`，建时负责人就是孩子会话，代次 1）。**孩子绑自己的步骤**（`startAgentRun({ collaboration })`，P2c 的机制），所以它的尝试记在自己的步骤上；它的开始键由板和步骤点名（`<板>.<步骤>`，过长时缩短），不再是父的开始键拼子键——拼接相撞的两个父不再共用一个孩子开始键（T11）。孩子拿到 `board-read` / `board-report` 当且仅当父亲自己有这两个工具（不扩权；父亲没有时不再拒绝派出，T12）。**起不来就退回**：孩子在开跑前失败（钩子拦下等），点名的步骤交回原来的负责人、新建的步骤取消，都不留尝试。**结束时没做完的步骤回到父亲**（交给父亲这一步现在的持有者，没人就是派出的会话），这一步在孩子的摘要回到父亲之前完成。派出改步骤都带父亲这一跑的位置（代次不对就报 `TASKBOARD_STALE_GENERATION`）。不做：子任务身份按节点算（同一个子键换一个父 Run 再派仍会撞上已有的步骤，报清楚；随接续一刀）、`admitDispatch` 与派出四步及恢复、信封 `scope` 与 `session-send` 的无板交接（`session-send` 本刀不进名单门禁）。证据：`agent-collaboration.test.ts` 新增 3 条（名单、绕过直调、起不来退回）；`board-claims.test.ts` 的认领用例重写成点名步骤与新建步骤；走旧路径的约 30 个文件、约 70 处 `startAgentRun` 加上绑定（`test/support/bound.ts`）；九个变异（没绑也进名单、派出不要求绑定、改图不要求绑定、不退回步骤、任意步骤可认领、非就绪步骤可认领、不归还、孩子不绑步骤、旧开始键）各让用例变红。

- **P2e（2026-10-13，分支 `feature/p2e-dispatch-steps`，叠在 P2d 上）：派出的四步与 App 协作口 `admitDispatch`。** `createRuntime({ collaborationHost })`（类型 `CollaborationHost`：`admitDispatch(DispatchAdmission) → DispatchVerdict`；不给就没有这一道 App 复核，只做 Runtime 自己的核对）。派出现在是有序的四步，每一步等上一步落盘：**①** 意图先上板——孩子的步骤（点名的交给孩子会话，或新建）加一次 `dispatching` 的尝试，请求键就是孩子的开始键，`origin` 记派出的会话与 Run；**②** 问 App：`admitDispatch` 收到孩子的板与步骤、父的位置与会话 / Run、孩子的会话、子键、角色、求交后的工具名单、工作区编号、模型（全是引用与名字，没有正文），答 `{ admit: true, reservation? }` 或 `{ admit: false, code, note? }`；同意带预留就记在那次尝试上（新方法 `TaskBoardStore.reserveAttempt`，只在还是 `dispatching` 的尝试上记一次，预留引用 ≤200 字符，SDK 不解释）；**③** 起孩子的 Run，开始键相同，所以接过①开的那次尝试；**④** Run 在驱动器开跑的第一件事绑到尝试上（P2c）。**拒绝**（含抛错、答复不合规矩——预留超长、缺码、不是对象）：模型读到 `TASKBOARD_DISPATCH_REFUSED`（带 App 的码与说明），那次尝试记 `refused`（带码），点名的步骤交回原来的负责人、新建的步骤取消，零孩子、孩子那边零请求。孩子起不来（钩子拦下等）同样走退回，并留下一次 `refused` 的尝试（意图上过板，没有 Run）。不做：重启后对 `dispatching` / `running` 的尝试的恢复与子任务持有步骤的收回（P2f）。证据：`agent-collaboration.test.ts` 新增 3 条（同意——问它的当口步骤已是孩子的、尝试 `dispatching`、还没有 Run，预留与来源记在尝试上；拒绝——模型读到码、孩子零请求、步骤取消、尝试 `refused`；点名步骤被拒与四种不合规矩的答复一律 `HOST_FAILED`）、`taskboard-generation.test.ts` 新增 1 条（`reserveAttempt`）；七个变异（从不问 App、问之前不上板、任何答复都当同意、丢掉预留、拒绝不记尝试、不退回步骤、不记来源）各让用例变红。

- **P2f（2026-10-13，分支 `feature/p2f-recovery`，叠在 P2e 与夹具修复上）：重启恢复，把板上没收场的尝试关账。** 重启读回板与会话账之后（子任务恢复之后），逐块非终态的板、逐个节点的 `dispatching` / `running` 尝试对账（新方法 `TaskBoardStore.refs()` 列板）；**只关账，不替节点做决定**（T14）：`running`、Run 还在「没有终态」的集合里（被重启截断，和 Session 自己把这个 Run 标成待对账是同一件事）→ 尝试记 `needs-reconciliation`（`RUN_INTERRUPTED`），节点若在 `running` 也进 `needs-reconciliation`，由人裁定（`needs-reconciliation → ready / failed / cancelled`）；`running`、Run 其实已有终态（终态落盘了、收场那一笔没来得及写）→ 尝试记 `settled`，孩子没做完的步骤交还派出方；`dispatching`、没有 Run（意图上了板、绑定之前进程就没了——绑定早于首个 Provider 请求，所以一个请求都没发过）→ 尝试记 `refused`（`DISPATCH_INTERRUPTED`），孩子没做完的步骤交还派出方，不自动重派；查不清哪些 Run 没有终态 → 什么都不动，记一条 `collaboration-attempt-failed`（`RECOVERY_UNKNOWN`）。交还派出方的规则和在线时一样（节点没结束、负责人是那次尝试的会话、有父步骤且父步骤的负责人是另一个会话），已终态节点上的尝试只收场不换手，顶层步骤没有可交还的人。一条对账失败不挡后面的（记 `collaboration-attempt-failed`，继续）。再重开一次什么都不会再动。不做：`waiting` 节点的对账（随等待一刀）、按开跑记录补 `running`（开跑记录带 Run 引用——本合同原写的做法——不需要：Run 在绑定那一刻就写进了尝试，没写进去就说明没有请求发出）。证据：`attempt-recovery.live.test.ts` 2 条（真实 Node Host：种好五种尝试后重开——孩子被丢的绑定、Run 已有终态、终态节点、顶层步骤、再重开不动；真的 SIGKILL 一个带着活着孩子的父进程后重开——孩子的尝试与步骤待对账、Run 索引还在、人裁定回 ready 照常生效）、`attempt-recovery.test.ts` 2 条（内存：读不出来的集合什么都不动并留痕；集合内 / 外两种）；七个变异（不对账、丢弃的绑定不交还步骤、被截断的当作已结束、已结束的当作被截断、已终态节点被交还、节点不进待对账、读不出来也动手）各让用例变红。

- **P2g（2026-10-13，分支 `feature/p2g-scope`，叠在 P2f 上）：受限通信。** `EnvelopeInput.scope?: { board, from, to }`（类型 `EnvelopeScope`，`Envelope.scope` 读回）：agents 受众的信在任务图上相邻的两步之间走。**投递箱接窄口** `admitScope`（装配根接到任务图上，投递前同步核，不合就抛、信不入队）：agents 受众的 `request` / `notice` / `reply` / `handoff` 必须带位置（`DELIVERY_SCOPE_REQUIRED`）；位置必须合规矩（`DELIVERY_SCOPE_REFUSED`）——板在、两步都在、`to` 是 `from` 的父 / 子 / 同父的兄弟（不是自己、不跨图、不越级）、收件会话正是 `to` 那一步的负责人；回信（以及 `status`）的位置是原信的**反向**且必须点名它回的那封，撤回（`cancel-request`）是请求方自己、与原信**同向**，答一封没有位置的信被拒；`inject` 是 Runtime 自己写回用的，`status` / `cancel-request` 跟着已有的请求走，`people` 受众的信都不要求位置（带了也要合规矩）；同一个幂等键换了位置是冲突。**发送一侧的位置是派生的，不是模型给的**：`session-send` / `session-inject` 现在要求这一跑绑了节点（没绑不进名单、直调 `TASKBOARD_NOT_BOUND`），位置由这一跑的绑定和收件会话派生（在自己的步骤旁边找唯一一个由收件会话负责的步骤；找不到或不唯一就拒），发送前先在同一个同步段里核发送方当前的代次（步骤换手之后旧的跑发不出去，`TASKBOARD_STALE_GENERATION`），不核收件方的代次。`notice` 发给多个会话时每个收件人各是一封，不相邻的单独被拒并说明，其余照发。**交接**：`handoff` 必须用 `steps` 点名自己的未完成步骤，板只能是这一跑绑的那块（默认就是它，点别的被拒）；无板交接那条路删掉（`withoutSteps` 说明也删了）；点名的步骤在信发出后经 `handOver` 换手（带这一跑的位置）。证据：`agent-collaboration.test.ts` 新增 7 条（必带位置的四种信与不要求的几种、相邻 / 不相邻 / 跨图 / 收件人不是负责人、回信反向与撤回同向与伪回信、幂等键换位置、模型寄信派生位置并拒绝不相邻者、发送方代次、交接点名步骤）、绕过测试加上 `session-send` / `session-inject`；八个变异（从不要求位置、不核相邻、不核收件人、不核回信方向、不核发送方代次、`session-send` 不要求绑定、无步骤的交接放行、名单里还留着 `session-send`）各让用例变红；走旧路径的 3 条用例改成带位置（`test/support/bound.ts` 的 `neighbours`）。

- **P2h（2026-10-14，分支 `feature/p2h-waits`，叠在 P2g 上）：等待——步骤上的一组条件、四态观察、按组判定。**
  - **板的一侧**：节点多了 `wait`（引用）、`continuation`（一条：`armed` 起，等待落定后推出 `eligible` / `blocked` / `needs-reconciliation` / `cancelled`）与 `endedAtMs`（到终态时调用方给的时刻）。新方法 `armWait`（只在 `running` 的步骤上、代次对得上、已有 `armed` 报 `WAIT_ALREADY_ARMED`）、`settleWait`（按等待的终态与 `onFailure` 推接续；`waiting` 的步骤跟着到 `blocked` / `needs-reconciliation`，取消回 `ready`；`result-first` 只记接续 `cancelled`，步骤不动；迟到的落定原样返回）。这两个不比整张板的版本：别的步骤随时在动，代次与等待引用就是它们的检查。跑结束时步骤挂着 `armed` 的接续且没有活着的尝试，步骤进 `waiting`（`settleCollaborationAttempt`）。
  - **改图先落盘再换进内存**（合同「写入顺序」）：每次改图在副本上算出新的一版，`save` 写下去成功才换进在用的板；同一张板的改动排成一列，后来的那次在先来的换进去之后再核版本（12 个改图方法都走这条路，`admit` 原本就是先写后放）。
  - **等待登记表重写**（`orchestration/core/waits.ts`）：`WaitArrangement`（`scope`、`on`、`mode`、`until`、`onFailure`、`onEarlyContinue`、`deadlineMs`、`autoContinue`）、每个条件的 `ConditionObservation`（四态，带 `factAtMs`）、`WaitState` 六态；`arm` 按「①写板 ②写等待 ③看一眼」逐步等落盘，②失败撤回①；已落定的当场交回（`already`），接续记 `result-first`。条件 `node`（原 `board-node`）、`envelope`（引用）、`command`、`pending`（只接问题，审批被拒，`WAIT_CONDITION_INVALID`）。组判定 `judgeWait`；截止前发生的事实算数，到期还 `pending` 是 `expired`、还 `unknown` 要对账；被截断的命令立刻要对账；读不到是 `unknown` 并写明，不再吞掉异常；写入不再「发出去不等」（`flush` 删掉）。循环等待检查沿用 `WAIT_CYCLE`，范围含步骤的持有者。
  - **工具**：新 `board-wait`（`BOUND_ONLY_TOOL_NAMES` 里，没绑的跑看不见；绕过名单调用报 `TASKBOARD_NOT_BOUND`）；`await-commands park` 与 `session-send wait` 是单条件的简写（任一、等成功、失败交给步骤处理）。只有绑定在步骤上的顶层跑能让出；子任务与没绑的跑在跑内等。
  - **重开对账**：读回板、等待与问题之后，`armed` 的接续却没有等待记录的作废（`WAIT_MISSING_ON_REOPEN`），等待已落定而接续还 `armed` 的按终态推出；再对还在等的补看一次，不追赶错过的。
  - **与合同的出入（记在这里，合同本身的改动随 P2 收尾一起）**：`command` 条件的 `cursor` 保持数字（与后台命令现有的游标一致）；`board-wait` 的期限用 `deadlineMinutes`（相对时长，App 设上限）；板上「等待怎么收场」的类型叫 `WaitSettlement`（`WaitOutcome` 已是子任务等待结果的名字）；`autoContinue` 的 App 配置放在 `WaitLimits.autoContinue`。
  - **留给 P2i**：外部检查器（`external` 条件）；接续的占用与起跑（`claimed` / `started`）与 `dispatch-subagent` 的 `yield` 改为「派出 + 登记 `node` 条件 + 让出」（删 `onYieldSettled` 与写回里的自己叫醒）。P2h 里等待满足后由订阅 `runtime.waits` 的 App 起下一跑（`settled` 事件），P2i 换成节点上的占用口。
  - **对消费方**：`runtime.waits` 不再有 `park`、`resume`、`flush`，没有 `fired` 状态，条件 `board-node` 改名 `node`；App 登记等待改为 `arm`（必须挂在一个步骤上），等待满足后接着做由 `settled` 事件与步骤上的接续表达。Molis 的 `horizontal/agent-host/src/adapters/prologue-waits.ts`（助理「等某一步做完」）随 P2 收尾后的那一次换包改写。
  - **随写入顺序变的两处**：改图落盘之后才在内存里看得见，所以（1）`runtime.subagents.cancel` 返回前等这个孩子的回报记下（回报要等它没做完的步骤先交回、落盘），返回时 `get` 读到的是终态；（2）两条用例按新顺序改：`agent-collaboration` 的「root 换手后旧代次报告」里，没等的换手此刻还没生效，模型拿换手之后的版本（同一张板的改动排队，报告排在换手后面，板正好高一版），断言不变；`subagent-workspaces` 的「不同根可取消」原来拿掐之前拍下的状态当「已经做完」的依据，改为读掐完之后的状态（取消或已完成，仍在跑就失败）。
  - 证据：`test/taskboard-waits.test.ts`（新，6 条：登记、六种落定、迟到的落定、写不下去时板不动、并发改图排队、结束时刻）；`test/taskboard-waits-run.test.ts`（新，3 条：真的跑里 `board-wait` 让出、步骤 `waiting`、等的那步做完后接续 `eligible`；已落定的当场交回、接续记 `RESULT_FIRST`；重开对账的三种情形）；`test/background-waits.test.ts` 的登记表部分按新合同重写（含读不到的来源记 `unknown` 并写明）；`agent-collaboration` 的「没绑看不见」与绕过名单两条加上 `board-wait`；消费者脚本 `test/fixtures/taskboard-waits-consumer.mjs`（新：经公开入口登记、重启后仍在、满足后接续 `eligible`、已落定的当场交回；在 P2g 的包上失败）。公开类型：加 `WaitArrangement`、`HeldWait`、`ConditionObservation`、`ObservationStatus`、`WaitSettlement`、`Continuation`、`ContinuationState`，删 `ParkedWait`、`WaitFiring`（`public-surface.txt` 已更新）。
  - **跑里能不能让出，在调用时读绑定**：跑在工具执行器建好之后、第一次请求之前才绑到步骤上；`canPark` 原先在建执行器时算一次，于是绑了的跑也被拒（`TASKBOARD_NOT_BOUND`）——`board-wait`、`await-commands park`、`session-send wait` 一起受影响。新加的跑级用例抓到这一处，改为每次调用时读。
  - 变异（各自单独打上、跑对应用例、还原）：unknown 计作满足、登记后不看一眼、登记不核代次、先换内存后落盘、同一张板不排队、迟到的落定照改、重开不对账、审批当等待条件、截止后的事实也算数、读不到的来源记成 pending、绑定在建执行器时读、没绑的跑也给 `board-wait`——12 个各让用例变红。
  - 验证（合 main 之后的 `4416fc09`）：build dist、`tsc` 无错；SDK 全量 348 个文件，3880 条通过、21 条跳过、1 条失败——公开面快照，main 上 #18 新增的 `UiActPicture` 没进快照（main 上这条本来就红），`2048deaf` 一起更新后通过；未跑 `desktop-computer-use.live`（会操作这台真实桌面）。干净包（`git archive` → 离线安装 → build → pack）上 10 个消费者脚本全过；同一套脚本在 P2g 的包上只有 `taskboard-waits-consumer.mjs` 失败。未跑真实 Provider。
  - 合入后核对（2026-10-15，main `b01067b4` 的干净包）：`taskboard-waits-consumer.mjs` 用伪造的会话引用，P2j 合入后接续的材料从会话里取，假会话被记成 `continuation-failed SESSION_NOT_ACTIVE`；改成首个 Runtime 里 `sessions.create()` 的真实会话（重开后仍在），全部断言通过。产品行为不变，只改脚本。其余 10 个消费者脚本在同一干净包上原样通过。

- **P2i（2026-10-14，分支 `feature/p2i-continuation`，叠在 P2h 上）：接续——占用、交给活着的跑或请 App 起跑、提前继续、换手作废、重开收回；让出改为等孩子那一步。**
  - **板的一侧**：接续多了 `claimed`（`claim: { mode: "deliver", run } | { mode: "start" }`）与 `started`（`run`）。
    - 新方法 `claimContinuation`（只从 `eligible`）、`releaseContinuation`（从 `claimed` 回 `eligible` / `blocked` / `needs-reconciliation`，等着的步骤跟着到 `blocked` / `needs-reconciliation`）、`beginContinuation`（`claimed` → `started`）。三者都用接续自己的 `revision` 做 CAS，对不上报新码 `TASKBOARD_CONTINUATION_CONFLICT`，什么都不动。
    - 占着（`claimed`）时不登记新的等待。`WaitSettlement` 加 `continued`（提前继续：接续直接 `eligible`，等着的步骤仍在等）。
    - 代次加一（交接、改派、取消、重试）时，还在路上的接续（`armed` / `eligible` / `claimed`）记 `cancelled`（`STEP_GENERATION_CHANGED`），等待引用清掉；已经 `started` 的不改写。
    - 跑结束时接续在 `armed` / `eligible` / `claimed` 且没有活着的尝试，步骤进 `waiting`。
  - **登记表的一侧**：
    - `continueEarly`：等待记取消、观察原样、标 `continued`，板这边记 `continued`；`onEarlyContinue: "cancel"` 时把还没结束的 `node` 条件那几步取消，正在做它的子任务一起掐掉。
    - 看的时候，步骤已不再持有这个等待的（换了手、登记了别的）就取消它。
    - 等的那一步没做完就回到了等它的会话手上（子任务没做完就结束、步骤交回），算失败（`back with you unfinished`），不再等到期限。
    - `cancel` / `continueEarly` 排在正在进行的那一次查看之后，不会把同一个等待落定两次。
  - **接续往前走**（`composition/core/continuations.ts`）。接续一到 `eligible`：
    - 这一步还有活着的跑：占成 `deliver`，在它下一个工具观察之后的确定性提醒里作为宿主来源的材料交给它，交出去时记 `started`。它没吃到就结束了，放回 `eligible` 接着走。
    - 没有活着的跑：先把等的那几步上做过的子任务的回报放进会话的下一轮（等它们结束；键与写回那一份相同，先到的写、后到的是同一封），再放等待的结果（键 `continuation:<请求键>`）。然后，`auto` 且 App 给了 `collaborationHost.startContinuation`：占成 `start`，请 App 起跑。拒绝（含抛错、答复不合规矩，码 `HOST_FAILED`）记 `blocked`；回了 Run 就核对——开跑那一步已认出来（`started`）就完，还占着、代次没变就记 `started`，接续已经作废就取消那一跑。没有这一口，停在 `eligible`，App 看图事件自己起。
    - **App 用请求键起跑**（`startAgentRun({ agent: { idempotencyKey: requestKey }, collaboration })`）：开跑的第一步就认（早于读历史和打包）。`eligible` 的占成 `start`，已为它占着的照用，其余（或接着干的不是这个会话）报 `TASKBOARD_CONTINUATION_CONFLICT`，不开尝试也不开跑；开跑成功记 `started`，之后任何一步没起来，自己占的那一次放回 `eligible`。
    - 等待的结果放进会话这一步每条接续只做一次，推进与开跑共用（跑结束和图事件可能同时推，App 也可能一看到 `eligible` 就起跑）：开跑在打包之前等它放完，打的包里就有；占用靠 revision 只放过一个。Runtime 不再自己起任何一跑。
  - **重开**：尝试收场之后，`claimed{start}` 按那一步上用 `start:<请求键>` 开的、绑了 Run 的尝试补成 `started`，没有就回 `eligible`；`claimed{deliver}` 的那一跑已经不在了，回 `eligible`。句柄交出去之后，每条 `eligible` 的接续往前走一次（之前推不了：放进会话要经句柄）。
  - **让出**：`dispatch-subagent` 带 `yield` 只在绑定在步骤上的顶层跑里可用，否则 `TOOL_ARGUMENTS_INVALID`（说明用 `background` 加 `await-subagents`）。后台派出，这一步登记等孩子那一步（`all`、`settled`、失败交给这一步处理、提前继续时孩子照做），本批工具之后收工；孩子那一步结束，这一步的接续照上面走。删掉 Runtime 自己的叫醒：`SubagentHandle.wake`、`noteWake`、`SubagentWake`、`SubagentRunOptions.onWake` / `onYieldSettled` 与两个观察口类型、`SubagentRequest.yield`。子任务写回只剩两条路：父跑在跑留给提醒，收工了进下一轮。
  - **Runtime 自己记账的改图不比整张板的版本**：`transition`、`handOver`、`beginAttempt`、`bindAttempt`、`settleAttempt`、`reserveAttempt` 的 `expectedVersion` 改为可省，省了就只靠这一步自己的检查（尝试、代次、状态）。Runtime 内部（开尝试、绑定、收场、交回、预留、恢复）都不再带「刚读到的版本」。原因：P2h 起同一张板的改动排队，读版本和真正核版本之间隔着别人的改动，接续起跑时绑定被 `TASKBOARD_CONFLICT` 挡下（新用例里复现过）。模型和人的改图仍然带版本。
  - **两处更正**：接续的请求键改成 `板.等待`（P2h 用了冒号，不能当开跑的幂等键；也不带步骤编号——步骤编号是谁都能起的名字，带空格或中文就当不了键，而一个等待只挂在一个步骤上）；`collaborationHost.startContinuation?` 是可选的，新类型 `ContinuationStartRequest`、`ContinuationStartAnswer`、`ContinuationClaim`。
  - **与合同的出入**：「交给活着的跑」在它下一个工具观察之后交（确定性提醒那一栏），交出去即记 `started`；起新跑时等待的结果经投递进会话的下一轮，不由 Runtime 拼进开始消息；「取消 / 撤权」这一刀只做到接续与等待失效（代次加一时），取消关联的 Run 仍是原有行为。
  - **留给 P2j**：外部检查器（`external` 条件、`conditionCheckers` 口、本机队列的检查作业、零模型计数）。
  - 证据：
    - `test/taskboard-continuations.test.ts`（新，15 条，含「App 一看到 eligible 就起跑」与「步骤编号带空格和中文」）：板上的 CAS、拒绝与 `blocked`、提前继续与换手作废；登记表的提前继续、步骤不再持有、交回给等它的人；Runtime 里交给活着的跑、没吃到再请 App、App 拒绝、没有起跑口时用请求键起跑与过早被拒、提前继续取消孩子那一步、换手后等待被取消；重开收回。
    - `subagent-writeback.test.ts`：两条让出用例按新流程重写，新增「孩子那一步先做完、孩子的跑还没说完：接续等孩子说完」；窄口写回用例去掉叫醒。
    - `subagent-node.live.test.ts`、`input-queue-node.live.test.ts`：让出用例改成 App 起接续（SDK 不起跑、排队的输入原样）。
    - 消费者脚本 `test/fixtures/taskboard-continuations-consumer.mjs`（新）。
      合入后核对（2026-10-15，main `b01067b4` 的干净包）：脚本用伪造的会话引用，P2j 合入后接续的材料从会话里取，假会话被记成 `continuation-failed SESSION_NOT_ACTIVE`，`ledgerFailures` 不空；改成 `runtime.sessions.create()` 的真实会话后全部断言通过。产品行为不变，只改脚本。
    - 变异 13 个，各自单独打上、跑对应用例、还原，全部变红：占用不核 revision、换手不作废、提前继续当取消、交出去不记 `started`、没吃到不放回、拒绝不记、等待中用请求键起跑放行、重开不补 `started`、不取消步骤已不持有的等待、交回的步骤仍算 pending、回报不先放进去、用请求键起跑不等等待的结果放进去、让出不登记等待。
  - 验证（`5cad14e6`）：`tsc` 无错；相关用例 32 个文件 302 条全过（`taskboard*`、`background-waits`、`subagent*`（含两条 live）、`agent-collaboration`、`input-*`、`steer-receipts*`、`public-surface`）；变异 13 个全红。较早的一次 SDK 全量（`e772c0f6` 之后、未提交的工作树）348 个文件只差公开面快照（之后已更新）。合并时**没有**在最终 head 上重跑全量与干净包消费者检查（整机构建时段被占，用户 10-14 让 Prologue 改动直接进 main）；合入后在 main 上补跑。
  - 合入后补跑（防腐线 2026-10-14，main `b01067b4`，P2i 与 P2j 一起）：build dist、`tsc` 无错；SDK 全量 352 个文件，3912 条通过、22 条跳过、2 条失败——两条都在 `desktop-computer-use.live`（那次没有排除它，桌面被占），其余全过。干净包消费者：`taskboard-continuations-consumer.mjs` 与 P2h 的 `taskboard-waits-consumer.mjs` 用伪造的会话引用而失败；#26（`f1c64492`）改成真实会话后，12 个消费者脚本在同一干净包上都过（见上面两处「合入后核对」）。产品没有改。

- **P2j（2026-10-14，分支 `feature/p2j-checkers`，叠在 P2i 上）：外部条件——App 的只读检查器、Runtime 自己的队列道、零模型。**
  - **条件与登记**：`WaitCondition` 加 `{ kind: "external", check: ExternalCheck }`（`checker: { id, version }`、`params`、可选 `source`、可选 `schedule`）。`createRuntime({ conditionCheckers })` 注入 App 的检查器：`describe(id, version)` 回 `{ readOnly, checkParams(params) }`，`check(request, signal)` 回 `CheckerResult`。登记时：没注入检查器、不是只读、参数被检查器拒绝或超过 `maxParamsChars` → `WAIT_CONDITION_INVALID`；没登记、版本不对 → 新码 `WAIT_CHECKER_UNKNOWN`。都是零等待、板上不留一步。
  - **节奏**：首查在 `firstMs` 之后，每查一次间隔加倍，到 `maxIntervalMs` 为止；每次查有 `timeoutMs`；所有数都被 App 的上限（`config.waits.external`：`minFirstMs`、`maxIntervalMs`、`maxTimeoutMs`、`maxErrors`）夹住，没给的取上限。下一次总是排在「现在」与这一回到期时刻中较晚的那个之后，所以钟停着（测试替身）也不会原地打转。
  - **四态与停查**：检查器回 `satisfied` / `failed` / `pending` 照记，带回的 `factAtMs`、`source`、`note`（有界）一起记；抛错、超时、答非所问、明说 `unknown` 都记 `unknown` 并带 `checkerError`（`CHECKER_FAILED` / `CHECKER_TIMEOUT` / `CHECKER_INVALID` / `CHECKER_UNKNOWN`）。App 复核不通过（`refused`）：`unknown` + 它给的码，停查，等待立刻 `needs-reconciliation`；连着 `maxErrors` 次 `unknown` 同样停查（`CHECKER_TOO_MANY_UNKNOWNS`）。
  - **作废与中止**：每个等待同时最多一回在途。回来先核：等待还在 `waiting`、检查代次对得上、步骤还持有这个等待（换手即不持有）、没过截止；任何一项不对，这一回作废、观察不动。等待结束（满足、取消、提前继续、对账）时在途那一回的 `signal` 被中止。
  - **队列道**：检查走本机持久队列的另一道（存储种类 `wait-checks`，作业种类 `prologue:wait-check`），不经 App 的 `onQueuedWork`，也不和 App 的排队工作串在一起；条目只存等待、检查代次与到期时刻。App 的队列拒收 `prologue:` 开头的种类（新码 `QUEUE_KIND_RESERVED`）。关机时这一道的定时器也拆掉。
  - **重开**：先读回队列道，再读回等待；还在等的、带外部条件的等待检查代次 +1（上一笔在途的作废），当下排一回，不追赶错过的；停查了的不再排。
  - **模型**：`board-wait` 的条件多一种 `external`：模型只给 `checker`（`id@version`，只能是 App 登记过的）与 `params`，节奏由 App 定。检查从不经过模型；等的时候不起跑、不发事件给模型。
  - **与合同的出入**：参数校验由检查器自己声明的 `checkParams` 做，SDK 只按 App 指定的 `maxParamsChars` 控制参数大小，`maxNoteChars` 只管说明展示，不截来源与拒绝码（2026-10-16 起检查器还可以给参数 schema，见 [`found-tools-declared.md`](./found-tools-declared.md)：`board-wait` 照它写类型，登记时先按它核）；配置在 `config.waits.external`（等待的配置从 P2h 起就在顶层 `waits`）；`schedule` 在登记输入里可省、存下的是夹过的；所有等待的检查共用一道，依次跑、每回受 `timeoutMs` 约束。
  - 证据：
    - `test/taskboard-external-checks.test.ts`（新，9 条）：登记被拒的六种；节奏（首查下限、加倍、上限，请求带位置、等待、代次、第几次）；一回在途时不另起；四态、抛错 / 超时 / 答非所问、连续 `unknown` 停查、`refused` 停查；作废（另一代、取消时中止、步骤不再持有、过了截止）；重开代次 +1 只补一回；Runtime 里模型用 `board-wait` 等外部条件，检查器几回 `pending` 期间模型请求增量为 0、满足后恰好一轮接续，钟停着时检查仍按节奏，App 的队列拒收 `prologue:` 种类。
    - `test/taskboard-node.live.test.ts`（新，真实 Node Host）：App 的文件检查器（只读、限在一个目录、读 4 KB 以内）；重启前几回 `pending`，写入文件后重开，代次 2、只补一回，满足，接续 `eligible`。
    - 消费者脚本 `test/fixtures/taskboard-checks-consumer.mjs`（新）。
    - 变异 14 个，各自单独打上、跑对应用例、还原，全部变红：接受会改东西的检查器、不核参数、检查不限时、`refused` 不停查、不数连续 `unknown`、另一代的作业照查、结束时不中止在途的、截止后的结果照算、步骤不再持有时的结果照算、重开不升代次、不退避、下一回只按宿主钟排（钟停着时原地打转，用例卡住被杀）、App 的队列收 `prologue:` 种类、外部条件被当成重新 pending。
  - 验证（并入 main `71a06a94` 之后）：`tsc` 无错；相关用例 39 个文件 364 条通过，9 条失败——全是起真实子进程、读 `packages/sdk/dist` 的 live 用例，这个工作树没构建过 dist（整机构建时段被占）；同一批用例在构建过 dist 的 P2i 工作树上全过。新用例与变异见上。合并时**没有**跑 SDK 全量与干净包消费者检查（用户 10-14 让 Prologue 改动直接进 main）；合入后在 main 上补跑。
  - 合入后补跑：与 P2i 是同一次（防腐线 2026-10-14，main `b01067b4`），结果见 P2i 的「合入后补跑」；那次构建过 `dist`，全量里失败的只有那两条桌面用例；本刀的 `taskboard-checks-consumer.mjs` 在干净包上通过。

- **P2k（2026-10-14，分支 `feature/p2k-node-conflicts`，叠在 main `b01067b4` 上）：按节点判冲突。** 规则见上面「板的写法：按节点判冲突（P2k）」。
  - **为什么**：消费 App 的用户 2026-10-14 选了 X5 的 B（一个项目的编码会话共用项目工作板，见决策记录）；整张板的版本一动就冲突，几个会话同写一张板时模型的报告几乎都会落空。只开一个会话也一样：孩子派出、登记等待会顶掉父亲手上的版本。
  - **实现**：
    - `TaskNode.changedAt`：落盘前给这一版里换了的节点记上这一版（`stamp`）。读回 P2k 之前的节点时，按落盘那一版算。
    - `guard` 收这次碰到的步骤（`staleness`）；`transition` 的版本检查走同一处。
    - `board-report` 报回 `ready` 的预检查改成看那一步自己。
    - `cancelBoard` 照旧比整张板。
  - **证据**：
    - `test/taskboard-node-conflicts.test.ts`（新，9 条）：两块各改各的；同一步被人改过时冲突、说出那一步、图不动；比现在新的版本与改整张板；加一步看父与依赖；改依赖看新依赖、改派看那一步；Runtime 开尝试改的是那一步；读回 P2k 之前的节点；模型那条路（两个会话共用一张板，别的会话动过、这一跑自己的绑定动过，它报的那一步没变就落下，被人改过才把冲突交给模型）；受阻的一步报回 `ready`。
    - `test/taskboard-node.live.test.ts`（新，真实 Node Host）：`changedAt` 落盘，重开后照样按节点判。
    - `test/taskboard-waits.test.ts`：「同一张板一次只改一处」按新规则改了断言——同一版本改两个不同的步骤，现在两次都落下（原来后一次被拒）；同一步改两次，后一次被拒、不丢东西。这是预期的行为变化，不是放宽。
    - 消费者脚本 `test/fixtures/taskboard-node-conflicts-consumer.mjs`（新）。
    - 变异 5 个，各自单独打上、跑对应用例、还原，全部变红：不记 `changedAt`；改依赖少算新依赖；加一步少算依赖；退回整张板比较；读回时不补 `changedAt`。
  - **验证**（并入 main `f1c64492` 之后的 `0107d9b0`，2026-10-15）：build dist、`tsc` 无错；SDK 全量 353 个文件，3918 条通过、21 条跳过、0 条失败；未跑 `desktop-computer-use.live`（会操作这台真实桌面）。公开面快照不用更新就通过（它只记导出的名字与种类，P2k 没有新名字；`TaskNode.changedAt` 是唯一的公开类型变化）。干净包（`git archive` → 离线安装 → build → pack）上 13 个消费者脚本全过；同一套脚本在 `b01067b4` 的包上只有新加的 `taskboard-node-conflicts-consumer.mjs` 失败（`changedAt` 读回是 `undefined`）。前一次在 `9a2113cf` 上的同样一轮，用例全过，但 `tsc` 查出新用例里 `beginAttempt` 少了 `atMs`（vitest 只对 `*.typecheck.ts` 做类型检查，于是记成一条未处理的源码错误、退出码 1），`0107d9b0` 补上后重跑。未跑真实 Provider。

**P2 到此全部合入后**，Molis 换一次包（采用线 P3）。P2k 是 P2 合入之后为 X5 的 B 加的一刀，P3 的包从 P2k 合入后的 main 打。

## 需求册的变化

[任务图](../product/requirements/engines/orchestration/taskboard.md)「还缺什么」加一条 `必须`：「Agent 协作必须绑定节点；节点有执行代次与尝试；等待是节点上的条件组，观察四态；接续是节点上的唯一记录」，指向本合同。队列里任务图一项因此退回 `[~]`，P2 验收后复为 `[x]`。

## 决策记录

| 编号 | 决定 | 理由 |
|---|---|---|
| T1 | 节点权威用图上的代次，不用 `claim.ts` 的租约 | 协作等待可能持续几天，没有跑在续约；代次与图同账，重启不丢，判据只有一份 |
| T2 | 一个节点一个等待，不再一个会话一个、也不合并条件 | 父 Run 可能同时管几个节点的等待；合并条件会把 all / any 语义混掉 |
| T3 | 检查失败一律 unknown，不再当「没看到」 | 「没看到」会让坏掉的检查器永远挂着、也可能被误判成没事；unknown 有界重查、到上限交人 |
| T4 | 派出复核与接续起跑经 App 注入的协作口；Runtime 不带自己的起跑实现 | 起跑要过 App 的授权链；自带一份就是第二种实现（还要在重开后复原父 Run 的开跑参数，做不到）；没注入时自动接续不可用，App 用请求键自己起 |
| T5 | 操作卡等 App 对象不进图，经 `attemptOf(run)` 推出关系 | 单一写主人：卡的状态归 App；图只存协作事实（同 X2） |
| T6 | 输入身份用 `steerId` / `inputId`，不用 App 的键 | App 的键只是幂等键；图上要的是 Runtime 的输入身份（同 X1） |
| T7 | ~~等待的 `pending` 条件只接待答问题；审批（`effect-approval`）不是等待条件~~（113-7 `OM-O09`：审批可以等，「问题现在什么状态」的只读口顺着那一笔副作用当前的审批走，「稍后」仍在等）；不为「稍后」重开加去向链接 | 「稍后」只有审批有，且旧引用上没有指向新问题的链接——所以读口不看旧引用，看那一笔副作用当前挂着的审批；少一个口就少一份要维护的事实（回执线 S4 的 I15 提出，采用线核对） |
| T8 | 绑定要求节点此刻是 `ready` / `running` / `waiting`、负责人是这个会话（或交给这个会话的角色，需有同一角色）；~~没有负责人也拒绝~~（113-7 `OM-O12`：没有负责人的开尝试时一步认领给这个会话）；绑定后 Runtime 把节点带到 `running` | 合同只写了「负责人是这个会话」；没有负责人的节点任何人都能报，绑定不应靠运气；`blocked` / `needs-reconciliation` 要先由人或 App 处理，`not-started` 依赖没满足，都不该起跑 |
| T9 | 开始键即尝试的请求键（`start:<键>`），一个键只开一次尝试；回来的尝试必须还是 `dispatching` 且在节点现在这一代，否则拒绝 | 同一个键开两跑是重放不是新工作；断在「开了尝试、没绑上 Run」之后重试同一个键，能接着用那次 `dispatching` 的尝试（重启恢复的前提），但不能接旧一代的 |
| T10 | 点名派出的步骤必须是 `ready`（合同原写「`not-started` 或 `ready`」） | 一跑只绑得上可开跑的节点（T8）；`not-started` 是依赖没满足，绑不上，孩子起不来 |
| T11 | 孩子的开始键由「板 + 孩子的步骤」点名，不再是「父开始键.子键」 | 步骤在板上唯一，所以不会撞；拼接串在两个父的键文本凑巧相同时共用一个开始键，而开始指纹现在含绑定，共用就成了幂等冲突 |
| T12 | 孩子得到 `board-read` / `board-report` 当且仅当父亲自己有；父亲没有时派出照常，不拒绝 | 不扩权，也不让一个收窄了工具名单的父亲因此派不出去；孩子没有板工具时由父亲替它报 |
| T13 | 派出时先 fork 出孩子的会话，再把意图（步骤 + `dispatching` 的尝试）上板，再问 App | 尝试要记孩子的会话，所以会话在先；一个没有任何板上记录的空会话无害（恢复时按孤儿处理），而「先问 App 后上板」会让 App 复核通过之后、记录落盘之前的崩溃留下没人知道的预留 |
| T14 | 重启对账只关账、不替节点做决定：被截断的 Run → 尝试与节点进待对账，交给人；其余按事实收场并把孩子的步骤交还派出方 | Run 的终态归 Session，节点怎么走归持有者或人（Run 结束不等于节点成功）；对账若替节点定成败，就是第二处写主人；读不清的时候动手只会写错，所以留痕不动 |
| T15 | 受限通信：位置由发送一侧从绑定派生，投递箱接窄口核；模型发的 `session-send` / `session-inject` 一律带位置（含 `inject` / `status` / `cancel-request`），箱子只强制 `request` / `notice` / `reply` / `handoff` | 合同只列了四种必带，但模型发的任何一封信都不该绕过「只在相邻步骤之间」；Runtime 自己写回的 `inject` 和 App 的 `people` 信不是模型的发信路径，不强求 |
| X1 | 输入引用：`InputRef` 归 Session；节点 `origins`、报告 `inputs` 各最多 8 条，超出整次拒绝不截断；写入的工具参数、`acknowledge-inputs` 新目标、`pending.about` 归输入回执第四刀 | 单一事实主人：输入归 Session，图只存关系，不另造编号（消费 App 统筹，2026-10-12） |
| X2 | 操作卡不进图，经 run 推导；人要做决定一律用待答问题，卡不是等待条件 | 卡的主人是 App 的卡片协作者，不复制事实（同上） |
| X3 | 待答问题只由 Effect-policy 结算；图只读它的状态、只登记等待；本刀不依赖第四刀的问题事件 | 单一主人（同上） |
| X4 | 消费 App 的公共合同另开子路径，与第一个使用方同批建；只用动作，不加 typed 能力，不留兼容 | 消费 App 防腐规则（同上） |
| X5 | 常驻板，板跟着工作走；消费 App 先接编码、后接助理。**2026-10-14 改（用户在弹窗里选 B）**：同一项目的编码会话共用项目工作板，每个会话在板上占自己的一块（项目根下的一个子树），它的跑绑在自己那块上，会话之间因此相邻，模型的互相交接与问答保留；助理仍是一个工作一块，到助理那一半再看。原题：换包后同一项目两个独立编码会话之间模型的信与交接会被受限通信拒绝，怎么办；选项 A 接受拒绝、B 共用项目板、C 先保留并在之后补授权路径 | 消费 App 输入回执线 D9「先在 Coding 验证」（同上）；改动的代价（几个会话同写一张板）由 P2k 按节点判冲突解决 |
| X6 | 无板的 Agent 协作直接删除，不留兼容；自动建子节点对人无感；人与人的信封不在范围 | 用户已否决「简单协作可以绕过任务图」；唯一消费方（同上） |
| R1 | 代次只在权威换手时加；接续占用用接续自己的修订号 CAS；孩子只核自己节点的代次 | 审查发现：占用加代次会让活着的父跑、人新开的一轮和仍在跑的孩子全部失效 |
| R2 | 交给活着的跑要等它在边界吃下才记 started，没吃就回 eligible；登记时已满足就把结果交回调用 | 审查发现：先记 started 会在跑过了最后一个边界时丢结果；「结果先到」不能另起一跑 |
| R3 | 派出是有序的四步（先落意图、再复核、再按键幂等建、再绑定），按开跑记录恢复；子任务身份按节点算 | 审查发现：跨主人「全有或全无」做不到；身份含父 Run 会让接续多派一个孩子 |
| R4 | App 协作口同时负责派出复核（含预算预留）与接续起跑 | 审查发现：只管接续的话，模型发起的派出绕过了 App 的授权与预算复核（采用需求 PA-07） |
| R5 | 新增模型工具 `board-wait`；`yield` 等于派出 + `node` 等待 + 让出；子任务的跑不能让出 | 审查发现：原有登记口表达不了条件组 |
| R6 | 写入顺序固定、都等落盘，重开对账两类不一致；板改动落盘后才换进内存 | 审查发现：等待「发出去不等」、板先改内存后保存，「先登记后执行」不成立 |
| R7 | 期限按原事实时刻判；子节点需核对、命令被截断都是 unknown；检查每次复核授权；队列检查用保留前缀与单独一道 | 审查发现的期限冲突、四态缺行、授权只在登记时核一次、检查会挡住 App 的排队工作 |

## 待统筹或用户决定

无。跨线 X1–X6 已确认，审查意见已并入（R1–R7）。
