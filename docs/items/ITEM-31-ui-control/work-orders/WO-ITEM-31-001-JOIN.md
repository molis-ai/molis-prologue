# WO-ITEM-31-001-JOIN UI-control action receipt RECEIPT+resultingObservationRef 信封 Domain（抽出 RECEIPT / 无 effectReceiptRef / 无 wait）

> 本页是 ACT-ITEM-31-001 的 **001-JOIN** 唯一开工入口。实现者只读本页、CTR-ITEM-31-025、公共类型 `UiActionReceipt` 的 RECEIPT 六键 + `resultingObservationRef`、已验收 [`001-RECEIPT`](./WO-ITEM-31-001-RECEIPT.md)、[`001-EFFECT`](./WO-ITEM-31-001-EFFECT.md) 兄弟信封、[`001-VIEW`](./WO-ITEM-31-001-VIEW.md) 另一闭集。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ ref, operationRef, attemptRef, targetRef, state, safeSummary, resultingObservationRef }` → **必须抽出** RECEIPT 六键。**不是** RECEIPT 再包一层 state。**不是** 独立 `{ resultingObservationRef }` wrap。**不是** 抽出 EFFECT。**不是** wrapping RECEIPT leftover-pin effectReceiptRef（重冻 EFFECT）。**不是** wrapping EFFECT leftover-pin resultingObservationRef（重冻 VIEW）。**不是** wrapping VIEW leftover-pin wait / bounds / fingerprint。**不是** wrapping SIGHT leftover-pin resourceRefs / fingerprint。**不是** leftover 钉 wait timeout。**不是** leftover 钉 bounds。**不是** leftover 钉 modifiers。**不是** leftover 钉 fingerprint。**不是** leftover 钉 persist。**不是** leftover 钉 `effectReceiptRef`。**不是** dual-required `effectReceiptRef`+`resultingObservationRef`（那是 VIEW）。**不是** 可选缺省退回 RECEIPT。**不是** classify 微 WO。**不得把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 / 15-001 整页标 ready。** 不得改 001-A～C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE / ACTION / PREPARE / COMMIT / RECEIPT / INTENT / EXPIRE / EFFECT / VIEW / SIGHT 产品函数体。不得占用 `FX-ITEM-31-001`～`024`。字母名是 **`JOIN`**。路径 `WO-ITEM-31-001-JOIN`。不得用 VIEW（`WO-ITEM-31-001-VIEW` 已存在）。不得用 EFFECT（`WO-ITEM-31-001-EFFECT` 已存在）。不得用 LINE。路径与 `WO-ITEM-16-001-JOIN` / `WO-ITEM-17-001-JOIN` / `WO-ITEM-20-001-JOIN` / `WO-ITEM-29-001-JOIN` 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-31` / `ACT-ITEM-31-001` 切片 `31-001-JOIN` / `CTR-ITEM-31-025` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + RECEIPT 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateUiActionReceiptJoinV1`。**不覆盖** wait / bounds / Host / persist / wrapping RECEIPT leftover-pin effectReceiptRef / wrapping EFFECT leftover-pin resultingObservationRef / wrapping VIEW leftover-pin wait/bounds/fingerprint / wrapping SIGHT leftover-pin resourceRefs/fingerprint / leftover 钉 effectReceiptRef / 001 整页 |
| 已完成前置 | `WO-ITEM-31-001-RECEIPT` `done/accepted`。本刀必须调用 RECEIPT。不得把 `resultingObservationRef` 喂给 RECEIPT。**禁止**调用 EFFECT / VIEW / SIGHT / COMMIT / PREPARE / ACTION / INTENT / EXPIRE / OBSERVE / kernel `validateExactRef` |
| 直接后继 | leftover wait timeout 已由 [`WO-ITEM-31-001-WAIT`](./WO-ITEM-31-001-WAIT.md) 领取（`condition` extra）。leftover modifiers 已由 [`WO-ITEM-31-001-MOD`](./WO-ITEM-31-001-MOD.md) 领取。leftover `UiWaitCondition` / bounds / Host / grant 复验 / fingerprint digest / resourceRefs 数组仍开。001 整页仍 blocked。不得把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 / 15-001 标 ready |
| 迁移分类 | `适配复用` 001-RECEIPT + ExactRef leftover（20-JOIN wrapping INVOKE leftover-pin resultRef / 16-JOIN wrapping COVER leftover-pin parentCheckpointRef 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 七键 RECEIPT 六键 + `resultingObservationRef` ExactRef leftover | **closed**（本刀 leftover 钉 ExactRef `"ui-observation"`） |
| `02` wait timeout / UiWaitCondition / modifiers 数组 / bounds 数值界 | **out of scope** |
| `03` wrapping RECEIPT leftover-pin effectReceiptRef / wrapping EFFECT leftover-pin resultingObservationRef / wrapping VIEW leftover-pin wait/bounds/fingerprint / wrapping SIGHT leftover-pin resourceRefs/fingerprint / leftover 钉 effectReceiptRef / dual-required | **out of scope** |
| `04` 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 / 15-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **action receipt RECEIPT+resultingObservationRef 信封 Domain** 半边。不把 001 标 ready。wait / bounds / Host / fingerprint / resourceRefs 仍开。禁止独立 `{ resultingObservationRef }` wrap。禁止可选缺省退回 RECEIPT（缺 `resultingObservationRef` 必须 `UI_ACTION_INVALID`，不得当 RECEIPT 成功）。禁止发明 `UI_JOIN_INVALID` / `UI_VIEW_INVALID` / `UI_EFFECT_INVALID` / `UI_RECEIPT_INVALID`。禁止 leftover 钉 wait timeout。禁止 leftover 钉 modifiers 数组。禁止 leftover 钉 bounds 数值界。禁止 leftover 钉 fingerprint。禁止 leftover 钉 persist。禁止 leftover 钉 `effectReceiptRef`。禁止 dual-required `effectReceiptRef`+`resultingObservationRef`。禁止缺 `resultingObservationRef` 退回 RECEIPT。禁止把 RECEIPT 整包喂（RECEIPT FORBIDDEN 含 `resultingObservationRef` 与 `effectReceiptRef`）。禁止调用 EFFECT 产品。禁止调用 VIEW 产品。禁止调用 SIGHT 产品。禁止调用 COMMIT / PREPARE / ACTION / INTENT / EXPIRE / OBSERVE。禁止调用 kernel `validateExactRef`。禁止另建 classify。禁止 `new Date`。禁止重冻 EFFECT。禁止重冻 VIEW。禁止重冻 SIGHT。

RECEIPT 已收口六键，把 `resultingObservationRef` 当 extra（FORBIDDEN 含 `resultingObservationRef` 与 `effectReceiptRef`）。RECEIPT extra-observe 仍为 RECEIPT extra。公共类型写 `resultingObservationRef?: ExactRef<"ui-observation">`，与 `effectReceiptRef?: ExactRef<"effect-receipt">` 独立。EFFECT 已 leftover 钉 RECEIPT 六键 + `effectReceiptRef` 兄弟信封（PARENT 形）。VIEW wrapping EFFECT leftover-pin `resultingObservationRef` 是另一闭集（EFFECT 七键再加 `resultingObservationRef`，LINE 形八键含 `effectReceiptRef`）；不得重冻 VIEW。本刀 leftover 钉该 ExactRef 为新信封必填键（sequential optional-as-required **一枚 NEW 键**）。`effectReceiptRef` 已由 EFFECT 领取，本刀 **只** NEW 一枚 `resultingObservationRef`，根上 **无** `effectReceiptRef`。这与 20-JOIN 抽出 INVOKE leftover 钉 `resultRef`（该字段已由兄弟 YIELD leftover 钉在 CHILD wrap 上）同形；与 16-JOIN 抽出 COVER leftover 钉 `parentCheckpointRef` 同形。wrapping RECEIPT leftover-pin `effectReceiptRef` 会重冻 EFFECT。wrapping EFFECT leftover-pin `resultingObservationRef` 会重冻 VIEW。wrapping VIEW leftover-pin wait / bounds / fingerprint 禁止。wrapping SIGHT leftover-pin resourceRefs / fingerprint 禁止。dual-required `effectReceiptRef`+`resultingObservationRef` 是 VIEW。本刀独立可观察：RECEIPT 合法六键对本刀非法。本刀合法七键对 RECEIPT 非法。EFFECT 合法七键对本刀非法。VIEW 合法八键对本刀非法。SIGHT 合法八键作为根对本刀非法。COMMIT 合法四键作为根对本刀非法。

## 1. 功能与目标

给 execute/receipt 一条同步 Domain：closed 七键 → 抽出 RECEIPT 六键，leftover 钉 `resultingObservationRef` ExactRef `"ui-observation"`，冻结 RECEIPT 成功值 + `resultingObservationRef` 或稳定错误。不 dispatch，不 persist，不复验 grant，不钉 wait / bounds / modifiers / fingerprint / `effectReceiptRef`。

用户结果：合法七键得到 frozen receipt；缺 `resultingObservationRef`、extra-key、错误 kind、或 RECEIPT 失败则稳定 `UI_ACTION_INVALID`（RECEIPT 原样码）。

### 1.1 leftover 钉

根闭集恰好七键：RECEIPT 六键 + `resultingObservationRef`。

LEGAL_JOIN = RECEIPT extra-observe 输入 = `{ ref:{kind:"ui-action-receipt",id:"ui.receipt.1",revision:1}, operationRef:{kind:"operation",id:"op.1",revision:1}, attemptRef:{kind:"attempt",id:"att.1",revision:1}, targetRef:{kind:"ui-target",id:"ui.target.1",revision:1}, state:"succeeded", safeSummary:"clicked", resultingObservationRef:{kind:"ui-observation",id:"ui.obs.1",revision:1} }`。LEGAL_RECEIPT 取自 `FX-ITEM-31-019` `legal-min`（六键，无 `resultingObservationRef`）。LEGAL_JOIN 即 RECEIPT extra-observe fixture 输入。

优先级：根信封 → 抽出 RECEIPT 六键 → leftover 钉 `resultingObservationRef` ExactRef `"ui-observation"`。

- **必须**调用 `validateUiActionReceiptCoreV1`。只传 RECEIPT 六键。RECEIPT 错误原样返回（`UI_ACTION_INVALID`）。**禁止**把 `resultingObservationRef` 放进喂给 RECEIPT 的对象
- **禁止**把同一根对象整包喂给 RECEIPT。这不是薄 concat
- **禁止**独立闭集 `{ resultingObservationRef }`（ExactRef wrap 过薄）。**禁止**独立 RECEIPT 六键 wrap（RECEIPT 已验收）
- **禁止**调用 `validateUiActionReceiptEffectV1`。EFFECT 与本刀是兄弟，不是前置抽出
- **禁止**调用 `validateUiActionReceiptViewV1`。抽出 VIEW / wrapping EFFECT leftover-pin `resultingObservationRef` 会重冻 VIEW
- **禁止**调用 `validateUiObservationReceiptCoreV1` / `validateUiActionCommitInputV1` / `validateUiActionPrepareInputV1` / `validateUiActionV1` / `validateUiActionIntentCoreV1` / `validateUiActionIntentExpiryV1` / `validateUiObserveInputV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `resultingObservationRef` leftover 钉 ExactRef `"ui-observation"` 三键 `{kind,id,revision}`：`kind==="ui-observation"`；id UTF-8 1..256 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision 整数 1..2147483647 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 RECEIPT / EFFECT / VIEW 同一套 in-domain ExactRef leftover，**不**调用 kernel `validateExactRef`
- extra including `effectReceiptRef` / `abortSignal` / `action` / `bounds` / `wait` / `intentRef` / `grantRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `UI_ACTION_INVALID`，子 Domain=0
- RECEIPT 合法六键缺 `resultingObservationRef` → 本刀 `UI_ACTION_INVALID`（RECEIPT 会接受；本刀独立可观察）。**禁止**缺省退回 RECEIPT
- 本刀合法七键对 RECEIPT 非法（RECEIPT extra `resultingObservationRef`；RECEIPT extra-observe 仍为 RECEIPT extra）
- EFFECT 合法七键出现在根 → 本刀 `UI_ACTION_INVALID`（含 `effectReceiptRef`、缺 `resultingObservationRef`；不得抽出 EFFECT）
- VIEW 合法八键出现在根 → 本刀 `UI_ACTION_INVALID`（含 `effectReceiptRef`；不得抽出 VIEW）
- SIGHT 合法八键出现在根 → 本刀 `UI_ACTION_INVALID`
- COMMIT 合法四键出现在根 → 本刀 `UI_ACTION_INVALID`
- 不发明 `UI_JOIN_INVALID` / `UI_VIEW_INVALID` / `UI_EFFECT_INVALID` / `UI_RECEIPT_INVALID`。RECEIPT 错误原样
- `safeSummary` leftover identity 已由 RECEIPT 收口。本刀不 leftover 钉 summary 上界。RECEIPT 上 empty-summary 非法；本刀抽出 RECEIPT，empty-summary 原样 `UI_ACTION_INVALID`
- **禁止** leftover 钉 wait timeout / modifiers 数组 / bounds 数值界 / fingerprint / persist / `effectReceiptRef`
- **禁止** wrapping RECEIPT leftover-pin effectReceiptRef（callee 必须是 RECEIPT；那是 EFFECT）
- **禁止** wrapping EFFECT leftover-pin resultingObservationRef（那是 VIEW）
- **禁止** wrapping VIEW leftover-pin wait / bounds / fingerprint
- **禁止** wrapping SIGHT leftover-pin resourceRefs / fingerprint
- **禁止** dual-required。`effectReceiptRef` 已由 EFFECT 领取。本刀只 NEW `resultingObservationRef`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `hooks/domain` / `delivery/domain` / `artifact/domain` / `plugin/domain` / `checkpoint/domain`
- RECEIPT 六键内嵌套 ExactRef 走 RECEIPT，本刀只另读 `resultingObservationRef`

缺必填 → `UI_ACTION_INVALID`。

成功 `{ status:"ok", value:{ ref, operationRef, attemptRef, targetRef, state, safeSummary, resultingObservationRef } }`，其中前六键为 RECEIPT frozen 成功值，`resultingObservationRef` leftover frozen。成功值不得含 `effectReceiptRef` / `wait` / `bounds` / `fingerprint` / `persist`。

### 1.2 非目标

wait；bounds；Host；persist；grant 复验；抽出 EFFECT；抽出 VIEW；抽出 SIGHT；抽出 COMMIT / PREPARE / ACTION / INTENT / EXPIRE / OBSERVE；独立 `{ resultingObservationRef }` wrap；缺 resultingObservationRef 退回 RECEIPT；wrapping RECEIPT leftover-pin effectReceiptRef；wrapping EFFECT leftover-pin resultingObservationRef；wrapping VIEW leftover-pin wait/bounds/fingerprint；wrapping SIGHT leftover-pin resourceRefs/fingerprint；dual-required；leftover 钉 effectReceiptRef；leftover 钉 wait / bounds / modifiers / fingerprint / persist；重冻 EFFECT；重冻 VIEW；重冻 SIGHT；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `resultingObservationRef?: ExactRef<"ui-observation">`，与 `effectReceiptRef?: ExactRef<"effect-receipt">` 独立。RECEIPT FORBIDDEN 含 `resultingObservationRef` 与 `effectReceiptRef`。extra-observe 仍为 RECEIPT extra。`effectReceiptRef` 已由 EFFECT leftover 钉，本刀只 NEW 一枚键。EFFECT 已 leftover 钉 RECEIPT+effectReceiptRef 兄弟信封；JOIN 是 RECEIPT 六键 + resultingObservationRef。VIEW wrapping EFFECT leftover-pin resultingObservationRef 是另一闭集，不得重冻。架构 `classifyPath` 只认 `ui-control/domain/`。路径 `WO-ITEM-31-001-JOIN`。不 import EFFECT / VIEW / SIGHT / COMMIT / PREPARE / ACTION / INTENT / EXPIRE / OBSERVE 产品。RECEIPT 六键信封保持关闭；本刀是新的七键包装信封，不改 RECEIPT 产品。本刀不解 wait / bounds / persist / Date。16-JOIN / 17-JOIN / 20-JOIN / 29-JOIN 是其他 Item 路径，不得混用。

## 3. 架构位置与调用链

```text
validateUiActionReceiptJoinV1(LEGAL_JOIN)
→ 根七键
→ extract RECEIPT 六键
→ validateUiActionReceiptCoreV1
→ resultingObservationRef ExactRef "ui-observation"
→ freeze RECEIPT value + resultingObservationRef
   或 UI_ACTION_INVALID / RECEIPT 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-31 Domain。上游：RECEIPT。下游：focused 测试。不跨 ITEM-15 / ITEM-16 / ITEM-20 / ITEM-29。

