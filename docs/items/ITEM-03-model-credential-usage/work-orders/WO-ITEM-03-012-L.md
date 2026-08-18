# WO-ITEM-03-012-L guardDigest 公式半边

> 本页是 ACT-ITEM-03-012 的 **012-L** 唯一开工入口。实现者只读本页、CTR-ITEM-03-039、已验收 012-K、012.md §4.3 `guardDigest` 已写死 tag。这是一份可独立观察的组合切片：012-K digest + 已冻 token/lease/policy/effect 形 + 不透明 fingerprint → `guardDigest`。**不得把 012 整页标 ready。** 不得调 Host，不得发网，不得消费 token，不得发明 `targetFingerprint` / `hostCapabilityDigest` 公式，不得占用 `012-G`。不得再拆 008 航海词孪生。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-L` / `CTR-ITEM-03-039` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `computeModelNetworkGuardDigestV1`。**不覆盖** Host execute、token consume、dispatchFingerprint、012 整页 |
| 已完成前置 | `WO-ITEM-03-012-K` `done/accepted` |
| 直接后继 | [`WO-ITEM-03-012-M`](./WO-ITEM-03-012-M.md) 已冻 `ready/ready`。012 / 010 / 008 / 04-011 整页仍 blocked。不得把它们标 ready。不要冻 012-G / 004-AO / 010-H |
| 迁移分类 | `适配复用` 012.md §4.3 `guardDigest` tag + 012-K FRAME 姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-K digest + §4.3 guard 公式 | **closed** |
| `02` Host execute / token consume / ledger / HTTP / 012-G | **out of scope** |
| `03` 012 / 010 / 008 整页 | **out of scope** |

本页关闭 `BLOCK-03-012-06` 的 **guardDigest 公式半边**。`targetFingerprint` / `hostCapabilityDigest` 只原样绑定，不发明预像。Host consume 仍开。

## 1. 功能与目标

012.md §4.3 已写死：

```text
guardDigest = SHA256(
  UTF8("prologue-model-network-guard-v1\0")
  || FRAME(networkRequestDigest)
  || FRAME(credentialUseTokenRef)
  || FRAME(credentialAuthorizationReceiptDigest)
  || FRAME(enforcementLeaseRef) || FRAME(policyReceiptRef) || FRAME(effectRef)
  || FRAME(targetFingerprint) || FRAME(hostCapabilityDigest)
  || FRAME(expiresAtMs)
)
```

`FRAME(bytes)` 与 012-K / 19/06 相同。本刀不发明 tag，不发明 `targetFingerprint` 公式。

根闭集 10 键：

`schemaVersion, networkRequestDigest, credentialUseTokenRef, credentialAuthorizationReceiptDigest, enforcementLeaseRef, policyReceiptRef, effectRef, targetFingerprint, hostCapabilityDigest, expiresAtMs`

- `schemaVersion=1`
- 三 digest：`sha256:`+64 小写 hex（`networkRequestDigest` / `credentialAuthorizationReceiptDigest` / `targetFingerprint` / `hostCapabilityDigest` 共四条）
- `credentialUseTokenRef`：UTF-8 1..256，文法同 012-K id
- ExactRef：`enforcementLeaseRef` kind=`sandbox-lease`；`policyReceiptRef` kind=`policy-receipt`；`effectRef` kind=`effect`；id/revision 同 012-K
- `expiresAtMs`：整数、finite、safe、非 `-0`、`>=0`
- extra-key / `origin` / `path` / `url` / `authorization` / `execute` / `dispatch` / `fetch` / `Date`：`MODEL_INPUT_INVALID`，SHA=0
- 合法：一次交出 `{schemaVersion:1,guardDigest}`
- 编码：
  - digest 字面与 token 字符串：`FRAME(UTF8(s))`
  - ExactRef：`FRAME(encodeCanonicalJsonValueV1({schemaVersion:1,value:{kind,id,revision},limits}).bytes)`
  - `expiresAtMs`：`FRAME(UTF8(base-10 无 + / 无前导 0))`
- limits 写死与 012-K 相同
- SHA 只调 kernel `sha256Digest`
- 不 persist；无 `Date`；数字字面不得下划线
- 源码不得出现 `https://`、`host/`、`fetch(`

### 1.1 非目标

Host execute / token consume / dispatchFingerprint / HTTP / ledger；发明 `targetFingerprint` 预像；改 012-K/H/I/J 产品；012 整页；008 航海词；占用 `012-G`。

## 2. 必要背景与系统边界

ITEM-03 独占 `model/**` 与 `test/item-03/**`。Domain 只许 kernel 或同域 domain。可调用 012-K 做组合验收，不得改它。无 Host。

## 3. 架构位置与调用链

```text
computeModelNetworkGuardDigestV1(闭集 10 键)
→ FRAME 链
→ sha256Digest
```

组合：012-K 合法输出可作为本刀 `networkRequestDigest`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-K.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-L.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/domain/network-guard-digest.ts
packages/sdk/test/fixtures/item-03/model-network-guard-digest.v1.json
packages/sdk/test/item-03/model-network-guard-digest.test.ts
```

禁止改 `network-request-digest.ts` / `network-host*.ts` / Host / ACL。fixture `FX-ITEM-03-031`。禁止占用 `FX-ITEM-03-022`。

## 5. Contract

### CTR-ITEM-03-039

**Surface：** `packages/sdk/src/model/domain/network-guard-digest.ts#computeModelNetworkGuardDigestV1`。无 public export。

**输入 / 输出：** 10 键闭集 → `{schemaVersion:1,guardDigest}` 或 `MODEL_INPUT_INVALID`。

**稳定错误：** `MODEL_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-03-031`。012-K 回归。不要冻 012 整页。

**版本：** `1`。改 tag / FRAME 序 / 发明 targetFingerprint / Host consume / 012 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 tag。Provider effect=0。

## 7. 验收

`model-network-guard-digest.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-031",contractVersion:1,cases:[...]}`。至少：合法；extra-key；`origin` 非法。组合：012-K 输出可作输入；012-K digest 改变则 guardDigest 改变；012-K 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-network-guard-digest.test.ts packages/sdk/test/item-03/model-network-request-digest.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要改 012-K / 发明 targetFingerprint / 把 012 / 008 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。03-012 整页保持 blocked。
