# WO-ITEM-05-007-O ProductFunction failPreparation Application（无 callContext）

> 本页是 ACT-ITEM-05-007 的 **007-O** 唯一开工入口。实现者只读本页、CTR-ITEM-05-032、已验收 004-R / 003-E。不得改 ITEM-04 source，不得从 callContext、failureFingerprint、source→public 映射或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-O` / `CTR-ITEM-05-032` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `failPreparation`：closed 五键 → 一次已有 `failProductFunctionPreparation()`。**不覆盖** callContext、007-F 重算、inspect、007 整页 Port |
| 已完成前置 | `WO-ITEM-04-004-R` / `WO-ITEM-04-003-F` / `WO-ITEM-05-007-N` `done/accepted` |
| 直接后继 | 05-007 整页仍 blocked。不得把它或 008 / 04-011 标 ready |
| 迁移分类 | `适配复用` 已有 004-R；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-R `failProductFunctionPreparation` | **closed**（本页只调一次，不复制 CAS） |
| `02` 003-F after-record copy | **closed** |
| `03` callContext / 05-007 整页 Port | **out of scope** |
| `04` 007-F fingerprint 重算 / source→public 映射 | **out of scope** |
| `05` inspect fail 投影 / 04-011 / 05-007 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；007-N 回归 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 ITEM-04 source。不 value-import `createOperationApplicationService`。不实现 `recover` / inspect / binding。

## 1. 功能与目标

给 05-007 控制序里 begin 之后的 deterministic deny 一条不带 callContext 的 Application 命令：closed 五键 → 一次已有 `failProductFunctionPreparation()`。

007 §5.2 已写死：begin 之后每个 known failure 先调用 `operation.fail`。本刀不编排 public throw，不重算 007-F `failureFingerprint`，不映射 source→public。

用户结果：

- 合法：一次 `failProductFunctionPreparation()`，五键原样转发
- same key replay 由已有 004-R 决定
- extra-key / 非法 ref / 非法 digest / 非法 key / 未知 errorCode：`FUNCTION_PREPARE_INPUT_INVALID`，004-R=0
- 004-R 业务错误原样抛出

### 1.1 非目标

callContext / `signal`；007-F 重算；source→public 映射；inspect fail 投影；改 ITEM-04；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只 type-import `OperationMutationReceipt` / 方法形状。不 value-import `createOperationApplicationService`。不改 `operation-service.ts`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareFail({ operationFail })
failPreparation({
  operationRef, attemptRef, terminalFingerprint, errorCode, idempotencyKey
})
→ closed decode
→ operationFail.failProductFunctionPreparation(same five keys)
→ OperationMutationReceipt
```

不 import `adapters`。不 import ITEM-04 Domain。

### 3.1 只读 accepted source

004-R；003-E 七码；`FUNCTION_PREPARE_INPUT_INVALID`；007-G/N factory 形状。禁止占用 `FX-ITEM-05-015`。禁止占用 `FX-ITEM-05-001`～`034`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-O.md
packages/sdk/src/function/application/prepare-fail.ts
packages/sdk/test/fixtures/item-05/prepare-fail.v1.json
packages/sdk/test/item-05/prepare-fail.test.ts
```

禁止改 007 整页页首；禁止改 ITEM-04 source；禁止 007-F 重算；禁止 inspect。

闭集：`operationRef`、`attemptRef`、`terminalFingerprint`、`errorCode`、`idempotencyKey`。禁止键：`callContext`、`expectedStage`、`failureFingerprint`、`binding`、`callback`、`execute`、`Date`、`schemaVersion`、`currentStage`、`safeCauseDigest`。源码字符串不得出现 `callContext`（extra-key 由闭集拒绝；fixture 可含该键）。

factory 闭集：`operationFail`。非法 factory → `RUNTIME_OPTIONS_INVALID`。`operationFail` 必须自有 `failProductFunctionPreparation` 方法。

`operationRef` / `attemptRef` 走 `canonicalExactRefBytes`。throw 映射为本页 `FUNCTION_PREPARE_INPUT_INVALID`。源码不得出现 `ADMIN_INPUT_INVALID`。

`errorCode` 只接受 003-E / 004-R 七字面。`terminalFingerprint` 只验 `sha256:` + 64 lowercase hex，不重算。

数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-05-032

**Surface：** `packages/sdk/src/function/application/prepare-fail.ts#createProductFunctionPrepareFail` / `failPreparation`。无 public export。

**输入 / 输出：** closed 五键 → 已有 `OperationMutationReceipt`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 004-R。

**Mock / 消费方：** focused `FX-ITEM-05-035`。后继 05-007 fail Port / inspect。

**版本：** `1`。callContext / 007-F 重算 / 007 整页 / 改 ITEM-04 进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Host secret。`failProductFunctionPreparation` 最多一次。无 `Date`。

## 7. 验收

`prepare-fail.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-035",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 004-R 且五键原样、same-key 不二次调用、未知 errorCode 时 004-R=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-fail.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-fail.ts packages/sdk/test/fixtures/item-05/prepare-fail.v1.json packages/sdk/test/item-05/prepare-fail.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 callContext、重算 failureFingerprint、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory + failPreparation + focused test。
3. 跑 §7。
