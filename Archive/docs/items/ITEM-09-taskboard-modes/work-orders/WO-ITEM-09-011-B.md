# WO-ITEM-09-011-B Goal 闭集类型 Domain（constraint / verification / budgetCeiling）

> 本页是 ACT-ITEM-09-011 的 **011-B** 唯一开工入口。实现者只读本页、CTR-ITEM-09-027、已验收 [`011-A`](./WO-ITEM-09-011-A.md)、CTR-008 `GOAL_CONSTRAINT_INVALID` / `GOAL_BUDGET_INVALID` / `GOAL_INVALID`、CTR-009 `algorithm: "goal-v1"`、002-A 摘要界、IngestPlan `AgentBudget` 维界。这是一份可独立观察的 **Domain** 切片：leftover 钉剩余 Goal 闭集类型 → 冻结或稳定错误。**不是** persist。**不是** fingerprint。**不是** setGoal 整命令。**不是** 011-A 再包一层。**不是** classify 微 WO。**不得把 011 / 002 / 001 整页标 ready。** 不得改 011-A / 002-A～K / 003-A / 001-D 产品函数体。不得占用 `FX-ITEM-09-001`～`025`。字母是 **`B`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-011` 切片 `09-011-B` / `CTR-ITEM-09-027` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 10/10 + 011-A 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateGoalClosedTypesV1`。**不覆盖** outcome、Store、setGoal、011 整页 |
| 已完成前置 | `WO-ITEM-09-011-A` `done/accepted`。本刀不调用 011-A |
| 直接后继 | leftover persist / setGoal 仍开。011 整页仍 blocked |
| 迁移分类 | `适配复用` A-40/R118 三要素 + CTR-008/009 已有码 + 002-A 摘要界 + AgentBudget 维界；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` GoalConstraint / GoalVerificationSpec / GoalBudgetCeiling 字段、界、错误映射 | **closed**（本刀 leftover 钉） |
| `02` persist / journal / fingerprint | **out of scope** |
| `03` setGoal 整命令 / 011-A outcome | **out of scope** |
| `04` 011 / 002 / 001 整页 | **out of scope** |

本页关闭 011 leftover 的 **剩余 Goal 闭集类型 Domain 半边**。不 persist。不把 011 标 ready。

## 1. 功能与目标

给 setGoal 一条同步 Domain 校验：closed `{ constraints, verification, budgetCeiling? }` → 冻结剩余 Goal 类型或稳定错误。不写 Store，不算 digest，不读 `Date`。不调用 011-A。

### 1.1 leftover 钉（本刀唯一事实）

`GoalConstraint`：

```ts
interface GoalConstraint { summary: string }
```

- `summary`：BEH-012 有界摘要 / BEH-017 constraint 正文。UTF-8 `1..1024`，无 NUL / unpaired surrogate（002-A leftover）
- `constraints`：dense `Array.prototype`，`0..32`（Board leftover，与 resultRefs / nodes 同墙上界）。空数组合法
- 成员闭集恰好一键 `summary`。不发明 unique / kind / required / ref

`GoalVerificationSpec`：

```ts
interface GoalVerificationSpec { algorithm: "goal-v1" }
```

- `algorithm` 只允许 CTR-009 leftover 字面 `goal-v1`
- 不发明 required-node 列表、verifier ref、receipt

`GoalBudgetCeiling`（可选）：

```ts
interface GoalBudgetCeiling {
  maxIterations: number;       // 1..256
  maxInputTokens: number;      // 1..2000000
  maxOutputTokens: number;     // 1..2000000
  maxCostMicrounits?: number;  // 0..9007199254740991；拒 -0
  wallTimeMs: number;          // 1000..86400000
}
```

- 维界 leftover 钉自同 Item `IngestPlanCommand.budget` / ITEM-07 `AgentBudget`
- 不 import `agent/**`。不调 017 ledger。不算 SHA

### 1.2 错误映射

- 根 extra-key / accessor / 非 `Object.prototype` / 带 `outcome` → `GOAL_INVALID`
- 缺 / 坏 `constraints`（非 dense、length>32、空 summary、NUL、成员 extra）→ `GOAL_CONSTRAINT_INVALID`
- 缺 / 坏 `verification`（未知 algorithm、extra、非闭集）→ `GOAL_INVALID`
- 出现且坏 `budgetCeiling`（缺必填维、越界、`-0`、extra）→ `GOAL_BUDGET_INVALID`
- 不发明 `GOAL_VERIFICATION_SPEC_INVALID`。不发 `GOAL_VERIFICATION_FAILED` / `GOAL_BUDGET_EXHAUSTED` / `DEPENDENCY_INVALID`
- 优先级：根形状 → constraints → verification → budgetCeiling
- 无 `Date`；不 import `session/**` / `host/` / `agent/**`
- **禁止**调用 `validateGoalOutcomeV1` / `sha256Digest` / `AtomicStore`

成功 `{ status:"ok", value:{ constraints, verification, budgetCeiling? } }`，递归 freeze。

### 1.3 非目标

outcome；setGoal 整命令；persist；011 整页；017 ledger。

## 2. 必要背景与系统边界

A-40 / R118 写死 Goal 三要素 `outcome/constraints/verification`。011-A 已关 outcome。CTR-008 已命名 `GOAL_CONSTRAINT_INVALID` / `GOAL_BUDGET_INVALID`。CTR-009 已命名 `goal-v1`。预算维界已在同 Item ingest leftover。本刀只钉剩余类型，不建第二 repository。架构 `classifyPath` 只认 `taskboard/domain/`。

## 3. 架构位置与调用链

```text
validateGoalClosedTypesV1({ constraints, verification, budgetCeiling? })
→ 根闭集
→ constraints 0..32 × { summary }
→ verification { algorithm: "goal-v1" }
→ 可选 budgetCeiling 五维
→ freeze 或 GOAL_*
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-011.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-011-B.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/taskboard/domain/goal-closed-types.ts
packages/sdk/test/fixtures/item-09/goal-closed-types.v1.json
packages/sdk/test/item-09/p0/goal-closed-types.test.ts
```

禁止改 011-A / 002-A～K / 003-A / 001-D 产品函数体。禁止占用 `FX-ITEM-09-001`～`025`。禁止把 011 / 002 / 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`execute` / `path` / `cursor` / `fingerprint` / `callback` / `grant` / `outcome` / `latest` / `owner`。

## 5. Contract

### CTR-ITEM-09-027

**Surface：** `packages/sdk/src/taskboard/domain/goal-closed-types.ts#validateGoalClosedTypesV1`。无 public export。

**输入 / 输出：** closed `{ constraints, verification, budgetCeiling? }` → frozen 同形。

**稳定错误：** `GOAL_CONSTRAINT_INVALID`、`GOAL_INVALID`、`GOAL_BUDGET_INVALID`。不发 `GOAL_VERIFICATION_FAILED` / `GOAL_BUDGET_EXHAUSTED`。

**Mock / 消费方：** focused `FX-ITEM-09-026`。011-A 回归。后继 011 setGoal。不要冻 011 整页。

**版本：** `1`。Store / outcome 并入 / 标 011 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。BEH-017：错误不带 constraint 正文。

## 7. 验收

`goal-closed-types.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-026",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-min` | 空 constraints + `goal-v1` → `ok` |
| `extra-key` | 根 extra / `outcome` → `GOAL_INVALID` |
| `empty-summary` | `summary=""` → `GOAL_CONSTRAINT_INVALID` |
| `unknown-algorithm` | `algorithm="goal-v2"` → `GOAL_INVALID` |
| `budget-zero-iterations` | 带 ceiling 且 `maxIterations=0` → `GOAL_BUDGET_INVALID` |
| `too-many-constraints` | `length=33` → `GOAL_CONSTRAINT_INVALID` |

另证：`summary` 含 NUL 在 focused 测为 `GOAL_CONSTRAINT_INVALID`；源码不含 `validateGoalOutcomeV1` / `sha256Digest` / `new Date` / `AtomicStore` / `from "../../session` / `from "../../host` / `from "../../agent`。011-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/goal-closed-types.test.ts packages/sdk/test/item-09/p0/goal-outcome.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/goal-closed-types.ts packages/sdk/test/item-09/p0/goal-closed-types.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/goal-closed-types.ts packages/sdk/test/fixtures/item-09/goal-closed-types.v1.json packages/sdk/test/item-09/p0/goal-closed-types.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；I/O=0；不 persist；不算 SHA；不调用 011-A
- [x] leftover 钉三类型；合法空 constraints + `goal-v1` freeze；映射上表错误码
- [x] 不改 011-A 产品；011 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Store / 发明 verification 字段 / 把 011 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。011 整页保持 blocked。
