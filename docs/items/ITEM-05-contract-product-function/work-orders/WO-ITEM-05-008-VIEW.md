# WO-ITEM-05-008-VIEW Product Function dispatch view

> 本页是 ACT-ITEM-05-008 的 **008-VIEW** 唯一开工入口。实现者只读本页、CTR-ITEM-05-118、已验收 008-SEAT / 008-SIGHT。这是一份可独立观察的编排切片：inspect 必须看到 durable `run.route`，**execute 恒 0**。不得调 Host，不得发明 origin / digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-VIEW` / `CTR-ITEM-05-118` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptView`：008-SIGHT → 必须带 `run.route`。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-SEAT` / `008-SIGHT` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-HOLD`](./WO-ITEM-05-008-HOLD.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` SIGHT + 004-AK `run.route`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-SEAT / 008-SIGHT | **closed** |
| `02` 012 Host / origin / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

route 已 durable 后，投影必须带同一 `routeKey`：

- extra-key：`FUNCTION_NOT_EXECUTABLE`
- SEAT 后 project：handle + `run.route` 两键，execute=0
- 未 seat：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`

### 1.1 非目标

execute / Host / origin；改 SIGHT / SEAT 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation}`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptView({ operation })
project({ operationRef })
→ 008-SIGHT project
→ inspect run.route 必须 {routeKey, providerEffect:0}
→ { ...sight, routeKey, route }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SEAT.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-VIEW.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-view.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-view.test.ts
```

禁止改 SIGHT / SEAT 产品文件。数字字面不得下划线。

factory `{operation}`。一键 `operationRef`。

## 5. Contract

### CTR-ITEM-05-118

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-view.ts#createProductFunctionRunPreparedAttemptView`。无 public export。

**输入 / 输出：** 一键 → handle + `run.route`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seat `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 persist+view。

**版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAT 后 project → handle + `run.route`。extra-key 失败。未 seat reconcile。008-SEAT / 008-SIGHT 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-view.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-seat.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-sight.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

未 seat 不发明 route。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
