#!/usr/bin/env node
// @ts-check

import { spawn } from "node:child_process";
import { constants as cryptoConstants, createHash, randomBytes } from "node:crypto";
import {
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const PACKAGE_NAME = "@prologue/sdk";
const FUNCTION_SPECIFIER = "@prologue/sdk/function";
const FUNCTION_P0_PATH = "packages/sdk/src/function-p0.ts";
const MODEL_SPECIFIER = "@prologue/sdk/model";
const MODEL_P0_PATH = "packages/sdk/src/model-p0.ts";
const SESSION_SPECIFIER = "@prologue/sdk/session";
const SESSION_P0_PATH = "packages/sdk/src/session-p0.ts";
const APP_DATA_SPECIFIER = "@prologue/sdk/app-data";
const APP_DATA_P0_PATH = "packages/sdk/src/app-data-p0.ts";
const AGENT_SPECIFIER = "@prologue/sdk/agent";
const AGENT_P0_PATH = "packages/sdk/src/agent-p0.ts";
const TOOL_SPECIFIER = "@prologue/sdk/tool";
const TOOL_P0_PATH = "packages/sdk/src/tool-p0.ts";
const PERMISSIONS_SPECIFIER = "@prologue/sdk/permissions";
const PERMISSIONS_P0_PATH = "packages/sdk/src/permissions-p0.ts";
const TESTING_SPECIFIER = "@prologue/sdk/testing";
const TESTING_P0_PATH = "packages/sdk/src/testing-p0.ts";
const HOST_TAURI_SPECIFIER = "@prologue/sdk/host/tauri";
const HOST_TAURI_VALUE_PATH = "packages/sdk/src/host-tauri-value.ts";
const PACKAGE_VERSION = "1.0.0-rc.3";
const TYPESCRIPT_VERSION = "5.9.3";
const DIGEST = /^sha256:[a-f0-9]{64}$/u;
const BUILD_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;
const PACKAGE_VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u;
const SOURCE_REVISION = /^[0-9a-f]{40,64}$/u;
const SCRATCH_REF = /^clean-consumer:[a-f0-9]{64}$/u;
const MAX_EXAMPLE_FILE_BYTES = 1_048_576;
const MAX_RECIPE_BYTES = 8_388_608;
const MAX_PLAN_BYTES = 1_048_576;
const MAX_REPORT_BYTES = 16_777_216;
const MAX_LOCATOR_BYTES = 16_384;
const MAX_MANIFEST_BYTES = 1_048_576;
const MAX_SBOM_BYTES = 16_777_216;
const MAX_TARBALL_BYTES = 67_108_864;
const MAX_COMMAND_OUTPUT_BYTES = 65_536;
const COMMAND_TIMEOUT_MS = 120_000;
const ERROR_CODES = new Set([
  "CLEAN_CONSUMER_RECIPE_INVALID",
  "CLEAN_CONSUMER_IDENTITY_MISMATCH",
  "CLEAN_CONSUMER_DEPENDENCY_INVALID",
  "CLEAN_CONSUMER_IMPORT_SET_INVALID",
  "CLEAN_CONSUMER_EXECUTION_SET_MISMATCH",
  "CLEAN_CONSUMER_RECEIPT_INVALID",
  "CLEAN_CONSUMER_INSTALL_FAILED",
  "CLEAN_CONSUMER_TYPECHECK_FAILED",
  "CLEAN_CONSUMER_RUNTIME_FAILED",
  "CLEAN_CONSUMER_CLEANUP_FAILED",
]);
const EXPECTED_SPECIFIERS = Object.freeze([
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
]);
const ENTRYPOINT_ENVIRONMENT_ORDER = Object.freeze(["node", "browser", "tauri"]);

/** @type {WeakMap<Error, string>} */
const ISSUED_ERRORS = new WeakMap();

class CleanConsumerError extends Error {
  /** @param {unknown} candidate */
  constructor(candidate) {
    const code = typeof candidate === "string" && ERROR_CODES.has(candidate)
      ? candidate
      : "CLEAN_CONSUMER_IDENTITY_MISMATCH";
    super(code);
    Object.defineProperty(this, "name", { configurable: true, enumerable: false, value: "CleanConsumerError" });
    Object.defineProperty(this, "stack", { configurable: true, enumerable: false, value: `CleanConsumerError: ${code}` });
    Object.defineProperty(this, "code", { configurable: true, enumerable: true, value: code });
    Object.defineProperty(this, "retryable", { configurable: true, enumerable: true, value: false });
  }
}

/** @param {string} code @returns {never} */
function fail(code) {
  const error = new CleanConsumerError(code);
  ISSUED_ERRORS.set(error, code);
  throw error;
}

/** @param {unknown} error @param {string} fallback */
function issuedCode(error, fallback) {
  try {
    if (error !== null && (typeof error === "object" || typeof error === "function")) {
      return ISSUED_ERRORS.get(/** @type {Error} */ (error)) ?? fallback;
    }
  } catch {
    // Hostile thrown values never select the public code.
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

/** @param {unknown} value @param {readonly string[]} keys @param {string} code @returns {Record<string, unknown>} */
function closedRecord(value, keys, code) {
  if (!isPlainObject(value)) fail(code);
  let ownKeys;
  try {
    ownKeys = Reflect.ownKeys(value);
  } catch {
    fail(code);
  }
  const expected = [...keys].sort(compareText);
  const actual = Object.keys(value).sort(compareText);
  if (ownKeys.length !== expected.length || actual.length !== expected.length ||
    actual.some((key, index) => key !== expected[index])) fail(code);
  for (const key of actual) {
    let descriptor;
    try {
      descriptor = Object.getOwnPropertyDescriptor(value, key);
    } catch {
      fail(code);
    }
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) fail(code);
  }
  return value;
}

/** @param {unknown} value @param {string} code */
function closedArray(value, code) {
  if (!Array.isArray(value) || Reflect.ownKeys(value).length !== value.length + 1) fail(code);
  return [...value];
}

/** @param {unknown} value @returns {string} */
function canonicalJson(value) {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new TypeError("non-canonical-number");
    return String(value);
  }
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  if (!isPlainObject(value)) throw new TypeError("non-canonical-object");
  const keys = Object.keys(value).sort(compareText);
  if (Reflect.ownKeys(value).length !== keys.length) throw new TypeError("non-canonical-keys");
  return `{${keys.map((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) throw new TypeError("non-canonical-descriptor");
    return `${JSON.stringify(key)}:${canonicalJson(descriptor.value)}`;
  }).join(",")}}`;
}

/** @param {string | Uint8Array} input */
function sha256(input) {
  return `sha256:${createHash("sha256").update(input).digest("hex")}`;
}

/** @param {string} tag @param {unknown} value */
function taggedDigest(tag, value) {
  return sha256(`${tag}\0${canonicalJson(value)}`);
}

/** @template T @param {T} value @returns {T} */
function deepFreeze(value) {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const key of Reflect.ownKeys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor && "value" in descriptor) deepFreeze(descriptor.value);
    }
    Object.freeze(value);
  }
  return value;
}

/** @param {unknown} value */
function isDigest(value) {
  return typeof value === "string" && DIGEST.test(value);
}

/** @param {unknown} value @returns {value is string} */
function isSafeText(value) {
  return typeof value === "string" && value.length > 0 && !value.includes("\0") && Buffer.byteLength(value, "utf8") <= MAX_EXAMPLE_FILE_BYTES;
}

/**
 * Copy one non-empty canonical environment subset without inferring it from the
 * entrypoint name. The durable entrypoint plan remains the environment owner.
 * @param {unknown} value
 * @param {string} code
 * @returns {Array<"node" | "browser" | "tauri">}
 */
function copyEnvironments(value, code) {
  const raw = closedArray(value, code);
  if (raw.length === 0 || raw.length > ENTRYPOINT_ENVIRONMENT_ORDER.length) fail(code);
  /** @type {Array<"node" | "browser" | "tauri">} */
  const environments = [];
  let priorIndex = -1;
  for (const environment of raw) {
    const index = typeof environment === "string"
      ? ENTRYPOINT_ENVIRONMENT_ORDER.findIndex((candidate) => candidate === environment)
      : -1;
    if (index <= priorIndex) fail(code);
    priorIndex = index;
    environments.push(/** @type {"node" | "browser" | "tauri"} */ (environment));
  }
  return environments;
}

