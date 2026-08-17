# WO-ITEM-03-012-D Model dispatch P0 method and authScheme

> 本页是 ACT-ITEM-03-012 的 **012-D** 唯一开工入口。实现者只读本页、CTR-ITEM-03-027、已验收 012-C / 008-SLIP。这是一份可独立观察的切片：在已冻结 P0 `routeKey` 之上，再收 adapter 已写死的 `method=POST` 与 `authScheme`，**不调 Host / execute，不发明 origin / path / digest**。不得把 012 / 010 / 05-008 / 04-011 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-D` / `CTR-ITEM-03-027` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileModelDispatchRouteAuthIntentV1` + Application `createModelDispatchRouteAuthPrepare`。**不覆盖** Host profile、origin/path、`networkRequestDigest`、012 整页 |
| 已完成前置 | `WO-ITEM-03-012-C` / `WO-ITEM-05-008-SLIP` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-AUTH`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-AUTH.md) 已 `done`；下一主链路 [`WO-ITEM-04-004-AL`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AL.md)。012 / 010 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 012-C `routeKey` + adapter 已冻 POST / auth header owner；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-C / 008-SLIP | **closed** |
| `02` origin / path / Host profile / execute | **out of scope** |
| `03` 012 / 010 / 008 整页 | **out of scope** |

`BLOCK-03-012-05` 的 Host origin/path 仍 open。本页只收 JS 侧已冻结字面：`method` 恒 `POST`；`openai.chat-completions.v1` → `authScheme=bearer`；`anthropic.messages.v1` → `authScheme=x-api-key`。

## 1. 功能与目标

JS 不得传 URL，但 Host 查 profile 前必须先有可观察的 method / authScheme 闭集：

- extra-key / `execute` / `origin` / `path` / `url` / `authorization`：`MODEL_INPUT_INVALID`，compile=0
- 合法 openai：`method=POST`，`authScheme=bearer`，`providerEffect=0`
- 合法 anthropic：`method=POST`，`authScheme=x-api-key`，`providerEffect=0`
- compatible：`MODEL_INPUT_INVALID`
- 不发明 `networkRequestDigest` / origin / path
- 不 import `adapters/` / `session/application` / `function/**` / `host/`

### 1.1 非目标

Host / execute / credential / Policy；改 012-A / 012-B / 012-C 产品文件；012 整页。

## 2. 必要背景与系统边界

ITEM-03 独占 `model/**` 与 `test/item-03/**`。012-A/B/C 产品文件不变。无 `Date`。不发明 digest。

## 3. 架构位置与调用链

```text
createModelDispatchRouteAuthPrepare({ compile })
prepare({ schemaVersion:1, requestBodyDigest, routeKey, providerEffect:0 })
→ compile.compileModelDispatchRouteAuth(四键)
→ { schemaVersion:1, phase:"prepare", routeKey, method:"POST", authScheme, providerEffect:0 }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-C.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-D.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SLIP.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/domain/dispatch-route-auth-intent.ts
packages/sdk/src/model/application/dispatch-route-auth-prepare.ts
packages/sdk/test/item-03/dispatch-route-auth-prepare.test.ts
```

禁止改 012-A / 012-B / 012-C / adapter 产品文件。数字字面不得下划线。内部 compile 与 Port 留在本 WO。

factory `{compile}` 须有 `compileModelDispatchRouteAuth`。

## 5. Contract

### CTR-ITEM-03-027

**Surface：** `packages/sdk/src/model/domain/dispatch-route-auth-intent.ts#compileModelDispatchRouteAuthIntentV1` 与 `packages/sdk/src/model/application/dispatch-route-auth-prepare.ts#createModelDispatchRouteAuthPrepare`。无 public export。

**输入 / 输出：** 四键 → `{phase:"prepare",routeKey,method:"POST",authScheme,providerEffect:0}`。

**稳定错误：** extra-key / `execute` / compatible / 非法 `providerEffect` `MODEL_INPUT_INVALID`。

**Mock / 消费方：** 组合测试。后继 008 auth 编排。

**版本：** `1`。origin / Host / execute / 012 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。compile 失败按 `MODEL_INPUT_INVALID` 关闭。

## 7. 验收

合法 openai / anthropic 交出 `method=POST` 与对应 `authScheme`。compatible / extra-key / `execute` 零 compile。012-C 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/dispatch-route-auth-prepare.test.ts packages/sdk/test/item-03/dispatch-route-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

非法 route 不进入 Host。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。012 / 010 / 008 整页保持 blocked。
