import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * @typedef {Readonly<{
 *   schemaVersion: 1;
 *   status: "passed";
 *   sourceRevision: string;
 *   sourceInputDigests: readonly Readonly<{path: string; digest: string}>[];
 *   toolchain: Readonly<{
 *     node: string;
 *     pnpm: string;
 *     typescript: string;
 *     rust: string;
 *     tauriJsApi: string;
 *     tauriCli: string;
 *     tauriRustCrate: string;
 *   }>;
 *   toolchainDigest: string;
 *   buildInputDigest: string;
 * }>} BootstrapBuildInputReceipt
 */

/** @typedef {readonly [bigint, bigint, bigint, bigint, bigint, bigint, bigint, bigint, bigint]} FileIdentity */
/** @typedef {Readonly<{rootRealPath: string; rootIdentity: FileIdentity}>} RootContext */
/** @typedef {Readonly<{path: string; bytes: Buffer}>} RepositoryFile */
/** @typedef {Readonly<{path: string; bytes: Buffer; text: string; digest: string}>} AnchoredInput */
/** @typedef {Readonly<{key: string; index: number; inlineEmpty: boolean}>} ImporterEntry */

const ERROR_CODE = "BUILD_INPUT_INVALID";
const SELF_RELATIVE_PATH = "scripts/verify-toolchain-bootstrap.mjs";
const SELF_PATH = fileURLToPath(import.meta.url);
const REPOSITORY_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));

/** @type {Readonly<Record<string, string>>} */
const EXPECTED_SOURCE_INPUT_DIGESTS = Object.freeze({
  ".npmrc": "sha256:4bfde026c9925179bcd92a02766ad15cca05c036583ab9839917ae7ce34d0cd9",
  "package.json": "sha256:f370a52b108dc387379230444e9da3382257d4958c9c493c0eb336fa5e8208da",
  "packages/sdk/test/fixtures/item-01/export-manifest.v2.json": "sha256:2b898d6c7ecb4ce94f5415dec7a55c1fa91f2b4e21d08bd0e7891edb6653298b",
  "pnpm-lock.yaml": "sha256:96d437a13f3705e789e5260ffe6e2bfc2ea619806bcda4d8f46bc8d92fead67b",
  "pnpm-workspace.yaml": "sha256:0dc528462167e1ab41223ac11f1d178198d355de3f7bd3d6434ec45cae25a51b",
  "rust-toolchain.toml": "sha256:2c388180d0d5476ed0d69975b382feaf709bb072d51a342add3030cfb3d1bdb2",
  "tsconfig.base.json": "sha256:b0e98e9f3c7003f77b36ca073408c9483e3b77f86b1376cc26e80e14e05ea97a",
});
const SOURCE_INPUT_PATHS = Object.freeze(Object.keys(EXPECTED_SOURCE_INPUT_DIGESTS));

const EXPECTED_NORMALIZED_SELF_DIGEST /* PROLOGUE_SELF_DIGEST_SENTINEL_V1 */ = "sha256:64e7cf8544fbcdd52ebef469a7736772a6ff774d46d257f6ce6d0a5686ffbb67";

const SELF_SENTINEL_PREFIX = Buffer.from(
  'const EXPECTED_NORMALIZED_SELF_DIGEST /* PROLOGUE_SELF_DIGEST_SENTINEL_V1 */ = "sha256:',
  "ascii",
);
const SELF_SENTINEL_SUFFIX = Buffer.from('";', "ascii");
const ZERO_HEX_BYTES = Buffer.from("0".repeat(64), "ascii");
const LOWER_HEX_BYTE = /^[0-9a-f]$/;

