# ITEM-32-context-source

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-32-001](./work-orders/WO-ITEM-32-001.md) | `incomplete` | `blocked` |
| 1A | [WO-ITEM-32-001-A](./work-orders/WO-ITEM-32-001-A.md) | `ready` | `done` |
| 1B | [WO-ITEM-32-001-B](./work-orders/WO-ITEM-32-001-B.md) | `ready` | `done` |
| 1C | [WO-ITEM-32-001-C](./work-orders/WO-ITEM-32-001-C.md) | `ready` | `done` |
| 1D | [WO-ITEM-32-001-D](./work-orders/WO-ITEM-32-001-D.md) | `ready` | `done` |
| 1E | [WO-ITEM-32-001-E](./work-orders/WO-ITEM-32-001-E.md) | `ready` | `done` |
| 1F | [WO-ITEM-32-001-F](./work-orders/WO-ITEM-32-001-F.md) | `ready` | `done` |
| 1CORE | [WO-ITEM-32-001-CORE](./work-orders/WO-ITEM-32-001-CORE.md) | `ready` | `done` |
| 2 | [WO-ITEM-32-002](./work-orders/WO-ITEM-32-002.md) | `incomplete` | `blocked` |
| 3 | [WO-ITEM-32-003](./work-orders/WO-ITEM-32-003.md) | `incomplete` | `blocked` |
| 4 | [WO-ITEM-32-004](./work-orders/WO-ITEM-32-004.md) | `incomplete` | `blocked` |
| 5 | [WO-ITEM-32-005](./work-orders/WO-ITEM-32-005.md) | `incomplete` | `blocked` |
| 6 | [WO-ITEM-32-006](./work-orders/WO-ITEM-32-006.md) | `incomplete` | `blocked` |
| 7 | [WO-ITEM-32-007](./work-orders/WO-ITEM-32-007.md) | `incomplete` | `blocked` |
| 8 | [WO-ITEM-32-008](./work-orders/WO-ITEM-32-008.md) | `incomplete` | `blocked` |
| 9 | [WO-ITEM-32-009](./work-orders/WO-ITEM-32-009.md) | `incomplete` | `blocked` |
| 10 | [WO-ITEM-32-010](./work-orders/WO-ITEM-32-010.md) | `incomplete` | `blocked` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

`WO-ITEM-32-001-A` 已 `ready / done / accepted`：纯 Domain `classifyContextSourceProviderKindV1`（`local-file|local-folder|public-web|connector`）。focused 9/9，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-32-011`。不得把 001 整页或 10-002 / 12-005 / 13-004 / 08-004 标 ready。

`WO-ITEM-32-001-B` 已 `ready / done / accepted`：纯 Domain `validateContextSourceMaxDepthV1`（`maxDepth 0..64`）。focused 7/7，001-A 回归 9/9，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-32-012`。不得把 001 整页或 10-002 / 12-005 / 13-004 / 08-004 标 ready。

`WO-ITEM-32-001-C` 已 `ready / done / accepted`：纯 Domain `validateContextSourceMaxFilesV1`（`maxFiles 1..10000`）。focused 7/7，001-B 回归 7/7，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-32-013`。不得把 001 整页或 10-002 / 12-005 / 13-004 / 08-004 标 ready。

`WO-ITEM-32-001-D` 已 `ready / done / accepted`：纯 Domain `validateContextSourceRedirectLimitV1`（`redirectLimit 0..10`）。focused 7/7，001-C 回归 7/7，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-32-014`。不得把 001 整页或 10-002 / 12-005 / 13-004 / 08-004 标 ready。

`WO-ITEM-32-001-E` 已 `ready / done / accepted`：纯 Domain `validateContextSourceSearchLimitV1`（`limit 1..200`）。focused 7/7，001-D 回归 7/7，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-32-015`。不得把 001 整页或 10-002 / 12-005 / 13-004 / 08-004 标 ready。

`WO-ITEM-32-001-F` 已 `ready / done / accepted`：纯 Domain `classifyContextSourceIndexManifestStateV1`（`staging|ready|quarantined`）。focused 8/8，001-E 回归 7/7，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-32-016`。不得把 001 整页或 10-002 / 12-005 / 13-004 / 08-004 标 ready。ITEM-32 Domain leftover=`0`；不得再冻 001-G。

`WO-ITEM-32-001-CORE` 已 `ready / done / accepted`：六个已 accepted 纯 Domain owner 原子归入 `packages/sdk/src/context-source/core/domain`，现有测试消费者统一经 source-internal `core/index.ts` named exports 接入；旧 flat source/import/shim=`0`。focused 45/45、strict tsc、architecture、API baseline、docs 与 diff 全绿；fresh correction review Blocker/P1/P2=`0/0/0`。package public、Runtime、composition、fixture 与历史 accepted WO 均未改变，capability 继续 unavailable。
