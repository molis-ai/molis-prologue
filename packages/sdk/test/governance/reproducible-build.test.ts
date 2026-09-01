import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import {
  appendFile,
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import ts from "typescript";
import {
  buildSdkRc,
  buildSdkRcManifestMutationForTest,
  BuildError,
  canonicalJson,
  createBuildManifest,
  sha256,
  validateSdkPackage,
} from "../../../../scripts/build-sdk-rc.mjs";
import { inspectPackage } from "../../../../scripts/check-package-integrity.mjs";
import { buildCurrentApiSurface, generateApiSurface, parseApiSurfaceReport } from "../../../../scripts/generate-api-report.mjs";
import { createEntrypointPlan, emitEntrypoints } from "../../../../scripts/generate-entrypoints.mjs";
import {
  acquirePublishLease,
  advanceReleaseFence,
  inspectStaging,
  releaseLease,
  ReleaseError,
} from "../../../../scripts/release-staging.mjs";

const ROOT = resolve(import.meta.dirname, "../../../../");
const SDK_PACKAGE_PATH = join(ROOT, "packages/sdk/package.json");
const PACKAGE_INFO_PATH = join(ROOT, "packages/sdk/src/package-info.ts");
const EXPORT_MANIFEST_PATH = join(ROOT, "packages/sdk/test/fixtures/item-01/export-manifest.v2.json");
const CLEAN_CONSUMER_FIXTURE_PATH = join(ROOT, "packages/sdk/test/fixtures/item-01/clean-consumer-v1.bundle.json");
const RELEASE_CRASH_FIXTURE_PATH = join(ROOT, "packages/sdk/test/fixtures/item-01/release-crash-v2.json");
const POLICY_PATH = join(ROOT, "packages/sdk/test/fixtures/item-01/package-integrity-policy.v1.json");
const VENDOR_PATH = join(ROOT, "docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md");
const SECRET = "sk-ReceiptSecretNeverPresent000000";
const CURRENT_TOOLCHAIN = {
  node: "24.14.0",
  pnpm: "11.9.0",
  typescript: "5.9.3",
  rust: "1.96.0",
  tauriJsApi: "2.11.1",
  tauriCli: "2.11.4",
  tauriRustCrate: "2.11.5",
} as const;
const CURRENT_TOOLCHAIN_CANONICAL = "{\"node\":\"24.14.0\",\"pnpm\":\"11.9.0\",\"rust\":\"1.96.0\",\"tauriCli\":\"2.11.4\",\"tauriJsApi\":\"2.11.1\",\"tauriRustCrate\":\"2.11.5\",\"typescript\":\"5.9.3\"}";
const CURRENT_BUILD_INPUT_PATHS = [
  ".npmrc",
  "package.json",
  "packages/sdk/test/fixtures/item-01/export-manifest.v2.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "rust-toolchain.toml",
  "tsconfig.base.json",
] as const;

const temporaryRoots: string[] = [];

type UnknownRecord = Record<string, unknown>;
type Build = Awaited<ReturnType<typeof buildSdkRc>>;
type Inspection = Awaited<ReturnType<typeof inspectStaging>>;
type Plan = ReturnType<typeof createEntrypointPlan>;
type Lease = Awaited<ReturnType<typeof acquirePublishLease>>;
type BuildExtra = {
  abort?: { signal: AbortSignal; code: "cancel" | "timeout" };
  faultAt?: CrashPoint;
};
type SdkPackageJson = {
  name: string;
  version: string;
  type: string;
  types: string;
  exports: UnknownRecord;
  peerDependencies: { "@tauri-apps/api": string };
  peerDependenciesMeta: { "@tauri-apps/api": { optional: boolean } };
};
type ExportRow = { specifier: string; importPath: string; typesPath: string; environments: string[] };
type VerifiedMarker = {
  schemaVersion: 2;
  state: "verified";
  tarballDigest: string;
  sbomDigest: string;
  buildManifestDigest: string;
  cleanConsumerRecipeDigest: string;
  entrypointPlanRef: string;
  apiSurfaceReportRef: string;
  rcCandidateLocatorRef: string;
};
const CRASH_POINTS = [
  "after-incomplete", "after-compile", "after-tarball", "after-integrity", "after-sbom", "after-manifest",
  "after-entrypoint-plan", "after-api-surface-report", "after-recipe", "after-candidate-locator",
] as const;
const TAMPER_TARGETS = [
  "tarball", "sbom", "manifest", "entrypoint-plan", "api-surface-report", "recipe", "candidate-locator", "verified-marker",
] as const;
type CrashPoint = typeof CRASH_POINTS[number];
type TamperTarget = typeof TAMPER_TARGETS[number];
type NonPublishableOracle = { eligibleForAuthorization: false; publishable: false };
type CrashSchedule = {
  schemaVersion: 2;
  fixtureId: "FX-ITEM-01-008";
  crashPoints: CrashPoint[];
  tamperTargets: TamperTarget[];
  oracle: {
    afterCrash: NonPublishableOracle;
    afterTamper: NonPublishableOracle;
    afterSuccessfulRebuild: { status: "verified"; byteIdenticalTarball: true };
  };
};
type FixtureExpectation = {
  specifier: string;
  plannedState: string;
  environments: string[];
  expectedExecution: string;
  expectedCapabilityEvidence: string;
  reason: string | null;
};
type CleanConsumerFixture = {
  schemaVersion: 1;
  fixtureId: "FX-ITEM-01-006";
  harnessEnvironment: "node";
  network: "disabled";
  dependencySubstitution: { packageManifestSpec: string; tarballRelativeRef: string };
  files: { "package.json": string; "src/index.ts": string; "tsconfig.json": string };
  entrypointExpectations: FixtureExpectation[];
};
type RecipeCandidate = {
  packageVersion: string;
  buildManifestDigest: string;
  apiReportDigest: string;
  entrypointPlanDigest: string;
  tarballDigest: string;
};
type RecipeEntry = FixtureExpectation & {
  importPath: string;
  typesPath: string;
  declarationDigest: string;
  memberCount: number;
};
type CleanConsumerRecipe = {
  schemaVersion: 2;
  fixtureId: string;
  packageName: string;
  harnessEnvironment: string;
  network: string;
  candidate: RecipeCandidate;
  dependencySubstitution: UnknownRecord;
  files: UnknownRecord;
  entries: RecipeEntry[];
  recipeDigest: string;
};
type LocatorArtifact = { path: string; byteDigest: string };
type CandidateLocator = {
  schemaVersion: 1;
  packageName: "@prologue/sdk";
  packageVersion: string;
  artifacts: {
    apiSurfaceReport: LocatorArtifact & { reportDigest: string };
    buildManifest: LocatorArtifact;
    cleanConsumerRecipe: LocatorArtifact;
    entrypointPlan: LocatorArtifact & { planDigest: string };
    sbom: LocatorArtifact;
    tarball: LocatorArtifact;
  };
};

afterEach(async () => {
  const roots = temporaryRoots.splice(0);
  for (const root of roots) {
    await rm(root, { recursive: true, force: true, maxRetries: 0 });
    await expect(lstat(root)).rejects.toMatchObject({ code: "ENOENT" });
  }
});

function compareText(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function fixedDigest(character: string) {
  return `sha256:${character.repeat(64)}`;
}

function isPlainObject(value: unknown): value is UnknownRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function exactKeys(value: unknown, keys: readonly string[]) {
  return isPlainObject(value) && Object.keys(value).sort(compareText).join("\0") === [...keys].sort(compareText).join("\0");
}

function apiEntryPairs(value: unknown): Array<readonly [string, string]> {
  if (!Array.isArray(value)) throw new Error("TEST_API_ENTRY_ROWS_INVALID");
  return value.map((entry: unknown) => {
    if (!isPlainObject(entry) || typeof entry.specifier !== "string" || typeof entry.state !== "string") {
      throw new Error("TEST_API_ENTRY_ROW_INVALID");
    }
    return [entry.specifier, entry.state] as const;
  });
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function testSha256(value: string) {
  return `sha256:${createHash("sha256").update(value, "utf8").digest("hex")}`;
}

function syntheticBuildManifestFixture() {
  const toolchainDigest = testSha256(CURRENT_TOOLCHAIN_CANONICAL);
  const input = {
    schemaVersion: 1,
    packageName: "@prologue/sdk",
    packageVersion: "1.2.3-test.1",
    sourceRevision: "a".repeat(40),
    sourceInputDigests: CURRENT_BUILD_INPUT_PATHS.map((path) => ({ path, digest: fixedDigest("a") })),
    toolchain: { ...CURRENT_TOOLCHAIN },
    toolchainDigest,
    entrypointPlanDigest: fixedDigest("b"),
    declarationGraphDigest: fixedDigest("c"),
    apiReportDigest: fixedDigest("d"),
    integrityReportDigest: fixedDigest("e"),
    tarballDigest: fixedDigest("f"),
    sbomRef: fixedDigest("0"),
  };
  const expected = {
    schemaVersion: 2,
    packageName: "@prologue/sdk",
    packageVersion: "1.2.3-test.1",
    sourceRevision: "a".repeat(40),
    toolchainDigest,
    entrypointPlanDigest: fixedDigest("b"),
    declarationGraphDigest: fixedDigest("c"),
    apiReportDigest: fixedDigest("d"),
    integrityReportDigest: fixedDigest("e"),
    tarballDigest: fixedDigest("f"),
    sbomRef: fixedDigest("0"),
  };
  return { input, expected };
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8")) as unknown;
}

function testInvalid(code: string): never {
  throw new Error(code);
}

function objectValue(value: unknown, code: string): UnknownRecord {
  if (!isPlainObject(value)) testInvalid(code);
  return value;
}

function parseExportManifest(value: unknown): { schemaVersion: 2; packageName: "@prologue/sdk"; exports: ExportRow[] } {
  const root = objectValue(value, "TEST_EXPORT_MANIFEST_INVALID");
  if (!exactKeys(root, ["schemaVersion", "packageName", "exports"]) || root.schemaVersion !== 2 ||
    root.packageName !== "@prologue/sdk" || !Array.isArray(root.exports)) testInvalid("TEST_EXPORT_MANIFEST_INVALID");
  const exports = root.exports.map((candidate) => {
    const row = objectValue(candidate, "TEST_EXPORT_ROW_INVALID");
    if (!exactKeys(row, ["specifier", "importPath", "typesPath", "environments"]) ||
      typeof row.specifier !== "string" || typeof row.importPath !== "string" || typeof row.typesPath !== "string" ||
      !Array.isArray(row.environments) || row.environments.some((entry) => typeof entry !== "string")) {
      testInvalid("TEST_EXPORT_ROW_INVALID");
    }
    return { specifier: row.specifier, importPath: row.importPath, typesPath: row.typesPath, environments: [...row.environments] };
  });
  return { schemaVersion: 2, packageName: "@prologue/sdk", exports };
}

function parseSdkPackage(value: unknown): SdkPackageJson {
  const root = objectValue(value, "TEST_PACKAGE_INVALID");
  if (!exactKeys(root, ["exports", "name", "peerDependencies", "peerDependenciesMeta", "type", "types", "version"]) ||
    typeof root.name !== "string" || typeof root.version !== "string" || typeof root.type !== "string" ||
    typeof root.types !== "string") testInvalid("TEST_PACKAGE_INVALID");
  const exports = objectValue(root.exports, "TEST_PACKAGE_INVALID");
  const peers = objectValue(root.peerDependencies, "TEST_PACKAGE_INVALID");
  const peerMeta = objectValue(root.peerDependenciesMeta, "TEST_PACKAGE_INVALID");
  const tauriMeta = objectValue(peerMeta["@tauri-apps/api"], "TEST_PACKAGE_INVALID");
  if (!exactKeys(peers, ["@tauri-apps/api"]) || typeof peers["@tauri-apps/api"] !== "string" ||
    !exactKeys(peerMeta, ["@tauri-apps/api"]) || !exactKeys(tauriMeta, ["optional"]) || typeof tauriMeta.optional !== "boolean") {
    testInvalid("TEST_PACKAGE_INVALID");
  }
  return {
    name: root.name,
    version: root.version,
    type: root.type,
    types: root.types,
    exports,
    peerDependencies: { "@tauri-apps/api": peers["@tauri-apps/api"] },
    peerDependenciesMeta: { "@tauri-apps/api": { optional: tauriMeta.optional } },
  };
}

function parseVerifiedMarker(value: unknown): VerifiedMarker {
  const root = objectValue(value, "TEST_VERIFIED_MARKER_INVALID");
  if (!exactKeys(root, [
    "schemaVersion", "state", "tarballDigest", "sbomDigest", "buildManifestDigest", "cleanConsumerRecipeDigest",
    "entrypointPlanRef", "apiSurfaceReportRef", "rcCandidateLocatorRef",
  ]) || root.schemaVersion !== 2 || root.state !== "verified" || typeof root.tarballDigest !== "string" ||
    typeof root.sbomDigest !== "string" || typeof root.buildManifestDigest !== "string" ||
    typeof root.cleanConsumerRecipeDigest !== "string" || typeof root.entrypointPlanRef !== "string" ||
    typeof root.apiSurfaceReportRef !== "string" || typeof root.rcCandidateLocatorRef !== "string") {
    testInvalid("TEST_VERIFIED_MARKER_INVALID");
  }
  return {
    schemaVersion: 2,
    state: "verified",
    tarballDigest: root.tarballDigest,
    sbomDigest: root.sbomDigest,
    buildManifestDigest: root.buildManifestDigest,
    cleanConsumerRecipeDigest: root.cleanConsumerRecipeDigest,
    entrypointPlanRef: root.entrypointPlanRef,
    apiSurfaceReportRef: root.apiSurfaceReportRef,
    rcCandidateLocatorRef: root.rcCandidateLocatorRef,
  };
}

function nonPublishableOracle(value: unknown, code: string): NonPublishableOracle {
  const root = objectValue(value, code);
  if (!exactKeys(root, ["eligibleForAuthorization", "publishable"]) ||
    root.eligibleForAuthorization !== false || root.publishable !== false) testInvalid(code);
  return { eligibleForAuthorization: false, publishable: false };
}

async function readCrashSchedule(): Promise<CrashSchedule> {
  const root = objectValue(await readJson(RELEASE_CRASH_FIXTURE_PATH), "TEST_CRASH_FIXTURE_INVALID");
  if (!exactKeys(root, ["schemaVersion", "fixtureId", "crashPoints", "tamperTargets", "oracle"]) ||
    root.schemaVersion !== 2 || root.fixtureId !== "FX-ITEM-01-008" || !Array.isArray(root.crashPoints) ||
    root.crashPoints.length !== CRASH_POINTS.length || root.crashPoints.some((entry, index) => entry !== CRASH_POINTS[index]) ||
    !Array.isArray(root.tamperTargets) || root.tamperTargets.length !== TAMPER_TARGETS.length ||
    root.tamperTargets.some((entry, index) => entry !== TAMPER_TARGETS[index])) testInvalid("TEST_CRASH_FIXTURE_INVALID");
  const oracle = objectValue(root.oracle, "TEST_CRASH_ORACLE_INVALID");
  if (!exactKeys(oracle, ["afterCrash", "afterTamper", "afterSuccessfulRebuild"])) testInvalid("TEST_CRASH_ORACLE_INVALID");
  const rebuild = objectValue(oracle.afterSuccessfulRebuild, "TEST_CRASH_ORACLE_INVALID");
  if (!exactKeys(rebuild, ["status", "byteIdenticalTarball"]) || rebuild.status !== "verified" ||
    rebuild.byteIdenticalTarball !== true) testInvalid("TEST_CRASH_ORACLE_INVALID");
  return {
    schemaVersion: 2,
    fixtureId: "FX-ITEM-01-008",
    crashPoints: [...CRASH_POINTS],
    tamperTargets: [...TAMPER_TARGETS],
    oracle: {
      afterCrash: nonPublishableOracle(oracle.afterCrash, "TEST_CRASH_ORACLE_INVALID"),
      afterTamper: nonPublishableOracle(oracle.afterTamper, "TEST_CRASH_ORACLE_INVALID"),
      afterSuccessfulRebuild: { status: "verified", byteIdenticalTarball: true },
    },
  };
}

function parseFixtureExpectation(value: unknown): FixtureExpectation {
  const row = objectValue(value, "TEST_CONSUMER_EXPECTATION_INVALID");
  if (!exactKeys(row, ["specifier", "plannedState", "environments", "expectedExecution", "expectedCapabilityEvidence", "reason"]) ||
    typeof row.specifier !== "string" || typeof row.plannedState !== "string" || !Array.isArray(row.environments) ||
    row.environments.some((entry) => typeof entry !== "string") || typeof row.expectedExecution !== "string" ||
    typeof row.expectedCapabilityEvidence !== "string" || !(typeof row.reason === "string" || row.reason === null)) {
    testInvalid("TEST_CONSUMER_EXPECTATION_INVALID");
  }
  return {
    specifier: row.specifier,
    plannedState: row.plannedState,
    environments: [...row.environments],
    expectedExecution: row.expectedExecution,
    expectedCapabilityEvidence: row.expectedCapabilityEvidence,
    reason: row.reason,
  };
}

function parseCleanConsumerFixture(value: unknown): CleanConsumerFixture {
  const root = objectValue(value, "TEST_CONSUMER_FIXTURE_INVALID");
  if (!exactKeys(root, ["schemaVersion", "fixtureId", "harnessEnvironment", "network", "dependencySubstitution", "files", "entrypointExpectations"]) ||
    root.schemaVersion !== 1 || root.fixtureId !== "FX-ITEM-01-006" || root.harnessEnvironment !== "node" ||
    root.network !== "disabled" || !Array.isArray(root.entrypointExpectations)) testInvalid("TEST_CONSUMER_FIXTURE_INVALID");
  const dependency = objectValue(root.dependencySubstitution, "TEST_CONSUMER_FIXTURE_INVALID");
  const files = objectValue(root.files, "TEST_CONSUMER_FIXTURE_INVALID");
  if (!exactKeys(dependency, ["packageManifestSpec", "tarballRelativeRef"]) ||
    typeof dependency.packageManifestSpec !== "string" || typeof dependency.tarballRelativeRef !== "string" ||
    !exactKeys(files, ["package.json", "src/index.ts", "tsconfig.json"]) || typeof files["package.json"] !== "string" ||
    typeof files["src/index.ts"] !== "string" || typeof files["tsconfig.json"] !== "string") testInvalid("TEST_CONSUMER_FIXTURE_INVALID");
  return {
    schemaVersion: 1,
    fixtureId: "FX-ITEM-01-006",
    harnessEnvironment: "node",
    network: "disabled",
    dependencySubstitution: {
      packageManifestSpec: dependency.packageManifestSpec,
      tarballRelativeRef: dependency.tarballRelativeRef,
    },
    files: {
      "package.json": files["package.json"],
      "src/index.ts": files["src/index.ts"],
      "tsconfig.json": files["tsconfig.json"],
    },
    entrypointExpectations: root.entrypointExpectations.map(parseFixtureExpectation),
  };
}

function parseRecipeEntry(value: unknown): RecipeEntry {
  const row = objectValue(value, "TEST_RECIPE_ENTRY_INVALID");
  if (!exactKeys(row, [
    "specifier", "plannedState", "environments", "importPath", "typesPath", "declarationDigest", "memberCount",
    "expectedExecution", "expectedCapabilityEvidence", "reason",
  ]) || typeof row.importPath !== "string" || typeof row.typesPath !== "string" || typeof row.declarationDigest !== "string" ||
    typeof row.memberCount !== "number") testInvalid("TEST_RECIPE_ENTRY_INVALID");
  return { ...parseFixtureExpectation({
    specifier: row.specifier,
    plannedState: row.plannedState,
    environments: row.environments,
    expectedExecution: row.expectedExecution,
    expectedCapabilityEvidence: row.expectedCapabilityEvidence,
    reason: row.reason,
  }), importPath: row.importPath, typesPath: row.typesPath, declarationDigest: row.declarationDigest, memberCount: row.memberCount };
}

function parseCleanConsumerRecipe(value: unknown): CleanConsumerRecipe {
  const root = objectValue(value, "TEST_RECIPE_INVALID");
  if (!exactKeys(root, [
    "schemaVersion", "fixtureId", "packageName", "harnessEnvironment", "network", "candidate", "dependencySubstitution", "files", "entries", "recipeDigest",
  ]) || root.schemaVersion !== 2 || typeof root.fixtureId !== "string" || typeof root.packageName !== "string" ||
    typeof root.harnessEnvironment !== "string" || typeof root.network !== "string" || !Array.isArray(root.entries) ||
    typeof root.recipeDigest !== "string") testInvalid("TEST_RECIPE_INVALID");
  const candidate = objectValue(root.candidate, "TEST_RECIPE_INVALID");
  if (!exactKeys(candidate, ["packageVersion", "buildManifestDigest", "apiReportDigest", "entrypointPlanDigest", "tarballDigest"]) ||
    typeof candidate.packageVersion !== "string" || typeof candidate.buildManifestDigest !== "string" ||
    typeof candidate.apiReportDigest !== "string" || typeof candidate.entrypointPlanDigest !== "string" ||
    typeof candidate.tarballDigest !== "string") testInvalid("TEST_RECIPE_INVALID");
  return {
    schemaVersion: 2,
    fixtureId: root.fixtureId,
    packageName: root.packageName,
    harnessEnvironment: root.harnessEnvironment,
    network: root.network,
    candidate: {
      packageVersion: candidate.packageVersion,
      buildManifestDigest: candidate.buildManifestDigest,
      apiReportDigest: candidate.apiReportDigest,
      entrypointPlanDigest: candidate.entrypointPlanDigest,
      tarballDigest: candidate.tarballDigest,
    },
    dependencySubstitution: objectValue(root.dependencySubstitution, "TEST_RECIPE_INVALID"),
    files: objectValue(root.files, "TEST_RECIPE_INVALID"),
    entries: root.entries.map(parseRecipeEntry),
    recipeDigest: root.recipeDigest,
  };
}

function parseLocatorArtifact(value: unknown, expectedKeys: readonly string[]): LocatorArtifact & UnknownRecord {
  const row = objectValue(value, "TEST_LOCATOR_ARTIFACT_INVALID");
  if (!exactKeys(row, expectedKeys) || typeof row.path !== "string" || typeof row.byteDigest !== "string") {
    testInvalid("TEST_LOCATOR_ARTIFACT_INVALID");
  }
  return { ...row, path: row.path, byteDigest: row.byteDigest };
}

function parseCandidateLocator(value: unknown): CandidateLocator {
  const root = objectValue(value, "TEST_LOCATOR_INVALID");
  if (!exactKeys(root, ["schemaVersion", "packageName", "packageVersion", "artifacts"]) || root.schemaVersion !== 1 ||
    root.packageName !== "@prologue/sdk" || typeof root.packageVersion !== "string") testInvalid("TEST_LOCATOR_INVALID");
  const artifacts = objectValue(root.artifacts, "TEST_LOCATOR_INVALID");
  if (!exactKeys(artifacts, [
    "apiSurfaceReport", "buildManifest", "cleanConsumerRecipe", "entrypointPlan", "sbom", "tarball",
  ])) testInvalid("TEST_LOCATOR_INVALID");
  const apiSurfaceReport = parseLocatorArtifact(artifacts.apiSurfaceReport, ["path", "byteDigest", "reportDigest"]);
  const buildManifest = parseLocatorArtifact(artifacts.buildManifest, ["path", "byteDigest"]);
  const cleanConsumerRecipe = parseLocatorArtifact(artifacts.cleanConsumerRecipe, ["path", "byteDigest"]);
  const entrypointPlan = parseLocatorArtifact(artifacts.entrypointPlan, ["path", "byteDigest", "planDigest"]);
  const sbom = parseLocatorArtifact(artifacts.sbom, ["path", "byteDigest"]);
  const tarball = parseLocatorArtifact(artifacts.tarball, ["path", "byteDigest"]);
  if (typeof apiSurfaceReport.reportDigest !== "string" || typeof entrypointPlan.planDigest !== "string") {
    testInvalid("TEST_LOCATOR_ARTIFACT_INVALID");
  }
  return {
    schemaVersion: 1,
    packageName: "@prologue/sdk",
    packageVersion: root.packageVersion,
    artifacts: {
      apiSurfaceReport: { path: apiSurfaceReport.path, byteDigest: apiSurfaceReport.byteDigest, reportDigest: apiSurfaceReport.reportDigest },
      buildManifest: { path: buildManifest.path, byteDigest: buildManifest.byteDigest },
      cleanConsumerRecipe: { path: cleanConsumerRecipe.path, byteDigest: cleanConsumerRecipe.byteDigest },
      entrypointPlan: { path: entrypointPlan.path, byteDigest: entrypointPlan.byteDigest, planDigest: entrypointPlan.planDigest },
      sbom: { path: sbom.path, byteDigest: sbom.byteDigest },
      tarball: { path: tarball.path, byteDigest: tarball.byteDigest },
    },
  };
}

function declarationRows(value: unknown): Array<{ path: string; digest: string }> {
  if (!Array.isArray(value)) testInvalid("TEST_API_DECLARATIONS_INVALID");
  return value.map((candidate) => {
    const row = objectValue(candidate, "TEST_API_DECLARATION_INVALID");
    if (!exactKeys(row, ["path", "byteLength", "digest"]) || typeof row.path !== "string" ||
      typeof row.byteLength !== "number" || typeof row.digest !== "string") testInvalid("TEST_API_DECLARATION_INVALID");
    return { path: row.path, digest: row.digest };
  });
}

async function temporaryRoot(prefix: string) {
  const root = await mkdtemp(join(tmpdir(), prefix));
  temporaryRoots.push(root);
  return root;
}

async function inRepository<T>(operation: () => Promise<T>): Promise<T> {
  const previous = process.cwd();
  process.chdir(ROOT);
  try {
    return await operation();
  } finally {
    process.chdir(previous);
  }
}

async function build(scratchRoot: string, buildId: string, extra: BuildExtra = {}): Promise<Build> {
  return inRepository(() => buildSdkRc({ scratchRoot, buildId, ...extra }));
}

async function runNode(args: string[]) {
  return new Promise<{ exitCode: number | null; stdout: string; stderr: string }>((resolveResult, rejectResult) => {
    const child = spawn(process.execPath, args, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
    if (!child.stdout || !child.stderr) {
      rejectResult(new Error("TEST_CHILD_STDIO_UNAVAILABLE"));
      return;
    }
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => { stdout += chunk; });
    child.stderr.on("data", (chunk: string) => { stderr += chunk; });
    child.once("error", rejectResult);
    child.once("close", (exitCode) => resolveResult({ exitCode, stdout, stderr }));
  });
}

function waitForEmitterCreation(directory: string) {
  const initial = new Set(readdirSync(directory).filter((name) => name.startsWith("prologue-entrypoints-")));
  return new Promise<void>((resolveCreation, rejectCreation) => {
    const deadline = Date.now() + 180_000;
    const poll = async () => {
      try {
        const names = await readdir(directory);
        if (names.some((name) => name.startsWith("prologue-entrypoints-") && !initial.has(name))) {
          resolveCreation();
          return;
        }
        if (Date.now() >= deadline) {
          rejectCreation(new Error("TEST_EMITTER_CREATION_NOT_OBSERVED"));
          return;
        }
        setTimeout(poll, 10);
      } catch {
        rejectCreation(new Error("TEST_EMITTER_CREATION_NOT_OBSERVED"));
      }
    };
    void poll();
  });
}

function parseTarball(bytes: Uint8Array) {
  const tar = Buffer.from(gunzipSync(bytes));
  /** @type {Map<string, Buffer>} */
  const entries = new Map<string, Buffer>();
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) {
      expect(tar.subarray(offset)).toEqual(Buffer.alloc(tar.length - offset));
      break;
    }
    const read = (start: number, length: number) => header.subarray(start, start + length).toString("utf8").replace(/\0.*$/u, "");
    const name = read(0, 100);
    const prefix = read(345, 155);
    const sizeText = read(124, 12).trim();
    const size = Number.parseInt(sizeText || "0", 8);
    expect(name).not.toBe("");
    expect(Number.isSafeInteger(size)).toBe(true);
    const path = prefix === "" ? name : `${prefix}/${name}`;
    expect(entries.has(path)).toBe(false);
    const bodyStart = offset + 512;
    const bodyEnd = bodyStart + size;
    expect(bodyEnd).toBeLessThanOrEqual(tar.length);
    entries.set(path, tar.subarray(bodyStart, bodyEnd));
    offset = bodyStart + Math.ceil(size / 512) * 512;
  }
  return entries;
}

function expectedTarPaths(plan: Plan) {
  const sourceRoot = join(ROOT, "packages/sdk/src");
  const privateProgram = ts.createProgram({
    rootNames: [
      join(sourceRoot, "composition/m2-runtime.ts"),
      join(sourceRoot, "host/tauri/adapter.ts"),
    ],
    options: {
      target: ts.ScriptTarget.ES2024,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      strict: true,
      noUncheckedIndexedAccess: true,
      exactOptionalPropertyTypes: true,
      useUnknownInCatchVariables: true,
      verbatimModuleSyntax: true,
      isolatedModules: true,
      types: [],
      lib: ["lib.es2024.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
      skipLibCheck: false,
      noEmit: true,
    },
  });
  const privateOutputs = privateProgram.getSourceFiles()
    .map((source) => relative(sourceRoot, resolve(source.fileName)).replaceAll("\\", "/"))
    .filter((path) => path !== "" && !path.startsWith("../") && path.endsWith(".ts") && !path.endsWith(".d.ts"))
    .map((path) => `package/dist/${path.slice(0, -".ts".length)}.js`)
    .sort(compareText);
  expect(privateOutputs).toHaveLength(560);
  expect(ts.getPreEmitDiagnostics(privateProgram)).toHaveLength(0);
  return [
    "package/package.json",
    ...plan.entries.flatMap((entry) => [
      `package/${entry.importPath.slice("./".length)}`,
      `package/${entry.typesPath.slice("./".length)}`,
    ]),
    "package/dist/package-info.js",
    "package/dist/package-info.d.ts",
    "package/dist/function-p0.js",
    "package/dist/function-p0.d.ts",
    "package/dist/model-p0.js",
    "package/dist/model-p0.d.ts",
    "package/dist/session-p0.js",
    "package/dist/session-p0.d.ts",
    "package/dist/app-data-p0.js",
    "package/dist/app-data-p0.d.ts",
    "package/dist/agent-p0.js",
    "package/dist/agent-p0.d.ts",
    "package/dist/tool-p0.js",
    "package/dist/tool-p0.d.ts",
    "package/dist/permissions-p0.js",
    "package/dist/permissions-p0.d.ts",
    "package/dist/testing-p0.js",
    "package/dist/testing-p0.d.ts",
    "package/dist/host-tauri-value.js",
    "package/dist/host-tauri-value.d.ts",
    ...privateOutputs,
  ].sort(compareText);
}

function stableError(error: unknown, code: string) {
  expect(error).toMatchObject({ message: code, code });
  const record = error as Error & { code?: string; retryable?: boolean; cause?: unknown };
  expect(typeof record.name).toBe("string");
  expect(record.stack).toBe(`${record.name}: ${code}`);
  expect(record.cause).toBeUndefined();
  const wire = JSON.stringify(error);
  expect(wire).not.toContain(ROOT);
  expect(wire).not.toContain(SECRET);
  expect(wire).not.toContain("EACCES");
}

async function expectRejected(operation: Promise<unknown>, code: string) {
  try {
    await operation;
    throw new Error("TEST_EXPECTED_REJECTION");
  } catch (error) {
    if (error instanceof Error && error.message === "TEST_EXPECTED_REJECTION") throw error;
    stableError(error, code);
    return error;
  }
}

function expectThrown(operation: () => unknown, code: string) {
  try {
    operation();
    throw new Error("TEST_EXPECTED_REJECTION");
  } catch (error) {
    if (error instanceof Error && error.message === "TEST_EXPECTED_REJECTION") throw error;
    stableError(error, code);
    return error;
  }
}

function leaseInput(scratchRoot: string, inspection: Inspection, holderId: string) {
  if (!inspection.eligibleForAuthorization) throw new Error("TEST_VERIFIED_STAGING_REQUIRED");
  return {
    scratchRoot,
    packageVersion: inspection.packageVersion,
    buildId: inspection.buildId,
    holderId,
    tarballDigest: inspection.tarballDigest,
    sbomDigest: inspection.sbomDigest,
    buildManifestDigest: inspection.buildManifestDigest,
    cleanConsumerRecipeDigest: inspection.cleanConsumerRecipeDigest,
  };
}

function leasePath(scratchRoot: string, lease: Lease) {
  return join(scratchRoot, "leases", "prologue-sdk", lease.packageVersion, lease.buildId, lease.holderId, "lease.json");
}

function quarantinedLease(lease: Lease) {
  const payload = {
    schemaVersion: 2,
    packageName: "@prologue/sdk",
    packageVersion: lease.packageVersion,
    tarballDigest: lease.tarballDigest,
    sbomDigest: lease.sbomDigest,
    buildManifestDigest: lease.buildManifestDigest,
    cleanConsumerRecipeDigest: lease.cleanConsumerRecipeDigest,
    buildId: lease.buildId,
    holderId: lease.holderId,
    state: "quarantined",
    fence: lease.fence + 1,
  };
  return { ...payload, leaseDigest: sha256(`prologue-release-lease-v2\0${canonicalJson(payload)}`) };
}

async function emittedCandidateInput() {
  const [exportManifestBytes, packageManifestBytes, sourceBytes, functionP0Bytes, modelP0Bytes, sessionP0Bytes] = await Promise.all([
    readFile(EXPORT_MANIFEST_PATH),
    readFile(SDK_PACKAGE_PATH),
    readFile(PACKAGE_INFO_PATH),
    readFile(join(ROOT, "packages/sdk/src/function-p0.ts")),
    readFile(join(ROOT, "packages/sdk/src/model-p0.ts")),
    readFile(join(ROOT, "packages/sdk/src/session-p0.ts")),
  ]);
  const sourceBindings = [
    {
      specifier: "@prologue/sdk",
      ownerItem: "ITEM-01",
      path: "packages/sdk/src/package-info.ts",
      sourceBytes,
    },
    {
      specifier: "@prologue/sdk/function",
      ownerItem: "ITEM-05",
      path: "packages/sdk/src/function-p0.ts",
      sourceBytes: functionP0Bytes,
    },
    {
      specifier: "@prologue/sdk/model",
      ownerItem: "ITEM-03",
      path: "packages/sdk/src/model-p0.ts",
      sourceBytes: modelP0Bytes,
    },
    {
      specifier: "@prologue/sdk/session",
      ownerItem: "ITEM-04",
      path: "packages/sdk/src/session-p0.ts",
      sourceBytes: sessionP0Bytes,
    },
  ];
  const plan = createEntrypointPlan({
    exportManifestBytes,
    packageManifestBytes,
    sourceBindings,
  });
  const scratchRoot = await mkdtemp(join(await realpath(tmpdir()), "prologue-entrypoints-api-mutant-"));
  temporaryRoots.push(scratchRoot);
  const receipt = await inRepository(() => emitEntrypoints({ plan, repositoryRoot: ROOT, scratchRoot }));
  const generatedSources = await Promise.all(receipt.files.map(async (file) => ({
    path: file.path,
    bytes: await readFile(join(scratchRoot, "entrypoints", file.path)),
  })));
  return {
    plan,
    exportManifestBytes,
    packageManifestBytes,
    sourceBindings,
    emissionReceipt: receipt,
    generatedSources,
  };
}

describe.sequential("sdk-rc-staging-current revision 2", () => {
  it("RC2-01 imports without effects and rejects the exact invalid CLI argv matrix before work", async () => {
    const importProbe = await runNode([
      "--input-type=module",
      "-e",
      `await import(${JSON.stringify(pathToFileURL(join(ROOT, "scripts/build-sdk-rc.mjs")).href)}); await import(${JSON.stringify(pathToFileURL(join(ROOT, "scripts/release-staging.mjs")).href)});`,
    ]);
    expect(importProbe).toEqual({ exitCode: 0, stdout: "", stderr: "" });
    const builder = join(ROOT, "scripts/build-sdk-rc.mjs");
    const release = join(ROOT, "scripts/release-staging.mjs");
    for (const args of [[builder], [builder, "--build-id", "x"], [builder, "--scratch", "/tmp", "--build-id", "x", "--extra"]]) {
      const result = await runNode(args);
      expect(result).toEqual({ exitCode: 1, stdout: "", stderr: "BUILD_INPUT_INVALID\n" });
    }
    for (const args of [[release], [release, "--command", "inspect", "--scratch", "/tmp"], [release, "--command", "bad", "--scratch", "/tmp", "--build-id", "x"]]) {
      const result = await runNode(args);
      expect(result).toEqual({ exitCode: 1, stdout: "", stderr: "STAGING_INCOMPLETE\n" });
    }
  });

  it("RC2-02 accepts current seven-key package truth and rejects package metadata drift", async () => {
    const [packageValue, exportValue] = await Promise.all([readJson(SDK_PACKAGE_PATH), readJson(EXPORT_MANIFEST_PATH)]);
    const packageJson = parseSdkPackage(packageValue);
    const exportManifest = parseExportManifest(exportValue);
    expect(Object.keys(packageJson).sort(compareText)).toEqual([
      "exports", "name", "peerDependencies", "peerDependenciesMeta", "type", "types", "version",
    ]);
    expect(() => validateSdkPackage(packageJson, exportManifest.exports)).not.toThrow();
    const { types: omittedTypes, ...withoutTypes } = clone(packageJson);
    expect(omittedTypes).toBe("./dist/index.d.ts");
    for (const mutation of [
      withoutTypes,
      (() => { const value = clone(packageJson); value.peerDependencies["@tauri-apps/api"] = "0.0.0"; return value; })(),
      { ...clone(packageJson), extra: true },
    ]) {
      expect(() => validateSdkPackage(mutation, exportManifest.exports)).toThrow("BUILD_INPUT_INVALID");
    }
    const scratch = await temporaryRoot("prologue-rc-package-");
    const built = await build(scratch, "package");
    const packageTarball = parseTarball(await readFile(built.tarballPath)).get("package/package.json");
    expect(packageTarball).toBeDefined();
    expect(JSON.parse(packageTarball!.toString("utf8"))).toEqual(packageJson);
  }, 60_000);

  it("RC2-03 binds the current 10-binding type-only 21-row plan and excludes native output", async () => {
    const scratch = await temporaryRoot("prologue-rc-plan-");
    const built = await build(scratch, "plan");
    const entries = built.plan.entries;
    expect(built.plan.planDigest).toBe("sha256:21ac67f5f0b7b35354d78cb4ba6bbefc8e62a4d346afcfbc448433cd278f0f8d");
    expect(built.apiReport.digest).toBe("sha256:d26a0f8d37b973b1b02766a228b73f6bfb86b9d04efec74ef87e8c85374368f6");
    expect(entries).toHaveLength(21);
    expect(entries.filter((entry) => entry.state === "implemented").map((entry) => entry.specifier)).toEqual([
      "@prologue/sdk",
      "@prologue/sdk/agent",
      "@prologue/sdk/app-data",
      "@prologue/sdk/function",
      "@prologue/sdk/host/tauri",
      "@prologue/sdk/model",
      "@prologue/sdk/permissions",
      "@prologue/sdk/session",
      "@prologue/sdk/testing",
      "@prologue/sdk/tool",
    ]);
    expect(entries.filter((entry) => entry.state === "unavailable")).toHaveLength(11);
    expect(entries.find((entry) => entry.specifier === "@prologue/sdk/host/tauri")).toMatchObject({
      environments: ["tauri"], state: "implemented",
    });
    expect(apiEntryPairs(built.apiReport.entrypoints))
      .toEqual(entries.map((entry) => [entry.specifier, entry.state]));
    if (!Array.isArray(built.apiReport.members)) throw new Error("TEST_API_MEMBERS_INVALID");
    const normalizedMembers = built.apiReport.members.map((member: unknown) => {
      if (!isPlainObject(member) || typeof member.specifier !== "string" ||
        typeof member.symbol !== "string" || typeof member.kind !== "string") {
        throw new Error("TEST_API_MEMBER_INVALID");
      }
      return { specifier: member.specifier, symbol: member.symbol, kind: member.kind };
    });
    const hostMembers = normalizedMembers
      .filter((member) => member.specifier === "@prologue/sdk/host/tauri")
      .map((member) => [member.symbol, member.kind] as const);
    expect(hostMembers.some((member) => member[0] === "createTauriHost" && member[1] === "value")).toBe(true);
    expect(normalizedMembers.some((member) =>
      member.specifier === "@prologue/sdk/host/tauri" && member.symbol === "createTauriHost" && member.kind === "value"
    )).toBe(true);
    expect([...parseTarball(await readFile(built.tarballPath)).keys()].some((path) => path.startsWith("package/native/"))).toBe(false);
  }, 60_000);

  it("RC2-04 cross-binds actual TypeScript declarations to the current API producer and rejects an empty mutant", async () => {
    const scratch = await temporaryRoot("prologue-rc-api-");
    const built = await build(scratch, "api");
    const current = await inRepository(() => buildCurrentApiSurface({ repositoryRoot: ROOT }));
    expect(built.apiReport.digest).toBe(current.digest);
    expect(built.apiReport.entrypointPlanDigest).toBe(built.plan.planDigest);
    expect(built.apiReport.declarationGraphDigest).toBe(current.declarationGraphDigest);
    const tar = parseTarball(await readFile(built.tarballPath));
    for (const declaration of declarationRows(built.apiReport.declarations)) {
      const bytes = tar.get(`package/${declaration.path}`);
      expect(bytes).toBeDefined();
      expect(sha256(bytes!)).toBe(declaration.digest);
    }
    const input = await emittedCandidateInput();
    const rootEntry = input.plan.entries[0];
    if (!rootEntry) throw new Error("TEST_ROOT_ENTRY_MISSING");
    const rootSource = rootEntry.generatedSourcePath;
    expect(() => generateApiSurface({
      ...input,
      generatedSources: input.generatedSources.map((source) => source.path === rootSource ? { ...source, bytes: Buffer.alloc(0) } : source),
    })).toThrow("API_INPUT_INVALID");
  }, 60_000);

  it("RC2-05 produces byte-identical tarball, SBOM, manifest, and recipe in isolated roots", async () => {
    const firstRoot = await temporaryRoot("prologue-rc-repro-a-");
    const secondRoot = await temporaryRoot("prologue-rc-repro-b-");
    const first = await build(firstRoot, "first");
    const secondBuildId = "second-cli";
    const secondResult = await runNode([
      join(ROOT, "scripts/build-sdk-rc.mjs"),
      "--scratch", secondRoot,
      "--build-id", secondBuildId,
    ]);
    expect(secondResult.exitCode).toBe(0);
    expect(secondResult.stderr).toBe("");
    const second = objectValue(JSON.parse(secondResult.stdout) as unknown, "TEST_BUILD_PROJECTION_INVALID");
    expect(exactKeys(second, [
      "status", "buildId", "tarballDigest", "sbomDigest", "buildManifestDigest", "cleanConsumerRecipeDigest",
      "entrypointPlanRef", "apiSurfaceReportRef", "rcCandidateLocatorRef",
    ])).toBe(true);
    expect(second).toMatchObject({ status: "verified", buildId: secondBuildId });
    expect(secondResult.stdout).not.toContain(secondRoot);
    const secondStagingRoot = join(secondRoot, "staging", secondBuildId);
    const secondInspectionResult = await runNode([
      join(ROOT, "scripts/release-staging.mjs"),
      "--command", "inspect",
      "--scratch", secondRoot,
      "--build-id", secondBuildId,
    ]);
    expect(secondInspectionResult.exitCode).toBe(0);
    expect(secondInspectionResult.stderr).toBe("");
    const secondInspection = objectValue(
      JSON.parse(secondInspectionResult.stdout) as unknown,
      "TEST_INSPECT_PROJECTION_INVALID",
    );
    expect(exactKeys(secondInspection, [
      "state", "publishable", "eligibleForAuthorization", "reason", "buildId", "packageVersion", "tarballDigest",
      "sbomDigest", "buildManifestDigest", "cleanConsumerRecipeDigest", "entrypointPlanRef", "apiSurfaceReportRef",
      "rcCandidateLocatorRef",
    ])).toBe(true);
    expect(secondInspection).toMatchObject({
      state: "verified",
      eligibleForAuthorization: true,
      publishable: false,
      buildId: secondBuildId,
    });
    expect(secondInspection.entrypointPlanRef).toBe(second.entrypointPlanRef);
    expect(secondInspection.apiSurfaceReportRef).toBe(second.apiSurfaceReportRef);
    expect(secondInspection.rcCandidateLocatorRef).toBe(second.rcCandidateLocatorRef);
    expect(secondInspectionResult.stdout).not.toContain(secondRoot);
    const tarballName = `prologue-sdk-${first.buildManifest.packageVersion}.tgz`;
    for (const [left, right] of [
      [first.tarballPath, join(secondStagingRoot, tarballName)],
      [first.sbomPath, join(secondStagingRoot, "sbom.json")],
      [first.buildManifestPath, join(secondStagingRoot, "build-manifest.json")],
      [first.entrypointPlanPath, join(secondStagingRoot, "entrypoint-plan.json")],
      [first.apiSurfaceReportPath, join(secondStagingRoot, "api-surface-report.json")],
      [first.cleanConsumerRecipePath, join(secondStagingRoot, "clean-consumer-recipe.json")],
      [first.rcCandidateLocatorPath, join(secondStagingRoot, "rc-candidate-locator.json")],
      [first.verifiedPath, join(secondStagingRoot, "VERIFIED")],
    ] as const) {
      if (left === undefined || right === undefined) throw new Error("TEST_BUILD_ARTIFACT_PATH_MISSING");
      expect(await readFile(left)).toEqual(await readFile(right));
    }
    expect(first.tarballDigest).toBe(second.tarballDigest);
    expect(first.sbomDigest).toBe(second.sbomDigest);
    expect(first.buildManifestDigest).toBe(second.buildManifestDigest);
    expect(first.cleanConsumerRecipeDigest).toBe(second.cleanConsumerRecipeDigest);
    expect(first.entrypointPlanRef).toBe(second.entrypointPlanRef);
    expect(first.apiSurfaceReportRef).toBe(second.apiSurfaceReportRef);
    expect(first.rcCandidateLocatorRef).toBe(second.rcCandidateLocatorRef);
    expect((await readdir(first.stagingRoot)).sort(compareText)).toEqual([
      "VERIFIED", "api-surface-report.json", "build-manifest.json", "clean-consumer-recipe.json", "entrypoint-plan.json",
      "rc-candidate-locator.json", "sbom.json", tarballName,
    ].sort(compareText));
    const entrypointPlanBytes = await readFile(first.entrypointPlanPath);
    const apiSurfaceReportBytes = await readFile(first.apiSurfaceReportPath);
    const locatorBytes = await readFile(first.rcCandidateLocatorPath);
    const markerBytes = await readFile(first.verifiedPath);
    expect(entrypointPlanBytes).toEqual(Buffer.from(canonicalJson(first.plan), "utf8"));
    expect(apiSurfaceReportBytes).toEqual(Buffer.from(canonicalJson(first.apiReport), "utf8"));
    expect(entrypointPlanBytes.includes(0x0a)).toBe(false);
    expect(apiSurfaceReportBytes.includes(0x0a)).toBe(false);
    expect(parseApiSurfaceReport(Uint8Array.from(apiSurfaceReportBytes))).toEqual(first.apiReport);
    const locator = parseCandidateLocator(JSON.parse(locatorBytes.toString("utf8")) as unknown);
    expect(locatorBytes.toString("utf8")).toBe(`${canonicalJson(locator)}\n`);
    expect(locator).toEqual({
      schemaVersion: 1,
      packageName: "@prologue/sdk",
      packageVersion: first.buildManifest.packageVersion,
      artifacts: {
        apiSurfaceReport: { path: "api-surface-report.json", byteDigest: first.apiSurfaceReportRef, reportDigest: first.apiReport.digest },
        buildManifest: { path: "build-manifest.json", byteDigest: first.buildManifestDigest },
        cleanConsumerRecipe: { path: "clean-consumer-recipe.json", byteDigest: first.cleanConsumerRecipeDigest },
        entrypointPlan: { path: "entrypoint-plan.json", byteDigest: first.entrypointPlanRef, planDigest: first.plan.planDigest },
        sbom: { path: "sbom.json", byteDigest: first.sbomDigest },
        tarball: { path: tarballName, byteDigest: first.tarballDigest },
      },
    });
    const marker = parseVerifiedMarker(JSON.parse(markerBytes.toString("utf8")) as unknown);
    expect(markerBytes.toString("utf8")).toBe(`${canonicalJson(marker)}\n`);
    expect(marker).toMatchObject({
      schemaVersion: 2,
      entrypointPlanRef: sha256(entrypointPlanBytes),
      apiSurfaceReportRef: sha256(apiSurfaceReportBytes),
      rcCandidateLocatorRef: sha256(locatorBytes),
    });
    const { input: manifestInput, expected: expectedManifest } = syntheticBuildManifestFixture();
    const projectedManifest = createBuildManifest(manifestInput);
    expect(projectedManifest).toStrictEqual(expectedManifest);
    expect(projectedManifest).not.toBe(manifestInput);
    expect(exactKeys(projectedManifest, [
      "schemaVersion", "packageName", "packageVersion", "sourceRevision", "toolchainDigest", "entrypointPlanDigest",
      "declarationGraphDigest", "apiReportDigest", "integrityReportDigest", "tarballDigest", "sbomRef",
    ])).toBe(true);
    expect(Object.hasOwn(projectedManifest, "sourceInputDigests")).toBe(false);
    expect(Object.hasOwn(projectedManifest, "toolchain")).toBe(false);
    const projectedTarballDigest = projectedManifest.tarballDigest;
    manifestInput.tarballDigest = fixedDigest("9");
    (manifestInput.toolchain as UnknownRecord).node = "0.0.0";
    expect(projectedManifest.tarballDigest).toBe(projectedTarballDigest);
    expect(projectedManifest).toStrictEqual(expectedManifest);
    const tarPaths = [...parseTarball(await readFile(first.tarballPath)).keys()].sort(compareText);
    expect(tarPaths).toEqual(expectedTarPaths(first.plan));
    expect(tarPaths).toHaveLength(623);
    expect(tarPaths.filter((path) => path.endsWith(".d.ts"))).toHaveLength(31);
    expect(tarPaths.some((path) => path.endsWith(".map") || path.startsWith("package/native/"))).toBe(false);
    const sbom = objectValue(await readJson(first.sbomPath), "TEST_SBOM_INVALID");
    const sbomFiles = (sbom.files as Array<{ path: string }>).map((row) => `package/${row.path}`).sort(compareText);
    expect(sbomFiles).toEqual(tarPaths);
    const sourceRows = sbom.sourceInputDigests as Array<{ path: string; digest: string }>;
    expect(sourceRows).toHaveLength(1_140);
    expect(sourceRows.map((row) => row.path)).toEqual(sourceRows.map((row) => row.path).sort(compareText));
    expect(new Set(sourceRows.map((row) => row.path)).size).toBe(sourceRows.length);
    expect(sourceRows.some((row) => row.path.startsWith("/") || row.path.includes(ROOT))).toBe(false);
    expect(sourceRows.map((row) => row.path)).toEqual(expect.arrayContaining([
      "build-input/sdk-src-head-tree.v1",
      "packages/sdk/package.json",
      "packages/sdk/src/composition/m2-runtime.ts",
      "toolchain/typescript/5.9.3/lib/lib.es2024.d.ts",
      "toolchain/typescript/5.9.3/lib/lib.dom.d.ts",
      "toolchain/typescript/5.9.3/lib/lib.dom.iterable.d.ts",
      "toolchain/tauri-api/2.11.1/package.json",
      "toolchain/tauri-api/2.11.1/core.d.ts",
    ]));
  }, 180_000);

  it("RC2-06 runs the current scanner against the real staged tarball and binds its digest", async () => {
    const scratch = await temporaryRoot("prologue-rc-integrity-");
    const built = await build(scratch, "integrity");
    const report = await inspectPackage({ tarballPath: built.tarballPath, vendorRegistryPath: VENDOR_PATH, dependencyPolicyPath: POLICY_PATH });
    expect(report).toMatchObject({ schemaVersion: 1, passed: true, truncated: false, findings: [], tarballDigest: built.tarballDigest });
    const integrityDigest = sha256(canonicalJson(report));
    const sbom = objectValue(await readJson(built.sbomPath), "TEST_SBOM_INVALID");
    expect(sbom.integrityReportDigest).toBe(integrityDigest);
    expect(built.buildManifest.integrityReportDigest).toBe(integrityDigest);
  }, 60_000);

  it("RC2-07 rejects missing, mixed, and schema-1 manifest identities without VERIFIED output", async () => {
    const { input: manifestInput, expected: expectedManifest } = syntheticBuildManifestFixture();
    expect(createBuildManifest(clone(manifestInput))).toStrictEqual(expectedManifest);
    for (const variant of ["missing-identity", "schema-1"] as const) {
      const mutantScratch = await temporaryRoot(`prologue-rc-manifest-${variant}-`);
      const buildId = `manifest-${variant}`;
      await expectRejected(inRepository(() => buildSdkRcManifestMutationForTest({
        scratchRoot: mutantScratch,
        buildId,
        variant,
      })), "PROVENANCE_INCOMPLETE");
      const mutantStaging = join(mutantScratch, "staging", buildId);
      const durableManifest = objectValue(await readJson(join(mutantStaging, "build-manifest.json")), "TEST_MUTANT_MANIFEST_INVALID");
      if (variant === "missing-identity") expect(Object.hasOwn(durableManifest, "apiReportDigest")).toBe(false);
      else expect(durableManifest.schemaVersion).toBe(1);
      await expect(lstat(join(mutantStaging, "VERIFIED"))).rejects.toMatchObject({ code: "ENOENT" });
      expect(await inspectStaging({ scratchRoot: mutantScratch, buildId })).toMatchObject({
        eligibleForAuthorization: false,
        publishable: false,
      });
    }
    const artifactMutations = [
      "plan-missing", "plan-extra", "plan-old-schema", "report-mixed-semantic", "report-byte-ref",
      "locator-missing", "locator-extra", "locator-old-schema", "locator-byte-ref",
    ] as const;
    for (const variant of artifactMutations) {
      const mutantScratch = await temporaryRoot(`prologue-rc-artifact-${variant}-`);
      const buildId = `artifact-${variant}`;
      await expectRejected(inRepository(() => buildSdkRcManifestMutationForTest({
        scratchRoot: mutantScratch,
        buildId,
        variant,
      })), "PROVENANCE_INCOMPLETE");
      const mutantStaging = join(mutantScratch, "staging", buildId);
      const target = variant.startsWith("plan-") ? "entrypoint-plan.json"
        : variant.startsWith("report-") ? "api-surface-report.json"
          : "rc-candidate-locator.json";
      expect((await lstat(join(mutantStaging, target))).isFile()).toBe(true);
      await expect(lstat(join(mutantStaging, "VERIFIED"))).rejects.toMatchObject({ code: "ENOENT" });
      expect(await inspectStaging({ scratchRoot: mutantScratch, buildId })).toMatchObject({
        eligibleForAuthorization: false,
        publishable: false,
      });
    }

    const scratch = await temporaryRoot("prologue-rc-manifest-");
    const built = await build(scratch, "manifest");
    const manifest = built.buildManifest;
    expectThrown(() => createBuildManifest(expectedManifest), "BUILD_INPUT_INVALID");
    expectThrown(() => createBuildManifest({ ...clone(expectedManifest), schemaVersion: 1 }), "BUILD_INPUT_INVALID");
    const { apiReportDigest: omittedApiReportDigest, ...missingIdentity } = clone(manifestInput);
    expect(omittedApiReportDigest).toBe(expectedManifest.apiReportDigest);
    expectThrown(() => createBuildManifest(missingIdentity), "BUILD_INPUT_INVALID");
    expectThrown(() => createBuildManifest({ ...clone(manifestInput), extra: true }), "BUILD_INPUT_INVALID");
    expectThrown(() => createBuildManifest({ ...clone(manifestInput), schemaVersion: 2 }), "BUILD_INPUT_INVALID");
    expectThrown(() => createBuildManifest({ ...clone(manifestInput), apiReportDigest: "not-a-digest" }), "PROVENANCE_INCOMPLETE");
    expectThrown(() => createBuildManifest({
      ...clone(manifestInput),
      sourceInputDigests: [...manifestInput.sourceInputDigests].reverse(),
    }), "BUILD_INPUT_INVALID");
    expectThrown(() => createBuildManifest({
      ...clone(manifestInput),
      sourceInputDigests: manifestInput.sourceInputDigests.map((row, index) => index === 0 ? { ...row, extra: true } : row),
    }), "BUILD_INPUT_INVALID");
    expectThrown(() => createBuildManifest({ ...clone(manifestInput), toolchainDigest: fixedDigest("8") }), "BUILD_INPUT_INVALID");
    expectThrown(() => createBuildManifest({
      ...clone(manifestInput),
      toolchain: { ...manifestInput.toolchain, node: "0.0.0" },
    }), "BUILD_INPUT_INVALID");

    // Keep the staged tarball/SBOM bindings coherent so this passes the
    // marker/byte prefilter and is rejected only by current-candidate
    // reconstruction.
    const alteredManifestBytes = Buffer.from(`${canonicalJson({ ...clone(manifest), apiReportDigest: fixedDigest("f") })}\n`, "utf8");
    const marker = parseVerifiedMarker(await readJson(built.verifiedPath));
    const locator = parseCandidateLocator(await readJson(built.rcCandidateLocatorPath));
    marker.buildManifestDigest = sha256(alteredManifestBytes);
    locator.artifacts.buildManifest.byteDigest = marker.buildManifestDigest;
    const alteredLocatorBytes = Buffer.from(`${canonicalJson(locator)}\n`, "utf8");
    marker.rcCandidateLocatorRef = sha256(alteredLocatorBytes);
    await writeFile(built.buildManifestPath, alteredManifestBytes);
    await writeFile(built.rcCandidateLocatorPath, alteredLocatorBytes);
    await writeFile(built.verifiedPath, `${canonicalJson(marker)}\n`, "utf8");
    expect(await inspectStaging({ scratchRoot: scratch, buildId: built.buildId })).toMatchObject({
      state: "quarantined",
      reason: "tampered",
      eligibleForAuthorization: false,
      publishable: false,
    });
  }, 240_000);

  it("RC2-08 rejects unsafe scratch roots and build ids before durable staging", async () => {
    const empty = await temporaryRoot("prologue-rc-unsafe-");
    await expectRejected(build(empty, "../../escape"), "BUILD_INPUT_INVALID");
    expect(await readdir(empty)).toEqual([]);
    await expectRejected(inRepository(() => buildSdkRc({ scratchRoot: ROOT, buildId: "repo" })), "STAGING_INCOMPLETE");
    const nonempty = await temporaryRoot("prologue-rc-nonempty-");
    await writeFile(join(nonempty, "foreign"), "foreign", "utf8");
    await expectRejected(build(nonempty, "nonempty"), "STAGING_INCOMPLETE");
    expect(await readdir(nonempty)).toEqual(["foreign"]);
    const target = await temporaryRoot("prologue-rc-symlink-target-");
    const parent = await temporaryRoot("prologue-rc-symlink-parent-");
    const alias = join(parent, "scratch-link");
    await symlink(target, alias);
    await expectRejected(build(alias, "symlink"), "STAGING_INCOMPLETE");
    const file = join(parent, "not-a-directory");
    await writeFile(file, "not-a-directory", "utf8");
    await expectRejected(build(file, "special"), "STAGING_INCOMPLETE");
  });

  it("RC2-09 leaves cancel, timeout, and every crash window non-publishable then rebuilds deterministically", async () => {
    const schedule = await readCrashSchedule();
    expect(schedule.crashPoints).toEqual(CRASH_POINTS);
    const cleanRoot = await temporaryRoot("prologue-rc-crash-clean-");
    const clean = await build(cleanRoot, "clean");
    for (const code of ["cancel", "timeout"] as const) {
      const scratch = await temporaryRoot(`prologue-rc-${code}-`);
      const controller = new AbortController();
      controller.abort();
      await expectRejected(build(scratch, code, { abort: { signal: controller.signal, code } }), "STAGING_INCOMPLETE");
      expect(await inspectStaging({ scratchRoot: scratch, buildId: code })).toMatchObject(schedule.oracle.afterCrash);
    }
    const executedCrashPoints = new Set<CrashPoint>();
    for (const point of schedule.crashPoints) {
      executedCrashPoints.add(point);
      const scratch = await temporaryRoot(`prologue-rc-crash-${point}-`);
      const buildId = `crash-${point}`;
      await expectRejected(build(scratch, buildId, { faultAt: point }), "STAGING_INCOMPLETE");
      expect(await inspectStaging({ scratchRoot: scratch, buildId })).toMatchObject(schedule.oracle.afterCrash);
      const recovered = await build(scratch, `recovered-${point}`);
      expect(recovered.status).toBe(schedule.oracle.afterSuccessfulRebuild.status);
      expect(schedule.oracle.afterSuccessfulRebuild.byteIdenticalTarball).toBe(true);
      expect(recovered.tarballDigest).toBe(clean.tarballDigest);
      expect(recovered.cleanConsumerRecipeDigest).toBe(clean.cleanConsumerRecipeDigest);
      expect(recovered.entrypointPlanRef).toBe(clean.entrypointPlanRef);
      expect(recovered.apiSurfaceReportRef).toBe(clean.apiSurfaceReportRef);
      expect(recovered.rcCandidateLocatorRef).toBe(clean.rcCandidateLocatorRef);
    }
    expect([...executedCrashPoints]).toEqual([...CRASH_POINTS]);
  }, 360_000);

  it("RC2-10 quarantines all tampered staged artifacts and rejects authorization", async () => {
    const schedule = await readCrashSchedule();
    const targets: Array<TamperTarget | "extra-entry"> = [...schedule.tamperTargets, "extra-entry"];
    const executedTamperTargets = new Set<TamperTarget>();
    for (const target of targets) {
      if (target !== "extra-entry") executedTamperTargets.add(target);
      const scratch = await temporaryRoot(`prologue-rc-tamper-${target}-`);
      const built = await build(scratch, `tamper-${target}`);
      const verified = await inspectStaging({ scratchRoot: scratch, buildId: built.buildId });
      expect(verified).toMatchObject({
        state: "verified",
        reason: "verified",
        eligibleForAuthorization: true,
        publishable: false,
      });
      const input = leaseInput(scratch, verified, `holder-${target}`);
      const held = await acquirePublishLease(input);
      const path = target === "tarball" ? built.tarballPath
        : target === "sbom" ? built.sbomPath
          : target === "manifest" ? built.buildManifestPath
            : target === "entrypoint-plan" ? built.entrypointPlanPath
              : target === "api-surface-report" ? built.apiSurfaceReportPath
                : target === "recipe" ? built.cleanConsumerRecipePath
                  : target === "candidate-locator" ? built.rcCandidateLocatorPath
                    : target === "verified-marker" ? built.verifiedPath
                      : join(built.stagingRoot, "unexpected");
      await appendFile(path, "x", "utf8");
      const inspection = await inspectStaging({ scratchRoot: scratch, buildId: built.buildId });
      expect(inspection).toMatchObject(schedule.oracle.afterTamper);
      expect(inspection.state).toBe("quarantined");
      await expectRejected(advanceReleaseFence({
        scratchRoot: scratch,
        packageVersion: input.packageVersion,
        buildId: input.buildId,
        holderId: input.holderId,
        expectedLeaseDigest: held.leaseDigest,
      }), "STAGING_INCOMPLETE");
    }
    expect([...executedTamperTargets]).toEqual([...TAMPER_TARGETS]);
    const swapScratch = await temporaryRoot("prologue-rc-tamper-same-bytes-");
    const swapBuild = await build(swapScratch, "tamper-same-bytes");
    const replacement = `${swapScratch}-same-bytes-source`;
    temporaryRoots.push(replacement);
    await writeFile(replacement, await readFile(swapBuild.tarballPath));
    const emitterParent = await realpath(tmpdir());
    let swapInspectionPromise: ReturnType<typeof inspectStaging> | undefined;
    let swapInspection: Awaited<ReturnType<typeof inspectStaging>> | undefined;
    try {
      const emitterCreation = waitForEmitterCreation(emitterParent);
      swapInspectionPromise = inspectStaging({ scratchRoot: swapScratch, buildId: swapBuild.buildId });
      await emitterCreation;
      await rename(replacement, swapBuild.tarballPath);
      swapInspection = await swapInspectionPromise;
    } finally {
      if (swapInspectionPromise) await Promise.allSettled([swapInspectionPromise]);
    }
    expect(swapInspection).toMatchObject({ eligibleForAuthorization: false, publishable: false });
  }, 480_000);

  it("RC2-11 grants exactly one of twelve concurrent holders and makes the winner retry idempotent", async () => {
    const scratch = await temporaryRoot("prologue-rc-lease-race-");
    const built = await build(scratch, "lease-race");
    const inspection = await inspectStaging({ scratchRoot: scratch, buildId: built.buildId });
    const outcomes = await Promise.allSettled(Array.from({ length: 12 }, (_, index) =>
      acquirePublishLease(leaseInput(scratch, inspection, `holder-${index + 1}`)),
    ));
    const winners = outcomes.filter((outcome): outcome is PromiseFulfilledResult<Lease> => outcome.status === "fulfilled");
    expect(winners).toHaveLength(1);
    for (const outcome of outcomes.filter((result): result is PromiseRejectedResult => result.status === "rejected")) {
      stableError(outcome.reason, "RELEASE_VERSION_CONFLICT");
    }
    const winner = winners[0]!.value;
    expect(await acquirePublishLease(leaseInput(scratch, inspection, winner.holderId))).toEqual(winner);
  }, 120_000);

  it("RC2-12 advances the CAS fence once and never reopens authorized, released, quarantined, or corrupt leases", async () => {
    const authorizedRoot = await temporaryRoot("prologue-rc-authorized-");
    const authorizedBuild = await build(authorizedRoot, "authorized");
    const authorizedInspection = await inspectStaging({ scratchRoot: authorizedRoot, buildId: authorizedBuild.buildId });
    const authorizedInput = leaseInput(authorizedRoot, authorizedInspection, "authorized-holder");
    const held = await acquirePublishLease(authorizedInput);
    const authorized = await advanceReleaseFence({
      scratchRoot: authorizedRoot, packageVersion: authorizedInput.packageVersion, buildId: authorizedInput.buildId,
      holderId: authorizedInput.holderId, expectedLeaseDigest: held.leaseDigest,
    });
    expect(authorized).toMatchObject({ state: "publish_authorized", fence: 2 });
    await expectRejected(advanceReleaseFence({
      scratchRoot: authorizedRoot, packageVersion: authorizedInput.packageVersion, buildId: authorizedInput.buildId,
      holderId: authorizedInput.holderId, expectedLeaseDigest: held.leaseDigest,
    }), "RELEASE_VERSION_CONFLICT");
    await expectRejected(acquirePublishLease(authorizedInput), "RELEASE_VERSION_CONFLICT");
    await expectRejected(releaseLease({
      scratchRoot: authorizedRoot, packageVersion: authorizedInput.packageVersion, buildId: authorizedInput.buildId,
      holderId: authorizedInput.holderId, expectedLeaseDigest: authorized.leaseDigest,
    }), "RELEASE_VERSION_CONFLICT");

    const releasedRoot = await temporaryRoot("prologue-rc-released-");
    const releasedBuild = await build(releasedRoot, "released");
    const releasedInspection = await inspectStaging({ scratchRoot: releasedRoot, buildId: releasedBuild.buildId });
    const releasedInput = leaseInput(releasedRoot, releasedInspection, "released-holder");
    const releasedHeld = await acquirePublishLease(releasedInput);
    const released = await releaseLease({
      scratchRoot: releasedRoot, packageVersion: releasedInput.packageVersion, buildId: releasedInput.buildId,
      holderId: releasedInput.holderId, expectedLeaseDigest: releasedHeld.leaseDigest,
    });
    expect(released).toMatchObject({ state: "released", fence: 2, released: true });
    await expectRejected(acquirePublishLease(releasedInput), "RELEASE_VERSION_CONFLICT");

    const terminalRoot = await temporaryRoot("prologue-rc-terminal-");
    const terminalBuild = await build(terminalRoot, "terminal");
    const terminalInspection = await inspectStaging({ scratchRoot: terminalRoot, buildId: terminalBuild.buildId });
    const terminalInput = leaseInput(terminalRoot, terminalInspection, "terminal-holder");
    const terminalHeld = await acquirePublishLease(terminalInput);
    await writeFile(leasePath(terminalRoot, terminalHeld), `${canonicalJson(quarantinedLease(terminalHeld))}\n`, "utf8");
    await expectRejected(acquirePublishLease(terminalInput), "RELEASE_VERSION_CONFLICT");
    await writeFile(leasePath(terminalRoot, terminalHeld), "{}\n", "utf8");
    await expectRejected(acquirePublishLease(terminalInput), "RELEASE_VERSION_CONFLICT");
    await expectRejected(releaseLease({
      scratchRoot: terminalRoot, packageVersion: terminalInput.packageVersion, buildId: terminalInput.buildId,
      holderId: terminalInput.holderId, expectedLeaseDigest: terminalHeld.leaseDigest,
    }), "RELEASE_VERSION_CONFLICT");
  }, 180_000);

  it("RC2-13 preserves the static handoff spec and rejects recipe identity, declaration, member, and digest mutations", async () => {
    const fixture = parseCleanConsumerFixture(await readJson(CLEAN_CONSUMER_FIXTURE_PATH));
    expect(exactKeys(fixture, ["schemaVersion", "fixtureId", "harnessEnvironment", "network", "dependencySubstitution", "files", "entrypointExpectations"])).toBe(true);
    expect(fixture).toMatchObject({ schemaVersion: 1, fixtureId: "FX-ITEM-01-006", harnessEnvironment: "node", network: "disabled" });
    expect(Object.keys(fixture.files).sort(compareText)).toEqual(["package.json", "src/index.ts", "tsconfig.json"]);
    expect(fixture.entrypointExpectations).toHaveLength(21);
    expect(fixture.entrypointExpectations.map((entry) => entry.specifier)).toEqual(
      [...fixture.entrypointExpectations].map((entry) => entry.specifier).sort(compareText),
    );
    const scratch = await temporaryRoot("prologue-rc-recipe-");
    const built = await build(scratch, "recipe");
    const original = await readFile(built.cleanConsumerRecipePath);
    const originalMarker = await readFile(built.verifiedPath);
    const originalLocator = await readFile(built.rcCandidateLocatorPath);
    const recipe = parseCleanConsumerRecipe(JSON.parse(original.toString("utf8")) as unknown);
    const locator = parseCandidateLocator(JSON.parse(originalLocator.toString("utf8")) as unknown);
    const durablePlan = objectValue(await readJson(built.entrypointPlanPath), "TEST_DURABLE_PLAN_INVALID");
    const durableReport = objectValue(await readJson(built.apiSurfaceReportPath), "TEST_DURABLE_REPORT_INVALID");
    expect(exactKeys(recipe, [
      "schemaVersion", "fixtureId", "packageName", "harnessEnvironment", "network", "candidate", "dependencySubstitution", "files", "entries", "recipeDigest",
    ])).toBe(true);
    expect(recipe.entries).toHaveLength(21);
    expect(recipe.candidate).toEqual({
      packageVersion: durablePlan.packageVersion,
      buildManifestDigest: built.buildManifestDigest,
      apiReportDigest: durableReport.digest,
      entrypointPlanDigest: durablePlan.planDigest,
      tarballDigest: built.tarballDigest,
    });
    expect(locator.packageVersion).toBe(recipe.candidate.packageVersion);
    expect(locator.artifacts).toEqual({
      apiSurfaceReport: { path: "api-surface-report.json", byteDigest: built.apiSurfaceReportRef, reportDigest: recipe.candidate.apiReportDigest },
      buildManifest: { path: "build-manifest.json", byteDigest: recipe.candidate.buildManifestDigest },
      cleanConsumerRecipe: { path: "clean-consumer-recipe.json", byteDigest: built.cleanConsumerRecipeDigest },
      entrypointPlan: { path: "entrypoint-plan.json", byteDigest: built.entrypointPlanRef, planDigest: recipe.candidate.entrypointPlanDigest },
      sbom: { path: "sbom.json", byteDigest: built.sbomDigest },
      tarball: { path: `prologue-sdk-${recipe.candidate.packageVersion}.tgz`, byteDigest: recipe.candidate.tarballDigest },
    });
    expect(recipe.entries.map((entry) => [entry.specifier, entry.plannedState, entry.declarationDigest, entry.memberCount]))
      .toEqual((durableReport.entrypoints as Array<UnknownRecord>).map((entry) => [
        entry.specifier, entry.state, entry.declarationDigest, entry.memberCount,
      ]));
    const firstEntry = (value: CleanConsumerRecipe) => value.entries[0] ?? testInvalid("TEST_RECIPE_ENTRY_MISSING");
    const mutations: Array<{ recomputeRecipeDigest: boolean; mutate: (value: CleanConsumerRecipe) => void }> = [
      { recomputeRecipeDigest: true, mutate: (value) => { value.candidate.packageVersion = "0.0.0"; } },
      { recomputeRecipeDigest: true, mutate: (value) => { value.candidate.buildManifestDigest = fixedDigest("a"); } },
      { recomputeRecipeDigest: true, mutate: (value) => { value.candidate.apiReportDigest = fixedDigest("b"); } },
      { recomputeRecipeDigest: true, mutate: (value) => { value.candidate.entrypointPlanDigest = fixedDigest("c"); } },
      { recomputeRecipeDigest: true, mutate: (value) => { value.candidate.tarballDigest = fixedDigest("d"); } },
      { recomputeRecipeDigest: true, mutate: (value) => { firstEntry(value).declarationDigest = fixedDigest("e"); } },
      { recomputeRecipeDigest: true, mutate: (value) => { firstEntry(value).memberCount += 1; } },
      { recomputeRecipeDigest: false, mutate: (value) => { value.recipeDigest = fixedDigest("f"); } },
    ];
    for (const { recomputeRecipeDigest, mutate } of mutations) {
      const altered = clone(recipe);
      mutate(altered);
      if (recomputeRecipeDigest) {
        const { recipeDigest: previousDigest, ...withoutDigest } = altered;
        expect(previousDigest).toMatch(/^sha256:/u);
        altered.recipeDigest = sha256(`prologue-clean-consumer-recipe-v2\0${canonicalJson(withoutDigest)}`);
      }
      const alteredBytes = Buffer.from(`${canonicalJson(altered)}\n`, "utf8");
      const marker = parseVerifiedMarker(JSON.parse(originalMarker.toString("utf8")) as unknown);
      marker.cleanConsumerRecipeDigest = sha256(alteredBytes);
      const alteredLocator = clone(locator);
      alteredLocator.artifacts.cleanConsumerRecipe.byteDigest = marker.cleanConsumerRecipeDigest;
      const alteredLocatorBytes = Buffer.from(`${canonicalJson(alteredLocator)}\n`, "utf8");
      marker.rcCandidateLocatorRef = sha256(alteredLocatorBytes);
      await writeFile(built.cleanConsumerRecipePath, alteredBytes);
      await writeFile(built.rcCandidateLocatorPath, alteredLocatorBytes);
      await writeFile(built.verifiedPath, `${canonicalJson(marker)}\n`, "utf8");
      const inspection = await inspectStaging({ scratchRoot: scratch, buildId: built.buildId });
      expect(inspection).toMatchObject({ state: "quarantined", reason: "tampered", eligibleForAuthorization: false, publishable: false });
      await writeFile(built.cleanConsumerRecipePath, original);
      await writeFile(built.rcCandidateLocatorPath, originalLocator);
      await writeFile(built.verifiedPath, originalMarker);
    }
  }, 180_000);

  it("RC2-14 redacts hostile inputs, errors, paths, and write failures behind stable codes", async () => {
    const { input: manifestInput, expected: expectedManifest } = syntheticBuildManifestFixture();
    expect(createBuildManifest(clone(manifestInput))).toStrictEqual(expectedManifest);
    const proxy = new Proxy({}, { ownKeys: () => { throw new Error(SECRET); } });
    await expectRejected(buildSdkRc(proxy), "BUILD_INPUT_INVALID");
    await expectRejected(inspectStaging(proxy), "STAGING_INCOMPLETE");
    expectThrown(() => createBuildManifest(proxy), "BUILD_INPUT_INVALID");
    const accessorInput = clone(manifestInput);
    Object.defineProperty(accessorInput, "tarballDigest", { enumerable: true, get: () => { throw new Error(SECRET); } });
    expectThrown(() => createBuildManifest(accessorInput), "BUILD_INPUT_INVALID");
    expectThrown(() => createBuildManifest({ ...clone(manifestInput), [Symbol("extra")]: true }), "BUILD_INPUT_INVALID");
    const revokedManifestInput = Proxy.revocable(manifestInput, {});
    revokedManifestInput.revoke();
    expectThrown(() => createBuildManifest(revokedManifestInput.proxy), "BUILD_INPUT_INVALID");
    const priorBuildError = new BuildError("PROVENANCE_INCOMPLETE");
    const injectedBuildError = await expectRejected(buildSdkRc(new Proxy({}, {
      ownKeys: () => { throw priorBuildError; },
    })), "BUILD_INPUT_INVALID");
    expect(injectedBuildError).not.toBe(priorBuildError);
    const injectedManifestError = expectThrown(() => createBuildManifest(new Proxy({}, {
      ownKeys: () => { throw priorBuildError; },
    })), "BUILD_INPUT_INVALID");
    expect(injectedManifestError).not.toBe(priorBuildError);
    const priorReleaseError = new ReleaseError("RELEASE_VERSION_CONFLICT");
    const injectedReleaseError = await expectRejected(inspectStaging(new Proxy({}, {
      ownKeys: () => { throw priorReleaseError; },
    })), "STAGING_INCOMPLETE");
    expect(injectedReleaseError).not.toBe(priorReleaseError);
    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    await expectRejected(buildSdkRc(revoked.proxy), "BUILD_INPUT_INVALID");
    await expectRejected(inspectStaging(revoked.proxy), "STAGING_INCOMPLETE");
    const revokedBuildError = Proxy.revocable(new BuildError("PROVENANCE_INCOMPLETE"), {});
    const revokedBuildErrorProxy = revokedBuildError.proxy;
    revokedBuildError.revoke();
    const reissuedRevokedBuildError = await expectRejected(buildSdkRc(new Proxy({}, {
      ownKeys: () => { throw revokedBuildErrorProxy; },
    })), "BUILD_INPUT_INVALID");
    expect(Object.is(reissuedRevokedBuildError, revokedBuildErrorProxy)).toBe(false);
    const revokedReleaseError = Proxy.revocable(new ReleaseError("RELEASE_VERSION_CONFLICT"), {});
    const revokedReleaseErrorProxy = revokedReleaseError.proxy;
    revokedReleaseError.revoke();
    const reissuedRevokedReleaseError = await expectRejected(inspectStaging(new Proxy({}, {
      ownKeys: () => { throw revokedReleaseErrorProxy; },
    })), "STAGING_INCOMPLETE");
    expect(Object.is(reissuedRevokedReleaseError, revokedReleaseErrorProxy)).toBe(false);
    await expectRejected(inRepository(() => buildSdkRc({ scratchRoot: "/definitely/not/a/real/path", buildId: SECRET })), "STAGING_INCOMPLETE");
    const scratch = await temporaryRoot("prologue-rc-write-failure-");
    const staging = join(scratch, "staging");
    await mkdir(staging);
    await chmod(staging, 0o500);
    try {
      await expectRejected(build(scratch, "write-failure"), "STAGING_INCOMPLETE");
    } finally {
      await chmod(staging, 0o700);
    }
    const rejectAsyncWrites = [
      "const rejectWrite = (...args) => {",
      "  const callback = args.findLast((entry) => typeof entry === 'function');",
      "  queueMicrotask(() => callback?.(new Error('async-stream-failure')));",
      "  return false;",
      "};",
      "process.stdout.write = rejectWrite;",
      "process.stderr.write = rejectWrite;",
    ].join("\n");
    const releaseAsyncWriteFailure = await runNode([
      "--import",
      `data:text/javascript,${encodeURIComponent(rejectAsyncWrites)}`,
      join(ROOT, "scripts/release-staging.mjs"),
      "--help",
    ]);
    expect(releaseAsyncWriteFailure).toEqual({ exitCode: 1, stdout: "", stderr: "" });
    const cliScratch = await temporaryRoot("prologue-rc-cli-write-failure-");
    const buildAsyncWriteFailure = await runNode([
      "--import",
      `data:text/javascript,${encodeURIComponent(rejectAsyncWrites)}`,
      join(ROOT, "scripts/build-sdk-rc.mjs"),
      "--scratch",
      cliScratch,
      "--build-id",
      "async-write-failure",
    ]);
    expect(buildAsyncWriteFailure).toEqual({ exitCode: 1, stdout: "", stderr: "" });
    stableError(new BuildError("BUILD_INPUT_INVALID"), "BUILD_INPUT_INVALID");
    stableError(new ReleaseError("RELEASE_VERSION_CONFLICT"), "RELEASE_VERSION_CONFLICT");
  }, 60_000);
});
