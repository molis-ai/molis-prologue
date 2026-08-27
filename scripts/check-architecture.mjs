import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  posix,
  relative,
  resolve,
  sep,
} from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

import { createEntrypointPlan } from "./generate-entrypoints.mjs";

/** @typedef {"node" | "browser" | "tauri"} ArchitectureEnvironment */
/** @typedef {"DOMAIN_DEPENDENCY_DIRECTION" | "APPLICATION_DEPENDENCY_DIRECTION" | "PUBLIC_FACADE_DEPENDENCY_DIRECTION" | "CONSUMER_PUBLIC_IMPORT_BOUNDARY" | "ADEPTIFY_RUNTIME_DEPENDENCY"} ArchitectureRuleId */
/** @typedef {"ARCHITECTURE_LAYER_VIOLATION" | "DEEP_IMPORT_FORBIDDEN" | "FORBIDDEN_DEPENDENCY"} ArchitectureFindingCode */
/** @typedef {"PACKAGE_EXPORT_UNKNOWN" | "PACKAGE_TARGET_UNSUPPORTED" | "DEEP_IMPORT_FORBIDDEN" | "ARCHITECTURE_INPUT_INVALID" | "ARCHITECTURE_FIXTURE_INVALID" | "ARCHITECTURE_PACKAGE_TRUTH_INVALID" | "ARCHITECTURE_PATH_INVALID" | "ARCHITECTURE_SOURCE_UNREADABLE" | "ARCHITECTURE_PARSE_FAILED" | "ARCHITECTURE_DEPENDENCY_UNRESOLVED" | "ARCHITECTURE_REPORT_INVALID" | "ARCHITECTURE_SCAN_CANCELLED" | "ARCHITECTURE_SCAN_TIMEOUT"} ArchitectureScannerErrorCode */
/** @typedef {"argv" | "cwd" | "fixture" | "export-manifest" | "package-manifest" | "package-info" | "entrypoint-plan" | "scan-root" | "source" | "report" | "abort"} ArchitectureCauseRef */
/** @typedef {Readonly<{ signal: AbortSignal; code: "ARCHITECTURE_SCAN_CANCELLED" | "ARCHITECTURE_SCAN_TIMEOUT" }>} ArchitectureAbort */
/** @typedef {Readonly<{ mode: "production"; abort?: ArchitectureAbort }> | Readonly<{ mode: "fixture"; root: string; abort?: ArchitectureAbort }>} ArchitectureScanInput */
/** @typedef {Readonly<{ specifier: string; importPath: string; typesPath: string; environments: readonly ArchitectureEnvironment[] }>} PackageExportResolution */
/** @typedef {Readonly<{ ruleId: ArchitectureRuleId; relativeRef: string; contentDigest: string; code: ArchitectureFindingCode }>} ArchitectureFinding */
/** @typedef {Readonly<{ schemaVersion: 1; verdict: "passed" | "failed"; fixtureDigest: string; ruleSetDigest: string; exportManifestDigest: string; generationIdentityDigest: string; entrypointPlanDigest: string; packageManifestSetDigest: string; sourceSetDigest: string; scannedSourceFileCount: number; scannedPackageManifestCount: number; totalFindingCount: number; truncated: boolean; findings: readonly ArchitectureFinding[]; reportDigest: string }>} ArchitectureReport */
/** @typedef {Readonly<{ relativeRef: string; byteLength: number; contentDigest: string }>} DigestRow */
/** @typedef {Readonly<{ dev: string; ino: string; mode: string; type: "directory" | "file" }>} PathIdentity */
/** @typedef {Readonly<{ identity: PathIdentity; names?: readonly string[] }>} PathSnapshot */
/** @typedef {Readonly<{ root: string; abort?: ArchitectureAbort; paths: Map<string, PathSnapshot>; files: Map<string, Uint8Array>; optionalRoots: Map<string, boolean> }>} ScanSnapshot */
/** @typedef {Readonly<{ relativeRef: string; bytes: Uint8Array; contentDigest: string; dependencies: readonly string[] }>} ParsedSource */
/** @typedef {Readonly<{ kind: "domain" | "application" | "ports" | "public" | "kernel" | "consumer" | "other"; domain?: string; core?: true }>} PathClass */

const PRODUCTION_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURE_REF = "packages/sdk/test/fixtures/item-01/illegal-imports.v2.json";
const FIXED_INPUT_PATHS = Object.freeze({
  exportManifest: "packages/sdk/test/fixtures/item-01/export-manifest.v2.json",
  packageManifest: "packages/sdk/package.json",
  packageInfo: "packages/sdk/src/package-info.ts",
  entrypointPlanner: "scripts/generate-entrypoints.mjs",
});
const FUNCTION_P0_PATH = "packages/sdk/src/function-p0.ts";
const MODEL_P0_PATH = "packages/sdk/src/model-p0.ts";
const PLATFORM_CORE_OWNER_SET = new Set(["composition", "host", "observability", "storage", "testing"]);
const SESSION_P0_PATH = "packages/sdk/src/session-p0.ts";
const SOURCE_EXTENSIONS = Object.freeze([".cjs", ".cts", ".js", ".jsx", ".mjs", ".mts", ".ts", ".tsx"]);
const SOURCE_EXTENSION_SET = new Set(SOURCE_EXTENSIONS);
const DEPENDENCY_FORMS = Object.freeze(["import-declaration", "export-declaration", "import-equals", "import-type", "dynamic-import", "commonjs-require"]);
const SOURCE_ROOTS = Object.freeze([
  Object.freeze({ path: "packages", required: true }),
  Object.freeze({ path: "scripts", required: true }),
  Object.freeze({ path: "examples", required: false }),
  Object.freeze({ path: "templates", required: false }),
]);
const PACKAGE_MANIFEST_ROOTS = Object.freeze(["package.json", "packages", "examples", "templates"]);
const IGNORED_DIRECTORY_NAMES = Object.freeze([".generated", "coverage", "dist", "node_modules", "target"]);
const IGNORED_DIRECTORY_SET = new Set(IGNORED_DIRECTORY_NAMES);
const LIMITS = Object.freeze({
  maxFileBytes: 1_048_576,
  maxSourceFiles: 10_000,
  maxSourceBytes: 67_108_864,
  maxPackageManifests: 1_000,
});
const RULES = Object.freeze([
  Object.freeze({ ruleId: "DOMAIN_DEPENDENCY_DIRECTION", fromClass: "domain", decision: "same-domain-domain-or-kernel-only", stableCode: "ARCHITECTURE_LAYER_VIOLATION" }),
  Object.freeze({ ruleId: "APPLICATION_DEPENDENCY_DIRECTION", fromClass: "application-and-core-ports", decision: "legacy-application-allows-public-core-application-denies-public-core-ports-domain-ports-kernel-only", stableCode: "ARCHITECTURE_LAYER_VIOLATION" }),
  Object.freeze({ ruleId: "PUBLIC_FACADE_DEPENDENCY_DIRECTION", fromClass: "public", decision: "same-domain-application-public-or-cross-domain-public-or-kernel-only", stableCode: "ARCHITECTURE_LAYER_VIOLATION" }),
  Object.freeze({ ruleId: "CONSUMER_PUBLIC_IMPORT_BOUNDARY", fromClass: "consumer", decision: "exact-21-public-specifiers-only", stableCode: "DEEP_IMPORT_FORBIDDEN" }),
  Object.freeze({ ruleId: "ADEPTIFY_RUNTIME_DEPENDENCY", fromClass: "source-and-runtime-package-maps", decision: "deny-adeptify-runtime", stableCode: "FORBIDDEN_DEPENDENCY" }),
]);
const ENVIRONMENTS = new Set(["node", "browser", "tauri"]);
const textDecoder = new TextDecoder("utf-8", { fatal: true });

export class ArchitectureScannerError extends Error {
  /**
   * @param {ArchitectureScannerErrorCode} code
   * @param {ArchitectureCauseRef | undefined} [causeRef]
   */
  constructor(code, causeRef) {
    super(code);
    Object.defineProperty(this, "name", { value: "ArchitectureScannerError", configurable: true });
    /** @readonly */ this.code = code;
    /** @readonly */ this.retryable = /** @type {const} */ (false);
    if (causeRef !== undefined) /** @readonly */ this.causeRef = causeRef;
  }
}

