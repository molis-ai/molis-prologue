import { execFile, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, link, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import * as integrityModule from "../../../../scripts/check-package-integrity.mjs";

const execFileAsync = promisify(execFile);
const ROOT = resolve(import.meta.dirname, "../../../../");
const POLICY = resolve(ROOT, "packages/sdk/test/fixtures/item-01/package-integrity-policy.v1.json");
const VENDOR = resolve(ROOT, "docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md");
const FIXTURE = resolve(ROOT, "packages/sdk/test/fixtures/item-01/contaminated-package-v2.bundle.json");
const PACKAGE_TRUTH_PATH = resolve(ROOT, "packages/sdk/package.json");
const temporaryRoots: string[] = [];
const POLICY_TEXT_LITERAL = "{\n  \"schemaVersion\": 1,\n  \"allowedDependencies\": {\n    \"@tauri-apps/api\": \"2.11.1\"\n  }\n}\n";

const FIXTURE_LITERAL = [
  "{",
  "  \"schemaVersion\": 2,",
  "  \"fixtureId\": \"FX-ITEM-01-005\",",
  "  \"files\": {",
  "    \"package.json\": \"{\\n  \\\"name\\\": \\\"@prologue/sdk\\\",\\n  \\\"version\\\": \\\"1.0.0-rc.3\\\",\\n  \\\"type\\\": \\\"module\\\",\\n  \\\"dependencies\\\": {\\n    \\\"@adeptify/client-core\\\": \\\"1.0.0\\\"\\n  }\\n}\\n\",",
  "    \"dist/index.js\": \"export const token = \\\"sk-fakeSecretValue000111222333\\\";\\n\",",
  "    \"vendor/unregistered-slice.js\": \"/* SOURCE: unregistered copy */\\nexport const x = 1;\\n\"",
  "  },",
  "  \"archiveMutationIds\": [",
  "    \"gzip-bad-magic\",",
  "    \"gzip-reserved-flags\",",
  "    \"gzip-crc\",",
  "    \"gzip-isize\",",
  "    \"gzip-concatenated\",",
  "    \"gzip-trailing\",",
  "    \"tar-bad-checksum\",",
  "    \"tar-bad-magic\",",
  "    \"tar-base256\",",
  "    \"tar-short-terminator\",",
  "    \"tar-nonzero-tail\",",
  "    \"path-absolute\",",
  "    \"path-traversal\",",
  "    \"path-backslash\",",
  "    \"path-nul\",",
  "    \"duplicate-raw\",",
  "    \"duplicate-pax\",",
  "    \"symlink\",",
  "    \"hardlink\",",
  "    \"device\",",
  "    \"fifo\",",
  "    \"global-pax\",",
  "    \"gnu-long-path\",",
  "    \"unknown-type\"",
  "  ],",
  "  \"oracle\": {",
  "    \"requiredRuleIds\": [",
  "      \"FORBIDDEN_DEPENDENCY\",",
  "      \"PACKAGE_CONTENT_FORBIDDEN\",",
  "      \"SECRET_DETECTED\",",
  "      \"UNREGISTERED_VENDOR\"",
  "    ],",
  "    \"mustNotContain\": [",
  "      \"sk-fakeSecretValue000111222333\",",
  "      \"fakeSecretValue\",",
  "      \"/Users/\",",
  "      \"\\\\\\\\Users\\\\\\\\\"",
  "    ]",
  "  }",
  "}",
  "",
].join("\n");

const LITERAL_RULE_IDS = [
  "FORBIDDEN_DEPENDENCY",
  "PACKAGE_CONTENT_FORBIDDEN",
  "SECRET_DETECTED",
  "UNREGISTERED_VENDOR",
];

type Recipe = {
  schemaVersion: number;
  fixtureId: string;
  files: Record<string, string>;
  archiveMutationIds: string[];
  oracle: { requiredRuleIds: string[]; mustNotContain: string[] };
};

type TarEntry = {
  name: string;
  bytes: Buffer;
  type?: "\0" | "0" | "5" | "1" | "2" | "3" | "4" | "6" | "7" | "g" | "x" | "L" | "K" | "Z";
};

type Finding = {
  ruleId: string;
  relativeRef: string;
  contentDigest: string;
};

type IntegrityReport = {
  schemaVersion: 1;
  tarballDigest: string;
  passed: boolean;
  truncated: boolean;
  findings: readonly Finding[];
};

function isErrno(error: unknown, code: string): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error && error.code === code;
}

async function assertAbsent(path: string): Promise<void> {
  try {
    await lstat(path);
  } catch (error) {
    if (isErrno(error, "ENOENT")) {
      return;
    }
    throw error;
  }
  throw new Error("CLEANUP_PATH_STILL_PRESENT");
}

async function removeAndProveAbsent(path: string): Promise<void> {
  await rm(path, { force: true, recursive: true });
  await assertAbsent(path);
}

afterEach(async () => {
  const roots = temporaryRoots.splice(0);
  let firstFailure: unknown;
  for (const root of roots) {
    try {
      await removeAndProveAbsent(root);
    } catch (error) {
      firstFailure ??= error;
    }
  }
  if (firstFailure !== undefined) {
    throw firstFailure;
  }
});

async function externalRoot() {
  const created = await mkdtemp(join(tmpdir(), "prologue-integrity-"));
  const root = await realpath(created);
  temporaryRoots.push(root);
  return root;
}

async function readRecipe(): Promise<Recipe> {
  const text = await readFile(FIXTURE, "utf8");
  expect(text).toBe(FIXTURE_LITERAL);
  expect(Buffer.byteLength(text)).toBe(1258);
  expect(sha(text)).toBe("168785b4f685a4a42935d85e79fc0d8aa9349d1613906d2838b3274aeee5ccc5");
  const recipe = JSON.parse(text) as Recipe;
  expect(recipe.schemaVersion).toBe(2);
  expect(recipe.fixtureId).toBe("FX-ITEM-01-005");
  expect(recipe.oracle.requiredRuleIds).toEqual(LITERAL_RULE_IDS);
  expect(new Set(recipe.archiveMutationIds).size).toBe(recipe.archiveMutationIds.length);
  return recipe;
}

async function packageTruth() {
  return readFile(PACKAGE_TRUTH_PATH);
}

function sha(value: Buffer | string) {
  return createHash("sha256").update(value).digest("hex");
}

function shaRef(value: Buffer | string) {
  return "sha256:" + sha(value);
}

function writeOctal(header: Buffer, offset: number, length: number, value: number) {
  header.write(value.toString(8).padStart(length - 1, "0") + "\0", offset, length, "ascii");
}

function checksum(header: Buffer): number {
  let total = 0;
  for (let index = 0; index < 512; index += 1) {
    total += index >= 148 && index < 156 ? 32 : (header[index] ?? 0);
  }
  return total;
}

function createHeader(entry: TarEntry): Buffer {
  const header = Buffer.alloc(512);
  header.write(entry.name, 0, 100, "utf8");
  writeOctal(header, 100, 8, 0o644);
  writeOctal(header, 108, 8, 0);
  writeOctal(header, 116, 8, 0);
  writeOctal(header, 124, 12, entry.bytes.length);
  writeOctal(header, 136, 12, 0);
  header.fill(32, 148, 156);
  header[156] = (entry.type ?? "0").charCodeAt(0);
  header.write("ustar\0", 257, 6, "ascii");
  header.write("00", 263, 2, "ascii");
  header.write(checksum(header).toString(8).padStart(6, "0") + "\0 ", 148, 8, "ascii");
  return header;
}

function repackHeader(tar: Buffer, offset = 0) {
  tar.fill(32, offset + 148, offset + 156);
  let total = 0;
  for (let index = 0; index < 512; index += 1) {
    total += index >= 148 && index < 156 ? 32 : (tar[offset + index] ?? 0);
  }
  tar.write(total.toString(8).padStart(6, "0") + "\0 ", offset + 148, 8, "ascii");
}

function createTar(entries: TarEntry[], terminatorBlocks = 2) {
  const chunks: Buffer[] = [];
  for (const entry of entries) {
    const header = createHeader(entry);
    chunks.push(header, entry.bytes);
    const remainder = entry.bytes.length % 512;
    if (remainder !== 0) {
      chunks.push(Buffer.alloc(512 - remainder));
    }
  }
  chunks.push(Buffer.alloc(512 * terminatorBlocks));
  return Buffer.concat(chunks);
}

function gzip(tar: Buffer) {
  const result = Buffer.from(gzipSync(tar));
  result[3] = 0;
  result.fill(0, 4, 8);
  result[8] = 0;
  result[9] = 3;
  return result;
}

function cleanEntries(packageJson: Buffer, additions: Record<string, string> = {}) {
  const entries: TarEntry[] = [
    { name: "package/", bytes: Buffer.alloc(0), type: "5" },
    { name: "package/package.json", bytes: Buffer.from(packageJson) },
    { name: "package/dist/index.js", bytes: Buffer.from("export const value = 1;\n") },
    { name: "package/dist/index.d.ts", bytes: Buffer.from("export declare const value: number;\n") },
  ];
  for (const [reference, content] of Object.entries(additions)) {
    entries.push({ name: "package/" + reference, bytes: Buffer.from(content) });
  }
  return entries;
}

async function writeArchive(entries: TarEntry[], mutate?: (tarball: Buffer) => Buffer) {
  const root = await externalRoot();
  const path = join(root, "package.tgz");
  const candidate = mutate ? mutate(gzip(createTar(entries))) : gzip(createTar(entries));
  await writeFile(path, candidate);
  return path;
}

async function inspect(tarballPath: string): Promise<IntegrityReport> {
  return integrityModule.inspectPackage({
    tarballPath,
    dependencyPolicyPath: POLICY,
    vendorRegistryPath: VENDOR,
  });
}

type ScanInput = {
  tarballPath: string;
  dependencyPolicyPath: string;
  vendorRegistryPath: string;
};

type ScanEnvelope =
  | { ok: true; report: IntegrityReport }
  | { ok: false; error: { code: string; causeRef: string; retryable: boolean } };

type MutantId =
  | "single-gzip-boundary"
  | "tar-header-checksum"
  | "tar-type-allow-all"
  | "resolved-path-allow-all"
  | "local-pax-bypass"
  | "duplicate-entry-bypass"
  | "policy-semantic-bypass"
  | "vendor-backtick-bypass"
  | "package-binding-bypass"
  | "first-finding-return"
  | "slice-before-sort"
  | "skip-final-reread"
  | "cli-read-before-argv"
  | "shallow-tar";

const MUTANT_IDS: readonly MutantId[] = [
  "single-gzip-boundary",
  "tar-header-checksum",
  "tar-type-allow-all",
  "resolved-path-allow-all",
  "local-pax-bypass",
  "duplicate-entry-bypass",
  "policy-semantic-bypass",
  "vendor-backtick-bypass",
  "package-binding-bypass",
  "first-finding-return",
  "slice-before-sort",
  "skip-final-reread",
  "cli-read-before-argv",
  "shallow-tar",
];
const killedMutants = new Set<MutantId>();

function replaceUnique(source: string, search: string, replacement: string): string {
  const first = source.indexOf(search);
  if (first < 0 || source.indexOf(search, first + search.length) >= 0) {
    throw new Error("MUTANT_ANCHOR_NOT_UNIQUE");
  }
  return source.slice(0, first) + replacement + source.slice(first + search.length);
}

function replaceConstantLine(source: string, prefix: string, replacement: string): string {
  const lines = source.split("\n");
  const indexes = lines.flatMap((line, index) => line.startsWith(prefix) ? [index] : []);
  if (indexes.length !== 1) {
    throw new Error("PRODUCT_PIN_ANCHOR_NOT_UNIQUE");
  }
  lines[indexes[0] as number] = replacement;
  return lines.join("\n");
}

