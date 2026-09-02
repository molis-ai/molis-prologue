# ITEM-30 Adeptify Compat 与迁移 Contract

Contract version：`1.0.0-draft.1`。临时公开 package 为 `@prologue/adeptify-compat`；canonical API 始终属于 `@prologue/sdk`。

## Manifest 类型

```ts
export type MigrationDisposition =
  | "vendor"
  | "reshape"
  | "app-owned"
  | "drop";

export type MigrationMechanism =
  | "canonical"
  | "compat"
  | "data-migrate"
  | "none";

export interface SourceSnapshot {
  readonly schemaVersion: 1;
  readonly repositoryId: string;
  readonly revision: string;
  readonly clean: boolean;
  readonly role: "current-sdk-host-migration" | "frozen-nexus-capability-mine" | "consumer";
  readonly sourceScope: readonly string[];
  readonly apiDigest: string;
  readonly callsiteDigest: string;
  readonly capturedByToolVersion: string;
}

export interface MigrationEvidenceRef {
  readonly kind: "source" | "test" | "consumer" | "api_report" | "vendor";
  readonly relativeRef: string;
  readonly revision: string;
  readonly digest: string;
}

export type MigrationDecision =
  | {
      readonly disposition: "vendor";
      readonly targetContractIds: readonly ContractId[];
      readonly vendorEntryRef: string;
      readonly destinationOwner: string;
      readonly transformationSummary: string;
    }
  | {
      readonly disposition: "reshape";
      readonly targetContractIds: readonly ContractId[];
      readonly replacementSurface: string;
      readonly behaviorDeltaCodes: readonly string[];
    }
  | {
      readonly disposition: "app-owned";
      readonly appId: string;
      readonly appOwner: string;
      readonly boundaryContractIds: readonly ContractId[];
      readonly compatStrategy: "none" | "temporary_translation";
    }
  | {
      readonly disposition: "drop";
      readonly dropReasonCode:
        | "UNCONSUMED_LEGACY_SURFACE"
        | "DUPLICATE_ENTRYPOINT"
        | "PRODUCT_UI_OR_SHELL"
        | "UNSAFE_ESCAPE_HATCH";
      readonly replacementNote?: string;
    };

export interface MigrationInventoryEntry {
  readonly schemaVersion: 1;
  readonly entryId: string;
  readonly sourceSnapshotRef: ExactRef<"source-snapshot">;
  readonly sourceKind: "export" | "symbol" | "callsite" | "capability" | "data";
  readonly sourceRelativeRef: string;
  readonly sourceSymbol?: string;
  readonly capabilityFamily: string;
  readonly consumerIds: readonly ConsumerId[];
  readonly evidence: readonly MigrationEvidenceRef[];
  readonly decision: MigrationDecision;
  readonly mechanism: MigrationMechanism;
}

export interface AdeptifySdkSurfaceGroup {
  readonly groupId: string;
  readonly symbols: readonly string[]; // exact names; set equality against pinned API Report
  readonly sourceEntrypoints: readonly string[];
  readonly disposition: MigrationDisposition;
  readonly functionalCoverage:
    | "equivalent"
    | "expanded"
    | "superseded-for-safety"
    | "product-owned";
  readonly canonicalExposure:
    | "public"
    | "public-subpath"
    | "internal-port"
    | "test-only"
    | "none";
  readonly migrationMechanism: "canonical" | "consumer-compat" | "none";
  readonly consumerCompatEligible: boolean;
  readonly targetContractIds: readonly ContractId[];
  readonly targetBehaviorIds: readonly string[];
  readonly canonicalReplacement: string;
}

export interface NexusExactFeatureRecord {
  readonly schemaVersion: 1;
  readonly featureId: string; // exact NX-* ID; validator requires membership in the pinned checklist
  readonly sourceSnapshotRef: ExactRef<"source-snapshot">;
  readonly sourceTitle: string;
  readonly sourceSection: string;
  readonly sourceLine: number;
  readonly sourceStatus: "in-scope" | "not-applicable";
  readonly sourcePriority: "P0" | "P1" | "P2" | "N/A";
  readonly familyId: string; // navigation only; never closure evidence
  readonly prologuePriority: "P0" | "P1" | "P2" | "OUT";
  readonly sdkMechanism: string;
  readonly excludedProductSurface: string;
  readonly targetRequirementIds: readonly string[];
  readonly targetContractIds: readonly ContractId[];
  readonly targetBehaviorIds: readonly string[];
  readonly sourceEvidence: readonly MigrationEvidenceRef[];
  readonly testEvidence: readonly MigrationEvidenceRef[];
  readonly consumerEvidence: readonly MigrationEvidenceRef[];
  readonly evidencePlan: readonly string[];
  readonly decision: MigrationDecision;
}

export interface ConsumerMigrationManifest {
  readonly schemaVersion: 1;
  readonly consumerId: "flyleaf" | "elsewhere" | "collision" | "pocket_museum";
  readonly sourceSnapshot: SourceSnapshot;
  readonly consumerSourceLockDigest: string;
  readonly usedEntryIds: readonly string[];
  readonly targetContractIds: readonly ContractId[];
  readonly targetBehaviorIds: readonly string[];
  readonly compatExportIds: readonly string[];
  readonly dataManifestRefs: readonly ExactRef<"data-migration-manifest">[];
  readonly hostGate: "tauri_required";
}

export interface ExternalConsumerCommand {
  readonly id: string;
  readonly program: "npm" | "pnpm" | "cargo";
  readonly args: readonly string[];
  readonly cwd: ".";
  readonly environmentAllowlist: readonly []; // recorded fixtures only; no Provider key
  readonly timeoutSeconds: number;
  readonly expectedExitCodes: readonly [0];
}

export interface ConsumerMigrationRecipe {
  readonly schemaVersion: 1;
  readonly consumerId: "flyleaf" | "elsewhere" | "collision" | "pocket-museum";
  readonly repositoryId: string;
  readonly sourceRevision: string;
  readonly sourceLockDigest: string;
  readonly sdkSurfaceDispositionDigest: string;
  readonly prologueTarballDigest: string;
  readonly compatSliceDigest: string;
  readonly readPolicy: "git-tracked-files-at-exact-revision";
  readonly writeAllowlist: readonly string[];
  readonly install: ExternalConsumerCommand;
  readonly validations: readonly ExternalConsumerCommand[];
  readonly requiredCapabilities: readonly ("node20" | "rust-stable" | "tauri2" | "macos")[];
  readonly executionRoot: "temporary-detached-worktree";
  readonly recipeDigest: string;
}

export interface ConsumerConformanceResult {
  readonly schemaVersion: 1;
  readonly consumerId: ConsumerMigrationRecipe["consumerId"];
  readonly repositoryId: string;
  readonly sourceRevision: string;
  readonly recipeDigest: string;
  readonly prologueTarballDigest: string;
  readonly changedPaths: readonly string[];
  readonly commandResults: readonly {
    readonly commandId: string;
    readonly exitCode: 0;
    readonly durationMs: number;
  }[];
  readonly forbiddenDependencyCount: 0;
  readonly forbiddenImportCount: 0;
  readonly deepImportCount: 0;
  readonly secretFindingCount: 0;
  readonly hostConformance: "passed";
  readonly verdict: "passed";
}
```

