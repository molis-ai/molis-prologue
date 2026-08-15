# WO-ITEM-27-002-C collection schema +1 bump

> 唯一开工入口。公共事实以 Contract §0.2.6 / CTR-ITEM-27-002 与 Behavior §1.3.2 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-002` 第三刀（schema +1 bump） |
| Design anchor / revision | `app-data-collection-schema-bump-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.2.6；CTR-002/009；BEH-011 + §1.3.2 |
| 前置 | 002 / 006-E `done/accepted` |
| 迁移分类 | `借鉴` 002 update CAS + 006-E 单步 migrate；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 8/8；002/006-E/003 回归 57/57；review Blocker/P1=`0/0`。FX-008 `NEG-UPD-schema-version` 不变。

**已完成。** 不得改 FX-008 二十一列。不得把 27-008 / 27-009 整页标 ready。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 前置 002 / 006-E | **closed** |
| `02` 持久化 Domain `migration_*` | **out of scope**（002 派生规则不变） |
| `03` 多步 / FX-003 / 中间 schema | **out of scope**。gap ≠ 1 仍 `APP_DATA_MIGRATION_REQUIRED` |
| `04` Operation / 008 / 009 public | **out of scope** |
| `05` Contract §0.2.6 | **closed**（本轮写入） |

## 1. 功能与目标

让已经 ready 的 metadata collection 可以通过 `update` **恰好升高一档** `recordSchemaVersion`，把新 definition 写入 Admin。attachment 齐则仍派生 `ready`。旧 live record 的 003 get 仍可读；用**新** collection ref 做 006 scan 会报 `older`。

用户结果：不必在 register 时就建成目标 version，也能把 collection definition 升一档。

006-E `migrateRecord` 仍按 record 上的 `collectionRef.revision` 精确 get。bump 后该 revision 不再是 live，get=`NOT_FOUND`。跨 revision 解析 live collection 归后继刀，本刀不改 006-E。

### 1.1 非目标

v1→v3 一次到位；Domain `migration_required` 落盘；改 FX-008 `NEG-UPD-schema-version`；改 003 persist / 006 scan 语义；Operation；public facade；把 008/009 标 ready。

## 2. 必要背景与系统边界

002 第一刀：任何 `recordSchemaVersion` 变化 → `APP_DATA_MIGRATION_REQUIRED`，零 mutation。`NEG-UPD-schema-version` 是 **v1→v3**（两步 chain），本刀仍 fail closed。

006-E 只迁 gap=1。因此本刀只开放 `next === current + 1`。`migrationBaseSchemaVersion` 必须 `<= current`；`dataClass` 不得变。不扫描 record，不调 migrator。

N/A：12-005、27-008。

## 3. 架构位置与调用链

```text
collections.update
→ compile + Domain validate
→ next.schema === current + 1
→ Admin mutation.update
→ attachOptionalCallbacks
→ derive registered|ready
→（测试）003 get 旧行 / 006 scan（使用 **新** collection ref）
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-002-C.md
packages/sdk/src/app-data/application/collection-registry-service.ts
packages/sdk/test/item-27/app-data-collection-schema-bump.test.ts
packages/sdk/test/item-27/fixtures/collection-schema-bump-v1.json
```

禁止改 Domain、FX-008 / `collection-registry-v1.json`、003–007 产品文件、`errors.ts`、`app-data-application-module.ts`、`host/**`、`public/**`、27-008/009 页首。

控制顺序逐字 §0.2.6。成功 bump 必须走生产 `update`。测试可用 003 get / 006 scan，不得改 006-E 去吞掉 stale collection revision。

## 5. Contract

### CTR-ITEM-27-002

**Surface：** 既有 `createAppDataCollectionRegistryService.update`。无新方法，无 public export。

**输入 / 输出：** 与 002 `update` 相同。+1 成功则 Admin revision+1，`snapshot.definition.recordSchemaVersion` 为新值。

**稳定错误：** 复用 002 集合。无新码。gap ≠ 1 或降档 → `APP_DATA_MIGRATION_REQUIRED`，零 mutation。`dataClass` 漂移或 `migrationBaseSchemaVersion > current` → `APP_DATA_COLLECTION_INCOMPATIBLE`，零 mutation。

**Mock / 消费方：** Memory AtomicStore。直接消费者是本 Item test harness 与 006-E 测试装配。

**版本：** application schema `1`。把 +1 bump 改回一律拒绝、或一次跳多档，为 breaking。

## 6. 行为与边界

适用 BEH-002 脱敏。N/A：004/005/007、OS sandbox。并发：同 collection 两 update 一 winner。崩溃：commit 前全旧。安全：fixture 无正文。`NEG-UPD-schema-version` 行为不变。

## 7. 验收

`FX-ITEM-27-022` 六行全过。002 FX-008 回归 21/21。006-E / 003 回归绿。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-collection-schema-bump.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/collection-registry.test.ts packages/sdk/test/item-27/app-data-record-migration.test.ts packages/sdk/test/item-27/app-data-record.test.ts
git diff --check -- docs/items/ITEM-27-app-data-store packages/sdk/src/app-data/application/collection-registry-service.ts packages/sdk/test/item-27/app-data-collection-schema-bump.test.ts packages/sdk/test/item-27/fixtures/collection-schema-bump-v1.json
```

DoD：六行绿；FX-008 `NEG-UPD-schema-version` 仍零 mutation；+1 后旧 record 可读、新 ref scan 见 older；review Blocker/P1=0。

## 8. 失败与恢复

若必须改 FX-008、持久化 Domain `migration_*`、或一次跳多档，停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`，无其他 writer 占 `collection-registry-service.ts`。
2. 改 update 闸，再 fixture/test。
3. 跑 §7。不得改 008/009 页首。
