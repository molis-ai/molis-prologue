# WO-ITEM-27-009-B wire migration into application module

> 唯一开工入口。公共事实以 Contract §0.9.1（本刀修订）/ CTR-ITEM-27-011 为准。本页只把已验收的 `createAppDataMigrationService` 装进 `createAppDataApplicationModule`。不激活 public facade，不写 27-008 Host。不得把 008 / 009 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-009` 第二刀（wire migration） |
| Design anchor / revision | `app-data-application-module-migration-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.9.1 本刀修订；CTR-011；BEH-001；§0.2.6 / §0.6.9 只调用 |
| 前置 | 009-A / 002-C / 006-F `done/accepted` |
| 迁移分类 | `借鉴` 009-A factory + 006-F `migrateRecord`；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 6/6；002-C/006-E/006-F 回归 26/26；主 Session scoped self-review Blocker/P1=`0/0`（TUI reviewer 鉴权失败，对照 WO+diff+测试复验）。无 public/composition/008。

**已完成。** 不得与其他 writer 同时改 `app-data-application-module.ts`。不得把 008 / 009 整页标 ready。

## 1. 功能与目标

009-A 用同一 `owner/store/clock/attachments` 装配了 collections / records / batches / compatibility / portability。当时 006-F 未验收：`migrateRecord` 还按 record 内嵌 stale `collectionRef` 走 `get`，002-C +1 bump 后会 `NOT_FOUND`。006-F 已把闸改成 `collections.getLive`，migration 现在可以安全进 module。

本刀只做一件事：在既有 factory 里构造 `createAppDataMigrationService`，把它作为 **第六个可枚举** 字段挂上 frozen module。调用方不必再手拼 migration deps。

用户结果：一条竖切仍是 register→create→export→purgeHeaders→purgeCollection；第二条竖切是 register v1 → create v1 → 002-C bump → `module.migration.migrateRecord`，旧行升到 live v2。

### 1.1 非目标

- 重写 `createAppDataMigrationService` / `getLive` / 002-C `update`
- 改 module **输入** 闭集；禁止新增 `migration` / Host / Operation 依赖
- public facade、`@prologue/sdk` export、API Report
- `composition/app-data-module.ts`
- 27-008 Host、`app-data@1`、Operation
- SecureContent 装配（仍缺 Host port）
- 把 `migration` 做成 non-enumerable / 隐藏键 / 测试里删掉再比五键
- register 直接建成 v2 再 Domain plant / import 旧行（本刀不走这条）
- 把 `WO-ITEM-27-009` / `WO-ITEM-27-008` 标 ready

## 2. 必要背景与系统边界

HEAD 已具备：

- 009-A：`packages/sdk/src/app-data/application/app-data-application-module.ts` 装配五服务，**不**构造 migration
- 002-C：ready metadata collection 允许 `recordSchemaVersion` 恰好 +1
- 006-E/F：`createAppDataMigrationService` 已存在；deps 要 `attachments` + `collections.getLive`；单步 gap=1

009 全量仍依赖 008 Operation 与 ITEM-01 export，本刀不解锁整页。N/A：12-005、27-008。

`createAppDataMigrationService` 的 deps 是 `owner,runtimeInstanceId,store,clock,collections,attachments`。`collections` 只要 `get | getLive | inspect`；module 已有的 registry 实例直接注入。migration **没有** `fence`；可选 `fence` 仍只转给 records / batches / portability。

009-A 测试现在断言：

```text
Object.keys(module) === ["collections","records","batches","compatibility","portability"]
```

本刀必须 **改这行断言**，加上第六键 `migration`。不得用 `Object.defineProperty` 藏键，也不得在测试里 `delete module.migration` 再比五键。

## 3. 架构位置与调用链

```text
createAppDataApplicationModule
→ closed-read deps（闭集不变）
→ createAppDataCollectionRegistryService
→ createMemoryAppDataAtomicHeaderCommit
→ createAppDataRecordService
→ createAppDataBatchService
→ createAppDataCompatibilityService
→ createAppDataPortabilityService（注入 batches）
→ createAppDataMigrationService({ owner, runtimeInstanceId, store, clock, collections, attachments })
→ Object.freeze({ collections, records, batches, compatibility, portability, migration })
```