const TOOLCHAIN = Object.freeze({
  node: "24.14.0",
  pnpm: "11.9.0",
  typescript: "5.9.3",
  rust: "1.96.0",
  tauriJsApi: "2.11.1",
  tauriCli: "2.11.4",
  tauriRustCrate: "2.11.5",
});
const ROOT_DEV_DEPENDENCIES = Object.freeze({
  "@tauri-apps/api": "2.11.1",
  "@tauri-apps/cli": "2.11.4",
  "@types/node": "24.13.3",
  typescript: "5.9.3",
  vitest: "4.1.10",
});
const EXPECTED_NPMRC = [
  "engine-strict=true",
  "save-exact=true",
  "shared-workspace-lockfile=true",
  "verify-store-integrity=true",
  "strict-peer-dependencies=true",
  "auto-install-peers=false",
  "registry=https://registry.npmjs.org/",
].join("\n") + "\n";
const EXPECTED_WORKSPACE = [
  "packages:",
  "  - \"packages/*\"",
  "  - \"examples/*\"",
  "  - \"templates/ai-app/*\"",
  "  - \"templates/app-adapter\"",
  "",
  "catalog:",
  "  \"@tauri-apps/api\": \"2.11.1\"",
  "  \"@tauri-apps/cli\": \"2.11.4\"",
  "  \"@types/node\": \"24.13.3\"",
  "  \"typescript\": \"5.9.3\"",
  "  \"vitest\": \"4.1.10\"",
].join("\n") + "\n";
const EXPECTED_RUST_TOOLCHAIN = [
  "[toolchain]",
  "channel = \"1.96.0\"",
  "profile = \"minimal\"",
  "components = [\"rustfmt\", \"clippy\"]",
].join("\n") + "\n";
const SHARED_ENVIRONMENTS = Object.freeze(["node", "browser", "tauri"]);
const EXPECTED_EXPORTS = Object.freeze([
  Object.freeze(["@prologue/sdk", "./dist/index.js", "./dist/index.d.ts"]),
  Object.freeze(["@prologue/sdk/agent", "./dist/agent.js", "./dist/agent.d.ts"]),
  Object.freeze(["@prologue/sdk/app-data", "./dist/app-data.js", "./dist/app-data.d.ts"]),
  Object.freeze(["@prologue/sdk/artifact", "./dist/artifact.js", "./dist/artifact.d.ts"]),
  Object.freeze(["@prologue/sdk/character", "./dist/character.js", "./dist/character.d.ts"]),
  Object.freeze(["@prologue/sdk/data-source", "./dist/data-source.js", "./dist/data-source.d.ts"]),
  Object.freeze(["@prologue/sdk/delivery", "./dist/delivery.js", "./dist/delivery.d.ts"]),
  Object.freeze(["@prologue/sdk/function", "./dist/function.js", "./dist/function.d.ts"]),
  Object.freeze(["@prologue/sdk/hooks", "./dist/hooks.js", "./dist/hooks.d.ts"]),
  Object.freeze(["@prologue/sdk/host/tauri", "./dist/host/tauri.js", "./dist/host/tauri.d.ts"]),
  Object.freeze(["@prologue/sdk/mcp", "./dist/mcp.js", "./dist/mcp.d.ts"]),
  Object.freeze(["@prologue/sdk/memory", "./dist/memory.js", "./dist/memory.d.ts"]),
  Object.freeze(["@prologue/sdk/model", "./dist/model.js", "./dist/model.d.ts"]),
  Object.freeze(["@prologue/sdk/permissions", "./dist/permissions.js", "./dist/permissions.d.ts"]),
  Object.freeze(["@prologue/sdk/plugin", "./dist/plugin.js", "./dist/plugin.d.ts"]),
  Object.freeze(["@prologue/sdk/session", "./dist/session.js", "./dist/session.d.ts"]),
  Object.freeze(["@prologue/sdk/skill", "./dist/skill.js", "./dist/skill.d.ts"]),
  Object.freeze(["@prologue/sdk/source", "./dist/source.js", "./dist/source.d.ts"]),
  Object.freeze(["@prologue/sdk/testing", "./dist/testing.js", "./dist/testing.d.ts"]),
  Object.freeze(["@prologue/sdk/tool", "./dist/tool.js", "./dist/tool.d.ts"]),
  Object.freeze(["@prologue/sdk/ui-control", "./dist/ui-control.js", "./dist/ui-control.d.ts"]),
]);

class BootstrapBuildInputError extends Error {
  constructor() {
    super(ERROR_CODE);
    this.code = ERROR_CODE;
    this.retryable = false;
    Object.defineProperties(this, {
      name: {
        configurable: false,
        enumerable: false,
        value: "BootstrapBuildInputError",
        writable: false,
      },
      stack: {
        configurable: false,
        enumerable: false,
        value: undefined,
        writable: false,
      },
      code: {
        configurable: false,
        enumerable: true,
        value: ERROR_CODE,
        writable: false,
      },
      retryable: {
        configurable: false,
        enumerable: true,
        value: false,
        writable: false,
      },
    });
    Object.freeze(this);
  }
}

/** @returns {never} */
function invalid() {
  throw new BootstrapBuildInputError();
}

/** @param {unknown} error @returns {BootstrapBuildInputError} */
function normalizeError(error) {
  return error instanceof BootstrapBuildInputError ? error : new BootstrapBuildInputError();
}

/** @param {Buffer | string} value @returns {string} */
function sha256(value) {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

/** @param {unknown} value @returns {string} */
function canonicalJson(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || Object.is(value, -0)) {
      return invalid();
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  }
  if (typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) {
    return invalid();
  }
  const objectValue = /** @type {{[key: string]: unknown}} */ (value);
  const keys = Object.keys(objectValue).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(objectValue[key])}`).join(",")}}`;
}

