# ITEM-01 Repository Governance Contracts

Contract version：`1.0.0-rc.1`。

## 公共类型与方法

```ts
export type PublicSpecifier =
  | "@prologue/sdk" | "@prologue/sdk/model" | "@prologue/sdk/session"
  | "@prologue/sdk/function" | "@prologue/sdk/app-data"
  | "@prologue/sdk/agent" | "@prologue/sdk/character"
  | "@prologue/sdk/memory" | "@prologue/sdk/skill" | "@prologue/sdk/tool"
  | "@prologue/sdk/artifact" | "@prologue/sdk/mcp"
  | "@prologue/sdk/source" | "@prologue/sdk/delivery" | "@prologue/sdk/data-source"
  | "@prologue/sdk/host/tauri" | "@prologue/sdk/testing";

export type ApiCompatibilityVerdict = "compatible" | "review_required" | "breaking";

export interface PackageExportResolution {
  readonly specifier: PublicSpecifier;
  readonly importPath: string;
  readonly typesPath: string;
  readonly environments: readonly ("node" | "browser" | "tauri")[];
}

export interface ApiCompatibilityReport {
  readonly schemaVersion: 1;
  readonly verdict: ApiCompatibilityVerdict;
  readonly baselineDigest: string;
  readonly candidateDigest: string;
  readonly changes: readonly { readonly code: string; readonly symbol: string }[];
}

export interface PackageIntegrityReport {
  readonly schemaVersion: 1;
  readonly tarballDigest: string;
  readonly passed: boolean;
  readonly truncated: boolean;
  readonly findings: readonly {
    readonly ruleId: string;
    readonly relativeRef: string;
    readonly contentDigest?: string;
  }[];
}

export interface BuildManifest {
  readonly schemaVersion: 1;
  readonly packageName: "@prologue/sdk";
  readonly packageVersion: string;
  readonly sourceRevision: string;
  readonly toolchainDigest: string;
  readonly apiReportDigest: string;
  readonly tarballDigest: string;
  readonly sbomRef: string;
}

export type CapabilityCoverageSourceRef =
  | "docs/requirements.md#6.3"
  | "docs/requirements.md#6.5"
  | "docs/requirements.md#6.10";

export type CapabilityEvidenceState =
  | "accepted" | "submitted" | "missing" | "superseded" | "rejected";

export type CapabilityCoverageIssueCode =
  | "CAPABILITY_COVERAGE_INPUT_INVALID"
  | "CAPABILITY_COVERAGE_SPEC_INVALID"
  | "CAPABILITY_SCOPE_DRIFT"
  | "TRACEABILITY_MANIFEST_INVALID"
  | "CAPABILITY_LINK_MISSING"
  | "CAPABILITY_GATE_MISSING"
  | "CAPABILITY_EVIDENCE_MISSING"
  | "CAPABILITY_EVIDENCE_NOT_ACCEPTED"
  | "EVIDENCE_SET_DIGEST_MISMATCH";

export interface CapabilityCoverageSectionSnapshot {
  readonly sourceRef: CapabilityCoverageSourceRef;
  readonly sourceDigest: string;
  readonly rowKeys: readonly string[];
}

export interface CapabilityCoverageGateInput {
  readonly sectionSnapshots: readonly CapabilityCoverageSectionSnapshot[];
  readonly coverageSpecBytes: Uint8Array;
  readonly traceManifestBytes: Uint8Array;
  readonly acceptedEvidenceSetDigest: string;
}

export interface CapabilityCoverageRow {
  readonly sourceRef: CapabilityCoverageSourceRef;
  readonly sourceRowKey: string;
  readonly exactRequirementIds: readonly string[];
  readonly traceRowKeys: readonly string[];
  readonly linkState: "linked" | "missing";
  readonly gateRefs: readonly string[];
  readonly gateState: "satisfied" | "missing";
  readonly evidenceRefs: readonly string[];
  readonly evidenceState: CapabilityEvidenceState;
  readonly verdict: "pass" | "fail";
  readonly issueCodes: readonly CapabilityCoverageIssueCode[];
}

export interface CapabilityCoverageReport {
  readonly schemaVersion: 1;
  readonly verdict: "pass" | "fail";
  readonly sectionDigests: readonly {
    readonly sourceRef: CapabilityCoverageSourceRef;
    readonly sourceDigest: string;
  }[];
  readonly coverageSpecDigest: string;
  readonly traceManifestDigest: string;
  readonly acceptedEvidenceSetDigest: string;
  readonly rows: readonly CapabilityCoverageRow[];
  readonly truncated: boolean;
  readonly reportDigest: string;
}

export interface GovernanceGate {
  resolveExport(specifier: string, environment: "node" | "browser" | "tauri"):
    Promise<PackageExportResolution>;
  compareApi(input: {
    baselineReport: Uint8Array;
    candidateReport: Uint8Array;
    releaseType: "patch" | "minor" | "major";
  }): Promise<ApiCompatibilityReport>;
  inspectPackage(input: {
    tarballPath: string;
    vendorRegistryPath: string;
    dependencyPolicyPath: string;
  }): Promise<PackageIntegrityReport>;
  createBuildManifest(input: Omit<BuildManifest, "schemaVersion" | "tarballDigest"> & {
    tarballBytes: Uint8Array;
  }): Promise<BuildManifest>;
  verifyCapabilityCoverage(input: CapabilityCoverageGateInput):
    Promise<CapabilityCoverageReport>;
}
```

