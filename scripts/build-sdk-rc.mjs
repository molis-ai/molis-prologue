#!/usr/bin/env node
/**
 * Deterministic RC build primitives (ITEM-01 / CTR-ITEM-01-004).
 *
 * This module deliberately has no implicit output directory. Callers must
 * obtain a harness-owned scratch root before any artifact is written.
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { verifyBuildInput } from "./verify-toolchain-bootstrap.mjs";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const TAR_BLOCK_SIZE = 512;
const SAFE_BUILD_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
let buildInputReceiptPromise;
let validatedToolchainDigest;

export class BuildError extends Error {
  /** @param {string} code */
  constructor(code) {
    // Error strings are retained in CI logs. Never interpolate a path,
    // source body, tool output, or caller input here.
    super(code);
    this.name = "BuildError";
    this.code = code;
    this.retryable = false;
  }
}

/** @param {string} code @returns {never} */
function fail(code) {
  throw new BuildError(code);
}

/** @param {string | Uint8Array} value */
export function sha256(value) {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

/** @param {string} left @param {string} right */
function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** @param {unknown} value */
function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Stable JSON with code-unit key ordering. Locale collation and insertion
 * order are not permitted to influence any RC identity.
 * @param {unknown} value
 * @returns {string}
 */
export function canonicalJson(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) fail("BUILD_INPUT_INVALID");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  if (!isPlainObject(value)) fail("BUILD_INPUT_INVALID");
  return `{${Object.keys(value)
    .sort(compareText)
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
    .join(",")}}`;
}

/** @param {unknown} value */
function isSafeRelativeRef(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    !value.includes("\\") &&
    !value.includes("\0") &&
    !isAbsolute(value) &&
    !/^[A-Za-z]:/.test(value) &&
    value.split("/").every((part) => part.length > 0 && part !== "." && part !== "..")
  );
}

