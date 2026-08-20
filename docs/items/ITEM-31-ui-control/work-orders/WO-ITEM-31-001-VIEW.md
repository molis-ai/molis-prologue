# WO-ITEM-31-001-VIEW UI-control action receipt resultingObservationRef 信封 Domain（无 wait / 无 bounds / 无 persist）

> 本页是 ACT-ITEM-31-001 的 **001-VIEW** 唯一开工入口。实现者只读本页、CTR-ITEM-31-023、公共类型 `UiActionReceipt` 的 EFFECT 七键 + `resultingObservationRef`、已验收 [`001-EFFECT`](./WO-ITEM-31-001-EFFECT.md)、20-001-INLINE ExactRef leftover。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ ref, operationRef, attemptRef, targetRef, state, safeSummary, effectReceiptRef, resultingObservationRef }` → **必须抽出** EFFECT 七键。**不是** EFFECT 再包一层 effectReceiptRef。**不是** 独立 `{ resultingObservationRef }` wrap。**不是** 可选缺省退回 EFFECT。**不是** wait。**不是** bounds。**不是** classify 微 WO。**不得把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 整页标 ready。** 不得改 001-A～C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE / ACTION / PREPARE / COMMIT / RECEIPT / INTENT / EXPIRE / EFFECT 产品函数体。不得占用 `FX-ITEM-31-001`～`022`。字母名是 **`VIEW`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-31` / `ACT-ITEM-31-001` 切片 `31-001-VIEW` / `CTR-ITEM-31-023` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + EFFECT 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateUiActionReceiptViewV1`。**不覆盖** wait / bounds / Host / persist / grant 复验 / 001 整页 |
| 已完成前置 | `WO-ITEM-31-001-EFFECT` `done/accepted`。本刀必须调用 EFFECT。不得把 `resultingObservationRef` 喂给 EFFECT。**禁止**调用 RECEIPT / COMMIT / PREPARE / ACTION / INTENT / EXPIRE / OBSERVE |
| 直接后继 | leftover observation receipt 核心信封已由 [`WO-ITEM-31-001-SIGHT`](./WO-ITEM-31-001-SIGHT.md) 领取。leftover wait timeout / modifiers / bounds / Host / grant 复验 / fingerprint digest 仍开。001 整页仍 blocked。不得把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 标 ready |
| 迁移分类 | `适配复用` 001-EFFECT + INLINE ExactRef leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 八键 EFFECT 七键 + `resultingObservationRef` ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` wait timeout / UiWaitCondition / modifiers 数组 | **out of scope** |
| `03` bounds 数值界 / Host / persist / grant 复验 | **out of scope** |
| `04` 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **action receipt resultingObservationRef 信封 Domain** 半边。不把 001 标 ready。wait / bounds / Host 仍开。禁止独立 `{ resultingObservationRef }` wrap。禁止可选缺省退回 EFFECT（缺 `resultingObservationRef` 必须 `UI_ACTION_INVALID`，不得当 EFFECT 成功）。禁止发明 `UI_VIEW_INVALID`。禁止发明 `UI_RECEIPT_INVALID`。禁止 `new Date`。禁止调用 RECEIPT / COMMIT / INTENT / EXPIRE。禁止新建 classify。

EFFECT 已收口七键，把 `resultingObservationRef` 当 extra。公共类型写 `resultingObservationRef?: ExactRef<"ui-observation">`。本刀 leftover 钉与 INLINE 同形的 `ExactRef<"ui-observation">`。本刀独立可观察：EFFECT 合法七键对本刀非法。本刀合法八键对 EFFECT 非法。

## 1. 功能与目标

给 execute/receipt 一条同步 Domain：closed `{ ref, operationRef, attemptRef, targetRef, state, safeSummary, effectReceiptRef, resultingObservationRef }` → 冻结八键信封或稳定错误。不 dispatch，不 persist，不复验 grant。

### 1.1 leftover 钉

