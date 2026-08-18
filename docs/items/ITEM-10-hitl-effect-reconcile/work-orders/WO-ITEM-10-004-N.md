# WO-ITEM-10-004-N keep-reconciliation persist

> 本页是 ACT-ITEM-10-004 的 **004-N** 唯一开工入口。实现者只读本页、CTR-ITEM-10-049、已验收 10-001 `keep-reconciliation`、[`004-I`](./WO-ITEM-10-004-I.md) 行、[`004-M`](./WO-ITEM-10-004-M.md) CAS 姿势。这是一份可独立观察的组合切片：对已落盘的 **reconciliation-required** Effect 提交 standalone `keep-reconciliation`，CAS 只推进信封 `lastCommand`，record revision/state 不变。**不得把 10-004 / 10-003 / 007 / 008 整页标 ready。** 不得 settle / pair / list，不得发明 digest，不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-004` 切片 `10-004-N` / `CTR-ITEM-10-049` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Application `persistEffectKeepReconciliationV1` + `getEffectRecordV1`。**不覆盖** settle / pair / list / 10-004 整页 |
| 已完成前置 | 10-001 / 004-I / 004-M `done` |
| 直接后继 | 10-004 整页仍 blocked |
| 迁移分类 | `适配复用` 10-001 keep-reconciliation + 004-I 行 + 004-G CAS；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 10-001 keep-reconciliation + 004-I 行 | **closed** |
| `02` Host receipt / settle | **out of scope** |
| `03` pair / list / identity | **out of scope** |
| `04` 10-004 / 10-003 / 007 / 008 整页 | **out of scope** |

本页关闭 10-004 的 **reconciliation-required 可 durable keep 半边**。10-001 该边是 no-change：`afterEffect` 与 before 同 revision。本刀只 CAS 信封 `lastCommand`。不把 10-004 标 ready。

**最终验收：`ACCEPT`。** focused 5/5；004-I 回归 5/5；`ARCHITECTURE_VALID`。10-004 整页仍 blocked。005-B 保持 `ready / ready`。

## 1. 功能与目标

10-001：`reconciliation-required` + standalone `keep-reconciliation` → 同 revision、同 state、无 `effectReceiptRef`。

**persist 根闭集 4 键：** `store, runtimeOwner, command, idempotencyKey`

**command 闭集：** `{kind:"keep-reconciliation", effectRef}`

禁止 `effectReceiptRef` / `settle-succeeded` / `reconcile-succeeded` / `inspect` / caller `record`。

1. 闭集 decode；非法 `EFFECT_INVALID`，写 0
2. `store.get(kind="effect-record", id=command.effectRef.id, codecId="effect-record-v1")`
3. 无行：`EFFECT_NOT_FOUND`
4. owner 不是 sameOwner：`EFFECT_INVALID`
5. 同 `idempotencyKey`：当前 `state=reconciliation-required` 且 record.ref 未变 → replay，写 0；否则 `IDEMPOTENCY_CONFLICT`
6. 异 key：当前 record 必须 `state=reconciliation-required`；否则 Domain `EFFECT_INVALID_TRANSITION`
7. `proposeEffectTransitionV1({record, command})`；只接受 after `reconciliation-required` 且 `afterEffect.ref.revision === before.revision`
8. CAS `expectedRevision=row.ref.revision`
9. 新信封写 **同一** `record` + 新 `lastCommand.idempotencyKey`；不写 `terminal`
10. CAS `REVISION_CONFLICT` 且非 replay → `EFFECT_STALE_REVISION`

**get：** 复用 `getEffectRecordV1`。exact ref 仍是 keep 前的 revision。

不读 Clock。不发明 digest。无 `Date`。不调 Host。CAS fingerprint 只走 `computeAtomicCommitFingerprint`。

### 1.1 非目标

settle / Host receipt；pair / list；改 10-001 / 004-I / 004-M 产品；10-004 整页。

## 2. 必要背景与系统边界

ITEM-10 application 只许 kernel / 同域 domain|application。不 import `policy/**`、`composition/`、`host/`、`model/domain`。

## 3. 架构位置与调用链

```text
persistEffectKeepReconciliationV1({store,runtimeOwner,command,idempotencyKey})
→ store.get kind=effect-record
→ proposeEffectTransitionV1 keep-reconciliation
→ store.commit 同 record、新 lastCommand
→ {record,effectRef,storeRevision}
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004-N.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/application/persist-effect-keep-reconciliation.ts
packages/sdk/test/fixtures/item-10/persist-effect-keep-reconciliation.v1.json
packages/sdk/test/item-10/p0/persist-effect-keep-reconciliation.test.ts
```

禁止改 10-001 / 004-I / 004-M 产品。fixture `FX-ITEM-10-026`。禁止占用 `FX-ITEM-10-001`～`025`。

数字字面不得下划线。源码不得出现 `https://`、`host/`、`fetch(`、`new Date`。

## 5. Contract

### CTR-ITEM-10-049

**Surface：** `persistEffectKeepReconciliationV1`。get 复用 `getEffectRecordV1`。无 public export。

**输入 / 输出：** persist 四键 → `{record,effectRef,storeRevision}`，`record.state=reconciliation-required`，revision 不变。

**稳定错误：** `EFFECT_INVALID`、`EFFECT_NOT_FOUND`、`EFFECT_INVALID_TRANSITION`、`EFFECT_STALE_REVISION`、`EFFECT_REVISION_EXHAUSTED`、`IDEMPOTENCY_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-10-026` + 004-I 回归。不要冻 10-004 整页。

**版本：** `1`。settle / pair / list / 10-004 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不读 Clock。非 reconciliation-required 换 key = `EFFECT_INVALID_TRANSITION`。record revision 不得 +1。

## 7. 验收

至少：reconciliation-required 合法 keep；extra-key 写 0；缺行 `EFFECT_NOT_FOUND`；同 key replay；prepared 行 `EFFECT_INVALID_TRANSITION`；get 仍命中同一 revision。组合：004-I 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/persist-effect-keep-reconciliation.test.ts packages/sdk/test/item-10/p0/persist-effect-reconcile.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 settle 进本刀 / pair / 发明 digest / 把 10-004 / 007 / 008 整页标 ready 时停止。

## 9. 开工顺序

页首已 `ready / done`。10-004 整页保持 blocked。005-B 保持 `ready / ready`。
