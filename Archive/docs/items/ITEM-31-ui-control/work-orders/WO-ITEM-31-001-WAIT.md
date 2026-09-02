# WO-ITEM-31-001-WAIT UI-control wait action Domain（无 UiWaitCondition 文法 / 无 modifiers / 无 bounds）

> 本页是 ACT-ITEM-31-001 的 **001-WAIT** 唯一开工入口。实现者只读本页、CTR-ITEM-31-026、公共类型 `UiAction` 的 `wait` 变体、已验收 [`001-B`](./WO-ITEM-31-001-B.md)、[`001-ACTION`](./WO-ITEM-31-001-ACTION.md) leftover wait extra、31-001-POINTER finite number leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ action }` → **必须调用** 001-B，再钉 `timeoutMs`。**不是** classify 微 WO。**不是** 001-B 再包一层 kind。**不是** wrapping ACTION leftover wait extra（ACTION leftover 已列 wait 为后继 unique；ACTION 不解 `condition` / `timeoutMs`；本刀 wait callCount 从 0 起）。**不是** wrapping KEY leftover modifiers。**不是** wrapping OBSERVE leftover bounds。**不是** `UiWaitCondition` 文法。**不是** `UiActionBounds` 上界。**不是** Host。**不得把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 / 15-001 整页标 ready。** 不得改 001-A～C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE / ACTION / PREPARE / COMMIT / RECEIPT / INTENT / EXPIRE / EFFECT / VIEW / SIGHT / JOIN 产品函数体。不得占用 `FX-ITEM-31-001`～`025`。字母名是 **`WAIT`**。路径 `WO-ITEM-31-001-WAIT`。不得用 ACTION / KEY / JOIN / VIEW / EFFECT / SIGHT / OBSERVE / PREPARE / COMMIT / RECEIPT / INTENT / EXPIRE / KINDS / LINE。路径与 `WO-ITEM-17-001-WAIT` 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-31` / `ACT-ITEM-31-001` 切片 `31-001-WAIT` / `CTR-ITEM-31-026` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover wait timeoutMs：legal-zero/legal-ms ok；pointer/unknown/extra-condition/null/extra-root/missing-timeout/neg-zero UI_ACTION_INVALID；focused 12/12；001-B 10/10；ACTION 10/10；isolated tsc 0；ARCHITECTURE_VALID；无 `UI_WAIT_INVALID`；condition extra；未改 ACTION 产品；001 整页仍 blocked |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateUiActionWaitV1`。**不覆盖** `UiWaitCondition` 嵌套文法、modifiers 数组、bounds 数值界、Host、persist、Date、001 整页 |
| 已完成前置 | `WO-ITEM-31-001-B` `done/accepted`。本刀必须调用 001-B。只传 `{ kind }`。不调用 ACTION / KEY / POINTER / TEXT / NAVIGATE / OBSERVE / JOIN |
| 直接后继 | leftover modifiers 已由 [`WO-ITEM-31-001-MOD`](./WO-ITEM-31-001-MOD.md) 领取。leftover `UiWaitCondition` 公式 / bounds / Host 仍开。001 整页仍 blocked。不得把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 / 15-001 标 ready |
| 迁移分类 | `适配复用` 001-B kind + POINTER leftover-pin finite number；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `UiAction` wait 变体 `{ kind, timeoutMs }` + 001-B + POINTER finite number leftover | **closed**（本刀 leftover 钉） |
| `02` `UiWaitCondition` 嵌套文法 / modifiers 数组 / bounds 数值界 | **out of scope** |
| `03` observe / adapter / Host / persist / Date | **out of scope** |
| `04` 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 / 15-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **wait action Domain** 半边。不把 001 标 ready。`UiWaitCondition` 公式未钉：公共类型已写死 `condition: UiWaitCondition`，仓库无该 type 定义。**禁止**发明第二套 wait condition dialect。**禁止** leftover 钉 `condition` identity。`condition` 当 extra，留给下一 leftover。timeoutMs-only 不是 过薄：001-B 只分类 `kind="wait"`；本刀 leftover 钉 `timeoutMs` finite number 非 `-0`（POINTER analog）；ACTION leftover 已列 wait 为后继 unique 且 ACTION wait callCount=0。wrapping ACTION leftover wait extra 当 wait Domain **不是** wrapping。wrapping KEY leftover modifiers 当 wait **过薄**。wrapping OBSERVE leftover bounds 当 wait **过薄**。禁止发明 `UI_WAIT_INVALID`。禁止 `new Date`。禁止新建 classify。

ACTION 已收口四变体，把 `kind="wait"` 当 extra，**禁止**读 `condition` / `timeoutMs`。本刀独立可观察：ACTION 合法 pointer 对本刀非法。本刀合法 `{ kind:"wait", timeoutMs }` 对 ACTION 非法。001-B 合法 `{ kind:"wait" }` 对本刀非法（缺 `timeoutMs`）。公共类型形 `{ kind:"wait", condition, timeoutMs }` 对本刀非法（`condition` extra）。

## 1. 功能与目标

给 UI-control wait action 一条同步 Domain 校验：closed `{ action }` → 冻结 wait 变体或稳定错误。不读 `condition` 文法，不对照 bounds 上界，不 observe，不 persist。

### 1.1 leftover 钉

根闭集恰好一键：`action`。`action` 闭集恰好两键：`kind`、`timeoutMs`。

优先级：根信封 → `kind`（001-B）→ `timeoutMs`。

- **必须**调用 `classifyUiActionKindV1({ kind })`。只传 `{ kind }`，不得把 `timeoutMs` / `condition` 喂给 001-B
- 001-B 错误原样返回
- `kind` 不是 `"wait"` → `UI_ACTION_INVALID`（本刀不解 pointer/key/text/navigate 字段）
- `timeoutMs` leftover 钉自 POINTER finite number leftover：`typeof === "number"`、`Number.isFinite`、禁止 `-0`。**不**发明整数约束。**不**发明 `0..N` 上界（那是 `UiActionBounds` leftover）。**不**发明必须为正
- `condition` 公式未钉：根或 action 含 `condition` → `UI_ACTION_INVALID`。**禁止** leftover 钉 identity object。**禁止**发明 `{ type:"idle" }` 或空对象 dialect
- extra-key（含 `condition` / `modifiers` / `bounds` / `point` / `button` / `key` / `url` / `textResourceRef` / `targetRef` / `fingerprint` / `callback` / `execute` / `grant` / `persist` / `path`）/ 缺键 / 非 finite / `-0` → `UI_ACTION_INVALID`
- 不发明 `UI_WAIT_INVALID`。不发 `UI_ACTION_UNSUPPORTED` / `UI_CONTROL_UNAVAILABLE`
- **禁止**调用 `validateUiActionV1` / `validateUiActionPointerV1` / `validateUiActionKeyV1` / `validateUiActionTextV1` / `validateUiActionNavigateV1` / `validateUiObserveInputV1` / `sha256Digest` / `new Date`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain`
- **禁止** leftover 钉 modifiers 数组、bounds 数值界、Host、persist、Date

