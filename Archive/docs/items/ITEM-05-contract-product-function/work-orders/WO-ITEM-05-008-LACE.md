# WO-ITEM-05-008-LACE Product Function dispatch lace

> 本页是 ACT-ITEM-05-008 的 **008-LACE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-149、已验收 008-PEEK / 012-E。这是一份可独立观察的编排切片：PEEK 后再注入 012-E，用 durable `run.profile` 核验官方 012-E 七键闭集，**execute 恒 0**。不得调 Host，不得发明 origin / digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-LACE` / `CTR-ITEM-05-149` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptLace`：008-PEEK → 012-E。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-PEEK` / `WO-ITEM-03-012-E` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-STITCH`](./WO-ITEM-05-008-STITCH.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-REND`](./WO-ITEM-05-008-REND.md) 已冻 `ready/ready`。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` PEEK + 012-E；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-PEEK / 012-E | **closed** |
| `02` 012 Host / origin / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

durable `run.profile` 之后才能再走官方 012-E Port，且必须与已写七键一致：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，compile=0
- CITE / NOTE 后：handle + 官方七键，compile=1，execute=0
- 未 cite（只有 `run.header`）：`RECONCILIATION_REQUIRED`，compile=0
- compile 结果必须等于 durable `run.profile` 七键
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url` / `authorization`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`
- 不发明 digest

### 1.1 非目标

execute / Host / origin；改 PEEK / 012-E 产品文件；008 整页；发明 012-F。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,dispatchRouteHeader}`。`dispatchRouteHeader.prepare` 注入 012-E。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptLace({ operation, dispatchRouteHeader })
prepare({ operationRef })
→ 008-PEEK project
→ dispatchRouteHeader.prepare({
     schemaVersion:1,
     requestBodyDigest: peek.request.requestBodyDigest,
     routeKey: peek.routeKey,
     providerEffect:0
   })
→ 官方七键必须等于 durable run.profile
   {phase:"prepare",routeKey,method:"POST",authScheme,
    headerName:"content-type",headerValue:"application/json",providerEffect:0}
→ { ...peek, 同一七键 }
```

function 不得 import `model/application`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PEEK.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-LACE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-STITCH.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-E.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-lace.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-lace.test.ts
```

禁止改 PEEK / 012-E 产品文件。数字字面不得下划线。

factory `{operation,dispatchRouteHeader}`。一键 `operationRef`。

## 5. Contract

### CTR-ITEM-05-149

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-lace.ts#createProductFunctionRunPreparedAttemptLace`。无 public export。

**输入 / 输出：** 一键 → handle + 官方 012-E 七键，且必须等于 durable `run.profile`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 cite `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 008-STITCH。

**版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

CITE 后 prepare → 官方七键且等于 durable `run.profile`，compile=1。extra-key 零 compile。未 cite reconcile。008-PEEK / 012-E 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-lace.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-peek.test.ts packages/sdk/test/item-03/dispatch-route-header-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

PEEK 失败不 compile。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
