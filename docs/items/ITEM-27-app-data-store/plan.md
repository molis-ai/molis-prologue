# ITEM-27 AppData Store Plan

本文件只定义交付方法；Item、依赖、里程碑与状态仍只以 `../ITEM-01-repository-governance/roadmap.md` 为准。

## 1. 目标与非目标

目标：交付 `runtime.appData` / `@prologue/sdk/app-data`，让 App 在不接触 Host repository、SQL、数据库路径或加密 key 的前提下注册 typed collection，并完成 CAS CRUD、稳定分页、atomic batch、SecureContent header/ref 提交、schema migration、export/import/purge 与 Runtime/Mock parity。

精确覆盖：`APP-01`、`APP-02`、`APP-03`、`APP-04`、`APP-05`、`APP-06`、`APP-07`、`APP-08`、`KIT-01`、`KIT-03`、`KIT-05`、`KIT-06`、`REL-01`、`REL-06`、`DX-01`、`DX-03`、`AC-21`与 `G9`。`G9` 只由 M8 的 Flyleaf-shaped build/test conformance 关闭，不扩大 AppData Runtime facade。消费场景引用 `S12`，但 Flyleaf/Elsewhere/Pocket Museum/Collision 的产品实体、UI 与生命周期不归本 Item。

非目标：

- 不把 Project、Journey、Exhibition、Preference、Thread 等产品对象加入 Prologue Domain。
- 不公开 `AtomicStore`、Host transaction、raw SQL、数据库路径、密钥或通用 repository handle。
- 不把 `ResultResource` 当作产品索引或查询数据库。
- 不迁移 credential、authorized-root grant 或跨 app/owner 数据。
- 不在本 Item 实现 Adeptify 兼容层；旧数据导入由 ITEM-30 调用本 Item 的 public import/migration 合同。
- 不把 synthetic Flyleaf-shaped conformance 当成真实 Flyleaf cutover；生产迁移、旧 owner 删除与真实 Tauri 证据仍归 ITEM-30。

## 2. 精确前置合同

| 前置 | 本 Item 消费方式 |
|---|---|
| `CTR-ITEM-01-001`, `CTR-ITEM-01-005`, `CTR-ITEM-01-006`, `CTR-ITEM-01-007` | 新 public subpath、testing surface、capability truth、`flyleaf-shaped-adapter` starter manifest 与 clean tarball consumer；ITEM-01 仍是模板唯一 owner |
| `CTR-ITEM-02-001`, `CTR-ITEM-02-003`, `CTR-ITEM-02-004`, `CTR-ITEM-02-005` | Runtime identity、CAS/journal/lease、SecureContent 与 Host capability truth |
| `CTR-ITEM-04-002`, `CTR-ITEM-04-003`, `CTR-ITEM-04-004`, `CTR-ITEM-04-005`, `CTR-ITEM-04-006` | Operation/Attempt、事件、resource、purge 与 recovery classifier。ACT-003 **不**消费 002/003：该切片不创建 Operation、不 append event |
| `CTR-ITEM-06-001`, `CTR-ITEM-06-002`, `CTR-ITEM-06-003`, `CTR-ITEM-06-004`, `CTR-ITEM-06-005`, `CTR-ITEM-06-006`, `CTR-ITEM-06-007` | typed registry、exact ref、attachment 与 conformance kit |
| `CTR-ITEM-12-001`, `CTR-ITEM-12-002`, `CTR-ITEM-12-005`, `CTR-ITEM-12-009`, `CTR-ITEM-12-010` | owner-bound data capability、Host enforcement、consumer ceiling 与安全版本语义。ACT-008 的 Host 私有数据库写入是否属于 12-005 的 touch 必须由 ITEM-12/02 明确；ITEM-27 不得自行判定 N/A，也不得伪造 lease / PolicyReceipt |
| `CTR-ITEM-24-001`, `CTR-ITEM-24-004`, `CTR-ITEM-24-005` | safe event、durable audit 与 redaction |

