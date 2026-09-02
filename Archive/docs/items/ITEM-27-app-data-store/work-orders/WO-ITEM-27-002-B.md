# WO-ITEM-27-002-B collection Admin delete + Memory reference truth

> 唯一开工入口。公共事实以 Contract §0.2.5 / CTR-ITEM-27-002 与 Behavior §1.3.1 为准。Memory 不得冒充 27-008 Host 原子性。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-002` 补刀 |
| Design anchor / revision | `app-data-collection-admin-delete-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.2.5；CTR-002/009；§1.3.1 |
| 前置 | 002、007-C `done/accepted` |
| 迁移分类 | `借鉴` ITEM-06 `createAdminDeleteService` + 12-009-A required truth 姿势；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 9/9；002 registry 23/23；review Blocker/P1=`0/0`。无 no-active factory；无 Host/Rust。

**可开始开发。** 不得与其他 writer 同时改 `admin-registration.ts` / `collection-registry-service.ts`。

## 1. 功能与目标

让 ready collection 在 **已经没有 app-data-record header** 时被 Admin tombstone。之后 `get/inspect` 与缺席同形 `APP_DATA_COLLECTION_NOT_FOUND`。仍有 live / 003 tombstone / quarantined header 时 `deny_while_referenced` → `APP_DATA_COLLECTION_INCOMPATIBLE`，Admin 行不变。

### 1.1 非目标

`createNoActiveReferenceTruthAdapter`；Host/Rust `host-admin-reference-truth.ts` / `admin_reference_truth.rs`；把 27-008 标 ready；Domain `purging` 中间态落盘；007-C 产品再改；Operation；public facade。

## 2. 必要背景与系统边界

002 第一刀不调用 delete。ITEM-06 要求 `app-data-collection` 用真实 relation truth，禁止 no-active factory。关系事实就是同一 AtomicStore 里该 collection 的 `app-data-record` header（含 003 application tombstone）。007-C `value=null` 后 count=0。

Memory adapter 只证明 process-local 计数 + Admin tombstone。`securityEvidence` 不存在于本 Port；文档与测试不得声称 SQLite `BEGIN IMMEDIATE` 或跨进程线性化。那是 27-008。

| Blocker | 状态 |
|---|---|
| `01` ITEM-06 Admin delete | **closed** |
| `02` Host/Rust reference txn | **N/A 本刀**（不得写 crate / host adapter） |
| `03` 007-C | **closed** |
| `04` no-active factory | **禁止** |

## 3. 架构位置与调用链

```text
registry.purgeCollection
→ ready collection
→ AdminDeleteService.delete(deny_while_referenced)
   → Memory referenceTruth.inspect（list 该 collection 的 record headers）
   → count>0 拒绝
   → count=0 commitTombstone（再 list 一次，仍 0 才 Admin commit）
→ get === NOT_FOUND
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-002-B.md
packages/sdk/src/app-data/admin-registration.ts
packages/sdk/src/app-data/application/collection-registry-service.ts
packages/sdk/src/app-data/application/memory-collection-reference-truth.ts
packages/sdk/src/app-data/application/errors.ts
packages/sdk/test/item-27/app-data-collection-purge.test.ts
packages/sdk/test/item-27/fixtures/collection-purge-v1.json
```

禁止改 Domain、003–007 产品文件、`host/**`、`crates/**`、roadmap。002 既有 23 focused 不得改语义。

`createAppDataCollectionAdminKernel` 用同一 `store` 构造 Memory truth（不是 no-active）。`purgeCollection` 不要求调用方注入 Port。

控制顺序逐字 §0.2.5.2。

## 5. Contract

### CTR-ITEM-27-002

**Surface：** `createAppDataCollectionRegistryService.purgeCollection` + `createMemoryAppDataCollectionReferenceTruth`。无 public export。无 Host field。

**输入 / 输出：** `AppDataCollectionPurgeInputV1` → 成功无 body 的 `AppDataCollectionPurgeReceiptV1`（只含 collectionRef + previousRevision）。无 metadata/owner。

**稳定错误：** `APP_DATA_COLLECTION_NOT_FOUND`、`APP_DATA_REVISION_CONFLICT`、`APP_DATA_COLLECTION_INCOMPATIBLE`（仍有 header）、`APP_DATA_COLLECTION_INVALID`、`IDEMPOTENCY_CONFLICT`。`RESOURCE_IN_USE` 不得漏到调用方。

**Mock / 消费方：** Memory AtomicStore。不得把 Memory 成功称为 Host 跨行事务。直接消费者是本 Item test harness。

**版本：** `1`。Host adapter / 27-008 为后继。

## 6. 行为与边界

适用 BEH-002 deny。并发：同 key 重放原 receipt；header 在 inspect 与 tombstone 之间新写入时 Memory 再 list，count>0 拒绝。N/A：Host sandbox。安全：fixture 无正文。

## 7. 验收

`FX-ITEM-27-019` 七行全过。002 registry 23/23 回归绿。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-collection-purge.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-registry.test.ts
git diff --check -- packages/sdk/src/app-data/admin-registration.ts packages/sdk/src/app-data/application/collection-registry-service.ts packages/sdk/src/app-data/application/memory-collection-reference-truth.ts packages/sdk/src/app-data/application/errors.ts packages/sdk/test/item-27/app-data-collection-purge.test.ts packages/sdk/test/item-27/fixtures/collection-purge-v1.json
```

DoD：七行绿；有 header 时 Admin 行仍在；007-C 后再 purge collection → NOT_FOUND；无 no-active factory；无 crates/host adapter；review Blocker/P1=0。

## 8. 失败与恢复

若必须写 Host/Rust、用 no-active factory、或把 27-008 标 ready，停止 `contract_review`。

## 9. 开工顺序

1. 先 Memory truth + kernel delete 接线，再 `purgeCollection`。
2. fixture/test。
3. 跑 §7。