/** @param {string} parent @param {string} candidate */
function isContainedBy(parent, candidate) {
  const rel = relative(parent, candidate);
  return rel.length > 0 && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/** @param {string} path */
async function assertNoSymbolicLinkComponents(path) {
  const parsed = parse(path);
  let current = parsed.root;
  const parts = relative(parsed.root, path).split(sep).filter(Boolean);
  for (const part of parts) {
    current = join(current, part);
    let stats;
    try {
      stats = await lstat(current);
    } catch {
      fail("STAGING_INCOMPLETE");
    }
    if (stats.isSymbolicLink()) fail("STAGING_INCOMPLETE");
  }
}

/**
 * Darwin exposes its ordinary temporary directory through /var, a system
 * symlink. Normalize only that platform-owned prefix; a caller-owned symlink
 * remains a hard reject below.
 * @param {string} raw
 */
async function normalizeTemporaryAlias(raw) {
  const supplied = resolve(raw);
  const tempLexical = resolve(tmpdir());
  let tempReal;
  try {
    tempReal = await realpath(tempLexical);
  } catch {
    fail("STAGING_INCOMPLETE");
  }
  if (supplied === tempLexical || supplied.startsWith(`${tempLexical}${sep}`)) {
    const suffix = relative(tempLexical, supplied);
    return suffix.length === 0 ? tempReal : resolve(tempReal, suffix);
  }
  return supplied;
}

/**
 * Validate an existing harness scratch root. A previously used root may hold
 * only the two directories owned by this Action, so stale arbitrary content
 * cannot be mistaken for staging output.
 * @param {unknown} raw
 * @param {{ requireEmpty: boolean }} options
 */
async function validateExternalScratchRoot(raw, options) {
  if (typeof raw !== "string" || !isAbsolute(raw)) fail("STAGING_INCOMPLETE");
  const candidate = await normalizeTemporaryAlias(raw);
  await assertNoSymbolicLinkComponents(candidate);

  let canonical;
  let stats;
  try {
    canonical = await realpath(candidate);
    stats = await lstat(canonical);
  } catch {
    fail("STAGING_INCOMPLETE");
  }
  if (canonical !== candidate || !stats.isDirectory() || stats.isSymbolicLink()) {
    fail("STAGING_INCOMPLETE");
  }
  if (typeof process.getuid === "function" && stats.uid !== process.getuid()) {
    fail("STAGING_INCOMPLETE");
  }

  let repositoryRoot;
  try {
    repositoryRoot = await realpath(ROOT);
  } catch {
    fail("STAGING_INCOMPLETE");
  }
  if (!isContainedBy(repositoryRoot, canonical) && canonical !== repositoryRoot) {
    // Expected external location.
  } else {
    fail("STAGING_INCOMPLETE");
  }

  let entries;
  try {
    entries = await readdir(canonical, { withFileTypes: true });
  } catch {
    fail("STAGING_INCOMPLETE");
  }
  if (options.requireEmpty && entries.length !== 0) fail("STAGING_INCOMPLETE");
  for (const entry of entries) {
    if (
      (entry.name !== "staging" && entry.name !== "leases") ||
      !entry.isDirectory() ||
      entry.isSymbolicLink()
    ) {
      fail("STAGING_INCOMPLETE");
    }
  }
  return canonical;
}

/**
 * Allocate a new external empty root, or validate an empty root issued by a
 * harness. The returned path is canonical and contains no symlink component.
 * @param {string | undefined} preferredRoot
 */
export async function allocateScratchRoot(preferredRoot) {
  if (preferredRoot !== undefined) {
    return validateExternalScratchRoot(preferredRoot, { requireEmpty: true });
  }
  let temporaryRoot;
  try {
    temporaryRoot = await realpath(resolve(tmpdir()));
    const allocated = await mkdtemp(join(temporaryRoot, "prologue-sdk-rc-"));
    return validateExternalScratchRoot(await realpath(allocated), { requireEmpty: true });
  } catch (error) {
    if (error instanceof BuildError) throw error;
    fail("STAGING_INCOMPLETE");
  }
}

/** @param {string} scratchRoot */
export async function validateScratchRoot(scratchRoot) {
  return validateExternalScratchRoot(scratchRoot, { requireEmpty: false });
}

/** @param {string} value */
function assertSafeBuildId(value) {
  if (typeof value !== "string" || !SAFE_BUILD_ID.test(value) || value === "." || value === "..") {
    fail("BUILD_INPUT_INVALID");
  }
}

/** @param {string} value */
function asBytes(value) {
  if (typeof value === "string") return Buffer.from(value, "utf8");
  if (value instanceof Uint8Array) return Buffer.from(value);
  fail("BUILD_INPUT_INVALID");
}

/** @param {string} path */
function splitUstarPath(path) {
  const encoded = Buffer.from(path, "utf8");
  if (encoded.length <= 100) return { name: path, prefix: "" };
  for (let offset = path.length - 1; offset > 0; offset -= 1) {
    if (path[offset] !== "/") continue;
    const prefix = path.slice(0, offset);
    const name = path.slice(offset + 1);
    if (Buffer.byteLength(prefix, "utf8") <= 155 && Buffer.byteLength(name, "utf8") <= 100) {
      return { name, prefix };
    }
  }
  fail("BUILD_INPUT_INVALID");
}

/** @param {Buffer} header @param {number} offset @param {number} length @param {string} value */
function writeTextField(header, offset, length, value) {
  const bytes = Buffer.from(value, "utf8");
  if (bytes.length > length) fail("BUILD_INPUT_INVALID");
  bytes.copy(header, offset);
}

/** @param {Buffer} header @param {number} offset @param {number} length @param {number} value */
function writeOctalField(header, offset, length, value) {
  if (!Number.isSafeInteger(value) || value < 0) fail("BUILD_INPUT_INVALID");
  const digits = value.toString(8);
  if (digits.length > length - 1) fail("BUILD_INPUT_INVALID");
  header.write(`${digits.padStart(length - 1, "0")}\0`, offset, length, "ascii");
}

/** @param {string} path @param {Buffer} content */
function createUstarHeader(path, content) {
  const header = Buffer.alloc(TAR_BLOCK_SIZE);
  const { name, prefix } = splitUstarPath(path);
  writeTextField(header, 0, 100, name);
  writeOctalField(header, 100, 8, 0o644);
  writeOctalField(header, 108, 8, 0);
  writeOctalField(header, 116, 8, 0);
  writeOctalField(header, 124, 12, content.length);
  writeOctalField(header, 136, 12, 0);
  header.fill(0x20, 148, 156);
  header[156] = 0x30; // regular file
  writeTextField(header, 257, 6, "ustar\0");
  writeTextField(header, 263, 2, "00");
  writeTextField(header, 345, 155, prefix);
  let checksum = 0;
  for (const byte of header) checksum += byte;
  header.write(checksum.toString(8).padStart(6, "0"), 148, 6, "ascii");
  header[154] = 0;
  header[155] = 0x20;
  return header;
}

/**
 * Pack a complete npm-style gzip tarball in a platform-independent order.
 * Input paths must already carry the required `package/` prefix.
 * @param {Record<string, string | Uint8Array> | Map<string, string | Uint8Array>} files
 */
export function packFiles(files) {
  try {
    const pairs = files instanceof Map ? [...files.entries()] : isPlainObject(files) ? Object.entries(files) : null;
    if (!pairs || pairs.length === 0) fail("BUILD_INPUT_INVALID");
    const seen = new Set();
    const entries = pairs.map(([path, value]) => {
      if (!isSafeRelativeRef(path) || seen.has(path)) fail("BUILD_INPUT_INVALID");
      seen.add(path);
      return { path, content: asBytes(value) };
    }).sort((left, right) => compareText(left.path, right.path));

    const chunks = [];
    for (const entry of entries) {
      chunks.push(createUstarHeader(entry.path, entry.content), entry.content);
      const padding = (TAR_BLOCK_SIZE - (entry.content.length % TAR_BLOCK_SIZE)) % TAR_BLOCK_SIZE;
      if (padding > 0) chunks.push(Buffer.alloc(padding));
    }
    chunks.push(Buffer.alloc(TAR_BLOCK_SIZE * 2));
    const gzip = Buffer.from(gzipSync(Buffer.concat(chunks), { level: 9, mtime: 0 }));
    // zlib's OS byte may vary by host; the gzip format reserves 255 for
    // unknown, making the byte stream stable across supported hosts.
    gzip.fill(0, 4, 8);
    gzip[9] = 255;
    return gzip;
  } catch (error) {
    if (error instanceof BuildError) throw error;
    fail("BUILD_INPUT_INVALID");
  }
}

const EXPORT_MANIFEST_PATH = "packages/sdk/test/fixtures/item-01/export-manifest.v2.json";
const SDK_PACKAGE_PATH = "packages/sdk/package.json";
const API_REPORT_PATH = "api-report/@prologue-sdk.api.md";
const SOURCE_ROOT = "packages/sdk/src";
const REQUIRED_SOURCE_INPUTS = [
  ".npmrc",
  "package.json",
  EXPORT_MANIFEST_PATH,
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "rust-toolchain.toml",
  "tsconfig.base.json",
].sort(compareText);
const EXPECTED_SPECIFIERS = [
  "@prologue/sdk",
  "@prologue/sdk/agent",
  "@prologue/sdk/app-data",
  "@prologue/sdk/artifact",
  "@prologue/sdk/character",
  "@prologue/sdk/data-source",
  "@prologue/sdk/delivery",
  "@prologue/sdk/function",
  "@prologue/sdk/hooks",
  "@prologue/sdk/host/tauri",
  "@prologue/sdk/mcp",
  "@prologue/sdk/memory",
  "@prologue/sdk/model",
  "@prologue/sdk/permissions",
  "@prologue/sdk/plugin",
  "@prologue/sdk/session",
  "@prologue/sdk/skill",
  "@prologue/sdk/source",
  "@prologue/sdk/testing",
  "@prologue/sdk/tool",
  "@prologue/sdk/ui-control",
].sort(compareText);
const TOOLCHAIN_KEYS = ["node", "pnpm", "typescript", "rust", "tauriJsApi", "tauriCli", "tauriRustCrate"];

/** @param {unknown} value @param {readonly string[]} keys @param {string} code */
function assertExactKeys(value, keys, code) {
  if (!isPlainObject(value)) fail(code);
  const actual = Object.keys(value).sort(compareText);
  const expected = [...keys].sort(compareText);
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) fail(code);
}

