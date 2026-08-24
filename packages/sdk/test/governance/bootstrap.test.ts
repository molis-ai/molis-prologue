import { execFile, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  readlink,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it, vi } from "vitest";

type BootstrapReceipt = Readonly<{
  schemaVersion: 1;
  status: "passed";
  sourceRevision: string;
  sourceInputDigests: readonly Readonly<{ path: string; digest: string }>[];
  toolchain: Readonly<Record<string, string>>;
  toolchainDigest: string;
  buildInputDigest: string;
}>;

type BootstrapModuleSuccess = Readonly<{
  kind: "success";
  receipt: BootstrapReceipt;
  oracle: Readonly<{
    receiptFrozen: boolean;
    digestRowsFrozen: boolean;
    everyDigestRowFrozen: boolean;
    toolchainFrozen: boolean;
    secondReceiptFrozen: boolean;
    secondDigestRowsFrozen: boolean;
    everySecondDigestRowFrozen: boolean;
    secondToolchainFrozen: boolean;
    receiptReferencesDistinct: boolean;
    sourceInputDigestsReferencesDistinct: boolean;
    everySourceInputDigestRowReferenceDistinct: boolean;
    toolchainReferencesDistinct: boolean;
    canonicalBytesEqual: boolean;
    receiptOwnKeys: readonly string[];
    statusDescriptor: Readonly<{
      configurable: boolean;
      enumerable: boolean;
      value: "passed";
      writable: boolean;
    }>;
  }>;
}>;

type BootstrapModuleFailure = Readonly<{
  kind: "failure";
  error: Readonly<{
    isError: boolean;
    name: string;
    message: string;
    code: unknown;
    retryable: unknown;
    enumerableKeys: readonly string[];
    enumerableJson: string;
    codeDescriptor: unknown;
    retryableDescriptor: unknown;
    nameEnumerable: boolean;
    stackValueIsUndefined: boolean;
    hasOwnCause: boolean;
  }>;
}>;

type BootstrapModuleEnvelope = BootstrapModuleSuccess | BootstrapModuleFailure;

type BootstrapImportOnlyEnvelope = Readonly<{
  kind: "import_only";
  oracle: Readonly<{
    verifyBuildInputType: "function";
    exitCodeIsUndefined: boolean;
  }>;
}>;

type BootstrapChildEnvelope = BootstrapModuleEnvelope | BootstrapImportOnlyEnvelope;

type Repository = Readonly<{ root: string; revision: string }>;
type CliRun = Readonly<{
  elapsedMs: number;
  result: ReturnType<typeof spawnSync>;
}>;

const REPOSITORY_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const VERIFIER_PATH = "scripts/verify-toolchain-bootstrap.mjs";
const ERROR_CODE = "BUILD_INPUT_INVALID";
const TEMP_PREFIX = join(tmpdir(), "prologue-bootstrap-v6-");
const OUTSIDE_PREFIX = join(tmpdir(), "prologue-bootstrap-v6-outside-");
const PRODUCTION_GIT_TIMEOUT_MS = 2_000;
const SURFACE_WATCHDOG_MS = PRODUCTION_GIT_TIMEOUT_MS * 6;
const PROBE_READY_BUDGET_MS = SURFACE_WATCHDOG_MS - PRODUCTION_GIT_TIMEOUT_MS;

// Independent literal oracle. Nothing here is imported from the verifier under test.
const RAW_DIGESTS: Readonly<Record<string, string>> = Object.freeze({
  ".npmrc": "sha256:4bfde026c9925179bcd92a02766ad15cca05c036583ab9839917ae7ce34d0cd9",
  "package.json": "sha256:f370a52b108dc387379230444e9da3382257d4958c9c493c0eb336fa5e8208da",
  "packages/sdk/test/fixtures/item-01/export-manifest.v2.json": "sha256:2b898d6c7ecb4ce94f5415dec7a55c1fa91f2b4e21d08bd0e7891edb6653298b",
  "pnpm-lock.yaml": "sha256:96d437a13f3705e789e5260ffe6e2bfc2ea619806bcda4d8f46bc8d92fead67b",
  "pnpm-workspace.yaml": "sha256:0dc528462167e1ab41223ac11f1d178198d355de3f7bd3d6434ec45cae25a51b",
  "rust-toolchain.toml": "sha256:2c388180d0d5476ed0d69975b382feaf709bb072d51a342add3030cfb3d1bdb2",
  "tsconfig.base.json": "sha256:b0e98e9f3c7003f77b36ca073408c9483e3b77f86b1376cc26e80e14e05ea97a",
});
const RAW_PATHS = Object.freeze(Object.keys(RAW_DIGESTS));
const BOOTSTRAP_PATHS = Object.freeze([...RAW_PATHS, VERIFIER_PATH]);
const TOOLCHAIN = Object.freeze({
  node: "24.14.0",
  pnpm: "11.9.0",
  typescript: "5.9.3",
  rust: "1.96.0",
  tauriJsApi: "2.11.1",
  tauriCli: "2.11.4",
  tauriRustCrate: "2.11.5",
});
const SELF_PREFIX = Buffer.from(
  'const EXPECTED_NORMALIZED_SELF_DIGEST /* PROLOGUE_SELF_DIGEST_SENTINEL_V1 */ = "sha256:',
  "ascii",
);
const SELF_SUFFIX = Buffer.from('";', "ascii");
const ZERO_SELF_HEX = "0".repeat(64);
const IMPORT_FS_PROBE_PATH = "scripts/bootstrap-import-fs-probe.mjs";
const VERIFIER_FS_IMPORT = 'import { lstat, readFile, realpath } from "node:fs/promises";';
const PROBED_VERIFIER_FS_IMPORT = 'import { lstat, readFile, realpath } from "./bootstrap-import-fs-probe.mjs";';
const IMPORT_FS_PROBE_SOURCE = [
  'import { appendFile } from "node:fs/promises";',
  "async function observedFileSystemAccess() {",
  "  const marker = process.env.PROLOGUE_IMPORT_FS_MARKER;",
  '  if (typeof marker === "string") await appendFile(marker, "invoked\\n", "utf8");',
  '  throw new Error("TEST_IMPORT_FS_PROBE_CALLED");',
  "}",
  "export { observedFileSystemAccess as lstat, observedFileSystemAccess as readFile, observedFileSystemAccess as realpath };",
  "",
].join("\n");
const BOOTSTRAP_IMPORT_ONLY_CHILD_SOURCE = [
  'import { verifyBuildInput } from "./scripts/verify-toolchain-bootstrap.mjs";',
  "const envelope = {",
  '  kind: "import_only",',
  "  oracle: {",
  "    verifyBuildInputType: typeof verifyBuildInput,",
  "    exitCodeIsUndefined: process.exitCode === undefined,",
  "  },",
  "};",
  'process.stdout.write(`${JSON.stringify(envelope)}\\n`);',
].join("\n");
const BOOTSTRAP_INVOKE_CHILD_SOURCE = [
  'import { verifyBuildInput } from "./scripts/verify-toolchain-bootstrap.mjs";',
  "const canonicalJson = (value) => {",
  '  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);',
  '  if (typeof value === "number") {',
  '    if (!Number.isFinite(value) || Object.is(value, -0)) throw new TypeError("non-canonical number");',
  "    return JSON.stringify(value);",
  "  }",
  '  if (Array.isArray(value)) return "[" + value.map((entry) => canonicalJson(entry)).join(",") + "]";',
  '  if (value === null || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) throw new TypeError("non-canonical value");',
  "  const entries = Object.entries(value).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);",
  '  return "{" + entries.map(([key, entry]) => JSON.stringify(key) + ":" + canonicalJson(entry)).join(",") + "}";',
  "};",
  "try {",
  "  const receipt = await verifyBuildInput();",
  "  const secondReceipt = await verifyBuildInput();",
  '  const statusDescriptor = Object.getOwnPropertyDescriptor(receipt, "status");',
  '  if (statusDescriptor === undefined) throw new Error("TEST_STATUS_DESCRIPTOR_MISSING");',
  "  const envelope = {",
  '    kind: "success",',
  "    receipt,",
  "    oracle: {",
  "      receiptFrozen: Object.isFrozen(receipt),",
  "      digestRowsFrozen: Object.isFrozen(receipt.sourceInputDigests),",
  "      everyDigestRowFrozen: receipt.sourceInputDigests.every((entry) => Object.isFrozen(entry)),",
  "      toolchainFrozen: Object.isFrozen(receipt.toolchain),",
  "      secondReceiptFrozen: Object.isFrozen(secondReceipt),",
  "      secondDigestRowsFrozen: Object.isFrozen(secondReceipt.sourceInputDigests),",
  "      everySecondDigestRowFrozen: secondReceipt.sourceInputDigests.every((entry) => Object.isFrozen(entry)),",
  "      secondToolchainFrozen: Object.isFrozen(secondReceipt.toolchain),",
  "      receiptReferencesDistinct: receipt !== secondReceipt,",
  "      sourceInputDigestsReferencesDistinct: receipt.sourceInputDigests !== secondReceipt.sourceInputDigests,",
  "      everySourceInputDigestRowReferenceDistinct: receipt.sourceInputDigests.every((entry, index) => entry !== secondReceipt.sourceInputDigests[index]),",
  "      toolchainReferencesDistinct: receipt.toolchain !== secondReceipt.toolchain,",
  "      canonicalBytesEqual: canonicalJson(receipt) === canonicalJson(secondReceipt),",
  "      receiptOwnKeys: Reflect.ownKeys(receipt).map(String).sort(),",
  "      statusDescriptor: {",
  "        configurable: statusDescriptor.configurable,",
  "        enumerable: statusDescriptor.enumerable,",
  "        value: statusDescriptor.value,",
  "        writable: statusDescriptor.writable,",
  "      },",
  "    },",
  "  };",
  '  process.stdout.write(`${JSON.stringify(envelope)}\\n`);',
  "} catch (error) {",
  '  const caught = error !== null && (typeof error === "object" || typeof error === "function") ? error : Object(error);',
  "  const enumerableJson = JSON.stringify(caught);",
  "  const envelope = {",
  '    kind: "failure",',
  "    error: {",
  "      isError: error instanceof Error,",
  '      name: typeof caught.name === "string" ? caught.name : "",',
  '      message: typeof caught.message === "string" ? caught.message : "",',
  "      code: caught.code,",
  "      retryable: caught.retryable,",
  "      enumerableKeys: Object.keys(caught),",
  '      enumerableJson: typeof enumerableJson === "string" ? enumerableJson : "",',
  '      codeDescriptor: Object.getOwnPropertyDescriptor(caught, "code"),',
  '      retryableDescriptor: Object.getOwnPropertyDescriptor(caught, "retryable"),',
  '      nameEnumerable: Object.getOwnPropertyDescriptor(caught, "name")?.enumerable === true,',
  '      stackValueIsUndefined: Object.getOwnPropertyDescriptor(caught, "stack")?.value === undefined,',
  '      hasOwnCause: Object.prototype.hasOwnProperty.call(caught, "cause"),',
  "    },",
  "  };",
  '  process.stdout.write(`${JSON.stringify(envelope)}\\n`);',
  "}",
].join("\n");

