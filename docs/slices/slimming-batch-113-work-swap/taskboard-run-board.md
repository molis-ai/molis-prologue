# 主流程窄口（任务板重构 T2）

见 [任务板重构](../taskboard-refactor.md) T2。App 和主流程碰的是同一张板的两面：App 那一面是 `runtime.boards`，只给主流程用的方法不再在上面。

## A. 必须改

1. **`runtime.boards` 上这 13 个方法删除**，运行时就不在对象上（不只是类型上看不见）：
   `hydrate`、`beginAttempt`、`bindAttempt`、`settleAttempt`、`reserveAttempt`、`armWait`、`settleWait`、`claimContinuation`、`releaseContinuation`、`beginContinuation`、`resume`、`abandonResume`、`assertScope`。
   - 尝试、等待、接续、续跑和重启读回由 Runtime 自己的主流程做：开跑用 `startAgentRun({ collaboration })`，等待用 `runtime.waits`，接续经 `collaborationHost.startContinuation`，续跑用 `runtime.subagents.continue`。
   - 原来调 `assertScope` 核「这个位置还认不认」的，改成在要做的那次改动上带 `scope`（`add` / `report` / `transition` / `handOver` 都收），位置不对报 `TASKBOARD_STALE_GENERATION`、零写入。
2. **公开的 `createTaskBoardStore` 删除。** App 的板只经 Runtime 拿（`runtime.boards`）。它的参数类型 `BoardRowStore`、`StoredBoard` 随之不再从包入口够得着。T1 分片 C 节列的 `TaskBoardStore.abandonResume` 也随第 1 条不在 App 那一面。

## B. 行为变了

1. **同时开同一个新键、第一次落盘失败**：原来排在后面的几次可能各开一张；现在只长一张（失败的那次报错，后面的接着开同一张）。
2. **同一个键再开、给了不同的 `keepFinished`**：照旧回原来那张、不改、不报错；现在文档写明以第一次为准。

## C. 新增

无。

## D. 注意事项

- **换包前置：任务板重构 T4 必须在换包前合入。** T1 起 `board-plan` 能点名任何一张板，跨板交办的规则（`createRuntime({ boardAccess })`）到 T4 才有。只换到 T1–T3 的包，模型就能往不相干的板上加步骤。
- 续跑把那一步交回孩子之后、起跑之前进程没了，重启后那一步停在「交回了孩子、没有尝试」，会挂住父步骤。T5 已修（续跑记录随那一格落盘、重启放回，见 [taskboard-cell-rows](./taskboard-cell-rows.md)）；只换到 T2、没到 T5 的包仍有这个窗口。
