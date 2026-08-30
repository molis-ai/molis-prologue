# ITEM-29-session-delivery

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-29-001](./work-orders/WO-ITEM-29-001.md) | `incomplete` | `blocked` |
| 1A | [WO-ITEM-29-001-A](./work-orders/WO-ITEM-29-001-A.md) | `ready` | `done` |
| 1B | [WO-ITEM-29-001-B](./work-orders/WO-ITEM-29-001-B.md) | `ready` | `done` |
| 1ENDPOINT | [WO-ITEM-29-001-ENDPOINT](./work-orders/WO-ITEM-29-001-ENDPOINT.md) | `ready` | `done` |
| 1CORE | [WO-ITEM-29-001-CORE](./work-orders/WO-ITEM-29-001-CORE.md) | `ready` | `done` |
| 1ENVELOPE | [WO-ITEM-29-001-ENVELOPE](./work-orders/WO-ITEM-29-001-ENVELOPE.md) | `ready` | `done` |
| 1SNAPSHOT | [WO-ITEM-29-001-SNAPSHOT](./work-orders/WO-ITEM-29-001-SNAPSHOT.md) | `ready` | `done` |
| 1MUTATION | [WO-ITEM-29-001-MUTATION](./work-orders/WO-ITEM-29-001-MUTATION.md) | `ready` | `done` |
| 1TIME | [WO-ITEM-29-001-TIME](./work-orders/WO-ITEM-29-001-TIME.md) | `ready` | `done` |
| 1TTL | [WO-ITEM-29-001-TTL](./work-orders/WO-ITEM-29-001-TTL.md) | `ready` | `done` |
| 1SEAL | [WO-ITEM-29-001-SEAL](./work-orders/WO-ITEM-29-001-SEAL.md) | `ready` | `done` |
| 1SPAN | [WO-ITEM-29-001-SPAN](./work-orders/WO-ITEM-29-001-SPAN.md) | `ready` | `done` |
| 1APPLY | [WO-ITEM-29-001-APPLY](./work-orders/WO-ITEM-29-001-APPLY.md) | `ready` | `done` |
| 1CAS | [WO-ITEM-29-001-CAS](./work-orders/WO-ITEM-29-001-CAS.md) | `ready` | `done` |
| 1TERM | [WO-ITEM-29-001-TERM](./work-orders/WO-ITEM-29-001-TERM.md) | `ready` | `done` |
| 1REPLY | [WO-ITEM-29-001-REPLY](./work-orders/WO-ITEM-29-001-REPLY.md) | `ready` | `done` |
| 1LINK | [WO-ITEM-29-001-LINK](./work-orders/WO-ITEM-29-001-LINK.md) | `ready` | `done` |
| 1PARENT | [WO-ITEM-29-001-PARENT](./work-orders/WO-ITEM-29-001-PARENT.md) | `ready` | `done` |
| 1JOIN | [WO-ITEM-29-001-JOIN](./work-orders/WO-ITEM-29-001-JOIN.md) | `ready` | `done` |
| 1ATTEMPT | [WO-ITEM-29-001-ATTEMPT](./work-orders/WO-ITEM-29-001-ATTEMPT.md) | `ready` | `done` |
| 1CLAIM | [WO-ITEM-29-001-CLAIM](./work-orders/WO-ITEM-29-001-CLAIM.md) | `ready` | `done` |
| 1ACK | [WO-ITEM-29-001-ACK](./work-orders/WO-ITEM-29-001-ACK.md) | `ready` | `done` |
| 1TIE | [WO-ITEM-29-001-TIE](./work-orders/WO-ITEM-29-001-TIE.md) | `ready` | `done` |
| 1CTX | [WO-ITEM-29-001-CTX](./work-orders/WO-ITEM-29-001-CTX.md) | `ready` | `done` |
| 2 | [WO-ITEM-29-002](./work-orders/WO-ITEM-29-002.md) | `incomplete` | `blocked` |
| 3 | [WO-ITEM-29-003](./work-orders/WO-ITEM-29-003.md) | `incomplete` | `blocked` |
| 4 | [WO-ITEM-29-004-A](./work-orders/WO-ITEM-29-004-A.md) | `incomplete` | `blocked` |
| 5 | [WO-ITEM-29-004-B](./work-orders/WO-ITEM-29-004-B.md) | `incomplete` | `blocked` |
| 6 | [WO-ITEM-29-005](./work-orders/WO-ITEM-29-005.md) | `incomplete` | `blocked` |
| 7 | [WO-ITEM-29-006](./work-orders/WO-ITEM-29-006.md) | `incomplete` | `blocked` |
| 8 | [WO-ITEM-29-007](./work-orders/WO-ITEM-29-007.md) | `incomplete` | `blocked` |
| 9 | [WO-ITEM-29-008](./work-orders/WO-ITEM-29-008.md) | `incomplete` | `blocked` |
| 10 | [WO-ITEM-29-009](./work-orders/WO-ITEM-29-009.md) | `incomplete` | `blocked` |
| 11 | [WO-ITEM-29-010-A](./work-orders/WO-ITEM-29-010-A.md) | `incomplete` | `blocked` |
| 12 | [WO-ITEM-29-010-B](./work-orders/WO-ITEM-29-010-B.md) | `incomplete` | `blocked` |
| 13 | [WO-ITEM-29-011](./work-orders/WO-ITEM-29-011.md) | `incomplete` | `blocked` |
| 14 | [WO-ITEM-29-012](./work-orders/WO-ITEM-29-012.md) | `incomplete` | `blocked` |
| 15 | [WO-ITEM-29-013-A](./work-orders/WO-ITEM-29-013-A.md) | `incomplete` | `blocked` |
| 16 | [WO-ITEM-29-013-B](./work-orders/WO-ITEM-29-013-B.md) | `incomplete` | `blocked` |
| 17 | [WO-ITEM-29-014](./work-orders/WO-ITEM-29-014.md) | `incomplete` | `blocked` |
| 18 | [WO-ITEM-29-015](./work-orders/WO-ITEM-29-015.md) | `ready` | `done` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

