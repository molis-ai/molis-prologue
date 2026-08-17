# WO-ITEM-05-008-RIVET Product Function dispatch rivet

> 本页是 ACT-ITEM-05-008 的 **008-RIVET** 唯一开工入口。实现者只读本页、CTR-ITEM-05-131、已验收 008-GRIP / 008-PEG。这是一份可独立观察的编排切片：fence 后一次 persist 先 008-GRIP，再 008-PEG，交出官方 method/authScheme Port handle，**execute 恒 0**。不得调 Host，不得发明 origin / digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-RIVET` / `CTR-ITEM-05-131` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptRivet`：008-GRIP → 008-PEG。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-GRIP` / `008-PEG` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-CRACK`](./WO-ITEM-05-008-CRACK.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` GRIP + PEG；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-GRIP / 008-PEG | **closed** |
| `02` 012 Host / origin / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

一次 persist 同时写 `run.auth` 并用官方 Port 核验同一字面：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，persist=0
- SEAL 后 persist：同一 `method=POST` / `authScheme`，execute=0
- 未 seal：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`

### 1.1 非目标

execute / Host / origin；改 GRIP / PEG 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,requestPrepare,dispatchIntent,dispatchRoute,dispatchRouteAuth}`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptRivet({
  operation, requestPrepare, dispatchIntent, dispatchRoute, dispatchRouteAuth
})
persist({ 十键 GRIP })
→ 008-GRIP persist
→ 008-PEG prepare
→ handle + 同一 method/authScheme
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-GRIP.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-RIVET.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-rivet.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-rivet.test.ts
```

禁止改 GRIP / PEG 产品文件。数字字面不得下划线。

factory 五键。十键输入。

## 5. Contract

### CTR-ITEM-05-131

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-rivet.ts#createProductFunctionRunPreparedAttemptRivet`。无 public export。

**输入 / 输出：** 十键 → handle + 同一 `{method:"POST",authScheme}`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。

**版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 persist → 同一 POST/bearer，execute=0。extra-key 零 persist。008-GRIP / 008-PEG 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-rivet.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-grip.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-peg.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

GRIP 失败不 compile。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
