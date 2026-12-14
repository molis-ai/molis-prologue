# 任务板重构（T1–T6）

> T1–T6 均已合入，T6 见 #229（`bc1ab8622`）。以下是原方案（2026-12-01 用户裁定：按这个方案做，不要特殊化，能力平台化，让整条 AI 执行链路更清楚）。每刀一个 PR，叠在前一刀合入后的 `main` 上。

## 要解决什么

板原来有两种：常驻板（`standing`）和计划板。计划板的步骤都收场或整张取消后变成终态，之后什么都加不上、续跑也被拒（`TASKBOARD_TERMINAL`）。同一个幂等键还会比对提案内容的指纹，换了内容就冲突。模型的 `board-plan` 每次都新长一张计划板。

这造成两套规则。App 和模型要先想清楚「这是哪种板」，而续跑、重试、追加在两种板上的结果不一样。

## 切法与顺序

| 刀 | 内容 | 依赖 |
|---|---|---|
| T1 板的核心 | 合成一种板，`open({ key })` 取代 `admit`，整组 `add`，父步骤规则，开尝试时拒依赖未满足，App 报告人，删 `TASKBOARD_TERMINAL` | #220 |
| T2 主流程窄口 `RunBoard` | 主流程碰板只经一个口；只给主流程用的方法从 `runtime.boards` 收走 | T1 |
| T3a 绑定分级与工具 | `collaboration: { board, node? }`，一跑同一时刻持一步、`board-open` 换持有的格，工具分两级，`board-report` 报持着的那一步或它直接底下交回自己的一步，开场一行说明，`board-read` 显示父步骤，放下失败的子步骤（`abandon`） | T2 |
| T3b 孩子上板与权威根 | 派出者没持步骤时孩子的步骤开在板顶层，孩子的权威改从派出者绑的板核起（单独审），孩子在自己那一步底下拆步骤、删 `DISPATCHER_ONLY_TOOLS` | T3a |
| T4 跨板与一笔写 | `createRuntime({ boardAccess })`，跨板交办走 `board-plan` + `from`，跨板等待按规则，删 `shareBoard`，交接只在同一张板；派子任务与 `board-open` 放下的步骤与开尝试一笔写（新步骤 `add`，派子任务点名的 `take`；派子任务从 T5 移来，`board-open` 从 T3a 来；换包前合入） | T1、T3 |
| T5 每格单独存 | 只到板的落盘：板头一行加每格一行（`putBatch` 一次提交），新增 `boards.remove(ref)`；续跑记录随那一格落盘、重启放回，带「交回之后、起跑之前重启」的测试（T2 留下）；`appFace` / `appBoards` 两处列的 App 那一面名字收成一份。不碰 `subagent-placement` / `subagent-dispatch*` | T1、T2 |
| T6 起步加速 | 幂等一笔写、分叉不排父写队、身份记录不挡起跑（换包前合入） | 无 |

合入顺序：#220 → T1 → T2 → T3a → T3b →（T4 ∥ T5）；T6 与重构无关，随时可插。T5 只依赖 T1、T2，所以 T2 合入之后 T5 就能和 T3 并行；T4 要等 T3。两个写手：T2 之后一人做 T3 → T4（含派子任务一笔写），另一人做 T5（分支 `r5/t5-cell-rows`）。`taskboard-contract.ts`、`taskboard-graph.ts` 与文档两边都改：后合的一方合 `main` 解冲突，不 rebase、不强推。

## T1 板的核心

**调用方现在能做什么。** App 按键开一张板（同一个键回同一张），一组一组加步骤，之后不管步骤是否都收场、整张是否取消，都还能接着加、接着重试、接着续跑。模型用 `board-plan` 往点名的板上加一组步骤，不点名就加在这一跑绑的那张上。

**调用链与写主人。** App → `runtime.boards.open` / `add` → 编排模块的板存储（`orchestration/core/taskboard-*.ts`，唯一写主人）→ Host 存储（板一行，键跟着落盘）。模型 → `board-plan` → 工具面（`composition/core/surfaces.ts`）→ 同一个 `add`。

**行为。**

- **开板**：`open({ key, keepFinished? })`。键 1–200 字；同一个键回同一张板，并发开同一个键也只长一张；`keepFinished` 只在第一次开时生效。键或 `keepFinished` 越界报 `TASKBOARD_PROPOSAL_INVALID`。
- **加步骤**：`add({ ref, expectedVersion, nodes, scope?, limits? })`，整组成功或整组为零。拒绝：空组、组内重名、和板上重名、悬空依赖、悬空父步骤、依赖成环、父子成环、超预算、缺失败策略、只给一半的 `from`（以上 `TASKBOARD_PROPOSAL_INVALID`）；已经成功的步骤底下加步骤（`TASKBOARD_CONFLICT`）。
- **父步骤**：底下还有没结束的步骤、或底下有失败的步骤时，父步骤报不成成功（`TASKBOARD_CONFLICT`）。取消一步（直接取消或失败连带取消），它底下没结束的步骤一起取消、各自换一代。重开、重试成功父步骤底下的孩子仍然允许（那是显式动作）。
- **开尝试**：依赖没满足（`not-started`）的步骤开不了尝试，报 `TASKBOARD_CONFLICT`，板不动。
- **App 报告人**：`report({ app: true })` 谁名下的步骤都报得上，进展上记 `app: true`。模型的板工具不带它。
- **板没有终态**：删 `TaskBoard.terminal`、`TASKBOARD_TERMINAL`。整张取消、步骤全收场之后照样收新的一组；续跑、重试照常。裁剪（`keepFinished`）对所有给了它的板生效。
- **零迁移**：没有 `key` 的旧板读回来时跳过。
- **续跑没起来**：续跑把那一步交回孩子之后起跑被拒（一次尝试都没开成），`abandonResume` 把它放回续跑之前的样子（状态、负责人、结束时刻），只多一代和一条进展。做成了的还是做成了，父步骤不被它挂住。那一步在这期间被改过（换了代或开过尝试）才交还派出方。

**删掉的东西**（不并存）：`admit`、`addNode`、`BoardProposal`、同键不同内容的指纹锁、常驻 / 计划之分、`TaskBoard.terminal`、`assignedTo` 返回里的 `standing`、`TASKBOARD_TERMINAL`、`board-plan` 的 `idempotencyKey`；计划器（`planGoals`、`planTasks`、`goalInputsFrom` 与它们的类型和上限，没有消费者）。

**四层（§3.7）。**

- 硬边界：整组成功或整组为零、CAS、父步骤规则、单一写主人、迟到写按代次拒绝。不可配。
- 插件：无新增槽。
- App 配置：`keepFinished`（每张板）、`config.orchestration.board` 上界（不变）。
- 终端用户：开哪张板、加哪些步骤，都由 App 的界面决定，SDK 只收结果。