/** @param {unknown} value @returns {value is {[key: string]: unknown}} */
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

/** @param {unknown} value @param {readonly string[]} expectedKeys */
function assertExactKeys(value, expectedKeys) {
  if (!isPlainObject(value)) {
    invalid();
  }
  const actual = Object.keys(value).sort();
  const expected = [...expectedKeys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    invalid();
  }
}

/** @param {unknown} value @param {readonly unknown[]} expected */
function assertExactArray(value, expected) {
  if (!Array.isArray(value) || value.length !== expected.length) {
    invalid();
  }
  for (let index = 0; index < expected.length; index += 1) {
    if (value[index] !== expected[index]) {
      invalid();
    }
  }
}

/** @param {string} text @returns {unknown} */
function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return invalid();
  }
}

/** @param {Buffer} bytes @returns {string} */
function decodeUtf8Lf(bytes) {
  if (
    bytes.length === 0 ||
    bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
  ) {
    return invalid();
  }
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return invalid();
  }
  if (!text.endsWith("\n") || text.includes("\r") || text.includes("\u0000")) {
    return invalid();
  }
  return text;
}

/** @param {number} value @returns {boolean} */
function isLowerHexByte(value) {
  return LOWER_HEX_BYTE.test(String.fromCharCode(value));
}

/** @param {Buffer} sourceBytes @returns {{expected: string; normalizedDigest: string}} */
function normalizeSelfBytes(sourceBytes) {
  decodeUtf8Lf(sourceBytes);
  /** @type {number[]} */
  const matches = [];
  for (let offset = 0; offset <= sourceBytes.length - SELF_SENTINEL_PREFIX.length; offset += 1) {
    if (!sourceBytes.subarray(offset, offset + SELF_SENTINEL_PREFIX.length).equals(SELF_SENTINEL_PREFIX)) {
      continue;
    }
    const hexStart = offset + SELF_SENTINEL_PREFIX.length;
    const hexEnd = hexStart + 64;
    const suffixEnd = hexEnd + SELF_SENTINEL_SUFFIX.length;
    if (suffixEnd > sourceBytes.length) {
      continue;
    }
    let validHex = true;
    for (let index = hexStart; index < hexEnd; index += 1) {
      const byte = sourceBytes[index];
      if (byte === undefined || !isLowerHexByte(byte)) {
        validHex = false;
        break;
      }
    }
    if (
      validHex &&
      sourceBytes.subarray(hexEnd, suffixEnd).equals(SELF_SENTINEL_SUFFIX)
    ) {
      matches.push(hexStart);
    }
  }
  if (matches.length !== 1) {
    return invalid();
  }
  const hexStart = matches[0];
  if (hexStart === undefined) {
    return invalid();
  }
  const expected = `sha256:${sourceBytes.subarray(hexStart, hexStart + 64).toString("ascii")}`;
  if (expected === `sha256:${"0".repeat(64)}` || expected !== EXPECTED_NORMALIZED_SELF_DIGEST) {
    return invalid();
  }
  const normalized = Buffer.from(sourceBytes);
  ZERO_HEX_BYTES.copy(normalized, hexStart);
  const normalizedDigest = sha256(normalized);
  if (normalizedDigest !== expected) {
    return invalid();
  }
  return { expected, normalizedDigest };
}

/** @param {import("node:fs").BigIntStats} stat @returns {FileIdentity} */
function fileIdentity(stat) {
  return Object.freeze([
    stat.dev,
    stat.ino,
    stat.mode,
    stat.nlink,
    stat.uid,
    stat.gid,
    stat.size,
    stat.mtimeNs,
    stat.ctimeNs,
  ]);
}

/** @param {FileIdentity} left @param {FileIdentity} right @returns {boolean} */
function sameFileIdentity(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

/** @param {import("node:fs").BigIntStats} stat */
function validateRootStat(stat) {
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    return invalid();
  }
}

/** @returns {Promise<RootContext>} */
async function establishCanonicalRoot() {
  if (SELF_PATH !== resolve(REPOSITORY_ROOT, SELF_RELATIVE_PATH)) {
    return invalid();
  }
  const rootStat = await lstat(REPOSITORY_ROOT, { bigint: true });
  validateRootStat(rootStat);
  const rootIdentity = fileIdentity(rootStat);
  const rootRealPath = await realpath(REPOSITORY_ROOT);
  const cwdRealPath = await realpath(process.cwd());
  if (cwdRealPath !== rootRealPath) {
    return invalid();
  }
  return Object.freeze({ rootRealPath, rootIdentity });
}

