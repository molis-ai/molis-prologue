# WO-ITEM-31-001-POINTER UI-control pointer action Domain（无 bounds 上界 / 无 Host）

> 本页是 ACT-ITEM-31-001 的 **001-POINTER** 唯一开工入口。实现者只读本页、CTR-ITEM-31-013、公共类型 `UiAction` 的 `pointer` 变体、已验收 [`001-B`](./WO-ITEM-31-001-B.md)、[`001-C`](./WO-ITEM-31-001-C.md)。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ action }` → **必须调用** 001-B 与 001-C，再钉 `point`。**不是** classify 微 WO。**不是** 001-C 再包一层 button。**不是** `UiActionBounds` 上界。**不是** observe I/O。**不得把 31-001 / 10-002 / 12-005 / 13-004 / 08-004 整页标 ready。** 不得改 001-A / 001-B / 001-C / KINDS / TEXT / KEY 产品函数体。不得占用 `FX-ITEM-31-001`～`012`。字母名是 **`POINTER`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-31` / `ACT-ITEM-31-001` 切片 `31-001-POINTER` / `CTR-ITEM-31-013` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 10/10 + 001-B 10/10 + 001-C 7/7；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateUiActionPointerV1`。**不覆盖** bounds 上界、key/text/navigate/wait、001 整页 |
| 已完成前置 | `WO-ITEM-31-001-B` / `001-C` `done/accepted`。本刀必须调用 001-B 与 001-C。不调用 001-A / KINDS / TEXT / KEY |
| 直接后继 | [`WO-ITEM-31-001-NAVIGATE`](./WO-ITEM-31-001-NAVIGATE.md) 领取 navigate 变体。leftover modifiers / wait timeout / bounds / Host 仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` 001-B kind + 001-C button + 合同 `point:{x,y}`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `UiAction` pointer 变体 `{ kind, point, button }` + 001-B + 001-C | **closed**（本刀 leftover 钉） |
| `02` `UiActionBounds` / observation 上界、key modifiers、navigate `url`、wait `timeoutMs` | **out of scope** |
| `03` observe / adapter / Host | **out of scope** |
| `04` 31-001 / 10-002 / 12-005 / 13-004 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **pointer action Domain** 半边。不把 001 标 ready。bounds 上界 / Host 仍开。

## 1. 功能与目标

给 UI-control pointer action 一条同步 Domain 校验：closed `{ action }` → 冻结 pointer 变体或稳定错误。不对照 observation 上界，不 observe，不 persist。

### 1.1 leftover 钉

根闭集恰好一键：`action`。`action` 闭集恰好三键：`kind`、`point`、`button`。

优先级：根信封 → `kind`（001-B）→ `button`（001-C）→ `point`。

