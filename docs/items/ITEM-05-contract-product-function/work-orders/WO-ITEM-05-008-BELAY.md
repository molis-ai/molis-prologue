# WO-ITEM-05-008-BELAY Product Function official 010-I write-source persist

> 本页是 ACT-ITEM-05-008 的 **008-BELAY** 唯一开工入口。实现者只读本页、CTR-ITEM-05-165、已验收 008-SEIZE / 008-WELD / 010-I / 004-AI～004-AN。这是一份可独立观察的编排切片：SEAL 后只 prepare 一次官方 010-I，再用它的 `requestBodyDigest` 和 `profile` 七键走已有 004-AI…004-AN，**Provider effect 恒 0**，`execute` 仍不可达。不得调 Host / 发网，不得 persist `profileRef`，不得发明 digest，不得把 origin / path 放进 JS，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-BELAY` / `CTR-ITEM-05-165` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptBelay`：008-WELD → 004-AI…004-AN。**不覆盖** Host execute、004-AO、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-SEIZE` / `008-WELD` / `WO-ITEM-03-010-I` / `WO-ITEM-04-004-AI`～`004-AN` `done/accepted` |
| 直接后继 | 下一主链路 [`WO-ITEM-05-008-ATTEST`](./WO-ITEM-05-008-ATTEST.md) 已冻 `ready/ready`。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready。不要冻 Host execute / 012-G / 004-AO / 010-H |
| 迁移分类 | `适配复用` WELD + 004-AI…004-AN；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-SEIZE / 008-WELD / 010-I / 004-AI…004-AN | **closed** |
| `02` Host execute / 004-AO / origin | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

本页关闭 `BLOCK-05-008-05` 的 **官方 010-I 作为 digest + profile 唯一写入源半边**。`execute` 三态仍开。不写 durable `profileRef`。

## 1. 功能与目标

SEIZE 只读对账。CITE / STORE 虽能写下 digest 和七键，写入源不是官方 010-I。本页第一次让 010-I 输出成为 digest + profile 的唯一写入源：

- extra-key / `origin` / `path` / `url` / `authorization` / 新 `operationId`：`FUNCTION_NOT_EXECUTABLE`，WELD=0，六次 record=0
- 未 seal：`RECONCILIATION_REQUIRED`，010-I=0，record=0
- SEAL 后合法 openai / anthropic：010-I prepare=1；六次 record 各 1；inspect `run.request.requestBodyDigest` 和 `run.profile` 七键等于本次 010-I；WIRE / CITE=0
- 禁止再收独立的 `method` / `authScheme` / `headerName` / `headerValue` / `requestBodyDigest`：这些只能从 010-I 输出取
- 010-D 失败 / compatible：映射后 `MODEL_RESOLUTION_FAILED`，record=0
- 同 factory 二次 persist：process-local cache，不再二次 010-I
- `execute` 任意输入：映射后 `MODEL_RESOLUTION_FAILED`，010-I execute 仍是 `MODEL_INPUT_INVALID`，Host=0
- inspect 没有 durable `run.profileRef`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `prepareOrReplay`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/` / `host/`
- 不发明 digest；`requestBodyDigest` 只来自 010-I
- 禁止包 CITE / STORE / WRAP（那些走 010-E 或调用方自造七键）
- 内部可以包 WELD（CONFIRM → 010-I）

Harness 只从 SEAL 起步。已经 STORE / CITE 过的 Operation 不能再走 BELAY：004-AI 要求 `facts===11`。

### 1.1 非目标

