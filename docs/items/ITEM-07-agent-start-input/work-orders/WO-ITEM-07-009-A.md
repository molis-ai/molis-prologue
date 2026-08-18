# WO-ITEM-07-009-A Execution-profile fingerprint

> 本页是 ACT-ITEM-07-009 的 **009-A** 唯一开工入口。实现者只读本页、CTR-ITEM-07-011、已验收 07-001 fingerprint 姿势、18-001-E / 03-010-B / 12-001-A 已冻字面。这是一份可独立观察的组合切片：校验闭集 profile 片段并算出 `profileFingerprint`。**不得把 07-009 整页标 ready。** 不得 merge Character/Start/Runtime，不得 persist，不得调 Host / strategy registry，不得发明第二套 digest，不得占用 `FX-ITEM-07-005`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-07` / `ACT-ITEM-07-009` 切片 `07-009-A` / `CTR-ITEM-07-011` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `computeExecutionProfileFingerprintV1`：闭集 fragment + 07-001 同构 fingerprint。**不覆盖** merge、receipt、求交、009 整页 |
| 已完成前置 | `WO-ITEM-07-001`～`008` / `18-001-E` / `03-010-B` / `12-001-A` `done/accepted` |
| 直接后继 | [`WO-ITEM-07-009-B`](./WO-ITEM-07-009-B.md) 已冻 `ready/ready`。007 / 009 整页 / 010 / 08-004 / 10-002 / 12-005 仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 07-001 encoder+SHA；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 07-001 fingerprint 姿势 | **closed** |
| `02` 18-E preset / 03-010-B effort / 12-001-A sandbox 字面 | **closed** |
| `03` Character/Start/Runtime merge / receipt | **out of scope** |
| `04` strategy registry / 01-015 / FX-005 | **out of scope** |
| `05` 07-009 / 08-004 / 10-002 / 12-005 整页 | **out of scope** |

本页关闭 `BLOCK-07-009-03` 的 **profile fingerprint 公式半边**。求交 / merge / receipt / strategy registry 仍开。007-009 整页仍 blocked。

**最终验收：`ACCEPT`。** focused 9/9；001 回归 9/9；`ARCHITECTURE_VALID`。009 整页仍 `incomplete/blocked`。

## 1. 功能与目标

调用方给出已冻四键，必须得到同一条可观察结论：四键合法则交出 canonical fragment + `sha256:` + 64 hex；非法则 fingerprint 计数为 0。

输入闭集四键：`preset`、`effort`、`sandboxMode`、`refinement`。

- `preset` 只接受 18-E 字面 `default|worker|explorer`
- `effort` 只接受 03-010-B 字面 `minimal|low|medium|high|xhigh`
- `sandboxMode` 只接受 12-001-A 字面 `read_only|workspace_write|danger_full_access`
- `refinement` 只接受已验收 `off|on`（`execution-mode.ts`）
- 本刀 **不 import** `character/**` / `model/domain` / `policy/**`；只消费已冻字面，不复制 classify owner
- `refinement=on` 编码时写入 `strategy="standard"`（ITEM-01 已冻名，不查 registry）
- `refinement=off` **省略** `strategy` 键，不写 `null`
- 禁止键：`permissionSnapshot` / `ownerFingerprint` / `digest` / `execute` / `path` / `owner` / `strategy` / `callback` / `grant`
- extra-key / 缺字段 / 未知字面 / encoder `invalid`：`EXECUTION_PROFILE_INVALID`，fingerprint=0
- 本切片不发 `MODEL_REASONING_EFFORT_UNSUPPORTED` / `REFINEMENT_STRATEGY_UNAVAILABLE` / `POLICY_ESCALATION_DENIED` / `REF_STALE`（求交与 registry 归 009 整页）

公式与 07-001 同构，不发明 digest，不加 FRAME：

```text
AGENT_PROFILE_ENCODING_LIMITS_V1 = {
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144
}

canonical = {
  preset, effort, sandboxMode, refinement
  refinement=on 时另写 strategy="standard"
}

encoded = encodeCanonicalJsonValueV1({
  schemaVersion: 1,
  value: canonical,
  limits: AGENT_PROFILE_ENCODING_LIMITS_V1
})

profileFingerprint = sha256Digest(
  UTF8("prologue-agent-execution-profile-v1\0") || encoded.bytes
)
```

`on` 与 `off` 的 fingerprint 必须不同。`default` 与 `worker` 必须不同。数字字面不得下划线。

### 1.1 非目标

Character/Start/Runtime merge；receipt；求交；strategy registry；改 07-001 产品；009 整页；占用 `FX-ITEM-07-005`。

## 2. 必要背景与系统边界

ITEM-07 独占 `packages/sdk/src/agent/**` 与 `packages/sdk/test/item-07/**`。`agent/domain` 只许同域 domain 或 kernel。无 `Date`、无 Promise、无 Host。

## 3. 架构位置与调用链

```text
computeExecutionProfileFingerprintV1({ preset, effort, sandboxMode, refinement })
→ 校验四键闭集
→ 派生 strategy
→ encodeCanonicalJsonValueV1
→ sha256Digest(tag || bytes)
→ { profile, profileFingerprint }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-07-agent-start-input/contract.md
docs/items/ITEM-07-agent-start-input/behavior.md
docs/items/ITEM-07-agent-start-input/README.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009-A.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/domain/execution-profile-resolution.ts
packages/sdk/test/fixtures/item-07/execution-profile-fingerprint.v1.json
packages/sdk/test/item-07/p0/execution-profile-fingerprint.test.ts
```

禁止改 009 整页页首为 ready；禁止改 07-001～008 产品；禁止改 `character/**` / `model/**` / `policy/**`。fixture `FX-ITEM-07-006`。禁止占用 `FX-ITEM-07-005`。

四键校验与 fingerprint 必须留在本 WO 内一起验收。

## 5. Contract

### CTR-ITEM-07-011

**Surface：** `packages/sdk/src/agent/domain/execution-profile-resolution.ts#computeExecutionProfileFingerprintV1`。无 public export。

**输入 / 输出：** 四键 → `{ profile, profileFingerprint:"sha256:"+64 hex }`。

**稳定错误：** `EXECUTION_PROFILE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-07-006`。后继 009 merge。不要冻 009 整页。

**版本：** `1`。merge / receipt / 求交 / 009 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。不含 permission snapshot hash。

## 7. 验收

`execution-profile-fingerprint.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-07-006",contractVersion:1,cases:[...]}`。至少：default+medium+read_only+on 合法；off 省略 strategy；on/off fingerprint 不同；未知 preset / extra-key / 禁止键 `permissionSnapshot` 零 hash。测试用 node:crypto 独立复算 expected hash。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-07/p0/execution-profile-fingerprint.test.ts packages/sdk/test/item-07/p0/start-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 merge / 求交 / registry / receipt，或把 07-009 / 08-004 / 12-005 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。007 / 009 整页保持 blocked。
