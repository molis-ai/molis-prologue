# WO-ITEM-18-003-D Character delete persist-intent store

> 本页是 ACT-ITEM-18-003 的 **003-D** 唯一开工入口。实现者只读本页、CTR-ITEM-18-025、已验收 001-DELETE 与 003-A。这是一份可独立观察的组合切片：先 001-DELETE，再把 `tombstoned` persist-intent CAS 进同一 `character-entry` 行。**不得把 18-001 / 18-002 / 18-003 整页标 ready。** 不得 disable、不得 catalog、不得冻 001-K。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-003` 切片 `18-003-D` / `CTR-ITEM-18-025` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Application `persistCharacterDeleteV1`：DELETE → AtomicStore CAS。**不覆盖** disable、catalog、003 整页 |
| 已完成前置 | `WO-ITEM-18-001-DELETE` / `WO-ITEM-18-003-A` `done/accepted` |
| 直接后继 | [`WO-ITEM-18-003-E`](./WO-ITEM-18-003-E.md) 已 `done`。001 / 002 / 003 整页仍 blocked |
| 迁移分类 | `适配复用` 001-DELETE + 003-A codec 扩 `delete`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-DELETE persist-intent | **closed** |
| `02` 003-A character-entry codec | **closed**（本刀只扩 `lastCommand.command` 含 `delete`） |
| `03` disable / catalog | **out of scope** |
| `04` 18-001 / 003 整页 | **out of scope** |

本页关闭 003 leftover 的 **单条 tombstone 可 durable 半边**。003 整页仍 blocked。

**最终验收：`ACCEPT`。** focused 5/5；003-A 回归 6/6；001-DELETE 回归 6/6；`ARCHITECTURE_VALID`。003 整页仍 `incomplete/blocked`。

## 1. 功能与目标

调用方给出 store + 001-DELETE 输入（**不带 `current`**）。本刀从 Store 读 current，再 DELETE，再 CAS。

- 根闭集：`store`、`runtimeOwner`、`command`、`delete`
- `command` 必须是 `"delete"`
- 禁止键同 001-DELETE，外加 `current`
- `store` 必须有 `get` / `commit`
- extra-key / 非法 store：`CHARACTER_INPUT_INVALID`，写 0
- id=`delete.characterRef.id`；无行 → `CHARACTER_INPUT_INVALID`
- 有行：envelope 还原成 DELETE `current` 再调 001-DELETE
- DELETE 错误原样返回，写 0
- 同 key + 同 fingerprint replay：写 0
- 成功 CAS：`expectedRevision`=stored ref.revision
- envelope 同 003-A，但 `lastCommand.command="delete"`
- 成功 `characterRef.revision`=`persistIntent.revision`
- Store `REVISION_CONFLICT` → `CHARACTER_STALE_REVISION`
- 不 import `host/`、`storage/`、`session/**`、`agent/**`、`memory/**`
- 无 `Date`；不 disable

成功 `{status:"ok", value:{ persistIntent, characterRef, storeRevision }}`。

### 1.1 非目标

disable；catalog；改 001-DELETE 产品行为；003 整页。

## 2. 必要背景与系统边界

必须沿用 `kind="character-entry"` / `codecId="character-entry-v1"`。003-A codec 只扩 command 字面。

## 3. 架构位置与调用链

```text
persistCharacterDeleteV1({ store, runtimeOwner, command:"delete", delete })
→ get character-entry
→ 001-DELETE（带 current）
→ store.commit
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-DELETE.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-003.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-003-D.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/character/application/persist-character.ts
packages/sdk/src/character/application/persist-delete.ts
packages/sdk/test/fixtures/item-18/persist-delete.v1.json
packages/sdk/test/item-18/p0/persist-delete.test.ts
```

fixture `FX-ITEM-18-019`。禁止占用 `FX-ITEM-18-001`～`018`。

## 5. Contract

### CTR-ITEM-18-025

**Surface：** `packages/sdk/src/character/application/persist-delete.ts#persistCharacterDeleteV1`。无 public export。

**输入 / 输出：** store + DELETE 输入（无 current）→ tombstone persistIntent + characterRef + storeRevision。

**稳定错误：** DELETE 码 + `CHARACTER_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-18-019`。不要冻 003 整页。

**版本：** `1`。disable / 003 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host 发网。N/A：secret。只写一行。无 `Date`。

## 7. 验收

`persist-delete.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-019",contractVersion:1,cases:[...]}`。至少：create 后 delete 落盘 tombstone；extra-key 写 0。组合测试再覆盖：同 key replay 写 0；旧 revision get=`CHARACTER_NOT_FOUND`；003-A / 001-DELETE 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/persist-delete.test.ts packages/sdk/test/item-18/p0/persist-character.test.ts packages/sdk/test/item-18/p0/delete-cas.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 disable / 003 整页，或把 18-001 / 18-003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 / 003 整页保持 blocked。
