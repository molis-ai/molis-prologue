# WO-ITEM-09-002-R Board subscribe 002-Q+afterCursor 信封 Domain（抽出 002-Q / identity 1..256 / 无 signal）

> 本页是 ACT-ITEM-09-002 的 **002-R** 唯一开工入口。实现者只读本页、CTR-ITEM-09-053、公共类型 `BoardSubscriptionInput` 的 002-Q 两键 + `afterCursor`、已验收 [`002-Q`](./WO-ITEM-09-002-Q.md)、已验收 [`002-N`](./WO-ITEM-09-002-N.md) 的 identity 界。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ bufferSize, boardRef, afterCursor }` → **必须抽出** 002-Q 两键。**不是** 002-Q 再包一层 boardRef。**不是** 独立 `{ afterCursor }` wrap。**不是** wrapping 002-Q leftover-pin boardRef。**不是** wrapping 002-N leftover-pin afterCursor。**不是** leftover 钉 `signal`。**不是** leftover 钉 persist。**不是** leftover 钉 cursor digest tag/FRAME。**不是** 002 整页。**不得把 002 / 001 / 003 整页标 ready。** 不得改 001-A～D / 002-A～Q / 003-A～K 产品函数体。不得占用 `FX-ITEM-09-001`～`047`。字母是 **`R`**。路径 `WO-ITEM-09-002-R`。不得用 JOIN。不得用 O。不得用 S。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-002` 切片 `09-002-R` / `CTR-ITEM-09-053` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/1` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `validateBoardSubscribeCursorV1`。**不覆盖** signal / persist / digest tag / wrapping 002-Q leftover-pin boardRef / wrapping 002-N leftover-pin afterCursor / 002 整页 |
| 已完成前置 | `WO-ITEM-09-002-Q` `done/accepted`。本刀必须调用 002-Q。不得把 `afterCursor` 喂给 002-Q。**禁止**调用 002-P / 002-N / 002-L / kernel `validateExactRef` / `agent/**` |
| 直接后继 | leftover signal / persist / digest tag 仍开。002 整页不因此重标 ready。不得把 002 / 001 / 003 标 ready |
| 迁移分类 | `适配复用` 002-Q 抽出纪律 + identity leftover（UTF-8 `1..256`，无 NUL / unpaired surrogate）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 三键 002-Q 两键 + `afterCursor` identity leftover | **closed**（本刀 leftover 钉 UTF-8 `1..256`，无 NUL / unpaired surrogate；不算 digest） |
| `02` signal / persist / digest tag | **out of scope** |
| `03` wrapping 002-Q leftover-pin boardRef / wrapping 002-N leftover-pin afterCursor / 独立 `{ afterCursor }` / 缺 afterCursor 退回 002-Q | **out of scope** |
| `04` 002 / 001 / 003 整页 | **out of scope** |

本页关闭 002 leftover 的 **subscribe 002-Q+afterCursor 信封 Domain** 半边。不把 002 重标 ready。signal / persist / digest tag 仍开。禁止独立 `{ afterCursor }` wrap。禁止可选缺省退回 002-Q（缺 `afterCursor` 必须 `SUBSCRIPTION_INVALID`）。禁止发明 `CURSOR_INVALID` / `LIST_CURSOR_INVALID` / `BUFFER_INVALID`。禁止 leftover 钉 persist。禁止 leftover 钉 `signal`。禁止 leftover 钉 digest tag。禁止 wrapping 002-Q leftover-pin boardRef。禁止 wrapping 002-N leftover-pin afterCursor。禁止 dual-required。禁止调用 002-P / 002-N / 002-L / kernel `validateExactRef`。禁止 import `agent/**`。禁止 `new Date`。禁止 `sha256Digest`。禁止改 `board-service.ts`。

002-Q 已收口两键，把 `afterCursor` 当 extra（FORBIDDEN 含 `afterCursor`）。公共类型 `BoardSubscriptionInput.afterCursor` 已写可选 `string`。002-N 已 leftover 钉 listNodes `afterCursor` identity 兄弟信封。本刀 leftover 钉该 identity 为 subscribe 信封必填键（sequential optional-as-required **一枚 NEW 键**）。`signal` / `persist` 仍 extra。本刀独立可观察：002-Q 合法两键对本刀非法。本刀合法三键对 002-Q 非法。002-N 合法四键对本刀非法。缺 `afterCursor` 不得退回 002-Q。缺 `boardRef` 必须 `SUBSCRIPTION_INVALID`，不得 wrapping 002-Q leftover-pin boardRef。

## 1. 功能与目标

给 Board subscribe 一条同步 Domain：closed 三键 → 抽出 002-Q 两键，leftover 钉 `afterCursor` identity UTF-8 `1..256`，冻结 002-Q 成功值 + `afterCursor` 或稳定错误。不算 digest，不 persist。不解 AbortSignal。

### 1.1 leftover 钉

根闭集恰好三键：`{ bufferSize, boardRef, afterCursor }`。

LEGAL_R = LEGAL_Q + `afterCursor:"cur.1"`。LEGAL_Q 取自 `FX-ITEM-09-047` `legal-min`。

- **必须**调用 `validateBoardSubscribeBoardRefV1`。只传 002-Q 两键。002-Q 错误原样返回。**禁止**把 `afterCursor` 放进喂给 002-Q 的对象
- **禁止**整包喂 002-Q。**禁止**独立 `{ afterCursor }`。**禁止**调用 `validateBoardSubscribeBufferV1` / `validateBoardListCursorV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `afterCursor` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。本刀本地检查。不算 digest
- extra including `signal` / `persist` / `cursor` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `limit` → `SUBSCRIPTION_INVALID`
- 002-Q 合法两键缺 `afterCursor` → 本刀 `SUBSCRIPTION_INVALID`
- 本刀合法三键对 002-Q 非法
- 缺 `boardRef` 不得 wrapping 002-Q leftover-pin boardRef
- 002-N 合法四键对本刀非法
- 空串 / 超长 / NUL / unpaired surrogate → `SUBSCRIPTION_INVALID`
- 不发明 `CURSOR_INVALID` / `LIST_CURSOR_INVALID` / `BUFFER_INVALID` / `BOARD_REF_INVALID`
- **禁止** leftover 钉 persist / Date / digest tag / signal
- **禁止** wrapping 002-Q leftover-pin boardRef
- **禁止** wrapping 002-N leftover-pin afterCursor
- **禁止** dual-required。本刀只 NEW `afterCursor`
- **禁止** import `agent/**`

成功 `{ status:"ok", value:{ bufferSize, boardRef, afterCursor } }`，前两键为 002-Q frozen 成功值。成功值不得含 `signal` / `persist` / `cursor`。

调用顺序：根三键 → 抽出 002-Q 两键 → `validateBoardSubscribeBoardRefV1` → identity 检查 `afterCursor`。002-Q 失败不得再验 cursor。

### 1.2 非目标

signal；persist；digest tag；抽出 002-P；独立 `{ afterCursor }` wrap；缺 afterCursor 退回 002-Q；wrapping 002-Q leftover-pin boardRef；wrapping 002-N leftover-pin afterCursor；002 整页。

## 2. 必要背景与系统边界

公共类型已写死 `BoardSubscriptionInput.afterCursor?: string`。002-N 已 leftover 钉 listNodes 兄弟信封 identity UTF-8 `1..256`。本刀本地 leftover 钉，不调用 002-N 产品。002-Q FORBIDDEN 含 `afterCursor`。架构 `classifyPath` 只认 `taskboard/core/domain/`。002-Q 两键信封保持关闭。本刀不解 persist / digest / Date / AbortSignal。不发 `CURSOR_INVALID`。不改 `board-service.ts`。

## 3. 架构位置与调用链

```text
validateBoardSubscribeCursorV1(LEGAL_R)
→ 根三键
→ extract 002-Q 两键
→ validateBoardSubscribeBoardRefV1
→ afterCursor identity UTF-8 1..256
→ freeze 002-Q value + afterCursor
   或 SUBSCRIPTION_INVALID / 002-Q 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-09 Domain。上游：002-Q。下游：focused 测试。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-Q.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-R.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
packages/sdk/src/taskboard/core/domain/subscribe-cursor.ts
packages/sdk/src/taskboard/core/index.ts
packages/sdk/test/fixtures/item-09/subscribe-cursor.v1.json
packages/sdk/test/item-09/p0/subscribe-cursor.test.ts
```

禁止改 001-A～D / 002-A～Q / 003-A～K 产品函数体。禁止占用 `FX-ITEM-09-001`～`047`。禁止把 002 / 001 / 003 整页标 ready。数字字面不得下划线。禁止 import `session/domain` / `subagent/domain` / `agent/**`。

禁止键：`signal` / `persist` / `cursor` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `limit`。

## 5. Contract

### CTR-ITEM-09-053

**Surface：** `packages/sdk/src/taskboard/core/domain/subscribe-cursor.ts#validateBoardSubscribeCursorV1`。无 public export。

**输入 / 输出：** closed 三键 → frozen 002-Q 成功值 + `afterCursor`。`afterCursor` leftover identity UTF-8 `1..256`，无 NUL / unpaired surrogate。不算 digest。

**稳定错误：** `SUBSCRIPTION_INVALID` 及 002-Q 原样码。本切片不发 `CURSOR_INVALID` / `LIST_CURSOR_INVALID` / `BUFFER_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-09-048`。002-Q 回归。不要冻 002 整页。

**版本：** `1`。signal / persist / digest tag / wrapping 002-Q leftover-pin boardRef / wrapping 002-N leftover-pin afterCursor / 独立 `{ afterCursor }` / 整包喂 002-Q / 缺 afterCursor 退回 002-Q / 标 002 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 AbortSignal。空 cursor 不是默认生成。

### BEH-ITEM-09-037

Given 002-Q 合法两键 + `afterCursor` identity，When `validateBoardSubscribeCursorV1`，Then frozen 三键。Given 缺 `afterCursor` 或 extra `persist` / `signal`，Then `SUBSCRIPTION_INVALID`。Host command 增量=0。

## 7. 验收

`subscribe-cursor.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-048",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 002-Q 两键 + `afterCursor="cur.1"` → `ok` |
| `extra-persist` | 根含 `persist` → `SUBSCRIPTION_INVALID` |
| `missing-cursor` | 无 `afterCursor`（002-Q 两键）→ `SUBSCRIPTION_INVALID` |
| `missing-board` | 有 `afterCursor`、无 `boardRef` → `SUBSCRIPTION_INVALID` |
| `empty-cursor` | `afterCursor=""` → `SUBSCRIPTION_INVALID` |
| `extra-signal` | 根含 `signal` → `SUBSCRIPTION_INVALID` |
| `extra-execute` | 根含 `execute` → `SUBSCRIPTION_INVALID` |

另证：源码必须含 `validateBoardSubscribeBoardRefV1`。源码不得含 `validateBoardSubscribeBufferV1` / `validateBoardListCursorV1` / `validateExactRef` / `CURSOR_INVALID` / `LIST_CURSOR_INVALID` / `BUFFER_INVALID` / `sha256Digest` / `new Date`。002-Q 回归仍绿。002-Q 合法两键对本刀非法。本刀合法三键对 002-Q 非法。LEGAL_P + `afterCursor` 缺 `boardRef` 为本刀 `SUBSCRIPTION_INVALID`。UTF-8 257 / NUL / unpaired surrogate 在 focused TS 另证 `SUBSCRIPTION_INVALID`，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/subscribe-cursor.test.ts packages/sdk/test/item-09/p0/subscribe-board-ref.test.ts --maxWorkers=1 --fileParallelism=false
node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs
```

## 8. 失败与恢复

需要 leftover 钉 signal / leftover 钉 persist / leftover 钉 digest tag / wrapping 002-Q leftover-pin boardRef / wrapping 002-N leftover-pin afterCursor / 调用 002-P / 002-N 产品 / 独立 `{ afterCursor }` wrap / 缺 afterCursor 退回 002-Q / 把 002 标 ready 时停止 `contract_review`。

## 9. 开工顺序

002-Q accepted → 冻结 CTR-ITEM-09-053 → 实现 Domain leftover-pin → 回归 focused 两遍 → implementation Blocker/P1=0 → `ready/done/accepted`。
