# ITEM-24-observability-quality

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

发布治理只运行 current requirements/Item/WO/code/tests/Git/CI/consumer/Host 的直接检查；本 Item 不建立独立 trace、acceptance、signature 或归档体系。CompletionEvidence、audit receipt 与安全事件仍是 Runtime 功能合同，不受该治理简化影响。

OBS-M2 第一份纯 Domain 切片 `WO-ITEM-24-001-A` 已 `done / accepted`：SafeEvent/Audit/unknown 投影、recursive deny-key、10-row owned catalog 与 `FX-ITEM-24-011` 16 行字面 oracle。focused 7/7，fresh review Blocker/P1=`0/0`。它不关闭整个 `OBS-M2` 门；secret-scan / release-check / Eval / Card / Port / sink 仍按 JIT 后继 WO 冻结。

`WO-ITEM-24-001-C` 已 `ready / done / accepted`：纯 Domain `classifyPrivacyProfileV1`（`standard|private`）。focused 7/7，001-A 回归 7/7，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-24-012`。不得把 001-B / 009 整页 / 010-B 标 ready。

`WO-ITEM-24-001-D` 已 `ready / done / accepted`：纯 Domain `classifyAuditGateV1`（`auditBeforeCommit|auditAfterCommitRecoverable`）。focused 7/7，001-C 回归 7/7，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-24-013`。不得把 001-B / 009 整页 / 010-B 标 ready。

