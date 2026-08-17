# WO-ITEM-05-007-AE BindingV1 fingerprints / deadline digest 闭集（无完整 compiler）

> 本页是 ACT-ITEM-05-007 的 **007-AE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-062、已验收 007-AD 与 007 §4.2 已写死字段。不得改 007-AD / 007-D / 007-K，不得发明 fingerprint 算法，不得从完整 BindingV1 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-AE` / `CTR-ITEM-05-062` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `verifyProductFunctionPreparationBindingFingerprintsV1`：007-AD 九键 + `functionFingerprint` + `inputContractFingerprint` + `outputContractFingerprint` + `operationDeadlineDigest` → 一次 007-AD，四串只验 `sha256:`+64 lowercase hex。**不覆盖** 重算 007-D/K/B/L、bundle/model、output validator compiler、完整 BindingV1、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-AD` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-001-C`](./WO-ITEM-05-001-C.md) 导出 validator descriptor compiler。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-AD + 已写死 digest 语法；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-AD function/contract refs | **closed**（本页只调一次） |
| `02` BindingV1 四串 digest 语法 | **closed**（`sha256:` + 64 lowercase hex；不重算） |
| `03` Function/Contract definition fingerprint 重算 | **out of scope**（无 detached definition 输入；禁止复制 006/001 compiler） |
| `04` 007-D deadline 预像重算 | **out of scope**（BindingV1 只有 digest，没有 Clock 三元组） |
| `05` prepared/command/binding digest 装配 | **out of scope**（禁止再切 K2+L 薄装配） |
| `06` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-AD 回归 5/5；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 007-AD / 007-D / 007-K。不重算 digest。不实现完整 BindingV1 compiler。

本页不是 `compileProductFunctionPreparationBindingV1`。不得返回 `bindingKind` / `bindingDigest` / `preparedFingerprint` / `commandFingerprint`。不得调用 `digestProductFunctionPrepareDeadlineV1` / `digestProductFunctionPreparedCoreV1`。

## 1. 功能与目标

BindingV1 已写死 `functionFingerprint`、`inputContractFingerprint`、`outputContractFingerprint`、`operationDeadlineDigest`。bundle / definition / Clock 预像仍 blocked，本刀只收这四串字段语法：

- 外层闭集十三键：007-AD 九键 + 四串 digest
- 一次 007-AD
- 四串各自匹配 `^sha256:[a-f0-9]{64}$`
- extra-key / 007-AD error / 非法 digest：`CONTRACT_MISMATCH`
- 成功返回冻结 `{ inputResource, inputValidationReceipt, promptBuilder, functionRef, inputContractRef, outputContractRef, functionFingerprint, inputContractFingerprint, outputContractFingerprint, operationDeadlineDigest }`

### 1.1 非目标

重算任何 digest；改 007-AD / 007-D / 007-K；output validator compiler；bundle / model；完整 BindingV1；007 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只调用 007-AD。无 I/O、无 Promise、无 `Date`。

## 3. 架构位置与调用链

```text
verifyProductFunctionPreparationBindingFingerprintsV1(十三键)
→ 一次 007-AD(前九键)
→ 四串 digest 语法
→ frozen { AD value + 四串 }
```

### 3.1 只读 accepted source

007-AD；007 §4.2 字段名。禁止占用 `FX-ITEM-05-001`～`064`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AD.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AE.md
packages/sdk/src/function/domain/prepare-binding-fingerprints.ts
packages/sdk/test/fixtures/item-05/prepare-binding-fingerprints.v1.json
packages/sdk/test/item-05/prepare-binding-fingerprints.test.ts
```

禁止改 007 整页页首；禁止改 007-AD / 007-D / 007-K / `prompt-builder.ts`。数字字面不得使用下划线。源码不得出现 `callContext`、`ADMIN_INPUT_INVALID`。

四串只做语法闸，不 `JSON.stringify`，不 FRAME/SHA。

## 5. Contract

### CTR-ITEM-05-062

**Surface：** `packages/sdk/src/function/domain/prepare-binding-fingerprints.ts#verifyProductFunctionPreparationBindingFingerprintsV1`。无 public export。

**输入 / 输出：** 007-AD 九键 + 四串 digest → `{ status:"ok", value:{ inputResource, inputValidationReceipt, promptBuilder, functionRef, inputContractRef, outputContractRef, functionFingerprint, inputContractFingerprint, outputContractFingerprint, operationDeadlineDigest } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。

**稳定错误：** `CONTRACT_MISMATCH`。

**Mock / 消费方：** focused `FX-ITEM-05-065`。后继 output validator / bundle / BindingV1 compiler。

**版本：** `1`。改 007-AD / 重算 digest / 完整 BindingV1 / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。007-AD 最多一次。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-binding-fingerprints.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-065",contractVersion:1,cases:[...]}`。至少：extra-key。live：四串 frozen；extra-key / 非法 digest 为 `CONTRACT_MISMATCH`。007-AD 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-binding-fingerprints.test.ts packages/sdk/test/item-05/prepare-binding-function-contract-refs.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-binding-fingerprints.ts packages/sdk/test/fixtures/item-05/prepare-binding-fingerprints.v1.json packages/sdk/test/item-05/prepare-binding-fingerprints.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要重算 digest、完整 BindingV1、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 Domain + focused。
3. 跑 §7。
