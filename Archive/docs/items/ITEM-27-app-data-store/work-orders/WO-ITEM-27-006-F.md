# WO-ITEM-27-006-F live-by-id collection resolution

> 唯一开工入口。公共事实以 Contract §0.2.7 / §0.6.9 与 Behavior §1.8.4 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-006` 第六刀（live-by-id） |
| Design anchor / revision | `app-data-collection-get-live-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.2.7；§0.6.9；CTR-002/006；BEH-011 + §1.8.4 |
| 前置 | 002-C / 006-E `done/accepted` |
| 迁移分类 | `借鉴` 002 get + Admin store-by-id；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 7/7；002-C/006-E/002 回归 42/42；review Blocker/P1=`0/0`。`get` exact-ref 不变。

**已完成。** 不得改 FX-008。不得把 27-008 / 27-009 整页标 ready。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 前置 002-C / 006-E | **closed** |
| `02` 改 Admin `query.get` sameRef | **out of scope**（ITEM-06） |
| `03` 改 003 / isolate / 009-A | **out of scope** |
| `04` Contract §0.2.7 / §0.6.9 | **closed**（本轮写入） |

## 1. 功能与目标

给 collection registry 一条 `getLive`：只按 `collectionRef.id` 取 **当前 live** snapshot，忽略输入 revision。006-E `migrateRecord` 改走 `getLive`。

用户结果：002-C 把 collection 从 v1 升到 v2 之后，旧行上仍嵌着 revision=1 的 ref，`migrateRecord` 仍能找到 live v2 definition 并完成单步迁移。

### 1.1 非目标

改 `get` / `inspect` 的 exact-ref 语义；改 Admin `query.get`；改 003 create/update/isolate；改 FX-008；Operation；public facade；把 008/009 标 ready。

## 2. 必要背景与系统边界

Admin store 按 **id** 存最新 live 行。`query.get` 取出后再 `sameRef`，stale revision → `RESOURCE_NOT_FOUND`。002 `get` 原样投影为 `APP_DATA_COLLECTION_NOT_FOUND`。006-E 用 record 内嵌 `collectionRef` 调 `get`，因此 002-C bump 后 migrate 失败。

本刀不改 Admin。`getLive` 直接 `store.get({ kind: app-data-collection, id })` + 既有 `storedRecordCodec`，live 则 `deriveSnapshot`。tombstone / 缺席 / 跨 owner 与 `get` 同形 `NOT_FOUND`。

N/A：12-005、27-008。

## 3. 架构位置与调用链

```text
collections.getLive(ref)
→ store.get(kind=app-data-collection, id=ref.id)
→ live snapshot → derive registered|ready

migrateRecord
→ store.get record
→ collections.getLive(envelope.collectionRef)
→ 既有 006-E 单步 migrate
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-006-F.md
packages/sdk/src/app-data/application/collection-registry-service.ts
packages/sdk/src/app-data/application/app-data-migration-service.ts
packages/sdk/test/item-27/app-data-collection-get-live.test.ts
packages/sdk/test/item-27/fixtures/collection-get-live-v1.json
```

禁止改 Domain、FX-008、003–007 其它产品文件、`errors.ts`、`app-data-application-module.ts`、`host/**`、`public/**`、27-008/009 页首。

`get` 行为一字不改。`migrateRecord` 的 collection 闸从 `get` 换成 `getLive`。控制顺序逐字 §0.2.7 / §0.6.9。

## 5. Contract

### CTR-ITEM-27-002

**Surface：** `createAppDataCollectionRegistryService.getLive`。输入与 `get` 同为 `ExactRef<"app-data-collection">`。无 public export。

**输入 / 输出：** 只消费 `ref.id`。成功值为与 `get` 同形的 application snapshot（`collectionRef` 为 **live** revision）。

**稳定错误：** 与 `get` 相同。无新码。缺席 / tombstone / 跨 owner → `APP_DATA_COLLECTION_NOT_FOUND`。

**Mock / 消费方：** Memory AtomicStore。直接消费者是 006-E `migrateRecord` 与本 Item test harness。

**版本：** application schema `1`。把 `get` 改成忽略 revision 为 breaking。

### CTR-ITEM-27-006

**Surface：** `migrateRecord` 改走 `getLive`。006-E 其余控制顺序不变。

**输入 / 输出：** 与 006-E 相同。bump 后 stale collection revision 不再挡 migrate。

**稳定错误：** 与 006-E 相同。无新码。

**Mock / 消费方：** 同 006-E。

**版本：** `1`。改回只 `get` 为 breaking。

## 6. 行为与边界

适用 BEH-002 脱敏。N/A：004/005/007、OS sandbox。`get(stale)` 仍 `NOT_FOUND`。安全：fixture 无正文。

## 7. 验收

`FX-ITEM-27-023` 五行全过。002-C / 006-E / 002 FX-008 回归绿。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-collection-get-live.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-collection-schema-bump.test.ts packages/sdk/test/item-27/app-data-record-migration.test.ts packages/sdk/test/item-27/collection-registry.test.ts
git diff --check -- docs/items/ITEM-27-app-data-store packages/sdk/src/app-data/application/collection-registry-service.ts packages/sdk/src/app-data/application/app-data-migration-service.ts packages/sdk/test/item-27/app-data-collection-get-live.test.ts packages/sdk/test/item-27/fixtures/collection-get-live-v1.json
```

DoD：五行绿；bump 后 `get(stale)=NOT_FOUND` 且 `getLive`/`migrateRecord` 成功；006-E 原 11 行仍绿；review Blocker/P1=0。

## 8. 失败与恢复

若必须改 Admin `query.get`、改 `get` 语义、或把 008/009 标 ready，停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 先 `getLive`，再改 `migrateRecord`，再 fixture/test。
3. 跑 §7。
