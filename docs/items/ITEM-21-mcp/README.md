# ITEM-21-mcp

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-21-001-A](./work-orders/WO-ITEM-21-001-A.md) | `incomplete` | `blocked` |
| 2 | [WO-ITEM-21-001-B](./work-orders/WO-ITEM-21-001-B.md) | `incomplete` | `blocked` |
| 2C | [WO-ITEM-21-001-C](./work-orders/WO-ITEM-21-001-C.md) | `ready` | `done` |
| 2D | [WO-ITEM-21-001-D](./work-orders/WO-ITEM-21-001-D.md) | `ready` | `done` |
| 2E | [WO-ITEM-21-001-E](./work-orders/WO-ITEM-21-001-E.md) | `ready` | `done` |
| 2F | [WO-ITEM-21-001-F](./work-orders/WO-ITEM-21-001-F.md) | `ready` | `done` |
| 2G | [WO-ITEM-21-001-G](./work-orders/WO-ITEM-21-001-G.md) | `ready` | `done` |
| 2CORE | [WO-ITEM-21-001-CORE](./work-orders/WO-ITEM-21-001-CORE.md) | `ready` | `done` |
| 2LOCAL | [WO-ITEM-21-001-LOCAL](./work-orders/WO-ITEM-21-001-LOCAL.md) | `ready` | `done` |
| 2CONFIG | [WO-ITEM-21-001-CONFIG](./work-orders/WO-ITEM-21-001-CONFIG.md) | `ready` | `done` |
| 2TOOL | [WO-ITEM-21-001-TOOL](./work-orders/WO-ITEM-21-001-TOOL.md) | `ready` | `done` |
| 2CAP | [WO-ITEM-21-001-CAP](./work-orders/WO-ITEM-21-001-CAP.md) | `ready` | `done` |
| 3 | [WO-ITEM-21-002](./work-orders/WO-ITEM-21-002.md) | `incomplete` | `blocked` |
| 4 | [WO-ITEM-21-003](./work-orders/WO-ITEM-21-003.md) | `incomplete` | `blocked` |
| 5 | [WO-ITEM-21-004](./work-orders/WO-ITEM-21-004.md) | `incomplete` | `blocked` |
| 6 | [WO-ITEM-21-005-A](./work-orders/WO-ITEM-21-005-A.md) | `incomplete` | `blocked` |
| 7 | [WO-ITEM-21-005-B](./work-orders/WO-ITEM-21-005-B.md) | `incomplete` | `blocked` |
| 8 | [WO-ITEM-21-006-A](./work-orders/WO-ITEM-21-006-A.md) | `incomplete` | `blocked` |
| 9 | [WO-ITEM-21-006-B](./work-orders/WO-ITEM-21-006-B.md) | `incomplete` | `blocked` |
| 10 | [WO-ITEM-21-007](./work-orders/WO-ITEM-21-007.md) | `incomplete` | `blocked` |
| 11 | [WO-ITEM-21-008](./work-orders/WO-ITEM-21-008.md) | `incomplete` | `blocked` |
| 12 | [WO-ITEM-21-009-A](./work-orders/WO-ITEM-21-009-A.md) | `incomplete` | `blocked` |
| 13 | [WO-ITEM-21-009-B](./work-orders/WO-ITEM-21-009-B.md) | `incomplete` | `blocked` |
| 14 | [WO-ITEM-21-010-A](./work-orders/WO-ITEM-21-010-A.md) | `incomplete` | `blocked` |
| 15 | [WO-ITEM-21-010-B](./work-orders/WO-ITEM-21-010-B.md) | `incomplete` | `blocked` |
| 16 | [WO-ITEM-21-011](./work-orders/WO-ITEM-21-011.md) | `incomplete` | `blocked` |
| 17 | [WO-ITEM-21-012](./work-orders/WO-ITEM-21-012.md) | `ready` | `done` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

`WO-ITEM-21-001-C` 已 `ready / done / accepted`：纯 Domain `classifyMcpConnectionTransitionV1`（9 边）。focused 19/19，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-21-011`。不得把 001-A / 001-B 整页或 10-002 / 12-005 / 13-004 / 08-004 标 ready。

`WO-ITEM-21-001-D` 已 `ready / done / accepted`：纯 Domain `classifyMcpToolPolicyDefaultV1`（`ask|deny`）。focused 7/7，001-C 回归 19/19，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-21-012`。不得把 001-A / 001-B 整页或 10-002 / 12-005 / 13-004 / 08-004 标 ready。

`WO-ITEM-21-001-E` 已 `ready / done / accepted`：纯 Domain `classifyMcpTransportKindV1`（`stdio|http|process-local`）。focused 8/8，001-D 回归 7/7，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-21-013`。不得把 001-A / 001-B 整页或 10-002 / 12-005 / 13-004 / 08-004 标 ready。

`WO-ITEM-21-001-F` 已 `ready / done / accepted`：纯 Domain `classifyMcpContentTrustV1`（`untrusted-mcp-resource|untrusted-mcp-prompt`）。focused 7/7，001-E 回归 8/8，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-21-014`。不得把 001-A / 001-B 整页或 10-002 / 12-005 / 13-004 / 08-004 标 ready。

