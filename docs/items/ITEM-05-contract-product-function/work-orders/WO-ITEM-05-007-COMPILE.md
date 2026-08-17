# WO-ITEM-05-007-COMPILE Product Function BindingV1 compiler（AA–AK）

> 本页是 ACT-ITEM-05-007 的 **007-COMPILE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-075、已验收 007-AA～007-AK。这是一份可独立观察的 BindingV1 对象装配，不是单函数微 WO。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-COMPILE` / `CTR-ITEM-05-075` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileProductFunctionPreparationBindingV1`：一次 007-AK → 冻结 BindingV1（可枚举 own key 闭集）。**不覆盖** persist、inspect 改投影、public facade、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-AA`～`007-AK` / `007-BIND` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-007-PROJ`](./WO-ITEM-05-007-PROJ.md)。007 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` AA–AK 闸链；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` AA–AK 闸链 | **closed** |
| `02` persist BindingV1 进 Operation | **out of scope**（ITEM-04 inspect 仍只投影两 digest） |
| `03` L2 重算 / descriptor encoder | **out of scope**（声称 digest 语法已由 AJ 收；重算归 BIND/S2） |
| `04` 007 整页 / FX-015 | **out of scope** |

## 1. 功能与目标

007 已点名 `compileProductFunctionPreparationBindingV1`。AA–AK 已能对账全部字段，但调用方拿不到一份 **own-key 闭集、可 inspect、不含 `functionEntries`/`contractEntries`** 的 BindingV1。

本刀：

- 输入闭集 = 007-AK 键（含 `functionEntries`/`contractEntries`，可选 `outputSemanticValidator`）
- 一次 `verifyProductFunctionPreparationBindingFreezeEntriesV1`
- 成功 → 冻结 BindingV1：AK value 的投影，own key 固定，不含 entries
- extra-key / AK error → `CONTRACT_MISMATCH`
- 输出可再观察：`Object.keys` 等于 BindingV1 闭集；`functionResources`/`contractResources` 来自 005-C

### 1.1 非目标

改 AA–AK；persist；改 ITEM-04 inspect；重算 `bindingDigest`；descriptor encoder；007 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。只 value-import 007-AK。无 I/O、无 Promise、无 `Date`。不 import `session/application` / `freeze-service`。

## 3. 架构位置与调用链

```text
compileProductFunctionPreparationBindingV1(AK 键)
→ 一次 verifyProductFunctionPreparationBindingFreezeEntriesV1
→ 投影 BindingV1 own keys
→ frozen { status:"ok", value: BindingV1 }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-BIND.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-COMPILE.md
packages/sdk/src/function/domain/prepare-binding-compile.ts
packages/sdk/test/fixtures/item-05/prepare-binding-compile.v1.json
packages/sdk/test/item-05/prepare-binding-compile.test.ts
```

禁止改 007 整页页首；禁止改 AA–AK 产品文件；禁止占用 `FX-ITEM-05-015`。数字字面不得下划线。源码不得出现 `callContext`、`ADMIN_INPUT_INVALID`。

BindingV1 必选 own keys（输出，稳定顺序不要求，集合固定）：

`inputResource`、`inputValidationReceipt`、`promptBuilder`、`functionRef`、`inputContractRef`、`outputContractRef`、`functionFingerprint`、`inputContractFingerprint`、`outputContractFingerprint`、`operationDeadlineDigest`、`functionBundleRef`、`functionBundleReceiptDigest`、`contractBundleRef`、`contractBundleReceiptDigest`、`modelResolution`、`schemaVersion`、`bindingKind`、`commandFingerprint`、`preparedFingerprint`、`bindingDigest`、`functionResources`、`contractResources`。

可选：`outputSemanticValidator`。输出不得有 `functionEntries`、`contractEntries`、`sessionRef`、`operationRef`、`attemptRef`。

## 5. Contract

### CTR-ITEM-05-075

**Surface：** `packages/sdk/src/function/domain/prepare-binding-compile.ts#compileProductFunctionPreparationBindingV1`。无 public export。

**输入 / 输出：** 007-AK 闭集 → `{ status:"ok", value: BindingV1 }` 或 `{ status:"error", code:"CONTRACT_MISMATCH" }`。

**稳定错误：** 仅 `CONTRACT_MISMATCH`。

**Mock / 消费方：** focused `FX-ITEM-05-074`。后继 007 inspect 投影 / 008。

**版本：** `1`。改 AK 输出键 / persist / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。AK 最多一次。无 `Date`。N/A：Host secret。

## 7. 验收

`prepare-binding-compile.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-074",contractVersion:1,cases:[...]}`。至少 extra-key。live：legal → BindingV1 own key 闭集、无 entries；entry fingerprint 错 → `CONTRACT_MISMATCH`。007-AK 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-binding-compile.test.ts packages/sdk/test/item-05/prepare-binding-freeze-entries.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 persist BindingV1、改 inspect 投影、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / ready`。007 整页保持 `incomplete/blocked`。
