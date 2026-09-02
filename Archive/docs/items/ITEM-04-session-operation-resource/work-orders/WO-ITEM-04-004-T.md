# WO-ITEM-04-004-T ProductFunction checkDeadline 后继 stage 前缀

> 本页是 ACT-ITEM-04-004 的 **004-T** 唯一开工入口。实现者只读本页、CTR-ITEM-04-047、已验收 004-G / 004-L / 004-K。不得改 `transitions.ts`，不得 persist `operationTotalMs`，不得从 callContext 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-T` / `CTR-ITEM-04-047` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 同一 `checkProductFunctionPreparationDeadline`：前缀从「恰好两条 begin fact」扩到 004-L 已写死的 `0..4` 条 stage fact。**不覆盖** persist total、callContext、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-G` / `004-L` / `004-K` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-V`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-V.md) 转发本页三键。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-G 三键 + 004-L 前缀；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-G 三键 / 004-E 三数闸 | **closed** |
| `02` 004-L stage 前缀 | **closed** |
| `03` persist `operationTotalMs` / callContext | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused deadline-check 13/13（含 004-G 回归 6/6）；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `transitions.ts`。不 persist total。不新增 command kind。

## 1. 功能与目标

004-G 把形状闸写成 `facts.length === 2` 且 `revision === 2`。任意一次 `recordStage` 之后再 check 只会 `RECONCILIATION_REQUIRED`。007 §4.5 在 freeze / write / model 之后仍要 `checkDeadline`。

本刀只改这一条已写死前缀：

- 仍是闭集三键：`operationRef`、`attemptRef`、`operationTotalMs`
- 前缀必须是 `prepare-operation` + `prepare-attempt`，其后仅 `0..4` 条 `record-preparation-stage`
- `kind=product_function`、Operation `running`、Attempt `prepared` ordinal 1
- `revision === facts.length === 2 + stageFacts`
- `attempt.revision === operation.revision - 1`
- `startedAtMonotonicMs` 取 begin fact（`prepare-operation`）的 `acceptedClock.monotonicMs`，不是后继 stage 的 `lastAcceptedClock`
- 本次 Clock sample 仍相对 `lastAcceptedClock` 做已有 continuity
- finalize / fail 仍 `RECONCILIATION_REQUIRED`
- 004-G 三键闭集、004-E、commit=0 不变

### 1.1 非目标

persist `operationTotalMs`；callContext；改 004-F after-record；扩 003 转移表；007 整页 Port。

## 2. 必要背景与系统边界

007 §6.1 已写死：deadline 从 Operation begin 的 accepted Clock 起算。004-G 在只有 begin 时用 `lastAcceptedClock` 等于 begin Clock。后继 stage 之后必须改读 begin fact Clock，否则每次 `recordStage` 都会重开截止点。

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。

## 3. 架构位置与调用链

```text
checkProductFunctionPreparationDeadline({ operationRef, attemptRef, operationTotalMs })
→ 004-G 闭集 decode
→ get
→ 004-L 前缀闸（0..4 stage facts）
→ started = begin fact acceptedClock
→ sampleClock 一次（相对 lastAcceptedClock）
→ 004-E
```

不 import `adapters` / `function/**`。

### 3.1 只读 accepted source

004-G；004-L；004-E。禁止占用 `FX-ITEM-04-001`～`056`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-G.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-T.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/application/operation-service.ts
packages/sdk/test/fixtures/item-04/preparation-deadline-check-follow.v1.json
packages/sdk/test/item-04/preparation-deadline-check.test.ts
```

禁止改 `transitions.ts` / `operation.ts`。禁止改 007 整页页首。禁止改 004-G 方法闭集。

闭集仍是 `{ operationRef, attemptRef, operationTotalMs }`。数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-04-047

**Surface：** 同一 `checkProductFunctionPreparationDeadline`。无 public facade export。

**输入 / 输出：** closed 三键 → `{ outcome:"active"|"expired" }`；前缀允许 `0..4` 条 stage fact。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE`。

**Mock / 消费方：** focused `FX-ITEM-04-057`。后继 05-007 checkDeadline Port。

**版本：** `1`。persist total / callContext / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。一次 get，一次 Clock，零 CAS。N/A：Host secret。

## 7. 验收

`preparation-deadline-check-follow.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-057",contractVersion:1,cases:[...]}`。至少：extra-key。live：004-F 后仍 active；一条 recordStage 后仍能 check，started 仍是 begin Clock；finalize 后 `RECONCILIATION_REQUIRED`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-deadline-check.test.ts
git diff --check -- packages/sdk/src/session/application/operation-service.ts packages/sdk/test/fixtures/item-04/preparation-deadline-check-follow.v1.json packages/sdk/test/item-04/preparation-deadline-check.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 persist total、callContext、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 放开 004-L 前缀 + begin Clock + focused。
3. 跑 §7。
