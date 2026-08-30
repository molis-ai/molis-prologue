# WO-ITEM-09-003-J Plan ingest boardRef 信封 Domain（抽出 003-I / ExactRef task-board / 无 persist）

> 本页是 ACT-ITEM-09-003 的 **003-J** 唯一开工入口。实现者只读本页、CTR-ITEM-09-049、公共类型 `IngestPlanCommand` 的 003-I 九键 + `boardRef`、已验收 [`003-I`](./WO-ITEM-09-003-I.md)、已验收 [`002-L`](./WO-ITEM-09-002-L.md) 的 ExactRef `"task-board"` 界。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey, planHash, budget, boardRef }` → **必须抽出** 003-I 九键。**不是** 003-I 再包一层 budget。**不是** 独立 `{ boardRef }` wrap。**不是** 抽出 003-H。**不是** wrapping 003-I leftover-pin budget。**不是** wrapping 002-L leftover-pin boardRef。**不是** leftover 钉 `expectedBoardRevision`。**不是** leftover 钉 persist。**不是** leftover 钉 digest tag。**不是** ingest 整命令。**不是** classify 微 WO。**不得把 003 / 002 / 001 / 011 / 20-001 / 31-001 整页标 ready。** 不得改 001-A～D / 002-A～N / 003-A～I / 011-A～B 产品函数体。不得占用 `FX-ITEM-09-001`～`043`。字母是 **`J`**。路径 `WO-ITEM-09-003-J`。不得用 JOIN。不得用 K。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-003` 切片 `09-003-J` / `CTR-ITEM-09-049` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `validatePlanIngestBoardRefV1`。**不覆盖** expectedBoardRevision / persist / digest tag / wrapping 003-I leftover-pin budget / wrapping 002-L leftover-pin boardRef / 003 整页 |
| 已完成前置 | `WO-ITEM-09-003-I` `done/accepted`。本刀必须调用 003-I。不得把 `boardRef` 喂给 003-I。**禁止**调用 003-H / 003-G / 002-L / 002-A / kernel `validateExactRef` / `agent/**` |
| 直接后继 | leftover ingest 003-J+expectedBoardRevision 信封已由 [`WO-ITEM-09-003-K`](./WO-ITEM-09-003-K.md) 领取。extra `expectedBoardRevision` 仍为本刀 extra。leftover persist / digest tag 仍开。003 整页仍 blocked。不得把 003 / 002 / 001 / 011 / 20-001 / 31-001 标 ready |
| 迁移分类 | `适配复用` 003-I 抽出纪律 + ExactRef leftover（002-L `boardRef` 纪律 / 003-C `runRef` 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 十键 003-I 九键 + `boardRef` ExactRef leftover | **closed**（本刀 leftover 钉 ExactRef `"task-board"`） |
| `02` expectedBoardRevision / persist / digest tag | **out of scope** |
| `03` wrapping 003-I leftover-pin budget / wrapping 002-L leftover-pin boardRef / 独立 `{ boardRef }` / 缺 boardRef 退回 003-I | **out of scope** |
| `04` 003 / 002 / 001 / 011 / 20-001 / 31-001 整页 | **out of scope** |

本页关闭 003 leftover 的 **Plan ingest 003-I+boardRef 信封 Domain** 半边。不把 003 标 ready。expectedBoardRevision / persist / digest tag 仍开。禁止独立 `{ boardRef }` wrap。禁止可选缺省退回 003-I（缺 `boardRef` 必须 `PLAN_INVALID`）。禁止发明 `PLAN_INGEST_INVALID` / `PLAN_BOARD_INVALID` / `BOARD_REF_INVALID`。禁止 leftover 钉 persist。禁止 leftover 钉 digest tag。禁止 leftover 钉 `expectedBoardRevision`。禁止 wrapping 003-I leftover-pin budget。禁止 wrapping 002-L leftover-pin boardRef。禁止 dual-required。禁止调用 003-H / 003-G / 002-L / 002-A / kernel `validateExactRef`。禁止 import `agent/**`。禁止 `new Date`。禁止 `sha256Digest`。

