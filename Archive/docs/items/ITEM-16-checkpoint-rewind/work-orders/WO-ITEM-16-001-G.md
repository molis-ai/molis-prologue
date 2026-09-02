# WO-ITEM-16-001-G Checkpoint get by exact ref

> 本页是 ACT-ITEM-16-001 的 **001-G** 唯一开工入口。实现者只读本页、CTR-ITEM-16-018、已验收 001-E。这是一份可独立观察的组合切片：按 exact `checkpointRef` 从 AtomicStore 读回 001-E record。**不得把 16-001 整页标 ready。** 不得 list、不得编解码 cursor、不得投影 public snapshot。不得改 001-A～F 产品。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-G` / `CTR-ITEM-16-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Application `getCheckpointV1`：exact ref → record。**不覆盖** list、snapshot、Host、001 整页 |
| 已完成前置 | `WO-ITEM-16-001-E` `done/accepted` |
| 直接后继 | 001 / 002 整页仍 blocked。不得把 13-004 / 12-005 / 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 001-E codec + AtomicStore `get` + 18-003-B 姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-E persist record | **closed** |
| `02` public CheckpointSnapshot / createdAt | **out of scope** |
| `03` list cursor / session 索引 | **out of scope** |
| `04` 16-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **exact-ref get 半边**。001 整页仍缺 Host / per-file。

**最终验收：`ACCEPT`。** focused 6/6；001-E 回归 5/5；`ARCHITECTURE_VALID`。001 整页仍 `incomplete/blocked`。

## 1. 功能与目标

调用方给出 store + Runtime owner + exact `checkpointRef`。本刀只读。

- 根闭集：`store`、`runtimeOwner`、`checkpointRef`
- `store` 必须有 `get`。不要求 `commit`
- extra-key / 非法 store / 非法 owner / 非法 ref：`CHECKPOINT_INPUT_INVALID`，get=0
- `checkpointRef` 闭集 `{kind,id,revision}`：`kind="checkpoint"`；id 规则同 001-E owner part（1..256 UTF-8，无 NUL）；revision 为安全整数 `>=1`，禁 `-0`
- 复用 001-E `CHECKPOINT_ENTRY_STORE_CODEC`，`kind="checkpoint-entry"`，不发明第二 codec
- `store.get({ owner: runtimeOwner, kind, id: checkpointRef.id, codec })`
- 无行：`CHECKPOINT_NOT_FOUND`
- 行在，但 envelope.owner 与 `runtimeOwner` 不是 sameOwner：`CHECKPOINT_INPUT_INVALID`
- 行在，但 `checkpointRef.revision !== record.revision`，或 id 对不上：`CHECKPOINT_NOT_FOUND`。**禁止 silent latest**
- Store `get` 抛错：`CHECKPOINT_INPUT_INVALID`
- 不 persist、不 `commit`、不调 001-B
- 不 import `host/`、`storage/`、`session/**`、`agent/**`、`character/**`
- 无 `Date`；不投影 public CheckpointSnapshot
- 不发明 `CHECKPOINT_SCOPE_DENIED`。跨 owner Store miss = `CHECKPOINT_NOT_FOUND`

成功 `{status:"ok", value:{ record, checkpointRef, storeRevision }}`。`checkpointRef`=`{kind:"checkpoint", id:envelope.checkpointId, revision:record.revision}`。

### 1.1 非目标

list；cursor；Host；改 001-E 产品；001 整页。

## 2. 必要背景与系统边界

ITEM-16 独占 `checkpoint/**`。跨 owner Store miss 与缺行不可区分，一律 `CHECKPOINT_NOT_FOUND`。

## 3. 架构位置与调用链

```text
getCheckpointV1({ store, runtimeOwner, checkpointRef })
→ 闭集核验
→ store.get checkpoint-entry / checkpoint-entry-v1
→ owner / exact revision 核验
→ record + checkpointRef + storeRevision
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-E.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-G.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/checkpoint/application/get-checkpoint.ts
packages/sdk/test/fixtures/item-16/get-checkpoint.v1.json
packages/sdk/test/item-16/p0/get-checkpoint.test.ts
```

禁止改 001 整页页首为 ready；禁止改 001-A～F 产品。fixture `FX-ITEM-16-013`。禁止占用 `FX-ITEM-16-001`～`012`。

## 5. Contract

### CTR-ITEM-16-018

**Surface：** `packages/sdk/src/checkpoint/application/get-checkpoint.ts#getCheckpointV1`。无 public export。

**输入 / 输出：** store + runtimeOwner + exact checkpointRef → record + checkpointRef + storeRevision。

**稳定错误：** `CHECKPOINT_INPUT_INVALID`、`CHECKPOINT_NOT_FOUND`。不发 `CHECKPOINT_STALE_REVISION`。

**Mock / 消费方：** focused `FX-ITEM-16-013`。不要冻 001 整页。

**版本：** `1`。CheckpointSnapshot / list / Host / 001 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。只读一行。无 `Date`。不写。跨 owner miss = `CHECKPOINT_NOT_FOUND`。

## 7. 验收

`get-checkpoint.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-013",contractVersion:1,cases:[...]}`。至少：begin-capture 后 get 回同一 record；缺行 `CHECKPOINT_NOT_FOUND`；extra-key `CHECKPOINT_INPUT_INVALID` 且 get=0。组合测试再覆盖：finish 后按旧 revision get 不得 silent latest；异 runtimeOwner get=`CHECKPOINT_NOT_FOUND`；001-E 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/get-checkpoint.test.ts packages/sdk/test/item-16/p0/persist-checkpoint.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 CheckpointSnapshot / list / Host / 001 整页，或把 16-001 / 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
