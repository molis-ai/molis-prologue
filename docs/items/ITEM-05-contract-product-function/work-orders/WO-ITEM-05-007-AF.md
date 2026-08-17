# WO-ITEM-05-007-AF BindingV1 optional outputSemanticValidator（无完整 compiler）

> 本页是 ACT-ITEM-05-007 的 **007-AF** 唯一开工入口。实现者只读本页、CTR-ITEM-05-064、已验收 007-AE 与 001-C compiler。不得改 007-AE / `parseSemanticValidator`，不得发明第二 parser，不得从完整 BindingV1 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-AF` / `CTR-ITEM-05-064` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `verifyProductFunctionPreparationBindingOutputValidatorV1`：007-AE 十三键 + 可选 `outputSemanticValidator` → 一次 007-AE；若该键存在则一次 001-C。**不覆盖** bundle/model、完整 BindingV1、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-AE` / `WO-ITEM-05-001-C` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-AG`](./WO-ITEM-05-007-AG.md) 闭集 bundle refs。05-007 / 06-008 / 06-010 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-AE + 001-C；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-AE refs + fingerprints | **closed**（本页只调一次） |
| `02` 001-C descriptor compiler | **closed**（本页只调一次，不复制 parser） |
| `03` Function/Contract bundle / model receipt | **out of scope** |
| `04` prepared/command/binding digest 装配 | **out of scope** |
| `05` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；007-AE 回归 5/5；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 007-AE / 001-C parser 规则。不实现完整 BindingV1 compiler。

本页不是 `compileProductFunctionPreparationBindingV1`。不得返回 `bindingKind` / `bindingDigest`。不得复制 `parseSemanticValidator`。

## 1. 功能与目标

BindingV1 已写死可选 `outputSemanticValidator`。001-C 已导出四键 compiler。本刀只收这一可选字段：

- 外层闭集：007-AE 十三必选键；`outputSemanticValidator` 可缺
- 一次 007-AE（前十三键）
- 若 own key `outputSemanticValidator` 存在：一次 `compileContractSemanticValidatorDescriptorV1`
- 001-C 抛 `CONTRACT_INVALID`（issue `CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID`）或非四键成功对象 → `CONTRACT_MISMATCH`
- extra-key / 007-AE error：`CONTRACT_MISMATCH`
- 成功：冻结 AE 十对象；仅当 validator 存在时带 `outputSemanticValidator` own key（缺省不得写 `undefined`）

### 1.1 非目标

改 001-C / 007-AE；bundle / model；完整 BindingV1；007 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只调用 007-AE 与 001-C。无 I/O、无 Promise、无 `Date`。

## 3. 架构位置与调用链

```text
verifyProductFunctionPreparationBindingOutputValidatorV1(十三键 ± validator)
→ 一次 007-AE(十三键)
→ 若有 outputSemanticValidator：compileContractSemanticValidatorDescriptorV1
→ frozen { AE value [, outputSemanticValidator] }
```

### 3.1 只读 accepted source

007-AE；001-C。禁止占用 `FX-ITEM-05-001`～`066`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-001-C.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AF.md
packages/sdk/src/function/domain/prepare-binding-output-validator.ts
packages/sdk/test/fixtures/item-05/prepare-binding-output-validator.v1.json
packages/sdk/test/item-05/prepare-binding-output-validator.test.ts
```

禁止改 007 整页页首；禁止改 007-AE / `parseSemanticValidator` 规则。数字字面不得使用下划线。源码不得出现 `callContext`、`ADMIN_INPUT_INVALID`。

识别 001-C 失败：`code==="CONTRACT_INVALID"` 且 issue `CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID`，再映射为本页 `CONTRACT_MISMATCH`。

## 5. Contract

### CTR-ITEM-05-064

**Surface：** `packages/sdk/src/function/domain/prepare-binding-output-validator.ts#verifyProductFunctionPreparationBindingOutputValidatorV1`。无 public export。

**输入 / 输出：** 007-AE 十三键 ± `outputSemanticValidator` → `{ status:"ok", value:{ ...AE, outputSemanticValidator? } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。

**稳定错误：** `CONTRACT_MISMATCH`。

**Mock / 消费方：** focused `FX-ITEM-05-067`。后继 bundle / BindingV1 compiler。

**版本：** `1`。改 007-AE / 001-C / 完整 BindingV1 / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。007-AE 与 001-C 各最多一次。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-binding-output-validator.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-067",contractVersion:1,cases:[...]}`。至少：extra-key。live：缺省 validator 无该 own key；合法四键 frozen；extra-key / 非法 kind 为 `CONTRACT_MISMATCH`。007-AE 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-binding-output-validator.test.ts packages/sdk/test/item-05/prepare-binding-fingerprints.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-binding-output-validator.ts packages/sdk/test/fixtures/item-05/prepare-binding-output-validator.v1.json packages/sdk/test/item-05/prepare-binding-output-validator.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改 001-C 规则、完整 BindingV1、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 Domain + focused。
3. 跑 §7。