任一前置 Contract 的 version/digest 改变时，相关 Work Order 必须重新验证；不得依据 Item 名称猜测接口。

## 3. 唯一文件 owner 与禁止触碰范围

ITEM-27 独占写入：

- `packages/sdk/src/app-data/**`
- `packages/sdk/src/public/app-data/**`
- `packages/sdk/src/composition/app-data-module.ts`
- `packages/sdk/src/testing/app-data-test-kit.ts`
- `packages/sdk/test/item-27/**`
- `examples/finite-ai-workflow/src/app-data-example.ts`

共享装配文件如 `packages/sdk/package.json`、`packages/sdk/src/public/index.ts`、`packages/sdk/src/composition/create-runtime.ts`、Host manifest/adapter、`crates/prologue-storage/**`、`crates/prologue-host-contract/**` 与 workspace manifests 由 ITEM-01/02 owner 修改；ITEM-27 只提供 export/registration 与应用层 adapter 需求，不直接并发写入。禁止新增 `crates/prologue-storage/src/app_data/**` 形成第二 AtomicStore/AppData owner；若 foreign review 需要 Rust 改动，文件与 transaction owner 必须先在 ITEM-02 amendment 中冻结。

禁止触碰：`docs/product/requirements.md`、`docs/product/architecture.md`、`docs/items/ITEM-01-repository-governance/roadmap.md`、其他 Item 文档、Adeptify 源码、其他领域 repository、未登记 vendor 文件和任何 consumer 产品实体。

## 4. Fixtures

Fixture **file schema**、全部 ACT-001 行 ID / input recipe / error expected / success hex 已在 Contract `1.0.0-draft.5` §0.1.9 冻结。`BLOCK-27-001-07` 已关。不得用 candidate helper 生成 expected。ACT-002 的 `FX-ITEM-27-008` 行表 / compiled encoder-bytes / Admin `changedFieldsDigest` / tombstone plant 已在 Contract §0.2.2–0.2.4 冻结（`packages/sdk/test/item-27/fixtures/collection-registry-v1.json`）：只验收 registry/reattach/派生，不改 FX-001/003/004 hex。`FX-ITEM-27-009` 已在 Contract §0.3.7 冻结。其余 fixture 仍只是后继 Action 的验收意图。

| Fixture ID | 路径 | 验收测试 |
|---|---|---|
| `FX-ITEM-27-001` | `packages/sdk/test/item-27/fixtures/collection-v1.json` | 合法 collection/schema/limits/attachment fingerprint |
| `FX-ITEM-27-008` | `packages/sdk/test/item-27/fixtures/collection-registry-v1.json` | ACT-002；Contract §0.2.4 21 行字面 expected；commit 前失败零 mutation；tombstone 只走 test-only plant；重启后必须 exact reattach |
| `FX-ITEM-27-002` | `packages/sdk/test/item-27/fixtures/atomic-batch-crash.json` | 每个 stage/header commit/finalize crash 点只见完整旧值或完整新值 |
| `FX-ITEM-27-003` | `packages/sdk/test/item-27/fixtures/schema-migration-chain.json` | v1→v2→v3 可重启、幂等；缺步/新版本 fail closed |
| `FX-ITEM-27-004` | `packages/sdk/test/item-27/fixtures/corrupt-records.json` | 坏 record/collection 被隔离，不拖垮其他 collection |
| `FX-ITEM-27-005` | `packages/sdk/test/item-27/fixtures/portability.json` | export/import digest、owner remap deny、credential/root 排除、key-first purge |
| `FX-ITEM-27-006` | `packages/sdk/test/item-27/fixtures/consumer-projections.json` | 四消费者产品 projection 仅存 typed metadata、secure body ref 与 Prologue exact refs |
| `FX-ITEM-27-007` | `packages/sdk/test/item-27/fixtures/flyleaf-shaped-local-first.json` | synthetic Project/Document/Thread projection + exact public refs/capability matrix；单一公开调用链，缺能力为 `unavailable`，raw/deep/`@adeptify`/memory fallback/第二 writer 均 fail closed |
| `FX-ITEM-27-009` | `packages/sdk/test/item-27/fixtures/record-cas-v1.json` | ACT-003；Contract §0.3.7 21 行；成功 hex 只抄 §0.1.9.6 `CMD-01`/`CMD-02`/`REC-01`/`REC-02`/`REC-03` |

