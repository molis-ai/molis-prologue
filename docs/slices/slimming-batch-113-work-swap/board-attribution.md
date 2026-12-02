# 任务板改动的事实归因（113 换包前补的一刀，用户 2026-12-02 定）

用户要求：「一条中途补充被读到后怎样落到任务板」由系统自动记录，不靠模型自己标明（不让模型看到输入编号，A-01 不撤回）。这一刀让板上每一笔模型改动都带着「哪一跑、哪次模型回复」，App 拿它和那一跑账上读到补充的记录对上。见 [任务图需求](../../product/requirements/engines/orchestration/taskboard.md)「节点上留下什么」。#230 规划窗口 B3 的这一片因此提前落地，见 [harness-optimization-plan](../harness-optimization-plan.md)。

## A. 必须改

无。只新增可选字段与一个类型：

- 新导出类型 `BoardRunStamp = { run: string; modelCall?: string }`。
- `TaskNode.addedIn?`、`TaskNode.revisedIn?`、`NodeReport.madeIn?`。
- `TaskBoardStore` 的 `add` / `rewire` / `reassign` / `abandon` / `report` 输入多一个可选 `madeIn`。

## B. 行为变了

1. 模型经板工具写板时，引擎在同一次写入里盖章：
   - `board-plan` 与 `board-revise change: "add"` → 新步骤的 `addedIn`；
   - `board-revise` 的 `depends-on` / `assignee` / `abandon` → 那一步的 `revisedIn`（放下时，记的那条进展上也有 `madeIn`）；
   - `board-report` → 那条进展的 `madeIn`。
   - `run` 是这一跑的编号；`modelCall` 是产生这次工具调用的那次模型回复，与那一跑账上 `usage-recorded.callId`、`steer-read.callId` 是同一个值。
2. **只从这次调用的归属取，模型给不了。** 模型在参数里写 `madeIn` / `addedIn` 不被读。
3. **`revisedIn` 只记最近一次改动。** App 自己经 `runtime.boards.rewire` / `reassign` / `abandon` 改（不给 `madeIn`）时，这一栏去掉，免得把上一次模型的改动读成这一次。`addedIn` 不变。
4. **没有盖章的情况**：App 自己的调用；`board-open` 开的步骤（是哪一跑开的，看步骤上的尝试）；交接、重来、取消、续跑这些由 Runtime 记的账；这一刀之前落盘的行。
5. 随格一行落盘，重开读回。

## C. 新增

- 见 A。
- 对上补充的做法（App 侧）：
  1. 在那一跑的事件里找 `steer-read { steerIds, callId }`；
  2. 板上 `addedIn.modelCall` / `revisedIn.modelCall` / 进展 `madeIn.modelCall` 等于这个 `callId` 的格，就是「读到这条补充的那次回复」新增或改动的。
  3. 同一跑里之后的改动，用 `run` 列出来。这是事实，不是模型的说法；SDK 不判「是不是因为它」。

## D. 注意事项

- **Work 侧（A 线）**：任务板呈现「这条补充落到了哪几格」时，用上面的对法。`modelCall` 只作关联，不当唯一键：服务商没给编号时，它可能是适配器补的序号。
- `revisedIn` 不是改动历史。要看全部经过，看进展列表（每条各带 `madeIn`）和那一跑的事件。
- 自己写板的 App（不经板工具）照旧不给 `madeIn`；同进程 App 可信，SDK 不校验它给的值。