`WO-ITEM-29-001-A` 已 `ready / done / accepted`：纯 Domain `validateDeliveryEnvelopeShapeV1`（kind × body/inject 界限）。focused 9/9，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-29-014`。不得把 001 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-29-001-B` 已 `ready / done / accepted`：纯 Domain `classifyDeliveryTransitionV1`（15 骨架边 × kind occupancy）。focused 9/9，001-A 回归 9/9，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-29-015`。不得把 001 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-29-001-ENDPOINT` 已 `ready / done / accepted`：Domain `validateDeliveryEndpointV1`。`session|agent-run` + ExactRef leftover。未知 kind extra 为 `DELIVERY_INVALID`。坏 ref 为 `DELIVERY_REF_INVALID`。不解 hop / fingerprint。focused 11/11，001-A 回归 9/9，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-29-016` / `CTR-ITEM-29-016`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页标 ready。

`WO-ITEM-29-001-CORE` 已 `ready / done / accepted`：Domain `validateDeliveryEnvelopeCoreV1`。闭集 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId }`。必须抽出 `{ endpoint: source }` 与 `{ endpoint: recipient }` 调用 ENDPOINT。不得把 `owner` / `hopCount` 喂给 ENDPOINT。ENDPOINT 合法 `{ endpoint }` 缺 CORE 为 `DELIVERY_INVALID`。`schemaVersion` leftover 钉数字 `1`。`deliveryRef` leftover 钉 ExactRef `"delivery"`。`owner` leftover 钉 identity `{ appId, ownerSubjectId }`。`correlationId` leftover 钉 identity。`hopCount` / `createdAt` / `kind` / `body` extra。不解 hop 派生 / fingerprint / persist。不发明 `DELIVERY_ENVELOPE_INVALID`。不调用 001-A / 001-B。focused 12/12，ENDPOINT 回归 11/11，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-29-017` / `CTR-ITEM-29-017`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 31-001 / 20-001 / 10-002 / 08-004 标 ready。

`WO-ITEM-29-001-ENVELOPE` 已 `ready / done / accepted`：Domain `validateDeliveryEnvelopeDraftV1`。根允许 CORE 六键 + `kind` + `body` + `injectedItems`。必须抽出 CORE 六键调用 CORE。必须抽出 `{ kind, body? injectedItems? }` 调用 001-A。不得把 `kind`/`body` 喂给 CORE。不得把 `owner` 喂给 001-A。CORE 合法六键缺 `kind` 为 `DELIVERY_INVALID`。001-A 合法 shape 缺 CORE 为 `DELIVERY_INVALID`。`hopCount` / `createdAt` / `context` / `labels` extra。不解 hop 派生 / fingerprint / persist。不发明 `DELIVERY_ENVELOPE_INVALID`。focused 13/13，CORE 回归 12/12，001-A 回归 9/9，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-29-018` / `CTR-ITEM-29-018`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 31-001 / 20-001 / 10-002 / 08-004 标 ready。

