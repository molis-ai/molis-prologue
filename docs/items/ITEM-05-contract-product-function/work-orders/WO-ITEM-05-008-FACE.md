# WO-ITEM-05-008-FACE Product Function dispatch face

> 本页是 ACT-ITEM-05-008 的 **008-FACE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-136、已验收 008-WRAP / 008-LOOK。这是一份可独立观察的编排切片：inspect 必须看到 durable `run.header`，**execute 恒 0**。不得调 Host，不得发明 origin / digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-FACE` / `CTR-ITEM-05-136` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptFace`：008-LOOK → 必须带 `run.header`。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-WRAP` / `WO-ITEM-05-008-LOOK` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-FOLD`](./WO-ITEM-05-008-FOLD.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-TEAR`](./WO-ITEM-05-008-TEAR.md)。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` LOOK + 004-AM `run.header`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-WRAP / 008-LOOK | **closed** |
| `02` 012 Host / origin / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

header 已 durable 后，投影必须带同一 `content-type: application/json`：

- extra-key：`FUNCTION_NOT_EXECUTABLE`
- WRAP 后 project：handle + `run.header` 三键，execute=0
- 未 wrap：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url` / `authorization`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`

### 1.1 非目标

execute / Host / origin；改 LOOK / WRAP 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation}`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptFace({ operation })
project({ operationRef })
→ 008-LOOK project
→ inspect run.header 必须 {headerName:"content-type",headerValue:"application/json",providerEffect:0}
→ { ...look, headerName:"content-type", headerValue:"application/json" }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-WRAP.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-FACE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-face.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-face.test.ts
```

禁止改 LOOK / WRAP 产品文件。数字字面不得下划线。

factory `{operation}`。一键 `operationRef`。

## 5. Contract

### CTR-ITEM-05-136

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-face.ts#createProductFunctionRunPreparedAttemptFace`。无 public export。

**输入 / 输出：** 一键 → handle + `run.header`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 wrap `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 persist+face。

**版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

WRAP 后 project → handle + `content-type: application/json`。extra-key 失败。未 wrap reconcile。008-WRAP / 008-LOOK 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-face.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-wrap.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-look.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

未 wrap 不发明 header。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
