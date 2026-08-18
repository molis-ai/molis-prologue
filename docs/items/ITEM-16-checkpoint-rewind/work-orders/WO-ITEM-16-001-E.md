# WO-ITEM-16-001-E Checkpoint record persist

> 本页是 ACT-ITEM-16-001 的 **001-E** 唯一开工入口。实现者只读本页、CTR-ITEM-16-016、已验收 001-B。这是一份可独立观察的组合切片：先 001-B，再把 checkpoint record CAS 进 `checkpoint-entry`。**不得把 16-001 整页标 ready。** 不得实现 rewind apply、Host bytes、per-file、ITEM-13 mutation。不得改 001-A～D 产品。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-E` / `CTR-ITEM-16-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Application `persistCheckpointV1`：001-B → AtomicStore CAS。**不覆盖** rewind、Host、001 整页 |
| 已完成前置 | `WO-ITEM-16-001-B` `done/accepted` |
| 直接后继 | [`WO-ITEM-16-001-G`](./WO-ITEM-16-001-G.md)。001 / 002 整页仍 blocked。不得把 13-004 / 12-005 / 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 001-B + 08-010-B persist 姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-B record | **closed** |
| `02` rewind apply / Host bytes / per-file | **out of scope** |
| `03` ITEM-13 write / 12-005 | **out of scope** |
| `04` 16-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **单条 checkpoint record 可 durable 半边**。001 整页仍缺 Host / per-file。

**最终验收：`ACCEPT`。** focused 5/5；001-B 回归 9/9；`ARCHITECTURE_VALID`。001 整页仍 `incomplete/blocked`。

## 1. 功能与目标

同一 `checkpointId` 至多一行 `kind="checkpoint-entry"`。调用方给出 store + owner + id + 001-B `command`（**不带 current record**）。本刀读行或 `record=null`，再 001-B，再 CAS。

- 根闭集：`store`、`runtimeOwner`、`checkpointId`、`command`、`idempotencyKey`
- `runtimeOwner` 闭集 `{appId,ownerSubjectId}`
- `checkpointId` 规则同 owner part（1..256 UTF-8，无 NUL）
- `command` 闭集 `{kind}`：`begin-capture|finish-capture|fail-capture`
- extra-key / 非法 store：`CHECKPOINT_INPUT_INVALID`，写 0
- 无行：`record=null` 再调 001-B（只允许 `begin-capture`）
- 有行：envelope.record 作为 001-B `record`
- 001-B 错误原样返回，写 0
- 同 key + 同 command replay：写 0
- 同 key 异 command：`IDEMPOTENCY_CONFLICT`
- Store `REVISION_CONFLICT` 且非 replay：`CHECKPOINT_STALE_REVISION`
- envelope `{schemaVersion:1, owner, checkpointId, record, lastCommand:{idempotencyKey,command}}`
- `codecId="checkpoint-entry-v1"`
- 成功 `checkpointRef={kind:"checkpoint", id:checkpointId, revision:record.revision}`
- 不 import `host/`、`storage/`、`session/**`、`agent/**`、`character/**`
- 无 `Date`；不发明 digest；CAS fingerprint 只走 `computeAtomicCommitFingerprint`

成功 `{status:"ok", value:{ record, checkpointRef, storeRevision }}`。

### 1.1 非目标

rewind；Host snapshot；per-file；改 001-B 产品；001 整页。

## 2. 必要背景与系统边界

ITEM-16 独占 `checkpoint/**`。application 只许 kernel / 同域 domain。不写文件正文。

## 3. 架构位置与调用链

```text
persistCheckpointV1({ store, runtimeOwner, checkpointId, command, idempotencyKey })
→ get kind=checkpoint-entry / id=checkpointId
→ transitionCheckpointV1({ record, command })
→ store.commit
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-B.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-E.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/checkpoint/application/persist-checkpoint.ts
packages/sdk/test/fixtures/item-16/persist-checkpoint.v1.json
packages/sdk/test/item-16/p0/persist-checkpoint.test.ts
```

fixture `FX-ITEM-16-011`。禁止占用 `FX-ITEM-16-001`～`010`。

## 5. Contract

### CTR-ITEM-16-016

**Surface：** `packages/sdk/src/checkpoint/application/persist-checkpoint.ts#persistCheckpointV1`。无 public export。

**输入 / 输出：** store + owner + id + command + key → `{ record, checkpointRef, storeRevision }`。

**稳定错误：** `CHECKPOINT_INPUT_INVALID`、`CHECKPOINT_INVALID_TRANSITION`、`IDEMPOTENCY_CONFLICT`、`CHECKPOINT_STALE_REVISION`。

**Mock / 消费方：** focused `FX-ITEM-16-011`。不要冻 001 整页。

**版本：** `1`。Host / rewind / 001 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。只写一行。无 `Date`。

## 7. 验收

`persist-checkpoint.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-011",contractVersion:1,cases:[...]}`。至少：`begin-capture` 落盘 `capturing`；extra-key 写 0。组合测试再覆盖：finish → `ready`；同 key replay 写 0；终态再 finish=`CHECKPOINT_INVALID_TRANSITION`；001-B 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/persist-checkpoint.test.ts packages/sdk/test/item-16/p0/checkpoint-state.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 Host / rewind / 001 整页，或把 16-001 / 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