/** @param {string} repositoryPath @returns {readonly string[]} */
function validateRepositoryPath(repositoryPath) {
  if (
    repositoryPath !== SELF_RELATIVE_PATH &&
    !Object.prototype.hasOwnProperty.call(EXPECTED_SOURCE_INPUT_DIGESTS, repositoryPath)
  ) {
    return invalid();
  }
  if (
    repositoryPath.length === 0 ||
    isAbsolute(repositoryPath) ||
    repositoryPath.includes("\\") ||
    repositoryPath.includes("\u0000")
  ) {
    return invalid();
  }
  const segments = repositoryPath.split("/");
  if (segments.some((segment) => segment.length === 0 || segment === "." || segment === "..")) {
    return invalid();
  }
  return Object.freeze(segments);
}

/**
 * @param {RootContext} context
 * @param {string} repositoryPath
 * @returns {Promise<Readonly<{absolutePath: string; canonicalPath: string; identities: readonly FileIdentity[]}>>}
 */
async function inspectRepositoryPath(context, repositoryPath) {
  const segments = validateRepositoryPath(repositoryPath);
  /** @type {FileIdentity[]} */
  const identities = [];
  let absolutePath = REPOSITORY_ROOT;

  const rootStat = await lstat(absolutePath, { bigint: true });
  validateRootStat(rootStat);
  const observedRootIdentity = fileIdentity(rootStat);
  if (!sameFileIdentity(observedRootIdentity, context.rootIdentity)) {
    return invalid();
  }
  identities.push(observedRootIdentity);

  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    if (segment === undefined) {
      return invalid();
    }
    absolutePath = resolve(absolutePath, segment);
    const stat = await lstat(absolutePath, { bigint: true });
    const isLeaf = index === segments.length - 1;
    if (stat.isSymbolicLink() || (isLeaf ? !stat.isFile() : !stat.isDirectory())) {
      return invalid();
    }
    identities.push(fileIdentity(stat));
  }

  const canonicalPath = await realpath(absolutePath);
  const expectedCanonicalPath = resolve(context.rootRealPath, ...segments);
  const canonicalRelativePath = relative(context.rootRealPath, canonicalPath);
  if (
    canonicalPath !== expectedCanonicalPath ||
    canonicalRelativePath.length === 0 ||
    canonicalRelativePath === ".." ||
    canonicalRelativePath.startsWith("../") ||
    canonicalRelativePath.startsWith("..\\") ||
    isAbsolute(canonicalRelativePath)
  ) {
    return invalid();
  }
  return Object.freeze({
    absolutePath,
    canonicalPath,
    identities: Object.freeze(identities),
  });
}

/**
 * @param {RootContext} context
 * @param {string} repositoryPath
 * @returns {Promise<RepositoryFile>}
 */
async function readRepositoryFile(context, repositoryPath) {
  const before = await inspectRepositoryPath(context, repositoryPath);
  const bytes = await readFile(before.absolutePath);
  const after = await inspectRepositoryPath(context, repositoryPath);
  if (
    before.canonicalPath !== after.canonicalPath ||
    before.identities.length !== after.identities.length ||
    before.identities.some((identity, index) => {
      const afterIdentity = after.identities[index];
      return afterIdentity === undefined || !sameFileIdentity(identity, afterIdentity);
    })
  ) {
    return invalid();
  }
  return Object.freeze({ path: repositoryPath, bytes });
}

/** @param {RootContext} context */
async function assertCanonicalRootStable(context) {
  const rootStat = await lstat(REPOSITORY_ROOT, { bigint: true });
  validateRootStat(rootStat);
  if (!sameFileIdentity(fileIdentity(rootStat), context.rootIdentity)) {
    return invalid();
  }
  if (await realpath(REPOSITORY_ROOT) !== context.rootRealPath) {
    return invalid();
  }
}

/** @param {RootContext} context @returns {Promise<Buffer>} */
async function verifySelfAnchor(context) {
  const source = await readRepositoryFile(context, SELF_RELATIVE_PATH);
  normalizeSelfBytes(source.bytes);
  return source.bytes;
}

/** @param {RootContext} context @param {string} sourcePath @returns {Promise<AnchoredInput>} */
async function readAnchoredInput(context, sourcePath) {
  const expectedDigest = EXPECTED_SOURCE_INPUT_DIGESTS[sourcePath];
  if (typeof expectedDigest !== "string") {
    return invalid();
  }
  const source = await readRepositoryFile(context, sourcePath);
  const digest = sha256(source.bytes);
  if (digest !== expectedDigest) {
    return invalid();
  }
  const text = decodeUtf8Lf(source.bytes);
  return Object.freeze({ path: sourcePath, bytes: source.bytes, text, digest });
}

