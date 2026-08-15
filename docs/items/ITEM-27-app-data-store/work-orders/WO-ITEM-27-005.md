# WO-ITEM-27-005 AppData bounded atomic batch（metadata 第一刀）

> 唯一开工入口。公共事实以 Contract §0.5 / CTR-ITEM-27-005 与 Behavior §1.7 / BEH-002/005/006/007 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-005` 第一刀（metadata atomic batch） |
| Design anchor / revision | `app-data-atomic-batch-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.5；CTR-005/009；BEH-002/004/005/006/007 + §1.7 |
| 前置 | 001/002/003/004 `done/accepted`；`CTR-ITEM-02-003` AtomicStore 已 accepted |
| 迁移分类 | `借鉴 + 全新实现`；003 persist / CAS `借鉴`；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 13/13；001/002/003/004 回归 153/153；review Blocker/P1=`0/0`。无 Operation / ResultResource / `AppDataCommitPort`；服务 header 路径 `store.commit=0`。

**可开始开发。** `BLOCK-27-005-01`～`08` 均已关闭或 out of scope（见 §0）。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 前置 001–004 | **closed** |
| `02` CTR-02-003 单行 AtomicStore | **closed**（header 写入只走本页窄 `commitAtomic`，禁止 `store.commit` 循环） |
| `03` CTR-02-004 Journal | **out of scope**（不建 batch journal） |
| `04` CTR-04-002 Operation | **out of scope**（与 003/004 相同） |
| `05` CTR-04-006 ResultResource | **out of scope**（与 004 相同） |
| `06` `AppDataCommitPort` / ACT-008 | **out of scope**（不发明 scan/quarantine/Host adapter） |
| `07` Host atomic-batch capability | **closed**（缺 capability → `APP_DATA_BATCH_UNSUPPORTED`，不降级逐条 LWW） |
| `08` Contract §0.5 / `FX-ITEM-27-002` 第一刀 | **closed**（本轮写入；secure stage/finalize 行留给后继刀） |

## 1. 功能与目标

让同一 ready `metadata` collection 上的 1..`maxBatchMutations` 条 create/update/delete **要么全部新 header 可见，要么全部仍是旧 header**。缺 atomic-batch capability 时 fail closed。用户拿到一份 batch receipt，或同形安全错误。

不激活 `runtime.appData`。Memory 原子边界不是 Host 安全证据。

### 1.1 非目标

改 Domain / 002 / 003 persist / 004 stage；`store.commit` 循环当 batch；`AppDataCommitPort`；Host command / `app-data@1`；Operation/event/ResultResource；secure/mixed mutation；migration/purge；public facade；自动 destroy。

## 2. 必要背景与系统边界

| 只消费 | 用法 |
|---|---|
| 001 Domain reduce | create present / update preserve / delete tombstone |
| 002 registry | ready + `dataClass="metadata"` |
| 003 codec / AtomicStore | `get`/`list` 观察；**禁止** batch header 走 `store.commit` |
| ITEM-05 | metadata instance 校验（与 003 同一 seam） |

`AtomicStorePort.commit` 是单 key。逐条 commit = 部分成功 / LWW，Contract 禁止。本刀注入窄 `AppDataAtomicHeaderCommitPortV1`。Memory harness 声明 `available` 并在一次 `commitAtomic` 内提交；未声明 → 业务 header 写 = 0。

## 3. 架构位置与调用链

```text
createAppDataBatchService
→ collections.get
→ 逐条 validate + reduce（零写入）
→ 全 replay → 原 receipt
→ atomicBatch.commitAtomic（一次）
→ AppDataAtomicBatchReceiptV1
```

零 Operation / 零 event / 零 SecureContent / 零 `AppDataCommitPort`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-005.md
packages/sdk/src/app-data/application/app-data-batch-service.ts
packages/sdk/src/app-data/application/errors.ts
packages/sdk/test/item-27/app-data-batch.test.ts
packages/sdk/test/item-27/fixtures/atomic-batch-crash.json
```

禁止：Domain 四文件；002 四文件；`app-data-service.ts` / `record-store-codec.ts` / `secure-record-commit-service.ts`；`host/**`；`session/**`；`public/**`；package/API；roadmap。

`errors.ts` **只追加** `APP_DATA_BATCH_UNSUPPORTED`（`retry:"never"`，`recovery:"fix_input"`）。

控制顺序与错误映射 **逐字执行 Contract §0.5.2 / §0.5.3**。实现者不得调用 003 的 `create`/`update`/`delete`（那些会单行 commit）。

## 5. Contract

### CTR-ITEM-27-005（本刀切片）

- **Surface：** `createAppDataBatchService`；方法 `commit`。`createMemoryAppDataAtomicHeaderCommit` 仅测试 / Memory，不是 Host Port。不进入 public export。
- **输入 / 输出：** 见 §0.5.1。ok=`AppDataAtomicBatchReceiptV1`。
- **稳定错误：** 003 集合 + `APP_DATA_BATCH_UNSUPPORTED` + `APP_DATA_RECONCILIATION_REQUIRED`。`message===code`。
- **Mock / 消费方：** Memory `commitAtomic` + `createAtomicStoreKernel`；缺 capability 不得标 Host durable。
- **版本：** application schema `1`。改成逐条 `store.commit`、改走 Operation、或发明 `AppDataCommitPort` 为 breaking。

## 6. 行为与边界

适用 BEH-002/004/005/006/007。N/A：004 stage、007 key-first、public SemVer、ITEM-04 journal。

并发：同 record 同 `expectedRevision` 跨 batch 一 winner。崩溃：`REC-01` 全旧，`REC-02` 全新政对账。安全：fixture / error 无 owner、正文、绝对路径。

## 7. 验收

`FX-ITEM-27-002` 十行必须全过。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-batch.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-record.test.ts packages/sdk/test/item-27/app-data-domain.test.ts packages/sdk/test/item-27/collection-registry.test.ts packages/sdk/test/item-27/secure-record-commit.test.ts
git diff --check -- docs/items/ITEM-27-app-data-store packages/sdk/src/app-data/application/app-data-batch-service.ts packages/sdk/src/app-data/application/errors.ts packages/sdk/test/item-27/app-data-batch.test.ts packages/sdk/test/item-27/fixtures/atomic-batch-crash.json
```

DoD：§0 全关；十行 + 003/004 回归绿；header 路径 `store.commit` 次数 = 0；无 Operation/ResultResource/`AppDataCommitPort`；review Blocker/P1=0。

## 8. 失败与恢复

若必须改 003 persist、发明 Host command、改走 Operation，或把逐条 commit 当成原子，停止 `contract_review`。unknown `commitAtomic` 不自动重放。

## 9. 开工顺序

1. 确认页首 `ready/ready`，无其他 writer 占 `app-data/application/**`。
2. 先追加 error 一码，再 service + Memory port，再 fixture/test。
3. 跑 §7。主 Session 更新 README / roadmap。
