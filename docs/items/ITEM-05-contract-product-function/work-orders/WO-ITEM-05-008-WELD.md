# WO-ITEM-05-008-WELD Product Function official 010-I prepare

> 本页是 ACT-ITEM-05-008 的 **008-WELD** 唯一开工入口。实现者只读本页、CTR-ITEM-05-163、已验收 008-CONFIRM / 008-SEAL / 008-FUSE / 010-I。这是一份可独立观察的编排切片：CONFIRM 后再注入整把 010-I，交出 handle + `intent + request + requestBodyDigest + profileRef + profile` 七键，**Provider effect 恒 0**，`execute` 仍不可达。不得调 Host / 发网，不得返回三态，不得发明 digest，不得把 origin / path 放进 JS，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-WELD` / `CTR-ITEM-05-163` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptWeld`：008-CONFIRM → 010-I。**不覆盖** Host execute、三态、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-SEAL` / `008-CONFIRM` / `008-FUSE` / `WO-ITEM-03-010-I` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-SEIZE`](./WO-ITEM-05-008-SEIZE.md) 已 `done`。下一主链路 [`WO-ITEM-05-008-BELAY`](./WO-ITEM-05-008-BELAY.md) 已冻 `ready/ready`。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready。不要冻 Host execute / 012-G / 004-AO / 010-H |
| 迁移分类 | `适配复用` CONFIRM + 010-I；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-CONFIRM / 010-I | **closed** |
| `02` Host execute / 三态 / origin | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

本页关闭 `BLOCK-05-008-05` 的 **官方 010 Port 012-E 闭集消费半边**：008 只注入一把 010-I。`execute` 三态仍开。

## 1. 功能与目标

FUSE 注入 010-G，看不到 012-H 七键。010-I 已把七键放到官方 Port。008 必须第一次只注入这把：

- extra-key / `origin` / `path` / `url` / `authorization` / 新 `operationId`：`FUNCTION_NOT_EXECUTABLE`，010-I=0，内外 compile=0
- SEAL 后合法 openai / anthropic：handle + intent 三键 + digest + `profileRef` + `profile` 七键，`providerEffect=0`，adapter=1，内层 compile=1，外层 compile=1
- `profile` 必须等于 `{phase:"prepare",routeKey,method:"POST",authScheme,headerName:"content-type",headerValue:"application/json",providerEffect:0}`
- `profile.routeKey` 必须等于输入 `routeKey`
- `profileRef.id` 必须等于 `mnrp:` + 本次 `routeKey`
- 未 seal：`RECONCILIATION_REQUIRED`，010-I=0
- 010-D 失败：映射后 `MODEL_RESOLUTION_FAILED`，内外 compile=0
- compatible：映射后 `MODEL_RESOLUTION_FAILED`，外层 compile=0
- `execute` 任意输入：映射后 `MODEL_RESOLUTION_FAILED`，010-I execute 仍是 `MODEL_INPUT_INVALID`，Host=0
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `prepareOrReplay`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/` / `host/`
- 不发明 digest；`requestBodyDigest` 只来自 010-I

### 1.1 非目标

Host execute / 三态；改 CONFIRM / 010-I / FUSE 产品文件；008 整页；004-AO；012-G；010-H；立刻 persist；HITCH / BRAID / SEIZE。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,intentProfilePrepare}`。`intentProfilePrepare` 就是整把 010-I，禁止在 008 里再拼 010-G+012-H。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptWeld({ operation, intentProfilePrepare })
prepare({ 010-I 十键 })
→ 008-CONFIRM project({ operationRef })
→ intentProfilePrepare.prepare({ 同一十键 })
→ { ...handle, intent, request, requestBodyDigest, profileRef, profile, providerEffect: 0 }

execute(任意)
→ 映射 MODEL_INPUT_INVALID → MODEL_RESOLUTION_FAILED
→ 不得发网；010-I execute 仍是 MODEL_INPUT_INVALID
```

04 `{code}` 与 010 `{code}` 走已有 007 source 映射。function 不得 import `model/application`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-CONFIRM.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-FUSE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-WELD.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-I.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-weld.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-weld.test.ts
```

禁止改 CONFIRM / 010-I / FUSE 产品文件。数字字面不得下划线。

factory `{operation,intentProfilePrepare}`。十键 = 010-I 十键。CONFIRM 只用 `operationRef`。

## 5. Contract

### CTR-ITEM-05-163

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-weld.ts#createProductFunctionRunPreparedAttemptWeld`。无 public export。

**输入 / 输出：** 十键 → CONFIRM handle + `{intent,request,requestBodyDigest,profileRef,profile,providerEffect:0}`；execute 任意 → 映射后 `MODEL_RESOLUTION_FAILED`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`；010-I `MODEL_INPUT_INVALID` 映射为 `MODEL_RESOLUTION_FAILED`。

**Mock / 消费方：** 组合测试。后继不要冻 Host execute / 004-AO。

**版本：** `1`。execute 三态 / origin 进入 JS / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。`execute` 不可达，不返回三态。

## 7. 验收

SEAL 后 prepare → handle + intent + digest + `profile` 七键 + `profileRef.id` 等于 `mnrp:` + routeKey。extra-key 零 prepare。未 seal reconcile。010-D 失败零 compile。008-CONFIRM / 010-I / FUSE 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-weld.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-confirm.test.ts packages/sdk/test/item-03/prepared-attempt-intent-profile-prepare.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-fuse.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

CONFIRM 失败不进入 010-I。010-I 失败不编造七键。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-010 / 03-012 整页保持 blocked。
