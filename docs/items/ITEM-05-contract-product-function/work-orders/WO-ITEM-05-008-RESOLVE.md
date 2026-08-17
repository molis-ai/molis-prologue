# WO-ITEM-05-008-RESOLVE Product Function prompt → ModelInput resolve

> 本页是 ACT-ITEM-05-008 的 **008-RESOLVE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-089、已验收 008-ASSEMBLE / 008-PARSE / 009 resolve。这是一份可独立观察的编排切片：`prompt_persisted` 后 PARSE，再注入已有 `ModelInputService.resolve`。不得发明 `resourceGuardSetDigest`，不得 dispatch，不得把 007 / 008 / 04-011 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-RESOLVE` / `CTR-ITEM-05-089` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPromptResolve`：008-PARSE → 009 `resolve`。**不覆盖** `resourceGuardSetDigest` 新字段、dispatch、ModelCall、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-ASSEMBLE` / `008-PARSE` / `WO-ITEM-03-009` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-RECEIPT`](./WO-ITEM-05-008-RECEIPT.md)。007 / 008 / 04-011 / 03-010 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 008-PARSE + 009 resolve；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-ASSEMBLE | **closed** |
| `02` 008-PARSE / 009 resolve | **closed** |
| `03` resourceGuardSetDigest / dispatch | **out of scope** |
| `04` 007 / 008 / 04-011 / 03-010 / FX-015 | **out of scope** |

## 1. 功能与目标

008 §4.6 `prompt_persisted` 第 4 步：把 durable messages 交给已有 resolve，得到 `ResolvedModelInputV1`。本页不改 009 字段。

- extra-key：`FUNCTION_NOT_EXECUTABLE`，parse/resolve=0
- assemble 后 resolve：inspect 仍 `prompt_persisted`，text-only `bindForUse=0`，`messages` 与 PARSE 相同
- 未 persisted：`RECONCILIATION_REQUIRED`，resolve=0
- 禁止键含 `callback` / `builder` / `Date`
- 不 import `session/application` / `model/domain`

### 1.1 非目标

发明 `resourceGuardSetDigest`；改 009 / ASSEMBLE 产品文件；dispatch；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation / resource / intent / modelInput 注入。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPromptResolve({ operation, resource, intent, modelInput })
resolve({ operationRef, sessionRef, attemptRef, expectedContentDigest })
→ 008-PARSE parse
→ modelInput.resolve({ sessionRef, messages })
→ { stage:"prompt_persisted", operationRef, attemptRef, prompt, messages, resolved }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-ASSEMBLE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-RESOLVE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prompt-resolve.ts
packages/sdk/test/item-05/run-product-function-prompt-resolve.test.ts
```

禁止改 008-ASSEMBLE / 008-PARSE / 009 产品文件。数字字面不得下划线。

factory `{operation,resource,intent,modelInput}`。`intent.parseModelInputIntent` 注入 009-D；`modelInput.resolve` 注入 009。

## 5. Contract

### CTR-ITEM-05-089

**Surface：** `packages/sdk/src/function/application/run-product-function-prompt-resolve.ts#createProductFunctionRunPromptResolve`。无 public export。

**输入 / 输出：** 四键 → `{stage:"prompt_persisted",operationRef,attemptRef,prompt,messages,resolved}`。`resolved` 只投影 009 已有字段。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 persisted `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 dispatch / receiptDigest。

**版本：** `1`。发明 `resourceGuardSetDigest` / dispatch / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host / Provider。N/A：secret。text-only hello 的 `bindForUse=0`。

## 7. 验收

assemble 后 resolve → PARSE 同一 messages，`bindForUse=0`。extra-key 零 resolve。未 persisted `RECONCILIATION_REQUIRED`。008-ASSEMBLE / 008-PARSE 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prompt-resolve.test.ts packages/sdk/test/item-05/run-product-function-prompt-assemble.test.ts packages/sdk/test/item-05/run-product-function-prompt-parse.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

parse 失败不调 resolve。不重调 builder。不自动 dispatch。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 整页保持 blocked。
