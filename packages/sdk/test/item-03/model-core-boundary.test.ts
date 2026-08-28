import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

type ModuleReference = Readonly<{
  specifier: string | null;
  syntax: "dynamic-import" | "export-from" | "import" | "import-equals" | "import-type" | "require" | "require-alias";
}>;

type ResolvedEdge = ModuleReference & Readonly<{ fromFile: string; resolvedFile: string | null }>;

const SDK_SOURCE = fileURLToPath(new URL("../../src/", import.meta.url));
const FUNCTION_SOURCE = path.join(SDK_SOURCE, "function");
const MODEL_SOURCE = path.join(SDK_SOURCE, "model");
const MODEL_CORE = path.join(MODEL_SOURCE, "core");
const MODEL_CORE_INDEX = path.join(MODEL_CORE, "index.ts");
const MODEL_CATALOG_ADAPTER = path.join(MODEL_SOURCE, "adapters/model-catalog-admin-registration.ts");
const PROVIDER_REGISTRY_ADAPTER = path.join(MODEL_SOURCE, "adapters/provider-adapter-registry.ts");
const RESOLUTION_FREEZE_ADAPTER = path.join(MODEL_SOURCE, "adapters/model-resolution-freeze.ts");
const RESOLUTION_CREDENTIAL_ADAPTER = path.join(MODEL_SOURCE, "adapters/model-resolution-credential.ts");
const RESOLUTION_DOMAIN = path.join(MODEL_CORE, "domain/resolution.ts");
const RESOLUTION_APPLICATION = path.join(MODEL_CORE, "application/resolve-model.ts");
const RESOLUTION_PORT = path.join(MODEL_CORE, "ports/model-resolution.ts");
const MODEL_CALL_APPLICATION = path.join(MODEL_CORE, "application/call-model.ts");
const MODEL_CALL_PORT = path.join(MODEL_CORE, "ports/model-call.ts");
const MODEL_NETWORK_HOST_PORT = path.join(MODEL_CORE, "ports/model-network-host.ts");
const M2_MODEL_CALL_SOURCE = path.join(MODEL_SOURCE, "adapters/m2-model-call-source.ts");
const M2_MODEL_CALL_SCHEMA_RESOLUTION = path.join(
  MODEL_SOURCE,
  "adapters/m2-model-call-schema-resolution.ts",
);
const CREDENTIAL_REGISTRATION = path.join(
  MODEL_SOURCE,
  "adapters/credential-admin-registration.ts",
);
const CREDENTIAL_CONFORMANCE = path.join(
  MODEL_SOURCE,
  "testing/credential-admin-conformance.ts",
);
const CREDENTIAL_DOMAIN = path.join(MODEL_CORE, "domain/credential.ts");
const CREDENTIAL_APPLICATION = path.join(MODEL_CORE, "application/credential-admin.ts");
const CREDENTIAL_ADMIN_PORT = path.join(MODEL_CORE, "ports/credential-admin.ts");
const CREDENTIAL_HOST_PORT = path.join(MODEL_CORE, "ports/credential-host.ts");
const CREDENTIAL_HOST_ADAPTER = path.join(MODEL_SOURCE, "adapters/credential-host-tauri.ts");
const KERNEL_CORE = path.join(SDK_SOURCE, "kernel/core");
const KERNEL_CORE_INDEX = path.join(KERNEL_CORE, "index.ts");
const KERNEL_SECRET_INGRESS = path.join(KERNEL_CORE, "domain/secret-ingress.ts");
const KERNEL_IDENTITY = path.join(SDK_SOURCE, "kernel/identity.ts");
const KERNEL_SHA256 = path.join(SDK_SOURCE, "kernel/sha256.ts");
const KERNEL_CANONICAL_JSON = path.join(SDK_SOURCE, "kernel/canonical-json.ts");
const KERNEL_MODEL_INPUT = path.join(SDK_SOURCE, "kernel/model-input.ts");
const KERNEL_CONTRACT_SCHEMA = path.join(SDK_SOURCE, "kernel/contract-schema.ts");
const ADMIN_CORE_INDEX = path.join(SDK_SOURCE, "admin/core/index.ts");
const PROVIDER_CANONICAL = path.join(MODEL_CORE, "domain/canonical-model.ts");
const PROVIDER_ADAPTER_PORT = path.join(MODEL_CORE, "ports/provider-adapter.ts");
const PROVIDER_REGISTRY_PORT = path.join(MODEL_CORE, "ports/provider-adapter-registry.ts");
const PROVIDER_CORE_TARGETS = Object.freeze([
  PROVIDER_CANONICAL,
  PROVIDER_ADAPTER_PORT,
  PROVIDER_REGISTRY_PORT,
]);
const ITEM_TEST_SOURCE = fileURLToPath(new URL("./", import.meta.url));
const RESOLUTION_ADAPTER_TEST = path.join(ITEM_TEST_SOURCE, "model-resolution-adapters.test.ts");
const DIRECT_TESTS = [
  "model-core-boundary.test.ts",
  "provider-contract.test.ts",
  "openai-adapter.test.ts",
  "anthropic-adapter.test.ts",
  "openai-compatible-adapter.test.ts",
  "model-resolution.test.ts",
  "model-resolution-adapters.test.ts",
  "model-resolution-p0-api.test.ts",
  "model-call-dispatch.test.ts",
  "model-call-core.typecheck.ts",
  "model-call-p0-api.test.ts",
  "model-network-host-port.test.ts",
  "prepared-attempt-request-prepare.test.ts",
  "prepared-attempt-intent-network-prepare.test.ts",
  "prepared-attempt-intent-profile-prepare.test.ts",
  "prepared-attempt-network-host-prepare.test.ts",
].map((relative) => path.join(ITEM_TEST_SOURCE, relative));
const LEGACY_FILES = [
  "model/admin-registration.ts",
  "model/domain/credential.ts",
  "model/application/credential-admin.ts",
  "model/ports/credential-admin.ts",
  "model/ports/credential-host.ts",
  "model/domain/model.ts",
  "model/domain/provider.ts",
  "model/application/model-admin.ts",
  "model/ports/model-admin.ts",
  "model/domain/canonical-model.ts",
  "model/ports/provider-adapter.ts",
  "model/application/provider-adapter-registry.ts",
  "model/domain/resolution.ts",
  "model/application/resolve-model.ts",
  "model/application/resolution-receipt.ts",
  "model/application/call-model.ts",
  "model/ports/model-network-host-port.ts",
].map((relative) => path.join(SDK_SOURCE, relative));
const PROVIDER_LEGACY_SPECIFIER_SUFFIXES = Object.freeze([
  "/domain/canonical-model",
  "/ports/provider-adapter",
  "/application/provider-adapter-registry",
]);
const RESOLUTION_OPTIONS: ts.CompilerOptions = {
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  target: ts.ScriptTarget.ES2024,
};
const RESOLUTION_LEGACY_SPECIFIER_SUFFIXES = Object.freeze([
  "/domain/resolution",
  "/application/resolve-model",
  "/application/resolution-receipt",
]);
const MODEL_CALL_LEGACY_SPECIFIER_SUFFIXES = Object.freeze([
  "/application/call-model",
  "/ports/model-network-host-port",
]);
const MODEL_PRIMITIVE_LEGACY_RELATIVE_FILES = Object.freeze([
  "model/domain/frozen-model-tools.ts",
  "model/domain/model-call.ts",
  "model/domain/model-input-intent.ts",
  "model/domain/resolved-model-input.ts",
  "model/domain/reasoning-effort.ts",
  "model/domain/timeouts.ts",
  "model/domain/availability.ts",
  "model/application/resolve-model-input.ts",
  "model/application/structured-output-service.ts",
  "model/ports/result-resource-model-input.ts",
]);
const MODEL_PRIMITIVE_LEGACY_FILES = MODEL_PRIMITIVE_LEGACY_RELATIVE_FILES
  .map((relative) => path.join(SDK_SOURCE, relative));
const MODEL_PRIMITIVE_LEGACY_SPECIFIER_SUFFIXES = MODEL_PRIMITIVE_LEGACY_RELATIVE_FILES
  .map((relative) => `/${relative.replace(/^model\//, "").replace(/\.ts$/, "")}`);
const MODEL_PRIMITIVE_CORE_TARGETS = Object.freeze([
  path.join(MODEL_CORE, "domain/frozen-model-tools.ts"),
  path.join(MODEL_CORE, "domain/model-call.ts"),
  path.join(MODEL_CORE, "domain/model-input-intent.ts"),
  path.join(MODEL_CORE, "domain/resolved-model-input.ts"),
  path.join(MODEL_CORE, "domain/reasoning-effort.ts"),
  path.join(MODEL_CORE, "domain/timeouts.ts"),
  path.join(MODEL_CORE, "application/resolve-model-input.ts"),
  path.join(MODEL_CORE, "ports/result-resource-model-input.ts"),
]);
const MODEL_PRIMITIVE_EXTENSION_TARGETS = Object.freeze([
  path.join(MODEL_SOURCE, "extensions/availability/domain/availability.ts"),
  path.join(
    MODEL_SOURCE,
    "extensions/structured-output/application/structured-output-service.ts",
  ),
]);
const MODEL_PRIMITIVE_TARGETS = Object.freeze([
  ...MODEL_PRIMITIVE_CORE_TARGETS,
  ...MODEL_PRIMITIVE_EXTENSION_TARGETS,
]);
const MODEL_TIMEOUT_PRODUCTION_CONSUMERS = Object.freeze([
  path.join(MODEL_CORE, "domain/network-request-digest.ts"),
  path.join(MODEL_CORE, "domain/prepared-attempt-execute-intent-bound.ts"),
  path.join(MODEL_CORE, "domain/prepared-attempt-model-call.ts"),
]);
const MODEL_CORE_DOMAIN_MODEL = path.join(MODEL_CORE, "domain/model.ts");
const SDK_TEST_SOURCE = path.resolve(SDK_SOURCE, "../test");
const NETWORK_PREPARATION_DOMAIN_NAMES = Object.freeze([
  "dispatch-prepare-intent",
  "dispatch-route-auth-intent",
  "dispatch-route-header-intent",
  "dispatch-route-intent",
  "dispatch-route-profile-intent",
  "network-dispatch-fingerprint",
  "network-guard-digest",
  "network-preparation-digests",
  "network-preparation-receipt-digest",
  "network-request-digest",
  "prepared-attempt-execute-intent-bound",
  "prepared-attempt-execute-intent",
  "prepared-attempt-model-call",
] as const);
const NETWORK_PREPARATION_ADAPTER_NAMES = Object.freeze([
  "dispatch-prepare",
  "dispatch-route-auth-prepare",
  "dispatch-route-header-prepare",
  "dispatch-route-prepare",
  "dispatch-route-profile-prepare",
  "prepared-attempt-intent-network-prepare",
  "prepared-attempt-intent-profile-prepare",
  "prepared-attempt-network-host-prepare",
  "prepared-attempt-request-prepare",
] as const);
const NETWORK_PREPARATION_LEGACY_FILES = Object.freeze([
  ...NETWORK_PREPARATION_DOMAIN_NAMES.map((name) => path.join(MODEL_SOURCE, `domain/${name}.ts`)),
  ...NETWORK_PREPARATION_ADAPTER_NAMES.map((name) => path.join(MODEL_SOURCE, `application/${name}.ts`)),
  path.join(MODEL_SOURCE, "ports/network-host.ts"),
  path.join(MODEL_SOURCE, "ports/network-host-inspect.ts"),
  path.join(MODEL_SOURCE, "ports/network-host-cancel.ts"),
]);
const NETWORK_PREPARATION_CORE_TARGETS = Object.freeze([
  ...NETWORK_PREPARATION_DOMAIN_NAMES.map((name) => path.join(MODEL_CORE, `domain/${name}.ts`)),
  path.join(MODEL_CORE, "ports/model-network-preparation.ts"),
]);
const NETWORK_PREPARATION_ADAPTER_TARGETS = Object.freeze([
  ...NETWORK_PREPARATION_ADAPTER_NAMES.map((name) =>
    path.join(MODEL_SOURCE, `adapters/network-preparation/${name}.ts`)
  ),
  path.join(MODEL_SOURCE, "adapters/network-preparation/host-prepare.ts"),
  path.join(MODEL_SOURCE, "adapters/network-preparation/host-inspect.ts"),
  path.join(MODEL_SOURCE, "adapters/network-preparation/host-cancel.ts"),
]);
const NETWORK_PREPARATION_TARGETS = Object.freeze([
  ...NETWORK_PREPARATION_CORE_TARGETS,
  ...NETWORK_PREPARATION_ADAPTER_TARGETS,
]);
const NETWORK_PREPARATION_EXACT_REF_TARGETS = Object.freeze([
  path.join(MODEL_CORE, "domain/network-dispatch-fingerprint.ts"),
  path.join(MODEL_CORE, "domain/network-guard-digest.ts"),
  path.join(MODEL_CORE, "domain/network-preparation-receipt-digest.ts"),
  path.join(MODEL_CORE, "domain/network-request-digest.ts"),
  path.join(MODEL_CORE, "domain/prepared-attempt-model-call.ts"),
  path.join(MODEL_CORE, "domain/prepared-attempt-execute-intent-bound.ts"),
  path.join(MODEL_SOURCE, "adapters/network-preparation/host-inspect.ts"),
  path.join(MODEL_SOURCE, "adapters/network-preparation/host-cancel.ts"),
]);
const NETWORK_PREPARATION_DIGEST_TARGETS = Object.freeze([
  path.join(MODEL_CORE, "domain/network-dispatch-fingerprint.ts"),
  path.join(MODEL_CORE, "domain/network-guard-digest.ts"),
  path.join(MODEL_CORE, "domain/network-preparation-receipt-digest.ts"),
  path.join(MODEL_CORE, "domain/network-request-digest.ts"),
]);
const NETWORK_PREPARATION_KERNEL_ALLOWLIST = new Map<string, ReadonlySet<string>>([
  ...NETWORK_PREPARATION_CORE_TARGETS.map((target) => [target, new Set<string>()] as const),
  [NETWORK_PREPARATION_CORE_TARGETS[5]!, new Set([
    KERNEL_CORE_INDEX,
    KERNEL_CANONICAL_JSON,
    KERNEL_SHA256,
  ])],
  [NETWORK_PREPARATION_CORE_TARGETS[6]!, new Set([
    KERNEL_CORE_INDEX,
    KERNEL_CANONICAL_JSON,
    KERNEL_SHA256,
  ])],
  [NETWORK_PREPARATION_CORE_TARGETS[7]!, new Set([
    NETWORK_PREPARATION_CORE_TARGETS[6]!,
    NETWORK_PREPARATION_CORE_TARGETS[8]!,
    NETWORK_PREPARATION_CORE_TARGETS[9]!,
  ])],
  [NETWORK_PREPARATION_CORE_TARGETS[8]!, new Set([
    KERNEL_CORE_INDEX,
    KERNEL_CANONICAL_JSON,
    KERNEL_SHA256,
  ])],
  [NETWORK_PREPARATION_CORE_TARGETS[9]!, new Set([
    KERNEL_CORE_INDEX,
    KERNEL_CANONICAL_JSON,
    KERNEL_SHA256,
    path.join(MODEL_CORE, "domain/timeouts.ts"),
  ])],
  [NETWORK_PREPARATION_CORE_TARGETS[10]!, new Set([
    KERNEL_CORE_INDEX,
    KERNEL_IDENTITY,
    NETWORK_PREPARATION_CORE_TARGETS[11]!,
    path.join(MODEL_CORE, "domain/timeouts.ts"),
  ])],
  [NETWORK_PREPARATION_CORE_TARGETS[12]!, new Set([
    KERNEL_CORE_INDEX,
    path.join(MODEL_CORE, "domain/timeouts.ts"),
  ])],
  [NETWORK_PREPARATION_CORE_TARGETS[13]!, new Set([
    NETWORK_PREPARATION_CORE_TARGETS[4]!,
  ])],
]);
const NETWORK_PREPARATION_INDEX_EXPORTS = new Map<string, readonly string[]>([
  [NETWORK_PREPARATION_CORE_TARGETS[0]!, [
    "ModelDispatchPrepareIntentResultV1",
    "ModelDispatchPrepareIntentValueV1",
    "compileModelDispatchPrepareIntentV1",
  ]],
  [NETWORK_PREPARATION_CORE_TARGETS[1]!, [
    "ModelDispatchRouteAuthIntentResultV1",
    "ModelDispatchRouteAuthIntentValueV1",
    "ModelDispatchRouteAuthKeyV1",
    "ModelDispatchRouteAuthSchemeV1",
    "compileModelDispatchRouteAuthIntentV1",
  ]],
  [NETWORK_PREPARATION_CORE_TARGETS[2]!, [
    "ModelDispatchRouteHeaderAuthSchemeV1",
    "ModelDispatchRouteHeaderIntentResultV1",
    "ModelDispatchRouteHeaderIntentValueV1",
    "ModelDispatchRouteHeaderKeyV1",
    "compileModelDispatchRouteHeaderIntentV1",
  ]],
  [NETWORK_PREPARATION_CORE_TARGETS[3]!, [
    "ModelDispatchRouteIntentResultV1",
    "ModelDispatchRouteIntentValueV1",
    "ModelDispatchRouteKeyV1",
    "compileModelDispatchRouteIntentV1",
  ]],
  [NETWORK_PREPARATION_CORE_TARGETS[4]!, [
    "ModelDispatchRouteProfileAuthSchemeV1",
    "ModelDispatchRouteProfileIntentResultV1",
    "ModelDispatchRouteProfileIntentValueV1",
    "ModelDispatchRouteProfileKeyV1",
    "ModelDispatchRouteProfileRefV1",
    "compileModelDispatchRouteProfileIntentV1",
  ]],
  [NETWORK_PREPARATION_CORE_TARGETS[5]!, [
    "ModelNetworkDispatchFingerprintResultV1",
    "ModelNetworkDispatchFingerprintValueV1",
    "computeModelNetworkDispatchFingerprintV1",
  ]],
  [NETWORK_PREPARATION_CORE_TARGETS[6]!, [
    "ModelNetworkGuardDigestResultV1",
    "ModelNetworkGuardDigestValueV1",
    "computeModelNetworkGuardDigestV1",
  ]],
  [NETWORK_PREPARATION_CORE_TARGETS[7]!, [
    "ModelNetworkPreparationDigestsResultV1",
    "ModelNetworkPreparationDigestsValueV1",
    "computeModelNetworkPreparationDigestsV1",
  ]],
  [NETWORK_PREPARATION_CORE_TARGETS[8]!, [
    "ModelNetworkPreparationReceiptDigestResultV1",
    "ModelNetworkPreparationReceiptDigestValueV1",
    "computeModelNetworkPreparationReceiptDigestV1",
  ]],
  [NETWORK_PREPARATION_CORE_TARGETS[9]!, [
    "NetworkRequestDigestResultV1",
    "NetworkRequestDigestValueV1",
    "computeNetworkRequestDigestV1",
  ]],
  [NETWORK_PREPARATION_CORE_TARGETS[10]!, [
    "PreparedAttemptExecuteIntentBoundResultV1",
    "PreparedAttemptExecuteIntentBoundValueV1",
    "compilePreparedAttemptExecuteIntentBoundV1",
  ]],
  [NETWORK_PREPARATION_CORE_TARGETS[11]!, [
    "PreparedAttemptExecuteIntentProfileV1",
    "PreparedAttemptExecuteIntentResultV1",
    "PreparedAttemptExecuteIntentValueV1",
    "compilePreparedAttemptExecuteIntentV1",
  ]],
  [NETWORK_PREPARATION_CORE_TARGETS[12]!, [
    "PreparedAttemptModelCallIntentResultV1",
    "PreparedAttemptModelCallIntentValueV1",
    "compilePreparedAttemptModelCallIntentV1",
  ]],
  [NETWORK_PREPARATION_CORE_TARGETS[13]!, [
    "ModelNetworkCancelOutcomeV1",
    "ModelNetworkCancelReasonV1",
    "ModelNetworkCancelResultV1",
    "ModelNetworkCancelValueV1",
    "ModelNetworkHostCancelPort",
    "ModelNetworkHostExecuteResultV1",
    "ModelNetworkHostInspectPort",
    "ModelNetworkHostPrepareResultV1",
    "ModelNetworkHostPrepareValueV1",
    "ModelNetworkInspectReasonV1",
    "ModelNetworkInspectResultV1",
    "ModelNetworkInspectStatusV1",
    "ModelNetworkInspectTerminalV1",
    "ModelNetworkInspectValueV1",
    "ModelNetworkPreparationPort",
  ]],
].map(([target, names]) => [target, Object.freeze([...names].sort())]));
const NETWORK_PREPARATION_EXACT_REF_CALL_COUNTS = new Map<string, number>([
  [NETWORK_PREPARATION_EXACT_REF_TARGETS[0]!, 2],
  [NETWORK_PREPARATION_EXACT_REF_TARGETS[1]!, 3],
  [NETWORK_PREPARATION_EXACT_REF_TARGETS[2]!, 8],
  [NETWORK_PREPARATION_EXACT_REF_TARGETS[3]!, 5],
  [NETWORK_PREPARATION_EXACT_REF_TARGETS[4]!, 3],
  [NETWORK_PREPARATION_EXACT_REF_TARGETS[5]!, 2],
  [NETWORK_PREPARATION_EXACT_REF_TARGETS[6]!, 3],
  [NETWORK_PREPARATION_EXACT_REF_TARGETS[7]!, 1],
]);
const USAGE_LEGACY_RELATIVE_FILES = Object.freeze([
  "model/domain/usage.ts",
  "model/ports/usage-repository.ts",
  "model/application/commit-usage.ts",
  "model/application/usage-receipt-store.ts",
  "model/domain/usage-budget-codec.ts",
  "model/domain/usage-budget-limits.ts",
  "model/domain/usage-budget-config.ts",
  "model/domain/usage-budget-accounting.ts",
  "model/domain/usage-budget-visibility.ts",
]);
const USAGE_LEGACY_FILES = Object.freeze(
  USAGE_LEGACY_RELATIVE_FILES.map((relative) => path.join(SDK_SOURCE, relative)),
);
const USAGE_CORE_TARGETS = Object.freeze([
  path.join(MODEL_CORE, "domain/usage.ts"),
  path.join(MODEL_CORE, "ports/usage-repository.ts"),
  path.join(MODEL_CORE, "application/commit-usage.ts"),
]);
const USAGE_STORE_ADAPTER = path.join(MODEL_SOURCE, "adapters/usage-receipt-store.ts");
const USAGE_TERMINAL_ADAPTER = path.join(MODEL_SOURCE, "adapters/provider-usage-terminal.ts");
const USAGE_BUDGET_EXTENSION_TARGETS = Object.freeze([
  "codec", "limits", "config", "accounting", "visibility",
].map((name) => path.join(
  MODEL_SOURCE,
  `extensions/usage-budget/domain/usage-budget-${name}.ts`,
)));
const USAGE_TARGETS = Object.freeze([
  ...USAGE_CORE_TARGETS,
  USAGE_STORE_ADAPTER,
  USAGE_TERMINAL_ADAPTER,
  ...USAGE_BUDGET_EXTENSION_TARGETS,
]);
const USAGE_EXACT_REF_TARGETS = Object.freeze([
  USAGE_CORE_TARGETS[0]!,
  USAGE_TERMINAL_ADAPTER,
  USAGE_BUDGET_EXTENSION_TARGETS[2]!,
  USAGE_BUDGET_EXTENSION_TARGETS[4]!,
]);
const USAGE_DIRECT_TESTS = Object.freeze([
  "usage-domain.test.ts",
  "usage-cost-stored-record.test.ts",
  "usage-receipt-identity.test.ts",
  "usage-receipt-store.test.ts",
  "usage-receipt-commit.test.ts",
  "provider-usage-terminal.test.ts",
  "usage-budget-codec.test.ts",
  "usage-budget-limits.test.ts",
  "usage-budget-config.test.ts",
  "usage-budget-accounting.test.ts",
  "usage-budget-visibility.test.ts",
  "model-call-core.typecheck.ts",
].map((relative) => path.join(ITEM_TEST_SOURCE, relative)));
const USAGE_INDEX_EXPORTS = new Map<string, readonly string[]>([
  [USAGE_CORE_TARGETS[0]!, [
    "FrozenUsagePricingV1",
    "TokenUsageObservationV1",
    "TokenUsageUnknownReason",
    "UsageCostStoredRecordV1",
    "UsageCostUnknownReason",
    "UsageCostV1",
    "UsageDomainError",
    "UsageDomainErrorCode",
    "UsageDomainErrorRecovery",
    "UsageDomainErrorRetry",
    "UsageReceiptResolutionBindingV2",
    "UsageReceiptV2",
    "UsageTerminalSourceIdentityV1",
    "computeUsageReceiptRefV1",
    "computeUsageTerminalSourceIdentityV1",
    "createTokenUsageObservationV1",
    "createUsageDomainError",
    "decodeUsageCostStoredRecordV1",
    "encodeUsageCostStoredRecordV1",
    "prepareFrozenUsagePricingV1",
    "prepareUsageCostV1",
    "prepareUsageReceiptV2",
    "validateUsageReceiptV2",
  ].sort()],
  [USAGE_CORE_TARGETS[1]!, [
    "UsageReceiptInspectResultV2",
    "UsageReceiptPersistInputV2",
    "UsageReceiptReadInputV2",
    "UsageReceiptRepositoryV2",
  ].sort()],
  [USAGE_CORE_TARGETS[2]!, [
    "BindUsageReceiptCommitInputV2",
    "UsageReceiptCommitApplicationV2",
    "bindUsageReceiptCommitV2",
  ].sort()],
]);