Host execute / 三态；004-AO / durable `profileRef`；改 WELD / SEIZE / 010-I / CITE / STORE / 004-AI…004-AN 产品文件；008 整页；HITCH / BRAID；NOTE+SEIZE 再编一层。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,intentProfilePrepare}`。`intentProfilePrepare` 就是整把 010-I。`operation` 必须带齐六把 record，缺一则 factory 失败。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptBelay({ operation, intentProfilePrepare })
persist({ 十六键 })
→ WELD prepare({ 同一十键 })
→ 010-I 失败则六次 record 全 0
→ recordProductFunctionPreparedRequest({
     requestBodyDigest: weld.requestBodyDigest, providerEffect: 0
   })
→ recordProductFunctionDispatchPrepare({
     phase: weld.profile.phase
   })
→ recordProductFunctionDispatchRoute({
     routeKey: weld.profile.routeKey
   })
→ recordProductFunctionDispatchAuth({
     method: weld.profile.method,
     authScheme: weld.profile.authScheme
   })
→ recordProductFunctionDispatchHeader({
     headerName: weld.profile.headerName,
     headerValue: weld.profile.headerValue
   })
→ recordProductFunctionDispatchProfile({
     routeKey: weld.profile.routeKey,
     authScheme: weld.profile.authScheme,
     providerEffect: 0
   })
→ inspect
     run.request.requestBodyDigest === weld.requestBodyDigest
     run.profile === weld.profile 七键
     无 durable run.profileRef
→ { ...weld, providerEffect: 0 }；operation rev 17

execute(任意)
→ 映射 MODEL_INPUT_INVALID → MODEL_RESOLUTION_FAILED
```

中间 004-AJ/AK/AL/AM 不是新 persist 字段，是 004-AN 的既有前缀。顶层 `request` = 010-I wire request。`profileRef` 只活在返回值里。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SEIZE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-WELD.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-BELAY.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-I.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-belay.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-belay.test.ts
```

禁止改 WELD / SEIZE / 010-I / CITE / STORE / 004-AI…004-AN 产品文件。数字字面不得下划线。

factory `{operation,intentProfilePrepare}`。persist 十六键 = 010-I 十键 + `{requestIdempotencyKey,prepareIdempotencyKey,routeIdempotencyKey,authIdempotencyKey,headerIdempotencyKey,profileIdempotencyKey}`。

`operation` 必须能调用：

```text
recordProductFunctionPreparedRequest
recordProductFunctionDispatchPrepare
recordProductFunctionDispatchRoute
recordProductFunctionDispatchAuth
recordProductFunctionDispatchHeader
recordProductFunctionDispatchProfile
```

六次 record 都带 `expectedStage:"prompt_persisted"`，幂等键分别用上面六把。

## 5. Contract

### CTR-ITEM-05-165

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-belay.ts#createProductFunctionRunPreparedAttemptBelay`。无 public export。

**输入 / 输出：** 十六键 → WELD handle + `{intent,request,requestBodyDigest,profileRef,profile,providerEffect:0}`；inspect digest 与七键等于本次 010-I；execute 任意 → 映射后 `MODEL_RESOLUTION_FAILED`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal / 对账失败 `RECONCILIATION_REQUIRED`；010-I `MODEL_INPUT_INVALID` 映射为 `MODEL_RESOLUTION_FAILED`。

**Mock / 消费方：** 组合测试。后继 [`WO-ITEM-05-008-ATTEST`](./WO-ITEM-05-008-ATTEST.md) 已冻 `ready/ready`。不要冻 Host execute / 004-AO。

**版本：** `1`。execute 三态 / origin 进入 JS / persist `profileRef` / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist `profileRef`。`execute` 不可达。

## 7. 验收

SEAL 后 persist → digest 和七键等于本次 010-I，WIRE/CITE=0。extra-key 零 prepare。未 seal reconcile。010-D 失败零 record。008-WELD / SEIZE / STORE / CITE / 010-I / 004-AI / 004-AN 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-belay.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-weld.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-seize.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-store.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-cite.test.ts packages/sdk/test/item-03/prepared-attempt-intent-profile-prepare.test.ts packages/sdk/test/item-04/product-function-prepared-request.test.ts packages/sdk/test/item-04/product-function-dispatch-profile.test.ts
node scripts/check-architecture.mjs --verify-only
```

Harness 只走已有 SEAL，禁止先 CITE / STORE。禁止改 WELD / SEIZE / 010-I 产品文件。

## 8. 失败与恢复

WELD / 010-I 失败不进入 record。任一 record 失败不 execute、不发明七键。已经 STORE / CITE 的 Operation 不得当成功路径。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-010 / 03-012 整页保持 blocked。
