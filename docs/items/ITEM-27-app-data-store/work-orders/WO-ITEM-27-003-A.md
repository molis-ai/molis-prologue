# WO-ITEM-27-003-A record 写路径改走 getLive

> 唯一开工入口。公共事实以 Contract §0.3.8 / CTR-ITEM-27-003 与 Behavior §1.5.1 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-003` 第二刀（write-path getLive） |
| Design anchor / revision | `app-data-record-get-live-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.3.8；CTR-003/009；BEH-002 + §1.5.1 |
| 前置 | 003 / 006-F `done/accepted` |
| 迁移分类 | `借鉴` 006-F getLive + 003 CAS；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 8/8；003/006-F/002-C 回归 38/38；review Blocker/P1=`0/0`。FX-009 不变。

**已完成。** 不得改 FX-009 二十一列。不得把 27-008 / 27-009 整页标 ready。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 前置 003 / 006-F | **closed** |
| `02` 改 `get` exact-ref | **out of scope** |
| `03` isolate / repair / 005 / 007 | **out of scope** |
| `04` Contract §0.3.8 | **closed**（本轮写入） |

## 1. 功能与目标

003 `create` / `update` / `delete` / `list` 的 collection 闸从 `collections.get` 换成 `collections.getLive`。002-C 把 collection 升一档之后：

- `create` 用 stale collection revision 仍能按 **live** v2 schema 建新行，新 envelope 嵌 **live** collectionRef。
- `update` / `delete` 旧 v1 行不再误报 `NOT_FOUND`；schema 落后 → `APP_DATA_MIGRATION_REQUIRED`。
- `list` 用 stale collection ref 仍能列出该 id 的页。

### 1.1 非目标

改 003 get record；改 isolate/repair/005/007；改 FX-009；改 `collections.get`；Operation；public facade；把 008/009 标 ready。

## 2. 必要背景与系统边界

006-F 已给 `getLive`（按 id 取 live）。003 写路径仍 `get`，stale revision → `NOT_FOUND`，bump 后无法建新 v2 行，旧行 update 也像 collection 丢了。

create 的 Domain command 必须带 **live** `collectionRef` 与 live `definitionFingerprint`，这样新行嵌 live revision。update/delete 的 Domain command 仍用 envelope 上的 collectionRef（`assertBindings` 要求一致）；在 reduce 前若 `record.schema !== definition.schema`：落后 → `APP_DATA_MIGRATION_REQUIRED`，超前 → `APP_DATA_COLLECTION_INCOMPATIBLE`。

fence `assertWritable` 用 live collectionRef（fence 本身按 id 存，行为不变）。

N/A：12-005、27-008。

## 3. 架构位置与调用链

```text
create/update/delete/list
→ collections.getLive(collectionRef 或 envelope.collectionRef)
→ 旧行 schema 闸（仅 update/delete）
→ fence.assertWritable(liveRef)
→ 既有 003 Domain + store.commit
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-003-A.md
packages/sdk/src/app-data/application/app-data-service.ts
packages/sdk/test/item-27/app-data-record-get-live.test.ts
packages/sdk/test/item-27/fixtures/record-get-live-v1.json
```

禁止改 Domain、FX-009、002/004–007 产品文件、`errors.ts`、`app-data-application-module.ts`、`host/**`、`public/**`、27-008/009 页首。

`requireReadyCollection` 改调 `getLive`。deps `collections` Pick 加上 `getLive`。控制顺序逐字 §0.3.8。

## 5. Contract

### CTR-ITEM-27-003

**Surface：** 既有 `createAppDataRecordService`。`collections` Pick 为 `get | getLive | inspect`。无新方法，无 public export。

**输入 / 输出：** 与 003 相同。create 成功后 `envelope.collectionRef` 等于 live collection ref。

**稳定错误：** 复用 003 集合。无新码。旧行 schema 落后 → `APP_DATA_MIGRATION_REQUIRED`；超前 → `APP_DATA_COLLECTION_INCOMPATIBLE`。stale collection revision 不再变成 `COLLECTION_NOT_FOUND`。

**Mock / 消费方：** Memory AtomicStore。直接消费者是本 Item test harness。

**版本：** `1`。写路径改回只 `get` 为 breaking。

## 6. 行为与边界

适用 BEH-002。N/A：004 stage、007 purge。并发 / CAS 与 003 相同。安全：fixture 无正文。FX-009 行为不变（未 bump 时 get 与 getLive 同形）。

## 7. 验收

`FX-ITEM-27-025` 六行全过。003 FX-009 回归 23/23。006-F / 002-C 回归绿。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-record-get-live.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-record.test.ts packages/sdk/test/item-27/app-data-collection-get-live.test.ts packages/sdk/test/item-27/app-data-collection-schema-bump.test.ts
git diff --check -- docs/items/ITEM-27-app-data-store packages/sdk/src/app-data/application/app-data-service.ts packages/sdk/test/item-27/app-data-record-get-live.test.ts packages/sdk/test/item-27/fixtures/record-get-live-v1.json
```

DoD：六行绿；bump 后 stale create 得到 live-v2 行；旧行 update → `MIGRATION_REQUIRED`；FX-009 不变；review Blocker/P1=0。

## 8. 失败与恢复

若必须改 `get`、改 FX-009、或让 003 update 直接改 schema version，停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 改 `requireReadyCollection` + create 用 live ref + update/delete schema 闸。
3. fixture/test，跑 §7。
