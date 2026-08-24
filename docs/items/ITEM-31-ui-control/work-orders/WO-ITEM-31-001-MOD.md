# WO-ITEM-31-001-MOD UI-control key+modifiers 信封 Domain（无键盘枚举 / 无数组界 / 无 Host）

> 本页是 ACT-ITEM-31-001 的 **001-MOD** 唯一开工入口。实现者只读本页、CTR-ITEM-31-027、公共类型 `UiAction` 的 `key` 变体 `modifiers?: readonly string[]`、已验收 [`001-KEY`](./WO-ITEM-31-001-KEY.md)、[`001-ACTION`](./WO-ITEM-31-001-ACTION.md) extra-modifiers、15-001-ID identity leftover、KINDS/15-001-G dense 数组姿势。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ action }` → **必须抽出** KEY `{ kind, key }`，再钉 `modifiers`。**不是** classify 微 WO。**不是** 001-B 再包一层 kind。**不是** wrapping KEY leftover-pin `key` identity（重冻 KEY）。**不是** wrapping WAIT leftover-pin timeoutMs。**不是** wrapping OBSERVE leftover-pin bounds。**不是** wrapping ACTION leftover wait extra（WAIT 已领取）。**不是** wrapping KEY leftover extra modifiers 当 WAIT Domain（WAIT 已判过薄）。**不是** `UiWaitCondition` 文法。**不是** `UiActionBounds` 上界。**不是** Host。**不得把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 / 15-001 / 12-005 / 10-002 整页标 ready。** 不得改 001-A～C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE / ACTION / PREPARE / COMMIT / RECEIPT / INTENT / EXPIRE / EFFECT / VIEW / SIGHT / JOIN / WAIT 产品函数体。不得占用 `FX-ITEM-31-001`～`026`。字母名是 **`MOD`**。路径 `WO-ITEM-31-001-MOD`。不得用 KEY / WAIT / JOIN / VIEW / EFFECT / SIGHT / ACTION / LINE / HOLD / CHORD / META。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-31` / `ACT-ITEM-31-001` 切片 `31-001-MOD` / `CTR-ITEM-31-027` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M3` |
| 主 Session 裁决 | **KEEP_BLOCKED 执行**：AGENTS.md 已停止继续拆单函数微 WO；leftover-pin `modifiers` 不得入 `ready/ready` 实现缓冲 |
| 覆盖 | Domain `validateUiActionKeyModifiersV1`。**不覆盖** 键盘枚举、modifiers 数组 max/uniqueness、`UiWaitCondition`、bounds 数值界、Host、persist、Date、001 整页 |
| 已完成前置 | `WO-ITEM-31-001-KEY` `done/accepted`。本刀必须调用 KEY。只传 `{ action:{ kind, key } }`。不调用 001-B / ACTION / WAIT / POINTER / TEXT / NAVIGATE / OBSERVE / JOIN |
| 直接后继 | leftover `UiWaitCondition` 公式 / bounds / adapter / Host 仍开。001 整页仍 blocked。不得把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 / 15-001 / 12-005 / 10-002 标 ready |
| 迁移分类 | `适配复用` KEY leftover extra + 15-001-ID identity leftover + KINDS/15-001-G dense 数组姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `UiAction` key 变体 `{ kind, key, modifiers }` + KEY + identity leftover + dense 数组姿势 | **closed**（本刀 leftover 钉） |
| `02` 键盘枚举 / modifiers 数组 max / uniqueness / `UiWaitCondition` | **out of scope** |
| `03` bounds 数值界 / adapter / Host / persist / Date | **out of scope** |
| `04` 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 / 15-001 / 12-005 / 10-002 整页 | **out of scope** |

本页关闭 001 leftover 的 **key+modifiers 信封 Domain** 半边。不把 001 标 ready。KEY leftover 已列 modifiers 为后继 unique；KEY FORBIDDEN 含 `modifiers`；KEY extra-modifiers 仍 extra。wrapping KEY leftover extra modifiers 当 key+modifiers Domain **不是** wrapping leftover-pin。wrapping KEY leftover-pin `key` identity **过薄**。wrapping WAIT leftover-pin timeoutMs **过薄**。wrapping OBSERVE leftover-pin bounds **过薄**。wrapping ACTION leftover wait extra 已由 WAIT 领取，不得重冻。公共类型写 `modifiers?: readonly string[]`；本刀 sequential optional-as-required **一枚 NEW 键**（JOIN 同形）。**禁止**发明 `ctrl\|alt\|shift\|meta` 键盘枚举。**禁止** leftover 钉 uniqueness。**禁止** leftover 钉 max length（KEY 数组界未钉；POINTER analog 不发明像素上界）。**禁止** leftover 钉 `condition` identity。**禁止**发明 `UI_MODIFIERS_INVALID`。禁止 `new Date`。禁止新建 classify。12-005 OS sandbox / 10 HITL production binding / Host observe-act 诚实 out of scope。

KEY 已收口 `{ kind, key }`，把 `modifiers` 当 extra。本刀独立可观察：KEY 合法 `{ kind:"key", key }` 对本刀非法。本刀合法 `{ kind:"key", key, modifiers }` 对 KEY 非法（KEY extra-modifiers / ACTION extra-modifiers 同形输入对本刀合法、对 KEY/ACTION 非法）。ACTION 合法 key 对本刀非法。WAIT 合法 `{ kind:"wait", timeoutMs }` 对本刀非法。缺 `modifiers` 不得退回 KEY。

## 1. 功能与目标

给 UI-control key+modifiers 一条同步 Domain 校验：closed `{ action }` → 冻结 key+modifiers 信封或稳定错误。不发明键盘表，不钉数组 max，不对照 bounds 上界，不 observe，不 persist。

### 1.1 leftover 钉

根闭集恰好一键：`action`。`action` 闭集恰好三键：`kind`、`key`、`modifiers`。

优先级：根信封 → 抽出 KEY 两键 → leftover 钉 `modifiers`。

- **必须**调用 `validateUiActionKeyV1({ action: { kind, key } })`。只传 KEY 两键包在 `{ action }`。KEY 错误原样返回。**禁止**把 `modifiers` 喂给 KEY
- **禁止**把同一根对象整包喂给 KEY。这不是薄 concat
- **禁止**独立闭集 `{ modifiers }`（identity 数组 wrap 过薄）。**禁止**独立 KEY 两键 wrap（KEY 已验收）
- **禁止**调用 `classifyUiActionKindV1` / `validateUiActionV1` / `validateUiActionWaitV1` / `validateUiActionPointerV1` / `validateUiActionTextV1` / `validateUiActionNavigateV1` / `validateUiObserveInputV1` / `sha256Digest` / `new Date`
- `kind` 不是 `"key"` → KEY 原样 `UI_ACTION_INVALID`
- `modifiers` leftover 钉：`Array.prototype`、dense、数据描述符、own keys 仅下标+`length`（KINDS/15-001-G 姿势）。每个成员 leftover 钉自 KEY/15-001-ID identity leftover：非空 string，UTF-8 `1..256`，无 NUL / unpaired surrogate。**不**发明键盘枚举。**不** leftover 钉 uniqueness。**不** leftover 钉 max length。空数组合法（`length=0`）
- extra-key（含 `condition` / `bounds` / `timeoutMs` / `point` / `button` / `url` / `textResourceRef` / `targetRef` / `fingerprint` / `callback` / `execute` / `grant` / `persist` / `path`）/ 缺 `modifiers` / 非数组 / 非 dense / 空成员 → `UI_ACTION_INVALID`
- 不发明 `UI_MODIFIERS_INVALID`。不发 `UI_ACTION_UNSUPPORTED` / `UI_CONTROL_UNAVAILABLE`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain`
- **禁止** leftover 钉 `UiWaitCondition`、bounds 数值界、Host、persist、Date、键盘枚举、数组 max、uniqueness

