# WO-ITEM-08-006-B Budget ledger persist（reserve/commit/release CAS，无 loop）

> 本页是 ACT-ITEM-08-006 的 **006-B** 唯一开工入口。实现者只读本页、CTR-ITEM-08-016、已验收 001 / 002 / 006-A。不得从 006 整页 loop、03-017、004 或 005 retry 补猜 execute。不得把 08-004 / 08-006 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-006` 切片 `08-006-B` / `CTR-ITEM-08-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Application `persistAgentBudgetV1`：第二 Atomic kind 的 reserve/commit/release CAS。**不覆盖** loop、03-017、ClockPort、改 002 codec |
| 已完成前置 | `WO-ITEM-08-001` / `002` / `006-A` `done/accepted`。本刀只读 002 codec 与 006-A reducer，不改它们 |
| 直接后继 | [`WO-ITEM-08-006-C`](./WO-ITEM-08-006-C.md)。006 整页 / 004 / 03-017 仍 blocked。不得把 08-004 / 08-005 整页 / 08-006 整页标 ready |
| 迁移分类 | `借鉴` 005-A persist + 006-A reducer；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001 ceiling / 002 store 姿势 / 006-A reducer | **closed** |
| `02` 004 loop / Model / Tool | **out of scope** |
| `03` 03-017 public UsageBudget | **out of scope** |
| `04` 006 / 004 整页 | **out of scope** |

**最终验收。** focused 14/14；006-A 回归 10/10；002 回归 16/16；`git diff --check` 0；`ARCHITECTURE_VALID`。004 / 006 整页仍 `incomplete/blocked`。主 Session 复核 Blocker/P1 未跑。

**已完成。** 不得实现 loop / 03-017 / Host / digest。不得把 006 / 004 整页标 ready。unknown commit 成功且 `accounting=uncertain`；exhausted / extra-key / 无 Run 行 / 无行却无 `initialLedger` / 有行还带 `initialLedger` 写 0。

## 1. 功能与目标

给 Agent Run 一条 durable 账本：同一 `runRef` 至多一行 `kind="agent-budget"`。调用方 reserve/commit/release 走 006-A，结果 CAS 回去。不改 Run envelope。

- extra-key / 缺字段 / 无 Run 行 / 无行却无 `initialLedger` / 有行还带 `initialLedger`：`BUDGET_INVALID`，写 0
- remaining 不足：`BUDGET_EXHAUSTED`，ledger 不写
- 同 `idempotencyKey` + 同 command 闭集：replay，写 0
- 同 key 异 command：`IDEMPOTENCY_CONFLICT`
- budget 行 CAS loser 且非 replay：`RUN_REVISION_CONFLICT`
- unknown commit 成功且 `accounting=uncertain`，不发硬错误
- 无 `Date`、无 ClockPort、无 Host。不发明 digest。CAS fingerprint 只走已有 `computeAtomicCommitFingerprint`

### 1.1 非目标

004 loop；03-017；改 `budget.ts` / `budget-accounting.ts` / `start-agent.ts`；把 `budgetReceiptRef` 写进 Run；public `runtime.agent`。

## 2. 必要背景与系统边界

ITEM-08 独占 `packages/sdk/src/agent/**` 与 `packages/sdk/test/item-08/**`。001 Run 闭集禁止 `budgetReceiptRef`。002 envelope 只允许 `{schemaVersion, run}`。本刀新 kind=`agent-budget`，id=`runRef.id`，`codecId="agent-budget-v1"`。只证明 Run 行存在，不读 Run state。

## 3. 架构位置与调用链

```text
persistAgentBudgetV1({ store, owner, runRef, command, facts, idempotencyKey, initialLedger? })
→ store.get(kind="agent-run") 确认 Run 行存在（不写 Run）
→ get kind="agent-budget" / id=runRef.id / codecId="agent-budget-v1"
→ 无行：必须带 initialLedger（006-A 形状，openReservations=[]）
→ 有行：禁止再带 initialLedger
→ 同 key + 同 command → replay
→ transitionAgentBudgetV1({ ledger, command, facts })
→ CAS 同 codec
```

Store envelope 闭集：`{ schemaVersion: 1, runRef, ledger, lastCommand: { idempotencyKey, command, accounting } }`。`accounting` 必须随 lastCommand 落盘，同 key replay 才能原样交出 `settled|estimated|uncertain`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-08-agent-loop-control/contract.md
docs/items/ITEM-08-agent-loop-control/behavior.md
docs/items/ITEM-08-agent-loop-control/README.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-006.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-006-B.md
packages/sdk/src/agent/application/budget-ledger.ts
packages/sdk/test/fixtures/item-08/budget-ledger.v1.json
packages/sdk/test/item-08/p0/budget-ledger.test.ts
```

禁止改 `budget.ts` / `budget-accounting.ts` / `start-agent.ts` / 001–005-A 产品文件。禁止把 006 / 004 整页标 ready。数字字面不得下划线。fixture `FX-ITEM-08-003`。

## 5. Contract

### CTR-ITEM-08-016

**Surface：** `packages/sdk/src/agent/application/budget-ledger.ts#persistAgentBudgetV1`。无 public export。

**输入 / 输出：** store + owner + runRef + command + facts + key + 可选 initialLedger → `{ ledger, accounting, runRef, storeRevision }`。

**稳定错误：** `BUDGET_INVALID`、`BUDGET_EXHAUSTED`、`IDEMPOTENCY_CONFLICT`、`RUN_REVISION_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-08-003`。后继 004 loop。不要冻 006 / 004 整页。

**版本：** `1`。改 002 codec / 把 `budgetReceiptRef` 写进 Run / 006 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不写 Run。无 `Date`。

## 7. 验收

fixture root `{schemaVersion:1,fixtureId:"FX-ITEM-08-003",contractVersion:1,cases:[...]}`。至少：缺行+`initialLedger`+reserve 成功；remaining 不足 `BUDGET_EXHAUSTED` 且写 0；known commit 退差额；unknown commit 吃满且 `accounting=uncertain`；release 整笔退回；同 key replay；同 key 异 command 冲突；缺 Run 行 `BUDGET_INVALID`；extra-key；有行再带 `initialLedger` 非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/budget-ledger.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/budget-accounting.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/start-agent.test.ts
git diff --check -- packages/sdk/src/agent/application/budget-ledger.ts packages/sdk/test/fixtures/item-08/budget-ledger.v1.json packages/sdk/test/item-08/p0/budget-ledger.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：只交 persist；loop / 03-017 / Host / digest = 0；006 / 004 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

exhausted / extra-key 不写。不自动 loop。

## 9. 开工顺序

页首已 `ready / done`。006 / 004 整页保持 blocked。
