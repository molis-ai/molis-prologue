# WO-ITEM-16-001-F Rewind record persist

> 本页是 ACT-ITEM-16-001 的 **001-F** 唯一开工入口。实现者只读本页、CTR-ITEM-16-017、已验收 001-C。这是一份可独立观察的组合切片：先 001-C，再把 rewind record CAS 进 `rewind-entry`。**不得把 16-001 整页标 ready。** 不得实现 Host apply、per-file planned/started、ITEM-10 grant。不得改 001-A～E 产品。不要求 `checkpoint-entry` 兄弟行。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-F` / `CTR-ITEM-16-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Application `persistRewindV1`：001-C → AtomicStore CAS。**不覆盖** Host、per-file、001 整页 |
| 已完成前置 | `WO-ITEM-16-001-C` `done/accepted` |
| 直接后继 | [`WO-ITEM-16-001-H`](./WO-ITEM-16-001-H.md)。001 / 002 整页仍 blocked。不得把 13-004 / 12-005 / 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 001-C + 001-E persist 姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-C record | **closed** |
| `02` Host apply / per-file planned/started | **out of scope** |
| `03` ITEM-10 grant / 13-004 | **out of scope** |
| `04` 16-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **单条 rewind record 可 durable 半边**。001 整页仍缺 Host / per-file。

**最终验收：`ACCEPT`。** focused 5/5；001-C 回归 10/10；`ARCHITECTURE_VALID`。001 整页仍 `incomplete/blocked`。

## 1. 功能与目标

同一 `rewindId` 至多一行 `kind="rewind-entry"`。调用方给出 store + owner + id + 001-C `command`（**不带 current record**）。本刀读行或 `record=null`，再 001-C，再 CAS。

- 根闭集：`store`、`runtimeOwner`、`rewindId`、`command`、`idempotencyKey`
- `runtimeOwner` 闭集 `{appId,ownerSubjectId}`
- `rewindId` 规则同 owner part（1..256 UTF-8，无 NUL）
- `command` 闭集：bare `{kind}`=`prepare-rewind|request-approval|begin-dispatch|mark-unknown`；或 `{kind:"settle-rewind",outcome:"completed"|"failed"}`
- extra-key / 非法 store：`REWIND_INPUT_INVALID`，写 0
- 无行：`record=null` 再调 001-C（只允许 `prepare-rewind`）
- 有行：envelope.record 作为 001-C `record`
- 001-C 错误原样返回，写 0
- 同 key + 同 command replay：写 0
- 同 key 异 command：`IDEMPOTENCY_CONFLICT`
- Store `REVISION_CONFLICT` 且非 replay：`REWIND_STALE_REVISION`（不得挪用 `REWIND_STALE_PROPOSAL`）
- envelope `{schemaVersion:1, owner, rewindId, record, lastCommand:{idempotencyKey,command}}`
- `lastCommand.command` 必须能放下 `settle-rewind`+`outcome`
- `codecId="rewind-entry-v1"`
- 成功 `rewindRef={kind:"rewind", id:rewindId, revision:record.revision}`
- 不 import `host/`、`storage/`、`session/**`、`agent/**`、`character/**`
- 不读、不写 `checkpoint-entry`
- 无 `Date`；不发明 digest；CAS fingerprint 只走 `computeAtomicCommitFingerprint`

成功 `{status:"ok", value:{ record, rewindRef, storeRevision }}`。

### 1.1 非目标

Host apply；per-file；ITEM-10；改 001-C / 001-E 产品；001 整页。

## 2. 必要背景与系统边界

ITEM-16 独占 `checkpoint/**`。application 只许 kernel / 同域 domain。不写文件正文。不依赖 checkpoint persist 行。

## 3. 架构位置与调用链

```text
persistRewindV1({ store, runtimeOwner, rewindId, command, idempotencyKey })
→ get kind=rewind-entry / id=rewindId
→ transitionRewindV1({ record, command })
→ store.commit
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-C.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-F.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/checkpoint/application/persist-rewind.ts
packages/sdk/test/fixtures/item-16/persist-rewind.v1.json
packages/sdk/test/item-16/p0/persist-rewind.test.ts
```

fixture `FX-ITEM-16-012`。禁止占用 `FX-ITEM-16-001`～`011`。

## 5. Contract

### CTR-ITEM-16-017

**Surface：** `packages/sdk/src/checkpoint/application/persist-rewind.ts#persistRewindV1`。无 public export。

**输入 / 输出：** store + owner + id + command + key → `{ record, rewindRef, storeRevision }`。

**稳定错误：** `REWIND_INPUT_INVALID`、`REWIND_INVALID_TRANSITION`、`IDEMPOTENCY_CONFLICT`、`REWIND_STALE_REVISION`。

**Mock / 消费方：** focused `FX-ITEM-16-012`。不要冻 001 整页。

**版本：** `1`。Host / per-file / 001 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。只写一行。无 `Date`。

## 7. 验收

`persist-rewind.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-012",contractVersion:1,cases:[...]}`。至少：`prepare-rewind` 落盘 `prepared`；extra-key 写 0。组合测试再覆盖：request-approval → `awaiting_approval`；同 key replay 写 0；终态再 settle=`REWIND_INVALID_TRANSITION`；001-C 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/persist-rewind.test.ts packages/sdk/test/item-16/p0/rewind-state.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 Host / per-file / 001 整页，或把 16-001 / 13-004 / 10-002 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
