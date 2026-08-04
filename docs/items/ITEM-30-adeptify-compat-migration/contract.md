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
  readonly usedEntryIds: readonly string[];
  readonly targetContractIds: readonly ContractId[];
  readonly compatExportIds: readonly string[];
  readonly dataManifestRefs: readonly ExactRef<"data-migration-manifest">[];
  readonly hostGate: "tauri_required";
}
```

`ContractId` 必须是单个、存在且已冻结的 `CTR-ITEM-xx-yyy`；validator 禁止 wildcard、range、Item ID 或 “latest”。一个 entry 必须且只能有一个 decision variant 和一个 mechanism。旧 `keep` 根据是否复制实现归一为 `vendor` 或 `reshape`；旧 `adapter` 归一为 mechanism=`compat`，不能作为 disposition。`vendor|reshape` 通常配 `canonical`，需要临时输入/输出翻译时可配 `compat`；持久数据转换必须配 `data-migrate`；`drop` 只能配 `none`；`app-owned` 只能配 `canonical|compat|data-migrate` 且必须有 named App owner。非法组合在生成代码或复制数据前失败。

## Nexus 248 exact feature closure

唯一源清单为 Adeptify fixed revision 的 `docs/project/nexus-ai-workbench/reference/00-feature-checklist.md`，其 checklist digest、7 个不计入 feature 总数的 foundations、原始 `195 in-scope + 53 N/A` 与当前 `187 in-scope + 61 N/A` 必须写入 source snapshot。validator 从这份 pinned checklist 得到恰好 248 个 exact `NX-*` ID；`docs/migration/nexus-feature-disposition.yaml` 中每个 ID 必须恰好出现一次，不能用 family、prefix、range、标题或“同类能力”替代。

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
  readonly dataReceiptRefs: readonly ExactRef<"data-migration-receipt">[];
  readonly verificationDigest?: string;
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
```

Inventory Port 只读 source。DataMigrationPort 只能调用 manifest 指定的 canonical target owner；不得直写 storage。Cutover Port 只能编排 owner-provided fencing/enable receipts，不成为业务数据 writer。

## 合同表

