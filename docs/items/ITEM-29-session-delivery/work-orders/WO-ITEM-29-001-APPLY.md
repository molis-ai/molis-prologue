# WO-ITEM-29-001-APPLY Delivery timed mutation receipt 信封 Domain（无 hop / 无 persist / 无 Date 比较）

> 本页是 ACT-ITEM-29-001 的 **001-APPLY** 唯一开工入口。实现者只读本页、CTR-ITEM-29-025、公共类型 `DeliveryMutationReceipt` 的 `schemaVersion`/`snapshot`/`replayed`、已验收 [`001-SPAN`](./WO-ITEM-29-001-SPAN.md)、[`001-MUTATION`](./WO-ITEM-29-001-MUTATION.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, snapshot, replayed }` → **必须抽出** `snapshot` 调用 SPAN，抽出 MUTATION 三键时 `snapshot` 只含 SNAPSHOT 子集（`envelope` 为 ENVELOPE 子集：CORE 六键 + `kind` + `body`/`injectedItems`，**不含** `createdAt`/`expiresAt`）。**不是** MUTATION 再包一层。**不是** 独立 `{ snapshot }` wrap。**不是** hopCount。**不是** Date 解析器。**不是** fingerprint digest。**不是** persist。**不是** 可选 `beforeRevision` 缺省退回。**不是** classify 微 WO。**不得把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页标 ready。** 不得改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN 产品函数体。不得占用 `FX-ITEM-29-001`～`024`。字母名是 **`APPLY`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-29` / `ACT-ITEM-29-001` 切片 `29-001-APPLY` / `CTR-ITEM-29-025` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 11/11 + SPAN 11/11 + MUTATION 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateDeliveryMutationReceiptTimedV1`。**不覆盖** hop 派生 / fingerprint / persist / dispatchAttempt 数值界 / Date 比较 / 001 整页 |
| 已完成前置 | `WO-ITEM-29-001-SPAN` / `WO-ITEM-29-001-MUTATION` `done/accepted`。本刀必须调用 SPAN 与 MUTATION。不得把 `createdAt`/`expiresAt` 喂给 MUTATION。**禁止**调用 ENVELOPE / CORE / TIME / TTL / SEAL / SNAPSHOT / ENDPOINT |
| 直接后继 | leftover timed mutation receipt beforeRevision 信封已由 [`WO-ITEM-29-001-CAS`](./WO-ITEM-29-001-CAS.md) 领取。leftover hop 派生 / fingerprint digest / persist / dispatchAttempt 数值界 / context / eventRefs 数组长度仍开。001 整页仍 blocked。不得把 31-001 / 20-001 / 22-001-A / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-SPAN + 001-MUTATION；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 三键 `{ schemaVersion, snapshot, replayed }` + SPAN snapshot + MUTATION 三键（SNAPSHOT 子集） | **closed**（本刀 leftover 钉） |
| `02` hop 派生 / fingerprint digest / Date 先后比较 | **out of scope** |
| `03` dispatchAttempt 数值界 / persist / 可选 beforeRevision 缺省退回 | **out of scope** |
| `04` 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **timed mutation receipt 信封 Domain** 半边。不把 001 标 ready。hop / persist / dispatchAttempt 仍开。禁止独立 `{ snapshot }` wrap。禁止发明 `DELIVERY_RECEIPT_INVALID`。禁止调用 SNAPSHOT / ENVELOPE / SEAL。禁止 `new Date`。caller 不得提交 hopCount。禁止可选 `beforeRevision` 缺省退回 MUTATION。

MUTATION 已收口三键，把 `snapshot` 当 SNAPSHOT core（`createdAt`/`expiresAt` extra）。SPAN 已收口 timed snapshot。公共 `DeliveryMutationReceipt.snapshot` 已是 `DeliverySnapshot`（可含时间串 envelope）。本刀独立可观察：MUTATION 合法三键（SNAPSHOT envelope 无时间串）对本刀非法。SPAN 合法三键作为根对本刀非法。

## 1. 功能与目标

给 Delivery timed mutation receipt 一条同步 Domain：closed `{ schemaVersion, snapshot, replayed }` → 冻结 MUTATION 三键且 `snapshot` 为 SPAN timed snapshot，或稳定错误。不读 hop，不 persist，不比较 Date。

### 1.1 leftover 钉

根闭集恰好三键：`schemaVersion`、`snapshot`、`replayed`。

优先级：根信封 → `validateDeliverySnapshotTimedV1(snapshot)` → 从 snapshot.envelope 抽出 ENVELOPE 子集（CORE 六键 + `kind` + 实际出现的 `body`/`injectedItems`，**不含** `createdAt`/`expiresAt`）→ `validateDeliveryMutationReceiptCoreV1({ schemaVersion, snapshot: { envelope: 子集, state, revision }, replayed })`。

- **必须**调用 `validateDeliverySnapshotTimedV1`。只传根 `snapshot`。SPAN 错误原样返回。**禁止**把 `schemaVersion`/`replayed` 喂给 SPAN
- **必须**调用 `validateDeliveryMutationReceiptCoreV1`。`snapshot.envelope` 只含 ENVELOPE 子集。MUTATION 错误原样返回。**禁止**把 `createdAt`/`expiresAt` 喂给 MUTATION
- **禁止**把同一根对象整包喂给 SPAN 或 MUTATION。这不是薄 concat
- **禁止**独立闭集 MUTATION 三键（已是 MUTATION）。**禁止**独立 `{ snapshot }` wrap（已是 SPAN）
- extra-key including `commandFingerprint` / `beforeRevision` / `eventRefs` / `dispatchAttempt` / `terminalReceiptRef` / `hopCount` / `createdAt` / `context` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `DELIVERY_INVALID`
- MUTATION 合法三键（SNAPSHOT envelope 无时间串）→ 本刀 `DELIVERY_INVALID`（MUTATION 会接受；本刀独立可观察）
- SPAN 合法三键作为根 → 本刀 `DELIVERY_INVALID`（SPAN 会接受；本刀独立可观察）
- 本刀合法 timed receipt 对 MUTATION 非法（MUTATION 的 snapshot 走 SNAPSHOT，extra `createdAt`/`expiresAt`）；对 SPAN 非法（根含 `schemaVersion`/`replayed`）
- 不发明 `DELIVERY_RECEIPT_INVALID` / `DELIVERY_MUTATION_INVALID` / `DELIVERY_SNAPSHOT_INVALID`
- **禁止** leftover 钉 hopCount 数值界、dispatchAttempt 数值界、fingerprint digest、Date 先后比较、eventRefs 数组长度
- **禁止**调用 `validateDeliveryEnvelopeDraftV1` / `validateDeliveryEnvelopeSealV1` / `validateDeliveryEnvelopeTtlV1` / `validateDeliveryEnvelopeTimeV1` / `validateDeliveryEnvelopeCoreV1` / `validateDeliverySnapshotCoreV1` / `validateDeliveryEndpointV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain`
- 嵌套 ExactRef 读取走 SPAN/MUTATION，本刀不另读 ExactRef

缺必填 → `DELIVERY_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, snapshot, replayed } }`，递归 freeze。`snapshot` 用 SPAN frozen value。`schemaVersion`/`replayed` 用 MUTATION frozen value。成功值不得含 `commandFingerprint` / `dispatchAttempt` / `hopCount`。

### 1.2 非目标

hop 派生；Date 比较；fingerprint；persist；dispatchAttempt 数值界；独立 MUTATION wrap；调用 SNAPSHOT / ENVELOPE / SEAL；001 整页。

## 2. 必要背景与系统边界

`DeliverySnapshot.envelope` 已含 leftover 钉的 `createdAt`/`expiresAt`。MUTATION 把时间串当 extra。架构 `classifyPath` 只认 `delivery/domain/`。caller 不得提交 hopCount。

## 3. 架构位置与调用链

```text
validateDeliveryMutationReceiptTimedV1({ schemaVersion, snapshot, replayed })
→ 根三键
→ validateDeliverySnapshotTimedV1(snapshot)
→ validateDeliveryMutationReceiptCoreV1({ schemaVersion, snapshot: SNAPSHOT 子集, replayed })
→ freeze 或 SPAN/MUTATION 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`DeliveryMutationReceipt` 三键；001-SPAN；001-MUTATION；CTR-ITEM-29-001 `DELIVERY_INVALID`。禁止发明 `DELIVERY_RECEIPT_INVALID`。禁止占用 `FX-ITEM-29-001`～`024`。禁止调用 ENVELOPE / CORE / TIME / TTL / SEAL / SNAPSHOT / ENDPOINT 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-29-session-delivery/contract.md
docs/items/ITEM-29-session-delivery/behavior.md
docs/items/ITEM-29-session-delivery/README.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-SPAN.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-MUTATION.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-APPLY.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/delivery/domain/mutation-receipt-timed.ts
packages/sdk/test/fixtures/item-29/mutation-receipt-timed.v1.json
packages/sdk/test/item-29/p0/mutation-receipt-timed.test.ts
```

禁止改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN 产品函数体。禁止占用 `FX-ITEM-29-001`～`024`。禁止把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain`。禁止改 ITEM-20 文档或 `skill/domain` 产品。

