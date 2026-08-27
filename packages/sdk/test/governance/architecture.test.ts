import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import {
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
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { TextDecoder } from "node:util";
import { afterEach, describe, expect, it } from "vitest";

import {
  ArchitectureScannerError,
  checkArchitecture,
  resolveExport,
} from "../../../../scripts/check-architecture.mjs";

type Environment = "node" | "browser" | "tauri";
type ProbeEvent = Readonly<{ operation: string; path: string; phase: string; error?: unknown }>;
type ProbeScannerModule = Readonly<{
  ArchitectureScannerError: unknown;
  checkArchitecture(input: unknown): Promise<unknown>;
  resolveExport(specifier: unknown, environment: unknown): Promise<unknown>;
}>;

declare global {
  // Test-only state consumed by OS-temp module copies with the unique FS import needle.
  var __architectureProbeCalls: Array<readonly [string, string, string]> | undefined;
  var __architectureProbeHook: ((event: ProbeEvent) => void | Promise<void>) | undefined;
  var __architectureReportConstructionProbe: (() => void) | undefined;
}
type ExpectedRow = Readonly<{
  specifier: string;
  importPath: string;
  typesPath: string;
  environments: readonly Environment[];
}>;

const ROOT = resolve(import.meta.dirname, "../../../../");
const SCANNER_PATH = join(ROOT, "scripts/check-architecture.mjs");
const GENERATOR_PATH = join(ROOT, "scripts/generate-entrypoints.mjs");
const FIXTURE_PATH = join(ROOT, "packages/sdk/test/fixtures/item-01/illegal-imports.v2.json");
const EXPORT_MANIFEST_PATH = join(ROOT, "packages/sdk/test/fixtures/item-01/export-manifest.v2.json");
const PACKAGE_PATH = join(ROOT, "packages/sdk/package.json");
const PACKAGE_INFO_PATH = join(ROOT, "packages/sdk/src/package-info.ts");
const FUNCTION_P0_PATH = join(ROOT, "packages/sdk/src/function-p0.ts");
const MODEL_P0_PATH = join(ROOT, "packages/sdk/src/model-p0.ts");
const SESSION_P0_PATH = join(ROOT, "packages/sdk/src/session-p0.ts");
const LOCK_PATH = join(ROOT, "pnpm-lock.yaml");
const NODE_MODULES_PATH = join(ROOT, "node_modules");
const SOURCE_EXTENSIONS = new Set([".cjs", ".cts", ".js", ".jsx", ".mjs", ".mts", ".ts", ".tsx"]);
const IGNORED_DIRECTORIES = new Set([".generated", "coverage", "dist", "node_modules", "target"]);
const MAX_FILE_BYTES = 1_048_576;
const MAX_SOURCE_FILES = 10_000;
const MAX_SOURCE_BYTES = 67_108_864;
const MAX_PACKAGE_MANIFESTS = 1_000;
const REDACTION_SECRET = "architecture-secret-never-report";

const PINS = Object.freeze({
  fixture: "sha256:6d412702b588ce49cb0ea1d9c20e9ae1c62dd614f2f1245dad6095ab31088eec",
  exportManifest: "sha256:2b898d6c7ecb4ce94f5415dec7a55c1fa91f2b4e21d08bd0e7891edb6653298b",
  generationIdentity: "sha256:77fec34a2cbb83365be7c168337b866c933f6800a73dc5b07ff1a67d3f4f1a37",
  plan: "sha256:3d62deb4048bfb17a177384f4527980e67b10fc1b11cdedfe57a1a6bf1b4c9cc",
});

const SHARED = ["node", "browser", "tauri"] as const;
const TAURI = ["tauri"] as const;
const EXPECTED_ROWS = [
  { specifier: "@prologue/sdk", importPath: "./dist/index.js", typesPath: "./dist/index.d.ts", environments: SHARED },
  { specifier: "@prologue/sdk/agent", importPath: "./dist/agent.js", typesPath: "./dist/agent.d.ts", environments: SHARED },
  { specifier: "@prologue/sdk/app-data", importPath: "./dist/app-data.js", typesPath: "./dist/app-data.d.ts", environments: SHARED },
  { specifier: "@prologue/sdk/artifact", importPath: "./dist/artifact.js", typesPath: "./dist/artifact.d.ts", environments: SHARED },
  { specifier: "@prologue/sdk/character", importPath: "./dist/character.js", typesPath: "./dist/character.d.ts", environments: SHARED },
  { specifier: "@prologue/sdk/data-source", importPath: "./dist/data-source.js", typesPath: "./dist/data-source.d.ts", environments: SHARED },
  { specifier: "@prologue/sdk/delivery", importPath: "./dist/delivery.js", typesPath: "./dist/delivery.d.ts", environments: SHARED },
  { specifier: "@prologue/sdk/function", importPath: "./dist/function.js", typesPath: "./dist/function.d.ts", environments: SHARED },
  { specifier: "@prologue/sdk/hooks", importPath: "./dist/hooks.js", typesPath: "./dist/hooks.d.ts", environments: SHARED },
  { specifier: "@prologue/sdk/host/tauri", importPath: "./dist/host/tauri.js", typesPath: "./dist/host/tauri.d.ts", environments: TAURI },
  { specifier: "@prologue/sdk/mcp", importPath: "./dist/mcp.js", typesPath: "./dist/mcp.d.ts", environments: SHARED },
  { specifier: "@prologue/sdk/memory", importPath: "./dist/memory.js", typesPath: "./dist/memory.d.ts", environments: SHARED },
  { specifier: "@prologue/sdk/model", importPath: "./dist/model.js", typesPath: "./dist/model.d.ts", environments: SHARED },
  { specifier: "@prologue/sdk/permissions", importPath: "./dist/permissions.js", typesPath: "./dist/permissions.d.ts", environments: SHARED },
  { specifier: "@prologue/sdk/plugin", importPath: "./dist/plugin.js", typesPath: "./dist/plugin.d.ts", environments: SHARED },
  { specifier: "@prologue/sdk/session", importPath: "./dist/session.js", typesPath: "./dist/session.d.ts", environments: SHARED },
  { specifier: "@prologue/sdk/skill", importPath: "./dist/skill.js", typesPath: "./dist/skill.d.ts", environments: SHARED },
  { specifier: "@prologue/sdk/source", importPath: "./dist/source.js", typesPath: "./dist/source.d.ts", environments: SHARED },
  { specifier: "@prologue/sdk/testing", importPath: "./dist/testing.js", typesPath: "./dist/testing.d.ts", environments: SHARED },
  { specifier: "@prologue/sdk/tool", importPath: "./dist/tool.js", typesPath: "./dist/tool.d.ts", environments: SHARED },
  { specifier: "@prologue/sdk/ui-control", importPath: "./dist/ui-control.js", typesPath: "./dist/ui-control.d.ts", environments: SHARED },
] as const satisfies readonly ExpectedRow[];

const temporaryRoots = new Set<string>();
const openServers = new Set<Server>();

afterEach(async () => {
  const failures: unknown[] = [];
  globalThis.__architectureProbeCalls = undefined;
  globalThis.__architectureProbeHook = undefined;
  globalThis.__architectureReportConstructionProbe = undefined;
  for (const server of [...openServers]) {
    await new Promise<void>((done) => server.close(() => done()));
    openServers.delete(server);
  }
  for (const path of [...temporaryRoots].sort((left, right) => right.length - left.length)) {
    try {
      await rm(path, { force: true, recursive: true });
    } catch (error) {
      failures.push(error);
    }
    temporaryRoots.delete(path);
  }
  expect(failures).toEqual([]);
});

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new TypeError("non-canonical number");
    return String(value);
  }
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  if (typeof value !== "object") throw new TypeError("non-canonical value");
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw new TypeError("non-plain object");
  return `{${Object.keys(value).sort(compareCodeUnits).map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`).join(",")}}`;
}

function sha256(input: Uint8Array | string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(input).digest("hex")}`;
}

function taggedDigest(tag: string, value: unknown): `sha256:${string}` {
  return sha256(`${tag}\0${canonicalJson(value)}`);
}

function parseFixtureForRuleSetDigest(bytes: Uint8Array): unknown {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    throw new TypeError("fixture BOM");
  }
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (!text.endsWith("\n") || text.includes("\r") || text.includes("\0")) {
    throw new TypeError("fixture framing");
  }
  return JSON.parse(text) as unknown;
}

function independentRuleSetDigest(): `sha256:${string}` {
  const fixture = parseFixtureForRuleSetDigest(readFileSyncForDigest(FIXTURE_PATH));
  return sha256(`prologue-architecture-rule-set-v2\0${canonicalJson(fixture)}`);
}

function expectDeepFrozen(value: unknown): void {
  if (value === null || typeof value !== "object") return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const key of Object.keys(value)) expectDeepFrozen((value as Record<string, unknown>)[key]);
}

