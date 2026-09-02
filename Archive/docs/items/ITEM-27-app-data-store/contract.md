# ITEM-27 AppData Store Contract

Contract version：`1.0.0-draft.7`。`CTR-ITEM-27-001` 的 ACT-001 pure Domain shapes 已冻结。`CTR-ITEM-27-001` / `CTR-ITEM-27-002` 的 ACT-002 application/Admin collection registry 边界见 §0.2（含 factory/surface、compile throw 映射、Admin `changedFieldsDigest` 独立 hex、tombstone plant 与 `FX-ITEM-27-008` 闭表）；不激活 public facade，不发明 Host resource authority。`BLOCK-27-001-02` 已由 WO-ITEM-05-002-B checkpoint `248041d` 关闭。`BLOCK-27-001-07` 已关闭：success-path hex 见 §0.1.9.6。禁止 ITEM-27 candidate 回填。ACT-003 权威见 §0.3：record 落盘是 generic `AtomicStorePort` 普通 consumer kind `app-data-record`；tombstone envelope 存成 live AtomicStore value，禁止 `commit(null)`；list 只消费一个 raw page + cursor；003 不创建 Operation、不 append event。ACT-004 权威见 §0.4：unpublished SecureContent stage + header CAS + publish；零 Operation / 零 event / 零 ResultResource；unknown header → `APP_DATA_RECONCILIATION_REQUIRED`，automatic replay = 0。ACT-005 第一刀权威见 §0.5：metadata-only bounded atomic batch；header 只走窄 `commitAtomic`；缺 capability → `APP_DATA_BATCH_UNSUPPORTED`；零 Operation / 零 `AppDataCommitPort` / 零逐条 `store.commit`。ACT-006 第一刀权威见 §0.6：compatibility scan + 同版本 corrupt isolate；零 Operation / 零 migrator 调用 / 零半迁移；未知较新 schema fail closed。ACT-006-B 权威见 §0.6.6：application fence 落盘 + 003 可选 `fence`；无 Operation。ACT-006-E 权威见 §0.6.8：单步 metadata `migrateRecord`；collection 已在目标 version；只调 process-local function；零 Operation / 零 FX-003 链。ACT-002-C 权威见 §0.2.6：`update` 只允许 `recordSchemaVersion` 恰好 +1；FX-008 `NEG-UPD-schema-version`（v1→v3）仍 fail closed。`BLOCK-27-003-02` / `BLOCK-27-003-03` / `BLOCK-27-003-04` / `BLOCK-27-003-05` 已关闭。§0.3 现含 factory、Store codec/preimage、list 窗口、错误映射与 `FX-ITEM-27-009`。成功 `commandFingerprint` / `recordFingerprint` 只抄 §0.1.9.6 的 `CMD-01` / `CMD-02` / `REC-01` / `REC-02` / `REC-03`。不得发明 `app-data@1`、`AppDataCommitPort`、reserved kind、Host resource 或新 hex。ACT-008 production metadata batch adapter权威见§0.8.4：只消费accepted `storage.atomic-batch@1`，不改005 Port，不关闭Operation/public recovery。公开入口、record Port与后继conformance factory仍分别由其owner Work Order冻结。目标公开入口为 `runtime.appData` 与 `@prologue/sdk/app-data`；持久 collection schema、record envelope、migration protocol 与 package SemVer 独立版本化。

### 0.1 ACT-ITEM-27-001 Domain boundary（shapes + fixture hex frozen）

本切片只产生 detached、deep-frozen、无 I/O 的值。AppData collection definition 是 ITEM-06 `app-data-collection` Admin registration 的 typed value（由 ACT-002 写入）；AppData record 由 ITEM-27 保持唯一写 owner。ACT-001 不得 import `AtomicStorePort`、Admin mutation/delete/tombstone writer、Host、Function compiler 或 `Date`/`performance`/`random`。

| Blocker | 状态 | Owner / 剩余动作 |
|---|---|---|
| `BLOCK-27-001-01` exact Domain shapes | **closed** | 本节冻结 envelope、五类 command、reducer、transition 与四类 projection |
| `BLOCK-27-001-02` schema provenance | **closed** | WO-ITEM-05-002-B `done/accepted`，checkpoint `248041d`。accepted path：`packages/sdk/src/kernel/compiled-schema.ts#validateCompiledJsonSchemaOutputV1`（见 §0.1.8）。ITEM-27 只 import 该 kernel path；禁止 type assertion、复制 ITEM-03 `parseCompiledJsonSchema`、调用 `compileJsonSchemaV1` 或信任 caller fingerprint |
| `BLOCK-27-001-03` chain bound | **closed** | 采用 bounded suffix + 显式 `migrationBaseSchemaVersion`；version 保持 `1..2147483647`，chain 最多 64 步 |
| `BLOCK-27-001-04` quarantine errors | **closed** | 复用 `APP_DATA_RECORD_QUARANTINED`；创建成功不是错误；precedence/retry 见 §0.1.7 |
| `BLOCK-27-001-05` issue-path privacy | **closed** | 允许 structured `issue.path`（bounded redacted RFC 6901）；`message` 永不含 path |
| `BLOCK-27-001-06` purged handoff | **closed** | ACT-001 只返回 Domain-owned `tombstone_intent` projection，不写 Admin tombstone、不做跨 Item 事务 |
| `BLOCK-27-001-07` fixture/preimage oracle | **closed** | rows / error expected / projection recipe 与 success-path hex 均已写入 §0.1.9.6；算法只用 accepted kernel |
| `BLOCK-27-001-08` source checkpoint | **closed** | 三份 kernel source 已追踪且匹配 accepted ITEM-05 WO-001-A / WO-002-A 与 ITEM-06 WO-006/006-A。runtime compiled-output seam 现由 WO-002-B `compiled-schema.ts` 承载（见 §0.1.8）；`contract-schema.ts` 仍是 type-only cluster |

#### 0.1.1 Closed types

```ts
type AppDataDigest = `sha256:${string}`;
type AppDataClass = "metadata" | "secure_content" | "mixed"; // P0 Domain classifyAppDataClassV1({ dataClass })；未知字面 APP_DATA_COLLECTION_INVALID
type AppDataCollectionState =
  | "registered" | "migration_required" | "migrating"
  | "ready" | "ready_with_quarantine" | "failed"
  | "purging" | "reconciliation_required" | "purged"; // P0 Domain classifyAppDataCollectionStateV1({ collectionState })；未知字面 APP_DATA_COLLECTION_INVALID
type AppDataRecordState = "live" | "tombstone" | "quarantined"; // P0 Domain classifyAppDataRecordStateV1({ state })；未知字面 APP_DATA_RECORD_INVALID
type AppDataQuarantinePolicy = "allow_healthy_records" | "fail_collection"; // P0 Domain classifyAppDataQuarantinePolicyV1({ quarantinePolicy })；未知字面 APP_DATA_COLLECTION_INVALID
type AppDataClockMs = number; // integer, not -0, 0..Number.MAX_SAFE_INTEGER
type AppDataSchemaVersion = number; // integer, not -0, 1..2147483647
type AppDataRevision = number; // ExactRef revision: integer, not -0, 1..2147483647

type AppDataPresence<T> =
  | Readonly<{ presence: "absent" }>
  | Readonly<{ presence: "present" } & T>;

interface AppDataExecutableProtocolV1 {
  readonly key: string;       // 1..128 UTF-8, ^[A-Za-z0-9][A-Za-z0-9._:@-]*$
  readonly version: string;   // 1..64 UTF-8, same grammar
  readonly fingerprint: AppDataDigest;
}

interface AppDataMigrationStepV1 {
  readonly fromSchemaVersion: AppDataSchemaVersion;
  readonly toSchemaVersion: AppDataSchemaVersion; // exact from+1
  readonly migrator: AppDataExecutableProtocolV1;
}

interface AppDataCollectionLimitsV1 {
  readonly maxMetadataBytes: number;    // 1..524288
  readonly maxSecureBodyBytes: number;  // 1..65536
  readonly maxBatchMutations: number;   // 1..100
  readonly maxPageSize: number;         // 1..200
}

interface CanonicalAppDataCollectionDefinitionV1 {
  readonly definitionSchemaVersion: 1;
  readonly collectionId: string; // 1..128 UTF-8, ^[a-z0-9]+(?:[._:-][a-z0-9]+)*$
  readonly recordSchemaVersion: AppDataSchemaVersion;
  readonly migrationBaseSchemaVersion: AppDataSchemaVersion;
  readonly dataClass: AppDataClass;
  readonly metadataSchema: CompiledJsonSchemaV1;
  readonly secureBodySchema: AppDataPresence<{ readonly schema: CompiledJsonSchemaV1 }>;
  readonly validator: AppDataExecutableProtocolV1;
  readonly migrationChain: readonly AppDataMigrationStepV1[]; // 0..64
  readonly limits: AppDataCollectionLimitsV1;
  readonly retention: Readonly<{ kind: "until_explicit_purge" }>;
  readonly quarantinePolicy: AppDataQuarantinePolicy;
  readonly definitionFingerprint: AppDataDigest;
}

interface AppDataCollectionStateSnapshotV1 {
  readonly stateSchemaVersion: 1;
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly owner: OwnerScope;
  readonly definition: CanonicalAppDataCollectionDefinitionV1;
  readonly state: AppDataCollectionState;
  readonly terminal: AppDataPresence<{
    readonly previousState: "purging" | "reconciliation_required";
    readonly purgeOutcome: "completed" | "reconciled_destroyed";
  }>;
  readonly createdAtMs: AppDataClockMs;
  readonly updatedAtMs: AppDataClockMs;
}

type AppDataCollectionTransitionIntentV1 =
  | "compatibility_ready"
  | "migration_required"
  | "compatibility_failed"
  | "migration_started"
  | "migration_completed_clean"
  | "migration_completed_with_quarantine"
  | "migration_failed"
  | "purge_started"
  | "purge_completed"
  | "purge_uncertain"
  | "reconciled_destroyed"
  | "reconciled_not_destroyed";

interface AppDataCollectionTransitionCommandV1 {
  readonly transitionSchemaVersion: 1;
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly owner: OwnerScope;
  readonly definitionFingerprint: AppDataDigest;
  readonly intent: AppDataCollectionTransitionIntentV1;
  readonly acceptedNewerDefinition: AppDataPresence<{
    readonly definition: CanonicalAppDataCollectionDefinitionV1;
  }>;
  readonly clockMs: AppDataClockMs;
}

type AppDataCollectionAdminProjectionV1 =
  | Readonly<{
      kind: "live_state";
      collectionRef: ExactRef<"app-data-collection">;
      ownerDigest: AppDataDigest;
      definitionFingerprint: AppDataDigest;
      adminState: "active" | "disabled";
      updatedAtMs: AppDataClockMs;
    }>
  | Readonly<{
      kind: "tombstone_intent";
      collectionRef: ExactRef<"app-data-collection">;
      ownerDigest: AppDataDigest;
      definitionFingerprint: AppDataDigest;
      previousState: "purging" | "reconciliation_required";
      purgeOutcome: "completed" | "reconciled_destroyed";
      updatedAtMs: AppDataClockMs;
    }>;

type AppDataSecureBodyBindingV1 = AppDataPresence<{
  readonly ref: ExactRef<"secure-content">;
}>;

interface AppDataRecordEnvelopeBaseV1 {
  readonly envelopeSchemaVersion: 1;
  readonly ref: ExactRef<"app-data-record">;
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly owner: OwnerScope;
  readonly definitionFingerprint: AppDataDigest;
  readonly recordSchemaVersion: AppDataSchemaVersion;
  readonly createdAtMs: AppDataClockMs;
  readonly updatedAtMs: AppDataClockMs;
  readonly recordFingerprint: AppDataDigest;
}

interface AppDataLiveRecordEnvelopeV1 extends AppDataRecordEnvelopeBaseV1 {
  readonly state: "live";
  readonly metadata: CanonicalJson;
  readonly secureBody: AppDataSecureBodyBindingV1;
}

interface AppDataTombstoneRecordEnvelopeV1 extends AppDataRecordEnvelopeBaseV1 {
  readonly state: "tombstone";
  readonly lastLiveRef: ExactRef<"app-data-record">;
  readonly lastLiveFingerprint: AppDataDigest;
}

interface AppDataQuarantineIssueV1 {
  readonly code: string; // 1..64 UTF-8, ^[A-Z][A-Z0-9_]*$
  readonly path: string; // AppDataIssuePathV1
}

interface AppDataQuarantinedRecordEnvelopeV1 extends AppDataRecordEnvelopeBaseV1 {
  readonly state: "quarantined";
  readonly sourceValueDigest: AppDataDigest;
  readonly issues: readonly AppDataQuarantineIssueV1[]; // 1..16
  readonly lastValidLive: AppDataPresence<{
    readonly ref: ExactRef<"app-data-record">;
    readonly fingerprint: AppDataDigest;
  }>;
}

type AppDataRecordEnvelopeV1 =
  | AppDataLiveRecordEnvelopeV1
  | AppDataTombstoneRecordEnvelopeV1
  | AppDataQuarantinedRecordEnvelopeV1;

type AppDataSecureActionV1 =
  | Readonly<{ kind: "preserve" }>
  | Readonly<{ kind: "replace"; secureBodyRef: ExactRef<"secure-content"> }>
  | Readonly<{ kind: "purge" }>;

interface AppDataRecordCommandBaseV1 {
  readonly commandSchemaVersion: 1;
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly owner: OwnerScope;
  readonly definitionFingerprint: AppDataDigest;
  readonly recordSchemaVersion: AppDataSchemaVersion;
  readonly idempotencyKey: string; // ExactRef id grammar, 1..256
}

interface AppDataCreateRecordCommandV1 extends AppDataRecordCommandBaseV1 {
  readonly kind: "create";
  readonly recordId: string; // ExactRef id grammar
  readonly expectedRevision: 0;
  readonly metadata: CanonicalJson;
  readonly secureBody: AppDataSecureBodyBindingV1;
}

interface AppDataUpdateRecordCommandV1 extends AppDataRecordCommandBaseV1 {
  readonly kind: "update";
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision; // === recordRef.revision
  readonly metadata: CanonicalJson;
  readonly secureAction: AppDataSecureActionV1;
}

interface AppDataDeleteRecordCommandV1 extends AppDataRecordCommandBaseV1 {
  readonly kind: "delete";
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
}

interface AppDataQuarantineRecordCommandV1 extends AppDataRecordCommandBaseV1 {
  readonly kind: "quarantine";
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
  readonly sourceValueDigest: AppDataDigest;
  readonly issues: readonly AppDataQuarantineIssueV1[]; // 1..16
}

interface AppDataRepairRecordCommandV1 extends AppDataRecordCommandBaseV1 {
  readonly kind: "repair";
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
  readonly metadata: CanonicalJson;
  readonly secureBody: AppDataSecureBodyBindingV1;
}

type AppDataRecordCommandV1 =
  | AppDataCreateRecordCommandV1
  | AppDataUpdateRecordCommandV1
  | AppDataDeleteRecordCommandV1
  | AppDataQuarantineRecordCommandV1
  | AppDataRepairRecordCommandV1;

type AppDataDomainErrorCode =
  | "APP_DATA_COLLECTION_INVALID"
  | "APP_DATA_COLLECTION_INCOMPATIBLE"
  | "APP_DATA_RECORD_INVALID"
  | "APP_DATA_RECORD_QUARANTINED"
  | "APP_DATA_REVISION_CONFLICT"
  | "APP_DATA_MIGRATION_REQUIRED"
  | "IDEMPOTENCY_CONFLICT";

interface AppDataDomainError extends Error {
  readonly code: AppDataDomainErrorCode;
  readonly retry: "never" | "after_refresh";
  readonly recovery: "fix_input" | "refresh_ref" | "reconcile" | "migrate";
  readonly collectionRef?: ExactRef<"app-data-collection">;
  readonly recordRef?: ExactRef<"app-data-record">;
  readonly currentRevision?: AppDataRevision;
  readonly currentSchemaVersion?: AppDataSchemaVersion;
  readonly targetSchemaVersion?: AppDataSchemaVersion;
  readonly currentState?: AppDataCollectionState | AppDataRecordState;
  readonly issue?: Readonly<{ code: string; path: string }>;
}

type AppDataDomainResult<T> =
  | Readonly<{ status: "ok"; value: T }>
  | Readonly<{ status: "error"; error: AppDataDomainError }>;
```

`message` exact 等于 `code`；`stack` 删除。error 不得携带 owner、schema/metadata/body 值、绝对路径、raw cause 或 Admin/Host error。`issue` 只在 shape/field 校验失败时出现。

#### 0.1.2 Migration chain bound

保留 `recordSchemaVersion ∈ 1..2147483647`，**不**要求 definition 携带完整 `1→N`。

- `migrationBaseSchemaVersion ∈ 1..recordSchemaVersion`
- `chain.length === recordSchemaVersion - migrationBaseSchemaVersion`
- `chain.length ∈ 0..64`，因此 `recordSchemaVersion - migrationBaseSchemaVersion ≤ 64`
- `recordSchemaVersion === 1` 时：`migrationBaseSchemaVersion === 1` 且 `chain` 为空
- `recordSchemaVersion > 1` 时：`chain.length ≥ 1`；`chain[0].fromSchemaVersion === migrationBaseSchemaVersion`；`chain[i].toSchemaVersion === chain[i].fromSchemaVersion + 1`；`chain[i].fromSchemaVersion === chain[i-1].toSchemaVersion`；`chain[last].toSchemaVersion === recordSchemaVersion`
- 禁止重复、倒退、跳步、多余步骤、`to !== from+1`

低于 `migrationBaseSchemaVersion` 的既有 record 不能被该 definition 迁移；后继 WO-006 必须 fail closed（`APP_DATA_COLLECTION_INCOMPATIBLE` 或对普通 command 的 `APP_DATA_MIGRATION_REQUIRED`）。P0 retention 只有 `until_explicit_purge`。

`metadata` 的 `secureBodySchema.presence` 必须是 `absent`；`secure_content|mixed` 必须是 `present`。

#### 0.1.3 Canonical projections and identity

Optional 一律用 `presence` discriminant，禁止 missing / `null` / `""` 互换。投影排除正在计算的 output fingerprint。`encodeCanonicalJsonValueV1` wrapper 固定 `{ schemaVersion: 1, value, limits }`。

投影 limits：

```ts
const APP_DATA_PROJECTION_ENCODING_LIMITS_V1 = {
  maxDepth: 64,
  maxNodes: 100000,
  maxObjectProperties: 10000,
  maxArrayItems: 10000,
  maxStringUtf8Bytes: 262144,
  maxCanonicalBytes: 524288,
} as const;
```

metadata 编码复用同一 depth/nodes/container/string ceiling，但 `maxCanonicalBytes = min(definition.limits.maxMetadataBytes, 524288)`。

```text
refBinding(ref, kind) =
  SHA256(UTF8("prologue-app-data-ref-binding-v1\0") || canonicalExactRefBytes(ref, kind))
ownerDigest(owner) = deriveOwnerNamespaceDigest(owner)

definitionFingerprint = SHA256(
  UTF8("prologue-app-data-collection-definition-v1\0")
  || CANONICAL_JSON_BYTES(definitionProjection))
recordFingerprint = SHA256(
  UTF8("prologue-app-data-record-envelope-v1\0")
  || CANONICAL_JSON_BYTES(envelopeProjection))
commandFingerprint = SHA256(
  UTF8("prologue-app-data-record-command-v1\0")
  || CANONICAL_JSON_BYTES(commandProjection))
transitionFingerprint = SHA256(
  UTF8("prologue-app-data-collection-transition-v1\0")
  || CANONICAL_JSON_BYTES(transitionProjection))
```

AppData identity **不**使用 ITEM-05 `FRAME`。`Canonical JSON` 决定 key 顺序。

definitionProjection own keys（不含 `definitionFingerprint`）：

`collectionId`, `dataClass`, `definitionSchemaVersion`, `limits`（内层 `maxBatchMutations`, `maxMetadataBytes`, `maxPageSize`, `maxSecureBodyBytes`）, `metadataSchemaFingerprint`, `migrationBaseSchemaVersion`, `migrationChain`（每步 `fromSchemaVersion`, `migrator.{fingerprint,key,version}`, `toSchemaVersion`）, `quarantinePolicy`, `recordSchemaVersion`, `retention.kind`, `secureBodySchema`（`{presence:"absent"}` 或 `{presence:"present", schemaFingerprint}`）, `validator.{fingerprint,key,version}`。

live envelopeProjection（不含 `recordFingerprint`）：

`collectionRefBinding`, `createdAtMs`, `definitionFingerprint`, `envelopeSchemaVersion`, `metadata`（detached CanonicalJson）, `ownerDigest`, `recordRefBinding`, `recordSchemaVersion`, `secureBody`（`absent` 或 `{presence:"present", refBinding}`）, `state:"live"`, `updatedAtMs`。

tombstone envelopeProjection：

`collectionRefBinding`, `createdAtMs`, `definitionFingerprint`, `envelopeSchemaVersion`, `lastLiveFingerprint`, `lastLiveRefBinding`, `ownerDigest`, `recordRefBinding`, `recordSchemaVersion`, `state:"tombstone"`, `updatedAtMs`。

quarantined envelopeProjection：

`collectionRefBinding`, `createdAtMs`, `definitionFingerprint`, `envelopeSchemaVersion`, `issues`（`{code,path}`）, `lastValidLive`（`absent` 或 `{presence:"present", fingerprint, refBinding}`）, `ownerDigest`, `recordRefBinding`, `recordSchemaVersion`, `sourceValueDigest`, `state:"quarantined"`, `updatedAtMs`。

commandProjection 按 `kind` 闭集：共有 `collectionRefBinding`, `commandSchemaVersion`, `definitionFingerprint`, `idempotencyKey`, `kind`, `ownerDigest`, `recordSchemaVersion`。create 另含 `expectedRevision:0`, `metadata`, `recordId`, `secureBody`。update 另含 `expectedRevision`, `metadata`, `recordRefBinding`, `secureAction`（`preserve` / `{kind:"replace", refBinding}` / `purge`）。delete 另含 `expectedRevision`, `recordRefBinding`。quarantine 另含 `expectedRevision`, `issues`, `recordRefBinding`, `sourceValueDigest`。repair 另含 `expectedRevision`, `metadata`, `recordRefBinding`, `secureBody`。

transitionProjection（不含 `transitionFingerprint`）：

`acceptedNewerDefinition`（`absent` 或 `{presence:"present", definitionFingerprint}`）, `clockMs`, `collectionRefBinding`, `definitionFingerprint`, `intent`, `ownerDigest`, `transitionSchemaVersion`。

Schema 只放 ITEM-05 `schemaFingerprint`。attachment protocol 只放 `key/version/fingerprint`。callback、Clock 对象、random、filesystem path、raw body 永不入值或 preimage。current envelope 的 `recordFingerprint` 必须等于重算值，否则 `APP_DATA_RECORD_INVALID`。

#### 0.1.4 Reducer signatures

所有入口吃 `unknown` closed own-enumerable data object。额外 / symbol / inherited / accessor / class / Proxy trap / cycle / 显式 `undefined` → 对应 `*_INVALID`，不再读其余字段。成功值 detached/deep-frozen，不 alias caller。不 throw 业务错误。

```ts
function validateCanonicalAppDataCollectionDefinitionV1(
  input: unknown,
): AppDataDomainResult<CanonicalAppDataCollectionDefinitionV1>;
// input 不含 definitionFingerprint；输出填入重算 fingerprint。

function createRegisteredAppDataCollectionSnapshotV1(
  input: unknown,
): AppDataDomainResult<AppDataCollectionStateSnapshotV1>;
// closed keys: definition, owner, collectionRevision, clockMs
// → state=registered, collectionRef={kind:"app-data-collection", id:collectionId, revision}

function reduceAppDataCollectionStateV1(
  input: unknown,
): AppDataDomainResult<Readonly<{
  next: AppDataCollectionStateSnapshotV1;
  transitionFingerprint: AppDataDigest;
  adminProjection: AppDataCollectionAdminProjectionV1;
}>>;
// closed keys: current:{presence:"present", snapshot}, transition

function projectAppDataCollectionAdminStateV1(
  snapshot: AppDataCollectionStateSnapshotV1,
): AppDataCollectionAdminProjectionV1;

function canonicalizeAppDataRecordCommandV1(
  input: unknown,
): AppDataDomainResult<Readonly<{
  command: AppDataRecordCommandV1;
  commandFingerprint: AppDataDigest;
}>>;

function validateAppDataRecordEnvelopeV1(
  input: unknown,
): AppDataDomainResult<AppDataRecordEnvelopeV1>;

function reduceAppDataRecordV1(
  input: unknown,
): AppDataDomainResult<Readonly<{
  next: AppDataRecordEnvelopeV1;
  commandFingerprint: AppDataDigest;
}>>;
// closed keys: current, command, definition, collectionState, clockMs
// current = {presence:"absent"} | {presence:"present", envelope}
// collectionState = "ready" | "ready_with_quarantine" | "migrating"

function inspectAppDataRecordVisibilityV1(
  input: unknown,
): AppDataDomainResult<Readonly<{
  visibility: "live" | "tombstone";
  envelope: AppDataRecordEnvelopeV1;
}>>;
```

`state === "purged"` 时 `terminal.presence` 必须是 `present`；其余 state 必须是 `absent`。`projectAppDataCollectionAdminStateV1` 只读 snapshot，不查 Admin。

`create/update/delete` 只允许 `collectionState ∈ {ready, ready_with_quarantine}`。`quarantine/repair` 允许再加上 `migrating`。其他 collection state → `APP_DATA_MIGRATION_REQUIRED`。`command.recordSchemaVersion` 必须等于 `definition.recordSchemaVersion`，否则同样 `APP_DATA_MIGRATION_REQUIRED`。

Record 规则：

- create：current absent；`expectedRevision=0`；next live revision 1；`createdAtMs=updatedAtMs=clockMs`
- update/delete/quarantine：current live；`recordRef`/`expectedRevision` 均等于 current revision；next revision `N+1`（`N=2147483647` → `APP_DATA_RECORD_INVALID`）；`createdAtMs` 保留；`clockMs >= current.updatedAtMs`
- update `preserve` 复制 current `secureBody`；`replace` 写 present ref；`purge` 写 absent。`dataClass="metadata"` 禁止 `replace` 或 present secure body
- delete → tombstone；`lastLiveRef/lastLiveFingerprint` 取 current
- quarantine → quarantined；`lastValidLive.presence="present"` 绑 current；不保存 raw value
- repair：current quarantined → live；metadata/secure 来自 command
- tombstone 上任何 command → `APP_DATA_RECORD_INVALID`
- quarantined 上 create/update/delete/quarantine → `APP_DATA_RECORD_QUARANTINED`
- live/absent/tombstone 上 repair → `APP_DATA_RECORD_INVALID`
- present current 上 create → `APP_DATA_RECORD_INVALID`
- owner / collectionRef / definitionFingerprint 漂移 → `APP_DATA_RECORD_INVALID`
- revision mismatch → `APP_DATA_REVISION_CONFLICT`
- ACT-001 不发 `IDEMPOTENCY_CONFLICT`，只签发 `commandFingerprint`

`inspectAppDataRecordVisibilityV1`：live/tombstone 成功；quarantined → `APP_DATA_RECORD_QUARANTINED`。普通 get/list 必须走该函数；repair 不走它。

Collection transition 见 Behavior §1.1。`migration_required` 从 `ready|ready_with_quarantine|failed` 出发时，`acceptedNewerDefinition.presence` 必须是 `present`，且 `newer.collectionId` 相同、`newer.recordSchemaVersion > current.recordSchemaVersion`、`newer.migrationBaseSchemaVersion <= current.recordSchemaVersion`、`newer.definitionFingerprint` 不同。从 `registered` 出发的 `migration_required` 要求 `acceptedNewerDefinition.presence="absent"`（当前 definition 自己就是 target）。`migration_completed_with_quarantine` 仅当 `quarantinePolicy="allow_healthy_records"`。`purged` 终态。非法边 → `APP_DATA_COLLECTION_INCOMPATIBLE`，无 next。

`projectAppDataCollectionAdminStateV1`：`ready|ready_with_quarantine` → `live_state/active`；其余非 `purged` → `live_state/disabled`；`purged` → `tombstone_intent`。这不是 Admin 写入，也不构造 `AdminTombstone`。

Clock 非法或回退 → 对应 `*_INVALID`。Domain 不读系统时钟。

#### 0.1.5 Issue path

选择：**允许** bounded redacted issue path，且只出现在 `error.issue.path`。

`AppDataIssuePathV1`：

- RFC 6901 JSON Pointer；`""` 表示 wrapper root
- UTF-8 `0..256` bytes；超长截到最后一个仍满足上限的 `/` 段（同 `canonical-json` `boundPath`）
- 无 unpaired surrogate
- 段只能是：闭集字段名的 RFC 6901 escape、无前导零的十进制数组下标、或字面量 `<redacted>`
- 调用方自带的 extra key、任意 string value、绝对路径、secret-shaped 名字不得进入 path；一律写成 `/<redacted>` 并停止下降

`error.message`、log、audit 不得重复 path。schema/metadata 值永不回显。

#### 0.1.6 Compiled schema consumption

ACT-001 不是 raw-schema 入口。`metadataSchema` / `secureBodySchema.schema` 必须是未来 Application 从 ITEM-05 `compileJsonSchemaV1` 拿到的 internal `CompiledJsonSchemaV1`。Domain 只调用 §0.1.8 的 kernel seam 做 closed output + fingerprint 复验，再复制 detached schema / `schemaCanonicalJson` / `schemaFingerprint` / metrics。

禁止：import `packages/sdk/src/function/domain/contract.ts`、复制 compiler、自签第二 schema fingerprint、把 caller digest 当 provenance。Raw compile 与 Admin attachment 解析由 ACT-002（§0.2）拥有。

在 `BLOCK-27-001-07` 关闭且 WO-001 重新签发 `ready/ready` 前，`validateCanonicalAppDataCollectionDefinitionV1` 不得实现。

#### 0.1.7 ACT-001 errors

| Code | 触发 | retry | recovery | safe context |
|---|---|---|---|---|
| `APP_DATA_COLLECTION_INVALID` | definition/limit/data-class/descriptor/clock/owner shape 非法；compiled-schema seam invalid | never | fix_input | optional `issue` |
| `APP_DATA_COLLECTION_INCOMPATIBLE` | chain/base-version/state 边/newer definition 不兼容 | never | fix_input | collectionRef, versions, state, optional `issue.code` |
| `APP_DATA_RECORD_INVALID` | envelope/command/secure action/ref binding/tombstone 复活/repair 用错状态 | never | fix_input | optional record/collection ref, optional `issue` |
| `APP_DATA_RECORD_QUARANTINED` | 普通可见性或 create/update/delete/quarantine 命中 quarantined | never | reconcile | recordRef, collectionRef, `currentState:"quarantined"` |
| `APP_DATA_REVISION_CONFLICT` | expectedRevision 或 recordRef.revision ≠ current | after_refresh | refresh_ref | recordRef, `currentRevision` |
| `APP_DATA_MIGRATION_REQUIRED` | 普通 command 命中非允许 collection state 或 schema version 漂移 | after_refresh | migrate | collectionRef, current/target version, collection state |
| `IDEMPOTENCY_CONFLICT` | 本 WO 不发射；仅预留 factory | never | fix_input | none |

Precedence（先匹配先返回）：

1. descriptor / hostile graph
2. 字段 grammar / range
3. data-class ↔ secure schema/body
4. compiled-schema seam
5. migration chain / newer-definition
6. owner / collection / definition binding
7. collection state / schema version gate
8. tombstone 终态、create-on-present、repair-on-non-quarantine
9. quarantined 普通访问/mutate
10. revision mismatch

quarantine **成功**不是错误。后继 attachment/Host/batch/purge-uncertain/reconciliation/NOT_FOUND 不在本切片。

#### 0.1.8 Accepted ITEM-05 seam（`BLOCK-27-001-02` closed）

`kernel/contract-schema.ts` 按 accepted WO-001-A 仍是 **type-only**，不能加 runtime。compiler 在 Function Domain，AppData Domain 不得 import。ITEM-03 `parseCompiledJsonSchema` 是 caller-digest 自证，禁止复制。

WO-ITEM-05-002-B `done/accepted`，checkpoint `248041d`，交付唯一 kernel-safe compiled-output provenance owner：

```ts
// packages/sdk/src/kernel/compiled-schema.ts   owner: ITEM-05
export type CompiledJsonSchemaOutputIssueCodeV1 =
  | "COMPILED_SCHEMA_SHAPE_INVALID"
  | "COMPILED_SCHEMA_DIALECT_UNSUPPORTED"
  | "COMPILED_SCHEMA_METRICS_INVALID"
  | "COMPILED_SCHEMA_CANONICAL_MISMATCH"
  | "COMPILED_SCHEMA_FINGERPRINT_MISMATCH";

export type CompiledJsonSchemaOutputValidationResultV1 =
  | Readonly<{ status: "valid"; schema: CompiledJsonSchemaV1 }>
  | Readonly<{
      status: "invalid";
      issue: Readonly<{ code: CompiledJsonSchemaOutputIssueCodeV1; path: string }>;
    }>;

export function validateCompiledJsonSchemaOutputV1(
  input: unknown,
): CompiledJsonSchemaOutputValidationResultV1;
```

算法（ITEM-27 只消费，不复制第二套）：closed-read 恰好 `schemaDialect, schema, schemaCanonicalJson, schemaFingerprint, metrics`；wrapper/metrics extra-first；dialect exact `prologue-json-schema-2020-12@1`；`schemaCanonicalJson` 为 well-formed Unicode 且 UTF-8 `1..262144`；fingerprint `^sha256:[0-9a-f]{64}$`；metrics 闭集且 `canonicalBytes∈1..262144`、`maxDepth∈1..64`、`nodeCount∈1..4096`、`propertyDeclarationCount∈0..4096`、`maxRefHops∈0..64`；用 ITEM-05 private `acceptedSchemaEncodingLimits`（kernel hard caps，`maxCanonicalBytes=262144`）调用 `encodeCanonicalJsonValueV1`；fatal UTF-8(encoder bytes) 必须等于 `schemaCanonicalJson` 且 `metrics.canonicalBytes === bytes.byteLength`；按 CTR-ITEM-05-001 对 **encoder bytes** 复算

`SHA256(UTF8("prologue-json-schema-2020-12-v1\0") || FRAME(UTF8("prologue-json-schema-2020-12@1")) || FRAME(schemaCanonicalBytes))`

必须等于 caller fingerprint。禁止 `UTF8(claimed canonical text)` 在未证明与 encoder bytes 一致时进入 preimage。返回 detached frozen copy。不解释 keyword、不调用 `compileJsonSchemaV1`、不重算除 `canonicalBytes` 外的 metrics。

ITEM-27 只 `import { validateCompiledJsonSchemaOutputV1 } from "../../kernel/compiled-schema.js"`。

#### 0.1.9 Fixture catalog（`BLOCK-27-001-07` open：只剩 success hex）

Fixture file schema 不变。Writer 必须按本表抄写 `packages/sdk/test/item-27/fixtures/{collection-v1,schema-migration-chain,corrupt-records}.json`；不得增删行、改 ID 顺序或自造 expected。

```ts
interface AppDataDomainFixtureFileV1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-001" | "FX-ITEM-27-003" | "FX-ITEM-27-004";
  readonly rows: readonly AppDataDomainFixtureRowV1[];
}

type AppDataDomainFixtureExpectedV1 =
  | Readonly<{
      status: "ok";
      fingerprints: Readonly<Record<string, AppDataDigest>>;
      nextState?: AppDataCollectionState | AppDataRecordState;
      nextRevision?: AppDataRevision;
    }>
  | Readonly<{
      status: "error";
      code: AppDataDomainErrorCode;
      issuePath?: string;
    }>;

interface AppDataDomainFixtureRowV1 {
  readonly id: string;
  readonly kind: "definition" | "collection-transition" | "record-command" | "record-reduce" | "visibility";
  readonly input: unknown;
  readonly expected: AppDataDomainFixtureExpectedV1;
}
```