function isInside(file: string, directory: string): boolean {
  const relative = path.relative(directory, file);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`));
}

function sourceFiles(directory: string): readonly string[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();
}

function parse(file: string, override?: string): ts.SourceFile {
  return ts.createSourceFile(
    file,
    override ?? readFileSync(file, "utf8"),
    ts.ScriptTarget.ES2024,
    true,
    ts.ScriptKind.TS,
  );
}

function moduleReferences(sourceFile: ts.SourceFile): readonly ModuleReference[] {
  const references: ModuleReference[] = [];
  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteralLike(statement.moduleSpecifier)) {
      references.push({ specifier: statement.moduleSpecifier.text, syntax: "import" });
    } else if (
      ts.isExportDeclaration(statement) && statement.moduleSpecifier &&
      ts.isStringLiteralLike(statement.moduleSpecifier)
    ) {
      references.push({ specifier: statement.moduleSpecifier.text, syntax: "export-from" });
    } else if (
      ts.isImportEqualsDeclaration(statement) &&
      ts.isExternalModuleReference(statement.moduleReference) &&
      statement.moduleReference.expression && ts.isStringLiteralLike(statement.moduleReference.expression)
    ) {
      references.push({ specifier: statement.moduleReference.expression.text, syntax: "import-equals" });
    }
  }
  function visit(node: ts.Node): void {
    if (ts.isImportTypeNode(node)) {
      references.push({
        specifier: ts.isLiteralTypeNode(node.argument) && ts.isStringLiteralLike(node.argument.literal)
          ? node.argument.literal.text
          : null,
        syntax: "import-type",
      });
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      references.push({
        specifier: node.arguments.length === 1 && ts.isStringLiteralLike(node.arguments[0]!)
          ? node.arguments[0].text
          : null,
        syntax: "dynamic-import",
      });
    } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "require") {
      references.push({
        specifier: node.arguments.length === 1 && ts.isStringLiteralLike(node.arguments[0]!)
          ? node.arguments[0].text
          : null,
        syntax: "require",
      });
    } else if (
      ts.isIdentifier(node) && node.text === "require" &&
      !(ts.isCallExpression(node.parent) && node.parent.expression === node)
    ) {
      references.push({ specifier: null, syntax: "require-alias" });
    }
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(sourceFile, visit);
  return references;
}

function resolvedEdges(
  files: readonly string[],
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  const edges: ResolvedEdge[] = [];
  for (const fromFile of files) {
    for (const reference of moduleReferences(parse(fromFile, overrides.get(fromFile)))) {
      const resolved = reference.specifier === null
        ? undefined
        : ts.resolveModuleName(
            reference.specifier,
            fromFile,
            RESOLUTION_OPTIONS,
            ts.sys,
          ).resolvedModule?.resolvedFileName;
      edges.push({
        ...reference,
        fromFile,
        resolvedFile: resolved === undefined ? null : path.resolve(resolved),
      });
    }
  }
  return edges;
}

function allowedCoreTarget(file: string): boolean {
  return isInside(file, MODEL_CORE) || isInside(file, KERNEL_CORE) ||
    file === KERNEL_IDENTITY || file === KERNEL_SHA256 || file === KERNEL_CANONICAL_JSON ||
    file === KERNEL_MODEL_INPUT ||
    file === KERNEL_CONTRACT_SCHEMA;
}

function coreDependencyViolations(overrides: ReadonlyMap<string, string> = new Map()): readonly ResolvedEdge[] {
  return resolvedEdges(sourceFiles(MODEL_CORE), overrides).filter((edge) =>
    edge.resolvedFile === null || !allowedCoreTarget(edge.resolvedFile),
  );
}

function isLegacyProviderSpecifier(specifier: string | null): boolean {
  if (specifier === null) return false;
  const normalized = specifier.replace(/\\/g, "/").replace(/\.(?:[cm]?js|tsx?)$/, "");
  return PROVIDER_LEGACY_SPECIFIER_SUFFIXES.some((suffix) => normalized.endsWith(suffix));
}

function scopedProviderDependencyViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  const files = [...sourceFiles(MODEL_SOURCE), ...DIRECT_TESTS];
  return resolvedEdges(files, overrides).filter((edge) =>
    (edge.resolvedFile === null && (
      isInside(edge.fromFile, MODEL_SOURCE) ||
      isLegacyProviderSpecifier(edge.specifier) ||
      edge.specifier?.startsWith(".") === true
    )) ||
    (edge.resolvedFile !== null && LEGACY_FILES.includes(edge.resolvedFile)),
  );
}

function providerCoreDeepImportViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  const consumers = sourceFiles(MODEL_SOURCE).filter((file) => !isInside(file, MODEL_CORE));
  return resolvedEdges(consumers, overrides).filter((edge) =>
    edge.resolvedFile !== null && PROVIDER_CORE_TARGETS.includes(edge.resolvedFile),
  );
}

function declarationLocations(
  name: string,
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  const locations: string[] = [];
  for (const file of sourceFiles(MODEL_SOURCE)) {
    const source = parse(file, overrides.get(file));
    function visit(node: ts.Node): void {
      if (
        ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node) ||
          ts.isTypeAliasDeclaration(node) || ts.isEnumDeclaration(node)) && node.name?.text === name) ||
        (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name)
      ) locations.push(file);
      ts.forEachChild(node, visit);
    }
    ts.forEachChild(source, visit);
  }
  return locations;
}

function sdkDeclarationLocations(
  name: string,
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  const locations: string[] = [];
  for (const file of sourceFiles(SDK_SOURCE)) {
    const source = parse(file, overrides.get(file));
    function visit(node: ts.Node): void {
      if (
        (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node) ||
          ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) ||
          ts.isEnumDeclaration(node)) &&
        node.name?.text === name
      ) locations.push(file);
      ts.forEachChild(node, visit);
    }
    ts.forEachChild(source, visit);
  }
  return locations.sort();
}

function namedTypeImportTargets(
  file: string,
  name: string,
  override?: string,
): readonly Readonly<{ resolvedFile: string | null; typeOnly: boolean }>[] {
  const targets: Readonly<{ resolvedFile: string | null; typeOnly: boolean }>[] = [];
  for (const statement of parse(file, override).statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !statement.importClause ||
      !statement.importClause.namedBindings ||
      !ts.isNamedImports(statement.importClause.namedBindings) ||
      !ts.isStringLiteralLike(statement.moduleSpecifier)
    ) continue;
    for (const element of statement.importClause.namedBindings.elements) {
      if ((element.propertyName?.text ?? element.name.text) !== name) continue;
      const resolved = ts.resolveModuleName(
        statement.moduleSpecifier.text,
        file,
        RESOLUTION_OPTIONS,
        ts.sys,
      ).resolvedModule?.resolvedFileName;
      targets.push({
        resolvedFile: resolved === undefined ? null : path.resolve(resolved),
        typeOnly: statement.importClause.isTypeOnly || element.isTypeOnly,
      });
    }
  }
  return targets;
}

function namedExports(file: string, name: string, override?: string): number {
  let count = 0;
  for (const statement of parse(file, override).statements) {
    if (
      ts.isExportDeclaration(statement) &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause)
    ) {
      count += statement.exportClause.elements.filter((element) =>
        (element.propertyName?.text ?? element.name.text) === name
      ).length;
    }
  }
  return count;
}

function identifierCallCount(file: string, name: string, override?: string): number {
  let count = 0;
  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      const expression = node.expression;
      if (
        (ts.isIdentifier(expression) && expression.text === name) ||
        (ts.isPropertyAccessExpression(expression) && expression.name.text === name) ||
        (ts.isElementAccessExpression(expression) && expression.argumentExpression !== undefined &&
          ts.isStringLiteralLike(expression.argumentExpression) && expression.argumentExpression.text === name)
      ) count += 1;
    }
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(parse(file, override), visit);
  return count;
}

function modelIdentifierCallCount(
  name: string,
  overrides: ReadonlyMap<string, string> = new Map(),
): number {
  return sourceFiles(MODEL_SOURCE).reduce(
    (count, file) => count + identifierCallCount(file, name, overrides.get(file)),
    0,
  );
}

function isLegacyResolutionSpecifier(specifier: string | null): boolean {
  if (specifier === null) return false;
  const normalized = specifier.replace(/\\/g, "/").replace(/\.(?:[cm]?js|tsx?)$/, "");
  return RESOLUTION_LEGACY_SPECIFIER_SUFFIXES.some((suffix) => normalized.endsWith(suffix));
}

function scopedResolutionDependencyViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  const files = [...sourceFiles(MODEL_SOURCE), ...DIRECT_TESTS];
  return resolvedEdges(files, overrides).filter((edge) =>
    (edge.resolvedFile === null && isLegacyResolutionSpecifier(edge.specifier)) ||
    (edge.resolvedFile !== null && LEGACY_FILES.includes(edge.resolvedFile)),
  );
}

function resolutionCoreDeepImportViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  const targets = [RESOLUTION_DOMAIN, RESOLUTION_APPLICATION, RESOLUTION_PORT];
  const allowed = new Set([
    RESOLUTION_FREEZE_ADAPTER,
    RESOLUTION_CREDENTIAL_ADAPTER,
    path.join(MODEL_SOURCE, "domain/model-call.ts"),
  ]);
  const consumers = sourceFiles(MODEL_SOURCE).filter((file) => !isInside(file, MODEL_CORE) && !allowed.has(file));
  return resolvedEdges(consumers, overrides).filter((edge) =>
    edge.resolvedFile !== null && targets.includes(edge.resolvedFile),
  );
}

function isLegacyModelCallSpecifier(specifier: string | null): boolean {
  if (specifier === null) return false;
  const normalized = specifier.replace(/\\/g, "/").replace(/\.(?:[cm]?js|tsx?)$/, "");
  return MODEL_CALL_LEGACY_SPECIFIER_SUFFIXES.some((suffix) => normalized.endsWith(suffix));
}

function scopedModelCallDependencyViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  const files = [...sourceFiles(SDK_SOURCE), ...DIRECT_TESTS];
  return resolvedEdges(files, overrides).filter((edge) =>
    (edge.resolvedFile === null && isLegacyModelCallSpecifier(edge.specifier)) ||
    (edge.resolvedFile !== null && LEGACY_FILES.includes(edge.resolvedFile)),
  );
}

function modelCallCoreDeepImportViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  const targets = [MODEL_CALL_APPLICATION, MODEL_CALL_PORT, MODEL_NETWORK_HOST_PORT];
  const consumers = sourceFiles(SDK_SOURCE).filter((file) => !isInside(file, MODEL_CORE));
  return resolvedEdges(consumers, overrides).filter((edge) =>
    edge.resolvedFile !== null && targets.includes(edge.resolvedFile),
  );
}

function modelFunctionDependencyViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  const files = [...new Set([
    ...sourceFiles(MODEL_SOURCE),
    ...[...overrides.keys()].filter((file) => isInside(file, MODEL_SOURCE) && file.endsWith(".ts")),
  ])].sort();
  return resolvedEdges(files, overrides).filter((edge) =>
    edge.resolvedFile !== null && isInside(edge.resolvedFile, FUNCTION_SOURCE)
  );
}

function isLegacyModelPrimitiveSpecifier(specifier: string | null): boolean {
  if (specifier === null) return false;
  const normalized = specifier.replace(/\\/g, "/").replace(/\.(?:[cm]?js|tsx?)$/, "");
  return MODEL_PRIMITIVE_LEGACY_SPECIFIER_SUFFIXES.some((suffix) =>
    normalized.endsWith(suffix)
  );
}

function modelPrimitiveTopologyViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  const production = sourceFiles(SDK_SOURCE);
  const timeoutsTarget = MODEL_PRIMITIVE_CORE_TARGETS[5]!;
  return resolvedEdges(production, overrides).filter((edge) => {
    if (edge.resolvedFile === null && isLegacyModelPrimitiveSpecifier(edge.specifier)) return true;
    if (edge.resolvedFile !== null && MODEL_PRIMITIVE_LEGACY_FILES.includes(edge.resolvedFile)) {
      return true;
    }
    if (
      MODEL_PRIMITIVE_CORE_TARGETS.includes(edge.fromFile) &&
      edge.resolvedFile === MODEL_CORE_INDEX
    ) return true;
    if (
      MODEL_TIMEOUT_PRODUCTION_CONSUMERS.includes(edge.fromFile) &&
      edge.resolvedFile === MODEL_CORE_INDEX
    ) return true;
    if (
      edge.resolvedFile !== null &&
      MODEL_PRIMITIVE_EXTENSION_TARGETS.includes(edge.resolvedFile) &&
      isInside(edge.fromFile, SDK_SOURCE) && edge.fromFile !== edge.resolvedFile
    ) return true;
    if (
      edge.resolvedFile !== null &&
      MODEL_PRIMITIVE_CORE_TARGETS.includes(edge.resolvedFile) &&
      isInside(edge.fromFile, SDK_SOURCE) &&
      !isInside(edge.fromFile, MODEL_CORE)
    ) {
      return !(
        MODEL_TIMEOUT_PRODUCTION_CONSUMERS.includes(edge.fromFile) &&
        edge.resolvedFile === timeoutsTarget
      );
    }
    return false;
  });
}

function legacyDomainCoreViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  const timeoutsTarget = MODEL_PRIMITIVE_CORE_TARGETS[5]!;
  return resolvedEdges(MODEL_TIMEOUT_PRODUCTION_CONSUMERS, overrides).filter((edge) =>
    edge.resolvedFile !== null && isInside(edge.resolvedFile, MODEL_CORE) &&
    edge.resolvedFile !== timeoutsTarget &&
    !NETWORK_PREPARATION_TARGETS.includes(edge.resolvedFile)
  );
}

function legacyPrimitiveSourceViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  return MODEL_PRIMITIVE_LEGACY_FILES.filter((file) => existsSync(file) || overrides.has(file));
}

function primitiveStaticTestConsumers(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  return [...new Set(resolvedEdges(sourceFiles(SDK_TEST_SOURCE), overrides)
    .filter((edge) =>
      edge.syntax === "import" && edge.resolvedFile !== null &&
      MODEL_PRIMITIVE_TARGETS.includes(edge.resolvedFile)
    )
    .map((edge) => edge.fromFile))].sort();
}

function primitiveFullModelGraphSccSizes(
  overrides: ReadonlyMap<string, string> = new Map(),
  targets: readonly string[] = MODEL_PRIMITIVE_TARGETS,
): readonly number[] {
  const files = [...new Set([
    ...sourceFiles(MODEL_SOURCE),
    ...[...overrides.keys()].filter((file) => isInside(file, MODEL_SOURCE) && file.endsWith(".ts")),
  ])].sort();
  const fileSet = new Set(files);
  const graph = new Map(files.map((file) => [file, [] as string[]]));
  for (const edge of resolvedEdges(files, overrides)) {
    if (edge.resolvedFile !== null && fileSet.has(edge.resolvedFile)) {
      graph.get(edge.fromFile)!.push(edge.resolvedFile);
    }
  }

  let nextIndex = 0;
  const indices = new Map<string, number>();
  const lowlinks = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const componentSize = new Map<string, number>();
  function visit(file: string): void {
    indices.set(file, nextIndex);
    lowlinks.set(file, nextIndex);
    nextIndex += 1;
    stack.push(file);
    onStack.add(file);
    for (const dependency of graph.get(file) ?? []) {
      if (!indices.has(dependency)) {
        visit(dependency);
        lowlinks.set(file, Math.min(lowlinks.get(file)!, lowlinks.get(dependency)!));
      } else if (onStack.has(dependency)) {
        lowlinks.set(file, Math.min(lowlinks.get(file)!, indices.get(dependency)!));
      }
    }
    if (lowlinks.get(file) !== indices.get(file)) return;
    const component: string[] = [];
    while (stack.length > 0) {
      const member = stack.pop()!;
      onStack.delete(member);
      component.push(member);
      if (member === file) break;
    }
    for (const member of component) componentSize.set(member, component.length);
  }
  for (const file of files) if (!indices.has(file)) visit(file);
  return targets.map((target) => componentSize.get(target) ?? 0)
    .sort((left, right) => left - right);
}

function isLegacyNetworkPreparationSpecifier(specifier: string | null): boolean {
  if (specifier === null) return false;
  const normalized = specifier.replace(/\\/g, "/").replace(/\.(?:[cm]?js|tsx?)$/, "");
  return [
    ...NETWORK_PREPARATION_DOMAIN_NAMES.map((name) => `/domain/${name}`),
    ...NETWORK_PREPARATION_ADAPTER_NAMES.map((name) => `/application/${name}`),
    "/ports/network-host",
    "/ports/network-host-inspect",
    "/ports/network-host-cancel",
  ].some((suffix) => normalized.endsWith(suffix));
}

function networkPreparationTopologyViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  const files = [...new Set([
    ...sourceFiles(SDK_SOURCE),
    ...[...overrides.keys()].filter((file) => file.endsWith(".ts")),
  ])].sort();
  return resolvedEdges(files, overrides).filter((edge) => {
    if (NETWORK_PREPARATION_LEGACY_FILES.includes(edge.fromFile)) return true;
    if (edge.resolvedFile === null && isLegacyNetworkPreparationSpecifier(edge.specifier)) return true;
    if (edge.resolvedFile !== null && NETWORK_PREPARATION_LEGACY_FILES.includes(edge.resolvedFile)) {
      return true;
    }
    if (
      NETWORK_PREPARATION_CORE_TARGETS.includes(edge.fromFile) &&
      edge.resolvedFile === MODEL_CORE_INDEX
    ) return true;
    return false;
  });
}

function networkPreparationStaticTestConsumers(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  return [...new Set(resolvedEdges(sourceFiles(SDK_TEST_SOURCE), overrides)
    .filter((edge) =>
      edge.syntax === "import" && edge.resolvedFile !== null &&
      NETWORK_PREPARATION_TARGETS.includes(edge.resolvedFile)
    )
    .map((edge) => edge.fromFile))].sort();
}

function networkPreparationExternalProductionConsumers(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  return resolvedEdges(sourceFiles(SDK_SOURCE), overrides).filter((edge) =>
    edge.resolvedFile !== null && NETWORK_PREPARATION_TARGETS.includes(edge.resolvedFile) &&
    !NETWORK_PREPARATION_TARGETS.includes(edge.fromFile) && edge.fromFile !== MODEL_CORE_INDEX
  );
}

function networkPreparationKernelViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  return resolvedEdges(NETWORK_PREPARATION_CORE_TARGETS, overrides).filter((edge) => {
    if (edge.resolvedFile === null) return true;
    return !NETWORK_PREPARATION_KERNEL_ALLOWLIST.get(edge.fromFile)?.has(edge.resolvedFile);
  });
}

function networkPreparationIndexSymbolConsumers(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  const names = new Set([...NETWORK_PREPARATION_INDEX_EXPORTS.values()].flat());
  const consumers: string[] = [];
  const files = [...new Set([
    ...sourceFiles(SDK_SOURCE),
    ...[...overrides.keys()].filter((file) => file.endsWith(".ts")),
  ])].sort();
  for (const file of files) {
    if (file === MODEL_CORE_INDEX || NETWORK_PREPARATION_TARGETS.includes(file)) continue;
    const source = parse(file, overrides.get(file));
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
      const moduleSpecifier = statement.moduleSpecifier;
      if (!moduleSpecifier || !ts.isStringLiteralLike(moduleSpecifier)) continue;
      const resolved = ts.resolveModuleName(
        moduleSpecifier.text,
        file,
        RESOLUTION_OPTIONS,
        ts.sys,
      ).resolvedModule?.resolvedFileName;
      if (resolved === undefined || path.resolve(resolved) !== MODEL_CORE_INDEX) continue;
      const bindings = ts.isImportDeclaration(statement)
        ? statement.importClause?.namedBindings
        : statement.exportClause;
      if (ts.isExportDeclaration(statement) && !statement.exportClause) {
        consumers.push(file);
        continue;
      }
      if (bindings && ts.isNamedImports(bindings)) {
        if (bindings.elements.some((element) =>
          names.has(element.propertyName?.text ?? element.name.text)
        )) consumers.push(file);
      } else if (bindings && ts.isNamedExports(bindings)) {
        if (bindings.elements.some((element) =>
          names.has(element.propertyName?.text ?? element.name.text)
        )) consumers.push(file);
      } else if (bindings && ts.isNamespaceImport(bindings)) {
        const namespace = bindings.name.text;
        let usesSymbol = false;
        function inspect(node: ts.Node): void {
          if (
            ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) &&
            node.expression.text === namespace && names.has(node.name.text)
          ) usesSymbol = true;
          ts.forEachChild(node, inspect);
        }
        inspect(source);
        if (usesSymbol) consumers.push(file);
      }
    }
  }
  return [...new Set(consumers)].sort();
}

function networkPreparationTargetSetViolations(candidate: readonly string[]): readonly string[] {
  const expected = new Set(NETWORK_PREPARATION_TARGETS);
  const actual = new Set(candidate);
  return [
    ...NETWORK_PREPARATION_TARGETS.filter((file) => !actual.has(file)).map((file) => `missing:${file}`),
    ...candidate.filter((file) => !expected.has(file)).map((file) => `extra:${file}`),
    ...candidate.filter((file) => !existsSync(file)).map((file) => `absent:${file}`),
  ].sort();
}

function exportedDeclarationNames(file: string, override?: string): readonly string[] {
  const names: string[] = [];
  for (const statement of parse(file, override).statements) {
    const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) : undefined;
    if (!modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (
      (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) ||
        ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) ||
        ts.isEnumDeclaration(statement)) && statement.name
    ) names.push(statement.name.text);
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) names.push(declaration.name.text);
      }
    }
  }
  return names.sort();
}

function networkPreparationIndexViolations(override?: string): readonly string[] {
  const source = parse(MODEL_CORE_INDEX, override);
  const projected: string[] = [];
  const violations: string[] = [];
  for (const statement of source.statements) {
    if (!ts.isExportDeclaration(statement) || !statement.moduleSpecifier) continue;
    if (!ts.isStringLiteralLike(statement.moduleSpecifier) ||
      !statement.exportClause || !ts.isNamedExports(statement.exportClause)) {
      violations.push("non-named-export");
      continue;
    }
    const resolved = ts.resolveModuleName(
      statement.moduleSpecifier.text,
      MODEL_CORE_INDEX,
      RESOLUTION_OPTIONS,
      ts.sys,
    ).resolvedModule?.resolvedFileName;
    if (resolved === undefined) {
      violations.push(`unresolved:${statement.moduleSpecifier.text}`);
      continue;
    }
    const target = path.resolve(resolved);
    if (NETWORK_PREPARATION_CORE_TARGETS.includes(target)) projected.push(target);
    if (NETWORK_PREPARATION_ADAPTER_TARGETS.includes(target)) violations.push(`adapter:${target}`);
  }
  for (const target of NETWORK_PREPARATION_CORE_TARGETS) {
    const count = projected.filter((file) => file === target).length;
    if (count !== 1) violations.push(`projector:${target}:${count}`);
    const expected = NETWORK_PREPARATION_INDEX_EXPORTS.get(target) ?? [];
    const actual = directIndexExports(target, override);
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      violations.push(`declarations:${target}`);
    }
    if (JSON.stringify(exportedDeclarationNames(target)) !== JSON.stringify(expected)) {
      violations.push(`source-declarations:${target}`);
    }
  }
  return violations.sort();
}

function resolvedKernelExactRefBindings(
  source: ts.SourceFile,
  file: string,
): Readonly<{
  all: ReadonlySet<string>;
  decoders: ReadonlySet<string>;
  encoders: ReadonlySet<string>;
}> {
  const decoders = new Set<string>();
  const encoders = new Set<string>();
  for (const statement of source.statements) {
    if (
      !ts.isImportDeclaration(statement) || !statement.importClause?.namedBindings ||
      !ts.isNamedImports(statement.importClause.namedBindings) ||
      !ts.isStringLiteralLike(statement.moduleSpecifier)
    ) continue;
    const resolved = ts.resolveModuleName(
      statement.moduleSpecifier.text,
      file,
      RESOLUTION_OPTIONS,
      ts.sys,
    ).resolvedModule?.resolvedFileName;
    if (resolved === undefined || path.resolve(resolved) !== KERNEL_CORE_INDEX) continue;
    for (const element of statement.importClause.namedBindings.elements) {
      const imported = element.propertyName?.text ?? element.name.text;
      if (imported === "decodeExactRefV1") decoders.add(element.name.text);
      if (imported === "encodeCanonicalExactRefV1") encoders.add(element.name.text);
    }
  }
  let changed = true;
  while (changed) {
    changed = false;
    function collectAliases(node: ts.Node): void {
      if (
        ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer &&
        ts.isIdentifier(node.initializer)
      ) {
        if (decoders.has(node.initializer.text) && !decoders.has(node.name.text)) {
          decoders.add(node.name.text);
          changed = true;
        }
        if (encoders.has(node.initializer.text) && !encoders.has(node.name.text)) {
          encoders.add(node.name.text);
          changed = true;
        }
      }
      ts.forEachChild(node, collectAliases);
    }
    collectAliases(source);
  }
  return {
    all: new Set([...decoders, ...encoders]),
    decoders,
    encoders,
  };
}

function networkPreparationExactRefViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  const violations: string[] = [];
  for (const file of NETWORK_PREPARATION_EXACT_REF_TARGETS) {
    const source = parse(file, overrides.get(file));
    const decoderBindings = new Set<string>();
    for (const statement of source.statements) {
      if (
        !ts.isImportDeclaration(statement) || !statement.importClause?.namedBindings ||
        !ts.isNamedImports(statement.importClause.namedBindings) ||
        !ts.isStringLiteralLike(statement.moduleSpecifier)
      ) continue;
      const decoderImports = statement.importClause.namedBindings.elements.filter((element) =>
        (element.propertyName?.text ?? element.name.text) === "decodeExactRefV1"
      );
      if (decoderImports.length === 0) continue;
      const resolved = ts.resolveModuleName(
        statement.moduleSpecifier.text,
        file,
        RESOLUTION_OPTIONS,
        ts.sys,
      ).resolvedModule?.resolvedFileName;
      if (resolved === undefined || path.resolve(resolved) !== KERNEL_CORE_INDEX) {
        violations.push(`${file}:decoder-owner`);
      }
      for (const element of decoderImports) decoderBindings.add(element.name.text);
    }
    const calls: Array<Readonly<{
      binding: string;
      declaration: ts.VariableDeclaration | null;
      scope: ts.Node;
    }>> = [];
    const containingScope = (node: ts.Node): ts.Node => {
      let current: ts.Node | undefined = node.parent;
      while (
        current && !ts.isBlock(current) && !ts.isFunctionLike(current) &&
        !ts.isSourceFile(current)
      ) {
        current = current.parent;
      }
      return current ?? source;
    };
    function collect(node: ts.Node): void {
      if (
        ts.isCallExpression(node) && ts.isIdentifier(node.expression) &&
        decoderBindings.has(node.expression.text)
      ) {
        const declaration = ts.isVariableDeclaration(node.parent) && node.parent.initializer === node &&
          ts.isIdentifier(node.parent.name)
          ? node.parent
          : null;
        calls.push({
          binding: declaration && ts.isIdentifier(declaration.name) ? declaration.name.text : "",
          declaration,
          scope: containingScope(node),
        });
      }
      ts.forEachChild(node, collect);
    }
    collect(source);
    const expectedCalls = NETWORK_PREPARATION_EXACT_REF_CALL_COUNTS.get(file);
    if (calls.length !== expectedCalls) violations.push(`${file}:call-count:${calls.length}`);
    const conditionRejects = (condition: ts.Expression, binding: string): boolean => {
      let found = false;
      function inspect(node: ts.Node): void {
        if (
          ts.isBinaryExpression(node) &&
          [
            ts.SyntaxKind.ExclamationEqualsEqualsToken,
            ts.SyntaxKind.ExclamationEqualsToken,
            ts.SyntaxKind.EqualsEqualsEqualsToken,
            ts.SyntaxKind.EqualsEqualsToken,
          ].includes(node.operatorToken.kind)
        ) {
          const leftStatus = ts.isPropertyAccessExpression(node.left) &&
            ts.isIdentifier(node.left.expression) && node.left.expression.text === binding &&
            node.left.name.text === "status";
          const rightStatus = ts.isPropertyAccessExpression(node.right) &&
            ts.isIdentifier(node.right.expression) && node.right.expression.text === binding &&
            node.right.name.text === "status";
          const leftText = ts.isStringLiteralLike(node.left) ? node.left.text : undefined;
          const rightText = ts.isStringLiteralLike(node.right) ? node.right.text : undefined;
          const unequal = node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
            node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken;
          const equal = !unequal;
          if (
            (unequal && ((leftStatus && rightText === "ok") || (rightStatus && leftText === "ok"))) ||
            (equal && ((leftStatus && rightText === "invalid") ||
              (rightStatus && leftText === "invalid")))
          ) found = true;
        }
        ts.forEachChild(node, inspect);
      }
      inspect(condition);
      return found;
    };
    const exits = (statement: ts.Statement): boolean => {
      if (ts.isReturnStatement(statement) || ts.isThrowStatement(statement)) return true;
      return ts.isBlock(statement) && statement.statements.some(exits);
    };
    for (const call of calls) {
      if (!call.declaration) {
        violations.push(`${file}:unbound-call`);
        continue;
      }
      let firstValueRead = Number.POSITIVE_INFINITY;
      function findValue(node: ts.Node): void {
        if (
          ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) &&
          node.expression.text === call.binding && node.name.text === "value"
        ) firstValueRead = Math.min(firstValueRead, node.getStart(source));
        ts.forEachChild(node, findValue);
      }
      findValue(call.scope);
      let guarded = false;
      function findGuard(node: ts.Node): void {
        if (
          ts.isIfStatement(node) && node.getStart(source) > call.declaration!.end &&
          node.getStart(source) < firstValueRead && conditionRejects(node.expression, call.binding) &&
          exits(node.thenStatement)
        ) guarded = true;
        ts.forEachChild(node, findGuard);
      }
      findGuard(call.scope);
      if (!guarded) violations.push(`${file}:${call.binding}:unchecked`);
    }
  }
  return violations.sort();
}

function uncheckedKernelExactRefBindings(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  const exactRefConsumers = [
    path.join(MODEL_CORE, "domain/frozen-model-tools.ts"),
    path.join(MODEL_CORE, "domain/model-call.ts"),
    path.join(MODEL_CORE, "domain/resolved-model-input.ts"),
    MODEL_PRIMITIVE_EXTENSION_TARGETS[1]!,
  ];
  const unchecked: string[] = [];
  for (const file of exactRefConsumers) {
    const source = parse(file, overrides.get(file));
    const imported = resolvedKernelExactRefBindings(source, file);
    const bindings: Array<Readonly<{
      declaration: ts.VariableDeclaration;
      name: string;
      scope: ts.Node;
    }>> = [];
    const containingScope = (node: ts.Node): ts.Node => {
      let current: ts.Node | undefined = node.parent;
      while (current && !ts.isFunctionLike(current) && !ts.isSourceFile(current)) {
        current = current.parent;
      }
      return current ?? source;
    };
    const unwrappedIdentifier = (node: ts.Expression): string | undefined => {
      let current = node;
      while (
        ts.isParenthesizedExpression(current) || ts.isAsExpression(current) ||
        ts.isTypeAssertionExpression(current) || ts.isNonNullExpression(current)
      ) current = current.expression;
      return ts.isIdentifier(current) ? current.text : undefined;
    };
    const conditionRejects = (condition: ts.Expression, binding: string): boolean => {
      if (ts.isParenthesizedExpression(condition)) return conditionRejects(condition.expression, binding);
      if (
        ts.isBinaryExpression(condition) &&
        condition.operatorToken.kind === ts.SyntaxKind.BarBarToken
      ) return conditionRejects(condition.left, binding) || conditionRejects(condition.right, binding);
      if (!ts.isBinaryExpression(condition)) return false;
      const leftBinding = ts.isPropertyAccessExpression(condition.left) &&
        condition.left.name.text === "status"
        ? unwrappedIdentifier(condition.left.expression)
        : undefined;
      const rightBinding = ts.isPropertyAccessExpression(condition.right) &&
        condition.right.name.text === "status"
        ? unwrappedIdentifier(condition.right.expression)
        : undefined;
      const leftText = ts.isStringLiteralLike(condition.left) ? condition.left.text : undefined;
      const rightText = ts.isStringLiteralLike(condition.right) ? condition.right.text : undefined;
      const notEqual = condition.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
        condition.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken;
      const equal = condition.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        condition.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken;
      return (
        (notEqual && ((leftBinding === binding && rightText === "ok") ||
          (rightBinding === binding && leftText === "ok"))) ||
        (equal && ((leftBinding === binding && rightText === "invalid") ||
          (rightBinding === binding && leftText === "invalid")))
      );
    };
    const exits = (statement: ts.Statement): boolean => {
      if (ts.isReturnStatement(statement) || ts.isThrowStatement(statement)) return true;
      return ts.isBlock(statement) && statement.statements.length === 1 && exits(statement.statements[0]!);
    };
    function visit(node: ts.Node): void {
      if (
        ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer &&
        ts.isCallExpression(node.initializer) && ts.isIdentifier(node.initializer.expression) &&
        imported.all.has(node.initializer.expression.text)
      ) bindings.push({ declaration: node, name: node.name.text, scope: containingScope(node) });
      ts.forEachChild(node, visit);
    }
    ts.forEachChild(source, visit);
    for (const binding of bindings) {
      function inspectRead(node: ts.Node): void {
        if (
          ts.isPropertyAccessExpression(node) &&
          (node.name.text === "value" || node.name.text === "bytes") &&
          unwrappedIdentifier(node.expression) === binding.name &&
          containingScope(node) === binding.scope
        ) {
          let guarded = false;
          let ancestor: ts.Node | undefined = node;
          while (ancestor && ancestor !== binding.scope) {
            if (ts.isBlock(ancestor)) {
              const containingStatement = ancestor.statements.find((statement) =>
                statement.pos <= node.pos && statement.end >= node.end
              );
              if (containingStatement !== undefined) {
                for (const statement of ancestor.statements) {
                  if (statement === containingStatement) break;
                  if (
                    ts.isIfStatement(statement) && statement.pos > binding.declaration.end &&
                    exits(statement.thenStatement) &&
                    conditionRejects(statement.expression, binding.name)
                  ) guarded = true;
                }
              }
            }
            ancestor = ancestor.parent;
          }
          if (!guarded) {
            const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
            unchecked.push(
              `${path.relative(SDK_SOURCE, file)}:${binding.name}.${node.name.text}@${line}`,
            );
          }
        }
        ts.forEachChild(node, inspectRead);
      }
      inspectRead(binding.scope);
    }
  }
  return unchecked.sort();
}

function forbiddenExactRefHelperDeclarations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  const targets = [
    path.join(MODEL_CORE, "domain/frozen-model-tools.ts"),
    path.join(MODEL_CORE, "domain/model-call.ts"),
    path.join(MODEL_CORE, "domain/resolved-model-input.ts"),
    MODEL_PRIMITIVE_EXTENSION_TARGETS[1]!,
  ];
  const accepted = new Map<string, ReadonlySet<string>>([
    [targets[0]!, new Set([
      "copyRef",
      "copyTool",
      "copyEntry",
      "copyBundle",
      "copyChoice",
      "refKey",
      "toolsFingerprint",
      "projectFrozenModelToolsForCallV1",
    ])],
    [targets[1]!, new Set([
      "copyToolChoice",
      "copyCallOptions",
      "toolChoiceBytes",
      "optionsFingerprint",
      "capabilityFingerprint",
      "preflightModelCallOptionsV1",
    ])],
    [targets[2]!, new Set([
      "copyExact",
      "copySessionRef",
      "copyResourceRef",
      "refsEqual",
      "copyResourcePart",
      "copyToolResultPart",
      "copyPart",
      "copyMessage",
      "copyModelInputRequest",
      "copyUntrustedModelMessages",
      "canonicalUntrustedPartBytes",
      "canonicalUntrustedMessageBytes",
      "intentPreimage",
      "computeMessagesFingerprint",
      "computeResourceBindingDigest",
      "canonicalBindingBytes",
      "messagesPreimage",
      "canonicalResolvedPartBytes",
      "canonicalResolvedMessageBytes",
      "computeCodecMessageIntentFingerprint",
      "copyPortBinding",
      "copyPortResult",
      "buildResolvedModelInput",
    ])],
    [targets[3]!, new Set(["copyRef", "createStructuredOutputServiceV1"])],
  ]);
  const names: string[] = [];
  for (const file of targets) {
    const source = parse(file, overrides.get(file));
    const imported = resolvedKernelExactRefBindings(source, file);
    type Callable = Readonly<{
      body: ts.ConciseBody;
      id: string;
      label: string;
      line: number;
      node: ts.FunctionLikeDeclaration;
    }>;
    const callables: Callable[] = [];
    const callableLabel = (node: ts.FunctionLikeDeclaration): string => {
      if (
        (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) &&
        node.name && ts.isIdentifier(node.name)
      ) return node.name.text;
      if (
        (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
        ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name)
      ) return node.parent.name.text;
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      return `callable@${line}`;
    };
    function collectCallables(node: ts.Node): void {
      if (
        (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) ||
          ts.isArrowFunction(node)) && node.body
      ) {
        const label = callableLabel(node);
        const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
        callables.push({ body: node.body, id: `${label}@${node.getStart(source)}`, label, line, node });
      }
      ts.forEachChild(node, collectCallables);
    }
    collectCallables(source);

    const byName = new Map<string, Callable[]>();
    for (const callable of callables) {
      const entries = byName.get(callable.label) ?? [];
      entries.push(callable);
      byName.set(callable.label, entries);
    }
    const callableAliases = new Map<string, string>();
    function collectCallableAliases(node: ts.Node): void {
      if (
        ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer &&
        ts.isIdentifier(node.initializer)
      ) callableAliases.set(node.name.text, node.initializer.text);
      ts.forEachChild(node, collectCallableAliases);
    }
    collectCallableAliases(source);
    const resolveCallableAlias = (name: string): string => {
      const visited = new Set<string>();
      let current = name;
      while (callableAliases.has(current) && !visited.has(current)) {
        visited.add(current);
        current = callableAliases.get(current)!;
      }
      return current;
    };
    const acceptedIdentities = new Set<string>();
    for (const label of accepted.get(file) ?? []) {
      const declarations = (byName.get(label) ?? []).filter((callable) =>
        ts.isFunctionDeclaration(callable.node) && callable.node.parent === source
      );
      if (declarations.length === 1) acceptedIdentities.add(declarations[0]!.id);
    }
    const direct = new Set<string>();
    const localCalls = new Map<string, ReadonlySet<string>>();
    const manualGrammar = new Set<string>();
    const isNestedCallable = (node: ts.Node, owner: ts.FunctionLikeDeclaration): boolean =>
      node !== owner && (
        ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) ||
        ts.isArrowFunction(node)
      );
    for (const callable of callables) {
      const calls = new Set<string>();
      const grammarFields = new Set<string>();
      function inspectBody(candidate: ts.Node): void {
        if (isNestedCallable(candidate, callable.node)) return;
        if (ts.isCallExpression(candidate) && ts.isIdentifier(candidate.expression)) {
          calls.add(resolveCallableAlias(candidate.expression.text));
          if (imported.all.has(candidate.expression.text)) direct.add(callable.id);
        }
        if (
          ts.isPropertyAccessExpression(candidate) &&
          ["kind", "id", "revision"].includes(candidate.name.text)
        ) grammarFields.add(candidate.name.text);
        if (
          ts.isStringLiteralLike(candidate) &&
          ["kind", "id", "revision"].includes(candidate.text)
        ) grammarFields.add(candidate.text);
        if (ts.isBindingElement(candidate) && ts.isIdentifier(candidate.name)) {
          const field = candidate.propertyName && ts.isIdentifier(candidate.propertyName)
            ? candidate.propertyName.text
            : candidate.name.text;
          if (["kind", "id", "revision"].includes(field)) grammarFields.add(field);
        }
        ts.forEachChild(candidate, inspectBody);
      }
      inspectBody(callable.body);
      localCalls.set(callable.id, calls);
      if (grammarFields.size === 3) manualGrammar.add(callable.id);
    }

    const reachesCanonical = new Set(direct);
    let changed = true;
    while (changed) {
      changed = false;
      for (const callable of callables) {
        const reaches = [...(localCalls.get(callable.id) ?? [])].some((target) =>
          (byName.get(target) ?? []).some((candidate) => reachesCanonical.has(candidate.id))
        );
        if (!reachesCanonical.has(callable.id) && reaches) {
          reachesCanonical.add(callable.id);
          changed = true;
        }
      }
    }
    for (const callable of callables) {
      if (
        !acceptedIdentities.has(callable.id) &&
        (reachesCanonical.has(callable.id) || manualGrammar.has(callable.id))
      ) names.push(`${path.relative(SDK_SOURCE, file)}:${callable.label}@${callable.line}`);
    }
  }
  return names.sort();
}

function modelCallInvalidRefMappingViolations(override?: string): readonly string[] {
  const file = MODEL_PRIMITIVE_CORE_TARGETS[1]!;
  const source = parse(file, override);
  const functions = new Map<string, ts.FunctionDeclaration>();
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) functions.set(statement.name.text, statement);
  }
  const violations: string[] = [];
  const invalid = functions.get("invalid");
  const invalidStatement = invalid?.body?.statements[0];
  const invalidExpression = invalidStatement && ts.isThrowStatement(invalidStatement)
    ? invalidStatement.expression
    : undefined;
  if (
    !invalidExpression || !ts.isCallExpression(invalidExpression) ||
    !ts.isIdentifier(invalidExpression.expression) ||
    invalidExpression.expression.text !== "createModelCallOptionError" ||
    invalidExpression.arguments.length !== 1 ||
    !ts.isStringLiteralLike(invalidExpression.arguments[0]!) ||
    invalidExpression.arguments[0]!.text !== "MODEL_INPUT_INVALID"
  ) violations.push("invalid-factory");

  const preflight = functions.get("preflightModelCallOptionsV1");
  if (!preflight?.body) return [...violations, "preflight-missing"].sort();
  const bindings = new Map<string, string>();
  function collectBindings(node: ts.Node): void {
    if (
      ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer &&
      ts.isCallExpression(node.initializer) && ts.isIdentifier(node.initializer.expression) &&
      node.initializer.expression.text === "decodeExactRefV1" &&
      node.initializer.arguments.length === 2 && ts.isStringLiteralLike(node.initializer.arguments[1]!)
    ) bindings.set(node.initializer.arguments[1]!.text, node.name.text);
    ts.forEachChild(node, collectBindings);
  }
  collectBindings(preflight.body);
  const conditionChecks = (condition: ts.Expression, binding: string): boolean => {
    let found = false;
    function inspect(node: ts.Node): void {
      if (
        ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) &&
        node.expression.text === binding && node.name.text === "status"
      ) found = true;
      ts.forEachChild(node, inspect);
    }
    inspect(condition);
    return found;
  };
  const exitsThroughInvalid = (statement: ts.Statement): boolean => {
    if (ts.isBlock(statement)) {
      return statement.statements.length === 1 && exitsThroughInvalid(statement.statements[0]!);
    }
    return ts.isReturnStatement(statement) && statement.expression !== undefined &&
      ts.isCallExpression(statement.expression) && ts.isIdentifier(statement.expression.expression) &&
      statement.expression.expression.text === "invalid" && statement.expression.arguments.length === 0;
  };
  for (const kind of ["model", "provider-adapter"] as const) {
    const binding = bindings.get(kind);
    if (binding === undefined) {
      violations.push(`${kind}:decode-missing`);
      continue;
    }
    const matchingGuards: ts.IfStatement[] = [];
    function collectGuards(node: ts.Node): void {
      if (ts.isIfStatement(node) && conditionChecks(node.expression, binding)) matchingGuards.push(node);
      ts.forEachChild(node, collectGuards);
    }
    collectGuards(preflight.body);
    if (matchingGuards.length === 0 || matchingGuards.some((guard) => !exitsThroughInvalid(guard.thenStatement))) {
      violations.push(`${kind}:wrong-error`);
    }
  }
  return violations.sort();
}

function namedImporters(target: string, name: string, override?: string): readonly string[] {
  const importers: string[] = [];
  for (const file of sourceFiles(MODEL_SOURCE)) {
    const source = parse(file, file === target ? override : undefined);
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) || !statement.importClause?.namedBindings ||
        !ts.isNamedImports(statement.importClause.namedBindings) ||
        !ts.isStringLiteralLike(statement.moduleSpecifier)) continue;
      if (!statement.importClause.namedBindings.elements.some((element) =>
        (element.propertyName?.text ?? element.name.text) === name)) continue;
      const resolved = ts.resolveModuleName(
        statement.moduleSpecifier.text,
        file,
        RESOLUTION_OPTIONS,
        ts.sys,
      ).resolvedModule?.resolvedFileName;
      if (resolved !== undefined && path.resolve(resolved) === target) importers.push(file);
    }
  }
  return importers.sort();
}

function stringLiteralCount(value: string, overrides: ReadonlyMap<string, string> = new Map()): number {
  let count = 0;
  for (const file of sourceFiles(MODEL_SOURCE)) {
    function visit(node: ts.Node): void {
      if (ts.isStringLiteralLike(node) && node.text === value) count += 1;
      ts.forEachChild(node, visit);
    }
    ts.forEachChild(parse(file, overrides.get(file)), visit);
  }
  return count;
}

function forbiddenResolutionAdapterState(override?: string): readonly string[] {
  const names = new Set<string>();
  const allowedConstructors = new Set(["Array", "Set", "TextEncoder"]);
  for (const file of [RESOLUTION_FREEZE_ADAPTER, RESOLUTION_CREDENTIAL_ADAPTER]) {
    function visit(node: ts.Node): void {
      if (ts.isIdentifier(node) && /(?:cache|ledger|mutex)$/i.test(node.text)) {
        names.add(node.text);
      }
      if (ts.isNewExpression(node) &&
        (!ts.isIdentifier(node.expression) || !allowedConstructors.has(node.expression.text))) {
        names.add(node.expression.getText());
      }
      ts.forEachChild(node, visit);
    }
    ts.forEachChild(parse(file, file === RESOLUTION_FREEZE_ADAPTER ? override : undefined), visit);
  }
  return [...names].sort();
}

function missingResolutionMatrixMarkers(override?: string): readonly string[] {
  const required = [
    "accessor", "throwing Proxy", "extra", "symbol", "inherited/class", "mutable",
    "wrong session", "unexpected operation", "wrong context", "wrong owner",
    "wrong snapshot ref", "wrong fingerprint", "wrong policy", "attachment present",
    "wrong bundle", "wrong receipt", "wrong resource", "observed id", "observed revision",
    "wrong ref", "wrong state", "wrong provider", "wrong created time", "reversed time",
  ];
  const present = new Set<string>();
  function visit(node: ts.Node): void {
    if (ts.isStringLiteralLike(node)) present.add(node.text);
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(parse(RESOLUTION_ADAPTER_TEST, override), visit);
  return required.filter((value) => !present.has(value));
}

function runtimeExportedNames(file: string, override?: string): readonly string[] {
  const names: string[] = [];
  for (const statement of parse(file, override).statements) {
    if (ts.isExportAssignment(statement)) {
      names.push(statement.isExportEquals ? "export=" : "default");
      continue;
    }
    if (ts.isExportDeclaration(statement)) {
      if (statement.isTypeOnly) continue;
      if (!statement.exportClause) {
        names.push("*");
      } else if (ts.isNamedExports(statement.exportClause)) {
        for (const element of statement.exportClause.elements) {
          if (!element.isTypeOnly) names.push(element.name.text);
        }
      } else {
        names.push(statement.exportClause.name.text);
      }
      continue;
    }
    const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) : undefined;
    const exported = modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) === true;
    if (!exported) continue;
    const isDefault = modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword) === true;
    if (isDefault) {
      names.push("default");
    } else if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) {
      names.push(statement.name.text);
    }
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) names.push(declaration.name.text);
      }
    }
  }
  return names;
}

function attachmentRegistryImportShape(override?: string): readonly string[] {
  const shapes: string[] = [];
  const source = parse(PROVIDER_REGISTRY_ADAPTER, override);
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteralLike(statement.moduleSpecifier)) continue;
    const resolved = ts.resolveModuleName(
      statement.moduleSpecifier.text,
      PROVIDER_REGISTRY_ADAPTER,
      RESOLUTION_OPTIONS,
      ts.sys,
    ).resolvedModule?.resolvedFileName;
    if (resolved === undefined || path.resolve(resolved) !== ADMIN_CORE_INDEX) continue;
    const clause = statement.importClause;
    if (!clause || !clause.isTypeOnly || clause.name || !clause.namedBindings ||
      !ts.isNamedImports(clause.namedBindings)) {
      shapes.push("runtime-or-non-named");
      continue;
    }
    for (const element of clause.namedBindings.elements) {
      if (element.propertyName || element.isTypeOnly) {
        shapes.push("aliased-or-nested-type");
      } else {
        shapes.push(element.name.text);
      }
    }
  }
  return shapes.sort();
}

function directIndexExports(target: string, override?: string): readonly string[] {
  const names: string[] = [];
  const source = parse(MODEL_CORE_INDEX, override);
  for (const statement of source.statements) {
    if (
      !ts.isExportDeclaration(statement) || !statement.moduleSpecifier ||
      !ts.isStringLiteralLike(statement.moduleSpecifier) || !statement.exportClause ||
      !ts.isNamedExports(statement.exportClause)
    ) continue;
    const resolved = ts.resolveModuleName(
      statement.moduleSpecifier.text,
      MODEL_CORE_INDEX,
      RESOLUTION_OPTIONS,
      ts.sys,
    ).resolvedModule?.resolvedFileName;
    if (resolved !== undefined && path.resolve(resolved) === target) {
      names.push(...statement.exportClause.elements.map((element) => element.name.text));
    }
  }
  return names.sort();
}

function forbiddenRegistryStateConstructors(override?: string): readonly string[] {
  const names = new Set<string>();
  const allowedConstructors = new Set(["Array", "TextEncoder"]);
  function visit(node: ts.Node): void {
    if (
      ts.isIdentifier(node) &&
      /^(?:Map|WeakMap|Set|WeakSet|Store|ledger|cache|mutex|state)$/i.test(node.text)
    ) names.add(node.text);
    if (ts.isNewExpression(node)) {
      if (!ts.isIdentifier(node.expression) || !allowedConstructors.has(node.expression.text)) {
        names.add(node.expression.getText());
      }
    }
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(parse(PROVIDER_REGISTRY_ADAPTER, override), visit);
  return [...names].sort();
}

function isLegacyUsageSpecifier(specifier: string | null): boolean {
  if (specifier === null) return false;
  const normalized = specifier.replace(/\\/g, "/").replace(/\.(?:[cm]?js|tsx?)$/, "");
  if (["/core/", "/adapters/", "/extensions/"].some((part) => normalized.includes(part))) {
    return false;
  }
  return /(?:^|\/)(?:domain\/usage(?:-budget-(?:codec|limits|config|accounting|visibility))?|ports\/usage-repository|application\/(?:commit-usage|usage-receipt-store))$/.test(normalized) ||
    normalized === "./usage" || /^\.\/usage-budget-(?:codec|limits|config|accounting|visibility)$/.test(normalized);
}

function usageDependencyViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  const kernelStore = path.join(SDK_SOURCE, "kernel/store.ts");
  const kernelClock = path.join(SDK_SOURCE, "kernel/clock.ts");
  const kernelFingerprint = path.join(SDK_SOURCE, "kernel/atomic-commit-fingerprint.ts");
  const allowed = new Map<string, ReadonlySet<string>>([
    [USAGE_CORE_TARGETS[0]!, new Set([KERNEL_CORE_INDEX, KERNEL_IDENTITY, KERNEL_SHA256])],
    [USAGE_CORE_TARGETS[1]!, new Set([KERNEL_IDENTITY, USAGE_CORE_TARGETS[0]!])],
    [USAGE_CORE_TARGETS[2]!, new Set([USAGE_CORE_TARGETS[0]!, USAGE_CORE_TARGETS[1]!])],
    [USAGE_STORE_ADAPTER, new Set([
      KERNEL_IDENTITY, kernelStore, kernelFingerprint, KERNEL_SHA256,
      USAGE_CORE_TARGETS[0]!, USAGE_CORE_TARGETS[1]!,
    ])],
    [USAGE_TERMINAL_ADAPTER, new Set([
      kernelClock, KERNEL_CORE_INDEX, KERNEL_IDENTITY, MODEL_CORE_INDEX,
    ])],
    [USAGE_BUDGET_EXTENSION_TARGETS[0]!, new Set([USAGE_CORE_TARGETS[0]!])],
    [USAGE_BUDGET_EXTENSION_TARGETS[1]!, new Set([
      USAGE_BUDGET_EXTENSION_TARGETS[0]!, USAGE_CORE_TARGETS[0]!,
    ])],
    [USAGE_BUDGET_EXTENSION_TARGETS[2]!, new Set([
      KERNEL_CORE_INDEX, KERNEL_IDENTITY, USAGE_BUDGET_EXTENSION_TARGETS[1]!, USAGE_CORE_TARGETS[0]!,
    ])],
    [USAGE_BUDGET_EXTENSION_TARGETS[3]!, new Set([
      USAGE_BUDGET_EXTENSION_TARGETS[0]!, USAGE_CORE_TARGETS[0]!,
    ])],
    [USAGE_BUDGET_EXTENSION_TARGETS[4]!, new Set([
      KERNEL_CORE_INDEX, KERNEL_IDENTITY, USAGE_CORE_TARGETS[0]!,
    ])],
  ]);
  return resolvedEdges(USAGE_TARGETS, overrides).filter((edge) =>
    edge.resolvedFile === null || !allowed.get(edge.fromFile)?.has(edge.resolvedFile),
  );
}

function usageTopologyViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  const files = [...new Set([
    ...sourceFiles(SDK_SOURCE),
    ...USAGE_DIRECT_TESTS,
    ...[...overrides.keys()].filter((file) => file.endsWith(".ts")),
  ])].sort();
  return resolvedEdges(files, overrides).filter((edge) =>
    USAGE_LEGACY_FILES.includes(edge.fromFile) ||
    (edge.resolvedFile === null && isLegacyUsageSpecifier(edge.specifier)) ||
    (edge.resolvedFile !== null && USAGE_LEGACY_FILES.includes(edge.resolvedFile)) ||
    (USAGE_CORE_TARGETS.includes(edge.fromFile) && edge.resolvedFile === MODEL_CORE_INDEX),
  );
}

function usageTargetSetViolations(candidate: readonly string[]): readonly string[] {
  const expected = new Set(USAGE_TARGETS);
  const actual = new Set(candidate);
  return [
    ...USAGE_TARGETS.filter((file) => !actual.has(file)).map((file) => `missing:${file}`),
    ...candidate.filter((file) => !expected.has(file)).map((file) => `extra:${file}`),
    ...candidate.filter((file) => !existsSync(file)).map((file) => `absent:${file}`),
  ].sort();
}

function usageStaticTestConsumers(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  return [...new Set(resolvedEdges(sourceFiles(SDK_TEST_SOURCE), overrides)
    .filter((edge) => edge.syntax === "import" && edge.resolvedFile !== null &&
      USAGE_TARGETS.includes(edge.resolvedFile))
    .map((edge) => edge.fromFile))].sort();
}

function usageExternalProductionConsumers(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  return resolvedEdges(sourceFiles(SDK_SOURCE), overrides).filter((edge) =>
    edge.resolvedFile !== null && USAGE_TARGETS.includes(edge.resolvedFile) &&
    !USAGE_TARGETS.includes(edge.fromFile) && edge.fromFile !== MODEL_CORE_INDEX,
  );
}

function usageBudgetProductionImporters(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly ResolvedEdge[] {
  return resolvedEdges(sourceFiles(SDK_SOURCE), overrides).filter((edge) =>
    edge.resolvedFile !== null && USAGE_BUDGET_EXTENSION_TARGETS.includes(edge.resolvedFile) &&
    !USAGE_BUDGET_EXTENSION_TARGETS.includes(edge.fromFile),
  );
}

function usageIndexViolations(override?: string): readonly string[] {
  const source = parse(MODEL_CORE_INDEX, override);
  const projected: string[] = [];
  const violations: string[] = [];
  for (const statement of source.statements) {
    if (!ts.isExportDeclaration(statement) || !statement.moduleSpecifier ||
      !ts.isStringLiteralLike(statement.moduleSpecifier)) continue;
    const resolved = ts.resolveModuleName(
      statement.moduleSpecifier.text,
      MODEL_CORE_INDEX,
      RESOLUTION_OPTIONS,
      ts.sys,
    ).resolvedModule?.resolvedFileName;
    if (resolved === undefined) continue;
    const target = path.resolve(resolved);
    if (!USAGE_TARGETS.includes(target)) continue;
    if (!statement.exportClause || !ts.isNamedExports(statement.exportClause)) {
      violations.push(`non-named:${target}`);
      continue;
    }
    if (USAGE_CORE_TARGETS.includes(target)) projected.push(target);
    else violations.push(`non-core:${target}`);
  }
  for (const target of USAGE_CORE_TARGETS) {
    const count = projected.filter((file) => file === target).length;
    if (count !== 1) violations.push(`projector:${target}:${count}`);
    if (JSON.stringify(directIndexExports(target, override)) !==
      JSON.stringify(USAGE_INDEX_EXPORTS.get(target))) violations.push(`declarations:${target}`);
    if (JSON.stringify(exportedDeclarationNames(target)) !==
      JSON.stringify(USAGE_INDEX_EXPORTS.get(target))) violations.push(`source-declarations:${target}`);
  }
  return violations.sort();
}

function usageExactRefViolations(
  overrides: ReadonlyMap<string, string> = new Map(),
): readonly string[] {
  const expectedCalls = new Map<string, Readonly<{ decoder: number; encoder: number }>>([
    [USAGE_EXACT_REF_TARGETS[0]!, { decoder: 1, encoder: 1 }],
    [USAGE_EXACT_REF_TARGETS[1]!, { decoder: 1, encoder: 0 }],
    [USAGE_EXACT_REF_TARGETS[2]!, { decoder: 1, encoder: 0 }],
    [USAGE_EXACT_REF_TARGETS[3]!, { decoder: 1, encoder: 0 }],
  ]);
  const violations: string[] = [];
  for (const file of USAGE_EXACT_REF_TARGETS) {
    const source = parse(file, overrides.get(file));
    const imported = resolvedKernelExactRefBindings(source, file);
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) || !statement.importClause?.namedBindings ||
        !ts.isNamedImports(statement.importClause.namedBindings) ||
        !ts.isStringLiteralLike(statement.moduleSpecifier)) continue;
      const exactNames = statement.importClause.namedBindings.elements.filter((element) =>
        ["decodeExactRefV1", "encodeCanonicalExactRefV1"].includes(
          element.propertyName?.text ?? element.name.text,
        ));
      if (exactNames.length === 0) continue;
      const resolved = ts.resolveModuleName(
        statement.moduleSpecifier.text,
        file,
        RESOLUTION_OPTIONS,
        ts.sys,
      ).resolvedModule?.resolvedFileName;
      if (resolved === undefined || path.resolve(resolved) !== KERNEL_CORE_INDEX) {
        violations.push(`${file}:owner`);
      }
    }
    const calls: Array<Readonly<{ name: string; declaration: ts.VariableDeclaration | null; scope: ts.Node }>> = [];
    const containingScope = (node: ts.Node): ts.Node => {
      let current: ts.Node | undefined = node.parent;
      while (current && !ts.isFunctionLike(current) && !ts.isSourceFile(current)) current = current.parent;
      return current ?? source;
    };
    function collect(node: ts.Node): void {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) &&
        imported.all.has(node.expression.text)) {
        const declaration = ts.isVariableDeclaration(node.parent) && node.parent.initializer === node &&
          ts.isIdentifier(node.parent.name) ? node.parent : null;
        calls.push({
          name: declaration && ts.isIdentifier(declaration.name) ? declaration.name.text : "",
          declaration,
          scope: containingScope(node),
        });
      }
      ts.forEachChild(node, collect);
    }
    collect(source);
    const expected = expectedCalls.get(file)!;
    const decoderCalls = calls.filter((call) => call.declaration &&
      ts.isCallExpression(call.declaration.initializer!) &&
      ts.isIdentifier(call.declaration.initializer!.expression) &&
      imported.decoders.has(call.declaration.initializer!.expression.text)).length;
    const encoderCalls = calls.length - decoderCalls;
    if (decoderCalls !== expected.decoder) violations.push(`${file}:decoder-count:${decoderCalls}`);
    if (encoderCalls !== expected.encoder) violations.push(`${file}:encoder-count:${encoderCalls}`);
    for (const call of calls) {
      if (!call.declaration) {
        violations.push(`${file}:unbound-call`);
        continue;
      }
      let guarded = false;
      function inspect(node: ts.Node): void {
        if (ts.isIfStatement(node) && node.getStart(source) > call.declaration!.end) {
          const condition = node.expression.getText(source).replace(/\s/g, "");
          const rejects = condition.includes(`${call.name}.status!=="ok"`) ||
            condition.includes(`${call.name}.status!='ok'`) ||
            condition.includes(`${call.name}.status==="invalid"`) ||
            condition.includes(`${call.name}.status=='invalid'`);
          const exits = ts.isReturnStatement(node.thenStatement) || ts.isThrowStatement(node.thenStatement) ||
            (ts.isBlock(node.thenStatement) && node.thenStatement.statements.some((statement) =>
              ts.isReturnStatement(statement) || ts.isThrowStatement(statement)));
          if (rejects && exits) guarded = true;
        }
        ts.forEachChild(node, inspect);
      }
      inspect(call.scope);
      if (!guarded) violations.push(`${file}:${call.name}:unchecked`);
    }
    const text = source.getFullText();
    for (const forbidden of [
      "admin/core/domain/exact-ref", "canonicalExactRefBytes", "validateExactRef", "REF_KEYS",
    ]) if (text.includes(forbidden)) violations.push(`${file}:forbidden:${forbidden}`);
    if (/\[\s*["']kind["']\s*,\s*["']id["']\s*,\s*["']revision["']\s*\]/.test(text)) {
      violations.push(`${file}:local-grammar`);
    }
  }
  return violations.sort();
}

describe("WO-ITEM-02-039 SecretIngress Kernel core owner", () => {
  it("keeps one runtime-erased declaration and one named Kernel core type export", () => {
    expect(sdkDeclarationLocations("SecretIngress")).toEqual([KERNEL_SECRET_INGRESS]);
    expect(namedExports(KERNEL_CORE_INDEX, "SecretIngress")).toBe(1);
    expect(namedExports(path.join(SDK_SOURCE, "host/contract.ts"), "SecretIngress")).toBe(0);
    expect(runtimeExportedNames(KERNEL_SECRET_INGRESS)).toEqual([]);
    expect(runtimeExportedNames(KERNEL_CORE_INDEX)).not.toContain("SecretIngress");
  });

  it("routes Host and both current Model consumers to the same type-only owner", () => {
    const expected = [{ resolvedFile: KERNEL_CORE_INDEX, typeOnly: true }];
    expect(namedTypeImportTargets(
      path.join(SDK_SOURCE, "host/contract.ts"),
      "SecretIngress",
    )).toEqual(expected);
    expect(namedTypeImportTargets(CREDENTIAL_HOST_PORT, "SecretIngress")).toEqual(expected);
    expect(namedTypeImportTargets(CREDENTIAL_HOST_ADAPTER, "SecretIngress")).toEqual(expected);
  });

  it("rejects duplicate declaration and Host-owned Model import mutants", () => {
    const duplicate = `${readFileSync(CREDENTIAL_HOST_PORT, "utf8")}\n` +
      "type SecretIngress = { readonly plaintext: Uint8Array };\n";
    expect(sdkDeclarationLocations("SecretIngress", new Map([
      [CREDENTIAL_HOST_PORT, duplicate],
    ]))).toEqual([KERNEL_SECRET_INGRESS, CREDENTIAL_HOST_PORT].sort());

    const portSource = readFileSync(CREDENTIAL_HOST_PORT, "utf8");
    const hostImport = portSource.replace(
      'from "../../../kernel/core/index.js";',
      'from "../../../host/contract.js";',
    );
    expect(namedTypeImportTargets(CREDENTIAL_HOST_PORT, "SecretIngress", hostImport)).toEqual([
      { resolvedFile: path.join(SDK_SOURCE, "host/contract.ts"), typeOnly: true },
    ]);
  });
});

describe("WO-ITEM-03-026 Model Provider core topology", () => {
  it("has an explicit core barrel, no legacy owners, and only the closed dependency allow set", () => {
    expect(LEGACY_FILES.filter(existsSync)).toEqual([]);
    expect(coreDependencyViolations()).toEqual([]);
    expect(scopedProviderDependencyViolations()).toEqual([]);

    const index = parse(MODEL_CORE_INDEX);
    const exports = index.statements.filter(ts.isExportDeclaration);
    expect(exports.length).toBeGreaterThan(0);
    for (const statement of exports) {
      expect(statement.exportClause && ts.isNamedExports(statement.exportClause)).toBe(true);
      expect(statement.moduleSpecifier && ts.isStringLiteralLike(statement.moduleSpecifier)).toBe(true);
      const specifier = (statement.moduleSpecifier as ts.StringLiteralLike).text;
      expect(specifier).toMatch(/^\.\/(?:domain|application|ports)\//);
      expect(specifier).not.toMatch(/^\.\/(?:adapters?|public|testing|extensions?)\//);
    }
  });

  it("exports the three Provider core targets only through the explicit core index", () => {
    expect(providerCoreDeepImportViolations()).toEqual([]);
    expect(directIndexExports(PROVIDER_CANONICAL)).toEqual([
      "CanonicalModelEvent",
      "CanonicalModelRequest",
      "CanonicalModelResult",
      "ProviderCancellationReason",
      "ProviderFailure",
      "ProviderMessage",
      "ProviderMessagePart",
      "ProviderRequestOptions",
      "ProviderStructuredOutput",
      "ProviderToolChoice",
      "ProviderToolDefinition",
      "ProviderWireFrame",
      "ProviderWireRequest",
      "validateCanonicalModelEvents",
      "validateCanonicalModelRequest",
      "validateCanonicalModelResult",
      "validateProviderFailure",
      "validateProviderWireFrame",
      "validateProviderWireRequest",
    ].sort());
    expect(directIndexExports(PROVIDER_ADAPTER_PORT)).toEqual([
      "PreparedProviderCall",
      "ProviderAdapter",
      "ProviderStreamState",
      "ProviderTransition",
    ].sort());
    expect(directIndexExports(PROVIDER_REGISTRY_PORT)).toEqual([
      "ProviderAdapterRegistry",
      "ProviderAdapterUseLease",
    ].sort());
  });

  it("keeps registry declarations, exported factory, attachment importer, and state owner exact", () => {
    expect(declarationLocations("ProviderAdapterRegistry")).toEqual([PROVIDER_REGISTRY_PORT]);
    expect(declarationLocations("ProviderAdapterUseLease")).toEqual([PROVIDER_REGISTRY_PORT]);
    expect(declarationLocations("createProviderAdapterRegistry")).toEqual([PROVIDER_REGISTRY_ADAPTER]);
    expect(runtimeExportedNames(PROVIDER_REGISTRY_ADAPTER)).toEqual(["createProviderAdapterRegistry"]);
    const attachmentImporters = sourceFiles(MODEL_SOURCE).filter((file) =>
      readFileSync(file, "utf8").includes("ExecutableAttachmentRegistry"));
    expect(attachmentImporters).toEqual([PROVIDER_REGISTRY_ADAPTER]);
    expect(attachmentRegistryImportShape()).toEqual([
      "ExecutableAttachmentDescriptor",
      "ExecutableAttachmentRegistry",
    ]);
    expect(modelIdentifierCallCount("createExecutableAttachmentRegistry")).toBe(0);
    expect(forbiddenRegistryStateConstructors()).toEqual([]);
  });

  it("rejects a same-module direct Provider core import mutant", () => {
    const mutant = path.join(MODEL_SOURCE, "public/resolution.ts");
    const violations = providerCoreDeepImportViolations(new Map([
      [mutant, `import "../core/domain/canonical-model.js";`],
    ]));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({ fromFile: mutant, resolvedFile: PROVIDER_CANONICAL });
  });

  it.each([
    ["production", path.join(MODEL_SOURCE, "public/resolution.ts"), `import "../domain/canonical-model.js";`],
    ["test", path.join(ITEM_TEST_SOURCE, "provider-contract.test.ts"), `import "../../src/model/ports/provider-adapter.js";`],
  ] as const)("rejects the old %s Provider import mutant", (_label, mutant, source) => {
    const violations = scopedProviderDependencyViolations(new Map([[mutant, source]]));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({ fromFile: mutant, resolvedFile: null });
    expect(isLegacyProviderSpecifier(violations[0]!.specifier)).toBe(true);
  });

  it("rejects duplicate and differently named exported registry factories", () => {
    const source = readFileSync(PROVIDER_REGISTRY_ADAPTER, "utf8");
    const duplicate = `${source}\nexport function createProviderAdapterRegistry(): never { throw new Error(); }\n`;
    const alias = `${source}\nexport { createProviderAdapterRegistry as createAlternateRegistry };\n`;
    expect(runtimeExportedNames(PROVIDER_REGISTRY_ADAPTER, duplicate)).toEqual([
      "createProviderAdapterRegistry",
      "createProviderAdapterRegistry",
    ]);
    expect(runtimeExportedNames(PROVIDER_REGISTRY_ADAPTER, alias)).toEqual([
      "createProviderAdapterRegistry",
      "createAlternateRegistry",
    ]);
  });

  it("rejects runtime factory alias, second registry state, and factory call mutants", () => {
    const source = readFileSync(PROVIDER_REGISTRY_ADAPTER, "utf8");
    const runtimeAlias = source.replace(
      `import type {\n  ExecutableAttachmentDescriptor,\n  ExecutableAttachmentRegistry,\n} from "../../admin/core/index.js";`,
      `import { createExecutableAttachmentRegistry as makeOwner } from "../../admin/core/index.js";`,
    );
    const secondState = `${source}\nconst shadowState = new Set();\n`;
    const secondFactory = `${source}\ncreateExecutableAttachmentRegistry({});\n`;
    expect(attachmentRegistryImportShape(runtimeAlias)).toEqual(["runtime-or-non-named"]);
    expect(forbiddenRegistryStateConstructors(secondState)).toEqual(["Set"]);
    expect(identifierCallCount(
      PROVIDER_REGISTRY_ADAPTER,
      "createExecutableAttachmentRegistry",
      secondFactory,
    )).toBe(1);
  });

  it.each([
    ["static import", `import "../../../host/contract.js";`, "import"],
    ["export-from", `export { createRuntimeHostError } from "../../../kernel/runtime-error.js";`, "export-from"],
    ["import equals", `import host = require("../../../host/contract.js");`, "import-equals"],
    ["dynamic import", `void import("../../../storage/atomic-store.js");`, "dynamic-import"],
    ["require", `const host = require("../../../admin/core/domain/errors.js");`, "require"],
  ] as const)("rejects the %s dependency mutant by resolved target", (_label, source, syntax) => {
    const mutant = path.join(MODEL_CORE, "domain/model.ts");
    const violations = coreDependencyViolations(new Map([[mutant, source]]));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({ fromFile: mutant, syntax });
    const resolvedFile = violations[0]!.resolvedFile;
    expect(resolvedFile).not.toBeNull();
    if (resolvedFile === null) throw new Error("expected resolved forbidden target");
    expect(allowedCoreTarget(resolvedFile)).toBe(false);
  });

  it.each([
    ["computed dynamic import", `const target = "../../../host/contract.js"; void import(target);`, "dynamic-import"],
    ["two-argument dynamic import", `void import("../../../host/contract.js", { with: { type: "json" } });`, "dynamic-import"],
    ["require alias", `const load = require; void load("../../../host/contract.js");`, "require-alias"],
    ["unresolved specifier", `import "../../../host/not-a-real-module.js";`, "import"],
  ] as const)("rejects the %s dependency mutant before target admission", (_label, source, syntax) => {
    const mutant = path.join(MODEL_CORE, "domain/model.ts");
    const violations = coreDependencyViolations(new Map([[mutant, source]]));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({ fromFile: mutant, syntax, resolvedFile: null });
  });

  it("denies every foreign production deep import of Model core internals", () => {
    const deepDirectories = ["domain", "application", "ports"].map((part) => path.join(MODEL_CORE, part));
    const consumers = sourceFiles(SDK_SOURCE).filter((file) => !isInside(file, MODEL_SOURCE));
    const violations = resolvedEdges(consumers).filter((edge) =>
      edge.specifier === null ||
      (edge.resolvedFile !== null && deepDirectories.some((directory) => isInside(edge.resolvedFile!, directory))),
    );
    expect(violations).toEqual([]);
  });

  it("keeps one catalog registration, decoder owner, write owner, store and ledger", () => {
    expect(declarationLocations("createModelAdminRegistration")).toEqual([MODEL_CATALOG_ADAPTER]);
    expect(declarationLocations("MODEL_NO_ACTIVE_REFERENCE_DECLARATION")).toEqual([MODEL_CATALOG_ADAPTER]);
    expect(declarationLocations("acceptedModelAdminErrorCode")).toEqual([MODEL_CATALOG_ADAPTER]);
    expect(declarationLocations("acceptedModelRuntimeErrorCode")).toEqual([MODEL_CATALOG_ADAPTER]);
    expect(identifierCallCount(MODEL_CATALOG_ADAPTER, "createAdminMutationLedger")).toBe(1);
    expect(identifierCallCount(MODEL_CATALOG_ADAPTER, "createAdminMutationService")).toBe(1);
    expect(identifierCallCount(MODEL_CATALOG_ADAPTER, "createAdminQueryService")).toBe(1);
    expect(identifierCallCount(MODEL_CATALOG_ADAPTER, "createAdminDeleteService")).toBe(1);
    expect(resolvedEdges([MODEL_CATALOG_ADAPTER]).some((edge) =>
      edge.resolvedFile !== null && isInside(edge.resolvedFile, path.join(SDK_SOURCE, "storage")),
    )).toBe(false);

    const credentialIdentifiers = new Set<string>();
    function visit(node: ts.Node): void {
      if (ts.isIdentifier(node)) credentialIdentifiers.add(node.text);
      ts.forEachChild(node, visit);
    }
    ts.forEachChild(parse(CREDENTIAL_REGISTRATION), visit);
    expect(credentialIdentifiers.has("createModelAdminRegistration")).toBe(false);
    expect(credentialIdentifiers.has("MODEL_NO_ACTIVE_REFERENCE_DECLARATION")).toBe(false);
  });
});

describe("WO-ITEM-03-027 Model Resolution core topology", () => {
  it("atomically removes legacy Resolution sources/specifiers and closes core dependencies", () => {
    expect(LEGACY_FILES.filter((file) => file.includes("resolution") && existsSync(file))).toEqual([]);
    expect(scopedResolutionDependencyViolations()).toEqual([]);
    expect(coreDependencyViolations()).toEqual([]);
    expect(resolutionCoreDeepImportViolations()).toEqual([]);
  });

  it("exports the complete Resolution core only through the explicit index", () => {
    expect(directIndexExports(RESOLUTION_DOMAIN)).toEqual([
      "FrozenResolutionFacts",
      "ModelCapabilityRequirementV1",
      "ModelResolutionError",
      "ModelResolutionErrorCode",
      "ModelResolutionErrorRecovery",
      "ModelResolutionPurposeBindingV1",
      "ModelResolutionReceipt",
      "ModelResolutionReceiptV1",
      "ModelResolutionService",
      "ModelResolutionSource",
      "ModelResolvedUseV1",
      "ReplayModelResolutionByKeyInputV1",
      "ReplayModelResolutionByKeyResultV1",
      "ResolveModelInput",
      "ResolveModelInputV1",
      "ResolveModelSelectionV1",
      "assertExpectedSession",
      "assertFactoryOwner",
      "assertRequirementMatch",
      "canonicalModelCapabilitiesJson",
      "canonicalRequirementJson",
      "computeCapabilityContextDigestFromInput",
      "computeCapabilityContextDigestFromReceipt",
      "computeCapabilityFingerprint",
      "computeCapabilityRequirementDigest",
      "computeResolutionReceiptDigest",
      "copyResolutionReceipt",
      "createModelResolutionError",
      "extractFrozenResolutionFacts",
      "finalizeResolutionError",
      "inspectCredentialOrThrow",
      "isModelResolutionError",
      "mapAttachmentError",
      "mapGenericDependencyError",
      "mapModelLookupError",
      "mapPurposeLookupError",
      "modelCapabilitiesWithinProvider",
      "parseModelCapabilityRequirement",
      "parseModelResolutionReceipt",
      "parseReplayModelResolutionByKeyInput",
      "parseResolveModelInput",
      "projectResolutionReceipt",
      "purposeCatalogRefFromBinding",
      "requirementSatisfiedByModel",
    ].sort());
    expect(directIndexExports(RESOLUTION_APPLICATION)).toEqual(["createModelResolutionService"]);
    expect(directIndexExports(RESOLUTION_PORT)).toEqual([
      "ModelResolutionCredentialPort",
      "ModelResolutionCredentialSnapshot",
      "ModelResolutionDigest",
      "ModelResolutionFreezeInput",
      "ModelResolutionFreezePort",
      "ModelResolutionFrozenReceipt",
      "ModelResolutionFrozenUse",
      "ModelResolutionReadBundleInput",
      "ModelResolutionReadByCommandKeyInput",
      "ModelResolutionReadByCommandKeyResult",
      "ModelResolutionResolveForUseInput",
    ].sort());
  });

  it("keeps Resolution Port/service/adapter/codec/decoder/projector owners unique", () => {
    expect(declarationLocations("ModelResolutionService")).toEqual([RESOLUTION_DOMAIN]);
    expect(declarationLocations("createModelResolutionService")).toEqual([RESOLUTION_APPLICATION]);
    expect(declarationLocations("ModelResolutionFreezePort")).toEqual([RESOLUTION_PORT]);
    expect(declarationLocations("ModelResolutionCredentialPort")).toEqual([RESOLUTION_PORT]);
    expect(declarationLocations("createModelResolutionFreezeAdapter")).toEqual([RESOLUTION_FREEZE_ADAPTER]);
    expect(declarationLocations("createModelResolutionCredentialAdapter")).toEqual([RESOLUTION_CREDENTIAL_ADAPTER]);
    expect(declarationLocations("createModelCatalogStoredRecordCodec")).toEqual([MODEL_CATALOG_ADAPTER]);
    expect(declarationLocations("decodeModelAdapterDependencyError")).toEqual([MODEL_CATALOG_ADAPTER]);
    expect(declarationLocations("acceptedModelAdminErrorCode")).toEqual([MODEL_CATALOG_ADAPTER]);
    expect(declarationLocations("acceptedModelRuntimeErrorCode")).toEqual([MODEL_CATALOG_ADAPTER]);
    expect(declarationLocations("projectModelCatalogPortSnapshot")).toEqual([MODEL_CATALOG_ADAPTER]);
    expect(declarationLocations("decodeCredentialError")).toEqual([RESOLUTION_CREDENTIAL_ADAPTER]);
    expect(declarationLocations("projectSnapshot")).toEqual([RESOLUTION_CREDENTIAL_ADAPTER]);
    expect(identifierCallCount(MODEL_CATALOG_ADAPTER, "createAdminStoredRecordCodec")).toBe(1);
    expect(identifierCallCount(RESOLUTION_FREEZE_ADAPTER, "createAdminFreezeService")).toBe(1);
    expect(stringLiteralCount("admin-snapshot-model")).toBe(1);
    expect(namedImporters(MODEL_CATALOG_ADAPTER, "createModelCatalogStoredRecordCodec")).toEqual([
      RESOLUTION_FREEZE_ADAPTER,
    ]);
    expect(namedImporters(MODEL_CATALOG_ADAPTER, "decodeModelAdapterDependencyError")).toEqual([
      RESOLUTION_FREEZE_ADAPTER,
    ]);
    expect(namedImporters(MODEL_CATALOG_ADAPTER, "projectModelCatalogPortSnapshot")).toEqual([
      RESOLUTION_FREEZE_ADAPTER,
    ]);
    expect(forbiddenResolutionAdapterState()).toEqual([]);
  });

  it("keeps both adapter factories internal and excludes codec/decoder/projector from the core barrel", () => {
    expect(runtimeExportedNames(RESOLUTION_FREEZE_ADAPTER)).toEqual(["createModelResolutionFreezeAdapter"]);
    expect(runtimeExportedNames(RESOLUTION_CREDENTIAL_ADAPTER)).toEqual(["createModelResolutionCredentialAdapter"]);
    const coreEdges = resolvedEdges([MODEL_CORE_INDEX]);
    expect(coreEdges.some((edge) => edge.resolvedFile === MODEL_CATALOG_ADAPTER)).toBe(false);
    expect(runtimeExportedNames(MODEL_CORE_INDEX)).not.toEqual(expect.arrayContaining([
      "createModelCatalogStoredRecordCodec",
      "decodeModelAdapterDependencyError",
      "projectModelCatalogPortSnapshot",
      "createModelResolutionFreezeAdapter",
      "createModelResolutionCredentialAdapter",
    ]));
  });

  it("rejects old Resolution and non-adapter direct core import mutants", () => {
    const publicResolution = path.join(MODEL_SOURCE, "public/resolution.ts");
    const legacy = scopedResolutionDependencyViolations(new Map([
      [publicResolution, `import "../domain/resolution.js";`],
    ]));
    expect(legacy).toHaveLength(1);
    expect(legacy[0]).toMatchObject({ fromFile: publicResolution, resolvedFile: null });
    expect(isLegacyResolutionSpecifier(legacy[0]!.specifier)).toBe(true);

    const direct = resolutionCoreDeepImportViolations(new Map([
      [publicResolution, `import "../core/domain/resolution.js";`],
    ]));
    expect(direct).toHaveLength(1);
    expect(direct[0]).toMatchObject({ fromFile: publicResolution, resolvedFile: RESOLUTION_DOMAIN });
  });

  it("rejects static/export/import-equals/dynamic/require/alias Resolution core dependency mutants", () => {
    const cases = [
      [`import "../../../admin/core/domain/errors.js";`, "import"],
      [`export * from "../../../host/contract.js";`, "export-from"],
      [`import raw = require("../../../admin/core/application/freeze-service.js");`, "import-equals"],
      [`void import("../../../storage/atomic-store.js");`, "dynamic-import"],
      [`const raw = require("../../../model/application/credential-admin.js");`, "require"],
      [`const load = require; void load("../../../host/contract.js");`, "require-alias"],
    ] as const;
    for (const [source, syntax] of cases) {
      const violations = coreDependencyViolations(new Map([[RESOLUTION_DOMAIN, source]]));
      expect(violations).toHaveLength(1);
      expect(violations[0]).toMatchObject({ fromFile: RESOLUTION_DOMAIN, syntax });
    }
  });

  it("kills duplicate/alias/default/export-assignment factory and second codec/decoder/state mutants", () => {
    const freezeSource = readFileSync(RESOLUTION_FREEZE_ADAPTER, "utf8");
    const catalogSource = readFileSync(MODEL_CATALOG_ADAPTER, "utf8");
    const duplicateFactory = `${freezeSource}\nexport function createModelResolutionFreezeAdapter(): never { throw new Error(); }\n`;
    const aliasFactory = `${freezeSource}\nexport { createModelResolutionFreezeAdapter as alternateFreezeAdapter };\n`;
    const defaultFactory = `${freezeSource}\nexport default createModelResolutionFreezeAdapter;\n`;
    const assignmentFactory = `${freezeSource}\nexport = createModelResolutionFreezeAdapter;\n`;
    expect(runtimeExportedNames(RESOLUTION_FREEZE_ADAPTER, duplicateFactory)).toEqual([
      "createModelResolutionFreezeAdapter", "createModelResolutionFreezeAdapter",
    ]);
    expect(runtimeExportedNames(RESOLUTION_FREEZE_ADAPTER, aliasFactory)).toEqual([
      "createModelResolutionFreezeAdapter", "alternateFreezeAdapter",
    ]);
    expect(runtimeExportedNames(RESOLUTION_FREEZE_ADAPTER, defaultFactory)).toEqual([
      "createModelResolutionFreezeAdapter", "default",
    ]);
    expect(runtimeExportedNames(RESOLUTION_FREEZE_ADAPTER, assignmentFactory)).toEqual([
      "createModelResolutionFreezeAdapter", "export=",
    ]);
    expect(identifierCallCount(
      MODEL_CATALOG_ADAPTER,
      "createAdminStoredRecordCodec",
      `${catalogSource}\ncreateAdminStoredRecordCodec({});\n`,
    )).toBe(2);
    expect(stringLiteralCount("admin-snapshot-model", new Map([
      [MODEL_CATALOG_ADAPTER, `${catalogSource}\nconst alternateCodecId = "admin-snapshot-model";\n`],
    ]))).toBe(2);
    expect(forbiddenResolutionAdapterState(`${freezeSource}\nconst shadowCache = new Map();\n`)).toEqual([
      "Map", "shadowCache",
    ]);
  });

  it("pins closed trust-boundary guards and representative malformed DTO mutants", () => {
    for (const file of [RESOLUTION_FREEZE_ADAPTER, RESOLUTION_CREDENTIAL_ADAPTER]) {
      expect(identifierCallCount(file, "getOwnPropertyDescriptor")).toBeGreaterThan(0);
      expect(identifierCallCount(file, "ownKeys")).toBeGreaterThan(0);
      expect(identifierCallCount(file, "isFrozen")).toBeGreaterThan(0);
      expect(identifierCallCount(file, "getPrototypeOf")).toBeGreaterThan(0);
    }
    expect(missingResolutionMatrixMarkers()).toEqual([]);
    const matrixSource = readFileSync(RESOLUTION_ADAPTER_TEST, "utf8");
    expect(missingResolutionMatrixMarkers(matrixSource.replace('"throwing Proxy"', '"proxy omitted"'))).toEqual([
      "throwing Proxy",
    ]);
  });
});

describe("WO-ITEM-03-032 Credential core topology", () => {
  const credentialCoreFiles = Object.freeze([
    CREDENTIAL_DOMAIN,
    CREDENTIAL_APPLICATION,
    CREDENTIAL_ADMIN_PORT,
    CREDENTIAL_HOST_PORT,
  ]);

  it("removes all five legacy files and keeps Credential core on the exact dependency whitelist", () => {
    expect(LEGACY_FILES.slice(0, 5).filter(existsSync)).toEqual([]);
    const violations = resolvedEdges(credentialCoreFiles).filter((edge) =>
      edge.resolvedFile === null || !(
        isInside(edge.resolvedFile, MODEL_CORE) ||
        isInside(edge.resolvedFile, KERNEL_CORE) ||
        edge.resolvedFile === KERNEL_IDENTITY ||
        edge.resolvedFile === KERNEL_SHA256
      ),
    );
    expect(violations).toEqual([]);
    for (const file of sourceFiles(MODEL_SOURCE).filter((candidate) =>
      !isInside(candidate, MODEL_CORE),
    )) {
      const source = readFileSync(file, "utf8");
      expect(source).not.toMatch(
        /from\s+["'](?:\.\.\/)*(?:admin-registration|domain\/credential|application\/credential-admin|ports\/credential-(?:admin|host))\.js["']/,
      );
    }
  });

  it("exports only real Credential core declarations and keeps adapter/testing outside the index", () => {
    expect(directIndexExports(CREDENTIAL_ADMIN_PORT)).toEqual([
      "CredentialAdminDeleteReceipt",
      "CredentialAdminMutationReceipt",
      "CredentialAdminPortError",
      "CredentialAdminPortErrorCode",
      "CredentialAdminRegistration",
      "CredentialAdminSnapshot",
    ].sort());
    expect(directIndexExports(CREDENTIAL_HOST_PORT)).toEqual(["CredentialHostPort"]);
    const indexTargets = resolvedEdges([MODEL_CORE_INDEX]).map((edge) => edge.resolvedFile);
    expect(indexTargets).not.toContain(CREDENTIAL_REGISTRATION);
    expect(indexTargets).not.toContain(CREDENTIAL_CONFORMANCE);
  });

  it("keeps Credential Port, projectors, translators and factories uniquely owned", () => {
    expect(declarationLocations("CredentialAdminRegistration")).toEqual([CREDENTIAL_ADMIN_PORT]);
    expect(declarationLocations("createCredentialAdminPortError")).toEqual([CREDENTIAL_APPLICATION]);
    expect(declarationLocations("isCredentialAdminPortError")).toEqual([CREDENTIAL_APPLICATION]);
    expect(declarationLocations("credentialAdminPortErrorProvenance")).toEqual([
      CREDENTIAL_APPLICATION,
    ]);
    expect(declarationLocations("createCredentialDomainError")).toEqual([CREDENTIAL_DOMAIN]);
    expect(declarationLocations("isCredentialDomainError")).toEqual([CREDENTIAL_DOMAIN]);
    expect(declarationLocations("credentialDomainErrorProvenance")).toEqual([CREDENTIAL_DOMAIN]);
    expect(declarationLocations("projectCredentialAdminSnapshot")).toEqual([CREDENTIAL_REGISTRATION]);
    expect(declarationLocations("projectCredentialAdminMutationReceipt")).toEqual([CREDENTIAL_REGISTRATION]);
    expect(declarationLocations("projectCredentialAdminDeleteReceipt")).toEqual([CREDENTIAL_REGISTRATION]);
    expect(declarationLocations("translateCredentialAdminError")).toEqual([CREDENTIAL_REGISTRATION]);
    expect(declarationLocations("createCredentialAdminRegistration")).toEqual([CREDENTIAL_REGISTRATION]);
    expect(declarationLocations("createCredentialAdminCompositionForTesting")).toEqual([
      CREDENTIAL_REGISTRATION,
    ]);
    expect(declarationLocations("credentialAdminConformanceFactory")).toEqual([
      CREDENTIAL_CONFORMANCE,
    ]);
    expect(identifierCallCount(CREDENTIAL_REGISTRATION, "createAdminMutationLedger")).toBe(1);
    expect(identifierCallCount(CREDENTIAL_REGISTRATION, "createAdminStoredRecordCodec")).toBe(1);
  });

  it("keeps SecretIngress on the Kernel owner and production free of testing runtime edges", () => {
    expect(sdkDeclarationLocations("SecretIngress")).toEqual([KERNEL_SECRET_INGRESS]);
    expect(namedTypeImportTargets(CREDENTIAL_HOST_PORT, "SecretIngress")).toEqual([
      { resolvedFile: KERNEL_CORE_INDEX, typeOnly: true },
    ]);
    const testingRoots = [path.join(SDK_SOURCE, "testing"), path.join(MODEL_SOURCE, "testing")];
    const productionFiles = sourceFiles(MODEL_SOURCE).filter((file) =>
      !isInside(file, path.join(MODEL_SOURCE, "testing")),
    );
    expect(resolvedEdges(productionFiles).filter((edge) =>
      edge.resolvedFile !== null && testingRoots.some((root) => isInside(edge.resolvedFile!, root)),
    )).toEqual([]);
  });

  it("rejects foreign syntax variants and duplicate Credential owners", () => {
    const cases = [
      [`import "../../../admin/core/domain/errors.js";`, "import"],
      [`export * from "../../../host/contract.js";`, "export-from"],
      [`import raw = require("../../../storage/atomic-store.js");`, "import-equals"],
      [`void import("../../adapters/credential-admin-registration.js");`, "dynamic-import"],
      [`const raw = require("../../testing/credential-admin-conformance.js");`, "require"],
      [`const load = require; void load("../../../host/contract.js");`, "require-alias"],
    ] as const;
    for (const [source, syntax] of cases) {
      const violations = coreDependencyViolations(new Map([[CREDENTIAL_DOMAIN, source]]));
      expect(violations).toHaveLength(1);
      expect(violations[0]).toMatchObject({ fromFile: CREDENTIAL_DOMAIN, syntax });
    }
    const portSource = readFileSync(CREDENTIAL_ADMIN_PORT, "utf8");
    expect(declarationLocations("CredentialAdminRegistration", new Map([
      [CREDENTIAL_DOMAIN, `${portSource}\n`],
    ]))).toEqual([CREDENTIAL_DOMAIN, CREDENTIAL_ADMIN_PORT].sort());
  });
});

describe("WO-ITEM-03-028 ModelCall core topology", () => {
  it("atomically removes legacy ModelCall sources/specifiers and closes core dependencies", () => {
    expect([
      path.join(MODEL_SOURCE, "application/call-model.ts"),
      path.join(MODEL_SOURCE, "ports/model-network-host-port.ts"),
    ].filter(existsSync)).toEqual([]);
    expect(scopedModelCallDependencyViolations()).toEqual([]);
    expect(coreDependencyViolations()).toEqual([]);
    expect(modelCallCoreDeepImportViolations()).toEqual([]);
  });

  it("exports ModelCall application and dependency Ports only through the explicit index", () => {
    expect(directIndexExports(MODEL_CALL_APPLICATION)).toEqual([
      "computeM2ModelCallPreparedCommandFingerprintV1",
      "computeM2ModelCallPreparedSafeRetryFingerprintV1",
      "computeM2ModelCallPreparedTerminalProofV1",
      "computeM2ModelCallSettlementIntentFingerprintV1",
      "computeM2ModelCallTerminalDigestV1",
      "ModelCallDispatchError",
      "ModelCallDispatchErrorCode",
      "ModelCallOpenV1",
      "ModelCallStartResultV1",
      "ModelCallV1",
      "createModelCallDispatchError",
      "createModelCallV1",
      "projectM2OperationMutationFactV1",
    ].sort());
    expect(directIndexExports(MODEL_CALL_PORT)).toEqual([
      "M2AcceptedModelRuntimeBindingFactoryInputV1",
      "M2AcceptedModelRuntimeBindingV1",
      "M2CurrentAttemptV1",
      "M2EffectCurrentLineagePortV1",
      "M2FrozenModelToolBundleInputV1",
      "M2FrozenModelToolInputV1",
      "M2FrozenToolSchemaResolutionInputV1",
      "M2FrozenToolSchemaResolutionResultV1",
      "M2FrozenToolSchemaResolverPortV1",
      "M2ModelCallAbandonDispositionV1",
      "M2ModelCallAbandonInputV1",
      "M2ModelCallFactoryDependenciesV1",
      "M2ModelCallFailureCodeV1",
      "M2ModelCallPrepareResultV1",
      "M2ModelCallPreparedContextV1",
      "M2ModelCallPreparedContinuationV1",
      "M2ModelCallPreparedInputV1",
      "M2ModelCallReconciliationStageV1",
      "M2ModelCallResumeInputV1",
      "M2ModelCallSourceV1",
      "M2ModelCallStartInputV1",
      "M2ModelCallTerminalV1",
      "M2ModelNetworkAuthorityBindingInspectionInputV1",
      "M2ModelNetworkAuthorityBindingInspectionResultV1",
      "M2ModelNetworkAuthorityCompletionInputV1",
      "M2ModelNetworkAuthorityCompletionResultV1",
      "M2ModelNetworkAuthorityPreparationInputV1",
      "M2ModelNetworkAuthorityPreparationPortV1",
      "M2ModelNetworkAuthorityPreparationResultV1",
      "M2ModelNetworkAuthorityPreparedRecoveryInputV1",
      "M2ModelNetworkAuthorityPreparedRecoveryResultV1",
      "M2OperationCommandKindV1",
      "M2OperationMutationFactV1",
      "M2OperationProjectionContextV1",
      "M2OperationSourceV1",
      "M2StructuredOutputContractResolutionInputV1",
      "M2StructuredOutputContractResolutionResultV1",
      "M2StructuredOutputContractResolverPortV1",
      "ModelCallDependenciesV1",
      "ModelCallDigest",
      "ModelCallMarkAttemptUnknownInputV1",
      "ModelCallMarkDispatchedInputV1",
      "ModelCallNetworkPort",
      "ModelCallOperationPort",
      "ModelCallOperationReceiptV1",
      "ModelCallPrepareAttemptInputV1",
      "ModelCallPrepareOperationInputV1",
      "ModelCallProviderTransitionPort",
      "ModelCallResultResourceCreateInputV1",
      "ModelCallResultResourceCreateReceiptV1",
      "ModelCallResultResourcePort",
      "ModelCallSettleAttemptInputV1",
      "ModelCallStructuredOutputPort",
      "ModelCallUsageCommitInputV1",
      "ModelCallUsageCommitReceiptV1",
      "ModelCallUsageCommitPort",
      "ModelCallUsageCommitRuntimePort",
    ].sort());
    expect(directIndexExports(MODEL_NETWORK_HOST_PORT)).toEqual([
      "ModelNetworkHostOperationV1",
      "ModelNetworkHostPort",
      "ModelNetworkOpenResultV1",
      "ModelNetworkPreparationSnapshotV1",
      "ModelNetworkRouteKeyV1",
    ].sort());
    for (const adapter of [M2_MODEL_CALL_SOURCE, M2_MODEL_CALL_SCHEMA_RESOLUTION]) {
      expect(resolvedEdges([adapter]).filter((edge) =>
        edge.resolvedFile !== null && isInside(edge.resolvedFile, MODEL_CORE)
      ).map((edge) => edge.resolvedFile)).toEqual([MODEL_CORE_INDEX]);
    }
    expect(resolvedEdges([MODEL_CALL_APPLICATION, MODEL_CALL_PORT]).filter((edge) =>
      edge.resolvedFile === MODEL_CORE_INDEX
    )).toEqual([]);
  });

  it("keeps every Model production Function specifier and Contract schema owner implementation at zero", () => {
    expect(modelFunctionDependencyViolations()).toEqual([]);
    expect(resolvedEdges(sourceFiles(MODEL_SOURCE)).filter((edge) =>
      edge.syntax === "require-alias"
    )).toEqual([]);

    const source = readFileSync(M2_MODEL_CALL_SCHEMA_RESOLUTION, "utf8");
    expect(source).toContain("outputContractSchemas");
    expect(source).toContain("Reflect.apply");
    expect(source).toContain("validateCompiledJsonSchemaOutputV1");
    expect(source).not.toMatch(
      /ContractAdminServiceV1|compileContractDefinitionV1|createOutputContractSchemaResolverV1|\bcontracts\b|snapshot\.definition|limitsFingerprint|definitionValues|fingerprintToSchema/,
    );
    expect(identifierCallCount(M2_MODEL_CALL_SCHEMA_RESOLUTION, "compileContractDefinitionV1")).toBe(0);

    const base = readFileSync(M2_MODEL_CALL_SCHEMA_RESOLUTION, "utf8");
    const mutants = [
      [`import { compileContractDefinitionV1 } from "../../function/core/index.js";`, "import"],
      [`import type { ContractAdminServiceV1 } from "../../function/core/index.js";`, "import"],
      [`export { createOutputContractSchemaResolverV1 } from "../../function/core/index.js";`, "export-from"],
      [`type ForeignResolver = import("../../function/core/index.js").OutputContractSchemaResolverV1;`, "import-type"],
      [`void import("../../function/core/index.js");`, "dynamic-import"],
      [`require("../../function/core/index.js");`, "require"],
    ] as const;
    for (const [mutant, syntax] of mutants) {
      const violations = modelFunctionDependencyViolations(new Map([
        [M2_MODEL_CALL_SCHEMA_RESOLUTION, `${base}\n${mutant}\n`],
      ]));
      expect(violations).toHaveLength(1);
      expect(violations[0]).toMatchObject({
        fromFile: M2_MODEL_CALL_SCHEMA_RESOLUTION,
        syntax,
      });
      expect(violations[0]!.resolvedFile).not.toBeNull();
      expect(isInside(violations[0]!.resolvedFile!, FUNCTION_SOURCE)).toBe(true);
    }
  });

  it("keeps ModelCall dependency declarations unique without treating the legacy factory as transport", () => {
    expect(declarationLocations("createModelCallV1")).toEqual([MODEL_CALL_APPLICATION]);
    expect(declarationLocations("ModelCallOperationPort")).toEqual([MODEL_CALL_PORT]);
    expect(declarationLocations("ModelCallNetworkPort")).toEqual([MODEL_CALL_PORT]);
    expect(declarationLocations("ModelCallResultResourcePort")).toEqual([MODEL_CALL_PORT]);
    expect(declarationLocations("ModelCallProviderTransitionPort")).toEqual([MODEL_CALL_PORT]);
    expect(declarationLocations("ModelCallStructuredOutputPort")).toEqual([MODEL_CALL_PORT]);
    expect(declarationLocations("ModelCallUsageCommitPort")).toEqual([MODEL_CALL_PORT]);
    expect(declarationLocations("ModelNetworkHostPort")).toEqual([
      MODEL_NETWORK_HOST_PORT,
    ]);
    expect(runtimeExportedNames(MODEL_CALL_PORT)).toEqual([]);
    expect(runtimeExportedNames(MODEL_NETWORK_HOST_PORT)).toEqual([]);
  });

  it("rejects old ModelCall specifiers and non-core direct imports", () => {
    const publicCall = path.join(MODEL_SOURCE, "public/model-call-p0-api.ts");
    const legacy = scopedModelCallDependencyViolations(new Map([
      [publicCall, `import "../application/call-model.js";`],
    ]));
    expect(legacy).toHaveLength(1);
    expect(legacy[0]).toMatchObject({ fromFile: publicCall, resolvedFile: null });
    expect(isLegacyModelCallSpecifier(legacy[0]!.specifier)).toBe(true);

    const direct = modelCallCoreDeepImportViolations(new Map([
      [publicCall, `import "../core/application/call-model.js";`],
    ]));
    expect(direct).toHaveLength(1);
    expect(direct[0]).toMatchObject({ fromFile: publicCall, resolvedFile: MODEL_CALL_APPLICATION });
  });
});

describe("WO-ITEM-03-033 Model input and call primitive topology", () => {
  it("atomically removes ten legacy sources, closes dependencies, and keeps every target acyclic", () => {
    expect(MODEL_PRIMITIVE_LEGACY_FILES.filter(existsSync)).toEqual([]);
    expect(legacyPrimitiveSourceViolations()).toEqual([]);
    expect(modelPrimitiveTopologyViolations()).toEqual([]);
    expect(coreDependencyViolations()).toEqual([]);
    expect(primitiveFullModelGraphSccSizes()).toEqual(new Array(10).fill(1));
  });

  it("projects every core declaration through exact named exports without exporting extensions", () => {
    expect(directIndexExports(MODEL_PRIMITIVE_CORE_TARGETS[0]!)).toEqual([
      "FrozenModelToolChoiceV1",
      "FrozenModelToolsError",
      "FrozenModelToolsErrorCode",
      "ProjectedFrozenModelToolsV1",
      "createFrozenModelToolsError",
      "projectFrozenModelToolsForCallV1",
    ].sort());
    expect(directIndexExports(MODEL_PRIMITIVE_CORE_TARGETS[1]!)).toEqual([
      "ModelCallOptionError",
      "ModelCallOptionErrorCode",
      "ModelCallOptionErrorRecovery",
      "ModelCallOptionErrorRetry",
      "ModelCallOptionsV1",
      "ModelOptionResolutionReceiptV1",
      "ModelToolChoiceV1",
      "createModelCallOptionError",
      "preflightModelCallOptionsV1",
    ].sort());
    expect(directIndexExports(MODEL_PRIMITIVE_CORE_TARGETS[2]!)).toEqual([
      "CompiledModelInputIntentV1",
      "ModelInputIntentResultV1",
      "compileModelInputIntentV1",
      "parseModelInputIntentV1",
    ].sort());
    expect(directIndexExports(MODEL_PRIMITIVE_CORE_TARGETS[3]!)).toEqual([
      "CopiedModelInputRequest",
      "CopiedModelMessage",
      "CopiedModelPart",
      "CopiedResourcePart",
      "CopiedTextPart",
      "CopiedToolCallPart",
      "CopiedToolResultPart",
      "ModelInputError",
      "ModelInputErrorCode",
      "ModelInputErrorRecovery",
      "ModelInputErrorRetry",
      "ModelInputResourceBindingV1",
      "ModelInputService",
      "ResolvedCanonicalModelMessageV1",
      "ResolvedCanonicalModelPartV1",
      "ResolvedModelInputV1",
      "buildResolvedModelInput",
      "computeCodecMessageIntentFingerprint",
      "computeEmptyBatchGuardDigest",
      "computeMessagesFingerprint",
      "computeResourceBindingDigest",
      "copyModelInputRequest",
      "copyUntrustedModelMessages",
      "createModelInputError",
      "isModelInputError",
      "projectResourceUseFault",
    ].sort());
    expect(directIndexExports(MODEL_PRIMITIVE_CORE_TARGETS[4]!)).toEqual([
      "ModelReasoningEffortResultV1",
      "ModelReasoningEffortV1",
      "ModelReasoningEffortValueV1",
      "classifyModelReasoningEffortV1",
    ].sort());
    expect(directIndexExports(MODEL_PRIMITIVE_CORE_TARGETS[5]!)).toEqual([
      "MODEL_CALL_CONNECT_MS_MAX",
      "MODEL_CALL_CONNECT_MS_MIN",
      "MODEL_CALL_IDLE_MS_MAX",
      "MODEL_CALL_IDLE_MS_MIN",
      "MODEL_CALL_TOTAL_MS_MAX",
      "MODEL_CALL_TOTAL_MS_MIN",
      "ModelCallTimeoutsResultV1",
      "ModelCallTimeoutsValueV1",
      "classifyModelCallTimeoutsV1",
    ].sort());
    expect(directIndexExports(MODEL_PRIMITIVE_CORE_TARGETS[6]!)).toEqual([
      "createModelInputService",
    ]);
    expect(directIndexExports(MODEL_PRIMITIVE_CORE_TARGETS[7]!)).toEqual([
      "ResultResourceUseBinding",
      "ResultResourceUseBindingPort",
    ].sort());
    expect(resolvedEdges([MODEL_CORE_INDEX]).filter((edge) =>
      edge.resolvedFile !== null && MODEL_PRIMITIVE_EXTENSION_TARGETS.includes(edge.resolvedFile)
    )).toEqual([]);
  });

  it("keeps three aggregate edges direct, three legacy Domain consumers on timeouts, and all 96 tests direct", () => {
    const aggregateEdges = resolvedEdges(MODEL_PRIMITIVE_CORE_TARGETS)
      .filter((edge) => edge.resolvedFile !== null && MODEL_PRIMITIVE_CORE_TARGETS.includes(edge.resolvedFile))
      .map((edge) => [edge.fromFile, edge.resolvedFile]);
    expect(aggregateEdges).toEqual([
      [MODEL_PRIMITIVE_CORE_TARGETS[2], MODEL_PRIMITIVE_CORE_TARGETS[3]],
      [MODEL_PRIMITIVE_CORE_TARGETS[6], MODEL_PRIMITIVE_CORE_TARGETS[3]],
      [MODEL_PRIMITIVE_CORE_TARGETS[6], MODEL_PRIMITIVE_CORE_TARGETS[7]],
    ]);
    const timeoutsTarget = MODEL_PRIMITIVE_CORE_TARGETS[5]!;
    expect(legacyDomainCoreViolations()).toEqual([]);
    for (const consumer of MODEL_TIMEOUT_PRODUCTION_CONSUMERS) {
      const edges = resolvedEdges([consumer]);
      expect(edges.filter((edge) => edge.resolvedFile === timeoutsTarget)).toHaveLength(1);
      expect(edges.filter((edge) => edge.resolvedFile === MODEL_CORE_INDEX)).toEqual([]);
      expect(edges.filter((edge) =>
        edge.resolvedFile !== null && MODEL_PRIMITIVE_CORE_TARGETS.includes(edge.resolvedFile) &&
        edge.resolvedFile !== timeoutsTarget
      )).toEqual([]);
    }
    const testConsumers = primitiveStaticTestConsumers();
    expect(testConsumers).toHaveLength(96);
    expect(testConsumers.filter((file) => file.includes(`${path.sep}item-03${path.sep}`))).toHaveLength(9);
    expect(testConsumers.filter((file) => file.includes(`${path.sep}item-05${path.sep}`))).toHaveLength(87);
    const item04Source = readFileSync(
      path.join(SDK_TEST_SOURCE, "item-04/session-core-boundary.test.ts"),
      "utf8",
    );
    expect(item04Source.match(/model\/core\/domain\/model-call\.ts/g)).toHaveLength(2);
  });

  it("uses only checked Kernel core ExactRef results and keeps both extensions unregistered", () => {
    expect(uncheckedKernelExactRefBindings()).toEqual([]);
    expect(forbiddenExactRefHelperDeclarations()).toEqual([]);
    expect(modelCallInvalidRefMappingViolations()).toEqual([]);
    for (const target of [
      MODEL_PRIMITIVE_CORE_TARGETS[0]!,
      MODEL_PRIMITIVE_CORE_TARGETS[1]!,
      MODEL_PRIMITIVE_CORE_TARGETS[3]!,
      MODEL_PRIMITIVE_EXTENSION_TARGETS[1]!,
    ]) {
      const source = readFileSync(target, "utf8");
      expect(source).not.toContain("admin/core/domain/exact-ref");
      expect(source).not.toContain("ADMIN_INPUT_INVALID");
    }
    const productionImporters = resolvedEdges(sourceFiles(SDK_SOURCE))
      .filter((edge) =>
        edge.resolvedFile !== null && MODEL_PRIMITIVE_EXTENSION_TARGETS.includes(edge.resolvedFile) &&
        edge.fromFile !== edge.resolvedFile
      );
    expect(productionImporters).toEqual([]);
  });

  it.each([
    ["static import", `import "../domain/model-call.js";`, "import"],
    ["export from", `export {} from "../domain/model-call.js";`, "export-from"],
    ["import equals", `import old = require("../domain/model-call.js");`, "import-equals"],
    ["dynamic import", `void import("../domain/model-call.js");`, "dynamic-import"],
    ["require", `require("../domain/model-call.js");`, "require"],
  ] as const)("rejects the old %s specifier mutant", (_label, source, syntax) => {
    const mutant = path.join(MODEL_SOURCE, "public/model-call-p0-api.ts");
    const violations = modelPrimitiveTopologyViolations(new Map([[mutant, source]]));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({ fromFile: mutant, syntax });
  });

  it("kills index cycles, legacy Domain index/layer violations, reverse extension edges, and extension exports", () => {
    const coreTarget = MODEL_PRIMITIVE_CORE_TARGETS[0]!;
    expect(modelPrimitiveTopologyViolations(new Map([
      [coreTarget, `import "../index.js";`],
    ]))).toHaveLength(1);
    const outside = MODEL_TIMEOUT_PRODUCTION_CONSUMERS[0]!;
    for (const specifier of [
      "../index.js",
      "./model.js",
      "../application/resolve-model-input.js",
      "../ports/result-resource-model-input.js",
    ]) {
      const violations = legacyDomainCoreViolations(new Map([
        [outside, `import "${specifier}";`],
      ]));
      expect(violations).toHaveLength(1);
      expect(violations[0]!.fromFile).toBe(outside);
    }
    expect(modelPrimitiveTopologyViolations(new Map([
      [coreTarget, `import "../../extensions/availability/domain/availability.js";`],
    ]))).toHaveLength(1);
    const structuredOutput = MODEL_PRIMITIVE_EXTENSION_TARGETS[1]!;
    expect(modelPrimitiveTopologyViolations(new Map([
      [structuredOutput, `import "../../availability/domain/availability.js";`],
    ]))).toHaveLength(1);
    expect(modelPrimitiveTopologyViolations(new Map([
      [MODEL_CORE_INDEX, `export { classifyModelAvailabilityV1 } from "../extensions/availability/domain/availability.js";`],
    ]))).toHaveLength(1);
  }, 15_000);

  it("rejects a resolvable old-path shim and a cycle through another Model core file", () => {
    const oldShim = MODEL_PRIMITIVE_LEGACY_FILES[1]!;
    const shimSource =
      `export { preflightModelCallOptionsV1 } from "../core/domain/model-call.js";`;
    const shimOverrides = new Map([[oldShim, shimSource]]);
    expect(resolvedEdges([oldShim], shimOverrides)).toEqual([
      expect.objectContaining({
        fromFile: oldShim,
        resolvedFile: MODEL_PRIMITIVE_CORE_TARGETS[1],
        syntax: "export-from",
      }),
    ]);
    expect(legacyPrimitiveSourceViolations(shimOverrides)).toEqual([oldShim]);

    const frozenTools = MODEL_PRIMITIVE_CORE_TARGETS[0]!;
    const cycleOverrides = new Map([
      [frozenTools, `${readFileSync(frozenTools, "utf8")}\nimport "./model.js";\n`],
      [MODEL_CORE_DOMAIN_MODEL,
        `${readFileSync(MODEL_CORE_DOMAIN_MODEL, "utf8")}\nimport "./frozen-model-tools.js";\n`],
    ]);
    expect(primitiveFullModelGraphSccSizes(cycleOverrides)).toContain(2);
  });

  it.each([
    ["model", "admin leak", `throw new Error("ADMIN_INPUT_INVALID");`],
    ["provider-adapter", "admin leak", `throw new Error("ADMIN_INPUT_INVALID");`],
    ["model", "wrong Model code", `return unsupported();`],
    ["provider-adapter", "wrong Model code", `return unsupported();`],
  ] as const)("rejects the %s invalid-ref %s mutant", (kind, _family, badExit) => {
    const modelCall = MODEL_PRIMITIVE_CORE_TARGETS[1]!;
    const source = readFileSync(modelCall, "utf8");
    const guard =
      `if (decodedModelRef.status !== "ok" || decodedAdapterRef.status !== "ok") return invalid();`;
    const modelExit = kind === "model" ? badExit : `return invalid();`;
    const adapterExit = kind === "provider-adapter" ? badExit : `return invalid();`;
    const mutant = source.replace(
      guard,
      `if (decodedModelRef.status !== "ok") ${modelExit}\n` +
      `  if (decodedAdapterRef.status !== "ok") ${adapterExit}`,
    );
    expect(mutant).not.toBe(source);
    expect(modelCallInvalidRefMappingViolations(mutant)).toContain(`${kind}:wrong-error`);
  });

  it("kills a missing test consumer, Admin ExactRef, unchecked Kernel result, and second helper mutants", () => {
    const consumer = primitiveStaticTestConsumers().find((file) =>
      file.includes("run-product-function-prompt-assemble.test.ts")
    )!;
    const consumerSource = readFileSync(consumer, "utf8").replace(
      "../../src/model/core/domain/model-input-intent.js",
      "../../src/model/core/index.js",
    );
    expect(primitiveStaticTestConsumers(new Map([[consumer, consumerSource]]))).toHaveLength(95);

    const frozenTools = MODEL_PRIMITIVE_CORE_TARGETS[0]!;
    const frozenSource = readFileSync(frozenTools, "utf8");
    const adminMutant = frozenSource.replace(
      'from "../../../kernel/core/index.js";',
      'from "../../../admin/core/domain/exact-ref.js";',
    );
    expect(coreDependencyViolations(new Map([[frozenTools, adminMutant]]))).toHaveLength(1);
    const uncheckedMutant = frozenSource.replace(
      'if (decoded.status !== "ok") return invalid();',
      "",
    );
    expect(uncheckedKernelExactRefBindings(new Map([[frozenTools, uncheckedMutant]])))
      .toContainEqual(expect.stringContaining("frozen-model-tools.ts:decoded.value@"));
    const bytesBeforeGuardMutant = frozenSource.replace(
      'if (encodedRef.status !== "ok") return invalid();\n    parts.push(frame(encodedRef.bytes));',
      'void ({ status: "ok" }).status;\n    parts.push(frame(encodedRef.bytes));\n' +
      '    if (encodedRef.status !== "ok") return invalid();',
    );
    expect(bytesBeforeGuardMutant).not.toBe(frozenSource);
    expect(uncheckedKernelExactRefBindings(new Map([[frozenTools, bytesBeforeGuardMutant]])))
      .toContainEqual(expect.stringContaining("frozen-model-tools.ts:encodedRef.bytes@"));

    const delegatedHelperMutant = `${frozenSource}\n` +
      `function copyIdentity(input: unknown, kind: string): ExactRef<string> {\n` +
      `  return copyRef(input, kind);\n}\n`;
    expect(forbiddenExactRefHelperDeclarations(new Map([[frozenTools, delegatedHelperMutant]])))
      .toContainEqual(expect.stringContaining("frozen-model-tools.ts:copyIdentity@"));
    const multiStatementHelperMutant = `${frozenSource}\n` +
      `function copyIdentity(input: unknown, kind: string): ExactRef<string> {\n` +
      `  const copied = copyRef(input, kind);\n` +
      `  return copied;\n}\n`;
    expect(forbiddenExactRefHelperDeclarations(new Map([[frozenTools, multiStatementHelperMutant]])))
      .toContainEqual(expect.stringContaining("frozen-model-tools.ts:copyIdentity@"));
    const arrowHelperMutant = `${frozenSource}\n` +
      `const copyIdentity = (input: unknown, kind: string): ExactRef<string> => ` +
      `copyRef(input, kind);\n`;
    expect(forbiddenExactRefHelperDeclarations(new Map([[frozenTools, arrowHelperMutant]])))
      .toContainEqual(expect.stringContaining("frozen-model-tools.ts:copyIdentity@"));
    const expressionHelperMutant = `${frozenSource}\n` +
      `const copyIdentity = function (input: unknown, kind: string): ExactRef<string> {\n` +
      `  return copyRef(input, kind);\n};\n`;
    expect(forbiddenExactRefHelperDeclarations(new Map([[frozenTools, expressionHelperMutant]])))
      .toContainEqual(expect.stringContaining("frozen-model-tools.ts:copyIdentity@"));
    const ownerAliasHelperMutant = `${frozenSource}\n` +
      `const copyIdentity = copyRef;\n` +
      `function delegatedIdentity(input: unknown, kind: string): ExactRef<string> {\n` +
      `  return copyIdentity(input, kind);\n}\n`;
    expect(forbiddenExactRefHelperDeclarations(new Map([[frozenTools, ownerAliasHelperMutant]])))
      .toContainEqual(expect.stringContaining("frozen-model-tools.ts:delegatedIdentity@"));
    const nestedSameNameMutant = `${frozenSource}\n` +
      `function nestedDecoderOwner(input: unknown): ExactRef<"tool"> {\n` +
      `  function copyRef(value: unknown): ExactRef<"tool"> {\n` +
      `    const decodedAgain = decodeExactRefV1(value, "tool");\n` +
      `    if (decodedAgain.status !== "ok") return invalid();\n` +
      `    return decodedAgain.value;\n` +
      `  }\n` +
      `  return copyRef(input);\n` +
      `}\n`;
    expect(forbiddenExactRefHelperDeclarations(new Map([[frozenTools, nestedSameNameMutant]])))
      .toContainEqual(expect.stringContaining("frozen-model-tools.ts:copyRef@"));
    const aliasUncheckedMutant = frozenSource
      .replace("decodeExactRefV1,", "decodeExactRefV1 as decodeIdentity,")
      .replace("const decoded = decodeExactRefV1(input, kind);", "const decoded = decodeIdentity(input, kind);")
      .replace('if (decoded.status !== "ok") return invalid();', "");
    expect(aliasUncheckedMutant).not.toBe(frozenSource);
    expect(uncheckedKernelExactRefBindings(new Map([[frozenTools, aliasUncheckedMutant]])))
      .toContainEqual(expect.stringContaining("frozen-model-tools.ts:decoded.value@"));
    const localAliasUncheckedMutant = frozenSource
      .replace(
        "const decoded = decodeExactRefV1(input, kind);",
        "const decodeIdentity = decodeExactRefV1;\n  const decodeAgain = decodeIdentity;\n" +
        "  const decoded = decodeAgain(input, kind);",
      )
      .replace('if (decoded.status !== "ok") return invalid();', "");
    expect(localAliasUncheckedMutant).not.toBe(frozenSource);
    expect(uncheckedKernelExactRefBindings(new Map([[frozenTools, localAliasUncheckedMutant]])))
      .toContainEqual(expect.stringContaining("frozen-model-tools.ts:decoded.value@"));
    const grammarHelperMutant = `${frozenSource}\n` +
      `function cloneReferenceGrammar(input: unknown): unknown {\n` +
      `  if (typeof input !== "object" || input === null) return invalid();\n` +
      `  const value = input as { kind?: unknown; id?: unknown; revision?: unknown };\n` +
      `  if (typeof value.kind !== "string" || typeof value.id !== "string" || ` +
      `typeof value.revision !== "number") return invalid();\n` +
      `  return Object.freeze({ kind: value.kind, id: value.id, revision: value.revision });\n` +
      `}\n`;
    expect(forbiddenExactRefHelperDeclarations(new Map([[frozenTools, grammarHelperMutant]])))
      .toContainEqual(expect.stringContaining("frozen-model-tools.ts:cloneReferenceGrammar@"));
    const destructuredGrammarMutant = `${frozenSource}\n` +
      `const inspectIdentity = (input: Record<string, unknown>): boolean => {\n` +
      `  const { kind, id, revision } = input;\n` +
      `  if (!("kind" in input) || !("id" in input) || !("revision" in input)) return false;\n` +
      `  return typeof kind === "string" && typeof id === "string" && Number.isInteger(revision);\n` +
      `};\n`;
    expect(forbiddenExactRefHelperDeclarations(new Map([[frozenTools, destructuredGrammarMutant]])))
      .toContainEqual(expect.stringContaining("frozen-model-tools.ts:inspectIdentity@"));
  }, 15_000);
});

describe("WO-ITEM-03-034 Network preparation boundary topology", () => {
  it("atomically replaces 25 legacy files with the exact 26-target acyclic set", () => {
    expect(NETWORK_PREPARATION_LEGACY_FILES).toHaveLength(25);
    expect(NETWORK_PREPARATION_TARGETS).toHaveLength(26);
    expect(NETWORK_PREPARATION_CORE_TARGETS).toHaveLength(14);
    expect(NETWORK_PREPARATION_ADAPTER_TARGETS).toHaveLength(12);
    expect(NETWORK_PREPARATION_DIGEST_TARGETS).toHaveLength(4);
    for (const target of NETWORK_PREPARATION_DIGEST_TARGETS) {
      expect(NETWORK_PREPARATION_KERNEL_ALLOWLIST.get(target)).toBeDefined();
      expect(NETWORK_PREPARATION_KERNEL_ALLOWLIST.get(target)?.has(KERNEL_CORE_INDEX)).toBe(true);
      expect(NETWORK_PREPARATION_KERNEL_ALLOWLIST.get(target)?.has(KERNEL_CANONICAL_JSON)).toBe(true);
      expect(NETWORK_PREPARATION_KERNEL_ALLOWLIST.get(target)?.has(KERNEL_SHA256)).toBe(true);
    }
    for (const target of NETWORK_PREPARATION_CORE_TARGETS.filter(
      (candidate) => !NETWORK_PREPARATION_DIGEST_TARGETS.includes(candidate),
    )) {
      expect(NETWORK_PREPARATION_KERNEL_ALLOWLIST.get(target)?.has(KERNEL_CANONICAL_JSON)).toBe(false);
      expect(NETWORK_PREPARATION_KERNEL_ALLOWLIST.get(target)?.has(KERNEL_SHA256)).toBe(false);
    }
    expect(NETWORK_PREPARATION_LEGACY_FILES.filter(existsSync)).toEqual([]);
    expect(networkPreparationTargetSetViolations(NETWORK_PREPARATION_TARGETS)).toEqual([]);
    expect(networkPreparationTopologyViolations()).toEqual([]);
    expect(networkPreparationKernelViolations()).toEqual([]);
    expect(coreDependencyViolations()).toEqual([]);
    expect(primitiveFullModelGraphSccSizes(
      new Map(),
      NETWORK_PREPARATION_TARGETS,
    )).toEqual(new Array(26).fill(1));
  });

  it("keeps exactly fourteen named core projectors and no adapter projector", () => {
    expect(networkPreparationIndexViolations()).toEqual([]);
    const edges = resolvedEdges([MODEL_CORE_INDEX]).filter((edge) =>
      edge.resolvedFile !== null && NETWORK_PREPARATION_CORE_TARGETS.includes(edge.resolvedFile)
    );
    expect(edges).toHaveLength(14);
    expect(edges.every((edge) => edge.syntax === "export-from")).toBe(true);
    for (const target of NETWORK_PREPARATION_CORE_TARGETS) {
      expect(directIndexExports(target)).toEqual(NETWORK_PREPARATION_INDEX_EXPORTS.get(target));
    }
    expect(directIndexExports(NETWORK_PREPARATION_CORE_TARGETS[13]!)).toEqual([
      "ModelNetworkCancelOutcomeV1",
      "ModelNetworkCancelReasonV1",
      "ModelNetworkCancelResultV1",
      "ModelNetworkCancelValueV1",
      "ModelNetworkHostCancelPort",
      "ModelNetworkHostExecuteResultV1",
      "ModelNetworkHostInspectPort",
      "ModelNetworkHostPrepareResultV1",
      "ModelNetworkHostPrepareValueV1",
      "ModelNetworkInspectReasonV1",
      "ModelNetworkInspectResultV1",
      "ModelNetworkInspectStatusV1",
      "ModelNetworkInspectTerminalV1",
      "ModelNetworkInspectValueV1",
      "ModelNetworkPreparationPort",
    ].sort());
  });

  it("moves all 97 static test consumers and keeps the exact M2 production consumer", () => {
    const consumers = networkPreparationStaticTestConsumers();
    expect(consumers).toHaveLength(97);
    expect(consumers.filter((file) => file.includes(`${path.sep}item-03${path.sep}`)))
      .toHaveLength(21);
    expect(consumers.filter((file) => file.includes(`${path.sep}item-05${path.sep}`)))
      .toHaveLength(76);
    expect(networkPreparationExternalProductionConsumers()).toEqual([]);
    expect(networkPreparationIndexSymbolConsumers()).toEqual([M2_MODEL_CALL_SOURCE]);
  }, 15_000);

  it("keeps both Port owners collision-free and the preparation Port declaration-only", () => {
    const preparationPort = NETWORK_PREPARATION_CORE_TARGETS[13]!;
    expect(declarationLocations("ModelNetworkHostPort")).toEqual([MODEL_NETWORK_HOST_PORT]);
    expect(declarationLocations("ModelNetworkPreparationPort")).toEqual([preparationPort]);
    const source = readFileSync(preparationPort, "utf8");
    expect(source).not.toContain("createRuntimeHostError");
    expect(source).not.toContain("createModelNetworkHost");
    expect(source).not.toContain("profilePrepare");
    expect(source).not.toContain("inspectNative");
    expect(source).not.toContain("cancelNative");
    expect(runtimeExportedNames(preparationPort)).toEqual([]);
  });

  it("uses checked Kernel core ExactRef decoding at all eight touchpoints", () => {
    expect(NETWORK_PREPARATION_EXACT_REF_TARGETS).toHaveLength(8);
    expect(networkPreparationExactRefViolations()).toEqual([]);
    for (const target of NETWORK_PREPARATION_EXACT_REF_TARGETS) {
      const source = readFileSync(target, "utf8");
      expect(source).toContain("decodeExactRefV1");
      expect(source).toMatch(/\.status\s*!==\s*["']ok["']/);
      expect(source).not.toContain("admin/core/domain/exact-ref");
      expect(source).not.toContain("canonicalExactRefBytes");
      expect(source).not.toContain("function readExactRef");
      expect(source).not.toContain("REF_KEYS");
    }
  });

  it.each([
    ["static", `import "../../domain/network-request-digest.js";`, "import"],
    ["dynamic", `void import("../../domain/network-request-digest.js");`, "dynamic-import"],
    ["import-equals", `import old = require("../../domain/network-request-digest.js");`, "import-equals"],
    ["require", `require("../../domain/network-request-digest.js");`, "require"],
  ] as const)("rejects an old %s specifier mutant", (_label, source, syntax) => {
    const mutant = NETWORK_PREPARATION_CORE_TARGETS[0]!;
    const violations = networkPreparationTopologyViolations(new Map([[mutant, source]]));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({ fromFile: mutant, syntax });
  });

  it("kills missing target, consumer, index, adapter-export and Port collision mutants", () => {
    expect(networkPreparationTargetSetViolations(
      NETWORK_PREPARATION_TARGETS.slice(1),
    )).toEqual([`missing:${NETWORK_PREPARATION_TARGETS[0]}`]);

    const consumer = networkPreparationStaticTestConsumers()[0]!;
    const consumerSource = readFileSync(consumer, "utf8").replace(
      /\.\.\/\.\.\/src\/model\/(?:core\/domain|adapters\/network-preparation)\/[^"']+/,
      "../../src/model/core/index.js",
    );
    expect(consumerSource).not.toBe(readFileSync(consumer, "utf8"));
    expect(networkPreparationStaticTestConsumers(new Map([[consumer, consumerSource]])))
      .toHaveLength(96);

    const indexSource = readFileSync(MODEL_CORE_INDEX, "utf8");
    const missingProjector = indexSource.replace(
      /export \{[\s\S]*?\} from "\.\/domain\/dispatch-prepare-intent\.js";\n/,
      "",
    );
    expect(networkPreparationIndexViolations(missingProjector))
      .toContain(`projector:${NETWORK_PREPARATION_CORE_TARGETS[0]}:0`);
    expect(networkPreparationIndexViolations(missingProjector))
      .toContain(`declarations:${NETWORK_PREPARATION_CORE_TARGETS[0]}`);
    const missingNamedExport = indexSource.replace(
      "  type ModelDispatchPrepareIntentResultV1,\n",
      "",
    );
    expect(networkPreparationIndexViolations(missingNamedExport))
      .toContain(`declarations:${NETWORK_PREPARATION_CORE_TARGETS[0]}`);
    const adapterProjector = `${indexSource}\n` +
      `export { createModelNetworkHostPrepare } from ` +
      `"../adapters/network-preparation/host-prepare.js";\n`;
    expect(networkPreparationIndexViolations(adapterProjector))
      .toContain(`adapter:${NETWORK_PREPARATION_ADAPTER_TARGETS[9]}`);

    const preparationPort = NETWORK_PREPARATION_CORE_TARGETS[13]!;
    const duplicateHostPort = `${readFileSync(preparationPort, "utf8")}\n` +
      `export interface ModelNetworkHostPort {}\n`;
    expect(declarationLocations("ModelNetworkHostPort", new Map([
      [preparationPort, duplicateHostPort],
    ]))).toEqual([MODEL_NETWORK_HOST_PORT, preparationPort].sort());

    const arbitraryFactory = `${readFileSync(preparationPort, "utf8")}\n` +
      `export function arbitraryRuntimeFactory(): void {}\n`;
    expect(runtimeExportedNames(preparationPort, arbitraryFactory))
      .toEqual(["arbitraryRuntimeFactory"]);
    expect(exportedDeclarationNames(preparationPort, arbitraryFactory))
      .not.toEqual(NETWORK_PREPARATION_INDEX_EXPORTS.get(preparationPort));
  }, 15_000);

  it("rejects reverse core edges and resolvable old-path shims", () => {
    const coreTarget = NETWORK_PREPARATION_CORE_TARGETS[0]!;
    expect(networkPreparationTopologyViolations(new Map([
      [coreTarget, `import "../index.js";`],
    ]))).toHaveLength(1);
    expect(coreDependencyViolations(new Map([
      [coreTarget, `import "../../adapters/network-preparation/host-prepare.js";`],
    ]))).toHaveLength(1);
    expect(coreDependencyViolations(new Map([
      [coreTarget, `import "../../../host/contract.js";`],
    ]))).toHaveLength(1);
    expect(coreDependencyViolations(new Map([
      [coreTarget, `import "../../../admin/core/domain/exact-ref.js";`],
    ]))).toHaveLength(1);

    const directExactRef = NETWORK_PREPARATION_EXACT_REF_TARGETS[0]!;
    const directExactRefSource = readFileSync(directExactRef, "utf8").replace(
      'from "../../../kernel/core/index.js";',
      'from "../../../kernel/core/domain/exact-ref.js";',
    );
    expect(networkPreparationKernelViolations(new Map([
      [directExactRef, directExactRefSource],
    ]))).toHaveLength(1);
    expect(networkPreparationExactRefViolations(new Map([
      [directExactRef, directExactRefSource],
    ]))).toContain(`${directExactRef}:decoder-owner`);

    const nonDigest = NETWORK_PREPARATION_CORE_TARGETS[0]!;
    expect(networkPreparationKernelViolations(new Map([
      [nonDigest, `import { encodeCanonicalJsonValueV1 } from ` +
        `"../../../kernel/canonical-json.js";\n`],
    ]))).toHaveLength(1);
    expect(networkPreparationKernelViolations(new Map([
      [nonDigest, `import "./model.js";\n`],
    ]))).toHaveLength(1);

    const uncheckedSource = readFileSync(directExactRef, "utf8").replace(
      'if (\n    attemptRef.status !== "ok" ||',
      'if (\n    false ||',
    );
    expect(networkPreparationExactRefViolations(new Map([
      [directExactRef, uncheckedSource],
    ]))).toContainEqual(expect.stringContaining(":attemptRef:unchecked"));

    for (const [label, mutant] of [
      ["public", path.join(MODEL_SOURCE, "public/model-runtime-p0-partial.ts")],
      ["runtime", path.join(SDK_SOURCE, "composition/runtime-contract.ts")],
      ["composition", path.join(SDK_SOURCE, "composition/create-runtime.ts")],
    ] as const) {
      const source = `${readFileSync(mutant, "utf8")}\n` +
        `import { compileModelDispatchPrepareIntentV1 } from ` +
        `"${path.relative(path.dirname(mutant), MODEL_CORE_INDEX).replace(/\\/g, "/").replace(/\.ts$/, ".js").replace(/^(?!\.)/, "./")}";\n`;
      expect(networkPreparationIndexSymbolConsumers(new Map([[mutant, source]])))
        .toContain(mutant);
      expect(label).toBeTruthy();
    }

    const oldShim = NETWORK_PREPARATION_LEGACY_FILES[0]!;
    const shim = `export { compileModelDispatchPrepareIntentV1 } from ` +
      `"../core/domain/dispatch-prepare-intent.js";`;
    const overrides = new Map([[oldShim, shim]]);
    expect(resolvedEdges([oldShim], overrides)[0]).toMatchObject({
      fromFile: oldShim,
      resolvedFile: NETWORK_PREPARATION_CORE_TARGETS[0],
      syntax: "export-from",
    });
    expect(networkPreparationTopologyViolations(overrides)).toHaveLength(1);
  }, 15_000);
});

describe("WO-ITEM-03-035 Usage receipt and Budget boundary topology", () => {
  it("atomically removes nine flat sources and admits the exact ten-target acyclic set", () => {
    expect(USAGE_LEGACY_FILES).toHaveLength(9);
    expect(USAGE_TARGETS).toHaveLength(10);
    expect(USAGE_CORE_TARGETS).toHaveLength(3);
    expect(USAGE_BUDGET_EXTENSION_TARGETS).toHaveLength(5);
    expect(USAGE_LEGACY_FILES.filter(existsSync)).toEqual([]);
    expect(usageTargetSetViolations(USAGE_TARGETS)).toEqual([]);
    expect(usageTopologyViolations()).toEqual([]);
    expect(usageDependencyViolations()).toEqual([]);
    expect(coreDependencyViolations()).toEqual([]);
    expect(primitiveFullModelGraphSccSizes(new Map(), USAGE_TARGETS))
      .toEqual(new Array(10).fill(1));
  });

  it("projects every declaration through exactly three named core projectors", () => {
    expect(usageIndexViolations()).toEqual([]);
    const projectors = resolvedEdges([MODEL_CORE_INDEX]).filter((edge) =>
      edge.resolvedFile !== null && USAGE_CORE_TARGETS.includes(edge.resolvedFile));
    expect(projectors).toHaveLength(3);
    expect(projectors.every((edge) => edge.syntax === "export-from")).toBe(true);
    for (const target of USAGE_CORE_TARGETS) {
      expect(directIndexExports(target)).toEqual(USAGE_INDEX_EXPORTS.get(target));
    }
    expect(resolvedEdges([MODEL_CORE_INDEX]).filter((edge) =>
      edge.resolvedFile !== null && [
        USAGE_STORE_ADAPTER,
        USAGE_TERMINAL_ADAPTER,
        ...USAGE_BUDGET_EXTENSION_TARGETS,
      ].includes(edge.resolvedFile))).toEqual([]);
  });

  it("moves all twelve static test consumers without adding production or Budget attachment", () => {
    expect(usageStaticTestConsumers()).toEqual([...USAGE_DIRECT_TESTS].sort());
    expect(usageExternalProductionConsumers()).toEqual([]);
    expect(usageBudgetProductionImporters()).toEqual([]);
  }, 15_000);

  it("keeps semantic repository, commit Application, and Store adapter ownership unique", () => {
    expect(declarationLocations("UsageReceiptRepositoryV2")).toEqual([USAGE_CORE_TARGETS[1]]);
    expect(declarationLocations("UsageReceiptCommitApplicationV2")).toEqual([USAGE_CORE_TARGETS[2]]);
    expect(declarationLocations("BindUsageReceiptCommitInputV2")).toEqual([USAGE_CORE_TARGETS[2]]);
    for (const name of [
      "USAGE_RECEIPT_STORE_KIND",
      "USAGE_RECEIPT_CODEC_ID",
      "USAGE_RECEIPT_CODEC_VERSION",
      "BindUsageReceiptStoreInputV2",
      "UsageReceiptStoredRecordV2",
      "USAGE_RECEIPT_STORE_CODEC_V2",
      "bindUsageReceiptStoreV2",
    ]) expect(declarationLocations(name)).toEqual([USAGE_STORE_ADAPTER]);
    const application = readFileSync(USAGE_CORE_TARGETS[2]!, "utf8");
    expect(application).not.toContain("AtomicStore");
    expect(application).not.toContain("usage-receipt-store");
    expect(application).not.toContain('"store"');
    expect(application).not.toContain('"owner"');
    expect(application.match(/\.call\(repository\.receiver/g)).toHaveLength(3);
  });

  it("uses only checked Kernel core ExactRef results at the four frozen sites", () => {
    expect(USAGE_EXACT_REF_TARGETS).toHaveLength(4);
    expect(usageExactRefViolations()).toEqual([]);
    for (const target of USAGE_EXACT_REF_TARGETS) {
      const source = readFileSync(target, "utf8");
      expect(source).toContain("decodeExactRefV1");
      expect(source).toMatch(/\.status\s*!==\s*["']ok["']/);
      expect(source).not.toContain("admin/core/domain/exact-ref");
      expect(source).not.toContain("canonicalExactRefBytes");
      expect(source).not.toContain("REF_KEYS");
    }
    expect(readFileSync(USAGE_CORE_TARGETS[0]!, "utf8"))
      .toContain("encodeCanonicalExactRefV1");
  });

  it.each([
    ["static", `import "../domain/usage.js";`, "import"],
    ["export", `export {} from "../domain/usage.js";`, "export-from"],
    ["import-equals", `import old = require("../domain/usage.js");`, "import-equals"],
    ["dynamic", `void import("../domain/usage.js");`, "dynamic-import"],
    ["require", `require("../domain/usage.js");`, "require"],
  ] as const)("rejects an old %s specifier mutant", (_label, source, syntax) => {
    const mutant = path.join(MODEL_SOURCE, "public/model-call-p0-api.ts");
    const violations = usageTopologyViolations(new Map([[mutant, source]]));
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({ fromFile: mutant, syntax });
  });

  it("kills missing target, consumer, projector, extra projector, and duplicate-owner mutants", () => {
    expect(usageTargetSetViolations(USAGE_TARGETS.slice(1)))
      .toEqual([`missing:${USAGE_TARGETS[0]}`]);

    const consumer = USAGE_DIRECT_TESTS[11]!;
    const consumerSource = readFileSync(consumer, "utf8").replace(
      "../../src/model/core/application/commit-usage.js",
      "../../src/model/core/index.js",
    );
    expect(consumerSource).not.toBe(readFileSync(consumer, "utf8"));
    expect(usageStaticTestConsumers(new Map([[consumer, consumerSource]]))).toHaveLength(11);

    const indexSource = readFileSync(MODEL_CORE_INDEX, "utf8");
    const missingProjector = indexSource.replace(
      /export \{[\s\S]*?bindUsageReceiptCommitV2,[\s\S]*?\} from "\.\/application\/commit-usage\.js";\n/,
      "",
    );
    expect(usageIndexViolations(missingProjector))
      .toContain(`projector:${USAGE_CORE_TARGETS[2]}:0`);
    const missingNamed = indexSource.replace("  UsageReceiptReadInputV2,\n", "");
    expect(usageIndexViolations(missingNamed))
      .toContain(`declarations:${USAGE_CORE_TARGETS[1]}`);
    const adapterProjector = `${indexSource}\nexport { bindUsageReceiptStoreV2 } from ` +
      `"../adapters/usage-receipt-store.js";\n`;
    expect(usageIndexViolations(adapterProjector)).toContain(`non-core:${USAGE_STORE_ADAPTER}`);
    const budgetProjector = `${indexSource}\nexport { selectBudgetVisibleUsageReceiptsV1 } from ` +
      `"../extensions/usage-budget/domain/usage-budget-visibility.js";\n`;
    expect(usageIndexViolations(budgetProjector))
      .toContain(`non-core:${USAGE_BUDGET_EXTENSION_TARGETS[4]}`);

    const port = USAGE_CORE_TARGETS[1]!;
    const duplicate = `${readFileSync(port, "utf8")}\n` +
      `export const USAGE_RECEIPT_STORE_KIND = "duplicate";\n`;
    expect(declarationLocations("USAGE_RECEIPT_STORE_KIND", new Map([[port, duplicate]])))
      .toEqual([USAGE_STORE_ADAPTER, port].sort());
  }, 15_000);

  it("rejects reverse dependencies, Store rebinding, Budget attachment, and old-path shims", () => {
    const application = USAGE_CORE_TARGETS[2]!;
    expect(usageDependencyViolations(new Map([
      [application, `import "../../adapters/usage-receipt-store.js";`],
    ]))).toHaveLength(1);
    expect(usageDependencyViolations(new Map([
      [USAGE_CORE_TARGETS[0]!, `import "../../../admin/core/domain/exact-ref.js";`],
    ]))).toHaveLength(1);
    expect(usageDependencyViolations(new Map([
      [USAGE_CORE_TARGETS[0]!, `import "../../../host/contract.js";`],
    ]))).toHaveLength(1);
    expect(usageDependencyViolations(new Map([
      [USAGE_BUDGET_EXTENSION_TARGETS[0]!, `import "../../../adapters/usage-receipt-store.js";`],
    ]))).toHaveLength(1);

    const publicFile = path.join(MODEL_SOURCE, "public/model-call-p0-api.ts");
    const budgetImporter = `${readFileSync(publicFile, "utf8")}\n` +
      `import { selectBudgetVisibleUsageReceiptsV1 } from ` +
      `"../extensions/usage-budget/domain/usage-budget-visibility.js";\n`;
    expect(usageBudgetProductionImporters(new Map([[publicFile, budgetImporter]])))
      .toHaveLength(1);

    const oldShim = USAGE_LEGACY_FILES[0]!;
    const shim = `export { prepareUsageReceiptV2 } from "../core/domain/usage.js";`;
    const overrides = new Map([[oldShim, shim]]);
    expect(resolvedEdges([oldShim], overrides)[0]).toMatchObject({
      fromFile: oldShim,
      resolvedFile: USAGE_CORE_TARGETS[0],
      syntax: "export-from",
    });
    expect(usageTopologyViolations(overrides)).toHaveLength(1);
  });

  it("kills Admin, unchecked result, local grammar, and direct Kernel decoder mutants", () => {
    const usage = USAGE_CORE_TARGETS[0]!;
    const usageSource = readFileSync(usage, "utf8");
    const admin = usageSource.replace(
      'from "../../../kernel/core/index.js";',
      'from "../../../admin/core/domain/exact-ref.js";',
    );
    expect(usageExactRefViolations(new Map([[usage, admin]])))
      .toContain(`${usage}:owner`);
    const direct = usageSource.replace(
      'from "../../../kernel/core/index.js";',
      'from "../../../kernel/core/domain/exact-ref.js";',
    );
    expect(usageExactRefViolations(new Map([[usage, direct]])))
      .toContain(`${usage}:owner`);
    const unchecked = usageSource.replace(
      'if (decoded.status !== "ok") return invalid();',
      "",
    );
    expect(usageExactRefViolations(new Map([[usage, unchecked]])))
      .toContain(`${usage}:decoded:unchecked`);
    const grammar = `${usageSource}\nconst REF_KEYS = ["kind", "id", "revision"];\n`;
    expect(usageExactRefViolations(new Map([[usage, grammar]])))
      .toContain(`${usage}:forbidden:REF_KEYS`);

    const visibility = USAGE_BUDGET_EXTENSION_TARGETS[4]!;
    const visibilitySource = readFileSync(visibility, "utf8");
    const visibilityUnchecked = visibilitySource.replace(
      'if (decoded.status !== "ok" || decoded.value.revision !== 1) return invalid();',
      'if (decoded.value.revision !== 1) return invalid();',
    );
    expect(usageExactRefViolations(new Map([[visibility, visibilityUnchecked]])))
      .toContain(`${visibility}:decoded:unchecked`);
  });
});
