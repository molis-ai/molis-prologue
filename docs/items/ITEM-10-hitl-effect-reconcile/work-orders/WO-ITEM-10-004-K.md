# WO-ITEM-10-004-K begin-dispatch persist

> 本页是 ACT-ITEM-10-004 的 **004-K** 唯一开工入口。实现者只读本页、CTR-ITEM-10-046、已验收 10-001 `proposeEffectTransitionV1`、[`004-J`](./WO-ITEM-10-004-J.md) authorize persist、[`004-G`](./WO-ITEM-10-004-G.md) CAS、[`004-H`](./WO-ITEM-10-004-H.md) class=`reconcile`。这是一份可独立观察的组合切片：对已落盘的 **authorized** Effect 提交 standalone `begin-dispatch`，CAS 更新为 `dispatching`，并按 after-ref 读回。**不得把 10-004 / 10-003 / 007 / 008 / 03-012 整页标 ready。** 不得 inspect Host fence，不得 settle / pair / list，不得发明 digest，不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-004` 切片 `10-004-K` / `CTR-ITEM-10-046` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Application `persistEffectBeginDispatchV1` + `getEffectRecordV1`。**不覆盖** Host fence inspect / settle / list / 10-004 整页 |
| 已完成前置 | 10-001 / 004-A / 004-J / 004-G / 004-H `done` |
| 直接后继 | 10-004 / 10-003 整页仍 blocked |
| 迁移分类 | `适配复用` 10-001 begin-dispatch + 004-J 行 + 004-G CAS；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 10-001 begin-dispatch + 004-J authorized 行 | **closed** |
| `02` Host fence inspect / mint / assert_active | **out of scope** |
| `03` settle / Host execute / pair / list | **out of scope** |
| `04` 10-004 / 10-003 / 007 / 008 / 03-012 整页 | **out of scope** |

本页关闭 10-004 的 **authorized 可 durable begin-dispatch 半边**。`fenceRef` 是 citation，与 004-J `policyReceiptRef` 同构。重启后 004-H class=`reconcile`。不 inspect Host，不另建 fence ledger。不把 10-004 标 ready。

**最终验收：`ACCEPT`。** focused 5/5；004-A 回归 4/4；004-J 回归 5/5；`ARCHITECTURE_VALID`。10-004 / 10-003 整页仍 blocked。

## 1. 功能与目标

10-001：`authorized` + standalone `begin-dispatch(fenceRef)` → `dispatching`，保留 authorization，写入 `fenceRef`。

**persist 根闭集 4 键：** `store, runtimeOwner, command, idempotencyKey`

**command 闭集：** `{kind:"begin-dispatch", effectRef, fenceRef}`

禁止 `inspect` / `liveAuthority` / `grantRef` / `effectReceiptRef` / `settle` / caller `record`。

1. 闭集 decode；非法 `EFFECT_INVALID`，写 0
2. `store.get(kind="effect-record", id=command.effectRef.id, codecId="effect-record-v1")`
3. 无行：`EFFECT_NOT_FOUND`
4. owner 不是 sameOwner：`EFFECT_INVALID`
5. 同 `idempotencyKey`：`state=dispatching` 且 `fenceRef` 与 command 同 id/revision → replay，写 0；否则 `IDEMPOTENCY_CONFLICT`
6. 异 key：当前 record 必须 `state=authorized`；否则 Domain `EFFECT_INVALID_TRANSITION`
7. `proposeEffectTransitionV1({record, command})`（standalone）
8. 只接受 after `dispatching`；Domain 码原样返回
9. CAS `expectedRevision=row.ref.revision`
10. 新信封写 `record=afterEffect` + 新 `lastCommand.idempotencyKey`；**不**写 `terminal`
11. CAS `REVISION_CONFLICT` 且非 replay → `EFFECT_STALE_REVISION`

**get：** 复用 `getEffectRecordV1`。after-ref 命中 `dispatching`。before-ref revision 对不上 → `EFFECT_NOT_FOUND`。

不读 Clock。不发明 digest。无 `Date`。不调 Host。CAS fingerprint 只走 `computeAtomicCommitFingerprint`。

### 1.1 非目标

Host fence issue/inspect/assert；settle / Host execute；pair / Grant；list；改 10-001 / 004-J / 004-I / 004-H 产品；10-004 整页。

## 2. 必要背景与系统边界

ITEM-10 application 只许 kernel / 同域 domain|application。不 import `policy/**`、`composition/`、`host/`、`model/domain`。

## 3. 架构位置与调用链

```text
persistEffectBeginDispatchV1({store,runtimeOwner,command,idempotencyKey})
→ store.get kind=effect-record
→ 同 key：比 fenceRef
→ 异 key：proposeEffectTransitionV1 begin-dispatch
→ store.commit expectedRevision=row.ref.revision
→ {record,effectRef,storeRevision}
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004-K.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/application/persist-effect-begin-dispatch.ts
packages/sdk/test/fixtures/item-10/persist-effect-begin-dispatch.v1.json
packages/sdk/test/item-10/p0/persist-effect-begin-dispatch.test.ts
```

禁止改 10-001 / 004-A / 004-J / 004-I / 004-H 产品。fixture `FX-ITEM-10-023`。禁止占用 `FX-ITEM-10-001`～`022`。

数字字面不得下划线。源码不得出现 `https://`、`host/`、`fetch(`、`new Date`。

## 5. Contract

### CTR-ITEM-10-046

**Surface：** `persistEffectBeginDispatchV1`。get 复用 `getEffectRecordV1`。无 public export。

**输入 / 输出：** persist 四键 → `{record,effectRef,storeRevision}`，`record.state=dispatching`。

**稳定错误：** `EFFECT_INVALID`、`EFFECT_NOT_FOUND`、`EFFECT_INVALID_TRANSITION`、`EFFECT_STALE_REVISION`、`EFFECT_REVISION_EXHAUSTED`、`IDEMPOTENCY_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-10-023` + 004-A / 004-J 回归。不要冻 10-004 整页。

**版本：** `1`。Host fence inspect / settle / pair / list / 10-004 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不读 Clock。跨 owner miss = `EFFECT_NOT_FOUND`。非 authorized 换 key = `EFFECT_INVALID_TRANSITION`。同 key 异 `fenceRef` = `IDEMPOTENCY_CONFLICT`。004-H 对 after 行给出 `reconcile`。

## 7. 验收

至少：authorized 合法 begin-dispatch；extra-key 写 0；缺行 `EFFECT_NOT_FOUND`；同 key replay；同 key 异 fence conflict；after-ref get 命中 `dispatching`。组合：004-A 回归仍绿。004-H after 行 `reconcile`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/persist-effect-begin-dispatch.test.ts packages/sdk/test/item-10/p0/persist-effect.test.ts packages/sdk/test/item-10/p0/persist-effect-authorize.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 Host fence inspect / settle / pair / 发明 digest / 把 10-004 / 10-003 / 007 / 008 / 03-012 整页标 ready 时停止。

## 9. 开工顺序

页首已 `ready / done`。10-004 / 10-003 整页保持 blocked。
