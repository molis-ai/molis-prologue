# WO-ITEM-10-009 M3 prepared Effect source（JIT design placeholder）

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-009` / `待 JIT 分配` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| Milestone / 风险 | `M3` / `A` |
| 前置 | `WO-ITEM-24-015` accepted |
| 后继 | `WO-ITEM-12-013`、`WO-ITEM-10-010` |
| 迁移分类 | `部分直接迁移` |

## 分发边界

ITEM-10保留M3 durable prepared Effect identity与inspect/replay的唯一owner。本切片只到prepared事实，不签发可执行authority、不创建Policy或Host状态，也不修改其他模块和共享composition。

## 当前为何不能实现

M2尚未通过，M3 Tool proposal和Policy consumer Contract未稳定。现在不冻结Effect DTO、fingerprint/fence字段、allowlist、fixture、argv或新的Contract ID；尤其不得复用accepted `CTR-ITEM-10-069`。

## JIT 退出条件

进入执行前沿时冻结closed input/output、idempotency、response-loss/restart、Policy consumer seam、exact paths、组合测试与fresh A级review；达到`ready / ready`后方可实现。
