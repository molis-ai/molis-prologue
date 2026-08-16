# WO-ITEM-27-001-D Collection-state domain（9 字面，无 reducer）

> 本页是 ACT-ITEM-27-001 的 **001-D** 唯一开工入口。实现者只读本页、CTR-ITEM-27-017、以及 `AppDataCollectionState` 9 字面。不得从 001 collection reducer、008 Host 或 009 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-27` / `ACT-ITEM-27-001` 切片 `27-001-D` / `CTR-ITEM-27-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `classifyAppDataCollectionStateV1`：闭集 `{ collectionState }`。**不覆盖** collection reducer、转移表、Host、008 / 009 整页 |
| 已完成前置 | `WO-ITEM-27-001` / `001-A`～`001-C` `done/accepted`。本刀不调用它们，也不改 `collection.ts` |
| 直接后继 | 008 / 009 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `全新实现` collection state 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `AppDataCollectionState` 9 字面 | **closed**（本页收窄到 `APP_DATA_COLLECTION_INVALID`） |
| `02` collection reducer / 转移表 | **out of scope**（001） |
| `03` Host / 008 整页 | **out of scope** |
| `04` 009 整页 / 12-005 / 07-009 / 10-002 / 08-004 | **out of scope** |

**最终验收：`ACCEPT`。** focused 15/15；001-C 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。008 / 009 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 collection reducer / 转移表 / Host。不得把 008 / 009 整页标 ready。未知字面（含 `active` 与 `ready-with-quarantine`）与 extra-key 只发 `APP_DATA_COLLECTION_INVALID`。

## 1. 功能与目标

给 AppDataCollectionState 一条同步 Domain 分类：closed `{ collectionState }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：

- `collectionState ∈ registered | migration_required | migrating | ready | ready_with_quarantine | failed | purging | reconciliation_required | purged`
- 本切片把未知字面钉到已有码 `APP_DATA_COLLECTION_INVALID`，不发明 `APP_DATA_COLLECTION_STATE_INVALID`
- 本切片不实现转移表
- `active` / `deleted` / `ready-with-quarantine` 非法

extra-key / 缺字段 / 未知字面 / 禁止键 `state` / `dataClass` / `quarantinePolicy` / `collectionId` / `fingerprint` / `callback` / `execute` / `schema` / `digest` → `APP_DATA_COLLECTION_INVALID`。

成功 `{ status:"ok", value:{ collectionState } }`，递归 freeze。

输入键钉 `{ collectionState }`，避免撞 001-C `{ state }`。

### 1.1 非目标

001 reducer；001-A～C；008 Host；009 public。

## 2. 必要背景与系统边界

`AppDataCollectionState` 已写死 9 字面。001 reducer 只把 `state` 当字段。本刀抽出独立 classify，不改 `collection.ts`。

ITEM-27 独占 `packages/sdk/src/app-data/**` 与 `packages/sdk/test/item-27/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyAppDataCollectionStateV1({ collectionState })
→ decode 闭集
→ 9 字面之一
→ frozen { collectionState } 或 APP_DATA_COLLECTION_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `collection.ts` / `record-state.ts` / application / Host。

### 3.1 只读 accepted source

`AppDataCollectionState`；001 error catalog。禁止发明 `APP_DATA_COLLECTION_STATE_INVALID`。禁止占用 `FX-ITEM-27-001`～`035`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-001.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-001-D.md
packages/sdk/src/app-data/domain/collection-state.ts
packages/sdk/test/item-27/fixtures/collection-state.v1.json
packages/sdk/test/item-27/collection-state.test.ts
```

禁止改 008 / 009 整页页首为 ready；禁止改 `collection.ts` / 001-A～C 产品文件。

root 闭集：`collectionState`。

## 5. Contract

### CTR-ITEM-27-017

**Surface：** `packages/sdk/src/app-data/domain/collection-state.ts#classifyAppDataCollectionStateV1`。无 public export。

**输入 / 输出：** closed `{ collectionState }` → frozen `{ collectionState }` 或 `{ status:"error", code }`。

**稳定错误：** `APP_DATA_COLLECTION_INVALID`。本切片不发 Host 码。

**Mock / 消费方：** focused `FX-ITEM-27-036`。后继 001 collection parser。Memory ≠ Host。

**版本：** `1`。把 collection reducer / 008 / 009 整页放进本切片，或把 008 / 009 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。不实现转移表。

## 7. 验收

`collection-state.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-27-036",contractVersion:1,cases:[...]}`。至少：9 字面各合法、未知字面非法（含 `active` 与 `ready-with-quarantine`）、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-27/collection-state.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-27/record-state.test.ts
git diff --check -- packages/sdk/src/app-data/domain/collection-state.ts packages/sdk/test/item-27/fixtures/collection-state.v1.json packages/sdk/test/item-27/collection-state.test.ts
```

DoD：仅本切片；reducer / Host=0；008 / 009 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 collection reducer / Host，或把 008 / 009 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 008 / 009 整页页首。