`atomicBatch` 只内部注入，不出现在 module。无 `secure`。

CAS-02 调用链（全部走 module 已挂服务，禁止手拼 migration factory）：

```text
module.collections.register(v1)
→ module.records.create(v1 live)
→ module.collections.update(+1 bump，v2 schema + function migrator)
→ module.migration.migrateRecord
→ 可选 module.records.get 见 schema=2
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-009-B.md
packages/sdk/src/app-data/application/app-data-application-module.ts
packages/sdk/test/item-27/app-data-application-module.test.ts
packages/sdk/test/item-27/fixtures/application-module-v1.json
```

禁止改 002–007 产品文件（含 `app-data-migration-service.ts`、`collection-registry-service.ts`）、`public/**`、`composition/**`、`host/**`、`crates/**`、roadmap、`WO-ITEM-27-008.md` / `WO-ITEM-27-009.md` 页首、`WO-ITEM-27-009-A.md`。

装配规则：

1. deps 闭集一字不改：必选 `owner,runtimeInstanceId,store,clock,attachments`；可选 `fence`。extra / missing → throw `RUNTIME_OPTIONS_INVALID`。
2. 009-A 前五步顺序保持。在 portability 之后（或 collections 就绪后）调用已有 `createAppDataMigrationService`。只传入上列六键；不要把 `fence` / `atomicBatch` / `records` 塞进 migration。
3. frozen 对象 **own enumerable** 键顺序必须是：

   `collections, records, batches, compatibility, portability, migration`

4. 不改 migration 控制顺序。bump 后能迁，是因为 006-F `getLive` 已验收，不是本刀改闸。
5. Contract：修订 §0.9.1.1 / §0.9.1.2 为当前权威（六字段 + 上列装配）。新增 §0.9.1.4 `FX-ITEM-27-024`。§0.9.1.3 `FX-ITEM-27-020` 标 **superseded**，不再当本刀验收。Behavior §1.10 补 migration 与第二条竖切。README 加 `9B` 行；**008 / 009 保持 `incomplete` / `blocked`**。

CAS-02 的 v2 replacement 复用 FX-023 / FX-022：`recordSchemaVersion=2`，`migrationBaseSchemaVersion=1`，`dataClass` 不变，metadata 增加 `migrated: true` required，`migrationChain` 一项 `1→2`，`migratorCallbacks` 为 **function**（给 metadata 补 `migrated: true`）。禁止 Domain 直写旧 envelope，禁止 007 import 冒充旧行。

## 5. Contract

### CTR-ITEM-27-011

**Surface：** `createAppDataApplicationModule`。仍无 public export。本刀只给 `AppDataApplicationModuleV1` 增加可枚举 `migration: AppDataMigrationServiceV1`。`migrateRecord` 签名仍是 006-E/F 的 `AppDataMigrateRecordInputV1` → receipt。

**输入 / 输出：** deps 闭集仍是 `owner,runtimeInstanceId,store,clock,attachments`，可选 `fence`。输出六服务，且 `Object.keys` 恰好：

`collections,records,batches,compatibility,portability,migration`

`atomicBatch` 只内部注入，不出现在 module。无 `secure`。无 SQL / path / key。migration 不接收、不暴露 Host port。

**稳定错误：** 非法 deps → `RUNTIME_OPTIONS_INVALID`（factory throw）。业务错误仍走各服务既有码；本刀无新码。CAS-02 成功路径不得出现 `APP_DATA_COLLECTION_NOT_FOUND`（那是 bump 后误走 `get` 的旧病，006-F 已修）。

**Mock / 消费方：** Memory AtomicStore + VirtualClock。直接消费者是本 Item test harness。不得把 Memory 成功写成 Host / 008 证据。

**版本：** application module `1` 的 **009-B 修订**：五键冻结构被六键取代。对 009-A 测试而言这是允许的断言修正，不是新 public SemVer。藏起 `migration`、或以后再删掉第六键，视为 breaking。public composition / Operation 仍归后继 009 全量。

## 6. 行为与边界

