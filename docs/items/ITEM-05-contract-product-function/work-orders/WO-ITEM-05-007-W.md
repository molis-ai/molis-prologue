# WO-ITEM-05-007-W ProductFunction assemble DeadlineV1（无 callContext）

> 本页是 ACT-ITEM-05-007 的 **007-W** 唯一开工入口。实现者只读本页、CTR-ITEM-05-040、已验收 04-004-Y / 007-D / 007-V。不得改 ITEM-04 source，不得注入 `AbortSignal`，不得从 callContext 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-007` 切片 `05-007-W` / `CTR-ITEM-05-040` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `assembleDeadline`：closed 三键 → 一次 004-Y + 一次 007-D → `DeadlineV1`。**不覆盖** `callContext.signal`、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-Y` / `WO-ITEM-05-007-D` / `007-V` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-X`](./WO-ITEM-05-007-X.md) 转发 ITEM-04 cancel。`callContext.signal` / 05-007 整页仍 blocked。不得把它们或 008 / 04-011 标 ready |
| 迁移分类 | `适配复用` 004-Y 三元组 + 007-D；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-Y Clock 三元组 | **closed** |
| `02` 007-D `operationDeadlineDigest` | **closed**（`DeadlineV1.deadlineDigest` = 该 digest） |
| `03` `callContext.signal` | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-D 回归 6/6；007-V 回归 5/5；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 整页仍 `incomplete/blocked`。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 007 整页标 ready。不改 ITEM-04 source。不注入 `AbortSignal`。不 value-import `createOperationApplicationService`。

## 1. 功能与目标

给 007 §3.3 `ProductFunctionPreparationDeadlineV1` 一条不带 signal 的装配：

- 闭集三键同 004-Y
- 一次 `readProductFunctionPreparationDeadlineClock()`
- 一次 `digestProductFunctionPrepareDeadlineV1({ operationId, attemptId, started, expires, clockFingerprint })`
- 成功 → `{ schemaVersion:1, startedAtMonotonicMs, expiresAtMonotonicMs, clockFingerprint, deadlineDigest }`
- `deadlineDigest` 就是 007-D 的 `operationDeadlineDigest`
- 007-D 失败 → `FUNCTION_PREPARE_INPUT_INVALID`，不再调第二遍
- 004-Y 业务错误原样抛出

### 1.1 非目标

`callContext` / `AbortSignal`；改 007-D 预像；persist；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只 type-import 004-Y receipt。可 value-import 007-D。不改 `operation-service.ts`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareDeadline({ deadlineClock })
assembleDeadline({ operationRef, attemptRef, operationTotalMs })
→ closed decode
→ deadlineClock.readProductFunctionPreparationDeadlineClock(三键)
→ digestProductFunctionPrepareDeadlineV1(五键，无 operationTotalMs)
→ DeadlineV1
```

不 import `adapters`。

### 3.1 只读 accepted source

004-Y；007-D；`FUNCTION_PREPARE_INPUT_INVALID`。禁止占用 `FX-ITEM-05-015`。禁止占用 `FX-ITEM-05-001`～`042`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-D.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-V.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-W.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-Y.md
packages/sdk/src/function/application/prepare-deadline.ts
packages/sdk/test/fixtures/item-05/prepare-deadline-assemble.v1.json
packages/sdk/test/item-05/prepare-deadline-assemble.test.ts
```

禁止改 007 整页页首；禁止改 ITEM-04 source。禁止新建 `prepare-deadline.ts` 覆盖 007-D Domain 文件——Application 用 `prepare-deadline-assemble.ts`。

闭集：`operationRef`、`attemptRef`、`operationTotalMs`。禁止键：`signal`、`Date`、`schemaVersion`、`binding`、`deadlineDigest`、`startedAtMonotonicMs`、`expiresAtMonotonicMs`。源码字符串不得出现 `callContext`。

factory 闭集：`deadlineClock`。必须自有 `readProductFunctionPreparationDeadlineClock`。非法 factory → `RUNTIME_OPTIONS_INVALID`。

`operationTotalMs` 先 `canonicalSafeIntegerDecimalBytes`，再 `1..900000`，拒绝 `-0`。数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-05-040

**Surface：** `packages/sdk/src/function/application/prepare-deadline-assemble.ts#createProductFunctionPrepareDeadline` / `assembleDeadline`。无 public export。

**输入 / 输出：** closed 三键 → frozen `ProductFunctionPreparationDeadlineV1`（无 signal）。

**稳定错误：** `FUNCTION_PREPARE_INPUT_INVALID`；其余转发 004-Y。

**Mock / 消费方：** focused `FX-ITEM-05-043`。后继 callContext 装配。

**版本：** `1`。callContext / signal / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。`readProductFunctionPreparationDeadlineClock` 最多一次；007-D 最多一次。无 `Date`。无 Clock sample。N/A：Host secret。

## 7. 验收

`prepare-deadline-assemble.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-043",contractVersion:1,cases:[...]}`。至少：extra-key。live：一次 004-Y + 一次 007-D，`deadlineDigest` 等于 007-D 输出；非法 total 时 004-Y=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/prepare-deadline-assemble.test.ts packages/sdk/test/item-05/prepare-deadline.test.ts
git diff --check -- packages/sdk/src/function/application/prepare-deadline-assemble.ts packages/sdk/test/fixtures/item-05/prepare-deadline-assemble.v1.json packages/sdk/test/item-05/prepare-deadline-assemble.test.ts
```

DoD：仅本切片；007 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 `callContext`、`AbortSignal`、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 factory + assembleDeadline + focused。
3. 跑 §7。