**和后面几刀的关系。** `board-plan` 往点名的板上加，本来列在 T3；`admit` 在 T1 删除，这个工具不能再新长板，所以随 T1 一起改。`shareBoard` 留给 T4。孩子挂板顶层时的权威链留给 T3。

**验证。** `taskboard-open-add.test.ts`（每条拒绝断言码、说法和板不变），以及改过的板、协作、子任务、续跑测试；`board-shared.live.test.ts`、`taskboard-node.live.test.ts`、`registry-store.live.test.ts` 在真实 Node Host 上验键落盘和重开；`quality:ts` 全量。

Work 换包要改的见 [taskboard-one-board](./slimming-batch-113-work-swap/taskboard-one-board.md)。

## T2 主流程窄口 `RunBoard`

**调用方现在能做什么。** 不变：App 能做的事、模型的板工具、主流程的行为都和 T1 一样。变的是谁够得着什么：App 拿到的 `runtime.boards` 只剩 App 那一面，主流程的 13 个方法运行时就不在上面。

**调用链与写主人。** 板存储仍是唯一写主人（`orchestration/core/taskboard*.ts`）。装配根用 `createRunBoard` 建它，拿着的是主流程那一面 `RunBoard`（`TaskBoardStore` 再加 13 个方法）；`appBoards(run)` 收窄出一个只有 15 个方法的新对象，挂到 `runtime.boards`。主流程（composition 与编排模块里开跑、派子任务、续跑、等待、接续、停放、重启收账）只经 `RunBoard` 碰板；工具面同样经它（核位置要 `assertScope`）。

| 面 | 谁拿着 | 方法 |
|---|---|---|
| `TaskBoardStore` | App（`runtime.boards`） | `open`、`add`、`rewire`、`reassign`、`handOver`、`retry`、`cancelBoard`、`report`、`transition`、`get`、`assignedTo`、`refs`、`attemptOf`、`page`、`subscribe` |
| `RunBoard` | 装配根与主流程 | 上面 15 个，加 `hydrate`、`beginAttempt`、`bindAttempt`、`settleAttempt`、`reserveAttempt`、`armWait`、`settleWait`、`claimContinuation`、`releaseContinuation`、`beginContinuation`、`resume`、`abandonResume`、`assertScope` |

**顺带修的三处（统筹点名）。**

- **续跑记录用完就删。** 那一步开了尝试（续跑起来了）或被裁掉，记录就删。`abandonResume` 不再另查「这一代开过尝试没有」：开过尝试，记录已经不在。
- **同时开同一个新键只长一张，第一次落盘失败也一样。** 等着的开板在前一次结束后再看一遍：还有在开的就接着等，没有了才自己开；最后一次看和开始开板之间没有 `await`。
- **`keepFinished` 以第一次开为准。** 后来再开同一个键给别的值，回原来那张、不改、不报错（文档写明）。

**续跑交回之后、起跑之前进程没了：归 T5。** 续跑记录只在本进程，重启后那一步停在「交回了孩子、没有尝试」，会挂住父步骤。T5 每格单独一行时把这条记录随那一格落盘，重启时一次尝试都没开过的就放回去；T2 不另开一份落盘。（T5 已做，见下。）

**删掉的。** 公开的 `createTaskBoardStore`（没有消费者；App 的板只经 Runtime 拿，没有第二个入口）；`TaskBoardStore` 上的 13 个主流程方法；`abandonResume` 里「这一代开过尝试」的判断；干净包夹具 `taskboard-recovery-consumer.mjs`（它经公开入口伪造中断的尝试，这条路已经没有；同样的现场在 `attempt-recovery.live.test.ts` 里经主流程那一面造，断言原样）。

**四层（§3.7）。** 硬边界：主流程的方法不在 App 那一面（单一写主人）。插件、App 配置、终端用户：无新增。

**测试怎么够到主流程那一面。** 板存储的单元测试用 `createRunBoard`；起了 Runtime 的测试要造「跑到一半进程没了」这类现场，用 `runBoardOf(runtime)`（`composition/core/runtime-handle.ts`，和装配根拿着的是同一个对象，不从任何包入口导出）。

**验证。** `taskboard-open-add.test.ts`：`runtime.boards` 的键正好是那 15 个、13 个都不在；同键三次并发开、第一次落盘失败只长一张。其余测试只改了怎么拿到板，断言不动。

Work 换包要改的见 [taskboard-run-board](./slimming-batch-113-work-swap/taskboard-run-board.md)。

## T3a 绑定分级与工具

**调用方现在能做什么。** App 开跑可以只把这一跑绑在一张板上、不给步骤（`collaboration: { board }`）。这一跑开跑时不开尝试，跑中途用 `board-open` 接一步来持：接板上一步现成的、轮到它的，或开一步新的给自己。同一时刻持一步，报完再接下一步。子步骤失败之后，持着上面那一步的跑（或 App）把它放下（`abandon`），上面那一步就报得成成功。

**调用链与写主人。** 写主人仍是板存储（`orchestration/core/taskboard*.ts`）。

- 开跑：`startAgentRun({ collaboration })` → `freezeCollaboration`（`node` 可省）→ `checkCollaboration`（只绑板时只核板在）→ 给了 `node` 才 `openCollaborationAttempt` → `bindCollaborationRun`。
- 接一步：`board-open` → 工具面 `TaskBoardSurface.open` → 装配根里这一跑的 `openStep`（`agent-run-tool-runner.ts`：这一跑派出的孩子还在跑就拒）→ 编排的 `takeUpStep`（`run-collaboration.ts`）→ `RunBoard`：先收掉手上那一步的尝试，再 `add`（新的一步）→ `beginAttempt` → `bindAttempt({ start: true })`。之后 `runCells.collaboration` 换成新的那一步：等待、接续、归属、跑完收尝试都从这一处取，跟着换过去。接续登记先 `leave` 旧的、再 `enter` 新的。
- 放下：`board-revise change: "abandon"` → 工具面 `abandon`（要持着这张板上的一步）→ `RunBoard.abandon({ scope })`。App：`runtime.boards.abandon({ app: true })`。

**行为。**

