# WO-ITEM-05-008-PREP Product Function dispatch prepare

> 本页是 ACT-ITEM-05-008 的 **008-PREP** 唯一开工入口。实现者只读本页、CTR-ITEM-05-105、已验收 008-PROOF / 008-CLOSE / 012-A。这是一份可独立观察的编排切片：PROOF 后再注入 012-A compile，交出 handle + `phase=prepare`，**Provider effect 恒 0**。不得 execute，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-PREP` / `CTR-ITEM-05-105` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptPrep`：008-PROOF → 012-A。**不覆盖** Host execute、012 整页 |
| 已完成前置 | `WO-ITEM-05-008-PROOF` / `008-CLOSE` / `WO-ITEM-03-012-A` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-PRIME`](./WO-ITEM-05-008-PRIME.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` PROOF + 012-A；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-PROOF / 012-A | **closed** |
| `02` 012 Host / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

durable request 之后才能编 prepare intent：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，compile=0
- CLOSE 后：`runStage=prompt_persisted`，`request` 两键，`phase=prepare`，`providerEffect=0`
- 未 store：`RECONCILIATION_REQUIRED`，compile=0
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`

### 1.1 非目标

execute / Host / 两阶段 Port；改 PROOF / 012-A 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation / dispatchIntent 注入。`dispatchIntent.compileModelDispatchPrepare` 注入 012-A。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptPrep({ operation, dispatchIntent })
prepare({ operationRef })
→ 008-PROOF project
→ dispatchIntent.compileModelDispatchPrepare({
     schemaVersion:1,
     requestBodyDigest: proof.request.requestBodyDigest,
     providerEffect:0
   })
→ { ...proof, phase:"prepare", providerEffect:0 }
```

04/012 `{code}` 走已有 007 source 映射。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PROOF.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PREP.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-A.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-prep.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-prep.test.ts
```

禁止改 PROOF / 012-A 产品文件。数字字面不得下划线。

factory `{operation,dispatchIntent}`。一键 `operationRef`。compile 必须用 proof 的 `requestBodyDigest`。

## 5. Contract

### CTR-ITEM-05-105

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-prep.ts#createProductFunctionRunPreparedAttemptPrep`。无 public export。

**输入 / 输出：** 一键 → PROOF handle + `{phase:"prepare",providerEffect:0}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 store `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 008-PRIME。

**版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

CLOSE 后 prepare → handle + `phase=prepare`，compile=1。extra-key 零 compile。未 store reconcile。008-PROOF / 012-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-prep.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-proof.test.ts packages/sdk/test/item-03/dispatch-prepare-intent.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

PROOF 失败不 compile。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
