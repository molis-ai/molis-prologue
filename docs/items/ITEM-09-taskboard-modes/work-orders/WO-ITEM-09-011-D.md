# WO-ITEM-09-011-D clearGoal 信封 Domain（无 persist / 不包 011-C）

> 本页是 ACT-ITEM-09-011 的 **011-D** 唯一开工入口。实现者只读本页、CTR-ITEM-09-029、CTR-008、已验收 [`011-C`](./WO-ITEM-09-011-C.md)、002-A ExactRef / key 界。这是一份可独立观察的 **Domain** 切片：闭集 `ClearGoalCommand` → 冻结信封或 `GOAL_INVALID`。**不是** persist。**不是** fingerprint。**不是** 再包 `prepareBoardSetGoalV1`。**不是** 发明 `BOARD_REVISION_CONFLICT`。**不得把 011 / 002 / 001 整页标 ready。** 不得改 011-A～C / 002-A～K 产品函数体。不得占用 `FX-ITEM-09-001`～`027`。字母是 **`D`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-011` 切片 `09-011-D` / `CTR-ITEM-09-029` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 7/7 + 011-C 9/9；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `prepareBoardClearGoalV1`。合同 leftover 钉 `UpdateGoalCommand = SetGoalCommand`。**不覆盖** Store、011-C 再包、011 整页 |
| 已完成前置 | `WO-ITEM-09-011-C` `done/accepted`。本刀不调用 011-C |
| 直接后继 | leftover persist 仍开。011 整页仍 blocked |
| 迁移分类 | `适配复用` CTR-008 信封 − GoalSpec + 002-A ExactRef/key；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-008 clearGoal 信封（Board ref、expectedRevision、key；无 GoalSpec） | **closed**（本刀 leftover 钉） |
| `02` persist / journal / fingerprint / CAS | **out of scope** |
| `03` updateGoal 再包 011-C | **out of scope**（合同钉 `UpdateGoalCommand = SetGoalCommand`，Domain 复用 011-C） |
| `04` 011 / 002 / 001 整页 | **out of scope** |

本页关闭 011 leftover 的 **clearGoal 信封 Domain 半边**，并 leftover 钉 update 与 set 同形。不 persist。不把 011 标 ready。

## 1. 功能与目标

给 clearGoal 一条同步 Domain 信封校验：closed 三键 → 冻结预备或 `GOAL_INVALID`。不写 Store，不算 digest，不读 `Date`。不调用 011-C。

### 1.1 leftover 钉

```ts
interface ClearGoalCommand {
  boardRef: ExactRef<"task-board">;
  expectedRevision: number;
  idempotencyKey: string;
}
interface UpdateGoalCommand {
  boardRef: ExactRef<"task-board">;
  expectedRevision: number;
  idempotencyKey: string;
  goal: GoalSpec;
}
```

- `UpdateGoalCommand` 与 `SetGoalCommand` 同形。Domain 不另写函数，persist/CAS 才区分 set/update 身份。禁止 `prepareBoardUpdateGoalV1` 再包 011-C
- `boardRef`：三键 ExactRef，`kind="task-board"`（002-A leftover）
- `expectedRevision`：`1..2147483647` 非 `-0`
- `idempotencyKey`：UTF-8 `1..256`，无 NUL / unpaired surrogate
- extra / 缺键 / 根带 `goal` / `fingerprint` / 坏 ref / `expectedRevision=0` → `GOAL_INVALID`
- 不发 `DEPENDENCY_INVALID` / `BOARD_REVISION_CONFLICT` / `IDEMPOTENCY_CONFLICT` / `GOAL_CONSTRAINT_INVALID`
- 无 `Date`；不 import `session/**` / `host/` / `agent/**`
- **禁止**调用 `prepareBoardSetGoalV1` / `validateGoalOutcomeV1` / `sha256Digest` / `AtomicStore`

成功 `{ status:"ok", value:{ boardRef, expectedRevision, idempotencyKey } }`，递归 freeze。

### 1.2 非目标

persist；fingerprint；updateGoal 新函数；setGoal 再验；011 整页。

## 2. 必要背景与系统边界

CTR-008 写死 Goal control 吃 exact Board ref、expectedRevision、key。clear 不带 GoalSpec。A-40 禁止第二 Goal repository。架构 `classifyPath` 只认 `taskboard/domain/`。

## 3. 架构位置与调用链

```text
prepareBoardClearGoalV1({ boardRef, expectedRevision, idempotencyKey })
→ 根三键闭集
→ ExactRef + revision + key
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
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-011-D.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/taskboard/domain/clear-goal.ts
packages/sdk/test/fixtures/item-09/clear-goal.v1.json
packages/sdk/test/item-09/p0/clear-goal.test.ts
```

禁止改 011-A～C / 002-A～K 产品函数体。禁止占用 `FX-ITEM-09-001`～`027`。禁止把 011 / 002 / 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`execute` / `path` / `cursor` / `fingerprint` / `callback` / `grant` / `latest` / `owner` / `kind` / `goal` / `outcome` / `constraints`。

## 5. Contract

### CTR-ITEM-09-029

**Surface：** `packages/sdk/src/taskboard/domain/clear-goal.ts#prepareBoardClearGoalV1`。无 public export。

**输入 / 输出：** closed `{ boardRef, expectedRevision, idempotencyKey }` → frozen 信封。

**稳定错误：** `GOAL_INVALID`。不发 `GOAL_CONSTRAINT_INVALID` / `BOARD_REVISION_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-09-028`。011-C 回归。后继 persist。不要冻 011 整页。

**版本：** `1`。Store / fingerprint / 标 011 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`clear-goal.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-028",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-clear` | 合法三键 → `ok` |
| `extra-key` | 根 `fingerprint` → `GOAL_INVALID` |
| `goal-key` | 根带 `goal` → `GOAL_INVALID` |
| `empty-key` | `idempotencyKey=""` → `GOAL_INVALID` |
| `zero-revision` | `expectedRevision=0` → `GOAL_INVALID` |

另证：源码不含 `prepareBoardSetGoalV1` / `validateGoalOutcomeV1` / `sha256Digest` / `new Date` / `AtomicStore` / `from "../../session` / `BOARD_REVISION_CONFLICT`。011-C 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/clear-goal.test.ts packages/sdk/test/item-09/p0/set-goal.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/clear-goal.ts packages/sdk/test/item-09/p0/clear-goal.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/clear-goal.ts packages/sdk/test/fixtures/item-09/clear-goal.v1.json packages/sdk/test/item-09/p0/clear-goal.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；I/O=0；不 persist；不算 SHA；不调用 011-C
- [x] 合法三键 freeze；extra / goal 键 / 空 key / 零 revision 为 `GOAL_INVALID`
- [x] 不改 011-C 产品；011 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Store / 再包 011-C / 把 011 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。011 整页保持 blocked。
