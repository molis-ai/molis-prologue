#!/usr/bin/env node
/**
 * RC release staging fences (ITEM-01 / CTR-ITEM-01-004).
 *
 * This module deliberately cannot publish.  Its durable writes are confined
 * to a caller-supplied, harness-owned scratch root outside this repository.
 */

import { createHash } from "node:crypto";
import { lstat, mkdir, readdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const PACKAGE_NAME = "@prologue/sdk";
const LEASE_NAMESPACE = "prologue-sdk";
const SAFE_REF = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/;
const DIGEST_REF = /^sha256:[a-f0-9]{64}$/;
const LEASE_STATES = new Set(["held", "publish_authorized", "published", "released", "quarantined"]);
const LEASE_KEYS = [
  "buildId",
  "buildManifestDigest",
  "fence",
  "holderId",
  "leaseDigest",
  "packageName",
  "packageVersion",
  "schemaVersion",
  "sbomDigest",
  "state",
  "tarballDigest",
];
let temporarySequence = 0;

/** A stable, redacted error suitable for CI and evidence. */
export class ReleaseError extends Error {
  /** @param {string} code */
  constructor(code) {
    const safeCode = code === "PROVENANCE_INCOMPLETE" || code === "RELEASE_VERSION_CONFLICT"
      ? code
      : "STAGING_INCOMPLETE";
    super(safeCode);
    this.name = "ReleaseError";
    this.code = safeCode;
    // The caller may retry after a competing holder completes, but the error
    // intentionally does not reveal a holder, path, file body, or OS detail.
    this.retryable = safeCode === "RELEASE_VERSION_CONFLICT";
  }
}

/** @param {string} code @returns {never} */
function fail(code) {
  throw new ReleaseError(code);
}

/** @param {string | Uint8Array} value */
function sha256(value) {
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

/** @param {unknown} value */
function canonicalJson(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) fail("STAGING_INCOMPLETE");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  if (!isPlainObject(value)) fail("STAGING_INCOMPLETE");
  return `{${Object.keys(value)
    .sort(compareText)
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
    .join(",")}}`;
}

/** @param {unknown} value @param {string} code */
function requireSafeRef(value, code) {
  if (typeof value !== "string" || !SAFE_REF.test(value) || value === "." || value === "..") {
    fail(code);
  }
  return value;
}

/** @param {unknown} value @param {string} code */
function requireDigest(value, code) {
  if (typeof value !== "string" || !DIGEST_REF.test(value)) fail(code);
  return value;
}

/** @param {string} parent @param {string} candidate */
function isSameOrContainedBy(parent, candidate) {
  const relation = relative(parent, candidate);
  return relation === "" || (!relation.startsWith(`..${sep}`) && relation !== ".." && !isAbsolute(relation));
}

/** @param {string} parent @param {string[]} refs */
function safeJoin(parent, ...refs) {
  for (const ref of refs) requireSafeRef(ref, "STAGING_INCOMPLETE");
  const candidate = resolve(parent, ...refs);
  if (!isSameOrContainedBy(parent, candidate) || candidate === parent) fail("STAGING_INCOMPLETE");
  return candidate;
}

/** @param {unknown} error */
function isMissing(error) {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "ENOENT");
}

/** @param {string} path @param {string} code */
async function assertNoSymbolicLinkComponents(path, code) {
  const absolute = resolve(path);
  const parsed = parse(absolute);
  let current = parsed.root;
  for (const part of relative(parsed.root, absolute).split(sep).filter(Boolean)) {
    current = join(current, part);
    let stats;
    try {
      stats = await lstat(current);
    } catch {
      fail(code);
    }
    if (stats.isSymbolicLink()) fail(code);
  }
}

/**
 * On macOS tmpdir() commonly has a system-owned /var -> /private/var alias.
 * Normalize only that known platform alias; caller-controlled links remain a
 * hard failure in assertNoSymbolicLinkComponents.
 * @param {string} raw
 */
async function normalizeTemporaryAlias(raw) {
  const supplied = resolve(raw);
  const temporaryLexical = resolve(tmpdir());
  let temporaryReal;
  try {
    temporaryReal = await realpath(temporaryLexical);
  } catch {
    fail("STAGING_INCOMPLETE");
  }
  if (supplied === temporaryLexical || supplied.startsWith(`${temporaryLexical}${sep}`)) {
    return resolve(temporaryReal, relative(temporaryLexical, supplied));
  }
  return supplied;
}

