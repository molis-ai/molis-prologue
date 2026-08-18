# WO-ITEM-01-014-A Strategy Core gate input conformance

> 本页是 ACT-ITEM-01-014 的 **014-A** 唯一开工入口。实现者只读本页、CTR-ITEM-01-025、已验收 015-D、014 CASE-06 / MECH-04。这是一份可独立观察的组合切片：声称的 `StrategyCoreGateInput` 必须等于 015-D 对同一 receipt/profile 的复算。**不得把 01-014 / 01-015 整页标 ready。** 不得读 requirements、不得跑 70 行 coverage、不得改 015-D。不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-01` / `ACT-ITEM-01-014` 切片 `01-014-A` / `CTR-ITEM-01-025` |
| 设计状态 | `ready` |
| 执行状态 | `ready` |
| 优先级 / Milestone | `governance` / `M8` |
| 覆盖 | `validateStrategyCoreGateInputV1`：015-D 复算 ∩ 声称 DTO。**不覆盖** 014 整页 / 70 行 / CLI |
| 已完成前置 | `WO-ITEM-01-015-D` `done/accepted` |
| 直接后继 | 01-014 整页 / 01-015 整页 / 01-016 仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 015-D 官方 DTO + 014 CASE-06；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 015-D `StrategyCoreGateInput` + 规则 9 `inputDigest` | **closed** |
| `02` 70 reviewed rows / CI / Host / 014 整页 | **out of scope** |
| `03` 007 / 008 / 04-011 / 03-010 / 03-012 整页 | **out of scope** |

本页关闭 014 的 **CASE-06 / MECH-04 半边**。014 整页仍开。

## 1. 功能与目标

调用方给出声称的 `gateInput` 和 015-D 同一组 `{receipt, coreProfile, coreProfileDigest}`。复算结果与声称值逐键相同则放行；否则 coverage 行评估前失败。

根闭集：`gateInput`、`receipt`、`coreProfile`、`coreProfileDigest`。

- `gateInput` 闭集键：`schemaVersion, gateProfile, coreProfileDigest, strategyResolutionFingerprint, effectiveSlots, unavailableSlots, inputDigest`
- 先 `createStrategyCoreGateInputV1({receipt, coreProfile, coreProfileDigest})`
- 015-D 失败、声称缺字段、extra-key、任一键不等（含槽序、`inputDigest`）→ `CAPABILITY_COVERAGE_INPUT_INVALID`
- 成功返回声称 `gateInput` 的 frozen 拷贝（值等于复算值）
- 不发 015-D 的 `STRATEGY_*` / `CORE_RELEASE_PROFILE_INVALID`（本切片统一 CASE-06 码）
- 不读 yaml / requirements / Git / 测试结果
- 不 persist；无 `Date`；数字字面不得下划线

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

014 整页；70 行 reconcile；CLI；改 015-D；Host execute。

## 2. 必要背景与系统边界

014 MECH-04 / CASE-06：策略 input 的 profile/digest/slot/fingerprint/`inputDigest` 不一致时，行评估前 `CAPABILITY_COVERAGE_INPUT_INVALID`。015-D 已能生产一致 DTO；本刀只做声称值对复算值的核验。

## 3. 架构位置与调用链

```text
validateStrategyCoreGateInputV1({ gateInput, receipt, coreProfile, coreProfileDigest })
→ createStrategyCoreGateInputV1
→ 逐键相等
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/README.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-014.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-014-A.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-015-D.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/composition/strategy-core-gate-conformance.ts
packages/sdk/test/fixtures/item-01/strategy-core-gate-conformance.v1.json
packages/sdk/test/governance/strategy-core-gate-conformance.test.ts
```

可 import 015-D / 015-B 做装配，不得改它们的公式或产品。fixture `FX-ITEM-01-019`。禁止占用 `FX-ITEM-01-001`～`018`。禁止写入 014 整页的 `capability-coverage-v1.json` / `capability-coverage.test.ts` / `verify-capability-coverage.mjs`。

## 5. Contract

### CTR-ITEM-01-025

**Surface：** `packages/sdk/src/composition/strategy-core-gate-conformance.ts#validateStrategyCoreGateInputV1`。无 public export。

**输入 / 输出：** `{gateInput, receipt, coreProfile, coreProfileDigest}` → 核验后的 `StrategyCoreGateInput`。

**稳定错误：** `CAPABILITY_COVERAGE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-01-019`。015-D 回归。不要冻 014 整页。

**版本：** `1`。014 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 digest tag。

## 7. 验收

`strategy-core-gate-conformance.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-01-019",contractVersion:1,cases:[...]}`。至少：frozen + 015-D 真值 → ok；extra-key；篡改 `inputDigest`。组合测试再覆盖：篡改 fingerprint；错误 `profileId`；015-D 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/strategy-core-gate-conformance.test.ts packages/sdk/test/governance/strategy-core-gate-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要跑 70 行 / 把 014 / 015 / 007 / 008 / 03-012 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / ready`。01-014 整页保持 blocked。