所有 fixtures 均为原创 synthetic 数据；不得复制 consumer 正文、credential 或 proprietary fixture。真实迁移录制另由 ITEM-30 登记 provenance。

## 5. 原子 Actions

每个 Action 必须生成独立 Work Order；一个 Work Order 只有一个主要提交边界，并绑定下表的 prerequisite CTR、write owner、fixture 与验证命令。

| Action | 单一 outcome | 输入 / prerequisite CTR | 输出与唯一 owner | 验证 / 失败与交接 |
|---|---|---|---|---|
| `ACT-ITEM-27-001` | 无 I/O 的 collection/record/command 与纯状态机；Domain shapes 与 fixture hex 已冻结 | ITEM-02 identity/SHA；ITEM-05 `CompiledJsonSchemaV1` + `encodeCanonicalJsonValueV1` + accepted `validateCompiledJsonSchemaOutputV1`（WO-002-B / `248041d`）；ITEM-06 exact-ref / executable protocol shape | `src/app-data/domain/{errors,collection,record,commands}.ts` 与 `FX-001/003/004`；I/O=0 | `ready / done / accepted`（`635d56e`）；fresh review Blocker/P1=`0/0` |
| `ACT-ITEM-27-002` | 实现 collection registry application：raw compile、Admin definition persist、validator/migrator reattach 派生 | `CTR-ITEM-06-001/002/004/006`；ITEM-05 `compileJsonSchemaV1`；ITEM-02 `AtomicStorePort`/`ClockPort` 经 Admin 消费；WO-001 Domain；Contract §0.2.2–0.2.4 字面 oracle | `src/app-data/application/{collection-registry-service,errors}.ts`、`src/app-data/admin-registration.ts`、`FX-ITEM-27-008` | `ready / done / accepted`（`3431587`）；`FX-ITEM-27-008` 21 行字面 expected；不发明 Host resource；delete/event/factory/public 不在本切片 |
| `ACT-ITEM-27-003` | 实现 typed create/get/list/update/delete CAS use-cases | `CTR-ITEM-02-003`；`CTR-ITEM-06-001/002/003/004`；`CTR-ITEM-12-001/002/009`；Contract §0.3；ITEM-05 `validateJsonValueAgainstCompiledSchemaV1`（`WO-ITEM-05-002-C` `done/accepted`）。**不**消费 `CTR-ITEM-04-002/003` | `src/app-data/application/{app-data-service,record-store-codec}.ts`；`application/errors.ts` 仅追加两码；`FX-ITEM-27-009` | `ready / ready`；见 WO-ITEM-27-003。`BLOCK-27-003-02`～`05` 已关。不得发明 Host capability；不得跳到 004+ |
| `ACT-ITEM-27-004` | 实现 secure-content stage 与 header/ref 原子可见提交 | `CTR-ITEM-02-005`, `CTR-ITEM-04-004`, `CTR-ITEM-04-005`, `CTR-ITEM-27-003` | `src/app-data/application/secure-record-commit-service.ts` | `FX-002`；stage orphan 可 GC，未知 header commit 进入 reconcile，不自动重写 body |
| `ACT-ITEM-27-005` | 实现 bounded atomic batch | `CTR-ITEM-02-003`, `CTR-ITEM-02-004`, `CTR-ITEM-04-002`, `CTR-ITEM-04-006`, `CTR-ITEM-27-004`, `CTR-ITEM-27-005` | `src/app-data/application/app-data-batch-service.ts` | batch model/crash/CAS tests；Host 无 atomic-batch capability 时 fail closed |
| `ACT-ITEM-27-006` | 实现 schema compatibility、migration fence 与 corrupt isolation | `CTR-ITEM-02-004`, `CTR-ITEM-04-006`, `CTR-ITEM-06-006`, `CTR-ITEM-27-002`, `CTR-ITEM-27-005` | `src/app-data/application/app-data-migration-service.ts` | `FX-003/004`；失败保持旧 readable snapshot 或隔离对象，不半迁移 |
| `ACT-ITEM-27-007` | 实现 export/import/purge | `CTR-ITEM-02-005`, `CTR-ITEM-04-004`, `CTR-ITEM-04-005`, `CTR-ITEM-27-003`, `CTR-ITEM-27-005` | `src/app-data/application/app-data-portability-service.ts` | 第一刀 `done/accepted`：`FX-012` 只读 inventory。第二刀 WO-ITEM-27-007-B `done/accepted`：`FX-017` metadata import。第三刀 WO-ITEM-27-007-C `done/accepted`：`FX-018` metadata header 物理删除。collection Admin purged 等 002-B；encrypted bundle / key-first 仍后置 |
| `ACT-ITEM-27-008` | 把已接受的 AppData application/commit surface 接到唯一 Host storage/SecureContent owner；不新建 repository truth | `CTR-ITEM-02-003`, `CTR-ITEM-02-004`, `CTR-ITEM-02-005`, `CTR-ITEM-12-005`, `CTR-ITEM-27-005`；另需 ITEM-02 接受真实 batch/recovery + SecureContent stage command topology，ITEM-12/02 裁决 internal persistence 的 12-005 适用性 | ITEM-27 只拥有 `src/app-data/ports/**` 与 application-facing Host adapter；exact 文件/port 形状在 foreign amendment accepted 前不冻。Host manifest/command/ACL/Rust transaction 仍归 ITEM-02 | 当前 `incomplete/blocked`；退出条件见 WO-ITEM-27-008。不得循环单行 `commit` 冒充 batch，不得新增 private AppData table/第二 writer，不得提前 public 009 |
| `ACT-ITEM-27-009` | 暴露 public facade 与 composition module | `CTR-ITEM-01-001`, `CTR-ITEM-27-001`, `CTR-ITEM-27-002`, `CTR-ITEM-27-003`, `CTR-ITEM-27-004`, `CTR-ITEM-27-005`, `CTR-ITEM-27-006`, `CTR-ITEM-27-007`, `CTR-ITEM-27-008` | `src/public/app-data/**`, `src/composition/app-data-module.ts` | API Report/exports；public 不出现 repository/SQL/path/key；需共享 export patch 时交 ITEM-01 owner |
| `ACT-ITEM-27-010` | 建立 production/Mock conformance 与 clean consumer | `CTR-ITEM-01-005`, `CTR-ITEM-06-007`, `CTR-ITEM-12-010`, `CTR-ITEM-27-001`, `CTR-ITEM-27-002`, `CTR-ITEM-27-003`, `CTR-ITEM-27-004`, `CTR-ITEM-27-005`, `CTR-ITEM-27-006`, `CTR-ITEM-27-007`, `CTR-ITEM-27-008`, `CTR-ITEM-27-009`, `CTR-ITEM-27-010`, `CTR-ITEM-27-011`, `CTR-ITEM-27-012` | `src/testing/app-data-test-kit.ts`, `test/item-27/**`, example 单文件 | `FX-001`～`006`；Mock 缺 Host capability 时拒绝；所有 evidence 无 unresolved 后交 维护者 |
| `ACT-ITEM-27-011` | 建立 M8 Flyleaf-shaped local-first build/test conformance，不新增 Runtime facade | `CTR-ITEM-01-006/007`；`CTR-ITEM-04-001/002/005/007`；`CTR-ITEM-05-005/006`；`CTR-ITEM-08-001/004`；`CTR-ITEM-13-001/003/004/005/007/011`；`CTR-ITEM-16-001/002`；`CTR-ITEM-27-003/004/006/007/008/011/012`；`ACT-ITEM-01-011/012`、`ACT-ITEM-27-010` | 仅写 `packages/sdk/test/item-27/flyleaf-shaped-conformance.test.ts` 与 `packages/sdk/test/item-27/fixtures/flyleaf-shaped-local-first.json`；ITEM-27；ITEM-01 继续拥有 starter/template | `FX-ITEM-27-007` + `VAL-ITEM-27-004`；验证 AppData、Product Function、Source/Change/Command、Thread/Run、recovery/migration 只走 public exact-ref 单链；Project/Document/Thread 仍 App-owned；缺 capability 显式 unavailable；raw Host/repository/deep/`@adeptify`/memory fallback/第二 writer 任一出现即失败 |

