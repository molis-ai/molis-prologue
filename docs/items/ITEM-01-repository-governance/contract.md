# ITEM-01 Repository Governance Contracts

Contract version：`1.0.0-rc.36`。

## 公共类型与方法

```ts
export type PublicSpecifier =
  | "@prologue/sdk" | "@prologue/sdk/model" | "@prologue/sdk/session"
  | "@prologue/sdk/function" | "@prologue/sdk/app-data"
  | "@prologue/sdk/agent" | "@prologue/sdk/character"
  | "@prologue/sdk/memory" | "@prologue/sdk/skill" | "@prologue/sdk/tool"
  | "@prologue/sdk/artifact" | "@prologue/sdk/mcp"
  | "@prologue/sdk/source" | "@prologue/sdk/delivery" | "@prologue/sdk/data-source"
  | "@prologue/sdk/plugin" | "@prologue/sdk/hooks" | "@prologue/sdk/permissions"
  | "@prologue/sdk/ui-control"
  | "@prologue/sdk/host/tauri" | "@prologue/sdk/testing";

export type ApiCompatibilityVerdict = "compatible" | "review_required" | "breaking";
export type ApiReleaseType = "patch" | "minor" | "major";
export type ApiMemberKind = "namespace" | "type" | "value" | "value_type";
export type ApiChangeCompatibility = "additive" | "breaking";

export interface PackageExportResolution {
  readonly specifier: PublicSpecifier;
  readonly importPath: string;
  readonly typesPath: string;
  readonly environments: readonly ("node" | "browser" | "tauri")[];
}

export type ArchitectureRuleId =
  | "DOMAIN_DEPENDENCY_DIRECTION"
  | "APPLICATION_DEPENDENCY_DIRECTION"
  | "PUBLIC_FACADE_DEPENDENCY_DIRECTION"
  | "CONSUMER_PUBLIC_IMPORT_BOUNDARY"
  | "ADEPTIFY_RUNTIME_DEPENDENCY";

export interface ArchitectureFinding {
  readonly ruleId: ArchitectureRuleId;
  readonly relativeRef: string;
  readonly contentDigest: `sha256:${string}`;
  readonly code:
    | "ARCHITECTURE_LAYER_VIOLATION"
    | "DEEP_IMPORT_FORBIDDEN"
    | "FORBIDDEN_DEPENDENCY";
}

export interface ArchitectureReport {
  readonly schemaVersion: 1;
  readonly verdict: "passed" | "failed";
  readonly fixtureDigest: `sha256:${string}`;
  readonly ruleSetDigest: `sha256:${string}`;
  readonly exportManifestDigest: `sha256:${string}`;
  readonly generationIdentityDigest: `sha256:${string}`;
  readonly entrypointPlanDigest: `sha256:${string}`;
  readonly packageManifestSetDigest: `sha256:${string}`;
  readonly sourceSetDigest: `sha256:${string}`;
  readonly scannedSourceFileCount: number;
  readonly scannedPackageManifestCount: number;
  readonly totalFindingCount: number;
  readonly truncated: boolean;
  readonly findings: readonly ArchitectureFinding[];
  readonly reportDigest: `sha256:${string}`;
}

export type ArchitectureScanInput =
  | Readonly<{
      mode: "production";
      abort?: Readonly<{
        signal: AbortSignal;
        code: "ARCHITECTURE_SCAN_CANCELLED" | "ARCHITECTURE_SCAN_TIMEOUT";
      }>;
    }>
  | Readonly<{
      mode: "fixture";
      root: string;
      abort?: Readonly<{
        signal: AbortSignal;
        code: "ARCHITECTURE_SCAN_CANCELLED" | "ARCHITECTURE_SCAN_TIMEOUT";
      }>;
    }>;

/**
 * Hand-authored, build-time public export metadata. It is not a runtime
 * export and its closed `exports` list is the sole input to the later
 * entrypoint generator.
 */
export interface ExportManifest {
  readonly schemaVersion: 2;
  readonly packageName: "@prologue/sdk";
  readonly exports: readonly PackageExportResolution[];
}

/** Raw source binding input to the synchronous, I/O-free planner. */
export interface EntrypointSourceBindingInput {
  readonly specifier: PublicSpecifier;
  readonly ownerItem: string;
  readonly path: string;
  readonly sourceBytes: Uint8Array;
}

/** Canonical preimage only; not a runtime named export. */
export interface GenerationIdentityV1 {
  readonly schemaVersion: 1;
  readonly generatorContract: "entrypoint-generation-v3";
  readonly planSchemaVersion: 1;
  readonly generatedSourceSchemaVersion: 1;
  readonly packageName: "@prologue/sdk";
  readonly packageVersion: "1.0.0-rc.3";
  readonly exportManifestDigest: `sha256:${string}`;
  readonly packageManifestDigest: `sha256:${string}`;
  readonly sourceBindingSetDigest: `sha256:${string}`;
  readonly entries: readonly {
    readonly specifier: PublicSpecifier;
    readonly exportKey: string;
    readonly importPath: string;
    readonly typesPath: string;
    readonly environments: readonly ("node" | "browser" | "tauri")[];
    readonly state: "implemented" | "unavailable";
    readonly reasonCode: "ENTRYPOINT_SOURCE_UNAVAILABLE" | null;
    readonly sourceRefs: readonly {
      readonly ownerItem: string;
      readonly path: string;
      readonly digest: `sha256:${string}`;
    }[];
    readonly generatedSourcePath: string;
    readonly generatedBodyKind:
      | "root-package-info-reexport-v1"
      | "unavailable-empty-module-v1";
  }[];
}

/** Canonical source-binding and generation plan emitted by ACT-ITEM-01-002. */
export interface EntrypointPlan {
  readonly schemaVersion: 1;
  readonly packageName: "@prologue/sdk";
  readonly packageVersion: "1.0.0-rc.3";
  readonly exportManifestDigest: `sha256:${string}`;
  readonly packageManifestDigest: `sha256:${string}`;
  readonly sourceBindingSetDigest: `sha256:${string}`;
  readonly generationIdentityDigest: `sha256:${string}`;
  readonly entries: readonly {
    readonly specifier: PublicSpecifier;
    readonly exportKey: string;
    readonly importPath: string;
    readonly typesPath: string;
    readonly environments: readonly ("node" | "browser" | "tauri")[];
    readonly state: "implemented" | "unavailable";
    readonly reasonCode: "ENTRYPOINT_SOURCE_UNAVAILABLE" | null;
    readonly sourceRefs: readonly {
      readonly ownerItem: string;
      readonly path: string;
      readonly digest: `sha256:${string}`;
    }[];
    readonly generatedSourcePath: string;
    readonly generatedSourceDigest: `sha256:${string}`;
  }[];
  readonly planDigest: `sha256:${string}`;
}

/** Bounded result of one explicit external-scratch emission attempt. */
export interface EntrypointEmissionReceipt {
  readonly schemaVersion: 1;
  readonly status: "passed";
  readonly outcome: "emitted" | "no_op";
  readonly generationIdentityDigest: `sha256:${string}`;
  readonly planDigest: `sha256:${string}`;
  readonly entrypointRoot: "entrypoints";
  readonly files: readonly {
    readonly path: string;
    readonly digest: `sha256:${string}`;
  }[];
  readonly fileSetDigest: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}

export type EntrypointGenerationErrorCode =
  | "ENTRYPOINT_INPUT_INVALID"
  | "ENTRYPOINT_MANIFEST_INVALID"
  | "ENTRYPOINT_PACKAGE_METADATA_INVALID"
  | "ENTRYPOINT_SOURCE_BINDING_INVALID"
  | "ENTRYPOINT_EMPTY_IMPLEMENTATION"
  | "ENTRYPOINT_PLAN_INVALID"
  | "ENTRYPOINT_SCRATCH_INVALID"
  | "ENTRYPOINT_EMIT_CONFLICT"
  | "ENTRYPOINT_EMIT_CANCELLED"
  | "ENTRYPOINT_EMIT_TIMEOUT"
  | "ENTRYPOINT_EMIT_FAILED"
  | "ENTRYPOINT_CLEANUP_FAILED";

export type EntrypointCauseRef =
  | "argv" | "cwd" | "export-manifest" | "package-manifest"
  | "package-info" | "source-binding" | "plan" | "scratch"
  | "entrypoint-stage" | "entrypoint-target" | "cleanup";

export declare class EntrypointGenerationError extends Error {
  readonly code: EntrypointGenerationErrorCode;
  readonly retryable: false;
  readonly causeRef?: EntrypointCauseRef;
}

export function createEntrypointPlan(input: Readonly<{
  readonly exportManifestBytes: Uint8Array;
  readonly packageManifestBytes: Uint8Array;
  readonly sourceBindings: readonly EntrypointSourceBindingInput[];
}>): Readonly<EntrypointPlan>;

export function emitEntrypoints(input: Readonly<{
  readonly plan: EntrypointPlan;
  readonly repositoryRoot: string;
  readonly scratchRoot: string;
  readonly abort?: Readonly<{
    readonly signal: AbortSignal;
    readonly code: "ENTRYPOINT_EMIT_CANCELLED" | "ENTRYPOINT_EMIT_TIMEOUT";
  }>;
}>): Promise<Readonly<EntrypointEmissionReceipt>>;

export interface ApiCompatibilityReport {
  readonly schemaVersion: 2;
  readonly releaseType: ApiReleaseType;
  readonly verdict: ApiCompatibilityVerdict;
  readonly baselineDigest: string;
  readonly candidateDigest: string;
  readonly changes: readonly {
    readonly code: "added" | "removed" | "changed" | "entrypoint_changed";
    readonly compatibility: ApiChangeCompatibility;
    readonly specifier: PublicSpecifier;
    readonly declarationPath: string;
    readonly symbol?: string;
  }[];
  readonly digest: string;
}

/**
 * Canonical build-time description of the exact declaration graph consumed by
 * the API compatibility gate. This report is not a runtime export. It binds
 * every frozen package entrypoint, including intentionally unavailable ones,
 * so an empty module can never be mistaken for implemented capability.
 */
export interface ApiSurfaceReport {
  readonly schemaVersion: 2;
  readonly packageName: "@prologue/sdk";
  readonly packageVersion: string;
  readonly typescriptVersion: "5.9.3";
  readonly entrypointPlanDigest: string;
  readonly declarationGraphDigest: string;
  readonly declarations: readonly {
    readonly path: string;
    readonly byteLength: number;
    readonly digest: string;
  }[];
  readonly entrypoints: readonly {
    readonly specifier: PublicSpecifier;
    readonly state: "implemented" | "unavailable";
    readonly importPath: string;
    readonly typesPath: string;
    readonly declarationDigest: string;
    readonly memberCount: number;
  }[];
  readonly members: readonly {
    readonly specifier: PublicSpecifier;
    readonly declarationPath: string;
    readonly symbol: string;
    readonly kind: ApiMemberKind;
    readonly signature: string;
  }[];
  readonly digest: string;
}

export type ApiReportErrorCode =
  | "API_INPUT_INVALID" | "API_PLAN_INVALID"
  | "API_DECLARATION_EMIT_FAILED" | "API_DECLARATION_GRAPH_INVALID"
  | "API_REPORT_BOUNDS_EXCEEDED" | "API_REPORT_INVALID"
  | "API_BASELINE_MISSING" | "API_BASELINE_INVALID" | "API_BASELINE_MISMATCH"
  | "API_COMPAT_INPUT_INVALID" | "BREAKING_CHANGE_UNDECLARED"
  | "API_REPORT_CANCELLED" | "API_REPORT_TIMEOUT" | "API_REPORT_CLEANUP_FAILED";

export type ApiReportCauseRef =
  | "argv" | "cwd" | "export-manifest" | "package-manifest" | "source-binding"
  | "api-scratch" | "entrypoint-scratch"
  | "entrypoint-plan" | "entrypoint-emission" | "generated-source"
  | "typescript-compiler" | "declaration-graph" | "api-report"
  | "baseline" | "candidate" | "compatibility" | "cleanup";

export declare class ApiReportError extends Error {
  readonly code: ApiReportErrorCode;
  readonly retryable: false;
  readonly causeRef?: ApiReportCauseRef;
}

export interface ApiSurfaceGenerationInput {
  readonly exportManifestBytes: Uint8Array;
  readonly packageManifestBytes: Uint8Array;
  readonly sourceBindings: readonly EntrypointSourceBindingInput[];
  readonly emissionReceipt: EntrypointEmissionReceipt;
  readonly generatedSources: readonly Readonly<{
    readonly path: string;
    readonly bytes: Uint8Array;
  }>[];
}

export function generateApiSurface(
  input: ApiSurfaceGenerationInput,
): Readonly<ApiSurfaceReport>;

export function parseApiSurfaceReport(bytes: Uint8Array): Readonly<ApiSurfaceReport>;
export function parseApiBaselineMarkdown(bytes: Uint8Array): Readonly<ApiSurfaceReport>;
export function renderApiSurfaceMarkdown(report: ApiSurfaceReport): Uint8Array;

export function buildCurrentApiSurface(input: Readonly<{
  readonly repositoryRoot: string;
  readonly abort?: Readonly<{
    readonly signal: AbortSignal;
    readonly code: "API_REPORT_CANCELLED" | "API_REPORT_TIMEOUT";
  }>;
}>): Promise<Readonly<ApiSurfaceReport>>;

export function compareApi(input: Readonly<{
  readonly baseline: ApiSurfaceReport;
  readonly candidate: ApiSurfaceReport;
  readonly releaseType: ApiReleaseType;
}>): Readonly<ApiCompatibilityReport>;

/**
 * `buildCurrentApiSurface` is the only scratch coordinator for the current API
 * candidate. Its outer input has exactly `repositoryRoot` and optional
 * `abort`; callers and CLIs cannot provide either scratch path.
 *
 * After the outer descriptor and repository root are valid, each invocation
 * creates two independent direct children of the canonical OS temporary
 * directory with `mkdtemp`: one `prologue-api-*` orchestration root and one
 * `prologue-entrypoints-*` emitter root. Both are exact real directories with
 * non-empty suffixes, distinct path and device/inode identity, mutually
 * non-containing, outside the repository, empty at issue time and never
 * reused. The API root remains empty as the outer lifecycle/identity fence;
 * only the entrypoint root is passed unchanged as `scratchRoot` to the
 * current validated `emitEntrypoints` API. Nested roots, caller paths and validation
 * bypasses are not compatible inputs.
 *
 * The producer owns both roots from creation through settlement. On every
 * ordinary success or caught failure it verifies their observable component
 * identity, removes the entrypoint root before the API root, independently
 * proves both absent, and emits no success/error bytes before cleanup. Any
 * unproved cleanup overrides the prior result as
 * `API_REPORT_CLEANUP_FAILED/cleanup`. A direct process crash may leave one or
 * both roots, but restart always creates a new pair and never scans, resumes,
 * classifies or reuses an old prefix. These observable checks do not claim
 * dirfd/openat protection against a non-cooperating instantaneous path swap.
 *
 * API cancel/timeout maps to the current emitter's corresponding abort code
 * while preserving the same `AbortSignal`; emitter cancel/timeout maps back to
 * `API_REPORT_CANCELLED`/`API_REPORT_TIMEOUT`. Other validated planner errors
 * map to `API_PLAN_INVALID/entrypoint-plan`, other emitter errors map to
 * `API_PLAN_INVALID/entrypoint-emission`, and scratch creation/identity
 * failures use `API_INPUT_INVALID` with `api-scratch` or
 * `entrypoint-scratch`. Raw predecessor codes, paths and causes never escape.
 */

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
  readonly schemaVersion: 2;
  readonly packageName: "@prologue/sdk";
  readonly packageVersion: string;
  readonly sourceRevision: string;
  readonly toolchainDigest: string;
  readonly entrypointPlanDigest: string;
  readonly declarationGraphDigest: string;
  readonly apiReportDigest: string;
  readonly integrityReportDigest: string;
  readonly tarballDigest: string;
  readonly sbomRef: string;
}

/**
 * Immutable, canonical input to an RC build. It is a build-time contract, not
 * a runtime export. `sourceInputDigests` records the exact current product
 * anchors consumed by this candidate and is code-unit sorted by
 * repository-relative path. These digests bind the product output; they are
 * not a pre-registered ordinary-source checksum gate.
 */
export interface BuildInput {
  readonly schemaVersion: 1;
  readonly packageName: "@prologue/sdk";
  readonly packageVersion: string;
  readonly sourceRevision: string;
  readonly sourceInputDigests: readonly {
    readonly path: string;
    readonly digest: string;
  }[];
  readonly toolchain: {
    readonly node: "24.14.0";
    readonly pnpm: "11.9.0";
    readonly typescript: "5.9.3";
    readonly rust: "1.96.0";
    readonly tauriJsApi: "2.11.1";
    readonly tauriCli: "2.11.4";
    readonly tauriRustCrate: "2.11.5";
  };
  readonly toolchainDigest: string;
}

/**
 * Bounded receipt emitted by the bootstrap verifier. It deliberately
 * contains only reproducibility identities, never source content, an
 * absolute path, an environment value or a secret.
 */
export interface BootstrapBuildInputReceipt {
  readonly schemaVersion: 1;
  readonly status: "passed";
  readonly sourceRevision: string;
  readonly sourceInputDigests: BuildInput["sourceInputDigests"];
  readonly toolchain: BuildInput["toolchain"];
  readonly toolchainDigest: string;
  readonly buildInputDigest: string;
}

/**
 * Build-time package-consumption evidence. `resolution` proves only that the
 * frozen package target and declaration can be consumed; it is deliberately
 * separate from `capabilityEvidence` so an unavailable empty module cannot be
 * counted as implemented behavior.
 */
export interface CleanConsumerRecipe {
  readonly schemaVersion: 2;
  readonly fixtureId: "FX-ITEM-01-006";
  readonly packageName: "@prologue/sdk";
  readonly harnessEnvironment: "node";
  readonly network: "disabled";
  readonly candidate: {
    readonly packageVersion: string;
    readonly buildManifestDigest: `sha256:${string}`;
    readonly apiReportDigest: `sha256:${string}`;
    readonly entrypointPlanDigest: `sha256:${string}`;
    readonly tarballDigest: `sha256:${string}`;
  };
  readonly dependencySubstitution: {
    readonly packageManifestSpec: "file:./vendor/prologue-sdk.tgz";
    readonly tarballRelativeRef: "vendor/prologue-sdk.tgz";
  };
  readonly files: {
    readonly "package.json": string;
    readonly "tsconfig.json": string;
    readonly "src/index.ts": string;
  };
  readonly entries: readonly {
    readonly specifier: PublicSpecifier;
    readonly plannedState: "implemented" | "unavailable";
    readonly environments: readonly ("node" | "browser" | "tauri")[];
    readonly importPath: string;
    readonly typesPath: string;
    readonly declarationDigest: `sha256:${string}`;
    readonly memberCount: number;
    readonly expectedExecution: "passed" | "not_applicable";
    readonly expectedCapabilityEvidence: "implemented" | "unavailable";
    readonly reason: "ENTRYPOINT_SOURCE_UNAVAILABLE" | "ENVIRONMENT_NOT_EXECUTABLE" | null;
  }[];
  readonly recipeDigest: `sha256:${string}`;
}

export interface CleanConsumerExecutionPlan {
  readonly schemaVersion: 1;
  readonly recipeDigest: `sha256:${string}`;
  readonly packageVersion: string;
  readonly tarballDigest: `sha256:${string}`;
  readonly entrypointPlanDigest: `sha256:${string}`;
  readonly apiReportDigest: `sha256:${string}`;
  readonly buildManifestDigest: `sha256:${string}`;
  readonly entries: CleanConsumerRecipe["entries"];
  readonly planDigest: `sha256:${string}`;
}

export interface CleanConsumerReceipt {
  readonly schemaVersion: 1;
  readonly packageName: "@prologue/sdk";
  readonly packageVersion: string;
  readonly tarballDigest: string;
  readonly buildManifestDigest: string;
  readonly apiReportDigest: string;
  readonly entrypointPlanDigest: string;
  readonly entries: readonly {
    readonly specifier: PublicSpecifier;
    readonly plannedState: "implemented" | "unavailable";
    readonly resolution: "passed";
    readonly declarationTypecheck: "passed";
    readonly execution: "passed" | "not_applicable";
    readonly capabilityEvidence: "implemented" | "unavailable";
    readonly reason?: "ENTRYPOINT_SOURCE_UNAVAILABLE" | "ENVIRONMENT_NOT_EXECUTABLE";
  }[];
  readonly scratchRef: string;
  readonly cleanup: "completed";
  readonly digest: string;
}

export function validateCleanConsumerRecipe(recipeBytes: Uint8Array): Readonly<CleanConsumerRecipe>;
export function deriveCleanConsumerExecutionPlan(input: Readonly<{
  readonly recipe: CleanConsumerRecipe;
  readonly entrypointPlan: EntrypointPlan;
  readonly apiReport: ApiSurfaceReport;
  readonly apiReportDigest: `sha256:${string}`;
  readonly buildManifest: BuildManifest;
  readonly buildManifestDigest: `sha256:${string}`;
}>): Readonly<CleanConsumerExecutionPlan>;
export function createCleanConsumerReceipt(input: Readonly<{
  readonly plan: CleanConsumerExecutionPlan;
  readonly observedEntries: readonly {
    readonly specifier: PublicSpecifier;
    readonly resolution: "passed" | "failed";
    readonly declarationTypecheck: "passed" | "failed";
    readonly execution: "passed" | "failed" | "not_applicable";
  }[];
  readonly scratchRef: `harness://scratch/${string}`;
  readonly cleanup: "completed" | "failed";
}>): Readonly<CleanConsumerReceipt>;

/**
 * Generated inside a Tauri-capable RC tarball. It binds only the current
 * ITEM-02 Rust sources needed by the public Host plugin; it is not a second
 * Rust source owner and is never emitted into the repository worktree.
 */
export interface NativeBundleManifest {
  readonly schemaVersion: 1;
  readonly packageName: "@prologue/sdk";
  readonly sourceWorkOrder: Readonly<{
    readonly workOrderId: "WO-ITEM-02-008";
    readonly revision: number;
    readonly sourceRevision: string;
    readonly validationResultDigest: `sha256:${string}`;
  }>;
  readonly workspaceManifest: "native/Cargo.toml";
  readonly workspaceLock: "native/Cargo.lock";
  readonly crates: readonly [
    Readonly<{ readonly name: "prologue-host-contract"; readonly root: "native/prologue-host-contract" }>,
    Readonly<{ readonly name: "tauri-plugin-prologue-host"; readonly root: "native/prologue-host-tauri" }>,
    Readonly<{ readonly name: "prologue-storage"; readonly root: "native/prologue-storage" }>
  ];
  readonly files: readonly Readonly<{
    readonly path: string;
    readonly digest: `sha256:${string}`;
  }>[];
  readonly nativeCrateTreeDigest: `sha256:${string}`;
  readonly manifestDigest: `sha256:${string}`;
}

export interface TauriThinSpec {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-01-007";
  readonly packageName: "@prologue/sdk";
  readonly hostSpecifier: "@prologue/sdk/host/tauri";
  readonly publicExports: readonly ["createTauriHost"];
  readonly nativeCrateRoots: readonly [
    "native/prologue-host-contract", "native/prologue-host-tauri", "native/prologue-storage"
  ];
  readonly nativeWorkspaceManifest: "native/Cargo.toml";
  readonly nativeWorkspaceLock: "native/Cargo.lock";
  readonly nativeDependencyPath: "../node_modules/@prologue/sdk/native/prologue-host-tauri";
  readonly exampleFiles: readonly [
    "package.json", "src-tauri/Cargo.lock", "src-tauri/Cargo.toml",
    "src-tauri/capabilities/default.json", "src-tauri/src/lib.rs", "src/main.ts"
  ];
  readonly requiredPredecessors: readonly ["WO-ITEM-01-006", "WO-ITEM-02-008", "WO-ITEM-02-012"];
  readonly specDigest: `sha256:${string}`;
}

export interface TauriThinConformancePlan {
  readonly schemaVersion: 1;
  readonly specDigest: `sha256:${string}`;
  readonly packageVersion: string;
  readonly tarballDigest: `sha256:${string}`;
  readonly buildManifestDigest: `sha256:${string}`;
  readonly apiReportDigest: `sha256:${string}`;
  readonly entrypointPlanDigest: `sha256:${string}`;
  readonly hostDeclarationDigest: `sha256:${string}`;
  readonly nativeBundleManifestDigest: `sha256:${string}`;
  readonly nativeCrateTreeDigest: `sha256:${string}`;
  readonly hostImplementationCheckDigest: `sha256:${string}`;
  readonly hostClockCheckDigest: `sha256:${string}`;
  readonly exampleFileSetDigest: `sha256:${string}`;
  readonly cargoLockDigest: `sha256:${string}`;
  readonly planDigest: `sha256:${string}`;
}

export interface TauriThinReceipt {
  readonly schemaVersion: 1;
  readonly packageName: "@prologue/sdk";
  readonly packageVersion: string;
  readonly tarballDigest: `sha256:${string}`;
  readonly buildManifestDigest: `sha256:${string}`;
  readonly apiReportDigest: `sha256:${string}`;
  readonly entrypointPlanDigest: `sha256:${string}`;
  readonly nativeBundleManifestDigest: `sha256:${string}`;
  readonly nativeCrateTreeDigest: `sha256:${string}`;
  readonly hostImplementationCheckDigest: `sha256:${string}`;
  readonly hostClockCheckDigest: `sha256:${string}`;
  readonly javascript: Readonly<{
    readonly publicExports: readonly ["createTauriHost"];
    readonly declarationTypecheck: "passed";
    readonly runtimeExecution: "not_applicable";
  }>;
  readonly rust: Readonly<{
    readonly crate: "prologue-tauri-thin-shell";
    readonly dependencyPath: "../node_modules/@prologue/sdk/native/prologue-host-tauri";
    readonly pluginInit: "prologue_host_tauri::init";
    readonly pluginPermission: "prologue-host:default";
    readonly cargoMetadata: "passed";
    readonly cargoCheckLocked: "passed";
  }>;
  readonly securityBoundary: "real_tauri_host";
  readonly scratchRef: `harness://scratch/${string}`;
  readonly cleanup: "completed";
  readonly digest: `sha256:${string}`;
}

export function validateTauriThinSpec(specBytes: Uint8Array): Readonly<TauriThinSpec>;
export function deriveTauriThinConformancePlan(input: Readonly<{
  readonly spec: TauriThinSpec;
  readonly exampleFiles: Readonly<Record<string, string>>;
  readonly entrypointPlan: EntrypointPlan;
  readonly apiReport: ApiSurfaceReport;
  readonly apiReportDigest: `sha256:${string}`;
  readonly buildManifest: BuildManifest;
  readonly buildManifestDigest: `sha256:${string}`;
  readonly tarballDigest: `sha256:${string}`;
  readonly nativeBundleManifest: NativeBundleManifest;
  readonly hostImplementationCheck: Readonly<{
    readonly workOrderId: "WO-ITEM-02-008";
    readonly revision: number;
    readonly workOrderDigest: `sha256:${string}`;
    readonly sourceRevision: string;
    readonly workOrderState: "done";
    readonly validationResults: readonly Readonly<{
      readonly command: string;
      readonly state: "passed";
    }>[];
    readonly outputFiles: readonly Readonly<{ readonly path: string; readonly digest: `sha256:${string}` }>[];
  }>;
  readonly hostClockCheck: Readonly<{
    readonly workOrderId: "WO-ITEM-02-012";
    readonly revision: number;
    readonly workOrderDigest: `sha256:${string}`;
    readonly sourceRevision: string;
    readonly workOrderState: "done";
    readonly validationResults: readonly Readonly<{
      readonly command: string;
      readonly state: "passed";
    }>[];
    readonly hostImplementationCheckDigest: `sha256:${string}`;
  }>;
}>): Readonly<TauriThinConformancePlan>;
export function createTauriThinReceipt(input: Readonly<{
  readonly plan: TauriThinConformancePlan;
  readonly javascriptDeclarationTypecheck: "passed" | "failed";
  readonly cargoMetadata: "passed" | "failed";
  readonly cargoCheckLocked: "passed" | "failed";
  readonly scratchRef: `harness://scratch/${string}`;
  readonly cleanup: "completed" | "failed";
}>): Readonly<TauriThinReceipt>;

export type CapabilityCoverageSourceRef =
  | "docs/product/requirements.md#6.3"
  | "docs/product/requirements.md#6.5"
  | "docs/product/requirements.md#6.10";

export type CapabilityCoverageGateProfile =
  | "runtime-1.0-core"
  | "full-capability-matrix";

export type GovernanceValidationState =
  | "passed" | "failed" | "not_run" | "not_required";

export type CapabilityCoverageIssueCode =
  | "CAPABILITY_COVERAGE_INPUT_INVALID"
  | "CAPABILITY_COVERAGE_SPEC_INVALID"
  | "CAPABILITY_SCOPE_DRIFT"
  | "CAPABILITY_OWNER_MISSING"
  | "CAPABILITY_CONTRACT_MISSING"
  | "CAPABILITY_BEHAVIOR_MISSING"
  | "CAPABILITY_WORK_ORDER_MISSING"
  | "CAPABILITY_IMPLEMENTATION_MISSING"
  | "CAPABILITY_VALIDATION_NOT_PASSED"
  | "GIT_REVISION_MISMATCH"
  | "CORE_RELEASE_PROFILE_NOT_FROZEN"
  | "CORE_RELEASE_PROFILE_INVALID"
  | "FULL_MATRIX_INPUT_INVALID"
  | "FULL_MATRIX_SPEC_INVALID"
  | "FULL_MATRIX_P0_SET_MISMATCH"
  | "CONSUMER_SOURCE_LOCK_INVALID"
  | "CONSUMER_CUTOVER_COVERAGE_MISMATCH"
  | "CONSUMER_CUTOVER_CHECK_FAILED"
  | "NEXUS_DISPOSITION_SET_MISMATCH"
  | "NEXUS_DISPOSITION_CHECK_FAILED"
  | "FULL_MATRIX_REPORT_BOUNDS_EXCEEDED";

export interface CapabilityCoverageSectionSnapshot {
  readonly sourceRef: CapabilityCoverageSourceRef;
  readonly sourceDigest: string;
  readonly rowKeys: readonly string[];
}

export interface GovernanceValidationResult {
  readonly workOrderId: string;
  readonly sourceRevision: string;
  readonly command: readonly string[];
  readonly state: GovernanceValidationState;
}

export interface CapabilityCoverageSpecRow {
  readonly sourceRef: CapabilityCoverageSourceRef;
  readonly sourceRowKey: string;
  readonly sourceRowDigest: `sha256:${string}`;
  readonly exactRequirementIds: readonly string[];
  readonly coreRequirementIds: readonly string[];
  readonly coreDisposition: "required" | "not_in_core" | "excluded";
}

export interface CapabilityCoverageSpec {
  readonly schemaVersion: 1;
  readonly gateProfile: "runtime-1.0-core";
  readonly requirementsVersion: "v1.10";
  readonly sectionSnapshots: readonly CapabilityCoverageSectionSnapshot[];
  readonly rows: readonly CapabilityCoverageSpecRow[];
}

export interface CapabilityCoverageGateInput {
  readonly gateProfile: CapabilityCoverageGateProfile;
  readonly gitRevision: string;
  readonly requirementsBytes: Uint8Array;
  readonly sectionSnapshots: readonly CapabilityCoverageSectionSnapshot[];
  readonly coreReleaseProfileBytes?: Uint8Array;
  readonly coverageSpecBytes: Uint8Array;
  readonly itemDocuments: readonly Readonly<{ readonly path: string; readonly bytes: Uint8Array }>[];
  readonly workOrderDocuments: readonly Readonly<{ readonly path: string; readonly bytes: Uint8Array }>[];
  readonly implementationPaths: readonly string[];
  readonly validationResults: readonly GovernanceValidationResult[];
  readonly strategyCoreGateInput: StrategyCoreGateInput;
}

export interface CapabilityCoverageRow {
  readonly requirementId: string;
  readonly ownerItem: string;
  readonly contractIds: readonly string[];
  readonly behaviorIds: readonly string[];
  readonly workOrderIds: readonly string[];
  readonly implementationPaths: readonly string[];
  readonly validationCommands: readonly (readonly string[])[];
  readonly validationState: GovernanceValidationState;
  readonly verdict: "pass" | "fail";
  readonly issueCodes: readonly CapabilityCoverageIssueCode[];
}

export interface CapabilityCoverageReport {
  readonly schemaVersion: 1;
  readonly gateProfile: CapabilityCoverageGateProfile;
  readonly verdict: "pass" | "fail";
  readonly requiredRequirementIds: readonly string[];
  readonly requiredRequirementCount: number;
  readonly coreReleaseProfileDigest?: string;
  readonly gitRevision: string;
  readonly requirementsDigest: string;
  readonly sectionDigests: readonly {
    readonly sourceRef: CapabilityCoverageSourceRef;
    readonly sourceDigest: string;
  }[];
  readonly coverageSpecDigest: string;
  readonly strategyCoreGateInputDigest: string;
  readonly validationResultDigest: string;
  readonly rows: readonly CapabilityCoverageRow[];
  readonly truncated: boolean;
  readonly reportDigest: string;
}

export type FullMatrixConsumerId =
  | "collision" | "elsewhere" | "flyleaf" | "pocket-museum";

export interface FullMatrixConsumerSpecRow {
  readonly consumerId: FullMatrixConsumerId;
  readonly conformanceWorkOrderId:
    | "WO-ITEM-30-008" | "WO-ITEM-30-009" | "WO-ITEM-30-010" | "WO-ITEM-30-011";
  readonly externalCheckWorkOrderId:
    | "WO-ITEM-30-015" | "WO-ITEM-30-016" | "WO-ITEM-30-017" | "WO-ITEM-30-018";
}

export interface FullCapabilityMatrixSpec {
  readonly schemaVersion: 1;
  readonly gateProfile: "full-capability-matrix";
  readonly requirementsVersion: "v1.10";
  readonly consumerLockSchemaVersion: 1;
  readonly consumerRows: readonly FullMatrixConsumerSpecRow[];
  readonly nexusDispositionDigest: `sha256:${string}`;
  readonly nexusDispositionWorkOrderId: "WO-ITEM-30-003";
  readonly nexusFeatureIds: readonly string[];
}

export interface FullMatrixWorkOrderProjection {
  readonly workOrderId: string;
  readonly revision: number;
  readonly digest: `sha256:${string}`;
  readonly contractIds: readonly string[];
  readonly behaviorIds: readonly string[];
}

export interface FullCapabilityMatrixInput {
  readonly requirementsBytes: Uint8Array;
  readonly specBytes: Uint8Array;
  readonly gitRevision: string;
  readonly itemDocuments: readonly Readonly<{ readonly path: string; readonly bytes: Uint8Array }>[];
  readonly workOrderDocuments: readonly Readonly<{ readonly path: string; readonly bytes: Uint8Array }>[];
  readonly implementationPaths: readonly string[];
  readonly validationResults: readonly GovernanceValidationResult[];
  readonly consumerSourceLockBytes: Uint8Array;
  readonly consumerWorkOrders: readonly FullMatrixWorkOrderProjection[];
  readonly consumerAuditResults: readonly GovernanceValidationResult[];
  readonly nexusDispositionBytes: Uint8Array;
  readonly nexusDispositionWorkOrder: FullMatrixWorkOrderProjection;
  readonly nexusAuditResults: readonly GovernanceValidationResult[];
}

export interface FullMatrixRequirementRow {
  readonly category: "requirement";
  readonly rowKey: string;
  readonly requirementId: string;
  readonly ownerItem: string;
  readonly contractIds: readonly string[];
  readonly behaviorIds: readonly string[];
  readonly workOrderIds: readonly string[];
  readonly validationState: GovernanceValidationState;
  readonly verdict: "pass" | "fail";
  readonly issueCodes: readonly CapabilityCoverageIssueCode[];
}

export interface FullMatrixConsumerRow {
  readonly category: "consumer";
  readonly rowKey: FullMatrixConsumerId;
  readonly consumerRevision: string;
  readonly targetContractIdsDigest: `sha256:${string}`;
  readonly targetBehaviorIdsDigest: `sha256:${string}`;
  readonly requiredWorkOrderIds: readonly string[];
  readonly verdict: "pass" | "fail";
  readonly issueCodes: readonly CapabilityCoverageIssueCode[];
}

export interface FullMatrixNexusRow {
  readonly category: "nexus";
  readonly rowKey: string;
  readonly dispositionDigest: `sha256:${string}`;
  readonly dispositionWorkOrderId: "WO-ITEM-30-003";
  readonly verdict: "pass" | "fail";
  readonly issueCodes: readonly CapabilityCoverageIssueCode[];
}

export interface FullCapabilityMatrixReport {
  readonly schemaVersion: 1;
  readonly gateProfile: "full-capability-matrix";
  readonly verdict: "pass" | "fail";
  readonly requirementsVersion: "v1.10";
  readonly requiredP0IdsDigest: `sha256:${string}`;
  readonly gitRevision: string;
  readonly validationResultDigest: `sha256:${string}`;
  readonly consumerSourceLockDigest: `sha256:${string}`;
  readonly nexusDispositionDigest: `sha256:${string}`;
  readonly counts: Readonly<{
    readonly requirements: 208;
    readonly consumers: 4;
    readonly nexusFeatures: 248;
    readonly total: 460;
    readonly passed: number;
    readonly failed: number;
  }>;
  readonly rows: readonly (
    FullMatrixRequirementRow | FullMatrixConsumerRow | FullMatrixNexusRow
  )[];
  readonly truncated: false;
  readonly reportDigest: `sha256:${string}`;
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
  createBuildManifest(input: BuildInput & {
    readonly entrypointPlanDigest: string;
    readonly declarationGraphDigest: string;
    readonly apiReportDigest: string;
    readonly integrityReportDigest: string;
    readonly tarballDigest: string;
    readonly sbomRef: string;
  }): Promise<BuildManifest>;
  verifyCapabilityCoverage(input: CapabilityCoverageGateInput):
    Promise<CapabilityCoverageReport>;
  verifyFullCapabilityMatrix(input: FullCapabilityMatrixInput):
    Promise<FullCapabilityMatrixReport>;
}
```


```ts
export function validateCapabilityCoverageSpec(
  specBytes: Uint8Array,
  sectionSnapshots: readonly CapabilityCoverageSectionSnapshot[]
): Readonly<CapabilityCoverageSpec>;
export function verifyCapabilityCoverage(
  input: Readonly<CapabilityCoverageGateInput>
): Readonly<CapabilityCoverageReport>;
export function deriveCurrentP0Requirements(
  requirementsBytes: Uint8Array
): Readonly<{ readonly requirementsVersion: "v1.10"; readonly requirementIds: readonly string[]; readonly requirementIdsDigest: `sha256:${string}` }>;
export function validateFullCapabilityMatrixSpec(
  specBytes: Uint8Array
): Readonly<FullCapabilityMatrixSpec>;
export function verifyFullCapabilityMatrix(
  input: Readonly<FullCapabilityMatrixInput>
): Readonly<FullCapabilityMatrixReport>;
```

## Quick AI App composition Contract

```ts
export type CapabilityPresetId = "model_only" | "finite_ai_workflow" | "local_agent";
export type RuntimeModuleId =
  | "model" | "session" | "function" | "app-data" | "tool" | "skill"
  | "agent" | "character" | "memory" | "artifact" | "mcp"
  | "plugin" | "hooks" | "permissions" | "ui-control";

export interface RuntimePresetRequest {
  readonly preset: CapabilityPresetId;
  readonly enable?: readonly RuntimeModuleId[];
  readonly disable?: readonly RuntimeModuleId[];
}

// internal composition authority；不接受 App/public caller 自报
export type RuntimeModuleDescriptor =
  | Readonly<{
      schemaVersion: 1;
      module: RuntimeModuleId;
      availability: "implemented";
      implementationFingerprint: string;
      unavailableReasonCode?: never;
      dependencies: readonly RuntimeModuleId[];
      requiredHostCapabilities: readonly HostCapabilityRequest[];
      optionalHostCapabilities: readonly HostCapabilityRequest[];
    }>
  | Readonly<{
      schemaVersion: 1;
      module: RuntimeModuleId;
      availability: "unavailable";
      implementationFingerprint?: never;
      unavailableReasonCode: string;
      dependencies: readonly RuntimeModuleId[];
      requiredHostCapabilities: readonly HostCapabilityRequest[];
      optionalHostCapabilities: readonly HostCapabilityRequest[];
    }>;

export interface RuntimeModuleRegistrySnapshot {
  readonly schemaVersion: 1;
  readonly descriptors: readonly RuntimeModuleDescriptor[];
  readonly snapshotDigest: `sha256:${string}`;
}

export interface RuntimeCompositionPlan {
  readonly schemaVersion: 1;
  readonly preset: CapabilityPresetId;
  readonly moduleRegistryDigest: `sha256:${string}`;
  readonly requestedModules: readonly RuntimeModuleId[];
  readonly disabledModules: readonly RuntimeModuleId[];
  readonly requiredHostCapabilities: readonly HostCapabilityRequest[];
  readonly optionalHostCapabilities: readonly HostCapabilityRequest[];
  readonly planDigest: `sha256:${string}`;
}

export type RuntimeCapabilityModuleTruth =
  | Readonly<{ module: RuntimeModuleId; state: "disabled" }>
  | Readonly<{
      module: RuntimeModuleId;
      state: "ready";
      implementationFingerprint: string;
    }>
  | Readonly<{
      module: RuntimeModuleId;
      state: "unavailable";
      reasonCode: "MODULE_IMPLEMENTATION_UNAVAILABLE";
    }>
  | Readonly<{
      module: RuntimeModuleId;
      state: "unavailable";
      reasonCode: "HOST_CAPABILITY_MISSING";
      missingCapabilityIds: readonly string[];
    }>;

export interface RuntimeCapabilityTruthReceipt {
  readonly schemaVersion: 1;
  readonly compositionPlanDigest: `sha256:${string}`;
  readonly moduleRegistryDigest: `sha256:${string}`;
  readonly hostManifestDigest: `sha256:${string}`;
  readonly ready: boolean;
  readonly effectiveModules: readonly RuntimeCapabilityModuleTruth[];
  readonly missingRequiredHostCapabilityIds: readonly string[];
  readonly missingOptionalHostCapabilityIds: readonly string[];
  readonly receiptDigest: `sha256:${string}`;
}

export type CapabilityCompositionErrorCode =
  | "CAPABILITY_PRESET_UNKNOWN"
  | "CAPABILITY_MODULE_UNKNOWN"
  | "CAPABILITY_OVERRIDE_CONFLICT"
  | "CAPABILITY_REGISTRY_INVALID"
  | "CAPABILITY_PLAN_INVALID"
  | "CAPABILITY_TRUTH_INVALID";

export type CapabilityCompositionCauseRef =
  | "request"
  | "module-registry"
  | "composition-plan"
  | "host-manifest"
  | "truth";

export declare class CapabilityCompositionError extends Error {
  readonly code: CapabilityCompositionErrorCode;
  readonly retryable: false;
  readonly causeRef: CapabilityCompositionCauseRef;
  constructor(
    code: CapabilityCompositionErrorCode,
    causeRef: CapabilityCompositionCauseRef,
  );
}

export type AiAppStarterId =
  | "minimal-model" | "finite-workflow" | "multimodal"
  | "local-first-data" | "local-agent" | "flyleaf-shaped-adapter";

export type StarterValidationId =
  | "manifest-schema" | "exact-file-set" | "package-boundary"
  | "public-imports" | "offline-install" | "typecheck"
  | "testkit-run" | "real-tauri-host-swap";

export interface AiAppStarterManifest {
  readonly schemaVersion: 1;
  readonly kind: "starter";
  readonly starter: AiAppStarterId;
  readonly composition: RuntimePresetRequest;
  readonly publicSpecifiers: readonly PublicSpecifier[];
  readonly requiredRuntimeModules: readonly RuntimeModuleId[];
  readonly appOwnedFiles: readonly string[];
  readonly validations: readonly StarterValidationId[];
}

export interface AppAdapterTemplateManifest {
  readonly schemaVersion: 1;
  readonly kind: "app-adapter";
  readonly template: "app-adapter";
  readonly supportedPresets: readonly CapabilityPresetId[];
  readonly publicSpecifiers: readonly ["@prologue/sdk"];
  readonly appOwnedFiles: readonly ["src/index.ts"];
  readonly projections: readonly ["error", "event", "receipt", "snapshot"];
  readonly validations: readonly [
    "manifest-schema", "exact-file-set", "package-boundary", "public-imports", "typecheck"
  ];
}

export interface HostSwapReceipt {
  readonly schemaVersion: 1;
  readonly starter: "minimal-model" | "finite-workflow";
  readonly tarballDigest: `sha256:${string}`;
  readonly entrypointPlanDigest: `sha256:${string}`;
  readonly appOwnedFileSetDigestBefore: `sha256:${string}`;
  readonly appOwnedFileSetDigestAfter: `sha256:${string}`;
  readonly typedResultProjectionDigest: `sha256:${string}`;
  readonly stateProjectionDigest: `sha256:${string}`;
  readonly errorProjectionDigest: `sha256:${string}`;
  readonly testKitCapabilityTruthDigest: `sha256:${string}`;
  readonly tauriCapabilityTruthDigest: `sha256:${string}`;
  readonly tauriHostCheckDigest: `sha256:${string}`;
  readonly securityBoundary: Readonly<{ readonly testkit: "none"; readonly tauri: "real_host" }>;
  readonly appOwnedUnchanged: true;
  readonly receiptDigest: `sha256:${string}`;
}
```

以上 capability composition declarations 的唯一 source owner 是 `packages/sdk/src/composition/capability-presets.ts`，但 `RuntimeCapabilityModuleTruth` 与 `RuntimeCapabilityTruthReceipt` 的唯一 source owner 是 `packages/sdk/src/composition/capability-truth.ts`；后者从前者 type-import module/plan/error declarations。`HostCapabilityRequest`、`HostCapabilityManifest` 的唯一 source owner 仍是 tracked `packages/sdk/src/host/contract.ts`，Host manifest validator owner 仍是 tracked `packages/sdk/src/host/manifest.ts`。这些 source declarations 与下文四个函数都只在 SDK source 内部被 ITEM-02 lifecycle 消费，不从 `@prologue/sdk` root、任一 public subpath或 API Report 暴露。

### Starter / App adapter exact matrix 与 Host swap 算法

七个 template 的 code-unit order 是 `app-adapter, finite-workflow, flyleaf-shaped-adapter, local-agent, local-first-data, minimal-model, multimodal`。六个 starter directory 恰好只有 `package.json, prologue.starter.json, src/main.ts, tsconfig.json`；`app-adapter` 恰好只有 `package.json, prologue.starter.json, src/index.ts, tsconfig.json`。任何 symlink、额外/缺失文件、隐藏生成物或目录 traversal 都是 `STARTER_MANIFEST_INVALID`。

本 Action 的 activation cut 仍冻结为以下 11 个 `state=implemented` public specifier exact set：`@prologue/sdk, @prologue/sdk/agent, @prologue/sdk/app-data, @prologue/sdk/artifact, @prologue/sdk/function, @prologue/sdk/host/tauri, @prologue/sdk/model, @prologue/sdk/permissions, @prologue/sdk/session, @prologue/sdk/testing, @prologue/sdk/tool`。starter materializer 必须从 current ACT-ITEM-01-006 BuildManifest/entrypoint plan 重算 exact set 与 digest；缺一、多一、state 不是 implemented、source-binding 未绑定 current owner facade 或仍非 11-cut（当前 accepted implemented 闭集为 exact10，只缺 `artifact`），均在物化前返回 `STARTER_ACTIVATION_CUT_MISMATCH`。`WO-ITEM-01-101/104/105/107` 钉住 8→9→10 的 accepted 历史与 current CASE-09；它们不把 Artifact 假激活为第11项，也不替代待完成的 Contract / milestone 裁决。这不是允许执行者临时把空 subpath 改成 implemented：所需 owner facade 必须先走 Plan 的 source-binding release-cut 闭环。

六个 starter manifest 的唯一 canonical matrix 是：

| starter | composition | required modules | public specifiers（code-unit order） | validations |
|---|---|---|---|---|
| `finite-workflow` | `{preset:"finite_ai_workflow"}` | `app-data,function,model,session` | root、`app-data/function/model/session/testing` | common + `testkit-run,real-tauri-host-swap` |
| `flyleaf-shaped-adapter` | `{preset:"finite_ai_workflow",enable:["artifact"]}` | `app-data,artifact,function,model,session` | root、`app-data/artifact/function/model/session/testing` | common + `testkit-run` |
| `local-agent` | `{preset:"local_agent"}` | `agent,model,permissions,session,tool` | root、`agent/model/permissions/session/testing/tool` | common + `testkit-run` |
| `local-first-data` | `{preset:"finite_ai_workflow"}` | `app-data,function,model,session` | root、`app-data/function/model/session/testing` | common + `testkit-run` |
| `minimal-model` | `{preset:"model_only"}` | `model,session` | root、`model/session/testing` | common + `testkit-run,real-tauri-host-swap` |
| `multimodal` | `{preset:"model_only",enable:["artifact"]}` | `artifact,model,session` | root、`artifact/model/session/testing` | common + `testkit-run` |

表中 root 指 `@prologue/sdk`；其余均加 `@prologue/sdk/`。common validations 的 exact order 是 `manifest-schema,exact-file-set,package-boundary,public-imports,offline-install,typecheck`；后续 validation 按表顺序追加。`appOwnedFiles=["src/main.ts"]`。`app-adapter` 只允许上面接口的固定字段，`supportedPresets=["finite_ai_workflow","local_agent","model_only"]`；它投影 App-owned state，但不选择 Runtime preset、不实现 Host或领域逻辑。

1. 每个 `package.json` 只能以 exact file dependency `"@prologue/sdk":"file:./prologue-sdk.tgz"` 消费 starter materializer 复制的 current tarball；除 package manager exact toolchain外无其他 runtime dependency。`workspace:`、其他 `file:`/path、git/url/tag/range/link与 lifecycle script全部 `STARTER_PACKAGE_BOUNDARY_INVALID`。安装在 OS `mkdtemp` 外部 scratch，registry network关闭；编译器可由验证 harness注入，但 template不能读取 Prologue源码或 workspace package。
2. public import scanner按 ExportManifest exact 21-entry truth解析静态/dynamic/type/export/CJS forms；manifest所列 specifier 必须与 source实际集合 exact-match。deep import、`@adeptify/*`、raw event/transport/repository、Host command、相对越界与未列 specifier返回 `ADAPTER_BOUNDARY_VIOLATION`。
3. `requiredRuntimeModules` 必须等于 composition 经 CTR-ITEM-01-006 registry closure得到的 requested set；Host truth中任一 required row非 `ready` 返回 `STARTER_CAPABILITY_MISMATCH`，不得选择更小 preset或因 package import成功升级 readiness。环境不适用返回 `STARTER_ENVIRONMENT_MISMATCH`，不得执行 Tauri-only或 unavailable entrypoint。
4. Host swap 只对 `minimal-model` 与 `finite-workflow` 运行。TestKit与 real Tauri Host使用同一 App-owned source及 typed projection contract；TestKit `securityBoundary=none`。Tauri侧必须绑定 current `WO-ITEM-02-008` source revision、done 状态与全部必跑命令的 passed 结果，并消费 CTR-ITEM-02-002；检查未运行或失败、用 MemoryHost/fixture 代替或声称 TestKit 提供生产安全均返回保留的稳定错误码 `HOST_SECURITY_EVIDENCE_INVALID`。
5. swap前后对 manifest `appOwnedFiles` 的 normalized relative path + file SHA-256 固定数组计算 `SHA256(UTF8("prologue-app-owned-file-set-v1\0" + canonicalJson))`；集合、bytes或symlink identity任一改变返回 `HOST_SWAP_PARITY_FAILED`。typed result/state/error projection digest必须分别相同；capability truth/security boundary 允许且必须不同。
6. `receiptDigest = SHA256(UTF8("prologue-host-swap-receipt-v1\0" + canonicalHostSwapReceiptJsonWithoutDigest))`；固定键序按 `HostSwapReceipt` 声明顺序，starter receipts按 code-unit order。输出 deep-copy/deep-freeze；证据只含 relative ref/digest/stable code，不含 scratch绝对路径、App正文、Host attestation或secret。

trusted 验收测试 可调用以下 pure seams；real install/build仍由 WO validation执行：

```ts
export function validateStarterActivationCut(input: Readonly<{
  validated: true;
  buildManifestDigest: `sha256:${string}`;
  entrypointPlanDigest: `sha256:${string}`;
  entrypoints: readonly Readonly<{
    specifier: PublicSpecifier;
    state: "implemented" | "unavailable";
    ownerCheckDigest?: `sha256:${string}`;
  }>[];
}>): Readonly<{ readonly implementedSpecifiers: readonly PublicSpecifier[]; readonly activationCutDigest: `sha256:${string}` }>;
export function validateStarterManifest(input: unknown): Readonly<AiAppStarterManifest | AppAdapterTemplateManifest>;
export function createHostSwapReceipt(input: Readonly<{
  manifest: AiAppStarterManifest;
  tarballDigest: `sha256:${string}`;
  entrypointPlanDigest: `sha256:${string}`;
  appOwnedFilesBefore: Readonly<Record<string, `sha256:${string}`>>;
  appOwnedFilesAfter: Readonly<Record<string, `sha256:${string}`>>;
  testKitProjection: Readonly<{ typedResultDigest: `sha256:${string}`; stateDigest: `sha256:${string}`; errorDigest: `sha256:${string}`; capabilityTruthDigest: `sha256:${string}` }>;
  tauriProjection: Readonly<{ typedResultDigest: `sha256:${string}`; stateDigest: `sha256:${string}`; errorDigest: `sha256:${string}`; capabilityTruthDigest: `sha256:${string}` }>;
  tauriHostCheckDigest: `sha256:${string}`;
  tauriHostCheckState: "passed";
}>): Readonly<HostSwapReceipt>;
```

### Preset、registry 与 truth 精确算法

`RuntimePresetRequest` 是 public composition input；`RuntimeModuleRegistrySnapshot` 是 Runtime 内部 authority，只能由 ITEM-01 exact source-binding registry 与各 module owner 的 current descriptor 组装。`implemented` descriptor 必须来自 owner 的 `done/accepted` Work Order、passed commands 与同一 reviewed source-binding revision；尚无该事实时，ITEM-01 只能按 current source-binding absence 签发下表 exact `unavailable` descriptor。App、Plugin、starter、环境变量和 Host 都不能写 descriptor 或 `implementationFingerprint`；Host 只拥有实际 environment capability truth。

closed `RuntimeModuleId` 的 code-unit order 是：

```text
agent, app-data, artifact, character, function, hooks, mcp, memory,
model, permissions, plugin, session, skill, tool, ui-control
```

current accepted source-binding cut 的 15 行 descriptor 由下表完整冻结。每一行的 exact descriptor 都是
`{schemaVersion:1,module:<表中 module>,availability:"unavailable",unavailableReasonCode:"ENTRYPOINT_SOURCE_UNAVAILABLE",dependencies:[],requiredHostCapabilities:[],optionalHostCapabilities:[]}`，且 `implementationFingerprint` 字段必须缺省。owner/specifier 是 ITEM-01 构造 current registry 时的 source-binding authority，不进入 descriptor wire 或 digest preimage；`agent` 的 public Runtime facade owner 是 ITEM-08，ITEM-07 只提供它消费的 start-input public types。

| Module | Source-binding authority | Public source binding |
|---|---|---|
| `agent` | `ITEM-08` | `@prologue/sdk/agent` |
| `app-data` | `ITEM-27` | `@prologue/sdk/app-data` |
| `artifact` | `ITEM-23` | `@prologue/sdk/artifact` |
| `character` | `ITEM-18` | `@prologue/sdk/character` |
| `function` | `ITEM-05` | `@prologue/sdk/function` |
| `hooks` | `ITEM-15` | `@prologue/sdk/hooks` |
| `mcp` | `ITEM-21` | `@prologue/sdk/mcp` |
| `memory` | `ITEM-19` | `@prologue/sdk/memory` |
| `model` | `ITEM-03` | `@prologue/sdk/model` |
| `permissions` | `ITEM-12` | `@prologue/sdk/permissions` |
| `plugin` | `ITEM-22` | `@prologue/sdk/plugin` |
| `session` | `ITEM-04` | `@prologue/sdk/session` |
| `skill` | `ITEM-20` | `@prologue/sdk/skill` |
| `tool` | `ITEM-14` | `@prologue/sdk/tool` |
| `ui-control` | `ITEM-31` | `@prologue/sdk/ui-control` |

这是诚实的 current registry，不是未来目标状态：current release cut 只有 root entrypoint implemented，以上 15 个领域 subpath 都没有 accepted source binding，所以 getter 必须返回全 unavailable snapshot。空 dependency/Host request 是当前 descriptor 的冻结事实，不表示未来领域实现没有依赖；任何一行只有在对应 owner facade 的 Work Order `done/accepted`、必跑命令通过且 ITEM-01 重新签发 reviewed source-binding cut 后才能改成 `implemented`。届时 dependency 与 required/optional Host request 必须来自 owner accepted descriptor，`implementationFingerprint` 必须是 owner 定义的稳定实现身份，禁止使用普通 source/test/WO hash、mtime、路径或 mutable latest。`snapshotDigest` 每次从上述 canonical rows 重算，不在文档或 fixture pin 一个普通 source hash。

`FX-ITEM-01-009` 必须把 `currentRegistryOracle` 与 `syntheticImplementedRegistry` 分开：前者逐行复写上述 current descriptor并冻结semantic `expectedSnapshotDigest=sha256:f04adc0c1fdc13f35ba01565414a68d528ed4241d9e0c29703877f0cc084b2fa`；后者只供 pure resolver/truth 的 dependency、required/optional Host merge 与 ready-path测试，冻结semantic `expectedSnapshotDigest=sha256:2d8901053186ad5b51c01a09acedfb900af61602904c5535716689dc1f8ed8ef`。这两项是schema-1 registry value的Contract digest，不是普通source/test/WO hash。synthetic descriptor使用显式`fixture-module:<module>:v1` fingerprint且不得被`getCurrentRuntimeModuleRegistrySnapshot`、ITEM-02 lifecycle或任何public Runtime消费；测试中synthetic implemented成功不改变current availability。

fixture 顶层 exact key/order 是 `schemaVersion,fixtureId,moduleOrder,presetProfiles,currentRegistryOracle,syntheticImplementedRegistry,hostProfiles,cases,mutants`，其中 `schemaVersion=1`、`fixtureId=FX-ITEM-01-009`。`moduleOrder` 等于上文15项closed order；`presetProfiles`按preset code-unit排序且每行exact keys=`preset,baselineModules`；两个registry section都exact keys=`schemaVersion,descriptors,expectedSnapshotDigest`。`hostProfiles`按profileId code-unit排序且每行exact keys=`profileId,manifest`。`cases`按caseId递增，每行exact keys=`caseId,registry,request,hostProfileId,mutantId,expected`；`registry`只能是`current|synthetic`，前者驱动current getter/wrapper，后者驱动显式pure seam，current-wrapper隔离负例由对应mutant明确切换调用seam。fixture request无optional wire，固定keys=`preset,enable,disable`，可携带negative raw string并只作为`unknown`交给seam。`expected`固定keys=`phase,errorCode,causeRef,requestedModules,disabledModules,readyModules,unavailableModules,missingRequiredHostCapabilityIds,missingOptionalHostCapabilityIds,ready,planDigest,receiptDigest`；不用的scalar为`null`、不用的array为空。unavailable oracle row固定keys=`module,reasonCode,missingCapabilityIds`。`mutants`每行固定keys=`mutantId,target,operation,expectedPhase,expectedCode`。missing/extra/duplicate key、非canonical顺序、错误literal或超出这些closed union都使fixture invalid。

`syntheticImplementedRegistry.descriptors`恰好复写同一15项order，全部`availability=implemented`、fingerprint=`fixture-module:<module>:v1`；未列项的三类array全空。唯一overrides是：`skill.dependencies=["tool"]`；`model.requiredHostCapabilities=[{id:"clock.monotonic@1",minMajor:1,minMinor:0,required:true}]`；`session.requiredHostCapabilities=[{id:"storage.atomic@1",minMajor:1,minMinor:4,required:true}]`；`session.optionalHostCapabilities=[{id:"secure-content@1",minMajor:1,minMinor:0,required:false}]`。

四个Host profile必须逐个通过tracked `packages/sdk/src/host/manifest.ts#validateHostManifest`，不由ITEM-01复制Host validator。每份manifest顶层exact key/order=`schemaVersion,protocol,hostInstanceId,platform,capabilities,attestationRef,manifestDigest`，共同字段exact为`schemaVersion=1`、`protocol={major:1,minor:0}`、`hostInstanceId="host:fx-item-01-009"`、`platform="macos"`、`attestationRef="attest:fx-item-01-009"`。capability row exact key/order=`id,major,minor,commandIds`，major恒1、row与commandIds按code-unit排序。唯一四份manifest是：

| profileId | exact capability `id@major.minor` rows | manifestDigest |
|---|---|---|
| `complete` | `clock.monotonic@1@1.0,secure-content@1@1.0,storage.atomic@1@1.4` | `sha256:b77191d8a0c1ec13fe809988c905e653d0d9e1e68c4149f22c9f8daf29bb006d` |
| `optional-missing` | `clock.monotonic@1@1.0,storage.atomic@1@1.4` | `sha256:3c09e3cebdd2cd9170cc2e2c95fbd9702c5816743df550203f82950a7679d234` |
| `required-missing` | `clock.monotonic@1@1.0,secure-content@1@1.0` | `sha256:8c2f36a979bdf3e38dd4fad537d4b630d4ebfec1af36941ff13af51e4c012d5a` |
| `unrelated-extra` | complete三行 + `storage.journal@1@1.0` | `sha256:a88b8e1a03c761c1e7368b27979fc495512c4868a4646628b6a1b69486f86999` |

对应current known-command literal只能是：clock=`clock_sample_v1`；atomic=`atomic_commit_v1,atomic_get_v1,atomic_list_v1`；journal=`journal_append_v1,journal_read_v1`；secure=`secure_authorize_use_v1,secure_destroy_v1,secure_provision_key_scope_v1,secure_write_v1`，每项都带exact `plugin:prologue-host|` 前缀。`unrelated-extra`明确选择current tracked九项known map中的`storage.journal@1`；其他五项不进入这四份manifest。required/optional missing只删除上表对应整行并重算manifest product digest，不删command、不降版本、不伪造unknown capability。

schema 1 的 preset baseline 是：

| Preset | Exact baseline modules |
|---|---|
| `model_only` | `model, session` |
| `finite_ai_workflow` | `app-data, function, model, session` |
| `local_agent` | `agent, model, permissions, session, tool` |

resolver 按以下唯一顺序工作：

1. closed-exact 校验 request、两个 override 数组与 registry；module descriptor 恰好15个、每个ID一次，数组均无重复且按code-unit canonicalize。`implemented`必须有1～256 byte safe ASCII fingerprint且没有unavailable reason；`unavailable`必须没有fingerprint且有1～128 byte stable safe reason code。unknown preset=`CAPABILITY_PRESET_UNKNOWN/request`；override中的unknown module=`CAPABILITY_MODULE_UNKNOWN/request`；registry unknown/missing/duplicate descriptor、unknown dependency、self-edge/cycle或variant/shape错误=`CAPABILITY_REGISTRY_INVALID/module-registry`。
2. 验证 `snapshotDigest = SHA256(UTF8("prologue-runtime-module-registry-v1\0" + canonicalRegistryJson))`。registry JSON固定键序为`schemaVersion,descriptors`；descriptor固定键序为`schemaVersion,module,availability,implementationFingerprint|unavailableReasonCode,dependencies,requiredHostCapabilities,optionalHostCapabilities`；Host request固定键序为`id,minMajor,minMinor,required`。optional variant字段缺失时不写`null`。实现必须source-import tracked `packages/sdk/src/kernel/sha256.ts#sha256Digest`并对`TextEncoder`bytes计算；两个composition文件只实现本DTO的fixed-key direct serializer，禁止依赖当前untracked `packages/sdk/src/kernel/canonical-json.ts`、Node crypto、Web Crypto或第二SHA实现。
3. `enable`、`disable`各自不得重复，二者交集不得非空；duplicate/交集、dependency被显式disable或最终缺少不可删除的`model/session`统一=`CAPABILITY_OVERRIDE_CONFLICT/request`且不产生plan。seed set=`(preset baseline ∪ enable) − disable`；随后按closed order递归加入每个seed descriptor的dependencies。registry self-edge/cycle在request-independent validation阶段已按第1步拒绝，不能根据caseId改变code。
4. `requestedModules` 是 closure 的 code-unit 排序；`disabledModules` 是 closed set 的严格补集。每个 requested descriptor 的 Host request 按 capability `id` 合并：版本要求取 `(minMajor,minMinor)` 字典序最大值；任一 required 声明使同 ID 最终为 required；最终 required/optional 数组按 `id,minMajor,minMinor` code-unit/numeric 稳定排序且不重叠。resolver 不内置各领域 Host capability，也不允许 preset 凭名称自造 capability。
5. `planDigest = SHA256(UTF8("prologue-runtime-composition-plan-v1\0" + canonicalPlanJsonWithoutDigest))`；固定键序为`schemaVersion,preset,moduleRegistryDigest,requestedModules,disabledModules,requiredHostCapabilities,optionalHostCapabilities`，Host request固定键序仍为`id,minMajor,minMinor,required`。禁止locale sort、time、path、random、object insertion order或environment参与。plan missing/extra/variant、digest、15项partition、registry binding或merged Host request drift=`CAPABILITY_PLAN_INVALID/composition-plan`。
   package-internal pre-Host validator 必须先以 exact own enumerable data keys `compositionPlan,moduleRegistry` closed-read outer input，再直接调用 `capability-truth.ts` 已有 private `cloneRegistryCandidate` 和 `parsePlan`；前者沿用 source-owner resolver 的 registry shape/digest/dependency validation，后者沿用本条全部 plan/requirements/partition/digest validation。不得复制、分叉或重写 registry/plan/digest/merge 算法。outer shape 或 plan reject 固定为 `CAPABILITY_PLAN_INVALID/composition-plan`，registry reject 保留 `CAPABILITY_REGISTRY_INVALID/module-registry`；成功返回 `parsePlan` 生成的 copied/deep-frozen plan，且不读取 Host manifest、不调用 `validateHostManifest` 或任何 Host Port。
6. truth evaluator必须按`input shape → registry validation/digest → plan validation/digest/registry binding → tracked validateHostManifest → Host intersection → receipt`唯一顺序工作。它调用tracked`packages/sdk/src/host/manifest.ts#validateHostManifest`取得copied/frozen accepted manifest，绝不复制known-command validator；该validator任一reject在pure seam边界归一为`CAPABILITY_TRUTH_INVALID/host-manifest`且不保留raw cause。production handshake在调用本seam前仍按ITEM-02原code失败。capability只有相同ID且Host `(major,minor) >= (minMajor,minMinor)`才满足；额外Host capability不会激活module。
7. `effectiveModules` 恰好覆盖全部 15 个 module 并按 closed order：不在 requested set → `disabled`；descriptor unavailable → `unavailable/MODULE_IMPLEMENTATION_UNAVAILABLE`；required Host request 不满足 → `unavailable/HOST_CAPABILITY_MISSING` + sorted missing IDs；否则 `ready` 并携带 exact implementation fingerprint。optional Host request 缺失只进入 `missingOptionalHostCapabilityIds`，不使 module unavailable。
8. receipt `ready=true`当且仅当每个requested module都为`ready`且`missingRequiredHostCapabilityIds=[]`。descriptor unavailable或required Host missing都是正常、可解释的truth outcome：evaluator只返回完整`ready=false` receipt，不抛`RUNTIME_CAPABILITY_UNAVAILABLE`。该Runtime error、较小preset禁止、migration/adapter attach前拒绝与attach/effect=0由后继`WO-ITEM-02-007`的`createRuntime`唯一拥有和验收；ACT-ITEM-01-011没有Runtime/adapter/effect Port，不能提前声称完成该下游行为。
9. `receiptDigest = SHA256(UTF8("prologue-runtime-capability-truth-v1\0" + canonicalTruthJsonWithoutDigest))`；固定键序为`schemaVersion,compositionPlanDigest,moduleRegistryDigest,hostManifestDigest,ready,effectiveModules,missingRequiredHostCapabilityIds,missingOptionalHostCapabilityIds`。module row是closed variant：disabled=`module,state`；ready=`module,state,implementationFingerprint`；descriptor unavailable=`module,state,reasonCode`；Host unavailable=`module,state,reasonCode,missingCapabilityIds`。任何其他字段/null/undefined、receipt construction inconsistency或digest mismatch=`CAPABILITY_TRUTH_INVALID/truth`。

以下 pure seams 是实现与 trusted 验收测试 的合同；它们不使 registry 或 Host truth 成为 public caller authority：

```ts
// packages/sdk/src/composition/capability-presets.ts
export function resolveRuntimePreset(input: Readonly<{
  readonly request: RuntimePresetRequest;
  readonly moduleRegistry: RuntimeModuleRegistrySnapshot;
}>): Readonly<RuntimeCompositionPlan>;

// packages/sdk/src/composition/capability-truth.ts
export function createRuntimeCapabilityTruth(input: Readonly<{
  readonly compositionPlan: RuntimeCompositionPlan;
  readonly moduleRegistry: RuntimeModuleRegistrySnapshot;
  readonly hostManifest: HostCapabilityManifest;
}>): Readonly<RuntimeCapabilityTruthReceipt>;

// packages/sdk/src/composition/capability-truth.ts；package-internal pre-Host authority
export function validateRuntimeCompositionPlan(input: Readonly<{
  readonly compositionPlan: RuntimeCompositionPlan;
  readonly moduleRegistry: RuntimeModuleRegistrySnapshot;
}>): Readonly<RuntimeCompositionPlan>;

// packages/sdk/src/composition/capability-presets.ts 的唯一 internal source export
export function getCurrentRuntimeModuleRegistrySnapshot(): Readonly<RuntimeModuleRegistrySnapshot>;

// packages/sdk/src/composition/capability-truth.ts 的 current-registry convenience seam
export function createCurrentRuntimeCapabilityTruth(input: Readonly<{
  readonly compositionPlan: RuntimeCompositionPlan;
  readonly hostManifest: HostCapabilityManifest;
}>): Readonly<RuntimeCapabilityTruthReceipt>;
```

五个seam都是同步pure function，入口先closed-read并复制caller input，输出递归deep-freeze且不保留caller-owned array/object alias。`resolveRuntimePreset`与`getCurrentRuntimeModuleRegistrySnapshot`的唯一声明/实现owner是`capability-presets.ts`；后者恰好返回上表current source-binding cut生成的15-row all-unavailable registry。`createRuntimeCapabilityTruth`、`validateRuntimeCompositionPlan`与`createCurrentRuntimeCapabilityTruth`的唯一声明/实现owner是`capability-truth.ts`；pre-Host validator 只能复用该文件既有 private registry/plan authority，current truth seam只能调用current getter取得snapshot后委托同一pure evaluator，二者都不能接收或推导第二套 authority。current snapshot对任一preset仍可生成canonical plan，但每个requested row都投影为`unavailable/MODULE_IMPLEMENTATION_UNAVAILABLE`、receipt `ready=false`。`validateRuntimeCompositionPlan` 可被后继 ITEM-02 `createRuntime` source-import，并必须在 adapter compare 与任何 Host handshake/attach/effect 之前完成；依赖方向只有 ITEM-02 lifecycle → ITEM-01 composition authority，ITEM-01 不得反向 import lifecycle/adapter/Host Port。五者都不得从`@prologue/sdk`或public subpath export，也不得改变 API Report。registry source cut改变时必须重签ACT-011/ITEM-02 lifecycle，不允许运行时扫描文件、package presence、globals或mutable latest。

`CapabilityCompositionError`的唯一declaration/constructor owner是`capability-presets.ts`，`capability-truth.ts`必须import并抛同一class identity。runtime exact为`name="CapabilityCompositionError"`、`message=code`、`retryable=false`；own enumerable fields恰为`code,retryable,causeRef`，没有`ruleId`、relative/absolute path、raw cause、Host attestation、input值或stack正文。`name/message/stack`不进入enumerable safe evidence；class instance可冻结但不得让构造失败覆盖原stable code。六个`CapabilityCompositionErrorCode`只按上文phase/causeRef分配；`RUNTIME_CAPABILITY_UNAVAILABLE`不属于此class或五个pure seam。

`resolveRuntimePreset` 是纯 composition resolver；它把 preset 展开为显式 module/capability plan，不创建 Runtime、Host、repository 或产品对象。ITEM-02 的 `createRuntime` 先用 package-internal validator接受plan，再进入 Host handshake并生成 truth receipt；任何 required module/capability unavailable 时 Runtime 不进入 ready。Preset 是便利别名，不是第三套 Policy，也不能使 App 跳过 exact Contract/attachment。

## Composable Core Contract

`CTR-ITEM-01-123` revision 3 唯一修正本节 strategy chain 的 Run identity：`runRef` 必须消费 ITEM-08 owner 签发的 `ExactRef<"agent-run">`；旧 `ExactRef<"run">` 在 resolver/Core gate/ITEM-07 Application 边界 fail closed，不双读、不转译。该内部纠偏会重锚 resolution fingerprint/ref 与 Core gate `inputDigest`，不改变 registry、hard-boundary、capability truth 或 Core Profile digest，也不构成 production current registry、owner-available descriptor 或 run-start attachment 已交付。Core Profile revision沿用既有安全正整数规则，current conformance使用真实revision 3；只有profileId/status scope不符才是`STRATEGY_PROFILE_SCOPE_MISMATCH`，非法revision shape仍是`CORE_RELEASE_PROFILE_INVALID`。

```ts
export type StrategySlotId =
  | "agent-loop-driver"
  | "tool-scheduler"
  | "compaction"
  | "context-pack-assembler"
  | "model-resolution"
  | "taskboard-plan-ingestion"
  | "background-scheduler"
  | "refinement"
  | "ui-control";

export type StrategyOwnerItemId =
  | "ITEM-03" | "ITEM-08" | "ITEM-09" | "ITEM-11"
  | "ITEM-14" | "ITEM-17" | "ITEM-25" | "ITEM-31";

export interface StrategyFallbackDeclaration {
  readonly strategyRef: ExactRef<"strategy">;
  readonly triggers: readonly ("preflight_unavailable" | "execution_failure")[];
  readonly onErrorCodes: readonly string[];
}

export interface StrategyDescriptor {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"strategy">;
  readonly slot: StrategySlotId;
  readonly ownerItemId: StrategyOwnerItemId;
  readonly sourceContractRef: ExactRef<"contract">;
  readonly version: string;
  readonly availability: "available" | "unavailable";
  readonly fingerprint?: `sha256:${string}`;
  readonly unavailableReasonCode?: string;
  readonly requiredModules: readonly RuntimeModuleId[];
  readonly presetTags: readonly "standard"[];
  readonly fallback?: StrategyFallbackDeclaration;
}

export interface StrategyRegistrySnapshot {
  readonly schemaVersion: 1;
  readonly descriptors: readonly StrategyDescriptor[];
  readonly registryDigest: `sha256:${string}`;
}

export interface StrategySelectionRequest {
  readonly preset: "standard";
  readonly explicitOverrides?: readonly Readonly<{
    slot: StrategySlotId;
    strategyRef: ExactRef<"strategy">;
  }>[];
  readonly runtimeDefaults?: readonly Readonly<{
    slot: StrategySlotId;
    strategyRef: ExactRef<"strategy">;
  }>[];
}

export interface StrategyResolutionReceipt {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"strategy-resolution">;
  readonly runtimeInstanceId: string;
  readonly runRef: ExactRef<"agent-run">;
  readonly preset: "standard";
  readonly registryDigest: `sha256:${string}`;
  readonly capabilityTruthDigest: `sha256:${string}`;
  readonly requested: readonly Readonly<{
    slot: StrategySlotId;
    source: "explicit" | "runtime_default" | "standard";
    strategyRef?: ExactRef<"strategy">;
  }>[];
  readonly effective: readonly Readonly<{
    slot: StrategySlotId;
    strategyRef: ExactRef<"strategy">;
    ownerItemId: StrategyOwnerItemId;
    version: string;
    fingerprint: `sha256:${string}`;
    source: "explicit" | "runtime_default" | "standard" | "declared_fallback";
  }>[];
  readonly unavailable: readonly { readonly slot: StrategySlotId; readonly reasonCode: string }[];
  readonly fallbacks: readonly Readonly<{
    slot: StrategySlotId;
    primaryRef: ExactRef<"strategy">;
    fallbackRef: ExactRef<"strategy">;
    triggers: readonly ("preflight_unavailable" | "execution_failure")[];
    onErrorCodes: readonly string[];
  }>[];
  readonly hardBoundaryDigest: `sha256:${string}`;
  readonly fingerprint: `sha256:${string}`;
}

export interface StrategyCoreGateInput {
  readonly schemaVersion: 1;
  readonly gateProfile: "runtime-1.0-core";
  readonly coreProfileDigest: `sha256:${string}`;
  readonly strategyResolutionFingerprint: `sha256:${string}`;
  readonly effectiveSlots: readonly StrategySlotId[];
  readonly unavailableSlots: readonly StrategySlotId[];
  readonly inputDigest: `sha256:${string}`;
}

export interface CoreReleaseProfile {
  readonly schemaVersion: "1.0.0";
  readonly profileId: "runtime-1.0-core";
  readonly profileRevision: number;
  readonly status: "design-draft" | "frozen" | "superseded";
  readonly requirementsVersion: string;
  readonly requirementIds: readonly string[];
  readonly blockingDecisionRefs: readonly string[];
}
```

### Strategy registry 与 resolution 精确算法

closed slot code-unit order 与 owner/minimum-module truth 是：

| Slot | 允许 descriptor owner | `standard` owner | Minimum ready module |
|---|---|---|---|
| `agent-loop-driver` | ITEM-08 | ITEM-08 | `agent` |
| `background-scheduler` | ITEM-25 | ITEM-25 | `session` |
| `compaction` | ITEM-11 | ITEM-11 | `agent` |
| `context-pack-assembler` | ITEM-11 | ITEM-11 | `agent` |
| `model-resolution` | ITEM-03 | ITEM-03 | `model` |
| `refinement` | ITEM-08、ITEM-17 | ITEM-08 | `agent` |
| `taskboard-plan-ingestion` | ITEM-09 | ITEM-09 | `agent` |
| `tool-scheduler` | ITEM-14 | ITEM-14 | `tool` |
| `ui-control` | ITEM-31 | ITEM-31 | `ui-control` |

hard-boundary closed order 是 `effect-pipeline, frozen-resolution, host-enforcement, operation-attempt-state, pending-state, policy-evaluator, resource-single-writer, system-tooling`。这些 ID 命中时返回 `STRATEGY_HARD_BOUNDARY_FORBIDDEN`；其他未知 slot 返回 `STRATEGY_SLOT_UNKNOWN`。`hardBoundaryDigest = SHA256(UTF8("prologue-strategy-hard-boundaries-v1\0" + fixed JSON string array))`。

registry/resolver 按以下唯一规则工作：

1. Registry 是 internal Runtime input，只能汇总 exact owner Item 的 current descriptor；每项绑定 `done` Work Order、passed commands 与 source revision。App/Plugin/文件扫描/函数名不能注册。descriptor 是 closed exact object；ref 必须 `kind=strategy`、revision 正整数，version 是 exact SemVer，sourceContractRef 必须 `kind=contract`。owner 必须属于上表，requiredModules 必须包含 slot minimum module并按 CTR-ITEM-01-006 closed module order canonicalize。
2. `availability=available` 时必须有 lowercase `sha256:<64hex>` fingerprint 且无 unavailableReason；`unavailable` 时必须有 safe stable reason且无 fingerprint。`presetTags` 只能是 `[]` 或 `["standard"]`；每个 slot 最多一个 standard descriptor，且其 owner 必须等于上表 standard owner。Exact strategy ref 全 registry 唯一。
3. fallback ref 必须指向 registry 内同一 slot 的另一 descriptor；trigger set 只允许上述 closed values、无重复并按 code-unit 排序。包含 `execution_failure` 时 `onErrorCodes` 必须是 1～32 个 safe stable code、排序且无重复；仅 preflight 时必须为空。fallback graph 不得 self-edge/cycle，且 chain depth 最大 1：fallback descriptor 不能再声明 fallback。
4. `registryDigest = SHA256(UTF8("prologue-strategy-registry-v1\0" + canonicalRegistryJson))`；registry、descriptor、ExactRef、fallback 的固定键序分别按声明顺序，descriptors 按 `slot,ref.id,ref.revision` 排序；禁止 locale/time/path/random/function identity。
5. selection request、explicitOverrides 与 runtimeDefaults 都是 closed exact；每个来源每 slot 最多一条，ref 必须存在且属于同 slot。两来源同时指定同 slot不是 conflict：唯一 precedence 是 **explicit override → Runtime default → standard tagged descriptor → unavailable**。Registry 本身只是候选池，不是第四个 precedence source；同优先级重复、ref/slot mismatch 才是 `STRATEGY_RESOLUTION_CONFLICT`。
6. selected descriptor 必须 available，且 `minimum ready module ∪ descriptor.requiredModules` 在 current `RuntimeCapabilityTruthReceipt` 全为 `ready`。否则只在其 frozen fallback 声明包含 `preflight_unavailable`、fallback available、同 slot、required modules ready 时选择一次 `declared_fallback`；否则该 slot进入 unavailable且不执行。额外 ready module不能激活未选择 descriptor。
7. `execution_failure` fallback 不在 resolution 时提前执行；receipt 只冻结 primary/fallback exact refs与 error allowlist。Runtime 仅在 primary Attempt 返回 allowlist 内 exact stable code时创建一次 linked fallback Attempt；timeout/cancel/unknown effect、未列 code、fallback 再失败均不得继续 fallback或解析 latest。
8. requested 恰好九行并按 closed slot order；effective 与 unavailable 是其无交叠严格分区。`fingerprint = SHA256(UTF8("prologue-strategy-resolution-v1\0" + canonicalReceiptJsonWithoutRefAndFingerprint))`；`ref={kind:"strategy-resolution",id:"sr_" + fingerprint hex,revision:1}`。input 绑定 `runtimeInstanceId`、exact runRef、registryDigest、capabilityTruthDigest、source/descriptor/fallback 与 hardBoundaryDigest；output deep-copy/deep-freeze且无 caller alias。
9. `createStrategyCoreGateInput` 只接受 schema-valid、`status=frozen`、`profileId=runtime-1.0-core` 的 Core Profile及已验证 receipt；按 slot order投影 effective/unavailable并绑定 profile file digest。`inputDigest = SHA256(UTF8("prologue-strategy-core-gate-v1\0" + canonicalGateJsonWithoutInputDigest))`；canonical 键序为 `schemaVersion, gateProfile, coreProfileDigest, strategyResolutionFingerprint, effectiveSlots, unavailableSlots`，与 `StrategyCoreGateInput` 声明序去掉 `inputDigest` 相同；编码复用规则 4/8 同一 house canonical JSON。它不读取/输出 Full Matrix allowlist，也不改变 registry；profile不符返回 `STRATEGY_PROFILE_SCOPE_MISMATCH`。015-C 投影半边不含此键。

trusted 验收测试 使用以下 pure seams：

```ts
export function createStrategyRegistry(input: readonly StrategyDescriptor[]): Readonly<StrategyRegistrySnapshot>;
export function resolveStrategies(input: Readonly<{
  runtimeInstanceId: string;
  runRef: ExactRef<"agent-run">;
  request: StrategySelectionRequest;
  registry: StrategyRegistrySnapshot;
  capabilityTruth: RuntimeCapabilityTruthReceipt;
}>): Readonly<StrategyResolutionReceipt>;
export function createStrategyCoreGateInput(input: Readonly<{
  receipt: StrategyResolutionReceipt;
  coreProfile: CoreReleaseProfile;
  coreProfileDigest: `sha256:${string}`;
}>): Readonly<StrategyCoreGateInput>;
```

所有 invalid input 在 partial registry/receipt/gate output 前返回 stable non-retryable error；error/evidence 不含绝对路径、descriptor implementation、raw capability manifest或用户正文。

ITEM-01 只注册/解析 descriptor 并生成 receipt；strategy 的输入、输出、error、Mock 与行为由对应 owner Item 定义。任一 strategy 都不能持有 Effect/Policy/Host/Operation-Attempt/Pending/单写 owner 或删除 `system-tooling` atom。

### Five-domain clean-tarball E2E 与恢复证明

`FiveDomainSpec/1` 是 `FX-ITEM-01-011` 的 closed canonical schema，也是本集成任务唯一允许由 ITEM-01 拥有的场景定义。它固定：package=`@prologue/sdk`；生产 public specifier exact set=`artifact,character,mcp,memory,skill,tool` 六个 subpath；测试唯一额外入口=`@prologue/sdk/testing`；七张 predecessor Work Order ID；65 个 exact CTR identity；ITEM-19 `examples/five-domains/src/memory.ts` 与 ITEM-23 `examples/five-domains/src/artifact.ts` 两个且仅两个 domain-owned fragment；ITEM-01 六个 root/test/fixture/harness 文件；以下 12 个有序 public operation；四个 crash window；以及 bounded evidence limits。fixture 不复制实现源码、evidence body、用户正文或 mutable latest。

唯一 operation order 是：

```text
characters.create
→ characters.resolveExecutor
→ memory.create
→ memory.query
→ skills.register
→ mcp.servers.create
→ mcp.servers.connect
→ mcp.servers.refreshTools
→ tools.execute
→ artifacts.harvest.fromResult
→ artifacts.mutations.confirm
→ runtime.reattach
```

MCP registry/transport 仍由 ITEM-21 拥有；MCP-discovered Tool 的 dispatch 只允许汇入 ITEM-14 `tools.execute`，不能由 root 调 MCP raw request/transport。Memory create 是唯一显式 Memory write，query/recall 前后 Memory revision/write count 必须不变。Artifact harvest 只能产生 candidate/intent，最终 entity mutation只由 `artifacts.mutations.confirm` 汇入 ITEM-23 `ArtifactApplicationService`。Character、Memory、Skill、Tool/MCP、Artifact 每个返回 ref 都是 exact `kind + id + revision`，禁止名称或 `latest` 重解析。

```ts
export interface FiveDomainSpec {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-01-011";
  readonly packageName: "@prologue/sdk";
  readonly publicSpecifiers: readonly PublicSpecifier[];
  readonly testingSpecifier: "@prologue/sdk/testing";
  readonly predecessorWorkOrderIds: readonly string[];
  readonly contractIds: readonly string[];
  readonly domainOwnedFragments: readonly string[];
  readonly rootOwnedFiles: readonly string[];
  readonly operationOrder: readonly string[];
  readonly crashWindows: readonly (
    | "before-dispatch"
    | "after-dispatch-before-terminal-receipt"
    | "after-terminal-receipt-before-artifact-confirm"
    | "after-artifact-confirm-before-reattach"
  )[];
  readonly limits: Readonly<{ maxEvents: 64; maxRefs: 32; maxSafeCodeBytes: 128 }>;
  readonly specDigest: `sha256:${string}`;
}

export interface FiveDomainPredecessorCheck {
  readonly workOrderId: string;
  readonly revision: number;
  readonly workOrderDigest: `sha256:${string}`;
  readonly sourceRevision: string;
  readonly state: "passed";
}

export interface FiveDomainPlan {
  readonly schemaVersion: 1;
  readonly specDigest: `sha256:${string}`;
  readonly packageIdentity: Readonly<{ name: "@prologue/sdk"; version: string; tarballDigest: `sha256:${string}` }>;
  readonly contractProjectionDigest: `sha256:${string}`;
  readonly predecessorCheckDigest: `sha256:${string}`;
  readonly operationOrder: readonly string[];
  readonly crashWindows: readonly string[];
  readonly planDigest: `sha256:${string}`;
}

export interface FiveDomainReceipt {
  readonly schemaVersion: 1;
  readonly verdict: "passed";
  readonly specDigest: `sha256:${string}`;
  readonly planDigest: `sha256:${string}`;
  readonly traceDigest: `sha256:${string}`;
  readonly terminalTruthDigest: `sha256:${string}`;
  readonly orderedExactRefs: readonly Readonly<{ kind: string; id: string; revision: number }>[];
  readonly effect: Readonly<{
    pipelineStages: readonly ["prepare", "policy", "approval", "execute", "receipt"];
    dispatchCount: 1;
    replayed: false;
    terminalState: "succeeded" | "reconciliation_required";
  }>;
  readonly reattach: Readonly<{ cleanProcess: true; sameTerminalTruth: true; duplicateEffectCount: 0 }>;
  readonly cleanup: "completed";
  readonly receiptDigest: `sha256:${string}`;
}
```

实现脚本必须只暴露以下三个同步 pure seam；输入、输出均 deep-copy/deep-freeze且不得与 caller alias：

```ts
export function validateFiveDomainSpec(input: unknown): Readonly<FiveDomainSpec>;
export function deriveFiveDomainPlan(input: Readonly<{
  spec: FiveDomainSpec;
  packageIdentity: FiveDomainPlan["packageIdentity"];
  contractProjections: readonly Readonly<{ id: string; version: string; path: string; digest: `sha256:${string}` }>[];
  predecessorChecks: readonly FiveDomainPredecessorCheck[];
}>): Readonly<FiveDomainPlan>;
export function verifyFiveDomainTrace(input: Readonly<{
  plan: FiveDomainPlan;
  trace: unknown;
}>): Readonly<FiveDomainReceipt>;
```

`specDigest = SHA256(UTF8("prologue-five-domain-spec-v1\0" + canonical JSON without specDigest))`；plan/receipt 分别使用 `prologue-five-domain-plan-v1\0` 与 `prologue-five-domain-receipt-v1\0`。所有 closed set 先验证无重复，再按合同规定的固定 order 或 code-unit order canonicalize；禁止 `localeCompare`、clock、random、函数 identity、绝对 scratch path 或 provider frame进入 digest。

`deriveFiveDomainPlan` 必须在任何安装/物化前，双向验证 current Work Order 的 65 个 CTR identity 与七张 current predecessor check；missing/extra/wrong revision/digest/state 一律零 plan。真实 CLI 只在该 pure preflight 通过后创建 OS `mkdtemp` 外部空 root，复制 current tarball 为 `vendor/prologue-sdk.tgz`，离线安装且禁止 workspace/link/git/registry fallback；source 与 test 只能 import 上述 public specifier，domain-owned fragment 只能读取两条 exact path。aggregate E2E 用独立子进程执行与重启，不能把内存对象传给 reattach process。

四个 crash window 都必须在 frozen trace 中出现。`before-dispatch` 的 dispatchCount=0；`after-dispatch-before-terminal-receipt` 必须进入 `reconciliation_required` 且 restart 后 dispatchCount仍为1；terminal receipt后的两个 window可从 durable receipt/ref继续，但不得再次 dispatch。reattach process identity必须与初始 process不同，只接收 exact refs与receipt digests；相同 terminal truth digest、duplicateEffectCount=0、cleanup=`completed` 才能产生 passed receipt。

trusted 验收测试只验证三个 pure seam、closed fixture/owner/import边界、WO binding和 mutation matrix；它不伪造真实 tarball install、进程隔离、Effect/Host durability或六领域实现成功。`VAL-ITEM-01-007` 的真实 external clean-process E2E 与 `VAL-ITEM-01-016` 的独立 验收测试必须同时通过；七张 predecessor evidence还必须由 current WO current/accepted检查，三者不能互相替代。

## 合同表

| Contract ID | Surface | Input / output | Error codes | Test double / consumer | Version |
|---|---|---|---|---|---|
| CTR-ITEM-01-001 | Package export resolver / canonical entrypoint generation / clean package consumption | `createEntrypointPlan` 按 `GenerationIdentity/1 → uniform identity header+payload → generated digests → plan` 无循环顺序纯计算 exact manifest/package/source-binding semantics；`emitEntrypoints` 只向 caller-owned external scratch 原子提交 21-source self-identifying overlay 并返回 identity/plan/file-set receipt；`resolveExport(specifier,environment)` 与 clean-consumer 三 seam 只消费同一 plan truth | `PACKAGE_EXPORT_UNKNOWN`、`PACKAGE_TARGET_UNSUPPORTED`、`DEEP_IMPORT_FORBIDDEN`、`ENTRYPOINT_INPUT_INVALID`、`ENTRYPOINT_MANIFEST_INVALID`、`ENTRYPOINT_PACKAGE_METADATA_INVALID`、`ENTRYPOINT_SOURCE_BINDING_INVALID`、`ENTRYPOINT_EMPTY_IMPLEMENTATION`、`ENTRYPOINT_PLAN_INVALID`、`ENTRYPOINT_SCRATCH_INVALID`、`ENTRYPOINT_EMIT_CONFLICT`、`ENTRYPOINT_EMIT_CANCELLED`、`ENTRYPOINT_EMIT_TIMEOUT`、`ENTRYPOINT_EMIT_FAILED`、`ENTRYPOINT_CLEANUP_FAILED`、`CLEAN_CONSUMER_RECIPE_INVALID`、`CLEAN_CONSUMER_IDENTITY_MISMATCH`、`CLEAN_CONSUMER_DEPENDENCY_INVALID`、`CLEAN_CONSUMER_IMPORT_SET_INVALID`、`CLEAN_CONSUMER_EXECUTION_SET_MISMATCH`、`CLEAN_CONSUMER_RECEIPT_INVALID`、`CLEAN_CONSUMER_INSTALL_FAILED`、`CLEAN_CONSUMER_TYPECHECK_FAILED`、`CLEAN_CONSUMER_RUNTIME_FAILED`、`CLEAN_CONSUMER_CLEANUP_FAILED` | independent 21-row/identity/header/digest oracle + external `mkdtemp` real-fs/fault/crash/mutation 验收测试；WO-003/004/005/006、第三方 App、ITEM-27/30 | design anchor `entrypoint-generation-v4`；wire `generatorContract=entrypoint-generation-v3`、GenerationIdentity/generated-source/EntrypointPlan/EmissionReceipt `1`；ExportManifest `2`；clean recipe `2`、plan/receipt `1`；v4 不改 wire preimage/pins；specifier/target/environment/state/source-binding/identity/header/digest/atomic-commit 语义变化必须 governance/API review |
| CTR-ITEM-01-002 | API compatibility gate | `buildCurrentApiSurface` 不接受scratch path；每次自行签发独立、never-reused、OS tmpdir直属的`prologue-api-*`与`prologue-entrypoints-*`两根，只把后者原样交给accepted emitter，并从fixed source binding生产同一candidate declaration graph；`generateApiSurface`绑定exact 21-entry plan/emission/source bytes并返回schema 2 report；`compareApi`对validated baseline/candidate/release type返回稳定排序schema 2 compatibility report | `API_INPUT_INVALID`、`API_PLAN_INVALID`、`API_DECLARATION_EMIT_FAILED`、`API_DECLARATION_GRAPH_INVALID`、`API_REPORT_BOUNDS_EXCEEDED`、`API_REPORT_INVALID`、`API_BASELINE_MISSING`、`API_BASELINE_INVALID`、`API_BASELINE_MISMATCH`、`API_COMPAT_INPUT_INVALID`、`BREAKING_CHANGE_UNDECLARED`、`API_REPORT_CANCELLED`、`API_REPORT_TIMEOUT`、`API_REPORT_CLEANUP_FAILED` | closed v2 mutation fixtures + independent declaration/signature/hash/dual-scratch lifecycle oracle；WO-006 BuildManifest、WO-009 CI/release | design anchor `api-surface-compat-v3`；surface/compat/Markdown marker仍为schema `2`、TypeScript `5.9.3`；v3只收窄scratch dispatch、ownership与recovery，不改report/compat preimage；entrypoint state/target、signature graph、preimage或分类规则改变须governance/API major review |
| CTR-ITEM-01-003 | Package integrity gate | `inspectPackage({tarballPath,vendorRegistryPath,dependencyPolicyPath})` 只接受 regular-file 真实 npm gzip tarball、机器可验证 dependency policy 与已登记 vendor refs，返回有界 finding；passed 仅在全部 scanner 运行且零 deny finding | `FORBIDDEN_DEPENDENCY`、`UNREGISTERED_VENDOR`、`SECRET_DETECTED`、`PACKAGE_CONTENT_FORBIDDEN`、`SCANNER_UNAVAILABLE` | clean/contaminated tarball；CI、ITEM-30 | report/policy schema `1`；新 deny rule 为 review_required |
| CTR-ITEM-01-004 | Build identity / RC staging | current `bootstrap-anchor-v6` fixed raw/semantic anchors + Git HEAD构造`BuildInput`；current planner/emitter + TypeScript/API/scanner构造同一candidate；`createBuildManifest(BuildInput,candidateIdentity)`绑定source/toolchain/entrypoint plan/declaration graph/API/integrity/tarball/SBOM digest；external staging另持久化Recipe/2、exact plan/report bytes与`RcCandidateLocator/1`，`VERIFIED/2`绑定全部byte refs；同package version由lease/CAS fencing | `BUILD_INPUT_INVALID`、`PROVENANCE_INCOMPLETE`、`BUILD_NON_DETERMINISTIC`、`RELEASE_VERSION_CONFLICT`、`STAGING_INCOMPLETE` | independent fixed raw/self/canonical/mutation oracle + deterministic source/compiler + real external 8-file staging/fault oracle；WO-007 clean consumer、WO-009 release CI、support | bootstrap design anchor `v6`、receipt/BuildInput schema `1`；manifest schema `2`、internal locator `1`、VERIFIED marker `2`；任一anchor/semantic drift需新revision，lease schema2与current root-only cut无native均不变 |
| CTR-ITEM-01-005 | Testing entrypoint policy | `@prologue/sdk/testing` 只导出生产 Contract 的显式 test factories 与 capability declarations | `MOCK_CAPABILITY_NOT_CONFIGURED`、`MOCK_CONTRACT_MISMATCH`、`MOCK_SECURITY_CLAIM_FORBIDDEN` | 本身为 test surface；所有 Item 与 clean consumer | 跟随对应 public contract major |
| CTR-ITEM-01-006 | capability preset / module-registry-bound plan validation + truth receipt | closed preset + exact override + internal owner-authored module registry → deterministic dependency-closed composition plan；package-internal validator在任何Host call前以同一private registry/plan authority验证closed shape、binding、requirements、partition与`planDigest`并返回copied/frozen plan；tracked validator接受的current Host manifest返回full requested/effective/unavailable/disabled truth、readiness与exact digests；required missing是`ready=false` receipt，不是evaluator error | `CAPABILITY_PRESET_UNKNOWN`、`CAPABILITY_MODULE_UNKNOWN`、`CAPABILITY_OVERRIDE_CONFLICT`、`CAPABILITY_REGISTRY_INVALID`、`CAPABILITY_PLAN_INVALID`、`CAPABILITY_TRUTH_INVALID`；`RUNTIME_CAPABILITY_UNAVAILABLE`只属后继CTR-ITEM-02-001 lifecycle | contract-frozen resolver/registry/plan/Host matrix + mutation 验收测试；ITEM-02 lifecycle source-import internal validator，ITEM-27/30、所有 starter消费public truth；validator不进入package export/API Report | preset/registry/plan/truth schema 1；baseline、module set/dependency、digest、availability或internal validator error mapping变化需 behavior/security review；升为public另需API review |
| CTR-ITEM-01-007 | starter matrix / App adapter boundary | current exact 11-specifier activation cut + six `AiAppStarterManifest` + one `AppAdapterTemplateManifest`、tarball/capability truth/real Tauri direct checks、App-owned file digests → clean matrix + frozen `HostSwapReceipt` | `STARTER_ACTIVATION_CUT_MISMATCH`、`STARTER_MANIFEST_INVALID`、`STARTER_PACKAGE_BOUNDARY_INVALID`、`STARTER_CAPABILITY_MISMATCH`、`STARTER_ENVIRONMENT_MISMATCH`、`ADAPTER_BOUNDARY_VIOLATION`、`HOST_SECURITY_EVIDENCE_INVALID`、`HOST_SWAP_PARITY_FAILED` | contract-frozen activation/template/Host-swap mutation 验收测试；new App/AC-24、ITEM-27/30；schema 1 | matrix/manifest/receipt schema 1；template files project-owned；activation/composition/specifier/file/security/digest变化须 API/security review |
| CTR-ITEM-01-008 | five-domain integration owner | `validateFiveDomainSpec → deriveFiveDomainPlan → verifyFiveDomainTrace` 绑定 exact package/65 CTR/7 current done predecessor checks/12 operations/4 crash windows，真实 CLI 再执行 external clean-process E2E | `FIVE_DOMAIN_SPEC_INVALID`、`FIVE_DOMAIN_CONTRACT_MISSING`、`FIVE_DOMAIN_PREDECESSOR_EVIDENCE_INVALID`、`FIVE_DOMAIN_PACKAGE_IDENTITY_MISMATCH`、`FIVE_DOMAIN_OWNER_VIOLATION`、`FIVE_DOMAIN_EXACT_REF_INVALID`、`FIVE_DOMAIN_MEMORY_MUTATION_INVALID`、`FIVE_DOMAIN_EFFECT_BYPASS`、`FIVE_DOMAIN_DUPLICATE_EFFECT_FORBIDDEN`、`FIVE_DOMAIN_REATTACH_INVALID`、`FIVE_DOMAIN_E2E_FAILED`、`FIVE_DOMAIN_TIMEOUT`、`FIVE_DOMAIN_CANCELLED`、`FIVE_DOMAIN_RECEIPT_INVALID`、`FIVE_DOMAIN_CLEANUP_FAILED` | design-frozen pure/mutation 验收测试 + domain TestKits + real clean-process aggregate E2E；AC-5/AC-13 | spec/plan/receipt schema 1；operation/owner/ref/effect/crash semantics变化需跨 Item contract/recovery review；domain schemas remain owned by Items 14/18～21/23 |
| CTR-ITEM-01-009 | exact capability coverage conformance engine / Core gate | `gateProfile=runtime-1.0-core` 读取 frozen `core-release-profile.yaml`、current requirements、Item/CTR/BEH/WO、implementation paths、Git revision、必跑命令结果与 `StrategyCoreGateInput`，输出逐 requirement 的 direct-check 状态；不得读取 Full Matrix 来扩大 Core，也不得用 Core 缩减已启用模块的检查门 | `CAPABILITY_COVERAGE_INPUT_INVALID`、`CAPABILITY_COVERAGE_SPEC_INVALID`、`CAPABILITY_SCOPE_DRIFT`、`CAPABILITY_OWNER_MISSING`、`CAPABILITY_CONTRACT_MISSING`、`CAPABILITY_BEHAVIOR_MISSING`、`CAPABILITY_WORK_ORDER_MISSING`、`CAPABILITY_IMPLEMENTATION_MISSING`、`CAPABILITY_VALIDATION_NOT_PASSED`、`GIT_REVISION_MISMATCH`、`CORE_RELEASE_PROFILE_NOT_FROZEN`、`CORE_RELEASE_PROFILE_INVALID` | reviewed Core fixtures；CI、M8 Core release owner；关闭 G1/G4/AC-2 | report/profile/spec schema `1`；Core Profile、row-key 或 required check 语义变化必须 governance/security review |
| CTR-ITEM-01-010 | Composable Core strategy registry / `standard` preset / Core release projection | exact owner descriptors + explicit overrides + Runtime defaults + standard tag + CTR-ITEM-01-006 capability truth → frozen nine-row `StrategyResolutionReceipt`；frozen Core Profile只生成 Core gate input且不触碰 Full Matrix。015-A 只关插入半边 | `STRATEGY_SLOT_UNKNOWN`、`STRATEGY_DESCRIPTOR_INVALID`、`STRATEGY_REGISTRY_INVALID`、`STRATEGY_RESOLUTION_CONFLICT`、`STRATEGY_PLAN_INVALID`、`STRATEGY_UNAVAILABLE`、`STRATEGY_FALLBACK_UNDECLARED`、`STRATEGY_HARD_BOUNDARY_FORBIDDEN`、`STRATEGY_PROFILE_SCOPE_MISMATCH`、`CORE_RELEASE_PROFILE_INVALID` | contract-frozen registry/selection/fallback/profile matrix + mutation 验收测试；ITEM-03/08/09/11/14/25/31、Runtime composition/Core release；schema `1` | 新 non-standard descriptor additive；slot/owner/minimum-module/precedence/fallback/digest/hard-boundary/Core projection变化必须 governance/security review |
| CTR-ITEM-01-011 | Full Capability Matrix release gate | current requirements §5 + current Item/CTR/BEH/WO/code/test results + reviewed consumer/Nexus identity spec + current lock/WO/YAML bytes → 208 P0 + 4 consumers + 248 Nexus = 460-row report；已启用模块的 P0 public contract由同一 direct-check closure覆盖，不另建重复状态库；不读取 Core Profile 缩表 | `FULL_MATRIX_INPUT_INVALID`、`FULL_MATRIX_SPEC_INVALID`、`FULL_MATRIX_P0_SET_MISMATCH`、`CAPABILITY_OWNER_MISSING`、`CAPABILITY_CONTRACT_MISSING`、`CAPABILITY_BEHAVIOR_MISSING`、`CAPABILITY_WORK_ORDER_MISSING`、`CAPABILITY_IMPLEMENTATION_MISSING`、`CAPABILITY_VALIDATION_NOT_PASSED`、`GIT_REVISION_MISMATCH`、`CONSUMER_SOURCE_LOCK_INVALID`、`CONSUMER_CUTOVER_COVERAGE_MISMATCH`、`CONSUMER_CUTOVER_CHECK_FAILED`、`NEXUS_DISPOSITION_SET_MISMATCH`、`NEXUS_DISPOSITION_CHECK_FAILED`、`FULL_MATRIX_REPORT_BOUNDS_EXCEEDED` | design-frozen exact fixture/mutation tests + current source/surface audits；M9/ITEM-24/30/所有 P0 owner | spec/report schema `1`；P0从current requirements机械派生，consumer/Nexus identity变化必须重新评审 |
| CTR-ITEM-01-012 | Tauri thin public-package composition / native bundle + ACL conformance | `validateTauriThinSpec → deriveTauriThinConformancePlan → createTauriThinReceipt` 把同一 current RC 的 implemented `@prologue/sdk/host/tauri`、native workspace/lock + 三 crate + plugin build/permission bundle、六文件 + Cargo.lock + `prologue-host:default` 示例与 current ITEM-02 Host/Clock source revision 和 passed validation 绑定；JS 只 typecheck，Rust 以 installed npm package 内固定 path dependency 做 locked/offline metadata + check | `TAURI_THIN_SPEC_INVALID`、`TAURI_THIN_DEPENDENCY_INVALID`、`TAURI_THIN_PACKAGE_IDENTITY_MISMATCH`、`TAURI_THIN_HOST_SURFACE_INVALID`、`TAURI_THIN_NATIVE_BUNDLE_INVALID`、`TAURI_THIN_SECURITY_EVIDENCE_INVALID`、`TAURI_THIN_BUILD_UNAVAILABLE`、`TAURI_THIN_BUILD_FAILED`、`TAURI_THIN_TIMEOUT`、`TAURI_THIN_CANCELLED`、`TAURI_THIN_RECEIPT_INVALID`、`TAURI_THIN_CLEANUP_FAILED` | design-frozen pure/mutation 验收测试 + real external npm install/Cargo locked-offline validation + current WO-ITEM-02-008/012 必跑命令；AC-6/KIT-04、desktop consumers | spec/native-manifest/plan/receipt schema `1`；public export、native workspace/file/permission set/path、Cargo lock、Host security check 或 environment matrix 变化须 package + Host security review |
| CTR-ITEM-01-013 | Architecture scanner / package-resolution-only gate | `resolveExport`只消费current WO-ITEM-01-002 `entrypoint-generation-v4` planner（wire `generatorContract`仍v3）并返回四字段resolution；`checkArchitecture`以TypeScript 5.9.3 AST、fixed roots与closed FX-ITEM-01-002执行五条dependency rules，返回canonical bounded `ArchitectureReport/1`；legacy与nested core映射同一logical module/layer，真实core surface只接受`index.ts`且NodeNext dependency target `index.js`映射该surface；core Application/index禁止Public，core Ports只依赖Kernel/same-module Domain/Ports；非法feature core layout fail closed，platform core保持独立边界 | `PACKAGE_EXPORT_UNKNOWN`、`PACKAGE_TARGET_UNSUPPORTED`、`DEEP_IMPORT_FORBIDDEN`、`ARCHITECTURE_INPUT_INVALID`、`ARCHITECTURE_FIXTURE_INVALID`、`ARCHITECTURE_PACKAGE_TRUTH_INVALID`、`ARCHITECTURE_PATH_INVALID`、`ARCHITECTURE_SOURCE_UNREADABLE`、`ARCHITECTURE_PARSE_FAILED`、`ARCHITECTURE_DEPENDENCY_UNRESOLVED`、`ARCHITECTURE_REPORT_INVALID`、`ARCHITECTURE_SCAN_CANCELLED`、`ARCHITECTURE_SCAN_TIMEOUT`；finding另用三stable codes | independent AST/path/hash/CLI mutation验收；WO-ITEM-01-002-A source-conformance；后续逐module core迁移；CI/release、WO-004/005/006；不授予capability state | design anchor `architecture-scanner-v2-core-paths` revision 3；fixture `2`、report `1`与五条rule ID不变；Application rule row与fixture/rule-set digest重锚，其他parser/specifier/report/exit语义变化须governance/architecture review |

### CTR-ITEM-01-021 Strategy registry insert（015-A）

`WO-ITEM-01-015-A` 已验收 `createStrategyRegistryV1`：只插入闭集 descriptor 并计算已写死 `registryDigest`。不 resolve。不 Core gate。已关闭 01-015 插入半边。

- **Surface：** `packages/sdk/src/composition/strategy-registry.ts#createStrategyRegistryV1`。无 public export。
- **输入 / 输出：** dense descriptor 数组 → `{schemaVersion:1, descriptors, registryDigest}`。
- **稳定错误：** `STRATEGY_DESCRIPTOR_INVALID`、`STRATEGY_REGISTRY_INVALID`、`STRATEGY_SLOT_UNKNOWN`、`STRATEGY_HARD_BOUNDARY_FORBIDDEN`、`STRATEGY_PLAN_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-01-015`。不要冻 015 整页。
- **版本：** `1`。resolve / Core gate / 015 整页进入本切片为 breaking。

### CTR-ITEM-01-022 Strategy resolution（015-B）

`WO-ITEM-01-015-B` 已验收 `resolveStrategiesV1`：015-A snapshot + request + capability truth → 九槽 receipt。不 Core gate。不执行 `execution_failure`。已关闭 01-015 resolve 半边。

- **Surface：** `packages/sdk/src/composition/strategy-resolution.ts#resolveStrategiesV1`。无 public export。
- **输入 / 输出：** `{runtimeInstanceId, runRef, request, registry, capabilityTruth}` → `StrategyResolutionReceipt`。
- **稳定错误：** `STRATEGY_REGISTRY_INVALID`、`STRATEGY_DESCRIPTOR_INVALID`、`STRATEGY_RESOLUTION_CONFLICT`、`STRATEGY_SLOT_UNKNOWN`、`STRATEGY_HARD_BOUNDARY_FORBIDDEN`。
- **Mock / 消费方：** focused `FX-ITEM-01-016`。不要冻 015 整页。
- **版本：** `1`。Core gate / 015 整页进入本切片为 breaking。

### CTR-ITEM-01-023 Strategy Core gate projection（015-C）

`WO-ITEM-01-015-C` 已验收 `createStrategyCoreGateProjectionV1`：frozen Core Profile + 已验证 015-B receipt → 槽投影。不发明 `inputDigest`。不读 Full Matrix。已关闭 01-015 Core 投影半边。

- **Surface：** `packages/sdk/src/composition/strategy-core-gate.ts#createStrategyCoreGateProjectionV1`。无 public export。
- **输入 / 输出：** `{receipt, coreProfile, coreProfileDigest}` → `{schemaVersion:1, gateProfile, coreProfileDigest, strategyResolutionFingerprint, effectiveSlots, unavailableSlots}`。
- **稳定错误：** `STRATEGY_REGISTRY_INVALID`、`STRATEGY_PROFILE_SCOPE_MISMATCH`、`CORE_RELEASE_PROFILE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-01-017`。不要冻 015 整页。
- **版本：** `1`。`inputDigest` / 015 整页进入本切片为 breaking。

### CTR-ITEM-01-024 Strategy Core gate inputDigest（015-D）

`WO-ITEM-01-015-D` 已验收 `createStrategyCoreGateInputV1`：先走已验收 015-C 投影，再按 CTR-ITEM-01-010 规则 9 写死公式绑定 `inputDigest`。不改 015-C 产品、不读 Full Matrix。已关闭 01-015 官方 Core gate DTO 半边。

- **Surface：** `packages/sdk/src/composition/strategy-core-gate-input.ts#createStrategyCoreGateInputV1`。无 public export。
- **输入 / 输出：** `{receipt, coreProfile, coreProfileDigest}` → `StrategyCoreGateInput`（含 `inputDigest`）。
- **稳定错误：** `STRATEGY_REGISTRY_INVALID`、`STRATEGY_PROFILE_SCOPE_MISMATCH`、`CORE_RELEASE_PROFILE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-01-018`。015-C 回归。不要冻 015 整页。
- **版本：** `1`。改 tag / 预像键序 / 015 整页进入本切片为 breaking。

### CTR-ITEM-01-025 Strategy Core gate input conformance（014-A）

`WO-ITEM-01-014-A` 已验收 `validateStrategyCoreGateInputV1`：用已验收 015-D 复算官方 DTO，与调用方声称的 `gateInput` 比对。不一致或 015-D 失败一律 `CAPABILITY_COVERAGE_INPUT_INVALID`。不读 requirements、不跑 coverage 行、不读 Full Matrix。已关闭 014 CASE-06 半边。

- **Surface：** `packages/sdk/src/composition/strategy-core-gate-conformance.ts#validateStrategyCoreGateInputV1`。无 public export。
- **输入 / 输出：** `{gateInput, receipt, coreProfile, coreProfileDigest}` → `{status:"ok", value:gateInput}` 或 `{status:"error", code:"CAPABILITY_COVERAGE_INPUT_INVALID"}`。
- **稳定错误：** `CAPABILITY_COVERAGE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-01-019`。015-D 回归。不要冻 014 / 015 整页。
- **版本：** `1`。014 整页 / coverage 行进入本切片为 breaking。

### CTR-ITEM-01-026 Standard preset descriptors（015-E）

`WO-ITEM-01-015-E` 实现 `createStandardPresetDescriptorsV1`：零参或闭空 `{}` → 九槽 `standard` 标签、`availability=unavailable`、reason=`STANDARD_STRATEGY_NOT_ASSEMBLED` 的 descriptor 表。不 resolve。不 Core gate。不发明 `getCurrentStrategyRegistrySnapshot` 或 Runtime 新字段。领取 01-015 的 standard 表半边。015-A 可插入该表；015-B `{preset:"standard"}` 空 overrides 的 receipt 为 `effective=[]`、`unavailable.length=9`、`fallbacks=[]`。

- **Surface：** `packages/sdk/src/composition/standard-preset.ts#createStandardPresetDescriptorsV1`。无 public export。
- **输入 / 输出：** 零参 / `input===undefined` / 闭空 `{}` → 9 条 frozen descriptor（闭集键恰好 `schemaVersion, ref, slot, ownerItemId, sourceContractRef, version, availability, unavailableReasonCode, requiredModules, presetTags`）；extra-key / accessor / 非 `Object.prototype` / 数组 / `null` / 数字（含 `-0`）/ 字符串 → `STRATEGY_DESCRIPTOR_INVALID`。
- **稳定错误：** `STRATEGY_DESCRIPTOR_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-01-020`。015-A 插入 + 015-B 空 request 组合。不要冻 015 整页。
- **版本：** `1`。改槽序 / 改 `available` / 发明 getter / 015 整页进入本切片为 breaking。

九槽 identity（槽序 = 015-A `SLOTS`）：

| slot | ownerItemId | requiredModules | ref.id |
|---|---|---|---|
| `agent-loop-driver` | `ITEM-08` | `agent` | `std-agent-loop-driver` |
| `background-scheduler` | `ITEM-25` | `session` | `std-background-scheduler` |
| `compaction` | `ITEM-11` | `agent` | `std-compaction` |
| `context-pack-assembler` | `ITEM-11` | `agent` | `std-context-pack-assembler` |
| `model-resolution` | `ITEM-03` | `model` | `std-model-resolution` |
| `refinement` | `ITEM-08` | `agent` | `std-refinement` |
| `taskboard-plan-ingestion` | `ITEM-09` | `agent` | `std-taskboard-plan-ingestion` |
| `tool-scheduler` | `ITEM-14` | `tool` | `std-tool-scheduler` |
| `ui-control` | `ITEM-31` | `ui-control` | `std-ui-control` |

### CTR-ITEM-01-027 Root assembled-module inspect（002 leftover）

`WO-ITEM-01-002` leftover remaining unique 交付 root 可调用 `inspectAssembledModuleV1`。producer 为已验收 current 15-row all-unavailable registry getter。不 wrapping `projectModule`。不 re-export getter。不把 `ModelRuntimeP0PartialV1` 绑成 `@prologue/sdk/model`。availability/budget 与 implemented descriptor 诚实 out of scope。禁止 `002-B`。

- **Surface：** `packages/sdk/src/package-info.ts#inspectAssembledModuleV1`。generator 唯一 sourceBinding 仍是该文件；零 import。011 四个 composition seam 仍不得 root re-export。

### CTR-ITEM-01-038 `/session` additive `SessionRecoverP0PartialV1`（002 leftover remaining unique）

`WO-ITEM-01-002` leftover remaining unique 把已验收 04-014-A leftover type-only `SessionRecoverP0PartialV1`（sessions/operations/recovery）加成现有 `@prologue/sdk/session` closed projection sibling type。closed public 表面零 import，type export exact 八名含 `SessionRecoverP0PartialV1`，value=[]。既有七接口方法不变。04-014-A leftover producer `SessionRecoverP0PartialV1` assignable → 本表面。Partial keys exact `sessions` / `operations` / `recovery`。`resume` / `retry` / `reconcile` / `runtime.sessions` exact-absent as Partial keys。current registry `session` 行与 `inspectAssembledModuleV1({module:"session"})` 仍 `CAPABILITY_UNAVAILABLE`。不 wrapping leftover-pin 为 value barrel / native ledger / resume。clean consumer 保持 `import type * as Session` 并引用 `Session.SessionRecoverP0PartialV1`。禁止 `002-B` / `04-011-A` / `014-C`。不得把 04-011 / 04-014-A 整页标 ready。
- **输入 / 输出：** 无 runtime 调用；type-only。inspect `{module:"session"}` 仍 `{status:"ok", value:{schemaVersion:1, module:"session", status:"unavailable", code:"CAPABILITY_UNAVAILABLE"}}`。
- **稳定错误：** 不新增。
- **Mock / 消费方：** focused `FX-ITEM-01-032`；clean consumer 引用 `Session.SessionRecoverP0PartialV1`。不要冻 002 字母 v4 / 04-014-A / 04-011 整页。
- **版本：** `1`。改 value barrel / resume / native ledger / 002-B 进入本切片为 breaking。

### CTR-ITEM-01-037 `/session` additive `SessionP0PartialV1`（002 leftover remaining unique）

`WO-ITEM-01-002` leftover remaining unique 把已验收 04-014-A leftover type-only `SessionP0PartialV1`（sessions/operations/resultResources）加成现有 `@prologue/sdk/session` closed projection sibling type。closed public 表面零 import，type export exact 七名 code-unit 排序 `EventP0ApiV1` / `OperationP0ApiV1` / `RecoveryStatusP0ApiV1` / `ResultResourceP0ApiV1` / `SessionDirectoryP0ApiV1` / `SessionP0ApiV1` / `SessionP0PartialV1`，value=[]。既有 Session / Operation / ResultResource / Recovery / Event / Directory 方法不变。04-014-A leftover producer `SessionP0PartialV1` assignable → 本表面。Partial keys exact `sessions` / `operations` / `resultResources`。`events` / `recovery` / `directory` / `runtime.sessions` exact-absent as Partial keys。current registry `session` 行与 `inspectAssembledModuleV1({module:"session"})` 仍 `CAPABILITY_UNAVAILABLE`。不 wrapping leftover-pin 为 value barrel / native ledger / five-key。clean consumer 保持 `import type * as Session` 并引用 `Session.SessionP0PartialV1`。禁止 `002-B` / `04-011-A` / `014-C`。不得把 04-014-A 整页标 ready。
- **输入 / 输出：** 无 runtime 调用；type-only。inspect `{module:"session"}` 仍 `{status:"ok", value:{schemaVersion:1, module:"session", status:"unavailable", code:"CAPABILITY_UNAVAILABLE"}}`。
- **稳定错误：** 不新增。
- **Mock / 消费方：** focused `FX-ITEM-01-031`；clean consumer 引用 `Session.SessionP0PartialV1`。不要冻 002 字母 v4 / 04-014-A / 04-011 整页。
- **版本：** `1`。改 value barrel / five-key / native ledger / 002-B 进入本切片为 breaking。

### CTR-ITEM-01-036 `/session` additive `SessionDirectoryP0ApiV1`（002 leftover remaining unique）

`WO-ITEM-01-002` leftover remaining unique 把已验收 04-014-A leftover type-only `SessionDirectoryP0ApiV1`（getDirectoryEntry）加成现有 `@prologue/sdk/session` closed projection sibling type。closed public 表面零 import，type export exact 六名 code-unit 排序 `EventP0ApiV1` / `OperationP0ApiV1` / `RecoveryStatusP0ApiV1` / `ResultResourceP0ApiV1` / `SessionDirectoryP0ApiV1` / `SessionP0ApiV1`，value=[]。既有 Session / Operation / ResultResource / Recovery / Event 方法不变。04-014-A leftover producer `SessionDirectoryP0ApiV1` assignable → 本表面。`list` / `listDirectory` / `previewPurge` / `purge` / `beginPurge` / `HMAC` / `queryDigest` / `markDispatched` / `runtime.sessions` exact-absent。current registry `session` 行与 `inspectAssembledModuleV1({module:"session"})` 仍 `CAPABILITY_UNAVAILABLE`。不 wrapping leftover-pin 为 value barrel / native ledger / list HMAC。clean consumer 保持 `import type * as Session` 并引用 `Session.SessionDirectoryP0ApiV1`。禁止 `002-B` / `04-011-A` / `014-C`。
- **输入 / 输出：** 无 runtime 调用；type-only。inspect `{module:"session"}` 仍 `{status:"ok", value:{schemaVersion:1, module:"session", status:"unavailable", code:"CAPABILITY_UNAVAILABLE"}}`。
- **稳定错误：** 不新增。
- **Mock / 消费方：** focused `FX-ITEM-01-030`；clean consumer 引用 `Session.SessionDirectoryP0ApiV1`。不要冻 002 字母 v4 / 04-014-A / 04-011 整页。
- **版本：** `1`。改 value barrel / list / purge / native ledger / 002-B 进入本切片为 breaking。

### CTR-ITEM-01-035 `/session` additive `EventP0ApiV1`（002 leftover remaining unique）

`WO-ITEM-01-002` leftover remaining unique 把已验收 04-014-A leftover type-only `EventP0ApiV1`（subscribe）加成现有 `@prologue/sdk/session` closed projection sibling type。closed public 表面零 import，type export exact 五名 code-unit 排序 `EventP0ApiV1` / `OperationP0ApiV1` / `RecoveryStatusP0ApiV1` / `ResultResourceP0ApiV1` / `SessionP0ApiV1`，value=[]。既有 Session / Operation / ResultResource / Recovery 方法不变。04-014-A leftover producer `EventP0ApiV1` assignable → 本表面。`append` / `markDispatched` / `runtime.sessions` exact-absent。current registry `session` 行与 `inspectAssembledModuleV1({module:"session"})` 仍 `CAPABILITY_UNAVAILABLE`。不 wrapping leftover-pin 为 value barrel / native ledger / page reader。clean consumer 保持 `import type * as Session` 并引用 `Session.EventP0ApiV1`。禁止 `002-B` / `04-011-A` / `014-C`。
- **输入 / 输出：** 无 runtime 调用；type-only。inspect `{module:"session"}` 仍 `{status:"ok", value:{schemaVersion:1, module:"session", status:"unavailable", code:"CAPABILITY_UNAVAILABLE"}}`。
- **稳定错误：** 不新增。
- **Mock / 消费方：** focused `FX-ITEM-01-029`；clean consumer 引用 `Session.EventP0ApiV1`。不要冻 002 字母 v4 / 04-014-A / 04-011 整页。
- **版本：** `1`。改 value barrel / append / native ledger / 002-B 进入本切片为 breaking。

### CTR-ITEM-01-034 `/session` additive `RecoveryStatusP0ApiV1`（002 leftover remaining unique）

`WO-ITEM-01-002` leftover remaining unique 把已验收 04-014-A leftover type-only `RecoveryStatusP0ApiV1`（inspect）加成现有 `@prologue/sdk/session` closed projection sibling type。closed public 表面零 import，type export exact 四名 code-unit 排序 `OperationP0ApiV1` / `RecoveryStatusP0ApiV1` / `ResultResourceP0ApiV1` / `SessionP0ApiV1`，value=[]。既有 Session / Operation / ResultResource 方法不变。04-014-A leftover producer `RecoveryStatusP0ApiV1` assignable → 本表面。`resume` / `retry` / `reconcile` / `cleanup` / `runtime.sessions` exact-absent。current registry `session` 行与 `inspectAssembledModuleV1({module:"session"})` 仍 `CAPABILITY_UNAVAILABLE`。不 wrapping leftover-pin 为 value barrel / native ledger。clean consumer 保持 `import type * as Session` 并引用 `Session.RecoveryStatusP0ApiV1`。禁止 `002-B` / `04-011-A` / `014-C`。
- **输入 / 输出：** 无 runtime 调用；type-only。inspect `{module:"session"}` 仍 `{status:"ok", value:{schemaVersion:1, module:"session", status:"unavailable", code:"CAPABILITY_UNAVAILABLE"}}`。
- **稳定错误：** 不新增。
- **Mock / 消费方：** focused `FX-ITEM-01-028`；clean consumer 引用 `Session.RecoveryStatusP0ApiV1`。不要冻 002 字母 v4 / 04-014-A / 04-011 整页。
- **版本：** `1`。改 value barrel / resume / native ledger / 002-B 进入本切片为 breaking。

### CTR-ITEM-01-033 `/session` additive `ResultResourceP0ApiV1`（002 leftover remaining unique）

`WO-ITEM-01-002` leftover remaining unique 把已验收 04-014-A leftover type-only `ResultResourceP0ApiV1`（create/get/read）加成现有 `@prologue/sdk/session` closed projection sibling type。closed public 表面零 import，type export exact 三名 code-unit 排序 `OperationP0ApiV1` / `ResultResourceP0ApiV1` / `SessionP0ApiV1`，value=[]。`SessionP0ApiV1` methods exact 仍 create / get / setArchiveState；`OperationP0ApiV1` methods exact 仍 prepare / get / cancel。04-014-A leftover producer `ResultResourceP0ApiV1` assignable → 本表面。`list` / `regenerate` / `runGc` / `leaseFence` / `runtime.sessions` exact-absent。current registry `session` 行与 `inspectAssembledModuleV1({module:"session"})` 仍 `CAPABILITY_UNAVAILABLE`。不 wrapping leftover-pin 为 value barrel / native ledger。clean consumer 保持 `import type * as Session` 并引用 `Session.ResultResourceP0ApiV1`。禁止 `002-B` / `04-011-A` / `014-C`。
- **输入 / 输出：** 无 runtime 调用；type-only。inspect `{module:"session"}` 仍 `{status:"ok", value:{schemaVersion:1, module:"session", status:"unavailable", code:"CAPABILITY_UNAVAILABLE"}}`。
- **稳定错误：** 不新增。
- **Mock / 消费方：** focused `FX-ITEM-01-027`；clean consumer 引用 `Session.ResultResourceP0ApiV1`。不要冻 002 字母 v4 / 04-014-A / 04-011 整页。
- **版本：** `1`。改 value barrel / GC / native ledger / 002-B 进入本切片为 breaking。

### CTR-ITEM-01-032 `/session` additive `OperationP0ApiV1`（002 leftover remaining unique）

`WO-ITEM-01-002` leftover remaining unique 把已验收 04-014-A leftover type-only `OperationP0ApiV1`（prepare/get/cancel）加成现有 `@prologue/sdk/session` closed projection sibling type。closed public 表面零 import，type export exact 两名 code-unit 排序 `OperationP0ApiV1` / `SessionP0ApiV1`，value=[]。`SessionP0ApiV1` methods exact 仍 create / get / setArchiveState。04-014-A leftover producer `OperationP0ApiV1` assignable → 本表面。`list` / `replay` / `retryAsNewOperation` / `markDispatched` / `runtime.sessions` exact-absent。current registry `session` 行与 `inspectAssembledModuleV1({module:"session"})` 仍 `CAPABILITY_UNAVAILABLE`。不 wrapping leftover-pin 为 value barrel / SessionP0 第四方法 / native ledger。clean consumer 保持 `import type * as Session` 并引用 `Session.OperationP0ApiV1`。禁止 `002-B` / `04-011-A` / `014-C`。
- **输入 / 输出：** 无 runtime 调用；type-only。inspect `{module:"session"}` 仍 `{status:"ok", value:{schemaVersion:1, module:"session", status:"unavailable", code:"CAPABILITY_UNAVAILABLE"}}`。
- **稳定错误：** 不新增。inspect 成功码 `CAPABILITY_UNAVAILABLE` 是 receipt，不是 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-026`；clean consumer 引用 `Session.OperationP0ApiV1`。不要冻 002 字母 v4 / 04-014-A / 04-011 整页。
- **版本：** `1`。改 value barrel / SessionP0 第四方法 / 发明 native ledger / 002-B 进入本切片为 breaking。

### CTR-ITEM-01-031 `/model` additive `ModelResolutionP0ApiV1`（002 leftover remaining unique）

`WO-ITEM-01-002` leftover remaining unique 把已验收 03-019 leftover type-only `ModelResolutionP0ApiV1`（`resolve` only）加成现有 `@prologue/sdk/model` closed projection sibling type。closed public 表面零 import，type export exact 五名 code-unit 排序 `CredentialP0ApiV1` / `ModelCallP0ApiV1` / `ModelCatalogP0ApiV1` / `ModelResolutionP0ApiV1` / `ModelRuntimeP0PartialV1`，value=[]。`ModelRuntimeP0PartialV1` keys exact 仍 credentials / models / modelCalls。03-019 leftover producer `ModelResolutionP0ApiV1` assignable → 本表面。`prepareUse` / `modelAvailability` / `modelUsageBudgets` / `runtime.models` exact-absent。current registry `model` 行与 `inspectAssembledModuleV1({module:"model"})` 仍 `CAPABILITY_UNAVAILABLE`。不 wrapping leftover-pin 为 value barrel / 第四 Partial 键 / five-key `ModelRuntimeApi`。clean consumer 保持 `import type * as Model` 并引用 `Model.ModelResolutionP0ApiV1`。禁止 `002-B` / `019-A`。
- **输入 / 输出：** 无 runtime 调用；type-only。inspect `{module:"model"}` 仍 `{status:"ok", value:{schemaVersion:1, module:"model", status:"unavailable", code:"CAPABILITY_UNAVAILABLE"}}`。
- **稳定错误：** 不新增。inspect 成功码 `CAPABILITY_UNAVAILABLE` 是 receipt，不是 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-025`；clean consumer 引用 `Model.ModelResolutionP0ApiV1`。不要冻 002 字母 v4 / 03-019 整页。
- **版本：** `1`。改 value barrel / 第四 Partial 键 / 发明 availability/budget / 002-B 进入本切片为 breaking。

### CTR-ITEM-01-030 `@prologue/sdk/session` type-only source-binding（002 leftover remaining unique）

`WO-ITEM-01-002` leftover remaining unique 交付第四 sourceBinding：`@prologue/sdk/session / ITEM-04 / packages/sdk/src/session-p0.ts`。closed public 表面零 import，type export exact `SessionP0ApiV1`，value=[]。04-014-A leftover producer `SessionP0ApiV1` assignable → 本表面。`/session` `state=implemented`、`reasonCode=null`、`generatedBodyKind=session-p0-types-reexport-v1`、payload 恰好 `export * from "./session-p0.js";\n`。sourceBindings 顺序 `@prologue/sdk` / `@prologue/sdk/function` / `@prologue/sdk/model` / `@prologue/sdk/session`。current registry `session` 行与 `inspectAssembledModuleV1({module:"session"})` 仍 `CAPABILITY_UNAVAILABLE`。不 wrapping leftover-pin 为 value barrel / native ledger，不发明 factory / `runtime.sessions`。clean consumer 保持 `import type * as Session` 并引用 `Session.SessionP0ApiV1`。禁止 `002-B`。
- **输入 / 输出：** 无 runtime 调用；type-only。inspect `{module:"session"}` 仍 `{status:"ok", value:{schemaVersion:1, module:"session", status:"unavailable", code:"CAPABILITY_UNAVAILABLE"}}`。
- **稳定错误：** 不新增。inspect 成功码 `CAPABILITY_UNAVAILABLE` 是 receipt，不是 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-024`；clean consumer 引用 `Session.SessionP0ApiV1`。不要冻 002 字母 v4 / 04-014-A / 04-011 整页。
- **版本：** `1`。改 value barrel / 激活 native ledger / 发明 factory / 002-B 进入本切片为 breaking。

### CTR-ITEM-01-029 `@prologue/sdk/function` type-only source-binding（002 leftover remaining unique）

`WO-ITEM-01-002` leftover remaining unique 交付第三 sourceBinding：`@prologue/sdk/function / ITEM-05 / packages/sdk/src/function-p0.ts`。closed public 表面零 import，type export exact `ProductFunctionPrepareP0ApiV1` / `ProductFunctionRunP0ApiV1` / `ProductFunctionP0PartialV1`，value=[]。05-012 leftover producer `ProductFunctionP0PartialV1` assignable → 本表面。`/function` `state=implemented`、`reasonCode=null`、`generatedBodyKind=function-p0-types-reexport-v1`、payload 恰好 `export * from "./function-p0.js";\n`。sourceBindings 顺序 `@prologue/sdk` / `@prologue/sdk/function` / `@prologue/sdk/model`。current registry `function` 行与 `inspectAssembledModuleV1({module:"function"})` 仍 `CAPABILITY_UNAVAILABLE`。不 wrapping leftover-pin 为 value barrel，不发明 command / typed T / factory / `runtime.functions`。clean consumer 保持 `import type * as FunctionSurface` 并引用 `FunctionSurface.ProductFunctionP0PartialV1`。禁止 `002-B`。
- **输入 / 输出：** 无 runtime 调用；type-only。inspect `{module:"function"}` 仍 `{status:"ok", value:{schemaVersion:1, module:"function", status:"unavailable", code:"CAPABILITY_UNAVAILABLE"}}`。
- **稳定错误：** 不新增。inspect 成功码 `CAPABILITY_UNAVAILABLE` 是 receipt，不是 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-023`；clean consumer 引用 `FunctionSurface.ProductFunctionP0PartialV1`。不要冻 002 字母 v4 / 05-012 / 03-019 整页。
- **版本：** `1`。改 value barrel / 激活 command / 发明 factory / 002-B 进入本切片为 breaking。

### CTR-ITEM-01-028 `@prologue/sdk/model` type-only source-binding（002 leftover remaining unique）

`WO-ITEM-01-002` leftover remaining unique 交付第二 sourceBinding：`@prologue/sdk/model / ITEM-03 / packages/sdk/src/model-p0.ts`。closed public 表面零 import，type export exact `CredentialP0ApiV1` / `ModelCatalogP0ApiV1` / `ModelCallP0ApiV1` / `ModelRuntimeP0PartialV1`，value=[]。03-019 leftover producer `ModelRuntimeP0PartialV1` assignable → 本表面。`/model` `state=implemented`、`reasonCode=null`、`generatedBodyKind=model-p0-types-reexport-v1`、payload 恰好 `export * from "./model-p0.js";\n`。current registry `model` 行与 `inspectAssembledModuleV1({module:"model"})` 仍 `CAPABILITY_UNAVAILABLE`。不 wrapping leftover-pin 为 value barrel，不发明 availability/budget/factory/`runtime.models`。clean consumer 保持 `import type * as Model` 并引用 `Model.ModelRuntimeP0PartialV1`。禁止 `002-B`。
- **输入 / 输出：** 闭集 `{schemaVersion:1, module}` → `{status:"ok", value:{schemaVersion:1, module, status:"unavailable", code:"CAPABILITY_UNAVAILABLE"}}`；extra-key / accessor / 未知 module / `schemaVersion≠1`（含 `-0`）/ 非对象 → `{status:"error", code:"CAPABILITY_MODULE_UNKNOWN"}`。
- **稳定错误：** `CAPABILITY_MODULE_UNKNOWN`。成功码 `CAPABILITY_UNAVAILABLE` 是 receipt，不是 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-021`；clean consumer 调用 `module:"model"`。不要冻 002 字母 v4 / 01-012 / 03-019 整页。
- **版本：** `1`。改 `facadeBound` / 激活 `/model` / 发明 factory / 002-B 进入本切片为 breaking。

### CTR-ITEM-01-039 R-F consolidation Gate zeros（025）

`WO-ITEM-01-025` 锁住 GOAL.md §4.6 R-F 完整零计数：production source 只位于 architecture 声明的 owner/layer；未声明例外的 flat production `domain/application/ports/other`、core 反向边、foreign core `domain/application` deep import、重复 canonical ExactRef decoder/validator、重复写 owner、生产多节点 SCC、旧路径 shim 和无 owner 顶层 abstraction 均为 0（testing 不进入 production 图）。不改变 public export、能力投影或产品错误码。Host Tauri 单向实现 Agent/Policy/Session Ports 允许保留。

- **Surface：** 既有 architecture / write-owner / API / RC / clean-consumer CLI。不是 package public。
- **输入 / 输出：** 当前 `packages/sdk/src` production 图与治理门输出。
- **稳定错误：** 沿用既有治理错误码；不新增产品错误码。
- **Mock / 消费方：** ITEM-01 governance + Gate topology；ExactRef canonical owner 与 write-owner 既有 gates；21-specifier clean consumer。Topology parser 与 canonical architecture scanner 同步八种 source extension、六种 dependency form，并以 synthetic mutation 证明 self-package deep import、non-literal dependency 与非法 layout fail closed。
- **版本：** Gate revision `3`。八种 source extension、六种 dependency form与`RFProductionOwnership/1`共同定义完整source universe；`packages/sdk/src`内五个通用工具目录名不跳过，testing只排除global root或declared root直属`testing/**`。把任一零计数改回非零、缩窄source/dependency闭集、扩大testing exclusion或加shim/exemption为breaking。

### CTR-ITEM-01-043 JIT Work Order documentation gate

- **Surface：** build-time internal `scripts/check-docs.mjs` 与 pure `inspectWorkOrderDocument(id, markdown)`；不进入 `@prologue/sdk` public package 或 API Report。
- **输入 / 输出：** repository Work Order filename/Markdown、Item README、current fact-source Markdown → `DOCS_VALID items=<n> workOrders=<n> ready=<n> incomplete=<n>` 或逐行 `DOCS_INVALID`。合法 ID 为 `WO-ITEM-<two digits>-<three digits>`，可追加一个或多个 `-<uppercase ASCII alphanumeric>` segment。每页首个设计状态和首个执行状态必须合法；后文可保留历史 revision 状态记录。只有 `design=ready` 且 `execution∈{ready,implementing,verifying}` 时，才强制九个现代章节、无设计占位、至少一个 exact CTR block及五个字段。所有 `execution != done`（含 malformed、blocked 与 incomplete）仍属于 current-doc link/retired-token scan；只有合法 `done` 与审计正文属于 history。blocked/incomplete/history 不追溯套用现代模板。
- **稳定错误：** CLI 仅以 `DOCS_INVALID: <safe repository-relative finding>` + exit 1 表达；非法/缺失主状态、`incomplete` 非 `blocked`、可执行态非 `ready` 设计、可执行结构/Contract缺口、README未链接、当前事实源坏链接、current governance退役结构、36 Item/303 requirement/迁移映射漂移均失败。历史审计正文与历史 done/accepted WO 不是 current process truth，不因记录旧词本身失败。
- **Mock / 消费方：** `packages/sdk/test/governance/check-docs.test.ts` 用内存 Markdown 覆盖长后缀、三种可执行态、draft/blocked/done历史态、invalid primary/invalid combination状态与exact Contract；真实消费者为本地开发、CI、ITEM-01 release governance及所有引用 docs gate 的 WO。
- **版本：** internal semantic contract `1`。扩大合法状态组合、取消 current fact-source/link/current-governance检查、或让可执行 WO 绕过九章/Contract 均需 governance review；新增合法 uppercase/alphanumeric suffix segment 为兼容变化。

## 错误与安全上下文

所有 gate error 形状固定为：

```ts
export interface GovernanceError extends Error {
  readonly code:
    | "PACKAGE_EXPORT_UNKNOWN" | "PACKAGE_TARGET_UNSUPPORTED" | "DEEP_IMPORT_FORBIDDEN"
    | "ENTRYPOINT_INPUT_INVALID" | "ENTRYPOINT_MANIFEST_INVALID"
    | "ENTRYPOINT_PACKAGE_METADATA_INVALID" | "ENTRYPOINT_SOURCE_BINDING_INVALID"
    | "ENTRYPOINT_EMPTY_IMPLEMENTATION" | "ENTRYPOINT_PLAN_INVALID"
    | "ENTRYPOINT_SCRATCH_INVALID" | "ENTRYPOINT_EMIT_CONFLICT"
    | "ENTRYPOINT_EMIT_CANCELLED" | "ENTRYPOINT_EMIT_TIMEOUT"
    | "ENTRYPOINT_EMIT_FAILED" | "ENTRYPOINT_CLEANUP_FAILED"
    | "CLEAN_CONSUMER_RECIPE_INVALID" | "CLEAN_CONSUMER_IDENTITY_MISMATCH"
    | "CLEAN_CONSUMER_DEPENDENCY_INVALID" | "CLEAN_CONSUMER_IMPORT_SET_INVALID"
    | "CLEAN_CONSUMER_EXECUTION_SET_MISMATCH" | "CLEAN_CONSUMER_RECEIPT_INVALID"
    | "CLEAN_CONSUMER_INSTALL_FAILED" | "CLEAN_CONSUMER_TYPECHECK_FAILED"
    | "CLEAN_CONSUMER_RUNTIME_FAILED" | "CLEAN_CONSUMER_CLEANUP_FAILED"
    | "API_REPORT_INVALID" | "API_BASELINE_MISSING" | "BREAKING_CHANGE_UNDECLARED"
    | "ARCHITECTURE_INPUT_INVALID" | "ARCHITECTURE_FIXTURE_INVALID"
    | "ARCHITECTURE_PACKAGE_TRUTH_INVALID" | "ARCHITECTURE_PATH_INVALID"
    | "ARCHITECTURE_SOURCE_UNREADABLE" | "ARCHITECTURE_PARSE_FAILED"
    | "ARCHITECTURE_DEPENDENCY_UNRESOLVED" | "ARCHITECTURE_REPORT_INVALID"
    | "ARCHITECTURE_SCAN_CANCELLED" | "ARCHITECTURE_SCAN_TIMEOUT"
    | "ARCHITECTURE_LAYER_VIOLATION"
    | "FORBIDDEN_DEPENDENCY" | "UNREGISTERED_VENDOR" | "SECRET_DETECTED"
    | "PACKAGE_CONTENT_FORBIDDEN" | "SCANNER_UNAVAILABLE" | "BUILD_INPUT_INVALID"
    | "PROVENANCE_INCOMPLETE" | "BUILD_NON_DETERMINISTIC" | "RELEASE_VERSION_CONFLICT"
    | "STAGING_INCOMPLETE" | "MOCK_CAPABILITY_NOT_CONFIGURED"
    | "MOCK_CONTRACT_MISMATCH" | "MOCK_SECURITY_CLAIM_FORBIDDEN"
    | "CAPABILITY_PRESET_UNKNOWN" | "CAPABILITY_MODULE_UNKNOWN"
    | "CAPABILITY_OVERRIDE_CONFLICT" | "CAPABILITY_REGISTRY_INVALID"
    | "CAPABILITY_PLAN_INVALID" | "CAPABILITY_TRUTH_INVALID"
    | "STARTER_MANIFEST_INVALID" | "STARTER_CAPABILITY_MISMATCH"
    | "ADAPTER_BOUNDARY_VIOLATION" | "HOST_SWAP_PARITY_FAILED"
    | "FIVE_DOMAIN_SPEC_INVALID" | "FIVE_DOMAIN_CONTRACT_MISSING"
    | "FIVE_DOMAIN_PREDECESSOR_EVIDENCE_INVALID"
    | "FIVE_DOMAIN_PACKAGE_IDENTITY_MISMATCH" | "FIVE_DOMAIN_OWNER_VIOLATION"
    | "FIVE_DOMAIN_EXACT_REF_INVALID" | "FIVE_DOMAIN_MEMORY_MUTATION_INVALID"
    | "FIVE_DOMAIN_EFFECT_BYPASS" | "FIVE_DOMAIN_DUPLICATE_EFFECT_FORBIDDEN"
    | "FIVE_DOMAIN_REATTACH_INVALID" | "FIVE_DOMAIN_E2E_FAILED"
    | "FIVE_DOMAIN_TIMEOUT" | "FIVE_DOMAIN_CANCELLED"
    | "FIVE_DOMAIN_RECEIPT_INVALID" | "FIVE_DOMAIN_CLEANUP_FAILED"
    | "CAPABILITY_COVERAGE_INPUT_INVALID"
    | "CAPABILITY_COVERAGE_SPEC_INVALID" | "CAPABILITY_SCOPE_DRIFT"
    | "CAPABILITY_OWNER_MISSING" | "CAPABILITY_CONTRACT_MISSING"
    | "CAPABILITY_BEHAVIOR_MISSING" | "CAPABILITY_WORK_ORDER_MISSING"
    | "CAPABILITY_IMPLEMENTATION_MISSING" | "CAPABILITY_VALIDATION_NOT_PASSED"
    | "GIT_REVISION_MISMATCH"
    | "CORE_RELEASE_PROFILE_NOT_FROZEN" | "FULL_MATRIX_INPUT_INVALID"
    | "FULL_MATRIX_SPEC_INVALID" | "FULL_MATRIX_P0_SET_MISMATCH"
    | "CONSUMER_SOURCE_LOCK_INVALID" | "CONSUMER_CUTOVER_COVERAGE_MISMATCH"
    | "CONSUMER_CUTOVER_CHECK_FAILED" | "NEXUS_DISPOSITION_SET_MISMATCH"
    | "NEXUS_DISPOSITION_CHECK_FAILED" | "FULL_MATRIX_REPORT_BOUNDS_EXCEEDED"
    | "STRATEGY_SLOT_UNKNOWN" | "STRATEGY_DESCRIPTOR_INVALID"
    | "STRATEGY_REGISTRY_INVALID" | "STRATEGY_RESOLUTION_CONFLICT"
    | "STRATEGY_PLAN_INVALID" | "STRATEGY_UNAVAILABLE"
    | "STRATEGY_FALLBACK_UNDECLARED" | "STRATEGY_HARD_BOUNDARY_FORBIDDEN"
    | "STRATEGY_PROFILE_SCOPE_MISMATCH"
    | "CORE_RELEASE_PROFILE_INVALID";
  readonly retryable: boolean;
  readonly ruleId?: string;
  readonly relativeRef?: string;
  readonly causeRef?: string;
}
```

不得包含绝对路径、环境变量值、文件正文、token、registry credential 或 raw scanner match。Finding 按 `ruleId,relativeRef,contentDigest` 稳定排序；超过 200 条时返回前 200 条和 `truncated: true`，但 verdict 仍失败。

### Architecture scanner v2 与唯一 dependency truth

`scripts/check-architecture.mjs` 是 build-time internal module，不进入 `@prologue/sdk` package export/API report。runtime named exports恰好为 `ArchitectureScannerError`、`resolveExport`、`checkArchitecture`；上文 `Architecture*` interfaces只是本 Contract 的类型记法。module import不扫描仓库、不写文件/输出、不改`process.exitCode`。

```ts
resolveExport(
  specifier: unknown,
  environment: unknown,
): Promise<Readonly<PackageExportResolution>>;

checkArchitecture(
  input: ArchitectureScanInput,
): Promise<Readonly<ArchitectureReport>>;
```

`resolveExport`只能用accepted `createEntrypointPlan`读取 export manifest、SDK package manifest与唯一root source binding；不得独立扫描目录或复制21-entry registry。它只返回`specifier/importPath/typesPath/environments`；plan的state/reason/source/generation identity不进入output。deep `@prologue/sdk/*` extra、其他unknown与unsupported environment分别为`DEEP_IMPORT_FORBIDDEN/PACKAGE_EXPORT_UNKNOWN/PACKAGE_TARGET_UNSUPPORTED`。

scanner parser固定root exact-pinned `typescript@5.9.3`：每个source调用`ts.createSourceFile(relativeRef,text,ts.ScriptTarget.ES2024,true,ts.getScriptKindFromFileName(relativeRef))`，以version-anchored structural cast读取`parseDiagnostics`，再只用`ts.forEachChild`。提取`ImportDeclaration`、`ExportDeclaration`、external `ImportEqualsDeclaration`、`ImportTypeNode`、literal dynamic `import()`与identifier `require()`；StringLiteral/NoSubstitutionTemplateLiteral以外的dependency argument fail `ARCHITECTURE_DEPENDENCY_UNRESOLVED`。type-only/value edge同规则；comments、ordinary strings、regex与inert template text不形成edge。JSON以fatal UTF-8、`ts.parseJsonText`、parse diagnostics与duplicate-key walk解析，不以`JSON.parse`掩盖duplicate。

`FX-ITEM-01-002` schema 2按固定顺序拥有且只拥有五条rule：

1. `DOMAIN_DEPENDENCY_DIRECTION`：Domain只可依赖同domain Domain或kernel；否则`ARCHITECTURE_LAYER_VIOLATION`。
2. `APPLICATION_DEPENDENCY_DIRECTION`：legacy Application只可依赖kernel、同domain Domain/Application/Ports或任意explicit Public；core Application/index去掉Public；core Ports只可依赖kernel、同domain Domain/Ports；否则同code。
3. `PUBLIC_FACADE_DEPENDENCY_DIRECTION`：Public只可依赖kernel、同domain Application/Public或其他domain explicit Public；否则同code。
4. `CONSUMER_PUBLIC_IMPORT_BOUNDARY`：`examples/**`/`templates/**`只可使用accepted 21 public specifier且不得reach SDK src/dist；否则`DEEP_IMPORT_FORBIDDEN`。
5. `ADEPTIFY_RUNTIME_DEPENDENCY`：source edge与package `dependencies/optionalDependencies/peerDependencies`禁止`@adeptify`/`@adeptify/*`；否则`FORBIDDEN_DEPENDENCY`。devDependency不属于runtime rule。

production roots exact为required `packages,scripts`与optional`examples,templates`；source extensions为`.cjs,.cts,.js,.jsx,.mjs,.mts,.ts,.tsx`，ignored real-directory names为`.generated,coverage,dist,node_modules,target`。root package manifest与`packages/examples/templates`下package manifests进入package set。每file最多1 MiB、最多10,000 source/64 MiB source bytes/1,000 package manifests。fixture mode只接受OS`mkdtemp`生成、basename前缀`prologue-architecture-`、与repo互不包含的absolute external root，并镜像同一fixed paths；API不接受自由roots/path数组。

所有root-to-leaf component以`lstat`拒绝symlink/special/escape，再记录`dev/ino/mode/type`与raw bytes；报告前按同路径重验identity/type/bytes。parent/root swap、optional root appear/disappear、delete/recreate或byte drift一律fail且不重试。abort由caller提供exact signal和`ARCHITECTURE_SCAN_CANCELLED/TIMEOUT`，scanner不建timer；input shape优先，此后在每个I/O/parse/evaluate边界检查，命中无partial report。并发scan无shared cache/Map/lock/write；crash后从头运行。

finding按`(ruleId,relativeRef,contentDigest,code)` UTF-16 code-unit去重排序；每source/rule/code最多一行。`totalFindingCount`保留完整unique count，output取前200，超过则`truncated=true`且verdict仍failed。source/package set rows恰好`{relativeRef,byteLength,contentDigest}`并按relativeRef排序。canonical JSON递归按code-unit排序object key、保留contract array order，只接受JSON-safe value。

```text
ruleSetDigest            = SHA256(UTF8("prologue-architecture-rule-set-v2\0" + canonicalJson(validatedFixture)))
packageManifestSetDigest = SHA256(UTF8("prologue-architecture-package-set-v1\0" + canonicalJson(packageRows)))
sourceSetDigest          = SHA256(UTF8("prologue-architecture-source-set-v1\0" + canonicalJson(sourceRows)))
reportDigest             = SHA256(UTF8("prologue-architecture-report-v1\0" + canonicalJson(reportWithoutReportDigest)))
```

fixtureDigest是fixture raw bytes；exportManifestDigest/generationIdentityDigest/entrypointPlanDigest直接消费并复验accepted planner output。report无capability/readiness、specifier/source正文、absolute path、dependency value、PID/time/locale/scratch。error class固定`name=ArchitectureScannerError/message=code/retryable=false`，enumerable fields只有`code,retryable,causeRef?`；causeRef closed set为`argv|cwd|fixture|export-manifest|package-manifest|package-info|entrypoint-plan|scan-root|source|report|abort`，不保留raw cause。

CLI只接受`--verify-only`与`--verify-only --json`。clean text输出`ARCHITECTURE_VALID\n` exit0；clean JSON输出canonical report+LF exit0；findings text仅stderr `ARCHITECTURE_VIOLATION\n` exit1；findings JSON仅stdout failed report+LF exit1；operational error仅stderr `<stable-code>\n` exit1。marker不是error code；任一输出在完整构造后一次write。

amendment前`packages/sdk/src/session/domain/operation-ref.ts`与`session.ts` type-import`../../host/contract.js`，按rule 1必须失败，type-only无豁免。execution须等 `WO-ITEM-02-002-D` 与 `WO-ITEM-04-001-A` 均为 `done` 且必跑命令通过：前者把 `ExactRef<K>` / `OwnerScope` 唯一 declaration迁到`kernel/identity.ts`，后者让两份Domain直接消费kernel并将Host destroy receipt在Application exact校验后投影为narrow Domain proof。ITEM-01不得自行移动产品类型、复制owner、新增exception或猜post-amendment SHA。

### Entrypoint generation plan、package metadata 与唯一 emission 边界

`entrypoint-generation-v4` 是 Work Order/安全与验收设计 anchor；它只收窄 caller-owned scratch threat model、冻结 Proxy/error normalization 和 target bounded-read oracle，不修改 generated wire semantics。因此 `GenerationIdentityV1.generatorContract` 仍故意保持 `entrypoint-generation-v3`，GenerationIdentity/header/payload/plan/receipt schemas 与下文全部 current M1 digest pins 均不变。不得因 design anchor 升为 v4 而改写 wire field或现场重签 pins。

`ACT-ITEM-01-002` 的 current M1 cut 只接受 `FX-ITEM-01-001` 的 raw bytes；其 SHA-256 必须为 `sha256:2b898d6c7ecb4ce94f5415dec7a55c1fa91f2b4e21d08bd0e7891edb6653298b`。历史 17-entry inventory、目录扫描、export-map key 推导和实现者自建 allowlist 都不是输入。manifest 必须是 UTF-8、LF、final LF、无 BOM/CR/NUL，顶层与每行 closed exact，21 行按 specifier UTF-16 code-unit 升序；除 `host/tauri` 严格为 `['tauri']` 外，其余均严格为 `['node','browser','tauri']`。

`packages/sdk/package.json` raw bytes 必须是 two-space pretty JSON + final LF，顶层 key 顺序和 exact set 为 `name,version,type,types,exports,peerDependencies,peerDependenciesMeta`：`name='@prologue/sdk'`、`version='1.0.0-rc.3'`、`type='module'`、`types='./dist/index.d.ts'`。`exports` 按 manifest 行顺序生成 21 个 key，root key 为 `.`，其余为 `./<subpath>`；每个 target 只有按 `types,import` 顺序的两键，值与 manifest exact 相等。`peerDependencies` 只有 `'@tauri-apps/api':'2.11.1'`，`peerDependenciesMeta` 只有 `'@tauri-apps/api':{optional:true}`。不允许 `main/module/browser/require/default`、script、lifecycle、dependency/devDependency/optionalDependency、第二 peer、range/tag/path/git/workspace/link/url 或 deep export。optional peer 只避免 Node/browser consumer 被迫安装 Tauri；它不会把 `host/tauri` 变成 Node/browser capability，environment truth 始终来自 manifest/plan，Tauri consumer 必须自行安装 exact peer。

current source-binding input 必须恰好四行，按 specifier code-unit 排序：`@prologue/sdk / ITEM-01 / packages/sdk/src/package-info.ts`、`@prologue/sdk/function / ITEM-05 / packages/sdk/src/function-p0.ts`、`@prologue/sdk/model / ITEM-03 / packages/sdk/src/model-p0.ts` 与 `@prologue/sdk/session / ITEM-04 / packages/sdk/src/session-p0.ts`。root source bytes 为 identity 常量加 `inspectAssembledModuleV1` 闭集；function-p0 source bytes 为三份 type-only interface 加 final LF；model-p0 source bytes 为四份 type-only interface 加 final LF；session-p0 source bytes 为一份 type-only interface 加 final LF。其余 17 个 specifier 必须没有 binding；即使仓库中偶然存在同名 source，也不得自动激活。binding path 只允许 repository-relative POSIX path，无 empty/`.`/`..`/backslash/NUL/absolute/drive prefix；source bytes 是 fatal UTF-8、LF、final LF、无 BOM/CR/NUL 且必须含真实 named export，blank/comment-only/`export {}` 不能标记 implemented。

`createEntrypointPlan` 是 synchronous pure function：入口立即拷贝三类 caller-owned bytes/array，不读 filesystem/env/clock/random/process，不打印或改 `process.exitCode`；返回 deep-copied/deep-frozen plain data。它按下列唯一 preimage 签发 schema-1 plan：

1. `exportManifestDigest` 和 `packageManifestDigest` 分别是 raw bytes 的 `sha256:<lowercase hex>`；source ref digest 是 source raw bytes 的同算法。
2. `sourceBindingSetDigest = SHA256(UTF8('prologue-entrypoint-source-bindings-v1\0' + canonicalJson(sourceRefs)))`；source refs 按 specifier code-unit 排序，字段严格为 `specifier,ownerItem,path,digest`，不携带 source body。
3. 每个 `generatedSourcePath` 由 import target 唯一映射：去掉 `./dist/`和 `.js`，前缀 `packages/sdk/src/`并加 `.ts`；因此 root 为 `packages/sdk/src/index.ts`、Host 为 `packages/sdk/src/host/tauri.ts`。先按页首 `GenerationIdentityV1` 构造 closed preimage：除 `generatedBodyKind` 外每个 entry field 与未带 generated digest 的 plan semantic row 相同；root body kind 只能 `root-package-info-reexport-v1`，`@prologue/sdk/function` 只能 `function-p0-types-reexport-v1`，`@prologue/sdk/model` 只能 `model-p0-types-reexport-v1`，`@prologue/sdk/session` 只能 `session-p0-types-reexport-v1`，其余只能 `unavailable-empty-module-v1`。`generationIdentityDigest = SHA256(UTF8('prologue-entrypoint-generation-identity-v1\0' + canonicalJson(identity)))`。identity 严禁包含自身 digest、generated digests、plan/fileSet/receipt digest，所以无计算环。
4. 每个 generated source 第一行 raw bytes 恰好 `// @generated by prologue-entrypoint-v1; identity=<generationIdentityDigest>\n`，其中 digest 是 `sha256:` + 64 lowercase hex；header 不得有 BOM/CR/多余空格/第二 identity/time/PID/path。root payload 恰好 `export * from "./package-info.js";\n`，`/function` payload 恰好 `export * from "./function-p0.js";\n`，`/model` payload 恰好 `export * from "./model-p0.js";\n`，`/session` payload 恰好 `export * from "./session-p0.js";\n`，其余 17 行 payload 恰好 `export {};\n`。`generatedSourceDigest` 对 header + payload 全部 raw bytes 计算。该 header 是 inert TypeScript comment，不是 capability/security/signature evidence。
5. plan entries 恰好 21 行并按 specifier code-unit 排序。plan 必须带同一 `generationIdentityDigest`；`planDigest = SHA256(UTF8('prologue-entrypoint-plan-v1\0' + canonicalJson(planWithoutPlanDigest)))`。canonical JSON 只接受 plain JSON data，object key 递归按 UTF-16 code-unit 排序，array 保留已冻结的合同顺序，数字必须 finite safe integer；禁止 locale sort、insertion order、time、absolute path、random 和 function identity。

current leftover remaining unique exact pins 为：package manifest raw `sha256:1740f9a45a21a27b426198979bbfad33d10da371d4d85fb2652fb71886de6073`，package-info raw `sha256:0e446fa1cb1bec7ad76eec126a176bd37c7e3961bbb36f1e8eede7c92578ee6e`，function-p0 raw `sha256:324a2a1391dd41463af030af1655ca20af1b8ec5b987556861af9563b3498978`，model-p0 raw `sha256:4ff552f1239198e072a09a1dfe6fc7d9f595c8b14ab681f4130336580f005075`，session-p0 raw `sha256:4486ea2e00e3e81f9e378a2c4ba895012d0bee198f9c9e8fe1f638659f60148e`，source-binding set `sha256:e3a248829ec2f485e8fe76fa8d9df072ea27fc6209a41b6241582f8f689c9aca`，generation identity `sha256:e664811caf2c72f86a5cd7dd657e70270b2720ab19e83f1f1608b2704e98435c`，root/function/model/session/unavailable generated digests 分别为 `sha256:38dcda24448dcb0c869ab3916335101318f86222b4e7b0fc0e2b6fb982b0194c` / `sha256:5605c56279b9f7843c3d2eebf6f5ce18b00ac401c0fb56656f61d71390741005` / `sha256:d4617ae2642191ea0b730c851a25eef396a588d6cc1a62fb92dd20b0da54c0c1` / `sha256:2910a1a23d5daa3b6276008d3724bfa7cf4c9b16bb00e578dafeca71bdde32e3` / `sha256:49b22c43eac5aa5c6b0604335823ce2898fec42e8cbf7c8cb84c5a750b53bec0`，file set `sha256:910abd6473eb90d9ac56f123cd25917baeb1df48f5c48e610fe1d2a4af5a5ef5`，plan `sha256:8da900f1b8b40d91d149847df013309e7644117ebfa558a390397be00924be4b`。完整 emitted/no-op receipt digest 分别为 `sha256:8b2d48993dfbc189611a3e2f69328c2424345689dc66ff662f8e6ddade6d5982` / `sha256:0cd10773be6033b015bf5c7764c4a066b963bd3a6081fcc34203d1028322e72a`。

`emitEntrypoints` 是唯一 I/O API。它首先在零写入下重建 identity preimage、header/payload、generated digests 与 plan digest，然后要求 `repositoryRoot` 与 `scratchRoot` 都是 absolute real directory、输入必须恰好等于 realpath，两者无包含/被包含关系。scratch 必须由 caller 以 OS `mkdtemp` 创建，初始只允许 empty，或恰好含一棵已完成且与 plan 逐字节相等的 `entrypoints/`。same identity exact target 零写入 no-op；exact 21-path、uniform valid header、closed payload 但 identity 不同的 target 是 `ENTRYPOINT_EMIT_CONFLICT`；mixed/malformed identity、调用边界已存在的 symlink、non-regular/special file、extra/missing/wrong payload、过宽 root、repo-local root 一律 `ENTRYPOINT_SCRATCH_INVALID`。每个 existing target file 必须在 `readFile` 前以 `lstat.size` 与该 path 的 exact expected generated byte length比较；不等时不读正文并 fail closed。禁止 Map、sidecar、mtime/xattr 或其他第二 identity owner。

scratch 是 caller-owned 的合作 build boundary。从 API 进入到 Promise settle 期间，caller 与非本 emitter 不得 rename/reparent/replace `scratchRoot`、其 parent 或任一已验证 path component，不得瞬时换入 symlink 后再恢复。emitter 要求在主要 read/write/rename 前后重验可观测的 component `type/dev/ino`、root realpath 与 target bytes，任一可观测 drift 都 fail closed；这些检查不是 dirfd-relative `openat`/`renameat`，不得宣称能阻止或证明不存在检查间隙中的瞬时 swap。这一类非合作替换是 caller precondition violation，不引入 native helper来扩大本 Contract。

emitter 在 scratch 内用 sibling `mkdtemp('.entrypoints-stage-')` 物化 21 个 source，每个 file 用 exclusive create/write/fsync/close，对全部受影响 directory 与 stage root 完成 fsync 后只用一次 same-filesystem directory rename 提交为 `entrypoints/`。rename 是 visible commit fence；其后 abort 不再生效，但必须继续 `fsync(scratch)` 并重读 target exact set/type/size/header/payload/digest，两步都成功后才可签 passed receipt。rename 前 target 不可见；任一 pre-commit write/fsync/cancel/timeout 失败都删除自己的 stage，target 仍不存在。若无法证明 cleanup，返回 `ENTRYPOINT_CLEANUP_FAILED`，caller 必须隔离/删除整个 scratch，不得续跑。rename 已成功但 parent fsync 或 target 重验失败时返回 `ENTRYPOINT_EMIT_FAILED`并不签 passed receipt；从该 Promise reject 起，discard/quarantine 整根 scratch 是 caller obligation，caller 不得将其重新传给 emitter。stateless emitter 禁用 sidecar/Map/xattr 记录该历史，也不声称能从与 direct-crash complete target 相同的 bytes 识别 caller 违规复用。

已存在的 complete exact same-identity target 零写入返回 `outcome='no_op'`，其唯一合法来源是先前已通过的 emit 或没有向 caller 返回 caught failure 的 direct crash。两个合作的同 plan emitter 可在调用期间各自管理 stage，最多一个 rename 成功；另一个必须删除自己 stage、重验 target 的 uniform identity/bytes 并返回 no-op。不同 semantic plan 即使 payload 都是 `export {}`，header bytes 仍不同，竞争返回 `ENTRYPOINT_EMIT_CONFLICT`且不覆盖。direct crash 后若 target 不存在，caller discard 旧 scratch 并在新 `mkdtemp` 重跑；若 target 是 21-path complete uniform identity target，新进程对 current identity 返回 no-op、对 foreign identity 返回 conflict；mixed/malformed/partial/leftover-stage 使整个 scratch discard/quarantine。这是 caller-owned cooperative build atomicity，identity header 不是签名或 OS sandbox。

emitter 只能证明 plan 内部 closed consistency 与 target content identity，不能在未收到 raw inputs 时证明 plan 来源；build owner 必须传入由 current raw package/manifest/source-binding 重算且验证通过的 `createEntrypointPlan` result。伪造整份 self-consistent plan 并控制 caller-owned scratch 的 hostile caller 不在本 Contract 承诺内，不得用 header 声称签名或 Host security。

receipt 的 files 恰好 21 行，按 path code-unit 排序、只含 relative path/digest；其 `generationIdentityDigest` 必须与 plan 与所有 file header 一致。`fileSetDigest = SHA256(UTF8('prologue-entrypoint-file-set-v1\0' + canonicalJson(files)))`；`receiptDigest = SHA256(UTF8('prologue-entrypoint-emission-receipt-v1\0' + canonicalJson(receiptWithoutReceiptDigest)))`。receipt 不包含 absolute path、temp name、PID、clock、abort reason、source body、errno 或 command output。两个 API 对上述失败都抛出 `EntrypointGenerationError`（是 `GovernanceError` 的专用 build-time subtype），`name='EntrypointGenerationError'`、`message=code`、`retryable=false`；可枚举字段只有 `code,retryable,causeRef?`，`causeRef` 只允许 `argv|cwd|export-manifest|package-manifest|package-info|source-binding|plan|scratch|entrypoint-stage|entrypoint-target|cleanup`，不保留 raw cause。`EntrypointGenerationErrorCode`、`EntrypointCauseRef` 与 `GenerationIdentityV1` 只是 TypeScript 合同记法；`.mjs` 的 runtime named exports 仍恰好只有 class与两个函数。

error precedence 按 planner/emitter/CLI control order 的第一个失败：API/argv generic shape 为 `ENTRYPOINT_INPUT_INVALID`；manifest、package、binding、empty implementation、tampered plan、invalid scratch、different-plan rename loser 分别使用同名前缀的 specific code；pre-commit abort 使用 caller 已冻结的 cancel/timeout code；其余 caught emitter I/O/verify 为 `ENTRYPOINT_EMIT_FAILED`。任一 caller-controlled object/array/bytes/plan/abort 上的 `Array.isArray`、prototype、ownKeys、descriptor、length、`instanceof`或其他 Proxy/revoked-proxy introspection trap 都必须在 surface owner 边界捕获，归一为上述 bounded `EntrypointGenerationError`；不得逃逸 raw `Error/TypeError`、trap message、secret 或绝对路径。原失败后的 cleanup 无法证明时，`ENTRYPOINT_CLEANUP_FAILED` 覆盖原 code并要求 caller quarantine。CLI fixed-file lstat/read/window drift 仍归 manifest/package/source-binding owner code，raw errno 永不公开。

`scripts/generate-entrypoints.mjs` import 必须零 fs/stdout/stderr/exitCode 副作用。CLI 只允许 `--verify-only` 与 `--verify-only --json`；不允许 path flag、`--output`、emit 或写 receipt。argv 必须在任一 read 前 closed-exact 验证。CLI 固定按 manifest、package manifest、package-info 的顺序 `lstat→read`，要求 regular/non-symlink/每项最大 1 MiB；plan 完成后以同顺序重读并比对 raw bytes，window drift 失败且不重试。text stdout 恰好 `ENTRYPOINT_PLAN_VALID\n`；JSON stdout 恰好 canonical plan JSON + LF。失败时 stdout empty、stderr 恰好 `<stable-code>\n`、exit `1`；成功 exit `0`。

### Clean consumer schema 2 与唯一调用链

Tracked `FX-ITEM-01-006` 是 project-owned `CleanConsumerRecipeSpec/1`，只冻结 `harnessEnvironment=node`、`network=disabled`、dependency substitution、exact三份virtual file bytes与21行current-plan expectation；它不持久化source revision或candidate动态digest，避免tracked fixture与其所在Git revision形成identity循环。ACT-ITEM-01-006必须从同一verified candidate与该spec在repository-external staging生成真正的closed `CleanConsumerRecipe/2`；ACT-ITEM-01-006-A再把同candidate的canonical plan/report bytes与closed locator持久化，ACT-ITEM-01-007只消费这份8-file handoff，不把static spec当passed build。Spec顶层恰含`schemaVersion/fixtureId/harnessEnvironment/network/dependencySubstitution/files/entrypointExpectations`，files exact set为`package.json,src/index.ts,tsconfig.json`，expectations按specifier code-unit排序恰21行并与current plan的state/environments/expectedExecution/reason逐项相等。

ACT-ITEM-01-006-A durable wire恰含无final LF且不超过1 MiB的canonical `entrypoint-plan.json`、无final LF且不超过16 MiB的canonical `api-surface-report.json`，以及canonical JSON+single LF且不超过16 KiB的`rc-candidate-locator.json`。Locator schema1只携package name/version与tarball/SBOM/manifest/recipe/plan/report六个fixed single-component basename、actual byte digest，并为plan/report另携semantic digest；它不携scratchRoot、buildId或absolute path。`VERIFIED/2`反向绑定七份artifact byte refs。Caller只以自己持有的canonical external root、safe buildId和locator byte ref定位；clean consumer必须在任何scratch/install前重验locator与五向identity，且不得调用builder、release inspector、planner/API/scanner或repository source producer。

Generated recipe顶层、`candidate`、`dependencySubstitution`、`files`、entry 都必须与 `CleanConsumerRecipe` 恰好同键；未知键、非 UTF-8、非 canonical JSON、绝对/反斜线/NUL/`.`/`..` path、非 lowercase `sha256:<64hex>` 或超过 1 MiB 的任一 virtual file均为 `CLEAN_CONSUMER_RECIPE_INVALID`。`recipeDigest = SHA256(UTF8("prologue-clean-consumer-recipe-v2\0" + canonical JSON without recipeDigest))`。VERIFIED staging必须另外绑定generated recipe digest；recipe bytes改变时staging不再eligible for authorization。

recipe 的 `files` exact set只允许 `package.json,src/index.ts,tsconfig.json`。`package.json` 必须是 private ESM package，只含 `name/version/private/type/dependencies`，且唯一 dependency 是 `"@prologue/sdk":"file:./vendor/prologue-sdk.tgz"`；workspace/link/git/url/tag/range、其他 file/path、script、dev/optional/peer dependency全部 `CLEAN_CONSUMER_DEPENDENCY_INVALID`。`tsconfig.json` 只能包含 frozen `ES2024/NodeNext/strict/noEmit/skipLibCheck/verbatimModuleSyntax` 与 `include=["src/index.ts"]`。`src/index.ts` 必须以静态 public import恰好覆盖21个 closed specifier；Tauri-only与 unavailable import只能是 type-only，root implemented Node import必须是 value import；dynamic/CJS、deep `dist/src`、relative repository source、`@adeptify/*`、绝对路径均 `CLEAN_CONSUMER_IMPORT_SET_INVALID` 或 `DEEP_IMPORT_FORBIDDEN`。

`deriveCleanConsumerExecutionPlan` 按以下顺序 fail-closed，任何失败不进入 install：

1. 对 `EntrypointPlan`、`ApiSurfaceReport`、`BuildManifest` 做 closed schema与各自 canonical digest重算；三者与 recipe 的 packageVersion/entrypointPlanDigest/apiReportDigest/buildManifestDigest/tarballDigest必须五向相等，否则 `CLEAN_CONSUMER_IDENTITY_MISMATCH`。
2. 三份输入与 recipe 都必须有21个 unique specifier，按 `PublicSpecifier` code-unit order exact相等；每行 `state/environments/importPath/typesPath/declarationDigest/memberCount` exact相等。`implemented` 必须 `memberCount>0`，`unavailable` 必须 `memberCount=0/reasonCode=ENTRYPOINT_SOURCE_UNAVAILABLE`；否则 `CLEAN_CONSUMER_RECIPE_INVALID`。
3. 每行都要求 package resolution与 declaration typecheck。`expectedExecution=passed` 当且仅当 `plannedState=implemented && environments.includes("node")`；此时 capability=`implemented`、reason=`null`。`unavailable` 必须 `not_applicable/unavailable/ENTRYPOINT_SOURCE_UNAVAILABLE`；已实现但非 Node 环境必须 `not_applicable/implemented/ENVIRONMENT_NOT_EXECUTABLE`。recipe 不得传入或缩减 execution allowlist。当前 M1 source plan由 ACT-ITEM-01-002 唯一决定为 root implemented + 20 unavailable，因此 execution exact set只有 root；未来 source-binding变化只通过新 reviewed revision、current source digest 与 passed validation 进入。
4. execution plan按 specifier code-unit排序；`planDigest = SHA256(UTF8("prologue-clean-consumer-plan-v1\0" + canonical JSON without planDigest))`。三个 pure seam均同步、无 I/O、deep-copy/deep-freeze且不保留 caller alias。

CLI/harness 只能在 pure plan通过后创建 OS `mkdtemp` 外部空 root，将 current tarball复制为 fixed `vendor/prologue-sdk.tgz`，以 `corepack pnpm install --offline --ignore-scripts --frozen-lockfile=false --config.auto-install-peers=false --store-dir .pnpm-store` 安装；`.pnpm-store` 必须在该外部 root 内且初始为空。它必须确认 installed package name/version/export map/tarball identity，逐21 target resolution与 declaration typecheck，然后仅对 plan 中 `expectedExecution=passed` 的 specifier逐项创建独立 Node process；禁止调用 `buildSdkRc` 重建候选、继承 workspace、使用 registry fallback或把 import success聚合成 capability。

`createCleanConsumerReceipt` 要求 observed rows exact覆盖21行且无重复；每行 resolution/typecheck都必须 `passed`，execution必须逐行等于 frozen plan。漏执行 implemented Node、执行 unavailable/Tauri-only、或把失败/`not_applicable`改成 passed均为 `CLEAN_CONSUMER_EXECUTION_SET_MISMATCH`，不产生 passed receipt。`scratchRef`只允许 `harness://scratch/<lowercase sha256 hex>`，cleanup必须 `completed`；否则分别 `CLEAN_CONSUMER_RECEIPT_INVALID` / `CLEAN_CONSUMER_CLEANUP_FAILED`。`digest = SHA256(UTF8("prologue-clean-consumer-receipt-v1\0" + canonical JSON without digest))`；receipt不含命令输出、绝对路径、cache内容、source正文、环境值或secret。

trusted 验收测试只验证上述三条 pure seam、closed recipe/example静态边界与 mutation matrix；它不调用产品 builder、不伪造 npm install成功。真实 package install、typecheck与逐入口执行只由 `VAL-ITEM-01-003` 证明，验收测试 candidate validation与 aggregate validation二者都通过才可 focused-test-only。

### Tauri thin public-package composition 与唯一调用链

本 Action 证明“第三方桌面 App 只拿到发布包也能接入真实 Rust Host”，不是证明一个 Node mock 可以 import。唯一调用链为：

```text
Tauri App `src/main.ts`
→ `@prologue/sdk/host/tauri#createTauriHost()`（唯一 JS public export）
→ typed Tauri invoke bridge（ITEM-02 owner）
→ thin Rust library `configure(builder)`
→ `builder.plugin(prologue_host_tauri::init())`
→ current ITEM-02 15-command Host / Clock implementation with passed commands
→ bounded receipt or stable error
```

一个可供 ACT-ITEM-01-008 消费的 RC 必须是 **Tauri-capable cut**：EntrypointPlan 中 `@prologue/sdk/host/tauri` 恰为 `implemented`、`environments=["tauri"]`，ApiSurfaceReport 对该 specifier 恰有一个 public member且 symbol 是 `createTauriHost`，tarball 同时包含 `package/native/native-bundle.json` 与三个 exact crate root。基础 root-only RC 即使 21 个 target 都能解析，也不得进入本 Action。

`NativeBundleManifest/1` 只由 ACT-ITEM-01-006 在仓库外 staging生成。它从 current `done` `WO-ITEM-02-008` 的 source revision、passed commands 与 output digests 投影，文件exact set只取该Work Order outputs中以下production source：

- `crates/Cargo.toml`、`crates/Cargo.lock`；
- `crates/prologue-host-contract/Cargo.toml`、`crates/prologue-host-contract/src/**`；
- `crates/prologue-host-tauri/Cargo.toml`、`crates/prologue-host-tauri/build.rs`、`crates/prologue-host-tauri/permissions/default.toml`、`crates/prologue-host-tauri/src/**`；
- `crates/prologue-storage/Cargo.toml`、`crates/prologue-storage/src/**`。

测试、fixture、`target/`、generated permission schema、symlink、device、未列crate、绝对/逃逸path一律`TAURI_THIN_NATIVE_BUNDLE_INVALID`；唯一允许lock是exact `crates/Cargo.lock`。源path去掉`crates/`并映射到`native/`；映射后的`(path,digest)`按UTF-8 code-unit排序且不得重复。`native/Cargo.toml` members必须exact指向三root，`native/Cargo.lock`必须current且无git/absolute path；plugin package/lib/name与permission files必须符合CTR-ITEM-02-002。`nativeCrateTreeDigest = SHA256(UTF8("prologue-native-crate-tree-v1\0" + canonical JSON files))`；`manifestDigest = SHA256(UTF8("prologue-native-bundle-manifest-v1\0" + canonical JSON without manifestDigest))`。tarball中的manifest bytes、workspace/lock、三棵production tree与current output digests必须逐项相等；BuildManifest tarballDigest与实际tarball重算值再相等。ACT-ITEM-01-006只复制current validated bytes，不取得ITEM-02 source owner，也不得从目录glob猜新增文件；ITEM-02 source set变化必须先重签该RC cut并重跑命令。

`TauriThinSpec/1`是closed canonical object，`exampleFiles`按code-unit exact等于六项：`package.json`、`src-tauri/Cargo.lock`、`src-tauri/Cargo.toml`、`src-tauri/capabilities/default.json`、`src-tauri/src/lib.rs`、`src/main.ts`；`nativeWorkspaceManifest/Lock`、`nativeCrateRoots`、`nativeDependencyPath`与三个predecessor ID必须等于类型中常量。除`specDigest`外对象以`SHA256(UTF8("prologue-tauri-thin-spec-v1\0" + canonical JSON))`重算。extra/missing/duplicate key、非canonical UTF-8/LF、超过1 MiB单文件、NUL/backslash/absolute/escape path均`TAURI_THIN_SPEC_INVALID`。

示例内容是 closed boundary：

1. `package.json` 恰含 `name="prologue-tauri-thin-shell"`、`version="0.0.0"`、`private=true`、`type="module"` 与 dependencies；dependencies 恰为 `"@prologue/sdk":"file:./vendor/prologue-sdk.tgz"`、`"@tauri-apps/api":"2.11.1"`。script、dev/optional/peer dependency、workspace/link/git/url/tag/range或其他 file/path均 `TAURI_THIN_DEPENDENCY_INVALID`。
2. `src/main.ts` 只能从 `@prologue/sdk/host/tauri` 静态 value-import `createTauriHost` 并构造 Host；不得 import `@tauri-apps/api` raw invoke、deep `dist/src`、repository source、`@adeptify/*`，也不得包含 generic command/path/secret读取。JS runtime在 Node harness 中固定 `not_applicable`，但 declaration resolution/typecheck必须通过。
3. `src-tauri/Cargo.toml` package/lib字段必须是`prologue-tauri-thin-shell/0.0.0/edition=2024/publish=false/crate-type=["rlib"]`。dependencies exact为`tauri={version="=2.11.5",default-features=false}`和`prologue-host-tauri={package="tauri-plugin-prologue-host",path="../node_modules/@prologue/sdk/native/prologue-host-tauri"}`；这是唯一允许的path dependency。workspace、git、registry替代、feature扩大、build/dev dependency或第二Host crate均`TAURI_THIN_DEPENDENCY_INVALID`。
4. `src-tauri/capabilities/default.json`是closed JSON，exact `identifier="prologue-thin-main"`、`windows=["main"]`、`permissions=["prologue-host:default"]`，不含remote URLs/platforms/webviews或core/fs/shell/network permission。missing/extra/duplicate/wildcard/individual command permission都`TAURI_THIN_DEPENDENCY_INVALID`；示例证明consumer显式最小授权，不由plugin或SDK静默开启。
5. `src-tauri/src/lib.rs`只暴露`configure<R: tauri::Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R>`并返回`builder.plugin(prologue_host_tauri::init())`；不得复制command handler、wire codec、storage/keychain state、raw invoke或产品UI。
6. `src-tauri/Cargo.lock`必须由frozen Rust/Cargo对上述exact Cargo.toml在外部空scratch执行`cargo generate-lockfile --offline`生成，然后作为示例持久输出；lock只允许registry checksum与上述path packages，不含git、workspace替代、绝对路径或未消费package。真实validation复制六文件到新scratch、安装accepted tarball后先验证installed `native/Cargo.toml`/lock/plugin permission，再运行`cargo metadata --locked --offline --format-version 1`和`cargo check --locked --offline`。不得修改lock让错误依赖通过。

`deriveTauriThinConformancePlan` 按下列顺序同步 fail-closed，任何失败不创建 scratch：

1. 重算 spec、五个 example bytes、EntrypointPlan、ApiSurfaceReport、BuildManifest与真实 tarball digest；packageVersion、entrypointPlanDigest、apiReportDigest、tarballDigest五向 identity不等返回 `TAURI_THIN_PACKAGE_IDENTITY_MISMATCH`。
2. 证明 host row 为 `implemented/[tauri]`，且 API report `memberCount=1`、members exact只有 `createTauriHost`；空 module、namespace import成功、额外 raw helper或 `unavailable` 均 `TAURI_THIN_HOST_SURFACE_INVALID`。
3. 按上文从 current `WO-ITEM-02-008` output projection 独立重算 native files/tree/manifest，并与 tarball manifest 逐 byte/digest 相等；任一旧 revision、漏/多/替换 file 或 path drift 返回 `TAURI_THIN_NATIVE_BUNDLE_INVALID`。
4. `WO-ITEM-02-008` 与 `WO-ITEM-02-012` 必须分别处于 current exact revision、Work Order `done`，且各自必跑命令均在同一 source revision 为 `passed`；后者必须直接绑定同一 008 check digest。fixture、Mock、shape test、focused-test-only、未运行/失败命令或旧 revision 均返回保留的稳定错误码 `TAURI_THIN_SECURITY_EVIDENCE_INVALID`。
5. 验证六文件closed内容、`prologue-host:default`唯一permission与Cargo.lock identity，按relative path+file digest生成`exampleFileSetDigest`；`cargoLockDigest`单列。plan字段按名字code-unit canonicalize，`planDigest = SHA256(UTF8("prologue-tauri-thin-plan-v1\0" + canonical JSON without planDigest))`。三个pure seam同步、无I/O、deep-copy/deep-freeze、不保留caller alias。

CLI 只在 plan 成功后创建 OS `mkdtemp` 外部空 root，将 current tarball 复制到 `vendor/prologue-sdk.tgz`，以与 clean consumer 相同的 fixed pnpm offline 命令安装，校验 installed package/name/version/export/native manifest，再做 JS declaration typecheck 与 locked/offline Cargo metadata/check。`TAURI_THIN_BUILD_UNAVAILABLE` 只用于 frozen macOS/Rust/Node/pnpm/Cargo 工具不存在；编译/解析/lock 失败为 `TAURI_THIN_BUILD_FAILED`，超时/取消分别为专用 code；任何一种都不得输出 passed receipt 或 real Host claim。

`createTauriThinReceipt` 只接受 plan 与四项实际结果全 passed。`securityBoundary="real_tauri_host"` 绑定两个 current ITEM-02 check digest，不是本例重演 Keychain/sandbox/crash 测试。`scratchRef` 只允许 `harness://scratch/<lowercase sha256 hex>`，cleanup 必须 completed；失败分别 `TAURI_THIN_RECEIPT_INVALID` / `TAURI_THIN_CLEANUP_FAILED`。`digest = SHA256(UTF8("prologue-tauri-thin-receipt-v1\0" + canonical JSON without digest))`，receipt 不含绝对路径、命令 stdout/stderr、source 正文、环境值、cache 或 secret。

trusted 验收测试只验证三个 pure seam、六文件/ACL 静态边界、candidate/WO/fixture binding 与 mutation matrix；不运行 Cargo、不调用产品 builder、不读取真实 secret，也不把 synthetic object 当真实 Host security。`VAL-ITEM-01-004` 的 real external install/typecheck/Cargo 结果、`VAL-ITEM-01-015` 的验收测试结果，以及 current `WO-ITEM-02-008/012` 的 done 状态与 passed 必跑命令必须全部存在；任一项不能互相替代。

## 状态与版本不变量

- RC staging 状态只有 `building → verified → publish_authorized → published`，以及 `failed | quarantined`；`failed/quarantined` 不可直接进入 `published`。
- Current successful root-only staging exact 8-file set为`VERIFIED`、tarball、SBOM、BuildManifest、CleanConsumerRecipe、canonical EntrypointPlan、canonical ApiSurfaceReport与`RcCandidateLocator/1`。Marker schema2以byte refs绑定后七项，locator以fixed basenames/byte refs另绑定六份consumer资源；它们不得含external root/buildId/absolute path。Old marker schema1/5-file layout稳定non-eligible且不就地升级。
- `BuildInput` 是 `CTR-ITEM-01-004` 的唯一 build-time provenance input。ACT-ITEM-01-006直接读取current `.npmrc`、`package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`、`rust-toolchain.toml`、`tsconfig.base.json` 与 `packages/sdk/test/fixtures/item-01/export-manifest.v2.json`，按current `bootstrap-anchor-v6` frozen语义验证并以canonical JSON连续构造两次得到相同`toolchainDigest`、`sourceInputDigests`与`buildInputDigest`；v6 lock anchor固定raw digest `sha256:96d437a13f3705e789e5260ffe6e2bfc2ea619806bcda4d8f46bc8d92fead67b`、lockfile/settings、root五项devDependencies、SDK exact `@tauri-apps/api@2.11.1` dependency及相应package/snapshot identity。`packageName`固定`@prologue/sdk`，`packageVersion`来自current `packages/sdk/package.json`而非private root package。success前同序重读bytes/identity。产品digest进入SBOM/manifest链，但历史raw expected digest、ordinary source/test SHA、normalized-self pin或全树snapshot不作为ACT-006 execution receipt；bootstrap verifier自己的fixed raw/self anchors仍是admission guard，任何改变必须版本化re-anchor，不能从current bytes自动签expected。`toolchain`中pnpm、TypeScript、Rust和Tauri版本是current anchors固定的配置identity，不是已执行二进制证明；builder只要求当前`process.versions.node`匹配、直接加载installed TypeScript 5.9.3，并只允许read-only Git HEAD child process。缺项、越界/symlink/special path、未排序path、未锁定语义、final drift或当前Node/compiler不匹配都返回`BUILD_INPUT_INVALID`，不写VERIFIED staging。
- `BuildManifest` schema 2 必须把同一 candidate 的 `entrypointPlanDigest`、`declarationGraphDigest`、`apiReportDigest`、`integrityReportDigest`、`tarballDigest` 与 `sbomRef` 全部固定；SBOM 和 VERIFIED marker 必须反向引用同一组 digest。任一字段缺失、来自另一 build、只重算 marker 不重算 artifact、或 plan/report 声称 implemented 而 tarball 对应 JS/declaration 为空，均为 `PROVENANCE_INCOMPLETE` 或 `STAGING_INCOMPLETE`，不得进入 `verified`。
- BuildManifest 保持 package-level schema 2；Tauri-capable cut 的 crate-level provenance由 tarball内 `NativeBundleManifest/1`、SBOM rows与tarballDigest三向绑定。host/tauri row为`unavailable`时tarball不得含`package/native/**`；row为`implemented`时必须含manifest与三crate exact tree。该条件是ACT-ITEM-01-006 build gate，不允许等到thin consumer才补文件。
- RC exports 固定为上述 21 个 specifier；新增的 `plugin/hooks/permissions/ui-control` 必须通过各自 owner 的 API/Mock/clean consumer gate。新 subpath 是 minor/additive，删除、重命名或改变现有 environment support 是 major/breaking。
- Preset expansion 必须 canonical-sort 后 hash；同一 request/Host manifest 产生 byte-stable plan/truth。`unavailable` 不能投影为 `ready`，TestKit capability 不能冒充 Tauri security；Host swap 只允许 adapter/composition 变化，App-owned Contract/Function/Tool/domain files digest 必须不变。
- five-domains integration root 只编排各领域 public facade；Character/Memory/Skill/Tool/Artifact/MCP 的 repository/handler/schema owner 仍分别归 ITEM-18～23，integration 不能 deep import 或代写。
- Capability coverage gate 只读三份 requirements section snapshot、reviewed coverage spec、frozen Core Profile、current Item/CTR/BEH/WO、implementation paths、当前 Git revision、必跑命令结果与 ACT-ITEM-01-015 产生的 `StrategyCoreGateInput`；不能修改这些输入或 roadmap。requirements 先 UTF-8 解码、CRLF→LF；section bytes 从 exact `### 6.3`/`6.5`/`6.10` heading 起到下一同级 `###` 前止并保留末尾 LF，`sourceDigest = SHA256(UTF8("prologue-capability-section-v1\0" + sectionBytes))`。reviewed table row 保留规范 Markdown 原行并去掉行尾空白、补单 LF，`sourceRowDigest = SHA256(UTF8("prologue-capability-source-row-v1\0" + rowLine))`；row-key 恰好使用 6.3 第一 cell、6.5 `GAP-*` ID、6.10 `A:`～`E:` subsection prefix + 第一 cell。`sectionSnapshots` 必须恰好覆盖三个 closed `sourceRef`，按 code-unit order 为 `#6.10,#6.3,#6.5`，rowKeys 合计恰好 70；每个 set 必须排序且不得重复。`StrategyCoreGateInput` 必须是 `runtime-1.0-core`、profile digest 与实际 profile bytes 一致、effective/unavailable slot 严格分区且 input digest 可重算，否则 `CAPABILITY_COVERAGE_INPUT_INVALID`。
- `GovernanceValidationResult` 直接记录 current Work Order ID、同一 `gitRevision`、exact argv 与 `passed|failed|not_run|not_required`。每个 required requirement 必须能从 current Item docs 唯一找到 owner、至少一个 CTR、一个 BEH、非 `incomplete` 的 WO、实现路径和至少一条 `passed` 必跑命令；不存在额外接受状态。失败、未运行、不同 Git revision、broad test/example 标签或仅有 Mock 但要求真实 Host 时不得通过。
- `CapabilityCoverageSpec` 是 schema 1 closed object，固定 `gateProfile=runtime-1.0-core`、`requirementsVersion=v1.10`、三个 exact section snapshots 与 reviewed rows。每行固定 `sourceRef/sourceRowKey/sourceRowDigest/exactRequirementIds/coreRequirementIds/coreDisposition` 六键；row 按 `(sourceRef,sourceRowKey)` code-unit 排序，ID 数组排序去重，`coreRequirementIds` 必须恰好等于 `exactRequirementIds ∩ frozen Core requirementIds`。交集非空时 disposition 只能是 `required`，有映射但交集为空时只能是 `not_in_core`，审定为产品/UI/SaaS 非目标且无功能 ID 时只能是 `excluded`。reviewed spec 只拥有 source-row→requirement/disposition；当前 Item/CTR/BEH/WO/code/tests 直接提供闭合事实，fixture 不复制它们。
- §6.3/§6.5/§6.10 任一 reviewed row-key、原文 digest 或 in-scope disposition 漂移时返回 `CAPABILITY_SCOPE_DRIFT`，要求先升级 `FX-ITEM-01-012` 并复审；gate 不自动推断新映射。每个 Core requirement 和 StrategyCoreGateInput 所指向的 effective slot minimum module都必须通过上述 direct checks；disabled/unavailable slot不计 pass且不能扩大 Core。报告按 requirement ID 稳定排序，只保留 stable refs、Git revision、argv、state/code；最多 500 rows，超过时 `truncated=true` 且 verdict 仍为 fail，不含 stdout正文、绝对路径或 secret。`reportDigest = SHA256(UTF8("prologue-capability-coverage-report-v1\0" + canonical JSON report without reportDigest))`，所有返回对象 deep-copy/deep-freeze且不与 caller alias。

### Full Capability Matrix exact contract

Full Matrix 的三类 truth owner 严格分离：requirements §5 唯一拥有 functional ID/priority；各 Item/CTR/BEH/WO/code/test 直接拥有自身完成事实；`FX-ITEM-01-014` 只拥有 consumer→两张检查 WO 的 reviewed identity mapping、Nexus feature identity set和冻结 disposition digest。fixture 不包含 current P0 list、current WO 状态或测试结果。

`FullCapabilityMatrixSpec/1` 的 consumer rows 按 consumerId code-unit order恰好为：

| consumerId | conformance WO | external check WO |
|---|---|---|
| `collision` | `WO-ITEM-30-010` | `WO-ITEM-30-017` |
| `elsewhere` | `WO-ITEM-30-009` | `WO-ITEM-30-016` |
| `flyleaf` | `WO-ITEM-30-008` | `WO-ITEM-30-015` |
| `pocket-museum` | `WO-ITEM-30-011` | `WO-ITEM-30-018` |

Nexus identity必须是 `nexusDispositionDigest=sha256:684b0e763e34c66a633377585465f6e0e917e7a485a4650f822e89c0002ba9f3`、`nexusDispositionWorkOrderId=WO-ITEM-30-003` 与从 raw YAML `^- featureId: (NX-[A-Z0-9]+-[0-9]{3})$` 提取后 code-unit排序的 248 个 unique ID exact set。任一 YAML bytes/digest/ID set变化都要求设计审查方升级 fixture与 Contract，不允许 verifier自行改 spec。

1. `deriveCurrentP0Requirements` 先将 requirements UTF-8/CRLF规范化，截取 exact `## 5.` 到 `## 6.` 前的 Markdown section；只读取首 cell 匹配 frozen functional ID grammar的行，清除 cell中的 `**`/backtick，并从任一 priority cell识别 `P0|P1|P2`（允许 `P0（…）` 与 `P2 后置` 注释）。必须机械得到 303 unique functional rows及 `{P0:208,P1:84,P2:11}`；P0 IDs code-unit排序，`requirementIdsDigest=SHA256(UTF8(ids.join("\n")+"\n"))`。少/多/重复/无 priority/不是 v1.10 都是 `FULL_MATRIX_INPUT_INVALID`。Core Profile、旧 fixture或 caller传入 ID list从不参与派生。
2. 每个 208 P0 requirement 直接读取 current owner Item 的 Contract/Behavior/WO、implementation path 与同一 Git revision 的必跑命令结果。缺 owner/CTR/BEH/非 incomplete WO/实现/通过命令分别返回对应 `CAPABILITY_*` code；全局 pass不依赖 Core report pass，Core只作为 predecessor，不是 P0 allowlist。
3. `consumerSourceLockBytes` 必须是 schema 1 closed JSON；consumerId exact set恰好四个，revision为40 hex，productionImports/targetContracts/targetBehaviors非空、unique且 canonical。每个 spec row的两张 current WO projection中，`contractIds` 是该 WO consumes∪produces unique code-unit集合，`behaviorIds`是 behaviors exact set；两张 WO union必须分别等于 lock row targetContracts/targetBehaviors，且对应 direct checks 为 `passed`。coverage不等返回 `CONSUMER_CUTOVER_COVERAGE_MISMATCH`，任一检查失败或未运行返回 `CONSUMER_CUTOVER_CHECK_FAILED`。本 pure seam不读 consumer HEAD；WO validation另以 `audit-consumer-source-lock.rb` 对 exact clean revision/import执行 fail-closed审计。
4. `nexusDispositionBytes` raw digest必须等于 spec digest，regex投影ID exact等于spec 248 IDs。`WO-ITEM-30-003` projection与 Nexus audit commands 必须 current 且 `passed`；ID/digest错误返回 `NEXUS_DISPOSITION_SET_MISMATCH`，命令未通过返回 `NEXUS_DISPOSITION_CHECK_FAILED`。所有 P0 Nexus target implementation由208 P0 requirement rows证明；P1/P2/OUT只在本 Gate证明其 reviewed disposition/source identity，不被错误提升为M9 implementation requirement。
5. Report恰好460 rows，固定 category order `requirement → consumer → nexus`，category内按rowKey code-unit排序。requirement 208 rows各聚合 owner/CTR/BEH/WO/code/test；consumer 4 rows各绑定 lock revision、target set digests、两张 WO 与 audit commands；Nexus 248 rows各绑定同一 current disposition digest/WO/checks。少/多/重复或超过460返回 `FULL_MATRIX_REPORT_BOUNDS_EXCEEDED`且不得截出假 pass。`counts.total=460`、passed+failed=460；verdict仅在failed=0时pass。
6. `targetContractIdsDigest`、`targetBehaviorIdsDigest` 分别是 `SHA256(UTF8(codeUnitSortedIds.join("\n")+"\n"))`。`reportDigest=SHA256(UTF8("prologue-full-capability-matrix-report-v1\0" + canonical JSON report without reportDigest))`；canonical object key/code-unit ordering固定，禁止locale、time、absolute path、filesystem discovery order、body或secret。返回值全部deep-copy/deep-freeze且不保留caller alias。
7. CLI只做固定相对路径读取、raw digest、八张consumer WO和一张Nexus WO的closed projection、调用三个pure seams并把结果写到 stdout/CI log；不得自行实现第二套判定、扫描mutable consumer HEAD、修改任何truth或publish。
- Strategy slot exact set 固定为 agent-loop-driver/tool-scheduler/compaction/context-pack-assembler/model-resolution/taskboard-plan-ingestion/background-scheduler/refinement/ui-control。Effect/Policy/Host/Operation-Attempt/Pending/单写 owner/frozen resolution/system-tooling 不能注册为 slot；尝试时以 `STRATEGY_HARD_BOUNDARY_FORBIDDEN` 零装配失败。
- `StrategyResolutionReceipt` 在 Runtime/Run 开始时冻结 exact strategy ref/version/fingerprint 和 fallback 声明。custom strategy 失败只能按冻结声明 fallback；未声明或 fallback 不可用时稳定 unavailable，不解析同名最新。
- API surface report 的唯一 current-candidate producer 是 ITEM-01 的 `buildCurrentApiSurface`：它不接受caller scratch path，每次自行创建互异、never-reused、OS tmpdir直属的`prologue-api-*`与`prologue-entrypoints-*`两根，只把后者原样传给 current WO-002 emitter；它读取 current WO-002 raw package/manifest/source binding、取得 exact overlay，再以 TypeScript `5.9.3` closed CompilerHost 先 `emitDeclarationOnly`、后从 emitted `.d.ts` graph 建 checker。普通settle先删除emitter根、再删除API根并证明两者absent；cleanup不明覆盖任何结果，crash restart只新建pair、不扫描或复用旧prefix。不得接受 caller declaration root、扫描 source barrel、绕过 current emitter path validation或重建第二份 21-entry truth。报告必须恰好列出 planner 返回的 21 个 code-unit ordered specifier，并覆盖 package/compiler/plan/declaration-graph identity、完整 declaration file rows、每个 `state/importPath/typesPath/declarationDigest/memberCount` 与每个 public symbol 的 transitive canonical signature。`implemented` 必须有非空 generated source、非空 declaration 与 `memberCount>0`；`unavailable` 只能来自 plan 且 `memberCount=0`。缺/多/重复、receipt/source/plan digest 不一致、orphan declaration、compiler diagnostic、empty implemented、extra member 或 report/preimage不匹配均 fail closed。tracked `.api.md` 只含一个可严格反解析的 canonical schema-2 JSON block，是 review baseline 而非设计真相；verify/compare 不写 baseline。比较以 `(specifier,symbol)` 为 member identity：新增 member 与 `unavailable→implemented` 为 additive；member removal/kind/signature change、target change、`implemented→unavailable` 为 breaking；仅 plan/declaration digest变化但 public rows与signature不变不产生API change。patch additive=`review_required`，minor additive=`compatible`，非 major breaking=`BREAKING_CHANGE_UNDECLARED`，major breaking=`breaking`。
- `CleanConsumerReceipt` 必须把同一 candidate 的 BuildManifest schema 2、ApiSurfaceReport schema 2、entrypoint plan 与 tarball digest 做四向 identity check，并恰好列出 21 个 specifier。所有 target 都做 package resolution 与 declaration typecheck；runtime execution exact set 只能是 `plannedState=implemented` 且当前 harness environment 可执行的交集。`unavailable` 即使空模块成功 import，也只能记录 `execution=not_applicable`、`capabilityEvidence=unavailable`；Tauri-only runtime 只能由 ACT-ITEM-01-008 的 Tauri harness 证明。缺/多/重复 entry、state/digest 不一致、执行 unavailable、跳过 implemented Node entry 或把 resolution 当 capability 均 fail-closed，不生成 passed receipt。
- Package integrity policy 是 schema `1` 的 closed JSON：根字段只能是 `schemaVersion` 与 `allowedDependencies`，依赖名必须规范且版本必须 exact SemVer；缺失、额外字段、range/tag/path/git/url/workspace/link spec 或 policy 中不存在的 runtime/dev/optional/peer dependency 均 fail-closed。tar reader 只接受 `package/` 根、regular file/directory 和 npm 本地 PAX 的 closed subset；symlink/hardlink/device/FIFO/global PAX/GNU extension、重复 entry、越界/绝对/反斜线/NUL path、checksum/size/termination 错误、超过 64 MiB 解压或 10,000 entries 均为 `SCANNER_UNAVAILABLE`。Vendor registration 只接受 `docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md` 中规范 ledger path cell 的 exact relative path，不得把任意 Markdown code span 当注册。
- BuildManifest 不含时间戳、绝对路径或非确定随机值。签名/外部 registry receipt 可作为 manifest 之外的发布 evidence。
- Mock 与 Runtime 共享 public type/error/state fixture，但 Host-only encryption、keychain、sandbox、network 和 crash durability 必须标为 `unsupported`，不能由 memory fake 宣称。

### CTR-ITEM-01-042 — R-F production ownership 与 mutation authority projection

`WO-ITEM-01-028` 是 `CTR-ITEM-01-039` revision 3 之前的唯一 Contract correction。R-F topology必须以`process.execPath`在repo cwd执行exact `node scripts/generate-entrypoints.mjs --verify-only --json`，bounded closed-parse canonical `EntrypointPlan/1`；不得import planner后重写四条source binding、复制21-entry table或按`@prologue/sdk/*`字符串/dist target猜source。Unknown/deep specifier、unavailable entry、无sourceRef与sourceRef越出`packages/sdk/src`均fail closed。

Current owner truth只在`docs/product/architecture.md` §3.2 fenced canonical JSON `RFProductionOwnership/1`。Gate直接解析它，不存在`FX-ITEM-01-033`或其他current owner fixture：

- 每个non-testing production source file必须是plan的implemented root source，或命中exact one production/platform row与exact one layout。Production/platform root union唯一且互不重叠；全部owner命中roadmap Item Registry exact one row，mutation `ownerRoot/ownerItem`与root row一致。`requirement-owned` ID在requirements §5必须唯一，并出现在roadmap同一owner Item row；未来`production-consumer`必须有current foreign incoming edge。Platform只允许`architecture-hard-boundary`；`testing-only`特殊token只允许global testing row，另只排除declared root直属`testing/**`；unknown root直属或更深同名目录不豁免。SDK production树内`.generated/coverage/dist/node_modules/target`必须被architecture、topology与mutation scanner枚举，不受通用工具目录skip影响。
- durable mutation discovery不读取family rows决定候选集。它从canonical八extension枚举全部non-testing production source作为Program `rootNames`，只复用TypeScript config parser解析`tsconfig.typecheck.json`及其`extends`后的compiler options而忽略include/files/rootNames；Program/source scanner exact set不等、config/options/global/syntactic diagnostic、orphan source遗漏或candidate dependency/symbol/declaration无法唯一解析均fail closed。与owner/sink解析无关的既有semantic diagnostic不改变ownership verdict，strict typecheck仍由独立命令判定。它从accepted platform declarations固定发现`AtomicStorePort.commit`、`JournalStorePort.append`、`SchemaMigrationHostPort.apply`、`SecureContentHostPort.beginStage/publish/write/destroy`、`ResourceContentAuthorityPort.destroyContentAuthority/destroyOrphanAuthority`、`ResourceReferenceTxnPort.commitDispatchedWithUse/closeAttemptUses/preparePublishedPurge`；另从全部production declaration收集名称以`Port|Repository|Store|Ledger|Queue|Writer|Authority|Guard`加optional `V<positive integer>`结尾且method命中WO冻结closed semantic verb set的callable。Candidate discovery先登记direct own member，再由checker枚举每个named interface/class/type alias的callable property：能唯一锚回已登记property/signature的Readonly/Pick/intersection/inherited wrapper复用canonical sink，否则以当前named declaration登记candidate。禁止结构相似猜测。
- source-derived edge key为`sourceRef#enclosingTopLevelDeclaration#sinkSymbol#mode`，mode exact `call|call-bound|apply-bound|capture|delegate|implementation`。Call/capture/delegate/implementation共用mutation-shaped unique resolver，任何mode遇到candidate dependency/symbol/declaration零解析或多义都fail closed。Gate先用sink declaration source首层root的exact projection row派生`canonicalSinkOwnerItem`；缺失/多义即失败。调用及不逃逸capture按source semantic family匹配owner-root `writerBoundaries`；`typeof`/equality shape observation不算capture。Local body进入contextual/declared Port slot，或structural class instance被赋给/返回到该slot，才是implementation；先筛`family.ownerItem=canonicalSinkOwnerItem`，再匹配owner writer或独立`adapterImplementationBoundaries`，后者只实现、不可调用同一sink。Whole port/callable跨production root传参时发delegate；此外，任何production source把captured callable/whole Port放入module-exported binding、exported object property、exported return或其他outward assignment slot，也必须发delegate，不以platform/composition或已存在foreign consumer为前提。Helper call只沿可证明identity return lineage传播，pure inspector不发edge，同root helper移动不发edge。Delegate先筛canonical sink owner，再只匹配`delegationBoundaries`；writer/adapter authority不能放行该edge。每个row至少有一条current writer或adapter implementation edge；missing/extra/duplicate family、foreign/authorized-path shadow writer、cross-root/exported whole-port delegate、nonliteral computed mutation access均失败。Item04 composition中的Atomic delegate只归ITEM-02 physical family，Session binding delegate只归ITEM-04；其他正例包含schema wiring、Tauri ResultResource adapter、Storage Atomic/Journal/Resource primitive、Host Item04 session bridge及Model raw/Pick admin Port。`purgeGuardDigest`、pure inspector、Map/Set/TypedArray方法不进入候选。
- Admin六kind只从`CTR-ITEM-06-009` current graph展开，architecture以`delegationRef`引用而不复制。ITEM-02为AtomicStore、Journal、SecureContent、ResourceContent authority与ResourceReference transaction保留独立physical family；它们不取得上层semantic resource owner。共享sink的每条source edge仍exact-one。新增platform primitive必须先改architecture/ITEM-02 Contract和independent discovery seed，不能只补family row自证。

- **Surface：** build/test-only architecture/write-owner gate；不进入package/API Report。
- **输入 / 输出：** canonical CLI plan、architecture §3.2、requirements、roadmap、从全量non-testing production source构造的TypeScript Program、`FX-ITEM-06-006` → deep-frozen code-unit ordered findings或success summary；纯读且重复运行一致。
- **稳定错误：** `RF_GATE_POLICY_INVALID`、`RF_GATE_OWNER_UNKNOWN`、`RF_GATE_ABSTRACTION_UNREACHABLE`、`RF_GATE_MUTATION_OWNER_INVALID`，以及原accepted planner/architecture/write-owner codes；均非产品错误码。
- **Mock / 消费方：** raw entrypoint与不进入import graph的synthetic orphan source mutants；必须含unregistered direct Atomic commit、不import旧writer的foreign shadow repository、cross-root whole-port delegate、Session/Tauri authorized path内的shadow Atomic implementation、wrapped inline alias、structural class、unresolved capture/export、identity wrapper、pure inspector与exported assignment，以及Item04 Atomic-vs-Session delegate、schema wiring、Storage/Tauri/Host bridge/Model wrapped Port正例。真实消费者为`WO-ITEM-01-025` revision 3与CI governance。
- **版本：** `RFProductionOwnership/1`。root/layout/disposition/testing exclusion/sink/family-owner/self-package resolution变化均需architecture与owner Contract review。

### CTR-ITEM-01-040 — M2 installed Runtime activation

M2 只在 `WO-ITEM-10-011`、`WO-ITEM-03-029`、`WO-ITEM-04-031`、`WO-ITEM-05-021`、`WO-ITEM-27-013` 的 owner sources 全部 accepted 后，由 ITEM-01 唯一 integration writer 把 `model/session/function/app-data` 四模块标为 implemented并绑定 facade。public caller不能注入 registry、adapter、fingerprint、facade、authority ref或feature Port。composition persist/lineage 只从 `agent/core/index.ts` named-import（ITEM-10-consented 七个 persist re-export + `createEffectCurrentLineagePortV1`），禁止 `composition → agent/core/application`。；root self-package与四个subpath必须映射accepted public source。Runtime全部attach成功后才原子发布四facade；失败逆序detach且不暴露partial Runtime。clean tarball consumer必须离线安装、零deep import/workspace link，并在另一进程用exact refs恢复。

**Model authority唯一production orchestration：** `packages/sdk/src/composition/m2-runtime.ts#createM2ModelNetworkAuthorityPreparationPortV1`实现CTR-ITEM-03-092 revision 14的Model-owned `prepare/inspectBinding/recoverPrepared/complete` Port。factory root exact=`schemaVersion,runtimeIdentity,verifiedHostIdentity,policyReceipts,sandbox,effects,dispatchFences,dispatchAuthority,effectLineage,context`；nested exact为PolicyReceipt=`issue,inspect,revoke`、HostSandbox=`capabilities,apply,assert,revoke`、Effect lifecycle=`store,runtimeOwner`、DispatchFence=`issue,inspect,revoke`、029 durable authority=`bindPrepared,inspectBinding,inspect`、10-011 Effect lineage=`inspectCurrent`；context不变。`dispatchAuthority`与`effectLineage`必须分别由trusted root内部固定调用029/10-011 accepted factories构造，不接受public/options/registry/callback/Mock注入。authority `inspectBinding`只委托029 durable adapter `inspectBinding`，后者内部运输existing `model_network_inspect_v1`的M2 operation；legacy ModelNetwork Host preparation inspect不能替代。01可把Store/OwnerScope交accepted Effect lifecycle/factory，但不能import Effect codec/decoder或直读row。durable binding/四态/digest唯一归029 Host/SQLite owner，current Effect lineage唯一归10-011 Effect owner；prepared/normal/restart recovery先调用captured authority `inspectBinding`取得stored digest/original facts，再调用10-011；new Runtime只调用inspection methods。

Port `prepare`只接CTR-ITEM-03-092 exact current Attempt + canonical target/request/dispatch facts。顺序为target fingerprint → Effect prepared → PolicyReceipt。deny/ask只以accepted prepared-terminal owner提交denied且不等M3。allow先完成Sandbox capabilities/apply/assert与planned Fence；随后`dispatchAuthority.bindPrepared`把Model-derived stable binding、prepared Attempt和Sandbox/Policy/revision-1 original Effect/Fence refs/fingerprint提交029 durable `bound@1`。只有bound确认后才authorize-by-policy→begin-dispatch，owner successor exact ref逐步传递，最后network prepare assert same bound。authority ready同时返回stable binding/digest、original prepared ref与owner-returned current dispatching ref。

HostSandbox assert实际只验lease/root/mode/capability，不接Policy/Effect/Fence。cross-owner relation由JS producer逐字验证，Host execute仍在network touch前live-check。Port `complete.currentAttempt`允许`dispatched|unknown|cancelled`；Host lookup只用stable authority binding，Effect owner mutation只用10-011 projection或normal successor result给出的current exact ref。prepared restart只重建stable ref，先调用captured authority `inspectBinding`取得stored digest/original Effect，再`effectLineage.inspectCurrent`并`recoverPrepared`；legacy ModelNetwork preparation inspect不得代替。命中后以CTR-092固定fingerprint/key调用accepted Session cancel，owner receipt确认current cancelled pair后才complete，prepare/network/mark/execute=`0`。Host execute仍携current exact `effectRef`做Fence/Effect live-check，并新增stable binding ref/digest做row lookup；两类字段由Host closed validate，不互相替代。唯一私有citation算法不变，Host dispatch ref不能冒充Effect receipt/current lineage。

stage闭集=`effect-prepare|policy-issue|policy-revoke|effect-deny|effect-ask|sandbox-apply|sandbox-revoke|fence-issue|fence-revoke|effect-authorize|effect-begin-dispatch|effect-prepared-cancel|effect-settle-success|effect-settle-failure|effect-reconciliation|effect-reconcile-success|effect-reconcile-failure`。known Host outcome settle，unknown require-reconciliation，later-known reconcile-settle；每步same-key+exact expected ref。prepared失败才Fence→Sandbox→Policy revoke再cancel；authorized后retain/resume。settled后必须Fence→Sandbox→Policy known revoke才返回settled；cleanup loss保留terminal Effect并由same complete恢复。reconciliation-required期间不revoke，later-known settle后再revoke。Effect lifecycle未durable闭合前不得Model terminal。

**trusted construction + opaque binding：** 唯一路径为`m2-runtime.ts#createM2ModelRuntimeAttachmentV1`。public caller不能注入Port、identity或binding；root在一次validated ready Host attachment的同一个同步局部scope内得到identity与feature Ports，立即创建029 authority、10-011 Effect lineage Port与Model opaque binding，raw inputs不进registry/options/cache/persistence。这是by-construction provenance seam。Model factory只closed-copy identity、逐项capture Host `prepare/execute/inspect/cancel`、authority `prepare/inspectBinding/recoverPrepared/complete`及lineage `inspectCurrent` original receivers、创建private WeakSet member；WeakSet不证明结构identity与Port的Host provenance。plain copy/structured clone/type cast不是member；post-factory替换raw dependency不影响capture。不得向`PrologueHost`增加Model/authority/sandbox/fence字段。

binding process-local且与Model attachment同寿命。attach失败、Host quarantine、Runtime stopping或detach时先关public Runtime gate，再`invalidateM2AcceptedModelRuntimeBindingV1`，然后cleanup；失效不可逆。gate关闭后new public call只由01在进Model前返`RUNTIME_NOT_READY`；已进Model的source creation/new start/in-flight观察到invalidated binding时统一`RECONCILIATION_REQUIRED`并停止后续authority/Host call。restart/re-handshake产生new Runtime/new binding；旧binding不序列化、不durable恢复、不reactivate。terminal `receiptDigest`只消费CTR-ITEM-03-092 Model唯一算法；composition不重算第二tag，也不把它当Host authority。

**Session Host capability truth唯一production producer：** `m2-runtime.ts#createM2SessionHostCapabilityTruthProducerV1({truth})`只消费本次validated ready handshake投影出的safe `{schemaVersion:1,manifestDigest,negotiatedDigest,capabilities:[{id,major:1,minor}]}`。factory与nested DTO均closed copy；digest、id grammar/byte bound、strict code-unit排序唯一与minor range逐项验证；command IDs、Host identity/platform/attestation/raw receipt/object exact absent。`inspect({signal?})`pre-abort=`RECOVERY_STATUS_CANCELLED`且read=0，否则每次fresh deep-frozen copy。producer只在同一ready attachment lifetime内可达；attach失败/quarantine/stopping/detach先关Runtime gate，后续Session recovery=`RUNTIME_NOT_READY`且inspect=0；restart/re-handshake创建new producer，旧值不可更新/序列化/reactivate。Session observation/window/truth digest和classification仍只调用CTR-ITEM-04-127 owner builders，composition不复制算法。

**Mock / 验收：** Mock只运行相同schema/order/error conformance，不证明Host/Effect durability。`m2-runtime-composition.test.ts`必须literal覆盖authority `prepare/inspectBinding/recoverPrepared/complete`、durable adapter `bindPrepared/inspectBinding/inspect`与lineage `inspectCurrent` exact keys/capture、authority inspect→lineage inspect→recover/complete顺序、stable bootstrap stored digest/current ref分离、durable bound、normal successor ref传递、restart owner lineage projection、prepared bound→Session cancel→complete、fixed Host inspect→Effect settle/reconciliation、new Runtime inspection-only与crash calls=`0|1`；并证明legacy Host preparation inspect不承担authority lookup。Host row/21-key live-check证据只由03-029 Rust/SQLite/Tauri gates提供，Effect current-lineage证据只由10-011 gates提供；Session safe truth矩阵不变。01-026整体设计revision仍为`3`，Model段对齐CTR-ITEM-03-092 revision 14；改变任一producer path/dependencies/order、trusted binding/safe truth、失效时点、caller authority/truth或owner digest为breaking。

### CTR-ITEM-01-041 — M3 prepared-handle composition（01-027）

`WO-ITEM-01-027` 唯一拥有 `createM3RuntimeAttachmentV1` 与 thin public `runtime.agent|tool|policy`。在 01-026 同一 `createRuntime` 上构造 08-016/14-013/12-013。`start` 就是 08-016 leftover-pin。不是 ITEM-08 `AgentRuntimeFacade`。不 public 07-011 prepare。不占用 CTR-ITEM-01-027 / CTR-ITEM-01-040。不 fat 编排 identity、不 execute。Host command 增量=0。adapter 1:1 stub 与 capture 时点见 WO §3/§4。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.agent` own-keys 恰 `start`；`runtime.tool` 恰 `prepare`；`runtime.policy` 恰 `evaluate`（module=`permissions`）。sourceBinding：`agent-p0.ts` / `tool-p0.ts` / `permissions-p0.ts`。
- **输入 / 输出：** `createRuntime` 闭集 `{app,host,startup,composition?}`；返回类型 additive optional `agent/tool/policy`。`composition.preset:"local_agent"` 可达。`start` `{schemaVersion,bootstrap,toolCallHandle}` → `{status:"ok",handle}`（08-016 八键）或 `{status:"error",code}`。policy throw → `POLICY_INPUT_INVALID`。无 inspect。无 public 07-011 prepare。`projectModule(agent|tool|permissions)` 仅 requested+stub attach+M3 已构造时 `facadeBound:true`。stub `fingerprint` 与 registry `implementationFingerprint` 同为 `prologue-m2-module-source-v1\0`+module。
- **稳定错误：** `AGENT_INPUT_INVALID`、`AGENT_START_DENIED`、`AGENT_START_TIMEOUT`、`IDEMPOTENCY_CONFLICT`、`TOOL_INPUT_INVALID`、`POLICY_INPUT_INVALID`；factory `RUNTIME_OPTIONS_INVALID`；gate `RUNTIME_NOT_READY`。
- **Mock / 消费方：** focused `FX-ITEM-01-034`。in-tree `examples/minimal-agent` 只是 smoke。后继 24-016。
- **版本：** `1`。改 facade own-keys、实现 AgentRuntimeFacade、fat 编排 identity、升 execute/activate-turn、改 handle 键/digest、加 inspect、Host command 增量非 0、把 smoke 当 Host 证据为 breaking。后继 `CTR-ITEM-01-044` 唯一 additive supersede `runtime.agent` own-keys 为 `{prepare,start}`。

### CTR-ITEM-01-044 — Runtime Core public 07-011 prepare（01-029）

`WO-ITEM-01-029` 唯一在已验收 `createM3RuntimeAttachmentV1` 上构造 `createM3StartSourceV1`，并发布 additive public `runtime.agent.prepare`。`start` 仍是 08-016 leftover-pin。不是 ITEM-08 `AgentRuntimeFacade`。不 fat 编排 identity、不 execute、不 activate-turn。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040 / 041 / 042 / 043。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.agent` own-keys 恰 `prepare,start`；`runtime.tool` 恰 `prepare`；`runtime.policy` 恰 `evaluate`。`prepare` 委托 07-011。sourceBinding specifier 集不变。
- **输入 / 输出：** attachment 工厂闭集仍 `{schemaVersion,store,clock,runtime,sessionGet,operationsPrepare}`。`prepare` required 恰 `schemaVersion,startInput`，optional 恰 `signal` → `{status:"prepared",bootstrap}` 或 `{status:"rejected",error}`。legal-min `startInput` own-keys 恰 `schemaVersion,sessionRef,idempotencyKey,prompt`。bootstrap 八键与 CTR-ITEM-07-020 同一闭集。`start` 输入输出仍 CTR-041 leftover-pin。same StartInput key 的 production bootstrap `start` 在 01-029 曾为 `AGENT_INPUT_INVALID`；`CTR-ITEM-08-040` 唯一 supersede 为 ok。capabilityContextDigest 预像 `{schemaVersion,kind:"m3-start-capability-context",preset:"local_agent",owner}`，tag `prologue-m3-start-capability-context-v1`。
- **稳定错误：** prepare 透传 07-011 八码 `AGENT_INPUT_INVALID` / `SESSION_REF_STALE` / `CAPABILITY_UNAVAILABLE` / `REF_STALE` / `RESOLUTION_TIMEOUT` / `RESOLUTION_AMBIGUOUS` / `POLICY_ESCALATION_DENIED` / `IDEMPOTENCY_CONFLICT`。throw 映射 leftover-pin 07-011 `AgentResolutionError` 六键 `name,code,category,retryable,recovery,safeContext`（`createAgentResolutionError`；`safeContext.reasonCode==="invalid_shape"`、`safeContext.field==="/input"`）。本页 success 外、带 07-002 未装配模块或缺 freeze service 的 refs 唯一 fail-closed 码是 `CAPABILITY_UNAVAILABLE`（snapshots.inspect=0）；不把该路径标 `REF_STALE`。start 四码不变。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。
- **Mock / 消费方：** focused `FX-ITEM-01-035`。`FX-ITEM-01-034` start/policy/finite 回归。minimal-agent 只是 type-import smoke。Memory 不证明 Host。
- **版本：** `1`。改回 `{start}`-only、fat 编排 08-016 才诞生的 refs、升 execute/activate-turn、改 digest tag/preimage、加 inspect、Host command 增量非 0、把空 freeze / not-found inspect 写成 live Admin/Character 证据、手造第二 error 形状为 breaking。后继 `CTR-ITEM-08-040` 唯一 supersede same-key production bootstrap `start` 的 `AGENT_INPUT_INVALID` fail-closed。后继 `CTR-ITEM-01-045` 唯一 additive supersede：(1) `runtime.agent` own-keys 为 `{activate,prepare,start}` 并 public activate-turn；(2) 恰 4 键 `{schemaVersion,bootstrap,toolCallHandle,candidateRef}` 的 start 输入/输出与错误码（3 键与其它 extra-key 仍本条 leftover-pin）。

### CTR-ITEM-01-045 — Runtime Core public attached start and activate-turn（01-030）

`WO-ITEM-01-030` 唯一在已验收 `createM3RuntimeAttachmentV1` 上构造 `createM3AttachedAgentLoopSourceV1`，发布 additive public `runtime.agent.activate`，并以 4 键 `candidateRef` 分发 attached `start`。3 键 `start` 仍 08-016 leftover-pin。不是 ITEM-08 `AgentRuntimeFacade`。不 12 `issue`。不 continue。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040 / 041 / 042 / 043 / 044。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.agent` own-keys 恰 `activate,prepare,start`。composition 从 `agent/adapters/m3-attached-agent-loop-source.ts` 具名 import factory。composition 源码不得含 `activateAgentTurnV1`。
- **输入 / 输出：** attachment 工厂闭集不变。3 键 start leftover-pin CTR-ITEM-01-044。恰 4 键 start `{schemaVersion,bootstrap,toolCallHandle,candidateRef}` leftover-pin CTR-ITEM-08-041 八键 prepared handle。activate `{schemaVersion,handle,idempotencyKey}` leftover-pin CTR-ITEM-08-041 running `m3-agent-turn` 八键。`snapshots.get` 闭集 echo candidateRef：合法 ExactRef 当作 published；MISMATCH 不可达；UNPUBLISHED 仅 get throw；不是 12 issue 证据。
- **稳定错误：** 3 键与其它 extra-key start 四码不变。恰 4 键 start 透传 CTR-ITEM-08-041 八码。activate 透传 CTR-ITEM-08-041 六码。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。start/activate 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-036`。01-027/01-029 回归（own-keys 断言改为 `{activate,prepare,start}`；不占用 FX-034/035 case id）。Memory 不证明 Host。
- **版本：** `1`。改回 `{prepare,start}`、fat 编排 12 issue、升 execute、改 08-016/08-018 factory、Host command 增量非 0、composition 写入 `activateAgentTurnV1` 为 breaking。本条唯一 supersede CTR-ITEM-01-044：(1) own-keys `{prepare,start}`；(2)「不 activate-turn」；(3)「start 输入输出不变 / extra-key fail-closed / start 四码不变」仅针对恰 4 键闭集。3 键与其它 extra-key 仍 leftover-pin CTR-044。不占用 CTR-ITEM-01-041 编号。后继 `CTR-ITEM-01-046` 唯一 additive supersede：(1) `runtime.agent` own-keys 为 `{activate,continue,prepare,settle,start}`；(2)「不 continue」。start/activate 输入输出仍本条 leftover-pin。

### CTR-ITEM-01-046 — Runtime Core public attached settle and continue（01-031）

`WO-ITEM-01-031` 唯一在已验收 `createM3RuntimeAttachmentV1` 上构造 `createM3AttachedAgentSettleSourceV1` 与 `createM3AttachedAgentContinueSourceV1`，发布 additive public `runtime.agent.settle` / `runtime.agent.continue`。不是 ITEM-08 `AgentRuntimeFacade`。不 12 `issue`。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040 / 041 / 042 / 043 / 044 / 045。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.agent` own-keys 恰 `activate,continue,prepare,settle,start`。3/4 键 `start` 与 `activate` leftover-pin CTR-ITEM-01-045。`settle` leftover-pin **CTR-ITEM-08-042**。`continue` leftover-pin **CTR-ITEM-08-043**。composition 源码不得含 `settleAgentTurnV1` / `continueAgentRunV1` / `activateAgentTurnV1`。
- **输入 / 输出：** attachment 工厂闭集不变。settle 四键 → `CTR-ITEM-08-042` 九键 settled handle。continue 六键 → `CTR-ITEM-08-043` 八键 prepared turn handle。digest tag 由 08-019/08-020 拥有。`snapshots.get` leftover-pin CTR-ITEM-01-045 闭集 echo；不是 12 issue。
- **稳定错误：** settle 透传 CTR-ITEM-08-042 六码。continue 透传 CTR-ITEM-08-043 八码 + adapter `AGENT_INPUT_INVALID`。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。settle/continue 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-037`。01-027/01-029/01-030 回归（own-keys 断言改为 `{activate,continue,prepare,settle,start}`；不占用 FX-034/035/036 case id）。Memory 不证明 Host。
- **版本：** `1`。改回 `{activate,prepare,start}`、fat 编排 12 issue、升 execute、改 08-019/08-020 factory 键、Host command 增量非 0、composition 源写入 `settleAgentTurnV1`/`continueAgentRunV1`、wrapping 08-006 leftover 为 breaking。本条 **唯一** supersede CTR-ITEM-01-045：(1) own-keys `{activate,prepare,start}`；(2) CTR-045「不 continue」。start/activate 输入输出仍 leftover-pin CTR-045。后继 `CTR-ITEM-01-047` 唯一 additive supersede own-keys 为 `{activate,continue,control,prepare,settle,start}`。settle/continue/start/activate 输入输出仍本条 leftover-pin。

### CTR-ITEM-01-047 — Runtime Core public attached control（01-032）

`WO-ITEM-01-032` 唯一在已验收 `createM3RuntimeAttachmentV1` 上构造 `createM3AttachedAgentControlSourceV1`，发布 additive public `runtime.agent.control` leftover-pin **CTR-ITEM-08-044**。不是 ITEM-08 `AgentRuntimeFacade`。不 retry。不 12 `issue`。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040 / 041 / 042 / 043 / 044 / 045 / 046。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.agent` own-keys 恰 `activate,continue,control,prepare,settle,start`。3/4 键 `start` 与 `activate` leftover-pin CTR-ITEM-01-045。`settle` leftover-pin CTR-ITEM-08-042。`continue` leftover-pin CTR-ITEM-08-043。`control` leftover-pin **CTR-ITEM-08-044**。composition 源码不得含 `controlAgentRunV1` / `settleAgentTurnV1` / `continueAgentRunV1` / `activateAgentTurnV1`。
- **输入 / 输出：** attachment 工厂闭集不变。control 四键 → `CTR-ITEM-08-044` `{status:"ok",receipt}` 三键 receipt。`snapshots.get` leftover-pin CTR-ITEM-01-045 闭集 echo；不是 12 issue。
- **稳定错误：** control 透传 CTR-ITEM-08-044 八码 + adapter `AGENT_INPUT_INVALID`。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。control 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-038`。01-027/01-029/01-030/01-031 回归（own-keys 断言改为 `{activate,continue,control,prepare,settle,start}`；不占用 FX-034/035/036/037 case id）。persist/clock leftover-pin `FX-ITEM-08-038`。Memory 不证明 Host。
- **版本：** `1`。改回 `{activate,continue,prepare,settle,start}`、fat 编排 12 issue、升 execute/retry、改 08-021 factory 键、Host command 增量非 0、composition 源写入 `controlAgentRunV1`、wrapping 08-006 leftover 为 breaking。本条 **唯一** supersede CTR-ITEM-01-046 own-keys `{activate,continue,prepare,settle,start}`。settle/continue/start/activate 输入输出仍 leftover-pin CTR-046/045。后继 `CTR-ITEM-01-048` **不** supersede 本条 agent own-keys。

### CTR-ITEM-01-048 — Runtime Core public before-mutation checkpoint（01-033）

`WO-ITEM-01-033` 唯一在已验收 `createM3RuntimeAttachmentV1` 上构造一次 `createM3CheckpointSourceV1`，发布 additive public `runtime.checkpoint.prepare` / `inspect` leftover-pin **CTR-ITEM-16-045**。不是 rewind / finish-capture。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～047。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.checkpoint` own-keys 恰 `inspect,prepare`。prepare/inspect leftover-pin **CTR-ITEM-16-045**。`runtime.agent` own-keys 仍 leftover-pin CTR-ITEM-01-047。composition 源码不得含 `persistCheckpointV1` / `getCheckpointV1` / `finish-capture` / `capture_from_path`。`snapshots.get` leftover-pin CTR-ITEM-01-045 闭集 echo；本条不改。
- **输入 / 输出：** attachment 工厂闭集不变。checkpoint factory leftover-pin 16-013 三键 `{schemaVersion,store,runtimeOwner}`。prepare 三键；`create` leftover-pin CTR-ITEM-16-023 六键原样透传。success 七键 capturing handle leftover-pin 16-013。inspect 原样 `M3CheckpointInspectResultV1`。digest tag 由 CTR-ITEM-16-045 拥有。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-16-045 五码。prepare extra-key `CHECKPOINT_INPUT_INVALID` persist=0。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。prepare/inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-039`。01-032 agent 回归（own-keys 不变）。16-013 leftover-pin 回归。01-027 源码扫描保留「无 10-009/10-010/13-012/20-011 factory」。Memory 不证明 Host。
- **版本：** `1`。去掉 `runtime.checkpoint`、升 rewind/finish-capture、改 16-013 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0、fat 编排 10-009/10-010/13-012/20-011 为 breaking。本条 **不** supersede agent own-keys。后继 `CTR-ITEM-01-049` **不** supersede 本条 checkpoint own-keys。

### CTR-ITEM-01-049 — Runtime Core public prepared Effect（01-034）

`WO-ITEM-01-034` 唯一在已验收 `createM3RuntimeAttachmentV1` 上构造一次 `createM3PreparedEffectSourceV1`，发布 additive public `runtime.effect.prepare` / `inspect` leftover-pin **CTR-ITEM-10-071**。不是 authorize/dispatch。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～048。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.effect` own-keys 恰 `inspect,prepare`。prepare leftover-pin **CTR-ITEM-10-071**。inspect 输入 leftover-pin **CTR-ITEM-10-070**。`runtime.agent` own-keys 仍 leftover-pin CTR-ITEM-01-047。`runtime.checkpoint` own-keys 仍 leftover-pin CTR-ITEM-01-048。composition 源码不得含 `persistPreparedEffectV1` / `createEffectCurrentLineagePortV1` / `authorize(` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。effect factory leftover-pin 10-009 三键 `{schemaVersion,store,runtimeOwner}`。prepare 四键；inner `prepare` leftover-pin **CTR-ITEM-10-028** 九键原样透传。success 七键 prepared handle leftover-pin 10-009。inspect 原样 `EffectCurrentLineageInspectionResultV1`。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-071 persist 四码 + inspect `EFFECT_INVALID|EFFECT_NOT_FOUND`。prepare extra-key `EFFECT_INVALID` persist=0。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。prepare/inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-040`。01-033/01-032 回归（own-keys 不变）。10-009 leftover-pin 回归。源码扫描保留「无 10-010/13-012/20-011 factory」。Memory 不证明 Host。
- **版本：** `1`。去掉 `runtime.effect`、升 authorize/dispatch、改 10-009 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0、fat 编排 10-010/13-012/20-011 为 breaking。本条 **不** supersede agent own-keys 或 checkpoint own-keys。后继 `CTR-ITEM-01-050` 唯一 additive supersede own-keys 为 `{authorize,inspect,prepare}`。prepare/inspect 输入输出仍本条 leftover-pin。

### CTR-ITEM-01-050 — Runtime Core public authorize-by-policy（01-035）

`WO-ITEM-01-035` 唯一在已验收 `createM3RuntimeAttachmentV1` 上构造一次 `createM3AuthorizedEffectSourceV1`，发布 additive public `runtime.effect.authorize` leftover-pin **CTR-ITEM-10-072**。不是 dispatch / receipt mint。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～049。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.effect` own-keys 恰 `authorize,inspect,prepare`。authorize leftover-pin **CTR-ITEM-10-072**。prepare/inspect leftover-pin CTR-ITEM-01-049。`runtime.agent` own-keys 仍 leftover-pin CTR-ITEM-01-047。`runtime.checkpoint` own-keys 仍 leftover-pin CTR-ITEM-01-048。composition 源码不得含 `persistPreparedEffectAuthorizeByPolicyV1` / `persistEffectBeginDispatch` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。authorize factory leftover-pin 10-010 三键 `{schemaVersion,store,runtimeOwner}`。authorize 四键；`policyHandle` leftover-pin **CTR-ITEM-12-035** 九键原样透传。success 七键 authorized handle leftover-pin 10-010。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-072 persist 六码。authorize extra-key / non-allow `EFFECT_INVALID` persist=0。absent prepared `EFFECT_NOT_FOUND`。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。authorize 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-041`。01-034 prepare 回归（own-keys 改为 `{authorize,inspect,prepare}`）。10-010 leftover-pin 回归。源码扫描保留「无 13-012/20-011 factory」。Memory 不证明 Host。
- **版本：** `1`。去掉 `runtime.effect.authorize`、升 dispatch/receipt mint、改 10-010 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0、fat 编排 13-012/20-011 为 breaking。本条 **唯一** supersede CTR-ITEM-01-049 own-keys `{inspect,prepare}`。prepare/inspect 输入输出仍 leftover-pin CTR-049。本条 **不** supersede agent/checkpoint own-keys。后继 `CTR-ITEM-01-051` **不** supersede 本条 effect own-keys。

### CTR-ITEM-01-051 — Runtime Core public authorized-root command（01-036）

`WO-ITEM-01-036` 唯一在已验收 `createM3RuntimeAttachmentV1` 上构造一次 `createM3AuthorizedRootSourceV1`，发布 additive public `runtime.root.prepare` leftover-pin **CTR-ITEM-13-066**。不是 spawn / file write。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～050。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.root` own-keys 恰 `prepare`。prepare leftover-pin **CTR-ITEM-13-066**。`runtime.effect` own-keys 仍 leftover-pin CTR-ITEM-01-050。`runtime.checkpoint` own-keys 仍 leftover-pin CTR-ITEM-01-048。`runtime.agent` own-keys 仍 leftover-pin CTR-ITEM-01-047。composition 源码不得含 `compileExecuteProgramIntentV1` / `spawn` / `child_process` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。root factory leftover-pin 13-012 一键 `{schemaVersion}`。prepare 五键；`authorizedHandle` leftover-pin **CTR-ITEM-10-072** 七键原样透传；`checkpointHandle` leftover-pin **CTR-ITEM-16-045** 七键原样透传；`commandIntent` leftover-pin **CTR-ITEM-13-055** 原样透传。success 八键 prepared handle leftover-pin 13-012。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-13-066 `ROOT_INPUT_INVALID` / `COMMAND_INTENT_INVALID`。prepare extra-key `ROOT_INPUT_INVALID`。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。prepare 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-042`。01-035/01-033 回归（own-keys 不变）。13-012 leftover-pin 回归。源码扫描保留「无 20-011 factory」。Memory 不证明 Host。
- **版本：** `1`。去掉 `runtime.root`、升 spawn/file write、改 13-012 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0、fat 编排 20-011 为 breaking。本条 **不** supersede agent/effect/checkpoint own-keys。后继 `CTR-ITEM-01-052` **不** supersede 本条 root own-keys。

### CTR-ITEM-01-052 — Runtime Core public invoke-skill（01-037）

`WO-ITEM-01-037` 唯一在已验收 `createM3RuntimeAttachmentV1` 上构造一次 `createM3InvokeSkillTargetV1`，发布 additive public `runtime.skill.invoke` leftover-pin **CTR-ITEM-20-062**。不是 runner / execute。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～051。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.skill` own-keys 恰 `invoke`。invoke leftover-pin **CTR-ITEM-20-062**。`runtime.agent` own-keys 仍 leftover-pin CTR-ITEM-01-047。`runtime.checkpoint` own-keys 仍 leftover-pin CTR-ITEM-01-048。`runtime.effect` own-keys 仍 leftover-pin CTR-ITEM-01-050。`runtime.root` own-keys 仍 leftover-pin CTR-ITEM-01-051。composition 源码不得含 `validateSkillInvocationHandleCoreV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。skill factory leftover-pin 20-011 两键 `{schemaVersion,executionMode}`，`executionMode="full"`。invoke 八键原样透传。success 八键 prepared handle leftover-pin 20-011。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-20-062 `SKILL_INVALID_MANIFEST` / `SKILL_MODE_UNAVAILABLE`。invoke extra-key `SKILL_INVALID_MANIFEST`。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。invoke 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-043`。01-036/01-035 回归（own-keys 不变）。20-011 leftover-pin 回归。Memory 不证明 Host。
- **版本：** `1`。去掉 `runtime.skill`、升 runner/execute、改 20-011 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede agent/effect/checkpoint/root own-keys。后继 `CTR-ITEM-01-053` **不** supersede 本条 skill own-keys。

### CTR-ITEM-01-053 — Runtime Core public tool-call prepare（01-038）

`WO-ITEM-01-038` 唯一 unique-consume 已构造的 `createM3ToolBrokerSourceV1`，发布 public `runtime.tool.prepare` leftover-pin **CTR-ITEM-14-033**，输入 leftover-pin 01-035 authorized handle 与 01-036 command handle。不是二次构造。不是 execute。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～052。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.tool` own-keys 恰 `prepare`。prepare leftover-pin **CTR-ITEM-14-033**。agent/checkpoint/effect/root/skill own-keys 仍 leftover-pin CTR-ITEM-01-047/048/050/051/052。不占用 CTR-ITEM-01-027/040～052。composition 源码构造调用 `createM3ToolBrokerSourceV1(` 恰 1（标识符 import+call 共 2）。不得含 `deriveM3ToolCallIdV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。prepare 五键原样透传。success 八键 prepared tool-call handle leftover-pin 14-013。digest tag 由 CTR-ITEM-14-033 拥有。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-14-033 `TOOL_INPUT_INVALID`。prepare extra-key `TOOL_INPUT_INVALID`。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。prepare 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-044`。01-036/01-035 回归。14-013 leftover-pin 回归。Memory 不证明 Host。
- **版本：** `1`。去掉 `runtime.tool.prepare`、升 execute、二次构造 14-013 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede agent/effect/checkpoint/root/skill own-keys。后继 `CTR-ITEM-01-054` **不** supersede 本条 tool own-keys。

### CTR-ITEM-01-054 — RC compile expected-set M3 p0 emits（01-039）

`WO-ITEM-01-039` 唯一把 `scripts/build-sdk-rc.mjs#compileCandidate` expected 闭集 leftover-pin 01-027 已加入的 `agent-p0` / `tool-p0` / `permissions-p0` emit。不是二次构造。不是 execute。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～053。

- **Surface：** `scripts/build-sdk-rc.mjs#compileCandidate` expected 闭集。public 仍只 01-026 `createRuntime`。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **输入 / 输出：** compile 输入闭集不变。expected 输出闭集 = 21-entry stems 的 `.js/.d.ts` + `package-info` / `function-p0` / `model-p0` / `session-p0` / `app-data-p0` / `agent-p0` / `tool-p0` / `permissions-p0` 各 `.js/.d.ts`。
- **稳定错误：** expected/outputs 仍不等 → `PROVENANCE_INCOMPLETE`。
- **Mock / 消费方：** focused `FX-ITEM-01-045`。Memory 不证明 Host。
- **版本：** `1`。去掉三对 p0 expected、升 execute、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-053 tool own-keys。后继 `CTR-ITEM-01-055` **不** supersede 本条 expected 闭集。

### CTR-ITEM-01-055 — clean-consumer execution-set leftover-pin（01-040）

`WO-ITEM-01-040` 唯一把 `deriveCleanConsumerExecutionPlanUnchecked` passed-execution 闭集 leftover-pin `isImplementedSpecifier`。不是 01-009 CI 整页。不是 execute。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～054。

- **Surface：** `scripts/test-clean-consumer.mjs#deriveCleanConsumerExecutionPlanUnchecked`。public 仍只 01-026 `createRuntime`。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **输入 / 输出：** passed 闭集 leftover-pin `EXPECTED_SPECIFIERS.filter(isImplementedSpecifier)`。在 `WO-ITEM-01-040` accepted 时为 8 键；后继 102/103/107 已把 current cut 推进到 exact10。
- **稳定错误：** 不等仍 `CLEAN_CONSUMER_EXECUTION_SET_MISMATCH`。
- **Mock / 消费方：** focused `FX-ITEM-01-046`。Memory 不证明 Host。
- **版本：** `1`。缩回四键、升 execute、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-054。后继 `CTR-ITEM-01-056` **不** supersede 本条 execution 闭集。

### CTR-ITEM-01-056 — Runtime Core public policy.evaluate leftover-pin（01-041）

`WO-ITEM-01-041` 唯一 unique-consume 已构造的 `createM3PolicySourceV1`，发布 public `runtime.policy.evaluate` leftover-pin **CTR-ITEM-12-035**，输入 leftover-pin 01-034 prepared handle；allow 九键 leftover-pin 01-035 authorize。不是二次构造。不是 receipt mint。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～055。本条 **不** 拥有 CTR-ITEM-12-035。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.policy` own-keys 恰 `evaluate`。evaluate leftover-pin **CTR-ITEM-12-035**。agent/checkpoint/effect/root/skill/tool own-keys 仍 leftover-pin CTR-ITEM-01-047/048/050/051/052/053。不占用 CTR-ITEM-01-027/040～055。composition 源码构造调用 `createM3PolicySourceV1(` 恰 1（标识符 import+call 共 2）。不得含 `evaluatePolicy` / `getCurrentHardDenyCorpus` / `createPolicyReceiptService` / `compileApplySandboxIntentV1` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。evaluate 六键原样透传。success 九键 leftover-pin 12-013。allow 九键 leftover-pin 01-035 authorize。digest tag 由 CTR-ITEM-12-035 / CTR-ITEM-10-072 拥有。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-12-035 `POLICY_INPUT_INVALID`。evaluate extra-key `POLICY_INPUT_INVALID`。prepared `kind`/`state` mismatch `POLICY_INPUT_INVALID`。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。evaluate 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-047`。01-034/01-035 回归。12-013 leftover-pin 回归。Memory 不证明 Host。
- **版本：** `1`。去掉 public evaluate leftover-pin、升 receipt mint、二次构造 12-013 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede 其他 facade own-keys。后继 `CTR-ITEM-01-057` **不** supersede 本条 evaluate leftover-pin。

### CTR-ITEM-01-057 — Runtime Core public evaluate leftover-pin tool.prepare chain（01-042）

`WO-ITEM-01-042` 唯一把 01-041 public `runtime.policy.evaluate` allow 九键 leftover-pin 进 01-038 public `runtime.tool.prepare` legal-min 链。不是二次构造。不是 execute。不改 01-038 测试。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～056。本条 **不** 拥有 CTR-ITEM-12-035 / CTR-ITEM-14-033。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.policy` own-keys 恰 `evaluate`。`runtime.tool` own-keys 恰 `prepare`。legal-min 链 leftover-pin 01-041 allow 九键进 01-038 tool.prepare。agent/checkpoint/effect/root/skill own-keys 仍 leftover-pin CTR-ITEM-01-047/048/050/051/052。不占用 CTR-ITEM-01-027/040～056。composition 源码构造调用 `createM3PolicySourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `evaluatePolicy` / `deriveM3ToolCallIdV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。tool.prepare 五键原样透传。success 八键 leftover-pin 14-013。digest tag 由 CTR-ITEM-14-033 拥有。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-14-033 `TOOL_INPUT_INVALID`。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。prepare 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-048`。01-041/01-038 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 synthetic policyHandle、升 execute、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-053 / 056。后继 `CTR-ITEM-01-058` **不** supersede 本条 tool 链 leftover-pin。

### CTR-ITEM-01-058 — Runtime Core public tool.prepare leftover-pin attached start（01-043）

`WO-ITEM-01-043` 唯一把 01-042 public `runtime.tool.prepare` 八键 leftover-pin 进 01-030 public attached `runtime.agent.start`。不是二次构造。不是 execute。不改 01-030 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～057。本条 **不** 拥有 CTR-ITEM-14-033 / CTR-ITEM-08-041。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。`runtime.tool` own-keys 恰 `prepare`。legal-min 链 leftover-pin 01-042 public 八键进 01-030 attached start。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～057。composition 源码构造调用 `createM3ToolBrokerSourceV1(` / `createM3AttachedAgentLoopSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `deriveM3ToolCallIdV1` / `startAgentRunV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。start 四键原样透传。success 八键 leftover-pin 08-016。`toolCallRef` leftover-pin public `callRef`。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-08-041 `AGENT_INPUT_INVALID`。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。start 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-049`。01-042/01-030 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 synthetic toolCallHandle、升 execute、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-045 / 053 / 057。后继 `CTR-ITEM-01-059` **不** supersede 本条 attached start leftover-pin。

### CTR-ITEM-01-059 — Runtime Core public tool.prepare leftover-pin 3-key start（01-044）

`WO-ITEM-01-044` 唯一把 01-042 public `runtime.tool.prepare` 八键 leftover-pin 进 01-027/01-029 三键 `runtime.agent.start`。不是二次构造。不是 execute。不是 01-043 四键 attached。不改 01-027/01-029/01-043 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～058。本条 **不** 拥有 CTR-ITEM-14-033 / CTR-ITEM-08-016。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。三键 start leftover-pin 01-042 public 八键。agent/tool own-keys 仍 leftover-pin CTR-ITEM-01-047/053。不占用 CTR-ITEM-01-027/040～058。composition 源码构造调用 `createM3ToolBrokerSourceV1(` / `createM3AgentLoopSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `deriveM3ToolCallIdV1` / `startAgentRunV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。start 三键原样透传。success 八键 leftover-pin 08-016。`toolCallRef` leftover-pin public `callRef`。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-08-016 `AGENT_INPUT_INVALID`。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。start 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-050`。01-043/01-029 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 synthetic toolCallHandle、升 execute、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-044 / 053 / 058。后继 `CTR-ITEM-01-060` **不** supersede 本条 三键 start leftover-pin。

### CTR-ITEM-01-060 — Runtime Core public tool.prepare leftover-pin settle/continue（01-045）

`WO-ITEM-01-045` 唯一把 01-043 public `runtime.tool.prepare` 八键 leftover-pin 进 01-031 public attached start→activate→settle→continue。不是二次构造。不是 execute。不改 01-031 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～059。本条 **不** 拥有 CTR-ITEM-08-042 / 043。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-043 public 八键进 01-031 settle/continue。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～059。composition 源码构造调用 `createM3ToolBrokerSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3AttachedAgentSettleSourceV1(` / `createM3AttachedAgentContinueSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `settleAgentTurnV1` / `continueAgentRunV1` / `activateAgentTurnV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。settle/continue 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-08-042 / 043。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。settle/continue 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-051`。01-031/01-043 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 synthetic toolCallHandle、升 execute、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-046 / 058。后继 `CTR-ITEM-01-061` **不** supersede 本条 settle leftover-pin。

### CTR-ITEM-01-061 — Runtime Core public tool.prepare leftover-pin control（01-046）

`WO-ITEM-01-046` 唯一把 01-043 public `runtime.tool.prepare` 八键 leftover-pin 进 01-032 public attached start→activate→control。不是二次构造。不是 execute。不是 retry。不改 01-032 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～060。本条 **不** 拥有 CTR-ITEM-08-044。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-043 public 八键进 01-032 control。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～060。composition 源码构造调用 `createM3ToolBrokerSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3AttachedAgentControlSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `controlAgentRunV1` / `activateAgentTurnV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。control 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-08-044。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。control 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-052`。01-032/01-043 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 synthetic toolCallHandle、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 058。后继 `CTR-ITEM-01-062` **不** supersede 本条 control stop leftover-pin。

### CTR-ITEM-01-062 — Runtime Core public tool.prepare leftover-pin pause/resume（01-047）

`WO-ITEM-01-047` 唯一把 01-043 public `runtime.tool.prepare` 八键 leftover-pin 进 01-032 public attached start→activate→settle→control pause/resume。不是二次构造。不是 execute。不是 retry。不改 01-032/01-046 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～061。本条 **不** 拥有 CTR-ITEM-08-044。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-043 public 八键进 01-032 pause/resume。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～061。composition 源码构造调用 `createM3ToolBrokerSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3AttachedAgentControlSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `controlAgentRunV1` / `activateAgentTurnV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。control 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-08-044。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。control 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-053`。01-032/01-046 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 synthetic toolCallHandle、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 061。后继 `CTR-ITEM-01-063` **不** supersede 本条 pause/resume leftover-pin。

### CTR-ITEM-01-063 — Runtime Core public tool.prepare leftover-pin failed-settled stop（01-048）

`WO-ITEM-01-048` 唯一把 01-043 public `runtime.tool.prepare` 八键 leftover-pin 进 01-032 public attached start→activate→settle failed→control stop。不是二次构造。不是 execute。不是 retry。不改 01-032/01-046/01-047 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～062。本条 **不** 拥有 CTR-ITEM-08-044。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-043 public 八键进 01-032 failed-settled stop。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～062。composition 源码构造调用 `createM3ToolBrokerSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3AttachedAgentControlSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `controlAgentRunV1` / `activateAgentTurnV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。control 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-08-044。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。control 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-054`。01-032/01-046 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 synthetic toolCallHandle、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 061 / 062。后继 `CTR-ITEM-01-064` **不** supersede 本条 failed-settled stop leftover-pin。

### CTR-ITEM-01-064 — Runtime Core public tool.prepare leftover-pin stop replay（01-049）

`WO-ITEM-01-049` 唯一把 01-043 public `runtime.tool.prepare` 八键 leftover-pin 进 01-032 public attached start→activate→control stop same-key replay。不是二次构造。不是 execute。不是 retry。不改 01-032/01-046/01-047/01-048 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～063。本条 **不** 拥有 CTR-ITEM-08-044。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-043 public 八键进 01-032 stop same-key replay。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～063。composition 源码构造调用 `createM3ToolBrokerSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3AttachedAgentControlSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `controlAgentRunV1` / `activateAgentTurnV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。control 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-08-044。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。control 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-055`。01-032/01-046 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 synthetic toolCallHandle、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 061 / 063。后继 `CTR-ITEM-01-065` **不** supersede 本条 stop replay leftover-pin。

### CTR-ITEM-01-065 — Runtime Core public tool.prepare leftover-pin prepared-turn control deny（01-050）

`WO-ITEM-01-050` 唯一把 01-043 public `runtime.tool.prepare` 八键 leftover-pin 进 01-032 public attached start→activate→settle→continue→control stop deny。不是二次构造。不是 execute。不是 retry。不改 01-032/01-045～049 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～064。本条 **不** 拥有 CTR-ITEM-08-044。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-043 public 八键进 01-032 prepared-turn control deny。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～064。composition 源码构造调用 `createM3ToolBrokerSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3AttachedAgentSettleSourceV1(` / `createM3AttachedAgentContinueSourceV1(` / `createM3AttachedAgentControlSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `controlAgentRunV1` / `activateAgentTurnV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。control 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-08-044 `AGENT_INPUT_INVALID`。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。control 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-056`。01-032/01-045 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 synthetic toolCallHandle、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 060 / 061 / 064。后继 `CTR-ITEM-01-066` **不** supersede 本条 prepared-turn control deny leftover-pin。

### CTR-ITEM-01-066 — Runtime Core public checkpoint.inspect leftover-pin tool chain（01-051）

`WO-ITEM-01-051` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-042 public capturing handle 再进 tool.prepare。不是二次构造。不是 execute。不是 retry。不改 01-033/01-042 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～065。本条 **不** 拥有 CTR-ITEM-16-045。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-042 capturing handle 再进 tool.prepare。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～065。composition 源码构造调用 `createM3CheckpointSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistCheckpointV1` / `getCheckpointV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/prepare 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-16-045 / CTR-ITEM-14-033。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-057`。01-033/01-042 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回独立 checkpoint.prepare、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-048 / 057。后继 `CTR-ITEM-01-067` **不** supersede 本条 checkpoint.inspect leftover-pin。

### CTR-ITEM-01-067 — Runtime Core public effect.inspect leftover-pin tool chain（01-052）

`WO-ITEM-01-052` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-042 public prepared handle 再进 tool.prepare。不是二次构造。不是 execute。不是 retry。不改 01-034/01-042/01-051 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～066。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-042 prepared handle 再进 tool.prepare。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～066。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `createEffectCurrentLineagePortV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/prepare 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / CTR-ITEM-14-033。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-058`。01-034/01-042 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回独立 effect.prepare、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-049 / 057 / 066。后继 `CTR-ITEM-01-068` **不** supersede 本条 prepare-then-inspect leftover-pin。

### CTR-ITEM-01-068 — Runtime Core public effect.inspect leftover-pin after authorize（01-053）

`WO-ITEM-01-053` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-042 public authorize 之后再进 tool.prepare。不是二次构造。不是 execute。不是 retry。不改 01-034/01-035/01-042/01-052 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～067。本条 **不** 拥有 CTR-ITEM-10-070 / 071 / 072。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-042 authorize 之后再进 tool.prepare。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～067。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3AuthorizedEffectSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `persistPreparedEffectAuthorizeByPolicyV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/authorize/prepare 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / CTR-ITEM-10-072 / CTR-ITEM-14-033。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-059`。01-034/01-035/01-042 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 prepare-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-050 / 057 / 067。后继 `CTR-ITEM-01-069` **不** supersede 本条 authorize-then-inspect leftover-pin。

### CTR-ITEM-01-069 — Runtime Core public effect.inspect leftover-pin after tool.prepare（01-054）

`WO-ITEM-01-054` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-042 public tool.prepare 之后。不是二次构造。不是 execute。不是 retry。不改 01-034/01-042/01-052/01-053 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～068。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-042 tool.prepare 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～068。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `deriveM3ToolCallIdV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/prepare 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / CTR-ITEM-14-033。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-060`。01-034/01-042/01-053 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 authorize-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-053 / 057 / 068。后继 `CTR-ITEM-01-070` **不** supersede 本条 effect.inspect-after-tool leftover-pin。

### CTR-ITEM-01-070 — Runtime Core public checkpoint.inspect leftover-pin after tool.prepare（01-055）

`WO-ITEM-01-055` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-042 public tool.prepare 之后。不是二次构造。不是 execute。不是 retry。不改 01-033/01-042/01-051/01-054 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～069。本条 **不** 拥有 CTR-ITEM-16-045。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-042 tool.prepare 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～069。composition 源码构造调用 `createM3CheckpointSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistCheckpointV1` / `getCheckpointV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/prepare 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-16-045 / CTR-ITEM-14-033。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-061`。01-033/01-042/01-051 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 pre-tool inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-048 / 057 / 066。后继 `CTR-ITEM-01-071` **不** supersede 本条 checkpoint.inspect-after-tool leftover-pin。

### CTR-ITEM-01-071 — Runtime Core public effect.inspect leftover-pin after attached start（01-056）

`WO-ITEM-01-056` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-043 四键 attached start 之后。不是二次构造。不是 execute。不是 retry。不改 01-034/01-043/01-054 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～070。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-043 四键 attached start 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～070。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `startAgentRunV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/start 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / CTR-ITEM-08-041。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-062`。01-034/01-043/01-054 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 tool.prepare-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-049 / 058 / 069。后继 `CTR-ITEM-01-072` **不** supersede 本条 inspect-after-start leftover-pin。

### CTR-ITEM-01-072 — Runtime Core public effect.inspect leftover-pin after activate（01-057）

`WO-ITEM-01-057` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-030 activate 之后。不是二次构造。不是 execute。不是 retry。不改 01-030/01-034/01-043/01-056 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～071。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-030 activate 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～071。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `activateAgentTurnV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/activate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / CTR-ITEM-08-041。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-063`。01-030/01-034/01-056 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 start-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-045 / 058 / 071。后继 `CTR-ITEM-01-073` **不** supersede 本条 inspect-after-activate leftover-pin。

### CTR-ITEM-01-073 — Runtime Core public effect.inspect leftover-pin after settle（01-058）

`WO-ITEM-01-058` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-045 settle 之后。不是二次构造。不是 execute。不是 retry。不改 01-031/01-034/01-045/01-057 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～072。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-045 settle 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～072。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3AttachedAgentSettleSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `settleAgentTurnV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/settle 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / CTR-ITEM-08-042。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-064`。01-031/01-034/01-045/01-057 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 activate-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-046 / 060 / 072。后继 `CTR-ITEM-01-074` **不** supersede 本条 inspect-after-settle leftover-pin。

### CTR-ITEM-01-074 — Runtime Core public effect.inspect leftover-pin after continue（01-059）

`WO-ITEM-01-059` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-045 continue 之后。不是二次构造。不是 execute。不是 retry。不改 01-031/01-034/01-045/01-058 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～073。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-045 continue 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～073。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3AttachedAgentContinueSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `continueAgentRunV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/continue 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / CTR-ITEM-08-043。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-065`。01-031/01-034/01-045/01-058 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 settle-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-046 / 060 / 073。后继 `CTR-ITEM-01-075` **不** supersede 本条 inspect-after-continue leftover-pin。

### CTR-ITEM-01-075 — Runtime Core public effect.inspect leftover-pin after control stop（01-060）

`WO-ITEM-01-060` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-046 control stop 之后。不是二次构造。不是 execute。不是 retry。不改 01-032/01-034/01-046/01-059 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～074。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-046 control stop 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～074。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3AttachedAgentControlSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `controlAgentRunV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/control 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / CTR-ITEM-08-044。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-066`。01-032/01-034/01-046 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 activate-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 061 / 074。后继 `CTR-ITEM-01-076` **不** supersede 本条 inspect-after-stop leftover-pin。

### CTR-ITEM-01-076 — Runtime Core public effect.inspect leftover-pin after pause/resume（01-061）

`WO-ITEM-01-061` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-047 pause/resume 之后。不是二次构造。不是 execute。不是 retry。不改 01-032/01-034/01-047/01-060 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～075。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-047 pause/resume 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～075。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3AttachedAgentSettleSourceV1(` / `createM3AttachedAgentControlSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `controlAgentRunV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/control 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / CTR-ITEM-08-044。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-067`。01-032/01-034/01-047 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 stop-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 062 / 075。后继 `CTR-ITEM-01-077` **不** supersede 本条 inspect-after-pause leftover-pin。

### CTR-ITEM-01-077 — Runtime Core public effect.inspect leftover-pin after failed-settled stop（01-062）

`WO-ITEM-01-062` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-048 failed-settled stop 之后。不是二次构造。不是 execute。不是 retry。不改 01-032/01-034/01-048/01-061 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～076。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-048 failed-settled stop 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～076。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3AttachedAgentSettleSourceV1(` / `createM3AttachedAgentControlSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `controlAgentRunV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/control 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / CTR-ITEM-08-044。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-068`。01-032/01-034/01-048 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 pause-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 063 / 076。后继 `CTR-ITEM-01-078` **不** supersede 本条 inspect-after-fail-stop leftover-pin。

### CTR-ITEM-01-078 — Runtime Core public effect.inspect leftover-pin after same-key stop replay（01-063）

`WO-ITEM-01-063` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-049 same-key stop replay 之后。不是二次构造。不是 execute。不是 retry。不改 01-032/01-034/01-049/01-062 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～077。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-049 same-key stop replay 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～077。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3AttachedAgentControlSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `controlAgentRunV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/control 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / CTR-ITEM-08-044。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-069`。01-032/01-034/01-049 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 fail-stop-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 064 / 077。后继 `CTR-ITEM-01-079` **不** supersede 本条 inspect-after-replay leftover-pin。

### CTR-ITEM-01-079 — Runtime Core public effect.inspect leftover-pin after 3-key loop start（01-064）

`WO-ITEM-01-064` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-044 三键 loop start 之后。不是二次构造。不是 execute。不是 retry。不是四键 attached。不改 01-027/01-034/01-044/01-056/01-063 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～078。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-044 三键 loop start 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～078。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3AgentLoopSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `startAgentRunV1` / `deriveM3ToolCallIdV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/start 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / CTR-ITEM-08-016。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-070`。01-034/01-044 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 attached-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 071 / 078。后继 `CTR-ITEM-01-080` **不** supersede 本条 inspect-after-3-key-start leftover-pin。

### CTR-ITEM-01-080 — Runtime Core public checkpoint.inspect leftover-pin after attached start（01-065）

`WO-ITEM-01-065` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-043 四键 attached start 之后。不是二次构造。不是 execute。不是 retry。不改 01-033/01-043/01-055/01-056/01-064 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～079。本条 **不** 拥有 01-033 inspect Contract。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-043 四键 attached start 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～079。composition 源码构造调用 `createM3CheckpointSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistCheckpointV1` / `getCheckpointV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/start 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 01-033 inspect / CTR-ITEM-08-041。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-071`。01-033/01-043/01-055 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 prepare-only checkpoint inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 058 / 070 / 071 / 079。后继 `CTR-ITEM-01-081` **不** supersede 本条 inspect-after-start leftover-pin。

### CTR-ITEM-01-081 — Runtime Core public checkpoint.inspect leftover-pin after activate（01-066）

`WO-ITEM-01-066` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-030 activate 之后。不是二次构造。不是 execute。不是 retry。不改 01-030/01-033/01-055/01-057/01-065 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～080。本条 **不** 拥有 01-033 inspect Contract。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-030 activate 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～080。composition 源码构造调用 `createM3CheckpointSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistCheckpointV1` / `getCheckpointV1` / `activateAgentTurnV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/activate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 01-033 inspect / CTR-ITEM-08-041。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-072`。01-030/01-033/01-055/01-065 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 start-only checkpoint inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 058 / 070 / 072 / 080。后继 `CTR-ITEM-01-082` **不** supersede 本条 inspect-after-activate leftover-pin。

### CTR-ITEM-01-082 — Runtime Core public checkpoint.inspect leftover-pin after settle（01-067）

`WO-ITEM-01-067` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-045 settle 之后。不是二次构造。不是 execute。不是 retry。不改 01-031/01-033/01-045/01-058/01-066 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～081。本条 **不** 拥有 01-033 inspect Contract。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-045 settle 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～081。composition 源码构造调用 `createM3CheckpointSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3AttachedAgentSettleSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistCheckpointV1` / `getCheckpointV1` / `settleAgentTurnV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/settle 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 01-033 inspect / CTR-ITEM-08-042。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-073`。01-031/01-033/01-045/01-066 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 activate-only checkpoint inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 058 / 070 / 073 / 081。后继 `CTR-ITEM-01-083` **不** supersede 本条 inspect-after-settle leftover-pin。

### CTR-ITEM-01-083 — Runtime Core public checkpoint.inspect leftover-pin after continue（01-068）

`WO-ITEM-01-068` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-045 continue 之后。不是二次构造。不是 execute。不是 retry。不改 01-031/01-033/01-045/01-059/01-067 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～082。本条 **不** 拥有 01-033 inspect Contract。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-045 continue 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～082。composition 源码构造调用 `createM3CheckpointSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3AttachedAgentContinueSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistCheckpointV1` / `getCheckpointV1` / `continueAgentRunV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/continue 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 01-033 inspect / CTR-ITEM-08-043。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-074`。01-031/01-033/01-045/01-059/01-067 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 settle-only checkpoint inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 058 / 070 / 074 / 082。后继 `CTR-ITEM-01-084` **不** supersede 本条 inspect-after-continue leftover-pin。

### CTR-ITEM-01-084 — Runtime Core public effect.inspect leftover-pin after prepared-turn control deny（01-069）

`WO-ITEM-01-069` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-050 prepared-turn control deny 之后。不是二次构造。不是 execute。不是 retry。不改 01-032/01-034/01-050/01-059/01-068 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～083。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-050 prepared-turn control deny 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～083。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3AttachedAgentContinueSourceV1(` / `createM3AttachedAgentControlSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `controlAgentRunV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/control 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / CTR-ITEM-08-044。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-075`。01-032/01-034/01-050 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 continue-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 065 / 074 / 083。后继 `CTR-ITEM-01-085` **不** supersede 本条 inspect-after-deny leftover-pin。

### CTR-ITEM-01-085 — Runtime Core public checkpoint.inspect leftover-pin after prepared-turn control deny（01-070）

`WO-ITEM-01-070` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-050 prepared-turn control deny 之后。不是二次构造。不是 execute。不是 retry。不改 01-032/01-033/01-050/01-068/01-069 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～084。本条 **不** 拥有 01-033 inspect Contract。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-050 prepared-turn control deny 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～084。composition 源码构造调用 `createM3CheckpointSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3AttachedAgentContinueSourceV1(` / `createM3AttachedAgentControlSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistCheckpointV1` / `getCheckpointV1` / `controlAgentRunV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/control 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 01-033 inspect / CTR-ITEM-08-044。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-076`。01-032/01-033/01-050/01-068 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 continue-only checkpoint inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 058 / 065 / 083 / 084。后继 `CTR-ITEM-01-086` **不** supersede 本条 inspect-after-deny leftover-pin。

### CTR-ITEM-01-086 — Runtime Core public checkpoint.inspect leftover-pin after control stop（01-071）

`WO-ITEM-01-071` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-046 control stop 之后。不是二次构造。不是 execute。不是 retry。不改 01-032/01-033/01-046/01-060/01-070 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～085。本条 **不** 拥有 01-033 inspect Contract。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-046 control stop 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～085。composition 源码构造调用 `createM3CheckpointSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3AttachedAgentControlSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistCheckpointV1` / `getCheckpointV1` / `controlAgentRunV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/control 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 01-033 inspect / CTR-ITEM-08-044。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-077`。01-032/01-033/01-046/01-060 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 activate-only checkpoint inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 058 / 075 / 081 / 085。后继 `CTR-ITEM-01-087` **不** supersede 本条 inspect-after-stop leftover-pin。

### CTR-ITEM-01-087 — Runtime Core public checkpoint.inspect leftover-pin after pause/resume（01-072）

`WO-ITEM-01-072` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-047 pause/resume 之后。不是二次构造。不是 execute。不是 retry。不改 01-032/01-033/01-047/01-061/01-071 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～086。本条 **不** 拥有 01-033 inspect Contract。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-047 pause/resume 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～086。composition 源码构造调用 `createM3CheckpointSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3AttachedAgentSettleSourceV1(` / `createM3AttachedAgentControlSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistCheckpointV1` / `getCheckpointV1` / `controlAgentRunV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/control 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 01-033 inspect / CTR-ITEM-08-044。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-078`。01-032/01-033/01-047/01-061 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 stop-only checkpoint inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 058 / 062 / 076 / 086。后继 `CTR-ITEM-01-088` **不** supersede 本条 inspect-after-pause leftover-pin。

### CTR-ITEM-01-088 — Runtime Core public checkpoint.inspect leftover-pin after failed-settled stop（01-073）

`WO-ITEM-01-073` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-048 failed-settled stop 之后。不是二次构造。不是 execute。不是 retry。不改 01-032/01-033/01-048/01-062/01-072 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～087。本条 **不** 拥有 01-033 inspect Contract。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-048 failed-settled stop 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～087。composition 源码构造调用 `createM3CheckpointSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3AttachedAgentSettleSourceV1(` / `createM3AttachedAgentControlSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistCheckpointV1` / `getCheckpointV1` / `controlAgentRunV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/control 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 01-033 inspect / CTR-ITEM-08-044。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-079`。01-032/01-033/01-048/01-062 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 pause-only checkpoint inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 058 / 063 / 077 / 087。后继 `CTR-ITEM-01-089` **不** supersede 本条 inspect-after-fail-stop leftover-pin。

### CTR-ITEM-01-089 — Runtime Core public checkpoint.inspect leftover-pin after same-key stop replay（01-074）

`WO-ITEM-01-074` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-049 same-key stop replay 之后。不是二次构造。不是 execute。不是 retry。不改 01-032/01-033/01-049/01-063/01-073 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～088。本条 **不** 拥有 01-033 inspect Contract。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-049 same-key stop replay 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～088。composition 源码构造调用 `createM3CheckpointSourceV1(` / `createM3AttachedAgentLoopSourceV1(` / `createM3AttachedAgentControlSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistCheckpointV1` / `getCheckpointV1` / `controlAgentRunV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/control 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 01-033 inspect / CTR-ITEM-08-044。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-080`。01-032/01-033/01-049/01-063 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 fail-stop-only checkpoint inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 058 / 078 / 086 / 088。后继 `CTR-ITEM-01-090` **不** supersede 本条 inspect-after-replay leftover-pin。

### CTR-ITEM-01-090 — Runtime Core public checkpoint.inspect leftover-pin after 3-key loop start（01-075）

`WO-ITEM-01-075` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-044 三键 loop start 之后。不是二次构造。不是 execute。不是 retry。不改 01-033/01-044/01-064/01-065/01-074 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～089。本条 **不** 拥有 01-033 inspect Contract。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-044 三键 loop start 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～089。composition 源码构造调用 `createM3CheckpointSourceV1(` / `createM3AgentLoopSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistCheckpointV1` / `getCheckpointV1` / `startAgentRunV1` / `deriveM3ToolCallIdV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/start 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 01-033 inspect / CTR-ITEM-08-016。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-081`。01-033/01-044/01-064 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 attached-only checkpoint inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 058 / 079 / 080 / 089。后继 `CTR-ITEM-01-091` **不** supersede 本条 inspect-after-3-key-loop-start leftover-pin。

### CTR-ITEM-01-091 — Runtime Core public checkpoint.inspect leftover-pin after root.prepare（01-076）

`WO-ITEM-01-076` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-036 root.prepare 之后。不是二次构造。不是 execute。不是 retry。不改 01-033/01-036/01-042/01-051/01-055/01-075 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～090。本条 **不** 拥有 01-033 inspect Contract。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-036 root.prepare 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～090。composition 源码构造调用 `createM3CheckpointSourceV1(` / `createM3AuthorizedRootSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistCheckpointV1` / `getCheckpointV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/prepare 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 01-033 inspect / CTR-ITEM-13-012。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-082`。01-033/01-042/01-051/01-055 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 checkpoint.prepare-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 058 / 066 / 080 / 090。后继 `CTR-ITEM-01-092` **不** supersede 本条 inspect-after-root leftover-pin。

### CTR-ITEM-01-092 — Runtime Core public effect.inspect leftover-pin after root.prepare（01-077）

`WO-ITEM-01-077` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-036 root.prepare 之后。不是二次构造。不是 execute。不是 retry。不改 01-034/01-036/01-042/01-053/01-054/01-076 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～091。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-036 root.prepare 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～091。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3AuthorizedRootSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `getCheckpointV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/prepare 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / CTR-ITEM-13-012。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-083`。01-034/01-042/01-053/01-054 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 authorize-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 069 / 071 / 091。后继 `CTR-ITEM-01-093` **不** supersede 本条 inspect-after-root leftover-pin。

### CTR-ITEM-01-093 — Runtime Core public effect.inspect leftover-pin after checkpoint.prepare（01-078）

`WO-ITEM-01-078` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-033 checkpoint.prepare 之后。不是二次构造。不是 execute。不是 retry。不改 01-033/01-034/01-042/01-051/01-053/01-077 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～092。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-033 checkpoint.prepare 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～092。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3CheckpointSourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `persistCheckpointV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/prepare 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / 01-033 prepare。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-084`。01-034/01-042/01-051/01-053 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 authorize-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 066 / 069 / 092。后继 `CTR-ITEM-01-094` **不** supersede 本条 inspect-after-checkpoint.prepare leftover-pin。

### CTR-ITEM-01-094 — Runtime Core public effect.inspect leftover-pin after policy.evaluate（01-079）

`WO-ITEM-01-079` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-041 policy.evaluate 之后。不是二次构造。不是 execute。不是 retry。不改 01-034/01-041/01-042/01-052/01-053/01-078 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～093。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-041 policy.evaluate 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～093。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` / `createM3ToolBrokerSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-085`。01-034/01-041/01-042/01-052/01-053 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 prepare-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 093。后继 `CTR-ITEM-01-095` **不** supersede 本条 inspect-after-evaluate leftover-pin。

### CTR-ITEM-01-095 — Runtime Core public effect.inspect leftover-pin after policy.evaluate deny（01-080）

`WO-ITEM-01-080` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-041 policy.evaluate deny 之后。不是二次构造。不是 execute。不是 retry。不改 01-034/01-041/01-052/01-053/01-079 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～094。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-041 policy.evaluate deny 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～094。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-086`。01-034/01-041/01-079 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 allow-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094。后继 `CTR-ITEM-01-096` **不** supersede 本条 inspect-after-evaluate-deny leftover-pin。

### CTR-ITEM-01-096 — Runtime Core public effect.inspect leftover-pin after policy.evaluate ask（01-081）

`WO-ITEM-01-081` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-041 policy.evaluate ask 之后。不是二次构造。不是 execute。不是 retry。不改 01-034/01-041/01-052/01-053/01-079/01-080 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～095。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-041 policy.evaluate ask 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～095。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-087`。01-034/01-041/01-079/01-080 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 allow/deny-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094 / 095。后继 `CTR-ITEM-01-097` **不** supersede 本条 inspect-after-evaluate-ask leftover-pin。

### CTR-ITEM-01-097 — Runtime Core public effect.inspect leftover-pin after policy.evaluate hard-deny（01-082）

`WO-ITEM-01-082` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-041 policy.evaluate hard-deny 之后。不是二次构造。不是 execute。不是 retry。不改 01-034/01-041/01-052/01-079/01-080/01-081 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～096。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-041 policy.evaluate hard-deny 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～096。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-088`。01-034/01-041/01-080/01-081 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 soft-deny-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094 / 095 / 096。后继 `CTR-ITEM-01-098` **不** supersede 本条 inspect-after-evaluate-hard-deny leftover-pin。

### CTR-ITEM-01-098 — Runtime Core public effect.inspect leftover-pin after policy.evaluate default-deny（01-083）

`WO-ITEM-01-083` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-041 policy.evaluate default-deny 之后。不是二次构造。不是 execute。不是 retry。不改 01-034/01-041/01-052/01-079/01-080/01-081/01-082 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～097。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-041 policy.evaluate default-deny 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～097。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-089`。01-034/01-041/01-080/01-082 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 rule-deny-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094 / 095 / 097。后继 `CTR-ITEM-01-099` **不** supersede 本条 inspect-after-evaluate-default-deny leftover-pin。

### CTR-ITEM-01-099 — Runtime Core public effect.inspect leftover-pin after policy.evaluate never-ask-deny（01-084）

`WO-ITEM-01-084` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-041 policy.evaluate never-ask-deny 之后。不是二次构造。不是 execute。不是 retry。不改 01-034/01-041/01-052/01-079/01-080/01-081/01-082/01-083 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～098。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-041 policy.evaluate never-ask-deny 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～098。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-090`。01-034/01-041/01-081/01-083 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 ask-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094 / 096 / 098。后继 `CTR-ITEM-01-100` **不** supersede 本条 inspect-after-evaluate-never-ask-deny leftover-pin。

### CTR-ITEM-01-100 — Runtime Core public effect.inspect leftover-pin after policy.evaluate never-allow（01-085）

`WO-ITEM-01-085` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-041 policy.evaluate never-allow 之后。不是二次构造。不是 execute。不是 retry。不改 01-034/01-041/01-052/01-079/01-080/01-081/01-082/01-083/01-084 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～099。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-041 policy.evaluate never-allow 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～099。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-091`。01-034/01-041/01-079/01-084 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 EVAL-ALLOW-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094 / 099。后继 `CTR-ITEM-01-101` **不** supersede 本条 inspect-after-evaluate-never-allow leftover-pin。

### CTR-ITEM-01-101 — Runtime Core public effect.inspect leftover-pin after policy.evaluate never-deny（01-086）

`WO-ITEM-01-086` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-041 policy.evaluate never-deny 之后。不是二次构造。不是 execute。不是 retry。不改 01-034/01-041/01-052/01-079/01-080/01-084/01-085 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～100。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-041 policy.evaluate never-deny 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～100。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-092`。01-034/01-041/01-080/01-085 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 EVAL-DENY-WINS-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094 / 095 / 100。后继 `CTR-ITEM-01-102` **不** supersede 本条 inspect-after-evaluate-never-deny leftover-pin。

### CTR-ITEM-01-102 — Runtime Core public effect.inspect leftover-pin after policy.evaluate winner-total-order（01-087）

`WO-ITEM-01-087` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-041 policy.evaluate winner-total-order 之后。不是二次构造。不是 execute。不是 retry。不改 01-034/01-041/01-052/01-079/01-080/01-085/01-086 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～101。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-041 policy.evaluate winner-total-order 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～101。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-093`。01-034/01-041/01-079/01-086 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 EVAL-ALLOW-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094 / 100 / 101。后继 `CTR-ITEM-01-103` **不** supersede 本条 inspect-after-evaluate-winner-total-order leftover-pin。

### CTR-ITEM-01-103 — Runtime Core public effect.inspect leftover-pin after policy.evaluate duplicate-collapse（01-088）

`WO-ITEM-01-088` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-041 policy.evaluate duplicate-collapse 之后。不是二次构造。不是 execute。不是 retry。不改 01-034/01-041/01-052/01-079/01-080/01-085/01-086/01-087 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～102。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-041 policy.evaluate duplicate-collapse 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～102。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-094`。01-034/01-041/01-079/01-087 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 EVAL-ALLOW-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094 / 100 / 102。后继 `CTR-ITEM-01-104` **不** supersede 本条 inspect-after-evaluate-duplicate-collapse leftover-pin。

### CTR-ITEM-01-104 — Runtime Core public effect.inspect leftover-pin after policy.evaluate disabled-unmatched（01-089）

`WO-ITEM-01-089` 唯一把 01-034 public `runtime.effect.inspect` leftover-pin 进 01-041 policy.evaluate disabled-unmatched 之后。不是二次构造。不是 execute。不是 retry。不改 01-034/01-041/01-052/01-079/01-080/01-083/01-086/01-087/01-088 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～103。本条 **不** 拥有 CTR-ITEM-10-070 / 071。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-034 public inspect 进 01-041 policy.evaluate disabled-unmatched 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～103。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 CTR-ITEM-10-070 / CTR-ITEM-10-071 / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-095`。01-034/01-041/01-083/01-088 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 EVAL-DEFAULT-DENY-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094 / 098 / 103。后继 `CTR-ITEM-01-105` **不** supersede 本条 inspect-after-evaluate-disabled-unmatched leftover-pin。

### CTR-ITEM-01-105 — Runtime Core public checkpoint.inspect leftover-pin after policy.evaluate allow（01-090）

`WO-ITEM-01-090` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-041 policy.evaluate allow 之后。不是二次构造。不是 execute。不是 retry。不改 01-033/01-041/01-051/01-079/01-089 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～104。本条 **不** 拥有 CTR-ITEM-16 checkpoint inspect 原文。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-041 policy.evaluate allow 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～104。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` / `createM3CheckpointSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 checkpoint inspect / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-096`。01-033/01-041/01-051/01-079 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 checkpoint.prepare-only inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094 / 104。后继 `CTR-ITEM-01-106` **不** supersede 本条 inspect-after-evaluate-allow leftover-pin。

### CTR-ITEM-01-106 — Runtime Core public checkpoint.inspect leftover-pin after policy.evaluate deny（01-091）

`WO-ITEM-01-091` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-041 policy.evaluate deny 之后。不是二次构造。不是 execute。不是 retry。不改 01-033/01-041/01-051/01-079/01-080/01-090 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～105。本条 **不** 拥有 CTR-ITEM-16 checkpoint inspect 原文。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-041 policy.evaluate deny 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～105。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` / `createM3CheckpointSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 checkpoint inspect / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-097`。01-033/01-041/01-051/01-080/01-090 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 EVAL-ALLOW-only checkpoint inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094 / 105。后继 `CTR-ITEM-01-107` **不** supersede 本条 inspect-after-evaluate-deny leftover-pin。

### CTR-ITEM-01-107 — Runtime Core public checkpoint.inspect leftover-pin after policy.evaluate ask（01-092）

`WO-ITEM-01-092` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-041 policy.evaluate ask 之后。不是二次构造。不是 execute。不是 retry。不改 01-033/01-041/01-051/01-079/01-081/01-091 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～106。本条 **不** 拥有 CTR-ITEM-16 checkpoint inspect 原文。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-041 policy.evaluate ask 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～106。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` / `createM3CheckpointSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 checkpoint inspect / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-098`。01-033/01-041/01-051/01-081/01-091 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 EVAL-DENY-WINS-only checkpoint inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094 / 106。后继 `CTR-ITEM-01-108` **不** supersede 本条 inspect-after-evaluate-ask leftover-pin。

### CTR-ITEM-01-108 — Runtime Core public checkpoint.inspect leftover-pin after policy.evaluate hard-deny（01-093）

`WO-ITEM-01-093` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-041 policy.evaluate hard-deny 之后。不是二次构造。不是 execute。不是 retry。不改 01-033/01-041/01-051/01-079/01-082/01-092 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～107。本条 **不** 拥有 CTR-ITEM-16 checkpoint inspect 原文。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-041 policy.evaluate hard-deny 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～107。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` / `createM3CheckpointSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 checkpoint inspect / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-099`。01-033/01-041/01-051/01-082/01-092 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 EVAL-ASK-WINS-only checkpoint inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094 / 107。后继 `CTR-ITEM-01-109` **不** supersede 本条 inspect-after-evaluate-hard-deny leftover-pin。

### CTR-ITEM-01-109 — Runtime Core public checkpoint.inspect leftover-pin after policy.evaluate default-deny（01-094）

`WO-ITEM-01-094` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-041 policy.evaluate default-deny 之后。不是二次构造。不是 execute。不是 retry。不改 01-033/01-041/01-051/01-079/01-083/01-093 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～108。本条 **不** 拥有 CTR-ITEM-16 checkpoint inspect 原文。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-041 policy.evaluate default-deny 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～108。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` / `createM3CheckpointSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 checkpoint inspect / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-100`。01-033/01-041/01-051/01-083/01-093 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 EVAL-HARD-DENY-WINS-only checkpoint inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094 / 108。后继 `CTR-ITEM-01-110` **不** supersede 本条 inspect-after-evaluate-default-deny leftover-pin。

### CTR-ITEM-01-110 — Runtime Core public checkpoint.inspect leftover-pin after policy.evaluate never-ask-deny（01-095）

`WO-ITEM-01-095` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-041 policy.evaluate never-ask-deny 之后。不是二次构造。不是 execute。不是 retry。不改 01-033/01-041/01-051/01-079/01-084/01-094 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～109。本条 **不** 拥有 CTR-ITEM-16 checkpoint inspect 原文。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-041 policy.evaluate never-ask-deny 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～109。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` / `createM3CheckpointSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 checkpoint inspect / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-101`。01-033/01-041/01-051/01-084/01-094 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 EVAL-DEFAULT-DENY-only checkpoint inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094 / 109。后继 `CTR-ITEM-01-111` **不** supersede 本条 inspect-after-evaluate-never-ask-deny leftover-pin。

### CTR-ITEM-01-111 — Runtime Core public checkpoint.inspect leftover-pin after policy.evaluate never-allow（01-096）

`WO-ITEM-01-096` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-041 policy.evaluate never-allow 之后。不是二次构造。不是 execute。不是 retry。不改 01-033/01-041/01-051/01-079/01-085/01-095 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～110。本条 **不** 拥有 CTR-ITEM-16 checkpoint inspect 原文。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-041 policy.evaluate never-allow 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～110。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` / `createM3CheckpointSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 checkpoint inspect / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-102`。01-033/01-041/01-051/01-085/01-095 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 EVAL-NEVER-ASK-DENY-only checkpoint inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094 / 110。后继 `CTR-ITEM-01-112` **不** supersede 本条 inspect-after-evaluate-never-allow leftover-pin。

### CTR-ITEM-01-112 — Runtime Core public checkpoint.inspect leftover-pin after policy.evaluate never-deny（01-097）

`WO-ITEM-01-097` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-041 policy.evaluate never-deny 之后。不是二次构造。不是 execute。不是 retry。不改 01-033/01-041/01-051/01-079/01-086/01-096 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～111。本条 **不** 拥有 CTR-ITEM-16 checkpoint inspect 原文。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-041 policy.evaluate never-deny 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～111。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` / `createM3CheckpointSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 checkpoint inspect / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-103`。01-033/01-041/01-051/01-086/01-096 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 EVAL-NEVER-ALLOW-only checkpoint inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094 / 111。后继 `CTR-ITEM-01-113` **不** supersede 本条 inspect-after-evaluate-never-deny leftover-pin。

### CTR-ITEM-01-113 — Runtime Core public checkpoint.inspect leftover-pin after policy.evaluate winner-total-order（01-098）

`WO-ITEM-01-098` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-041 policy.evaluate winner-total-order 之后。不是二次构造。不是 execute。不是 retry。不改 01-033/01-041/01-051/01-079/01-087/01-097 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～112。本条 **不** 拥有 CTR-ITEM-16 checkpoint inspect 原文。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-041 policy.evaluate winner-total-order 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～112。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` / `createM3CheckpointSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 checkpoint inspect / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-104`。01-033/01-041/01-051/01-087/01-097 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 EVAL-ALLOW-only checkpoint inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094 / 112。后继 `CTR-ITEM-01-114` **不** supersede 本条 inspect-after-evaluate-winner-total-order leftover-pin。

### CTR-ITEM-01-114 — Runtime Core public checkpoint.inspect leftover-pin after policy.evaluate duplicate-collapse（01-099）

`WO-ITEM-01-099` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-041 policy.evaluate duplicate-collapse 之后。不是二次构造。不是 execute。不是 retry。不改 01-033/01-041/01-051/01-079/01-088/01-098 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～113。本条 **不** 拥有 CTR-ITEM-16 checkpoint inspect 原文。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-041 policy.evaluate duplicate-collapse 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～113。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` / `createM3CheckpointSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 checkpoint inspect / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-105`。01-033/01-041/01-051/01-088/01-098 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 EVAL-WINNER-TOTAL-ORDER-only checkpoint inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094 / 113。后继 `CTR-ITEM-01-115` **不** supersede 本条 inspect-after-evaluate-duplicate-collapse leftover-pin。

### CTR-ITEM-01-115 — Runtime Core public checkpoint.inspect leftover-pin after policy.evaluate disabled-unmatched（01-100）

`WO-ITEM-01-100` 唯一把 01-033 public `runtime.checkpoint.inspect` leftover-pin 进 01-041 policy.evaluate disabled-unmatched 之后。不是二次构造。不是 execute。不是 retry。不改 01-033/01-041/01-051/01-079/01-089/01-099 测试。不领取 invoke。不领取 3-key loop activate。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～114。本条 **不** 拥有 CTR-ITEM-16 checkpoint inspect 原文。

- **Surface：** `packages/sdk/src/composition/m3-runtime.ts#createM3RuntimeAttachmentV1`。public 仍只 01-026 `createRuntime`。legal-min 链 leftover-pin 01-033 public inspect 进 01-041 policy.evaluate disabled-unmatched 之后。agent own-keys 仍 leftover-pin CTR-ITEM-01-047。不占用 CTR-ITEM-01-027/040～114。composition 源码构造调用 `createM3PreparedEffectSourceV1(` / `createM3PolicySourceV1(` / `createM3CheckpointSourceV1(` 各恰 1（标识符 import+call 共 2）。不得含 `persistPreparedEffectV1` / `execute(` / `spawn` / `issue(`。
- **输入 / 输出：** attachment 工厂闭集不变。inspect/evaluate 原样透传。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** 透传 checkpoint inspect / 01-041 evaluate。factory `RUNTIME_OPTIONS_INVALID`。gate `RUNTIME_NOT_READY`。inspect 永不 throw。
- **Mock / 消费方：** focused `FX-ITEM-01-106`。01-033/01-041/01-051/01-089/01-099 回归。Memory 不证明 Host。
- **版本：** `1`。legal-min 退回 EVAL-DEFAULT-DENY-only checkpoint inspect、升 execute/retry、二次构造 factory、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-047 / 059 / 067 / 069 / 094 / 114。后继 `CTR-ITEM-01-116` **不** supersede 本条 inspect-after-evaluate-disabled-unmatched leftover-pin。

### CTR-ITEM-01-116 — Runtime Core CASE-09 STARTER_ACTIVATION_CUT_MISMATCH leftover-pin（01-101）

`WO-ITEM-01-101` 唯一把 01-012 CASE-09 leftover-pin 进当时的 `generate-entrypoints --verify-only --json` implemented 闭集。该 WO accepted 时 8 键 ≠ CTR-ITEM-01-007 11-cut，物化前 `STARTER_ACTIVATION_CUT_MISMATCH`；后继 102/103/107 已把 current cut 推进到 exact10，但同一 mismatch 仍因只缺 Artifact 成立。不是制造 11-cut。不是解锁 01-012。不是 execute。不改 01-039/01-040 测试。不领取 invoke。不改 AssembledModuleIdV1。不新增 specifier。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～115。本条 **不** 拥有 CTR-ITEM-01-007 原文。

- **Surface：** `scripts/test-starter-matrix.mjs` CASE-09 activation-cut verifier。public 仍只 01-026 `createRuntime`。legal-min leftover-pin current plan implemented 闭集 vs CTR-ITEM-01-007 11-cut。不占用 CTR-ITEM-01-027/040～115。不得含 `mkdtemp` / `mkdir` / `createEntrypointPlan`。
- **输入 / 输出：** `--fixture FX-ITEM-01-107` → rejected receipt `{schemaVersion,status,code,required,implemented}`。sourceBinding specifier 集仍 8。AssembledModuleIdV1 仍 15。
- **稳定错误：** `STARTER_ACTIVATION_CUT_MISMATCH`、`STARTER_MATRIX_INPUT_INVALID`、`STARTER_MATRIX_PLAN_UNAVAILABLE`、`STARTER_ACTIVATION_CUT_UNEXPECTED_MATCH`。
- **Mock / 消费方：** focused `FX-ITEM-01-107`。01-039/01-040 回归。Memory 不证明 Host。
- **版本：** `1`。制造 11-cut、签发成功 receipt、创建 scratch、升 execute、新增 specifier、改 AssembledModuleIdV1、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-007 / 054 / 055 / 115。本条 **不** 解锁 01-012。后继 `CTR-ITEM-01-117` **不** supersede 本条 CASE-09 leftover-pin。

### CTR-ITEM-01-117 — Runtime Core testing type-only source-binding（01-102）

`WO-ITEM-01-102` 唯一把 `@prologue/sdk/testing` leftover-pin 进 type-only `testing-p0.ts`。implemented 闭集 8→9。不是制造 11-cut。不是解锁 01-012。不是 wrapping MemoryHost value barrel。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～116。本条 **不** 拥有 CTR-ITEM-01-005 原文。

- **Surface：** `packages/sdk/src/testing-p0.ts` + `scripts/generate-entrypoints.mjs` 第九 sourceBinding。public 仍只 01-026 `createRuntime`。AssembledModuleIdV1 仍 15。
- **输入 / 输出：** `/testing` `state=implemented`、payload 恰好 `export * from "./testing-p0.js";\n`。type export exact `CreateMemoryHostP0ApiV1` / `TestingP0PartialV1`。value=[]。
- **稳定错误：** `ENTRYPOINT_SOURCE_BINDING_INVALID`。inspect `{module:"testing"}`=`CAPABILITY_MODULE_UNKNOWN`。
- **Mock / 消费方：** focused `FX-ITEM-01-108`。01-101 CASE-09 回归仍 mismatch。Memory 不证明 Host。
- **版本：** `1`。升 value barrel、制造 11-cut、解锁 01-012、新增 AssembledModuleIdV1 键、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-005 / 116。后继 `CTR-ITEM-01-118` **不** supersede 本条 testing leftover-pin。

### CTR-ITEM-01-118 — Runtime Core host/tauri type-only source-binding（01-103）

`WO-ITEM-01-103` 唯一把 `@prologue/sdk/host/tauri` leftover-pin 进 type-only `host-tauri-p0.ts`。implemented 闭集 9→10。不是制造 11-cut。不是解锁 01-012 / 01-008。不是 wrapping `createTauriHost` value barrel。不是复制 native bundle。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～117。本条 **不** 拥有 CTR-ITEM-01-012 原文。

- **Surface：** `packages/sdk/src/host-tauri-p0.ts` + `scripts/generate-entrypoints.mjs` 第十 sourceBinding。public 仍只 01-026 `createRuntime`。AssembledModuleIdV1 仍 15。
- **输入 / 输出：** `/host/tauri` `state=implemented`、payload 恰好 `export * from "../host-tauri-p0.js";\n`。type export exact `CreateTauriHostP0ApiV1` / `HostTauriP0PartialV1`。value=[]。
- **稳定错误：** `ENTRYPOINT_SOURCE_BINDING_INVALID`。inspect `{module:"host"}`=`CAPABILITY_MODULE_UNKNOWN`。
- **Mock / 消费方：** focused `FX-ITEM-01-109`。01-101 CASE-09 回归仍 mismatch。Memory 不证明 Host。
- **版本：** `1`。升 value barrel、制造 11-cut、解锁 01-012 / 01-008、新增 AssembledModuleIdV1 键、Host command 增量非 0、改产品 `host/tauri.ts` 为 breaking。本条 **不** supersede CTR-ITEM-01-012 / 117。后继 `CTR-ITEM-01-119` **不** supersede 本条 host/tauri leftover-pin。

### CTR-ITEM-01-119 — Runtime Core governance oracle leftover-pin after 10-binding（01-104）

`WO-ITEM-01-104` 唯一把 current 4-binding architecture 与 10-binding API identity leftover-pin 进 `architecture.test.ts` / `api-report.test.ts`。不是制造 11-cut。不是解锁 01-012 / 01-008。不是改产品 generator。不是 wrapping 01-039/01-040 测试。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～118。本条 **不** 拥有 CTR-ITEM-01-002 / 013 / 118 原文。

- **Surface：** `architecture.test.ts` PINS 与 `api-report.test.ts` PLAN/IDENTITY/SOURCE/GRAPH/REPORT/COMPAT digest。public 仍只 01-026 `createRuntime`。
- **输入 / 输出：** 4-binding `planDigest=sha256:8c6bf05a76065c6096432afe11094605c4a748f77663507d31010b22418214e1`；10-binding `planDigest=sha256:60186c73b3627193fc4d77bc7b084021a6b956692c9f0a771ccf7c0a10c7d3ee`、`digest=sha256:056a659da11776a59ed835d1fe718169a938c84243c65471454cf446a6c6150b`、`compatDigest=sha256:59a9313ec2960f02390532af6ced70c34135df16e94978f93d61baf5a83c11c1`。implemented=10；unavailable=11；declarations=31。
- **稳定错误：** 无新产品码。CASE-09 仍 `STARTER_ACTIVATION_CUT_MISMATCH`。
- **Mock / 消费方：** focused `architecture.test.ts` / `api-report.test.ts`。消费 `FX-ITEM-01-003` / `FX-ITEM-01-004`。Memory 不证明 Host。
- **版本：** `1`。制造 11-cut、解锁 01-012 / 01-008、改产品 generator、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-002 / 013 / 118。后继 `CTR-ITEM-01-120` **不** supersede 本条 oracle leftover-pin。

### CTR-ITEM-01-120 — Runtime Core leftover-pin remaining unavailable specifier into governance oracles（01-105）

`WO-ITEM-01-105` 唯一把仍 unavailable 的 `@prologue/sdk/artifact` leftover-pin 进 CASE-007 unavailable-member 与 ADD-04 activate-entrypoint。不是制造 11-cut。不是解锁 01-012 / 01-008。不是实现 artifact facade。不是改产品 generator。Host command 增量=0。不占用 CTR-ITEM-01-027 / 040～119。本条 **不** 拥有 CTR-ITEM-01-119 原文。

- **Surface：** CASE-007 / ADD-04 governance oracle。public 仍只 01-026 `createRuntime`。
- **输入 / 输出：** artifact 仍 unavailable；CASE-007 对 artifact 加 member 仍 `API_REPORT_INVALID`；ADD-04 对 artifact activate+add 仍 `entrypoint_changed` + `added`。
- **稳定错误：** 无新产品码。CASE-09 仍 `STARTER_ACTIVATION_CUT_MISMATCH`。
- **Mock / 消费方：** focused `api-report.test.ts` 与 `FX-ITEM-01-003` ADD-04。Memory 不证明 Host。
- **版本：** `1`。制造 11-cut、解锁 01-012 / 01-008、改产品 generator、Host command 增量非 0 为 breaking。本条 **不** supersede CTR-ITEM-01-119。

### CTR-ITEM-01-121 — Host extended Atomic Store 到 Session base Port 的 composition projection（01-106）

`WO-ITEM-01-106` 恢复 CTR-ITEM-01-040 / 041 已验收的 live Runtime composition，同时保留 `WO-ITEM-02-044` hidden atomic-batch companion。它不改变任一 public/Port Contract，只冻结 extended producer 到 exact base consumer之间的 composition责任。

- **Surface：** `packages/sdk/src/composition/item04-result-resource-application.ts` 两个 production composition factory。每factory恰一个immutable projection const；Session参数exact `Object.freeze({ runtimeIdentity, atomicStore: baseAtomicStore })`，Operation exact追加`leaseStore`，四个atomicStore symbol均解析到对应const且object literal零spread/duplicate/动态property。public/Host/owner surface不变。
- **输入 / 输出：** 输入object Host store可含enumerable或non-enumerable owner-private string/symbol key；composition只closed capture own enumerable data methods `get/list/commit`，绑定原始receiver并输出frozen exact三方法base Port给Session exact decoder与Operation method consumer。function-shaped/null/primitive root拒绝。ResultResource prerequisite bindings由这两个owner支持；内容Store继续从独立`ITEM04_RESULT_RESOURCE_STORE_SOURCE`构造。原始store identity/descriptor保持不变，供后继batch-aware AppData composition消费。
- **稳定错误：** missing/accessor/non-function/non-enumerable base method或descriptor读取失败，在repository与I/O前按现有factory返回 `RUNTIME_OPTIONS_INVALID`；lifecycle现有adapter错误归一化不变。
- **Mock / 消费方：** 两个ITEM-04 production factory dynamic矩阵；TypeChecker门证明immutable projection symbol与frozen exact repository argument shape；Memory Host M2/M3 live composition与ITEM-02 atomic-batch Contract组合回归。Memory不证明Tauri安全。
- **版本：** `1`。删除/暴露batch companion、把extra key交给base owner、放宽Session decoder、改变Operation capture、丢失original receiver、改变public/API/Host/Storage/状态机/错误码为breaking并超出本WO。

### CTR-ITEM-01-122 — RC incremental-cut 与 clean-consumer environment intersection（01-107）

本Contract恢复既有entrypoint/RC/clean consumer调用链，不改变public package或current 10-binding发布cut。它只supersede `CTR-ITEM-01-002` 的legacy-4 exact-pin段与`CTR-ITEM-01-119`的legacy-4 bug-derived generation/plan pins；二者其余语义及119的10-binding/API事实继续有效。完整legacy-4 pins以`WO-ITEM-01-107` §5表为准。

- **Surface：** internal `createEntrypointPlan/emitEntrypoints`、RC fixture→`CleanConsumerRecipe/2`派生，以及clean-consumer recipe/plan/receipt validation；public export、CLI argv、wire schema、staging状态机与stable error闭集不变。
- **输入 / 输出：** accepted `4/5/8/9/10` source-binding cuts产生可被emitter消费的closed plan；unavailable行`sourceRefs=[]`，implemented行恰一条valid canonical ref。修正后的4-cut `generationIdentityDigest=sha256:20fd64b97ef787e1517c7efc1bc79f5401265267bc650c4747a9c07cee842f5c`、`planDigest=sha256:32bf8bd42759ff1b49124fab8e21d16889c5ae36d1a1bdbf6eb91bd0fcbc3705`。current 10-cut仍为`planDigest=sha256:60186c73b3627193fc4d77bc7b084021a6b956692c9f0a771ccf7c0a10c7d3ee`、API `digest=sha256:056a659da11776a59ed835d1fe718169a938c84243c65471454cf446a6c6150b`、`compatDigest=sha256:59a9313ec2960f02390532af6ced70c34135df16e94978f93d61baf5a83c11c1`，implemented=10/unavailable=11/declarations=31。tarball除21对public entrypoint输出外，exact携带package-info、function、model、session、app-data、agent、tool、permissions、testing、host-tauri十组private P0 `.js/.d.ts`依赖；它仍是type-only、non-Tauri-capable cut且tarball无native subtree。
- **环境规则：** `implemented && environments.includes(harnessEnvironment)`→`passed/implemented/null`；implemented但环境不相交→`not_applicable/implemented/ENVIRONMENT_NOT_EXECUTABLE`；unavailable→`not_applicable/unavailable/ENTRYPOINT_SOURCE_UNAVAILABLE`。Node current cut恰9行执行，host/tauri只resolution/typecheck。
- **稳定错误：** 沿用existing Entrypoint/Build/CleanConsumer stable codes与precedence；partial M3 source binding固定`ENTRYPOINT_SOURCE_BINDING_INVALID`；invalid plan/ref、fixture/recipe/observed execution drift仍fail closed；任一Node entry child失败=`CLEAN_CONSUMER_RUNTIME_FAILED`且无receipt。不用更晚fault遮蔽或放宽validator。
- **Mock / 消费方：** independent digest oracle、five-cut真实emitter矩阵、RC2-03 current-cut、RC2-05 exact private P0 dependency closure与unchanged fault/recovery oracles、tracked fixture/example parity、exact-nine child mutation oracle与real repository-external offline installed-package consumer；synthetic test不替代real install。
- **版本：** `1`。current host/tauri仅type-only、non-Tauri-capable且不带native bundle；后继value facade + native bundle满足既有Contract后才能声称Tauri-capable。改变current 10-binding/public/API/wire/state machine、制造11-cut、把Tauri-only当Node passed或unavailable、允许unavailable source ref均为breaking并超出本WO。

### CTR-ITEM-01-123 — canonical Agent Run identity 与 Composable Core 组合门（015-F）

本 Contract 唯一 supersede `CTR-ITEM-01-010` 规则 8、`CTR-ITEM-01-022` 与 `CTR-ITEM-07-018` 中 strategy chain 的旧 `runRef.kind="run"` 字面；其余 registry、resolution、fallback、Core projection 与 Port 行为不变。

- **Surface：** package-internal `resolveStrategiesV1`、`createStrategyCoreGateProjectionV1`、ITEM-07 `resolveExecutionProfileRegistryV1` 与 `FX-ITEM-01-013` conformance；无 public export/API Report变化。
- **输入 / 输出：** ITEM-08 `createAgentRunV1` 签发的 `ExactRef<"agent-run">` + existing registry/request/capability truth → schema-1 receipt/gate/Port locator。旧 `ExactRef<"run">` 在副作用或 Port 调用前 fail closed，不双读、不转译。
- **稳定错误：** resolver/Core gate旧 `run`=`STRATEGY_REGISTRY_INVALID`；ITEM-07旧 `run`=`EXECUTION_PROFILE_INVALID` 且Port调用0；capability unavailable仍返回resolver `ok` + unavailable row、Port `refinementAvailable=false`；wrong Core profile=`STRATEGY_PROFILE_SCOPE_MISMATCH`；mutated gate=`CAPABILITY_COVERAGE_INPUT_INVALID`。不新增错误。
- **Mock / 消费方：** hand-authored `FX-ITEM-01-013` 七case组合门、现有ITEM-01/07 fixtures、ITEM-08 canonical Run factory与07 strategy Port；不构成production Runtime attachment证据。
- **版本：** schema、digest tag、`strategy-resolution` ref revision保持`1`；resolution fingerprint/ref与Core gate `inputDigest`因canonical run kind变化而重锚，registry/hard-boundary/capability truth/Core Profile digest不变。若发现外部持久化receipt或public consumer，必须停止并另做版本迁移。

### CTR-ITEM-01-124 — M2 / M3 milestone truth 与 execution frontier correction（01-108）

本 Contract 只约束 governance / release-state projection。它保留 `CTR-ITEM-24-022/023` direct-gate receipt 的有限结论，不修改 SDK、public/Port、Gate catalog/digest/wire、fixture expected、消费者仓库或 release scope。roadmap 是实时 current stage 与 milestone status 的唯一 owner；GOAL 只保存硬阶段顺序与退出门。

- **Surface：** `GOAL.md` 的阶段原则、roadmap 顶部状态/里程碑表/current note、ITEM-01 README/plan/contract/behavior 与 `WO-ITEM-01-108`；无 SDK export。
- **输入 / 输出：** 输入 GOAL M2/M3 退出门、current direct-gate receipts、24-015/016 明示边界、真实消费者 tracked import/dependency 事实与机械 first-status 计数；输出 roadmap 唯一 `Stage 1 / M2 incomplete` 结论，保留 Node direct gates=`pass`、M2/M3 milestones=`planned`，并把 exact10/exact11 Artifact 裁决保留为 future Stage 3 blocker。
- **稳定错误：** N/A；文档投影无 runtime error。任何把 optional/not-run、source test、Memory Host、clean import 或 in-tree example 升格成完整 milestone 的文本都使本 Contract 不满足。
- **Mock / 消费方：** 调度者与后继 WO 消费该投影；Memory Host、source tests、in-tree examples 与 clean package import 只能保留各自已证明范围，不能替代 Elsewhere、真实 Host/Provider、crash/restart 或 M3 execute/recovery。
- **版本：** `1`。改变硬阶段顺序、M2/M3 退出门、public Contract、release scope 或真实消费者选择必须另行设计并由一骏确认；本切片不做这些改变。

### CTR-ITEM-01-125 — actual-tarball private runtime graph 与 createRuntime Gate 0（01-111）

本 Contract补齐`package-info#createRuntime`已公开但actual RC未携其private runtime graph的发布缺口。它只supersede`CTR-ITEM-01-122`中“十组private P0 `.js/.d.ts`即exact tarball private closure”的陈述；122的10 implemented / 11 unavailable、21 public entrypoints、31 public declarations、plan/API identity、Node九行执行、native absence、wire/staging/error语义全部保留。

- **Surface：** internal RC private-root compiler、public/private output union、SBOM/provenance绑定与existing external clean-consumer root execution；public specifier/export map、CLI argv及artifact wire不变。
- **输入 / 输出：** 先以exact `git rev-parse HEAD`捕获`sourceRevision`，再只以exact read-only `git ls-tree -r -z --full-tree <sourceRevision> -- packages/sdk/src`作为immutable revision-tree authority；initial/final filesystem exact-set parity、identity-bound SDK/TypeScript lib/Tauri declaration bytes与exact root`packages/sdk/src/composition/m2-runtime.ts`→zero-diagnostic exact 546-source graph与546 private JS outputs。与existing 62 public dist outputs path-disjoint union，再加`package.json`形成current exact609-path tarball。repository-external offline installed root调用`createRuntime(Object.freeze({}))`，必须加载完整graph、拒绝stable safe`RUNTIME_OPTIONS_INVALID`且runtime child stdout/stderr为0 bytes，root row才可passed。
- **稳定错误：** builder沿用`BUILD_INPUT_INVALID/PROVENANCE_INCOMPLETE/BUILD_NON_DETERMINISTIC/STAGING_INCOMPLETE`；installed Gate 0沿用`CLEAN_CONSUMER_RUNTIME_FAILED`；public runtime仍产出`RUNTIME_OPTIONS_INVALID`。不新增error或改变precedence。
- **Mock / 消费方：** independent `noEmit` TypeScript graph oracle、RC reproducibility/integrity/SBOM tests、HEAD-tree/filesystem-set与compiler-input identity mutants、经controlled `consumeCandidate` seam真实安装的structurally coherent missing-root/deep tar mutants、import-only/output-canary command mutants、real repository-external offline installed clean consumer。source import、Memory Host或同进程调用不替代actual tarball。
- **版本：** `1`。Private graph固定JS-only，private `.d.ts`、maps、native与unreachable source不打包；public API Report只消费原public output map。本条只在`CTR-ITEM-01-004`的read-only Git child allowlist中增加上述exact `ls-tree <captured sourceRevision>`，不允许mutable `HEAD`或caller tree-ish；BuildInput/SBOM schema不变且不增加第二事实源。改变public/API/10-binding/package/native/runtime状态机、引入第二external declaration或把Gate 0升格为M2/consumer_proven均为breaking并超出本切片。

### CTR-ITEM-01-126 — package-integrity ancestor identity window correction（01-112）

本 Contract只窄化filesystem input binding中“目录身份”的定义与leaf read mechanism：accepted `CTR-ITEM-01-003`、`WO-ITEM-01-005` §4.2与`WO-ITEM-01-021`的report、rule、error、redaction和final reread全部保留。`WO-ITEM-01-112`已accepted；`WO-ITEM-01-111`剩余RC2-10不属于本条。

- **Surface：** existing `inspectPackage({tarballPath,vendorRegistryPath,dependencyPolicyPath})`与CLI；不新增export、argv、report字段、test-only production seam或第二scanner owner。允许的测试改动只发生在既有test-owned scanner sandbox shim。
- **比较点与字段表：** 生产只允许一个role-aware comparator，必须用于`snapshotComponents`每一级（含filesystem root）、`rootState`/`verifyInputWindow`仓库根、capture与final window的pre/post重验。禁止保留全字段`sameSnapshot`作为生产比较。Role由snapshot时的`lstat.isDirectory()`/`lstat.isFile()`决定，可继续用`PathSnapshot.leaf`布尔，不新增wire字段。目录身份 = ordered absolute path + directory role + `dev/ino` + exact `mode`；禁止比较目录`size/mtimeNs/ctimeNs`。`RootSnapshot`一律按directory identity比较并忽略已存储的size/mtime/ctime。Leaf身份 = absolute path + regular-file role + `dev/ino/mode/size/mtimeNs/ctimeNs`。fstat侧用open的path + `isFile()` + bigint字段填进同一个leaf identity比较。四input leaf互alias仍只用`(dev,ino)`。
- **Leaf bind：** `fs.open(path,"r")` → pre `fstat`必须等于captured leaf → 只分配declared-size buffer → positional exact read → offset=`declaredSize`的1-byte EOF probe且`bytesRead===0` → post `fstat`必须等于pre且仍等于captured leaf → 显式close。禁止`fs.readFile`、`handle.readFile()`或path-based `fs.stat`充当leaf bind。close失败即使bytes已读完也不得返回report。
- **输入 / 输出：** 四个canonical fixed input path。无关ancestor sibling churn（tarball parent、fixed-input中间祖先、仓库根目录本身）不属于input drift。FD可见替换必须夹心`native.open`：open前换成替换对象，open返回后、pre-fstat前恢复原path；因此`fstat(FD)`≠captured leaf，即使path已恢复。祖先entry-only restore不得构成input drift。输出仍是fresh deep-frozen `PackageIntegrityReport/1`。
- **稳定错误：** 沿用`SCANNER_UNAVAILABLE`与closed `causeRef`。对该path第一次handle bind（capture）可见的故障映射`input|package-truth|dependency-policy|vendor-ledger`；只对第二次bind（final window）可见的故障映射`input-window`；`retryable=false`，不得泄漏path、body、errno或stack。Short read、同一inode growth、EOF/close fault、symlink/special、parent/leaf object replacement与final reread drift都不得返回partial report或finding。
- **Mock / 消费方：** 22个现有`PI2-*` case名称与14-id LIFE总账不变。新覆盖进`PI2-FS-001`/`PI2-LIFE-001`：三类churn、`native.open`夹心FD swap、祖先entry-only restore、handle short/growth/close-fault。LIFE外五个mutant不得加入`MUTANT_IDS`、不得`expectMutantPasses`/`markMutantKilled`：`restore-directory-size-mtime-ctime`（churn上过严失败，causeRef为capture或`input-window`）、`drop-directory-ino`（parent inode替换）、`drop-directory-mode`（同inode chmod）、`skip-post-fstat`（读后对已打开inode chmod/utimes）、`path-based-read`（lstat→open same-bytes new-inode夹心）。删除`drop-directory-dev`/`skip-pre-fstat`/`skip-post-realpath`。shim必须instrument `open`/`FileHandle.stat`/positional `read`/`close`，继续export `readFile`给`cli-read-before-argv`，并用bind ordinal区分capture与window。既有`skip-final-reread`必须用第二次bind夹心swap杀死。RC builder、release staging、CI、ITEM-30与`WO-ITEM-01-111`继续消费同一production surface。不得用retry、sleep或quiet-period规避窗口。
- **版本：** report/policy schema仍`1`，design anchor仍`package-integrity-v2-current`；相同immutable inputs的report bytes/digest、四deny rule、policy/VENDOR/package binding与CLI wire不变。本条只supersede directory component metadata identity与leaf read mechanism。Node没有dirfd-relative `openat` topology lock，因此所有checkpoint之间瞬时替换又恢复且actual opened leaf object未变的hostile parent ABA仍是caller topology precondition，不伪称已检测。若需要native helper、public error/report字段、retry policy或第五个owner，必须另行设计。

### CTR-ITEM-01-127 — M2 外部消费者证明（01-109）

本 Contract 只冻结 M2 真实消费者证明的授权、工作副本与观察边界。它消费 `CTR-ITEM-01-040` 的 public composition 与 `CTR-ITEM-01-125` 的 Gate 0 tarball，不修改 SDK public/Port、package、API Report 或 GOAL 退出门。`CTR-ITEM-01-124` 的 Stage 1 / M2 incomplete 投影保持。`WO-ITEM-01-109` 设计状态=`ready`，执行状态=`done`（授权已闭合；含 03-045 的 620-path VERIFIED identity 已只读 persist+同库 recover；四 facade `ready+facadeBound:true`；空 catalog purpose=`MODEL_RESOLUTION_AMBIGUOUS`、exact=`MODEL_REF_STALE`、`functions.run`=`MODEL_RESOLUTION_FAILED`/`MODEL_REF_STALE`；Host/Provider smoke=`not_run`）。

- **Surface：** `ConsumerOwnerAuthorization/1` closed decode、临时 detached worktree、授权 write-set 内的 Elsewhere 最小两文件，以及 ITEM-01 状态文档。无新的 SDK export、argv、error code、API Report 成员或 package 路径。
- **输入 / 输出：** 输入是由一骏发出的 closed 五键 authorization。必须 in-memory-first：own enumerable 恰好 `schemaVersion=1`（非 `-0`）、string `repository`、40/64 位小写 hex `exactRevision`、非空相对 POSIX `writeSet`、带时区且未过期的 `expiry`。这四步通过之前禁止任何消费者 path/git/fs I/O。通过后再比较 `realpath(repository) !== realpath(Prologue)`，并只消费与 Gate 0 相同的已 VERIFIED tarball identity（只读、不重建）。输出是 scratch worktree 上的公开调用观察，或 ITEM-01 owner-gap 观察记录。空授权、字段漂移、live checkout 写入、`.env`/Keychain/未跟踪文件读取或 write-set 外跟踪文件修改的输出都必须是零 live-consumer 副作用。
- **稳定错误：** 不新增 public error。空对象继续 `RUNTIME_OPTIONS_INVALID`（Gate 0，属 `CTR-ITEM-01-125`）。授权无效或越权使本切片 fail closed 并保持执行 `blocked`。五键对象不授予 env/secret/Host/Provider 能力；本条 smoke 默认 `not_run`。产品缺口沿用各 owner 闭集错误；Host value factory 缺失、`facadeBound:false` 或 type-only leftover-pin 都不是本条可在 ITEM-01 内修复的错误，只记观察记录，不 JIT 其他 WO。
- **Mock / 消费方：** 只承认授权 revision 的 Elsewhere 工作副本 + 真实 tarball + shipped `createRuntime`。Memory Host、`@prologue/sdk/testing` value barrel、in-tree `examples/**`、source test、OBS Node mandatory `pass` 与 Gate 0 都不是本条消费方证据。FlyLeaf 不是本条冻结消费者。
- **版本：** `1`。改变冻结消费者、授权字段、允许 live checkout、把 Gate 0 / OBS / `not_run` / Memory Host 升格为 M2 complete，或把 Host/facade 产品实现并进 01-109 allowlist，均为 breaking，必须另行设计并由一骏确认。历史 Elsewhere freeze SHA `690b87a1` 与 ITEM-30 lock 都不是本条执行 revision。本条永不把 M2/M3 milestone 标 completed。`WO-ITEM-01-109` 现 `ready/done/accepted`：含 03-045 的 620-path 只读 persist+recover 空 catalog 正码已到；Host/Provider smoke 仍 `not_run`；M2 仍 `planned`。

### CTR-ITEM-01-128 — Durable Gate 0 VERIFIED candidate（01-113）

本 Contract 只冻结 01-111 已验收 Gate 0 builder 的 durable caller-owned staging。它不修改 builder CLI/语义、locator schema、609 计数或 01-109 授权边界。`CTR-ITEM-01-125` 仍拥有 tarball 内容与 Gate 0 `createRuntime({})` 拒绝；本条只要求该 identity 在 CLI 返回后仍可读，直到 caller 删除 scratch。

- **Surface：** existing `scripts/build-sdk-rc.mjs --scratch --build-id`、external scratch 的 `staging/<buildId>/` layout、ITEM-01 状态文档中的 identity 记录。无新 SDK export。
- **输入 / 输出：** 输入 current HEAD + 合法 external scratch + buildId `item-01-113-gate0`。输出 VERIFIED staging：tarball exact 609 paths、existing locator `schemaVersion=1`、SBOM/manifest/VERIFIED。01-109 只读消费。51-path 包、仓库内 scratch、第二 locator 或 01-109 内重建都不是本条输出。
- **稳定错误：** 沿用 builder 的 `BUILD_INPUT_INVALID` / `PROVENANCE_INCOMPLETE` / `STAGING_INCOMPLETE` / `BUILD_NON_DETERMINISTIC`。不新增 public error。
- **Mock / 消费方：** 01-109 授权 Elsewhere worktree。测试 mkdtemp 可证明 shipped `buildSdkRc` 返回后文件仍在，但不能单独替代 durable caller-owned identity。
- **版本：** `1`。改变 609、locator schema、允许把 tarball 提交进 git 或让 01-109 重建均为 breaking。

### CTR-ITEM-01-129 — Public host/tauri createTauriHost value（01-114）

本 Contract 只冻结 `@prologue/sdk/host/tauri` 从 01-103 type-only leftover-pin 接到 public value `createTauriHost`。产品 adapter 仍属 ITEM-02。`CTR-ITEM-01-118` 的 **public specifier value=[] / p0 payload** 被 supersede；p0 文件与 01-103 表面测试继续钉 type-only p0 本身。不制造 11-cut，不解锁 01-012。

- **Surface：** ITEM-01 `packages/sdk/src/host-tauri-value.ts`、entrypoint overlay / sourceBinding、API Report member `createTauriHost` kind=value。无新 specifier。无 Host command。
- **输入 / 输出：** 无参 `createTauriHost()`。payload 恰好 `export { createTauriHost } from "../host-tauri-value.js";\n`。binding owner=`ITEM-01` path=`packages/sdk/src/host-tauri-value.ts`。value 文件用 `createRuntime` 同款动态 import 加载 `./host/tauri/adapter.js`，使 public 编译图不包含 adapter。
- **稳定错误：** overlay/binding 漂移=`ENTRYPOINT_SOURCE_BINDING_INVALID`。inspect `{module:"host"}` 仍 `CAPABILITY_MODULE_UNKNOWN`。不新增 public error。
- **Mock / 消费方：** 01-109 授权 Elsewhere worktree。Memory Host 不是本条证据。
- **版本：** `3`。把 binding 指到 overlay 同路径、静态 import adapter、改 adapter 业务、Host command 增量非 0 或宣布 M2 complete 均为 breaking。本条 additive 把 private compile 第二 root 定为 `host/tauri/adapter.ts`，private JS 546→551，tarball 609→614；这 supersede CTR-ITEM-01-125 的 exact-546-only 闭集，不改 Gate 0 `createRuntime({})` 拒绝。exact-551/614 闭集由 `CTR-ITEM-01-130` additive supersede。

### CTR-ITEM-01-130 — Private runtime graph retarget after Model catalog composition（01-115）

本 Contract 只冻结 03-044 组装 catalog/Resolution 后 private compile 图的闭集计数。两 root 仍是 `composition/m2-runtime.ts` + `host/tauri/adapter.ts`。产品 adapter 业务仍属 ITEM-03/ITEM-02。01-109 仍禁止重建。

- **Surface：** existing `scripts/build-sdk-rc.mjs` 的 `PRIVATE_RUNTIME_SOURCE_COUNT` / `PACKAGE_FILE_COUNT` 与 focused Gate 0 测试。无新 SDK export、specifier、Host command。
- **输入 / 输出：** current HEAD（含 03-044）+ 合法 external scratch → VERIFIED staging：private 源/JS exact 557；tarball exact 620 paths；integrity `passed=true` findings=`[]`；locator `schemaVersion=1`。clean-consumer typecheck 使用 `typeof TauriHost.createTauriHost`，不得引用 `HostTauriP0PartialV1`。551/614 旧 identity 不得冒充含 044。
- **稳定错误：** 沿用 `PROVENANCE_INCOMPLETE` / `STAGING_INCOMPLETE` / `BUILD_INPUT_INVALID` / `BUILD_NON_DETERMINISTIC`。Gate 0 空对象仍 `RUNTIME_OPTIONS_INVALID`。不新增 public error。
- **Mock / 消费方：** 01-109 授权 Elsewhere worktree。Memory Host / in-tree example 不是本条证据。
- **版本：** `1`。改回 551/614、允许 01-109 重建、提交 tarball 进 git 或宣布 M2 complete 均为 breaking。本条 additive supersede CTR-ITEM-01-129 的 exact-551/614 闭集，不改两 root，不改 Gate 0 拒绝。exact-557/620 闭集由 `CTR-ITEM-01-131` additive supersede。

### CTR-ITEM-01-131 — Private runtime graph retarget after createOpenAIProvider（01-116）

本 Contract 只冻结 03-049 leftover-pin `createOpenAIProvider` 后 private compile 图的闭集计数。两 root 仍是 `composition/m2-runtime.ts` + `host/tauri/adapter.ts`。产品 adapter 业务仍属 ITEM-03。01-109 仍禁止重建。

- **Surface：** existing `scripts/build-sdk-rc.mjs` 的 `PRIVATE_RUNTIME_SOURCE_COUNT` / `PACKAGE_FILE_COUNT` 与 focused Gate 0 测试。无新 SDK export、specifier、Host command。
- **输入 / 输出：** current HEAD（含 03-049）+ 合法 external scratch → VERIFIED staging：private 源/JS exact 559；tarball exact 622 paths；含 `package/dist/model/adapters/openai.js` 与 `openai-chat-completions-core.js`；integrity `passed=true` findings=`[]`；locator `schemaVersion=1`。557/620 旧 identity 不得冒充含 049。
- **稳定错误：** 沿用 `PROVENANCE_INCOMPLETE` / `STAGING_INCOMPLETE` / `BUILD_INPUT_INVALID` / `BUILD_NON_DETERMINISTIC`。Gate 0 空对象仍 `RUNTIME_OPTIONS_INVALID`。不新增 public error。
- **Mock / 消费方：** persist 授权 Elsewhere worktree。Memory Host / in-tree example 不是本条证据。
- **版本：** `1`。改回 557/620、允许 01-109 重建、提交 tarball 进 git 或宣布 M2 complete 均为 breaking。本条 additive supersede CTR-ITEM-01-130 的 exact-557/620 闭集，不改两 root，不改 Gate 0 拒绝。
