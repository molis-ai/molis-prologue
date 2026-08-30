# WO-ITEM-01-015-B Strategy resolution

> 2026-08-30 current Contract erratum：本页验收时使用的 `ExactRef<"run">` 仅保留为历史事实；`CTR-ITEM-01-123` / `WO-ITEM-01-015-F` revision 3 将 current package-internal strategy chain唯一纠正为 `ExactRef<"agent-run">`。不双读、不转译；本页其余accepted算法与结果不变。

> 本页是 ACT-ITEM-01-015 的 **015-B** 唯一开工入口。实现者只读本页、CTR-ITEM-01-022、已验收 015-A、CTR-ITEM-01-010 规则 5～8。这是一份可独立观察的组合切片：闭集 request + 015-A snapshot + capability truth → 九槽 `StrategyResolutionReceipt`。**不得把 01-015 整页标 ready。** 不得 Core gate、不得查 latest、不得执行 `execution_failure` fallback、不得发明 digest tag。不得把 007 / 008 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-01` / `ACT-ITEM-01-015` 切片 `01-015-B` / `CTR-ITEM-01-022` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M1` |
| 覆盖 | `resolveStrategiesV1`：选槽 ∩ capability ready。**不覆盖** Core gate / 015 整页 |
| 已完成前置 | `WO-ITEM-01-015-A` `done/accepted` |
| 直接后继 | [`WO-ITEM-01-015-C`](./WO-ITEM-01-015-C.md) 已 `done`。01-015 整页 / 01-014 / 07-009 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 015-A snapshot + CTR-010 规则 5～8；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 015-A snapshot + CTR-010 规则 5～8 | **closed** |
| `02` Core gate / 01-014 | **out of scope** |
| `03` Host execute / 007 / 008 / 03-012 整页 | **out of scope** |

本页关闭 01-015 的 **resolve 半边**。Core gate 仍开。007-009 整页仍 blocked。

**最终验收：`ACCEPT`。** focused 6/6；015-A 回归 7/7；`ARCHITECTURE_VALID`。01-015 整页仍 `ready/blocked`。

## 1. 功能与目标

调用方给出 `runtimeInstanceId`、`runRef`、`request`、015-A `registry`、`capabilityTruth`。合法则交出九槽 frozen receipt；非法则 receipt 计数为 0。

根闭集：`runtimeInstanceId`、`runRef`、`request`、`registry`、`capabilityTruth`。

- `runtimeInstanceId` UTF-8 1..256，文法 `^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`
- `runRef` 为 ExactRef `"run"`（合同字面，不改成 `agent-run`）
- `request.preset` 必须 `"standard"`；可选 `explicitOverrides` / `runtimeDefaults`，每项 `{slot,strategyRef}`；同一来源同槽两条 → `STRATEGY_RESOLUTION_CONFLICT`
- `registry` 必须能被 015-A 复算且 `registryDigest` 相等，否则 `STRATEGY_REGISTRY_INVALID`
- `capabilityTruth` 闭集键：`schemaVersion,compositionPlanDigest,moduleRegistryDigest,hostManifestDigest,ready,effectiveModules,missingRequiredHostCapabilityIds,missingOptionalHostCapabilityIds,receiptDigest`。`capabilityTruthDigest` = 其 `receiptDigest`
- 选槽序：**explicit → runtime default → standard → unavailable**。两来源同槽不是 conflict
- override/default 的 ref 必须在 registry 且同槽，否则 `STRATEGY_RESOLUTION_CONFLICT`
- 未知槽 / hard-boundary 作 request 槽：与 015-A 相同码
- 选中 descriptor 必须 `available`，且 `minimum ∪ requiredModules` 在 truth 里 `state==="ready"`。否则若 fallback 含 `preflight_unavailable` 且目标 available、同槽、模块 ready → `declared_fallback` 一次；否则该槽进 `unavailable`，reason=`STRATEGY_UNAVAILABLE`。**整次 resolve 仍成功**
- `execution_failure` 只写入 `fallbacks`，本刀不执行
- `requested` 恰好九行、槽序同 015-A；有来源则带 `strategyRef`，无人选则 `source:"standard"` 且无该键
- `effective` 与 `unavailable` 无交叠、并成九槽
- extra-key / 缺字段 / 非法 ref：`STRATEGY_REGISTRY_INVALID`（信封/registry/truth）或 `STRATEGY_DESCRIPTOR_INVALID`（request 形）
- 本切片不发 `STRATEGY_FALLBACK_UNDECLARED` / `STRATEGY_PROFILE_SCOPE_MISMATCH`
- 不改 015-A 公式；不 persist；无 `Date`

```text
hardBoundaryDigest = sha256( UTF8("prologue-strategy-hard-boundaries-v1\0") || JSON.stringify(八个 hard-boundary 字面) )
fingerprint = sha256( UTF8("prologue-strategy-resolution-v1\0") || encodeCanonicalJsonValueV1(receipt 去掉 ref 与 fingerprint) )
ref = { kind:"strategy-resolution", id:"sr_" + fingerprint 64 hex, revision:1 }
```

数字字面不得下划线。

### 1.1 非目标

Core gate；改 015-A 产品；01-015 整页；Host execute；007-009 整页。

## 2. 必要背景与系统边界

ITEM-01 composition 拥有 registry/resolution。capability truth 只读 01-011 已冻形状，不重算其 digest。

## 3. 架构位置与调用链

```text
resolveStrategiesV1({ runtimeInstanceId, runRef, request, registry, capabilityTruth })
→ 015-A 复算 registry
→ 九槽选槽 ∩ ready
→ StrategyResolutionReceipt
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/README.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-015.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-015-A.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-015-B.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/composition/strategy-resolution.ts
packages/sdk/test/fixtures/item-01/strategy-resolution.v1.json
packages/sdk/test/governance/strategy-resolution.test.ts
```

可 import 015-A，不得改其公式。fixture `FX-ITEM-01-016`。禁止占用 `FX-ITEM-01-001`～`015`。

## 5. Contract

### CTR-ITEM-01-022

**Surface：** `packages/sdk/src/composition/strategy-resolution.ts#resolveStrategiesV1`。无 public export。

**输入 / 输出：** 五键信封 → 九槽 receipt。

**稳定错误：** `STRATEGY_REGISTRY_INVALID`、`STRATEGY_DESCRIPTOR_INVALID`、`STRATEGY_RESOLUTION_CONFLICT`、`STRATEGY_SLOT_UNKNOWN`、`STRATEGY_HARD_BOUNDARY_FORBIDDEN`。

**Mock / 消费方：** focused `FX-ITEM-01-016`。015-A 回归。不要冻 015 整页。

**版本：** `1`。Core gate / 015 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。digest 只用已写 tag。

## 7. 验收

`strategy-resolution.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-01-016",contractVersion:1,cases:[...]}`。至少：refinement standard + agent ready → 1 effective / 8 unavailable；extra-key；同来源双 override conflict。组合测试再覆盖：模块未 ready 进 unavailable 且整次 ok；explicit 盖 standard；015-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/strategy-resolution.test.ts packages/sdk/test/governance/strategy-registry.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 Core gate，或把 01-015 / 07-009 / 03-012 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。01-015 整页保持 blocked。