`WO-ITEM-21-001-G` 已 `ready / done / accepted`：Domain `validateMcpServerLimitsV1`（`messageBytes`/`schemaBytes`/`timeoutMs` 三键界）。focused 7/7，001-F 回归 7/7，`ARCHITECTURE_VALID`。fixture `FX-ITEM-21-015`。不实现后四项 limits。不得把 001-A / 001-B 整页标 ready。

`WO-ITEM-21-001-CORE` 已 `ready / done / accepted`：Domain `validateMcpServerConfigCoreV1`。必须调用 001-D / 001-G。`name` leftover 钉 identity。`toolPolicy` 只读 `default`。autoAllow / transport extra。不解 snapshot。focused 11/11，001-G 回归 7/7，001-D 回归 7/7，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-21-016` / `CTR-ITEM-21-020`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001-A / 001-B 整页标 ready。

`WO-ITEM-21-001-LOCAL` 已 `ready / done / accepted`：Domain `validateMcpProcessLocalTransportV1`。闭集 `{ transport }`，`transport` 闭集 `{ kind, attachmentRef }`。必须抽出 `{ kind }` 调用 001-E。不得把 `attachmentRef` 喂给 001-E。001-E 合法 `{ kind:"process-local" }` 缺 `transport` 为 `MCP_INVALID_CONFIG`。`kind` 不是 `process-local` 为 `MCP_INVALID_CONFIG`。`attachmentRef` leftover 钉 ExactRef `"mcp-transport-attachment"`。`expectedFingerprint` / `argv` / `endpointRef` extra。不解 autoAllow / snapshot / persist。不发明 `MCP_ATTACHMENT_MISSING`。不调用 CORE / 001-C / 001-D / 001-F / 001-G。focused 12/12，001-E 回归 8/8，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-21-017` / `CTR-ITEM-21-021`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001-A / 001-B 整页或 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready。

`WO-ITEM-21-001-CONFIG` 已 `ready / done / accepted`：Domain `validateMcpProcessLocalConfigV1`。闭集 `{ name, enabled, limits, toolPolicy, transport }`。必须抽出 CORE 四键调用 `validateMcpServerConfigCoreV1`。必须抽出 `{ transport }` 调用 `validateMcpProcessLocalTransportV1`。不得把 `transport` 喂给 CORE。不得把 CORE 四键喂给 LOCAL。CORE 合法四键缺 `transport` 为 `MCP_INVALID_CONFIG`。LOCAL 合法 `{ transport }` 缺 CORE 为 `MCP_INVALID_CONFIG`。`authRef` / `protocolRevisions` / `autoAllow` extra。不解 autoAllow 数组 / protocolRevisions 数组 / argv / fingerprint / snapshot。不发明 `MCP_CONFIG_INVALID`。不调用 001-C～G 产品。focused 12/12，CORE 回归 11/11，LOCAL 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-21-018` / `CTR-ITEM-21-022`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001-A / 001-B 整页或 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready。

`WO-ITEM-21-001-TOOL` 已 `ready / done / accepted`：Domain `validateMcpToolSnapshotCoreV1`。闭集 `{ ref, serverRef, remoteName }`。`ref` leftover 钉 ExactRef `"tool"`。`serverRef` leftover 钉 ExactRef `"mcp-server"`。`remoteName` leftover 钉 identity。`inputSchema` / `schemaFingerprint` extra。不解 schemaFingerprint 公式 / persist。不调用 CONFIG。不发明 `MCP_SNAPSHOT_INVALID`。focused 12/12，CONFIG 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-21-019` / `CTR-ITEM-21-023`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001-A / 001-B 整页或 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready。

`WO-ITEM-21-001-CAP` 已 `ready / done / accepted`：Domain `validateMcpToolSnapshotCapabilityV1`。闭集 `{ ref, serverRef, remoteName, capabilityReceiptRef }`。必须抽出 TOOL 三键。不得把 capabilityReceiptRef 喂给 TOOL。`capabilityReceiptRef` leftover 钉 ExactRef `"mcp-capability-receipt"`。`inputSchema` / `schemaFingerprint` extra。不解 schemaFingerprint 公式 / persist。不调用 CONFIG。不发明 `MCP_SNAPSHOT_INVALID`。focused 12/12，001-TOOL 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-21-020` / `CTR-ITEM-21-024`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001-A / 001-B 整页或 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready。

`WO-ITEM-21-012` 已 `ready / done`：R-F MCP module-core 收口。生产文件收入 `core/{domain,index.ts}`；无 application/ports/adapter 空壳。topology `3/3`，item-21/p0 两次 `11/110`，`ARCHITECTURE_VALID`。不解冻 001-A/B 与 002～011，不进入 M2。
