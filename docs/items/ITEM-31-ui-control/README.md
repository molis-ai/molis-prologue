# ITEM-31-ui-control

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-31-001](./work-orders/WO-ITEM-31-001.md) | `incomplete` | `blocked` |
| 1A | [WO-ITEM-31-001-A](./work-orders/WO-ITEM-31-001-A.md) | `ready` | `done` |
| 1B | [WO-ITEM-31-001-B](./work-orders/WO-ITEM-31-001-B.md) | `ready` | `done` |
| 1C | [WO-ITEM-31-001-C](./work-orders/WO-ITEM-31-001-C.md) | `ready` | `done` |
| 1KINDS | [WO-ITEM-31-001-KINDS](./work-orders/WO-ITEM-31-001-KINDS.md) | `ready` | `done` |
| 1TEXT | [WO-ITEM-31-001-TEXT](./work-orders/WO-ITEM-31-001-TEXT.md) | `ready` | `done` |
| 1KEY | [WO-ITEM-31-001-KEY](./work-orders/WO-ITEM-31-001-KEY.md) | `ready` | `done` |
| 1POINTER | [WO-ITEM-31-001-POINTER](./work-orders/WO-ITEM-31-001-POINTER.md) | `ready` | `done` |
| 1NAVIGATE | [WO-ITEM-31-001-NAVIGATE](./work-orders/WO-ITEM-31-001-NAVIGATE.md) | `ready` | `done` |
| 1OBSERVE | [WO-ITEM-31-001-OBSERVE](./work-orders/WO-ITEM-31-001-OBSERVE.md) | `ready` | `done` |
| 1ACTION | [WO-ITEM-31-001-ACTION](./work-orders/WO-ITEM-31-001-ACTION.md) | `ready` | `done` |
| 1PREPARE | [WO-ITEM-31-001-PREPARE](./work-orders/WO-ITEM-31-001-PREPARE.md) | `ready` | `done` |
| 1COMMIT | [WO-ITEM-31-001-COMMIT](./work-orders/WO-ITEM-31-001-COMMIT.md) | `ready` | `done` |
| 1RECEIPT | [WO-ITEM-31-001-RECEIPT](./work-orders/WO-ITEM-31-001-RECEIPT.md) | `ready` | `done` |
| 1INTENT | [WO-ITEM-31-001-INTENT](./work-orders/WO-ITEM-31-001-INTENT.md) | `ready` | `done` |
| 1EXPIRE | [WO-ITEM-31-001-EXPIRE](./work-orders/WO-ITEM-31-001-EXPIRE.md) | `ready` | `done` |
| 1EFFECT | [WO-ITEM-31-001-EFFECT](./work-orders/WO-ITEM-31-001-EFFECT.md) | `ready` | `done` |
| 1VIEW | [WO-ITEM-31-001-VIEW](./work-orders/WO-ITEM-31-001-VIEW.md) | `ready` | `done` |
| 1SIGHT | [WO-ITEM-31-001-SIGHT](./work-orders/WO-ITEM-31-001-SIGHT.md) | `ready` | `done` |
| 1JOIN | [WO-ITEM-31-001-JOIN](./work-orders/WO-ITEM-31-001-JOIN.md) | `ready` | `done` |
| 1WAIT | [WO-ITEM-31-001-WAIT](./work-orders/WO-ITEM-31-001-WAIT.md) | `ready` | `done` |
| 1MOD | [WO-ITEM-31-001-MOD](./work-orders/WO-ITEM-31-001-MOD.md) | `ready` | `blocked` |
| 2 | [WO-ITEM-31-002](./work-orders/WO-ITEM-31-002.md) | `incomplete` | `blocked` |
| 3 | [WO-ITEM-31-003](./work-orders/WO-ITEM-31-003.md) | `incomplete` | `blocked` |
| 4 | [WO-ITEM-31-004](./work-orders/WO-ITEM-31-004.md) | `incomplete` | `blocked` |
| 5 | [WO-ITEM-31-005](./work-orders/WO-ITEM-31-005.md) | `incomplete` | `blocked` |
| 6 | [WO-ITEM-31-006](./work-orders/WO-ITEM-31-006.md) | `incomplete` | `blocked` |
| 7 | [WO-ITEM-31-007](./work-orders/WO-ITEM-31-007.md) | `ready` | `done` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

