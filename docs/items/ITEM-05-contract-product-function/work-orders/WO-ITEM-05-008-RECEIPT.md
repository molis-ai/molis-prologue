# WO-ITEM-05-008-RECEIPT Product Function prompt-intent receiptDigest

> 本页是 ACT-ITEM-05-008 的 **008-RECEIPT** 唯一开工入口。实现者只读本页、CTR-ITEM-05-090、已验收 008-RESOLVE / 008-RECOVER、以及 008 § promptIntentReceiptDigest 预像。这是一份可独立观察的编排切片：`prompt_persisted` 后 recover，再按 **已写死** 的 008 receipt 预像算出 `receiptDigest`。不得另发明预像，不得 dispatch，不得把 007 / 008 / 04-011 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-RECEIPT` / `CTR-ITEM-05-090` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `digestProductFunctionPromptIntentReceiptV1` + Application `createProductFunctionRunPromptReceipt`：008-RECOVER → 008 预像。**不覆盖** `promptFactDigest` 重算、dispatch、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-RESOLVE` / `008-RECOVER` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-FACT`](./WO-ITEM-05-008-FACT.md)。007 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 008-RECOVER + kernel SHA/FRAME/exact-ref；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-RECOVER | **closed** |
| `02` 008 receipt 预像 | **closed**（本页逐字消费，不另写算法） |
| `03` promptFactDigest / dispatch | **out of scope** |
| `04` 007 / 008 / 04-011 / FX-015 | **out of scope** |

## 1. 功能与目标

008 §3.6 / receipt 预像：正文已落后，必须能从 closed refs 得到同一 `receiptDigest`。

- extra-key：`FUNCTION_NOT_EXECUTABLE`，recover=0
- assemble 后 digest：同一 write-time refs 两次相等；`canonicalUtf8Bytes === bytes.byteLength`
- 未 persisted：`RECONCILIATION_REQUIRED`
- write-time `operationRef` / `attemptRef` 进入预像；live inspect 只用 `operationRef`
- 禁止键含 `callback` / `Date` / `promptFactDigest`
- 不 import `session/application` / `model/domain`

### 1.1 非目标

重算 `promptFactDigest`；改 004-AG / 007-K；dispatch；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation / resource 注入。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPromptReceipt({ operation, resource })
digest({ operationRef, sessionRef, attemptRef, expectedContentDigest, writeOperationRef })
→ 008-RECOVER recover(operationRef live, attemptRef write-time)
→ digestProductFunctionPromptIntentReceiptV1({
     resourceRef, sessionRef, operationRef: writeOperationRef, attemptRef,
     canonicalUtf8Bytes: bytes.byteLength, messageIntentFingerprint, contentDigest
   })
→ SHA256("prologue-product-function-prompt-intent-receipt-v1\0" || FRAME(core))
   core = "prologue-product-function-prompt-intent-resource-v1\0"
     || FRAME(resourceRef) || FRAME(sessionRef) || FRAME(writeOperationRef) || FRAME(attemptRef)
     || FRAME("product_function_prompt_intent")
     || FRAME("application/vnd.prologue.model-input-intent-v1+json")
     || FRAME(canonicalUtf8Bytes) || FRAME(messageIntentFingerprint) || FRAME(contentDigest)
→ { stage:"prompt_persisted", operationRef, attemptRef, prompt, receiptDigest, canonicalUtf8Bytes }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-RESOLVE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-RECEIPT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/domain/prompt-intent-receipt.ts
packages/sdk/src/function/application/run-product-function-prompt-receipt.ts
packages/sdk/test/item-05/run-product-function-prompt-receipt.test.ts
```

禁止改 007-K / 004-AG / 008-RECOVER 产品文件。数字字面不得下划线。

factory `{operation,resource}`。FRAME / `canonicalExactRefBytes` / `canonicalSafeIntegerDecimalBytes` / `sha256Digest` 复用 kernel，与 `prepare-input-receipt.ts` 同构。

## 5. Contract

### CTR-ITEM-05-090

**Surface：** `packages/sdk/src/function/domain/prompt-intent-receipt.ts#digestProductFunctionPromptIntentReceiptV1` 与 `packages/sdk/src/function/application/run-product-function-prompt-receipt.ts#createProductFunctionRunPromptReceipt`。无 public export。

**输入 / 输出：** 五键 → `{stage:"prompt_persisted",operationRef,attemptRef,prompt,receiptDigest,canonicalUtf8Bytes}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 persisted `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 promptFactDigest / dispatch。

**版本：** `1`。另写预像 / dispatch / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host / Provider。N/A：secret。不写 Resource。

## 7. 验收

assemble 后同一 write-time refs 两次 digest 相等。extra-key 零 recover。未 persisted `RECONCILIATION_REQUIRED`。008-RESOLVE / 008-RECOVER 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prompt-receipt.test.ts packages/sdk/test/item-05/run-product-function-prompt-resolve.test.ts packages/sdk/test/item-05/run-product-function-prompt-recover.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

recover 失败不算 digest。不重调 builder。不自动 dispatch。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 整页保持 blocked。