/** @param {boolean} implemented @param {readonly string[]} environments @param {string} harnessEnvironment */
function cleanConsumerExpectation(implemented, environments, harnessEnvironment) {
  if (!implemented) {
    return {
      expectedExecution: /** @type {const} */ ("not_applicable"),
      expectedCapabilityEvidence: /** @type {const} */ ("unavailable"),
      reason: /** @type {const} */ ("ENTRYPOINT_SOURCE_UNAVAILABLE"),
    };
  }
  if (!environments.includes(harnessEnvironment)) {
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

/** @param {string} specifier */
function expectedTargets(specifier) {
  const suffix = specifier === PACKAGE_NAME ? "index" : specifier.slice(PACKAGE_NAME.length + 1);
  return { importPath: `./dist/${suffix}.js`, typesPath: `./dist/${suffix}.d.ts` };
}

/** @param {string} specifier */
function expectedExportKey(specifier) {
  return specifier === PACKAGE_NAME ? "." : `.${specifier.slice(PACKAGE_NAME.length)}`;
}

/** @param {string} importPath */
function generatedSourcePath(importPath) {
  return `packages/sdk/src/${importPath.slice("./dist/".length, -".js".length)}.ts`;
}

/** @param {string} specifier */
function generatedBodyKind(specifier) {
  if (specifier === PACKAGE_NAME) return "root-package-info-reexport-v1";
  if (specifier === FUNCTION_SPECIFIER) return "function-p0-types-reexport-v1";
  if (specifier === MODEL_SPECIFIER) return "model-p0-types-reexport-v1";
  if (specifier === SESSION_SPECIFIER) return "session-p0-types-reexport-v1";
  if (specifier === APP_DATA_SPECIFIER) return "app-data-p0-types-reexport-v1";
  if (specifier === AGENT_SPECIFIER) return "agent-p0-types-reexport-v1";
  if (specifier === TOOL_SPECIFIER) return "tool-p0-types-reexport-v1";
  if (specifier === PERMISSIONS_SPECIFIER) return "permissions-p0-types-reexport-v1";
  if (specifier === TESTING_SPECIFIER) return "testing-p0-types-reexport-v1";
  if (specifier === HOST_TAURI_SPECIFIER) return "host-tauri-value-reexport-v1";
  return "unavailable-empty-module-v1";
}

/** @param {string} specifier */
function generatedPayload(specifier) {
  if (specifier === PACKAGE_NAME) return 'export * from "./package-info.js";\n';
  if (specifier === FUNCTION_SPECIFIER) return 'export * from "./function-p0.js";\n';
  if (specifier === MODEL_SPECIFIER) return 'export * from "./model-p0.js";\n';
  if (specifier === SESSION_SPECIFIER) return 'export * from "./session-p0.js";\n';
  if (specifier === APP_DATA_SPECIFIER) return 'export * from "./app-data-p0.js";\n';
  if (specifier === AGENT_SPECIFIER) return 'export * from "./agent-p0.js";\n';
  if (specifier === TOOL_SPECIFIER) return 'export * from "./tool-p0.js";\n';
  if (specifier === PERMISSIONS_SPECIFIER) return 'export * from "./permissions-p0.js";\n';
  if (specifier === TESTING_SPECIFIER) return 'export * from "./testing-p0.js";\n';
  if (specifier === HOST_TAURI_SPECIFIER) return 'export { createTauriHost } from "../host-tauri-value.js";\n';
  return "export {};\n";
}

/** @param {unknown} value @param {readonly string[]} expected @param {string} code */
function copyStringArray(value, expected, code) {
  const entries = closedArray(value, code);
  if (entries.length !== expected.length || entries.some((entry, index) => entry !== expected[index])) fail(code);
  return [...expected];
}

/** @param {string} text @param {string} code */
function parseJsonText(text, code) {
  try {
    return JSON.parse(text);
  } catch {
    fail(code);
  }
}

/** @param {string} source @param {readonly string[]} specifiers */
function validateImportSet(source, specifiers) {
  if (/@adeptify\//u.test(source) || /@prologue\/sdk\/(?:dist|src)(?:\/|")/u.test(source) || /\bimport\s*\(/u.test(source)) {
    fail("CLEAN_CONSUMER_IMPORT_SET_INVALID");
  }
  const found = [...source.matchAll(/\bfrom\s+"([^"]+)"/gu)].map((match) => match[1]);
  if (found.length !== specifiers.length || new Set(found).size !== found.length ||
    found.some((specifier, index) => specifier !== specifiers[index])) fail("CLEAN_CONSUMER_IMPORT_SET_INVALID");
  for (const specifier of specifiers) {
    const escaped = specifier.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    const pattern = specifier === PACKAGE_NAME
      ? new RegExp(`from "${escaped}"`, "u")
      : new RegExp(`import type \\* as [A-Za-z][A-Za-z0-9]* from "${escaped}"`, "u");
    if (!pattern.test(source)) fail("CLEAN_CONSUMER_IMPORT_SET_INVALID");
  }
}

/** @param {unknown} input */
function validateCleanConsumerRecipeUnchecked(input) {
  const code = "CLEAN_CONSUMER_RECIPE_INVALID";
  const root = closedRecord(input, [
    "schemaVersion", "fixtureId", "packageName", "harnessEnvironment", "network", "candidate",
    "dependencySubstitution", "files", "entries", "recipeDigest",
  ], code);
  const harnessEnvironment = root.harnessEnvironment;
  if (root.schemaVersion !== 2 || root.fixtureId !== "FX-ITEM-01-006" || root.packageName !== PACKAGE_NAME ||
    harnessEnvironment !== "node" || root.network !== "disabled" || !isDigest(root.recipeDigest)) fail(code);
  const candidate = closedRecord(root.candidate, [
    "packageVersion", "buildManifestDigest", "apiReportDigest", "entrypointPlanDigest", "tarballDigest",
  ], code);
  if (candidate.packageVersion !== PACKAGE_VERSION || !isDigest(candidate.buildManifestDigest) ||
    !isDigest(candidate.apiReportDigest) || !isDigest(candidate.entrypointPlanDigest) || !isDigest(candidate.tarballDigest)) fail(code);
  const dependency = closedRecord(root.dependencySubstitution, ["packageManifestSpec", "tarballRelativeRef"], code);
  if (dependency.packageManifestSpec !== "file:./vendor/prologue-sdk.tgz" ||
    dependency.tarballRelativeRef !== "vendor/prologue-sdk.tgz") fail("CLEAN_CONSUMER_DEPENDENCY_INVALID");
  const files = closedRecord(root.files, ["package.json", "src/index.ts", "tsconfig.json"], code);
  const packageText = files["package.json"];
  const sourceText = files["src/index.ts"];
  const tsconfigText = files["tsconfig.json"];
  if (!isSafeText(packageText) || !isSafeText(sourceText) || !isSafeText(tsconfigText)) fail(code);
  const packageJson = closedRecord(parseJsonText(packageText, "CLEAN_CONSUMER_DEPENDENCY_INVALID"), [
    "name", "version", "private", "type", "dependencies",
  ], "CLEAN_CONSUMER_DEPENDENCY_INVALID");
  const dependencies = closedRecord(packageJson.dependencies, [PACKAGE_NAME], "CLEAN_CONSUMER_DEPENDENCY_INVALID");
  if (packageJson.name !== "prologue-clean-consumer" || packageJson.version !== "0.0.0" || packageJson.private !== true ||
    packageJson.type !== "module" || dependencies[PACKAGE_NAME] !== "file:./vendor/prologue-sdk.tgz") {
    fail("CLEAN_CONSUMER_DEPENDENCY_INVALID");
  }
  const tsconfig = closedRecord(parseJsonText(tsconfigText, code), ["compilerOptions", "include"], code);
  const compilerOptions = closedRecord(tsconfig.compilerOptions, [
    "target", "module", "moduleResolution", "strict", "noEmit", "skipLibCheck", "verbatimModuleSyntax",
  ], code);
  if (canonicalJson(compilerOptions) !== canonicalJson({
    target: "ES2024", module: "NodeNext", moduleResolution: "NodeNext", strict: true,
    noEmit: true, skipLibCheck: true, verbatimModuleSyntax: true,
  }) || canonicalJson(closedArray(tsconfig.include, code)) !== canonicalJson(["src/index.ts"])) fail(code);
  const rawEntries = closedArray(root.entries, code);
  if (rawEntries.length !== EXPECTED_SPECIFIERS.length) fail(code);
  const entries = rawEntries.map((rawEntry, index) => {
    const specifier = EXPECTED_SPECIFIERS[index];
    if (specifier === undefined) fail(code);
    const entry = closedRecord(rawEntry, [
      "specifier", "plannedState", "environments", "importPath", "typesPath", "declarationDigest", "memberCount",
      "expectedExecution", "expectedCapabilityEvidence", "reason",
    ], code);
    if (entry.plannedState !== "implemented" && entry.plannedState !== "unavailable") fail(code);
    const plannedState = entry.plannedState;
    const environments = copyEnvironments(entry.environments, code);
    const targets = expectedTargets(specifier);
    const expectation = cleanConsumerExpectation(plannedState === "implemented", environments, harnessEnvironment);
    if (entry.specifier !== specifier ||
      entry.importPath !== targets.importPath || entry.typesPath !== targets.typesPath || !isDigest(entry.declarationDigest) ||
      !Number.isSafeInteger(entry.memberCount) || Number(entry.memberCount) < 0 || Number(entry.memberCount) > 50_000 ||
      (plannedState === "implemented" ? Number(entry.memberCount) < 1 : entry.memberCount !== 0) ||
      entry.expectedExecution !== expectation.expectedExecution ||
      entry.expectedCapabilityEvidence !== expectation.expectedCapabilityEvidence ||
      entry.reason !== expectation.reason) fail(code);
    return {
      specifier,
      plannedState,
      environments,
      importPath: targets.importPath,
      typesPath: targets.typesPath,
      declarationDigest: /** @type {string} */ (entry.declarationDigest),
      memberCount: Number(entry.memberCount),
      expectedExecution: expectation.expectedExecution,
      expectedCapabilityEvidence: expectation.expectedCapabilityEvidence,
      reason: expectation.reason,
    };
  });
  validateImportSet(sourceText, entries.map((entry) => entry.specifier));
  const withoutDigest = {
    schemaVersion: 2,
    fixtureId: "FX-ITEM-01-006",
    packageName: PACKAGE_NAME,
    harnessEnvironment: "node",
    network: "disabled",
    candidate: {
      packageVersion: PACKAGE_VERSION,
      buildManifestDigest: /** @type {string} */ (candidate.buildManifestDigest),
      apiReportDigest: /** @type {string} */ (candidate.apiReportDigest),
      entrypointPlanDigest: /** @type {string} */ (candidate.entrypointPlanDigest),
      tarballDigest: /** @type {string} */ (candidate.tarballDigest),
    },
    dependencySubstitution: {
      packageManifestSpec: "file:./vendor/prologue-sdk.tgz",
      tarballRelativeRef: "vendor/prologue-sdk.tgz",
    },
    files: { "package.json": packageText, "src/index.ts": sourceText, "tsconfig.json": tsconfigText },
    entries,
  };
  if (Buffer.byteLength(canonicalJson(withoutDigest), "utf8") > MAX_RECIPE_BYTES ||
    root.recipeDigest !== taggedDigest("prologue-clean-consumer-recipe-v2", withoutDigest)) fail(code);
  return deepFreeze({ ...withoutDigest, recipeDigest: /** @type {string} */ (root.recipeDigest) });
}

/**
 * Validate and defensively freeze one generated CleanConsumerRecipe/2.
 * @param {unknown} input
 */
export function validateCleanConsumerRecipe(input) {
  try {
    return validateCleanConsumerRecipeUnchecked(input);
  } catch (error) {
    throw new CleanConsumerError(issuedCode(error, "CLEAN_CONSUMER_RECIPE_INVALID"));
  }
}

/** @param {unknown} input */
function validatePlan(input) {
  const code = "CLEAN_CONSUMER_IDENTITY_MISMATCH";
  const plan = closedRecord(input, [
    "schemaVersion", "packageName", "packageVersion", "exportManifestDigest", "packageManifestDigest",
    "sourceBindingSetDigest", "generationIdentityDigest", "entries", "planDigest",
  ], code);
  if (plan.schemaVersion !== 1 || plan.packageName !== PACKAGE_NAME || plan.packageVersion !== PACKAGE_VERSION ||
    !isDigest(plan.exportManifestDigest) || !isDigest(plan.packageManifestDigest) || !isDigest(plan.sourceBindingSetDigest) ||
    !isDigest(plan.generationIdentityDigest) || !isDigest(plan.planDigest)) fail(code);
  const rawEntries = closedArray(plan.entries, code);
  if (rawEntries.length !== EXPECTED_SPECIFIERS.length) fail(code);
  const entries = rawEntries.map((rawEntry, index) => {
    const specifier = EXPECTED_SPECIFIERS[index];
    if (specifier === undefined) fail(code);
    const entry = closedRecord(rawEntry, [
      "specifier", "exportKey", "importPath", "typesPath", "environments", "state", "reasonCode", "sourceRefs",
      "generatedSourcePath", "generatedSourceDigest",
    ], code);
    const targets = expectedTargets(specifier);
    const sourceRefs = closedArray(entry.sourceRefs, code);
    /** @type {Array<{ownerItem: string; path: string; digest: string}>} */
    let normalizedSourceRefs;
    if (specifier === PACKAGE_NAME) {
      if (sourceRefs.length !== 1) fail(code);
      const sourceRef = closedRecord(sourceRefs[0], ["ownerItem", "path", "digest"], code);
      if (sourceRef.ownerItem !== "ITEM-01" || sourceRef.path !== "packages/sdk/src/package-info.ts" || !isDigest(sourceRef.digest)) fail(code);
      normalizedSourceRefs = [{ ownerItem: "ITEM-01", path: "packages/sdk/src/package-info.ts", digest: /** @type {string} */ (sourceRef.digest) }];
    } else if (specifier === FUNCTION_SPECIFIER) {
      if (sourceRefs.length !== 1) fail(code);
      const sourceRef = closedRecord(sourceRefs[0], ["ownerItem", "path", "digest"], code);
      if (sourceRef.ownerItem !== "ITEM-05" || sourceRef.path !== FUNCTION_P0_PATH || !isDigest(sourceRef.digest)) fail(code);
      normalizedSourceRefs = [{ ownerItem: "ITEM-05", path: FUNCTION_P0_PATH, digest: /** @type {string} */ (sourceRef.digest) }];
    } else if (specifier === MODEL_SPECIFIER) {
      if (sourceRefs.length !== 1) fail(code);
      const sourceRef = closedRecord(sourceRefs[0], ["ownerItem", "path", "digest"], code);
      if (sourceRef.ownerItem !== "ITEM-03" || sourceRef.path !== MODEL_P0_PATH || !isDigest(sourceRef.digest)) fail(code);
      normalizedSourceRefs = [{ ownerItem: "ITEM-03", path: MODEL_P0_PATH, digest: /** @type {string} */ (sourceRef.digest) }];
    } else if (specifier === SESSION_SPECIFIER) {
      if (sourceRefs.length !== 1) fail(code);
      const sourceRef = closedRecord(sourceRefs[0], ["ownerItem", "path", "digest"], code);
      if (sourceRef.ownerItem !== "ITEM-04" || sourceRef.path !== SESSION_P0_PATH || !isDigest(sourceRef.digest)) fail(code);
      normalizedSourceRefs = [{ ownerItem: "ITEM-04", path: SESSION_P0_PATH, digest: /** @type {string} */ (sourceRef.digest) }];
    } else if (specifier === APP_DATA_SPECIFIER) {
      if (sourceRefs.length !== 1) fail(code);
      const sourceRef = closedRecord(sourceRefs[0], ["ownerItem", "path", "digest"], code);
      if (sourceRef.ownerItem !== "ITEM-27" || sourceRef.path !== APP_DATA_P0_PATH || !isDigest(sourceRef.digest)) fail(code);
      normalizedSourceRefs = [{ ownerItem: "ITEM-27", path: APP_DATA_P0_PATH, digest: /** @type {string} */ (sourceRef.digest) }];
    } else if (specifier === AGENT_SPECIFIER) {
      if (sourceRefs.length !== 1) fail(code);
      const sourceRef = closedRecord(sourceRefs[0], ["ownerItem", "path", "digest"], code);
      if (sourceRef.ownerItem !== "ITEM-08" || sourceRef.path !== AGENT_P0_PATH || !isDigest(sourceRef.digest)) fail(code);
      normalizedSourceRefs = [{ ownerItem: "ITEM-08", path: AGENT_P0_PATH, digest: /** @type {string} */ (sourceRef.digest) }];
    } else if (specifier === TOOL_SPECIFIER) {
      if (sourceRefs.length !== 1) fail(code);
      const sourceRef = closedRecord(sourceRefs[0], ["ownerItem", "path", "digest"], code);
      if (sourceRef.ownerItem !== "ITEM-14" || sourceRef.path !== TOOL_P0_PATH || !isDigest(sourceRef.digest)) fail(code);
      normalizedSourceRefs = [{ ownerItem: "ITEM-14", path: TOOL_P0_PATH, digest: /** @type {string} */ (sourceRef.digest) }];
    } else if (specifier === PERMISSIONS_SPECIFIER) {
      if (sourceRefs.length !== 1) fail(code);
      const sourceRef = closedRecord(sourceRefs[0], ["ownerItem", "path", "digest"], code);
      if (sourceRef.ownerItem !== "ITEM-12" || sourceRef.path !== PERMISSIONS_P0_PATH || !isDigest(sourceRef.digest)) fail(code);
      normalizedSourceRefs = [{ ownerItem: "ITEM-12", path: PERMISSIONS_P0_PATH, digest: /** @type {string} */ (sourceRef.digest) }];
    } else if (specifier === TESTING_SPECIFIER) {
      if (sourceRefs.length !== 1) fail(code);
      const sourceRef = closedRecord(sourceRefs[0], ["ownerItem", "path", "digest"], code);
      if (sourceRef.ownerItem !== "ITEM-01" || sourceRef.path !== TESTING_P0_PATH || !isDigest(sourceRef.digest)) fail(code);
      normalizedSourceRefs = [{ ownerItem: "ITEM-01", path: TESTING_P0_PATH, digest: /** @type {string} */ (sourceRef.digest) }];
    } else if (specifier === HOST_TAURI_SPECIFIER) {
      if (sourceRefs.length !== 1) fail(code);
      const sourceRef = closedRecord(sourceRefs[0], ["ownerItem", "path", "digest"], code);
      if (sourceRef.ownerItem !== "ITEM-01" || sourceRef.path !== HOST_TAURI_VALUE_PATH || !isDigest(sourceRef.digest)) fail(code);
      normalizedSourceRefs = [{ ownerItem: "ITEM-01", path: HOST_TAURI_VALUE_PATH, digest: /** @type {string} */ (sourceRef.digest) }];
    } else {
      if (sourceRefs.length !== 0) fail(code);
      normalizedSourceRefs = [];
    }
    const implemented = normalizedSourceRefs.length === 1;
    const environments = copyEnvironments(entry.environments, code);
    if (entry.specifier !== specifier || entry.exportKey !== expectedExportKey(specifier) ||
      entry.importPath !== targets.importPath || entry.typesPath !== targets.typesPath ||
      entry.state !== (implemented ? "implemented" : "unavailable") ||
      entry.reasonCode !== (implemented ? null : "ENTRYPOINT_SOURCE_UNAVAILABLE") ||
      entry.generatedSourcePath !== generatedSourcePath(targets.importPath) || !isDigest(entry.generatedSourceDigest)) fail(code);
    return {
      specifier,
      exportKey: expectedExportKey(specifier),
      importPath: targets.importPath,
      typesPath: targets.typesPath,
      environments,
      state: /** @type {"implemented" | "unavailable"} */ (implemented ? "implemented" : "unavailable"),
      reasonCode: implemented ? null : "ENTRYPOINT_SOURCE_UNAVAILABLE",
      sourceRefs: normalizedSourceRefs,
      generatedSourcePath: generatedSourcePath(targets.importPath),
      generatedSourceDigest: /** @type {string} */ (entry.generatedSourceDigest),
    };
  });
  const rootSourceRef = entries.find((entry) => entry.specifier === PACKAGE_NAME)?.sourceRefs[0];
  const functionSourceRef = entries.find((entry) => entry.specifier === FUNCTION_SPECIFIER)?.sourceRefs[0];
  const modelSourceRef = entries.find((entry) => entry.specifier === MODEL_SPECIFIER)?.sourceRefs[0];
  const sessionSourceRef = entries.find((entry) => entry.specifier === SESSION_SPECIFIER)?.sourceRefs[0];
  const appDataSourceRef = entries.find((entry) => entry.specifier === APP_DATA_SPECIFIER)?.sourceRefs[0];
  const agentSourceRef = entries.find((entry) => entry.specifier === AGENT_SPECIFIER)?.sourceRefs[0];
  const toolSourceRef = entries.find((entry) => entry.specifier === TOOL_SPECIFIER)?.sourceRefs[0];
  const permissionsSourceRef = entries.find((entry) => entry.specifier === PERMISSIONS_SPECIFIER)?.sourceRefs[0];
  const testingSourceRef = entries.find((entry) => entry.specifier === TESTING_SPECIFIER)?.sourceRefs[0];
  const hostTauriSourceRef = entries.find((entry) => entry.specifier === HOST_TAURI_SPECIFIER)?.sourceRefs[0];
  if (!rootSourceRef || !functionSourceRef || !modelSourceRef || !sessionSourceRef || !appDataSourceRef || !agentSourceRef || !toolSourceRef || !permissionsSourceRef || !testingSourceRef || !hostTauriSourceRef || plan.sourceBindingSetDigest !== taggedDigest("prologue-entrypoint-source-bindings-v1", [
    { specifier: PACKAGE_NAME, ...rootSourceRef },
    { specifier: FUNCTION_SPECIFIER, ...functionSourceRef },
    { specifier: MODEL_SPECIFIER, ...modelSourceRef },
    { specifier: SESSION_SPECIFIER, ...sessionSourceRef },
    { specifier: APP_DATA_SPECIFIER, ...appDataSourceRef },
    { specifier: AGENT_SPECIFIER, ...agentSourceRef },
    { specifier: TOOL_SPECIFIER, ...toolSourceRef },
    { specifier: PERMISSIONS_SPECIFIER, ...permissionsSourceRef },
    { specifier: TESTING_SPECIFIER, ...testingSourceRef },
    { specifier: HOST_TAURI_SPECIFIER, ...hostTauriSourceRef },
  ])) fail(code);
  const identity = {
    schemaVersion: 1,
    generatorContract: "entrypoint-generation-v3",
    planSchemaVersion: 1,
    generatedSourceSchemaVersion: 1,
    packageName: PACKAGE_NAME,
    packageVersion: PACKAGE_VERSION,
    exportManifestDigest: plan.exportManifestDigest,
    packageManifestDigest: plan.packageManifestDigest,
    sourceBindingSetDigest: plan.sourceBindingSetDigest,
    entries: entries.map((entry) => ({
      specifier: entry.specifier,
      exportKey: entry.exportKey,
      importPath: entry.importPath,
      typesPath: entry.typesPath,
      environments: entry.environments,
      state: entry.state,
      reasonCode: entry.reasonCode,
      sourceRefs: entry.sourceRefs,
      generatedSourcePath: entry.generatedSourcePath,
      generatedBodyKind: generatedBodyKind(entry.specifier),
    })),
  };
  const generationIdentityDigest = taggedDigest("prologue-entrypoint-generation-identity-v1", identity);
  if (plan.generationIdentityDigest !== generationIdentityDigest) fail(code);
  const header = `// @generated by prologue-entrypoint-v1; identity=${generationIdentityDigest}\n`;
  if (entries.some((entry) => entry.generatedSourceDigest !== sha256(`${header}${generatedPayload(entry.specifier)}`))) fail(code);
  const withoutDigest = {
    schemaVersion: 1,
    packageName: PACKAGE_NAME,
    packageVersion: PACKAGE_VERSION,
    exportManifestDigest: /** @type {string} */ (plan.exportManifestDigest),
    packageManifestDigest: /** @type {string} */ (plan.packageManifestDigest),
    sourceBindingSetDigest: /** @type {string} */ (plan.sourceBindingSetDigest),
    generationIdentityDigest,
    entries,
  };
  if (plan.planDigest !== taggedDigest("prologue-entrypoint-plan-v1", withoutDigest)) fail(code);
  return { ...withoutDigest, planDigest: /** @type {string} */ (plan.planDigest) };
}

/** @param {unknown} input @param {ReturnType<typeof validatePlan>} plan */
function validateApiReport(input, plan) {
  const code = "CLEAN_CONSUMER_IDENTITY_MISMATCH";
  const report = closedRecord(input, [
    "schemaVersion", "packageName", "packageVersion", "typescriptVersion", "entrypointPlanDigest",
    "declarationGraphDigest", "declarations", "entrypoints", "members", "digest",
  ], code);
  if (report.schemaVersion !== 2 || report.packageName !== PACKAGE_NAME || report.packageVersion !== PACKAGE_VERSION ||
    report.typescriptVersion !== TYPESCRIPT_VERSION || report.entrypointPlanDigest !== plan.planDigest ||
    !isDigest(report.declarationGraphDigest) || !isDigest(report.digest)) fail(code);
  const rawDeclarations = closedArray(report.declarations, code);
  if (rawDeclarations.length < EXPECTED_SPECIFIERS.length || rawDeclarations.length > 10_000) fail(code);
  let priorPath = "";
  const declarations = rawDeclarations.map((rawDeclaration) => {
    const declaration = closedRecord(rawDeclaration, ["path", "byteLength", "digest"], code);
    if (typeof declaration.path !== "string" || !/^dist\/[A-Za-z0-9][A-Za-z0-9_./-]*\.d\.ts$/u.test(declaration.path) ||
      !Number.isSafeInteger(declaration.byteLength) || Number(declaration.byteLength) < 0 || Number(declaration.byteLength) > MAX_EXAMPLE_FILE_BYTES ||
      !isDigest(declaration.digest) || (priorPath !== "" && compareText(priorPath, declaration.path) >= 0)) fail(code);
    priorPath = declaration.path;
    return { path: declaration.path, byteLength: Number(declaration.byteLength), digest: /** @type {string} */ (declaration.digest) };
  });
  if (report.declarationGraphDigest !== taggedDigest("prologue-api-declaration-graph-v2", declarations)) fail(code);
  const declarationByPath = new Map(declarations.map((entry) => [entry.path, entry]));
  const rawEntrypoints = closedArray(report.entrypoints, code);
  if (rawEntrypoints.length !== plan.entries.length) fail(code);
  const entrypoints = rawEntrypoints.map((rawEntry, index) => {
    const planEntry = plan.entries[index];
    if (planEntry === undefined) fail(code);
    const entry = closedRecord(rawEntry, ["specifier", "state", "importPath", "typesPath", "declarationDigest", "memberCount"], code);
    const declaration = declarationByPath.get(planEntry.typesPath.slice(2));
    if (!declaration || entry.specifier !== planEntry.specifier || entry.state !== planEntry.state ||
      entry.importPath !== planEntry.importPath || entry.typesPath !== planEntry.typesPath ||
      entry.declarationDigest !== declaration.digest || !Number.isSafeInteger(entry.memberCount) || Number(entry.memberCount) < 0 ||
      Number(entry.memberCount) > 50_000 || (planEntry.state === "implemented" ? Number(entry.memberCount) < 1 : entry.memberCount !== 0)) fail(code);
    return {
      specifier: planEntry.specifier,
      state: planEntry.state,
      importPath: planEntry.importPath,
      typesPath: planEntry.typesPath,
      declarationDigest: declaration.digest,
      memberCount: Number(entry.memberCount),
    };
  });
  const memberCounts = new Map(entrypoints.map((entry) => [entry.specifier, 0]));
  let priorMember = "";
  const members = closedArray(report.members, code).map((rawMember) => {
    const member = closedRecord(rawMember, ["specifier", "declarationPath", "symbol", "kind", "signature"], code);
    if (typeof member.specifier !== "string" || !memberCounts.has(member.specifier) || typeof member.declarationPath !== "string" ||
      !declarationByPath.has(member.declarationPath) || typeof member.symbol !== "string" || member.symbol.length === 0 ||
      !["namespace", "type", "value", "value_type"].includes(String(member.kind)) || typeof member.signature !== "string" ||
      member.signature.length === 0 || Buffer.byteLength(member.signature, "utf8") > 262_144) fail(code);
    const key = `${member.specifier}\0${member.symbol}`;
    if (priorMember !== "" && compareText(priorMember, key) >= 0) fail(code);
    priorMember = key;
    memberCounts.set(member.specifier, (memberCounts.get(member.specifier) ?? 0) + 1);
    return {
      specifier: member.specifier,
      declarationPath: member.declarationPath,
      symbol: member.symbol,
      kind: /** @type {string} */ (member.kind),
      signature: member.signature,
    };
  });
  if (entrypoints.some((entry) => memberCounts.get(entry.specifier) !== entry.memberCount)) fail(code);
  const withoutDigest = {
    schemaVersion: 2,
    packageName: PACKAGE_NAME,
    packageVersion: PACKAGE_VERSION,
    typescriptVersion: TYPESCRIPT_VERSION,
    entrypointPlanDigest: plan.planDigest,
    declarationGraphDigest: /** @type {string} */ (report.declarationGraphDigest),
    declarations,
    entrypoints,
    members,
  };
  if (report.digest !== taggedDigest("prologue-api-surface-report-v2", withoutDigest)) fail(code);
  return { ...withoutDigest, digest: /** @type {string} */ (report.digest) };
}

/** @param {unknown} input */
function validateManifest(input) {
  const code = "CLEAN_CONSUMER_IDENTITY_MISMATCH";
  const manifest = closedRecord(input, [
    "schemaVersion", "packageName", "packageVersion", "sourceRevision", "toolchainDigest", "entrypointPlanDigest",
    "declarationGraphDigest", "apiReportDigest", "integrityReportDigest", "tarballDigest", "sbomRef",
  ], code);
  if (manifest.schemaVersion !== 2 || manifest.packageName !== PACKAGE_NAME || manifest.packageVersion !== PACKAGE_VERSION ||
    typeof manifest.sourceRevision !== "string" || !SOURCE_REVISION.test(manifest.sourceRevision) ||
    !isDigest(manifest.toolchainDigest) || !isDigest(manifest.entrypointPlanDigest) || !isDigest(manifest.declarationGraphDigest) ||
    !isDigest(manifest.apiReportDigest) || !isDigest(manifest.integrityReportDigest) || !isDigest(manifest.tarballDigest) ||
    !isDigest(manifest.sbomRef)) fail(code);
  return {
    schemaVersion: 2,
    packageName: PACKAGE_NAME,
    packageVersion: PACKAGE_VERSION,
    sourceRevision: manifest.sourceRevision,
    toolchainDigest: /** @type {string} */ (manifest.toolchainDigest),
    entrypointPlanDigest: /** @type {string} */ (manifest.entrypointPlanDigest),
    declarationGraphDigest: /** @type {string} */ (manifest.declarationGraphDigest),
    apiReportDigest: /** @type {string} */ (manifest.apiReportDigest),
    integrityReportDigest: /** @type {string} */ (manifest.integrityReportDigest),
    tarballDigest: /** @type {string} */ (manifest.tarballDigest),
    sbomRef: /** @type {string} */ (manifest.sbomRef),
  };
}

/** @param {unknown} input */
function deriveCleanConsumerExecutionPlanUnchecked(input) {
  const root = closedRecord(input, ["recipe", "entrypointPlan", "apiSurfaceReport", "buildManifest", "tarballDigest"], "CLEAN_CONSUMER_IDENTITY_MISMATCH");
  const recipe = validateCleanConsumerRecipeUnchecked(root.recipe);
  const plan = validatePlan(root.entrypointPlan);
  const report = validateApiReport(root.apiSurfaceReport, plan);
  const manifest = validateManifest(root.buildManifest);
  if (!isDigest(root.tarballDigest) || root.tarballDigest !== recipe.candidate.tarballDigest ||
    recipe.candidate.packageVersion !== manifest.packageVersion ||
    recipe.candidate.buildManifestDigest !== sha256(Buffer.from(`${canonicalJson(manifest)}\n`, "utf8")) ||
    recipe.candidate.apiReportDigest !== report.digest || recipe.candidate.entrypointPlanDigest !== plan.planDigest ||
    manifest.entrypointPlanDigest !== plan.planDigest || manifest.declarationGraphDigest !== report.declarationGraphDigest ||
    manifest.apiReportDigest !== report.digest || manifest.tarballDigest !== root.tarballDigest) {
    fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
  }
  const rows = recipe.entries.map((recipeEntry, index) => {
    const planEntry = plan.entries[index];
    const reportEntry = report.entrypoints[index];
    if (!planEntry || !reportEntry || recipeEntry.specifier !== planEntry.specifier ||
      recipeEntry.plannedState !== planEntry.state || canonicalJson(recipeEntry.environments) !== canonicalJson(planEntry.environments) ||
      recipeEntry.importPath !== planEntry.importPath || recipeEntry.typesPath !== planEntry.typesPath ||
      recipeEntry.declarationDigest !== reportEntry.declarationDigest || recipeEntry.memberCount !== reportEntry.memberCount ||
      reportEntry.state !== planEntry.state) fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
    const expectation = cleanConsumerExpectation(
      planEntry.state === "implemented",
      planEntry.environments,
      recipe.harnessEnvironment,
    );
    if (recipeEntry.expectedExecution !== expectation.expectedExecution ||
      recipeEntry.expectedCapabilityEvidence !== expectation.expectedCapabilityEvidence ||
      recipeEntry.reason !== expectation.reason) fail("CLEAN_CONSUMER_EXECUTION_SET_MISMATCH");
    return {
      specifier: recipeEntry.specifier,
      state: planEntry.state,
      environments: [...planEntry.environments],
      importPath: recipeEntry.importPath,
      typesPath: recipeEntry.typesPath,
      declarationDigest: recipeEntry.declarationDigest,
      memberCount: recipeEntry.memberCount,
      expectedResolution: /** @type {const} */ ("passed"),
      expectedDeclarationTypecheck: /** @type {const} */ ("passed"),
      expectedExecution: expectation.expectedExecution,
      expectedCapabilityEvidence: expectation.expectedCapabilityEvidence,
      reason: expectation.reason,
    };
  });
  const expectedExecutionSpecifiers = plan.entries
    .filter((entry) => cleanConsumerExpectation(
      entry.state === "implemented",
      entry.environments,
      recipe.harnessEnvironment,
    ).expectedExecution === "passed")
    .map((entry) => entry.specifier);
  if (canonicalJson(rows.filter((row) => row.expectedExecution === "passed").map((row) => row.specifier)) !==
    canonicalJson(expectedExecutionSpecifiers)) {
    fail("CLEAN_CONSUMER_EXECUTION_SET_MISMATCH");
  }
  const withoutDigest = {
    schemaVersion: 1,
    packageName: PACKAGE_NAME,
    packageVersion: PACKAGE_VERSION,
    harnessEnvironment: "node",
    network: "disabled",
    candidate: { ...recipe.candidate },
    dependencySubstitution: { ...recipe.dependencySubstitution },
    files: { ...recipe.files },
    rows,
  };
  return deepFreeze({ ...withoutDigest, executionPlanDigest: taggedDigest("prologue-clean-consumer-execution-plan-v1", withoutDigest) });
}

/**
 * Cross-bind recipe, durable plan/report/manifest and tarball identity.
 * @param {unknown} input
 */
export function deriveCleanConsumerExecutionPlan(input) {
  try {
    return deriveCleanConsumerExecutionPlanUnchecked(input);
  } catch (error) {
    throw new CleanConsumerError(issuedCode(error, "CLEAN_CONSUMER_IDENTITY_MISMATCH"));
  }
}

/** @param {unknown} input */
function validateExecutionPlan(input) {
  const code = "CLEAN_CONSUMER_RECEIPT_INVALID";
  const plan = closedRecord(input, [
    "schemaVersion", "packageName", "packageVersion", "harnessEnvironment", "network", "candidate",
    "dependencySubstitution", "files", "rows", "executionPlanDigest",
  ], code);
  const harnessEnvironment = plan.harnessEnvironment;
  if (plan.schemaVersion !== 1 || plan.packageName !== PACKAGE_NAME || plan.packageVersion !== PACKAGE_VERSION ||
    harnessEnvironment !== "node" || plan.network !== "disabled" || !isDigest(plan.executionPlanDigest)) fail(code);
  const candidate = closedRecord(plan.candidate, [
    "packageVersion", "buildManifestDigest", "apiReportDigest", "entrypointPlanDigest", "tarballDigest",
  ], code);
  if (candidate.packageVersion !== PACKAGE_VERSION || !isDigest(candidate.buildManifestDigest) || !isDigest(candidate.apiReportDigest) ||
    !isDigest(candidate.entrypointPlanDigest) || !isDigest(candidate.tarballDigest)) fail(code);
  const dependency = closedRecord(plan.dependencySubstitution, ["packageManifestSpec", "tarballRelativeRef"], code);
  if (dependency.packageManifestSpec !== "file:./vendor/prologue-sdk.tgz" || dependency.tarballRelativeRef !== "vendor/prologue-sdk.tgz") fail(code);
  const files = closedRecord(plan.files, ["package.json", "src/index.ts", "tsconfig.json"], code);
  if (!isSafeText(files["package.json"]) || !isSafeText(files["src/index.ts"]) || !isSafeText(files["tsconfig.json"])) fail(code);
  const rawRows = closedArray(plan.rows, code);
  if (rawRows.length !== EXPECTED_SPECIFIERS.length) fail(code);
  const rows = rawRows.map((rawRow, index) => {
    const specifier = EXPECTED_SPECIFIERS[index];
    if (specifier === undefined) fail(code);
    const row = closedRecord(rawRow, [
      "specifier", "state", "environments", "importPath", "typesPath", "declarationDigest", "memberCount",
      "expectedResolution", "expectedDeclarationTypecheck", "expectedExecution", "expectedCapabilityEvidence", "reason",
    ], code);
    if (row.state !== "implemented" && row.state !== "unavailable") fail(code);
    const state = row.state;
    const targets = expectedTargets(specifier);
    const environments = copyEnvironments(row.environments, code);
    const expectation = cleanConsumerExpectation(state === "implemented", environments, harnessEnvironment);
    if (row.specifier !== specifier ||
      row.importPath !== targets.importPath || row.typesPath !== targets.typesPath || !isDigest(row.declarationDigest) ||
      !Number.isSafeInteger(row.memberCount) || (state === "implemented" ? Number(row.memberCount) < 1 : row.memberCount !== 0) ||
      row.expectedResolution !== "passed" || row.expectedDeclarationTypecheck !== "passed" ||
      row.expectedExecution !== expectation.expectedExecution ||
      row.expectedCapabilityEvidence !== expectation.expectedCapabilityEvidence ||
      row.reason !== expectation.reason) fail(code);
    return {
      specifier,
      state,
      environments,
      importPath: targets.importPath,
      typesPath: targets.typesPath,
      declarationDigest: /** @type {string} */ (row.declarationDigest),
      memberCount: Number(row.memberCount),
      expectedResolution: /** @type {const} */ ("passed"),
      expectedDeclarationTypecheck: /** @type {const} */ ("passed"),
      expectedExecution: expectation.expectedExecution,
      expectedCapabilityEvidence: expectation.expectedCapabilityEvidence,
      reason: expectation.reason,
    };
  });
  const withoutDigest = {
    schemaVersion: 1,
    packageName: PACKAGE_NAME,
    packageVersion: PACKAGE_VERSION,
    harnessEnvironment: "node",
    network: "disabled",
    candidate: {
      packageVersion: PACKAGE_VERSION,
      buildManifestDigest: /** @type {string} */ (candidate.buildManifestDigest),
      apiReportDigest: /** @type {string} */ (candidate.apiReportDigest),
      entrypointPlanDigest: /** @type {string} */ (candidate.entrypointPlanDigest),
      tarballDigest: /** @type {string} */ (candidate.tarballDigest),
    },
    dependencySubstitution: {
      packageManifestSpec: "file:./vendor/prologue-sdk.tgz",
      tarballRelativeRef: "vendor/prologue-sdk.tgz",
    },
    files: {
      "package.json": /** @type {string} */ (files["package.json"]),
      "src/index.ts": /** @type {string} */ (files["src/index.ts"]),
      "tsconfig.json": /** @type {string} */ (files["tsconfig.json"]),
    },
    rows,
  };
  if (plan.executionPlanDigest !== taggedDigest("prologue-clean-consumer-execution-plan-v1", withoutDigest)) fail(code);
  return { ...withoutDigest, executionPlanDigest: /** @type {string} */ (plan.executionPlanDigest) };
}

/** @param {unknown} input */
function createCleanConsumerReceiptUnchecked(input) {
  const code = "CLEAN_CONSUMER_RECEIPT_INVALID";
  const root = closedRecord(input, ["executionPlan", "observedRows", "scratchRef", "cleanup"], code);
  const plan = validateExecutionPlan(root.executionPlan);
  if (typeof root.scratchRef !== "string" || !SCRATCH_REF.test(root.scratchRef) || root.cleanup !== "completed") fail(code);
  const rawRows = closedArray(root.observedRows, code);
  if (rawRows.length !== plan.rows.length) fail("CLEAN_CONSUMER_EXECUTION_SET_MISMATCH");
  const rows = rawRows.map((rawRow, index) => {
    const expected = plan.rows[index];
    if (!expected) fail("CLEAN_CONSUMER_EXECUTION_SET_MISMATCH");
    const row = closedRecord(rawRow, [
      "specifier", "resolution", "declarationTypecheck", "execution", "capabilityEvidence", "reason",
    ], code);
    if (row.specifier !== expected.specifier || row.resolution !== expected.expectedResolution ||
      row.declarationTypecheck !== expected.expectedDeclarationTypecheck || row.execution !== expected.expectedExecution ||
      row.capabilityEvidence !== expected.expectedCapabilityEvidence || row.reason !== expected.reason) {
      fail("CLEAN_CONSUMER_EXECUTION_SET_MISMATCH");
    }
    return {
      specifier: expected.specifier,
      resolution: /** @type {const} */ ("passed"),
      declarationTypecheck: /** @type {const} */ ("passed"),
      execution: expected.expectedExecution,
      capabilityEvidence: expected.expectedCapabilityEvidence,
      reason: expected.reason,
    };
  });
  const withoutDigest = {
    schemaVersion: 1,
    status: "passed",
    packageName: PACKAGE_NAME,
    packageVersion: PACKAGE_VERSION,
    harnessEnvironment: "node",
    network: "disabled",
    candidate: { ...plan.candidate },
    executionPlanDigest: plan.executionPlanDigest,
    rows,
    scratchRef: root.scratchRef,
    cleanup: "completed",
  };
  return deepFreeze({ ...withoutDigest, receiptDigest: taggedDigest("prologue-clean-consumer-receipt-v1", withoutDigest) });
}

/**
 * Validate exact observations and issue a bounded, non-capability-inflating receipt.
 * @param {unknown} input
 */
export function createCleanConsumerReceipt(input) {
  try {
    return createCleanConsumerReceiptUnchecked(input);
  } catch (error) {
    throw new CleanConsumerError(issuedCode(error, "CLEAN_CONSUMER_RECEIPT_INVALID"));
  }
}

/** @typedef {{dev: bigint; ino: bigint; mode: bigint; nlink: bigint; uid: bigint; gid: bigint; size: bigint; mtimeNs: bigint; ctimeNs: bigint; kind: "file" | "directory"}} FileIdentity */
/** @typedef {{path: string; bytes: Buffer; identity: FileIdentity; components: readonly FileIdentity[]}} CapturedFile */

/** @param {import("node:fs").BigIntStats} value @returns {FileIdentity} */
function fileIdentity(value) {
  return {
    dev: value.dev, ino: value.ino, mode: value.mode, nlink: value.nlink, uid: value.uid, gid: value.gid,
    size: value.size, mtimeNs: value.mtimeNs, ctimeNs: value.ctimeNs,
    kind: value.isFile() ? "file" : value.isDirectory() ? "directory" : fail("CLEAN_CONSUMER_IDENTITY_MISMATCH"),
  };
}

/** @param {FileIdentity} left @param {FileIdentity} right */
function sameIdentity(left, right) {
  return left.dev === right.dev && left.ino === right.ino && left.mode === right.mode && left.nlink === right.nlink &&
    left.uid === right.uid && left.gid === right.gid && left.size === right.size && left.mtimeNs === right.mtimeNs &&
    left.ctimeNs === right.ctimeNs && left.kind === right.kind;
}

/** @param {readonly FileIdentity[]} left @param {readonly FileIdentity[]} right */
function sameComponents(left, right) {
  return left.length === right.length && left.every((entry, index) => right[index] !== undefined && sameIdentity(entry, right[index]));
}

/** @param {string} root @param {string} target */
function contained(root, target) {
  const fromRoot = relative(root, target);
  return fromRoot !== "" && fromRoot !== ".." && !fromRoot.startsWith(`..${sep}`) && !isAbsolute(fromRoot);
}

/** @param {string} root @param {string} target */
async function captureComponents(root, target) {
  if (!contained(root, target)) fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
  const segments = relative(root, target).split(sep);
  const paths = [root];
  for (let index = 0; index < segments.length; index += 1) paths.push(join(root, ...segments.slice(0, index + 1)));
  const identities = [];
  for (let index = 0; index < paths.length; index += 1) {
    const path = paths[index];
    if (!path) fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
    const info = await lstat(path, { bigint: true });
    if (info.isSymbolicLink() || (index < paths.length - 1 ? !info.isDirectory() : !info.isFile())) {
      fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
    }
    identities.push(fileIdentity(info));
  }
  return identities;
}

/** @param {string} root @param {string} target @param {number} maximumBytes @returns {Promise<CapturedFile>} */
async function captureFile(root, target, maximumBytes) {
  let handle;
  try {
    const beforeComponents = await captureComponents(root, target);
    handle = await open(target, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
    const before = await handle.stat({ bigint: true });
    if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n || before.size < 0n || before.size > BigInt(maximumBytes)) {
      fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
    }
    const bytes = await handle.readFile();
    const after = await handle.stat({ bigint: true });
    const afterComponents = await captureComponents(root, target);
    const initial = fileIdentity(before);
    const final = fileIdentity(after);
    if (BigInt(bytes.length) !== before.size || !sameIdentity(initial, final) || !sameComponents(beforeComponents, afterComponents) ||
      await realpath(target) !== target) fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
    return { path: target, bytes, identity: final, components: afterComponents };
  } catch (error) {
    if (issuedCode(error, "") === "CLEAN_CONSUMER_IDENTITY_MISMATCH") throw error;
    fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
  } finally {
    if (handle) {
      try { await handle.close(); } catch { fail("CLEAN_CONSUMER_IDENTITY_MISMATCH"); }
    }
  }
  fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
}

/** @param {CapturedFile} initial @param {CapturedFile} final */
function sameCapture(initial, final) {
  return initial.path === final.path && initial.bytes.equals(final.bytes) && sameIdentity(initial.identity, final.identity) &&
    sameComponents(initial.components, final.components);
}

/** @param {Uint8Array} bytes @param {boolean} newline @param {number} maximumBytes */
function parseCanonicalWire(bytes, newline, maximumBytes) {
  if (bytes.byteLength > maximumBytes) fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
  let text;
  let value;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    value = JSON.parse(text);
  } catch {
    fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
  }
  try {
    if (text !== `${canonicalJson(value)}${newline ? "\n" : ""}`) fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
  } catch (error) {
    if (issuedCode(error, "") === "CLEAN_CONSUMER_IDENTITY_MISMATCH") throw error;
    fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
  }
  return value;
}

/** @param {unknown} value */
function validateLocator(value) {
  const code = "CLEAN_CONSUMER_IDENTITY_MISMATCH";
  const locator = closedRecord(value, ["schemaVersion", "packageName", "packageVersion", "artifacts"], code);
  if (locator.schemaVersion !== 1 || locator.packageName !== PACKAGE_NAME || locator.packageVersion !== PACKAGE_VERSION) fail(code);
  const artifacts = closedRecord(locator.artifacts, [
    "apiSurfaceReport", "buildManifest", "cleanConsumerRecipe", "entrypointPlan", "sbom", "tarball",
  ], code);
  /** @param {unknown} value @param {string} path @param {readonly string[]} extra */
  const row = (value, path, extra) => {
    const artifact = closedRecord(value, ["path", "byteDigest", ...extra], code);
    if (artifact.path !== path || !isDigest(artifact.byteDigest) || extra.some((key) => !isDigest(artifact[key]))) fail(code);
    return artifact;
  };
  const apiSurfaceReport = row(artifacts.apiSurfaceReport, "api-surface-report.json", ["reportDigest"]);
  const buildManifest = row(artifacts.buildManifest, "build-manifest.json", []);
  const cleanConsumerRecipe = row(artifacts.cleanConsumerRecipe, "clean-consumer-recipe.json", []);
  const entrypointPlan = row(artifacts.entrypointPlan, "entrypoint-plan.json", ["planDigest"]);
  const sbom = row(artifacts.sbom, "sbom.json", []);
  const tarball = row(artifacts.tarball, `prologue-sdk-${PACKAGE_VERSION}.tgz`, []);
  return {
    schemaVersion: 1,
    packageName: PACKAGE_NAME,
    packageVersion: PACKAGE_VERSION,
    artifacts: { apiSurfaceReport, buildManifest, cleanConsumerRecipe, entrypointPlan, sbom, tarball },
  };
}

/** @param {unknown} value @param {{planDigest: string}} plan @param {{declarationGraphDigest: string; digest: string}} report @param {ReturnType<typeof validateManifest>} manifest @param {string} sbomDigest @param {string} tarballDigest */
function validateSbom(value, plan, report, manifest, sbomDigest, tarballDigest) {
  const code = "CLEAN_CONSUMER_IDENTITY_MISMATCH";
  const sbom = closedRecord(value, [
    "schemaVersion", "packageName", "packageVersion", "sourceRevision", "buildInputDigest", "sourceInputDigests",
    "toolchainDigest", "entrypointPlanDigest", "declarationGraphDigest", "apiReportDigest", "integrityReportDigest",
    "tarballDigest", "files",
  ], code);
  if (sbom.schemaVersion !== 1 || sbom.packageName !== PACKAGE_NAME || sbom.packageVersion !== PACKAGE_VERSION ||
    sbom.sourceRevision !== manifest.sourceRevision || !isDigest(sbom.buildInputDigest) || !Array.isArray(sbom.sourceInputDigests) ||
    sbom.toolchainDigest !== manifest.toolchainDigest || sbom.entrypointPlanDigest !== plan.planDigest ||
    sbom.declarationGraphDigest !== report.declarationGraphDigest || sbom.apiReportDigest !== report.digest ||
    sbom.integrityReportDigest !== manifest.integrityReportDigest || sbom.tarballDigest !== tarballDigest ||
    manifest.sbomRef !== sbomDigest || !Array.isArray(sbom.files) || sbom.files.length === 0) fail(code);
  let priorSource = "";
  for (const rawSource of sbom.sourceInputDigests) {
    const source = closedRecord(rawSource, ["path", "digest"], code);
    if (typeof source.path !== "string" || source.path.length === 0 || source.path.startsWith("/") || source.path.includes("..") ||
      !isDigest(source.digest) || (priorSource !== "" && compareText(priorSource, source.path) >= 0)) fail(code);
    priorSource = source.path;
  }
  let prior = "";
  for (const rawFile of sbom.files) {
    const file = closedRecord(rawFile, ["path", "digest"], code);
    if (typeof file.path !== "string" || file.path.length === 0 || file.path.startsWith("/") || file.path.includes("..") ||
      !isDigest(file.digest) || (prior !== "" && compareText(prior, file.path) >= 0)) fail(code);
    prior = file.path;
  }
}

/** @param {unknown} input @returns {{help: true} | {help: false; candidateRoot: string; buildId: string; locatorRef: string}} */
function parseCli(input) {
  if (!Array.isArray(input)) fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
  if (input.length === 1 && input[0] === "--help") return { help: true };
  const expected = ["--candidate-root", "--candidate-build-id", "--candidate-locator-ref"];
  if (input.length !== 6 || input.some((value) => typeof value !== "string") ||
    expected.some((key, index) => input[index * 2] !== key) || new Set(input.filter((_value, index) => index % 2 === 0)).size !== 3) {
    fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
  }
  const candidateRoot = input[1];
  const buildId = input[3];
  const locatorRef = input[5];
  if (typeof candidateRoot !== "string" || typeof buildId !== "string" || typeof locatorRef !== "string" ||
    !isAbsolute(candidateRoot) || resolve(candidateRoot) !== candidateRoot || !BUILD_ID.test(buildId) || !DIGEST.test(locatorRef)) {
    fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
  }
  return { help: false, candidateRoot, buildId, locatorRef };
}

/** @param {string} candidateRoot */
async function validateCandidateRoot(candidateRoot) {
  try {
    const canonical = await realpath(candidateRoot);
    const root = await realpath(ROOT);
    const info = await lstat(candidateRoot, { bigint: true });
    if (canonical !== candidateRoot || !info.isDirectory() || info.isSymbolicLink() ||
      candidateRoot === parse(candidateRoot).root || root === candidateRoot || contained(root, candidateRoot) || contained(candidateRoot, root)) {
      fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
    }
    return canonical;
  } catch (error) {
    if (issuedCode(error, "") === "CLEAN_CONSUMER_IDENTITY_MISMATCH") throw error;
    fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
  }
}

/** @param {{candidateRoot: string; buildId: string; locatorRef: string}} options */
async function readCandidate(options) {
  const root = await validateCandidateRoot(options.candidateRoot);
  const staging = join(root, "staging", options.buildId);
  const locatorCapture = await captureFile(root, join(staging, "rc-candidate-locator.json"), MAX_LOCATOR_BYTES);
  if (sha256(locatorCapture.bytes) !== options.locatorRef) fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
  const locator = validateLocator(parseCanonicalWire(locatorCapture.bytes, true, MAX_LOCATOR_BYTES));
  const captures = new Map([["locator", locatorCapture]]);
  const specs = [
    ["tarball", locator.artifacts.tarball, MAX_TARBALL_BYTES],
    ["sbom", locator.artifacts.sbom, MAX_SBOM_BYTES],
    ["manifest", locator.artifacts.buildManifest, MAX_MANIFEST_BYTES],
    ["recipe", locator.artifacts.cleanConsumerRecipe, MAX_RECIPE_BYTES],
    ["plan", locator.artifacts.entrypointPlan, MAX_PLAN_BYTES],
    ["report", locator.artifacts.apiSurfaceReport, MAX_REPORT_BYTES],
  ];
  for (const [key, artifact, maximum] of specs) {
    if (typeof key !== "string" || !isPlainObject(artifact) || typeof artifact.path !== "string" || typeof maximum !== "number") {
      fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
    }
    const captured = await captureFile(root, join(staging, artifact.path), maximum);
    if (sha256(captured.bytes) !== artifact.byteDigest) fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
    captures.set(key, captured);
  }
  const tarball = captures.get("tarball");
  const sbomCapture = captures.get("sbom");
  const manifestCapture = captures.get("manifest");
  const recipeCapture = captures.get("recipe");
  const planCapture = captures.get("plan");
  const reportCapture = captures.get("report");
  if (!tarball || !sbomCapture || !manifestCapture || !recipeCapture || !planCapture || !reportCapture) fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
  const manifest = validateManifest(parseCanonicalWire(manifestCapture.bytes, true, MAX_MANIFEST_BYTES));
  const recipe = validateCleanConsumerRecipeUnchecked(parseCanonicalWire(recipeCapture.bytes, true, MAX_RECIPE_BYTES));
  const plan = validatePlan(parseCanonicalWire(planCapture.bytes, false, MAX_PLAN_BYTES));
  const report = validateApiReport(parseCanonicalWire(reportCapture.bytes, false, MAX_REPORT_BYTES), plan);
  if (locator.artifacts.entrypointPlan.planDigest !== plan.planDigest || locator.artifacts.apiSurfaceReport.reportDigest !== report.digest) {
    fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
  }
  const executionPlan = deriveCleanConsumerExecutionPlanUnchecked({
    recipe,
    entrypointPlan: plan,
    apiSurfaceReport: report,
    buildManifest: manifest,
    tarballDigest: sha256(tarball.bytes),
  });
  validateSbom(
    parseCanonicalWire(sbomCapture.bytes, true, MAX_SBOM_BYTES),
    plan,
    report,
    manifest,
    sha256(sbomCapture.bytes),
    sha256(tarball.bytes),
  );
  for (const [key, initial] of captures) {
    const maximum = key === "locator" ? MAX_LOCATOR_BYTES : key === "tarball" ? MAX_TARBALL_BYTES :
      key === "sbom" ? MAX_SBOM_BYTES : key === "manifest" ? MAX_MANIFEST_BYTES :
        key === "recipe" ? MAX_RECIPE_BYTES : key === "plan" ? MAX_PLAN_BYTES : MAX_REPORT_BYTES;
    const final = await captureFile(root, initial.path, maximum);
    if (!sameCapture(initial, final)) fail("CLEAN_CONSUMER_IDENTITY_MISMATCH");
  }
  return { executionPlan, tarballBytes: Buffer.from(tarball.bytes) };
}

/**
 * @param {string} command
 * @param {readonly string[]} args
 * @param {string} cwd
 * @param {string} code
 * @param {"bounded" | "silent"} [outputMode]
 */
async function runCommand(command, args, cwd, code, outputMode = "bounded") {
  await new Promise((resolveRun, rejectRun) => {
    let settled = false;
    let outputBytes = 0;
    /** @type {NodeJS.Timeout | undefined} */
    let timeout;
    const child = spawn(command, args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        CI: "1",
        NO_COLOR: "1",
        COREPACK_ENABLE_PROJECT_SPEC: "0",
        npm_config_userconfig: join(cwd, ".npmrc-empty"),
      },
    });
    /** @param {unknown} error */
    const finish = (error) => {
      if (settled) return;
      settled = true;
      if (timeout !== undefined) clearTimeout(timeout);
      error === undefined ? resolveRun(undefined) : rejectRun(error);
    };
    /** @param {string | Uint8Array} chunk */
    const consume = (chunk) => {
      const length = Buffer.byteLength(chunk);
      outputBytes += length;
      if ((outputMode === "silent" && length > 0) || outputBytes > MAX_COMMAND_OUTPUT_BYTES) {
        child.kill("SIGKILL");
        finish(new CleanConsumerError(code));
      }
    };
    if (!child.stdout || !child.stderr) {
      child.kill("SIGKILL");
      finish(new CleanConsumerError(code));
      return;
    }
    child.stdout.on("data", consume);
    child.stderr.on("data", consume);
    child.once("error", () => finish(new CleanConsumerError(code)));
    child.once("close", (exitCode, signal) => finish(exitCode === 0 && signal === null ? undefined : new CleanConsumerError(code)));
    timeout = setTimeout(() => {
      child.kill("SIGKILL");
      finish(new CleanConsumerError(code));
    }, COMMAND_TIMEOUT_MS);
  }).catch(() => fail(code));
}

