# WO-ITEM-05-008-CONFIRM Product Function existing-attempt confirm

> 本页是 ACT-ITEM-05-008 的 **008-CONFIRM** 唯一开工入口。实现者只读本页、CTR-ITEM-05-099、已验收 008-RECORD / 008-HANDLE。这是一份可独立观察的编排切片：只凭 Operation ref 投影 same handle，且必须带 durable `run.attempt` 三键。不得发明 `ProductFunctionResult`，不得 dispatch，不得把 007 / 008 / 04-011 / 03-010 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-CONFIRM` / `CTR-ITEM-05-099` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptConfirm`：inspect → handle + `run.attempt`。**不覆盖** result 正文、dispatch、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-RECORD` / `008-HANDLE` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-SEAL`](./WO-ITEM-05-008-SEAL.md)、[`WO-ITEM-05-008-SPLICE`](./WO-ITEM-05-008-SPLICE.md) 与 [`WO-ITEM-05-008-FUSE`](./WO-ITEM-05-008-FUSE.md) 已 `done`；官方 010-I 后继 [`WO-ITEM-05-008-WELD`](./WO-ITEM-05-008-WELD.md) 已冻 `ready/ready`。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` HANDLE + 004-AH inspect；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-RECORD / 008-HANDLE | **closed** |
| `02` ProductFunctionResult / dispatch | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-010 / FX-015 | **out of scope** |

## 1. 功能与目标

existing-attempt 必须能只凭 Operation ref 确认已经 durable：

- extra-key：`FUNCTION_NOT_EXECUTABLE`
- RECORD 后：`outcome=resume`，`stage=ready`，`runStage=prompt_persisted`，`attempt` 三键
- 仅 READY / 未 record：`RECONCILIATION_REQUIRED`
- 禁止键含 `callback` / `Date` / `execute` / `dispatch`
- 不 import `session/application` / `model/domain`

### 1.1 非目标

发明 result codec；dispatch；改 HANDLE / RECORD 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation 注入。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptConfirm({ operation })
project({ operationRef })
→ inspect
→ { schemaVersion:1, outcome, stage, operationRef, attemptRef, runStage,
    attempt:{disposition:"existing_attempt",newOperationCount:0,newAttemptCount:0} }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-RECORD.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-CONFIRM.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-confirm.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-confirm.test.ts
```

禁止改 HANDLE / RECORD 产品文件。数字字面不得下划线。

factory `{operation}`。一键 `operationRef`。`run.attempt` 缺失则 reconcile。

## 5. Contract

### CTR-ITEM-05-099

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-confirm.ts#createProductFunctionRunPreparedAttemptConfirm`。无 public export。

**输入 / 输出：** 一键 → HANDLE 字段 + `attempt` 三键。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 record `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 transport。

**版本：** `1`。发明 result 正文 / dispatch / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host / Provider。N/A：secret。

## 7. 验收

RECORD 后 project → `runStage=prompt_persisted` 且 `attempt` 三键。extra-key。仅 READY `RECONCILIATION_REQUIRED`。008-RECORD / 008-HANDLE 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-confirm.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-record.test.ts packages/sdk/test/item-05/run-product-function-prompt-handle.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

inspect 失败不 invent handle。不自动 dispatch。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-010 整页保持 blocked。
