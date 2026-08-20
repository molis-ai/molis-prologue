# WO-ITEM-31-001-TEXT UI-control text action Domain（无 bounds / 无 Host）

> 本页是 ACT-ITEM-31-001 的 **001-TEXT** 唯一开工入口。实现者只读本页、CTR-ITEM-31-011、公共类型 `UiAction` 的 `text` 变体、已验收 [`001-B`](./WO-ITEM-31-001-B.md)、20-001-INLINE ExactRef leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ action }` → **必须调用** 001-B，再钉 `textResourceRef`。**不是** classify 微 WO。**不是** 001-B 再包一层 kind。**不是** pointer 坐标。**不是** bounds。**不是** observe I/O。**不得把 31-001 / 10-002 / 12-005 / 13-004 / 08-004 整页标 ready。** 不得改 001-A / 001-B / 001-C / KINDS 产品函数体。不得占用 `FX-ITEM-31-001`～`010`。字母名是 **`TEXT`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-31` / `ACT-ITEM-31-001` 切片 `31-001-TEXT` / `CTR-ITEM-31-011` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 10/10 + 001-B 10/10；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateUiActionTextV1`。**不覆盖** pointer/key/navigate/wait 字段、bounds、001 整页 |
| 已完成前置 | `WO-ITEM-31-001-B` `done/accepted`。本刀必须调用 001-B。不调用 001-A / 001-C / KINDS |
| 直接后继 | [`WO-ITEM-31-001-KEY`](./WO-ITEM-31-001-KEY.md) 领取 key 变体。leftover modifiers / pointer 坐标 / url / wait timeout / bounds / Host 仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` 001-B kind + INLINE `ExactRef<"result-resource">` leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `UiAction` text 变体 `{ kind, textResourceRef }` + 001-B | **closed**（本刀 leftover 钉） |
| `02` pointer `point`/`button`、key `modifiers`、navigate `url`、wait `timeoutMs` | **out of scope** |
| `03` bounds 数值界 / observe / adapter / Host | **out of scope** |
| `04` 31-001 / 10-002 / 12-005 / 13-004 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **text action Domain** 半边。不把 001 标 ready。坐标 / bounds / Host 仍开。

## 1. 功能与目标

给 UI-control text action 一条同步 Domain 校验：closed `{ action }` → 冻结 text 变体或稳定错误。不读坐标，不 observe，不 persist。

### 1.1 leftover 钉

根闭集恰好一键：`action`。`action` 闭集恰好两键：`kind`、`textResourceRef`。

优先级：根信封 → `kind`（001-B）→ ref。

- **必须**调用 `classifyUiActionKindV1({ kind })`。只传 `{ kind }`，不得把 `textResourceRef` 喂给 001-B
- 001-B 错误原样返回
- `kind` 不是 `"text"` → `UI_ACTION_INVALID`（本刀不解 pointer/key/navigate/wait 字段）
- `textResourceRef` leftover 钉自 20-001-INLINE：`ExactRef<"result-resource">` 三键 `{ kind, id, revision }`；`kind==="result-resource"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` `1..2147483647` 非 `-0`
- 仓库无独立 `ResultResourceRef` 类型，不发明外国 type
- extra-key（含 `point` / `button` / `url` / `timeoutMs` / `modifiers` / `condition` / `targetRef` / `fingerprint` / `callback` / `execute` / `grant`）/ 缺键 / 坏 ref → `UI_ACTION_INVALID`
- 不发明 `UI_TEXT_INVALID`。不发 `UI_ACTION_UNSUPPORTED` / `UI_CONTROL_UNAVAILABLE`
- **禁止**调用 `classifyUiObservationKindV1` / `classifyUiPointerButtonV1` / `validateUiObservationKindsV1` / `sha256Digest`
- 无 `Date`；不 import `host/` / `skill/domain` / `session/**` / `agent/**`

成功 `{ status:"ok", value:{ kind:"text", textResourceRef } }`，递归 freeze。

### 1.2 非目标

pointer 坐标/button；key modifiers；navigate url；wait condition/timeout；bounds；observe；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `{ kind:"text"; textResourceRef: ResultResourceRef }`。001-B 已钉五字面。`ResultResourceRef` leftover 钉同 INLINE。本刀只收 text 变体。架构 `classifyPath` 只认 `ui-control/domain/`。

## 3. 架构位置与调用链

```text
validateUiActionTextV1({ action })
→ 根一键
→ classifyUiActionKindV1({ kind })
→ kind="text" + ExactRef<"result-resource">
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
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-TEXT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/ui-control/domain/action-text.ts
packages/sdk/test/item-31/fixtures/action-text.v1.json
packages/sdk/test/item-31/p0/action-text.test.ts
```

禁止改 001-A / 001-B / 001-C / KINDS 产品函数体。禁止占用 `FX-ITEM-31-001`～`010`。禁止把 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`point` / `button` / `url` / `timeoutMs` / `modifiers` / `condition` / `targetRef` / `fingerprint` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-31-011

**Surface：** `packages/sdk/src/ui-control/domain/action-text.ts#validateUiActionTextV1`。无 public export。

**输入 / 输出：** closed `{ action }` → frozen `{ kind:"text", textResourceRef }`。

**稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_ACTION_UNSUPPORTED` / `UI_CONTROL_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-31-011`。001-B 回归。后继 pointer/key/navigate/wait。不要冻 001 整页。

**版本：** `1`。坐标 / bounds / persist / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 observe。不 persist。

## 7. 验收

`action-text.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-31-011",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-text` | `kind=text` + 合法 ExactRef → `ok` |
| `pointer-kind` | `kind=pointer` → `UI_ACTION_INVALID` |
| `unknown-kind` | `kind=token` → `UI_ACTION_INVALID` |
| `extra-url` | action 含 `url` → `UI_ACTION_INVALID` |
| `empty-id` | `id=""` → `UI_ACTION_INVALID` |
| `bad-ref-kind` | ref `kind=tool` → `UI_ACTION_INVALID` |
| `extra-root` | 根含 `targetRef` → `UI_ACTION_INVALID` |
| `neg-zero-rev` | focused 另证 `revision=-0` → `UI_ACTION_INVALID` |

fixture 至少含前七案；`-0` 因 JSON 无法表达，放 focused 另证。另证：源码含 `classifyUiActionKindV1` 调用；不得含 `classifyUiObservationKindV1` / `classifyUiPointerButtonV1` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain`。001-B 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-31/p0/action-text.test.ts packages/sdk/test/item-31/p0/action-kind.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/ui-control/domain/action-text.ts packages/sdk/test/item-31/p0/action-text.test.ts
git diff --check -- packages/sdk/src/ui-control/domain/action-text.ts packages/sdk/test/item-31/fixtures/action-text.v1.json packages/sdk/test/item-31/p0/action-text.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-B；不调 001-A / 001-C / KINDS
- [x] text 合法；pointer / extra / 空 id / 坏 ref 为 `UI_ACTION_INVALID`
- [x] 不改 001-A/B/C/KINDS 产品；001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要坐标 / bounds / observe / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
