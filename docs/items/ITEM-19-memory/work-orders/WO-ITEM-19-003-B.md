# WO-ITEM-19-003-B Memory get by exact ref

> 本页是 ACT-ITEM-19-003 的 **003-B** 唯一开工入口。实现者只读本页、CTR-ITEM-19-026、已验收 003-A。这是一份可独立观察的组合切片：按 exact `memoryRef` 从 AtomicStore 读回 003-A persist-intent。**不得把 19-001 / 19-002 / 19-003 整页标 ready。** 不得 purge、不得 list/query、不得编解码 cursor、不得冻 001-K、不得改 003-A 产品。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-003` 切片 `19-003-B` / `CTR-ITEM-19-026` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Application `getMemoryWriteV1`：exact ref → persist-intent。**不覆盖** MemorySnapshot、purge、list、query、002 ports、003 整页 |
| 已完成前置 | `WO-ITEM-19-003-A` `done/accepted` |
| 直接后继 | [`WO-ITEM-19-003-C`](./WO-ITEM-19-003-C.md)。001 / 002 / 003 整页仍 blocked。不得冻 001-K。不得把 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 003-A codec + AtomicStore `get`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 003-A persist-intent 落盘 | **closed** |
| `02` public MemorySnapshot / createdAt | **out of scope** |
| `03` purge / list cursor / query | **out of scope** |
| `04` 19-001 / 002 / 003 整页 | **out of scope** |

本页关闭 003 leftover 的 **exact-ref get 半边**。003 整页仍 blocked。

**最终验收：`ACCEPT`。** focused 8/8；003-A 回归 7/7；`ARCHITECTURE_VALID`。003 整页仍 `incomplete/blocked`。

## 1. 功能与目标

调用方给出 store + Runtime owner + exact `memoryRef`。本刀只读，按闭集核验后 `store.get` 一行。

- 根闭集：`store`、`runtimeOwner`、`memoryRef`
- 禁止键：`execute` / `path` / `cursor` / `permissionSnapshot` / `createdAt` / `updatedAt` / `queryFingerprint` / `owner` / `appId` / `subjectId` / `ownerFingerprint` / `current` / `latest` / `command` / `create` / `update`
- `store` 必须有 `get`。不要求 `commit`
- extra-key / 非法 store / 非法 owner / 非法 ref：`MEMORY_INVALID_INPUT`，get=0
- `memoryRef` 闭集 `{kind,id,revision}`：`kind="memory"`；`id` 与 001-OWNER 同构（UTF-8 `1..256`、`ID_PATTERN`）；`revision` 整数 `1..2147483647`，禁 `-0`
- `kind="memory-entry"`，`codecId="memory-entry-v1"`，复用 003-A `MEMORY_ENTRY_STORE_CODEC`，不发明第二 codec
- `store.get({ owner: runtimeOwner, kind, id: memoryRef.id, codec })`
- 无行：`MEMORY_NOT_FOUND`
- 行在，但 `persistIntent.owner` 与 `runtimeOwner` 不是 sameOwner（`appId`+`ownerSubjectId` 精确相等）：`MEMORY_SCOPE_DENIED`
- 行在，但 `memoryRef.revision !== persistIntent.revision`，或 envelope `memoryRef.id/kind/revision` 与 persist-intent / 请求 id 对不上：`MEMORY_NOT_FOUND`。**禁止 silent latest**
- Store `get` 抛错：`MEMORY_INVALID_INPUT`
- 不 persist、不 `commit`、不调 001-OWNER / 001-INPUT
- 不 import `host/` 路径、`storage/`、`session/**`、`agent/**`
- 无 `Date`；不返回 `createdAt` / `updatedAt`；不投影 public MemorySnapshot

成功 `{status:"ok", value:{ persistIntent, memoryRef, storeRevision }}`。`memoryRef` 取 envelope 已存 ref；`storeRevision` 取 Store 行 `ref.revision`。

### 1.1 非目标

purge；list；query；cursor codec；MemorySnapshot；改 003-A 产品；003 整页。

## 2. 必要背景与系统边界

ITEM-19 独占 `memory/**` 与 `test/item-19/**`。`memory/application` 只许同域 domain/application/ports 或 kernel。Store Port 来自 `kernel/store.js`。跨 owner 的 Store miss 与缺行不可区分，一律 `MEMORY_NOT_FOUND`，不得探测其他 owner。

## 3. 架构位置与调用链

```text
getMemoryWriteV1({ store, runtimeOwner, memoryRef })
→ 闭集核验
→ store.get memory-entry / memory-entry-v1
→ owner / exact revision 核验
→ persistIntent + memoryRef + storeRevision
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-003.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-003-A.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-003-B.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/memory/application/get-memory.ts
packages/sdk/test/fixtures/item-19/get-memory.v1.json
packages/sdk/test/item-19/p0/get-memory.test.ts
```

禁止改 001 / 002 / 003 整页页首为 ready；禁止改 003-A 产品。fixture `FX-ITEM-19-022`。禁止占用 `FX-ITEM-19-001`～`021`。

## 5. Contract

### CTR-ITEM-19-026

**Surface：** `packages/sdk/src/memory/application/get-memory.ts#getMemoryWriteV1`。无 public export。

**输入 / 输出：** store + runtimeOwner + exact memoryRef → persistIntent + memoryRef + storeRevision。

**稳定错误：** `MEMORY_INVALID_INPUT`、`MEMORY_NOT_FOUND`、`MEMORY_SCOPE_DENIED`。不发 `MEMORY_REVISION_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-19-022`。不要冻 003 整页。

**版本：** `1`。MemorySnapshot / purge / list / query / 003 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host 发网。N/A：secret。只读 AtomicStore 一行。无 `Date`。不写。跨 owner miss = `MEMORY_NOT_FOUND`。

## 7. 验收

`get-memory.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-022",contractVersion:1,cases:[...]}`。至少：create 后 get 回同一 persistIntent；缺行 `MEMORY_NOT_FOUND`；extra-key `MEMORY_INVALID_INPUT` 且 get=0。组合测试再覆盖：update 后按旧 revision get 不得 silent latest；异 runtimeOwner get=`MEMORY_NOT_FOUND`；003-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/get-memory.test.ts packages/sdk/test/item-19/p0/persist-memory.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 MemorySnapshot / purge / list / query / 003 整页，或把 19-001 / 19-003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 / 002 / 003 整页保持 blocked。
