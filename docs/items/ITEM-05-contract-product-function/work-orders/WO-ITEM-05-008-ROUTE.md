# WO-ITEM-05-008-ROUTE Product Function dispatch route

> 本页是 ACT-ITEM-05-008 的 **008-ROUTE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-116、已验收 008-SIGHT / 012-C。这是一份可独立观察的编排切片：SIGHT 后再注入 012-C P0 `routeKey` Port，交出 handle + `routeKey`，**execute 恒 0**。不得调 Host，不得发明 origin / digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-ROUTE` / `CTR-ITEM-05-116` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptRoute`：008-SIGHT → 012-C。**不覆盖** Host execute、origin/path、012 整页 |
| 已完成前置 | `WO-ITEM-05-008-SIGHT` / `WO-ITEM-03-012-C` `done/accepted` |
| 直接后继 | [`WO-ITEM-04-004-AK`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AK.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` SIGHT + 012-C；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-SIGHT / 012-C | **closed** |
| `02` 012 Host / origin / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

durable prepare 之后才能走 P0 `routeKey` Port：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，compile=0
- STAMP / LOCK 后：`runStage=prompt_persisted`，`routeKey` 为 openai 或 anthropic，`providerEffect=0`
- compatible / 未 stamp：`FUNCTION_NOT_EXECUTABLE` 或 `RECONCILIATION_REQUIRED`，compile=0
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`
- 不发明 `networkRequestDigest`

### 1.1 非目标

execute / Host / origin；改 SIGHT / 012-C 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,dispatchRoute}`。`dispatchRoute.prepare` 注入 012-C。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptRoute({ operation, dispatchRoute })
prepare({ operationRef, routeKey })
→ 008-SIGHT project
→ dispatchRoute.prepare({
     schemaVersion:1,
     requestBodyDigest: sight.request.requestBodyDigest,
     routeKey,
     providerEffect:0
   })
→ { ...sight, routeKey, phase:"prepare", providerEffect:0 }
```

function 不得 import `model/application`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SIGHT.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-ROUTE.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-C.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-route.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-route.test.ts
```

禁止改 SIGHT / 012-C 产品文件。数字字面不得下划线。

factory `{operation,dispatchRoute}`。两键 `operationRef` + `routeKey`。

## 5. Contract

### CTR-ITEM-05-116

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-route.ts#createProductFunctionRunPreparedAttemptRoute`。无 public export。

**输入 / 输出：** 两键 → SIGHT handle + `{routeKey,phase:"prepare",providerEffect:0}`。

**稳定错误：** extra-key / compatible `FUNCTION_NOT_EXECUTABLE`；未 stamp `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 persist route。

**版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

LOCK / STAMP 后 prepare → handle + openai/anthropic `routeKey`，compile=1。extra-key 零 compile。未 stamp reconcile。008-SIGHT / 012-C 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-route.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-sight.test.ts packages/sdk/test/item-03/dispatch-route-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

SIGHT 失败不 compile。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
