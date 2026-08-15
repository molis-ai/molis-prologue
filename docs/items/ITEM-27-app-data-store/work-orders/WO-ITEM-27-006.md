# WO-ITEM-27-006 AppData compatibility scan + corrupt isolation（第一刀）

> 唯一开工入口。公共事实以 Contract §0.6 / CTR-ITEM-27-006 与 Behavior §1.8 / BEH-002/005/011 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-006` 第一刀（scan + isolate） |
| Design anchor / revision | `app-data-compatibility-scan-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.6；CTR-006/009；BEH-002/005/011 + §1.8 |
| 前置 | 001–005 `done/accepted` |
| 迁移分类 | `借鉴 + 全新实现`；003 persist / Domain quarantine `借鉴`；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 13/13；001–005 回归 166/166；review Blocker/P1=`0/0`。零 Operation / 零 migrator / 零半迁移。

**可开始开发。** `BLOCK-27-006-01`～`07` 均已关闭或 out of scope（见 §0）。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 前置 001–005 | **closed** |
| `02` CTR-04-002 Operation | **out of scope** |
| `03` CTR-04-006 ResultResource | **out of scope** |
| `04` 跑 FX-003 v1→v2→v3 | **out of scope**（后继刀） |
| `05` Host undecodable / AppDataCommitPort | **out of scope** |
| `06` 002 `isolatedRecordCount` | **closed**（不改 002；计数只在 006 receipt） |
| `07` Contract §0.6 / `FX-ITEM-27-011` | **closed**（本轮写入） |

## 1. 功能与目标

给 ready `metadata` collection 一份只读 compatibility scan，以及把**同版本** semantic corrupt record 隔离成 quarantined 的 production API。未知较新 schema fail closed；较低 schema 只报需要迁移，不升级、不半迁移。其它 collection 不受影响。

不激活 `runtime.appData`。不声称 Host 加密或跨进程 durability。

### 1.1 非目标

改 Domain / 002 / 003 persist / 004 / 005；Operation/event/lease；调用 migrator；collection 迁到 `migrating`/`failed`；byte-undecodable 挽救；`AppDataCommitPort`；public facade；改 `schema-migration-chain.json` / `corrupt-records.json`。

## 2. 必要背景与系统边界

| 只消费 | 用法 |
|---|---|
| 001 Domain reduce | `quarantine` |
| 002 registry | ready + `dataClass="metadata"` + `quarantinePolicy` |
| 003 codec / list 窗口 / schema instance | scan 分页与 metadata 校验 |
| ITEM-05 | 与 003 同一 `validateJsonValueAgainstCompiledSchemaV1` |

003 的 quarantine 只是 test plant。本刀是唯一 production isolate。

## 3. 架构位置与调用链

```text
createAppDataCompatibilityService
→ scan: collections.get → store.list 一页 → 分类 → receipt
→ isolate: get → 必须 corrupt → Domain quarantine → store.commit 一次
→ 003 get/list 观察
```

零 Operation / 零 migrator / 零 005 `commitAtomic`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-006.md
packages/sdk/src/app-data/application/app-data-compatibility-service.ts
packages/sdk/test/item-27/app-data-compatibility.test.ts
packages/sdk/test/item-27/fixtures/compatibility-scan-v1.json
```

禁止改 `errors.ts`（不追加新码）、Domain 四文件、002 四文件、003/004/005 产品文件、`host/**`、`session/**`、`public/**`、package/API、roadmap、Domain fixture `schema-migration-chain.json` / `corrupt-records.json`。

控制顺序 **逐字执行 Contract §0.6.2 / §0.6.3**。

plant older/newer/corrupt：只允许 test 内 Domain reduce + 生产 codec commit。isolate 成功必须走 service。

## 5. Contract

### CTR-ITEM-27-006（本刀切片）

- **Surface：** `createAppDataCompatibilityService`；`scan` / `isolate`。不进入 public export。
- **输入 / 输出：** 见 §0.6.1。
- **稳定错误：** 既有 003/005 集合。无新码。`message===code`。
- **Mock / 消费方：** Memory AtomicStore；003 get/list。
- **版本：** application schema `1`。改成 Operation、调用 migrator、或半迁移为 breaking。

## 6. 行为与边界

适用 BEH-002/005/011。N/A：004 stage、005 batch、007 purge、public SemVer。

并发：同 record 两 isolate 一 winner。崩溃：commit 前全旧，unknown 只对账。安全：issue path 对 metadata 用 `/<redacted>`；fixture / error 无 owner、正文、绝对路径。

## 7. 验收

`FX-ITEM-27-011` 十行必须全过。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-compatibility.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-record.test.ts packages/sdk/test/item-27/app-data-domain.test.ts packages/sdk/test/item-27/collection-registry.test.ts packages/sdk/test/item-27/secure-record-commit.test.ts packages/sdk/test/item-27/app-data-batch.test.ts
git diff --check -- docs/items/ITEM-27-app-data-store packages/sdk/src/app-data/application/app-data-compatibility-service.ts packages/sdk/test/item-27/app-data-compatibility.test.ts packages/sdk/test/item-27/fixtures/compatibility-scan-v1.json
```

DoD：§0 全关；十行 + 001–005 回归绿；零 Operation/migrator 调用；不改 Domain FX-003/004；review Blocker/P1=0。

## 8. 失败与恢复

若必须改 Domain、发明 Host command、改走 Operation，或开始逐步迁 schema，停止 `contract_review`。unknown isolate 不自动重放。

## 9. 开工顺序

1. 确认页首 `ready/ready`，无其他 writer 占 `app-data/application/**`。
2. 先 service，再 fixture/test。
3. 跑 §7。主 Session 更新 README / roadmap。
