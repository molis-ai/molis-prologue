# WO-ITEM-05-008-NOTE Product Function dispatch note

> 本页是 ACT-ITEM-05-008 的 **008-NOTE** 唯一开工入口。实现者只读本页、CTR-ITEM-05-146、已验收 008-CITE / 008-PEEK。这是一份可独立观察的编排切片：fence 后一次 persist 先 008-CITE，再 008-PEEK，inspect 必须带 `run.profile`，**execute 恒 0**。不得调 Host，不得发明 origin / digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready，不得占用 `FX-ITEM-05-015`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-NOTE` / `CTR-ITEM-05-146` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptNote`：008-CITE → 008-PEEK。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-CITE` / `WO-ITEM-05-008-PEEK` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-SCAN`](./WO-ITEM-05-008-SCAN.md)、[`WO-ITEM-05-008-CAST`](./WO-ITEM-05-008-CAST.md)、[`WO-ITEM-05-008-STITCH`](./WO-ITEM-05-008-STITCH.md)、[`WO-ITEM-05-008-BIND`](./WO-ITEM-05-008-BIND.md) 与 [`WO-ITEM-05-008-KNOT`](./WO-ITEM-05-008-KNOT.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-SLASH`](./WO-ITEM-05-008-SLASH.md) 已冻 `ready/ready`。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` CITE + PEEK；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-CITE / 008-PEEK | **closed** |
| `02` 012 Host / origin / execute | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

durable `run.profile` 之后一次 persist 交出已核验 handle：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，persist=0
- SEAL 后 persist：inspect `run.profile` 等于 `{phase:"prepare",routeKey,method:"POST",authScheme,headerName:"content-type",headerValue:"application/json",providerEffect:0}`，execute=0
- 未 seal：`RECONCILIATION_REQUIRED`
- 禁止键含 `execute` / `dispatch` / `fetch` / `Date` / `origin` / `path` / `url` / `authorization`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`
- 不发明 digest
- 同 factory 二次 persist 必须 process-local cache

### 1.1 非目标

execute / Host / origin；改 CITE / PEEK 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,requestPrepare,dispatchIntent,dispatchRoute}`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptNote({
  operation, requestPrepare, dispatchIntent, dispatchRoute
})
persist({ 十二键 CITE })
→ 008-CITE persist
→ 008-PEEK project({ operationRef })
→ inspect run.profile
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-CITE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-NOTE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SCAN.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-note.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-note.test.ts
```

禁止改 CITE / PEEK 产品文件。数字字面不得下划线。

factory 四键。十二键输入。

## 5. Contract

### CTR-ITEM-05-146

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-note.ts#createProductFunctionRunPreparedAttemptNote`。无 public export。

**输入 / 输出：** 十二键 → handle + `run.profile`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 seal `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 008-SCAN。

**版本：** `1`。execute / Host / origin / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

SEAL 后 persist → handle + 官方 012-E 闭集，execute=0。extra-key 零 persist。008-CITE / 008-PEEK 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-note.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-cite.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-peek.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

CITE 失败不投影 profile。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
