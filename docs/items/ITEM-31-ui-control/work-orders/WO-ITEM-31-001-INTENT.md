# WO-ITEM-31-001-INTENT UI-control action intent 核心信封 Domain（无 fingerprint / 无 preview / 无 persist）

> 本页是 ACT-ITEM-31-001 的 **001-INTENT** 唯一开工入口。实现者只读本页、CTR-ITEM-31-020、公共类型 `UiActionIntent` 的 `ref`/`effectClass`/`permissionInputRef`、已验收 [`001-RECEIPT`](./WO-ITEM-31-001-RECEIPT.md) ExactRef leftover 与四字面内联纪律。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ ref, effectClass, permissionInputRef }` → leftover 钉两枚 ExactRef + 五字面 effectClass。**不是** RECEIPT 再包一层。**不是** 独立 `{ ref }` wrap。**不是** classify 微 WO。**不是** fingerprint digest。**不是** preview。**不是** wait。**不得把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 整页标 ready。** 不得改 001-A～C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE / ACTION / PREPARE / COMMIT / RECEIPT 产品函数体。不得占用 `FX-ITEM-31-001`～`019`。字母名是 **`INTENT`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-31` / `ACT-ITEM-31-001` 切片 `31-001-INTENT` / `CTR-ITEM-31-020` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + RECEIPT 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateUiActionIntentCoreV1`。**不覆盖** fingerprint digest / preview / expiresAt / wait / bounds / Host / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-31-001-RECEIPT` `done/accepted`。本刀 **禁止** 调用 RECEIPT / COMMIT / PREPARE / ACTION（intent 无 receipt/commit 键）。不另建 classify |
| 直接后继 | leftover action intent 过期串信封已由 [`WO-ITEM-31-001-EXPIRE`](./WO-ITEM-31-001-EXPIRE.md) 领取。leftover wait timeout / modifiers / bounds / Host / fingerprint digest / preview 键仍开。001 整页仍 blocked。不得把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + 五字面 effectClass leftover（RECEIPT state 内联纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 三键 `{ ref, effectClass, permissionInputRef }` + ExactRef leftover + effectClass leftover | **closed**（本刀 leftover 钉） |
| `02` fingerprint digest / UiActionPreview 键 / expiresAt | **out of scope** |
| `03` wait timeout / modifiers / bounds / Host / persist | **out of scope** |
| `04` 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **action intent 核心信封 Domain** 半边。不把 001 标 ready。fingerprint / preview / wait 仍开。禁止独立 `{ ref }`。禁止发明 `UI_INTENT_INVALID`。禁止调用 RECEIPT / COMMIT。禁止新建 `classifyUiActionEffectClassV1`。

RECEIPT 已收口六键。COMMIT 已收口四键。公共类型 `UiActionIntent` 三必填 leftover 键已写死；三枚 fingerprint / `preview` / `expiresAt` extra。本刀独立可观察：RECEIPT 合法六键对本刀非法；COMMIT 合法四键对本刀非法。

## 1. 功能与目标

给 prepareAction/intent 一条同步 Domain：closed `{ ref, effectClass, permissionInputRef }` → 冻结三键信封或稳定错误。不算 digest，不读 preview，不 persist。

### 1.1 leftover 钉

根闭集恰好三键：`ref`、`effectClass`、`permissionInputRef`。

优先级：根信封 → leftover 钉 `ref` ExactRef `"ui-action-intent"` → leftover 钉 `effectClass` 五字面 → leftover 钉 `permissionInputRef` ExactRef `"permission-input"`。

