#!/usr/bin/env node
// @ts-check

/**
 * ITEM-01 RC builder. The package, planner, API report and integrity scanner
 * remain their own owners; this module only binds their current outputs into
 * an external, non-publishable staging candidate.
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  realpath,
  rm,
  unlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  parse,
  relative,
  resolve,
  sep,
} from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { createEntrypointPlan, emitEntrypoints } from "./generate-entrypoints.mjs";
import { buildCurrentApiSurface, parseApiSurfaceReport } from "./generate-api-report.mjs";
import { inspectPackage } from "./check-package-integrity.mjs";

/** @typedef {ReturnType<typeof createEntrypointPlan>} EntrypointPlan */
/** @typedef {EntrypointPlan["entries"][number]} EntrypointPlanEntry */
/** @typedef {Awaited<ReturnType<typeof buildCurrentApiSurface>>} ApiSurfaceReport */
/** @typedef {typeof import("typescript")} TypeScriptModule */
/** @typedef {import("typescript").CompilerOptions} CompilerOptions */
/** @typedef {import("typescript").CompilerHost} CompilerHost */
/** @typedef {readonly import("typescript").Diagnostic[]} TypeScriptDiagnostics */
/** @typedef {Awaited<ReturnType<typeof inspectPackage>>} PackageIntegrityReport */
/** @typedef {Awaited<ReturnType<typeof createCurrentCandidateUnchecked>>} CurrentCandidate */
/**
 * @typedef {{
 *   path: string;
 *   kind: "file" | "directory";
 *   dev: bigint;
 *   ino: bigint;
 *   mode: bigint;
 *   nlink: bigint;
 *   uid: bigint;
 *   gid: bigint;
 *   size: bigint;
 *   mtimeNs: bigint;
 *   ctimeNs: bigint;
 * }} ObservableIdentity
 */
/** @typedef {{path: string; bytes: Buffer; digest: string}} AnchorBytes */
/** @typedef {AnchorBytes & {identity: ObservableIdentity; components: readonly ObservableIdentity[]}} CapturedFile */

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const PACKAGE_NAME = "@prologue/sdk";
const PACKAGE_VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u;
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/u;
const SAFE_BUILD_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;
const MAX_ANCHOR_BYTES = 8 * 1024 * 1024;
const MAX_SDK_SOURCE_BYTES = 64 * 1024 * 1024;
const MAX_GIT_TREE_BYTES = 8 * 1024 * 1024;
const MAX_ENTRYPOINT_PLAN_BYTES = 1_048_576;
const MAX_API_SURFACE_REPORT_BYTES = 16_777_216;
const MAX_CANDIDATE_LOCATOR_BYTES = 16_384;
const TAR_BLOCK_BYTES = 512;
const BUILD_CODES = new Set([
  "BUILD_INPUT_INVALID",
  "PROVENANCE_INCOMPLETE",
  "BUILD_NON_DETERMINISTIC",
  "STAGING_INCOMPLETE",
]);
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
const ANCHOR_PATHS = Object.freeze([
  ".npmrc",
  "package.json",
  "packages/sdk/package.json",
  "packages/sdk/src/agent-p0.ts",
  "packages/sdk/src/app-data-p0.ts",
  "packages/sdk/src/function-p0.ts",
  "packages/sdk/src/host-tauri-value.ts",
  "packages/sdk/src/model-p0.ts",
  "packages/sdk/src/package-info.ts",
  "packages/sdk/src/permissions-p0.ts",
  "packages/sdk/src/session-p0.ts",
  "packages/sdk/src/testing-p0.ts",
  "packages/sdk/src/tool-p0.ts",
  "packages/sdk/test/fixtures/item-01/export-manifest.v2.json",
  "packages/sdk/test/fixtures/item-01/package-integrity-policy.v1.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "rust-toolchain.toml",
  "tsconfig.base.json",
  "docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md",
].slice().sort(compareText));
const PUBLIC_BUILD_INPUT_PATHS = Object.freeze([
  ".npmrc",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "rust-toolchain.toml",
  "tsconfig.base.json",
  "packages/sdk/test/fixtures/item-01/export-manifest.v2.json",
].slice().sort(compareText));
const CRASH_POINTS = Object.freeze([
  "after-incomplete",
  "after-compile",
  "after-tarball",
  "after-integrity",
  "after-sbom",
  "after-manifest",
  "after-entrypoint-plan",
  "after-api-surface-report",
  "after-recipe",
  "after-candidate-locator",
]);
const ARTIFACT_MUTATIONS = Object.freeze([
  "missing-identity",
  "schema-1",
  "plan-missing",
  "plan-extra",
  "plan-old-schema",
  "report-mixed-semantic",
  "report-byte-ref",
  "locator-missing",
  "locator-extra",
  "locator-old-schema",
  "locator-byte-ref",
]);
const POLICY_PATH = "packages/sdk/test/fixtures/item-01/package-integrity-policy.v1.json";
const VENDOR_PATH = "docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md";
const FIXTURE_PATH = "packages/sdk/test/fixtures/item-01/clean-consumer-v1.bundle.json";
const EXPORT_MANIFEST_PATH = "packages/sdk/test/fixtures/item-01/export-manifest.v2.json";
const SDK_PACKAGE_PATH = "packages/sdk/package.json";
const SDK_SOURCE_ROOT_PATH = "packages/sdk/src";
const PRIVATE_RUNTIME_ROOT_PATH = "packages/sdk/src/composition/m2-runtime.ts";
const HOST_TAURI_ADAPTER_PATH = "packages/sdk/src/host/tauri/adapter.ts";
const PRIVATE_RUNTIME_SOURCE_COUNT = 557;
const PACKAGE_FILE_COUNT = 620;
const SDK_SOURCE_TREE_INPUT_PATH = "build-input/sdk-src-head-tree.v1";
const TYPESCRIPT_INPUT_PREFIX = `toolchain/typescript/${TOOLCHAIN.typescript}/lib/`;
const TAURI_INPUT_PREFIX = `toolchain/tauri-api/${TOOLCHAIN.tauriJsApi}/`;
const PACKAGE_INFO_PATH = "packages/sdk/src/package-info.ts";
const FUNCTION_P0_PATH = "packages/sdk/src/function-p0.ts";
const FUNCTION_SPECIFIER = "@prologue/sdk/function";
const MODEL_P0_PATH = "packages/sdk/src/model-p0.ts";
const MODEL_SPECIFIER = "@prologue/sdk/model";
const SESSION_P0_PATH = "packages/sdk/src/session-p0.ts";
const SESSION_SPECIFIER = "@prologue/sdk/session";
const APP_DATA_P0_PATH = "packages/sdk/src/app-data-p0.ts";
const APP_DATA_SPECIFIER = "@prologue/sdk/app-data";
const AGENT_P0_PATH = "packages/sdk/src/agent-p0.ts";
const AGENT_SPECIFIER = "@prologue/sdk/agent";
const TOOL_P0_PATH = "packages/sdk/src/tool-p0.ts";
const TOOL_SPECIFIER = "@prologue/sdk/tool";
const PERMISSIONS_P0_PATH = "packages/sdk/src/permissions-p0.ts";
const PERMISSIONS_SPECIFIER = "@prologue/sdk/permissions";
const TESTING_P0_PATH = "packages/sdk/src/testing-p0.ts";
const TESTING_SPECIFIER = "@prologue/sdk/testing";
const HOST_TAURI_VALUE_PATH = "packages/sdk/src/host-tauri-value.ts";
const HOST_TAURI_SPECIFIER = "@prologue/sdk/host/tauri";

/** @type {WeakMap<Error, string>} */
const ISSUED_ERRORS = new WeakMap();

export class BuildError extends Error {
  /** @param {unknown} candidate */
  constructor(candidate) {
    const code = typeof candidate === "string" && BUILD_CODES.has(candidate)
      ? candidate
      : "BUILD_INPUT_INVALID";
    super(code);
    Object.defineProperty(this, "name", { configurable: true, enumerable: false, value: "BuildError" });
    Object.defineProperty(this, "stack", { configurable: true, enumerable: false, value: `BuildError: ${code}` });
    Object.defineProperty(this, "code", { configurable: true, enumerable: true, value: code });
    Object.defineProperty(this, "retryable", { configurable: true, enumerable: true, value: false });
  }
}

/** @param {string} code @returns {never} */
function fail(code) {
  const error = new BuildError(code);
  ISSUED_ERRORS.set(error, code);
  throw error;
}

/** @param {unknown} error @param {string} fallback */
function issuedCode(error, fallback) {
  try {
    if (error && (typeof error === "object" || typeof error === "function")) {
      return ISSUED_ERRORS.get(/** @type {Error} */ (error)) ?? fallback;
    }
  } catch {
    // A hostile input must not select an error wire code.
  }
  return fallback;
}

/** @param {string | Uint8Array} value */
export function sha256(value) {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

/** @param {string} left @param {string} right */
function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isPlainObject(value) {
  try {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  } catch {
    return false;
  }
}

/** @param {unknown} value @returns {string} */
export function canonicalJson(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value) || Object.is(value, -0)) fail("BUILD_INPUT_INVALID");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  if (!isPlainObject(value)) fail("BUILD_INPUT_INVALID");
  const keys = Object.keys(value).sort(compareText);
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

/** @param {string} tag @param {unknown} value */
function taggedDigest(tag, value) {
  return sha256(`${tag}\0${canonicalJson(value)}`);
}

/** @param {unknown} value */
function isDigest(value) {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

/** @param {unknown} value */
function isSafeRelativeRef(value) {
  return typeof value === "string" && value.length > 0 && !value.includes("\\") && !value.includes("\0") &&
    !isAbsolute(value) && !/^[A-Za-z]:/u.test(value) &&
    value.split("/").every((part) => part.length > 0 && part !== "." && part !== "..");
}

/** @param {string} parent @param {string} child */
function isSameOrContainedBy(parent, child) {
  const relation = relative(parent, child);
  return relation === "" || (relation !== ".." && !relation.startsWith(`..${sep}`) && !isAbsolute(relation));
}

/** @param {string} parent @param {string} child */
function isStrictlyContainedBy(parent, child) {
  return child !== parent && isSameOrContainedBy(parent, child);
}

/**
 * @param {unknown} value
 * @param {readonly string[]} expected
 * @param {string} code
 * @returns {asserts value is Record<string, unknown>}
 */
function assertExactKeys(value, expected, code) {
  if (!isPlainObject(value)) fail(code);
  const actual = Object.keys(value).sort(compareText);
  const sorted = [...expected].sort(compareText);
  if (actual.length !== sorted.length || actual.some((key, index) => key !== sorted[index])) fail(code);
}

/** @param {unknown} value @param {readonly string[]} required @param {readonly string[]} optional @param {string} code */
function readClosedInput(value, required, optional, code) {
  if (!isPlainObject(value)) fail(code);
  /** @type {(string | symbol)[]} */
  let keys;
  try {
    keys = Reflect.ownKeys(value);
  } catch {
    fail(code);
  }
  const allowed = new Set([...required, ...optional]);
  if (keys.some((key) => typeof key !== "string" || !allowed.has(key)) || required.some((key) => !keys.includes(key))) {
    fail(code);
  }
  /** @type {Record<string, unknown>} */
  const copy = Object.create(null);
  for (const key of keys) {
    if (typeof key !== "string") fail(code);
    let descriptor;
    try {
      descriptor = Object.getOwnPropertyDescriptor(value, key);
    } catch {
      fail(code);
    }
    if (!descriptor || descriptor.enumerable !== true || !("value" in descriptor)) fail(code);
    copy[key] = descriptor.value;
  }
  return copy;
}

/** @param {Uint8Array} bytes @param {string} code */
function decodeUtf8(bytes, code) {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (text.includes("\0") || text.includes("\r") || text.startsWith("\uFEFF")) fail(code);
    return text;
  } catch (error) {
    if (issuedCode(error, "") === code) throw error;
    fail(code);
  }
}

/** @param {string} text @param {string} code @returns {unknown} */
function parseJson(text, code) {
  try {
    return JSON.parse(text);
  } catch {
    fail(code);
  }
}

/** @param {import("node:fs").BigIntStats} left @param {import("node:fs").BigIntStats} right */
function sameIdentity(left, right) {
  return left.dev === right.dev && left.ino === right.ino && left.mode === right.mode && left.nlink === right.nlink &&
    left.uid === right.uid && left.gid === right.gid && left.size === right.size &&
    left.mtimeNs === right.mtimeNs && left.ctimeNs === right.ctimeNs;
}

/** @param {ObservableIdentity} left @param {ObservableIdentity} right */
function sameObservableIdentity(left, right) {
  return left.path === right.path && left.kind === right.kind && left.dev === right.dev && left.ino === right.ino &&
    left.mode === right.mode && left.nlink === right.nlink && left.uid === right.uid && left.gid === right.gid &&
    left.size === right.size && left.mtimeNs === right.mtimeNs && left.ctimeNs === right.ctimeNs;
}

/** @param {ObservableIdentity} identity @param {import("node:fs").BigIntStats} stats */
function sameOpenedIdentity(identity, stats) {
  return identity.kind === "file" && stats.isFile() && !stats.isSymbolicLink() && identity.dev === stats.dev &&
    identity.ino === stats.ino && identity.mode === stats.mode && identity.nlink === stats.nlink &&
    identity.uid === stats.uid && identity.gid === stats.gid && identity.size === stats.size &&
    identity.mtimeNs === stats.mtimeNs && identity.ctimeNs === stats.ctimeNs;
}

/** @param {readonly ObservableIdentity[]} left @param {readonly ObservableIdentity[]} right */
function sameComponentSnapshot(left, right) {
  return left.length === right.length && left.every((entry, index) => {
    const counterpart = right[index];
    return counterpart !== undefined && sameObservableIdentity(entry, counterpart);
  });
}

/** @param {readonly ObservableIdentity[]} left @param {readonly ObservableIdentity[]} right */
function samePersistentComponentIdentity(left, right) {
  return left.length === right.length && left.every((entry, index) => {
    const counterpart = right[index];
    if (counterpart === undefined || entry.path !== counterpart.path || entry.kind !== counterpart.kind ||
      entry.dev !== counterpart.dev || entry.ino !== counterpart.ino || entry.mode !== counterpart.mode ||
      entry.uid !== counterpart.uid || entry.gid !== counterpart.gid) return false;
    return entry.kind === "directory" || sameObservableIdentity(entry, counterpart);
  });
}

/** @param {string} root @param {string} absolute @param {string} code @returns {Promise<readonly ObservableIdentity[]>} */
async function captureComponentSnapshot(root, absolute, code) {
  if (!isSameOrContainedBy(root, absolute)) fail(code);
  let current = root;
  /** @type {ObservableIdentity[]} */
  const snapshot = [];
  const parts = relative(root, absolute).split(sep).filter(Boolean);
  for (let index = -1; index < parts.length; index += 1) {
    if (index >= 0) {
      const part = parts[index];
      if (part === undefined) fail(code);
      current = join(current, part);
    }
    let stats;
    try {
      stats = await lstat(current, { bigint: true });
    } catch {
      fail(code);
    }
    if (stats.isSymbolicLink() || (index < parts.length - 1 && !stats.isDirectory())) fail(code);
    const kind = stats.isFile() ? "file" : stats.isDirectory() ? "directory" : undefined;
    if (kind === undefined) fail(code);
    snapshot.push({
      path: current,
      kind,
      dev: stats.dev,
      ino: stats.ino,
      mode: stats.mode,
      nlink: stats.nlink,
      uid: stats.uid,
      gid: stats.gid,
      size: stats.size,
      mtimeNs: stats.mtimeNs,
      ctimeNs: stats.ctimeNs,
    });
  }
  return snapshot;
}

/** @param {string} root @param {string} absolute @param {string} code */
async function assertNoSymlinkComponents(root, absolute, code) {
  await captureComponentSnapshot(root, absolute, code);
}

/** @param {string} path @param {ObservableIdentity} expected @param {string} code @returns {Promise<Buffer>} */
async function readBoundFile(path, expected, code) {
  let handle;
  try {
    handle = await open(path, "r");
    const openedBefore = await handle.stat({ bigint: true });
    if (!sameOpenedIdentity(expected, openedBefore)) fail(code);
    const bytes = Buffer.from(await handle.readFile());
    const openedAfter = await handle.stat({ bigint: true });
    if (!sameIdentity(openedBefore, openedAfter) || !sameOpenedIdentity(expected, openedAfter) ||
      BigInt(bytes.length) !== openedBefore.size) fail(code);
    await handle.close();
    handle = undefined;
    return bytes;
  } catch (error) {
    if (issuedCode(error, "") === code) throw error;
    fail(code);
  } finally {
    if (handle) {
      try {
        await handle.close();
      } catch {
        // The bound read has already failed closed.
      }
    }
  }
  fail(code);
}

/** @param {string} code */
async function repositoryContext(code) {
  let rootReal;
  let cwdReal;
  let stats;
  try {
    stats = await lstat(ROOT, { bigint: true });
    rootReal = await realpath(ROOT);
    cwdReal = await realpath(process.cwd());
  } catch {
    fail(code);
  }
  if (!stats.isDirectory() || stats.isSymbolicLink() || rootReal !== ROOT || cwdReal !== rootReal) fail(code);
  return rootReal;
}