两条竖切都必须在 **同一个** factory 产物上跑，禁止测试里再 `createAppDataMigrationService(...)`。

1. **CAS-01（009-A 竖切仍过）**  
   `Object.keys(module)` 含第六键 `migration`。随后 register → create → exportInventory → purgeHeaders → purgeCollection 每步 ok；最后 `collections.get` = `APP_DATA_COLLECTION_NOT_FOUND`。

2. **CAS-02（bump + migrate）**  
   新的 module 实例。register v1（`migrationChain=[]`）→ create 一条 v1 live → `collections.update` 按 002-C 升到 v2 → `module.migration.migrateRecord({ recordRef, expectedRevision:1, idempotencyKey })` ok；`fromSchemaVersion=1`，`toSchemaVersion=2`。可用 `records.get` 看 live schema=2。不要断言改 `get(stale collection rev)`——那仍是 `NOT_FOUND`，不在本刀范围。

负向：extra own key / 缺 `store` 仍 throw `RUNTIME_OPTIONS_INVALID`。N/A：Host 加密、OS sandbox、多步 v1→v3、plant/import。安全：fixture 无正文、无 key、无绝对路径。

009-A 源码禁令保留：module 源文件不得出现 `@prologue/sdk`、`composition/app-data-module`、`SecureContent`、`app-data@1`。

## 7. 验收

`FX-ITEM-27-024` 四行全过。路径仍是 `packages/sdk/test/item-27/fixtures/application-module-v1.json`（**不**新开 fixture 文件）。`fixtureId==="FX-ITEM-27-024"`。root 恰好 `schemaVersion,fixtureId,cases`。009-A 的 `MODULE_KEYS` 必须改成六键；这是对 009-A 断言的修订，不是另写一套隐藏键测试。

| id | given | expected |
|---|---|---|
| `CAS-01-keys-and-vertical` | module | `Object.keys` 六键且含 `migration`；009-A 竖切每步 ok；最后 get collection `NOT_FOUND` |
| `CAS-02-bump-migrate` | module | register v1 + create v1 + 002-C bump + `module.migration.migrateRecord` ok；`from=1,to=2` |
| `NEG-01-extra-dep` | extra-dep | factory throw `RUNTIME_OPTIONS_INVALID` |
| `NEG-02-missing-store` | missing-store | factory throw `RUNTIME_OPTIONS_INVALID` |

四行不够干净时不得删 CAS-02 去迁就；也不得为了凑行去测 plant/import。源码禁令可留在 fixture 外的同一个 test 文件。

回归：002-C / 006-F 原测试绿（本刀不改那些文件，只证明仍调用同一生产实现）。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-application-module.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-collection-schema-bump.test.ts packages/sdk/test/item-27/app-data-record-migration.test.ts packages/sdk/test/item-27/app-data-collection-get-live.test.ts
git diff --check -- packages/sdk/src/app-data/application/app-data-application-module.ts packages/sdk/test/item-27/app-data-application-module.test.ts packages/sdk/test/item-27/fixtures/application-module-v1.json
```

DoD：四行绿；`Object.keys` 第六键是可枚举 `migration`；009-A 竖切仍过；bump 后只通过 `module.migration` 迁成功；无 public / composition / host 新文件；008 / 009 页首仍 `incomplete` / `blocked`；review Blocker/P1=0。

## 8. 失败与恢复

若必须写 public export、`composition/app-data-module.ts`、Operation、SecureContent、改 006 闸、Domain plant 旧行，或把 008 / 009 标 ready，停止 `contract_review`。

factory 一旦开始接受第六个 **输入** 依赖，或输出键顺序把 `migration` 插到中间、做成不可枚举，先回到本页，不要用测试技巧遮过去。

## 9. 开工顺序

1. 确认页首 `ready/ready`，无其他 writer 占 `app-data-application-module.ts`。
2. 只装配 `createAppDataMigrationService`，改 frozen 六键。
3. 同文件 fixture 改为 `FX-ITEM-27-024` 四行；修正 009-A `MODULE_KEYS`；补 CAS-02。
4. 修订 §0.9.1 / Behavior §1.10 / README `9B`。
5. 跑 §7。不得改 008 / 009 页首。
