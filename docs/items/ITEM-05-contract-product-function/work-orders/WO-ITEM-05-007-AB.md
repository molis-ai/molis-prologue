# WO-ITEM-05-007-AB BindingV1 inputValidationReceipt 对 valueFingerprint/bytes（无完整 compiler）

> 本页是 ACT-ITEM-05-007 的 **007-AB** 唯一开工入口。实现者只读本页、CTR-ITEM-05-059、已验收 007-AA 与 007 §4.2 / WO-002 valid receipt 十二键。不得改 007-AA / 007-E / `schema-validation.ts`，不得发明 validation `receiptDigest` 算法，不得从完整 BindingV1 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-AB` / `CTR-ITEM-05-059` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `verifyProductFunctionPreparationBindingInputValidationV1`：007-AA 四键 + valid 十二键 `inputValidationReceipt` → 一次 007-AA，再对账 `canonicalJsonUtf8Bytes` / `valueFingerprint`。**不覆盖** 重算 WO-002 digest、完整 BindingV1、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-AA` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-AC`](./WO-ITEM-05-007-AC.md) 闭集 `promptBuilder`。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-AA + WO-002 valid 十二键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-AA `inputResource` 十一键 + 007-E | **closed**（本页只调一次） |
| `02` WO-002 valid receipt 十二键 | **closed**（`outcome=valid` 形状已写死） |
| `03` §4.2 input receipt 与 value fingerprint / byte count 一致 | **closed**（本页只做字段 exact，不发明 digest） |
| `04` WO-002 `validationReceiptDigest` 导出 / 重算 | **out of scope**（无独立 owner export，禁止复制） |
| `05` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；007-AA 回归 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不重算 WO-002 digest。不实现完整 BindingV1 compiler。

本页不是 `compileProductFunctionPreparationBindingV1`。不得返回 `bindingKind` / `bindingDigest`。不得 `JSON.stringify` receipt。

## 1. 功能与目标

007 §4.2 已写死：input receipt 与 resource 的 value fingerprint、byte count 一致。WO-002 valid receipt 已写死十二键。007-AA 已能验证 `inputResource`。本刀只收这一扇对账：

- 外层闭集五键：`sessionRef`、`operationRef`、`attemptRef`、`inputResource`、`inputValidationReceipt`
- 一次 `verifyProductFunctionPreparationBindingInputResourceV1`（007-AA 前四键）
- `inputValidationReceipt` 闭集十二键：`schemaVersion`、`outcome`、`completedStage`、`definitionFingerprint`、`schemaFingerprint`、`limitsFingerprint`、`canonicalJsonUtf8Bytes`、`valueFingerprint`、`issues`、`issuesTruncated`、`issuesDigest`、`receiptDigest`
- 字面：`schemaVersion===1`、`outcome==="valid"`、`completedStage==="schema"`、`issuesTruncated===false`
- `issues` 必须是 `Array.prototype` 空数组（`length===0`）
- 三 fingerprint + `issuesDigest` + `receiptDigest`：只验 `sha256:` + 64 lowercase hex，**不重算**
- `Object.is(canonicalJsonUtf8Bytes, inputResource.canonicalJsonUtf8Bytes)`
- `valueFingerprint === inputResource.valueFingerprint`
- extra-key / 007-AA error / 非法字面 / 字节或 fingerprint 不等：`CONTRACT_MISMATCH`
- 成功返回冻结 `{ inputResource, inputValidationReceipt }`

### 1.1 非目标

复制 WO-002 FRAME/SHA；改 `schema-validation.ts`；完整 BindingV1；bundle / model 对账；007 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只调用已验收 007-AA。无 I/O、无 Promise、无 `Date`。compiler standalone 用 `CONTRACT_MISMATCH`。

WO-002 `receiptDigest` 算法仍归 `validateJsonValueV1` owner；本页没有第二 export 可调，因此禁止复制预像。

## 3. 架构位置与调用链

```text
verifyProductFunctionPreparationBindingInputValidationV1(五键)
→ 一次 007-AA(前四键)
→ closed decode inputValidationReceipt
→ 字面 + 空 issues
→ bytes/valueFingerprint exact
→ frozen { inputResource, inputValidationReceipt }
```

### 3.1 只读 accepted source

007-AA；WO-002 valid receipt 十二键；007 §4.2。禁止占用 `FX-ITEM-05-001`～`061`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AA.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AB.md
packages/sdk/src/function/domain/prepare-binding-input-validation.ts
packages/sdk/test/fixtures/item-05/prepare-binding-input-validation.v1.json
packages/sdk/test/item-05/prepare-binding-input-validation.test.ts
```

禁止改 007 整页页首；禁止改 007-AA / 007-E / `schema-validation.ts`。数字字面不得使用下划线。源码不得出现 `callContext`、`ADMIN_INPUT_INVALID`。

## 5. Contract

### CTR-ITEM-05-059

**Surface：** `packages/sdk/src/function/domain/prepare-binding-input-validation.ts#verifyProductFunctionPreparationBindingInputValidationV1`。无 public export。

**输入 / 输出：** 007-AA 四键 + valid 十二键 → `{ status:"ok", value:{ inputResource, inputValidationReceipt } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。

**稳定错误：** `CONTRACT_MISMATCH`。

**Mock / 消费方：** focused `FX-ITEM-05-062`。后继 bundle/model 对账 / BindingV1 compiler。

**版本：** `1`。改 007-AA / 复制 WO-002 digest / 完整 BindingV1 / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。007-AA 最多一次。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-binding-input-validation.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-062",contractVersion:1,cases:[...]}`。至少：extra-key。live：007-AA ok 且 bytes/fingerprint exact，返回冻结两对象；extra-key / 不等 bytes / 不等 fingerprint / `outcome!=="valid"` 为 `CONTRACT_MISMATCH`。007-AA 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-binding-input-validation.test.ts packages/sdk/test/item-05/prepare-binding-input-resource.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-binding-input-validation.ts packages/sdk/test/fixtures/item-05/prepare-binding-input-validation.v1.json packages/sdk/test/item-05/prepare-binding-input-validation.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要复制 WO-002 digest、完整 BindingV1、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 Domain + focused。
3. 跑 §7。
