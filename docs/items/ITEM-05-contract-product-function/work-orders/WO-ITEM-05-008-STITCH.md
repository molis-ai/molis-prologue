# WO-ITEM-05-008-STITCH Product Function dispatch stitch

> 本页是 ACT-ITEM-05-008 的 **008-STITCH** 唯一开工入口。实现者只读本页、CTR-ITEM-05-150、已验收 008-NOTE / 008-LACE。这是一份可独立观察的编排切片：fence 后一次 persist 先 008-NOTE，再 008-LACE，inspect 必须带官方 012-E 七键且等于 durable `run.profile`，**execute 恒 0**。不得调 Host，不得发明 origin / digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-STITCH` / `CTR-ITEM-05-150` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptStitch`：008-NOTE → 008-LACE。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-NOTE` / `WO-ITEM-05-008-LACE` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-REND`](./WO-ITEM-05-008-REND.md) 与 [`WO-ITEM-05-008-YANK`](./WO-ITEM-05-008-YANK.md) 已 `done`。JS 侧 profile 车道已收口。下一主链路依赖 `BLOCK-03-012-05`。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` NOTE + LACE；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-NOTE / 008-LACE | **closed** |
| `02` 012 Host / origin / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

一次 persist 同时写 `run.profile` 并用官方 Port 核验同一七键：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，persist=0
- SEAL 后 persist：官方七键等于 durable `run.profile`，execute=0
- 未 seal：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url` / `authorization`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`
- 不发明 digest
- 同 factory 二次 persist 必须 process-local cache

### 1.1 非目标

execute / Host / origin；改 NOTE / LACE 产品文件；008 整页；发明 012-F。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,requestPrepare,dispatchIntent,dispatchRoute,dispatchRouteHeader}`。无 `Date`。LACE 只 compile，不再 CAS。rev 仍停在 17 / 16。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptStitch({
  operation, requestPrepare, dispatchIntent, dispatchRoute, dispatchRouteHeader
})
persist({ 十二键 NOTE })
→ 008-NOTE persist
→ 008-LACE prepare({ operationRef })
→ handle + 同一官方七键
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-NOTE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-STITCH.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-REND.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-stitch.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-stitch.test.ts
```

禁止改 NOTE / LACE 产品文件。数字字面不得下划线。

factory 五键。十二键输入。

## 5. Contract

### CTR-ITEM-05-150

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-stitch.ts#createProductFunctionRunPreparedAttemptStitch`。无 public export。

**输入 / 输出：** 十二键 → handle + 官方 012-E 七键。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 008-REND。

**版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 persist → handle + 同一官方七键，execute=0。extra-key 零 persist。008-NOTE / 008-LACE 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-stitch.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-note.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-lace.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

NOTE 失败不 lace。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
