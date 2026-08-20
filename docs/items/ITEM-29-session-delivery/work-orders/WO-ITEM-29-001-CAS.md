# WO-ITEM-29-001-CAS Delivery timed mutation receipt beforeRevision 信封 Domain（无 hop / 无 persist / 无 digest）

> 本页是 ACT-ITEM-29-001 的 **001-CAS** 唯一开工入口。实现者只读本页、CTR-ITEM-29-026、公共类型 `DeliveryMutationReceipt` 的 APPLY 三键 + `beforeRevision`、已验收 [`001-APPLY`](./WO-ITEM-29-001-APPLY.md)、001-SNAPSHOT revision leftover。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, snapshot, replayed, beforeRevision }` → **必须抽出** APPLY 三键。**不是** APPLY 再包一层 snapshot。**不是** 独立 `{ beforeRevision }` wrap。**不是** hopCount。**不是** fingerprint digest。**不是** persist。**不是** 可选缺省退回 APPLY。**不是** classify 微 WO。**不得把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页标 ready。** 不得改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN / APPLY 产品函数体。不得占用 `FX-ITEM-29-001`～`025`。字母名是 **`CAS`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-29` / `ACT-ITEM-29-001` 切片 `29-001-CAS` / `CTR-ITEM-29-026` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + APPLY 11/11；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateDeliveryMutationReceiptCasV1`。**不覆盖** hop 派生 / fingerprint / persist / dispatchAttempt 数值界 / Date 比较 / 001 整页 |
| 已完成前置 | `WO-ITEM-29-001-APPLY` `done/accepted`。本刀必须调用 APPLY。不得把 `beforeRevision` 喂给 APPLY。**禁止**调用 SPAN / MUTATION / SNAPSHOT / SEAL / ENVELOPE / CORE / TIME / TTL / ENDPOINT |
| 直接后继 | leftover hop 派生 / fingerprint digest / persist / dispatchAttempt 数值界 / context / eventRefs 数组长度仍开。001 整页仍 blocked。不得把 31-001 / 20-001 / 22-001-A / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-APPLY + SNAPSHOT revision leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 四键 APPLY 三键 + `beforeRevision` leftover 钉正整数非 `-0` | **closed**（本刀 leftover 钉） |
| `02` hop 派生 / fingerprint digest / Date 先后比较 | **out of scope** |
| `03` dispatchAttempt 数值界 / persist / eventRefs 数组长度 | **out of scope** |
| `04` 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **timed mutation receipt beforeRevision 信封 Domain** 半边。不把 001 标 ready。hop / persist / fingerprint 仍开。禁止独立 `{ beforeRevision }` wrap。禁止可选缺省退回 APPLY（缺 `beforeRevision` 必须 `DELIVERY_INVALID`，不得当 APPLY 成功）。禁止发明 `DELIVERY_CAS_INVALID`。禁止发明 `DELIVERY_RECEIPT_INVALID`。禁止 `new Date`。禁止调用 SPAN / MUTATION / SNAPSHOT / SEAL。caller 不得提交 hopCount。

APPLY 已收口三键，把 `beforeRevision` 当 extra。公共类型写 `beforeRevision?: number`。本刀 leftover 钉正整数 `1..2147483647` 非 `-0`。本刀独立可观察：APPLY 合法三键对本刀非法。本刀合法四键对 APPLY 非法。

## 1. 功能与目标

给 Delivery timed mutation receipt 一条同步 Domain：closed `{ schemaVersion, snapshot, replayed, beforeRevision }` → 冻结四键信封或稳定错误。不读 hop，不 persist，不算 digest。

### 1.1 leftover 钉

根闭集恰好四键：`schemaVersion`、`snapshot`、`replayed`、`beforeRevision`。

优先级：根信封 → 抽出 APPLY 三键 → `validateDeliveryMutationReceiptTimedV1` → leftover 钉 `beforeRevision` 正整数非 `-0`。

- **必须**调用 `validateDeliveryMutationReceiptTimedV1`。只传 APPLY 三键。APPLY / SPAN / MUTATION 错误原样返回。**禁止**把 `beforeRevision` 喂给 APPLY
- **禁止**把同一根对象整包喂给 APPLY。这不是薄 concat
- **禁止**独立闭集 `{ beforeRevision }`（数值 wrap 过薄）。**禁止**独立 APPLY 三键 wrap（APPLY 已验收）
- `beforeRevision` leftover 钉整数 `1..2147483647` 非 `-0`：`typeof === "number"`，`Number.isInteger`，`Number.isSafeInteger`，`!Object.is(value, -0)`，`value >= 1`，`value <= 2147483647`。**不**当 string。**不**允许 `0`。数字字面不得下划线
- extra-key including `commandFingerprint` / `eventRefs` / `dispatchAttempt` / `terminalReceiptRef` / `hopCount` / `createdAt` / `context` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `DELIVERY_INVALID`
- APPLY 合法三键缺 `beforeRevision` → 本刀 `DELIVERY_INVALID`（APPLY 会接受；本刀独立可观察）
- 本刀合法四键对 APPLY 非法（APPLY extra `beforeRevision`）
- 不发明 `DELIVERY_CAS_INVALID` / `DELIVERY_RECEIPT_INVALID` / `DELIVERY_MUTATION_INVALID`
- **禁止** leftover 钉 hopCount 数值界、dispatchAttempt 数值界、fingerprint digest、eventRefs 数组长度
- **禁止**调用 `validateDeliverySnapshotTimedV1` / `validateDeliveryMutationReceiptCoreV1` / `validateDeliverySnapshotCoreV1` / `validateDeliveryEnvelopeSealV1` / `validateDeliveryEnvelopeDraftV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain`
- nested ExactRef 读取走 APPLY，本刀不另读 ExactRef

缺必填 → `DELIVERY_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, snapshot, replayed, beforeRevision } }`，递归 freeze。APPLY 三键用 APPLY frozen value。成功值不得含 `commandFingerprint` / `hopCount`。

### 1.2 非目标

hop 派生；fingerprint；persist；dispatchAttempt 数值界；独立 `{ beforeRevision }`；APPLY wrap；001 整页。

## 2. 必要背景与系统边界

公共类型已写 `beforeRevision?: number`。本刀只验收带 beforeRevision 的 receipt 变体；缺省不得退回 APPLY。架构 `classifyPath` 只认 `delivery/domain/`。caller 不得提交 hopCount。

## 3. 架构位置与调用链

```text
validateDeliveryMutationReceiptCasV1({ schemaVersion, snapshot, replayed, beforeRevision })
→ 根四键
→ validateDeliveryMutationReceiptTimedV1(APPLY 三键)
→ integer beforeRevision
→ freeze 或 APPLY 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`DeliveryMutationReceipt` APPLY 三键 + `beforeRevision`；001-APPLY；001-SNAPSHOT revision leftover；CTR-ITEM-29-001 `DELIVERY_INVALID`。禁止发明 `DELIVERY_CAS_INVALID`。禁止占用 `FX-ITEM-29-001`～`025`。禁止调用 SPAN / MUTATION / SNAPSHOT / SEAL / ENVELOPE 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-29-session-delivery/contract.md
docs/items/ITEM-29-session-delivery/behavior.md
docs/items/ITEM-29-session-delivery/README.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-APPLY.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-CAS.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/delivery/domain/mutation-receipt-cas.ts
packages/sdk/test/fixtures/item-29/mutation-receipt-cas.v1.json
packages/sdk/test/item-29/p0/mutation-receipt-cas.test.ts
```

禁止改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN / APPLY 产品函数体。禁止占用 `FX-ITEM-29-001`～`025`。禁止把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain`。禁止改 ITEM-20 文档或 `skill/domain` 产品。