/** @param {ArchitectureScannerErrorCode} code @param {ArchitectureCauseRef | undefined} [causeRef] @returns {never} */
function fail(code, causeRef) {
  throw new ArchitectureScannerError(code, causeRef);
}

/** @param {string} left @param {string} right @returns {number} */
function compareCodeUnits(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** @param {unknown} value @returns {string} */
function canonicalJson(value) {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new TypeError("non-canonical number");
    return String(value);
  }
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  if (typeof value !== "object") throw new TypeError("non-canonical value");
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw new TypeError("non-plain object");
  const keys = Reflect.ownKeys(value);
  if (keys.some((key) => typeof key !== "string")) throw new TypeError("symbol key");
  /** @type {string[]} */
  const names = /** @type {string[]} */ (keys).sort(compareCodeUnits);
  return `{${names.map((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor === undefined || !("value" in descriptor)) throw new TypeError("accessor");
    return `${JSON.stringify(key)}:${canonicalJson(descriptor.value)}`;
  }).join(",")}}`;
}

/** @param {Uint8Array | string} input @returns {string} */
function sha256(input) {
  return `sha256:${createHash("sha256").update(input).digest("hex")}`;
}

/** @param {string} tag @param {unknown} value @returns {string} */
function taggedDigest(tag, value) {
  return sha256(`${tag}\0${canonicalJson(value)}`);
}

/** @template T @param {T} value @returns {Readonly<T>} */
function deepFreeze(value) {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    for (const key of Object.keys(value)) deepFreeze(/** @type {Record<string, unknown>} */ (value)[key]);
    Object.freeze(value);
  }
  return value;
}

/** @param {Uint8Array} left @param {Uint8Array} right @returns {boolean} */
function equalBytes(left, right) {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) if (left[index] !== right[index]) return false;
  return true;
}

/**
 * @param {unknown} value
 * @returns {Readonly<Record<string, unknown>> | undefined}
 */
function inspectPlainObject(value) {
  try {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return undefined;
    const keys = Reflect.ownKeys(value);
    if (keys.some((key) => typeof key !== "string")) return undefined;
    /** @type {Record<string, unknown>} */
    const result = {};
    for (const key of /** @type {string[]} */ (keys)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor === undefined || !("value" in descriptor)) return undefined;
      result[key] = descriptor.value;
    }
    return result;
  } catch {
    return undefined;
  }
}

/** @param {Readonly<Record<string, unknown>>} object @param {readonly string[]} expected @returns {boolean} */
function hasExactKeys(object, expected) {
  const actual = Object.keys(object).sort(compareCodeUnits);
  const sortedExpected = [...expected].sort(compareCodeUnits);
  return actual.length === sortedExpected.length && actual.every((key, index) => key === sortedExpected[index]);
}

/** @param {unknown} input @returns {ArchitectureScanInput} */
function validateScanInput(input) {
  const object = inspectPlainObject(input);
  if (object === undefined || typeof object.mode !== "string") fail("ARCHITECTURE_INPUT_INVALID", "scan-root");
  const hasAbort = Object.hasOwn(object, "abort");
  if (object.mode === "production") {
    if (!hasExactKeys(object, hasAbort ? ["mode", "abort"] : ["mode"])) fail("ARCHITECTURE_INPUT_INVALID", "scan-root");
  } else if (object.mode === "fixture") {
    if (!hasExactKeys(object, hasAbort ? ["mode", "root", "abort"] : ["mode", "root"]) || typeof object.root !== "string") {
      fail("ARCHITECTURE_INPUT_INVALID", "scan-root");
    }
  } else {
    fail("ARCHITECTURE_INPUT_INVALID", "scan-root");
  }
  /** @type {ArchitectureAbort | undefined} */
  let abort;
  if (hasAbort) {
    const abortObject = inspectPlainObject(object.abort);
    if (abortObject === undefined || !hasExactKeys(abortObject, ["signal", "code"]) ||
      (abortObject.code !== "ARCHITECTURE_SCAN_CANCELLED" && abortObject.code !== "ARCHITECTURE_SCAN_TIMEOUT")) {
      fail("ARCHITECTURE_INPUT_INVALID", "abort");
    }
    try {
      if (!(abortObject.signal instanceof AbortSignal)) fail("ARCHITECTURE_INPUT_INVALID", "abort");
    } catch {
      fail("ARCHITECTURE_INPUT_INVALID", "abort");
    }
    abort = { signal: /** @type {AbortSignal} */ (abortObject.signal), code: abortObject.code };
  }
  if (object.mode === "production") return abort === undefined ? { mode: "production" } : { mode: "production", abort };
  return abort === undefined
    ? { mode: "fixture", root: /** @type {string} */ (object.root) }
    : { mode: "fixture", root: /** @type {string} */ (object.root), abort };
}

/** @param {ArchitectureAbort | undefined} abort */
function checkAbort(abort) {
  if (abort === undefined) return;
  try {
    if (abort.signal.aborted) fail(abort.code, "abort");
  } catch (error) {
    if (error instanceof ArchitectureScannerError) throw error;
    fail("ARCHITECTURE_INPUT_INVALID", "abort");
  }
}

/** @param {Uint8Array} bytes @param {number} maxBytes @param {ArchitectureScannerErrorCode} code @param {ArchitectureCauseRef} causeRef @returns {string} */
function decodeExactText(bytes, maxBytes, code, causeRef) {
  if (bytes.byteLength === 0 || bytes.byteLength > maxBytes || bytes[bytes.byteLength - 1] !== 0x0a ||
    bytes.includes(0x00) || bytes.includes(0x0d) ||
    (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)) {
    fail(code, causeRef);
  }
  try {
    return textDecoder.decode(bytes);
  } catch {
    fail(code, causeRef);
  }
}

/** @param {ts.Node} node @param {Set<string>} seen @param {ArchitectureScannerErrorCode} code @param {ArchitectureCauseRef} causeRef @returns {unknown} */
function jsonNodeToValue(node, seen, code, causeRef) {
  if (ts.isStringLiteral(node)) return node.text;
  if (ts.isNumericLiteral(node)) {
    const value = Number(node.text);
    if (!Number.isFinite(value)) fail(code, causeRef);
    return value;
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(node.operand)) {
    const value = -Number(node.operand.text);
    if (!Number.isFinite(value)) fail(code, causeRef);
    return value;
  }
  if (ts.isArrayLiteralExpression(node)) return node.elements.map((element) => jsonNodeToValue(element, seen, code, causeRef));
  if (ts.isObjectLiteralExpression(node)) {
    /** @type {Record<string, unknown>} */
    const result = {};
    for (const property of node.properties) {
      if (!ts.isPropertyAssignment(property) || !ts.isStringLiteral(property.name)) fail(code, causeRef);
      const key = property.name.text;
      if (seen.has(`${node.pos}\0${key}`)) fail(code, causeRef);
      seen.add(`${node.pos}\0${key}`);
      result[key] = jsonNodeToValue(property.initializer, seen, code, causeRef);
    }
    return result;
  }
  fail(code, causeRef);
}

/** @param {Uint8Array} bytes @param {string} relativeRef @param {ArchitectureScannerErrorCode} code @param {ArchitectureCauseRef} causeRef @returns {Readonly<Record<string, unknown>>} */
function parseJsonObject(bytes, relativeRef, code, causeRef) {
  const text = decodeExactText(bytes, LIMITS.maxFileBytes, code, causeRef);
  const sourceFile = ts.parseJsonText(relativeRef, text);
  const diagnostics = /** @type {{ readonly parseDiagnostics: readonly import("typescript").Diagnostic[] }} */ (/** @type {unknown} */ (sourceFile)).parseDiagnostics;
  const statement = sourceFile.statements[0];
  if (diagnostics.length !== 0 || sourceFile.statements.length !== 1 || statement === undefined || !ts.isExpressionStatement(statement)) fail(code, causeRef);
  const value = jsonNodeToValue(statement.expression, new Set(), code, causeRef);
  const object = inspectPlainObject(value);
  if (object === undefined) fail(code, causeRef);
  return object;
}

