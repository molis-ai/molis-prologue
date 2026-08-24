# WO-ITEM-31-001-KEY UI-control key action Domain（无 modifiers / 无 Host）

> 本页是 ACT-ITEM-31-001 的 **001-KEY** 唯一开工入口。实现者只读本页、CTR-ITEM-31-012、公共类型 `UiAction` 的 `key` 变体、已验收 [`001-B`](./WO-ITEM-31-001-B.md)、15-001-ID identity leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ action }` → **必须调用** 001-B，再钉 `key` 字符串。**不是** classify 微 WO。**不是** 001-B 再包一层 kind。**不是** modifiers 数组。**不是** pointer 坐标。**不是** bounds。**不得把 31-001 / 10-002 / 12-005 / 13-004 / 08-004 整页标 ready。** 不得改 001-A / 001-B / 001-C / KINDS / TEXT 产品函数体。不得占用 `FX-ITEM-31-001`～`011`。字母名是 **`KEY`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-31` / `ACT-ITEM-31-001` 切片 `31-001-KEY` / `CTR-ITEM-31-012` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 9/9 + 001-B 10/10；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateUiActionKeyV1`。**不覆盖** modifiers、pointer/text/navigate/wait 字段、bounds、001 整页 |
| 已完成前置 | `WO-ITEM-31-001-B` `done/accepted`。本刀必须调用 001-B。不调用 001-A / 001-C / KINDS / TEXT |
| 直接后继 | leftover pointer 已由 POINTER 领取。leftover wait timeout 已由 WAIT 领取。leftover modifiers 已由 [`WO-ITEM-31-001-MOD`](./WO-ITEM-31-001-MOD.md) 领取（不改 KEY 产品；KEY extra-modifiers 仍 extra）。leftover `UiWaitCondition` / bounds / Host 仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` 001-B kind + 15-001-ID identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `UiAction` key 变体 `{ kind, key }` + 001-B | **closed**（本刀 leftover 钉） |
| `02` `modifiers` 数组界 / pointer `point` / navigate `url` / wait `timeoutMs` | **out of scope** |
| `03` bounds 数值界 / observe / adapter / Host | **out of scope** |
| `04` 31-001 / 10-002 / 12-005 / 13-004 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **key action Domain** 半边。不把 001 标 ready。modifiers / 坐标 / Host 仍开。

## 1. 功能与目标

给 UI-control key action 一条同步 Domain 校验：closed `{ action }` → 冻结 key 变体或稳定错误。不读 modifiers，不 observe，不 persist。

### 1.1 leftover 钉

根闭集恰好一键：`action`。`action` 闭集恰好两键：`kind`、`key`。

优先级：根信封 → `kind`（001-B）→ `key` 字符串。

- **必须**调用 `classifyUiActionKindV1({ kind })`。只传 `{ kind }`，不得把 `key` 喂给 001-B
- 001-B 错误原样返回
- `kind` 不是 `"key"` → `UI_ACTION_INVALID`（本刀不解 pointer/text/navigate/wait 字段）
- `key` leftover 钉自 15-001-ID identity leftover：非空 string，UTF-8 `1..256`，无 NUL / unpaired surrogate。**不**发明 ExactRef 正则或键盘枚举
- `modifiers` 数值界未钉：根或 action 含 `modifiers` → `UI_ACTION_INVALID`（同 15-001-DEF 把未钉 `timeoutMs` 当 extra）
- extra-key（含 `point` / `button` / `url` / `timeoutMs` / `modifiers` / `condition` / `textResourceRef` / `targetRef` / `fingerprint` / `callback` / `execute` / `grant`）/ 缺键 / 空 `key` → `UI_ACTION_INVALID`
- 不发明 `UI_KEY_INVALID`。不发 `UI_ACTION_UNSUPPORTED` / `UI_CONTROL_UNAVAILABLE`
- **禁止**调用 `validateUiActionTextV1` / `classifyUiPointerButtonV1` / `sha256Digest`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**`

成功 `{ status:"ok", value:{ kind:"key", key } }`，递归 freeze。

### 1.2 非目标

modifiers 数组；pointer 坐标/button；text ref；navigate url；wait condition/timeout；bounds；observe；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `{ kind:"key"; key: string; modifiers?: readonly string[] }`。001-B 已钉五字面。modifiers 数组界未写，本刀当 extra。字符串上界 leftover 钉既有 identity leftover，不发明键盘表。架构 `classifyPath` 只认 `ui-control/domain/`。

## 3. 架构位置与调用链

```text
validateUiActionKeyV1({ action })
→ 根一键
→ classifyUiActionKindV1({ kind })
→ kind="key" + identity 字符串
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
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-KEY.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/ui-control/domain/action-key.ts
packages/sdk/test/item-31/fixtures/action-key.v1.json
packages/sdk/test/item-31/p0/action-key.test.ts
```

禁止改 001-A / 001-B / 001-C / KINDS / TEXT 产品函数体。禁止占用 `FX-ITEM-31-001`～`011`。禁止把 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`point` / `button` / `url` / `timeoutMs` / `modifiers` / `condition` / `textResourceRef` / `targetRef` / `fingerprint` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-31-012

**Surface：** `packages/sdk/src/ui-control/domain/action-key.ts#validateUiActionKeyV1`。无 public export。

**输入 / 输出：** closed `{ action }` → frozen `{ kind:"key", key }`。

**稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_ACTION_UNSUPPORTED` / `UI_CONTROL_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-31-012`。001-B 回归。后继 modifiers / pointer。不要冻 001 整页。

**版本：** `1`。modifiers / 坐标 / persist / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 observe。不 persist。

## 7. 验收

`action-key.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-31-012",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-enter` | `kind=key` + `key="Enter"` → `ok` |
| `text-kind` | `kind=text` → `UI_ACTION_INVALID` |
| `unknown-kind` | `kind=token` → `UI_ACTION_INVALID` |
| `extra-modifiers` | action 含 `modifiers` → `UI_ACTION_INVALID` |
| `empty-key` | `key=""` → `UI_ACTION_INVALID` |
| `extra-root` | 根含 `targetRef` → `UI_ACTION_INVALID` |
| `nul-key` | focused 另证 `key` 含 NUL → `UI_ACTION_INVALID` |

fixture 至少含前六案；NUL 因 JSON 转义易混，放 focused 另证。另证：源码含 `classifyUiActionKindV1` 调用；不得含 `validateUiActionTextV1` / `classifyUiPointerButtonV1` / `sha256Digest` / `new Date` / `from "../../host`。001-B 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-31/p0/action-key.test.ts packages/sdk/test/item-31/p0/action-kind.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/ui-control/domain/action-key.ts packages/sdk/test/item-31/p0/action-key.test.ts
git diff --check -- packages/sdk/src/ui-control/domain/action-key.ts packages/sdk/test/item-31/fixtures/action-key.v1.json packages/sdk/test/item-31/p0/action-key.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-B；不调 TEXT / 001-A / 001-C
- [x] Enter 合法；text / extra modifiers / 空 key 为 `UI_ACTION_INVALID`
- [x] 不改 001-A/B/C/KINDS/TEXT 产品；001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 modifiers 数组界 / 坐标 / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
