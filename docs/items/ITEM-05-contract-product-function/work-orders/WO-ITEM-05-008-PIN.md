# WO-ITEM-05-008-PIN Product Function dispatch pin

> 本页是 ACT-ITEM-05-008 的 **008-PIN** 唯一开工入口。实现者只读本页、CTR-ITEM-05-120、已验收 008-VIEW / 012-C。这是一份可独立观察的编排切片：VIEW 后再注入 012-C，用 durable `routeKey` 再编译一次，**execute 恒 0**。不得调 Host，不得发明 origin / digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-PIN` / `CTR-ITEM-05-120` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptPin`：008-VIEW → 012-C。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-VIEW` / `WO-ITEM-03-012-C` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-TACK`](./WO-ITEM-05-008-TACK.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` VIEW + 012-C；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-VIEW / 012-C | **closed** |
| `02` 012 Host / origin / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

durable `run.route` 之后才能再走官方 P0 route Port：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，compile=0
- HOLD / SEAT 后：handle + 同一 `routeKey`，compile=1，execute=0
- 未 seat：`RECONCILIATION_REQUIRED`，compile=0
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`

### 1.1 非目标

execute / Host / origin；改 VIEW / 012-C 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,dispatchRoute}`。`dispatchRoute.prepare` 注入 012-C。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptPin({ operation, dispatchRoute })
prepare({ operationRef })
→ 008-VIEW project
→ dispatchRoute.prepare({
     schemaVersion:1,
     requestBodyDigest: view.request.requestBodyDigest,
     routeKey: view.routeKey,
     providerEffect:0
   })
→ { ...view, routeKey, phase:"prepare", providerEffect:0 }
```

function 不得 import `model/application`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-VIEW.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PIN.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-C.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-pin.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-pin.test.ts
```

禁止改 VIEW / 012-C 产品文件。数字字面不得下划线。

factory `{operation,dispatchRoute}`。一键 `operationRef`。

## 5. Contract

### CTR-ITEM-05-120

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-pin.ts#createProductFunctionRunPreparedAttemptPin`。无 public export。

**输入 / 输出：** 一键 → handle + 同一 P0 `routeKey`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seat `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 persist+pin。

**版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

HOLD / SEAT 后 prepare → 同一 `routeKey`，compile=1。extra-key 零 compile。未 seat reconcile。008-VIEW / 012-C 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-pin.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-view.test.ts packages/sdk/test/item-03/dispatch-route-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

VIEW 失败不 compile。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
