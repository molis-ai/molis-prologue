# WO-ITEM-10-005-C Pending recovery view

> 本页是 ACT-ITEM-10-005 的 **005-C** 唯一开工入口。实现者只读本页、CTR-ITEM-10-053、已验收 [`005-A`](./WO-ITEM-10-005-A.md) Pending snapshot get、[`004-P`](./WO-ITEM-10-004-P.md) Pending class、[`005-B`](./WO-ITEM-10-005-B.md) Effect 姿势。这是一份可独立观察的组合切片：按 exact ref 读回 durable Pending，投影安全 snapshot，并附上 startup class。**不得把 10-005 / 10-004 / 007 / 008 整页标 ready。** 不得 public facade，不得 persist，不得读 Clock，不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-005` 切片 `10-005-C` / `CTR-ITEM-10-053` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Application `getPendingRecoveryViewV1`。**不覆盖** public facade / expiry persist / pair / 10-005 整页 |
| 已完成前置 | 005-A / 004-P / 005-B `done` |
| 直接后继 | leftover PendingResponseReceipt 核心信封已由 [`WO-ITEM-10-005-D`](./WO-ITEM-10-005-D.md) `done/accepted` 领取。leftover public facade / Clock / persist 仍开。10-005 整页仍 blocked。不得把 10-005 / 10-004 / 10-002 标 ready |
| 迁移分类 | `适配复用` 005-A projector + 004-P class + 005-B 姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 005-A snapshot + 004-P class + 004-C get | **closed** |
| `02` Clock expiry persist / pair / list | **out of scope** |
| `03` public facade | **out of scope** |
| `04` 10-005 / 10-004 / 007 / 008 整页 | **out of scope** |

本页关闭 10-005 的 **单条 Pending recovery view 半边**。不把 10-005 标 ready。

**最终验收：`ACCEPT`。** focused 5/5；004-P 回归 5/5；`ARCHITECTURE_VALID`。10-005 整页仍 blocked。

## 1. 功能与目标

005-B 已给 Effect 一条 snapshot + class。Pending 重启同样不能 list。调用方按 exact ref 交一条 Pending。本刀不改行。

**根闭集 3 键：** `store, runtimeOwner, pendingRef`

禁止 `inspect` / `liveAuthority` / `expire` / `respond` / `record` / `idempotencyKey` / `effectRef`。

1. 闭集 decode；非法 `PENDING_INVALID`，写 0
2. `getPendingRecordV1`；`PENDING_INVALID` / `PENDING_NOT_FOUND` 原样
3. `classifyPendingStartupV1({schemaVersion:1, record})`；失败 `PENDING_INVALID`
4. `projectPendingSnapshotV1(record)`；失败 `PENDING_INVALID`
5. 成功 `{ class, snapshot, pendingRef, storeRevision }`
6. store 写次数 = 0

`open` → `class=recoverable-wait`。terminal 三态 → `local-replay`。不读 Clock。snapshot 不得含 `acceptedResponse` / `text` / `selectedValue`。

### 1.1 非目标

004-E expiry persist；pair / later；public facade；改 005-A / 004-P / 005-B 产品；10-005 整页。

## 2. 必要背景与系统边界

ITEM-10 application 只许 kernel / 同域 domain|application。不 import `policy/**`、`composition/`、`host/`、`model/domain`。

## 3. 架构位置与调用链

```text
getPendingRecoveryViewV1({store,runtimeOwner,pendingRef})
→ getPendingRecordV1
→ classifyPendingStartupV1
→ projectPendingSnapshotV1
→ {class,snapshot,pendingRef,storeRevision}
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-005.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-005-C.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/application/get-pending-recovery-view.ts
packages/sdk/test/fixtures/item-10/get-pending-recovery-view.v1.json
packages/sdk/test/item-10/p0/get-pending-recovery-view.test.ts
```

禁止改 005-A / 004-P / 005-B 产品。fixture `FX-ITEM-10-030`。禁止占用 `FX-ITEM-10-001`～`029`。

数字字面不得下划线。源码不得出现 `https://`、`host/`、`fetch(`、`new Date`。

## 5. Contract

### CTR-ITEM-10-053

**Surface：** `getPendingRecoveryViewV1`。无 public export。

**输入 / 输出：** 三键 → `{class, snapshot, pendingRef, storeRevision}`。

**稳定错误：** `PENDING_INVALID`、`PENDING_NOT_FOUND`。

**Mock / 消费方：** focused `FX-ITEM-10-030` + 005-A / 004-P 回归。不要冻 10-005 整页。

**版本：** `1`。public facade / persist / Clock expiry / pair / 10-005 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不读 Clock。不改 record。跨 owner miss 跟 004-C get。

## 7. 验收

至少：open persist 后 `recoverable-wait` 且 snapshot 无 text；extra-key `PENDING_INVALID`；缺行 `PENDING_NOT_FOUND`。组合：004-P 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/get-pending-recovery-view.test.ts packages/sdk/test/item-10/p0/pending-startup.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 Clock expiry / pair / public facade / 把 10-005 / 007 / 008 整页标 ready 时停止。

## 9. 开工顺序

页首已 `ready / done`。10-005 整页保持 blocked。
