# WO-ITEM-27-005-B batch 改走 getLive

> 唯一开工入口。公共事实以 Contract §0.5.6 / CTR-ITEM-27-005 与 Behavior §1.7.2 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-005` 第三刀（batch getLive） |
| Design anchor / revision | `app-data-batch-get-live-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.5.6；CTR-005/009；BEH-007 + §1.7.2 |
| 前置 | 005 / 005-A / 006-F / 002-C / 003-A / 007-D `done/accepted` |
| 迁移分类 | `借鉴` 003-A write-path getLive + 005 commit；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 7/7；005/005-A 回归 20/20；主 Session scoped self-review Blocker/P1=`0/0`。无 Operation。

**已完成。** 不得改 FX-002。不得把 27-008 / 27-009 整页标 ready。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 前置 005 / 005-A / 006-F / 002-C / 003-A / 007-D | **closed** |
| `02` 改 `get` / Admin query | **out of scope** |
| `03` 004 secure commit | **out of scope** |
| `04` Contract §0.5.6 | **closed**（本轮写入） |

## 1. 功能与目标

005 `commit` 的 collection 闸从 `collections.get` 换成 `collections.getLive`，并对齐 003-A 写路径。002-C bump 后，调用方仍拿 stale collection revision 时：

- create 按 **live** v2 schema 建新行，新 envelope 嵌 **live** collectionRef。
- update / delete 旧 v1 行不再误报 `NOT_FOUND`；schema 落后 → `APP_DATA_MIGRATION_REQUIRED`，`commitAtomic=0`。

### 1.1 非目标

改 FX-002；改 004；改 `commitAtomic` 语义；Operation；public facade；把 008/009 标 ready。

## 2. 必要背景与系统边界

007-D 已让 portability import 把 live ref 交给 005。直连 `batches.commit(staleRef)` 仍 `get` → `COLLECTION_NOT_FOUND`。只换一行 `get` 不够：`prepareMutation` 会拿 live v2 definition 去 reduce 旧 v1 行，Domain `assertBindings` 变成杂错，而不是 `MIGRATION_REQUIRED`。

本刀对齐 003-A：`getLive`；create 用 live ref/fingerprint/schema；update/delete 先比 schema；fence 与 receipt 用 liveRef。

N/A：12-005、27-008。

## 3. 架构位置与调用链

```text
commit
→ collections.getLive(collectionRef)
→ 既有 005 条数/id 闸
→ create：live definition / live collectionRef
→ update/delete：schema 闸或既有 reduce
→ fence?.assertWritable(liveRef)
→ capability → commitAtomic
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-005-B.md
packages/sdk/src/app-data/application/app-data-batch-service.ts
packages/sdk/test/item-27/app-data-batch-get-live.test.ts
packages/sdk/test/item-27/fixtures/batch-get-live-v1.json
```

禁止改 Domain、FX-002/015、004/006/007 产品文件、`errors.ts`、module、`host/**`、`public/**`、008/009 页首。

`requireReadyCollection` 改调 `getLive`。deps Pick 加上 `getLive`。控制顺序逐字 §0.5.6。

## 5. Contract

### CTR-ITEM-27-005

**Surface：** 既有 `createAppDataBatchService`。`collections` Pick 含 `getLive`。无新方法，无 public export。

**输入 / 输出：** 与 005 / 005-A 相同。stale collection revision 不再 `COLLECTION_NOT_FOUND`。receipt `collectionRef` 为 live snapshot。

**稳定错误：** 复用 005 集合。无新码。bump 后旧行 update/delete → `APP_DATA_MIGRATION_REQUIRED`，不是 `COLLECTION_NOT_FOUND`。

**Mock / 消费方：** Memory AtomicStore + Memory `commitAtomic`。本 Item test harness。

**版本：** `1`。改回只 `get` 为 breaking。

## 6. 行为与边界

适用 BEH-007 原子 batch。N/A：OS sandbox。FX-002/015 未 bump 时不变。安全：fixture 无正文。`get(stale)` 仍 NOT_FOUND。

## 7. 验收

`FX-ITEM-27-028` 五行全过。005 / 005-A 回归绿。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-batch-get-live.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-batch.test.ts packages/sdk/test/item-27/app-data-batch-fence.test.ts
git diff --check -- packages/sdk/src/app-data/application/app-data-batch-service.ts packages/sdk/test/item-27/app-data-batch-get-live.test.ts packages/sdk/test/item-27/fixtures/batch-get-live-v1.json
```

DoD：五行绿；bump 后 stale create 建 live-v2 行；旧行 update/delete → `MIGRATION_REQUIRED` 且 `commitAtomic=0`；005/015 回归绿；review Blocker/P1=0。

## 8. 失败与恢复

若必须改 `commitAtomic`、改 FX-002，或把 008/009 标 ready，停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`，且无 writer 占 `app-data-batch-service.ts`。
2. collection 闸改 `getLive`，补 schema 闸与 liveRef fence/receipt。
3. fixture/test，跑 §7。
