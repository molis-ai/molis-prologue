#!/usr/bin/env node
// @ts-check

/**
 * Non-publishing RC staging inspection and version fencing.  The builder is
 * the only artifact producer; this module re-proves its current candidate
 * before allowing a one-way authorization fence to advance.
 */

import {
  lstat,
  mkdir,
  open,
  readdir,
  realpath,
  rename,
  rmdir,
  unlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { inspectPackage } from "./check-package-integrity.mjs";
import { parseApiSurfaceReport } from "./generate-api-report.mjs";
import {
  canonicalJson,
  deriveRcArtifacts,
  packFiles,
  prepareCurrentCandidate,
  sha256,
} from "./build-sdk-rc.mjs";

/** @typedef {"held" | "publish_authorized" | "released" | "quarantined"} LeaseState */
/**
 * @typedef {{
 *   schemaVersion: 2;
 *   packageName: "@prologue/sdk";
 *   packageVersion: string;
 *   tarballDigest: string;
 *   sbomDigest: string;
 *   buildManifestDigest: string;
 *   cleanConsumerRecipeDigest: string;
 *   buildId: string;
 *   holderId: string;
 *   state: LeaseState;
 *   fence: number;
 *   leaseDigest: string;
 * }} LeaseRecord
 */
/**
 * @typedef {{
 *   schemaVersion: 2;
 *   packageName: "@prologue/sdk";
 *   packageVersion: string;
 *   sourceRevision: string;
 *   toolchainDigest: string;
 *   entrypointPlanDigest: string;
 *   declarationGraphDigest: string;
 *   apiReportDigest: string;
 *   integrityReportDigest: string;
 *   tarballDigest: string;
 *   sbomRef: string;
 * }} BuildManifest
 */
/** @typedef {{schemaVersion: 2; state: "verified"; tarballDigest: string; sbomDigest: string; buildManifestDigest: string; cleanConsumerRecipeDigest: string; entrypointPlanRef: string; apiSurfaceReportRef: string; rcCandidateLocatorRef: string}} VerifiedMarker */
/** @typedef {{state: "missing" | "failed" | "quarantined"; publishable: false; eligibleForAuthorization: false; reason: "missing" | "incomplete" | "failed" | "corrupt" | "tampered"}} NonPublishableInspection */
/** @typedef {{state: "verified"; publishable: false; eligibleForAuthorization: true; reason: "verified"; buildId: string; packageVersion: string; tarballDigest: string; sbomDigest: string; buildManifestDigest: string; cleanConsumerRecipeDigest: string; entrypointPlanRef: string; apiSurfaceReportRef: string; rcCandidateLocatorRef: string}} VerifiedInspection */
/** @typedef {NonPublishableInspection | VerifiedInspection} StagingInspection */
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
/** @typedef {{path: string; bytes: Buffer; identity: ObservableIdentity; components: readonly ObservableIdentity[]}} CapturedRegularFile */

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const PACKAGE_NAME = "@prologue/sdk";
const LEASE_NAMESPACE = "prologue-sdk";
const SAFE_REF = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/u;
const DIGEST = /^sha256:[a-f0-9]{64}$/u;
const SOURCE_REVISION = /^[0-9a-f]{40,64}$/u;
const RELEASE_CODES = new Set([
  "PROVENANCE_INCOMPLETE",
  "RELEASE_VERSION_CONFLICT",
  "STAGING_INCOMPLETE",
]);
const POLICY_PATH = "packages/sdk/test/fixtures/item-01/package-integrity-policy.v1.json";
const VENDOR_PATH = "docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md";
const STAGING_MARKER_KEYS = Object.freeze([
  "buildManifestDigest",
  "cleanConsumerRecipeDigest",
  "entrypointPlanRef",
  "apiSurfaceReportRef",
  "rcCandidateLocatorRef",
  "sbomDigest",
  "schemaVersion",
  "state",
  "tarballDigest",
]);
const LEASE_KEYS = Object.freeze([
  "buildId",
  "buildManifestDigest",
  "cleanConsumerRecipeDigest",
  "fence",
  "holderId",
  "leaseDigest",
  "packageName",
  "packageVersion",
  "sbomDigest",
  "schemaVersion",
  "state",
  "tarballDigest",
]);
const LEASE_STATES = new Set(["held", "publish_authorized", "released", "quarantined"]);

/** @type {WeakMap<Error, string>} */
const ISSUED_ERRORS = new WeakMap();

export class ReleaseError extends Error {
  /** @param {unknown} candidate */
  constructor(candidate) {
    const code = typeof candidate === "string" && RELEASE_CODES.has(candidate)
      ? candidate
      : "STAGING_INCOMPLETE";
    super(code);
    Object.defineProperty(this, "name", { configurable: true, enumerable: false, value: "ReleaseError" });
    Object.defineProperty(this, "stack", { configurable: true, enumerable: false, value: `ReleaseError: ${code}` });
    Object.defineProperty(this, "code", { configurable: true, enumerable: true, value: code });
    Object.defineProperty(this, "retryable", { configurable: true, enumerable: true, value: code === "RELEASE_VERSION_CONFLICT" });
  }
}

/** @param {string} code @returns {never} */
function fail(code) {
  const error = new ReleaseError(code);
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
    // Hostile errors must not choose an error wire code.
  }
  return fallback;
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
function closedInput(value, required, optional, code) {
  if (!isPlainObject(value)) fail(code);
  /** @type {(string | symbol)[]} */
  let keys;
  try {
    keys = Reflect.ownKeys(value);
  } catch {
    fail(code);
  }
  const allowed = new Set([...required, ...optional]);
  if (keys.some((key) => typeof key !== "string" || !allowed.has(key)) || required.some((key) => !keys.includes(key))) fail(code);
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

/** @param {unknown} value @param {string} code */
function requireSafeRef(value, code) {
  if (typeof value !== "string" || !SAFE_REF.test(value) || value === "." || value === "..") fail(code);
  return value;
}

/** @param {unknown} value @param {string} code */
function requireDigest(value, code) {
  if (typeof value !== "string" || !DIGEST.test(value)) fail(code);
  return value;
}

/** @param {string} parent @param {string} child */
function isSameOrContainedBy(parent, child) {
  const relation = relative(parent, child);
  return relation === "" || (relation !== ".." && !relation.startsWith(`..${sep}`) && !isAbsolute(relation));
}

/** @param {string} parent @param {string} child */
function isStrictlyContainedBy(parent, child) {
  return parent !== child && isSameOrContainedBy(parent, child);
}

/** @param {string} value */
function safeRelativeRef(value) {
  return value.length > 0 && !value.includes("\\") && !value.includes("\0") && !isAbsolute(value) &&
    !/^[A-Za-z]:/u.test(value) && value.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

/** @param {string} parent @param {string} name */
function safeJoin(parent, name) {
  if (!safeRelativeRef(name)) fail("STAGING_INCOMPLETE");
  const path = resolve(parent, ...name.split("/"));
  if (!isStrictlyContainedBy(parent, path)) fail("STAGING_INCOMPLETE");
  return path;
}

/** @param {unknown} error */
function isMissing(error) {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "ENOENT");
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

/** @param {string} raw */
async function normalizeTemporaryAlias(raw) {
  const lexical = resolve(tmpdir());
  let temporary;
  try {
    temporary = await realpath(lexical);
  } catch {
    fail("STAGING_INCOMPLETE");
  }
  const supplied = resolve(raw);
  return supplied === lexical || supplied.startsWith(`${lexical}${sep}`)
    ? resolve(temporary, relative(lexical, supplied))
    : supplied;
}

/** @param {unknown} raw */
async function assertExternalScratch(raw) {
  if (typeof raw !== "string" || raw.length === 0 || raw.includes("\0") || !isAbsolute(raw)) fail("STAGING_INCOMPLETE");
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
  if (scratch !== candidate || !stats.isDirectory() || stats.isSymbolicLink() || (stats.mode & 0o022n) !== 0n) fail("STAGING_INCOMPLETE");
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
    if ((entry.name !== "staging" && entry.name !== "leases") || !entry.isDirectory() || entry.isSymbolicLink()) fail("STAGING_INCOMPLETE");
    await assertNoSymlinkComponents(scratch, safeJoin(scratch, entry.name), "STAGING_INCOMPLETE");
  }
  return scratch;
}

/** @param {string} path @param {string} code */
async function lstatMaybe(path, code) {
  try {
    return await lstat(path, { bigint: true });
  } catch (error) {
    if (isMissing(error)) return undefined;
    fail(code);
  }
}

/** @param {string} root @param {string} path @param {string} code @returns {Promise<CapturedRegularFile>} */
async function readRegularFile(root, path, code) {
  let handle;
  try {
    const beforeComponents = await captureComponentSnapshot(root, path, code);
    const before = beforeComponents.at(-1);
    if (!before || before.kind !== "file" || await realpath(path) !== path) fail(code);
    handle = await open(path, "r");
    const openedBefore = await handle.stat({ bigint: true });
    if (!sameOpenedIdentity(before, openedBefore)) fail(code);
    const bytes = Buffer.from(await handle.readFile());
    const openedAfter = await handle.stat({ bigint: true });
    if (!sameIdentity(openedBefore, openedAfter) || !sameOpenedIdentity(before, openedAfter) || BigInt(bytes.length) !== openedBefore.size) {
      fail(code);
    }
    await handle.close();
    handle = undefined;
    const afterComponents = await captureComponentSnapshot(root, path, code);
    const after = afterComponents.at(-1);
    if (!after || after.kind !== "file" || !sameObservableIdentity(before, after) ||
      !sameComponentSnapshot(beforeComponents, afterComponents) || await realpath(path) !== path) fail(code);
    return { path, bytes, identity: after, components: afterComponents };
  } catch (error) {
    if (issuedCode(error, "") === code) throw error;
    fail(code);
  } finally {
    if (handle) {
      try {
        await handle.close();
      } catch {
        fail(code);
      }
    }
  }
  fail(code);
}

/** @param {CapturedRegularFile} initial @param {CapturedRegularFile} final */
function sameCapturedRegularFile(initial, final) {
  return initial.path === final.path && initial.bytes.equals(final.bytes) &&
    sameObservableIdentity(initial.identity, final.identity) &&
    sameComponentSnapshot(initial.components, final.components);
}

/** @param {Uint8Array} bytes */
function parseCanonicalJson(bytes) {
  let text;
  let value;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  try {
    return text === `${canonicalJson(value)}\n` ? value : undefined;
  } catch {
    return undefined;
  }
}

/** @param {Uint8Array} bytes @param {number} maximumBytes */
function parseCanonicalJsonDocument(bytes, maximumBytes) {
  if (bytes.byteLength > maximumBytes) return undefined;
  let text;
  let value;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  try {
    return text === canonicalJson(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** @param {unknown} rows */
function validDigestRows(rows) {
  if (!Array.isArray(rows)) return false;
  let prior = "";
  for (const row of rows) {
    if (!isPlainObject(row) || Object.keys(row).length !== 2 || typeof row.path !== "string" || !safeRelativeRef(row.path) ||
      typeof row.digest !== "string" || !DIGEST.test(row.digest) ||
      (prior !== "" && compareText(prior, row.path) >= 0)) return false;
    prior = row.path;
  }
  return true;
}

/** @param {unknown} value @returns {BuildManifest | undefined} */
function validateManifest(value) {
  try {
    assertExactKeys(value, [
      "schemaVersion", "packageName", "packageVersion", "sourceRevision", "toolchainDigest", "entrypointPlanDigest",
      "declarationGraphDigest", "apiReportDigest", "integrityReportDigest", "tarballDigest", "sbomRef",
    ], "PROVENANCE_INCOMPLETE");
    if (value.schemaVersion !== 2 || value.packageName !== PACKAGE_NAME || typeof value.packageVersion !== "string" ||
      !SAFE_REF.test(value.packageVersion) || typeof value.sourceRevision !== "string" || !SOURCE_REVISION.test(value.sourceRevision)) fail("PROVENANCE_INCOMPLETE");
    for (const key of ["toolchainDigest", "entrypointPlanDigest", "declarationGraphDigest", "apiReportDigest", "integrityReportDigest", "tarballDigest", "sbomRef"]) {
      requireDigest(value[key], "PROVENANCE_INCOMPLETE");
    }
    return /** @type {BuildManifest} */ (value);
  } catch {
    return undefined;
  }
}

/** @param {unknown} value @returns {VerifiedMarker | undefined} */
function validateMarker(value) {
  try {
    assertExactKeys(value, STAGING_MARKER_KEYS, "PROVENANCE_INCOMPLETE");
    if (value.schemaVersion !== 2 || value.state !== "verified") fail("PROVENANCE_INCOMPLETE");
    for (const key of [
      "tarballDigest", "sbomDigest", "buildManifestDigest", "cleanConsumerRecipeDigest",
      "entrypointPlanRef", "apiSurfaceReportRef", "rcCandidateLocatorRef",
    ]) requireDigest(value[key], "PROVENANCE_INCOMPLETE");
    return /** @type {VerifiedMarker} */ (value);
  } catch {
    return undefined;
  }
}

/** @param {unknown} value @param {unknown} expected */
function validateLocator(value, expected) {
  try {
    assertExactKeys(value, ["schemaVersion", "packageName", "packageVersion", "artifacts"], "PROVENANCE_INCOMPLETE");
    assertExactKeys(value.artifacts, [
      "apiSurfaceReport", "buildManifest", "cleanConsumerRecipe", "entrypointPlan", "sbom", "tarball",
    ], "PROVENANCE_INCOMPLETE");
    const artifacts = value.artifacts;
    assertExactKeys(artifacts.apiSurfaceReport, ["path", "byteDigest", "reportDigest"], "PROVENANCE_INCOMPLETE");
    assertExactKeys(artifacts.buildManifest, ["path", "byteDigest"], "PROVENANCE_INCOMPLETE");
    assertExactKeys(artifacts.cleanConsumerRecipe, ["path", "byteDigest"], "PROVENANCE_INCOMPLETE");
    assertExactKeys(artifacts.entrypointPlan, ["path", "byteDigest", "planDigest"], "PROVENANCE_INCOMPLETE");
    assertExactKeys(artifacts.sbom, ["path", "byteDigest"], "PROVENANCE_INCOMPLETE");
    assertExactKeys(artifacts.tarball, ["path", "byteDigest"], "PROVENANCE_INCOMPLETE");
    if (value.schemaVersion !== 1 || value.packageName !== PACKAGE_NAME || typeof value.packageVersion !== "string") return false;
    for (const row of Object.values(artifacts)) {
      if (!isPlainObject(row) || typeof row.path !== "string" || typeof row.byteDigest !== "string" || !DIGEST.test(row.byteDigest)) return false;
    }
    return canonicalJson(value) === canonicalJson(expected);
  } catch {
    return false;
  }
}

/** @param {string} root @param {string} directory @param {readonly string[]} expected */
async function hasExactStagingLayout(root, directory, expected) {
  try {
    const beforeComponents = await captureComponentSnapshot(root, directory, "STAGING_INCOMPLETE");
    const stats = await lstat(directory, { bigint: true });
    if (!stats.isDirectory() || stats.isSymbolicLink()) return false;
    const entries = await readdir(directory, { withFileTypes: true });
    const actual = entries.map((entry) => entry.name).sort(compareText);
    const wanted = [...expected].sort(compareText);
    if (actual.length !== wanted.length || actual.some((name, index) => name !== wanted[index])) return false;
    for (const entry of entries) {
      if (!entry.isFile() || entry.isSymbolicLink()) return false;
      await assertNoSymlinkComponents(root, safeJoin(directory, entry.name), "STAGING_INCOMPLETE");
    }
    const afterComponents = await captureComponentSnapshot(root, directory, "STAGING_INCOMPLETE");
    if (!sameComponentSnapshot(beforeComponents, afterComponents)) return false;
    return true;
  } catch {
    return false;
  }
}

/** @param {"missing" | "incomplete" | "failed" | "corrupt" | "tampered"} reason @returns {NonPublishableInspection} */
function nonPublishable(reason) {
  return {
    state: reason === "missing" ? "missing" : reason === "incomplete" || reason === "failed" ? "failed" : "quarantined",
    publishable: false,
    eligibleForAuthorization: false,
    reason,
  };
}

/** @param {string} root @param {string} staging @param {string} buildId @returns {Promise<StagingInspection>} */
async function inspectVerifiedStaging(root, staging, buildId) {
  const manifestPath = safeJoin(staging, "build-manifest.json");
  const markerPath = safeJoin(staging, "VERIFIED");
  let manifestCapture;
  let markerCapture;
  try {
    [manifestCapture, markerCapture] = await Promise.all([
      readRegularFile(root, manifestPath, "STAGING_INCOMPLETE"),
      readRegularFile(root, markerPath, "STAGING_INCOMPLETE"),
    ]);
  } catch {
    return nonPublishable("corrupt");
  }
  const manifest = validateManifest(parseCanonicalJson(manifestCapture.bytes));
  const marker = validateMarker(parseCanonicalJson(markerCapture.bytes));
  if (!manifest || !marker) return nonPublishable("corrupt");
  const tarballName = `prologue-sdk-${manifest.packageVersion}.tgz`;
  const expected = [
    "VERIFIED", "api-surface-report.json", "build-manifest.json", "clean-consumer-recipe.json",
    "entrypoint-plan.json", "rc-candidate-locator.json", "sbom.json", tarballName,
  ];
  if (!(await hasExactStagingLayout(root, staging, expected))) return nonPublishable("corrupt");
  let tarballCapture;
  let sbomCapture;
  let recipeCapture;
  let entrypointPlanCapture;
  let apiSurfaceReportCapture;
  let locatorCapture;
  try {
    [tarballCapture, sbomCapture, recipeCapture, entrypointPlanCapture, apiSurfaceReportCapture, locatorCapture] = await Promise.all([
      readRegularFile(root, safeJoin(staging, tarballName), "STAGING_INCOMPLETE"),
      readRegularFile(root, safeJoin(staging, "sbom.json"), "STAGING_INCOMPLETE"),
      readRegularFile(root, safeJoin(staging, "clean-consumer-recipe.json"), "STAGING_INCOMPLETE"),
      readRegularFile(root, safeJoin(staging, "entrypoint-plan.json"), "STAGING_INCOMPLETE"),
      readRegularFile(root, safeJoin(staging, "api-surface-report.json"), "STAGING_INCOMPLETE"),
      readRegularFile(root, safeJoin(staging, "rc-candidate-locator.json"), "STAGING_INCOMPLETE"),
    ]);
  } catch {
    return nonPublishable("corrupt");
  }
  const actual = {
    tarballDigest: sha256(tarballCapture.bytes),
    sbomDigest: sha256(sbomCapture.bytes),
    buildManifestDigest: sha256(manifestCapture.bytes),
    cleanConsumerRecipeDigest: sha256(recipeCapture.bytes),
    entrypointPlanRef: sha256(entrypointPlanCapture.bytes),
    apiSurfaceReportRef: sha256(apiSurfaceReportCapture.bytes),
    rcCandidateLocatorRef: sha256(locatorCapture.bytes),
  };
  if (marker.tarballDigest !== actual.tarballDigest || marker.sbomDigest !== actual.sbomDigest ||
    marker.buildManifestDigest !== actual.buildManifestDigest || marker.cleanConsumerRecipeDigest !== actual.cleanConsumerRecipeDigest ||
    marker.entrypointPlanRef !== actual.entrypointPlanRef || marker.apiSurfaceReportRef !== actual.apiSurfaceReportRef ||
    marker.rcCandidateLocatorRef !== actual.rcCandidateLocatorRef || manifest.tarballDigest !== actual.tarballDigest ||
    manifest.sbomRef !== actual.sbomDigest) return nonPublishable("tampered");
  const entrypointPlan = parseCanonicalJsonDocument(entrypointPlanCapture.bytes, 1_048_576);
  let apiSurfaceReport;
  const locator = parseCanonicalJson(locatorCapture.bytes);
  try {
    apiSurfaceReport = parseApiSurfaceReport(Uint8Array.from(apiSurfaceReportCapture.bytes));
  } catch {
    return nonPublishable("corrupt");
  }
  if (!isPlainObject(entrypointPlan) || entrypointPlan.schemaVersion !== 1 ||
    entrypointPlan.planDigest !== manifest.entrypointPlanDigest || apiSurfaceReport.schemaVersion !== 2 ||
    apiSurfaceReport.entrypointPlanDigest !== manifest.entrypointPlanDigest ||
    apiSurfaceReport.declarationGraphDigest !== manifest.declarationGraphDigest || apiSurfaceReport.digest !== manifest.apiReportDigest) {
    return nonPublishable("tampered");
  }
  const expectedLocator = {
    schemaVersion: 1,
    packageName: PACKAGE_NAME,
    packageVersion: manifest.packageVersion,
    artifacts: {
      apiSurfaceReport: { path: "api-surface-report.json", byteDigest: actual.apiSurfaceReportRef, reportDigest: manifest.apiReportDigest },
      buildManifest: { path: "build-manifest.json", byteDigest: actual.buildManifestDigest },
      cleanConsumerRecipe: { path: "clean-consumer-recipe.json", byteDigest: actual.cleanConsumerRecipeDigest },
      entrypointPlan: { path: "entrypoint-plan.json", byteDigest: actual.entrypointPlanRef, planDigest: manifest.entrypointPlanDigest },
      sbom: { path: "sbom.json", byteDigest: actual.sbomDigest },
      tarball: { path: tarballName, byteDigest: actual.tarballDigest },
    },
  };
  if (!validateLocator(locator, expectedLocator)) return nonPublishable("tampered");
  let candidate;
  let integrityReport;
  try {
    candidate = await prepareCurrentCandidate();
    if (candidate.buildInput.sourceRevision !== manifest.sourceRevision) return nonPublishable("tampered");
    const expectedTarball = packFiles(candidate.packageFiles);
    if (!expectedTarball.equals(tarballCapture.bytes)) return nonPublishable("tampered");
    integrityReport = await inspectPackage({
      tarballPath: safeJoin(staging, tarballName),
      vendorRegistryPath: join(candidate.root, VENDOR_PATH),
      dependencyPolicyPath: join(candidate.root, POLICY_PATH),
    });
  } catch {
    return nonPublishable("corrupt");
  }
  let expectedArtifacts;
  try {
    expectedArtifacts = deriveRcArtifacts(candidate, tarballCapture.bytes, integrityReport);
  } catch {
    return nonPublishable("corrupt");
  }
  if (!manifestCapture.bytes.equals(expectedArtifacts.buildManifestBytes) || !sbomCapture.bytes.equals(expectedArtifacts.sbomBytes) ||
    !recipeCapture.bytes.equals(expectedArtifacts.recipeBytes) ||
    !entrypointPlanCapture.bytes.equals(expectedArtifacts.entrypointPlanBytes) ||
    !apiSurfaceReportCapture.bytes.equals(expectedArtifacts.apiSurfaceReportBytes) ||
    !locatorCapture.bytes.equals(expectedArtifacts.rcCandidateLocatorBytes) ||
    !markerCapture.bytes.equals(expectedArtifacts.verifiedMarkerBytes)) {
    return nonPublishable("tampered");
  }
  if (!(await hasExactStagingLayout(root, staging, expected))) return nonPublishable("corrupt");
  let finalManifestCapture;
  let finalMarkerCapture;
  let finalTarballCapture;
  let finalSbomCapture;
  let finalRecipeCapture;
  let finalEntrypointPlanCapture;
  let finalApiSurfaceReportCapture;
  let finalLocatorCapture;
  try {
    [
      finalManifestCapture, finalMarkerCapture, finalTarballCapture, finalSbomCapture, finalRecipeCapture,
      finalEntrypointPlanCapture, finalApiSurfaceReportCapture, finalLocatorCapture,
    ] = await Promise.all([
      readRegularFile(root, manifestPath, "STAGING_INCOMPLETE"),
      readRegularFile(root, markerPath, "STAGING_INCOMPLETE"),
      readRegularFile(root, safeJoin(staging, tarballName), "STAGING_INCOMPLETE"),
      readRegularFile(root, safeJoin(staging, "sbom.json"), "STAGING_INCOMPLETE"),
      readRegularFile(root, safeJoin(staging, "clean-consumer-recipe.json"), "STAGING_INCOMPLETE"),
      readRegularFile(root, safeJoin(staging, "entrypoint-plan.json"), "STAGING_INCOMPLETE"),
      readRegularFile(root, safeJoin(staging, "api-surface-report.json"), "STAGING_INCOMPLETE"),
      readRegularFile(root, safeJoin(staging, "rc-candidate-locator.json"), "STAGING_INCOMPLETE"),
    ]);
  } catch {
    return nonPublishable("corrupt");
  }
  if (!sameCapturedRegularFile(manifestCapture, finalManifestCapture) || !sameCapturedRegularFile(markerCapture, finalMarkerCapture) ||
    !sameCapturedRegularFile(tarballCapture, finalTarballCapture) || !sameCapturedRegularFile(sbomCapture, finalSbomCapture) ||
    !sameCapturedRegularFile(recipeCapture, finalRecipeCapture) ||
    !sameCapturedRegularFile(entrypointPlanCapture, finalEntrypointPlanCapture) ||
    !sameCapturedRegularFile(apiSurfaceReportCapture, finalApiSurfaceReportCapture) ||
    !sameCapturedRegularFile(locatorCapture, finalLocatorCapture)) {
    return nonPublishable("tampered");
  }
  if (!(await hasExactStagingLayout(root, staging, expected))) return nonPublishable("corrupt");
  return {
    state: "verified",
    publishable: false,
    eligibleForAuthorization: true,
    reason: "verified",
    buildId,
    packageVersion: manifest.packageVersion,
    ...actual,
  };
}

/** @param {unknown} input @returns {Promise<StagingInspection>} */
export async function inspectStaging(input) {
  try {
    const options = closedInput(input, ["scratchRoot", "buildId"], [], "STAGING_INCOMPLETE");
    if (typeof options.scratchRoot !== "string") fail("STAGING_INCOMPLETE");
    const scratch = await assertExternalScratch(options.scratchRoot);
    const buildId = requireSafeRef(options.buildId, "STAGING_INCOMPLETE");
    const stagingParent = safeJoin(scratch, "staging");
    const parentStats = await lstatMaybe(stagingParent, "STAGING_INCOMPLETE");
    if (!parentStats) return nonPublishable("missing");
    if (!parentStats.isDirectory() || parentStats.isSymbolicLink()) return nonPublishable("corrupt");
    const staging = safeJoin(stagingParent, buildId);
    const stats = await lstatMaybe(staging, "STAGING_INCOMPLETE");
    if (!stats) return nonPublishable("missing");
    if (!stats.isDirectory() || stats.isSymbolicLink()) return nonPublishable("corrupt");
    let names;
    try {
      names = (await readdir(staging)).sort(compareText);
    } catch {
      fail("STAGING_INCOMPLETE");
    }
    if (names.includes("FAILED")) return nonPublishable("failed");
    if (names.includes("INCOMPLETE") || !names.includes("VERIFIED")) return nonPublishable("incomplete");
    return await inspectVerifiedStaging(scratch, staging, buildId);
  } catch (error) {
    throw new ReleaseError(issuedCode(error, "STAGING_INCOMPLETE"));
  }
}

/** @param {string} directory @param {string} name @param {Uint8Array} bytes */
async function writeExclusiveFile(directory, name, bytes) {
  const path = safeJoin(directory, name);
  let handle;
  try {
    handle = await open(path, "wx", 0o600);
    await handle.writeFile(bytes);
    await handle.sync();
    await handle.close();
    handle = undefined;
  } catch (error) {
    if (issuedCode(error, "") === "RELEASE_VERSION_CONFLICT") throw error;
    fail("RELEASE_VERSION_CONFLICT");
  } finally {
    if (handle) {
      try { await handle.close(); } catch { /* normalized above */ }
    }
  }
  return path;
}

/** @param {string} parent @param {string} name */
async function ensureDirectory(parent, name) {
  const path = safeJoin(parent, name);
  try {
    await mkdir(path, { mode: 0o700 });
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === "EEXIST")) fail("RELEASE_VERSION_CONFLICT");
  }
  const stats = await lstatMaybe(path, "RELEASE_VERSION_CONFLICT");
  if (!stats || !stats.isDirectory() || stats.isSymbolicLink()) fail("RELEASE_VERSION_CONFLICT");
  return path;
}

/** @param {string} path */
async function createDirectory(path) {
  try {
    await mkdir(path, { mode: 0o700 });
    return true;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "EEXIST") return false;
    fail("RELEASE_VERSION_CONFLICT");
  }
}

/** @param {string} scratch @param {Record<string, unknown>} input @param {string} code */
function leasePaths(scratch, input, code) {
  const packageVersion = requireSafeRef(input.packageVersion, code);
  const buildId = requireSafeRef(input.buildId, code);
  const holderId = requireSafeRef(input.holderId, code);
  const leases = safeJoin(scratch, "leases");
  const namespace = safeJoin(leases, LEASE_NAMESPACE);
  const version = safeJoin(namespace, packageVersion);
  const build = safeJoin(version, buildId);
  const holder = safeJoin(build, holderId);
  return { packageVersion, buildId, holderId, leases, namespace, version, build, holder, lease: safeJoin(holder, "lease.json"), lock: safeJoin(holder, "update-lock") };
}

/** @param {{packageVersion: string; buildId: string; holderId: string; tarballDigest: string; sbomDigest: string; buildManifestDigest: string; cleanConsumerRecipeDigest: string; state: LeaseState; fence: number}} input @returns {LeaseRecord} */
function createLease(input) {
  const payload = {
    schemaVersion: 2,
    packageName: PACKAGE_NAME,
    packageVersion: input.packageVersion,
    tarballDigest: input.tarballDigest,
    sbomDigest: input.sbomDigest,
    buildManifestDigest: input.buildManifestDigest,
    cleanConsumerRecipeDigest: input.cleanConsumerRecipeDigest,
    buildId: input.buildId,
    holderId: input.holderId,
    state: input.state,
    fence: input.fence,
  };
  return /** @type {LeaseRecord} */ ({ ...payload, leaseDigest: sha256(`prologue-release-lease-v2\0${canonicalJson(payload)}`) });
}

/** @param {unknown} value @param {Record<string, unknown>} [expected] @returns {LeaseRecord} */
function validateLease(value, expected = {}) {
  assertExactKeys(value, LEASE_KEYS, "RELEASE_VERSION_CONFLICT");
  if (value.schemaVersion !== 2 || value.packageName !== PACKAGE_NAME || typeof value.state !== "string" || !LEASE_STATES.has(value.state) ||
    typeof value.fence !== "number" || !Number.isSafeInteger(value.fence) || value.fence < 1) fail("RELEASE_VERSION_CONFLICT");
  for (const key of ["packageVersion", "buildId", "holderId"]) requireSafeRef(value[key], "RELEASE_VERSION_CONFLICT");
  for (const key of ["tarballDigest", "sbomDigest", "buildManifestDigest", "cleanConsumerRecipeDigest", "leaseDigest"]) requireDigest(value[key], "RELEASE_VERSION_CONFLICT");
  const lease = /** @type {LeaseRecord} */ (value);
  const payload = {
    schemaVersion: lease.schemaVersion,
    packageName: lease.packageName,
    packageVersion: lease.packageVersion,
    tarballDigest: lease.tarballDigest,
    sbomDigest: lease.sbomDigest,
    buildManifestDigest: lease.buildManifestDigest,
    cleanConsumerRecipeDigest: lease.cleanConsumerRecipeDigest,
    buildId: lease.buildId,
    holderId: lease.holderId,
    state: lease.state,
    fence: lease.fence,
  };
  if (lease.leaseDigest !== sha256(`prologue-release-lease-v2\0${canonicalJson(payload)}`)) fail("RELEASE_VERSION_CONFLICT");
  for (const [key, expectedValue] of Object.entries(expected)) if (value[key] !== expectedValue) fail("RELEASE_VERSION_CONFLICT");
  return lease;
}

/** @param {string} scratch @param {string} path @param {Record<string, unknown>} [expected] */
async function readLease(scratch, path, expected) {
  const captured = await readRegularFile(scratch, path, "RELEASE_VERSION_CONFLICT");
  const value = parseCanonicalJson(captured.bytes);
  if (value === undefined) fail("RELEASE_VERSION_CONFLICT");
  return validateLease(value, expected);
}

/** @param {ReturnType<typeof leasePaths>} paths @param {boolean} [hasUpdateLock] @param {string} [temporaryName] */
async function assertLeaseShape(paths, hasUpdateLock = false, temporaryName) {
  const stat = await lstatMaybe(paths.version, "RELEASE_VERSION_CONFLICT");
  if (!stat || !stat.isDirectory() || stat.isSymbolicLink()) fail("RELEASE_VERSION_CONFLICT");
  const versionEntries = await readdir(paths.version, { withFileTypes: true });
  if (versionEntries.length !== 1 || versionEntries[0]?.name !== paths.buildId || !versionEntries[0].isDirectory() || versionEntries[0].isSymbolicLink()) {
    fail("RELEASE_VERSION_CONFLICT");
  }
  const buildEntries = await readdir(paths.build, { withFileTypes: true });
  if (buildEntries.length !== 1 || buildEntries[0]?.name !== paths.holderId || !buildEntries[0].isDirectory() || buildEntries[0].isSymbolicLink()) {
    fail("RELEASE_VERSION_CONFLICT");
  }
  const holderEntries = await readdir(paths.holder, { withFileTypes: true });
  const expectedNames = ["lease.json", ...(hasUpdateLock ? ["update-lock"] : []), ...(temporaryName === undefined ? [] : [temporaryName])].sort(compareText);
  holderEntries.sort((left, right) => compareText(left.name, right.name));
  if (holderEntries.length !== expectedNames.length || holderEntries.some((entry, index) => entry.name !== expectedNames[index])) {
    fail("RELEASE_VERSION_CONFLICT");
  }
  for (const entry of holderEntries) {
    const expectedDirectory = entry.name === "update-lock";
    if (entry.isSymbolicLink() || (expectedDirectory ? !entry.isDirectory() : !entry.isFile())) fail("RELEASE_VERSION_CONFLICT");
    await assertNoSymlinkComponents(dirname(paths.leases), safeJoin(paths.holder, entry.name), "RELEASE_VERSION_CONFLICT");
  }
}

/** @param {ReturnType<typeof leasePaths>} paths */
async function takeUpdateLock(paths) {
  await assertLeaseShape(paths);
  const acquired = await createDirectory(paths.lock);
  if (!acquired) fail("RELEASE_VERSION_CONFLICT");
  await assertLeaseShape(paths, true);
}

/** @param {ReturnType<typeof leasePaths>} paths */
async function releaseUpdateLock(paths) {
  try {
    await rmdir(paths.lock);
  } catch {
    fail("RELEASE_VERSION_CONFLICT");
  }
  if (await lstatMaybe(paths.lock, "RELEASE_VERSION_CONFLICT") !== undefined) fail("RELEASE_VERSION_CONFLICT");
  await assertLeaseShape(paths);
}

/** @param {string} path */
async function removeFileProvingAbsent(path) {
  try {
    await unlink(path);
  } catch (error) {
    if (!isMissing(error)) fail("RELEASE_VERSION_CONFLICT");
  }
  if (await lstatMaybe(path, "RELEASE_VERSION_CONFLICT") !== undefined) fail("RELEASE_VERSION_CONFLICT");
}

/** @param {ReturnType<typeof leasePaths>} paths @param {LeaseRecord} expected @param {LeaseRecord} replacement */
async function replaceLease(paths, expected, replacement) {
  const current = await readLease(paths.leases.slice(0, paths.leases.length - "leases".length), paths.lease, {
    packageVersion: paths.packageVersion, buildId: paths.buildId, holderId: paths.holderId,
  });
  if (current.leaseDigest !== expected.leaseDigest) fail("RELEASE_VERSION_CONFLICT");
  const temporaryName = `lease-${replacement.leaseDigest.slice("sha256:".length)}.tmp`;
  const temp = safeJoin(paths.holder, temporaryName);
  try {
    await writeExclusiveFile(paths.holder, temporaryName, Buffer.from(`${canonicalJson(replacement)}\n`, "utf8"));
    await assertLeaseShape(paths, true, temporaryName);
    const before = await readLease(paths.leases.slice(0, paths.leases.length - "leases".length), paths.lease);
    if (before.leaseDigest !== expected.leaseDigest) fail("RELEASE_VERSION_CONFLICT");
    await rename(temp, paths.lease);
    const committed = await readLease(paths.leases.slice(0, paths.leases.length - "leases".length), paths.lease);
    await assertLeaseShape(paths, true);
    return committed;
  } catch (error) {
    await removeFileProvingAbsent(temp);
    await assertLeaseShape(paths, true);
    if (issuedCode(error, "") === "RELEASE_VERSION_CONFLICT") throw error;
    fail("RELEASE_VERSION_CONFLICT");
  }
}

/** @param {unknown} input */
export async function acquirePublishLease(input) {
  try {
    const options = closedInput(input, ["scratchRoot", "packageVersion", "tarballDigest", "sbomDigest", "buildManifestDigest", "cleanConsumerRecipeDigest", "buildId", "holderId"], [], "PROVENANCE_INCOMPLETE");
    if (typeof options.scratchRoot !== "string") fail("PROVENANCE_INCOMPLETE");
    const scratch = await assertExternalScratch(options.scratchRoot);
    const paths = leasePaths(scratch, options, "PROVENANCE_INCOMPLETE");
    const identity = {
      packageVersion: paths.packageVersion,
      buildId: paths.buildId,
      holderId: paths.holderId,
      tarballDigest: requireDigest(options.tarballDigest, "PROVENANCE_INCOMPLETE"),
      sbomDigest: requireDigest(options.sbomDigest, "PROVENANCE_INCOMPLETE"),
      buildManifestDigest: requireDigest(options.buildManifestDigest, "PROVENANCE_INCOMPLETE"),
      cleanConsumerRecipeDigest: requireDigest(options.cleanConsumerRecipeDigest, "PROVENANCE_INCOMPLETE"),
    };
    const leases = await ensureDirectory(scratch, "leases");
    const namespace = await ensureDirectory(leases, LEASE_NAMESPACE);
    if (namespace !== paths.namespace) fail("RELEASE_VERSION_CONFLICT");
    if (!(await createDirectory(paths.version))) {
      await assertLeaseShape(paths);
      const existing = await readLease(scratch, paths.lease, identity);
      if (existing.state !== "held") fail("RELEASE_VERSION_CONFLICT");
      return existing;
    }
    if (!(await createDirectory(paths.build)) || !(await createDirectory(paths.holder))) fail("RELEASE_VERSION_CONFLICT");
    const record = createLease({ ...identity, state: "held", fence: 1 });
    await writeExclusiveFile(paths.holder, "lease.json", Buffer.from(`${canonicalJson(record)}\n`, "utf8"));
    const acquired = await readLease(scratch, paths.lease, identity);
    await assertLeaseShape(paths);
    return acquired;
  } catch (error) {
    throw new ReleaseError(issuedCode(error, "PROVENANCE_INCOMPLETE"));
  }
}

/** @param {unknown} input */
export async function advanceReleaseFence(input) {
  try {
    const options = closedInput(input, ["scratchRoot", "packageVersion", "buildId", "holderId", "expectedLeaseDigest"], ["authorizePublish", "forcePublish"], "PROVENANCE_INCOMPLETE");
    if (typeof options.scratchRoot !== "string") fail("PROVENANCE_INCOMPLETE");
    if (options.authorizePublish === false || options.forcePublish === true) fail("STAGING_INCOMPLETE");
    const scratch = await assertExternalScratch(options.scratchRoot);
    const paths = leasePaths(scratch, options, "PROVENANCE_INCOMPLETE");
    const expectedDigest = requireDigest(options.expectedLeaseDigest, "RELEASE_VERSION_CONFLICT");
    await assertLeaseShape(paths);
    await takeUpdateLock(paths);
    try {
      const lease = await readLease(scratch, paths.lease, { packageVersion: paths.packageVersion, buildId: paths.buildId, holderId: paths.holderId });
      if (lease.state !== "held" || lease.leaseDigest !== expectedDigest) fail("RELEASE_VERSION_CONFLICT");
      const staging = await inspectStaging({ scratchRoot: scratch, buildId: paths.buildId });
      if (!staging.eligibleForAuthorization || staging.packageVersion !== paths.packageVersion || staging.tarballDigest !== lease.tarballDigest ||
        staging.sbomDigest !== lease.sbomDigest || staging.buildManifestDigest !== lease.buildManifestDigest ||
        staging.cleanConsumerRecipeDigest !== lease.cleanConsumerRecipeDigest) fail("STAGING_INCOMPLETE");
      const next = createLease({
        packageVersion: lease.packageVersion, buildId: lease.buildId, holderId: lease.holderId,
        tarballDigest: lease.tarballDigest, sbomDigest: lease.sbomDigest, buildManifestDigest: lease.buildManifestDigest,
        cleanConsumerRecipeDigest: lease.cleanConsumerRecipeDigest, state: "publish_authorized", fence: lease.fence + 1,
      });
      return await replaceLease(paths, lease, next);
    } finally {
      await releaseUpdateLock(paths);
    }
  } catch (error) {
    throw new ReleaseError(issuedCode(error, "PROVENANCE_INCOMPLETE"));
  }
}

/** @param {unknown} input */
export async function releaseLease(input) {
  try {
    const options = closedInput(input, ["scratchRoot", "packageVersion", "buildId", "holderId", "expectedLeaseDigest"], [], "PROVENANCE_INCOMPLETE");
    if (typeof options.scratchRoot !== "string") fail("PROVENANCE_INCOMPLETE");
    const scratch = await assertExternalScratch(options.scratchRoot);
    const paths = leasePaths(scratch, options, "PROVENANCE_INCOMPLETE");
    const expectedDigest = requireDigest(options.expectedLeaseDigest, "RELEASE_VERSION_CONFLICT");
    await assertLeaseShape(paths);
    await takeUpdateLock(paths);
    try {
      const lease = await readLease(scratch, paths.lease, { packageVersion: paths.packageVersion, buildId: paths.buildId, holderId: paths.holderId });
      if (lease.state !== "held" || lease.leaseDigest !== expectedDigest) fail("RELEASE_VERSION_CONFLICT");
      const next = createLease({
        packageVersion: lease.packageVersion, buildId: lease.buildId, holderId: lease.holderId,
        tarballDigest: lease.tarballDigest, sbomDigest: lease.sbomDigest, buildManifestDigest: lease.buildManifestDigest,
        cleanConsumerRecipeDigest: lease.cleanConsumerRecipeDigest, state: "released", fence: lease.fence + 1,
      });
      return { ...(await replaceLease(paths, lease, next)), released: true };
    } finally {
      await releaseUpdateLock(paths);
    }
  } catch (error) {
    throw new ReleaseError(issuedCode(error, "PROVENANCE_INCOMPLETE"));
  }
}

/** @param {string[]} args */
function parseCli(args) {
  if (args.length === 1 && args[0] === "--help") return { help: true };
  if (args.length !== 6 || args[0] !== "--command" || args[1] !== "inspect" || args[2] !== "--scratch" || args[4] !== "--build-id" || args[3] === "" || args[5] === "") {
    fail("STAGING_INCOMPLETE");
  }
  return { help: false, scratchRoot: args[3], buildId: args[5] };
}

/** @param {NodeJS.WriteStream} stream @param {string} value */
async function writeStream(stream, value) {
  await new Promise((resolveWrite, rejectWrite) => {
    /** @param {unknown} error */
    const done = (error) => error === undefined || error === null ? resolveWrite(undefined) : rejectWrite(error);
    try { stream.write(value, done); } catch (error) { rejectWrite(error); }
  });
}

async function main() {
  const options = parseCli(process.argv.slice(2));
  if (options.help) {
    await writeStream(process.stdout, "usage: release-staging --command inspect --scratch <external-root> --build-id <safe-build-id>\n");
    return;
  }
  const result = await inspectStaging({ scratchRoot: options.scratchRoot, buildId: options.buildId });
  await writeStream(process.stdout, `${canonicalJson(result)}\n`);
}

const isDirect = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
  main().catch(async (error) => {
    const code = error instanceof ReleaseError
      ? /** @type {{code: string}} */ (/** @type {unknown} */ (error)).code
      : "STAGING_INCOMPLETE";
    try { await writeStream(process.stderr, `${code}\n`); } catch { /* broken stream is still nonzero */ }
    process.exitCode = 1;
  });
}
