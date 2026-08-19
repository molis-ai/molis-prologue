# WO-ITEM-09-011-A Goal outcome Domain（闭集，无 persist / constraint 发明）

> 本页是 ACT-ITEM-09-011 的 **011-A** 唯一开工入口。实现者只读本页、CTR-ITEM-09-026、合同 `GoalSpec.outcome`、CTR-008 `GOAL_INVALID`、已验收 [`002-A`](./WO-ITEM-09-002-A.md) 摘要界。这是一份可独立观察的 **Domain** 切片：闭集 `{ outcome }` → 冻结有界 outcome 或 `GOAL_INVALID`。**不是** persist。**不是** fingerprint。**不是** GoalConstraint / verification / budgetCeiling 发明。**不是** classify 微 WO。**不得把 011 / 002 / 001 整页标 ready。** 不得改 002-A～K / 003-A / 001-D 产品函数体。不得占用 `FX-ITEM-09-001`～`024`。字母是 **`A`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-011` 切片 `09-011-A` / `CTR-ITEM-09-026` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 8/8 + 002-K 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateGoalOutcomeV1`。**不覆盖** constraints / verification / budgetCeiling、Store、011 整页 |
| 已完成前置 | `WO-ITEM-09-002-K` `done/accepted`。本刀不调用 002-K / 002-A |
| 直接后继 | leftover GoalConstraint / verification / persist 仍开。011 整页仍 blocked |
| 迁移分类 | `适配复用` A-40 `outcome` + CTR-008 `GOAL_INVALID` + 002-A 摘要界；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` A-40 / GoalSpec `outcome` + `GOAL_INVALID` | **closed** |
| `02` persist / journal / fingerprint | **out of scope** |
| `03` GoalConstraint / GoalVerificationSpec / GoalBudgetCeiling 字段 | **out of scope**（类型未 leftover 钉） |
| `04` 011 / 002 / 001 整页 | **out of scope** |

本页关闭 011 leftover 的 **outcome 有界摘要 Domain 半边**。不发明 constraint 结构。不把 011 标 ready。

## 1. 功能与目标

给 setGoal 一条同步 Domain 校验：closed `{ outcome }` → 冻结 outcome 或稳定错误。不写 Store，不算 digest，不读 `Date`。

- 根闭集恰好一键：`outcome`
- `outcome`：非空 string，UTF-8 `1..1024`，无 NUL / unpaired surrogate（002-A leftover「有界摘要」；BEH-017 禁止错误里带正文）
- extra-key / accessor / 非 `Object.prototype` / 空 / NUL / 越界 → `GOAL_INVALID`
- 不发明 `GOAL_OUTCOME_INVALID`。不发 `GOAL_CONSTRAINT_INVALID` / `GOAL_BUDGET_INVALID` / `DEPENDENCY_INVALID`
- 无 `Date`；不 import `session/**` / `host/` / `agent/**`
- **禁止**调用 `validateBoardNodeStatesFilterV1` / `sha256Digest` / `AtomicStore`

成功 `{ status:"ok", value:{ outcome } }`，递归 freeze。

### 1.1 非目标

constraints / verification / budgetCeiling 字段发明；setGoal 整命令；persist；011 整页。

## 2. 必要背景与系统边界

A-40 / architecture 写死 Goal 是 `outcome/constraints/verification`，不建第二 repository。`constraints` / `verification` / `budgetCeiling` 类型仍未 leftover 钉，本刀只关已命名的 `outcome` 有界摘要。错误用已有 `GOAL_INVALID`。架构 `classifyPath` 只认 `taskboard/domain/`。

## 3. 架构位置与调用链

```text
validateGoalOutcomeV1({ outcome })
→ 根闭集一键
→ UTF-8 1..1024
→ freeze 或 GOAL_INVALID
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-011.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-011-A.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/taskboard/domain/goal-outcome.ts
packages/sdk/test/fixtures/item-09/goal-outcome.v1.json
packages/sdk/test/item-09/p0/goal-outcome.test.ts
```

禁止改 002-A～K / 003-A / 001-D 产品函数体。禁止占用 `FX-ITEM-09-001`～`024`。禁止把 011 / 002 / 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`execute` / `path` / `cursor` / `fingerprint` / `callback` / `grant` / `constraints` / `verification` / `budgetCeiling` / `latest` / `owner`。

## 5. Contract

### CTR-ITEM-09-026

**Surface：** `packages/sdk/src/taskboard/domain/goal-outcome.ts#validateGoalOutcomeV1`。无 public export。

**输入 / 输出：** closed `{ outcome }` → frozen `{ outcome }`。

**稳定错误：** `GOAL_INVALID`。不发 `GOAL_CONSTRAINT_INVALID` / `GOAL_BUDGET_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-09-025`。002-K 回归。后继 011 setGoal。不要冻 011 整页。

**版本：** `1`。Store / constraint 发明 / 标 011 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`goal-outcome.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-025",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-min` | `outcome="Ship"` → `ok` |
| `extra-key` | 根 extra → `GOAL_INVALID` |
| `empty-outcome` | `outcome=""` → `GOAL_INVALID` |
| `missing-outcome` | `{}` → `GOAL_INVALID` |
| `constraints-key` | 根带 `constraints` → `GOAL_INVALID` |

另证：`outcome` 含 NUL 在 focused 测为非法；源码不含 `sha256Digest` / `new Date` / `AtomicStore` / `from "../../session` / `from "../../host`。002-K 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/goal-outcome.test.ts packages/sdk/test/item-09/p0/node-states-filter.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/goal-outcome.ts packages/sdk/test/item-09/p0/goal-outcome.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/goal-outcome.ts packages/sdk/test/fixtures/item-09/goal-outcome.v1.json packages/sdk/test/item-09/p0/goal-outcome.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；I/O=0；不 persist；不算 SHA；不发明 constraint 结构
- [x] 合法 outcome → freeze；extra / 空 / 缺键 / constraints 键 为 `GOAL_INVALID`
- [x] 不改 002-K / 002-A 产品；011 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Store / 发明 GoalConstraint 字段，或把 011 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。011 整页保持 blocked。
