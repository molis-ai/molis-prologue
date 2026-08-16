# WO-ITEM-27-001-B Quarantine-policy domain（allow_healthy_records|fail_collection，无 reducer）

> 本页是 ACT-ITEM-27-001 的 **001-B** 唯一开工入口。实现者只读本页、CTR-ITEM-27-015、以及 `AppDataQuarantinePolicy` 二字面。不得从 001 collection reducer、008 Host 或 009 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-27` / `ACT-ITEM-27-001` 切片 `27-001-B` / `CTR-ITEM-27-015` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `classifyAppDataQuarantinePolicyV1`：闭集 `{ quarantinePolicy }`。**不覆盖** quarantine reducer、Host、008 / 009 整页 |
| 已完成前置 | `WO-ITEM-27-001` / `001-A` `done/accepted`。本刀不调用它们，也不改 `collection.ts` |
| 直接后继 | 008 / 009 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `全新实现` quarantine policy 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `AppDataQuarantinePolicy` 二字面 | **closed**（本页收窄到 `APP_DATA_COLLECTION_INVALID`） |
| `02` quarantine reducer / definition parser | **out of scope**（001） |
| `03` Host / 008 整页 | **out of scope** |
| `04` 009 整页 / 12-005 / 07-009 / 10-002 / 08-004 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；001-A 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。008 / 009 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 quarantine reducer / Host。不得把 008 / 009 整页标 ready。未知字面（含 `deny`）与 extra-key 只发 `APP_DATA_COLLECTION_INVALID`。

## 1. 功能与目标

给 AppDataQuarantinePolicy 一条同步 Domain 分类：closed `{ quarantinePolicy }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：

- `quarantinePolicy ∈ allow_healthy_records | fail_collection`
- 本切片把未知字面钉到已有码 `APP_DATA_COLLECTION_INVALID`，不发明 `APP_DATA_QUARANTINE_INVALID`
- 本切片不实现 quarantine reducer
- `deny` / `fail` / `allow` / `allow-healthy-records` 非法

extra-key / 缺字段 / 未知字面 / 禁止键 `dataClass` / `collectionId` / `fingerprint` / `callback` / `execute` / `schema` / `digest` / `secureBody` / `recordSchemaVersion` → `APP_DATA_COLLECTION_INVALID`。

成功 `{ status:"ok", value:{ quarantinePolicy } }`，递归 freeze。

### 1.1 非目标

001 reducer；001-A dataClass；008 Host；009 public。

## 2. 必要背景与系统边界

`AppDataQuarantinePolicy` 已写死二字面。001 `parseQuarantinePolicy` 只是 definition 字段 helper。本刀抽出独立 classify，不改 `collection.ts`。

ITEM-27 独占 `packages/sdk/src/app-data/**` 与 `packages/sdk/test/item-27/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyAppDataQuarantinePolicyV1({ quarantinePolicy })
→ decode 闭集
→ allow_healthy_records|fail_collection
→ frozen { quarantinePolicy } 或 APP_DATA_COLLECTION_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `collection.ts` / `data-class.ts` / application / Host。

### 3.1 只读 accepted source

`AppDataQuarantinePolicy`；001 error catalog。禁止发明 `APP_DATA_QUARANTINE_INVALID`。禁止占用 `FX-ITEM-27-001`～`033`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-001.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-001-B.md
packages/sdk/src/app-data/domain/quarantine-policy.ts
packages/sdk/test/item-27/fixtures/quarantine-policy.v1.json
packages/sdk/test/item-27/quarantine-policy.test.ts
```

禁止改 008 / 009 整页页首为 ready；禁止改 `collection.ts` / 001-A 产品文件。

root 闭集：`quarantinePolicy`。

## 5. Contract

### CTR-ITEM-27-015

**Surface：** `packages/sdk/src/app-data/domain/quarantine-policy.ts#classifyAppDataQuarantinePolicyV1`。无 public export。

**输入 / 输出：** closed `{ quarantinePolicy }` → frozen `{ quarantinePolicy }` 或 `{ status:"error", code }`。

**稳定错误：** `APP_DATA_COLLECTION_INVALID`。本切片不发 Host 码。

**Mock / 消费方：** focused `FX-ITEM-27-034`。后继 001 definition parser。Memory ≠ Host。

**版本：** `1`。把 quarantine reducer / 008 / 009 整页放进本切片，或把 008 / 009 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。不实现 reducer。

## 7. 验收

`quarantine-policy.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-27-034",contractVersion:1,cases:[...]}`。至少：二字面各合法、未知字面非法（含 `deny`）、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-27/quarantine-policy.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-27/data-class.test.ts
git diff --check -- packages/sdk/src/app-data/domain/quarantine-policy.ts packages/sdk/test/item-27/fixtures/quarantine-policy.v1.json packages/sdk/test/item-27/quarantine-policy.test.ts
```

DoD：仅本切片；reducer / Host=0；008 / 009 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 quarantine reducer / Host，或把 008 / 009 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 008 / 009 整页页首。