`WO-ITEM-29-001-SNAPSHOT` 已 `ready / done / accepted`：Domain `validateDeliverySnapshotCoreV1`。闭集 `{ envelope, state, revision }`。必须抽出 `envelope` 调用 ENVELOPE。`state` leftover 钉九字面。`revision` leftover 钉正整数非 `-0`。`dispatchAttempt` extra。不解 hop / fingerprint / persist。不发明 `DELIVERY_SNAPSHOT_INVALID`。不另建 classify。focused 13/13，ENVELOPE 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-29-019` / `CTR-ITEM-29-019`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 31-001 / 20-001 / 10-002 / 08-004 标 ready。

`WO-ITEM-29-001-MUTATION` 已 `ready / done / accepted`：Domain `validateDeliveryMutationReceiptCoreV1`。闭集 `{ schemaVersion, snapshot, replayed }`。必须抽出 SNAPSHOT 三键。`schemaVersion` leftover 钉数字 `1`。`replayed` leftover 钉 boolean。`commandFingerprint` / `eventRefs` extra。不解 hop / fingerprint digest / persist。不调用 ENVELOPE / CORE。不发明 `DELIVERY_RECEIPT_INVALID`。focused 12/12，001-SNAPSHOT 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-29-020` / `CTR-ITEM-29-020`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 31-001 / 20-001 / 22-001-A / 23-001-A 标 ready。

`WO-ITEM-29-001-TIME` 已 `ready / done / accepted`：Domain `validateDeliveryEnvelopeTimeV1`。闭集 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt }`。必须抽出 CORE 六键。`createdAt` leftover 钉 identity。`expiresAt` / `hopCount` extra。不解 Date / hop 派生 / persist。不调用 ENVELOPE。不发明 `DELIVERY_TIME_INVALID`。focused 12/12，001-CORE 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-29-021` / `CTR-ITEM-29-021`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 31-001 / 20-001 / 22-001-A / 23-001-A 标 ready。

`WO-ITEM-29-001-TTL` 已 `ready / done / accepted`：Domain `validateDeliveryEnvelopeTtlV1`。闭集 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt }`。必须抽出 TIME 七键。`expiresAt` leftover 钉 identity。`hopCount` extra。不解 Date / hop 派生 / persist。不调用 CORE / ENVELOPE。不发明 `DELIVERY_TTL_INVALID`。focused 12/12，001-TIME 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-29-022` / `CTR-ITEM-29-022`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 31-001 / 20-001 / 22-001-A / 23-001-A 标 ready。

`WO-ITEM-29-001-SEAL` 已 `ready / done / accepted`：Domain `validateDeliveryEnvelopeSealV1`。根允许 TTL 八键 + `kind` + `body` + `injectedItems`。必须抽出 TTL 八键。必须抽出 `{ kind, body? injectedItems? }` 调用 001-A。`hopCount` / `context` extra。不解 Date / hop 派生 / persist。不调用 ENVELOPE / CORE / TIME。不发明 `DELIVERY_ENVELOPE_INVALID`。focused 11/11，001-TTL 回归 12/12，001-A 回归 9/9，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-29-023` / `CTR-ITEM-29-023`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 31-001 / 20-001 / 22-001-A / 23-001-A 标 ready。

`WO-ITEM-29-001-SPAN` 已 `ready / done / accepted`：Domain `validateDeliverySnapshotTimedV1`。闭集 `{ envelope, state, revision }`。必须抽出 `envelope` 调用 SEAL。必须抽出 SNAPSHOT 三键且 envelope 只含 ENVELOPE 子集。`dispatchAttempt` extra。不解 Date / hop 派生 / persist。不调用 ENVELOPE / CORE / TIME / TTL。不发明 `DELIVERY_SNAPSHOT_INVALID`。focused 11/11，001-SEAL 回归 11/11，001-SNAPSHOT 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-29-024` / `CTR-ITEM-29-024`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 31-001 / 20-001 / 22-001-A / 23-001-A 标 ready。

