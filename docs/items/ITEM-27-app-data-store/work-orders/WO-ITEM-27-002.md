# WO-ITEM-27-002 — AppData collection registry application boundary

> 本文件是本 Work Order 的唯一技术需求书。公共事实以 Contract `1.0.0-draft.4` §0.2 与 Behavior §1.3 为准；本页只冻结切片范围、allowlist、argv 与非目标。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-002` |
| Design anchor / revision | `app-data-collection-registry-v1` / `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |

**最终验收：`ACCEPT`。** VAL-003 23/23；VAL-001 99/99；review Blocker/P1=`0/0`。compile → Domain → Admin → attachment；success hex 只抄 Contract。
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | ITEM-27 Contract `1.0.0-draft.4` §0.2 / CTR-001/002/009；Behavior §1.3 |
| 前置 | `WO-ITEM-27-001` `done/accepted`（`635d56e`） |
| 迁移分类 | `借鉴 + 全新实现`；Adeptify process registry 只作行为参考，vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 | 事实 |
|---|---|---|
| `BLOCK-27-002-01` Admin create/update/get/list | **closed** | ITEM-06 WO-002/002-A/003/003-A `done/accepted`。本切片只消费 mutation + query，不调用 delete |
| `BLOCK-27-002-02` AtomicStore/Clock consumer | **closed** | ITEM-02 WO-003/012 `done/accepted`。Admin 已用 generic `AtomicStorePort`；本切片不新增 Host command/capability/kind |
| `BLOCK-27-002-03` attachment registry | **closed** | ITEM-06 WO-006/006-A `done/accepted`。callback 为 opaque `object\|function`；本切片 resolve 身份，不 invoke |
| `BLOCK-27-002-04` raw schema compile | **closed** | ITEM-05 `compileJsonSchemaV1` 是唯一 keyword producer；Domain 仍只走 `validateCompiledJsonSchemaOutputV1` |
| `BLOCK-27-002-05` delete / reference truth | **out of scope** | `deny_while_referenced` 需要 record 关系，归 WO-007。禁止 `createNoActiveReferenceTruthAdapter` |
| `BLOCK-27-002-06` Host AppData authority | **out of scope** | 禁止发明 `app-data@1`、`AppDataCommitPort`、第二 AtomicStore kind 或 Host resource |
| `BLOCK-27-002-07` Operation / event / public / factory | **out of scope** | ITEM-04 event、`runtime.appData`、`appDataCollectionAdminConformanceFactory` 分别归后继 WO |
| `BLOCK-27-002-08` FX-008 literal oracle | **closed** | Contract §0.2.4 冻结 `AppDataRegistryFixtureFileV1` 与 21 行 `id/op/given/input/expected`。success `definitionFingerprint` 只抄 §0.1.9.6。无 UNCOMPUTED |
| `BLOCK-27-002-09` raw schema encoder-bytes | **closed** | §0.2.4 抄齐 ITEM-05 `valid-object-closed-reversed` raw schema 与 compiled `schemaFingerprint` / `schemaCanonicalJson` / `metrics.canonicalBytes=200` |
| `BLOCK-27-002-10` Admin changedFieldsDigest | **closed** | §0.2.2 冻结 prefix、`schemaVersion="1"`、`maxCanonicalBytes=524288`、`codecId`、DEF-01 digest hex。Admin `snapshot.fingerprint` 不是 AppData identity |
| `BLOCK-27-002-11` tombstone plant | **closed** | §0.2.3 冻结 test-only `createAdminTombstone` + `createAdminTombstoneCodec` + stored-record `store.commit`。无 production delete |

## 1. 功能与目标

交付 collection registry 的 application 边界：raw schema 编译为 Domain definition，经 ITEM-06 Admin 持久化，并用 process-local attachment registry 决定 `registered` 或 `ready`。

用户结果：同一 owner 可 register/update/get/list/inspect；缺 attachment 仍可 inspect，但不能当 ready 读写；重启后必须 exact reattach；非法输入在 Admin commit 前零 mutation。

本切片不让 `runtime.appData` 可用，不声称 record CRUD、migration fence、Host durability 或 Mock 安全证据已完成。

## 2. 必要背景与系统边界

| 前置 | 本任务只消费 |
|---|---|
| ITEM-27 WO-001 `635d56e` | Domain 八函数与 §0.1.9.6 hex。不改 Domain 四文件 |
| ITEM-06 mutation/query/attachment | `createAdminMutationLedger/Service`、`createAdminQueryService`、`createExecutableAttachmentRegistry`、`canonicalizeAdminDefinition`、stored-record + `createAdminTombstoneCodec`。不调用 `createAdminDeleteService` / freeze / conformance kit |
| ITEM-02 AtomicStore + Clock | 经 Admin 消费 `AtomicStorePort` / `ClockPort`。测试用 `createAtomicStoreKernel` + `createVirtualClock` |
| ITEM-05 compile + kernel seam | Application `import { compileJsonSchemaV1 } from "../../function/domain/contract.js"`；Domain 继续只 import `kernel/compiled-schema.js` |

