# WO-ITEM-09-003-K Plan ingest expectedBoardRevision 信封 Domain（抽出 003-J / revision 1..2147483647 / 无 persist）

> 本页是 ACT-ITEM-09-003 的 **003-K** 唯一开工入口。实现者只读本页、CTR-ITEM-09-050、公共类型 `IngestPlanCommand` 的 003-J 十键 + `expectedBoardRevision`、已验收 [`003-J`](./WO-ITEM-09-003-J.md)、已验收 `SetGoalCommand.expectedRevision` 界（`1..2147483647` 拒 `-0`）。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey, planHash, budget, boardRef, expectedBoardRevision }` → **必须抽出** 003-J 十键。**不是** 003-J 再包一层 boardRef。**不是** 独立 `{ expectedBoardRevision }` wrap。**不是** 抽出 003-I。**不是** wrapping 003-J leftover-pin boardRef。**不是** wrapping 002 leftover-pin expectedRevision。**不是** leftover 钉 persist。**不是** leftover 钉 digest tag。**不是** ingest 整命令。**不是** classify 微 WO。**不得把 003 / 002 / 001 / 011 / 20-001 / 31-001 整页标 ready。** 不得改 001-A～D / 002-A～N / 003-A～J / 011-A～B 产品函数体。不得占用 `FX-ITEM-09-001`～`044`。字母是 **`K`**。路径 `WO-ITEM-09-003-K`。不得用 JOIN。不得用 L。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-003` 切片 `09-003-K` / `CTR-ITEM-09-050` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `validatePlanIngestRevisionV1`。**不覆盖** persist / digest tag / wrapping 003-J leftover-pin boardRef / wrapping 002 leftover-pin expectedRevision / 003 整页 |
| 已完成前置 | `WO-ITEM-09-003-J` `done/accepted`。本刀必须调用 003-J。不得把 `expectedBoardRevision` 喂给 003-J。**禁止**调用 003-I / 002-D / 011-C / kernel `validateExactRef` / `agent/**` |
| 直接后继 | leftover persist / digest tag 仍开。003 整页仍 blocked。不得把 003 / 002 / 001 / 011 / 20-001 / 31-001 标 ready |
| 迁移分类 | `适配复用` 003-J 抽出纪律 + expectedRevision 界 leftover（SetGoal `1..2147483647` 拒 `-0`）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 十一键 003-J 十键 + `expectedBoardRevision` leftover | **closed**（本刀 leftover 钉整数 `1..2147483647` 非 `-0`） |
| `02` persist / digest tag | **out of scope** |
| `03` wrapping 003-J leftover-pin boardRef / wrapping 002 leftover-pin expectedRevision / 独立 `{ expectedBoardRevision }` / 缺 expectedBoardRevision 退回 003-J | **out of scope** |
| `04` 003 / 002 / 001 / 011 / 20-001 / 31-001 整页 | **out of scope** |

本页关闭 003 leftover 的 **Plan ingest 003-J+expectedBoardRevision 信封 Domain** 半边。不把 003 标 ready。persist / digest tag 仍开。禁止独立 `{ expectedBoardRevision }` wrap。禁止可选缺省退回 003-J（缺 `expectedBoardRevision` 必须 `PLAN_INVALID`）。禁止发明 `PLAN_INGEST_INVALID` / `PLAN_REVISION_INVALID` / `BOARD_REVISION_CONFLICT`。禁止 leftover 钉 persist。禁止 leftover 钉 digest tag。禁止 wrapping 003-J leftover-pin boardRef。禁止 wrapping 002 leftover-pin expectedRevision。禁止 dual-required。禁止调用 003-I / 002-D / 011-C / kernel `validateExactRef`。禁止 import `agent/**`。禁止 `new Date`。禁止 `sha256Digest`。

003-J 已收口十键，把 `expectedBoardRevision` 当 extra（FORBIDDEN 含 `expectedBoardRevision`）。公共类型 `IngestPlanCommand.expectedBoardRevision` 已写可选 `number`。SetGoal / Board command 已 leftover 钉 `expectedRevision` `1..2147483647` 拒 `-0`。本刀 leftover 钉该整数为 ingest 信封必填键（sequential optional-as-required **一枚 NEW 键**）。`persist` 仍 extra。本刀独立可观察：003-J 合法十键对本刀非法。本刀合法十一键对 003-J 非法。缺 `expectedBoardRevision` 不得退回 003-J。缺 `boardRef` 必须 `PLAN_INVALID`，不得 wrapping 003-J leftover-pin boardRef。

