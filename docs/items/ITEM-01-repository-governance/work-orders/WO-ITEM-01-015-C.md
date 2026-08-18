# WO-ITEM-01-015-C Strategy Core gate projection

> 本页是 ACT-ITEM-01-015 的 **015-C** 唯一开工入口。实现者只读本页、CTR-ITEM-01-023、已验收 015-B、CTR-ITEM-01-010 规则 9。这是一份可独立观察的组合切片：frozen Core Profile + 已验证 015-B receipt → Core-only 槽投影。**不得把 01-015 整页标 ready。** 不得发明 `inputDigest` tag、不得读 Full Matrix、不得改 registry。不得把 007 / 008 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-01` / `ACT-ITEM-01-015` 切片 `01-015-C` / `CTR-ITEM-01-023` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M1` |
| 覆盖 | `createStrategyCoreGateProjectionV1`：profile 校验 + receipt 核验 + 槽投影。**不覆盖** `inputDigest` / 015 整页 / 01-014 |
| 已完成前置 | `WO-ITEM-01-015-B` `done/accepted` |
| 直接后继 | [`WO-ITEM-01-015-D`](./WO-ITEM-01-015-D.md) 已冻 `ready/ready`。01-015 整页 / 01-014 / 07-009 仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 015-B receipt + CTR-010 规则 9；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 015-B receipt + 规则 9 profile 字面 | **closed** |
| `02` `inputDigest` 公式 | **out of scope**（合同未写 tag，禁止发明） |
| `03` 01-014 coverage / Full Matrix | **out of scope** |
| `04` 01-015 / 007 / 008 / 03-012 整页 | **out of scope** |

本页关闭 01-015 的 **Core 投影半边**。`inputDigest` / 015 整页仍开。

## 1. 功能与目标

调用方给出 015-B receipt、`coreProfile`、`coreProfileDigest`。profile 是 frozen `runtime-1.0-core` 且 receipt 指纹对得上，则交出 Core-only 槽投影；否则投影计数为 0。

根闭集：`receipt`、`coreProfile`、`coreProfileDigest`。

- `coreProfileDigest` 必须是 `sha256:`+64 小写 hex，原样绑定，不读 yaml 文件
- `coreProfile` 闭集键：`schemaVersion, profileId, profileRevision, status, requirementsVersion, requirementIds, blockingDecisionRefs`
- `schemaVersion==="1.0.0"`；`profileRevision` 整数 `1..2147483647` 且非 `-0`；`requirementsVersion` UTF-8 1..64；两数组 dense string
- `profileId!=="runtime-1.0-core"` 或 `status!=="frozen"` → `STRATEGY_PROFILE_SCOPE_MISMATCH`
- 形非法 → `CORE_RELEASE_PROFILE_INVALID`
- `receipt` 闭集为 015-B 成功值键。用 015-B 同一公式复算 `fingerprint`（receipt 去掉 `ref`/`fingerprint`）；对不上或 `ref.id!=="sr_"+hex` → `STRATEGY_REGISTRY_INVALID`
- 成功投影：`effectiveSlots` / `unavailableSlots` 按 015-A 槽序，来自 receipt 两分区；`gateProfile:"runtime-1.0-core"`；`strategyResolutionFingerprint=receipt.fingerprint`
- **不写 `inputDigest`**
- extra-key / 缺字段：`STRATEGY_REGISTRY_INVALID`
- 不发 `STRATEGY_RESOLUTION_CONFLICT` / `STRATEGY_FALLBACK_UNDECLARED`
- 不改 015-A / 015-B 公式；不 persist；无 `Date`；不读 Full Matrix
- 数字字面不得下划线

成功：

```ts
{
  status: "ok",
  value: {
    schemaVersion: 1,
    gateProfile: "runtime-1.0-core",
    coreProfileDigest,
    strategyResolutionFingerprint,
    effectiveSlots,
    unavailableSlots
  }
}
```

### 1.1 非目标

`inputDigest`；01-014 coverage；改 015-B 产品；015 整页；Host execute。

## 2. 必要背景与系统边界

规则 9：只接受 frozen `runtime-1.0-core`。yaml 里的 `selectionBasis`/`description` 不是本 DTO 键。`inputDigest` 无公式，本刀不发明 tag。

## 3. 架构位置与调用链

```text
createStrategyCoreGateProjectionV1({ receipt, coreProfile, coreProfileDigest })
→ 校验 profile
→ 复算 015-B fingerprint
→ 槽投影
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/README.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-015.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-015-B.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-015-C.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/composition/strategy-core-gate.ts
packages/sdk/test/fixtures/item-01/strategy-core-gate.v1.json
packages/sdk/test/governance/strategy-core-gate.test.ts
```

可 import 015-B 类型与 `resolveStrategiesV1` 做测试装配，不得改 015-B 公式。fixture `FX-ITEM-01-017`。禁止占用 `FX-ITEM-01-001`～`016`。

## 5. Contract

### CTR-ITEM-01-023

**Surface：** `packages/sdk/src/composition/strategy-core-gate.ts#createStrategyCoreGateProjectionV1`。无 public export。

**输入 / 输出：** `{receipt, coreProfile, coreProfileDigest}` → 无 `inputDigest` 的 Core 投影。

**稳定错误：** `STRATEGY_REGISTRY_INVALID`、`STRATEGY_PROFILE_SCOPE_MISMATCH`、`CORE_RELEASE_PROFILE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-01-017`。015-B 回归。不要冻 015 整页。

**版本：** `1`。`inputDigest` / 015 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 digest tag。

## 7. 验收

`strategy-core-gate.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-01-017",contractVersion:1,cases:[...]}`。至少：frozen + 合法 receipt → refinement effective；extra-key；`status:"design-draft"` = scope mismatch。组合测试再覆盖：错误 `profileId`；篡改 fingerprint 失败；015-B 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/strategy-core-gate.test.ts packages/sdk/test/governance/strategy-resolution.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 `inputDigest` 公式，或把 01-015 / 07-009 / 03-012 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。01-015 整页保持 blocked。