`GovernanceGate` 与 `CapabilityCoverageReport` 是 build-time tool contract，不从 `@prologue/sdk` runtime root 或 `@prologue/sdk/testing` 导出。Runtime root 在 ITEM-02 前只导出 `PACKAGE_NAME: "@prologue/sdk"` 与 `SDK_VERSION: string`；不伪造 Runtime capability。

## Quick AI App composition Contract

```ts
export type CapabilityPresetId = "model_only" | "finite_ai_workflow" | "local_agent";
export type RuntimeModuleId =
  | "model" | "session" | "function" | "app-data" | "tool" | "skill"
  | "agent" | "character" | "memory" | "artifact" | "mcp";

export interface RuntimePresetRequest {
  readonly preset: CapabilityPresetId;
  readonly enable?: readonly RuntimeModuleId[];
  readonly disable?: readonly RuntimeModuleId[];
}

export interface RuntimeCompositionPlan {
  readonly schemaVersion: 1;
  readonly preset: CapabilityPresetId;
  readonly requestedModules: readonly RuntimeModuleId[];
  readonly requiredHostCapabilities: readonly string[];
  readonly optionalHostCapabilities: readonly string[];
  readonly planDigest: string;
}

export interface RuntimeCapabilityTruthReceipt {
  readonly schemaVersion: 1;
  readonly compositionPlanDigest: string;
  readonly hostManifestDigest: string;
  readonly effectiveModules: readonly Readonly<{
    module: RuntimeModuleId;
    state: "ready" | "unavailable" | "disabled";
    implementationFingerprint?: string;
    reasonCode?: string;
  }>[];
  readonly receiptDigest: string;
}

export interface AiAppStarterManifest {
  readonly schemaVersion: 1;
  readonly starter:
    | "minimal-model" | "finite-workflow" | "multimodal"
    | "local-first-data" | "local-agent" | "flyleaf-shaped-adapter";
  readonly preset: CapabilityPresetId;
  readonly publicSpecifiers: readonly PublicSpecifier[];
  readonly appOwnedFiles: readonly string[];
  readonly sdkOwnedCapabilities: readonly string[];
  readonly validations: readonly string[];
}
```

`resolveRuntimePreset` 是纯 composition resolver；它把 preset 展开为显式 module/capability plan，不创建 Runtime、Host、repository 或产品对象。ITEM-02 的 `createRuntime` 消费 plan 并在 Host handshake 后生成 truth receipt；任何 required module/capability unavailable 时 Runtime 不进入 ready。Preset 是便利别名，不是第三套 Policy，也不能使 App 跳过 exact Contract/attachment。

## 合同表