async function expectScannerError(
  operation: () => unknown | Promise<unknown>,
  code: string,
  causeRef?: string,
): Promise<ArchitectureScannerError> {
  try {
    await operation();
  } catch (error) {
    expect(error).toBeInstanceOf(ArchitectureScannerError);
    if (!(error instanceof ArchitectureScannerError)) throw error;
    expect(error.name).toBe("ArchitectureScannerError");
    expect(error.message).toBe(code);
    expect(error.code).toBe(code);
    expect(error.retryable).toBe(false);
    expect(error.causeRef).toBe(causeRef);
    expect(Object.keys(error)).toEqual(causeRef === undefined ? ["code", "retryable"] : ["code", "retryable", "causeRef"]);
    expect(`${String(error)}\n${JSON.stringify(error)}`).not.toContain(REDACTION_SECRET);
    expect(`${String(error)}\n${JSON.stringify(error)}`).not.toContain(ROOT);
    return error;
  }
  throw new Error(`expected ${code}`);
}

async function expectCopiedScannerError(
  operation: () => unknown | Promise<unknown>,
  code: string,
  causeRef?: string,
): Promise<void> {
  try {
    await operation();
  } catch (error) {
    const record = error as Readonly<Record<string, unknown>>;
    expect({
      name: record.name,
      message: record.message,
      code: record.code,
      retryable: record.retryable,
      causeRef: record.causeRef,
      keys: Object.keys(record),
    }).toEqual({
      name: "ArchitectureScannerError",
      message: code,
      code,
      retryable: false,
      causeRef,
      keys: causeRef === undefined ? ["code", "retryable"] : ["code", "retryable", "causeRef"],
    });
    expect(`${String(error)}\n${JSON.stringify(error)}`).not.toContain(REDACTION_SECRET);
    return;
  }
  throw new Error(`expected copied scanner ${code}`);
}

async function newTemporaryRoot(prefix = "prologue-architecture-"): Promise<string> {
  const created = await mkdtemp(join(tmpdir(), prefix));
  const canonical = await realpath(created);
  temporaryRoots.add(canonical);
  return canonical;
}

async function writeRelative(root: string, relativeRef: string, bytes: string | Uint8Array): Promise<string> {
  const path = join(root, relativeRef);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, bytes);
  return path;
}

async function writeInBatches(
  jobs: readonly Readonly<{ root: string; relativeRef: string; bytes: string | Uint8Array }>[],
  batchSize = 128,
): Promise<void> {
  for (let index = 0; index < jobs.length; index += batchSize) {
    await Promise.all(jobs.slice(index, index + batchSize).map((job) => writeRelative(job.root, job.relativeRef, job.bytes)));
  }
}

async function createFixtureRoot(options: Readonly<{
  fixtureBytes?: Uint8Array;
  rootPackage?: Readonly<Record<string, unknown>>;
}> = {}): Promise<string> {
  const root = await newTemporaryRoot();
  const [fixture, manifest, sdkPackage, packageInfo, functionP0, modelP0, sessionP0] = await Promise.all([
    readFile(FIXTURE_PATH),
    readFile(EXPORT_MANIFEST_PATH),
    readFile(PACKAGE_PATH),
    readFile(PACKAGE_INFO_PATH),
    readFile(FUNCTION_P0_PATH),
    readFile(MODEL_P0_PATH),
    readFile(SESSION_P0_PATH),
  ]);
  await Promise.all([
    writeRelative(root, "packages/sdk/test/fixtures/item-01/illegal-imports.v2.json", options.fixtureBytes ?? fixture),
    writeRelative(root, "packages/sdk/test/fixtures/item-01/export-manifest.v2.json", manifest),
    writeRelative(root, "packages/sdk/package.json", sdkPackage),
    writeRelative(root, "packages/sdk/src/package-info.ts", packageInfo),
    writeRelative(root, "packages/sdk/src/function-p0.ts", functionP0),
    writeRelative(root, "packages/sdk/src/model-p0.ts", modelP0),
    writeRelative(root, "packages/sdk/src/session-p0.ts", sessionP0),
    writeRelative(root, "scripts/generate-entrypoints.mjs", "export {};\n"),
    writeRelative(root, "package.json", `${JSON.stringify(options.rootPackage ?? { name: "architecture-fixture", private: true }, null, 2)}\n`),
  ]);
  return root;
}

async function scanFixture(root: string, abort?: Readonly<{ signal: AbortSignal; code: "ARCHITECTURE_SCAN_CANCELLED" | "ARCHITECTURE_SCAN_TIMEOUT" }>) {
  return abort === undefined
    ? checkArchitecture({ mode: "fixture", root })
    : checkArchitecture({ mode: "fixture", root, abort });
}

function expectReportIntegrity(report: Awaited<ReturnType<typeof checkArchitecture>>): void {
  expect(Object.keys(report)).toEqual([
    "schemaVersion", "verdict", "fixtureDigest", "ruleSetDigest", "exportManifestDigest",
    "generationIdentityDigest", "entrypointPlanDigest", "packageManifestSetDigest", "sourceSetDigest",
    "scannedSourceFileCount", "scannedPackageManifestCount", "totalFindingCount", "truncated",
    "findings", "reportDigest",
  ]);
  const { reportDigest, ...withoutDigest } = report;
  expect(reportDigest).toBe(taggedDigest("prologue-architecture-report-v1", withoutDigest));
  expect(report.exportManifestDigest).toBe(PINS.exportManifest);
  expect(report.generationIdentityDigest).toBe(PINS.generationIdentity);
  expect(report.entrypointPlanDigest).toBe(PINS.plan);
  expect(report.fixtureDigest).toBe(PINS.fixture);
  expect(report.fixtureDigest).toBe(sha256(readFileSyncForDigest(FIXTURE_PATH)));
  const expectedRuleSetDigest = independentRuleSetDigest();
  expect(expectedRuleSetDigest).toBe("sha256:dbc5c613244508bb4011469e2f1f87f0dec78a7ceff85e2b86b2788dc3e817a4");
  expect(report.ruleSetDigest).toBe(expectedRuleSetDigest);
  expectDeepFrozen(report);
  expect(JSON.stringify(report)).not.toContain("implemented");
  expect(JSON.stringify(report)).not.toContain("ready");
}

function readFileSyncForDigest(path: string): Uint8Array {
  return new Uint8Array(readFileSync(path));
}

async function createProbeScanner(): Promise<ProbeScannerModule> {
  const moduleRoot = await newTemporaryRoot("prologue-architecture-probe-");
  await mkdir(join(moduleRoot, "scripts"), { recursive: true });
  const sourcePath = process.env.PROLOGUE_ARCHITECTURE_TEST_SCANNER_SOURCE ?? SCANNER_PATH;
  const source = await readFile(sourcePath, "utf8");
  const fsNeedle = 'import * as fs from "node:fs/promises";';
  const reportConstructionNeedle = "  const sourceRows = digestRows(sources);";
  expect(source.split(fsNeedle)).toHaveLength(2);
  expect(source.split(reportConstructionNeedle)).toHaveLength(2);
  const instrumentedSource = source
    .replace(fsNeedle, 'import * as fs from "./probe-fs.mjs";')
    .replace(
      reportConstructionNeedle,
      `  globalThis.__architectureReportConstructionProbe?.();\n${reportConstructionNeedle}`,
    );
  await Promise.all([
    writeFile(join(moduleRoot, "scripts/check-architecture.mjs"), instrumentedSource),
    writeFile(join(moduleRoot, "scripts/generate-entrypoints.mjs"), await readFile(GENERATOR_PATH)),
    writeFile(join(moduleRoot, "scripts/probe-fs.mjs"), `
import * as actual from "node:fs/promises";
const calls = globalThis.__architectureProbeCalls ??= [];
const notify = async (operation, path, phase, error) => {
  calls.push([operation, String(path), phase]);
  if (typeof globalThis.__architectureProbeHook === "function") {
    await globalThis.__architectureProbeHook({ operation, path: String(path), phase, error });
  }
};
export async function lstat(...args) {
  try { const result = await actual.lstat(...args); await notify("lstat", args[0], "after", undefined); return result; }
  catch (error) { await notify("lstat", args[0], "error", error); throw error; }
}
export async function readdir(...args) {
  try { const result = await actual.readdir(...args); await notify("readdir", args[0], "after", undefined); return result; }
  catch (error) { await notify("readdir", args[0], "error", error); throw error; }
}
export async function realpath(...args) {
  try { const result = await actual.realpath(...args); await notify("realpath", args[0], "after", undefined); return result; }
  catch (error) { await notify("realpath", args[0], "error", error); throw error; }
}
export async function readFile(...args) {
  try { const result = await actual.readFile(...args); await notify("readFile", args[0], "after", undefined); return result; }
  catch (error) { await notify("readFile", args[0], "error", error); throw error; }
}
`),
  ]);
  await symlink(NODE_MODULES_PATH, join(moduleRoot, "node_modules"), "dir");
  const loadModule = createRequire(import.meta.url);
  return Promise.resolve(loadModule(join(moduleRoot, "scripts/check-architecture.mjs")) as ProbeScannerModule);
}