ok 行 `fingerprints` 键闭集：`definition` → `definitionFingerprint`；`collection-transition` → `transitionFingerprint`；`record-command` → `commandFingerprint`；`record-reduce` → `commandFingerprint` + `recordFingerprint`；`visibility` → `recordFingerprint`。success hex 以 §0.1.9.6 为唯一 literal。error 行已是完整 expected，writer 不得改 code / issuePath。

JSON 不能表示的 getter / symbol / inherited / revoked Proxy：只在 `app-data-domain.test.ts` 构造，expected `APP_DATA_COLLECTION_INVALID` 或 `APP_DATA_RECORD_INVALID`，`issuePath=""`，无 digest。

##### 0.1.9.1 Independent digest oracle

只允许 accepted kernel + Node SHA-256，禁止 import `app-data/**`。

1. `CANONICAL_JSON_BYTES(value)` = `encodeCanonicalJsonValueV1({ schemaVersion: 1, value, limits: APP_DATA_PROJECTION_ENCODING_LIMITS_V1 })` 的 `bytes`。失败则本向量非法。
2. `SHA256` = Node `createHash("sha256")` 或 accepted `sha256Digest`；输出 `sha256:` + 64 lowercase hex。
3. `ownerDigest`、`refBinding`、四个 fingerprint 公式见 §0.1.3。`deriveOwnerNamespaceDigest` / `canonicalExactRefBytes` 用 accepted ITEM-02 / ITEM-06 实现或与之 byte-equal 的公式。
4. Protocol 字段不是 Domain 重算值。本 fixture 的 validator / migrator fingerprint 固定为  
   `SHA256(UTF8("prologue-app-data-fx-protocol-v1\0" + key + ":" + version))`。
5. `sourceValueDigest` 固定为  
   `SHA256(UTF8("prologue-app-data-fx-source-v1\0rec.note.01"))`。
6. 填 hex 时必须先独立复算 ITEM-05 `valid-object-closed-reversed` / `valid-scalar-null` 的 schema fingerprint，分别等于  
   `sha256:316083f1e58ceab2b9e5e6e6880ec62ac589038858ae1578de9d0e325175d36e` 与  
   `sha256:d33065313215bf54aa37c36d7fc9ad239af26289fa7576da7958ca6d89ae6ac9`。
7. `update.secureAction` 投影字面量是 `"preserve"` / `"purge"` / `{kind:"replace", refBinding}`，不是 command 对象原样。
8. `suffix64Chain[i]`（`i=0..63`）：`fromSchemaVersion=1+i`，`toSchemaVersion=2+i`，`migrator.key="appdata.migrator.step."+(1+i)`，`migrator.version="1.0."+(1+i)`，fingerprint 按第 4 步。`suffix65Chain` 同规则 `i=0..64`。

##### 0.1.9.2 Shared literals

```text
OWNER = { appId: "app.item27.fx", ownerSubjectId: "owner.item27.fx.001" }
CLOCK0 = 1700000000000
CLOCK1 = 1700000001000
CLOCK2 = 1700000002000
CLOCK3 = 1700000003000
CLOCK4 = 1700000004000
REC_ID = "rec.note.01"
SEC_ID = "sec.note.01"
META = { enabled: true, name: "note-01" }
META_B = { enabled: false, name: "note-02" }
META_ALT = { enabled: true, name: "note-alt" }
ISSUE = { code: "METADATA_INVALID", path: "/name" }
```

`SCHEMA_OBJECT` / `SCHEMA_NULL` 分别是 ITEM-05 `FX-ITEM-05-017` 的 `valid-object-closed-reversed` / `valid-scalar-null` **input** 整对象（含已接受的 `schemaCanonicalJson` / `schemaFingerprint` / `metrics`）。

```text
VALIDATOR = { key: "appdata.validator.v1", version: "1.0.0", fingerprint: sha256:08b9377c87d4a685f32be2467b259b5734fef3860cf1825b4ef0a56c3cc36adb }
MIG_1_2 = { key: "appdata.migrator.1to2", version: "1.0.0", fingerprint: sha256:1143a76bb16b8cae59ce334eeb62c1e416fea7acb303fc9e3ca0eb779d695a03 }
MIG_2_3 = { key: "appdata.migrator.2to3", version: "1.0.0", fingerprint: sha256:fb85d982e77330fef4f58f7c357b342768152fbaac5a780397ef5b20238bc0f5 }
LIMITS_DEFAULT = { maxMetadataBytes: 4096, maxSecureBodyBytes: 1024, maxBatchMutations: 10, maxPageSize: 50 }
LIMITS_MIN = { maxMetadataBytes: 1, maxSecureBodyBytes: 1, maxBatchMutations: 1, maxPageSize: 1 }
LIMITS_MAX = { maxMetadataBytes: 524288, maxSecureBodyBytes: 65536, maxBatchMutations: 100, maxPageSize: 200 }
```

`DEF(overrides)` 默认：`collectionId="notes.v1"`，`recordSchemaVersion=1`，`migrationBaseSchemaVersion=1`，`dataClass="metadata"`，`metadataSchema=SCHEMA_OBJECT`，`secureBodySchema={presence:"absent"}`，`validator=VALIDATOR`，`migrationChain=[]`，`limits=LIMITS_DEFAULT`，`retention={kind:"until_explicit_purge"}`，`quarantinePolicy="allow_healthy_records"`。definition **input 不含** `definitionFingerprint`。

| 名 | overrides |
|---|---|
| `DEF-01` | （默认） |
| `DEF-02` | `collectionId="notes.secure.v1"`，`dataClass="secure_content"`，`secureBodySchema={presence:"present", schema:SCHEMA_NULL}`，`quarantinePolicy="fail_collection"` |
| `DEF-03` | `collectionId="notes.mixed.v1"`，`dataClass="mixed"`，`secureBodySchema={presence:"present", schema:SCHEMA_NULL}` |
| `DEF-04` | `recordSchemaVersion=3`，`migrationChain=[{from:1,to:2,migrator:MIG_1_2},{from:2,to:3,migrator:MIG_2_3}]` |
| `DEF-05` | `collectionId="notes.limits.min"`，`limits=LIMITS_MIN` |
| `DEF-06` | `collectionId="notes.limits.max"`，`limits=LIMITS_MAX` |
| `DEF-07` | `collectionId="notes.suffix64.v1"`，`recordSchemaVersion=65`，`migrationChain=suffix64Chain` |

`CANON(def)` = `DEF(overrides)` 加上独立算出的 `definitionFingerprint`。`collectionRef(id)` = `{kind:"app-data-collection", id, revision:1}`。`recordRef(rev)` = `{kind:"app-data-record", id:REC_ID, revision:rev}`。`secureRef(id, rev=1)` = `{kind:"secure-content", id, revision:rev}`。

`SNAP(def, state, updatedAtMs, terminal?)`：

```text
{
  stateSchemaVersion: 1,
  collectionRef: collectionRef(def.collectionId),
  owner: OWNER,
  definition: CANON(def),
  state,
  terminal: terminal ?? { presence: "absent" },
  createdAtMs: CLOCK0,
  updatedAtMs
}
```

`TR(def, intent, newer?)`：

```text
{
  transitionSchemaVersion: 1,
  collectionRef: collectionRef(def.collectionId),
  owner: OWNER,
  definitionFingerprint: CANON(def).definitionFingerprint,
  intent,
  acceptedNewerDefinition: newer
    ? { presence: "present", definition: CANON(newer) }
    : { presence: "absent" },
  clockMs: CLOCK1
}
```

`reduceCollection` input = `{ current: { presence: "present", snapshot }, transition }`。

##### 0.1.9.3 `FX-ITEM-27-001` 行序（`collection-v1.json`）

| id | kind | input | expected |
|---|---|---|---|
| `DEF-01-metadata-v1-empty-chain` | definition | `DEF-01` | ok；`definitionFingerprint=UNCOMPUTED` |
| `DEF-01-key-order-permutation` | definition | `DEF-01` 顶层 own key 换成 `validator,retention,limits,quarantinePolicy,secureBodySchema,migrationChain,metadataSchema,dataClass,migrationBaseSchemaVersion,recordSchemaVersion,collectionId` 的字面顺序；值相同 | ok；fingerprint **必须等于** `DEF-01` |
| `DEF-02-secure-v1` | definition | `DEF-02` | ok；`UNCOMPUTED` |
| `DEF-03-mixed-v1` | definition | `DEF-03` | ok；`UNCOMPUTED` |
| `DEF-05-limits-min` | definition | `DEF-05` | ok；`UNCOMPUTED` |
| `DEF-06-limits-max` | definition | `DEF-06` | ok；`UNCOMPUTED` |
| `NEG-DEF-extra-key` | definition | `DEF-01` + own key `note:true` | error `APP_DATA_COLLECTION_INVALID`；`issuePath="/<redacted>"` |
| `NEG-DEF-raw-schema` | definition | `DEF-01` 但 `metadataSchema={type:"object"}` | error `APP_DATA_COLLECTION_INVALID`；`issuePath="/metadataSchema/<redacted>"` |
| `NEG-DEF-compiled-fingerprint-tamper` | definition | `DEF-01` 但 `metadataSchema.schemaFingerprint` 末位改 `8` | error `APP_DATA_COLLECTION_INVALID`；`issuePath="/metadataSchema/schemaFingerprint"` |
| `NEG-DEF-metadata-with-secure-schema` | definition | `DEF-01` + `secureBodySchema={presence:"present", schema:SCHEMA_NULL}` | error `APP_DATA_COLLECTION_INVALID`；`issuePath="/secureBodySchema"` |
| `NEG-DEF-secure-without-schema` | definition | `DEF-02` 但 `secureBodySchema={presence:"absent"}` | error `APP_DATA_COLLECTION_INVALID`；`issuePath="/secureBodySchema"` |
| `NEG-DEF-limits-max-plus-1` | definition | `DEF-01` 但 `limits.maxMetadataBytes=524289` | error `APP_DATA_COLLECTION_INVALID`；`issuePath="/limits/maxMetadataBytes"` |
| `TR-01-registered-to-ready` | collection-transition | `SNAP(DEF-01,"registered",CLOCK0)` + `TR(DEF-01,"compatibility_ready")` | ok；`nextState="ready"`；`transitionFingerprint=UNCOMPUTED` |
| `TR-02-registered-to-migration-required` | collection-transition | registered + `migration_required`；newer absent | ok；`nextState="migration_required"`；`UNCOMPUTED` |
| `TR-03-registered-to-failed` | collection-transition | registered + `compatibility_failed` | ok；`nextState="failed"`；`UNCOMPUTED` |
| `TR-11-ready-to-purging` | collection-transition | `SNAP(DEF-01,"ready",CLOCK0)` + `purge_started` | ok；`nextState="purging"`；`UNCOMPUTED` |
| `TR-12-ready-with-quarantine-to-purging` | collection-transition | `ready_with_quarantine` + `purge_started` | ok；`nextState="purging"`；`UNCOMPUTED` |
| `TR-13-failed-to-purging` | collection-transition | `failed` + `purge_started` | ok；`nextState="purging"`；`UNCOMPUTED` |
| `TR-14-purging-to-purged` | collection-transition | `purging` + `purge_completed` | ok；`nextState="purged"`；`UNCOMPUTED`。next.terminal=`{presence:"present", previousState:"purging", purgeOutcome:"completed"}` |
| `TR-15-purging-to-reconciliation` | collection-transition | `purging` + `purge_uncertain` | ok；`nextState="reconciliation_required"`；`UNCOMPUTED` |
| `TR-16-reconciliation-to-purged` | collection-transition | `reconciliation_required` + `reconciled_destroyed` | ok；`nextState="purged"`；`UNCOMPUTED`。next.terminal=`{presence:"present", previousState:"reconciliation_required", purgeOutcome:"reconciled_destroyed"}` |
| `TR-17-reconciliation-to-purging` | collection-transition | `reconciliation_required` + `reconciled_not_destroyed` | ok；`nextState="purging"`；`UNCOMPUTED`。next.terminal absent |
| `NEG-TR-purged-terminal` | collection-transition | `SNAP(DEF-01,"purged",CLOCK0,{presence:"present", previousState:"purging", purgeOutcome:"completed"})` + `compatibility_ready` | error `APP_DATA_COLLECTION_INCOMPATIBLE` |
| `NEG-TR-registered-with-newer` | collection-transition | registered + `migration_required` + newer=`DEF-04` | error `APP_DATA_COLLECTION_INCOMPATIBLE` |
| `NEG-TR-ready-compatibility-ready` | collection-transition | ready + `compatibility_ready` | error `APP_DATA_COLLECTION_INCOMPATIBLE` |
| `NEG-TR-owner-drift` | collection-transition | ready；transition.owner.ownerSubjectId=`owner.item27.fx.OTHER` | error `APP_DATA_COLLECTION_INCOMPATIBLE` |
| `NEG-TR-ref-drift` | collection-transition | ready；transition.collectionRef.id=`notes.other.v1` | error `APP_DATA_COLLECTION_INCOMPATIBLE` |
| `NEG-TR-definition-fp-drift` | collection-transition | ready；transition.definitionFingerprint 末位改 `8` | error `APP_DATA_COLLECTION_INCOMPATIBLE` |
| `NEG-TR-clock-rollback` | collection-transition | `SNAP(DEF-01,"ready",CLOCK1)` + `purge_started` 但 `clockMs=CLOCK0` | error `APP_DATA_COLLECTION_INVALID`；`issuePath="/clockMs"` |
| `CMD-01-create-metadata` | record-command | 见 §0.1.9.5 `CMD_CREATE` | ok；`commandFingerprint=UNCOMPUTED` |
| `CMD-02-update-a` | record-command | `CMD_UPDATE_A` | ok；`UNCOMPUTED` |
| `CMD-03-update-b` | record-command | `CMD_UPDATE_B` | ok；`UNCOMPUTED`，且 **必须 ≠** `CMD-02` |
| `REC-01-create-live-rev1` | record-reduce | current absent；`CMD_CREATE`；`definition=CANON(DEF-01)`；`collectionState="ready"`；`clockMs=CLOCK2` | ok；`nextState="live"`；`nextRevision=1`；`UNCOMPUTED` |
| `REC-02-update-live-rev2` | record-reduce | current=`LIVE1`；`CMD_UPDATE_A`；ready；`CLOCK3` | ok；`nextState="live"`；`nextRevision=2`；`UNCOMPUTED` |
| `REC-03-delete-tombstone-rev2` | record-reduce | current=`LIVE1`；`CMD_DELETE`；ready；`CLOCK3` | ok；`nextState="tombstone"`；`nextRevision=2`；`UNCOMPUTED` |

`CMD-01` 与把 `CMD_CREATE` own key 打乱后的 canonicalize 必须得到同一 `commandFingerprint`（fingerprint permutation）。该 permutation 只在 test 内再喂一次，不另占 JSON 行。

##### 0.1.9.4 `FX-ITEM-27-003` 行序（`schema-migration-chain.json`）

| id | kind | input | expected |
|---|---|---|---|
| `DEF-04-suffix-base-to-plus2` | definition | `DEF-04` | ok；`UNCOMPUTED` |
| `DEF-07-suffix-64` | definition | `DEF-07` | ok；`UNCOMPUTED` |
| `NEG-DEF-chain-gap` | definition | `DEF-04` 但第二步 `fromSchemaVersion=3,toSchemaVersion=4` | error `APP_DATA_COLLECTION_INCOMPATIBLE`；`issuePath="/migrationChain/1/fromSchemaVersion"` |
| `NEG-DEF-base-mismatch` | definition | `recordSchemaVersion=3`，`migrationBaseSchemaVersion=2`，`migrationChain=[{from:1,to:2,migrator:MIG_1_2}]` | error `APP_DATA_COLLECTION_INCOMPATIBLE`；`issuePath="/migrationChain/0/fromSchemaVersion"` |
| `NEG-DEF-suffix-65` | definition | `collectionId="notes.suffix65.v1"`，`recordSchemaVersion=66`，`migrationBaseSchemaVersion=1`，`migrationChain=suffix65Chain` | error `APP_DATA_COLLECTION_INCOMPATIBLE`；`issuePath="/migrationChain"` |
| `NEG-DEF-chain-duplicate` | definition | `record=3,base=1`，chain 两步均为 `{from:1,to:2,migrator:MIG_1_2}` | error `APP_DATA_COLLECTION_INCOMPATIBLE`；`issuePath="/migrationChain/1/fromSchemaVersion"` |
| `NEG-DEF-chain-backward` | definition | `record=3,base=1`，`[{from:1,to:2,MIG_1_2},{from:2,to:1,MIG_2_3}]` | error `APP_DATA_COLLECTION_INCOMPATIBLE`；`issuePath="/migrationChain/1/toSchemaVersion"` |
| `NEG-DEF-chain-extra` | definition | `record=2,base=1`，chain=`DEF-04` 的两步 | error `APP_DATA_COLLECTION_INCOMPATIBLE`；`issuePath="/migrationChain"` |
| `TR-04-ready-to-migration-required` | collection-transition | `SNAP(DEF-01,"ready",CLOCK0)` + `TR(DEF-01,"migration_required",DEF-04)` | ok；`nextState="migration_required"`；next.definition=`CANON(DEF-04)`；`UNCOMPUTED` |
| `TR-05-ready-with-quarantine-to-migration-required` | collection-transition | `ready_with_quarantine` + newer `DEF-04` | ok；`nextState="migration_required"`；`UNCOMPUTED` |
| `TR-06-failed-to-migration-required` | collection-transition | `failed` + newer `DEF-04` | ok；`nextState="migration_required"`；`UNCOMPUTED` |
| `TR-07-migration-required-to-migrating` | collection-transition | `SNAP(DEF-04,"migration_required",CLOCK0)` + `migration_started` | ok；`nextState="migrating"`；`UNCOMPUTED` |
| `TR-08-migrating-to-ready` | collection-transition | `SNAP(DEF-04,"migrating",CLOCK0)` + `migration_completed_clean` | ok；`nextState="ready"`；`UNCOMPUTED` |
| `TR-09-migrating-to-ready-with-quarantine` | collection-transition | `SNAP(DEF-01,"migrating",CLOCK0)` + `migration_completed_with_quarantine` | ok；`nextState="ready_with_quarantine"`；`UNCOMPUTED` |
| `TR-10-migrating-to-failed` | collection-transition | `SNAP(DEF-01,"migrating",CLOCK0)` + `migration_failed` | ok；`nextState="failed"`；`UNCOMPUTED` |
| `NEG-TR-ready-migration-required-absent-newer` | collection-transition | ready + `migration_required` + newer absent | error `APP_DATA_COLLECTION_INCOMPATIBLE` |
| `NEG-TR-newer-same-fingerprint` | collection-transition | ready `DEF-01` + newer 也是 `DEF-01`（同 fingerprint） | error `APP_DATA_COLLECTION_INCOMPATIBLE` |
| `NEG-TR-newer-version-not-greater` | collection-transition | ready `DEF-04` + newer `DEF-01`（v3→v1） | error `APP_DATA_COLLECTION_INCOMPATIBLE` |
| `NEG-TR-newer-base-above-current` | collection-transition | ready `DEF-01` + newer=`DEF-04` 但 `migrationBaseSchemaVersion=2` | error `APP_DATA_COLLECTION_INCOMPATIBLE` |
| `NEG-TR-newer-collection-id-mismatch` | collection-transition | ready `DEF-01` + newer=`DEF-04` 但 `collectionId="notes.other.v1"` | error `APP_DATA_COLLECTION_INCOMPATIBLE` |
| `NEG-TR-migrating-quarantine-fail-policy` | collection-transition | `SNAP(DEF-02,"migrating",CLOCK0)` + `migration_completed_with_quarantine` | error `APP_DATA_COLLECTION_INCOMPATIBLE` |

##### 0.1.9.5 Record / visibility 积木与 `FX-ITEM-27-004`

```text
CMD_CREATE = {
  commandSchemaVersion: 1, kind: "create",
  collectionRef: collectionRef("notes.v1"), owner: OWNER,
  definitionFingerprint: CANON(DEF-01).definitionFingerprint,
  recordSchemaVersion: 1, idempotencyKey: "idem.create.01",
  recordId: REC_ID, expectedRevision: 0, metadata: META,
  secureBody: { presence: "absent" }
}
CMD_UPDATE_A = { kind:"update", idempotencyKey:"idem.update.a",
  recordRef: recordRef(1), expectedRevision: 1, metadata: META_B,
  secureAction: { kind: "preserve" }, 其余同 CMD_CREATE 的 collection/owner/definition/schema }
CMD_UPDATE_B = CMD_UPDATE_A 但 idempotencyKey="idem.update.b" 且 metadata=META_ALT
CMD_DELETE = { kind:"delete", idempotencyKey:"idem.delete.01",
  recordRef: recordRef(1), expectedRevision: 1, 无 metadata/secure }
CMD_QUARANTINE = { kind:"quarantine", idempotencyKey:"idem.quarantine.01",
  recordRef: recordRef(1), expectedRevision: 1,
  sourceValueDigest: §0.1.9.1 第 5 步, issues: [ISSUE] }
CMD_REPAIR = { kind:"repair", idempotencyKey:"idem.repair.01",
  recordRef: recordRef(2), expectedRevision: 2, metadata: META,
  secureBody: { presence: "absent" } }
CMD_CREATE_SECURE / CMD_CREATE_MIXED = create；collection/definition 换 DEF-02 / DEF-03；
  idempotencyKey = "idem.create.secure.01" / "idem.create.mixed.01"；
  secureBody = { presence:"present", ref: secureRef(SEC_ID) }
CMD_UPDATE_REPLACE = mixed update；idempotencyKey="idem.update.replace"；
  recordRef(1)；metadata=META_B；
  secureAction={ kind:"replace", secureBodyRef: secureRef("sec.note.02") }
CMD_UPDATE_PURGE = 同上但 idempotencyKey="idem.update.purge"；secureAction={kind:"purge"}
```

`LIVE1` / `LIVE2` / `TOMB2` / `QUAR2` / `LIVE3` / `LIVE_MAX` / `LIVE1_SECURE` / `LIVE1_MIXED` 是按 §0.1.3 由对应 next envelope 独立投影后的 **完整 envelope 值**（含 `recordFingerprint=UNCOMPUTED`）。`createdAtMs` 一律 `CLOCK2`；create 的 `updatedAtMs=CLOCK2`；update/delete/quarantine 的 `updatedAtMs=CLOCK3`；repair 的 `updatedAtMs=CLOCK4`。`LIVE_MAX.ref.revision=2147483647`。`QUAR2.issues=[ISSUE]`，`lastValidLive` 绑 `LIVE1`。

`reduceRecord` input = `{ current, command, definition, collectionState, clockMs }`。create 的 `current={presence:"absent"}`；其余 `{presence:"present", envelope}`。

| id | kind | input | expected |
|---|---|---|---|
| `REC-04-quarantine-rev2` | record-reduce | `LIVE1` + `CMD_QUARANTINE`；ready；`CLOCK3` | ok；`nextState="quarantined"`；`nextRevision=2`；`UNCOMPUTED`。next 不得含 raw metadata/body |
| `REC-05-repair-live-rev3` | record-reduce | `QUAR2` + `CMD_REPAIR`；ready；`CLOCK4` | ok；`nextState="live"`；`nextRevision=3`；`UNCOMPUTED` |
| `REC-06-create-secure-rev1` | record-reduce | absent + `CMD_CREATE_SECURE`；`CANON(DEF-02)`；ready；`CLOCK2` | ok；`live` / `1`；`UNCOMPUTED` |
| `REC-07-create-mixed-rev1` | record-reduce | absent + `CMD_CREATE_MIXED`；`CANON(DEF-03)`；ready；`CLOCK2` | ok；`live` / `1`；`UNCOMPUTED` |
| `REC-08-update-replace-rev2` | record-reduce | `LIVE1_MIXED` + `CMD_UPDATE_REPLACE`；ready；`CLOCK3` | ok；`live` / `2`；`UNCOMPUTED` |
| `REC-09-update-purge-rev2` | record-reduce | `LIVE1_MIXED` + `CMD_UPDATE_PURGE`；ready；`CLOCK3` | ok；`live` / `2`；secureBody absent；`UNCOMPUTED` |
| `VIS-01-live` | visibility | `LIVE1` | ok；`UNCOMPUTED`（= `LIVE1` 的 recordFingerprint） |
| `VIS-02-tombstone` | visibility | `TOMB2` | ok；`UNCOMPUTED` |
| `VIS-03-quarantined` | visibility | `QUAR2` | error `APP_DATA_RECORD_QUARANTINED` |
| `NEG-REC-tombstone-update` | record-reduce | `TOMB2` + `CMD_UPDATE_A`（recordRef/expected 改为 2） | error `APP_DATA_RECORD_INVALID` |
| `NEG-REC-quarantined-update` | record-reduce | `QUAR2` + update expected 2 | error `APP_DATA_RECORD_QUARANTINED` |
| `NEG-REC-quarantined-delete` | record-reduce | `QUAR2` + delete expected 2 | error `APP_DATA_RECORD_QUARANTINED` |
| `NEG-REC-quarantined-create` | record-reduce | `QUAR2` + `CMD_CREATE` | error `APP_DATA_RECORD_QUARANTINED` |
| `NEG-REC-repair-on-live` | record-reduce | `LIVE1` + repair expected 1 | error `APP_DATA_RECORD_INVALID` |
| `NEG-REC-create-on-present` | record-reduce | `LIVE1` + `CMD_CREATE` | error `APP_DATA_RECORD_INVALID` |
| `NEG-REC-revision-conflict` | record-reduce | `LIVE1` + `CMD_UPDATE_A` 但 `expectedRevision=2` 且 `recordRef.revision=2` | error `APP_DATA_REVISION_CONFLICT` |
| `NEG-REC-revision-overflow` | record-reduce | `LIVE_MAX` + update `expectedRevision=2147483647` | error `APP_DATA_RECORD_INVALID` |
| `NEG-REC-owner-drift` | record-reduce | `LIVE1` + `CMD_UPDATE_A` 但 ownerSubjectId=`owner.item27.fx.OTHER` | error `APP_DATA_RECORD_INVALID` |
| `NEG-REC-collection-drift` | record-reduce | `LIVE1` + update 但 `collectionRef.id="notes.other.v1"` | error `APP_DATA_RECORD_INVALID` |
| `NEG-REC-definition-drift` | record-reduce | `LIVE1` + update 但 definitionFingerprint 末位改 `8` | error `APP_DATA_RECORD_INVALID` |
| `NEG-REC-metadata-replace-secure` | record-reduce | `LIVE1` + update `secureAction={kind:"replace", secureBodyRef:secureRef(SEC_ID)}` | error `APP_DATA_RECORD_INVALID`；`issuePath="/secureAction"` |
| `NEG-REC-clock-rollback` | record-reduce | `LIVE1`（updatedAtMs=`CLOCK3`）+ update `clockMs=CLOCK2` | error `APP_DATA_RECORD_INVALID`；`issuePath="/clockMs"` |
| `NEG-REC-schema-version-drift` | record-reduce | absent + `CMD_CREATE` 但 `recordSchemaVersion=2`；`CANON(DEF-01)`；ready | error `APP_DATA_MIGRATION_REQUIRED` |
| `NEG-REC-collection-state-registered` | record-reduce | absent + `CMD_CREATE`；`collectionState="registered"` | error `APP_DATA_MIGRATION_REQUIRED` |
| `CMD-04-delete` | record-command | `CMD_DELETE` | ok；`UNCOMPUTED` |
| `CMD-05-quarantine` | record-command | `CMD_QUARANTINE` | ok；`UNCOMPUTED` |
| `CMD-06-repair` | record-command | `CMD_REPAIR` | ok；`UNCOMPUTED` |
| `CMD-07-create-secure` | record-command | `CMD_CREATE_SECURE` | ok；`UNCOMPUTED` |
| `CMD-08-create-mixed` | record-command | `CMD_CREATE_MIXED` | ok；`UNCOMPUTED` |
| `CMD-09-update-replace` | record-command | `CMD_UPDATE_REPLACE` | ok；`UNCOMPUTED` |
| `CMD-10-update-purge` | record-command | `CMD_UPDATE_PURGE` | ok；`UNCOMPUTED` |

`LIVE1` / `TOMB2` / `QUAR2` 的 `recordFingerprint` 必须分别等于 `REC-01` / `REC-03` / `REC-04` 的 next `recordFingerprint`。`createRegisteredAppDataCollectionSnapshotV1({definition:DEF-01, owner:OWNER, collectionRevision:1, clockMs:CLOCK0})` 的成功值必须 byte-equal `SNAP(DEF-01,"registered",CLOCK0)`；不另占 fixture 行。

##### 0.1.9.6 Independent success-path hex（关 07）

下列 hex 由 accepted kernel 独立算出：`encodeCanonicalJsonValueV1` + `sha256Digest` + `deriveOwnerNamespaceDigest` + `canonicalExactRefBytes`。复算时先核对 ITEM-05 `valid-object-closed-reversed` / `valid-scalar-null` fingerprint 仍为 `sha256:316083f1…75d36e` / `sha256:d3306531…ae6ac9`。禁止 import `app-data/**` 或用 candidate 回填。

```text
ownerDigest = sha256:c480f3ae532d5394594d4c39dbf7d7295fa6001ec0043dea08d6cebda7e9a4f7
sourceValueDigest = sha256:f7e3cf885bde6e4c554acb0379cb710e5c14dca3b127c1e570cf42139f2c928d
VALIDATOR.fingerprint = sha256:08b9377c87d4a685f32be2467b259b5734fef3860cf1825b4ef0a56c3cc36adb
MIG_1_2.fingerprint = sha256:1143a76bb16b8cae59ce334eeb62c1e416fea7acb303fc9e3ca0eb779d695a03
MIG_2_3.fingerprint = sha256:fb85d982e77330fef4f58f7c357b342768152fbaac5a780397ef5b20238bc0f5
DEF-01.definitionFingerprint = sha256:37d2242ad35dc36486b84bb9917712ac967d910d1a08d32a1ac81b86a0e7a79f
DEF-02.definitionFingerprint = sha256:1e8bc7f376b079e2fae479ac13fdac36ef704c5d87e65e1598a12d2126f90fc7
DEF-03.definitionFingerprint = sha256:36537417316cc2084e56b092f4ffb83c3ebc3dbee0ee5598388679ce5e254af9
DEF-04.definitionFingerprint = sha256:e03b67e508ae295df2053827c43ab95d9b183a20a8b3b1d56fe8f14f13ca4a93
DEF-05.definitionFingerprint = sha256:c181ed8061468abf7a25f8729a3d3449a88621d7fe3d213ed67d4660d798baac
DEF-06.definitionFingerprint = sha256:9db5fea2fd3f0d8568852bc2403ea532c81d79843c1fd9440f1c49fe6ff750c3
DEF-07.definitionFingerprint = sha256:ceb7e85db299e081b4dc00af521f0950d7a665ba819c302439d02a29a7b64a19
TR-01.transitionFingerprint = sha256:e554477a7e260aa3752ebfd65c5160eded8d5b047ab7b1f39466b57b790abd67
TR-02.transitionFingerprint = sha256:d2489ee507c195c2e4835e7123d31a5cedd0e48dd9cd3e5e29cf24f027fb5181
TR-03.transitionFingerprint = sha256:5be6b0739e60887b6307cde101a3588d82c997e9a9a5f72b322220358ecdc022
TR-04.transitionFingerprint = sha256:2c5e6a25ee1957f3914398fbf1a28cdc35dff5aed7fb9edcf71e9f01e2b43e77
TR-05.transitionFingerprint = sha256:2c5e6a25ee1957f3914398fbf1a28cdc35dff5aed7fb9edcf71e9f01e2b43e77
TR-06.transitionFingerprint = sha256:2c5e6a25ee1957f3914398fbf1a28cdc35dff5aed7fb9edcf71e9f01e2b43e77
TR-07.transitionFingerprint = sha256:548d94bdc98f19435e56f25bc9b4c76675c6f21b4ea66894342178fe0a87e016
TR-08.transitionFingerprint = sha256:3e61cf8795eec21b15736ce4a78f0f2e711d17b0633664c48910fd11e476f842
TR-09.transitionFingerprint = sha256:21c6ccdf10f28c8b7d9697b5c54cc8dd2b5b86d97de4dc4d3637bcc1b7077cfa
TR-10.transitionFingerprint = sha256:92943765050fab3d5929e9db584f7e408b6f2c496157c9e29e516244d9a61264
TR-11.transitionFingerprint = sha256:0667b44cd45c2dbc8ff6bc6823602623d49128aa37d4bb5aa8f32f926d1ac784
TR-12.transitionFingerprint = sha256:0667b44cd45c2dbc8ff6bc6823602623d49128aa37d4bb5aa8f32f926d1ac784
TR-13.transitionFingerprint = sha256:0667b44cd45c2dbc8ff6bc6823602623d49128aa37d4bb5aa8f32f926d1ac784
TR-14.transitionFingerprint = sha256:2fd418d150b598f2b1b680c68c826c868b829d5636278d71ff1ea256b153db98
TR-15.transitionFingerprint = sha256:6322c719876a5da7ef251cc996540119064bf64a521ce78238eabac36ee10cd0
TR-16.transitionFingerprint = sha256:bee6ed71b648949f30ac30d94b93d6a54ba867bb03752a3350d93de57c3a919a
TR-17.transitionFingerprint = sha256:8b7d1ae3bcb600d6499e23d315f9af5607fc477c26de292a705b98c33834c72e
CMD-01.commandFingerprint = sha256:d795cf19c71061428ed21e525f5f7f00f3d471840219d70f37fe279a6b507056
CMD-02.commandFingerprint = sha256:7e039d5a3518b4baa091a1d4f1e291036854166b79bea15728085545194d4d12
CMD-03.commandFingerprint = sha256:ef3a1141256a20e583c7bcd87bd1ef8d4669bd6814f2bf0be620ca9e7f18d4c2
CMD-04.commandFingerprint = sha256:3482f5aeb1ca2e081675f74dfbb9aa1f834ea10470bfd54a06b35676e62eff79
CMD-05.commandFingerprint = sha256:68b17fa909e1d317805f8e68af85e081943deac07367ffb1114450166a64e95f
CMD-06.commandFingerprint = sha256:662ff0b4f6979feffeb2592554c3d35052e71014dbb8a0f8c8ec6050335dcc1d
CMD-07.commandFingerprint = sha256:3a29b0811bfac2add334a1a78c409ac05b2ecbf7306a2139db19102a614aff7e
CMD-08.commandFingerprint = sha256:6e58b5d61108f7426d0e63f36bb89a387bf555f7d6839674103dd3d27356a27e
CMD-09.commandFingerprint = sha256:4170757b6fdc716d6e816f942aac8c91ea5f1f31431b40a29cc29247527bd414
CMD-10.commandFingerprint = sha256:16236d812031f792b067818474e801035a7d8b8ac6569ea25bb0ea40b646a3a9
REC-01.recordFingerprint = sha256:006cd60a4e45daa44fa89a85a8f0d50ac53f447de221cc66e17f53aa34254e71
REC-02.recordFingerprint = sha256:78bda7ee288357b8c28a01966bc0f78727cc34e1235de9ef4ae642f2dabc5d41
REC-03.recordFingerprint = sha256:97d93ac2e5982d8232dfb2fe62bee87260b6f6d0bcb6b1fd711d04e6a5bd3362
REC-04.recordFingerprint = sha256:bc598a021e175033ed431564e357dfb4b9f5ca08f3d72e63050b2a1b864608ad
REC-05.recordFingerprint = sha256:690ca77bc084699a017685ed74cc970a5654f1833dfec5f003c0c0076ca01605
REC-06.recordFingerprint = sha256:c224a941e58adf5119e26fecca3374574c63ffabd3a8dd63978a824cd7bc1e65
REC-07.recordFingerprint = sha256:25961154029887abfda24a509a9bb4d30b9ffc07bed9b083aa75373ac8ea3f57
REC-08.recordFingerprint = sha256:92a718455d517dd8ed4b77039768493c51e59248e3f5ccc696031bee14418a70
REC-09.recordFingerprint = sha256:a505155c6004b5f37b6a184790de5e67b4888434a8297d437a551375937c8e6b
VIS-01.recordFingerprint = sha256:006cd60a4e45daa44fa89a85a8f0d50ac53f447de221cc66e17f53aa34254e71
VIS-02.recordFingerprint = sha256:97d93ac2e5982d8232dfb2fe62bee87260b6f6d0bcb6b1fd711d04e6a5bd3362
```

