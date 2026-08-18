# WO-ITEM-16-001-J Rewind session index persist

> 本页是 ACT-ITEM-16-001 的 **001-J** 唯一开工入口。实现者只读本页、CTR-ITEM-16-021、已验收 001-F。这是一份可独立观察的组合切片：在已有 `rewind-entry` 旁 CAS 一行 session/target-checkpoint 索引。**不得把 16-001 整页标 ready。** 不得 list、不得编解码 cursor、不得 Host apply。不得改 001-A～I 产品。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-J` / `CTR-ITEM-16-021` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Application `persistRewindSessionIndexV1`：001-F 行存在后再写索引。**不覆盖** list、Host、001 整页 |
| 已完成前置 | `WO-ITEM-16-001-F` `done/accepted` |
| 直接后继 | 001 / 002 整页仍 blocked。不得把 13-004 / 12-005 / 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 001-I 姿势 + CTR-ITEM-16-003 ExactRef；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-F persist record | **closed** |
| `02` list cursor / session 过滤 | **out of scope** |
| `03` Host apply / per-file | **out of scope** |
| `04` 16-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **rewind session/target 索引可 durable 半边**。001 整页仍缺 Host / per-file / list。

**最终验收：`ACCEPT`。** focused 6/6；001-F 回归 5/5；001-H 回归 6/6；`ARCHITECTURE_VALID`。001 整页仍 `incomplete/blocked`。

## 1. 功能与目标

同一 `rewindId` 至多一行 `kind="rewind-session-index"`。调用方给出 store + owner + id + 已冻 ExactRef。本刀确认 001-F 行存在，再 CAS 索引。

- 根闭集：`store`、`runtimeOwner`、`rewindId`、`sessionRef`、`targetCheckpointRef`、`idempotencyKey`
- `sessionRef` 闭集 `{kind,id,revision}`：`kind="session"`
- `targetCheckpointRef` 闭集 `{kind,id,revision}`：`kind="checkpoint"`
- id 规则同 owner part（1..256 UTF-8，无 NUL）；revision 安全整数 `>=1`，禁 `-0`
- extra-key / 非法 store / 非法 ref：`REWIND_INPUT_INVALID`，写 0
- 无 `rewind-entry` 行：`REWIND_NOT_FOUND`，写 0
- 无索引行：写入
- 同 key + 同 refs replay：写 0
- 同 key 异 refs：`IDEMPOTENCY_CONFLICT`
- 已有索引且非 replay：`REWIND_STALE_REVISION`（不可换绑）
- envelope `{schemaVersion:1, owner, rewindId, sessionRef, targetCheckpointRef, lastCommand:{idempotencyKey}}`
- `codecId="rewind-session-index-v1"`
- 成功 `rewindRef` 取 001-F 行 `{kind:"rewind", id:rewindId, revision:record.revision}`
- 不 import `host/`、`storage/`、`session/**`、`agent/**`、`character/**`
- 不改 `rewind-entry` codec
- 无 `Date`；不发明 digest；CAS fingerprint 只走 `computeAtomicCommitFingerprint`
- 不 list

成功 `{status:"ok", value:{ rewindRef, sessionRef, targetCheckpointRef, storeRevision }}`。

### 1.1 非目标

list；Host；改 001-F / 001-I 产品；001 整页。

## 2. 必要背景与系统边界

CTR-ITEM-16-003 preview 已要求 `sessionRef` / `targetCheckpointRef`。001-F envelope 没有这两键。ITEM-16 独占 `checkpoint/**`。

## 3. 架构位置与调用链

```text
persistRewindSessionIndexV1({ store, runtimeOwner, rewindId, sessionRef, targetCheckpointRef, idempotencyKey })
→ get kind=rewind-entry / id=rewindId
→ get kind=rewind-session-index / id=rewindId
→ store.commit index
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-F.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-J.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/checkpoint/application/persist-rewind-session-index.ts
packages/sdk/test/fixtures/item-16/persist-rewind-session-index.v1.json
packages/sdk/test/item-16/p0/persist-rewind-session-index.test.ts
```

禁止改 001 整页页首为 ready；禁止改 001-A～I 产品。fixture `FX-ITEM-16-016`。禁止占用 `FX-ITEM-16-001`～`015`。

## 5. Contract

### CTR-ITEM-16-021

**Surface：** `packages/sdk/src/checkpoint/application/persist-rewind-session-index.ts#persistRewindSessionIndexV1`。无 public export。

**输入 / 输出：** store + owner + id + sessionRef + targetCheckpointRef + key → `{ rewindRef, sessionRef, targetCheckpointRef, storeRevision }`。

**稳定错误：** `REWIND_INPUT_INVALID`、`REWIND_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`REWIND_STALE_REVISION`。

**Mock / 消费方：** focused `FX-ITEM-16-016`。不要冻 001 整页。不要冻 list。

**版本：** `1`。list / Host / 001 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。只写一行索引。无 `Date`。

## 7. 验收

`persist-rewind-session-index.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-016",contractVersion:1,cases:[...]}`。至少：001-F prepare 后索引落盘；缺 001-F 行 `REWIND_NOT_FOUND`；extra-key 写 0。组合测试再覆盖：同 key replay 写 0；已绑再换 session=`REWIND_STALE_REVISION`；001-F / 001-H 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/persist-rewind-session-index.test.ts packages/sdk/test/item-16/p0/persist-rewind.test.ts packages/sdk/test/item-16/p0/get-rewind.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 list / Host / 001 整页，或把 16-001 / 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
