# WO-ITEM-03-012-J JS Host-cancel Port

> 本页是 ACT-ITEM-03-012 的 **012-J** 唯一开工入口。实现者只读本页、CTR-ITEM-03-037、已验收 012-I、012.md §4.1 cancel 形。这是一份可独立观察的组合切片：两阶段 Port 增加 `cancel`，只投影脚本化 native cancel 事实，**execute 仍不可达**，cancel 永不重发。不得调 Host，不得发网，不得发明 digest，不得把 origin / path 放进 JS，不得占用 `012-G`。不得把 012 / 010 / 05-008 / 04-011 整页标 ready。不得再拆 008 航海词孪生。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-J` / `CTR-ITEM-03-037` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | `createModelNetworkHostCancel`：012-I prepare/execute/inspect + `cancel`。**不覆盖** Host execute、Host cancel、native ledger、012 整页 |
| 已完成前置 | `WO-ITEM-03-012-I` `done/accepted` |
| 直接后继 | [`WO-ITEM-03-012-K`](./WO-ITEM-03-012-K.md) 已冻 `ready/ready`。012 / 010 / 008 / 04-011 整页仍 blocked。不得把它们标 ready。不要冻 012-G / 004-AO / 010-H |
| 迁移分类 | `适配复用` 012-I Port + 012.md cancel 闭集；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-I prepare + 不可达 execute + inspect + cancel 形 | **closed** |
| `02` Host execute / Host cancel / ledger / HTTP / 012-G | **out of scope** |
| `03` 012 / 010 / 008 整页 | **out of scope** |

本页关闭 `BLOCK-03-012-01` 的 **JS cancel 投影半边**。cancel 只消费脚本化 native 事实，永不增加 request count。execute 仍不可达。

## 1. 功能与目标

012.md：`inspect` / `cancel` 永不增加 request count。AbortSignal 只翻译为一次 cancel command；本刀不接收 AbortSignal，只收已写死四键。

新 factory `{profilePrepare, inspectNative, cancelNative}` 返回 own keys 恰好 `prepare` / `execute` / `inspect` / `cancel`。

- `prepare` / `execute` / `inspect` 委托已验收 012-I。不得改 012-H / 012-I 产品文件
- `cancel` 根闭集：`schemaVersion, attemptRef, dispatchFingerprint, reason`
- `attemptRef`：`kind="attempt"`，id UTF-8 1..256，`revision` 整数 `1..2147483647` 且非 `-0`
- `dispatchFingerprint`：`sha256:`+64 小写 hex
- `reason` 闭集：`caller|connect_timeout|idle_timeout|total_timeout`
- extra-key / `origin` / `path` / `url` / `authorization` / `execute` / `dispatch` / `fetch` / `Date`：`MODEL_INPUT_INVALID`，cancelNative=0
- 合法：调用 `cancelNative` 一次，投影闭集 `ModelDispatchCancelReceiptV1`：
  - 四键：`schemaVersion=1`、`outcome`、`dispatchKnown`、`receiptDigest`
  - `outcome` 闭集：`cancelled_before_dispatch|cancel_requested_after_dispatch|already_terminal|unknown`
  - `dispatchKnown`：boolean
  - `receiptDigest`：`sha256:`+64 小写 hex
- `receiptDigest` / `dispatchFingerprint` 原样绑定，不发明第二套 digest
- native 形非法：`MODEL_INPUT_INVALID`
- cancel Provider effect=0；execute 任意输入仍 `MODEL_INPUT_INVALID`
- inspect 仍可用且不调 cancelNative
- 源码不得出现 `https://`、`host/`、`fetch(`
- 不 persist；无 `Date`；数字字面不得下划线

### 1.1 非目标

Host execute / Host cancel / HTTP / ledger；改 012-H / 012-I 产品；012 整页；008 航海词；占用 `012-G`。

## 2. 必要背景与系统边界

012-I 测试要求 own keys 恰好 `prepare,execute,inspect`。本刀必须新建文件，不得改 `network-host.ts` / `network-host-inspect.ts`。

## 3. 架构位置与调用链

```text
createModelNetworkHostCancel({ profilePrepare, inspectNative, cancelNative })
.prepare → 012-I.prepare
.execute → 012-I.execute（不可达）
.inspect → 012-I.inspect
.cancel({ schemaVersion, attemptRef, dispatchFingerprint, reason })
→ cancelNative(同四键)
→ 闭集 cancel receipt
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-I.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-J.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/ports/network-host-cancel.ts
packages/sdk/test/fixtures/item-03/model-network-host-cancel.v1.json
packages/sdk/test/item-03/model-network-host-cancel.test.ts
```

禁止改 `network-host.ts` / `network-host-inspect.ts` / 012-A～F / Host / ACL。fixture `FX-ITEM-03-029`。禁止占用 `FX-ITEM-03-022`。

## 5. Contract

### CTR-ITEM-03-037

**Surface：** `packages/sdk/src/model/ports/network-host-cancel.ts#createModelNetworkHostCancel`。无 public export。

**输入 / 输出：** `{profilePrepare, inspectNative, cancelNative}` → `{prepare, execute, inspect, cancel}`。cancel → 闭集 cancel receipt 或 `MODEL_INPUT_INVALID`。

**稳定错误：** `MODEL_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-03-029`。012-I / 012-H 回归。不要冻 012 整页。

**版本：** `1`。Host execute / Host cancel / 012 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 digest。cancel 永不重发。

## 7. 验收

`model-network-host-cancel.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-029",contractVersion:1,cases:[...]}`。至少：`cancelled_before_dispatch` 合法；extra-key；`origin` 非法。组合：execute 仍失败且 cancelNative=0；inspect 仍绿且 cancelNative=0；012-I / 012-H 回归仍绿；012-I own keys 仍恰好 `prepare,execute,inspect`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-network-host-cancel.test.ts packages/sdk/test/item-03/model-network-host-inspect.test.ts packages/sdk/test/item-03/model-network-host-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要改 012-H / 012-I / 发明 digest / 把 012 / 008 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。03-012 整页保持 blocked。
