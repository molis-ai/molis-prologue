# WO-ITEM-29-001-REPLY Delivery timed snapshot responseRef 信封 Domain（无 hop / 无 persist / 无 dispatchAttempt）

> 本页是 ACT-ITEM-29-001 的 **001-REPLY** 唯一开工入口。实现者只读本页、CTR-ITEM-29-028、公共类型 `DeliverySnapshot` 的 TERM 四键 + `responseRef`、已验收 [`001-TERM`](./WO-ITEM-29-001-TERM.md)、20-001-INLINE ExactRef leftover。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ envelope, state, revision, terminalReceiptRef, responseRef }` → **必须抽出** TERM 四键。**不是** TERM 再包一层 terminalReceiptRef。**不是** 独立 `{ responseRef }` wrap。**不是** hopCount。**不是** dispatchAttempt 数值界。**不是** persist。**不是** 可选缺省退回 TERM。**不是** classify 微 WO。**不得把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页标 ready。** 不得改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN / APPLY / CAS / TERM 产品函数体。不得占用 `FX-ITEM-29-001`～`027`。字母名是 **`REPLY`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-29` / `ACT-ITEM-29-001` 切片 `29-001-REPLY` / `CTR-ITEM-29-028` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + TERM 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateDeliverySnapshotReplyV1`。**不覆盖** hop 派生 / fingerprint / persist / dispatchAttempt 数值界 / Date 比较 / 001 整页 |
| 已完成前置 | `WO-ITEM-29-001-TERM` `done/accepted`。本刀必须调用 TERM。不得把 `responseRef` 喂给 TERM。**禁止**调用 SPAN / SNAPSHOT / SEAL / ENVELOPE / APPLY / MUTATION / CAS / CORE / TIME / TTL / ENDPOINT |
| 直接后继 | leftover timed snapshot dispatchAttempt 信封已由 [`WO-ITEM-29-001-ATTEMPT`](./WO-ITEM-29-001-ATTEMPT.md) 领取。leftover hop 派生 / fingerprint digest / persist / context 仍开。001 整页仍 blocked。不得把 31-001 / 20-001 / 22-001-A / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-TERM + INLINE ExactRef leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 TERM 四键 + `responseRef` ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` hop 派生 / fingerprint digest / Date 先后比较 | **out of scope** |
| `03` dispatchAttempt 数值界 / persist / context | **out of scope** |
| `04` 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **timed snapshot responseRef 信封 Domain** 半边。不把 001 标 ready。hop / persist / dispatchAttempt 仍开。禁止独立 `{ responseRef }` wrap。禁止可选缺省退回 TERM（缺 `responseRef` 必须 `DELIVERY_INVALID`，不得当 TERM 成功）。禁止发明 `DELIVERY_REPLY_INVALID`。禁止发明 `DELIVERY_SNAPSHOT_INVALID`。禁止 `new Date`。禁止调用 SPAN / SNAPSHOT / SEAL / APPLY / CAS。caller 不得提交 hopCount。

TERM 已收口四键，把 `responseRef` 当 extra。公共类型写 `responseRef?: ExactRef<"delivery">`。本刀 leftover 钉与 INLINE 同形的 `ExactRef<"delivery">`。`dispatchAttempt` extra。本刀独立可观察：TERM 合法四键对本刀非法。本刀合法五键对 TERM 非法。

## 1. 功能与目标

给 Delivery timed snapshot 一条同步 Domain：closed `{ envelope, state, revision, terminalReceiptRef, responseRef }` → 冻结五键信封或稳定错误。不读 hop，不 persist，不解 dispatchAttempt。

### 1.1 leftover 钉

根闭集恰好五键：`envelope`、`state`、`revision`、`terminalReceiptRef`、`responseRef`。

优先级：根信封 → 抽出 TERM 四键 → `validateDeliverySnapshotTerminalV1` → leftover 钉 `responseRef` ExactRef `"delivery"`。