/** @param {unknown} raw */
async function assertExternalScratch(raw) {
  if (typeof raw !== "string" || raw.length === 0 || raw.includes("\0") || !isAbsolute(raw)) {
    fail("STAGING_INCOMPLETE");
  }
  const candidate = await normalizeTemporaryAlias(raw);
  await assertNoSymbolicLinkComponents(candidate, "STAGING_INCOMPLETE");

  let scratch;
  let stats;
  let repository;
  try {
    scratch = await realpath(candidate);
    stats = await lstat(scratch);
    repository = await realpath(ROOT);
  } catch {
    fail("STAGING_INCOMPLETE");
  }
  if (scratch !== candidate || !stats.isDirectory() || stats.isSymbolicLink()) fail("STAGING_INCOMPLETE");
  if (typeof process.getuid === "function" && stats.uid !== process.getuid()) fail("STAGING_INCOMPLETE");
  if ((stats.mode & 0o022) !== 0) fail("STAGING_INCOMPLETE");
  // Reject both an in-repository scratch and a broad scratch that encloses the
  // repository.  A staging root must be disjoint from the worktree.
  if (isSameOrContainedBy(repository, scratch) || isSameOrContainedBy(scratch, repository)) {
    fail("STAGING_INCOMPLETE");
  }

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
    const child = safeJoin(scratch, entry.name);
    await assertNoSymbolicLinkComponents(child, "STAGING_INCOMPLETE");
    let childStats;
    try {
      childStats = await lstat(child);
    } catch {
      fail("STAGING_INCOMPLETE");
    }
    if (typeof process.getuid === "function" && childStats.uid !== process.getuid()) fail("STAGING_INCOMPLETE");
  }
  return scratch;
}

/** @param {string} path @param {string} code */
async function lstatMaybe(path, code) {
  try {
    return await lstat(path);
  } catch (error) {
    if (isMissing(error)) return undefined;
    fail(code);
  }
}

/** @param {string} path @param {string} code */
async function assertDirectory(path, code) {
  const stats = await lstatMaybe(path, code);
  if (!stats || !stats.isDirectory() || stats.isSymbolicLink()) fail(code);
  await assertNoSymbolicLinkComponents(path, code);
  let canonical;
  try {
    canonical = await realpath(path);
  } catch {
    fail(code);
  }
  if (canonical !== resolve(path)) fail(code);
}

/** @param {string} path @param {string} code */
async function assertRegularFile(path, code) {
  const stats = await lstatMaybe(path, code);
  if (!stats || !stats.isFile() || stats.isSymbolicLink()) fail(code);
  await assertNoSymbolicLinkComponents(path, code);
  let canonical;
  try {
    canonical = await realpath(path);
  } catch {
    fail(code);
  }
  if (canonical !== resolve(path)) fail(code);
}

/** @param {string} parent @param {string} name @param {string} code */
async function ensureDirectory(parent, name, code) {
  const path = safeJoin(parent, name);
  try {
    await mkdir(path, { mode: 0o700 });
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === "EEXIST")) fail(code);
  }
  await assertDirectory(path, code);
  return path;
}

/** @param {string} path @param {string} code */
async function createExclusiveDirectory(path, code) {
  try {
    await mkdir(path, { mode: 0o700 });
    await assertDirectory(path, code);
    return true;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "EEXIST") return false;
    if (error instanceof ReleaseError) throw error;
    fail(code);
  }
}

/** @param {string} directory @param {readonly string[]} names @param {"file" | "directory"} kind @param {string} code */
async function assertExactEntries(directory, names, kind, code) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    fail(code);
  }
  const actual = entries.map((entry) => entry.name).sort(compareText);
  const expected = [...names].sort(compareText);
  if (actual.length !== expected.length || actual.some((name, index) => name !== expected[index])) fail(code);
  for (const entry of entries) {
    if (entry.isSymbolicLink() || (kind === "file" ? !entry.isFile() : !entry.isDirectory())) fail(code);
    await assertNoSymbolicLinkComponents(safeJoin(directory, entry.name), code);
  }
}

/** @param {string} scratch @param {Record<string, unknown>} input @param {string} code */
function leasePaths(scratch, input, code) {
  const packageVersion = requireSafeRef(input.packageVersion, code);
  const buildId = requireSafeRef(input.buildId, code);
  const holderId = requireSafeRef(input.holderId, code);
  const leases = safeJoin(scratch, "leases");
  const namespace = safeJoin(leases, LEASE_NAMESPACE);
  const versionDirectory = safeJoin(namespace, packageVersion);
  const buildDirectory = safeJoin(versionDirectory, buildId);
  const holderDirectory = safeJoin(buildDirectory, holderId);
  return {
    packageVersion,
    buildId,
    holderId,
    leases,
    namespace,
    versionDirectory,
    buildDirectory,
    holderDirectory,
    leasePath: safeJoin(holderDirectory, "lease.json"),
    updateLockPath: safeJoin(holderDirectory, "update-lock"),
  };
}

