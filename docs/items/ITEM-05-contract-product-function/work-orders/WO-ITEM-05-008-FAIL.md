# WO-ITEM-05-008-FAIL Product Function dispatch fail

> 本页是 ACT-ITEM-05-008 的 **008-FAIL** 唯一开工入口。实现者只读本页、CTR-ITEM-05-114、已验收 008-STOP / 008-SIGHT。这是一份可独立观察的编排切片：durable `run.prepare` 之后走已有 `failProductFunctionPreparation`，**execute 恒 0**。不得调 Host，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-FAIL` / `CTR-ITEM-05-114` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptFail`：008-SIGHT → 已有 `failProductFunctionPreparation`。**不覆盖** Host execute、012 整页 |
| 已完成前置 | `WO-ITEM-05-008-STOP` / `008-SIGHT` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-HALT`](./WO-ITEM-05-008-HALT.md) 已 `done`；下一主链路 [`WO-ITEM-03-012-C`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-C.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` SIGHT + 已有 fail-preparation；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-STOP / 008-SIGHT | **closed** |
| `02` 012 Host / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

prepare 已 durable 后，调用方可在 Host 之前失败收口：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，fail=0
- TIE 后 fail：inspect `failed`，errorCode 为闭集 007-O 码，execute=0
- 未 stamp：`RECONCILIATION_REQUIRED`，fail=0
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`
- 不发明 `terminalFingerprint`

### 1.1 非目标

execute / Host / 改 `transitions.ts`；改 SIGHT / fail 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation}`。`operation.failProductFunctionPreparation` 已有。Attempt 仍 `prepared` 时可 fail。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptFail({ operation })
fail({ operationRef, terminalFingerprint, errorCode, idempotencyKey })
→ 008-SIGHT project
→ operation.failProductFunctionPreparation({
     operationRef, attemptRef, terminalFingerprint, errorCode, idempotencyKey
   })
→ failed handle
```

errorCode 只接受已有 007-O 闭集。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-STOP.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-FAIL.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-fail.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-fail.test.ts
```

禁止改 SIGHT / `transitions.ts` / fail 产品文件。数字字面不得下划线。不发明 digest。

factory `{operation}`。四键。

## 5. Contract

### CTR-ITEM-05-114

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-fail.ts#createProductFunctionRunPreparedAttemptFail`。无 public export。

**输入 / 输出：** 四键 → failed handle。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 stamp `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 008-HALT。

**版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

TIE 后 fail → failed，execute=0。extra-key 零 fail。未 stamp reconcile。008-STOP / 008-SIGHT 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-fail.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-stop.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-sight.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

SIGHT 失败不 fail。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