同一 Adeptify repository 必须同时容纳两个不同 role 的 snapshot：current SDK/Host/migration snapshot 跟随真实替换面，frozen Nexus snapshot 只证明 248 exact feature mine。validator 禁止用 current HEAD 重写 Nexus feature identity，也禁止用旧 Nexus revision 掩盖 current command/migration 行为。四消费者的 `targetContractIds/targetBehaviorIds` 必须与 `docs/items/ITEM-30-adeptify-compat-migration/migration/consumer-source-lock.json` 对应 row exact-set 相等，并与 WO-ITEM-30-008～011 的 frozen coverage 相等。

`ContractId` 必须是单个、存在且已冻结的 `CTR-ITEM-xx-yyy`；validator 禁止 wildcard、range、Item ID 或 “latest”。一个 entry 必须且只能有一个 decision variant 和一个 mechanism。旧 `keep` 根据是否复制实现归一为 `vendor` 或 `reshape`；旧 `adapter` 归一为 mechanism=`compat`，不能作为 disposition。`vendor|reshape` 通常配 `canonical`，需要临时输入/输出翻译时可配 `compat`；持久数据转换必须配 `data-migrate`；`drop` 只能配 `none`；`app-owned` 只能配 `canonical|compat|data-migrate` 且必须有 named App owner。非法组合在生成代码或复制数据前失败。

