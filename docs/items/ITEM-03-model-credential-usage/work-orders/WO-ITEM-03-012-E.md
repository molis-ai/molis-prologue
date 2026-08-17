# WO-ITEM-03-012-E Model dispatch P0 content-type

> 本页是 ACT-ITEM-03-012 的 **012-E** 唯一开工入口。实现者只读本页、CTR-ITEM-03-028、已验收 012-D / 008-SPLIT。这是一份可独立观察的切片：在已冻 `method` / `authScheme` 之上，再收 adapter 已写死的唯一 public header `content-type: application/json`，**不调 Host / execute，不发明 origin / path / digest**。不得把 012 / 010 / 05-008 / 04-011 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-E` / `CTR-ITEM-03-028` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileModelDispatchRouteHeaderIntentV1` + Application `createModelDispatchRouteHeaderPrepare`。**不覆盖** Host profile、origin/path、auth header 值、`networkRequestDigest`、012 整页 |
| 已完成前置 | `WO-ITEM-03-012-D` / `WO-ITEM-05-008-SPLIT` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-BAND`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-BAND.md) 已 `done`；[`WO-ITEM-03-012-F`](./WO-ITEM-03-012-F.md) 已 `done`。012 / 010 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 012-D + adapter 已冻 content-type；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-D / 008-SPLIT | **closed** |
| `02` origin / path / Host profile / execute | **out of scope** |
| `03` 012 / 010 / 008 整页 | **out of scope** |

`BLOCK-03-012-05` 的 Host origin/path 仍 open。本页只收 JS 侧已冻结字面：唯一 public header `name=content-type` 且 `value=application/json`。`authorization` / `x-api-key` / `anthropic-version` 仍归 Host。

## 1. 功能与目标

JS 不得传 secret header，但 Host 查 profile 前必须先有可观察的 content-type 闭集：

- extra-key / `execute` / `origin` / `path` / `url` / `authorization`：`MODEL_INPUT_INVALID`，compile=0
- 合法 openai / anthropic：`headerName="content-type"`，`headerValue="application/json"`，`providerEffect=0`
- compatible：`MODEL_INPUT_INVALID`
- 不发明 `networkRequestDigest` / origin / path
- 不 import `adapters/` / `session/application` / `function/**` / `host/`

### 1.1 非目标

Host / execute / credential / Policy；改 012-A / 012-B / 012-C / 012-D 产品文件；012 整页。

## 2. 必要背景与系统边界

ITEM-03 独占 `model/**` 与 `test/item-03/**`。012-A/B/C/D 产品文件不变。无 `Date`。不发明 digest。

## 3. 架构位置与调用链

```text
createModelDispatchRouteHeaderPrepare({ compile })
prepare({ schemaVersion:1, requestBodyDigest, routeKey, providerEffect:0 })
→ compile.compileModelDispatchRouteHeader(四键)
→ { schemaVersion:1, phase:"prepare", routeKey, method:"POST", authScheme,
    headerName:"content-type", headerValue:"application/json", providerEffect:0 }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-D.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-E.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SPLIT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/domain/dispatch-route-header-intent.ts
packages/sdk/src/model/application/dispatch-route-header-prepare.ts
packages/sdk/test/item-03/dispatch-route-header-prepare.test.ts
```

禁止改 012-A / 012-B / 012-C / 012-D / adapter 产品文件。数字字面不得下划线。内部 compile 与 Port 留在本 WO。

factory `{compile}` 须有 `compileModelDispatchRouteHeader`。

## 5. Contract

### CTR-ITEM-03-028

**Surface：** `packages/sdk/src/model/domain/dispatch-route-header-intent.ts#compileModelDispatchRouteHeaderIntentV1` 与 `packages/sdk/src/model/application/dispatch-route-header-prepare.ts#createModelDispatchRouteHeaderPrepare`。无 public export。

**输入 / 输出：** 四键 → `{phase:"prepare",routeKey,method:"POST",authScheme,headerName:"content-type",headerValue:"application/json",providerEffect:0}`。

**稳定错误：** extra-key / `execute` / compatible / 非法 `providerEffect` `MODEL_INPUT_INVALID`。

**Mock / 消费方：** 组合测试。后继 008 header 编排。

**版本：** `1`。origin / Host / execute / 012 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。compile 失败按 `MODEL_INPUT_INVALID` 关闭。

## 7. 验收

合法 openai / anthropic 交出唯一 `content-type: application/json`。compatible / extra-key / `execute` / `authorization` 零 compile。012-D 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/dispatch-route-header-prepare.test.ts packages/sdk/test/item-03/dispatch-route-auth-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

非法 route 不进入 Host。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。012 / 010 / 008 整页保持 blocked。
