# WO-ITEM-05-008-CRACK Product Function dispatch crack

> 本页是 ACT-ITEM-05-008 的 **008-CRACK** 唯一开工入口。实现者只读本页、CTR-ITEM-05-132、已验收 008-RIVET / 008-FAIL。这是一份可独立观察的编排切片：fence 后一次 persist 先 008-RIVET，再 008-FAIL，交出 failed handle，**execute 恒 0**。不得调 Host，不得发明 origin / digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-CRACK` / `CTR-ITEM-05-132` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptCrack`：008-RIVET → 008-FAIL。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-RIVET` / `008-FAIL` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-SPLIT`](./WO-ITEM-05-008-SPLIT.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` RIVET + FAIL；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-RIVET / 008-FAIL | **closed** |
| `02` 012 Host / origin / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

官方 method/authScheme Port 核验之后在 Host 前失败收口：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，persist=0
- SEAL 后 persist：`outcome=failed`，errorCode 为闭集 007-O 码，execute=0
- 未 seal：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`

### 1.1 非目标

execute / Host / origin；改 RIVET / FAIL 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,requestPrepare,dispatchIntent,dispatchRoute,dispatchRouteAuth}`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptCrack({
  operation, requestPrepare, dispatchIntent, dispatchRoute, dispatchRouteAuth
})
persist({ 十键 RIVET + terminalFingerprint, errorCode, idempotencyKey })
→ 008-RIVET persist
→ 008-FAIL fail({ operationRef, terminalFingerprint, errorCode, idempotencyKey })
→ failed handle
```

prefix after RIVET facts 15 / op 15 / attempt 14；FAIL 后再 +1。inspect 看 lastFact kind。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-RIVET.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-CRACK.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-crack.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-crack.test.ts
```

禁止改 RIVET / FAIL 产品文件。数字字面不得下划线。

factory 五键。十三键输入。

## 5. Contract

### CTR-ITEM-05-132

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-crack.ts#createProductFunctionRunPreparedAttemptCrack`。无 public export。

**输入 / 输出：** 十三键 → failed handle。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 cancel after rivet。

**版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 persist → failed，execute=0。extra-key 零 persist。008-RIVET / 008-FAIL 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-crack.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-rivet.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-fail.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

RIVET 失败不 fail。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