/** @param {string} text @returns {{version: string}} */
function validatePackageJson(text) {
  const value = parseJson(text);
  assertExactKeys(value, ["name", "version", "private", "packageManager", "engines", "scripts", "devDependencies"]);
  if (!isPlainObject(value)) {
    return invalid();
  }
  if (
    value.name !== "prologue" ||
    value.version !== "0.0.0-rc.1" ||
    value.private !== true ||
    value.packageManager !== "pnpm@11.9.0"
  ) {
    return invalid();
  }
  assertExactKeys(value.engines, ["node", "pnpm"]);
  if (!isPlainObject(value.engines) || value.engines.node !== TOOLCHAIN.node || value.engines.pnpm !== TOOLCHAIN.pnpm) {
    return invalid();
  }
  assertExactKeys(value.scripts, ["verify:bootstrap"]);
  if (!isPlainObject(value.scripts) || value.scripts["verify:bootstrap"] !== "node scripts/verify-toolchain-bootstrap.mjs --verify-only") {
    return invalid();
  }
  assertExactKeys(value.devDependencies, Object.keys(ROOT_DEV_DEPENDENCIES));
  if (!isPlainObject(value.devDependencies)) {
    return invalid();
  }
  for (const [name, version] of Object.entries(ROOT_DEV_DEPENDENCIES)) {
    if (value.devDependencies[name] !== version) {
      return invalid();
    }
  }
  return { version: value.version };
}

/** @param {string} text */
function validateTsconfig(text) {
  const value = parseJson(text);
  assertExactKeys(value, ["compilerOptions"]);
  if (!isPlainObject(value) || !isPlainObject(value.compilerOptions)) {
    return invalid();
  }
  const expected = Object.freeze({
    target: "ES2024",
    module: "NodeNext",
    moduleResolution: "NodeNext",
    strict: true,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: true,
    useUnknownInCatchVariables: true,
    verbatimModuleSyntax: true,
    isolatedModules: true,
    declaration: true,
    declarationMap: true,
    sourceMap: true,
    noEmitOnError: true,
    forceConsistentCasingInFileNames: true,
    resolveJsonModule: true,
    skipLibCheck: false,
  });
  assertExactKeys(value.compilerOptions, ["lib", ...Object.keys(expected)]);
  assertExactArray(value.compilerOptions.lib, ["ES2024"]);
  for (const [key, expectedValue] of Object.entries(expected)) {
    if (value.compilerOptions[key] !== expectedValue) {
      return invalid();
    }
  }
}

/** @param {string} value @returns {string} */
function normalizeYamlScalar(value) {
  const trimmed = value.trim();
  const quoted = /^(?:"([^"]*)"|'([^']*)')$/.exec(trimmed);
  return quoted ? quoted[1] ?? quoted[2] ?? invalid() : trimmed;
}

/** @param {string} value @returns {boolean} */
function isSafeImporterKey(value) {
  if (value === ".") {
    return true;
  }
  if (
    value.length === 0 ||
    value.includes("\\") ||
    value.includes("\u0000") ||
    isAbsolute(value) ||
    /^[A-Za-z]:/.test(value)
  ) {
    return false;
  }
  return value.split("/").every((part) => part.length > 0 && part !== "." && part !== "..");
}

/** @param {readonly string[]} lines @param {number} index @returns {string} */
function lineAt(lines, index) {
  const value = lines[index];
  return value === undefined ? invalid() : value;
}

/** @param {string} line @param {number} index @returns {ImporterEntry} */
function parseImporterHeader(line, index) {
  const match = /^  ([^\s:]+):(?: \{\})?$/.exec(line);
  const key = match?.[1];
  if (!key || !isSafeImporterKey(key)) {
    return invalid();
  }
  return { key, index, inlineEmpty: line.endsWith(" {}") };
}