function digest(value: Buffer | string): string {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

function expectedRawDigest(sourcePath: string): string {
  const value = RAW_DIGESTS[sourcePath];
  if (value === undefined) {
    throw new Error("unknown oracle path");
  }
  return value;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || Object.is(value, -0)) {
      throw new TypeError("non-canonical number");
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  }
  if (value === null || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new TypeError("non-canonical value");
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(",")}}`;
}

function assertSourceFraming(source: Buffer): void {
  if (
    source.length === 0 ||
    source.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])) ||
    source.includes(0x00) ||
    source.includes(0x0d) ||
    source[source.length - 1] !== 0x0a
  ) {
    throw new Error("invalid source framing");
  }
  new TextDecoder("utf-8", { fatal: true }).decode(source);
}

function findSelfHexStart(source: Buffer): number {
  assertSourceFraming(source);
  const starts: number[] = [];
  let searchFrom = 0;
  while (searchFrom < source.length) {
    const prefixStart = source.indexOf(SELF_PREFIX, searchFrom);
    if (prefixStart < 0) {
      break;
    }
    const hexStart = prefixStart + SELF_PREFIX.length;
    const hex = source.subarray(hexStart, hexStart + 64);
    const suffix = source.subarray(hexStart + 64, hexStart + 64 + SELF_SUFFIX.length);
    if (hex.length === 64 && /^[0-9a-f]{64}$/.test(hex.toString("ascii")) && suffix.equals(SELF_SUFFIX)) {
      starts.push(hexStart);
    }
    searchFrom = prefixStart + 1;
  }
  if (starts.length !== 1 || starts[0] === undefined) {
    throw new Error("invalid sentinel count");
  }
  return starts[0];
}

function independentlyNormalizeSelf(source: Buffer): { expected: string; normalizedDigest: string } {
  const hexStart = findSelfHexStart(source);
  const expectedHex = source.subarray(hexStart, hexStart + 64).toString("ascii");
  if (expectedHex === ZERO_SELF_HEX) {
    throw new Error("unsigned source");
  }
  const normalized = Buffer.from(source);
  normalized.fill(0x30, hexStart, hexStart + 64);
  return { expected: `sha256:${expectedHex}`, normalizedDigest: digest(normalized) };
}

function independentlySignSelf(source: Buffer): Buffer {
  const hexStart = findSelfHexStart(source);
  const normalized = Buffer.from(source);
  normalized.fill(0x30, hexStart, hexStart + 64);
  const expectedHex = createHash("sha256").update(normalized).digest("hex");
  const signed = Buffer.from(normalized);
  Buffer.from(expectedHex, "ascii").copy(signed, hexStart);
  return signed;
}

function replaceExactlyOnce(source: string, target: string, replacement: string): string {
  const first = source.indexOf(target);
  if (first < 0 || source.indexOf(target, first + target.length) >= 0) {
    throw new Error("replacement invariant failed");
  }
  return `${source.slice(0, first)}${replacement}${source.slice(first + target.length)}`;
}

function execFileAsync(cwd: string, program: string, args: readonly string[]): Promise<string> {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(program, [...args], { cwd, encoding: "utf8", windowsHide: true }, (error, stdout, stderr) => {
      if (error || stderr !== "") {
        rejectPromise(error ?? new Error("test git stderr"));
        return;
      }
      resolvePromise(stdout);
    });
  });
}

async function initializeGit(root: string): Promise<string> {
  await execFileAsync(root, "git", ["init", "-q"]);
  await execFileAsync(root, "git", ["add", "--", ...BOOTSTRAP_PATHS]);
  await execFileAsync(root, "git", [
    "-c",
    "user.name=Prologue Bootstrap Oracle",
    "-c",
    "user.email=bootstrap-oracle@example.invalid",
    "-c",
    "commit.gpgSign=false",
    "commit",
    "-qm",
    "bootstrap oracle",
  ]);
  const revision = await execFileAsync(root, "git", ["rev-parse", "HEAD"]);
  if (!/^[0-9a-f]{40,64}\n$/.test(revision)) {
    throw new Error("invalid test revision");
  }
  return revision.slice(0, -1);
}

async function createRepository(): Promise<Repository> {
  const root = await mkdtemp(TEMP_PREFIX);
  try {
    for (const sourcePath of BOOTSTRAP_PATHS) {
      const destination = join(root, sourcePath);
      await mkdir(dirname(destination), { recursive: true });
      await copyFile(join(REPOSITORY_ROOT, sourcePath), destination);
    }
    return { root, revision: await initializeGit(root) };
  } catch (error) {
    await rm(root, { force: true, recursive: true });
    throw error;
  }
}

async function disposeRepository(root: string): Promise<void> {
  if (!root.startsWith(TEMP_PREFIX)) {
    throw new Error("refusing unsafe cleanup");
  }
  await rm(root, { force: true, recursive: true });
}

async function withRepository<T>(operation: (repository: Repository) => Promise<T>): Promise<T> {
  const repository = await createRepository();
  try {
    return await operation(repository);
  } finally {
    await disposeRepository(repository.root);
  }
}

async function snapshotRepository(root: string, ignoredPrefixes: readonly string[] = [".git"]): Promise<string[]> {
  const result: string[] = [];
  async function visit(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0);
    for (const entry of entries) {
      const absolutePath = join(directory, entry.name);
      const repositoryPath = relative(root, absolutePath).replaceAll("\\", "/");
      if (ignoredPrefixes.some((prefix) => repositoryPath === prefix || repositoryPath.startsWith(`${prefix}/`))) {
        continue;
      }
      const stat = await lstat(absolutePath, { bigint: true });
      if (stat.isSymbolicLink()) {
        result.push(`l\0${repositoryPath}\0${stat.mode}\0${await readlink(absolutePath)}`);
      } else if (stat.isDirectory()) {
        result.push(`d\0${repositoryPath}\0${stat.mode}`);
        await visit(absolutePath);
      } else if (stat.isFile()) {
        result.push(`f\0${repositoryPath}\0${stat.mode}\0${stat.size}\0${digest(await readFile(absolutePath))}`);
      } else {
        result.push(`o\0${repositoryPath}\0${stat.mode}\0${stat.size}`);
      }
    }
  }
  await visit(root);
  return result;
}

async function withEnvironment<T>(overrides: Readonly<Record<string, string>>, operation: () => Promise<T>): Promise<T> {
  const previous = new Map<string, string | undefined>();
  for (const [name, value] of Object.entries(overrides)) {
    previous.set(name, process.env[name]);
    process.env[name] = value;
  }
  try {
    return await operation();
  } finally {
    for (const [name, value] of previous) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  }
}

function monotonicMilliseconds(): number {
  return Number(process.hrtime.bigint()) / 1_000_000;
}

function parseBootstrapChildStdout(stdout: string): BootstrapChildEnvelope {
  if (
    stdout.length < 2 ||
    !stdout.endsWith("\n") ||
    stdout.includes("\r") ||
    stdout.indexOf("\n") !== stdout.length - 1
  ) {
    throw new Error("TEST_MODULE_CHILD_FRAMING_INVALID");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout.slice(0, -1));
  } catch {
    throw new Error("TEST_MODULE_CHILD_ENVELOPE_INVALID");
  }
  if (
    parsed === null ||
    typeof parsed !== "object" ||
    ((parsed as { kind?: unknown }).kind !== "success" &&
      (parsed as { kind?: unknown }).kind !== "failure" &&
      (parsed as { kind?: unknown }).kind !== "import_only")
  ) {
    throw new Error("TEST_MODULE_CHILD_ENVELOPE_INVALID");
  }
  if (stdout !== `${JSON.stringify(parsed)}\n`) {
    throw new Error("TEST_MODULE_CHILD_FRAMING_INVALID");
  }
  return parsed as BootstrapChildEnvelope;
}

async function runBootstrapChild(root: string, source: string): Promise<BootstrapChildEnvelope> {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(
      process.execPath,
      ["--input-type=module", "--eval", source],
      {
        cwd: root,
        encoding: "utf8",
        env: { ...process.env },
        maxBuffer: 65_536,
        timeout: SURFACE_WATCHDOG_MS,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        if (error !== null || stderr !== "") {
          rejectPromise(new Error("TEST_MODULE_CHILD_FAILED"));
          return;
        }
        try {
          resolvePromise(parseBootstrapChildStdout(stdout));
        } catch (caught) {
          rejectPromise(caught instanceof Error ? caught : new Error("TEST_MODULE_CHILD_ENVELOPE_INVALID"));
        }
      },
    );
  });
}

async function runInvokeModule(root: string): Promise<BootstrapModuleEnvelope> {
  const envelope = await runBootstrapChild(root, BOOTSTRAP_INVOKE_CHILD_SOURCE);
  if (envelope.kind === "import_only") {
    throw new Error("TEST_INVOKE_CHILD_ENVELOPE_INVALID");
  }
  return envelope;
}

async function runImportOnlyModule(root: string): Promise<BootstrapImportOnlyEnvelope> {
  const envelope = await runBootstrapChild(root, BOOTSTRAP_IMPORT_ONLY_CHILD_SOURCE);
  if (envelope.kind !== "import_only") {
    throw new Error("TEST_IMPORT_ONLY_CHILD_ENVELOPE_INVALID");
  }
  return envelope;
}

function runCli(root: string, args: readonly string[], envOverrides: Readonly<Record<string, string>> = {}): CliRun {
  const started = monotonicMilliseconds();
  const result = spawnSync(process.execPath, [join(root, VERIFIER_PATH), ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, ...envOverrides },
    maxBuffer: 64 * 1024,
    timeout: SURFACE_WATCHDOG_MS,
    windowsHide: true,
  });
  return { elapsedMs: monotonicMilliseconds() - started, result };
}

function assertCliFailure(run: CliRun, root: string, mutationBody = ""): void {
  const { result } = run;
  expect(run.elapsedMs).toBeLessThan(SURFACE_WATCHDOG_MS);
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(1);
  expect(result.signal).toBeNull();
  expect(result.stdout).toBe("");
  expect(result.stderr).toBe(`${ERROR_CODE}\n`);
  const observation = `${result.stdout}${result.stderr}`;
  expect(observation).not.toContain(root);
  expect(observation).not.toContain(REPOSITORY_ROOT);
  expect(observation).not.toContain("ENOENT");
  expect(observation.toLowerCase()).not.toContain("no such file");
  if (mutationBody.length > 0) {
    expect(observation).not.toContain(mutationBody);
  }
}

function assertModuleError(envelope: BootstrapModuleEnvelope, root: string, mutationBody = ""): void {
  expect(envelope.kind).toBe("failure");
  if (envelope.kind !== "failure") {
    throw new Error("TEST_MODULE_FAILURE_ENVELOPE_EXPECTED");
  }
  expect(Reflect.ownKeys(envelope).sort()).toEqual(["error", "kind"]);
  const buildError = envelope.error;
  expect(Reflect.ownKeys(buildError).sort()).toEqual([
    "code",
    "codeDescriptor",
    "enumerableJson",
    "enumerableKeys",
    "hasOwnCause",
    "isError",
    "message",
    "name",
    "nameEnumerable",
    "retryable",
    "retryableDescriptor",
    "stackValueIsUndefined",
  ]);
  expect(buildError.isError).toBe(true);
  expect(buildError.message).not.toBe("TEST_MODULE_WATCHDOG_EXPIRED");
  expect(buildError.name).toBe("BootstrapBuildInputError");
  expect(buildError.message).toBe(ERROR_CODE);
  expect(buildError.code).toBe(ERROR_CODE);
  expect(buildError.retryable).toBe(false);
  expect(buildError.enumerableKeys).toEqual(["code", "retryable"]);
  expect(buildError.enumerableJson).toBe(`{"code":"${ERROR_CODE}","retryable":false}`);
  expect(buildError.codeDescriptor).toEqual({
    configurable: false,
    enumerable: true,
    value: ERROR_CODE,
    writable: false,
  });
  expect(buildError.retryableDescriptor).toEqual({
    configurable: false,
    enumerable: true,
    value: false,
    writable: false,
  });
  expect(buildError.nameEnumerable).toBe(false);
  expect(buildError.stackValueIsUndefined).toBe(true);
  expect(buildError.hasOwnCause).toBe(false);
  const observation = JSON.stringify(buildError);
  expect(observation).not.toContain(root);
  expect(observation).not.toContain(REPOSITORY_ROOT);
  expect(observation).not.toContain("ENOENT");
  expect(observation.toLowerCase()).not.toContain("no such file");
  if (mutationBody.length > 0) {
    expect(observation).not.toContain(mutationBody);
  }
}

async function assertModuleFailure(root: string, mutationBody = ""): Promise<void> {
  assertModuleError(await runInvokeModule(root), root, mutationBody);
}

async function assertModuleAndCliFailure(
  root: string,
  mutationBody = "",
  envOverrides: Readonly<Record<string, string>> = {},
): Promise<void> {
  await withEnvironment(envOverrides, () => assertModuleFailure(root, mutationBody));
  assertCliFailure(runCli(root, ["--verify-only"], envOverrides), root, mutationBody);
  assertCliFailure(runCli(root, ["--verify-only", "--json"], envOverrides), root, mutationBody);
}

function expectedReceipt(revision: string, digests: Readonly<Record<string, string>> = RAW_DIGESTS): BootstrapReceipt {
  const sourceInputDigests = RAW_PATHS.map((path) => ({ path, digest: digests[path] ?? "" }));
  const toolchain = { ...TOOLCHAIN };
  const toolchainDigest = digest(Buffer.from(canonicalJson(toolchain), "utf8"));
  const buildInput = {
    schemaVersion: 1,
    packageName: "@prologue/sdk",
    packageVersion: "0.0.0-rc.1",
    sourceRevision: revision,
    sourceInputDigests,
    toolchain,
    toolchainDigest,
  };
  return {
    schemaVersion: 1,
    status: "passed",
    sourceRevision: revision,
    sourceInputDigests,
    toolchain,
    toolchainDigest,
    buildInputDigest: digest(Buffer.from(canonicalJson(buildInput), "utf8")),
  };
}

function assertReceipt(envelope: BootstrapModuleEnvelope, expected: BootstrapReceipt, root: string): BootstrapReceipt {
  expect(envelope.kind).toBe("success");
  if (envelope.kind !== "success") {
    throw new Error("TEST_MODULE_SUCCESS_ENVELOPE_EXPECTED");
  }
  expect(Reflect.ownKeys(envelope).sort()).toEqual(["kind", "oracle", "receipt"]);
  expect(Reflect.ownKeys(envelope.oracle).sort()).toEqual([
    "canonicalBytesEqual",
    "digestRowsFrozen",
    "everyDigestRowFrozen",
    "everySecondDigestRowFrozen",
    "everySourceInputDigestRowReferenceDistinct",
    "receiptFrozen",
    "receiptOwnKeys",
    "receiptReferencesDistinct",
    "secondDigestRowsFrozen",
    "secondReceiptFrozen",
    "secondToolchainFrozen",
    "sourceInputDigestsReferencesDistinct",
    "statusDescriptor",
    "toolchainFrozen",
    "toolchainReferencesDistinct",
  ]);
  expect(envelope.oracle).toEqual({
    receiptFrozen: true,
    digestRowsFrozen: true,
    everyDigestRowFrozen: true,
    toolchainFrozen: true,
    secondReceiptFrozen: true,
    secondDigestRowsFrozen: true,
    everySecondDigestRowFrozen: true,
    secondToolchainFrozen: true,
    receiptReferencesDistinct: true,
    sourceInputDigestsReferencesDistinct: true,
    everySourceInputDigestRowReferenceDistinct: true,
    toolchainReferencesDistinct: true,
    canonicalBytesEqual: true,
    receiptOwnKeys: [
      "buildInputDigest",
      "schemaVersion",
      "sourceInputDigests",
      "sourceRevision",
      "status",
      "toolchain",
      "toolchainDigest",
    ],
    statusDescriptor: {
      configurable: false,
      enumerable: true,
      value: "passed",
      writable: false,
    },
  });
  const receipt = envelope.receipt;
  expect(receipt).toEqual(expected);
  expect(Reflect.ownKeys(receipt).sort()).toEqual([
    "buildInputDigest",
    "schemaVersion",
    "sourceInputDigests",
    "sourceRevision",
    "status",
    "toolchain",
    "toolchainDigest",
  ]);
  expect(receipt.sourceInputDigests.every((entry) => Reflect.ownKeys(entry).sort().join(",") === "digest,path")).toBe(true);
  const serialized = canonicalJson(receipt);
  expect(serialized).not.toContain("PROLOGUE_SELF_DIGEST_SENTINEL_V1");
  expect(serialized).not.toContain(root);
  expect(serialized).not.toContain(REPOSITORY_ROOT);
  return receipt;
}

function assertCliSuccess(run: CliRun, stdout: string): void {
  expect(run.elapsedMs).toBeLessThan(SURFACE_WATCHDOG_MS);
  expect(run.result.error).toBeUndefined();
  expect(run.result.status).toBe(0);
  expect(run.result.signal).toBeNull();
  expect(run.result.stderr).toBe("");
  expect(run.result.stdout).toBe(stdout);
}

async function assertAllSuccessSurfaces(
  repository: Repository,
  digests: Readonly<Record<string, string>> = RAW_DIGESTS,
): Promise<BootstrapReceipt> {
  const expected = expectedReceipt(repository.revision, digests);
  const receipt = assertReceipt(await runInvokeModule(repository.root), expected, repository.root);
  assertCliSuccess(runCli(repository.root, ["--verify-only"]), "BUILD_INPUT_VALID\n");
  assertCliSuccess(
    runCli(repository.root, ["--verify-only", "--json"]),
    `${canonicalJson(expected)}\n`,
  );
  return receipt;
}

async function writeExecutable(path: string, source: string): Promise<void> {
  await writeFile(path, source, "utf8");
  await chmod(path, 0o755);
}

async function waitForPath(path: string): Promise<void> {
  const deadline = monotonicMilliseconds() + PROBE_READY_BUDGET_MS;
  while (monotonicMilliseconds() < deadline) {
    try {
      await lstat(path);
      return;
    } catch {
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 10));
    }
  }
  throw new Error("probe did not become ready");
}

async function buildReanchoredSemanticCandidate(
  repository: Repository,
  sourcePath: string,
  mutatedBytes: Buffer,
): Promise<{ digestMap: Readonly<Record<string, string>>; signedSource: Buffer }> {
  const originalBytes = await readFile(join(repository.root, sourcePath));
  if (mutatedBytes.equals(originalBytes)) {
    throw new Error("semantic mutation must change source bytes");
  }
  await writeFile(join(repository.root, sourcePath), mutatedBytes);
  const mutatedDigest = digest(mutatedBytes);
  if (mutatedDigest === expectedRawDigest(sourcePath)) {
    throw new Error("semantic mutation must change source digest");
  }
  const verifierPath = join(repository.root, VERIFIER_PATH);
  const originalSource = await readFile(verifierPath, "utf8");
  const oldLine = `  ${JSON.stringify(sourcePath)}: ${JSON.stringify(expectedRawDigest(sourcePath))},`;
  const newLine = `  ${JSON.stringify(sourcePath)}: ${JSON.stringify(mutatedDigest)},`;
  const reanchored = replaceExactlyOnce(originalSource, oldLine, newLine);
  const signedSource = independentlySignSelf(Buffer.from(reanchored, "utf8"));
  await writeFile(verifierPath, signedSource);
  return { digestMap: Object.freeze({ ...RAW_DIGESTS, [sourcePath]: mutatedDigest }), signedSource };
}

async function assertSemanticRejectionAndBypass(
  sourcePath: string,
  mutatedBytes: Buffer,
  validatorCall: string,
  bypassCall: string,
): Promise<void> {
  await withRepository(async (repository) => {
    const candidate = await buildReanchoredSemanticCandidate(repository, sourcePath, mutatedBytes);
    const normalBefore = await snapshotRepository(repository.root);
    await assertModuleAndCliFailure(repository.root, `semantic-secret:${repository.root}`);
    expect(await snapshotRepository(repository.root)).toEqual(normalBefore);

    const bypassText = replaceExactlyOnce(candidate.signedSource.toString("utf8"), validatorCall, bypassCall);
    const bypassSource = independentlySignSelf(Buffer.from(bypassText, "utf8"));
    await writeFile(join(repository.root, VERIFIER_PATH), bypassSource);
    const bypassBefore = await snapshotRepository(repository.root);
    await assertAllSuccessSurfaces(repository, candidate.digestMap);
    expect(await snapshotRepository(repository.root)).toEqual(bypassBefore);
  });
}

function exactGitGuard(body: string): string {
  return `#!/bin/sh