/** @param {unknown} bytes @param {string} code */
function decodeUtf8(bytes, code) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    fail(code);
  }
}

/** @param {string} text @param {string} code */
function parseJson(text, code) {
  try {
    return JSON.parse(text);
  } catch {
    fail(code);
  }
}

/** @param {string} relativeRef @param {string} code */
async function readRepositoryFile(relativeRef, code) {
  if (!isSafeRelativeRef(relativeRef)) fail(code);
  const absolute = resolve(ROOT, relativeRef);
  let repositoryReal;
  let targetReal;
  let stats;
  try {
    repositoryReal = await realpath(ROOT);
    stats = await lstat(absolute);
    targetReal = await realpath(absolute);
  } catch {
    fail(code);
  }
  if (!stats.isFile() || stats.isSymbolicLink() || !isContainedBy(repositoryReal, targetReal)) fail(code);
  try {
    return await readFile(absolute);
  } catch {
    fail(code);
  }
}

/** @param {string} relativeRef @param {string} code */
async function readRepositoryJson(relativeRef, code) {
  return parseJson(decodeUtf8(await readRepositoryFile(relativeRef, code), code), code);
}

/** @param {string} value */
function isDigest(value) {
  return typeof value === "string" && /^sha256:[a-f0-9]{64}$/.test(value);
}

/** @param {string} target */
function isSafePackageTarget(target) {
  if (typeof target !== "string" || !target.startsWith("./dist/")) return false;
  const relativeTarget = target.slice(2);
  return isSafeRelativeRef(relativeTarget) && !relativeTarget.includes("//");
}

