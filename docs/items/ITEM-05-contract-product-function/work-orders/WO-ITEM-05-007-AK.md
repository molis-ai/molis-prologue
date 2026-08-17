# WO-ITEM-05-007-AK BindingV1 freeze-entry 对账（消费 06-005-C）

> 本页是 ACT-ITEM-05-007 的 **007-AK** 唯一开工入口。实现者只读本页、CTR-ITEM-05-069、已验收 007-AJ 与 06-005-C。不得改 007-AJ / 005-C / `freeze-service.ts`，不得复制 receipt FRAME/SHA，不得从完整 BindingV1 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-AK` / `CTR-ITEM-05-069` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `verifyProductFunctionPreparationBindingFreezeEntriesV1`：007-AJ 键 + `functionEntries` + `contractEntries` → 一次 007-AJ + 一次 06-005-C。**不覆盖** persist、receiptDigest、完整 BindingV1、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-AJ` / `WO-ITEM-06-005-C` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-ORCH`](./WO-ITEM-05-007-ORCH.md) 组合已有 Ports。persist / bundle snapshot / 完整 BindingV1 / 007 / 06-008 / 06-010 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-AJ + 06-005-C；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-AJ BindingV1 字段闸 | **closed**（本页只调一次） |
| `02` 06-005-C 1+2 entry 对账 | **closed**（本页只调一次） |
| `03` FrozenResourceReceipt 整张 / receiptDigest | **out of scope** |
| `04` 007-B/K/L 重算 | **out of scope** |
| `05` 05-007 / 04-011 / 06-008 / 06-010 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-AJ 回归 5/5；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 06-008 / 06-010 整页仍 blocked。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 / 06-008 / 06-010 整页标 ready。不改 007-AJ / 005-C / `freeze-service.ts`。不打开 FrozenResourceReceipt。

本页不是 `compileProductFunctionPreparationBindingV1`。005-C `status!=="ok"` 映射为本页 `CONTRACT_MISMATCH`。产品源码不得出现 `ADMIN_INPUT_INVALID`。

## 1. 功能与目标

007-AJ 已收 BindingV1 字段。06-005-C 已能对账 1+2 `{ref,expectedFingerprint}`。本刀把 BindingV1 的 function/contract ref+fingerprint 交给 005-C：

- 外层：007-AJ 必选键 + `functionEntries` + `contractEntries`；`outputSemanticValidator` 仍可缺
- 一次 007-AJ（不含两数组）
- 一次 005-C：AJ 的三 ref / 三 fingerprint + 两数组
- 005-C error / extra-key / 007-AJ error：`CONTRACT_MISMATCH`
- 成功返回冻结 AJ value + `{ functionResources, contractResources }`

### 1.1 非目标

改 007-AJ / 005-C；persist；receiptDigest；完整 BindingV1；007 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只调用 007-AJ 与 06-005-C。无 I/O、无 Promise、无 `Date`。不 import `freeze-service.ts`。

## 3. 架构位置与调用链

```text
verifyProductFunctionPreparationBindingFreezeEntriesV1(AJ键 + 两数组)
→ 一次 007-AJ(AJ键)
→ verifyProductFunctionPrepareFreezeEntriesV1(三 ref/三 fingerprint + 两数组)
→ frozen { AJ value, functionResources, contractResources }
```

### 3.1 只读 accepted source

007-AJ；06-005-C。禁止占用 `FX-ITEM-05-001`～`071`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AJ.md
docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-005-C.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AK.md
packages/sdk/src/function/domain/prepare-binding-freeze-entries.ts
packages/sdk/test/fixtures/item-05/prepare-binding-freeze-entries.v1.json
packages/sdk/test/item-05/prepare-binding-freeze-entries.test.ts
```

禁止改 007 整页页首；禁止改 007-AJ / 005-C / `freeze-service.ts`。数字字面不得使用下划线。源码不得出现 `callContext`、`ADMIN_INPUT_INVALID`、`model-resolution-receipt`。

005-C 失败只看 `status!=="ok"`，映射为本页 `CONTRACT_MISMATCH`。

## 5. Contract

### CTR-ITEM-05-069

**Surface：** `packages/sdk/src/function/domain/prepare-binding-freeze-entries.ts#verifyProductFunctionPreparationBindingFreezeEntriesV1`。无 public export。

**输入 / 输出：** 007-AJ 键 + 两数组 → `{ status:"ok", value:{ ...AJ, functionResources, contractResources } }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。

**稳定错误：** `CONTRACT_MISMATCH`。

**Mock / 消费方：** focused `FX-ITEM-05-072`。后继 BindingV1 compiler。

**版本：** `1`。改 007-AJ / 005-C / 完整 BindingV1 / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。007-AJ 与 005-C 各最多一次。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-binding-freeze-entries.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-072",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 005-C，1+2 frozen；extra-key / fingerprint 不等为 `CONTRACT_MISMATCH`。007-AJ 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-binding-freeze-entries.test.ts packages/sdk/test/item-05/prepare-binding-claimed-digests.test.ts
git diff --check -- packages/sdk/src/function/domain/prepare-binding-freeze-entries.ts packages/sdk/test/fixtures/item-05/prepare-binding-freeze-entries.v1.json packages/sdk/test/item-05/prepare-binding-freeze-entries.test.ts
```

DoD：仅本切片；007 / 06-008 / 06-010 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改 005-C、freeze-service、完整 BindingV1、或把 007 / 06-008 / 06-010 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 Domain + focused。
3. 跑 §7。