async function createCliProject(options: Readonly<{ finding?: boolean; invalidFixture?: boolean }> = {}) {
  const root = await createFixtureRoot();
  await Promise.all([
    writeFile(join(root, "scripts/check-architecture.mjs"), await readFile(SCANNER_PATH)),
    writeFile(join(root, "scripts/generate-entrypoints.mjs"), await readFile(GENERATOR_PATH)),
    symlink(NODE_MODULES_PATH, join(root, "node_modules"), "dir"),
  ]);
  if (options.finding === true) {
    await writeRelative(root, "packages/sdk/src/fixture/domain.ts", 'import "../host/contract.js";\n');
  }
  if (options.invalidFixture === true) {
    await writeFile(join(root, "packages/sdk/test/fixtures/item-01/illegal-imports.v2.json"), "{}\n");
  }
  return root;
}

function runCli(root: string, args: readonly string[]) {
  return spawnSync("node", ["scripts/check-architecture.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
  });
}

async function snapshotValidationInputs(): Promise<readonly string[]> {
  const rows: string[] = [];
  const visit = async (path: string): Promise<void> => {
    const stat = await lstat(path, { bigint: true });
    const kind = stat.isFile() ? "file" : stat.isDirectory() ? "directory" : stat.isSymbolicLink() ? "symlink" : "other";
    rows.push([relative(ROOT, path).replaceAll("\\", "/"), kind, stat.mode, stat.size, stat.mtimeNs, stat.ctimeNs, stat.isFile() ? sha256(await readFile(path)) : ""].join("\0"));
    if (stat.isDirectory()) for (const name of (await readdir(path)).sort(compareCodeUnits)) await visit(join(path, name));
  };
  await visit(LOCK_PATH);
  await visit(NODE_MODULES_PATH);
  return rows;
}

async function snapshotTree(root: string): Promise<readonly string[]> {
  const rows: string[] = [];
  const visit = async (path: string): Promise<void> => {
    const stat = await lstat(path, { bigint: true });
    const kind = stat.isFile() ? "file" : stat.isDirectory() ? "directory" : stat.isSymbolicLink() ? "symlink" : "other";
    rows.push([relative(root, path).replaceAll("\\", "/") || ".", kind, stat.mode, stat.size, stat.mtimeNs, stat.ctimeNs, stat.isFile() ? sha256(await readFile(path)) : ""].join("\0"));
    if (stat.isDirectory()) for (const name of (await readdir(path)).sort(compareCodeUnits)) await visit(join(path, name));
  };
  await visit(root);
  return rows;
}