/** @param {string} root @param {string} relativeRef @param {string} code */
async function captureRepositoryFile(root, relativeRef, code) {
  if (!isSafeRelativeRef(relativeRef)) fail(code);
  const absolute = resolve(root, ...relativeRef.split("/"));
  if (!isStrictlyContainedBy(root, absolute)) fail(code);
  const beforeComponents = await captureComponentSnapshot(root, absolute, code);
  const before = beforeComponents.at(-1);
  if (!before || before.kind !== "file" || before.size > BigInt(MAX_ANCHOR_BYTES)) fail(code);
  let targetReal;
  try {
    targetReal = await realpath(absolute);
  } catch {
    fail(code);
  }
  if (targetReal !== absolute) fail(code);
  const bytes = await readBoundFile(absolute, before, code);
  const afterComponents = await captureComponentSnapshot(root, absolute, code);
  const after = afterComponents.at(-1);
  if (!after || after.kind !== "file") fail(code);
  let afterReal;
  try {
    afterReal = await realpath(absolute);
  } catch {
    fail(code);
  }
  if (!sameObservableIdentity(before, after) || !sameComponentSnapshot(beforeComponents, afterComponents) || afterReal !== targetReal) {
    fail(code);
  }
  return { path: relativeRef, bytes, digest: sha256(bytes), identity: after, components: afterComponents };
}

/** @param {string} code */
async function captureAnchors(code) {
  const root = await repositoryContext(code);
  /** @type {Map<string, CapturedFile>} */
  const anchors = new Map();
  for (const path of ANCHOR_PATHS) {
    anchors.set(path, await captureRepositoryFile(root, path, code));
  }
  return { root, anchors };
}

/** @param {ReadonlyMap<string, AnchorBytes>} anchors @param {string} path @param {string} code */
function anchorText(anchors, path, code) {
  const entry = anchors.get(path);
  if (!entry) fail(code);
  return decodeUtf8(entry.bytes, code);
}

/** @param {ReadonlyMap<string, AnchorBytes>} anchors @param {string} path @param {string} code */
function anchorJson(anchors, path, code) {
  return parseJson(anchorText(anchors, path, code), code);
}

/** @param {unknown} value */
function validateExportManifest(value) {
  assertExactKeys(value, ["schemaVersion", "packageName", "exports"], "BUILD_INPUT_INVALID");
  if (value.schemaVersion !== 2 || value.packageName !== PACKAGE_NAME || !Array.isArray(value.exports) || value.exports.length !== 21) {
    fail("BUILD_INPUT_INVALID");
  }
  /** @type {Array<{specifier: string; importPath: string; typesPath: string; environments: string[]}>} */
  const entries = [];
  let previous = "";
  for (const row of value.exports) {
    assertExactKeys(row, ["specifier", "importPath", "typesPath", "environments"], "BUILD_INPUT_INVALID");
    if (typeof row.specifier !== "string" || typeof row.importPath !== "string" || typeof row.typesPath !== "string" ||
      !row.importPath.startsWith("./dist/") || !row.typesPath.startsWith("./dist/") ||
      !row.importPath.endsWith(".js") || !row.typesPath.endsWith(".d.ts") || !Array.isArray(row.environments) ||
      (previous !== "" && compareText(previous, row.specifier) >= 0)) {
      fail("BUILD_INPUT_INVALID");
    }
    const expectedEnvironments = row.specifier === "@prologue/sdk/host/tauri"
      ? ["tauri"]
      : ["node", "browser", "tauri"];
    if (row.environments.length !== expectedEnvironments.length || row.environments.some((entry, index) => entry !== expectedEnvironments[index])) {
      fail("BUILD_INPUT_INVALID");
    }
    entries.push({ specifier: row.specifier, importPath: row.importPath, typesPath: row.typesPath, environments: [...row.environments] });
    previous = row.specifier;
  }
  if (entries[0]?.specifier !== PACKAGE_NAME || new Set(entries.map((entry) => entry.specifier)).size !== 21) fail("BUILD_INPUT_INVALID");
  return entries;
}

/** @param {string} specifier */
function exportKey(specifier) {
  return specifier === PACKAGE_NAME ? "." : `.${specifier.slice(PACKAGE_NAME.length)}`;
}

/** @param {unknown} value @param {readonly {specifier: string; importPath: string; typesPath: string}[]} manifestEntries */
export function validateSdkPackage(value, manifestEntries) {
  try {
    assertExactKeys(value, ["name", "version", "type", "types", "exports", "peerDependencies", "peerDependenciesMeta"], "BUILD_INPUT_INVALID");
    if (value.name !== PACKAGE_NAME || typeof value.version !== "string" || !PACKAGE_VERSION_PATTERN.test(value.version) ||
      value.type !== "module" || value.types !== "./dist/index.d.ts" || !isPlainObject(value.exports)) {
      fail("BUILD_INPUT_INVALID");
    }
    const keys = manifestEntries.map((entry) => exportKey(entry.specifier));
    assertExactKeys(value.exports, keys, "BUILD_INPUT_INVALID");
    for (const entry of manifestEntries) {
      const target = value.exports[exportKey(entry.specifier)];
      assertExactKeys(target, ["types", "import"], "BUILD_INPUT_INVALID");
      if (target.types !== entry.typesPath || target.import !== entry.importPath) fail("BUILD_INPUT_INVALID");
    }
    assertExactKeys(value.peerDependencies, ["@tauri-apps/api"], "BUILD_INPUT_INVALID");
    assertExactKeys(value.peerDependenciesMeta, ["@tauri-apps/api"], "BUILD_INPUT_INVALID");
    assertExactKeys(value.peerDependenciesMeta["@tauri-apps/api"], ["optional"], "BUILD_INPUT_INVALID");
    if (value.peerDependencies["@tauri-apps/api"] !== "2.11.1" || value.peerDependenciesMeta["@tauri-apps/api"].optional !== true) {
      fail("BUILD_INPUT_INVALID");
    }
    return {
      name: value.name,
      version: value.version,
      type: value.type,
      types: value.types,
      exports: value.exports,
      peerDependencies: value.peerDependencies,
      peerDependenciesMeta: value.peerDependenciesMeta,
    };
  } catch (error) {
    throw new BuildError(issuedCode(error, "BUILD_INPUT_INVALID"));
  }
}

/** @param {unknown} value */
function validateRootPackage(value) {
  assertExactKeys(value, ["name", "version", "private", "packageManager", "engines", "scripts", "devDependencies"], "BUILD_INPUT_INVALID");
  if (value.name !== "prologue" || value.version !== "0.0.0-rc.1" || value.private !== true || value.packageManager !== "pnpm@11.9.0") {
    fail("BUILD_INPUT_INVALID");
  }
  assertExactKeys(value.engines, ["node", "pnpm"], "BUILD_INPUT_INVALID");
  assertExactKeys(value.scripts, ["verify:bootstrap"], "BUILD_INPUT_INVALID");
  assertExactKeys(value.devDependencies, Object.keys(ROOT_DEV_DEPENDENCIES), "BUILD_INPUT_INVALID");
  if (value.engines.node !== TOOLCHAIN.node || value.engines.pnpm !== TOOLCHAIN.pnpm || value.scripts["verify:bootstrap"] !== "node scripts/verify-toolchain-bootstrap.mjs --verify-only") {
    fail("BUILD_INPUT_INVALID");
  }
  for (const [name, version] of Object.entries(ROOT_DEV_DEPENDENCIES)) {
    if (value.devDependencies[name] !== version) fail("BUILD_INPUT_INVALID");
  }
}

/** @param {string} text */
function validateWorkspace(text) {
  const expected = [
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
    "",
  ].join("\n");
  if (text !== expected) fail("BUILD_INPUT_INVALID");
}

/** @param {string} text */
function validateNpmrc(text) {
  const expected = [
    "engine-strict=true",
    "save-exact=true",
    "shared-workspace-lockfile=true",
    "verify-store-integrity=true",
    "strict-peer-dependencies=true",
    "auto-install-peers=false",
    "registry=https://registry.npmjs.org/",
    "",
  ].join("\n");
  if (text !== expected) fail("BUILD_INPUT_INVALID");
}

/** @param {unknown} value */
function validateTsconfig(value) {
  assertExactKeys(value, ["compilerOptions"], "BUILD_INPUT_INVALID");
  const expected = {
    target: "ES2024",
    lib: ["ES2024"],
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
  };
  assertExactKeys(value.compilerOptions, Object.keys(expected), "BUILD_INPUT_INVALID");
  if (canonicalJson(value.compilerOptions) !== canonicalJson(expected)) fail("BUILD_INPUT_INVALID");
}

/** @param {string} text */
function validateRustToolchain(text) {
  if (text !== "[toolchain]\nchannel = \"1.96.0\"\nprofile = \"minimal\"\ncomponents = [\"rustfmt\", \"clippy\"]\n") {
    fail("BUILD_INPUT_INVALID");
  }
}

/** @param {string} text */
function validateLockfile(text) {
  if (!text.startsWith("lockfileVersion: '9.0'\n") || text.includes("\0")) fail("BUILD_INPUT_INVALID");
  const importersStart = text.indexOf("importers:\n");
  const packagesStart = text.indexOf("\npackages:\n", importersStart + 1);
  if (importersStart < 0 || packagesStart < 0) fail("BUILD_INPUT_INVALID");
  const importers = text.slice(importersStart + "importers:\n".length, packagesStart);
  if (/^\s+specifier:\s*(?:workspace:|link:|file:|git(?:\+|:)|https?:|ssh:)/mu.test(importers)) fail("BUILD_INPUT_INVALID");
  const root = importers.match(/^\n  \.:\n([\s\S]*?)(?=^\n  [^\s]|(?![\s\S]))/mu);
  const sdk = importers.match(/^\n  packages\/sdk:\n([\s\S]*?)(?=^\n  [^\s]|(?![\s\S]))/mu);
  if (!root || !sdk) fail("BUILD_INPUT_INVALID");
  const rootBody = root[1];
  const sdkBody = sdk[1];
  if (rootBody === undefined || sdkBody === undefined) fail("BUILD_INPUT_INVALID");
  /** @type {Map<string, {specifier: string; version: string}>} */
  const rootEntries = new Map();
  for (const match of rootBody.matchAll(/^      ('(?:[^']+)'|[A-Za-z0-9@._/-]+):\n        specifier: ([^\n]+)\n        version: ([^\n]+)$/gmu)) {
    const rawName = match[1];
    const specifier = match[2];
    const version = match[3];
    if (rawName === undefined || specifier === undefined || version === undefined) fail("BUILD_INPUT_INVALID");
    const name = rawName.startsWith("'") ? rawName.slice(1, -1) : rawName;
    if (rootEntries.has(name)) fail("BUILD_INPUT_INVALID");
    rootEntries.set(name, { specifier, version });
  }
  if (rootEntries.size !== Object.keys(ROOT_DEV_DEPENDENCIES).length) fail("BUILD_INPUT_INVALID");
  for (const [name, expected] of Object.entries(ROOT_DEV_DEPENDENCIES)) {
    const entry = rootEntries.get(name);
    if (!entry || entry.specifier !== expected ||
      !(entry.version === expected || (name === "vitest" && isPinnedPeerResolution(entry.version, expected)))) {
      fail("BUILD_INPUT_INVALID");
    }
  }
  const sdkEntries = new Map();
  for (const match of sdkBody.matchAll(/^      ('(?:[^']+)'|[A-Za-z0-9@._/-]+):\n        specifier: ([^\n]+)\n        version: ([^\n]+)$/gmu)) {
    const rawName = match[1];
    const specifier = match[2];
    const version = match[3];
    if (rawName === undefined || specifier === undefined || version === undefined) fail("BUILD_INPUT_INVALID");
    const name = rawName.startsWith("'") ? rawName.slice(1, -1) : rawName;
    if (sdkEntries.has(name)) fail("BUILD_INPUT_INVALID");
    sdkEntries.set(name, { specifier, version });
  }
  const tauri = sdkEntries.get("@tauri-apps/api");
  if (sdkEntries.size !== 1 || !tauri || tauri.specifier !== "2.11.1" || tauri.version !== "2.11.1") fail("BUILD_INPUT_INVALID");
}

/** @param {string} actual @param {string} expected */
function isPinnedPeerResolution(actual, expected) {
  if (!actual.startsWith(`${expected}(`) || !/^[A-Za-z0-9@._/()\-]+$/u.test(actual)) return false;
  let depth = 0;
  for (const character of actual.slice(expected.length)) {
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (depth < 0) return false;
  }
  return depth === 0;
}

/** @param {Map<string, {path: string; bytes: Buffer; digest: string}>} anchors */
function validateBootstrapSemantics(anchors) {
  validateNpmrc(anchorText(anchors, ".npmrc", "BUILD_INPUT_INVALID"));
  validateRootPackage(anchorJson(anchors, "package.json", "BUILD_INPUT_INVALID"));
  validateWorkspace(anchorText(anchors, "pnpm-workspace.yaml", "BUILD_INPUT_INVALID"));
  validateLockfile(anchorText(anchors, "pnpm-lock.yaml", "BUILD_INPUT_INVALID"));
  validateTsconfig(anchorJson(anchors, "tsconfig.base.json", "BUILD_INPUT_INVALID"));
  validateRustToolchain(anchorText(anchors, "rust-toolchain.toml", "BUILD_INPUT_INVALID"));
  if (process.versions.node !== TOOLCHAIN.node) fail("BUILD_INPUT_INVALID");
}

/** @param {string} root */
function readGitRevision(root) {
  try {
    const output = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 2_000,
      maxBuffer: 4_096,
    });
    if (!/^[0-9a-f]{40,64}\n$/u.test(output)) fail("BUILD_INPUT_INVALID");
    return output.slice(0, -1);
  } catch (error) {
    if (issuedCode(error, "") === "BUILD_INPUT_INVALID") throw error;
    fail("BUILD_INPUT_INVALID");
  }
}

/**
 * @typedef {{mode: "100644"; type: "blob"; oid: string; path: string}} SdkSourceTreeRow
 */

/** @param {Uint8Array} bytes @returns {readonly SdkSourceTreeRow[]} */
export function parseSdkSourceTree(bytes) {
  try {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0 || bytes.byteLength > MAX_GIT_TREE_BYTES) {
      fail("BUILD_INPUT_INVALID");
    }
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (!text.endsWith("\0") || text.includes("\r")) fail("BUILD_INPUT_INVALID");
    const records = text.split("\0");
    if (records.pop() !== "") fail("BUILD_INPUT_INVALID");
    /** @type {SdkSourceTreeRow[]} */
    const rows = [];
    let previous = "";
    for (const record of records) {
      const match = /^(100644) (blob) ([0-9a-f]{40}|[0-9a-f]{64})\t(packages\/sdk\/src\/[^\0\r\n\t]+\.ts)$/u.exec(record);
      if (!match) fail("BUILD_INPUT_INVALID");
      const mode = match[1];
      const type = match[2];
      const oid = match[3];
      const path = match[4];
      if (mode !== "100644" || type !== "blob" || !oid || !path || !isSafeRelativeRef(path) ||
        !path.startsWith(`${SDK_SOURCE_ROOT_PATH}/`) || path <= previous) {
        fail("BUILD_INPUT_INVALID");
      }
      rows.push({ mode, type, oid, path });
      previous = path;
    }
    if (rows.length === 0) fail("BUILD_INPUT_INVALID");
    return Object.freeze(rows.map((row) => Object.freeze({ ...row })));
  } catch (error) {
    if (issuedCode(error, "") === "BUILD_INPUT_INVALID") throw error;
    fail("BUILD_INPUT_INVALID");
  }
}

/** @param {string} root @param {string} sourceRevision @returns {readonly SdkSourceTreeRow[]} */
function readSdkSourceTree(root, sourceRevision) {
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(sourceRevision)) fail("BUILD_INPUT_INVALID");
  try {
    const output = execFileSync("git", [
      "ls-tree", "-r", "-z", "--full-tree", sourceRevision, "--", SDK_SOURCE_ROOT_PATH,
    ], {
      cwd: root,
      encoding: "buffer",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 2_000,
      maxBuffer: MAX_GIT_TREE_BYTES,
    });
    return parseSdkSourceTree(output);
  } catch (error) {
    if (issuedCode(error, "") === "BUILD_INPUT_INVALID") throw error;
    fail("BUILD_INPUT_INVALID");
  }
}

/** @param {readonly SdkSourceTreeRow[]} left @param {readonly SdkSourceTreeRow[]} right */
function sameSdkSourceTree(left, right) {
  return left.length === right.length && left.every((row, index) => {
    const counterpart = right[index];
    return counterpart !== undefined && row.mode === counterpart.mode && row.type === counterpart.type &&
      row.oid === counterpart.oid && row.path === counterpart.path;
  });
}

/** @param {readonly string[]} left @param {readonly string[]} right */
function sameStringSet(left, right) {
  return left.length === right.length && left.every((path, index) => path === right[index]);
}

