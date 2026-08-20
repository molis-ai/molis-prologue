# WO-ITEM-31-001-SIGHT UI-control observation receipt 核心信封 Domain（无 fingerprint / 无 resourceRefs / 无 Host）

> 本页是 ACT-ITEM-31-001 的 **001-SIGHT** 唯一开工入口。实现者只读本页、CTR-ITEM-31-024、公共类型 `UiObservationReceipt` 的八必填键（`fingerprint`/`resourceRefs` extra）、已验收 [`001-VIEW`](./WO-ITEM-31-001-VIEW.md) ExactRef leftover、001-RECEIPT identity leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ ref, targetRef, targetKind, targetRevision, capturedAt, safeSummary, untrusted, redactionReceiptRef }` → leftover 钉三枚 ExactRef + 两字面 + revision + 两身份串 + 字面 `true`。**不是** VIEW 再包一层 resultingObservationRef。**不是** 独立 `{ ref }` wrap。**不是** fingerprint digest。**不是** resourceRefs 数组。**不是** wait / bounds。**不是** classify 微 WO。**不得把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 整页标 ready。** 不得改 001-A～C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE / ACTION / PREPARE / COMMIT / RECEIPT / INTENT / EXPIRE / EFFECT / VIEW 产品函数体。不得占用 `FX-ITEM-31-001`～`023`。字母名是 **`SIGHT`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-31` / `ACT-ITEM-31-001` 切片 `31-001-SIGHT` / `CTR-ITEM-31-024` |
| 设计状态 | `ready` |
| 执行状态 | `ready` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateUiObservationReceiptCoreV1`。**不覆盖** fingerprint digest / resourceRefs 数组 / wait / bounds / Host / 001 整页 |
| 已完成前置 | `WO-ITEM-31-001-VIEW` `done/accepted`。本刀 **禁止** 调用 VIEW / EFFECT / RECEIPT / OBSERVE（observation receipt 不是 action receipt） |
| 直接后继 | leftover wait / modifiers / bounds / fingerprint digest / resourceRefs 数组仍开。001 整页仍 blocked。不得把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + identity leftover + 字面 leftover（RECEIPT / VIEW 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 八键 observation receipt 核心 + ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` fingerprint digest / resourceRefs 数组 / wait / bounds | **out of scope** |
| `03` Host adapter / redaction 执行 | **out of scope** |
| `04` 31-001 / 20-001 / 22-001-A / 29-001 / 16-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **observation receipt 核心信封 Domain** 半边。不把 001 标 ready。fingerprint / resourceRefs / wait 仍开。禁止独立 `{ ref }` wrap。禁止发明 `UI_SIGHT_INVALID`。禁止调用 VIEW。禁止 leftover 钉 fingerprint identity。禁止另建 `classifyUiControlTargetKindV1`。

VIEW 已收口 action receipt 八键含 `resultingObservationRef`。公共类型 `UiObservationReceipt` 十键已写死；本刀八必填键 leftover 钉，`fingerprint` / `resourceRefs` extra。本刀独立可观察：VIEW 合法八键对本刀非法。本刀合法八键对 VIEW 非法。

## 1. 功能与目标

给 observation receipt 一条同步 Domain：closed `{ ref, targetRef, targetKind, targetRevision, capturedAt, safeSummary, untrusted, redactionReceiptRef }` → 冻结八键信封或稳定错误。不 persist，不算 digest，不调 adapter。

### 1.1 leftover 钉

根闭集恰好八键：`ref`、`targetRef`、`targetKind`、`targetRevision`、`capturedAt`、`safeSummary`、`untrusted`、`redactionReceiptRef`。

优先级：根信封 → leftover 钉三枚 ExactRef → leftover 钉 `targetKind` 两字面 → leftover 钉 `targetRevision` 正整数 → leftover 钉两身份串 → leftover 钉 `untrusted===true`。

