# WO-ITEM-05-008-RECORD Product Function existing-attempt persist

> 本页是 ACT-ITEM-05-008 的 **008-RECORD** 唯一开工入口。实现者只读本页、CTR-ITEM-05-098、已验收 008-READY / 004-AH。这是一份可独立观察的编排切片：fence 后一次 persist 先交出 READY，再调 004-AH 把 existing-attempt 三键写成 durable fact。不得 dispatch，不得把 007 / 008 / 04-011 / 03-010 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-RECORD` / `CTR-ITEM-05-098` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptRecord`：008-READY → 004-AH。**不覆盖** transport、dispatch、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-READY` / `WO-ITEM-04-004-AH` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-CONFIRM`](./WO-ITEM-05-008-CONFIRM.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` READY + 004-AH；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-READY / 004-AH | **closed** |
| `02` 012 transport / dispatch | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-010 / FX-015 | **out of scope** |

## 1. 功能与目标

existing-attempt 必须经 05 编排落到同一 Operation，重启只凭 inspect 看到同一 disposition：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，READY persist=0，record=0
- fenced 后 persist：inspect `run.stage=prompt_persisted`，`run.attempt` 三键相等，operation rev 11
- 同 factory 再调：READY build=0，004-AH replay
- 禁止键含 `prepare` / `callback` / `Date` / `execute` / `dispatch`
- 不 import `session/application` / `model/domain`

### 1.1 非目标

dispatch / transport；改 READY / 004-AH 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation / resource / intent / builder / modelInput / timeouts / attemptIntent 注入。`operation.recordProductFunctionPreparedAttempt` 注入 004-AH。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptRecord({
  operation, resource, intent, builder, modelInput, timeouts, attemptIntent
})
persist({ 十二键 READY + attemptIdempotencyKey })
→ 008-READY persist
→ operation.recordProductFunctionPreparedAttempt({
     operationRef, expectedStage:"prompt_persisted",
     disposition:"existing_attempt", newOperationCount:0, newAttemptCount:0,
     stageIdempotencyKey: attemptIdempotencyKey
   })
→ inspect run.attempt 三键
```

`attemptIntent.compilePreparedAttemptModelCall` 仍注入 010-D。04 `{code}` 走已有 007 source 映射。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-READY.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-RECORD.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AH.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-record.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-record.test.ts
```

禁止改 READY / 004-AH 产品文件。数字字面不得下划线。

factory 七键与 READY 相同。十三键含 `attemptIdempotencyKey`。record 后 inspect `run.attempt` 必须等于 READY `attempt`。

## 5. Contract

### CTR-ITEM-05-098

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-record.ts#createProductFunctionRunPreparedAttemptRecord`。无 public export。

**输入 / 输出：** 十三键 → READY 字段 + inspect `run.attempt` 三键；operation rev 11。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 persisted `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 transport。

**版本：** `1`。dispatch / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host / Provider。N/A：secret。

## 7. 验收

fence 后 persist → inspect `run.attempt` 三键，rev 11。再调 READY build=0。extra-key 零 persist/record。008-READY / 004-AH 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-record.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-ready.test.ts packages/sdk/test/item-04/product-function-prepared-attempt.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

READY 失败不 record。不自动 dispatch。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-010 整页保持 blocked。
