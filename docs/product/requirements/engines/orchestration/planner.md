# 计划器已退役

独立的 `TargetPlanner` / `TaskPlanner`（原 `orchestration/core/planner.ts`）因无消费方已于 2026-12-01 随任务板重构删除，并明确不再恢复。

执行步骤的规划与修改由模型通过[任务图](./taskboard.md)（`board-plan` / `board-revise`）在授权范围内提交；业务目标树、范围确认与产品级计划审批归消费应用自身。