async function sourceRows(root: string): Promise<readonly Readonly<{ relativeRef: string; byteLength: number; contentDigest: string }>[]> {
  const rows: Array<{ relativeRef: string; byteLength: number; contentDigest: string }> = [];
  const visit = async (path: string): Promise<void> => {
    const stat = await lstat(path);
    if (stat.isDirectory()) {
      for (const name of (await readdir(path)).sort(compareCodeUnits)) {
        const child = join(path, name);
        const relativeRef = relative(root, child).replaceAll("\\", "/");
        const sdkProductionDirectory = relativeRef.startsWith("packages/sdk/src/");
        if (!IGNORED_DIRECTORIES.has(name) || sdkProductionDirectory) await visit(child);
      }
      return;
    }
    if (stat.isFile() && SOURCE_EXTENSIONS.has(extname(path))) {
      const bytes = await readFile(path);
      rows.push({ relativeRef: relative(root, path).replaceAll("\\", "/"), byteLength: bytes.byteLength, contentDigest: sha256(bytes) });
    }
  };
  for (const name of ["packages", "scripts", "examples", "templates"]) {
    try { await visit(join(root, name)); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  }
  return rows.sort((left, right) => compareCodeUnits(left.relativeRef, right.relativeRef));
}

async function packageRows(root: string): Promise<readonly Readonly<{ relativeRef: string; byteLength: number; contentDigest: string }>[]> {
  const rows: Array<{ relativeRef: string; byteLength: number; contentDigest: string }> = [];
  const add = async (path: string) => {
    const bytes = await readFile(path);
    rows.push({ relativeRef: relative(root, path).replaceAll("\\", "/"), byteLength: bytes.byteLength, contentDigest: sha256(bytes) });
  };
  const visit = async (path: string): Promise<void> => {
    for (const name of (await readdir(path)).sort(compareCodeUnits)) {
      const child = join(path, name);
      const relativeRef = relative(root, child).replaceAll("\\", "/");
      const sdkProductionDirectory = relativeRef.startsWith("packages/sdk/src/");
      if (IGNORED_DIRECTORIES.has(name) && !sdkProductionDirectory) continue;
      const stat = await lstat(child);
      if (stat.isDirectory()) await visit(child);
      else if (stat.isFile() && name === "package.json") await add(child);
    }
  };
  await add(join(root, "package.json"));
  for (const name of ["packages", "examples", "templates"]) {
    try { await visit(join(root, name)); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  }
  return rows.sort((left, right) => compareCodeUnits(left.relativeRef, right.relativeRef));
}

describe("architecture scanner v2", () => {
  it("CASE-001 imports without scan I/O or process mutation and exposes exactly three exports", async () => {
    globalThis.__architectureProbeCalls = [];
    globalThis.__architectureProbeHook = undefined;
    const beforeExitCode = process.exitCode;
    const module = await createProbeScanner();
    expect(Object.keys(module).sort(compareCodeUnits)).toEqual([
      "ArchitectureScannerError",
      "checkArchitecture",
      "resolveExport",
    ]);
    expect(globalThis.__architectureProbeCalls).toEqual([]);
    expect(process.exitCode).toBe(beforeExitCode);
  });

  it("CASE-002 resolves the literal 21-row truth without capability state", async () => {
    for (const row of EXPECTED_ROWS) {
      for (const environment of row.environments) {
        const resolution = await resolveExport(row.specifier, environment);
        expect(resolution).toEqual({
          specifier: row.specifier,
          importPath: row.importPath,
          typesPath: row.typesPath,
          environments: [...row.environments],
        });
        expect(Object.keys(resolution)).toEqual(["specifier", "importPath", "typesPath", "environments"]);
        expectDeepFrozen(resolution);
        expect(JSON.stringify(resolution)).not.toContain("implemented");
        expect(JSON.stringify(resolution)).not.toContain("ready");
      }
    }
    await expectScannerError(
      () => resolveExport("@prologue/sdk/not-public", "node"),
      "DEEP_IMPORT_FORBIDDEN",
      "package-manifest",
    );
    await expectScannerError(
      () => resolveExport("@unknown/sdk", "node"),
      "PACKAGE_EXPORT_UNKNOWN",
      "package-manifest",
    );
    await expectScannerError(
      () => resolveExport("@prologue/sdk/host/tauri", "browser"),
      "PACKAGE_TARGET_UNSUPPORTED",
      "package-manifest",
    );
    for (const invalid of [undefined, null, 1, {}, Symbol("specifier")]) {
      await expectScannerError(() => resolveExport(invalid, "node"), "PACKAGE_EXPORT_UNKNOWN", "package-manifest");
    }
  });

  it("CASE-003 ignores inert import-like text while extracting a real edge", async () => {
    const inertRoot = await createFixtureRoot();
    await writeRelative(inertRoot, "packages/sdk/src/fixture/domain/inert.ts", [
      '// import "../../host/contract.js";',
      'const ordinary = "require(\\"../../host/contract.js\\")";',
      'const pattern = /import\\(\"..\\/..\\/host\\/contract.js\"\\)/;',
      "const template = `import(\"../../host/contract.js\")`;",
      'import type { ExactRef } from "../../kernel/identity.js";',
      "export type T = ExactRef<\"fixture\">;",
      "void ordinary; void pattern; void template;",
      "",
    ].join("\n"));
    const inert = await scanFixture(inertRoot);
    expect(inert.verdict).toBe("passed");
    expect(inert.totalFindingCount).toBe(0);

    const realRoot = await createFixtureRoot();
    await writeRelative(realRoot, "packages/sdk/src/fixture/domain/real.ts", [
      'const inert = "import \\\"../../host/contract.js\\\"";',
      'import "../../host/contract.js";',
      "void inert;",
      "",
    ].join("\n"));
    const real = await scanFixture(realRoot);
    expect(real.findings).toEqual([{
      ruleId: "DOMAIN_DEPENDENCY_DIRECTION",
      relativeRef: "packages/sdk/src/fixture/domain/real.ts",
      contentDigest: sha256(await readFile(join(realRoot, "packages/sdk/src/fixture/domain/real.ts"))),
      code: "ARCHITECTURE_LAYER_VIOLATION",
    }]);
  });

  it("CASE-003A scans repository-tool directory names inside SDK production source", async () => {
    const root = await createFixtureRoot();
    const directoryNames = [".generated", "coverage", "dist", "node_modules", "target"] as const;
    await Promise.all(directoryNames.map((directoryName) => writeRelative(
      root,
      `packages/sdk/src/model/core/domain/${directoryName}/rogue.ts`,
      'import "../../../../host/contract.js";\n',
    )));
    const report = await scanFixture(root);
    expect(report.findings.map((finding) => finding.relativeRef)).toEqual(directoryNames
      .map((directoryName) => `packages/sdk/src/model/core/domain/${directoryName}/rogue.ts`)
      .sort(compareCodeUnits));
    expect(report.findings.every((finding) =>
      finding.ruleId === "DOMAIN_DEPENDENCY_DIRECTION"
      && finding.code === "ARCHITECTURE_LAYER_VIOLATION")).toBe(true);
  });

  it("CASE-004 treats every static/type dependency form as a real layer edge", async () => {
    const forms = [
      'import value from "../../host/contract.js"; void value;\n',
      'import "../../host/contract.js";\n',
      'import type { ExactRef } from "../../host/contract.js"; export type T = ExactRef<"x">;\n',
      'export { createHostRequestId } from "../../host/contract.js";\n',
      'export type { ExactRef } from "../../host/contract.js";\n',
      'import host = require("../../host/contract.js"); void host;\n',
      'export type T = import("../../host/contract.js").ExactRef<"x">;\n',
      '/** @typedef {import("../../host/contract.js").ExactRef<"x">} Ref */\nexport {};\n',
    ] as const;
    for (const [index, source] of forms.entries()) {
      const root = await createFixtureRoot();
      const relativeRef = `packages/sdk/src/fixture/domain/form-${String(index).padStart(2, "0")}.ts`;
      await writeRelative(root, relativeRef, source);
      const report = await scanFixture(root);
      expect(report.findings).toEqual([{
        ruleId: "DOMAIN_DEPENDENCY_DIRECTION",
        relativeRef,
        contentDigest: sha256(source),
        code: "ARCHITECTURE_LAYER_VIOLATION",
      }]);
    }
  });

  it("CASE-005 extracts literal dynamic imports, requires, substitutions and shadowed require", async () => {
    const forms = [
      'void import("../../host/contract.js");\n',
      'void require("../../host/contract.js");\n',
      'void import(`../../host/contract.js`);\n',
      'const text = `${import("../../host/contract.js")}`; void text;\n',
      'function f(require: (value: string) => unknown) { return require("../../host/contract.js"); } void f;\n',
    ] as const;
    for (const [index, source] of forms.entries()) {
      const root = await createFixtureRoot();
      const relativeRef = `packages/sdk/src/fixture/domain/dynamic-${index}.ts`;
      await writeRelative(root, relativeRef, source);
      const report = await scanFixture(root);
      expect(report.findings).toEqual([{
        ruleId: "DOMAIN_DEPENDENCY_DIRECTION",
        relativeRef,
        contentDigest: sha256(source),
        code: "ARCHITECTURE_LAYER_VIOLATION",
      }]);
    }
  });

  it("CASE-006 fails closed on every nonliteral dynamic dependency", async () => {
    for (const source of [
      'const target = "../../host/contract.js"; void import(target);\n',
      'const target = "../../host/contract.js"; void require(target);\n',
      'const suffix = "contract.js"; void import(`../../host/${suffix}`);\n',
      'void require();\n',
    ]) {
      const root = await createFixtureRoot();
      await writeRelative(root, "packages/sdk/src/fixture/domain/nonliteral.ts", source);
      await expectScannerError(
        () => scanFixture(root),
        "ARCHITECTURE_DEPENDENCY_UNRESOLVED",
        "source",
      );
    }
  });

  it("CASE-007 rejects malformed source/JSON and every forbidden raw-byte form", async () => {
    for (const [extension, bytes] of [
      ["ts", "import {;\n"],
      ["js", "export {;\n"],
    ] as const) {
      const root = await createFixtureRoot();
      await writeRelative(root, `packages/sdk/src/fixture/domain/malformed.${extension}`, bytes);
      await expectScannerError(() => scanFixture(root), "ARCHITECTURE_PARSE_FAILED", "source");
    }

    const malformedPackage = await createFixtureRoot();
    await writeRelative(malformedPackage, "packages/extra/package.json", "{\"dependencies\":\n");
    await expectScannerError(() => scanFixture(malformedPackage), "ARCHITECTURE_PARSE_FAILED", "source");

    const fixtureBytes = await readFile(FIXTURE_PATH);
    const fixtureText = fixtureBytes.toString("utf8");
    const invalidFixtures = [
      Buffer.from(fixtureText.replace('  "schemaVersion": 2,', '  "schemaVersion": 2,\n  "schemaVersion": 2,')),
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), fixtureBytes]),
      Buffer.from(fixtureText.replace("\n", "\r\n")),
      Buffer.concat([fixtureBytes.subarray(0, -1), Buffer.from("\0\n")]),
      fixtureBytes.subarray(0, -1),
    ];
    for (const bytes of invalidFixtures) {
      const root = await createFixtureRoot({ fixtureBytes: bytes });
      await expectScannerError(() => scanFixture(root), "ARCHITECTURE_FIXTURE_INVALID", "fixture");
    }

    for (const bytes of [
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("export {};\n")]),
      Buffer.from("export {};\r\n"),
      Buffer.from("export {};\0\n"),
      Buffer.from("export {};")
    ]) {
      const root = await createFixtureRoot();
      await writeRelative(root, "packages/sdk/src/fixture/domain/raw.ts", bytes);
      await expectScannerError(() => scanFixture(root), "ARCHITECTURE_PARSE_FAILED", "source");
    }
  });

  it("CASE-008 enforces Domain direction and keeps the accepted Session sources positive", async () => {
    const production = await checkArchitecture({ mode: "production" });
    expect(production.findings.filter((finding) =>
      finding.relativeRef === "packages/sdk/src/session/core/domain/operation-ref.ts"
      || finding.relativeRef === "packages/sdk/src/session/core/domain/session-lifecycle.ts"
    )).toEqual([]);

    const positiveRoot = await createFixtureRoot();
    await Promise.all([
      writeRelative(positiveRoot, "packages/sdk/src/alpha/domain/same.ts", 'import "./value.js";\n'),
      writeRelative(positiveRoot, "packages/sdk/src/alpha/domain/kernel.ts", 'import "../../kernel/identity.js";\n'),
    ]);
    expect((await scanFixture(positiveRoot)).findings).toEqual([]);

    const nestedPositiveRoot = await createFixtureRoot();
    await Promise.all([
      writeRelative(nestedPositiveRoot, "packages/sdk/src/alpha/core/domain/same.ts", 'import "./value.js";\n'),
      writeRelative(nestedPositiveRoot, "packages/sdk/src/alpha/core/domain/kernel.ts", 'import "../../../kernel/identity.js";\n'),
    ]);
    expect((await scanFixture(nestedPositiveRoot)).findings).toEqual([]);

    const denied = [
      'import "../../host/contract.js";\n',
      'import "../adapter/value.js";\n',
      'import "../provider/value.js";\n',
      'import "../repository/value.js";\n',
      'import "../application/value.js";\n',
      'import "../ports/value.js";\n',
      'import "../public/value.js";\n',
      'import "../../beta/domain/value.js";\n',
      'import "node:fs";\n',
      'import type { ExactRef } from "../../host/contract.js"; export type T = ExactRef<"operation">;\n',
    ] as const;
    for (const [index, source] of denied.entries()) {
      const root = await createFixtureRoot();
      const relativeRef = `packages/sdk/src/alpha/domain/denied-${index}.ts`;
      await writeRelative(root, relativeRef, source);
      expect((await scanFixture(root)).findings).toEqual([{
        ruleId: "DOMAIN_DEPENDENCY_DIRECTION",
        relativeRef,
        contentDigest: sha256(source),
        code: "ARCHITECTURE_LAYER_VIOLATION",
      }]);
    }

    const nestedDenied = [
      'import "../../../host/contract.js";\n',
      'import "../../adapters/value.js";\n',
      'import "../application/value.js";\n',
      'import "../ports/value.js";\n',
      'import "../../public/value.js";\n',
      'import "../../../beta/core/domain/value.js";\n',
      'import "node:fs";\n',
      'import type { ExactRef } from "../../../host/contract.js"; export type T = ExactRef<"operation">;\n',
    ] as const;
    for (const [index, source] of nestedDenied.entries()) {
      const root = await createFixtureRoot();
      const relativeRef = `packages/sdk/src/alpha/core/domain/denied-${index}.ts`;
      await writeRelative(root, relativeRef, source);
      expect((await scanFixture(root)).findings).toEqual([{
        ruleId: "DOMAIN_DEPENDENCY_DIRECTION",
        relativeRef,
        contentDigest: sha256(source),
        code: "ARCHITECTURE_LAYER_VIOLATION",
      }]);
    }
  }, 30_000);

  it("CASE-009 enforces the exact Application allow and deny matrix", async () => {
    const allowed = [
      'import "../../kernel/identity.js";\n',
      'import "../domain/value.js";\n',
      'import "./value.js";\n',
      'import "../ports/value.js";\n',
      'import "../public/value.js";\n',
      'import "../../beta/public/value.js";\n',
    ] as const;
    for (const source of allowed) {
      const root = await createFixtureRoot();
      await writeRelative(root, "packages/sdk/src/alpha/application/allowed.ts", source);
      expect((await scanFixture(root)).findings).toEqual([]);
    }
    const denied = [
      'import "../../host/contract.js";\n',
      'import "../adapter/value.js";\n',
      'import "../storage/value.js";\n',
      'import "../repository/value.js";\n',
      'import "../../beta/domain/value.js";\n',
      'import "../../beta/application/value.js";\n',
      'import "node:path";\n',
    ] as const;
    for (const [index, source] of denied.entries()) {
      const root = await createFixtureRoot();
      const relativeRef = `packages/sdk/src/alpha/application/denied-${index}.ts`;
      await writeRelative(root, relativeRef, source);
      expect((await scanFixture(root)).findings).toEqual([{
        ruleId: "APPLICATION_DEPENDENCY_DIRECTION",
        relativeRef,
        contentDigest: sha256(source),
        code: "ARCHITECTURE_LAYER_VIOLATION",
      }]);
    }

    const nestedAllowed = [
      'import "../../../kernel/identity.js";\n',
      'import "../domain/value.js";\n',
      'import "./value.js";\n',
      'import "../ports/value.js";\n',
    ] as const;
    for (const source of nestedAllowed) {
      const root = await createFixtureRoot();
      await writeRelative(root, "packages/sdk/src/alpha/core/application/allowed.ts", source);
      expect((await scanFixture(root)).findings).toEqual([]);
    }

    const nestedDenied = [
      'import "../../../host/contract.js";\n',
      'import "../../adapters/value.js";\n',
      'import "../../public/value.js";\n',
      'import "../../../beta/public/value.js";\n',
      'import "../../../beta/core/domain/value.js";\n',
      'import "../../../beta/core/application/value.js";\n',
      'import "node:path";\n',
    ] as const;
    for (const [index, source] of nestedDenied.entries()) {
      const root = await createFixtureRoot();
      const relativeRef = `packages/sdk/src/alpha/core/application/denied-${index}.ts`;
      await writeRelative(root, relativeRef, source);
      expect((await scanFixture(root)).findings).toEqual([{
        ruleId: "APPLICATION_DEPENDENCY_DIRECTION",
        relativeRef,
        contentDigest: sha256(source),
        code: "ARCHITECTURE_LAYER_VIOLATION",
      }]);
    }

    const coreSurfaceRoot = await createFixtureRoot();
    await writeRelative(
      coreSurfaceRoot,
      "packages/sdk/src/alpha/core/index.ts",
      [
        'export * from "./domain/value.js";',
        'export * from "./application/value.js";',
        'export type * from "./ports/value.js";',
        'export type * from "../../kernel/identity.js";',
      ].join("\n") + "\n",
    );
    expect((await scanFixture(coreSurfaceRoot)).findings).toEqual([]);

    for (const source of [
      'export * from "../public/value.js";\n',
      'export * from "../adapters/value.js";\n',
      'export * from "../../beta/core/application/value.js";\n',
      'import "node:path";\n',
    ]) {
      const root = await createFixtureRoot();
      const relativeRef = `packages/sdk/src/alpha/core/index.ts`;
      await writeRelative(root, relativeRef, source);
      expect((await scanFixture(root)).findings).toEqual([{
        ruleId: "APPLICATION_DEPENDENCY_DIRECTION",
        relativeRef,
        contentDigest: sha256(source),
        code: "ARCHITECTURE_LAYER_VIOLATION",
      }]);
    }

    for (const relativeRef of [
      "packages/sdk/src/alpha/core/public/value.ts",
      "packages/sdk/src/alpha/core/adapters/value.ts",
      "packages/sdk/src/alpha/core/testing/value.ts",
      "packages/sdk/src/alpha/core/unknown/value.ts",
      "packages/sdk/src/alpha/core/domain.ts",
      "packages/sdk/src/alpha/core/value.ts",
      "packages/sdk/src/alpha/core/index.js",
      "packages/sdk/src/alpha/core/index.mjs",
      "packages/sdk/src/alpha/core/index.tsx",
    ]) {
      const root = await createFixtureRoot();
      await writeRelative(root, relativeRef, "export {};\n");
      await expectScannerError(() => scanFixture(root), "ARCHITECTURE_PATH_INVALID", "source");
    }

    const platformCoreRoot = await createFixtureRoot();
    await Promise.all([
      "composition", "host", "observability", "storage", "testing",
    ].map((owner) => writeRelative(
      platformCoreRoot,
      `packages/sdk/src/${owner}/core/runtime.ts`,
      "export {};\n",
    )));
    expect((await scanFixture(platformCoreRoot)).findings).toEqual([]);

    const publicCoreSurfaceRoot = await createFixtureRoot();
    await Promise.all([
      writeRelative(publicCoreSurfaceRoot, "packages/sdk/src/alpha/core/index.ts", "export {};\n"),
      writeRelative(publicCoreSurfaceRoot, "packages/sdk/src/alpha/public/facade.ts", 'export * from "../core/index.js";\n'),
    ]);
    expect((await scanFixture(publicCoreSurfaceRoot)).findings).toEqual([]);

    const nestedPortsPositiveRoot = await createFixtureRoot();
    await Promise.all([
      writeRelative(nestedPortsPositiveRoot, "packages/sdk/src/alpha/core/ports/domain.ts", 'import type {} from "../domain/value.js";\n'),
      writeRelative(nestedPortsPositiveRoot, "packages/sdk/src/alpha/core/ports/same.ts", 'import type {} from "./value.js";\n'),
      writeRelative(nestedPortsPositiveRoot, "packages/sdk/src/alpha/core/ports/kernel.ts", 'import type {} from "../../../kernel/identity.js";\n'),
    ]);
    expect((await scanFixture(nestedPortsPositiveRoot)).findings).toEqual([]);

    const nestedPortsDenied = [
      'import type {} from "../../../host/contract.js";\n',
      'import type {} from "../../adapters/value.js";\n',
      'import type {} from "../../extensions/value.js";\n',
      'import type {} from "../../public/value.js";\n',
      'import type {} from "../../testing/value.js";\n',
      'import type {} from "../../../composition/core/runtime.js";\n',
      'import type {} from "../application/value.js";\n',
      'import type {} from "../../../beta/core/domain/value.js";\n',
      'import type {} from "../../../beta/core/ports/value.js";\n',
      'import type {} from "node:fs";\n',
    ] as const;
    for (const [index, source] of nestedPortsDenied.entries()) {
      const root = await createFixtureRoot();
      const relativeRef = `packages/sdk/src/alpha/core/ports/denied-${index}.ts`;
      await writeRelative(root, relativeRef, source);
      expect((await scanFixture(root)).findings).toEqual([{
        ruleId: "APPLICATION_DEPENDENCY_DIRECTION",
        relativeRef,
        contentDigest: sha256(source),
        code: "ARCHITECTURE_LAYER_VIOLATION",
      }]);
    }
  });

  it("CASE-010 enforces the exact public-facade allow and deny matrix", async () => {
    const allowed = [
      'import "../../kernel/identity.js";\n',
      'import "../application/value.js";\n',
      'import "./value.js";\n',
      'import "../../beta/public/value.js";\n',
    ] as const;
    for (const source of allowed) {
      const root = await createFixtureRoot();
      await writeRelative(root, "packages/sdk/src/alpha/public/allowed.ts", source);
      expect((await scanFixture(root)).findings).toEqual([]);
    }
    const denied = [
      'import "../domain/value.js";\n',
      'import "../ports/value.js";\n',
      'import "../adapter/value.js";\n',
      'import "../../host/contract.js";\n',
      'import "../storage/value.js";\n',
      'import "../repository/value.js";\n',
      'import "../composition/value.js";\n',
      'import "../provider/value.js";\n',
      'import "node:path";\n',
    ] as const;
    for (const [index, source] of denied.entries()) {
      const root = await createFixtureRoot();
      const relativeRef = `packages/sdk/src/alpha/public/denied-${index}.ts`;
      await writeRelative(root, relativeRef, source);
      expect((await scanFixture(root)).findings).toEqual([{
        ruleId: "PUBLIC_FACADE_DEPENDENCY_DIRECTION",
        relativeRef,
        contentDigest: sha256(source),
        code: "ARCHITECTURE_LAYER_VIOLATION",
      }]);
    }
  });

  it("CASE-011 permits exactly 21 consumer imports and rejects every deep route", async () => {
    const allowedRoot = await createFixtureRoot();
    await writeRelative(
      allowedRoot,
      "examples/app/main.ts",
      `${EXPECTED_ROWS.map((row) => `import ${JSON.stringify(row.specifier)};`).join("\n")}\n`,
    );
    expect((await scanFixture(allowedRoot)).findings).toEqual([]);

    const denied = [
      'import "@prologue/sdk/private";\n',
      'import "../../packages/sdk/src/package-info.ts";\n',
      'import "../../packages/sdk/dist/index.js";\n',
      'import "packages/sdk/src/package-info.ts";\n',
    ] as const;
    for (const [index, source] of denied.entries()) {
      const root = await createFixtureRoot();
      const relativeRef = `templates/app/deep-${index}.ts`;
      await writeRelative(root, relativeRef, source);
      expect((await scanFixture(root)).findings).toEqual([{
        ruleId: "CONSUMER_PUBLIC_IMPORT_BOUNDARY",
        relativeRef,
        contentDigest: sha256(source),
        code: "DEEP_IMPORT_FORBIDDEN",
      }]);
    }

    const unavailable = await resolveExport("@prologue/sdk/agent", "browser");
    expect(unavailable).toEqual({
      specifier: "@prologue/sdk/agent",
      importPath: "./dist/agent.js",
      typesPath: "./dist/agent.d.ts",
      environments: [...SHARED],
    });
  });

  it("CASE-012 rejects Adeptify source and all runtime package maps but not dev-only keys", async () => {
    for (const source of ['import "@adeptify";\n', 'import "@adeptify/runtime";\n']) {
      const root = await createFixtureRoot();
      const relativeRef = "scripts/adeptify.ts";
      await writeRelative(root, relativeRef, source);
      expect((await scanFixture(root)).findings).toEqual([{
        ruleId: "ADEPTIFY_RUNTIME_DEPENDENCY",
        relativeRef,
        contentDigest: sha256(source),
        code: "FORBIDDEN_DEPENDENCY",
      }]);
    }
    for (const map of ["dependencies", "optionalDependencies", "peerDependencies"] as const) {
      const root = await createFixtureRoot();
      const relativeRef = `packages/${map}/package.json`;
      const text = `${JSON.stringify({ name: map, [map]: { "@adeptify/runtime": "1.0.0" } }, null, 2)}\n`;
      await writeRelative(root, relativeRef, text);
      expect((await scanFixture(root)).findings).toEqual([{
        ruleId: "ADEPTIFY_RUNTIME_DEPENDENCY",
        relativeRef,
        contentDigest: sha256(text),
        code: "FORBIDDEN_DEPENDENCY",
      }]);
    }
    const devRoot = await createFixtureRoot();
    await writeRelative(devRoot, "packages/dev/package.json", `${JSON.stringify({ name: "dev", devDependencies: { "@adeptify/test": "1" } }, null, 2)}\n`);
    expect((await scanFixture(devRoot)).findings).toEqual([]);
  });

  it("CASE-013 returns the canonical first 200 of 201 unique findings", async () => {
    const root = await createFixtureRoot();
    const expectedRefs = Array.from({ length: 201 }, (_, index) =>
      `packages/sdk/src/f${String(index).padStart(3, "0")}/domain/bad.ts`
    );
    const source = 'import "../../host/contract.js";\n';
    await Promise.all(expectedRefs.map((relativeRef) => writeRelative(root, relativeRef, source)));
    const report = await scanFixture(root);
    expect(report.verdict).toBe("failed");
    expect(report.totalFindingCount).toBe(201);
    expect(report.findings).toHaveLength(200);
    expect(report.truncated).toBe(true);
    expect(report.findings.map((finding) => finding.relativeRef)).toEqual(expectedRefs.slice(0, 200));
    expect(report.findings.every((finding) => finding.ruleId === "DOMAIN_DEPENDENCY_DIRECTION"
      && finding.code === "ARCHITECTURE_LAYER_VIOLATION"
      && finding.contentDigest === sha256(source))).toBe(true);
    expectReportIntegrity(report);
  });

  it("CASE-014 is invariant to source/package creation order and independently recomputes set digests", async () => {
    const relativeSources = [
      "packages/sdk/src/alpha/domain/a.ts",
      "packages/sdk/src/alpha/domain/b.ts",
      "scripts/a.ts",
      "examples/a.ts",
      "templates/a.ts",
    ] as const;
    const relativePackages = ["packages/a/package.json", "examples/a/package.json", "templates/a/package.json"] as const;
    const roots = [await createFixtureRoot(), await createFixtureRoot()] as const;
    for (const [rootIndex, root] of roots.entries()) {
      const sources = rootIndex === 0 ? relativeSources : [...relativeSources].reverse();
      const packages = rootIndex === 0 ? relativePackages : [...relativePackages].reverse();
      for (const relativeRef of sources) await writeRelative(root, relativeRef, "export {};\n");
      for (const relativeRef of packages) await writeRelative(root, relativeRef, '{"name":"ordered"}\n');
    }
    const [first, second] = await Promise.all([scanFixture(roots[0]), scanFixture(roots[1])]);
    expect(canonicalJson(first)).toBe(canonicalJson(second));
    expect(first.sourceSetDigest).toBe(taggedDigest("prologue-architecture-source-set-v1", await sourceRows(roots[0]!)));
    expect(first.packageManifestSetDigest).toBe(taggedDigest("prologue-architecture-package-set-v1", await packageRows(roots[0]!)));
    expectReportIntegrity(first);
    expectReportIntegrity(second);
  });

  it("CASE-015 rejects symlink/special paths and every observable identity transition", async () => {
    const symlinkTarget = await createFixtureRoot();
    const fileLinkRoot = await createFixtureRoot();
    const fileLink = join(fileLinkRoot, "packages/sdk/src/fixture/domain/link.ts");
    await mkdir(dirname(fileLink), { recursive: true });
    await symlink(join(symlinkTarget, "scripts/generate-entrypoints.mjs"), fileLink, "file");
    await expectScannerError(() => scanFixture(fileLinkRoot), "ARCHITECTURE_PATH_INVALID", "scan-root");

    const directoryLinkRoot = await createFixtureRoot();
    await symlink(join(symlinkTarget, "scripts"), join(directoryLinkRoot, "examples"), "dir");
    await expectScannerError(() => scanFixture(directoryLinkRoot), "ARCHITECTURE_PATH_INVALID", "scan-root");

    const realRoot = await createFixtureRoot();
    const rootLink = `${realRoot}-link`;
    temporaryRoots.add(rootLink);
    await symlink(realRoot, rootLink, "dir");
    await expectScannerError(() => scanFixture(rootLink), "ARCHITECTURE_PATH_INVALID", "scan-root");

    const socketRoot = await createFixtureRoot();
    const socketPath = join(socketRoot, "packages/sdk/src/fixture/domain/socket.ts");
    await mkdir(dirname(socketPath), { recursive: true });
    const shortRoot = await mkdtemp("/tmp/prologue-architecture-socket-");
    temporaryRoots.add(shortRoot);
    const aliasDirectory = join(shortRoot, "d");
    await symlink(dirname(socketPath), aliasDirectory, "dir");
    const server = createServer();
    openServers.add(server);
    await new Promise<void>((done, reject) => {
      server.once("error", reject);
      server.listen(join(aliasDirectory, basename(socketPath)), done);
    });
    expect((await lstat(socketPath)).isSocket()).toBe(true);
    await expectScannerError(() => scanFixture(socketRoot), "ARCHITECTURE_PATH_INVALID", "scan-root");

    const parentSwapRoot = await createFixtureRoot();
    const swapRef = "packages/sdk/src/fixture/domain/swap.ts";
    const swapPath = await writeRelative(parentSwapRoot, swapRef, "export {};\n");
    const swapParent = dirname(swapPath);
    const swapBackup = `${swapParent}-old`;
    const parentProbe = await createProbeScanner();
    let parentSwapped = false;
    globalThis.__architectureProbeCalls = [];
    globalThis.__architectureProbeHook = async ({ operation, path, phase }) => {
      if (!parentSwapped && operation === "readFile" && phase === "after" && path === swapPath) {
        parentSwapped = true;
        await rename(swapParent, swapBackup);
        await mkdir(swapParent, { recursive: true });
        await writeFile(join(swapParent, "swap.ts"), "export {};\n");
      }
    };
    await expectCopiedScannerError(
      () => parentProbe.checkArchitecture({ mode: "fixture", root: parentSwapRoot }),
      "ARCHITECTURE_PATH_INVALID",
      "scan-root",
    );
    expect(parentSwapped).toBe(true);

    const recreateRoot = await createFixtureRoot();
    const recreatePath = await writeRelative(recreateRoot, "packages/sdk/src/fixture/domain/recreate.ts", "export {};\n");
    const recreateProbe = await createProbeScanner();
    let recreated = false;
    globalThis.__architectureProbeHook = async ({ operation, path, phase }) => {
      if (!recreated && operation === "readFile" && phase === "after" && path === recreatePath) {
        recreated = true;
        await rm(path);
        await writeFile(path, "export {};\n");
      }
    };
    await expectCopiedScannerError(
      () => recreateProbe.checkArchitecture({ mode: "fixture", root: recreateRoot }),
      "ARCHITECTURE_PATH_INVALID",
      "scan-root",
    );
    expect(recreated).toBe(true);

    const appearRoot = await createFixtureRoot();
    const appearProbe = await createProbeScanner();
    let appeared = false;
    globalThis.__architectureProbeHook = async ({ operation, path, phase }) => {
      if (!appeared && operation === "lstat" && phase === "error" && path === join(appearRoot, "examples")) {
        appeared = true;
        await writeRelative(appearRoot, "examples/app.ts", "export {};\n");
      }
    };
    await expectCopiedScannerError(
      () => appearProbe.checkArchitecture({ mode: "fixture", root: appearRoot }),
      "ARCHITECTURE_PATH_INVALID",
      "scan-root",
    );
    expect(appeared).toBe(true);

    const disappearRoot = await createFixtureRoot();
    const disappearPath = await writeRelative(disappearRoot, "templates/app.ts", "export {};\n");
    const disappearProbe = await createProbeScanner();
    let disappeared = false;
    globalThis.__architectureProbeHook = async ({ operation, path, phase }) => {
      if (!disappeared && operation === "readFile" && phase === "after" && path === disappearPath) {
        disappeared = true;
        await rm(join(disappearRoot, "templates"), { recursive: true });
      }
    };
    await expectCopiedScannerError(
      () => disappearProbe.checkArchitecture({ mode: "fixture", root: disappearRoot }),
      "ARCHITECTURE_PATH_INVALID",
      "scan-root",
    );
    expect(disappeared).toBe(true);
    globalThis.__architectureProbeHook = undefined;
  }, 30_000);

  it("CASE-016 accepts every exact limit and rejects each plus one", async () => {
    const fileRoot = await createFixtureRoot();
    const exactFile = Buffer.alloc(MAX_FILE_BYTES, 0x20);
    exactFile[exactFile.length - 1] = 0x0a;
    const exactFilePath = await writeRelative(fileRoot, "scripts/exact-file.ts", exactFile);
    expect((await scanFixture(fileRoot)).verdict).toBe("passed");
    const oversizedFile = Buffer.alloc(MAX_FILE_BYTES + 1, 0x20);
    oversizedFile[oversizedFile.length - 1] = 0x0a;
    await writeFile(exactFilePath, oversizedFile);
    await expectScannerError(() => scanFixture(fileRoot), "ARCHITECTURE_SOURCE_UNREADABLE", "source");

    const countRoot = await createFixtureRoot();
    const baseCount = (await sourceRows(countRoot)).length;
    expect(baseCount).toBeLessThan(MAX_SOURCE_FILES);
    await writeInBatches(Array.from({ length: MAX_SOURCE_FILES - baseCount }, (_, index) => ({
      root: countRoot,
      relativeRef: `scripts/count/f${String(index).padStart(5, "0")}.ts`,
      bytes: "\n",
    })));
    expect((await scanFixture(countRoot)).scannedSourceFileCount).toBe(MAX_SOURCE_FILES);
    await writeRelative(countRoot, "scripts/count/overflow.ts", "\n");
    await expectScannerError(() => scanFixture(countRoot), "ARCHITECTURE_SOURCE_UNREADABLE", "source");

    const byteRoot = await createFixtureRoot();
    const initialRows = await sourceRows(byteRoot);
    let remaining = MAX_SOURCE_BYTES - initialRows.reduce((sum, row) => sum + row.byteLength, 0);
    const byteJobs: Array<{ root: string; relativeRef: string; bytes: Uint8Array }> = [];
    let byteIndex = 0;
    while (remaining > 0) {
      const size = Math.min(MAX_FILE_BYTES, remaining);
      const bytes = Buffer.alloc(size, 0x20);
      bytes[bytes.length - 1] = 0x0a;
      byteJobs.push({ root: byteRoot, relativeRef: `scripts/bytes/f${String(byteIndex++).padStart(3, "0")}.ts`, bytes });
      remaining -= size;
    }
    await writeInBatches(byteJobs, 16);
    expect((await scanFixture(byteRoot)).scannedSourceFileCount).toBe(initialRows.length + byteJobs.length);
    await writeRelative(byteRoot, "scripts/bytes/overflow.ts", "\n");
    await expectScannerError(() => scanFixture(byteRoot), "ARCHITECTURE_SOURCE_UNREADABLE", "source");

    const packageRoot = await createFixtureRoot();
    const basePackages = (await packageRows(packageRoot)).length;
    await writeInBatches(Array.from({ length: MAX_PACKAGE_MANIFESTS - basePackages }, (_, index) => ({
      root: packageRoot,
      relativeRef: `packages/package-${String(index).padStart(4, "0")}/package.json`,
      bytes: '{}\n',
    })));
    expect((await scanFixture(packageRoot)).scannedPackageManifestCount).toBe(MAX_PACKAGE_MANIFESTS);
    await writeRelative(packageRoot, "packages/package-overflow/package.json", '{}\n');
    await expectScannerError(() => scanFixture(packageRoot), "ARCHITECTURE_SOURCE_UNREADABLE", "source");
  }, 120_000);

  it("CASE-017 honors cancel/timeout fences, precedence, Proxy normalization and redaction", async () => {
    const root = await createFixtureRoot();
    globalThis.__architectureProbeCalls = [];
    globalThis.__architectureProbeHook = undefined;
    const probe = await createProbeScanner();
    const probeCalls = globalThis.__architectureProbeCalls;
    expect(probeCalls).toEqual([]);

    const invalidController = new AbortController();
    invalidController.abort(REDACTION_SECRET);
    await expectCopiedScannerError(
      () => probe.checkArchitecture({
        mode: "fixture",
        root,
        abort: { signal: invalidController.signal, code: "ARCHITECTURE_SCAN_CANCELLED" },
        extra: true,
      } as never),
      "ARCHITECTURE_INPUT_INVALID",
      "scan-root",
    );
    expect(probeCalls).toEqual([]);

    for (const code of ["ARCHITECTURE_SCAN_CANCELLED", "ARCHITECTURE_SCAN_TIMEOUT"] as const) {
      probeCalls.length = 0;
      const controller = new AbortController();
      controller.abort(REDACTION_SECRET);
      await expectCopiedScannerError(
        () => probe.checkArchitecture({ mode: "fixture", root, abort: { signal: controller.signal, code } }),
        code,
        "abort",
      );
      expect(probeCalls).toEqual([]);
    }

    const midRoot = await createFixtureRoot();
    const midRelativeRef = "packages/sdk/src/fence/domain/mid-collection.ts";
    const midPath = await writeRelative(midRoot, midRelativeRef, "export {};\n");
    probeCalls.length = 0;
    const midController = new AbortController();
    const midEvents: string[] = [];
    globalThis.__architectureProbeHook = ({ operation, path, phase }) => {
      if (operation === "readFile" && path === midPath && phase === "after") {
        midEvents.push(`mid-collection:${midRelativeRef}`);
        midController.abort(REDACTION_SECRET);
      }
    };
    await expectCopiedScannerError(
      () => probe.checkArchitecture({
        mode: "fixture",
        root: midRoot,
        abort: { signal: midController.signal, code: "ARCHITECTURE_SCAN_CANCELLED" },
      }),
      "ARCHITECTURE_SCAN_CANCELLED",
      "abort",
    );
    expect(midEvents).toEqual([`mid-collection:${midRelativeRef}`]);
    expect(probeCalls.at(-1)).toEqual(["readFile", midPath, "after"]);

    const preReportRoot = await createFixtureRoot();
    const preReportRelativeRef = "templates/zz-pre-report.ts";
    const preReportPath = await writeRelative(preReportRoot, preReportRelativeRef, 'import "@prologue/sdk/private";\n');
    probeCalls.length = 0;
    const preReportController = new AbortController();
    const stageEvents: string[] = [];
    let namedReadCount = 0;
    let awaitingTailIdentity = false;
    let collectionTailComplete = false;
    let secondPassStarted = false;
    let preSecondPassSignalChecks = 0;
    let finalSecondPassIdentity = false;
    let postSecondPassSignalChecks = 0;
    let reportConstructionMarkerTriggered = false;
    globalThis.__architectureReportConstructionProbe = () => {
      reportConstructionMarkerTriggered = true;
      stageEvents.push("report-construction:marker");
      throw new Error("TEST_ONLY_REPORT_CONSTRUCTION_POISON");
    };
    const preReportSignal = new Proxy(preReportController.signal, {
      get(target, property) {
        if (property === "aborted") {
          if (collectionTailComplete && !secondPassStarted) preSecondPassSignalChecks += 1;
          if (finalSecondPassIdentity) {
            postSecondPassSignalChecks += 1;
            if (postSecondPassSignalChecks === 4) {
              stageEvents.push("pre-report:abort");
              preReportController.abort(REDACTION_SECRET);
            }
          }
          return preReportController.signal.aborted;
        }
        return Reflect.get(target, property, target) as unknown;
      },
    });
    globalThis.__architectureProbeHook = ({ operation, path, phase }) => {
      if (collectionTailComplete && !secondPassStarted) {
        secondPassStarted = true;
        stageEvents.push("parse-evaluate:completed-before-second-pass");
      }
      if (operation === "readFile" && path === preReportPath && phase === "after") {
        namedReadCount += 1;
        awaitingTailIdentity = true;
        stageEvents.push(`${namedReadCount === 1 ? "collection" : "second-pass"}:${preReportRelativeRef}:read`);
      } else if (awaitingTailIdentity && operation === "realpath" && path === preReportPath && phase === "after") {
        awaitingTailIdentity = false;
        if (namedReadCount === 1) {
          collectionTailComplete = true;
          stageEvents.push(`collection:${preReportRelativeRef}:identity`);
        } else if (namedReadCount === 2) {
          finalSecondPassIdentity = true;
          stageEvents.push(`second-pass:${preReportRelativeRef}:identity`);
        }
      }
    };
    const preReportOutcome = await probe.checkArchitecture({
      mode: "fixture",
      root: preReportRoot,
      abort: { signal: preReportSignal, code: "ARCHITECTURE_SCAN_TIMEOUT" },
    }).then(
      (value) => ({ status: "resolved" as const, value }),
      (error: unknown) => ({ status: "rejected" as const, error }),
    );
    expect(reportConstructionMarkerTriggered).toBe(false);
    if (preReportOutcome.status !== "rejected") {
      throw new Error("expected pre-report abort rejection");
    }
    await expectCopiedScannerError(
      () => { throw preReportOutcome.error; },
      "ARCHITECTURE_SCAN_TIMEOUT",
      "abort",
    );
    expect(namedReadCount).toBe(2);
    expect(preSecondPassSignalChecks).toBeGreaterThan(10);
    expect(postSecondPassSignalChecks).toBe(4);
    expect(stageEvents).toEqual([
      `collection:${preReportRelativeRef}:read`,
      `collection:${preReportRelativeRef}:identity`,
      "parse-evaluate:completed-before-second-pass",
      `second-pass:${preReportRelativeRef}:read`,
      `second-pass:${preReportRelativeRef}:identity`,
      "pre-report:abort",
    ]);
    expect(probeCalls.at(-1)).toEqual(["realpath", preReportPath, "after"]);
    expect(preReportController.signal.aborted).toBe(true);
    globalThis.__architectureProbeHook = undefined;

    const hostile = new Proxy({}, { ownKeys() { throw new Error(`${REDACTION_SECRET}:${ROOT}`); } });
    await expectScannerError(
      () => checkArchitecture(hostile as never),
      "ARCHITECTURE_INPUT_INVALID",
      "scan-root",
    );
    const revoked = Proxy.revocable({ mode: "production" }, {});
    revoked.revoke();
    await expectScannerError(
      () => checkArchitecture(revoked.proxy as never),
      "ARCHITECTURE_INPUT_INVALID",
      "scan-root",
    );
  });

  it("CASE-018 produces byte-identical concurrent reports without writes or shared state", async () => {
    const root = await createFixtureRoot();
    await writeRelative(root, "packages/sdk/src/alpha/domain/value.ts", "export {};\n");
    const before = await snapshotTree(root);
    const [first, second] = await Promise.all([scanFixture(root), scanFixture(root)]);
    expect(canonicalJson(first)).toBe(canonicalJson(second));
    expect(first).not.toBe(second);
    expect(first.findings).not.toBe(second.findings);
    expect(await snapshotTree(root)).toEqual(before);
    expectReportIntegrity(first);
    expectReportIntegrity(second);
  });

  it("CASE-019 ignores the accepted generated header and preserves wire-v3 plan identity", async () => {
    const root = await createFixtureRoot();
    const source = `// @generated by prologue-entrypoint-v1; identity=${PINS.generationIdentity}\nexport {};\n`;
    await writeRelative(root, "packages/sdk/src/generated.ts", source);
    const report = await scanFixture(root);
    expect(report.verdict).toBe("passed");
    expect(report.findings).toEqual([]);
    expect(report.generationIdentityDigest).toBe(PINS.generationIdentity);
    expect(report.entrypointPlanDigest).toBe(PINS.plan);
    expectReportIntegrity(report);
  });

  it("CASE-020 implements exact clean/findings/error CLI output and closed argv", async () => {
    const cleanRoot = await createCliProject();
    const cleanText = runCli(cleanRoot, ["--verify-only"]);
    expect({ status: cleanText.status, signal: cleanText.signal, stdout: cleanText.stdout, stderr: cleanText.stderr }).toEqual({
      status: 0, signal: null, stdout: "ARCHITECTURE_VALID\n", stderr: "",
    });
    const cleanJson = runCli(cleanRoot, ["--verify-only", "--json"]);
    expect(cleanJson.status).toBe(0);
    expect(cleanJson.signal).toBeNull();
    expect(cleanJson.stderr).toBe("");
    const cleanReport = JSON.parse(cleanJson.stdout) as Readonly<{ verdict: string }>;
    expect(cleanReport.verdict).toBe("passed");
    expect(cleanJson.stdout).toBe(`${canonicalJson(cleanReport)}\n`);

    const findingRoot = await createCliProject({ finding: true });
    const findingText = runCli(findingRoot, ["--verify-only"]);
    expect({ status: findingText.status, signal: findingText.signal, stdout: findingText.stdout, stderr: findingText.stderr }).toEqual({
      status: 1, signal: null, stdout: "", stderr: "ARCHITECTURE_VIOLATION\n",
    });
    const findingJson = runCli(findingRoot, ["--verify-only", "--json"]);
    expect(findingJson.status).toBe(1);
    expect(findingJson.signal).toBeNull();
    expect(findingJson.stderr).toBe("");
    const failedReport = JSON.parse(findingJson.stdout) as Readonly<{ verdict: string }>;
    expect(failedReport.verdict).toBe("failed");
    expect(findingJson.stdout).toBe(`${canonicalJson(failedReport)}\n`);

    const invalidRoot = await createCliProject({ invalidFixture: true });
    for (const args of [["--verify-only"], ["--verify-only", "--json"]] as const) {
      const result = runCli(invalidRoot, args);
      expect({ status: result.status, signal: result.signal, stdout: result.stdout, stderr: result.stderr }).toEqual({
        status: 1, signal: null, stdout: "", stderr: "ARCHITECTURE_FIXTURE_INVALID\n",
      });
    }

    const argvRoot = await createCliProject();
    const scannerSource = await readFile(join(argvRoot, "scripts/check-architecture.mjs"), "utf8");
    const fsNeedle = 'import * as fs from "node:fs/promises";';
    expect(scannerSource.split(fsNeedle)).toHaveLength(2);
    await writeFile(join(argvRoot, "scripts/check-architecture.mjs"), scannerSource.replace(fsNeedle, 'import * as fs from "./argv-probe.mjs";'));
    await writeFile(join(argvRoot, "scripts/argv-probe.mjs"), `
const fail = () => { process.stdout.write("FS_CALLED\\n"); throw new Error(${JSON.stringify(REDACTION_SECRET)}); };
export const lstat = fail; export const readdir = fail; export const realpath = fail; export const readFile = fail;
`);
    const invalidArgv = [
      [], ["--json"], ["--verify-only", "--verify-only"], ["--json", "--verify-only"],
      ["--verify-only", "--json", "extra"], ["--verify-only", "--json=true"], ["--fixture"],
      ["--root", "/tmp"], ["--environment", "node"], ["--output", "x"],
    ] as const;
    for (const args of invalidArgv) {
      const result = runCli(argvRoot, args);
      expect({ status: result.status, signal: result.signal, stdout: result.stdout, stderr: result.stderr }).toEqual({
        status: 1, signal: null, stdout: "", stderr: "ARCHITECTURE_INPUT_INVALID\n",
      });
    }
  }, 30_000);

  it("CASE-021 leaves lockfile and node_modules byte-for-byte unchanged", async () => {
    const before = await snapshotValidationInputs();
    const report = await checkArchitecture({ mode: "production" });
    expect(report.verdict).toBe("passed");
    await resolveExport("@prologue/sdk", "node");
    expect(await snapshotValidationInputs()).toEqual(before);
  }, 30_000);
});