- **绑定两级。** 只给 `board`：绑在板上、不持步骤、不开尝试。给了 `node`：和原来一样开尝试、持这一步。
- **一跑同一时刻持一步。** 板存储的 Run → 尝试索引原来一个 Run 只许一次尝试；现在是「同一时刻一次」：上一次尝试还活着（`dispatching` / `running`）或结果未知待对账（`needs-reconciliation`）时开别处的报 `TASKBOARD_CONFLICT`，收场之后接得了下一步，`attemptOf(run)` 回最新那次。这就是「这一跑绑在哪、最后持哪一步」的记录：App 按 Run 用 `attemptOf` 查得到。
- **工具分两级。** 绑在板上就列出来：`board-open`、`board-plan`、`board-revise`、`board-report`、`board-wait`、`dispatch-subagent`、`session-send`、`session-inject`。其中后五样要持着一步，没持时直调报 `TASKBOARD_NOT_BOUND`（说「没持步骤」）。没绑板的跑里这些都不列，直调报 `TASKBOARD_NOT_BOUND`。`board-read` 谁都能读。
- **`board-open`。** 二选一：`node`（板上一步现成的，轮到它、归自己或没人），或 `id` + `title` + `onFailure`（可选 `dependsOn`、`parent`、`version`）开一步新的，负责人是这个会话。拒绝：手上那一步还没结束（`TASKBOARD_CONFLICT`）；这一跑派出的孩子还在跑（`TASKBOARD_CONFLICT`，孩子的步骤在手上那一步底下）；另一次 `board-open` 还在进行（`TASKBOARD_CONFLICT`）；两种都给（`TOOL_ARGUMENTS_INVALID`）；新的一步依赖没都成功（`TASKBOARD_CONFLICT`，一步都不写）；编号重了、版本旧（板存储的码）；现成的那一步没就绪、写着别人（同开跑的核对）。新加的一步开不了尝试就取消它，开了尝试没绑上就把尝试收成 `refused`。
- **`board-report` 报持着的那一步，或它直接底下交回自己的一步。** 持着 P 的跑能报 P 直接底下、负责人是本会话、此刻没有活着（`dispatching` / `running`）或待对账尝试的步骤——孩子没做完交回来的那一步，父亲自己接着做完，或再派一次。和「放下」同一条范围规则，由板存储判（`report` 带 `scope` 时）。孙步骤、别人名下或没定负责人的、有尝试在跑的报 `TASKBOARD_NOT_ASSIGNED`；别的板报 `TASKBOARD_NOT_ASSIGNED`；没持报 `TASKBOARD_NOT_BOUND`。
- **开场一行。** 绑在板上的顶层跑，动态区一行写板和持着的那一步（`Task board "<id>"; you hold step "<node>".` 或 `you hold no step.`），只有编号。孩子仍用派出时那段说明（T3b 起孩子也有这一行）。
- **`board-read` 显示父步骤**（`under <parent>`）和放下的标记（`[failed, put down]`）。
- **放下（`abandon`）。** 只对失败的步骤。它仍是 `failed`，记 `abandoned: { atMs, note, session? | app? }`（何时、为什么、谁）和一条进展，什么都不删；它上面那一步检查「底下有失败的」时不再算它。**只改这一条**：依赖它的步骤照它失败时的失败策略原样留着，不因放下变成可开工。重试（`retry`）或续跑重开清掉标记；续跑一次没开成放回去时标记跟着回来。
  - 谁能放下：App（`app: true`），任何一步；或持着它**直接**上面那一步的那一跑（`scope`）。孙步骤失败，由持着它父步骤的一方放下，或那个父步骤自己报失败、再由上面一层放下它。顶层的步骤上面没有步骤，模型那条路放不下，只有 App 能放。
  - 拒绝：`app` 与 `scope` 都没给或都给（`TASKBOARD_PROPOSAL_INVALID`）、没有这一步（`TASKBOARD_NOT_FOUND`）、不是失败的或已经放下（`TASKBOARD_CONFLICT`）、版本旧（`TASKBOARD_CONFLICT`）、不在持着的那一步直接底下（`TASKBOARD_NOT_ASSIGNED`，包括子任务那一跑想放下别人的步骤）、持着的那一步换了手（`TASKBOARD_STALE_GENERATION`）。
  - 看得见：`board-read` 一页里写 `[failed, put down]`，点名读那一步多一行「谁、何时、为什么」；App 读 `runtime.boards.get` 拿到同一个 `abandoned`。
  - 子步骤失败后的三条路，写在上面那一步报成功被拒的说明和 `board-revise` 的工具说明里：App 重试它；自己把活做完后放下它；或把自己这一步也报失败。

**四层（§3.7）。** 硬边界：一跑同一时刻持一步（单一写主人：同一个 Run 不会同时是两步的执行者）；放下只能由 App 或持着上面那一步的跑来做。App 配置：开跑给不给 `node`。插件、终端用户：无新增。

**删掉的。** 板存储里「一个 Run 只许一次尝试」的判断（换成「同一时刻一次」）；`checkCollaboration` / `freezeCollaboration` 里「必须有 `node`」那一支。

**没做的（归 T3b，已在下一节做完）。** 孩子挂板顶层、权威根换起点、孩子在自己那一步底下拆步骤、删 `DISPATCHER_ONLY_TOOLS`。T3a 里孩子拿不到 `board-open`（和 `board-plan` / `board-revise` 一样留在派出者手里），孩子持的就是派给它的那一步；开场一行只给顶层跑；`dispatch-subagent` 要持着一步。

**验证。** `taskboard-abandon.test.ts`（放下的每一种拒绝、上面那一步报得成成功、重试清标记、续跑放回带回标记）；`taskboard-generation.test.ts`（同一个 Run 同一时刻一次尝试）；`board-tools.test.ts`（只绑板、`board-open` 开新的与接现成的、`board-open` 的每一种拒绝、工具放下）；`agent-collaboration.test.ts`（两级工具、开场一行）；`subagent-dispatch.test.ts`（孩子还在跑时 `board-open` 被拒）。

Work 换包要改的见 [taskboard-binding-tiers](./slimming-batch-113-work-swap/taskboard-binding-tiers.md)。

## T3b 孩子上板与权威根

**在长期方案里的位置。** 任务板的终态是：一种板、一个写主人（板存储，主流程经 `RunBoard`、App 经 `runtime.boards`），一跑经绑定（板，可选持一步）碰板，模型只经板工具改板。T3b 收的是「子任务怎样上板、谁的权威算数」这一段：

- 入口：模型的 `dispatch-subagent` 与板工具（经工具面 `TaskBoardSurface`）；App 的 `startAgentRun({ collaboration })` 与 `collaborationHost.admitDispatch`。
- 谁持有事实：步骤、尝试、代次在板存储；一跑绑哪张板在开始配方（`frozen.collaboration`）；孩子的权威（板、步骤、代次、`fromBoard`）在子任务登记表。
- 删掉的路：孩子的板工具在角色 / 名单收窄之外再过一道「派出者专用」的扣留（`DISPATCHER_ONLY_TOOLS`）；「派子任务必须持着一步」那一支；开场一行「只给顶层跑」那一支。
- 唯一留下的路：孩子的工具一个来路（父亲 ∩ 请求 ∩ 角色）；孩子改板的地板一处（工具面 `within(reach)`）；孩子的步骤由一处定（`SubagentPlacement.planStep`，按这一跑持没持步骤分两种）；孩子的权威由一处核到根（`assertSubagentAuthority`）。没有过渡开关，换包时就是这个形状。