/** @param {readonly string[]} publicSpecifiers @returns {Readonly<Record<string, unknown>>} */
function expectedFixture(publicSpecifiers) {
  return {
    schemaVersion: 2,
    fixtureId: "FX-ITEM-01-002",
    parser: {
      package: "typescript",
      version: "5.9.3",
      scriptTarget: "ES2024",
      sourceExtensions: [...SOURCE_EXTENSIONS],
      dependencyForms: [...DEPENDENCY_FORMS],
    },
    scan: {
      sourceRoots: SOURCE_ROOTS.map((row) => ({ ...row })),
      packageManifestRoots: [...PACKAGE_MANIFEST_ROOTS],
      ignoredDirectoryNames: [...IGNORED_DIRECTORY_NAMES],
      limits: { ...LIMITS },
    },
    rules: RULES.map((rule) => ({ ...rule })),
    allowedPublicSpecifiers: [...publicSpecifiers],
    inputPaths: { ...FIXED_INPUT_PATHS },
  };
}

/** @param {Uint8Array} bytes @returns {Readonly<Record<string, unknown>>} */
function validateFixture(bytes) {
  const fixture = parseJsonObject(bytes, FIXTURE_REF, "ARCHITECTURE_FIXTURE_INVALID", "fixture");
  const specifiers = fixture.allowedPublicSpecifiers;
  if (!Array.isArray(specifiers) || specifiers.length !== 21 ||
    specifiers.some((specifier) => typeof specifier !== "string" || specifier.length === 0) ||
    new Set(specifiers).size !== specifiers.length) {
    fail("ARCHITECTURE_FIXTURE_INVALID", "fixture");
  }
  try {
    if (canonicalJson(fixture) !== canonicalJson(expectedFixture(/** @type {string[]} */ (specifiers)))) {
      fail("ARCHITECTURE_FIXTURE_INVALID", "fixture");
    }
  } catch (error) {
    if (error instanceof ArchitectureScannerError) throw error;
    fail("ARCHITECTURE_FIXTURE_INVALID", "fixture");
  }
  return deepFreeze(fixture);
}

/**
 * @param {Uint8Array} exportManifestBytes
 * @param {Uint8Array} packageManifestBytes
 * @param {Uint8Array} packageInfoBytes
 * @param {Uint8Array} functionP0Bytes
 * @param {Uint8Array} modelP0Bytes
 * @param {Uint8Array} sessionP0Bytes
 */
function acceptedPlan(exportManifestBytes, packageManifestBytes, packageInfoBytes, functionP0Bytes, modelP0Bytes, sessionP0Bytes) {
  if (ts.version !== "5.9.3") fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", "entrypoint-plan");
  let plan;
  try {
    plan = createEntrypointPlan({
      exportManifestBytes: new Uint8Array(exportManifestBytes),
      packageManifestBytes: new Uint8Array(packageManifestBytes),
      sourceBindings: [
        {
          specifier: "@prologue/sdk",
          ownerItem: "ITEM-01",
          path: "packages/sdk/src/package-info.ts",
          sourceBytes: new Uint8Array(packageInfoBytes),
        },
        {
          specifier: "@prologue/sdk/function",
          ownerItem: "ITEM-05",
          path: "packages/sdk/src/function-p0.ts",
          sourceBytes: new Uint8Array(functionP0Bytes),
        },
        {
          specifier: "@prologue/sdk/model",
          ownerItem: "ITEM-03",
          path: "packages/sdk/src/model-p0.ts",
          sourceBytes: new Uint8Array(modelP0Bytes),
        },
        {
          specifier: "@prologue/sdk/session",
          ownerItem: "ITEM-04",
          path: "packages/sdk/src/session-p0.ts",
          sourceBytes: new Uint8Array(sessionP0Bytes),
        },
      ],
    });
  } catch {
    fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", "entrypoint-plan");
  }
  try {
    if (plan.entries.length !== 21 || plan.exportManifestDigest !== sha256(exportManifestBytes) ||
      plan.packageManifestDigest !== sha256(packageManifestBytes)) {
      fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", "entrypoint-plan");
    }
    const rootSourceRef = plan.entries[0]?.sourceRefs[0];
    const functionEntry = plan.entries.find((entry) => entry.specifier === "@prologue/sdk/function");
    const functionSourceRef = functionEntry?.sourceRefs[0];
    const modelEntry = plan.entries.find((entry) => entry.specifier === "@prologue/sdk/model");
    const modelSourceRef = modelEntry?.sourceRefs[0];
    const sessionEntry = plan.entries.find((entry) => entry.specifier === "@prologue/sdk/session");
    const sessionSourceRef = sessionEntry?.sourceRefs[0];
    if (rootSourceRef === undefined || rootSourceRef.ownerItem !== "ITEM-01" ||
      rootSourceRef.path !== "packages/sdk/src/package-info.ts" || rootSourceRef.digest !== sha256(packageInfoBytes)) {
      fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", "entrypoint-plan");
    }
    if (functionSourceRef === undefined || functionSourceRef.ownerItem !== "ITEM-05" ||
      functionSourceRef.path !== "packages/sdk/src/function-p0.ts" || functionSourceRef.digest !== sha256(functionP0Bytes) ||
      functionEntry?.state !== "implemented") {
      fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", "entrypoint-plan");
    }
    if (modelSourceRef === undefined || modelSourceRef.ownerItem !== "ITEM-03" ||
      modelSourceRef.path !== "packages/sdk/src/model-p0.ts" || modelSourceRef.digest !== sha256(modelP0Bytes) ||
      modelEntry?.state !== "implemented") {
      fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", "entrypoint-plan");
    }
    if (sessionSourceRef === undefined || sessionSourceRef.ownerItem !== "ITEM-04" ||
      sessionSourceRef.path !== "packages/sdk/src/session-p0.ts" || sessionSourceRef.digest !== sha256(sessionP0Bytes) ||
      sessionEntry?.state !== "implemented") {
      fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", "entrypoint-plan");
    }
    const sourceBindingSetDigest = taggedDigest("prologue-entrypoint-source-bindings-v1", [
      {
        specifier: "@prologue/sdk",
        ownerItem: rootSourceRef.ownerItem,
        path: rootSourceRef.path,
        digest: rootSourceRef.digest,
      },
      {
        specifier: "@prologue/sdk/function",
        ownerItem: functionSourceRef.ownerItem,
        path: functionSourceRef.path,
        digest: functionSourceRef.digest,
      },
      {
        specifier: "@prologue/sdk/model",
        ownerItem: modelSourceRef.ownerItem,
        path: modelSourceRef.path,
        digest: modelSourceRef.digest,
      },
      {
        specifier: "@prologue/sdk/session",
        ownerItem: sessionSourceRef.ownerItem,
        path: sessionSourceRef.path,
        digest: sessionSourceRef.digest,
      },
    ]);
    if (sourceBindingSetDigest !== plan.sourceBindingSetDigest) fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", "entrypoint-plan");
    const identityEntries = plan.entries.map((entry) => ({
      specifier: entry.specifier,
      exportKey: entry.exportKey,
      importPath: entry.importPath,
      typesPath: entry.typesPath,
      environments: [...entry.environments],
      state: entry.state,
      reasonCode: entry.reasonCode,
      sourceRefs: entry.sourceRefs.map((sourceRef) => ({ ...sourceRef })),
      generatedSourcePath: entry.generatedSourcePath,
      generatedBodyKind: entry.specifier === "@prologue/sdk"
        ? "root-package-info-reexport-v1"
        : entry.specifier === "@prologue/sdk/function"
          ? "function-p0-types-reexport-v1"
          : entry.specifier === "@prologue/sdk/model"
            ? "model-p0-types-reexport-v1"
            : entry.specifier === "@prologue/sdk/session"
              ? "session-p0-types-reexport-v1"
              : "unavailable-empty-module-v1",
    }));
    const identity = {
      schemaVersion: 1,
      generatorContract: "entrypoint-generation-v3",
      planSchemaVersion: 1,
      generatedSourceSchemaVersion: 1,
      packageName: plan.packageName,
      packageVersion: plan.packageVersion,
      exportManifestDigest: plan.exportManifestDigest,
      packageManifestDigest: plan.packageManifestDigest,
      sourceBindingSetDigest: plan.sourceBindingSetDigest,
      entries: identityEntries,
    };
    if (taggedDigest("prologue-entrypoint-generation-identity-v1", identity) !== plan.generationIdentityDigest) {
      fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", "entrypoint-plan");
    }
    const planWithoutDigest = {
      schemaVersion: plan.schemaVersion,
      packageName: plan.packageName,
      packageVersion: plan.packageVersion,
      exportManifestDigest: plan.exportManifestDigest,
      packageManifestDigest: plan.packageManifestDigest,
      sourceBindingSetDigest: plan.sourceBindingSetDigest,
      generationIdentityDigest: plan.generationIdentityDigest,
      entries: plan.entries.map((entry) => ({
        ...entry,
        environments: [...entry.environments],
        sourceRefs: entry.sourceRefs.map((sourceRef) => ({ ...sourceRef })),
      })),
    };
    if (taggedDigest("prologue-entrypoint-plan-v1", planWithoutDigest) !== plan.planDigest) {
      fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", "entrypoint-plan");
    }
  } catch (error) {
    if (error instanceof ArchitectureScannerError) throw error;
    fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", "entrypoint-plan");
  }
  return plan;
}