任何 Action 发现 public/port、状态机、安全、恢复或文件 owner 必须变化时，立即停止并请求 `contract_review`；不得由 执行者 修改本 Item Contract。

ACT-008 当前只冻结 blocker boundary，不冻结 command ID、capability major/minor、ACL、Rust 文件或 fixture：现有 `storage.atomic@1` 只能覆盖单行 metadata header；005 的跨行 atomicity 与 restart inspect、004 的真实 SecureContent stage/inspect/publish 均缺 foreign Host Contract。`app-data@1` 只是缺口标签，不是 ITEM-27 已获授权的新 capability；ITEM-02 可以选择登记它，也可以用不产生第二 writer 的 storage/SecureContent 扩展替代，但必须在 accepted amendment 中给出唯一 canonical 方案。

ACT-001 已 `done/accepted`（`635d56e`）。ACT-002 已 `done/accepted`（`3431587`）。ACT-003 persist / event / factory / codec / list / `FX-009` 已写入 Contract §0.3（`BLOCK-27-003-02`～`05` closed）。WO-ITEM-27-003 现为 `ready / ready`。不得发明 Host AppData authority，不得跳步把 004+ 标为 ready。

## 6. 验证命令与证据

```text
pnpm --filter @prologue/sdk test -- item-27
pnpm --filter @prologue/sdk test:contract -- app-data
cargo test -p prologue-storage app_data
pnpm --filter @prologue/sdk api-report
pnpm --filter @prologue/sdk test:consumer -- finite-ai-workflow
pnpm exec vitest run packages/sdk/test/item-27/flyleaf-shaped-conformance.test.ts
```

