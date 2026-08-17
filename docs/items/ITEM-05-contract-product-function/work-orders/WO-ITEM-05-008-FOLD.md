# WO-ITEM-05-008-FOLD Product Function dispatch fold

> 本页是 ACT-ITEM-05-008 的 **008-FOLD** 唯一开工入口。实现者只读本页、CTR-ITEM-05-137、已验收 008-WRAP / 008-FACE。这是一份可独立观察的编排切片：fence 后一次 persist 先 008-WRAP，再 008-FACE，inspect 必须带 `run.header`，**execute 恒 0**。不得调 Host，不得发明 origin / digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-FOLD` / `CTR-ITEM-05-137` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptFold`：008-WRAP → 008-FACE。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-WRAP` / `WO-ITEM-05-008-FACE` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-TEAR`](./WO-ITEM-05-008-TEAR.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-RIP`](./WO-ITEM-05-008-RIP.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` WRAP + FACE；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-WRAP / 008-FACE | **closed** |
| `02` 012 Host / origin / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

一次 persist 把唯一 `content-type: application/json` 写进 Operation，并立刻投影同一 `run.header`：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，persist=0
- SEAL 后 persist：handle + `run.header` 三键，execute=0
- 未 seal：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url` / `authorization`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`
- 不发明 digest
- 同 factory 二次 persist 必须 process-local cache

### 1.1 非目标

execute / Host / origin；改 WRAP / FACE 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,requestPrepare,dispatchIntent,dispatchRoute}`。无 `Date`。headerName / headerValue 由 WRAP 写死。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptFold({
  operation, requestPrepare, dispatchIntent, dispatchRoute
})
persist({ 十一键 WRAP })
→ 008-WRAP persist
→ 008-FACE project({ operationRef })
→ handle + run.header
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-WRAP.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-FOLD.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-fold.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-fold.test.ts
```

禁止改 WRAP / FACE 产品文件。数字字面不得下划线。

factory 四键。十一键输入。

## 5. Contract

### CTR-ITEM-05-137

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-fold.ts#createProductFunctionRunPreparedAttemptFold`。无 public export。

**输入 / 输出：** 十一键 → handle + `run.header`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 fail/cancel after header。

**版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 persist → handle + `content-type: application/json`，execute=0。extra-key 零 persist。008-WRAP / 008-FACE 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-fold.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-wrap.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-face.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

WRAP 失败不投影 header。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
