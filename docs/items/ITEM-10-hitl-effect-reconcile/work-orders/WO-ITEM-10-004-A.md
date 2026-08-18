# WO-ITEM-10-004-A prepared Effect persist + get

> 本页是 ACT-ITEM-10-004 的 **004-A** 唯一开工入口。实现者只读本页、CTR-ITEM-10-035、已验收 003-C / 10-001 decode、16-001-E/G persist-get 姿势。这是一份可独立观察的组合切片：003-C prepared 行 CAS 进 AtomicStore，并按 exact ref 读回。**不得把 10-004 / 10-003 / 10-002 整页标 ready。** 不得算 identity / request，不得吐 `policyRequestFingerprint`，不得 mint Grant / fence，不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`。不得把 007 / 008 / 03-012 / 12-005 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-004` 切片 `10-004-A` / `CTR-ITEM-10-035` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Application `persistPreparedEffectV1` + `getPreparedEffectV1`。**不覆盖** adjust / expiry / Grant / identity / 10-004 整页 |
| 已完成前置 | 003-C / 10-001 / 16-E/G 姿势 `done` |
| 直接后继 | [`004-B`](./WO-ITEM-10-004-B.md)。10-004 / 10-003 整页仍 blocked |
| 迁移分类 | `适配复用` 003-C + 16 persist/get；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 003-C prepared 行 + AtomicStore | **closed** |
| `02` identity / Grant / adjust / expiry | **out of scope** |
| `03` 10-004 startup classifier / 整页 | **out of scope** |
| `04` 10-003 / 10-002 / 12-005 / 03-012 整页 | **out of scope** |

本页关闭 10-004 的 **prepared 行可 durable + exact-ref get 半边**。不把 10-004 标 ready。

**最终验收：`ACCEPT`。** focused 4/4；003-C 回归 8/8；`ARCHITECTURE_VALID`。10-004 / 10-003 整页仍 blocked。

## 1. 功能与目标

003-C 已能交出 prepared `EffectRecordV1`，但还没有行。本刀只做 **第一次写入** 和 **按 ref 读回**：

**persist 根闭集 5 键：** `store, runtimeOwner, prepare, effectRef, idempotencyKey`

1. 闭集 decode → `assemblePreparedEffectRecordV1({schemaVersion:1,prepare,effectRef})`
2. assemble 失败原样 `EFFECT_INVALID`，写 0
3. `store.get(kind="effect-record", id=effectRef.id, codecId="effect-record-v1")`
4. 无行：CAS `expectedRevision=0`，envelope 如下
5. 有行：同 key 且 record 逐项相等 → replay，写 0；否则 `IDEMPOTENCY_CONFLICT` 或已有不同行 `EFFECT_ALREADY_EXISTS`
6. CAS `REVISION_CONFLICT` 且非 replay → `EFFECT_STALE_REVISION`

**envelope 闭集：** `schemaVersion, owner, effectId, record, lastCommand:{idempotencyKey}`

**get 根闭集 3 键：** `store, runtimeOwner, effectRef`

- 无行 / revision 或 id 对不上：`EFFECT_NOT_FOUND`。禁止 silent latest
- owner 不是 sameOwner：`EFFECT_INVALID`
- 成功交出 `{record, effectRef, storeRevision}`

`effectRef.revision` 必须为 `1`（与 003-C 一致）。不发明 digest。CAS fingerprint 只走 `computeAtomicCommitFingerprint`。

### 1.1 非目标

adjust / expiry / unknown；identity / `policyRequestFingerprint`；Grant / fence；list / cursor；startup classifier；改 003-C / 10-001 产品；10-003 / 10-004 整页。

## 2. 必要背景与系统边界

ITEM-10 拥有 Effect 行语义。application 只许 kernel / 同域 domain。不 import `policy/**`、`composition/`、`host/`、`model/domain`。08 已占 `agent/application/**`；本页只新增 effect persist/get 文件，不改 08 产品。

`10-003` 把 durable CAS 委托给 10-004。本切片领取 **prepared create** 这一刀，不领取整页 ledger。

## 3. 架构位置与调用链

```text
persistPreparedEffectV1({store,runtimeOwner,prepare,effectRef,idempotencyKey})
→ assemblePreparedEffectRecordV1
→ store.get kind=effect-record
→ store.commit expectedRevision=0
→ {record, effectRef, storeRevision}

getPreparedEffectV1({store,runtimeOwner,effectRef})
→ store.get
→ decode 已存 record
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004-A.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/application/persist-effect.ts
packages/sdk/src/agent/application/get-effect.ts
packages/sdk/test/fixtures/item-10/persist-effect.v1.json
packages/sdk/test/item-10/p0/persist-effect.test.ts
```

禁止改 003-C / 002-A / 10-001 产品、Host、ACL。fixture `FX-ITEM-10-012`。禁止占用 `FX-ITEM-10-001`～`011`。

数字字面不得下划线。无 `Date`。源码不得出现 `https://`、`host/`、`fetch(`、`prologue-effect-identity-v1`。

## 5. Contract

### CTR-ITEM-10-035

**Surface：** `persistPreparedEffectV1` + `getPreparedEffectV1`。无 public export。

**输入 / 输出：** persist 五键 → `{record,effectRef,storeRevision}`；get 三键 → 同行。

**稳定错误：** `EFFECT_INVALID`、`EFFECT_NOT_FOUND`、`EFFECT_ALREADY_EXISTS`、`IDEMPOTENCY_CONFLICT`、`EFFECT_STALE_REVISION`。

**Mock / 消费方：** focused `FX-ITEM-10-012` + 003-C 回归。Memory AtomicStore。不要冻 10-004 整页。

**版本：** `1`。identity / Grant / adjust persist / 10-004 整页进入本切片为 breaking。

## 6. 行为与边界

N/A：secret。不读 Clock。不发明 digest。跨 owner miss = `EFFECT_NOT_FOUND`。

## 7. 验收

至少：合法 persist；同 key replay 写 0；同 id 换 key `EFFECT_ALREADY_EXISTS`；extra-key；get 命中；get 缺行 `EFFECT_NOT_FOUND`；revision 对不上 `EFFECT_NOT_FOUND`。组合：003-C 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/persist-effect.test.ts packages/sdk/test/item-10/p0/prepare-effect-record.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要发明 digest / 写入 identity 键 / 把 10-003 / 10-004 / 10-002 / 12-005 / 007 / 008 整页标 ready 时停止。

## 9. 开工顺序

页首已 `ready / done`。10-004 / 10-003 整页保持 blocked。
