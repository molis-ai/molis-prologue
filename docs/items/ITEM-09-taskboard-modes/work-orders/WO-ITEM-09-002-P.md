# WO-ITEM-09-002-P Board subscribe bufferSize Domain（1..256 / SUBSCRIPTION_INVALID / 无 persist）

> 本页是 ACT-ITEM-09-002 的 **002-P** 唯一开工入口。实现者只读本页、CTR-ITEM-09-051、公共类型 `BoardSubscriptionInput.bufferSize`、已验收 [`WO-ITEM-09-002`](./WO-ITEM-09-002.md) `bufferSize` integer `1..256` 非 `-0`、已验收 [`001-B`](./WO-ITEM-09-001-B.md) 的 `{ limit }` 兄弟信封。这是一份可独立观察的 **一键 Domain** 切片：闭集 `{ bufferSize }` → leftover 钉整数 `1..256` 非 `-0`。**不是** wrapping 001-B leftover-pin limit。**不是** wrapping agent `validateAgentSubscribeWindowV1` leftover-pin bufferSize。**不是** leftover 钉 `boardRef`。**不是** leftover 钉 `afterCursor`。**不是** leftover 钉 `signal`。**不是** persist。**不是** 002 整页。**不是** classify 微 WO。**不得把 002 / 001 / 003 / 08-011 整页标 ready。** 不得改 001-A～D / 002-A～N / 003-A～K 产品函数体（含 `board-service.ts` subscribe）。不得占用 `FX-ITEM-09-001`～`045`。字母是 **`P`**。路径 `WO-ITEM-09-002-P`。不得用 JOIN。不得用 O。不得用 R。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-002` 切片 `09-002-P` / `CTR-ITEM-09-051` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `validateBoardSubscribeBufferV1`。**不覆盖** boardRef / afterCursor / signal / persist / wrapping 001-B leftover-pin limit / wrapping agent subscribe-window / 002 整页 |
| 已完成前置 | `WO-ITEM-09-002` `done/accepted`（`bufferSize 1..256` 非 `-0` 已冻）。`WO-ITEM-09-001-B` `done/accepted`。本刀不调用 001-B。**禁止**调用 `validateAgentSubscribeWindowV1` / kernel `validateExactRef` / `agent/**` |
| 直接后继 | leftover subscribe 002-P+boardRef 信封已由 [`WO-ITEM-09-002-Q`](./WO-ITEM-09-002-Q.md) 领取。extra `boardRef` 仍为本刀 extra。leftover afterCursor / signal / persist 仍开。002 整页不因此重标 ready。不得把 002 / 001 / 003 / 08-011 标 ready |
| 迁移分类 | `适配复用` WO-002 `bufferSize 1..256` 非 `-0` + `SUBSCRIPTION_INVALID` leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 一键 `{ bufferSize }` leftover | **closed**（本刀 leftover 钉整数 `1..256` 非 `-0`；错误 `SUBSCRIPTION_INVALID`） |
| `02` boardRef / afterCursor / signal / persist | **out of scope** |
| `03` wrapping 001-B leftover-pin limit / wrapping agent subscribe-window leftover-pin bufferSize | **out of scope** |
| `04` 002 / 001 / 003 / 08-011 整页 | **out of scope** |

本页关闭 002 leftover 的 **subscribe `bufferSize` Domain** 半边。不把 002 重标 ready。boardRef / afterCursor / signal / persist 仍开。禁止独立 wrapping 001-B `{ limit }`。禁止调用 agent `validateAgentSubscribeWindowV1`（agent 界 `1..1000` / `EVENT_INPUT_INVALID`，本刀界 `1..256` / `SUBSCRIPTION_INVALID`）。禁止发明 `BUFFER_INVALID` / `LIMIT_INVALID` / `EVENT_INPUT_INVALID`。禁止 leftover 钉 persist。禁止 leftover 钉 `signal`。禁止改 `board-service.ts`。禁止 `new Date`。禁止 `sha256Digest`。

WO-002 已冻 subscribe `bufferSize` integer `1..256` 非 `-0`，错误 `SUBSCRIPTION_INVALID`。公共类型 `BoardSubscriptionInput.bufferSize` 已写 `number`。001-B 已 leftover 钉 listNodes `{ limit }` `1..500` / `LIMIT_INVALID`（另一闭集）。agent subscribe-window 已 leftover 钉 `{ limit, bufferSize }` `1..1000` / `EVENT_INPUT_INVALID`（另一模块）。本刀 leftover 钉 Board subscribe 该整数为独立一键信封。`boardRef` / `afterCursor` / `signal` 仍 extra。本刀独立可观察：001-B 合法 `{ limit }` 对本刀非法。agent 合法两键对本刀非法。`bufferSize=256` 合法；`257` 非法。

## 1. 功能与目标

给 Board subscribe 一条同步 Domain：closed 一键 `{ bufferSize }` → leftover 钉整数 `1..256` 非 `-0`，冻结成功值或稳定错误。不 persist，不算 digest。不解 AbortSignal。

### 1.1 leftover 钉

根闭集恰好一键：`{ bufferSize }`。

LEGAL_P = `{ bufferSize:1 }`。

- **禁止**调用 `validateBoardQueryLimitV1` / `validateAgentSubscribeWindowV1` / `validateBoardListCursorV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `bufferSize` leftover 钉整数：`Number.isInteger`、`Number.isSafeInteger`、拒 `-0`、`1..256`。本刀本地检查。维界取自 WO-002，**不是** 001-B `1..500`，**不是** agent `1..1000`
- extra including `boardRef` / `afterCursor` / `signal` / `persist` / `cursor` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `limit` → `SUBSCRIPTION_INVALID`
- 缺 `bufferSize` → `SUBSCRIPTION_INVALID`
- `0` / `257` / `-0` / 非整数 → `SUBSCRIPTION_INVALID`
- 不发明 `BUFFER_INVALID` / `LIMIT_INVALID` / `EVENT_INPUT_INVALID` / `CURSOR_INVALID`
- **禁止** leftover 钉 persist / Date / digest / boardRef / afterCursor / signal
- **禁止** wrapping 001-B leftover-pin limit
- **禁止** wrapping agent leftover-pin bufferSize
- **禁止** dual-required。本刀只 NEW `bufferSize`
- **禁止** import `agent/**`
- **禁止**改 `board-service.ts`

成功 `{ status:"ok", value:{ bufferSize } }`。成功值不得含 `boardRef` / `afterCursor` / `signal` / `persist`。

### 1.2 非目标

boardRef；afterCursor；signal；persist；抽出 001-B；wrapping agent subscribe-window；002 整页。

## 2. 必要背景与系统边界

WO-002 已写死 subscribe `bufferSize` integer `1..256` 非 `-0`，错误 `SUBSCRIPTION_INVALID`。001-B 是 listNodes `{ limit }` 兄弟信封。agent subscribe-window 是 ITEM-08 另一闭集。架构 `classifyPath` 只认 `taskboard/core/domain/`。本刀不解 persist / digest / Date / AbortSignal。不改 application subscribe。不发 `LIMIT_INVALID`。

## 3. 架构位置与调用链

```text
validateBoardSubscribeBufferV1(LEGAL_P)
→ 根一键
→ bufferSize 1..256 非 -0
→ freeze { bufferSize }
   或 SUBSCRIPTION_INVALID
```

无 public facade。无 Promise。无 Port。Owner：ITEM-09 Domain。上游：WO-002 已冻界。下游：focused 测试。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-P.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
packages/sdk/src/taskboard/core/domain/subscribe-buffer.ts
packages/sdk/src/taskboard/core/index.ts
packages/sdk/test/fixtures/item-09/subscribe-buffer.v1.json
packages/sdk/test/item-09/p0/subscribe-buffer.test.ts
```

禁止改 001-A～D / 002-A～N / 003-A～K 产品函数体。禁止占用 `FX-ITEM-09-001`～`045`。禁止把 002 / 001 / 003 / 08-011 整页标 ready。数字字面不得下划线。禁止 import `session/domain` / `subagent/domain` / `agent/**`。

禁止键：`boardRef` / `afterCursor` / `signal` / `persist` / `cursor` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `limit`。

## 5. Contract

### CTR-ITEM-09-051

**Surface：** `packages/sdk/src/taskboard/core/domain/subscribe-buffer.ts#validateBoardSubscribeBufferV1`。无 public export。

**输入 / 输出：** closed `{ bufferSize }` → frozen `{ bufferSize }`。`bufferSize` leftover 钉整数 `1..256` 非 `-0`。不算 digest。

**稳定错误：** `SUBSCRIPTION_INVALID`。本切片不发 `BUFFER_INVALID` / `LIMIT_INVALID` / `EVENT_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-09-046`。001-B 回归。不要冻 002 整页。

**版本：** `1`。boardRef / afterCursor / signal / persist / wrapping 001-B leftover-pin limit / wrapping agent leftover-pin bufferSize / 独立 `{ limit }` / 标 002 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 AbortSignal。

### BEH-ITEM-09-035

Given `{ bufferSize:1 }`，When `validateBoardSubscribeBufferV1`，Then frozen `{ bufferSize:1 }`。Given `0` / `257` / `-0` / extra `boardRef` / extra `persist`，Then `SUBSCRIPTION_INVALID`。Host command 增量=0。

## 7. 验收

`subscribe-buffer.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-046",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `{ bufferSize:1 }` → `ok` |
| `legal-max` | `{ bufferSize:256 }` → `ok` |
| `extra-persist` | 根含 `persist` → `SUBSCRIPTION_INVALID` |
| `missing-buffer` | 无 `bufferSize` → `SUBSCRIPTION_INVALID` |
| `extra-board` | 根含 `boardRef` → `SUBSCRIPTION_INVALID` |
| `extra-signal` | 根含 `signal` → `SUBSCRIPTION_INVALID` |
| `extra-execute` | 根含 `execute` → `SUBSCRIPTION_INVALID` |

另证：源码不得含 `validateBoardQueryLimitV1` / `validateAgentSubscribeWindowV1` / `validateExactRef` / `BUFFER_INVALID` / `LIMIT_INVALID` / `EVENT_INPUT_INVALID` / `sha256Digest` / `new Date`。001-B 回归仍绿。001-B 合法 `{ limit:1 }` 对本刀非法。agent `{ limit:1, bufferSize:1 }` 对本刀非法。`0` / `257` / `-0` 在 focused TS 另证 `SUBSCRIPTION_INVALID`，不进 JSON。数字字面不得下划线。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/subscribe-buffer.test.ts packages/sdk/test/item-09/p0/query-limit.test.ts --maxWorkers=1 --fileParallelism=false
node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs
```

## 8. 失败与恢复

需要 leftover 钉 boardRef / leftover 钉 afterCursor / leftover 钉 signal / leftover 钉 persist / wrapping 001-B leftover-pin limit / wrapping agent leftover-pin bufferSize / 调用 001-B / agent 产品 / 把 002 标 ready 时停止 `contract_review`。

## 9. 开工顺序

WO-002 accepted → 冻结 CTR-ITEM-09-051 → 实现 Domain leftover-pin → 回归 focused 两遍 → implementation Blocker/P1=0 → `ready/done/accepted`。
