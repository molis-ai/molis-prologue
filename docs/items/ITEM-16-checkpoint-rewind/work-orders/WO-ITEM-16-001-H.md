# WO-ITEM-16-001-H Rewind get by exact ref

> 本页是 ACT-ITEM-16-001 的 **001-H** 唯一开工入口。实现者只读本页、CTR-ITEM-16-019、已验收 001-F。这是一份可独立观察的组合切片：按 exact `rewindRef` 从 AtomicStore 读回 001-F record。**不得把 16-001 整页标 ready。** 不得 list、不得编解码 cursor、不得投影 public snapshot。不得改 001-A～G 产品。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-16` / `ACT-ITEM-16-001` 切片 `16-001-H` / `CTR-ITEM-16-019` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Application `getRewindV1`：exact ref → record。**不覆盖** list、snapshot、Host、001 整页 |
| 已完成前置 | `WO-ITEM-16-001-F` `done/accepted` |
| 直接后继 | 001 / 002 整页仍 blocked。不得把 13-004 / 12-005 / 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 001-F codec + AtomicStore `get` + 001-G 姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-F persist record | **closed** |
| `02` public RewindSnapshot / createdAt | **out of scope** |
| `03` list cursor / per-file | **out of scope** |
| `04` 16-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **rewind exact-ref get 半边**。001 整页仍缺 Host / per-file。

**最终验收：`ACCEPT`。** focused 6/6；001-F 回归 5/5；`ARCHITECTURE_VALID`。001 整页仍 `incomplete/blocked`。

## 1. 功能与目标

调用方给出 store + Runtime owner + exact `rewindRef`。本刀只读。

- 根闭集：`store`、`runtimeOwner`、`rewindRef`
- `store` 必须有 `get`。不要求 `commit`
- extra-key / 非法 store / 非法 owner / 非法 ref：`REWIND_INPUT_INVALID`，get=0
- `rewindRef` 闭集 `{kind,id,revision}`：`kind="rewind"`；id 规则同 001-F owner part（1..256 UTF-8，无 NUL）；revision 为安全整数 `>=1`，禁 `-0`
- 复用 001-F `REWIND_ENTRY_STORE_CODEC`，`kind="rewind-entry"`，不发明第二 codec
- `store.get({ owner: runtimeOwner, kind, id: rewindRef.id, codec })`
- 无行：`REWIND_NOT_FOUND`
- 行在，但 envelope.owner 与 `runtimeOwner` 不是 sameOwner：`REWIND_INPUT_INVALID`
- 行在，但 `rewindRef.revision !== record.revision`，或 id 对不上：`REWIND_NOT_FOUND`。**禁止 silent latest**
- Store `get` 抛错：`REWIND_INPUT_INVALID`
- 不 persist、不 `commit`、不调 001-C
- 不 import `host/`、`storage/`、`session/**`、`agent/**`、`character/**`
- 无 `Date`；不投影 public RewindSnapshot
- 不发明 `REWIND_SCOPE_DENIED`。不发 `REWIND_STALE_PROPOSAL`。跨 owner Store miss = `REWIND_NOT_FOUND`

成功 `{status:"ok", value:{ record, rewindRef, storeRevision }}`。`rewindRef`=`{kind:"rewind", id:envelope.rewindId, revision:record.revision}`。

### 1.1 非目标

list；cursor；Host；改 001-F / 001-G 产品；001 整页。

## 2. 必要背景与系统边界

ITEM-16 独占 `checkpoint/**`。跨 owner Store miss 与缺行不可区分，一律 `REWIND_NOT_FOUND`。

## 3. 架构位置与调用链

```text
getRewindV1({ store, runtimeOwner, rewindRef })
→ 闭集核验
→ store.get rewind-entry / rewind-entry-v1
→ owner / exact revision 核验
→ record + rewindRef + storeRevision
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-16-checkpoint-rewind/contract.md
docs/items/ITEM-16-checkpoint-rewind/behavior.md
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-F.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-H.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/checkpoint/application/get-rewind.ts
packages/sdk/test/fixtures/item-16/get-rewind.v1.json
packages/sdk/test/item-16/p0/get-rewind.test.ts
```

禁止改 001 整页页首为 ready；禁止改 001-A～G 产品。fixture `FX-ITEM-16-014`。禁止占用 `FX-ITEM-16-001`～`013`。

## 5. Contract

### CTR-ITEM-16-019

**Surface：** `packages/sdk/src/checkpoint/application/get-rewind.ts#getRewindV1`。无 public export。

**输入 / 输出：** store + runtimeOwner + exact rewindRef → record + rewindRef + storeRevision。

**稳定错误：** `REWIND_INPUT_INVALID`、`REWIND_NOT_FOUND`。不发 `REWIND_STALE_REVISION` / `REWIND_STALE_PROPOSAL`。

**Mock / 消费方：** focused `FX-ITEM-16-014`。不要冻 001 整页。

**版本：** `1`。RewindSnapshot / list / Host / 001 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。只读一行。无 `Date`。不写。跨 owner miss = `REWIND_NOT_FOUND`。

## 7. 验收

`get-rewind.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-16-014",contractVersion:1,cases:[...]}`。至少：prepare-rewind 后 get 回同一 record；缺行 `REWIND_NOT_FOUND`；extra-key `REWIND_INPUT_INVALID` 且 get=0。组合测试再覆盖：request-approval 后按旧 revision get 不得 silent latest；异 runtimeOwner get=`REWIND_NOT_FOUND`；001-F 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/get-rewind.test.ts packages/sdk/test/item-16/p0/persist-rewind.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 RewindSnapshot / list / Host / 001 整页，或把 16-001 / 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
