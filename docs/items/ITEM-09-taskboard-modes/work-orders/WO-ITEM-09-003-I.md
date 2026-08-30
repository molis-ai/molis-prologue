# WO-ITEM-09-003-I Plan ingest budget 信封 Domain（抽出 003-H / AgentBudget 维界 / 无 persist）

> 本页是 ACT-ITEM-09-003 的 **003-I** 唯一开工入口。实现者只读本页、CTR-ITEM-09-047、公共类型 `IngestPlanCommand` 的 003-H 八键 + `budget`、已验收 [`003-H`](./WO-ITEM-09-003-H.md)、已验收 [`011-B`](./WO-ITEM-09-011-B.md) 的 AgentBudget 维界。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey, planHash, budget }` → **必须抽出** 003-H 八键。**不是** 003-H 再包一层 planHash。**不是** 独立 `{ budget }` wrap。**不是** 抽出 003-G。**不是** wrapping 003-H leftover-pin budget。**不是** wrapping 011-B leftover-pin budgetCeiling。**不是** leftover 钉 persist。**不是** leftover 钉 digest tag。**不是** ingest 整命令。**不是** classify 微 WO。**不得把 003 / 002 / 001 / 011 / 20-001 / 31-001 整页标 ready。** 不得改 001-A～D / 002-A～M / 003-A～H / 011-A～B 产品函数体。不得占用 `FX-ITEM-09-001`～`041`。字母是 **`I`**。路径 `WO-ITEM-09-003-I`。不得用 JOIN。不得用 J。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-003` 切片 `09-003-I` / `CTR-ITEM-09-047` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `validatePlanIngestBudgetV1`。**不覆盖** persist / digest tag / wrapping 003-H leftover-pin budget / wrapping 011-B leftover-pin budgetCeiling / 003 整页 |
| 已完成前置 | `WO-ITEM-09-003-H` `done/accepted`。本刀必须调用 003-H。不得把 `budget` 喂给 003-H。**禁止**调用 003-G / 003-F / 003-E / 011-B / 002-A / kernel `validateExactRef` / `agent/**` |
| 直接后继 | leftover ingest 003-I+boardRef 信封已由 [`WO-ITEM-09-003-J`](./WO-ITEM-09-003-J.md) 领取。extra `boardRef` 仍为本刀 extra。leftover expectedBoardRevision / persist / digest tag 仍开。003 整页仍 blocked。不得把 003 / 002 / 001 / 011 / 20-001 / 31-001 标 ready |
| 迁移分类 | `适配复用` 003-H 抽出纪律 + 011-B / AgentBudget 维界 leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 九键 003-H 八键 + `budget` AgentBudget leftover | **closed**（本刀 leftover 钉四必填维 + 可选 `maxCostMicrounits`；维界同 011-B） |
| `02` persist / digest tag | **out of scope** |
| `03` wrapping 003-H leftover-pin budget / wrapping 011-B leftover-pin budgetCeiling / 独立 `{ budget }` / 缺 budget 退回 003-H | **out of scope** |
| `04` 003 / 002 / 001 / 011 / 20-001 / 31-001 整页 | **out of scope** |

本页关闭 003 leftover 的 **Plan ingest 003-H+budget 信封 Domain** 半边。不把 003 标 ready。persist / digest tag 仍开。禁止独立 `{ budget }` wrap。禁止可选缺省退回 003-H（缺 `budget` 必须 `PLAN_INVALID`）。禁止发明 `PLAN_INGEST_INVALID` / `PLAN_BUDGET_INVALID` / `GOAL_BUDGET_INVALID`。禁止 leftover 钉 persist。禁止 leftover 钉 digest tag。禁止 leftover 钉 `boardRef`。禁止 wrapping 003-H leftover-pin budget。禁止 wrapping 011-B leftover-pin budgetCeiling。禁止 dual-required。禁止调用 003-G / 003-F / 003-E / 011-B / 002-A / kernel `validateExactRef`。禁止 import `agent/**`。禁止 `new Date`。禁止 `sha256Digest`。

