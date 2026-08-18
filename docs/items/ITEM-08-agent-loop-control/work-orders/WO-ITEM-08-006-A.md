# WO-ITEM-08-006-A Budget domain（reserve/commit/release，无 persist / loop）

> 本页是 ACT-ITEM-08-006 的 **006-A** 唯一开工入口。实现者只读本页、CTR-ITEM-08-011、已验收 `AgentBudget` 值对象，以及 Contract §4 `budget-v1`。不得从 006 整页 persist、004 loop、03-017 public 或 005 retry 补猜 ledger Store。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-006` 切片 `08-006-A` / `CTR-ITEM-08-011` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | 纯 Domain `transitionAgentBudgetV1`：reserve / commit / release。**不覆盖** persist、loop、03-017、ClockPort |
| 已完成前置 | `WO-ITEM-08-001` `done/accepted`（`AgentBudget` + `budgetReservable` fact）。`WO-ITEM-03-013-A` `done/accepted`（known/unknown cost 语义可脚本化，本页不 import 013 产品文件） |
| 直接后继 | [`WO-ITEM-08-006-B`](./WO-ITEM-08-006-B.md) 已冻 `ready/ready`。006 整页 / 004 / 03-017 仍 blocked。不得把 08-004 / 08-005 整页 / 10-002 / 12-005 / 13-004 标 ready |
| 迁移分类 | `全新实现` 账本 reducer；ceiling 只读既有 `budget.ts`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `AgentBudget` 值对象 / `budget-v1` 规则 | **closed** |
| `02` 006 persist / AtomicStore | **out of scope** |
| `03` 004 loop / Model / Tool dispatch | **out of scope** |
| `04` 03-017 public UsageBudget | **out of scope** |
| `05` ITEM-11 Tokenizer / 013 repository | **N/A**（facts 带整数或 unknown） |

**最终验收：`ACCEPT`。** focused 10/10；001 回归 50/50；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。004 / 006 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 persist / loop / 03-017。不得把 006 / 004 整页标 ready。unknown commit 成功且 `accounting=uncertain`；带金额的 unknown 为 `BUDGET_INVALID`。

## 1. 功能与目标

给 Agent Run 一条同步 Domain 账本：closed ledger + command + 脚本 usage → 下一 ledger 或稳定错误。调用方在 dispatch 前 `reserve`，在 known/estimated/unknown 结算时 `commit`，在确认未 dispatch 时 `release`。

用户结果：

- remaining ≥ slice 才能 reserve；否则 `BUDGET_EXHAUSTED`，ledger 不变。
- known commit 原子退回 `reservation − actual`；actual 不得为负，也不得把 remaining 抬过 ceiling。
- estimated commit 按 estimate 结算，`accounting=estimated`。
- unknown commit 吃满整笔 reservation、退款 0，`accounting=uncertain`（成功，不是硬错误）。
- 未 dispatch 的 `release` 整笔退回 remaining。
- `model-turn` 的 slice.iterations 必须为 `1`；`tool-call` 必须为 `0`。

### 1.1 非目标

`budget-ledger.ts` persist；AtomicStore / ClockPort；004 loop；03-017 public evaluate；改 `budget.ts` / 001/002/003/005-A 产品文件；public `runtime.agent`。

## 2. 必要背景与系统边界

`budget.ts` 只描述 ceiling。CTR-ITEM-08-005 / §4 已规定 reserve→commit/refund 规则。本刀把规则收成纯函数。03-017 是 Runtime/Session 预算，不是本页 owner。004 loop 只应消费本页结果，不得反向定义账本。

## 3. 架构位置与调用链

```text
transitionAgentBudgetV1({ ledger, command, facts })
→ decode closed ledger / command / facts
→ reserve | commit | release
→ frozen { ledger, accounting } 或稳定错误
```

无 I/O、无 Promise、无 `Date`。

### 3.1 只读 accepted source

`packages/sdk/src/agent/domain/budget.ts`（ceiling / bounds）。Contract §4。禁止改该文件。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-08-agent-loop-control/contract.md
docs/items/ITEM-08-agent-loop-control/behavior.md
docs/items/ITEM-08-agent-loop-control/README.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-006.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-006-A.md
packages/sdk/src/agent/domain/budget-accounting.ts
packages/sdk/test/fixtures/item-08/budget-accounting.v1.json
packages/sdk/test/item-08/p0/budget-accounting.test.ts
```

禁止改 `budget.ts`、001/002/003/005-A 产品文件、004/005/006 整页页首。

Ledger 闭集：`schemaVersion=1`、`ceiling`、`remaining`、`openReservations`。

Reservation 闭集：`id`、`kind`（`model-turn`|`tool-call`）、`slice`。

slice / remaining 键：`iterations`、`inputTokens`、`outputTokens`、`wallTimeMs`；可选 `costMicrounits`。全部为非负整数，禁止 `-0`。有 `costMicrounits` 当且仅当 ceiling 声明了 `maxCostMicrounits`。

command 闭集：

- `reserve`：`kind` + `reservationId` + `sliceKind` + `slice`
- `commit`：`kind` + `reservationId`
- `release`：`kind` + `reservationId`

facts 闭集：

- `reserve` / `release`：不得带 `usage`
- `commit`：必须带 `usage`
  - `known` / `estimated`：同 slice 形状的非负整数 actual/estimate，每维 ≤ 对应 reservation
  - `unknown`：只有 `status`，不得带金额字段

extra-key / 缺字段 / 非法 kind → `BUDGET_INVALID`。reserve 超出 remaining → `BUDGET_EXHAUSTED`，写 0。commit/release 找不到 id → `BUDGET_INVALID`。unknown 当 0 退款 → `BUDGET_INVALID`。

## 5. Contract

### CTR-ITEM-08-011

**Surface：** `packages/sdk/src/agent/domain/budget-accounting.ts#transitionAgentBudgetV1`。无 public export。

**输入 / 输出：** closed `{ ledger, command, facts }` → frozen `{ status:"ok", value:{ ledger, accounting } }` 或 `{ status:"error", code }`。`accounting` ∈ `settled | estimated | uncertain`。reserve/release 成功为 `settled`。

**稳定错误：** `BUDGET_INVALID`、`BUDGET_EXHAUSTED`。`BUDGET_ACCOUNTING_UNCERTAIN` 不是本切片硬错误码；unknown commit 走 `accounting=uncertain`。

**Mock / 消费方：** focused `FX-ITEM-08-010`。后继 006 persist / 004 loop。Memory ≠ Host。

**版本：** `1`。把 persist / loop / 03-017 / 006 整页放进本切片，或把 006/004 整页标 ready，均须 review。

## 6. 行为与边界

每命令结果唯一。N/A：Store、ClockPort、Provider、Tool、Host。无 `Date`。remaining 永远不超过 ceiling。同一 `reservationId` 不得重复 open。

## 7. 验收

`budget-accounting.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-08-010",contractVersion:1,cases:[...]}`。至少：reserve model-turn 成功、remaining 不足 `BUDGET_EXHAUSTED`、known commit 退回差额、unknown commit 吃满 reservation 且 `accounting=uncertain`、release 未 dispatch 整笔退回、extra-key、commit 缺 reservation。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/budget-accounting.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/run-transitions.test.ts
git diff --check -- packages/sdk/src/agent/domain/budget-accounting.ts packages/sdk/test/fixtures/item-08/budget-accounting.v1.json packages/sdk/test/item-08/p0/budget-accounting.test.ts
```

DoD：仅本切片；persist/loop/03-017=0；004/006 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 persist、loop、03-017，或把 004/006 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 004/006 整页页首。