/** @param {{ packageVersion: string, buildId: string, holderId: string, tarballDigest: string, sbomDigest: string, buildManifestDigest: string, state: string, fence: number }} input */
function createLeaseRecord(input) {
  const payload = {
    schemaVersion: 1,
    packageName: PACKAGE_NAME,
    packageVersion: input.packageVersion,
    tarballDigest: input.tarballDigest,
    sbomDigest: input.sbomDigest,
    buildManifestDigest: input.buildManifestDigest,
    buildId: input.buildId,
    holderId: input.holderId,
    state: input.state,
    fence: input.fence,
  };
  return { ...payload, leaseDigest: sha256(canonicalJson(payload)) };
}

/** @param {unknown} value @param {{ packageVersion?: string, buildId?: string, holderId?: string, tarballDigest?: string, sbomDigest?: string, buildManifestDigest?: string }} [expected] */
function validateLeaseRecord(value, expected = {}) {
  if (!isPlainObject(value)) fail("RELEASE_VERSION_CONFLICT");
  const keys = Object.keys(value).sort(compareText);
  const requiredKeys = [...LEASE_KEYS].sort(compareText);
  if (keys.length !== requiredKeys.length || keys.some((key, index) => key !== requiredKeys[index])) {
    fail("RELEASE_VERSION_CONFLICT");
  }
  if (value.schemaVersion !== 1 || value.packageName !== PACKAGE_NAME) fail("RELEASE_VERSION_CONFLICT");
  const packageVersion = requireSafeRef(value.packageVersion, "RELEASE_VERSION_CONFLICT");
  const buildId = requireSafeRef(value.buildId, "RELEASE_VERSION_CONFLICT");
  const holderId = requireSafeRef(value.holderId, "RELEASE_VERSION_CONFLICT");
  const tarballDigest = requireDigest(value.tarballDigest, "RELEASE_VERSION_CONFLICT");
  const sbomDigest = requireDigest(value.sbomDigest, "RELEASE_VERSION_CONFLICT");
  const buildManifestDigest = requireDigest(value.buildManifestDigest, "RELEASE_VERSION_CONFLICT");
  if (!LEASE_STATES.has(value.state) || !Number.isSafeInteger(value.fence) || value.fence < 1) {
    fail("RELEASE_VERSION_CONFLICT");
  }
  const leaseDigest = requireDigest(value.leaseDigest, "RELEASE_VERSION_CONFLICT");
  const canonicalPayload = {
    schemaVersion: value.schemaVersion,
    packageName: value.packageName,
    packageVersion,
    tarballDigest,
    sbomDigest,
    buildManifestDigest,
    buildId,
    holderId,
    state: value.state,
    fence: value.fence,
  };
  if (leaseDigest !== sha256(canonicalJson(canonicalPayload))) fail("RELEASE_VERSION_CONFLICT");
  if (
    (expected.packageVersion !== undefined && packageVersion !== expected.packageVersion) ||
    (expected.buildId !== undefined && buildId !== expected.buildId) ||
    (expected.holderId !== undefined && holderId !== expected.holderId) ||
    (expected.tarballDigest !== undefined && tarballDigest !== expected.tarballDigest) ||
    (expected.sbomDigest !== undefined && sbomDigest !== expected.sbomDigest) ||
    (expected.buildManifestDigest !== undefined && buildManifestDigest !== expected.buildManifestDigest)
  ) {
    fail("RELEASE_VERSION_CONFLICT");
  }
  return value;
}

/** @param {string} path @param {{ packageVersion?: string, buildId?: string, holderId?: string, tarballDigest?: string, sbomDigest?: string, buildManifestDigest?: string }} [expected] */
async function readLeaseRecord(path, expected) {
  await assertRegularFile(path, "RELEASE_VERSION_CONFLICT");
  let raw;
  let parsed;
  try {
    raw = await readFile(path, "utf8");
    parsed = JSON.parse(raw);
  } catch {
    fail("RELEASE_VERSION_CONFLICT");
  }
  const record = validateLeaseRecord(parsed, expected);
  // Canonical bytes make a hand-edited or partially committed lease corrupt.
  if (raw !== `${canonicalJson(record)}\n`) fail("RELEASE_VERSION_CONFLICT");
  return record;
}

