# WO-ITEM-01-027 M3 integration（JIT design placeholder）

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-01` / `ACT-ITEM-01-027` / `待 JIT 分配` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| Milestone / 风险 | `M3` / `A` |
| 前置 | `WO-ITEM-24-015` 与全部 M3 module-source / Host-primitive WOs accepted |
| 后继 | `WO-ITEM-24-016` |
| 迁移分类 | `全新组装` |

## 分发边界

ITEM-01 是 M3 唯一 integration writer，串行拥有 production composition、public facade、package/API Report、shared Tauri registration/ACL、clean installed minimal-agent consumer 与真实消费者接线。模块 writer只交 owner source/primitive，不回写这些共享文件；本 WO 不补任何模块业务或状态机。

## 当前为何不能实现

M2 direct gate及M3 sources尚未accepted，真实public surface、Host command集合、consumer path与组合测试都未稳定。现在只冻结unique writer与DAG，不冻结DTO、command/ACL set、文件allowlist、fixture或argv，也不占用新的Contract ID。

## JIT 退出条件

全部直接前置accepted后，基于current sources冻结public行为、composition顺序、失败/回滚/重启、Host/Mock证据分界、exact consumer path、allowlist、literal gates与fresh A级review。页首达到`ready / ready`前不得派writer。
