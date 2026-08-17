# WO-ITEM-05-008-CITE Product Function dispatch cite

> 本页是 ACT-ITEM-05-008 的 **008-CITE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-144、已验收 008-WRAP / 004-AN。这是一份可独立观察的编排切片：fence 后一次 persist 先 008-WRAP，再 004-AN，inspect 必须带 `run.profile`，**execute 恒 0**。不得调 Host，不得发明 origin / digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-CITE` / `CTR-ITEM-05-144` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptCite`：008-WRAP → 004-AN。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-WRAP` / `WO-ITEM-04-004-AN` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-PEEK`](./WO-ITEM-05-008-PEEK.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-NOTE`](./WO-ITEM-05-008-NOTE.md) 已冻 `ready/ready`。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` WRAP + 004-AN；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-WRAP / 004-AN | **closed** |
| `02` 012 Host / origin / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

durable `run.header` 之后把官方 012-E 闭集写成同一 Operation 的 fact：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，persist=0
- SEAL 后 persist：inspect `run.profile` 等于 `{phase:"prepare",routeKey,method:"POST",authScheme,headerName:"content-type",headerValue:"application/json",providerEffect:0}`，execute=0
- 未 seal：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url` / `authorization`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`
- 不发明 digest
- 同 factory 二次 persist 必须 process-local cache

### 1.1 非目标

execute / Host / origin；改 WRAP / 004-AN 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,requestPrepare,dispatchIntent,dispatchRoute}`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptCite({
  operation, requestPrepare, dispatchIntent, dispatchRoute
})
persist({ 十一键 WRAP + profileIdempotencyKey })
→ 008-WRAP persist
→ operation.recordProductFunctionDispatchProfile({
     operationRef, expectedStage:"prompt_persisted",
     routeKey, authScheme, providerEffect:0,
     stageIdempotencyKey: profileIdempotencyKey
   })
→ inspect run.profile
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-WRAP.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-CITE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PEEK.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AN.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-cite.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-cite.test.ts
```

禁止改 WRAP / 004-AN 产品文件。数字字面不得下划线。

factory 四键。十二键输入。

## 5. Contract

### CTR-ITEM-05-144

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-cite.ts#createProductFunctionRunPreparedAttemptCite`。无 public export。

**输入 / 输出：** 十二键 → handle + `run.profile`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 008-PEEK。

**版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 persist → inspect `run.profile` 为官方 012-E 闭集，execute=0。extra-key 零 persist。008-WRAP / 004-AN 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-cite.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-wrap.test.ts packages/sdk/test/item-04/product-function-dispatch-profile.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

WRAP 失败不写 profile。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
