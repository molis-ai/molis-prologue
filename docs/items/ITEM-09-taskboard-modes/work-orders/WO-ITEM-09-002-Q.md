# WO-ITEM-09-002-Q Board subscribe 002-P+boardRef 信封 Domain（抽出 002-P / ExactRef task-board / 无 persist）

> 本页是 ACT-ITEM-09-002 的 **002-Q** 唯一开工入口。实现者只读本页、CTR-ITEM-09-052、公共类型 `BoardSubscriptionInput` 的 `{ bufferSize }` + `boardRef`、已验收 [`002-P`](./WO-ITEM-09-002-P.md)、已验收 [`002-L`](./WO-ITEM-09-002-L.md) 的 ExactRef `"task-board"` 界。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ bufferSize, boardRef }` → **必须抽出** 002-P 一键。**不是** 002-P 再包一层 bufferSize。**不是** 独立 `{ boardRef }` wrap。**不是** wrapping 002-P leftover-pin bufferSize。**不是** wrapping 002-L leftover-pin boardRef。**不是** leftover 钉 `afterCursor`。**不是** leftover 钉 `signal`。**不是** persist。**不是** 002 整页。**不得把 002 / 001 / 003 整页标 ready。** 不得改 001-A～D / 002-A～P / 003-A～K 产品函数体。不得占用 `FX-ITEM-09-001`～`046`。字母是 **`Q`**。路径 `WO-ITEM-09-002-Q`。不得用 JOIN。不得用 O。不得用 R。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-002` 切片 `09-002-Q` / `CTR-ITEM-09-052` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `validateBoardSubscribeBoardRefV1`。**不覆盖** afterCursor / signal / persist / wrapping 002-P leftover-pin bufferSize / wrapping 002-L leftover-pin boardRef / 002 整页 |
| 已完成前置 | `WO-ITEM-09-002-P` `done/accepted`。本刀必须调用 002-P。不得把 `boardRef` 喂给 002-P。**禁止**调用 002-L / 001-B / kernel `validateExactRef` / `agent/**` |
| 直接后继 | leftover subscribe 002-Q+afterCursor 信封已由 [`WO-ITEM-09-002-R`](./WO-ITEM-09-002-R.md) 领取。extra `afterCursor` 仍为本刀 extra。leftover signal / persist / digest tag 仍开。002 整页不因此重标 ready。不得把 002 / 001 / 003 标 ready |
| 迁移分类 | `适配复用` 002-P 抽出纪律 + ExactRef leftover（002-L `boardRef` 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 两键 002-P 一键 + `boardRef` ExactRef leftover | **closed**（本刀 leftover 钉 ExactRef `"task-board"`） |
| `02` afterCursor / signal / persist | **out of scope** |
| `03` wrapping 002-P leftover-pin bufferSize / wrapping 002-L leftover-pin boardRef / 独立 `{ boardRef }` / 缺 boardRef 退回 002-P | **out of scope** |
| `04` 002 / 001 / 003 整页 | **out of scope** |

本页关闭 002 leftover 的 **subscribe 002-P+boardRef 信封 Domain** 半边。不把 002 重标 ready。afterCursor / signal / persist 仍开。禁止独立 `{ boardRef }` wrap。禁止可选缺省退回 002-P（缺 `boardRef` 必须 `SUBSCRIPTION_INVALID`）。禁止发明 `BUFFER_INVALID` / `BOARD_REF_INVALID` / `LIMIT_INVALID`。禁止 leftover 钉 persist。禁止 leftover 钉 `signal`。禁止 wrapping 002-P leftover-pin bufferSize。禁止 wrapping 002-L leftover-pin boardRef。禁止 dual-required。禁止调用 002-L / 001-B / kernel `validateExactRef`。禁止 import `agent/**`。禁止 `new Date`。禁止 `sha256Digest`。禁止改 `board-service.ts`。

