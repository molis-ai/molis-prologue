# WO-ITEM-07-011 M3 Start source（JIT design placeholder）

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-07` / `ACT-ITEM-07-011` / `待 JIT 分配` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| Milestone / 风险 | `M3` / `A` |
| 前置 | `WO-ITEM-24-015` accepted |
| 后继 | `WO-ITEM-08-016`、`WO-ITEM-01-027` |
| 迁移分类 | `全新实现` |

## 分发边界

ITEM-07 是 M3 Start 输入解析、冻结与 Run bootstrap 请求的唯一 owner。它消费 M2 已可运行的 Runtime 和届时已冻结的 execution profile、permission、Model、Tool 与 root resolution，只向 ITEM-08 提交一个窄 bootstrap use-case；不执行 Model、Tool、Effect 或 Host，也不修改全局 composition、package/API Report 或其他模块状态。

## 当前为何不能实现

M2 direct gate `WO-ITEM-24-015` 尚未 accepted。Start receipt、ITEM-08 use-case interface、exact error/recovery union、文件 allowlist、fixture 与验证 argv 都可能随 M2 最终 public/composition topology 漂移，因此现在不冻结这些细节，也不占用新的 Contract ID。

## JIT 退出条件

进入执行前沿时必须重新读取 current ITEM-07/08 Contract 与代码，并在同一 revision 冻结：用户结果、closed 输入输出、owner use-case、幂等与 response-loss/restart、错误和安全摘要、exact allowlist、组合测试、literal argv、A 级 fresh review。只有页首改为 `ready / ready` 后才可派 writer。