`suffix64Chain[i].migrator.fingerprint`（`i=0..63`）按 §0.1.9.1 第 4 步独立算出，顺序如下：

```text
c47e687575c1ac9b3f3849df3492a6e3ac00a45b0a63c171aa7d27895c1f3ace
8af0d4da4722025f4a8f9313a8b6c681b6c0b5b8ab0cddc68e958ce72cec43dd
850f4394780098546ff628618d2190c602c5af502aebbd79313998ba1f5ad596
c9e8f9ca67603da9fc118dd72cea235bc780b67f7fbf1255e36a6935fc1cf6d8
f53a72d13c9770bada7ca35cfe69ac18c4bc17c4cd42999e1941297be38732bc
7a6e477798c551a1520ad27202e7eb49022cecb888d4eccb72188216f7fc2a80
b7ff15aa6f8ddb4addf70cdb4736de6f14c3350426333bd9f5d008d71b92aad7
df2570aa56180bde2898d442baa275006260591f29cdcfbb9b1bb82274a88eed
7126b41f79bd92d068b2c9b350cc782a844b5313de5d78afe0bec1cd6d981230
b5624004cda54fcec51857f47ac750a2952ef7c88fa5da88569f2051243a9e48
0e6a09216f3666f4f89f32f18ab0fc559644230c6f0635e2fdc35740dc0a0013
162fd81d974d09445149ea670b9b99f19f29a5d7da1be8efdcc9ab4439fc2ac9
e246b9ae578278deee8bc3d797a691a48ed73fbabcdb4da174d525bd30633080
5427354db6488613f4e0309b8eb3c058edf971e3872964fb600d966b258bb5cf
e8da895e1a689dc719a04a4d3248ea04728ee67aa2c7ef3f016e1bc150bb2754
5a199727b3faf231eb664acd1ee877a5fbcf31e4c610b9c01df8b6f0ca61ca65
84294de7a5634223eb28b00b35dc8ee4f0043a11e0e70d5df06df1a42a4e45ef
fb56e3d3e6e63c2843f29bca523de8d99ed560f1cc113694590c632d10e83f35
3274ccca62d4bf5fff1119b438047fe20d0b7f6ef9227ab736655ff818e7334b
8dc04cc8bee30dc9cd5facb4a83bea86190dad7eeb6e7aa4945f08f052fd23a9
ffd48e5de40e7cd76269daf0ce24df6d854a779fe52ab9a125abb7462a3e4fc1
cfa2f4076da39e52f288beecf418cf48609256abe9d853d89a717091eefb31ec
9245dd4487a1d35295d899c1f1e51e01c5a9ea802223c7e139be219ed202891d
d0ecb8c391f191f2de68900219cc2d636e1e0b329145bda159ae05eb66eb562a
974e527d8bfbcfa9a2b704f669fd7b3b78ff652e95351649febf464dead30d88
73f149006f7412f813f4cd12609ce15ba0cf7c2c53486cafe6e3b236d5a26892
3da07c0d8e806ede852e1bffefbf1f23e7c7272a3fd67e5955fb21e31923c7ab
816a9daa4864d5a2c4ce71dd570d6090dd255daa4f40fc7936bc35b9a2c2d64a
c8d6093ed557b8873dd3e34a70102c0f390bcbd5dd587c14116e1ba2fcb6c90a
769d3c6e41e98d1f24d872c31f4c64f00ab2431cc0eb9e798f95e641642fe9d5
178c22dcb4ee6231166125ba401ff62fdf610b4eca1d7bdb97343011dda156b5
b52c412b42e70ab765fba366f51b36595ba7342f613ab6f0ad8816cf46930b32
38dee88bc8b7924d049ce0fde76a3a35d405af0bdb5e8dc34958ba91f1e0c2dc
6dc289a07933ba429fd514c9cacaee0581d82f8975391b71dc19b1b59755320f
4e350828ed549c6811045cf083007690cc4155071695bcaf68f480cb3603b67b
6b9ce6380e7f3ac54e4ab231921c363c2c40f0a148c273222ca0658d8eec9fc0
cfc75b159a1439dbc06f205b73e5145cd18cd1f6d0494122c2b6c760ce91ccd2
ab3208d651ac7b5680d419bebf042262b89e9ced17fe5dad80f9c6d468bf4d02
c2c355316b4317db1578c802a3a2513c020974c6fa404ffdb584f3830734889f
f18a70dd3c28367ada8fe131c73b213ff14b4d4fa0c77a0f32384b92e2601cf5
1c4ec2aa0dff4bd49969db990fad195d636128b63a209af769be645845421473
973a5783c853eb39c907a2aa765a3ddc53da04d753702b99c2da9dbcf2cfcb63
8976e08d97807cb0dbacd2d130ddf1e7aed189abd65ecfd26a8df3286b1d91f7
0eedaee87313e9d165eec7c2d07507658de562a4a1d91dbe0c89bf2dc61e3103
5d2f0d103ef865c97df586d9834334db647e28596827759224af42c643b9bcee
ee04321b97c44cd0aaf338d9112e47f1da4a81aadb4fffba23788df3826c7a73
a42ff4dce06b27692936d88cdaca2b7b153a6104cd4b7aa5d3a5c279ecd4faef
33745d8d0d79817c784f6831aad7d3a375d8c7f6d08f9eba33206db27ac7cd2f
726b084ffbe6ac97f5111ce5a3c870c69aa574df72b06231460ff581d5c91293
bd8fb9768563087f7d31c7166baa70b9b6bb11c93ccc874285426f4426754c29
8fb942a83908c1cbfdcf66303953a1f02dacdce5d1d16d19564d428b26d4a179
270f469a3e6f42a49d6d02b8524da9426b0ae172032b00b6e37f24c36f949302
275d7928b2e74e304442b78fb24350ba4971cf3f929785fddf83dc0b09b94ad6
96e1a5e33ff3dba1f704ce8cd982bbaa6fc4b7ac7ed0479cab4482adbf3062cb
eb8e6b59d55b6956c62d8b15a7a4b0ec4457e09fa4b9f759c579651a5fa7e3ad
41be7dca452535cfbc4ecf6a17c4fb0c7bb8059619de9963b09f34bd1c171dcb
009b9f25c7eb8a4d31404310a1f0ad9d7d443f94e308565f2513c5ea23f8c034
7d009245f489bd821193ea2b9faa6eba8ba360a618de78c19ee269857c53edb1
6db5b365b7d8deb4818ad15ef9c91956543e1532cb1884a33dbeb75b92f316bc
4ab553982095c63e554622a90398aee72d1a88a0fdba15323ce1cdca2e06e930
2ceb9f955dff333bbf681e3bd5e0dce00d120cdcd263ecfaf1d9b0b484560e82
7d4630bfb6155bf35fc012263aa2c02d9f389e725ca225fbc60a270123c4cee9
9262cf27adf8573f05d6099f96136bbf4754c0dc11edb68fe3dc39c5840b9fcb
f33287467e7a10dd19ae238de34f782627fee87e1de9bed9f405f071c2818958
```

`CMD-02.commandFingerprint` 必须 ≠ `CMD-03.commandFingerprint`。`VIS-01` / `VIS-02` 分别等于 `REC-01` / `REC-03`。writer 把这些 hex 抄进 fixture `expected`；不得另算或从 candidate 回填。

### 0.2 ACT-ITEM-27-002 Application / Admin registry boundary

本切片把 raw collection 命令编译、校验并写入 ITEM-06 Admin，再用 process-local attachment 派生 `registered|ready`。不激活 `runtime.appData`。不发明 Host command、capability、reserved kind 或 `AppDataCommitPort`。不实现 delete、record CRUD、migration fence 持久化、Operation/event、conformance factory。

Admin kind 固定 `app-data-collection`。Admin typed value `T` 必须是 Domain `CanonicalAppDataCollectionDefinitionV1`（含已签发 `definitionFingerprint`）。registration-fixed `projectState(definition)` 对合法 live definition 恒为 `"active"`；Application 不得把 Admin `active` 当成 AppData `ready`。Admin `snapshot.fingerprint` 与 Domain `definitionFingerprint` 分层：后者才是 AppData identity。`deletePolicy` 登记为 `deny_while_referenced`，但本切片不得调用 delete，也不得使用 `createNoActiveReferenceTruthAdapter`。

```ts
const APP_DATA_SCHEMA_COMPILE_LIMITS_V1 = {
  maxSchemaBytes: 262144,
  maxSchemaDepth: 64,
  maxSchemaNodes: 4096,
  maxSchemaProperties: 4096,
  maxValueBytes: 262144,
  maxDepth: 64,
  maxNodes: 4096,
  maxObjectProperties: 4096,
  maxArrayItems: 4096,
  maxStringUtf8Bytes: 262144,
  maxIssues: 16,
} as const;

type AppDataAttachmentStatusV1 = "resolved" | "missing";

interface AppDataCollectionRegisterInputV1 {
  readonly collectionId: string;
  readonly recordSchemaVersion: AppDataSchemaVersion;
  readonly migrationBaseSchemaVersion: AppDataSchemaVersion;
  readonly dataClass: AppDataClass;
  readonly metadataSchema: JsonSchema;
  readonly secureBodySchema: AppDataPresence<{ readonly schema: JsonSchema }>;
  readonly validator: AppDataExecutableProtocolV1;
  readonly migrationChain: readonly AppDataMigrationStepV1[];
  readonly limits: AppDataCollectionLimitsV1;
  readonly retention: Readonly<{ kind: "until_explicit_purge" }>;
  readonly quarantinePolicy: AppDataQuarantinePolicy;
  readonly idempotencyKey: string;
  readonly validatorCallback?: object | ((...args: never) => unknown);
  readonly migratorCallbacks?: readonly (object | ((...args: never) => unknown))[];
}

interface AppDataCollectionUpdateInputV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly expectedRevision: AppDataRevision;
  readonly replacement: Omit<AppDataCollectionRegisterInputV1, "collectionId" | "idempotencyKey">;
  readonly idempotencyKey: string;
}

interface AppDataCollectionApplicationSnapshotV1 {
  readonly snapshot: AppDataCollectionStateSnapshotV1;
  readonly adminState: "active" | "disabled";
  readonly attachment: Readonly<{
    validator: AppDataAttachmentStatusV1;
    migratorsResolved: number;
    migratorsMissing: number;
  }>;
  readonly mutationReceiptRef?: ExactRef<"admin-mutation-receipt">;
}

interface AppDataCollectionInspectionV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly definitionFingerprint: AppDataDigest;
  readonly recordSchemaVersion: AppDataSchemaVersion;
  readonly state: "registered" | "ready";
  readonly adminState: "active" | "disabled";
  readonly attachment: AppDataCollectionApplicationSnapshotV1["attachment"];
  readonly readable: boolean;
  readonly writable: boolean;
  readonly isolatedRecordCount: 0;
}

interface AppDataCollectionSummaryV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly collectionId: string;
  readonly definitionFingerprint: AppDataDigest;
  readonly dataClass: AppDataClass;
  readonly recordSchemaVersion: AppDataSchemaVersion;
  readonly adminState: "active" | "disabled";
}

type AppDataApplicationErrorCode =
  | AppDataDomainErrorCode
  | "APP_DATA_COLLECTION_NOT_FOUND"
  | "APP_DATA_ATTACHMENT_MISSING";

interface AppDataApplicationError extends Error {
  readonly code: AppDataApplicationErrorCode;
  readonly retry: "never" | "after_refresh";
  readonly recovery: "fix_input" | "refresh_ref" | "reconcile" | "migrate";
  readonly issue?: Readonly<{ code: string; path: string }>;
}

type AppDataApplicationResult<T> =
  | Readonly<{ status: "ok"; value: T }>
  | Readonly<{ status: "error"; error: AppDataApplicationError }>;

type AppDataCollectionCallbackV1 = object | ((...args: never) => unknown);

interface AppDataCollectionRegistryDepsV1 {
  readonly owner: OwnerScope;
  readonly runtimeInstanceId: string;
  readonly store: AtomicStorePort;
  readonly clock: ClockPort;
  readonly attachments: ExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>;
}

function createAppDataCollectionAdminBinding(
  input: AppDataCollectionRegistryDepsV1,
): AppDataCollectionAdminBindingV1;

function createAppDataCollectionRegistryService(
  input: AppDataCollectionRegistryDepsV1,
): AppDataCollectionRegistryServiceV1;

interface AppDataCollectionAdminBindingV1 {
  readonly kind: "app-data-collection";
  readonly storedRecordCodec: CanonicalStoreCodec<
    AdminStoredRecord<"app-data-collection", CanonicalAppDataCollectionDefinitionV1>
  >;
  readonly query: AdminQueryService<
    "app-data-collection",
    CanonicalAppDataCollectionDefinitionV1,
    AppDataCollectionFilterV1,
    AppDataCollectionSummaryV1
  >;
}

interface AppDataCollectionFilterV1 {
  readonly schemaVersion: 1;
}

interface AppDataCollectionListInputV1 {
  readonly filter: AppDataCollectionFilterV1;
  readonly limit: number;
  readonly cursor?: string;
}

interface AppDataCollectionRegistryServiceV1 {
  register(
    input: AppDataCollectionRegisterInputV1,
  ): Promise<AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1>>;
  update(
    input: AppDataCollectionUpdateInputV1,
  ): Promise<AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1>>;
  get(
    ref: ExactRef<"app-data-collection">,
  ): Promise<AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1>>;
  inspect(
    ref: ExactRef<"app-data-collection">,
  ): Promise<AppDataApplicationResult<AppDataCollectionInspectionV1>>;
  list(
    input: AppDataCollectionListInputV1,
  ): Promise<AppDataApplicationResult<StablePage<AppDataCollectionSummaryV1>>>;
  attachValidator(
    input: AttachmentInput<"app-data-collection", AppDataCollectionCallbackV1>,
  ): Promise<AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1>>;
  attachMigrator(
    input: AttachmentInput<"app-data-collection", AppDataCollectionCallbackV1>,
  ): Promise<AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1>>;
}
```

两 factory 构造闭集恰好 `owner, runtimeInstanceId, store, clock, attachments`。`owner` / `runtimeInstanceId` 只由构造注入。命令不得接受 `appId`、`ownerSubjectId`、Store/Admin handle 或 Host namespace。`get`/`inspect` 只接受 `ExactRef<"app-data-collection">`。`list.limit` 为 Admin query 的 `1..200`。Result 与 Domain 同形 `{status:"ok"|"error"}`；`error.message===error.code`。

##### 0.2.1 compileJsonSchemaV1 throw → application error

`compileJsonSchemaV1` **throw** `ContractSchemaError`：`code==="CONTRACT_INVALID"`，`issueRefs` 长度 1。Application 必须 `try/catch`，不得让 throw 逃出 service。映射：

1. 取 `issueRefs[0]`。
2. 正在编译 `metadataSchema` 时投影到 `/metadataSchema`；正在编译 `secureBodySchema.schema` 时投影到 `/secureBodySchema`。
3. `projectCompileIssuePath(target, compilerPath)`：`compilerPath===""` 或 `"/schema"` → `target`；以 `"/schema/"` 开头 → `remapIssuePath(target, compilerPath.slice("/schema".length))`（例：`/schema/format` → `/metadataSchema/<redacted>`，因 `format` 不在 §0.1.5 闭段）；其余 wrapper 路径（`/schemaDialect`、`/limits`…）→ `extraIssuePath(target)` = `target+"/<redacted>"`。
4. 返回 `{status:"error", error}`，`code="APP_DATA_COLLECTION_INVALID"`，`issue.code=issueRefs[0].code`，`issue.path=投影后路径`，`message===code`。Admin mutation=0。

命令 extra key 在 compile 前 closed-read 失败：`issue.code="FIELD_INVALID"`，`issue.path="/<redacted>"`，mutation=0。

##### 0.2.2 Admin codec / changedFieldsDigest oracle

Admin definition codec 编码对象是 §0.1.3 `definitionProjection`（**不含** `definitionFingerprint`），limits 恰好 `APP_DATA_PROJECTION_ENCODING_LIMITS_V1`。Admin `snapshot.fingerprint` 由 `canonicalizeAdminDefinition` 的 `prologue-admin-definition-v1` 成帧产生，**不是** AppData identity。

```text
kind = "app-data-collection"
registrationVersion = 1
schemaVersion = "1"
maxCanonicalBytes = 524288
snapshot.codecId = "admin-snapshot-app-data-collection"
stored-record.codecId = "admin-stored-record-app-data-collection"
tombstone.codecId = "admin-tombstone-app-data-collection"
APP_DATA_ADMIN_CHANGED_FIELDS_PREFIX_V1 = "prologue-app-data-collection-admin-changed-fields-v1\0"

canonicalBytes(T) = encodeCanonicalJsonValueV1({
  schemaVersion: 1,
  value: definitionProjection(T),
  limits: APP_DATA_PROJECTION_ENCODING_LIMITS_V1,
}).bytes

changedFieldsDigest = sha256Digest(
  UTF8(APP_DATA_ADMIN_CHANGED_FIELDS_PREFIX_V1) || canonicalBytes(T)
)
```

DEF-01 投影（与 §0.1.3 / Domain `definitionProjection` 相同；独立复算时 `SHA256(UTF8("prologue-app-data-collection-definition-v1\0")||canonicalBytes)` 必须仍等于 §0.1.9.6 `DEF-01`）。writer 只抄下列 hex，禁止从 candidate 回填：

```text
DEF-01.changedFieldsDigest = sha256:412bac3369dc16fae6f30023aa9d31cbef000580121b2aed572565350eb8bb41
```

create/update 都用该公式；成功 create DEF-01 的 `changedFieldsDigest` 必须逐字等于上列 literal。

##### 0.2.3 Test-only tombstone plant（无 production delete）

禁止调用 `createAdminDeleteService` / `createNoActiveReferenceTruthAdapter`。`NEG-GET-tombstone` 只允许测试用下列配方种植 stored-record tombstone：

1. 用 production `createAppDataCollectionAdminBinding` 的同一 `storedRecordCodec`（内含 `createAdminTombstoneCodec("app-data-collection")`）。
2. 先 `register` `collectionId="notes.tomb.v1"`（其余字段同 DEF-01 raw，`idempotencyKey="idem.plant.tomb.01"`），得到 live revision 1。
3. `previous = binding.query.get({kind:"app-data-collection", id:"notes.tomb.v1", revision:1})`。
4. `tombstone = createAdminTombstone({ previous, policy:"deny_while_referenced", guard:{ targetRef: previous.ref, guardRevision: previous.ref.revision, referenceCount: 0, referenceSetDigest: sha256:fe96a0846888552a279524745ff0baab07f6d0883c764a7ed54fc6e328beb227 }, commandFingerprint: sha256:4506f86230f643a3e8abd71806014b7feb98748b25c11053ede75ee7301e649b, mutationReceiptRef:{ kind:"admin-mutation-receipt", id:"plant.tombstone.01", revision:2 } })`。
5. `store.commit({ owner, kind:"app-data-collection", id:"notes.tomb.v1", expectedRevision:1, value: createTombstoneAdminStoredRecord(tombstone), codec: binding.storedRecordCodec, idempotencyKey:"plant.tombstone.01", inputFingerprint: computeAtomicCommitFingerprint(...) })`。
6. 随后同 owner 或跨 owner `get`/`inspect` `{kind:"app-data-collection", id:"notes.tomb.v1", revision:1}` 必须与 absent 同形 `APP_DATA_COLLECTION_NOT_FOUND`。

`referenceSetDigest` / `commandFingerprint` 分别是 `SHA256(UTF8("prologue-app-data-fx-tombstone-guard-v1\0"))` / `SHA256(UTF8("prologue-app-data-fx-tombstone-command-v1\0"))`。

##### 0.2.4 `FX-ITEM-27-008` file schema + 闭表

路径：`packages/sdk/test/item-27/fixtures/collection-registry-v1.json`。禁止 UNCOMPUTED、禁止跑 candidate 后回填。

```ts
interface AppDataRegistryFixtureFileV1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-008";
  readonly cases: readonly AppDataRegistryFixtureCaseV1[];
}

interface AppDataRegistryFixtureCaseV1 {
  readonly id: string;
  readonly op:
    | "register" | "update" | "get" | "inspect" | "list"
    | "attachValidator" | "attachMigrator" | "concurrentCreate";
  readonly given:
    | "empty" | "registered-def01" | "ready-def01"
    | "tombstone-notes-tomb" | "restart-after-ready";
  readonly input: unknown;
  readonly expected: AppDataRegistryFixtureExpectedV1;
}
```

JSON 不能表示 callback：`validatorCallback` / attach `callback` 用 `{presence:"absent"}` | `{presence:"present", kind:"opaque"}` | `{presence:"present", kind:"not_object"}`。test 映射为 omit / `Object.freeze({})` / `0`。

Harness（test only）：`OWNER`/`CLOCK0` 同 §0.1.9.2；`OWNER_OTHER.ownerSubjectId="owner.item27.fx.OTHER"`；`RUNTIME_ID="runtime.item27.fx.001"`；`createVirtualClock({schemaVersion:1, seed:sha256:d9e72dbe18191cb71cec7bbb6c5468091d1eb190245820554bd2a6f41879a40a, wallTimeMs:CLOCK0, monotonicMs:CLOCK0})`；`createAtomicStoreKernel({cursorEpoch:sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193})`。clock/store digest 分别是 `SHA256(UTF8("prologue-app-data-fx-clock-v1\0"))` / `SHA256(UTF8("prologue-app-data-fx-store-v1\0"))`。

`RAW_SCHEMA_OBJECT` 逐字抄 ITEM-05 `FX-ITEM-05-017` `valid-object-closed-reversed.input.schema`：

```json
{"type":"object","properties":{"name":{"type":"string","minLength":1,"maxLength":32},"enabled":{"type":"boolean"}},"required":["name"],"additionalProperties":false,"minProperties":1,"maxProperties":2}
```

成功 register 的 compile 结果必须 byte-equal Domain `SCHEMA_OBJECT`（该 FX-017 case 的 **input 整对象**）。expected 只抄下列已接受 literal，禁止重算：

```text
schemaFingerprint = sha256:316083f1e58ceab2b9e5e6e6880ec62ac589038858ae1578de9d0e325175d36e
schemaCanonicalJson = {"additionalProperties":false,"maxProperties":2,"minProperties":1,"properties":{"enabled":{"type":"boolean"},"name":{"maxLength":32,"minLength":1,"type":"string"}},"required":["name"],"type":"object"}
metrics.canonicalBytes = 200
metrics.maxDepth = 2
metrics.nodeCount = 3
metrics.propertyDeclarationCount = 2
metrics.maxRefHops = 0
definitionFingerprint = sha256:37d2242ad35dc36486b84bb9917712ac967d910d1a08d32a1ac81b86a0e7a79f
VALIDATOR.fingerprint = sha256:08b9377c87d4a685f32be2467b259b5734fef3860cf1825b4ef0a56c3cc36adb
MIG_1_2.fingerprint = sha256:1143a76bb16b8cae59ce334eeb62c1e416fea7acb303fc9e3ca0eb779d695a03
MIG_2_3.fingerprint = sha256:fb85d982e77330fef4f58f7c357b342768152fbaac5a780397ef5b20238bc0f5
```

`REG_DEF01` = register 输入：`collectionId="notes.v1"`，`recordSchemaVersion=1`，`migrationBaseSchemaVersion=1`，`dataClass="metadata"`，`metadataSchema=RAW_SCHEMA_OBJECT`，`secureBodySchema={presence:"absent"}`，`validator=VALIDATOR`，`migrationChain=[]`，`limits=LIMITS_DEFAULT`，`retention={kind:"until_explicit_purge"}`，`quarantinePolicy="allow_healthy_records"`。`REF1={kind:"app-data-collection",id:"notes.v1",revision:1}`。

`NOT_FOUND` expected 闭集：`{status:"error", code:"APP_DATA_COLLECTION_NOT_FOUND", message:"APP_DATA_COLLECTION_NOT_FOUND"}`。absent / 跨 owner / tombstone 三行 expected 必须 byte-equal，不得多字段区分来源。

| id | op | given | input | expected |
|---|---|---|---|---|
| `REG-01-def01-attach-ready` | register | empty | `REG_DEF01` + `idempotencyKey="idem.reg.01"` + `validatorCallback={presence:"present",kind:"opaque"}` | ok；`state="ready"`；`definitionFingerprint`=§0.1.9.6 `DEF-01`；compiled metadata 三元组 + `canonicalBytes=200`；`changedFieldsDigest`=§0.2.2；`readable=writable=true`；`adminMutationCount=1` |
| `REG-02-def01-no-callback` | register | empty | `REG_DEF01` + `idem.reg.02`；callback absent | ok；`state="registered"`；同一 `definitionFingerprint`；`readable=writable=false` |
| `GET-01-ready` | get | ready-def01 | `REF1` | ok；`ready`；同一 fingerprint |
| `INS-01-registered` | inspect | registered-def01 | `REF1` | ok；`registered`；`readable=writable=false`；`isolatedRecordCount=0` |
| `ATT-01-reattach-ready` | attachValidator | registered-def01 | `AttachmentInput`：descriptor=`{ref:REF1, key/version/fingerprint=VALIDATOR}` + opaque callback | ok；`ready` |
| `LST-01-one-page` | list | ready-def01 | `{filter:{schemaVersion:1}, limit:50}` | ok；一页一条；summary.`definitionFingerprint`=DEF-01；不 resolve attachment |
| `NEG-REG-extra-key` | register | empty | `REG_DEF01` + own key `note:true` | error `APP_DATA_COLLECTION_INVALID`；`issue.path="/<redacted>"`；`adminMutationCount=0` |
| `NEG-REG-compile-keyword` | register | empty | `REG_DEF01` 但 raw schema 多 `format:"email"` | error `APP_DATA_COLLECTION_INVALID`；`issue.code="SCHEMA_UNSUPPORTED_KEYWORD"`；`issue.path="/metadataSchema/<redacted>"`；`adminMutationCount=0` |
| `NEG-GET-absent` | get | empty | `{kind:"app-data-collection",id:"notes.missing.v1",revision:1}` | `NOT_FOUND` |
| `NEG-GET-cross-owner` | get | ready-def01 + service(`OWNER_OTHER`) | `REF1` | `NOT_FOUND`（与上一行同形） |
| `NEG-GET-tombstone` | get | tombstone-notes-tomb | `{kind:"app-data-collection",id:"notes.tomb.v1",revision:1}` | `NOT_FOUND`（与上一行同形） |
| `NEG-ATT-key-drift` | attachValidator | registered-def01 | descriptor.key=`appdata.validator.OTHER` | `APP_DATA_ATTACHMENT_MISSING` |
| `NEG-ATT-version-drift` | attachValidator | registered-def01 | descriptor.version=`9.9.9` | `APP_DATA_ATTACHMENT_MISSING` |
| `NEG-ATT-fingerprint-drift` | attachValidator | registered-def01 | fingerprint 末位改 `8` | `APP_DATA_ATTACHMENT_MISSING` |
| `NEG-ATT-ref-drift` | attachValidator | registered-def01 | descriptor.ref.id=`notes.other.v1` | `APP_DATA_ATTACHMENT_MISSING` |
| `NEG-UPD-same-fp` | update | registered-def01 | `ref=REF1`；`expectedRevision=1`；replacement=DEF-01 raw（无 collectionId）；`idempotencyKey="idem.upd.same"` | `APP_DATA_COLLECTION_INVALID`；`adminMutationCount=0` |
| `NEG-UPD-schema-version` | update | registered-def01 | replacement=`REG_DEF01` 但 `recordSchemaVersion=3` 且 `migrationChain=[{from:1,to:2,migrator:MIG_1_2},{from:2,to:3,migrator:MIG_2_3}]`；`idem.upd.mig` | `APP_DATA_MIGRATION_REQUIRED`；`adminMutationCount=0` |
| `REC-01-attach-fail-keep` | register | empty | `REG_DEF01` + `idem.reg.keep` + `validatorCallback={presence:"present",kind:"not_object"}` | ok；`registered`；Admin 行保留；`adminMutationCount=1`；definition 未被回写 |
| `REC-02-restart` | inspect | restart-after-ready | `REF1` | ok；`registered`（新 attachment 槽为空） |
| `REC-03-same-key-replay` | register | registered-def01 | 与 `REG-02` 同一 `idem.reg.02` | ok；原 receipt；`revision=1`；不新增 revision |
| `CON-01-duplicate-create` | concurrentCreate | empty | 两个 `REG_DEF01`；`idem.reg.a` / `idem.reg.b` | 恰好一个 live `revision=1`；败者 `APP_DATA_COLLECTION_INVALID` |

派生（不另写 collection-state AtomicStore row）：

1. raw schema → `try compileJsonSchemaV1({ schemaDialect:"prologue-json-schema-2020-12@1", schema, limits: APP_DATA_SCHEMA_COMPILE_LIMITS_V1 })`（§0.2.1）→ Domain `validateCanonicalAppDataCollectionDefinitionV1`。compile/Domain 失败均为 `APP_DATA_COLLECTION_INVALID`，零 Admin mutation。
2. Admin live + validator resolved + `migratorsMissing===0` → `createRegistered…` 后 `compatibility_ready` → `ready`；`readable=writable=true`。
3. Admin live 但任一 attachment missing/mismatch → 停在 `registered`；可 inspect；`readable=writable=false`；不得当 ready 交给后继 CRUD。
4. Admin 缺席 / same-owner tombstone / 跨 owner → `APP_DATA_COLLECTION_NOT_FOUND`，安全形态相同。
5. update `replacement.recordSchemaVersion !== current` → `APP_DATA_MIGRATION_REQUIRED`，零 mutation。
6. update 同 `definitionFingerprint` 且非 same-key replay → `APP_DATA_COLLECTION_INVALID`，零 mutation。
7. `collectionId` / owner 漂移 → `APP_DATA_COLLECTION_INVALID`。
8. list filter 闭集 `{ schemaVersion: 1 }`；只消费 Admin 一个 raw page + Host cursor；不 resolve attachment。
9. attach* 的 descriptor.`key/version/fingerprint` 必须等于 persisted protocol；`descriptor.ref` 必须等于 current collection exact ref。register/update 的 `migratorCallbacks[i]` 只绑定 `migrationChain[i]`。callback 不持久化、本切片不调用。
10. Domain `clockMs` 取 Admin snapshot 的 `createdAtMs`（createRegistered）或 `updatedAtMs`（compatibility_ready）。

Admin 错误映射：`ADMIN_INPUT_INVALID`/`RESOURCE_ALREADY_EXISTS`/`CONTRACT_MISMATCH` → `APP_DATA_COLLECTION_INVALID`；`RESOURCE_NOT_FOUND`/`RESOURCE_TOMBSTONED` → `APP_DATA_COLLECTION_NOT_FOUND`；`REVISION_CONFLICT` → `APP_DATA_REVISION_CONFLICT`；`IDEMPOTENCY_CONFLICT` 保持；`ATTACHMENT_MISSING`/`ATTACHMENT_MISMATCH`/`ATTACHMENT_DUPLICATE` → `APP_DATA_ATTACHMENT_MISSING`。Store/Clock Runtime 错误保持原 owner/code。`message===code`；不回显 owner、schema/body、绝对路径、callback 或 Admin/Host raw cause。

#### 0.2.5 ACT-ITEM-27-002-B Admin delete + Memory reference truth

本小节冻结 collection Admin tombstone。关系事实是同一 AtomicStore 的 `app-data-record` header。禁止 `createNoActiveReferenceTruthAdapter`。禁止写 Host/Rust。Memory 不得称为 27-008。

##### 0.2.5.0 选定

| 选择 | 裁决 |
|---|---|
| no-active factory | **禁止** |
| Host/Rust reference txn | **out of scope**（27-008） |
| 关系集合 | 该 collectionId 的 `app-data-record` **header**（live / 003 tombstone / quarantined）。007-C `value=null` 后不计 |
| kernel factory 五字段 | **保持**。Memory truth 由同一 `store` 内建 |

##### 0.2.5.1 Surface

```ts
interface AppDataCollectionPurgeInputV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly expectedRevision: AppDataRevision;
  readonly idempotencyKey: string;
}

interface AppDataCollectionPurgeReceiptV1 {
  readonly schemaVersion: 1;
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly previousRevision: AppDataRevision;
}

function createMemoryAppDataCollectionReferenceTruth(input: {
  readonly owner: OwnerScope;
  readonly store: AtomicStorePort;
}): AdminReferenceTruthAdapter<"app-data-collection", CanonicalAppDataCollectionDefinitionV1>;
```

`AppDataCollectionRegistryServiceV1` 追加 `purgeCollection`。

##### 0.2.5.2 控制顺序

1. closed-read。闭集 `collectionRef,expectedRevision,idempotencyKey`。extra → `APP_DATA_COLLECTION_INVALID`。
2. `get`：ready 则核对 revision。`registered` → `APP_DATA_ATTACHMENT_MISSING`。`NOT_FOUND` **不立刻返回**（same-key replay 必须还能打到 Admin ledger）。
3. live 时 `expectedRevision` 必须等于 current collection revision。
4. `AdminDeleteService.delete({ ref, expectedRevision, idempotencyKey })`，policy=`deny_while_referenced`。缺席且 ledger 未命中 → `NOT_FOUND`。
5. Memory `inspect`：按 003/007 同一 query fingerprint **翻页** `store.list`，计 `collectionRef.id` 相同的 header 数。count>0 → Admin `RESOURCE_IN_USE` → `APP_DATA_COLLECTION_INCOMPATIBLE`；Admin 行不变。
6. `commitTombstone` 再 list 一次；仍 >0 → `references_present` → 同上 INCOMPATIBLE。否则 `store.commit` Admin tombstone。
7. 成功 receipt 只含 `schemaVersion,collectionRef,previousRevision`。随后 `get`=`APP_DATA_COLLECTION_NOT_FOUND`。

##### 0.2.5.3 `FX-ITEM-27-019`

路径：`packages/sdk/test/item-27/fixtures/collection-purge-v1.json`。禁止 UNCOMPUTED / 发明 hex。

| id | given | expected |
|---|---|---|
| `CAS-01-empty` | ready-def01 无 record | ok；随后 get `NOT_FOUND` |
| `CAS-02-deny-live` | ready-def01 + live rec.01 | `APP_DATA_COLLECTION_INCOMPATIBLE`；get 仍 ok |
| `CAS-03-after-headers` | live 后 007-C purgeHeaders | ok；get `NOT_FOUND` |
| `CAS-04-replay` | CAS-01 同 key | 原 receipt |
| `NEG-01-extra-key` | extra | `APP_DATA_COLLECTION_INVALID` |
| `NEG-02-absent` | 缺 collection | `APP_DATA_COLLECTION_NOT_FOUND` |
| `NEG-03-revision` | expectedRevision 错 | `APP_DATA_REVISION_CONFLICT`；行仍在 |

#### 0.2.6 ACT-ITEM-27-002-C collection schema +1 bump

本小节修正 §0.2.3 派生第 5 条：允许 **恰好 +1** 的 `recordSchemaVersion` update。不激活 `runtime.appData`。不持久化 Domain `migration_*`。不改 FX-008 二十一列。v1→v2→v3 一次到位仍禁止。

##### 选定

| 选择 | 裁决 |
|---|---|
| `next === current + 1` | **允许**。走既有 Admin `update` |
| gap ≠ 1（含降档、v1→v3） | **仍** `APP_DATA_MIGRATION_REQUIRED`，零 mutation。`NEG-UPD-schema-version` 不变 |
| Domain `migration_required` 落盘 | **禁止** |
| `dataClass` 漂移 | `APP_DATA_COLLECTION_INCOMPATIBLE`，零 mutation |
| `migrationBaseSchemaVersion > current` | `APP_DATA_COLLECTION_INCOMPATIBLE`，零 mutation |
| 扫描 / 调用 migrator | **禁止**（仍归 006 / 006-E） |
| 改 FX-008 | **禁止** |
| Operation / 008 / 009 public | **禁止** |