set -eu
if [ "$#" -ne 2 ] || [ "$1" != "rev-parse" ] || [ "$2" != "HEAD" ] || [ "\${GIT_OPTIONAL_LOCKS-}" != "0" ]; then
  exit 91
fi
${body}`;
}

describe.sequential("bootstrap-anchor-v6", () => {
  it("V6-POS-001 independently anchors inputs/self and produces fresh deterministic receipts", async () => {
    expect(RAW_PATHS).toEqual([...RAW_PATHS].sort());
    expect(RAW_PATHS).toHaveLength(7);
    for (const sourcePath of RAW_PATHS) {
      expect(digest(await readFile(join(REPOSITORY_ROOT, sourcePath)))).toBe(expectedRawDigest(sourcePath));
    }
    const productionSelf = independentlyNormalizeSelf(await readFile(join(REPOSITORY_ROOT, VERIFIER_PATH)));
    expect(productionSelf.normalizedDigest).toBe(productionSelf.expected);

    await withRepository(async (repository) => {
      const before = await snapshotRepository(repository.root);
      expect(await realpath(repository.root)).toBe(await realpath(join(repository.root, ".")));
      const expected = expectedReceipt(repository.revision);
      const first = assertReceipt(await runInvokeModule(repository.root), expected, repository.root);
      const second = assertReceipt(await runInvokeModule(repository.root), expected, repository.root);
      expect(first).not.toBe(second);
      expect(first.sourceInputDigests).not.toBe(second.sourceInputDigests);
      expect(first.toolchain).not.toBe(second.toolchain);
      for (let index = 0; index < first.sourceInputDigests.length; index += 1) {
        expect(first.sourceInputDigests[index]).not.toBe(second.sourceInputDigests[index]);
      }
      expect(canonicalJson(first)).toBe(canonicalJson(second));

      const firstJson = runCli(repository.root, ["--verify-only", "--json"]);
      const secondJson = runCli(repository.root, ["--verify-only", "--json"]);
      assertCliSuccess(firstJson, `${canonicalJson(expected)}\n`);
      assertCliSuccess(secondJson, `${canonicalJson(expected)}\n`);
      expect(firstJson.result.stdout).toBe(secondJson.result.stdout);
      assertCliSuccess(runCli(repository.root, ["--verify-only"]), "BUILD_INPUT_VALID\n");
      expect(await snapshotRepository(repository.root)).toEqual(before);
    });
  }, 30_000);

  it("V6-RAW-001 rejects an independent one-byte append to every anchored input", async () => {
    for (const sourcePath of RAW_PATHS) {
      await withRepository(async (repository) => {
        const absolutePath = join(repository.root, sourcePath);
        const secret = `raw-append-secret:${repository.root}:${sourcePath}`;
        await writeFile(absolutePath, Buffer.concat([await readFile(absolutePath), Buffer.from(secret, "utf8")]));
        const before = await snapshotRepository(repository.root);
        await assertModuleAndCliFailure(repository.root, secret);
        expect(await snapshotRepository(repository.root)).toEqual(before);
      });
    }
  }, 60_000);

  it("V6-RAW-002 rejects malformed bytes, missing leaves, directories, and leaf symlinks", async () => {
    const byteMutations: readonly ((original: Buffer) => Buffer)[] = [
      (original) => Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), original]),
      (original) => Buffer.from(original.toString("utf8").replaceAll("\n", "\r\n"), "utf8"),
      (original) => Buffer.concat([original.subarray(0, original.length - 1), Buffer.from([0x00, 0x0a])]),
    ];
    for (const mutate of byteMutations) {
      await withRepository(async (repository) => {
        const path = join(repository.root, ".npmrc");
        await writeFile(path, mutate(await readFile(path)));
        const before = await snapshotRepository(repository.root);
        await assertModuleAndCliFailure(repository.root, `raw-shape-secret:${repository.root}`);
        expect(await snapshotRepository(repository.root)).toEqual(before);
      });
    }

    await withRepository(async (repository) => {
      await rm(join(repository.root, ".npmrc"));
      const before = await snapshotRepository(repository.root);
      await assertModuleAndCliFailure(repository.root);
      expect(await snapshotRepository(repository.root)).toEqual(before);
    });
    await withRepository(async (repository) => {
      const path = join(repository.root, ".npmrc");
      await rm(path);
      await mkdir(path);
      const before = await snapshotRepository(repository.root);
      await assertModuleAndCliFailure(repository.root);
      expect(await snapshotRepository(repository.root)).toEqual(before);
    });
    await withRepository(async (repository) => {
      const path = join(repository.root, ".npmrc");
      const exactCopy = join(repository.root, ".npmrc-exact-copy");
      await copyFile(path, exactCopy);
      await rm(path);
      await symlink(".npmrc-exact-copy", path);
      const before = await snapshotRepository(repository.root);
      await assertModuleAndCliFailure(repository.root);
      expect(await snapshotRepository(repository.root)).toEqual(before);
    });
  }, 60_000);

  it("V6-PATH-001/002/003 rejects external, in-root, regular-component, and self-parent indirection", async () => {
    await withRepository(async (repository) => {
      const outside = await mkdtemp(OUTSIDE_PREFIX);
      try {
        await rename(join(repository.root, "packages"), join(outside, "packages"));
        await symlink(join(outside, "packages"), join(repository.root, "packages"));
        const before = await snapshotRepository(repository.root);
        await assertModuleAndCliFailure(repository.root);
        expect(await snapshotRepository(repository.root)).toEqual(before);
      } finally {
        await rm(outside, { force: true, recursive: true });
      }
    });

    await withRepository(async (repository) => {
      const fixtures = join(repository.root, "packages/sdk/test/fixtures");
      const realFixtures = join(repository.root, "packages/sdk/test/fixtures-real");
      await rename(fixtures, realFixtures);
      await symlink("fixtures-real", fixtures);
      const before = await snapshotRepository(repository.root);
      await assertModuleAndCliFailure(repository.root);
      expect(await snapshotRepository(repository.root)).toEqual(before);
    });

    await withRepository(async (repository) => {
      const fixtures = join(repository.root, "packages/sdk/test/fixtures");
      await rm(fixtures, { force: true, recursive: true });
      await writeFile(fixtures, "intermediate-regular-file\n", "utf8");
      const before = await snapshotRepository(repository.root);
      await assertModuleAndCliFailure(repository.root, "intermediate-regular-file");
      expect(await snapshotRepository(repository.root)).toEqual(before);
    });

    await withRepository(async (repository) => {
      const scripts = join(repository.root, "scripts");
      const realScripts = join(repository.root, "scripts-real");
      await rename(scripts, realScripts);
      await symlink("scripts-real", scripts);
      const before = await snapshotRepository(repository.root);
      await assertModuleAndCliFailure(repository.root);
      expect(await snapshotRepository(repository.root)).toEqual(before);
    });
  }, 60_000);

  it("V6-SELF-001 rejects every verifier and sentinel mutation without exposing self identity", async () => {
    const production = await readFile(join(REPOSITORY_ROOT, VERIFIER_PATH));
    const source = production.toString("utf8");
    const hexStart = findSelfHexStart(production);
    const expectedHex = production.subarray(hexStart, hexStart + 64).toString("ascii");
    const declarationStart = hexStart - SELF_PREFIX.length;
    const declarationEnd = hexStart + 64 + SELF_SUFFIX.length;
    const declaration = source.slice(declarationStart, declarationEnd);
    const wrongHex = `${expectedHex[0] === "a" ? "b" : "a"}${expectedHex.slice(1)}`;
    const variants: readonly Buffer[] = [
      Buffer.concat([production, Buffer.from("// self-append-secret\n", "utf8")]),
      Buffer.from(source.replace(`${declaration}\n`, ""), "utf8"),
      Buffer.from(`${source}// ${declaration}\n`, "utf8"),
      Buffer.from(source.replace(expectedHex, wrongHex), "utf8"),
      Buffer.from(source.replace(expectedHex, ZERO_SELF_HEX), "utf8"),
    ];
    for (const variant of variants) {
      await withRepository(async (repository) => {
        await writeFile(join(repository.root, VERIFIER_PATH), variant);
        const before = await snapshotRepository(repository.root);
        await assertModuleAndCliFailure(repository.root, "self-append-secret");
        expect(await snapshotRepository(repository.root)).toEqual(before);
      });
    }
  }, 60_000);

  it("V6-SEM-MANIFEST reaches the manifest parser and its independent bypass control", async () => {
    const manifestPath = "packages/sdk/test/fixtures/item-01/export-manifest.v2.json";
    const manifest = JSON.parse(await readFile(join(REPOSITORY_ROOT, manifestPath), "utf8")) as {
      exports: Array<{ environments: string[] }>;
    };
    const variants: Array<typeof manifest> = [];

    const reordered = structuredClone(manifest);
    const first = reordered.exports[0];
    const second = reordered.exports[1];
    if (first === undefined || second === undefined) {
      throw new Error("oracle manifest is incomplete");
    }
    reordered.exports[0] = second;
    reordered.exports[1] = first;
    variants.push(reordered);

    const duplicate = structuredClone(manifest);
    const duplicateEntry = duplicate.exports[0];
    if (duplicateEntry === undefined) {
      throw new Error("oracle manifest is incomplete");
    }
    duplicate.exports.push(structuredClone(duplicateEntry));
    variants.push(duplicate);

    const removed = structuredClone(manifest);
    removed.exports.pop();
    variants.push(removed);

    const environmentDrift = structuredClone(manifest);
    const driftEntry = environmentDrift.exports[0];
    if (driftEntry === undefined) {
      throw new Error("oracle manifest is incomplete");
    }
    driftEntry.environments = ["browser"];
    variants.push(environmentDrift);

    for (const variant of variants) {
      await assertSemanticRejectionAndBypass(
        manifestPath,
        Buffer.from(`${JSON.stringify(variant, null, 2)}\n`, "utf8"),
        "validateExportManifest(manifest.text);",
        "void manifest.text;",
      );
    }
  }, 120_000);

  it("V6-SEM-LOCK reaches the lock parser and its independent bypass control", async () => {
    const lockPath = "pnpm-lock.yaml";
    const lock = await readFile(join(REPOSITORY_ROOT, lockPath), "utf8");
    await withRepository(async (repository) => {
      const before = await snapshotRepository(repository.root);
      await expect(
        buildReanchoredSemanticCandidate(repository, lockPath, Buffer.from(lock, "utf8")),
      ).rejects.toThrowError("semantic mutation must change source bytes");
      expect(await snapshotRepository(repository.root)).toEqual(before);
    });
    const variants = [
      replaceExactlyOnce(lock, "  autoInstallPeers: true", "  autoInstallPeers: false"),
      replaceExactlyOnce(lock, "  packages/sdk:\n", "  .: {}\n  packages/sdk:\n"),
      replaceExactlyOnce(lock, "  packages/sdk:\n", "  /absolute/sdk:\n"),
      replaceExactlyOnce(lock, "  packages/sdk:\n", "  ../sdk:\n"),
      replaceExactlyOnce(lock, "  packages/sdk:\n", "  packages\\sdk:\n"),
      replaceExactlyOnce(lock, "  packages/sdk:\n", "  packages/sdk: { invalid: true }\n"),
      replaceExactlyOnce(lock, "  packages/sdk:\n", "   packages/sdk:\n"),
      replaceExactlyOnce(
        lock,
        "        specifier: 2.11.1\n        version: 2.11.1\n\npackages:",
        "        specifier: 2.11.0\n        version: 2.11.1\n\npackages:",
      ),
    ];
    for (const variant of variants) {
      expect(variant).not.toBe(lock);
      await assertSemanticRejectionAndBypass(
        lockPath,
        Buffer.from(variant, "utf8"),
        "validateLockfile(lock.text);",
        "void lock.text;",
      );
    }
  }, 150_000);

  it("V6-SEM-TOOLCHAIN reaches the package toolchain validator and its independent bypass control", async () => {
    const packagePath = "package.json";
    const packageText = await readFile(join(REPOSITORY_ROOT, packagePath), "utf8");
    const mutated = replaceExactlyOnce(packageText, '"node": "24.14.0"', '"node": "24.14.1"');
    await assertSemanticRejectionAndBypass(
      packagePath,
      Buffer.from(mutated, "utf8"),
      "const rootPackage = validatePackageJson(packageInput.text);",
      'const rootPackage = { version: "0.0.0-rc.1" };',
    );
  }, 30_000);

  it("V6-WINDOW-001 rejects a Git-window byte change and succeeds only after explicit recovery", async () => {
    await withRepository(async (repository) => {
      const probeDirectory = join(repository.root, ".probe-bin");
      const readyPath = join(probeDirectory, "ready");
      const releasePath = join(probeDirectory, "release");
      const countPath = join(probeDirectory, "count");
      const inputPath = join(repository.root, ".npmrc");
      const original = await readFile(inputPath);
      await mkdir(probeDirectory);
      await writeExecutable(join(probeDirectory, "git"), exactGitGuard(`printf x >> "$PROLOGUE_GIT_COUNT"
if [ ! -e "$PROLOGUE_GIT_READY" ]; then
  : > "$PROLOGUE_GIT_READY"
  while [ ! -e "$PROLOGUE_GIT_RELEASE" ]; do sleep 0.01; done
fi
printf '%s\\n' "$PROLOGUE_GIT_REVISION"
`));
      const env = {
        PATH: `${probeDirectory}:${process.env.PATH ?? ""}`,
        PROLOGUE_GIT_COUNT: countPath,
        PROLOGUE_GIT_READY: readyPath,
        PROLOGUE_GIT_RELEASE: releasePath,
        PROLOGUE_GIT_REVISION: repository.revision,
      };
      const before = await snapshotRepository(repository.root, [".git", ".probe-bin"]);
      await withEnvironment(env, async () => {
        const validation = runInvokeModule(repository.root);
        await waitForPath(readyPath);
        await writeFile(inputPath, Buffer.concat([original, Buffer.from("window-byte-secret", "utf8")]));
        await writeFile(releasePath, "release\n", "utf8");
        assertModuleError(await validation, repository.root, "window-byte-secret");
        expect(await readFile(countPath, "utf8")).toBe("x");

        await writeFile(inputPath, original);
        const recovered = await runInvokeModule(repository.root);
        assertReceipt(recovered, expectedReceipt(repository.revision), repository.root);
        expect(await readFile(countPath, "utf8")).toBe("xxxxx");
      });
      expect(await snapshotRepository(repository.root, [".git", ".probe-bin"])).toEqual(before);
    });
  }, 30_000);

  it("V6-WINDOW-002 rejects a Git-window parent symlink and recovers after restoring the directory", async () => {
    await withRepository(async (repository) => {
      const probeDirectory = join(repository.root, ".probe-bin");
      const readyPath = join(probeDirectory, "ready");
      const releasePath = join(probeDirectory, "release");
      const countPath = join(probeDirectory, "count");
      const fixtures = join(repository.root, "packages/sdk/test/fixtures");
      const realFixtures = join(repository.root, "packages/sdk/test/fixtures-real");
      await mkdir(probeDirectory);
      await writeExecutable(join(probeDirectory, "git"), exactGitGuard(`printf x >> "$PROLOGUE_GIT_COUNT"
if [ ! -e "$PROLOGUE_GIT_READY" ]; then
  : > "$PROLOGUE_GIT_READY"
  while [ ! -e "$PROLOGUE_GIT_RELEASE" ]; do sleep 0.01; done
fi
printf '%s\\n' "$PROLOGUE_GIT_REVISION"
`));
      const env = {
        PATH: `${probeDirectory}:${process.env.PATH ?? ""}`,
        PROLOGUE_GIT_COUNT: countPath,
        PROLOGUE_GIT_READY: readyPath,
        PROLOGUE_GIT_RELEASE: releasePath,
        PROLOGUE_GIT_REVISION: repository.revision,
      };
      const before = await snapshotRepository(repository.root, [".git", ".probe-bin"]);
      await withEnvironment(env, async () => {
        const validation = runInvokeModule(repository.root);
        await waitForPath(readyPath);
        await rename(fixtures, realFixtures);
        await symlink("fixtures-real", fixtures);
        await writeFile(releasePath, "release\n", "utf8");
        assertModuleError(await validation, repository.root);
        expect(await readFile(countPath, "utf8")).toBe("x");

        await rm(fixtures);
        await rename(realFixtures, fixtures);
        const recovered = await runInvokeModule(repository.root);
        assertReceipt(recovered, expectedReceipt(repository.revision), repository.root);
        expect(await readFile(countPath, "utf8")).toBe("xxxxx");
      });
      expect(await snapshotRepository(repository.root, [".git", ".probe-bin"])).toEqual(before);
    });
  }, 30_000);

  it("V6-GIT-001 normalizes every bounded Git failure and detects a changed HEAD", async () => {
    const alternateRevision = "f".repeat(40);
    const variants: readonly Readonly<{ label: string; body: string | null; extras?: Readonly<Record<string, string>> }>[] = [
      { label: "missing", body: null },
      { label: "ordinary-nonzero", body: "exit 23\n" },
      { label: "real-signal", body: "kill -TERM \"$$\"\n" },
      { label: "oversize", body: "i=0; while [ \"$i\" -lt 5000 ]; do printf x; i=$((i + 1)); done; printf '\\n'\n" },
      { label: "stderr", body: "printf 'git-secret-stderr\\n' >&2\nprintf '%s\\n' \"$PROLOGUE_GIT_REVISION\"\n" },
      { label: "non-lf", body: "printf '%s' \"$PROLOGUE_GIT_REVISION\"\n" },
      { label: "multiline", body: "printf '%s\\n%s\\n' \"$PROLOGUE_GIT_REVISION\" \"$PROLOGUE_GIT_REVISION\"\n" },
      { label: "invalid-hash", body: "printf 'gggggggggggggggggggggggggggggggggggggggg\\n'\n" },
      {
        label: "head-differs",
        body: "if [ -e \"$PROLOGUE_GIT_STATE\" ]; then rm -f \"$PROLOGUE_GIT_STATE\"; printf '%s\\n' \"$PROLOGUE_GIT_ALTERNATE\"; else : > \"$PROLOGUE_GIT_STATE\"; printf '%s\\n' \"$PROLOGUE_GIT_REVISION\"; fi\n",
        extras: { PROLOGUE_GIT_ALTERNATE: alternateRevision },
      },
    ];

    for (const variant of variants) {
      await withRepository(async (repository) => {
        const probeDirectory = join(repository.root, ".probe-bin");
        await mkdir(probeDirectory);
        const statePath = join(probeDirectory, "state");
        if (variant.body !== null) {
          await writeExecutable(join(probeDirectory, "git"), exactGitGuard(variant.body));
        }
        const env = {
          PATH: variant.body === null ? probeDirectory : `${probeDirectory}:${process.env.PATH ?? ""}`,
          PROLOGUE_GIT_REVISION: repository.revision,
          PROLOGUE_GIT_STATE: statePath,
          ...(variant.extras ?? {}),
        };
        const before = await snapshotRepository(repository.root, [".git", ".probe-bin"]);
        await assertModuleAndCliFailure(repository.root, `git-secret:${variant.label}:${repository.root}`, env);
        expect(await snapshotRepository(repository.root, [".git", ".probe-bin"])).toEqual(before);
      });
    }
  }, 90_000);

  it("V6-GIT-002 proves the production timeout returns a bounded error before each outer watchdog", async () => {
    const repository = await createRepository();
    const probeDirectory = join(repository.root, ".probe-bin");
    const markerPath = join(probeDirectory, "invocations");
    await mkdir(probeDirectory);
    await writeExecutable(join(probeDirectory, "git"), exactGitGuard(`printf 'invoke %s\\n' "$$" >> "$PROLOGUE_GIT_MARKER"
exec sleep 30
`));
    const env = {
      PATH: `${probeDirectory}:${process.env.PATH ?? ""}`,
      PROLOGUE_GIT_MARKER: markerPath,
    };
    try {
      const moduleStart = monotonicMilliseconds();
      await withEnvironment(env, () => assertModuleFailure(repository.root));
      const moduleElapsed = monotonicMilliseconds() - moduleStart;
      expect(moduleElapsed).toBeLessThan(SURFACE_WATCHDOG_MS);

      const text = runCli(repository.root, ["--verify-only"], env);
      assertCliFailure(text, repository.root);

      const json = runCli(repository.root, ["--verify-only", "--json"], env);
      assertCliFailure(json, repository.root);

      const invocations = (await readFile(markerPath, "utf8")).trim().split("\n");
      expect(invocations).toHaveLength(3);
      expect(invocations.every((line) => /^invoke [1-9][0-9]*$/.test(line))).toBe(true);
    } finally {
      try {
        const marker = await readFile(markerPath, "utf8");
        for (const match of marker.matchAll(/^invoke ([1-9][0-9]*)$/gm)) {
          const pid = Number(match[1]);
          if (Number.isSafeInteger(pid)) {
            try {
              process.kill(pid, "SIGTERM");
            } catch {
              // The expected production timeout already reaped this PID.
            }
          }
        }
      } catch {
        // A pre-spawn failure leaves no marker or child to reap.
      }
      await disposeRepository(repository.root);
    }
  }, 45_000);

  it("V6-PROCESS-001 never invokes package/compiler/Rust/Tauri probes and uses exact Git twice per surface", async () => {
    await withRepository(async (repository) => {
      const probeDirectory = join(repository.root, ".probe-bin");
      const forbiddenMarker = join(probeDirectory, "forbidden");
      const gitCount = join(probeDirectory, "git-count");
      await mkdir(probeDirectory);
      for (const program of ["corepack", "pnpm", "npm", "npx", "tsc", "rustc", "rustup", "cargo", "tauri"]) {
        await writeExecutable(join(probeDirectory, program), `#!/bin/sh
printf '%s\\n' "$0" >> "$PROLOGUE_FORBIDDEN_MARKER"
exit 37
`);
      }
      await writeExecutable(join(probeDirectory, "git"), exactGitGuard(`printf x >> "$PROLOGUE_GIT_COUNT"
printf '%s\\n' "$PROLOGUE_GIT_REVISION"
`));
      const env = {
        PATH: `${probeDirectory}:${process.env.PATH ?? ""}`,
        PROLOGUE_FORBIDDEN_MARKER: forbiddenMarker,
        PROLOGUE_GIT_COUNT: gitCount,
        PROLOGUE_GIT_REVISION: repository.revision,
      };
      const before = await snapshotRepository(repository.root, [".git", ".probe-bin"]);
      const expected = expectedReceipt(repository.revision);
      const moduleReceipt = await withEnvironment(env, () => runInvokeModule(repository.root));
      assertReceipt(moduleReceipt, expected, repository.root);
      expect(await readFile(gitCount, "utf8")).toBe("xxxx");
      assertCliSuccess(runCli(repository.root, ["--verify-only"], env), "BUILD_INPUT_VALID\n");
      expect(await readFile(gitCount, "utf8")).toBe("xxxxxx");
      assertCliSuccess(runCli(repository.root, ["--verify-only", "--json"], env), `${canonicalJson(expected)}\n`);
      expect(await readFile(gitCount, "utf8")).toBe("xxxxxxxx");
      await expect(lstat(forbiddenMarker)).rejects.toMatchObject({ code: "ENOENT" });

      const source = await readFile(join(repository.root, VERIFIER_PATH), "utf8");
      expect(source).not.toContain("validateInstalledToolsAndReadGit");
      expect(source).not.toContain("function commandOutput");
      expect(source.match(/\bexecFile\s*\(/g)).toHaveLength(1);
      expect(source).toContain('execFile("git", ["rev-parse", "HEAD"], {');
      expect(source).toContain("timeout: 2_000,");
      expect(await snapshotRepository(repository.root, [".git", ".probe-bin"])).toEqual(before);
    });
  }, 30_000);

  it("V6-IMPORT-001 is import-safe and invalid argv fails before missing inputs or Git", async () => {
    await withRepository(async (repository) => {
      for (const sourcePath of RAW_PATHS) {
        await rm(join(repository.root, sourcePath));
      }
      const probeDirectory = join(repository.root, ".probe-bin");
      const markerPath = join(probeDirectory, "invoked");
      const fsMarkerPath = join(probeDirectory, "fs-invoked");
      await mkdir(probeDirectory);
      const markerScript = `#!/bin/sh
printf invoked >> "$PROLOGUE_IMPORT_MARKER"
exit 23
`;
      for (const program of ["git", "corepack", "pnpm", "npm", "npx", "tsc", "rustc", "rustup", "cargo", "tauri"]) {
        await writeExecutable(join(probeDirectory, program), markerScript);
      }
      const env = {
        PATH: `${probeDirectory}:${process.env.PATH ?? ""}`,
        PROLOGUE_IMPORT_FS_MARKER: fsMarkerPath,
        PROLOGUE_IMPORT_MARKER: markerPath,
      };
      const before = await snapshotRepository(repository.root, []);
      const verifierPath = join(repository.root, VERIFIER_PATH);
      const originalVerifierSource = await readFile(verifierPath, "utf8");
      const beforeCwd = process.cwd();
      const beforeExitCode = process.exitCode;
      const stdout = vi.spyOn(process.stdout, "write");
      const stderr = vi.spyOn(process.stderr, "write");
      try {
        expect(BOOTSTRAP_IMPORT_ONLY_CHILD_SOURCE.startsWith(
          'import { verifyBuildInput } from "./scripts/verify-toolchain-bootstrap.mjs";\n',
        )).toBe(true);
        expect(BOOTSTRAP_IMPORT_ONLY_CHILD_SOURCE).not.toContain("await verifyBuildInput(");
        expect(BOOTSTRAP_INVOKE_CHILD_SOURCE).toContain("const receipt = await verifyBuildInput();");
        expect(BOOTSTRAP_INVOKE_CHILD_SOURCE).toContain("const secondReceipt = await verifyBuildInput();");
        const framingFixture: BootstrapImportOnlyEnvelope = {
          kind: "import_only",
          oracle: {
            verifyBuildInputType: "function",
            exitCodeIsUndefined: true,
          },
        };
        const exactFraming = `${JSON.stringify(framingFixture)}\n`;
        expect(parseBootstrapChildStdout(exactFraming)).toEqual(framingFixture);
        for (const leadingWhitespace of [" ", "\t"]) {
          expect(() => parseBootstrapChildStdout(`${leadingWhitespace}${exactFraming}`)).toThrowError(
            "TEST_MODULE_CHILD_FRAMING_INVALID",
          );
        }
        expect(() => parseBootstrapChildStdout(`${JSON.stringify(framingFixture)} \n`)).toThrowError(
          "TEST_MODULE_CHILD_FRAMING_INVALID",
        );

        const instrumentedVerifierSource = replaceExactlyOnce(
          originalVerifierSource,
          VERIFIER_FS_IMPORT,
          PROBED_VERIFIER_FS_IMPORT,
        );
        try {
          await writeFile(join(repository.root, IMPORT_FS_PROBE_PATH), IMPORT_FS_PROBE_SOURCE, "utf8");
          await writeFile(verifierPath, instrumentedVerifierSource, "utf8");
          const importBefore = await snapshotRepository(repository.root, []);
          const imported = await withEnvironment(env, () => runImportOnlyModule(repository.root));
          expect(Reflect.ownKeys(imported).sort()).toEqual(["kind", "oracle"]);
          expect(Reflect.ownKeys(imported.oracle).sort()).toEqual([
            "exitCodeIsUndefined",
            "verifyBuildInputType",
          ]);
          expect(imported).toEqual({
            kind: "import_only",
            oracle: {
              verifyBuildInputType: "function",
              exitCodeIsUndefined: true,
            },
          });
          expect(await snapshotRepository(repository.root, [])).toEqual(importBefore);
          await expect(lstat(fsMarkerPath)).rejects.toMatchObject({ code: "ENOENT" });
          await expect(lstat(markerPath)).rejects.toMatchObject({ code: "ENOENT" });
        } finally {
          await writeFile(verifierPath, originalVerifierSource, "utf8");
          await rm(join(repository.root, IMPORT_FS_PROBE_PATH), { force: true });
        }

        expect(await snapshotRepository(repository.root, [])).toEqual(before);
        assertModuleError(await withEnvironment(env, () => runInvokeModule(repository.root)), repository.root);
        expect(process.cwd()).toBe(beforeCwd);
        expect(process.exitCode).toBe(beforeExitCode);
        expect(stdout).not.toHaveBeenCalled();
        expect(stderr).not.toHaveBeenCalled();
        expect(await snapshotRepository(repository.root, [])).toEqual(before);
        await expect(lstat(fsMarkerPath)).rejects.toMatchObject({ code: "ENOENT" });
        await expect(lstat(markerPath)).rejects.toMatchObject({ code: "ENOENT" });

        const invalidShapes: readonly (readonly string[])[] = [
          [],
          ["--json"],
          ["--json", "--verify-only"],
          ["--verify-only", "--verify-only"],
          ["--verify-only", "--json", "extra"],
          ["--unknown"],
        ];
        for (const args of invalidShapes) {
          assertCliFailure(runCli(repository.root, args, env), repository.root);
        }
        await expect(lstat(markerPath)).rejects.toMatchObject({ code: "ENOENT" });

        const source = await readFile(join(repository.root, VERIFIER_PATH), "utf8");
        const runCliStart = source.indexOf("async function runCli(args)");
        const runCliEnd = source.indexOf("\n}\n\nif (import.meta.main)", runCliStart);
        expect(runCliStart).toBeGreaterThan(-1);
        expect(runCliEnd).toBeGreaterThan(runCliStart);
        const runCliBody = source.slice(runCliStart, runCliEnd);
        const parseIndex = runCliBody.indexOf("parseCliArguments(args)");
        const verifyIndex = runCliBody.indexOf("verifyBuildInput()");
        expect(parseIndex).toBeGreaterThan(-1);
        expect(verifyIndex).toBeGreaterThan(parseIndex);
        expect(await snapshotRepository(repository.root, [])).toEqual(before);
      } finally {
        stdout.mockRestore();
        stderr.mockRestore();
      }
    });
  }, 30_000);
});