`WO-ITEM-31-001-A` 已 `ready / done / accepted`：纯 Domain `classifyUiObservationKindV1`（`dom|accessibility-tree|screenshot|window-metadata`）。focused 9/9，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-31-007`。不得把 001 整页或 10-002 / 12-005 / 13-004 / 08-004 标 ready。

`WO-ITEM-31-001-B` 已 `ready / done / accepted`：纯 Domain `classifyUiActionKindV1`（`pointer|key|text|navigate|wait`）。focused 10/10，001-A 回归 9/9，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-31-008`。不得把 001 整页或 10-002 / 12-005 / 13-004 / 08-004 标 ready。

`WO-ITEM-31-001-C` 已 `ready / done / accepted`：纯 Domain `classifyUiPointerButtonV1`（`primary|secondary`）。focused 7/7，001-B 回归 10/10，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-31-009`。不得把 001 整页或 10-002 / 12-005 / 13-004 / 08-004 标 ready。

`WO-ITEM-31-001-KINDS` 已 `ready / done / accepted`：Domain `validateUiObservationKindsV1`。必须调用 001-A。不解 bounds。不 persist。focused 10/10，001-A 回归 9/9，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-31-010` / `CTR-ITEM-31-010`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页标 ready。

`WO-ITEM-31-001-TEXT` 已 `ready / done / accepted`：Domain `validateUiActionTextV1`。必须调用 001-B。`textResourceRef` leftover 钉 `ExactRef<"result-resource">`。不解坐标。focused 10/10，001-B 回归 10/10，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-31-011` / `CTR-ITEM-31-011`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页标 ready。

`WO-ITEM-31-001-KEY` 已 `ready / done / accepted`：Domain `validateUiActionKeyV1`。必须调用 001-B。`key` leftover 钉 identity UTF-8 `1..256`。含 `modifiers` 非法。不解坐标。focused 9/9，001-B 回归 10/10，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-31-012` / `CTR-ITEM-31-012`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页标 ready。

`WO-ITEM-31-001-POINTER` 已 `ready / done / accepted`：Domain `validateUiActionPointerV1`。必须调用 001-B 与 001-C。`point.{x,y}` leftover 钉 finite number，禁止 `-0`。不发明像素上界。focused 10/10，001-B 回归 10/10，001-C 回归 7/7，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-31-013` / `CTR-ITEM-31-013`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页标 ready。

`WO-ITEM-31-001-NAVIGATE` 已 `ready / done / accepted`：Domain `validateUiActionNavigateV1`。必须调用 001-B。`url` leftover 钉 identity UTF-8 `1..256`。不发明 URL 解析器。focused 9/9，001-B 回归 10/10，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-31-014` / `CTR-ITEM-31-014`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页标 ready。

`WO-ITEM-31-001-OBSERVE` 已 `ready / done / accepted`：Domain `validateUiObserveInputV1`。必须调用 KINDS。`targetRef` leftover 钉 `ExactRef<"ui-target">`。`bounds` extra。不解 wait。focused 11/11，KINDS 回归 10/10，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-31-015` / `CTR-ITEM-31-015`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页标 ready。

`WO-ITEM-31-001-ACTION` 已 `ready / done / accepted`：Domain `validateUiActionV1`。必须调用 001-B 与 TEXT / KEY / POINTER / NAVIGATE。`wait` extra。含 `modifiers` 非法。不解 bounds。focused 10/10，001-B 回归 10/10，TEXT 10/10，KEY 9/9，POINTER 10/10，NAVIGATE 9/9，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-31-016` / `CTR-ITEM-31-016`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页标 ready。

`WO-ITEM-31-001-PREPARE` 已 `ready / done / accepted`：Domain `validateUiActionPrepareInputV1`。闭集 `{ targetRef, observationRef, action, idempotencyKey }`。必须抽出 `{ action }` 调用 ACTION。不得把 targetRef 喂给 ACTION。`targetRef` leftover 钉 ExactRef `"ui-target"`。`observationRef` leftover 钉 ExactRef `"ui-observation"`。`idempotencyKey` leftover 钉 identity。`bounds` / `abortSignal` extra。不解 wait / persist。不调用 OBSERVE。不发明 `UI_PREPARE_INVALID`。focused 12/12，001-ACTION 回归 10/10，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-31-017` / `CTR-ITEM-31-017`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 20-001 / 22-001-A / 28-001 / 23-001-A 标 ready。

`WO-ITEM-31-001-COMMIT` 已 `ready / done / accepted`：Domain `validateUiActionCommitInputV1`。闭集 `{ intentRef, grantRef, expectedTargetRevision, idempotencyKey }`。`intentRef` leftover 钉 ExactRef `"ui-action-intent"`。`grantRef` leftover 钉 ExactRef `"effect-grant"`。`expectedTargetRevision` leftover 钉正整数非 `-0`。`idempotencyKey` leftover 钉 identity。`abortSignal` extra。不解 wait / persist / grant 复验。不调用 PREPARE。不发明 `UI_COMMIT_INVALID`。focused 12/12，001-PREPARE 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-31-018` / `CTR-ITEM-31-018`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 20-001 / 22-001-A / 28-001 / 23-001-A 标 ready。

