# 任务图 / 调度 / 协作松绑（113-7 `OM-O05`、`OM-O12`、`OM-O15`）

## A. 必须改

（无。没有删除或改名的导出、错误码，没有新增必填参数，已有类型只多了可选字段。）

## B. 行为变了

1. **任务图的上界读配置**：Runtime 自带的那块板（`runtime.boards`）建时拿到 `config.orchestration.board`，App 直接调 `admit` / `addNode` / `report` 等不带 `limits` 时也按它。原来 `addNode` 一律按写死的 200 个节点判，配置不起作用。
2. **一条说明（`report` / `handOver` / `retry` 的 `note`）超长截断，不再整次拒绝**：留前面那段、以 `…` 收尾，总长不超过 `maxReportChars`；顺带的状态转换照样落下。空串也收。`maxReportChars` 默认从 500 放宽到 4000。原来超长或空说明报 `TASKBOARD_PROPOSAL_INVALID`。
3. **重复列的依赖只算一条**：`admit`、`addNode`、`rewire` 的 `dependsOn` 去重后落盘，不再报 `TASKBOARD_PROPOSAL_INVALID`。读回的 `TaskNode.dependsOn` 没有重复。
4. **`retry` 收 `blocked`、`cancelled` 的节点**（原来只收 `failed`）：回到 `not-started`（依赖满足即 `ready`），代次加一，原来那一跑的迟到写被拒。结果未知（`needs-reconciliation`）、成功、没开工、在跑的仍报 `TASKBOARD_CONFLICT`。回到没开工的节点不再带上一次的 `endedAtMs`。
5. **`rewire` / `reassign` 收 `blocked`、`cancelled` 的节点**（原来只收 `not-started` / `ready`）。`rewire` 让它回到 `not-started` 重新算，代次加一；`reassign` 状态不动、代次加一（和原来一样）。在跑、在等、待核对、已成功或已失败的仍报 `TASKBOARD_CONFLICT`（`retry` 管失败的）。
6. **绑到没定负责人的节点上开跑，一步认领**：`startAgentRun({ collaboration })` 指向没有负责人的节点时不再报 `TASKBOARD_NOT_ASSIGNED`，开尝试那一次写入把节点交给这个会话（`assignee` 变成这个会话的引用，代次加一，进展里多一条 `handover: { from: undefined, to: 会话 }`、说明为空），订阅者先收到一条 `handed-over`。节点写着别人时仍报 `TASKBOARD_NOT_ASSIGNED`。开跑准入之后、开尝试之前节点被改派给别人（会话或角色）：开尝试时再核一遍负责人，`TASKBOARD_NOT_ASSIGNED`；改派排在开尝试的写前面还没落下，写入时按代次核，`TASKBOARD_STALE_GENERATION`。两种都零尝试、零绑定，节点不转 `running`（原来改派给另一个角色时会照样开尝试）。
7. **`collaboration` 多余的键不再拒**：只取 `board` 与 `node`，别的（含 `generation`）不看。原来报 `AGENT_START_INVALID`。
8. **绑 Run 与把节点带到 `running` 合成一次写入**：板版本少加一，事件顺序不变（`attempt` 后跟 `node-state`）。
9. **后台子代理多于等待条件上限时**（`config.waits.maxConditions`，默认 8），已经结束却没告诉父跑的子代理排在前面挂上，不再被还在跑的挤掉。
10. **`driveBoard` 改成并发池**：空出一个位子就补一个可开工节点，一个慢节点不再挡住别的。记结果只认派出的那一轮：同一代、还在 `running`、派出之后状态没动过；写是节点级的条件写，带着核的那一刻的版本（按节点判冲突）和代次。这期间节点被那一跑自己报成别的状态、被转去核对（`needs-reconciliation`）、卡住、换了代，或者同一代里已经起了新的一轮（`running → waiting → running`）——哪怕那次写还没落盘、排在前面——派出回来的结果都不写回，图上的就是结论，节点编号记进 `discarded`（原来会撞 `TASKBOARD_CONFLICT` 抛出，或把别人的结论改写掉，例如把待核对改成失败、把新一轮的节点写成失败）。只是同一步多了一条进展（状态没变）的，重读后带新版本再写；图一个字节没动又写不进去，照实抛 `TASKBOARD_CONFLICT`。派出那一步把节点标成 `running` 时撞上冲突（读与写之间被别人改过），重读再挑，不再整次抛错；同一步、图一个字节没动又撞上，照实抛 `TASKBOARD_CONFLICT`。叫停、撞上 `maxDispatches` 后不再派新的，已派出的跑完记回图上再返回。`maxDispatches` 按单个节点数（原来整批超出就一个都不派）。`cancelled` 每补一个节点之前问一次（原来每批之间）。

## C. 新增

- `BoardLimits.maxInputRefs?: number`：`origins` / `inputs` 的条数上限，默认 `MAX_BOARD_INPUT_REFS`（8，常量照旧导出）；`config.orchestration.board.maxInputRefs` 可改。超出仍整次拒绝。
- `createTaskBoardStore(newId, store?, limits?: Partial<BoardLimits>)`：这张表默认用的上界。
- `TaskBoardStore.addNode` / `rewire` / `reassign` 的可选 `limits`（和 `report` / `handOver` / `retry` 一样，盖过表上的）。
- `TaskBoardStore.beginAttempt({ claim?: true })`：没定负责人的节点在同一次写入里交给 `attempt.session`。
- `TaskBoardStore.bindAttempt({ start?: true })`：绑上的同时把节点带到 `running`；节点在开尝试后换了代报 `TASKBOARD_STALE_GENERATION`。
- `ScheduleRun.discarded?: readonly string[]`：派出去、结果没写回的节点编号（见 B10）；都写回了就没有这一栏。

## D. 注意事项

- 没做：`NodeProposal.onFailure` 给默认。要么把必填改成可选（改类型形状），要么只改模型工具的参数表（`tool/core/system.ts` 与 `agent/core/system-tools-collaboration.ts`，不在本刀范围）。见未做清单。
- 没做：`config.orchestration.schedule`。`driveBoard` 不由 Runtime 驱动，调用方每次传 `ScheduleLimits`；加一个没人读的配置项是死配置。
- `MAX_BOARD_INPUT_REFS` 仍是 8（只是默认值）；合同里「默认 32」没改，要改需另定。
- 模型工具 `board-report` 参数说明里关于超长的那句改成了「截断、以 … 收尾」。
- 截断不劈开代理对：截断点落在一个字的两半之间就往前退一位，说明可能比上限短一个字符。