/**
 * @param {ReturnType<typeof deriveCleanConsumerExecutionPlanUnchecked>} executionPlan
 * @param {(specifier: string) => Promise<void>} execute
 */
async function executeRuntimeRows(executionPlan, execute) {
  const observations = [];
  for (const row of executionPlan.rows) {
    if (row.expectedExecution === "passed") {
      await execute(row.specifier);
    }
    observations.push({
      specifier: row.specifier,
      resolution: "passed",
      declarationTypecheck: "passed",
      execution: row.expectedExecution,
      capabilityEvidence: row.expectedCapabilityEvidence,
      reason: row.reason,
    });
  }
  return observations;
}

/** @param {string} root @param {ReturnType<typeof deriveCleanConsumerExecutionPlanUnchecked>} executionPlan @param {Buffer} tarballBytes */
export async function consumeCandidate(root, executionPlan, tarballBytes) {
  await mkdir(join(root, "src"), { recursive: false, mode: 0o700 });
  await mkdir(join(root, "vendor"), { recursive: false, mode: 0o700 });
  const packageSource = executionPlan.files["package.json"];
  const indexSource = executionPlan.files["src/index.ts"];
  const tsconfigSource = executionPlan.files["tsconfig.json"];
  if (typeof packageSource !== "string" || typeof indexSource !== "string" || typeof tsconfigSource !== "string") {
    fail("CLEAN_CONSUMER_RECIPE_INVALID");
  }
  await Promise.all([
    writeFile(join(root, "package.json"), packageSource, { encoding: "utf8", flag: "wx", mode: 0o600 }),
    writeFile(join(root, "src/index.ts"), indexSource, { encoding: "utf8", flag: "wx", mode: 0o600 }),
    writeFile(join(root, "tsconfig.json"), tsconfigSource, { encoding: "utf8", flag: "wx", mode: 0o600 }),
    writeFile(join(root, "vendor/prologue-sdk.tgz"), tarballBytes, { flag: "wx", mode: 0o600 }),
  ]);
  await runCommand("corepack", [
    "pnpm", "install", "--offline", "--ignore-scripts", "--lockfile=false", "--store-dir", join(root, ".pnpm-store"),
    "--config.auto-install-peers=false", "--config.link-workspace-packages=false",
  ], root, "CLEAN_CONSUMER_INSTALL_FAILED");
  const resolutionProbe = [
    `const specifiers=${JSON.stringify(executionPlan.rows.map((row) => row.specifier))};`,
    "for (const specifier of specifiers) {",
    "  const target = import.meta.resolve(specifier);",
    "  if (!target.startsWith('file:') || !target.includes('/node_modules/@prologue/sdk/')) process.exit(1);",
    "}",
  ].join("\n");
  await runCommand(process.execPath, ["--input-type=module", "--eval", resolutionProbe], root, "CLEAN_CONSUMER_TYPECHECK_FAILED");
  await runCommand(process.execPath, [
    join(ROOT, "node_modules/typescript/bin/tsc"), "--noEmit", "--pretty", "false", "--project", "tsconfig.json",
  ], root, "CLEAN_CONSUMER_TYPECHECK_FAILED");
  return executeRuntimeRows(executionPlan, async (specifier) => {
    const runtimeProbe = specifier === PACKAGE_NAME
      ? [
          `const sdk=await import(${JSON.stringify(specifier)});`,
          `if (sdk.PACKAGE_NAME !== ${JSON.stringify(PACKAGE_NAME)} || sdk.SDK_VERSION !== ${JSON.stringify(PACKAGE_VERSION)}) process.exit(1);`,
          "let rejected=false;",
          "try {",
          "  await sdk.createRuntime(Object.freeze({}));",
          "} catch (error) {",
          "  try { rejected=error !== null && typeof error === 'object' && error.code === 'RUNTIME_OPTIONS_INVALID'; } catch { rejected=false; }",
          "}",
          "if (!rejected) process.exit(1);",
        ].join("\n")
      : `await import(${JSON.stringify(specifier)});`;
    await runCommand(
      process.execPath,
      ["--input-type=module", "--eval", runtimeProbe],
      root,
      "CLEAN_CONSUMER_RUNTIME_FAILED",
      specifier === PACKAGE_NAME ? "silent" : "bounded",
    );
  });
}

