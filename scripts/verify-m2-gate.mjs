#!/usr/bin/env node
// @ts-check

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIGEST_TAG = "prologue-m2-gate-receipt-v1";
const SCHEMA_VERSION = 1;
export const PINNED_NODE = "24.14.0";
const RC_BUILD_ID = "obs-m2";
const REVISION = /^[0-9a-f]{40,64}$/u;
const DIGEST = /^sha256:[a-f0-9]{64}$/u;
const ABSOLUTE_PATH = /(?:^|[\\s"'`=(])(?:\/(?:Users|home|tmp|private|var|opt)\/|[A-Za-z]:\\)/u;
const SECRET = /sk-[A-Za-z0-9]{8,}/u;
const RECEIPT_KEYS = Object.freeze(["receiptDigest", "revision", "rows", "schemaVersion", "state"]);
const ROW_KEYS = Object.freeze([
  "command",
  "contractId",
  "evidenceKind",
  "id",
  "kind",
  "reasonCode",
  "requirementId",
  "result",
  "revision",
]);
const STATES = new Set(["pass", "fail", "not_run"]);
const KINDS = new Set(["mandatory", "optional"]);
const EVIDENCE_KINDS = new Set([
  "static",
  "unit",
  "composition",
  "inspect",
  "review",
  "consumer",
  "host",
  "provider",
]);
const RESULTS = new Set(["pass", "fail", "not_run"]);
const FAIL_CODES = Object.freeze([
  "FAILED",
  "STALE",
  "WRONG_REVISION",
  "MOCK_AS_HOST",
  "DEEP_IMPORT",
  "WORKSPACE_LINK",
  "FACADE_UNBOUND",
  "MISSING",
  "BLOCKER_OR_P1",
]);
const NOT_RUN_CODES = Object.freeze([
  "TOOLCHAIN_UNAVAILABLE",
  "CONSUMER_PREREQUISITE",
  "HOST_UNAVAILABLE",
  "HOST_SMOKE_UNAVAILABLE",
  "PROVIDER_UNAVAILABLE",
  "PROVIDER_SMOKE_UNAVAILABLE",
  "REVIEW_NOT_RUN",
]);
const FAIL_CODE_SET = new Set(FAIL_CODES);
const NOT_RUN_CODE_SET = new Set(NOT_RUN_CODES);

/** @typedef {"pass" | "fail" | "not_run"} M2GateState */
/** @typedef {"mandatory" | "optional"} M2GateRowKind */
/** @typedef {"static" | "unit" | "composition" | "inspect" | "review" | "consumer" | "host" | "provider"} M2GateEvidenceKind */
/**
 * @typedef {Readonly<{
 *   id: string;
 *   contractId: "CTR-ITEM-24-022";
 *   requirementId: string;
 *   command: string;
 *   kind: M2GateRowKind;
 *   evidenceKind: M2GateEvidenceKind;
 *   argv: readonly string[] | null;
 *   timeoutMs: number;
 * }>} M2GateCatalogRow
 */
/**
 * @typedef {Readonly<{
 *   id: string;
 *   contractId: "CTR-ITEM-24-022";
 *   requirementId: string;
 *   command: string;
 *   kind: M2GateRowKind;
 *   evidenceKind: M2GateEvidenceKind;
 *   result: M2GateState;
 *   revision: string;
 *   reasonCode: string | null;
 * }>} M2GateRowV1
 */
/**
 * @typedef {Readonly<{
 *   schemaVersion: 1;
 *   revision: string;
 *   state: M2GateState;
 *   rows: readonly M2GateRowV1[];
 *   receiptDigest: `sha256:${string}`;
 * }>} M2GateReceiptV1
 */
/**
 * @typedef {Readonly<{
 *   status: "ok";
 *   value: M2GateReceiptV1;
 * } | {
 *   status: "error";
 *   code: "M2_GATE_RECEIPT_INVALID";
 * }>} M2GateJudgeResultV1
 */

/** @type {readonly M2GateCatalogRow[]} */
export const M2_GATE_ROW_CATALOG = Object.freeze([
  catalog("typecheck", "M2-TYPECHECK", "mandatory", "static", "node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false", ["node_modules/typescript/bin/tsc", "--project", "tsconfig.typecheck.json", "--pretty", "false"], 120000),
  catalog("architecture", "M2-ARCHITECTURE", "mandatory", "static", "node scripts/check-architecture.mjs --verify-only", ["scripts/check-architecture.mjs", "--verify-only"], 180000),
  catalog("write-owners", "M2-WRITE-OWNERS", "mandatory", "static", "node scripts/check-write-owners.mjs", ["scripts/check-write-owners.mjs"], 180000),
  catalog("docs", "M2-DOCS", "mandatory", "static", "node scripts/check-docs.mjs", ["scripts/check-docs.mjs"], 120000),
  catalog("composition", "M2-COMPOSITION", "mandatory", "composition", "node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/m2-runtime-composition.test.ts --maxWorkers=1 --fileParallelism=false", ["node_modules/vitest/vitest.mjs", "run", "--no-cache", "packages/sdk/test/item-01/m2-runtime-composition.test.ts", "--maxWorkers=1", "--fileParallelism=false"], 360000),
  catalog("model", "M2-MODEL", "mandatory", "unit", "node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-call-production.test.ts packages/sdk/test/item-03/model-call-operation-ref.test.ts --maxWorkers=1 --fileParallelism=false", ["node_modules/vitest/vitest.mjs", "run", "--no-cache", "packages/sdk/test/item-03/model-call-production.test.ts", "packages/sdk/test/item-03/model-call-operation-ref.test.ts", "--maxWorkers=1", "--fileParallelism=false"], 360000),
  catalog("session", "M2-SESSION", "mandatory", "unit", "node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/m2-session-source.test.ts packages/sdk/test/item-04/m2-session-recovery.test.ts --maxWorkers=1 --fileParallelism=false", ["node_modules/vitest/vitest.mjs", "run", "--no-cache", "packages/sdk/test/item-04/m2-session-source.test.ts", "packages/sdk/test/item-04/m2-session-recovery.test.ts", "--maxWorkers=1", "--fileParallelism=false"], 360000),
  catalog("function", "M2-FUNCTION", "mandatory", "unit", "node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/m2-function-production.test.ts packages/sdk/test/item-05/m2-function-recovery.test.ts --maxWorkers=1 --fileParallelism=false", ["node_modules/vitest/vitest.mjs", "run", "--no-cache", "packages/sdk/test/item-05/m2-function-production.test.ts", "packages/sdk/test/item-05/m2-function-recovery.test.ts", "--maxWorkers=1", "--fileParallelism=false"], 360000),
  catalog("app-data", "M2-APPDATA", "mandatory", "unit", "node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-27/m2-app-data-source.test.ts packages/sdk/test/item-27/m2-app-data-recovery.test.ts --maxWorkers=1 --fileParallelism=false", ["node_modules/vitest/vitest.mjs", "run", "--no-cache", "packages/sdk/test/item-27/m2-app-data-source.test.ts", "packages/sdk/test/item-27/m2-app-data-recovery.test.ts", "--maxWorkers=1", "--fileParallelism=false"], 360000),
  catalog("installed-consumer", "M2-INSTALLED-CONSUMER", "mandatory", "composition", "node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/m2-installed-consumer.test.ts --maxWorkers=1 --fileParallelism=false", ["node_modules/vitest/vitest.mjs", "run", "--no-cache", "packages/sdk/test/item-01/m2-installed-consumer.test.ts", "--maxWorkers=1", "--fileParallelism=false"], 180000),
  catalog("facade-bound", "M2-FACADE-BOUND", "mandatory", "inspect", "inspect:facade-bound", null, 0),
  catalog("redline-deep-import", "M2-DEEP-IMPORT", "mandatory", "inspect", "inspect:deep-import", null, 0),
  catalog("redline-workspace-link", "M2-WORKSPACE-LINK", "mandatory", "inspect", "inspect:workspace-link", null, 0),
  catalog("review-blocker-p1", "M2-REVIEW", "mandatory", "review", "review:blocker-p1", null, 0),
  catalog("rc-tarball", "M2-RC-TARBALL", "mandatory", "consumer", "node scripts/build-sdk-rc.mjs", ["scripts/build-sdk-rc.mjs"], 180000),
  catalog("clean-consumer", "M2-CLEAN-CONSUMER", "mandatory", "consumer", "node scripts/test-clean-consumer.mjs", ["scripts/test-clean-consumer.mjs"], 180000),
  catalog("host-tauri", "M2-HOST-TAURI", "optional", "host", "smoke:tauri-host", null, 0),
  catalog("provider", "M2-PROVIDER", "optional", "provider", "smoke:model-provider", null, 0),
]);

const CATALOG_BY_ID = new Map(M2_GATE_ROW_CATALOG.map((row) => [row.id, row]));

/**
 * @param {string} id
 * @param {string} requirementId
 * @param {M2GateRowKind} kind
 * @param {M2GateEvidenceKind} evidenceKind
 * @param {string} command
 * @param {readonly string[] | null} argv
 * @param {number} timeoutMs
 * @returns {M2GateCatalogRow}
 */
function catalog(id, requirementId, kind, evidenceKind, command, argv, timeoutMs) {
  return Object.freeze({
    id,
    contractId: "CTR-ITEM-24-022",
    requirementId,
    command,
    kind,
    evidenceKind,
    argv,
    timeoutMs,
  });
}

/** @param {unknown} value */
function isPlainRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** @param {string} left @param {string} right */
function compareCodeUnits(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** @param {unknown} value @returns {string} */
export function canonicalM2GateJson(value) {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new TypeError("non-canonical-number");
    return String(value);
  }
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalM2GateJson(entry)).join(",")}]`;
  if (!isPlainRecord(value)) throw new TypeError("non-canonical-record");
  const keys = Object.keys(value).sort(compareCodeUnits);
  if (Reflect.ownKeys(value).length !== keys.length) throw new TypeError("non-canonical-key");
  return `{${keys
    .map((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        throw new TypeError("non-canonical-descriptor");
      }
      return `${JSON.stringify(key)}:${canonicalM2GateJson(descriptor.value)}`;
    })
    .join(",")}}`;
}

/** @param {string | Uint8Array} input @returns {`sha256:${string}`} */
function sha256(input) {
  return /** @type {`sha256:${string}`} */ (`sha256:${createHash("sha256").update(input).digest("hex")}`);
}

/** @param {unknown} value @returns {`sha256:${string}`} */
export function digestM2GatePayload(value) {
  return sha256(`${DIGEST_TAG}\0${canonicalM2GateJson(value)}`);
}

/** @param {string} text */
function containsForbiddenContent(text) {
  return ABSOLUTE_PATH.test(text) || SECRET.test(text) || text.includes("\n") || text.includes("sourceHash");
}

/**
 * @param {M2GateCatalogRow} catalogRow
 * @param {M2GateState} result
 * @param {string} revision
 * @param {string | null} reasonCode
 * @returns {M2GateRowV1}
 */
export function createM2GateRowV1(catalogRow, result, revision, reasonCode) {
  return Object.freeze({
    id: catalogRow.id,
    contractId: catalogRow.contractId,
    requirementId: catalogRow.requirementId,
    command: catalogRow.command,
    kind: catalogRow.kind,
    evidenceKind: catalogRow.evidenceKind,
    result,
    revision,
    reasonCode,
  });
}

/** @param {readonly M2GateRowV1[]} rows @returns {M2GateState} */
export function computeM2GateState(rows) {
  if (rows.some((row) => row.result === "fail")) return "fail";
  const mandatory = rows.filter((row) => row.kind === "mandatory");
  if (mandatory.length > 0 && mandatory.every((row) => row.result === "pass")) return "pass";
  return "not_run";
}

/**
 * @param {Readonly<{ revision: string; rows: readonly M2GateRowV1[] }>} input
 * @returns {M2GateReceiptV1}
 */
export function buildM2GateReceiptV1(input) {
  if (!REVISION.test(input.revision)) throw new TypeError("M2_GATE_RECEIPT_INVALID");
  const rows = Object.freeze(input.rows.map((row) => Object.freeze({ ...row })));
  const state = computeM2GateState(rows);
  const payload = Object.freeze({
    schemaVersion: SCHEMA_VERSION,
    revision: input.revision,
    state,
    rows,
  });
  return Object.freeze({
    ...payload,
    receiptDigest: digestM2GatePayload(payload),
  });
}

/** @param {unknown} candidate @returns {candidate is M2GateRowV1} */
function isClosedRow(candidate) {
  if (!isPlainRecord(candidate)) return false;
  const keys = Object.keys(candidate).sort(compareCodeUnits);
  if (keys.length !== ROW_KEYS.length || keys.some((key, index) => key !== ROW_KEYS[index])) return false;
  const catalogRow = CATALOG_BY_ID.get(/** @type {string} */ (candidate.id));
  if (!catalogRow) return false;
  if (candidate.contractId !== "CTR-ITEM-24-022") return false;
  if (candidate.requirementId !== catalogRow.requirementId) return false;
  if (candidate.command !== catalogRow.command) return false;
  if (candidate.kind !== catalogRow.kind || !KINDS.has(candidate.kind)) return false;
  if (candidate.evidenceKind !== catalogRow.evidenceKind || !EVIDENCE_KINDS.has(candidate.evidenceKind)) return false;
  if (!RESULTS.has(/** @type {string} */ (candidate.result))) return false;
  if (typeof candidate.revision !== "string" || !REVISION.test(candidate.revision)) return false;
  if (containsForbiddenContent(candidate.command) || containsForbiddenContent(candidate.id)) return false;
  if (candidate.result === "pass") return candidate.reasonCode === null;
  if (candidate.result === "fail") {
    return typeof candidate.reasonCode === "string" && FAIL_CODE_SET.has(candidate.reasonCode);
  }
  return typeof candidate.reasonCode === "string" && NOT_RUN_CODE_SET.has(candidate.reasonCode);
}

/** @param {unknown} candidate @returns {M2GateJudgeResultV1} */
export function judgeM2GateReceiptV1(candidate) {
  if (!isPlainRecord(candidate)) return { status: "error", code: "M2_GATE_RECEIPT_INVALID" };
  const keys = Object.keys(candidate).sort(compareCodeUnits);
  if (keys.length !== RECEIPT_KEYS.length || keys.some((key, index) => key !== RECEIPT_KEYS[index])) {
    return { status: "error", code: "M2_GATE_RECEIPT_INVALID" };
  }
  if (candidate.schemaVersion !== SCHEMA_VERSION) return { status: "error", code: "M2_GATE_RECEIPT_INVALID" };
  if (typeof candidate.revision !== "string" || !REVISION.test(candidate.revision)) {
    return { status: "error", code: "M2_GATE_RECEIPT_INVALID" };
  }
  if (!STATES.has(/** @type {string} */ (candidate.state))) return { status: "error", code: "M2_GATE_RECEIPT_INVALID" };
  if (typeof candidate.receiptDigest !== "string" || !DIGEST.test(candidate.receiptDigest)) {
    return { status: "error", code: "M2_GATE_RECEIPT_INVALID" };
  }
  if (!Array.isArray(candidate.rows) || candidate.rows.length !== M2_GATE_ROW_CATALOG.length) {
    return { status: "error", code: "M2_GATE_RECEIPT_INVALID" };
  }
  /** @type {M2GateRowV1[]} */
  const rows = [];
  for (const [index, row] of candidate.rows.entries()) {
    if (!isClosedRow(row)) return { status: "error", code: "M2_GATE_RECEIPT_INVALID" };
    const catalogRow = M2_GATE_ROW_CATALOG[index];
    if (row.id !== catalogRow.id) return { status: "error", code: "M2_GATE_RECEIPT_INVALID" };
    if (row.result === "pass" && row.revision !== candidate.revision) {
      return { status: "error", code: "M2_GATE_RECEIPT_INVALID" };
    }
    if ((row.evidenceKind === "host" || row.evidenceKind === "provider") && row.result === "pass") {
      return { status: "error", code: "M2_GATE_RECEIPT_INVALID" };
    }
    const encoded = canonicalM2GateJson(row);
    if (containsForbiddenContent(encoded)) return { status: "error", code: "M2_GATE_RECEIPT_INVALID" };
    rows.push(row);
  }
  const computed = computeM2GateState(rows);
  if (computed !== candidate.state) return { status: "error", code: "M2_GATE_RECEIPT_INVALID" };
  const expectedDigest = digestM2GatePayload({
    schemaVersion: SCHEMA_VERSION,
    revision: candidate.revision,
    state: computed,
    rows,
  });
  if (expectedDigest !== candidate.receiptDigest) return { status: "error", code: "M2_GATE_RECEIPT_INVALID" };
  const receipt = buildM2GateReceiptV1({ revision: candidate.revision, rows });
  if (receipt.receiptDigest !== candidate.receiptDigest || receipt.state !== candidate.state) {
    return { status: "error", code: "M2_GATE_RECEIPT_INVALID" };
  }
  return { status: "ok", value: receipt };
}

/**
 * @param {Readonly<{ compositionSource: string; packageInfoSource: string; createRuntimeSource: string }>} sources
 */
export function inspectM2Redlines(sources) {
  const composition = sources.compositionSource;
  const joined = `${sources.compositionSource}\n${sources.packageInfoSource}\n${sources.createRuntimeSource}`;
  const facadeBound =
    composition.includes("facadeBound: true") && !composition.includes("facadeBound: false");
  const deepImport =
    composition.includes("agent/core/application") ||
    /createM2ProductFunctionSourceV1[\s\S]{0,80}function\/core\/index/.test(composition) ||
    /createM2ModelCallSourceV1[\s\S]{0,80}model\/core\/index/.test(composition) ||
    /createM2SessionSourceV1[\s\S]{0,80}session\/core\/index/.test(composition) ||
    /createM2AppDataSourceV1[\s\S]{0,80}app-data\/core\/index/.test(composition);
  const workspaceLink = joined.includes("file:") || joined.includes("workspace:");
  return Object.freeze({
    facadeBound,
    deepImport,
    workspaceLink,
  });
}

/**
 * @param {string} revision
 * @param {Readonly<{ blocker: number | null; p1: number | null }>} review
 * @param {Readonly<{ facadeBound: boolean; deepImport: boolean; workspaceLink: boolean }>} redlines
 * @param {Readonly<Record<string, { result: M2GateState; reasonCode: string | null }>>} commandResults
 * @returns {M2GateReceiptV1}
 */
export function assembleM2GateReceiptV1(revision, review, redlines, commandResults) {
  const rows = M2_GATE_ROW_CATALOG.map((catalogRow) => {
    if (catalogRow.id === "facade-bound") {
      return createM2GateRowV1(
        catalogRow,
        redlines.facadeBound ? "pass" : "fail",
        revision,
        redlines.facadeBound ? null : "FACADE_UNBOUND",
      );
    }
    if (catalogRow.id === "redline-deep-import") {
      return createM2GateRowV1(
        catalogRow,
        redlines.deepImport ? "fail" : "pass",
        revision,
        redlines.deepImport ? "DEEP_IMPORT" : null,
      );
    }
    if (catalogRow.id === "redline-workspace-link") {
      return createM2GateRowV1(
        catalogRow,
        redlines.workspaceLink ? "fail" : "pass",
        revision,
        redlines.workspaceLink ? "WORKSPACE_LINK" : null,
      );
    }
    if (catalogRow.id === "review-blocker-p1") {
      if (review.blocker === null || review.p1 === null) {
        return createM2GateRowV1(catalogRow, "not_run", revision, "REVIEW_NOT_RUN");
      }
      if (review.blocker === 0 && review.p1 === 0) {
        return createM2GateRowV1(catalogRow, "pass", revision, null);
      }
      return createM2GateRowV1(catalogRow, "fail", revision, "BLOCKER_OR_P1");
    }
    if (catalogRow.id === "host-tauri") {
      return createM2GateRowV1(
        catalogRow,
        "not_run",
        revision,
        process.env.PROLOGUE_TAURI_HOST === "1" ? "HOST_SMOKE_UNAVAILABLE" : "HOST_UNAVAILABLE",
      );
    }
    if (catalogRow.id === "provider") {
      return createM2GateRowV1(
        catalogRow,
        "not_run",
        revision,
        process.env.PROLOGUE_MODEL_PROVIDER === "1" ? "PROVIDER_SMOKE_UNAVAILABLE" : "PROVIDER_UNAVAILABLE",
      );
    }
    const commandResult = commandResults[catalogRow.id];
    if (!commandResult) return createM2GateRowV1(catalogRow, "fail", revision, "MISSING");
    return createM2GateRowV1(catalogRow, commandResult.result, revision, commandResult.reasonCode);
  });
  return buildM2GateReceiptV1({ revision, rows });
}

/** @param {NodeJS.ProcessEnv} env */
function childEnv(env) {
  const next = { ...env };
  delete next.FORCE_COLOR;
  next.NO_COLOR = "1";
  next.CI = "1";
  return next;
}

/**
 * @param {readonly string[]} argv
 * @param {number} timeoutMs
 */
async function runNodeCommand(argv, timeoutMs) {
  try {
    const result = await execFileAsync(process.execPath, argv, {
      cwd: ROOT,
      timeout: timeoutMs,
      maxBuffer: 2 * 1024 * 1024,
      env: childEnv(process.env),
    });
    return { exitCode: 0, stdout: String(result.stdout ?? ""), stderr: String(result.stderr ?? "") };
  } catch (error) {
    const err = /** @type {NodeJS.ErrnoException & { stdout?: string; stderr?: string; status?: number; killed?: boolean }} */ (error);
    return {
      exitCode: typeof err.status === "number" ? err.status : 1,
      stdout: String(err.stdout ?? ""),
      stderr: String(err.stderr ?? ""),
    };
  }
}

/** @param {string} id @param {{ exitCode: number; stdout: string; stderr: string }} run */
function interpretCommand(id, run) {
  if (id === "typecheck") return run.exitCode === 0 ? pass() : fail();
  if (id === "architecture") {
    return run.exitCode === 0 && run.stdout.includes("ARCHITECTURE_VALID") ? pass() : fail();
  }
  if (id === "write-owners") {
    return run.exitCode === 0 && run.stdout.includes("WRITE_OWNER_OK") ? pass() : fail();
  }
  if (id === "docs") {
    return run.exitCode === 0 && run.stdout.includes("DOCS_VALID") ? pass() : fail();
  }
  if (
    id === "composition" ||
    id === "model" ||
    id === "session" ||
    id === "function" ||
    id === "app-data" ||
    id === "installed-consumer"
  ) {
    return run.exitCode === 0 ? pass() : fail();
  }
  return fail();
}

function pass() {
  return { result: /** @type {M2GateState} */ ("pass"), reasonCode: /** @type {null} */ (null) };
}

function fail() {
  return { result: /** @type {M2GateState} */ ("fail"), reasonCode: "FAILED" };
}

function notRun(code) {
  return { result: /** @type {M2GateState} */ ("not_run"), reasonCode: code };
}

/**
 * @param {Readonly<{ nodeVersion: string }>} input
 */
export function planM2ConsumerLaunchV1(input) {
  if (input.nodeVersion !== PINNED_NODE) {
    return Object.freeze({
      rc: Object.freeze({ action: "skip", reasonCode: "TOOLCHAIN_UNAVAILABLE" }),
      consumer: Object.freeze({ action: "skip", reasonCode: "CONSUMER_PREREQUISITE" }),
    });
  }
  return Object.freeze({
    rc: Object.freeze({
      action: "run",
      catalogCommand: "node scripts/build-sdk-rc.mjs",
      extraFlags: Object.freeze(["--scratch", "--build-id"]),
      buildId: RC_BUILD_ID,
    }),
    consumer: Object.freeze({
      action: "run",
      catalogCommand: "node scripts/test-clean-consumer.mjs",
      extraFlags: Object.freeze(["--candidate-root", "--candidate-build-id", "--candidate-locator-ref"]),
      buildId: RC_BUILD_ID,
    }),
  });
}

/** @param {string} stdout */
export function parseRcCandidateLocatorV1(stdout) {
  const lines = stdout.trim().split("\n").filter((line) => line.length > 0);
  const line = lines.length === 0 ? "" : lines[lines.length - 1];
  try {
    const parsed = JSON.parse(line);
    if (!isPlainRecord(parsed)) return null;
    if (parsed.status !== "verified") return null;
    if (parsed.buildId !== RC_BUILD_ID) return null;
    if (typeof parsed.rcCandidateLocatorRef !== "string" || !DIGEST.test(parsed.rcCandidateLocatorRef)) return null;
    return parsed.rcCandidateLocatorRef;
  } catch {
    return null;
  }
}

/** @returns {Promise<string>} */
export async function readCurrentRevision() {
  const result = await execFileAsync("git", ["rev-parse", "HEAD"], {
    cwd: ROOT,
    timeout: 15000,
    encoding: "utf8",
  });
  const revision = result.stdout.trim();
  if (!REVISION.test(revision)) throw new TypeError("M2_GATE_RECEIPT_INVALID");
  return revision;
}

/**
 * @param {Readonly<{ reviewBlocker: number | null; reviewP1: number | null }>} options
 * @returns {Promise<M2GateReceiptV1>}
 */
export async function runM2GateV1(options) {
  const revision = await readCurrentRevision();
  const [compositionSource, packageInfoSource, createRuntimeSource] = await Promise.all([
    readFile(resolve(ROOT, "packages/sdk/src/composition/m2-runtime.ts"), "utf8"),
    readFile(resolve(ROOT, "packages/sdk/src/package-info.ts"), "utf8"),
    readFile(resolve(ROOT, "packages/sdk/src/composition/create-runtime.ts"), "utf8"),
  ]);
  const redlines = inspectM2Redlines({ compositionSource, packageInfoSource, createRuntimeSource });
  /** @type {Record<string, { result: M2GateState; reasonCode: string | null }>} */
  const commandResults = {};
  const launch = planM2ConsumerLaunchV1({ nodeVersion: process.versions.node });
  let scratchRoot = "";
  let locatorRef = "";
  try {
    for (const catalogRow of M2_GATE_ROW_CATALOG) {
      if (catalogRow.argv === null) continue;
      if (catalogRow.id === "rc-tarball") {
        if (launch.rc.action === "skip") {
          commandResults[catalogRow.id] = notRun(launch.rc.reasonCode);
          continue;
        }
        scratchRoot = await realpath(await mkdtemp(join(tmpdir(), "prologue-m2-gate-rc-")));
        const run = await runNodeCommand(
          ["scripts/build-sdk-rc.mjs", "--scratch", scratchRoot, "--build-id", RC_BUILD_ID],
          catalogRow.timeoutMs,
        );
        const interpreted = interpretRc(run);
        commandResults[catalogRow.id] = interpreted;
        if (interpreted.result === "pass") {
          locatorRef = parseRcCandidateLocatorV1(run.stdout) ?? "";
          if (locatorRef === "") commandResults[catalogRow.id] = fail();
        }
        continue;
      }
      if (catalogRow.id === "clean-consumer") {
        const rc = commandResults["rc-tarball"];
        if (launch.consumer.action === "skip" || rc?.result !== "pass" || locatorRef === "" || scratchRoot === "") {
          commandResults[catalogRow.id] = notRun("CONSUMER_PREREQUISITE");
          continue;
        }
        const run = await runNodeCommand(
          [
            "scripts/test-clean-consumer.mjs",
            "--candidate-root",
            scratchRoot,
            "--candidate-build-id",
            RC_BUILD_ID,
            "--candidate-locator-ref",
            locatorRef,
          ],
          catalogRow.timeoutMs,
        );
        commandResults[catalogRow.id] = run.exitCode === 0 ? pass() : fail();
        continue;
      }
      commandResults[catalogRow.id] = interpretCommand(
        catalogRow.id,
        await runNodeCommand(catalogRow.argv, catalogRow.timeoutMs),
      );
    }
  } finally {
    if (scratchRoot !== "") {
      await rm(scratchRoot, { recursive: true, force: true }).catch(() => undefined);
    }
  }
  return assembleM2GateReceiptV1(
    revision,
    { blocker: options.reviewBlocker, p1: options.reviewP1 },
    redlines,
    commandResults,
  );
}

/** @param {{ exitCode: number; stdout: string; stderr: string }} run */
function interpretRc(run) {
  const text = `${run.stdout}\n${run.stderr}`;
  if (text.includes("BUILD_INPUT_INVALID") && process.versions.node !== PINNED_NODE) {
    return notRun("TOOLCHAIN_UNAVAILABLE");
  }
  return run.exitCode === 0 ? pass() : fail();
}

/** @param {readonly string[]} argv */
function parseCli(argv) {
  /** @type {{ out: string | null; reviewBlocker: number | null; reviewP1: number | null }} */
  const options = { out: null, reviewBlocker: null, reviewP1: null };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (flag === "--out" && typeof value === "string") {
      options.out = value;
      index += 1;
      continue;
    }
    if (flag === "--review-blocker" && typeof value === "string" && /^\d+$/u.test(value)) {
      options.reviewBlocker = Number(value);
      index += 1;
      continue;
    }
    if (flag === "--review-p1" && typeof value === "string" && /^\d+$/u.test(value)) {
      options.reviewP1 = Number(value);
      index += 1;
      continue;
    }
    throw new TypeError("M2_GATE_RECEIPT_INVALID");
  }
  return options;
}

async function main() {
  const options = parseCli(process.argv.slice(2));
  const receipt = await runM2GateV1({
    reviewBlocker: options.reviewBlocker,
    reviewP1: options.reviewP1,
  });
  const judged = judgeM2GateReceiptV1(receipt);
  if (judged.status !== "ok") {
    process.stderr.write("M2_GATE_RECEIPT_INVALID\n");
    process.exitCode = 1;
    return;
  }
  const encoded = `${canonicalM2GateJson(judged.value)}\n`;
  process.stdout.write(encoded);
  if (options.out !== null) {
    const target = isAbsolute(options.out) ? options.out : resolve(process.cwd(), options.out);
    await writeFile(target, encoded);
  }
  process.exitCode = judged.value.state === "fail" ? 1 : 0;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => {
    process.stderr.write("M2_GATE_RECEIPT_INVALID\n");
    process.exitCode = 1;
  });
}