/** @param {string} root @returns {Promise<readonly string[]>} */
async function walkSdkSourceSet(root) {
  const sourceRoot = resolve(root, ...SDK_SOURCE_ROOT_PATH.split("/"));
  if (!isStrictlyContainedBy(root, sourceRoot)) fail("PROVENANCE_INCOMPLETE");
  /** @type {string[]} */
  const paths = [];
  /** @param {string} directory */
  const walk = async (directory) => {
    let entries;
    try {
      const before = await lstat(directory, { bigint: true });
      const canonical = await realpath(directory);
      if (!before.isDirectory() || before.isSymbolicLink() || canonical !== directory) fail("PROVENANCE_INCOMPLETE");
      entries = await readdir(directory, { withFileTypes: true });
      const after = await lstat(directory, { bigint: true });
      if (!sameIdentity(before, after)) fail("PROVENANCE_INCOMPLETE");
    } catch (error) {
      if (issuedCode(error, "") === "PROVENANCE_INCOMPLETE") throw error;
      fail("PROVENANCE_INCOMPLETE");
    }
    entries.sort((left, right) => compareText(left.name, right.name));
    for (const entry of entries) {
      if (entry.isSymbolicLink() || (!entry.isDirectory() && !entry.isFile())) fail("PROVENANCE_INCOMPLETE");
      const absolute = join(directory, entry.name);
      if (!isStrictlyContainedBy(sourceRoot, absolute)) fail("PROVENANCE_INCOMPLETE");
      if (entry.isDirectory()) {
        await walk(absolute);
        continue;
      }
      const relativePath = relative(root, absolute).replaceAll("\\", "/");
      if (!isSafeRelativeRef(relativePath) || !relativePath.startsWith(`${SDK_SOURCE_ROOT_PATH}/`) ||
        !relativePath.endsWith(".ts")) {
        fail("PROVENANCE_INCOMPLETE");
      }
      paths.push(relativePath);
    }
  };
  await walk(sourceRoot);
  paths.sort(compareText);
  if (paths.length === 0 || new Set(paths).size !== paths.length) fail("PROVENANCE_INCOMPLETE");
  return Object.freeze(paths);
}

/** @param {string} root @param {readonly string[]} paths */
async function captureSdkSources(root, paths) {
  /** @type {Map<string, CapturedFile>} */
  const captures = new Map();
  let total = 0;
  for (const path of paths) {
    const capture = await captureRepositoryFile(root, path, "PROVENANCE_INCOMPLETE");
    total += capture.bytes.length;
    if (total > MAX_SDK_SOURCE_BYTES) fail("PROVENANCE_INCOMPLETE");
    captures.set(path, capture);
  }
  return captures;
}

/** @param {string} root @param {CapturedFile} previous @param {string} code */
async function verifyCapturedFile(root, previous, code) {
  const next = await captureRepositoryFile(root, previous.path, code);
  if (previous.digest !== next.digest || !previous.bytes.equals(next.bytes) ||
    !sameObservableIdentity(previous.identity, next.identity) ||
    !sameComponentSnapshot(previous.components, next.components)) {
    fail(code);
  }
}

/**
 * @param {Map<string, CapturedFile>} anchors
 * @param {string} packageVersion
 * @param {string} sourceRevision
 * @param {{
 *   sourceTree: readonly SdkSourceTreeRow[];
 *   sources: Map<string, CapturedFile>;
 *   typeScriptLibraries: Map<string, CapturedFile>;
 *   tauriInputs: Map<string, CapturedFile>;
 * }} privateInputs
 */
function createBuildInput(anchors, packageVersion, sourceRevision, privateInputs) {
  /** @type {{path: string; digest: string}[]} */
  const rows = [];
  for (const path of PUBLIC_BUILD_INPUT_PATHS) {
    const entry = anchors.get(path);
    if (!entry) fail("PROVENANCE_INCOMPLETE");
    rows.push({ path, digest: entry.digest });
  }
  const sdkPackage = anchors.get(SDK_PACKAGE_PATH);
  if (!sdkPackage) fail("PROVENANCE_INCOMPLETE");
  rows.push({ path: SDK_PACKAGE_PATH, digest: sdkPackage.digest });
  rows.push({ path: SDK_SOURCE_TREE_INPUT_PATH, digest: sha256(canonicalJson(privateInputs.sourceTree)) });
  for (const capture of privateInputs.sources.values()) {
    rows.push({ path: capture.path, digest: capture.digest });
  }
  for (const capture of privateInputs.typeScriptLibraries.values()) {
    rows.push({ path: `${TYPESCRIPT_INPUT_PREFIX}${capture.path}`, digest: capture.digest });
  }
  for (const capture of privateInputs.tauriInputs.values()) {
    rows.push({ path: `${TAURI_INPUT_PREFIX}${capture.path}`, digest: capture.digest });
  }
  const sourceInputDigests = rows.sort((left, right) => compareText(left.path, right.path));
  if (sourceInputDigests.length === 0 || new Set(sourceInputDigests.map((row) => row.path)).size !== sourceInputDigests.length ||
    sourceInputDigests.some((row, index) => index > 0 && compareText(sourceInputDigests[index - 1].path, row.path) >= 0)) {
    fail("PROVENANCE_INCOMPLETE");
  }
  const toolchain = { ...TOOLCHAIN };
  const toolchainDigest = sha256(canonicalJson(toolchain));
  const buildInput = {
    schemaVersion: 1,
    packageName: PACKAGE_NAME,
    packageVersion,
    sourceRevision,
    sourceInputDigests,
    toolchain,
    toolchainDigest,
  };
  return { buildInput, buildInputDigest: sha256(canonicalJson(buildInput)) };
}

/** @param {unknown} raw */
function parseAbort(raw) {
  if (raw === undefined) return undefined;
  const value = readClosedInput(raw, ["signal", "code"], [], "BUILD_INPUT_INVALID");
  let valid = false;
  try {
    valid = value.signal instanceof AbortSignal && (value.code === "cancel" || value.code === "timeout");
  } catch {
    valid = false;
  }
  if (!valid) fail("BUILD_INPUT_INVALID");
  return /** @type {{signal: AbortSignal; code: "cancel" | "timeout"}} */ ({ signal: value.signal, code: value.code });
}

/** @param {{signal: AbortSignal; code: "cancel" | "timeout"} | undefined} abort */
function checkAbort(abort) {
  if (abort === undefined) return;
  try {
    if (abort.signal.aborted) fail("STAGING_INCOMPLETE");
  } catch (error) {
    if (issuedCode(error, "") === "STAGING_INCOMPLETE") throw error;
    fail("BUILD_INPUT_INVALID");
  }
}

/** @param {unknown} raw */
function parseBuildOptions(raw) {
  const input = readClosedInput(raw, ["scratchRoot", "buildId"], ["abort", "faultAt"], "BUILD_INPUT_INVALID");
  if (typeof input.scratchRoot !== "string" || !isAbsolute(input.scratchRoot) || input.scratchRoot.includes("\0")) fail("BUILD_INPUT_INVALID");
  if (typeof input.buildId !== "string" || !SAFE_BUILD_ID.test(input.buildId) || input.buildId === "." || input.buildId === "..") {
    fail("BUILD_INPUT_INVALID");
  }
  if (input.faultAt !== undefined && (typeof input.faultAt !== "string" || !CRASH_POINTS.includes(input.faultAt))) {
    fail("BUILD_INPUT_INVALID");
  }
  return {
    scratchRoot: input.scratchRoot,
    buildId: input.buildId,
    abort: parseAbort(input.abort),
    faultAt: /** @type {undefined | string} */ (input.faultAt),
  };
}

/** @param {string} raw */
async function normalizeTemporaryAlias(raw) {
  const supplied = resolve(raw);
  const lexicalTemporary = resolve(tmpdir());
  let canonicalTemporary;
  try {
    canonicalTemporary = await realpath(lexicalTemporary);
  } catch {
    fail("STAGING_INCOMPLETE");
  }
  if (supplied === lexicalTemporary || supplied.startsWith(`${lexicalTemporary}${sep}`)) {
    return resolve(canonicalTemporary, relative(lexicalTemporary, supplied));
  }
  return supplied;
}

/** @param {string} raw */
async function validateExternalScratchRoot(raw) {
  const candidate = await normalizeTemporaryAlias(raw);
  let scratch;
  let repository;
  let stats;
  try {
    scratch = await realpath(candidate);
    repository = await realpath(ROOT);
    stats = await lstat(scratch, { bigint: true });
  } catch {
    fail("STAGING_INCOMPLETE");
  }
  if (scratch !== candidate || !stats.isDirectory() || stats.isSymbolicLink() || !isStrictlyContainedBy(parse(scratch).root, scratch)) {
    fail("STAGING_INCOMPLETE");
  }
  if (typeof process.getuid === "function" && stats.uid !== BigInt(process.getuid())) fail("STAGING_INCOMPLETE");
  if (isSameOrContainedBy(repository, scratch) || isSameOrContainedBy(scratch, repository)) fail("STAGING_INCOMPLETE");
  await assertNoSymlinkComponents(parse(scratch).root, scratch, "STAGING_INCOMPLETE");
  let entries;
  try {
    entries = await readdir(scratch, { withFileTypes: true });
  } catch {
    fail("STAGING_INCOMPLETE");
  }
  for (const entry of entries) {
    if ((entry.name !== "staging" && entry.name !== "leases") || !entry.isDirectory() || entry.isSymbolicLink()) {
      fail("STAGING_INCOMPLETE");
    }
    await assertNoSymlinkComponents(scratch, join(scratch, entry.name), "STAGING_INCOMPLETE");
  }
  return scratch;
}

/** @param {string} parent @param {string} name */
async function ensureDirectory(parent, name) {
  const path = resolve(parent, name);
  if (!isStrictlyContainedBy(parent, path)) fail("STAGING_INCOMPLETE");
  try {
    await mkdir(path, { mode: 0o700 });
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === "EEXIST")) fail("STAGING_INCOMPLETE");
  }
  let stats;
  try {
    stats = await lstat(path, { bigint: true });
  } catch {
    fail("STAGING_INCOMPLETE");
  }
  if (!stats.isDirectory() || stats.isSymbolicLink()) fail("STAGING_INCOMPLETE");
  return path;
}

/** @param {string} directory */
async function syncDirectory(directory) {
  let handle;
  try {
    handle = await open(directory, "r");
    await handle.sync();
  } catch {
    fail("STAGING_INCOMPLETE");
  } finally {
    if (handle) {
      try {
        await handle.close();
      } catch {
        fail("STAGING_INCOMPLETE");
      }
    }
  }
}

/** @param {string} directory @param {string} name @param {Uint8Array} bytes */
async function writeDurableFile(directory, name, bytes) {
  const destination = resolve(directory, name);
  if (!isStrictlyContainedBy(directory, destination)) fail("STAGING_INCOMPLETE");
  let handle;
  try {
    handle = await open(destination, "wx", 0o600);
    await handle.writeFile(bytes);
    await handle.sync();
    await handle.close();
    handle = undefined;
    await syncDirectory(directory);
  } catch (error) {
    if (issuedCode(error, "") === "STAGING_INCOMPLETE") throw error;
    fail("STAGING_INCOMPLETE");
  } finally {
    if (handle) {
      try {
        await handle.close();
      } catch {
        // The primary write failure is already normalized.
      }
    }
  }
  return destination;
}

/** @param {string} directory @param {string} name @param {unknown} value */
async function writeDurableJson(directory, name, value) {
  return writeDurableFile(directory, name, Buffer.from(`${canonicalJson(value)}\n`, "utf8"));
}

/** @param {string} path @param {Uint8Array} bytes */
async function replaceDurableFileForTest(path, bytes) {
  let handle;
  try {
    handle = await open(path, "w", 0o600);
    await handle.writeFile(bytes);
    await handle.sync();
    await handle.close();
    handle = undefined;
    await syncDirectory(dirname(path));
  } catch (error) {
    if (issuedCode(error, "") === "STAGING_INCOMPLETE") throw error;
    fail("STAGING_INCOMPLETE");
  } finally {
    if (handle) {
      try {
        await handle.close();
      } catch {
        fail("STAGING_INCOMPLETE");
      }
    }
  }
}

/** @param {string} path */
async function removeDurableFile(path) {
  try {
    await unlink(path);
    await syncDirectory(dirname(path));
  } catch {
    fail("STAGING_INCOMPLETE");
  }
}

/** @param {string} stagingRoot */
async function markFailed(stagingRoot) {
  try {
    await writeDurableJson(stagingRoot, "FAILED", { schemaVersion: 1, state: "failed" });
  } catch {
    // INCOMPLETE remains the durable fail-closed fact if FAILED cannot land.
  }
}

/** @param {string} path */
function splitUstarPath(path) {
  if (Buffer.byteLength(path, "utf8") <= 100) return { name: path, prefix: "" };
  for (let index = path.length - 1; index > 0; index -= 1) {
    if (path[index] !== "/") continue;
    const prefix = path.slice(0, index);
    const name = path.slice(index + 1);
    if (Buffer.byteLength(prefix, "utf8") <= 155 && Buffer.byteLength(name, "utf8") <= 100) return { name, prefix };
  }
  fail("PROVENANCE_INCOMPLETE");
}

/** @param {Buffer} target @param {number} offset @param {number} length @param {string} value */
function writeText(target, offset, length, value) {
  const bytes = Buffer.from(value, "utf8");
  if (bytes.length > length) fail("PROVENANCE_INCOMPLETE");
  bytes.copy(target, offset);
}

/** @param {Buffer} target @param {number} offset @param {number} length @param {number} value */
function writeOctal(target, offset, length, value) {
  if (!Number.isSafeInteger(value) || value < 0) fail("PROVENANCE_INCOMPLETE");
  const encoded = value.toString(8);
  if (encoded.length > length - 1) fail("PROVENANCE_INCOMPLETE");
  target.write(`${encoded.padStart(length - 1, "0")}\0`, offset, length, "ascii");
}

/** @param {string} path @param {Buffer} bytes */
function createTarHeader(path, bytes) {
  const header = Buffer.alloc(TAR_BLOCK_BYTES);
  const split = splitUstarPath(path);
  writeText(header, 0, 100, split.name);
  writeOctal(header, 100, 8, 0o644);
  writeOctal(header, 108, 8, 0);
  writeOctal(header, 116, 8, 0);
  writeOctal(header, 124, 12, bytes.length);
  writeOctal(header, 136, 12, 0);
  header.fill(0x20, 148, 156);
  header[156] = 0x30;
  writeText(header, 257, 6, "ustar\0");
  writeText(header, 263, 2, "00");
  writeText(header, 345, 155, split.prefix);
  let checksum = 0;
  for (const byte of header) checksum += byte;
  header.write(checksum.toString(8).padStart(6, "0"), 148, 6, "ascii");
  header[154] = 0;
  header[155] = 0x20;
  return header;
}

/** @param {Map<string, Buffer>} files */
export function packFiles(files) {
  try {
    if (!(files instanceof Map) || files.size === 0) fail("PROVENANCE_INCOMPLETE");
    const entries = [...files.entries()]
      .map(([path, bytes]) => {
        if (!isSafeRelativeRef(path) || !path.startsWith("package/") || !(bytes instanceof Uint8Array)) fail("PROVENANCE_INCOMPLETE");
        return { path, bytes: Buffer.from(bytes) };
      })
      .sort((left, right) => compareText(left.path, right.path));
    if (new Set(entries.map((entry) => entry.path)).size !== entries.length) fail("PROVENANCE_INCOMPLETE");
    /** @type {Buffer[]} */
    const chunks = [];
    for (const entry of entries) {
      chunks.push(createTarHeader(entry.path, entry.bytes), entry.bytes);
      const padding = (TAR_BLOCK_BYTES - (entry.bytes.length % TAR_BLOCK_BYTES)) % TAR_BLOCK_BYTES;
      if (padding > 0) chunks.push(Buffer.alloc(padding));
    }
    chunks.push(Buffer.alloc(TAR_BLOCK_BYTES * 2));
    const gzip = Buffer.from(gzipSync(Buffer.concat(chunks), { level: 9 }));
    gzip.fill(0, 4, 8);
    gzip[9] = 255;
    return gzip;
  } catch (error) {
    throw new BuildError(issuedCode(error, "PROVENANCE_INCOMPLETE"));
  }
}

/** @param {TypeScriptModule} TS @param {CompilerOptions} options */
async function typeScriptLibraryClosure(TS, options) {
  const libraryRoot = resolve(dirname(TS.getDefaultLibFilePath(options)));
  const requested = options.lib;
  if (!Array.isArray(requested) || requested.length === 0 || requested.some((name) =>
    typeof name !== "string" || !/^lib\.[a-z0-9.]+\.d\.ts$/u.test(name))) {
    fail("PROVENANCE_INCOMPLETE");
  }
  const roots = requested.map((name) => join(libraryRoot, name)).sort(compareText);
  /** @type {Map<string, string>} */
  const files = new Map();
  /** @type {Map<string, CapturedFile>} */
  const captures = new Map();
  const pending = [...roots];
  let total = 0;
  /** @type {readonly ObservableIdentity[]} */
  let rootComponents;
  try {
    if (await realpath(libraryRoot) !== libraryRoot) fail("PROVENANCE_INCOMPLETE");
    rootComponents = await captureComponentSnapshot(parse(libraryRoot).root, libraryRoot, "PROVENANCE_INCOMPLETE");
  } catch (error) {
    if (issuedCode(error, "") === "PROVENANCE_INCOMPLETE") throw error;
    fail("PROVENANCE_INCOMPLETE");
  }
  while (pending.length > 0) {
    const path = pending.shift();
    if (path === undefined || files.has(path)) continue;
    try {
      if (dirname(path) !== libraryRoot || !/^lib\.[a-z0-9.]+\.d\.ts$/u.test(basename(path))) {
        fail("PROVENANCE_INCOMPLETE");
      }
      const captured = await captureRepositoryFile(libraryRoot, basename(path), "PROVENANCE_INCOMPLETE");
      const capturedRoot = captured.components[0];
      const expectedRoot = rootComponents.at(-1);
      if (!capturedRoot || !expectedRoot || !sameObservableIdentity(capturedRoot, expectedRoot)) fail("PROVENANCE_INCOMPLETE");
      const bytes = captured.bytes;
      const text = decodeUtf8(bytes, "PROVENANCE_INCOMPLETE");
      if (/^\/\/\/ <reference path=/mu.test(text)) fail("PROVENANCE_INCOMPLETE");
      files.set(path, text);
      captures.set(basename(path), captured);
      total += bytes.length;
      if (total > 64 * 1024 * 1024) fail("PROVENANCE_INCOMPLETE");
      for (const match of text.matchAll(/^\/\/\/ <reference lib="([a-z0-9.]+)" \/>$/gmu)) {
        const name = match[1];
        if (!name) fail("PROVENANCE_INCOMPLETE");
        pending.push(join(libraryRoot, `lib.${name}.d.ts`));
      }
    } catch (error) {
      if (issuedCode(error, "") === "PROVENANCE_INCOMPLETE") throw error;
      fail("PROVENANCE_INCOMPLETE");
    }
  }
  if (roots.some((root) => !files.has(root)) || captures.size !== files.size) fail("PROVENANCE_INCOMPLETE");
  const finalRootComponents = await captureComponentSnapshot(parse(libraryRoot).root, libraryRoot, "PROVENANCE_INCOMPLETE");
  if (!sameComponentSnapshot(rootComponents, finalRootComponents)) fail("PROVENANCE_INCOMPLETE");
  return { libraryRoot, files, captures };
}

