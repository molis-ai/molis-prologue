# WO-ITEM-27-007-B AppData import metadata（第二刀）

> 唯一开工入口。公共事实以 Contract §0.7.4 / CTR-ITEM-27-007 与 Behavior §1.9.1 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-007` 第二刀（import metadata） |
| Design anchor / revision | `app-data-import-metadata-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.7.4；CTR-007/009；BEH-008/012 + §1.9.1 |
| 前置 | 001–007 第一刀、005、005-A `done/accepted` |
| 迁移分类 | `借鉴` 005 batch create；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 8/8；007/005 回归 21/21；review Blocker/P1=`0/0`。无 ResultResource / purge / Operation。

**可开始开发。** 不得与其他 writer 同时改 `app-data-portability-service.ts` 或 `application/errors.ts`。

## 1. 功能与目标

把一页 closed metadata 记录原子导入 ready `metadata` collection：调用方只提供 `recordId` + `metadata`，看不到 Host 路径或密钥。成功 receipt 只含 ref、revision、fingerprint 与计数。缺 atomic batch capability 时 fail closed，不退化为逐条 `store.commit`。

### 1.1 非目标

ResultResource、加密包、purge、key destroy、Operation、public facade、改 003/004/005 产品文件、Host `app-data@1`、owner remap、secure/mixed import。

## 2. 必要背景与系统边界

007 第一刀只读 export inventory，不含 metadata，因此不能单独再水合。本刀接受独立 closed payload。005 已交付 metadata atomic create。导入必须复用 `batches.commit`，禁止逐条 CAS 冒充原子。

`APP_DATA_IMPORT_INCOMPATIBLE` 已在 CTR-ITEM-27-009 列出，本刀首次落入 application `errors.ts`。

N/A：Host sandbox（Memory store）；12-005；27-008。

## 3. 架构位置与调用链

```text
createAppDataPortabilityService.importMetadata
→ closed-read → collections.get
→ fence?.assertWritable
→ batches.commit({ create... })
→ 安全 receipt
```

`exportInventory` 四字段构造保持兼容。无 ResultResource、无 Operation。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-007-B.md
packages/sdk/src/app-data/application/app-data-portability-service.ts
packages/sdk/src/app-data/application/errors.ts
packages/sdk/test/item-27/app-data-import-metadata.test.ts
packages/sdk/test/item-27/fixtures/import-metadata-v1.json
packages/sdk/test/item-27/app-data-portability.test.ts
```

禁止改 Domain / 002–006 产品文件、`export-inventory-v1.json`、`host/**`、`session/**`、roadmap。`app-data-portability.test.ts` 只允许把表面 `Object.keys` 从 `exportInventory` 加成 `exportInventory,importMetadata`；不得改 007-A fixture 六行。`importMetadata` 必须可枚举，禁止 `defineProperty` 藏方法。

`AppDataPortabilityServiceDepsV1` 追加可选 `batches?: Pick<AppDataBatchServiceV1, "commit">` 与 `fence?: AppDataCompatibilityFencePortV1`。缺省时 `exportInventory` 与 007 第一刀逐字相同。

控制顺序逐字 §0.7.4.2。

## 5. Contract

### CTR-ITEM-27-007

**Surface：** `createAppDataPortabilityService.importMetadata`。无 public export。007-A `exportInventory` 签名不变。

**输入 / 输出：** `AppDataImportMetadataInputV1` → `AppDataImportMetadataReceiptV1`。无 metadata/body/owner/issues。`entries` 每项恰好 `recordId,metadata`。

**稳定错误：** 复用 003/005 集合，另落地 `APP_DATA_IMPORT_INCOMPATIBLE`（非 metadata collection，或 entry 携带 owner/appId/secureBody/collectionRef）。缺 `batches` 或 005 unsupported → `APP_DATA_BATCH_UNSUPPORTED`。

**Mock / 消费方：** Memory `createMemoryAppDataAtomicHeaderCommit` + 005 service。不证明 Host 加密。直接消费者是本 Item test harness。

**版本：** `1`。加入 ResultResource、purge 或 Operation 为后继刀。

## 6. 行为与边界

适用 BEH-008 脱敏、BEH-004 整批 idempotency。写路径只经 005 atomic。并发：同一 key 重放原 receipt；异输入 `IDEMPOTENCY_CONFLICT`。安全：fixture 无正文。N/A：key destroy。

## 7. 验收

`FX-ITEM-27-017` 七行全过。007 export 与 005 回归绿。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-import-metadata.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-portability.test.ts packages/sdk/test/item-27/app-data-batch.test.ts
git diff --check -- packages/sdk/src/app-data/application/app-data-portability-service.ts packages/sdk/src/app-data/application/errors.ts packages/sdk/test/item-27/app-data-import-metadata.test.ts packages/sdk/test/item-27/fixtures/import-metadata-v1.json
```

DoD：七行绿；缺 batches 时 export 仍 `store.commit=0`；无 ResultResource/purge/Operation；review Blocker/P1=0。

## 8. 失败与恢复

若必须写 ResultResource、开始 purge，或逐条 `store.commit` 冒充 import，停止 `contract_review`。

## 9. 开工顺序

1. 确认无 writer 占 `app-data-portability-service.ts` / `errors.ts`。
2. 先落地 `APP_DATA_IMPORT_INCOMPATIBLE`，再 `importMetadata` + fixture + test。
3. 跑 §7。
