# WO-ITEM-03-012-O prepare 三 digest 组合

> 本页是 ACT-ITEM-03-012 的 **012-O** 唯一开工入口。实现者只读本页、CTR-ITEM-03-042、已验收 012-K/L/N。这是一份可独立观察的组合切片：一次 Domain 调用按 §5.1 顺序算出 `networkRequestDigest` + `guardDigest` + `receiptDigest`。**不得把 012 整页标 ready。** 不得调 Host，不得发网，不得消费 token，不得发明新 tag，不得占用 `012-G`。不得再拆 008 航海词孪生。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-O` / `CTR-ITEM-03-042` |
| 设计状态 | `ready` |
| 执行状态 | `ready` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `computeModelNetworkPreparationDigestsV1`：012-K → 012-L → 012-N。**不覆盖** Host execute、token consume、dispatchFingerprint、012 整页 |
| 已完成前置 | `WO-ITEM-03-012-K` / `012-L` / `012-N` `done/accepted` |
| 直接后继 | 012 / 010 / 008 / 04-011 整页仍 blocked。不得把它们标 ready。不要冻 012-G / 004-AO / 010-H |
| 迁移分类 | `适配复用` 012-K/L/N；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-K/L/N 公式 | **closed** |
| `02` Host execute / token consume / ledger / HTTP / 012-G | **out of scope** |
| `03` 012 / 010 / 008 整页 | **out of scope** |

本页关闭 `BLOCK-03-012-06` 的 **prepare 三 digest 一次收口半边**。Host consume 仍开。

## 1. 功能与目标

012.md §5.1：先算 `networkRequestDigest`，再算 `guardDigest`，再算 preparation receipt。本刀不调 Credential / Policy / Host，只把已验收三刀收成一次。

根闭集 22 键：

`schemaVersion, runtimeInstanceRef, operationRef, attemptRef, resolutionUseReceiptDigest, adapterRef, routeProfileRef, routeKey, headerName, headerValue, requestBodyDigest, connectTimeoutMs, idleTimeoutMs, totalTimeoutMs, credentialUseTokenRef, credentialAuthorizationReceiptDigest, enforcementLeaseRef, policyReceiptRef, effectRef, targetFingerprint, hostCapabilityDigest, expiresAtMs`

- extra-key / `origin` / `path` / `url` / `authorization` / `execute` / `dispatch` / `fetch` / `Date` / `receiptDigest` / `networkRequestDigest` / `guardDigest`：`MODEL_INPUT_INVALID`，012-K=0
- 合法：012-K 一次 → 012-L 一次 → 012-N 一次，交出 `{schemaVersion:1,networkRequestDigest,guardDigest,receiptDigest}`
- 任一子刀失败：原样 `MODEL_INPUT_INVALID`，后续子刀=0
- 不复制 012-K/L/N 公式；不发明 tag
- 不 persist；无 `Date`；数字字面不得下划线
- 源码不得出现 `https://`、`host/`、`fetch(`

### 1.1 非目标

Host execute / token consume / dispatchFingerprint / HTTP / ledger；改 012-K/L/N 产品；012 整页；008 航海词；占用 `012-G`。

## 2. 必要背景与系统边界

ITEM-03 独占 `model/**` 与 `test/item-03/**`。Domain 只许 kernel 或同域 domain。必须调用已验收 012-K/L/N，不得改它们。无 Host。

## 3. 架构位置与调用链

```text
computeModelNetworkPreparationDigestsV1(闭集 22 键)
→ computeNetworkRequestDigestV1
→ computeModelNetworkGuardDigestV1
→ computeModelNetworkPreparationReceiptDigestV1
→ 三 digest
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-N.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-O.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/domain/network-preparation-digests.ts
packages/sdk/test/fixtures/item-03/model-network-preparation-digests.v1.json
packages/sdk/test/item-03/model-network-preparation-digests.test.ts
```

禁止改 012-K/L/N 产品 / Host / ACL。fixture `FX-ITEM-03-034`。禁止占用 `FX-ITEM-03-022`。

## 5. Contract

### CTR-ITEM-03-042

**Surface：** `packages/sdk/src/model/domain/network-preparation-digests.ts#computeModelNetworkPreparationDigestsV1`。无 public export。

**输入 / 输出：** 22 键闭集 → `{schemaVersion:1,networkRequestDigest,guardDigest,receiptDigest}` 或 `MODEL_INPUT_INVALID`。

**稳定错误：** `MODEL_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-03-034`。012-N/L/K 回归。不要冻 012 整页。

**版本：** `1`。Host consume / execute / 012 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 tag。Provider effect=0。

## 7. 验收

`model-network-preparation-digests.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-034",contractVersion:1,cases:[...]}`。至少：合法三 digest 与分开调用 012-K/L/N 逐项相等；extra-key；`origin` 非法。组合：012-N/M 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-network-preparation-digests.test.ts packages/sdk/test/item-03/model-network-preparation-receipt-digest.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要改 012-K/L/N / 发明 tag / 把 012 / 008 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / ready`。03-012 整页保持 blocked。
