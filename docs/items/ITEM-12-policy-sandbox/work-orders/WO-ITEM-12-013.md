# WO-ITEM-12-013 M3 Policy / Sandbox source（JIT design placeholder）

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-013` / `待 JIT 分配` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| Milestone / 风险 | `M3` / `A` |
| 前置 | `WO-ITEM-24-015` 与 `WO-ITEM-10-009` accepted |
| 后继 | `WO-ITEM-10-010`、`WO-ITEM-13-012`、`WO-ITEM-01-027` |
| 迁移分类 | `部分直接迁移` |

## 分发边界

ITEM-12保留M3 hard-deny、Policy决策、permission ceiling与独立Host sandbox/enforcement primitive的唯一owner。共享Host registration/ACL归`WO-ITEM-01-027`；本切片不签发Effect dispatch或实现Root/Tool。

## 当前为何不能实现

prepared Effect consumer seam和最终Host topology未accepted。现在不冻结decision DTO、lease/enforcement字段、Host command、allowlist、fixture、argv或Contract ID。

## JIT 退出条件

直接前置accepted后冻结deny-first求交、Host fail-closed边界、restart/revalidation、exact module/Host paths、组合测试与fresh A级review；`ready / ready`后方可派writer。