/** @param {readonly string[]} lines @returns {{entries: readonly ImporterEntry[]; importersEnd: number}} */
function parseImporterLayout(lines) {
  const headerIndexes = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (lineAt(lines, index) === "importers:") {
      headerIndexes.push(index);
    }
  }
  if (headerIndexes.length !== 1) {
    return invalid();
  }
  const start = headerIndexes[0];
  if (start === undefined) {
    return invalid();
  }
  /** @type {ImporterEntry[]} */
  const entries = [];
  const seen = new Set();
  /** @type {ImporterEntry | undefined} */
  let active;
  let importersEnd = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lineAt(lines, index);
    if (line === "") {
      continue;
    }
    if (/^[^\s]/.test(line)) {
      if (!/^[^\s][^:]*:$/.test(line)) {
        return invalid();
      }
      importersEnd = index;
      break;
    }
    if (/^ [^\s]/.test(line) || /^ {3}[^\s]/.test(line) || line.startsWith("\t")) {
      return invalid();
    }
    if (/^  [^\s]/.test(line)) {
      const entry = parseImporterHeader(line, index);
      if (seen.has(entry.key)) {
        return invalid();
      }
      seen.add(entry.key);
      entries.push(entry);
      active = entry;
      continue;
    }
    if (line.startsWith("    ")) {
      if (!active || active.inlineEmpty) {
        return invalid();
      }
      continue;
    }
    return invalid();
  }
  return { entries, importersEnd };
}

