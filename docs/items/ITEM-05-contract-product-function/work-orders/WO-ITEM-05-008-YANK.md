# WO-ITEM-05-008-YANK Product Function dispatch yank

> 本页是 ACT-ITEM-05-008 的 **008-YANK** 唯一开工入口。实现者只读本页、CTR-ITEM-05-152、已验收 008-STITCH / 008-QUIT。这是一份可独立观察的编排切片：fence 后一次 persist 先 008-STITCH，再 008-QUIT，交出 cancelled handle，**execute 恒 0**。不得调 Host，不得发明 origin / digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-YANK` / `CTR-ITEM-05-152` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptYank`：008-STITCH → 008-QUIT。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-STITCH` / `WO-ITEM-05-008-QUIT` `done/accepted` |
| 直接后继 | [`WO-ITEM-03-012-F`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-F.md) 与 [`WO-ITEM-05-008-BIND`](./WO-ITEM-05-008-BIND.md) 已 `done`。下一主链路 [`WO-ITEM-05-008-KNOT`](./WO-ITEM-05-008-KNOT.md) 已冻 `ready/ready`。Host execute 仍依赖 012-01/03/04。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` STITCH + QUIT；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-STITCH / 008-QUIT | **closed** |
| `02` 012 Host / origin / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

官方 012-E 七键 Port 核验之后在 Host 前取消收口：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，persist=0
- SEAL 后 persist：`outcome=cancelled`，`FUNCTION_CANCELLED`，execute=0
- 未 seal：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url` / `authorization`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`
- 不发明 digest

与 CAST 的差别：CAST 只写 `run.profile` 就取消（compile=0）；YANK 先 STITCH 核过七键再取消（compile=1）。

### 1.1 非目标

execute / Host / origin；改 STITCH / QUIT 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,requestPrepare,dispatchIntent,dispatchRoute,dispatchRouteHeader}`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptYank({
  operation, requestPrepare, dispatchIntent, dispatchRoute, dispatchRouteHeader
})
persist({ 十二键 STITCH + terminalFingerprint, idempotencyKey })
→ 008-STITCH persist
→ 008-QUIT quit({ operationRef, terminalFingerprint, idempotencyKey })
→ cancelled handle
```

prefix after STITCH facts 17 / op 17 / attempt 16；QUIT 后再 +1 → facts 18 / op 18 / attempt 17。inspect 看 lastFact kind。QUIT 对外不暴露 attemptRef。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-STITCH.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-YANK.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-yank.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-yank.test.ts
```

禁止改 STITCH / QUIT 产品文件。数字字面不得下划线。

factory 五键。十四键输入。

## 5. Contract

### CTR-ITEM-05-152

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-yank.ts#createProductFunctionRunPreparedAttemptYank`。无 public export。

**输入 / 输出：** 十四键 → cancelled handle；execute=0。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继转到 `BLOCK-03-012-05`，不再冻 008 实现切片。

**版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 persist → cancelled handle，`FUNCTION_CANCELLED`，execute=0。extra-key 零 persist。008-STITCH / 008-QUIT 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-yank.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-stitch.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-quit.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

STITCH 失败不 quit。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