/** @param {unknown} value */
function validateExportManifest(value) {
  assertExactKeys(value, ["schemaVersion", "packageName", "exports"], "BUILD_INPUT_INVALID");
  if (value.schemaVersion !== 2 || value.packageName !== "@prologue/sdk" || !Array.isArray(value.exports)) {
    fail("BUILD_INPUT_INVALID");
  }
  if (value.exports.length !== EXPECTED_SPECIFIERS.length) fail("BUILD_INPUT_INVALID");
  const seenSpecifiers = new Set();
  const seenTargets = new Set();
  const normalized = value.exports.map((entry) => {
    assertExactKeys(entry, ["specifier", "importPath", "typesPath", "environments"], "BUILD_INPUT_INVALID");
    if (
      typeof entry.specifier !== "string" ||
      !EXPECTED_SPECIFIERS.includes(entry.specifier) ||
      !isSafePackageTarget(entry.importPath) ||
      !isSafePackageTarget(entry.typesPath) ||
      !entry.importPath.endsWith(".js") ||
      !entry.typesPath.endsWith(".d.ts") ||
      !Array.isArray(entry.environments) ||
      entry.environments.length === 0
    ) {
      fail("BUILD_INPUT_INVALID");
    }
    const environments = [...entry.environments];
    if (
      environments.some((environment) =>
        typeof environment !== "string" || !["node", "browser", "tauri"].includes(environment),
      ) ||
      new Set(environments).size !== environments.length ||
      seenSpecifiers.has(entry.specifier) ||
      seenTargets.has(entry.importPath) ||
      seenTargets.has(entry.typesPath)
    ) {
      fail("BUILD_INPUT_INVALID");
    }
    seenSpecifiers.add(entry.specifier);
    seenTargets.add(entry.importPath);
    seenTargets.add(entry.typesPath);
    return {
      specifier: entry.specifier,
      importPath: entry.importPath,
      typesPath: entry.typesPath,
      environments: environments.sort(compareText),
    };
  }).sort((left, right) => compareText(left.specifier, right.specifier));
  if (normalized.some((entry, index) => entry.specifier !== EXPECTED_SPECIFIERS[index])) fail("BUILD_INPUT_INVALID");
  return normalized;
}

/** @param {string} specifier */
function packageExportKey(specifier) {
  return specifier === "@prologue/sdk" ? "." : `.${specifier.slice("@prologue/sdk".length)}`;
}

/** @param {unknown} value @param {readonly ReturnType<typeof validateExportManifest>} manifestExports */
function validateSdkPackage(value, manifestExports) {
  assertExactKeys(value, ["name", "version", "type", "exports"], "BUILD_INPUT_INVALID");
  if (
    value.name !== "@prologue/sdk" ||
    typeof value.version !== "string" ||
    !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(value.version) ||
    value.type !== "module" ||
    !isPlainObject(value.exports)
  ) {
    fail("BUILD_INPUT_INVALID");
  }
  const expectedKeys = manifestExports.map((entry) => packageExportKey(entry.specifier)).sort(compareText);
  assertExactKeys(value.exports, expectedKeys, "BUILD_INPUT_INVALID");
  for (const entry of manifestExports) {
    const target = value.exports[packageExportKey(entry.specifier)];
    assertExactKeys(target, ["types", "import"], "BUILD_INPUT_INVALID");
    if (target.types !== entry.typesPath || target.import !== entry.importPath) fail("BUILD_INPUT_INVALID");
  }
  return {
    name: value.name,
    version: value.version,
    type: value.type,
    exports: value.exports,
  };
}

/**
 * Produce the actual npm package file set. Each frozen export has both a JS
 * module and a declaration target; capabilities beyond ITEM-01 are empty
 * modules rather than invented runtime behavior.
 */
export async function createPackagePayload() {
  if (resolve(process.cwd()) !== ROOT) fail("BUILD_INPUT_INVALID");
  const manifest = validateExportManifest(await readRepositoryJson(EXPORT_MANIFEST_PATH, "BUILD_INPUT_INVALID"));
  const packageJson = validateSdkPackage(await readRepositoryJson(SDK_PACKAGE_PATH, "BUILD_INPUT_INVALID"), manifest);
  /** @type {Record<string, string>} */
  const files = {
    "package/package.json": `${canonicalJson(packageJson)}\n`,
  };
  for (const entry of manifest) {
    const jsPath = `package/${entry.importPath.slice(2)}`;
    const dtsPath = `package/${entry.typesPath.slice(2)}`;
    if (entry.specifier === "@prologue/sdk") {
      files[jsPath] = `export const PACKAGE_NAME = "@prologue/sdk";\nexport const SDK_VERSION = ${JSON.stringify(packageJson.version)};\n`;
      files[dtsPath] = `export declare const PACKAGE_NAME: "@prologue/sdk";\nexport declare const SDK_VERSION = ${JSON.stringify(packageJson.version)};\n`;
    } else {
      files[jsPath] = "export {};\n";
      files[dtsPath] = "export {};\n";
    }
  }
  return { packageJson, exports: manifest, files };
}