##### 控制顺序（`update`，相对 002 第一刀）

1. 既有 closed-read / compile / Domain validate / `collectionId` 闸不变。
2. `next.recordSchemaVersion !== current` 时：
   - `next !== current + 1` → `APP_DATA_MIGRATION_REQUIRED`，零 mutation。
   - `next.migrationBaseSchemaVersion > current` → `APP_DATA_COLLECTION_INCOMPATIBLE`，零 mutation。
   - `next.dataClass !== current.dataClass` → `APP_DATA_COLLECTION_INCOMPATIBLE`，零 mutation。
   - 否则继续既有 Admin `update`（同 fingerprint 非 replay 仍拒绝）。
3. commit 后 `attachOptionalCallbacks` + `deriveSnapshot` 规则不变：新 chain 步未 attach → `registered`。
4. 不调用 003/006/006-E。旧 live record 仍按 003 get 可读。006 scan **必须使用 bump 后的 live collection ref**；它们计为 `older`。006-E 仍按 record 内嵌 `collectionRef.revision` 精确 get，stale revision → `NOT_FOUND`（后继刀再解 live-by-id）。

##### `FX-ITEM-27-022`

路径：`packages/sdk/test/item-27/fixtures/collection-schema-bump-v1.json`。`fixtureId==="FX-ITEM-27-022"`。root 恰好 `schemaVersion,fixtureId,cases`。禁止改 `collection-registry-v1.json`。禁止 UNCOMPUTED。

`ready-def01` 同 002。v2 replacement：`recordSchemaVersion=2`，`migrationBaseSchemaVersion=1`，一步 `MIG_1_2`，目标 metadata schema 在 v1 `RAW_SCHEMA_OBJECT` 上追加 required boolean `migrated` const `true`（`maxProperties=3`）。成功路径带 function `migratorCallbacks`：浅拷贝 metadata 后设 `migrated=true`。

| id | op | given | expected |
|---|---|---|---|
| `CAS-01-bump-v1-to-v2` | update | ready-def01 | ok；`state=ready`；`recordSchemaVersion=2`；`revision=2` |
| `CAS-02-old-record-readable` | update | ready-def01 + live v1 | bump 后 003 get 仍 live schema=1；用 **新** collection ref scan `olderCount=1` |
| `CAS-03-second-plus-one` | update | ready-def01-bumped | 再 +1 到 v3；ok；`recordSchemaVersion=3`；`revision=3` |
| `NEG-01-gap-v1-to-v3` | update | ready-def01 | `APP_DATA_MIGRATION_REQUIRED`；`adminMutationCount=0`；仍 schema=1 |
| `NEG-02-downward` | update | ready-v2 | 降到 v1 → `APP_DATA_MIGRATION_REQUIRED`；零 mutation |
| `NEG-03-extra-key` | update | ready-def01 | extra → `APP_DATA_COLLECTION_INVALID`；`issue.path="/<redacted>"` |

### 0.3 ACT-ITEM-27-003 record CAS application（persist / factory / codec 已冻结）

本小节冻结 record 落盘权威、event 非目标、内部 factory、Store codec/preimage、list 窗口、错误映射与 `FX-ITEM-27-009`。`BLOCK-27-003-02`～`05` 已关。本切片只做 `dataClass="metadata"` 且 `secureBody.presence="absent"` / update `secureAction={kind:"preserve"}`。不激活 `runtime.appData`。

#### 0.3.1 Record persist is a generic AtomicStore consumer

AppData record 的唯一 durable 路径是已接受的 ITEM-02 `AtomicStorePort`（`get` / `list` / `commit`）。这是普通 consumer kind，与 ACT-002 经 Admin 消费 `app-data-collection` 同一 Port。

| 不得发明 | 理由 |
|---|---|
| 新 Host command / capability | ITEM-02 没有 AppData Host command；generic Port 已足够 |
| reserved-kind fence | ITEM-02 reserved kinds 是 `permission-snapshot` 与 `result-resource-*`。generic commit/list 对它们 fail closed。`app-data-record` 不是 reserved kind |
| `AppDataCommitPort` | `CTR-ITEM-27-005` / ACT-008。003 不得发明，也不得等待 008 |

kind 字面量固定 `app-data-record`，与 `ExactRef<"app-data-record">` 对齐。`owner` 只来自构造注入的 `OwnerScope`。`id` 是 record ExactRef id。`expectedRevision` 走既有 CAS。`value` 是 Domain `AppDataRecordEnvelopeV1`（`live` | `tombstone` | `quarantined`）。

Domain tombstone envelope 必须存成 AtomicStore **live** value（`value.state="tombstone"`）。禁止 `commit({ value: null })`：那会变成 AtomicStore 物理 tombstone，丢掉 `lastLiveRef` / `lastLiveFingerprint`。普通 get/list 仍先走 `inspectAppDataRecordVisibilityV1`。

`list` 只消费 Host 一个 raw page + cursor，与 002 / `CTR-ITEM-02-003` 相同；禁止 Application 循环跨页填满。Host 不解析 Domain predicate：window 是该 owner+kind 的全部 live AtomicStore 行；typed filter 只投影这一页。

测试只允许 `createAtomicStoreKernel` + `createVirtualClock`。不得新增 Host command、第二 Store、或把 Memory 成功称为 Host 加密 / 跨进程 durability。ITEM-06 Admin 不保存 AppData records。

#### 0.3.2 003 不创建 Operation、不 append event

ACT-003 与 ACT-002 相同：不构造 ITEM-04 Operation，不 append event。accepted Operation 需要 `sessionRef`；AppData CRUD 没有 Session。Event payload registry `1` 没有 AppData kind。本切片不要求 ITEM-04 接受 session-less `app_data` payload，也不改 ITEM-04。

`CTR-ITEM-27-008` 仍是后继 mutation/migration/import/export/purge 的目标句，不由 003 实现或消费。

#### 0.3.3 Factory / surface

```ts
type AppDataRecordApplicationErrorCode =
  | AppDataApplicationErrorCode
  | "APP_DATA_RECORD_NOT_FOUND"
  | "APP_DATA_CURSOR_INVALID";

interface AppDataCompatibilityFencePortV1 {
  assertWritable(
    collectionRef: ExactRef<"app-data-collection">,
  ): Promise<AppDataApplicationResult<true>>;
}

interface AppDataRecordServiceDepsV1 {
  readonly owner: OwnerScope;
  readonly runtimeInstanceId: string;
  readonly store: AtomicStorePort;
  readonly clock: ClockPort;
  readonly collections: Pick<AppDataCollectionRegistryServiceV1, "get" | "getLive" | "inspect">;
  readonly fence?: AppDataCompatibilityFencePortV1;
}

interface AppDataRecordCreateInputV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly recordId: string;
  readonly metadata: unknown;
  readonly idempotencyKey: string;
}

interface AppDataRecordUpdateInputV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
  readonly metadata: unknown;
  readonly idempotencyKey: string;
}

interface AppDataRecordDeleteInputV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
  readonly idempotencyKey: string;
}

interface AppDataRecordFilterV1 {
  readonly schemaVersion: 1;
  readonly collectionRef: ExactRef<"app-data-collection">;
}

interface AppDataRecordListInputV1 {
  readonly filter: AppDataRecordFilterV1;
  readonly limit: number;
  readonly cursor?: string;
}

interface AppDataRecordMutationReceiptV1 {
  readonly envelope: AppDataRecordEnvelopeV1;
  readonly commandFingerprint: AppDataDigest;
}

function createAppDataRecordEnvelopeCodecV1(): CanonicalStoreCodec<AppDataRecordEnvelopeV1>;
function computeAppDataRecordQueryFingerprintV1(
  filter: AppDataRecordFilterV1,
): AppDataDigest;
function createAppDataRecordService(
  input: AppDataRecordServiceDepsV1,
): AppDataRecordServiceV1;

`fence` 由 ACT-006-B 追加，可选。缺省时 create/update/delete 行为与 003 accepted 测试逐字相同。注入后只在写路径调用 `assertWritable`。

interface AppDataRecordServiceV1 {
  create(
    input: AppDataRecordCreateInputV1,
  ): Promise<AppDataApplicationResult<AppDataRecordMutationReceiptV1>>;
  update(
    input: AppDataRecordUpdateInputV1,
  ): Promise<AppDataApplicationResult<AppDataRecordMutationReceiptV1>>;
  delete(
    input: AppDataRecordDeleteInputV1,
  ): Promise<AppDataApplicationResult<AppDataRecordMutationReceiptV1>>;
  get(
    ref: ExactRef<"app-data-record">,
  ): Promise<AppDataApplicationResult<AppDataRecordEnvelopeV1>>;
  list(
    input: AppDataRecordListInputV1,
  ): Promise<AppDataApplicationResult<StablePage<AppDataRecordEnvelopeV1>>>;
}
```

构造闭集恰好 `owner, runtimeInstanceId, store, clock, collections`。`owner` / `runtimeInstanceId` 只由构造注入。命令不得接受 `appId`、`ownerSubjectId`、Store handle、Host namespace、`secureBody` 或 `secureAction`。create 不接受 `expectedRevision`（Domain 固定 `0`）。get 只接受 `ExactRef<"app-data-record">`。Result 与 Domain 同形 `{status:"ok"|"error"}`；`error.message===error.code`。不进入 `@prologue/sdk` / `@prologue/sdk/app-data`。不调用 collection validator callback。

控制顺序：

1. 先 closed-read。额外 / symbol / inherited / accessor → `APP_DATA_RECORD_INVALID`，`issue.path="/<redacted>"`，Store mutation=0。
2. `collections.get(collectionRef)`（create/list 用输入 ref；update/delete 用 current envelope 的 `collectionRef`）。缺席 / 跨 owner / tombstone → `APP_DATA_COLLECTION_NOT_FOUND`。`state==="registered"` → `APP_DATA_ATTACHMENT_MISSING`。只有 `state==="ready"` 继续。`dataClass!=="metadata"` → `APP_DATA_RECORD_INVALID`，`issue.path="/collectionRef"`。
3. create/update 的 metadata 先走 `validateJsonValueAgainstCompiledSchemaV1({ value, schema: definition.metadataSchema, limits: APP_DATA_SCHEMA_COMPILE_LIMITS_V1 })`。`status==="invalid"` → `APP_DATA_RECORD_INVALID`，`issue.code=receipt.issues[0].code`，`issue.path=remapIssuePath("/metadata", issues[0].path)`。throw `CONTRACT_MISMATCH` → `APP_DATA_COLLECTION_INVALID`，`issue.code=issueRefs[0].code`，`issue.path=remapIssuePath("/metadataSchema", issueRefs[0].path==="" ? "" : issueRefs[0].path)`。不得调用 `validateJsonValueV1` / `compileContractDefinitionV1` / Domain keyword。valid 臂的 `value` 才进入 Domain command `metadata`。
4. Domain `clockMs = clock.now().wallTimeMs`。create 的 Domain command 等同 §0.1.9.5 `CMD_CREATE` 形（`secureBody={presence:"absent"}`）。update 等同 `CMD_UPDATE_*` 形且 `secureAction={kind:"preserve"}`。delete 等同 `CMD_DELETE` 形。
5. 先 `store.get({owner, kind:"app-data-record", id, codec})`。create：current present（含 Domain tombstone）→ 交给 Domain，得到 `APP_DATA_RECORD_INVALID`。get/update/delete：Store `null` → `APP_DATA_RECORD_NOT_FOUND`。decode 后 `validateAppDataRecordEnvelopeV1` 已在 codec 内完成。
6. get/list/update/delete 先 `inspectAppDataRecordVisibilityV1`。quarantined：get → `APP_DATA_RECORD_QUARANTINED`；list → **从本页投影中丢弃**，不失败整页、不回显 envelope。tombstone：get 返回 envelope；list 保留。get 的 `ref.revision` 必须等于 current envelope revision，否则 `APP_DATA_REVISION_CONFLICT`。跨 owner 与缺席同形 `APP_DATA_RECORD_NOT_FOUND`。
7. CAS：create `expectedRevision=0`；update/delete 等于当前 live Store/Domain revision。`computeAtomicCommitFingerprint` 作为 `inputFingerprint`；`idempotencyKey` 来自命令。same-key + 同 fingerprint → 原 receipt；same-key 异 value → `IDEMPOTENCY_CONFLICT`。并发同 id create 只有一个 live revision 1；败者 `APP_DATA_REVISION_CONFLICT`。
8. Domain tombstone 必须 `commit` 为 live value。禁止 `commit(null)`。commit 前失败：Store mutation=0。不创建 Operation，不 append event。

#### 0.3.4 Store codec / preimage

文件：`packages/sdk/src/app-data/application/record-store-codec.ts`。

```text
kind = "app-data-record"
codecId = "app-data-record-envelope-v1"
codecVersion = 1
APP_DATA_RECORD_QUERY_PREFIX_V1 = "prologue-app-data-record-query-v1\0"
```

`storedEnvelopeJson` 是 Domain envelope **本身**（含 `ref` / `owner` / `recordFingerprint` 等真实字段），**不是** §0.1.3 的 binding `envelopeProjection`。live 另含 `metadata` + `secureBody`；tombstone 另含 `lastLiveRef` + `lastLiveFingerprint`；quarantined 另含 `sourceValueDigest` + `issues` + `lastValidLive`。

```text
encode(envelope) = encodeCanonicalJsonValueV1({
  schemaVersion: 1,
  value: storedEnvelopeJson(envelope),
  limits: APP_DATA_PROJECTION_ENCODING_LIMITS_V1,
}).bytes

decode(bytes) = JSON.parse(UTF8(bytes))
  → validateAppDataRecordEnvelopeV1
  → ok envelope，否则 throw
```

encode/decode 失败由 AtomicStore 映射为 `RUNTIME_OPTIONS_INVALID` / `STORAGE_CORRUPT`。`valueDigest` 是 Store bytes digest，**不是** `recordFingerprint`。不得把 Store `valueDigest` 抄进 fixture expected。

```text
computeAppDataRecordQueryFingerprintV1(filter) = sha256Digest(
  UTF8(APP_DATA_RECORD_QUERY_PREFIX_V1)
  || encodeCanonicalJsonValueV1({
       schemaVersion: 1,
       value: { schemaVersion: 1, collectionId: filter.collectionRef.id },
       limits: APP_DATA_PROJECTION_ENCODING_LIMITS_V1,
     }).bytes
)
```

`queryFingerprint` 只绑定 `collectionId`；`collectionRef.revision` 仅用于 `collections.get`。禁止在 Contract / fixture 发明该 digest 的 hex。

#### 0.3.5 List window

`list.limit` 为整数 `1..min(200, collection.definition.limits.maxPageSize)`。非法 limit → `APP_DATA_RECORD_INVALID`，`issue.path="/limit"`。可选 `cursor` 原样交给 Host。

Host 返回 owner+kind 的一个 raw page（`CTR-ITEM-02-003`：id 升序，同 id 再 revision 升序）。Application 只投影 `envelope.collectionRef.id === filter.collectionRef.id` 且 visibility ∈ `{live,tombstone}` 的项；保持 Host 行序，不重排、不跨页填满。稀疏页（含 0 条）合法；只有 Host `nextCursor` 缺省才表示 raw window 结束。`snapshotDigest` / `nextCursor` 透传 Host。

#### 0.3.6 Error mapping

`application/errors.ts` **只允许追加** `APP_DATA_RECORD_NOT_FOUND`、`APP_DATA_CURSOR_INVALID` 及其 `ERROR_POLICY`（`retry:"never"`, `recovery:"fix_input"`）。不得改 002 已有码。

| 来源 | 映射 |
|---|---|
| Domain 错误 | `applicationErrorFromDomain` |
| instance `invalid` | `APP_DATA_RECORD_INVALID` |
| instance throw `CONTRACT_MISMATCH` | `APP_DATA_COLLECTION_INVALID` |
| Store `null` get / 跨 owner | `APP_DATA_RECORD_NOT_FOUND` |
| Store `REVISION_CONFLICT` | `APP_DATA_REVISION_CONFLICT` |
| Store `CURSOR_INVALID` 或 cursor 形非法 | `APP_DATA_CURSOR_INVALID` |
| Store `IDEMPOTENCY_CONFLICT` | 保持 |
| Store/Clock `STORAGE_*` / `CLOCK_UNSAFE` / `HOST_RESPONSE_INVALID` / `LEASE_LOST` | 保持 Runtime owner/code |
| collection registered | `APP_DATA_ATTACHMENT_MISSING` |
| collection 缺席 / tombstone / 跨 owner | `APP_DATA_COLLECTION_NOT_FOUND` |

`message===code`。不回显 owner、metadata/body、绝对路径、schema 值、callback 或 Store/Host raw cause。absent / 跨 owner get 的 expected 必须 byte-equal。

#### 0.3.7 `FX-ITEM-27-009` file schema + 闭表

路径：`packages/sdk/test/item-27/fixtures/record-cas-v1.json`。禁止 UNCOMPUTED。成功 fingerprint **只抄**下列 §0.1.9.6 literal；禁止抄 `CMD-04`、禁止发明 `queryFingerprint` / `valueDigest` hex、禁止从 candidate 回填。

```text
CMD-01.commandFingerprint = sha256:d795cf19c71061428ed21e525f5f7f00f3d471840219d70f37fe279a6b507056
CMD-02.commandFingerprint = sha256:7e039d5a3518b4baa091a1d4f1e291036854166b79bea15728085545194d4d12
REC-01.recordFingerprint = sha256:006cd60a4e45daa44fa89a85a8f0d50ac53f447de221cc66e17f53aa34254e71
REC-02.recordFingerprint = sha256:78bda7ee288357b8c28a01966bc0f78727cc34e1235de9ef4ae642f2dabc5d41
REC-03.recordFingerprint = sha256:97d93ac2e5982d8232dfb2fe62bee87260b6f6d0bcb6b1fd711d04e6a5bd3362
```

```ts
interface AppDataRecordFixtureFileV1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-009";
  readonly cases: readonly AppDataRecordFixtureCaseV1[];
}

interface AppDataRecordFixtureCaseV1 {
  readonly id: string;
  readonly op: "create" | "get" | "list" | "update" | "delete" | "concurrentCreate";
  readonly given:
    | "empty"
    | "registered-def01"
    | "ready-def01"
    | "ready-def01-live1"
    | "ready-def01-tomb2"
    | "ready-def01-quar2";
  readonly input: unknown;
  readonly expected: AppDataRecordFixtureExpectedV1;
}
```

Harness（test only）：`OWNER` / `OWNER_OTHER` / `CLOCK2` / `CLOCK3` / `REC_ID` / `META` / `META_B` 同 §0.1.9.2；`RUNTIME_ID`、`createVirtualClock` seed、`createAtomicStoreKernel` `cursorEpoch` 同 §0.2.4。同一 kernel 先跑 002 production registry 种 collection，再构造 `createAppDataRecordService`。`ready-def01` = `REG-01` 配方。`ready-def01-live1` = 其后 `clock.restart({wallTimeMs:CLOCK2, monotonicMs:CLOCK2})` + `CREATE_01`。`ready-def01-tomb2` = live1 后 `clock.restart` 到 `CLOCK3` + `DELETE_01`。`ready-def01-quar2` = live1 后用 **production codec** 提交 Domain `CMD_QUARANTINE` next（test-only plant；无 production quarantine API）；不得断言 `REC-04` hex。update/delete 在 live1 上于 `CLOCK3` 执行。

`CREATE_01` = `{collectionRef:REF1, recordId:REC_ID, metadata:META, idempotencyKey:"idem.create.01"}`。`UPDATE_A` = `{recordRef:recordRef(1), expectedRevision:1, metadata:META_B, idempotencyKey:"idem.update.a"}`。`DELETE_01` = `{recordRef:recordRef(1), expectedRevision:1, idempotencyKey:"idem.delete.01"}`。`LIST_01` = `{filter:{schemaVersion:1, collectionRef:REF1}, limit:50}`。`REF1` / `recordRef` 同 §0.1.9.2 / §0.2.4。

`RECORD_NOT_FOUND` expected 闭集：`{status:"error", code:"APP_DATA_RECORD_NOT_FOUND", message:"APP_DATA_RECORD_NOT_FOUND"}`。

| id | op | given | input | expected |
|---|---|---|---|---|
| `CAS-01-create-metadata` | create | ready-def01 | `CREATE_01` @ `CLOCK2` | ok；`live` / `1`；`commandFingerprint`=CMD-01；`recordFingerprint`=REC-01；`storeMutationCount=1` |
| `CAS-02-get-live` | get | ready-def01-live1 | `recordRef(1)` | ok；`live`；REC-01 |
| `CAS-03-list-one-page` | list | ready-def01-live1 | `LIST_01` | ok；一页一条 live；REC-01 |
| `CAS-04-update-a` | update | ready-def01-live1 | `UPDATE_A` @ `CLOCK3` | ok；`live` / `2`；CMD-02；REC-02 |
| `CAS-05-delete-tombstone` | delete | ready-def01-live1 | `DELETE_01` @ `CLOCK3` | ok；`tombstone` / `2`；REC-03；**不**抄 CMD-04 |
| `CAS-06-get-tombstone` | get | ready-def01-tomb2 | `recordRef(2)` | ok；`tombstone`；REC-03 |
| `CAS-07-list-tombstone` | list | ready-def01-tomb2 | `LIST_01` | ok；一页一条 tombstone；REC-03 |
| `NEG-01-extra-key` | create | ready-def01 | `CREATE_01` + own key `note:true` | `APP_DATA_RECORD_INVALID`；`issue.path="/<redacted>"`；`storeMutationCount=0` |
| `NEG-02-metadata-invalid` | create | ready-def01 | `CREATE_01` 但 `metadata={enabled:true,name:""}` | `APP_DATA_RECORD_INVALID`；`issue.path="/metadata/<redacted>"`；mutation=0 |
| `NEG-03-collection-registered` | create | registered-def01 | `CREATE_01` | `APP_DATA_ATTACHMENT_MISSING`；mutation=0 |
| `NEG-04-collection-absent` | create | empty | `CREATE_01` | `APP_DATA_COLLECTION_NOT_FOUND`；mutation=0 |
| `NEG-05-get-absent` | get | ready-def01 | `{kind:"app-data-record",id:"rec.missing.01",revision:1}` | `RECORD_NOT_FOUND` |
| `NEG-06-get-cross-owner` | get | ready-def01-live1 + service(`OWNER_OTHER`) | `recordRef(1)` | `RECORD_NOT_FOUND`（与上一行同形） |
| `NEG-07-get-quarantined` | get | ready-def01-quar2 | current quarantined exact ref | `APP_DATA_RECORD_QUARANTINED` |
| `NEG-08-revision-conflict` | update | ready-def01-live1 | `UPDATE_A` 但 `expectedRevision=2` 且 `recordRef.revision=2` | `APP_DATA_REVISION_CONFLICT`；mutation=0 |
| `NEG-09-cursor-invalid` | list | ready-def01-live1 | `LIST_01` + `cursor="not-a-cursor"` | `APP_DATA_CURSOR_INVALID` |
| `NEG-10-create-on-tombstone` | create | ready-def01-tomb2 | `CREATE_01` 但 `idempotencyKey="idem.create.reuse"` | `APP_DATA_RECORD_INVALID`；mutation=0 |
| `BND-01-limit` | list | ready-def01-live1 | `LIST_01` 但 `limit=51` | `APP_DATA_RECORD_INVALID`；`issue.path="/limit"` |
| `REC-01-same-key-replay` | create | ready-def01-live1 | 与 `CAS-01` 同一 `CREATE_01` | ok；原 receipt；`revision=1`；mutation=0 |
| `REC-02-same-key-conflict` | create | ready-def01-live1 | 同 `idem.create.01` 但 `metadata=META_B` | `IDEMPOTENCY_CONFLICT`；mutation=0 |
| `CON-01-duplicate-create` | concurrentCreate | ready-def01 | 两个 create 同 `recordId`；`idem.create.a` / `idem.create.b` | 恰好一个 live `revision=1`；败者 `APP_DATA_REVISION_CONFLICT` |

#### 0.3.8 ACT-ITEM-27-003-A write-path `getLive`

本小节把 003 `create` / `update` / `delete` / `list` 的 collection 闸换成 `getLive`。不改 003 `get` record。不改 FX-009。

##### 选定

| 选择 | 裁决 |
|---|---|
| `collections.get` on write/list | **换成** `getLive` |
| create Domain `collectionRef` | **live** snapshot ref（新行嵌 live revision） |
| update/delete Domain `collectionRef` | 仍用 envelope 上的 ref（`assertBindings`） |
| 旧行 schema ≠ live definition | 落后 → `APP_DATA_MIGRATION_REQUIRED`；超前 → `APP_DATA_COLLECTION_INCOMPATIBLE`；零写入 |
| FX-009 | **禁止改** |
| isolate / 005 / 007 | **out of scope** |

##### 控制顺序

1. `requireReadyCollection` 调 `collections.getLive`。deps Pick 含 `getLive`。
2. **create**：`validateMetadata` 用 live definition；Domain command 的 `collectionRef` / `definitionFingerprint` / `recordSchemaVersion` 取 live snapshot。`fence.assertWritable(liveRef)`。
3. **update / delete**：`getLive(envelope.collectionRef)` 成功后，若 `envelope.recordSchemaVersion !== definition.recordSchemaVersion`：落后 `APP_DATA_MIGRATION_REQUIRED`，超前 `APP_DATA_COLLECTION_INCOMPATIBLE`，`store.commit=0`。否则既有 003 reduce。`fence.assertWritable(liveRef)`。
4. **list**：`getLive(filter.collectionRef)` 后既有一页 list（query 仍按 collection id）。
5. 003 `get` record 不调 collection。

##### `FX-ITEM-27-025`

路径：`packages/sdk/test/item-27/fixtures/record-get-live-v1.json`。`fixtureId==="FX-ITEM-27-025"`。root 恰好 `schemaVersion,fixtureId,cases`。禁止改 `record-cas-v1.json`。

v2 replacement 与 FX-022 相同。

| id | op | given | expected |
|---|---|---|---|
| `CAS-01-create-after-bump` | create | ready-def01 升到 v2 | stale collectionRef create ok；新行 `recordSchemaVersion=2`；`collectionRef.revision=2` |
| `CAS-02-list-stale-ref` | list | CAS-01 之后 | stale collectionRef list 含该 live 行 |
| `NEG-01-update-older` | update | ready-def01 + live v1 + bump | `APP_DATA_MIGRATION_REQUIRED`；行仍 v1 |
| `NEG-02-delete-older` | delete | 同上 | `APP_DATA_MIGRATION_REQUIRED`；行仍 v1 |
| `NEG-03-create-bad-v2-metadata` | create | ready-def01 升到 v2 | 缺 `migrated` → `APP_DATA_RECORD_INVALID` |
| `REC-01-create-replay` | create | CAS-01 后再同 key | 原 v2 receipt；revision 不增 |

### 0.4 ACT-ITEM-27-004 secure stage + header commit

本小节冻结 004 的 factory、控制顺序、错误映射与 `FX-ITEM-27-010`。`BLOCK-27-004-02/04` 已由 `WO-ITEM-02-015` 关闭。下列选择一次冻结，不得在实现里改口：

| 选择 | 裁决 |
|---|---|
| ResultResource | **out of scope**。Domain `secureBody` 只绑 `ExactRef<"secure-content">`。004 不写 ResultResource、不发明 `app-data` kind |
| reconcile 载体 | **不**建 ITEM-04 Operation、**不** append event。header 结果 unknown → `APP_DATA_RECONCILIATION_REQUIRED`；`automatic replay = 0`；不重写 body、不造第二 record |
| Host | 只消费 `SecureContentHostPort` + generic `AtomicStorePort`。禁止 `app-data@1` / `AppDataCommitPort` / `write()` 冒充 stage |
| 可见性 | `beginStage` → header CAS（header 带 unpublished ref）→ `publish` 同 id/revision。成功路径必须两者都完成。get/list 仍走 003 |

#### 0.4.1 Factory / surface

```ts
interface AppDataSecureRecordCommitDepsV1 {
  readonly owner: OwnerScope;
  readonly runtimeInstanceId: string;
  readonly store: AtomicStorePort;
  readonly clock: ClockPort;
  readonly collections: Pick<AppDataCollectionRegistryServiceV1, "get" | "inspect">;
  readonly secureContent: SecureContentHostPort;
  readonly fence?: AppDataCompatibilityFencePortV1;
}

interface AppDataSecureBodyPlaintextV1 {
  readonly plaintext: Uint8Array;
}

interface AppDataSecureCreateInputV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly recordId: string;
  readonly metadata: unknown;
  readonly secureBody: AppDataSecureBodyPlaintextV1;
  readonly idempotencyKey: string;
}

interface AppDataSecureReplaceInputV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
  readonly metadata: unknown;
  readonly secureBody: AppDataSecureBodyPlaintextV1;
  readonly idempotencyKey: string;
}

interface AppDataSecurePurgeInputV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
  readonly metadata: unknown;
  readonly idempotencyKey: string;
}

function createAppDataSecureRecordCommitService(
  input: AppDataSecureRecordCommitDepsV1,
): AppDataSecureRecordCommitServiceV1;

interface AppDataSecureRecordCommitServiceV1 {
  create(
    input: AppDataSecureCreateInputV1,
  ): Promise<AppDataApplicationResult<AppDataRecordMutationReceiptV1>>;
  replace(
    input: AppDataSecureReplaceInputV1,
  ): Promise<AppDataApplicationResult<AppDataRecordMutationReceiptV1>>;
  purge(
    input: AppDataSecurePurgeInputV1,
  ): Promise<AppDataApplicationResult<AppDataRecordMutationReceiptV1>>;
}
```

构造闭集恰好七字段，其中 `fence` 可选（ACT-004-A）。缺省时 create/replace/purge 行为与 004 accepted 测试逐字相同。`owner` / `runtimeInstanceId` 只来自构造。命令不得接受 `appId`、Store handle、plaintext 回显字段、`secureAction` 字面（replace/purge 由方法决定）。不进入 `@prologue/sdk`。get/list/delete 仍用 003。不调用 `SecureContentHostPort.write`。

AAD 字面：`app-data:{collectionId}:{recordId}`，必须通过 accepted `isValidAad`。`beginStage` / `publish` 的 `idempotencyKey` 使用命令 key（operation tag 由 Host 隔离）。

#### 0.4.2 控制顺序

1. closed-read。extra/symbol/accessor → `APP_DATA_RECORD_INVALID`，`issue.path="/<redacted>"`；SecureContent=0、Store=0。
2. `collections.get`。缺席/跨 owner/tombstone → `APP_DATA_COLLECTION_NOT_FOUND`。`registered` → `APP_DATA_ATTACHMENT_MISSING`。非 `ready` → `APP_DATA_MIGRATION_REQUIRED`。`dataClass==="metadata"` → `APP_DATA_RECORD_INVALID`，`issue.path="/collectionRef"`。只允许 `secure_content | mixed`。
3. metadata 先走 003 同一 `validateJsonValueAgainstCompiledSchemaV1`。create/replace 的 plaintext：`Uint8Array` 长度 `1..definition.limits.maxSecureBodyBytes`（且 ≤65536）。越界 → `APP_DATA_RECORD_INVALID`，`issue.path="/secureBody"`。若 `secureBodySchema.presence==="present"`，UTF-8 JSON parse 后对 schema instance 校验；非法 → `APP_DATA_RECORD_INVALID`，`issue.path="/secureBody/<redacted>"`。校验失败不得 `beginStage`。
4. 若注入 `fence`，在 `beginStage` / header `store.commit` 之前 `await fence.assertWritable(collectionRef)`。失败原样返回；SecureContent=0、Store=0。未注入则跳过。purge 同样在 header commit 前 enforce。
5. create/replace：`secureContent.beginStage({owner,aad,secret:{plaintext},idempotencyKey})`。`HOST_COMMAND_MISSING` / `HOST_CAPABILITY_MISSING` / `SECURE_CONTENT_UNAVAILABLE` → `APP_DATA_SECURE_CONTENT_UNAVAILABLE`，Store=0。成功 ref 必须 `revision===1`。不得 `authorizeUse` 该 unpublished ref。
6. Domain reduce：create 的 `secureBody={presence:"present",ref}`；replace 的 `secureAction={kind:"replace",secureBodyRef}`；purge 的 `secureAction={kind:"purge"}`（purge **跳过** stage/publish）。`clockMs=clock.now().wallTimeMs`。
7. header `store.commit` 一次 CAS；`value` 是 Domain envelope；禁止 `commit(null)`。成功前 get/list 仍是旧 header。
8. header 成功后 create/replace 必须 `publish({owner,ref,expectedRevision:ref.revision,idempotencyKey})`。publish 失败或 header commit 抛 `STORAGE_CORRUPT` / `HOST_RESPONSE_INVALID` / 无法证明是否提交 → `APP_DATA_RECONCILIATION_REQUIRED`。不得自动再 `commit` / `beginStage`。same-key + 同 fingerprint 且 header 已提交、stage 已 publish：返回原 receipt（response-loss），不算 automatic replay of a new mutation。
9. header 前失败/取消：header 旧值；unpublished orphan 可 `listUnpublished` + `destroy`；004 **不**自动 destroy。
10. same-key 异 fingerprint → `IDEMPOTENCY_CONFLICT`。并发同 `expectedRevision` 只有一个新 header。
11. 成功 envelope 的 `secureBody` 只含 ref；JS / log / fixture / error 无 plaintext、key、ciphertext、DEK。

#### 0.4.3 Error mapping

`application/errors.ts` **只追加**：

| code | retry | recovery |
|---|---|---|
| `APP_DATA_SECURE_CONTENT_UNAVAILABLE` | `after_refresh` | `refresh_ref` |
| `APP_DATA_RECONCILIATION_REQUIRED` | `never` | `reconcile` |

其余映射同 §0.3.6。`message===code`。

#### 0.4.4 `FX-ITEM-27-010`

路径：`packages/sdk/test/item-27/fixtures/secure-record-commit-v1.json`。004 专用；**不**写入 `atomic-batch-crash.json`（留给 005）。禁止 UNCOMPUTED、禁止发明 command/record fingerprint hex（断言结构 / `presence` / mutation 计数 / stage 计数）。

`fixtureId` 字面 `FX-ITEM-27-010`。root 恰好 `schemaVersion,fixtureId,cases`。

Harness：002 registry 种 `dataClass="secure_content"`、`secureBodySchema.presence="absent"` 的 ready collection；`createMemoryHost` 或同等 Memory SecureContent；`createAtomicStoreKernel` + 003 codec。不得用 `write()`。

| id | 意图 | expected |
|---|---|---|
| `CAS-01-create-ref` | secure create | ok live rev1；`secureBody.presence="present"`；get 无 plaintext；stage+publish+header 各 1 |
| `CAS-02-replace-ref` | replace | ok 新 ref；旧 header 不可见 |
| `CAS-03-purge-absent` | purge | ok `secureBody.presence="absent"`；stage=0 |
| `NEG-01-metadata-collection` | metadata collection 调 create | `APP_DATA_RECORD_INVALID`；stage=0；store=0 |
| `NEG-02-body-oversize` | plaintext > maxSecureBodyBytes | `APP_DATA_RECORD_INVALID`；`issue.path="/secureBody"`；stage=0 |
| `NEG-03-no-secure` | 缺 SecureContent / command missing | `APP_DATA_SECURE_CONTENT_UNAVAILABLE`；store=0 |
| `NEG-04-extra-key` | extra own key | `APP_DATA_RECORD_INVALID`；stage=0 |
| `REC-01-stage-then-header-crash` | beginStage 后、commit 前抛 | 旧 header；listUnpublished 含 orphan；replay 不自动 commit |
| `REC-02-header-unknown` | commit 抛 `STORAGE_CORRUPT` | `APP_DATA_RECONCILIATION_REQUIRED`；不第二 commit |
| `CON-01-one-header` | 同 expectedRevision 两 replace | 恰好一个新 header |

#### 0.4.5 ACT-ITEM-27-004-A secure commit fence

