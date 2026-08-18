# WO-ITEM-10-004-G prepared Effect cancel/deny persist + get

> 本页是 ACT-ITEM-10-004 的 **004-G** 唯一开工入口。实现者只读本页、CTR-ITEM-10-041、已验收 10-001 `proposeEffectTransitionV1`、[`004-A`](./WO-ITEM-10-004-A.md) persist/get、[`004-E`](./WO-ITEM-10-004-E.md) 更新 CAS 姿势。这是一份可独立观察的组合切片：对已落盘的 **prepared** Effect 提交 standalone `cancel` 或 `deny`，CAS 更新为 `cancelled` / `denied`，并按 after-ref 读回。**不得把 10-004 / 10-003 / 007 / 008 / 03-012 整页标 ready。** 不得 authorize-by-policy / Grant / fence / pair / adjust，不得发明 digest，不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-004` 切片 `10-004-G` / `CTR-ITEM-10-041` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Application `persistPreparedEffectTerminalV1` + `getEffectRecordV1`。**不覆盖** approval pair / authorize-by-policy / list / 10-004 整页 |
| 已完成前置 | 10-001 / 004-A `done` |
| 直接后继 | 10-004 / 10-003 整页仍 blocked |
| 迁移分类 | `适配复用` 10-001 standalone cancel/deny + 004-A 行 + 004-E CAS；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 10-001 standalone cancel/deny + 004-A 行 | **closed** |
| `02` authorize-by-policy / Grant / fence / pair | **out of scope** |
| `03` adjust / identity / list / startup classifier | **out of scope** |
| `04` 10-004 / 10-003 / 007 / 008 / 03-012 整页 | **out of scope** |

本页关闭 10-004 的 **prepared Effect cancel/deny 可 durable + exact after-ref get 半边**。不把 10-004 标 ready。

**最终验收：`ACCEPT`。** focused 5/5；004-A 回归 4/4；`ARCHITECTURE_VALID`。10-004 / 10-003 整页仍 blocked。

## 1. 功能与目标

10-001 表：`prepared` + standalone `cancel` → `cancelled`；`prepared` + standalone `deny` → `denied`。不需要 `boundEffect` / Grant / fence。cancel 的 after-record **不带** reasonCode，因此信封必须落下可选 `terminal`，否则同 key 异 reason 会假回放。deny 的 after-record 可带 `denialReasonCode`，仍一律写 `terminal` 做幂等。

**persist 根闭集 4 键：** `store, runtimeOwner, command, idempotencyKey`

**command 闭集：** `{kind:"cancel", effectRef, reasonCode?}` | `{kind:"deny", effectRef, reasonCode?}`

禁止 `denialReceiptRef` / `policyReceiptRef` / `grantRef` / `fenceRef` / `authorize-by-policy` / caller `record`。

1. 闭集 decode；非法 `EFFECT_INVALID`，写 0
2. `store.get(kind="effect-record", id=command.effectRef.id, codecId="effect-record-v1")`
3. 无行：`EFFECT_NOT_FOUND`
4. owner 不是 sameOwner：`EFFECT_INVALID`
5. 同 `idempotencyKey`：已有 `terminal` 且与本次 command 相等且 state 为 `cancelled`/`denied` → replay，写 0；否则 `IDEMPOTENCY_CONFLICT`
6. 异 key：当前 record 必须 `state=prepared`；否则 Domain `EFFECT_INVALID_TRANSITION`
7. `proposeEffectTransitionV1({record, command})`（standalone，不走 pair helper）
8. 只接受 after `cancelled`/`denied`；Domain 码原样返回
9. CAS `expectedRevision=row.ref.revision`
10. 新信封写 `record=afterEffect` + `terminal` + 新 `lastCommand.idempotencyKey`
11. CAS `REVISION_CONFLICT` 且非 replay → `EFFECT_STALE_REVISION`

**envelope：** 004-A 五键保持可解码。本刀只增加可选 `terminal`：`{kind:"cancel"|"deny", reasonCode?}`。codecId 仍是 `effect-record-v1`。`persistPreparedEffectV1` 仍只写五键。

**get 根闭集 3 键：** `store, runtimeOwner, effectRef`

- `getEffectRecordV1` 按 exact `effectRef` 命中 `record.ref`；**不**要求 revision=1，**不**要求 `prepared`
- 无行 / id 或 revision 对不上：`EFFECT_NOT_FOUND`。禁止 silent latest
- owner 不是 sameOwner：`EFFECT_INVALID`
- 成功 `{ record, effectRef, storeRevision, terminal? }`
- `getPreparedEffectV1` 行为不变：terminal 之后用 before-ref（rev=1）读回必须 `EFFECT_NOT_FOUND`

不发明 digest。不读 Clock。无 `Date`。CAS fingerprint 只走 `computeAtomicCommitFingerprint`。

### 1.1 非目标

`authorize-by-policy`；`request-approval` / pair；Grant / fence / begin-dispatch / settle；adjust；identity；list；startup classifier；改 10-001 / `persistPreparedEffectV1` 写路径；10-004 整页。

## 2. 必要背景与系统边界

004-A 只 create prepared。普通 Pending 的 cancel/expire 已由 004-E 关。本刀是 Effect 侧同构：prepared 行上的 standalone cancel/deny。`authorize-by-policy` 需要 PolicyReceipt 持久化，本仓库还没有，不进本刀。ITEM-10 application 只许 kernel / 同域 domain|application。不 import `policy/**`、`composition/`、`host/`、`model/domain`。

## 3. 架构位置与调用链

```text
persistPreparedEffectTerminalV1({store,runtimeOwner,command,idempotencyKey})
→ store.get kind=effect-record
→ 同 key：比 terminal
→ 异 key：proposeEffectTransitionV1({record,command})
→ store.commit expectedRevision=row.ref.revision
→ {record,effectRef,storeRevision,terminal}

getEffectRecordV1({store,runtimeOwner,effectRef})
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
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004-G.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/application/persist-effect.ts
packages/sdk/src/agent/application/persist-effect-terminal.ts
packages/sdk/src/agent/application/get-effect.ts
packages/sdk/test/fixtures/item-10/persist-effect-terminal.v1.json
packages/sdk/test/item-10/p0/persist-effect-terminal.test.ts
```

`persist-effect.ts` **只许** 增加可选 `terminal` 解码。`get-effect.ts` **只许** 新增 `getEffectRecordV1` 并把 optional `terminal` 回传；禁止改 `getPreparedEffectV1`。禁止改 10-001 / 004-A persist 写路径。fixture `FX-ITEM-10-018`。禁止占用 `FX-ITEM-10-001`～`017`。

数字字面不得下划线。源码不得出现 `https://`、`host/`、`fetch(`、`new Date`。

## 5. Contract

### CTR-ITEM-10-041

**Surface：** `persistPreparedEffectTerminalV1` + `getEffectRecordV1`。无 public export。

**输入 / 输出：** persist 四键 → `{record,effectRef,storeRevision,terminal}`；get 三键 → 同行（prepared 行可无 `terminal`）。

**稳定错误：** `EFFECT_INVALID`、`EFFECT_NOT_FOUND`、`EFFECT_INVALID_TRANSITION`、`EFFECT_STALE_REVISION`、`EFFECT_REVISION_EXHAUSTED`、`IDEMPOTENCY_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-10-018` + 004-A 回归。不要冻 10-004 整页。

**版本：** `1`。authorize-by-policy / pair / list / 10-004 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不读 Clock。跨 owner miss = `EFFECT_NOT_FOUND`。同 key 异 reasonCode / 异 kind = `IDEMPOTENCY_CONFLICT`。非 prepared 再换 key = `EFFECT_INVALID_TRANSITION`。

## 7. 验收

至少：合法 cancel；extra-key 写 0；缺行 `EFFECT_NOT_FOUND`；同 key replay；同 key 异 reasonCode conflict；deny 一条；after-ref get 命中。组合：004-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/persist-effect-terminal.test.ts packages/sdk/test/item-10/p0/persist-effect.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 authorize-by-policy / pair / 发明 digest / 把 10-004 / 10-003 / 007 / 008 / 03-012 整页标 ready 时停止。

## 9. 开工顺序

页首已 `ready / done`。10-004 / 10-003 整页保持 blocked。
