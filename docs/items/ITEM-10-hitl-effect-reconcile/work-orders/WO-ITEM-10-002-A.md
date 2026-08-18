# WO-ITEM-10-002-A Effect canonical inputHash 公式半边

> 本页是 ACT-ITEM-10-002 的 **002-A** 唯一开工入口。实现者只读本页、CTR-ITEM-10-027、已验收 10-001、已写死 10-002 §4.2 `inputHash` 公式、已验收 `encodeCanonicalJsonValueV1`。这是一份可独立观察的组合切片：闭集 `canonicalInput` → 一条 FRAME 的 house canonical → `inputHash`。**不得把 10-002 整页标 ready。** 不得算 identity / request fingerprint，不得读 permission snapshot hash，不得发明 tag，不得占用 `FX-ITEM-10-002`。不得把 007 / 008 / 03-012 / 12-005 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-002` 切片 `10-002-A` / `CTR-ITEM-10-027` |
| 设计状态 | `ready` |
| 执行状态 | `ready` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | kernel `computeEffectCanonicalInputHashV1`。**不覆盖** identityFingerprint、requestFingerprint、10-002 整页 |
| 已完成前置 | `WO-ITEM-10-001` `done`；`BLOCK-10-002-01` 已关 |
| 直接后继 | 10-002 整页仍 blocked（`BLOCK-10-002-02`）。不得把 10-003 / 12-005 / 03-012 标 ready |
| 迁移分类 | `适配复用` 10-002 §4.2 tag + 012-K FRAME + 05 JCS；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` §4.2 `inputHash` 公式 + `encodeCanonicalJsonValueV1` | **closed** |
| `02` permission snapshot hash / identityFingerprint | **out of scope** |
| `03` 10-002 / 10-003 / 12-005 整页 | **out of scope** |

本页关闭 10-002 的 **canonical inputHash 公式半边**。identity / request 仍开。

## 1. 功能与目标

10-002 §4.2 已写死：

```text
inputHash = SHA256(
  UTF8("prologue-effect-canonical-input-v1\0")
  || FRAME(JCS_BYTES(canonicalInput))
)
```

`FRAME(bytes)` = 4-byte unsigned big-endian length + exact bytes。`JCS_BYTES` 只调 `encodeCanonicalJsonValueV1`。本刀不发明 tag。

根闭集 2 键：`schemaVersion`、`canonicalInput`。

- `schemaVersion=1`
- `canonicalInput`：交给 encoder；limits 写死 `{maxDepth:64,maxNodes:100000,maxObjectProperties:100000,maxArrayItems:100000,maxStringUtf8Bytes:1048576,maxCanonicalBytes:1048576}`
- encoder `invalid` / extra-key / 缺字段 / `permissionSnapshotHash` / `owner` / `identityFingerprint` / `requestFingerprint` / `execute` / `path` / `Date`：`EFFECT_INVALID`，SHA=0
- 合法：一次交出 `{schemaVersion:1,inputHash}`
- SHA 只调 kernel `sha256Digest`
- 不 persist；无 `Date`；数字字面不得下划线
- 源码不得出现 `https://`、`host/`、`fetch(`、`prologue-effect-identity-v1`、`prologue-effect-request-v1`

### 1.1 非目标

identityFingerprint / requestFingerprint；permission snapshot hash；改 10-001 产品；10-002 整页；占用 `FX-ITEM-10-002`。

## 2. 必要背景与系统边界

ITEM-10 本切片落在 `kernel/effect-identity.ts`（10-002 已点名唯一 future owner）。kernel 只许 kernel。不 import `agent/**` / `policy/**`。`BLOCK-10-002-02` 不阻塞本半边。

## 3. 架构位置与调用链

```text
computeEffectCanonicalInputHashV1({schemaVersion,canonicalInput})
→ encodeCanonicalJsonValueV1
→ FRAME
→ sha256Digest
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-002.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-002-A.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/kernel/effect-identity.ts
packages/sdk/test/fixtures/item-10/effect-input-hash.v1.json
packages/sdk/test/item-10/p0/effect-input-hash.test.ts
```

禁止改 10-001 产品 / Host。fixture `FX-ITEM-10-005`。禁止占用 `FX-ITEM-10-001`～`004`。

## 5. Contract

### CTR-ITEM-10-027

**Surface：** `packages/sdk/src/kernel/effect-identity.ts#computeEffectCanonicalInputHashV1`。无 public export。

**输入 / 输出：** `{schemaVersion,canonicalInput}` → `{schemaVersion:1,inputHash}` 或 `EFFECT_INVALID`。

**稳定错误：** `EFFECT_INVALID`（10-001 已命名）。

**Mock / 消费方：** focused `FX-ITEM-10-005`。不要冻 10-002 整页。

**版本：** `1`。改 tag / FRAME / identity 半边 / 10-002 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 tag。不读 snapshot hash。

## 7. 验收

`effect-input-hash.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-10-005",contractVersion:1,cases:[...]}`。至少：合法 object 的 inputHash 与测试内独立 FRAME+JCS+SHA 相等；extra-key；`permissionSnapshotHash` 非法。不把字面 digest 写进 fixture。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/effect-input-hash.test.ts packages/sdk/test/item-10/p0/state-transitions.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要算 identity / 发明 snapshot digest / 占用 `FX-ITEM-10-002` / 把 10-002 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / ready`。10-002 整页保持 blocked。