禁止键：`commandFingerprint` / `eventRefs` / `dispatchAttempt` / `terminalReceiptRef` / `hopCount` / `createdAt` / `context` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-29-026

**Surface：** `packages/sdk/src/delivery/domain/mutation-receipt-cas.ts#validateDeliveryMutationReceiptCasV1`。无 public export。

**输入 / 输出：** closed 四键 → frozen APPLY 三键 + `beforeRevision`。

**稳定错误：** `DELIVERY_INVALID` 及 APPLY 原样码。本切片不发 `DELIVERY_CAS_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-29-026`。001-APPLY 回归。不要冻 001 整页。

**版本：** `1`。hop / fingerprint / persist / dispatchAttempt / 独立 `{ beforeRevision }` / 整包喂 APPLY / 缺 beforeRevision 缺省退回 APPLY / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不派生 hop。不比较先后。

## 7. 验收

`mutation-receipt-cas.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-29-026",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | APPLY 合法三键 + `beforeRevision=1` → `ok` |
| `extra-fingerprint` | 根含 `commandFingerprint` → `DELIVERY_INVALID` |
| `extra-hop` | 根含 `hopCount` → `DELIVERY_INVALID` |
| `missing-revision` | 无 `beforeRevision`（APPLY 三键）→ `DELIVERY_INVALID` |
| `missing-replayed` | 无 `replayed` → `DELIVERY_INVALID` |
| `wrong-schema` | `schemaVersion="1"` → `DELIVERY_INVALID` |
| `extra-root` | 根含 `persist` → `DELIVERY_INVALID` |
| `zero-revision` | `beforeRevision=0` → `DELIVERY_INVALID` |

另证：源码含 `validateDeliveryMutationReceiptTimedV1` 调用；不得含 `validateDeliverySnapshotTimedV1` / `validateDeliveryMutationReceiptCoreV1` / `validateDeliverySnapshotCoreV1` / `validateDeliveryEnvelopeSealV1` / `validateDeliveryEnvelopeDraftV1` / `new Date` / `DELIVERY_CAS_INVALID` / `DELIVERY_RECEIPT_INVALID` / `sha256Digest` / `from "../../host` / `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain`。001-APPLY 回归仍绿。APPLY 合法三键对本刀非法。本刀合法四键对 APPLY 非法。`beforeRevision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-29/p0/mutation-receipt-cas.test.ts packages/sdk/test/item-29/p0/mutation-receipt-timed.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/delivery/domain/mutation-receipt-cas.ts packages/sdk/test/item-29/p0/mutation-receipt-cas.test.ts
git diff --check -- packages/sdk/src/delivery/domain/mutation-receipt-cas.ts packages/sdk/test/fixtures/item-29/mutation-receipt-cas.v1.json packages/sdk/test/item-29/p0/mutation-receipt-cas.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 APPLY；抽出子集，不整包喂；不 persist / digest / Date；不发明 `DELIVERY_CAS_INVALID`；缺 beforeRevision 不得退回 APPLY；不解 hop
- [x] legal-min 合法；extra fingerprint/hop/root；missing-revision / missing-replayed / wrong-schema / zero-revision 为 `DELIVERY_INVALID`
- [x] 不改 APPLY / SPAN / MUTATION 产品；29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 hop 派生 / fingerprint digest / 独立 `{ beforeRevision }` / 整包喂 APPLY / 缺 beforeRevision 缺省退回 APPLY / 把 29-001 或 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 页首为 ready。