004 create/replace/purge 使用与 003/005-A 同一可选 `AppDataCompatibilityFencePortV1`。006-D 已允许对 `secure_content` collection `applyFence`。缺省零行为变化。注入后：步骤 3 成功之后、`beginStage` / header commit 之前调用 `assertWritable`。

`FX-ITEM-27-016`=`packages/sdk/test/item-27/fixtures/secure-commit-fence-v1.json`。`fixtureId==="FX-ITEM-27-016"`。root 恰好 `schemaVersion,fixtureId,cases`。禁止 UNCOMPUTED / 发明 hex。不得改 `secure-record-commit-v1.json`。

| id | given | expected |
|---|---|---|
| `CAS-01-create-open` | secure collection applyFence open + create | ok；stage=1；header=1 |
| `NEG-01-create-older` | secure v3 + planted v1 + applyFence + create | `APP_DATA_MIGRATION_REQUIRED`；stage=0；store=0 |
| `NEG-02-create-newer` | secure v1 + planted v4 + applyFence + create | `APP_DATA_COLLECTION_INCOMPATIBLE`；stage=0；store=0 |
| `CAS-02-no-fence` | 不注入 fence + create | 与 004 `CAS-01` 同形 ok |
| `NEG-03-extra-before-fence` | extra key + older fence | `APP_DATA_RECORD_INVALID`；stage=0 |
| `CAS-03-get-after-older` | older fence 后 003 get planted v1 | 旧 header 仍可读 |

#### 0.4.6 ACT-ITEM-27-004-B secure commit `getLive`

本小节把 004 create/replace/purge 的 collection 闸换成 `getLive`，并对齐 003-A 写路径。不改 FX-010。不调用 `write()`。

##### 选定

| 选择 | 裁决 |
|---|---|
| `collections.get` on create/replace/purge | **换成** `getLive` |
| create Domain `collectionRef` | **live** snapshot ref |
| replace/purge | 先比 `recordSchemaVersion`；落后 `APP_DATA_MIGRATION_REQUIRED`，超前 `APP_DATA_COLLECTION_INCOMPATIBLE`；`beginStage=0`、`store.commit=0` |
| fence | live snapshot |
| FX-010 | **禁止改** |
| `write()` / ResultResource / 008 | **out of scope** |

##### 控制顺序

1. `requireReadySecureCollection` 调 `collections.getLive`。deps Pick 含 `getLive`。
2. **create**：`validateMetadata` / body 用 live definition；Domain command 的 `collectionRef` / `definitionFingerprint` / `recordSchemaVersion` 取 live snapshot。`fence.assertWritable(liveRef)`。
3. **replace / purge**：`getLive(envelope.collectionRef)` 成功后，若 `envelope.recordSchemaVersion !== definition.recordSchemaVersion`：落后 `APP_DATA_MIGRATION_REQUIRED`，超前 `APP_DATA_COLLECTION_INCOMPATIBLE`，`beginStage=0`。否则既有 004 reduce；Domain `collectionRef` 仍用 envelope 上的 ref。`fence.assertWritable(liveRef)`。
4. 其余步骤逐字 §0.4.2。

##### `FX-ITEM-27-029`

路径：`packages/sdk/test/item-27/fixtures/secure-commit-get-live-v1.json`。`fixtureId==="FX-ITEM-27-029"`。root 恰好 `schemaVersion,fixtureId,cases`。禁止改 `secure-record-commit-v1.json` / `secure-commit-fence-v1.json`。

v2 replacement 与 FX-022 相同形状，但 `dataClass="secure_content"`。

| id | op | given | expected |
|---|---|---|---|
| `CAS-01-create-after-bump` | create | ready-secure 升到 v2 | stale collectionRef create ok；新行 `recordSchemaVersion=2`；`collectionRef.revision=2`；stage=1 |
| `NEG-01-replace-older` | replace | ready-secure + live v1 + bump | `APP_DATA_MIGRATION_REQUIRED`；行仍 v1；stage=0 |
| `NEG-02-purge-older` | purge | 同上 | `APP_DATA_MIGRATION_REQUIRED`；行仍 v1；stage=0 |
| `NEG-03-create-bad-v2-metadata` | create | ready-secure 升到 v2 | 缺 `migrated` → `APP_DATA_RECORD_INVALID`；不是 `NOT_FOUND`；stage=0 |
| `REC-01-create-replay` | create | CAS-01 后再同 key | 原 v2 receipt；revision 不增 |

### 0.5 ACT-ITEM-27-005 bounded atomic batch（metadata 第一刀）

本小节冻结 application batch 权威、窄 Memory `commitAtomic`、错误映射与 `FX-ITEM-27-002` 第一刀。不激活 `runtime.appData`。不发明 `AppDataCommitPort`（scan/quarantine/Host adapter 仍归 ACT-008）。不创建 Operation、不 append event、不写 ResultResource、不调用 SecureContent。

#### 0.5.0 选定

| 选择 | 裁决 |
|---|---|
| Header 原子边界 | 只走注入的 `AppDataAtomicHeaderCommitPortV1.commitAtomic`。服务对 batch header 的 `AtomicStorePort.commit` 次数必须为 0 |
| 缺 capability | `APP_DATA_BATCH_UNSUPPORTED`；validate 之后、`commitAtomic` 之前；Store 写 = 0 |
| 降级 | **禁止**逐条 `store.commit` / last-write-wins / 部分成功 receipt |
| Operation / event / ResultResource | **out of scope**（与 003/004 相同） |
| Secure / mixed mutation | **out of scope**（后继刀）。本刀只接受 `dataClass="metadata"`，mutation 不得带 `secureBody` / `secureAction` |
| Host `app-data@1` | **禁止** |

#### 0.5.1 Factory / surface

```ts
type AppDataAtomicBatchCapabilityV1 = "available" | "unavailable";

interface AppDataAtomicHeaderItemV1 {
  readonly id: string;
  readonly expectedRevision: number;
  readonly value: AppDataRecordEnvelopeV1;
  readonly inputFingerprint: string;
  readonly idempotencyKey: string;
}

interface AppDataAtomicHeaderBatchV1 {
  readonly owner: OwnerScope;
  readonly items: readonly AppDataAtomicHeaderItemV1[];
}

type AppDataAtomicHeaderCommitResultV1 =
  | Readonly<{ status: "ok"; items: readonly StoreCommitReceipt[] }>
  | Readonly<{ status: "conflict"; recordId: string; currentRevision: number }>
  | Readonly<{ status: "unknown" }>;

interface AppDataAtomicHeaderCommitPortV1 {
  readonly capability: AppDataAtomicBatchCapabilityV1;
  commitAtomic(
    input: AppDataAtomicHeaderBatchV1,
  ): Promise<AppDataAtomicHeaderCommitResultV1>;
}

interface AppDataBatchServiceDepsV1 {
  readonly owner: OwnerScope;
  readonly runtimeInstanceId: string;
  readonly store: AtomicStorePort;
  readonly clock: ClockPort;
  readonly collections: Pick<AppDataCollectionRegistryServiceV1, "get" | "inspect">;
  readonly atomicBatch: AppDataAtomicHeaderCommitPortV1;
  readonly fence?: AppDataCompatibilityFencePortV1;
}

type AppDataBatchMutationV1 =
  | Readonly<{
      kind: "create";
      recordId: string;
      metadata: unknown;
    }>
  | Readonly<{
      kind: "update";
      recordRef: ExactRef<"app-data-record">;
      expectedRevision: AppDataRevision;
      metadata: unknown;
    }>
  | Readonly<{
      kind: "delete";
      recordRef: ExactRef<"app-data-record">;
      expectedRevision: AppDataRevision;
    }>;

interface AppDataBatchCommitInputV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly idempotencyKey: string;
  readonly mutations: readonly AppDataBatchMutationV1[];
}

interface AppDataAtomicBatchRecordReceiptV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly state: "live" | "tombstone";
  readonly previousRevision: number;
  readonly revision: number;
}

interface AppDataAtomicBatchReceiptV1 {
  readonly schemaVersion: 1;
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly mutationCount: number;
  readonly records: readonly AppDataAtomicBatchRecordReceiptV1[];
}

function createAppDataBatchService(
  input: AppDataBatchServiceDepsV1,
): AppDataBatchServiceV1;

interface AppDataBatchServiceV1 {
  commit(
    input: AppDataBatchCommitInputV1,
  ): Promise<AppDataApplicationResult<AppDataAtomicBatchReceiptV1>>;
}

function createMemoryAppDataAtomicHeaderCommit(input: {
  readonly store: AtomicStorePort;
  readonly capability: AppDataAtomicBatchCapabilityV1;
  readonly crash?: "none" | "before" | "after";
}): AppDataAtomicHeaderCommitPortV1;
```

构造闭集恰好六字段，其中 `fence` 可选（ACT-005-A）。缺省时 `commit` 行为与 005 accepted 测试逐字相同。`owner` / `runtimeInstanceId` 只来自构造。命令不得接受 `appId`、Store handle、`secureBody`、`secureAction`。不进入 `@prologue/sdk`。get/list 仍用 003。

`createMemoryAppDataAtomicHeaderCommit` 不是 Host Port，不得称为跨进程 durable。`crash:"before"` 在任何 `store.commit` 前返回 `unknown`（或 throw，由 service 映射为 `APP_DATA_RECONCILIATION_REQUIRED`）且底层 header 写 = 0。`crash:"after"` 先对全部 item 调用 `store.commit`，再返回 `unknown`。`crash:"none"` 在一次调用内提交全部 item；任一条 CAS 失败则返回 `conflict`，**不得**留下部分新 header（Memory 必须先校验全部 `expectedRevision` 再写）。禁止提供 `crash:"mid"`。

#### 0.5.2 控制顺序

1. closed-read。extra/symbol/accessor → `APP_DATA_RECORD_INVALID`，`issue.path="/<redacted>"`；`commitAtomic`=0、`store.commit`=0。`mutations` 必须是稠密 `Array.prototype`。
2. `collections.get`。缺席/跨 owner/tombstone → `APP_DATA_COLLECTION_NOT_FOUND`。`registered` → `APP_DATA_ATTACHMENT_MISSING`。非 `ready` → `APP_DATA_MIGRATION_REQUIRED`。`dataClass!=="metadata"` → `APP_DATA_RECORD_INVALID`，`issue.path="/collectionRef"`。
3. `mutations.length` 必须 ∈ `1..definition.limits.maxBatchMutations`。否则 `APP_DATA_RECORD_INVALID`，`issue.path="/mutations"`。batch 内 record id 必须唯一（create 用 `recordId`，update/delete 用 `recordRef.id`）；重复 → 同码，`issue.path="/mutations"`。
4. 逐条 mutation closed-read：create 闭集 `kind,recordId,metadata`；update 闭集 `kind,recordRef,expectedRevision,metadata`；delete 闭集 `kind,recordRef,expectedRevision`。禁止 `secureBody`/`secureAction`/`idempotencyKey` 出现在 mutation 上（batch key 只在顶层）。非法 → `APP_DATA_RECORD_INVALID`，零写入。
5. metadata 走 003 同一 `validateJsonValueAgainstCompiledSchemaV1`。再 Domain `reduceAppDataRecordV1`（create：`current.absent` + `secureBody.absent`，即使 Store 已有 live 行——same-key 交给下一步 Store idempotency，与 003 相同；update `secureAction.preserve`；delete tombstone）。`clockMs=clock.now().wallTimeMs`。任一条 Domain/schema 失败 → 该错误，`commitAtomic`=0。不得先写后验。
6. 若注入 `fence`，在 capability / `commitAtomic` 之前 `await fence.assertWritable(collectionRef)`。失败原样返回，`commitAtomic`=0、服务 `store.commit`=0。未注入则跳过。
7. `atomicBatch.capability!=="available"` → `APP_DATA_BATCH_UNSUPPORTED`，`commitAtomic`=0。
8. 一次 `commitAtomic`。items 顺序与 input mutations 相同。每条 `idempotencyKey` 使用顶层 batch key（Memory/Host 用 item id 隔离）。`inputFingerprint` 用 `computeAtomicCommitFingerprint`，与 003 相同。create 的 `expectedRevision` 恒为 `0`。
8. Memory/`commitAtomic` 是 CAS 与 batch-key idempotency 的线性化点：必须先预检全部 item，再写或不写。全部将 same-key replay（同 batch key + 同 fingerprint）→ 返回原 receipts，revision 不增，零部分新。任一条将 `IDEMPOTENCY_CONFLICT` 或 CAS 失败 → 零新 header；service 映射 `IDEMPOTENCY_CONFLICT` 或 `APP_DATA_REVISION_CONFLICT`。禁止「先写几条再失败」。
9. `conflict` → `APP_DATA_REVISION_CONFLICT`（`currentRevision` 抄回）。`unknown` / throw / `STORAGE_CORRUPT` / `HOST_RESPONSE_INVALID` → `APP_DATA_RECONCILIATION_REQUIRED`；不得自动再 `commitAtomic`。
10. 成功 receipt：`schemaVersion:1`；`mutationCount===mutations.length`；每条 `recordRef.revision` 等于提交后 header；delete 的 `state="tombstone"`。禁止 `commit(null)`。get/list 经同一 backing store 可见完整新集合或完整旧集合，禁止部分新。

#### 0.5.3 Error mapping

`application/errors.ts` **只追加**：

| code | retry | recovery |
|---|---|---|
| `APP_DATA_BATCH_UNSUPPORTED` | `never` | `fix_input` |

其余映射同 §0.3.6 / §0.4.3。`message===code`。

#### 0.5.4 `FX-ITEM-27-002`

路径：`packages/sdk/test/item-27/fixtures/atomic-batch-crash.json`。005 第一刀专用。禁止 UNCOMPUTED，禁止发明 command/record fingerprint hex（断言结构 / state / mutation 计数 / `commitAtomic` 计数 / `store.commit` 计数）。

`fixtureId` 字面 `FX-ITEM-27-002`。root 恰好 `schemaVersion,fixtureId,cases`。

Harness：002 registry 种 `dataClass="metadata"` 的 ready collection（与 003 `ready-def01` 相同 raw）；`createAtomicStoreKernel` + `createVirtualClock` + `createMemoryAppDataAtomicHeaderCommit`。不得调用 003 `create`/`update`/`delete` 作为 batch 写入路径；seed 可用 003 或 Memory `commitAtomic` 单条。

| id | 意图 | expected |
|---|---|---|
| `CAS-01-create-two` | 两条 create | ok；两条 live rev1；get 两条；`commitAtomic=1`；服务 `store.commit=0` |
| `CAS-02-update-delete` | 一条 update + 一条 delete | ok；一条 live 新 rev；一条 tombstone；`commitAtomic=1` |
| `NEG-01-no-capability` | capability unavailable | `APP_DATA_BATCH_UNSUPPORTED`；header 仍旧；`commitAtomic=0` |
| `NEG-02-over-limit` | mutations.length = maxBatchMutations+1 | `APP_DATA_RECORD_INVALID`；`issue.path="/mutations"`；`commitAtomic=0` |
| `NEG-03-duplicate-id` | 两条 create 同一 recordId | `APP_DATA_RECORD_INVALID`；`commitAtomic=0` |
| `NEG-04-extra-key` | 顶层 extra own key | `APP_DATA_RECORD_INVALID`；`commitAtomic=0` |
| `NEG-05-one-invalid-metadata` | 第二条 metadata 非法 | `APP_DATA_RECORD_INVALID`；已有 header 不变；`commitAtomic=0` |
| `NEG-06-cas-conflict` | 一条 stale expectedRevision | `APP_DATA_REVISION_CONFLICT`；全部旧 header；`commitAtomic=1` 或 0（若 Memory 预检失败则 0，但不得部分新） |
| `REC-01-before-commit` | crash=before | `APP_DATA_RECONCILIATION_REQUIRED` 或同等零写入失败；全部旧 header；底层 `store.commit=0` |
| `REC-02-after-commit-unknown` | crash=after | `APP_DATA_RECONCILIATION_REQUIRED`；全部新 header；不第二 `commitAtomic` |

`NEG-06`：Memory 预检 CAS 时允许 `commitAtomic` 调用次数为 0，只要零部分成功。`CON` 场景由 focused test 独立断言：两并发 `commit` 同两条 create，恰好一套 live rev1。

#### 0.5.5 ACT-ITEM-27-005-A batch fence

005 `commit` 使用与 003 同一可选 `AppDataCompatibilityFencePortV1`。缺省零行为变化。注入后：步骤 5 成功之后、capability / `commitAtomic` 之前调用 `assertWritable`。`migration_required` / `incompatible` 原样返回，`commitAtomic=0`。

`FX-ITEM-27-015`=`packages/sdk/test/item-27/fixtures/batch-fence-v1.json`。`fixtureId==="FX-ITEM-27-015"`。root 恰好 `schemaVersion,fixtureId,cases`。禁止 UNCOMPUTED / 发明 hex。

| id | given | expected |
|---|---|---|
| `CAS-01-batch-open` | applyFence open + batch 两条 create | ok；`commitAtomic=1` |
| `NEG-01-batch-older` | applyFence older + batch create | `APP_DATA_MIGRATION_REQUIRED`；`commitAtomic=0` |
| `NEG-02-batch-newer` | applyFence newer + batch create | `APP_DATA_COLLECTION_INCOMPATIBLE`；`commitAtomic=0` |
| `CAS-02-no-fence` | 不注入 fence + 两条 create | 与 005 `CAS-01` 同形 ok |
| `NEG-03-extra-before-fence` | extra key + older fence | `APP_DATA_RECORD_INVALID`；`commitAtomic=0` |
| `CAS-03-get-after-older` | older fence 后 003 get | 旧 record 仍可读 |

#### 0.5.6 ACT-ITEM-27-005-B batch `getLive`

本小节把 005 `commit` 的 collection 闸换成 `getLive`，并对齐 003-A 写路径。不改 FX-002。不改 004。

##### 选定

| 选择 | 裁决 |
|---|---|
| `collections.get` on commit | **换成** `getLive` |
| create Domain `collectionRef` | **live** snapshot ref（新行嵌 live revision） |
| update/delete | 先比 `recordSchemaVersion`；落后 `APP_DATA_MIGRATION_REQUIRED`，超前 `APP_DATA_COLLECTION_INCOMPATIBLE`；`commitAtomic=0` |
| fence / receipt `collectionRef` | live snapshot |
| FX-002 | **禁止改** |
| 004 / 007 | **out of scope** |

##### 控制顺序

1. `requireReadyCollection` 调 `collections.getLive`。deps Pick 含 `getLive`。
2. **create**：`validateMetadata` 用 live definition；Domain command 的 `collectionRef` / `definitionFingerprint` / `recordSchemaVersion` 取 live snapshot。
3. **update / delete**：`getLive` 成功后，若 `envelope.recordSchemaVersion !== definition.recordSchemaVersion`：落后 `APP_DATA_MIGRATION_REQUIRED`，超前 `APP_DATA_COLLECTION_INCOMPATIBLE`，`commitAtomic=0`。否则既有 005 reduce；Domain `collectionRef` 仍用 envelope 上的 ref（`assertBindings`）。
4. `fence?.assertWritable(liveRef)`。capability → 一次 `commitAtomic`。
5. receipt `collectionRef` = live snapshot。

##### `FX-ITEM-27-028`

路径：`packages/sdk/test/item-27/fixtures/batch-get-live-v1.json`。`fixtureId==="FX-ITEM-27-028"`。root 恰好 `schemaVersion,fixtureId,cases`。禁止改 `batch-v1.json` / `batch-fence-v1.json`。

v2 replacement 与 FX-022 相同。

| id | op | given | expected |
|---|---|---|---|
| `CAS-01-create-after-bump` | create | ready-def01 升到 v2 | stale collectionRef create ok；新行 `recordSchemaVersion=2`；`collectionRef.revision=2`；`commitAtomic=1` |
| `NEG-01-update-older` | update | ready-def01 + live v1 + bump | `APP_DATA_MIGRATION_REQUIRED`；行仍 v1；`commitAtomic=0` |
| `NEG-02-delete-older` | delete | 同上 | `APP_DATA_MIGRATION_REQUIRED`；行仍 v1；`commitAtomic=0` |
| `NEG-03-create-bad-v2-metadata` | create | ready-def01 升到 v2 | 缺 `migrated` → `APP_DATA_RECORD_INVALID`；不是 `NOT_FOUND` |
| `REC-01-create-replay` | create | CAS-01 后再同 key | 原 v2 receipt；revision 不增 |

### 0.6 ACT-ITEM-27-006 compatibility scan + corrupt isolation（第一刀）

本小节冻结 application scan/isolate 权威与 `FX-ITEM-27-011`。不激活 `runtime.appData`。不创建 Operation、不 append event、不写 ResultResource、不调用 migrator callback、不把 collection 迁到 `migrating`。v1→v2→v3 逐步迁移与 `FX-ITEM-27-003` 应用层重放归后继刀。

#### 0.6.0 选定

| 选择 | 裁决 |
|---|---|
| Operation / lease / fence | **out of scope**（与 003/004/005 相同） |
| 跑 migration chain | **out of scope**。不调用 `migrator` attachment，不改 `recordSchemaVersion` |
| 半迁移 | **禁止**。older/newer 记录只报告，不 isolate 成「假装已迁」 |
| 未知较新 schema | collection `compatibility="incompatible"`；`APP_DATA_COLLECTION_INCOMPATIBLE`；isolate=0 |
| 较低 schema | collection `compatibility="migration_required"`；不 isolate、不升级 |
| 同版本 semantic corrupt | 可 `isolate`：Domain `quarantine` + **一次** `store.commit`。不是 005 batch |
| byte-undecodable Host 行 | **out of scope**（codec decode 失败会炸整页；归 008/后继 lax scan） |
| 002 `inspect.isolatedRecordCount` | **不改**（仍字面 `0`）。本刀计数只出现在 006 scan receipt |
| Host `app-data@1` / `AppDataCommitPort` | **禁止** |

#### 0.6.1 Factory / surface

```ts
type AppDataCompatibilityV1 = "ok" | "migration_required" | "incompatible";

type AppDataScanClassV1 = "healthy" | "isolated" | "corrupt" | "older" | "newer";

interface AppDataCompatibilityScanInputV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly limit: number;
  readonly cursor?: string;
}

interface AppDataCompatibilityScanReceiptV1 {
  readonly schemaVersion: 1;
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly compatibility: AppDataCompatibilityV1;
  readonly healthyCount: number;
  readonly isolatedCount: number;
  readonly corruptCount: number;
  readonly olderCount: number;
  readonly newerCount: number;
}

interface AppDataIsolateInputV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
  readonly idempotencyKey: string;
}

interface AppDataIsolateReceiptV1 {
  readonly schemaVersion: 1;
  readonly recordRef: ExactRef<"app-data-record">;
  readonly state: "quarantined";
  readonly previousRevision: number;
  readonly revision: number;
  readonly issues: readonly Readonly<{ code: string; path: string }>;
}

interface AppDataCompatibilityServiceDepsV1 {
  readonly owner: OwnerScope;
  readonly runtimeInstanceId: string;
  readonly store: AtomicStorePort;
  readonly clock: ClockPort;
  readonly collections: Pick<AppDataCollectionRegistryServiceV1, "get" | "inspect">;
}

interface AppDataCompatibilityServiceV1 {
  scan(
    input: AppDataCompatibilityScanInputV1,
  ): Promise<AppDataApplicationResult<AppDataCompatibilityScanReceiptV1>>;
  isolate(
    input: AppDataIsolateInputV1,
  ): Promise<AppDataApplicationResult<AppDataIsolateReceiptV1>>;
}

function createAppDataCompatibilityService(
  input: AppDataCompatibilityServiceDepsV1,
): AppDataCompatibilityServiceV1;
```

构造闭集恰好五字段。`owner` / `runtimeInstanceId` 只来自构造。不进入 `@prologue/sdk`。get/list 仍用 003。

#### 0.6.2 分类

scan 只消费 Host **一个** raw page + cursor，窗口与 003 list 相同（`computeAppDataRecordQueryFingerprintV1` + 同 collectionId）。禁止跨页循环。

对页内每条已 decode 的 envelope（生产 codec）：

| 条件 | class |
|---|---|
| `state==="quarantined"` | `isolated` |
| `state==="tombstone"` | `healthy` |
| live 且 `recordSchemaVersion > definition.recordSchemaVersion` | `newer` |
| live 且 `recordSchemaVersion < definition.recordSchemaVersion` | `older` |
| live 且 `definitionFingerprint !== collection.definitionFingerprint` | `corrupt` |
| live 且 metadata 未过 003 同一 `validateJsonValueAgainstCompiledSchemaV1` | `corrupt` |
| 其余 live | `healthy` |

只投影 `envelope.collectionRef.id === input.collectionRef.id` 的行。

`compatibility`：`newerCount>0` → `incompatible`（优先）；否则 `olderCount>0` → `migration_required`；否则 `ok`。计数含本页全部 class。不改 collection Admin 行。

#### 0.6.3 控制顺序

**scan**

1. closed-read。闭集 `collectionRef,limit`，可选 `cursor`。extra → `APP_DATA_RECORD_INVALID`，`issue.path="/<redacted>"`。`limit` ∈ `1..min(200, definition.maxPageSize)`，非法 → `APP_DATA_CURSOR_INVALID` 仅当 cursor 非法；limit 非法 → `APP_DATA_RECORD_INVALID`，`issue.path="/limit"`。与 003 相同。
2. `collections.get`：缺席/跨 owner/tombstone → `APP_DATA_COLLECTION_NOT_FOUND`。`registered` → `APP_DATA_ATTACHMENT_MISSING`。非 `ready` → `APP_DATA_MIGRATION_REQUIRED`。ACT-006-D：`scan` / `applyFence` 接受任一 ready `dataClass`。`isolate` 仍要求 `dataClass==="metadata"`，否则 `APP_DATA_RECORD_INVALID`，`issue.path="/collectionRef"`。
3. 一次 `store.list`。codec 抛 / `STORAGE_CORRUPT` / `HOST_RESPONSE_INVALID` → `APP_DATA_RECONCILIATION_REQUIRED`（本刀不尝试逐条挽救 undecodable）。
4. 按 §0.6.2 分类，返回 receipt。`store.commit=0`。

**isolate**

1. closed-read。闭集 `recordRef,expectedRevision,idempotencyKey`。extra → `APP_DATA_RECORD_INVALID`。
2. `store.get`。缺席/跨 owner → `APP_DATA_RECORD_NOT_FOUND`。
3. `collections.get(envelope.collectionRef)`，规则同 scan 步骤 2。
4. `quarantinePolicy==="fail_collection"` → `APP_DATA_COLLECTION_INCOMPATIBLE`，`store.commit=0`。
5. 已 quarantined：same-key + 同 issues/digest → 原 receipt，`store.commit` 不增 revision；异 fingerprint → `IDEMPOTENCY_CONFLICT`。
6. 非 live → `APP_DATA_RECORD_INVALID`。`recordSchemaVersion !== definition` → `newer` 则 `APP_DATA_COLLECTION_INCOMPATIBLE`，`older` 则 `APP_DATA_MIGRATION_REQUIRED`；`store.commit=0`。
7. 必须仍是 §0.6.2 `corrupt`。healthy → `APP_DATA_RECORD_INVALID`，零写入。
8. `expectedRevision` 必须等于 current。否则 `APP_DATA_REVISION_CONFLICT`。
9. Domain `reduceAppDataRecordV1` kind=`quarantine`：`issues` 恰好一行；`METADATA_INVALID` 时 `path="/<redacted>"`（不回显 schema path 值）；fingerprint mismatch 时 `code="DEFINITION_FINGERPRINT_MISMATCH"`，`path="/definitionFingerprint"`。`sourceValueDigest=current.recordFingerprint`。`clockMs=clock.now().wallTimeMs`。
10. 一次 `store.commit`；`value` 为 quarantined envelope；禁止 `commit(null)`。`inputFingerprint` 用 `computeAtomicCommitFingerprint`。unknown → `APP_DATA_RECONCILIATION_REQUIRED`，不自动重放。
11. 成功后 003 get 该 ref → `APP_DATA_RECORD_QUARANTINED`；003 list 丢弃它；同 collection 其他 healthy live 仍可读。其它 collection 不受影响。

#### 0.6.4 Error mapping

`application/errors.ts` **不追加新码**。复用 003/005 集合。`message===code`。

#### 0.6.5 `FX-ITEM-27-011`

路径：`packages/sdk/test/item-27/fixtures/compatibility-scan-v1.json`。006 第一刀专用。**禁止**改 `schema-migration-chain.json` / `corrupt-records.json`（仍是 Domain 001 oracle）。禁止 UNCOMPUTED，禁止发明 fingerprint hex。

`fixtureId` 字面 `FX-ITEM-27-011`。root 恰好 `schemaVersion,fixtureId,cases`。

Harness：002 registry + 003 create/get/list + `createAtomicStoreKernel` + `createVirtualClock`。corrupt / older / newer 只允许 **test-only** Domain `reduceAppDataRecordV1` + 生产 codec `store.commit` 种行（与 003 `plantQuarantine` 同级）。isolate 成功路径必须走 006 production `isolate`，不得再 plant。

`ready-def01` / live 配方同 003。`ready-v3` = register `recordSchemaVersion=3`、`migrationBaseSchemaVersion=1`、两步 chain + 两个 opaque migrator callback（002 不调用）。`fail-collection` = `REG_DEF01` 但 `quarantinePolicy="fail_collection"`。

| id | op | given | expected |
|---|---|---|---|
| `CAS-01-scan-healthy` | scan | ready-def01 + 一条 healthy live | ok；`compatibility=ok`；`healthyCount=1`；其余 count=0；`store.commit=0` |
| `CAS-02-isolate-corrupt` | isolate | ready-def01 + 一条同版本 invalid metadata live | ok；`state=quarantined`；003 get → `APP_DATA_RECORD_QUARANTINED`；003 list 不含它 |
| `CAS-03-scan-after-isolate` | scan | CAS-02 之后 | ok；`isolatedCount=1`；`corruptCount=0`；`healthyCount=0` |
| `CAS-04-other-record-survives` | isolate | 两条 live，第二条 corrupt | isolate 第二条；第一条 003 get 仍 live |
| `NEG-01-newer-fail-closed` | scan+isolate | ready-def01 + planted `recordSchemaVersion=4` live | scan `compatibility=incompatible`，`newerCount=1`；isolate → `APP_DATA_COLLECTION_INCOMPATIBLE`；header 仍 live；`store.commit=0` |
| `NEG-02-older-no-migrate` | scan+isolate | ready-v3 + planted v1 live | scan `compatibility=migration_required`，`olderCount=1`；isolate → `APP_DATA_MIGRATION_REQUIRED`；仍 live v1；零 migrator 调用 |
| `NEG-03-fail-collection` | isolate | fail-collection + corrupt live | `APP_DATA_COLLECTION_INCOMPATIBLE`；仍 live |
| `NEG-04-extra-key` | scan | ready-def01 | 顶层 extra → `APP_DATA_RECORD_INVALID`；`issue.path="/<redacted>"` |
| `NEG-05-isolate-healthy` | isolate | ready-def01 + healthy live | `APP_DATA_RECORD_INVALID`；仍 live |
| `REC-01-isolate-replay` | isolate | CAS-02 后再同 key | 原 quarantined receipt；revision 不增 |

CON：focused test 独立断言两并发 isolate 同一 corrupt，恰好一个 quarantined。

#### 0.6.6 ACT-ITEM-27-006-B compatibility fence（无 Operation）

本小节在 006 scan 之上落下 **application fence**。不创建 Operation/lease，不调用 migrator，不持久化 Domain collection state row（002 规则不变），不把 collection 迁到 `migrating`。

##### 选定

| 选择 | 裁决 |
|---|---|
| Operation / ITEM-04 | **out of scope** |
| Domain `reduceAppDataCollectionStateV1` 落盘 | **禁止**（002：Admin definition + attachment 才是 collection durable） |
| Fence 落盘 | generic `AtomicStorePort` kind 字面 `app-data-compatibility-fence`，id=collectionId。不是 Host command / reserved kind / `AppDataCommitPort` |
| 003 | 可选 `fence`。缺省行为与 003 accepted 测试逐字相同。注入后只挡 create/update/delete，不挡 get/list |
| 005 batch | ACT-005-A 可选 `fence`，与 003 同一 `assertWritable` |
| 无 fence 行 | `assertWritable` 视为 `open`（尚未 apply） |

##### Factory 追加

```ts
type AppDataCompatibilityFenceStateV1 = "open" | "migration_required" | "incompatible";

interface AppDataCompatibilityFenceReceiptV1 {
  readonly schemaVersion: 1;
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly state: AppDataCompatibilityFenceStateV1;
  readonly healthyCount: number;
  readonly isolatedCount: number;
  readonly corruptCount: number;
  readonly olderCount: number;
  readonly newerCount: number;
}

interface AppDataApplyFenceInputV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly limit: number;
  readonly idempotencyKey: string;
}

interface AppDataCompatibilityServiceV1 {
  scan(...): ...
  isolate(...): ...
  applyFence(
    input: AppDataApplyFenceInputV1,
  ): Promise<AppDataApplicationResult<AppDataCompatibilityFenceReceiptV1>>;
  readFence(
    collectionRef: ExactRef<"app-data-collection">,
  ): Promise<AppDataApplicationResult<AppDataCompatibilityFenceReceiptV1 | null>>;
  assertWritable(
    collectionRef: ExactRef<"app-data-collection">,
  ): Promise<AppDataApplicationResult<true>>;
}
```

`AppDataCompatibilityServiceDepsV1` 仍是原五字段。003 `AppDataRecordServiceDepsV1` 追加 **可选** `fence?: AppDataCompatibilityFencePortV1`（`assertWritable`）。缺省不注入。

##### 控制顺序

**applyFence**

1. closed-read。闭集 `collectionRef,limit,idempotencyKey`。extra → `APP_DATA_RECORD_INVALID`。
2. 先走同一 service 的 `scan`（一页）。scan 失败原样返回，fence 不写。
3. `state`：`newerCount>0` → `incompatible`；否则 `olderCount>0` → `migration_required`；否则 `open`（isolated/corrupt 计数不单独关写；corrupt 应先 isolate）。
4. 一次 `store.commit` kind=`app-data-compatibility-fence`，id=collectionId，`expectedRevision` 为当前 fence 行 CAS。`value` 为上表 receipt（无 metadata/body）。禁止 `commit(null)`。
5. same-key + 同 fingerprint replay 不增 revision。unknown → `APP_DATA_RECONCILIATION_REQUIRED`。

**readFence**：缺席 → ok `null`。跨 owner 与缺席同形 `null`（不泄漏）。decode 故障 → `APP_DATA_RECONCILIATION_REQUIRED`。

**assertWritable**：无 fence 行 → ok。`open` → ok。`migration_required` → `APP_DATA_MIGRATION_REQUIRED`。`incompatible` → `APP_DATA_COLLECTION_INCOMPATIBLE`。`store.commit=0`。

**003**：create/update/delete 在 collection ready 判定之后、Store 写之前，若 `fence` 存在则 `await fence.assertWritable(collectionRef)`。失败则零 record mutation。get/list 不调用 fence。

##### `FX-ITEM-27-013`

路径：`packages/sdk/test/item-27/fixtures/compatibility-fence-v1.json`。root 恰好 `schemaVersion,fixtureId,cases`。`fixtureId==="FX-ITEM-27-013"`。禁止 UNCOMPUTED / 发明 hex。

| id | op | given | expected |
|---|---|---|---|
| `CAS-01-apply-open` | applyFence | ready-def01 + healthy live | ok；`state=open` |
| `CAS-02-003-write-open` | 003 create + fence | CAS-01 之后 | 003 create ok |
| `NEG-01-apply-older` | applyFence | ready-v3 + planted v1 | ok；`state=migration_required` |
| `NEG-02-003-write-older` | 003 create + fence | NEG-01 之后 | `APP_DATA_MIGRATION_REQUIRED`；record 不增 |
| `NEG-03-apply-newer` | applyFence | ready-def01 + planted v4 | ok；`state=incompatible` |
| `NEG-04-003-write-newer` | 003 create + fence | NEG-03 之后 | `APP_DATA_COLLECTION_INCOMPATIBLE`；record 不增 |
| `CAS-03-get-still-works` | 003 get | NEG-01 之后 | 旧 v1 仍可读 |
| `CAS-04-no-fence-passthrough` | 003 create 无 fence | ready-def01 | 与 003 相同，create ok |
| `NEG-05-extra-key` | applyFence | extra | `APP_DATA_RECORD_INVALID` |
| `REC-01-apply-replay` | applyFence | CAS-01 同 key | 原 receipt；revision 不增 |

