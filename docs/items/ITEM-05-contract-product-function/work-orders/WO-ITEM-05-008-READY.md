# WO-ITEM-05-008-READY Product Function preflight + existing-attempt

> 本页是 ACT-ITEM-05-008 的 **008-READY** 唯一开工入口。实现者只读本页、CTR-ITEM-05-097、已验收 008-PREFLIGHT / 008-ATTEMPT。这是一份可独立观察的编排切片：fence 后一次 persist 交出 preflight 与 existing-attempt intent。不得 dispatch，不得把 007 / 008 / 04-011 / 03-010 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-READY` / `CTR-ITEM-05-097` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptReady`：008-PREFLIGHT → 008-ATTEMPT。**不覆盖** transport、dispatch、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-PREFLIGHT` / `008-ATTEMPT` `done/accepted` |
| 直接后继 | [`WO-ITEM-04-004-AH`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AH.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` PREFLIGHT + ATTEMPT；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-PREFLIGHT / 008-ATTEMPT | **closed** |
| `02` 012 transport / dispatch | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-010 / FX-015 | **out of scope** |

## 1. 功能与目标

fence 后一条编排同时交出 prompt/policy 与 existing-attempt intent：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，build=0，compile=0
- fenced 后：`prompt_persisted`，`disposition=existing_attempt`，new counts=0，build=1
- 同 factory 再调：build=0
- 禁止键含 `prepare` / `callback` / `Date` / `execute`
- 不 import `session/application` / `model/domain`

### 1.1 非目标

dispatch / transport；改 PREFLIGHT / ATTEMPT 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。operation / resource / intent / builder / modelInput / timeouts / attemptIntent 注入。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptReady({
  operation, resource, intent, builder, modelInput, timeouts, attemptIntent
})
persist({ 十二键 PREFLIGHT })
→ 008-PREFLIGHT persist
→ 008-ATTEMPT compile（package 字段 + policy 六键）
→ { ...preflight, attempt }
```

`attemptIntent.compilePreparedAttemptModelCall` 仍注入 010-D。factory 的 `intent` 给 PREFLIGHT 的 parse/compile messages。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-ATTEMPT.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-READY.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-ready.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-ready.test.ts
```

禁止改 PREFLIGHT / ATTEMPT 产品文件。数字字面不得下划线。

## 5. Contract

### CTR-ITEM-05-097

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-ready.ts#createProductFunctionRunPreparedAttemptReady`。无 public export。

**输入 / 输出：** 十二键 → preflight 字段 + `{attempt:{disposition:"existing_attempt",newOperationCount:0,newAttemptCount:0}}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`。

**Mock / 消费方：** 组合测试。后继 transport。

**版本：** `1`。dispatch / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host / Provider。N/A：secret。

## 7. 验收

fence 后 persist → PARSE 同一 messages，new counts=0，build=1。再调 build=0。extra-key 零 build/compile。008-PREFLIGHT / 008-ATTEMPT 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-ready.test.ts packages/sdk/test/item-05/run-product-function-prompt-preflight.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-intent.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

preflight 失败不 compile。不自动 dispatch。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-010 整页保持 blocked。