/** @param {readonly string[]} lines @param {string} header @returns {ReadonlySet<string>} */
function readSectionEntryKeys(lines, header) {
  const starts = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (lineAt(lines, index) === header) {
      starts.push(index);
    }
  }
  if (starts.length !== 1) {
    return invalid();
  }
  const start = starts[0];
  if (start === undefined) {
    return invalid();
  }
  const keys = new Set();
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lineAt(lines, index);
    if (line === "") {
      continue;
    }
    if (/^[^\s]/.test(line)) {
      break;
    }
    if (/^ [^\s]/.test(line) || /^ {3}[^\s]/.test(line) || line.startsWith("\t")) {
      return invalid();
    }
    const match = /^  (?:(['"])(.*?)\1|([^\s:][^:]*)):(?: \{\})?$/.exec(line);
    if (!match) {
      continue;
    }
    const key = match[2] ?? match[3];
    if (!key || keys.has(key)) {
      return invalid();
    }
    keys.add(key);
  }
  return keys;
}

/**
 * @param {readonly string[]} lines
 * @param {ImporterEntry} importer
 * @param {number} importerEnd
 * @param {"dependencies" | "devDependencies"} dependencyKind
 * @returns {Map<string, Map<string, string>>}
 */
function readImporterDependencies(lines, importer, importerEnd, dependencyKind) {
  if (importer.inlineEmpty || lineAt(lines, importer.index + 1) !== `    ${dependencyKind}:`) {
    return invalid();
  }
  /** @type {Map<string, Map<string, string>>} */
  const dependencies = new Map();
  let index = importer.index + 2;
  while (index < importerEnd) {
    const line = lineAt(lines, index);
    if (line === "") {
      index += 1;
      continue;
    }
    const keyMatch = /^      (?:(['"])(.*?)\1|([^\s:][^:]*)):$/.exec(line);
    const name = keyMatch?.[2] ?? keyMatch?.[3];
    if (!name || dependencies.has(name)) {
      return invalid();
    }
    index += 1;
    const fields = new Map();
    while (index < importerEnd && !/^      (?:(['"])(.*?)\1|([^\s:][^:]*)):$/.test(lineAt(lines, index))) {
      const fieldLine = lineAt(lines, index);
      if (fieldLine === "") {
        index += 1;
        continue;
      }
      const fieldMatch = /^        (specifier|version): (.+)$/.exec(fieldLine);
      const fieldName = fieldMatch?.[1];
      const fieldValue = fieldMatch?.[2];
      if (!fieldName || fieldValue === undefined || fields.has(fieldName)) {
        return invalid();
      }
      fields.set(fieldName, normalizeYamlScalar(fieldValue));
      index += 1;
    }
    if (fields.size !== 2) {
      return invalid();
    }
    dependencies.set(name, fields);
  }
  return dependencies;
}

/** @param {string} text */
function validateLockfile(text) {
  const lines = text.split("\n");
  if (
    lineAt(lines, 0) !== "lockfileVersion: '9.0'" ||
    lineAt(lines, 1) !== "" ||
    lineAt(lines, 2) !== "settings:" ||
    lineAt(lines, 3) !== "  autoInstallPeers: true" ||
    lineAt(lines, 4) !== "  excludeLinksFromLockfile: false" ||
    lines.filter((line) => line === "settings:").length !== 1
  ) {
    return invalid();
  }

  const { entries, importersEnd } = parseImporterLayout(lines);
  if (
    entries.length !== 2 ||
    entries[0]?.key !== "." ||
    entries[0].inlineEmpty ||
    entries[1]?.key !== "packages/sdk" ||
    entries[1].inlineEmpty
  ) {
    return invalid();
  }
  const root = entries[0];
  const sdk = entries[1];
  if (!root || !sdk || sdk.index >= importersEnd) {
    return invalid();
  }
  const dependencies = readImporterDependencies(lines, root, sdk.index, "devDependencies");
  const sdkDependencies = readImporterDependencies(lines, sdk, importersEnd, "dependencies");

  const expectedNames = Object.keys(ROOT_DEV_DEPENDENCIES).sort();
  const actualNames = [...dependencies.keys()].sort();
  if (actualNames.length !== expectedNames.length || actualNames.some((name, nameIndex) => name !== expectedNames[nameIndex])) {
    return invalid();
  }
  for (const [name, version] of Object.entries(ROOT_DEV_DEPENDENCIES)) {
    const fields = dependencies.get(name);
    const lockedVersion = fields?.get("version");
    if (
      fields?.get("specifier") !== version ||
      lockedVersion === undefined ||
      lockedVersion !== version && !lockedVersion.startsWith(`${version}(`)
    ) {
      return invalid();
    }
  }
  const sdkNames = [...sdkDependencies.keys()];
  const sdkTauriApi = sdkDependencies.get("@tauri-apps/api");
  if (
    sdkNames.length !== 1 ||
    sdkNames[0] !== "@tauri-apps/api" ||
    sdkTauriApi?.get("specifier") !== TOOLCHAIN.tauriJsApi ||
    sdkTauriApi.get("version") !== TOOLCHAIN.tauriJsApi
  ) {
    return invalid();
  }

  const packageKeys = readSectionEntryKeys(lines, "packages:");
  const snapshotKeys = readSectionEntryKeys(lines, "snapshots:");
  for (const [name, version] of Object.entries(ROOT_DEV_DEPENDENCIES)) {
    const fields = dependencies.get(name);
    const lockedVersion = fields?.get("version");
    if (!lockedVersion || !packageKeys.has(`${name}@${version}`) || !snapshotKeys.has(`${name}@${lockedVersion}`)) {
      return invalid();
    }
  }
}

/** @param {string} text */
function validateExportManifest(text) {
  const value = parseJson(text);
  assertExactKeys(value, ["schemaVersion", "packageName", "exports"]);
  if (!isPlainObject(value) || value.schemaVersion !== 2 || value.packageName !== "@prologue/sdk" || !Array.isArray(value.exports)) {
    return invalid();
  }
  if (value.exports.length !== EXPECTED_EXPORTS.length) {
    return invalid();
  }
  for (let index = 0; index < EXPECTED_EXPORTS.length; index += 1) {
    const expected = EXPECTED_EXPORTS[index];
    const entry = value.exports[index];
    if (!expected) {
      return invalid();
    }
    assertExactKeys(entry, ["specifier", "importPath", "typesPath", "environments"]);
    if (!isPlainObject(entry)) {
      return invalid();
    }
    if (entry.specifier !== expected[0] || entry.importPath !== expected[1] || entry.typesPath !== expected[2]) {
      return invalid();
    }
    assertExactArray(entry.environments, entry.specifier === "@prologue/sdk/host/tauri" ? ["tauri"] : SHARED_ENVIRONMENTS);
  }
}

/** @param {string} text */
function validateNpmrc(text) {
  if (text !== EXPECTED_NPMRC) {
    return invalid();
  }
}

/** @param {string} text */
function validateWorkspace(text) {
  if (text !== EXPECTED_WORKSPACE) {
    return invalid();
  }
}

/** @param {string} text */
function validateRustToolchain(text) {
  if (text !== EXPECTED_RUST_TOOLCHAIN) {
    return invalid();
  }
}

/** @param {Map<string, AnchoredInput>} inputs */
function validateSemantics(inputs) {
  const npmrc = inputs.get(".npmrc");
  const packageInput = inputs.get("package.json");
  const manifest = inputs.get("packages/sdk/test/fixtures/item-01/export-manifest.v2.json");
  const lock = inputs.get("pnpm-lock.yaml");
  const workspace = inputs.get("pnpm-workspace.yaml");
  const rust = inputs.get("rust-toolchain.toml");
  const tsconfig = inputs.get("tsconfig.base.json");
  if (!npmrc || !packageInput || !manifest || !lock || !workspace || !rust || !tsconfig) {
    return invalid();
  }
  const rootPackage = validatePackageJson(packageInput.text);
  validateWorkspace(workspace.text);
  validateLockfile(lock.text);
  validateNpmrc(npmrc.text);
  validateTsconfig(tsconfig.text);
  validateRustToolchain(rust.text);
  validateExportManifest(manifest.text);
  return rootPackage;
}

/** @returns {Promise<string>} */
function readGitRevision() {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile("git", ["rev-parse", "HEAD"], {
      cwd: REPOSITORY_ROOT,
      encoding: "utf8",
      maxBuffer: 4096,
      timeout: 2_000,
      killSignal: "SIGTERM",
      windowsHide: true,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    }, (error, stdout, stderr) => {
      if (
        error ||
        typeof stdout !== "string" ||
        typeof stderr !== "string" ||
        stderr !== "" ||
        !/^[0-9a-f]{40,64}\n$/.test(stdout)
      ) {
        rejectPromise(error ?? new Error(ERROR_CODE));
        return;
      }
      resolvePromise(stdout.slice(0, -1));
    });
  });
}

/**
 * @param {{packageVersion: string; sourceRevision: string; sourceInputDigests: readonly Readonly<{path: string; digest: string}>[]}} input
 */
function createBuildInput(input) {
  const toolchain = { ...TOOLCHAIN };
  return {
    schemaVersion: 1,
    packageName: "@prologue/sdk",
    packageVersion: input.packageVersion,
    sourceRevision: input.sourceRevision,
    sourceInputDigests: input.sourceInputDigests.map((entry) => ({ path: entry.path, digest: entry.digest })),
    toolchain,
    toolchainDigest: sha256(Buffer.from(canonicalJson(toolchain), "utf8")),
  };
}

/** @returns {Promise<BootstrapBuildInputReceipt>} */
async function verifyBuildInputImplementation() {
  const rootContext = await establishCanonicalRoot();
  const firstSelfBytes = await verifySelfAnchor(rootContext);
  /** @type {AnchoredInput[]} */
  const inputs = [];
  for (const sourcePath of SOURCE_INPUT_PATHS) {
    inputs.push(await readAnchoredInput(rootContext, sourcePath));
  }
  const inputsByPath = new Map(inputs.map((input) => [input.path, input]));
  const rootPackage = validateSemantics(inputsByPath);

  if (process.versions.node !== TOOLCHAIN.node) {
    return invalid();
  }
  const sourceRevision = await readGitRevision();
  const sourceInputDigests = inputs.map((input) => ({ path: input.path, digest: input.digest }));
  const firstBuildInput = createBuildInput({
    packageVersion: rootPackage.version,
    sourceRevision,
    sourceInputDigests,
  });
  const secondBuildInput = createBuildInput({
    packageVersion: rootPackage.version,
    sourceRevision,
    sourceInputDigests,
  });
  const firstBuildInputBytes = Buffer.from(canonicalJson(firstBuildInput), "utf8");
  const secondBuildInputBytes = Buffer.from(canonicalJson(secondBuildInput), "utf8");
  if (!firstBuildInputBytes.equals(secondBuildInputBytes)) {
    return invalid();
  }

  await assertCanonicalRootStable(rootContext);
  const secondSelfBytes = await verifySelfAnchor(rootContext);
  if (!firstSelfBytes.equals(secondSelfBytes)) {
    return invalid();
  }
  for (const firstInput of inputs) {
    const secondInput = await readAnchoredInput(rootContext, firstInput.path);
    if (!firstInput.bytes.equals(secondInput.bytes) || firstInput.digest !== secondInput.digest) {
      return invalid();
    }
  }
  if (await readGitRevision() !== sourceRevision) {
    return invalid();
  }

  return Object.freeze({
    schemaVersion: 1,
    status: "passed",
    sourceRevision,
    sourceInputDigests: Object.freeze(sourceInputDigests.map((entry) => Object.freeze({ ...entry }))),
    toolchain: Object.freeze({ ...firstBuildInput.toolchain }),
    toolchainDigest: firstBuildInput.toolchainDigest,
    buildInputDigest: sha256(firstBuildInputBytes),
  });
}

/** @returns {Promise<BootstrapBuildInputReceipt>} */
export async function verifyBuildInput() {
  try {
    return await verifyBuildInputImplementation();
  } catch (error) {
    throw normalizeError(error);
  }
}

/** @param {readonly string[]} args @returns {{json: boolean}} */
function parseCliArguments(args) {
  if (
    args.length === 1 && args[0] === "--verify-only"
  ) {
    return { json: false };
  }
  if (
    args.length === 2 && args[0] === "--verify-only" && args[1] === "--json"
  ) {
    return { json: true };
  }
  return invalid();
}

/** @param {readonly string[]} args */
async function runCli(args) {
  const cli = parseCliArguments(args);
  const receipt = await verifyBuildInput();
  process.stdout.write(cli.json ? `${canonicalJson(receipt)}\n` : "BUILD_INPUT_VALID\n");
}

if (import.meta.main) {
  runCli(process.argv.slice(2)).catch(() => {
    process.stderr.write("BUILD_INPUT_INVALID\n");
    process.exitCode = 1;
  });
}
