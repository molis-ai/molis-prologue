# ITEM-25-headless-background-harness

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-25-001](./work-orders/WO-ITEM-25-001.md) | `incomplete` | `blocked` |
| 1A | [WO-ITEM-25-001-A](./work-orders/WO-ITEM-25-001-A.md) | `ready` | `done` |
| 1B | [WO-ITEM-25-001-B](./work-orders/WO-ITEM-25-001-B.md) | `ready` | `done` |
| 1C | [WO-ITEM-25-001-C](./work-orders/WO-ITEM-25-001-C.md) | `ready` | `done` |
| 2 | [WO-ITEM-25-002](./work-orders/WO-ITEM-25-002.md) | `incomplete` | `blocked` |
| 3 | [WO-ITEM-25-003](./work-orders/WO-ITEM-25-003.md) | `incomplete` | `blocked` |
| 4 | [WO-ITEM-25-004](./work-orders/WO-ITEM-25-004.md) | `incomplete` | `blocked` |
| 5 | [WO-ITEM-25-005](./work-orders/WO-ITEM-25-005.md) | `incomplete` | `blocked` |
| 6 | [WO-ITEM-25-006](./work-orders/WO-ITEM-25-006.md) | `incomplete` | `blocked` |
| 7 | [WO-ITEM-25-007](./work-orders/WO-ITEM-25-007.md) | `incomplete` | `blocked` |
| 8 | [WO-ITEM-25-008](./work-orders/WO-ITEM-25-008.md) | `incomplete` | `blocked` |
| 9 | [WO-ITEM-25-009](./work-orders/WO-ITEM-25-009.md) | `incomplete` | `blocked` |
| 10 | [WO-ITEM-25-010](./work-orders/WO-ITEM-25-010.md) | `incomplete` | `blocked` |
| 11 | [WO-ITEM-25-011](./work-orders/WO-ITEM-25-011.md) | `incomplete` | `blocked` |
| 12 | [WO-ITEM-25-012](./work-orders/WO-ITEM-25-012.md) | `incomplete` | `blocked` |
| 13 | [WO-ITEM-25-013](./work-orders/WO-ITEM-25-013.md) | `ready` | `done` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

`WO-ITEM-25-001-A` 已 `ready / done / accepted`：纯 Domain `classifyMissedRunPolicyV1`（`skip|run_latest|catch_up_bounded`）。focused 8/8，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-25-011`。不得把 001 / 005 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-25-001-B` 已 `ready / done / accepted`：纯 Domain `classifyDstRepeatedLocalTimePolicyV1`（`first|second|both`）。focused 8/8，001-A 回归 8/8，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-25-012`。不得把 001 / 005 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-25-001-C` 已 `ready / done / accepted`：纯 Domain `classifyDstNonexistentLocalTimePolicyV1`（`skip|next_valid`）。focused 7/7，001-B 回归 8/8，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-25-013`。不得把 001 / 005 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-25-013` 已 `ready / done`：R-F Headless module-core 收口。生产文件收入 `core/{domain,index.ts}`；无 application/ports/adapter 空壳。topology `3/3`，item-25/p0 两次 `4/26`，`ARCHITECTURE_VALID`。不解冻 001 / 005 整页与 002～012，不进入 M2。
