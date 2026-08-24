# WO-ITEM-31-001-ACTION UI-control UiAction 联合信封 Domain（无 wait / 无 modifiers / 无 bounds）

> 本页是 ACT-ITEM-31-001 的 **001-ACTION** 唯一开工入口。实现者只读本页、CTR-ITEM-31-016、公共类型 `UiAction`、已验收 [`001-B`](./WO-ITEM-31-001-B.md)、[`001-TEXT`](./WO-ITEM-31-001-TEXT.md)、[`001-KEY`](./WO-ITEM-31-001-KEY.md)、[`001-POINTER`](./WO-ITEM-31-001-POINTER.md)、[`001-NAVIGATE`](./WO-ITEM-31-001-NAVIGATE.md)。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ action }` → **必须调用** 001-B，再按 kind 分派四变体。**不是** classify 微 WO。**不是** 001-B 再包一层 kind。**不是** wait。**不是** modifiers 数组。**不是** bounds。**不得把 31-001 / 20-001 / 10-002 / 12-005 / 13-004 / 08-004 整页标 ready。** 不得改 001-A / 001-B / 001-C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE 产品函数体。不得占用 `FX-ITEM-31-001`～`015`。字母名是 **`ACTION`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-31` / `ACT-ITEM-31-001` 切片 `31-001-ACTION` / `CTR-ITEM-31-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 10/10 + 001-B 10/10 + TEXT 10/10 + KEY 9/9 + POINTER 10/10 + NAVIGATE 9/9；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateUiActionV1`。**不覆盖** wait timeout / modifiers / bounds / Host / 001 整页 |
| 已完成前置 | `WO-ITEM-31-001-NAVIGATE` `done/accepted`。本刀必须调用 001-B / TEXT / KEY / POINTER / NAVIGATE。不调用 OBSERVE / 001-A |
| 直接后继 | leftover prepare 信封已由 [`WO-ITEM-31-001-PREPARE`](./WO-ITEM-31-001-PREPARE.md) 领取。leftover wait timeout 已由 [`WO-ITEM-31-001-WAIT`](./WO-ITEM-31-001-WAIT.md) 领取（`condition` extra）。leftover modifiers 已由 [`WO-ITEM-31-001-MOD`](./WO-ITEM-31-001-MOD.md) 领取（不改 ACTION 产品；ACTION extra-modifiers 仍 extra）。leftover `UiWaitCondition` / bounds / Host 仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` 001-B kind + 四变体信封；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `UiAction` 联合信封 pointer\|key\|text\|navigate + 001-B | **closed**（本刀 leftover 钉） |
| `02` wait `timeoutMs` / `UiWaitCondition` | **out of scope** |
| `03` modifiers 数组 / bounds 数值界 / Host | **out of scope** |
| `04` 31-001 / 20-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **UiAction 联合信封 Domain** 半边。不把 001 标 ready。wait / modifiers / bounds 仍开。

## 1. 功能与目标

给 UI-control action 一条同步 Domain：closed `{ action }` → 冻结四变体之一或稳定错误。不解 wait，不 persist。

### 1.1 leftover 钉

根闭集恰好一键：`action`。

优先级：根信封 → `kind`（001-B）→ 分派。

- **必须**调用 `classifyUiActionKindV1({ kind })`。只传 `{ kind }`。001-B 错误原样返回
- `kind="pointer"`：**必须**调用 `validateUiActionPointerV1({ action })`。POINTER 错误原样返回
- `kind="key"`：**必须**调用 `validateUiActionKeyV1({ action })`。KEY 错误原样返回（含 `modifiers` extra）
- `kind="text"`：**必须**调用 `validateUiActionTextV1({ action })`。TEXT 错误原样返回
- `kind="navigate"`：**必须**调用 `validateUiActionNavigateV1({ action })`。NAVIGATE 错误原样返回
- `kind="wait"` → `UI_ACTION_INVALID`。**禁止**读 `condition` / `timeoutMs`。**禁止**发明 wait Domain
- extra-key / 缺 `action` / 非对象 → `UI_ACTION_INVALID`
- 不发明 `UI_ACTION_UNSUPPORTED` / `UI_WAIT_INVALID` / `UI_ACTION_KIND_INVALID`
- **禁止**调用 `validateUiObserveInputV1` / `sha256Digest` / `new Date` / `new URL`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**`

