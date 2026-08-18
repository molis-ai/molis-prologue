# WO-ITEM-07-009-C Execution-profile ceiling deny

> 本页是 ACT-ITEM-07-009 的 **009-C** 唯一开工入口。实现者只读本页、CTR-ITEM-07-013、已验收 009-A / 009-B。这是一份可独立观察的组合切片：把已合并的四键 profile 对注入的 parent / host / policy 天花板做 **只 deny、不 clip** 求交，成功后再走 009-A。**不得把 07-009 整页标 ready。** 不得 persist，不得调 Host / strategy registry，不得发明 effort/sandbox 全序，不得占用 `FX-ITEM-07-005`。不得把 007 / 008 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-07` / `ACT-ITEM-07-009` 切片 `07-009-C` / `CTR-ITEM-07-013` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `intersectExecutionProfileV1`：四键 + 三层天花板 deny。**不覆盖** clip、receipt、registry、009 整页 |
| 已完成前置 | `WO-ITEM-07-009-A` / `009-B` `done/accepted` |
| 直接后继 | [`WO-ITEM-07-009-D`](./WO-ITEM-07-009-D.md) 已 `done`。007 / 009 整页 / 010 / 08-004 / 10-002 / 12-005 仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 009-A 四键 + 003 refinement/`mode` 相等姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 009-A / 009-B | **closed** |
| `02` clip / strategy registry / receipt | **out of scope** |
| `03` Host execute / 12-005 / 007-009 整页 | **out of scope** |
| `04` `FX-ITEM-07-005` | **out of scope** |

本页关闭 `BLOCK-07-009-03` 的 **parent/Host/Policy deny 求交半边**。clip / receipt / registry 仍开。007-009 整页仍 blocked。Host execute 三态仍开，本页不解。

**最终验收：`ACCEPT`。** focused 7/7；009-A 回归 9/9；009-B 回归 8/8；`ARCHITECTURE_VALID`。009 整页仍 `incomplete/blocked`。

## 1. 功能与目标

同一组已合法四键 + 同一组天花板，永远得到同一份 009-A fingerprint，或同一稳定拒绝。不读 Character/Policy/Host store。

根闭集：`profile` 必有；`parent` / `host` / `policy` 可选。

- `profile` 是 009-A 四键闭集：`preset` / `effort` / `sandboxMode` / `refinement` 全必有
- 每层天花板是 ordinary object，键只能是这四键的子集；空对象合法（零约束）
- 层内未知字面 / extra-key / 禁止键：`EXECUTION_PROFILE_INVALID`，009-A=0
- 根 extra-key / 缺 `profile` / 禁止键：`EXECUTION_PROFILE_INVALID`，009-A=0
- `profile` 先走一次 009-A；失败原样 `EXECUTION_PROFILE_INVALID`，不再看天花板
- 天花板按 **parent → host → policy** 扫描。层内字段序：`preset`、`effort`、`sandboxMode`、`refinement`
- `preset` 天花板 own-key 存在且 ≠ profile：`POLICY_ESCALATION_DENIED`
- `effort` 天花板 own-key 存在且 ≠ profile：`MODEL_REASONING_EFFORT_UNSUPPORTED`
- `sandboxMode` 天花板 own-key 存在且 ≠ profile：`POLICY_ESCALATION_DENIED`
- 任一天花板 `refinement==="off"` 且 profile 为 `on`：`POLICY_ESCALATION_DENIED`（CTR-003 §1.3.2 已写死）
- 成功：再走一次 009-A，fingerprint 必须等于直接对 `profile` 调 009-A。**不 clip，不改四键**
- 不发明 effort / sandbox 全序。相等或拒绝，没有 `min()`
- 不发 `REFINEMENT_STRATEGY_UNAVAILABLE` / `REF_STALE`
- 不 import `character/**` / `model/domain` / `policy/**`
- 不 persist；无 `Date`；无 `FRAME`

禁止键：`permissionSnapshot` / `ownerFingerprint` / `digest` / `execute` / `path` / `owner` / `strategy` / `callback` / `grant` / `character` / `start` / `runtime`。根上允许 `parent` / `host` / `policy`。

成功 `{ status:"ok", value:{ profile, profileFingerprint } }`。失败 `{ status:"error", code }`。

### 1.1 非目标

clip；strategy registry；receipt；改 009-A 公式；009 整页；Host execute；占用 `FX-ITEM-07-005`。

## 2. 必要背景与系统边界

ITEM-07 独占 `agent/**` 与 `test/item-07/**`。`agent/domain` 只许同域 domain 或 kernel。天花板由调用方注入。Host execute / 008 航海词 / Memory purge preview 仍开，本页不解。

## 3. 架构位置与调用链

```text
intersectExecutionProfileV1({ profile, parent?, host?, policy? })
→ 009-A(profile)
→ parent / host / policy 按字段序 deny
→ 009-A(profile)
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-07-agent-start-input/contract.md
docs/items/ITEM-07-agent-start-input/behavior.md
docs/items/ITEM-07-agent-start-input/README.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009-B.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009-C.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/domain/execution-profile-resolution.ts
packages/sdk/test/fixtures/item-07/execution-profile-intersect.v1.json
packages/sdk/test/item-07/p0/execution-profile-intersect.test.ts
```

禁止改 009 整页页首为 ready；禁止改 07-001～008 产品；禁止改 `character/**` / `model/**` / `policy/**`。fixture `FX-ITEM-07-008`。禁止占用 `FX-ITEM-07-005`。

可在同文件追加 `intersectExecutionProfileV1`，不得改 009-A 公式、tag、limits，不得改 009-B coalesce。

## 5. Contract

### CTR-ITEM-07-013

**Surface：** `packages/sdk/src/agent/domain/execution-profile-resolution.ts#intersectExecutionProfileV1`。无 public export。

**输入 / 输出：** `{profile, parent?, host?, policy?}` → 009-A `{profile, profileFingerprint}`。

**稳定错误：** `EXECUTION_PROFILE_INVALID`、`POLICY_ESCALATION_DENIED`、`MODEL_REASONING_EFFORT_UNSUPPORTED`。

**Mock / 消费方：** focused `FX-ITEM-07-008`。不要冻 009 整页。

**版本：** `1`。clip / registry / receipt / 009 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。009-A 计数：成功 2（先校验再收口），`EXECUTION_PROFILE_INVALID` 在 profile 非法时为 1，天花板拒绝时为 1。

## 7. 验收

`execution-profile-intersect.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-07-008",contractVersion:1,cases:[...]}`。至少：无天花板与 009-A 同 fingerprint；`host.refinement=off` 且 profile `on` → `POLICY_ESCALATION_DENIED`；`host.effort` 不等 → `MODEL_REASONING_EFFORT_UNSUPPORTED`；extra-key。组合测试再覆盖：`parent.preset` 不等 → `POLICY_ESCALATION_DENIED`；`host.sandboxMode` 不等 → `POLICY_ESCALATION_DENIED`；009-A / 009-B 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-07/p0/execution-profile-intersect.test.ts packages/sdk/test/item-07/p0/execution-profile-fingerprint.test.ts packages/sdk/test/item-07/p0/execution-profile-merge.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 clip / registry / receipt，或把 07-009 / 08-004 / 12-005 / 03-012 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。007 / 009 整页保持 blocked。
