# WO-ITEM-31-001-PREPARE UI-control prepare 信封 Domain（无 wait / 无 bounds / 无 persist）

> 本页是 ACT-ITEM-31-001 的 **001-PREPARE** 唯一开工入口。实现者只读本页、CTR-ITEM-31-017、公共类型 `UiActionPrepareInput` 的 `targetRef`/`observationRef`/`action`/`idempotencyKey`、已验收 [`001-ACTION`](./WO-ITEM-31-001-ACTION.md)、001-OBSERVE ExactRef leftover、15-001-ID identity leftover。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ targetRef, observationRef, action, idempotencyKey }` → **必须抽出** `{ action }` 调用 ACTION。**不是** ACTION 再包一层 targetRef。**不是** 把同一对象整包喂给 ACTION。**不是** OBSERVE。**不是** wait。**不是** bounds。**不是** classify 微 WO。**不得把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 整页标 ready。** 不得改 001-A～C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE / ACTION 产品函数体。不得占用 `FX-ITEM-31-001`～`016`。字母名是 **`PREPARE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-31` / `ACT-ITEM-31-001` 切片 `31-001-PREPARE` / `CTR-ITEM-31-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + ACTION 10/10；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateUiActionPrepareInputV1`。**不覆盖** wait timeout / modifiers / bounds / Host / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-31-001-ACTION` `done/accepted`。本刀必须调用 ACTION。不得把 `targetRef`/`observationRef`/`idempotencyKey` 喂给 ACTION。**禁止**调用 OBSERVE（OBSERVE 要 `kinds`，错误码不同） |
| 直接后继 | leftover commit 信封已由 [`WO-ITEM-31-001-COMMIT`](./WO-ITEM-31-001-COMMIT.md) 领取。leftover wait timeout / modifiers / bounds / Host / grant 复验仍开。001 整页仍 blocked。不得把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-ACTION + ExactRef leftover + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 四键 `{ targetRef, observationRef, action, idempotencyKey }` + ACTION + ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` wait timeout / UiWaitCondition / modifiers 数组 | **out of scope** |
| `03` bounds 数值界 / Host adapter / persist | **out of scope** |
| `04` 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **prepare 信封 Domain** 半边。不把 001 标 ready。wait / bounds / Host 仍开。禁止独立 `{ action }` wrap。禁止发明 `UI_PREPARE_INVALID`。禁止调用 OBSERVE。

ACTION 已收口 `{ action }`，且把根 `targetRef` 当 extra。公共类型 `UiActionPrepareInput` 四键已写死。本刀独立可观察。

## 1. 功能与目标

给 prepareAction 一条同步 Domain：closed `{ targetRef, observationRef, action, idempotencyKey }` → 冻结四键信封或稳定错误。不 dispatch，不 persist。

### 1.1 leftover 钉

根闭集恰好四键：`targetRef`、`observationRef`、`action`、`idempotencyKey`。

优先级：根信封 → 抽出 `{ action }` → `validateUiActionV1({ action })` → leftover 钉两枚 ExactRef → leftover 钉 `idempotencyKey` identity。

- **必须**调用 `validateUiActionV1({ action })`。只传 `{ action }`。ACTION 错误原样返回（`UI_ACTION_INVALID`，含 `wait` kind）
- **禁止**把同一根对象整包喂给 ACTION。ACTION 根 `targetRef` 是 extra，合法四键整包喂会失败
- **禁止**调用 `validateUiObserveInputV1` / KINDS / 001-A / 001-B / TEXT / KEY / POINTER / NAVIGATE 产品（只经 ACTION）
- **禁止**独立闭集 `{ action }`（ACTION 已验收；再包一层过薄）
- `targetRef` leftover 钉 `ExactRef<"ui-target">` 三键 `{ kind, id, revision }`：`kind==="ui-target"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `observationRef` leftover 钉 `ExactRef<"ui-observation">`，同一 id/revision leftover
- `idempotencyKey` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则
- extra-key including `abortSignal` / `bounds` / `wait` / `kinds` / `timeoutMs` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `UI_ACTION_INVALID`
- ACTION 合法 `{ action }` 缺 `targetRef` / `observationRef` / `idempotencyKey` → 本刀 `UI_ACTION_INVALID`（ACTION 会接受；本刀独立可观察）
- 本刀合法四键对 ACTION 非法（ACTION extra `targetRef`；独立可观察）
- 不发明 `UI_PREPARE_INVALID` / `UI_TARGET_INVALID`。不发 `UI_OBSERVATION_INVALID` / `UI_ACTION_UNSUPPORTED` / `UI_ACTION_GRANT_INVALID`
- **禁止** leftover 钉 wait timeout、modifiers 数组、bounds 数值界
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `artifact/domain` / `mcp/domain`
- 嵌套 ExactRef 读取必须用空 forbidden 集

