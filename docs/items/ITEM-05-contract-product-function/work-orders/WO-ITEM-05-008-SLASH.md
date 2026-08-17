# WO-ITEM-05-008-SLASH Product Function dispatch slash

> 本页是 ACT-ITEM-05-008 的 **008-SLASH** 唯一开工入口。实现者只读本页、CTR-ITEM-05-155、已验收 008-KNOT / 008-FAIL。这是一份可独立观察的编排切片：fence 后一次 persist 先 008-KNOT，再 008-FAIL，交出 failed handle，**execute 恒 0**。不得调 Host，不得把 origin / path 放进 JS，不得发明 digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-SLASH` / `CTR-ITEM-05-155` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptSlash`：008-KNOT → 008-FAIL。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-KNOT` / `WO-ITEM-05-008-FAIL` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-LOOSE`](./WO-ITEM-05-008-LOOSE.md) 已 `done`。JS 侧 `profileRef` 失败/取消孪生已收口。下一主链路依赖 012-01/03/04。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` KNOT + FAIL；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-KNOT / 008-FAIL | **closed** |
| `02` Host execute / origin / path | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

不透明 `profileRef` Port 核验之后在 Host 前失败收口：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，persist=0
- SEAL 后 persist：`outcome=failed`，errorCode 为闭集 007-O 码，execute=0
- 未 seal：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url` / `authorization`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`
- 不发明 digest

与 SCAN / REND 的差别：SCAN 只写 `run.profile` 就失败（compile=0）；REND 先 STITCH 核过七键再失败（012-E compile=1）；SLASH 先 KNOT 核过 `profileRef` 再失败（012-F compile=1）。

### 1.1 非目标

execute / Host / origin；改 KNOT / FAIL 产品文件；008 整页；同时冻 QUIT 孪生。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,requestPrepare,dispatchIntent,dispatchRoute,dispatchRouteProfile}`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptSlash({
  operation, requestPrepare, dispatchIntent, dispatchRoute, dispatchRouteProfile
})
persist({ 十二键 KNOT + terminalFingerprint, errorCode, idempotencyKey })
→ 008-KNOT persist
→ 008-FAIL fail({ operationRef, terminalFingerprint, errorCode, idempotencyKey })
→ failed handle
```

prefix after KNOT facts 17 / op 17 / attempt 16；FAIL 后再 +1 → facts 18 / op 18 / attempt 17。inspect 看 lastFact kind。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-KNOT.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SLASH.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-LOOSE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-slash.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-slash.test.ts
```

禁止改 KNOT / FAIL 产品文件。数字字面不得下划线。

factory 五键。十五键输入。

## 5. Contract

### CTR-ITEM-05-155

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-slash.ts#createProductFunctionRunPreparedAttemptSlash`。无 public export。

**输入 / 输出：** 十五键 → failed handle；execute=0。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 008-LOOSE。

**版本：** `1`。execute / origin 进入 JS / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 persist → failed handle，`FUNCTION_PREPARE_UNAVAILABLE`，execute=0。extra-key 零 persist。008-KNOT / 008-FAIL 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-slash.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-knot.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-fail.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

KNOT 失败不 fail。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
