# WO-ITEM-09-011-C setGoal 信封 Domain（无 persist / fingerprint）

> 本页是 ACT-ITEM-09-011 的 **011-C** 唯一开工入口。实现者只读本页、CTR-ITEM-09-028、CTR-008、已验收 [`011-A`](./WO-ITEM-09-011-A.md) / [`011-B`](./WO-ITEM-09-011-B.md)、002-A ExactRef / 摘要界。这是一份可独立观察的 **Domain** 切片：闭集 `SetGoalCommand` → 冻结信封或 `GOAL_*`。**必须调用** 011-A 与 011-B。**不是** persist。**不是** fingerprint。**不是** Board CAS。**不是** 发明 `BOARD_REVISION_CONFLICT` 半边。**不得把 011 / 002 / 001 整页标 ready。** 不得改 011-A / 011-B / 002-A～K 产品函数体。不得占用 `FX-ITEM-09-001`～`026`。字母是 **`C`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-011` 切片 `09-011-C` / `CTR-ITEM-09-028` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 9/9 + 011-B 10/10；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `prepareBoardSetGoalV1`。**不覆盖** Store、fingerprint、update/clear、011 整页 |
| 已完成前置 | `WO-ITEM-09-011-B` `done/accepted`。必须调用 011-A / 011-B |
| 直接后继 | leftover persist / updateGoal / clearGoal 仍开。011 整页仍 blocked |
| 迁移分类 | `适配复用` CTR-008 信封 + 011-A/B + 002-A ExactRef/idempotencyKey；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-008 SetGoal 信封字段（Board ref、GoalSpec、expectedRevision、key） | **closed**（本刀 leftover 钉） |
| `02` persist / journal / fingerprint / CAS | **out of scope** |
| `03` `BOARD_REVISION_CONFLICT` / `IDEMPOTENCY_CONFLICT` | **out of scope**（要 Store） |
| `04` 011 / 002 / 001 整页 | **out of scope** |

本页关闭 011 leftover 的 **setGoal 信封 Domain 半边**。不 persist。不把 011 标 ready。

## 1. 功能与目标

给 setGoal 一条同步 Domain 信封校验：closed `SetGoalCommand` → 冻结预备或稳定 `GOAL_*`。不写 Store，不算 digest，不读 `Date`。

### 1.1 leftover 钉

```ts
interface SetGoalCommand {
  boardRef: ExactRef<"task-board">;
  expectedRevision: number;
  idempotencyKey: string;
  goal: GoalSpec;
}
```

- `boardRef`：三键 ExactRef，`kind="task-board"`，id UTF-8 `1..256` 且 `ID_PATTERN`，revision `1..2147483647` 非 `-0`（002-A leftover）
- `expectedRevision`：同 revision 界
- `idempotencyKey`：UTF-8 `1..256`，无 NUL / unpaired surrogate
- `goal`：闭集 `GoalSpec`（`outcome` + `constraints` + `verification` + 可选 `budgetCeiling`）
- **必须** `validateGoalOutcomeV1({ outcome })`，再 `validateGoalClosedTypesV1({ constraints, verification, budgetCeiling? })`。禁止复制 011-A/B 函数体
- 信封 extra / 缺键 / 坏 ref / 坏 key / `goal` 非闭集 / 根带 `fingerprint` → `GOAL_INVALID`
- 011-A / 011-B 错误原样返回（`GOAL_INVALID` / `GOAL_CONSTRAINT_INVALID` / `GOAL_BUDGET_INVALID`）
- 不发 `DEPENDENCY_INVALID` / `BOARD_REVISION_CONFLICT` / `IDEMPOTENCY_CONFLICT`
- 无 `Date`；不 import `session/**` / `host/` / `agent/**`
- **禁止** `sha256Digest` / `AtomicStore` / fingerprint tag

成功 `{ status:"ok", value:{ boardRef, expectedRevision, idempotencyKey, goal } }`，递归 freeze。`goal` 用 011-A/B 冻结值装配，不另算 digest。

优先级：根信封 → 011-A outcome → 011-B 闭集。

### 1.2 非目标

persist；fingerprint；updateGoal / clearGoal；CAS；011 整页。

## 2. 必要背景与系统边界

CTR-008 写死 setGoal 吃 exact Board ref、GoalSpec、expectedRevision、key。011-A/B 已关 GoalSpec 成员。本刀只组信封，不建第二 repository，不写 AtomicStore。架构 `classifyPath` 只认 `taskboard/domain/`。

## 3. 架构位置与调用链

```text
prepareBoardSetGoalV1({ boardRef, expectedRevision, idempotencyKey, goal })
→ 根四键闭集
→ ExactRef + revision + key
→ validateGoalOutcomeV1({ outcome })
→ validateGoalClosedTypesV1({ constraints, verification, budgetCeiling? })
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
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-011-C.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/taskboard/domain/set-goal.ts
packages/sdk/test/fixtures/item-09/set-goal.v1.json
packages/sdk/test/item-09/p0/set-goal.test.ts
```

禁止改 011-A / 011-B / 002-A～K 产品函数体。禁止占用 `FX-ITEM-09-001`～`026`。禁止把 011 / 002 / 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`execute` / `path` / `cursor` / `fingerprint` / `callback` / `grant` / `latest` / `owner` / `kind`。

## 5. Contract

### CTR-ITEM-09-028

**Surface：** `packages/sdk/src/taskboard/domain/set-goal.ts#prepareBoardSetGoalV1`。无 public export。

**输入 / 输出：** closed `SetGoalCommand` → frozen 信封。

**稳定错误：** `GOAL_INVALID`、`GOAL_CONSTRAINT_INVALID`、`GOAL_BUDGET_INVALID`。不发 `BOARD_REVISION_CONFLICT` / `IDEMPOTENCY_CONFLICT` / `DEPENDENCY_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-09-027`。011-B 回归。后继 persist。不要冻 011 整页。

**版本：** `1`。Store / fingerprint / 标 011 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。BEH-017：错误不带 outcome/constraint 正文。

## 7. 验收

`set-goal.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-027",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-min` | 合法四键 + 空 constraints + `goal-v1` → `ok` |
| `extra-key` | 根 `fingerprint` → `GOAL_INVALID` |
| `empty-outcome` | `outcome=""` → `GOAL_INVALID` |
| `unknown-algorithm` | `algorithm="goal-v2"` → `GOAL_INVALID` |
| `budget-zero-iterations` | ceiling `maxIterations=0` → `GOAL_BUDGET_INVALID` |
| `empty-summary` | `summary=""` → `GOAL_CONSTRAINT_INVALID` |

另证：源码必须 import 并调用 `validateGoalOutcomeV1` 与 `validateGoalClosedTypesV1`；`expectedRevision=0` 为 `GOAL_INVALID`；源码不含 `sha256Digest` / `new Date` / `AtomicStore` / `from "../../session` / `from "../../host` / `BOARD_REVISION_CONFLICT`。011-B 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/set-goal.test.ts packages/sdk/test/item-09/p0/goal-closed-types.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/set-goal.ts packages/sdk/test/item-09/p0/set-goal.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/set-goal.ts packages/sdk/test/fixtures/item-09/set-goal.v1.json packages/sdk/test/item-09/p0/set-goal.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；I/O=0；不 persist；不算 SHA；必须调用 011-A/B
- [x] 合法信封 freeze；extra / 空 outcome / 坏 algorithm / 坏 budget / 空 summary 映射上表
- [x] 不改 011-A/B 产品；011 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Store / fingerprint / 把 011 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。011 整页保持 blocked。