003-H 已收口八键，把 `budget` 当 extra（FORBIDDEN 含 `budget`）。公共类型 `IngestPlanCommand.budget` 已写 `AgentBudget`；011-B 已 leftover 钉同维界。本刀 leftover 钉该对象为 ingest 信封必填键（sequential **一枚 NEW 键**）。`persist` 仍 extra。本刀独立可观察：003-H 合法八键对本刀非法。本刀合法九键对 003-H 非法。缺 `budget` 不得退回 003-H。缺 `planHash` 必须 `PLAN_INVALID`，不得 wrapping 003-H leftover-pin budget。003-G 合法七键对本刀非法。

## 1. 功能与目标

给 Plan ingest 一条同步 Domain：closed 九键 → 抽出 003-H 八键，leftover 钉 `budget` AgentBudget 维界，冻结 003-H 成功值 + `budget` 或稳定错误。不 persist，不算 digest。

### 1.1 leftover 钉

根闭集恰好九键：`{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey, planHash, budget }`。

LEGAL_I = LEGAL_H + `budget:{ maxIterations:1, maxInputTokens:1, maxOutputTokens:1, wallTimeMs:1000 }`。LEGAL_H 取自 `FX-ITEM-09-041` `legal-min`。

`budget` 闭集：必填 `maxIterations` / `maxInputTokens` / `maxOutputTokens` / `wallTimeMs`；可选 `maxCostMicrounits`。维界 leftover 钉自 011-B / AgentBudget：

- `maxIterations` `1..256`
- `maxInputTokens` `1..2000000`
- `maxOutputTokens` `1..2000000`
- `maxCostMicrounits` `0..9007199254740991`（出现才验）
- `wallTimeMs` `1000..86400000`

整数、finite、`Number.isSafeInteger`、拒 `-0`。

- **必须**调用 `validatePlanIngestHashV1`。只传 003-H 八键。003-H 错误原样返回。**禁止**把 `budget` 放进喂给 003-H 的对象
- **禁止**整包喂 003-H。**禁止**独立 `{ budget }`。**禁止**调用 `validatePlanIngestIdempotencyV1` / `validatePlanIngestPolicyV1` / `validateGoalClosedTypesV1` / `agentBudgetBounds` / `persistAgentBudgetV1` / `validateExactRef` / `sha256Digest` / `new Date`
- extra including `persist` / `boardRef` / `expectedBoardRevision` / `fingerprint` / `callback` / `execute` / `grant` / `path` → `PLAN_INVALID`
- 003-H 合法八键缺 `budget` → 本刀 `PLAN_INVALID`
- 本刀合法九键对 003-H 非法
- 缺 `planHash` 不得 wrapping 003-H leftover-pin budget
- budget extra / 缺必填维 / 越界 / `-0` / 非整数 → `PLAN_INVALID`
- 不发明 `PLAN_INGEST_INVALID` / `PLAN_BUDGET_INVALID` / `GOAL_BUDGET_INVALID`
- **禁止** leftover 钉 persist / Date / digest tag / boardRef
- **禁止** wrapping 003-H leftover-pin budget
- **禁止** wrapping 011-B leftover-pin budgetCeiling
- **禁止** dual-required。本刀只 NEW `budget`
- **禁止** import `agent/**`

成功 `{ status:"ok", value:{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey, planHash, budget } }`，前八键为 003-H frozen 成功值。成功值不得含 `persist`。

调用顺序：根九键 → 抽出 003-H 八键 → `validatePlanIngestHashV1` → leftover 钉 `budget`。003-H 失败不得再验 budget。

### 1.2 非目标

persist；digest tag；抽出 003-G；独立 `{ budget }` wrap；缺 budget 退回 003-H；wrapping 003-H leftover-pin budget；wrapping 011-B leftover-pin budgetCeiling；003 整页。

## 2. 必要背景与系统边界

公共类型已写死 `IngestPlanCommand.budget: AgentBudget`。011-B 已 leftover 钉同五维。本刀本地 leftover 钉，不调用 011-B 产品，不 import `agent/**`。003-H FORBIDDEN 含 `budget`。架构 `classifyPath` 只认 `taskboard/core/domain/`。003-H 八键信封保持关闭。本刀不解 persist / digest / Date。不发 `GOAL_BUDGET_INVALID`。

## 3. 架构位置与调用链