**调用方现在能做什么。** 只绑板、没持步骤的跑也能派子任务：孩子的步骤开在板顶层（新的一步，或点名一步顶层就绪、归自己或没人的）。子任务和别的工具一样承接父亲的 `board-plan` / `board-revise` / `board-open`（名单、档案照常收窄），在派给它的那一步底下拆步骤、接自己拆出来的步骤；出了那一步一律被拒。子任务开跑时也收到开场一行（绑哪张板、持哪一步）。

**调用链与写主人。** 写主人仍是板存储。

- 派出：`dispatch-subagent` → 执行体只核「绑在板上」（`requireBoard`，不再要持着一步）→ `SubagentPlacement.planStep`：持着一步照旧（新步骤在它底下、点名的在它子树里）；没持时板取自开始配方 `frozen.collaboration.board`，新步骤的编号就是子键、没有 `parent`，点名的必须在顶层（否则 `TASKBOARD_NOT_ASSIGNED`）。`giveStep` 的写入这时不带 `scope`（没持步骤就没有位置可核）。App 复核（`admitDispatch`）收到的 `parent` 没有 `node`。孩子没做完，那一步交还派出的会话（顶层没有上面那一步可问）。
- 孩子的地板：装配根给子任务那一跑的工具面一个 `reach`（开始配方里派给它的那一步）；工具面的 `plan` / `add` / `rewire` / `reassign` / `handOver` / `abandon` / `open` 先核：新加的步骤要落在那一步底下（同一批里的新步骤可以互相挂），改、接、放下的步骤要在那一步底下，否则 `TASKBOARD_NOT_ASSIGNED`，一笔不写。`report` 不另加：板存储的范围（持着的那一步或它直接底下交回本会话的一步）已经在那一步之内。顶层跑不给 `reach`，规则照 T3a。
- 开场一行：`start-agent-run.ts` 不再按 `lineageDepth > 0` 排除子任务。

**权威链（单独审）。** 子任务的权威（`SubagentAuthority`：板、步骤、代次）在每次续跑、发信、转向、App 继续时由 `assertSubagentAuthority` 从孩子往上核到根：

1. 每一层核自己那一步：板在、那一步的代次没变（`assertScope`）、负责人还是这个孩子或它的派出会话。
2. 往上找派出它的孩子（按会话与 Run），找到就核那一层。
3. 到了顶层派出者：
   - 派出时持着一步：根是那一跑的尝试（`attemptOf(parentRun)` + `assertScope`），和原来一样。
   - **派出时没持步骤（新）**：权威上记 `fromBoard: true`，根就是那张板——第 1 步已经核过板在、孩子那一步没换手，不再找父那一跑的尝试（它没有，之后接了别的步骤也不相干）。
   - 没有 `fromBoard`、父那一跑又没有尝试：`TASKBOARD_NOT_BOUND`，和原来一样。
4. 迟到结果不改写换代尝试这条底线不变：按格的代次守（第 1 步）。

`fromBoard` 随登记表落盘（`authority` 原样存取），重启后照样认。

**行为。**

- **`dispatch-subagent` 只要绑板。** 持步骤的工具剩四样：`board-report`、`board-wait`、`session-send`、`session-inject`。`yield` 仍只给持着一步的顶层跑（等待要挂在一步上）。
- **孩子的板工具和别的工具一个来路。** 删 `DISPATCHER_ONLY_TOOLS`：孩子承接父亲这一跑授权的 `board-plan` / `board-revise` / `board-open`，派出名单和档案照常收窄；名单里没有它们，孩子仍有随步骤给的 `board-read` / `board-report`。给不给由 App 的角色工具集决定，SDK 只守地板。
- **`board-open` 的 `effectKind` 核过，仍是 `read`。** 按用户裁决 `T-02`（[工具闭集](../product/requirements/modules/tool/system.md)）：板工具只改这台 Runtime 自己的协作状态，不碰盘外、不出网，所以标 `read`、不造 Effect、不弹审批；谁能改板由 App 的权限层判断。`board-open` 和 `board-plan` / `board-revise` / `board-report` / `board-wait` 一样，分叉的排除名单对五样一视同仁（「标了 `read` 却会改状态」），不是只给它补的洞。只把它改成 `local_write` 会让 `ask-all` 档位下它弹审批，违背 `T-02`；要改得五样一起改、先改裁决。
- **子任务开场也有那一行**：`Task board "<id>"; you hold step "<node>".`，后面才是派出时那段步骤说明。

**设计取舍（不是防写坏，是产品选择）。** 下面三条是 T3a 定的，照实列出：

- 手上那一步没结束不许接下一步（`board-open` 报 `TASKBOARD_CONFLICT`）：一跑同一时刻只是一步的执行者，进展、等待、接续都挂在那一步上。
- 新步骤的依赖没都成功就拒（一步都不写）：`board-open` 接上就开跑，依赖没成的步骤开跑等于跳过依赖。
- 这一跑派出的孩子还在跑就拒 `board-open`：孩子的权威根是这一跑持着的那一步，换步骤会让孩子的权威核不过。

**四层（§3.7）。** 硬边界：子任务只在派给它的那一步底下加、改、接、放下步骤；权威链核到根。App 配置：孩子拿不拿板工具由角色工具集和派出名单定；`maxDepth` 管能不能再往下派（默认 3，不变）。插件、终端用户：无新增。

**删掉的。** `DISPATCHER_ONLY_TOOLS`；开场一行的 `lineageDepth > 0` 排除；`SubagentPlacement.planStep` 里「没持步骤就 `TASKBOARD_NOT_BOUND`」那一支（改成没绑板才报）。

**没做的。** `takeUpStep` 与派子任务的两笔写并进 T4 的一笔写；跨板到 T4。

