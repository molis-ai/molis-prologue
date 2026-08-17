# WO-ITEM-05-008-FACT Product Function promptFactDigest

> 本页是 ACT-ITEM-05-008 的 **008-FACT** 唯一开工入口。实现者只读本页、CTR-ITEM-05-091、已验收 008-RECEIPT / 008-FENCE、以及 008 § promptFactDigest 预像。这是一份可独立观察的编排切片：`prompt_persisted` 后用 fence `invocationFingerprint` 与 008-RECEIPT core/digest，按 **已写死** 预像算出 `promptFactDigest`。不得另发明预像，不得改 004-AG 去比对 caller digest，不得 dispatch，不得把 007 / 008 / 04-011 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-FACT` / `CTR-ITEM-05-091` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `digestProductFunctionPromptFactV1` + Application `createProductFunctionRunPromptFact`：inspect fence fingerprint + 008-RECEIPT → 008 预像。**不覆盖** 改 004-AG、dispatch、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-RECEIPT` / `008-FENCE` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-PACKAGE`](./WO-ITEM-05-008-PACKAGE.md)。007 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 008-RECEIPT + inspect invocationFingerprint；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-RECEIPT | **closed** |
| `02` 008 fact 预像 | **closed**（本页逐字消费） |
| `03` 004-AG 比对 / dispatch | **out of scope** |
| `04` 007 / 008 / 04-011 / FX-015 | **out of scope** |

## 1. 功能与目标

008 已写死：

`promptFactDigest = SHA256("prologue-product-function-prompt-fact-v1\0" || FRAME(invocationFingerprint) || FRAME(receiptCore) || FRAME(receiptDigest) || FRAME(messageIntentFingerprint))`

- extra-key：`FUNCTION_NOT_EXECUTABLE`
- assemble 后两次 digest 相等，并带 `receiptDigest`
- 未 persisted / 未 fenced：`RECONCILIATION_REQUIRED`
- 不改 004-AG，不要求 stored `promptFactDigest` 等于本页结果
- 禁止键含 `callback` / `Date` / `promptFactDigest`
- 不 import `session/application` / `model/domain`

### 1.1 非目标

改 004-AG / 007-K；dispatch；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation / resource 注入。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPromptFact({ operation, resource })
digest({ operationRef, sessionRef, attemptRef, expectedContentDigest, writeOperationRef })
→ inspect invocationFingerprint
→ 008-RECEIPT digest
→ digestProductFunctionPromptFactV1
→ { stage:"prompt_persisted", promptFactDigest, receiptDigest, invocationFingerprint }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-RECEIPT.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-FACT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/domain/prompt-intent-receipt.ts
packages/sdk/src/function/application/run-product-function-prompt-fact.ts
packages/sdk/test/item-05/run-product-function-prompt-fact.test.ts
```

可在 `prompt-intent-receipt.ts` 导出 core bytes 供 fact 预像 `FRAME(receiptCore)`，不得改 008-RECEIPT 产品文件语义。数字字面不得下划线。

## 5. Contract

### CTR-ITEM-05-091

**Surface：** `digestProductFunctionPromptFactV1` 与 `createProductFunctionRunPromptFact`。无 public export。

**输入 / 输出：** 五键 → `{stage:"prompt_persisted",promptFactDigest,receiptDigest,invocationFingerprint}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 persisted `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 dispatch。

**版本：** `1`。另写预像 / 改 004-AG 比对 / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host / Provider。N/A：secret。不写 Resource。

## 7. 验收

assemble 后两次 fact digest 相等。extra-key 零写。未 persisted `RECONCILIATION_REQUIRED`。008-RECEIPT 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prompt-fact.test.ts packages/sdk/test/item-05/run-product-function-prompt-receipt.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

receipt 失败不算 fact。不重调 builder。不自动改 stored prompt fact。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 整页保持 blocked。