`WO-ITEM-29-001-APPLY` 已 `ready / done / accepted`：Domain `validateDeliveryMutationReceiptTimedV1`。闭集 `{ schemaVersion, snapshot, replayed }`。必须抽出 `snapshot` 调用 SPAN。必须抽出 MUTATION 三键且 snapshot 只含 SNAPSHOT 子集（envelope 为 ENVELOPE 子集，不含 createdAt/expiresAt）。`commandFingerprint` extra。不解 Date / hop 派生 / persist。不调用 SNAPSHOT / ENVELOPE / SEAL。不发明 `DELIVERY_RECEIPT_INVALID`。focused 11/11，001-SPAN 回归 11/11，001-MUTATION 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-29-025` / `CTR-ITEM-29-025`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 31-001 / 20-001 / 22-001-A / 23-001-A 标 ready。

`WO-ITEM-29-001-CAS` 已 `ready / done / accepted`：Domain `validateDeliveryMutationReceiptCasV1`。闭集 `{ schemaVersion, snapshot, replayed, beforeRevision }`。必须抽出 APPLY 三键。`beforeRevision` leftover 钉正整数非 `-0`。`commandFingerprint` extra。不解 Date / hop 派生 / persist。不调用 SPAN / MUTATION / SNAPSHOT / SEAL。不发明 `DELIVERY_CAS_INVALID`。缺 `beforeRevision` 不得退回 APPLY。focused 12/12，001-APPLY 回归 11/11，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-29-026` / `CTR-ITEM-29-026`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 31-001 / 20-001 / 22-001-A / 23-001-A 标 ready。

`WO-ITEM-29-001-TERM` 已 `ready / done / accepted`：Domain `validateDeliverySnapshotTerminalV1`。闭集 `{ envelope, state, revision, terminalReceiptRef }`。必须抽出 SPAN 三键。`terminalReceiptRef` leftover 钉 ExactRef `"delivery-receipt"`。`dispatchAttempt` / `responseRef` extra。不解 Date / hop 派生 / persist / dispatchAttempt。不调用 SNAPSHOT / SEAL / APPLY / CAS。不发明 `DELIVERY_TERMINAL_INVALID`。缺 `terminalReceiptRef` 不得退回 SPAN。focused 12/12，001-SPAN 回归 11/11，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-29-027` / `CTR-ITEM-29-027`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 31-001 / 20-001 / 22-001-A / 23-001-A 标 ready。

`WO-ITEM-29-001-REPLY` 已 `ready / done / accepted`：Domain `validateDeliverySnapshotReplyV1`。闭集 `{ envelope, state, revision, terminalReceiptRef, responseRef }`。必须抽出 TERM 四键。`responseRef` leftover 钉 ExactRef `"delivery"`。`dispatchAttempt` extra。不解 Date / hop 派生 / persist / dispatchAttempt。不调用 SPAN / SNAPSHOT / SEAL / APPLY / CAS。不发明 `DELIVERY_REPLY_INVALID`。缺 `responseRef` 不得退回 TERM。focused 12/12，001-TERM 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-29-028` / `CTR-ITEM-29-028`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 31-001 / 20-001 / 22-001-A / 23-001-A 标 ready。

`WO-ITEM-29-001-LINK` 已 `ready / done / accepted`：Domain `validateDeliveryEnvelopeLinkV1`。闭集 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, replyTo }`。必须抽出 TTL 八键。`replyTo` leftover 钉 ExactRef `"delivery"`。`hopCount` extra。`parentDeliveryRef` extra 仍为本刀 extra；wrapping leftover 已由 001-JOIN 领取。不解 Date / hop 派生 / persist。不调用 TIME / CORE / SEAL / ENVELOPE / REPLY。不发明 `DELIVERY_LINK_INVALID`。缺 `replyTo` 不得退回 TTL。focused 12/12，001-TTL 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-29-029` / `CTR-ITEM-29-029`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 31-001 / 20-001 / 22-001-A / 23-001-A 标 ready。

