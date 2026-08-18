# WO-ITEM-07-009-B Execution-profile merge

> 本页是 ACT-ITEM-07-009 的 **009-B** 唯一开工入口。实现者只读本页、CTR-ITEM-07-012、已验收 009-A。这是一份可独立观察的组合切片：把 Character / Start / Runtime 三层闭集片段收成一份 effective 四键，再走 009-A fingerprint。**不得把 07-009 整页标 ready。** 不得做 parent/Host/Policy 求交，不得 persist，不得调 Host / strategy registry，不得占用 `FX-ITEM-07-005`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-07` / `ACT-ITEM-07-009` 切片 `07-009-B` / `CTR-ITEM-07-012` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `mergeExecutionProfileV1`：三层 coalesce → 009-A。**不覆盖** 求交、receipt、009 整页 |
| 已完成前置 | `WO-ITEM-07-009-A` `done/accepted` |
| 直接后继 | [`WO-ITEM-07-009-C`](./WO-ITEM-07-009-C.md) 已 `done`。007 / 009 整页 / 010 / 08-004 / 10-002 / 12-005 仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 009-A + Contract §4 Character→Start→Runtime；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 009-A fingerprint | **closed** |
| `02` parent / Host / Policy ceiling | **out of scope** |
| `03` receipt / strategy registry / FX-005 | **out of scope** |
| `04` 07-009 / 08-004 / 10-002 / 12-005 整页 | **out of scope** |

本页关闭 `BLOCK-07-009-03` 的 **Character→Start→Runtime merge 半边**。求交 / receipt 仍开。007-009 整页仍 blocked。

**最终验收：`ACCEPT`。** focused 8/8；009-A 回归 9/9；`ARCHITECTURE_VALID`。009 整页仍 `incomplete/blocked`。

## 1. 功能与目标

注入三层已解码片段，收成同一份 009-A 四键并算出 fingerprint。不读 Character/Policy store。

根闭集：`runtime` 必有；`character` / `start` 可选。

- 每层是 ordinary object，键只能是 `preset` / `effort` / `sandboxMode` / `refinement` 的子集；空对象合法
- 层内未知字面 / extra-key / 禁止键：`EXECUTION_PROFILE_INVALID`，009-A=0
- 有效值：`field = start.field ?? character.field ?? runtime.field`
- coalesce 后 `refinement` 仍缺：填 `on`（BEH-013）
- coalesce 后 `preset` / `effort` / `sandboxMode` 仍缺：`EXECUTION_PROFILE_INVALID`
- 成功：一次 009-A；返回其 `{ profile, profileFingerprint }`
- 根 extra-key / 缺 `runtime` / 禁止键：`EXECUTION_PROFILE_INVALID`，009-A=0
- 禁止键同 009-A，外加 `parent` / `host` / `policy` / `permissionSnapshot`
- 本切片不发 `POLICY_ESCALATION_DENIED` / `MODEL_REASONING_EFFORT_UNSUPPORTED` / `REFINEMENT_STRATEGY_UNAVAILABLE` / `REF_STALE`
- 不 import `character/**` / `model/domain` / `policy/**`
- 不 persist；无 `Date`

Start 盖 Character，Runtime 只补洞。本刀不 clip。

### 1.1 非目标

parent/Host/Policy 求交；改 009-A 公式；receipt；009 整页；占用 `FX-ITEM-07-005`。

## 2. 必要背景与系统边界

ITEM-07 独占 `agent/**` 与 `test/item-07/**`。`agent/domain` 只许同域 domain 或 kernel。层由调用方注入。

## 3. 架构位置与调用链

```text
mergeExecutionProfileV1({ character?, start?, runtime })
→ 解码三层子集
→ field = start ?? character ?? runtime；refinement 缺省 on
→ computeExecutionProfileFingerprintV1(四键)
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-07-agent-start-input/contract.md
docs/items/ITEM-07-agent-start-input/behavior.md
docs/items/ITEM-07-agent-start-input/README.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009-A.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009-B.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/domain/execution-profile-resolution.ts
packages/sdk/test/fixtures/item-07/execution-profile-merge.v1.json
packages/sdk/test/item-07/p0/execution-profile-merge.test.ts
```

禁止改 009 整页页首为 ready；禁止改 07-001～008 产品；禁止改 `character/**` / `model/**` / `policy/**`。fixture `FX-ITEM-07-007`。禁止占用 `FX-ITEM-07-005`。

可在同文件追加 `mergeExecutionProfileV1`，不得改 009-A 公式、tag、limits。

## 5. Contract

### CTR-ITEM-07-012

**Surface：** `packages/sdk/src/agent/domain/execution-profile-resolution.ts#mergeExecutionProfileV1`。无 public export。

**输入 / 输出：** `{character?,start?,runtime}` → 009-A `{profile,profileFingerprint}`。

**稳定错误：** `EXECUTION_PROFILE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-07-007`。不要冻 009 整页。

**版本：** `1`。求交 / receipt / 009 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。009-A 计数：成功 1，失败 0。

## 7. 验收

`execution-profile-merge.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-07-007",contractVersion:1,cases:[...]}`。至少：仅 runtime；start 盖 character；缺 refinement 填 on；缺 preset 失败；extra-key / `parent` 零 009-A。成功 fingerprint 等于直接调 009-A。009-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-07/p0/execution-profile-merge.test.ts packages/sdk/test/item-07/p0/execution-profile-fingerprint.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要求交 / receipt，或把 07-009 / 12-005 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。007 / 009 整页保持 blocked。
