# WO-ITEM-05-008-WRAP Product Function dispatch wrap

> 本页是 ACT-ITEM-05-008 的 **008-WRAP** 唯一开工入口。实现者只读本页、CTR-ITEM-05-135、已验收 008-CLAMP / 004-AM。这是一份可独立观察的编排切片：fence 后一次 persist 先 008-CLAMP，再 004-AM，inspect 必须带 `run.header`，**execute 恒 0**。不得调 Host，不得发明 origin / digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-WRAP` / `CTR-ITEM-05-135` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptWrap`：008-CLAMP → 004-AM。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-CLAMP` / `WO-ITEM-04-004-AM` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-FACE`](./WO-ITEM-05-008-FACE.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-FOLD`](./WO-ITEM-05-008-FOLD.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` CLAMP + 004-AM；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-CLAMP / 004-AM | **closed** |
| `02` 012 Host / origin / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

durable `run.auth` 之后把唯一 `content-type: application/json` 写成同一 Operation 的 fact：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，persist=0
- SEAL 后 persist：inspect `run.header` 等于 `{headerName:"content-type",headerValue:"application/json",providerEffect:0}`，execute=0
- 未 seal：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url` / `authorization`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`
- 不发明 digest
- 不改 run.stage，不 mark-dispatched

### 1.1 非目标

execute / Host / origin；改 CLAMP / 004-AM 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,requestPrepare,dispatchIntent,dispatchRoute}`。无 `Date`。同 factory 二次 persist 因 inspect 要 exact revision，必须 process-local cache。headerName / headerValue 由本切片写死，不向 caller 再收。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptWrap({
  operation, requestPrepare, dispatchIntent, dispatchRoute
})
persist({ 十键 CLAMP + headerIdempotencyKey })
→ 008-CLAMP persist
→ operation.recordProductFunctionDispatchHeader({
     operationRef, expectedStage:"prompt_persisted",
     headerName:"content-type", headerValue:"application/json",
     providerEffect:0, stageIdempotencyKey: headerIdempotencyKey
   })
→ inspect run.header
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-CLAMP.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-WRAP.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AM.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-wrap.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-wrap.test.ts
```

禁止改 CLAMP / 004-AM 产品文件。数字字面不得下划线。

factory 四键。十一键输入。

## 5. Contract

### CTR-ITEM-05-135

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-wrap.ts#createProductFunctionRunPreparedAttemptWrap`。无 public export。

**输入 / 输出：** 十一键 → handle + `run.header`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 header inspect。

**版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 persist → inspect `run.header` 为 content-type / application/json，execute=0。extra-key 零 persist。008-CLAMP / 004-AM 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-wrap.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-clamp.test.ts packages/sdk/test/item-04/product-function-dispatch-header.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

CLAMP 失败不写 header。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