`WO-ITEM-29-001-PARENT` 已 `ready / done / accepted`：Domain `validateDeliveryEnvelopeParentV1`。闭集 `{ schemaVersion, deliveryRef, owner, source, recipient, correlationId, createdAt, expiresAt, parentDeliveryRef }`。必须抽出 TTL 八键。`parentDeliveryRef` leftover 钉 ExactRef `"delivery"`。`hopCount` / `replyTo` extra。`replyTo` 仍为本刀 extra。JOIN 抽出 LINK，不是 wrapping PARENT leftover-pin replyTo。不解 Date / hop 派生 / persist。不调用 LINK / TIME / CORE / SEAL / ENVELOPE / REPLY。不发明 `DELIVERY_PARENT_INVALID`。缺 `parentDeliveryRef` 不得退回 TTL。focused 13/13，001-TTL 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-29-030` / `CTR-ITEM-29-030`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 31-001 / 20-001 / 22-001-A / 23-001-A / 16-001 标 ready。

`WO-ITEM-29-001-JOIN` 已 `ready / done / accepted`：Domain `validateDeliveryEnvelopeJoinV1`。闭集 LINK 九键 + `parentDeliveryRef`。必须抽出 LINK 九键。`parentDeliveryRef` leftover 钉 ExactRef `"delivery"`。PARENT 已 leftover 钉 TTL+parentDeliveryRef 兄弟信封；JOIN 是 LINK 九键 + parentDeliveryRef。`hopCount` extra。不解 Date / hop 派生 / persist。不调用 PARENT / TTL / TIME / CORE / SEAL / ENVELOPE / REPLY / SNAPSHOT / kernel `validateExactRef`。不发明 `DELIVERY_JOIN_INVALID` / `DELIVERY_PARENT_INVALID` / `DELIVERY_LINK_INVALID`。缺 `parentDeliveryRef` 不得退回 LINK。LINK 合法九键对本刀非法。本刀合法十键对 LINK 非法。PARENT 合法九键对本刀非法。SEAL 合法 timed shape 对本刀非法。禁止 wrapping SEAL leftover-pin parentDeliveryRef。禁止 wrapping PARENT leftover-pin replyTo。禁止 dual-required。focused 12/12，001-LINK 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-29-034` / `CTR-ITEM-29-034`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 31-001 / 20-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 17-001 / 16-001 / 15-001 / 18-001 / 19-001 / 09-003 / 10-005 标 ready。

`WO-ITEM-29-001-ATTEMPT` 已 `ready / done / accepted`：Domain `validateDeliverySnapshotAttemptV1`。闭集 SPAN 三键 + `dispatchAttempt`。必须抽出 SPAN 三键。`dispatchAttempt` leftover 钉整数 `0..2147483647` 非 `-0`（`0` 合法）。`terminalReceiptRef` leftover 已由 001-CLAIM 领取。`responseRef` extra 仍为本刀 extra；wrapping leftover 已由 001-TIE 领取。不解 Date / hop 派生 / persist。不调用 TERM / REPLY / SEAL / SNAPSHOT。不发明 `DELIVERY_ATTEMPT_INVALID`。SPAN 合法三键对本刀非法。缺 `dispatchAttempt` 不得退回 SPAN。focused 13/13，001-SPAN 回归 11/11，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-29-031` / `CTR-ITEM-29-031`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 31-001 / 20-001 / 22-001-A / 23-001-A / 17-001 标 ready。

`WO-ITEM-29-001-CLAIM` 已 `ready / done / accepted`：Domain `validateDeliverySnapshotClaimV1`。闭集 ATTEMPT 四键 + `terminalReceiptRef`。必须抽出 ATTEMPT 四键。`terminalReceiptRef` leftover 钉 ExactRef `"delivery-receipt"`。`responseRef` leftover 已由 001-ACK 领取。不解 Date / hop 派生 / persist。不调用 TERM / REPLY / SPAN / SEAL / SNAPSHOT。不发明 `DELIVERY_CLAIM_INVALID`。ATTEMPT 合法四键对本刀非法。缺 `terminalReceiptRef` 不得退回 ATTEMPT。focused 12/12，001-ATTEMPT 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-29-032` / `CTR-ITEM-29-032`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 31-001 / 20-001 / 22-001-A / 23-001-A / 17-001 / 16-001 标 ready。

