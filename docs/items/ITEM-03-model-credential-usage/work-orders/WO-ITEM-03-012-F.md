# WO-ITEM-03-012-F Host-owned P0 route profile Contract

> 本页是 ACT-ITEM-03-012 的 **012-F** 唯一开工入口。实现者只读本页、CTR-ITEM-03-029、已验收 012-E。这是 `BLOCK-03-012-05` 的最小 Contract 纠偏：冻 Host 持有的 P0 origin/path/auth 表，JS 只交出 `routeKey` 与不透明 `profileRef`，**不调 Host / execute，不把 origin / path / digest 放进 JS 输出**。不得把 012 / 010 / 05-008 / 04-011 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-F` / `CTR-ITEM-03-029` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileModelDispatchRouteProfileIntentV1` + Application `createModelDispatchRouteProfilePrepare` + Host-owned P0 lookup 表。**不覆盖** Host execute、network command、`networkRequestDigest`、012 整页 |
| 已完成前置 | `WO-ITEM-03-012-E` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-BIND`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-BIND.md) 与 [`WO-ITEM-03-012-H`](./WO-ITEM-03-012-H.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-DOCK`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-DOCK.md) 已冻 `ready/ready`。012 / 010 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 012-E 七键 + Host 查表键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-E | **closed** |
| `02` Host execute / network command / digest | **out of scope** |
| `03` 012 / 010 / 008 整页 | **out of scope** |

本页关闭 `BLOCK-03-012-05` 的 Contract 半边：P0 origin/path/auth 表只活在 Host；compatible 保持 P0 unavailable（归 ACT-022）。012-01/03/04 execute Port 仍 open。

## 1. 功能与目标

JS 不得构造 URL，但 Host 查表前必须有可观察的不透明 profile ref：

- extra-key / `execute` / `origin` / `path` / `url` / `authorization` / `endpoint`：`MODEL_INPUT_INVALID`，compile=0
- 合法 openai / anthropic：012-E 七键 + `profileRef={kind:"model-network-route-profile",id:"mnrp:<routeKey>",revision:1}`，`providerEffect=0`
- compatible：`MODEL_INPUT_INVALID`
- Domain / Application 源码不得出现 `https://`、origin、path 字面
- 不发明 `networkRequestDigest` / `targetFingerprint` / `profileDigest`
- 不 import `adapters/` / `session/application` / `function/**` / `host/`

Host-owned 表（只写进 Contract / 012 §4.2，不进 JS 输出）：

| routeKey | origin | path | authScheme | Host 另写 |
|---|---|---|---|---|
| `openai.chat-completions.v1` | `https://api.openai.com` | `/v1/chat/completions` | `bearer` | `Authorization` 由 Host 用 token 装配 |
| `anthropic.messages.v1` | `https://api.anthropic.com` | `/v1/messages` | `x-api-key` | `x-api-key` 由 Host 用 token 装配；`anthropic-version=2023-06-01` |

`redirectPolicy` 恒 `deny`。`openai-compatible.chat-completions.v1` P0 unavailable，归 ACT-022。

### 1.1 非目标

Host execute / credential / Policy；改 012-A～E 产品文件；012 整页；把 origin/path 放进 JS 返回值。

## 2. 必要背景与系统边界

ITEM-03 独占 `model/**` 与 `test/item-03/**`。012-A～E 产品文件不变。无 `Date`。不发明 digest。

## 3. 架构位置与调用链

```text
createModelDispatchRouteProfilePrepare({ compile })
prepare({ schemaVersion:1, requestBodyDigest, routeKey, providerEffect:0 })
→ compile.compileModelDispatchRouteProfile(四键)
→ { schemaVersion:1, phase:"prepare", routeKey, method:"POST", authScheme,
    headerName:"content-type", headerValue:"application/json",
    profileRef:{kind:"model-network-route-profile",id:"mnrp:<routeKey>",revision:1},
    providerEffect:0 }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-E.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-F.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-YANK.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/domain/dispatch-route-profile-intent.ts
packages/sdk/src/model/application/dispatch-route-profile-prepare.ts
packages/sdk/test/item-03/dispatch-route-profile-prepare.test.ts
```

禁止改 012-A～E / adapter 产品文件。数字字面不得下划线。内部 compile 与 Port 留在本 WO。

factory `{compile}` 须有 `compileModelDispatchRouteProfile`。

## 5. Contract

### CTR-ITEM-03-029

**Surface：** `packages/sdk/src/model/domain/dispatch-route-profile-intent.ts#compileModelDispatchRouteProfileIntentV1` 与 `packages/sdk/src/model/application/dispatch-route-profile-prepare.ts#createModelDispatchRouteProfilePrepare`。无 public export。

**输入 / 输出：** 四键 → 012-E 七键 + 不透明 `profileRef`。

**稳定错误：** extra-key / `execute` / origin / path / compatible / 非法 `providerEffect` `MODEL_INPUT_INVALID`。

**Mock / 消费方：** 组合测试。后继 008 核验 `profileRef`。

**版本：** `1`。origin 进入 JS 输出 / Host execute / 012 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。origin/path 只活在 Host 表。

## 7. 验收

合法 openai / anthropic 交出匹配 `profileRef`，execute=0。compatible / extra-key / origin 零 compile。Domain 源码不含 `https://`。012-E 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/dispatch-route-profile-prepare.test.ts packages/sdk/test/item-03/dispatch-route-header-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

非法 route 不进入 Host。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。012 / 010 / 008 整页保持 blocked。
