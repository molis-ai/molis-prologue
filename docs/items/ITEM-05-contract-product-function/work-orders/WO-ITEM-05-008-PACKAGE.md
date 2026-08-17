# WO-ITEM-05-008-PACKAGE Product Function prompt 一次收口

> 本页是 ACT-ITEM-05-008 的 **008-PACKAGE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-092、已验收 008-ASSEMBLE / 008-RESOLVE / 008-RECEIPT / 008-FACT。这是一份可独立观察的编排切片：fence 后一次 persist 走完 build→encode→resolve→receipt→fact。不得 dispatch，不得发明 `resourceGuardSetDigest`，不得把 007 / 008 / 04-011 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-PACKAGE` / `CTR-ITEM-05-092` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPromptPackage`：008-ASSEMBLE → 008-RESOLVE → 008-RECEIPT → 008-FACT。**不覆盖** dispatch、ModelCall、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-ASSEMBLE` / `008-RESOLVE` / `008-RECEIPT` / `008-FACT` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-POLICY`](./WO-ITEM-05-008-POLICY.md)。007 / 008 / 04-011 / 03-010 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 已验收四刀；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-ASSEMBLE / RESOLVE / RECEIPT / FACT | **closed** |
| `02` dispatch / ModelCall | **out of scope** |
| `03` resourceGuardSetDigest | **out of scope** |
| `04` 007 / 008 / 04-011 / 03-010 / FX-015 | **out of scope** |

## 1. 功能与目标

fence 之后一条编排交出 durable prompt、resolved messages、receiptDigest 与 promptFactDigest：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，build=0
- fenced 后 package：build=1，inspect `prompt_persisted`，PARSE 同一 messages，带 `receiptDigest` / `promptFactDigest`
- 同 factory 再调：build=0
- 新 factory：`RECONCILIATION_REQUIRED`，build=0
- 禁止键含 `callback` / `Date` / `sourceHex`
- 不 import `session/application` / `model/domain`

### 1.1 非目标

dispatch；改四刀产品语义；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation / resource / intent / builder / modelInput 注入。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPromptPackage({ operation, resource, intent, builder, modelInput })
persist({ operationRef, expectedStage, sessionRef, resourceId, context,
          promptFactDigest, writeIdempotencyKey, stageIdempotencyKey })
→ 008-ASSEMBLE persist
→ 008-RESOLVE resolve(write-time attemptRef)
→ 008-RECEIPT digest(writeOperationRef=fence operationRef)
→ 008-FACT digest
→ { stage:"prompt_persisted", operationRef, attemptRef, prompt, messages,
    resolved, resourceRef, contentDigest, receiptDigest, promptFactDigest }
```

`persist.promptFactDigest` 仍是 004-AG caller 键，不要求等于算出的 fact。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-FACT.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PACKAGE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prompt-package.ts
packages/sdk/test/item-05/run-product-function-prompt-package.test.ts
```

禁止改 ASSEMBLE / RESOLVE / RECEIPT / FACT 产品文件语义。数字字面不得下划线。

factory `{operation,resource,intent,builder,modelInput}`。

## 5. Contract

### CTR-ITEM-05-092

**Surface：** `packages/sdk/src/function/application/run-product-function-prompt-package.ts#createProductFunctionRunPromptPackage`。无 public export。

**输入 / 输出：** 八键 → `{stage:"prompt_persisted",operationRef,attemptRef,prompt,messages,resolved,resourceRef,contentDigest,receiptDigest,promptFactDigest}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；新实例 `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 dispatch。

**版本：** `1`。dispatch / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host / Provider。N/A：secret。text-only `bindForUse=0`。

## 7. 验收

fence 后 package → PARSE 同一 messages，build=1，带两个 digest。再调 build=0。新 factory 不重调。extra-key 零 build。四刀回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prompt-package.test.ts packages/sdk/test/item-05/run-product-function-prompt-assemble.test.ts packages/sdk/test/item-05/run-product-function-prompt-resolve.test.ts packages/sdk/test/item-05/run-product-function-prompt-receipt.test.ts packages/sdk/test/item-05/run-product-function-prompt-fact.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

assemble 失败不 resolve。不自动 dispatch。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 整页保持 blocked。