缺必填 → `UI_ACTION_INVALID`。

成功 `{ status:"ok", value:{ targetRef, observationRef, action, idempotencyKey } }`，递归 freeze。`action` 用 ACTION frozen value。

### 1.2 非目标

wait timeout；modifiers；bounds；Host；persist；OBSERVE；独立 `{ action }`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死四键。ACTION 闭集 `{ action }`；`targetRef` 对 ACTION 是 extra。本刀只加宽四键并 leftover 钉两枚 ExactRef + identity，不改 action 变体。架构 `classifyPath` 只认 `ui-control/domain/`。不 import OBSERVE 产品。

## 3. 架构位置与调用链

```text
validateUiActionPrepareInputV1({ targetRef, observationRef, action, idempotencyKey })
→ 根四键
→ validateUiActionV1({ action })
→ ExactRef ui-target
→ ExactRef ui-observation
→ identity idempotencyKey
→ freeze 或 UI_ACTION_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`UiActionPrepareInput` 四键；001-ACTION；001-OBSERVE ExactRef leftover；15-001-ID identity leftover；CTR-ITEM-31-001 `UI_ACTION_INVALID`。禁止发明 `UI_PREPARE_INVALID`。禁止占用 `FX-ITEM-31-001`～`016`。禁止调用 OBSERVE 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-31-ui-control/contract.md
docs/items/ITEM-31-ui-control/behavior.md
docs/items/ITEM-31-ui-control/README.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-ACTION.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-PREPARE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/ui-control/domain/prepare-input.ts
packages/sdk/test/item-31/fixtures/prepare-input.v1.json
packages/sdk/test/item-31/p0/prepare-input.test.ts
```

禁止改 001-A～C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE / ACTION 产品函数体。禁止占用 `FX-ITEM-31-001`～`016`。禁止把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `artifact/domain` / `mcp/domain`。禁止改 ITEM-23 文档或 `artifact/domain` 产品。

禁止键：`abortSignal` / `bounds` / `wait` / `kinds` / `timeoutMs` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-31-017

**Surface：** `packages/sdk/src/ui-control/domain/prepare-input.ts#validateUiActionPrepareInputV1`。无 public export。

**输入 / 输出：** closed `{ targetRef, observationRef, action, idempotencyKey }` → frozen 同四键。`action` 为 pointer|key|text|navigate。

**稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_PREPARE_INVALID` / `UI_OBSERVATION_INVALID` / `UI_ACTION_UNSUPPORTED`。

**Mock / 消费方：** focused `FX-ITEM-31-017`。001-ACTION 回归。不要冻 001 整页。

**版本：** `1`。wait / bounds / persist / 独立 `{ action }` / 整包喂 ACTION / 调用 OBSERVE / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 observe。不 persist。不 dispatch。

## 7. 验收

`prepare-input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-31-017",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | ExactRef ui-target + ExactRef ui-observation + ACTION 合法 navigate + 非空 key → `ok` |
| `extra-bounds` | 根含 `bounds` → `UI_ACTION_INVALID` |
| `extra-abort` | 根含 `abortSignal` → `UI_ACTION_INVALID` |
| `missing-target` | ACTION 合法 `{ action }`、无 `targetRef` → `UI_ACTION_INVALID` |
| `missing-key` | 无 `idempotencyKey` → `UI_ACTION_INVALID` |
| `wait-action` | `action.kind=wait`（001-B 合法）→ `UI_ACTION_INVALID`（ACTION 错误原样） |
| `extra-root` | 根含 `persist` → `UI_ACTION_INVALID` |
| `empty-id` | `idempotencyKey=""` → `UI_ACTION_INVALID` |

另证：源码含 `validateUiActionV1` 调用；不得含 `validateUiObserveInputV1` / `UI_PREPARE_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `artifact/domain` / `mcp/domain`。001-ACTION 回归仍绿。ACTION 合法 `{ action }` 对本刀非法。本刀合法四键对 ACTION 非法。`targetRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-31/p0/prepare-input.test.ts packages/sdk/test/item-31/p0/action.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/ui-control/domain/prepare-input.ts packages/sdk/test/item-31/p0/prepare-input.test.ts
git diff --check -- packages/sdk/src/ui-control/domain/prepare-input.ts packages/sdk/test/item-31/fixtures/prepare-input.v1.json packages/sdk/test/item-31/p0/prepare-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 ACTION；抽出 `{ action }`，不整包喂；不调 OBSERVE / digest；不发明 `UI_PREPARE_INVALID`
- [x] legal-min 合法；extra bounds/abort/root；missing-target / missing-key / wait-action / empty-id 为 `UI_ACTION_INVALID`
- [x] 不改 ACTION / OBSERVE 产品；31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 wait timeout / bounds / persist / 独立 `{ action }` / 整包喂 ACTION / 调用 OBSERVE / 把 31-001 或 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 页首为 ready。