## 1. 功能与目标

给 Plan ingest 一条同步 Domain：closed 十一键 → 抽出 003-J 十键，leftover 钉 `expectedBoardRevision` 整数界，冻结 003-J 成功值 + `expectedBoardRevision` 或稳定错误。不 persist，不算 digest。

### 1.1 leftover 钉

根闭集恰好十一键：`{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey, planHash, budget, boardRef, expectedBoardRevision }`。

LEGAL_K = LEGAL_J + `expectedBoardRevision:1`。LEGAL_J 取自 `FX-ITEM-09-044` `legal-min`。

- **必须**调用 `validatePlanIngestBoardRefV1`。只传 003-J 十键。003-J 错误原样返回。**禁止**把 `expectedBoardRevision` 放进喂给 003-J 的对象
- **禁止**整包喂 003-J。**禁止**独立 `{ expectedBoardRevision }`。**禁止**调用 `validatePlanIngestBudgetV1` / `prepareBoardAddNodesV1` / `prepareBoardSetGoalV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `expectedBoardRevision` leftover 钉整数：`Number.isInteger`、`Number.isSafeInteger`、拒 `-0`、`1..2147483647`。本刀本地检查。维界同 SetGoal `expectedRevision`
- extra including `persist` / `fingerprint` / `callback` / `execute` / `grant` / `path` → `PLAN_INVALID`
- 003-J 合法十键缺 `expectedBoardRevision` → 本刀 `PLAN_INVALID`
- 本刀合法十一键对 003-J 非法
- 缺 `boardRef` 不得 wrapping 003-J leftover-pin boardRef
- `0` / `-0` / 非整数 / 超上界 → `PLAN_INVALID`
- 不发明 `PLAN_INGEST_INVALID` / `PLAN_REVISION_INVALID` / `BOARD_REVISION_CONFLICT`
- **禁止** leftover 钉 persist / Date / digest tag
- **禁止** wrapping 003-J leftover-pin boardRef
- **禁止** wrapping 002 leftover-pin expectedRevision
- **禁止** dual-required。本刀只 NEW `expectedBoardRevision`
- **禁止** import `agent/**`

成功 `{ status:"ok", value:{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey, planHash, budget, boardRef, expectedBoardRevision } }`，前十键为 003-J frozen 成功值。成功值不得含 `persist`。

调用顺序：根十一键 → 抽出 003-J 十键 → `validatePlanIngestBoardRefV1` → leftover 钉 `expectedBoardRevision`。003-J 失败不得再验 revision。

### 1.2 非目标

persist；digest tag；抽出 003-I；独立 `{ expectedBoardRevision }` wrap；缺 expectedBoardRevision 退回 003-J；wrapping 003-J leftover-pin boardRef；wrapping 002 leftover-pin expectedRevision；003 整页。

## 2. 必要背景与系统边界

公共类型已写死 `IngestPlanCommand.expectedBoardRevision?: number`。SetGoal `expectedRevision` 已 leftover 钉 `1..2147483647` 拒 `-0`。本刀本地 leftover 钉，不调用 002 / 011-C 产品。003-J FORBIDDEN 含 `expectedBoardRevision`。架构 `classifyPath` 只认 `taskboard/core/domain/`。003-J 十键信封保持关闭。本刀不解 persist / digest / Date。不发 `BOARD_REVISION_CONFLICT`。

## 3. 架构位置与调用链

```text
validatePlanIngestRevisionV1(LEGAL_K)
→ 根十一键
→ extract 003-J 十键
→ validatePlanIngestBoardRefV1
→ expectedBoardRevision 1..2147483647 非 -0
→ freeze 003-J value + expectedBoardRevision
   或 PLAN_INVALID / 003-J 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-09 Domain。上游：003-J。下游：focused 测试。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003-J.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003-K.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
packages/sdk/src/taskboard/core/domain/plan-ingest-revision.ts
packages/sdk/src/taskboard/core/index.ts
packages/sdk/test/fixtures/item-09/plan-ingest-revision.v1.json
packages/sdk/test/item-09/p0/plan-ingest-revision.test.ts
```

禁止改 001-A～D / 002-A～N / 003-A～J / 011-A～B 产品函数体。禁止占用 `FX-ITEM-09-001`～`044`。禁止把 003 / 002 / 001 / 011 / 20-001 / 31-001 整页标 ready。数字字面不得下划线。禁止 import `session/domain` / `subagent/domain` / `agent/**`。

禁止键：`persist` / `fingerprint` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-09-050

**Surface：** `packages/sdk/src/taskboard/core/domain/plan-ingest-revision.ts#validatePlanIngestRevisionV1`。无 public export。

**输入 / 输出：** closed 十一键 → frozen 003-J 成功值 + `expectedBoardRevision`。`expectedBoardRevision` leftover 钉整数 `1..2147483647` 非 `-0`。不算 digest。

**稳定错误：** `PLAN_INVALID` 及 003-J 原样码。本切片不发 `PLAN_INGEST_INVALID` / `PLAN_REVISION_INVALID` / `BOARD_REVISION_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-09-045`。003-J 回归。不要冻 003 整页。

**版本：** `1`。persist / digest tag / wrapping 003-J leftover-pin boardRef / wrapping 002 leftover-pin expectedRevision / 独立 `{ expectedBoardRevision }` / 整包喂 003-J / 缺 expectedBoardRevision 退回 003-J / 标 003 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

### BEH-ITEM-09-034

Given 003-J 合法十键 + `expectedBoardRevision` 整数界，When `validatePlanIngestRevisionV1`，Then frozen 十一键。Given 缺 `expectedBoardRevision` 或 extra `persist`，Then `PLAN_INVALID`。Host command 增量=0。

## 7. 验收

`plan-ingest-revision.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-045",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 003-J 十键 + `expectedBoardRevision=1` → `ok` |
| `extra-persist` | 根含 `persist` → `PLAN_INVALID` |
| `missing-revision` | 无 `expectedBoardRevision`（003-J 十键）→ `PLAN_INVALID` |
| `missing-board` | 有 `expectedBoardRevision`、无 `boardRef` → `PLAN_INVALID` |
| `extra-root` | 根含 `fingerprint` → `PLAN_INVALID` |
| `extra-execute` | 根含 `execute` → `PLAN_INVALID` |
| `extra-path` | 根含 `path` → `PLAN_INVALID` |

另证：源码必须含 `validatePlanIngestBoardRefV1`。源码不得含 `validatePlanIngestBudgetV1` / `prepareBoardAddNodesV1` / `prepareBoardSetGoalV1` / `validateExactRef` / `PLAN_INGEST_INVALID` / `PLAN_REVISION_INVALID` / `BOARD_REVISION_CONFLICT` / `sha256Digest` / `new Date`。003-J 回归仍绿。003-J 合法十键对本刀非法。本刀合法十一键对 003-J 非法。LEGAL_I + `expectedBoardRevision` 缺 `boardRef` 为本刀 `PLAN_INVALID`（不得 wrapping 003-J leftover-pin boardRef）。`0` / `-0` / 超上界 在 focused TS 另证 `PLAN_INVALID`，不进 JSON。数字字面不得下划线。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/plan-ingest-revision.test.ts packages/sdk/test/item-09/p0/plan-ingest-board-ref.test.ts --maxWorkers=1 --fileParallelism=false
node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs
```

## 8. 失败与恢复

需要 leftover 钉 persist / leftover 钉 digest tag / wrapping 003-J leftover-pin boardRef / wrapping 002 leftover-pin expectedRevision / 调用 003-I / 002-D / 011-C 产品 / 独立 `{ expectedBoardRevision }` wrap / 缺 expectedBoardRevision 退回 003-J / 把 003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

003-J accepted → 冻结 CTR-ITEM-09-050 → 实现 Domain leftover-pin → 回归 focused 两遍 → implementation Blocker/P1=0 → `ready/done/accepted`。