## Adeptify published SDK exact surface closure

`docs/items/ITEM-30-adeptify-compat-migration/migration/adeptify-sdk-surface-disposition.json` 是 published SDK surface 的机器真相。validator 从 pinned `API_REPORT.md` 复算 entrypoint、declaration graph、symbol name/kind 与重复关系，并要求：恰好 5 个 entrypoint、442 条 export row、289 个 unique symbol、每个 unique symbol 恰好进入一个 canonical-sorted group。每个 group 必须绑定存在的 exact CTR/BEH；`drop` 也必须以 `superseded-for-safety` 说明旧签名为何删除、由什么 typed Contract 接管功能，不能把“当前消费者没用”当作功能缺失许可。

签名兼容与功能覆盖是两条不同的 Gate：compat package 只覆盖真实 consumer 的调用族，但 canonical functionality 必须覆盖全部 289 个 published name 的能力语义。`consumer-source-lock.json` 中出现的任一 symbol 都必须在 surface manifest 中存在，且对应 group 必须 `consumerCompatEligible=true`、migration mechanism 非 `none`、canonical exposure 非 `none`；否则低成本迁移 Gate fail closed。

## Nexus 248 exact feature closure

唯一源清单为 Adeptify fixed revision 的 `docs/product/nexus-ai-workbench/reference/00-feature-checklist.md`，其 checklist digest、7 个不计入 feature 总数的 foundations、原始 `195 in-scope + 53 N/A` 与当前 `187 in-scope + 61 N/A` 必须写入 source snapshot。validator 从这份 pinned checklist 得到恰好 248 个 exact `NX-*` ID；`docs/items/ITEM-30-adeptify-compat-migration/migration/nexus-feature-disposition.yaml` 中每个 ID 必须恰好出现一次，不能用 family、prefix、range、标题或“同类能力”替代。

`familyId` 只用于导航、批量审查和 owner 一致性检查；family 数量或分组变化本身不能制造、删除或关闭 feature。每条非 `drop` record 必须具名至少一个真实且已冻结的 `CTR-ITEM-xx-yyy`、一个真实 `BEH-ITEM-xx-yyy`、SDK mechanism 与排除的产品 surface。`app-owned` 必须给出 named App owner，同时保留承载通用 exact ref/status/receipt 的 SDK mechanism；不能把产品 DTO 与底层协议一起排除。

`drop` 只允许剥离 UI/Shell 后不再剩余跨 App 状态、协议、Effect、安全或恢复语义的纯 renderer/page/route/theme/i18n/copy/view composition，或有源码与 consumer 负证据的未实现 stub/重复入口。Nexus 退役、source status=`not-applicable`、source priority=`N/A`、没有旧 UI consumer 或 family 中已有其他 canonical coverage，都不能单独构成 drop 证据。Session、Model、ResultResource、Source/Context、TaskBoard、Intervention、Card protocol、Local/External Agent、Destination、Sync、Feed、automation、privacy、usage、recovery 等能力必须逐 feature 完成上述判定。

## 临时 compat surface

```ts
export interface CompatExportDescriptor {
  readonly schemaVersion: 1;
  readonly exportId: string;
  readonly specifier:
    | "@prologue/adeptify-compat/flyleaf"
    | "@prologue/adeptify-compat/elsewhere"
    | "@prologue/adeptify-compat/collision"
    | "@prologue/adeptify-compat/pocket-museum";
  readonly sourceEntryIds: readonly string[];
  readonly targetContractIds: readonly ContractId[];
  readonly sunsetGateId: string;
}

export interface CompatAdapter<LegacyInput, CanonicalInput, CanonicalOutput, LegacyOutput> {
  adaptInput(input: LegacyInput): CanonicalInput;
  adaptOutput(output: CanonicalOutput): LegacyOutput;
  adaptError(error: PrologueError): LegacyCompatError;
  describe(): CompatExportDescriptor;
}
```

Adapter 必须是纯、确定、同步 translation。它不得持有 repository、credential、network/Host handle、clock、random source、mutation queue 或 retry loop；不得生成新的 Session/Operation/Effect/Delivery identity；不得把 canonical error 降级为模糊 message-only failure。package 根入口不导出“全量 legacy runtime”，新 App 默认禁止依赖 compat。