根闭集恰好八键：`ref`、`operationRef`、`attemptRef`、`targetRef`、`state`、`safeSummary`、`effectReceiptRef`、`resultingObservationRef`。

优先级：根信封 → 抽出 EFFECT 七键 → `validateUiActionReceiptEffectV1` → leftover 钉 `resultingObservationRef` ExactRef `"ui-observation"`。

- **必须**调用 `validateUiActionReceiptEffectV1`。只传 EFFECT 七键。EFFECT / RECEIPT 错误原样返回（`UI_ACTION_INVALID`）。**禁止**把 `resultingObservationRef` 喂给 EFFECT
- **禁止**把同一根对象整包喂给 EFFECT。这不是薄 concat
- **禁止**独立闭集 `{ resultingObservationRef }`（ExactRef wrap 过薄）。**禁止**独立 EFFECT 七键 wrap（EFFECT 已验收）
- `resultingObservationRef` leftover 钉 `ExactRef<"ui-observation">` 三键 `{ kind, id, revision }`：`kind==="ui-observation"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- extra-key including `abortSignal` / `action` / `bounds` / `wait` / `intentRef` / `grantRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `UI_ACTION_INVALID`
- EFFECT 合法七键缺 `resultingObservationRef` → 本刀 `UI_ACTION_INVALID`（EFFECT 会接受；本刀独立可观察）
- 本刀合法八键对 EFFECT 非法（EFFECT extra `resultingObservationRef`）
- 不发明 `UI_VIEW_INVALID` / `UI_RECEIPT_INVALID` / `UI_EFFECT_INVALID`。不发 `UI_ACTION_GRANT_INVALID`
- **禁止** leftover 钉 wait timeout、modifiers 数组、bounds 数值界
- **禁止**调用 `validateUiActionReceiptCoreV1` / `validateUiActionCommitInputV1` / `validateUiActionPrepareInputV1` / `validateUiActionV1` / `validateUiActionIntentCoreV1` / `validateUiActionIntentExpiryV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `artifact/domain` / `delivery/domain` / `plugin/domain`
- EFFECT 七键内嵌套 ExactRef 走 EFFECT，本刀只另读 `resultingObservationRef`

缺必填 → `UI_ACTION_INVALID`。

成功 `{ status:"ok", value:{ ref, operationRef, attemptRef, targetRef, state, safeSummary, effectReceiptRef, resultingObservationRef } }`，递归 freeze。EFFECT 七键用 EFFECT frozen value。`resultingObservationRef` 递归 freeze。成功值不得含 `wait` / `bounds`。

### 1.2 非目标

wait；bounds；Host；persist；grant 复验；独立 `{ resultingObservationRef }`；EFFECT wrap；001 整页。

## 2. 必要背景与系统边界

公共类型已写 `resultingObservationRef?: ExactRef<"ui-observation">`。本刀只验收带 resultingObservationRef 的 receipt 变体；缺省不得退回 EFFECT。架构 `classifyPath` 只认 `ui-control/domain/`。不 import EFFECT 以外的产品。不复验 grant/policy。

## 3. 架构位置与调用链

```text
validateUiActionReceiptViewV1({ ref, operationRef, attemptRef, targetRef, state, safeSummary, effectReceiptRef, resultingObservationRef })
→ 根八键
→ validateUiActionReceiptEffectV1(EFFECT 七键)
→ ExactRef ui-observation
→ freeze 或 EFFECT 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`UiActionReceipt` EFFECT 七键 + `resultingObservationRef`；001-EFFECT；20-001-INLINE ExactRef leftover；CTR-ITEM-31-001 `UI_ACTION_INVALID`。禁止发明 `UI_VIEW_INVALID`。禁止占用 `FX-ITEM-31-001`～`022`。禁止调用 RECEIPT / COMMIT / PREPARE / ACTION / INTENT / EXPIRE 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-31-ui-control/contract.md
docs/items/ITEM-31-ui-control/behavior.md
docs/items/ITEM-31-ui-control/README.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-EFFECT.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-VIEW.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/ui-control/domain/action-receipt-view.ts
packages/sdk/test/item-31/fixtures/action-receipt-view.v1.json
packages/sdk/test/item-31/p0/action-receipt-view.test.ts
```

禁止改 001-A～C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE / ACTION / PREPARE / COMMIT / RECEIPT / INTENT / EXPIRE / EFFECT 产品函数体。禁止占用 `FX-ITEM-31-001`～`022`。禁止把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `artifact/domain` / `delivery/domain` / `plugin/domain`。禁止改 ITEM-29 文档或 `delivery/domain` 产品。

禁止键：`abortSignal` / `action` / `bounds` / `wait` / `intentRef` / `grantRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-31-023

