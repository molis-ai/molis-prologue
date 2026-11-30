# App 的等待了结它的步骤

状态：经 #37 合入（62431743，2026-10-17）；交接、改派、重来不清引用的缺口在后续 PR 补上，等统筹审合。Molis 先换到 24e69083（含 #37 与 #38）接入，本修正随下一次换包。负责人：Claude（Molis 采用线）。来源：Molis 个人助理的后台作业（[Prologue 采用需求](https://github.com/molis-ai/molis-work/blob/main/specs/prologue-adoption/spec.md) P4 助理一半 A3）。一项作业是 Work 板上的一个步骤，没有人跑它；App 用自己的只读检查器看作业状态，作业结束这一步就结束，什么都不接着做。

依据：[任务图统一协作合同](taskboard-collaboration.md)「等待」「接续」。现行合同里等待总带一条接续：等待满足后接续 `eligible`，没有活着的跑时驱动器把等待的话放进会话下一轮，`auto` 时请 App 起跑。一个没人要接着干的步骤只能留下一条永远 `eligible` 的接续，或由 App 事后撤掉它（撤之前有一段 `eligible` 的窗口，驱动器可能已经推过）。

改法：等待安排加一个可选的 `afterwards`。`"continue"`（默认）照旧；`"end-step"` 只给 App（`by: "app"`），模型自己的等待是为了接着干，拒绝（`WAIT_CONDITION_INVALID`）。

- **登记**：板上只写带 `ends` 的等待引用，不写接续。步骤要 `running`、代次对得上；已有等待（`WAIT_ALREADY_ARMED`）、有活着的尝试（`TASKBOARD_CONFLICT`）、接续还在路上（`eligible` / `claimed`，`TASKBOARD_CONTINUATION_CONFLICT`）都拒绝，图不动、不留等待。
- **落定**：`running` 的步骤跟着等待走——`satisfied` → `succeeded`；`failed` / `expired` → `failed`（`onFailure: "block"` 时 `blocked`）；`needs-reconciliation` → `needs-reconciliation`；`cancelled` 步骤不动、可以再登记。结束的时刻是等待落定的时刻。步骤已不在 `running`（人挡下了）就只清引用。登记时已经判定的，当场结束这一步（`already: true`）。
- **没有接续**：落定不发接续事件，驱动器没有东西可推，会话里不放话、不起跑；`autoContinue` 与 `onEarlyContinue` 对它没有意义，提前继续（`continueEarly`）拒绝。
- **没有跑**：挂着它的步骤上不开尝试（`beginAttempt` 拒绝，开跑路径同样拿到 `TASKBOARD_CONFLICT`）。
- **别的途径结束或换手**：步骤被报完、改成终态时引用跟着清掉；交接、改派、重来、取消（代次加一）也清掉它——#37 里这一步只清还在路上的接续，没有接续时引用留在新一代上，新接手的人开不了尝试，作业结束时步骤照样被结束。登记表下一次看时见步骤不再持有它，记 `cancelled`，迟到的检查结果不改图。
- **重开对账**：盘上的等待已落定而板还持有引用，按等待的终态结束这一步；盘上没有那个等待，只清引用。

公开面：`WaitArrangement.afterwards`（可选）、`TaskNode.wait.ends`（可选）、`TaskBoardStore.armWait` 的 `ends` 与 `settleWait` 的 `atMs`（可选）、`WaitBoard` 同两项。持久化形状不变：旧行没有这些键，读作现行的默认。没有新的配置、槽或依赖。允许路径：`packages/sdk/src/orchestration/core/waits.ts`、`taskboard.ts`、`packages/sdk/src/composition/core/assemble-orchestration.ts`、`assemble-recovery.ts`，对应测试、公开面快照和本文。

- **AWE-01**：真实 Node Host 与磁盘上，App 的等待跨重开保留；作业结束后步骤 `succeeded`，结束时刻等于等待落定时刻；没有接续、没有尝试，Work 自己的步骤不动，没有记账失败。
- **AWE-02**：作业失败 → 步骤 `failed`，`onFailure: "block"` → `blocked`；过期 → `failed`；检查被拒 → `needs-reconciliation`。
- **AWE-03**：取消后步骤照旧 `running`、可再登记；提前继续拒绝。
- **AWE-04**：模型的等待不能了结步骤；有活着尝试的步骤不能挂；挂着的步骤上 `beginAttempt` 与开跑都拒绝，不留尝试。
- **AWE-05**：登记时已判定，步骤当场结束。
- **AWE-06**：步骤被报成终态、或被交接（代次加一）后等待记 `cancelled`，迟到的结果不改图。
- **AWE-07**：重开时，已落定却还挂在板上的等待结束它的步骤；盘上没有的只清引用。

验证：`pnpm exec vitest run packages/sdk/test/app-wait-ends-step.live.test.ts packages/sdk/test/taskboard-waits.test.ts`；现行等待、外部检查、接续、协作与 App-tools 测试（113-7 `PS-08` 起 App-tools 模式已删，相应测试并入 `optional-root.live.test.ts`）；`pnpm exec tsc -p tsconfig.typecheck.json --noEmit`；`pnpm build`；SDK 全量（不跑操作真人桌面的 live 用例）。
