# WO-ITEM-27-004-B secure commit 改走 getLive

> 唯一开工入口。公共事实以 Contract §0.4.6 / CTR-ITEM-27-004 与 Behavior §1.6.2 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-004` 第三刀（secure commit getLive） |
| Design anchor / revision | `app-data-secure-commit-get-live-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.4.6；CTR-004/009；BEH-001 + §1.6.2 |
| 前置 | 004 / 004-A / 006-F / 002-C / 003-A / 005-B `done/accepted` |
| 迁移分类 | `借鉴` 003-A / 005-B write-path getLive + 004 unpublished stage；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 7/7；004/004-A 回归 15/15；主 Session scoped self-review Blocker/P1=`0/0`。无 `write()` / ResultResource。

**已完成。** 不得改 FX-010。不得把 27-008 / 27-009 整页标 ready。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 前置 004 / 004-A / 006-F / 002-C / 003-A / 005-B | **closed** |
| `02` 改 `get` / Admin query | **out of scope** |
| `03` `write()` / ResultResource / 008 | **out of scope** |
| `04` Contract §0.4.6 | **closed**（本轮写入） |

## 1. 功能与目标

004 `create` / `replace` / `purge` 的 collection 闸从 `collections.get` 换成 `collections.getLive`，并对齐 003-A 写路径。002-C bump 后：

- create 用 stale collection revision 仍能按 **live** v2 schema 建新行，新 envelope 嵌 **live** collectionRef。
- replace / purge 旧 v1 行不再误报 `NOT_FOUND`；schema 落后 → `APP_DATA_MIGRATION_REQUIRED`，`beginStage=0`。

### 1.1 非目标

改 FX-010；改 unpublished 顺序；调用 `write()`；改 005/007；Operation；public facade；把 008/009 标 ready。

## 2. 必要背景与系统边界

005-B 已把 metadata batch 写路径改走 `getLive`。004 仍 `get`。create 还把**调用方** stale ref 嵌进新 secure 行。只换一行 `get` 会让新行带着旧 revision，replace/purge 会拿 live v2 definition 去 reduce 旧 v1 行。

本刀对齐 003-A / 005-B：`getLive`；create 用 live ref；replace/purge 先比 schema；fence 用 liveRef。Mock SecureContent 与 004 相同。

N/A：12-005、27-008。

## 3. 架构位置与调用链

```text
create / replace / purge
→ collections.getLive(ref)
→ create：live definition / live collectionRef
→ replace/purge：schema 闸或既有 004 reduce
→ fence?.assertWritable(liveRef)
→ beginStage / header commit / publish
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-004-B.md
packages/sdk/src/app-data/application/secure-record-commit-service.ts
packages/sdk/test/item-27/secure-commit-get-live.test.ts
packages/sdk/test/item-27/fixtures/secure-commit-get-live-v1.json
```

禁止改 Domain、FX-010/016、003/005/006/007 产品文件、`errors.ts`、module、`host/**`、`public/**`、008/009 页首。

`requireReadySecureCollection` 改调 `getLive`。deps Pick 加上 `getLive`。控制顺序逐字 §0.4.6。

## 5. Contract

### CTR-ITEM-27-004

**Surface：** 既有 `createAppDataSecureRecordCommitService`。`collections` Pick 含 `getLive`。无新方法，无 public export。

**输入 / 输出：** 与 004 / 004-A 相同。stale collection revision 不再 `COLLECTION_NOT_FOUND`。create 新行嵌 live collectionRef。

**稳定错误：** 复用 004 集合。无新码。bump 后旧行 replace/purge → `APP_DATA_MIGRATION_REQUIRED`，不是 `COLLECTION_NOT_FOUND`。

**Mock / 消费方：** Memory AtomicStore + 004 同一 Mock SecureContent。本 Item test harness。

**版本：** `1`。改回只 `get` 为 breaking。

## 6. 行为与边界

适用 BEH-001 脱敏。N/A：OS sandbox。FX-010/016 未 bump 时不变。安全：fixture / receipt 无 plaintext。`get(stale)` 仍 NOT_FOUND。

## 7. 验收

`FX-ITEM-27-029` 五行全过。004 / 004-A 回归绿。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/secure-commit-get-live.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/secure-record-commit.test.ts packages/sdk/test/item-27/secure-commit-fence.test.ts
git diff --check -- packages/sdk/src/app-data/application/secure-record-commit-service.ts packages/sdk/test/item-27/secure-commit-get-live.test.ts packages/sdk/test/item-27/fixtures/secure-commit-get-live-v1.json
```

DoD：五行绿；bump 后 stale create 建 live-v2 行；旧行 replace/purge → `MIGRATION_REQUIRED` 且 stage=0；004/016 回归绿；review Blocker/P1=0。

## 8. 失败与恢复

若必须调用 `write()`、改 FX-010，或把 008/009 标 ready，停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`，且无 writer 占 `secure-record-commit-service.ts`。
2. collection 闸改 `getLive`，补 schema 闸与 liveRef create/fence。
3. fixture/test，跑 §7。
