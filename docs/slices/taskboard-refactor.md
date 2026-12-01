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
| T4 跨板 | `createRuntime({ boardAccess })`，跨板交办走 `board-plan` + `from`，删 `shareBoard` | T1、T3 |
| T5 每格单独存 | 板头一行加每格一行，新增 `boards.remove(ref)` | T1、T2 |
| T6 起步加速 | 幂等一笔写、分叉不排父写队、身份记录不挡起跑 | 无 |

合入顺序：#220 → T1 → T2 → T3 →（T4 ∥ T5）；T6 与重构无关，随时可插。T5 只依赖 T1、T2，所以 T2 合入之后 T5 就能和 T3 并行；T4 要等 T3。两个写手时：T2 之后一人做 T3 → T4，另一人做 T5。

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