| Contract ID | Surface | Input / output | Error codes | Test double / consumer | Version |
|---|---|---|---|---|---|
| CTR-ITEM-01-001 | Package export resolver | `resolveExport(specifier, environment) → PackageExportResolution`；specifier 只允许上面的 closed union | `PACKAGE_EXPORT_UNKNOWN`、`PACKAGE_TARGET_UNSUPPORTED`、`DEEP_IMPORT_FORBIDDEN` | fixture tarball resolver；第三方 App、ITEM-27、ITEM-30 | npm SemVer；删除/改名/target 变化为 major |
| CTR-ITEM-01-002 | API compatibility gate | `compareApi` 返回稳定排序 `ApiCompatibilityReport` | `API_REPORT_INVALID`、`API_BASELINE_MISSING`、`BREAKING_CHANGE_UNDECLARED` | additive/breaking reports；CI/release owner | gate schema `1`；分类规则改变升 major |
| CTR-ITEM-01-003 | Package integrity gate | `inspectPackage` 返回有界 finding；passed 仅在 scanner 全部运行且零 deny finding | `FORBIDDEN_DEPENDENCY`、`UNREGISTERED_VENDOR`、`SECRET_DETECTED`、`PACKAGE_CONTENT_FORBIDDEN`、`SCANNER_UNAVAILABLE` | clean/contaminated tarball；CI、ITEM-30 | report schema `1`；新 deny rule 为 review_required |
| CTR-ITEM-01-004 | Build identity / RC staging | `createBuildManifest` 绑定 source/toolchain/API/tarball/SBOM digest；同 package version 由 lease fencing | `BUILD_INPUT_INVALID`、`PROVENANCE_INCOMPLETE`、`BUILD_NON_DETERMINISTIC`、`RELEASE_VERSION_CONFLICT`、`STAGING_INCOMPLETE` | deterministic clock/source；release、support | manifest schema `1`；内容寻址 |
| CTR-ITEM-01-005 | Testing entrypoint policy | `@prologue/sdk/testing` 只导出生产 Contract 的显式 test factories 与 capability declarations | `MOCK_CAPABILITY_NOT_CONFIGURED`、`MOCK_CONTRACT_MISMATCH`、`MOCK_SECURITY_CLAIM_FORBIDDEN` | 本身为 test surface；所有 Item 与 clean consumer | 跟随对应 public contract major |
| CTR-ITEM-01-006 | capability preset / truth receipt | closed preset + explicit module overrides → deterministic composition plan；Host handshake 后返回 requested/effective/unavailable truth | `CAPABILITY_PRESET_UNKNOWN`、`CAPABILITY_OVERRIDE_CONFLICT`、`RUNTIME_CAPABILITY_UNAVAILABLE`、`CAPABILITY_TRUTH_INVALID` | deterministic resolver + Host matrix；ITEM-02/27/30、所有 starter | preset schema 1；module expansion 变化需 API/behavior review |
| CTR-ITEM-01-007 | starter matrix / App adapter boundary | exact `AiAppStarterManifest`、published tarball、App-owned Contract/Function/Tool inputs → clean model/finite/multimodal/data/agent/adapter consumers + Host-swap receipt | `STARTER_MANIFEST_INVALID`、`STARTER_CAPABILITY_MISMATCH`、`ADAPTER_BOUNDARY_VIOLATION`、`HOST_SWAP_PARITY_FAILED` | copied clean workspaces；new App/AC-24 | starter manifest 1；template files project-owned |
| CTR-ITEM-01-008 | five-domain integration owner | exact Character/Memory/Skill/Tool/Artifact/MCP public contracts + clean tarball → one root integration manifest/run/evidence | `FIVE_DOMAIN_CONTRACT_MISSING`、`FIVE_DOMAIN_OWNER_VIOLATION`、`FIVE_DOMAIN_E2E_FAILED` | domain test kits + Tauri consumer；AC-5/AC-13 | integration manifest 1；domain schemas remain owned by Items 18–23 |
| CTR-ITEM-01-009 | exact capability coverage conformance gate | `requirements.md` §6.3/§6.5/§6.10 的三份 exact section snapshot + `FX-ITEM-01-012` reviewed mapping + machine trace manifest + accepted evidence-set digest → 每个 source row 的 exact requirement/link/gate/evidence 状态与 `CapabilityCoverageReport`；仅当 expected exact-set 相等、无 scope drift 且全部 required evidence 为 accepted 时 pass | `CAPABILITY_COVERAGE_INPUT_INVALID`、`CAPABILITY_COVERAGE_SPEC_INVALID`、`CAPABILITY_SCOPE_DRIFT`、`TRACEABILITY_MANIFEST_INVALID`、`CAPABILITY_LINK_MISSING`、`CAPABILITY_GATE_MISSING`、`CAPABILITY_EVIDENCE_MISSING`、`CAPABILITY_EVIDENCE_NOT_ACCEPTED`、`EVIDENCE_SET_DIGEST_MISMATCH` | reviewed golden spec + synthetic trace/evidence manifests；CI、M8/1.0 release owner；关闭 G4/G5/AC-12/AC-15/AC-16 | report/spec schema `1`；任何 row-key、in-scope disposition、required gate 或 acceptance 语义变化必须 security/governance review |

## 错误与安全上下文

所有 gate error 形状固定为：

