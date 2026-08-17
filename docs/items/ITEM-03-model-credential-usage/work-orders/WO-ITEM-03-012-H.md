# WO-ITEM-03-012-H JS two-stage Host-prepare Port

> 本页是 ACT-ITEM-03-012 的 **012-H** 唯一开工入口。实现者只读本页、CTR-ITEM-03-030、已验收 012-F。这是 `BLOCK-03-012-01` 的最小 Contract 纠偏：用两阶段 Port 替换 CTR-004 一阶段 `dispatch()`，`prepare` 注入 012-F 且 Provider effect 恒 0，**`execute` 存在但不可达**。不得调 Host，不得发网，不得发明 digest，不得把 origin / path 放进 JS，不得把 012 / 010 / 05-008 / 04-011 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-H` / `CTR-ITEM-03-030` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Port `createModelNetworkHostPrepare`：两阶段 `prepare` + 不可达 `execute`。**不覆盖** Host execute、三态、012 整页 |
| 已完成前置 | `WO-ITEM-03-012-F` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-DOCK`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-DOCK.md) 至 [`WO-ITEM-05-008-CLEAT`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-CLEAT.md) 与 [`WO-ITEM-03-010-F`](./WO-ITEM-03-010-F.md) 已 `done`。下一主链路 [`WO-ITEM-05-008-SPLICE`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SPLICE.md) 已冻 `ready/ready`。012 / 010 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 012-F Port + 两阶段 surface；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-F | **closed** |
| `02` Host execute / 三态 / digest | **out of scope** |
| `03` 012 / 010 / 008 整页 | **out of scope** |

本页关闭 `BLOCK-03-012-01` 的 Contract prepare 半边：一阶段 `dispatch()` 被两阶段 Port 替换；`prepare` 零 Provider effect。`execute` 三态仍归 03/04/08。

## 1. 功能与目标

JS 必须先看到可观察的 prepare，且 execute 还不能出门：

- extra-key / `origin` / `path` / `url` / `authorization`：`MODEL_INPUT_INVALID`，compile=0
- 合法 openai / anthropic：与 012-F 相同的不透明 `profileRef`，compile=1，`providerEffect=0`
- compatible：`MODEL_INPUT_INVALID`
- 返回对象 own key 恰好 `prepare` 与 `execute`
- `execute` 任意输入：`MODEL_INPUT_INVALID`，Host=0，012-F prepare=0，不得返回三态
- 源码不得出现 `https://`、origin、path 字面
- 不发明 `networkRequestDigest` / `targetFingerprint` / `profileDigest`
- 不 import `adapters/` / `session/application` / `function/**` / `host/`

### 1.1 非目标

Host execute / credential / Policy / native ledger；改 012-A～F 产品文件；012 整页；把 origin/path 放进 JS；冻 004-AO。

## 2. 必要背景与系统边界

ITEM-03 独占 `model/**` 与 `test/item-03/**`。012-A～F 产品文件不变。无 `Date`。不发明 digest。

## 3. 架构位置与调用链

```text
createModelNetworkHostPrepare({ profilePrepare })
  .prepare({ schemaVersion:1, requestBodyDigest, routeKey, providerEffect:0 })
→ profilePrepare.prepare(同四键)
→ 012-F 七键 + profileRef，providerEffect=0

  .execute(任意)
→ { status:"error", code:"MODEL_INPUT_INVALID" }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-F.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-H.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-LOOSE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-DOCK.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/ports/network-host.ts
packages/sdk/test/item-03/model-network-host-prepare.test.ts
```

禁止改 012-A～F / adapter / Host 产品文件。数字字面不得下划线。

factory `{profilePrepare}` 须有 `prepare`。

## 5. Contract

### CTR-ITEM-03-030

**Surface：** `packages/sdk/src/model/ports/network-host.ts#createModelNetworkHostPrepare`。无 public export。

**输入 / 输出：** 四键 prepare → 012-F 值；execute 任意 → `MODEL_INPUT_INVALID`。

**稳定错误：** `MODEL_INPUT_INVALID`。

**Mock / 消费方：** 组合测试。后继 008-DOCK。

**版本：** `1`。execute 三态 / Host 发网 / origin 进入 JS / 012 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。`execute` 不可达，不返回三态。

## 7. 验收

合法闭集交出 `profileRef`，compile=1。extra-key / origin / execute 调用零 compile。012-F 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-network-host-prepare.test.ts packages/sdk/test/item-03/dispatch-route-profile-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

非法 intent 不进入 Host。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。012 / 010 / 008 整页保持 blocked。