const MUTATIONS: Readonly<Record<MutantId, (source: string) => string>> = {
  "single-gzip-boundary": (source) => replaceUnique(
    source,
    "if (consumed <= 0 || trailerOffset + 8 !== input.length)",
    "if (consumed <= 0)",
  ),
  "tar-header-checksum": (source) => replaceUnique(source, "if (checksum !== actualChecksum)", "if (false)"),
  "tar-type-allow-all": (source) => replaceUnique(
    source,
    "function validateTarType(header) {\n  if (header.typeByte === 0 || header.typeByte === 48) {\n    return \"file\";\n  }\n  if (header.typeByte === 53) {\n    if (header.size !== 0) {\n      unavailable(\"tar\");\n    }\n    return \"dir\";\n  }\n  if (header.typeByte === 120) {\n    return \"pax\";\n  }\n  unavailable(\"tar\");\n}",
    "function validateTarType(header) {\n  if (header.typeByte === 0 || header.typeByte === 48) {\n    return \"file\";\n  }\n  if (header.typeByte === 53) {\n    if (header.size !== 0) {\n      unavailable(\"tar\");\n    }\n    return \"dir\";\n  }\n  if (header.typeByte === 120) {\n    return \"pax\";\n  }\n  return \"file\";\n}",
  ),
  "resolved-path-allow-all": (source) => replaceUnique(
    source,
    "if (normalized !== \"package\" && !normalized.startsWith(\"package/\"))",
    "if (false)",
  ),
  "local-pax-bypass": (source) => replaceUnique(source, "pendingPax = applyLocalPax(body);", "pendingPax = Object.freeze({});"),
  "duplicate-entry-bypass": (source) => replaceUnique(source, "assertNoDuplicateEntry(entries, normalizedPath, normalizedType);", "void entries;"),
  "policy-semantic-bypass": (source) => replaceUnique(
    source,
    "const policy = validateDependencyPolicy(state.policy.bytes);",
    "const policy = Object.freeze({ \"@tauri-apps/api\": \"2.11.1\" });",
  ),
  "vendor-backtick-bypass": (source) => replaceUnique(
    source,
    "const approvedVendorRefs = parseApprovedVendorRows(state.vendor.bytes);",
    "const approvedVendorRefs = new Set([...decodeStrictText(state.vendor.bytes, \"vendor-ledger\").matchAll(/`packages\\/sdk\\/([^`]+)`/g)].map((match) => match[1]));",
  ),
  "package-binding-bypass": (source) => replaceUnique(
    source,
    "if (canonicalJson(packageManifest) !== packageTruth)",
    "if (false)",
  ),
  "first-finding-return": (source) => replaceUnique(
    source,
    "    if (entry.type !== \"file\") {\n      continue;\n    }",
    "    if (entry.type !== \"file\") {\n      continue;\n    }\n    if (findings.length > 0) return findings;",
  ),
  "slice-before-sort": (source) => replaceUnique(
    source,
    "const ordered = [...unique.values()].sort((left, right) => compareTuple(left, right));",
    "const ordered = [...unique.values()].slice(0, MAX_FINDINGS).sort((left, right) => compareTuple(left, right));",
  ),
  "skip-final-reread": (source) => replaceUnique(source, "await verifyInputWindow(state);", "void state;"),
  "cli-read-before-argv": (source) => replaceUnique(
    source,
    "async function runCli() {\n  const parsed = validateCliArguments(process.argv.slice(2));",
    "async function runCli() {\n  await fs.readFile(resolve(REPOSITORY_ROOT_LITERAL, PACKAGE_TRUTH_RELATIVE));\n  const parsed = validateCliArguments(process.argv.slice(2));",
  ),
  "shallow-tar": (source) => replaceUnique(
    source,
    "function parseTarArchive(bytes) {\n  try {",
    "function parseTarArchive(bytes) {\n  try {\n    const first = validateTarHeader(bytes.subarray(0, TAR_BLOCK_BYTES));\n    if (first.path !== \"package/package.json\") unavailable(\"tar\");\n    return new Map([[first.path, Object.freeze({ type: \"file\", bytes: Buffer.from(bytes.subarray(TAR_BLOCK_BYTES, TAR_BLOCK_BYTES + first.size)) })]]);",
  ),
};

const SATELLITE_MUTATIONS: Readonly<Record<SatelliteMutantId, (source: string) => string>> = {
  "restore-directory-size-mtime-ctime": (source) => replaceUnique(
    source,
    "  return left.dev === right.dev && left.ino === right.ino && left.mode === right.mode;",
    "  return left.dev === right.dev && left.ino === right.ino && left.mode === right.mode && left.size === right.size && left.mtimeNs === right.mtimeNs && left.ctimeNs === right.ctimeNs;",
  ),
  "drop-directory-ino": (source) => replaceUnique(
    source,
    "  return left.dev === right.dev && left.ino === right.ino && left.mode === right.mode;",
    "  return left.dev === right.dev && left.mode === right.mode;",
  ),
  "drop-directory-mode": (source) => replaceUnique(
    source,
    "  return left.dev === right.dev && left.ino === right.ino && left.mode === right.mode;",
    "  return left.dev === right.dev && left.ino === right.ino;",
  ),
  "skip-post-fstat": (source) => replaceUnique(
    source,
    "    const post = await handle.stat({ bigint: true });\n    if (!sameLeafStat(capturedLeaf, post)) {\n      unavailable(causeRef);\n    }\n",
    "",
  ),
  "path-based-read": (source) => replaceUnique(
    source,
    "async function readBoundLeaf(candidatePath, capturedLeaf, maximumBytes, causeRef) {\n  let handle;\n  try {\n    handle = await fs.open(candidatePath, \"r\");",
    "async function readBoundLeaf(candidatePath, capturedLeaf, maximumBytes, causeRef) {\n  const fileBytes = await fs.readFile(candidatePath);\n  if (BigInt(fileBytes.length) !== capturedLeaf.size) unavailable(causeRef);\n  return Buffer.from(fileBytes);\n  let handle;\n  try {\n    handle = await fs.open(candidatePath, \"r\");",
  ),
};

type SatelliteMutantId =
  | "restore-directory-size-mtime-ctime"
  | "drop-directory-ino"
  | "drop-directory-mode"
  | "skip-post-fstat"
  | "path-based-read";

type ChurnLocation = "root" | "tarball-parent" | "fixed-intermediate";

type SandboxOptions = {
  policyText?: string;
  vendorText?: string;
  reanchorPolicy?: boolean;
  reanchorVendor?: boolean;
  mutate?: MutantId;
  satellite?: SatelliteMutantId;
  instrumentIo?: boolean;
  swapTarballPath?: string;
  swapFixedInput?: "package" | "policy" | "vendor";
  swapMode?: "bytes" | "inode";
  swapOnBindOrdinal?: number;
  handleFault?: "growth" | "short" | "close" | "post-fstat";
  churn?: { location: ChurnLocation; mode: "retain" | "remove" };
  directoryModeTarget?: "tarball-parent" | "fixed-intermediate";
  replaceTarballParent?: boolean;
  anchorPath?: string;
  cliFaultStream?: "stdout" | "stderr";
  cliFaultMode?: "callback" | "event";
  crashAnchor?: string;
};

type ScannerSandbox = {
  root: string;
  scannerPath: string;
  policyPath: string;
  vendorPath: string;
  ioLogPath?: string;
  inspect: (tarballPath: string) => Promise<IntegrityReport>;
  run: (input: ScanInput) => Promise<ScanEnvelope>;
  runAsync: (input: ScanInput) => Promise<ScanEnvelope>;
  runCli: (args: readonly string[]) => ReturnType<typeof spawnSync>;
};

async function createScannerSandbox(options: SandboxOptions = {}): Promise<ScannerSandbox> {
  const root = await externalRoot();
  const sourcePath = resolve(ROOT, "scripts/check-package-integrity.mjs");
  let source = await readFile(sourcePath, "utf8");
  const policyText = options.policyText ?? await readFile(POLICY, "utf8");
  const vendorText = options.vendorText ?? await readFile(VENDOR, "utf8");
  const policy = Buffer.from(policyText);
  const vendor = Buffer.from(vendorText);
  if (options.reanchorPolicy !== false && policyText !== await readFile(POLICY, "utf8")) {
    source = replaceConstantLine(source, "const POLICY_TEXT = ", "const POLICY_TEXT = " + JSON.stringify(policyText) + ";");
    source = replaceConstantLine(source, "const POLICY_SHA = ", "const POLICY_SHA = \"" + sha(policy) + "\";");
  }
  if (options.reanchorVendor !== false && vendorText !== await readFile(VENDOR, "utf8")) {
    source = replaceConstantLine(source, "const VENDOR_SHA = ", "const VENDOR_SHA = \"" + sha(vendor) + "\";");
    source = replaceConstantLine(source, "const VENDOR_BYTES = ", "const VENDOR_BYTES = " + vendor.length + ";");
  }
  if (options.mutate !== undefined) {
    source = MUTATIONS[options.mutate](source);
  }
  if (options.satellite !== undefined) {
    source = SATELLITE_MUTATIONS[options.satellite](source);
  }
  if (options.crashAnchor !== undefined) {
    source = replaceUnique(source, options.crashAnchor, options.crashAnchor + "\n    process.exit(77);");
  }
  if (options.cliFaultStream !== undefined) {
    const property = JSON.stringify(options.cliFaultStream);
    const faultAction = options.cliFaultMode === "event"
      ? 'setImmediate(() => __faultEmitter.emit("error", new Error("fault")))'
      : 'setImmediate(() => callback(new Error("fault")))';
    source = replaceUnique(source, "const TAR_BLOCK_BYTES = 512;", [
      "const __faultEmitter = process[" + property + "];",
      "const __faultStream = {",
      "  once(...args) { __faultEmitter.once(...args); return this; },",
      "  removeListener(...args) { __faultEmitter.removeListener(...args); return this; },",
      "  write(_message, callback) { " + faultAction + "; return true; },",
      "};",
      "Object.defineProperty(process, " + property + ", { configurable: true, value: __faultStream });",
      "const TAR_BLOCK_BYTES = 512;",
    ].join("\n"));
  }
  await mkdir(join(root, "scripts"), { recursive: true });
  await mkdir(join(root, "packages/sdk/test/fixtures/item-01"), { recursive: true });
  await mkdir(join(root, "docs/items/ITEM-30-adeptify-compat-migration/migration"), { recursive: true });
  let ioLogPath: string | undefined;
  if (options.instrumentIo === true) {
    ioLogPath = join(root, "io.log");
    source = replaceUnique(source, 'import * as fs from "node:fs/promises";', 'import * as fs from "../fs-shim.mjs";');
    source = replaceUnique(source, 'import { createHash } from "node:crypto";', 'import { createHash } from "../crypto-shim.mjs";');
    source = replaceUnique(source, 'import { inflateRawSync } from "node:zlib";', 'import { inflateRawSync } from "../zlib-shim.mjs";');
    const marker = JSON.stringify(ioLogPath);
    const swapPath = options.swapTarballPath ?? (options.swapFixedInput === "package"
      ? join(root, "packages/sdk/package.json")
      : options.swapFixedInput === "policy"
        ? join(root, "packages/sdk/test/fixtures/item-01/package-integrity-policy.v1.json")
        : options.swapFixedInput === "vendor"
          ? join(root, "docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md")
          : undefined);
    const churnDirectory = options.churn === undefined
      ? undefined
      : options.churn.location === "root"
        ? root
        : options.churn.location === "tarball-parent"
          ? dirname(options.anchorPath ?? "")
          : join(root, "packages/sdk");
    const modeDirectory = options.directoryModeTarget === "tarball-parent"
      ? dirname(options.anchorPath ?? "")
      : options.directoryModeTarget === "fixed-intermediate"
        ? join(root, "packages/sdk")
        : undefined;
    await writeFile(join(root, "fs-shim.mjs"), [
      'import * as native from "node:fs/promises";',
      'import { appendFileSync } from "node:fs";',
      "const mark = (name) => appendFileSync(" + marker + ", \"fs:\" + name + \"\\n\");",
      "const openCounts = new Map();",
      "const lstatCounts = new Map();",
      "const swapPath = " + JSON.stringify(swapPath ?? null) + ";",
      "const swapOnBindOrdinal = " + (options.swapOnBindOrdinal ?? 1) + ";",
      "const swapMode = " + JSON.stringify(options.swapMode ?? "inode") + ";",
      "const handleFault = " + JSON.stringify(options.handleFault ?? null) + ";",
      "const churnDirectory = " + JSON.stringify(churnDirectory ?? null) + ";",
      "const churnMode = " + JSON.stringify(options.churn?.mode ?? null) + ";",
      "const churnFile = " + JSON.stringify(churnDirectory === undefined ? null : join(churnDirectory, ".prologue-churn-sibling")) + ";",
      "const modeDirectory = " + JSON.stringify(modeDirectory ?? null) + ";",
      "const replaceParent = " + JSON.stringify(options.replaceTarballParent === true ? dirname(options.anchorPath ?? "") : null) + ";",
      "const replaceLeafName = " + JSON.stringify(options.anchorPath ? options.anchorPath.slice(dirname(options.anchorPath).length + 1) : "package.tgz") + ";",
      "const faultPath = " + JSON.stringify(options.anchorPath ?? options.swapTarballPath ?? null) + ";",
      "function wrapHandle(handle, path) {",
      "  let declaredSize = -1;",
      "  let fstatCalls = 0;",
      "  return {",
      "    async stat(opts) {",
      "      mark(\"fstat\");",
      "      fstatCalls += 1;",
      "      if (handleFault === \"post-fstat\" && fstatCalls === 2 && path === faultPath) {",
      "        const later = new Date(Date.now() + 2000);",
      "        await native.utimes(path, later, later);",
      "      }",
      "      const stat = await handle.stat(opts);",
      "      if (declaredSize < 0) declaredSize = Number(stat.size);",
      "      return stat;",
      "    },",
      "    async read(buffer, offset, length, position) {",
      "      mark(\"read\");",
      "      if (handleFault === \"short\" && path === faultPath) return { bytesRead: 0, buffer };",
      "      if (handleFault === \"growth\" && path === faultPath && position === declaredSize) await native.appendFile(path, Buffer.from([0]));",
      "      return handle.read(buffer, offset, length, position);",
      "    },",
      "    async close() {",
      "      mark(\"close\");",
      "      await handle.close();",
      "      if (handleFault === \"close\" && path === faultPath) throw new Error(\"CLOSE_FAULT\");",
      "    },",
      "  };",
      "}",
      'export const realpath = (...args) => { mark("realpath"); return native.realpath(...args); };',
      "export const lstat = async (path, ...args) => {",
      "  mark(\"lstat\");",
      "  const result = await native.lstat(path, ...args);",
      "  if (churnDirectory && path === churnDirectory && churnFile) {",
      "    const n = (lstatCounts.get(path) ?? 0) + 1;",
      "    lstatCounts.set(path, n);",
      "    if (n === 2) {",
      "      await native.writeFile(churnFile, \"x\");",
      "      const later = new Date(Date.now() + 5000);",
      "      await native.utimes(path, later, later);",
      "    } else if (n === 3 && churnMode === \"remove\") await native.rm(churnFile, { force: true });",
      "  }",
      "  if (modeDirectory && path === modeDirectory) {",
      "    const n = (lstatCounts.get(\"mode:\" + path) ?? 0) + 1;",
      "    lstatCounts.set(\"mode:\" + path, n);",
      "    if (n === 1) await native.chmod(path, (Number(result.mode) & 0o777) ^ 0o0001);",
      "  }",
      "  if (replaceParent && path === replaceParent) {",
      "    const n = (lstatCounts.get(\"replace:\" + path) ?? 0) + 1;",
      "    lstatCounts.set(\"replace:\" + path, n);",
      "    if (n === 1) {",
      "      const backup = path + \".real\";",
      "      await native.rename(path, backup);",
      "      await native.mkdir(path);",
      "      await native.chmod(path, Number(result.mode) & 0o777);",
      "      await native.link(backup + \"/\" + replaceLeafName, path + \"/\" + replaceLeafName);",
      "    }",
      "  }",
      "  return result;",
      "};",
      "export const open = async (path, flags, ...rest) => {",
      "  mark(\"open\");",
      "  if (swapPath && path === swapPath) {",
      "    const n = (openCounts.get(path) ?? 0) + 1;",
      "    openCounts.set(path, n);",
      "    if (n === swapOnBindOrdinal) {",
      "      const backup = swapPath + \".original\";",
      "      const originalBytes = await native.readFile(swapPath);",
      "      await native.rename(swapPath, backup);",
      "      const replacement = Buffer.from(originalBytes);",
      "      if (swapMode === \"bytes\") replacement[replacement.length - 1] = (replacement[replacement.length - 1] ?? 0) ^ 1;",
      "      await native.writeFile(swapPath, replacement);",
      "      const opened = await native.open(path, flags, ...rest);",
      "      await native.rm(swapPath);",
      "      await native.rename(backup, swapPath);",
      "      return wrapHandle(opened, path);",
      "    }",
      "  }",
      "  return wrapHandle(await native.open(path, flags, ...rest), path);",
      "};",
      'export const readFile = (...args) => { mark("readFile"); return native.readFile(...args); };',
      "",
    ].join("\n"), "utf8");
    await writeFile(join(root, "crypto-shim.mjs"), [
      'import { createHash as nativeCreateHash } from "node:crypto";',
      'import { appendFileSync } from "node:fs";',
      "export const createHash = (...args) => { appendFileSync(" + marker + ", \"crypto:createHash\\n\"); return nativeCreateHash(...args); };",
      '',
    ].join("\n"), "utf8");
    await writeFile(join(root, "zlib-shim.mjs"), [
      'import { inflateRawSync as nativeInflateRawSync } from "node:zlib";',
      'import { appendFileSync } from "node:fs";',
      "export const inflateRawSync = (...args) => { appendFileSync(" + marker + ", \"zlib:inflateRawSync\\n\"); return nativeInflateRawSync(...args); };",
      '',
    ].join("\n"), "utf8");
  }
  const scannerPath = join(root, "scripts/check-package-integrity.mjs");
  await writeFile(scannerPath, source, "utf8");
  await writeFile(join(root, "packages/sdk/package.json"), await readFile(PACKAGE_TRUTH_PATH));
  const policyPath = join(root, "packages/sdk/test/fixtures/item-01/package-integrity-policy.v1.json");
  const vendorPath = join(root, "docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md");
  await writeFile(policyPath, policy);
  await writeFile(vendorPath, vendor);
  const runner = join(root, "runner.mjs");
  await writeFile(runner, [
    'import { readFile } from "node:fs/promises";',
    'import * as integrityModule from "./scripts/check-package-integrity.mjs";',
    'const input = JSON.parse(await readFile(process.argv[2], "utf8"));',
    'try { process.stdout.write(JSON.stringify({ ok: true, report: await integrityModule.inspectPackage(input) })); } catch (error) { process.stdout.write(JSON.stringify({ ok: false, error: { code: error.code, causeRef: error.causeRef, retryable: error.retryable } })); }',
    '',
  ].join("\n"), "utf8");
  const syntax = spawnSync(process.execPath, ["--check", scannerPath], { cwd: root, encoding: "utf8" });
  if (syntax.status !== 0 || syntax.signal !== null) {
    throw new Error("MUTANT_NOT_EXECUTABLE");
  }
  let sequence = 0;
  const prepareInput = async (input: ScanInput): Promise<string> => {
    sequence += 1;
    const inputPath = join(root, "input-" + sequence + ".json");
    await writeFile(inputPath, JSON.stringify(input), "utf8");
    return inputPath;
  };
  const parseChild = (result: { status: number | null; signal: NodeJS.Signals | null; stderr: string; stdout: string }): ScanEnvelope => {
    if (result.status !== 0 || result.signal !== null || result.stderr !== "") {
      throw new Error("SCANNER_CHILD_TRANSPORT_FAILURE");
    }
    return JSON.parse(result.stdout) as ScanEnvelope;
  };
  const run = async (input: ScanInput): Promise<ScanEnvelope> => {
    const inputPath = await prepareInput(input);
    const result = spawnSync(process.execPath, [runner, inputPath], { cwd: root, encoding: "utf8", timeout: 30_000, maxBuffer: 4 * 1024 * 1024 });
    return parseChild(result);
  };
  const inspectInSandbox = async (tarballPath: string): Promise<IntegrityReport> => {
    const envelope = await run({ tarballPath, dependencyPolicyPath: policyPath, vendorRegistryPath: vendorPath });
    if (!envelope.ok) {
      throw new integrityModule.IntegrityError(envelope.error.causeRef);
    }
    return envelope.report;
  };
  const runAsync = async (input: ScanInput): Promise<ScanEnvelope> => {
    const inputPath = await prepareInput(input);
    try {
      const result = await execFileAsync(process.execPath, [runner, inputPath], { cwd: root, encoding: "utf8", timeout: 30_000, maxBuffer: 4 * 1024 * 1024 });
      return parseChild({ status: 0, signal: null, stderr: result.stderr, stdout: result.stdout });
    } catch {
      throw new Error("SCANNER_CHILD_TRANSPORT_FAILURE");
    }
  };
  return {
    root,
    scannerPath,
    policyPath,
    vendorPath,
    ...(ioLogPath === undefined ? {} : { ioLogPath }),
    inspect: inspectInSandbox,
    run,
    runAsync,
    runCli: (args) => spawnSync(process.execPath, [scannerPath, ...args], { cwd: root, encoding: "utf8", timeout: 30_000, maxBuffer: 4 * 1024 * 1024 }),
  };
}

