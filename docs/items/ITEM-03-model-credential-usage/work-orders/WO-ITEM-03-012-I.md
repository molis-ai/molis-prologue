# WO-ITEM-03-012-I JS Host-inspect Port

> 本页是 ACT-ITEM-03-012 的 **012-I** 唯一开工入口。实现者只读本页、CTR-ITEM-03-036、已验收 012-H、012.md §4.1 inspect 形。这是一份可独立观察的组合切片：两阶段 Port 增加 `inspect`，只投影脚本化 native inspect 事实，**execute 仍不可达**，inspect 永不重发。不得调 Host，不得发网，不得发明 digest，不得把 origin / path 放进 JS，不得占用 `012-G`。不得把 012 / 010 / 05-008 / 04-011 整页标 ready。不得再拆 008 航海词孪生。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-I` / `CTR-ITEM-03-036` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | `createModelNetworkHostInspect`：012-H prepare/execute + `inspect`。**不覆盖** Host execute、native ledger、012 整页 |
| 已完成前置 | `WO-ITEM-03-012-H` `done/accepted` |
| 直接后继 | [`WO-ITEM-03-012-J`](./WO-ITEM-03-012-J.md) 已冻 `ready/ready`。012 / 010 / 008 / 04-011 整页仍 blocked。不得把它们标 ready。不要冻 012-G / 004-AO / 010-H |
| 迁移分类 | `适配复用` 012-H Port + 012.md inspect 闭集；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-H prepare + 不可达 execute + inspect 形 | **closed** |
| `02` Host execute / ledger / HTTP / 012-G | **out of scope** |
| `03` 012 / 010 / 008 整页 | **out of scope** |

本页关闭 `BLOCK-03-012-01` 的 **JS inspect 投影半边**。三态仍只来自脚本化 native 事实，JS 不得从 execute pending 推断。execute 仍不可达。

## 1. 功能与目标

012.md：Promise pending 失联不能由 JS 推断为 not dispatched；只允许 `inspect` 消费 native truth，inspect 本身永不重发。

新 factory `{profilePrepare, inspectNative}` 返回 own keys 恰好 `prepare` / `execute` / `inspect`。

- `prepare` / `execute` 委托已验收 012-H。不得改 012-H 产品文件
- `inspect` 根闭集：`schemaVersion, attemptRef, dispatchFingerprint`
- `attemptRef`：`kind="attempt"`，id UTF-8 1..256，`revision` 整数 `1..2147483647` 且非 `-0`
- `dispatchFingerprint`：`sha256:`+64 小写 hex
- extra-key / `origin` / `path` / `url` / `authorization` / `execute` / `dispatch` / `fetch` / `Date`：`MODEL_INPUT_INVALID`，inspectNative=0
- 合法：调用 `inspectNative` 一次，投影闭集 `ModelDispatchInspectionV1`：
  - `known_not_dispatched` + `receiptDigest`
  - `active` + `dispatchReceiptRef` + `receiptDigest`
  - `dispatched_terminal` + `dispatchReceiptRef` + `terminal` + `receiptDigest`
  - `unknown` + `reasonCode`（闭集与 execute unknown 相同五字面）+ 可选 `receiptDigest`
- `receiptDigest` / `dispatchFingerprint` 原样绑定，不发明第二套 digest
- `dispatchReceiptRef.kind="model-network-dispatch"`
- `terminal` 闭集 `ended|failed|cancelled`
- native 形非法：`MODEL_INPUT_INVALID`
- inspect Provider effect=0；execute 任意输入仍 `MODEL_INPUT_INVALID`
- 源码不得出现 `https://`、`host/`、`fetch(`
- 不 persist；无 `Date`；数字字面不得下划线

### 1.1 非目标

Host execute / HTTP / ledger / cancel；改 012-H 产品；012 整页；008 航海词；占用 `012-G`。

## 2. 必要背景与系统边界

012-H 测试要求源码不含 `known_not_dispatched` / `dispatched`。本刀必须新建文件，不得改 `network-host.ts`。

## 3. 架构位置与调用链

```text
createModelNetworkHostInspect({ profilePrepare, inspectNative })
.prepare → 012-H.prepare
.execute → 012-H.execute（不可达）
.inspect({ schemaVersion, attemptRef, dispatchFingerprint })
→ inspectNative(同三键)
→ 闭集 inspection
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-H.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-I.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/ports/network-host-inspect.ts
packages/sdk/test/fixtures/item-03/model-network-host-inspect.v1.json
packages/sdk/test/item-03/model-network-host-inspect.test.ts
```

禁止改 `network-host.ts` / 012-A～F / Host / ACL。fixture `FX-ITEM-03-028`。禁止占用 `FX-ITEM-03-022`。

## 5. Contract

### CTR-ITEM-03-036

**Surface：** `packages/sdk/src/model/ports/network-host-inspect.ts#createModelNetworkHostInspect`。无 public export。

**输入 / 输出：** `{profilePrepare, inspectNative}` → `{prepare, execute, inspect}`。inspect → 闭集 inspection 或 `MODEL_INPUT_INVALID`。

**稳定错误：** `MODEL_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-03-028`。012-H 回归。不要冻 012 整页。

**版本：** `1`。Host execute / 012 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 digest。inspect 永不重发。

## 7. 验收

`model-network-host-inspect.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-028",contractVersion:1,cases:[...]}`。至少：`known_not_dispatched` 合法；extra-key；`origin` 非法。组合：execute 仍失败且 inspectNative=0；012-H prepare 仍绿；012-H 源码仍无 `known_not_dispatched`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-network-host-inspect.test.ts packages/sdk/test/item-03/model-network-host-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要改 012-H / 发明 digest / 把 012 / 008 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。03-012 整页保持 blocked。
