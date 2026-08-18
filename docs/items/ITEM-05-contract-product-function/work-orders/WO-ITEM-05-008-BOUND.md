# WO-ITEM-05-008-BOUND Product Function execute-intent persist consume

> 本页是 ACT-ITEM-05-008 的 **008-BOUND** 唯一开工入口。实现者只读本页、CTR-ITEM-05-169、已验收 008-APPLY / 004-AP / 010-K。这是一份可独立观察的编排切片：SEAL 后一次 persist 先 APPLY，再 004-AP，inspect 必须带 `run.executeIntent`，**Provider effect 恒 0**。不得调用 `execute()`，不得 persist `profileRef`，不得发明 digest，不得把 origin / path 放进 JS，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。字母不用航海词。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-BOUND` / `CTR-ITEM-05-169` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptBound`：008-APPLY → 004-AP。**不覆盖** Host execute、004-AO、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-APPLY` / `WO-ITEM-04-004-AP` / `WO-ITEM-03-010-K` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-READ`](./WO-ITEM-05-008-READ.md) 已冻 `ready/ready`。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready。不要冻 Host execute / 012-G / 004-AO / 010-H |
| 迁移分类 | `适配复用` APPLY + 004-AP；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-APPLY / 004-AP / 010-K | **closed** |
| `02` Host execute / 004-AO / origin | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

本页关闭 `BLOCK-05-008-05` 的 **execute-intent 五键可由 SEAL 一次 persist 写成 durable 半边**。transport / sink / 三态仍开。

## 1. 功能与目标

004-AP 已经能把 010-K 五键写成 `run.executeIntent`，但调用方还得先 APPLY 再自己调 004-AP。本页按 CITE 收口：

- extra-key / `origin` / `path` / `url` / `authorization` / `execute` / `profileRef`：`FUNCTION_NOT_EXECUTABLE`，APPLY=0，004-AP=0
- 缺/非法 timeout（越界、交叉、`-0`）：`FUNCTION_NOT_EXECUTABLE`，APPLY=0，004-AP=0。界按 010-C 已冻字面，不 import `model/domain`
- SEAL 后 persist：APPLY 一次；004-AP=1；inspect `run.executeIntent={phase:"execute",operationRef,attemptRef,connectTimeoutMs,idleTimeoutMs,totalTimeoutMs}`；`profile.phase` 仍是 `prepare`；rev 18 / attempt 17；无 `execute()`
- 三 timeout 只从 persist `policy` 读取，不另开顶层 timeout 键
- `operationRef` / `attemptRef` 只取 APPLY 已返回的 durable 身份，调用方不得另造
- 同 factory 再 persist：process-local cache；004-AP 同 key replay。不再进 APPLY/ADMIT（revision 已到 18）
- 新 factory 对已 APPLY 的 Operation：persist → `RECONCILIATION_REQUIRED`
- 未 SEAL：`RECONCILIATION_REQUIRED`
- 无 `execute()`；不 persist `profileRef`
- 禁止键含 `dispatch` / `fetch` / `Date` / `prepareOrReplay`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/` / `host/`
- 不发明 digest

Harness 只从已有 SEAL 起步。内部包 APPLY。禁止先 CITE / NOTE / SEIZE。

### 1.1 非目标

Host execute / 三态；004-AO；改 APPLY / 004-AP / ADMIT / ATTEST / 010-K 产品文件；008 整页；008 航海词孪生；HITCH / BRAID。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,intentProfilePrepare,executeIntent}`。`operation` 必须带 `recordProductFunctionExecuteIntent`。方法名 `persist`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptBound({
  operation, intentProfilePrepare, executeIntent
})
persist({ APPLY 十六键 + executeIntentIdempotencyKey })
→ 校验 policy 三 timeout
→ APPLY persist
→ operation.recordProductFunctionExecuteIntent({
     operationRef: APPLY.operationRef,
     expectedStage: "prompt_persisted",
     attemptRef: APPLY.attemptRef,
     connectTimeoutMs, idleTimeoutMs, totalTimeoutMs,
     stageIdempotencyKey: executeIntentIdempotencyKey
   })
→ APPLY value + run.executeIntent 六键
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-APPLY.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-BOUND.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AP.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-bound.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-bound.test.ts
```

禁止改 APPLY / 004-AP / ADMIT / ATTEST / PEEK / 010-K 产品文件。数字字面不得下划线。

factory 三键。persist 十七键 = APPLY 十六键 + `executeIntentIdempotencyKey`。

## 5. Contract

### CTR-ITEM-05-169

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-bound.ts#createProductFunctionRunPreparedAttemptBound`。无 public export。

**输入 / 输出：** 十七键 → APPLY handle + `run.executeIntent` 六键。

**稳定错误：** extra-key / 非法 timeout `FUNCTION_NOT_EXECUTABLE`；未 SEAL / 已写入再 persist `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。不要冻 Host execute / 004-AO。

**版本：** `1`。execute 三态 / persist `profileRef` / origin 进入 JS / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist `profileRef`。无 `execute()`。

## 7. 验收

SEAL 后 persist → inspect `run.executeIntent` 六键，APPLY=1，004-AP=1，rev 18。二次 persist 004-AP replay。extra-key / 非法 timeout 零写入。未 SEAL reconcile。008-APPLY / 004-AP / 010-K 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-bound.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-apply.test.ts packages/sdk/test/item-04/product-function-execute-intent.test.ts packages/sdk/test/item-03/prepared-attempt-execute-intent-bound.test.ts
node scripts/check-architecture.mjs --verify-only
```

Harness 只走已有 SEAL。禁止改 APPLY / 004-AP 产品文件。

## 8. 失败与恢复

非法 timeout 不进入 APPLY。APPLY 失败不写 004-AP。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-010 / 03-012 整页保持 blocked。
