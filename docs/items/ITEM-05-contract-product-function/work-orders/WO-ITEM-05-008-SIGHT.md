# WO-ITEM-05-008-SIGHT Product Function dispatch sight

> 本页是 ACT-ITEM-05-008 的 **008-SIGHT** 唯一开工入口。实现者只读本页、CTR-ITEM-05-108、已验收 008-STAMP / 008-PROOF。这是一份可独立观察的编排切片：只凭 Operation ref 投影 same handle，且必须带 durable `run.prepare` 两键。不得 execute，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-SIGHT` / `CTR-ITEM-05-108` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptSight`：inspect → handle + `run.prepare`。**不覆盖** execute、Host、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-STAMP` / `008-PROOF` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-LOCK`](./WO-ITEM-05-008-LOCK.md) 已 `done`；下一主链路 [`WO-ITEM-03-012-B`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-B.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` PROOF + 004-AJ inspect；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-STAMP / 008-PROOF | **closed** |
| `02` 012 Host / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

durable prepare 之后才能交出 sight handle：

- extra-key：`FUNCTION_NOT_EXECUTABLE`
- STAMP 后：`runStage=prompt_persisted`，`request` 两键，`prepare` 两键，`phase=prepare`
- 仅 CLOSE / 未 stamp：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`

### 1.1 非目标

execute / Host；改 STAMP / PROOF 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation}`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptSight({ operation })
project({ operationRef })
→ 008-PROOF project
→ inspect run.prepare 必须 {phase:"prepare",providerEffect:0}
→ { ...proof, phase:"prepare", providerEffect:0, prepare }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-STAMP.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PROOF.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SIGHT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-sight.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-sight.test.ts
```

禁止改 STAMP / PROOF 产品文件。数字字面不得下划线。

factory `{operation}`。一键 `operationRef`。

## 5. Contract

### CTR-ITEM-05-108

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-sight.ts#createProductFunctionRunPreparedAttemptSight`。无 public export。

**输入 / 输出：** 一键 → PROOF handle + `{phase:"prepare",providerEffect:0,prepare}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 stamp `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 008-LOCK。

**版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

STAMP 后 project → handle + `run.prepare`。未 stamp reconcile。008-STAMP / 008-PROOF 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-sight.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-stamp.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-proof.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

PROOF 失败或缺 `run.prepare` 不编 execute。不自动 dispatch。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
