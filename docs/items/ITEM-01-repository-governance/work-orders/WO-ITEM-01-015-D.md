# WO-ITEM-01-015-D Strategy Core gate inputDigest

> 本页是 ACT-ITEM-01-015 的 **015-D** 唯一开工入口。实现者只读本页、CTR-ITEM-01-024、已验收 015-C、CTR-ITEM-01-010 规则 9（含已写死 `inputDigest`）。这是一份可独立观察的组合切片：015-C 投影 + 规则 9 公式 → 官方 `StrategyCoreGateInput`。**不得把 01-015 整页标 ready。** 不得改 015-C 产品、不得读 Full Matrix、不得改 registry。不得把 007 / 008 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-01` / `ACT-ITEM-01-015` 切片 `01-015-D` / `CTR-ITEM-01-024` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M1` |
| 覆盖 | `createStrategyCoreGateInputV1`：015-C 投影 + `inputDigest`。**不覆盖** 015 整页 / 01-014 / 改 015-C |
| 已完成前置 | `WO-ITEM-01-015-C` `done/accepted`；规则 9 `inputDigest` 公式已写入 CTR-ITEM-01-010 |
| 直接后继 | [`WO-ITEM-01-014-A`](./WO-ITEM-01-014-A.md) 已冻 `ready/ready`。01-015 / 01-014 整页 / 07-009 仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 015-C 投影 + 规则 4/8 同一 house canonical；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 015-C 投影 + 规则 9 `inputDigest` 公式 | **closed** |
| `02` 01-014 coverage / Full Matrix | **out of scope** |
| `03` 01-015 / 007 / 008 / 03-012 整页 | **out of scope** |

本页关闭 01-015 的 **官方 Core gate DTO 半边**。015 整页仍开。

## 1. 功能与目标

调用方给出与 015-C 相同的 `{receipt, coreProfile, coreProfileDigest}`。投影成功则补上可复算的 `inputDigest`；投影失败则原样返回 015-C 错误码，计数为 0。

- 先调用已验收 `createStrategyCoreGateProjectionV1`，不复制 profile/receipt 校验
- 成功后 `inputDigest = SHA256(UTF8("prologue-strategy-core-gate-v1\0") || houseCanonical(canonicalWithoutInputDigest))`
- canonical 键序：`schemaVersion, gateProfile, coreProfileDigest, strategyResolutionFingerprint, effectiveSlots, unavailableSlots`
- house canonical 与 015-B/C 同一 `encodeCanonicalJsonValueV1` 与同一 limits
- 不改 015-C 输出；015-C 源码不得出现 `inputDigest`
- extra-key / 缺字段 / 非法 profile / 篡改 receipt：由 015-C 发出，本页不发明新错误码
- 不 persist；无 `Date`；不读 Full Matrix；数字字面不得下划线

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
    unavailableSlots,
    inputDigest
  }
}
```

### 1.1 非目标

改 015-C 产品；01-014 coverage；015 整页；Host execute；07-009 live registry。

## 2. 必要背景与系统边界

规则 9 现已写死 tag 与预像。015-C 只交付无 `inputDigest` 的投影。本刀是官方 `createStrategyCoreGateInput` 的实现名 `createStrategyCoreGateInputV1`。

## 3. 架构位置与调用链

```text
createStrategyCoreGateInputV1({ receipt, coreProfile, coreProfileDigest })
→ createStrategyCoreGateProjectionV1
→ house canonical（去掉 inputDigest）
→ inputDigest
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/README.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-015.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-015-C.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-015-D.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/composition/strategy-core-gate-input.ts
packages/sdk/test/fixtures/item-01/strategy-core-gate-input.v1.json
packages/sdk/test/governance/strategy-core-gate-input.test.ts
```

可 import 015-C / 015-B 做装配，不得改它们的公式或产品。fixture `FX-ITEM-01-018`。禁止占用 `FX-ITEM-01-001`～`017`。

## 5. Contract

### CTR-ITEM-01-024

**Surface：** `packages/sdk/src/composition/strategy-core-gate-input.ts#createStrategyCoreGateInputV1`。无 public export。

**输入 / 输出：** `{receipt, coreProfile, coreProfileDigest}` → 含 `inputDigest` 的 `StrategyCoreGateInput`。

**稳定错误：** `STRATEGY_REGISTRY_INVALID`、`STRATEGY_PROFILE_SCOPE_MISMATCH`、`CORE_RELEASE_PROFILE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-01-018`。015-C 回归。不要冻 015 整页。

**版本：** `1`。改 tag / 预像 / 015 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明第二套 tag。

## 7. 验收

`strategy-core-gate-input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-01-018",contractVersion:1,cases:[...]}`。至少：frozen + 合法 receipt → refinement effective 且 `inputDigest` 与规则 9 复算一致；extra-key；`status:"design-draft"` = scope mismatch。组合测试再覆盖：错误 `profileId`；篡改 fingerprint；015-C 源码仍无 `inputDigest`；015-C 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/strategy-core-gate-input.test.ts packages/sdk/test/governance/strategy-core-gate.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要改 tag / 把 01-015 / 07-009 / 03-012 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。01-015 整页保持 blocked。
