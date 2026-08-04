# ITEM-27 AppData Store Contract

Contract version：`1.0.0-draft`。公开入口为 `runtime.appData` 与 `@prologue/sdk/app-data`；持久 collection schema、record envelope、migration protocol 与 package SemVer 独立版本化。

## 1. Public types

```ts
type AppDataClass = "metadata" | "secure_content" | "mixed";

interface AppDataCollectionDefinition<TMetadata> {
  collectionId: string;
  schemaVersion: number;
  dataClass: AppDataClass;
  metadataSchema: JsonSchema;
  secureBodySchema?: JsonSchema;
  validatorAttachment: ExecutableAttachmentDescriptor;
  migrationChain: readonly AppDataMigrationDescriptor[];
  limits: {
    maxMetadataBytes: number;
    maxSecureBodyBytes: number;
    maxBatchMutations: number;
    maxPageSize: number;
  };
  retention: AppDataRetentionPolicy;
}

interface AppDataSnapshot<TMetadata> {
  ref: ExactRef<"app-data-record">;
  collectionRef: ExactRef<"app-data-collection">;
  owner: OwnerScope;
  schemaVersion: number;
  metadata: Readonly<TMetadata>;
  secureBody?: SecureContentRef;
  revision: number;
  fingerprint: string;
  createdAt: string;
  updatedAt: string;
}

interface SecureBodyInput {
  mediaType: string;
  byteLength: number;
  source: AsyncIterable<Uint8Array>;
}
```

`metadata` 只允许 schema 声明且可安全 query/list 的 bounded 字段；secret、credential、任意正文和裸路径不得伪装成 metadata。secure body 可由授权 App 显式流式读取，但不得进入普通 list/event/error/audit。

## 2. Public facade signatures

```ts
interface AppDataRuntime {
  readonly collections: {
    register<T>(input: RegisterAppDataCollectionInput<T>): Promise<AppDataCollectionSnapshot>;
    update<T>(input: UpdateAppDataCollectionInput<T>): Promise<AppDataCollectionSnapshot>;
    get(ref: ExactRef<"app-data-collection">): Promise<AppDataCollectionSnapshot>;
    list(input: ListAppDataCollectionsInput): Promise<StablePage<AppDataCollectionSummary>>;
    inspect(ref: ExactRef<"app-data-collection">): Promise<AppDataCollectionInspection>;
    migrate(input: MigrateAppDataCollectionInput): Promise<OperationHandle<AppDataMigrationReceipt>>;
  };

  create<T>(input: CreateAppDataInput<T>): Promise<AppDataSnapshot<T>>;
  update<T>(input: UpdateAppDataInput<T>): Promise<AppDataSnapshot<T>>;
  delete(input: DeleteAppDataInput): Promise<AppDataDeleteReceipt>;
  get<T>(ref: ExactRef<"app-data-record">): Promise<AppDataSnapshot<T>>;
  readSecureBody(input: ReadAppDataSecureBodyInput): Promise<AsyncIterable<Uint8Array>>;
  list<T>(input: ListAppDataInput): Promise<StablePage<AppDataSnapshot<T>>>;
  commitAtomic(input: AppDataAtomicBatchInput): Promise<AppDataAtomicBatchReceipt>;
  export(input: ExportAppDataInput): Promise<OperationHandle<AppDataExportReceipt>>;
  import(input: ImportAppDataInput): Promise<OperationHandle<AppDataImportReceipt>>;
  purge(input: PurgeAppDataInput): Promise<OperationHandle<AppDataPurgeReceipt>>;
}
```

Owner 从 Runtime 推导；public commands 不接受调用方传入 `appId`、`ownerSubjectId`、Host namespace 或 repository handle。create/import 必须有 `idempotencyKey`；update/delete/batch/migrate/purge 必须带 exact ref 和 `expectedRevision` 或 prepare receipt。

## 3. Contract clauses

### CTR-ITEM-27-001 — Collection definition and attachment

`register/update` 输入 collection definition、idempotency/CAS 与 executable validator/migrator attachment identity；输出 immutable `AppDataCollectionSnapshot`、schema/attachment fingerprint 和 mutation receipt。持久态只保存 schema/descriptor/fingerprint，不保存 callback。缺失或 fingerprint 不匹配时 collection 可 inspect，但不可读写或 migrate。

### CTR-ITEM-27-002 — Collection compatibility and resolution

Runtime 启动按 exact collection revision 验证 schema、migration chain、limits 与 Host capability。未知较新 schema、迁移链缺口、重复 version、attachment mismatch 均 fail closed；不解析同名 latest。`inspect` 只返回安全计数、版本、隔离状态和 refs。

### CTR-ITEM-27-003 — CRUD and stable query