/** @param {string} parent @param {string} child @returns {boolean} */
function containsPath(parent, child) {
  return child === parent || child.startsWith(`${parent}${sep}`);
}

/** @param {string} path @returns {boolean} */
function hasExactAbsoluteSpelling(path) {
  return isAbsolute(path) && path.length > 1 && !path.includes("\0") && !path.includes("\\") &&
    !path.endsWith(sep) && resolve(path) === path && !path.split(sep).includes("..") && !path.split(sep).includes(".");
}

/** @param {import("node:fs").BigIntStats} stat @returns {PathIdentity} */
function identityFromStat(stat) {
  const type = stat.isDirectory() ? "directory" : stat.isFile() ? "file" : undefined;
  if (type === undefined || stat.isSymbolicLink()) fail("ARCHITECTURE_PATH_INVALID", "scan-root");
  return { dev: String(stat.dev), ino: String(stat.ino), mode: String(stat.mode), type };
}

/** @param {PathIdentity} left @param {PathIdentity} right @returns {boolean} */
function sameIdentity(left, right) {
  return left.dev === right.dev && left.ino === right.ino && left.mode === right.mode && left.type === right.type;
}

/** @param {ScanSnapshot} snapshot @param {string} path @param {"directory" | "file" | undefined} expectedType @returns {Promise<PathIdentity>} */
async function exactIdentity(snapshot, path, expectedType) {
  checkAbort(snapshot.abort);
  if (!containsPath(snapshot.root, path)) fail("ARCHITECTURE_PATH_INVALID", "scan-root");
  let stat;
  try {
    stat = await fs.lstat(path, { bigint: true });
  } catch {
    fail("ARCHITECTURE_PATH_INVALID", "scan-root");
  }
  const identity = identityFromStat(stat);
  if (expectedType !== undefined && identity.type !== expectedType) fail("ARCHITECTURE_PATH_INVALID", "scan-root");
  let canonical;
  try {
    canonical = await fs.realpath(path);
  } catch {
    fail("ARCHITECTURE_PATH_INVALID", "scan-root");
  }
  if (canonical !== path) fail("ARCHITECTURE_PATH_INVALID", "scan-root");
  const existing = snapshot.paths.get(path);
  if (existing === undefined) snapshot.paths.set(path, { identity });
  else if (!sameIdentity(existing.identity, identity)) fail("ARCHITECTURE_PATH_INVALID", "scan-root");
  checkAbort(snapshot.abort);
  return identity;
}

/** @param {ScanSnapshot} snapshot @param {string} path @param {"directory" | "file"} leafType @returns {Promise<PathIdentity>} */
async function exactComponents(snapshot, path, leafType) {
  const relativeRef = relative(snapshot.root, path).replaceAll("\\", "/");
  if (relativeRef === "" || relativeRef === ".") return exactIdentity(snapshot, snapshot.root, leafType);
  if (relativeRef.startsWith("../") || relativeRef === ".." || relativeRef.includes("\0") || relativeRef.includes("\\")) {
    fail("ARCHITECTURE_PATH_INVALID", "scan-root");
  }
  let current = snapshot.root;
  const parts = relativeRef.split("/");
  /** @type {PathIdentity | undefined} */
  let result;
  for (const [index, part] of parts.entries()) {
    if (part === "" || part === "." || part === "..") fail("ARCHITECTURE_PATH_INVALID", "scan-root");
    current = join(current, part);
    result = await exactIdentity(snapshot, current, index === parts.length - 1 ? leafType : "directory");
  }
  if (result === undefined) fail("ARCHITECTURE_PATH_INVALID", "scan-root");
  return result;
}

/** @param {ScanSnapshot} snapshot @param {string} path @returns {Promise<readonly string[]>} */
async function exactDirectory(snapshot, path) {
  await exactComponents(snapshot, path, "directory");
  let names;
  try {
    names = (await fs.readdir(path)).sort(compareCodeUnits);
  } catch {
    fail("ARCHITECTURE_SOURCE_UNREADABLE", "source");
  }
  if (names.some((name) => name === "" || name === "." || name === ".." || name.includes("/") || name.includes("\\") || name.includes("\0"))) {
    fail("ARCHITECTURE_PATH_INVALID", "scan-root");
  }
  const existing = snapshot.paths.get(path);
  if (existing === undefined) fail("ARCHITECTURE_PATH_INVALID", "scan-root");
  if (existing.names === undefined) snapshot.paths.set(path, { identity: existing.identity, names: [...names] });
  else if (existing.names.length !== names.length || existing.names.some((name, index) => name !== names[index])) {
    fail("ARCHITECTURE_PATH_INVALID", "scan-root");
  }
  checkAbort(snapshot.abort);
  return names;
}

/** @param {ScanSnapshot} snapshot @param {string} path @param {ArchitectureScannerErrorCode} limitCode @param {ArchitectureCauseRef} causeRef @returns {Promise<Uint8Array>} */
async function exactFile(snapshot, path, limitCode, causeRef) {
  const identity = await exactComponents(snapshot, path, "file");
  let before;
  try {
    before = await fs.lstat(path, { bigint: true });
  } catch {
    fail("ARCHITECTURE_PATH_INVALID", "scan-root");
  }
  if (before.size > BigInt(LIMITS.maxFileBytes)) fail(limitCode, causeRef);
  let bytes;
  try {
    bytes = new Uint8Array(await fs.readFile(path));
  } catch {
    fail("ARCHITECTURE_SOURCE_UNREADABLE", causeRef);
  }
  if (BigInt(bytes.byteLength) !== before.size) fail("ARCHITECTURE_PATH_INVALID", "scan-root");
  const afterIdentity = await exactIdentity(snapshot, path, "file");
  if (!sameIdentity(identity, afterIdentity)) fail("ARCHITECTURE_PATH_INVALID", "scan-root");
  const existing = snapshot.files.get(path);
  if (existing === undefined) snapshot.files.set(path, new Uint8Array(bytes));
  else if (!equalBytes(existing, bytes)) fail("ARCHITECTURE_PATH_INVALID", "scan-root");
  checkAbort(snapshot.abort);
  return new Uint8Array(bytes);
}

/** @param {string} configuredRoot @param {ArchitectureAbort | undefined} abort @param {boolean} fixtureMode @returns {Promise<ScanSnapshot>} */
async function createSnapshot(configuredRoot, abort, fixtureMode) {
  checkAbort(abort);
  if (!hasExactAbsoluteSpelling(configuredRoot)) fail("ARCHITECTURE_PATH_INVALID", "scan-root");
  if (fixtureMode) {
    if (!basename(configuredRoot).startsWith("prologue-architecture-") ||
      containsPath(PRODUCTION_ROOT, configuredRoot) || containsPath(configuredRoot, PRODUCTION_ROOT)) {
      fail("ARCHITECTURE_PATH_INVALID", "scan-root");
    }
  }
  /** @type {ScanSnapshot} */
  const snapshot = { root: configuredRoot, ...(abort === undefined ? {} : { abort }), paths: new Map(), files: new Map(), optionalRoots: new Map() };
  await exactIdentity(snapshot, configuredRoot, "directory");
  return snapshot;
}