async function captureTauriCompilerInputs() {
  const linkedRoot = join(ROOT, "node_modules/@tauri-apps/api");
  let packageRoot;
  try {
    packageRoot = await realpath(linkedRoot);
    const stats = await lstat(packageRoot, { bigint: true });
    if (!stats.isDirectory() || stats.isSymbolicLink() || packageRoot === parse(packageRoot).root) {
      fail("PROVENANCE_INCOMPLETE");
    }
  } catch (error) {
    if (issuedCode(error, "") === "PROVENANCE_INCOMPLETE") throw error;
    fail("PROVENANCE_INCOMPLETE");
  }
  /** @type {Map<string, CapturedFile>} */
  const captures = new Map();
  for (const path of ["core.d.ts", "package.json"]) {
    captures.set(path, await captureRepositoryFile(packageRoot, path, "PROVENANCE_INCOMPLETE"));
  }
  const manifestCapture = captures.get("package.json");
  if (!manifestCapture) fail("PROVENANCE_INCOMPLETE");
  const manifest = parseJson(decodeUtf8(manifestCapture.bytes, "PROVENANCE_INCOMPLETE"), "PROVENANCE_INCOMPLETE");
  if (!isPlainObject(manifest) || manifest.name !== "@tauri-apps/api" || manifest.version !== TOOLCHAIN.tauriJsApi ||
    manifest.type !== "module" || !isPlainObject(manifest.exports) || !isPlainObject(manifest.exports["./*"]) ||
    manifest.exports["./*"].types !== "./*.d.ts") {
    fail("PROVENANCE_INCOMPLETE");
  }
  return { linkedRoot, packageRoot, captures };
}

/** @param {TypeScriptModule} TS @param {CompilerOptions} options @param {string} virtualRoot @param {Map<string, string>} virtualFiles @param {Map<string, string>} libraryFiles @param {(path: string, text: string) => void} capture */
function closedCompilerHost(TS, options, virtualRoot, virtualFiles, libraryFiles, capture) {
  const base = TS.createCompilerHost(options, true);
  /** @type {Set<string>} */
  const directories = new Set([virtualRoot]);
  for (const file of virtualFiles.keys()) {
    let directory = dirname(file);
    while (isSameOrContainedBy(virtualRoot, directory)) {
      directories.add(directory);
      if (directory === virtualRoot) break;
      directory = dirname(directory);
    }
  }
  const libraryDirectories = new Set([...libraryFiles.keys()].map((path) => dirname(path)));
  /** @type {Map<string, readonly string[]>} */
  const directoryChildren = new Map();
  /** @type {Map<string, string[]>} */
  const mutableChildren = new Map();
  for (const directory of directories) {
    if (directory === virtualRoot) continue;
    const parent = dirname(directory);
    const children = mutableChildren.get(parent) ?? [];
    children.push(basename(directory));
    mutableChildren.set(parent, children);
  }
  for (const [directory, children] of mutableChildren) {
    directoryChildren.set(directory, Object.freeze(children.sort(compareText)));
  }
  /** @param {string} path */
  const normalize = (path) => resolve(path);
  /** @param {string} path */
  const getText = (path) => virtualFiles.get(normalize(path)) ?? libraryFiles.get(normalize(path));
  /** @type {CompilerHost} */
  const host = { ...base };
  host.getCurrentDirectory = () => virtualRoot;
  host.fileExists = (/** @type {string} */ path) => virtualFiles.has(normalize(path)) || libraryFiles.has(normalize(path));
  host.readFile = getText;
  host.getSourceFile = (/** @type {string} */ path, /** @type {number} */ languageVersion) => {
    const text = getText(path);
    return text === undefined ? undefined : TS.createSourceFile(path, text, languageVersion, true);
  };
  host.directoryExists = (/** @type {string} */ path) => directories.has(normalize(path)) || libraryDirectories.has(normalize(path));
  host.getDirectories = (/** @type {string} */ path) => [...(directoryChildren.get(normalize(path)) ?? [])];
  host.readDirectory = () => [];
  host.realpath = (/** @type {string} */ path) => normalize(path);
  host.writeFile = (/** @type {string} */ path, /** @type {string} */ text) => capture(normalize(path), text);
  host.resolveModuleNames = (/** @type {readonly string[]} */ names, /** @type {string} */ containingFile) =>
    names.map((/** @type {string} */ name) => TS.resolveModuleName(name, containingFile, options, host).resolvedModule);
  return host;
}

/** @param {TypeScriptModule} TS @param {TypeScriptDiagnostics} diagnostics */
function hasTypeScriptError(TS, diagnostics) {
  return diagnostics.some((diagnostic) => diagnostic.category === TS.DiagnosticCategory.Error);
}

/** @param {import("typescript").SourceFile} sourceFile */
function sourceFileParseDiagnostics(sourceFile) {
  return /** @type {import("typescript").SourceFile & {parseDiagnostics?: TypeScriptDiagnostics}} */ (sourceFile)
    .parseDiagnostics ?? [];
}

/**
 * Read only parser-owned, non-trivia leaf tokens. Comments and token-like text
 * inside strings, templates and regular expressions consequently never become
 * rewrite candidates.
 * @param {TypeScriptModule} TS
 * @param {import("typescript").SourceFile} sourceFile
 */
function privateJavaScriptLeafTokens(TS, sourceFile) {
  /** @type {{kind: number; text: string; start: number; end: number; node: import("typescript").Node}[]} */
  const tokens = [];
  /** @param {import("typescript").Node} node */
  const visit = (node) => {
    const children = node.getChildren(sourceFile);
    if (children.length === 0) {
      if (node.kind !== TS.SyntaxKind.EndOfFileToken) {
        tokens.push({
          kind: node.kind,
          text: node.getText(sourceFile),
          start: node.getStart(sourceFile),
          end: node.end,
          node,
        });
      }
      return;
    }
    for (const child of children) visit(child);
  };
  visit(sourceFile);
  return tokens;
}

/** @param {string} text */
function lineBreakCount(text) {
  let count = 0;
  for (const character of text) {
    if (character === "\n" || character === "\r") count += 1;
  }
  return count;
}

/**
 * Run one parser-aware canonicalization pass. The only permitted edit is one
 * U+0020 immediately before a ColonToken that directly follows an Identifier
 * whose lowercase spelling ends in `source`.
 * @param {TypeScriptModule} TS
 * @param {string} text
 */
function privateJavaScriptCanonicalizationPass(TS, text) {
  if (!/source:/iu.test(text)) return { text, insertions: 0 };
  const sourceFile = TS.createSourceFile(
    "__prologue_private_output__.js",
    text,
    TS.ScriptTarget.ES2024,
    true,
    TS.ScriptKind.JS,
  );
  if (hasTypeScriptError(TS, sourceFileParseDiagnostics(sourceFile))) fail("PROVENANCE_INCOMPLETE");
  const beforeTokens = privateJavaScriptLeafTokens(TS, sourceFile);
  /** @type {number[]} */
  const positions = [];
  for (let index = 0; index + 1 < beforeTokens.length; index += 1) {
    const identifier = beforeTokens[index];
    const colon = beforeTokens[index + 1];
    if (!identifier || !colon || !TS.isIdentifier(identifier.node) ||
      !identifier.node.text.toLowerCase().endsWith("source") ||
      colon.kind !== TS.SyntaxKind.ColonToken || identifier.end !== colon.start) {
      continue;
    }
    if (text[colon.start] !== ":" || positions.at(-1) === colon.start) fail("PROVENANCE_INCOMPLETE");
    positions.push(colon.start);
  }
  let normalized = text;
  for (const position of positions.toReversed()) {
    normalized = `${normalized.slice(0, position)} ${normalized.slice(position)}`;
  }
  if (normalized.length !== text.length + positions.length ||
    lineBreakCount(normalized) !== lineBreakCount(text)) {
    fail("PROVENANCE_INCOMPLETE");
  }
  let inputCursor = 0;
  let outputCursor = 0;
  for (const position of positions) {
    const unchanged = text.slice(inputCursor, position);
    if (normalized.slice(outputCursor, outputCursor + unchanged.length) !== unchanged) {
      fail("PROVENANCE_INCOMPLETE");
    }
    outputCursor += unchanged.length;
    if (normalized[outputCursor] !== " ") fail("PROVENANCE_INCOMPLETE");
    outputCursor += 1;
    inputCursor = position;
  }
  if (normalized.slice(outputCursor) !== text.slice(inputCursor)) fail("PROVENANCE_INCOMPLETE");

  const normalizedSourceFile = TS.createSourceFile(
    "__prologue_private_output__.js",
    normalized,
    TS.ScriptTarget.ES2024,
    true,
    TS.ScriptKind.JS,
  );
  if (hasTypeScriptError(TS, sourceFileParseDiagnostics(normalizedSourceFile))) fail("PROVENANCE_INCOMPLETE");
  const afterTokens = privateJavaScriptLeafTokens(TS, normalizedSourceFile);
  if (afterTokens.length !== beforeTokens.length || afterTokens.some((token, index) => {
    const before = beforeTokens[index];
    return !before || token.kind !== before.kind || token.text !== before.text;
  })) {
    fail("PROVENANCE_INCOMPLETE");
  }
  return { text: normalized, insertions: positions.length };
}

/** @param {TypeScriptModule} TS @param {string} text */
function canonicalizePrivateJavaScript(TS, text) {
  const first = privateJavaScriptCanonicalizationPass(TS, text);
  if (/source:/iu.test(first.text)) fail("PROVENANCE_INCOMPLETE");
  const second = privateJavaScriptCanonicalizationPass(TS, first.text);
  if (second.insertions !== 0 || second.text !== first.text) fail("PROVENANCE_INCOMPLETE");
  return first;
}

/**
 * Script-only test seam for the private compiler callback. This is not part of
 * the package export map or the published SDK surface.
 * @param {string} text
 */
export async function canonicalizePrivateJavaScriptForTest(text) {
  try {
    if (typeof text !== "string") fail("PROVENANCE_INCOMPLETE");
    const imported = await import("typescript");
    const TS = /** @type {TypeScriptModule} */ (imported.default ?? imported);
    if (TS.version !== TOOLCHAIN.typescript) fail("PROVENANCE_INCOMPLETE");
    return canonicalizePrivateJavaScript(TS, text);
  } catch (error) {
    throw new BuildError(issuedCode(error, "PROVENANCE_INCOMPLETE"));
  }
}

/**
 * @param {EntrypointPlan} plan
 * @param {Map<string, Buffer>} generatedSources
 * @param {Buffer} packageInfoBytes
 * @param {Buffer} functionP0Bytes
 * @param {Buffer} modelP0Bytes
 * @param {Buffer} sessionP0Bytes
 * @param {Buffer} appDataP0Bytes
 * @param {Buffer} agentP0Bytes
 * @param {Buffer} toolP0Bytes
 * @param {Buffer} permissionsP0Bytes
 * @param {Buffer} testingP0Bytes
 * @param {Buffer} hostTauriP0Bytes
 * @param {Buffer} packageManifestBytes
 */
async function compileCandidate(plan, generatedSources, packageInfoBytes, functionP0Bytes, modelP0Bytes, sessionP0Bytes, appDataP0Bytes, agentP0Bytes, toolP0Bytes, permissionsP0Bytes, testingP0Bytes, hostTauriP0Bytes, packageManifestBytes) {
  let imported;
  try {
    imported = await import("typescript");
  } catch {
    fail("PROVENANCE_INCOMPLETE");
  }
  const TS = /** @type {TypeScriptModule} */ (imported.default ?? imported);
  if (TS.version !== TOOLCHAIN.typescript) fail("PROVENANCE_INCOMPLETE");
  const virtualRoot = "/prologue-sdk-rc-v2";
  const sourceRoot = join(virtualRoot, "packages/sdk/src");
  const outputRoot = join(virtualRoot, "dist");
  /** @type {Map<string, string>} */
  const virtualFiles = new Map();
  for (const [relativePath, bytes] of generatedSources) {
    if (!isSafeRelativeRef(relativePath) || !relativePath.endsWith(".ts")) fail("PROVENANCE_INCOMPLETE");
    virtualFiles.set(join(virtualRoot, relativePath), decodeUtf8(bytes, "PROVENANCE_INCOMPLETE"));
  }
  virtualFiles.set(join(virtualRoot, PACKAGE_INFO_PATH), decodeUtf8(packageInfoBytes, "PROVENANCE_INCOMPLETE"));
  virtualFiles.set(join(virtualRoot, FUNCTION_P0_PATH), decodeUtf8(functionP0Bytes, "PROVENANCE_INCOMPLETE"));
  virtualFiles.set(join(virtualRoot, MODEL_P0_PATH), decodeUtf8(modelP0Bytes, "PROVENANCE_INCOMPLETE"));
  virtualFiles.set(join(virtualRoot, SESSION_P0_PATH), decodeUtf8(sessionP0Bytes, "PROVENANCE_INCOMPLETE"));
  virtualFiles.set(join(virtualRoot, APP_DATA_P0_PATH), decodeUtf8(appDataP0Bytes, "PROVENANCE_INCOMPLETE"));
  virtualFiles.set(join(virtualRoot, AGENT_P0_PATH), decodeUtf8(agentP0Bytes, "PROVENANCE_INCOMPLETE"));
  virtualFiles.set(join(virtualRoot, TOOL_P0_PATH), decodeUtf8(toolP0Bytes, "PROVENANCE_INCOMPLETE"));
  virtualFiles.set(join(virtualRoot, PERMISSIONS_P0_PATH), decodeUtf8(permissionsP0Bytes, "PROVENANCE_INCOMPLETE"));
  virtualFiles.set(join(virtualRoot, TESTING_P0_PATH), decodeUtf8(testingP0Bytes, "PROVENANCE_INCOMPLETE"));
  virtualFiles.set(join(virtualRoot, HOST_TAURI_VALUE_PATH), decodeUtf8(hostTauriP0Bytes, "PROVENANCE_INCOMPLETE"));
  virtualFiles.set(join(virtualRoot, SDK_PACKAGE_PATH), decodeUtf8(packageManifestBytes, "PROVENANCE_INCOMPLETE"));
  /** @type {CompilerOptions} */
  const options = {
    target: TS.ScriptTarget.ES2024,
    module: TS.ModuleKind.NodeNext,
    moduleResolution: TS.ModuleResolutionKind.NodeNext,
    lib: ["lib.es2024.d.ts"],
    rootDir: sourceRoot,
    outDir: outputRoot,
    declaration: true,
    emitDeclarationOnly: false,
    declarationMap: false,
    sourceMap: false,
    strict: true,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: true,
    useUnknownInCatchVariables: true,
    verbatimModuleSyntax: true,
    skipLibCheck: false,
    noEmitOnError: true,
    forceConsistentCasingInFileNames: true,
    types: [],
    newLine: TS.NewLineKind.LineFeed,
    composite: false,
    incremental: false,
    stripInternal: false,
  };
  const libraries = await typeScriptLibraryClosure(TS, options);
  /** @type {Map<string, Buffer>} */
  const outputs = new Map();
  const host = closedCompilerHost(TS, options, virtualRoot, virtualFiles, libraries.files, (absolute, text) => {
    if (!isStrictlyContainedBy(outputRoot, absolute)) fail("PROVENANCE_INCOMPLETE");
    const outputPath = relative(outputRoot, absolute).replaceAll("\\", "/");
    if (!isSafeRelativeRef(outputPath) || (!outputPath.endsWith(".js") && !outputPath.endsWith(".d.ts")) || outputs.has(outputPath)) {
      fail("PROVENANCE_INCOMPLETE");
    }
    outputs.set(outputPath, Buffer.from(text, "utf8"));
  });
  const rootNames = plan.entries.map((entry) => join(virtualRoot, entry.generatedSourcePath));
  rootNames.push(join(virtualRoot, PACKAGE_INFO_PATH));
  rootNames.push(join(virtualRoot, FUNCTION_P0_PATH));
  rootNames.push(join(virtualRoot, MODEL_P0_PATH));
  rootNames.push(join(virtualRoot, SESSION_P0_PATH));
  rootNames.push(join(virtualRoot, APP_DATA_P0_PATH));
  rootNames.push(join(virtualRoot, AGENT_P0_PATH));
  rootNames.push(join(virtualRoot, TOOL_P0_PATH));
  rootNames.push(join(virtualRoot, PERMISSIONS_P0_PATH));
  rootNames.push(join(virtualRoot, TESTING_P0_PATH));
  rootNames.push(join(virtualRoot, HOST_TAURI_VALUE_PATH));
  try {
    const program = TS.createProgram({ rootNames, options, host });
    if (hasTypeScriptError(TS, TS.getPreEmitDiagnostics(program))) fail("PROVENANCE_INCOMPLETE");
    const emitted = program.emit();
    if (emitted.emitSkipped || hasTypeScriptError(TS, emitted.diagnostics)) fail("PROVENANCE_INCOMPLETE");
  } catch (error) {
    if (issuedCode(error, "") === "PROVENANCE_INCOMPLETE") throw error;
    fail("PROVENANCE_INCOMPLETE");
  }
  const expected = new Set();
  for (const entry of plan.entries) {
    const stem = entry.importPath.slice("./dist/".length, -".js".length);
    expected.add(`${stem}.js`);
    expected.add(`${stem}.d.ts`);
  }
  expected.add("package-info.js");
  expected.add("package-info.d.ts");
  expected.add("function-p0.js");
  expected.add("function-p0.d.ts");
  expected.add("model-p0.js");
  expected.add("model-p0.d.ts");
  expected.add("session-p0.js");
  expected.add("session-p0.d.ts");
  expected.add("app-data-p0.js");
  expected.add("app-data-p0.d.ts");
  expected.add("agent-p0.js");
  expected.add("agent-p0.d.ts");
  expected.add("tool-p0.js");
  expected.add("tool-p0.d.ts");
  expected.add("permissions-p0.js");
  expected.add("permissions-p0.d.ts");
  expected.add("testing-p0.js");
  expected.add("testing-p0.d.ts");
  expected.add("host-tauri-value.js");
  expected.add("host-tauri-value.d.ts");
  if (outputs.size !== expected.size || [...expected].some((path) => !outputs.has(path))) fail("PROVENANCE_INCOMPLETE");
  return outputs;
}