| Contract ID | Surface | Input / output | Stable errors | Mock / consumer | Version |
|---|---|---|---|---|---|
| `CTR-ITEM-30-001` | source snapshot | exact repo/revision → immutable digest-bound snapshot | `MIGRATION_SOURCE_NOT_FOUND`、`MIGRATION_SOURCE_DIRTY`、`MIGRATION_REVISION_MISMATCH` | fixture repository；inventory tool | snapshot schema `1` |
| `CTR-ITEM-30-002` | inventory / disposition / mechanism | source/callsite evidence → one classified entry | `MIGRATION_ENTRY_INVALID`、`MIGRATION_DISPOSITION_INVALID`、`MIGRATION_MECHANISM_INVALID`、`MIGRATION_EVIDENCE_INCOMPLETE` | AST/report fixtures；planner | entry schema `1` |
| `CTR-ITEM-30-003` | target Contract validation | exact IDs → frozen target set | `MIGRATION_TARGET_CONTRACT_MISSING`、`MIGRATION_TARGET_CONTRACT_UNFROZEN`、`MIGRATION_TARGET_CONTRACT_PATTERN_FORBIDDEN` | contract catalog fake；all entries | catalog revision pinned |
| `CTR-ITEM-30-004` | coverage | inventory + consumer manifests → zero-gap receipt | `MIGRATION_CALLSITE_UNCLASSIFIED`、`MIGRATION_EXPORT_UNCLASSIFIED`、`MIGRATION_MANIFEST_STALE` | add/remove callsite fixtures；release Gate | coverage algorithm versioned |
| `CTR-ITEM-30-005` | Nexus capability mine | pinned checklist + 248 exact feature records → set equality、unique disposition、target/evidence coverage 与 deterministic index digest | `NEXUS_FEATURE_MISSING`、`NEXUS_FEATURE_DUPLICATE`、`NEXUS_SOURCE_MISMATCH`、`NEXUS_TARGET_MISSING`、`NEXUS_DROP_UNJUSTIFIED`、`NEXUS_PRODUCT_BOUNDARY_INVALID` | exact feature disposition fixture；AC-23 Gate | checklist/index schema versioned；feature identity/decision/target semantics change requires migration review |
| `CTR-ITEM-30-006` | vendor provenance | vendor decision → approved provenance receipt | `VENDOR_ENTRY_MISSING`、`VENDOR_REVISION_MISMATCH`、`VENDOR_LICENSE_UNAPPROVED`、`VENDOR_DESTINATION_CONFLICT` | approved/denied registry fake；governance | registry entry immutable |
| `CTR-ITEM-30-007` | compat export / adapter | proven legacy call → pure canonical translation | `COMPAT_EXPORT_UNPROVEN`、`COMPAT_INPUT_UNSUPPORTED`、`COMPAT_IDENTITY_AMBIGUOUS`、`COMPAT_ERROR_UNMAPPABLE` | per-consumer adapter fixture；four consumers | package SemVer + sunset gate |
| `CTR-ITEM-30-008` | data inspect / prepare | exact manifest/source snapshot → bounded plan | `DATA_MIGRATION_SCHEMA_UNSUPPORTED`、`DATA_MIGRATION_IDENTITY_CONFLICT`、`DATA_MIGRATION_SECRET_REENTRY_REQUIRED`、`DATA_MIGRATION_ROOT_REAUTH_REQUIRED` | recorded stores；consumer owner | manifest/transform version pinned |
| `CTR-ITEM-30-009` | data apply / verify / rollback | plan + idempotency → receipt/checksum/rollback | `DATA_MIGRATION_CHECKSUM_MISMATCH`、`DATA_MIGRATION_PARTIAL`、`DATA_MIGRATION_ROLLBACK_FAILED`、`DATA_MIGRATION_RECONCILIATION_REQUIRED` | crash/corrupt/CAS store；cutover | receipt schema `1` |
| `CTR-ITEM-30-010` | cutover state machine | fenced owner receipts + CAS/idempotency → cutover receipt | `CUTOVER_INVALID_TRANSITION`、`CUTOVER_REVISION_CONFLICT`、`CUTOVER_DOUBLE_OWNER`、`CUTOVER_RESULT_UNKNOWN` | deterministic coordinator；consumer owner | protocol `1` |
| `CTR-ITEM-30-011` | no-double-call/write probe | operation/owner evidence → one-live-owner verdict | `CUTOVER_DOUBLE_PROVIDER_CALL`、`CUTOVER_DOUBLE_EFFECT`、`CUTOVER_DOUBLE_WRITE`、`CUTOVER_SHADOW_EXECUTE_FORBIDDEN` | call/write counters；AC-20 Gate | probe schema `1` |
| `CTR-ITEM-30-012` | consumer conformance | exact consumer manifest + tarball + all scenario-required canonical receipts → independent verdict；Collision 必须带 `CTR-ITEM-21-014` process-local attachment receipt，Pocket Museum 必须带 `CTR-ITEM-13-013`→`CTR-ITEM-04-014` native intake receipt，Quick App 只消费 ITEM-01 的 preset/starter truth | `CONSUMER_COMPILE_FAILED`、`CONSUMER_BEHAVIOR_FAILED`、`CONSUMER_HOST_GATE_FAILED`、`CONSUMER_DEPENDENCY_DIRTY`、`CONSUMER_CANONICAL_RECEIPT_MISSING` | four isolated fixtures；AC-22 Gate；AC-24 consumer evidence only | each manifest independently versioned；scenario-required receipt set is digest-bound |
| `CTR-ITEM-30-013` | removal Gate | exact compat slice + consumer/import/dependency/state evidence → removable/blocked | `COMPAT_CONSUMERS_REMAIN`、`COMPAT_IMPORTS_REMAIN`、`COMPAT_STATE_REMAINS`、`COMPAT_OBSERVATION_INCOMPLETE` | stale/clean graph fixtures；release owner | Gate rule versioned |
| `CTR-ITEM-30-014` | Runtime / Mock / evidence parity | same manifests/errors/state fixtures → parity + completion evidence | `MIGRATION_MOCK_CONTRACT_MISMATCH`、`MIGRATION_MOCK_HOST_CLAIM_FORBIDDEN`、`MIGRATION_EVIDENCE_INCOMPLETE` | deterministic migration test kit；release/clean CI | follows public major |

## 错误、安全与版本不变量

- 所有错误只含 stable code、entry/slice/consumer ref、digest、count 与 safe reason code；不得包含 secret、credential、用户正文、raw query、absolute path 或 arbitrary source line。
- `vendor` 必须有 exact source revision、relative files、license、copyright、destination 与 approved VENDOR ref；否则零字节复制。作者授权不替代登记。
- `reshape` 必须有至少一个 canonical target Contract 和可执行 conformance；只写 rationale 不算迁移。
- `app-owned` 必须指明 consumer、唯一 App owner 与 boundary Contract；compat 不可持久化产品对象。
- `drop` 必须有未消费、重复入口、产品 UI/Shell 或不安全 escape hatch 的证据；不能因为 Nexus 退役而 drop 通用能力。
- compat 只能依赖 `@prologue/sdk`；SDK、clean new App 与 canonical examples 禁止依赖 compat。compat 不能依赖 Adeptify checkout、path 或 git runtime package。
- manifest / receipt 按内容寻址且不可覆盖。新增可选 evidence 为 minor；改变 disposition 语义、cutover invariant、identity mapping、security Gate 或 error meaning 为 major + migration review。
- Mock 共享 manifest validator、state reducer、idempotency与 error mapping，但不能证明真实 Tauri Host、Keychain、sandbox、network、filesystem 或 crash durability。