function sandboxInput(sandbox: ScannerSandbox, tarballPath: string): ScanInput {
  return { tarballPath, dependencyPolicyPath: sandbox.policyPath, vendorRegistryPath: sandbox.vendorPath };
}

function markMutantKilled(id: MutantId): void {
  killedMutants.add(id);
}

function codeUnitCompare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function canonicalJsonOracle(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || Object.is(value, -0)) {
      throw new Error("NON_CANONICAL_NUMBER");
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map(canonicalJsonOracle).join(",") + "]";
  }
  if (value !== null && typeof value === "object" && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
    const record = value as Record<string, unknown>;
    return "{" + Object.keys(record).sort(codeUnitCompare).map((key) => JSON.stringify(key) + ":" + canonicalJsonOracle(record[key])).join(",") + "}";
  }
  throw new Error("NON_CANONICAL_VALUE");
}

function sortFindingOracle(findings: readonly Finding[]): Finding[] {
  const unique = new Map<string, Finding>();
  for (const finding of findings) {
    unique.set(finding.ruleId + "\0" + finding.relativeRef + "\0" + finding.contentDigest, { ...finding });
  }
  return [...unique.values()].sort((left, right) => {
    for (const key of ["ruleId", "relativeRef", "contentDigest"] as const) {
      const compared = codeUnitCompare(left[key], right[key]);
      if (compared !== 0) {
        return compared;
      }
    }
    return 0;
  });
}

async function reportOracle(tarballPath: string, findings: readonly Finding[]): Promise<IntegrityReport> {
  const complete = sortFindingOracle(findings);
  return {
    schemaVersion: 1,
    tarballDigest: shaRef(await readFile(tarballPath)),
    passed: complete.length === 0,
    truncated: complete.length > 200,
    findings: complete.slice(0, 200),
  };
}

function expectDeepFrozenReport(report: IntegrityReport): void {
  expect(Object.keys(report)).toEqual(["schemaVersion", "tarballDigest", "passed", "truncated", "findings"]);
  expect(Object.isFrozen(report)).toBe(true);
  expect(Object.isFrozen(report.findings)).toBe(true);
  for (const finding of report.findings) {
    expect(Object.keys(finding)).toEqual(["ruleId", "relativeRef", "contentDigest"]);
    expect(Object.isFrozen(finding)).toBe(true);
  }
}

async function expectSandboxUnavailable(sandbox: ScannerSandbox, input: ScanInput, causeRef?: string): Promise<void> {
  const envelope = await sandbox.run(input);
  expect(envelope.ok).toBe(false);
  if (!envelope.ok) {
    expect(envelope.error).toEqual({
      code: "SCANNER_UNAVAILABLE",
      causeRef: causeRef ?? envelope.error.causeRef,
      retryable: false,
    });
  }
}

async function expectMutantPasses(id: MutantId, tarballPath: string, options: Omit<SandboxOptions, "mutate"> = {}): Promise<IntegrityReport> {
  const sandbox = await createScannerSandbox({ ...options, mutate: id });
  const envelope = await sandbox.run(sandboxInput(sandbox, tarballPath));
  expect(envelope.ok).toBe(true);
  if (!envelope.ok) {
    throw new Error("MUTANT_DID_NOT_REACH_ACCEPT_PATH:" + envelope.error.causeRef);
  }
  markMutantKilled(id);
  return envelope.report;
}

async function expectSatelliteOverStrict(id: SatelliteMutantId, tarballPath: string, options: SandboxOptions): Promise<void> {
  const production = await createScannerSandbox(options);
  const mutant = await createScannerSandbox({ ...options, satellite: id });
  const productionEnvelope = await production.run(sandboxInput(production, tarballPath));
  const mutantEnvelope = await mutant.run(sandboxInput(mutant, tarballPath));
  expect(productionEnvelope.ok).toBe(true);
  if (!productionEnvelope.ok) {
    throw new Error("PRODUCTION_UNAVAILABLE");
  }
  expect(mutantEnvelope.ok).toBe(false);
  if (mutantEnvelope.ok) {
    throw new Error("SATELLITE_NOT_OVER_STRICT");
  }
  expect(["input", "package-truth", "dependency-policy", "vendor-ledger", "input-window"]).toContain(mutantEnvelope.error.causeRef);
}

async function duplicateTarball(tarballPath: string): Promise<string> {
  const root = await externalRoot();
  const holder = join(root, "holder");
  await mkdir(holder);
  const dest = join(holder, "package.tgz");
  await writeFile(dest, await readFile(tarballPath));
  return dest;
}

async function expectSatelliteTooWeak(id: SatelliteMutantId, tarballPath: string, options: SandboxOptions, productionCause: string): Promise<void> {
  const productionTarball = await duplicateTarball(tarballPath);
  const mutantTarball = await duplicateTarball(tarballPath);
  const productionOptions: SandboxOptions = { ...options, anchorPath: productionTarball };
  const mutantOptions: SandboxOptions = { ...options, satellite: id, anchorPath: mutantTarball };
  if (options.swapTarballPath !== undefined) {
    productionOptions.swapTarballPath = productionTarball;
    mutantOptions.swapTarballPath = mutantTarball;
  }
  const production = await createScannerSandbox(productionOptions);
  const mutant = await createScannerSandbox(mutantOptions);
  await expectSandboxUnavailable(production, sandboxInput(production, productionTarball), productionCause);
  const mutantEnvelope = await mutant.run(sandboxInput(mutant, mutantTarball));
  expect(mutantEnvelope.ok).toBe(true);
}

async function writeHeldArchive(): Promise<string> {
  const root = await externalRoot();
  const holder = join(root, "holder");
  await mkdir(holder);
  const path = join(holder, "package.tgz");
  await writeFile(path, gzip(createTar(cleanEntries(await packageTruth()))));
  return path;
}



async function ioTranscript(path: string | undefined): Promise<string> {
  if (path === undefined) {
    return "";
  }
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (isErrno(error, "ENOENT")) {
      return "";
    }
    throw error;
  }
}

function paxEntry(path: string, body: Buffer, records: string): TarEntry[] {
  return [
    { name: "PaxHeader/entry", bytes: pax(records), type: "x" },
    { name: path, bytes: body },
  ];
}

function pathWithExactBytes(totalBytes: number): string {
  const parts = ["package"];
  let remaining = totalBytes - Buffer.byteLength("package");
  while (remaining > 0) {
    if (parts.length >= 64) {
      throw new Error("PATH_ORACLE_DEPTH_EXCEEDED");
    }
    remaining -= 1;
    const length = Math.min(255, remaining);
    if (length < 1) {
      throw new Error("PATH_ORACLE_UNREPRESENTABLE");
    }
    parts.push("a".repeat(length));
    remaining -= length;
  }
  const result = parts.join("/");
  expect(Buffer.byteLength(result)).toBe(totalBytes);
  return result;
}

function findingEntries(count: number, reverse = false): { entries: TarEntry[]; findings: Finding[] } {
  const rows = Array.from({ length: count }, (_, index) => {
    const relativeRef = "tests/finding-" + String(index).padStart(3, "0") + ".js";
    const bytes = Buffer.from("export const value = " + index + ";\n");
    return {
      entry: { name: "package/" + relativeRef, bytes } satisfies TarEntry,
      finding: { ruleId: "PACKAGE_CONTENT_FORBIDDEN", relativeRef, contentDigest: shaRef(bytes) } satisfies Finding,
    };
  });
  if (reverse) {
    rows.reverse();
  }
  return { entries: rows.map((row) => row.entry), findings: rows.map((row) => row.finding) };
}

