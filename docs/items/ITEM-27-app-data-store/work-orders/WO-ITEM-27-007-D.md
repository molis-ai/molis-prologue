# WO-ITEM-27-007-D portability 改走 getLive

> 唯一开工入口。公共事实以 Contract §0.7.6 / CTR-ITEM-27-007 与 Behavior §1.9.3 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-007` 第四刀（portability getLive） |
| Design anchor / revision | `app-data-portability-get-live-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.7.6；CTR-007/009；BEH-008 + §1.9.3 |
| 前置 | 007-C / 006-F / 002-C `done/accepted` |
| 迁移分类 | `借鉴` 006-F getLive + 007 export/import/purge；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 6/6；007-A/B/C 回归 24/24；主 Session scoped self-review Blocker/P1=`0/0`。import 把 live collectionRef 交给 005，不改 005 产品文件。

**已完成。** 不得改 FX-012/017/018。不得把 27-008 / 27-009 整页标 ready。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 前置 007-C / 006-F / 002-C | **closed** |
| `02` 改 `get` / Admin query | **out of scope** |
| `03` ResultResource / 008 | **out of scope** |
| `04` Contract §0.7.6 | **closed**（本轮写入） |

## 1. 功能与目标

007 `exportInventory` / `importMetadata` / `purgeHeaders` 的 collection 闸从 `collections.get` 换成 `collections.getLive`。002-C bump 后，调用方仍拿 stale collection revision 时：export 仍能列出旧行，import/purge 不再 `NOT_FOUND`。

### 1.1 非目标

改 FX-012/017/018；ResultResource；collection Admin purged；005 batch 闸；Operation；public facade；把 008/009 标 ready。

## 2. 必要背景与系统边界

006-F / 003-A / 006-G 已把 migrate、003 写路径、isolate/repair 改走 `getLive`。portability 仍 `get`。export 用 stale ref 会 404，清单像丢了。

本刀只换闸。export 仍一页、无正文；import 仍走 005 create（live v2 schema，旧 v1 metadata 可能 `RECORD_INVALID`，那是 schema 闸不是 NOT_FOUND）。

N/A：12-005、27-008。

## 3. 架构位置与调用链

```text
exportInventory / importMetadata / purgeHeaders
→ collections.getLive(collectionRef)
→ 既有 007 控制顺序
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-007-D.md
packages/sdk/src/app-data/application/app-data-portability-service.ts
packages/sdk/test/item-27/app-data-portability-get-live.test.ts
packages/sdk/test/item-27/fixtures/portability-get-live-v1.json
```

禁止改 Domain、FX-012/017/018、002–006 产品文件、`errors.ts`、module、`host/**`、`public/**`、008/009 页首。

`requireReadyMetadataCollection*` 改调 `getLive`。deps Pick 加上 `getLive`。

## 5. Contract

### CTR-ITEM-27-007

**Surface：** 既有 `createAppDataPortabilityService`。`collections` Pick 含 `getLive`。无新方法，无 public export。

**输入 / 输出：** 与 007-A/B/C 相同。stale collection revision 不再 `COLLECTION_NOT_FOUND`。

**稳定错误：** 复用 007 集合。无新码。

**Mock / 消费方：** Memory AtomicStore。本 Item test harness。

**版本：** `1`。改回只 `get` 为 breaking。

## 6. 行为与边界

适用 BEH-008 脱敏。N/A：OS sandbox。FX-012/017/018 未 bump 时不变。安全：fixture 无正文。

## 7. 验收

`FX-ITEM-27-027` 四行全过。007-A/B/C 回归绿。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-portability-get-live.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-portability.test.ts packages/sdk/test/item-27/app-data-import-metadata.test.ts packages/sdk/test/item-27/app-data-purge-headers.test.ts
git diff --check -- packages/sdk/src/app-data/application/app-data-portability-service.ts packages/sdk/test/item-27/app-data-portability-get-live.test.ts packages/sdk/test/item-27/fixtures/portability-get-live-v1.json
```

DoD：四行绿；bump 后 stale export 仍列出旧行；不是 `NOT_FOUND`；007 回归绿；review Blocker/P1=0。

## 8. 失败与恢复

若必须写 ResultResource、改 002 终态，或把 008/009 标 ready，停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 三处 collection 闸改 `getLive`。
3. fixture/test，跑 §7。
