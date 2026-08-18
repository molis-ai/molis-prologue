# WO-ITEM-05-008-READ Product Function execute-intent inspect

> 本页是 ACT-ITEM-05-008 的 **008-READ** 唯一开工入口。实现者只读本页、CTR-ITEM-05-170、已验收 008-BOUND / 008-PEEK / 004-AP。这是一份可独立观察的编排切片：只凭 Operation ref inspect durable `run.executeIntent`，**execute 恒 0**。不得调 Host，不得 persist，不得发明 digest，不得把 origin / path 放进 JS，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。字母不用航海词。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-READ` / `CTR-ITEM-05-170` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptRead`：008-PEEK → 必须带 `run.executeIntent`。**不覆盖** Host execute、persist、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-BOUND` / `008-PEEK` / `WO-ITEM-04-004-AP` `done/accepted` |
| 直接后继 | 007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready。不要冻 Host execute / 012-G / 004-AO / 010-H / 008 航海词孪生 |
| 迁移分类 | `适配复用` PEEK + 004-AP `run.executeIntent`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-BOUND / 008-PEEK / 004-AP | **closed** |
| `02` Host execute / persist / origin | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

本页关闭 `BLOCK-05-008-05` 的 **execute-intent 五键可只凭 Operation ref 核验半边**。JS execute-intent 半边已停。transport / sink / 三态仍开。不得再拆 008 航海词孪生。

## 1. 功能与目标

004-AP / BOUND 已把六键写成 durable。重启后调用方只拿 Operation ref，必须能核验同一套字面：

- extra-key / `origin` / `path` / `url` / `authorization` / `execute` / `profileRef`：`FUNCTION_NOT_EXECUTABLE`
- BOUND 后 project：handle + `run.executeIntent={phase:"execute",operationRef,attemptRef,connectTimeoutMs,idleTimeoutMs,totalTimeoutMs}`；`profile.phase` 仍是 `prepare`
- 未 BOUND（无 `run.executeIntent`）：`RECONCILIATION_REQUIRED`
- 禁止键含 `dispatch` / `fetch` / `Date` / `prepareOrReplay`
- 无 `execute()`；不 persist；不发明 digest
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/` / `host/`
- 新 factory 对已 BOUND 的 Operation 再 project 必须成功，且 010-I=0、004-AP=0

Harness 只从已有 SEAL 起步。内部包 PEEK。禁止先 CITE / NOTE / SEIZE。

### 1.1 非目标

Host execute / 三态；persist；改 BOUND / PEEK / 004-AP 产品文件；008 整页；008 航海词孪生。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation}`。方法名 `project`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptRead({ operation })
project({ operationRef })
→ 008-PEEK project
→ inspect run.executeIntent 必须六键
→ { ...peek, executeIntent }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-BOUND.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PEEK.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-READ.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AP.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-read.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-read.test.ts
```

禁止改 BOUND / PEEK / 004-AP / APPLY 产品文件。数字字面不得下划线。

factory `{operation}`。一键 `operationRef`。

## 5. Contract

### CTR-ITEM-05-170

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-read.ts#createProductFunctionRunPreparedAttemptRead`。无 public export。

**输入 / 输出：** 一键 → handle + `run.executeIntent` 六键。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 BOUND `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。不要冻 Host execute / 004-AO。

**版本：** `1`。execute 三态 / persist / origin 进入 JS / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `execute()`。

## 7. 验收

BOUND 后 project → handle + 六键。extra-key 失败。未 BOUND reconcile。008-BOUND / 008-PEEK / 004-AP 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-read.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-bound.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-peek.test.ts packages/sdk/test/item-04/product-function-execute-intent.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

未 BOUND 不发明 executeIntent。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-010 / 03-012 整页保持 blocked。
