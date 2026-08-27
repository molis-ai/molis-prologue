# ITEM-22-plugin-extension

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-22-001-A](./work-orders/WO-ITEM-22-001-A.md) | `incomplete` | `blocked` |
| 2 | [WO-ITEM-22-001-B](./work-orders/WO-ITEM-22-001-B.md) | `incomplete` | `blocked` |
| 3 | [WO-ITEM-22-001-C](./work-orders/WO-ITEM-22-001-C.md) | `incomplete` | `blocked` |
| 3D | [WO-ITEM-22-001-D](./work-orders/WO-ITEM-22-001-D.md) | `ready` | `done` |
| 3E | [WO-ITEM-22-001-E](./work-orders/WO-ITEM-22-001-E.md) | `ready` | `done` |
| 3F | [WO-ITEM-22-001-F](./work-orders/WO-ITEM-22-001-F.md) | `ready` | `done` |
| 3REQ | [WO-ITEM-22-001-REQ](./work-orders/WO-ITEM-22-001-REQ.md) | `ready` | `done` |
| 3ID | [WO-ITEM-22-001-ID](./work-orders/WO-ITEM-22-001-ID.md) | `ready` | `done` |
| 3TICKET | [WO-ITEM-22-001-TICKET](./work-orders/WO-ITEM-22-001-TICKET.md) | `ready` | `done` |
| 4 | [WO-ITEM-22-002-A](./work-orders/WO-ITEM-22-002-A.md) | `incomplete` | `blocked` |
| 5 | [WO-ITEM-22-002-B](./work-orders/WO-ITEM-22-002-B.md) | `incomplete` | `blocked` |
| 6 | [WO-ITEM-22-002-C](./work-orders/WO-ITEM-22-002-C.md) | `incomplete` | `blocked` |
| 7 | [WO-ITEM-22-003](./work-orders/WO-ITEM-22-003.md) | `incomplete` | `blocked` |
| 8 | [WO-ITEM-22-004](./work-orders/WO-ITEM-22-004.md) | `incomplete` | `blocked` |
| 9 | [WO-ITEM-22-005](./work-orders/WO-ITEM-22-005.md) | `incomplete` | `blocked` |
| 10 | [WO-ITEM-22-006](./work-orders/WO-ITEM-22-006.md) | `incomplete` | `blocked` |
| 11 | [WO-ITEM-22-007](./work-orders/WO-ITEM-22-007.md) | `incomplete` | `blocked` |
| 12 | [WO-ITEM-22-008](./work-orders/WO-ITEM-22-008.md) | `incomplete` | `blocked` |
| 13 | [WO-ITEM-22-009-A](./work-orders/WO-ITEM-22-009-A.md) | `incomplete` | `blocked` |
| 14 | [WO-ITEM-22-009-B](./work-orders/WO-ITEM-22-009-B.md) | `incomplete` | `blocked` |
| 15 | [WO-ITEM-22-009-C](./work-orders/WO-ITEM-22-009-C.md) | `incomplete` | `blocked` |
| 16 | [WO-ITEM-22-010-A](./work-orders/WO-ITEM-22-010-A.md) | `incomplete` | `blocked` |
| 17 | [WO-ITEM-22-010-B](./work-orders/WO-ITEM-22-010-B.md) | `incomplete` | `blocked` |
| 18 | [WO-ITEM-22-010-C](./work-orders/WO-ITEM-22-010-C.md) | `incomplete` | `blocked` |
| 19 | [WO-ITEM-22-011](./work-orders/WO-ITEM-22-011.md) | `ready` | `done` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

`WO-ITEM-22-001-D` 已 `ready / done / accepted`：纯 Domain `classifyPluginSecretKindV1`（`environment|credential-file`）。focused 7/7，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-22-009`。不得把 001-A / 001-B / 001-C 整页或 10-002 / 08-004 / 13-004 标 ready。

`WO-ITEM-22-001-E` 已 `ready / done / accepted`：纯 Domain `classifyPluginSecretSetupStatusV1`（`configured|missing|denied|unavailable`）。focused 9/9，001-D 回归 7/7，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-22-010`。不得把 001-A / 001-B / 001-C 整页或 10-002 / 08-004 / 13-004 标 ready。

`WO-ITEM-22-001-F` 已 `ready / done / accepted`：纯 Domain `classifyPluginLifecycleStateV1`（`installed-disabled|enabled|disabled|uninstalled|reconciliation-required`）。focused 10/10，001-E 回归 9/9，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-22-011`。不得把 001-A / 001-B / 001-C 整页或 10-002 / 08-004 / 13-004 标 ready。

`WO-ITEM-22-001-REQ` 已 `ready / done / accepted`：Domain `validatePluginSecretRequirementV1`。必须调用 001-D。不解数组冲突。不注入。focused 11/11，001-D 回归 7/7，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-22-012` / `CTR-ITEM-22-016`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001-A / 001-B / 001-C 整页标 ready。

`WO-ITEM-22-001-ID` 已 `ready / done / accepted`：Domain `validatePluginManifestIdentityV1`。闭集 `{ schemaVersion, id, version }`。`schemaVersion` leftover 钉恰好 `"1"`。`id`/`version` leftover 钉 identity。extra 含 `skills` / `requiredSecrets` / `fingerprint`。不解 requiredSecrets 数组长度/冲突 / persist。不调用 001-D / 001-E / 001-F / 001-REQ。focused 11/11，001-REQ 回归 11/11，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-22-013` / `CTR-ITEM-22-017`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001-A / 001-B / 001-C 整页或 20-001 / 28-001 / 31-001 / 23-001-A 标 ready。

`WO-ITEM-22-001-TICKET` 已 `ready / done / accepted`：Domain `validatePluginInstallIntentCoreV1`。闭集 `{ ref, policyRevision, expiresAt }`。`ref` leftover 钉 ExactRef `"plugin-install-intent"`。`policyRevision` leftover 钉 identity。`expiresAt` leftover 钉 identity。hashes / `permissionDiff` extra。不解 Date / digest / persist。不调用 ID / REQ。不发明 `PLUGIN_INTENT_INVALID`。focused 12/12，001-ID 回归 11/11，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-22-014` / `CTR-ITEM-22-018`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001-A / 001-B / 001-C 整页或 20-001 / 28-001 / 31-001 / 23-001-A 标 ready。

`WO-ITEM-22-011` 已 `ready / done`：R-E Plugin module-core 收口。生产文件收入 `core/{domain,index.ts}`；无 application/ports/adapter 空壳。topology `3/3`，item-22/p0 两次 `7/63`，`ARCHITECTURE_VALID`。不解冻 001-A/B/C 与 002～010，不进入 M2。R-E 现有 production 模块 core 已齐。
