# WO-ITEM-29-001-MUTATION Delivery mutation receipt 信封 Domain（无 fingerprint / 无 hop / 无 persist）

> 本页是 ACT-ITEM-29-001 的 **001-MUTATION** 唯一开工入口。实现者只读本页、CTR-ITEM-29-020、公共类型 `DeliveryMutationReceipt` 的 `schemaVersion`/`snapshot`/`replayed`、已验收 [`001-SNAPSHOT`](./WO-ITEM-29-001-SNAPSHOT.md)、001-CORE `schemaVersion` leftover。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, snapshot, replayed }` → **必须抽出** SNAPSHOT 三键。**不是** SNAPSHOT 再包一层。**不是** 独立 `{ snapshot }` wrap。**不是** hopCount。**不是** fingerprint digest。**不是** persist。**不是** 可选 `terminalReceiptRef` 缺省退回。**不是** classify 微 WO。**不得把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页标 ready。** 不得改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT 产品函数体。不得占用 `FX-ITEM-29-001`～`019`。字母名是 **`MUTATION`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-29` / `ACT-ITEM-29-001` 切片 `29-001-MUTATION` / `CTR-ITEM-29-020` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + SNAPSHOT 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateDeliveryMutationReceiptCoreV1`。**不覆盖** commandFingerprint / hop / eventRefs 数组 / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-29-001-SNAPSHOT` `done/accepted`。本刀必须调用 SNAPSHOT。不得把 `schemaVersion` / `replayed` 喂给 SNAPSHOT。**禁止**调用 ENVELOPE / CORE / ENDPOINT 产品 |
| 直接后继 | leftover envelope createdAt 信封已由 [`WO-ITEM-29-001-TIME`](./WO-ITEM-29-001-TIME.md) 领取。leftover timed mutation receipt 信封已由 [`WO-ITEM-29-001-APPLY`](./WO-ITEM-29-001-APPLY.md) 领取。leftover hop 派生 / fingerprint digest / persist / dispatchAttempt 数值界 / eventRefs 数组长度仍开。001 整页仍 blocked。不得把 31-001 / 20-001 / 22-001-A / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-SNAPSHOT + schemaVersion leftover + boolean leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 三键 `{ schemaVersion, snapshot, replayed }` + SNAPSHOT + schemaVersion leftover + replayed boolean | **closed**（本刀 leftover 钉） |
| `02` hopCount 派生 / fan-out / lineage service | **out of scope** |
| `03` fingerprint digest / TTL / persist / dispatchAttempt 数值界 / eventRefs 数组长度 | **out of scope** |
| `04` 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **mutation receipt 信封 Domain** 半边。不把 001 标 ready。hop / fingerprint / persist 仍开。禁止独立 `{ snapshot }` wrap。禁止发明 `DELIVERY_RECEIPT_INVALID`。禁止可选 `terminalReceiptRef` 缺省退回 SNAPSHOT。禁止发明 digest 公式。

SNAPSHOT 已收口三键，把 `dispatchAttempt` / `terminalReceiptRef` 当 extra。公共类型 `DeliveryMutationReceipt` 另有 `commandFingerprint`、可选 `beforeRevision`、`eventRefs`，digest/可选键/数组 leftover 未钉，本刀当 extra。`schemaVersion` leftover 已由 CORE 钉数字 `1`。本刀独立可观察：SNAPSHOT 合法三键对本刀非法。

## 1. 功能与目标

给 Delivery mutation receipt 一条同步 Domain：closed `{ schemaVersion, snapshot, replayed }` → 冻结三键信封或稳定错误。不读 hop，不 persist，不算 digest。

### 1.1 leftover 钉

根闭集恰好三键：`schemaVersion`、`snapshot`、`replayed`。

优先级：根信封 → leftover 钉 `schemaVersion` 数字 `1` → 抽出嵌套 SNAPSHOT 三键 → `validateDeliverySnapshotCoreV1({ envelope, state, revision })` → leftover 钉 `replayed` boolean。

