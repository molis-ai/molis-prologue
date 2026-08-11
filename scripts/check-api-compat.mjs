#!/usr/bin/env node
// @ts-check

/**
 * Schema-2 API compatibility gate.
 *
 * This module deliberately owns only comparison and release classification.
 * The declaration producer and report parser remain in generate-api-report.
 */

import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  ApiReportError,
  buildCurrentApiSurface,
  parseApiBaselineMarkdown,
  renderApiSurfaceMarkdown,
} from "./generate-api-report.mjs";

const encoder = new TextEncoder();
const MAX_REPORT_BYTES = 16_777_216;
const MAX_CHANGES = 10_000;
const REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** @param {string} code @param {string | undefined} [causeRef] @returns {never} */
function fail(code, causeRef) {
  throw new ApiReportError(code, causeRef);
}

/** @param {unknown} value @returns {value is ApiReportError} */
function isApiReportError(value) {
  try {
    return value instanceof ApiReportError;
  } catch {
    return false;
  }
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isPlainRecord(value) {
  try {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  } catch {
    return false;
  }
}

/**
 * @param {unknown} value
 * @param {readonly string[]} keys
 * @param {string} code
 * @param {string} causeRef
 * @returns {Record<string, unknown>}
 */
function closedRecord(value, keys, code, causeRef) {
  if (!isPlainRecord(value)) fail(code, causeRef);
  /** @type {(string | symbol)[]} */
  let ownKeys;
  try {
    ownKeys = Reflect.ownKeys(value);
  } catch {
    fail(code, causeRef);
  }
  if (
    ownKeys.length !== keys.length ||
    ownKeys.some((key) => typeof key !== "string" || !keys.includes(key))
  ) {
    fail(code, causeRef);
  }
  /** @type {Record<string, unknown>} */
  const snapshot = Object.create(null);
  for (const key of keys) {
    let descriptor;
    try {
      descriptor = Object.getOwnPropertyDescriptor(value, key);
    } catch {
      fail(code, causeRef);
    }
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      fail(code, causeRef);
    }
    snapshot[key] = descriptor.value;
  }
  return snapshot;
}

/** @param {string} left @param {string} right @returns {number} */
function compareCodeUnits(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** @param {unknown} value @returns {string} */
function canonicalJson(value) {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new TypeError("non-canonical-number");
    return String(value);
  }
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  if (!isPlainRecord(value)) throw new TypeError("non-canonical-record");
  const keys = Object.keys(value).sort(compareCodeUnits);
  if (Reflect.ownKeys(value).length !== keys.length) throw new TypeError("non-canonical-key");
  return `{${keys.map((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      throw new TypeError("non-canonical-descriptor");
    }
    return `${JSON.stringify(key)}:${canonicalJson(descriptor.value)}`;
  }).join(",")}}`;
}

/** @param {string} tag @param {unknown} value @returns {`sha256:${string}`} */
function taggedDigest(tag, value) {
  return /** @type {`sha256:${string}`} */ (
    `sha256:${createHash("sha256").update(`${tag}\0${canonicalJson(value)}`).digest("hex")}`
  );
}

/** @template T @param {T} value @returns {T} */
function deepFreeze(value) {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    for (const key of Reflect.ownKeys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor && "value" in descriptor) deepFreeze(descriptor.value);
    }
    Object.freeze(value);
  }
  return value;
}

/**
 * Route any report-shaped object through the generator's strict parser and
 * renderer rather than carrying a second report validator in this module.
 *
 * @param {unknown} value
 * @param {"baseline" | "candidate"} which
 * @returns {Readonly<Record<string, unknown>>}
 */
function normalizeSurfaceReport(value, which) {
  try {
    return parseApiBaselineMarkdown(renderApiSurfaceMarkdown(/** @type {Readonly<Record<string, unknown>>} */ (value)));
  } catch (error) {
    if (isApiReportError(error) && error.code === "API_REPORT_BOUNDS_EXCEEDED") throw error;
    fail("API_REPORT_INVALID", which);
  }
}