### 3.1 只读 accepted source

`UiActionReceipt.resultingObservationRef`；001-RECEIPT；001-EFFECT 兄弟纪律；001-VIEW 另一闭集不得重冻；20-JOIN wrapping INVOKE leftover-pin resultRef；16-JOIN wrapping COVER leftover-pin parentCheckpointRef；CTR-ITEM-31-001 `UI_ACTION_INVALID`。禁止发明 `UI_JOIN_INVALID` / `UI_VIEW_INVALID` / `UI_EFFECT_INVALID` / `UI_RECEIPT_INVALID`。禁止占用 `FX-ITEM-31-001`～`024`。禁止调用 EFFECT / VIEW / SIGHT / COMMIT / PREPARE / ACTION / INTENT / EXPIRE / OBSERVE / kernel `validateExactRef`。禁止重冻 VIEW。禁止重冻 EFFECT。禁止重冻 SIGHT。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-31-ui-control/contract.md
docs/items/ITEM-31-ui-control/behavior.md
docs/items/ITEM-31-ui-control/README.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-RECEIPT.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-JOIN.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/ui-control/domain/action-receipt-join.ts
packages/sdk/test/item-31/fixtures/action-receipt-join.v1.json
packages/sdk/test/item-31/p0/action-receipt-join.test.ts
```

禁止改 001-A～C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE / ACTION / PREPARE / COMMIT / RECEIPT / INTENT / EXPIRE / EFFECT / VIEW / SIGHT 产品函数体。禁止占用 `FX-ITEM-31-001`～`024`。禁止把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 / 15-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句；主 Session 串行。本刀设计关闭不写 roadmap。禁止 import `skill/domain` / `hooks/domain` / `delivery/domain` / `artifact/domain` / `plugin/domain` / `checkpoint/domain`。禁止改 ITEM-15 / ITEM-16 / ITEM-20 / ITEM-29 文档或产品。禁止改 `docs/wyj-verify` / `docs/ox-check`。

禁止键：`effectReceiptRef` / `abortSignal` / `action` / `bounds` / `wait` / `intentRef` / `grantRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