- **禁止**调用 `validateUiActionReceiptCoreV1` / `validateUiActionCommitInputV1` / `validateUiActionPrepareInputV1` / `validateUiActionV1`
- **禁止**独立闭集 `{ ref }`（ExactRef wrap 过薄）
- **禁止**新建 `classifyUiActionEffectClassV1`。五字面内联，纪律同 RECEIPT `state`
- `ref` leftover 钉 `ExactRef<"ui-action-intent">` 三键 `{ kind, id, revision }`：`kind==="ui-action-intent"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `effectClass` leftover 钉恰好 `safe_read|mutating_local|mutating_external|user_visible_effect|unknown`。未知字面 `UI_ACTION_INVALID`
- `permissionInputRef` leftover 钉 `ExactRef<"permission-input">`，同一 id/revision leftover
- extra-key including `fingerprint` / `targetFingerprint` / `observationFingerprint` / `preview` / `expiresAt` / `abortSignal` / `action` / `bounds` / `wait` / `grantRef` / `persist` / `callback` / `execute` / `grant` / `path` → `UI_ACTION_INVALID`
- RECEIPT 合法六键出现在根 → 本刀 `UI_ACTION_INVALID`
- COMMIT 合法四键出现在根 → 本刀 `UI_ACTION_INVALID`
- 本刀合法三键对 RECEIPT / COMMIT 非法
- 不发明 `UI_INTENT_INVALID` / `UI_EFFECT_CLASS_INVALID`。不发 `UI_ACTION_GRANT_INVALID`
- **禁止** leftover 钉 fingerprint digest 公式、preview 键、expiresAt 时间格式、wait timeout、modifiers 数组、bounds 数值界
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `artifact/domain`
- 嵌套 ExactRef 读取必须用空 forbidden 集

缺必填 → `UI_ACTION_INVALID`。

成功 `{ status:"ok", value:{ ref, effectClass, permissionInputRef } }`，递归 freeze。

### 1.2 非目标

fingerprint digest；preview；expiresAt；wait；bounds；Host；persist；RECEIPT；COMMIT；独立 `{ ref }`；classify 微 WO；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `UiActionIntent.ref`/`effectClass`/`permissionInputRef`。三枚 fingerprint 与 `preview`/`expiresAt` extra。架构 `classifyPath` 只认 `ui-control/domain/`。不 import RECEIPT 产品。

## 3. 架构位置与调用链

```text
validateUiActionIntentCoreV1({ ref, effectClass, permissionInputRef })
→ 根三键
→ ExactRef ui-action-intent
→ effectClass 五字面
→ ExactRef permission-input
→ freeze 或 UI_ACTION_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`UiActionIntent` 三键；001-RECEIPT ExactRef leftover 与字面内联纪律；CTR-ITEM-31-001 `UI_ACTION_INVALID`。禁止发明 `UI_INTENT_INVALID`。禁止占用 `FX-ITEM-31-001`～`019`。禁止调用 RECEIPT / COMMIT / PREPARE / ACTION 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-31-ui-control/contract.md
docs/items/ITEM-31-ui-control/behavior.md
docs/items/ITEM-31-ui-control/README.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-RECEIPT.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-INTENT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/ui-control/domain/action-intent.ts
packages/sdk/test/item-31/fixtures/action-intent.v1.json
packages/sdk/test/item-31/p0/action-intent.test.ts
```

禁止改 001-A～C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE / ACTION / PREPARE / COMMIT / RECEIPT 产品函数体。禁止占用 `FX-ITEM-31-001`～`019`。禁止把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `artifact/domain`。禁止改 ITEM-20 文档或 `skill/domain` 产品。

禁止键：`fingerprint` / `targetFingerprint` / `observationFingerprint` / `preview` / `expiresAt` / `abortSignal` / `action` / `bounds` / `wait` / `grantRef` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-31-020

**Surface：** `packages/sdk/src/ui-control/domain/action-intent.ts#validateUiActionIntentCoreV1`。无 public export。

**输入 / 输出：** closed `{ ref, effectClass, permissionInputRef }` → frozen 同三键。

**稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_INTENT_INVALID` / `UI_ACTION_GRANT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-31-020`。001-RECEIPT 回归。不要冻 001 整页。

**版本：** `1`。fingerprint digest / preview / wait / bounds / persist / 独立 `{ ref }` / 新建 classify / 调用 RECEIPT / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不读 preview。

## 7. 验收

`action-intent.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-31-020",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | ExactRef intent + `effectClass="safe_read"` + ExactRef permission-input → `ok` |
| `extra-fingerprint` | 根含 `fingerprint` → `UI_ACTION_INVALID` |
| `extra-preview` | 根含 `preview` → `UI_ACTION_INVALID` |
| `missing-ref` | 无 `ref` → `UI_ACTION_INVALID` |
| `missing-class` | 无 `effectClass` → `UI_ACTION_INVALID` |
| `wrong-kind` | `ref.kind="ui-action-receipt"` → `UI_ACTION_INVALID` |
| `extra-root` | 根含 `persist` → `UI_ACTION_INVALID` |
| `unknown-class` | `effectClass="read"` → `UI_ACTION_INVALID` |

另证：源码不得含 `validateUiActionReceiptCoreV1` / `validateUiActionCommitInputV1` / `validateUiActionPrepareInputV1` / `classifyUiActionEffectClassV1` / `UI_INTENT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `artifact/domain`。001-RECEIPT 回归仍绿。RECEIPT 合法六键对本刀非法。COMMIT 合法四键对本刀非法。本刀合法三键对 RECEIPT 非法。`ref.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-31/p0/action-intent.test.ts packages/sdk/test/item-31/p0/action-receipt.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/ui-control/domain/action-intent.ts packages/sdk/test/item-31/p0/action-intent.test.ts
git diff --check -- packages/sdk/src/ui-control/domain/action-intent.ts packages/sdk/test/item-31/fixtures/action-intent.v1.json packages/sdk/test/item-31/p0/action-intent.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 RECEIPT / COMMIT / PREPARE / digest；不发明 `UI_INTENT_INVALID`；不解 fingerprint / preview / wait；不另建 classify
- [x] legal-min 合法；extra fingerprint/preview/root；missing-ref / missing-class / wrong-kind / unknown-class 为 `UI_ACTION_INVALID`
- [x] 不改 RECEIPT / COMMIT 产品；31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 fingerprint digest / preview 键 / wait timeout / 独立 `{ ref }` / 新建 classify / 调用 RECEIPT / 把 31-001 或 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 页首为 ready。
