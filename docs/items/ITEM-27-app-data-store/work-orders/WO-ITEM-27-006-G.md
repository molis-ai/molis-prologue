# WO-ITEM-27-006-G isolate/repair 改走 getLive

> 唯一开工入口。公共事实以 Contract §0.6.10 / CTR-ITEM-27-006 与 Behavior §1.8.5 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-006` 第七刀（isolate/repair getLive） |
| Design anchor / revision | `app-data-isolate-repair-get-live-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.6.10；CTR-006/009；BEH-011 + §1.8.5 |
| 前置 | 006 / 006-C / 006-F / 002-C `done/accepted` |
| 迁移分类 | `借鉴` 006-F getLive + 006 isolate/repair；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 7/7；006/014/006-F 回归 28/28；主 Session scoped self-review Blocker/P1=`0/0`。无 Operation。

**已完成。** 不得改 FX-011 / FX-014。不得把 27-008 / 27-009 整页标 ready。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 前置 006 / 006-C / 006-F / 002-C | **closed** |
| `02` 改 `get` exact-ref / Admin query | **out of scope** |
| `03` 005 / 007 / 004 写路径 | **out of scope** |
| `04` Contract §0.6.10 | **closed**（本轮写入） |

## 1. 功能与目标

006 `isolate` 与 006-C `repair` 的 collection 闸从 `collections.get` 换成 `collections.getLive`。002-C 把 collection 升一档之后，旧行上的 stale `collectionRef.revision` 不再把 isolate/repair 打成 `APP_DATA_COLLECTION_NOT_FOUND`。

用户结果：

- bump 后 isolate 一条仍是 v1 的 older live：得到既有 `APP_DATA_MIGRATION_REQUIRED`（不是 NOT_FOUND），零写入。
- bump 前 isolate 同版本 corrupt 仍能 quarantined（006 回归）。
- bump 后 repair 一条 v1 quarantined：`APP_DATA_MIGRATION_REQUIRED`，仍 quarantined。

### 1.1 非目标

改 scan 分类；改 isolate 的 older/newer 语义；让 isolate 真的迁 schema；改 FX-011/014；改 003/005/007；Operation；public facade；把 008/009 标 ready。

## 2. 必要背景与系统边界

006-F / 003-A 已把 migrate 与 003 写路径改走 `getLive`。isolate 仍 `get(envelope.collectionRef)`：create v1 → bump → isolate 会 `NOT_FOUND`。repair 同样。

闸换成 `getLive` 后，006 既有步骤继续：older → `APP_DATA_MIGRATION_REQUIRED`；同版本 corrupt 才 isolate。本刀不发明新码。

scan / applyFence 也走同一 `requireReadyCollection`。调用方若传 stale ref，本刀一并改成 getLive，使 scan 在 bump 后仍能用旧 ref 计数 older。这是同一闸，不是扩大 isolate 语义。

N/A：12-005、27-008。

## 3. 架构位置与调用链

```text
isolate / repair / scan / applyFence
→ collections.getLive(ref)
→ 既有 006 / 006-C 控制顺序
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-006-G.md
packages/sdk/src/app-data/application/app-data-compatibility-service.ts
packages/sdk/src/app-data/application/app-data-repair-service.ts
packages/sdk/test/item-27/app-data-isolate-get-live.test.ts
packages/sdk/test/item-27/fixtures/isolate-get-live-v1.json
```

禁止改 Domain、FX-011/013/014、003–005/007 产品文件、`errors.ts`、`app-data-application-module.ts`、`host/**`、`public/**`、27-008/009 页首。

`requireReadyCollection` / repair 的 collection 闸改调 `getLive`。deps Pick 加上 `getLive`。控制顺序逐字 §0.6.10。

## 5. Contract

### CTR-ITEM-27-006

**Surface：** 既有 `createAppDataCompatibilityService` / `createAppDataRepairService`。`collections` Pick 为 `get | getLive | inspect`。无新方法，无 public export。

**输入 / 输出：** 与 006 / 006-C 相同。isolate/repair/scan/applyFence 用 `getLive` 找 live collection。

**稳定错误：** 复用 006 集合。无新码。bump 后 older isolate → `APP_DATA_MIGRATION_REQUIRED`，不是 `COLLECTION_NOT_FOUND`。

**Mock / 消费方：** Memory AtomicStore。直接消费者是本 Item test harness。

**版本：** `1`。isolate/repair 改回只 `get` 为 breaking。

## 6. 行为与边界

适用 BEH-011 fail closed。N/A：004/005/007。`get(stale)` 仍 NOT_FOUND。安全：fixture 无正文。FX-011/014 未 bump 时行为不变。

## 7. 验收

`FX-ITEM-27-026` 五行全过。006 / 006-C / 006-F 回归绿。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-isolate-get-live.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-compatibility.test.ts packages/sdk/test/item-27/app-data-repair.test.ts packages/sdk/test/item-27/app-data-collection-get-live.test.ts
git diff --check -- docs/items/ITEM-27-app-data-store packages/sdk/src/app-data/application/app-data-compatibility-service.ts packages/sdk/src/app-data/application/app-data-repair-service.ts packages/sdk/test/item-27/app-data-isolate-get-live.test.ts packages/sdk/test/item-27/fixtures/isolate-get-live-v1.json
```

DoD：五行绿；bump 后 isolate older 为 `MIGRATION_REQUIRED` 不是 `NOT_FOUND`；未 bump 的 isolate corrupt 仍 quarantined；006/014 回归绿；review Blocker/P1=0。

## 8. 失败与恢复

若必须改 isolate 去迁 schema、改 FX-011，或把 008/009 标 ready，停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 两处 collection 闸改 `getLive`。
3. fixture/test，跑 §7。