`CreateAppDataInput<T>` 包含 exact collection ref、typed metadata、可选 `SecureBodyInput`、idempotency key。`UpdateAppDataInput<T>` 包含 exact record ref、expectedRevision、typed replacement/patch、secure body action `preserve | replace | purge` 与 key。`list` 只接受 typed filter/sort 白名单、bounded limit 和 opaque cursor；默认稳定键由 collection contract 固定。跨 owner get 与不存在返回相同安全形态。

### CTR-ITEM-27-004 — Secure body/header commit

Secure body 先在 Host 中以 owner/AAD/idempotency staging，未发布 stage 不可读；随后 record header 与 exact `SecureContentRef` 原子提交。header commit 前崩溃只留下可 GC orphan；header commit 后 ref 必须可读。无法证明 header commit 时 Operation 进入 `reconciliation_required`，不得重写 body 或创建第二 record。

### CTR-ITEM-27-005 — Atomic batch and repository port

```ts
interface AppDataCommitPort {
  commitRecord(input: AppDataRecordCommit): Promise<AppDataCommitReceipt>;
  commitBatch(input: AppDataBatchCommit): Promise<AppDataAtomicBatchReceipt>;
  scan(input: AppDataScanInput): AsyncIterable<AppDataRecordEnvelope>;
  quarantine(input: QuarantineRecordInput): Promise<QuarantineReceipt>;
}
```

Batch 的 collection 数、mutation 数、metadata/body bytes 均受 collection/Host 上限。所有 header mutations 在一个 Host atomic boundary 中提交；任一 validation/CAS 失败时 header 全部不变，staged secure bodies 变 orphan。Host 不声明 atomic batch capability 时返回 unavailable，不退化为逐条 last-write-wins。

### CTR-ITEM-27-006 — Schema migration

Migration 是有 lease/fence 的 Operation。每一步输入 exact source/target schema 与 attachment fingerprint，输出逐 record receipt、quarantine refs 和 collection version commit。迁移器必须 deterministic/idempotent；同一 record 只从一个完整 version 迁到下一个。坏 record 可隔离，但是否允许 collection 以 `ready_with_quarantine` 开放由 migration policy 预先冻结，不能运行时猜测。

### CTR-ITEM-27-007 — Export/import/purge

Export 输出 versioned manifest 与 encrypted `ResultResourceRef`，列出 collection/schema、record/resource digests、exclusions 和 provenance；不包含 credential、authorized-root grant、Host namespace 或密钥。Import 先全量校验 schema/integrity/owner remap policy，再以 staging + atomic publish 提交。Purge 先销毁 secure body/collection keys，再清理 headers/ciphertext，receipt 区分 `key_destroyed` 与 `cleanup_pending|complete`。

### CTR-ITEM-27-008 — Operation, event and recovery

所有 mutation/migration/import/export/purge 复用 ITEM-04 Operation/Attempt。公开事件只含 collection/record refs、revision、计数、bytes、state、hash 和 cause/resource refs。terminal replay 不重做 Host write；dispatch 结果未知只由 receipt/fingerprint 对账。

### CTR-ITEM-27-009 — Stable errors

| Code | Category | Retryable | Recovery |
|---|---|---:|---|
| `APP_DATA_COLLECTION_INVALID` | validation | false | none |
| `APP_DATA_COLLECTION_NOT_FOUND` | validation | false | none |
| `APP_DATA_COLLECTION_INCOMPATIBLE` | unavailable | false | none |
| `APP_DATA_ATTACHMENT_MISSING` | unavailable | true | resume |
| `APP_DATA_RECORD_INVALID` | validation | false | none |
| `APP_DATA_RECORD_NOT_FOUND` | validation | false | none |
| `APP_DATA_REVISION_CONFLICT` | conflict | true | resume |
| `APP_DATA_CURSOR_INVALID` | validation | false | none |
| `APP_DATA_BATCH_UNSUPPORTED` | unavailable | false | none |
| `APP_DATA_SECURE_CONTENT_UNAVAILABLE` | unavailable | true | resume |
| `APP_DATA_MIGRATION_REQUIRED` | conflict | true | resume |
| `APP_DATA_RECORD_QUARANTINED` | persistence | false | reconcile |
| `APP_DATA_IMPORT_INCOMPATIBLE` | validation | false | none |
| `APP_DATA_PURGE_UNCERTAIN` | reconciliation | false | reconcile |
| `APP_DATA_RECONCILIATION_REQUIRED` | reconciliation | false | reconcile |
| `IDEMPOTENCY_CONFLICT` | conflict | false | none |

Errors 只带安全 ref/version/state/count/reason code；schema issue 只返回 code/path，不回显值。

### CTR-ITEM-27-010 — Mock/test double

