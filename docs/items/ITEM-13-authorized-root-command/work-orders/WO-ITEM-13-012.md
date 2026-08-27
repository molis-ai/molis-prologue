# WO-ITEM-13-012 M3 Authorized Root source（JIT design placeholder）

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-012` / `待 JIT 分配` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| Milestone / 风险 | `M3` / `A` |
| 前置 | `WO-ITEM-12-013`、`WO-ITEM-10-010`、`WO-ITEM-16-013` accepted |
| 后继 | `WO-ITEM-14-013`、`WO-ITEM-01-027` |
| 迁移分类 | `部分直接迁移` |

## 分发边界

ITEM-13保留M3 Authorized Root file/process Host execution与inspect recovery的唯一owner。builtin Tool adapter归ITEM-14，共享Host registration/ACL归ITEM-01；本切片不得把JS路径、shell字符串或Mock当Host安全证据。

## 当前为何不能实现

Policy/Effect/Checkpoint直接前置未accepted，真实write-boundary能力与调用Contract尚未稳定。现在不冻结file/command DTO、Host command set、allowlist、fixture、argv或Contract ID。

## JIT 退出条件

前置accepted后冻结最小file/command子集、安全与unknown/restart边界、exact Host/module paths、真实Host测试和fresh A级review。未达`ready / ready`不得实现。