成功 `{ status:"ok", value:{ kind:"wait", timeoutMs } }`，递归 freeze。成功值不得含 `condition` / `modifiers` / `bounds`。

### 1.2 非目标

`UiWaitCondition` 文法；modifiers 数组；bounds 上界；Host；persist；Date；wrapping ACTION leftover wait extra 进 ACTION 产品；wrapping KEY leftover modifiers；wrapping OBSERVE leftover bounds；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `{ kind:"wait"; condition: UiWaitCondition; timeoutMs: number }`。001-B 已钉五字面。ACTION leftover 把 wait 当 extra，禁止发明 wait Domain。本刀领取该后继 unique。`UiWaitCondition` 无定义，公式未钉，本刀当 extra，不发明 dialect。`timeoutMs` 合同只写 `number`；上界仍归 bounds leftover。架构 `classifyPath` 只认 `ui-control/domain/`。不改 ACTION 产品；ACTION 仍把 wait 当 extra。

## 3. 架构位置与调用链

```text
validateUiActionWaitV1({ action })
→ 根一键
→ classifyUiActionKindV1({ kind })
→ kind="wait" + timeoutMs finite 非 -0
→ freeze 或 UI_ACTION_INVALID
```

无 public facade。无 Promise。无 Port。Owner：ITEM-31 Domain。上游：001-B。下游：focused 测试。不跨 ITEM-17 wait。

### 3.1 只读 accepted source

`UiAction` wait 变体 `timeoutMs: number`；001-B；001-ACTION leftover wait extra；POINTER finite number leftover；CTR-ITEM-31-001 `UI_ACTION_INVALID`。禁止发明 `UI_WAIT_INVALID`。禁止占用 `FX-ITEM-31-001`～`025`。禁止调用 ACTION / KEY / POINTER / TEXT / NAVIGATE / OBSERVE / JOIN 产品。禁止 leftover 钉 `condition` identity。禁止 leftover 钉 modifiers / bounds / Host / persist / Date。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-31-ui-control/contract.md
docs/items/ITEM-31-ui-control/behavior.md
docs/items/ITEM-31-ui-control/README.md
docs/items/ITEM-31-ui-control/plan.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-ACTION.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-JOIN.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-WAIT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/ui-control/domain/action-wait.ts
packages/sdk/test/item-31/fixtures/action-wait.v1.json
packages/sdk/test/item-31/p0/action-wait.test.ts
```

禁止改 001-A～C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE / ACTION / PREPARE / COMMIT / RECEIPT / INTENT / EXPIRE / EFFECT / VIEW / SIGHT / JOIN 产品函数体。禁止占用 `FX-ITEM-31-001`～`025`。禁止把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 / 15-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `host/`。禁止改 ITEM-17 文档或产品。禁止改 `docs/wyj-verify` / `docs/ox-check`。

禁止键：`condition` / `modifiers` / `bounds` / `point` / `button` / `key` / `url` / `textResourceRef` / `targetRef` / `fingerprint` / `callback` / `execute` / `grant` / `persist` / `path`。

模块职责：根闭集校验；抽出 `{ kind }` 调 001-B；leftover 钉 `timeoutMs` finite number；冻结成功值。不复制 ACTION 四变体。不读 `condition` 嵌套键。

## 5. Contract

### CTR-ITEM-31-026

**Surface：** `packages/sdk/src/ui-control/domain/action-wait.ts#validateUiActionWaitV1`。无 public export。