- **必须**调用 `validateDeliverySnapshotCoreV1({ envelope, state, revision })`。只传 SNAPSHOT 三键。SNAPSHOT 错误原样返回。**禁止**把 `schemaVersion` / `replayed` / `commandFingerprint` 喂给 SNAPSHOT
- **禁止**把同一根对象整包喂给 SNAPSHOT。这不是薄 concat
- 嵌套 `snapshot` 闭集恰好 SNAPSHOT 三键：`envelope`、`state`、`revision`。extra 含 `dispatchAttempt` / `terminalReceiptRef` / `responseRef` / `hopCount` → `DELIVERY_INVALID`。抽出这三键再喂 SNAPSHOT
- **禁止**独立闭集 `{ snapshot }`（SNAPSHOT 已验收）
- `schemaVersion` leftover 钉恰好数字 `1`。字符串 `"1"` 非法。`-0` 非法
- `replayed` leftover 钉 `typeof === "boolean"`。`0` / `1` / `"true"` 非法
- extra-key including `commandFingerprint` / `beforeRevision` / `eventRefs` / `dispatchAttempt` / `terminalReceiptRef` / `hopCount` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `DELIVERY_INVALID`
- SNAPSHOT 合法三键出现在根（无 `schemaVersion`/`replayed`）→ 本刀 `DELIVERY_INVALID`（SNAPSHOT 会接受；本刀独立可观察）
- 本刀合法三键对 SNAPSHOT 非法（SNAPSHOT extra `schemaVersion`）
- **禁止**可选 `{ terminalReceiptRef }` 缺省退回 SNAPSHOT。嵌套 `terminalReceiptRef` extra
- 不发明 `DELIVERY_RECEIPT_INVALID` / `DELIVERY_MUTATION_INVALID`。不发 `DELIVERY_HOP_LIMIT_EXCEEDED`
- **禁止** leftover 钉 hopCount、dispatchAttempt 数值界、fingerprint tag、eventRefs 数组长度
- **禁止**调用 `validateDeliveryEnvelopeDraftV1` / `validateDeliveryEnvelopeCoreV1` / `validateDeliveryEndpointV1` / `classifyDeliveryTransitionV1` / `sha256Digest` / `new Date` / persist（ENVELOPE/CORE 只经 SNAPSHOT）
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `mcp/domain`

缺必填 → `DELIVERY_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, snapshot, replayed } }`，递归 freeze。`snapshot` 用 SNAPSHOT frozen 三键。

### 1.2 非目标

hopCount 派生；commandFingerprint digest；eventRefs 数组；persist；独立 `{ snapshot }`；可选 receipt 缺省退回；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `DeliveryMutationReceipt.schemaVersion` / `snapshot` / `replayed`。SNAPSHOT 把 dispatchAttempt/optional refs 当 extra。`commandFingerprint` 公式未钉。架构 `classifyPath` 只认 `delivery/domain/`。不 import ENVELOPE 产品。

## 3. 架构位置与调用链

```text
validateDeliveryMutationReceiptCoreV1({ schemaVersion, snapshot, replayed })
→ 根三键
→ schemaVersion === 1
→ validateDeliverySnapshotCoreV1(SNAPSHOT 三键)
→ replayed boolean
→ freeze 或 SNAPSHOT 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`DeliveryMutationReceipt` 三键；001-SNAPSHOT；001-CORE schemaVersion leftover；CTR-ITEM-29-003 `DELIVERY_INVALID`。禁止发明 `DELIVERY_RECEIPT_INVALID`。禁止占用 `FX-ITEM-29-001`～`019`。禁止调用 ENVELOPE / CORE / persist。禁止发明 digest。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-29-session-delivery/contract.md
docs/items/ITEM-29-session-delivery/behavior.md
docs/items/ITEM-29-session-delivery/README.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-SNAPSHOT.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-MUTATION.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/delivery/domain/mutation-receipt.ts
packages/sdk/test/fixtures/item-29/mutation-receipt.v1.json
packages/sdk/test/item-29/p0/mutation-receipt.test.ts
```

