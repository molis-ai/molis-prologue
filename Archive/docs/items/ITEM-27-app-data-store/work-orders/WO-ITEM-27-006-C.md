# WO-ITEM-27-006-C AppData quarantined repair（第一刀）

> 唯一开工入口。公共事实以 Contract §0.6.7 为准。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-006` 第三刀（repair） |
| Design anchor / revision | `app-data-record-repair-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.6.7；CTR-006/009；BEH-011 + §1.8.2 |
| 前置 | 001–006 `done/accepted` |
| 迁移分类 | `借鉴` Domain repair + 003 persist；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 8/8；006/003 回归 36/36；review Blocker/P1=`0/0`。无 Operation。

**可开始开发。** 不得与 006-B writer 同时改 `app-data-compatibility-service.ts` / `app-data-service.ts`。本刀只写新文件。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 前置 001–006 | **closed** |
| `02` Operation / migrator | **out of scope** |
| `03` 006-B 共享文件 | **closed**（本刀不改那两份） |
| `04` Contract §0.6.7 | **closed** |

## 1. 功能与目标

把 quarantined record 修回 live。用户提交合法 metadata 后，003 get 再次可读。

### 1.1 非目标

改 schema version、修 healthy/tombstone、Operation、006-B fence 接线、public facade。

## 2. 调用链

```text
createAppDataRepairService.repair
→ get quarantined → schema instance → Domain repair → store.commit 一次
→ 003 get live
```

## 3. 允许修改

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-006-C.md
packages/sdk/src/app-data/application/app-data-repair-service.ts
packages/sdk/test/item-27/app-data-repair.test.ts
packages/sdk/test/item-27/fixtures/record-repair-v1.json
```

禁止改 002–007 已有产品文件、`errors.ts`、Domain。

控制顺序逐字 §0.6.7。quarantine 种因用 006 `isolate` 或与 006 test 相同 plant。

## 4. 验收

`FX-ITEM-27-014` 六行全过。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-repair.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-compatibility.test.ts packages/sdk/test/item-27/app-data-record.test.ts
git diff --check -- packages/sdk/src/app-data/application/app-data-repair-service.ts packages/sdk/test/item-27/app-data-repair.test.ts packages/sdk/test/item-27/fixtures/record-repair-v1.json
```

DoD：六行绿；无 Operation；review Blocker/P1=0。

## 5. 开工顺序

1. 确认不占 006-B 正在写的两份 service。
2. 写新 service + fixture + test。
3. 跑验收。
