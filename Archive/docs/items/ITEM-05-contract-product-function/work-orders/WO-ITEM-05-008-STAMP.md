# WO-ITEM-05-008-STAMP Product Function dispatch stamp

> 本页是 ACT-ITEM-05-008 的 **008-STAMP** 唯一开工入口。实现者只读本页、CTR-ITEM-05-107、已验收 008-PRIME / 004-AJ。这是一份可独立观察的编排切片：fence 后一次 persist 先 008-PRIME，再 004-AJ，交出 handle 且 inspect 必须带 durable `run.prepare`。不得 execute，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-STAMP` / `CTR-ITEM-05-107` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptStamp`：008-PRIME → 004-AJ。**不覆盖** Host execute、012 整页 |
| 已完成前置 | `WO-ITEM-05-008-PRIME` / `WO-ITEM-04-004-AJ` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-SIGHT`](./WO-ITEM-05-008-SIGHT.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-LOCK`](./WO-ITEM-05-008-LOCK.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` PRIME + 004-AJ；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-PRIME / 004-AJ | **closed** |
| `02` 012 Host / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

fence 后一条编排同时编 prepare intent 并把 phase 写成 durable fact：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，PRIME persist=0
- SEAL 后 persist：`runStage=prompt_persisted`，`phase=prepare`，inspect `run.prepare` 两键，operation rev 13
- 同 factory 再调：STORE prepare=0
- 未 seal：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`

### 1.1 非目标

execute / Host / 两阶段 Port；改 PRIME / 004-AJ 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,requestPrepare,dispatchIntent}`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptStamp({
  operation, requestPrepare, dispatchIntent
})
persist({ operationRef, intent, request, stageIdempotencyKey, prepareIdempotencyKey })
→ 008-PRIME persist
→ operation.recordProductFunctionDispatchPrepare({
     operationRef, expectedStage:"prompt_persisted",
     phase:"prepare", providerEffect:0, stageIdempotencyKey: prepareIdempotencyKey
   })
→ PRIME handle + inspect run.prepare
```

同 factory 二次 persist 必须 process-local cache（RECORD/STORE 模式），因为 inspect 要 exact revision。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PRIME.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-STAMP.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AJ.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-stamp.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-stamp.test.ts
```

禁止改 PRIME / 004-AJ 产品文件。数字字面不得下划线。

factory `{operation,requestPrepare,dispatchIntent}`。五键。

## 5. Contract

### CTR-ITEM-05-107

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-stamp.ts#createProductFunctionRunPreparedAttemptStamp`。无 public export。

**输入 / 输出：** 五键 → PRIME handle + inspect `run.prepare`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 008-SIGHT。

**版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 persist → handle + inspect `run.prepare`，rev 13。再调 STORE prepare=0。extra-key 零 persist。008-PRIME / 004-AJ 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-stamp.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-prime.test.ts packages/sdk/test/item-04/product-function-dispatch-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

PRIME 失败不写 004-AJ。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
