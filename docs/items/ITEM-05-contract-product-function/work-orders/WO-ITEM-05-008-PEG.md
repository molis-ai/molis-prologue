# WO-ITEM-05-008-PEG Product Function dispatch peg

> 本页是 ACT-ITEM-05-008 的 **008-PEG** 唯一开工入口。实现者只读本页、CTR-ITEM-05-130、已验收 008-LOOK / 012-D。这是一份可独立观察的编排切片：LOOK 后再注入 012-D，用 durable `run.auth` 核验官方 `method=POST` 与 P0 `authScheme`，**execute 恒 0**。不得调 Host，不得发明 origin / digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-PEG` / `CTR-ITEM-05-130` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptPeg`：008-LOOK → 012-D。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-LOOK` / `WO-ITEM-03-012-D` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-RIVET`](./WO-ITEM-05-008-RIVET.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` LOOK + 012-D；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-LOOK / 012-D | **closed** |
| `02` 012 Host / origin / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

durable `run.auth` 之后才能再走官方 method/authScheme Port，且必须与已写字面一致：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，compile=0
- CLAMP / GRIP 后：handle + `method=POST` + 同一 `authScheme`，compile=1，execute=0
- 未 clamp（只有 route）：`RECONCILIATION_REQUIRED`，compile=0
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`

### 1.1 非目标

execute / Host / origin；改 LOOK / 012-D 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,dispatchRouteAuth}`。`dispatchRouteAuth.prepare` 注入 012-D。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptPeg({ operation, dispatchRouteAuth })
prepare({ operationRef })
→ 008-LOOK project
→ dispatchRouteAuth.prepare({
     schemaVersion:1,
     requestBodyDigest: look.request.requestBodyDigest,
     routeKey: look.routeKey,
     providerEffect:0
   })
→ method/authScheme 必须等于 look.method / look.authScheme
→ { ...look, method:"POST", authScheme }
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
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PEG.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-D.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-peg.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-peg.test.ts
```

禁止改 LOOK / 012-D 产品文件。数字字面不得下划线。

factory `{operation,dispatchRouteAuth}`。一键 `operationRef`。

## 5. Contract

### CTR-ITEM-05-130

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-peg.ts#createProductFunctionRunPreparedAttemptPeg`。无 public export。

**输入 / 输出：** 一键 → handle + `{method:"POST",authScheme}` 且等于 durable `run.auth`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 clamp `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 persist+peg。

**版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

CLAMP 后 prepare → `method=POST` 且 openai `authScheme=bearer`，compile=1。extra-key 零 compile。未 clamp reconcile。008-LOOK / 012-D 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-peg.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-look.test.ts packages/sdk/test/item-03/dispatch-route-auth-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

LOOK 失败不 compile。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