003-I 已收口九键，把 `boardRef` 当 extra（FORBIDDEN 含 `boardRef`）。公共类型 `IngestPlanCommand.boardRef` 已写可选 `ExactRef<"task-board">`。002-L 已 leftover 钉 listNodes `boardRef` 兄弟信封（另一闭集）。本刀 leftover 钉该 ExactRef 为 ingest 信封必填键（sequential optional-as-required **一枚 NEW 键**）。`expectedBoardRevision` / `persist` 仍 extra。本刀独立可观察：003-I 合法九键对本刀非法。本刀合法十键对 003-I 非法。缺 `boardRef` 不得退回 003-I。缺 `budget` 必须 `PLAN_INVALID`，不得 wrapping 003-I leftover-pin budget。002-L 合法两键对本刀非法。

## 1. 功能与目标

给 Plan ingest 一条同步 Domain：closed 十键 → 抽出 003-I 九键，leftover 钉 `boardRef` ExactRef `"task-board"`，冻结 003-I 成功值 + `boardRef` 或稳定错误。不 persist，不算 digest。

### 1.1 leftover 钉

根闭集恰好十键：`{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey, planHash, budget, boardRef }`。

LEGAL_J = LEGAL_I + `boardRef:{kind:"task-board",id:"board.1",revision:1}`。LEGAL_I 取自 `FX-ITEM-09-042` `legal-min`。