## 数据迁移与 cutover 类型

```ts
export interface DataMigrationManifest {
  readonly schemaVersion: 1;
  readonly manifestRef: ExactRef<"data-migration-manifest">;
  readonly consumerId: ConsumerId;
  readonly sourceSnapshotRef: ExactRef<"source-snapshot">;
  readonly sourceCollection: string;
  readonly sourceSchemaVersion: string;
  readonly targetOwner: string;
  readonly targetContractIds: readonly ContractId[];
  readonly identityMapVersion: string;
  readonly transformVersion: string;
  readonly expectedCount: number;
  readonly expectedDigest: string;
  readonly secretPolicy: "none" | "reenter";
  readonly authorizedRootPolicy: "none" | "reauthorize";
  readonly rollbackStrategy: "delete_imported_by_receipt" | "restore_exact_snapshot";
}

export type CutoverState =
  | "inventoried"
  | "contract_mapped"
  | "fixture_ready"
  | "compat_ready"
  | "shadow_read_validated"
  | "cutover_prepared"
  | "cutover_committed"
  | "observing"
  | "retired"
  | "rolled_back"
  | "reconciliation_required";

export interface CutoverReceipt {
  readonly schemaVersion: 1;
  readonly cutoverRef: ExactRef<"migration-cutover">;
  readonly consumerId: ConsumerId;
  readonly sliceId: string;
  readonly state: CutoverState;
  readonly revision: number;
  readonly oldOwnerEnabled: boolean;
  readonly newOwnerEnabled: boolean;
  readonly liveCallOwner: "old" | "new" | "none";
  readonly oldOwnerWriteGuardReceiptRef?: ExactRef<"post-cutover-write-guard">;
  readonly dataReceiptRefs: readonly ExactRef<"data-migration-receipt">[];
  readonly verificationDigest?: string;
}

export interface PostCutoverWriteGuardReceipt {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"post-cutover-write-guard">;
  readonly consumerId: ConsumerId;
  readonly guardedOwner: "old";
  readonly sourceRevision: string;
  readonly ruleVersion: string;
  readonly blockedPathDigest: string;
  readonly allowedMigrationBridgeDigest: string;
  readonly violationCount: number;
  readonly checkedAtRevision: string;
}
```

合法主路径为：

```text
inventoried -> contract_mapped -> fixture_ready -> compat_ready
-> shadow_read_validated -> cutover_prepared -> cutover_committed
-> observing -> retired
```

失败可以从 `cutover_prepared | cutover_committed | observing` 进入 `rolled_back`；当 Host/effect/cutover commit 的结果不可证明时进入 `reconciliation_required`，不得自动重放。任何可执行状态都必须满足 `oldOwnerEnabled !== newOwnerEnabled`；shadow 阶段只有旧 owner 可执行，新路径只读或 pure replay。

## Port Contract

```ts
export interface MigrationInventoryPort {
  freezeSnapshot(input: FreezeSnapshotInput): Promise<SourceSnapshot>;
  scanInventory(input: ScanInventoryInput): AsyncIterable<MigrationInventoryEntry>;
  verifyCoverage(input: {
    snapshot: SourceSnapshot;
    entries: readonly MigrationInventoryEntry[];
    consumerManifests: readonly ConsumerMigrationManifest[];
  }): Promise<MigrationCoverageReceipt>;
  verifyNexusMine(input: readonly NexusExactFeatureRecord[]):
    Promise<NexusCapabilityCoverageReceipt>;
}

export interface DataMigrationPort {
  inspect(manifest: DataMigrationManifest): Promise<DataInspectionReceipt>;
  prepare(manifest: DataMigrationManifest): Promise<DataMigrationPlan>;
  apply(input: {
    plan: DataMigrationPlan;
    idempotencyKey: string;
    abortSignal?: AbortSignal;
  }): Promise<DataMigrationReceipt>;
  verify(input: {
    manifest: DataMigrationManifest;
    receipt: DataMigrationReceipt;
  }): Promise<DataVerificationReceipt>;
  rollback(input: {
    manifest: DataMigrationManifest;
    receipt: DataMigrationReceipt;
    idempotencyKey: string;
  }): Promise<DataRollbackReceipt>;
}

export interface MigrationCutoverPort {
  prepare(input: CutoverCommand): Promise<CutoverReceipt>;
  commit(input: CutoverCommand & {
    readonly expectedRevision: number;
    readonly oldOwnerFenceReceiptRef: string;
    readonly newOwnerReadyReceiptRef: string;
  }): Promise<CutoverReceipt>;
  verify(input: CutoverVerificationInput): Promise<CutoverReceipt>;
  rollback(input: CutoverRollbackInput): Promise<CutoverReceipt>;
  evaluateRemoval(input: RemovalGateInput): Promise<RemovalGateReceipt>;
}

export interface ConsumerConformancePort {
  createRecipe(input: {
    readonly consumerManifest: ConsumerMigrationManifest;
    readonly prologueTarballDigest: string;
    readonly compatSliceDigest: string;
  }): Promise<ConsumerMigrationRecipe>;
  run(input: {
    readonly recipe: ConsumerMigrationRecipe;
  }): Promise<ConsumerConformanceResult>;
}
```

