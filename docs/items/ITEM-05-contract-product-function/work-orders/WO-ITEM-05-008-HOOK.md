# WO-ITEM-05-008-HOOK Product Function dispatch hook

> 本页是 ACT-ITEM-05-008 的 **008-HOOK** 唯一开工入口。实现者只读本页、CTR-ITEM-05-110、已验收 008-SIGHT / 012-B。这是一份可独立观察的编排切片：SIGHT 后再注入 012-B prepare Port，交出 handle + `phase=prepare`，**Provider effect 恒 0**。不得 execute，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-HOOK` / `CTR-ITEM-05-110` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptHook`：008-SIGHT → 012-B。**不覆盖** Host execute、012 整页 |
| 已完成前置 | `WO-ITEM-05-008-SIGHT` / `WO-ITEM-03-012-B` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-TIE`](./WO-ITEM-05-008-TIE.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-QUIT`](./WO-ITEM-05-008-QUIT.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` SIGHT + 012-B；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-SIGHT / 012-B | **closed** |
| `02` 012 Host / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

durable prepare 之后才能走官方 prepare Port：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，compile=0
- STAMP / LOCK 后：`runStage=prompt_persisted`，`prepare` 两键，`phase=prepare`，compile=1
- 未 stamp：`RECONCILIATION_REQUIRED`，compile=0
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`

### 1.1 非目标

execute / Host；改 SIGHT / 012-B 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,dispatchPrepare}`。`dispatchPrepare.prepare` 注入 012-B。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptHook({ operation, dispatchPrepare })
prepare({ operationRef })
→ 008-SIGHT project
→ dispatchPrepare.prepare({
     schemaVersion:1,
     requestBodyDigest: sight.request.requestBodyDigest,
     providerEffect:0
   })
→ { ...sight, phase:"prepare", providerEffect:0 }
```

function 不得 import `model/application`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SIGHT.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-HOOK.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-B.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-hook.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-hook.test.ts
```

禁止改 SIGHT / 012-B 产品文件。数字字面不得下划线。

factory `{operation,dispatchPrepare}`。一键 `operationRef`。

## 5. Contract

### CTR-ITEM-05-110

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-hook.ts#createProductFunctionRunPreparedAttemptHook`。无 public export。

**输入 / 输出：** 一键 → SIGHT handle + `{phase:"prepare",providerEffect:0}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 stamp `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 008-TIE。

**版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

LOCK / STAMP 后 prepare → handle + `phase=prepare`，compile=1。extra-key 零 compile。未 stamp reconcile。008-SIGHT / 012-B 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-hook.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-sight.test.ts packages/sdk/test/item-03/dispatch-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

SIGHT 失败不 compile。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
