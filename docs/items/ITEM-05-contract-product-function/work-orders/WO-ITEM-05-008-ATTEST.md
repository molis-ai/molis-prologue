# WO-ITEM-05-008-ATTEST Product Function official 010-I write-source attest

> 本页是 ACT-ITEM-05-008 的 **008-ATTEST** 唯一开工入口。实现者只读本页、CTR-ITEM-05-166、已验收 008-BELAY / 008-PEEK / 008-WELD / 010-I。这是一份可独立观察的编排切片：同一把 factory 既能第一次官方写入并走 PEEK，也能只凭 Operation ref 核验 digest + 七键，且 **新 factory 不得再跑 010-I**。不得调 Host / 发网，不得 persist `profileRef`，不得发明 digest，不得把 origin / path 放进 JS，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-ATTEST` / `CTR-ITEM-05-166` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptAttest`：008-BELAY → 008-PEEK。**不覆盖** Host execute、004-AO、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-BELAY` / `008-PEEK` / `008-WELD` / `WO-ITEM-03-010-I` `done/accepted` |
| 直接后继 | [`WO-ITEM-03-010-J`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-J.md) 已 `done`。下一主链路 [`WO-ITEM-05-008-ADMIT`](./WO-ITEM-05-008-ADMIT.md) 已冻 `ready/ready`。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready。不要冻 Host execute / 012-G / 004-AO / 010-H |
| 迁移分类 | `适配复用` BELAY + PEEK；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-BELAY / 008-PEEK / 010-I | **closed** |
| `02` Host execute / 004-AO / origin | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

本页关闭 `BLOCK-05-008-05` 的 **官方 010-I 写入结果可只凭 Operation ref 核验半边**。`execute` 三态仍开。不写 durable `profileRef`。

## 1. 功能与目标

BELAY 能在 SEAL 上把官方 010-I 的 digest + 七键写进 Operation，但新 factory / 重启不能再走 BELAY（`004-AI` 要 `facts===11`）。PEEK 合同写的是「CITE 后」，也不保证「没有 durable `profileRef`」。本页补上：

- extra-key / `origin` / `path` / `url` / `authorization` / 新 `operationId`：`FUNCTION_NOT_EXECUTABLE`，BELAY=0，PEEK=0
- 未 seal persist：`RECONCILIATION_REQUIRED`，010-I=0
- SEAL 后 persist：digest + 七键等于本次 010-I；PEEK 通过；无 durable `profileRef`；rev 17；010-I=1（仅首次）；WIRE / CITE=0
- 已官方写入后 `project`：同一 digest + 七键；010-I=0，record=0
- 仅 SEAL / 缺 request 或 profile：`project` → `RECONCILIATION_REQUIRED`
- 新 factory 对已 ATTEST/BELAY 过的 Operation：只能 `project`，再 persist 必须 `RECONCILIATION_REQUIRED`
- 同 factory 二次 persist：走 BELAY 已有 process-local cache，不再二次 010-I
- 010-D 失败 / compatible：映射后 `MODEL_RESOLUTION_FAILED`，record=0
- `execute` 任意输入：映射后 `MODEL_RESOLUTION_FAILED`，010-I execute 仍是 `MODEL_INPUT_INVALID`，Host=0
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `prepareOrReplay`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/` / `host/`
- 不发明 digest
- 内部 persist 包 BELAY，project 包 PEEK。禁止包 CITE / STORE / WRAP

Harness 只从 SEAL 起步。禁止先 CITE / STORE。

### 1.1 非目标

Host execute / 三态；004-AO / durable `profileRef`；改 BELAY / PEEK / WELD / SEIZE / 010-I 产品文件；008 整页；HITCH / BRAID；NOTE+SEIZE / BELAY+LACE / BELAY+DOCK。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,intentProfilePrepare}`。`intentProfilePrepare` 就是整把 010-I。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptAttest({ operation, intentProfilePrepare })

persist({ 十六键 })
→ BELAY persist
→ PEEK project({ operationRef })
→ handle + run.request.requestBodyDigest + run.profile 七键
→ 无 durable run.profileRef
→ 010-I prepare=1（仅首次）

project({ operationRef })
→ PEEK project
→ 必须已有 run.request.requestBodyDigest 与 run.profile 七键
→ 无 durable run.profileRef
→ 010-I=0

execute(任意)
→ 映射 MODEL_INPUT_INVALID → MODEL_RESOLUTION_FAILED
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-BELAY.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PEEK.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-ATTEST.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-attest.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-attest.test.ts
```

禁止改 BELAY / PEEK / WELD / SEIZE / 010-I / CITE / STORE 产品文件。数字字面不得下划线。

factory `{operation,intentProfilePrepare}`。persist 十六键 = BELAY 十六键。project 一键 `{operationRef}`。

## 5. Contract

### CTR-ITEM-05-166

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-attest.ts#createProductFunctionRunPreparedAttemptAttest`。无 public export。

**输入 / 输出：** persist 十六键 → PEEK handle + `{intent,request,requestBodyDigest,profileRef,profile,providerEffect:0}`；project 一键 → 已写入 digest + 七键；execute 任意 → 映射后 `MODEL_RESOLUTION_FAILED`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal / 未官方写入 `RECONCILIATION_REQUIRED`；010-I `MODEL_INPUT_INVALID` 映射为 `MODEL_RESOLUTION_FAILED`。

**Mock / 消费方：** 组合测试。后继 [`WO-ITEM-03-010-J`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-J.md) 已 `done`。不要冻 Host execute / 004-AO。

**版本：** `1`。execute 三态 / persist `profileRef` / origin 进入 JS / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist `profileRef`。`execute` 不可达。

## 7. 验收

SEAL 后 persist → digest 和七键等于本次 010-I，PEEK 通过，无 durable `profileRef`。已写入后 project 零 010-I。仅 SEAL project reconcile。extra-key 零 prepare。008-BELAY / PEEK / WELD / 010-I 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-attest.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-belay.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-peek.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-weld.test.ts packages/sdk/test/item-03/prepared-attempt-intent-profile-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

Harness 只走已有 SEAL，禁止先 CITE / STORE。禁止改 BELAY / PEEK / 010-I 产品文件。

## 8. 失败与恢复

BELAY 失败不进入 PEEK。未官方写入的 project 不编造七键。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-010 / 03-012 整页保持 blocked。