/** @param {ReturnType<typeof leasePaths>} paths @param {boolean} hasUpdateLock */
async function assertLeaseLayout(paths, hasUpdateLock) {
  await assertDirectory(paths.namespace, "RELEASE_VERSION_CONFLICT");
  await assertDirectory(paths.versionDirectory, "RELEASE_VERSION_CONFLICT");
  await assertExactEntries(paths.versionDirectory, [paths.buildId], "directory", "RELEASE_VERSION_CONFLICT");
  await assertDirectory(paths.buildDirectory, "RELEASE_VERSION_CONFLICT");
  await assertExactEntries(paths.buildDirectory, [paths.holderId], "directory", "RELEASE_VERSION_CONFLICT");
  await assertDirectory(paths.holderDirectory, "RELEASE_VERSION_CONFLICT");
  let leafEntries;
  try {
    leafEntries = await readdir(paths.holderDirectory, { withFileTypes: true });
  } catch {
    fail("RELEASE_VERSION_CONFLICT");
  }
  const expectedLeafNames = hasUpdateLock ? ["lease.json", "update-lock"] : ["lease.json"];
  const actualLeafNames = leafEntries.map((entry) => entry.name).sort(compareText);
  if (
    actualLeafNames.length !== expectedLeafNames.length ||
    actualLeafNames.some((name, index) => name !== expectedLeafNames[index])
  ) {
    fail("RELEASE_VERSION_CONFLICT");
  }
  for (const entry of leafEntries) {
    if (entry.isSymbolicLink()) fail("RELEASE_VERSION_CONFLICT");
    if ((entry.name === "lease.json" && !entry.isFile()) || (entry.name === "update-lock" && !entry.isDirectory())) {
      fail("RELEASE_VERSION_CONFLICT");
    }
    await assertNoSymbolicLinkComponents(safeJoin(paths.holderDirectory, entry.name), "RELEASE_VERSION_CONFLICT");
  }
  if (hasUpdateLock) await assertDirectory(paths.updateLockPath, "RELEASE_VERSION_CONFLICT");
}

/** @param {ReturnType<typeof leasePaths>} paths */
async function acquireUpdateLock(paths) {
  await assertLeaseLayout(paths, false);
  const acquired = await createExclusiveDirectory(paths.updateLockPath, "RELEASE_VERSION_CONFLICT");
  if (!acquired) fail("RELEASE_VERSION_CONFLICT");
  await assertLeaseLayout(paths, true);
}

/** @param {ReturnType<typeof leasePaths>} paths @param {Record<string, unknown>} expected @param {Record<string, unknown>} replacement */
async function replaceLeaseAtomically(paths, expected, replacement) {
  const expectedDigest = expected.leaseDigest;
  const before = await readLeaseRecord(paths.leasePath, {
    packageVersion: paths.packageVersion,
    buildId: paths.buildId,
    holderId: paths.holderId,
  });
  if (before.leaseDigest !== expectedDigest) fail("RELEASE_VERSION_CONFLICT");

  const tempName = `lease-update-${process.pid}-${++temporarySequence}.tmp`;
  const tempPath = safeJoin(paths.holderDirectory, tempName);
  let tempExists = false;
  try {
    await writeFile(tempPath, `${canonicalJson(replacement)}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" });
    tempExists = true;
    // Re-read immediately before rename. The update lock handles cooperating
    // writers; this CAS check also catches manual or recovery-time mutation.
    const immediatelyBefore = await readLeaseRecord(paths.leasePath, {
      packageVersion: paths.packageVersion,
      buildId: paths.buildId,
      holderId: paths.holderId,
    });
    if (immediatelyBefore.leaseDigest !== expectedDigest) fail("RELEASE_VERSION_CONFLICT");
    await rename(tempPath, paths.leasePath);
    tempExists = false;
    const committed = await readLeaseRecord(paths.leasePath, {
      packageVersion: paths.packageVersion,
      buildId: paths.buildId,
      holderId: paths.holderId,
    });
    if (committed.leaseDigest !== replacement.leaseDigest) fail("RELEASE_VERSION_CONFLICT");
    return committed;
  } finally {
    if (tempExists) {
      try {
        await rm(tempPath, { force: true });
      } catch {
        // A stale temp file makes the lease layout corrupt/fail-closed.
      }
    }
  }
}

/** @param {ReturnType<typeof leasePaths>} paths */
async function removeOwnedUpdateLock(paths) {
  try {
    await rm(paths.updateLockPath, { recursive: true, force: false });
  } catch {
    fail("RELEASE_VERSION_CONFLICT");
  }
}

/**
 * Atomically acquire the only durable lease root for a package version.
 * The leaf record contains all three caller refs, while mkdir(version) makes
 * competing holders for that version mutually exclusive.
 * @param {{ scratchRoot: string, packageVersion: string, tarballDigest: string, sbomDigest: string, buildManifestDigest: string, buildId: string, holderId: string }} input
 */
export async function acquirePublishLease(input) {
  const scratch = await assertExternalScratch(input?.scratchRoot);
  const paths = leasePaths(scratch, input ?? {}, "PROVENANCE_INCOMPLETE");
  const tarballDigest = requireDigest(input?.tarballDigest, "PROVENANCE_INCOMPLETE");
  const sbomDigest = requireDigest(input?.sbomDigest, "PROVENANCE_INCOMPLETE");
  const buildManifestDigest = requireDigest(input?.buildManifestDigest, "PROVENANCE_INCOMPLETE");

  // These parents are shared only by safely named version roots. They are
  // checked after every create so a pre-existing link is never followed.
  const leases = await ensureDirectory(scratch, "leases", "RELEASE_VERSION_CONFLICT");
  const namespace = await ensureDirectory(leases, LEASE_NAMESPACE, "RELEASE_VERSION_CONFLICT");
  if (namespace !== paths.namespace) fail("RELEASE_VERSION_CONFLICT");

  const wonVersionRoot = await createExclusiveDirectory(paths.versionDirectory, "RELEASE_VERSION_CONFLICT");
  if (!wonVersionRoot) {
    // Idempotency is deliberately narrow: only the exact holder, exact build,
    // exact tarball, and a valid held record may be observed again.
    await assertLeaseLayout(paths, false);
    const existing = await readLeaseRecord(paths.leasePath, {
      packageVersion: paths.packageVersion,
      buildId: paths.buildId,
      holderId: paths.holderId,
      tarballDigest,
      sbomDigest,
      buildManifestDigest,
    });
    if (existing.state !== "held") fail("RELEASE_VERSION_CONFLICT");
    return existing;
  }

  try {
    await assertExactEntries(paths.versionDirectory, [], "directory", "RELEASE_VERSION_CONFLICT");
    const buildCreated = await createExclusiveDirectory(paths.buildDirectory, "RELEASE_VERSION_CONFLICT");
    if (!buildCreated) fail("RELEASE_VERSION_CONFLICT");
    const holderCreated = await createExclusiveDirectory(paths.holderDirectory, "RELEASE_VERSION_CONFLICT");
    if (!holderCreated) fail("RELEASE_VERSION_CONFLICT");
    await assertExactEntries(paths.holderDirectory, [], "file", "RELEASE_VERSION_CONFLICT");

    const record = createLeaseRecord({
      packageVersion: paths.packageVersion,
      tarballDigest,
      sbomDigest,
      buildManifestDigest,
      buildId: paths.buildId,
      holderId: paths.holderId,
      state: "held",
      fence: 1,
    });
    try {
      await writeFile(paths.leasePath, `${canonicalJson(record)}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" });
    } catch {
      // Do not remove the version root: a partial acquisition is a durable,
      // fail-closed conflict rather than a lease that another job may steal.
      fail("RELEASE_VERSION_CONFLICT");
    }
    return await readLeaseRecord(paths.leasePath, {
      packageVersion: paths.packageVersion,
      buildId: paths.buildId,
      holderId: paths.holderId,
      tarballDigest,
      sbomDigest,
      buildManifestDigest,
    });
  } catch (error) {
    if (error instanceof ReleaseError) throw error;
    fail("RELEASE_VERSION_CONFLICT");
  }
}