Inventory Port 只读 source。DataMigrationPort 只能调用 manifest 指定的 canonical target owner；不得直写 storage。Cutover Port 只能编排 owner-provided fencing/enable receipts，不成为业务数据 writer。

## 合同表

| Contract ID | Surface | Input / output | Stable errors | Mock / consumer | Version |
|---|---|---|---|---|---|
| `CTR-ITEM-30-001` | source snapshot | exact repo/revision/role/scope → immutable digest-bound snapshot；current Adeptify 与 frozen Nexus 双基线分离 | `MIGRATION_SOURCE_NOT_FOUND`、`MIGRATION_SOURCE_DIRTY`、`MIGRATION_REVISION_MISMATCH`、`MIGRATION_SOURCE_ROLE_MISMATCH` | fixture repository；inventory tool | snapshot schema `1` |
| `CTR-ITEM-30-002` | inventory / disposition / mechanism | source/callsite evidence → one classified entry | `MIGRATION_ENTRY_INVALID`、`MIGRATION_DISPOSITION_INVALID`、`MIGRATION_MECHANISM_INVALID`、`MIGRATION_EVIDENCE_INCOMPLETE` | AST/report fixtures；planner | entry schema `1` |
| `CTR-ITEM-30-003` | target Contract validation | exact IDs → frozen target set | `MIGRATION_TARGET_CONTRACT_MISSING`、`MIGRATION_TARGET_CONTRACT_UNFROZEN`、`MIGRATION_TARGET_CONTRACT_PATTERN_FORBIDDEN` | contract catalog fake；all entries | catalog revision pinned |
| `CTR-ITEM-30-004` | coverage | pinned API Report + exact surface disposition + consumer source lock/manifests → 5/442/289 surface、production import file/specifier/symbol 与 exact target CTR/BEH/WO 投影零 gap receipt。001-A 只关闭已捕获 JSON 半边，见 `CTR-ITEM-30-017` | `MIGRATION_CALLSITE_UNCLASSIFIED`、`MIGRATION_EXPORT_UNCLASSIFIED`、`MIGRATION_SURFACE_DUPLICATE`、`MIGRATION_CONSUMER_SYMBOL_UNMAPPED`、`MIGRATION_MANIFEST_STALE`、`MIGRATION_TARGET_SET_DRIFT` | add/remove/duplicate symbol/callsite/target fixtures；release Gate | coverage algorithm + surface schema versioned |
| `CTR-ITEM-30-005` | Nexus capability mine | pinned checklist + 248 exact feature records → set equality、unique disposition、target/evidence coverage 与 deterministic index digest | `NEXUS_FEATURE_MISSING`、`NEXUS_FEATURE_DUPLICATE`、`NEXUS_SOURCE_MISMATCH`、`NEXUS_TARGET_MISSING`、`NEXUS_DROP_UNJUSTIFIED`、`NEXUS_PRODUCT_BOUNDARY_INVALID` | exact feature disposition fixture；AC-23 Gate | checklist/index schema versioned；feature identity/decision/target semantics change requires migration review |
| `CTR-ITEM-30-006` | vendor provenance | vendor decision → approved provenance receipt | `VENDOR_ENTRY_MISSING`、`VENDOR_REVISION_MISMATCH`、`VENDOR_LICENSE_UNAPPROVED`、`VENDOR_DESTINATION_CONFLICT` | approved/denied registry fake；governance | registry entry immutable |
| `CTR-ITEM-30-007` | compat export / adapter | proven legacy call → pure canonical translation | `COMPAT_EXPORT_UNPROVEN`、`COMPAT_INPUT_UNSUPPORTED`、`COMPAT_IDENTITY_AMBIGUOUS`、`COMPAT_ERROR_UNMAPPABLE` | per-consumer adapter fixture；four consumers | package SemVer + sunset gate |
| `CTR-ITEM-30-008` | data inspect / prepare | exact manifest/source snapshot → bounded plan | `DATA_MIGRATION_SCHEMA_UNSUPPORTED`、`DATA_MIGRATION_IDENTITY_CONFLICT`、`DATA_MIGRATION_SECRET_REENTRY_REQUIRED`、`DATA_MIGRATION_ROOT_REAUTH_REQUIRED` | recorded stores；consumer owner | manifest/transform version pinned |
| `CTR-ITEM-30-009` | data apply / verify / rollback | plan + idempotency → receipt/checksum/rollback | `DATA_MIGRATION_CHECKSUM_MISMATCH`、`DATA_MIGRATION_PARTIAL`、`DATA_MIGRATION_ROLLBACK_FAILED`、`DATA_MIGRATION_RECONCILIATION_REQUIRED` | crash/corrupt/CAS store；cutover | receipt schema `1` |
| `CTR-ITEM-30-010` | cutover state machine | fenced owner receipts + CAS/idempotency + old-owner write-guard receipt → cutover receipt | `CUTOVER_INVALID_TRANSITION`、`CUTOVER_REVISION_CONFLICT`、`CUTOVER_DOUBLE_OWNER`、`CUTOVER_WRITE_GUARD_MISSING`、`CUTOVER_WRITE_GUARD_VIOLATION`、`CUTOVER_RESULT_UNKNOWN` | deterministic coordinator；consumer owner | protocol `1` |
| `CTR-ITEM-30-011` | no-double-call/write probe | operation/owner evidence → one-live-owner verdict | `CUTOVER_DOUBLE_PROVIDER_CALL`、`CUTOVER_DOUBLE_EFFECT`、`CUTOVER_DOUBLE_WRITE`、`CUTOVER_SHADOW_EXECUTE_FORBIDDEN` | call/write counters；AC-20 Gate | probe schema `1` |
| `CTR-ITEM-30-012` | consumer conformance | exact source-lock row + tarball + row 中全部 scenario-required CTR/BEH receipts → independent verdict；Elsewhere 固定 reasoning-disabled diagnostic，Collision 固定 2～6 dynamic lineage + `CTR-ITEM-21-014`，Pocket Museum 固定 `CTR-ITEM-13-013`→`CTR-ITEM-04-014`，Flyleaf 固定 command byte/journal/protocol truth；Quick App 只消费 ITEM-01 preset/starter truth | `CONSUMER_SOURCE_DRIFT`、`CONSUMER_TARGET_SET_DRIFT`、`CONSUMER_COMPILE_FAILED`、`CONSUMER_BEHAVIOR_FAILED`、`CONSUMER_HOST_GATE_FAILED`、`CONSUMER_DEPENDENCY_DIRTY`、`CONSUMER_CANONICAL_RECEIPT_MISSING` | four isolated fixtures；AC-22 Gate；AC-24 consumer evidence only | each manifest independently versioned；source-lock + scenario receipt set digest-bound |
| `CTR-ITEM-30-013` | removal Gate | exact compat slice + consumer/import/dependency/state + post-cutover old-owner write-guard evidence → removable/blocked | `COMPAT_CONSUMERS_REMAIN`、`COMPAT_IMPORTS_REMAIN`、`COMPAT_STATE_REMAINS`、`COMPAT_OLD_OWNER_WRITE_GUARD_MISSING`、`COMPAT_OBSERVATION_INCOMPLETE` | stale/clean graph/write-guard fixtures；release owner | Gate rule versioned |
| `CTR-ITEM-30-014` | Runtime / Mock / evidence parity | same manifests/errors/state fixtures → parity + completion evidence | `MIGRATION_MOCK_CONTRACT_MISMATCH`、`MIGRATION_MOCK_HOST_CLAIM_FORBIDDEN`、`MIGRATION_EVIDENCE_INCOMPLETE` | deterministic migration test kit；release/clean CI | follows public major |
| `CTR-ITEM-30-015` | external consumer migration recipe | exact consumer source-lock row + Prologue tarball/compat digests → validated migration recipe with tracked-file read policy, exact external write allowlist and install/validation argv | `CONSUMER_PACKET_INVALID`、`CONSUMER_PACKET_SOURCE_DRIFT`、`CONSUMER_PACKET_PATH_INVALID`、`CONSUMER_PACKET_COMMAND_INVALID` | fixtures for four consumers；consumer owner/runtime | recipe schema 1；source row or command/write policy change requires review |
| `CTR-ITEM-30-016` | external consumer conformance runner | exact migration recipe + detached worktree + Prologue tarball → `ConsumerConformanceResult` only after revision/path/command/tarball/Host/forbidden scans all match | `CONSUMER_SOURCE_DRIFT`、`CONSUMER_EXTERNAL_WRITE_SCOPE_VIOLATION`、`CONSUMER_EXTERNAL_COMMAND_INCOMPLETE`、`CONSUMER_EXTERNAL_HOST_CONFORMANCE_MISSING`、`CONSUMER_CLEANUP_FAILED` | tampered/missing/complete recipes；MIG-03～06/MIG-10/AC-22 Gate | result schema 1；synthetic fixture never substitutes for real detached-worktree build/test |
| `CTR-ITEM-30-017` | captured surface/lock Domain closure（001-A） | `{ surfaceDisposition, consumerSourceLock }` 值 → 5/442/289/28 冻结计数；不读路径、不 git、不 Host | `MIGRATION_ENTRY_INVALID`、`MIGRATION_DISPOSITION_INVALID`、`MIGRATION_MECHANISM_INVALID`、`MIGRATION_SURFACE_DUPLICATE`、`MIGRATION_EXPORT_UNCLASSIFIED`、`MIGRATION_CONSUMER_SYMBOL_UNMAPPED`、`MIGRATION_SOURCE_ROLE_MISMATCH`、`MIGRATION_MANIFEST_STALE` | `FX-ITEM-30-018` + 两份已入库 JSON；001 freezeSnapshot / 002 live inventory | schema `1`；live HEAD / API Report 复算 / WO 投影进入本切片为 breaking |
| `CTR-ITEM-30-018` | injected target Contract set（001-B） | `{ surfaceDisposition, consumerSourceLock, contractCatalog }` → 001-A 后再求交 group CTR/BEH ⊆ catalog | 001-A 码 + `MIGRATION_TARGET_CONTRACT_MISSING`、`MIGRATION_TARGET_CONTRACT_UNFROZEN`、`MIGRATION_TARGET_CONTRACT_PATTERN_FORBIDDEN` | `FX-ITEM-30-019`；catalog 由测试从 live JSON 收集 | schema `1`；读 docs catalog / live HEAD / 标 001 ready 为 breaking |

