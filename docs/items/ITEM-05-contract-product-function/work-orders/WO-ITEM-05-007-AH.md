# WO-ITEM-05-007-AH BindingV1 modelResolution 闭集（无第二 ledger）

> 本页是 ACT-ITEM-05-007 的 **007-AH** 唯一开工入口。实现者只读本页、CTR-ITEM-05-066、已验收 007-AG 与 03 `parseModelResolutionReceipt`。不得改 007-AG / `resolution.ts`，不得发明 `ExactRef<"model-resolution-receipt">`，不得复制 receipt digest 算法，不得从完整 BindingV1 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-AH` / `CTR-ITEM-05-066` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `verifyProductFunctionPreparationBindingModelResolutionV1`：007-AG 键 + `modelResolution` → 一次 007-AG + 一次 `parseModelResolutionReceipt`；session/operation exact。**不覆盖** 第二 ledger、entry 对账、完整 BindingV1、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-AG` / `WO-ITEM-03-008` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-AI`](./WO-ITEM-05-007-AI.md) 闭集 schemaVersion / bindingKind。05-007 / 06-008 / 06-010 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-AG + 03 `parseModelResolutionReceipt`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-AG BindingV1 前段 | **closed**（本页只调一次） |
| `02` 03 `parseModelResolutionReceipt` | **closed**（本页只调一次；digest 复算归 03） |
| `03` §4.2 Model receipt session/operation 一致 | **closed**（receipt 必须带 operationRef 且与外层 exact） |
| `04` `ExactRef<"model-resolution-receipt">` / 第二 ledger | **out of scope**（03-008 禁止；本页不发明） |
| `05` Function/Contract bundle entry 对账 | **out of scope** |
| `06` 05-007 / 04-011 / 06-008 / 06-010 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-AG 回归 5/5；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 06-008 / 06-010 整页仍 blocked。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 / 06-008 / 06-010 整页标 ready。不改 007-AG / `resolution.ts`。不发明第二 ledger。

本页不是 `compileProductFunctionPreparationBindingV1`。不得返回 `bindingKind` / `bindingDigest`。不得复制 `computeResolutionReceiptDigest` 进产品文件。

## 1. 功能与目标

BindingV1 已写死 `modelResolution: ModelResolutionReceiptV1`。03 已导出 `parseModelResolutionReceipt`（含 digest 复算）。本刀只收这一嵌套对象：

- 外层：007-AG 必选键 + `modelResolution`；`outputSemanticValidator` 仍可缺
- 一次 007-AG（不含 `modelResolution`）
- 一次 `parseModelResolutionReceipt(modelResolution)`
- 03 抛 `MODEL_INPUT_INVALID` → `CONTRACT_MISMATCH`
- 解析后 `sessionRef` 与外层 session exact；`operationRef` 必须存在且与外层 operation exact
- extra-key / 007-AG error / 缺 operationRef / ref 不等：`CONTRACT_MISMATCH`
- 成功返回冻结 AG value + `modelResolution`（03 返回的 frozen 对象）

### 1.1 非目标

改 03；第二 ledger；`ExactRef<"model-resolution-receipt">`；bundle entry；完整 BindingV1；007 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只 value-import 03 `parseModelResolutionReceipt`。无 I/O、无 Promise、无 `Date`。不改 `resolution.ts`。

## 3. 架构位置与调用链

```text
verifyProductFunctionPreparationBindingModelResolutionV1(AG键 + modelResolution)
→ 一次 007-AG(AG键)
→ parseModelResolutionReceipt(modelResolution)
→ session/operation exact
→ frozen { AG value, modelResolution }
```

### 3.1 只读 accepted source

007-AG；`packages/sdk/src/model/domain/resolution.ts#parseModelResolutionReceipt`。禁止占用 `FX-ITEM-05-001`～`068`（含 `015`）。测试文件可用已导出 `computeResolutionReceiptDigest` 铸造 live 输入，产品源码不得调用它。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AG.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AH.md
packages/sdk/src/function/domain/prepare-binding-model-resolution.ts
packages/sdk/test/fixtures/item-05/prepare-binding-model-resolution.v1.json
packages/sdk/test/item-05/prepare-binding-model-resolution.test.ts
```

禁止改 007 整页页首；禁止改 007-AG / `resolution.ts`。数字字面不得使用下划线。源码不得出现 `callContext`、`ADMIN_INPUT_INVALID`、`model-resolution-receipt`、`computeResolutionReceiptDigest`。

识别 03 失败：`code==="MODEL_INPUT_INVALID"`，再映射为本页 `CONTRACT_MISMATCH`。

## 5. Contract

### CTR-ITEM-05-066

**Surface：** `packages/sdk/src/function/domain/prepare-binding-model-resolution.ts#verifyProductFunctionPreparationBindingModelResolutionV1`。无 public export。

**输入 / 输出：** 007-AG 键 + `modelResolution` → `{ status:"ok", value:{ ...AG, modelResolution } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。

**稳定错误：** `CONTRACT_MISMATCH`。

**Mock / 消费方：** focused `FX-ITEM-05-069`。后继 BindingV1 compiler。

**版本：** `1`。改 007-AG / 03 parser / 第二 ledger / 完整 BindingV1 / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。007-AG 与 03 parser 各最多一次。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-binding-model-resolution.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-069",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 03 parser，session/operation exact，返回 frozen `modelResolution`；extra-key / session 不等为 `CONTRACT_MISMATCH`。007-AG 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-binding-model-resolution.test.ts packages/sdk/test/item-05/prepare-binding-bundle-refs.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-binding-model-resolution.ts packages/sdk/test/fixtures/item-05/prepare-binding-model-resolution.v1.json packages/sdk/test/item-05/prepare-binding-model-resolution.test.ts
```

DoD：仅本切片；007 / 06-008 / 06-010 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改 03 parser、发明第二 ledger、完整 BindingV1、或把 007 / 06-008 / 06-010 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 Domain + focused。
3. 跑 §7。
