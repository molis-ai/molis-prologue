# WO-ITEM-03-012-C Model dispatch P0 routeKey

> 本页是 ACT-ITEM-03-012 的 **012-C** 唯一开工入口。实现者只读本页、CTR-ITEM-03-026、已验收 012-B / 008-HALT。这是一份可独立观察的切片：两阶段 dispatch 的 prepare 在已有 `providerEffect=0` 之外，再收已冻结的 P0 `routeKey` 闭集，**不调 Host / execute，不发明 origin / path / digest**。不得把 012 / 010 / 05-008 / 04-011 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-C` / `CTR-ITEM-03-026` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileModelDispatchRouteIntentV1` + Application `createModelDispatchRoutePrepare`。**不覆盖** Host profile、origin/path、`networkRequestDigest`、012 整页 |
| 已完成前置 | `WO-ITEM-03-012-B` / `WO-ITEM-05-008-HALT` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-ROUTE`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-ROUTE.md) 已 `done`；下一主链路 [`WO-ITEM-03-012-D`](./WO-ITEM-03-012-D.md)。012 / 010 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 012-B prepare + 已冻结 adapter `routeKey` 字面；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-B / 008-HALT | **closed** |
| `02` origin / path / Host profile / execute | **out of scope** |
| `03` 012 / 010 / 008 整页 | **out of scope** |

`BLOCK-03-012-05` 的 Host origin/path 仍 open。本页只收 JS 侧已冻结 P0 `routeKey`，并把 `openai-compatible.chat-completions.v1` 标为 P0 unavailable。

## 1. 功能与目标

HALT 已能在 Host 前 fail。下一步要在不发明 URL 的前提下，把 caller 传入的 `routeKey` 收成可观察闭集：

- extra-key / `execute` / `dispatch` / `origin` / `path` / `url` / `authorization`：`MODEL_INPUT_INVALID`，compile=0
- 合法：`routeKey` 只能是 `openai.chat-completions.v1` 或 `anthropic.messages.v1`，`phase="prepare"`，`providerEffect=0`
- `openai-compatible.chat-completions.v1`：`MODEL_INPUT_INVALID`（P0 locator unavailable）
- `providerEffect` 必须是 `0`
- 不发明 `networkRequestDigest` / `targetFingerprint` / `profileDigest`
- 不 import `adapters/` / `session/application` / `function/**` / `host/`

### 1.1 非目标

Host / execute / credential / Policy；改 012-A / 012-B 产品文件；012 整页。

## 2. 必要背景与系统边界

ITEM-03 独占 `model/**` 与 `test/item-03/**`。012-A/B 三键 prepare 不变。无 `Date`。不发明 digest。

## 3. 架构位置与调用链

```text
createModelDispatchRoutePrepare({ compile })
prepare({ schemaVersion:1, requestBodyDigest, routeKey, providerEffect:0 })
→ compile.compileModelDispatchRoute(四键)
→ { schemaVersion:1, phase:"prepare", routeKey, providerEffect:0 }
```

`routeKey` 闭集只含两个 P0 字面。compatible 与任意 URL 键一律 `MODEL_INPUT_INVALID`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-B.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-C.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-HALT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/domain/dispatch-route-intent.ts
packages/sdk/src/model/application/dispatch-route-prepare.ts
packages/sdk/test/item-03/dispatch-route-prepare.test.ts
```

禁止改 012-A / 012-B / adapter 产品文件。数字字面不得下划线。内部 compile 与 Port 留在本 WO，不再拆微 WO。

factory `{compile}` 须有 `compileModelDispatchRoute`。

## 5. Contract

### CTR-ITEM-03-026

**Surface：** `packages/sdk/src/model/domain/dispatch-route-intent.ts#compileModelDispatchRouteIntentV1` 与 `packages/sdk/src/model/application/dispatch-route-prepare.ts#createModelDispatchRoutePrepare`。无 public export。

**输入 / 输出：** 四键 → `{phase:"prepare",routeKey,providerEffect:0}`。

**稳定错误：** extra-key / `execute` / compatible / 非法 `providerEffect` `MODEL_INPUT_INVALID`。

**Mock / 消费方：** 组合测试。后继 008-ROUTE。

**版本：** `1`。origin / Host / execute / 012 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。compile 失败按 `MODEL_INPUT_INVALID` 关闭。

## 7. 验收

合法 openai / anthropic `routeKey` 交出 `phase=prepare` 且 `providerEffect=0`。compatible / extra-key / `execute` 零 compile。012-B 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/dispatch-route-prepare.test.ts packages/sdk/test/item-03/dispatch-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

非法 route 不进入 Host。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。012 / 010 / 008 整页保持 blocked。
