# WO-ITEM-10-010 M3 Approval / dispatch / reconciliation（JIT design placeholder）

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-010` / `待 JIT 分配` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| Milestone / 风险 | `M3` / `A` |
| 前置 | `WO-ITEM-10-009`、`WO-ITEM-12-013`、`WO-ITEM-16-013` accepted |
| 后继 | `WO-ITEM-13-012`、`WO-ITEM-14-013`、`WO-ITEM-01-027` |
| 迁移分类 | `部分直接迁移` |

## 分发边界

ITEM-10保留M3 Pending/Approval、dispatch fence、settle与reconciliation的唯一owner。它消费prepared Effect、Policy decision与Checkpoint proof，不直接实现Policy、Checkpoint、Tool或Host executor。

## 当前为何不能实现

三个直接前置未accepted，decision与coverage关系尚未稳定。现在不冻结decision/fence DTO、状态转换细节、allowlist、fixture、argv或Contract ID。

## JIT 退出条件

直接前置accepted后冻结deny/wait/authorize/dispatch/unknown/restart闭环、owner关系、exact paths、组合测试与fresh A级review。未达`ready / ready`不得实现。
