# WO-ITEM-31-001-RECEIPT UI-control action receipt 信封 Domain（无 optional refs / 无 grant 复验 / 无 persist）

> 本页是 ACT-ITEM-31-001 的 **001-RECEIPT** 唯一开工入口。实现者只读本页、CTR-ITEM-31-019、公共类型 `UiActionReceipt` 的 `ref`/`operationRef`/`attemptRef`/`targetRef`/`state`/`safeSummary`、已验收 [`001-COMMIT`](./WO-ITEM-31-001-COMMIT.md) ExactRef leftover、15-001-ID identity leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ ref, operationRef, attemptRef, targetRef, state, safeSummary }` → leftover 钉四枚 ExactRef + 四字面 state + identity。**不是** COMMIT 再包一层。**不是** 独立 `{ ref }` wrap。**不是** 可选 `effectReceiptRef` 缺省退回。**不是** wait。**不是** bounds。**不是** classify 微 WO。**不得把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 整页标 ready。** 不得改 001-A～C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE / ACTION / PREPARE / COMMIT 产品函数体。不得占用 `FX-ITEM-31-001`～`018`。字母名是 **`RECEIPT`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-31` / `ACT-ITEM-31-001` 切片 `31-001-RECEIPT` / `CTR-ITEM-31-019` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + COMMIT 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateUiActionReceiptCoreV1`。**不覆盖** optional refs / wait / bounds / Host / persist / grant 复验 / 001 整页 |
| 已完成前置 | `WO-ITEM-31-001-COMMIT` `done/accepted`。本刀 **禁止** 调用 COMMIT / PREPARE / ACTION / OBSERVE（receipt 无 `intentRef`/`action`）。不调用 001-B |
| 直接后继 | leftover action receipt effectReceiptRef 信封已由 [`WO-ITEM-31-001-EFFECT`](./WO-ITEM-31-001-EFFECT.md) 领取。leftover resultingObservationRef wrapping 已由 [`WO-ITEM-31-001-JOIN`](./WO-ITEM-31-001-JOIN.md) 领取。extra `resultingObservationRef` 仍为本刀 extra。extra-observe 仍为本刀 extra。leftover action intent 核心信封已由 [`WO-ITEM-31-001-INTENT`](./WO-ITEM-31-001-INTENT.md) 领取。leftover wait timeout / modifiers / bounds / Host / grant 复验 / fingerprint digest 仍开。001 整页仍 blocked。不得把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + identity leftover + 四字面 state leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 `{ ref, operationRef, attemptRef, targetRef, state, safeSummary }` + ExactRef leftover + state leftover | **closed**（本刀 leftover 钉） |
| `02` wait timeout / UiWaitCondition / modifiers 数组 | **out of scope** |
| `03` bounds 数值界 / Host / persist / grant 复验 | **out of scope** |
| `04` 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **action receipt 信封 Domain** 半边。不把 001 标 ready。wait / bounds / Host 仍开。禁止独立 `{ ref }`。禁止发明 `UI_RECEIPT_INVALID`。禁止调用 COMMIT。禁止可选 `effectReceiptRef` 缺省退回。禁止新建 `classifyUiActionReceiptStateV1`。

COMMIT 已收口四键。公共类型 `UiActionReceipt` 六必填键已写死；`effectReceiptRef` / `resultingObservationRef` extra。本刀独立可观察：COMMIT 合法四键对本刀非法。

## 1. 功能与目标

给 execute/receipt 一条同步 Domain：closed `{ ref, operationRef, attemptRef, targetRef, state, safeSummary }` → 冻结六键信封或稳定错误。不 dispatch，不 persist，不复验 grant。

### 1.1 leftover 钉

根闭集恰好六键：`ref`、`operationRef`、`attemptRef`、`targetRef`、`state`、`safeSummary`。

优先级：根信封 → leftover 钉 `ref` ExactRef `"ui-action-receipt"` → leftover 钉 `operationRef` ExactRef `"operation"` → leftover 钉 `attemptRef` ExactRef `"attempt"` → leftover 钉 `targetRef` ExactRef `"ui-target"` → leftover 钉 `state` 四字面 → leftover 钉 `safeSummary` identity。

- **禁止**调用 `validateUiActionCommitInputV1` / `validateUiActionPrepareInputV1` / `validateUiActionV1` / `validateUiObserveInputV1`
- **禁止**独立闭集 `{ ref }`（ExactRef wrap 过薄）
- `ref` leftover 钉 `ExactRef<"ui-action-receipt">` 三键 `{ kind, id, revision }`：`kind==="ui-action-receipt"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `operationRef` leftover 钉 `ExactRef<"operation">`，同一 id/revision leftover
- `attemptRef` leftover 钉 `ExactRef<"attempt">`，同一 id/revision leftover
- `targetRef` leftover 钉 `ExactRef<"ui-target">`，同一 id/revision leftover
- `state` leftover 钉恰好 `succeeded|failed|cancelled|reconciliation-required`。未知字面 `UI_ACTION_INVALID`。不另建 classify 函数
- `safeSummary` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则
- extra-key including `effectReceiptRef` / `resultingObservationRef` / `abortSignal` / `action` / `bounds` / `wait` / `intentRef` / `grantRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `UI_ACTION_INVALID`
- COMMIT 合法四键出现在根 → 本刀 `UI_ACTION_INVALID`（COMMIT 会接受；本刀独立可观察）
- 本刀合法六键对 COMMIT 非法（COMMIT extra `ref`）
- **禁止**可选 `{ effectReceiptRef }` 缺省退回 RECEIPT。`effectReceiptRef` / `resultingObservationRef` extra
- 不发明 `UI_RECEIPT_INVALID` / `UI_STATE_INVALID`。不发 `UI_ACTION_GRANT_INVALID`
- **禁止** leftover 钉 wait timeout、modifiers 数组、bounds 数值界
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `artifact/domain`
- 嵌套 ExactRef 读取必须用空 forbidden 集

缺必填 → `UI_ACTION_INVALID`。

成功 `{ status:"ok", value:{ ref, operationRef, attemptRef, targetRef, state, safeSummary } }`，递归 freeze。

### 1.2 非目标

optional refs；wait；bounds；Host；persist；grant 复验；COMMIT；独立 `{ ref }`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死六必填键。两枚 optional ExactRef 本刀 extra。架构 `classifyPath` 只认 `ui-control/domain/`。不 import COMMIT 产品。receipt 不复验 grant/policy。

## 3. 架构位置与调用链

```text
validateUiActionReceiptCoreV1({ ref, operationRef, attemptRef, targetRef, state, safeSummary })
→ 根六键
→ ExactRef ui-action-receipt
→ ExactRef operation
→ ExactRef attempt
→ ExactRef ui-target
→ state 四字面
→ identity safeSummary
→ freeze 或 UI_ACTION_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`UiActionReceipt` 六键；001-COMMIT ExactRef leftover；15-001-ID identity leftover；CTR-ITEM-31-001 `UI_ACTION_INVALID`。禁止发明 `UI_RECEIPT_INVALID`。禁止占用 `FX-ITEM-31-001`～`018`。禁止调用 COMMIT / PREPARE / ACTION 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-31-ui-control/contract.md
docs/items/ITEM-31-ui-control/behavior.md
docs/items/ITEM-31-ui-control/README.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-COMMIT.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-RECEIPT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/ui-control/domain/action-receipt.ts
packages/sdk/test/item-31/fixtures/action-receipt.v1.json
packages/sdk/test/item-31/p0/action-receipt.test.ts
```

禁止改 001-A～C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE / ACTION / PREPARE / COMMIT 产品函数体。禁止占用 `FX-ITEM-31-001`～`018`。禁止把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `artifact/domain`。禁止改 ITEM-23 文档或 `artifact/domain` 产品。

禁止键：`effectReceiptRef` / `resultingObservationRef` / `abortSignal` / `action` / `bounds` / `wait` / `intentRef` / `grantRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-31-019

