# WO-ITEM-05-007-Q ProductFunction beginPreparation Application（无 callContext）

> 本页是 ACT-ITEM-05-007 的 **007-Q** 唯一开工入口。实现者只读本页、CTR-ITEM-05-034、已验收 004-F / 004-C / 007-P。不得改 ITEM-04 source，不得从 callContext、binding 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-Q` / `CTR-ITEM-05-034` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `beginPreparation`：closed 七键 → 一次已有 `beginProductFunctionPreparation()`。**不覆盖** callContext、recordStage、007 整页 Port |
| 已完成前置 | `WO-ITEM-04-004-F` / `004-C` / `WO-ITEM-05-007-P` `done/accepted` |
| 直接后继 | 05-007 整页仍 blocked。不得把它或 008 / 04-011 标 ready |
| 迁移分类 | `适配复用` 已有 004-F；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-F begin CAS | **closed**（本页只调一次，不复制 CAS） |
| `02` 004-C begin 闭集 | **closed** |
| `03` callContext / recordStage / 007 整页 Port | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-P 回归 5/5；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 ITEM-04 source。不 value-import `createOperationApplicationService`。不重算 007-A/B/C fingerprint。

## 1. 功能与目标

给 05-007 控制序里的 begin 一条不带 callContext 的 Application 命令：closed 七键 → 一次已有 `beginProductFunctionPreparation()`。

007 §3.3 / 004-C 已写死七键。`schemaVersion` / `kind` 不是输入键。本刀不把 receipt 编成 `new|resume|ready|begin_unknown`。

用户结果：

- 合法：一次 `beginProductFunctionPreparation()`，七键原样转发
- extra-key / 非法 ref / 非法 digest / 非法 key / 非法 total：`FUNCTION_PREPARE_INPUT_INVALID`，004-F=0
- 004-F 业务错误原样抛出

### 1.1 非目标

callContext / `signal`；recordStage / finalize；重算 fingerprint；改 ITEM-04；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只 type-import `OperationMutationReceipt` / 方法形状。不改 `operation-service.ts`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareBegin({ operationBegin })
beginPreparation({
  sessionRef, operationId, attemptId,
  commandFingerprint, inputValueFingerprint,
  operationTotalMs, idempotencyKey
})
→ closed decode
→ operationBegin.beginProductFunctionPreparation(same seven keys)
→ OperationMutationReceipt
```

不 import `adapters`。不 import ITEM-04 Domain。

### 3.1 只读 accepted source

004-F / 004-C；`FUNCTION_PREPARE_INPUT_INVALID`；`canonicalSafeIntegerDecimalBytes`；007-O factory 形状。禁止占用 `FX-ITEM-05-015`。禁止占用 `FX-ITEM-05-001`～`036`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-Q.md
packages/sdk/src/function/application/prepare-begin.ts
packages/sdk/test/fixtures/item-05/prepare-begin.v1.json
packages/sdk/test/item-05/prepare-begin.test.ts
```

禁止改 007 整页页首；禁止改 ITEM-04 source。

闭集：`sessionRef`、`operationId`、`attemptId`、`commandFingerprint`、`inputValueFingerprint`、`operationTotalMs`、`idempotencyKey`。禁止键：`schemaVersion`、`kind`、`functionRef`、`callback`、`execute`、`fingerprint`、`binding`、`expectedStage`、`failureFingerprint`、`Date`、`currentStage`、`errorCode`、`signal`。源码字符串不得出现 `callContext`（extra-key 由闭集拒绝；fixture 可含该键）。

factory 闭集：`operationBegin`。非法 factory → `RUNTIME_OPTIONS_INVALID`。必须自有 `beginProductFunctionPreparation` 方法。

`sessionRef` 走 `canonicalExactRefBytes(..., "session")`。throw 映射为本页 `FUNCTION_PREPARE_INPUT_INVALID`。源码不得出现 `ADMIN_INPUT_INVALID`。

`operationId` / `attemptId` / `idempotencyKey`：`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` 且 UTF-8 `1..256`。两 fingerprint：`sha256:` + 64 lowercase hex。`operationTotalMs` 先 `canonicalSafeIntegerDecimalBytes`，再整数 `1..900000`，拒绝 `-0`。数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-05-034

**Surface：** `packages/sdk/src/function/application/prepare-begin.ts#createProductFunctionPrepareBegin` / `beginPreparation`。无 public export。

**输入 / 输出：** closed 七键 → 已有 `OperationMutationReceipt`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 004-F。

**Mock / 消费方：** focused `FX-ITEM-05-037`。后继 05-007 begin Port。

**版本：** `1`。callContext / 007 整页 / 改 ITEM-04 进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Host secret。`beginProductFunctionPreparation` 最多一次。无 `Date`。

## 7. 验收

`prepare-begin.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-037",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 004-F 且七键原样、未知 total 时 004-F=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-begin.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-begin.ts packages/sdk/test/fixtures/item-05/prepare-begin.v1.json packages/sdk/test/item-05/prepare-begin.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 callContext、重算 fingerprint、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory + beginPreparation + focused test。
3. 跑 §7。