- **禁止**调用 `validateUiActionReceiptViewV1` / `validateUiActionReceiptEffectV1` / `validateUiActionReceiptCoreV1` / `validateUiObserveInputV1`
- **禁止**独立闭集 `{ ref }`（ExactRef wrap 过薄）
- `ref` leftover 钉 `ExactRef<"ui-observation">` 三键 `{ kind, id, revision }`：`kind==="ui-observation"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `targetRef` leftover 钉 `ExactRef<"ui-target">` 同形，`kind==="ui-target"`
- `redactionReceiptRef` leftover 钉 `ExactRef<"redaction-receipt">` 同形，`kind==="redaction-receipt"`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- `targetKind` leftover 钉两字面 `browser|desktop`。未知字面 `UI_ACTION_INVALID`。**不**另建 classify
- `targetRevision` leftover 钉整数 `1..2147483647` 非 `-0`。字符串 `"1"` 非法。`0` 非法
- `capturedAt` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。不解 Date / ISO。测试可用 `"captured.1"`
- `safeSummary` leftover 钉 identity 同形。测试可用 `"obs.1"`
- `untrusted` leftover 钉字面 `true`。`false` / `1` / `"true"` 非法
- extra-key including `fingerprint` / `resourceRefs` / `bounds` / `wait` / `persist` / `callback` / `execute` / `grant` / `path` → `UI_ACTION_INVALID`
- VIEW 合法八键出现在根 → 本刀 `UI_ACTION_INVALID`
- 本刀合法八键对 VIEW 非法
- 不发明 `UI_SIGHT_INVALID` / `UI_OBSERVATION_RECEIPT_INVALID`
- **禁止** leftover 钉 fingerprint identity、resourceRefs 数组长度、wait / bounds 数值界
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `artifact/domain` / `checkpoint/domain`

缺必填 → `UI_ACTION_INVALID`。

成功 `{ status:"ok", value:{ ref, targetRef, targetKind, targetRevision, capturedAt, safeSummary, untrusted, redactionReceiptRef } }`，递归 freeze。成功值不得含 `fingerprint` / `resourceRefs`。

### 1.2 非目标

fingerprint；resourceRefs；wait；bounds；Host；VIEW wrap；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `UiObservationReceipt` 十键。本刀八必填。`fingerprint` / `resourceRefs` extra。架构 `classifyPath` 只认 `ui-control/domain/`。不 import VIEW 产品。

## 3. 架构位置与调用链

```text
validateUiObservationReceiptCoreV1({ ref, targetRef, targetKind, targetRevision, capturedAt, safeSummary, untrusted, redactionReceiptRef })
→ 根八键
→ ExactRef ui-observation / ui-target / redaction-receipt
→ targetKind browser|desktop
→ integer targetRevision
→ identity capturedAt / safeSummary
→ untrusted === true
→ freeze 或 UI_ACTION_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`UiObservationReceipt` 八键；001-RECEIPT ExactRef + identity leftover；CTR-ITEM-31-001 `UI_ACTION_INVALID`。禁止发明 `UI_SIGHT_INVALID`。禁止占用 `FX-ITEM-31-001`～`023`。禁止调用 VIEW / EFFECT / RECEIPT / OBSERVE 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-31-ui-control/contract.md
docs/items/ITEM-31-ui-control/behavior.md
docs/items/ITEM-31-ui-control/README.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-VIEW.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-SIGHT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/ui-control/domain/observation-receipt.ts
packages/sdk/test/fixtures/item-31/observation-receipt.v1.json
packages/sdk/test/item-31/p0/observation-receipt.test.ts
```

禁止改 001-A～C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE / ACTION / PREPARE / COMMIT / RECEIPT / INTENT / EXPIRE / EFFECT / VIEW 产品函数体。禁止占用 `FX-ITEM-31-001`～`023`。禁止把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `artifact/domain` / `checkpoint/domain`。禁止改 ITEM-16 文档或 `checkpoint/domain` 产品。

禁止键：`fingerprint` / `resourceRefs` / `bounds` / `wait` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-31-024

**Surface：** `packages/sdk/src/ui-control/domain/observation-receipt.ts#validateUiObservationReceiptCoreV1`。无 public export。

**输入 / 输出：** closed 八键 → frozen 同八键。

**稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_SIGHT_INVALID` / `UI_OBSERVATION_RECEIPT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-31-024`。001-VIEW 回归。不要冻 001 整页。

**版本：** `1`。fingerprint digest / resourceRefs 数组 / wait / bounds / persist / 独立 `{ ref }` / 调用 VIEW / leftover 钉 fingerprint identity / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不 adapter。

## 7. 验收

`observation-receipt.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-31-024",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `ref.kind="ui-observation"` + `targetKind="browser"` + `untrusted=true` + `capturedAt="captured.1"` → `ok` |
| `extra-hash` | 根含 `fingerprint` → `UI_ACTION_INVALID` |
| `extra-refs` | 根含 `resourceRefs` → `UI_ACTION_INVALID` |
| `missing-ref` | 无 `ref` → `UI_ACTION_INVALID` |
| `trusted-false` | `untrusted=false` → `UI_ACTION_INVALID` |
| `wrong-kind` | `targetKind="mobile"` → `UI_ACTION_INVALID` |
| `extra-root` | 根含 `persist` → `UI_ACTION_INVALID` |
| `zero-revision` | `targetRevision=0` → `UI_ACTION_INVALID` |

另证：源码不得含 `validateUiActionReceiptViewV1` / `validateUiActionReceiptEffectV1` / `validateUiActionReceiptCoreV1` / `validateUiObserveInputV1` / `new Date` / `UI_SIGHT_INVALID` / `sha256Digest` / `from "../../host` / `skill/domain` / `delivery/domain` / `checkpoint/domain`。001-VIEW 回归仍绿。VIEW 合法八键对本刀非法。本刀合法八键对 VIEW 非法。`targetRevision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-31/p0/observation-receipt.test.ts packages/sdk/test/item-31/p0/action-receipt-view.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/ui-control/domain/observation-receipt.ts packages/sdk/test/item-31/p0/observation-receipt.test.ts
git diff --check -- packages/sdk/src/ui-control/domain/observation-receipt.ts packages/sdk/test/fixtures/item-31/observation-receipt.v1.json packages/sdk/test/item-31/p0/observation-receipt.test.ts
node scripts/check-architecture.mjs --verify-only
```

Wait I used vitest.globals instead of vitest/globals in the tsc command - need to fix to `--types node,vitest/globals` like all others.

### Definition of Done

- [ ] 仅 Domain；不调 VIEW / EFFECT / digest；不发明 `UI_SIGHT_INVALID`；不解 fingerprint / resourceRefs / wait
- [ ] legal-min 合法；extra hash/refs/root；missing-ref / trusted-false / wrong-kind / zero-revision 为 `UI_ACTION_INVALID`
- [ ] 不改 VIEW / EFFECT / RECEIPT 产品；31-001 / 20-001 / 22-001-A / 29-001 / 16-001 整页仍 blocked
- [ ] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 fingerprint identity / resourceRefs 数组 / wait / 独立 `{ ref }` / 调用 VIEW / 把 31-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 页首为 ready。
