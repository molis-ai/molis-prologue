# WO-ITEM-05-008-TWINE Product Function dispatch twine

> 本页是 ACT-ITEM-05-008 的 **008-TWINE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-159、已验收 008-MOOR / 008-FAIL。这是一份可独立观察的编排切片：fence 后一次 persist 先 008-MOOR，再 008-FAIL，交出 failed handle，**execute 恒 0**。不得调 Host，不得把 origin / path 放进 JS，不得发明 digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-TWINE` / `CTR-ITEM-05-159` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptTwine`：008-MOOR → 008-FAIL。**不覆盖** Host execute、三态、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-MOOR` / `WO-ITEM-05-008-FAIL` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-CLEAT`](./WO-ITEM-05-008-CLEAT.md) 已 `done`。JS 侧两阶段 prepare 失败/取消孪生已收口。下一主链路 [`WO-ITEM-02-018`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-018.md) 已冻 `ready/ready`。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` MOOR + FAIL；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-MOOR / 008-FAIL | **closed** |
| `02` Host execute / 三态 / origin | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

两阶段 prepare Port 核验之后在 Host 前失败收口：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，persist=0
- SEAL 后 persist：`outcome=failed`，`FUNCTION_PREPARE_UNAVAILABLE`，execute=0
- 未 seal：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url` / `authorization`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`
- 不发明 digest

与 SCAN / SLASH 的差别：SCAN 只写 `run.profile` 就失败（compile=0）；SLASH 先 KNOT 核过 `profileRef` 再失败；TWINE 先 MOOR 核过两阶段 prepare 再失败。

### 1.1 非目标

execute / Host / 三态；改 MOOR / FAIL 产品文件；008 整页；同时冻 QUIT 孪生。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,requestPrepare,dispatchIntent,dispatchRoute,networkHost}`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptTwine({
  operation, requestPrepare, dispatchIntent, dispatchRoute, networkHost
})
persist({ 十二键 MOOR + terminalFingerprint, errorCode, idempotencyKey })
→ 008-MOOR persist
→ 008-FAIL fail({ operationRef, terminalFingerprint, errorCode, idempotencyKey })
→ failed handle
```

prefix after MOOR facts 17 / op 17 / attempt 16；FAIL 后再 +1 → facts 18 / op 18 / attempt 17。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-MOOR.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-TWINE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-CLEAT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-twine.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-twine.test.ts
```

禁止改 MOOR / FAIL 产品文件。数字字面不得下划线。

factory 五键。十五键输入。

## 5. Contract

### CTR-ITEM-05-159

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-twine.ts#createProductFunctionRunPreparedAttemptTwine`。无 public export。

**输入 / 输出：** 十五键 → failed handle；execute=0。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 008-CLEAT。

**版本：** `1`。execute 三态 / origin 进入 JS / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 persist → failed handle，`FUNCTION_PREPARE_UNAVAILABLE`，execute=0。extra-key 零 persist。008-MOOR / 008-FAIL 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-twine.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-moor.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-fail.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

MOOR 失败不 fail。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