/**
 * @param {Map<string, CapturedFile>} sourceCaptures
 * @param {Buffer} packageManifestBytes
 */
async function compilePrivateRuntime(sourceCaptures, packageManifestBytes) {
  let imported;
  try {
    imported = await import("typescript");
  } catch {
    fail("PROVENANCE_INCOMPLETE");
  }
  const TS = /** @type {TypeScriptModule} */ (imported.default ?? imported);
  if (TS.version !== TOOLCHAIN.typescript) fail("PROVENANCE_INCOMPLETE");
  const virtualRoot = "/prologue-sdk-private-v1";
  const sourceRoot = join(virtualRoot, SDK_SOURCE_ROOT_PATH);
  const outputRoot = join(virtualRoot, "dist");
  /** @type {CompilerOptions} */
  const options = {
    target: TS.ScriptTarget.ES2024,
    module: TS.ModuleKind.NodeNext,
    moduleResolution: TS.ModuleResolutionKind.NodeNext,
    lib: ["lib.es2024.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    rootDir: sourceRoot,
    outDir: outputRoot,
    declaration: false,
    emitDeclarationOnly: false,
    declarationMap: false,
    sourceMap: false,
    strict: true,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: true,
    useUnknownInCatchVariables: true,
    verbatimModuleSyntax: true,
    isolatedModules: true,
    skipLibCheck: false,
    noEmitOnError: true,
    forceConsistentCasingInFileNames: true,
    types: [],
    newLine: TS.NewLineKind.LineFeed,
    composite: false,
    incremental: false,
    stripInternal: false,
  };
  const libraries = await typeScriptLibraryClosure(TS, options);
  const tauri = await captureTauriCompilerInputs();
  /** @type {Map<string, string>} */
  const virtualFiles = new Map();
  for (const [path, capture] of sourceCaptures) {
    if (!path.startsWith(`${SDK_SOURCE_ROOT_PATH}/`) || !path.endsWith(".ts")) fail("PROVENANCE_INCOMPLETE");
    virtualFiles.set(join(virtualRoot, path), decodeUtf8(capture.bytes, "PROVENANCE_INCOMPLETE"));
  }
  virtualFiles.set(join(virtualRoot, SDK_PACKAGE_PATH), decodeUtf8(packageManifestBytes, "PROVENANCE_INCOMPLETE"));
  for (const [path, capture] of tauri.captures) {
    virtualFiles.set(
      join(virtualRoot, "node_modules/@tauri-apps/api", path),
      decodeUtf8(capture.bytes, "PROVENANCE_INCOMPLETE"),
    );
  }
  /** @type {Map<string, Buffer>} */
  const outputs = new Map();
  let canonicalizedFileCount = 0;
  let canonicalizedMarkerCount = 0;
  const host = closedCompilerHost(TS, options, virtualRoot, virtualFiles, libraries.files, (absolute, text) => {
    if (!isStrictlyContainedBy(outputRoot, absolute)) fail("PROVENANCE_INCOMPLETE");
    const outputPath = relative(outputRoot, absolute).replaceAll("\\", "/");
    if (!isSafeRelativeRef(outputPath) || !outputPath.endsWith(".js") || outputs.has(outputPath)) {
      fail("PROVENANCE_INCOMPLETE");
    }
    const canonicalized = canonicalizePrivateJavaScript(TS, text);
    if (canonicalized.insertions > 0) canonicalizedFileCount += 1;
    canonicalizedMarkerCount += canonicalized.insertions;
    outputs.set(outputPath, Buffer.from(canonicalized.text, "utf8"));
  });
  const rootNames = [
    join(virtualRoot, PRIVATE_RUNTIME_ROOT_PATH),
    join(virtualRoot, HOST_TAURI_ADAPTER_PATH),
  ];
  /** @type {readonly string[]} */
  let sourcePaths = [];
  try {
    const program = TS.createProgram({ rootNames, options, host });
    const sdkSources = [];
    let tauriDeclarationCount = 0;
    for (const source of program.getSourceFiles()) {
      const absolute = resolve(source.fileName);
      if (isStrictlyContainedBy(sourceRoot, absolute)) {
        const path = `${SDK_SOURCE_ROOT_PATH}/${relative(sourceRoot, absolute).replaceAll("\\", "/")}`;
        if (!sourceCaptures.has(path) || !path.endsWith(".ts") || path.endsWith(".d.ts")) {
          fail("PROVENANCE_INCOMPLETE");
        }
        sdkSources.push(path);
        continue;
      }
      if (libraries.files.has(absolute)) continue;
      if (absolute === join(virtualRoot, "node_modules/@tauri-apps/api/core.d.ts")) {
        tauriDeclarationCount += 1;
        continue;
      }
      fail("PROVENANCE_INCOMPLETE");
    }
    sdkSources.sort(compareText);
    if (sdkSources.length !== PRIVATE_RUNTIME_SOURCE_COUNT || new Set(sdkSources).size !== sdkSources.length ||
      !sdkSources.includes(PRIVATE_RUNTIME_ROOT_PATH) || !sdkSources.includes(HOST_TAURI_ADAPTER_PATH) ||
      tauriDeclarationCount !== 1 ||
      hasTypeScriptError(TS, TS.getPreEmitDiagnostics(program))) {
      fail("PROVENANCE_INCOMPLETE");
    }
    sourcePaths = Object.freeze(sdkSources);
    const emitted = program.emit();
    if (emitted.emitSkipped || hasTypeScriptError(TS, emitted.diagnostics)) fail("PROVENANCE_INCOMPLETE");
  } catch (error) {
    if (issuedCode(error, "") === "PROVENANCE_INCOMPLETE") throw error;
    fail("PROVENANCE_INCOMPLETE");
  }
  const expectedOutputs = sourcePaths.map((path) =>
    path.slice(`${SDK_SOURCE_ROOT_PATH}/`.length, -".ts".length) + ".js");
  if (outputs.size !== PRIVATE_RUNTIME_SOURCE_COUNT || expectedOutputs.length !== PRIVATE_RUNTIME_SOURCE_COUNT || expectedOutputs.some((path) => !outputs.has(path)) ||
    [...outputs.keys()].some((path) => path.endsWith(".d.ts") || path.endsWith(".map"))) {
    fail("PROVENANCE_INCOMPLETE");
  }
  return {
    outputs,
    sourcePaths,
    typeScriptLibraryRoot: libraries.libraryRoot,
    typeScriptLibraries: libraries.captures,
    tauriLinkedRoot: tauri.linkedRoot,
    tauriPackageRoot: tauri.packageRoot,
    tauriInputs: tauri.captures,
    canonicalization: Object.freeze({
      fileCount: canonicalizedFileCount,
      markerCount: canonicalizedMarkerCount,
    }),
  };
}

/** @param {EntrypointPlan} plan @param {ApiSurfaceReport} report @param {Map<string, Buffer>} output */
function verifyApiCrossBinding(plan, report, output) {
  if (!isPlainObject(report) || report.schemaVersion !== 2 || report.packageName !== PACKAGE_NAME ||
    report.packageVersion !== plan.packageVersion || report.typescriptVersion !== TOOLCHAIN.typescript ||
    report.entrypointPlanDigest !== plan.planDigest || !isDigest(report.declarationGraphDigest) || !isDigest(report.digest) ||
    !Array.isArray(report.declarations) || !Array.isArray(report.entrypoints) || !Array.isArray(report.members)) {
    fail("PROVENANCE_INCOMPLETE");
  }
  const withoutDigest = {
    schemaVersion: report.schemaVersion,
    packageName: report.packageName,
    packageVersion: report.packageVersion,
    typescriptVersion: report.typescriptVersion,
    entrypointPlanDigest: report.entrypointPlanDigest,
    declarationGraphDigest: report.declarationGraphDigest,
    declarations: report.declarations,
    entrypoints: report.entrypoints,
    members: report.members,
  };
  if (taggedDigest("prologue-api-surface-report-v2", withoutDigest) !== report.digest) fail("PROVENANCE_INCOMPLETE");
  const expectedDeclarations = [...output.entries()]
    .filter(([path]) => path.endsWith(".d.ts"))
    .map(([path, bytes]) => ({ path: `dist/${path}`, byteLength: bytes.length, digest: sha256(bytes) }))
    .sort((left, right) => compareText(left.path, right.path));
  if (canonicalJson(report.declarations) !== canonicalJson(expectedDeclarations) ||
    taggedDigest("prologue-api-declaration-graph-v2", expectedDeclarations) !== report.declarationGraphDigest ||
    report.entrypoints.length !== plan.entries.length) {
    fail("PROVENANCE_INCOMPLETE");
  }
  for (let index = 0; index < plan.entries.length; index += 1) {
    const planEntry = plan.entries[index];
    const apiEntry = report.entrypoints[index];
    if (!planEntry || !apiEntry || apiEntry.specifier !== planEntry.specifier || apiEntry.state !== planEntry.state ||
      apiEntry.importPath !== planEntry.importPath || apiEntry.typesPath !== planEntry.typesPath ||
      apiEntry.declarationDigest !== sha256(output.get(planEntry.typesPath.slice("./dist/".length)) ?? Buffer.alloc(0)) ||
      (planEntry.state === "implemented" ? apiEntry.memberCount < 1 : apiEntry.memberCount !== 0)) {
      fail("PROVENANCE_INCOMPLETE");
    }
  }
}

/**
 * @param {EntrypointPlanEntry} entry
 * @param {string} harnessEnvironment
 */
function cleanConsumerExpectation(entry, harnessEnvironment) {
  if (entry.state !== "implemented") {
    return {
      expectedExecution: /** @type {const} */ ("not_applicable"),
      expectedCapabilityEvidence: /** @type {const} */ ("unavailable"),
      reason: /** @type {const} */ ("ENTRYPOINT_SOURCE_UNAVAILABLE"),
    };
  }
  if (!entry.environments.some((environment) => environment === harnessEnvironment)) {
    return {
      expectedExecution: /** @type {const} */ ("not_applicable"),
      expectedCapabilityEvidence: /** @type {const} */ ("implemented"),
      reason: /** @type {const} */ ("ENVIRONMENT_NOT_EXECUTABLE"),
    };
  }
  return {
    expectedExecution: /** @type {const} */ ("passed"),
    expectedCapabilityEvidence: /** @type {const} */ ("implemented"),
    reason: null,
  };
}

/** @param {unknown} value @param {EntrypointPlan} plan */
function validateCleanConsumerSpec(value, plan) {
  assertExactKeys(value, ["schemaVersion", "fixtureId", "harnessEnvironment", "network", "dependencySubstitution", "files", "entrypointExpectations"], "BUILD_INPUT_INVALID");
  if (value.schemaVersion !== 1 || value.fixtureId !== "FX-ITEM-01-006" || value.harnessEnvironment !== "node" || value.network !== "disabled") {
    fail("BUILD_INPUT_INVALID");
  }
  assertExactKeys(value.dependencySubstitution, ["packageManifestSpec", "tarballRelativeRef"], "BUILD_INPUT_INVALID");
  if (value.dependencySubstitution.packageManifestSpec !== "file:./vendor/prologue-sdk.tgz" || value.dependencySubstitution.tarballRelativeRef !== "vendor/prologue-sdk.tgz") {
    fail("BUILD_INPUT_INVALID");
  }
  assertExactKeys(value.files, ["package.json", "src/index.ts", "tsconfig.json"], "BUILD_INPUT_INVALID");
  for (const [path, contents] of Object.entries(value.files)) {
    if (!isSafeRelativeRef(path) || typeof contents !== "string" || Buffer.byteLength(contents, "utf8") > 1024 * 1024) fail("BUILD_INPUT_INVALID");
  }
  const consumerPackageText = value.files["package.json"];
  const consumerTsconfigText = value.files["tsconfig.json"];
  const source = value.files["src/index.ts"];
  if (typeof consumerPackageText !== "string" || typeof consumerTsconfigText !== "string" || typeof source !== "string") {
    fail("BUILD_INPUT_INVALID");
  }
  const consumerPackage = parseJson(consumerPackageText, "BUILD_INPUT_INVALID");
  assertExactKeys(consumerPackage, ["name", "version", "private", "type", "dependencies"], "BUILD_INPUT_INVALID");
  assertExactKeys(consumerPackage.dependencies, [PACKAGE_NAME], "BUILD_INPUT_INVALID");
  if (consumerPackage.private !== true || consumerPackage.type !== "module" || consumerPackage.dependencies[PACKAGE_NAME] !== "file:./vendor/prologue-sdk.tgz") {
    fail("BUILD_INPUT_INVALID");
  }
  const consumerTsconfig = parseJson(consumerTsconfigText, "BUILD_INPUT_INVALID");
  assertExactKeys(consumerTsconfig, ["compilerOptions", "include"], "BUILD_INPUT_INVALID");
  assertExactKeys(consumerTsconfig.compilerOptions, ["target", "module", "moduleResolution", "strict", "noEmit", "skipLibCheck", "verbatimModuleSyntax"], "BUILD_INPUT_INVALID");
  if (canonicalJson(consumerTsconfig.compilerOptions) !== canonicalJson({ target: "ES2024", module: "NodeNext", moduleResolution: "NodeNext", strict: true, noEmit: true, skipLibCheck: true, verbatimModuleSyntax: true }) ||
    !Array.isArray(consumerTsconfig.include) || canonicalJson(consumerTsconfig.include) !== canonicalJson(["src/index.ts"])) {
    fail("BUILD_INPUT_INVALID");
  }
  if (/@adeptify\//u.test(source) || /@prologue\/sdk\/(?:dist|src)\//u.test(source)) fail("BUILD_INPUT_INVALID");
  if (!Array.isArray(value.entrypointExpectations) || value.entrypointExpectations.length !== plan.entries.length) fail("BUILD_INPUT_INVALID");
  for (let index = 0; index < plan.entries.length; index += 1) {
    const entry = plan.entries[index];
    const expected = value.entrypointExpectations[index];
    if (!entry) fail("BUILD_INPUT_INVALID");
    assertExactKeys(expected, ["specifier", "plannedState", "environments", "expectedExecution", "expectedCapabilityEvidence", "reason"], "BUILD_INPUT_INVALID");
    const expectation = cleanConsumerExpectation(entry, value.harnessEnvironment);
    if (expected.specifier !== entry.specifier || expected.plannedState !== entry.state ||
      canonicalJson(expected.environments) !== canonicalJson(entry.environments) ||
      expected.expectedExecution !== expectation.expectedExecution ||
      expected.expectedCapabilityEvidence !== expectation.expectedCapabilityEvidence ||
      expected.reason !== expectation.reason) {
      fail("BUILD_INPUT_INVALID");
    }
    const importPattern = entry.state === "implemented"
      ? new RegExp(`from "${entry.specifier.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}"`, "u")
      : new RegExp(`import type \\* as [A-Za-z][A-Za-z0-9]* from "${entry.specifier.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}"`, "u");
    if (!importPattern.test(source)) fail("BUILD_INPUT_INVALID");
  }
  return {
    schemaVersion: 1,
    fixtureId: "FX-ITEM-01-006",
    harnessEnvironment: "node",
    network: "disabled",
    dependencySubstitution: {
      packageManifestSpec: "file:./vendor/prologue-sdk.tgz",
      tarballRelativeRef: "vendor/prologue-sdk.tgz",
    },
    files: {
      "package.json": consumerPackageText,
      "src/index.ts": source,
      "tsconfig.json": consumerTsconfigText,
    },
  };
}

/** @param {EntrypointPlan} plan @param {ApiSurfaceReport} apiReport @param {Record<string, unknown>} buildManifest @param {string} tarballDigest @param {{fixtureId: string; harnessEnvironment: string; network: string; dependencySubstitution: Record<string, string>; files: Record<string, string>}} spec */
function createCleanConsumerRecipe(plan, apiReport, buildManifest, tarballDigest, spec) {
  if (!Array.isArray(apiReport.entrypoints)) fail("PROVENANCE_INCOMPLETE");
  const apiEntries = apiReport.entrypoints;
  const entries = plan.entries.map((planEntry, index) => {
    const apiEntry = apiEntries[index];
    if (!isPlainObject(apiEntry) || apiEntry.specifier !== planEntry.specifier ||
      typeof apiEntry.declarationDigest !== "string" || typeof apiEntry.memberCount !== "number") {
      fail("PROVENANCE_INCOMPLETE");
    }
    const expectation = cleanConsumerExpectation(planEntry, spec.harnessEnvironment);
    return {
      specifier: planEntry.specifier,
      plannedState: planEntry.state,
      environments: [...planEntry.environments],
      importPath: planEntry.importPath,
      typesPath: planEntry.typesPath,
      declarationDigest: apiEntry.declarationDigest,
      memberCount: apiEntry.memberCount,
      expectedExecution: expectation.expectedExecution,
      expectedCapabilityEvidence: expectation.expectedCapabilityEvidence,
      reason: expectation.reason,
    };
  });
  const withoutDigest = {
    schemaVersion: 2,
    fixtureId: spec.fixtureId,
    packageName: PACKAGE_NAME,
    harnessEnvironment: spec.harnessEnvironment,
    network: spec.network,
    candidate: {
      packageVersion: buildManifest.packageVersion,
      buildManifestDigest: sha256(Buffer.from(`${canonicalJson(buildManifest)}\n`, "utf8")),
      apiReportDigest: apiReport.digest,
      entrypointPlanDigest: plan.planDigest,
      tarballDigest,
    },
    dependencySubstitution: { ...spec.dependencySubstitution },
    files: { ...spec.files },
    entries,
  };
  return { ...withoutDigest, recipeDigest: taggedDigest("prologue-clean-consumer-recipe-v2", withoutDigest) };
}

/** @param {unknown} input */
function createBuildManifestUnchecked(input) {
  assertExactKeys(input, ["schemaVersion", "packageName", "packageVersion", "sourceRevision", "toolchainDigest", "entrypointPlanDigest", "declarationGraphDigest", "apiReportDigest", "integrityReportDigest", "tarballDigest", "sbomRef"], "PROVENANCE_INCOMPLETE");
  if (input.schemaVersion !== 2 || input.packageName !== PACKAGE_NAME || typeof input.packageVersion !== "string" ||
    !PACKAGE_VERSION_PATTERN.test(input.packageVersion) || typeof input.sourceRevision !== "string" || !/^[0-9a-f]{40,64}$/u.test(input.sourceRevision) ||
    !isDigest(input.toolchainDigest) || !isDigest(input.entrypointPlanDigest) || !isDigest(input.declarationGraphDigest) ||
    !isDigest(input.apiReportDigest) || !isDigest(input.integrityReportDigest) || !isDigest(input.tarballDigest) || !isDigest(input.sbomRef)) {
    fail("PROVENANCE_INCOMPLETE");
  }
  return {
    schemaVersion: 2,
    packageName: PACKAGE_NAME,
    packageVersion: input.packageVersion,
    sourceRevision: input.sourceRevision,
    toolchainDigest: input.toolchainDigest,
    entrypointPlanDigest: input.entrypointPlanDigest,
    declarationGraphDigest: input.declarationGraphDigest,
    apiReportDigest: input.apiReportDigest,
    integrityReportDigest: input.integrityReportDigest,
    tarballDigest: input.tarballDigest,
    sbomRef: input.sbomRef,
  };
}

/** @param {unknown} raw */
function projectBuildManifestInput(raw) {
  const input = readClosedInput(raw, [
    "schemaVersion", "packageName", "packageVersion", "sourceRevision", "sourceInputDigests", "toolchain", "toolchainDigest",
    "entrypointPlanDigest", "declarationGraphDigest", "apiReportDigest", "integrityReportDigest", "tarballDigest", "sbomRef",
  ], [], "BUILD_INPUT_INVALID");
  if (input.schemaVersion !== 1 || input.packageName !== PACKAGE_NAME || typeof input.packageVersion !== "string" ||
    !PACKAGE_VERSION_PATTERN.test(input.packageVersion) || typeof input.sourceRevision !== "string" ||
    !/^[0-9a-f]{40,64}$/u.test(input.sourceRevision)) fail("BUILD_INPUT_INVALID");

  if (!Array.isArray(input.sourceInputDigests) || input.sourceInputDigests.length !== PUBLIC_BUILD_INPUT_PATHS.length) {
    fail("BUILD_INPUT_INVALID");
  }
  let digestKeys;
  try {
    digestKeys = Reflect.ownKeys(input.sourceInputDigests);
  } catch {
    fail("BUILD_INPUT_INVALID");
  }
  const expectedDigestKeys = [...PUBLIC_BUILD_INPUT_PATHS.map((_path, index) => String(index)), "length"];
  if (digestKeys.length !== expectedDigestKeys.length || digestKeys.some((key, index) => key !== expectedDigestKeys[index])) {
    fail("BUILD_INPUT_INVALID");
  }
  for (let index = 0; index < PUBLIC_BUILD_INPUT_PATHS.length; index += 1) {
    let descriptor;
    try {
      descriptor = Object.getOwnPropertyDescriptor(input.sourceInputDigests, String(index));
    } catch {
      fail("BUILD_INPUT_INVALID");
    }
    if (!descriptor || descriptor.enumerable !== true || !("value" in descriptor)) fail("BUILD_INPUT_INVALID");
    const row = readClosedInput(descriptor.value, ["path", "digest"], [], "BUILD_INPUT_INVALID");
    if (row.path !== PUBLIC_BUILD_INPUT_PATHS[index] || !isSafeRelativeRef(row.path) || !isDigest(row.digest)) {
      fail("BUILD_INPUT_INVALID");
    }
  }

  const toolchain = readClosedInput(input.toolchain, Object.keys(TOOLCHAIN), [], "BUILD_INPUT_INVALID");
  if (Object.entries(TOOLCHAIN).some(([key, value]) => toolchain[key] !== value) ||
    input.toolchainDigest !== sha256(canonicalJson(toolchain))) fail("BUILD_INPUT_INVALID");

  return {
    schemaVersion: 2,
    packageName: PACKAGE_NAME,
    packageVersion: input.packageVersion,
    sourceRevision: input.sourceRevision,
    toolchainDigest: input.toolchainDigest,
    entrypointPlanDigest: input.entrypointPlanDigest,
    declarationGraphDigest: input.declarationGraphDigest,
    apiReportDigest: input.apiReportDigest,
    integrityReportDigest: input.integrityReportDigest,
    tarballDigest: input.tarballDigest,
    sbomRef: input.sbomRef,
  };
}

/** @param {unknown} input */
export function createBuildManifest(input) {
  try {
    return createBuildManifestUnchecked(projectBuildManifestInput(input));
  } catch (error) {
    throw new BuildError(issuedCode(error, "BUILD_INPUT_INVALID"));
  }
}

/** @param {{root: string; anchors: Map<string, CapturedFile>; specFixture: CapturedFile}} candidate */
async function verifyAnchorWindow(candidate) {
  const root = await repositoryContext("PROVENANCE_INCOMPLETE");
  if (root !== candidate.root) fail("PROVENANCE_INCOMPLETE");
  for (const path of ANCHOR_PATHS) {
    const previous = candidate.anchors.get(path);
    const next = await captureRepositoryFile(root, path, "PROVENANCE_INCOMPLETE");
    if (!previous || previous.digest !== next.digest || !previous.bytes.equals(next.bytes) ||
      !sameObservableIdentity(previous.identity, next.identity) || !sameComponentSnapshot(previous.components, next.components)) {
      fail("PROVENANCE_INCOMPLETE");
    }
  }
  const fixture = await captureRepositoryFile(root, FIXTURE_PATH, "PROVENANCE_INCOMPLETE");
  if (fixture.digest !== candidate.specFixture.digest || !fixture.bytes.equals(candidate.specFixture.bytes) ||
    !sameObservableIdentity(fixture.identity, candidate.specFixture.identity) ||
    !sameComponentSnapshot(fixture.components, candidate.specFixture.components)) fail("PROVENANCE_INCOMPLETE");
}

/**
 * @param {{
 *   root: string;
 *   sourceRevision: string;
 *   sourceTree: readonly SdkSourceTreeRow[];
 *   filesystemPaths: readonly string[];
 *   sources: Map<string, CapturedFile>;
 *   typeScriptLibraryRoot: string;
 *   typeScriptLibraries: Map<string, CapturedFile>;
 *   tauriLinkedRoot: string;
 *   tauriPackageRoot: string;
 *   tauriInputs: Map<string, CapturedFile>;
 * }} window
 */
async function verifyPrivateInputWindow(window) {
  let currentRevision;
  try {
    currentRevision = readGitRevision(window.root);
  } catch {
    fail("PROVENANCE_INCOMPLETE");
  }
  if (currentRevision !== window.sourceRevision) fail("PROVENANCE_INCOMPLETE");
  let sourceTree;
  try {
    sourceTree = readSdkSourceTree(window.root, window.sourceRevision);
  } catch {
    fail("PROVENANCE_INCOMPLETE");
  }
  const filesystemPaths = await walkSdkSourceSet(window.root);
  if (!sameSdkSourceTree(window.sourceTree, sourceTree) || !sameStringSet(window.filesystemPaths, filesystemPaths) ||
    !sameStringSet(sourceTree.map((row) => row.path), filesystemPaths)) {
    fail("PROVENANCE_INCOMPLETE");
  }
  for (const capture of window.sources.values()) {
    await verifyCapturedFile(window.root, capture, "PROVENANCE_INCOMPLETE");
  }
  let libraryRoot;
  let tauriPackageRoot;
  let tauriLinkedTarget;
  try {
    libraryRoot = await realpath(window.typeScriptLibraryRoot);
    tauriPackageRoot = await realpath(window.tauriPackageRoot);
    tauriLinkedTarget = await realpath(window.tauriLinkedRoot);
  } catch {
    fail("PROVENANCE_INCOMPLETE");
  }
  if (libraryRoot !== window.typeScriptLibraryRoot || tauriPackageRoot !== window.tauriPackageRoot ||
    tauriLinkedTarget !== window.tauriPackageRoot) {
    fail("PROVENANCE_INCOMPLETE");
  }
  for (const capture of window.typeScriptLibraries.values()) {
    await verifyCapturedFile(window.typeScriptLibraryRoot, capture, "PROVENANCE_INCOMPLETE");
  }
  for (const capture of window.tauriInputs.values()) {
    await verifyCapturedFile(window.tauriPackageRoot, capture, "PROVENANCE_INCOMPLETE");
  }
}

/** @param {EntrypointPlan} plan @param {Map<string, Buffer>} generatedSources */
function assertGeneratedSourceSet(plan, generatedSources) {
  if (generatedSources.size !== plan.entries.length) fail("PROVENANCE_INCOMPLETE");
  for (const entry of plan.entries) {
    const bytes = generatedSources.get(entry.generatedSourcePath);
    if (!bytes || sha256(bytes) !== entry.generatedSourceDigest) fail("PROVENANCE_INCOMPLETE");
  }
}

/** @param {string} scratch */
async function cleanupEmitterScratch(scratch) {
  try {
    await rm(scratch, { recursive: true, force: false, maxRetries: 0 });
    await lstat(scratch);
    fail("PROVENANCE_INCOMPLETE");
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return;
    if (issuedCode(error, "") === "PROVENANCE_INCOMPLETE") throw error;
    fail("PROVENANCE_INCOMPLETE");
  }
}

/** @param {{signal: AbortSignal; code: "cancel" | "timeout"} | undefined} abort */
async function createCurrentCandidateUnchecked(abort) {
  checkAbort(abort);
  const captured = await captureAnchors("BUILD_INPUT_INVALID");
  const specFixture = await captureRepositoryFile(captured.root, FIXTURE_PATH, "BUILD_INPUT_INVALID");
  validateBootstrapSemantics(captured.anchors);
  const manifest = validateExportManifest(anchorJson(captured.anchors, EXPORT_MANIFEST_PATH, "BUILD_INPUT_INVALID"));
  const packageJson = validateSdkPackage(anchorJson(captured.anchors, SDK_PACKAGE_PATH, "BUILD_INPUT_INVALID"), manifest);
  const sourceRevision = readGitRevision(captured.root);
  const sourceTree = readSdkSourceTree(captured.root, sourceRevision);
  const filesystemPaths = await walkSdkSourceSet(captured.root);
  if (!sameStringSet(sourceTree.map((row) => row.path), filesystemPaths) ||
    readGitRevision(captured.root) !== sourceRevision) {
    fail("PROVENANCE_INCOMPLETE");
  }
  const sourceCaptures = await captureSdkSources(captured.root, filesystemPaths);
  const exportManifestAnchor = captured.anchors.get(EXPORT_MANIFEST_PATH);
  const packageManifestAnchor = captured.anchors.get(SDK_PACKAGE_PATH);
  const packageInfoAnchor = captured.anchors.get(PACKAGE_INFO_PATH);
  const functionP0Anchor = captured.anchors.get(FUNCTION_P0_PATH);
  const modelP0Anchor = captured.anchors.get(MODEL_P0_PATH);
  const sessionP0Anchor = captured.anchors.get(SESSION_P0_PATH);
  const appDataP0Anchor = captured.anchors.get(APP_DATA_P0_PATH);
  const agentP0Anchor = captured.anchors.get(AGENT_P0_PATH);
  const toolP0Anchor = captured.anchors.get(TOOL_P0_PATH);
  const permissionsP0Anchor = captured.anchors.get(PERMISSIONS_P0_PATH);
  const testingP0Anchor = captured.anchors.get(TESTING_P0_PATH);
  const hostTauriP0Anchor = captured.anchors.get(HOST_TAURI_VALUE_PATH);
  if (!exportManifestAnchor || !packageManifestAnchor || !packageInfoAnchor || !functionP0Anchor || !modelP0Anchor || !sessionP0Anchor || !appDataP0Anchor || !agentP0Anchor || !toolP0Anchor || !permissionsP0Anchor || !testingP0Anchor || !hostTauriP0Anchor) fail("PROVENANCE_INCOMPLETE");
  const plan = createEntrypointPlan({
    exportManifestBytes: exportManifestAnchor.bytes,
    packageManifestBytes: packageManifestAnchor.bytes,
    sourceBindings: [
      {
        specifier: PACKAGE_NAME,
        ownerItem: "ITEM-01",
        path: PACKAGE_INFO_PATH,
        sourceBytes: packageInfoAnchor.bytes,
      },
      {
        specifier: FUNCTION_SPECIFIER,
        ownerItem: "ITEM-05",
        path: FUNCTION_P0_PATH,
        sourceBytes: functionP0Anchor.bytes,
      },
      {
        specifier: MODEL_SPECIFIER,
        ownerItem: "ITEM-03",
        path: MODEL_P0_PATH,
        sourceBytes: modelP0Anchor.bytes,
      },
      {
        specifier: SESSION_SPECIFIER,
        ownerItem: "ITEM-04",
        path: SESSION_P0_PATH,
        sourceBytes: sessionP0Anchor.bytes,
      },
      {
        specifier: APP_DATA_SPECIFIER,
        ownerItem: "ITEM-27",
        path: APP_DATA_P0_PATH,
        sourceBytes: appDataP0Anchor.bytes,
      },
      {
        specifier: AGENT_SPECIFIER,
        ownerItem: "ITEM-08",
        path: AGENT_P0_PATH,
        sourceBytes: agentP0Anchor.bytes,
      },
      {
        specifier: TOOL_SPECIFIER,
        ownerItem: "ITEM-14",
        path: TOOL_P0_PATH,
        sourceBytes: toolP0Anchor.bytes,
      },
      {
        specifier: PERMISSIONS_SPECIFIER,
        ownerItem: "ITEM-12",
        path: PERMISSIONS_P0_PATH,
        sourceBytes: permissionsP0Anchor.bytes,
      },
      {
        specifier: TESTING_SPECIFIER,
        ownerItem: "ITEM-01",
        path: TESTING_P0_PATH,
        sourceBytes: testingP0Anchor.bytes,
      },
      {
        specifier: HOST_TAURI_SPECIFIER,
        ownerItem: "ITEM-01",
        path: HOST_TAURI_VALUE_PATH,
        sourceBytes: hostTauriP0Anchor.bytes,
      },
    ],
  });
  if (!plan || plan.entries.length !== 21 || plan.entries.filter((entry) => entry.state === "implemented").length !== 10 ||
    plan.entries[0]?.specifier !== PACKAGE_NAME || plan.entries[0]?.state !== "implemented" ||
    plan.entries.some((entry) => entry.state === "implemented" &&
      entry.specifier !== PACKAGE_NAME && entry.specifier !== FUNCTION_SPECIFIER && entry.specifier !== MODEL_SPECIFIER && entry.specifier !== SESSION_SPECIFIER && entry.specifier !== APP_DATA_SPECIFIER && entry.specifier !== AGENT_SPECIFIER && entry.specifier !== TOOL_SPECIFIER && entry.specifier !== PERMISSIONS_SPECIFIER && entry.specifier !== TESTING_SPECIFIER && entry.specifier !== HOST_TAURI_SPECIFIER) ||
    plan.entries.some((entry) => entry.specifier === FUNCTION_SPECIFIER && entry.state !== "implemented") ||
    plan.entries.some((entry) => entry.specifier === MODEL_SPECIFIER && entry.state !== "implemented") ||
    plan.entries.some((entry) => entry.specifier === SESSION_SPECIFIER && entry.state !== "implemented") ||
    plan.entries.some((entry) => entry.specifier === APP_DATA_SPECIFIER && entry.state !== "implemented") ||
    plan.entries.some((entry) => entry.specifier === AGENT_SPECIFIER && entry.state !== "implemented") ||
    plan.entries.some((entry) => entry.specifier === TOOL_SPECIFIER && entry.state !== "implemented") ||
    plan.entries.some((entry) => entry.specifier === PERMISSIONS_SPECIFIER && entry.state !== "implemented") ||
    plan.entries.some((entry) => entry.specifier === TESTING_SPECIFIER && entry.state !== "implemented") ||
    plan.entries.some((entry) => entry.specifier === HOST_TAURI_SPECIFIER && entry.state !== "implemented")) {
    fail("PROVENANCE_INCOMPLETE");
  }
  checkAbort(abort);
  let tmp;
  /** @type {Map<string, Buffer>} */
  let generatedSources = new Map();
  try {
    const canonicalTemporary = await realpath(tmpdir());
    tmp = await mkdtemp(join(canonicalTemporary, "prologue-entrypoints-"));
    const receipt = await emitEntrypoints({
      plan,
      repositoryRoot: captured.root,
      scratchRoot: tmp,
      ...(abort === undefined ? {} : { abort: { signal: abort.signal, code: abort.code === "cancel" ? "ENTRYPOINT_EMIT_CANCELLED" : "ENTRYPOINT_EMIT_TIMEOUT" } }),
    });
    if (receipt.status !== "passed" || receipt.outcome !== "emitted" || receipt.files.length !== 21) fail("PROVENANCE_INCOMPLETE");
    const emittedRootComponents = await captureComponentSnapshot(parse(tmp).root, tmp, "PROVENANCE_INCOMPLETE");
    const expectedEmittedRoot = emittedRootComponents.at(-1);
    if (!expectedEmittedRoot) fail("PROVENANCE_INCOMPLETE");
    for (const file of receipt.files) {
      if (!isSafeRelativeRef(file.path) || !isDigest(file.digest)) fail("PROVENANCE_INCOMPLETE");
      const emitted = await captureRepositoryFile(tmp, `entrypoints/${file.path}`, "PROVENANCE_INCOMPLETE");
      const capturedEmittedRoot = emitted.components[0];
      if (!capturedEmittedRoot || !sameObservableIdentity(capturedEmittedRoot, expectedEmittedRoot)) fail("PROVENANCE_INCOMPLETE");
      const bytes = emitted.bytes;
      if (sha256(bytes) !== file.digest) fail("PROVENANCE_INCOMPLETE");
      generatedSources.set(file.path, bytes);
    }
    const finalEmittedRootComponents = await captureComponentSnapshot(parse(tmp).root, tmp, "PROVENANCE_INCOMPLETE");
    if (!sameComponentSnapshot(emittedRootComponents, finalEmittedRootComponents)) fail("PROVENANCE_INCOMPLETE");
    assertGeneratedSourceSet(plan, generatedSources);
    checkAbort(abort);
  } catch (error) {
    if (issuedCode(error, "") === "STAGING_INCOMPLETE") throw error;
    fail("PROVENANCE_INCOMPLETE");
  } finally {
    if (tmp !== undefined) await cleanupEmitterScratch(tmp);
  }
  const publicOutputs = await compileCandidate(
    plan,
    generatedSources,
    packageInfoAnchor.bytes,
    functionP0Anchor.bytes,
    modelP0Anchor.bytes,
    sessionP0Anchor.bytes,
    appDataP0Anchor.bytes,
    agentP0Anchor.bytes,
    toolP0Anchor.bytes,
    permissionsP0Anchor.bytes,
    testingP0Anchor.bytes,
    hostTauriP0Anchor.bytes,
    packageManifestAnchor.bytes,
  );
  if (publicOutputs.size !== 62) fail("PROVENANCE_INCOMPLETE");
  const privateCompilation = await compilePrivateRuntime(sourceCaptures, packageManifestAnchor.bytes);
  if ([...privateCompilation.outputs.keys()].some((path) => publicOutputs.has(path))) {
    fail("PROVENANCE_INCOMPLETE");
  }
  const buildIdentity = createBuildInput(captured.anchors, packageJson.version, sourceRevision, {
    sourceTree,
    sources: sourceCaptures,
    typeScriptLibraries: privateCompilation.typeScriptLibraries,
    tauriInputs: privateCompilation.tauriInputs,
  });
  checkAbort(abort);
  let apiReport;
  try {
    apiReport = await buildCurrentApiSurface({ repositoryRoot: captured.root });
  } catch {
    fail("PROVENANCE_INCOMPLETE");
  }
  verifyApiCrossBinding(plan, apiReport, publicOutputs);
  const spec = validateCleanConsumerSpec(
    parseJson(decodeUtf8(specFixture.bytes, "BUILD_INPUT_INVALID"), "BUILD_INPUT_INVALID"),
    plan,
  );
  /** @type {Map<string, Buffer>} */
  const packageFiles = new Map();
  packageFiles.set("package/package.json", Buffer.from(`${canonicalJson(packageJson)}\n`, "utf8"));
  for (const [path, bytes] of publicOutputs) packageFiles.set(`package/dist/${path}`, Buffer.from(bytes));
  for (const [path, bytes] of privateCompilation.outputs) {
    const packagePath = `package/dist/${path}`;
    if (packageFiles.has(packagePath)) fail("PROVENANCE_INCOMPLETE");
    packageFiles.set(packagePath, Buffer.from(bytes));
  }
  if (packageFiles.size !== PACKAGE_FILE_COUNT) fail("PROVENANCE_INCOMPLETE");
  const privateInputWindow = {
    root: captured.root,
    sourceRevision,
    sourceTree,
    filesystemPaths,
    sources: sourceCaptures,
    typeScriptLibraryRoot: privateCompilation.typeScriptLibraryRoot,
    typeScriptLibraries: privateCompilation.typeScriptLibraries,
    tauriLinkedRoot: privateCompilation.tauriLinkedRoot,
    tauriPackageRoot: privateCompilation.tauriPackageRoot,
    tauriInputs: privateCompilation.tauriInputs,
  };
  await verifyPrivateInputWindow(privateInputWindow);
  await verifyAnchorWindow({ ...captured, specFixture });
  return {
    root: captured.root,
    anchors: captured.anchors,
    specFixture,
    packageJson,
    plan,
    apiReport,
    spec,
    packageFiles,
    buildInput: buildIdentity.buildInput,
    buildInputDigest: buildIdentity.buildInputDigest,
    privateInputWindow,
    privateCanonicalization: privateCompilation.canonicalization,
  };
}

/**
 * Reconstruct the source-owned candidate without creating durable RC output.
 * Release inspection uses this exact seam to reject staging made from another
 * revision rather than trusting a marker.
 * @param {{signal: AbortSignal; code: "cancel" | "timeout"} | undefined} [abort]
 */
export async function prepareCurrentCandidate(abort) {
  try {
    return await createCurrentCandidateUnchecked(abort);
  } catch (error) {
    throw new BuildError(issuedCode(error, "PROVENANCE_INCOMPLETE"));
  }
}

/** @param {unknown} report @param {string} tarballDigest */
function validateIntegrityReport(report, tarballDigest) {
  assertExactKeys(report, ["schemaVersion", "tarballDigest", "passed", "truncated", "findings"], "PROVENANCE_INCOMPLETE");
  if (report.schemaVersion !== 1 || report.tarballDigest !== tarballDigest || report.passed !== true || report.truncated !== false ||
    !Array.isArray(report.findings) || report.findings.length !== 0) {
    fail("PROVENANCE_INCOMPLETE");
  }
  return sha256(canonicalJson(report));
}

/** @param {CurrentCandidate} candidate @param {Buffer} tarballBytes @param {PackageIntegrityReport} integrityReport */
export function deriveRcArtifacts(candidate, tarballBytes, integrityReport) {
  try {
    if (!candidate || !(tarballBytes instanceof Uint8Array)) fail("PROVENANCE_INCOMPLETE");
    const tarball = Buffer.from(tarballBytes);
    const tarballDigest = sha256(tarball);
    const firstEntrypointPlanBytes = Buffer.from(canonicalJson(candidate.plan), "utf8");
    const entrypointPlanBytes = Buffer.from(canonicalJson(candidate.plan), "utf8");
    if (!firstEntrypointPlanBytes.equals(entrypointPlanBytes) || entrypointPlanBytes.length > MAX_ENTRYPOINT_PLAN_BYTES) {
      fail("PROVENANCE_INCOMPLETE");
    }
    const entrypointPlanRef = sha256(entrypointPlanBytes);
    const firstApiSurfaceReportBytes = Buffer.from(canonicalJson(candidate.apiReport), "utf8");
    const apiSurfaceReportBytes = Buffer.from(canonicalJson(candidate.apiReport), "utf8");
    if (!firstApiSurfaceReportBytes.equals(apiSurfaceReportBytes) || apiSurfaceReportBytes.length > MAX_API_SURFACE_REPORT_BYTES) {
      fail("PROVENANCE_INCOMPLETE");
    }
    const parsedApiSurfaceReport = parseApiSurfaceReport(Uint8Array.from(apiSurfaceReportBytes));
    if (canonicalJson(parsedApiSurfaceReport) !== apiSurfaceReportBytes.toString("utf8")) fail("PROVENANCE_INCOMPLETE");
    const apiSurfaceReportRef = sha256(apiSurfaceReportBytes);
    const integrityReportDigest = validateIntegrityReport(integrityReport, tarballDigest);
    const files = [...candidate.packageFiles.entries()]
      .map(([path, bytes]) => {
        if (!path.startsWith("package/") || !isSafeRelativeRef(path.slice("package/".length))) fail("PROVENANCE_INCOMPLETE");
        return { path: path.slice("package/".length), digest: sha256(bytes) };
      })
      .sort((left, right) => compareText(left.path, right.path));
    if (new Set(files.map((file) => file.path)).size !== files.length) fail("PROVENANCE_INCOMPLETE");
    const sbom = {
      schemaVersion: 1,
      packageName: PACKAGE_NAME,
      packageVersion: candidate.packageJson.version,
      sourceRevision: candidate.buildInput.sourceRevision,
      buildInputDigest: candidate.buildInputDigest,
      sourceInputDigests: candidate.buildInput.sourceInputDigests,
      toolchainDigest: candidate.buildInput.toolchainDigest,
      entrypointPlanDigest: candidate.plan.planDigest,
      declarationGraphDigest: candidate.apiReport.declarationGraphDigest,
      apiReportDigest: candidate.apiReport.digest,
      integrityReportDigest,
      tarballDigest,
      files,
    };
    const sbomBytes = Buffer.from(`${canonicalJson(sbom)}\n`, "utf8");
    const sbomDigest = sha256(sbomBytes);
    const buildManifest = createBuildManifestUnchecked({
      schemaVersion: 2,
      packageName: PACKAGE_NAME,
      packageVersion: candidate.packageJson.version,
      sourceRevision: candidate.buildInput.sourceRevision,
      toolchainDigest: candidate.buildInput.toolchainDigest,
      entrypointPlanDigest: candidate.plan.planDigest,
      declarationGraphDigest: candidate.apiReport.declarationGraphDigest,
      apiReportDigest: candidate.apiReport.digest,
      integrityReportDigest,
      tarballDigest,
      sbomRef: sbomDigest,
    });
    const buildManifestBytes = Buffer.from(`${canonicalJson(buildManifest)}\n`, "utf8");
    const buildManifestDigest = sha256(buildManifestBytes);
    const recipe = createCleanConsumerRecipe(candidate.plan, candidate.apiReport, buildManifest, tarballDigest, candidate.spec);
    if (recipe.candidate.buildManifestDigest !== buildManifestDigest) fail("PROVENANCE_INCOMPLETE");
    const recipeBytes = Buffer.from(`${canonicalJson(recipe)}\n`, "utf8");
    const cleanConsumerRecipeDigest = sha256(recipeBytes);
    const rcCandidateLocator = {
      schemaVersion: 1,
      packageName: PACKAGE_NAME,
      packageVersion: candidate.packageJson.version,
      artifacts: {
        apiSurfaceReport: {
          path: "api-surface-report.json",
          byteDigest: apiSurfaceReportRef,
          reportDigest: candidate.apiReport.digest,
        },
        buildManifest: { path: "build-manifest.json", byteDigest: buildManifestDigest },
        cleanConsumerRecipe: { path: "clean-consumer-recipe.json", byteDigest: cleanConsumerRecipeDigest },
        entrypointPlan: {
          path: "entrypoint-plan.json",
          byteDigest: entrypointPlanRef,
          planDigest: candidate.plan.planDigest,
        },
        sbom: { path: "sbom.json", byteDigest: sbomDigest },
        tarball: { path: `prologue-sdk-${candidate.packageJson.version}.tgz`, byteDigest: tarballDigest },
      },
    };
    const rcCandidateLocatorBytes = Buffer.from(`${canonicalJson(rcCandidateLocator)}\n`, "utf8");
    if (rcCandidateLocatorBytes.length > MAX_CANDIDATE_LOCATOR_BYTES) fail("PROVENANCE_INCOMPLETE");
    const rcCandidateLocatorRef = sha256(rcCandidateLocatorBytes);
    const verifiedMarker = {
      schemaVersion: 2,
      state: "verified",
      tarballDigest,
      sbomDigest,
      buildManifestDigest,
      cleanConsumerRecipeDigest,
      entrypointPlanRef,
      apiSurfaceReportRef,
      rcCandidateLocatorRef,
    };
    return {
      tarballBytes: tarball,
      tarballDigest,
      integrityReportDigest,
      sbom,
      sbomBytes,
      sbomDigest,
      buildManifest,
      buildManifestBytes,
      buildManifestDigest,
      entrypointPlanBytes,
      entrypointPlanRef,
      apiSurfaceReportBytes,
      apiSurfaceReportRef,
      recipe,
      recipeBytes,
      cleanConsumerRecipeDigest,
      rcCandidateLocator,
      rcCandidateLocatorBytes,
      rcCandidateLocatorRef,
      verifiedMarker,
      verifiedMarkerBytes: Buffer.from(`${canonicalJson(verifiedMarker)}\n`, "utf8"),
    };
  } catch (error) {
    throw new BuildError(issuedCode(error, "PROVENANCE_INCOMPLETE"));
  }
}

/** @param {string} componentRoot @param {string} stagingRoot @param {string} name @param {Buffer} expected @returns {Promise<CapturedFile>} */
async function verifyStagedBytes(componentRoot, stagingRoot, name, expected) {
  if (!isSafeRelativeRef(name) || name.includes("/")) fail("STAGING_INCOMPLETE");
  const path = resolve(stagingRoot, name);
  if (!isStrictlyContainedBy(stagingRoot, path)) fail("STAGING_INCOMPLETE");
  try {
    const beforeComponents = await captureComponentSnapshot(componentRoot, path, "STAGING_INCOMPLETE");
    const before = beforeComponents.at(-1);
    if (!before || before.kind !== "file" || before.size !== BigInt(expected.length) || await realpath(path) !== path) {
      fail("STAGING_INCOMPLETE");
    }
    const bytes = await readBoundFile(path, before, "STAGING_INCOMPLETE");
    const afterComponents = await captureComponentSnapshot(componentRoot, path, "STAGING_INCOMPLETE");
    const after = afterComponents.at(-1);
    if (!after || after.kind !== "file" || !bytes.equals(expected) || !sameObservableIdentity(before, after) ||
      !sameComponentSnapshot(beforeComponents, afterComponents) || await realpath(path) !== path) {
      fail("STAGING_INCOMPLETE");
    }
    return { path: name, bytes, digest: sha256(bytes), identity: after, components: afterComponents };
  } catch (error) {
    if (issuedCode(error, "") === "STAGING_INCOMPLETE") throw error;
    fail("STAGING_INCOMPLETE");
  }
}

/** @param {string} componentRoot @param {string} stagingRoot @param {string} name @param {Buffer} expected */
async function verifyPrecommitArtifact(componentRoot, stagingRoot, name, expected) {
  try {
    await verifyStagedBytes(componentRoot, stagingRoot, name, expected);
  } catch {
    fail("PROVENANCE_INCOMPLETE");
  }
}

/** @param {CapturedFile} before @param {CapturedFile} after @param {boolean} includeComponents @param {boolean} [allowDirectoryMetadataDrift] */
function assertPersistentStagedFile(before, after, includeComponents, allowDirectoryMetadataDrift = false) {
  const componentsMatch = allowDirectoryMetadataDrift
    ? samePersistentComponentIdentity(before.components, after.components)
    : sameComponentSnapshot(before.components, after.components);
  if (before.path !== after.path || before.digest !== after.digest || !before.bytes.equals(after.bytes) ||
    !sameObservableIdentity(before.identity, after.identity) ||
    (includeComponents && !componentsMatch)) fail("STAGING_INCOMPLETE");
}

/** @param {string} componentRoot @param {string} stagingRoot @param {Buffer} expected */
async function verifyDurableBuildManifest(componentRoot, stagingRoot, expected) {
  const path = resolve(stagingRoot, "build-manifest.json");
  try {
    const beforeComponents = await captureComponentSnapshot(componentRoot, path, "PROVENANCE_INCOMPLETE");
    const before = beforeComponents.at(-1);
    if (!before || before.kind !== "file" || await realpath(path) !== path) fail("PROVENANCE_INCOMPLETE");
    const bytes = await readBoundFile(path, before, "PROVENANCE_INCOMPLETE");
    const value = parseJson(decodeUtf8(bytes, "PROVENANCE_INCOMPLETE"), "PROVENANCE_INCOMPLETE");
    const manifest = createBuildManifestUnchecked(value);
    if (!bytes.equals(expected) || `${canonicalJson(manifest)}\n` !== bytes.toString("utf8")) fail("PROVENANCE_INCOMPLETE");
    const afterComponents = await captureComponentSnapshot(componentRoot, path, "PROVENANCE_INCOMPLETE");
    const after = afterComponents.at(-1);
    if (!after || after.kind !== "file" || !sameObservableIdentity(before, after) ||
      !sameComponentSnapshot(beforeComponents, afterComponents) || await realpath(path) !== path) fail("PROVENANCE_INCOMPLETE");
  } catch (error) {
    if (issuedCode(error, "") === "PROVENANCE_INCOMPLETE") throw error;
    fail("PROVENANCE_INCOMPLETE");
  }
}

/** @param {string} componentRoot @param {string} stagingRoot @param {readonly string[]} expectedNames */
async function verifyExactStagingLayout(componentRoot, stagingRoot, expectedNames) {
  try {
    const beforeComponents = await captureComponentSnapshot(componentRoot, stagingRoot, "STAGING_INCOMPLETE");
    const entries = await readdir(stagingRoot, { withFileTypes: true });
    entries.sort((left, right) => compareText(left.name, right.name));
    const expected = [...expectedNames].sort(compareText);
    if (entries.length !== expected.length || entries.some((entry, index) => entry.name !== expected[index] ||
      !entry.isFile() || entry.isSymbolicLink())) fail("STAGING_INCOMPLETE");
    for (const entry of entries) {
      const path = resolve(stagingRoot, entry.name);
      const components = await captureComponentSnapshot(componentRoot, path, "STAGING_INCOMPLETE");
      const leaf = components.at(-1);
      if (!leaf || leaf.kind !== "file" || await realpath(path) !== path) fail("STAGING_INCOMPLETE");
    }
    const afterComponents = await captureComponentSnapshot(componentRoot, stagingRoot, "STAGING_INCOMPLETE");
    if (!sameComponentSnapshot(beforeComponents, afterComponents)) fail("STAGING_INCOMPLETE");
  } catch (error) {
    if (issuedCode(error, "") === "STAGING_INCOMPLETE") throw error;
    fail("STAGING_INCOMPLETE");
  }
}

/** @param {string} point @param {{faultAt: string | undefined}} options */
function maybeFault(point, options) {
  if (options.faultAt === point) fail("STAGING_INCOMPLETE");
}

/** @param {unknown} rawOptions @param {string | undefined} [artifactMutation] */
async function buildSdkRcUnchecked(rawOptions, artifactMutation) {
  const options = parseBuildOptions(rawOptions);
  const scratchRoot = await validateExternalScratchRoot(options.scratchRoot);
  const candidate = await createCurrentCandidateUnchecked(options.abort);
  const stagingParent = await ensureDirectory(scratchRoot, "staging");
  const stagingRoot = resolve(stagingParent, options.buildId);
  if (!isStrictlyContainedBy(stagingParent, stagingRoot)) fail("STAGING_INCOMPLETE");
  try {
    await mkdir(stagingRoot, { mode: 0o700 });
  } catch {
    fail("STAGING_INCOMPLETE");
  }
  let incompleteWritten = false;
  try {
    await writeDurableJson(stagingRoot, "INCOMPLETE", { schemaVersion: 1, state: "building" });
    incompleteWritten = true;
    maybeFault("after-incomplete", options);
    checkAbort(options.abort);
    const tarballBytes = packFiles(candidate.packageFiles);
    if (!tarballBytes.equals(packFiles(candidate.packageFiles))) fail("BUILD_NON_DETERMINISTIC");
    maybeFault("after-compile", options);
    checkAbort(options.abort);
    const tarballName = `prologue-sdk-${candidate.packageJson.version}.tgz`;
    const tarballPath = await writeDurableFile(stagingRoot, tarballName, tarballBytes);
    maybeFault("after-tarball", options);
    checkAbort(options.abort);
    let integrityReport;
    try {
      integrityReport = await inspectPackage({
        tarballPath,
        vendorRegistryPath: join(candidate.root, VENDOR_PATH),
        dependencyPolicyPath: join(candidate.root, POLICY_PATH),
      });
    } catch {
      fail("PROVENANCE_INCOMPLETE");
    }
    const artifacts = deriveRcArtifacts(candidate, tarballBytes, integrityReport);
    maybeFault("after-integrity", options);
    checkAbort(options.abort);
    const sbomPath = await writeDurableFile(stagingRoot, "sbom.json", artifacts.sbomBytes);
    maybeFault("after-sbom", options);
    checkAbort(options.abort);
    const buildManifestPath = await writeDurableFile(stagingRoot, "build-manifest.json", artifacts.buildManifestBytes);
    if (artifactMutation === "missing-identity" || artifactMutation === "schema-1") {
      const mutant = { ...artifacts.buildManifest };
      if (artifactMutation === "missing-identity") delete mutant.apiReportDigest;
      else mutant.schemaVersion = 1;
      await replaceDurableFileForTest(buildManifestPath, Buffer.from(`${canonicalJson(mutant)}\n`, "utf8"));
    }
    await verifyDurableBuildManifest(scratchRoot, stagingRoot, artifacts.buildManifestBytes);
    maybeFault("after-manifest", options);
    checkAbort(options.abort);
    const entrypointPlanPath = await writeDurableFile(stagingRoot, "entrypoint-plan.json", artifacts.entrypointPlanBytes);
    if (artifactMutation === "plan-missing") {
      const { entries: _entries, ...mutant } = candidate.plan;
      await replaceDurableFileForTest(entrypointPlanPath, Buffer.from(canonicalJson(mutant), "utf8"));
    } else if (artifactMutation === "plan-extra") {
      await replaceDurableFileForTest(entrypointPlanPath, Buffer.from(canonicalJson({ ...candidate.plan, extra: true }), "utf8"));
    } else if (artifactMutation === "plan-old-schema") {
      await replaceDurableFileForTest(entrypointPlanPath, Buffer.from(canonicalJson({ ...candidate.plan, schemaVersion: 0 }), "utf8"));
    }
    await verifyPrecommitArtifact(scratchRoot, stagingRoot, "entrypoint-plan.json", artifacts.entrypointPlanBytes);
    maybeFault("after-entrypoint-plan", options);
    checkAbort(options.abort);
    const apiSurfaceReportPath = await writeDurableFile(stagingRoot, "api-surface-report.json", artifacts.apiSurfaceReportBytes);
    if (artifactMutation === "report-mixed-semantic") {
      await replaceDurableFileForTest(apiSurfaceReportPath, Buffer.from(canonicalJson({
        ...candidate.apiReport,
        entrypointPlanDigest: sha256("prologue-rc-report-mutant"),
      }), "utf8"));
    } else if (artifactMutation === "report-byte-ref") {
      await replaceDurableFileForTest(apiSurfaceReportPath, Buffer.concat([artifacts.apiSurfaceReportBytes, Buffer.from("\n", "utf8")]));
    }
    await verifyPrecommitArtifact(scratchRoot, stagingRoot, "api-surface-report.json", artifacts.apiSurfaceReportBytes);
    maybeFault("after-api-surface-report", options);
    checkAbort(options.abort);
    const cleanConsumerRecipePath = await writeDurableFile(stagingRoot, "clean-consumer-recipe.json", artifacts.recipeBytes);
    maybeFault("after-recipe", options);
    checkAbort(options.abort);
    const rcCandidateLocatorPath = await writeDurableFile(stagingRoot, "rc-candidate-locator.json", artifacts.rcCandidateLocatorBytes);
    if (artifactMutation === "locator-missing") {
      const { artifacts: _artifacts, ...mutant } = artifacts.rcCandidateLocator;
      await replaceDurableFileForTest(rcCandidateLocatorPath, Buffer.from(`${canonicalJson(mutant)}\n`, "utf8"));
    } else if (artifactMutation === "locator-extra") {
      await replaceDurableFileForTest(rcCandidateLocatorPath, Buffer.from(`${canonicalJson({
        ...artifacts.rcCandidateLocator,
        extra: true,
      })}\n`, "utf8"));
    } else if (artifactMutation === "locator-old-schema") {
      await replaceDurableFileForTest(rcCandidateLocatorPath, Buffer.from(`${canonicalJson({
        ...artifacts.rcCandidateLocator,
        schemaVersion: 0,
      })}\n`, "utf8"));
    } else if (artifactMutation === "locator-byte-ref") {
      await replaceDurableFileForTest(rcCandidateLocatorPath, Buffer.from(`${canonicalJson({
        ...artifacts.rcCandidateLocator,
        artifacts: {
          ...artifacts.rcCandidateLocator.artifacts,
          entrypointPlan: {
            ...artifacts.rcCandidateLocator.artifacts.entrypointPlan,
            byteDigest: sha256("prologue-rc-locator-mutant"),
          },
        },
      })}\n`, "utf8"));
    }
    await verifyPrecommitArtifact(scratchRoot, stagingRoot, "rc-candidate-locator.json", artifacts.rcCandidateLocatorBytes);
    maybeFault("after-candidate-locator", options);
    checkAbort(options.abort);
    await verifyPrivateInputWindow(candidate.privateInputWindow);
    await verifyAnchorWindow(candidate);
    if (readGitRevision(candidate.root) !== candidate.buildInput.sourceRevision) fail("PROVENANCE_INCOMPLETE");
    const stagedBeforeVerified = new Map([
      [tarballName, await verifyStagedBytes(scratchRoot, stagingRoot, tarballName, artifacts.tarballBytes)],
      ["sbom.json", await verifyStagedBytes(scratchRoot, stagingRoot, "sbom.json", artifacts.sbomBytes)],
      ["build-manifest.json", await verifyStagedBytes(scratchRoot, stagingRoot, "build-manifest.json", artifacts.buildManifestBytes)],
      ["entrypoint-plan.json", await verifyStagedBytes(scratchRoot, stagingRoot, "entrypoint-plan.json", artifacts.entrypointPlanBytes)],
      ["api-surface-report.json", await verifyStagedBytes(scratchRoot, stagingRoot, "api-surface-report.json", artifacts.apiSurfaceReportBytes)],
      ["clean-consumer-recipe.json", await verifyStagedBytes(scratchRoot, stagingRoot, "clean-consumer-recipe.json", artifacts.recipeBytes)],
      ["rc-candidate-locator.json", await verifyStagedBytes(scratchRoot, stagingRoot, "rc-candidate-locator.json", artifacts.rcCandidateLocatorBytes)],
    ]);
    // This is the visible commit. A later abort does not reverse verified
    // bytes; release inspection still has to re-prove all bindings.
    const verifiedPath = await writeDurableFile(stagingRoot, "VERIFIED", artifacts.verifiedMarkerBytes);
    const expectedStaged = new Map([
      [tarballName, artifacts.tarballBytes],
      ["sbom.json", artifacts.sbomBytes],
      ["build-manifest.json", artifacts.buildManifestBytes],
      ["entrypoint-plan.json", artifacts.entrypointPlanBytes],
      ["api-surface-report.json", artifacts.apiSurfaceReportBytes],
      ["clean-consumer-recipe.json", artifacts.recipeBytes],
      ["rc-candidate-locator.json", artifacts.rcCandidateLocatorBytes],
      ["VERIFIED", artifacts.verifiedMarkerBytes],
    ]);
    /** @type {Map<string, CapturedFile>} */
    const afterVerified = new Map();
    for (const [name, expected] of expectedStaged) {
      const captured = await verifyStagedBytes(scratchRoot, stagingRoot, name, expected);
      const before = stagedBeforeVerified.get(name);
      if (before) assertPersistentStagedFile(before, captured, true, true);
      afterVerified.set(name, captured);
    }
    // Re-read the complete committed set without intervening writes. This
    // makes a same-byte inode, component, or alias swap observable before the
    // INCOMPLETE fence is removed.
    for (const [name, expected] of expectedStaged) {
      const previous = afterVerified.get(name);
      const captured = await verifyStagedBytes(scratchRoot, stagingRoot, name, expected);
      if (!previous) fail("STAGING_INCOMPLETE");
      assertPersistentStagedFile(previous, captured, true);
    }
    await verifyExactStagingLayout(scratchRoot, stagingRoot, ["INCOMPLETE", ...expectedStaged.keys()]);
    await removeDurableFile(join(stagingRoot, "INCOMPLETE"));
    await verifyExactStagingLayout(scratchRoot, stagingRoot, [...expectedStaged.keys()]);
    for (const [name, expected] of expectedStaged) {
      const previous = afterVerified.get(name);
      const captured = await verifyStagedBytes(scratchRoot, stagingRoot, name, expected);
      if (!previous) fail("STAGING_INCOMPLETE");
      assertPersistentStagedFile(previous, captured, true, true);
    }
    await verifyExactStagingLayout(scratchRoot, stagingRoot, [...expectedStaged.keys()]);
    return {
      schemaVersion: 2,
      status: "verified",
      buildId: options.buildId,
      stagingRoot,
      tarballPath,
      tarballDigest: artifacts.tarballDigest,
      sbomPath,
      sbomDigest: artifacts.sbomDigest,
      buildManifestPath,
      buildManifest: artifacts.buildManifest,
      buildManifestDigest: artifacts.buildManifestDigest,
      entrypointPlanPath,
      entrypointPlanRef: artifacts.entrypointPlanRef,
      apiSurfaceReportPath,
      apiSurfaceReportRef: artifacts.apiSurfaceReportRef,
      cleanConsumerRecipePath,
      cleanConsumerRecipeDigest: artifacts.cleanConsumerRecipeDigest,
      rcCandidateLocatorPath,
      rcCandidateLocatorRef: artifacts.rcCandidateLocatorRef,
      verifiedPath,
      plan: candidate.plan,
      apiReport: candidate.apiReport,
      integrityReport,
    };
  } catch (error) {
    if (incompleteWritten && options.faultAt === undefined && issuedCode(error, "") !== "STAGING_INCOMPLETE") {
      await markFailed(stagingRoot);
    }
    throw error;
  }
}

/** @param {unknown} input */
export async function buildSdkRc(input) {
  try {
    return await buildSdkRcUnchecked(input);
  } catch (error) {
    throw new BuildError(issuedCode(error, "BUILD_INPUT_INVALID"));
  }
}

/** @param {unknown} input */
export async function buildSdkRcManifestMutationForTest(input) {
  try {
    const options = readClosedInput(input, ["scratchRoot", "buildId", "variant"], [], "BUILD_INPUT_INVALID");
    if (typeof options.scratchRoot !== "string" || typeof options.buildId !== "string" ||
      typeof options.variant !== "string" || !ARTIFACT_MUTATIONS.includes(options.variant)) fail("BUILD_INPUT_INVALID");
    return await buildSdkRcUnchecked({ scratchRoot: options.scratchRoot, buildId: options.buildId }, options.variant);
  } catch (error) {
    throw new BuildError(issuedCode(error, "BUILD_INPUT_INVALID"));
  }
}

/** @param {string[]} args */
function parseCli(args) {
  if (args.length !== 4 || args[0] !== "--scratch" || args[2] !== "--build-id" || args[1] === "" || args[3] === "") {
    fail("BUILD_INPUT_INVALID");
  }
  return { scratchRoot: args[1], buildId: args[3] };
}

/** @param {NodeJS.WriteStream} stream @param {string} bytes */
async function writeStream(stream, bytes) {
  await new Promise((resolveWrite, rejectWrite) => {
    /** @param {unknown} error */
    const settled = (error) => error === undefined || error === null ? resolveWrite(undefined) : rejectWrite(error);
    try {
      stream.write(bytes, settled);
    } catch (error) {
      rejectWrite(error);
    }
  });
}

async function main() {
  const options = parseCli(process.argv.slice(2));
  const result = await buildSdkRc(options);
  await writeStream(process.stdout, `${canonicalJson({
    status: result.status,
    buildId: result.buildId,
    tarballDigest: result.tarballDigest,
    sbomDigest: result.sbomDigest,
    buildManifestDigest: result.buildManifestDigest,
    cleanConsumerRecipeDigest: result.cleanConsumerRecipeDigest,
    entrypointPlanRef: result.entrypointPlanRef,
    apiSurfaceReportRef: result.apiSurfaceReportRef,
    rcCandidateLocatorRef: result.rcCandidateLocatorRef,
  })}\n`);
}

const isDirect = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
  main().catch(async (error) => {
    const code = error instanceof BuildError
      ? /** @type {{code: string}} */ (/** @type {unknown} */ (error)).code
      : "STAGING_INCOMPLETE";
    try {
      await writeStream(process.stderr, `${code}\n`);
    } catch {
      // A broken output stream must still leave the process non-successful.
    }
    process.exitCode = 1;
  });
}
