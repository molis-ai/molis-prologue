# WO-ITEM-05-008-ASSEMBLE Product Function builder→encode 一次编排

> 本页是 ACT-ITEM-05-008 的 **008-ASSEMBLE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-088、已验收 008-BUILD / 008-ENCODE。这是一份可独立观察的编排切片：fence 后一次 `build` 再 `encode`，inspect `prompt_persisted`。不得把 007 / 008 / 04-011 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-ASSEMBLE` / `CTR-ITEM-05-088` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPromptAssemble`：008-BUILD → 008-ENCODE。**不覆盖** dispatch、ModelCall、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-BUILD` / `008-ENCODE` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-RESOLVE`](./WO-ITEM-05-008-RESOLVE.md)。007 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 008-BUILD + 008-ENCODE；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-BUILD | **closed** |
| `02` 008-ENCODE | **closed** |
| `03` ModelCall / dispatch | **out of scope** |
| `04` 007 / 008 / 04-011 / FX-015 | **out of scope** |

## 1. 功能与目标

fence 之后一条编排走完 builder 和正文：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，build=0，write=0
- fenced 后 assemble：build=1，inspect `prompt_persisted`，PARSE 同一 messages
- 同 factory 再调：build=0（BUILD 缓存），encode 走 008-WRITE replay
- 新 factory、无 prompt：`RECONCILIATION_REQUIRED`，build=0
- 禁止键含 `callback` / `sourceHex` / `Date`
- 不 import `session/application` / `model/domain`

### 1.1 非目标

dispatch；改 BUILD/ENCODE 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation / resource / intent / builder 注入。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPromptAssemble({ operation, resource, intent, builder })
persist({ operationRef, expectedStage, sessionRef, resourceId, context,
          promptFactDigest, writeIdempotencyKey, stageIdempotencyKey })
→ 008-BUILD invoke
→ 008-ENCODE persist(messages)
→ { stage:"prompt_persisted", operationRef, attemptRef, prompt, messages, resourceRef, contentDigest }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-BUILD.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-ASSEMBLE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prompt-assemble.ts
packages/sdk/test/item-05/run-product-function-prompt-assemble.test.ts
```

禁止改 008-BUILD / 008-ENCODE 产品文件。数字字面不得下划线。

factory `{operation,resource,intent,builder}`。

## 5. Contract

### CTR-ITEM-05-088

**Surface：** `packages/sdk/src/function/application/run-product-function-prompt-assemble.ts#createProductFunctionRunPromptAssemble`。无 public export。

**输入 / 输出：** 八键 → `{stage:"prompt_persisted",operationRef,attemptRef,prompt,messages,resourceRef,contentDigest}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；新实例无 prompt `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 dispatch。

**版本：** `1`。自动重调 builder / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

fence 后 assemble → PARSE 同一 messages，build=1。再调 build=0。新 factory 不重调。extra-key 零 build/write。008-BUILD / 008-ENCODE 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prompt-assemble.test.ts packages/sdk/test/item-05/run-product-function-prompt-build.test.ts packages/sdk/test/item-05/run-product-function-prompt-encode.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

BUILD 失败不写 Resource。不自动 second assemble。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 整页保持 blocked。
