# WO-ITEM-05-008-TEAR Product Function dispatch tear

> 本页是 ACT-ITEM-05-008 的 **008-TEAR** 唯一开工入口。实现者只读本页、CTR-ITEM-05-138、已验收 008-FOLD / 008-FAIL。这是一份可独立观察的编排切片：fence 后一次 persist 先 008-FOLD，再 008-FAIL，交出 failed handle，**execute 恒 0**。不得调 Host，不得发明 origin / digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-TEAR` / `CTR-ITEM-05-138` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptTear`：008-FOLD → 008-FAIL。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-FOLD` / `WO-ITEM-05-008-FAIL` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-RIP`](./WO-ITEM-05-008-RIP.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-HEM`](./WO-ITEM-05-008-HEM.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` FOLD + FAIL；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-FOLD / 008-FAIL | **closed** |
| `02` 012 Host / origin / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

durable `run.header` 之后在 Host 前失败收口：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，persist=0
- SEAL 后 persist：`outcome=failed`，errorCode 为闭集 007-O 码，execute=0
- 未 seal：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url` / `authorization`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`

### 1.1 非目标

execute / Host / origin；改 FOLD / FAIL 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,requestPrepare,dispatchIntent,dispatchRoute}`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptTear({
  operation, requestPrepare, dispatchIntent, dispatchRoute
})
persist({ 十一键 FOLD + terminalFingerprint, errorCode, idempotencyKey })
→ 008-FOLD persist
→ 008-FAIL fail({ operationRef, terminalFingerprint, errorCode, idempotencyKey })
→ failed handle
```

prefix after FOLD facts 16 / op 16 / attempt 15；FAIL 后再 +1 → facts 17 / op 17 / attempt 16。inspect 看 lastFact kind。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-FOLD.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-TEAR.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-tear.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-tear.test.ts
```

禁止改 FOLD / FAIL 产品文件。数字字面不得下划线。

factory 四键。十四键输入。

## 5. Contract

### CTR-ITEM-05-138

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-tear.ts#createProductFunctionRunPreparedAttemptTear`。无 public export。

**输入 / 输出：** 十四键 → failed handle；execute=0。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 cancel after header。

**版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 persist → failed handle，`FUNCTION_PREPARE_UNAVAILABLE`，execute=0。extra-key 零 persist。008-FOLD / 008-FAIL 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-tear.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-fold.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-fail.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

FOLD 失败不走 FAIL。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