模块职责：根闭集校验；抽出 RECEIPT 六键；in-domain ExactRef leftover；冻结成功值。不复制 RECEIPT 六键校验。不调用 EFFECT。不调用 VIEW。不调用 SIGHT。

## 5. Contract

### CTR-ITEM-31-025

**Surface：** `packages/sdk/src/ui-control/domain/action-receipt-join.ts#validateUiActionReceiptJoinV1`。无 public export。

**输入 / 输出：** closed 七键 → frozen RECEIPT 成功值 + `resultingObservationRef`。前六键为 RECEIPT frozen 成功值。`resultingObservationRef` leftover ExactRef `"ui-observation"`。

**稳定错误：** `UI_ACTION_INVALID` 及 RECEIPT 原样码。本切片不发 `UI_JOIN_INVALID` / `UI_VIEW_INVALID` / `UI_EFFECT_INVALID` / `UI_RECEIPT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-31-025`。001-RECEIPT 回归。不要冻 001 整页。

**版本：** `1`。wait / bounds / persist / leftover 钉 modifiers / leftover 钉 fingerprint / leftover 钉 effectReceiptRef / wrapping RECEIPT leftover-pin effectReceiptRef / wrapping EFFECT leftover-pin resultingObservationRef / wrapping VIEW leftover-pin wait/bounds/fingerprint / wrapping SIGHT leftover-pin resourceRefs/fingerprint / 独立 `{ resultingObservationRef }` / 整包喂 RECEIPT / 缺 resultingObservationRef 退回 RECEIPT / 抽出 EFFECT/VIEW / dual-required / 重冻 EFFECT / 重冻 VIEW / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数，无共享可变状态。幂等：无副作用。失败：稳定码，不抛。崩溃 / 恢复 / 回滚：N/A，无 I/O。不 persist。不算 digest。不钉 wait / bounds / modifiers / fingerprint / persist / effectReceiptRef。不 dispatch。不复验 grant。

