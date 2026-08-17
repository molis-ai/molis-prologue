# WO-ITEM-05-008-DOCK Product Function dispatch dock

> 本页是 ACT-ITEM-05-008 的 **008-DOCK** 唯一开工入口。实现者只读本页、CTR-ITEM-05-157、已验收 008-PEEK / 012-H。这是一份可独立观察的编排切片：PEEK 后再注入 012-H，用 durable `routeKey` 核验不透明 `profileRef`，再调一次 `execute` 必须不可达，**execute 恒 0**。不得调 Host，不得把 origin / path 放进 JS，不得发明 digest，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-DOCK` / `CTR-ITEM-05-157` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptDock`：008-PEEK → 012-H。**不覆盖** Host execute、三态、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-PEEK` / `WO-ITEM-03-012-H` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-MOOR`](./WO-ITEM-05-008-MOOR.md) 已冻 `ready/ready`。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` PEEK + 012-H；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-PEEK / 012-H | **closed** |
| `02` Host execute / 三态 / origin | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

durable `run.profile` 之后才能再走官方两阶段 prepare Port：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，compile=0
- CITE 后：handle + `profileRef` 三键，compile=1，execute=0
- 再调一次 `execute`：`MODEL_INPUT_INVALID` 映射后不得发网，compile 不再增加
- 未 cite：`RECONCILIATION_REQUIRED`，compile=0
- `profileRef.id` 必须等于 `mnrp:` + durable `routeKey`
- 禁止键含 `execute` / `origin` / `path` / `url` / `authorization`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`
- 不发明 digest

### 1.1 非目标

Host execute / 三态；改 PEEK / 012-H 产品文件；008 整页；004-AO。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,networkHost}`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptDock({ operation, networkHost })
prepare({ operationRef })
→ 008-PEEK project
→ networkHost.prepare({
     schemaVersion:1,
     requestBodyDigest: peek.request.requestBodyDigest,
     routeKey: peek.routeKey,
     providerEffect:0
   })
→ profileRef.id 必须等于 "mnrp:" + peek.routeKey
→ { ...peek, profileRef }
```

function 不得 import `model/application`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PEEK.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-BIND.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-DOCK.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-MOOR.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-H.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-dock.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-dock.test.ts
```

禁止改 PEEK / 012-H 产品文件。数字字面不得下划线。

factory `{operation,networkHost}`。一键 `operationRef`。

## 5. Contract

### CTR-ITEM-05-157

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-dock.ts#createProductFunctionRunPreparedAttemptDock`。无 public export。

**输入 / 输出：** 一键 → handle + opaque `profileRef`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 cite `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 008-MOOR。

**版本：** `1`。execute 三态 / origin 进入 JS / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

CITE 后 prepare → `profileRef.id` 等于 `mnrp:` + routeKey，compile=1。extra-key 零 compile。未 cite reconcile。008-PEEK / 012-H 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-dock.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-peek.test.ts packages/sdk/test/item-03/model-network-host-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

PEEK 失败不 compile。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
