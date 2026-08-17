# WO-ITEM-05-008-HANDLE Product Function run handle 投影

> 本页是 ACT-ITEM-05-008 的 **008-HANDLE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-095、已验收 008-PREFLIGHT / 008-BEGIN inspect。这是一份可独立观察的编排切片：`prompt_persisted` 后只凭 Operation ref 投影 same handle。不得发明 `ProductFunctionResult`，不得 dispatch，不得把 007 / 008 / 04-011 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-HANDLE` / `CTR-ITEM-05-095` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPromptHandle`：inspect → closed handle。**不覆盖** result 正文、dispatch、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-PREFLIGHT` / `008-BEGIN` `done/accepted` |
| 直接后继 | [`WO-ITEM-03-010-D`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-D.md)。007 / 008 / 04-011 / 03-010 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 已有 inspect；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-PREFLIGHT inspect | **closed** |
| `02` ProductFunctionResult / dispatch | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-010 / FX-015 | **out of scope** |

## 1. 功能与目标

008：run command accepted 后后续只回 same handle。本页先投影可观察四元组：

- extra-key：`FUNCTION_NOT_EXECUTABLE`
- preflight 后：`outcome=resume`，`stage=ready`，`run.stage=prompt_persisted`
- 未 begin-run：`RECONCILIATION_REQUIRED`
- 禁止键含 `callback` / `Date` / `execute`
- 不 import `session/application` / `model/domain`

### 1.1 非目标

发明 result codec；dispatch；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation 注入。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPromptHandle({ operation })
project({ operationRef })
→ inspect
→ { schemaVersion:1, outcome, stage, operationRef, attemptRef, runStage }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PREFLIGHT.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-HANDLE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prompt-handle.ts
packages/sdk/test/item-05/run-product-function-prompt-handle.test.ts
```

禁止改 PREFLIGHT 产品文件。数字字面不得下划线。

factory `{operation}`。一键 `operationRef`。

## 5. Contract

### CTR-ITEM-05-095

**Surface：** `packages/sdk/src/function/application/run-product-function-prompt-handle.ts#createProductFunctionRunPromptHandle`。无 public export。

**输入 / 输出：** 一键 → `{schemaVersion:1,outcome,stage,operationRef,attemptRef,runStage}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；无 run `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 dispatch / result。

**版本：** `1`。发明 result 正文 / dispatch / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host / Provider。N/A：secret。

## 7. 验收

preflight 后 project → `runStage=prompt_persisted`。extra-key。未 begin-run `RECONCILIATION_REQUIRED`。008-PREFLIGHT 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prompt-handle.test.ts packages/sdk/test/item-05/run-product-function-prompt-preflight.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

inspect 失败不 invent handle。不自动 dispatch。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 整页保持 blocked。