function finding(ruleId: string, relativeRef: string, contents: Buffer | string): Finding {
  return { ruleId, relativeRef, contentDigest: shaRef(contents) };
}

function canonicalVendorWithRows(rows: readonly string[]): string {
  const current = [
    "| Prologue destination | Source repository | Revision | Source path | License | Modifications | Notices | Test evidence | Approval |",
    "|---|---|---|---|---|---|---|---|---|",
    ...rows,
  ].join("\n");
  return "# VENDOR test ledger\n\n## Approved vendored entries\n\n" + current + "\n\n## End\n";
}

async function writeRawArchive(bytes: Buffer, basename = "package.tgz"): Promise<string> {
  const root = await externalRoot();
  const path = join(root, basename);
  await writeFile(path, bytes);
  return path;
}

function maliciousInputErrorVectors(canary: string): Array<{ input: object; thrown: unknown }> {
  const publicError = new integrityModule.IntegrityError("tar");
  publicError.name = canary;
  publicError.message = canary;
  publicError.stack = canary;
  const revoked = Proxy.revocable(new integrityModule.IntegrityError("tar"), {});
  const revokedError = revoked.proxy;
  revoked.revoke();
  return [publicError, revokedError].map((thrown) => ({
    input: new Proxy({}, { getPrototypeOf() { throw thrown; } }),
    thrown,
  }));
}

async function reanchoredScanner(vendorText: string, policyText?: string) {
  const sandbox = await createScannerSandbox({ vendorText, ...(policyText === undefined ? {} : { policyText }) });
  return {
    root: sandbox.root,
    inspect: async (input: ScanInput): Promise<IntegrityReport> => {
      const envelope = await sandbox.run(input);
      if (envelope.ok) {
        return envelope.report;
      }
      throw new integrityModule.IntegrityError(envelope.error.causeRef);
    },
  };
}

async function expectUnavailable(tarballPath: string) {
  await expect(inspect(tarballPath)).rejects.toMatchObject({
    name: "IntegrityError",
    code: "SCANNER_UNAVAILABLE",
    retryable: false,
  });
}

async function expectUnavailableCause(tarballPath: string, causeRef: string): Promise<void> {
  await expect(inspect(tarballPath)).rejects.toMatchObject({
    name: "IntegrityError",
    code: "SCANNER_UNAVAILABLE",
    causeRef,
    retryable: false,
  });
}

function mutationArchive(id: string, packageJson: Buffer) {
  const basic = () => createTar(cleanEntries(packageJson));
  const mutateTar = (apply: (tar: Buffer) => void) => {
    const tar = basic();
    apply(tar);
    return gzip(tar);
  };
  switch (id) {
    case "gzip-bad-magic": {
      const result = gzip(basic());
      result[0] = 0;
      return result;
    }
    case "gzip-reserved-flags": {
      const result = gzip(basic());
      result[3] = 0x20;
      return result;
    }
    case "gzip-crc": {
      const result = gzip(basic());
      result[result.length - 8] = (result[result.length - 8] ?? 0) ^ 1;
      return result;
    }
    case "gzip-isize": {
      const result = gzip(basic());
      result[result.length - 4] = (result[result.length - 4] ?? 0) ^ 1;
      return result;
    }
    case "gzip-concatenated":
      return Buffer.concat([gzip(basic()), gzip(basic())]);
    case "gzip-trailing":
      return Buffer.concat([gzip(basic()), Buffer.from([1])]);
    case "tar-bad-checksum":
      return mutateTar((tar) => { tar[148] = (tar[148] ?? 0) ^ 1; });
    case "tar-bad-magic":
      return mutateTar((tar) => { tar[257] = 0; repackHeader(tar); });
    case "tar-base256":
      return mutateTar((tar) => { tar[124] = (tar[124] ?? 0) | 0x80; repackHeader(tar); });
    case "tar-short-terminator":
      return gzip(createTar(cleanEntries(packageJson), 1));
    case "tar-nonzero-tail":
      return mutateTar((tar) => { tar[tar.length - 1] = 1; });
    case "path-absolute":
      return mutateTar((tar) => { tar.write("/package/package.json", 512, 100, "utf8"); repackHeader(tar, 512); });
    case "path-traversal":
      return mutateTar((tar) => { tar.write("package/../package.json", 512, 100, "utf8"); repackHeader(tar, 512); });
    case "path-backslash":
      return mutateTar((tar) => { tar.write("package\\bad.js", 512, 100, "utf8"); repackHeader(tar, 512); });
    case "path-nul":
      return mutateTar((tar) => { tar[512 + 20] = 1; repackHeader(tar, 512); });
    case "duplicate-raw":
      return gzip(createTar([...cleanEntries(packageJson), { name: "package/package.json", bytes: Buffer.from(packageJson) }]));
    case "duplicate-pax":
      return gzip(createTar([
        { name: "PaxHeader/a", bytes: pax("path=package/package.json\n"), type: "x" },
        { name: "package/package.json", bytes: Buffer.from(packageJson) },
        { name: "PaxHeader/a", bytes: pax("path=package/package.json\n"), type: "x" },
        { name: "package/package.json", bytes: Buffer.from(packageJson) },
      ]));
    case "symlink":
      return specialArchive(packageJson, "2");
    case "hardlink":
      return specialArchive(packageJson, "1");
    case "device":
      return specialArchive(packageJson, "3");
    case "fifo":
      return specialArchive(packageJson, "6");
    case "global-pax":
      return specialArchive(packageJson, "g");
    case "gnu-long-path":
      return specialArchive(packageJson, "L");
    case "unknown-type":
      return specialArchive(packageJson, "Z");
    default:
      throw new Error("unhandled mutation id");
  }
}

function pax(value: string) {
  let length = 0;
  while (true) {
    const body = Buffer.from(String(length) + " " + value);
    if (body.length === length) {
      return body;
    }
    length = body.length;
  }
}

function paxRecords(...records: string[]): Buffer {
  return Buffer.concat(records.map((record) => pax(record)));
}

function adjustedPaxLength(payload: Buffer, delta: -1 | 1): Buffer {
  const separator = payload.indexOf(32);
  if (separator <= 0) {
    throw new Error("PAX_LENGTH_ORACLE_MISSING");
  }
  const declared = Number(payload.subarray(0, separator).toString("ascii"));
  const replacement = String(declared + delta);
  if (replacement.length !== separator) {
    throw new Error("PAX_LENGTH_ORACLE_WIDTH");
  }
  const changed = Buffer.from(payload);
  changed.write(replacement, 0, separator, "ascii");
  return changed;
}

function specialArchive(packageJson: Buffer, type: NonNullable<TarEntry["type"]>) {
  return gzip(createTar([
    { name: "package/", bytes: Buffer.alloc(0), type: "5" },
    { name: "package/package.json", bytes: Buffer.from(packageJson) },
    { name: "package/forbidden", bytes: Buffer.alloc(0), type },
  ]));
}

async function writeMutation(id: string, packageJson: Buffer) {
  const root = await externalRoot();
  const path = join(root, id + ".tgz");
  await writeFile(path, mutationArchive(id, packageJson));
  return path;
}

function requiredFile(recipe: Recipe, reference: string): string {
  const value = recipe.files[reference];
  if (value === undefined) {
    throw new Error("MISSING_FIXTURE_FILE");
  }
  return value;
}

function exactFixtureExpected(recipe: Recipe): Finding[] {
  return [
    {
      ruleId: "FORBIDDEN_DEPENDENCY",
      relativeRef: "package.json",
      contentDigest: shaRef(requiredFile(recipe, "package.json")),
    },
    {
      ruleId: "PACKAGE_CONTENT_FORBIDDEN",
      relativeRef: "package.json",
      contentDigest: shaRef(requiredFile(recipe, "package.json")),
    },
    {
      ruleId: "SECRET_DETECTED",
      relativeRef: "dist/index.js",
      contentDigest: shaRef(requiredFile(recipe, "dist/index.js")),
    },
    {
      ruleId: "UNREGISTERED_VENDOR",
      relativeRef: "vendor/unregistered-slice.js",
      contentDigest: shaRef(requiredFile(recipe, "vendor/unregistered-slice.js")),
    },
  ];
}

