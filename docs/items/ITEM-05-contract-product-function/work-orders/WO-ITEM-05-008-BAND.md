# WO-ITEM-05-008-BAND Product Function dispatch band

> 本页是 ACT-ITEM-05-008 的 **008-BAND** 唯一开工入口。实现者只读本页、CTR-ITEM-05-134、已验收 008-LOOK / 012-E。这是一份可独立观察的编排切片：LOOK 后再注入 012-E，用 durable `run.auth` 交出唯一 public header `content-type: application/json`，**execute 恒 0**。不得调 Host，不得发明 origin / digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-BAND` / `CTR-ITEM-05-134` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptBand`：008-LOOK → 012-E。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-LOOK` / `WO-ITEM-03-012-E` `done/accepted` |
| 直接后继 | [`WO-ITEM-04-004-AM`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AM.md)、[`WO-ITEM-05-008-WRAP`](./WO-ITEM-05-008-WRAP.md)、[`WO-ITEM-05-008-FACE`](./WO-ITEM-05-008-FACE.md)、[`WO-ITEM-05-008-FOLD`](./WO-ITEM-05-008-FOLD.md)、[`WO-ITEM-05-008-TEAR`](./WO-ITEM-05-008-TEAR.md)、[`WO-ITEM-05-008-RIP`](./WO-ITEM-05-008-RIP.md)、[`WO-ITEM-05-008-HEM`](./WO-ITEM-05-008-HEM.md)、[`WO-ITEM-05-008-SEAM`](./WO-ITEM-05-008-SEAM.md)、[`WO-ITEM-05-008-FRAY`](./WO-ITEM-05-008-FRAY.md) 与 [`WO-ITEM-05-008-SNAG`](./WO-ITEM-05-008-SNAG.md) 已 `done`；[`WO-ITEM-04-004-AN`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AN.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-CITE`](./WO-ITEM-05-008-CITE.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` LOOK + 012-E；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-LOOK / 012-E | **closed** |
| `02` 012 Host / origin / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

durable `run.auth` 之后才能再走官方 content-type Port：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，compile=0
- CLAMP / GRIP 后：handle + `headerName="content-type"` + `headerValue="application/json"`，compile=1，execute=0
- 未 clamp：`RECONCILIATION_REQUIRED`，compile=0
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url` / `authorization`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`

### 1.1 非目标

execute / Host / origin；改 LOOK / 012-E 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,dispatchRouteHeader}`。`dispatchRouteHeader.prepare` 注入 012-E。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptBand({ operation, dispatchRouteHeader })
prepare({ operationRef })
→ 008-LOOK project
→ dispatchRouteHeader.prepare({
     schemaVersion:1,
     requestBodyDigest: look.request.requestBodyDigest,
     routeKey: look.routeKey,
     providerEffect:0
   })
→ { ...look, headerName:"content-type", headerValue:"application/json" }
```

function 不得 import `model/application`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-LOOK.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-BAND.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-E.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-band.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-band.test.ts
```

禁止改 LOOK / 012-E 产品文件。数字字面不得下划线。

factory `{operation,dispatchRouteHeader}`。一键 `operationRef`。

## 5. Contract

### CTR-ITEM-05-134

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-band.ts#createProductFunctionRunPreparedAttemptBand`。无 public export。

**输入 / 输出：** 一键 → handle + `{headerName:"content-type",headerValue:"application/json"}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 clamp `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 persist header。

**版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

CLAMP 后 prepare → `content-type: application/json`，compile=1。extra-key 零 compile。未 clamp reconcile。008-LOOK / 012-E 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-band.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-look.test.ts packages/sdk/test/item-03/dispatch-route-header-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

LOOK 失败不 compile。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
