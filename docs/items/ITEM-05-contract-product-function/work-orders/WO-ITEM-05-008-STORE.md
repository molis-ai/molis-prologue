# WO-ITEM-05-008-STORE Product Function prepared-request persist

> 本页是 ACT-ITEM-05-008 的 **008-STORE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-102、已验收 008-WIRE / 004-AI。这是一份可独立观察的编排切片：CONFIRM/WIRE 后再调 004-AI，把 `requestBodyDigest` 写成 durable fact。不得 execute，不得把 007 / 008 / 04-011 / 03-010 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-STORE` / `CTR-ITEM-05-102` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptStore`：008-WIRE → 004-AI。**不覆盖** execute、Host、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-WIRE` / `WO-ITEM-04-004-AI` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-PROOF`](./WO-ITEM-05-008-PROOF.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` WIRE + 004-AI；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-WIRE / 004-AI | **closed** |
| `02` 012 execute / Host | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-010 / FX-015 | **out of scope** |

## 1. 功能与目标

wire digest 必须经 05 编排落到同一 Operation：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，prepare=0，record=0
- SEAL 后 persist：inspect `run.request` 两键，operation rev 12，prepare=1
- 未 seal：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`

### 1.1 非目标

execute / Host / `mark-dispatched`；改 WIRE / 004-AI 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation / requestPrepare 注入。`operation.recordProductFunctionPreparedRequest` 注入 004-AI。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptStore({ operation, requestPrepare })
persist({ operationRef, intent, request, stageIdempotencyKey })
→ 008-WIRE prepare
→ operation.recordProductFunctionPreparedRequest({
     operationRef, expectedStage:"prompt_persisted",
     requestBodyDigest, providerEffect:0, stageIdempotencyKey
   })
→ inspect run.request 两键
```

04 `{code}` 走已有 007 source 映射。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-WIRE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-STORE.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AI.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-store.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-store.test.ts
```

禁止改 WIRE / 004-AI 产品文件。数字字面不得下划线。

factory `{operation,requestPrepare}`。四键含 `stageIdempotencyKey`。record 后 inspect `run.request` 必须等于 WIRE digest。

## 5. Contract

### CTR-ITEM-05-102

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-store.ts#createProductFunctionRunPreparedAttemptStore`。无 public export。

**输入 / 输出：** 四键 → WIRE 字段 + inspect `run.request`；operation rev 12。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 012 prepare。

**版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 persist → inspect `run.request` 两键，rev 12。extra-key 零 prepare/record。008-WIRE / 004-AI 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-store.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-wire.test.ts packages/sdk/test/item-04/product-function-prepared-request.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

WIRE 失败不 record。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-010 整页保持 blocked。