- **必须**调用 `validateDeliverySnapshotTerminalV1`。只传 TERM 四键。TERM / SPAN 错误原样返回。**禁止**把 `responseRef` 喂给 TERM
- **禁止**把同一根对象整包喂给 TERM。这不是薄 concat
- **禁止**独立闭集 `{ responseRef }`（ExactRef wrap 过薄）。**禁止**独立 TERM 四键 wrap（TERM 已验收）
- `responseRef` leftover 钉 `ExactRef<"delivery">` 三键 `{ kind, id, revision }`：`kind==="delivery"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- extra-key including `dispatchAttempt` / `hopCount` / `createdAt` / `context` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `DELIVERY_INVALID`
- TERM 合法四键缺 `responseRef` → 本刀 `DELIVERY_INVALID`（TERM 会接受；本刀独立可观察）
- 本刀合法五键对 TERM 非法（TERM extra `responseRef`）
- 不发明 `DELIVERY_REPLY_INVALID` / `DELIVERY_SNAPSHOT_INVALID` / `DELIVERY_TERMINAL_INVALID`
- **禁止** leftover 钉 hopCount 数值界、dispatchAttempt 数值界、fingerprint digest
- **禁止**调用 `validateDeliverySnapshotTimedV1` / `validateDeliverySnapshotCoreV1` / `validateDeliveryEnvelopeSealV1` / `validateDeliveryEnvelopeDraftV1` / `validateDeliveryMutationReceiptTimedV1` / `validateDeliveryMutationReceiptCasV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain`
- TERM 四键内嵌套读取走 TERM，本刀只另读 `responseRef`

缺必填 → `DELIVERY_INVALID`。

成功 `{ status:"ok", value:{ envelope, state, revision, terminalReceiptRef, responseRef } }`，递归 freeze。TERM 四键用 TERM frozen value。`responseRef` 递归 freeze。成功值不得含 `dispatchAttempt` / `hopCount`。

### 1.2 非目标

hop 派生；fingerprint；persist；dispatchAttempt 数值界；独立 `{ responseRef }`；TERM wrap；001 整页。

## 2. 必要背景与系统边界

公共类型已写 `responseRef?: ExactRef<"delivery">`。本刀只验收带 responseRef 的 timed snapshot 变体；缺省不得退回 TERM。架构 `classifyPath` 只认 `delivery/domain/`。caller 不得提交 hopCount。

## 3. 架构位置与调用链

```text
validateDeliverySnapshotReplyV1({ envelope, state, revision, terminalReceiptRef, responseRef })
→ 根五键
→ validateDeliverySnapshotTerminalV1(TERM 四键)
→ ExactRef delivery
→ freeze 或 TERM 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`DeliverySnapshot` TERM 四键 + `responseRef`；001-TERM；20-001-INLINE ExactRef leftover；CTR-ITEM-29-001 `DELIVERY_INVALID`。禁止发明 `DELIVERY_REPLY_INVALID`。禁止占用 `FX-ITEM-29-001`～`027`。禁止调用 SPAN / SNAPSHOT / SEAL / ENVELOPE / APPLY / CAS 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-29-session-delivery/contract.md
docs/items/ITEM-29-session-delivery/behavior.md
docs/items/ITEM-29-session-delivery/README.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-TERM.md
docs/items/ITEM-29-session-delivery/work-orders/WO-ITEM-29-001-REPLY.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/delivery/domain/snapshot-reply.ts
packages/sdk/test/fixtures/item-29/snapshot-reply.v1.json
packages/sdk/test/item-29/p0/snapshot-reply.test.ts
```

禁止改 001-A / 001-B / ENDPOINT / CORE / ENVELOPE / SNAPSHOT / MUTATION / TIME / TTL / SEAL / SPAN / APPLY / CAS / TERM 产品函数体。禁止占用 `FX-ITEM-29-001`～`027`。禁止把 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain`。禁止改 ITEM-31 文档或 `ui-control/domain` 产品。

禁止键：`dispatchAttempt` / `hopCount` / `createdAt` / `context` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-29-028

**Surface：** `packages/sdk/src/delivery/domain/snapshot-reply.ts#validateDeliverySnapshotReplyV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen TERM 四键 + `responseRef`。

**稳定错误：** `DELIVERY_INVALID` 及 TERM 原样码。本切片不发 `DELIVERY_REPLY_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-29-028`。001-TERM 回归。不要冻 001 整页。

**版本：** `1`。hop / fingerprint / persist / dispatchAttempt / 独立 `{ responseRef }` / 整包喂 TERM / 缺 responseRef 缺省退回 TERM / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不派生 hop。不解 dispatchAttempt。不比较先后。

## 7. 验收

`snapshot-reply.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-29-028",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | TERM 合法四键 + `responseRef.kind="delivery"` + `id="dlv.2"` → `ok` |
| `extra-dispatch` | 根含 `dispatchAttempt` → `DELIVERY_INVALID` |
| `extra-hop` | 根含 `hopCount` → `DELIVERY_INVALID` |
| `missing-response` | 无 `responseRef`（TERM 四键）→ `DELIVERY_INVALID` |
| `missing-terminal` | 无 `terminalReceiptRef` → `DELIVERY_INVALID` |
| `wrong-kind` | `responseRef.kind="delivery-receipt"` → `DELIVERY_INVALID` |
| `extra-root` | 根含 `persist` → `DELIVERY_INVALID` |
| `extra-context` | 根含 `context` → `DELIVERY_INVALID` |

另证：源码含 `validateDeliverySnapshotTerminalV1` 调用；不得含 `validateDeliverySnapshotTimedV1` / `validateDeliverySnapshotCoreV1` / `validateDeliveryEnvelopeSealV1` / `validateDeliveryEnvelopeDraftV1` / `validateDeliveryMutationReceiptTimedV1` / `validateDeliveryMutationReceiptCasV1` / `new Date` / `DELIVERY_REPLY_INVALID` / `DELIVERY_SNAPSHOT_INVALID` / `sha256Digest` / `from "../../host` / `skill/domain` / `ui-control/domain` / `plugin/domain` / `artifact/domain`。001-TERM 回归仍绿。TERM 合法四键对本刀非法。本刀合法五键对 TERM 非法。`responseRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-29/p0/snapshot-reply.test.ts packages/sdk/test/item-29/p0/snapshot-terminal.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/delivery/domain/snapshot-reply.ts packages/sdk/test/item-29/p0/snapshot-reply.test.ts
git diff --check -- packages/sdk/src/delivery/domain/snapshot-reply.ts packages/sdk/test/fixtures/item-29/snapshot-reply.v1.json packages/sdk/test/item-29/p0/snapshot-reply.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 TERM；抽出子集，不整包喂；不 persist / digest / Date；不发明 `DELIVERY_REPLY_INVALID`；缺 responseRef 不得退回 TERM；不解 hop / dispatchAttempt
- [x] legal-min 合法；extra dispatch/hop/root/context；missing-response / missing-terminal / wrong-kind 为 `DELIVERY_INVALID`
- [x] 不改 TERM / SPAN / SEAL / SNAPSHOT / APPLY / CAS 产品；29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 hop 派生 / dispatchAttempt 数值界 / 独立 `{ responseRef }` / 整包喂 TERM / 缺 responseRef 缺省退回 TERM / 把 29-001 或 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 29-001 / 31-001 / 20-001 / 22-001-A / 23-001-A 页首为 ready。