/** @param {ScanSnapshot} snapshot @param {string} rootRef @param {boolean} required @returns {Promise<boolean>} */
async function rootPresence(snapshot, rootRef, required) {
  const path = join(snapshot.root, rootRef);
  checkAbort(snapshot.abort);
  try {
    const stat = await fs.lstat(path, { bigint: true });
    const identity = identityFromStat(stat);
    if (identity.type !== "directory") fail("ARCHITECTURE_PATH_INVALID", "scan-root");
    snapshot.optionalRoots.set(path, true);
    await exactIdentity(snapshot, path, "directory");
    return true;
  } catch (error) {
    if (error instanceof ArchitectureScannerError) throw error;
    if (/** @type {NodeJS.ErrnoException} */ (error).code === "ENOENT" && !required) {
      snapshot.optionalRoots.set(path, false);
      return false;
    }
    fail("ARCHITECTURE_PATH_INVALID", "scan-root");
  }
}

/**
 * @param {ScanSnapshot} snapshot
 * @param {string} directory
 * @param {boolean} collectPackageManifests
 * @param {Map<string, Uint8Array>} sources
 * @param {Map<string, Uint8Array>} packageManifests
 * @param {{ sourceBytes: number }} counters
 */
async function collectDirectory(snapshot, directory, collectPackageManifests, sources, packageManifests, counters) {
  const names = await exactDirectory(snapshot, directory);
  for (const name of names) {
    checkAbort(snapshot.abort);
    const child = join(directory, name);
    const identity = await exactIdentity(snapshot, child, undefined);
    if (identity.type === "directory") {
      const sdkSourceRelative = relative(join(snapshot.root, "packages/sdk/src"), child);
      const sdkProductionDirectory = sdkSourceRelative !== "" && sdkSourceRelative !== ".."
        && !sdkSourceRelative.startsWith(`..${sep}`) && !isAbsolute(sdkSourceRelative);
      if (!IGNORED_DIRECTORY_SET.has(name) || sdkProductionDirectory) {
        await collectDirectory(snapshot, child, collectPackageManifests, sources, packageManifests, counters);
      }
      continue;
    }
    const relativeRef = relative(snapshot.root, child).replaceAll("\\", "/");
    if (SOURCE_EXTENSION_SET.has(extname(name))) {
      const bytes = await exactFile(snapshot, child, "ARCHITECTURE_SOURCE_UNREADABLE", "source");
      if (!sources.has(relativeRef)) {
        sources.set(relativeRef, bytes);
        counters.sourceBytes += bytes.byteLength;
        if (sources.size > LIMITS.maxSourceFiles || counters.sourceBytes > LIMITS.maxSourceBytes) {
          fail("ARCHITECTURE_SOURCE_UNREADABLE", "source");
        }
      }
    }
    if (collectPackageManifests && name === "package.json") {
      const bytes = await exactFile(snapshot, child, "ARCHITECTURE_SOURCE_UNREADABLE", "source");
      packageManifests.set(relativeRef, bytes);
      if (packageManifests.size > LIMITS.maxPackageManifests) fail("ARCHITECTURE_SOURCE_UNREADABLE", "source");
    }
  }
}

/** @param {ScanSnapshot} snapshot @returns {Promise<void>} */
async function verifySnapshot(snapshot) {
  checkAbort(snapshot.abort);
  for (const [path, wasPresent] of [...snapshot.optionalRoots].sort(([left], [right]) => compareCodeUnits(left, right))) {
    if (wasPresent) continue;
    try {
      await fs.lstat(path, { bigint: true });
      fail("ARCHITECTURE_PATH_INVALID", "scan-root");
    } catch (error) {
      if (error instanceof ArchitectureScannerError) throw error;
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== "ENOENT") fail("ARCHITECTURE_PATH_INVALID", "scan-root");
    }
  }
  for (const [path, observed] of [...snapshot.paths].sort(([left], [right]) => compareCodeUnits(left, right))) {
    const identity = await exactIdentity(snapshot, path, observed.identity.type);
    if (!sameIdentity(identity, observed.identity)) fail("ARCHITECTURE_PATH_INVALID", "scan-root");
    if (observed.identity.type === "directory" && observed.names !== undefined) await exactDirectory(snapshot, path);
  }
  for (const [path, bytes] of [...snapshot.files].sort(([left], [right]) => compareCodeUnits(left, right))) {
    const reread = await exactFile(snapshot, path, "ARCHITECTURE_SOURCE_UNREADABLE", "source");
    if (!equalBytes(bytes, reread)) fail("ARCHITECTURE_PATH_INVALID", "scan-root");
  }
  checkAbort(snapshot.abort);
}

/** @param {ts.Expression} expression @returns {string} */
function dependencyLiteral(expression) {
  if (!ts.isStringLiteral(expression) && !ts.isNoSubstitutionTemplateLiteral(expression)) {
    fail("ARCHITECTURE_DEPENDENCY_UNRESOLVED", "source");
  }
  const value = expression.text;
  if (value.length === 0 || value.includes("\0") || value.includes("\\")) {
    fail("ARCHITECTURE_DEPENDENCY_UNRESOLVED", "source");
  }
  return value;
}