每条命令 Work Order 必须固定 argv、cwd、timeout、expected exit 以及所验证的 CTR/BEH；测试结果保留在普通终端/CI 日志中，不写额外证据目录。另需运行 package/deep-import/`@adeptify/*`/secret/未登记 vendor 扫描。Mock 通过不能代替 SecureContent、Rust atomicity 或真实 restart 测试。

## 7. 退出与交接门

- `contract.md` 的 public/port signatures、错误、state/version 全部进入 API Report 或 Host conformance。
- `behavior.md` 的正常、失败、取消、幂等、crash、并发、安全、Mock、consumer 与 migration 场景都有 fixture receipt。
- secure body stage、header/ref commit、atomic batch、migration 与 purge 的每个 crash point都有确定 recovery；未知结果只 reconcile。
- 四消费者只保存自己的产品类型与 Prologue refs；无 raw Host/repository/SQL/path/key 泄漏。
- Flyleaf-shaped synthetic consumer 只安装发布包并消费 ITEM-01 exact starter manifest/public refs；AppData、Product Function、Source/Change/Command、Thread/Run、recovery/migration 单链通过，Project/Document/Thread owner 未进入 SDK，缺 capability 的负例为 `unavailable`。

## ACT-ITEM-27-013 — M2 AppData production source