/** @param {unknown} value @param {readonly string[]} expected */
function hasExactKeys(value, expected) {
  if (!isPlainObject(value)) return false;
  const actual = Object.keys(value).sort(compareText);
  const sortedExpected = [...expected].sort(compareText);
  return actual.length === sortedExpected.length && actual.every((key, index) => key === sortedExpected[index]);
}

/** @param {Uint8Array} bytes @param {unknown} value */
function hasCanonicalJsonBytes(bytes, value) {
  try {
    return bytes.toString("utf8") === `${canonicalJson(value)}\n`;
  } catch {
    return false;
  }
}

/** @param {unknown} rows */
function hasCanonicalDigestRows(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return false;
  let previous = "";
  const seen = new Set();
  for (const row of rows) {
    if (!hasExactKeys(row, ["path", "digest"]) || typeof row.path !== "string" || row.path.length === 0 || row.path.length > 512) {
      return false;
    }
    if (row.path.includes("\\") || row.path.includes("\0") || isAbsolute(row.path) || row.path.split("/").some((part) => !part || part === "." || part === "..")) {
      return false;
    }
    if (!DIGEST_REF.test(row.digest) || seen.has(row.path) || (previous && compareText(previous, row.path) >= 0)) return false;
    previous = row.path;
    seen.add(row.path);
  }
  return true;
}

/** @param {unknown} manifest @param {Uint8Array} bytes */
function validateBuildManifest(manifest, bytes) {
  const requiredKeys = [
    "schemaVersion",
    "packageName",
    "packageVersion",
    "sourceRevision",
    "toolchainDigest",
    "apiReportDigest",
    "tarballDigest",
    "sbomRef",
  ];
  if (!hasExactKeys(manifest, requiredKeys) || !hasCanonicalJsonBytes(bytes, manifest)) return undefined;
  try {
    const packageVersion = requireSafeRef(manifest.packageVersion, "STAGING_INCOMPLETE");
    if (
      manifest.schemaVersion !== 1 ||
      manifest.packageName !== PACKAGE_NAME ||
      typeof manifest.sourceRevision !== "string" ||
      !/^[0-9a-f]{40,64}$/.test(manifest.sourceRevision)
    ) {
      return undefined;
    }
    return {
      packageVersion,
      sourceRevision: manifest.sourceRevision,
      toolchainDigest: requireDigest(manifest.toolchainDigest, "STAGING_INCOMPLETE"),
      apiReportDigest: requireDigest(manifest.apiReportDigest, "STAGING_INCOMPLETE"),
      tarballDigest: requireDigest(manifest.tarballDigest, "STAGING_INCOMPLETE"),
      sbomRef: requireDigest(manifest.sbomRef, "STAGING_INCOMPLETE"),
    };
  } catch {
    return undefined;
  }
}

