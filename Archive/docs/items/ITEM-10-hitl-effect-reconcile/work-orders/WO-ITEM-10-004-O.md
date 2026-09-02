# WO-ITEM-10-004-O dispatching startup recovery persist

> 本页是 ACT-ITEM-10-004 的 **004-O** 唯一开工入口。实现者只读本页、CTR-ITEM-10-051、已验收 [`004-H`](./WO-ITEM-10-004-H.md) class、[`004-I`](./WO-ITEM-10-004-I.md) require-reconciliation、[`005-B`](./WO-ITEM-10-005-B.md) recovery view。这是一份可独立观察的组合切片：按 exact ref 读回 Effect，若 startup class 指向 `dispatching` 则提交 `require-reconciliation`；其余 class 只读、写 0。**不得把 10-004 / 10-003 / 007 / 008 整页标 ready。** 不得 Host receipt proof，不得 pair / list，不得发明 digest，不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-004` 切片 `10-004-O` / `CTR-ITEM-10-051` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Application `recoverPersistedEffectAtStartupV1`。**不覆盖** keep / settle / pair / list / 10-004 整页 |
| 已完成前置 | 004-H / 004-I / 005-B `done` |
| 直接后继 | 10-004 整页仍 blocked |
| 迁移分类 | `适配复用` 004-H class + 004-I persist；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-H class + 004-I require-reconciliation | **closed** |
| `02` Host executor receipt proof | **out of scope** |
| `03` keep / settle / pair / list | **out of scope** |
| `04` 10-004 / 10-003 / 007 / 008 整页 | **out of scope** |

本页关闭 10-004 的 **单条 dispatching 启动恢复半边**。Architecture §9：无 durable executor receipt 时标 reconcile，不自动重放。本刀不证明 Host 已有 receipt。不把 10-004 标 ready。

**最终验收：`ACCEPT`。** focused 6/6；004-I 回归 5/5；`ARCHITECTURE_VALID`。10-004 / 10-003 整页仍 blocked。

## 1. 功能与目标

重启扫描不能 list。调用方按 exact ref 交一条 Effect。若行是 `dispatching`，走已验收 004-I；否则只分类，写 0。`authorized` 仍是 `re-evaluate`，不自动改行。`reconciliation-required` 的 keep 仍归 004-N。

**persist 根闭集 4 键：** `store, runtimeOwner, effectRef, idempotencyKey`

禁止 `command` / `inspect` / `liveAuthority` / `keep-reconciliation` / `settle` / caller `record`。

1. 闭集 decode；非法 `EFFECT_INVALID`，写 0
2. `getEffectRecordV1`；`EFFECT_INVALID` / `EFFECT_NOT_FOUND` 原样
3. `classifyEffectStartupV1({schemaVersion:1, record})`；失败 `EFFECT_INVALID`
4. `class=reconcile` 且 `state=dispatching`：调用 `persistEffectRequireReconciliationV1({store,runtimeOwner,command:{kind:"require-reconciliation",effectRef:record.ref},idempotencyKey})`；其错误原样返回
5. 其他 class：写 0，返回当前行
6. 成功 `{ class, record, effectRef, storeRevision }`
   - dispatching 恢复后 `class` 仍报 004-H 对 **after** 行的 class（`reconcile`），`record.state=reconciliation-required`
   - 其余保持 before class

不读 Clock。不发明 digest。无 `Date`。不调 Host。

### 1.1 非目标

keep-reconciliation；settle；Host receipt；pair / list；改 004-H / 004-I / 005-B 产品；10-004 整页。

## 2. 必要背景与系统边界

ITEM-10 application 只许 kernel / 同域 domain|application。不 import `policy/**`、`composition/`、`host/`、`model/domain`。

## 3. 架构位置与调用链

```text
recoverPersistedEffectAtStartupV1({store,runtimeOwner,effectRef,idempotencyKey})
→ getEffectRecordV1
→ classifyEffectStartupV1
→ 仅 dispatching：persistEffectRequireReconciliationV1
→ {class,record,effectRef,storeRevision}
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004-O.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/application/recover-effect-startup.ts
packages/sdk/test/fixtures/item-10/recover-effect-startup.v1.json
packages/sdk/test/item-10/p0/recover-effect-startup.test.ts
```

禁止改 004-H / 004-I / 005-B 产品。fixture `FX-ITEM-10-028`。禁止占用 `FX-ITEM-10-001`～`027`。

数字字面不得下划线。源码不得出现 `https://`、`host/`、`fetch(`、`new Date`。

## 5. Contract

### CTR-ITEM-10-051

**Surface：** `recoverPersistedEffectAtStartupV1`。无 public export。

**输入 / 输出：** 四键 → `{class, record, effectRef, storeRevision}`。

**稳定错误：** `EFFECT_INVALID`、`EFFECT_NOT_FOUND`、`EFFECT_INVALID_TRANSITION`、`EFFECT_STALE_REVISION`、`EFFECT_REVISION_EXHAUSTED`、`IDEMPOTENCY_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-10-028` + 004-I / 005-B 回归。不要冻 10-004 整页。

**版本：** `1`。keep / settle / Host receipt / pair / list / 10-004 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不读 Clock。prepared / authorized 写 0。dispatching 同 key 再调走 004-I replay。

## 7. 验收

至少：dispatching 恢复成 `reconciliation-required` 且 class=`reconcile`；prepared 写 0 且 class=`recoverable-wait`；extra-key `EFFECT_INVALID`；缺行 `EFFECT_NOT_FOUND`。组合：004-I 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/recover-effect-startup.test.ts packages/sdk/test/item-10/p0/persist-effect-reconcile.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 Host receipt / keep / settle 进本刀 / pair / 发明 digest / 把 10-004 / 007 / 008 整页标 ready 时停止。

## 9. 开工顺序

页首已 `ready / done`。10-004 整页保持 blocked。