`WO-ITEM-31-001-RECEIPT` 已 `ready / done / accepted`：Domain `validateUiActionReceiptCoreV1`。闭集 `{ ref, operationRef, attemptRef, targetRef, state, safeSummary }`。四枚 ExactRef leftover。`state` leftover 钉四字面。`safeSummary` leftover 钉 identity。`effectReceiptRef` extra。`resultingObservationRef` extra 仍为本刀 extra；wrapping leftover 已由 001-JOIN 领取。extra-observe 仍为本刀 extra。不解 wait / persist。不调用 COMMIT。不发明 `UI_RECEIPT_INVALID`。focused 12/12，001-COMMIT 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-31-019` / `CTR-ITEM-31-019`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 20-001 / 22-001-A / 28-001 / 23-001-A 标 ready。

`WO-ITEM-31-001-INTENT` 已 `ready / done / accepted`：Domain `validateUiActionIntentCoreV1`。闭集 `{ ref, effectClass, permissionInputRef }`。`ref` leftover 钉 ExactRef `"ui-action-intent"`。`effectClass` leftover 钉五字面，不另建 classify。`permissionInputRef` leftover 钉 ExactRef `"permission-input"`。`fingerprint` / `preview` / `expiresAt` extra。不解 wait / persist / digest。不调用 RECEIPT / COMMIT。不发明 `UI_INTENT_INVALID`。focused 12/12，001-RECEIPT 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-31-020` / `CTR-ITEM-31-020`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 20-001 / 22-001-A / 28-001 / 23-001-A 标 ready。

`WO-ITEM-31-001-EXPIRE` 已 `ready / done / accepted`：Domain `validateUiActionIntentExpiryV1`。闭集 `{ ref, effectClass, permissionInputRef, expiresAt }`。必须抽出 INTENT 三键。`expiresAt` leftover 钉 identity。`fingerprint` / `preview` extra。不解 Date / wait / persist / digest。不调用 RECEIPT / COMMIT。不发明 `UI_EXPIRY_INVALID`。focused 12/12，001-INTENT 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-31-021` / `CTR-ITEM-31-021`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 20-001 / 22-001-A / 28-001 / 23-001-A 标 ready。

`WO-ITEM-31-001-EFFECT` 已 `ready / done / accepted`：Domain `validateUiActionReceiptEffectV1`。闭集 `{ ref, operationRef, attemptRef, targetRef, state, safeSummary, effectReceiptRef }`。必须抽出 RECEIPT 六键。`effectReceiptRef` leftover 钉 ExactRef `"effect-receipt"`。`resultingObservationRef` extra。不解 wait / persist。不调用 COMMIT / INTENT。不发明 `UI_EFFECT_INVALID`。缺 `effectReceiptRef` 不得退回 RECEIPT。focused 12/12，001-RECEIPT 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-31-022` / `CTR-ITEM-31-022`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 标 ready。

`WO-ITEM-31-001-VIEW` 已 `ready / done / accepted`：Domain `validateUiActionReceiptViewV1`。闭集 `{ ref, operationRef, attemptRef, targetRef, state, safeSummary, effectReceiptRef, resultingObservationRef }`。必须抽出 EFFECT 七键。`resultingObservationRef` leftover 钉 ExactRef `"ui-observation"`。不解 wait / persist。不调用 RECEIPT / COMMIT / INTENT。不发明 `UI_VIEW_INVALID`。缺 `resultingObservationRef` 不得退回 EFFECT。focused 12/12，001-EFFECT 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-31-023` / `CTR-ITEM-31-023`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 标 ready。

`WO-ITEM-31-001-SIGHT` 已 `ready / done / accepted`：Domain `validateUiObservationReceiptCoreV1`。闭集 `{ ref, targetRef, targetKind, targetRevision, capturedAt, safeSummary, untrusted, redactionReceiptRef }`。`ref` leftover 钉 ExactRef `"ui-observation"`。`targetRef` leftover 钉 ExactRef `"ui-target"`。`targetKind` leftover 钉 `browser|desktop`。`targetRevision` leftover 钉正整数非 `-0`。`capturedAt` / `safeSummary` leftover 钉 identity。`untrusted` leftover 钉字面 `true`。`redactionReceiptRef` leftover 钉 ExactRef `"redaction-receipt"`。`fingerprint` / `resourceRefs` extra。不解 wait / bounds / digest。不调用 VIEW / EFFECT / RECEIPT / OBSERVE。不发明 `UI_SIGHT_INVALID`。focused 12/12，001-VIEW 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-31-024` / `CTR-ITEM-31-024`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 标 ready。