## 7. 验收

`action-receipt-join.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-31-025",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | RECEIPT 六键 + `resultingObservationRef={kind:"ui-observation",id:"ui.obs.1",revision:1}` → `ok` |
| `extra-effect` | 根含 `effectReceiptRef`（VIEW/EFFECT 形）→ `UI_ACTION_INVALID` |
| `extra-hash` | 根含 `fingerprint` → `UI_ACTION_INVALID` |
| `missing-observe` | 无 `resultingObservationRef`（RECEIPT 六键）→ `UI_ACTION_INVALID` |
| `missing-summary` | 无 `safeSummary`（仍有 `resultingObservationRef`）→ `UI_ACTION_INVALID` |
| `wrong-kind` | `resultingObservationRef.kind="ui-target"` → `UI_ACTION_INVALID` |
| `extra-root` | 根含 `persist` → `UI_ACTION_INVALID` |
| `extra-wait` | 根含 `wait` → `UI_ACTION_INVALID` |

另证：源码必须含 `validateUiActionReceiptCoreV1`。源码不得含 `validateUiActionReceiptEffectV1` / `validateUiActionReceiptViewV1` / `validateUiObservationReceiptCoreV1` / `validateUiActionCommitInputV1` / `validateExactRef` / `UI_JOIN_INVALID` / `UI_VIEW_INVALID` / `UI_EFFECT_INVALID` / `sha256Digest` / `new Date` / `from "../../host"` / `hooks/domain` / `skill/domain` / `delivery/domain`。001-RECEIPT 回归仍绿。RECEIPT 合法六键对本刀非法。本刀合法七键对 RECEIPT 非法。EFFECT 合法七键作为根对本刀非法。VIEW 合法八键作为根对本刀非法。`resultingObservationRef.revision=-0` 在 focused TS 另证，不进 JSON。不得 leftover 钉 wait / bounds / modifiers / fingerprint / persist / effectReceiptRef。不得 wrapping RECEIPT leftover-pin effectReceiptRef。不得 wrapping EFFECT leftover-pin resultingObservationRef。不得 wrapping VIEW leftover-pin wait/bounds/fingerprint。不得 wrapping SIGHT leftover-pin resourceRefs/fingerprint。不得 dual-required。不得重冻 EFFECT。不得重冻 VIEW。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-31/p0/action-receipt-join.test.ts packages/sdk/test/item-31/p0/action-receipt.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/ui-control/domain/action-receipt-join.ts packages/sdk/test/item-31/p0/action-receipt-join.test.ts
git diff --check -- packages/sdk/src/ui-control/domain/action-receipt-join.ts packages/sdk/test/item-31/fixtures/action-receipt-join.v1.json packages/sdk/test/item-31/p0/action-receipt-join.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 RECEIPT；抽出六键，不整包喂；不 persist / digest / Date；不发明 `UI_JOIN_INVALID` / `UI_VIEW_INVALID` / `UI_EFFECT_INVALID` / `UI_RECEIPT_INVALID`；缺 resultingObservationRef 不得退回 RECEIPT；不调用 EFFECT / VIEW / SIGHT / COMMIT / PREPARE / ACTION / INTENT / EXPIRE / OBSERVE / kernel `validateExactRef`；不钉 wait / bounds / modifiers / fingerprint / persist / effectReceiptRef；不 wrapping RECEIPT leftover-pin effectReceiptRef；不 wrapping EFFECT leftover-pin resultingObservationRef；不 wrapping VIEW leftover-pin wait/bounds/fingerprint；不 wrapping SIGHT leftover-pin resourceRefs/fingerprint；不 dual-required；不重冻 EFFECT；不重冻 VIEW
- [x] legal-min 合法；extra effect/hash/root/wait；missing-observe / missing-summary / wrong-kind 为 `UI_ACTION_INVALID`
- [x] 不改 RECEIPT / EFFECT / VIEW / SIGHT / COMMIT 产品；31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 / 15-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 wait timeout / leftover 钉 bounds / leftover 钉 modifiers / leftover 钉 fingerprint / leftover 钉 persist / leftover 钉 effectReceiptRef / wrapping RECEIPT leftover-pin effectReceiptRef / wrapping EFFECT leftover-pin resultingObservationRef / wrapping VIEW leftover-pin wait/bounds/fingerprint / wrapping SIGHT leftover-pin resourceRefs/fingerprint / 调用 EFFECT 产品 / 调用 VIEW 产品 / 调用 SIGHT 产品 / 独立 `{ resultingObservationRef }` wrap / 缺 resultingObservationRef 退回 RECEIPT / dual-required / 重冻 EFFECT / 重冻 VIEW / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。

1. 确认页首 `ready/ready`。
2. 本刀设计关闭不写产品、不 commit、不改 roadmap。
3. 实现阶段写 Domain + fixture + focused test，跑 §7。
4. 不得改 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A / 29-001 / 16-001 / 15-001 页首为 ready。
