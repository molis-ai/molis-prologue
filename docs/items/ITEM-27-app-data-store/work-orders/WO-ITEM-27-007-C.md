# WO-ITEM-27-007-C AppData purge metadata headers（第三刀）

> 唯一开工入口。公共事实以 Contract §0.7.5 / CTR-ITEM-27-007 与 Behavior §1.9.2 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-007` 第三刀（purge metadata headers） |
| Design anchor / revision | `app-data-purge-headers-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.7.5；CTR-007/009；BEH-007/008/012 + §1.9.2 |
| 前置 | 001–007-B `done/accepted` |
| 迁移分类 | `借鉴` 003 CAS + Atomic `value=null`；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 8/8；007-A/B + 003 回归 39/39；review Blocker/P1=`0/0`。无 ResultResource / Admin 终态 / Operation。

**可开始开发。** 不得与其他 writer 同时改 `app-data-portability-service.ts` 或 `application/errors.ts`。

## 1. 功能与目标

把 ready `metadata` collection 里点名的 record **header 从 Store 物理删掉**：`store.commit({ value: null })`。之后 `get` 为 null，007 export 不再列出。003 delete 只留 application tombstone，本刀才让数据不可再读。metadata 无 key，receipt 固定 `keyDestroyed=true`。

### 1.1 非目标

ResultResource、加密包、key destroy、collection Admin `purging/purged`（002 不写 delete）、Operation、public facade、改 002–006 产品文件、Host `app-data@1`、secure/mixed purge。

## 2. 必要背景与系统边界

002 没有 collection purge persist；Domain `purge_started` 不能由 27 第二 writer 落 Admin。本刀只清 **record header**，collection 仍 ready。

005 batch 只能写 envelope，不能 `value=null`。因此本刀允许对 named records 做 `store.commit(null)`；这不是 007-B 禁止的逐条 create 冒充 atomic。部分 commit 后未知 → `APP_DATA_PURGE_UNCERTAIN`，不得报 `cleanup=complete`。

N/A：12-005；27-008。

## 3. 架构位置与调用链

```text
createAppDataPortabilityService.purgeHeaders
→ closed-read → collections.get
→ fence?.assertWritable
→ 先 get 核对 collection
→ store.commit({ value: null, expectedRevision, idempotency })
→ 安全 receipt
```

无 ResultResource、无 Operation、不改 collection Admin。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-007-C.md
packages/sdk/src/app-data/application/app-data-portability-service.ts
packages/sdk/src/app-data/application/errors.ts
packages/sdk/test/item-27/app-data-purge-headers.test.ts
packages/sdk/test/item-27/fixtures/purge-headers-v1.json
packages/sdk/test/item-27/app-data-portability.test.ts
```

禁止改 Domain / 002–006 产品文件、`export-inventory-v1.json`、`import-metadata-v1.json`、`host/**`、roadmap。`app-data-portability.test.ts` 只允许：表面 `Object.keys` 加上 `purgeHeaders`；收窄 `store.commit` 文件级禁令（export/import 仍不得 `store.commit`）。`purgeHeaders` 必须可枚举。

控制顺序逐字 §0.7.5.2。

## 5. Contract

### CTR-ITEM-27-007

**Surface：** `createAppDataPortabilityService.purgeHeaders`。无 public export。007-A/B 签名不变。

**输入 / 输出：** `AppDataPurgeHeadersInputV1` → `AppDataPurgeHeadersReceiptV1`。无 metadata/body/owner。`records` 每项恰好 `recordRef,expectedRevision`。

**稳定错误：** 复用 003 集合。首次落地 `APP_DATA_PURGE_UNCERTAIN`（中途 Host 未知或部分成功后失败）。非 metadata → `APP_DATA_RECORD_INVALID`。

**Mock / 消费方：** Memory AtomicStore。不证明 Host 加密。直接消费者是本 Item test harness。

**版本：** `1`。collection Admin purged / key-first / ResultResource 为后继刀。

## 6. 行为与边界

适用 BEH-008 脱敏、BEH-007 key-first 的 metadata 退化（无 key，立刻 `keyDestroyed=true`）。写路径只 `value=null`。同 key 重放走 Atomic ledger。安全：fixture 无正文。N/A：OS sandbox。

## 7. 验收

`FX-ITEM-27-018` 七行全过。007-A/B 与 003 回归绿。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-purge-headers.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-portability.test.ts packages/sdk/test/item-27/app-data-import-metadata.test.ts packages/sdk/test/item-27/app-data-record.test.ts
git diff --check -- packages/sdk/src/app-data/application/app-data-portability-service.ts packages/sdk/src/app-data/application/errors.ts packages/sdk/test/item-27/app-data-purge-headers.test.ts packages/sdk/test/item-27/fixtures/purge-headers-v1.json packages/sdk/test/item-27/app-data-portability.test.ts
```

DoD：七行绿；purge 后 get=null 且 export 不再列出；003 tombstone 仍可被本刀清掉；review Blocker/P1=0。

## 8. 失败与恢复

若必须写 ResultResource、改 002 collection 终态、或把 003 delete 冒充 purge，停止 `contract_review`。

## 9. 开工顺序

1. 确认无 writer 占 `app-data-portability-service.ts` / `errors.ts`。
2. 落地 `APP_DATA_PURGE_UNCERTAIN`，再 `purgeHeaders` + fixture + test。
3. 跑 §7。
