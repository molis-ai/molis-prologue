# WO-ITEM-05-007-S2 finalize 从 L2 装配两 digest（无 callContext）

> 本页是 ACT-ITEM-05-007 的 **007-S2** 唯一开工入口。实现者只读本页、CTR-ITEM-05-046、已验收 007-L2 / 007-S / 004-P。不得改 ITEM-04 source，不得改 007-S 六键，不得从 callContext 或完整 BindingV1 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-S2` / `CTR-ITEM-05-046` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `finalizePreparationBindingAssembled`：007-L2 同键 + `expectedStage` + `stageIdempotencyKey` → 一次 L2 + 一次 007-S 六键。**不覆盖** 完整 BindingV1、callContext、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-L2` / `WO-ITEM-05-007-S` / `WO-ITEM-04-004-P` `done/accepted` |
| 直接后继 | 完整 binding 对象 / callContext / 007 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 已有 L2 + 007-S；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-L2 装配 | **closed** |
| `02` 007-S / 004-P 六键 CAS | **closed**（本页只调一次） |
| `03` 完整 BindingV1 / callContext | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 4/4；007-S 回归 5/5；007-L2 回归 5/5；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 007-S 六键。不装配完整 BindingV1。不带 callContext。

## 1. 功能与目标

007-S 仍只吃已算好的两 digest。L2 已能从 core 键算出它们。本刀给一条不带 callContext 的装配 finalize：

- 闭集 = L2 键 + `expectedStage` + `stageIdempotencyKey`
- 一次 `assembleProductFunctionPreparationBindingDigestV1`
- 一次 `finalizeProductFunctionPreparationBinding({ operationRef, attemptRef, expectedStage, bindingDigest, preparedFingerprint, stageIdempotencyKey })`
- extra-key / 非法 ref / `expectedStage` 非 `model_resolved` / 非法 key：`FUNCTION_PREPARE_INPUT_INVALID`，L2=0，004-P=0
- L2 error → `FUNCTION_PREPARE_INPUT_INVALID`，004-P=0
- 004-P 业务错误原样抛出

### 1.1 非目标

改 007-S 六键；完整 BindingV1；callContext；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。可 value-import L2。只 type-import `OperationMutationReceipt`。不改 `operation-service.ts` / `prepare-finalize-binding.ts`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareFinalizeBindingAssemble({ operationFinalizeBinding })
finalizePreparationBindingAssembled(L2 键 + expectedStage + stageIdempotencyKey)
→ closed decode
→ assembleProductFunctionPreparationBindingDigestV1(L2 键)
→ finalizeProductFunctionPreparationBinding(007-S 六键)
```

### 3.1 只读 accepted source

007-L2；007-S；004-P。禁止占用 `FX-ITEM-05-001`～`048`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-L2.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-S.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-S2.md
packages/sdk/src/function/application/prepare-finalize-binding-assemble.ts
packages/sdk/test/fixtures/item-05/prepare-finalize-binding-assemble.v1.json
packages/sdk/test/item-05/prepare-finalize-binding-assemble.test.ts
```

禁止改 007 整页页首；禁止改 ITEM-04 source；禁止改 007-S 源码。

闭集：L2 全部键 + `expectedStage` + `stageIdempotencyKey`。禁止键：`binding`、`bindingDigest`、`preparedFingerprint`、`preparedCoreBytes`、`signal`、`callback`、`execute`、`Date`、`schemaVersion`。源码字符串不得出现 `callContext`。数字字面不得使用下划线。

factory 闭集：`operationFinalizeBinding`。必须自有 `finalizeProductFunctionPreparationBinding`。非法 factory → `RUNTIME_OPTIONS_INVALID`。

`expectedStage` 只认 `model_resolved`。`stageIdempotencyKey`：`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` 且 UTF-8 `1..256`。refs 走 `canonicalExactRefBytes`。源码不得出现 `ADMIN_INPUT_INVALID`。

## 5. Contract

### CTR-ITEM-05-046

**Surface：** `packages/sdk/src/function/application/prepare-finalize-binding-assemble.ts#createProductFunctionPrepareFinalizeBindingAssemble` / `finalizePreparationBindingAssembled`。无 public export。

**输入 / 输出：** L2 键 + `expectedStage` + `stageIdempotencyKey` → 已有 `OperationMutationReceipt`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 004-P。

**Mock / 消费方：** focused `FX-ITEM-05-049`。后继 007 整页 orchestrator。

**版本：** `1`。完整 BindingV1 / callContext / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。L2 最多一次；004-P 最多一次。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-finalize-binding-assemble.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-049",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 L2 + 一次 004-P，六键中两 digest 来自 L2；extra-key 时 L2=0 且 004-P=0。007-S 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-finalize-binding-assemble.test.ts packages/sdk/test/item-05/prepare-finalize-binding.test.ts packages/sdk/test/item-05/prepare-binding-assemble.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-finalize-binding-assemble.ts packages/sdk/test/fixtures/item-05/prepare-finalize-binding-assemble.v1.json packages/sdk/test/item-05/prepare-finalize-binding-assemble.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要完整 BindingV1、`callContext`、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory + focused。
3. 跑 §7。
