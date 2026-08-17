# WO-ITEM-05-008-CLEAT Product Function dispatch cleat

> 本页是 ACT-ITEM-05-008 的 **008-CLEAT** 唯一开工入口。实现者只读本页、CTR-ITEM-05-160、已验收 008-MOOR / 008-QUIT。这是一份可独立观察的编排切片：fence 后一次 persist 先 008-MOOR，再 008-QUIT，交出 cancelled handle，**execute 恒 0**。不得调 Host，不得把 origin / path 放进 JS，不得发明 digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-CLEAT` / `CTR-ITEM-05-160` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptCleat`：008-MOOR → 008-QUIT。**不覆盖** Host execute、三态、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-MOOR` / `WO-ITEM-05-008-QUIT` `done/accepted` |
| 直接后继 | JS 侧两阶段 prepare 失败/取消孪生已收口。[`WO-ITEM-02-018`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-018.md) 与 [`WO-ITEM-03-010-F`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-F.md) 已 `done`。下一主链路 [`WO-ITEM-05-008-SPLICE`](./WO-ITEM-05-008-SPLICE.md) 已冻 `ready/ready`。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` MOOR + QUIT；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-MOOR / 008-QUIT | **closed** |
| `02` Host execute / 三态 / origin | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

两阶段 prepare Port 核验之后在 Host 前取消收口：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，persist=0
- SEAL 后 persist：`outcome=cancelled`，`FUNCTION_CANCELLED`，execute=0
- 未 seal：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url` / `authorization`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`
- 不发明 digest

与 CAST / YANK / LOOSE 的差别：CAST 只写 `run.profile` 就取消（compile=0）；YANK 先 STITCH 核过七键再取消（012-E compile=1）；LOOSE 先 KNOT 核过 `profileRef` 再取消（012-F compile=1）；CLEAT 先 MOOR 核过两阶段 prepare 再取消（012-H compile=1）。

### 1.1 非目标

execute / Host / 三态；改 MOOR / QUIT 产品文件；008 整页；发明 012-G / 004-AO。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,requestPrepare,dispatchIntent,dispatchRoute,networkHost}`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptCleat({
  operation, requestPrepare, dispatchIntent, dispatchRoute, networkHost
})
persist({ 十二键 MOOR + terminalFingerprint, idempotencyKey })
→ 008-MOOR persist
→ 008-QUIT quit({ operationRef, terminalFingerprint, idempotencyKey })
→ cancelled handle
```

prefix after MOOR facts 17 / op 17 / attempt 16；QUIT 后再 +1 → facts 18 / op 18 / attempt 17。inspect 看 lastFact kind。QUIT 对外不暴露 attemptRef。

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
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-018.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-cleat.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-cleat.test.ts
```

禁止改 MOOR / QUIT 产品文件。数字字面不得下划线。

factory 五键。十四键输入。

## 5. Contract

### CTR-ITEM-05-160

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-cleat.ts#createProductFunctionRunPreparedAttemptCleat`。无 public export。

**输入 / 输出：** 十四键 → cancelled handle；execute=0。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 JS 侧两阶段 prepare 失败/取消孪生已收口；不要冻 012-G / 004-AO / Host execute。

**版本：** `1`。execute 三态 / origin 进入 JS / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 persist → cancelled handle，`FUNCTION_CANCELLED`，execute=0。extra-key 零 persist。008-MOOR / 008-QUIT 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-cleat.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-moor.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-quit.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

MOOR 失败不 quit。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
