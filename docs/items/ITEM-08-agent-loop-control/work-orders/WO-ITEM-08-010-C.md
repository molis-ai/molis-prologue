# WO-ITEM-08-010-C Verification get by exact run ref

> 本页是 ACT-ITEM-08-010 的 **010-C** 唯一开工入口。实现者只读本页、CTR-ITEM-08-019、已验收 010-B。这是一份可独立观察的组合切片：按 exact `runRef` 从 AtomicStore 读回 010-B record。**不得把 08-010 / 08-004 整页标 ready。** 不得 list、不得 Host verifier、不得 evidence。不得改 010-A / 010-B 产品。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-010` 切片 `08-010-C` / `CTR-ITEM-08-019` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Application `getAgentVerificationV1`：exact runRef → record。**不覆盖** Host verifier、list、010 整页 |
| 已完成前置 | `WO-ITEM-08-010-B` `done/accepted` |
| 直接后继 | 010 / 004 整页仍 blocked。不得把 08-004 / 10-002 标 ready |
| 迁移分类 | `适配复用` 010-B codec + AtomicStore `get` + 16-001-G 姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 010-B persist record | **closed** |
| `02` Host verifier / evidence | **out of scope** |
| `03` list cursor / loop | **out of scope** |
| `04` 010 / 004 整页 | **out of scope** |

本页关闭 010 leftover 的 **exact-ref get 半边**。010 整页仍缺 Host verifier。

**最终验收：`ACCEPT`。** focused 6/6；010-B 回归 5/5；`ARCHITECTURE_VALID`。010 整页仍 `incomplete/blocked`。

## 1. 功能与目标

调用方给出 store + owner + exact `runRef`。本刀只读。

- 根闭集：`store`、`owner`、`runRef`（与 010-B 同名）
- `store` 必须有 `get`。不要求 `commit`
- extra-key / 非法 store / 非法 owner / 非法 ref：`VERIFICATION_INPUT_INVALID`，get=0
- `runRef` 走 010-B 同一 `copyExactRefForAgent(..., "agent-run")`
- 复用 010-B `AGENT_VERIFICATION_STORE_CODEC`，`kind="agent-verification"`，不发明第二 codec
- `store.get({ owner, kind, id: runRef.id, codec })`
- 无行：`VERIFICATION_NOT_FOUND`
- 行在，但 `runRef.revision !== envelope.runRef.revision` 或 id 对不上：`VERIFICATION_NOT_FOUND`。**禁止 silent latest**
- Store `get` 抛错：`VERIFICATION_INPUT_INVALID`
- 不 persist、不 `commit`、不调 010-A、不要求再读 Run 行
- 不 import `host/`、`storage/`、`session/**`、`function/**`
- 无 `Date`；不发明 digest；不调 Host verifier
- 不发明 `VERIFICATION_SCOPE_DENIED`。跨 owner Store miss = `VERIFICATION_NOT_FOUND`

成功 `{status:"ok", value:{ record, runRef, storeRevision }}`。`runRef` 取 envelope 已存 ref。

### 1.1 非目标

list；Host verifier；改 010-B 产品；010 整页。

## 2. 必要背景与系统边界

ITEM-08 独占 `agent/**`。跨 owner Store miss 与缺行不可区分，一律 `VERIFICATION_NOT_FOUND`。

## 3. 架构位置与调用链

```text
getAgentVerificationV1({ store, owner, runRef })
→ 闭集核验
→ store.get agent-verification / agent-verification-v1
→ exact runRef 核验
→ record + runRef + storeRevision
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-08-agent-loop-control/contract.md
docs/items/ITEM-08-agent-loop-control/behavior.md
docs/items/ITEM-08-agent-loop-control/README.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-010.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-010-B.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-010-C.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/application/get-verification.ts
packages/sdk/test/fixtures/item-08/get-verification.v1.json
packages/sdk/test/item-08/p0/get-verification.test.ts
```

禁止改 010 / 004 整页页首为 ready；禁止改 010-A / 010-B 产品。fixture `FX-ITEM-08-017`。禁止占用 `FX-ITEM-08-001`～`016`。

## 5. Contract

### CTR-ITEM-08-019

**Surface：** `packages/sdk/src/agent/application/get-verification.ts#getAgentVerificationV1`。无 public export。

**输入 / 输出：** store + owner + exact runRef → record + runRef + storeRevision。

**稳定错误：** `VERIFICATION_INPUT_INVALID`、`VERIFICATION_NOT_FOUND`。不发 `RUN_REVISION_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-08-017`。不要冻 010 整页。

**版本：** `1`。Host verifier / list / 010 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。只读一行。无 `Date`。不写。跨 owner miss = `VERIFICATION_NOT_FOUND`。

## 7. 验收

`get-verification.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-08-017",contractVersion:1,cases:[...]}`。至少：begin-verify off 后 get 回同一 record；缺行 `VERIFICATION_NOT_FOUND`；extra-key `VERIFICATION_INPUT_INVALID` 且 get=0。组合测试再覆盖：按错误 run revision get 不得 silent latest；010-B 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/get-verification.test.ts packages/sdk/test/item-08/p0/verification-ledger.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 Host verifier / list / 010 整页，或把 08-010 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。010 整页保持 blocked。
