# WO-ITEM-04-004-N ProductFunction finalize 一次 CAS（提交 004-M after-record）

> 本页是 ACT-ITEM-04-004 的 **004-N** 唯一开工入口。实现者只读本页、CTR-ITEM-04-039、已验收 `proposeProductFunctionPreparationFinalizeV1` / 004-K / 004-L。不得改 `transitions.ts` / `operation.ts`，不得从 callContext、ITEM-05 binding 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-N` / `CTR-ITEM-04-039` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `finalizeProductFunctionPreparation`：一次 Clock、一次 CAS 提交 004-M after-record。要求已有 4 条 `record-preparation-stage` fact（inspect=`model_resolved`）。**不覆盖** binding、callContext、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-M` / `004-K` / `004-L` `done/accepted` |
| 直接后继 | 05-007 整页仍 blocked。不得把它或 011 / 12-009 / 07-009 标 ready |
| 迁移分类 | `全新实现` 组合已验收 Domain + 004 CAS；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-M Domain after-record | **closed** |
| `02` 004-K 四邻接 | **closed** |
| `03` ITEM-05 binding / callContext / 007 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；004-M 回归 5/5；004-K cas 10/10；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `transitions.ts`。不写 binding。

## 1. 功能与目标

给 finalize 一条 Application 命令：closed 四键 → 一次 Clock + 一次 CAS，把 004-M after-record 写成唯一 `operation.aggregate`。

- 合法：004-K 四边之后 inspect=`model_resolved`；after Operation rev 7 / Attempt rev 6，状态仍 `running` / `prepared`；第七条 fact `finalize-preparation`
- same key / same fingerprint：`replayed`，Clock/commit=0
- same key 不同输入：`IDEMPOTENCY_CONFLICT`
- 无记录：`OPERATION_NOT_FOUND`
- stage fact 不是恰好 4 条：`RECONCILIATION_REQUIRED`
- extra-key / 非法 ref / 非法 key：`OPERATION_INVALID`

### 1.1 非目标

callContext；ITEM-05 binding；fail；扩 003 转移表；007 整页。

## 2. 必要背景与系统边界

begin 2 条 fact + 4 条 stage fact = 6，Domain rev 6。finalize 再 +1 fact，rev 7。envelope 再 +1。

新 command kind `finalize-preparation` 只加在 Application/repository catalog。不发 event。

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。

## 3. 架构位置与调用链

```text
finalizeProductFunctionPreparation({ operationRef, attemptRef, expectedStage, stageIdempotencyKey })
→ expectedStage 必须是 model_resolved
→ openMutation
→ 恰好 4 条 record-preparation-stage：否则 reconciliation
→ sampleClock 一次
→ proposeProductFunctionPreparationFinalizeV1
→ 一次 guard.commit
```

不 import `adapters` / `function/**`。不调用 `transitionOperation`。

### 3.1 只读 accepted source

004-M；004-K 前缀闸；`OPERATION_INVALID` / `OPERATION_NOT_FOUND` / `ATTEMPT_NOT_FOUND` / `IDEMPOTENCY_CONFLICT` / `RECONCILIATION_REQUIRED` / `CLOCK_UNSAFE`。禁止占用 `FX-ITEM-04-001`～`048`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-N.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/test/fixtures/item-04/preparation-finalize-cas.v1.json
packages/sdk/test/item-04/preparation-finalize-cas.test.ts
```

禁止改 `transitions.ts` / `operation.ts`。禁止改 007 整页页首。

闭集：`operationRef`、`attemptRef`、`expectedStage`、`stageIdempotencyKey`。禁止键：`callContext`、`binding`、`signal`、`callback`、`execute`、`lease`、`Date`。

`expectedStage` 必须是字面 `model_resolved`。`operationRevision` / `attemptRevision` 用当前 Domain rev。数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-04-039

**Surface：** `packages/sdk/src/session/application/operation-service.ts#finalizeProductFunctionPreparation`。加入 `OperationCommandPort`。无 public facade export。

**输入 / 输出：** closed 四键 → `OperationMutationReceipt`（`commandKind=finalize-preparation`）。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE`。

**Mock / 消费方：** focused `FX-ITEM-04-049`。后继 05-007 finalize Port。

**版本：** `1`。callContext / binding / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。一次 Clock、最多一次 CAS。无 `Date`。N/A：Host secret。

## 7. 验收

`preparation-finalize-cas.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-049",contractVersion:1,cases:[...]}`。至少：extra-key。live：四边后 finalize 得 rev 7；same-key replay；未写满四边为 reconciliation。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-finalize-cas.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-finalize-proposal.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-stage-cas.test.ts
git diff --check -- packages/sdk/src/session/application/operation-service.ts packages/sdk/src/session/ports/operation-repository.ts packages/sdk/test/fixtures/item-04/preparation-finalize-cas.v1.json packages/sdk/test/item-04/preparation-finalize-cas.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要写 binding、改 `transitions.ts`、或把 007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 command kind，再接线 `finalizeProductFunctionPreparation`。
3. 跑 §7。
