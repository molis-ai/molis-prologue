# WO-ITEM-05-007-PIPE Product Function prepared handle + parent pipeline

> 本页是 ACT-ITEM-05-007 的 **007-PIPE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-079、已验收 007-PUT / 007-HALT / 007-P。这是一份可独立观察的编排切片，不是单函数微 WO。不得把 007 / 008 / 04-011 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-PIPE` / `CTR-ITEM-05-079` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionPrepareOutcome`：ready inspect + `binding.object` 无损投影 `PreparedProductFunctionRunV1`。父级组合：begin → stage → Store/CAS → freeze persist → BindingV1 → handle → 同 Store 重启相等。**不覆盖** public facade、body read、008 run、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-PUT` / `007-HALT` / `007-P` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-BEGIN`](./WO-ITEM-05-008-BEGIN.md)。007 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` PUT inspect object + 007 §4.1 handle；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` PUT persist `binding.object` | **closed** |
| `02` HALT cancelled 只读 | **closed** |
| `03` inspect Port | **closed** |
| `04` 007 / 008 / 04-011 / FX-015 | **out of scope** |

## 1. 功能与目标

进程在 PUT 把 BindingV1 写入 Operation 之后，只凭 Operation ref 得到可交给 008 的 prepared handle：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，inspect=0
- ready 且 `binding.object` 在：投影 §4.1 handle，零写
- 同一 Store 新 factory：handle byte-equivalent
- ready 无 object / prepared 未 ready：`RECONCILIATION_REQUIRED`，不 fail
- failed / cancelled：mapped，零写

### 1.1 非目标

public `prepare`；改 PUT/HALT 产品文件；读 input body；008 dispatch；007 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。不 import `session/application`。无 `Date`。不重算 digest，不打开 FrozenResourceReceipt。

## 3. 架构位置与调用链

```text
project({ operationRef })
→ inspect
→ ready + object：投影 handle
→ prepared：RECONCILIATION_REQUIRED
→ failed/cancelled：mapped
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-HALT.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-PIPE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/prepare-product-function-outcome.ts
packages/sdk/test/item-05/prepare-product-function-outcome.test.ts
packages/sdk/test/item-05/prepare-pipeline.test.ts
```

禁止改 PUT/HALT 产品文件；禁止占用 `FX-ITEM-05-015`。数字字面不得下划线。

factory：`{operation}`（须有 inspect）。input 仅 `{operationRef}`。禁止键含 `execute`、`bindingDigest`、`preparedFingerprint`。

handle 必选 own key：

```text
schemaVersion, operationRef, attemptRef, sessionRef,
functionRef, functionFingerprint, functionBundleRef, functionBundleReceiptDigest,
inputContractRef, inputContractFingerprint, outputContractRef, outputContractFingerprint,
contractBundleRef, contractBundleReceiptDigest,
inputResource, inputValidationReceipt, modelResolution, promptBuilder,
operationDeadlineDigest, preparedFingerprint
```

可选：`outputSemanticValidator`（object 有才写）。

从 object 省略：`bindingKind`、`commandFingerprint`、`bindingDigest`、`functionResources`、`contractResources`。

`operationRef` / `attemptRef` 取 inspect live refs。`sessionRef` 取 `inputResource.sessionRef`。`inputResource.operationRef.id` 必须等于 inspect operation id；attempt id 同理。`object.schemaVersion===1`，`object.bindingKind==="product_function_v1"`，`object.bindingDigest===inspect.binding.bindingDigest`，`object.preparedFingerprint===inspect.binding.preparedFingerprint`。对不上 → `RECONCILIATION_REQUIRED`。

## 5. Contract

### CTR-ITEM-05-079

**Surface：** `packages/sdk/src/function/application/prepare-product-function-outcome.ts#createProductFunctionPrepareOutcome`。无 public export。

**输入 / 输出：** `{operationRef}` → ready handle 或 mapped error。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；prepared / 缺 object `RECONCILIATION_REQUIRED`；cancelled `FUNCTION_CANCELLED`。

**Mock / 消费方：** 组合测试：PUT 后 handle；同 Store 重启相等；halt 后不可投影。

**版本：** `1`。信任 caller 拼 handle / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。project 零写。N/A：Host secret。无 JS timer。不自动重放。

## 7. 验收

真实 Operation Store：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，inspect=0
- begin → function_frozen → PUT → project：handle 无 `bindingKind`；`preparedFingerprint` 等于 inspect
- 新 factory 同 Store：handle 相等
- function_frozen 未 PUT：`RECONCILIATION_REQUIRED`，仍 prepared
- halt 后再 project：`FUNCTION_CANCELLED`

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-product-function-outcome.test.ts packages/sdk/test/item-05/prepare-pipeline.test.ts packages/sdk/test/item-05/prepare-product-function-halt.test.ts packages/sdk/test/item-05/prepare-product-function-bind-persist.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

inspect / object 对不上 → `RECONCILIATION_REQUIRED`。不 fail，不自动重放。

## 9. 开工顺序

**最终验收：`ACCEPT`。** focused 6/6；HALT 4/4；PUT 5/5；`ARCHITECTURE_VALID`。主 Session scoped self-review Blocker/P1=`0/0`。007 / 008 / 04-011 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 public prepare / body read / 008 dispatch。不得把 007 整页标 ready。