`WO-ITEM-31-001-JOIN` 已 `ready / done / accepted`：Domain `validateUiActionReceiptJoinV1`。闭集 RECEIPT 六键 + `resultingObservationRef`。必须抽出 RECEIPT 六键调用 `validateUiActionReceiptCoreV1`。`resultingObservationRef` leftover 钉 ExactRef `"ui-observation"`。EFFECT 已 leftover 钉 RECEIPT+effectReceiptRef 兄弟信封；JOIN 抽出 RECEIPT，不是 wrapping RECEIPT leftover-pin effectReceiptRef。VIEW wrapping EFFECT leftover-pin resultingObservationRef 是另一闭集，不得重冻。不解 wait / bounds / persist。不调用 EFFECT / VIEW / SIGHT / COMMIT / PREPARE / ACTION / INTENT / EXPIRE / OBSERVE / kernel `validateExactRef`。不发明 `UI_JOIN_INVALID` / `UI_VIEW_INVALID` / `UI_EFFECT_INVALID`。RECEIPT 合法六键对本刀非法。本刀合法七键对 RECEIPT 非法。EFFECT 合法七键对本刀非法。VIEW 合法八键对本刀非法。缺 `resultingObservationRef` 不得退回 RECEIPT。禁止 wrapping RECEIPT leftover-pin effectReceiptRef。禁止 wrapping EFFECT leftover-pin resultingObservationRef。禁止 wrapping VIEW leftover-pin wait/bounds/fingerprint。禁止 wrapping SIGHT leftover-pin resourceRefs/fingerprint。禁止 dual-required。不得 leftover 钉 wait / bounds / modifiers / fingerprint / persist / effectReceiptRef。字母名是 **`JOIN`**。fixture `FX-ITEM-31-025` / `CTR-ITEM-31-025`。focused 12/12，001-RECEIPT 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 / 15-001 标 ready。

`WO-ITEM-31-001-WAIT` 已 `ready / done / accepted`：Domain `validateUiActionWaitV1`。必须调用 001-B。只传 `{ kind }`。`kind` 必须 `"wait"`。`timeoutMs` leftover 钉 finite number，禁止 `-0`。`condition` extra（公式未钉，禁止 leftover 钉 identity，禁止发明 wait condition dialect）。不解 modifiers / bounds / Host。不 persist。不发明 `UI_WAIT_INVALID`。不改 ACTION 产品。ACTION leftover 已列 wait 为后继 unique；wrapping ACTION leftover wait extra 当 wait Domain 不是 wrapping。wrapping KEY leftover modifiers 过薄。wrapping OBSERVE leftover bounds 过薄。字母名是 **`WAIT`**。fixture `FX-ITEM-31-026` / `CTR-ITEM-31-026`。focused 12/12，001-B 回归 10/10，ACTION 回归 10/10，isolated tsc 0，`ARCHITECTURE_VALID`。独立复核 Blocker/P1=`0/0`。不得把 001 整页或 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 / 15-001 标 ready。

`WO-ITEM-31-001-MOD` 设计已写、执行 `blocked`：Domain leftover-pin `modifiers` 信封。AGENTS.md 已停止继续拆单函数微 WO；本刀不得入 `ready/ready` 实现缓冲。不得把 001 整页或 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 / 15-001 / 12-005 / 10-002 标 ready。

`WO-ITEM-31-007` 已 `ready / done`：R-F UI-control module-core 收口。生产文件收入 `core/{domain,index.ts}`；无 application/ports/adapter 空壳。topology `3/3`，item-31/p0 两次 `21/218`，`ARCHITECTURE_VALID`。不解冻 001 整页、001-MOD 与 002～006，不进入 M2。
