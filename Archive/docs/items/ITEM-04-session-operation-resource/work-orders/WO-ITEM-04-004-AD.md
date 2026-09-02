# WO-ITEM-04-004-AD Product Function begin-run reserve（同一 Operation）

> 本页是 ACT-ITEM-04-004 的 **004-AD** 唯一开工入口。实现者只读本页、CTR-ITEM-04-057、已验收 004-AC / 004-M。这是 008 `ProductFunctionOperationRunPort.begin` 的第一份可独立观察切片，不是单函数微 WO。不得改 `transitions.ts`，不得 import `function/**`，不得把 04-011 / 05-007 / 05-008 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-AD` / `CTR-ITEM-04-057` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `beginProductFunctionRun`：ready + `binding.object` 上一次 CAS，追加 `begin-product-function-run`，Attempt 仍 `prepared`。inspect 仍 ready，并投影 `run.stage=run_reserved`。**不覆盖** lease / handle / builder fence / `mark-dispatched` / 04-011 / 008 整页 |
| 已完成前置 | `WO-ITEM-04-004-AC` / `004-M` `done/accepted` |
| 直接后继 | [`WO-ITEM-04-004-AE`](./WO-ITEM-04-004-AE.md)。05-008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-M after-record + 004-AC object 身份四键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-AC ready + object | **closed** |
| `02` 004-M after-record（状态不变） | **closed** |
| `03` lease / callContext / dispatch fence | **out of scope** |
| `04` 04-011 / 05-007 / 05-008 整页 | **out of scope** |

## 1. 功能与目标

008 要求在**已经 ready** 的同一 Product Function Operation / Attempt 上 begin run，不得新建 Operation。本刀只做到 `run_reserved`：

- extra-key / 缺 `schemaVersion===1`：`OPERATION_INVALID`，Clock/commit=0
- 未 ready 或 ready 无 `binding.object`：`RECONCILIATION_REQUIRED`，不写
- 合法：facts 从 7 到 8，rev 8，Attempt 仍 prepared，`outcome` 经 receipt `applied`
- same key + 同一 `commandFingerprint`：`replayed`，零写
- same key + 不同 fingerprint：`IDEMPOTENCY_CONFLICT`
- 已 reserved 后再用不同 key：`FUNCTION_RUN_ALREADY_BOUND`
- inspect 仍 `stage=ready` 且带 object；另投影 `run:{stage:"run_reserved",runCommandFingerprint}`
- `get` 仍只有这一条 Operation

### 1.1 非目标

execution lease；`join_running`；builder fence；`mark-dispatched`；typed handle；改 `transitions.ts`；008 整页。

## 2. 必要背景与系统边界

ITEM-04 独占 `session/**` 与 `test/item-04/**`。不 import `function/**` / `adapters`。object 只验身份四键。无 `Date`。

## 3. 架构位置与调用链

```text
beginProductFunctionRun({ schemaVersion:1, operationRef, commandFingerprint, idempotencyKey })
→ inspect 前缀：facts[6]===finalize-preparation 且有 object
→ 一次 004-M after-record（rev+1，状态不变）
→ fact kind begin-product-function-run
→ inspect ready + run.run_reserved
```

调用方不得传 attempt / binding / owner / deadline / lease / handle。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AC.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AD.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/src/session/application/operation-service.ts
packages/sdk/test/fixtures/item-04/product-function-run-begin.v1.json
packages/sdk/test/item-04/product-function-run-begin.test.ts
```

禁止改 `transitions.ts`；禁止改 004-AC 七键；禁止占用 `FX-ITEM-04-001`～`066`。数字字面不得下划线。源码不得出现 `function/domain`、`adapters/`、`Date.now`。

command kind 字面 `begin-product-function-run`。payload 仅 `{ runCommandFingerprint }`。inspect 以 `facts[6]` 为 finalize，不再要求 last fact 是 finalize。`facts.length` 只允许 7（无 run）或 8（reserved）。

复用 `proposeProductFunctionPreparationFinalizeV1` 做 after-record。

## 5. Contract

### CTR-ITEM-04-057

**Surface：** `operation-service.ts#beginProductFunctionRun`；inspect 可选 `run`。

**输入 / 输出：** `{schemaVersion:1,operationRef,commandFingerprint,idempotencyKey}` → mutation receipt；inspect ready + `run.stage=run_reserved`。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`FUNCTION_RUN_ALREADY_BOUND`。

**Mock / 消费方：** focused `FX-ITEM-04-067`。后继 008 begin。

**版本：** `1`。新建第二 Operation / 改 004-AC 七键 / 04-011 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。不 dispatch。N/A：Host secret。无 JS timer。不自动重放。

## 7. 验收

`product-function-run-begin.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-067",contractVersion:1,cases:[...]}`。至少 extra-key。

live：004-AC ready 后 begin → rev 8、Attempt prepared、inspect ready+run_reserved、同 Store 再 begin resume；不同 key `FUNCTION_RUN_ALREADY_BOUND`；未 ready `RECONCILIATION_REQUIRED`。004-AC / inspect 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/product-function-run-begin.test.ts packages/sdk/test/item-04/preparation-finalize-binding-object.test.ts packages/sdk/test/item-04/preparation-inspect.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

缺 object / 未 ready → `RECONCILIATION_REQUIRED`。不 fail Operation。不自动 second begin。

## 9. 开工顺序

**最终验收：`ACCEPT`。** focused 8/8；004-AC 7/7；inspect 34/34；004-P 6/6；PIPE 6/6；`ARCHITECTURE_VALID`。主 Session scoped self-review Blocker/P1=`0/0`。04-011 / 007 / 008 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 lease / builder fence / `mark-dispatched`。不得把 04-011 / 007 / 008 整页标 ready。
