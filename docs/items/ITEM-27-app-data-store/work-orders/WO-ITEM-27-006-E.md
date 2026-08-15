# WO-ITEM-27-006-E AppData metadata 单步 record migration

> 唯一开工入口。公共事实以 Contract §0.6.8 / CTR-ITEM-27-006 与 Behavior §1.8.3 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-006` 第五刀（单步 metadata migrate） |
| Design anchor / revision | `app-data-record-migrate-one-step-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.6.8；CTR-006/009；BEH-011 + §1.8.3 |
| 前置 | 001–006-D `done/accepted` |
| 迁移分类 | `借鉴` 003 persist + 002 attachment lease + Domain `finishLive`；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 11/11；006/003/001 回归 135/135；review Blocker/P1=`0/0`。无 Operation / 无 FX-003 链 / 无 002 schema bump。

**已完成。** 不得把 27-008 / 27-009 整页标 ready。不得跑 FX-003 v1→v2→v3。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 前置 001–006-D | **closed** |
| `02` 002 升 collection schema（002-C） | **out of scope**。本刀假定 collection **已经** ready 在目标 version |
| `03` Operation / ITEM-04 lease | **out of scope**（与 003–007 相同） |
| `04` 跑 FX-003 / 中间 version schema | **out of scope**。gap ≠ 1 只报 `APP_DATA_MIGRATION_REQUIRED` |
| `05` Domain 新 command kind | **out of scope**。只导出 `projectMigratedLiveRecordV1`，不改 FX-001 闭表 |
| `06` Contract §0.6.8 | **closed**（本轮写入） |

## 1. 功能与目标

给 ready `metadata` collection 一条生产 `migrateRecord`：当 live record 恰好落后 definition **一档**，调用 process-local **function** migrator，按**当前（目标）** metadata schema 校验，再写成新 live envelope（新 `definitionFingerprint`、`recordSchemaVersion=target`、revision+1）。003 get 再次可读；006 scan 的 `olderCount` 下降。

用户结果：旧 v1 行在已经注册为 v2 的 collection 上变成合法 v2 行，不半迁移、不改 collection Admin。

### 1.1 非目标

002 update 升 schema；Domain `kind:"migrate"`；v1→v2→v3 链式重放；中间 version schema；对 migrate 调 `assertWritable`；Operation / event / ResultResource；SecureContent / mixed；改 003 persist / 006 scan 语义；public facade；Host `app-data@1`；把 008/009 标 ready。

## 2. 必要背景与系统边界

006 第一刀只报告 older，禁止调 migrator。002 `update` 升高 `recordSchemaVersion` 仍 fail closed。Domain `assertBindings` 要求 envelope 与当前 definition fingerprint 一致，因此 **不能**拿 v1 planted row 走 003 `update` 或 Domain `update`。003 `create` 会把 revision 重置为 1，不能冒充 migrate。

002 允许 **register** 时就把 collection 建成 v2（chain 一步 + attachment）。本刀只服务这条已稳路径。全量「先升 collection 再连跑 chain」仍归 002-C / 后继刀。

002 的 `migratorCallbacks` 可以是 `object | function`。`{}` 足以让 collection 变 ready，但不能调用。本刀 `typeof callback === "function"`，否则 `APP_DATA_ATTACHMENT_MISSING`。

N/A：12-005、27-008。

## 3. 架构位置与调用链

```text
createAppDataMigrationService.migrateRecord
→ closed-read → store.get
→ collections.get（ready + metadata）
→ 恰好落后一档
→ attachments.resolveUseLease(chain 该步)
→ function(input) 同步
→ 003 同一 schema instance 校验目标 metadata
→ Domain projectMigratedLiveRecordV1
→ 一次 store.commit
→ 003 get live / 006 scan olderCount
```

