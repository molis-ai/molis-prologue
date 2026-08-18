# WO-ITEM-10-004-D 普通 Pending respond persist + get

> 本页是 ACT-ITEM-10-004 的 **004-D** 唯一开工入口。实现者只读本页、CTR-ITEM-10-038、已验收 10-001 `proposePendingTransitionV1`、[`004-C`](./WO-ITEM-10-004-C.md) persist/get 姿势。这是一份可独立观察的组合切片：对已落盘的 `text` / `single_choice` / `confirmation` open Pending 提交一次 `respond`，CAS 更新为 `resolved`，并按 after-ref 读回。**不得把 10-004 / 10-003 / 007 / 008 / 03-012 整页标 ready。** 不得做 `effect_approval` / adjust / cancel / expiry persist，不得发明 digest / receipt / `respondedAt`，不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-004` 切片 `10-004-D` / `CTR-ITEM-10-038` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Application `persistOrdinaryPendingRespondV1` + `getPendingRecordV1`。**不覆盖** approval respond / list / 10-004 整页 |
| 已完成前置 | 10-001 / 004-C `done` |
| 直接后继 | 10-004 / 10-003 整页仍 blocked |
| 迁移分类 | `适配复用` 10-001 reducer + 004-C envelope；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 10-001 普通 respond + 004-C 行 | **closed** |
| `02` effect_approval respond / Grant / adjust | **out of scope** |
| `03` cancel / expiry / Clock / list | **out of scope** |
| `04` 10-004 / 10-003 / 007 / 008 / 03-012 整页 | **out of scope** |

本页关闭 10-004 的 **普通三种 kind respond 可 durable + exact after-ref get 半边**。不把 10-004 标 ready。

**最终验收：`ACCEPT`。** focused 6/6；004-C 回归 5/5；`ARCHITECTURE_VALID`。10-004 / 10-003 整页仍 blocked。

## 1. 功能与目标

004-C 只写入 `state=open`。10-001 对普通三种 kind 的 `respond` 只改 Pending → `resolved`（revision +1），禁止 `boundEffect`。本刀把该 proposal 第一次写入同一 `pending-record` 行。

`afterPending` 不携带正文。不同 text / option / confirmed 会得到相同 after-record。因此 **必须** 在信封上落下 `acceptedResponse`，否则同 key 异正文会假回放。这不是 public snapshot 回显，也不是 `PendingResponseReceipt`。

**persist 根闭集 4 键：** `store, runtimeOwner, command, idempotencyKey`

**command 闭集：** `{kind:"respond", pendingRef, response}`

**response 闭集：** `{kind:"text",text}` | `{kind:"single_choice",optionId}` | `{kind:"confirmation",confirmed:boolean}`

禁止 `approvalFacts` / `allow` / `adjust` / `deny` / `later` / `cancel` / `expire` / `boundEffect` / caller `record`。

1. 闭集 decode command；非法 `PENDING_INVALID`，写 0
2. `store.get(kind="pending-record", id=command.pendingRef.id, codecId="pending-record-v1")`
3. 无行：`PENDING_NOT_FOUND`
4. owner 不是 sameOwner：`PENDING_INVALID`
5. 同 `idempotencyKey`：已有 `acceptedResponse` 且与本次 ordinary 答案相等且 `state=resolved` → replay，写 0；否则 `IDEMPOTENCY_CONFLICT`
6. 异 key：`proposePendingTransitionV1({record: stored.record, command})`，**不传** `boundEffect`
7. 只接受 `proposalKind="pending-transition"` 且 `afterPending.state="resolved"` 且无 `effectMutation` 且 `acceptedResponse` 为普通三种；否则把 Domain 码原样返回，或无法归类时 `PENDING_INVALID`
8. CAS `expectedRevision=row.ref.revision`（store revision，不是静默 latest）
9. 新信封写 `record=afterPending` + `acceptedResponse` + 新 `lastCommand.idempotencyKey`
10. CAS `REVISION_CONFLICT` 且非 replay → `PENDING_STALE_REVISION`

**envelope：** 004-C 五键保持可解码。本刀只增加 **可选** `acceptedResponse`（普通三种 accepted union）。`persistOpenPendingV1` 仍只写五键。codecId 仍是 `pending-record-v1`。

**get 根闭集 3 键：** `store, runtimeOwner, pendingRef`

- `getPendingRecordV1` 按 exact `pendingRef` 命中 `record.ref`；**不**要求 revision=1，**不**要求 `open`
- 无行 / id 或 revision 对不上：`PENDING_NOT_FOUND`。禁止 silent latest
- owner 不是 sameOwner：`PENDING_INVALID`
- 成功 `{ record, pendingRef, storeRevision, acceptedResponse? }`
- `getOpenPendingV1` 行为不变：respond 之后用 before-ref 读回必须 `PENDING_NOT_FOUND`

不发明 digest。不读 Clock。不写 `PendingResponseReceipt`。CAS fingerprint 只走 `computeAtomicCommitFingerprint`。无 `Date`。

### 1.1 非目标

`effect_approval` respond；adjust / later / allow / deny；cancel / expiry；identity / Grant / fence；list；public facade；改 10-001 / `persistOpenPendingV1` 写路径；10-004 整页。

## 2. 必要背景与系统边界

10-001 已写死：普通三种 kind 匹配后只把 Pending 置 `resolved`；普通 Pending 禁止 `boundEffect`。004-A 只存 prepared Effect，approval respond 需要 `awaiting-approval`，本刀不能做。ITEM-10 application 只许 kernel / 同域 domain|application。不 import `policy/**`、`composition/`、`host/`、`model/domain`。

## 3. 架构位置与调用链

```text
persistOrdinaryPendingRespondV1({store,runtimeOwner,command,idempotencyKey})
→ store.get kind=pending-record
→ 同 key：比 acceptedResponse
→ 异 key：proposePendingTransitionV1({record,command})
→ store.commit expectedRevision=row.ref.revision
→ {record,pendingRef,storeRevision,acceptedResponse}

getPendingRecordV1({store,runtimeOwner,pendingRef})
→ store.get
→ exact record.ref
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004-C.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004-D.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/application/persist-pending.ts
packages/sdk/src/agent/application/persist-pending-respond.ts
packages/sdk/src/agent/application/get-pending.ts
packages/sdk/test/fixtures/item-10/persist-pending-respond.v1.json
packages/sdk/test/item-10/p0/persist-pending-respond.test.ts
```

`persist-pending.ts` **只许** 给 `pending-record-v1` 增加可选 `acceptedResponse` 解码；禁止改 `persistOpenPendingV1` 的根闭集、写 0/1 语义或错误码。`get-pending.ts` **只许** 新增 `getPendingRecordV1`；禁止改 `getOpenPendingV1`。禁止改 10-001 产品。fixture `FX-ITEM-10-015`。禁止占用 `FX-ITEM-10-001`～`014`。

数字字面不得下划线。源码不得出现 `https://`、`host/`、`fetch(`、`new Date`。

## 5. Contract

### CTR-ITEM-10-038

**Surface：** `persistOrdinaryPendingRespondV1` + `getPendingRecordV1`。无 public export。

**输入 / 输出：** persist 四键 → `{record,pendingRef,storeRevision,acceptedResponse}`；get 三键 → 同行（open 行可无 `acceptedResponse`）。

**稳定错误：** `PENDING_INVALID`、`PENDING_NOT_FOUND`、`PENDING_NOT_OPEN`、`PENDING_KIND_MISMATCH`、`PENDING_RESPONSE_INVALID`、`PENDING_STALE_REVISION`、`PENDING_REVISION_EXHAUSTED`、`PENDING_EFFECT_MISMATCH`、`IDEMPOTENCY_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-10-015` + 004-C 回归。不要冻 10-004 整页。

**版本：** `1`。approval respond / receipt / list / 10-004 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不读 Clock。跨 owner miss = `PENDING_NOT_FOUND`。同 key 异正文 = `IDEMPOTENCY_CONFLICT`。已 resolved 再换 key = Domain `PENDING_NOT_OPEN`。

## 7. 验收

至少：合法 text respond；extra-key 写 0；缺行 `PENDING_NOT_FOUND`；同 key replay；同 key 异 text `IDEMPOTENCY_CONFLICT`；after-ref get 命中且带 `acceptedResponse`；before-ref `getOpenPendingV1` 为 `PENDING_NOT_FOUND`。组合：confirmation 或 single_choice 一条；`allow` / `effect_approval` 不走本刀；004-C 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/persist-pending-respond.test.ts packages/sdk/test/item-10/p0/persist-pending.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 approval respond / 发明 digest / 写 receipt / 把 10-004 / 10-003 / 007 / 008 / 03-012 整页标 ready 时停止。

## 9. 开工顺序

页首已 `ready / done`。10-004 / 10-003 整页保持 blocked。
