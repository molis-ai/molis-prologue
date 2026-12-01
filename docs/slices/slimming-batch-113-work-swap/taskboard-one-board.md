# 一种板（任务板重构 T1）

见 [任务板重构](../taskboard-refactor.md) T1。板不再分常驻板和计划板，也不再有终态。

## A. 必须改

1. **开板改用 `open` + `add`。** `runtime.boards.admit(proposal)` 删除。
   - 原来 `admit({ standing: { keepFinished }, nodes, idempotencyKey })`，改成先 `open({ key, keepFinished })`，再 `add({ ref, expectedVersion, nodes })`。
   - 原来不给 `idempotencyKey` 的，要自己给一个键（每张板一个）。
2. **`addNode({ ..., node })` 改成 `add({ ..., nodes: [node] })`。** 一次可以加一组，整组成功或整组为零。
3. **删除的导出与字段。**
   - 类型 `BoardProposal` 删除。
   - `TaskBoard.terminal` 删除，新增 `TaskBoard.key`。
   - `assignedTo(session)` 返回的每一项不再有 `standing`。
   - 计划器删除：`@prologue/sdk/experimental` 的 `planGoals`、`planTasks`、`goalInputsFrom`，`@prologue/sdk` 的 `DEFAULT_PLAN_LIMITS`、`GoalNodeProposal`、`GoalPlan`、`GoalTreeProposal`、`PlanLimits`。没有替代。
4. **删除的错误码。** `TASKBOARD_TERMINAL`。
5. **模型工具 `board-plan`。** 参数去掉 `idempotencyKey`，新增可选的 `board`、`version`。它不再新长一张板，而是往点名的板上加一组；不点名就加在这一跑绑的那张上。

## B. 行为变了

1. **板没有终态。** 整张取消、步骤全收场之后，照样能加步骤、重试、续跑。原来这些情况报 `TASKBOARD_TERMINAL`。
2. **同一个键不再比对内容。** `open` 同一个键回原来那张板，不看别的参数。同一组步骤再加一遍是重名拒绝（`TASKBOARD_PROPOSAL_INVALID`）。原来同键不同内容报 `TASKBOARD_CONFLICT`。
3. **父步骤等底下的步骤。**
   - 底下还有没结束的步骤、或底下有失败的步骤时，父步骤报不成 `succeeded`（`TASKBOARD_CONFLICT`）。
   - 已经成功的步骤底下不能再加步骤（`TASKBOARD_CONFLICT`）。
   - 取消一步时，它底下没结束的步骤一起取消、各自换一代。
4. **依赖没满足的步骤开不了尝试**（`beginAttempt` 报 `TASKBOARD_CONFLICT`）。
5. **加步骤会发事件。** 开板之后加的每一步都发 `node-added`，包括第一组。原来 `admit` 一次进图的那组不发。
6. **版本号多一版。** 开板是第 1 版，第一组步骤是第 2 版。按版本号写死的地方要改成读回来的版本。
7. **没有键的旧板读回来时跳过**（零迁移）。
8. **续跑起跑被拒，那一步回到续跑之前的样子**，不再交还派出方（见 [continuation-on-board](./continuation-on-board.md) B7）。

## C. 新增

- `runtime.boards.open({ key, keepFinished? })`、`runtime.boards.add({ ref, expectedVersion, nodes, scope?, limits? })`。
- 类型 `BoardOpening`、`StepPointer`；常量 `BOARD_KEY_CHARS`（200）。
- 步骤的来处 `NodeProposal.from` / `TaskNode.from`（`{ board, node }`），给别的板交过来的步骤用，原样记下。
- `report({ app: true })`：App 自己报进展，谁名下的步骤都报得上；进展上记 `app: true`。
- `TaskBoardStore.abandonResume({ ref, nodeId, generation, note, atMs, limits? })`：续跑没起来时把那一步放回去（主流程用；任务板重构 T2 收进主流程窄口）。

## D. 注意事项

- 父步骤要先等孩子都结束。原来先把父步骤报成功、再让孩子接着跑的流程要改顺序；父步骤要提前结束，报 `failed` 或 `cancelled`。
- 原来读 `TaskBoard.terminal` 判断收场的，改成看每一步是否到了终态，或看 `driveBoard` 返回的 `stoppedBecause`。
