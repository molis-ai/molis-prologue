# WO-ITEM-05-007-R ProductFunction recordStage Application（无 callContext）

> 本页是 ACT-ITEM-05-007 的 **007-R** 唯一开工入口。实现者只读本页、CTR-ITEM-05-035、已验收 004-J / 004-K / 003-D / 007-Q。不得改 ITEM-04 source，不得从 callContext、完整 binding 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-R` / `CTR-ITEM-05-035` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `recordStage`：closed 六键 → 一次已有 `recordProductFunctionPreparationStage()`。**不覆盖** callContext、finalize、007 整页 Port |
| 已完成前置 | `WO-ITEM-04-004-J` / `004-K` / `003-D` / `WO-ITEM-05-007-Q` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-R2`](./WO-ITEM-05-007-R2.md) 从 007-Z context 调本页。05-007 整页仍 blocked。不得把它或 008 / 04-011 标 ready |
| 迁移分类 | `适配复用` 已有 004-J/K；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-J/K recordStage CAS | **closed**（本页只调一次，不复制 CAS） |
| `02` 003-D 四邻接 | **closed** |
| `03` callContext / finalize / 007 整页 Port | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-Q 回归 5/5；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 ITEM-04 source。不 value-import `createOperationApplicationService`。不把 receipt 编成 `continue|ready|terminal`。

## 1. 功能与目标

给 05-007 控制序里 freeze/resolve 之后的 durable `recordStage` 一条不带 callContext 的 Application 命令：closed 六键 → 一次已有 `recordProductFunctionPreparationStage()`。

004-K 已在同一函数上放开四邻接。本刀不拆成四页。

用户结果：

- 合法：一次 004-J/K，六键原样转发
- extra-key / 非法 ref / 非法 digest / 非法 key / 非法 stage-fact 字面：`FUNCTION_PREPARE_INPUT_INVALID`，004=0
- 004-J/K 业务错误原样抛出

### 1.1 非目标

callContext / `signal`；finalize / binding；改 ITEM-04；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只 type-import `OperationMutationReceipt` / 方法形状。不改 `operation-service.ts`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareRecordStage({ operationRecordStage })
recordStage({
  operationRef, attemptRef, currentStage, nextStage, fact, stageIdempotencyKey
})
→ closed decode
→ operationRecordStage.recordProductFunctionPreparationStage(same six keys)
→ OperationMutationReceipt
```

不 import `adapters`。不 import ITEM-04 Domain。

### 3.1 只读 accepted source

004-J / 004-K / 003-D；`FUNCTION_PREPARE_INPUT_INVALID`；007-Q factory 形状。禁止占用 `FX-ITEM-05-015`。禁止占用 `FX-ITEM-05-001`～`037`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-R.md
packages/sdk/src/function/application/prepare-record-stage.ts
packages/sdk/test/fixtures/item-05/prepare-record-stage.v1.json
packages/sdk/test/item-05/prepare-record-stage.test.ts
```

禁止改 007 整页页首；禁止改 ITEM-04 source。

闭集：`operationRef`、`attemptRef`、`currentStage`、`nextStage`、`fact`、`stageIdempotencyKey`。`fact` 闭集：`kind`、`ref`、`receiptDigest`。禁止键：`signal`、`binding`、`callback`、`execute`、`Date`、`schemaVersion`、`failureFingerprint`、`errorCode`、`expectedStage`。源码字符串不得出现 `callContext`（extra-key 由闭集拒绝；fixture 可含该键）。

factory 闭集：`operationRecordStage`。非法 factory → `RUNTIME_OPTIONS_INVALID`。必须自有 `recordProductFunctionPreparationStage` 方法。

`operationRef` / `attemptRef` / `fact.ref` 走 `canonicalExactRefBytes`。throw 映射为本页 `FUNCTION_PREPARE_INPUT_INVALID`。源码不得出现 `ADMIN_INPUT_INVALID`。

四邻接只认已写死字面，非法字面本页拒绝，邻接是否匹配当前 prefix 仍由 004-K 裁决：

1. `operation_prepared` → `function_frozen` + `function_bundle` / `frozen-resource-bundle`
2. `function_frozen` → `contracts_frozen` + `contract_bundle` / `frozen-resource-bundle`
3. `contracts_frozen` → `input_persisted` + `input_resource` / `result-resource`
4. `input_persisted` → `model_resolved` + `model_resolution` / `model-resolution-receipt`

`receiptDigest` / `stageIdempotencyKey` 形状与 007-Q 相同：digest 为 `sha256:` + 64 lowercase hex；key 为 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` 且 UTF-8 `1..256`。数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-05-035

**Surface：** `packages/sdk/src/function/application/prepare-record-stage.ts#createProductFunctionPrepareRecordStage` / `recordStage`。无 public export。

**输入 / 输出：** closed 六键 → 已有 `OperationMutationReceipt`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 004-J/K。

**Mock / 消费方：** focused `FX-ITEM-05-038`。后继 05-007 recordStage Port。

**版本：** `1`。callContext / 007 整页 / 改 ITEM-04 进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Host secret。`recordProductFunctionPreparationStage` 最多一次。无 `Date`。

## 7. 验收

`prepare-record-stage.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-038",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 004 且六键原样、非法 nextStage 时 004=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-record-stage.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-record-stage.ts packages/sdk/test/fixtures/item-05/prepare-record-stage.v1.json packages/sdk/test/item-05/prepare-record-stage.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 callContext、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory + recordStage + focused test。
3. 跑 §7。