describe.sequential("package-integrity-v2", () => {
  it("PI2-IMPORT-001", async () => {
    expect(Object.keys(integrityModule).sort()).toEqual(["IntegrityError", "inspectPackage"]);
    const error = new integrityModule.IntegrityError("tar");
    expect(JSON.stringify(error)).toBe("{\"code\":\"SCANNER_UNAVAILABLE\",\"causeRef\":\"tar\",\"retryable\":false}");
    expect(error.stack).toBe("IntegrityError: SCANNER_UNAVAILABLE");
    expect(error.name).toBe("IntegrityError");
    expect(error.message).toBe("SCANNER_UNAVAILABLE");
    expect(Object.keys(error)).toEqual(["code", "causeRef", "retryable"]);
    expect("cause" in error).toBe(false);

    const trackedSources = await Promise.all([
      readFile(resolve(ROOT, "scripts/check-package-integrity.mjs"), "utf8"),
      readFile(resolve(ROOT, "packages/sdk/test/governance/package-integrity.test.ts"), "utf8"),
    ]);
    const forbiddenForms = [
      ["@ts-", "nocheck"],
      ["import", "("],
      ["vi.", "importActual"],
      ["create", "Require"],
      ["new ", "Function"],
      ["eval", "("],
    ].map((parts) => parts.join(""));
    for (const forbidden of forbiddenForms) {
      expect(trackedSources.every((source) => !source.includes(forbidden))).toBe(true);
    }
    const sandbox = await createScannerSandbox({ instrumentIo: true });
    const probe = join(sandbox.root, "import-probe.mjs");
    await writeFile(probe, [
      "import * as imported from " + JSON.stringify(pathToFileURL(resolve(ROOT, "scripts/check-package-integrity.mjs")).href) + ";",
      'import * as instrumented from "./scripts/check-package-integrity.mjs";',
      "if (Object.keys(instrumented).sort().join(',') !== 'IntegrityError,inspectPackage') process.exit(7);",
      "const descriptors = Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(imported)).filter(([key]) => key !== Symbol.toStringTag).map(([key, descriptor]) => [key, { configurable: descriptor.configurable, enumerable: descriptor.enumerable, writable: descriptor.writable, kind: Object.hasOwn(descriptor, 'value') ? 'value' : 'get' }]));",
      "process.stdout.write(JSON.stringify({ keys: Object.keys(imported).sort(), descriptors }));",
      "",
    ].join("\n"), "utf8");
    const imported = spawnSync(process.execPath, [probe], { cwd: sandbox.root, encoding: "utf8" });
    expect({ status: imported.status, signal: imported.signal, stderr: imported.stderr }).toEqual({ status: 0, signal: null, stderr: "" });
    expect(JSON.parse(imported.stdout)).toEqual({
      keys: ["IntegrityError", "inspectPackage"],
      descriptors: {
        IntegrityError: { configurable: false, enumerable: true, writable: true, kind: "value" },
        inspectPackage: { configurable: false, enumerable: true, writable: true, kind: "value" },
      },
    });
    expect(await ioTranscript(sandbox.ioLogPath)).toBe("");
  });

  it("PI2-CLEAN-001", async () => {
    const withFinalLf = await packageTruth();
    const withoutFinalLf = Buffer.from(withFinalLf.toString("utf8").replace(/\n$/, ""));
    for (const manifest of [withFinalLf, withoutFinalLf]) {
      const tarball = await writeArchive(cleanEntries(manifest));
      const first = await inspect(tarball);
      const second = await inspect(tarball);
      expect(first).toEqual(await reportOracle(tarball, []));
      expect(canonicalJsonOracle(first)).toBe(canonicalJsonOracle(second));
      expect(first).not.toBe(second);
      expect(first.findings).not.toBe(second.findings);
      expectDeepFrozenReport(first);
      expectDeepFrozenReport(second);
    }
  });

  it("PI2-FX-001", async () => {
    const recipe = await readRecipe();
    const entries: TarEntry[] = [{ name: "package/", bytes: Buffer.alloc(0), type: "5" }];
    for (const [reference, contents] of Object.entries(recipe.files)) {
      entries.push({ name: "package/" + reference, bytes: Buffer.from(contents) });
    }
    const tarball = await writeArchive(entries);
    const report = await inspect(tarball);
    expect(report).toEqual(await reportOracle(tarball, exactFixtureExpected(recipe)));
    expectDeepFrozenReport(report);
    const surface = JSON.stringify(report);
    for (const forbidden of recipe.oracle.mustNotContain) {
      expect(surface).not.toContain(forbidden);
    }
  });

  it("PI2-RULE-001", async () => {
    const files = {
      "dist/first.js": "@adeptify/one @adeptify/two\n",
      "dist/all.js": "@adeptify/client-core\nSOURCE: reviewed?\ntoken = abcdefghijklmnopqrstuv\nproduct-ui-route\n",
      "vendor/root.js": "export const root = 1;\n",
      "third_party/root.js": "export const third = 1;\n",
      "third-party/root.js": "export const dashed = 1;\n",
      "dist/vendor/nested.js": "export const nested = 1;\n",
      "dist/case-negatives.js": "@Adeptify/not-a-hit\nNEXUS QUIET SHELL\nmytoken=abcdefghijklmnopqrstuv\ntokenizer:abcdefghijklmnopqrstuv\n",
      "dist/sk.js": "sk-abcdefghijklmnopqrstuv\n",
      "dist/akia.js": "AKIA0123456789ABCDEF\n",
      "dist/pem.js": "-----BEGIN PRIVATE KEY-----\n",
      "tests/illegal.js": "export const value = 1;\n",
      "dist/marker.js": "Nexus Quiet Shell\n",
      ".envlocal": "PUBLIC_ONLY=true\n",
    };
    const tarball = await writeArchive(cleanEntries(await packageTruth(), files));
    const expected = [
      finding("FORBIDDEN_DEPENDENCY", "dist/first.js", files["dist/first.js"]),
      finding("FORBIDDEN_DEPENDENCY", "dist/all.js", files["dist/all.js"]),
      finding("UNREGISTERED_VENDOR", "dist/all.js", files["dist/all.js"]),
      finding("SECRET_DETECTED", "dist/all.js", files["dist/all.js"]),
      finding("PACKAGE_CONTENT_FORBIDDEN", "dist/all.js", files["dist/all.js"]),
      finding("UNREGISTERED_VENDOR", "vendor/root.js", files["vendor/root.js"]),
      finding("UNREGISTERED_VENDOR", "third_party/root.js", files["third_party/root.js"]),
      finding("UNREGISTERED_VENDOR", "third-party/root.js", files["third-party/root.js"]),
      finding("SECRET_DETECTED", "dist/sk.js", files["dist/sk.js"]),
      finding("SECRET_DETECTED", "dist/akia.js", files["dist/akia.js"]),
      finding("SECRET_DETECTED", "dist/pem.js", files["dist/pem.js"]),
      finding("PACKAGE_CONTENT_FORBIDDEN", "tests/illegal.js", files["tests/illegal.js"]),
      finding("PACKAGE_CONTENT_FORBIDDEN", "dist/marker.js", files["dist/marker.js"]),
      finding("PACKAGE_CONTENT_FORBIDDEN", ".envlocal", files[".envlocal"]),
    ];
    const report = await inspect(tarball);
    expect(report).toEqual(await reportOracle(tarball, expected));
    expect(report.findings.filter((item) => item.relativeRef === "dist/first.js" && item.ruleId === "FORBIDDEN_DEPENDENCY")).toHaveLength(1);
    expect(report.findings.some((item) => item.relativeRef === "dist/vendor/nested.js")).toBe(false);
    expect(report.findings.some((item) => item.relativeRef === "dist/case-negatives.js")).toBe(false);

    const mutant = await expectMutantPasses("first-finding-return", tarball);
    expect(mutant.findings).not.toEqual(report.findings);
  });

  it("PI2-PACKAGE-001", async () => {
    const truth = await packageTruth();
    const parsed = JSON.parse(truth.toString("utf8")) as Record<string, unknown>;
    const equivalent = Buffer.from(JSON.stringify(Object.fromEntries(Object.entries(parsed).reverse())));
    for (const manifest of [truth, equivalent]) {
      const tarball = await writeArchive(cleanEntries(manifest));
      expect((await inspect(tarball)).findings).toEqual([]);
    }

    const changedBytes = Buffer.from(JSON.stringify({ ...parsed, name: "@prologue/changed" }));
    const changed = await writeArchive(cleanEntries(changedBytes));
    const changedReport = await inspect(changed);
    expect(changedReport.findings).toEqual([finding("PACKAGE_CONTENT_FORBIDDEN", "package.json", changedBytes)]);
    const bindingMutant = await expectMutantPasses("package-binding-bypass", changed);
    expect(bindingMutant.passed).toBe(true);

    const invalidManifests: Array<TarEntry[]> = [
      [{ name: "package/", bytes: Buffer.alloc(0), type: "5" }],
      [{ name: "package/package.json", bytes: Buffer.from("{\"x\":1,\"x\":2}") }],
      [{ name: "package/package.json", bytes: Buffer.from("{not-json}") }],
      [{ name: "package/package.json", bytes: Buffer.from("[]") }],
      [{ name: "package/package.json", bytes: truth }, { name: "package/package.json", bytes: truth }],
    ];
    for (const entries of invalidManifests) {
      await expectUnavailable(await writeArchive(entries));
    }
    const bomManifest = await writeArchive(cleanEntries(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), truth])));
    await expectUnavailableCause(bomManifest, "package-manifest");
  });

  it("PI2-DEP-001", async () => {
    const truth = JSON.parse((await packageTruth()).toString("utf8")) as Record<string, unknown>;
    for (const field of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
      const bytes = Buffer.from(JSON.stringify({ ...truth, [field]: { "@tauri-apps/api": "2.11.1" } }));
      const report = await inspect(await writeArchive(cleanEntries(bytes)));
      expect(report.findings.some((item) => item.ruleId === "FORBIDDEN_DEPENDENCY")).toBe(false);
    }
    const invalidVersions = ["^2.11.1", "latest", "file:../x", "git+https://example.invalid/x", "https://example.invalid/x.tgz", "workspace:*", "link:../x", "npm:@tauri-apps/api@2.11.1", "2.011.1", "2.11", "v2.11.1"];
    const badDependencies: Record<string, string> = { "@Tauri-apps/api": "2.11.1", unknown: "1.2.3" };
    invalidVersions.forEach((version, index) => { badDependencies["bad-" + index] = version; });
    const bytes = Buffer.from(JSON.stringify({
      ...truth,
      dependencies: badDependencies,
      devDependencies: { "@tauri-apps/api": "2.11.2" },
      optionalDependencies: { "bad name": "1.0.0" },
      peerDependencies: { "@tauri-apps/api": "2.11.1" },
    }));
    const report = await inspect(await writeArchive(cleanEntries(bytes)));
    expect(report.findings.filter((item) => item.ruleId === "FORBIDDEN_DEPENDENCY" && item.relativeRef === "package.json")).toHaveLength(1);
  });

  it("PI2-POLICY-001", async () => {
    const tarball = await writeArchive(cleanEntries(await packageTruth()));
    await expect(integrityModule.inspectPackage({ tarballPath: tarball, dependencyPolicyPath: tarball, vendorRegistryPath: VENDOR })).rejects.toMatchObject({ code: "SCANNER_UNAVAILABLE" });
    const exactPolicy = await readFile(POLICY, "utf8");
    expect(Buffer.byteLength(exactPolicy)).toBe(89);
    expect(exactPolicy).toBe(POLICY_TEXT_LITERAL);

    for (const rawDrift of [exactPolicy + " ", "\ufeff" + exactPolicy, exactPolicy.replace(/\n/g, "\r\n"), exactPolicy.replace("{", "{\0")]) {
      const sandbox = await createScannerSandbox({ policyText: rawDrift, reanchorPolicy: false });
      await expectSandboxUnavailable(sandbox, sandboxInput(sandbox, tarball), "dependency-policy");
    }

    const semanticNegatives = [
      "{\n  \"schemaVersion\": 1,\n  \"allowedDependencies\": {\n    \"@tauri-apps/api\": \"2.11.1\"\n  },\n  \"extra\": true\n}\n",
      "{\n  \"schemaVersion\": 1\n}\n",
      "{\n  \"schemaVersion\": 2,\n  \"allowedDependencies\": {\"@tauri-apps/api\": \"2.11.1\"}\n}\n",
      "{\n  \"schemaVersion\": 1,\n  \"allowedDependencies\": []\n}\n",
      "{\n  \"schemaVersion\": 1,\n  \"allowedDependencies\": {\"Bad Name\": \"2.11.1\"}\n}\n",
      "{\n  \"schemaVersion\": 1,\n  \"allowedDependencies\": {\"@tauri-apps/api\": \"^2.11.1\"}\n}\n",
      "{\n  \"schemaVersion\": 1,\n  \"allowedDependencies\": {\"z\": \"1.0.0\", \"a\": \"1.0.0\"}\n}\n",
      "{\n  \"schemaVersion\": 1,\n  \"schemaVersion\": 1,\n  \"allowedDependencies\": {\"@tauri-apps/api\": \"2.11.1\"}\n}\n",
      "{\n  \"schemaVersion\": 1,\n  \"allowedDependencies\": {}\n}\n",
    ];
    for (const policyText of semanticNegatives) {
      const sandbox = await createScannerSandbox({ policyText });
      await expectSandboxUnavailable(sandbox, sandboxInput(sandbox, tarball), "dependency-policy");
    }
    const mutantPolicy = semanticNegatives[0];
    if (mutantPolicy === undefined) {
      throw new Error("MISSING_POLICY_MUTANT_VECTOR");
    }
    const mutantReport = await expectMutantPasses("policy-semantic-bypass", tarball, { policyText: mutantPolicy });
    expect(mutantReport.passed).toBe(true);

    const symlinkSandbox = await createScannerSandbox();
    await rm(symlinkSandbox.policyPath);
    await symlink(POLICY, symlinkSandbox.policyPath);
    await expectSandboxUnavailable(symlinkSandbox, sandboxInput(symlinkSandbox, tarball));
    const directorySandbox = await createScannerSandbox();
    await rm(directorySandbox.policyPath);
    await mkdir(directorySandbox.policyPath);
    await expectSandboxUnavailable(directorySandbox, sandboxInput(directorySandbox, tarball));
  });

  it("PI2-VENDOR-001", async () => {
    const tarball = await writeArchive(cleanEntries(await packageTruth(), { "vendor/x.js": "export const x = 1;\n" }));
    const report = await inspect(tarball);
    expect(report.findings).toEqual(expect.arrayContaining([expect.objectContaining({ ruleId: "UNREGISTERED_VENDOR", relativeRef: "vendor/x.js" })]));
    await expect(integrityModule.inspectPackage({ tarballPath: tarball, dependencyPolicyPath: POLICY, vendorRegistryPath: tarball })).rejects.toMatchObject({ code: "SCANNER_UNAVAILABLE" });
    const currentVendor = await readFile(VENDOR, "utf8");
    expect(currentVendor).toContain("## Approved vendored entries\n\nNone.\n");
    const row = "| `packages/sdk/vendor/registered.js` | example/repo | abc123 | src/registered.js | MIT | none | retained | test | approved |";
    const registeredVendor = canonicalVendorWithRows([row]);
    const candidate = await reanchoredScanner(registeredVendor);
    const externalTarball = await writeArchive(cleanEntries(await packageTruth(), { "vendor/registered.js": "SOURCE: reviewed copy\n" }));
    const reanchoredReport = await candidate.inspect({
      tarballPath: externalTarball,
      dependencyPolicyPath: join(candidate.root, "packages/sdk/test/fixtures/item-01/package-integrity-policy.v1.json"),
      vendorRegistryPath: join(candidate.root, "docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md"),
    });
    expect(reanchoredReport.findings.some((finding: { ruleId: string; relativeRef: string }) => finding.ruleId === "UNREGISTERED_VENDOR" && finding.relativeRef === "vendor/registered.js")).toBe(false);

    const zeroRows = canonicalVendorWithRows([]);
    const zeroSandbox = await createScannerSandbox({ vendorText: zeroRows });
    await expectSandboxUnavailable(zeroSandbox, sandboxInput(zeroSandbox, externalTarball), "vendor-ledger");

    const proseLedger = "# VENDOR test ledger\n\nProse `packages/sdk/vendor/registered.js`.\n\n| other | table |\n|---|---|\n| `packages/sdk/vendor/registered.js` | ignored |\n\n## Approved vendored entries\n\nNone.\n\n## End\n";
    const proseSandbox = await createScannerSandbox({ vendorText: proseLedger });
    const proseEnvelope = await proseSandbox.run(sandboxInput(proseSandbox, externalTarball));
    expect(proseEnvelope.ok && proseEnvelope.report.findings.some((item) => item.ruleId === "UNREGISTERED_VENDOR")).toBe(true);
    const vendorMutant = await expectMutantPasses("vendor-backtick-bypass", externalTarball, { vendorText: proseLedger });
    expect(vendorMutant.findings.some((item) => item.ruleId === "UNREGISTERED_VENDOR")).toBe(false);

    const malformedLedgers = [
      "# x\n\n## Wrong heading\n\n" + row + "\n",
      canonicalVendorWithRows([row, row]),
      canonicalVendorWithRows([
        "| `packages/sdk/vendor/z.js` | r | 1 | s | MIT | m | n | t | a |",
        "| `packages/sdk/vendor/a.js` | r | 1 | s | MIT | m | n | t | a |",
      ]),
      canonicalVendorWithRows(["| `packages/sdk/../escape.js` | r | 1 | s | MIT | m | n | t | a |"]),
      canonicalVendorWithRows(["| `packages/sdk/vendor/a.js` |  | 1 | s | MIT | m | n | t | a |"]),
      canonicalVendorWithRows(["| `packages/sdk/vendor/a.js` | r\\|x | 1 | s | MIT | m | n | t | a |"]),
      canonicalVendorWithRows(["| packages/sdk/vendor/a.js | r | 1 | s | MIT | m | n | t | a |"]),
      canonicalVendorWithRows(["| `packages/sdk/vendor/a.js` | <b>repo</b> | 1 | s | MIT | m | n | t | a |"]),
    ];
    for (const vendorText of malformedLedgers) {
      const sandbox = await createScannerSandbox({ vendorText });
      await expectSandboxUnavailable(sandbox, sandboxInput(sandbox, externalTarball), "vendor-ledger");
    }
  });

  it("PI2-GZIP-001", async () => {
    const packageJson = await packageTruth();
    for (const id of ["gzip-bad-magic", "gzip-reserved-flags", "gzip-crc", "gzip-isize", "gzip-concatenated", "gzip-trailing"]) {
      await expectUnavailableCause(await writeMutation(id, packageJson), "gzip");
    }
    const valid = gzip(createTar(cleanEntries(packageJson)));
    const byteMutations: Array<(bytes: Buffer) => void> = [
      (bytes) => { bytes[2] = 7; },
      (bytes) => { bytes[3] = 4; },
      (bytes) => { bytes[4] = 1; },
      (bytes) => { bytes[8] = 1; },
      (bytes) => { bytes[9] = 1; },
      (bytes) => { bytes[10] = 0xff; },
    ];
    for (const [index, mutate] of byteMutations.entries()) {
      const bytes = Buffer.from(valid);
      mutate(bytes);
      await expectUnavailableCause(await writeRawArchive(bytes, "gzip-field-" + index + ".tgz"), "gzip");
    }
    for (const length of [0, 1, 9, 10, 17, valid.length - 1]) {
      await expectUnavailableCause(await writeRawArchive(valid.subarray(0, length), "gzip-truncated-" + length + ".tgz"), "gzip");
    }
    const boundaryMutant = await expectMutantPasses("single-gzip-boundary", await writeMutation("gzip-trailing", packageJson));
    expect(boundaryMutant.passed).toBe(true);
  });

  it("PI2-TAR-001", async () => {
    const packageJson = await packageTruth();
    for (const id of ["tar-bad-checksum", "tar-bad-magic", "tar-base256", "tar-short-terminator", "tar-nonzero-tail"]) {
      await expectUnavailableCause(await writeMutation(id, packageJson), "tar");
    }
    const mutateTarField = async (label: string, mutate: (tar: Buffer) => void): Promise<void> => {
      const tar = createTar(cleanEntries(packageJson));
      mutate(tar);
      await expectUnavailableCause(await writeRawArchive(gzip(tar), label + ".tgz"), "tar");
    };
    await mutateTarField("tar-version", (tar) => { tar.write("01", 263, 2, "ascii"); repackHeader(tar); });
    await mutateTarField("tar-sign", (tar) => { tar[124] = 45; repackHeader(tar); });
    await mutateTarField("tar-invalid-octal", (tar) => { tar[124] = 56; repackHeader(tar); });
    await mutateTarField("tar-octal-padding", (tar) => { tar[124] = 0; tar[125] = 49; repackHeader(tar); });
    await mutateTarField("tar-linkname", (tar) => { tar[157] = 97; repackHeader(tar); });
    await mutateTarField("tar-device", (tar) => { tar[329] = 49; repackHeader(tar); });
    await mutateTarField("tar-size-body", (tar) => { writeOctal(tar, 512 + 124, 12, packageJson.length - 1); repackHeader(tar, 512); });
    await mutateTarField("tar-padding", (tar) => { tar[1024 + packageJson.length] = 1; });
    await expectUnavailableCause(await writeRawArchive(gzip(Buffer.concat([createTar(cleanEntries(packageJson)), Buffer.alloc(1)])), "tar-partial.tgz"), "gzip");

    const checksumMutant = await expectMutantPasses("tar-header-checksum", await writeMutation("tar-bad-checksum", packageJson));
    expect(checksumMutant.passed).toBe(true);

    const shallowTar = createTar([
      { name: "package/package.json", bytes: packageJson },
      { name: "package/dist/later.js", bytes: Buffer.from("export const x = 1;\n") },
    ]);
    const secondHeader = 512 + Math.ceil(packageJson.length / 512) * 512;
    shallowTar[secondHeader + 148] = (shallowTar[secondHeader + 148] ?? 0) ^ 1;
    const shallowPath = await writeRawArchive(gzip(shallowTar), "shallow-tar.tgz");
    await expectUnavailableCause(shallowPath, "tar");
    const shallowMutant = await expectMutantPasses("shallow-tar", shallowPath);
    expect(shallowMutant.passed).toBe(true);
  });

  it("PI2-PATH-001", async () => {
    const packageJson = await packageTruth();
    for (const id of ["path-absolute", "path-traversal", "path-backslash", "path-nul"]) {
      await expectUnavailableCause(await writeMutation(id, packageJson), "tar");
    }
    const invalidNames = [
      "C:/package/x.js",
      "package/./x.js",
      "package//x.js",
      "package/control\u0001.js",
      "package/a\0b.js",
      "package/ leading.js",
      "package/trailing .js ",
      "package/e\u0301.js",
      "outside.js",
      "package",
    ];
    for (const name of invalidNames) {
      await expectUnavailableCause(await writeArchive([
        { name: "package/package.json", bytes: packageJson },
        { name, bytes: Buffer.from("x") },
      ]), "tar");
    }
    await expectUnavailableCause(await writeArchive([
      { name: "package/package.json", bytes: packageJson },
      { name: "\ufeffpackage/dist/bom.js", bytes: Buffer.from("x") },
    ]), "tar");
    const invalidUtf8 = createTar(cleanEntries(packageJson));
    invalidUtf8[512] = 0xff;
    repackHeader(invalidUtf8, 512);
    await expectUnavailableCause(await writeRawArchive(gzip(invalidUtf8), "path-invalid-utf8.tgz"), "tar");

    const outsidePath = await writeArchive([
      { name: "package/package.json", bytes: packageJson },
      { name: "outside.js", bytes: Buffer.from("export const outside = 1;\n") },
    ]);
    const pathMutant = await expectMutantPasses("resolved-path-allow-all", outsidePath);
    expect(pathMutant.passed).toBe(true);
  });

  it("PI2-TYPE-001", async () => {
    const packageJson = await packageTruth();
    for (const type of ["\0", "0"] as const) {
      const report = await inspect(await writeArchive([
        { name: "package/", bytes: Buffer.alloc(0), type: "5" },
        { name: "package/package.json", bytes: packageJson, type },
      ]));
      expect(report.passed).toBe(true);
    }
    for (const id of ["symlink", "hardlink", "device", "fifo", "global-pax", "gnu-long-path", "unknown-type"]) {
      await expectUnavailableCause(await writeMutation(id, packageJson), "tar");
    }
    for (const type of ["4", "7", "K"] as const) {
      await expectUnavailableCause(await writeArchive([
        { name: "package/package.json", bytes: packageJson },
        { name: "package/forbidden", bytes: Buffer.alloc(0), type },
      ]), "tar");
    }
    await expectUnavailableCause(await writeArchive([
      { name: "package/package.json", bytes: packageJson },
      { name: "package/nonempty/", bytes: Buffer.from("x"), type: "5" },
    ]), "tar");
    const typeMutant = await expectMutantPasses("tar-type-allow-all", await writeMutation("symlink", packageJson));
    expect(typeMutant.passed).toBe(true);
  });

  it("PI2-PAX-001", async () => {
    const packageJson = await packageTruth();
    const validBody = Buffer.from("export const pax = 1;\n");
    const validPax = await writeArchive([
      { name: "package/package.json", bytes: packageJson },
      { name: "PaxHeader/entry", bytes: paxRecords("path=package/dist/pax.js\n", "size=" + validBody.length + "\n", "mtime=0.25\n"), type: "x" },
      { name: "ignored", bytes: validBody },
    ]);
    await expect(inspect(validPax)).resolves.toMatchObject({ passed: true });
    await expectUnavailableCause(await writeMutation("duplicate-pax", packageJson), "tar");

    const validRecord = pax("path=package/dist/pax.js\n");
    const invalidPayloads = [
      adjustedPaxLength(validRecord, -1),
      adjustedPaxLength(validRecord, 1),
      Buffer.concat([Buffer.from("0"), validRecord]),
      pax("path=package/dist/x.js\r\n"),
      Buffer.from("11 path=x\0\n"),
      Buffer.from([0x36, 0x20, 0x78, 0x3d, 0xff, 0x0a]),
      paxRecords("path=package/a.js\n", "path=package/b.js\n"),
      pax("unknown=value\n"),
      pax("size=1\n"),
      pax("path=../escape.js\n"),
      pax("mtime=-1\n"),
      pax("mtime=01\n"),
    ];
    for (const [index, payload] of invalidPayloads.entries()) {
      await expectUnavailableCause(await writeArchive([
        { name: "package/package.json", bytes: packageJson },
        { name: "PaxHeader/bad-" + index, bytes: payload, type: "x" },
        { name: "package/dist/body.js", bytes: Buffer.alloc(0) },
      ]), "tar");
    }
    await expectUnavailableCause(await writeArchive([
      { name: "package/package.json", bytes: packageJson },
      { name: "PaxHeader/one", bytes: pax("mtime=0\n"), type: "x" },
      { name: "PaxHeader/two", bytes: pax("mtime=0\n"), type: "x" },
      { name: "package/dist/x.js", bytes: Buffer.alloc(0) },
    ]), "tar");
    await expectUnavailableCause(await writeArchive([
      { name: "package/package.json", bytes: packageJson },
      { name: "PaxHeader/orphan", bytes: pax("mtime=0\n"), type: "x" },
    ]), "tar");

    const bypassVector = await writeArchive([
      { name: "package/package.json", bytes: packageJson },
      { name: "PaxHeader/bypass", bytes: Buffer.from("not-a-pax-record"), type: "x" },
      { name: "package/dist/x.js", bytes: Buffer.alloc(0) },
    ]);
    await expectUnavailableCause(bypassVector, "tar");
    const paxMutant = await expectMutantPasses("local-pax-bypass", bypassVector);
    expect(paxMutant.passed).toBe(true);
  });

  it("PI2-DUP-001", async () => {
    const packageJson = await packageTruth();
    const duplicateVectors: TarEntry[][] = [
      [...cleanEntries(packageJson), { name: "package/package.json", bytes: packageJson }],
      [
        { name: "package/package.json", bytes: packageJson },
        ...paxEntry("ignored", Buffer.from("one"), "path=package/dist/alias.js\n"),
        { name: "package/dist/alias.js", bytes: Buffer.from("two") },
      ],
      [{ name: "package/package.json", bytes: packageJson }, { name: "package/collision", bytes: Buffer.alloc(0), type: "5" }, { name: "package/collision", bytes: Buffer.alloc(0) }],
      [{ name: "package/package.json", bytes: packageJson }, { name: "package/parent", bytes: Buffer.alloc(0) }, { name: "package/parent/child", bytes: Buffer.alloc(0) }],
      [{ name: "package/package.json", bytes: packageJson }, { name: "package/parent/child", bytes: Buffer.alloc(0) }, { name: "package/parent", bytes: Buffer.alloc(0) }],
      [
        { name: "package/package.json", bytes: packageJson },
        { name: "PaxHeader/same", bytes: pax("mtime=0\n"), type: "x" },
        { name: "package/a", bytes: Buffer.alloc(0) },
        { name: "PaxHeader/same", bytes: pax("mtime=0\n"), type: "x" },
        { name: "package/b", bytes: Buffer.alloc(0) },
      ],
    ];
    for (const entries of duplicateVectors) {
      await expectUnavailableCause(await writeArchive(entries), "tar");
    }
    const rawDuplicate = await writeMutation("duplicate-raw", packageJson);
    const duplicateMutant = await expectMutantPasses("duplicate-entry-bypass", rawDuplicate);
    expect(duplicateMutant.passed).toBe(true);
  });

  it("PI2-BOUND-001", async () => {
    await expectUnavailableCause(await writeRawArchive(Buffer.alloc(67_174_400), "compressed-exact.tgz"), "gzip");
    await expectUnavailableCause(await writeRawArchive(Buffer.alloc(67_174_401), "compressed-plus-one.tgz"), "input");
    await expectUnavailableCause(await writeRawArchive(gzip(Buffer.alloc(67_108_864)), "tar-exact.tgz"), "tar");
    await expectUnavailableCause(await writeRawArchive(gzip(Buffer.alloc(67_108_865)), "tar-plus-one.tgz"), "gzip");

    const packageJson = await packageTruth();
    const exactHeaders: TarEntry[] = [{ name: "package/package.json", bytes: packageJson }];
    for (let index = 1; index < 10_000; index += 1) {
      exactHeaders.push({ name: "package/d" + String(index).padStart(5, "0") + "/", bytes: Buffer.alloc(0), type: "5" });
    }
    expect((await inspect(await writeArchive(exactHeaders))).passed).toBe(true);
    await expectUnavailableCause(await writeArchive([...exactHeaders, { name: "package/overflow/", bytes: Buffer.alloc(0), type: "5" }]), "tar");

    const path4096 = pathWithExactBytes(4096);
    const path4097 = pathWithExactBytes(4097);
    const exactPathArchive = await writeArchive([
      { name: "package/package.json", bytes: packageJson },
      ...paxEntry("ignored", Buffer.alloc(0), "path=" + path4096 + "\n"),
    ]);
    expect((await inspect(exactPathArchive)).passed).toBe(true);
    await expectUnavailableCause(await writeArchive([
      { name: "package/package.json", bytes: packageJson },
      ...paxEntry("ignored", Buffer.alloc(0), "path=" + path4097 + "\n"),
    ]), "tar");

    for (const [length, available] of [[255, true], [256, false]] as const) {
      const path = "package/" + "s".repeat(length);
      const archive = await writeArchive([{ name: "package/package.json", bytes: packageJson }, ...paxEntry("ignored", Buffer.alloc(0), "path=" + path + "\n")]);
      if (available) {
        expect((await inspect(archive)).passed).toBe(true);
      } else {
        await expectUnavailableCause(archive, "tar");
      }
    }
    for (const [depth, available] of [[64, true], [65, false]] as const) {
      const path = ["package", ...Array.from({ length: depth - 1 }, (_, index) => "d" + index)].join("/");
      const archive = await writeArchive([{ name: "package/package.json", bytes: packageJson }, ...paxEntry("ignored", Buffer.alloc(0), "path=" + path + "\n")]);
      if (available) {
        expect((await inspect(archive)).passed).toBe(true);
      } else {
        await expectUnavailableCause(archive, "tar");
      }
    }
  });

  it("PI2-BOUND-002", async () => {
    const packageJson = await packageTruth();
    const isolatedScanner = await createScannerSandbox();
    let mutantTarball = "";
    let mutantExpected: readonly Finding[] = [];
    for (const count of [199, 200, 201, 350]) {
      const forward = findingEntries(count);
      const reverse = findingEntries(count, true);
      const reports: IntegrityReport[] = [];
      for (const vector of [forward, reverse]) {
        const tarball = await writeArchive([{ name: "package/package.json", bytes: packageJson }, ...vector.entries]);
        const report = await isolatedScanner.inspect(tarball);
        const expected = await reportOracle(tarball, vector.findings);
        expect(report).toEqual(expected);
        expect(report.truncated).toBe(count > 200);
        reports.push(report);
        if (count === 350 && vector === reverse) {
          mutantTarball = tarball;
          mutantExpected = expected.findings;
        }
      }
      expect(reports[0]?.findings).toEqual(reports[1]?.findings);
    }
    const sortMutant = await expectMutantPasses("slice-before-sort", mutantTarball);
    expect(sortMutant.findings).not.toEqual(mutantExpected);
  });

  it("PI2-INPUT-001", async () => {
    const tarball = await writeArchive(cleanEntries(await packageTruth()));
    class InputClass {
      tarballPath = tarball;
      dependencyPolicyPath = POLICY;
      vendorRegistryPath = VENDOR;
    }
    const accessor = { tarballPath: tarball, dependencyPolicyPath: POLICY } as Record<string, unknown>;
    Object.defineProperty(accessor, "vendorRegistryPath", { enumerable: true, get: () => VENDOR });
    const withSymbol = { tarballPath: tarball, dependencyPolicyPath: POLICY, vendorRegistryPath: VENDOR, [Symbol("extra")]: true };
    const mutatingProxyTarget: { tarballPath: string; dependencyPolicyPath: string; vendorRegistryPath?: string } = { tarballPath: tarball, dependencyPolicyPath: POLICY, vendorRegistryPath: VENDOR };
    let ownKeyCalls = 0;
    const mutatingProxy = new Proxy(mutatingProxyTarget, {
      ownKeys(target) {
        ownKeyCalls += 1;
        if (ownKeyCalls === 2) {
          delete target.vendorRegistryPath;
        }
        return Reflect.ownKeys(target);
      },
    });
    const revoked = Proxy.revocable({ tarballPath: tarball, dependencyPolicyPath: POLICY, vendorRegistryPath: VENDOR }, {});
    revoked.revoke();
    const invalids: unknown[] = [
      null,
      [],
      new InputClass(),
      { tarballPath: tarball, dependencyPolicyPath: POLICY },
      { tarballPath: tarball, dependencyPolicyPath: POLICY, vendorRegistryPath: VENDOR, extra: "x" },
      { tarballPath: 1, dependencyPolicyPath: POLICY, vendorRegistryPath: VENDOR },
      accessor,
      withSymbol,
      new Proxy({}, { ownKeys() { throw new Error("needle"); } }),
      mutatingProxy,
      revoked.proxy,
    ];
    for (const input of invalids) {
      await expect(integrityModule.inspectPackage(input as never)).rejects.toMatchObject({ code: "SCANNER_UNAVAILABLE", causeRef: "input" });
    }
    const errorCanary = "sk-inputErrorLeak000111222333444";
    const maliciousVectors = maliciousInputErrorVectors(errorCanary);
    const priorErrorPath = await writeRawArchive(Buffer.from("bad"), "prior-issued-error.tgz");
    let priorPublicError: unknown;
    try {
      await inspect(priorErrorPath);
    } catch (error) {
      priorPublicError = error;
    }
    if (!(priorPublicError instanceof integrityModule.IntegrityError)) {
      throw new Error("MISSING_PRIOR_PUBLIC_ERROR");
    }
    expect((priorPublicError as integrityModule.IntegrityError & { causeRef: string }).causeRef).toBe("gzip");
    priorPublicError.name = errorCanary;
    priorPublicError.message = errorCanary;
    priorPublicError.stack = errorCanary;
    maliciousVectors.push({
      input: new Proxy({}, { getPrototypeOf() { throw priorPublicError; } }),
      thrown: priorPublicError,
    });
    for (const vector of maliciousVectors) {
      let caught: unknown;
      try {
        await integrityModule.inspectPackage(vector.input as never);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(integrityModule.IntegrityError);
      expect(Object.is(caught, vector.thrown)).toBe(false);
      expect(JSON.stringify(caught)).toBe("{\"code\":\"SCANNER_UNAVAILABLE\",\"causeRef\":\"input\",\"retryable\":false}");
      expect((caught as Error).name).toBe("IntegrityError");
      expect((caught as Error).message).toBe("SCANNER_UNAVAILABLE");
      expect((caught as Error).stack).toBe("IntegrityError: SCANNER_UNAVAILABLE");
      expect(JSON.stringify(caught) + String((caught as Error).stack)).not.toContain(errorCanary);
    }
    await expect(integrityModule.inspectPackage({ tarballPath: "relative.tgz", dependencyPolicyPath: POLICY, vendorRegistryPath: VENDOR })).rejects.toMatchObject({ causeRef: "input" });
    await expect(integrityModule.inspectPackage({ tarballPath: PACKAGE_TRUTH_PATH, dependencyPolicyPath: POLICY, vendorRegistryPath: VENDOR })).rejects.toMatchObject({ causeRef: "input" });
    const wrongExtension = await writeRawArchive(await readFile(tarball), "package.bin");
    await expect(integrityModule.inspectPackage({ tarballPath: wrongExtension, dependencyPolicyPath: POLICY, vendorRegistryPath: VENDOR })).rejects.toMatchObject({ causeRef: "input" });
    const aliasRoot = await externalRoot();
    const hardlink = join(aliasRoot, "package-alias.tgz");
    await link(PACKAGE_TRUTH_PATH, hardlink);
    await expect(integrityModule.inspectPackage({ tarballPath: hardlink, dependencyPolicyPath: POLICY, vendorRegistryPath: VENDOR })).rejects.toMatchObject({ causeRef: "input" });

    const sandbox = await createScannerSandbox({ instrumentIo: true });
    const invalidRunner = join(sandbox.root, "invalid-input-probe.mjs");
    await writeFile(invalidRunner, [
      'import * as integrityModule from "./scripts/check-package-integrity.mjs";',
      'const canary = "sk-childErrorLeak000111222333444";',
      'const publicError = new integrityModule.IntegrityError("tar"); publicError.name = canary; publicError.message = canary; publicError.stack = canary;',
      'const revoked = Proxy.revocable(new integrityModule.IntegrityError("tar"), {}); const revokedError = revoked.proxy; revoked.revoke();',
      'const values = [null, [], {}, { tarballPath: 1, dependencyPolicyPath: "x", vendorRegistryPath: "y" }, new Proxy({}, { ownKeys() { throw new Error("canary"); } }), new Proxy({}, { getPrototypeOf() { throw publicError; } }), new Proxy({}, { getPrototypeOf() { throw revokedError; } })];',
      'for (const value of values) { try { await integrityModule.inspectPackage(value); process.exit(9); } catch (error) { const surface = JSON.stringify(error) + String(error.stack); if (error === publicError || error === revokedError || error.code !== "SCANNER_UNAVAILABLE" || error.causeRef !== "input" || error.name !== "IntegrityError" || error.message !== "SCANNER_UNAVAILABLE" || error.stack !== "IntegrityError: SCANNER_UNAVAILABLE" || surface.includes(canary)) process.exit(8); } }',
      '',
    ].join("\n"), "utf8");
    const invalidProbe = spawnSync(process.execPath, [invalidRunner], { cwd: sandbox.root, encoding: "utf8" });
    expect({ status: invalidProbe.status, signal: invalidProbe.signal, stdout: invalidProbe.stdout, stderr: invalidProbe.stderr }).toEqual({ status: 0, signal: null, stdout: "", stderr: "" });
    expect(await ioTranscript(sandbox.ioLogPath)).toBe("");
  });

  it("PI2-FS-001", async () => {
    const root = await externalRoot();
    const source = await writeArchive(cleanEntries(await packageTruth()));
    const linked = join(root, "linked.tgz");
    await symlink(source, linked);
    await expectUnavailable(linked);
    const directoryTarball = join(root, "directory.tgz");
    await mkdir(directoryTarball);
    await expectUnavailable(directoryTarball);
    const parentAliasRoot = await externalRoot();
    const realParent = join(parentAliasRoot, "real-parent");
    const aliasParent = join(parentAliasRoot, "alias-parent");
    await mkdir(realParent);
    await writeFile(join(realParent, "package.tgz"), await readFile(source));
    await symlink(realParent, aliasParent);
    await expectUnavailable(join(aliasParent, "package.tgz"));

    const leafTargets: Array<(sandbox: ScannerSandbox) => string> = [
      (sandbox) => sandbox.policyPath,
      (sandbox) => sandbox.vendorPath,
      (sandbox) => join(sandbox.root, "packages/sdk/package.json"),
    ];
    for (const locate of leafTargets) {
      const sandbox = await createScannerSandbox();
      const leaf = locate(sandbox);
      const backup = leaf + ".real";
      await rename(leaf, backup);
      await symlink(backup, leaf);
      await expectSandboxUnavailable(sandbox, sandboxInput(sandbox, source));
    }
    for (const locate of leafTargets) {
      const sandbox = await createScannerSandbox();
      const leaf = locate(sandbox);
      await rm(leaf);
      await mkdir(leaf);
      await expectSandboxUnavailable(sandbox, sandboxInput(sandbox, source));
    }
    const intermediateTargets: Array<(sandbox: ScannerSandbox) => string> = [
      (sandbox) => join(sandbox.root, "packages/sdk"),
      (sandbox) => join(sandbox.root, "packages/sdk/test/fixtures/item-01"),
      (sandbox) => join(sandbox.root, "docs/items/ITEM-30-adeptify-compat-migration/migration"),
    ];
    for (const locate of intermediateTargets) {
      const intermediateSandbox = await createScannerSandbox();
      const target = locate(intermediateSandbox);
      await rename(target, target + ".real");
      await symlink(target + ".real", target);
      await expectSandboxUnavailable(intermediateSandbox, sandboxInput(intermediateSandbox, source));
    }

    let transcript = "";
    for (const swapMode of ["bytes", "inode"] as const) {
      const originalSwapTarball = await writeArchive(cleanEntries(await packageTruth()));
      const originalSwap = await createScannerSandbox({ instrumentIo: true, swapTarballPath: originalSwapTarball, swapMode, swapOnBindOrdinal: 1 });
      await expectSandboxUnavailable(originalSwap, sandboxInput(originalSwap, originalSwapTarball), "input");
      transcript += await ioTranscript(originalSwap.ioLogPath);
    }
    const fixedCauses = { package: "package-truth", policy: "dependency-policy", vendor: "vendor-ledger" } as const;
    for (const swapFixedInput of ["package", "policy", "vendor"] as const) {
      const fixedSwap = await createScannerSandbox({ instrumentIo: true, swapFixedInput, swapMode: "inode", swapOnBindOrdinal: 1 });
      await expectSandboxUnavailable(fixedSwap, sandboxInput(fixedSwap, source), fixedCauses[swapFixedInput]);
    }
    const finalReadSwapTarball = await writeArchive(cleanEntries(await packageTruth()));
    const finalReadSwap = await createScannerSandbox({
      instrumentIo: true,
      swapTarballPath: finalReadSwapTarball,
      swapMode: "inode",
      swapOnBindOrdinal: 2,
    });
    await expectSandboxUnavailable(finalReadSwap, sandboxInput(finalReadSwap, finalReadSwapTarball), "input-window");
    expect(transcript).toContain("fs:open\n");
    expect(transcript).toContain("fs:fstat\n");
    expect(transcript).toContain("fs:close\n");
    expect(transcript).not.toContain("fs:readFile\n");
    expect(transcript).not.toContain("writeFile");

    const mutantSwapTarball = await writeArchive(cleanEntries(await packageTruth()));
    const windowMutant = await expectMutantPasses("skip-final-reread", mutantSwapTarball, {
      instrumentIo: true,
      swapTarballPath: mutantSwapTarball,
      swapMode: "inode",
      swapOnBindOrdinal: 2,
    });
    expect(windowMutant.passed).toBe(true);

    const quietTarball = await writeArchive(cleanEntries(await packageTruth()));
    const quietSandbox = await createScannerSandbox({ instrumentIo: true });
    const quietReport = await quietSandbox.inspect(quietTarball);
    const quietTranscript = await ioTranscript(quietSandbox.ioLogPath);
    expect(quietTranscript).toContain("fs:open\n");
    expect(quietTranscript).toContain("fs:fstat\n");
    expect(quietTranscript).toContain("fs:read\n");
    expect(quietTranscript).toContain("fs:close\n");
    expect(quietTranscript).toContain("crypto:createHash\n");
    expect(quietTranscript).toContain("zlib:inflateRawSync\n");
    expect(quietTranscript).not.toContain("fs:readFile\n");
    expect(quietTranscript).not.toContain("writeFile");
    for (const location of ["root", "tarball-parent", "fixed-intermediate"] as const) {
      for (const mode of ["retain", "remove"] as const) {
        const churned = await createScannerSandbox({
          instrumentIo: true,
          churn: { location, mode },
          anchorPath: quietTarball,
        });
        const churnedReport = await churned.inspect(quietTarball);
        expect(canonicalJsonOracle(churnedReport)).toBe(canonicalJsonOracle(quietReport));
        await expectSatelliteOverStrict("restore-directory-size-mtime-ctime", quietTarball, {
          instrumentIo: true,
          churn: { location, mode },
          anchorPath: quietTarball,
        });
      }
    }

    const held = await writeHeldArchive();
    await expectSatelliteTooWeak("drop-directory-ino", held, {
      instrumentIo: true,
      replaceTarballParent: true,
      anchorPath: held,
    }, "input");
    await expectSatelliteTooWeak("drop-directory-mode", quietTarball, {
      instrumentIo: true,
      directoryModeTarget: "tarball-parent",
      anchorPath: quietTarball,
    }, "input");

    await expectSatelliteTooWeak("path-based-read", quietTarball, {
      instrumentIo: true,
      swapTarballPath: quietTarball,
      swapMode: "inode",
      swapOnBindOrdinal: 1,
    }, "input");
    await expectSatelliteTooWeak("skip-post-fstat", quietTarball, {
      instrumentIo: true,
      handleFault: "post-fstat",
      anchorPath: quietTarball,
    }, "input");

    for (const handleFault of ["growth", "short", "close"] as const) {
      const fault = await createScannerSandbox({ instrumentIo: true, handleFault, anchorPath: quietTarball });
      await expectSandboxUnavailable(fault, sandboxInput(fault, quietTarball), "input");
    }
  });

  it("PI2-ERROR-001", async () => {
    const root = await externalRoot();
    const secretPath = join(root, "sk-errorLeak000111222333444.tgz");
    await writeFile(secretPath, Buffer.from("bad"));
    try {
      await inspect(secretPath);
    } catch (error) {
      expect(error).toBeInstanceOf(integrityModule.IntegrityError);
      const surface = JSON.stringify(error) + String((error as Error).stack);
      expect(surface).not.toContain(root);
      expect(surface).not.toContain("sk-errorLeak000111222333444");
      expect(surface).not.toMatch(/ENOENT|EACCES|SyntaxError|RangeError/);
      expect(surface.length).toBeLessThan(256);
    }
    const parserCanary = "sk-parserLeak000111222333444";
    await writeFile(secretPath, Buffer.from(parserCanary));
    await expect(inspect(secretPath)).rejects.toMatchObject({ causeRef: "gzip" });
    const cli = spawnSync(process.execPath, ["scripts/check-package-integrity.mjs", "--tarball", secretPath], { cwd: ROOT, encoding: "utf8" });
    expect({ status: cli.status, stdout: cli.stdout, stderr: cli.stderr }).toEqual({ status: 2, stdout: "", stderr: "SCANNER_UNAVAILABLE\n" });
    expect(cli.stdout + cli.stderr).not.toContain(parserCanary);
    expect(cli.stdout + cli.stderr).not.toContain(root);

    const cleanTarball = await writeArchive(cleanEntries(await packageTruth()));
    const reportSurface = canonicalJsonOracle(await inspect(cleanTarball));
    expect(reportSurface).not.toContain(ROOT);
    expect(reportSurface).not.toContain(root.split("/").at(-1) ?? root);

    const errorCanary = "sk-publicErrorLeak000111222333444";
    for (const vector of maliciousInputErrorVectors(errorCanary)) {
      let caught: unknown;
      try {
        await integrityModule.inspectPackage(vector.input as never);
      } catch (error) {
        caught = error;
      }
      const surface = JSON.stringify(caught) + String((caught as Error).name) + String((caught as Error).message) + String((caught as Error).stack);
      expect(caught).toBeInstanceOf(integrityModule.IntegrityError);
      expect(Object.is(caught, vector.thrown)).toBe(false);
      expect(surface).not.toContain(errorCanary);
      expect(surface).not.toContain(root);
      expect(surface.length).toBeLessThan(256);
    }
  });

  it("PI2-CLI-001", async () => {
    const tarball = await writeArchive(cleanEntries(await packageTruth()));
    const moduleReport = await inspect(tarball);
    const cleanText = spawnSync(process.execPath, ["scripts/check-package-integrity.mjs", "--tarball", tarball], { cwd: ROOT, encoding: "utf8" });
    expect({ status: cleanText.status, signal: cleanText.signal, stdout: cleanText.stdout, stderr: cleanText.stderr }).toEqual({ status: 0, signal: null, stdout: "PACKAGE_INTEGRITY_VALID\n", stderr: "" });
    const cleanJson = spawnSync(process.execPath, ["scripts/check-package-integrity.mjs", "--tarball", tarball, "--json"], { cwd: ROOT, encoding: "utf8" });
    expect({ status: cleanJson.status, signal: cleanJson.signal, stdout: cleanJson.stdout, stderr: cleanJson.stderr }).toEqual({ status: 0, signal: null, stdout: canonicalJsonOracle(moduleReport) + "\n", stderr: "" });

    const recipe = await readRecipe();
    const deniedEntries: TarEntry[] = [{ name: "package/", bytes: Buffer.alloc(0), type: "5" }];
    for (const [reference, contents] of Object.entries(recipe.files)) {
      deniedEntries.push({ name: "package/" + reference, bytes: Buffer.from(contents) });
    }
    const deniedTarball = await writeArchive(deniedEntries);
    const deniedReport = await inspect(deniedTarball);
    const deniedText = spawnSync(process.execPath, ["scripts/check-package-integrity.mjs", "--tarball", deniedTarball], { cwd: ROOT, encoding: "utf8" });
    expect({ status: deniedText.status, stdout: deniedText.stdout, stderr: deniedText.stderr }).toEqual({ status: 1, stdout: "", stderr: "PACKAGE_INTEGRITY_DENIED\n" });
    const deniedJson = spawnSync(process.execPath, ["scripts/check-package-integrity.mjs", "--tarball", deniedTarball, "--json"], { cwd: ROOT, encoding: "utf8" });
    expect({ status: deniedJson.status, stdout: deniedJson.stdout, stderr: deniedJson.stderr }).toEqual({ status: 1, stdout: canonicalJsonOracle(deniedReport) + "\n", stderr: "" });

    const unavailableTarball = await writeRawArchive(Buffer.from("not-gzip"), "unavailable.tgz");
    const unavailable = spawnSync(process.execPath, ["scripts/check-package-integrity.mjs", "--tarball", unavailableTarball], { cwd: ROOT, encoding: "utf8" });
    expect({ status: unavailable.status, stdout: unavailable.stdout, stderr: unavailable.stderr }).toEqual({ status: 2, stdout: "", stderr: "SCANNER_UNAVAILABLE\n" });

    for (const cliFaultMode of ["callback", "event"] as const) {
      const faultSandbox = await createScannerSandbox({ cliFaultStream: "stdout", cliFaultMode });
      const fault = faultSandbox.runCli(["--tarball", tarball]);
      expect({ status: fault.status, signal: fault.signal, stdout: fault.stdout, stderr: fault.stderr }).toEqual({ status: 2, signal: null, stdout: "", stderr: "" });
      const deniedFaultSandbox = await createScannerSandbox({ cliFaultStream: "stderr", cliFaultMode });
      const deniedFault = deniedFaultSandbox.runCli(["--tarball", deniedTarball]);
      expect({ status: deniedFault.status, signal: deniedFault.signal, stdout: deniedFault.stdout, stderr: deniedFault.stderr }).toEqual({ status: 2, signal: null, stdout: "", stderr: "" });
    }
    const unavailableFaultSandbox = await createScannerSandbox({ cliFaultStream: "stderr" });
    const unavailableFault = unavailableFaultSandbox.runCli([]);
    expect({ status: unavailableFault.status, signal: unavailableFault.signal, stdout: unavailableFault.stdout, stderr: unavailableFault.stderr }).toEqual({ status: 2, signal: null, stdout: "", stderr: "" });
  });

  it("PI2-CLI-002", async () => {
    const invalidArgv = [
      [], ["--json"], ["--tarball"], ["--tarball", ""], ["--tarball", "relative.tgz"],
      ["--tarball=relative.tgz"], ["--tarball", "/tmp/../tmp/x.tgz"], ["--tarball", "/tmp/x.tgz", "--json", "x"],
      ["--json", "--tarball", "/tmp/x.tgz"], ["--tarball", "/tmp/x.tgz", "--vendor", "x"], ["--help"],
      ["--version"], ["x"], ["--tarball", "/tmp/x.tgz", "--unknown"], ["--tarball", "/tmp/x.tgz", "--json", "--json"],
      ["--tarball", "/tmp/x.tgz", "--tarball"], ["--tarball", "/tmp/x.tgz", "--policy", "x"], ["--tarball", "/tmp/x.tgz", "--"],
      ["--tarball", "/tmp/x.tgz", "--JSON"], ["--TARBALL", "/tmp/x.tgz"], ["--tarball", "./x.tgz"],
      ["--tarball", "/tmp/x.tgz", "json"], ["--tarball", "/tmp/x.tgz", "--json=true"], ["--tarball", "/tmp/x.tgz", "-j"],
      ["--tarball", "/tmp/x.tgz", "--tarball=/tmp/y.tgz"],
    ];
    expect(invalidArgv).toHaveLength(25);
    const sandbox = await createScannerSandbox({ instrumentIo: true });
    for (const args of invalidArgv) {
      const result = spawnSync(process.execPath, ["scripts/check-package-integrity.mjs", ...args], { cwd: ROOT, encoding: "utf8" });
      expect({ status: result.status, signal: result.signal, stdout: result.stdout, stderr: result.stderr }).toEqual({ status: 2, signal: null, stdout: "", stderr: "SCANNER_UNAVAILABLE\n" });
      const instrumented = sandbox.runCli(args);
      expect({ status: instrumented.status, signal: instrumented.signal, stdout: instrumented.stdout, stderr: instrumented.stderr }).toEqual({ status: 2, signal: null, stdout: "", stderr: "SCANNER_UNAVAILABLE\n" });
      expect(await ioTranscript(sandbox.ioLogPath)).toBe("");
    }

    const mutant = await createScannerSandbox({ instrumentIo: true, mutate: "cli-read-before-argv" });
    const mutantResult = mutant.runCli([]);
    expect(mutantResult.status).toBe(2);
    expect(await ioTranscript(mutant.ioLogPath)).toContain("fs:readFile\n");
    markMutantKilled("cli-read-before-argv");
  });

  it("PI2-LIFE-001", async () => {
    const tarball = await writeArchive(cleanEntries(await packageTruth()));
    const sandbox = await createScannerSandbox();
    const sameInput = sandboxInput(sandbox, tarball);
    const same = await Promise.all(Array.from({ length: 16 }, () => sandbox.runAsync(sameInput)));
    expect(same.every((envelope) => envelope.ok)).toBe(true);
    const sameReports = same.flatMap((envelope) => envelope.ok ? [envelope.report] : []);
    expect(new Set(sameReports.map(canonicalJsonOracle))).toEqual(new Set([canonicalJsonOracle(sameReports[0])]));

    const mixedTarballs = await Promise.all(Array.from({ length: 8 }, async (_, index) => index % 2 === 0
      ? writeArchive(cleanEntries(await packageTruth()))
      : writeArchive(cleanEntries(await packageTruth(), { ["tests/mixed-" + index + ".js"]: "export const x = " + index + ";\n" }))));
    const mixed = await Promise.all(mixedTarballs.map((path) => sandbox.runAsync(sandboxInput(sandbox, path))));
    expect(mixed.every((envelope, index) => envelope.ok && envelope.report.passed === (index % 2 === 0))).toBe(true);
    mixed.forEach((envelope, index) => {
      if (!envelope.ok) {
        throw new Error("MIXED_CONCURRENCY_UNAVAILABLE");
      }
      expect(envelope.report.findings.map((item) => item.relativeRef)).toEqual(index % 2 === 0 ? [] : ["tests/mixed-" + index + ".js"]);
    });

    const crashAnchors = [
      "const state = await loadInputState(normalizedInput);",
      "const archive = assertSingleGzipMember(state.tarball.bytes);",
      "const entries = parseTarArchive(archive);",
      "await verifyInputWindow(state);",
    ];
    for (const crashAnchor of crashAnchors) {
      const crash = await createScannerSandbox({ crashAnchor });
      await expect(crash.run(sandboxInput(crash, tarball))).rejects.toThrow("SCANNER_CHILD_TRANSPORT_FAILURE");
      await removeAndProveAbsent(crash.root);
      const restart = await createScannerSandbox();
      const restarted = await restart.run(sandboxInput(restart, tarball));
      expect(restarted.ok && restarted.report.passed).toBe(true);
    }

    const cleanupRoot = await externalRoot();
    const cleanupChild = join(cleanupRoot, "owned");
    await mkdir(cleanupChild);
    let cleanupFailure: unknown;
    await chmod(cleanupRoot, 0o000);
    try {
      try {
        throw new Error("PRIMARY_VERDICT");
      } finally {
        await removeAndProveAbsent(cleanupChild);
      }
    } catch (error) {
      cleanupFailure = error;
    } finally {
      await chmod(cleanupRoot, 0o700);
      await removeAndProveAbsent(cleanupRoot);
    }
    expect(cleanupFailure).toBeInstanceOf(Error);
    expect((cleanupFailure as Error).message).not.toBe("PRIMARY_VERDICT");

    expect([...killedMutants].sort()).toEqual([...MUTANT_IDS].sort());
  });
});
