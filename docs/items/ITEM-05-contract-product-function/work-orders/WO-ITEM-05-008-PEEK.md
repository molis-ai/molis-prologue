# WO-ITEM-05-008-PEEK Product Function dispatch peek

> 本页是 ACT-ITEM-05-008 的 **008-PEEK** 唯一开工入口。实现者只读本页、CTR-ITEM-05-145、已验收 008-CITE / 008-FACE。这是一份可独立观察的编排切片：inspect 必须看到 durable `run.profile`，**execute 恒 0**。不得调 Host，不得发明 origin / digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-PEEK` / `CTR-ITEM-05-145` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptPeek`：008-FACE → 必须带 `run.profile`。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-CITE` / `WO-ITEM-05-008-FACE` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-NOTE`](./WO-ITEM-05-008-NOTE.md) 与 [`WO-ITEM-05-008-BIND`](./WO-ITEM-05-008-BIND.md) 已 `done`。官方 010-I 对账 [`WO-ITEM-05-008-SEIZE`](./WO-ITEM-05-008-SEIZE.md) 已 `done`。官方写入核验 [`WO-ITEM-05-008-ATTEST`](./WO-ITEM-05-008-ATTEST.md) 已 `done`。下一主链路 [`WO-ITEM-05-008-READ`](./WO-ITEM-05-008-READ.md) 已冻 `ready/ready`。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` FACE + 004-AN `run.profile`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-CITE / 008-FACE | **closed** |
| `02` 012 Host / origin / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

官方 012-E 闭集已 durable 后，投影必须带同一 `run.profile`：

- extra-key：`FUNCTION_NOT_EXECUTABLE`
- CITE 后 project：handle + `run.profile` 七键，execute=0
- 未 cite：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url` / `authorization`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`
- 不发明 digest

### 1.1 非目标

execute / Host / origin；改 FACE / CITE 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation}`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptPeek({ operation })
project({ operationRef })
→ 008-FACE project
→ inspect run.profile 必须 {
     phase:"prepare",
     routeKey,
     method:"POST",
     authScheme,
     headerName:"content-type",
     headerValue:"application/json",
     providerEffect:0
   }
→ { ...face, phase:"prepare" }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-CITE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PEEK.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-NOTE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-peek.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-peek.test.ts
```

禁止改 FACE / CITE 产品文件。数字字面不得下划线。

factory `{operation}`。一键 `operationRef`。

## 5. Contract

### CTR-ITEM-05-145

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-peek.ts#createProductFunctionRunPreparedAttemptPeek`。无 public export。

**输入 / 输出：** 一键 → handle + `run.profile`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 cite `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 008-NOTE。

**版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

CITE 后 project → handle + 官方 012-E 闭集。extra-key 失败。未 cite reconcile。008-CITE / 008-FACE 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-peek.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-cite.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-face.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

未 cite 不发明 profile。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
