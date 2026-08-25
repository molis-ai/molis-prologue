# ITEM-28-data-source-query

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-28-001](./work-orders/WO-ITEM-28-001.md) | `incomplete` | `blocked` |
| 1A | [WO-ITEM-28-001-A](./work-orders/WO-ITEM-28-001-A.md) | `ready` | `done` |
| 1B | [WO-ITEM-28-001-B](./work-orders/WO-ITEM-28-001-B.md) | `ready` | `done` |
| 1CORE | [WO-ITEM-28-001-CORE](./work-orders/WO-ITEM-28-001-CORE.md) | `ready` | `done` |
| 1POLICY | [WO-ITEM-28-001-POLICY](./work-orders/WO-ITEM-28-001-POLICY.md) | `ready` | `done` |
| 1MODULE | [WO-ITEM-28-001-MODULE](./work-orders/WO-ITEM-28-001-MODULE.md) | `ready` | `done` |
| 2 | [WO-ITEM-28-002](./work-orders/WO-ITEM-28-002.md) | `incomplete` | `blocked` |
| 3 | [WO-ITEM-28-003](./work-orders/WO-ITEM-28-003.md) | `incomplete` | `blocked` |
| 4 | [WO-ITEM-28-004](./work-orders/WO-ITEM-28-004.md) | `incomplete` | `blocked` |
| 5 | [WO-ITEM-28-005](./work-orders/WO-ITEM-28-005.md) | `incomplete` | `blocked` |
| 6 | [WO-ITEM-28-006](./work-orders/WO-ITEM-28-006.md) | `incomplete` | `blocked` |
| 7 | [WO-ITEM-28-007](./work-orders/WO-ITEM-28-007.md) | `incomplete` | `blocked` |
| 8 | [WO-ITEM-28-008](./work-orders/WO-ITEM-28-008.md) | `incomplete` | `blocked` |
| 9 | [WO-ITEM-28-009](./work-orders/WO-ITEM-28-009.md) | `incomplete` | `blocked` |
| 10 | [WO-ITEM-28-010](./work-orders/WO-ITEM-28-010.md) | `incomplete` | `blocked` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

`WO-ITEM-28-001-A` 已 `ready / done / accepted`：纯 Domain `classifyDataSourceStateV1`（`registered|disabled|ready|degraded|unavailable`）。focused 10/10，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-28-007`。不得把 001 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-28-001-B` 已 `ready / done / accepted`：纯 Domain `classifyQueryStatementKindV1`（`read|mutation|unknown`）。`unknown` 合法。focused 8/8，001-A 回归 10/10，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-28-008`。不得把 001 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-28-001-CORE` 已 `ready / done / accepted`：Domain `validateDataSourceDefinitionCoreV1`。闭集 `{ id, enabled, driverRef }`。`id` leftover 钉 identity。`enabled` leftover 钉 boolean。`driverRef` leftover 钉 ExactRef data-source-driver。`limits` / `connectionRef` extra。不解 QueryLimits 数值界。不调用 001-A / 001-B classify。focused 11/11，001-A 回归 10/10，001-B 回归 8/8，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-28-009` / `CTR-ITEM-28-015`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页标 ready。

`WO-ITEM-28-001-POLICY` 已 `ready / done / accepted`：Domain `validateDataSourceDefinitionPolicyV1`。闭集 `{ id, enabled, driverRef, policyProfileRef }`。必须抽出 CORE 三键调用 `validateDataSourceDefinitionCoreV1`。不得把 `policyProfileRef` 喂给 CORE。CORE 合法三键缺 `policyProfileRef` 为 `DATA_SOURCE_INVALID`。`policyProfileRef` leftover 钉 ExactRef `"permission-snapshot"`。`limits` / `connectionRef` / `credentialRef` extra。不解 QueryLimits 数值界 / persist。不发明 `DATA_SOURCE_POLICY_INVALID`。不调用 001-A / 001-B classify。focused 12/12，CORE 回归 11/11，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-28-010` / `CTR-ITEM-28-016`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 20-001 / 21-001-A / 31-001 / 23-001-A 标 ready。

`WO-ITEM-28-001-MODULE` 已 `ready / done / accepted`：四个已accepted纯Domain owner原子归入`packages/sdk/src/data-source/core/domain`，由source-internal`core/index.ts`精选投影；旧flat source/import/shim与重复definition decoder为0，policy仍调用唯一core validator。focused `41/41`、strict、architecture、API、docs/diff全绿，fresh scoped review Blocker/P1/P2=`0/0/0`；package public、Runtime、composition与fixture不变，capability继续unavailable。