/** @param {Uint8Array} bytes @param {string} relativeRef @param {ArchitectureAbort | undefined} abort @returns {ParsedSource} */
function parseSource(bytes, relativeRef, abort) {
  checkAbort(abort);
  const sourceText = decodeExactText(bytes, LIMITS.maxFileBytes, "ARCHITECTURE_PARSE_FAILED", "source");
  const sourceFile = ts.createSourceFile(
    relativeRef,
    sourceText,
    ts.ScriptTarget.ES2024,
    true,
    /** @type {{ getScriptKindFromFileName(path: string): ts.ScriptKind }} */ (/** @type {unknown} */ (ts)).getScriptKindFromFileName(relativeRef),
  );
  const diagnostics = /** @type {{ readonly parseDiagnostics: readonly import("typescript").Diagnostic[] }} */ (/** @type {unknown} */ (sourceFile)).parseDiagnostics;
  if (diagnostics.length !== 0) fail("ARCHITECTURE_PARSE_FAILED", "source");
  /** @type {string[]} */
  const dependencies = [];
  /** @type {Set<ts.Node>} */
  const visitedJSDoc = new Set();
  /** @param {ts.Node} node */
  const visit = (node) => {
    checkAbort(abort);
    if (ts.isImportDeclaration(node)) {
      dependencies.push(dependencyLiteral(node.moduleSpecifier));
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined) {
      dependencies.push(dependencyLiteral(node.moduleSpecifier));
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      if (node.moduleReference.expression === undefined) fail("ARCHITECTURE_DEPENDENCY_UNRESOLVED", "source");
      dependencies.push(dependencyLiteral(node.moduleReference.expression));
    } else if (ts.isImportTypeNode(node)) {
      if (!ts.isLiteralTypeNode(node.argument)) fail("ARCHITECTURE_DEPENDENCY_UNRESOLVED", "source");
      dependencies.push(dependencyLiteral(node.argument.literal));
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const argument = node.arguments[0];
      if (node.arguments.length !== 1 || argument === undefined) fail("ARCHITECTURE_DEPENDENCY_UNRESOLVED", "source");
      dependencies.push(dependencyLiteral(argument));
    } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "require") {
      const argument = node.arguments[0];
      if (node.arguments.length !== 1 || argument === undefined) fail("ARCHITECTURE_DEPENDENCY_UNRESOLVED", "source");
      dependencies.push(dependencyLiteral(argument));
    }
    const jsDocNodes = /** @type {{ jsDoc?: readonly ts.JSDoc[] }} */ (node).jsDoc;
    if (jsDocNodes !== undefined) {
      for (const jsDocNode of jsDocNodes) {
        if (!visitedJSDoc.has(jsDocNode)) {
          visitedJSDoc.add(jsDocNode);
          visit(jsDocNode);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return {
    relativeRef,
    bytes: new Uint8Array(bytes),
    contentDigest: sha256(bytes),
    dependencies,
  };
}

/** @param {string} relativeRef @param {boolean} [sourcePath] @returns {PathClass} */
function classifyPath(relativeRef, sourcePath = false) {
  const parts = relativeRef.split("/");
  if (parts[0] === "examples" || parts[0] === "templates") return { kind: "consumer" };
  if (parts[0] !== "packages" || parts[1] !== "sdk" || parts[2] !== "src" || !SOURCE_EXTENSION_SET.has(extname(relativeRef))) {
    return { kind: "other" };
  }
  if (parts[3] === "kernel" && parts.length >= 5) return { kind: "kernel" };
  const domain = parts[3];
  if (domain === undefined || parts[4] === undefined) return { kind: "other" };
  if (parts[4] === "core" && PLATFORM_CORE_OWNER_SET.has(domain)) return { kind: "other" };
  if (parts[4] === "core") {
    const corePart = parts[5];
    if (parts.length === 6 && (corePart === "index.ts" || (!sourcePath && corePart === "index.js"))) {
      return { kind: "application", domain, core: true };
    }
    for (const kind of /** @type {const} */ (["domain", "application", "ports"])) {
      if (parts.length >= 7 && corePart === kind) return { kind, domain, core: true };
    }
    fail("ARCHITECTURE_PATH_INVALID", "source");
  }
  for (const kind of /** @type {const} */ (["domain", "application", "ports", "public"])) {
    const directFile = parts.length === 5 && parts[4] === `${kind}${extname(parts[4])}`;
    const directoryFile = parts[4] === kind && parts.length >= 6;
    if (directFile || directoryFile) return { kind, domain };
  }
  return { kind: "other" };
}

/** @param {string} importer @param {string} specifier @param {boolean} [allowCrossRoot] @returns {Readonly<{ bare: boolean; target?: string }>} */
function normalizeDependency(importer, specifier, allowCrossRoot = false) {
  if (specifier.startsWith("/")) fail("ARCHITECTURE_DEPENDENCY_UNRESOLVED", "source");
  const relativeSpecifier = specifier.startsWith("./") || specifier.startsWith("../");
  if (!relativeSpecifier) return { bare: true };
  const importerRoot = importer.split("/")[0];
  const target = posix.normalize(posix.join(posix.dirname(importer), specifier));
  if (importerRoot === undefined || target === "." || target === ".." || target.startsWith("../") ||
    (!allowCrossRoot && (target === importerRoot || !target.startsWith(`${importerRoot}/`)))) {
    fail("ARCHITECTURE_DEPENDENCY_UNRESOLVED", "source");
  }
  return { bare: false, target };
}

/** @param {string} value @returns {boolean} */
function isAdeptify(value) {
  return value === "@adeptify" || value.startsWith("@adeptify/");
}

/** @param {ParsedSource} source @param {ReadonlySet<string>} publicSpecifiers @returns {ArchitectureFinding[]} */
function evaluateSource(source, publicSpecifiers) {
  const sourceClass = classifyPath(source.relativeRef, true);
  let domainViolation = false;
  let applicationViolation = false;
  let publicViolation = false;
  let consumerViolation = false;
  let adeptifyViolation = false;
  for (const specifier of source.dependencies) {
    if (isAdeptify(specifier)) adeptifyViolation = true;
    if (sourceClass.kind === "domain") {
      const normalized = normalizeDependency(source.relativeRef, specifier);
      const targetClass = normalized.bare ? /** @type {PathClass} */ ({ kind: "other" }) : classifyPath(/** @type {string} */ (normalized.target));
      if (!(targetClass.kind === "kernel" || (targetClass.kind === "domain" && targetClass.domain === sourceClass.domain))) {
        domainViolation = true;
      }
    } else if (sourceClass.kind === "application") {
      const normalized = normalizeDependency(source.relativeRef, specifier);
      const targetClass = normalized.bare ? /** @type {PathClass} */ ({ kind: "other" }) : classifyPath(/** @type {string} */ (normalized.target));
      if (!(targetClass.kind === "kernel" || (sourceClass.core !== true && targetClass.kind === "public") ||
        ((targetClass.kind === "domain" || targetClass.kind === "application" || targetClass.kind === "ports") && targetClass.domain === sourceClass.domain))) {
        applicationViolation = true;
      }
    } else if (sourceClass.kind === "ports" && sourceClass.core === true) {
      const normalized = normalizeDependency(source.relativeRef, specifier);
      const targetClass = normalized.bare ? /** @type {PathClass} */ ({ kind: "other" }) : classifyPath(/** @type {string} */ (normalized.target));
      if (!(targetClass.kind === "kernel" ||
        ((targetClass.kind === "domain" || targetClass.kind === "ports") && targetClass.domain === sourceClass.domain))) {
        applicationViolation = true;
      }
    } else if (sourceClass.kind === "public") {
      const normalized = normalizeDependency(source.relativeRef, specifier);
      const targetClass = normalized.bare ? /** @type {PathClass} */ ({ kind: "other" }) : classifyPath(/** @type {string} */ (normalized.target));
      if (!(targetClass.kind === "kernel" || targetClass.kind === "public" ||
        (targetClass.kind === "application" && targetClass.domain === sourceClass.domain))) {
        publicViolation = true;
      }
    } else if (sourceClass.kind === "consumer") {
      const normalized = normalizeDependency(source.relativeRef, specifier, true);
      if (specifier === "@prologue/sdk" || specifier.startsWith("@prologue/sdk/")) {
        if (!publicSpecifiers.has(specifier)) consumerViolation = true;
      } else if (normalized.bare) {
        if (specifier === "packages/sdk/src" || specifier.startsWith("packages/sdk/src/") ||
          specifier === "packages/sdk/dist" || specifier.startsWith("packages/sdk/dist/")) consumerViolation = true;
      } else {
        const target = /** @type {string} */ (normalized.target);
        if (target === "packages/sdk/src" || target.startsWith("packages/sdk/src/") ||
          target === "packages/sdk/dist" || target.startsWith("packages/sdk/dist/")) consumerViolation = true;
      }
    }
  }
  /** @type {ArchitectureFinding[]} */
  const findings = [];
  const add = /** @param {ArchitectureRuleId} ruleId @param {ArchitectureFindingCode} code */ (ruleId, code) => {
    findings.push({ ruleId, relativeRef: source.relativeRef, contentDigest: source.contentDigest, code });
  };
  if (domainViolation) add("DOMAIN_DEPENDENCY_DIRECTION", "ARCHITECTURE_LAYER_VIOLATION");
  if (applicationViolation) add("APPLICATION_DEPENDENCY_DIRECTION", "ARCHITECTURE_LAYER_VIOLATION");
  if (publicViolation) add("PUBLIC_FACADE_DEPENDENCY_DIRECTION", "ARCHITECTURE_LAYER_VIOLATION");
  if (consumerViolation) add("CONSUMER_PUBLIC_IMPORT_BOUNDARY", "DEEP_IMPORT_FORBIDDEN");
  if (adeptifyViolation) add("ADEPTIFY_RUNTIME_DEPENDENCY", "FORBIDDEN_DEPENDENCY");
  return findings;
}

/** @param {Uint8Array} bytes @param {string} relativeRef @returns {ArchitectureFinding | undefined} */
function evaluatePackageManifest(bytes, relativeRef) {
  const manifest = parseJsonObject(bytes, relativeRef, "ARCHITECTURE_PARSE_FAILED", "source");
  let forbidden = false;
  for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
    if (!Object.hasOwn(manifest, field)) continue;
    const map = inspectPlainObject(manifest[field]);
    if (map === undefined || Object.values(map).some((value) => typeof value !== "string")) {
      fail("ARCHITECTURE_PARSE_FAILED", "source");
    }
    if (Object.keys(map).some(isAdeptify)) forbidden = true;
  }
  return forbidden ? {
    ruleId: "ADEPTIFY_RUNTIME_DEPENDENCY",
    relativeRef,
    contentDigest: sha256(bytes),
    code: "FORBIDDEN_DEPENDENCY",
  } : undefined;
}

/** @param {readonly ArchitectureFinding[]} findings @returns {ArchitectureFinding[]} */
function canonicalFindings(findings) {
  const unique = new Map(findings.map((finding) => [
    `${finding.ruleId}\0${finding.relativeRef}\0${finding.contentDigest}\0${finding.code}`,
    { ...finding },
  ]));
  return [...unique.values()].sort((left, right) => {
    for (const [leftValue, rightValue] of /** @type {readonly (readonly [string, string])[]} */ ([
      [left.ruleId, right.ruleId],
      [left.relativeRef, right.relativeRef],
      [left.contentDigest, right.contentDigest],
      [left.code, right.code],
    ])) {
      const compared = compareCodeUnits(leftValue, rightValue);
      if (compared !== 0) return compared;
    }
    return 0;
  });
}

/** @param {Map<string, Uint8Array>} files @returns {DigestRow[]} */
function digestRows(files) {
  return [...files].map(([relativeRef, bytes]) => ({
    relativeRef,
    byteLength: bytes.byteLength,
    contentDigest: sha256(bytes),
  })).sort((left, right) => compareCodeUnits(left.relativeRef, right.relativeRef));
}

/** @param {Uint8Array} bytes @param {ArchitectureCauseRef} causeRef @returns {Promise<Uint8Array>} */
async function readAcceptedTruth(bytes, causeRef) {
  if (bytes.byteLength > LIMITS.maxFileBytes) fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", causeRef);
  return new Uint8Array(bytes);
}

/** @param {string} path @param {ArchitectureCauseRef} causeRef @returns {Promise<Uint8Array>} */
async function readFixedTruthFile(path, causeRef) {
  let before;
  try {
    before = await fs.lstat(path, { bigint: true });
  } catch {
    fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", causeRef);
  }
  if (!before.isFile() || before.isSymbolicLink() || before.size > BigInt(LIMITS.maxFileBytes)) {
    fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", causeRef);
  }
  let bytes;
  try {
    bytes = new Uint8Array(await fs.readFile(path));
  } catch {
    fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", causeRef);
  }
  let after;
  try {
    after = await fs.lstat(path, { bigint: true });
  } catch {
    fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", causeRef);
  }
  if (!after.isFile() || before.dev !== after.dev || before.ino !== after.ino || before.mode !== after.mode ||
    before.size !== after.size || BigInt(bytes.byteLength) !== before.size) {
    fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", causeRef);
  }
  return readAcceptedTruth(bytes, causeRef);
}

/** @returns {Promise<ReturnType<typeof createEntrypointPlan>>} */
async function repositoryPlan() {
  if (ts.version !== "5.9.3") fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", "entrypoint-plan");
  const [manifest, packageManifest, packageInfo, functionP0, modelP0, sessionP0] = await Promise.all([
    readFixedTruthFile(join(PRODUCTION_ROOT, FIXED_INPUT_PATHS.exportManifest), "export-manifest"),
    readFixedTruthFile(join(PRODUCTION_ROOT, FIXED_INPUT_PATHS.packageManifest), "package-manifest"),
    readFixedTruthFile(join(PRODUCTION_ROOT, FIXED_INPUT_PATHS.packageInfo), "package-info"),
    readFixedTruthFile(join(PRODUCTION_ROOT, FUNCTION_P0_PATH), "entrypoint-plan"),
    readFixedTruthFile(join(PRODUCTION_ROOT, MODEL_P0_PATH), "entrypoint-plan"),
    readFixedTruthFile(join(PRODUCTION_ROOT, SESSION_P0_PATH), "entrypoint-plan"),
  ]);
  return acceptedPlan(manifest, packageManifest, packageInfo, functionP0, modelP0, sessionP0);
}

/**
 * @param {unknown} specifier
 * @param {unknown} environment
 * @returns {Promise<Readonly<PackageExportResolution>>}
 */
export async function resolveExport(specifier, environment) {
  if (typeof specifier !== "string" || specifier.length === 0 || specifier.includes("\0") || specifier.includes("\\")) {
    fail("PACKAGE_EXPORT_UNKNOWN", "package-manifest");
  }
  const plan = await repositoryPlan();
  const entry = plan.entries.find((candidate) => candidate.specifier === specifier);
  if (entry === undefined) {
    if (specifier.startsWith("@prologue/sdk/")) fail("DEEP_IMPORT_FORBIDDEN", "package-manifest");
    fail("PACKAGE_EXPORT_UNKNOWN", "package-manifest");
  }
  if (typeof environment !== "string" || !ENVIRONMENTS.has(environment) || !entry.environments.includes(/** @type {ArchitectureEnvironment} */ (environment))) {
    fail("PACKAGE_TARGET_UNSUPPORTED", "package-manifest");
  }
  return deepFreeze({
    specifier: entry.specifier,
    importPath: entry.importPath,
    typesPath: entry.typesPath,
    environments: [...entry.environments],
  });
}

/** @param {ArchitectureScanInput} input @returns {Promise<Readonly<ArchitectureReport>>} */
async function checkArchitectureUnchecked(input) {
  if (ts.version !== "5.9.3") fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", "entrypoint-plan");
  checkAbort(input.abort);
  let root;
  if (input.mode === "production") {
    let configuredReal;
    let cwdReal;
    try {
      configuredReal = await fs.realpath(PRODUCTION_ROOT);
      cwdReal = await fs.realpath(process.cwd());
    } catch {
      fail("ARCHITECTURE_PATH_INVALID", "cwd");
    }
    if (configuredReal !== PRODUCTION_ROOT || cwdReal !== PRODUCTION_ROOT) fail("ARCHITECTURE_PATH_INVALID", "cwd");
    root = PRODUCTION_ROOT;
  } else {
    root = input.root;
  }
  const snapshot = await createSnapshot(root, input.abort, input.mode === "fixture");

  const fixtureBytes = await exactFile(snapshot, join(root, FIXTURE_REF), "ARCHITECTURE_FIXTURE_INVALID", "fixture");
  const fixture = validateFixture(fixtureBytes);
  checkAbort(input.abort);

  const exportManifestBytes = await exactFile(
    snapshot,
    join(root, FIXED_INPUT_PATHS.exportManifest),
    "ARCHITECTURE_PACKAGE_TRUTH_INVALID",
    "export-manifest",
  );
  parseJsonObject(exportManifestBytes, FIXED_INPUT_PATHS.exportManifest, "ARCHITECTURE_PACKAGE_TRUTH_INVALID", "export-manifest");
  const packageManifestBytes = await exactFile(
    snapshot,
    join(root, FIXED_INPUT_PATHS.packageManifest),
    "ARCHITECTURE_PACKAGE_TRUTH_INVALID",
    "package-manifest",
  );
  parseJsonObject(packageManifestBytes, FIXED_INPUT_PATHS.packageManifest, "ARCHITECTURE_PACKAGE_TRUTH_INVALID", "package-manifest");
  const packageInfoBytes = await exactFile(
    snapshot,
    join(root, FIXED_INPUT_PATHS.packageInfo),
    "ARCHITECTURE_PACKAGE_TRUTH_INVALID",
    "package-info",
  );
  const packageInfoText = decodeExactText(packageInfoBytes, LIMITS.maxFileBytes, "ARCHITECTURE_PACKAGE_TRUTH_INVALID", "package-info");
  const packageInfoSource = ts.createSourceFile(FIXED_INPUT_PATHS.packageInfo, packageInfoText, ts.ScriptTarget.ES2024, true, ts.ScriptKind.TS);
  const packageInfoDiagnostics = /** @type {{ readonly parseDiagnostics: readonly import("typescript").Diagnostic[] }} */ (/** @type {unknown} */ (packageInfoSource)).parseDiagnostics;
  if (packageInfoDiagnostics.length !== 0) fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", "package-info");
  const functionP0Bytes = await exactFile(
    snapshot,
    join(root, FUNCTION_P0_PATH),
    "ARCHITECTURE_PACKAGE_TRUTH_INVALID",
    "entrypoint-plan",
  );
  const functionP0Text = decodeExactText(functionP0Bytes, LIMITS.maxFileBytes, "ARCHITECTURE_PACKAGE_TRUTH_INVALID", "entrypoint-plan");
  const functionP0Source = ts.createSourceFile(FUNCTION_P0_PATH, functionP0Text, ts.ScriptTarget.ES2024, true, ts.ScriptKind.TS);
  const functionP0Diagnostics = /** @type {{ readonly parseDiagnostics: readonly import("typescript").Diagnostic[] }} */ (/** @type {unknown} */ (functionP0Source)).parseDiagnostics;
  if (functionP0Diagnostics.length !== 0) fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", "entrypoint-plan");
  const modelP0Bytes = await exactFile(
    snapshot,
    join(root, MODEL_P0_PATH),
    "ARCHITECTURE_PACKAGE_TRUTH_INVALID",
    "entrypoint-plan",
  );
  const modelP0Text = decodeExactText(modelP0Bytes, LIMITS.maxFileBytes, "ARCHITECTURE_PACKAGE_TRUTH_INVALID", "entrypoint-plan");
  const modelP0Source = ts.createSourceFile(MODEL_P0_PATH, modelP0Text, ts.ScriptTarget.ES2024, true, ts.ScriptKind.TS);
  const modelP0Diagnostics = /** @type {{ readonly parseDiagnostics: readonly import("typescript").Diagnostic[] }} */ (/** @type {unknown} */ (modelP0Source)).parseDiagnostics;
  if (modelP0Diagnostics.length !== 0) fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", "entrypoint-plan");
  const sessionP0Bytes = await exactFile(
    snapshot,
    join(root, SESSION_P0_PATH),
    "ARCHITECTURE_PACKAGE_TRUTH_INVALID",
    "entrypoint-plan",
  );
  const sessionP0Text = decodeExactText(sessionP0Bytes, LIMITS.maxFileBytes, "ARCHITECTURE_PACKAGE_TRUTH_INVALID", "entrypoint-plan");
  const sessionP0Source = ts.createSourceFile(SESSION_P0_PATH, sessionP0Text, ts.ScriptTarget.ES2024, true, ts.ScriptKind.TS);
  const sessionP0Diagnostics = /** @type {{ readonly parseDiagnostics: readonly import("typescript").Diagnostic[] }} */ (/** @type {unknown} */ (sessionP0Source)).parseDiagnostics;
  if (sessionP0Diagnostics.length !== 0) fail("ARCHITECTURE_PACKAGE_TRUTH_INVALID", "entrypoint-plan");
  const plan = acceptedPlan(exportManifestBytes, packageManifestBytes, packageInfoBytes, functionP0Bytes, modelP0Bytes, sessionP0Bytes);
  const allowedPublicSpecifiers = /** @type {unknown[]} */ (fixture.allowedPublicSpecifiers);
  if (allowedPublicSpecifiers.length !== plan.entries.length ||
    allowedPublicSpecifiers.some((specifier, index) => specifier !== plan.entries[index]?.specifier)) {
    fail("ARCHITECTURE_FIXTURE_INVALID", "fixture");
  }
  const publicSpecifiers = new Set(plan.entries.map((entry) => entry.specifier));

  /** @type {Map<string, Uint8Array>} */
  const sources = new Map();
  /** @type {Map<string, Uint8Array>} */
  const packageManifests = new Map();
  const rootPackagePath = join(root, "package.json");
  packageManifests.set("package.json", await exactFile(snapshot, rootPackagePath, "ARCHITECTURE_SOURCE_UNREADABLE", "source"));
  const counters = { sourceBytes: 0 };
  for (const sourceRoot of SOURCE_ROOTS) {
    const present = await rootPresence(snapshot, sourceRoot.path, sourceRoot.required);
    if (present) {
      await collectDirectory(
        snapshot,
        join(root, sourceRoot.path),
        sourceRoot.path !== "scripts",
        sources,
        packageManifests,
        counters,
      );
    }
  }
  if (packageManifests.size > LIMITS.maxPackageManifests) fail("ARCHITECTURE_SOURCE_UNREADABLE", "source");

  /** @type {ArchitectureFinding[]} */
  const findings = [];
  for (const [relativeRef, bytes] of [...sources].sort(([left], [right]) => compareCodeUnits(left, right))) {
    checkAbort(input.abort);
    const parsed = parseSource(bytes, relativeRef, input.abort);
    findings.push(...evaluateSource(parsed, publicSpecifiers));
  }
  for (const [relativeRef, bytes] of [...packageManifests].sort(([left], [right]) => compareCodeUnits(left, right))) {
    checkAbort(input.abort);
    const finding = evaluatePackageManifest(bytes, relativeRef);
    if (finding !== undefined) findings.push(finding);
  }
  await verifySnapshot(snapshot);
  checkAbort(input.abort);

  const sourceRows = digestRows(sources);
  const packageRows = digestRows(packageManifests);
  const allFindings = canonicalFindings(findings);
  const retainedFindings = allFindings.slice(0, 200);
  const buildReportWithoutDigest = () => ({
    schemaVersion: /** @type {const} */ (1),
    verdict: /** @type {"passed" | "failed"} */ (allFindings.length === 0 ? "passed" : "failed"),
    fixtureDigest: sha256(fixtureBytes),
    ruleSetDigest: taggedDigest("prologue-architecture-rule-set-v2", fixture),
    exportManifestDigest: plan.exportManifestDigest,
    generationIdentityDigest: plan.generationIdentityDigest,
    entrypointPlanDigest: plan.planDigest,
    packageManifestSetDigest: taggedDigest("prologue-architecture-package-set-v1", packageRows),
    sourceSetDigest: taggedDigest("prologue-architecture-source-set-v1", sourceRows),
    scannedSourceFileCount: sourceRows.length,
    scannedPackageManifestCount: packageRows.length,
    totalFindingCount: allFindings.length,
    truncated: allFindings.length > 200,
    findings: retainedFindings.map((finding) => ({ ...finding })),
  });
  let first;
  let second;
  try {
    first = buildReportWithoutDigest();
    second = buildReportWithoutDigest();
    if (canonicalJson(first) !== canonicalJson(second)) fail("ARCHITECTURE_REPORT_INVALID", "report");
  } catch (error) {
    if (error instanceof ArchitectureScannerError) throw error;
    fail("ARCHITECTURE_REPORT_INVALID", "report");
  }
  checkAbort(input.abort);
  return deepFreeze({
    ...first,
    reportDigest: taggedDigest("prologue-architecture-report-v1", first),
  });
}

/** @param {unknown} input @returns {Promise<Readonly<ArchitectureReport>>} */
export async function checkArchitecture(input) {
  const validated = validateScanInput(input);
  try {
    return await checkArchitectureUnchecked(validated);
  } catch (error) {
    if (error instanceof ArchitectureScannerError) throw error;
    fail("ARCHITECTURE_SOURCE_UNREADABLE", "source");
  }
}

/** @param {readonly string[]} argv @returns {Readonly<{ json: boolean }>} */
function parseCliArguments(argv) {
  if (argv.length === 1 && argv[0] === "--verify-only") return { json: false };
  if (argv.length === 2 && argv[0] === "--verify-only" && argv[1] === "--json") return { json: true };
  fail("ARCHITECTURE_INPUT_INVALID", "argv");
}

/** @returns {Promise<void>} */
async function runCli() {
  const options = parseCliArguments(process.argv.slice(2));
  const report = await checkArchitecture({ mode: "production" });
  if (report.verdict === "passed") {
    process.stdout.write(options.json ? `${canonicalJson(report)}\n` : "ARCHITECTURE_VALID\n");
    return;
  }
  if (options.json) process.stdout.write(`${canonicalJson(report)}\n`);
  else process.stderr.write("ARCHITECTURE_VIOLATION\n");
  process.exitCode = 1;
}

if (
  process.argv[1] !== undefined &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  void runCli().catch((error) => {
    const code = error instanceof ArchitectureScannerError ? error.code : "ARCHITECTURE_INPUT_INVALID";
    process.stderr.write(`${code}\n`);
    process.exitCode = 1;
  });
}