```ts
export interface GovernanceError extends Error {
  readonly code:
    | "PACKAGE_EXPORT_UNKNOWN" | "PACKAGE_TARGET_UNSUPPORTED" | "DEEP_IMPORT_FORBIDDEN"
    | "API_REPORT_INVALID" | "API_BASELINE_MISSING" | "BREAKING_CHANGE_UNDECLARED"
    | "FORBIDDEN_DEPENDENCY" | "UNREGISTERED_VENDOR" | "SECRET_DETECTED"
    | "PACKAGE_CONTENT_FORBIDDEN" | "SCANNER_UNAVAILABLE" | "BUILD_INPUT_INVALID"
    | "PROVENANCE_INCOMPLETE" | "BUILD_NON_DETERMINISTIC" | "RELEASE_VERSION_CONFLICT"
    | "STAGING_INCOMPLETE" | "MOCK_CAPABILITY_NOT_CONFIGURED"
    | "MOCK_CONTRACT_MISMATCH" | "MOCK_SECURITY_CLAIM_FORBIDDEN"
    | "CAPABILITY_PRESET_UNKNOWN" | "CAPABILITY_OVERRIDE_CONFLICT"
    | "RUNTIME_CAPABILITY_UNAVAILABLE" | "CAPABILITY_TRUTH_INVALID"
    | "STARTER_MANIFEST_INVALID" | "STARTER_CAPABILITY_MISMATCH"
    | "ADAPTER_BOUNDARY_VIOLATION" | "HOST_SWAP_PARITY_FAILED"
    | "FIVE_DOMAIN_CONTRACT_MISSING" | "FIVE_DOMAIN_OWNER_VIOLATION"
    | "FIVE_DOMAIN_E2E_FAILED" | "CAPABILITY_COVERAGE_INPUT_INVALID"
    | "CAPABILITY_COVERAGE_SPEC_INVALID" | "CAPABILITY_SCOPE_DRIFT"
    | "TRACEABILITY_MANIFEST_INVALID" | "CAPABILITY_LINK_MISSING"
    | "CAPABILITY_GATE_MISSING" | "CAPABILITY_EVIDENCE_MISSING"
    | "CAPABILITY_EVIDENCE_NOT_ACCEPTED" | "EVIDENCE_SET_DIGEST_MISMATCH";
  readonly retryable: boolean;
  readonly ruleId?: string;
  readonly relativeRef?: string;
  readonly causeRef?: string;
}
```

不得包含绝对路径、环境变量值、文件正文、token、registry credential 或 raw scanner match。Finding 按 `ruleId,relativeRef,contentDigest` 稳定排序；超过 200 条时返回前 200 条和 `truncated: true`，但 verdict 仍失败。

## 状态与版本不变量

- RC staging 状态只有 `building → verified → publish_authorized → published`，以及 `failed | quarantined`；`failed/quarantined` 不可直接进入 `published`。
- RC exports 固定为上述 17 个 specifier；`model/session/function/app-data/source/delivery/data-source` 是 Nexus 与真实消费者所需的无 UI 原生 SDK 面。新 subpath 是 minor/additive，删除、重命名或改变现有 environment support 是 major/breaking。
- Preset expansion 必须 canonical-sort 后 hash；同一 request/Host manifest 产生 byte-stable plan/truth。`unavailable` 不能投影为 `ready`，TestKit capability 不能冒充 Tauri security；Host swap 只允许 adapter/composition 变化，App-owned Contract/Function/Tool/domain files digest 必须不变。
- five-domains integration root 只编排各领域 public facade；Character/Memory/Skill/Tool/Artifact/MCP 的 repository/handler/schema owner 仍分别归 ITEM-18～23，integration 不能 deep import 或代写。
- Capability coverage gate 只读三份 section snapshot、reviewed coverage spec、machine trace manifest 与 accepted evidence-set receipt，不能修改 requirements、trace、evidence 或 SSOT。`sectionSnapshots` 必须恰好覆盖三个 closed `sourceRef`，每个 `sourceRowKey`、exact requirement ID、trace row、gate ref 与 evidence ref 必须 canonical-sort 且不得重复；缺失和额外项都 fail。
- `acceptedEvidenceSetDigest` 是按 `(workOrderId,revision,evidenceManifestDigest,reviewDecisionDigest)` 排序后的 accepted evidence-set canonical digest；trace manifest 声明的 digest 必须与输入一致。`submitted`、`superseded`、`rejected`、自测成功或 broad test/example 标签都不等于 `accepted`，不能关闭任一 exact row。
- §6.3/§6.5/§6.10 任一 reviewed row-key、原文 digest 或 in-scope disposition 漂移时返回 `CAPABILITY_SCOPE_DRIFT`，要求先升级 `FX-ITEM-01-012` 并复审；gate 不自动推断新映射。报告按 `(sourceRef,sourceRowKey)` 稳定排序，只保留 stable refs/digests/state/code；最多 500 rows，超过时 `truncated=true` 且 verdict 仍为 fail，不含 evidence body、绝对路径或 secret。
- API report 从 emitted declaration graph 生成；source barrel 不是 oracle。
- BuildManifest 不含时间戳、绝对路径或非确定随机值。签名/外部 registry receipt 可作为 manifest 之外的发布 evidence。
- Mock 与 Runtime 共享 public type/error/state fixture，但 Host-only encryption、keychain、sandbox、network 和 crash durability 必须标为 `unsupported`，不能由 memory fake 宣称。
