# WO-ITEM-05-008-SEAT Product Function dispatch seat

> 本页是 ACT-ITEM-05-008 的 **008-SEAT** 唯一开工入口。实现者只读本页、CTR-ITEM-05-117、已验收 008-LOCK / 004-AK。这是一份可独立观察的编排切片：fence 后一次 persist 先 008-LOCK，再 004-AK，inspect 必须带 `run.route`，**execute 恒 0**。不得调 Host，不得发明 origin / digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-SEAT` / `CTR-ITEM-05-117` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptSeat`：008-LOCK → 004-AK。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-LOCK` / `WO-ITEM-04-004-AK` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-VIEW`](./WO-ITEM-05-008-VIEW.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` LOCK + 004-AK；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-LOCK / 004-AK | **closed** |
| `02` 012 Host / origin / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

durable prepare 之后把 P0 `routeKey` 写成同一 Operation 的 fact：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，persist=0
- SEAL 后 persist：inspect `run.route` 等于 caller `routeKey`，execute=0
- 未 seal：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`
- 不发明 digest

### 1.1 非目标

execute / Host / origin；改 LOCK / 004-AK 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,requestPrepare,dispatchIntent}`。无 `Date`。同 factory 二次 persist 因 inspect 要 exact revision，必须 process-local cache。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptSeat({
  operation, requestPrepare, dispatchIntent
})
persist({ 五键 LOCK + routeKey, routeIdempotencyKey })
→ 008-LOCK persist
→ operation.recordProductFunctionDispatchRoute({
     operationRef, expectedStage:"prompt_persisted",
     routeKey, providerEffect:0, stageIdempotencyKey: routeIdempotencyKey
   })
→ inspect run.route
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-LOCK.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SEAT.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AK.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-seat.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-seat.test.ts
```

禁止改 LOCK / 004-AK 产品文件。数字字面不得下划线。

factory 三键。七键输入。

## 5. Contract

### CTR-ITEM-05-117

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-seat.ts#createProductFunctionRunPreparedAttemptSeat`。无 public export。

**输入 / 输出：** 七键 → handle + `run.route`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 route inspect。

**版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 persist → inspect `run.route`，execute=0。extra-key 零 persist。008-LOCK / 004-AK 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-seat.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-lock.test.ts packages/sdk/test/item-04/product-function-dispatch-route.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

LOCK 失败不写 route。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
