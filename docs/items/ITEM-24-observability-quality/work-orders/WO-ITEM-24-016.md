# WO-ITEM-24-016 OBS-M3 direct gate（JIT design placeholder）

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-24` / `ACT-ITEM-24-016` / `待 JIT 分配` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| Milestone / 风险 | `M3` / `A` |
| 前置 | `WO-ITEM-01-027` accepted |
| 后继 | 核心主链路完成裁决 |
| 迁移分类 | `全新验证` |

## 分发边界

ITEM-24是OBS-M3 direct check与安全投影的唯一owner。它只读取current Contract、代码、测试、真实Host/consumer结果并给出fresh verdict，不补业务实现、不建立第二状态/证据库，也不把Mock当Host安全证据。

## 当前为何不能实现

M3 integration尚不存在，mandatory rows、真实命令和consumer topology都不能诚实冻结。现在不定义gate DTO、固定case数、allowlist、argv或Contract ID。

## JIT 退出条件

`WO-ITEM-01-027` accepted后基于current M3 scope冻结mandatory/optional rows、freshness、Host/Mock分界、exact commands与fresh A级review；`ready / ready`后方可执行direct gate。
