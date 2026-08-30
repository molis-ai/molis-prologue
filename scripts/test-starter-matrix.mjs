#!/usr/bin/env node
// @ts-check

import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const FIXTURE_ID = "FX-ITEM-01-107";
const FIXTURE_RELATIVE = "packages/sdk/test/fixtures/item-01/starter-activation-cut-mismatch.v1.json";
const PLAN_ARGV = Object.freeze(["scripts/generate-entrypoints.mjs", "--verify-only", "--json"]);
const MAX_PLAN_BYTES = 1048576;
const PLAN_TIMEOUT_MS = 120000;
const FIXTURE_KEYS = Object.freeze(["schemaVersion", "fixtureId", "contractVersion", "activationCut", "cases"]);
const RECEIPT_KEYS = Object.freeze(["schemaVersion", "status", "code", "required", "implemented"]);
const ACTIVATION_CUT_SIZE = 11;

/**
 * @param {string} code
 * @returns {never}
 */
function fail(code) {
  process.stderr.write(`${code}\n`);
  process.exit(1);
}

/**
 * @param {unknown} value
 * @param {readonly string[]} keys
 * @param {string} code
 * @returns {Readonly<Record<string, unknown>>}
 */
function closedRecord(value, keys, code) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) fail(code);
  const record = /** @type {Record<string, unknown>} */ (value);
  const actual = Object.keys(record);
  if (actual.length !== keys.length) fail(code);
  for (let index = 0; index < keys.length; index += 1) {
    if (actual[index] !== keys[index]) fail(code);
  }
  return Object.freeze({ ...record });
}

/**
 * @param {unknown} value
 * @param {string} code
 * @returns {readonly unknown[]}
 */
function closedArray(value, code) {
  if (!Array.isArray(value)) fail(code);
  return value;
}

/**
 * @param {unknown} value
 * @param {string} code
 * @returns {string}
 */
function closedSpecifier(value, code) {
  if (typeof value !== "string" || value.length < 1 || value.length > 256) fail(code);
  if (!value.startsWith("@prologue/sdk")) fail(code);
  return value;
}

/**
 * @param {readonly string[]} argv
 * @returns {string}
 */
function parseFixtureArgv(argv) {
  if (argv.length !== 2 || argv[0] !== "--fixture") fail("STARTER_MATRIX_INPUT_INVALID");
  const raw = argv[1];
  if (typeof raw !== "string" || raw.length < 1) fail("STARTER_MATRIX_INPUT_INVALID");
  if (raw === FIXTURE_ID) return resolve(ROOT, FIXTURE_RELATIVE);
  if (raw.includes("\0") || raw.includes("\\")) fail("STARTER_MATRIX_INPUT_INVALID");
  const resolved = isAbsolute(raw) ? resolve(raw) : resolve(ROOT, raw);
  if (resolved !== resolve(ROOT, FIXTURE_RELATIVE)) fail("STARTER_MATRIX_INPUT_INVALID");
  return resolved;
}

/**
 * @param {unknown} raw
 * @returns {{ activationCut: readonly string[] }}
 */
function parseFixture(raw) {
  const record = closedRecord(raw, FIXTURE_KEYS, "STARTER_MATRIX_INPUT_INVALID");
  if (record.schemaVersion !== 1 || record.fixtureId !== FIXTURE_ID || record.contractVersion !== 1) {
    fail("STARTER_MATRIX_INPUT_INVALID");
  }
  const activationCut = closedArray(record.activationCut, "STARTER_MATRIX_INPUT_INVALID").map((entry) =>
    closedSpecifier(entry, "STARTER_MATRIX_INPUT_INVALID"),
  );
  if (activationCut.length !== ACTIVATION_CUT_SIZE) fail("STARTER_MATRIX_INPUT_INVALID");
  const cases = closedArray(record.cases, "STARTER_MATRIX_INPUT_INVALID");
  if (cases.length !== 3) fail("STARTER_MATRIX_INPUT_INVALID");
  return Object.freeze({ activationCut: Object.freeze(activationCut) });
}

/**
 * @returns {Promise<string>}
 */
