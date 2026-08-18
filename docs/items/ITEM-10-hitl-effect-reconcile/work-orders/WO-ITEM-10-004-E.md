# WO-ITEM-10-004-E 普通 Pending cancel/expire persist

> 本页是 ACT-ITEM-10-004 的 **004-E** 唯一开工入口。实现者只读本页、CTR-ITEM-10-039、已验收 10-001 `proposePendingTransitionV1`、[`004-D`](./WO-ITEM-10-004-D.md) 更新 CAS 姿势。这是一份可独立观察的组合切片：对已落盘的普通三种 kind Pending 提交 `cancel` 或 `expire`，CAS 更新为 `cancelled` / `expired`，并用已有 `getPendingRecordV1` 按 after-ref 读回。**不得把 10-004 / 10-003 / 007 / 008 / 03-012 整页标 ready。** 不得 approval cancel/expire，不得读 Clock，不得发明 digest / receipt，不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-004` 切片 `10-004-E` / `CTR-ITEM-10-039` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Application `persistOrdinaryPendingTerminalV1`。复用 `getPendingRecordV1`。**不覆盖** approval pair / list / 10-004 整页 |
| 已完成前置 | 10-001 / 004-D `done` |
| 直接后继 | 10-004 / 10-003 整页仍 blocked |
| 迁移分类 | `适配复用` 10-001 cancel/expire + 004-D CAS；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 10-001 普通 cancel/expire + 004-D CAS | **closed** |
| `02` effect_approval pair / Grant / Clock | **out of scope** |
| `03` list / respond / adjust | **out of scope** |
| `04` 10-004 / 10-003 / 007 / 008 / 03-012 整页 | **out of scope** |

本页关闭 10-004 的 **普通 cancel/expire 可 durable 半边**。不把 10-004 标 ready。

**最终验收：`ACCEPT`。** focused 5/5；004-D 回归 6/6；`ARCHITECTURE_VALID`。10-004 / 10-003 整页仍 blocked。

## 1. 功能与目标

10-001：普通 Pending 的 cancel → `cancelled`，expire → `expired`，禁止 `boundEffect`，after-record 不带 reasonCode。同 key 不同 reasonCode 的 after-record 相同，因此信封必须落下可选 `terminal`，否则会假回放。expire 是 Application 已断言的 fact，本刀 **不读 Clock**。

**persist 根闭集 4 键：** `store, runtimeOwner, command, idempotencyKey`

**command 闭集：** `{kind:"cancel", pendingRef, reasonCode?}` | `{kind:"expire", pendingRef}`

禁止 `respond` / `approvalFacts` / `boundEffect` / caller `record` / expire+reasonCode。

1. 闭集 decode；非法 `PENDING_INVALID`，写 0
2. `store.get(kind="pending-record", id=command.pendingRef.id, codecId="pending-record-v1")`
3. 无行：`PENDING_NOT_FOUND`
4. owner 不是 sameOwner：`PENDING_INVALID`
5. 同 `idempotencyKey`：已有 `terminal` 且与本次 command 相等且 state 为 `cancelled`/`expired` → replay，写 0；否则 `IDEMPOTENCY_CONFLICT`
6. 异 key：`proposePendingTransitionV1({record: stored.record, command})`，**不传** `boundEffect`
7. 只接受 `pending-transition` 且 after 为 `cancelled`/`expired` 且无 `effectMutation` / `acceptedResponse`；Domain 码原样返回
8. CAS `expectedRevision=row.ref.revision`
9. 新信封写 `record=afterPending` + `terminal` + 新 `lastCommand.idempotencyKey`；不写 `acceptedResponse`
10. CAS `REVISION_CONFLICT` 且非 replay → `PENDING_STALE_REVISION`

**envelope：** 004-C/D 键保持可解码。本刀只增加可选 `terminal`：`{kind:"cancel", reasonCode?}` | `{kind:"expire"}`。codecId 仍是 `pending-record-v1`。

get 复用 004-D `getPendingRecordV1`；after-ref 命中，before-ref `NOT_FOUND`。get 可原样回传 optional `terminal`，不改变 004-D respond 行。

不发明 digest。不读 Clock。无 `Date`。CAS fingerprint 只走 `computeAtomicCommitFingerprint`。

### 1.1 非目标

`effect_approval` cancel/expire；respond / adjust；identity / Grant；list；public facade；改 10-001 / `persistOrdinaryPendingRespondV1` 写路径；10-004 整页。

## 2. 必要背景与系统边界

普通 cancel/expiry 只改变 Pending。approval pair 需要 `awaiting-approval` Effect，004-A 只存 prepared。ITEM-10 application 只许 kernel / 同域 domain|application。不 import `policy/**`、`composition/`、`host/`、`model/domain`。

## 3. 架构位置与调用链

```text
persistOrdinaryPendingTerminalV1({store,runtimeOwner,command,idempotencyKey})
→ store.get kind=pending-record
→ 同 key：比 terminal
→ 异 key：proposePendingTransitionV1({record,command})
→ store.commit expectedRevision=row.ref.revision
→ {record,pendingRef,storeRevision,terminal}

getPendingRecordV1({store,runtimeOwner,pendingRef})
→ 已验收 004-D get
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004-E.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/application/persist-pending.ts
packages/sdk/src/agent/application/persist-pending-terminal.ts
packages/sdk/src/agent/application/get-pending.ts
packages/sdk/test/fixtures/item-10/persist-pending-terminal.v1.json
packages/sdk/test/item-10/p0/persist-pending-terminal.test.ts
```

`persist-pending.ts` **只许** 增加可选 `terminal` 解码。`get-pending.ts` **只许** 把 optional `terminal` 回传；禁止改 `getOpenPendingV1` 与 respond 行语义。禁止改 10-001 / 004-D persist 写路径。fixture `FX-ITEM-10-016`。禁止占用 `FX-ITEM-10-001`～`015`。

数字字面不得下划线。源码不得出现 `https://`、`host/`、`fetch(`、`new Date`。

## 5. Contract

### CTR-ITEM-10-039

**Surface：** `persistOrdinaryPendingTerminalV1`。get 复用 `getPendingRecordV1`。无 public export。

**输入 / 输出：** persist 四键 → `{record,pendingRef,storeRevision,terminal}`。

**稳定错误：** `PENDING_INVALID`、`PENDING_NOT_FOUND`、`PENDING_NOT_OPEN`、`PENDING_STALE_REVISION`、`PENDING_REVISION_EXHAUSTED`、`PENDING_EFFECT_MISMATCH`、`IDEMPOTENCY_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-10-016` + 004-D 回归。不要冻 10-004 整页。

**版本：** `1`。approval pair / Clock / list / 10-004 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不读 Clock。跨 owner miss = `PENDING_NOT_FOUND`。同 key 异 reasonCode / 异 kind = `IDEMPOTENCY_CONFLICT`。已 terminal 再换 key = `PENDING_NOT_OPEN`。

## 7. 验收

至少：合法 cancel；extra-key 写 0；缺行 `PENDING_NOT_FOUND`；同 key replay；同 key 异 reasonCode conflict；expire 一条；after-ref get 命中。组合：004-D 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/persist-pending-terminal.test.ts packages/sdk/test/item-10/p0/persist-pending-respond.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 approval pair / 读 Clock / 发明 digest / 把 10-004 / 10-003 / 007 / 008 / 03-012 整页标 ready 时停止。

## 9. 开工顺序

页首已 `ready / done`。10-004 / 10-003 整页保持 blocked。