#### 0.6.7 ACT-ITEM-27-006-C quarantined repair（第一刀）

生产 `repair`：把 quarantined record 修回 live。不建 Operation，不跑 migrator，不改 collection schema version。

##### 选定

| 选择 | 裁决 |
|---|---|
| Operation | **out of scope** |
| 修 newer/older schema | **禁止**。`recordSchemaVersion` 必须仍等于 collection definition |
| 改 006-B fence 文件 | **禁止**本刀改 `app-data-compatibility-service.ts` / `app-data-service.ts` |
| ResultResource / SecureContent | **out of scope**。`secureBody.absent` |

##### Factory

```ts
interface AppDataRepairInputV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
  readonly metadata: unknown;
  readonly idempotencyKey: string;
}

interface AppDataRepairServiceDepsV1 {
  readonly owner: OwnerScope;
  readonly runtimeInstanceId: string;
  readonly store: AtomicStorePort;
  readonly clock: ClockPort;
  readonly collections: Pick<AppDataCollectionRegistryServiceV1, "get" | "inspect">;
}

interface AppDataRepairServiceV1 {
  repair(
    input: AppDataRepairInputV1,
  ): Promise<AppDataApplicationResult<AppDataRecordMutationReceiptV1>>;
}

function createAppDataRepairService(
  input: AppDataRepairServiceDepsV1,
): AppDataRepairServiceV1;
```

##### 控制顺序

1. closed-read。闭集 `recordRef,expectedRevision,metadata,idempotencyKey`。extra → `APP_DATA_RECORD_INVALID`。
2. `store.get`。缺席/跨 owner → `APP_DATA_RECORD_NOT_FOUND`。
3. 非 quarantined → `APP_DATA_RECORD_INVALID`。
4. `collections.get`：同 §0.6.3 步骤 2（ready + metadata）。
5. `recordSchemaVersion !== definition` → newer 则 `APP_DATA_COLLECTION_INCOMPATIBLE`，older 则 `APP_DATA_MIGRATION_REQUIRED`。
6. metadata 走 003 同一 instance 校验。失败 → `APP_DATA_RECORD_INVALID`，`issue.path="/<redacted>"`。
7. Domain `repair`，`secureBody={presence:"absent"}`，`clockMs=clock.now().wallTimeMs`。
8. 一次 `store.commit`。禁止 `commit(null)`。CAS/idempotency 同 003。
9. 成功后 003 get 返回 live。

##### `FX-ITEM-27-014`

路径：`packages/sdk/test/item-27/fixtures/record-repair-v1.json`。`fixtureId==="FX-ITEM-27-014"`。root 恰好 `schemaVersion,fixtureId,cases`。

| id | given | expected |
|---|---|---|
| `CAS-01-repair-live` | 006 isolate 后 | ok live；003 get live |
| `NEG-01-repair-healthy` | healthy live | `APP_DATA_RECORD_INVALID` |
| `NEG-02-invalid-metadata` | quarantined + name:"" | `APP_DATA_RECORD_INVALID`；仍 quarantined |
| `NEG-03-extra-key` | extra | `APP_DATA_RECORD_INVALID` |
| `NEG-04-absent` | 缺 record | `APP_DATA_RECORD_NOT_FOUND` |
| `REC-01-replay` | CAS-01 同 key | 原 live；revision 不增 |

#### 0.6.8 ACT-ITEM-27-006-E metadata 单步 record migration

本小节冻结 **一条 record、恰好一步** 的 metadata migration。不激活 `runtime.appData`。不创建 Operation，不 append event，不写 ResultResource，不把 collection 迁到 `migrating`，不改 002 Admin definition。v1→v2→v3 与中间 version schema 仍归后继刀。

##### 选定

| 选择 | 裁决 |
|---|---|
| Operation / ITEM-04 lease | **out of scope** |
| 002 update 升 `recordSchemaVersion` | **禁止**。collection 必须 **已经** ready 在目标 version |
| Domain `kind:"migrate"` / 改 FX-001 | **禁止**。只导出纯函数 `projectMigratedLiveRecordV1` |
| 跑整条 chain / FX-003 | **out of scope**。`record.recordSchemaVersion + 1 !== definition.recordSchemaVersion` → `APP_DATA_MIGRATION_REQUIRED`，零写入 |
| 半迁移 | **禁止**。migrator 失败或目标 schema 失败则旧行不变 |
| fence `assertWritable` | **禁止**对本刀调用。older 时 fence 即为 `migration_required`，会自我封锁 |
| Host `app-data@1` / `AppDataCommitPort` | **禁止** |
| SecureContent / mixed | **禁止**。`dataClass` 必须 `metadata`，`secureBody.absent` |
| 新错误码 | **禁止** |

##### Factory / surface

```ts
interface AppDataMigrateRecordInputV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
  readonly idempotencyKey: string;
}

interface AppDataMigrateRecordReceiptV1 {
  readonly schemaVersion: 1;
  readonly recordRef: ExactRef<"app-data-record">;
  readonly state: "live";
  readonly previousRevision: number;
  readonly revision: number;
  readonly fromSchemaVersion: AppDataSchemaVersion;
  readonly toSchemaVersion: AppDataSchemaVersion;
}

interface AppDataMetadataMigratorInputV1 {
  readonly fromSchemaVersion: AppDataSchemaVersion;
  readonly toSchemaVersion: AppDataSchemaVersion;
  readonly metadata: unknown;
}

type AppDataMetadataMigratorV1 = (input: AppDataMetadataMigratorInputV1) => unknown;

interface AppDataMigrationServiceDepsV1 {
  readonly owner: OwnerScope;
  readonly runtimeInstanceId: string;
  readonly store: AtomicStorePort;
  readonly clock: ClockPort;
  readonly collections: Pick<AppDataCollectionRegistryServiceV1, "get" | "getLive" | "inspect">;
  readonly attachments: ExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>;
}

interface AppDataMigrationServiceV1 {
  migrateRecord(
    input: AppDataMigrateRecordInputV1,
  ): Promise<AppDataApplicationResult<AppDataMigrateRecordReceiptV1>>;
}

function createAppDataMigrationService(
  input: AppDataMigrationServiceDepsV1,
): AppDataMigrationServiceV1;

function projectMigratedLiveRecordV1(
  input: unknown,
): AppDataDomainResult<AppDataLiveRecordEnvelopeV1>;
```

构造闭集恰好六字段。`owner` / `runtimeInstanceId` 只来自构造。不进入 `@prologue/sdk`。不改 009-A module 五服务闭集。

`projectMigratedLiveRecordV1` 输入闭集 `current,definition,metadata,clockMs`。`current` 必须是 live envelope。成功 next：`definitionFingerprint=definition.definitionFingerprint`，`recordSchemaVersion=definition.recordSchemaVersion`，`createdAtMs` 保留，`updatedAtMs=clockMs`，`ref.revision+1`，`secureBody.absent`。指纹只走既有 `finishLive`。

##### 控制顺序

1. closed-read。闭集 `recordRef,expectedRevision,idempotencyKey`。extra → `APP_DATA_RECORD_INVALID`，`issue.path="/<redacted>"`。
2. `store.get`。缺席/跨 owner → `APP_DATA_RECORD_NOT_FOUND`。
3. `collections.get(envelope.collectionRef)`：规则同 §0.6.3 isolate 步骤 3（ready + `dataClass==="metadata"`）。
4. `quarantined` → `APP_DATA_RECORD_QUARANTINED`，零写入。`tombstone` → `APP_DATA_RECORD_INVALID`，零写入。
5. live 且 `recordSchemaVersion > definition` → `APP_DATA_COLLECTION_INCOMPATIBLE`，零写入。
6. live 且 `recordSchemaVersion === definition`：same-key + `expectedRevision === current.revision - 1` → 原 live receipt，`store.commit` 不增 revision；否则 `APP_DATA_RECORD_INVALID`，零写入。
7. live 且 `recordSchemaVersion + 1 !== definition.recordSchemaVersion` → `APP_DATA_MIGRATION_REQUIRED`，零写入（含 v1-on-v3）。
8. `expectedRevision` 必须等于 current。否则 `APP_DATA_REVISION_CONFLICT`。
9. 在 `definition.migrationChain` 找唯一一步 `from===record.schema && to===definition.schema`。缺失 → `APP_DATA_COLLECTION_INCOMPATIBLE`。
10. `attachments.resolveUseLease` 该步 migrator。lease 失败 → `APP_DATA_ATTACHMENT_MISSING`。`typeof callback !== "function"` → `APP_DATA_ATTACHMENT_MISSING`。
11. 同步调用 `callback({fromSchemaVersion,toSchemaVersion,metadata:envelope.metadata})`。抛错、thenable、或非普通失败 → `APP_DATA_RECORD_INVALID`，`issue.path="/<redacted>"`，零写入。禁止 `await` 把 Promise 当成功。
12. 用 003 同一 `validateJsonValueAgainstCompiledSchemaV1` 校验 **当前 definition** `metadataSchema`。失败 → `APP_DATA_RECORD_INVALID`，`issue.path="/<redacted>"`，零写入。
13. `clockMs=clock.now().wallTimeMs`。`projectMigratedLiveRecordV1({current,definition,metadata,clockMs})`。Domain 失败原样映射。
14. 一次 `store.commit`；`value` 为新 live envelope；禁止 `commit(null)`。`inputFingerprint` 用 `computeAtomicCommitFingerprint`。unknown → `APP_DATA_RECONCILIATION_REQUIRED`，不自动重放。
15. 成功后 003 get 该 ref → live，且 `recordSchemaVersion===definition.recordSchemaVersion`。同 collection 006 scan：该行不再计入 `olderCount`。其它 collection 不受影响。

##### `FX-ITEM-27-021`

路径：`packages/sdk/test/item-27/fixtures/record-migration-v1.json`。`fixtureId==="FX-ITEM-27-021"`。root 恰好 `schemaVersion,fixtureId,cases`。禁止改 `schema-migration-chain.json` / `corrupt-records.json`。禁止 UNCOMPUTED，禁止发明 fingerprint hex。

`ready-v2` = register `collectionId="notes.v2.v1"`，`recordSchemaVersion=2`，`migrationBaseSchemaVersion=1`，一步 chain `MIG_1_2`，**目标** metadata schema 在 v1 `RAW_SCHEMA_OBJECT` 上追加 required boolean `migrated` const `true`（`maxProperties=3`）。`validatorCallback={}`。成功路径 `migratorCallbacks` 必须是 function：把输入 metadata 浅拷贝后设 `migrated=true`。

older v1 只允许 test-only 合成 v1 definition（空 chain、v1 schema）+ Domain create + 生产 codec commit。`ready-v3-older-v1` 配方同 006，但本刀 migratorCallbacks 即使是 function 也不得升级（gap=2）。

| id | op | given | expected |
|---|---|---|---|
| `CAS-01-migrate-v1-to-v2` | migrateRecord | ready-v2 + planted v1 + function | ok live；`from=1,to=2`；003 get live schema=2；scan `olderCount=0` |
| `CAS-02-migrate-under-fence` | applyFence+migrate | ready-v2 + planted v1 + fence `migration_required` | migrate 仍 ok；**不**调用 `assertWritable` |
| `NEG-01-gap-v1-on-v3` | migrateRecord | ready-v3 + planted v1 | `APP_DATA_MIGRATION_REQUIRED`；仍 live v1；`store.commit=0` |
| `NEG-02-non-function` | migrateRecord | ready-v2 + planted v1 + `{}` callback | `APP_DATA_ATTACHMENT_MISSING`；仍 v1 |
| `NEG-03-bad-output` | migrateRecord | function 返回原 metadata（无 `migrated`） | `APP_DATA_RECORD_INVALID`；仍 v1 |
| `NEG-04-extra-key` | migrateRecord | extra | `APP_DATA_RECORD_INVALID`；`issue.path="/<redacted>"` |
| `NEG-05-already-current` | migrateRecord | ready-v2 + 003 直接 create 的 v2 live | `APP_DATA_RECORD_INVALID`；revision 不增 |
| `REC-01-replay` | migrateRecord | CAS-01 后再同 key | 原 live receipt；revision 不增 |

CON：focused test 独立断言两并发 migrate 同一 older row，恰好一个升到 v2。

#### 0.2.7 ACT-ITEM-27-006-F `getLive`（按 id 取 live）

本小节冻结 `getLive`。不改 `get` / `inspect` / FX-008。不改 Admin `query.get` 的 `sameRef`。

##### 选定

| 选择 | 裁决 |
|---|---|
| `get` exact-ref | **不变**。stale revision 仍 `NOT_FOUND` |
| `getLive` | 只按 `ref.id` 读 Admin store 当前 live 行 |
| 改 ITEM-06 query | **禁止** |
| 003 / isolate | **out of scope** |

##### Surface

```ts
interface AppDataCollectionRegistryServiceV1 {
  getLive(
    ref: ExactRef<"app-data-collection">,
  ): Promise<AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1>>;
}
```

##### 控制顺序

1. 解析 `ExactRef<"app-data-collection">`（与 `get` 同形，用于校验 id）。
2. `store.get({ kind:"app-data-collection", id:ref.id, codec: storedRecordCodec })`。
3. `null` / tombstone / 跨 owner → `APP_DATA_COLLECTION_NOT_FOUND`（与 `get` 同形）。
4. live → 既有 `deriveSnapshot`。返回的 `collectionRef.revision` 是 **live** revision。

#### 0.6.9 ACT-ITEM-27-006-F migrate 走 `getLive`

相对 §0.6.8 步骤 3：`collections.get` 换成 `collections.getLive(envelope.collectionRef)`。其余步骤不变。002-C bump 后 stale revision 不再挡单步 migrate。

##### `FX-ITEM-27-023`

路径：`packages/sdk/test/item-27/fixtures/collection-get-live-v1.json`。`fixtureId==="FX-ITEM-27-023"`。root 恰好 `schemaVersion,fixtureId,cases`。禁止改 FX-008 / FX-021 / FX-022 文件。

v2 replacement 与 FX-022 相同（`migrated` required + function migrator）。

| id | op | given | expected |
|---|---|---|---|
| `CAS-01-getLive-after-bump` | getLive | ready-def01 升到 v2 | `get(stale rev1)=NOT_FOUND`；`getLive(stale)` ok ready schema=2 live revision=2 |
| `CAS-02-bump-then-migrate` | migrateRecord | ready-def01 + live v1 + bump | ok；003 get live schema=2；新 ref scan `olderCount=0` |
| `NEG-01-getLive-absent` | getLive | empty | `APP_DATA_COLLECTION_NOT_FOUND` |
| `NEG-02-getLive-extra` | getLive | ready-def01 | 非 ExactRef 形状 → `APP_DATA_COLLECTION_INVALID` |
| `REC-01-migrate-replay` | migrateRecord | CAS-02 后再同 key | 原 live schema=2；revision 不增 |

#### 0.6.10 ACT-ITEM-27-006-G isolate/repair `getLive`

本小节把 006 `isolate` / `scan` / `applyFence` 与 006-C `repair` 的 collection 闸换成 `getLive`。不改 FX-011 / FX-014。不改 isolate 的 older/newer 语义。

##### 选定

| 选择 | 裁决 |
|---|---|
| `collections.get` on isolate/repair/scan | **换成** `getLive` |
| older isolate after bump | 仍 `APP_DATA_MIGRATION_REQUIRED`，**不是** `COLLECTION_NOT_FOUND` |
| 同版本 corrupt isolate（未 bump） | 仍 quarantined |
| 改 FX-011 / FX-014 | **禁止** |
| 005 / 007 | **out of scope** |

##### 控制顺序

1. `requireReadyCollection` / repair 闸调 `collections.getLive`。deps Pick 含 `getLive`。
2. 其余步骤逐字 §0.6.3 / §0.6.6 / §0.6.7。
3. bump 后 stale collection revision 不再挡 isolate/repair/scan。

##### `FX-ITEM-27-026`

路径：`packages/sdk/test/item-27/fixtures/isolate-get-live-v1.json`。`fixtureId==="FX-ITEM-27-026"`。root 恰好 `schemaVersion,fixtureId,cases`。

| id | op | given | expected |
|---|---|---|---|
| `CAS-01-isolate-before-bump` | isolate | ready-def01 + 同版本 corrupt | ok quarantined |
| `NEG-01-isolate-older-after-bump` | isolate | ready-def01 + live v1 + bump | `APP_DATA_MIGRATION_REQUIRED`；仍 live v1；不是 `NOT_FOUND` |
| `NEG-02-repair-after-bump` | repair | isolate 后再 bump | `APP_DATA_MIGRATION_REQUIRED`；仍 quarantined |
| `NEG-03-isolate-extra` | isolate | ready-def01 + corrupt | extra → `APP_DATA_RECORD_INVALID` |
| `REC-01-isolate-replay` | isolate | CAS-01 后再同 key | 原 quarantined；revision 不增 |

### 0.7 ACT-ITEM-27-007 export inventory（第一刀）

本小节冻结只读 export inventory。不写 ResultResource、不加密正文、不 import、不 purge、不创建 Operation。完整 encrypted bundle / key-first purge 归后继刀。

#### 0.7.0 选定

| 选择 | 裁决 |
|---|---|
| ResultResource / encrypted body | **out of scope**。本刀只返回内存 manifest |
| import / purge / key destroy | **out of scope** |
| Operation | **out of scope** |
| metadata/body 原文 | **禁止**进入 manifest |
| Host `app-data@1` | **禁止** |

#### 0.7.1 Factory / surface

```ts
interface AppDataExportInventoryInputV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly limit: number;
  readonly cursor?: string;
}

interface AppDataExportInventoryEntryV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly state: "live" | "tombstone" | "quarantined";
  readonly recordFingerprint: AppDataDigest;
  readonly recordSchemaVersion: AppDataSchemaVersion;
}

interface AppDataExportInventoryReceiptV1 {
  readonly schemaVersion: 1;
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly definitionFingerprint: AppDataDigest;
  readonly recordSchemaVersion: AppDataSchemaVersion;
  readonly entries: readonly AppDataExportInventoryEntryV1[];
  readonly exportedCount: number;
}

interface AppDataPortabilityServiceDepsV1 {
  readonly owner: OwnerScope;
  readonly runtimeInstanceId: string;
  readonly store: AtomicStorePort;
  readonly collections: Pick<AppDataCollectionRegistryServiceV1, "get" | "inspect">;
}

interface AppDataPortabilityServiceV1 {
  exportInventory(
    input: AppDataExportInventoryInputV1,
  ): Promise<AppDataApplicationResult<AppDataExportInventoryReceiptV1>>;
}

function createAppDataPortabilityService(
  input: AppDataPortabilityServiceDepsV1,
): AppDataPortabilityServiceV1;
```

构造闭集恰好四字段。无 clock（只读）。不进入 `@prologue/sdk`。

#### 0.7.2 控制顺序

1. closed-read。闭集 `collectionRef,limit`，可选 `cursor`。extra → `APP_DATA_RECORD_INVALID`，`issue.path="/<redacted>"`。
2. `collections.get`：规则同 §0.6.3 scan 步骤 2（含 metadata-only）。
3. `limit` 与 003 相同。一次 `store.list`，同一 query fingerprint。
4. 页内同 collectionId 的 live/tombstone/quarantined **都进入** manifest（与 003 list 丢弃 quarantined 不同：export 必须能点名隔离对象，但不带 metadata/issues 原文）。
5. 每条只抄 `recordRef` / `state` / `recordFingerprint` / `recordSchemaVersion`。禁止 metadata、secureBody、issues、owner、绝对路径。
6. `store.commit=0`。decode/Host 故障 → `APP_DATA_RECONCILIATION_REQUIRED`。

#### 0.7.3 `FX-ITEM-27-012`

路径：`packages/sdk/test/item-27/fixtures/export-inventory-v1.json`。007 第一刀专用。禁止改 `portability.json`（仍留给全量 007）。禁止 UNCOMPUTED / 发明 hex。

`fixtureId` 字面 `FX-ITEM-27-012`。root 恰好 `schemaVersion,fixtureId,cases`。

| id | given | expected |
|---|---|---|
| `CAS-01-export-live` | ready-def01 + 一条 live | ok；`exportedCount=1`；`state=live`；无 metadata 键；`store.commit=0` |
| `CAS-02-export-tombstone` | live 后 delete | ok；一条 `tombstone` |
| `CAS-03-export-quarantined` | 006 isolate 后 | ok；一条 `quarantined`；无 issues 键 |
| `NEG-01-extra-key` | extra own key | `APP_DATA_RECORD_INVALID` |
| `NEG-02-absent-collection` | 缺 collection | `APP_DATA_COLLECTION_NOT_FOUND` |
| `NEG-03-cross-owner` | 跨 owner | 同形 `APP_DATA_COLLECTION_NOT_FOUND` |

#### 0.7.4 ACT-ITEM-27-007-B import metadata（第二刀）

本小节冻结 metadata-only Memory import。不写 ResultResource、不加密正文、不 purge、不创建 Operation。完整 encrypted bundle / key-first purge 仍归后继刀。

##### 0.7.4.0 选定

| 选择 | 裁决 |
|---|---|
| ResultResource / encrypted body | **out of scope** |
| purge / key destroy | **out of scope** |
| Operation | **out of scope** |
| Host `app-data@1` | **禁止** |
| 007-A 四字段 factory | **保持兼容**。`exportInventory` 不需要新字段 |

##### 0.7.4.1 Factory / surface

```ts
interface AppDataImportMetadataEntryV1 {
  readonly recordId: string;
  readonly metadata: unknown;
}

interface AppDataImportMetadataInputV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly idempotencyKey: string;
  readonly entries: readonly AppDataImportMetadataEntryV1[];
}

interface AppDataImportMetadataRecordReceiptV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly revision: AppDataRevision;
  readonly recordFingerprint: AppDataDigest;
}

interface AppDataImportMetadataReceiptV1 {
  readonly schemaVersion: 1;
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly importedCount: number;
  readonly records: readonly AppDataImportMetadataRecordReceiptV1[];
}
```

`AppDataPortabilityServiceDepsV1` 追加可选：

```ts
readonly batches?: Pick<AppDataBatchServiceV1, "commit">;
readonly fence?: AppDataCompatibilityFencePortV1;
```

`AppDataPortabilityServiceV1` 追加 `importMetadata(input): Promise<AppDataApplicationResult<AppDataImportMetadataReceiptV1>>`。不进入 `@prologue/sdk`。

##### 0.7.4.2 控制顺序

1. closed-read。闭集 `collectionRef,idempotencyKey,entries`。extra → `APP_DATA_RECORD_INVALID`，`issue.path="/<redacted>"`。
2. `entries` 为 dense array；长度闸与 005 相同（`1..maxBatchMutations`，映射后由 `batches.commit` 再验一次亦可）。每项闭集恰好 `recordId,metadata`。出现 `owner` / `appId` / `secureBody` / `collectionRef` / extra → `APP_DATA_IMPORT_INCOMPATIBLE`。
3. `collections.get`：规则同 §0.7.2 步骤 2；`dataClass !== "metadata"` → `APP_DATA_IMPORT_INCOMPATIBLE`。
4. 若注入 `fence`，在 `batches.commit` 之前 `assertWritable`。失败原样返回。
5. 缺 `batches` → `APP_DATA_BATCH_UNSUPPORTED`。禁止逐条 `store.commit`。
6. 映射为 005 `kind:"create"` mutations，调用 `batches.commit({ collectionRef, idempotencyKey, mutations })`。005 的 schema / CAS / idempotency / unsupported / reconciliation 错误原样返回。
7. 成功 receipt 只抄 `recordRef` / `revision` / `recordFingerprint` / `importedCount`。禁止 metadata、secureBody、issues、owner、绝对路径。

##### 0.7.4.3 `FX-ITEM-27-017`

路径：`packages/sdk/test/item-27/fixtures/import-metadata-v1.json`。007-B 专用。禁止改 `export-inventory-v1.json` / `portability.json`。禁止 UNCOMPUTED / 发明 hex。

`fixtureId` 字面 `FX-ITEM-27-017`。root 恰好 `schemaVersion,fixtureId,cases`。

| id | given | expected |
|---|---|---|
| `CAS-01-import-one` | ready-def01 + 一条 metadata | ok；`importedCount=1`；无 metadata 键 |
| `CAS-02-import-two` | ready-def01 + 两条 | ok；`importedCount=2`；atomic（失败时两条都不在） |
| `CAS-03-replay` | CAS-01 同 key | 原 receipt；revision 不增 |
| `NEG-01-extra-key` | extra own key | `APP_DATA_RECORD_INVALID` |
| `NEG-02-owner-remap` | entry 含 `owner` | `APP_DATA_IMPORT_INCOMPATIBLE` |
| `NEG-03-batch-missing` | 不注入 batches | `APP_DATA_BATCH_UNSUPPORTED`；`store.commit=0` |
| `NEG-04-existing` | 已有同 id live | `APP_DATA_REVISION_CONFLICT` 或 005 同等冲突码；不覆盖 |

#### 0.7.5 ACT-ITEM-27-007-C purge metadata headers（第三刀）

本小节冻结 metadata header 物理删除。不写 ResultResource、不毁 key、不把 collection 推入 Domain `purging/purged`、不创建 Operation。key-first / Admin 终态仍归后继刀。

##### 0.7.5.0 选定

| 选择 | 裁决 |
|---|---|
| ResultResource / encrypted body | **out of scope** |
| collection Admin `purging/purged` | **out of scope**（002 不写 delete） |
| key destroy | **N/A**。metadata 无 key；receipt `keyDestroyed=true` |
| Operation | **out of scope** |
| Host `app-data@1` | **禁止** |
| 005 batch | **不能**表达 `value=null`；本刀直接 `store.commit(null)` |

##### 0.7.5.1 Factory / surface

```ts
interface AppDataPurgeHeadersRecordInputV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
}

interface AppDataPurgeHeadersInputV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly idempotencyKey: string;
  readonly records: readonly AppDataPurgeHeadersRecordInputV1[];
}

interface AppDataPurgeHeadersRecordReceiptV1 {
  readonly recordRef: ExactRef<"app-data-record">;
  readonly previousRevision: AppDataRevision;
}

interface AppDataPurgeHeadersReceiptV1 {
  readonly schemaVersion: 1;
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly keyDestroyed: true;
  readonly cleanup: "complete";
  readonly purgedCount: number;
  readonly records: readonly AppDataPurgeHeadersRecordReceiptV1[];
}
```

`AppDataPortabilityServiceV1` 追加 `purgeHeaders(input): Promise<AppDataApplicationResult<AppDataPurgeHeadersReceiptV1>>`。不进入 `@prologue/sdk`。deps 不新增强制字段。

##### 0.7.5.2 控制顺序

1. closed-read。闭集 `collectionRef,idempotencyKey,records`。extra → `APP_DATA_RECORD_INVALID`，`issue.path="/<redacted>"`。
2. `records` 为 dense array，长度 `1..min(200, maxBatchMutations)`。每项闭集恰好 `recordRef,expectedRevision`。extra / owner / appId → `APP_DATA_RECORD_INVALID`。重复 `recordRef.id` → `APP_DATA_RECORD_INVALID`。
3. `collections.get`：规则同 §0.7.2 步骤 2（含 metadata-only → `APP_DATA_RECORD_INVALID`）。
4. 若注入 `fence`，在任何 `store.commit` 之前 `assertWritable`。失败原样返回，commit=0。
5. **预检（commit=0）：** 对每条 `store.get`。缺行 → `APP_DATA_RECORD_NOT_FOUND`。`envelope.collectionRef.id` 不同 → `APP_DATA_RECORD_INVALID`。`envelope.ref.revision !== expectedRevision` → `APP_DATA_REVISION_CONFLICT`。live 与 application tombstone / quarantined **都允许**（本刀清 header，不要求 live）。
6. **重放闸：** 若全部 `get===null`，跳过预检失败，直接走步骤 7 的 idempotent `commit(null)`。任一条 ledger 未命中且 Store `NOT_FOUND` → `APP_DATA_RECORD_NOT_FOUND`。
7. 逐条 `store.commit({ owner, kind: app-data-record, id, expectedRevision, value: null, codec, idempotencyKey: derived, inputFingerprint })`。item key 前缀字面 `prologue-app-data-purge-header-item-v1\0` + 命令 `idempotencyKey` + `\0` + recordId。fingerprint 用 `computeAtomicCommitFingerprint`。禁止 005 `kind:"delete"` 冒充（那只写 application tombstone）。
8. 任一条 commit 抛未知 / `STORAGE_*` → `APP_DATA_PURGE_UNCERTAIN`。不得返回 `cleanup=complete`。
9. 成功 receipt：`keyDestroyed=true`，`cleanup="complete"`，`purgedCount=records.length`，每条只抄 `recordRef`（id + 预检 revision）与 `previousRevision`。禁止 metadata/body/issues/owner。随后 `get` 必须为 null。

##### 0.7.5.3 `FX-ITEM-27-018`

路径：`packages/sdk/test/item-27/fixtures/purge-headers-v1.json`。007-C 专用。禁止改 012/017 fixture。禁止 UNCOMPUTED / 发明 hex。

`fixtureId` 字面 `FX-ITEM-27-018`。root 恰好 `schemaVersion,fixtureId,cases`。

| id | given | expected |
|---|---|---|
| `CAS-01-purge-live` | ready-def01 + 一条 live | ok；`purgedCount=1`；`keyDestroyed=true`；`cleanup=complete`；之后 get=null |
| `CAS-02-purge-tombstone` | live 后 003 delete | ok；application tombstone 也被物理删掉；export 不再列出 |
| `CAS-03-replay` | CAS-01 同 key | 原 receipt；get 仍 null |
| `NEG-01-extra-key` | extra own key | `APP_DATA_RECORD_INVALID` |
| `NEG-02-absent` | 缺 record | `APP_DATA_RECORD_NOT_FOUND`；commit=0 |
| `NEG-03-revision` | expectedRevision 错 | `APP_DATA_REVISION_CONFLICT`；行仍在 |
| `NEG-04-cross-collection` | record 属于别的 collection id | `APP_DATA_RECORD_INVALID`；行仍在 |

#### 0.7.6 ACT-ITEM-27-007-D portability `getLive`

本小节把 007 `exportInventory` / `importMetadata` / `purgeHeaders` 的 collection 闸换成 `getLive`。不改 FX-012/017/018。

##### 选定

| 选择 | 裁决 |
|---|---|
| `collections.get` on export/import/purge | **换成** `getLive` |
| FX-012/017/018 | **禁止改** |
| ResultResource / 008 | **out of scope** |

##### 控制顺序

1. `requireReadyMetadataCollection*` 调 `collections.getLive`。deps Pick 含 `getLive`。
2. **import / purge 的 fence** 用 live snapshot 的 `collectionRef`。**import 调 005 `commit`** 也传该 live ref（005 本刀仍 `get` exact-ref；不改 005 产品文件）。
3. 其余步骤逐字 §0.7.2 / §0.7.4.2 / §0.7.5.2。
4. bump 后 stale collection revision 不再 `COLLECTION_NOT_FOUND`。

##### `FX-ITEM-27-027`

路径：`packages/sdk/test/item-27/fixtures/portability-get-live-v1.json`。`fixtureId==="FX-ITEM-27-027"`。

| id | op | given | expected |
|---|---|---|---|
| `CAS-01-export-after-bump` | exportInventory | ready-def01 + live v1 + bump | stale collectionRef export ok；`exportedCount=1` |
| `CAS-02-purge-after-bump` | purgeHeaders | 同上 | stale ref purge ok；之后 get=null |
| `NEG-01-import-v1-metadata` | importMetadata | ready-def01 升到 v2 | 缺 `migrated` → `APP_DATA_RECORD_INVALID` 或同等 schema 闸；不是 `NOT_FOUND` |
| `NEG-02-extra-key` | exportInventory | extra | `APP_DATA_RECORD_INVALID` |

### 0.8 ACT-ITEM-27-008-A Memory-only `AppDataCommitPort`

本小节冻结 **Memory 门面**。Host adapter / Rust / `app-data@1` **N/A**。不把 `WO-ITEM-27-008` 整页标 ready。不进入 `@prologue/sdk`。

§3 `CTR-ITEM-27-005` 的四方法草稿在本刀收窄为：`commitRecord` 是 003 create/update/delete 的 tagged union；`commitBatch` 转发 005；`scan` 转发 006 一页 receipt（**不是** `AsyncIterable`）；`quarantine` 转发 006 `isolate`。无新持久化语义。

#### 0.8.0 选定

| 选择 | 裁决 |
|---|---|
| Host adapter / Rust / `app-data@1` | **N/A**。`hostAdapter` 字面 `"unavailable"` |
| `AsyncIterable` scan / undecodable lax scan | **out of scope** |
| 改 003/005/006 产品文件 | **禁止** |
| public / composition / Operation | **out of scope** |
| 008 / 009 整页 | **禁止标 ready** |

#### 0.8.1 Surface

```ts
type AppDataCommitHostAdapterV1 = "unavailable";

type AppDataRecordCommitInputV1 =
  | Readonly<{ kind: "create" } & AppDataRecordCreateInputV1>
  | Readonly<{ kind: "update" } & AppDataRecordUpdateInputV1>
  | Readonly<{ kind: "delete" } & AppDataRecordDeleteInputV1>;

interface AppDataCommitPortV1 {
  readonly hostAdapter: AppDataCommitHostAdapterV1;
  commitRecord(
    input: AppDataRecordCommitInputV1,
  ): Promise<AppDataApplicationResult<AppDataRecordMutationReceiptV1>>;
  commitBatch(
    input: AppDataBatchCommitInputV1,
  ): Promise<AppDataApplicationResult<AppDataAtomicBatchReceiptV1>>;
  scan(
    input: AppDataCompatibilityScanInputV1,
  ): Promise<AppDataApplicationResult<AppDataCompatibilityScanReceiptV1>>;
  quarantine(
    input: AppDataIsolateInputV1,
  ): Promise<AppDataApplicationResult<AppDataIsolateReceiptV1>>;
}

function createMemoryAppDataCommitPort(
  input: AppDataMemoryCommitPortDepsV1,
): AppDataCommitPortV1;
```

`AppDataMemoryCommitPortDepsV1` 闭集恰好 `records,batches,compatibility`。`records` Pick `create|update|delete`；`batches` Pick `commit`；`compatibility` Pick `scan|isolate`。extra / missing / 非对象 → throw `RUNTIME_OPTIONS_INVALID`。禁止 Host / store / clock / `secureContent` 字段。

路径：`packages/sdk/src/app-data/ports/app-data-commit-port.ts`、`packages/sdk/src/app-data/adapters/memory-app-data-commit-port.ts`。

#### 0.8.2 控制顺序

1. factory closed-read deps。返回 frozen port；`hostAdapter==="unavailable"`。
2. `commitRecord` closed-read：必有 `kind` ∈ `create|update|delete`。extra → `APP_DATA_RECORD_INVALID`。其余字段分别按 003 create/update/delete 闭集（`kind` 额外允许）。派发到对应 003 方法，原样返回。
3. `commitBatch` / `scan` / `quarantine` 原样转发 005 `commit` / 006 `scan` / 006 `isolate`。
4. 本刀 **零** `store.commit` / `commitAtomic` / `beginStage` 直连。未知结果仍由下游映射。

#### 0.8.3 `FX-ITEM-27-031`

路径：`packages/sdk/test/item-27/fixtures/memory-commit-port-v1.json`。`fixtureId==="FX-ITEM-27-031"`。root 恰好 `schemaVersion,fixtureId,cases`。禁止改 FX-002/009/011。

