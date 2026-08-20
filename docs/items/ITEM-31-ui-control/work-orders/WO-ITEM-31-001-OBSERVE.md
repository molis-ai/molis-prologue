# WO-ITEM-31-001-OBSERVE UI-control observe 信封 Domain（无 bounds / 无 wait / 无 Host）

> 本页是 ACT-ITEM-31-001 的 **001-OBSERVE** 唯一开工入口。实现者只读本页、CTR-ITEM-31-015、公共类型 `UiObserveInput` 的 `targetRef`/`kinds`、已验收 [`001-KINDS`](./WO-ITEM-31-001-KINDS.md)、20-001-INLINE ExactRef leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ targetRef, kinds }` → **必须调用** KINDS，再钉 `targetRef`。**不是** classify 微 WO。**不是** KINDS 再包一层 kinds。**不是** bounds 数值界。**不是** wait。**不得把 31-001 / 20-001 / 10-002 / 12-005 / 13-004 / 08-004 整页标 ready。** 不得改 001-A / 001-B / 001-C / KINDS / TEXT / KEY / POINTER / NAVIGATE 产品函数体。不得占用 `FX-ITEM-31-001`～`014`。字母名是 **`OBSERVE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-31` / `ACT-ITEM-31-001` 切片 `31-001-OBSERVE` / `CTR-ITEM-31-015` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 11/11 + KINDS 10/10；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateUiObserveInputV1`。**不覆盖** bounds 数值界、wait、Host、001 整页 |
| 已完成前置 | `WO-ITEM-31-001-KINDS` `done/accepted`。本刀必须调用 KINDS。不调用 001-B / TEXT / wait |
| 直接后继 | [`WO-ITEM-31-001-ACTION`](./WO-ITEM-31-001-ACTION.md) 领取 UiAction 联合信封。leftover wait timeout / modifiers / bounds / Host 仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` KINDS 数组 + INLINE ExactRef leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `UiObserveInput.targetRef`/`kinds` + KINDS | **closed**（本刀 leftover 钉） |
| `02` `UiObservationBounds` 数值界 / abortSignal | **out of scope** |
| `03` wait / `UiWaitCondition` / timeout | **out of scope** |
| `04` 31-001 / 20-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **observe 信封 Domain** 半边。不把 001 标 ready。bounds / wait / Host 仍开。

## 1. 功能与目标

给 observe 一条同步 Domain：closed `{ targetRef, kinds }` → 冻结信封或稳定错误。不读 bounds，不 persist。

### 1.1 leftover 钉

根闭集恰好两键：`targetRef`、`kinds`。

优先级：根信封 → KINDS → ExactRef。

- **必须**调用 `validateUiObservationKindsV1({ kinds })`。只传 `{ kinds }`。KINDS 错误原样返回
- `targetRef` leftover 钉自 INLINE ExactRef：三键 `{ kind, id, revision }`；`kind==="ui-target"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision `1..2147483647` 非 `-0`
- extra-key（含 `bounds` / `abortSignal` / `action` / `timeoutMs`）/ 缺必填 / 坏 ref → `UI_OBSERVATION_INVALID`
- 不发明 `UI_TARGET_INVALID` / `UI_OBSERVE_INVALID`
- **禁止**调用 `validateUiActionNavigateV1` / `sha256Digest` / `new Date`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**`

成功 `{ status:"ok", value:{ targetRef, kinds } }`，递归 freeze。`kinds` 用 KINDS frozen 数组。

### 1.2 非目标

bounds 上界；wait；Host adapter；31-001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `UiObserveInput`。KINDS 已验收 kinds 数组。bounds 数值界未钉，本刀当 extra。架构 `classifyPath` 只认 `ui-control/domain/`。

## 3. 架构位置与调用链

```text
validateUiObserveInputV1({ targetRef, kinds })
→ 根两键
→ validateUiObservationKindsV1
→ ExactRef ui-target
→ freeze 或稳定错误
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-31-ui-control/contract.md
docs/items/ITEM-31-ui-control/behavior.md
docs/items/ITEM-31-ui-control/README.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-NAVIGATE.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-OBSERVE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/ui-control/domain/observe-input.ts
packages/sdk/test/item-31/fixtures/observe-input.v1.json
packages/sdk/test/item-31/p0/observe-input.test.ts
```

禁止改 001-A～C / KINDS / TEXT / KEY / POINTER / NAVIGATE 产品函数体。禁止占用 `FX-ITEM-31-001`～`014`。禁止把 31-001 / 20-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`bounds` / `abortSignal` / `action` / `timeoutMs` / `fingerprint` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-31-015

**Surface：** `packages/sdk/src/ui-control/domain/observe-input.ts#validateUiObserveInputV1`。无 public export。

**输入 / 输出：** closed `{ targetRef, kinds }` → frozen `{ targetRef, kinds }`。

**稳定错误：** `UI_OBSERVATION_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-31-015`。KINDS 回归。后继 bounds。不要冻 001 整页。

**版本：** `1`。bounds 数值界 / wait / persist / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不读 bounds。

## 7. 验收

`observe-input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-31-015",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-dom` | targetRef + `kinds=["dom"]` → `ok` |
| `legal-two` | `["dom","screenshot"]` → `ok` |
| `extra-bounds` | 根含 `bounds` → `UI_OBSERVATION_INVALID` |
| `empty-kinds` | `kinds=[]` → `UI_OBSERVATION_INVALID` |
| `unknown-kind` | `kinds=["camera"]` → `UI_OBSERVATION_INVALID` |
| `empty-id` | `targetRef.id=""` → `UI_OBSERVATION_INVALID` |
| `extra-root` | 根含 `action` → `UI_OBSERVATION_INVALID` |
| `extra-ref` | targetRef 含 `path` → `UI_OBSERVATION_INVALID` |

另证：源码含 `validateUiObservationKindsV1` 调用；不得含 `validateUiActionNavigateV1` / `sha256Digest` / `new Date` / `from "../../host`。KINDS 回归仍绿。revision `-0` 在 focused TS 另证。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-31/p0/observe-input.test.ts packages/sdk/test/item-31/p0/observation-kinds.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/ui-control/domain/observe-input.ts packages/sdk/test/item-31/p0/observe-input.test.ts
git diff --check -- packages/sdk/src/ui-control/domain/observe-input.ts packages/sdk/test/item-31/fixtures/observe-input.v1.json packages/sdk/test/item-31/p0/observe-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 KINDS；不调 wait / NAVIGATE
- [x] legal-dom 合法；bounds extra / 空 kinds / 空 id 为 `UI_OBSERVATION_INVALID`
- [x] 不改 KINDS / action 产品；31-001 / 20-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 bounds 数值界 / wait / 把 31-001 或 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 31-001 / 20-001 页首为 ready。