002-P 已收口一键，把 `boardRef` 当 extra（FORBIDDEN 含 `boardRef`）。公共类型 `BoardSubscriptionInput.boardRef` 已写 `ExactRef<"task-board">`。002-L 已 leftover 钉 listNodes `boardRef` 兄弟信封。本刀 leftover 钉该 ExactRef 为 subscribe 信封必填键（sequential **一枚 NEW 键**）。`afterCursor` / `signal` 仍 extra。本刀独立可观察：002-P 合法一键对本刀非法。本刀合法两键对 002-P 非法。002-L 合法两键对本刀非法。缺 `boardRef` 不得退回 002-P。缺 `bufferSize` 必须 `SUBSCRIPTION_INVALID`，不得 wrapping 002-P leftover-pin bufferSize。

## 1. 功能与目标

给 Board subscribe 一条同步 Domain：closed 两键 → 抽出 002-P 一键，leftover 钉 `boardRef` ExactRef `"task-board"`，冻结 002-P 成功值 + `boardRef` 或稳定错误。不 persist，不算 digest。不解 AbortSignal。

### 1.1 leftover 钉

根闭集恰好两键：`{ bufferSize, boardRef }`。

LEGAL_Q = LEGAL_P + `boardRef:{kind:"task-board",id:"board.1",revision:1}`。LEGAL_P 取自 `FX-ITEM-09-046` `legal-min`。

- **必须**调用 `validateBoardSubscribeBufferV1`。只传 002-P 一键。002-P 错误原样返回。**禁止**把 `boardRef` 放进喂给 002-P 的对象
- **禁止**整包喂 002-P。**禁止**独立 `{ boardRef }`。**禁止**调用 `validateBoardListBoardRefV1` / `validateBoardQueryLimitV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `boardRef` leftover 钉 ExactRef `"task-board"` 三键 `{kind,id,revision}`：`kind==="task-board"`；id UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision 整数 `1..2147483647` 非 `-0`。本刀本地检查
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`
- extra including `afterCursor` / `signal` / `persist` / `cursor` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `limit` → `SUBSCRIPTION_INVALID`
- 002-P 合法一键缺 `boardRef` → 本刀 `SUBSCRIPTION_INVALID`
- 本刀合法两键对 002-P 非法
- 缺 `bufferSize` 不得 wrapping 002-P leftover-pin bufferSize
- 002-L 合法两键对本刀非法
- 错误 kind / 空 id / revision `0` / `-0` → `SUBSCRIPTION_INVALID`
- 不发明 `BUFFER_INVALID` / `BOARD_REF_INVALID` / `LIMIT_INVALID`
- **禁止** leftover 钉 persist / Date / digest / afterCursor / signal
- **禁止** wrapping 002-P leftover-pin bufferSize
- **禁止** wrapping 002-L leftover-pin boardRef
- **禁止** dual-required。本刀只 NEW `boardRef`
- **禁止** import `agent/**`

成功 `{ status:"ok", value:{ bufferSize, boardRef } }`，`bufferSize` 为 002-P frozen 成功值。成功值不得含 `afterCursor` / `signal` / `persist`。

调用顺序：根两键 → 抽出 002-P 一键 → `validateBoardSubscribeBufferV1` → leftover 钉 `boardRef`。002-P 失败不得再验 boardRef。

### 1.2 非目标

afterCursor；signal；persist；抽出 002-L；独立 `{ boardRef }` wrap；缺 boardRef 退回 002-P；wrapping 002-P leftover-pin bufferSize；wrapping 002-L leftover-pin boardRef；002 整页。

## 2. 必要背景与系统边界

公共类型已写死 `BoardSubscriptionInput.boardRef: ExactRef<"task-board">`。002-L 已 leftover 钉 listNodes 兄弟信封。本刀本地 leftover 钉，不调用 002-L 产品。002-P FORBIDDEN 含 `boardRef`。架构 `classifyPath` 只认 `taskboard/core/domain/`。002-P 一键信封保持关闭。本刀不解 persist / digest / Date / AbortSignal。不发 `BOARD_REF_INVALID`。不改 `board-service.ts`。

## 3. 架构位置与调用链

```text
validateBoardSubscribeBoardRefV1(LEGAL_Q)
→ 根两键
→ extract 002-P 一键
→ validateBoardSubscribeBufferV1
→ boardRef ExactRef "task-board"
→ freeze 002-P value + boardRef
   或 SUBSCRIPTION_INVALID / 002-P 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-09 Domain。上游：002-P。下游：focused 测试。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-P.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-Q.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
packages/sdk/src/taskboard/core/domain/subscribe-board-ref.ts
packages/sdk/src/taskboard/core/index.ts
packages/sdk/test/fixtures/item-09/subscribe-board-ref.v1.json
packages/sdk/test/item-09/p0/subscribe-board-ref.test.ts
```