| id | op | given | expected |
|---|---|---|---|
| `CAS-01-commit-record-create` | commitRecord create | ready-def01 | ok live rev1；`hostAdapter=unavailable` |
| `CAS-02-commit-batch` | commitBatch 一条 create | ready-def01 | ok；`mutationCount=1` |
| `CAS-03-scan-healthy` | scan | CAS-01 之后 | ok；`healthyCount=1` |
| `NEG-01-quarantine-healthy` | quarantine | CAS-01 的 healthy live | `APP_DATA_RECORD_INVALID`；仍 live |
| `NEG-02-extra-commit-record` | commitRecord extra | ready-def01 | `APP_DATA_RECORD_INVALID` |

### 0.8.4 ACT-ITEM-27-008 production metadata atomic-batch adapter

本节冻结 `WO-ITEM-27-008` revision 3 的source-internal production adapter；revision 1 fresh review=`REJECT 0/5/1`，revision 2 scoped correction review=`ACCEPT 0/0/0`，revision 3只把既有batch sink登记到AppData semantic family并删除无效physical delegation，ownership first/correction review=`REJECT 0/2/0 → ACCEPT 0/0/0`，implementation first/correction review=`REJECT 0/1/0 → ACCEPT 0/0/0`，当前=`ready/done/accepted`。foreign producer `WO-ITEM-02-044` 已 `done/accepted`：hidden generic batch companion、`storage.atomic-batch@1`、唯一`atomic_batch_v1` command、ACL、Tauri/Rust transaction、durable one-batch ledger与read-only inspection均归ITEM-02。本切片只适配005现有Port，不创建`app-data@1`，不改Host/Rust或公开入口。

#### 0.8.4.0 选定

| 选择 | 裁决 |
|---|---|
| application Port | 保持`AppDataAtomicHeaderCommitPortV1`逐字不变；inspection不加进旧Port |
| capability truth | 只由`validateHostManifest`验证后的exact `storage.atomic-batch@1`及唯一command决定；禁止从symbol/property existence推断 |
| transaction / Clock / ledger | 全部委派ITEM-02 hidden companion；adapter不接收Clock，不建table、journal、ledger或第二writer |
| uncertain commit | 投影旧`unknown`，由005映射`APP_DATA_RECONCILIATION_REQUIRED`；commit路径自动inspect/retry/repair=`0` |
| public / composition / secure | `runtime.appData`、package subpath、Operation/event/public recovery、secure/mixed batch与009装配均out of scope |

#### 0.8.4.1 Surface

路径：`packages/sdk/src/app-data/adapters/atomic-batch-host-adapter.ts`。

```ts
type AppDataAtomicHeaderInspectionV1 =
  | Readonly<{ status: "not_committed" }>
  | Readonly<{ status: "committed"; items: readonly StoreCommitReceipt[] }>
  | Readonly<{ status: "conflict" }>
  | Readonly<{ status: "reconciliation" }>;

interface HostAppDataAtomicHeaderAdapterV1 {
  readonly commitPort: AppDataAtomicHeaderCommitPortV1;
  inspectAtomic(
    input: AppDataAtomicHeaderBatchV1,
  ): Promise<AppDataAtomicHeaderInspectionV1>;
}

function createHostAppDataAtomicHeaderAdapterV1(input: Readonly<{
  store: AtomicStorePort;
  hostManifest: HostCapabilityManifest;
}>): HostAppDataAtomicHeaderAdapterV1;
```

factory deps闭集恰好`store,hostManifest`。第一步直接调用accepted `validateHostManifest`；其失败保持safe `HOST_MANIFEST_INVALID | HOST_PROTOCOL_INCOMPATIBLE | HOST_COMMAND_MISSING`三码，不重写、不带raw cause。其余malformed deps或store descriptor为`RUNTIME_OPTIONS_INVALID`。validated manifest缺少batch capability时，factory返回`commitPort.capability="unavailable"`且不得读取hidden symbol；005正常路径先返回`APP_DATA_BATCH_UNSUPPORTED`。若source-internal caller直接调用unavailable `commitAtomic`，它不读取input并reject fresh `HOST_CAPABILITY_MISSING`；`inspectAtomic`不读取input并稳定`reconciliation`，两者symbol/codec/Clock/Host/state effect=0。capability存在时，factory只接受store上的own non-enumerable/non-writable/non-configurable `ATOMIC_BATCH_STORE` data descriptor；value必须frozen且own keys恰好`commitBatch,inspectBatch`，两者为data function。两方法一次capture/bind，之后不再读取caller object；missing/extra/accessor/proxy throw/explicit undefined均同步fail closed且effect=0。

#### 0.8.4.2 Snapshot 与 identity

每次available commit/inspect都重新closed snapshot调用输入：root恰好`owner,items`；items为dense `Array.prototype`，长度`1..100`且ID唯一；item恰好`id,expectedRevision,value,inputFingerprint,idempotencyKey`。先验证全部item的用户`idempotencyKey`字节相同，再选择唯一common key，禁止只取第一项。

kind固定`app-data-record`，codec固定`app-data-record-envelope-v1@1`。adapter先用accepted `validateAppDataRecordEnvelopeV1`取得detached frozen envelope，并额外绑定：`value.owner`与batch owner逐字段相同；`value.ref.id===item.id`且`value.ref.revision===expectedRevision+1`；全部`value.collectionRef`逐字段相同；state只允许`live|tombstone`，live必须`secureBody.presence="absent"`，tombstone的`lastLiveRef.id===item.id`且`lastLiveRef.revision===expectedRevision`；quarantined/secure/mixed拒绝。随后用accepted codec重算canonical value digest，以`computeAtomicCommitFingerprint`重算并byte-equal验证每个ordinary item fingerprint，最后以`hashAtomicBatchCommitIdentity`对ordered digest-only items生成batch fingerprint。任何owner/envelope/revision/key/fingerprint或绑定错误均在hidden companion、Clock与state effect前`RUNTIME_OPTIONS_INVALID`。adapter不采Clock；commit Clock只由Host companion拥有，inspection无Clock。

#### 0.8.4.3 Commit 映射

adapter恰好调用一次captured `commitBatch`，不调用ordinary `store.commit`：

- `committed`：closed验证batch receipt exact keys/schema/fingerprint与item count/order；每项receipt exact验证ref三键、kind/id、`ref.revision===revision`、`previousRevision===expectedRevision`、`revision===expectedRevision+1`、ordinary fingerprint与value digest；通过后投影fresh frozen旧`{status:"ok",items:StoreCommitReceipt[]}`。owner由同一batch identity与Host ledger绑定，`ExactRef`没有owner字段。
- `revision_conflict`：closed验证conflict id属于prepared batch、currentRevision canonical且`currentRevision!==该item.expectedRevision`，再投影旧`{status:"conflict",recordId,currentRevision}`；matching expected或其他relation为unknown。
- stable `IDEMPOTENCY_CONFLICT`：只在foreign error的`code`为own enumerable data descriptor且字面exact时新建fresh safe同码error；getter/proxy/其他error一律unknown，raw error/cause全部丢弃。
- 其他throw、malformed或relation不完整：折叠为旧`{status:"unknown"}`；不得在commit路径inspect、retry、逐条fallback、repair或补偿删除。

#### 0.8.4.4 显式只读 inspection

`inspectAtomic`从同一frozen batch生成digest-only `AtomicBatchInspectInput`并恰好调用一次captured `inspectBatch`。`absent.current`必须dense、与prepared items等长同序且row exact `id,fact`：expectedRevision=0时fact exact`{kind:"absent"}`；expectedRevision>0时fact exact live、revision等于expected、codec ID/version等于AppData codec且valueDigest canonical，才映射`not_committed`。matching `committed`必须通过与commit相同的receipt relation；exact`{kind:"conflict"}`映射`conflict`；wrong count/order/id/fact、tombstone、throw、unsupported、malformed或relation不完整均`reconciliation`。inspection不写、不采Clock、不调用commit、不repair；`not_committed`也不自动retry。重启后调用方只有持有同一prepared batch才能显式inspection。

#### 0.8.4.5 `FX-ITEM-27-037`

路径：`packages/sdk/test/item-27/fixtures/host-atomic-batch-adapter-v1.json`，fixture ID=`FX-ITEM-27-037`。字面行至少覆盖：available committed两行；manifest absent的005 unsupported、direct commit `HOST_CAPABILITY_MISSING`与inspection reconciliation且input/symbol/codec/call=0；manifest invalid/protocol incompatible/missing command三码；hidden descriptor missing/extra/accessor；empty/sparse/101/duplicate ID、不同per-item key、malformed/mismatched fingerprint前置拒绝；envelope owner/id/revision/collection misbinding、quarantined、live secureBody present、tombstone lastLiveRef mismatch均companion=0；same-key exact replay；same-key different-input conflict；CAS conflict零partial write；tainted idempotency error重建fresh safe error；commit receipt loss/malformed/matching-expected conflict返回unknown且inspect=0；explicit inspect正向三态及wrong count/order/id/pre-state fact/tombstone/receipt/reject→reconciliation；restart terminal replay；different-key same-CAS并发一winner一conflict；error redaction。

本切片完成最多证明adapter `internal_implemented`。`CTR-ITEM-27-008`的Operation/Attempt/event/public recovery handle、APP-02整体、secure/mixed batch、migration/portability、Runtime/Mock/public consumer、clean tarball与`consumer_proven`均保持未关闭。

### 0.9.1 ACT-ITEM-27-009-A source-internal application module

本小节冻结内部装配 factory。不进入 `@prologue/sdk`，不写 `composition/app-data-module.ts`，不装配 SecureContent（缺 Host port）。

#### 0.9.1.0 选定

| 选择 | 裁决 |
|---|---|
| public / API Report | **out of scope** |
| Operation / 27-008 | **out of scope** |
| SecureContent | **out of scope**（本刀不注入 Host port） |
| 002–007 产品文件 | **只调用，不改** |

#### 0.9.1.1 Surface

```ts
interface AppDataApplicationModuleDepsV1 {
  readonly owner: OwnerScope;
  readonly runtimeInstanceId: string;
  readonly store: AtomicStorePort;
  readonly clock: ClockPort;
  readonly attachments: ExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>;
  readonly fence?: AppDataCompatibilityFencePortV1;
}

interface AppDataApplicationModuleV1 {
  readonly collections: AppDataCollectionRegistryServiceV1;
  readonly records: AppDataRecordServiceV1;
  readonly batches: AppDataBatchServiceV1;
  readonly compatibility: AppDataCompatibilityServiceV1;
  readonly portability: AppDataPortabilityServiceV1;
  readonly migration: AppDataMigrationServiceV1;
}

function createAppDataApplicationModule(
  input: AppDataApplicationModuleDepsV1,
): AppDataApplicationModuleV1;
```

#### 0.9.1.2 控制顺序

1. closed-read deps。必选 `owner,runtimeInstanceId,store,clock,attachments`。可选 `fence`。extra/missing → throw `RUNTIME_OPTIONS_INVALID`。
2. `createAppDataCollectionRegistryService`。
3. `createMemoryAppDataAtomicHeaderCommit({ store, capability:"available" })`。
4. `createAppDataRecordService` / `createAppDataBatchService` / `createAppDataCompatibilityService` / `createAppDataPortabilityService`（注入 `batches` + 可选 `fence`）。
5. `createAppDataMigrationService({ owner, runtimeInstanceId, store, clock, collections, attachments })`。不注入 `fence`。
6. 返回 frozen 六字段，own enumerable 顺序：`collections,records,batches,compatibility,portability,migration`。无 `secure`。

#### 0.9.1.3 `FX-ITEM-27-020`

**superseded** by §0.9.1.4。009-A 三行不再作为当前验收。

#### 0.9.1.4 `FX-ITEM-27-024`

路径仍是 `packages/sdk/test/item-27/fixtures/application-module-v1.json`。`fixtureId==="FX-ITEM-27-024"`。root 恰好 `schemaVersion,fixtureId,cases`。

| id | given | expected |
|---|---|---|
| `CAS-01-keys-and-vertical` | module | `Object.keys` 六键含 `migration`；register→create→export→purgeHeaders→purgeCollection ok；最后 get collection `NOT_FOUND` |
| `CAS-02-bump-migrate` | module | register v1 + create v1 + 002-C +1 bump + `module.migration.migrateRecord` ok；`from=1,to=2` |
| `NEG-01-extra-dep` | extra own key | factory throw `RUNTIME_OPTIONS_INVALID` |
| `NEG-02-missing-store` | 缺 store | factory throw `RUNTIME_OPTIONS_INVALID` |

#### 0.9.1.5 ACT-ITEM-27-009-C optional secure module key

本小节把已验收的 `createAppDataSecureRecordCommitService` 装进 module。不进入 `@prologue/sdk`。不把 009/008 整页标 ready。

##### 选定

| 选择 | 裁决 |
|---|---|
| public / composition / 008 | **out of scope** |
| `secureContent` dep | **可选**。缺省时 `Object.keys` 仍是六键，无 `secure` |
| 注入合法 port | 第七可枚举键 `secure` |
| FX-024 | **禁止改** |
| `write()` | **禁止调用** |

##### Surface

deps 闭集追加可选 `secureContent?: SecureContentHostPort`。module 在注入时多一个 `secure: AppDataSecureRecordCommitServiceV1`。

##### 控制顺序

1. closed-read：可选键现在是 `fence,secureContent`。`secureContent` 若在场，必须是非 null object 且 `beginStage` / `publish` 为 function；否则 throw `RUNTIME_OPTIONS_INVALID`。
2. 无 `secureContent`：步骤同 §0.9.1.2，返回六键。
3. 有 `secureContent`：在六服务之后 `createAppDataSecureRecordCommitService({ owner, runtimeInstanceId, store, clock, collections, secureContent, 可选 fence })`。返回七键，顺序 `collections,records,batches,compatibility,portability,migration,secure`。

##### `FX-ITEM-27-030`

路径：`packages/sdk/test/item-27/fixtures/application-module-secure-v1.json`。`fixtureId==="FX-ITEM-27-030"`。禁止改 `application-module-v1.json`。

| id | given | expected |
|---|---|---|
| `CAS-01-six-keys` | 无 secureContent | `Object.keys` 仍六键；无 `secure` |
| `CAS-02-secure-after-bump` | 注入 port + ready-secure 升到 v2 | 七键；stale ref `module.secure.create` ok；新行 schema=2 |
| `NEG-01-extra-dep` | extra own key | throw `RUNTIME_OPTIONS_INVALID` |
| `NEG-02-bad-port` | `secureContent={}` | throw `RUNTIME_OPTIONS_INVALID` |

#### 0.9.1.6 ACT-ITEM-27-009-D optional memory commit

本小节把已验收的 `createMemoryAppDataCommitPort` 装进 module。不进入 `@prologue/sdk`。不把 009/008 整页标 ready。

##### 选定

| 选择 | 裁决 |
|---|---|
| public / composition / 008 Host | **out of scope** |
| `memoryCommit` dep | **可选**。仅字面 `true` |
| 缺省键集 | **不变**（无 `commit`） |
| FX-024 / FX-030 | **禁止改** |

##### 控制顺序

1. closed-read：可选键现在是 `fence,secureContent,memoryCommit`。`memoryCommit` 若在场，必须是 `true`；否则 throw `RUNTIME_OPTIONS_INVALID`。
2. 无 `memoryCommit`：步骤同 §0.9.1.2 / §0.9.1.5。
3. `memoryCommit===true`：在已装配服务之后 `createMemoryAppDataCommitPort({records,batches,compatibility})`。追加可枚举键 `commit`。顺序：六键，若有 `secure` 则在 `migration` 后，最后 `commit`。
4. `module.commit.hostAdapter==="unavailable"`。

##### `FX-ITEM-27-032`

路径：`packages/sdk/test/item-27/fixtures/application-module-commit-v1.json`。`fixtureId==="FX-ITEM-27-032"`。禁止改 `application-module-v1.json` / `application-module-secure-v1.json`。

| id | given | expected |
|---|---|---|
| `CAS-01-six-keys` | 无 memoryCommit | `Object.keys` 仍六键；无 `commit` |
| `CAS-02-commit-create` | `memoryCommit:true` | 七键末项 `commit`；`commitRecord` create ok；`hostAdapter=unavailable` |
| `NEG-01-bad-flag` | `memoryCommit:false` | throw `RUNTIME_OPTIONS_INVALID` |
| `NEG-02-extra-dep` | extra own key | throw `RUNTIME_OPTIONS_INVALID` |

## 1. Public types

本节与第2节是后继 public facade 的 target surface，不由 ACT-001/002 激活。ACT-002 已提供 raw `JsonSchema` → Domain compiled definition 的单向 compile/validate；WO-009 不得让 public raw input 直达 Domain reducer。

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

ACT-003 application 切片以 §0.3 为准；本条仍是后继 public facade 目标句，不是 003 的 implementation Contract。

### CTR-ITEM-27-004 — Secure body/header commit

ACT-004 以 §0.4 为准。Secure body 只走 `beginStage`（不是 `write()`）；未发布不可 `authorizeUse`；header 与 exact `SecureContentRef` 一次 CAS 可见后 `publish` 同 revision。header 前崩溃只留 orphan。无法证明 header 时返回 `APP_DATA_RECONCILIATION_REQUIRED`，不建 Operation、不 append event、不得重写 body 或创建第二 record。ResultResource 不在本条。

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

ACT-005 第一刀以 §0.5 为准：只做 metadata collection 的 application `commit` + 窄 `AppDataAtomicHeaderCommitPortV1`。不得实现本条 `AppDataCommitPort`（scan/quarantine/Host adapter 归 ACT-008）。不得逐条 `AtomicStorePort.commit` 冒充 batch。

ACT-003 不得发明或等待本 Port。record 单行 CAS 走 §0.3 generic `AtomicStorePort`。

### CTR-ITEM-27-006 — Schema migration

Migration 是有 lease/fence 的 Operation。每一步输入 exact source/target schema 与 attachment fingerprint，输出逐 record receipt、quarantine refs 和 collection version commit。迁移器必须 deterministic/idempotent；同一 record 只从一个完整 version 迁到下一个。坏 record 可隔离，但是否允许 collection 以 `ready_with_quarantine` 开放由 migration policy 预先冻结，不能运行时猜测。

ACT-006 第一刀以 §0.6 为准：只做 compatibility scan 与同版本 corrupt isolate。不得实现本条 Operation/lease/fence，不得调用 migrator，不得半迁移。未知较新 schema fail closed。

ACT-006-E 以 §0.6.8 为准：只做单步 metadata `migrateRecord`。不得实现本条 Operation/lease，不得跑 FX-003 多步 chain，不得改 002 collection schema，不得把 008/009 标 ready。

ACT-006-F 以 §0.2.7 / §0.6.9 为准：`getLive` 按 id 取 live；`migrateRecord` 改走 `getLive`。不得改 `get` exact-ref，不得改 Admin `query.get`。

### CTR-ITEM-27-007 — Export/import/purge

Export 输出 versioned manifest 与 encrypted `ResultResourceRef`，列出 collection/schema、record/resource digests、exclusions 和 provenance；不包含 credential、authorized-root grant、Host namespace 或密钥。Import 先全量校验 schema/integrity/owner remap policy，再以 staging + atomic publish 提交。Purge 先销毁 secure body/collection keys，再清理 headers/ciphertext，receipt 区分 `key_destroyed` 与 `cleanup_pending|complete`。

ACT-007 第一刀以 §0.7 为准：只读 `exportInventory` 内存 manifest。不得写 ResultResource、不得 import/purge、不得创建 Operation。

ACT-007 第二刀以 §0.7.4 为准：metadata-only Memory `importMetadata`，复用 005 atomic create。不得写 ResultResource、不得 purge、不得创建 Operation。

ACT-007 第三刀以 §0.7.5 为准：metadata header `purgeHeaders`（`store.commit(null)`）。不得写 ResultResource、不得改 collection Admin 终态、不得创建 Operation。

### CTR-ITEM-27-008 — Operation, event and recovery

所有 mutation/migration/import/export/purge 复用 ITEM-04 Operation/Attempt。公开事件只含 collection/record refs、revision、计数、bytes、state、hash 和 cause/resource refs。terminal replay 不重做 Host write；dispatch 结果未知只由 receipt/fingerprint 对账。

ACT-003 不实现本条：不创建 Operation、不 append event。本条留后继 WO。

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

Errors 只带安全 ref/version/state/count/reason code。ACT-001 起 schema/field issue 允许 structured `issue.code` + bounded redacted `issue.path`（§0.1.5）；`message` exact 等于 code，不回显值、owner、绝对路径或 raw body。后继 public facade 不得把未 redact 的 caller key 投影进错误。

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

### CTR-ITEM-27-014 App-data-class domain（001-A）

`WO-ITEM-27-001-A` 已验收 `classifyAppDataClassV1` 的三字面。不实现 collection reducer、Host 或 008/009 整页。

- **Surface：** `packages/sdk/src/app-data/domain/data-class.ts#classifyAppDataClassV1`。无 public export。
- **输入 / 输出：** closed `{ dataClass }` → frozen `{ dataClass }`。
- **稳定错误：** `APP_DATA_COLLECTION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-27-033`。后继 001 definition parser。
- **版本：** `1`。collection reducer / 008 / 009 整页进入本切片为 breaking。

### CTR-ITEM-27-018 — AppData module-local core topology revision 1

- **Surface：** accepted source-internal `packages/sdk/src/app-data/core/index.ts`。不是 package public export；`@prologue/sdk/app-data` 与 `runtime.appData` 仍 unavailable。
- **输入 / 输出：** WO-ITEM-27-012 accepted 前后的既有函数、类型、error、ExactRef/envelope/receipt shape与调用次数保持原值；只改变 import specifier。core index 精选导出，不使用 `export *`。
- **稳定错误：** 不新增、删除或重映射产品错误码。collection/record/rule-set 既有 AppData 与 Admin adapter 错误保持；Domain malformed ExactRef 仍按既有 issue-path/SHAPE 映射。
- **Mock / 消费方：** Memory commit 仍 `hostAdapter="unavailable"`。测试与 adapter 只消费 core index 或明确 adapter seam；无真实 Host app-data consumer。
- **版本：** topology revision `1`。新增 public export、core 反向 import `kernel/admin` 或 adapters、恢复旧路径 shim均须 Contract review。本 Contract 由 WO-ITEM-27-012 accepted，不得被后继 M2 source 重绑定。

### CTR-ITEM-27-015 Quarantine-policy domain（001-B）

`WO-ITEM-27-001-B` 已验收 `classifyAppDataQuarantinePolicyV1` 的二字面。不实现 quarantine reducer、Host 或 008/009 整页。

- **Surface：** `packages/sdk/src/app-data/domain/quarantine-policy.ts#classifyAppDataQuarantinePolicyV1`。无 public export。
- **输入 / 输出：** closed `{ quarantinePolicy }` → frozen `{ quarantinePolicy }`。
- **稳定错误：** `APP_DATA_COLLECTION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-27-034`。后继 001 definition parser。
- **版本：** `1`。quarantine reducer / 008 / 009 整页进入本切片为 breaking。

### CTR-ITEM-27-016 Record-state domain（001-C）

`WO-ITEM-27-001-C` 已验收 `classifyAppDataRecordStateV1` 的三字面。不实现 record reducer、Host 或 008/009 整页。

- **Surface：** `packages/sdk/src/app-data/domain/record-state.ts#classifyAppDataRecordStateV1`。无 public export。
- **输入 / 输出：** closed `{ state }` → frozen `{ state }`。
- **稳定错误：** `APP_DATA_RECORD_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-27-035`。后继 001 record parser。
- **版本：** `1`。record reducer / 008 / 009 整页进入本切片为 breaking。

### CTR-ITEM-27-017 Collection-state domain（001-D）

`WO-ITEM-27-001-D` 已验收 `classifyAppDataCollectionStateV1` 的 9 字面。不实现 collection reducer、Host 或 008/009 整页。

- **Surface：** `packages/sdk/src/app-data/domain/collection-state.ts#classifyAppDataCollectionStateV1`。无 public export。
- **输入 / 输出：** closed `{ collectionState }` → frozen `{ collectionState }`。
- **稳定错误：** `APP_DATA_COLLECTION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-27-036`。后继 001 collection parser。
- **版本：** `1`。collection reducer / 008 / 009 整页进入本切片为 breaking。

### CTR-ITEM-27-019 — M2 AppData single-record production source

- **Surface：** 013只拥有source-internal `packages/sdk/src/app-data/adapters/m2-app-data-source.ts#createM2AppDataSourceV1` / `M2AppDataSourceV1`。方法闭集恰好 `attachCollection | create | get | replace | delete | query | inspectRecovery | terminalizeRecovery | pruneRecovery`；`batch | migrate | export | import | purge` exact absent。candidate `packages/sdk/src/app-data/public/m2-app-data-runtime.ts`在本revision删除，013不声明module/package public facade、factory、Runtime property或production composition；这些唯一属于`WO-ITEM-01-026`。accepted record service的`create/update/delete`各追加optional call-scoped `AppDataRecordCommitLifecycleObserverV1`第二参数；accepted `createAppDataSecureRecordCommitService`仍是唯一`beginStage → header commit → publish`编排 owner，仅在其dependencies追加缺省关闭的`recoveryObserver?`。M2 source必须消费closed `M2AppDataSecureAvailabilityV1`、用current AppData owner与同一`RecoveryInspectableAtomicStore`构造ITEM-27唯一production tracker，然后恰构造一次secure service并把tracker本身作为`recoveryObserver`直接注入；create/replace复用该实例，禁止per-mutation重建、wrapper/tee observer或第二attempted/acknowledged状态机。factory不接受caller自建tracker/repository或metadata observer。`terminalizeRecovery`只消费tracker key；它必须由source重新取得accepted owner inspections后构造internal proof，不能接受inspection/ref/citation/proof DTO，也不重放product mutation。
- **Policy/Approval applicability：** 逐字消费ITEM-12/02的2026-08-28 amendment。internal AtomicStore、SecureContent stage/publish与recovery checkpoint不是第二授权边界，额外Effect、Policy evaluation、ApprovalRequest与PolicyReceipt均为N/A/0；若调用来自需要授权的Agent/Tool/领域命令，唯一授权链由外层owner在进入本source前完成，ITEM-27不得补签、绕过或伪造authority。直接App-owned且产品Contract不要求审批的CRUD不会仅因调用storage primitive新增审批。owner identity、Host capability/ACL、closed input、CAS/idempotency、secret与recovery门保持不变。
- **输入 / 输出：** `attachCollection` 精确消费 `AppDataCollectionRegisterInputV1` 并返回 `AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1>`；其余 closed DTO 与结果按下方 schema-1 type block。metadata arm只消费 accepted `AppDataRecord*InputV1`；secure arm只消费 accepted `AppDataSecureCreateInputV1` / `AppDataSecureReplaceInputV1`。collection identity只使用 owner签发的 canonical `definitionFingerprint`；调用方不得输入或覆盖 `schemaDigest`。record service从随后实际提交的同一prepared pair构造exact六键`M2AppDataInlineRecoveryV1`，串行await本次调用的observer后才允许一次`store.commit`；source不得读取Store、重跑reducer或重算preimage。mutation返回`M2AppDataMutationResultV1`：success内嵌accepted `AppDataRecordMutationReceiptV1`，ordinary error必须`recovery.absent`，且只有`APP_DATA_RECONCILIATION_REQUIRED`必须携带`recovery.present.request`；metadata/delete为当前调用的inline frozen event，secure只为tracker key。get/query只返回 `AppDataRecordEnvelopeV1` / `StablePage<AppDataRecordEnvelopeV1>`；secure plaintext不得出现在header、output、event、error、recovery DTO或log。
- **稳定错误：** source factory root或`secureRecoveryInspection` dependency closed validation失败同步抛safe `RUNTIME_OPTIONS_INVALID`，不映射成AppData result，且所有side effect=0。factory成功后，operation closed input/arm/data-class invalid → `APP_DATA_RECORD_INVALID`；Host在effect window返回同名字面不据此降级。collection definition/attachment/missing/incompatible → `APP_DATA_COLLECTION_INVALID | APP_DATA_ATTACHMENT_MISSING | APP_DATA_COLLECTION_NOT_FOUND | APP_DATA_COLLECTION_INCOMPATIBLE`；record missing/quarantined/stale/schema-behind → `APP_DATA_RECORD_NOT_FOUND | APP_DATA_RECORD_QUARANTINED | APP_DATA_REVISION_CONFLICT | APP_DATA_MIGRATION_REQUIRED`；same-key different-input → `IDEMPOTENCY_CONFLICT`；cursor invalid → `APP_DATA_CURSOR_INVALID`。只有factory收到validated lifecycle/Host manifest派生的`M2AppDataSecureAvailabilityV1.state="known_not_dispatched"`，且service/tracker/stage/header/publish调用均0，才把其中readiness/capability code映射为`APP_DATA_SECURE_CONTENT_UNAVAILABLE + recovery.absent`；该union刻意不含`HOST_TRANSPORT_UNAVAILABLE`。durable tracker一旦ACK `stage_call | header_call | publish_call | published`，同一调用窗口中的`HOST_TRANSPORT_UNAVAILABLE`、timeout/abort unknown disposition、raw throw、malformed/`HOST_RESPONSE_INVALID`或底层unavailable字面一律返回既有`APP_DATA_RECONCILIATION_REQUIRED + recovery.present`，携带最近ACK lookup；随后只inspect/recover，自动重放为0。`RUNTIME_IDENTITY_REJECTED | AAD_MISMATCH | KEY_NOT_FOUND | STORAGE_CORRUPT`、secure publish revision mismatch以及 recovery `conflict | unknown`同样reconciliation。Atomic header `REVISION_CONFLICT`仅在store明确证明not committed时映射`APP_DATA_REVISION_CONFLICT + recovery.absent`，即使`header_call` tracker fact已经存在也不得升级；不能证明disposition的conflict才reconciliation。只返回 current `AppDataApplicationErrorCode`及其既有retry/recovery；raw callback/Host code/cause、body、schema value、owner、key、SQL、path不得进入safe context。
- **Mock / 消费方：** deterministic Memory/TestKit、FaultHost与production source共用attach、metadata create/replace/delete、record call-scoped observer、secure create/replace、shared get/query、tracker CAS/idempotency/terminalize/prune、phase-aware before/after-commit、restart与concurrency conformance；Memory只证明Contract，不证明SecureContent、Rust atomicity或跨进程durability。metadata observer覆盖absent行为不变、三operation exact event、ACK前commit=0、reject commit=0、before-commit transport→inline→restart `not_committed`、after-commit response-loss→inline→restart `committed`、明确conflict recovery absent与same-key并发capture隔离。secure source覆盖唯一service construction/direct tracker injection、header明确revision conflict在tracker ACK后仍ordinary、publish revision conflict进入reconciliation、successful prune后的fresh tracker forged other-id replay fail closed；四个candidate test只从Admin core index导入registry。`CTR-ITEM-02-030`、`WO-ITEM-02-015-B`、`WO-ITEM-05-022`与Admin checkpoint `054da0ec`均已accepted。revision 15 fresh implementation correction review=`ACCEPT 0/0/0`，状态=`ready/done/accepted`。ITEM-27逐字消费Host recovery owner，不定义Host union、command或byte算法；`WO-ITEM-01-026`仍是唯一production composition/public facade owner。
- **版本：** source schema version `1`、tracker codec/version=`1`、design revision=`15`。revision 10删除013 public facade并为record service新增optional per-call lifecycle observer；revision 11/12闭合12-row owner truth、fixture decoder、terminalize与REC-07；revision 13只纠正其余14项exact boundary/phase oracle；revision 14关闭secure service单实例/direct tracker topology、明确未提交header conflict、prune caller ref binding与四个test Admin core import；revision 15冻结Admin core export accepted checkpoint硬前置。九方法DTO、secure tracker state machine、Host command/capability/ACL/wire或production owner不变。改变方法闭集、factory dependency own-key/companion projection、record lifecycle event/await顺序、DTO discriminant/own-key闭集、`definitionFingerprint` binding、tracker kind/key/record/fingerprint/CAS/terminalize/prune、cursor grammar、secure stage/header/publish顺序、recovery inspection状态闭集或phase-aware错误逐码映射均为breaking；batch/migration/portability/purge与package/public activation不属于本版本且唯一留给01-026。

