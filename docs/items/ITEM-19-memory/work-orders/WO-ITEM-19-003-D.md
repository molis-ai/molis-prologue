# WO-ITEM-19-003-D Memory delete persist-intent store

> 本页是 ACT-ITEM-19-003 的 **003-D** 唯一开工入口。实现者只读本页、CTR-ITEM-19-029、已验收 001-DELETE 与 003-A。这是一份可独立观察的组合切片：先 001-DELETE，再把 `tombstoned` persist-intent CAS 进同一 `memory-entry` 行。**不得把 19-001 / 19-002 / 19-003 整页标 ready。** 不得 purge、不得 scope-delete、不得冻 001-K。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-003` 切片 `19-003-D` / `CTR-ITEM-19-029` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Application `persistMemoryDeleteV1`：DELETE → AtomicStore CAS。**不覆盖** purge、scope-delete、002 ports、003 整页 |
| 已完成前置 | `WO-ITEM-19-001-DELETE` / `WO-ITEM-19-003-A` `done/accepted` |
| 直接后继 | 001 / 002 / 003 整页仍 blocked。不得冻 001-K |
| 迁移分类 | `适配复用` 001-DELETE + 003-A codec 扩 `delete`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-DELETE persist-intent | **closed** |
| `02` 003-A memory-entry codec | **closed**（本刀只扩 `lastCommand.command` 含 `delete`） |
| `03` purge / scope-delete | **out of scope** |
| `04` 19-001 / 003 整页 | **out of scope** |

本页关闭 003 leftover 的 **单条 tombstone 可 durable 半边**。003 整页仍 blocked。

**最终验收：`ACCEPT`。** focused 5/5；003-A 回归 7/7；001-DELETE 回归 7/7；`ARCHITECTURE_VALID`。003 整页仍 `incomplete/blocked`。

## 1. 功能与目标

调用方给出 store + 001-DELETE 输入（**不带 `current`**）。本刀从 Store 读 current，再 DELETE，再 CAS。

- 根闭集：`store`、`runtimeOwner`、`command`、`scope`、`delete`，可选 `characterOwner` / `sessionOwner`
- `command` 必须是 `"delete"`
- 禁止键同 001-DELETE，外加 `current`（本刀自己 load）
- `store` 必须有 `get` / `commit`
- extra-key / 非法 store：`MEMORY_INVALID_INPUT`，DELETE=0，写 0
- id=`delete.memoryRef.id`；无行 → `MEMORY_INVALID_INPUT`，写 0
- 有行：envelope 还原成 DELETE `current` 再调 001-DELETE
- DELETE 错误原样返回，写 0
- 同 key + 同 fingerprint replay：写 0，交回 stored persistIntent
- 成功 CAS：`expectedRevision`=stored ref.revision
- envelope 同 003-A，但 `lastCommand.command="delete"`，`persistIntent` 为 001-DELETE 产物
- 成功 `memoryRef.revision`=`persistIntent.revision`（tombstone 版）
- Store `REVISION_CONFLICT` → `MEMORY_REVISION_CONFLICT`
- 不 import `host/`、`storage/`、`session/**`、`agent/**`
- 无 `Date`；不 purge

成功 `{status:"ok", value:{ persistIntent, memoryRef, storeRevision }}`。

### 1.1 非目标

purge；scope-delete；改 001-DELETE 产品行为；003 整页。

## 2. 必要背景与系统边界

ITEM-19 独占 `memory/**`。必须沿用 `kind="memory-entry"` / `codecId="memory-entry-v1"`，否则 get/list 读不到 tombstone。003-A codec 只扩 command 字面，不改 create/update 行为。

## 3. 架构位置与调用链

```text
persistMemoryDeleteV1({ store, runtimeOwner, command:"delete", scope, delete, ... })
→ get memory-entry
→ 001-DELETE（带 current）
→ store.commit
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-DELETE.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-003.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-003-D.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/memory/application/persist-memory.ts
packages/sdk/src/memory/application/persist-delete.ts
packages/sdk/test/fixtures/item-19/persist-delete.v1.json
packages/sdk/test/item-19/p0/persist-delete.test.ts
```

禁止改 001 / 003 整页页首为 ready。fixture `FX-ITEM-19-025`。禁止占用 `FX-ITEM-19-001`～`024`。

## 5. Contract

### CTR-ITEM-19-029

**Surface：** `packages/sdk/src/memory/application/persist-delete.ts#persistMemoryDeleteV1`。无 public export。

**输入 / 输出：** store + DELETE 输入（无 current）→ tombstone persistIntent + memoryRef + storeRevision。

**稳定错误：** DELETE 码 + `MEMORY_INVALID_INPUT`。

**Mock / 消费方：** focused `FX-ITEM-19-025`。不要冻 003 整页。

**版本：** `1`。purge / 003 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host 发网。N/A：secret。只写 AtomicStore 一行。无 `Date`。

## 7. 验收

`persist-delete.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-025",contractVersion:1,cases:[...]}`。至少：create 后 delete 落盘 tombstone；extra-key 写 0。组合测试再覆盖：同 key replay 写 0；旧 revision get=`MEMORY_NOT_FOUND`；003-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/persist-delete.test.ts packages/sdk/test/item-19/p0/persist-memory.test.ts packages/sdk/test/item-19/p0/delete-cas.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 purge / 003 整页，或把 19-001 / 19-003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 / 003 整页保持 blocked。
