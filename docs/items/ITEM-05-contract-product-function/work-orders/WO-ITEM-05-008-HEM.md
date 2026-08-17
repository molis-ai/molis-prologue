# WO-ITEM-05-008-HEM Product Function dispatch hem

> 本页是 ACT-ITEM-05-008 的 **008-HEM** 唯一开工入口。实现者只读本页、CTR-ITEM-05-140、已验收 008-FACE / 012-E。这是一份可独立观察的编排切片：FACE 后再注入 012-E，用 durable `run.header` 核验唯一 `content-type: application/json`，**execute 恒 0**。不得调 Host，不得发明 origin / digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-HEM` / `CTR-ITEM-05-140` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptHem`：008-FACE → 012-E。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-FACE` / `WO-ITEM-03-012-E` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-SEAM`](./WO-ITEM-05-008-SEAM.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-FRAY`](./WO-ITEM-05-008-FRAY.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` FACE + 012-E；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-FACE / 012-E | **closed** |
| `02` 012 Host / origin / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

durable `run.header` 之后才能再走官方 content-type Port，且必须与已写字面一致：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，compile=0
- WRAP / FOLD 后：handle + `headerName="content-type"` + `headerValue="application/json"`，compile=1，execute=0
- 未 wrap（只有 auth）：`RECONCILIATION_REQUIRED`，compile=0
- compile 结果必须等于 durable `face.headerName` / `face.headerValue`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url` / `authorization`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`

### 1.1 非目标

execute / Host / origin；改 FACE / 012-E 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,dispatchRouteHeader}`。`dispatchRouteHeader.prepare` 注入 012-E。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptHem({ operation, dispatchRouteHeader })
prepare({ operationRef })
→ 008-FACE project
→ dispatchRouteHeader.prepare({
     schemaVersion:1,
     requestBodyDigest: face.request.requestBodyDigest,
     routeKey: face.routeKey,
     providerEffect:0
   })
→ headerName/headerValue 必须等于 face.headerName / face.headerValue
→ { ...face, headerName:"content-type", headerValue:"application/json" }
```

function 不得 import `model/application`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-FACE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-HEM.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-E.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-hem.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-hem.test.ts
```

禁止改 FACE / 012-E 产品文件。数字字面不得下划线。

factory `{operation,dispatchRouteHeader}`。一键 `operationRef`。

## 5. Contract

### CTR-ITEM-05-140

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-hem.ts#createProductFunctionRunPreparedAttemptHem`。无 public export。

**输入 / 输出：** 一键 → handle + `{headerName:"content-type",headerValue:"application/json"}` 且等于 durable `run.header`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 wrap `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 persist+hem。

**版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

WRAP 后 prepare → `content-type: application/json` 且等于 durable，compile=1。extra-key 零 compile。未 wrap reconcile。008-FACE / 012-E 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-hem.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-face.test.ts packages/sdk/test/item-03/dispatch-route-header-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

FACE 失败不 compile。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
