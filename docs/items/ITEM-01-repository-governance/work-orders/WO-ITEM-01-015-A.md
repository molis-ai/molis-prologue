# WO-ITEM-01-015-A Strategy registry insert

> 本页是 ACT-ITEM-01-015 的 **015-A** 唯一开工入口。实现者只读本页、CTR-ITEM-01-021、CTR-ITEM-01-010 §策略 registry 插入规则 1～4。这是一份可独立观察的组合切片：闭集 descriptor 数组 → 校验并冻结 `StrategyRegistrySnapshot`。**不得把 01-015 整页标 ready。** 不得 resolve、不得 Core gate、不得查 live latest、不得发明第二套 digest tag。不得把 007 / 008 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-01` / `ACT-ITEM-01-015` 切片 `01-015-A` / `CTR-ITEM-01-021` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M1` |
| 覆盖 | `createStrategyRegistryV1`：descriptor 插入 + `registryDigest`。**不覆盖** `resolveStrategies` / Core gate / 015 整页 |
| 已完成前置 | `WO-ITEM-01-011` / `011-A` `done/accepted`。本刀不调用它们 |
| 直接后继 | [`WO-ITEM-01-015-B`](./WO-ITEM-01-015-B.md) 已冻 `ready/ready`。01-015 整页 / 01-014 / 07-009 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` CTR-ITEM-01-010 规则 1～4 + house canonical JSON；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-ITEM-01-010 九槽表 / hard-boundary / digest 公式 | **closed** |
| `02` resolve / capability truth 求交 / Core gate | **out of scope** |
| `03` owner Item 策略实现 | **N/A**（descriptor 是注入输入） |
| `04` 01-015 / 07-009 / 03-012 整页 | **out of scope** |

本页关闭 01-015 的 **registry 插入半边**。resolve / `strategyResolutionRef` 仍开。

**最终验收：`ACCEPT`。** focused 7/7；`ARCHITECTURE_VALID`。01-015 整页仍 `ready/blocked`。

## 1. 功能与目标

调用方给出 descriptor 数组。合法则交出 frozen `{schemaVersion:1, descriptors, registryDigest}`；非法则 snapshot 计数为 0。

- 根输入必须是 dense 数组（不是 `{descriptors}` 包一层）
- 每项 ordinary object；allow 键：`schemaVersion, ref, slot, ownerItemId, sourceContractRef, version, availability, fingerprint, unavailableReasonCode, requiredModules, presetTags, fallback`
- `schemaVersion===1`；`ref.kind==="strategy"`；`sourceContractRef.kind==="contract"`；revision 整数 `1..2147483647` 且非 `-0`
- `id` / `kind` 文法同 kernel ExactRef
- `version` 走已验收 `create-runtime` 同款 exact SemVer，UTF-8 1..64
- `slot` 命中 hard-boundary 八字面 → `STRATEGY_HARD_BOUNDARY_FORBIDDEN`
- 其他未知 slot → `STRATEGY_SLOT_UNKNOWN`
- owner 必须属于该槽允许集；`requiredModules` 必须含该槽 minimum module，去重后按 01-006 module order
- `availability=available`：必有 `sha256:`+64 小写 hex `fingerprint`，禁止 `unavailableReasonCode` 键
- `availability=unavailable`：必有 `^[A-Z][A-Z0-9_]{0,63}$` reason，禁止 `fingerprint` 键
- `presetTags` 只能 `[]` 或 `["standard"]`；standard 的 owner 必须等于表内 standard owner；每槽最多一个 standard
- strategy `ref` 全表唯一
- `fallback` 可选：同槽另一 ref、trigger 闭集去重按 code-unit 排序；仅 `preflight_unavailable` 时 `onErrorCodes=[]`；含 `execution_failure` 时 `onErrorCodes` 1..32 个 reason 文法、去重排序；禁止自边；fallback 目标不得再带 fallback
- extra-key / 缺字段 / 非法 SemVer / 非法 ref → `STRATEGY_DESCRIPTOR_INVALID`
- 非数组 / 洞 / 重复 ref / 双 standard / fallback 图破坏 → `STRATEGY_REGISTRY_INVALID` 或 `STRATEGY_PLAN_INVALID`（图破坏用后者）
- 本切片不发 `STRATEGY_RESOLUTION_CONFLICT` / `STRATEGY_UNAVAILABLE` / `STRATEGY_PROFILE_SCOPE_MISMATCH`
- 不 import `host/`、`model/domain`、`character/`、`policy/`
- 无 `Date`；无 persist

`registryDigest = sha256( UTF8("prologue-strategy-registry-v1\0") || encodeCanonicalJsonValueV1({schemaVersion:1, value:{schemaVersion:1, descriptors:sorted}}) )`

sorted = `slot` code-unit、`ref.id` code-unit、`ref.revision` 数值。canonical JSON 用 house encoder（键 code-unit 排序）。数字字面不得下划线。

### 1.1 非目标

`resolveStrategies`；Core gate；改 01-011 产品；01-015 整页；Host execute。

## 2. 必要背景与系统边界

ITEM-01 拥有 composition strategy registry。descriptor 由调用方注入，不扫描目录。01-015 整页仍 blocked。

## 3. 架构位置与调用链

```text
createStrategyRegistryV1(descriptors)
→ 逐项闭集 decode
→ 槽表 / standard / unique ref / fallback 图
→ 排序 + registryDigest
→ StrategyRegistrySnapshot
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/README.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-015.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-015-A.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/composition/strategy-registry.ts
packages/sdk/test/fixtures/item-01/strategy-registry-insert.v1.json
packages/sdk/test/governance/strategy-registry.test.ts
```

fixture `FX-ITEM-01-015`。禁止占用 `FX-ITEM-01-001`～`014`。

## 5. Contract

### CTR-ITEM-01-021

**Surface：** `packages/sdk/src/composition/strategy-registry.ts#createStrategyRegistryV1`。无 public export。

**输入 / 输出：** dense descriptor 数组 → `{schemaVersion:1, descriptors, registryDigest}`。

**稳定错误：** `STRATEGY_DESCRIPTOR_INVALID`、`STRATEGY_REGISTRY_INVALID`、`STRATEGY_SLOT_UNKNOWN`、`STRATEGY_HARD_BOUNDARY_FORBIDDEN`、`STRATEGY_PLAN_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-01-015`。不要冻 015 整页。

**版本：** `1`。resolve / Core gate / 015 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。digest 只用已写 tag。

## 7. 验收

`strategy-registry-insert.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-01-015",contractVersion:1,cases:[...]}`。至少：一条 refinement standard 合法；hard-boundary 槽；未知槽；extra-key。组合测试再覆盖：输入置换 digest 相同；双 standard；自边 fallback。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/strategy-registry.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 resolve / Core gate，或把 01-015 / 07-009 / 03-012 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。01-015 整页保持 blocked。
