# WO-ITEM-27-004 AppData unpublished stage + header commit

> 唯一开工入口。公共事实以 Contract §0.4 / CTR-ITEM-27-004 与 Behavior §1.6 / BEH-001/002/003/005/008 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-004` |
| Design anchor / revision | `app-data-secure-record-commit-v1` / `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.4；CTR-004/009；BEH-001/002/003/005/008 + §1.6 |
| 前置 | 001/002/003 `done/accepted`；`WO-ITEM-02-015` `done/accepted` |
| 迁移分类 | `借鉴 + 全新实现`；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 8/8；003/002/001 回归 145/145；review Blocker/P1=`0/0`。无 `write()` / Operation / ResultResource。

**可开始开发。** `BLOCK-27-004-01/02/03/04/05/06/07` 均已关闭或 out of scope（见 §0）。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 前置 001–003 | **closed** |
| `02` unpublished stage | **closed**（02-015） |
| `03` ResultResource | **out of scope**（body 只走 SecureContent） |
| `04` Host AppData capability | **closed**（不发明 `app-data@1`） |
| `05` Contract §0.4 | **closed**（本轮写入） |
| `06` 004 crash fixture | **closed**（`FX-ITEM-27-010`，不写 005 的 `atomic-batch-crash.json`） |
| `07` reconcile 载体 | **closed**（选 ②：不建 Operation；`APP_DATA_RECONCILIATION_REQUIRED`；replay=0） |

## 1. 功能与目标

让 `secure_content` / `mixed` collection 先 `beginStage`，再把 header 与 exact SecureContent ref 一次对 get/list 可见，再 `publish`。成功 envelope 无正文。失败在 stage 前零 mutation。crash：完整旧/新 header；orphan 可 GC。unknown header 只对账。

不激活 `runtime.appData`。Memory 不是安全证据。

### 1.1 非目标

改 Domain/002/003 persist；`write()`；ResultResource；Operation/event；Host command；batch/migration/purge-export；public facade；自动 destroy orphan。

## 2. 必要背景与系统边界

| 只消费 | 用法 |
|---|---|
| 001 Domain reduce | create present / update replace / purge |
| 002 registry | ready + `secure_content\|mixed` |
| 003 codec / AtomicStore | header CAS；禁止 `commit(null)` |
| 02-015 Port | `beginStage` / `inspectStage` / `publish` / `listUnpublished` / `destroy` |
| ITEM-05 | metadata / optional body schema instance |

## 3. 架构位置与调用链

```text
createAppDataSecureRecordCommitService
→ collections.get
→ validate metadata + body bound
→ SecureContentHostPort.beginStage
→ reduceAppDataRecordV1
→ AtomicStorePort.commit
→ publish
→ AppDataRecordMutationReceiptV1
```

零 Operation / 零 event / 零 ResultResource。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-004.md
packages/sdk/src/app-data/application/secure-record-commit-service.ts
packages/sdk/src/app-data/application/errors.ts
packages/sdk/test/item-27/secure-record-commit.test.ts
packages/sdk/test/item-27/fixtures/secure-record-commit-v1.json
```

禁止：Domain 四文件；002 四文件；`app-data-service.ts` / `record-store-codec.ts`；`host/**`；`session/**`；`public/**`；package/API；roadmap。

控制顺序与错误映射 **逐字执行 Contract §0.4.2 / §0.4.3**。AAD=`app-data:{collectionId}:{recordId}`。

## 5. Contract

### CTR-ITEM-27-004

- **Surface：** `createAppDataSecureRecordCommitService`；方法 `create` / `replace` / `purge`。不进入 public export。
- **输入 / 输出：** 见 §0.4.1。ok=`AppDataRecordMutationReceiptV1`。envelope `secureBody` 仅 ref 或 absent。
- **稳定错误：** 003 集合 + `APP_DATA_SECURE_CONTENT_UNAVAILABLE` + `APP_DATA_RECONCILIATION_REQUIRED`。`message===code`。
- **Mock / 消费方：** Memory SecureContent + AtomicStore；缺 capability 不得标 durable。003 get/list 消费 header。
- **版本：** application schema `1`。改变 unpublished→publish 顺序或改走 Operation 为 breaking。

## 6. 行为与边界

适用 BEH-001/002/003/005/008。N/A：batch、key-first 007、public SemVer。

并发：同 `expectedRevision` 一 winner。崩溃：见 `REC-01/02`。安全：plaintext 不得出现在 receipt/error/fixture expected。

## 7. 验收

`FX-ITEM-27-010` 十行必须全过。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/secure-record-commit.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-record.test.ts packages/sdk/test/item-27/app-data-domain.test.ts packages/sdk/test/item-27/collection-registry.test.ts
git diff --check -- docs/items/ITEM-27-app-data-store packages/sdk/src/app-data/application/secure-record-commit-service.ts packages/sdk/src/app-data/application/errors.ts packages/sdk/test/item-27/secure-record-commit.test.ts packages/sdk/test/item-27/fixtures/secure-record-commit-v1.json
```

DoD：§0 全关；十行 + 003 回归绿；无 `write()`；无 Operation/ResultResource；review Blocker/P1=0。

## 8. 失败与恢复

若必须改 Domain `secureBody`、003 persist、Host command 或改走 Operation，停止 `contract_review`。不自动 replay unknown header。

## 9. 开工顺序

1. 确认页首 `ready/ready`，无其他 writer 占 `app-data/application/**`。
2. 先追加 errors 两码，再 service，再 fixture/test。
3. 跑 §7。主 Session 更新 README / roadmap。
