# WO-ITEM-05-007-AC BindingV1 promptBuilder 闭集（无完整 compiler）

> 本页是 ACT-ITEM-05-007 的 **007-AC** 唯一开工入口。实现者只读本页、CTR-ITEM-05-060、已验收 007-AB 与 005 `compilePromptBuilderDescriptorV1`。不得改 007-AB / `prompt-builder.ts`，不得发明 descriptor encoder，不得从完整 BindingV1 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-AC` / `CTR-ITEM-05-060` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `verifyProductFunctionPreparationBindingPromptBuilderV1`：007-AB 五键 + `promptBuilder` → 一次 007-AB + 一次 `compilePromptBuilderDescriptorV1`。**不覆盖** 完整 BindingV1、output validator、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-AB` / `WO-ITEM-05-005` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-AD`](./WO-ITEM-05-007-AD.md) 闭集 function/contract refs。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-AB + 005 descriptor compiler；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-AB inputResource + inputValidationReceipt | **closed**（本页只调一次） |
| `02` 005 `compilePromptBuilderDescriptorV1` 四键 | **closed**（本页只调一次，不复制 binding fingerprint） |
| `03` output semantic validator / bundle / model | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-AB 回归 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 007-AB / `prompt-builder.ts`。不实现完整 BindingV1 compiler。不调用 `promptBuilderBindingFingerprintV1`。

本页不是 `compileProductFunctionPreparationBindingV1`。不得返回 `bindingKind` / `bindingDigest`。不得调用 `promptBuilderBindingFingerprintV1`（那是 attachment slot，不是 BindingV1 字段）。

## 1. 功能与目标

BindingV1 已写死 `promptBuilder: PromptBuilderDescriptorV1`。005 已写死四键 compiler。本刀只收这一字段：

- 外层闭集六键：007-AB 五键 + `promptBuilder`
- 一次 007-AB
- 一次 `compilePromptBuilderDescriptorV1(promptBuilder)`
- compiler 返回 syntax error（`PROMPT_BUILDER_DESCRIPTOR_INVALID`）或非四键成功对象 → `CONTRACT_MISMATCH`
- extra-key / 007-AB error：`CONTRACT_MISMATCH`
- 成功返回冻结 `{ inputResource, inputValidationReceipt, promptBuilder }`

### 1.1 非目标

改 005；binding fingerprint；output validator；完整 BindingV1；007 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只调用 007-AB 与 005 compiler。无 I/O、无 Promise、无 `Date`。

## 3. 架构位置与调用链

```text
verifyProductFunctionPreparationBindingPromptBuilderV1(六键)
→ 一次 007-AB(前五键)
→ compilePromptBuilderDescriptorV1(promptBuilder)
→ frozen { inputResource, inputValidationReceipt, promptBuilder }
```

### 3.1 只读 accepted source

007-AB；005 descriptor compiler。禁止占用 `FX-ITEM-05-001`～`062`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AB.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AC.md
packages/sdk/src/function/domain/prepare-binding-prompt-builder.ts
packages/sdk/test/fixtures/item-05/prepare-binding-prompt-builder.v1.json
packages/sdk/test/item-05/prepare-binding-prompt-builder.test.ts
```

禁止改 007 整页页首；禁止改 007-AB / `prompt-builder.ts`。数字字面不得使用下划线。源码不得出现 `callContext`、`ADMIN_INPUT_INVALID`。

成功对象只认 `kind==="prompt_builder_v1"` 且自有四键。syntax error 用已有 `code==="PROMPT_BUILDER_DESCRIPTOR_INVALID"` 识别，再映射为本页 `CONTRACT_MISMATCH`。

## 5. Contract

### CTR-ITEM-05-060

**Surface：** `packages/sdk/src/function/domain/prepare-binding-prompt-builder.ts#verifyProductFunctionPreparationBindingPromptBuilderV1`。无 public export。

**输入 / 输出：** 007-AB 五键 + `promptBuilder` → `{ status:"ok", value:{ inputResource, inputValidationReceipt, promptBuilder } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。

**稳定错误：** `CONTRACT_MISMATCH`。

**Mock / 消费方：** focused `FX-ITEM-05-063`。后继 output validator / BindingV1 compiler。

**版本：** `1`。改 007-AB / 005 compiler / 完整 BindingV1 / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。007-AB 与 005 compiler 各最多一次。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-binding-prompt-builder.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-063",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 005 compiler，四键 frozen；extra-key / 非法 kind 为 `CONTRACT_MISMATCH`。007-AB 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-binding-prompt-builder.test.ts packages/sdk/test/item-05/prepare-binding-input-validation.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-binding-prompt-builder.ts packages/sdk/test/fixtures/item-05/prepare-binding-prompt-builder.v1.json packages/sdk/test/item-05/prepare-binding-prompt-builder.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改 005、完整 BindingV1、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 Domain + focused。
3. 跑 §7。