成功 `{ status:"ok", value:{ kind:"key", key, modifiers } }`，递归 freeze。`kind`/`key` 用 KEY frozen 成功值。`modifiers` 为 frozen identity 数组，保持输入序。成功值不得含 `condition` / `bounds` / `timeoutMs`。

### 1.2 非目标

键盘枚举；modifiers 数组 max / uniqueness；`UiWaitCondition`；bounds 上界；Host；persist；Date；wrapping KEY leftover-pin `key`；wrapping WAIT leftover-pin timeoutMs；wrapping OBSERVE leftover-pin bounds；改 KEY / ACTION 产品；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `{ kind:"key"; key: string; modifiers?: readonly string[] }`。KEY leftover 钉 `key` identity，把 `modifiers` 当 extra，并列 modifiers 为后继 unique。ACTION extra-modifiers 经 KEY 原样 `UI_ACTION_INVALID`。本刀领取该后继 unique。`modifiers` 数组界未钉：不发明 max / uniqueness / `ctrl|alt|shift|meta`。每个成员复用 KEY identity leftover，不发明第二套字符串方言。空数组合法，不等于缺键。架构 `classifyPath` 只认 `ui-control/domain/`。不改 KEY / ACTION 产品；KEY / ACTION 仍把 `modifiers` 当 extra。Host observe/act、12-005 OS sandbox、10 HITL production binding 诚实 out of scope。