- **必须**调用 `classifyUiActionKindV1({ kind })`。只传 `{ kind }`
- 001-B 错误原样返回
- `kind` 不是 `"pointer"` → `UI_ACTION_INVALID`（本刀不解 key/text/navigate/wait）
- **必须**调用 `classifyUiPointerButtonV1({ button })`。只传 `{ button }`
- 001-C 错误原样返回
- `point` leftover 钉：闭集 `{ x, y }`；`x`/`y` leftover 钉合同 `number`：`typeof === "number"`、`Number.isFinite`、禁止 `-0`。**不**发明整数约束。**不**发明 `0..N` 上界（那是 bounds leftover）
- extra-key（含 `url` / `timeoutMs` / `modifiers` / `key` / `textResourceRef` / `targetRef` / `fingerprint` / `callback` / `execute` / `grant`）/ 缺键 / 非 finite / `-0` → `UI_ACTION_INVALID`
- 不发明 `UI_POINT_INVALID`。不发 `UI_ACTION_UNSUPPORTED` / `UI_CONTROL_UNAVAILABLE`
- **禁止**调用 `validateUiActionKeyV1` / `validateUiActionTextV1` / `sha256Digest`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**`

成功 `{ status:"ok", value:{ kind:"pointer", point:{x,y}, button } }`，递归 freeze。

### 1.2 非目标

bounds 上界；key modifiers；text ref；navigate url；wait condition/timeout；observe；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `{ kind:"pointer"; point:{x:number;y:number}; button }`。001-B / 001-C 已钉 kind 与 button。越界对照 observation/action bounds 仍归 001 整页。本刀只收有限坐标，不发明像素上界。架构 `classifyPath` 只认 `ui-control/domain/`。

## 3. 架构位置与调用链

```text
validateUiActionPointerV1({ action })
→ 根一键
→ classifyUiActionKindV1({ kind })
→ classifyUiPointerButtonV1({ button })
→ point {x,y} finite
→ freeze 或 UI_ACTION_INVALID
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-31-ui-control/contract.md
docs/items/ITEM-31-ui-control/behavior.md
docs/items/ITEM-31-ui-control/README.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-B.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-C.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-KEY.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-POINTER.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/ui-control/domain/action-pointer.ts
packages/sdk/test/item-31/fixtures/action-pointer.v1.json
packages/sdk/test/item-31/p0/action-pointer.test.ts
```

禁止改 001-A / 001-B / 001-C / KINDS / TEXT / KEY 产品函数体。禁止占用 `FX-ITEM-31-001`～`012`。禁止把 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`url` / `timeoutMs` / `modifiers` / `key` / `textResourceRef` / `targetRef` / `fingerprint` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-31-013

**Surface：** `packages/sdk/src/ui-control/domain/action-pointer.ts#validateUiActionPointerV1`。无 public export。

**输入 / 输出：** closed `{ action }` → frozen `{ kind:"pointer", point, button }`。

**稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_ACTION_UNSUPPORTED` / `UI_CONTROL_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-31-013`。001-B / 001-C 回归。后继 bounds。不要冻 001 整页。

**版本：** `1`。bounds 上界 / persist / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 observe。不 persist。不对照 observation 宽高。

## 7. 验收

`action-pointer.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-31-013",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-primary` | `kind=pointer` + `{x:0,y:0}` + `primary` → `ok` |
| `legal-secondary` | `button=secondary` + 负坐标 → `ok` |
| `key-kind` | `kind=key` → `UI_ACTION_INVALID` |
| `unknown-button` | `button=middle` → `UI_ACTION_INVALID` |
| `extra-url` | action 含 `url` → `UI_ACTION_INVALID` |
| `nan-x` | `x=null` 或非 number → `UI_ACTION_INVALID` |
| `extra-root` | 根含 `targetRef` → `UI_ACTION_INVALID` |
| `neg-zero-x` | focused 另证 `x=-0` → `UI_ACTION_INVALID` |

fixture 至少含前七案；`-0` 因 JSON 无法表达，放 focused 另证。另证：源码含 `classifyUiActionKindV1` / `classifyUiPointerButtonV1` 调用；不得含 `validateUiActionKeyV1` / `validateUiActionTextV1` / `sha256Digest` / `new Date` / `from "../../host`。001-B / 001-C 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-31/p0/action-pointer.test.ts packages/sdk/test/item-31/p0/action-kind.test.ts packages/sdk/test/item-31/p0/pointer-button.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/ui-control/domain/action-pointer.ts packages/sdk/test/item-31/p0/action-pointer.test.ts
git diff --check -- packages/sdk/src/ui-control/domain/action-pointer.ts packages/sdk/test/item-31/fixtures/action-pointer.v1.json packages/sdk/test/item-31/p0/action-pointer.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-B 与 001-C；不调 KEY / TEXT
- [x] primary/secondary 合法；key / extra / 非 number / `-0` 为 `UI_ACTION_INVALID`
- [x] 不改 001-A/B/C/KINDS/TEXT/KEY 产品；001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 bounds 上界 / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
