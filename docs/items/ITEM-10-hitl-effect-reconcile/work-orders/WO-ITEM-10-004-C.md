# WO-ITEM-10-004-C open Pending persist + get

> 本页是 ACT-ITEM-10-004 的 **004-C** 唯一开工入口。实现者只读本页、CTR-ITEM-10-037、已验收 10-001 `decodePendingRecordV1`、[`004-A`](./WO-ITEM-10-004-A.md) persist/get 姿势。这是一份可独立观察的组合切片：把 decode 合法的 `state=open` Pending 第一次写入 AtomicStore，并按 exact ref 读回。**不得把 10-004 / 10-003 / 007 / 008 / 03-012 整页标 ready。** 不得 respond / adjust / expiry persist，不得发明 digest，不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-004` 切片 `10-004-C` / `CTR-ITEM-10-037` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Application `persistOpenPendingV1` + `getOpenPendingV1`。**不覆盖** respond / list / 10-004 整页 |
| 已完成前置 | 10-001 / 004-A `done` |
| 直接后继 | 10-004 / 10-003 整页仍 blocked |
| 迁移分类 | `适配复用` 10-001 decode + 004-A persist；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 10-001 Pending decode + 004-A 姿势 | **closed** |
| `02` respond / adjust / identity / Grant | **out of scope** |
| `03` list / cursor | **out of scope** |
| `04` 10-004 / 10-003 / 007 / 008 / 03-012 整页 | **out of scope** |

本页关闭 10-004 的 **open Pending 可 durable + exact-ref get 半边**。不把 10-004 标 ready。

**最终验收：`ACCEPT`。** focused 5/5；004-A 回归 4/4；`ARCHITECTURE_VALID`。10-004 / 10-003 整页仍 blocked。

## 1. 功能与目标

10-003 要把 Effect/**Pending** 提交成 durable。004-A 已写 Effect。本刀只做 **open Pending 第一次写入** 和读回。

**persist 根闭集 4 键：** `store, runtimeOwner, record, idempotencyKey`

1. `decodePendingRecordV1(record)`；失败 `PENDING_INVALID`，写 0
2. 必须 `state=open` 且 `ref.revision=1`；否则 `PENDING_INVALID`
3. `kind=effect_approval`：必须有 `effectRef`，且 `getPreparedEffectV1` 命中；否则 `PENDING_INVALID` / `EFFECT_NOT_FOUND`
4. 其他 kind：禁止带 `effectRef`
5. `store.get(kind="pending-record", id=ref.id, codecId="pending-record-v1")`
6. 无行：CAS `expectedRevision=0`
7. 有行：同 key 且 record 相等 → replay；同 key 异 record → `IDEMPOTENCY_CONFLICT`；异 key → `PENDING_ALREADY_EXISTS`
8. CAS `REVISION_CONFLICT` 且非 replay → `PENDING_STALE_REVISION`

**envelope 闭集：** `schemaVersion, owner, pendingId, record, lastCommand:{idempotencyKey}`

**get 根闭集 3 键：** `store, runtimeOwner, pendingRef`

- `pendingRef.revision` 必须为 `1`
- 无行 / id 或 revision 对不上：`PENDING_NOT_FOUND`。禁止 silent latest
- owner 不是 sameOwner：`PENDING_INVALID`
- 成功 `{ record, pendingRef, storeRevision }`

不 respond。不 list。不发明 digest。CAS fingerprint 只走 `computeAtomicCommitFingerprint`。无 `Date`。

### 1.1 非目标

respond / cancel / expiry persist；adjust；identity；list；改 10-001 / 004-A 产品；10-004 整页。

## 2. 必要背景与系统边界

ITEM-10 application 只许 kernel / 同域 domain。不 import `policy/**`、`composition/`、`host/`、`model/domain`。`expiresAt` 原样绑定 10-001 已校验 UTC 字面。

## 3. 架构位置与调用链

```text
persistOpenPendingV1({store,runtimeOwner,record,idempotencyKey})
→ decodePendingRecordV1
→ 可选 getPreparedEffectV1
→ store.commit kind=pending-record
→ {record, pendingRef, storeRevision}

getOpenPendingV1({store,runtimeOwner,pendingRef})
→ store.get
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004-C.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/application/persist-pending.ts
packages/sdk/src/agent/application/get-pending.ts
packages/sdk/test/fixtures/item-10/persist-pending.v1.json
packages/sdk/test/item-10/p0/persist-pending.test.ts
```

禁止改 10-001 / 004-A 产品。fixture `FX-ITEM-10-014`。禁止占用 `FX-ITEM-10-001`～`013`。

数字字面不得下划线。源码不得出现 `https://`、`host/`、`fetch(`、`new Date`。

## 5. Contract

### CTR-ITEM-10-037

**Surface：** `persistOpenPendingV1` + `getOpenPendingV1`。无 public export。

**输入 / 输出：** persist 四键 → `{record,pendingRef,storeRevision}`；get 三键 → 同行。

**稳定错误：** `PENDING_INVALID`、`PENDING_NOT_FOUND`、`PENDING_ALREADY_EXISTS`、`IDEMPOTENCY_CONFLICT`、`PENDING_STALE_REVISION`、`EFFECT_NOT_FOUND`。

**Mock / 消费方：** focused `FX-ITEM-10-014` + 004-A 回归。不要冻 10-004 整页。

**版本：** `1`。respond persist / list / 10-004 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不读 Clock。跨 owner miss = `PENDING_NOT_FOUND`。

## 7. 验收

至少：合法 text persist；extra-key；缺 004-A 的 effect_approval `EFFECT_NOT_FOUND`；同 key replay；get 命中；get 缺行 `PENDING_NOT_FOUND`。组合：004-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/persist-pending.test.ts packages/sdk/test/item-10/p0/persist-effect.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 respond persist / 发明 digest / 把 10-004 / 10-003 / 007 / 008 / 03-012 整页标 ready 时停止。

## 9. 开工顺序

页首已 `ready / done`。10-004 / 10-003 整页保持 blocked。
