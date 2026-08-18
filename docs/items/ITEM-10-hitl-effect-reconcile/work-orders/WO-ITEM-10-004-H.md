# WO-ITEM-10-004-H Effect startup classifier

> 本页是 ACT-ITEM-10-004 的 **004-H** 唯一开工入口。实现者只读本页、CTR-ITEM-10-043、Architecture §9 恢复表、已验收 [`004-G`](./WO-ITEM-10-004-G.md) `getEffectRecordV1`、已验收 10-001 `decodeEffectRecordV1`。这是一份可独立观察的组合切片：按 exact ref 读回 durable Effect，再按 §9 表给出 startup class。**不得把 10-004 / 10-003 / 10-002 / 12-009 / 007 / 008 整页标 ready。** 不得 authorize-by-policy persist，不得 inspect PolicyReceipt，不得 pair / list，不得发明 digest，不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-004` 切片 `10-004-H` / `CTR-ITEM-10-043` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `classifyEffectStartupV1` + Application `classifyPersistedEffectStartupV1`。**不覆盖** authorize persist / pair / list / 10-004 整页 |
| 已完成前置 | 10-001 / 004-A / 004-G `done` |
| 直接后继 | 10-004 / 10-003 整页仍 blocked |
| 迁移分类 | `适配复用` Architecture §9 表 + 004 get；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` Architecture §9 恢复表 + 004-G get | **closed** |
| `02` authorize-by-policy persist / pair / Grant | **out of scope** |
| `03` Host PolicyReceipt inspect / fence live assert | **out of scope** |
| `04` list / startup scan / require-reconciliation persist | **out of scope** |
| `05` 10-004 / 10-003 / 10-002 / 12-009 / 007 / 008 整页 | **out of scope** |

本页关闭 10-004 的 **单条 Effect startup class 可观察半边**，并写死：`authorized` 未进 fence 不是跨重启权威。不把 10-004 标 ready。

**最终验收：`ACCEPT`。** focused 6/6；004-A 回归 4/4；`ARCHITECTURE_VALID`。10-004 / 10-003 整页仍 blocked。

## 1. 功能与目标

重启后 12-008 PolicyReceipt / Grant / fence 表清空。Architecture §9：`authorized` 且未进 dispatch fence → grant 失效，必须重新求值。10-001 无 `restart` command。本刀不改 record，只把已落盘行分类，让后继知道这条权威已经死了。

**Domain 根闭集 2 键：** `schemaVersion, record`

`schemaVersion` 必须为 `1`。`record` 交给 `decodeEffectRecordV1`；失败 `EFFECT_INVALID`。

成功只返回 `{ schemaVersion:1, class }`，`class` 闭集：

| `record.state` | `class` |
|---|---|
| `prepared` / `awaiting-approval` | `recoverable-wait` |
| `authorized` | `re-evaluate` |
| `dispatching` / `reconciliation-required` | `reconcile` |
| `succeeded` / `failed` / `denied` / `cancelled` | `local-replay` |

`authorized` **一律** `re-evaluate`。不读 `policyReceiptRef` 当 live authority，不 inspect Host，不因 citation 仍在而改 class。10-001 已禁止 authorized 带 `fenceRef`；decode 失败的行不是 class 输入。

**Application 根闭集 3 键：** `store, runtimeOwner, effectRef`

1. 闭集 decode；非法 `EFFECT_INVALID`，写 0
2. `getEffectRecordV1`；`EFFECT_INVALID` / `EFFECT_NOT_FOUND` 原样，classify 0
3. `classifyEffectStartupV1({schemaVersion:1, record})`；失败 `EFFECT_INVALID`
4. 成功 `{ class, record, effectRef, storeRevision }`
5. store 写次数 = 0

不读 Clock。不发明 digest。无 `Date`。

### 1.1 非目标

`authorize-by-policy` persist；`request-approval` / pair / `later`；Grant / fence mint；PolicyReceipt inspect / 第二 ledger；`require-reconciliation` persist；list / 全表 scan；改 10-001 / 004-A / 004-G 产品；10-004 整页。

## 2. 必要背景与系统边界

ITEM-10 application 只许 kernel / 同域 domain|application。不 import `policy/**`、`composition/`、`host/`、`model/domain`。Domain 只许 kernel 或同域 domain。

## 3. 架构位置与调用链

```text
classifyPersistedEffectStartupV1({store,runtimeOwner,effectRef})
→ getEffectRecordV1
→ classifyEffectStartupV1({schemaVersion:1, record})
→ {class,record,effectRef,storeRevision}
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004-H.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/domain/effect-startup.ts
packages/sdk/src/agent/application/classify-effect-startup.ts
packages/sdk/test/fixtures/item-10/effect-startup.v1.json
packages/sdk/test/item-10/p0/effect-startup.test.ts
```

禁止改 10-001 / 004-A / 004-G 产品。fixture `FX-ITEM-10-020`。禁止占用 `FX-ITEM-10-001`～`019`。

数字字面不得下划线。源码不得出现 `https://`、`host/`、`fetch(`、`new Date`。

## 5. Contract

### CTR-ITEM-10-043

**Surface：** `classifyEffectStartupV1` + `classifyPersistedEffectStartupV1`。无 public export。

**输入 / 输出：** Domain 二键 → `{schemaVersion:1, class}`；Application 三键 → `{class, record, effectRef, storeRevision}`。

**稳定错误：** `EFFECT_INVALID`、`EFFECT_NOT_FOUND`。

**Mock / 消费方：** focused `FX-ITEM-10-020` + 004-A 回归。不要冻 10-004 整页。

**版本：** `1`。authorize persist / pair / list / Host inspect / 10-004 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不读 Clock。跨 owner miss 跟 004-G get。不改 record。同 key 不适用（只读）。

## 7. 验收

至少：prepared persist 后 `recoverable-wait`；extra-key `EFFECT_INVALID`；缺行 `EFFECT_NOT_FOUND`；authorized citation 行 `re-evaluate`；cancelled 行 `local-replay`。组合：004-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/effect-startup.test.ts packages/sdk/test/item-10/p0/persist-effect.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 authorize persist / pair / Host inspect / 发明 digest / 把 10-004 / 10-003 / 10-002 / 12-009 / 007 / 008 整页标 ready 时停止。

## 9. 开工顺序

页首已 `ready / done`。10-004 / 10-003 整页保持 blocked。
