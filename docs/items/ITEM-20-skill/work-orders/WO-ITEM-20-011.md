# WO-ITEM-20-011 M3 invoke-skill target（JIT design placeholder）

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-011` / `待 JIT 分配` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| Milestone / 风险 | `M3` / `A` |
| 前置 | `WO-ITEM-24-015` 与 `WO-ITEM-20-014` accepted |
| 后继 | `WO-ITEM-14-013`、`WO-ITEM-01-027` |
| 迁移分类 | `适配复用` |

## 分发边界

ITEM-20保留M3 invoke-skill thin target的唯一owner；Tool adapter归ITEM-14，production child/collaboration归ITEM-17。它只能消费frozen Skill intent与current Run ceiling，不建立第二Skill或Effect状态机。

## 当前为何不能实现

M2 direct gate尚未accepted，Tool消费面与M3 execution mode未稳定。现在不冻结input/output DTO、mode、allowlist、fixture、argv或Contract ID。

## JIT 退出条件

进入执行前沿时冻结M3最小Skill行为、能力收窄、response-loss/restart、与ITEM-14/17边界、exact paths和fresh A级review。未达`ready / ready`不得实现。
