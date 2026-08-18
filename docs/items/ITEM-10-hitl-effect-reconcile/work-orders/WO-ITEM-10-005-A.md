# WO-ITEM-10-005-A Pending/Effect safe snapshot get

> 本页是 ACT-ITEM-10-005 的 **005-A** 唯一开工入口。实现者只读本页、CTR-ITEM-10-042、已验收 10-001 `projectPendingSnapshotV1` / `projectEffectSnapshotV1`、[`004-D`](./WO-ITEM-10-004-D.md) `getPendingRecordV1`、[`004-G`](./WO-ITEM-10-004-G.md) `getEffectRecordV1`。这是一份可独立观察的组合切片：按 exact ref 读回 durable 行，再投影成 **不回显正文** 的 snapshot。**不得把 10-005 / 10-004 / 10-002 / 12-009 / 007 / 008 整页标 ready。** 不得 public facade，不得发明 digest / receipt / `respondedAt`，不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-005` 切片 `10-005-A` / `CTR-ITEM-10-042` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Application `getPendingSnapshotV1` + `getEffectSnapshotV1`。**不覆盖** public facade / reconcile / 10-005 整页 |
| 已完成前置 | 10-001 / 004-D / 004-G `done` |
| 直接后继 | 10-005 / 10-004 整页仍 blocked |
| 迁移分类 | `适配复用` 001 projector + 004 get；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 10-001 projector + 004-D/G get | **closed** |
| `02` public `respondPending` / receipt / Clock | **out of scope** |
| `03` identity / Grant / list / reconcile | **out of scope** |
| `04` 10-005 / 10-004 / 10-002 / 007 / 008 整页 | **out of scope** |

本页关闭 10-005 的 **durable 行可投影成安全 snapshot 半边**。不把 10-005 标 ready。

**最终验收：`ACCEPT`。** focused 5/5；004-C 回归 5/5；`ARCHITECTURE_VALID`。10-005 / 10-004 整页仍 blocked。

## 1. 功能与目标

004 get 交回内部 record（respond 后还带 `acceptedResponse`）。10-001 projector 已写死：不输出 text / selectedValue / adjust canonical input。本刀把二者接起来，让调用方按 exact ref 拿到可给 UI/event 用的 snapshot。

**Pending get 根闭集 3 键：** `store, runtimeOwner, pendingRef`

1. 闭集 decode
2. `getPendingRecordV1`；`PENDING_INVALID` / `PENDING_NOT_FOUND` 原样，投影 0
3. `projectPendingSnapshotV1(record)`；失败 `PENDING_INVALID`
4. 成功 `{ snapshot, pendingRef, storeRevision }`
5. snapshot 不得含 `acceptedResponse` / `text` / `selectedValue`

**Effect get 根闭集 3 键：** `store, runtimeOwner, effectRef`

1. `getEffectRecordV1`；`EFFECT_INVALID` / `EFFECT_NOT_FOUND` 原样
2. `projectEffectSnapshotV1(record)`；失败 `EFFECT_INVALID`
3. 成功 `{ snapshot, effectRef, storeRevision }`
4. snapshot 不增加 CTR-004 字段，不含 `terminal`

不读 Clock。不发明 digest。不写 store。无 `Date`。

### 1.1 非目标

public `HitlFacade`；`respondPending` receipt；reconcile；identity / Grant；list；改 10-001 / 004-D / 004-G 产品；10-005 整页。

## 2. 必要背景与系统边界

Contract：public snapshot/event 不回显正文。Application 只许 kernel / 同域 domain|application。不 import `policy/**`、`composition/`、`host/`、`model/domain`。

## 3. 架构位置与调用链

```text
getPendingSnapshotV1({store,runtimeOwner,pendingRef})
→ getPendingRecordV1
→ projectPendingSnapshotV1(record)
→ {snapshot,pendingRef,storeRevision}

getEffectSnapshotV1({store,runtimeOwner,effectRef})
→ getEffectRecordV1
→ projectEffectSnapshotV1(record)
→ {snapshot,effectRef,storeRevision}
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-005.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-005-A.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/application/get-pending-snapshot.ts
packages/sdk/src/agent/application/get-effect-snapshot.ts
packages/sdk/test/fixtures/item-10/get-hitl-snapshot.v1.json
packages/sdk/test/item-10/p0/get-hitl-snapshot.test.ts
```

禁止改 10-001 / 004-D / 004-G 产品。fixture `FX-ITEM-10-019`。禁止占用 `FX-ITEM-10-001`～`018`。

数字字面不得下划线。源码不得出现 `https://`、`host/`、`fetch(`、`new Date`。

## 5. Contract

### CTR-ITEM-10-042

**Surface：** `getPendingSnapshotV1` + `getEffectSnapshotV1`。无 public export。

**输入 / 输出：** 各三键 → `{snapshot, *Ref, storeRevision}`。

**稳定错误：** `PENDING_INVALID`、`PENDING_NOT_FOUND`、`EFFECT_INVALID`、`EFFECT_NOT_FOUND`。

**Mock / 消费方：** focused `FX-ITEM-10-019` + 004-C/A 回归。不要冻 10-005 整页。

**版本：** `1`。public facade / receipt / 10-005 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不读 Clock。跨 owner miss 跟 004 get。snapshot 与 record 不 alias。

## 7. 验收

至少：open Pending persist 后 snapshot 命中且无 text；extra-key 写 0；缺行 `NOT_FOUND`；respond 后 snapshot `state=resolved` 且不含 `acceptedResponse`/`text`；prepared Effect snapshot 命中。组合：004-C 或 004-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/get-hitl-snapshot.test.ts packages/sdk/test/item-10/p0/persist-pending.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 public facade / 发明 digest / 回显正文 / 把 10-005 / 10-004 / 10-002 / 12-009 / 007 / 008 整页标 ready 时停止。

## 9. 开工顺序

页首已 `ready / done`。10-005 / 10-004 整页保持 blocked。
