# WO-ITEM-27-007 AppData export inventory（第一刀）

> 唯一开工入口。公共事实以 Contract §0.7 / CTR-ITEM-27-007 与 Behavior §1.9 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-007` 第一刀（export inventory） |
| Design anchor / revision | `app-data-export-inventory-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.7；CTR-007/009；BEH-008/012 + §1.9 |
| 前置 | 001–005 `done/accepted`；006 第一刀设计已冻（isolate 后 export quarantined 用 006 service 或同等 plant） |
| 迁移分类 | `全新实现`；003 list 窗口 `借鉴`；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 8/8；006/003 回归 36/36；review Blocker/P1=`0/0`。无 ResultResource / import / purge。

**可开始开发。** 但 **不得与 WO-ITEM-27-006 writer 同时改 `app-data/application/**`**。006 accepted 后再领。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 前置 001–005 | **closed** |
| `02` ResultResource encrypted bundle | **out of scope** |
| `03` import / purge / key-first | **out of scope** |
| `04` Operation | **out of scope** |
| `05` CTR-12-005 Host sandbox | **N/A**（本刀只读 Memory store） |
| `06` Contract §0.7 | **closed** |

## 1. 功能与目标

把 ready `metadata` collection 的一页 record 导出成安全 inventory：只含 ref、state、fingerprint、schema version。用户能点名 live / tombstone / quarantined，看不到 metadata 或 body。

### 1.1 非目标

ResultResource、加密包、import、purge、Operation、public facade、改 006 产品文件。

## 2. 必要背景

003 list 会丢弃 quarantined。export 必须留下 quarantined 行，但不带 issues/metadata。

## 3. 调用链

```text
createAppDataPortabilityService.exportInventory
→ collections.get → store.list 一页 → 安全条目 → receipt
```

`store.commit=0`。

## 4. 技术逻辑

允许修改（006 writer 退出后）：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-007.md
packages/sdk/src/app-data/application/app-data-portability-service.ts
packages/sdk/test/item-27/app-data-portability.test.ts
packages/sdk/test/item-27/fixtures/export-inventory-v1.json
```

禁止改 Domain / 002–006 产品文件、`errors.ts`、`host/**`、`session/**`、roadmap。

控制顺序逐字 §0.7.2。

## 5. Contract

- **Surface：** `createAppDataPortabilityService` / `exportInventory`。无 public export。
- **输出：** `AppDataExportInventoryReceiptV1`。无 metadata/body/issues/owner。
- **错误：** 003 集合。无新码。
- **版本：** `1`。加入 ResultResource 或 import/purge 为后继刀。

## 6. 行为与边界

适用 BEH-008 脱敏。N/A：写路径、key destroy。并发只读。安全：fixture 无正文。

## 7. 验收

`FX-ITEM-27-012` 六行全过。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-portability.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-compatibility.test.ts packages/sdk/test/item-27/app-data-record.test.ts
git diff --check -- packages/sdk/src/app-data/application/app-data-portability-service.ts packages/sdk/test/item-27/app-data-portability.test.ts packages/sdk/test/item-27/fixtures/export-inventory-v1.json
```

DoD：六行绿；`store.commit=0`；无 ResultResource/import/purge；review Blocker/P1=0。

## 8. 失败与恢复

若必须写 ResultResource 或开始 purge，停止 `contract_review`。

## 9. 开工顺序

1. 确认 006 无 writer 占 `app-data/application/**`。
2. 写 service + fixture + test。
3. 跑 §7。