**Surface：** `packages/sdk/src/ui-control/domain/action-receipt-view.ts#validateUiActionReceiptViewV1`。无 public export。

**输入 / 输出：** closed 八键 → frozen EFFECT 七键 + `resultingObservationRef`。

**稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_VIEW_INVALID` / `UI_RECEIPT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-31-023`。001-EFFECT 回归。不要冻 001 整页。

**版本：** `1`。wait / bounds / persist / 独立 `{ resultingObservationRef }` / 整包喂 EFFECT / 缺 resultingObservationRef 缺省退回 EFFECT / 调用 RECEIPT / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不 dispatch。不复验 grant。

## 7. 验收

`action-receipt-view.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-31-023",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | EFFECT 合法七键 + `resultingObservationRef.kind="ui-observation"` + `id="ui.obs.1"` → `ok` |
| `extra-wait` | 根含 `wait` → `UI_ACTION_INVALID` |
| `extra-fingerprint` | 根含 `fingerprint` → `UI_ACTION_INVALID` |
| `missing-observe` | 无 `resultingObservationRef`（EFFECT 七键）→ `UI_ACTION_INVALID` |
| `missing-effect` | 无 `effectReceiptRef` → `UI_ACTION_INVALID` |
| `wrong-kind` | `resultingObservationRef.kind="ui-target"` → `UI_ACTION_INVALID` |
| `extra-root` | 根含 `persist` → `UI_ACTION_INVALID` |
| `empty-summary` | `safeSummary=""` → `UI_ACTION_INVALID` |

另证：源码含 `validateUiActionReceiptEffectV1` 调用；不得含 `validateUiActionReceiptCoreV1` / `validateUiActionCommitInputV1` / `validateUiActionPrepareInputV1` / `validateUiActionV1` / `validateUiActionIntentCoreV1` / `validateUiActionIntentExpiryV1` / `new Date` / `UI_VIEW_INVALID` / `UI_RECEIPT_INVALID` / `sha256Digest` / `from "../../host` / `skill/domain` / `artifact/domain` / `delivery/domain` / `plugin/domain`。001-EFFECT 回归仍绿。EFFECT 合法七键对本刀非法。本刀合法八键对 EFFECT 非法。`resultingObservationRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-31/p0/action-receipt-view.test.ts packages/sdk/test/item-31/p0/action-receipt-effect.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/ui-control/domain/action-receipt-view.ts packages/sdk/test/item-31/p0/action-receipt-view.test.ts
git diff --check -- packages/sdk/src/ui-control/domain/action-receipt-view.ts packages/sdk/test/item-31/fixtures/action-receipt-view.v1.json packages/sdk/test/item-31/p0/action-receipt-view.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 EFFECT；抽出子集，不整包喂；不 persist / digest / Date；不发明 `UI_VIEW_INVALID`；缺 resultingObservationRef 不得退回 EFFECT；不解 wait
- [x] legal-min 合法；extra wait/fingerprint/root；missing-observe / missing-effect / wrong-kind / empty-summary 为 `UI_ACTION_INVALID`
- [x] 不改 EFFECT / RECEIPT / COMMIT / INTENT 产品；31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 wait timeout / 独立 `{ resultingObservationRef }` / 整包喂 EFFECT / 缺 resultingObservationRef 缺省退回 EFFECT / 把 31-001 或 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 页首为 ready。
