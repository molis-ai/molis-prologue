# WO-ITEM-04-004-G ProductFunction checkDeadline Application（Clock now + operationTotalMs 不变量）

> 本页是 ACT-ITEM-04-004 的 **004-G** 唯一开工入口。实现者只读本页、CTR-ITEM-04-032、已验收 004-E / 004-F。不得从 callContext、recordStage、05-007-D digest 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-G` / `CTR-ITEM-04-032` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `checkProductFunctionPreparationDeadline`：读 004-F begin 的 accepted Clock 作 started，用 `operationTotalMs` 得 expires，再采样一次 Clock 作 now，交给 004-E。**不覆盖** callContext、recordStage、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-E` / `004-F` / `007-J` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-04-004-T`](./WO-ITEM-04-004-T.md) 放开后继 stage 前缀。05-007 整页仍 blocked。不得把它或 011 / 12-009 / 07-009 / 04-011 标 ready |
| 迁移分类 | `全新实现` 组合已验收 Clock + 004-E + 004-C 整数界；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-E 三数闸 / 004-F begin Clock | **closed** |
| `02` recordStage CAS | **out of scope**（Domain `revision === commandFacts.length` 且 revision 由 Attempt revision 派生；不扩 003 转移表就无法多写一条 fact） |
| `03` callContext / 05-007-D `operationDeadlineDigest` | **out of scope**（digest owner 是 ITEM-05；本页不 import `function/**`） |
| `04` 05-007 / 04-011 / 12-009 / 07-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；004-E 回归 6/6；004-F 回归 7/7；004 回归 32/32；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `transitions.ts` / `operation.ts`。不 persist `operationTotalMs`。不新增 command kind。

## 1. 功能与目标

给 05-007 §6.1 / BLOCK-05-007-10 一条 Application 闸：closed 三键 → `{ outcome:"active" }` 或 `{ outcome:"expired" }`。

05-007 已写死、且 004-E / 004-F 已验收：

- deadline 的 started 来自 Operation begin 那一次 accepted Clock，不是本次新算的截止点
- `expires = started + operationTotalMs`，两数与和都必须是 `0..9007199254740991` 整数，禁止 `-0` 与溢出
- 本次只再采样 Clock 得到 `nowMonotonicMs`，交给已验收 `classifyProductFunctionPreparationDeadlineV1`
- `now < expires` → `active`；否则 `expired`
- 不写 Store，不 `openMutation`，不发 event

用户结果：

- 合法 004-F 记录 + 未到期：`active`，commit=0
- 合法记录但 `now >= expires`：`expired`，commit=0
- extra-key / 非法 ref / `operationTotalMs` 越界：`OPERATION_INVALID`，Clock/Store=0
- 无记录：`OPERATION_NOT_FOUND`，Clock=0
- 有记录但不是 004-D/F 形状：`RECONCILIATION_REQUIRED`，Clock=0
- attempt 对不上：`ATTEMPT_NOT_FOUND`，Clock=0
- Clock 连续性失败：既有 `CLOCK_UNSAFE`

### 1.1 非目标

callContext / `signal`；`recordStage` / finalize / fail / inspect；persist `operationTotalMs`；`operationDeadlineDigest`；扩写 003 转移表；新 command kind；改 004-F after-record。

## 2. 必要背景与系统边界

004-F 已把 begin 的 `lastAcceptedClock` 写进唯一 `operation.aggregate`，但**不**持久化 `operationTotalMs`。本刀由调用方再次提交该整数（004-C 界 `1..900000`），用 begin Clock 的 `monotonicMs` 作 started。

ITEM-05 `digestProductFunctionPrepareDeadlineV1` 不得从本页调用。ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。写 owner 仍是 `operation-service.ts`。

## 3. 架构位置与调用链

```text
checkProductFunctionPreparationDeadline({ operationRef, attemptRef, operationTotalMs })
→ closed decode + 004-C 整数界
→ repository.get(operationId)
→ 004-F 形状闸
→ sampleClock 一次（相对 lastAcceptedClock 做已有 continuity）
→ expires = started + operationTotalMs
→ classifyProductFunctionPreparationDeadlineV1({ started, expires, now })
→ frozen { outcome } 或稳定错误
```

Application 不 import `adapters` / Host Contract / `function/**`。不改 Domain 转移表。

### 3.1 只读 accepted source

004-C 整数界；004-E；004-F begin 形状；`validateClockReading` / 既有 continuity；`OPERATION_INVALID` / `OPERATION_NOT_FOUND` / `ATTEMPT_NOT_FOUND` / `RECONCILIATION_REQUIRED` / `CLOCK_UNSAFE`。禁止占用 `FX-ITEM-04-001`～`041`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-G.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/application/operation-service.ts
packages/sdk/test/fixtures/item-04/preparation-deadline-check.v1.json
packages/sdk/test/item-04/preparation-deadline-check.test.ts
```

禁止改 007 / 011 / 12-009 / 07-009 整页页首；禁止改 `transitions.ts` / `operation.ts` / `result-resource.ts`；禁止新 Application 文件写同一 aggregate。

闭集：`operationRef`、`attemptRef`、`operationTotalMs`。禁止键：`callContext`、`signal`、`Date`、`clock`、`callback`、`execute`、`timer`、`deadlineDigest`、`binding`。

### 4.1 控制顺序

1. `readExact` 三键。失败 → `OPERATION_INVALID`，I/O=0。
2. `operationRef` / `attemptRef` 走已有 exact validator。`operationTotalMs` 先 `canonicalSafeIntegerDecimalBytes`，再钉 `1..900000`，拒绝 `-0`。失败 → `OPERATION_INVALID`，I/O=0。
3. `repository.get(operationRef.id)`。absent → `OPERATION_NOT_FOUND`。
4. 记录必须同时满足 004-F 形状：`kind=product_function`、Operation `running` rev 2、恰好两条 fact（`prepare-operation` + `prepare-attempt`）、Attempt `prepared` ordinal 1。否则 `RECONCILIATION_REQUIRED`，Clock=0。
5. `attempts[0].id` 与 `attemptRef.id` 及 revision 必须 exact。否则 `ATTEMPT_NOT_FOUND`，Clock=0。
6. 对 `lastAcceptedClock` 做一次已有 Clock sample + continuity。失败走既有 `CLOCK_UNSAFE`。
7. `startedAtMonotonicMs = lastAcceptedClock.monotonicMs`。`expiresAtMonotonicMs = started + operationTotalMs`。和不是安全整数或 `< started` → `OPERATION_INVALID`。
8. 把三数交给 004-E。Domain `error` → `OPERATION_INVALID`。成功原样返回 `{ outcome }`。
9. commit / `openMutation` / publish = 0。

数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-04-032

**Surface：** `packages/sdk/src/session/application/operation-service.ts#checkProductFunctionPreparationDeadline`。加入 `OperationCommandPort`。无 public facade export。

**输入 / 输出：** closed 三键 → frozen `{ outcome:"active"|"expired" }`。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE`。

**Mock / 消费方：** focused `FX-ITEM-04-042`。后继 05-007 `checkDeadline` Port。

**版本：** `1`。callContext / recordStage / 007 整页 / persist `operationTotalMs` 进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。一次 get、一次 Clock、零 CAS。无 `Date` / JS timer。N/A：Host secret、dispatch fence、resource body。

started 不得改写 begin 的 `lastAcceptedClock`。不得为了 check 去二次 begin。

## 7. 验收

`preparation-deadline-check.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-042",contractVersion:1,cases:[...]}`。至少：extra-key。live：004-F begin 后 now < expires 为 `active`、把 Clock 推过 expires 为 `expired`、absent 为 not-found、commit=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-deadline-check.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-deadline-gate.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-begin-cas.test.ts
git diff --check -- packages/sdk/src/session/application/operation-service.ts packages/sdk/test/fixtures/item-04/preparation-deadline-check.v1.json packages/sdk/test/item-04/preparation-deadline-check.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 persist `operationTotalMs`、扩 003 转移表、实现 recordStage、调用 ITEM-05 digest、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 `checkProductFunctionPreparationDeadline` + focused test。
3. 跑 §7。
4. 不得改 007 / 011 整页页首。
