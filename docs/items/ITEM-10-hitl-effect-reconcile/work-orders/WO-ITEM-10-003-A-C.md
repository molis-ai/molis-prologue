# WO-ITEM-10-003-A-C inspect/revoke 信封 + Domain revoke

> 本页是 ACT-ITEM-10-003-A 的 **A-C** 唯一开工入口。实现者只读本页、CTR-ITEM-10-031、已验收 [`WO-ITEM-10-003-A-A`](./WO-ITEM-10-003-A-A.md)、12-008 inspect/revoke 键形。这是一份可独立观察的组合切片：闭集 inspect/revoke 信封 + 对已给 snapshot 做 revoke 转移，再用 A-A `assert_active` 证明 `FENCE_REVOKED`。**不得把 10-003-A / 10-003-A-B / 12-005 / 03-012 / 07-009 整页标 ready。** 不得 mint、不得写 Host 表、不得改 31/10、不得发明 digest、不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-003` 切片 `10-003-A-C` / `CTR-ITEM-10-031` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `compileInspectDispatchFenceInputV1` / `compileRevokeDispatchFenceInputV1` / `revokeDispatchFenceSnapshotV1`。**不覆盖** Host mint / Port / `FENCE_NOT_FOUND` |
| 已完成前置 | `WO-ITEM-10-003-A-A` `done` |
| 直接后继 | 003-A-B Host 表 / 003-A / 12-005 仍 blocked |
| 迁移分类 | `适配复用` 003-A-A snapshot + 12-008 inspect/revoke 键形；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 003-A-A snapshot + 12-008 inspect/revoke 键 | **closed** |
| `02` Host mint / NOT_FOUND / AUTHORITY / 幂等 map | **out of scope** |
| `03` 003-A / 003-A-B / 12-005 / 03-012 / 07-009 整页 | **out of scope** |

本页关闭 003-A 的 **inspect/revoke 信封 + Domain revoke 转移半边**。Host 表仍开。不关 `BLOCK-12-005-04`。

**最终验收：`ACCEPT`。** focused 9/9；A-A 回归 8/8；10-001 回归 263/263；`ARCHITECTURE_VALID`。003-A / 003-A-B 仍 `incomplete/blocked`。

## 1. 功能与目标

A-A 已能比较 active snapshot。本刀补 JS 侧 inspect/revoke 输入，以及「把已给 active 行推成 revoked」的纯转移。不查 Host 表。

### 1.1 `compileInspectDispatchFenceInputV1`

根闭集 2 键：`schemaVersion, ref`

- `schemaVersion=1`
- `ref`：`validateExactRef(..., "dispatch-fence")` 且 `revision=1`
- extra-key / 禁止键（同 A-A）：`FENCE_INPUT_INVALID`

合法交出冻结 `{schemaVersion:1,ref}`。

### 1.2 `compileRevokeDispatchFenceInputV1`

根闭集 3 键：`schemaVersion, ref, idempotencyKey`

- `ref` 规则同 inspect
- `idempotencyKey`：ITEM-13 Host safe-ASCII，UTF-8 `1..256`
- extra-key / 禁止键：`FENCE_INPUT_INVALID`

合法交出冻结 `{schemaVersion:1,ref,idempotencyKey}`。

### 1.3 `revokeDispatchFenceSnapshotV1`

根闭集 4 键：`schemaVersion, snapshot, ref, idempotencyKey`

- 先走 1.2 规则校验 `ref` / key
- `snapshot` 必须是 A-A 七键合法 snapshot
- `ref` 与 `snapshot.ref` 必须 exact 相等，否则 `FENCE_MISMATCH`
- `status=active`：交出同一七键、`status=revoked` 的冻结 snapshot
- `status=revoked`：原样回放同一 snapshot（不是错误）
- 畸形 / 禁止键：`FENCE_INPUT_INVALID`

组合：revoke 成功后，对结果调 A-A `assertDispatchFenceActiveV1` 必须是 `FENCE_REVOKED`。

不 persist。无 `Date`。数字字面不得下划线。源码不得出现 `https://`、`host/`、`fetch(`、`prologue-effect-identity-v1`、`prologue-effect-request-v1`。不得改 A-A 比较公式。

### 1.4 非目标

Host 表 / mint / `FENCE_NOT_FOUND` / AUTHORITY / 幂等 map；改 003-A-A 产品；关 `BLOCK-12-005-04`；占用 `FX-ITEM-10-008`。

## 2. 必要背景与系统边界

ITEM-10 独占 `agent/**` 与 `test/item-10/**`。Domain 只许 kernel 或同域 domain。必须调用已验收 A-A assert 做组合验收，不得改它。

## 3. 架构位置与调用链

```text
compileInspectDispatchFenceInputV1({schemaVersion,ref})
→ 冻结 inspect 信封

compileRevokeDispatchFenceInputV1({schemaVersion,ref,idempotencyKey})
→ 冻结 revoke 信封

revokeDispatchFenceSnapshotV1({snapshot,ref,idempotencyKey})
→ revoked snapshot
→ assertDispatchFenceActiveV1 → FENCE_REVOKED
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A-C.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/domain/dispatch-fence-revoke.ts
packages/sdk/test/fixtures/item-10/dispatch-fence-revoke.v1.json
packages/sdk/test/item-10/p0/dispatch-fence-revoke.test.ts
```

禁止改 003-A-A / 10-001 产品 / Host / ACL / `003-A-B.md`。fixture `FX-ITEM-10-009`。禁止占用 `FX-ITEM-10-001`～`008`。

## 5. Contract

### CTR-ITEM-10-031

**Surface：** `packages/sdk/src/agent/domain/dispatch-fence-revoke.ts` 三个函数。无 public export。

**稳定错误：** `FENCE_INPUT_INVALID`、`FENCE_MISMATCH`。已 revoked 回放不是错误。本刀不发 `FENCE_NOT_FOUND`。

**Mock / 消费方：** focused `FX-ITEM-10-009`。A-A 回归。不要冻 003-A / 003-A-B。

**版本：** `1`。Host 表 / 003-A 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 digest。

## 7. 验收

`dispatch-fence-revoke.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-10-009",contractVersion:1,cases:[...]}`。至少：合法 inspect；inspect extra-key；合法 revoke 信封；active→revoked 后 A-A assert=`FENCE_REVOKED`；已 revoked 回放。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/dispatch-fence-revoke.test.ts packages/sdk/test/item-10/p0/dispatch-fence-intent.test.ts packages/sdk/test/item-10/p0/state-transitions.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 Host mint / 改 003-A-A 比较 / 把 003-A / 12-005 / 03-012 / 07-009 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。003-A / 003-A-B / 12-005 整页保持 blocked。
