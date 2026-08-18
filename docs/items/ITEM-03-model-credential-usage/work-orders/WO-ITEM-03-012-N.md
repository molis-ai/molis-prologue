# WO-ITEM-03-012-N preparationReceiptDigest 公式半边

> 本页是 ACT-ITEM-03-012 的 **012-N** 唯一开工入口。实现者只读本页、CTR-ITEM-03-041、已验收 012-M、012.md §4.3 `preparationReceiptDigest` 已写死 tag。这是一份可独立观察的组合切片：preparation 闭集去掉 `receiptDigest` → 一条 FRAME 的 house canonical → `receiptDigest`。**不得把 012 整页标 ready。** 不得调 Host，不得发网，不得消费 token，不得发明 `targetFingerprint` 预像，不得占用 `012-G`。不得再拆 008 航海词孪生。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-N` / `CTR-ITEM-03-041` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `computeModelNetworkPreparationReceiptDigestV1`。**不覆盖** Host execute、token consume、012 整页 |
| 已完成前置 | `WO-ITEM-03-012-M` `done/accepted` |
| 直接后继 | [`WO-ITEM-03-012-O`](./WO-ITEM-03-012-O.md) 已 `done/accepted`。012 / 010 / 008 / 04-011 整页仍 blocked。不得把它们标 ready。不要冻 012-G / 004-AO / 010-H |
| 迁移分类 | `适配复用` 012.md §4.3 preparation tag + 012-K FRAME 姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-K/L/M + §4.3 preparation 公式 | **closed** |
| `02` Host execute / token consume / ledger / HTTP / 012-G | **out of scope** |
| `03` 012 / 010 / 008 整页 | **out of scope** |

本页关闭 `BLOCK-03-012-06` 的 **preparationReceiptDigest 公式半边**。输出键名是 `receiptDigest`。Host consume 仍开。

## 1. 功能与目标

012.md §4.3 已写死：

```text
preparationReceiptDigest = SHA256(
  UTF8("prologue-model-network-preparation-receipt-v1\0")
  || FRAME(canonicalJson(all preparation fields except receiptDigest))
)
```

`FRAME(bytes)` 与 012-K 相同。canonical 键序按 `ModelDispatchPreparationV1` 声明序去掉 `receiptDigest`。本刀不发明 tag。

根闭集 17 键，声明序：

`schemaVersion, runtimeInstanceRef, operationRef, attemptRef, adapterRef, routeProfileRef, credentialUseTokenRef, credentialAuthorizationReceiptDigest, enforcementLeaseRef, policyReceiptRef, effectRef, targetFingerprint, hostCapabilityDigest, requestBodyDigest, networkRequestDigest, expiresAtMs, guardDigest`

- `schemaVersion=1`
- ExactRef：`runtime-instance` / `operation` / `attempt` / `provider-adapter` / `model-network-route-profile` / `sandbox-lease` / `policy-receipt` / `effect`；id/revision 同 012-K
- `routeProfileRef.id` 必须是 `mnrp:openai.chat-completions.v1` 或 `mnrp:anthropic.messages.v1`，`revision=1`
- `credentialUseTokenRef` UTF-8 1..256，文法同 012-K id
- digest 键：`sha256:`+64 小写 hex
- `expiresAtMs`：整数、finite、safe、非 `-0`、`>=0`
- extra-key / `origin` / `path` / `url` / `authorization` / `execute` / `dispatch` / `fetch` / `Date` / `receiptDigest`：`MODEL_INPUT_INVALID`，SHA=0
- 合法：一次交出 `{schemaVersion:1,receiptDigest}`
- 编码：house canonical 上述 17 键（声明序）一次，再 `FRAME(bytes)`，再接 tag
- limits 写死：`{maxDepth:4,maxNodes:64,maxObjectProperties:32,maxArrayItems:8,maxStringUtf8Bytes:256,maxCanonicalBytes:4096}`（17 键对象需要比 012-K 略宽的 node/property 界）
- SHA 只调 kernel `sha256Digest`
- 不 persist；无 `Date`；数字字面不得下划线
- 源码不得出现 `https://`、`host/`、`fetch(`

### 1.1 非目标

Host execute / token consume / HTTP / ledger；发明 `targetFingerprint` 预像；改 012-K/L/M 产品；012 整页；008 航海词；占用 `012-G`。

## 2. 必要背景与系统边界

ITEM-03 独占 `model/**` 与 `test/item-03/**`。Domain 只许 kernel 或同域 domain。可调用 012-K/L 做组合验收，不得改它们。无 Host。

## 3. 架构位置与调用链

```text
computeModelNetworkPreparationReceiptDigestV1(闭集 17 键)
→ house canonical（无 receiptDigest）
→ FRAME
→ sha256Digest
```

组合：012-K/L 合法输出可作为 `networkRequestDigest` / `guardDigest`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-M.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-N.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/domain/network-preparation-receipt-digest.ts
packages/sdk/test/fixtures/item-03/model-network-preparation-receipt-digest.v1.json
packages/sdk/test/item-03/model-network-preparation-receipt-digest.test.ts
```

禁止改 012-K/L/M 产品 / Host / ACL。fixture `FX-ITEM-03-033`。禁止占用 `FX-ITEM-03-022`。

## 5. Contract

### CTR-ITEM-03-041

**Surface：** `packages/sdk/src/model/domain/network-preparation-receipt-digest.ts#computeModelNetworkPreparationReceiptDigestV1`。无 public export。

**输入 / 输出：** 17 键闭集 → `{schemaVersion:1,receiptDigest}` 或 `MODEL_INPUT_INVALID`。

**稳定错误：** `MODEL_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-03-033`。012-M 回归。不要冻 012 整页。

**版本：** `1`。改 tag / 键序 / Host consume / 012 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 tag。Provider effect=0。

## 7. 验收

`model-network-preparation-receipt-digest.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-033",contractVersion:1,cases:[...]}`。至少：合法；extra-key；`origin` 非法。组合：012-K/L 输出可作 digest 输入；012-M 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-network-preparation-receipt-digest.test.ts packages/sdk/test/item-03/model-network-dispatch-fingerprint.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要改 012-K/L/M / 发明 targetFingerprint / 把 012 / 008 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。03-012 整页保持 blocked。