零 Operation。不对 migrate 调 fence `assertWritable`（older 时 fence 就是 `migration_required`，会自我封锁）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-006-E.md
packages/sdk/src/app-data/domain/record.ts
packages/sdk/src/app-data/application/app-data-migration-service.ts
packages/sdk/test/item-27/app-data-record-migration.test.ts
packages/sdk/test/item-27/fixtures/record-migration-v1.json
```

禁止改 `commands.ts` / `collection.ts` / FX-001/003/004、002–007 已有产品文件、`errors.ts`（无新码）、`app-data-application-module.ts`、`host/**`、`public/**`、roadmap、27-008/009 页首。

`record.ts` **只允许**新增并导出 `projectMigratedLiveRecordV1`：复用既有 `finishLive` / fingerprint，把 `definitionFingerprint` 换成 **目标** definition，`recordSchemaVersion` 换成目标，`createdAtMs` 保留。禁止新增 command kind，禁止改 `reduceAppDataRecordV1` 闭集。

控制顺序逐字 §0.6.8。plant older：只允许 test 内合成 **v1** definition + Domain create + 生产 codec commit（与 006 `plantOlderV1` 同级）。成功路径必须走 production `migrateRecord`。

## 5. Contract

### CTR-ITEM-27-006

**Surface：** `createAppDataMigrationService` / `migrateRecord`；Domain `projectMigratedLiveRecordV1`。不进入 public export。006 scan/isolate/fence 签名不变。

**输入 / 输出：** `AppDataMigrateRecordInputV1` → `AppDataMigrateRecordReceiptV1`。migrator 同步闭集 `{fromSchemaVersion,toSchemaVersion,metadata}` → 下一个 metadata。receipt 无 metadata/body/owner。

**稳定错误：** 复用 003/006 集合。无新码。`message===code`。gap ≠ 1 → `APP_DATA_MIGRATION_REQUIRED`。非 function / lease 失败 → `APP_DATA_ATTACHMENT_MISSING`。migrator 抛错、thenable、目标 schema 失败 → `APP_DATA_RECORD_INVALID`，`store.commit=0`。

**Mock / 消费方：** Memory AtomicStore + process-local function。不证明 Host 加密。直接消费者是本 Item test harness。

**版本：** application schema `1`。改成 Operation、跑多步 chain、或半迁移为 breaking。

## 6. 行为与边界

适用 BEH-011 fail closed、BEH-002 脱敏。N/A：004 stage、005 batch、007 purge、OS sandbox、public SemVer。

并发：同 record 两 migrate 一 winner（CAS）。崩溃：commit 前全旧，unknown → `APP_DATA_RECONCILIATION_REQUIRED`，不自动重放。安全：issue path 对 metadata 用 `/<redacted>`；fixture / error 无 owner、正文、绝对路径。

## 7. 验收

`FX-ITEM-27-021` 八行必须全过。006/003 回归绿。001 Domain 99 行不得因本刀改 fixture。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-record-migration.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-compatibility.test.ts packages/sdk/test/item-27/app-data-record.test.ts packages/sdk/test/item-27/app-data-domain.test.ts
git diff --check -- docs/items/ITEM-27-app-data-store packages/sdk/src/app-data/domain/record.ts packages/sdk/src/app-data/application/app-data-migration-service.ts packages/sdk/test/item-27/app-data-record-migration.test.ts packages/sdk/test/item-27/fixtures/record-migration-v1.json
```

DoD：八行绿；成功后 003 get 为 live 且 `recordSchemaVersion===2`；v1-on-v3 零写入；非 function 零调用成功；无 Operation；不改 FX-001/003；review Blocker/P1=0。

## 8. 失败与恢复

若必须加 Domain `migrate` command、改 002 升 schema、调用 `assertWritable`、或开始逐步跑 v1→v2→v3，停止 `contract_review`。unknown commit 不自动重放。

## 9. 开工顺序

1. 确认页首 `ready/ready`，无其他 writer 占 `domain/record.ts`。
2. 先 Domain 投影，再 service，再 fixture/test。
3. 跑 §7。主 Session 更新 README 验收句。不得改 008/009 页首。
