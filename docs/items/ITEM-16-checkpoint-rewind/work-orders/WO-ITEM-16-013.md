# WO-ITEM-16-013 M3 durable checkpoint（JIT design placeholder）

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-013` / `待 JIT 分配` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| Milestone / 风险 | `M3` / `A` |
| 前置 | `WO-ITEM-24-015` accepted |
| 后继 | `WO-ITEM-10-010`、`WO-ITEM-13-012`、`WO-ITEM-14-013`、`WO-ITEM-01-027` |
| 迁移分类 | `部分直接迁移` |

## 分发边界

ITEM-16保留M3 durable before-mutation checkpoint与独立Host capture primitive的唯一owner。实际write boundary归ITEM-13，dispatch binding归ITEM-10，共享Host registration归ITEM-01；process-private表不能冒充durable evidence。

## 当前为何不能实现

M2尚未通过，Effect与Root消费Contract未稳定。现在不冻结mutation/coverage DTO、capture schema、Host command、allowlist、fixture、argv或Contract ID。

## JIT 退出条件

进入执行前沿时冻结durability、all-preflight-before-mutation、response-loss/restart、owner关系、exact module/Host paths、真实恢复测试与fresh A级review。`ready / ready`后方可实现。
