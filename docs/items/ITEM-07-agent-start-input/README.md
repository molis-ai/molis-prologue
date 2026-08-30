# ITEM-07-agent-start-input

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-07-001](./work-orders/WO-ITEM-07-001.md) | `ready` | `done` |
| 2 | [WO-ITEM-07-002](./work-orders/WO-ITEM-07-002.md) | `ready` | `done` |
| 3 | [WO-ITEM-07-003](./work-orders/WO-ITEM-07-003.md) | `ready` | `done` |
| 4 | [WO-ITEM-07-004](./work-orders/WO-ITEM-07-004.md) | `ready` | `done` |
| 5 | [WO-ITEM-07-005](./work-orders/WO-ITEM-07-005.md) | `ready` | `done` |
| 6 | [WO-ITEM-07-006](./work-orders/WO-ITEM-07-006.md) | `ready` | `done` |
| 7 | [WO-ITEM-07-007](./work-orders/WO-ITEM-07-007.md) | `ready` | `done` |
| 8 | [WO-ITEM-07-008](./work-orders/WO-ITEM-07-008.md) | `ready` | `done` |
| 9 | [WO-ITEM-07-009](./work-orders/WO-ITEM-07-009.md) | `incomplete` | `blocked` |
| 9A | [WO-ITEM-07-009-A](./work-orders/WO-ITEM-07-009-A.md) | `ready` | `done` |
| 9B | [WO-ITEM-07-009-B](./work-orders/WO-ITEM-07-009-B.md) | `ready` | `done` |
| 9C | [WO-ITEM-07-009-C](./work-orders/WO-ITEM-07-009-C.md) | `ready` | `done` |
| 9D | [WO-ITEM-07-009-D](./work-orders/WO-ITEM-07-009-D.md) | `ready` | `done` |
| 9E | [WO-ITEM-07-009-E](./work-orders/WO-ITEM-07-009-E.md) | `ready` | `done` |
| 9F | [WO-ITEM-07-009-F](./work-orders/WO-ITEM-07-009-F.md) | `ready` | `done` |
| 9G | [WO-ITEM-07-009-G](./work-orders/WO-ITEM-07-009-G.md) | `ready` | `done` |
| 9H | [WO-ITEM-07-009-H](./work-orders/WO-ITEM-07-009-H.md) | `ready` | `done` |
| 10 | [WO-ITEM-07-010](./work-orders/WO-ITEM-07-010.md) | `ready` | `done` |
| 11 | [WO-ITEM-07-011](./work-orders/WO-ITEM-07-011.md) | `ready` | `done` |
| 10COMP | [WO-ITEM-07-010-COMP](./work-orders/WO-ITEM-07-010-COMP.md) | `ready` | `done` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

WO-ITEM-07-001 已 `done/accepted`：Start/Continue closed values、canonical command 与 input fingerprint。

WO-ITEM-07-002 已 `done/accepted`：三个窄 resolver ports 与 `resolveDefaultExecutorV1`；Character 关闭或未传 `characterRef` 时 executor 为 `{kind:"default"}` 且无 synthetic Character ref。

WO-ITEM-07-003 已 `done/accepted`：纯 `mergeResolutionV1` reducer，replace/narrow 字段矩阵无权限扩张。显式 Start/Character 扩权 deny，Runtime 默认超 ceiling 只 clip。不创建 Run/receipt，不实现 current-ref。`resolveContinue` 仍归 WO-006。

WO-ITEM-07-004 已 `done / accepted`：`resolveStart` + same-kind freeze + committed receipt。CTR-008；`receipt.ref` 是 locator，不含 permission-snapshot / `operationRef`。focused 21/21。review Blocker/P1=`0/0`。

WO-ITEM-07-005 已 `done / accepted`：`verifyPreparedIntentV1`；house canonical args hash（非 JCS）；无 Date 的 `parseIsoUtcMs`；无 `expectedRunRef` 不校验 run。focused 13/13。review Blocker/P1=`0/0`。

WO-ITEM-07-006 已 `done / accepted`：纯 `mergeContinueResolutionV1`；CTR-009；`plan→build` 只验 `modeTransitionReceiptRef` own-key + kind，不读 ITEM-09、不 persist turn receipt。focused 23/23。review Blocker/P1=`0/0`。

WO-ITEM-07-007 已 `done / accepted`：bounded explanation projector；AC-14 selected/removed；不写 `public/`。focused 13/13。review Blocker/P1=`0/0`。

WO-ITEM-07-008 已 `done / accepted`：source-internal builders / conformance / mock parity。消费 001–007 reducers 与 owner fixtures；`FX-ITEM-07-004` freeze-races。`@prologue/sdk/testing` 仍不激活。

