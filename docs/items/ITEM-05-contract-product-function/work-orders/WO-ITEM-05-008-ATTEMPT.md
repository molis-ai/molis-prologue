# WO-ITEM-05-008-ATTEMPT Product Function existing-attempt intent

> 本页是 ACT-ITEM-05-008 的 **008-ATTEMPT** 唯一开工入口。实现者只读本页、CTR-ITEM-05-096、已验收 008-HANDLE / 008-PREFLIGHT / 010-D。这是一份可独立观察的编排切片：`prompt_persisted` 后注入 010-D compile，新 Operation/Attempt 计数恒 0。不得 dispatch，不得把 007 / 008 / 04-011 / 03-010 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-ATTEMPT` / `CTR-ITEM-05-096` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptIntent`：HANDLE inspect → 010-D compile。**不覆盖** transport、dispatch、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-HANDLE` / `008-PREFLIGHT` / `WO-ITEM-03-010-D` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-READY`](./WO-ITEM-05-008-READY.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` HANDLE + 010-D；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-HANDLE / 010-D | **closed** |
| `02` 012 transport / dispatch | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-010 / FX-015 | **out of scope** |

## 1. 功能与目标

existing-attempt 编排只编译 intent，不新建 Operation：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，compile=0
- preflight 后：`disposition=existing_attempt`，new counts=0
- 未 `prompt_persisted`：`RECONCILIATION_REQUIRED`，compile=0
- 禁止键含 `prepare` / `callback` / `Date` / `execute`
- 不 import `session/application` / `model/domain`

### 1.1 非目标

dispatch / transport；改 010-D；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation / intent 注入。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptIntent({ operation, intent })
compile({ operationRef, sessionRef, attemptRef, promptContentDigest,
          messageIntentFingerprint, messagesFingerprint, policy })
→ HANDLE project（须 prompt_persisted）
→ intent.compilePreparedAttemptModelCall
→ { disposition:"existing_attempt", newOperationCount:0, newAttemptCount:0 }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-HANDLE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-ATTEMPT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-intent.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-intent.test.ts
```

禁止改 010-D / HANDLE 产品文件。数字字面不得下划线。

factory `{operation,intent}`。`intent.compilePreparedAttemptModelCall` 注入 010-D。

## 5. Contract

### CTR-ITEM-05-096

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-intent.ts#createProductFunctionRunPreparedAttemptIntent`。无 public export。

**输入 / 输出：** 七键 → `{disposition:"existing_attempt",newOperationCount:0,newAttemptCount:0}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 persisted `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 transport。

**版本：** `1`。dispatch / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host / Provider。N/A：secret。

## 7. 验收

preflight 后 compile → new counts=0。extra-key 零 compile。未 persisted `RECONCILIATION_REQUIRED`。008-HANDLE / 010-D 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-intent.test.ts packages/sdk/test/item-05/run-product-function-prompt-handle.test.ts packages/sdk/test/item-03/prepared-attempt-model-call.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

compile 失败不新建 Attempt。不自动 dispatch。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-010 整页保持 blocked。