### CTR-ITEM-30-017 captured surface/lock Domain closure（001-A）

`WO-ITEM-30-001-A` 冻结 `closeAdeptifySurfaceInventoryV1`：只闭合已捕获 surface + lock JSON 值的 5/442/289 分配与四消费者 production-import 可迁移性。不 freezeSnapshot。不 git。不 Host。已关闭 ACT-001 的 JSON 闭包半边。001 整页仍 blocked。

- **Surface：** `packages/adeptify-compat/src/domain/surface-inventory.ts#closeAdeptifySurfaceInventoryV1`。无 public export。
- **输入 / 输出：** closed `{ surfaceDisposition, consumerSourceLock }` → frozen `{ schemaVersion:1, entrypointCount:5, exportedRowCount:442, uniqueSymbolCount:289, groupCount:28, sourceBaselineCount:2, consumerIds, unclassifiedCount:0, duplicateAssignmentCount:0, unmigratableConsumerSymbolCount:0, consumerProductionImportCount }`。
- **稳定错误：** `MIGRATION_ENTRY_INVALID`、`MIGRATION_DISPOSITION_INVALID`、`MIGRATION_MECHANISM_INVALID`、`MIGRATION_SURFACE_DUPLICATE`、`MIGRATION_EXPORT_UNCLASSIFIED`、`MIGRATION_CONSUMER_SYMBOL_UNMAPPED`、`MIGRATION_SOURCE_ROLE_MISMATCH`、`MIGRATION_MANIFEST_STALE`。
- **Mock / 消费方：** focused `FX-ITEM-30-018`。不要冻 001 整页。

