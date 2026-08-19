# ITEM-30-adeptify-compat-migration

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Item 附属资料

- [Adeptify / Nexus / 消费方迁移资料](./migration/README.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-30-001](./work-orders/WO-ITEM-30-001.md) | `incomplete` | `blocked` |
| 1A | [WO-ITEM-30-001-A](./work-orders/WO-ITEM-30-001-A.md) | `ready` | `done` |
| 1B | [WO-ITEM-30-001-B](./work-orders/WO-ITEM-30-001-B.md) | `ready` | `done` |
| 2 | [WO-ITEM-30-002](./work-orders/WO-ITEM-30-002.md) | `incomplete` | `blocked` |
| 3 | [WO-ITEM-30-003](./work-orders/WO-ITEM-30-003.md) | `incomplete` | `blocked` |
| 4 | [WO-ITEM-30-004](./work-orders/WO-ITEM-30-004.md) | `incomplete` | `blocked` |
| 5 | [WO-ITEM-30-005](./work-orders/WO-ITEM-30-005.md) | `incomplete` | `blocked` |
| 6 | [WO-ITEM-30-006](./work-orders/WO-ITEM-30-006.md) | `incomplete` | `blocked` |
| 7 | [WO-ITEM-30-007](./work-orders/WO-ITEM-30-007.md) | `incomplete` | `blocked` |
| 8 | [WO-ITEM-30-008](./work-orders/WO-ITEM-30-008.md) | `incomplete` | `blocked` |
| 9 | [WO-ITEM-30-009](./work-orders/WO-ITEM-30-009.md) | `incomplete` | `blocked` |
| 10 | [WO-ITEM-30-010](./work-orders/WO-ITEM-30-010.md) | `incomplete` | `blocked` |
| 11 | [WO-ITEM-30-011](./work-orders/WO-ITEM-30-011.md) | `incomplete` | `blocked` |
| 12 | [WO-ITEM-30-012](./work-orders/WO-ITEM-30-012.md) | `incomplete` | `blocked` |
| 13 | [WO-ITEM-30-013](./work-orders/WO-ITEM-30-013.md) | `incomplete` | `blocked` |
| 14 | [WO-ITEM-30-014](./work-orders/WO-ITEM-30-014.md) | `incomplete` | `blocked` |
| 15 | [WO-ITEM-30-015](./work-orders/WO-ITEM-30-015.md) | `incomplete` | `blocked` |
| 16 | [WO-ITEM-30-016](./work-orders/WO-ITEM-30-016.md) | `incomplete` | `blocked` |
| 17 | [WO-ITEM-30-017](./work-orders/WO-ITEM-30-017.md) | `incomplete` | `blocked` |
| 18 | [WO-ITEM-30-018](./work-orders/WO-ITEM-30-018.md) | `incomplete` | `blocked` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

`WO-ITEM-30-001-A` 已 `ready / done / accepted`：纯 Domain `closeAdeptifySurfaceInventoryV1`（已捕获 surface + lock 值 → 5/442/289 闭包）。focused 10/10，isolated tsc 0，`ARCHITECTURE_VALID`。不读 live HEAD / Host。不得把 001 / 002 / 015 / 016 整页或 ITEM-30 parent 标 ready。

`WO-ITEM-30-001-B` 已 `ready / done / accepted`：纯 Domain `closeAdeptifyTargetContractSetV1`。先跑 001-A，再把 group CTR/BEH 与注入 catalog 求交。不读 `docs/`，不 git，不 Host。focused 8/8，001-A 回归 10/10，isolated tsc 0。fixture `FX-ITEM-30-019` / `CTR-ITEM-30-018`。独立复核 ACCEPT-WITH-P2，Blocker/P1=`0/0`。不得把 001 / 002 / 015 / 016 整页标 ready。
