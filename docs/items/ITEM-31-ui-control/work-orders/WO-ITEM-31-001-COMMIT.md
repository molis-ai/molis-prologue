# WO-ITEM-31-001-COMMIT UI-control commit 信封 Domain（无 abortSignal / 无 grant 复验 / 无 persist）

> 本页是 ACT-ITEM-31-001 的 **001-COMMIT** 唯一开工入口。实现者只读本页、CTR-ITEM-31-018、公共类型 `UiActionCommitInput` 的 `intentRef`/`grantRef`/`expectedTargetRevision`/`idempotencyKey`、已验收 [`001-PREPARE`](./WO-ITEM-31-001-PREPARE.md) ExactRef leftover、15-001-ID identity leftover、20-001-UPDATE revision leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ intentRef, grantRef, expectedTargetRevision, idempotencyKey }` → leftover 钉两枚 ExactRef + revision + 身份串。**不是** PREPARE 再包一层 action。**不是** 独立 `{ intentRef }` wrap。**不是** wait。**不是** bounds。**不是** grant policy 复验。**不是** classify 微 WO。**不得把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 整页标 ready。** 不得改 001-A～C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE / ACTION / PREPARE 产品函数体。不得占用 `FX-ITEM-31-001`～`017`。字母名是 **`COMMIT`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-31` / `ACT-ITEM-31-001` 切片 `31-001-COMMIT` / `CTR-ITEM-31-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + PREPARE 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateUiActionCommitInputV1`。**不覆盖** abortSignal / wait / bounds / Host / persist / grant 复验 / 001 整页 |
| 已完成前置 | `WO-ITEM-31-001-PREPARE` `done/accepted`。本刀 **禁止** 调用 PREPARE / ACTION / OBSERVE（commit 无 `action`/`kinds`）。不调用 001-B |
| 直接后继 | leftover action receipt 信封已由 [`WO-ITEM-31-001-RECEIPT`](./WO-ITEM-31-001-RECEIPT.md) 领取。leftover wait timeout / modifiers / bounds / Host / grant 复验仍开。001 整页仍 blocked。不得把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + revision leftover + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 四键 `{ intentRef, grantRef, expectedTargetRevision, idempotencyKey }` + ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` wait timeout / UiWaitCondition / modifiers 数组 | **out of scope** |
| `03` bounds 数值界 / Host / persist / grant 复验 | **out of scope** |
| `04` 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **commit 信封 Domain** 半边。不把 001 标 ready。wait / bounds / Host 仍开。禁止独立 `{ intentRef }`。禁止发明 `UI_COMMIT_INVALID`。禁止调用 PREPARE。禁止发 `UI_ACTION_GRANT_INVALID`（那是 policy/grant 复验）。

PREPARE 已收口四键含 `action`。公共类型 `UiActionCommitInput` 四必填键已写死；`abortSignal` extra。本刀独立可观察。

## 1. 功能与目标

给 execute/commit 一条同步 Domain：closed `{ intentRef, grantRef, expectedTargetRevision, idempotencyKey }` → 冻结四键信封或稳定错误。不 dispatch，不 persist，不复验 grant。

### 1.1 leftover 钉

根闭集恰好四键：`intentRef`、`grantRef`、`expectedTargetRevision`、`idempotencyKey`。

优先级：根信封 → leftover 钉 `intentRef` ExactRef `"ui-action-intent"` → leftover 钉 `grantRef` ExactRef `"effect-grant"` → leftover 钉 `expectedTargetRevision` 正整数 → leftover 钉 `idempotencyKey` identity。

- **禁止**调用 `validateUiActionPrepareInputV1` / `validateUiActionV1` / `validateUiObserveInputV1`
- **禁止**独立闭集 `{ intentRef }` 或 `{ grantRef }`（ExactRef wrap 过薄）
- `intentRef` leftover 钉 `ExactRef<"ui-action-intent">` 三键 `{ kind, id, revision }`：`kind==="ui-action-intent"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `grantRef` leftover 钉 `ExactRef<"effect-grant">`，同一 id/revision leftover
- `expectedTargetRevision` leftover 钉整数 `1..2147483647` 非 `-0`。字符串 `"1"` 非法
- `idempotencyKey` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则
- extra-key including `abortSignal` / `action` / `bounds` / `wait` / `kinds` / `timeoutMs` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `UI_ACTION_INVALID`
- PREPARE 合法四键出现在根 → 本刀 `UI_ACTION_INVALID`（PREPARE 会接受；本刀独立可观察）
- 本刀合法四键对 PREPARE 非法（PREPARE extra `intentRef`；独立可观察）
- 不发明 `UI_COMMIT_INVALID` / `UI_GRANT_INVALID`。不发 `UI_ACTION_GRANT_INVALID` / `UI_OBSERVATION_INVALID` / `UI_ACTION_UNSUPPORTED`
- **禁止** leftover 钉 wait timeout、modifiers 数组、bounds 数值界
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `artifact/domain`
- 嵌套 ExactRef 读取必须用空 forbidden 集

