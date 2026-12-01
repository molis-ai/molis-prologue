# 任务板重构（T1–T6）

> 状态：进行中（2026-12-01 用户裁定：按这个方案做，不要特殊化，能力平台化，让整条 AI 执行链路更清楚）。每刀一个 PR，叠在前一刀合入后的 `main` 上。

## 要解决什么

板原来有两种：常驻板（`standing`）和计划板。计划板的步骤都收场或整张取消后变成终态，之后什么都加不上、续跑也被拒（`TASKBOARD_TERMINAL`）。同一个幂等键还会比对提案内容的指纹，换了内容就冲突。模型的 `board-plan` 每次都新长一张计划板。

这造成两套规则。App 和模型要先想清楚「这是哪种板」，而续跑、重试、追加在两种板上的结果不一样。

## 切法与顺序

| 刀 | 内容 | 依赖 |
|---|---|---|
| T1 板的核心 | 合成一种板，`open({ key })` 取代 `admit`，整组 `add`，父步骤规则，开尝试时拒依赖未满足，App 报告人，删 `TASKBOARD_TERMINAL` | #220 |
| T2 主流程窄口 `RunBoard` | 主流程碰板只经一个口；只给主流程用的方法从 `runtime.boards` 收走 | T1 |
| T3 绑定分级与工具 | `collaboration: { board, node? }`，工具分两级，新增 `board-open`，孩子挂板顶层时的权威链，一跑内换持有的格 | T2 |
| T4 跨板 | `createRuntime({ boardAccess })`，跨板交办走 `board-plan` + `from`，删 `shareBoard`；派子任务一笔写（加孩子那一步与开尝试同一次写入，从 T5 移来，可单开小 PR，换包前合入） | T1、T3 |
| T5 每格单独存 | 只到板的落盘：板头一行加每格一行（`putBatch` 一次提交），新增 `boards.remove(ref)`；续跑记录随那一格落盘、重启放回，带「交回之后、起跑之前重启」的测试（T2 留下）；`appFace` / `appBoards` 的 15 个名字收成一份。不碰 `subagent-placement` / `subagent-dispatch*` | T1、T2 |
| T6 起步加速 | 幂等一笔写、分叉不排父写队、身份记录不挡起跑 | 无 |

合入顺序：#220 → T1 → T2 → T3 →（T4 ∥ T5）；T6 与重构无关，随时可插。T5 只依赖 T1、T2，所以 T2 合入之后 T5 就能和 T3 并行；T4 要等 T3。两个写手：T2 之后一人做 T3 → T4（含派子任务一笔写），另一人做 T5（分支 `r5/t5-cell-rows`）。`taskboard-contract.ts`、`taskboard-graph.ts` 与文档两边都改：后合的一方合 `main` 解冲突，不 rebase、不强推。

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

**续跑交回之后、起跑之前进程没了：归 T5。** 续跑记录只在本进程，重启后那一步停在「交回了孩子、没有尝试」，会挂住父步骤。T5 每格单独一行时把这条记录随那一格落盘，重启时一次尝试都没开过的就放回去；T2 不另开一份落盘。

**删掉的。** 公开的 `createTaskBoardStore`（没有消费者；App 的板只经 Runtime 拿，没有第二个入口）；`TaskBoardStore` 上的 13 个主流程方法；`abandonResume` 里「这一代开过尝试」的判断；干净包夹具 `taskboard-recovery-consumer.mjs`（它经公开入口伪造中断的尝试，这条路已经没有；同样的现场在 `attempt-recovery.live.test.ts` 里经主流程那一面造，断言原样）。

**四层（§3.7）。** 硬边界：主流程的方法不在 App 那一面（单一写主人）。插件、App 配置、终端用户：无新增。

**测试怎么够到主流程那一面。** 板存储的单元测试用 `createRunBoard`；起了 Runtime 的测试要造「跑到一半进程没了」这类现场，用 `runBoardOf(runtime)`（`composition/core/runtime-handle.ts`，和装配根拿着的是同一个对象，不从任何包入口导出）。

**验证。** `taskboard-open-add.test.ts`：`runtime.boards` 的键正好是那 15 个、13 个都不在；同键三次并发开、第一次落盘失败只长一张。其余测试只改了怎么拿到板，断言不动。

Work 换包要改的见 [taskboard-run-board](./slimming-batch-113-work-swap/taskboard-run-board.md)。

