# WO-ITEM-05-008-APPLY Product Function official write and execute-intent close

> 本页是 ACT-ITEM-05-008 的 **008-APPLY** 唯一开工入口。实现者只读本页、CTR-ITEM-05-168、已验收 008-ATTEST / 008-ADMIT / 010-J。这是一份可独立观察的编排切片：SEAL 后一次 persist 先 ATTEST 官方写入，再 ADMIT compile，交出 `phase=execute`，digest 与七键原样，**Provider effect 恒 0**。不得调用 `execute()`，不得 persist `profileRef`，不得发明 digest，不得把 origin / path 放进 JS，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-APPLY` / `CTR-ITEM-05-168` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptApply`：008-ATTEST → 008-ADMIT。**不覆盖** Host execute、004-AO、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-ATTEST` / `008-ADMIT` / `WO-ITEM-03-010-J` `done/accepted` |
| 直接后继 | [`WO-ITEM-03-010-K`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-K.md) 已 `done`。[`WO-ITEM-04-004-AP`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AP.md) 已 `done`。下一主链路 [`WO-ITEM-05-008-BOUND`](./WO-ITEM-05-008-BOUND.md) 已冻 `ready/ready`。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready。不要冻 Host execute / 012-G / 004-AO / 010-H |
| 迁移分类 | `适配复用` ATTEST + ADMIT；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-ATTEST / 008-ADMIT / 010-J | **closed** |
| `02` Host execute / 004-AO / origin | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

本页关闭 `BLOCK-05-008-05` 的 **官方写入与 execute-intent 编译可由 SEAL 一次 persist 收口半边**。transport / sink / 三态仍开。不写 `run.executeIntent`。

## 1. 功能与目标

ADMIT 已经能对着已写入的 Operation 编出 `phase=execute`，但调用方还得先 ATTEST 再 ADMIT。本页按 PREP→PRIME 收口：

- extra-key / `origin` / `path` / `url` / `authorization` / `execute` / `profileRef`：`FUNCTION_NOT_EXECUTABLE`，ATTEST=0，compile=0
- SEAL 后 persist：010-I=1，010-J=1；digest / 七键等于本次 010-I；`phase=execute`；`profile.phase` 仍是 `prepare`；无 durable `profileRef`；rev 17
- 同 factory 再 persist：ATTEST cache，010-I=0；010-J=1
- 新 factory 对已 ATTEST 的 Operation：persist → `RECONCILIATION_REQUIRED`
- 未 SEAL：`RECONCILIATION_REQUIRED`
- 010-J 拒绝：映射后 `MODEL_RESOLUTION_FAILED`，不编造 `phase=execute`
- 无 `execute()`；不 persist `profileRef`；不写 `run.executeIntent`
- 禁止键含 `dispatch` / `fetch` / `Date` / `prepareOrReplay`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/` / `host/`
- 不发明 digest

Harness 只从已有 SEAL 起步。内部包 ATTEST + ADMIT。禁止先 CITE / NOTE / SEIZE。

### 1.1 非目标

Host execute / 三态；004-AO / 004-AP；改 ATTEST / ADMIT / 010-J 产品文件；008 整页；HITCH / BRAID。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,intentProfilePrepare,executeIntent}`。`intentProfilePrepare` 是整把 010-I。`executeIntent.compilePreparedAttemptExecuteIntent` 是 010-J。无 `Date`。方法名 `persist`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptApply({
  operation, intentProfilePrepare, executeIntent
})
persist({ 十六键 })
→ ATTEST persist
→ ADMIT compile({ operationRef })
→ ATTEST handle + { disposition, newOperationCount:0, newAttemptCount:0,
    phase:"execute", providerEffect:0, requestBodyDigest, profile }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-ADMIT.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-ATTEST.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-APPLY.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-apply.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-apply.test.ts
```

禁止改 ATTEST / ADMIT / PEEK / 010-J / 010-I 产品文件。数字字面不得下划线。

factory 三键。persist 十六键 = ATTEST 十六键。

## 5. Contract

### CTR-ITEM-05-168

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-apply.ts#createProductFunctionRunPreparedAttemptApply`。无 public export。

**输入 / 输出：** 十六键 → ATTEST handle + `{disposition,newOperationCount:0,newAttemptCount:0,phase:"execute",providerEffect:0,requestBodyDigest,profile}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 SEAL / 已写入再 persist `RECONCILIATION_REQUIRED`；010-J `MODEL_INPUT_INVALID` 映射为 `MODEL_RESOLUTION_FAILED`。

**Mock / 消费方：** 组合测试。后继 [`WO-ITEM-03-010-K`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-K.md) 已 `done`。后继 [`WO-ITEM-04-004-AP`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AP.md) 已 `done`。不要冻 Host execute / 004-AO。

**版本：** `1`。execute 三态 / persist `profileRef` / persist execute-intent / origin 进入 JS / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist `profileRef`。无 `execute()`。

## 7. 验收

SEAL 后 persist → `phase=execute`，010-I=1，010-J=1。二次 persist 010-I=0。extra-key 零写入零 compile。未 SEAL reconcile。008-ADMIT / ATTEST / 010-J / 010-I 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-apply.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-admit.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-attest.test.ts packages/sdk/test/item-03/prepared-attempt-execute-intent.test.ts packages/sdk/test/item-03/prepared-attempt-intent-profile-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

Harness 只走已有 SEAL。禁止改 ATTEST / ADMIT / 010-J 产品文件。

## 8. 失败与恢复

ATTEST 失败不进入 ADMIT。010-J 失败不编造 `phase=execute`。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-010 / 03-012 整页保持 blocked。
