# WO-ITEM-10-003-B prepare 信封 + inputHash 消费半边

> 本页是 ACT-ITEM-10-003 的 **003-B** 唯一开工入口。实现者只读本页、CTR-ITEM-10-028、已验收 10-001 词表、已验收 [`WO-ITEM-10-002-A`](./WO-ITEM-10-002-A.md)、CTR-ITEM-10-004 `PrepareEffectInput` 键。这是一份可独立观察的组合切片：闭集 prepare 信封 → 调 002-A 出 `inputHash`。**不得把 10-003 / 10-002 整页标 ready。** 不得算 identity / request fingerprint，不得吐 `policyRequestFingerprint`，不得组装 EffectRecord，不得 persist，不得占用 `FX-ITEM-10-002`。不得把 007 / 008 / 03-012 / 12-005 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-003` 切片 `10-003-B` / `CTR-ITEM-10-028` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `compilePrepareEffectInputV1`：信封 + 002-A `inputHash`。**不覆盖** identity、request、Grant、fence、10-003 整页 |
| 已完成前置 | `WO-ITEM-10-001` `done`；`WO-ITEM-10-002-A` `done` |
| 直接后继 | 10-003 / 10-002 整页仍 blocked。不得把 12-005 / 03-012 标 ready |
| 迁移分类 | `适配复用` 10-004 键 + 002-A + 10-001 词表；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 10-002-A `inputHash` + 10-004 键 + 10-001 词表 | **closed** |
| `02` identity / request / `policyRequestFingerprint` | **out of scope** |
| `03` persist / 10-004 CAS / Grant / fence 产品 | **out of scope** |
| `04` 10-003 / 10-002 / 12-005 / 03-012 整页 | **out of scope** |

本页关闭 10-003 的 **prepare 信封消费 002-A 半边**。identity / service 仍开。

**最终验收：`ACCEPT`。** focused 8/8；002-A 回归 6/6；10-001 回归 263/263；`ARCHITECTURE_VALID`。10-003 整页仍 `incomplete/blocked`。不得占用 `FX-ITEM-10-002`。

## 1. 功能与目标

10-003 §4.1：prepare 不得自签 SHA，`inputHash` 只来自 10-002。002-A 已关公式。本刀把 CTR-004 `PrepareEffectInput` 收成可观察 Domain 编译：合法则调一次 002-A，交出冻结信封 + `inputHash`；非法一律 `EFFECT_INVALID`。

根闭集 9 键，另加可选 `expiresAt`：

`schemaVersion, sessionRef, operationRef, capability, implementationRef, effectClass, canonicalInput, permissionSnapshotRef, idempotencyKey` 以及可选 `expiresAt`

- `schemaVersion=1`
- `sessionRef`：`validateExactRef(..., "session")`；Admin 错误收成 `EFFECT_INVALID`
- `operationRef`：`validateExactRef(..., "operation")`
- `permissionSnapshotRef`：`validateExactRef(..., "permission-snapshot")`。**只绑形**，不读、不算 snapshot hash
- `implementationRef`：闭集三键 `{kind,id,revision}`；`kind` 必须是 10-001 七字面 `tool|mcp-tool|hook|artifact-driver|data-source-driver|command|script`；再 `validateExactRef(..., kind)`
- `capability`：10-001 同构两键 `{kind,operation}`（path 六操作 / process execute / network connect / tool invoke）
- `effectClass`：`safe_read|mutating_local|mutating_external|user_visible_effect|unknown`
- `canonicalInput`：原样交给 002-A；本刀不复制 FRAME / JCS / SHA
- `idempotencyKey`：ITEM-13 Host safe-ASCII，UTF-8 `1..256`，文法 `^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`
- `expiresAt` 缺省合法。若出现：必须匹配 10-001 字面 `YYYY-MM-DDTHH:mm:ss.sssZ`。本刀无 `Date` 构造；calendar / `toISOString` 等式仍归 10-001 decoder
- extra-key / `permissionSnapshotHash` / `identityFingerprint` / `requestFingerprint` / `policyRequestFingerprint` / `execute` / `path` / `origin` / `fetch`：`EFFECT_INVALID`，002-A=0
- 合法：先闭集与字段，再 **一次** 002-A。成功交出冻结信封（**不回显** `canonicalInput`）+ `inputHash`。002-A 失败原样 `EFFECT_INVALID`
- 不 persist；不组装 EffectRecord；无 `Date`；数字字面不得下划线
- 源码不得出现 `https://`、`host/`、`fetch(`、`prologue-effect-identity-v1`、`prologue-effect-request-v1`

### 1.1 非目标

identityFingerprint / requestFingerprint / `policyRequestFingerprint`；permission snapshot hash；CAS / 10-004；Grant / fence；改 10-001 / 002-A 产品；10-003 整页；占用 `FX-ITEM-10-002`。

## 2. 必要背景与系统边界

ITEM-10 独占 `agent/**` 与 `test/item-10/**`。Domain 只许 kernel 或同域 domain。必须调用已验收 002-A，不得改它，不得 import `policy/**`。`BLOCK-10-002-02` 不阻塞本半边。

## 3. 架构位置与调用链

```text
compilePrepareEffectInputV1(闭集 9/10 键)
→ validateExactRef(session/operation/permission-snapshot/implementation)
→ 002-A computeEffectCanonicalInputHashV1({schemaVersion:1,canonicalInput})
→ 冻结信封 + inputHash
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-B.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/domain/prepare-effect-input.ts
packages/sdk/test/fixtures/item-10/prepare-effect-input.v1.json
packages/sdk/test/item-10/p0/prepare-effect-input.test.ts
```

禁止改 10-001 / 002-A 产品 / Host。fixture `FX-ITEM-10-006`。禁止占用 `FX-ITEM-10-001`～`005`。

## 5. Contract

### CTR-ITEM-10-028

**Surface：** `packages/sdk/src/agent/domain/prepare-effect-input.ts#compilePrepareEffectInputV1`。无 public export。

**输入 / 输出：** 9 键或 10 键闭集 → `{schemaVersion:1,sessionRef,operationRef,capability,implementationRef,effectClass,permissionSnapshotRef,idempotencyKey,inputHash,expiresAt?}` 或 `EFFECT_INVALID`。

**稳定错误：** `EFFECT_INVALID`（10-001 已命名）。

**Mock / 消费方：** focused `FX-ITEM-10-006`。002-A 回归。不要冻 10-003 整页。

**版本：** `1`。identity / request / persist / 10-003 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 tag。不读 snapshot hash。

## 7. 验收

`prepare-effect-input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-10-006",contractVersion:1,cases:[...]}`。至少：合法无 expiry 的 `inputHash` 与同 `canonicalInput` 调 002-A 相等；合法带 expiry；extra-key；`permissionSnapshotHash` 非法；`identityFingerprint` 非法。不把字面 digest 写进 fixture。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/prepare-effect-input.test.ts packages/sdk/test/item-10/p0/effect-input-hash.test.ts packages/sdk/test/item-10/p0/state-transitions.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要算 identity / 发明 snapshot digest / 吐 `policyRequestFingerprint` / 占用 `FX-ITEM-10-002` / 把 10-003 / 10-002 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。10-003 / 10-002 整页保持 blocked。