```ts
type M2AppDataCreateInputV1 =
  | Readonly<{
      schemaVersion: 1;
      mode: "metadata";
      command: AppDataRecordCreateInputV1;
    }>
  | Readonly<{
      schemaVersion: 1;
      mode: "secure";
      command: AppDataSecureCreateInputV1;
    }>;

type M2AppDataReplaceInputV1 =
  | Readonly<{
      schemaVersion: 1;
      mode: "metadata";
      command: AppDataRecordUpdateInputV1;
    }>
  | Readonly<{
      schemaVersion: 1;
      mode: "secure";
      command: AppDataSecureReplaceInputV1;
    }>;

type M2AppDataDeleteInputV1 = Readonly<{
  schemaVersion: 1;
  command: AppDataRecordDeleteInputV1;
}>;

type M2AppDataQueryInputV1 = Readonly<{
  schemaVersion: 1;
  command: AppDataRecordListInputV1;
}>;

type M2AppDataSecureAvailabilityV1 =
  | Readonly<{ schemaVersion: 1; state: "ready" }>
  | Readonly<{
      schemaVersion: 1;
      state: "known_not_dispatched";
      code:
        | "RUNTIME_NOT_READY"
        | "HOST_COMMAND_MISSING"
        | "HOST_CAPABILITY_MISSING"
        | "SECURE_CONTENT_UNAVAILABLE"
        | "CLOCK_UNSAFE";
    }>;

type M2AppDataSecureRecoveryInspectionPortV1 = Readonly<
  Pick<
    MutationRecoveryInspectionPort,
    "inspectSecureStage" | "inspectSecurePublish"
  >
>;

interface M2AppDataSourceDepsV1 {
  readonly owner: OwnerScope;
  readonly runtimeInstanceId: string;
  readonly store: RecoveryInspectableAtomicStore;
  readonly clock: ClockPort;
  readonly attachments: ExecutableAttachmentRegistry<
    "app-data-collection",
    AppDataCollectionCallbackV1
  >;
  readonly secureContent: SecureContentHostPort;
  readonly secureRecoveryInspection: M2AppDataSecureRecoveryInspectionPortV1;
  readonly secureAvailability: M2AppDataSecureAvailabilityV1;
  readonly fence?: AppDataCompatibilityFencePortV1;
}

type M2AppDataInlineRecoveryV1 = Readonly<{
  schemaVersion: 1;
  operation: "metadata_create" | "metadata_replace" | "delete";
  definitionFingerprint: AppDataDigest;
  expectedEnvelope: AppDataRecordEnvelopeV1;
  commandFingerprint: AppDataDigest;
  atomic: AtomicCommitRecoveryInput;
}>;

interface AppDataRecordCommitLifecycleObserverV1 {
  observe(event: M2AppDataInlineRecoveryV1): Promise<void>;
}

type AppDataSecureCommitRecoveryInputV1 =
  | Readonly<{
      schemaVersion: 1;
      operation: "secure_create" | "secure_replace";
      phase: "stage";
      definitionFingerprint: AppDataDigest;
      secureStage: SecureContentStageRecoveryInputV1;
    }>
  | Readonly<{
      schemaVersion: 1;
      operation: "secure_create" | "secure_replace";
      phase: "header_or_publish";
      definitionFingerprint: AppDataDigest;
      expectedEnvelope: AppDataRecordEnvelopeV1;
      commandFingerprint: AppDataDigest;
      atomic: AtomicCommitRecoveryInput;
      secureStage: SecureContentStageRecoveryInputV1;
      securePublish: SecureContentPublishRecoveryInputV1;
    }>;

type AppDataSecureStageReceiptV1 = Awaited<
  ReturnType<SecureContentHostPort["beginStage"]>
>;
type AppDataSecurePublishReceiptV1 = Awaited<
  ReturnType<SecureContentHostPort["publish"]>
>;

type AppDataSecureCommitLifecycleEventV1 =
  | Readonly<{
      schemaVersion: 1;
      boundary: "before_stage";
      recovery: Extract<AppDataSecureCommitRecoveryInputV1, { phase: "stage" }>;
    }>
  | Readonly<{
      schemaVersion: 1;
      boundary: "after_stage_before_header";
      recovery: Extract<
        AppDataSecureCommitRecoveryInputV1,
        { phase: "header_or_publish" }
      >;
      stageReceipt: AppDataSecureStageReceiptV1;
    }>
  | Readonly<{
      schemaVersion: 1;
      boundary: "after_header_before_publish";
      recovery: Extract<
        AppDataSecureCommitRecoveryInputV1,
        { phase: "header_or_publish" }
      >;
      stageReceipt: AppDataSecureStageReceiptV1;
      atomicReceipt: StoreCommitReceipt;
    }>
  | Readonly<{
      schemaVersion: 1;
      boundary: "after_publish";
      recovery: Extract<
        AppDataSecureCommitRecoveryInputV1,
        { phase: "header_or_publish" }
      >;
      stageReceipt: AppDataSecureStageReceiptV1;
      atomicReceipt: StoreCommitReceipt;
      publishReceipt: AppDataSecurePublishReceiptV1;
    }>;

interface AppDataSecureCommitLifecycleObserverV1 {
  observe(event: AppDataSecureCommitLifecycleEventV1): Promise<void>;
}

type M2AppDataRecoveryKeyV1 = Readonly<{
  schemaVersion: 1;
  operation: "secure_create" | "secure_replace";
  idempotencyKey: string;
}>;

type M2AppDataRecoveryTrackerStateV1 =
  | "stage_call"
  | "header_call"
  | "publish_call"
  | "published";

type M2AppDataOwnerCommittedProofV1 = Readonly<{
  schemaVersion: 1;
  key: M2AppDataRecoveryKeyV1;
  owner: OwnerScope;
  trackerRef: ExactRef<"app-data-secure-commit-recovery">;
  bindingFingerprint: AppDataDigest;
  recoveryFingerprint: AppDataDigest;
  definitionFingerprint: AppDataDigest;
  expectedEnvelopeRef: ExactRef<"app-data-record">;
  commandFingerprint: AppDataDigest;
  stageInputFingerprint: AppDataDigest;
  stageReceiptRef: ExactRef<"secure-content">;
  stageReceiptDigest: AppDataDigest;
  stageState: "active";
  atomicInputFingerprint: AppDataDigest;
  atomicReceiptRef: ExactRef<"app-data-record">;
  atomicPreviousRevision: AppDataRevision;
  atomicRevision: AppDataRevision;
  atomicValueDigest: AppDataDigest;
  publishInputFingerprint: AppDataDigest;
  publishReceiptRef: ExactRef<"secure-content">;
  publishReceiptDigest: AppDataDigest;
}>;

type M2AppDataRecoveryTrackerRecordV1 =
  | Readonly<{
      schemaVersion: 1;
      key: M2AppDataRecoveryKeyV1;
      state: "stage_call";
      bindingFingerprint: AppDataDigest;
      recovery: Extract<
        AppDataSecureCommitRecoveryInputV1,
        { phase: "stage" }
      >;
      recoveryFingerprint: AppDataDigest;
    }>
  | Readonly<{
      schemaVersion: 1;
      key: M2AppDataRecoveryKeyV1;
      state: "header_call" | "publish_call";
      bindingFingerprint: AppDataDigest;
      recovery: Extract<
        AppDataSecureCommitRecoveryInputV1,
        { phase: "header_or_publish" }
      >;
      recoveryFingerprint: AppDataDigest;
    }>
  | Readonly<{
      schemaVersion: 1;
      key: M2AppDataRecoveryKeyV1;
      state: "published";
      bindingFingerprint: AppDataDigest;
      recovery: Extract<
        AppDataSecureCommitRecoveryInputV1,
        { phase: "header_or_publish" }
      >;
      terminalProofFingerprint: AppDataDigest;
      recoveryFingerprint: AppDataDigest;
    }>;

type M2AppDataRecoveryTrackerSnapshotV1 = Readonly<{
  schemaVersion: 1;
  ref: ExactRef<"app-data-secure-commit-recovery">;
  record: M2AppDataRecoveryTrackerRecordV1;
}>;

type M2AppDataRecoveryTrackerLoadV1 =
  | Readonly<{ presence: "absent" }>
  | Readonly<{
      presence: "present";
      snapshot: M2AppDataRecoveryTrackerSnapshotV1;
    }>;

type M2AppDataRecoveryTerminalizeInputV1 = Readonly<{
  schemaVersion: 1;
  key: M2AppDataRecoveryKeyV1;
}>;

type M2AppDataRecoveryTrackerTerminalizeInputV1 = Readonly<{
  schemaVersion: 1;
  key: M2AppDataRecoveryKeyV1;
  expectedRef: ExactRef<"app-data-secure-commit-recovery">;
  ownerProof: M2AppDataOwnerCommittedProofV1;
}>;

type M2AppDataRecoveryTerminalizeReceiptV1 = Readonly<{
  schemaVersion: 1;
  state: "published";
  ref: ExactRef<"app-data-secure-commit-recovery">;
  terminalProofFingerprint: AppDataDigest;
}>;

type M2AppDataRecoveryPruneInputV1 = Readonly<{
  schemaVersion: 1;
  key: M2AppDataRecoveryKeyV1;
  expectedRef: ExactRef<"app-data-secure-commit-recovery">;
  idempotencyKey: string;
}>;

type M2AppDataRecoveryPruneReceiptV1 = Readonly<{
  schemaVersion: 1;
  ref: ExactRef<"app-data-secure-commit-recovery">;
  pruned: true;
  inputFingerprint: AppDataDigest;
}>;

interface M2AppDataRecoveryTrackerPortV1
  extends AppDataSecureCommitLifecycleObserverV1 {
  load(
    key: M2AppDataRecoveryKeyV1,
  ): Promise<AppDataApplicationResult<M2AppDataRecoveryTrackerLoadV1>>;
  terminalize(
    input: M2AppDataRecoveryTrackerTerminalizeInputV1,
  ): Promise<AppDataApplicationResult<M2AppDataRecoveryTerminalizeReceiptV1>>;
  prune(
    input: M2AppDataRecoveryPruneInputV1,
  ): Promise<AppDataApplicationResult<M2AppDataRecoveryPruneReceiptV1>>;
}

type M2AppDataRecoveryInputV1 =
  | M2AppDataInlineRecoveryV1
  | AppDataSecureCommitRecoveryInputV1;

type M2AppDataRecoveryRequestV1 =
  | Readonly<{
      schemaVersion: 1;
      source: "inline";
      recovery: M2AppDataInlineRecoveryV1;
    }>
  | Readonly<{
      schemaVersion: 1;
      source: "tracker";
      key: M2AppDataRecoveryKeyV1;
    }>;

type M2AppDataMutationResultV1 =
  | Readonly<{
      status: "ok";
      value: AppDataRecordMutationReceiptV1;
    }>
  | Readonly<{
      status: "error";
      error: AppDataApplicationError & {
        readonly code: Exclude<
          AppDataApplicationErrorCode,
          "APP_DATA_RECONCILIATION_REQUIRED"
        >;
      };
      recovery: Readonly<{ presence: "absent" }>;
    }>
  | Readonly<{
      status: "error";
      error: AppDataApplicationError & {
        readonly code: "APP_DATA_RECONCILIATION_REQUIRED";
      };
      recovery: Readonly<{
        presence: "present";
        request: M2AppDataRecoveryRequestV1;
      }>;
    }>;

type M2AppDataRecoveryInspectionV1 =
  | Readonly<{
      schemaVersion: 1;
      state: "not_committed";
      tracker: Readonly<
        | { presence: "absent" }
        | {
            presence: "present";
            ref: ExactRef<"app-data-secure-commit-recovery">;
          }
      >;
    }>
  | Readonly<{
      schemaVersion: 1;
      state: "committed";
      receipt: AppDataRecordMutationReceiptV1;
      tracker: Readonly<
        | { presence: "absent" }
        | {
            presence: "present";
            ref: ExactRef<"app-data-secure-commit-recovery">;
          }
      >;
    }>
  | Readonly<{
      schemaVersion: 1;
      state: "reconciliation_required";
      error: AppDataApplicationError & {
        readonly code: "APP_DATA_RECONCILIATION_REQUIRED";
      };
      tracker: Readonly<
        | { presence: "absent" }
        | {
            presence: "present";
            ref: ExactRef<"app-data-secure-commit-recovery">;
          }
      >;
    }>;

interface M2AppDataSourceV1 {
  attachCollection(
    input: AppDataCollectionRegisterInputV1,
  ): Promise<AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1>>;
  create(
    input: M2AppDataCreateInputV1,
  ): Promise<M2AppDataMutationResultV1>;
  get(
    ref: ExactRef<"app-data-record">,
  ): Promise<AppDataApplicationResult<AppDataRecordEnvelopeV1>>;
  replace(
    input: M2AppDataReplaceInputV1,
  ): Promise<M2AppDataMutationResultV1>;
  delete(
    input: M2AppDataDeleteInputV1,
  ): Promise<M2AppDataMutationResultV1>;
  query(
    input: M2AppDataQueryInputV1,
  ): Promise<AppDataApplicationResult<StablePage<AppDataRecordEnvelopeV1>>>;
  inspectRecovery(
    input: M2AppDataRecoveryRequestV1,
  ): Promise<AppDataApplicationResult<M2AppDataRecoveryInspectionV1>>;
  terminalizeRecovery(
    input: M2AppDataRecoveryTerminalizeInputV1,
  ): Promise<AppDataApplicationResult<M2AppDataRecoveryTerminalizeReceiptV1>>;
  pruneRecovery(
    input: M2AppDataRecoveryPruneInputV1,
  ): Promise<AppDataApplicationResult<M2AppDataRecoveryPruneReceiptV1>>;
}
```

`AppDataSecureRecordCommitDepsV1`只追加`readonly recoveryObserver?: AppDataSecureCommitLifecycleObserverV1`。缺省时callback count=`0`，accepted create/replace/purge的输入输出、错误、Host顺序与call count不变；purge永不callback。四个event callback严格串行await，调用边界恰好是：完整validation/fence后且beginStage前的`before_stage`；owner closed-validates stage receipt、reducer与完整header/publish preimage完成后且commit前的`after_stage_before_header`；closed-validates Atomic receipt后且publish前的`after_header_before_publish`；owner closed-validates publish receipt后的`after_publish`。service必须从同一个prepared Store commit产生commit call与`AtomicCommitRecoveryInput`，不得二次编码/分叉valueDigest或inputFingerprint。

ITEM-27在`packages/sdk/src/app-data/adapters/m2-app-data-recovery-tracker-port.ts`唯一拥有`M2AppDataRecoveryTrackerPortV1`，并在`packages/sdk/src/app-data/adapters/atomic-m2-app-data-recovery-tracker.ts#createAtomicM2AppDataRecoveryTrackerV1({owner,store})`实现production adapter。`createM2AppDataSourceV1(input: M2AppDataSourceDepsV1)`的required own-key恰好`owner,runtimeInstanceId,store,clock,attachments,secureContent,secureRecoveryInspection,secureAvailability`，optional own-key恰好`fence`。factory第一步必须closed validate并capture全部dependency，尚未构造service/tracker：root extra/symbol/inherited/accessor/missing/explicit-undefined/malformed，或`secureRecoveryInspection`不是object，均同步抛safe `RUNTIME_OPTIONS_INVALID`；此时collection/service/tracker construction、tracker load/CAS、Atomic/Secure owner inspection与product mutation count全部为0。

`secureRecoveryInspection`必须`Object.isFrozen=true`，runtime own string key恰好`inspectSecureStage,inspectSecurePublish`、own symbol恰好0；两个descriptor都必须是own enumerable、non-writable、non-configurable data-function，missing/extra/inherited/accessor/explicit `undefined`/non-function/proxy throw一律malformed。验证通过后factory立即读取两个own data values，各自以输入投影为receiver执行`bind`，再构造fresh frozen exact two-key `capturedSecureRecoveryInspection`；后续不再读取caller object，不能接受full six-method companion、duck-typed `SecureContentHostPort`或late mutation。该type只用`Pick<MutationRecoveryInspectionPort,...>`逐字继承ITEM-02方法签名，不复制输入/输出shape。availability只能由已validated lifecycle/Host manifest truth派生，不能由raw exception反推。

factory随后用同一owner/runtime/store/clock/attachments/fence构造accepted collection registry与record service，再用current owner与同一store构造一次tracker，最后用同一owner/runtime/store/clock/collections/secureContent/fence构造`createAppDataSecureRecordCommitService({...deps,recoveryObserver:tracker})`；不得接受预建collection/record/secure service、caller/ITEM-01 tracker、repository或persistence callback。source secure create/replace随后只调用这一个secure service，不能调用或复制`beginStage | store.commit | publish`编排。`inspectRecovery` secure arm与`terminalizeRecovery`必须只调用captured `inspectSecureStage/inspectSecurePublish`；`SecureContentHostPort.inspectStage`是ordinary ref-state query，不能验证mutation recovery input/idempotency/fingerprint，禁止作为替代或fallback。Atomic recovery inspection始终只来自同一`store[ATOMIC_COMMIT_RECOVERY_INSPECTION]`。`WO-ITEM-01-026`只从accepted Host `RECOVERY_INSPECTION` companion取得这两个method，分别bind回该companion，生成fresh frozen exact two-key projection注入；这只是composition capture，不定义method/type/union/algorithm，不拥有companion producer、tracker Port、codec、kind、CAS或persistence。

tracker使用既有Atomic Store新kind `app-data-secure-commit-recovery`，codecId=`prologue.app-data.secure-commit-recovery.v1`、codecVersion=`1`；Store owner永远是source current AppData `OwnerScope`。owner只以ITEM-02 safe recovery input内的closed field参与持久化/binding，不另设record owner field，也不进入source output/error/log。`M2_APP_DATA_RECOVERY_ENCODING_LIMITS_V1`逐字为`{maxDepth:96,maxNodes:200000,maxObjectProperties:20000,maxArrayItems:20000,maxStringUtf8Bytes:262144,maxCanonicalBytes:1048576}`；定义`RECOVERY_CANONICAL_BYTES(value)=encodeCanonicalJsonValueV1({schemaVersion:1,value,limits:M2_APP_DATA_RECOVERY_ENCODING_LIMITS_V1}).bytes`。该上限允许accepted 512KiB AppData envelope加recovery binding开销，但仍受Kernel hard maxima约束；encoding invalid在首个effect前=`APP_DATA_RECORD_INVALID`，读取已存record时=`APP_DATA_RECONCILIATION_REQUIRED`。key own-key恰好`schemaVersion,operation,idempotencyKey`；nonterminal record own-key恰好`schemaVersion,key,state,bindingFingerprint,recovery,recoveryFingerprint`，terminal `published` record own-key恰好`schemaVersion,key,state,bindingFingerprint,recovery,terminalProofFingerprint,recoveryFingerprint`。`recordId=sha256Digest(UTF8("prologue-app-data-secure-commit-recovery-id-v1\0") || RECOVERY_CANONICAL_BYTES(key)).slice("sha256:".length)`，因此是lowercase 64 hex。`bindingFingerprint=sha256Digest(UTF8("prologue-app-data-secure-commit-recovery-binding-v1\0") || RECOVERY_CANONICAL_BYTES({key,definitionFingerprint,recoveryOwner,recoveryStageInputFingerprint}))`；`recoveryOwner`是从current factory owner fresh-copy的`{appId,ownerSubjectId}`，`recoveryStageInputFingerprint`永远取同一operation最早`secureStage.inputFingerprint`。nonterminal `recoveryFingerprint=sha256Digest(UTF8("prologue-app-data-secure-commit-recovery-record-v1\0") || RECOVERY_CANONICAL_BYTES({schemaVersion:1,key,state,bindingFingerprint,recovery}))`；terminal preimage恰好在`recovery`后追加`terminalProofFingerprint`。`terminalProofFingerprint=sha256Digest(UTF8("prologue-app-data-secure-commit-terminal-proof-v1\0") || RECOVERY_CANONICAL_BYTES(ownerProof))`，其中ownerProof own-key/顺序逐字为type block，`trackerRef`只充当本次CAS fence binding，不是owner事实或调用方authority。所有preimage object按这里写出的key顺序构造，decoder拒绝undefined/accessor/symbol/extra key；tracker value不含plaintext、SecretIngress、raw Host object、path、SQL或cause。

`before_stage | after_stage_before_header | after_header_before_publish | after_publish`分别把state单调推进为`stage_call | header_call | publish_call | published`。create从expectedRevision=`0`开始；后续用current tracker ref revision CAS。transition idempotency key是`sha256Digest(UTF8("prologue-app-data-secure-commit-recovery-transition-v1\0") || RECOVERY_CANONICAL_BYTES({recordId,expectedRevision,targetState,recoveryFingerprint}))`，Store `inputFingerprint`只由`computeAtomicCommitFingerprint`生成。进入`published`时该preimage中的terminal recoveryFingerprint已经绑定`terminalProofFingerprint`。同state+同recoveryFingerprint为idempotent ACK；current state高于target且bindingFingerprint相同为晚到低态no-op ACK；same key但bindingFingerprint不同=`IDEMPOTENCY_CONFLICT`。向前transition必须是`stage_call→header_call→publish_call→published`相邻一步，且新recovery与旧recovery的operation、definitionFingerprint、secureStage input逐字段相同；否则是malformed/回退/跳phase=`APP_DATA_RECONCILIATION_REQUIRED`。向前只CAS一次，冲突后只re-read一次：current同binding且state≥target且terminal proof（若适用）相同则adopt，same key/different binding冲突，published但proof不同或其余情形仍reconciliation。commit transport/timeout/raw response-loss必须用同一个frozen `AtomicCommitRecoveryInput`调用`store[ATOMIC_COMMIT_RECOVERY_INSPECTION]`：exact committed receipt且returned terminal record fingerprint匹配才adopt并resolve observer/terminalize；absent/conflict或inspection本身unknown则typed reconciliation，source返回该key，绝不再次commit。若已有较早ACK，后续load仍看到该最近checkpoint；若`before_stage`还没有ACK，load absent也保持reconciliation，不降级ordinary unavailable。不同key可并行；同key由tracker mutation queue串行。每个observer Promise只有在对应Atomic checkpoint durably committed/adopted后resolve，所以source正常effect窗口只引用最近ACK的`M2AppDataRecoveryKeyV1`。

`load`只执行Atomic `get(kind,id)`：absent返回`presence="absent"`，present closed-decode codec/own-key/bindingFingerprint/recoveryFingerprint/phase relation及terminal proof fingerprint后返回fresh frozen snapshot与exact tracker ref；malformed返回reconciliation且不修复。`inspectRecovery({source:"tracker",key})`先load；因secure lookup只会在durable ACK后签发，load absent表示stale/pruned/corrupt lookup，必须返回`reconciliation_required + tracker.absent`，不得误报`not_committed`；present使用snapshot中的owner recovery input做ITEM-02/Atomic read-only inspections，绝不接收caller伪造的secure recovery body。inspection的`committed`、其中tracker ref或任何外部citation都只是read-only result/locator，不授予tracker mutation authority。

`terminalizeRecovery` public input own-key恰好`schemaVersion,key`，不含inspection、receipt、expected tracker ref、citation或proof。closed decode失败在任何load/inspection/CAS前返回`APP_DATA_RECORD_INVALID`；source随后`load(key)`，absent、`stage_call|header_call`或malformed一律`APP_DATA_RECONCILIATION_REQUIRED`。若已是`published`且terminal record closed-valid，返回同一`M2AppDataRecoveryTerminalizeReceiptV1`，owner inspection与CAS均0。若为`publish_call`，source必须fresh读取current collection definition，以captured `secureRecoveryInspection.inspectSecureStage(recovery.secureStage)`和同一store的`ATOMIC_COMMIT_RECOVERY_INSPECTION(recovery.atomic)`、再以captured `secureRecoveryInspection.inspectSecurePublish(recovery.securePublish)`执行三次owner inspection；不得调用`secureContent.inspectStage`或其他fallback，调用方先前拿到的inspection/ref/citation也不得被复用为proof。source只能在三owner inspection都为`committed`且满足下一段全部binding时，按type block的exact own-key构造fresh frozen `M2AppDataOwnerCommittedProofV1`并调用private tracker `terminalize({schemaVersion:1,key,expectedRef:loaded.ref,ownerProof})`。`terminalize`只允许`publish_call→published`，以expectedRef作CAS、写入`terminalProofFingerprint`并保留`phase="header_or_publish"` recovery；它不调用SecureContent、header service或collection writer。合法proof binding恰好是：proof owner等于factory current owner；key/operation/idempotency、tracker ref、binding/recovery fingerprint匹配loaded record；recovery phase=`header_or_publish`；recovery definition、fresh current definition与expectedEnvelope definition三者fingerprint相同；stage input fingerprint匹配frozen secureStage，stage owner receipt ref/digest已由owner验证且state=`active`；Atomic input fingerprint、receipt ref/previousRevision/revision/valueDigest逐字段匹配frozen Atomic input和expected envelope；publish input fingerprint匹配frozen securePublish，publish owner receipt ref/digest已由owner验证；stage receipt ref、securePublish ref、publish receipt ref与expectedEnvelope.secureBody.ref exact kind/id/revision相同，且publish expectedRevision等于该ref revision；command fingerprint与frozen expected envelope重建值相同。stage/publish digest只验证各自不同tag的input fingerprint，不跨tag比较。normal `after_publish` observer使用factory owner、current tracker ref、已在service validation gate确认的current definition以及同一event内closed-valid stage/Atomic/publish receipts构造完全相同shape的proof；source terminalize则必须fresh重读current definition与三owner inspections，二者都不能接受caller proof。

terminalize同key同proof响应丢失或restart时重走只读owner inspections，再用同一deterministic proof/CAS；CAS response-loss只使用该次frozen tracker `AtomicCommitRecoveryInput` inspection，exact committed且current terminal proof匹配则adopt，absent/conflict/inspection failure为reconciliation，CAS retry=`0`。并发同proof只允许一个CAS winner，loser只re-read一次并adopt同proof published；different proof、stale expected ref、owner conflict/unknown/absent或任一binding不完整均`APP_DATA_RECONCILIATION_REQUIRED`，不得写terminal state。此路径product mutation replay=`0`，tracker coordination CAS最多1。

`after_publish` ACK与owner-proof terminalize都写terminal `published`并继续保留`phase="header_or_publish"` recovery；success/terminalize response前不得删。`pruneRecovery`只接受matching key/expected tracker ref/独立idempotency key；source必须fresh load且验证state=`published`、stored `terminalProofFingerprint`和terminal recoveryFingerprint，才调用tracker提交Atomic tombstone。caller已durably接纳service success或terminalize receipt是调用时机，不是authority；`publish_call`、仅有`committed` inspection/ref/citation、proof invalid或stale ref均不能prune并返回`APP_DATA_RECONCILIATION_REQUIRED`（closed-valid published但expected ref stale保持`APP_DATA_REVISION_CONFLICT`）。首次prune冻结由key、expectedRef、idempotencyKey、kind与tombstone生成的唯一Atomic input；response-loss使用同一input inspection分类。若restart/replay时load已absent，tracker必须先要求`expectedRef.id===recordId(key)`，再用同一revision/idempotency构造相同closed prune Atomic input并read-only inspect：exact committed返回原safe receipt，absent/conflict/inspection failure返回reconciliation，绝不再次commit。另一个结构合法但id不同的expected ref是relation drift，返回`APP_DATA_RECONCILIATION_REQUIRED`且Atomic inspection/commit=0；不得用key-derived id覆盖caller id。same prune replay返回原safe receipt。terminal record跨restart保留到显式prune；successful prune后的旧lookup也只返回reconciliation，不允许建议重放product mutation。该kind只拥有recovery coordination record，不写`app-data-record` header，不存SecureContent body，也不是第二AppData record owner或Host ledger。

phase-aware mapping先看durable事实而不是raw错误字面。只有`secureAvailability.state="known_not_dispatched"`且service/tracker/stage/header/publish调用全为0，才把其closed readiness/capability code映射为`APP_DATA_SECURE_CONTENT_UNAVAILABLE + recovery.absent`；`HOST_TRANSPORT_UNAVAILABLE`不在该proof union中，不能仅凭异常字面获得ordinary mapping。一旦tracker ACK `stage_call | header_call | publish_call | published`，同一window的transport loss、timeout/abort unknown disposition、raw throw、malformed/`HOST_RESPONSE_INVALID`或底层command/capability/unavailable字面一律是`APP_DATA_RECONCILIATION_REQUIRED + recovery.present(request.source="tracker")`，携带最近ACK key；随后只`load + inspect`，自动重放mutation=`0`。`before_commit_transport`即使owner inspection稍后证明absent也先返回reconciliation；caller显式inspection后才可得到`not_committed`。`after_commit_response_loss`同理只靠owner inspection决定committed/not_committed/reconciliation。Atomic `REVISION_CONFLICT`只有store明确证明本次not committed才保持ordinary revision conflict；无法证明disposition时仍reconciliation。

metadata/delete recovery input由accepted record service在唯一reducer完成后，从随后实际提交的同一frozen `{commit,recovery}`构造exact六键`M2AppDataInlineRecoveryV1`；`event.expectedEnvelope===commit.value`，Atomic owner/kind/id/expectedRevision/idempotencyKey/inputFingerprint/codec/version/valueDigest逐字段一致。service必须串行`await observer?.observe(event)`后仅调用一次`store.commit(prepared.commit)`；observer reject发生在commit前。source为每次metadata create/replace/delete创建独立lexical capture cell和capture-only observer，不维护global Map或第二ledger，同key并发也不能串错event；success或明确`REVISION_CONFLICT|IDEMPOTENCY_CONFLICT`清空capture并返回`recovery.absent`，observer reject或commit transport/timeout/raw/response-loss等unknown以当前capture返回`M2AppDataRecoveryRequestV1{source:"inline"}`且自动重放0。restart inspection只消费该frozen event：Atomic absent=`not_committed`，exact committed receipt=`committed`，conflict/unknown=`APP_DATA_RECONCILIATION_REQUIRED`。

secure mutation的reconciliation只返回`source:"tracker"` lookup，caller不能提供或覆盖tracker内recovery DTO。secure stage call window使用`phase="stage"`和ITEM-02 owner type `SecureContentStageRecoveryInputV1`，尚无header preimage；stage成功后、header call window前升级为`phase="header_or_publish"`并冻结expected envelope、command fingerprint、Atomic input与`SecureContentPublishRecoveryInputV1`。stage owner inspection的`absent`或`committed/unpublished`只投影AppData `not_committed`；`committed/active|destroyed`、`conflict|unknown`为reconciliation。header phase Atomic `committed`只有在下列relation全部成立时，才可用expected envelope + command fingerprint重建原`AppDataRecordMutationReceiptV1`：stage inspection receipt、`securePublish.ref`、publish inspection receipt与`expectedEnvelope.secureBody.ref`的exact kind/id/revision相同；`securePublish.expectedRevision===securePublish.ref.revision`；recovery owner/operation/idempotency key互相绑定；`recovery.definitionFingerprint===expectedEnvelope.definitionFingerprint===current collection definitionFingerprint`；`atomic.kind===APP_DATA_RECORD_KIND`、`atomic.id===expectedEnvelope.ref.id`、`atomic.expectedRevision+1===expectedEnvelope.ref.revision`；Atomic receipt的ref/previousRevision/revision/valueDigest/inputFingerprint分别匹配expected envelope与frozen Atomic input。stage与publish使用ITEM-02冻结的不同canonical tag/preimage；各receipt digest只由owner对各自input fingerprint验证，ITEM-27禁止跨tag比较digest相等或用一方重算另一方，且无需新增Host relation proof。Atomic absent也必须同时看到exact stage committed/unpublished才是`not_committed`，否则reconciliation。

observer/recovery literal matrix由`packages/sdk/test/item-27/fixtures/m2-app-data-recovery-v1.json`唯一承载：root own-key=`schemaVersion,fixtureId,cases`，`schemaVersion=1`，`fixtureId="FX-ITEM-27-M2-RECOVERY-V1"`，case own-key=`caseId,scenario,expected`。scenario own-key=`operation,observerMode,observerFaultAt,pauseAt,crashAt,faultAt,faultWindow,restart,forceDifferentReceiptDigests,terminalize,prune,dependencyFault`；operation=`secure_create|secure_replace|purge`，observerMode=`absent|record|reject|response_loss|idempotency_conflict`，observerFaultAt/pauseAt=`none|before_stage|after_stage_before_header|after_header_before_publish|after_publish`，crashAt=`none|after_before_stage_ack|after_stage_checkpoint|after_header_checkpoint|after_publish_before_ack|after_publish_ack_before_response`，faultAt=`none|preflight|tracker|stage|header|publish`，faultWindow=`none|known_not_dispatched|before_commit_transport|after_commit_response_loss|timeout_unknown|raw_unknown`，restart/forceDifferentReceiptDigests/terminalize/prune为boolean，dependencyFault闭集=`none|secure_recovery_inspection_missing|secure_recovery_inspection_extra|secure_recovery_inspection_inherited|secure_recovery_inspection_accessor|secure_recovery_inspection_explicit_undefined|secure_recovery_inspection_malformed_method`。expected own-key=`resultCode,recoveryPhase,trackerState,observerBoundaries,stageCalls,headerCalls,publishCalls,terminalizeCalls,pruneCalls,restartMutationCalls,trackerLoadCalls,trackerCasCalls,secureRecoveryInspectionCalls,atomicRecoveryInspectionCalls,inspection,digestRelation`；resultCode闭集=`OK|CRASHED|RUNTIME_OPTIONS_INVALID|IDEMPOTENCY_CONFLICT|APP_DATA_SECURE_CONTENT_UNAVAILABLE|APP_DATA_RECONCILIATION_REQUIRED`，recoveryPhase=`absent|stage|header_or_publish|published`，trackerState=`absent|stage_call|header_call|publish_call|published|pruned`，其中published仍保留header_or_publish recovery input及terminal proof fingerprint；inspection=`not_run|not_committed|committed|reconciliation_required`，digestRelation=`not_applicable|different`，calls均为non-negative integer。caseId闭集恰好为`DEP-01-secure-recovery-inspection-missing | DEP-02-secure-recovery-inspection-extra | DEP-03-secure-recovery-inspection-inherited | DEP-04-secure-recovery-inspection-accessor | DEP-05-secure-recovery-inspection-explicit-undefined | DEP-06-secure-recovery-inspection-malformed-method | OBS-00-default-absent | OBS-01-before-stage | OBS-02-after-stage-before-header | OBS-03-after-header-before-publish | OBS-04-after-publish | OBS-05-before-stage-callback-failure | OBS-06-after-stage-callback-response-loss | OBS-07-after-header-callback-failure | OBS-08-after-publish-callback-response-loss | OBS-09-purge-no-callback | OBS-10-before-stage-idempotency-conflict | CRASH-01-after-before-stage-ack | CRASH-02-after-stage-checkpoint | CRASH-03-after-header-checkpoint | CRASH-04-after-publish-before-ack | CRASH-05-after-publish-ack-before-response | REC-01-stage-response-loss-restart | REC-02-header-response-loss-restart | REC-03-publish-response-loss-restart | REC-04-different-tag-digest-adopt | REC-05-publish-call-committed-terminalize-prune | REC-06-terminalize-conflict | REC-07-terminalize-incomplete-proof | MAP-00-known-not-dispatched | MAP-01-stage-before-commit-transport | MAP-02-stage-after-commit-response-loss | MAP-03-header-before-commit-transport | MAP-04-header-after-commit-response-loss | MAP-05-publish-before-commit-transport | MAP-06-publish-after-commit-response-loss | MAP-07-stage-timeout-unknown | MAP-08-header-raw-unknown | MAP-09-publish-timeout-unknown`；exact call/outcome oracle以WO-013 §7矩阵为准，runner按scenario驱动真实service/FaultHost/tracker，不按caseId分派expected。`DEP-01..06`必须在factory construction同步抛`RUNTIME_OPTIONS_INVALID`，且tracker load/CAS、secure/Atomic recovery inspection、stage/header/publish、terminalize/prune calls逐项为0；不能用`secureContent.inspectStage`兜底。`MAP-00`必须证明service/tracker/effect调用均0才返回ordinary unavailable；`MAP-01..09`均先有对应durable ACK，初始结果都为reconciliation，restart只inspect。before-commit owner fact absent只在显式inspection后成为`not_committed`；after-commit response-loss只在owner receipt与全部relation closed-valid后成为`committed`。`REC-05`逐字执行`publish_call → committed inspection → terminalizeRecovery → published → prune`，`terminalizeCalls=1`、`pruneCalls=1`、`restartMutationCalls=0`且stage/header/publish replay均0；`REC-06/07`保持reconciliation、terminalize CAS/prune均0。

`delete`只在metadata collection表示accepted canonical record tombstone；secure/mixed collection在effect前`APP_DATA_RECORD_INVALID`。它不调用 `AppDataSecurePurgeInputV1`、不物理删除SecureContent；secure key destruction与physical purge仍归blocked portability/purge切片。query复用accepted `AppDataRecordFilterV1`与AtomicStore单raw-page cursor，不跨页填满；quarantined row丢弃，tombstone保留。Lease对single-record CAS为`N/A`：本source不acquire/renew/release lease。

`CTR-ITEM-02-030`与`WO-ITEM-02-015-B`的Host Contract及production implementation均已`done / accepted`，fresh A级implementation review Blocker/P1/P2=`0/0/0`。ITEM-02仍是Host recovery type/wire/capability/storage语义的唯一owner；ITEM-27的foreign Host implementation blocker已关闭。ITEM-27不得复制这些type declaration或命令literal；实现开始后只能逐字消费015-B已经提供的下列source-internal export：

```ts
import type {
  MutationRecoveryInspectionPort,
  SecureContentPublishRecoveryInputV1,
  SecureContentPublishRecoveryInspectionV1,
  SecureContentStageRecoveryInputV1,
  SecureContentStageRecoveryInspectionV1,
} from "../../host/recovery-inspection.js";
import {
  computeSecureContentPublishRecoveryInputFingerprintV1,
  computeSecureContentStageRecoveryInputFingerprintV1,
} from "../../host/recovery-inspection.js";
```

`MutationRecoveryInspectionPort`与四个recovery DTO的exact shape和语义只以accepted `CTR-ITEM-02-030`为准：safe stage preimage使用`schemaVersion,owner,aadDigest,contentDigest,idempotencyKey,inputFingerprint`，publish使用`schemaVersion,owner,ref,expectedRevision,idempotencyKey,inputFingerprint`；两个inspection均为`absent|committed|conflict|unknown`，不是ITEM-27自建的`not_staged|staged|not_published|published` union。015-B已把existing SecureContent Port四方法落到独立optional `secure-content-stage@1`，为`MutationRecoveryInspectionPort`追加`inspectSecureStage|inspectSecurePublish`，且保持accepted `secure-content@1`与default16不变；真实Host method、capability、storage、FaultHost/Keychain conformance已通过production implementation与验收。ITEM-27只把stage plaintext在首个Host effect前复制、计算canonical `aadDigest/contentDigest`，调用ITEM-02两helper填充canonical `inputFingerprint`，并通过exact窄投影调用ITEM-02 companion methods；不保存SecretIngress，不重算或分叉Host canonical fingerprint算法。revision 15四项scoped correction与publish conflict补充均已通过fresh implementation correction review=`ACCEPT 0/0/0`；Admin checkpoint `054da0ec`已满足硬前置，整体为`ready / done / accepted`。

## 4. Global invariants

- `AppDataApplicationService` 是 record/collection 唯一写入 owner；Admin、Agent Tool、migration facade 与 consumer adapter 不得直写 repository。
- record ref 始终绑定 exact collection revision/schema fingerprint；运行中不 silent latest。
- metadata 不能承载 secure body、credential、裸路径或任意正文；大内容使用 SecureContent/ResultResource ref。
- observable commit 要么是完整旧 header，要么是完整新 header；batch 不返回部分成功。
- key-first purge 后数据不可恢复；物理 cleanup 失败不得误报仍可读。
- AppData schema migration 不迁移 credential/root grant，不跨 app/owner，不创建第二 product identity。
- Flyleaf-shaped conformance 只产生 build/test receipt，不获得 Runtime facade、ITEM-01 starter/template 或 Flyleaf 产品对象的写入 owner。
