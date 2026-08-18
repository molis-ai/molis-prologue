# WO-ITEM-07-009-D Execution-profile merge then deny

> 本页是 ACT-ITEM-07-009 的 **009-D** 唯一开工入口。实现者只读本页、CTR-ITEM-07-014、已验收 009-B / 009-C。这是一份可独立观察的组合切片：同一闭集输入先 009-B merge，再 009-C deny。**不得把 07-009 整页标 ready。** 不得 clip，不得 persist，不得调 Host / strategy registry，不得占用 `FX-ITEM-07-005`。不得把 007 / 008 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-07` / `ACT-ITEM-07-009` 切片 `07-009-D` / `CTR-ITEM-07-014` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `resolveExecutionProfileV1`：009-B → 009-C。**不覆盖** clip、receipt、registry、009 整页 |
| 已完成前置 | `WO-ITEM-07-009-B` / `009-C` `done/accepted` |
| 直接后继 | [`WO-ITEM-07-009-E`](./WO-ITEM-07-009-E.md)。007 / 009 整页 / 010 / 08-004 / 10-002 / 12-005 仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 009-B + 009-C；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 009-B / 009-C | **closed** |
| `02` clip / strategy registry / receipt | **out of scope** |
| `03` Host execute / 12-005 / 007-009 整页 | **out of scope** |
| `04` `FX-ITEM-07-005` | **out of scope** |

本页关闭 `BLOCK-07-009-03` 的 **merge 后再 deny 的一次收口半边**。clip / receipt / registry 仍开。007-009 整页仍 blocked。Host execute 三态仍开，本页不解。

**最终验收：`ACCEPT`。** focused 6/6；009-B 回归 8/8；009-C 回归 7/7；`ARCHITECTURE_VALID`。009 整页仍 `incomplete/blocked`。

## 1. 功能与目标

同一组三层片段 + 同一组天花板，永远得到同一份 009-A fingerprint，或同一稳定拒绝。不读 Character/Policy/Host store。

根闭集：`runtime` 必有；`character` / `start` / `parent` / `host` / `policy` 可选。

- 先把 `{character?,start?,runtime}` 交给 009-B
- 009-B 错误原样返回，009-C=0
- 009-B 成功后，把 `{profile: 四键, parent?, host?, policy?}` 交给 009-C
- 009-C 错误原样返回
- 成功 fingerprint 必须等于：先 009-B 再 009-C
- 不 clip，不改 009-B coalesce，不改 009-C 相等/deny 规则
- 根 extra-key / 缺 `runtime` / 禁止键：`EXECUTION_PROFILE_INVALID`，009-B=0
- 禁止键：`permissionSnapshot` / `ownerFingerprint` / `digest` / `execute` / `path` / `owner` / `strategy` / `callback` / `grant` / `profile`
- 不 import `character/**` / `model/domain` / `policy/**`
- 不 persist；无 `Date`；无 `FRAME`

成功 `{ status:"ok", value:{ profile, profileFingerprint } }`。失败 `{ status:"error", code }`，码只来自 009-B / 009-C。

### 1.1 非目标

clip；registry；receipt；改 009-A/B/C 产品规则；009 整页；Host execute；占用 `FX-ITEM-07-005`。

## 2. 必要背景与系统边界

ITEM-07 独占 `agent/**`。`agent/domain` 只许同域 domain 或 kernel。层与天花板由调用方注入。

## 3. 架构位置与调用链

```text
resolveExecutionProfileV1({ character?, start?, runtime, parent?, host?, policy? })
→ mergeExecutionProfileV1({ character?, start?, runtime })
→ intersectExecutionProfileV1({ profile, parent?, host?, policy? })
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-07-agent-start-input/contract.md
docs/items/ITEM-07-agent-start-input/behavior.md
docs/items/ITEM-07-agent-start-input/README.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009-C.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009-D.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/domain/execution-profile-resolution.ts
packages/sdk/test/fixtures/item-07/execution-profile-resolve.v1.json
packages/sdk/test/item-07/p0/execution-profile-resolve.test.ts
```

禁止改 009 整页页首为 ready。fixture `FX-ITEM-07-009`。禁止占用 `FX-ITEM-07-005`。

可在同文件追加 `resolveExecutionProfileV1`，不得改 009-A/B/C 公式与 deny 规则。

## 5. Contract

### CTR-ITEM-07-014

**Surface：** `packages/sdk/src/agent/domain/execution-profile-resolution.ts#resolveExecutionProfileV1`。无 public export。

**输入 / 输出：** `{runtime, character?, start?, parent?, host?, policy?}` → 009-A `{profile, profileFingerprint}`。

**稳定错误：** 009-B / 009-C 码：`EXECUTION_PROFILE_INVALID`、`POLICY_ESCALATION_DENIED`、`MODEL_REASONING_EFFORT_UNSUPPORTED`。

**Mock / 消费方：** focused `FX-ITEM-07-009`。不要冻 009 整页。

**版本：** `1`。clip / registry / receipt / 009 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。

## 7. 验收

`execution-profile-resolve.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-07-009",contractVersion:1,cases:[...]}`。至少：仅 runtime 与 009-B 同 fingerprint；start 盖 character 后再被 host deny；extra-key。组合测试再覆盖：缺 preset 在 merge 失败且 009-C=0；009-B / 009-C 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-07/p0/execution-profile-resolve.test.ts packages/sdk/test/item-07/p0/execution-profile-merge.test.ts packages/sdk/test/item-07/p0/execution-profile-intersect.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 clip / registry / receipt，或把 07-009 / 08-004 / 12-005 / 03-012 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。007 / 009 整页保持 blocked。
