# WO-ITEM-05-008-TIE Product Function dispatch tie

> 本页是 ACT-ITEM-05-008 的 **008-TIE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-111、已验收 008-LOCK / 008-HOOK。这是一份可独立观察的编排切片：fence 后一次 persist 先 008-LOCK，再 008-HOOK，交出 handle + 官方 prepare Port。不得 execute，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-TIE` / `CTR-ITEM-05-111` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptTie`：008-LOCK → 008-HOOK。**不覆盖** Host execute、012 整页 |
| 已完成前置 | `WO-ITEM-05-008-LOCK` / `008-HOOK` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-QUIT`](./WO-ITEM-05-008-QUIT.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-STOP`](./WO-ITEM-05-008-STOP.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` LOCK + HOOK；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-LOCK / 008-HOOK | **closed** |
| `02` 012 Host / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

fence 后一条编排同时持久化 prepare 并走官方 Port：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，LOCK persist=0，compile=0
- SEAL 后 persist：`runStage=prompt_persisted`，`prepare` 两键，`phase=prepare`，compile=1，operation rev 13
- 同 factory 再调：STORE prepare=0
- 未 seal：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`

### 1.1 非目标

execute / Host；改 LOCK / HOOK 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,requestPrepare,dispatchIntent,dispatchPrepare}`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptTie({
  operation, requestPrepare, dispatchIntent, dispatchPrepare
})
persist({ 五键 LOCK })
→ 008-LOCK persist
→ 008-HOOK prepare({ operationRef })
→ HOOK handle + phase=prepare
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-LOCK.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-HOOK.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-TIE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-tie.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-tie.test.ts
```

禁止改 LOCK / HOOK 产品文件。数字字面不得下划线。

factory `{operation,requestPrepare,dispatchIntent,dispatchPrepare}`。五键与 LOCK 相同。

## 5. Contract

### CTR-ITEM-05-111

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-tie.ts#createProductFunctionRunPreparedAttemptTie`。无 public export。

**输入 / 输出：** 五键 → HOOK handle + `{phase:"prepare",providerEffect:0}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 008-QUIT。

**版本：** `1`。execute / Host / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 persist → handle + `phase=prepare`，compile=1，rev 13。再调 STORE prepare=0。extra-key 零 persist / 零 compile。008-LOCK / 008-HOOK 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-tie.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-lock.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-hook.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

LOCK 失败不 hook。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
