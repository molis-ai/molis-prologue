import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  access,
  appendFile,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import {
  allocateScratchRoot,
  buildSdkRc,
  BuildError,
  createBuildManifest,
  validateApiReportIdentity,
  validateBuildInputReceipt,
} from "../../../../scripts/build-sdk-rc.mjs";
import { inspectPackage } from "../../../../scripts/check-package-integrity.mjs";
import {
  acquirePublishLease,
  advanceReleaseFence,
  inspectStaging,
  releaseLease,
  ReleaseError,
} from "../../../../scripts/release-staging.mjs";
import { verifyBuildInput } from "../../../../scripts/verify-toolchain-bootstrap.mjs";

const execFileAsync = promisify(execFile);
const ROOT = resolve(import.meta.dirname, "../../../../");
const EXPORT_MANIFEST = resolve(ROOT, "packages/sdk/test/fixtures/item-01/export-manifest.v2.json");
const CLEAN_CONSUMER_FIXTURE = resolve(ROOT, "packages/sdk/test/fixtures/item-01/clean-consumer-v1.bundle.json");
const RELEASE_CRASH_FIXTURE = resolve(ROOT, "packages/sdk/test/fixtures/item-01/release-crash-v1.json");

const temporaryDirectories: string[] = [];

type RuntimeEnvironment = "node" | "browser" | "tauri";

type ExportEntry = {
  specifier: string;
  importPath: string;
  typesPath: string;
  environments: RuntimeEnvironment[];
};

type ExportManifest = {
  schemaVersion: 2;
  packageName: "@prologue/sdk";
  exports: ExportEntry[];
};

type CleanConsumerFixture = {
  schemaVersion: 1;
  fixtureId: "FX-ITEM-01-006";
  dependencySubstitution: {
    packageName: "@prologue/sdk";
    packageManifestSpec: "file:./vendor/prologue-sdk.tgz";
    tarballRelativeRef: "vendor/prologue-sdk.tgz";
  };
  files: Record<"package.json" | "tsconfig.json" | "src/typecheck.ts" | "src/run.mjs", string>;
  oracle: {
    allSpecifiers: string[];
    nodeSpecifiers: string[];
    tauriOnlySpecifier: "@prologue/sdk/host/tauri";
    network: "disabled";
    prohibits: string[];
  };
};

type CrashFixture = {
  schemaVersion: 1;
  fixtureId: "FX-ITEM-01-008";
  crashPoints: Array<"pack" | "sbom" | "manifest" | "complete">;
  tamperTargets: Array<"tarball" | "sbom" | "manifest" | "marker-only">;
  oracle: {
    afterCrash: { eligibleForAuthorization: false; publishable: false };
    afterTamper: { eligibleForAuthorization: false; publishable: false };
    afterSuccessfulRebuild: { status: "verified"; byteIdenticalTarball: true };
  };
};

type BootstrapReceipt = {
  schemaVersion: 1;
  status: "passed";
  sourceRevision: string;
  sourceInputDigests: Array<{ path: string; digest: string }>;
  toolchain: Record<string, string>;
  toolchainDigest: string;
  buildInputDigest: string;
};

type LeaseRecord = {
  schemaVersion: 1;
  packageName: "@prologue/sdk";
  packageVersion: string;
  tarballDigest: string;
  sbomDigest: string;
  buildManifestDigest: string;
  buildId: string;
  holderId: string;
  state: "held" | "publish_authorized" | "released" | "quarantined";
  fence: number;
  leaseDigest: string;
};

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map(async (directory) => {
      await rm(directory, { force: true, recursive: true });
    }),
  );
});