### CTR-ITEM-30-018 注入 catalog 的 target Contract 闭集（001-B）

`WO-ITEM-30-001-B` 冻结 `closeAdeptifyTargetContractSetV1`：必须先调用 001-A，再把 group 声明的 exact CTR/BEH 与注入 `contractCatalog` 求交。不读 `docs/`。不 git。不 Host。已关闭 leftover `CTR-ITEM-30-003` 的注入 catalog 存在性半边。001 整页仍 blocked。

- **Surface：** `packages/adeptify-compat/src/domain/target-contract-set.ts#closeAdeptifyTargetContractSetV1`。无 public export。
- **输入 / 输出：** closed `{ surfaceDisposition, consumerSourceLock, contractCatalog }` → frozen `{ schemaVersion:1, catalogRevision, targetContractCount, targetBehaviorCount, missingCount:0, forbiddenPatternCount:0, entrypointCount:5, uniqueSymbolCount:289 }`。
- **稳定错误：** 001-A 全部码 + `MIGRATION_TARGET_CONTRACT_MISSING` / `MIGRATION_TARGET_CONTRACT_UNFROZEN` / `MIGRATION_TARGET_CONTRACT_PATTERN_FORBIDDEN`。
- **Mock / 消费方：** focused `FX-ITEM-30-019`。测试现场收集 unique CTR/BEH。不要冻 001 整页。
- **版本：** `1`。live HEAD / API Report 复算 / WO 投影 / 015/016 / 001 整页进入本切片为 breaking。