`WO-ITEM-24-001-E` 已 `ready / done / accepted`：纯 Domain `classifyCriticalAuditKindV1`（15 字面，无 unknown）。focused 21/21，001-D 回归 7/7，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-24-014`。不得把 001-B / 009 整页 / 010-B 标 ready。不得从 `kind` 推断 auditKind。24 leftover 高价值闭集（privacy / auditGate / auditKind）已抽完；不再切 projectionKind / health。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-24-001-A](./work-orders/WO-ITEM-24-001-A.md) | `ready` | `done` |
| 1C | [WO-ITEM-24-001-C](./work-orders/WO-ITEM-24-001-C.md) | `ready` | `done` |
| 1D | [WO-ITEM-24-001-D](./work-orders/WO-ITEM-24-001-D.md) | `ready` | `done` |
| 1E | [WO-ITEM-24-001-E](./work-orders/WO-ITEM-24-001-E.md) | `ready` | `done` |
| 2 | [WO-ITEM-24-001-B](./work-orders/WO-ITEM-24-001-B.md) | `incomplete` | `blocked` |
| 3 | [WO-ITEM-24-002-A](./work-orders/WO-ITEM-24-002-A.md) | `ready` | `done` |
| 4 | [WO-ITEM-24-002-B](./work-orders/WO-ITEM-24-002-B.md) | `incomplete` | `blocked` |
| 4C | [WO-ITEM-24-002-C](./work-orders/WO-ITEM-24-002-C.md) | `ready` | `done` |
| 5 | [WO-ITEM-24-003](./work-orders/WO-ITEM-24-003.md) | `ready` | `done` |
| 6 | [WO-ITEM-24-004-A](./work-orders/WO-ITEM-24-004-A.md) | `ready` | `done` |
| 7 | [WO-ITEM-24-004-B](./work-orders/WO-ITEM-24-004-B.md) | `incomplete` | `blocked` |
| 8 | [WO-ITEM-24-005](./work-orders/WO-ITEM-24-005.md) | `ready` | `done` |
| 9 | [WO-ITEM-24-006](./work-orders/WO-ITEM-24-006.md) | `incomplete` | `blocked` |
| 10 | [WO-ITEM-24-007](./work-orders/WO-ITEM-24-007.md) | `incomplete` | `blocked` |
| 11 | [WO-ITEM-24-008](./work-orders/WO-ITEM-24-008.md) | `ready` | `done` |
| 12 | [WO-ITEM-24-009](./work-orders/WO-ITEM-24-009.md) | `ready` | `done` |
| 12A | [WO-ITEM-24-009-A](./work-orders/WO-ITEM-24-009-A.md) | `ready` | `done` |
| 12B | [WO-ITEM-24-009-B](./work-orders/WO-ITEM-24-009-B.md) | `ready` | `done` |
| 13 | [WO-ITEM-24-010-A](./work-orders/WO-ITEM-24-010-A.md) | `ready` | `done` |
| 14 | [WO-ITEM-24-010-B](./work-orders/WO-ITEM-24-010-B.md) | `incomplete` | `blocked` |
| 15 | [WO-ITEM-24-011](./work-orders/WO-ITEM-24-011.md) | `incomplete` | `blocked` |
| 16 | [WO-ITEM-24-012](./work-orders/WO-ITEM-24-012.md) | `incomplete` | `blocked` |
| 17 | [WO-ITEM-24-013-A](./work-orders/WO-ITEM-24-013-A.md) | `incomplete` | `blocked` |
| 18 | [WO-ITEM-24-013-B](./work-orders/WO-ITEM-24-013-B.md) | `incomplete` | `blocked` |
| 19 | [WO-ITEM-24-014](./work-orders/WO-ITEM-24-014.md) | `ready` | `done` |
| 20 | [WO-ITEM-24-015](./work-orders/WO-ITEM-24-015.md) | `ready` | `done` |
| 21 | [WO-ITEM-24-016](./work-orders/WO-ITEM-24-016.md) | `ready` | `done` |
| 22 | [WO-ITEM-24-017](./work-orders/WO-ITEM-24-017.md) | `ready` | `done` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

`WO-ITEM-24-004-A` 已 `done/accepted`：生产 `createRedactionService` / `redactSync` 实现 `RedactorPort`。focused 5/5，predecessor core-schema+ports 16/16。fresh review Blocker/P1=`0/0`。不关 `OBS-M2` 全门；004-B / 009 仍 blocked。

`WO-ITEM-24-005` 已 `done/accepted`：内部 `createErrorCatalogService` 索引 10 个 `OBS_*`。focused 7/7，001-A/004-A 回归 12/12。不实现 public `listErrors`，不关 `OBS-M2`。

`WO-ITEM-24-008` 已 `done/accepted`：Memory append-only `AuditSinkPort` + best-effort `TelemetrySinkPort`。focused 8/8，003/002-A 回归 19/19。review Blocker/P1=`0/0`。`auditBeforeCommit` 无 durable receipt → 经 003 的业务 commit=0。不实现 Host journal，不关 `OBS-M2`。006/007/009 仍 blocked。

`WO-ITEM-24-009-A` 已 `done/accepted`：只读 `classifySecretScanV1`。focused 8/8，001-A/004-A 回归 12/12。review Blocker/P1=`0/0`。不把 009 整页标 ready。

`WO-ITEM-24-009-B` 已 `done/accepted`：Memory drift-safe decision receipt。focused 7/7，009-A 回归 8/8。review Blocker/P1=`0/0`。不实现 ITEM-13 写闸，不把 009 整页标 ready。

`WO-ITEM-24-002-C` 已 `done/accepted`：SecretScanner Port 包装 009-B issuer。focused 3/3，009-B/002-A 回归 16/16。review Blocker/P1=`0/0`。不实现 002-B Eval，不把 009 整页标 ready。

写前扫描 Memory 纵切已闭合（classify → receipt → Port）。`WO-ITEM-24-009` leftover Host-known 表已 `ready / done`（CTR-ITEM-24-017 / FX-ITEM-24-015）。本页 leftover remaining unique 已 `ready / done`：crate-internal 九键 fingerprint bind + `lookup_allow_bound`（CTR-ITEM-24-020 / FX-ITEM-24-017）。focused 5/5，file-write 12/12，`ARCHITECTURE_VALID`。无 Tauri command。13-004 leftover 已消费 HOLD hash。生产 plant / ResultResource pending / warn override 仍后继。禁止 `009-C`。不得把 Memory receipt 当 Host journal。不得把 13-004 / 010-B / 12-005 / 03-010 整页标 ready。

`WO-ITEM-24-010-A` 已 `done/accepted`：Memory 五键装配。focused 7/7。不把 009 整页或 010-B 标 ready。

`WO-ITEM-24-014` 已 `ready / done`：R-F Observability module-core 收口。生产文件收入 `core/{domain,application,ports,index.ts}`；Memory sink 留 adapters。topology `3/3`，item-24 两次 `14/109`，`ARCHITECTURE_VALID`。不解冻 001-B/002-B/004-B/006/007/009 整页/010-B～013，不进入 M2。

`WO-ITEM-24-015` 已 `ready / done / accepted`：OBS-M2 直接门。closed `M2GateReceiptV1`，judge 16/16，fresh review `ACCEPT 0/0/4`。overall `state=not_run`：static/unit/composition/inspect/review pass；RC/clean-consumer `TOOLCHAIN_UNAVAILABLE` / `CONSUMER_PREREQUISITE`；Host/Provider `not_run`。不把 M2 milestone 标 completed。不实现业务。

`WO-ITEM-24-016` 已 `ready / done / accepted`：OBS-M3 直接门。closed `M3GateReceiptV1`，judge 11/11，fresh review Contract `ACCEPT 0/0/3`、implementation `ACCEPT 0/0/3`。overall `state=not_run`：static/unit/composition/inspect/review pass；RC/clean-consumer `TOOLCHAIN_UNAVAILABLE` / `CONSUMER_PREREQUISITE`；Host/Provider `not_run`。不把 M3 milestone 标 completed。不实现业务。不得占用 CTR-ITEM-24-022。

`WO-ITEM-24-017` 已 `ready / done / accepted` revision 1：OBS-M3 inspect leftover-pin Runtime Core。`CTR-ITEM-24-024` 要求 `createM3StartSourceV1`；`workspaceLink` leftover-pin `(?:^|[^A-Za-z])(?:file|workspace):`。Contract r1 `ACCEPT 0/0/0`，implementation `ACCEPT 0/0/2`。不改 21-row catalog。不把 01-014/01-015/08-006 leftover 标 ready。不声称 OBS-M3 overall pass 直到重跑。