`WO-ITEM-29-001-ACK` 已 `ready / done / accepted`：Domain `validateDeliverySnapshotAckV1`。闭集 CLAIM 五键 + `responseRef`。必须抽出 CLAIM 五键。`responseRef` leftover 钉 ExactRef `"delivery"`。不解 Date / hop 派生 / persist。不调用 REPLY / TERM / ATTEMPT / SPAN / SEAL / SNAPSHOT。不发明 `DELIVERY_ACK_INVALID`。CLAIM 合法五键对本刀非法。缺 `responseRef` 不得退回 CLAIM。focused 12/12，001-CLAIM 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-29-033` / `CTR-ITEM-29-033`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 31-001 / 20-001 / 22-001-A / 23-001-A / 17-001 / 16-001 标 ready。

`WO-ITEM-29-001-TIE` 已 `ready / done / accepted`：Domain `validateDeliverySnapshotTieV1`。闭集 ATTEMPT 四键 + `responseRef`。必须抽出 ATTEMPT 四键。`responseRef` leftover 钉 ExactRef `"delivery"`。REPLY 已 leftover 钉 TERM+responseRef 兄弟信封；TIE 抽出 ATTEMPT，不是 wrapping REPLY leftover-pin dispatchAttempt。不是 wrapping CLAIM leftover-pin responseRef（ACK 另一闭集，不得重冻 ACK）。`terminalReceiptRef` extra。不解 Date / hop 派生 / persist。不调用 ACK / CLAIM / REPLY / TERM / SPAN / TIME / CORE / JOIN envelope / kernel `validateExactRef`。不发明 `DELIVERY_TIE_INVALID` / `DELIVERY_ACK_INVALID` / `DELIVERY_CLAIM_INVALID` / `DELIVERY_REPLY_INVALID`。缺 `responseRef` 不得退回 ATTEMPT。ATTEMPT 合法四键对本刀非法。本刀合法五键对 ATTEMPT 非法。ACK 合法六键对本刀非法。CLAIM 合法五键对本刀非法。REPLY 合法五键对本刀非法。禁止 wrapping ATTEMPT leftover-pin terminalReceiptRef。禁止 wrapping CLAIM leftover-pin responseRef。禁止 wrapping PARENT leftover-pin replyTo。禁止 wrapping ACK leftover-pin hopCount。禁止 wrapping 29-JOIN leftover-pin hopCount/fingerprint/persist。禁止 dual-required。不得 leftover 钉 hopCount / digest / Date / persist / context / labels / terminalReceiptRef。字母名是 **`TIE`**。路径 `WO-ITEM-29-001-TIE`。与 `WO-ITEM-17-001-TIE` 不同。focused 12/12，001-ATTEMPT 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-29-035` / `CTR-ITEM-29-035`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 31-001 / 20-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 17-001 / 16-001 / 15-001 标 ready。

`WO-ITEM-29-001-CTX` 已 `ready / done / accepted`：Domain `validateDeliveryEnvelopeContextV1`。闭集 JOIN 十键 + `context`。必须抽出 JOIN 十键调用 `validateDeliveryEnvelopeJoinV1`。不得把 `context` 喂给 JOIN。JOIN 合法十键缺 `context` 为 `DELIVERY_INVALID`。本刀合法十一键对 JOIN 非法。`context` leftover 钉闭集 `{ labels }`。`labels` leftover 钉最多 16 项；key UTF-8 `1..64`；value UTF-8 `1..256`；无 NUL / unpaired surrogate。空 `labels:{}` 合法。`operationRefs` extra。不解 Date / hop 派生 / persist。不调用 LINK / PARENT / TTL / TIE / kernel `validateExactRef`。不发明 `DELIVERY_CONTEXT_INVALID` / `DELIVERY_LABEL_INVALID` / `DELIVERY_JOIN_INVALID`。缺 `context` 不得退回 JOIN。缺 `parentDeliveryRef` 不得 wrapping JOIN leftover-pin context。TIE 合法五键对本刀非法。禁止 wrapping JOIN leftover-pin parentDeliveryRef。禁止 wrapping TIE leftover-pin context/labels。禁止 dual-required。不得 leftover 钉 hopCount / digest / persist / extra refs 数组。字母名是 **`CTX`**。focused 14/14，JOIN 回归 12/12，`ARCHITECTURE_VALID`。fixture `FX-ITEM-29-036` / `CTR-ITEM-29-037`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页标 ready。

`WO-ITEM-29-015` 已 `ready / done`：R-F Delivery module-core 收口。生产文件收入 `core/{domain,index.ts}`；无 application/ports/adapter 空壳。topology `3/3`，item-29/p0 两次 `23/261`，`ARCHITECTURE_VALID`。不解冻 001 整页与 002～014，不进入 M2。
