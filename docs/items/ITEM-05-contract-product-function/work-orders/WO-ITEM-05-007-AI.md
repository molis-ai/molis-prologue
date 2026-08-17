# WO-ITEM-05-007-AI BindingV1 schemaVersion / bindingKind 闭集（无完整 compiler）

> 本页是 ACT-ITEM-05-007 的 **007-AI** 唯一开工入口。实现者只读本页、CTR-ITEM-05-067、已验收 007-AH 与 007 §4.2 已写死字面。不得改 007-AH / `resolution.ts`，不得重算 `commandFingerprint` / `preparedFingerprint` / `bindingDigest`，不得从完整 BindingV1 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-AI` / `CTR-ITEM-05-067` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `verifyProductFunctionPreparationBindingSchemaKindV1`：007-AH 键 + `schemaVersion` + `bindingKind` → 一次 007-AH；只认 `schemaVersion===1` 且 `bindingKind==="product_function_v1"`。**不覆盖** digest 重算、bundle entry、完整 BindingV1、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-AH` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-AJ`](./WO-ITEM-05-007-AJ.md) 闭集 claimed digests。05-007 / 06-008 / 06-010 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-AH + §4.2 两字面；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-AH BindingV1 前段 | **closed**（本页只调一次） |
| `02` §4.2 `schemaVersion: 1` / `bindingKind: "product_function_v1"` | **closed**（本页只验字面） |
| `03` prepared/command/binding digest 重算 | **out of scope**（禁止再切 K2+L 薄装配） |
| `04` Function/Contract bundle entry | **out of scope** |
| `05` 05-007 / 04-011 / 06-008 / 06-010 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-AH 回归 5/5；007-AG 回归 5/5；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 06-008 / 06-010 整页仍 blocked。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 / 06-008 / 06-010 整页标 ready。不改 007-AH。不重算 digest。不实现完整 BindingV1 compiler。

本页不是 `compileProductFunctionPreparationBindingV1`。不得返回或重算 `commandFingerprint` / `preparedFingerprint` / `bindingDigest`。不得发明第二 ledger。

## 1. 功能与目标

BindingV1 已写死 `schemaVersion: 1` 与 `bindingKind: "product_function_v1"`。007-AH 已收 modelResolution。本刀只收这两字面：

- 外层：007-AH 必选键 + `schemaVersion` + `bindingKind`；`outputSemanticValidator` 仍可缺
- 一次 007-AH（不含这两键）
- `schemaVersion === 1`（`Object.is`）
- `bindingKind === "product_function_v1"`
- extra-key / 007-AH error / 非法字面：`CONTRACT_MISMATCH`
- 成功返回冻结 AH value + `{ schemaVersion: 1, bindingKind: "product_function_v1" }`

### 1.1 非目标

改 007-AH；digest 重算；bundle entry；完整 BindingV1；007 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只调用 007-AH。无 I/O、无 Promise、无 `Date`。

## 3. 架构位置与调用链

```text
verifyProductFunctionPreparationBindingSchemaKindV1(AH键 + schemaVersion + bindingKind)
→ 一次 007-AH(AH键)
→ schemaVersion===1
→ bindingKind==="product_function_v1"
→ frozen { AH value, schemaVersion, bindingKind }
```

### 3.1 只读 accepted source

007-AH；007 §4.2。禁止占用 `FX-ITEM-05-001`～`069`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AH.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AI.md
packages/sdk/src/function/domain/prepare-binding-schema-kind.ts
packages/sdk/test/fixtures/item-05/prepare-binding-schema-kind.v1.json
packages/sdk/test/item-05/prepare-binding-schema-kind.test.ts
```

禁止改 007 整页页首；禁止改 007-AH / `resolution.ts` / `freeze-service.ts`。数字字面不得使用下划线。源码不得出现 `callContext`、`ADMIN_INPUT_INVALID`、`model-resolution-receipt`。

## 5. Contract

### CTR-ITEM-05-067

**Surface：** `packages/sdk/src/function/domain/prepare-binding-schema-kind.ts#verifyProductFunctionPreparationBindingSchemaKindV1`。无 public export。

**输入 / 输出：** 007-AH 键 + 两字面 → `{ status:"ok", value:{ ...AH, schemaVersion: 1, bindingKind: "product_function_v1" } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。

**稳定错误：** `CONTRACT_MISMATCH`。

**Mock / 消费方：** focused `FX-ITEM-05-070`。后继 BindingV1 compiler。

**版本：** `1`。改 007-AH / 完整 BindingV1 / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。007-AH 最多一次。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-binding-schema-kind.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-070",contractVersion:1,cases:[...]}`。至少：extra-key。live：两字面 frozen；extra-key / 非法 bindingKind 为 `CONTRACT_MISMATCH`。007-AH 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-binding-schema-kind.test.ts packages/sdk/test/item-05/prepare-binding-model-resolution.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-binding-schema-kind.ts packages/sdk/test/fixtures/item-05/prepare-binding-schema-kind.v1.json packages/sdk/test/item-05/prepare-binding-schema-kind.test.ts
```

DoD：仅本切片；007 / 06-008 / 06-010 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要重算 digest、完整 BindingV1、或把 007 / 06-008 / 06-010 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 Domain + focused。
3. 跑 §7。
