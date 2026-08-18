# WO-ITEM-05-008-ADMIT Product Function official execute-intent compile

> 本页是 ACT-ITEM-05-008 的 **008-ADMIT** 唯一开工入口。实现者只读本页、CTR-ITEM-05-167、已验收 008-ATTEST / 008-PEEK / 010-J。这是一份可独立观察的编排切片：PEEK 后再注入 010-J compile，交出 handle + `phase=execute`，digest 与七键原样，**Provider effect 恒 0**。不得调用 `execute()`，不得 persist，不得发明 digest，不得把 origin / path 放进 JS，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-ADMIT` / `CTR-ITEM-05-167` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptAdmit`：008-PEEK → 010-J。**不覆盖** Host execute、persist、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-ATTEST` / `008-PEEK` / `WO-ITEM-03-010-J` `done/accepted` |
| 直接后继 | 下一主链路 [`WO-ITEM-05-008-APPLY`](./WO-ITEM-05-008-APPLY.md) 已冻 `ready/ready`。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready。不要冻 Host execute / 012-G / 004-AO / 004-AP / 010-H |
| 迁移分类 | `适配复用` PEEK + 010-J；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-ATTEST / 008-PEEK / 010-J | **closed** |
| `02` Host execute / persist / origin | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

本页关闭 `BLOCK-05-008-05` / 010 `runPreparedAttempt` 的 **官方 execute-intent 编译消费半边**。transport / sink / 三态仍开。

## 1. 功能与目标

010-J 已能编译 execute-intent。008 第一次把 ATTEST 已冻的 digest + 七键喂进去：

- extra-key / `origin` / `path` / `url` / `authorization` / `execute` / `profileRef`：`FUNCTION_NOT_EXECUTABLE`，compile=0
- ATTEST 后 compile：handle + `phase=execute`，digest 与七键原样，`profile.phase` 仍是 `prepare`，`providerEffect=0`，010-J=1，010-I=0
- 未 ATTEST（缺 digest 或七键）：`RECONCILIATION_REQUIRED`，compile=0
- 010-J 拒绝：映射后 `MODEL_RESOLUTION_FAILED`
- Port 不做 `execute()`
- 禁止键含 `dispatch` / `fetch` / `Date` / `prepareOrReplay`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/` / `host/`
- 不发明 digest；不 persist `profileRef`

Harness 只从已有 ATTEST persist 起步。禁止先 CITE / NOTE / SEIZE。内部用 PEEK 组装七键。

### 1.1 非目标

Host execute / 三态；004-AO；改 ATTEST / PEEK / 010-J 产品文件；008 整页；HITCH / BRAID。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,executeIntent}`。`executeIntent.compilePreparedAttemptExecuteIntent` 注入 010-J。无 `Date`。方法名 `compile`，不是 `prepare`，更不是 `execute`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptAdmit({ operation, executeIntent })
compile({ operationRef })
→ PEEK project({ operationRef })
→ executeIntent.compilePreparedAttemptExecuteIntent({
     schemaVersion: 1,
     requestBodyDigest: peek.request.requestBodyDigest,
     profile: peek 七键（phase 仍是 prepare）
   })
→ { ...peek, disposition, newOperationCount:0, newAttemptCount:0,
    phase:"execute", providerEffect:0, requestBodyDigest, profile }
```

`MODEL_INPUT_INVALID` 映射为 `MODEL_RESOLUTION_FAILED`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-ATTEST.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-ADMIT.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-J.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-admit.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-admit.test.ts
```

禁止改 ATTEST / PEEK / WELD / SEIZE / BELAY / 010-J / 010-I 产品文件。数字字面不得下划线。

factory `{operation,executeIntent}`。一键 `{operationRef}`。

## 5. Contract

### CTR-ITEM-05-167

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-admit.ts#createProductFunctionRunPreparedAttemptAdmit`。无 public export。

**输入 / 输出：** 一键 → PEEK handle + `{disposition,newOperationCount:0,newAttemptCount:0,phase:"execute",providerEffect:0,requestBodyDigest,profile}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 ATTEST `RECONCILIATION_REQUIRED`；010-J `MODEL_INPUT_INVALID` 映射为 `MODEL_RESOLUTION_FAILED`。

**Mock / 消费方：** 组合测试。后继 [`WO-ITEM-05-008-APPLY`](./WO-ITEM-05-008-APPLY.md) 已冻 `ready/ready`。不要冻 Host execute / 004-AO / 004-AP。

**版本：** `1`。execute 三态 / persist `profileRef` / origin 进入 JS / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `execute()`。

## 7. 验收

ATTEST 后 compile → `phase=execute`，digest/七键原样，010-J=1，010-I=0。extra-key 零 compile。仅 SEAL reconcile。008-ATTEST / 010-J / 010-I 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-admit.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-attest.test.ts packages/sdk/test/item-03/prepared-attempt-execute-intent.test.ts packages/sdk/test/item-03/prepared-attempt-intent-profile-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

Harness 只走已有 ATTEST persist。禁止改 ATTEST / 010-J 产品文件。

## 8. 失败与恢复

PEEK 失败不进入 010-J。010-J 失败不编造 `phase=execute`。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-010 / 03-012 整页保持 blocked。
