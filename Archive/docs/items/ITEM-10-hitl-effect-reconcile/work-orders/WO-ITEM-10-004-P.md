# WO-ITEM-10-004-P Pending startup classifier

> 本页是 ACT-ITEM-10-004 的 **004-P** 唯一开工入口。实现者只读本页、CTR-ITEM-10-052、已验收 [`004-H`](./WO-ITEM-10-004-H.md) Effect class、[`004-C`](./WO-ITEM-10-004-C.md) `getPendingRecordV1`、10-001 `decodePendingRecordV1`。这是一份可独立观察的组合切片：按 exact ref 读回 durable Pending，再按已落盘 `state` 给出 startup class，写 0。**不得把 10-004 / 10-003 / 007 / 008 整页标 ready。** 不得 Clock expiry persist，不得 pair / list，不得发明 digest，不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-004` 切片 `10-004-P` / `CTR-ITEM-10-052` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `classifyPendingStartupV1` + Application `classifyPersistedPendingStartupV1`。**不覆盖** expiry persist / pair / list / 10-004 整页 |
| 已完成前置 | 10-001 / 004-C / 004-H / 004-O `done` |
| 直接后继 | 10-004 整页仍 blocked |
| 迁移分类 | `适配复用` 004-H class 姿势 + 004-C get；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-H class 姿势 + 004-C get + 10-001 decode | **closed** |
| `02` Clock expiry persist / 003 expiry | **out of scope** |
| `03` pair / later / list / Grant | **out of scope** |
| `04` 10-004 / 10-003 / 007 / 008 整页 | **out of scope** |

本页关闭 10-004 的 **单条 Pending startup class 可观察半边**。Architecture §9：open 恢复原等待；terminal 只 local replay。本刀不读 Clock，不把过期字面当成已 expire。不把 10-004 标 ready。

**最终验收：`ACCEPT`。** focused 5/5；004-C 回归 5/5；`ARCHITECTURE_VALID`。10-004 / 10-003 整页仍 blocked。

## 1. 功能与目标

004-H/O 只分类 / 恢复 Effect。Pending 重启同样不能 list。调用方按 exact ref 交一条 Pending。本刀不改行，只分类。

**Domain 根闭集 2 键：** `schemaVersion, record`

`schemaVersion` 必须为 `1`。`record` 交给 `decodePendingRecordV1`；失败 `PENDING_INVALID`。

成功只返回 `{ schemaVersion:1, class }`，`class` 闭集：

| `record.state` | `class` |
|---|---|
| `open` | `recoverable-wait` |
| `resolved` / `cancelled` / `expired` | `local-replay` |

不读 `expiresAt` 当 live Clock。不把 `effectRef` 当 Effect class。不 inspect Host。

**Application 根闭集 3 键：** `store, runtimeOwner, pendingRef`

1. 闭集 decode；非法 `PENDING_INVALID`，写 0
2. `getPendingRecordV1`；`PENDING_INVALID` / `PENDING_NOT_FOUND` 原样，classify 0
3. `classifyPendingStartupV1({schemaVersion:1, record})`；失败 `PENDING_INVALID`
4. 成功 `{ class, record, pendingRef, storeRevision }`
5. store 写次数 = 0

禁止 `effectRef` / `inspect` / `liveAuthority` / `expire` / `respond` / caller `record` / `idempotencyKey`。

不读 Clock。不发明 digest。无 `Date`。不调 Host。

### 1.1 非目标

004-E expiry persist；pair / `later`；Grant；list / 全表 scan；改 004-H / 004-C / 004-O 产品；把 Pending class 写成 Effect class 的 `re-evaluate` / `reconcile`；10-004 整页。

## 2. 必要背景与系统边界

ITEM-10 application 只许 kernel / 同域 domain|application。不 import `policy/**`、`composition/`、`host/`、`model/domain`。Domain 只许 kernel 或同域 domain。Pending 没有 dispatch fence；`open` 不是 `re-evaluate`。

## 3. 架构位置与调用链

```text
classifyPersistedPendingStartupV1({store,runtimeOwner,pendingRef})
→ getPendingRecordV1
→ classifyPendingStartupV1({schemaVersion:1, record})
→ {class,record,pendingRef,storeRevision}
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-004-P.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/domain/pending-startup.ts
packages/sdk/src/agent/application/classify-pending-startup.ts
packages/sdk/test/fixtures/item-10/pending-startup.v1.json
packages/sdk/test/item-10/p0/pending-startup.test.ts
```

禁止改 004-H / 004-C / 004-O / 004-E 产品。fixture `FX-ITEM-10-029`。禁止占用 `FX-ITEM-10-001`～`028`。

数字字面不得下划线。源码不得出现 `https://`、`host/`、`fetch(`、`new Date`。

`class` 字符串只许 `recoverable-wait` 与 `local-replay`。不得复用 Effect 的 `re-evaluate` / `reconcile` 字面到 Pending。

## 5. Contract

### CTR-ITEM-10-052

**Surface：** `classifyPendingStartupV1` + `classifyPersistedPendingStartupV1`。无 public export。

**输入 / 输出：** Domain 二键 → `{schemaVersion:1, class}`；Application 三键 → `{class, record, pendingRef, storeRevision}`。

**稳定错误：** `PENDING_INVALID`、`PENDING_NOT_FOUND`。

**Mock / 消费方：** focused `FX-ITEM-10-029` + 004-C 回归。不要冻 10-004 整页。

**版本：** `1`。Clock expiry persist / pair / list / 10-004 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不读 Clock。跨 owner miss 跟 004-C get。不改 record。同 key 不适用（只读）。`expiresAt` 只是 record 字段，不参与 class。

## 7. 验收

至少：open persist 后 `recoverable-wait`；extra-key `PENDING_INVALID`；缺行 `PENDING_NOT_FOUND`；cancelled 行 `local-replay`。组合：004-C 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/pending-startup.test.ts packages/sdk/test/item-10/p0/persist-pending.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 Clock expiry 进本刀 / pair / list / 发明 digest / 把 Pending 标成 `re-evaluate` 或 `reconcile` / 把 10-004 / 007 / 008 整页标 ready 时停止。

## 9. 开工顺序

页首已 `ready / done`。10-004 整页保持 blocked。