/** @param {unknown} sbom @param {Uint8Array} bytes @param {ReturnType<typeof validateBuildManifest>} manifest */
function validateSbom(sbom, bytes, manifest) {
  const requiredKeys = [
    "schemaVersion",
    "packageName",
    "packageVersion",
    "sourceRevision",
    "sourceInputDigests",
    "sourceFiles",
    "sourceFilesDigest",
    "toolchainDigest",
    "apiReportDigest",
    "apiReportFileDigest",
    "tarballDigest",
    "files",
  ];
  if (!manifest || !hasExactKeys(sbom, requiredKeys) || !hasCanonicalJsonBytes(bytes, sbom)) return false;
  try {
    return Boolean(
      sbom.schemaVersion === 1 &&
      sbom.packageName === PACKAGE_NAME &&
      sbom.packageVersion === manifest.packageVersion &&
      sbom.sourceRevision === manifest.sourceRevision &&
      sbom.toolchainDigest === manifest.toolchainDigest &&
      sbom.apiReportDigest === manifest.apiReportDigest &&
      sbom.tarballDigest === manifest.tarballDigest &&
      hasCanonicalDigestRows(sbom.sourceInputDigests) &&
      hasCanonicalDigestRows(sbom.sourceFiles) &&
      hasCanonicalDigestRows(sbom.files) &&
      DIGEST_REF.test(sbom.sourceFilesDigest) &&
      DIGEST_REF.test(sbom.apiReportFileDigest),
    );
  } catch {
    return false;
  }
}

/** @param {string} directory @param {string} name */
async function markerState(directory, name) {
  const path = safeJoin(directory, name);
  const stats = await lstatMaybe(path, "STAGING_INCOMPLETE");
  if (!stats) return "missing";
  if (!stats.isFile() || stats.isSymbolicLink()) return "invalid";
  try {
    await assertNoSymbolicLinkComponents(path, "STAGING_INCOMPLETE");
    const canonical = await realpath(path);
    return canonical === resolve(path) ? "present" : "invalid";
  } catch {
    return "invalid";
  }
}

/** @param {string} path */
async function stagingFile(path) {
  try {
    await assertRegularFile(path, "STAGING_INCOMPLETE");
    return await readFile(path);
  } catch {
    return undefined;
  }
}