禁止改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT 产品函数体。禁止占用 `FX-ITEM-29-001`～`019`。禁止把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `mcp/domain`。禁止改 ITEM-20 文档或 `skill/domain` 产品。

禁止键：`commandFingerprint` / `beforeRevision` / `eventRefs` / `dispatchAttempt` / `terminalReceiptRef` / `hopCount` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-29-020

**Surface：** `packages/sdk/src/delivery/domain/mutation-receipt.ts#validateDeliveryMutationReceiptCoreV1`。无 public export。

**输入 / 输出：** closed `{ schemaVersion, snapshot, replayed }` → frozen 同三键。`snapshot` 为 SNAPSHOT 三键。

**稳定错误：** SNAPSHOT 错误原样，外加本刀 `DELIVERY_INVALID`。本切片不发 `DELIVERY_RECEIPT_INVALID` / `DELIVERY_MUTATION_INVALID` / `DELIVERY_HOP_LIMIT_EXCEEDED`。

**Mock / 消费方：** focused `FX-ITEM-29-020`。001-SNAPSHOT 回归。不要冻 001 整页。

**版本：** `1`。hop / fingerprint digest / persist / 独立 `{ snapshot }` / 整包喂 SNAPSHOT / 可选 receipt 缺省退回 / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不读 hop。不算 digest。

## 7. 验收

`mutation-receipt.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-29-020",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | SNAPSHOT 合法三键 + `schemaVersion=1` + `replayed=false` → `ok` |
| `extra-fingerprint` | 根含 `commandFingerprint` → `DELIVERY_INVALID` |
| `extra-events` | 根含 `eventRefs` → `DELIVERY_INVALID` |
| `missing-snapshot` | 无 `snapshot` → `DELIVERY_INVALID` |
| `missing-replayed` | 无 `replayed` → `DELIVERY_INVALID` |
| `extra-nested` | 嵌套 `snapshot` 含 `dispatchAttempt` → `DELIVERY_INVALID` |
| `extra-root` | 根含 `persist` → `DELIVERY_INVALID` |
| `wrong-schema` | `schemaVersion="1"` → `DELIVERY_INVALID` |

另证：源码含 `validateDeliverySnapshotCoreV1` 调用；不得含 `validateDeliveryEnvelopeDraftV1` / `validateDeliveryEnvelopeCoreV1` / `DELIVERY_RECEIPT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `mcp/domain`。001-SNAPSHOT 回归仍绿。SNAPSHOT 合法三键对本刀非法。本刀合法三键对 SNAPSHOT 非法。`snapshot.revision=-0`、`replayed=0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-29/p0/mutation-receipt.test.ts packages/sdk/test/item-29/p0/snapshot-core.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/delivery/domain/mutation-receipt.ts packages/sdk/test/item-29/p0/mutation-receipt.test.ts
git diff --check -- packages/sdk/src/delivery/domain/mutation-receipt.ts packages/sdk/test/fixtures/item-29/mutation-receipt.v1.json packages/sdk/test/item-29/p0/mutation-receipt.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 SNAPSHOT；抽出子集，不整包喂；不 persist / digest；不发明 `DELIVERY_RECEIPT_INVALID`；不调 ENVELOPE / CORE
- [x] legal-min 合法；extra fingerprint/events/nested/root；missing-snapshot / missing-replayed / wrong-schema 为 `DELIVERY_INVALID`
- [x] 不改 SNAPSHOT / ENVELOPE 产品；29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / digest 公式 / hop 派生 / 独立 `{ snapshot }` / 整包喂 SNAPSHOT / 可选 receipt 缺省退回 / 把 29-001 或 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 页首为 ready。
