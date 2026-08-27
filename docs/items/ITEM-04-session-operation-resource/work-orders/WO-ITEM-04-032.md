# WO-ITEM-04-032 M3 Operation / Event adapters（JIT design placeholder）

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-032` / `待 JIT 分配` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| Milestone / 风险 | `M3` / `A` |
| 前置 | `WO-ITEM-24-015` accepted；ITEM-08 current lifecycle Contract重新核对 |
| 后继 | `WO-ITEM-08-016`、`WO-ITEM-01-027` |
| 迁移分类 | `适配复用` |

## 分发边界

ITEM-04保留Agent lifecycle所需Operation relation验证与canonical Event append adapter的唯一owner。它只能暴露届时冻结的窄use-case seam，不修改Run CAS、Agent状态机或全局composition，也不建立第二Event ledger、projection marker或latest lookup。

## 当前为何不能实现

M2尚未通过，ITEM-08 production loop接口与current owner路径可能继续变化。现在不冻结adapter DTO、错误union、allowlist、fixture、recovery算法或argv。

## JIT 退出条件

执行前沿必须重新验证ITEM-04/08 current Contract，冻结调用顺序、CAS前后边界、response-loss/restart、owner错误映射、exact paths、组合测试与fresh A级review；`ready / ready`后方可实现。