```text
validatePlanIngestBudgetV1(LEGAL_I)
→ 根九键
→ extract 003-H 八键
→ validatePlanIngestHashV1
→ budget AgentBudget 维界
→ freeze 003-H value + budget
   或 PLAN_INVALID / 003-H 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-09 Domain。上游：003-H。下游：focused 测试。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003-H.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003-I.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
packages/sdk/src/taskboard/core/domain/plan-ingest-budget.ts
packages/sdk/src/taskboard/core/index.ts
packages/sdk/test/fixtures/item-09/plan-ingest-budget.v1.json
packages/sdk/test/item-09/p0/plan-ingest-budget.test.ts
```

禁止改 001-A～D / 002-A～M / 003-A～H / 011-A～B 产品函数体。禁止占用 `FX-ITEM-09-001`～`041`。禁止把 003 / 002 / 001 / 011 / 20-001 / 31-001 整页标 ready。数字字面不得下划线。禁止 import `session/domain` / `subagent/domain` / `agent/**`。

禁止键：`persist` / `boardRef` / `expectedBoardRevision` / `fingerprint` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-09-047

**Surface：** `packages/sdk/src/taskboard/core/domain/plan-ingest-budget.ts#validatePlanIngestBudgetV1`。无 public export。

**输入 / 输出：** closed 九键 → frozen 003-H 成功值 + `budget`。`budget` leftover 钉 AgentBudget 四必填维 + 可选 `maxCostMicrounits`。维界同 011-B。

**稳定错误：** `PLAN_INVALID` 及 003-H 原样码。本切片不发 `PLAN_INGEST_INVALID` / `PLAN_BUDGET_INVALID` / `GOAL_BUDGET_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-09-042`。003-H 回归。不要冻 003 整页。

**版本：** `1`。persist / digest tag / wrapping 003-H leftover-pin budget / wrapping 011-B leftover-pin budgetCeiling / 独立 `{ budget }` / 整包喂 003-H / 缺 budget 退回 003-H / import `agent/**` / 标 003 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

### BEH-ITEM-09-031

Given 003-H 合法八键 + `budget` AgentBudget 维界，When `validatePlanIngestBudgetV1`，Then frozen 九键。Given 缺 `budget` 或 extra `persist`，Then `PLAN_INVALID`。Host command 增量=0。

## 7. 验收

`plan-ingest-budget.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-042",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 003-H 八键 + 四必填维 budget → `ok` |
| `extra-persist` | 根含 `persist` → `PLAN_INVALID` |
| `missing-budget` | 无 `budget`（003-H 八键）→ `PLAN_INVALID` |
| `missing-hash` | 有 `budget`、无 `planHash` → `PLAN_INVALID` |
| `extra-root` | 根含 `fingerprint` → `PLAN_INVALID` |
| `extra-execute` | 根含 `execute` → `PLAN_INVALID` |
| `extra-path` | 根含 `path` → `PLAN_INVALID` |

另证：源码必须含 `validatePlanIngestHashV1`。源码不得含 `validatePlanIngestIdempotencyV1` / `validatePlanIngestPolicyV1` / `validateGoalClosedTypesV1` / `agentBudgetBounds` / `persistAgentBudgetV1` / `validateExactRef` / `PLAN_INGEST_INVALID` / `PLAN_BUDGET_INVALID` / `GOAL_BUDGET_INVALID` / `sha256Digest` / `new Date` / `from "../../agent`。003-H 回归仍绿。003-H 合法八键对本刀非法。本刀合法九键对 003-H 非法。LEGAL_G + `budget` 缺 `planHash` 为本刀 `PLAN_INVALID`（不得 wrapping 003-H leftover-pin budget）。越界 / `-0` / 缺必填维 / 可选 cost 合法 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/plan-ingest-budget.test.ts packages/sdk/test/item-09/p0/plan-ingest-hash.test.ts --maxWorkers=1 --fileParallelism=false
node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs
```

## 8. 失败与恢复

需要 leftover 钉 persist / leftover 钉 digest tag / wrapping 003-H leftover-pin budget / wrapping 011-B leftover-pin budgetCeiling / 调用 003-G / 011-B 产品 / 独立 `{ budget }` wrap / 缺 budget 退回 003-H / import `agent/**` / 把 003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

003-H accepted → 冻结 CTR-ITEM-09-047 → 实现 Domain leftover-pin → 回归 focused 两遍 → implementation Blocker/P1=0 → `ready/done/accepted`。