/**
 * @param {Array<{code: "added" | "removed" | "changed" | "entrypoint_changed"; compatibility: "additive" | "breaking"; specifier: string; declarationPath: string; symbol?: string}>} changes
 * @param {{code: "added" | "removed" | "changed" | "entrypoint_changed"; compatibility: "additive" | "breaking"; specifier: string; declarationPath: string; symbol?: string}} change
 */
function appendChange(changes, change) {
  if (changes.length >= MAX_CHANGES) fail("API_REPORT_BOUNDS_EXCEEDED", "compatibility");
  changes.push(change);
}

/** @param {Readonly<Record<string, unknown>>} report @returns {Map<string, Readonly<Record<string, unknown>>>} */
function entrypointsBySpecifier(report) {
  /** @type {Map<string, Readonly<Record<string, unknown>>>} */
  const map = new Map();
  const entries = /** @type {readonly Readonly<Record<string, unknown>>[]} */ (report.entrypoints);
  for (const entry of entries) {
    const specifier = /** @type {string} */ (entry.specifier);
    if (map.has(specifier)) fail("API_REPORT_INVALID", "compatibility");
    map.set(specifier, entry);
  }
  return map;
}

/** @param {Readonly<Record<string, unknown>>} report @returns {Map<string, Readonly<Record<string, unknown>>>} */
function membersByKey(report) {
  /** @type {Map<string, Readonly<Record<string, unknown>>>} */
  const map = new Map();
  const members = /** @type {readonly Readonly<Record<string, unknown>>[]} */ (report.members);
  for (const member of members) {
    const key = `${member.specifier}\0${member.symbol}`;
    if (map.has(key)) fail("API_REPORT_INVALID", "compatibility");
    map.set(key, member);
  }
  return map;
}

/** @param {Readonly<Record<string, unknown>>} baseline @param {Readonly<Record<string, unknown>>} candidate */
function verifyComparableReports(baseline, candidate) {
  if (
    baseline.packageName !== candidate.packageName ||
    baseline.packageVersion !== candidate.packageVersion ||
    baseline.typescriptVersion !== candidate.typescriptVersion ||
    baseline.schemaVersion !== 2 || candidate.schemaVersion !== 2
  ) {
    fail("API_REPORT_INVALID", "compatibility");
  }
  const baselineEntries = entrypointsBySpecifier(baseline);
  const candidateEntries = entrypointsBySpecifier(candidate);
  if (baselineEntries.size !== 21 || candidateEntries.size !== 21 || baselineEntries.size !== candidateEntries.size) {
    fail("API_REPORT_INVALID", "compatibility");
  }
  for (const specifier of baselineEntries.keys()) {
    if (!candidateEntries.has(specifier)) fail("API_REPORT_INVALID", "compatibility");
  }
  return { baselineEntries, candidateEntries };
}

/**
 * Compare two fully validated ApiSurfaceReport/2 values.  Its public input is
 * intentionally report data rather than filenames or byte streams; the CLI is
 * the only I/O adapter and always uses the fixed tracked baseline.
 *
 * @param {Readonly<Record<string, unknown>>} input
 * @returns {Readonly<Record<string, unknown>>}
 */