WO-ITEM-07-009 仍 `incomplete/blocked`。`BLOCK-07-009-01/02` 已关（03-010-B effort、12-001-A sandbox mode）。`WO-ITEM-07-009-A` 已 `ready / done / accepted`：闭集 profile fragment + 07-001 同构 fingerprint。focused 9/9，001 回归 9/9。`WO-ITEM-07-009-B` 已 `ready / done / accepted`：Character→Start→Runtime merge 后再 009-A。focused 8/8，009-A 回归 9/9。`WO-ITEM-07-009-C` 已 `ready / done / accepted`：parent/host/policy **deny** 求交。focused 7/7，009-A 回归 9/9，009-B 回归 8/8。不 clip。不 registry。不得把 009 整页标 ready。

`WO-ITEM-07-009-D` 已 `ready / done / accepted`：009-B merge 后再 009-C deny。focused 6/6，009-B 回归 8/8，009-C 回归 7/7。不 clip。不得把 009 整页标 ready。

`WO-ITEM-07-009-E` 已 `ready / done / accepted`：Domain `clipExecutionProfileV1`（runtime/default refinement clip）。focused 6/6，009-C 回归 7/7，009-D 回归 6/6，`ARCHITECTURE_VALID`。fixture `FX-ITEM-07-010`。不得把 009 整页标 ready。

`WO-ITEM-07-009-F` 已 `ready / done / accepted`：Application `resolveExecutionProfileReceiptV1`（009-B → 009-E → receipt 名投影）。focused 6/6，009-E 回归 6/6，009-D 回归 6/6，`ARCHITECTURE_VALID`。fixture `FX-ITEM-07-011`。不查 live registry。不得把 009 整页标 ready。

`WO-ITEM-07-009-G` 已 `ready / done / accepted`：Application `resolveExecutionProfileReceiptBindV1`（009-F + 非 live `strategy-resolution` ref）。focused 6/6，009-F 回归 6/6，`ARCHITECTURE_VALID`。fixture `FX-ITEM-07-012`。不查 live registry。不得把 009 整页标 ready。

`WO-ITEM-07-009-H` 已 `ready / done / accepted`：07 Port + Application 编排 + composition 用 015-B 实现 Port。focused 6/6，adapter 3/3，009-G 回归 6/6，`ARCHITECTURE_VALID`。fixture `FX-ITEM-07-013`。Application 不 import `composition/`。不得把 009 整页标 ready。

`WO-ITEM-01-015-F` revision 3 已 `ready/done/accepted`：009-H历史fixture中的 `run` current字面已纠正为canonical `agent-run`，legacy kind在Port调用前拒绝，focused `65/65`且fresh A级实现复核`ACCEPT 0/0/0`。它不提供current registry、Runtime/factory挂载点或run-start时序；009整页继续`incomplete/blocked`。

009 leftover remaining unique **KEEP_BLOCKED**：wrapping leftover-pin 009-H Port / 009-F fragment 当 createRuntime / `Runtime` / factory / `resolveStart` **过薄**。`BLOCK-07-009-05/06` 仍开：没有 current strategy registry getter、Runtime/factory 挂载点或 03/12 rank 表。wrapping leftover-pin 当 effort/sandbox 全序 / public facade / typed `T` **过薄**。不得发明 seam，不得再拆 classify 微 WO。禁止 `009-I`。不得占用 `FX-ITEM-07-005`。页首保持 `incomplete/blocked`。不得把 07-009 / 05-012 / 03-019 / 04-011 整页标 ready。2026-08-24 M3 leftover-check：仍 KEEP_BLOCKED（createRuntime / rank 外国 owner 未关）。

WO-ITEM-07-010 现为 `ready / done`：七键 slot DTO、canonical absent=`null`、Runtime `runtime-permission-source` singleton mint、durable `permissionComposition`、get-by-`compositionRef`。`AgentResolutionReceipt.ref` 仍是唯一 composition locator；receipt 零 `permissionSnapshotRef` / `executionPermissionSnapshotRef`。Character/Start/Skill 本切片 explicit `null`（不改 locator kind；18/20 以后填同槽）。不是 12 `issue`，不是 08 attach。不得把 12-009 / 08-011 / 10-002 / 13-004 整页标 ready。

`WO-ITEM-07-010-COMP` 已 `ready / done / accepted`：Domain `validatePermissionCompositionLocatorV1`，闭集两键 `{schemaVersion,compositionRef}`，leftover 钉 kind=`agent-resolution-receipt`。focused 12/12，`ARCHITECTURE_VALID`。fixture `FX-ITEM-07-014` / `CTR-ITEM-07-019`。独立复核 ACCEPT，Blocker/P1=`0/0`。不是 07-004 wrap，不是 slot DTO，不是 12 `issue`，不是 attach。

`WO-ITEM-07-011` 已 `ready / done / accepted`。CTR-ITEM-07-020 revision 2 / BEH-ITEM-07-018 / `FX-ITEM-07-016`。focused 11/11，004 回归 21/21。Contract review `ACCEPT 0/0/2`，implementation review `ACCEPT 0/0/3`。`createM3StartSourceV1` / `prepare` 签发闭集 bootstrap。不是 composition 接线，不是 `startAgentRunV1`，不是 08 attach。不得把 08-016 / 01-027 / 07-009 整页标 ready。
