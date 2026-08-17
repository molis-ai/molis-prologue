# WO-ITEM-05-008-WRITE Product Function prompt body 编排

> 本页是 ACT-ITEM-05-008 的 **008-WRITE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-083、已验收 007-K / 008-PROMPT。这是一份可独立观察的编排切片：fence 之后先确认 `builder_invocation_fenced`，再写 007-K 正文，再走 008-PROMPT record。不得发明 codec，不得计算 receiptDigest，不得把 007 / 008 / 04-011 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-WRITE` / `CTR-ITEM-05-083` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPromptWrite`：inspect fenced → 007-K write → 008-PROMPT record → `prompt_persisted`。**不覆盖** codec、PromptBuilder、receiptDigest、public `run`、008 整页 |
| 已完成前置 | `WO-ITEM-04-007-K` / `008-PROMPT` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-RECOVER`](./WO-ITEM-05-008-RECOVER.md)。007 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-K + 008-PROMPT；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-K body write | **closed** |
| `02` 008-PROMPT record 编排 | **closed** |
| `03` codec / receiptDigest / builder | **out of scope** |
| `04` 007 / 008 / 04-011 / FX-015 | **out of scope** |

## 1. 功能与目标

fence 之后，05 负责让 Operation 记下的 resourceRef 真的有正文：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，write=0，record=0
- 未 fenced：先 inspect，`RECONCILIATION_REQUIRED`，write=0
- fenced 后 write+record：inspect `prompt_persisted`，recover/read 与 source 相同
- 禁止键含 `callback` / `builder` / `receiptDigest`
- 不 import `session/application`

### 1.1 非目标

codec；计算 008 `receiptDigest`；调用 PromptBuilder；改 007-K / 008-PROMPT；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation / resource 由 composition 注入。无 `Date`。先 inspect 再 write，避免未 fenced 留下孤儿正文。

## 3. 架构位置与调用链

```text
createProductFunctionRunPromptWrite({ operation, resource })
persist({ operationRef, expectedStage:"builder_invocation_fenced", sessionRef,
          resourceId, sourceHex, canonicalUtf8Bytes, messageIntentFingerprint,
          promptFactDigest, writeIdempotencyKey, stageIdempotencyKey })
→ inspect run.stage===builder_invocation_fenced
→ resource.writePromptIntent
→ operation.recordProductFunctionPrompt
→ inspect run.stage===prompt_persisted
→ { stage, operationRef, attemptRef, prompt, resourceRef, contentDigest }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PROMPT.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-WRITE.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-007-K.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prompt-write.ts
packages/sdk/test/item-05/run-product-function-prompt-write.test.ts
```

禁止改 007-K / 008-PROMPT 产品文件；禁止占用 `FX-ITEM-05-015`。数字字面不得下划线。

factory `{operation,resource}` 须有 `inspectProductFunctionPreparation`、`recordProductFunctionPrompt`、`writePromptIntent`。04 `{code}` 走已有 007 source 映射。

## 5. Contract

### CTR-ITEM-05-083

**Surface：** `packages/sdk/src/function/application/run-product-function-prompt-write.ts#createProductFunctionRunPromptWrite`。无 public export。

**输入 / 输出：** 十键 → `{stage:"prompt_persisted",operationRef,attemptRef,prompt,resourceRef,contentDigest}` 或 mapped error。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 fenced `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 codec / builder。

**版本：** `1`。codec / 调用 builder / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 callback，不 parse messages。N/A：Host secret。

## 7. 验收

008-FENCE 后 persist → inspect `prompt_persisted`，007-K recover/read 同一 bytes。extra-key 零写。未 fenced `RECONCILIATION_REQUIRED` 且 write=0。007-K / 008-PROMPT 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prompt-write.test.ts packages/sdk/test/item-04/prompt-intent-resource.test.ts packages/sdk/test/item-05/run-product-function-prompt.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

04 抛错按映射返回。不自动 second write。不重调 builder。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 整页保持 blocked。
