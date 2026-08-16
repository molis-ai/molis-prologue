# WO-ITEM-05-007-X ProductFunction cancelPreparation Application（无 signal）

> 本页是 ACT-ITEM-05-007 的 **007-X** 唯一开工入口。实现者只读本页、CTR-ITEM-05-041、已验收 007-W / 007-O 与 ITEM-04 `cancel`。不得改 ITEM-04 source，不得注入 `AbortSignal`，不得从 callContext 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-X` / `CTR-ITEM-05-041` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `cancelPreparation`：closed 四键 → 一次已有 `cancel()`。**不覆盖** `AbortSignal`、`reasonCode`、callContext、007 整页 |
| 已完成前置 | `WO-ITEM-05-007-W` / `007-O` / ITEM-04 `cancel` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-04-004-Z`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-Z.md) 已验收 inspect cancelled。`callContext.signal` / 05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 已有 `cancel`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` ITEM-04 `cancel`（running + last prepared → cancelled） | **closed**（本页只调一次） |
| `02` `AbortSignal` / callContext | **out of scope** |
| `03` `reasonCode` 可选键 | **out of scope**（04 可选；本页闭集不含，不转发） |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；007-W 回归 5/5；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 ITEM-04 source。不注入 `AbortSignal`。不转发 `reasonCode`。

## 1. 功能与目标

007 §6.1 写死：pending prepare 不提供 caller cancel；begin 后的 cancel 只来自 trusted Session/runtime lifecycle，经 ITEM-04 aggregate。003 转移表已允许 `running` + last `prepared` → `cancelled`。

本刀给这条 durable cancel 一条不带 signal 的 05 转发：

- 闭集四键：`operationRef`、`attemptRef`、`terminalFingerprint`、`idempotencyKey`
- 一次 `cancel()`，四键原样转发（不带 `reasonCode`）
- extra-key / 非法 ref / 非法 digest / 非法 key：`FUNCTION_PREPARE_INPUT_INVALID`，cancel=0
- 04 业务错误原样抛出

### 1.1 非目标

`AbortSignal`；`reasonCode`；改 003 转移表；callContext；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只 type-import `OperationMutationReceipt` / `cancel` 形状。不改 `operation-service.ts` / `transitions.ts`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareCancel({ operationCancel })
cancelPreparation({ operationRef, attemptRef, terminalFingerprint, idempotencyKey })
→ closed decode
→ operationCancel.cancel(same four keys)
→ OperationMutationReceipt
```

不 import `adapters`。不 import ITEM-04 Domain。

### 3.1 只读 accepted source

ITEM-04 `CancelOperationInput` 必选键；003 `running`+prepared cancel；`FUNCTION_PREPARE_INPUT_INVALID`；007-O factory 形状。禁止占用 `FX-ITEM-05-015`。禁止占用 `FX-ITEM-05-001`～`043`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-W.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-X.md
packages/sdk/src/function/application/prepare-cancel.ts
packages/sdk/test/fixtures/item-05/prepare-cancel.v1.json
packages/sdk/test/item-05/prepare-cancel.test.ts
```

禁止改 007 整页页首；禁止改 ITEM-04 source。禁止 `AbortSignal`。

闭集：`operationRef`、`attemptRef`、`terminalFingerprint`、`idempotencyKey`。禁止键：`reasonCode`、`signal`、`Date`、`schemaVersion`、`binding`、`errorCode`、`expectedStage`、`failureFingerprint`。源码字符串不得出现 `callContext`。

factory 闭集：`operationCancel`。必须自有 `cancel`。非法 factory → `RUNTIME_OPTIONS_INVALID`。

`operationRef` / `attemptRef` 走 `canonicalExactRefBytes`。`terminalFingerprint`：`sha256:` + 64 lowercase hex。`idempotencyKey`：`^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$` 且 UTF-8 `1..256`。数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-05-041

**Surface：** `packages/sdk/src/function/application/prepare-cancel.ts#createProductFunctionPrepareCancel` / `cancelPreparation`。无 public export。

**输入 / 输出：** closed 四键 → 已有 `OperationMutationReceipt`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 `cancel`。

**Mock / 消费方：** focused `FX-ITEM-05-044`。后继 lifecycle cancel / callContext signal。

**版本：** `1`。signal / reasonCode / callContext / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。`cancel` 最多一次。无 `Date`。无 `AbortSignal`。N/A：Host secret。

## 7. 验收

`prepare-cancel.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-044",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 `cancel` 且四键原样、非法 digest 时 cancel=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-cancel.test.ts packages/sdk/test/item-05/prepare-deadline-assemble.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-cancel.ts packages/sdk/test/fixtures/item-05/prepare-cancel.v1.json packages/sdk/test/item-05/prepare-cancel.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 `AbortSignal`、`reasonCode`、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory + cancelPreparation + focused。
3. 跑 §7。
