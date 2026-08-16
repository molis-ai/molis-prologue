# WO-ITEM-04-004-J ProductFunction recordStage 一次 CAS（提交 004-I after-record）

> 本页是 ACT-ITEM-04-004 的 **004-J** 唯一开工入口。实现者只读本页、CTR-ITEM-04-035、已验收 `proposeProductFunctionPreparationStageV1` / 004-F `openMutation`。不得改 `transitions.ts` / `operation.ts`，不得从 callContext、后继三边或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-J` / `CTR-ITEM-04-035` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `recordProductFunctionPreparationStage`：一次 Clock、一次 CAS 提交 004-I after-record。只收口第一邻接 `operation_prepared → function_frozen`。**不覆盖** callContext、后继三边、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-I` / `004-F` `done/accepted` |
| 直接后继 | 05-007 整页仍 blocked。不得把它或 011 / 12-009 / 07-009 / 04-011 标 ready |
| 迁移分类 | `全新实现` 组合已验收 Domain + 004 CAS；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-I Domain after-record | **closed** |
| `02` 003 转移表 | **out of scope**（不改 `transitions.ts`；不调用 `transitionOperation`） |
| `03` 05-007 / 04-011 / 12-009 / 07-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；004-I 回归 5/5；004-F 回归 7/7；004 回归 32/32；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不新增第二 `operation.aggregate` writer。不改 `transitions.ts`。

## 1. 功能与目标

给第一刀 `recordStage` 一条 Application 命令：closed 六键 → 一次 Clock + 一次 CAS，把 004-I after-record 写成唯一 `operation.aggregate`。

- 合法：004-F 记录上 `operation_prepared → function_frozen` + `function_bundle`；after Operation rev 3 / Attempt rev 2，状态仍 `running` / `prepared`；envelope rev 2；第三条 fact `record-preparation-stage`
- same key / same fingerprint：`replayed`，Clock/commit=0
- same key 不同 fact：`IDEMPOTENCY_CONFLICT`
- 无记录：`OPERATION_NOT_FOUND`
- 不是 004-F 形状且不是本刀 replay：`RECONCILIATION_REQUIRED`
- 跳边 / extra-key：`OPERATION_INVALID`，Clock/Store=0

### 1.1 非目标

callContext；后继三边；finalize / fail；扩 003 转移表；改 AtomicStore +1。

## 2. 必要背景与系统边界

004-I 用 Attempt revision +1 满足 `operation.ref.revision === 1 + sum(attempt.revision)`。本刀一次 commit 追加一条 fact，使 `operation.ref.revision === commandFacts.length === 3`。envelope 从 1 到 2。

新 command kind `record-preparation-stage` 只加在 Application/repository catalog，不是 003 `OperationAttemptCommandV1`。不发 event。

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。

## 3. 架构位置与调用链

```text
recordProductFunctionPreparationStage(closed 六键)
→ 003-D + 004-I 形状闸（只允许第一邻接）
→ openMutation
→ 已有第三条 fact：replay / conflict / reconciliation
→ sampleClock 一次
→ proposeProductFunctionPreparationStageV1
→ 一次 guard.commit：after-record + 一条 fact
```

不 import `adapters` / `function/**`。不调用 `transitionOperation`。

### 3.1 只读 accepted source

004-I；004-F 形状；`OPERATION_INVALID` / `OPERATION_NOT_FOUND` / `ATTEMPT_NOT_FOUND` / `IDEMPOTENCY_CONFLICT` / `RECONCILIATION_REQUIRED` / `CLOCK_UNSAFE`。禁止占用 `FX-ITEM-04-001`～`044`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-J.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/test/fixtures/item-04/preparation-stage-cas.v1.json
packages/sdk/test/item-04/preparation-stage-cas.test.ts
```

禁止改 `transitions.ts` / `operation.ts`。禁止改 007 / 011 整页页首。

闭集：`operationRef`、`attemptRef`、`currentStage`、`nextStage`、`fact`、`stageIdempotencyKey`。禁止键：`callContext`、`signal`、`callback`、`execute`、`lease`、`Date`。

本刀只接受 `currentStage=operation_prepared`、`nextStage=function_frozen`、`fact.kind=function_bundle`。其余邻接 `OPERATION_INVALID`。

`commandId` 仍由 `namespaceDigest + stageIdempotencyKey` 派生。`payload` 进入 fingerprint：`{ currentStage, nextStage, fact }`。`operationRevision` 用当前 Domain rev 2。数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-04-035

**Surface：** `packages/sdk/src/session/application/operation-service.ts#recordProductFunctionPreparationStage`。加入 `OperationCommandPort`。无 public facade export。

**输入 / 输出：** closed 六键 → `OperationMutationReceipt`（`commandKind=record-preparation-stage`）。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE`。

**Mock / 消费方：** focused `FX-ITEM-04-045`。后继 05-007 `recordStage` Port。

**版本：** `1`。callContext / 后继三边 / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。一次 Clock、最多一次 CAS。无 `Date`。N/A：Host secret、dispatch fence。

## 7. 验收

`preparation-stage-cas.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-045",contractVersion:1,cases:[...]}`。至少：extra-key。live：004-F begin 后 applied rev 3、same-key replay、commit=0 on replay。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-stage-cas.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-stage-proposal.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-begin-cas.test.ts
git diff --check -- packages/sdk/src/session/application/operation-service.ts packages/sdk/src/session/ports/operation-repository.ts packages/sdk/test/fixtures/item-04/preparation-stage-cas.v1.json packages/sdk/test/item-04/preparation-stage-cas.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改 `transitions.ts`、两次 commit、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 command kind，再接线 `recordProductFunctionPreparationStage`。
3. 跑 §7。
4. 不得改 007 / 011 整页页首。
