# WO-ITEM-04-004-Y ProductFunction 读 durable deadline Clock 三元组

> 本页是 ACT-ITEM-04-004 的 **004-Y** 唯一开工入口。实现者只读本页、CTR-ITEM-04-052、已验收 004-X / 004-T / 004-W。不得改 `transitions.ts`，不得调 007-D，不得装配 `DeadlineV1` / `callContext`，不得采样 Clock，不得从 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-Y` / `CTR-ITEM-04-052` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `readProductFunctionPreparationDeadlineClock`：004-X 同三键闸 → `{ startedAtMonotonicMs, expiresAtMonotonicMs, clockFingerprint }`。**不覆盖** 007-D digest、`DeadlineV1`、`callContext.signal`、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-X` / `004-T` / `004-W` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-W`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-W.md) 装配 `DeadlineV1`。`callContext.signal` 仍 process-local。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-X 闸 + begin accepted Clock；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-X stored total 对账 | **closed** |
| `02` 007-D 预像不含 `operationTotalMs` | **closed as design**（本页只投影 Clock 三元组；digest 归 ITEM-05） |
| `03` `DeadlineV1` / `callContext.signal` | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused deadline-check 23/23（含 004-G/T/X 回归）；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `transitions.ts`。不采样 Clock。不 import `function/**`。不装配 `DeadlineV1`。

## 1. 功能与目标

007 §4.3 / §6.1 已写死：deadline 两数由 ITEM-04 begin 那一次 accepted Clock 产生，`expires=started+operationTotalMs`，Application 不另采 Clock、不算新截止点。007-D 预像是 `{ operationId, attemptId, started, expires, clockFingerprint }`，**禁止** `operationTotalMs`。`DeadlineV1` 再加 `schemaVersion` 与 `deadlineDigest`（= 007-D `operationDeadlineDigest`）。`callContext.signal` 只是 lifecycle cancel 的 process-local 传播，不编码、不 hash、不写 binding。

本刀只交出 007-D 需要、且 ITEM-04 已 durable 的三个数：

- 闭集三键同 004-X：`operationRef`、`attemptRef`、`operationTotalMs`
- 同一前缀闸 + stored total 对账
- **零 Clock sample**
- `startedAtMonotonicMs = facts[0].acceptedClock.monotonicMs`
- `expiresAtMonotonicMs = started + stored total`
- `clockFingerprint = facts[0].acceptedClock.clockFingerprint`
- 不是 `DeadlineV1`（无 `schemaVersion` / `deadlineDigest`）

用户结果：

- 合法 004-W 记录 + 同 total：冻结三元组，Clock/commit=0
- extra-key / 非法 total：`OPERATION_INVALID`，Clock=0
- 无记录：`OPERATION_NOT_FOUND`
- 前缀不对 / payload 缺失 / caller≠stored：`RECONCILIATION_REQUIRED`，Clock=0

### 1.1 非目标

007-D；`DeadlineV1`；`callContext` / `AbortSignal`；改 checkDeadline；007 整页 Port。

## 2. 必要背景与系统边界

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。不得 import `function/**`。本页不发明 fingerprint 算法。

## 3. 架构位置与调用链

```text
readProductFunctionPreparationDeadlineClock({ operationRef, attemptRef, operationTotalMs })
→ 004-X 闭集 + 前缀 + stored total 对账
→ 不 sampleClock
→ { startedAtMonotonicMs, expiresAtMonotonicMs, clockFingerprint }
```

### 3.1 只读 accepted source

004-X；004-T；004-W；007 §4.3 三数字段（不含 digest）。禁止占用 `FX-ITEM-04-001`～`061`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-X.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-Y.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-D.md
packages/sdk/src/session/application/operation-service.ts
packages/sdk/test/fixtures/item-04/preparation-deadline-clock.v1.json
packages/sdk/test/item-04/preparation-deadline-check.test.ts
```

禁止改 `transitions.ts` / `operation.ts`。禁止改 007 整页页首。禁止改 004-X 三键。禁止 value-import 007-D。

数字字面不得使用下划线。溢出 / `-0` 仍 `OPERATION_INVALID`。

## 5. Contract

### CTR-ITEM-04-052

**Surface：** `packages/sdk/src/session/application/operation-service.ts#readProductFunctionPreparationDeadlineClock`。加入 `OperationCommandPort`。无 public facade export。

**输入 / 输出：** closed 三键 → frozen `{ startedAtMonotonicMs, expiresAtMonotonicMs, clockFingerprint }`。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`RECONCILIATION_REQUIRED`。

**Mock / 消费方：** focused `FX-ITEM-04-062`。后继 05 `DeadlineV1` 装配（007-D）。

**版本：** `1`。007-D / `DeadlineV1` / `callContext` / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。一次 get，零 Clock，零 CAS。N/A：Host secret。`signal` 不出现。

## 7. 验收

`preparation-deadline-clock.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-062",contractVersion:1,cases:[...]}`。至少：extra-key。live：004-W begin 后三元组 = begin Clock + stored total；caller≠stored 为 `RECONCILIATION_REQUIRED` 且 Clock=0；004-X 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-deadline-check.test.ts
git diff --check -- packages/sdk/src/session/application/operation-service.ts packages/sdk/test/fixtures/item-04/preparation-deadline-clock.v1.json packages/sdk/test/item-04/preparation-deadline-check.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要装配 `DeadlineV1`、调 007-D、注入 `AbortSignal`、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 read 方法 + focused。
3. 跑 §7。
