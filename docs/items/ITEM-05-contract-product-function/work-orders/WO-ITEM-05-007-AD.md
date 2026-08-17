# WO-ITEM-05-007-AD BindingV1 function/contract refs 闭集（无完整 compiler）

> 本页是 ACT-ITEM-05-007 的 **007-AD** 唯一开工入口。实现者只读本页、CTR-ITEM-05-061、已验收 007-AC 与 007 §4.2 / §4.5 已写死句子。不得改 007-AC / `prompt-builder.ts` / exact-ref owner，不得发明 bundle/model encoder，不得从完整 BindingV1 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-AD` / `CTR-ITEM-05-061` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `verifyProductFunctionPreparationBindingFunctionContractRefsV1`：007-AC 六键 + `functionRef` + `inputContractRef` + `outputContractRef` → 一次 007-AC，三 ref 经已有 `canonicalExactRefBytes`，input/output exact 必须不同。**不覆盖** Function/Contract bundle、output validator compiler、model receipt、完整 BindingV1、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-AC` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-AE`](./WO-ITEM-05-007-AE.md) 闭集 fingerprints / deadline digest。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-AC + exact-ref owner + §4.5 same-ref 拒绝；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-AC inputResource + inputValidationReceipt + promptBuilder | **closed**（本页只调一次） |
| `02` `canonicalExactRefBytes` 三 kind | **closed**（`product-function` / `contract` / `contract`；本页不复制 Admin 错误码） |
| `03` §4.5「先拒绝 same input/output exact ref」 | **closed**（kind/id/revision 全等即 `CONTRACT_MISMATCH`） |
| `04` output semantic validator 独立 compiler | **out of scope**（001 `parseSemanticValidator` 未导出，禁止复制） |
| `05` Function/Contract bundle / model receipt | **out of scope**（ITEM-06 整张 FrozenResourceReceipt；03-008 禁止第二 ledger） |
| `06` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-AC 回归 5/5；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 007-AC / `prompt-builder.ts` / `exact-ref.ts`。不实现完整 BindingV1 compiler。不复制 001 `parseSemanticValidator`。

本页不是 `compileProductFunctionPreparationBindingV1`。不得返回 `bindingKind` / `bindingDigest` / 完整 BindingV1。不得读取 bundle row、Function definition 或 Contract schema。

## 1. 功能与目标

BindingV1 已写死 `functionRef`、`inputContractRef`、`outputContractRef`。007 §4.5 已写死：先拒绝 same input/output exact ref。007-AC 已能验证 input + promptBuilder。本刀只收这三枚 top-level refs：

- 外层闭集九键：007-AC 六键 + `functionRef` + `inputContractRef` + `outputContractRef`
- 一次 007-AC
- `functionRef` 一次 `canonicalExactRefBytes(..., "product-function")`
- `inputContractRef` / `outputContractRef` 各一次 `canonicalExactRefBytes(..., "contract")`
- input 与 output 的 `kind`/`id`/`revision` 不得全等
- extra-key / 007-AC error / 非法 ref / 相同 input-output ref：`CONTRACT_MISMATCH`
- 成功返回冻结 `{ inputResource, inputValidationReceipt, promptBuilder, functionRef, inputContractRef, outputContractRef }`

### 1.1 非目标

改 007-AC；复制 001 `parseSemanticValidator`；Function/Contract bundle 对账；model receipt；fingerprint 重算；完整 BindingV1；007 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只调用 007-AC 与已有 exact-ref owner。无 I/O、无 Promise、无 `Date`。

## 3. 架构位置与调用链

```text
verifyProductFunctionPreparationBindingFunctionContractRefsV1(九键)
→ 一次 007-AC(前六键)
→ canonicalExactRefBytes(functionRef, "product-function")
→ canonicalExactRefBytes(inputContractRef, "contract")
→ canonicalExactRefBytes(outputContractRef, "contract")
→ reject same input/output exact ref
→ frozen { inputResource, inputValidationReceipt, promptBuilder, functionRef, inputContractRef, outputContractRef }
```

### 3.1 只读 accepted source

007-AC；007 §4.2 / §4.5；`packages/sdk/src/kernel/admin/exact-ref.ts#canonicalExactRefBytes`。禁止占用 `FX-ITEM-05-001`～`063`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AC.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AD.md
packages/sdk/src/function/domain/prepare-binding-function-contract-refs.ts
packages/sdk/test/fixtures/item-05/prepare-binding-function-contract-refs.v1.json
packages/sdk/test/item-05/prepare-binding-function-contract-refs.test.ts
```

禁止改 007 整页页首；禁止改 007-AC / `prompt-builder.ts` / `exact-ref.ts`。数字字面不得使用下划线。源码不得出现 `callContext`、`ADMIN_INPUT_INVALID`。

`canonicalExactRefBytes` 抛错一律映射为本页 `CONTRACT_MISMATCH`，不得泄漏 Admin 错误码。成功 refs 为 fresh frozen `{ kind, id, revision }`。

## 5. Contract

### CTR-ITEM-05-061

**Surface：** `packages/sdk/src/function/domain/prepare-binding-function-contract-refs.ts#verifyProductFunctionPreparationBindingFunctionContractRefsV1`。无 public export。

**输入 / 输出：** 007-AC 六键 + 三 ref → `{ status:"ok", value:{ inputResource, inputValidationReceipt, promptBuilder, functionRef, inputContractRef, outputContractRef } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。

**稳定错误：** `CONTRACT_MISMATCH`。

**Mock / 消费方：** focused `FX-ITEM-05-064`。后继 output validator / bundle / BindingV1 compiler。

**版本：** `1`。改 007-AC / exact-ref owner / 完整 BindingV1 / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。007-AC 最多一次。三 ref 各最多一次 exact-ref owner。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-binding-function-contract-refs.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-064",contractVersion:1,cases:[...]}`。至少：extra-key。live：三 ref frozen；extra-key / 相同 input-output ref 为 `CONTRACT_MISMATCH`。007-AC 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-binding-function-contract-refs.test.ts packages/sdk/test/item-05/prepare-binding-prompt-builder.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-binding-function-contract-refs.ts packages/sdk/test/fixtures/item-05/prepare-binding-function-contract-refs.v1.json packages/sdk/test/item-05/prepare-binding-function-contract-refs.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改 007-AC、复制 001 validator compiler、完整 BindingV1、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 Domain + focused。
3. 跑 §7。