## 错误、安全与版本不变量

- 所有错误只含 stable code、entry/slice/consumer ref、digest、count 与 safe reason code；不得包含 secret、credential、用户正文、raw query、absolute path 或 arbitrary source line。
- `vendor` 必须有 exact source revision、relative files、license、copyright、destination 与 approved VENDOR ref；否则零字节复制。作者授权不替代登记。
- `reshape` 必须有至少一个 canonical target Contract 和可执行 conformance；只写 rationale 不算迁移。
- `app-owned` 必须指明 consumer、唯一 App owner 与 boundary Contract；compat 不可持久化产品对象。
- `drop` 必须有未消费、重复入口、产品 UI/Shell 或不安全 escape hatch 的证据；不能因为 Nexus 退役而 drop 通用能力。
- compat 只能依赖 `@prologue/sdk`；SDK、clean new App 与 canonical examples 禁止依赖 compat。compat 不能依赖 Adeptify checkout、path 或 git runtime package。
- manifest / receipt 按内容寻址且不可覆盖。新增可选 evidence 为 minor；改变 disposition 语义、cutover invariant、identity mapping、security Gate 或 error meaning 为 major + migration review。
- post-cutover guard 不是产品仓库的第二 owner：它只阻止旧 durable-write surface 扩张，并允许具名 migration/read-only bridge/docs 路径；`violationCount>0`、规则 digest 漂移或 receipt 缺失都阻止 `cutover_committed→observing` 与 compat removal。Cognia 的 reverse package/bridge 是真实 source evidence，包内 secret/keychain/token/raw Provider payload 必须显式 excluded，正文重加密后才进入 canonical owner；Adeptify 产品 Domain materialization 仍是 App-owned transform，不能进入通用 DataMigration API。
- Mock 共享 manifest validator、state reducer、idempotency与 error mapping，但不能证明真实 Tauri Host、Keychain、sandbox、network、filesystem 或 crash durability。
- Prologue Work Order 只生成 content-addressed external packet 与验证器，不从当前 checkout 越权写另一个产品仓库。外部 Runtime 必须在 consumer owner 授权后、exact clean revision 上执行，只能写 packet allowlist，且不得读取未跟踪文件、`.env`、Keychain 或真实 Provider key；回传 manifest 只含 digest、bounded command receipt 与 Host receipt ref。没有 authorization 或 imported external evidence 时，synthetic conformance 不能关闭 MIG-03～06/MIG-10/AC-22。