**验证。** `taskboard-child-steps.test.ts`：只绑板的跑派子任务（点名非顶层被拒、新步骤在顶层、App 复核看不到 `node`、权威带 `fromBoard`、孩子收到开场一行）；孩子在自己那一步底下拆两层、出了那一步的六种写法（顶层加、挂到别人底下、改依赖、`board-revise` 加、`board-open` 接、`board-open` 开顶层）一律 `TASKBOARD_NOT_ASSIGNED`、板上不留；权威根：从板派出的没有尝试也核得过、换手后 `TASKBOARD_STALE_GENERATION` / `TASKBOARD_NOT_ASSIGNED`、没有 `fromBoard` 仍 `TASKBOARD_NOT_BOUND`。去掉 `reach` 接线、去掉 `fromBoard` 那一支都会让用例变红。`subagent-inherit.test.ts`：分叉拿不到改状态的工具（含 `board-open`）；普通孩子承接三件板工具、点名只收窄。`agent-collaboration.test.ts`：没持步骤时 `dispatch-subagent` 进执行体。`subagent-node.live.test.ts`：孩子的第一条系统消息是开场一行。

Work 换包要改的见 [taskboard-child-steps](./slimming-batch-113-work-swap/taskboard-child-steps.md)。

## T5 每格单独存

**调用方现在能做什么。** App 多了一个 `runtime.boards.remove(ref)`：删掉一张没人在干的板和它落盘的每一行，键空出来。别的行为不变，变的是板怎样落盘：一张几百步的板改一步只写板头和那一步。

**调用链与写主人。** 板存储仍是唯一写主人。改动的路：`RunBoard` / `TaskBoardStore` 的方法 → `BoardRepository.save`（`prune` 裁掉的格 → `stamp` 得出动到的格 → `persist` 一批写 → 换进内存）→ `BoardRowStore.putBatch`（装配根给的 `createRegistryStore({ kind: "taskboards" })`，即 Host 存储的 `commitBatch`）。删板：`remove` → 同一条板内排队 → `assertRemovable` → `purge` 板头 → 内存删掉、发 `board-removed` → 逐格 `purge`。重启：`hydrate` 读板头和格 → …… → `recoverAttempts` 收完尝试之后 `restoreUnstartedResumes` → `boards.unstartedResumes()` 列出没起跑的续跑记录 → 每条走 `abandonResume`，再把孩子在登记表里的权威记到新的一代（和在线时续跑起跑被拒走的同一条路）。不改 Host、不改 Rust。

**落盘格式。**

| 行 | 行号 | 内容 |
|---|---|---|
| 板头 `{ kind: "board" }` | 板 id | 键、`keepFinished`、格号按板上顺序（`cells`）、下一个格号（`nextCell`） |
| 一格 `{ kind: "cell" }` | `板 id.格号` | 那一步（`TaskNode`）、它的执行记录（`runs`）、续跑记录（`resumed`） |

- 行号不用步骤 id：步骤 id 不一定是存储认得的安全字符。格号在板内只增不复用，所以裁掉的格留下的墓碑不会被后来的格撞上。
- 一次改动写板头和 `stamp` 认出来的格（草稿和原样逐格比身份：步骤、它的执行记录、续跑记录任一换了对象就算动过），`putBatch` 一批全成或全不成；每行带上次落盘回来的存储版本（新行为 0），对不上整批不写。
- 裁掉的格在这批写成之后逐行 `purge`；删不掉的（进程没了、存储报错）不影响这次改动，下次读回时板头没列它，就删掉。
- 读回只认板头：列着的格盘上没有（或对不上这张板、这个格号）这张板不读回、不补一格空的，它的行原样留在盘上，记一条 `stored-row-skipped`（哪张板、缺哪一格），别的板照常读回，Runtime 照常起来（113-7 R4-10 的口径）；它的键空着，再开是一张新板；旧的整板一行格式（没有 `kind`）不认、不迁移，读回时连同板头没认领的格一起删掉（删不掉留到下次）。
- 存储形状版本从 1 升到 2。

**删板 `remove(ref)` 的拒绝。** 按规范原文「板上还有在跑的就拒」（2026-12-01 统筹裁定，收窄了第一版）：报 `TASKBOARD_CONFLICT`、板一个字节不动，说法点名是哪几步。

| 情形 | 为什么拒 | 出路 |
|---|---|---|
| 有 `dispatching` / `running` 的尝试 | 那一跑还在，它的收场会写一张不在的板 | 等它收场 |
| 有步骤结果未知、等人裁定（步骤状态 `needs-reconciliation`） | 裁定要回写这一步 | 裁定（把那一步挪到 `ready` / `failed` / `cancelled`） |
| 有步骤挂着等待（`wait`）或接续已被认领（`claimed`） | 等待落定、接续起跑都要回写这一步 | 等待了结、接续交回 |

不拦的：没做完但没在跑的步骤（删板就是不要它们了，不必先 `cancelBoard`）；只等着被认领的接续（`eligible`，板删了，推它的那次读不到步骤就停）。待对账按**步骤的状态**看、不按尝试看：尝试一旦记成 `needs-reconciliation` 就不再变，按尝试看的话，裁定过的板也永远删不掉。每条拒绝都有出路，所以不存在删不掉的板。已经没有的板（含删过的）照样成功、什么都不做：删是要「这张板不在了」，第二次删时它确实不在。模型的板工具不删板。

**续跑交回之后、起跑之前重启。** 续跑记录（`ResumedFrom`）跟着那一格落盘；开尝试、换代、裁掉时随那一格一起删。重启放回放在 `attempt-recovery.ts`（`restoreUnstartedResumes`），不放在 `hydrate`：放回要换代、留一条进展，并把孩子在子任务登记表里的权威记到新的一代——这是两个写主人（板、登记表）的事，`hydrate` 只读回板、不该去写别人的表；而 `recoverAttempts` 本来就是重启时收尝试、动登记表的那一处，在它收完尝试之后做，和在线时起跑被拒走的是同一个 `abandonResume`。放回失败记一条 `collaboration-attempt-failed`，不挡启动。

**App 那一面的名单收成一份。** 原来 `appFace()` 把 App 那一面的方法列了一遍拼进 `createRunBoard`，`appBoards()` 又逐个列了一遍挑出来，加一个方法要改两处；现在只有 `taskboard.ts` 里的 `APP_FACE`（合入 T3a 之后 17 个，`satisfies` 到 `TaskBoardStore` 的键），`appBoards` 按它挑，`createRunBoard` 直接返回一个对象。

**`runBoardOf` 还剩的地方。** T5 之后能经真实落盘造出来的现场只有「旧格式的板」一处（`taskboard-node.live.test.ts`，已改成直接写旧格式的行再重开）。其余 31 处（按行数）在 11 个测试文件里，都造的是真实流程里一笔走完、测试要它停在半路或被别人占着的现场，落盘格式改不了这一点：

