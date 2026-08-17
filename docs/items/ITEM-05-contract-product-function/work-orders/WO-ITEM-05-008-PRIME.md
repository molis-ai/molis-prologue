# WO-ITEM-05-008-PRIME Product Function dispatch prime

> 本页是 ACT-ITEM-05-008 的 **008-PRIME** 唯一开工入口。实现者只读本页、CTR-ITEM-05-106、已验收 008-CLOSE / 008-PREP。这是一份可独立观察的编排切片：fence 后一次 persist 先 008-CLOSE，再 008-PREP，交出 handle + `phase=prepare`，**Provider effect 恒 0**。不得 execute，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-PRIME` / `CTR-ITEM-05-106` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptPrime`：008-CLOSE → 008-PREP。**不覆盖** Host execute、012 整页 |
| 已完成前置 | `WO-ITEM-05-008-CLOSE` / `008-PREP` `done/accepted` |
| 直接后继 | [`WO-ITEM-04-004-AJ`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AJ.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-STAMP`](./WO-ITEM-05-008-STAMP.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` CLOSE + PREP；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-CLOSE / 008-PREP | **closed** |
| `02` 012 Host / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

fence 后一条编排同时持久化 request 并编 prepare intent：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，CLOSE persist=0，compile=0
- SEAL 后 persist：`runStage=prompt_persisted`，`request` 两键，`phase=prepare`，`providerEffect=0`，operation rev 12
- 同 factory 再调：CLOSE 的 STORE prepare=0
- 未 seal：`RECONCILIATION_REQUIRED`，compile=0
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`

### 1.1 非目标

execute / Host / 两阶段 Port；改 CLOSE / PREP 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,requestPrepare,dispatchIntent}`。`dispatchIntent.compileModelDispatchPrepare` 注入 012-A。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptPrime({
  operation, requestPrepare, dispatchIntent
})
persist({ 四键 CLOSE })
→ 008-CLOSE persist
→ 008-PREP prepare({ operationRef })
→ PREP handle + {phase:"prepare",providerEffect:0}
```

04/012 `{code}` 走已有 007 source 映射。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-CLOSE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PREP.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PRIME.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-prime.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-prime.test.ts
```

禁止改 CLOSE / PREP 产品文件。数字字面不得下划线。

factory `{operation,requestPrepare,dispatchIntent}`。四键与 CLOSE 相同。

## 5. Contract

### CTR-ITEM-05-106

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-prime.ts#createProductFunctionRunPreparedAttemptPrime`。无 public export。

**输入 / 输出：** 四键 → PREP handle + `{phase:"prepare",providerEffect:0}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 004-AJ。

**版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 persist → handle + `phase=prepare`，compile=1，rev 12。再调 STORE prepare=0。extra-key 零 persist / 零 compile。008-CLOSE / 008-PREP 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-prime.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-close.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-prep.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

CLOSE 失败不 compile。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