Adeptify 只借鉴 register 前校验、descriptor 与 callback 分离；不得复制 Map registry、物理 delete 或 Host 新权威。

明确不做：delete/purge、record CRUD、secure body、atomic batch、migration 持久态、ITEM-04 Operation/event、public/composition/API Report、Host adapter/Rust、conformance factory、第二 Store/ledger/cursor、`Date`/`random` 业务时钟。

## 3. 架构位置与调用链

```text
future public facade（WO-009；本 WO 不存在）
→ AppDataCollectionRegistryServiceV1（本 WO）
   ├─ compileJsonSchemaV1（ITEM-05；throw CONTRACT_INVALID）
   ├─ validateCanonical… / createRegistered… / reduce…（WO-001 Domain）
   ├─ Admin mutation/query（ITEM-06；T=Domain definition）
   └─ attachment attach/resolveUseLease（ITEM-06；process-local）
→ Admin → AtomicStore/Clock（已有 generic Host Port）
→ detached application snapshot / inspect / 安全错误
```

- `admin-registration.ts`：`createAppDataCollectionAdminBinding`。kind `app-data-collection`、definition/query codec、`projectState≡active`、ledger+mutation+query。不导出 conformance factory，不装配 delete
- `collection-registry-service.ts`：`createAppDataCollectionRegistryService`。compile、Domain、Admin、attachment 编排与错误投影
- `application/errors.ts`：本切片 application error factory；不得改 Domain `errors.ts`

## 4. 技术逻辑

实现必须服从 Contract §0.2 与 Behavior §1.3。控制顺序：

1. 先 closed-read 命令。`owner` / `runtimeInstanceId` 只来自构造注入。
2. raw `JsonSchema` 用固定 `APP_DATA_SCHEMA_COMPILE_LIMITS_V1` **try/catch** `compileJsonSchemaV1`。throw `CONTRACT_INVALID` → §0.2.1 投影 path → `APP_DATA_COLLECTION_INVALID`，`message===code`，Admin mutation=0。再交给 Domain `validateCanonicalAppDataCollectionDefinitionV1`。
3. Admin `T` 只存 Domain definition（含 `definitionFingerprint`）。`canonicalBytes` / `changedFieldsDigest` 按 §0.2.2。Admin `snapshot.fingerprint` 不是 AppData identity。
4. register：Admin create 成功后按 §0.2 派生 snapshot。optional callback 只在 commit 后 attach；attach 失败不回写 Admin 行。
5. update：replacement 先 compile+Domain。`collectionId` 漂移或同 fingerprint（非 same-key replay）→ `APP_DATA_COLLECTION_INVALID`。`recordSchemaVersion` 变化 → `APP_DATA_MIGRATION_REQUIRED`。其余走 Admin update CAS。
6. get/inspect：参数是 `ExactRef<"app-data-collection">`。跨 owner / 缺席 / tombstone 同形 `APP_DATA_COLLECTION_NOT_FOUND`。
7. list=`{filter:{schemaVersion:1}, limit, cursor?}`。不 resolve attachment，只投影 summary + Host 单 raw page cursor。
8. attachValidator / attachMigrator：参数是 `AttachmentInput`。descriptor 必须匹配 persisted protocol 且 `descriptor.ref` 等于 current collection exact ref。不 invoke callback。
9. 派生：live+全 attachment resolved → `createRegistered` + `compatibility_ready` → `ready`；否则停在 `registered`。本切片不持久化 `migration_*` / `purging` / `reconciliation_required`。
10. Clock：Domain `clockMs` 取 Admin snapshot 的 `createdAtMs`/`updatedAtMs`。不读 `Date.now`。

禁止：发明 Host capability/command/kind；Application 直写第二条 AtomicStore kind；Domain import Admin/AtomicStore/Function compiler；Admin fingerprint 冒充 Domain fingerprint；silent latest；Memory 成功冒充 Host 加密/跨进程 durability。

## 5. Contract

### CTR-ITEM-27-002

**Surface：** 内部 `createAppDataCollectionRegistryService` 与 `createAppDataCollectionAdminBinding`。构造闭集 `{owner, runtimeInstanceId, store, clock, attachments}`。方法：`register`/`update`/`get(ExactRef)`/`inspect(ExactRef)`/`list({filter:{schemaVersion:1},limit,cursor?})`/`attachValidator(AttachmentInput)`/`attachMigrator(AttachmentInput)`。不进入 `@prologue/sdk` / `@prologue/sdk/app-data`。

**输入 / 输出：** Contract §0.2 的 register/update/get/list/inspect/attach*。成功值为 detached frozen application snapshot 或 inspect/page；失败为 `AppDataApplicationResult` error 臂，与 Domain 同形 `{status:"ok"|"error"}`。