- 半路断了的一笔（开了尝试没绑 Run、武装了等待没落定、认领了接续没起跑、Run 断在尝试里）：`attempt-recovery.live`、`run-recovery.live`、`ask-user-parked-restart.live`、`taskboard-node.live`（尝试字段落盘重开、开尝试撞上冲突）、`agent-collaboration`（开了尝试没绑 Run）、`app-wait-ends-step.live`（板和等待之间断了）、`taskboard-waits-run`、`taskboard-continuations`（重启时的接续）。
- 这一步正被别的会话占着：`agent-collaboration`（已认领）、`app-wait-ends-step.live`（有尝试在跑）。
- 并发与拦截主流程的一次写：`optional-root.live`（两次同时认领接续）、`subagent-writeback`（拦住 `handOver` 造竞态）、`agent-collaboration`（看工具那次 `add` 是不是在板的写里被拒）。
- 拼接续与等待的驱动：`session-wait-purge.live`。

所以 `runBoardOf` 留着，仍只给测试用、不从任何包入口导出。

**删掉的。** `BoardRowStore.put` 与整板一行的 `StoredBoard`（换成 `StoredBoardRow` = 板头 | 一格）；`appFace()` 和它那份名单；读回时「没有键的旧板跳过」（旧格式整个不认）；测试里手写的 `put` / `list` 假存储（统一用 `test/support/boards.ts` 的 `memoryRows`，按行 CAS、一批全成或全不成）。

**四层（§3.7）。** 硬边界：一批全成或全不成、每行 CAS、删板的三条拒绝（在跑的尝试、等人裁定的步骤、挂着的等待或已认领的接续）、续跑记录重启放回。插件、App 配置：无新增。终端用户：删哪张板由 App 的界面决定。

**验证。** `taskboard-open-add.test.ts`「每格单独一行（T5）」「删板（T5）」：只写板头和动到的格、裁掉的格删行且格号不复用、重开后同板同键同执行记录、旧格式不认、板头列着的格缺失时那张板不读回、行留着、别的板照常、同键再开是新板、没列的格读回时删掉、续跑记录落盘与清除；删板成功（事件、`NOT_FOUND`、行全删、再删一次照样成功、同键开出新板；没做完但没在跑的步骤照样删）与三条拒绝（码、说法、板不变、出路走通之后删得掉）。`attempt-recovery.live.test.ts` RECOVER-03：子进程在续跑交回之后、起跑之前被强杀（存储写入此刻冻住），重开后那一步回到续跑之前、多一代一条进展，登记表的权威跟到新的一代，再重开不再动。`registry-store.live.test.ts`：真实 Node Host 上板头一行加每格一行，删板之后一行不留。`taskboard-node.live.test.ts`：真实 Node Host 上旧格式的行读回时删掉；一张板缺了格行时 Runtime 照常起来、好板读回、坏板的行留在盘上、记一条 `stored-row-skipped`、同键再开是新板，再重开结果不变。

Work 换包要改的见 [taskboard-cell-rows](./slimming-batch-113-work-swap/taskboard-cell-rows.md)。

## T4 跨板与一笔写

**在长期方案里的位置。** 任务板的终态是：一种板、一个写主人（板存储，主流程经 `RunBoard`、App 经 `runtime.boards`），一跑经绑定（板，可选持一步）碰板，模型只经板工具改板。T4 收两段：「模型这一侧能碰哪张板、会话之间凭板够不够得着」，和「一步放上板与它的尝试是不是一回事」。

- 入口：App 的 `createRuntime({ boardAccess })`；模型的 `board-*` 工具、`dispatch-subagent`、`board-wait`、`session-send`。
- 谁持有事实：哪些板同属一处、谁能读写，只在 App（规则口）；步骤、尝试、代次、`from` 在板存储。
- 删掉的路：`shareBoard` 这条隐式互通（同在一张板上持步骤就互通）；`board-wait` 「别的板上的步骤只认自己树里的持有人」；`takeUpStep` 先 `add` 再开尝试的两笔写；派子任务先 `add` / `handOver` 再开尝试的两笔写；`board-open` 新步骤在板存储之外另核一遍依赖。
- 唯一留下的路：模型碰板的每一条路先问同一个规则（工具面 `taskBoardSurface`、`SubagentPlacement.planStep`、`WaitSources.readsBoard`、`boardsReach`）；一步连同尝试放上板只有一处（`beginAttempt` 的 `add` / `take`，经 `openCollaborationAttempt` 的 `placing`）。没有过渡开关，换包时就是这个形状。

**调用方现在能做什么。** App 给一个规则口 `boardAccess(who, board, "read" | "write") => boolean`，说模型这一侧谁能读、改哪张板；不给就是这台 Runtime 的每一张板都可读可写。模型用 `board-plan` 点名另一张板就是跨板交办：加上的步骤记下从哪一步来（`from`），负责人可以写会话；发起方可以 `board-wait` 等它。会话之间够不够得着改成按规则说。派子任务与 `board-open` 放下的步骤和开尝试是同一次写入。

**规则口。**

- 形状：`(who: { session, character? }, board: string, action: "read" | "write") => boolean`，同步（它在改图那一个同步段里问，问完紧接着写）。抛错按不许算，说法里不带规则抛出的话。
- SDK 不内置任何判断（不认识项目、账号、对话；AGENTS §3.5.1 不干涉原则）。
- 问它的只有模型那一侧：
  - 板工具：`board-read` 问 `read`；`board-plan` / `board-revise`（加、改依赖、改负责人、放下）/ `board-open` / `board-report` / 交接换手问 `write`。都在工具面 `taskBoardSurface` 一处问，子任务的地板（`within(reach)`）在它前面。
  - 派子任务：`SubagentPlacement.planStep` 对这一跑绑的板问 `write`，在开孩子会话之前。
  - `board-wait` 等一步：对那一步的板问 `read`（`WaitSources.readsBoard`）。
  - 会话之间够不够得着（寄信、注入、归档、分叉、等信、投递箱的 `admitScope`）：`boardsReach`，见下。
- 不许：`TASKBOARD_ACCESS_DENIED`（新码，和「这一步不归你」的 `TASKBOARD_NOT_ASSIGNED` 分开），零写入；寄信是 `DELIVERY_SCOPE_REFUSED`、零入队。
- **App 自己调 `runtime.boards`（含 `remove` 删板）不问它**：App 是受信的调用方，读写规则管不到宿主 / App 删板、加步、取消。
- 规则只收窄，换不掉板自己的规矩：只有负责人报进展、代次、报告人由 Runtime 填、子任务只在自己那一步底下改。

**会话之间凭板够得着（取代 `shareBoard`）。** 同一棵会话树照旧互通；不在一棵树里时，`boardsReach(a, b)`：`a` 许改 `b` 持步骤的某一张板，`b` 也许改 `a` 持步骤的某一张板。不给规则时就是「双方各在某张板上持有步骤」——原来要求同一张板，现在同一作用域（这台 Runtime）默认有权；要隔开的由 App 的规则说。一步不持、又不在一棵树里的仍够不着。