export function compareApi(input) {
  try {
    const descriptor = closedRecord(
      input,
      ["baseline", "candidate", "releaseType"],
      "API_COMPAT_INPUT_INVALID",
      "compatibility",
    );
    if (!["patch", "minor", "major"].includes(String(descriptor.releaseType))) {
      fail("API_COMPAT_INPUT_INVALID", "compatibility");
    }
    const baseline = normalizeSurfaceReport(descriptor.baseline, "baseline");
    const candidate = normalizeSurfaceReport(descriptor.candidate, "candidate");
    const releaseType = /** @type {"patch" | "minor" | "major"} */ (descriptor.releaseType);
    const { baselineEntries, candidateEntries } = verifyComparableReports(baseline, candidate);
    /** @type {Array<{code: "added" | "removed" | "changed" | "entrypoint_changed"; compatibility: "additive" | "breaking"; specifier: string; declarationPath: string; symbol?: string}>} */
    const changes = [];
    for (const [specifier, baselineEntry] of baselineEntries) {
      const candidateEntry = candidateEntries.get(specifier);
      if (!candidateEntry) fail("API_REPORT_INVALID", "compatibility");
      const baselineState = /** @type {string} */ (baselineEntry.state);
      const candidateState = /** @type {string} */ (candidateEntry.state);
      if (baselineState === "unavailable" && candidateState === "implemented") {
        appendChange(changes, {
          code: "entrypoint_changed",
          compatibility: "additive",
          specifier,
          declarationPath: /** @type {string} */ (candidateEntry.typesPath).slice(2),
        });
      } else if (baselineState === "implemented" && candidateState === "unavailable") {
        appendChange(changes, {
          code: "entrypoint_changed",
          compatibility: "breaking",
          specifier,
          declarationPath: /** @type {string} */ (baselineEntry.typesPath).slice(2),
        });
      }
      if (
        baselineEntry.importPath !== candidateEntry.importPath ||
        baselineEntry.typesPath !== candidateEntry.typesPath
      ) {
        appendChange(changes, {
          code: "entrypoint_changed",
          compatibility: "breaking",
          specifier,
          declarationPath: /** @type {string} */ (candidateEntry.typesPath).slice(2),
        });
      }
    }
    const baselineMembers = membersByKey(baseline);
    const candidateMembers = membersByKey(candidate);
    for (const [key, baselineMember] of baselineMembers) {
      const candidateMember = candidateMembers.get(key);
      if (!candidateMember) {
        appendChange(changes, {
          code: "removed",
          compatibility: "breaking",
          specifier: /** @type {string} */ (baselineMember.specifier),
          declarationPath: /** @type {string} */ (baselineMember.declarationPath),
          symbol: /** @type {string} */ (baselineMember.symbol),
        });
      } else if (
        baselineMember.kind !== candidateMember.kind ||
        baselineMember.signature !== candidateMember.signature
      ) {
        appendChange(changes, {
          code: "changed",
          compatibility: "breaking",
          specifier: /** @type {string} */ (candidateMember.specifier),
          declarationPath: /** @type {string} */ (candidateMember.declarationPath),
          symbol: /** @type {string} */ (candidateMember.symbol),
        });
      }
    }
    for (const [key, candidateMember] of candidateMembers) {
      if (!baselineMembers.has(key)) {
        appendChange(changes, {
          code: "added",
          compatibility: "additive",
          specifier: /** @type {string} */ (candidateMember.specifier),
          declarationPath: /** @type {string} */ (candidateMember.declarationPath),
          symbol: /** @type {string} */ (candidateMember.symbol),
        });
      }
    }
    changes.sort((left, right) => {
      const leftKey = `${left.specifier}\0${left.code}\0${left.declarationPath}\0${left.symbol ?? ""}`;
      const rightKey = `${right.specifier}\0${right.code}\0${right.declarationPath}\0${right.symbol ?? ""}`;
      return compareCodeUnits(leftKey, rightKey);
    });
    const hasBreaking = changes.some((change) => change.compatibility === "breaking");
    const hasAdditive = changes.some((change) => change.compatibility === "additive");
    if (hasBreaking && releaseType !== "major") fail("BREAKING_CHANGE_UNDECLARED", "compatibility");
    const verdict = hasBreaking ? "breaking" : hasAdditive && releaseType === "patch"
      ? "review_required"
      : "compatible";
    const withoutDigest = {
      schemaVersion: 2,
      releaseType,
      verdict,
      baselineDigest: baseline.digest,
      candidateDigest: candidate.digest,
      changes,
    };
    const report = {
      ...withoutDigest,
      digest: taggedDigest("prologue-api-compatibility-report-v2", withoutDigest),
    };
    if (encoder.encode(canonicalJson(report)).byteLength > MAX_REPORT_BYTES) {
      fail("API_REPORT_BOUNDS_EXCEEDED", "compatibility");
    }
    return deepFreeze(report);
  } catch (error) {
    if (isApiReportError(error)) throw error;
    fail("API_COMPAT_INPUT_INVALID", "compatibility");
  }
}

