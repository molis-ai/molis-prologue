# WO-ITEM-05-008-SEIZE Product Function official 010-I reconcile

> 本页是 ACT-ITEM-05-008 的 **008-SEIZE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-164、已验收 008-PEEK / 008-CITE / 008-WELD / 010-I / 004-AN / 004-AI。这是一份可独立观察的编排切片：PEEK 后再注入整把 010-I，活编出的 `profile` 七键和 `requestBodyDigest` 必须等于 durable `run.profile` / `run.request.requestBodyDigest`，**Provider effect 恒 0**，`execute` 仍不可达。不得调 Host / 发网，不得 persist，不得发明 digest，不得把 origin / path 放进 JS，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-SEIZE` / `CTR-ITEM-05-164` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptSeize`：008-PEEK → 010-I 对账。**不覆盖** Host execute、persist、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-PEEK` / `008-CITE` / `008-WELD` / `WO-ITEM-03-010-I` / `WO-ITEM-04-004-AN` / `WO-ITEM-04-004-AI` `done/accepted` |
| 直接后继 | 下一主链路 [`WO-ITEM-05-008-BELAY`](./WO-ITEM-05-008-BELAY.md) 已冻 `ready/ready`。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready。不要冻 Host execute / 012-G / 004-AO / 010-H |
| 迁移分类 | `适配复用` PEEK + 010-I + LACE 对账；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-PEEK / 010-I / 004-AN / 004-AI | **closed** |
| `02` Host execute / persist / origin | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

本页关闭 `BLOCK-05-008-05` 的 **官方 010-I 与 durable 004-AN/004-AI 对账半边**。`execute` 三态仍开。

## 1. 功能与目标

WELD 不要求 durable `run.profile`。LACE / DOCK 对账时不跑官方 010-I。本页第一次把活 010-I 和已记事实焊在一起：

- extra-key / `origin` / `path` / `url` / `authorization` / 新 `operationId`：`FUNCTION_NOT_EXECUTABLE`，PEEK=0，010-I=0
- 未 cite：`RECONCILIATION_REQUIRED`，010-I=0
- 输入 `routeKey` ≠ durable `run.profile.routeKey`：`RECONCILIATION_REQUIRED`，010-I=0
- CITE 后合法 openai / anthropic：handle + intent + digest + `profileRef` + `profile` 七键，且等于 durable
- 活 digest ≠ durable `run.request.requestBodyDigest`：010-I=1，然后 `RECONCILIATION_REQUIRED`
- 010-D 失败 / compatible：映射后 `MODEL_RESOLUTION_FAILED`
- `execute` 任意输入：映射后 `MODEL_RESOLUTION_FAILED`，010-I execute 仍是 `MODEL_INPUT_INVALID`，Host=0
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `prepareOrReplay`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/` / `host/`
- 不发明 digest；`requestBodyDigest` 只来自 010-I
- 禁止包一层 WELD（WELD 走 CONFIRM，会双投影）

### 1.1 非目标

Host execute / 三态；persist / 004-AO；改 PEEK / WELD / 010-I / CITE 产品文件；008 整页；HITCH / BRAID。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,intentProfilePrepare}`。`intentProfilePrepare` 就是整把 010-I。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptSeize({ operation, intentProfilePrepare })
prepare({ 010-I 十键 })
→ 008-PEEK project({ operationRef })
→ peek.routeKey 必须等于输入 routeKey
→ intentProfilePrepare.prepare({ 同一十键 })
→ profile 七键 === durable run.profile
→ requestBodyDigest === peek.request.requestBodyDigest
→ profileRef.id === "mnrp:" + routeKey
→ { ...peek, intent, request, requestBodyDigest, profileRef, profile, providerEffect: 0 }

execute(任意)
→ 映射 MODEL_INPUT_INVALID → MODEL_RESOLUTION_FAILED
```

顶层 `request` = 010-I wire request。durable digest 只用于对账。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-WELD.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PEEK.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SEIZE.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-I.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-seize.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-seize.test.ts
```

禁止改 PEEK / WELD / 010-I / CITE 产品文件。数字字面不得下划线。

factory `{operation,intentProfilePrepare}`。十键 = 010-I 十键。PEEK 只用 `operationRef`。

## 5. Contract

### CTR-ITEM-05-164

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-seize.ts#createProductFunctionRunPreparedAttemptSeize`。无 public export。

**输入 / 输出：** 十键 → PEEK handle + `{intent,request,requestBodyDigest,profileRef,profile,providerEffect:0}`；execute 任意 → 映射后 `MODEL_RESOLUTION_FAILED`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 cite / 对账失败 `RECONCILIATION_REQUIRED`；010-I `MODEL_INPUT_INVALID` 映射为 `MODEL_RESOLUTION_FAILED`。

**Mock / 消费方：** 组合测试。后继 [`WO-ITEM-05-008-BELAY`](./WO-ITEM-05-008-BELAY.md) 已冻 `ready/ready`。不要冻 Host execute / 004-AO。

**版本：** `1`。execute 三态 / origin 进入 JS / persist / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。`execute` 不可达。

## 7. 验收

CITE 后 prepare → 七键和 digest 等于 durable。只 SEAL 未 CITE reconcile。routeKey / digest 漂移 reconcile。extra-key 零 prepare。008-WELD / PEEK / 010-I / LACE 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-seize.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-weld.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-peek.test.ts packages/sdk/test/item-03/prepared-attempt-intent-profile-prepare.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-lace.test.ts
node scripts/check-architecture.mjs --verify-only
```

Harness 在 SEAL 之后走已有 CITE/NOTE。禁止改 WELD / PEEK / 010-I 产品文件。

## 8. 失败与恢复

PEEK 失败不进入 010-I。对账失败不 persist、不 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-010 / 03-012 整页保持 blocked。
