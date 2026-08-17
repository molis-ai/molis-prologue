# WO-ITEM-05-008-PROMPT Product Function recordPrompt 编排

> 本页是 ACT-ITEM-05-008 的 **008-PROMPT** 唯一开工入口。实现者只读本页、CTR-ITEM-05-082、已验收 004-AG / 008-FENCE。这是一份可独立观察的编排切片，不是单函数微 WO。不得把 007 / 008 / 04-011 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-PROMPT` / `CTR-ITEM-05-082` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPrompt`：注入 04 recordPrompt/inspect，把 `builder_invocation_fenced` 编到 `prompt_persisted`。**不覆盖** Resource 正文 write、PromptBuilder 调用、public `run`、008 整页 |
| 已完成前置 | `WO-ITEM-04-004-AG` / `008-FENCE` `done/accepted` |
| 直接后继 | [`WO-ITEM-04-007-K`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-007-K.md)。007 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-AG + 008-FENCE 映射；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-AG recordPrompt | **closed** |
| `02` 008-FENCE fence 编排 | **closed** |
| `03` body writer / codec / builder | **out of scope** |
| `04` 007 / 008 / 04-011 / FX-015 | **out of scope** |

## 1. 功能与目标

fence 之后，05 负责把 prompt-intent receipt 记到同一 Operation：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，record=0
- fenced 后 persist：inspect `run.stage=prompt_persisted`，prompt 四键对齐
- same key replay 仍 persisted
- 未 fenced：`RECONCILIATION_REQUIRED`
- 禁止键含 `callback` / `builder` / `sourceHex`
- 不 import `session/application`

### 1.1 非目标

写 Resource 正文；调用 PromptBuilder；改 004-AG；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation 由 composition 注入。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPrompt({ operation })
persist({ operationRef, expectedStage:"builder_invocation_fenced",
          resourceRef, contentDigest, messageIntentFingerprint, promptFactDigest,
          stageIdempotencyKey })
→ operation.recordProductFunctionPrompt
→ inspect run.stage===prompt_persisted
→ { stage, operationRef, attemptRef, prompt }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-FENCE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PROMPT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prompt.ts
packages/sdk/test/item-05/run-product-function-prompt.test.ts
```

禁止改 004-AG / 008-FENCE 产品文件；禁止占用 `FX-ITEM-05-015`。数字字面不得下划线。

factory `{operation}` 须有 `recordProductFunctionPrompt` 与 `inspectProductFunctionPreparation`。04 `{code}` 走已有 007 source 映射。

## 5. Contract

### CTR-ITEM-05-082

**Surface：** `packages/sdk/src/function/application/run-product-function-prompt.ts#createProductFunctionRunPrompt`。无 public export。

**输入 / 输出：** 七键 → `{stage:"prompt_persisted",operationRef,attemptRef,prompt}` 或 mapped error。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 fenced `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 body writer。

**版本：** `1`。写正文 / 调用 builder / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 callback，不写正文。N/A：Host secret。

## 7. 验收

008-FENCE 后 persist → inspect `prompt_persisted`。extra-key 零 record。未 fenced `RECONCILIATION_REQUIRED`。004-AG / 008-FENCE 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prompt.test.ts packages/sdk/test/item-04/product-function-prompt-persist.test.ts packages/sdk/test/item-05/run-product-function-fence.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

04 抛错按映射返回。不自动 second persist。不重调 builder。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 整页保持 blocked。