`createAppDataTestKit` 复用生产 validators、reducers、cursor、CAS、migration 与 recovery classifier，注入 deterministic clock/id、Memory commit port、opaque secure-body fake 和 crash points。未显式注入 encryption/atomic-batch/restart durability 时 capability 必须 unavailable，不能把内存成功称为 Host 安全证据。

### CTR-ITEM-27-011 — Consumer boundary

直接消费者是 App-owned repository adapter、Product Function workflow、Agent context source 与 ITEM-30 migration。消费者只得到 snapshot/ref/receipt/secure read stream；不得取得 AppDataCommitPort、AtomicStore、SQL、数据库路径或另一个 owner 的 collection。Flyleaf/Elsewhere/Pocket Museum/Collision 的 product state projection 由各 App 定义。

### CTR-ITEM-27-012 — Versioning and invariants

Public facade 遵循 `@prologue/sdk` SemVer；collection schema、record envelope、cursor、export manifest、migration protocol 与 Host capability 分别带 version。改变 metadata/secure classification、atomicity、owner、purge 或 migration quarantine 默认值属于 breaking/security review。新增 optional field 只有在旧 consumer 明确忽略时才是 additive。

### CTR-ITEM-27-013 — Flyleaf-shaped local-first consumer conformance（build/test only）

本 Contract 只定义 M8 build/test conformance，不向 `runtime.appData`、`@prologue/sdk/app-data` 或任何其他 Runtime facade 新增 method/type。输入必须是 ITEM-01 `CTR-ITEM-01-006/007` 签发的 exact `flyleaf-shaped-adapter` starter manifest、capability truth receipt、发布 tarball digest，以及从 public facade 获得的 exact AppData collection/record、Product Function、Session/Run、ResultResource/file source、Change/checkpoint、Command/Effect/receipt refs。App 自有的 synthetic `Project` / `Document` / `Thread` 只保存产品 ID、类型字段和这些 exact refs；不可成为 Prologue Domain 类型。

验证 harness 必须以单一链记录每个可观测步骤：`App adapter → @prologue/sdk public facade → application/state machine → Port → Host/Provider → receipt/event`。链路至少覆盖 AppData 保存 Project/Document/Thread projection、typed Product Function、bounded Source/ResultResource、Change prepare + checkpoint + commit receipt、exact executable+argv Command、Thread↔Session/Run projection，以及 restart recovery 与 schema/data migration。同一产品事实只有一个 writer；terminal replay 不再调 Provider/Host，unknown 只进入 reconciliation。

输出为 machine-readable `FlyleafShapedConformanceReceipt` test artifact，仅含 starter/public-ref/call-trace/capability/migration/recovery digest、bounded counts 与 negative-gate results，不含产品正文、绝对路径、secret 或 raw Host object。稳定失败码为 `FLYLEAF_CONFORMANCE_MANIFEST_INVALID | FLYLEAF_CONFORMANCE_PUBLIC_REF_INVALID | FLYLEAF_CONFORMANCE_CAPABILITY_UNAVAILABLE | FLYLEAF_CONFORMANCE_OWNER_VIOLATION | FLYLEAF_CONFORMANCE_CALL_CHAIN_VIOLATION | FLYLEAF_CONFORMANCE_RECOVERY_MISMATCH`。任一 required capability 缺失必须显式 `unavailable`，不得 memory fallback、跳过测试或假冒 Host 保证。

Test double 仅可使用 project-owned synthetic fixture、deterministic clock/id/provider/fault schedule，并复用各 owning Item 的 public Contract/state machine；禁止 raw Host/repository/SQL/path/key、deep import、`@adeptify/*`、源码/path/git dependency、产品 DTO 下沉和第二 writer。直接消费者是 ITEM-27 的 test harness 与 M8 reviewer；真实 Flyleaf cutover/Tauri 证据归 ITEM-30。Conformance schema version 为 `1`；改变必选链路、owner、negative gate 或 capability truth 语义必须新 revision 并重新安全审查。

## 4. Global invariants

- `AppDataApplicationService` 是 record/collection 唯一写入 owner；Admin、Agent Tool、migration facade 与 consumer adapter 不得直写 repository。
- record ref 始终绑定 exact collection revision/schema fingerprint；运行中不 silent latest。
- metadata 不能承载 secure body、credential、裸路径或任意正文；大内容使用 SecureContent/ResultResource ref。
- observable commit 要么是完整旧 header，要么是完整新 header；batch 不返回部分成功。
- key-first purge 后数据不可恢复；物理 cleanup 失败不得误报仍可读。
- AppData schema migration 不迁移 credential/root grant，不跨 app/owner，不创建第二 product identity。
- Flyleaf-shaped conformance 只产生 build/test receipt，不获得 Runtime facade、ITEM-01 starter/template 或 Flyleaf 产品对象的写入 owner。
