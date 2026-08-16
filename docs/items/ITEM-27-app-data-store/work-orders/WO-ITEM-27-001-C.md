# WO-ITEM-27-001-C Record-state domain（live|tombstone|quarantined，无 reducer）

> 本页是 ACT-ITEM-27-001 的 **001-C** 唯一开工入口。实现者只读本页、CTR-ITEM-27-016、以及 `AppDataRecordState` 三字面。不得从 001 record reducer、008 Host 或 009 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-27` / `ACT-ITEM-27-001` 切片 `27-001-C` / `CTR-ITEM-27-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `classifyAppDataRecordStateV1`：闭集 `{ state }`。**不覆盖** record reducer、Host、008 / 009 整页 |
| 已完成前置 | `WO-ITEM-27-001` / `001-A` / `001-B` `done/accepted`。本刀不调用它们，也不改 `record.ts` |
| 直接后继 | 008 / 009 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `全新实现` record state 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `AppDataRecordState` 三字面 | **closed**（本页收窄到 `APP_DATA_RECORD_INVALID`） |
| `02` record reducer / envelope parser | **out of scope**（001） |
| `03` Host / 008 整页 | **out of scope** |
| `04` 009 整页 / 12-005 / 07-009 / 10-002 / 08-004 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001-B 回归 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。008 / 009 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 record reducer / Host。不得把 008 / 009 整页标 ready。未知字面（含 `deleted`）与 extra-key 只发 `APP_DATA_RECORD_INVALID`。

## 1. 功能与目标

给 AppDataRecordState 一条同步 Domain 分类：closed `{ state }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：

- `state ∈ live | tombstone | quarantined`
- 本切片把未知字面钉到已有码 `APP_DATA_RECORD_INVALID`，不发明 `APP_DATA_RECORD_STATE_INVALID`
- 本切片不实现 record reducer 或 tombstone 构造
- `deleted` / `active` / `dead` 非法

extra-key / 缺字段 / 未知字面 / 禁止键 `dataClass` / `quarantinePolicy` / `collectionId` / `fingerprint` / `callback` / `execute` / `schema` / `digest` / `secureBody` → `APP_DATA_RECORD_INVALID`。

成功 `{ status:"ok", value:{ state } }`，递归 freeze。

### 1.1 非目标

001 reducer；001-A dataClass；001-B quarantine；008 Host；009 public。

## 2. 必要背景与系统边界

`AppDataRecordState` 已写死三字面。001 record envelope 只把 `state` 当字段。本刀抽出独立 classify，不改 `record.ts`。

ITEM-27 独占 `packages/sdk/src/app-data/**` 与 `packages/sdk/test/item-27/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyAppDataRecordStateV1({ state })
→ decode 闭集
→ live|tombstone|quarantined
→ frozen { state } 或 APP_DATA_RECORD_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `record.ts` / `collection.ts` / application / Host。

### 3.1 只读 accepted source

`AppDataRecordState`；001 error catalog。禁止发明 `APP_DATA_RECORD_STATE_INVALID`。禁止占用 `FX-ITEM-27-001`～`034`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-001.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-001-C.md
packages/sdk/src/app-data/domain/record-state.ts
packages/sdk/test/item-27/fixtures/record-state.v1.json
packages/sdk/test/item-27/record-state.test.ts
```

禁止改 008 / 009 整页页首为 ready；禁止改 `record.ts` / 001-A / 001-B 产品文件。

root 闭集：`state`。

## 5. Contract

### CTR-ITEM-27-016

**Surface：** `packages/sdk/src/app-data/domain/record-state.ts#classifyAppDataRecordStateV1`。无 public export。

**输入 / 输出：** closed `{ state }` → frozen `{ state }` 或 `{ status:"error", code }`。

**稳定错误：** `APP_DATA_RECORD_INVALID`。本切片不发 Host 码。

**Mock / 消费方：** focused `FX-ITEM-27-035`。后继 001 record parser。Memory ≠ Host。

**版本：** `1`。把 record reducer / 008 / 009 整页放进本切片，或把 008 / 009 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。不实现 reducer。

## 7. 验收

`record-state.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-27-035",contractVersion:1,cases:[...]}`。至少：三字面各合法、未知字面非法（含 `deleted`）、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-27/record-state.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-27/quarantine-policy.test.ts
git diff --check -- packages/sdk/src/app-data/domain/record-state.ts packages/sdk/test/item-27/fixtures/record-state.v1.json packages/sdk/test/item-27/record-state.test.ts
```

DoD：仅本切片；reducer / Host=0；008 / 009 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 record reducer / Host，或把 008 / 009 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 008 / 009 整页页首。