**稳定错误：** `APP_DATA_COLLECTION_INVALID`、`APP_DATA_COLLECTION_INCOMPATIBLE`、`APP_DATA_COLLECTION_NOT_FOUND`、`APP_DATA_ATTACHMENT_MISSING`、`APP_DATA_REVISION_CONFLICT`、`APP_DATA_MIGRATION_REQUIRED`、`IDEMPOTENCY_CONFLICT`。Store/Clock `STORAGE_*` / `CLOCK_UNSAFE` / `HOST_RESPONSE_INVALID` 保持 Runtime owner，不改码。

**Mock / 消费方：** `FX-ITEM-27-008`（§0.2.4 行表）+ focused test 驱动 production 函数。后继 WO-003 是唯一 record 消费者。Mock 不得声称 Host durability。

**版本：** application / Admin registration / filter / summary schema `1`。派生规则、compile limits、fingerprint 分层或 owner 注入变化为 breaking/security review。

## 6. 行为与边界

commit 前失败：Admin/Store mutation 次数为 0。commit 后 attach 失败：保留 Admin 行，返回 `registered` + missing，不重写 definition。same-key replay 不新增 revision。并发同 id create 只有一个 Admin winner。重启后 attachment 槽为空，必须 exact reattach 才回到 `ready`。

### 6.1 文件范围

允许：

- `packages/sdk/src/app-data/admin-registration.ts`
- `packages/sdk/src/app-data/application/collection-registry-service.ts`
- `packages/sdk/src/app-data/application/errors.ts`
- `packages/sdk/test/item-27/fixtures/collection-registry-v1.json`
- `packages/sdk/test/item-27/collection-registry.test.ts`

禁止修改 Domain 四文件、既有 FX-001/003/004 hex、`public/**`、`composition/**`、`ports/**`、`testing/**`、`crates/**`、package/barrel/API Report、其他 Item、kernel/Admin/AtomicStore source。Fixture 不得含 secret、绝对路径、callback 体或 Admin/Domain 混用 fingerprint。`FX-ITEM-27-008` 必须手写 §0.2.4 二十一列；success fingerprint / compiled encoder-bytes / `changedFieldsDigest` 只抄 Contract，不得从 candidate 回填。

## 7. 验收

正向：`REG-01` raw schema register+attach → `ready`，`definitionFingerprint` 等于 §0.1.9.6 `DEF-01`，compiled schema 等于 ITEM-05 `valid-object-closed-reversed` encoder-bytes；`REG-02` 无 callback → `registered` 可 inspect；`ATT-01` reattach 后变 `ready`；`LST-01` 稳定一页。

负向：`NEG-REG-extra-key` / `NEG-REG-compile-keyword` 在 commit 前 `APP_DATA_COLLECTION_INVALID`；`NEG-GET-absent` / `cross-owner` / `tombstone` 同形 `NOT_FOUND`；attachment key/version/fingerprint/ref 漂移 `APP_DATA_ATTACHMENT_MISSING`。

边界：limits 沿用 Domain；`NEG-UPD-same-fp` 拒绝；`NEG-UPD-schema-version` `MIGRATION_REQUIRED` 且零 mutation。

恢复：`REC-01` Admin commit 后 attach 失败不回写；`REC-02` 进程重启后为 `registered`；`REC-03` same-key 重放原 receipt。

并发：`CON-01` 同 `collectionId` 两个 create 只有一个 live revision 1。

命令（cwd repository root）：

- `VAL-ITEM-27-003`：`node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/collection-registry.test.ts`（timeout 180s，exit 0）
- `VAL-ITEM-27-004`：`node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024 --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/app-data/admin-registration.ts packages/sdk/src/app-data/application/collection-registry-service.ts packages/sdk/src/app-data/application/errors.ts packages/sdk/test/item-27/collection-registry.test.ts`（timeout 180s，exit 0）
- `VAL-ITEM-27-001`：`node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-domain.test.ts`（timeout 180s，exit 0）

DoD：allowlist 完整；正负/边界/恢复/并发代表场景通过；source 确认无 Host 新权威、无 delete/factory/public、Domain 无 Function/Admin/Store import；diff 无 Domain hex 回填；fresh scoped review Blocker/P1=0。

## 8. 失败与恢复

验证失败只修本 allowlist 且与 §0.2 一致的缺陷。若必须改变 public/Port/Host capability、ITEM-06 generic、ITEM-05 compiler、Domain state/preimage 或文件 owner，停止并回到 contract review。完成后交给 WO-003；本 WO 不更新 roadmap、不 stage/commit。

无外部副作用。同一失败两次有目的修正仍不能用 Contract 解释时停止。

## 9. 开工顺序

1. 只读 Contract §0.2、Behavior §1.3 与本页 allowlist。
2. 写 `admin-registration.ts`：kind/codec/`projectState=active`/mutation+query；tombstone codec 仅满足 stored-record 闭集，不暴露 delete。
3. 写 application error + registry service；compile 只经 ITEM-05 producer，throw 走 §0.2.1。
4. 手写 `FX-ITEM-27-008`：按 §0.2.4 抄 expected；Domain success fingerprint 只抄 §0.1.9.6；`changedFieldsDigest` 只抄 §0.2.2。
5. 跑 VAL-003/004/001；不得改 kernel/Admin/Domain hex。
