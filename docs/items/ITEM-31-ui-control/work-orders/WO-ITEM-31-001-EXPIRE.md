# WO-ITEM-31-001-EXPIRE UI-control action intent 过期串信封 Domain（无 Date / 无 fingerprint / 无 preview）

> 本页是 ACT-ITEM-31-001 的 **001-EXPIRE** 唯一开工入口。实现者只读本页、CTR-ITEM-31-021、公共类型 `UiActionIntent` 的 `ref`/`effectClass`/`permissionInputRef`/`expiresAt`、已验收 [`001-INTENT`](./WO-ITEM-31-001-INTENT.md)、15-001-ID identity leftover、23-001-STAMP 时间串 leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ ref, effectClass, permissionInputRef, expiresAt }` → **必须抽出** INTENT 三键。**不是** INTENT 再包一层 effectClass。**不是** 独立 `{ expiresAt }` wrap。**不是** Date 解析器。**不是** fingerprint digest。**不是** preview。**不是** wait。**不是** classify 微 WO。**不得把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 整页标 ready。** 不得改 001-A～C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE / ACTION / PREPARE / COMMIT / RECEIPT / INTENT 产品函数体。不得占用 `FX-ITEM-31-001`～`020`。字母名是 **`EXPIRE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-31` / `ACT-ITEM-31-001` 切片 `31-001-EXPIRE` / `CTR-ITEM-31-021` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + INTENT 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateUiActionIntentExpiryV1`。**不覆盖** Date / fingerprint digest / preview / wait / bounds / Host / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-31-001-INTENT` `done/accepted`。本刀必须调用 INTENT。不得把 `expiresAt` 喂给 INTENT。**禁止**调用 RECEIPT / COMMIT / PREPARE / ACTION |
| 直接后继 | leftover wait timeout / modifiers / bounds / Host / fingerprint digest / preview 键仍开。001 整页仍 blocked。不得把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-INTENT + identity leftover（STAMP 时间串纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 四键 `{ ref, effectClass, permissionInputRef, expiresAt }` + INTENT + identity leftover | **closed**（本刀 leftover 钉） |
| `02` fingerprint digest / UiActionPreview 键 | **out of scope** |
| `03` wait timeout / modifiers / bounds / Host / persist | **out of scope** |
| `04` 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **action intent 过期串信封 Domain** 半边。不把 001 标 ready。fingerprint / preview / wait 仍开。禁止独立 `{ expiresAt }` wrap。禁止发明 `UI_EXPIRY_INVALID`。禁止 `new Date`。禁止新建 classify。

INTENT 已收口三键，把 `expiresAt` 当 extra。公共类型已写死 `expiresAt: string`。本刀 leftover 钉 identity，不解 ISO/Date。三枚 fingerprint / `preview` extra。本刀独立可观察：INTENT 合法三键对本刀非法。

## 1. 功能与目标

给 prepareAction/intent 一条同步 Domain：closed `{ ref, effectClass, permissionInputRef, expiresAt }` → 冻结四键信封或稳定错误。不算 digest，不读 preview，不解析 Date。

### 1.1 leftover 钉

根闭集恰好四键：`ref`、`effectClass`、`permissionInputRef`、`expiresAt`。

优先级：根信封 → 抽出 INTENT 三键 → `validateUiActionIntentCoreV1({ ref, effectClass, permissionInputRef })` → leftover 钉 `expiresAt` identity。

- **必须**调用 `validateUiActionIntentCoreV1({ ref, effectClass, permissionInputRef })`。只传这三键。INTENT 错误原样返回（`UI_ACTION_INVALID`）。**禁止**把 `expiresAt` 喂给 INTENT
- **禁止**把同一根对象整包喂给 INTENT。这不是薄 concat
- **禁止**独立闭集 `{ expiresAt }`（identity wrap 过薄）。**禁止**独立 INTENT 三键 wrap（INTENT 已验收）
- `expiresAt` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则。**不**解析 Date / ISO。测试可用 `"exp.1"`
- extra-key including `fingerprint` / `targetFingerprint` / `observationFingerprint` / `preview` / `abortSignal` / `action` / `bounds` / `wait` / `grantRef` / `persist` / `callback` / `execute` / `grant` / `path` → `UI_ACTION_INVALID`
- INTENT 合法三键缺 `expiresAt` → 本刀 `UI_ACTION_INVALID`（INTENT 会接受；本刀独立可观察）
- 本刀合法四键对 INTENT 非法（INTENT extra `expiresAt`）
- 不发明 `UI_EXPIRY_INVALID` / `UI_INTENT_INVALID`。不发 `UI_ACTION_GRANT_INVALID`
- **禁止** leftover 钉 Date 文法、fingerprint digest 公式、preview 键、wait timeout、modifiers 数组、bounds 数值界
- **禁止**调用 `validateUiActionReceiptCoreV1` / `validateUiActionCommitInputV1` / `validateUiActionPrepareInputV1` / `validateUiActionV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `artifact/domain`
- 嵌套 ExactRef 读取走 INTENT，本刀不另读 ExactRef

