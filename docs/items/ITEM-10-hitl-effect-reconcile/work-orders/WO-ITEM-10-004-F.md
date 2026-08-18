# WO-ITEM-10-004-F Pending session/operation 索引 persist + get

> 本页是 ACT-ITEM-10-004 的 **004-F** 唯一开工入口。实现者只读本页、CTR-ITEM-10-040、已验收 [`004-B`](./WO-ITEM-10-004-B.md) 索引姿势、[`004-C`](./WO-ITEM-10-004-C.md) / [`004-D`](./WO-ITEM-10-004-D.md) Pending 行。这是一份可独立观察的组合切片：确认 Pending 行存在后，把该行已有 `sessionRef` / `operationRef` 写成独立索引，并按 exact pending id 读回。**不得把 10-004 / 10-003 / 007 / 008 / 03-012 整页标 ready。** 不得 list、不得编解码 cursor、不得发明 digest、不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-004` 切片 `10-004-F` / `CTR-ITEM-10-040` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Application `persistPendingSessionIndexV1` + `getPendingSessionIndexV1`。**不覆盖** list / 10-004 整页 |
| 已完成前置 | 004-C / 004-D `done` |
| 直接后继 | 10-004 / 10-003 整页仍 blocked |
| 迁移分类 | `适配复用` 004-B 索引姿势 + 004-C/D 行；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-C/D persist/get | **closed** |
| `02` list / cursor / session 窗口过滤 | **out of scope** |
| `03` identity / Grant / adjust | **out of scope** |
| `04` 10-004 / 10-003 / 007 / 008 / 03-012 整页 | **out of scope** |

本页关闭 10-004 的 **Pending session/operation 索引可 durable + exact-ref get 半边**。不把 10-004 标 ready。

**最终验收：`ACCEPT`。** focused 5/5；004-C 回归 5/5；`ARCHITECTURE_VALID`。10-004 / 10-003 整页仍 blocked。

## 1. 功能与目标

004-C/D envelope 没有独立索引 kind。本刀在已有 `pending-record` 旁写一行 `kind="pending-session-index"`，refs **只从 Pending 行拷贝**，调用方不能另绑 session。

**persist 根闭集 4 键：** `store, runtimeOwner, pendingRef, idempotencyKey`

1. 闭集 decode
2. `getPendingRecordV1`；失败原样 `PENDING_INVALID` / `PENDING_NOT_FOUND`，写 0。`pendingRef` 必须 exact 命中当前 `record.ref`（open 为 1，respond/cancel 后为 after revision）
3. 从 `record.sessionRef` / `record.operationRef` 拷贝
4. `store.get(kind="pending-session-index", id=pendingRef.id, codecId="pending-session-index-v1")`
5. 无索引行：CAS `expectedRevision=0`
6. 有行：同 key 且 refs 相等 → replay，写 0；同 key 异 refs → `IDEMPOTENCY_CONFLICT`；异 key → `PENDING_ALREADY_EXISTS`
7. CAS `REVISION_CONFLICT` 且非 replay → `PENDING_STALE_REVISION`

**envelope 闭集：** `schemaVersion, owner, pendingId, sessionRef, operationRef, lastCommand:{idempotencyKey}`

**get 根闭集 3 键：** `store, runtimeOwner, pendingRef`

- 按 `pendingRef.id` 取索引行。无行 / id 对不上：`PENDING_NOT_FOUND`。禁止 silent latest
- owner 不是 sameOwner：`PENDING_INVALID`
- 成功 `{ pendingRef, sessionRef, operationRef, storeRevision }`
- get 不要求 `pendingRef.revision === record.revision`；索引按 id 绑 session/operation，不存 Pending revision

不改 `pending-record` codec。不 list。不发明 digest。CAS fingerprint 只走 `computeAtomicCommitFingerprint`。

### 1.1 非目标

list / cursor / 按 session 过滤；identity / Grant / adjust；改 004-C/D 产品；10-004 / 10-003 整页。

## 2. 必要背景与系统边界

004-C 行带 `sessionRef` / `operationRef`。004-B 已对 Effect 做同构索引。本刀只做 Pending 侧独立索引行，供未来 list 消费。ITEM-10 application 只许 kernel / 同域 domain|application。不 import `policy/**`、`composition/`、`host/`、`model/domain`。

## 3. 架构位置与调用链

```text
persistPendingSessionIndexV1({store,runtimeOwner,pendingRef,idempotencyKey})
→ getPendingRecordV1
→ store.get kind=pending-session-index
→ store.commit
→ {pendingRef,sessionRef,operationRef,storeRevision}

getPendingSessionIndexV1({store,runtimeOwner,pendingRef})
→ store.get index
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004-F.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/application/persist-pending-session-index.ts
packages/sdk/src/agent/application/get-pending-session-index.ts
packages/sdk/test/fixtures/item-10/persist-pending-session-index.v1.json
packages/sdk/test/item-10/p0/persist-pending-session-index.test.ts
```

禁止改 004-C/D 产品。fixture `FX-ITEM-10-017`。禁止占用 `FX-ITEM-10-001`～`016`。

数字字面不得下划线。无 `Date`。源码不得出现 `https://`、`host/`、`fetch(`。

## 5. Contract

### CTR-ITEM-10-040

**Surface：** `persistPendingSessionIndexV1` + `getPendingSessionIndexV1`。无 public export。

**输入 / 输出：** persist 四键 → `{pendingRef,sessionRef,operationRef,storeRevision}`；get 三键 → 同行。

**稳定错误：** `PENDING_INVALID`、`PENDING_NOT_FOUND`、`PENDING_ALREADY_EXISTS`、`IDEMPOTENCY_CONFLICT`、`PENDING_STALE_REVISION`。

**Mock / 消费方：** focused `FX-ITEM-10-017` + 004-C 回归。不要冻 10-004 整页，不要冻 list。

**版本：** `1`。list / 换绑 session / 10-004 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。只写一行索引。无 `Date`。跨 owner 缺 Pending 行 = `PENDING_NOT_FOUND`。

## 7. 验收

至少：004-C persist 后索引落盘；缺 Pending 行 `PENDING_NOT_FOUND`；extra-key 写 0；同 key replay；get 命中；get 缺行 `PENDING_NOT_FOUND`。组合：004-C 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/persist-pending-session-index.test.ts packages/sdk/test/item-10/p0/persist-pending.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 list / 发明 digest / 把 10-004 / 10-003 / 007 / 008 / 03-012 整页标 ready 时停止。

## 9. 开工顺序

页首已 `ready / done`。10-004 / 10-003 整页保持 blocked。