function compareText(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hasExactKeys(value: unknown, expected: readonly string[]) {
  return isPlainObject(value) &&
    Object.keys(value).sort(compareText).join("\0") === [...expected].sort(compareText).join("\0");
}

function requireFixture(condition: unknown, code: string): asserts condition {
  if (!condition) {
    throw new Error(code);
  }
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("TEST_CANONICAL_JSON_INVALID");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  if (!isPlainObject(value)) throw new Error("TEST_CANONICAL_JSON_INVALID");
  return `{${Object.keys(value).sort(compareText).map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

function sha256(value: string | Uint8Array) {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

function fixedDigest(letter: string) {
  return `sha256:${letter.repeat(64)}`;
}

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, "utf8")) as T;
}

async function freshTemporaryDirectory(prefix: string) {
  const directory = await mkdtemp(join(tmpdir(), prefix));
  temporaryDirectories.push(directory);
  return directory;
}

async function fromRepository<T>(operation: () => Promise<T>): Promise<T> {
  const previous = process.cwd();
  process.chdir(ROOT);
  try {
    return await operation();
  } finally {
    process.chdir(previous);
  }
}

async function build(scratchRoot: string, buildId: string, crashBefore?: CrashFixture["crashPoints"][number]) {
  return fromRepository(() => buildSdkRc({ scratchRoot, buildId, crashBefore }));
}

function expectedTarEntries(entries: readonly ExportEntry[]) {
  return [
    "package/package.json",
    ...entries.flatMap((entry) => [
      `package/${entry.importPath.slice(2)}`,
      `package/${entry.typesPath.slice(2)}`,
    ]),
  ].sort(compareText);
}

function assertSafeVirtualRef(ref: string) {
  requireFixture(
    ref.length > 0 &&
      !ref.includes("\\") &&
      !ref.includes("\0") &&
      !ref.startsWith("/") &&
      !/^[A-Za-z]:/.test(ref) &&
      ref.split("/").every((part) => part.length > 0 && part !== "." && part !== ".."),
    "CLEAN_CONSUMER_FIXTURE_PATH_INVALID",
  );
}

function validateCleanConsumerFixture(value: unknown, exports: readonly ExportEntry[]): asserts value is CleanConsumerFixture {
  requireFixture(isPlainObject(value), "CLEAN_CONSUMER_FIXTURE_SCHEMA_INVALID");
  const fixture = value as CleanConsumerFixture;
  requireFixture(hasExactKeys(fixture, ["schemaVersion", "fixtureId", "dependencySubstitution", "files", "oracle"]), "CLEAN_CONSUMER_FIXTURE_SCHEMA_INVALID");
  requireFixture(fixture.schemaVersion === 1 && fixture.fixtureId === "FX-ITEM-01-006", "CLEAN_CONSUMER_FIXTURE_SCHEMA_INVALID");
  requireFixture(
    hasExactKeys(fixture.dependencySubstitution, ["packageName", "packageManifestSpec", "tarballRelativeRef"]) &&
      fixture.dependencySubstitution.packageName === "@prologue/sdk" &&
      fixture.dependencySubstitution.packageManifestSpec === "file:./vendor/prologue-sdk.tgz" &&
      fixture.dependencySubstitution.tarballRelativeRef === "vendor/prologue-sdk.tgz",
    "CLEAN_CONSUMER_SUBSTITUTION_INVALID",
  );
  requireFixture(
    hasExactKeys(fixture.files, ["package.json", "tsconfig.json", "src/typecheck.ts", "src/run.mjs"]) &&
      Object.values(fixture.files).every((file) => typeof file === "string"),
    "CLEAN_CONSUMER_FILES_INVALID",
  );
  for (const ref of Object.keys(fixture.files)) assertSafeVirtualRef(ref);

  const packageJson = JSON.parse(fixture.files["package.json"]);
  requireFixture(
    hasExactKeys(packageJson, ["name", "version", "private", "type", "dependencies"]) &&
      packageJson.name === "prologue-clean-consumer" &&
      packageJson.version === "0.0.0" &&
      packageJson.private === true &&
      packageJson.type === "module" &&
      hasExactKeys(packageJson.dependencies, ["@prologue/sdk"]) &&
      packageJson.dependencies["@prologue/sdk"] === fixture.dependencySubstitution.packageManifestSpec,
    "CLEAN_CONSUMER_DEPENDENCY_INVALID",
  );
  requireFixture(!/(?:workspace:|link:|git\+|git:|github:|https?:|ssh:)/i.test(fixture.files["package.json"]), "CLEAN_CONSUMER_DEPENDENCY_INVALID");

  requireFixture(
    hasExactKeys(fixture.oracle, ["allSpecifiers", "nodeSpecifiers", "tauriOnlySpecifier", "network", "prohibits"]) &&
      Array.isArray(fixture.oracle.allSpecifiers) &&
      Array.isArray(fixture.oracle.nodeSpecifiers) &&
      Array.isArray(fixture.oracle.prohibits) &&
      fixture.oracle.tauriOnlySpecifier === "@prologue/sdk/host/tauri" &&
      fixture.oracle.network === "disabled",
    "CLEAN_CONSUMER_ORACLE_INVALID",
  );
  const expectedAll = exports.map((entry) => entry.specifier);
  const expectedNode = exports.filter((entry) => entry.environments.includes("node")).map((entry) => entry.specifier);
  requireFixture(
    fixture.oracle.allSpecifiers.join("\0") === expectedAll.join("\0") &&
      fixture.oracle.nodeSpecifiers.join("\0") === expectedNode.join("\0") &&
      new Set(fixture.oracle.allSpecifiers).size === 21 &&
      new Set(fixture.oracle.nodeSpecifiers).size === 20 &&
      fixture.oracle.prohibits.join("\0") === ["workspace", "path", "git", "link", "deep-import"].join("\0"),
    "CLEAN_CONSUMER_ORACLE_INVALID",
  );
  for (const specifier of expectedAll) {
    requireFixture(fixture.files["src/typecheck.ts"].includes(`"${specifier}"`), "CLEAN_CONSUMER_TYPECHECK_COVERAGE_INVALID");
  }
  for (const specifier of expectedNode) {
    requireFixture(fixture.files["src/run.mjs"].includes(`"${specifier}"`), "CLEAN_CONSUMER_NODE_COVERAGE_INVALID");
  }
  requireFixture(!fixture.files["src/run.mjs"].includes(fixture.oracle.tauriOnlySpecifier), "CLEAN_CONSUMER_TAURI_RUNTIME_CLAIM");
  requireFixture(!/@prologue\/sdk\/(?:dist|src)\//.test(fixture.files["src/typecheck.ts"]), "CLEAN_CONSUMER_DEEP_IMPORT");
}

function validateCrashFixture(value: unknown): asserts value is CrashFixture {
  requireFixture(isPlainObject(value), "RELEASE_CRASH_FIXTURE_SCHEMA_INVALID");
  const fixture = value as CrashFixture;
  requireFixture(hasExactKeys(fixture, ["schemaVersion", "fixtureId", "crashPoints", "tamperTargets", "oracle"]), "RELEASE_CRASH_FIXTURE_SCHEMA_INVALID");
  requireFixture(fixture.schemaVersion === 1 && fixture.fixtureId === "FX-ITEM-01-008", "RELEASE_CRASH_FIXTURE_SCHEMA_INVALID");
  requireFixture(
    Array.isArray(fixture.crashPoints) &&
      fixture.crashPoints.join("\0") === ["pack", "sbom", "manifest", "complete"].join("\0") &&
      Array.isArray(fixture.tamperTargets) &&
      fixture.tamperTargets.join("\0") === ["tarball", "sbom", "manifest", "marker-only"].join("\0") &&
      hasExactKeys(fixture.oracle, ["afterCrash", "afterTamper", "afterSuccessfulRebuild"]) &&
      hasExactKeys(fixture.oracle.afterCrash, ["eligibleForAuthorization", "publishable"]) &&
      hasExactKeys(fixture.oracle.afterTamper, ["eligibleForAuthorization", "publishable"]) &&
      hasExactKeys(fixture.oracle.afterSuccessfulRebuild, ["status", "byteIdenticalTarball"]),
    "RELEASE_CRASH_FIXTURE_SCHEMA_INVALID",
  );
}

async function materializeFixture(directory: string, fixture: CleanConsumerFixture, tarballPath: string) {
  for (const [relativeRef, contents] of Object.entries(fixture.files)) {
    assertSafeVirtualRef(relativeRef);
    const destination = join(directory, ...relativeRef.split("/"));
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, contents, "utf8");
  }
  const tarballDestination = join(directory, ...fixture.dependencySubstitution.tarballRelativeRef.split("/"));
  await mkdir(dirname(tarballDestination), { recursive: true });
  await copyFile(tarballPath, tarballDestination);
}

async function writeIntegrityInputs(directory: string) {
  const vendorRegistryPath = join(directory, "vendor-registry.md");
  const dependencyPolicyPath = join(directory, "dependency-policy.json");
  await writeFile(vendorRegistryPath, "# External validation registry\n", "utf8");
  await writeFile(dependencyPolicyPath, `${canonicalJson({ schemaVersion: 1, allowedDependencies: {} })}\n`, "utf8");
  return { vendorRegistryPath, dependencyPolicyPath };
}

function leaseInput(
  scratchRoot: string,
  built: Awaited<ReturnType<typeof buildSdkRc>>,
  holderId: string,
) {
  return {
    scratchRoot,
    packageVersion: built.buildManifest.packageVersion,
    tarballDigest: built.tarballDigest,
    sbomDigest: built.sbomDigest,
    buildManifestDigest: built.buildManifestDigest,
    buildId: built.buildId,
    holderId,
  };
}

function leasePathFor(scratchRoot: string, lease: LeaseRecord) {
  return join(
    scratchRoot,
    "leases",
    "prologue-sdk",
    lease.packageVersion,
    lease.buildId,
    lease.holderId,
    "lease.json",
  );
}

function quarantinedLease(lease: LeaseRecord): LeaseRecord {
  const payload = {
    schemaVersion: 1 as const,
    packageName: "@prologue/sdk" as const,
    packageVersion: lease.packageVersion,
    tarballDigest: lease.tarballDigest,
    sbomDigest: lease.sbomDigest,
    buildManifestDigest: lease.buildManifestDigest,
    buildId: lease.buildId,
    holderId: lease.holderId,
    state: "quarantined" as const,
    fence: lease.fence + 1,
  };
  return { ...payload, leaseDigest: sha256(canonicalJson(payload)) };
}

describe.sequential("CTR-ITEM-01-004 reproducible RC build and release staging", () => {
  it("keeps both output fixtures strict, external, and closed over the frozen public surface", async () => {
    const [manifest, cleanFixture, crashFixture] = await Promise.all([
      readJson<ExportManifest>(EXPORT_MANIFEST),
      readJson<unknown>(CLEAN_CONSUMER_FIXTURE),
      readJson<unknown>(RELEASE_CRASH_FIXTURE),
    ]);
    expect(manifest.schemaVersion).toBe(2);
    expect(manifest.packageName).toBe("@prologue/sdk");
    expect(manifest.exports).toHaveLength(21);
    validateCleanConsumerFixture(cleanFixture, manifest.exports);
    validateCrashFixture(crashFixture);
  });

  it("produces byte-identical npm tarballs and manifests with 43 package-prefixed entries", async () => {
    const manifest = await readJson<ExportManifest>(EXPORT_MANIFEST);
    const scratch = await freshTemporaryDirectory("prologue-rc-repro-");
    const first = await build(scratch, "repro-first");
    const second = await build(scratch, "repro-second");
    const [firstTarball, secondTarball, firstManifest, secondManifest] = await Promise.all([
      readFile(first.tarballPath),
      readFile(second.tarballPath),
      readFile(first.buildManifestPath),
      readFile(second.buildManifestPath),
    ]);

    expect(Buffer.compare(firstTarball, secondTarball)).toBe(0);
    expect(Buffer.compare(firstManifest, secondManifest)).toBe(0);
    expect(first.tarballDigest).toBe(second.tarballDigest);
    expect(first.buildManifestDigest).toBe(second.buildManifestDigest);
    expect(first.buildManifest).toMatchObject({
      schemaVersion: 1,
      packageName: "@prologue/sdk",
      tarballDigest: first.tarballDigest,
      sbomRef: first.sbomDigest,
    });

    const { stdout } = await execFileAsync("tar", ["-tzf", first.tarballPath], { maxBuffer: 1024 * 1024 });
    const listed = stdout.trim().split("\n");
    expect(listed).toHaveLength(43);
    expect(listed.every((entry) => entry.startsWith("package/"))).toBe(true);
    expect([...listed].sort(compareText)).toEqual(expectedTarEntries(manifest.exports));
  });

  it("feeds the produced tarball through the real external package-integrity gate", async () => {
    const scratch = await freshTemporaryDirectory("prologue-rc-integrity-");
    const built = await build(scratch, "integrity");
    const inputs = await writeIntegrityInputs(await freshTemporaryDirectory("prologue-rc-integrity-inputs-"));
    const report = await inspectPackage({
      tarballPath: built.tarballPath,
      vendorRegistryPath: inputs.vendorRegistryPath,
      dependencyPolicyPath: inputs.dependencyPolicyPath,
    });

    expect(report).toMatchObject({ schemaVersion: 1, passed: true, truncated: false, findings: [] });
    expect(report.tarballDigest).toBe(built.tarballDigest);
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain(ROOT);
    expect(serialized).not.toContain("sk-ReceiptSecretNeverPresent000000");
  });

  it("installs only the produced tarball in an offline external consumer, typechecks 21 imports, runs 20 node imports, and only shapes the Tauri target", async () => {
    const manifest = await readJson<ExportManifest>(EXPORT_MANIFEST);
    const fixtureValue = await readJson<unknown>(CLEAN_CONSUMER_FIXTURE);
    validateCleanConsumerFixture(fixtureValue, manifest.exports);
    const scratch = await freshTemporaryDirectory("prologue-rc-consumer-build-");
    const built = await build(scratch, "clean-consumer");
    const consumer = await freshTemporaryDirectory("prologue-clean-consumer-");
    await materializeFixture(consumer, fixtureValue, built.tarballPath);

    const cache = join(consumer, ".empty-npm-cache");
    await mkdir(cache);
    expect(await readdir(cache)).toEqual([]);
    await execFileAsync(
      "npm",
      ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "--cache", cache],
      {
        cwd: consumer,
        env: {
          ...process.env,
          npm_config_offline: "true",
          npm_config_registry: "http://127.0.0.1:9/",
          npm_config_audit: "false",
          npm_config_fund: "false",
          npm_config_ignore_scripts: "true",
        },
        maxBuffer: 4 * 1024 * 1024,
      },
    );
    await execFileAsync(process.execPath, [join(ROOT, "node_modules/typescript/bin/tsc"), "--project", "tsconfig.json"], {
      cwd: consumer,
      maxBuffer: 4 * 1024 * 1024,
    });
    const executed = await execFileAsync(process.execPath, ["src/run.mjs"], { cwd: consumer, maxBuffer: 1024 * 1024 });
    expect(JSON.parse(executed.stdout)).toEqual({ executed: 20 });

    const installedPackageDirectory = join(consumer, "node_modules", "@prologue", "sdk");
    const installedPackage = await readJson<Record<string, unknown>>(join(installedPackageDirectory, "package.json"));
    expect(installedPackage.name).toBe("@prologue/sdk");
    expect(installedPackage.version).toBe("1.0.0-rc.3");
    expect(isPlainObject(installedPackage.exports)).toBe(true);
    const tauriTarget = (installedPackage.exports as Record<string, unknown>)["./host/tauri"];
    expect(tauriTarget).toEqual({ types: "./dist/host/tauri.d.ts", import: "./dist/host/tauri.js" });
    for (const entry of manifest.exports) {
      await access(join(installedPackageDirectory, entry.importPath.slice(2)));
      await access(join(installedPackageDirectory, entry.typesPath.slice(2)));
    }
    expect(fixtureValue.files["src/run.mjs"]).not.toContain(fixtureValue.oracle.tauriOnlySpecifier);
  });

  it("fails closed before staging for malformed provenance, unsafe build ids, repository roots, nonempty roots, and symlinks", async () => {
    const receipt = await fromRepository(() => verifyBuildInput()) as BootstrapReceipt;
    const packageJson = await readJson<{ version: string }>(resolve(ROOT, "packages/sdk/package.json"));
    await expect(validateBuildInputReceipt({ schemaVersion: 1 })).rejects.toMatchObject({ code: "BUILD_INPUT_INVALID" });
    await expect(validateBuildInputReceipt({ ...receipt, sourceInputDigests: [] })).rejects.toMatchObject({ code: "BUILD_INPUT_INVALID" });
    await expect(validateBuildInputReceipt({ ...receipt, toolchain: {} })).rejects.toMatchObject({ code: "BUILD_INPUT_INVALID" });
    const apiReportBytes = await readFile(resolve(ROOT, "api-report/@prologue-sdk.api.md"));
    const declaredApiDigest = /^digest:\s*(sha256:[a-f0-9]{64})$/m.exec(apiReportBytes.toString("utf8"))?.[1];
    expect(declaredApiDigest).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(validateApiReportIdentity(apiReportBytes, declaredApiDigest!)).toBe(declaredApiDigest);
    expect(() => validateApiReportIdentity(new Uint8Array(), declaredApiDigest!)).toThrow("PROVENANCE_INCOMPLETE");
    expect(() => validateApiReportIdentity(apiReportBytes, fixedDigest("a"))).toThrow("PROVENANCE_INCOMPLETE");
    const validInput = {
      schemaVersion: receipt.schemaVersion,
      packageName: "@prologue/sdk" as const,
      packageVersion: packageJson.version,
      sourceRevision: receipt.sourceRevision,
      sourceInputDigests: receipt.sourceInputDigests,
      toolchain: receipt.toolchain,
      toolchainDigest: receipt.toolchainDigest,
    };
    const invalidInputCases = [
      { name: "source", input: { ...validInput, sourceRevision: "0".repeat(40) } },
      {
        name: "source-digest",
        input: {
          ...validInput,
          sourceInputDigests: validInput.sourceInputDigests.map((entry, index) =>
            index === 0 ? { ...entry, digest: fixedDigest("a") } : entry,
          ),
        },
      },
      { name: "toolchain", input: { ...validInput, toolchain: { ...validInput.toolchain, node: "0.0.0" } } },
    ];
    for (const invalid of invalidInputCases) {
      const scratch = await freshTemporaryDirectory(`prologue-rc-invalid-${invalid.name}-`);
      await expect(
        fromRepository(() => buildSdkRc({ scratchRoot: scratch, buildId: `invalid-${invalid.name}`, buildInput: invalid.input })),
      ).rejects.toMatchObject({ code: "BUILD_INPUT_INVALID" });
      expect(await readdir(scratch)).toEqual([]);
    }
    expect(() => createBuildManifest({
      ...validInput,
      apiReportDigest: "not-a-digest",
      sbomRef: fixedDigest("b"),
      tarballBytes: Buffer.from("not-a-tarball", "utf8"),
    })).toThrow("PROVENANCE_INCOMPLETE");

    const safeIdScratch = await freshTemporaryDirectory("prologue-rc-unsafe-id-");
    await expect(build(safeIdScratch, "../../escaped")).rejects.toMatchObject({ code: "BUILD_INPUT_INVALID" });
    expect(await readdir(safeIdScratch)).toEqual([]);
    await expect(build(ROOT, "repository-root")).rejects.toMatchObject({ code: "STAGING_INCOMPLETE" });

    const nonemptyScratch = await freshTemporaryDirectory("prologue-rc-nonempty-");
    await writeFile(join(nonemptyScratch, "foreign.txt"), "foreign", "utf8");
    await expect(build(nonemptyScratch, "nonempty")).rejects.toMatchObject({ code: "STAGING_INCOMPLETE" });
    expect(await readdir(nonemptyScratch)).toEqual(["foreign.txt"]);

    const symlinkTarget = await freshTemporaryDirectory("prologue-rc-symlink-target-");
    const symlinkParent = await freshTemporaryDirectory("prologue-rc-symlink-parent-");
    const symlinkScratch = join(symlinkParent, "scratch-link");
    await symlink(symlinkTarget, symlinkScratch);
    await expect(build(symlinkScratch, "symlink")).rejects.toMatchObject({ code: "STAGING_INCOMPLETE" });
    expect(await readdir(symlinkTarget)).toEqual([]);
  });

  it("keeps every declared crash point non-publishable and recovers with a deterministic identity", async () => {
    const fixtureValue = await readJson<unknown>(RELEASE_CRASH_FIXTURE);
    validateCrashFixture(fixtureValue);
    const cleanScratch = await freshTemporaryDirectory("prologue-rc-clean-reference-");
    const clean = await build(cleanScratch, "clean-reference");

    for (const crashBefore of fixtureValue.crashPoints) {
      const scratch = await freshTemporaryDirectory(`prologue-rc-crash-${crashBefore}-`);
      await expect(build(scratch, `crash-${crashBefore}`, crashBefore)).rejects.toMatchObject({ code: "STAGING_INCOMPLETE" });
      const inspection = await inspectStaging({ scratchRoot: scratch, buildId: `crash-${crashBefore}` });
      expect(inspection).toMatchObject(fixtureValue.oracle.afterCrash);
      const recovered = await build(scratch, `recovered-${crashBefore}`);
      expect(recovered.status).toBe(fixtureValue.oracle.afterSuccessfulRebuild.status);
      expect(recovered.tarballDigest).toBe(clean.tarballDigest);
      expect(recovered.buildManifestDigest).toBe(clean.buildManifestDigest);
    }
  });

  it("allows exactly one concurrent lease winner and never reopens released, authorized, corrupt, or quarantined leases", async () => {
    const raceScratch = await freshTemporaryDirectory("prologue-rc-lease-race-");
    const raceBuild = await build(raceScratch, "lease-race");
    const contenders = await Promise.allSettled(
      Array.from({ length: 12 }, (_, index) => acquirePublishLease(leaseInput(raceScratch, raceBuild, `holder-${index + 1}`))),
    );
    const winners = contenders.filter(
      (result): result is PromiseFulfilledResult<LeaseRecord> => result.status === "fulfilled",
    );
    expect(winners).toHaveLength(1);
    for (const loser of contenders.filter((result) => result.status === "rejected")) {
      expect((loser as PromiseRejectedResult).reason).toMatchObject({ code: "RELEASE_VERSION_CONFLICT" });
    }
    const winner = winners[0]!.value;
    const idempotent = await acquirePublishLease(leaseInput(raceScratch, raceBuild, winner.holderId));
    expect(idempotent).toEqual(winner);

    const releasedScratch = await freshTemporaryDirectory("prologue-rc-lease-released-");
    const releasedBuild = await build(releasedScratch, "lease-released");
    const releasedInput = leaseInput(releasedScratch, releasedBuild, "release-holder");
    const heldForRelease = await acquirePublishLease(releasedInput) as LeaseRecord;
    const released = await releaseLease({
      scratchRoot: releasedScratch,
      packageVersion: releasedInput.packageVersion,
      buildId: releasedInput.buildId,
      holderId: releasedInput.holderId,
      expectedLeaseDigest: heldForRelease.leaseDigest,
    }) as LeaseRecord;
    expect(released.state).toBe("released");
    await expect(acquirePublishLease(releasedInput)).rejects.toMatchObject({ code: "RELEASE_VERSION_CONFLICT" });
    await expect(releaseLease({
      scratchRoot: releasedScratch,
      packageVersion: releasedInput.packageVersion,
      buildId: releasedInput.buildId,
      holderId: releasedInput.holderId,
      expectedLeaseDigest: released.leaseDigest,
    })).rejects.toMatchObject({ code: "RELEASE_VERSION_CONFLICT" });

    const authorizedScratch = await freshTemporaryDirectory("prologue-rc-lease-authorized-");
    const authorizedBuild = await build(authorizedScratch, "lease-authorized");
    const authorizedInput = leaseInput(authorizedScratch, authorizedBuild, "authorized-holder");
    const heldForAuthorization = await acquirePublishLease(authorizedInput) as LeaseRecord;
    const authorized = await advanceReleaseFence({
      scratchRoot: authorizedScratch,
      packageVersion: authorizedInput.packageVersion,
      buildId: authorizedInput.buildId,
      holderId: authorizedInput.holderId,
      expectedLeaseDigest: heldForAuthorization.leaseDigest,
    }) as LeaseRecord;
    expect(authorized.state).toBe("publish_authorized");
    await expect(acquirePublishLease(authorizedInput)).rejects.toMatchObject({ code: "RELEASE_VERSION_CONFLICT" });
    await expect(releaseLease({
      scratchRoot: authorizedScratch,
      packageVersion: authorizedInput.packageVersion,
      buildId: authorizedInput.buildId,
      holderId: authorizedInput.holderId,
      expectedLeaseDigest: authorized.leaseDigest,
    })).rejects.toMatchObject({ code: "RELEASE_VERSION_CONFLICT" });

    const corruptScratch = await freshTemporaryDirectory("prologue-rc-lease-corrupt-");
    const corruptBuild = await build(corruptScratch, "lease-corrupt");
    const corruptInput = leaseInput(corruptScratch, corruptBuild, "corrupt-holder");
    const heldForCorruption = await acquirePublishLease(corruptInput) as LeaseRecord;
    await writeFile(leasePathFor(corruptScratch, heldForCorruption), "{}\n", "utf8");
    await expect(acquirePublishLease(corruptInput)).rejects.toMatchObject({ code: "RELEASE_VERSION_CONFLICT" });
    await expect(releaseLease({
      scratchRoot: corruptScratch,
      packageVersion: corruptInput.packageVersion,
      buildId: corruptInput.buildId,
      holderId: corruptInput.holderId,
      expectedLeaseDigest: heldForCorruption.leaseDigest,
    })).rejects.toMatchObject({ code: "RELEASE_VERSION_CONFLICT" });

    const quarantinedScratch = await freshTemporaryDirectory("prologue-rc-lease-quarantined-");
    const quarantinedBuild = await build(quarantinedScratch, "lease-quarantined");
    const quarantinedInput = leaseInput(quarantinedScratch, quarantinedBuild, "quarantined-holder");
    const heldForQuarantine = await acquirePublishLease(quarantinedInput) as LeaseRecord;
    const quarantine = quarantinedLease(heldForQuarantine);
    await writeFile(leasePathFor(quarantinedScratch, heldForQuarantine), `${canonicalJson(quarantine)}\n`, "utf8");
    await expect(acquirePublishLease(quarantinedInput)).rejects.toMatchObject({ code: "RELEASE_VERSION_CONFLICT" });
    await expect(releaseLease({
      scratchRoot: quarantinedScratch,
      packageVersion: quarantinedInput.packageVersion,
      buildId: quarantinedInput.buildId,
      holderId: quarantinedInput.holderId,
      expectedLeaseDigest: quarantine.leaseDigest,
    })).rejects.toMatchObject({ code: "RELEASE_VERSION_CONFLICT" });
  });

  it("requires a matching lease digest and complete artifact receipts before authorization; marker-only or tampered staging is never publishable", async () => {
    const fixtureValue = await readJson<unknown>(RELEASE_CRASH_FIXTURE);
    validateCrashFixture(fixtureValue);
    for (const target of fixtureValue.tamperTargets.filter((entry) => entry !== "marker-only")) {
      const scratch = await freshTemporaryDirectory(`prologue-rc-tamper-${target}-`);
      const built = await build(scratch, `tamper-${target}`);
      const input = leaseInput(scratch, built, `tamper-holder-${target}`);
      const held = await acquirePublishLease(input) as LeaseRecord;
      const tamperPath = target === "tarball"
        ? built.tarballPath
        : target === "sbom"
          ? built.sbomPath
          : built.buildManifestPath;
      await appendFile(tamperPath, "tampered", "utf8");
      const inspection = await inspectStaging({ scratchRoot: scratch, buildId: built.buildId });
      expect(inspection).toMatchObject(fixtureValue.oracle.afterTamper);
      await expect(advanceReleaseFence({
        scratchRoot: scratch,
        packageVersion: input.packageVersion,
        buildId: input.buildId,
        holderId: input.holderId,
        expectedLeaseDigest: held.leaseDigest,
      })).rejects.toMatchObject({ code: "STAGING_INCOMPLETE" });
    }

    const markerScratch = await freshTemporaryDirectory("prologue-rc-marker-only-");
    await mkdir(join(markerScratch, "staging", "marker-only"), { recursive: true });
    await writeFile(join(markerScratch, "staging", "marker-only", "VERIFIED"), "marker-only", "utf8");
    const markerInspection = await inspectStaging({ scratchRoot: markerScratch, buildId: "marker-only" });
    expect(markerInspection).toMatchObject(fixtureValue.oracle.afterTamper);
    const markerHeld = await acquirePublishLease({
      scratchRoot: markerScratch,
      packageVersion: "1.0.0-rc.3",
      buildId: "marker-only",
      holderId: "marker-holder",
      tarballDigest: fixedDigest("c"),
      sbomDigest: fixedDigest("d"),
      buildManifestDigest: fixedDigest("e"),
    }) as LeaseRecord;
    await expect(advanceReleaseFence({
      scratchRoot: markerScratch,
      packageVersion: markerHeld.packageVersion,
      buildId: markerHeld.buildId,
      holderId: markerHeld.holderId,
      expectedLeaseDigest: markerHeld.leaseDigest,
    })).rejects.toMatchObject({ code: "STAGING_INCOMPLETE" });

    const verifiedScratch = await freshTemporaryDirectory("prologue-rc-fence-verified-");
    const verifiedBuild = await build(verifiedScratch, "fence-verified");
    const verifiedInput = leaseInput(verifiedScratch, verifiedBuild, "fence-holder");
    const verifiedHeld = await acquirePublishLease(verifiedInput) as LeaseRecord;
    const verifiedInspection = await inspectStaging({ scratchRoot: verifiedScratch, buildId: verifiedBuild.buildId });
    expect(verifiedInspection).toMatchObject({
      state: "verified",
      publishable: false,
      eligibleForAuthorization: true,
      tarballDigest: verifiedInput.tarballDigest,
      sbomDigest: verifiedInput.sbomDigest,
      buildManifestDigest: verifiedInput.buildManifestDigest,
    });
    await expect(advanceReleaseFence({
      scratchRoot: verifiedScratch,
      packageVersion: verifiedInput.packageVersion,
      buildId: verifiedInput.buildId,
      holderId: verifiedInput.holderId,
      expectedLeaseDigest: fixedDigest("f"),
    })).rejects.toMatchObject({ code: "RELEASE_VERSION_CONFLICT" });
    const authorized = await advanceReleaseFence({
      scratchRoot: verifiedScratch,
      packageVersion: verifiedInput.packageVersion,
      buildId: verifiedInput.buildId,
      holderId: verifiedInput.holderId,
      expectedLeaseDigest: verifiedHeld.leaseDigest,
    }) as LeaseRecord;
    expect(authorized.state).toBe("publish_authorized");
  });

  it("keeps errors and durable identity receipts redacted", async () => {
    const scratch = await freshTemporaryDirectory("prologue-rc-redaction-");
    const built = await build(scratch, "redaction");
    const input = leaseInput(scratch, built, "redaction-holder");
    const lease = await acquirePublishLease(input) as LeaseRecord;
    const inspection = await inspectStaging({ scratchRoot: scratch, buildId: built.buildId });
    const receipt = JSON.stringify({ buildManifest: built.buildManifest, inspection, lease });
    expect(receipt).not.toContain(ROOT);
    expect(receipt).not.toContain("sk-ReceiptSecretNeverPresent000000");
    expect(receipt).not.toContain("body-never-report");
    expect(new BuildError("BUILD_INPUT_INVALID").message).toBe("BUILD_INPUT_INVALID");
    expect(new ReleaseError("RELEASE_VERSION_CONFLICT").message).toBe("RELEASE_VERSION_CONFLICT");
  });
});