缺必填 → `UI_ACTION_INVALID`。

成功 `{ status:"ok", value:{ ref, effectClass, permissionInputRef, expiresAt } }`，递归 freeze。`ref`/`effectClass`/`permissionInputRef` 用 INTENT frozen value。

### 1.2 非目标

Date；fingerprint digest；preview；wait；bounds；Host；persist；独立 `{ expiresAt }`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `UiActionIntent.expiresAt` 为 string。架构 `classifyPath` 只认 `ui-control/domain/`。不 import INTENT 以外的产品。不比较先后。

## 3. 架构位置与调用链

```text
validateUiActionIntentExpiryV1({ ref, effectClass, permissionInputRef, expiresAt })
→ 根四键
→ validateUiActionIntentCoreV1({ ref, effectClass, permissionInputRef })
→ identity expiresAt
→ freeze 或 INTENT 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`UiActionIntent` 四键；001-INTENT；15-001-ID identity leftover；23-001-STAMP 时间串 leftover 纪律；CTR-ITEM-31-001 `UI_ACTION_INVALID`。禁止发明 `UI_EXPIRY_INVALID`。禁止占用 `FX-ITEM-31-001`～`020`。禁止调用 RECEIPT / COMMIT / PREPARE / ACTION 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-31-ui-control/contract.md
docs/items/ITEM-31-ui-control/behavior.md
docs/items/ITEM-31-ui-control/README.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-INTENT.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-EXPIRE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/ui-control/domain/intent-expiry.ts
packages/sdk/test/item-31/fixtures/intent-expiry.v1.json
packages/sdk/test/item-31/p0/intent-expiry.test.ts
```

禁止改 001-A～C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE / ACTION / PREPARE / COMMIT / RECEIPT / INTENT 产品函数体。禁止占用 `FX-ITEM-31-001`～`020`。禁止把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `artifact/domain`。禁止改 ITEM-20 文档或 `skill/domain` 产品。

禁止键：`fingerprint` / `targetFingerprint` / `observationFingerprint` / `preview` / `abortSignal` / `action` / `bounds` / `wait` / `grantRef` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-31-021

**Surface：** `packages/sdk/src/ui-control/domain/intent-expiry.ts#validateUiActionIntentExpiryV1`。无 public export。

**输入 / 输出：** closed `{ ref, effectClass, permissionInputRef, expiresAt }` → frozen 同四键。

**稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_EXPIRY_INVALID` / `UI_INTENT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-31-021`。001-INTENT 回归。不要冻 001 整页。

**版本：** `1`。Date / fingerprint digest / preview / wait / persist / 独立 `{ expiresAt }` / 整包喂 INTENT / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不读 preview。不比较先后。

## 7. 验收

`intent-expiry.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-31-021",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | INTENT 合法三键 + `expiresAt="exp.1"` → `ok` |
| `extra-fingerprint` | 根含 `fingerprint` → `UI_ACTION_INVALID` |
| `extra-preview` | 根含 `preview` → `UI_ACTION_INVALID` |
| `missing-expiry` | 无 `expiresAt` → `UI_ACTION_INVALID` |
| `missing-ref` | 无 `ref` → `UI_ACTION_INVALID` |
| `wrong-kind` | `ref.kind="ui-action-receipt"` → `UI_ACTION_INVALID` |
| `extra-root` | 根含 `persist` → `UI_ACTION_INVALID` |
| `empty-expiry` | `expiresAt=""` → `UI_ACTION_INVALID` |

另证：源码含 `validateUiActionIntentCoreV1` 调用；不得含 `validateUiActionReceiptCoreV1` / `validateUiActionCommitInputV1` / `new Date` / `classifyUiActionEffectClassV1` / `UI_EXPIRY_INVALID` / `sha256Digest` / `from "../../host` / `skill/domain` / `artifact/domain`。001-INTENT 回归仍绿。INTENT 合法三键对本刀非法。本刀合法四键对 INTENT 非法。`expiresAt` 含 NUL 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-31/p0/intent-expiry.test.ts packages/sdk/test/item-31/p0/action-intent.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/ui-control/domain/intent-expiry.ts packages/sdk/test/item-31/p0/intent-expiry.test.ts
git diff --check -- packages/sdk/src/ui-control/domain/intent-expiry.ts packages/sdk/test/item-31/fixtures/intent-expiry.v1.json packages/sdk/test/item-31/p0/intent-expiry.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 INTENT；抽出三键，不整包喂；不 persist / digest / Date；不发明 `UI_EXPIRY_INVALID`；不解 fingerprint / preview / wait
- [x] legal-min 合法；extra fingerprint/preview/root；missing-expiry / missing-ref / wrong-kind / empty-expiry 为 `UI_ACTION_INVALID`
- [x] 不改 INTENT / RECEIPT 产品；31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Date 解析 / fingerprint digest / preview 键 / 独立 `{ expiresAt }` / 整包喂 INTENT / 把 31-001 或 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 页首为 ready。