成功返回对应变体 frozen value。不改写成员。

### 1.2 非目标

wait timeout；modifiers 数组；bounds；observe；Host；001 整页。

## 2. 必要背景与系统边界

公共类型已写死五变体。四 P0 变体 Domain 已验收。wait 字段/数值界未钉，本刀当 extra kind。架构 `classifyPath` 只认 `ui-control/domain/`。

## 3. 架构位置与调用链

```text
validateUiActionV1({ action })
→ 根一键
→ classifyUiActionKindV1
→ pointer|key|text|navigate 分派已验收变体
   wait → UI_ACTION_INVALID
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
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-OBSERVE.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-ACTION.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/ui-control/domain/action.ts
packages/sdk/test/item-31/fixtures/action.v1.json
packages/sdk/test/item-31/p0/action.test.ts
```

禁止改 001-A / 001-B / 001-C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE 产品函数体。禁止占用 `FX-ITEM-31-001`～`015`。禁止把 31-001 / 20-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`targetRef` / `bounds` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `observe`。

## 5. Contract

### CTR-ITEM-31-016

**Surface：** `packages/sdk/src/ui-control/domain/action.ts#validateUiActionV1`。无 public export。

**输入 / 输出：** closed `{ action }` → frozen pointer\|key\|text\|navigate。

**稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_ACTION_UNSUPPORTED`。

**Mock / 消费方：** focused `FX-ITEM-31-016`。001-B / 四变体回归。不要冻 001 整页。

**版本：** `1`。wait / modifiers / bounds / persist / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 observe。不 persist。

## 7. 验收

`action.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-31-016",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-pointer` | primary + `{x:0,y:0}` → `ok` |
| `legal-key` | `key=Enter` → `ok` |
| `legal-text` | ExactRef result-resource → `ok` |
| `legal-navigate` | 非空 identity url → `ok` |
| `wait-kind` | `kind=wait`（001-B 合法）→ `UI_ACTION_INVALID` |
| `extra-modifiers` | key 含 `modifiers` → `UI_ACTION_INVALID` |
| `unknown-kind` | `kind=token` → `UI_ACTION_INVALID` |
| `extra-root` | 根含 `targetRef` → `UI_ACTION_INVALID` |

另证：源码含 `classifyUiActionKindV1` / `validateUiActionPointerV1` / `validateUiActionKeyV1` / `validateUiActionTextV1` / `validateUiActionNavigateV1` 调用；不得含 `validateUiObserveInputV1` / `sha256Digest` / `new Date` / `new URL` / `from "../../host`。001-B 回归仍绿。pointer `-0` 在 POINTER 已证，本刀不重钉。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-31/p0/action.test.ts packages/sdk/test/item-31/p0/action-kind.test.ts packages/sdk/test/item-31/p0/action-text.test.ts packages/sdk/test/item-31/p0/action-key.test.ts packages/sdk/test/item-31/p0/action-pointer.test.ts packages/sdk/test/item-31/p0/action-navigate.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/ui-control/domain/action.ts packages/sdk/test/item-31/p0/action.test.ts
git diff --check -- packages/sdk/src/ui-control/domain/action.ts packages/sdk/test/item-31/fixtures/action.v1.json packages/sdk/test/item-31/p0/action.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-B 与四变体；不调 OBSERVE / digest
- [x] 四变体合法；wait / modifiers extra / 未知 kind 为 `UI_ACTION_INVALID`
- [x] 不改四变体产品；31-001 / 20-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 wait timeout / modifiers 数组 / 把 31-001 或 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 31-001 / 20-001 页首为 ready。
