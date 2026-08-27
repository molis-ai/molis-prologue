# WO-ITEM-14-013 M3 Tool broker source（JIT design placeholder）

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-14` / `ACT-ITEM-14-013` / `待 JIT 分配` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| Milestone / 风险 | `M3` / `A` |
| 前置 | `WO-ITEM-10-010`、`WO-ITEM-13-012`、`WO-ITEM-16-013`、`WO-ITEM-20-011` accepted |
| 后继 | `WO-ITEM-08-016`、`WO-ITEM-01-027` |
| 迁移分类 | `部分直接迁移` |

## 分发边界

ITEM-14保留M3 model-visible Tool bundle、broker与必要thin target adapters的唯一owner；业务状态仍归Effect、Root、Checkpoint、Skill等primary owner。本切片不建立第二Effect/Pending/Host状态，也不修改共享composition。

## 当前为何不能实现

直接前置和最终Agent loop消费面未accepted。现在不冻结target set、argument/output DTO、allowlist、fixture、argv或Contract ID；不得复用accepted `CTR-ITEM-14-032`。

## JIT 退出条件

前置accepted后冻结M3最小Tool闭环、primary-owner调用链、partial/unknown/restart、exact paths与组合测试，并完成fresh A级review。页首`ready / ready`前不得实现。