R-F accepted 后按 `CTR-ITEM-27-019` 交付 collection attach + single-record metadata create/replace/delete、secure create/replace、record get、bounded header query、recovery inspection、owner-proof terminalize与显式terminal prune source，复用现有 `AppDataCollectionRegistryServiceV1`、`AppDataRecordServiceV1`、`AppDataSecureRecordCommitServiceV1`、`RecoveryInspectableAtomicStore`，并保持 advanced batch/migration/portability unavailable。所有 collection/record identity 只使用 accepted `definitionFingerprint`，不新增 `schemaDigest`。secure service继续唯一拥有stage→header→publish控制顺序；只在其factory dependencies追加缺省关闭的`AppDataSecureCommitLifecycleObserverV1`，于before-stage、after-stage/before-header、after-header/before-publish、after-publish四个精确边界串行await。M2 source factory required `secureRecoveryInspection`逐字为ITEM-02 `MutationRecoveryInspectionPort`的exact `inspectSecureStage|inspectSecurePublish` frozen bound投影；factory在构造tracker/service前closed validate并capture/bind，任何missing/extra/inherited/accessor/explicit-undefined/malformed都同步fail closed且全部side effect=0。source secure recovery只调用captured companion，`SecureContentHostPort.inspectStage`禁止替代；Atomic inspection只用同一store。M2 source以current owner与同一Atomic store内部构造ITEM-27唯一production tracker并注入observer，仍只调用service `create/replace`；tracker以独立coordination kind保存body-free `stage_call|header_call|publish_call|published` checkpoint，闭合get/CAS/idempotency/conflict/restart load/owner-proof terminalize/prune/terminal retention，不写第二record/header/body/Host ledger。`terminalizeRecovery(key)`只能由source重读tracker/current definition并执行captured stage/publish companion与Atomic owner inspections后形成内部proof，再以current tracker ref作CAS fence推进`publish_call→published`；caller inspection/ref/citation不构成authority，SecureContent/header mutation replay为0。只有带validated `terminalProofFingerprint`的`published`才可显式prune。01-026只从accepted Host companion生成并注入该窄投影、消费已完成source做global composition，不成为producer/owner，也不拥有tracker persistence。

本 ACT 当前 `incomplete / blocked`，foreign implementation blocker=`WO-ITEM-02-015-B implementation not accepted`。`CTR-ITEM-02-030`与015-B的Host Contract fresh review为ACCEPT，所以Host WO可进入`ready / ready`；这不等于Host implementation已经`done / accepted`，也不关闭ITEM-27 blocker。ITEM-02继续唯一拥有独立optional `secure-content-stage@1`、`MutationRecoveryInspectionPort` secure methods、四个owner recovery type、两个fingerprint helper与wire/capability/storage语义，ITEM-27只通过exact窄投影逐字消费，不定义Host union/command/byte算法，不改Host/Rust/ACL。错误映射必须phase-aware：只有validated lifecycle/Host manifest派生的closed `known_not_dispatched` readiness/capability proof且service/tracker/effect均0才映ordinary secure-content unavailable；proof刻意不含`HOST_TRANSPORT_UNAVAILABLE`。durable tracker一旦ACK stage/header/publish call window，transport loss、timeout/raw unknown以及before/after-commit response-loss一律先返回现有AppData reconciliation与最近ACK lookup，restart只load/inspect、不自动重放。stage/publish canonical tag与preimage不同，各receipt digest只验证自己的owner input fingerprint；adoption比较共同绑定的exact ref/revision、publish expectedRevision、`definitionFingerprint`及Atomic/header relation，不跨tag比较digest，不要求新Host relation proof。revision 5 fresh A review仍须清零Blocker/P1，但即使本设计review通过，WO-013也保持`incomplete / blocked`直到015-B production implementation accepted；之后才可恢复`ready / ready`并在本页accepted后交ITEM-01-026做global composition/public capability truth。
