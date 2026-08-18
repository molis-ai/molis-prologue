# WO-ITEM-03-012-M dispatchFingerprint 公式半边

> 本页是 ACT-ITEM-03-012 的 **012-M** 唯一开工入口。实现者只读本页、CTR-ITEM-03-040、已验收 012-L、012.md §4.3 `dispatchFingerprint` 已写死 tag。这是一份可独立观察的组合切片：attempt + 绑定的 fence ref + 012-K/L digest → `dispatchFingerprint`。**不得把 012 整页标 ready。** 不得调 Host，不得发网，不得实现 fence CAS，不得占用 `012-G`。不得再拆 008 航海词孪生。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-M` / `CTR-ITEM-03-040` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `computeModelNetworkDispatchFingerprintV1`。**不覆盖** Host execute、fence 产品、token consume、012 整页 |
| 已完成前置 | `WO-ITEM-03-012-L` `done/accepted` |
| 直接后继 | [`WO-ITEM-03-012-N`](./WO-ITEM-03-012-N.md) 已冻 `ready/ready`。012 / 010 / 008 / 04-011 整页仍 blocked。不得把它们标 ready。不要冻 012-G / 004-AO / 010-H |
| 迁移分类 | `适配复用` 012.md §4.3 dispatch tag + 012-K/L FRAME 姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-K/L digest + §4.3 dispatch 公式 | **closed** |
| `02` Host execute / fence 产品 / ledger / HTTP / 012-G | **out of scope** |
| `03` 012 / 010 / 008 整页 | **out of scope** |

本页关闭 `BLOCK-03-012-07` 的 **dispatchFingerprint 公式半边**。`dispatchFenceRef` 只校验 ExactRef 形，不查 ITEM-04 fence 表。Host 复验 / fence loser=0 仍开。

## 1. 功能与目标

012.md §4.3 已写死：

```text
dispatchFingerprint = SHA256(
  UTF8("prologue-model-network-dispatch-v1\0")
  || FRAME(attemptRef) || FRAME(dispatchFenceRef)
  || FRAME(networkRequestDigest) || FRAME(guardDigest)
)
```

`FRAME(bytes)` 与 012-K/L 相同。本刀不发明 tag。

根闭集 5 键：`schemaVersion, attemptRef, dispatchFenceRef, networkRequestDigest, guardDigest`

- `schemaVersion=1`
- `attemptRef` kind=`attempt`；`dispatchFenceRef` kind=`dispatch-fence`；id/revision 同 012-K
- 两 digest：`sha256:`+64 小写 hex
- extra-key / `origin` / `path` / `url` / `authorization` / `execute` / `dispatch` / `fetch` / `Date`：`MODEL_INPUT_INVALID`，SHA=0
- 合法：一次交出 `{schemaVersion:1,dispatchFingerprint}`
- 编码：ExactRef 走 house canonical + FRAME；digest 字面 `FRAME(UTF8(s))`
- limits 写死与 012-K 相同
- SHA 只调 kernel `sha256Digest`
- 不 persist；无 `Date`；数字字面不得下划线
- 源码不得出现 `https://`、`host/`、`fetch(`

### 1.1 非目标

Host execute / fence CAS / token consume / HTTP / ledger；改 012-K/L 产品；012 整页；008 航海词；占用 `012-G`。

## 2. 必要背景与系统边界

ITEM-03 独占 `model/**` 与 `test/item-03/**`。Domain 只许 kernel 或同域 domain。可调用 012-K/L 做组合验收，不得改它们。无 Host。

## 3. 架构位置与调用链

```text
computeModelNetworkDispatchFingerprintV1(闭集 5 键)
→ FRAME 链
→ sha256Digest
```

组合：012-K/L 合法输出可作为两 digest 输入。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-L.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-M.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/domain/network-dispatch-fingerprint.ts
packages/sdk/test/fixtures/item-03/model-network-dispatch-fingerprint.v1.json
packages/sdk/test/item-03/model-network-dispatch-fingerprint.test.ts
```

禁止改 012-K/L 产品 / Host / ACL。fixture `FX-ITEM-03-032`。禁止占用 `FX-ITEM-03-022`。

## 5. Contract

### CTR-ITEM-03-040

**Surface：** `packages/sdk/src/model/domain/network-dispatch-fingerprint.ts#computeModelNetworkDispatchFingerprintV1`。无 public export。

**输入 / 输出：** 5 键闭集 → `{schemaVersion:1,dispatchFingerprint}` 或 `MODEL_INPUT_INVALID`。

**稳定错误：** `MODEL_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-03-032`。012-L 回归。不要冻 012 整页。

**版本：** `1`。改 tag / FRAME 序 / fence 产品 / Host execute / 012 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 tag。Provider effect=0。

## 7. 验收

`model-network-dispatch-fingerprint.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-032",contractVersion:1,cases:[...]}`。至少：合法；extra-key；`origin` 非法。组合：012-L 输出可作 `guardDigest`；012-L 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-network-dispatch-fingerprint.test.ts packages/sdk/test/item-03/model-network-guard-digest.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要改 012-K/L / 实现 fence 产品 / 把 012 / 008 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。03-012 整页保持 blocked。
