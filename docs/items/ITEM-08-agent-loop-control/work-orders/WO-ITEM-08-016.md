# WO-ITEM-08-016 M3 production Agent loop（JIT design placeholder）

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-016` / `待 JIT 分配` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| Milestone / 风险 | `M3` / `A` |
| 前置 | M2 Model source、`WO-ITEM-07-011`、`WO-ITEM-04-032`、`WO-ITEM-14-013` accepted |
| 后继 | `WO-ITEM-01-027` |
| 迁移分类 | `全新实现` |

## 分发边界

ITEM-08是M3 Run/Turn production loop、等待与终态、crash recovery的唯一owner。它消费Model、Tool broker及ITEM-04 lifecycle seam，复用current canonical Run/Turn状态机；不拥有Effect、Tool、Operation/Event、Host或共享composition。scripted driver不能作为production evidence。

## 当前为何不能实现

全部直接前置未accepted，production input/output与恢复seam尚不稳定。现在不冻结loop DTO、turn sequencing细节、allowlist、fixture或argv。

## JIT 退出条件

直接前置accepted后冻结最小可运行Agent循环、normal/deny/wait/partial/unknown/restart行为、owner调用链、exact paths与测试命令，并完成fresh A级review。页首`ready / ready`前不得实现。