**输入 / 输出：** closed `{ action }` → frozen `{ kind:"wait", timeoutMs }`。

**稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_WAIT_INVALID` / `UI_ACTION_UNSUPPORTED` / `UI_CONTROL_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-31-026`。001-B 回归。不要冻 001 整页。不要改 ACTION 产品。

**版本：** `1`。`UiWaitCondition` 文法 / leftover 钉 condition identity / leftover 钉 modifiers / leftover 钉 bounds / persist / Date / wrapping ACTION 产品收 wait / wrapping KEY leftover-pin modifiers / wrapping OBSERVE leftover-pin bounds / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 observe。不 persist。不对照 `UiActionBounds` 上界。不读 `condition` 嵌套文法。不钉 modifiers 数组。

## 7. 验收

`action-wait.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-31-026",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-zero` | `kind=wait` + `timeoutMs=0` → `ok` |
| `legal-ms` | `timeoutMs=1000` → `ok` |
| `pointer-kind` | `kind=pointer` → `UI_ACTION_INVALID` |
| `unknown-kind` | `kind=token` → `UI_ACTION_INVALID` |
| `extra-condition` | action 含 `condition` → `UI_ACTION_INVALID` |
| `nan-timeout` | `timeoutMs=null` 或非 number → `UI_ACTION_INVALID` |
| `extra-root` | 根含 `targetRef` → `UI_ACTION_INVALID` |
| `missing-timeout` | 仅 `kind=wait`（001-B 合法）→ `UI_ACTION_INVALID` |
| `neg-zero-timeout` | focused 另证 `timeoutMs=-0` → `UI_ACTION_INVALID` |

fixture 至少含前八案；`-0` 因 JSON 无法表达，放 focused 另证。另证：源码含 `classifyUiActionKindV1` 调用；不得含 `validateUiActionV1` / `validateUiActionPointerV1` / `validateUiActionKeyV1` / `validateUiActionTextV1` / `validateUiActionNavigateV1` / `validateUiObserveInputV1` / `UI_WAIT_INVALID` / `sha256Digest` / `new Date` / `from "../../host`。001-B 回归仍绿。ACTION `wait-kind` 对本刀非法。本刀合法 `{ kind:"wait", timeoutMs }` 对 ACTION 非法。不得 leftover 钉 `condition` identity。不得 leftover 钉 modifiers / bounds / Host / persist / Date。不得改 ACTION 产品。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-31/p0/action-wait.test.ts packages/sdk/test/item-31/p0/action-kind.test.ts packages/sdk/test/item-31/p0/action.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/ui-control/domain/action-wait.ts packages/sdk/test/item-31/p0/action-wait.test.ts
git diff --check -- packages/sdk/src/ui-control/domain/action-wait.ts packages/sdk/test/item-31/fixtures/action-wait.v1.json packages/sdk/test/item-31/p0/action-wait.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-B；只传 `{ kind }`；不调 ACTION / KEY / POINTER / TEXT / NAVIGATE / OBSERVE / JOIN；不 persist / digest / Date；不发明 `UI_WAIT_INVALID`；不解 `UiWaitCondition` 文法；不 leftover 钉 condition identity；不 leftover 钉 modifiers / bounds / Host
- [x] legal-zero / legal-ms 合法；pointer / extra condition / 非 number / missing timeout 为 `UI_ACTION_INVALID`；`timeoutMs=-0` 为 `UI_ACTION_INVALID`
- [x] 不改 ACTION / KEY / POINTER / TEXT / NAVIGATE / OBSERVE / JOIN 产品；31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 / 15-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 `UiWaitCondition` 文法 / leftover 钉 condition identity / leftover 钉 modifiers / leftover 钉 bounds / wrapping ACTION 产品收 wait / wrapping KEY leftover-pin modifiers / wrapping OBSERVE leftover-pin bounds / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 / 15-001 页首为 ready。
