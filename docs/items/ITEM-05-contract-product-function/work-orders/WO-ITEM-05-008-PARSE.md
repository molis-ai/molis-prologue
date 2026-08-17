# WO-ITEM-05-008-PARSE Product Function prompt intent parse

> 本页是 ACT-ITEM-05-008 的 **008-PARSE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-085、已验收 008-RECOVER / 009-D。这是一份可独立观察的编排切片：`prompt_persisted` 后读回 bytes，再用 009-D parse 成 `ModelMessageInputV1`。不得调用 PromptBuilder，不得把 007 / 008 / 04-011 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-PARSE` / `CTR-ITEM-05-085` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPromptParse`：008-RECOVER bytes + 009-D parse。**不覆盖** PromptBuilder、dispatch、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-RECOVER` / `WO-ITEM-03-009-D` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-ENCODE`](./WO-ITEM-05-008-ENCODE.md)。007 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 008-RECOVER + 009-D；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-RECOVER bytes | **closed** |
| `02` 009-D codec | **closed** |
| `03` PromptBuilder / dispatch | **out of scope** |
| `04` 007 / 008 / 04-011 / FX-015 | **out of scope** |

## 1. 功能与目标

restart 必须能从 Operation 拿出 messages，且不重调 builder：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，read=0
- persisted 后 parse：`messages` 与 compile 前相同
- 未 persisted / fingerprint 不符：`RECONCILIATION_REQUIRED` 或 mapped `FUNCTION_NOT_EXECUTABLE`
- 禁止键含 `callback` / `builder`
- 不 import `session/application`

### 1.1 非目标

调用 PromptBuilder；改 009-D / 008-RECOVER；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation / resource 注入。无 `Date`。009-D fingerprint 不含 session。

## 3. 架构位置与调用链

```text
createProductFunctionRunPromptParse({ operation, resource, intent })
parse({ operationRef, sessionRef, attemptRef, expectedContentDigest })
→ 008-RECOVER recover
→ compile/parse 009-D（source=bytes, expected=inspect.prompt.messageIntentFingerprint）
→ { stage, operationRef, attemptRef, prompt, messages }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-RECOVER.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PARSE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prompt-parse.ts
packages/sdk/test/item-05/run-product-function-prompt-parse.test.ts
```

禁止改 009-D / 008-RECOVER 产品文件。数字字面不得下划线。

factory `{operation,resource,intent}`。`intent.parseModelInputIntent` 注入 009-D，避免 function application import `model/domain`。04/03 `{code}` 走已有 007 source 映射。

## 5. Contract

### CTR-ITEM-05-085

**Surface：** `packages/sdk/src/function/application/run-product-function-prompt-parse.ts#createProductFunctionRunPromptParse`。无 public export。

**输入 / 输出：** 四键 → `{stage:"prompt_persisted",operationRef,attemptRef,prompt,messages}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 persisted `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 builder / dispatch。

**版本：** `1`。调用 builder / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 callback。N/A：Host secret。

## 7. 验收

008-WRITE 后 parse 出同一 messages。extra-key 零 read。未 persisted `RECONCILIATION_REQUIRED`。008-RECOVER / 009-D 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prompt-parse.test.ts packages/sdk/test/item-05/run-product-function-prompt-recover.test.ts packages/sdk/test/item-03/model-input-intent.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

不自动 rewrite。不重调 builder。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 整页保持 blocked。
