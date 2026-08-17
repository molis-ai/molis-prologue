# WO-ITEM-05-008-SEAM Product Function dispatch seam

> 本页是 ACT-ITEM-05-008 的 **008-SEAM** 唯一开工入口。实现者只读本页、CTR-ITEM-05-141、已验收 008-FOLD / 008-HEM。这是一份可独立观察的编排切片：fence 后一次 persist 先 008-FOLD，再 008-HEM，交出官方 content-type Port handle，**execute 恒 0**。不得调 Host，不得发明 origin / digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-SEAM` / `CTR-ITEM-05-141` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptSeam`：008-FOLD → 008-HEM。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-FOLD` / `WO-ITEM-05-008-HEM` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-FRAY`](./WO-ITEM-05-008-FRAY.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-SNAG`](./WO-ITEM-05-008-SNAG.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` FOLD + HEM；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-FOLD / 008-HEM | **closed** |
| `02` 012 Host / origin / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

一次 persist 同时写 `run.header` 并用官方 Port 核验同一字面：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，persist=0
- SEAL 后 persist：同一 `content-type: application/json`，execute=0
- 未 seal：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url` / `authorization`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`
- 同 factory 二次 persist 必须 process-local cache

### 1.1 非目标

execute / Host / origin；改 FOLD / HEM 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,requestPrepare,dispatchIntent,dispatchRoute,dispatchRouteHeader}`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptSeam({
  operation, requestPrepare, dispatchIntent, dispatchRoute, dispatchRouteHeader
})
persist({ 十一键 FOLD })
→ 008-FOLD persist
→ 008-HEM prepare({ operationRef })
→ handle + 同一 headerName/headerValue
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-FOLD.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SEAM.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-seam.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-seam.test.ts
```

禁止改 FOLD / HEM 产品文件。数字字面不得下划线。

factory 五键。十一键输入。

## 5. Contract

### CTR-ITEM-05-141

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-seam.ts#createProductFunctionRunPreparedAttemptSeam`。无 public export。

**输入 / 输出：** 十一键 → handle + 同一 `{headerName:"content-type",headerValue:"application/json"}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 fail/cancel after hem。

**版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 persist → handle + 同一 `content-type: application/json`，execute=0。extra-key 零 persist。008-FOLD / 008-HEM 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-seam.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-fold.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-hem.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

FOLD 失败不 hem。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