/** @param {string} program @param {string[]} args */
function commandOutput(program, args) {
  try {
    return execFileSync(program, args, {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    fail("BUILD_INPUT_INVALID");
  }
}

/** @param {unknown} toolchain */
function validateActualToolchain(toolchain) {
  assertExactKeys(toolchain, TOOLCHAIN_KEYS, "BUILD_INPUT_INVALID");
  if (Object.values(toolchain).some((value) => typeof value !== "string" || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(value))) {
    fail("BUILD_INPUT_INVALID");
  }
  const toolchainDigest = sha256(canonicalJson(toolchain));
  if (validatedToolchainDigest === toolchainDigest) return;
  if (process.versions.node !== toolchain.node) fail("BUILD_INPUT_INVALID");
  if (commandOutput("corepack", ["pnpm", "--version"]) !== toolchain.pnpm) fail("BUILD_INPUT_INVALID");
  if (!new RegExp(`^Version ${toolchain.typescript.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s|$)`).test(commandOutput(resolve(ROOT, "node_modules/.bin/tsc"), ["--version"]))) {
    fail("BUILD_INPUT_INVALID");
  }
  if (!new RegExp(`^rustc ${toolchain.rust.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s|$)`).test(commandOutput("rustc", ["--version"]))) {
    fail("BUILD_INPUT_INVALID");
  }
  const tauriVersion = commandOutput(resolve(ROOT, "node_modules/.bin/tauri"), ["--version"]);
  if (!new RegExp(`\\b${toolchain.tauriCli.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(tauriVersion)) fail("BUILD_INPUT_INVALID");
  validatedToolchainDigest = toolchainDigest;
}

function loadBuildInputReceipt() {
  buildInputReceiptPromise ??= verifyBuildInput();
  return buildInputReceiptPromise;
}

/** @param {unknown} value */
export async function validateBuildInputReceipt(value) {
  assertExactKeys(value, ["schemaVersion", "status", "sourceRevision", "sourceInputDigests", "toolchain", "toolchainDigest", "buildInputDigest"], "BUILD_INPUT_INVALID");
  if (value.schemaVersion !== 1 || value.status !== "passed" || typeof value.sourceRevision !== "string" || !/^[0-9a-f]{40,64}$/.test(value.sourceRevision) || !Array.isArray(value.sourceInputDigests) || !isDigest(value.toolchainDigest) || !isDigest(value.buildInputDigest)) {
    fail("BUILD_INPUT_INVALID");
  }
  const actualRevision = commandOutput("git", ["rev-parse", "HEAD"]);
  if (actualRevision !== value.sourceRevision) fail("BUILD_INPUT_INVALID");
  if (value.sourceInputDigests.length !== REQUIRED_SOURCE_INPUTS.length) fail("BUILD_INPUT_INVALID");
  const digests = value.sourceInputDigests.map((entry) => {
    assertExactKeys(entry, ["path", "digest"], "BUILD_INPUT_INVALID");
    if (!REQUIRED_SOURCE_INPUTS.includes(entry.path) || !isDigest(entry.digest)) fail("BUILD_INPUT_INVALID");
    return { path: entry.path, digest: entry.digest };
  });
  if (digests.some((entry, index) => entry.path !== REQUIRED_SOURCE_INPUTS[index])) fail("BUILD_INPUT_INVALID");
  await assertSourceInputsUnchanged(digests);
  validateActualToolchain(value.toolchain);
  if (sha256(canonicalJson(value.toolchain)) !== value.toolchainDigest) fail("BUILD_INPUT_INVALID");
  const rootPackage = await readRepositoryJson("package.json", "BUILD_INPUT_INVALID");
  if (!isPlainObject(rootPackage) || typeof rootPackage.version !== "string") fail("BUILD_INPUT_INVALID");
  const receiptBuildInput = {
    schemaVersion: 1,
    packageName: "@prologue/sdk",
    packageVersion: rootPackage.version,
    sourceRevision: value.sourceRevision,
    sourceInputDigests: digests,
    toolchain: value.toolchain,
    toolchainDigest: value.toolchainDigest,
  };
  if (sha256(canonicalJson(receiptBuildInput)) !== value.buildInputDigest) fail("BUILD_INPUT_INVALID");
  return {
    schemaVersion: 1,
    packageName: "@prologue/sdk",
    sourceRevision: value.sourceRevision,
    sourceInputDigests: digests,
    toolchain: value.toolchain,
    toolchainDigest: value.toolchainDigest,
  };
}

/** @param {readonly { path: string, digest: string }[]} digests */
async function assertSourceInputsUnchanged(digests) {
  for (const entry of digests) {
    if (sha256(await readRepositoryFile(entry.path, "BUILD_INPUT_INVALID")) !== entry.digest) {
      fail("BUILD_INPUT_INVALID");
    }
  }
}

/** @param {string} relativeDirectory @param {string} prefix */
async function collectSourceDigests(relativeDirectory = SOURCE_ROOT, prefix = SOURCE_ROOT) {
  const absolute = resolve(ROOT, relativeDirectory);
  let entries;
  try {
    const stats = await lstat(absolute);
    if (!stats.isDirectory() || stats.isSymbolicLink()) fail("PROVENANCE_INCOMPLETE");
    entries = await readdir(absolute, { withFileTypes: true });
  } catch (error) {
    if (error instanceof BuildError) throw error;
    fail("PROVENANCE_INCOMPLETE");
  }
  const files = [];
  for (const entry of [...entries].sort((left, right) => compareText(left.name, right.name))) {
    const relativeRef = `${prefix}/${entry.name}`;
    if (!isSafeRelativeRef(relativeRef) || entry.isSymbolicLink()) fail("PROVENANCE_INCOMPLETE");
    if (entry.isDirectory()) {
      files.push(...await collectSourceDigests(`${relativeDirectory}/${entry.name}`, relativeRef));
    } else if (entry.isFile()) {
      files.push({ path: relativeRef, digest: sha256(await readRepositoryFile(relativeRef, "PROVENANCE_INCOMPLETE")) });
    } else {
      fail("PROVENANCE_INCOMPLETE");
    }
  }
  if (files.length === 0) fail("PROVENANCE_INCOMPLETE");
  return files.sort((left, right) => compareText(left.path, right.path));
}

async function readApiReport() {
  const bytes = await readRepositoryFile(API_REPORT_PATH, "PROVENANCE_INCOMPLETE");
  try {
    const { generateApiReport } = await import("./generate-api-report.mjs");
    const generated = await generateApiReport();
    return {
      apiReportDigest: validateApiReportIdentity(bytes, generated.digest),
      apiReportFileDigest: sha256(bytes),
    };
  } catch (error) {
    if (error instanceof BuildError) throw error;
    fail("PROVENANCE_INCOMPLETE");
  }
}

/**
 * Validate a persisted API report without exposing its content. Keeping this
 * pure lets tests exercise missing/tampered report bytes without mutating the
 * shared repository report.
 * @param {unknown} bytes
 * @param {unknown} generatedDigest
 */
export function validateApiReportIdentity(bytes, generatedDigest) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0 || !isDigest(generatedDigest)) {
    fail("PROVENANCE_INCOMPLETE");
  }
  const text = decodeUtf8(bytes, "PROVENANCE_INCOMPLETE");
  const schemaLines = [...text.matchAll(/^schemaVersion:\s*(\d+)\s*$/gm)];
  const digestLines = [...text.matchAll(/^digest:\s*(sha256:[a-f0-9]{64})\s*$/gm)];
  if (
    schemaLines.length !== 1 ||
    schemaLines[0]?.[1] !== "2" ||
    digestLines.length !== 1 ||
    digestLines[0]?.[1] !== generatedDigest
  ) {
    fail("PROVENANCE_INCOMPLETE");
  }
  return generatedDigest;
}

/** @param {unknown} input */
export function createBuildManifest(input) {
  assertExactKeys(input, ["schemaVersion", "packageName", "packageVersion", "sourceRevision", "sourceInputDigests", "toolchain", "toolchainDigest", "apiReportDigest", "sbomRef", "tarballBytes"], "BUILD_INPUT_INVALID");
  if (
    input.schemaVersion !== 1 ||
    input.packageName !== "@prologue/sdk" ||
    typeof input.packageVersion !== "string" ||
    !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(input.packageVersion) ||
    typeof input.sourceRevision !== "string" ||
    !/^[0-9a-f]{40,64}$/.test(input.sourceRevision) ||
    !Array.isArray(input.sourceInputDigests) ||
    input.sourceInputDigests.length === 0 ||
    !isDigest(input.toolchainDigest) ||
    !isDigest(input.apiReportDigest) ||
    !isDigest(input.sbomRef) ||
    !(input.tarballBytes instanceof Uint8Array) ||
    input.tarballBytes.length === 0
  ) {
    fail("PROVENANCE_INCOMPLETE");
  }
  let previousPath = "";
  const seenPaths = new Set();
  for (const entry of input.sourceInputDigests) {
    assertExactKeys(entry, ["path", "digest"], "BUILD_INPUT_INVALID");
    if (
      !isSafeRelativeRef(entry.path) ||
      !isDigest(entry.digest) ||
      seenPaths.has(entry.path) ||
      (previousPath !== "" && compareText(previousPath, entry.path) >= 0)
    ) {
      fail("BUILD_INPUT_INVALID");
    }
    seenPaths.add(entry.path);
    previousPath = entry.path;
  }
  assertExactKeys(input.toolchain, TOOLCHAIN_KEYS, "BUILD_INPUT_INVALID");
  if (
    Object.values(input.toolchain).some((value) =>
      typeof value !== "string" || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(value),
    ) ||
    sha256(canonicalJson(input.toolchain)) !== input.toolchainDigest
  ) {
    fail("BUILD_INPUT_INVALID");
  }
  return {
    schemaVersion: 1,
    packageName: "@prologue/sdk",
    packageVersion: input.packageVersion,
    sourceRevision: input.sourceRevision,
    toolchainDigest: input.toolchainDigest,
    apiReportDigest: input.apiReportDigest,
    tarballDigest: sha256(input.tarballBytes),
    sbomRef: input.sbomRef,
  };
}

/** @param {string} root @param {"staging" | "leases"} name */
async function ensureManagedDirectory(root, name) {
  const destination = resolve(root, name);
  if (!isContainedBy(root, destination)) fail("STAGING_INCOMPLETE");
  try {
    await mkdir(destination);
  } catch (error) {
    if (!error || typeof error !== "object" || error.code !== "EEXIST") fail("STAGING_INCOMPLETE");
  }
  try {
    const stats = await lstat(destination);
    if (!stats.isDirectory() || stats.isSymbolicLink()) fail("STAGING_INCOMPLETE");
  } catch (error) {
    if (error instanceof BuildError) throw error;
    fail("STAGING_INCOMPLETE");
  }
  return destination;
}

/** @param {string} stagingRoot @param {string} name @param {unknown} value */
async function writeStagingFile(stagingRoot, name, value) {
  const destination = resolve(stagingRoot, name);
  if (!isContainedBy(stagingRoot, destination)) fail("STAGING_INCOMPLETE");
  const bytes = value instanceof Uint8Array ? value : Buffer.from(`${canonicalJson(value)}\n`, "utf8");
  try {
    await writeFile(destination, bytes, { flag: "wx" });
  } catch {
    fail("STAGING_INCOMPLETE");
  }
  return destination;
}

/** @param {string} stagingRoot */
async function markFailed(stagingRoot) {
  try {
    await writeStagingFile(stagingRoot, "FAILED", { schemaVersion: 1, state: "failed" });
  } catch {
    // A crash can race its own failed marker. The already-present INCOMPLETE
    // marker still makes the staging directory non-publishable.
  }
}

/** @param {unknown} options */
function parseBuildOptions(options) {
  if (options === undefined) return {};
  if (!isPlainObject(options)) fail("BUILD_INPUT_INVALID");
  const allowed = new Set(["scratchRoot", "buildId", "crashBefore", "buildInput"]);
  if (Reflect.ownKeys(options).some((key) => typeof key !== "string" || !allowed.has(key))) fail("BUILD_INPUT_INVALID");
  if (options.scratchRoot !== undefined && (typeof options.scratchRoot !== "string" || !isAbsolute(options.scratchRoot))) fail("STAGING_INCOMPLETE");
  if (options.buildId !== undefined) assertSafeBuildId(options.buildId);
  if (options.crashBefore !== undefined && !["pack", "sbom", "manifest", "complete"].includes(options.crashBefore)) fail("BUILD_INPUT_INVALID");
  return options;
}

/**
 * Build one staged RC. The only writes are under a validated external scratch
 * root. A build cannot become verified until its tarball, SBOM and manifest
 * receipts all exist and bind the same immutable input.
 * @param {unknown} rawOptions
 */
export async function buildSdkRc(rawOptions = {}) {
  if (resolve(process.cwd()) !== ROOT) fail("BUILD_INPUT_INVALID");
  const options = parseBuildOptions(rawOptions);
  const payload = await createPackagePayload();
  const verifiedInput = await validateBuildInputReceipt(await loadBuildInputReceipt());
  const buildInput = { ...verifiedInput, packageVersion: payload.packageJson.version };
  if (options.buildInput !== undefined && canonicalJson(options.buildInput) !== canonicalJson(buildInput)) fail("BUILD_INPUT_INVALID");
  const api = await readApiReport();
  const sourceFiles = await collectSourceDigests();
  const sourceFilesDigest = sha256(canonicalJson(sourceFiles));
  const scratchRoot = options.scratchRoot === undefined ? await allocateScratchRoot() : await validateScratchRoot(options.scratchRoot);
  const defaultBuildId = `build-${sha256(canonicalJson({ sourceFilesDigest, apiReportDigest: api.apiReportDigest })).slice(7, 23)}`;
  const buildId = options.buildId ?? defaultBuildId;
  assertSafeBuildId(buildId);
  const stagingParent = await ensureManagedDirectory(scratchRoot, "staging");
  const stagingRoot = resolve(stagingParent, buildId);
  if (!isContainedBy(stagingParent, stagingRoot)) fail("STAGING_INCOMPLETE");
  try {
    await mkdir(stagingRoot);
  } catch {
    fail("STAGING_INCOMPLETE");
  }

  let started = false;
  try {
    await writeStagingFile(stagingRoot, "INCOMPLETE", { schemaVersion: 1, state: "building" });
    started = true;
    if (options.crashBefore === "pack") fail("STAGING_INCOMPLETE");
    const tarballBytes = packFiles(payload.files);
    if (!tarballBytes.equals(packFiles(payload.files))) fail("BUILD_NON_DETERMINISTIC");
    const tarballDigest = sha256(tarballBytes);
    const tarballPath = await writeStagingFile(stagingRoot, `prologue-sdk-${payload.packageJson.version}.tgz`, tarballBytes);

    if (options.crashBefore === "sbom") fail("STAGING_INCOMPLETE");
    const packagedFiles = Object.entries(payload.files)
      .map(([path, content]) => ({ path, digest: sha256(Buffer.from(content, "utf8")) }))
      .sort((left, right) => compareText(left.path, right.path));
    const sbom = {
      schemaVersion: 1,
      packageName: payload.packageJson.name,
      packageVersion: payload.packageJson.version,
      sourceRevision: buildInput.sourceRevision,
      sourceInputDigests: buildInput.sourceInputDigests,
      sourceFiles,
      sourceFilesDigest,
      toolchainDigest: buildInput.toolchainDigest,
      apiReportDigest: api.apiReportDigest,
      apiReportFileDigest: api.apiReportFileDigest,
      tarballDigest,
      files: packagedFiles,
    };
    const sbomBytes = Buffer.from(`${canonicalJson(sbom)}\n`, "utf8");
    const sbomDigest = sha256(sbomBytes);
    const sbomPath = await writeStagingFile(stagingRoot, "sbom.json", sbomBytes);

    if (options.crashBefore === "manifest") fail("STAGING_INCOMPLETE");
    const buildManifest = createBuildManifest({
      ...buildInput,
      apiReportDigest: api.apiReportDigest,
      sbomRef: sbomDigest,
      tarballBytes,
    });
    const buildManifestBytes = Buffer.from(`${canonicalJson(buildManifest)}\n`, "utf8");
    const buildManifestDigest = sha256(buildManifestBytes);
    const buildManifestPath = await writeStagingFile(stagingRoot, "build-manifest.json", buildManifestBytes);

    if (options.crashBefore === "complete") fail("STAGING_INCOMPLETE");
    // Tool inspection and pack must not silently rewrite a frozen bootstrap
    // input (notably pnpm's workspace importer). A drifted build is never
    // allowed to acquire the VERIFIED fence.
    await assertSourceInputsUnchanged(buildInput.sourceInputDigests);
    await writeStagingFile(stagingRoot, "VERIFIED", {
      schemaVersion: 1,
      state: "verified",
      tarballDigest,
      sbomDigest,
      buildManifestDigest,
    });
    await rm(resolve(stagingRoot, "INCOMPLETE"), { force: true });
    return {
      schemaVersion: 1,
      status: "verified",
      buildId,
      stagingRoot,
      tarballPath,
      tarballDigest,
      sbomPath,
      sbomDigest,
      buildManifestPath,
      buildManifest,
      buildManifestDigest,
    };
  } catch (error) {
    if (started) await markFailed(stagingRoot);
    if (error instanceof BuildError) throw error;
    fail("STAGING_INCOMPLETE");
  }
}

async function main() {
  const args = process.argv.slice(2);
  /** @type {Record<string, string>} */
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (!["--scratch", "--build-id", "--crash-before"].includes(argument) || options[argument]) fail("BUILD_INPUT_INVALID");
    const value = args[++index];
    if (!value || value.startsWith("--")) fail("BUILD_INPUT_INVALID");
    options[argument] = value;
  }
  const result = await buildSdkRc({
    scratchRoot: options["--scratch"],
    buildId: options["--build-id"],
    crashBefore: options["--crash-before"],
  });
  // CLI receipts intentionally disclose identities only, not host paths.
  process.stdout.write(`${canonicalJson({
    status: result.status,
    buildId: result.buildId,
    tarballDigest: result.tarballDigest,
    sbomDigest: result.sbomDigest,
    buildManifestDigest: result.buildManifestDigest,
  })}\n`);
}

const isDirect = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof BuildError ? error.code : "STAGING_INCOMPLETE"}\n`);
    process.exitCode = 1;
  });
}
