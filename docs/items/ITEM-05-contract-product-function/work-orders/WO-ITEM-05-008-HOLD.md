# WO-ITEM-05-008-HOLD Product Function dispatch hold

> 本页是 ACT-ITEM-05-008 的 **008-HOLD** 唯一开工入口。实现者只读本页、CTR-ITEM-05-119、已验收 008-SEAT / 008-VIEW。这是一份可独立观察的编排切片：fence 后一次 persist 先 008-SEAT，再 008-VIEW，交出核验过的 `run.route` handle，**execute 恒 0**。不得调 Host，不得发明 origin / digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-HOLD` / `CTR-ITEM-05-119` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptHold`：008-SEAT → 008-VIEW。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-SEAT` / `008-VIEW` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-PIN`](./WO-ITEM-05-008-PIN.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` SEAT + VIEW；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-SEAT / 008-VIEW | **closed** |
| `02` 012 Host / origin / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

一次 persist 同时写 route 并核验投影：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，persist=0
- SEAL 后 persist：handle + `run.route`，execute=0
- 未 seal：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`

### 1.1 非目标

execute / Host / origin；改 SEAT / VIEW 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,requestPrepare,dispatchIntent}`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptHold({
  operation, requestPrepare, dispatchIntent
})
persist({ 七键 SEAT })
→ 008-SEAT persist
→ 008-VIEW project
→ handle + run.route
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SEAT.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-HOLD.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-hold.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-hold.test.ts
```

禁止改 SEAT / VIEW 产品文件。数字字面不得下划线。

factory 三键。七键输入。

## 5. Contract

### CTR-ITEM-05-119

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-hold.ts#createProductFunctionRunPreparedAttemptHold`。无 public export。

**输入 / 输出：** 七键 → handle + `run.route`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 012 Host prepare。

**版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 persist → handle + `run.route`，execute=0。extra-key 零 persist。008-SEAT / 008-VIEW 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-hold.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-seat.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-view.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

SEAT 失败不 view。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