**交接只在同一张板上。** `handoff` 交的是步骤的负责人；一步跨板换负责人就等于把它搬到另一张板，没有好的语义。所以交接要求两条会话在同一张板上持有步骤、规则许两边都改这张板（投递箱一侧；信带了位置就是位置上那张板），模型那一侧还要求收件会话在这一跑绑的板上持有步骤（位置派生）；跨板交办用 `board-plan`，被拒的说法指向它。

**跨板交办。** `board-plan` 点名的板不是这一跑绑的那张时：

- 加上的每一步带 `from = { board: 绑的板, node: 持着的那一步 }`（这一跑没持步骤就不带）。由工具面从受信的绑定填，模型给不了。只是指向，不授权，指向的那一步以后不在也没关系。
- 节点可以写 `session`（会话负责人，和 `assignee` 角色二选一，都给报 `TOOL_ARGUMENTS_INVALID`）。
- **点名的负责人要接得住**（工具面 `owners`，`board-plan` / `board-revise` 加步与改负责人 / 交接换手同一处）：会话得在这台 Runtime 里（`TASKBOARD_PROPOSAL_INVALID`），规则得许**它**改那张板（`TASKBOARD_ACCESS_DENIED`，负责人要在那儿报进展，规则不许它改的板上的一步它永远报不了）；角色得登记过（`CHARACTER_NOT_FOUND`）。一组里有一个不行整组零写入。
- **不给规则时**，模型能把一步交给这台 Runtime 里任何一条真有的会话，从此经板与它互相够得着。这是有意的：不给规则就是整台 Runtime 一个作用域（AGENTS §3.5.1 同作用域默认有权），SDK 不认识项目、对话，替 App 猜一道墙只会误拦；要隔开的 App 给 `boardAccess`，被点名的负责人改不了那张板，这一步就放不上、也就够不着。
- 写入不带位置（别的板上没有这一跑的那一步），但先在同一个同步段里核这一跑在自己板上的代次（原来就有）。
- App 侧照旧用 `runtime.boards.add({ nodes: [{ …, from }] })`。

**跨板等待。** `board-wait` 等一步算**读**（等待记在等待账上，不改板）：规则不许改、许读的板上照样挂得上，自己绑的板也一样。`node` 条件可以点名任何规则许读的板；删掉「别的板上的步骤只认自己会话树里的持有人」那一支。命令、请求、问题的等待照旧只认自己会话与派出链（它们不是板上的东西）。

**一笔写。** `beginAttempt` 多两个可选项，和开尝试在同一次写入里：

- `add`：这一步还不在板上，先按 `add` 的规则加上（`nodeId` 就是它的 id）。`board-open` 开新步骤、派子任务开新步骤走它。
- `take: { from, note }`：这一步写着 `from`，交给开尝试的会话（换代、进展里留一条交接）。派子任务点名一步走它。写着的已不是 `from` 就 `TASKBOARD_NOT_ASSIGNED`。
- 加不上（编号被占、依赖悬空、超上限）、加上了开不了（依赖没成功、别人在跑）、交不了，整次不落：板上不会留一步没人跑的。同一个开始键再来一次回原来那次（不当成编号被占）。
- 事件顺序：`node-added` 或 `handed-over`，再 `attempt`，同一个板版本。
- `board-open` 新步骤原来在板存储之外先核「依赖都成功了」，现在由开尝试那一步核（说法改成 `"<id>" still depends on …; it cannot start`）。
- 孩子权威的代次取自开出来的尝试（`cell.binding.generation`），不再由放步骤那一侧预算。
- 开了之后起不来（App 不放行、起跑失败）：照旧尝试记 `refused`，新步骤取消、点名的交还派出方。

**四层（§3.7）。** 硬边界：规则不许就零写入；规则只收窄；App 的调用不过规则；一步连同尝试一次写入。插件：无。App 配置：`boardAccess`（第 2 层实现注入，不是槽）。终端用户：谁能碰哪张板由 App 的界面与权限层定，SDK 只收规则的回答。

**删掉的。** `envelope-scope.ts` 的 `shareBoard`；`wait-observations.ts` 里别的板只认自己树里持有人那一支（`validate` 不再收 `board`）；`takeUpStep` 的依赖预检与先 `add` 的那一笔；`SubagentPlacement.giveStep` 里的 `add` 重试循环与 `passSteps` 交出（交还时的 `passSteps` 留着）；`giveStep` 返回的 `generation`；`validateAddition` 不再导出（并进 `insertSteps`，`add` 与 `beginAttempt` 共用）。

**没做的。** 无。T6（起步加速）独立合入，见下文。

**验证。** `taskboard-access.test.ts`：规则拒读、拒改、拒等、寄信够不着，零写入、零入队；跨板交办带 `from` 与会话负责人；交接跨板被拒；`assignee` 与 `session` 都给被拒；点名的会话不在、规则不许它改那张板，整组零写入（不给规则时也要会话在）；交接给规则不许改这张板的会话被拒、零入队；规则不许改、许读时 `board-wait` 照样挂得上，不许读就拒；App 的 `add` / `remove` 不问规则；规则不许改自己绑的板时 `board-open`（新的、现成的）、派子任务、`board-plan` 一律拒、零派出；规则抛错按不许算；板存储 `add` / `take` 一笔写（版本只加一、事件同版本、各种拒绝零写入、同键回原来那次）；一跑里 `board-open` 新步骤、派子任务新步骤与点名步骤，步骤和尝试落在同一个板版本。`background-waits.test.ts`：别的板上的步骤规则许就等得、不许就 `TASKBOARD_ACCESS_DENIED`。`agent-collaboration.test.ts`：App 那条路不给规则时别的板上持步骤的够得着、交接只在同一张板、一步不持的够不着。`board-tools.test.ts`：`board-open` 新步骤版本少一次写；依赖没成的说法。去掉规则判断、去掉 `from`、去掉负责人的存在与规则核对、去掉交接的规则核对都会让用例变红。

Work 换包要改的见 [taskboard-cross-board](./slimming-batch-113-work-swap/taskboard-cross-board.md)。

## T6 起步加速

**在长期方案里的位置。** 一次开跑、一次派子任务从入口到第一次模型请求，该落盘的只落一次、该排的队只排真要读的那条。T6 不加新概念、不改公开类型，只把三处「多写一笔」「多等一程」收掉。