/** @param {readonly string[]} argv @returns {{releaseType: "patch" | "minor" | "major"; format: "json" | "text"}} */
function parseCliArguments(argv) {
  if (
    argv.length !== 4 || argv[0] !== "--release-type" || argv[2] !== "--format" ||
    !["patch", "minor", "major"].includes(String(argv[1])) ||
    !["json", "text"].includes(String(argv[3]))
  ) {
    fail("API_INPUT_INVALID", "argv");
  }
  return {
    releaseType: /** @type {"patch" | "minor" | "major"} */ (argv[1]),
    format: /** @type {"json" | "text"} */ (argv[3]),
  };
}

/** @param {string} repositoryRoot @returns {Promise<Readonly<Record<string, unknown>>>} */
async function readFixedBaseline(repositoryRoot) {
  const path = join(repositoryRoot, "api-report/@prologue-sdk.api.md");
  try {
    const before = await fs.lstat(path, { bigint: true });
    if (!before.isFile() || before.isSymbolicLink()) {
      fail("API_BASELINE_INVALID", "baseline");
    }
    if (before.size > BigInt(MAX_REPORT_BYTES)) fail("API_REPORT_BOUNDS_EXCEEDED", "baseline");
    const bytes = new Uint8Array(await fs.readFile(path));
    const after = await fs.lstat(path, { bigint: true });
    if (
      !after.isFile() || after.isSymbolicLink() ||
      before.dev !== after.dev || before.ino !== after.ino || before.mode !== after.mode || before.size !== after.size
    ) {
      fail("API_BASELINE_INVALID", "baseline");
    }
    if (bytes.byteLength > MAX_REPORT_BYTES) fail("API_REPORT_BOUNDS_EXCEEDED", "baseline");
    return parseApiBaselineMarkdown(bytes);
  } catch (error) {
    if (isApiReportError(error)) throw error;
    if (/** @type {any} */ (error).code === "ENOENT") fail("API_BASELINE_MISSING", "baseline");
    fail("API_BASELINE_INVALID", "baseline");
  }
}

/** @param {unknown} error @returns {string} */
function serializeError(error) {
  const safe = isApiReportError(error)
    ? error
    : new ApiReportError("API_COMPAT_INPUT_INVALID", "compatibility");
  /** @type {Record<string, unknown>} */
  const body = { schemaVersion: 1, code: safe.code, retryable: false };
  const causeRef = Object.getOwnPropertyDescriptor(safe, "causeRef");
  if (causeRef && "value" in causeRef && typeof causeRef.value === "string") {
    body.causeRef = causeRef.value;
  }
  return `${canonicalJson(body)}\n`;
}

async function runCli() {
  const options = parseCliArguments(process.argv.slice(2));
  const baseline = await readFixedBaseline(REPOSITORY_ROOT);
  const candidate = await buildCurrentApiSurface({ repositoryRoot: process.cwd() });
  const report = compareApi({ baseline, candidate, releaseType: options.releaseType });
  if (options.format === "json") {
    process.stdout.write(`${canonicalJson(report)}\n`);
    return;
  }
  const changes = /** @type {readonly unknown[]} */ (report.changes);
  process.stdout.write(
    `verdict=${report.verdict} changes=${changes.length} baseline=${report.baselineDigest} candidate=${report.candidateDigest}\n`,
  );
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runCli().catch((error) => {
    process.stderr.write(serializeError(error));
    process.exitCode = isApiReportError(error) && error.code === "BREAKING_CHANGE_UNDECLARED" ? 1 : 2;
  });
}
