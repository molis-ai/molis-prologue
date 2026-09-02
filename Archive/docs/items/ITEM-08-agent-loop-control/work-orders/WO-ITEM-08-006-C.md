# WO-ITEM-08-006-C Budget get by exact run ref

> 本页是 ACT-ITEM-08-006 的 **006-C** 唯一开工入口。实现者只读本页、CTR-ITEM-08-020、已验收 006-B。这是一份可独立观察的组合切片：按 exact `runRef` 从 AtomicStore 读回 006-B ledger。**不得把 08-006 / 08-004 整页标 ready。** 不得 list、不得 loop、不得改 006-A / 006-B 产品。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-006` 切片 `08-006-C` / `CTR-ITEM-08-020` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Application `getAgentBudgetV1`：exact runRef → ledger。**不覆盖** loop、list、006 整页 |
| 已完成前置 | `WO-ITEM-08-006-B` `done/accepted` |
| 直接后继 | 006 / 004 整页仍 blocked。不得把 08-004 / 03-017 标 ready |
| 迁移分类 | `适配复用` 006-B codec + 08-010-C 姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 006-B persist ledger | **closed** |
| `02` 004 loop / 03-017 | **out of scope** |
| `03` list cursor | **out of scope** |
| `04` 006 / 004 整页 | **out of scope** |

本页关闭 006 leftover 的 **exact-ref get 半边**。006 整页仍缺 loop。

**最终验收：`ACCEPT`。** focused 6/6；006-B 回归 15/15；`ARCHITECTURE_VALID`。006 整页仍 `incomplete/blocked`。

## 1. 功能与目标

调用方给出 store + owner + exact `runRef`。本刀只读。

- 根闭集：`store`、`owner`、`runRef`
- `store` 必须有 `get`。不要求 `commit`
- extra-key / 非法 store / 非法 owner / 非法 ref：`BUDGET_INVALID`，get=0
- `runRef` 走 006-B 同一 `copyExactRefForAgent(..., "agent-run")`
- 复用 006-B `AGENT_BUDGET_STORE_CODEC`，`kind="agent-budget"`，不发明第二 codec
- 无行：`BUDGET_NOT_FOUND`
- 行在，但 `runRef.revision !== envelope.runRef.revision` 或 id 对不上：`BUDGET_NOT_FOUND`。**禁止 silent latest**
- Store `get` 抛错：`BUDGET_INVALID`
- 不 persist、不调 006-A
- 不 import `host/`、`storage/`、`session/**`、`function/**`
- 无 `Date`；不发明 digest
- 跨 owner Store miss = `BUDGET_NOT_FOUND`

成功 `{status:"ok", value:{ ledger, accounting, runRef, storeRevision }}`。`accounting` 取 envelope `lastCommand.accounting`。`runRef` 取 envelope 已存 ref。

### 1.1 非目标

list；loop；改 006-B 产品；006 整页。

## 2. 必要背景与系统边界

ITEM-08 独占 `agent/**`。跨 owner miss 与缺行一律 `BUDGET_NOT_FOUND`。

## 3. 架构位置与调用链

```text
getAgentBudgetV1({ store, owner, runRef })
→ store.get agent-budget / agent-budget-v1
→ exact runRef 核验
→ ledger + accounting + runRef + storeRevision
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-08-agent-loop-control/contract.md
docs/items/ITEM-08-agent-loop-control/behavior.md
docs/items/ITEM-08-agent-loop-control/README.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-006.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-006-B.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-006-C.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/application/get-budget.ts
packages/sdk/test/fixtures/item-08/get-budget.v1.json
packages/sdk/test/item-08/p0/get-budget.test.ts
```

禁止改 006 / 004 整页页首为 ready；禁止改 006-A / 006-B 产品。fixture `FX-ITEM-08-018`。禁止占用 `FX-ITEM-08-001`～`017`。

## 5. Contract

### CTR-ITEM-08-020

**Surface：** `packages/sdk/src/agent/application/get-budget.ts#getAgentBudgetV1`。无 public export。

**输入 / 输出：** store + owner + exact runRef → ledger + accounting + runRef + storeRevision。

**稳定错误：** `BUDGET_INVALID`、`BUDGET_NOT_FOUND`。不发 `RUN_REVISION_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-08-018`。不要冻 006 整页。

**版本：** `1`。loop / list / 006 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。只读一行。无 `Date`。不写。

## 7. 验收

`get-budget.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-08-018",contractVersion:1,cases:[...]}`。至少：reserve 后 get 回同一 ledger；缺行 `BUDGET_NOT_FOUND`；extra-key `BUDGET_INVALID` 且 get=0。组合测试再覆盖：错误 run revision 不得 silent latest；006-B 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/get-budget.test.ts packages/sdk/test/item-08/p0/budget-ledger.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 loop / list / 006 整页，或把 08-006 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。006 整页保持 blocked。
