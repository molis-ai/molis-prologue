# WO-ITEM-08-009-C Steer get by exact run ref

> 本页是 ACT-ITEM-08-009 的 **009-C** 唯一开工入口。实现者只读本页、CTR-ITEM-08-021、已验收 009-B。这是一份可独立观察的组合切片：按 exact `runRef` 从 AtomicStore 读回 009-B queue。**不得把 08-009 / 08-004 整页标 ready。** 不得 list、不得 loop、不得改 009-A / 009-B 产品。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-009` 切片 `08-009-C` / `CTR-ITEM-08-021` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Application `getAgentSteerV1`：exact runRef → queue。**不覆盖** loop、list、009 整页 |
| 已完成前置 | `WO-ITEM-08-009-B` `done/accepted` |
| 直接后继 | 009 / 004 整页仍 blocked。不得把 08-004 标 ready |
| 迁移分类 | `适配复用` 009-B codec + 08-006-C 姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 009-B persist queue | **closed** |
| `02` 004 loop / public steer | **out of scope** |
| `03` list cursor | **out of scope** |
| `04` 009 / 004 整页 | **out of scope** |

本页关闭 009 leftover 的 **exact-ref get 半边**。009 整页仍缺 safe-boundary。

**最终验收：`ACCEPT`。** focused 6/6；009-B 回归 17/17；`ARCHITECTURE_VALID`。009 整页仍 `incomplete/blocked`。

## 1. 功能与目标

调用方给出 store + owner + exact `runRef`。本刀只读。

- 根闭集：`store`、`owner`、`runRef`
- `store` 必须有 `get`。不要求 `commit`
- extra-key / 非法 store / 非法 owner / 非法 ref / 禁止键 `message|text|prompt`：`STEER_INPUT_INVALID`，get=0
- `runRef` 走 009-B 同一 `copyExactRefForAgent(..., "agent-run")`
- 复用 009-B `AGENT_STEER_STORE_CODEC`，`kind="agent-steer"`，不发明第二 codec
- 无行：`STEER_NOT_FOUND`
- 行在，但 `runRef.revision !== envelope.runRef.revision` 或 id 对不上：`STEER_NOT_FOUND`。**禁止 silent latest**
- Store `get` 抛错：`STEER_INPUT_INVALID`
- 不 persist、不调 009-A
- 不 import `host/`、`storage/`、`session/**`、`function/**`
- 无 `Date`；不发明 digest
- 跨 owner Store miss = `STEER_NOT_FOUND`

成功 `{status:"ok", value:{ queue, receipt, runRef, storeRevision }}`。`receipt` 取 envelope `lastCommand.receipt`。

### 1.1 非目标

list；loop；public；改 009-B 产品；009 整页。

## 2. 必要背景与系统边界

ITEM-08 独占 `agent/**`。跨 owner miss 与缺行一律 `STEER_NOT_FOUND`。

## 3. 架构位置与调用链

```text
getAgentSteerV1({ store, owner, runRef })
→ store.get agent-steer / agent-steer-v1
→ exact runRef 核验
→ queue + receipt + runRef + storeRevision
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-08-agent-loop-control/contract.md
docs/items/ITEM-08-agent-loop-control/behavior.md
docs/items/ITEM-08-agent-loop-control/README.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-009.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-009-B.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-009-C.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/application/get-steer.ts
packages/sdk/test/fixtures/item-08/get-steer.v1.json
packages/sdk/test/item-08/p0/get-steer.test.ts
```

禁止改 009 / 004 整页页首为 ready；禁止改 009-A / 009-B 产品。fixture `FX-ITEM-08-019`。禁止占用 `FX-ITEM-08-001`～`018`。

## 5. Contract

### CTR-ITEM-08-021

**Surface：** `packages/sdk/src/agent/application/get-steer.ts#getAgentSteerV1`。无 public export。

**输入 / 输出：** store + owner + exact runRef → queue + receipt + runRef + storeRevision。

**稳定错误：** `STEER_INPUT_INVALID`、`STEER_NOT_FOUND`。不发 `RUN_REVISION_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-08-019`。不要冻 009 整页。

**版本：** `1`。loop / list / 009 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。只读一行。无 `Date`。不写。

## 7. 验收

`get-steer.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-08-019",contractVersion:1,cases:[...]}`。至少：enqueue 后 get 回同一 queue；缺行 `STEER_NOT_FOUND`；extra-key `STEER_INPUT_INVALID` 且 get=0。组合测试再覆盖：错误 run revision 不得 silent latest；009-B 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/get-steer.test.ts packages/sdk/test/item-08/p0/steer-ledger.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 loop / list / 009 整页，或把 08-009 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。009 整页保持 blocked。