function readCurrentPlanJson() {
  return new Promise((resolvePlan, rejectPlan) => {
    const child = spawn(process.execPath, PLAN_ARGV, {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "pipe"],
    });
    /** @type {Buffer[]} */
    const chunks = [];
    let size = 0;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
    }, PLAN_TIMEOUT_MS);
    child.stdout.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_PLAN_BYTES) {
        child.kill("SIGTERM");
        return;
      }
      chunks.push(chunk);
    });
    child.stderr.on("data", () => {
      child.kill("SIGTERM");
    });
    child.on("error", () => {
      clearTimeout(timer);
      rejectPlan(new Error("STARTER_MATRIX_PLAN_UNAVAILABLE"));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut || code !== 0 || size < 1 || size > MAX_PLAN_BYTES) {
        rejectPlan(new Error("STARTER_MATRIX_PLAN_UNAVAILABLE"));
        return;
      }
      resolvePlan(Buffer.concat(chunks).toString("utf8"));
    });
  });
}

/**
 * @param {unknown} raw
 * @returns {readonly string[]}
 */
function implementedSpecifiers(raw) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) fail("STARTER_MATRIX_PLAN_UNAVAILABLE");
  const plan = /** @type {Record<string, unknown>} */ (raw);
  const entries = closedArray(plan.entries, "STARTER_MATRIX_PLAN_UNAVAILABLE");
  /** @type {string[]} */
  const implemented = [];
  for (const entry of entries) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) fail("STARTER_MATRIX_PLAN_UNAVAILABLE");
    const row = /** @type {Record<string, unknown>} */ (entry);
    if (typeof row.specifier !== "string") fail("STARTER_MATRIX_PLAN_UNAVAILABLE");
    if (row.state === "implemented") implemented.push(row.specifier);
  }
  return Object.freeze(implemented);
}

/**
 * @param {readonly string[]} required
 * @param {readonly string[]} implemented
 * @returns {boolean}
 */
function sameCut(required, implemented) {
  if (required.length !== implemented.length) return false;
  for (let index = 0; index < required.length; index += 1) {
    if (required[index] !== implemented[index]) return false;
  }
  return true;
}

/**
 * @param {readonly string[]} required
 * @param {readonly string[]} implemented
 * @returns {string}
 */
function mismatchReceipt(required, implemented) {
  const receipt = Object.freeze({
    schemaVersion: 1,
    status: "rejected",
    code: "STARTER_ACTIVATION_CUT_MISMATCH",
    required,
    implemented,
  });
  const keys = Object.keys(receipt);
  if (keys.length !== RECEIPT_KEYS.length) fail("STARTER_MATRIX_INPUT_INVALID");
  for (let index = 0; index < RECEIPT_KEYS.length; index += 1) {
    if (keys[index] !== RECEIPT_KEYS[index]) fail("STARTER_MATRIX_INPUT_INVALID");
  }
  return `${JSON.stringify(receipt)}\n`;
}

async function main() {
  const cwd = process.cwd();
  if (resolve(cwd) !== ROOT) fail("STARTER_MATRIX_INPUT_INVALID");
  const fixturePath = parseFixtureArgv(process.argv.slice(2));
  if (dirname(fixturePath) !== resolve(ROOT, "packages/sdk/test/fixtures/item-01")) {
    fail("STARTER_MATRIX_INPUT_INVALID");
  }
  let fixtureText;
  try {
    fixtureText = await readFile(fixturePath, "utf8");
  } catch {
    fail("STARTER_MATRIX_INPUT_INVALID");
  }
  let fixtureRaw;
  try {
    fixtureRaw = JSON.parse(fixtureText);
  } catch {
    fail("STARTER_MATRIX_INPUT_INVALID");
  }
  const fixture = parseFixture(fixtureRaw);
  let planText;
  try {
    planText = await readCurrentPlanJson();
  } catch {
    fail("STARTER_MATRIX_PLAN_UNAVAILABLE");
  }
  if (!planText.endsWith("\n") || planText.slice(0, -1).includes("\n")) fail("STARTER_MATRIX_PLAN_UNAVAILABLE");
  let planRaw;
  try {
    planRaw = JSON.parse(planText);
  } catch {
    fail("STARTER_MATRIX_PLAN_UNAVAILABLE");
  }
  const implemented = implementedSpecifiers(planRaw);
  if (sameCut(fixture.activationCut, implemented)) fail("STARTER_ACTIVATION_CUT_UNEXPECTED_MATCH");
  process.stdout.write(mismatchReceipt(fixture.activationCut, implemented));
}

void main().catch(() => {
  fail("STARTER_MATRIX_INPUT_INVALID");
});
