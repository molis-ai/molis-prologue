# WO-ITEM-05-008-ENCODE Product Function prompt intent encode

> 本页是 ACT-ITEM-05-008 的 **008-ENCODE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-086、已验收 008-WRITE / 009-D / 008-PARSE。这是一份可独立观察的编排切片：fence 后把 `messages` 经 009-D compile 再交给 008-WRITE。不得调用 PromptBuilder，不得把 007 / 008 / 04-011 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-ENCODE` / `CTR-ITEM-05-086` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPromptEncode`：009-D compile → 008-WRITE persist。**不覆盖** PromptBuilder、dispatch、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-WRITE` / `WO-ITEM-03-009-D` / `008-PARSE` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-BUILD`](./WO-ITEM-05-008-BUILD.md)。007 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 009-D + 008-WRITE；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 009-D compile | **closed** |
| `02` 008-WRITE persist | **closed** |
| `03` PromptBuilder / dispatch | **out of scope** |
| `04` 007 / 008 / 04-011 / FX-015 | **out of scope** |

## 1. 功能与目标

caller 不再手写 `sourceHex`。fence 后交 messages，05 负责 compile 再落正文：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，compile/write=0
- 非法 messages：mapped `MODEL_INPUT_INVALID` → 007 映射
- fenced 后 encode：008-PARSE 读回同一 messages
- 未 fenced：`RECONCILIATION_REQUIRED`，write=0
- 禁止键含 `callback` / `builder` / `sourceHex`
- 不 import `session/application` / `model/domain`

### 1.1 非目标

调用 PromptBuilder；改 009-D / 008-WRITE 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation / resource / intent 注入。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPromptEncode({ operation, resource, intent })
persist({ operationRef, expectedStage:"builder_invocation_fenced", sessionRef,
          resourceId, messages, promptFactDigest, writeIdempotencyKey, stageIdempotencyKey })
→ intent.compileModelInputIntent
→ 008-WRITE persist(sourceHex/fingerprint from compile)
→ { stage, operationRef, attemptRef, prompt, messages, resourceRef, contentDigest }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PARSE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-ENCODE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prompt-encode.ts
packages/sdk/test/item-05/run-product-function-prompt-encode.test.ts
```

禁止改 009-D / 008-WRITE 产品文件。数字字面不得下划线。

factory `{operation,resource,intent}`。`intent.compileModelInputIntent` 注入 009-D。

## 5. Contract

### CTR-ITEM-05-086

**Surface：** `packages/sdk/src/function/application/run-product-function-prompt-encode.ts#createProductFunctionRunPromptEncode`。无 public export。

**输入 / 输出：** 八键 → `{stage:"prompt_persisted",operationRef,attemptRef,prompt,messages,resourceRef,contentDigest}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；非法 messages 走 007 映射；未 fenced `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 builder。

**版本：** `1`。调用 builder / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 callback。N/A：Host secret。

## 7. 验收

fence 后 persist messages → 008-PARSE 同一 messages。extra-key 零写。未 fenced `RECONCILIATION_REQUIRED`。008-PARSE / 009-D 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prompt-encode.test.ts packages/sdk/test/item-05/run-product-function-prompt-parse.test.ts packages/sdk/test/item-03/model-input-intent.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

compile 失败不写 Resource。不重调 builder。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 整页保持 blocked。
