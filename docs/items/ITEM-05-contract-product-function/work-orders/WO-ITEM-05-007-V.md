# WO-ITEM-05-007-V ProductFunction checkDeadline Application（无 callContext）

> 本页是 ACT-ITEM-05-007 的 **007-V** 唯一开工入口。实现者只读本页、CTR-ITEM-05-039、已验收 04-004-T / 007-U。不得改 ITEM-04 source，不得从 callContext、persist total 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-V` / `CTR-ITEM-05-039` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `checkDeadline`：closed 三键 → 一次已有 `checkProductFunctionPreparationDeadline()`。**不覆盖** callContext、persist total、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-T` / `WO-ITEM-05-007-U` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-04-004-U`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-U.md) 写入 stage fact payload。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 已有 004-T；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-T checkDeadline 前缀 | **closed**（本页只调一次，不复制 Clock/CAS） |
| `02` persist `operationTotalMs` | **out of scope** |
| `03` callContext / 007 整页 Port | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-U 回归 5/5；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 ITEM-04 source。不 persist total。不 value-import `createOperationApplicationService`。不重算 007-D digest。

## 1. 功能与目标

给 05-007 §4.5 / §6.1 一条不带 callContext 的 checkDeadline：closed 三键 → 一次已有 `checkProductFunctionPreparationDeadline()`。

004-T 已放开 `0..4` 条 stage fact，started 取 begin Clock。本刀只转发，不重算 expires，不采样 Clock。

用户结果：

- 合法：一次 `checkProductFunctionPreparationDeadline()`，三键原样转发
- extra-key / 非法 ref / 非法 total：`FUNCTION_PREPARE_INPUT_INVALID`，004-T=0
- 004-T 业务错误原样抛出

### 1.1 非目标

callContext / `signal`；persist `operationTotalMs`；重算 007-D digest；改 ITEM-04；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只 type-import `ProductFunctionPreparationDeadlineCheckReceipt` / 方法形状。不改 `operation-service.ts`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareDeadlineCheck({ operationDeadline })
checkDeadline({ operationRef, attemptRef, operationTotalMs })
→ closed decode
→ operationDeadline.checkProductFunctionPreparationDeadline(same three keys)
→ ProductFunctionPreparationDeadlineCheckReceipt
```

不 import `adapters`。不 import ITEM-04 Domain。

### 3.1 只读 accepted source

004-T 三键与 receipt；`FUNCTION_PREPARE_INPUT_INVALID`；`canonicalSafeIntegerDecimalBytes`；007-Q factory 形状。禁止占用 `FX-ITEM-05-015`。禁止占用 `FX-ITEM-05-001`～`041`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-U.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-V.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-T.md
packages/sdk/src/function/application/prepare-deadline-check.ts
packages/sdk/test/fixtures/item-05/prepare-deadline-check.v1.json
packages/sdk/test/item-05/prepare-deadline-check.test.ts
```

禁止改 007 整页页首；禁止改 ITEM-04 source。

闭集：`operationRef`、`attemptRef`、`operationTotalMs`。禁止键：`signal`、`Date`、`schemaVersion`、`binding`、`expectedStage`、`currentStage`、`body`、`startedAtMonotonicMs`、`expiresAtMonotonicMs`、`nowMonotonicMs`。源码字符串不得出现 `callContext`（extra-key 由闭集拒绝；fixture 可含该键）。

factory 闭集：`operationDeadline`。非法 factory → `RUNTIME_OPTIONS_INVALID`。必须自有 `checkProductFunctionPreparationDeadline` 方法。

`operationRef` / `attemptRef` 走 `canonicalExactRefBytes`。throw 映射为本页 `FUNCTION_PREPARE_INPUT_INVALID`。源码不得出现 `ADMIN_INPUT_INVALID`。

`operationTotalMs` 先 `canonicalSafeIntegerDecimalBytes`，再整数 `1..900000`，拒绝 `-0`。数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-05-039

**Surface：** `packages/sdk/src/function/application/prepare-deadline-check.ts#createProductFunctionPrepareDeadlineCheck` / `checkDeadline`。无 public export。

**输入 / 输出：** closed 三键 → 已有 `{ outcome:"active"|"expired" }`。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余只转发 004-T。

**Mock / 消费方：** focused `FX-ITEM-05-042`。后继 05-007 checkDeadline Port。

**版本：** `1`。callContext / persist total / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Host secret。`checkProductFunctionPreparationDeadline` 最多一次。无 `Date`。无 Clock sample。

## 7. 验收

`prepare-deadline-check.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-042",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 004-T 且三键原样、未知 total 时 004-T=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-deadline-check.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-deadline-check.ts packages/sdk/test/fixtures/item-05/prepare-deadline-check.v1.json packages/sdk/test/item-05/prepare-deadline-check.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 callContext、persist total、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory + checkDeadline + focused test。
3. 跑 §7。