**Surface：** `packages/sdk/src/ui-control/domain/action-receipt.ts#validateUiActionReceiptCoreV1`。无 public export。

**输入 / 输出：** closed `{ ref, operationRef, attemptRef, targetRef, state, safeSummary }` → frozen 同六键。

**稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_RECEIPT_INVALID` / `UI_ACTION_GRANT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-31-019`。001-COMMIT 回归。不要冻 001 整页。

**版本：** `1`。wait / bounds / persist / 独立 `{ ref }` / 可选 refs 缺省退回 / 调用 COMMIT / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不 dispatch。不复验 grant。

## 7. 验收

`action-receipt.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-31-019",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 四枚 ExactRef + `state="succeeded"` + 非空 summary → `ok` |
| `extra-effect` | 根含 `effectReceiptRef` → `UI_ACTION_INVALID` |
| `extra-observe` | 根含 `resultingObservationRef` → `UI_ACTION_INVALID` |
| `missing-ref` | 无 `ref` → `UI_ACTION_INVALID` |
| `missing-summary` | 无 `safeSummary` → `UI_ACTION_INVALID` |
| `wrong-kind` | `ref.kind="ui-action-intent"` → `UI_ACTION_INVALID` |
| `extra-root` | 根含 `persist` → `UI_ACTION_INVALID` |
| `empty-summary` | `safeSummary=""` → `UI_ACTION_INVALID` |

另证：源码不得含 `validateUiActionCommitInputV1` / `validateUiActionPrepareInputV1` / `validateUiActionV1` / `UI_RECEIPT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `artifact/domain`。001-COMMIT 回归仍绿。COMMIT 合法四键对本刀非法。本刀合法六键对 COMMIT 非法。`ref.revision=-0`、未知 `state="ok"` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-31/p0/action-receipt.test.ts packages/sdk/test/item-31/p0/commit-input.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/ui-control/domain/action-receipt.ts packages/sdk/test/item-31/p0/action-receipt.test.ts
git diff --check -- packages/sdk/src/ui-control/domain/action-receipt.ts packages/sdk/test/item-31/fixtures/action-receipt.v1.json packages/sdk/test/item-31/p0/action-receipt.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 COMMIT / PREPARE / ACTION / digest；不发明 `UI_RECEIPT_INVALID`；不解 wait / grant 复验；不另建 classify
- [x] legal-min 合法；extra effect/observe/root；missing-ref / missing-summary / wrong-kind / empty-summary 为 `UI_ACTION_INVALID`
- [x] 不改 COMMIT / PREPARE 产品；31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 wait timeout / bounds / persist / 独立 `{ ref }` / 调用 COMMIT / 可选 refs 缺省退回 / 把 31-001 或 23-001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 页首为 ready。