## 3. 架构位置与调用链

```text
validateUiActionKeyModifiersV1({ action })
→ 根一键
→ 抽出 { kind, key } 调 validateUiActionKeyV1({ action:{ kind, key } })
→ kind="key" + modifiers dense identity 数组
→ freeze 或 UI_ACTION_INVALID
```

无 public facade。无 Promise。无 Port。Owner：ITEM-31 Domain。上游：KEY。下游：focused 测试。

### 3.1 只读 accepted source

`UiAction` key 变体 `modifiers?: readonly string[]`；001-KEY；001-ACTION extra-modifiers；15-001-ID identity leftover；KINDS/15-001-G dense 数组姿势；CTR-ITEM-31-001 `UI_ACTION_INVALID`。禁止发明 `UI_MODIFIERS_INVALID`。禁止占用 `FX-ITEM-31-001`～`026`。禁止调用 ACTION / WAIT / POINTER / TEXT / NAVIGATE / OBSERVE / JOIN / 001-B 产品。禁止 leftover 钉键盘枚举 / uniqueness / max / `condition` identity / bounds / Host / persist / Date。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-31-ui-control/contract.md
docs/items/ITEM-31-ui-control/behavior.md
docs/items/ITEM-31-ui-control/README.md
docs/items/ITEM-31-ui-control/plan.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-KEY.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-ACTION.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-WAIT.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-MOD.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/ui-control/domain/action-key-modifiers.ts
packages/sdk/test/item-31/fixtures/action-key-modifiers.v1.json
packages/sdk/test/item-31/p0/action-key-modifiers.test.ts
```

禁止改 001-A～C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE / ACTION / PREPARE / COMMIT / RECEIPT / INTENT / EXPIRE / EFFECT / VIEW / SIGHT / JOIN / WAIT 产品函数体。禁止占用 `FX-ITEM-31-001`～`026`。禁止把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 / 15-001 / 12-005 / 10-002 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `host/`。禁止改 ITEM-15 文档或产品。禁止改 `docs/wyj-verify` / `docs/ox-check`。

禁止键：`condition` / `bounds` / `timeoutMs` / `point` / `button` / `url` / `textResourceRef` / `targetRef` / `fingerprint` / `callback` / `execute` / `grant` / `persist` / `path`。

模块职责：根闭集校验；抽出 KEY 两键调 KEY；leftover 钉 `modifiers` dense identity 数组；冻结成功值。不复制 KEY identity 实现。不读 `condition` 嵌套键。不发明键盘表。

## 5. Contract

### CTR-ITEM-31-027

**Surface：** `packages/sdk/src/ui-control/domain/action-key-modifiers.ts#validateUiActionKeyModifiersV1`。无 public export。

**输入 / 输出：** closed `{ action }` → frozen `{ kind:"key", key, modifiers }`。

**稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_MODIFIERS_INVALID` / `UI_ACTION_UNSUPPORTED` / `UI_CONTROL_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-31-027`。001-KEY 回归。001-ACTION 回归。不要冻 001 整页。不要改 KEY / ACTION 产品。

**版本：** `1`。键盘枚举 / leftover 钉 uniqueness / leftover 钉 max length / leftover 钉 `condition` identity / leftover 钉 bounds / persist / Date / wrapping KEY leftover-pin `key` / wrapping WAIT leftover-pin timeoutMs / wrapping OBSERVE leftover-pin bounds / wrapping ACTION 产品收 modifiers / wrapping KEY 产品收 modifiers / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 observe。不 persist。不对照 `UiActionBounds` 上界。不发明键盘枚举。不钉数组 max / uniqueness。12-005 OS sandbox / 10 HITL production binding / Host observe-act 不在本刀。

## 7. 验收

`action-key-modifiers.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-31-027",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-shift` | `kind=key` + `key="Enter"` + `modifiers=["Shift"]` → `ok`（= KEY/ACTION extra-modifiers 输入） |
| `legal-empty` | `modifiers=[]` → `ok` |
| `missing-modifiers` | 仅 KEY 合法 `{ kind:"key", key:"Enter" }` → `UI_ACTION_INVALID` |
| `pointer-kind` | `kind=pointer` + `key` + `modifiers=["Shift"]` → `UI_ACTION_INVALID` |
| `unknown-kind` | `kind=token` → `UI_ACTION_INVALID` |
| `extra-condition` | action 含 `condition` → `UI_ACTION_INVALID` |
| `extra-root` | 根含 `targetRef` → `UI_ACTION_INVALID` |
| `empty-member` | `modifiers=[""]` → `UI_ACTION_INVALID` |
| `non-array` | `modifiers="Shift"` → `UI_ACTION_INVALID` |

fixture 至少含前九案。NUL 成员因 JSON 转义易混，放 focused 另证。另证：源码含 `validateUiActionKeyV1` 调用；不得含 `classifyUiActionKindV1` / `validateUiActionV1` / `validateUiActionWaitV1` / `validateUiActionPointerV1` / `validateUiActionTextV1` / `validateUiActionNavigateV1` / `validateUiObserveInputV1` / `UI_MODIFIERS_INVALID` / `sha256Digest` / `new Date` / `from "../../host`。001-KEY 回归仍绿（extra-modifiers 仍非法）。001-ACTION 回归仍绿（extra-modifiers 仍非法）。KEY 合法 `{ kind, key }` 对本刀非法。本刀合法 `{ kind, key, modifiers }` 对 KEY / ACTION 非法。不得 leftover 钉键盘枚举 / uniqueness / max / `condition` identity / bounds / Host。不得改 KEY / ACTION 产品。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-31/p0/action-key-modifiers.test.ts packages/sdk/test/item-31/p0/action-key.test.ts packages/sdk/test/item-31/p0/action.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/ui-control/domain/action-key-modifiers.ts packages/sdk/test/item-31/p0/action-key-modifiers.test.ts
git diff --check -- packages/sdk/src/ui-control/domain/action-key-modifiers.ts packages/sdk/test/item-31/fixtures/action-key-modifiers.v1.json packages/sdk/test/item-31/p0/action-key-modifiers.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [ ] 仅 Domain；必须调用 KEY；抽出 `{ kind, key }` 包在 `{ action }`；不把 `modifiers` 喂给 KEY；不调 001-B / ACTION / WAIT / POINTER / TEXT / NAVIGATE / OBSERVE / JOIN；不 persist / digest / Date；不发明 `UI_MODIFIERS_INVALID`；不发明键盘枚举；不 leftover 钉 uniqueness / max / `condition` identity / bounds / Host
- [ ] legal-shift / legal-empty 合法；missing modifiers / pointer / unknown / extra condition / extra root / empty member / non-array 为 `UI_ACTION_INVALID`；`modifiers` 含 NUL 为 `UI_ACTION_INVALID`
- [ ] 不改 KEY / ACTION / WAIT 产品；31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 / 15-001 / 12-005 / 10-002 整页仍 blocked
- [ ] review Blocker/P1=0

## 8. 失败与恢复

需要键盘枚举 / leftover 钉 uniqueness / leftover 钉 max / leftover 钉 `condition` identity / leftover 钉 bounds / wrapping KEY leftover-pin `key` / wrapping KEY 产品收 modifiers / wrapping ACTION 产品收 modifiers / wrapping WAIT leftover-pin timeoutMs / wrapping OBSERVE leftover-pin bounds / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 / 15-001 / 12-005 / 10-002 页首为 ready。