- **必须**调用 `validatePlanIngestBudgetV1`。只传 003-I 九键。003-I 错误原样返回。**禁止**把 `boardRef` 放进喂给 003-I 的对象
- **禁止**整包喂 003-I。**禁止**独立 `{ boardRef }`。**禁止**调用 `validatePlanIngestHashV1` / `validateBoardListBoardRefV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `boardRef` leftover 钉 ExactRef `"task-board"` 三键 `{kind,id,revision}`：`kind==="task-board"`；id UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision 整数 `1..2147483647` 非 `-0`。本刀本地检查
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 003-C / 002-L 同一套 in-domain ExactRef leftover，**不**调用 kernel `validateExactRef`
- extra including `persist` / `expectedBoardRevision` / `fingerprint` / `callback` / `execute` / `grant` / `path` → `PLAN_INVALID`
- 003-I 合法九键缺 `boardRef` → 本刀 `PLAN_INVALID`
- 本刀合法十键对 003-I 非法
- 缺 `budget` 不得 wrapping 003-I leftover-pin budget
- 002-L 合法两键对本刀非法（不得 wrapping 002-L leftover-pin boardRef）
- 错误 kind / 空 id / 越界 revision / `-0` → `PLAN_INVALID`
- 不发明 `PLAN_INGEST_INVALID` / `PLAN_BOARD_INVALID` / `BOARD_REF_INVALID`
- **禁止** leftover 钉 persist / Date / digest tag / expectedBoardRevision
- **禁止** wrapping 003-I leftover-pin budget
- **禁止** wrapping 002-L leftover-pin boardRef
- **禁止** dual-required。本刀只 NEW `boardRef`
- **禁止** import `agent/**`

成功 `{ status:"ok", value:{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey, planHash, budget, boardRef } }`，前九键为 003-I frozen 成功值。成功值不得含 `persist` / `expectedBoardRevision`。

调用顺序：根十键 → 抽出 003-I 九键 → `validatePlanIngestBudgetV1` → leftover 钉 `boardRef`。003-I 失败不得再验 boardRef。

### 1.2 非目标

expectedBoardRevision；persist；digest tag；抽出 003-H；独立 `{ boardRef }` wrap；缺 boardRef 退回 003-I；wrapping 003-I leftover-pin budget；wrapping 002-L leftover-pin boardRef；003 整页。

## 2. 必要背景与系统边界

公共类型已写死 `IngestPlanCommand.boardRef?: ExactRef<"task-board">`。002-L 已 leftover 钉 listNodes 兄弟信封。本刀本地 leftover 钉，不调用 002-L 产品。003-I FORBIDDEN 含 `boardRef`。架构 `classifyPath` 只认 `taskboard/core/domain/`。003-I 九键信封保持关闭。本刀不解 persist / digest / Date / expectedBoardRevision。不发 `BOARD_REF_INVALID`。

## 3. 架构位置与调用链

```text
validatePlanIngestBoardRefV1(LEGAL_J)
→ 根十键
→ extract 003-I 九键
→ validatePlanIngestBudgetV1
→ boardRef ExactRef "task-board"
→ freeze 003-I value + boardRef
   或 PLAN_INVALID / 003-I 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-09 Domain。上游：003-I。下游：focused 测试。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003-I.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003-J.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
packages/sdk/src/taskboard/core/domain/plan-ingest-board-ref.ts
packages/sdk/src/taskboard/core/index.ts
packages/sdk/test/fixtures/item-09/plan-ingest-board-ref.v1.json
packages/sdk/test/item-09/p0/plan-ingest-board-ref.test.ts
```

禁止改 001-A～D / 002-A～N / 003-A～I / 011-A～B 产品函数体。禁止占用 `FX-ITEM-09-001`～`043`。禁止把 003 / 002 / 001 / 011 / 20-001 / 31-001 整页标 ready。数字字面不得下划线。禁止 import `session/domain` / `subagent/domain` / `agent/**`。

禁止键：`persist` / `expectedBoardRevision` / `fingerprint` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-09-049

**Surface：** `packages/sdk/src/taskboard/core/domain/plan-ingest-board-ref.ts#validatePlanIngestBoardRefV1`。无 public export。

**输入 / 输出：** closed 十键 → frozen 003-I 成功值 + `boardRef`。`boardRef` leftover 钉 ExactRef `"task-board"`。不算 digest。

**稳定错误：** `PLAN_INVALID` 及 003-I 原样码。本切片不发 `PLAN_INGEST_INVALID` / `PLAN_BOARD_INVALID` / `BOARD_REF_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-09-044`。003-I 回归。不要冻 003 整页。

**版本：** `1`。expectedBoardRevision / persist / digest tag / wrapping 003-I leftover-pin budget / wrapping 002-L leftover-pin boardRef / 独立 `{ boardRef }` / 整包喂 003-I / 缺 boardRef 退回 003-I / 标 003 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

### BEH-ITEM-09-033

Given 003-I 合法九键 + `boardRef` ExactRef `"task-board"`，When `validatePlanIngestBoardRefV1`，Then frozen 十键。Given 缺 `boardRef` 或 extra `persist` / `expectedBoardRevision`，Then `PLAN_INVALID`。Host command 增量=0。

## 7. 验收

`plan-ingest-board-ref.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-044",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 003-I 九键 + `boardRef` ExactRef task-board → `ok` |
| `extra-persist` | 根含 `persist` → `PLAN_INVALID` |
| `missing-board` | 无 `boardRef`（003-I 九键）→ `PLAN_INVALID` |
| `missing-budget` | 有 `boardRef`、无 `budget` → `PLAN_INVALID` |
| `extra-root` | 根含 `fingerprint` → `PLAN_INVALID` |
| `extra-execute` | 根含 `execute` → `PLAN_INVALID` |
| `extra-revision` | 根含 `expectedBoardRevision` → `PLAN_INVALID` |

另证：源码必须含 `validatePlanIngestBudgetV1`。源码不得含 `validatePlanIngestHashV1` / `validateBoardListBoardRefV1` / `validateExactRef` / `PLAN_INGEST_INVALID` / `PLAN_BOARD_INVALID` / `BOARD_REF_INVALID` / `sha256Digest` / `new Date`。003-I 回归仍绿。003-I 合法九键对本刀非法。本刀合法十键对 003-I 非法。LEGAL_H + `boardRef` 缺 `budget` 为本刀 `PLAN_INVALID`（不得 wrapping 003-I leftover-pin budget）。002-L 合法两键为本刀 `PLAN_INVALID`（不得 wrapping 002-L leftover-pin boardRef）。错误 kind / revision `0` / `-0` / 空 id 在 focused TS 另证 `PLAN_INVALID`，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/plan-ingest-board-ref.test.ts packages/sdk/test/item-09/p0/plan-ingest-budget.test.ts --maxWorkers=1 --fileParallelism=false
node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs
```

## 8. 失败与恢复

需要 leftover 钉 expectedBoardRevision / leftover 钉 persist / leftover 钉 digest tag / wrapping 003-I leftover-pin budget / wrapping 002-L leftover-pin boardRef / 调用 003-H / 002-L 产品 / 独立 `{ boardRef }` wrap / 缺 boardRef 退回 003-I / 把 003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

003-I accepted → 冻结 CTR-ITEM-09-049 → 实现 Domain leftover-pin → 回归 focused 两遍 → implementation Blocker/P1=0 → `ready/done/accepted`。