/** @param {string} directory @param {string[]} expectedNames */
async function hasExactStagingEntries(directory, expectedNames) {
  try {
    let entries = await readdir(directory, { withFileTypes: true });
    const expected = [...expectedNames].sort(compareText);
    const actual = entries.map((entry) => entry.name).sort(compareText);
    if (actual.length !== expected.length || actual.some((name, index) => name !== expected[index])) return false;
    for (const entry of entries) {
      if (!entry.isFile() || entry.isSymbolicLink()) return false;
      const child = safeJoin(directory, entry.name);
      await assertNoSymbolicLinkComponents(child, "STAGING_INCOMPLETE");
      if ((await realpath(child)) !== resolve(child)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** @param {"missing" | "incomplete" | "failed" | "corrupt" | "tampered"} reason */
function nonPublishableStaging(reason) {
  return {
    state: reason === "missing" ? "missing" : reason === "incomplete" || reason === "failed" ? "failed" : "quarantined",
    publishable: false,
    eligibleForAuthorization: false,
    reason,
  };
}

/**
 * Re-validate the complete staging receipt. Marker files are only state
 * hints: a VERIFIED marker cannot make absent, malformed, or altered
 * provenance publishable.
 * @param {{ scratchRoot: string, buildId: string }} input
 */
export async function inspectStaging(input) {
  const scratch = await assertExternalScratch(input?.scratchRoot);
  const buildId = requireSafeRef(input?.buildId, "STAGING_INCOMPLETE");
  const stagingBase = safeJoin(scratch, "staging");
  const stagingBaseStats = await lstatMaybe(stagingBase, "STAGING_INCOMPLETE");
  if (!stagingBaseStats) return nonPublishableStaging("missing");
  if (!stagingBaseStats.isDirectory() || stagingBaseStats.isSymbolicLink()) return nonPublishableStaging("corrupt");
  try {
    await assertDirectory(stagingBase, "STAGING_INCOMPLETE");
  } catch {
    return nonPublishableStaging("corrupt");
  }

  const staging = safeJoin(stagingBase, buildId);
  const stagingStats = await lstatMaybe(staging, "STAGING_INCOMPLETE");
  if (!stagingStats) return nonPublishableStaging("missing");
  if (!stagingStats.isDirectory() || stagingStats.isSymbolicLink()) return nonPublishableStaging("corrupt");
  try {
    await assertDirectory(staging, "STAGING_INCOMPLETE");
  } catch {
    return nonPublishableStaging("corrupt");
  }

  const failed = await markerState(staging, "FAILED");
  const incomplete = await markerState(staging, "INCOMPLETE");
  const verified = await markerState(staging, "VERIFIED");
  if (failed === "invalid" || incomplete === "invalid" || verified === "invalid") return nonPublishableStaging("corrupt");
  if (failed === "present") return nonPublishableStaging("failed");
  if (incomplete === "present") return nonPublishableStaging("incomplete");
  if (verified !== "present") return nonPublishableStaging("incomplete");

  const manifestPath = safeJoin(staging, "build-manifest.json");
  const manifestBytes = await stagingFile(manifestPath);
  if (!manifestBytes) return nonPublishableStaging("corrupt");
  let manifest;
  try {
    manifest = JSON.parse(manifestBytes.toString("utf8"));
  } catch {
    return nonPublishableStaging("corrupt");
  }
  const identity = validateBuildManifest(manifest, manifestBytes);
  if (!identity) return nonPublishableStaging("corrupt");

  const tarballName = `prologue-sdk-${identity.packageVersion}.tgz`;
  const sbomPath = safeJoin(staging, "sbom.json");
  const tarballPath = safeJoin(staging, tarballName);
  if (!(await hasExactStagingEntries(staging, ["VERIFIED", "build-manifest.json", "sbom.json", tarballName]))) {
    return nonPublishableStaging("corrupt");
  }
  const [sbomBytes, tarballBytes] = await Promise.all([stagingFile(sbomPath), stagingFile(tarballPath)]);
  if (!sbomBytes || !tarballBytes) return nonPublishableStaging("corrupt");
  let sbom;
  try {
    sbom = JSON.parse(sbomBytes.toString("utf8"));
    if (!validateSbom(sbom, sbomBytes, identity)) return nonPublishableStaging("corrupt");
  } catch {
    return nonPublishableStaging("corrupt");
  }
  const tarballDigest = sha256(tarballBytes);
  const sbomDigest = sha256(sbomBytes);
  if (tarballDigest !== identity.tarballDigest || sbomDigest !== identity.sbomRef) {
    return nonPublishableStaging("tampered");
  }
  const manifestDigest = sha256(manifestBytes);
  const verifiedMarkerBytes = await stagingFile(safeJoin(staging, "VERIFIED"));
  if (!verifiedMarkerBytes) return nonPublishableStaging("corrupt");
  try {
    const verifiedMarker = JSON.parse(verifiedMarkerBytes.toString("utf8"));
    const markerKeys = isPlainObject(verifiedMarker) ? Object.keys(verifiedMarker).sort(compareText) : [];
    const expectedMarkerKeys = ["buildManifestDigest", "sbomDigest", "schemaVersion", "state", "tarballDigest"];
    if (
      markerKeys.length !== expectedMarkerKeys.length ||
      markerKeys.some((key, index) => key !== expectedMarkerKeys[index]) ||
      verifiedMarker.schemaVersion !== 1 ||
      verifiedMarker.state !== "verified" ||
      requireDigest(verifiedMarker.tarballDigest, "STAGING_INCOMPLETE") !== tarballDigest ||
      requireDigest(verifiedMarker.sbomDigest, "STAGING_INCOMPLETE") !== sbomDigest ||
      requireDigest(verifiedMarker.buildManifestDigest, "STAGING_INCOMPLETE") !== manifestDigest ||
      verifiedMarkerBytes.toString("utf8") !== `${canonicalJson(verifiedMarker)}\n`
    ) {
      return nonPublishableStaging("corrupt");
    }
  } catch {
    return nonPublishableStaging("corrupt");
  }
  return {
    state: "verified",
    // A staged artifact is eligible for the one-way authorization transition;
    // it is not publishable until a separate release workflow records publish.
    publishable: false,
    eligibleForAuthorization: true,
    reason: "verified",
    buildId,
    packageVersion: identity.packageVersion,
    tarballDigest,
    sbomDigest,
    buildManifestDigest: manifestDigest,
  };
}

/**
 * Perform the sole authorization transition. This function never contacts a
 * registry and therefore cannot publish a package.
 * @param {{ scratchRoot: string, packageVersion: string, buildId: string, holderId: string, expectedLeaseDigest: string, authorizePublish?: boolean, forcePublish?: boolean }} input
 */
export async function advanceReleaseFence(input) {
  const scratch = await assertExternalScratch(input?.scratchRoot);
  const paths = leasePaths(scratch, input ?? {}, "PROVENANCE_INCOMPLETE");
  const expectedLeaseDigest = requireDigest(input?.expectedLeaseDigest, "RELEASE_VERSION_CONFLICT");
  if (input?.authorizePublish === false || input?.forcePublish) fail("STAGING_INCOMPLETE");

  await acquireUpdateLock(paths);
  try {
    const lease = await readLeaseRecord(paths.leasePath, {
      packageVersion: paths.packageVersion,
      buildId: paths.buildId,
      holderId: paths.holderId,
    });
    if (lease.leaseDigest !== expectedLeaseDigest || lease.state !== "held") fail("RELEASE_VERSION_CONFLICT");
    const staging = await inspectStaging({ scratchRoot: scratch, buildId: paths.buildId });
    if (
      !staging.eligibleForAuthorization ||
      staging.tarballDigest !== lease.tarballDigest ||
      staging.sbomDigest !== lease.sbomDigest ||
      staging.buildManifestDigest !== lease.buildManifestDigest ||
      staging.packageVersion !== paths.packageVersion
    ) {
      fail("STAGING_INCOMPLETE");
    }
    const authorized = createLeaseRecord({
      packageVersion: lease.packageVersion,
      tarballDigest: lease.tarballDigest,
      sbomDigest: lease.sbomDigest,
      buildManifestDigest: lease.buildManifestDigest,
      buildId: lease.buildId,
      holderId: lease.holderId,
      state: "publish_authorized",
      fence: lease.fence + 1,
    });
    return await replaceLeaseAtomically(paths, lease, authorized);
  } finally {
    await removeOwnedUpdateLock(paths);
  }
}

/**
 * Convert a held lease into an immutable released tombstone. A lease is never
 * deleted: terminal, authorized, quarantined, or corrupt records cannot be
 * released and cannot be acquired again for the same package version.
 * @param {{ scratchRoot: string, packageVersion: string, buildId: string, holderId: string, expectedLeaseDigest: string }} input
 */
export async function releaseLease(input) {
  const scratch = await assertExternalScratch(input?.scratchRoot);
  const paths = leasePaths(scratch, input ?? {}, "PROVENANCE_INCOMPLETE");
  const expectedLeaseDigest = requireDigest(input?.expectedLeaseDigest, "RELEASE_VERSION_CONFLICT");

  await acquireUpdateLock(paths);
  try {
    const lease = await readLeaseRecord(paths.leasePath, {
      packageVersion: paths.packageVersion,
      buildId: paths.buildId,
      holderId: paths.holderId,
    });
    if (lease.leaseDigest !== expectedLeaseDigest || lease.state !== "held") fail("RELEASE_VERSION_CONFLICT");
    const released = createLeaseRecord({
      packageVersion: lease.packageVersion,
      tarballDigest: lease.tarballDigest,
      sbomDigest: lease.sbomDigest,
      buildManifestDigest: lease.buildManifestDigest,
      buildId: lease.buildId,
      holderId: lease.holderId,
      state: "released",
      fence: lease.fence + 1,
    });
    const tombstone = await replaceLeaseAtomically(paths, lease, released);
    return { ...tombstone, released: true };
  } finally {
    await removeOwnedUpdateLock(paths);
  }
}

function usage() {
  return "usage: release-staging --command inspect --scratch <external-root> --build-id <safe-build-id>\n";
}

/** @param {string[]} args */
function parseCli(args) {
  if (args.length === 1 && args[0] === "--help") return { help: true };
  const allowed = new Set(["command", "scratch", "build-id"]);
  /** @type {Record<string, string>} */
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (!argument.startsWith("--") || argument === "--" || argument.includes("=")) fail("STAGING_INCOMPLETE");
    const key = argument.slice(2);
    if (!allowed.has(key) || Object.hasOwn(options, key) || index + 1 >= args.length || args[index + 1].startsWith("--")) {
      fail("STAGING_INCOMPLETE");
    }
    options[key] = args[++index];
  }
  if (options.command !== "inspect" || !options.scratch || !options["build-id"]) fail("STAGING_INCOMPLETE");
  return { help: false, scratchRoot: options.scratch, buildId: options["build-id"] };
}

async function main() {
  const options = parseCli(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(usage());
    return;
  }
  const result = await inspectStaging(options);
  process.stdout.write(`${canonicalJson(result)}\n`);
}

const isDirect = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof ReleaseError ? error.code : "STAGING_INCOMPLETE"}\n`);
    process.exitCode = 1;
  });
}