禁止改 001-A～D / 002-A～P / 003-A～K 产品函数体。禁止占用 `FX-ITEM-09-001`～`046`。禁止把 002 / 001 / 003 整页标 ready。数字字面不得下划线。禁止 import `session/domain` / `subagent/domain` / `agent/**`。

禁止键：`afterCursor` / `signal` / `persist` / `cursor` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `limit`。

## 5. Contract

### CTR-ITEM-09-052

**Surface：** `packages/sdk/src/taskboard/core/domain/subscribe-board-ref.ts#validateBoardSubscribeBoardRefV1`。无 public export。

**输入 / 输出：** closed 两键 → frozen 002-P 成功值 + `boardRef`。`boardRef` leftover 钉 ExactRef `"task-board"`。不算 digest。

**稳定错误：** `SUBSCRIPTION_INVALID` 及 002-P 原样码。本切片不发 `BUFFER_INVALID` / `BOARD_REF_INVALID` / `LIMIT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-09-047`。002-P 回归。不要冻 002 整页。

**版本：** `1`。afterCursor / signal / persist / wrapping 002-P leftover-pin bufferSize / wrapping 002-L leftover-pin boardRef / 独立 `{ boardRef }` / 整包喂 002-P / 缺 boardRef 退回 002-P / 标 002 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 AbortSignal。

### BEH-ITEM-09-036

Given 002-P 合法一键 + `boardRef` ExactRef `"task-board"`，When `validateBoardSubscribeBoardRefV1`，Then frozen 两键。Given 缺 `boardRef` 或 extra `persist` / `afterCursor` / `signal`，Then `SUBSCRIPTION_INVALID`。Host command 增量=0。

## 7. 验收

`subscribe-board-ref.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-047",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 002-P 一键 + `boardRef` ExactRef task-board → `ok` |
| `extra-persist` | 根含 `persist` → `SUBSCRIPTION_INVALID` |
| `missing-board` | 无 `boardRef`（002-P 一键）→ `SUBSCRIPTION_INVALID` |
| `missing-buffer` | 有 `boardRef`、无 `bufferSize` → `SUBSCRIPTION_INVALID` |
| `extra-cursor` | 根含 `afterCursor` → `SUBSCRIPTION_INVALID` |
| `extra-signal` | 根含 `signal` → `SUBSCRIPTION_INVALID` |
| `extra-execute` | 根含 `execute` → `SUBSCRIPTION_INVALID` |

另证：源码必须含 `validateBoardSubscribeBufferV1`。源码不得含 `validateBoardListBoardRefV1` / `validateBoardQueryLimitV1` / `validateExactRef` / `BUFFER_INVALID` / `BOARD_REF_INVALID` / `LIMIT_INVALID` / `sha256Digest` / `new Date`。002-P 回归仍绿。002-P 合法一键对本刀非法。本刀合法两键对 002-P 非法。LEGAL_L 两键为本刀 `SUBSCRIPTION_INVALID`。错误 kind / revision `0` / `-0` / 空 id 在 focused TS 另证 `SUBSCRIPTION_INVALID`，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/subscribe-board-ref.test.ts packages/sdk/test/item-09/p0/subscribe-buffer.test.ts --maxWorkers=1 --fileParallelism=false
node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs
```

## 8. 失败与恢复

需要 leftover 钉 afterCursor / leftover 钉 signal / leftover 钉 persist / wrapping 002-P leftover-pin bufferSize / wrapping 002-L leftover-pin boardRef / 调用 002-L / 001-B 产品 / 独立 `{ boardRef }` wrap / 缺 boardRef 退回 002-P / 把 002 标 ready 时停止 `contract_review`。

## 9. 开工顺序

002-P accepted → 冻结 CTR-ITEM-09-052 → 实现 Domain leftover-pin → 回归 focused 两遍 → implementation Blocker/P1=0 → `ready/done/accepted`。