- 入口不变：`startAgentRun`、`dispatch-subagent`（经 `subagentDispatcher`）、`Session.fork`。
- 谁持有事实不变：幂等账（`runtime/core/idempotency.ts`）、App 权限口的孩子身份表（`composition/core/runtime-permissions.ts`）、会话写队（`session/core/lifecycle.ts`）。「哪条会话是孩子」归会话树（`session/core`，孩子会话记录上的 `parent`）。
- 删掉的路：`agent-start` 先占位再写完成的两笔；派子任务等孩子身份落盘才起跑；不读父亲的分叉排父会话写队。
- 唯一留下的路：值现成的幂等记录一笔条件写（`recordIdempotent`，有回调要挡的命令照旧 `runIdempotent`）；孩子身份当场认、后台落盘、关机等它；分叉只在要读父亲已提交的账时排队。

**三处改动。**

1. **开跑解析一笔写成。** `runIdempotent` 的占位挡的是「同键并发进门的第二个回调」；开跑解析是现成的值，没有回调可挡，占位是白写。`recordIdempotent`：读一行；有记录就同指纹回放、不同指纹 `RUNTIME_IDEMPOTENCY_CONFLICT`；没有就按读到的版本一笔条件写成「完成」；撞 `STORAGE_CONFLICT`（另一笔同键先写进去）就重读一次，按回放或冲突走。永远不留 `pending`。
   - 从读键到写完成之间只有「读那一行 → 一笔条件写」。开跑解析在读键之前就算完了（读键之前只有解析配方，以及把要挂载的正文登成资源引用——这一步原来就在幂等记录之前，位置没动）；读键与写完成之间没有派发、没有写会话、没有出网；写完成之后才组上下文、打包、开跑。
   - 写坏了什么都不留，同键再来照常成功；旧版本留下的 `pending` 照旧要 App 放开。
   - 同键并发只写进一笔：同指纹的后到一方回放同一份、照常起跑，和先后重发一样（不再报 `STORAGE_RECONCILE_REQUIRED` / `STORAGE_CONFLICT`）；指纹不同的报 `RUNTIME_IDEMPOTENCY_CONFLICT`。这本账记的是解析，不是「只起一跑」；防重复起跑仍由 `SESSION_RUN_ACTIVE` 与派子任务自己的幂等负责。
2. **孩子身份不挡起跑。** `rememberChild` 同步定下身份、放进本进程的表就交回；落盘交给后台，进 `writing`；关机在封闭存储前（和 `subagentRegistry.flush()` 同一处）经 `flush()` 等它们写完——退订仍在原处同步做，不给关机多插一拍（多插一拍会让关机前已收到回应的出图漏过发布前那道拒）；写坏照旧记 `permission-record-failed`。崩在写完之前的，重启后按「说不出是谁」问人——和写坏是同一条现成的路。
   - 「哪条会话是孩子」改为只看会话树：分叉建孩子会话的那一笔里写下 `parent`（和 `pack` 同一笔，起跑前已 await，零额外写），重开时读回；`bind` 只从它判，原来看子任务登记表（`subagentRegistry.list()`）那一支删掉。登记表那一行是孩子起跑之后才写的（非 durable 的根本不落盘），拿它判，崩在「孩子已起跑、身份与登记行都没落盘」时，重启后在这条会话上再开跑会拿到 Runtime 级身份——失败后放宽。
   - 规则统一：有父亲、开跑没给 `identity`、也查不到记下的身份 → 问人。App 自己 `fork` 的会话同样有父亲，所以它们不带 `identity` 开跑由 Runtime 级身份改为问人（只会变严）；带 `identity` 开跑不受影响。不给 `fork` 开内部旁路（只给派出的孩子记父亲）：一个事实来源、一条路。
   - 旧数据：这一栏之前建的会话没有 `parent`，零迁移、不写兼容读取，按「没有父亲」处理——上面那种崩溃窗口里的旧孩子会话，重启后仍会拿 Runtime 级身份。换包时 Work 进行中的任务板与会话本就清空（A 线核），这类旧会话不会再开跑。
3. **不读父亲的分叉不排父会话写队。** `inheritance: "none"` 且不让引擎生成摘要时，`fork` 不进 `serialize`：先拿会话生命周期的快照（`capture`），读一次落盘状态（`refresh`），建孩子之前最后一刻快照还成立才建。清除与归档一开始就在生命周期上记一笔（`begin`，不等排到队），所以照样挡得住。

**四层（§3.7）。** 硬边界：同键只进一笔、指纹不同必冲突；清除中不分叉；有父亲的会话身份查不到就问人、不顶替。插件、App 配置、终端用户：无变化。

**删掉的。** `start-agent-run.ts` 里 `runIdempotent(…, async () => resolved)` 与按 `subagentRegistry.list()` 判孩子；`bind` 里 `children.has(session) ||` 那一支；`rememberChild` 里的 `await` 落盘；`Session.fork` 对不读父亲的分叉的 `serialize`。

**没做的。**
- 派出方开好的尝试在 `startAgentRun` 里再开一次（同一个开始键回放，不写，只多排一次板队）：要省得在开跑内部入参上加一个「派出方已开好的格」，那就成了开尝试的第二个入口，和「开尝试只有一处」冲突。不做。
- 起跑前其余几笔（孩子会话记录、开始记录、子任务关系行、板上的绑定）都是恢复要靠的，留着。

**验证。** `start-writes.test.ts`：`recordIdempotent` 只写一笔、回放、冲突、同指纹并发一写一回放、不同指纹并发一成一冲突、写坏不留；带开始键开跑幂等账只写一笔且一开始就是「完成」；孩子身份那一笔卡着时孩子照样起跑、按派生身份过权限口、跑完，关机等那一笔；身份写坏记 `permission-record-failed`、孩子照跑；父会话一笔写卡着时不继承的分叉照样分出、继承历史的照旧等；父会话清除中不继承的分叉也拒、什么都不建；派出的孩子身份与登记行都没落盘就断了，重启后在孩子会话上再开跑问人、不问 App；App 自己分叉的会话重启后不带身份开跑问人、带身份按它问 App，没有父亲的会话照旧按 Runtime 级身份问 App。`start-overrides.test.ts`：同键并发开跑解析只写一笔、两跑回放同一份，不同内容并发一成一冲突；写坏后 `absent`、同键重开成功、已完成的不能放；旧版留下的 `pending` 照旧要对账、放开后成功。把三处改回去（两笔写、等落盘、一律排队）、去掉撞车后的重读、去掉写前的读或去掉清除检查，都会让用例变红；判孩子改回看登记表、建孩子不写 `parent`、重开不读回 `parent`、分叉不传 `parent`，两条重启用例都变红。

Work 换包要看的见 [start-writes](./slimming-batch-113-work-swap/start-writes.md)。