/** @param {NodeJS.WriteStream} stream @param {string} value */
async function writeStream(stream, value) {
  await new Promise((resolveWrite, rejectWrite) => {
    /** @param {unknown} error */
    const complete = (error) => error === undefined || error === null ? resolveWrite(undefined) : rejectWrite(error);
    try { stream.write(value, complete); } catch (error) { rejectWrite(error); }
  });
}

/** @param {{candidateRoot: string; buildId: string; locatorRef: string}} options */
async function runCli(options) {
  const candidate = await readCandidate(options);
  const canonicalTemporary = await realpath(tmpdir());
  const consumerRoot = await mkdtemp(join(canonicalTemporary, "prologue-clean-consumer-"));
  const scratchRef = `clean-consumer:${randomBytes(32).toString("hex")}`;
  let observations;
  let primary;
  try {
    observations = await consumeCandidate(consumerRoot, candidate.executionPlan, candidate.tarballBytes);
  } catch (error) {
    primary = error;
  }
  try {
    await rm(consumerRoot, { recursive: true, force: true, maxRetries: 0 });
    try {
      await lstat(consumerRoot);
      fail("CLEAN_CONSUMER_CLEANUP_FAILED");
    } catch (error) {
      let errorCode;
      try {
        errorCode = error !== null && typeof error === "object" && "code" in error
          ? /** @type {{code?: unknown}} */ (error).code
          : undefined;
      } catch {
        fail("CLEAN_CONSUMER_CLEANUP_FAILED");
      }
      if (errorCode !== "ENOENT") fail("CLEAN_CONSUMER_CLEANUP_FAILED");
    }
  } catch {
    fail("CLEAN_CONSUMER_CLEANUP_FAILED");
  }
  if (primary !== undefined) throw primary;
  if (!observations) fail("CLEAN_CONSUMER_RECEIPT_INVALID");
  return createCleanConsumerReceiptUnchecked({
    executionPlan: candidate.executionPlan,
    observedRows: observations,
    scratchRef,
    cleanup: "completed",
  });
}

async function main() {
  const options = parseCli(process.argv.slice(2));
  if (!("candidateRoot" in options)) {
    await writeStream(process.stdout, "usage: test-clean-consumer --candidate-root <external-root> --candidate-build-id <build-id> --candidate-locator-ref <sha256-ref>\n");
    return;
  }
  const receipt = await runCli({ candidateRoot: options.candidateRoot, buildId: options.buildId, locatorRef: options.locatorRef });
  await writeStream(process.stdout, `${canonicalJson(receipt)}\n`);
}

const isDirect = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
  main().catch(async (error) => {
    const code = issuedCode(error, "CLEAN_CONSUMER_IDENTITY_MISMATCH");
    try { await writeStream(process.stderr, `${code}\n`); } catch { /* Broken streams still fail closed. */ }
    process.exitCode = 1;
  });
}
