# WO-ITEM-10-005-B Effect recovery view

> 本页是 ACT-ITEM-10-005 的 **005-B** 唯一开工入口。实现者只读本页、CTR-ITEM-10-050、已验收 [`005-A`](./WO-ITEM-10-005-A.md) snapshot get、[`004-H`](./WO-ITEM-10-004-H.md) startup class、[`004-G`](./WO-ITEM-10-004-G.md) `getEffectRecordV1`。这是一份可独立观察的组合切片：按 exact ref 读回 durable Effect，投影安全 snapshot，并附上 Architecture §9 startup class。**不得把 10-005 / 10-004 / 10-002 / 12-009 / 007 / 008 整页标 ready。** 不得 public facade，不得 persist，不得发明 digest，不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-005` 切片 `10-005-B` / `CTR-ITEM-10-050` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Application `getEffectRecoveryViewV1`。**不覆盖** public facade / persist / 10-005 整页 |
| 已完成前置 | 005-A / 004-H / 004-N `done` |
| 直接后继 | 10-005 整页仍 blocked |
| 迁移分类 | `适配复用` 005-A projector + 004-H class；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 005-A snapshot + 004-H class + 004 get | **closed** |
| `02` public HitlFacade / respondPending | **out of scope** |
| `03` identity / Grant / list / pair | **out of scope** |
| `04` 10-005 / 10-004 / 10-002 / 007 / 008 整页 | **out of scope** |

本页关闭 10-005 的 **durable Effect 可投影成 recovery view 半边**。不把 10-005 标 ready。

**最终验收：`ACCEPT`。** focused 5/5；005-A 回归 5/5；`ARCHITECTURE_VALID`。10-005 整页仍 blocked。004-O 保持 `ready / ready`。

## 1. 功能与目标

005-A 只给 snapshot。004-H 只给 class。重启恢复需要两者一起：UI/service 按 exact ref 看到安全投影和是否要 re-evaluate / reconcile / local-replay。

**根闭集 3 键：** `store, runtimeOwner, effectRef`

1. 闭集 decode；非法 `EFFECT_INVALID`，写 0
2. `getEffectRecordV1`；`EFFECT_INVALID` / `EFFECT_NOT_FOUND` 原样
3. `classifyEffectStartupV1({schemaVersion:1, record})`；失败 `EFFECT_INVALID`
4. `projectEffectSnapshotV1(record)`；失败 `EFFECT_INVALID`
5. 成功 `{ class, snapshot, effectRef, storeRevision }`
6. snapshot 不增加 CTR-004 字段，不含 `terminal` / `canonicalInput`
7. store 写次数 = 0

不读 Clock。不发明 digest。无 `Date`。

### 1.1 非目标

public facade；persist keep/settle；pair；改 005-A / 004-H / 004-N 产品；10-005 整页。

## 2. 必要背景与系统边界

ITEM-10 application 只许 kernel / 同域 domain|application。不 import `policy/**`、`composition/`、`host/`、`model/domain`。

## 3. 架构位置与调用链

```text
getEffectRecoveryViewV1({store,runtimeOwner,effectRef})
→ getEffectRecordV1
→ classifyEffectStartupV1
→ projectEffectSnapshotV1
→ {class,snapshot,effectRef,storeRevision}
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-005.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-005-B.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/application/get-effect-recovery-view.ts
packages/sdk/test/fixtures/item-10/get-effect-recovery-view.v1.json
packages/sdk/test/item-10/p0/get-effect-recovery-view.test.ts
```

禁止改 005-A / 004-H / 004-N 产品。fixture `FX-ITEM-10-027`。禁止占用 `FX-ITEM-10-001`～`026`。

数字字面不得下划线。源码不得出现 `https://`、`host/`、`fetch(`、`new Date`。

## 5. Contract

### CTR-ITEM-10-050

**Surface：** `getEffectRecoveryViewV1`。无 public export。

**输入 / 输出：** 三键 → `{class, snapshot, effectRef, storeRevision}`。

**稳定错误：** `EFFECT_INVALID`、`EFFECT_NOT_FOUND`。

**Mock / 消费方：** focused `FX-ITEM-10-027` + 005-A / 004-H 回归。不要冻 10-005 整页。

**版本：** `1`。public facade / persist / 10-005 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不读 Clock。不写 store。snapshot 与 record 不 alias。authorized 行 class=`re-evaluate`。

## 7. 验收

至少：prepared persist 后 view `recoverable-wait`；extra-key `EFFECT_INVALID`；缺行 `EFFECT_NOT_FOUND`；authorized citation 行 class=`re-evaluate` 且 snapshot 无 `canonicalInput`。组合：005-A 或 004-H 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/get-effect-recovery-view.test.ts packages/sdk/test/item-10/p0/get-hitl-snapshot.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 public facade / persist / 发明 digest / 把 10-005 / 10-004 / 007 / 008 整页标 ready 时停止。

## 9. 开工顺序

页首已 `ready / done`。10-005 整页保持 blocked。004-O 保持 `ready / ready`。