禁止键：`commandFingerprint` / `beforeRevision` / `eventRefs` / `dispatchAttempt` / `terminalReceiptRef` / `hopCount` / `createdAt` / `context` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-29-025

**Surface：** `packages/sdk/src/delivery/domain/mutation-receipt-timed.ts#validateDeliveryMutationReceiptTimedV1`。无 public export。

**输入 / 输出：** closed 三键 → frozen `{ schemaVersion, snapshot: SPAN, replayed }`。

**稳定错误：** `DELIVERY_INVALID` 及 SPAN / MUTATION 原样码。本切片不发 `DELIVERY_RECEIPT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-29-025`。001-SPAN / 001-MUTATION 回归。不要冻 001 整页。

**版本：** `1`。hop / fingerprint / persist / dispatchAttempt / 独立 `{ snapshot }` / 整包喂 SPAN/MUTATION / 调用 SNAPSHOT/ENVELOPE/SEAL / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不派生 hop。不比较先后。

## 7. 验收

`mutation-receipt-timed.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-29-025",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | SPAN 合法 snapshot + `schemaVersion=1` + `replayed=false` → `ok` |
| `extra-fingerprint` | 根含 `commandFingerprint` → `DELIVERY_INVALID` |
| `extra-hop` | 根含 `hopCount` → `DELIVERY_INVALID` |
| `missing-expires` | snapshot 为 SNAPSHOT core（envelope 无时间串）→ `DELIVERY_INVALID` |
| `missing-replayed` | 无 `replayed` → `DELIVERY_INVALID` |
| `extra-root` | 根含 `persist` → `DELIVERY_INVALID` |
| `empty-created` | `snapshot.envelope.createdAt=""` → `DELIVERY_INVALID` |
| `extra-dispatch` | 根含 `dispatchAttempt` → `DELIVERY_INVALID` |

另证：源码含 `validateDeliverySnapshotTimedV1` 与 `validateDeliveryMutationReceiptCoreV1` 调用；不得含 `validateDeliveryEnvelopeDraftV1` / `validateDeliveryEnvelopeSealV1` / `validateDeliveryEnvelopeTtlV1` / `validateDeliveryEnvelopeTimeV1` / `validateDeliveryEnvelopeCoreV1` / `validateDeliverySnapshotCoreV1` / `validateDeliveryEndpointV1` / `new Date` / `DELIVERY_RECEIPT_INVALID` / `DELIVERY_MUTATION_INVALID` / `sha256Digest` / `from "../../host` / `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain`。001-SPAN 回归仍绿。001-MUTATION 回归仍绿。MUTATION 合法三键对本刀非法。SPAN 合法三键作为根对本刀非法。本刀合法 timed receipt 对 MUTATION 非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-29/p0/mutation-receipt-timed.test.ts packages/sdk/test/item-29/p0/snapshot-timed.test.ts packages/sdk/test/item-29/p0/mutation-receipt.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/delivery/domain/mutation-receipt-timed.ts packages/sdk/test/item-29/p0/mutation-receipt-timed.test.ts
git diff --check -- packages/sdk/src/delivery/domain/mutation-receipt-timed.ts packages/sdk/test/fixtures/item-29/mutation-receipt-timed.v1.json packages/sdk/test/item-29/p0/mutation-receipt-timed.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 SPAN 与 MUTATION；抽出子集，不整包喂；不 persist / digest / Date；不发明 `DELIVERY_RECEIPT_INVALID`；不解 hop
- [x] legal-min 合法；extra fingerprint/hop/root/dispatch；missing-expires / missing-replayed / empty-created 为 `DELIVERY_INVALID`
- [x] 不改 SPAN / MUTATION / SNAPSHOT / SEAL 产品；29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 hop 派生 / Date 比较 / 独立 `{ snapshot }` / 整包喂 SPAN/MUTATION / 调用 SNAPSHOT/ENVELOPE/SEAL / 把 29-001 或 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 页首为 ready。