缺必填 → `UI_ACTION_INVALID`。

成功 `{ status:"ok", value:{ intentRef, grantRef, expectedTargetRevision, idempotencyKey } }`，递归 freeze。

### 1.2 非目标

abortSignal；wait；bounds；Host；persist；grant 复验；PREPARE；独立 `{ intentRef }`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死四必填键。`abortSignal` 可选，本刀 extra。架构 `classifyPath` 只认 `ui-control/domain/`。不 import PREPARE 产品。commit 不复验 grant/policy。

## 3. 架构位置与调用链

```text
validateUiActionCommitInputV1({ intentRef, grantRef, expectedTargetRevision, idempotencyKey })
→ 根四键
→ ExactRef ui-action-intent
→ ExactRef effect-grant
→ expectedTargetRevision 正整数
→ identity idempotencyKey
→ freeze 或 UI_ACTION_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`UiActionCommitInput` 四键；001-PREPARE ExactRef leftover；20-001-UPDATE revision leftover；15-001-ID identity leftover；CTR-ITEM-31-001 `UI_ACTION_INVALID`。禁止发明 `UI_COMMIT_INVALID`。禁止占用 `FX-ITEM-31-001`～`017`。禁止调用 PREPARE / ACTION / OBSERVE 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-31-ui-control/contract.md
docs/items/ITEM-31-ui-control/behavior.md
docs/items/ITEM-31-ui-control/README.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-PREPARE.md
docs/items/ITEM-31-ui-control/work-orders/WO-ITEM-31-001-COMMIT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/ui-control/domain/commit-input.ts
packages/sdk/test/item-31/fixtures/commit-input.v1.json
packages/sdk/test/item-31/p0/commit-input.test.ts
```

禁止改 001-A～C / KINDS / TEXT / KEY / POINTER / NAVIGATE / OBSERVE / ACTION / PREPARE 产品函数体。禁止占用 `FX-ITEM-31-001`～`017`。禁止把 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `artifact/domain`。禁止改 ITEM-20 文档或 `skill/domain` 产品。

禁止键：`abortSignal` / `action` / `bounds` / `wait` / `kinds` / `timeoutMs` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-31-018

**Surface：** `packages/sdk/src/ui-control/domain/commit-input.ts#validateUiActionCommitInputV1`。无 public export。

**输入 / 输出：** closed `{ intentRef, grantRef, expectedTargetRevision, idempotencyKey }` → frozen 同四键。

**稳定错误：** `UI_ACTION_INVALID`。本切片不发 `UI_COMMIT_INVALID` / `UI_ACTION_GRANT_INVALID` / `UI_OBSERVATION_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-31-018`。001-PREPARE 回归。不要冻 001 整页。

**版本：** `1`。wait / bounds / persist / 独立 `{ intentRef }` / 调用 PREPARE / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 observe。不 persist。不 dispatch。不复验 grant。

## 7. 验收

`commit-input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-31-018",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | ExactRef ui-action-intent + ExactRef effect-grant + `expectedTargetRevision=1` + 非空 key → `ok` |
| `extra-abort` | 根含 `abortSignal` → `UI_ACTION_INVALID` |
| `extra-action` | 根含 `action` → `UI_ACTION_INVALID` |
| `missing-intent` | 无 `intentRef` → `UI_ACTION_INVALID` |
| `missing-key` | 无 `idempotencyKey` → `UI_ACTION_INVALID` |
| `wrong-kind` | `intentRef.kind="ui-target"` → `UI_ACTION_INVALID` |
| `extra-root` | 根含 `persist` → `UI_ACTION_INVALID` |
| `empty-id` | `idempotencyKey=""` → `UI_ACTION_INVALID` |

另证：源码不得含 `validateUiActionPrepareInputV1` / `validateUiActionV1` / `validateUiObserveInputV1` / `UI_COMMIT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `artifact/domain`。001-PREPARE 回归仍绿。PREPARE 合法四键对本刀非法。本刀合法四键对 PREPARE 非法。`expectedTargetRevision=-0`、`intentRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-31/p0/commit-input.test.ts packages/sdk/test/item-31/p0/prepare-input.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/ui-control/domain/commit-input.ts packages/sdk/test/item-31/p0/commit-input.test.ts
git diff --check -- packages/sdk/src/ui-control/domain/commit-input.ts packages/sdk/test/item-31/fixtures/commit-input.v1.json packages/sdk/test/item-31/p0/commit-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 PREPARE / ACTION / OBSERVE / digest；不发明 `UI_COMMIT_INVALID`；不解 wait / grant 复验
- [x] legal-min 合法；extra abort/action/root；missing-intent / missing-key / wrong-kind / empty-id 为 `UI_ACTION_INVALID`
- [x] 不改 PREPARE / ACTION 产品；31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 wait timeout / bounds / persist / 独立 `{ intentRef }` / 调用 PREPARE / 把 31-001 或 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 31-001 / 20-001 / 22-001-A / 28-001 / 23-001-A 页首为 ready。
