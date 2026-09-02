# WO-ITEM-05-008-BIND Product Function dispatch bind

> 本页是 ACT-ITEM-05-008 的 **008-BIND** 唯一开工入口。实现者只读本页、CTR-ITEM-05-153、已验收 008-PEEK / 012-F。这是一份可独立观察的编排切片：PEEK 后再注入 012-F，用 durable `routeKey` 核验不透明 `profileRef`，**execute 恒 0**。不得调 Host，不得把 origin / path 放进 JS 输出，不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-008` 切片 `05-008-BIND` / `CTR-ITEM-05-153` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createProductFunctionRunPreparedAttemptBind`：008-PEEK → 012-F。**不覆盖** Host execute、origin/path、008 整页 |
| 已完成前置 | `WO-ITEM-05-008-PEEK` / `WO-ITEM-03-012-F` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-KNOT`](./WO-ITEM-05-008-KNOT.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-SLASH`](./WO-ITEM-05-008-SLASH.md) 已冻 `ready/ready`。007 / 008 / 04-011 / 03-010 / 03-012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` PEEK + 012-F；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 008-PEEK / 012-F | **closed** |
| `02` Host execute / origin 实现 | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-012 / FX-015 | **out of scope** |

## 1. 功能与目标

durable `run.profile` 之后才能再走官方 profileRef Port，且必须与 `routeKey` 一致：

- extra-key：`FUNCTION_NOT_EXECUTABLE`，compile=0
- CITE 后：handle + `profileRef` 三键，compile=1，execute=0
- 未 cite：`RECONCILIATION_REQUIRED`，compile=0
- compile `profileRef.id` 必须等于 `mnrp:` + durable `routeKey`
- 禁止键含 `execute` / `origin` / `path` / `url` / `authorization`
- 不 import `session/application` / `model/domain` / `model/application` / `adapters/`
- 不发明 digest

### 1.1 非目标

execute / Host / origin 实现；改 PEEK / 012-F 产品文件；008 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `function/**` 与 `test/item-05/**`。factory `{operation,dispatchRouteProfile}`。无 `Date`。

## 3. 架构位置与调用链

```text
createProductFunctionRunPreparedAttemptBind({ operation, dispatchRouteProfile })
prepare({ operationRef })
→ 008-PEEK project
→ dispatchRouteProfile.prepare({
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
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-NOTE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-BIND.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-KNOT.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-YANK.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-F.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/function/application/run-product-function-prepared-attempt-bind.ts
packages/sdk/test/item-05/run-product-function-prepared-attempt-bind.test.ts
```

禁止改 PEEK / 012-F 产品文件。数字字面不得下划线。

factory `{operation,dispatchRouteProfile}`。一键 `operationRef`。

## 5. Contract

### CTR-ITEM-05-153

**Surface：** `packages/sdk/src/function/application/run-product-function-prepared-attempt-bind.ts#createProductFunctionRunPreparedAttemptBind`。无 public export。

**输入 / 输出：** 一键 → handle + opaque `profileRef`。

**稳定错误：** extra-key `FUNCTION_NOT_EXECUTABLE`；未 cite `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 组合测试。后继 008-KNOT。

**版本：** `1`。execute / origin 进入 JS / 008 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

CITE 后 prepare → `profileRef.id` 等于 `mnrp:` + routeKey，compile=1。extra-key 零 compile。未 cite reconcile。008-PEEK / 012-F 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-product-function-prepared-attempt-bind.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-peek.test.ts packages/sdk/test/item-03/dispatch-route-profile-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

PEEK 失败不 compile。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 / 03-012 整页保持 blocked。
