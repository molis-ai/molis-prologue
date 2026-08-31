#!/usr/bin/env node

import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  parse as parsePath,
  relative,
  resolve,
  sep,
} from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** @typedef {"node" | "browser" | "tauri"} EntrypointEnvironment */
/** @typedef {"implemented" | "unavailable"} EntrypointState */
/** @typedef {"ENTRYPOINT_SOURCE_UNAVAILABLE" | null} EntrypointReasonCode */
/** @typedef {"root-package-info-reexport-v1" | "model-p0-types-reexport-v1" | "function-p0-types-reexport-v1" | "session-p0-types-reexport-v1" | "app-data-p0-types-reexport-v1" | "agent-p0-types-reexport-v1" | "tool-p0-types-reexport-v1" | "permissions-p0-types-reexport-v1" | "testing-p0-types-reexport-v1" | "host-tauri-p0-types-reexport-v1" | "host-tauri-value-reexport-v1" | "unavailable-empty-module-v1"} GeneratedBodyKind */
/**
 * @typedef {
 *   | "ENTRYPOINT_INPUT_INVALID"
 *   | "ENTRYPOINT_MANIFEST_INVALID"
 *   | "ENTRYPOINT_PACKAGE_METADATA_INVALID"
 *   | "ENTRYPOINT_SOURCE_BINDING_INVALID"
 *   | "ENTRYPOINT_EMPTY_IMPLEMENTATION"
 *   | "ENTRYPOINT_PLAN_INVALID"
 *   | "ENTRYPOINT_SCRATCH_INVALID"
 *   | "ENTRYPOINT_EMIT_CONFLICT"
 *   | "ENTRYPOINT_EMIT_CANCELLED"
 *   | "ENTRYPOINT_EMIT_TIMEOUT"
 *   | "ENTRYPOINT_EMIT_FAILED"
 *   | "ENTRYPOINT_CLEANUP_FAILED"
 * } EntrypointGenerationErrorCode
 */
/**
 * @typedef {
 *   | "argv" | "cwd" | "export-manifest" | "package-manifest"
 *   | "package-info" | "source-binding" | "plan" | "scratch"
 *   | "entrypoint-stage" | "entrypoint-target" | "cleanup"
 * } EntrypointCauseRef
 */
/**
 * @typedef {{
 *   readonly specifier: string;
 *   readonly importPath: string;
 *   readonly typesPath: string;
 *   readonly environments: readonly EntrypointEnvironment[];
 * }} ManifestEntry
 */
/**
 * @typedef {{
 *   readonly ownerItem: string;
 *   readonly path: string;
 *   readonly digest: string;
 * }} SourceRef
 */
/**
 * @typedef {{
 *   readonly specifier: string;
 *   readonly exportKey: string;
 *   readonly importPath: string;
 *   readonly typesPath: string;
 *   readonly environments: readonly EntrypointEnvironment[];
 *   readonly state: EntrypointState;
 *   readonly reasonCode: EntrypointReasonCode;
 *   readonly sourceRefs: readonly SourceRef[];
 *   readonly generatedSourcePath: string;
 *   readonly generatedBodyKind: GeneratedBodyKind;
 * }} IdentityEntry
 */
/**
 * @typedef {{
 *   readonly specifier: string;
 *   readonly exportKey: string;
 *   readonly importPath: string;
 *   readonly typesPath: string;
 *   readonly environments: readonly EntrypointEnvironment[];
 *   readonly state: EntrypointState;
 *   readonly reasonCode: EntrypointReasonCode;
 *   readonly sourceRefs: readonly SourceRef[];
 *   readonly generatedSourcePath: string;
 *   readonly generatedSourceDigest: string;
 * }} EntrypointPlanEntry
 */
/**
 * @typedef {{
 *   readonly schemaVersion: 1;
 *   readonly packageName: "@prologue/sdk";
 *   readonly packageVersion: "1.0.0-rc.3";
 *   readonly exportManifestDigest: string;
 *   readonly packageManifestDigest: string;
 *   readonly sourceBindingSetDigest: string;
 *   readonly generationIdentityDigest: string;
 *   readonly entries: readonly EntrypointPlanEntry[];
 *   readonly planDigest: string;
 * }} EntrypointPlan
 */
/**
 * @typedef {{
 *   readonly schemaVersion: 1;
 *   readonly status: "passed";
 *   readonly outcome: "emitted" | "no_op";
 *   readonly generationIdentityDigest: string;
 *   readonly planDigest: string;
 *   readonly entrypointRoot: "entrypoints";
 *   readonly files: readonly Readonly<{ readonly path: string; readonly digest: string }>[];
 *   readonly fileSetDigest: string;
 *   readonly receiptDigest: string;
 * }} EntrypointEmissionReceipt
 */
/**
 * @typedef {{
 *   readonly exportManifestBytes: Uint8Array;
 *   readonly packageManifestBytes: Uint8Array;
 *   readonly sourceBindings: readonly Readonly<{
 *     readonly specifier: string;
 *     readonly ownerItem: string;
 *     readonly path: string;
 *     readonly sourceBytes: Uint8Array;
 *   }>[];
 * }} EntrypointPlanInput
 */
/**
 * @typedef {{
 *   readonly plan: EntrypointPlan;
 *   readonly repositoryRoot: string;
 *   readonly scratchRoot: string;
 *   readonly abort?: Readonly<{
 *     readonly signal: AbortSignal;
 *     readonly code: "ENTRYPOINT_EMIT_CANCELLED" | "ENTRYPOINT_EMIT_TIMEOUT";
 *   }>;
 * }} EntrypointEmitInput
 */

const PACKAGE_NAME = "@prologue/sdk";
const MODEL_SPECIFIER = "@prologue/sdk/model";
const MODEL_P0_PATH = "packages/sdk/src/model-p0.ts";
const FUNCTION_SPECIFIER = "@prologue/sdk/function";
const FUNCTION_P0_PATH = "packages/sdk/src/function-p0.ts";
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
const MAX_INPUT_BYTES = 1_048_576;
const EXPECTED_MANIFEST_DIGEST =
  "sha256:2b898d6c7ecb4ce94f5415dec7a55c1fa91f2b4e21d08bd0e7891edb6653298b";
const EXPECTED_PACKAGE_INFO = "export const PACKAGE_NAME = \"@prologue/sdk\";\nexport const SDK_VERSION = \"1.0.0-rc.3\";\n\nexport type AssembledModuleIdV1 =\n  | \"agent\"\n  | \"app-data\"\n  | \"artifact\"\n  | \"character\"\n  | \"function\"\n  | \"hooks\"\n  | \"mcp\"\n  | \"memory\"\n  | \"model\"\n  | \"permissions\"\n  | \"plugin\"\n  | \"session\"\n  | \"skill\"\n  | \"tool\"\n  | \"ui-control\";\n\nexport type AssembledModuleInspectReceiptV1 = Readonly<{\n  readonly schemaVersion: 1;\n  readonly module: AssembledModuleIdV1;\n  readonly status: \"unavailable\";\n  readonly code: \"CAPABILITY_UNAVAILABLE\";\n}>;\n\nexport type AssembledModuleInspectResultV1 =\n  | Readonly<{\n      readonly status: \"ok\";\n      readonly value: AssembledModuleInspectReceiptV1;\n    }>\n  | Readonly<{\n      readonly status: \"error\";\n      readonly code: \"CAPABILITY_MODULE_UNKNOWN\";\n    }>;\n\nexport type M2CreateRuntimeInputV1 = Readonly<{\n  readonly app: unknown;\n  readonly host: unknown;\n  readonly startup: unknown;\n  readonly composition?: unknown;\n}>;\n\nexport type M2RuntimeV1 = Readonly<{\n  readonly identity: unknown;\n  readonly state: unknown;\n  readonly hostCapabilities: unknown;\n  readonly capabilityTruth: unknown;\n  readonly model?: unknown;\n  readonly session?: unknown;\n  readonly functions?: unknown;\n  readonly appData?: unknown;\n  readonly agent?: unknown;\n  readonly tool?: unknown;\n  readonly policy?: unknown;\n  readonly checkpoint?: unknown;\n  readonly effect?: unknown;\n  readonly root?: unknown;\n  readonly skill?: unknown;\n  projectModule(input: unknown): unknown;\n  shutdown(input: unknown): Promise<unknown>;\n}>;\n\nconst MODULES = Object.freeze([\n  \"agent\",\n  \"app-data\",\n  \"artifact\",\n  \"character\",\n  \"function\",\n  \"hooks\",\n  \"mcp\",\n  \"memory\",\n  \"model\",\n  \"permissions\",\n  \"plugin\",\n  \"session\",\n  \"skill\",\n  \"tool\",\n  \"ui-control\",\n] as const satisfies readonly AssembledModuleIdV1[]);\nconst INPUT_KEYS = [\"schemaVersion\", \"module\"] as const;\n\nfunction inspectInvalid(): AssembledModuleInspectResultV1 {\n  return Object.freeze({\n    status: \"error\" as const,\n    code: \"CAPABILITY_MODULE_UNKNOWN\" as const,\n  });\n}\n\nfunction isDataDescriptor(descriptor: PropertyDescriptor): boolean {\n  return (\n    Object.prototype.hasOwnProperty.call(descriptor, \"value\") &&\n    typeof descriptor.get !== \"function\" &&\n    typeof descriptor.set !== \"function\"\n  );\n}\n\nfunction readClosedOwn(\n  input: unknown,\n  allow: readonly string[],\n): ReadonlyMap<string, unknown> | undefined {\n  if (typeof input !== \"object\" || input === null || Array.isArray(input)) return undefined;\n  try {\n    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;\n    const allowSet = new Set<string>(allow);\n    const values = new Map<string, unknown>();\n    for (const key of Reflect.ownKeys(input)) {\n      if (typeof key !== \"string\" || !allowSet.has(key)) return undefined;\n      const descriptor = Object.getOwnPropertyDescriptor(input, key);\n      if (\n        descriptor === undefined ||\n        !isDataDescriptor(descriptor) ||\n        descriptor.enumerable !== true\n      ) {\n        return undefined;\n      }\n      values.set(key, descriptor.value);\n    }\n    if (values.size !== allow.length) return undefined;\n    return values;\n  } catch {\n    return undefined;\n  }\n}\n\nexport function inspectAssembledModuleV1(input: unknown): AssembledModuleInspectResultV1 {\n  const values = readClosedOwn(input, INPUT_KEYS);\n  if (values === undefined) return inspectInvalid();\n  const schemaVersion = values.get(\"schemaVersion\");\n  const module = values.get(\"module\");\n  if (schemaVersion !== 1 || Object.is(schemaVersion, -0)) return inspectInvalid();\n  if (typeof module !== \"string\") return inspectInvalid();\n  if (!(MODULES as readonly string[]).includes(module)) return inspectInvalid();\n  return Object.freeze({\n    status: \"ok\" as const,\n    value: Object.freeze({\n      schemaVersion: 1 as const,\n      module: module as AssembledModuleIdV1,\n      status: \"unavailable\" as const,\n      code: \"CAPABILITY_UNAVAILABLE\" as const,\n    }),\n  });\n}\n\nexport async function createRuntime(input: unknown): Promise<M2RuntimeV1> {\n  const loaded = await import(\n    // @ts-expect-error public p0 graph does not include composition sources\n    \"./composition/m2-runtime.js\"\n  ) as {\n    createRuntime: (value: unknown) => Promise<M2RuntimeV1>;\n  };\n  return loaded.createRuntime(input);\n}\n";
const EXPECTED_MODEL_P0 = "export interface CredentialP0ApiV1 {\n  create(input: unknown): Promise<unknown>;\n  replace(input: unknown): Promise<unknown>;\n  inspect(ref: unknown): Promise<unknown>;\n  delete(input: unknown): Promise<unknown>;\n}\n\nexport interface ModelCatalogP0ApiV1 {\n  create(input: unknown): Promise<unknown>;\n  update(input: unknown): Promise<unknown>;\n  delete(input: unknown): Promise<unknown>;\n  get(ref: unknown): Promise<unknown>;\n  list(input: unknown): unknown;\n  getPurposeBinding(purpose: unknown): Promise<unknown>;\n  bindPurpose(input: unknown): Promise<unknown>;\n  clearPurposeBinding(input: unknown): Promise<unknown>;\n}\n\nexport interface ModelCallP0ApiV1 {\n  start(input: unknown): Promise<unknown>;\n}\n\nexport interface ModelResolutionP0ApiV1 {\n  resolve(input: unknown): Promise<unknown>;\n}\n\nexport interface ModelRuntimeP0PartialV1 {\n  readonly credentials: CredentialP0ApiV1;\n  readonly models: ModelCatalogP0ApiV1;\n  readonly modelCalls: ModelCallP0ApiV1;\n}\n";
const EXPECTED_FUNCTION_P0 = "export interface ProductFunctionPrepareP0ApiV1 {\n  prepare(input: unknown): Promise<unknown>;\n}\n\nexport interface ProductFunctionRunP0ApiV1 {\n  run(input: unknown): Promise<unknown>;\n}\n\nexport interface ProductFunctionP0PartialV1 {\n  readonly prepare: ProductFunctionPrepareP0ApiV1;\n  readonly run: ProductFunctionRunP0ApiV1;\n}\n";
const EXPECTED_SESSION_P0 = "export interface EventP0ApiV1 {\n  subscribe(input: unknown): unknown;\n}\n\nexport interface OperationP0ApiV1 {\n  prepare(input: unknown): Promise<unknown>;\n  get(ref: unknown): Promise<unknown>;\n  cancel(input: unknown): Promise<unknown>;\n}\n\nexport interface RecoveryStatusP0ApiV1 {\n  inspect(input: unknown): Promise<unknown>;\n}\n\nexport interface ResultResourceP0ApiV1 {\n  create(input: unknown): Promise<unknown>;\n  get(ref: unknown): Promise<unknown>;\n  read(input: unknown): unknown;\n}\n\nexport interface SessionDirectoryP0ApiV1 {\n  getDirectoryEntry(input: unknown): Promise<unknown>;\n}\n\nexport interface SessionP0ApiV1 {\n  create(input: unknown): Promise<unknown>;\n  get(ref: unknown): Promise<unknown>;\n  setArchiveState(input: unknown): Promise<unknown>;\n}\n\nexport interface SessionP0PartialV1 {\n  readonly sessions: SessionP0ApiV1;\n  readonly operations: OperationP0ApiV1;\n  readonly resultResources: ResultResourceP0ApiV1;\n}\n\nexport interface SessionRecoverP0PartialV1 {\n  readonly sessions: SessionP0ApiV1;\n  readonly operations: OperationP0ApiV1;\n  readonly recovery: RecoveryStatusP0ApiV1;\n}\n";
const EXPECTED_APP_DATA_P0 = "export interface AppDataCollectionP0ApiV1 {\n  attachCollection(input: unknown): Promise<unknown>;\n}\n\nexport interface AppDataRecordP0ApiV1 {\n  create(input: unknown): Promise<unknown>;\n  get(ref: unknown): Promise<unknown>;\n  replace(input: unknown): Promise<unknown>;\n  delete(input: unknown): Promise<unknown>;\n  query(input: unknown): Promise<unknown>;\n}\n\nexport interface AppDataRecoveryP0ApiV1 {\n  inspectRecovery(input: unknown): Promise<unknown>;\n  terminalizeRecovery(input: unknown): Promise<unknown>;\n  pruneRecovery(input: unknown): Promise<unknown>;\n}\n\nexport interface AppDataP0PartialV1 {\n  readonly collections: AppDataCollectionP0ApiV1;\n  readonly records: AppDataRecordP0ApiV1;\n  readonly recovery: AppDataRecoveryP0ApiV1;\n}\n";
const EXPECTED_AGENT_P0 = "export type M3AgentLoopHandleP0V1 = Readonly<{\n  schemaVersion: 1;\n  kind: \"m3-agent-loop\";\n  runRef: unknown;\n  sessionRef: unknown;\n  operationRef: unknown;\n  state: \"prepared\";\n  toolCallRef: unknown;\n  handleDigest: `sha256:${string}`;\n}>;\n\nexport type M3AgentStartInputP0V1 =\n  | Readonly<{\n    schemaVersion: 1;\n    bootstrap: unknown;\n    toolCallHandle: unknown;\n  }>\n  | Readonly<{\n    schemaVersion: 1;\n    bootstrap: unknown;\n    toolCallHandle: unknown;\n    candidateRef: unknown;\n  }>;\n\nexport type M3AgentStartResultP0V1 =\n  | Readonly<{ status: \"ok\"; handle: M3AgentLoopHandleP0V1 }>\n  | Readonly<{ status: \"error\"; code: string }>;\n\nexport type M3AgentPrepareInputP0V1 = Readonly<{\n  schemaVersion: 1;\n  startInput: unknown;\n  signal?: unknown;\n}>;\n\nexport type M3AgentPrepareResultP0V1 =\n  | Readonly<{ status: \"prepared\"; bootstrap: unknown }>\n  | Readonly<{ status: \"rejected\"; error: unknown }>;\n\nexport type M3AgentTurnHandleP0V1 = Readonly<{\n  schemaVersion: 1;\n  kind: \"m3-agent-turn\";\n  runRef: unknown;\n  sessionRef: unknown;\n  operationRef: unknown;\n  state: \"running\";\n  activeTurnRef: unknown;\n  handleDigest: `sha256:${string}`;\n}>;\n\nexport type M3AgentActivateInputP0V1 = Readonly<{\n  schemaVersion: 1;\n  handle: unknown;\n  idempotencyKey: unknown;\n}>;\n\nexport type M3AgentActivateResultP0V1 =\n  | Readonly<{ status: \"ok\"; handle: M3AgentTurnHandleP0V1 }>\n  | Readonly<{ status: \"error\"; code: string }>;\n\nexport type M3AgentSettleHandleP0V1 = Readonly<{\n  schemaVersion: 1;\n  kind: \"m3-agent-turn\";\n  runRef: unknown;\n  sessionRef: unknown;\n  operationRef: unknown;\n  state: \"settled\";\n  settledTurnRef: unknown;\n  outcome: unknown;\n  handleDigest: `sha256:${string}`;\n}>;\n\nexport type M3AgentSettleInputP0V1 = Readonly<{\n  schemaVersion: 1;\n  handle: unknown;\n  idempotencyKey: unknown;\n  outcome: unknown;\n}>;\n\nexport type M3AgentSettleResultP0V1 =\n  | Readonly<{ status: \"ok\"; handle: M3AgentSettleHandleP0V1 }>\n  | Readonly<{ status: \"error\"; code: string }>;\n\nexport type M3AgentContinueHandleP0V1 = Readonly<{\n  schemaVersion: 1;\n  kind: \"m3-agent-turn\";\n  runRef: unknown;\n  sessionRef: unknown;\n  operationRef: unknown;\n  state: \"prepared\";\n  turnRef: unknown;\n  handleDigest: `sha256:${string}`;\n}>;\n\nexport type M3AgentContinueInputP0V1 = Readonly<{\n  schemaVersion: 1;\n  handle: unknown;\n  turnIdempotencyKey: unknown;\n  continuation: unknown;\n  ceiling: unknown;\n  remainingBudget: unknown;\n}>;\n\nexport type M3AgentContinueResultP0V1 =\n  | Readonly<{ status: \"ok\"; handle: M3AgentContinueHandleP0V1 }>\n  | Readonly<{ status: \"error\"; code: string }>;\n\nexport type M3AgentControlReceiptP0V1 = Readonly<{\n  previousState: unknown;\n  state: unknown;\n  runRevision: unknown;\n}>;\n\nexport type M3AgentControlInputP0V1 = Readonly<{\n  schemaVersion: 1;\n  handle: unknown;\n  idempotencyKey: unknown;\n  kind: unknown;\n}>;\n\nexport type M3AgentControlResultP0V1 =\n  | Readonly<{ status: \"ok\"; receipt: M3AgentControlReceiptP0V1 }>\n  | Readonly<{ status: \"error\"; code: string }>;\n\nexport type M3AgentRuntimeP0V1 = Readonly<{\n  activate(input: unknown): Promise<M3AgentActivateResultP0V1>;\n  continue(input: unknown): Promise<M3AgentContinueResultP0V1>;\n  control(input: unknown): Promise<M3AgentControlResultP0V1>;\n  prepare(input: unknown): Promise<M3AgentPrepareResultP0V1>;\n  settle(input: unknown): Promise<M3AgentSettleResultP0V1>;\n  start(input: unknown): Promise<M3AgentStartResultP0V1>;\n}>;\n";
const EXPECTED_TOOL_P0 = "export type M3ToolCallHandleP0V1 = Readonly<{\n  schemaVersion: 1;\n  kind: \"m3-tool-call\";\n  callRef: unknown;\n  effectRef: unknown;\n  toolRef: unknown;\n  state: \"prepared\";\n  commandKind: \"execute-program\";\n  handleDigest: `sha256:${string}`;\n}>;\n\nexport type M3ToolPrepareResultP0V1 =\n  | Readonly<{ status: \"ok\"; handle: M3ToolCallHandleP0V1 }>\n  | Readonly<{ status: \"error\"; code: \"TOOL_INPUT_INVALID\" }>;\n\nexport type M3ToolRuntimeP0V1 = Readonly<{\n  prepare(input: unknown): Promise<M3ToolPrepareResultP0V1>;\n}>;\n";
const EXPECTED_PERMISSIONS_P0 = "export type M3PolicyDecisionHandleP0V1 = Readonly<{\n  schemaVersion: 1;\n  kind: \"m3-policy-decision\";\n  effectRef: unknown;\n  decision: unknown;\n  handleDigest: `sha256:${string}`;\n}>;\n\nexport type M3PolicyEvaluateResultP0V1 =\n  | Readonly<{ status: \"ok\"; handle: M3PolicyDecisionHandleP0V1 }>\n  | Readonly<{ status: \"error\"; code: \"POLICY_INPUT_INVALID\" }>;\n\nexport type M3PolicyRuntimeP0V1 = Readonly<{\n  evaluate(input: unknown): Promise<M3PolicyEvaluateResultP0V1>;\n}>;\n";
const EXPECTED_TESTING_P0 = "export interface CreateMemoryHostP0ApiV1 {\n  (options: unknown): unknown;\n}\n\nexport interface TestingP0PartialV1 {\n  readonly createMemoryHost: CreateMemoryHostP0ApiV1;\n}\n";
const EXPECTED_HOST_TAURI_VALUE = "const loaded = await import(\n  // @ts-expect-error public p0 graph does not include host adapter sources\n  \"./host/tauri/adapter.js\"\n) as {\n  createTauriHost: () => unknown;\n};\n\nexport const createTauriHost: () => unknown = loaded.createTauriHost;\n";
const HOST_TAURI_VALUE_PAYLOAD = "export { createTauriHost } from \"../host-tauri-value.js\";\n";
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
/** @type {readonly EntrypointEnvironment[]} */
const SHARED_ENVIRONMENTS = Object.freeze(["node", "browser", "tauri"]);
/** @type {readonly EntrypointEnvironment[]} */
const TAURI_ENVIRONMENTS = Object.freeze(["tauri"]);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const GENERATED_HEADER_PATTERN =
  /^\/\/ @generated by prologue-entrypoint-v1; identity=(sha256:[a-f0-9]{64})\n/;
const encoder = new TextEncoder();
const fatalDecoder = new TextDecoder("utf-8", { fatal: true });

export class EntrypointGenerationError extends Error {
  /**
   * @param {EntrypointGenerationErrorCode} code
   * @param {EntrypointCauseRef | undefined} [causeRef]
   */
  constructor(code, causeRef) {
    super(code);
    Object.defineProperty(this, "name", {
      configurable: true,
      enumerable: false,
      value: "EntrypointGenerationError",
      writable: true,
    });
    this.code = code;
    this.retryable = /** @type {const} */ (false);
    if (causeRef !== undefined) {
      Object.defineProperty(this, "causeRef", {
        configurable: true,
        enumerable: true,
        value: causeRef,
        writable: false,
      });
    }
  }

  /** @returns {EntrypointCauseRef | undefined} */
  get causeRef() {
    return undefined;
  }
}

/**
 * @param {EntrypointGenerationErrorCode} code
 * @param {EntrypointCauseRef | undefined} [causeRef]
 * @returns {never}
 */
function fail(code, causeRef) {
  throw new EntrypointGenerationError(code, causeRef);
}

/** @param {unknown} value @returns {value is EntrypointGenerationError} */
function isEntrypointGenerationError(value) {
  try {
    return value instanceof EntrypointGenerationError;
  } catch {
    return false;
  }
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isPlainObject(value) {
  try {
    return (
      typeof value === "object" &&
      value !== null &&
      !Array.isArray(value) &&
      Object.getPrototypeOf(value) === Object.prototype
    );
  } catch {
    return false;
  }
}

/**
 * Reads data descriptors without invoking caller accessors.
 * @param {unknown} value
 * @param {readonly string[]} expectedKeys
 * @param {EntrypointGenerationErrorCode} code
 * @param {EntrypointCauseRef} causeRef
 * @returns {Record<string, unknown>}
 */
function closedRecord(value, expectedKeys, code, causeRef) {
  if (!isPlainObject(value)) fail(code, causeRef);
  let ownKeys;
  try {
    ownKeys = Reflect.ownKeys(value);
  } catch {
    fail(code, causeRef);
  }
  if (
    ownKeys.length !== expectedKeys.length ||
    ownKeys.some((key) => typeof key !== "string" || !expectedKeys.includes(key))
  ) {
    fail(code, causeRef);
  }
  /** @type {Record<string, unknown>} */
  const result = {};
  for (const key of expectedKeys) {
    let descriptor;
    try {
      descriptor = Object.getOwnPropertyDescriptor(value, key);
    } catch {
      fail(code, causeRef);
    }
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      fail(code, causeRef);
    }
    result[key] = descriptor.value;
  }
  return result;
}

/**
 * @param {unknown} value
 * @param {EntrypointGenerationErrorCode} code
 * @param {EntrypointCauseRef} causeRef
 * @returns {unknown[]}
 */
function closedArray(value, code, causeRef) {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
      fail(code, causeRef);
    }
    const ownKeys = Reflect.ownKeys(value);
    const lengthDescriptor = Object.getOwnPropertyDescriptor(value, "length");
    if (
      !lengthDescriptor ||
      !("value" in lengthDescriptor) ||
      !Number.isSafeInteger(lengthDescriptor.value) ||
      lengthDescriptor.value < 0 ||
      ownKeys.length !== lengthDescriptor.value + 1 ||
      ownKeys[lengthDescriptor.value] !== "length"
    ) {
      fail(code, causeRef);
    }
    const result = [];
    for (let index = 0; index < lengthDescriptor.value; index += 1) {
      if (ownKeys[index] !== String(index)) fail(code, causeRef);
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        fail(code, causeRef);
      }
      result.push(descriptor.value);
    }
    return result;
  } catch (error) {
    if (isEntrypointGenerationError(error)) throw error;
    fail(code, causeRef);
  }
}

/**
 * @param {unknown} value
 * @param {EntrypointCauseRef} causeRef
 * @returns {Uint8Array}
 */
function copyInputBytes(value, causeRef) {
  try {
    if (!(value instanceof Uint8Array) || value.byteLength > MAX_INPUT_BYTES) {
      fail("ENTRYPOINT_INPUT_INVALID", causeRef);
    }
    return new Uint8Array(value);
  } catch (error) {
    if (isEntrypointGenerationError(error)) throw error;
    fail("ENTRYPOINT_INPUT_INVALID", causeRef);
  }
}

/**
 * @param {Uint8Array} bytes
 * @param {EntrypointGenerationErrorCode} formatCode
 * @param {EntrypointCauseRef} causeRef
 * @returns {string}
 */
function decodeInput(bytes, formatCode, causeRef) {
  let text;
  try {
    text = fatalDecoder.decode(bytes);
  } catch {
    fail("ENTRYPOINT_INPUT_INVALID", causeRef);
  }
  if (
    (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) ||
    text.startsWith("\ufeff") ||
    text.includes("\r") ||
    text.includes("\0") ||
    !text.endsWith("\n")
  ) {
    fail(formatCode, causeRef);
  }
  return text;
}

/**
 * Strict JSON parser with duplicate-key detection.
 * @param {string} text
 * @param {EntrypointGenerationErrorCode} code
 * @param {EntrypointCauseRef} causeRef
 * @returns {unknown}
 */
function parseJsonStrict(text, code, causeRef) {
  let cursor = 0;
  const failJson = () => fail(code, causeRef);
  const skipWhitespace = () => {
    while (cursor < text.length && (text[cursor] === " " || text[cursor] === "\n" || text[cursor] === "\t")) {
      cursor += 1;
    }
  };
  const parseString = () => {
    if (text[cursor] !== '"') failJson();
    cursor += 1;
    let result = "";
    while (cursor < text.length) {
      const character = text[cursor];
      cursor += 1;
      if (character === '"') return result;
      if (character === undefined || character.charCodeAt(0) < 0x20) failJson();
      if (character !== "\\") {
        result += character;
        continue;
      }
      const escape = text[cursor];
      cursor += 1;
      if (escape === undefined) failJson();
      if (escape === '"' || escape === "\\" || escape === "/") result += escape;
      else if (escape === "b") result += "\b";
      else if (escape === "f") result += "\f";
      else if (escape === "n") result += "\n";
      else if (escape === "r") result += "\r";
      else if (escape === "t") result += "\t";
      else if (escape === "u") {
        const hex = text.slice(cursor, cursor + 4);
        if (!/^[a-fA-F0-9]{4}$/.test(hex)) failJson();
        result += String.fromCharCode(Number.parseInt(hex, 16));
        cursor += 4;
      } else failJson();
    }
    return failJson();
  };
  /** @returns {unknown} */
  const parseValue = () => {
    skipWhitespace();
    const character = text[cursor];
    if (character === '"') return parseString();
    if (character === "{") {
      cursor += 1;
      /** @type {Record<string, unknown>} */
      const object = {};
      const keys = new Set();
      skipWhitespace();
      if (text[cursor] === "}") {
        cursor += 1;
        return object;
      }
      while (cursor < text.length) {
        skipWhitespace();
        const key = parseString();
        if (keys.has(key)) failJson();
        keys.add(key);
        skipWhitespace();
        if (text[cursor] !== ":") failJson();
        cursor += 1;
        const value = parseValue();
        Object.defineProperty(object, key, {
          configurable: true,
          enumerable: true,
          value,
          writable: true,
        });
        skipWhitespace();
        if (text[cursor] === "}") {
          cursor += 1;
          return object;
        }
        if (text[cursor] !== ",") failJson();
        cursor += 1;
      }
      return failJson();
    }
    if (character === "[") {
      cursor += 1;
      /** @type {unknown[]} */
      const array = [];
      skipWhitespace();
      if (text[cursor] === "]") {
        cursor += 1;
        return array;
      }
      while (cursor < text.length) {
        array.push(parseValue());
        skipWhitespace();
        if (text[cursor] === "]") {
          cursor += 1;
          return array;
        }
        if (text[cursor] !== ",") failJson();
        cursor += 1;
      }
      return failJson();
    }
    for (const [literal, value] of /** @type {const} */ ([
      ["true", true],
      ["false", false],
      ["null", null],
    ])) {
      if (text.startsWith(literal, cursor)) {
        cursor += literal.length;
        return value;
      }
    }
    const number = text.slice(cursor).match(/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/u)?.[0];
    if (number !== undefined) {
      cursor += number.length;
      const value = Number(number);
      if (!Number.isFinite(value)) failJson();
      return value;
    }
    return failJson();
  };
  const result = parseValue();
  skipWhitespace();
  if (cursor !== text.length) failJson();
  return result;
}

/** @param {string} left @param {string} right @returns {number} */
function compareCodeUnits(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function canonicalJson(value) {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new TypeError("non-canonical number");
    return String(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  }
  if (!isPlainObject(value)) throw new TypeError("non-canonical object");
  const keys = Object.keys(value).sort(compareCodeUnits);
  if (Reflect.ownKeys(value).length !== keys.length) throw new TypeError("non-canonical keys");
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      throw new TypeError("non-canonical descriptor");
    }
  }
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

/** @param {string | Uint8Array} input @returns {string} */
function sha256(input) {
  return `sha256:${createHash("sha256").update(input).digest("hex")}`;
}

/** @param {string} tag @param {unknown} value @returns {string} */
function taggedDigest(tag, value) {
  return sha256(`${tag}\0${canonicalJson(value)}`);
}

/** @param {string} specifier @returns {string} */
function expectedExportKey(specifier) {
  return specifier === PACKAGE_NAME ? "." : `.${specifier.slice(PACKAGE_NAME.length)}`;
}

/** @param {string} specifier @returns {{ importPath: string; typesPath: string }} */
function expectedTargets(specifier) {
  const suffix = specifier === PACKAGE_NAME ? "index" : specifier.slice(PACKAGE_NAME.length + 1);
  return { importPath: `./dist/${suffix}.js`, typesPath: `./dist/${suffix}.d.ts` };
}

/** @param {string} specifier @returns {readonly EntrypointEnvironment[]} */
function expectedEnvironments(specifier) {
  return specifier === HOST_TAURI_SPECIFIER ? TAURI_ENVIRONMENTS : SHARED_ENVIRONMENTS;
}

/** @param {string} importPath @returns {string} */
function generatedSourcePath(importPath) {
  return `packages/sdk/src/${importPath.slice("./dist/".length, -".js".length)}.ts`;
}

/** @param {string} specifier @returns {boolean} */
function isImplementedSpecifier(specifier, hasAppData = false, hasM3 = false, hasTesting = false, hasHostTauri = false) {
  return specifier === PACKAGE_NAME || specifier === MODEL_SPECIFIER || specifier === FUNCTION_SPECIFIER || specifier === SESSION_SPECIFIER || (hasM3 === true && (specifier === AGENT_SPECIFIER || specifier === TOOL_SPECIFIER || specifier === PERMISSIONS_SPECIFIER)) || (hasAppData === true && specifier === APP_DATA_SPECIFIER) || (hasTesting === true && specifier === TESTING_SPECIFIER) || (hasHostTauri === true && specifier === HOST_TAURI_SPECIFIER);
}

/** @param {string} specifier @param {boolean} [hasAppData] @returns {GeneratedBodyKind} */
function generatedBodyKind(specifier, hasAppData = false, hasM3 = false, hasTesting = false, hasHostTauri = false) {
  if (specifier === PACKAGE_NAME) return "root-package-info-reexport-v1";
  if (specifier === MODEL_SPECIFIER) return "model-p0-types-reexport-v1";
  if (specifier === FUNCTION_SPECIFIER) return "function-p0-types-reexport-v1";
  if (specifier === SESSION_SPECIFIER) return "session-p0-types-reexport-v1";
  if (hasAppData === true && specifier === APP_DATA_SPECIFIER) return "app-data-p0-types-reexport-v1";
  if (hasM3 === true && specifier === AGENT_SPECIFIER) return "agent-p0-types-reexport-v1";
  if (hasM3 === true && specifier === TOOL_SPECIFIER) return "tool-p0-types-reexport-v1";
  if (hasM3 === true && specifier === PERMISSIONS_SPECIFIER) return "permissions-p0-types-reexport-v1";
  if (hasTesting === true && specifier === TESTING_SPECIFIER) return "testing-p0-types-reexport-v1";
  if (hasHostTauri === true && specifier === HOST_TAURI_SPECIFIER) return "host-tauri-value-reexport-v1";
  return "unavailable-empty-module-v1";
}

/** @param {string} specifier @param {boolean} [hasAppData] @returns {string} */
function generatedPayload(specifier, hasAppData = false, hasM3 = false, hasTesting = false, hasHostTauri = false) {
  if (specifier === PACKAGE_NAME) return 'export * from "./package-info.js";\n';
  if (specifier === MODEL_SPECIFIER) return 'export * from "./model-p0.js";\n';
  if (specifier === FUNCTION_SPECIFIER) return 'export * from "./function-p0.js";\n';
  if (specifier === SESSION_SPECIFIER) return 'export * from "./session-p0.js";\n';
  if (hasAppData === true && specifier === APP_DATA_SPECIFIER) return 'export * from "./app-data-p0.js";\n';
  if (hasM3 === true && specifier === AGENT_SPECIFIER) return 'export * from "./agent-p0.js";\n';
  if (hasM3 === true && specifier === TOOL_SPECIFIER) return 'export * from "./tool-p0.js";\n';
  if (hasM3 === true && specifier === PERMISSIONS_SPECIFIER) return 'export * from "./permissions-p0.js";\n';
  if (hasTesting === true && specifier === TESTING_SPECIFIER) return 'export * from "./testing-p0.js";\n';
  if (hasHostTauri === true && specifier === HOST_TAURI_SPECIFIER) return HOST_TAURI_VALUE_PAYLOAD;
  return "export {};\n";
}

/** @param {string} identityDigest @returns {string} */
function generationHeader(identityDigest) {
  return `// @generated by prologue-entrypoint-v1; identity=${identityDigest}\n`;
}

/**
 * @param {unknown} rawManifest
 * @returns {ManifestEntry[]}
 */
function validateManifestObject(rawManifest) {
  const manifest = closedRecord(
    rawManifest,
    ["schemaVersion", "packageName", "exports"],
    "ENTRYPOINT_MANIFEST_INVALID",
    "export-manifest",
  );
  if (manifest.schemaVersion !== 2 || manifest.packageName !== PACKAGE_NAME) {
    fail("ENTRYPOINT_MANIFEST_INVALID", "export-manifest");
  }
  const entries = closedArray(
    manifest.exports,
    "ENTRYPOINT_MANIFEST_INVALID",
    "export-manifest",
  );
  if (entries.length !== EXPECTED_SPECIFIERS.length) {
    fail("ENTRYPOINT_MANIFEST_INVALID", "export-manifest");
  }
  /** @type {ManifestEntry[]} */
  const normalized = [];
  for (let index = 0; index < entries.length; index += 1) {
    const row = closedRecord(
      entries[index],
      ["specifier", "importPath", "typesPath", "environments"],
      "ENTRYPOINT_MANIFEST_INVALID",
      "export-manifest",
    );
    const specifier = EXPECTED_SPECIFIERS[index];
    if (row.specifier !== specifier || typeof specifier !== "string") {
      fail("ENTRYPOINT_MANIFEST_INVALID", "export-manifest");
    }
    const targets = expectedTargets(specifier);
    if (row.importPath !== targets.importPath || row.typesPath !== targets.typesPath) {
      fail("ENTRYPOINT_MANIFEST_INVALID", "export-manifest");
    }
    const environments = closedArray(
      row.environments,
      "ENTRYPOINT_MANIFEST_INVALID",
      "export-manifest",
    );
    const expected = expectedEnvironments(specifier);
    if (
      environments.length !== expected.length ||
      environments.some((environment, environmentIndex) => environment !== expected[environmentIndex])
    ) {
      fail("ENTRYPOINT_MANIFEST_INVALID", "export-manifest");
    }
    normalized.push({
      specifier,
      importPath: targets.importPath,
      typesPath: targets.typesPath,
      environments: /** @type {EntrypointEnvironment[]} */ ([...expected]),
    });
  }
  return normalized;
}

/** @param {readonly ManifestEntry[]} manifestEntries @returns {string} */
function expectedPackageText(manifestEntries) {
  const exports = Object.fromEntries(manifestEntries.map((entry) => [
    expectedExportKey(entry.specifier),
    { types: entry.typesPath, import: entry.importPath },
  ]));
  return `${JSON.stringify({
    name: PACKAGE_NAME,
    version: PACKAGE_VERSION,
    type: "module",
    types: "./dist/index.d.ts",
    exports,
    peerDependencies: { "@tauri-apps/api": "2.11.1" },
    peerDependenciesMeta: { "@tauri-apps/api": { optional: true } },
  }, null, 2)}\n`;
}

/** @param {string} source @returns {boolean} */
function isEmptyImplementation(source) {
  const withoutComments = source
    .replace(/\/\*[\s\S]*?\*\//gu, "")
    .replace(/\/\/[^\n]*/gu, "")
    .trim();
  return withoutComments === "" || withoutComments === "export {};";
}

/**
 * @param {string} specifier
 * @param {string} packageInfoDigest
 * @param {string} modelP0Digest
 * @param {string} functionP0Digest
 * @param {string} sessionP0Digest
 * @param {string} appDataP0Digest
 * @param {string} agentP0Digest
 * @param {string} toolP0Digest
 * @param {string} permissionsP0Digest
 * @param {string} testingP0Digest
 * @param {string} hostTauriP0Digest
 * @returns {SourceRef[]}
 */
function sourceRefsForSpecifier(specifier, packageInfoDigest, modelP0Digest, functionP0Digest, sessionP0Digest, appDataP0Digest, agentP0Digest, toolP0Digest, permissionsP0Digest, testingP0Digest, hostTauriP0Digest) {
  if (specifier === PACKAGE_NAME) {
    return [{ ownerItem: "ITEM-01", path: "packages/sdk/src/package-info.ts", digest: packageInfoDigest }];
  }
  if (specifier === FUNCTION_SPECIFIER) {
    return [{ ownerItem: "ITEM-05", path: FUNCTION_P0_PATH, digest: functionP0Digest }];
  }
  if (specifier === MODEL_SPECIFIER) {
    return [{ ownerItem: "ITEM-03", path: MODEL_P0_PATH, digest: modelP0Digest }];
  }
  if (specifier === SESSION_SPECIFIER) {
    return [{ ownerItem: "ITEM-04", path: SESSION_P0_PATH, digest: sessionP0Digest }];
  }
  if (specifier === APP_DATA_SPECIFIER && typeof appDataP0Digest === "string" && appDataP0Digest.length > 0) {
    return [{ ownerItem: "ITEM-27", path: APP_DATA_P0_PATH, digest: appDataP0Digest }];
  }
  if (specifier === AGENT_SPECIFIER && typeof agentP0Digest === "string" && agentP0Digest.length > 0) {
    return [{ ownerItem: "ITEM-08", path: AGENT_P0_PATH, digest: agentP0Digest }];
  }
  if (specifier === TOOL_SPECIFIER && typeof toolP0Digest === "string" && toolP0Digest.length > 0) {
    return [{ ownerItem: "ITEM-14", path: TOOL_P0_PATH, digest: toolP0Digest }];
  }
  if (specifier === PERMISSIONS_SPECIFIER && typeof permissionsP0Digest === "string" && permissionsP0Digest.length > 0) {
    return [{ ownerItem: "ITEM-12", path: PERMISSIONS_P0_PATH, digest: permissionsP0Digest }];
  }
  if (specifier === TESTING_SPECIFIER && typeof testingP0Digest === "string" && testingP0Digest.length > 0) {
    return [{ ownerItem: "ITEM-01", path: TESTING_P0_PATH, digest: testingP0Digest }];
  }
  if (specifier === HOST_TAURI_SPECIFIER && typeof hostTauriP0Digest === "string" && hostTauriP0Digest.length > 0) {
    return [{ ownerItem: "ITEM-01", path: HOST_TAURI_VALUE_PATH, digest: hostTauriP0Digest }];
  }
  return [];
}

/**
 * @param {readonly ManifestEntry[]} manifestEntries
 * @param {string} exportManifestDigest
 * @param {string} packageManifestDigest
 * @param {string} packageInfoDigest
 * @param {string} modelP0Digest
 * @param {string} functionP0Digest
 * @param {string} sessionP0Digest
 * @param {string} appDataP0Digest
 * @param {string} [agentP0Digest]
 * @param {string} [toolP0Digest]
 * @param {string} [permissionsP0Digest]
 * @param {string} [testingP0Digest]
 * @param {string} [hostTauriP0Digest]
 * @returns {EntrypointPlan}
 */
function buildPlan(
  manifestEntries,
  exportManifestDigest,
  packageManifestDigest,
  packageInfoDigest,
  modelP0Digest,
  functionP0Digest,
  sessionP0Digest,
  appDataP0Digest,
  agentP0Digest = "",
  toolP0Digest = "",
  permissionsP0Digest = "",
  testingP0Digest = "",
  hostTauriP0Digest = "",
) {
  const hasAppData = typeof appDataP0Digest === "string" && appDataP0Digest.length > 0;
  const hasM3 = typeof agentP0Digest === "string" && agentP0Digest.length > 0;
  const hasTesting = typeof testingP0Digest === "string" && testingP0Digest.length > 0;
  const hasHostTauri = typeof hostTauriP0Digest === "string" && hostTauriP0Digest.length > 0;
  const sourceBindingRows = [
    {
      specifier: PACKAGE_NAME,
      ownerItem: "ITEM-01",
      path: "packages/sdk/src/package-info.ts",
      digest: packageInfoDigest,
    },
    {
      specifier: FUNCTION_SPECIFIER,
      ownerItem: "ITEM-05",
      path: FUNCTION_P0_PATH,
      digest: functionP0Digest,
    },
    {
      specifier: MODEL_SPECIFIER,
      ownerItem: "ITEM-03",
      path: MODEL_P0_PATH,
      digest: modelP0Digest,
    },
    {
      specifier: SESSION_SPECIFIER,
      ownerItem: "ITEM-04",
      path: SESSION_P0_PATH,
      digest: sessionP0Digest,
    },
    ...(hasAppData ? [{
      specifier: APP_DATA_SPECIFIER,
      ownerItem: "ITEM-27",
      path: APP_DATA_P0_PATH,
      digest: appDataP0Digest,
    }] : []),
    ...(hasM3 ? [
      {
        specifier: AGENT_SPECIFIER,
        ownerItem: "ITEM-08",
        path: AGENT_P0_PATH,
        digest: agentP0Digest,
      },
      {
        specifier: TOOL_SPECIFIER,
        ownerItem: "ITEM-14",
        path: TOOL_P0_PATH,
        digest: toolP0Digest,
      },
      {
        specifier: PERMISSIONS_SPECIFIER,
        ownerItem: "ITEM-12",
        path: PERMISSIONS_P0_PATH,
        digest: permissionsP0Digest,
      },
    ] : []),
    ...(hasTesting ? [{
      specifier: TESTING_SPECIFIER,
      ownerItem: "ITEM-01",
      path: TESTING_P0_PATH,
      digest: testingP0Digest,
    }] : []),
    ...(hasHostTauri ? [{
      specifier: HOST_TAURI_SPECIFIER,
      ownerItem: "ITEM-01",
      path: HOST_TAURI_VALUE_PATH,
      digest: hostTauriP0Digest,
    }] : []),
  ];
  const sourceBindingSetDigest = taggedDigest(
    "prologue-entrypoint-source-bindings-v1",
    sourceBindingRows,
  );
  /** @type {IdentityEntry[]} */
  const identityEntries = manifestEntries
    .map((entry) => {
      const implemented = isImplementedSpecifier(entry.specifier, hasAppData, hasM3, hasTesting, hasHostTauri);
      return /** @type {IdentityEntry} */ ({
        specifier: entry.specifier,
        exportKey: expectedExportKey(entry.specifier),
        importPath: entry.importPath,
        typesPath: entry.typesPath,
        environments: [...entry.environments],
        state: implemented ? "implemented" : "unavailable",
        reasonCode: implemented ? null : "ENTRYPOINT_SOURCE_UNAVAILABLE",
        sourceRefs: sourceRefsForSpecifier(
          entry.specifier,
          packageInfoDigest,
          modelP0Digest,
          functionP0Digest,
          sessionP0Digest,
          hasAppData ? appDataP0Digest : "",
          hasM3 ? agentP0Digest : "",
          hasM3 ? toolP0Digest : "",
          hasM3 ? permissionsP0Digest : "",
          hasTesting ? testingP0Digest : "",
          hasHostTauri ? hostTauriP0Digest : "",
        ),
        generatedSourcePath: generatedSourcePath(entry.importPath),
        generatedBodyKind: generatedBodyKind(entry.specifier, hasAppData, hasM3, hasTesting, hasHostTauri),
      });
    })
    .sort((left, right) => compareCodeUnits(left.specifier, right.specifier));
  const identity = {
    schemaVersion: 1,
    generatorContract: "entrypoint-generation-v3",
    planSchemaVersion: 1,
    generatedSourceSchemaVersion: 1,
    packageName: PACKAGE_NAME,
    packageVersion: PACKAGE_VERSION,
    exportManifestDigest,
    packageManifestDigest,
    sourceBindingSetDigest,
    entries: identityEntries,
  };
  const generationIdentityDigest = taggedDigest(
    "prologue-entrypoint-generation-identity-v1",
    identity,
  );
  const header = generationHeader(generationIdentityDigest);
  /** @type {EntrypointPlanEntry[]} */
  const planEntries = identityEntries.map((entry) => ({
    specifier: entry.specifier,
    exportKey: entry.exportKey,
    importPath: entry.importPath,
    typesPath: entry.typesPath,
    environments: [...entry.environments],
    state: entry.state,
    reasonCode: entry.reasonCode,
    sourceRefs: entry.sourceRefs.map((sourceRef) => ({ ...sourceRef })),
    generatedSourcePath: entry.generatedSourcePath,
    generatedSourceDigest: sha256(`${header}${generatedPayload(entry.specifier, hasAppData, hasM3, hasTesting, hasHostTauri)}`),
  }));
  const planWithoutDigest = {
    schemaVersion: /** @type {const} */ (1),
    packageName: /** @type {const} */ ("@prologue/sdk"),
    packageVersion: /** @type {const} */ ("1.0.0-rc.3"),
    exportManifestDigest,
    packageManifestDigest,
    sourceBindingSetDigest,
    generationIdentityDigest,
    entries: planEntries,
  };
  return {
    ...planWithoutDigest,
    planDigest: taggedDigest("prologue-entrypoint-plan-v1", planWithoutDigest),
  };
}

/** @template T @param {T} value @returns {Readonly<T>} */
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
 * @param {Readonly<EntrypointPlanInput>} input
 * @returns {Readonly<EntrypointPlan>}
 */
function createEntrypointPlanUnchecked(input) {
  const inputRecord = closedRecord(
    input,
    ["exportManifestBytes", "packageManifestBytes", "sourceBindings"],
    "ENTRYPOINT_INPUT_INVALID",
    "export-manifest",
  );
  const exportManifestBytes = copyInputBytes(inputRecord.exportManifestBytes, "export-manifest");
  const packageManifestBytes = copyInputBytes(inputRecord.packageManifestBytes, "package-manifest");
  const bindingValues = closedArray(
    inputRecord.sourceBindings,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  if (bindingValues.length !== 4 && bindingValues.length !== 5 && bindingValues.length !== 8 && bindingValues.length !== 9 && bindingValues.length !== 10) {
    fail("ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding");
  }
  const hasAppDataBinding = bindingValues.length === 5 || bindingValues.length === 8 || bindingValues.length === 9 || bindingValues.length === 10;
  const hasM3Binding = bindingValues.length === 8 || bindingValues.length === 9 || bindingValues.length === 10;
  const hasTestingBinding = bindingValues.length === 9 || bindingValues.length === 10;
  const hasHostTauriBinding = bindingValues.length === 10;
  const rootBindingRecord = closedRecord(
    bindingValues[0],
    ["specifier", "ownerItem", "path", "sourceBytes"],
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const functionBindingRecord = closedRecord(
    bindingValues[1],
    ["specifier", "ownerItem", "path", "sourceBytes"],
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const modelBindingRecord = closedRecord(
    bindingValues[2],
    ["specifier", "ownerItem", "path", "sourceBytes"],
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const sessionBindingRecord = closedRecord(
    bindingValues[3],
    ["specifier", "ownerItem", "path", "sourceBytes"],
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const appDataBindingRecord = hasAppDataBinding
    ? closedRecord(
        bindingValues[4],
        ["specifier", "ownerItem", "path", "sourceBytes"],
        "ENTRYPOINT_SOURCE_BINDING_INVALID",
        "source-binding",
      )
    : undefined;
  const packageInfoBytes = copyInputBytes(rootBindingRecord.sourceBytes, "package-info");
  const functionP0Bytes = copyInputBytes(functionBindingRecord.sourceBytes, "source-binding");
  const modelP0Bytes = copyInputBytes(modelBindingRecord.sourceBytes, "source-binding");
  const sessionP0Bytes = copyInputBytes(sessionBindingRecord.sourceBytes, "source-binding");
  const appDataP0Bytes = appDataBindingRecord
    ? copyInputBytes(appDataBindingRecord.sourceBytes, "source-binding")
    : undefined;
  const agentBindingRecord = hasM3Binding
    ? closedRecord(
        bindingValues[5],
        ["specifier", "ownerItem", "path", "sourceBytes"],
        "ENTRYPOINT_SOURCE_BINDING_INVALID",
        "source-binding",
      )
    : undefined;
  const toolBindingRecord = hasM3Binding
    ? closedRecord(
        bindingValues[6],
        ["specifier", "ownerItem", "path", "sourceBytes"],
        "ENTRYPOINT_SOURCE_BINDING_INVALID",
        "source-binding",
      )
    : undefined;
  const permissionsBindingRecord = hasM3Binding
    ? closedRecord(
        bindingValues[7],
        ["specifier", "ownerItem", "path", "sourceBytes"],
        "ENTRYPOINT_SOURCE_BINDING_INVALID",
        "source-binding",
      )
    : undefined;
  const agentP0Bytes = agentBindingRecord
    ? copyInputBytes(agentBindingRecord.sourceBytes, "source-binding")
    : undefined;
  const toolP0Bytes = toolBindingRecord
    ? copyInputBytes(toolBindingRecord.sourceBytes, "source-binding")
    : undefined;
  const permissionsP0Bytes = permissionsBindingRecord
    ? copyInputBytes(permissionsBindingRecord.sourceBytes, "source-binding")
    : undefined;
  const testingBindingRecord = hasTestingBinding
    ? closedRecord(
        bindingValues[8],
        ["specifier", "ownerItem", "path", "sourceBytes"],
        "ENTRYPOINT_SOURCE_BINDING_INVALID",
        "source-binding",
      )
    : undefined;
  const testingP0Bytes = testingBindingRecord
    ? copyInputBytes(testingBindingRecord.sourceBytes, "source-binding")
    : undefined;
  const hostTauriBindingRecord = hasHostTauriBinding
    ? closedRecord(
        bindingValues[9],
        ["specifier", "ownerItem", "path", "sourceBytes"],
        "ENTRYPOINT_SOURCE_BINDING_INVALID",
        "source-binding",
      )
    : undefined;
  const hostTauriP0Bytes = hostTauriBindingRecord
    ? copyInputBytes(hostTauriBindingRecord.sourceBytes, "source-binding")
    : undefined;

  const manifestText = decodeInput(
    exportManifestBytes,
    "ENTRYPOINT_MANIFEST_INVALID",
    "export-manifest",
  );
  const packageText = decodeInput(
    packageManifestBytes,
    "ENTRYPOINT_PACKAGE_METADATA_INVALID",
    "package-manifest",
  );
  const packageInfoText = decodeInput(
    packageInfoBytes,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "package-info",
  );
  const functionP0Text = decodeInput(
    functionP0Bytes,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const modelP0Text = decodeInput(
    modelP0Bytes,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const sessionP0Text = decodeInput(
    sessionP0Bytes,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const appDataP0Text = appDataP0Bytes
    ? decodeInput(
        appDataP0Bytes,
        "ENTRYPOINT_SOURCE_BINDING_INVALID",
        "source-binding",
      )
    : undefined;

  const exportManifestDigest = sha256(exportManifestBytes);
  if (exportManifestDigest !== EXPECTED_MANIFEST_DIGEST) {
    fail("ENTRYPOINT_MANIFEST_INVALID", "export-manifest");
  }
  const manifestEntries = validateManifestObject(parseJsonStrict(
    manifestText,
    "ENTRYPOINT_MANIFEST_INVALID",
    "export-manifest",
  ));

  parseJsonStrict(packageText, "ENTRYPOINT_PACKAGE_METADATA_INVALID", "package-manifest");
  if (packageText !== expectedPackageText(manifestEntries)) {
    fail("ENTRYPOINT_PACKAGE_METADATA_INVALID", "package-manifest");
  }

  if (
    rootBindingRecord.specifier !== PACKAGE_NAME ||
    rootBindingRecord.ownerItem !== "ITEM-01" ||
    rootBindingRecord.path !== "packages/sdk/src/package-info.ts"
  ) {
    fail("ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding");
  }
  if (
    functionBindingRecord.specifier !== FUNCTION_SPECIFIER ||
    functionBindingRecord.ownerItem !== "ITEM-05" ||
    functionBindingRecord.path !== FUNCTION_P0_PATH
  ) {
    fail("ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding");
  }
  if (
    modelBindingRecord.specifier !== MODEL_SPECIFIER ||
    modelBindingRecord.ownerItem !== "ITEM-03" ||
    modelBindingRecord.path !== MODEL_P0_PATH
  ) {
    fail("ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding");
  }
  if (
    sessionBindingRecord.specifier !== SESSION_SPECIFIER ||
    sessionBindingRecord.ownerItem !== "ITEM-04" ||
    sessionBindingRecord.path !== SESSION_P0_PATH
  ) {
    fail("ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding");
  }
  if (hasAppDataBinding) {
    if (
      appDataBindingRecord === undefined ||
      appDataBindingRecord.specifier !== APP_DATA_SPECIFIER ||
      appDataBindingRecord.ownerItem !== "ITEM-27" ||
      appDataBindingRecord.path !== APP_DATA_P0_PATH
    ) {
      fail("ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding");
    }
  }
  if (
    isEmptyImplementation(packageInfoText) ||
    isEmptyImplementation(functionP0Text) ||
    isEmptyImplementation(modelP0Text) ||
    isEmptyImplementation(sessionP0Text) ||
    (appDataP0Text !== undefined && isEmptyImplementation(appDataP0Text))
  ) {
    fail("ENTRYPOINT_EMPTY_IMPLEMENTATION", "source-binding");
  }
  if (packageInfoText !== EXPECTED_PACKAGE_INFO) {
    fail("ENTRYPOINT_SOURCE_BINDING_INVALID", "package-info");
  }
  if (functionP0Text !== EXPECTED_FUNCTION_P0) {
    fail("ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding");
  }
  if (modelP0Text !== EXPECTED_MODEL_P0) {
    fail("ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding");
  }
  if (sessionP0Text !== EXPECTED_SESSION_P0) {
    fail("ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding");
  }
  if (appDataP0Text !== undefined && appDataP0Text !== EXPECTED_APP_DATA_P0) {
    fail("ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding");
  }
  if (hasM3Binding) {
    if (
      agentBindingRecord === undefined ||
      agentBindingRecord.specifier !== AGENT_SPECIFIER ||
      agentBindingRecord.ownerItem !== "ITEM-08" ||
      agentBindingRecord.path !== AGENT_P0_PATH ||
      toolBindingRecord === undefined ||
      toolBindingRecord.specifier !== TOOL_SPECIFIER ||
      toolBindingRecord.ownerItem !== "ITEM-14" ||
      toolBindingRecord.path !== TOOL_P0_PATH ||
      permissionsBindingRecord === undefined ||
      permissionsBindingRecord.specifier !== PERMISSIONS_SPECIFIER ||
      permissionsBindingRecord.ownerItem !== "ITEM-12" ||
      permissionsBindingRecord.path !== PERMISSIONS_P0_PATH
    ) {
      fail("ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding");
    }
  }
  if (hasTestingBinding) {
    if (
      testingBindingRecord === undefined ||
      testingBindingRecord.specifier !== TESTING_SPECIFIER ||
      testingBindingRecord.ownerItem !== "ITEM-01" ||
      testingBindingRecord.path !== TESTING_P0_PATH
    ) {
      fail("ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding");
    }
  }
  if (hasHostTauriBinding) {
    if (
      hostTauriBindingRecord === undefined ||
      hostTauriBindingRecord.specifier !== HOST_TAURI_SPECIFIER ||
      hostTauriBindingRecord.ownerItem !== "ITEM-01" ||
      hostTauriBindingRecord.path !== HOST_TAURI_VALUE_PATH
    ) {
      fail("ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding");
    }
  }
  const agentP0Text = agentP0Bytes ? decodeInput(agentP0Bytes, "ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding") : undefined;
  const toolP0Text = toolP0Bytes ? decodeInput(toolP0Bytes, "ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding") : undefined;
  const permissionsP0Text = permissionsP0Bytes ? decodeInput(permissionsP0Bytes, "ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding") : undefined;
  if (agentP0Text !== undefined && agentP0Text !== EXPECTED_AGENT_P0) {
    fail("ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding");
  }
  if (toolP0Text !== undefined && toolP0Text !== EXPECTED_TOOL_P0) {
    fail("ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding");
  }
  if (permissionsP0Text !== undefined && permissionsP0Text !== EXPECTED_PERMISSIONS_P0) {
    fail("ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding");
  }
  const testingP0Text = testingP0Bytes ? decodeInput(testingP0Bytes, "ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding") : undefined;
  if (testingP0Text !== undefined && testingP0Text !== EXPECTED_TESTING_P0) {
    fail("ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding");
  }
  const hostTauriP0Text = hostTauriP0Bytes ? decodeInput(hostTauriP0Bytes, "ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding") : undefined;
  if (hostTauriP0Text !== undefined && hostTauriP0Text !== EXPECTED_HOST_TAURI_VALUE) {
    fail("ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding");
  }
  const appDataDigest = appDataP0Bytes ? sha256(appDataP0Bytes) : "";
  const agentDigest = agentP0Bytes ? sha256(agentP0Bytes) : "";
  const toolDigest = toolP0Bytes ? sha256(toolP0Bytes) : "";
  const permissionsDigest = permissionsP0Bytes ? sha256(permissionsP0Bytes) : "";
  const testingDigest = testingP0Bytes ? sha256(testingP0Bytes) : "";
  const hostTauriDigest = hostTauriP0Bytes ? sha256(hostTauriP0Bytes) : "";

  const first = buildPlan(
    manifestEntries,
    exportManifestDigest,
    sha256(packageManifestBytes),
    sha256(packageInfoBytes),
    sha256(modelP0Bytes),
    sha256(functionP0Bytes),
    sha256(sessionP0Bytes),
    appDataDigest,
    agentDigest,
    toolDigest,
    permissionsDigest,
    testingDigest,
    hostTauriDigest,
  );
  const second = buildPlan(
    manifestEntries.map((entry) => ({ ...entry, environments: [...entry.environments] })),
    exportManifestDigest,
    sha256(packageManifestBytes),
    sha256(packageInfoBytes),
    sha256(modelP0Bytes),
    sha256(functionP0Bytes),
    sha256(sessionP0Bytes),
    appDataDigest,
    agentDigest,
    toolDigest,
    permissionsDigest,
    testingDigest,
    hostTauriDigest,
  );
  if (canonicalJson(first) !== canonicalJson(second)) {
    fail("ENTRYPOINT_PLAN_INVALID", "plan");
  }
  return deepFreeze(first);
}

/**
 * @param {Readonly<EntrypointPlanInput>} input
 * @returns {Readonly<EntrypointPlan>}
 */
export function createEntrypointPlan(input) {
  try {
    return createEntrypointPlanUnchecked(input);
  } catch (error) {
    if (isEntrypointGenerationError(error)) throw error;
    fail("ENTRYPOINT_INPUT_INVALID", "export-manifest");
  }
}

/** @param {unknown} value @returns {value is string} */
function isDigest(value) {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

/**
 * @param {unknown} inputPlan
 * @returns {Readonly<EntrypointPlan>}
 */
function validateAndCopyPlan(inputPlan) {
  const plan = closedRecord(
    inputPlan,
    [
      "schemaVersion",
      "packageName",
      "packageVersion",
      "exportManifestDigest",
      "packageManifestDigest",
      "sourceBindingSetDigest",
      "generationIdentityDigest",
      "entries",
      "planDigest",
    ],
    "ENTRYPOINT_PLAN_INVALID",
    "plan",
  );
  if (
    plan.schemaVersion !== 1 ||
    plan.packageName !== PACKAGE_NAME ||
    plan.packageVersion !== PACKAGE_VERSION ||
    !isDigest(plan.exportManifestDigest) ||
    !isDigest(plan.packageManifestDigest) ||
    !isDigest(plan.sourceBindingSetDigest) ||
    !isDigest(plan.generationIdentityDigest) ||
    !isDigest(plan.planDigest)
  ) {
    fail("ENTRYPOINT_PLAN_INVALID", "plan");
  }
  const rawEntries = closedArray(plan.entries, "ENTRYPOINT_PLAN_INVALID", "plan");
  if (rawEntries.length !== EXPECTED_SPECIFIERS.length) {
    fail("ENTRYPOINT_PLAN_INVALID", "plan");
  }
  const hasAppData = rawEntries.some((row) => (
    typeof row === "object" && row !== null &&
    /** @type {{specifier?: unknown, state?: unknown}} */ (row).specifier === APP_DATA_SPECIFIER &&
    /** @type {{specifier?: unknown, state?: unknown}} */ (row).state === "implemented"
  ));
  const hasM3 = rawEntries.some((row) => (
    typeof row === "object" && row !== null &&
    /** @type {{specifier?: unknown, state?: unknown}} */ (row).specifier === AGENT_SPECIFIER &&
    /** @type {{specifier?: unknown, state?: unknown}} */ (row).state === "implemented"
  ));
  const hasTesting = rawEntries.some((row) => (
    typeof row === "object" && row !== null &&
    /** @type {{specifier?: unknown, state?: unknown}} */ (row).specifier === TESTING_SPECIFIER &&
    /** @type {{specifier?: unknown, state?: unknown}} */ (row).state === "implemented"
  ));
  const hasHostTauri = rawEntries.some((row) => (
    typeof row === "object" && row !== null &&
    /** @type {{specifier?: unknown, state?: unknown}} */ (row).specifier === HOST_TAURI_SPECIFIER &&
    /** @type {{specifier?: unknown, state?: unknown}} */ (row).state === "implemented"
  ));
  /** @type {EntrypointPlanEntry[]} */
  const entries = [];
  /** @type {IdentityEntry[]} */
  const identityEntries = [];
  for (let index = 0; index < rawEntries.length; index += 1) {
    const entry = closedRecord(
      rawEntries[index],
      [
        "specifier", "exportKey", "importPath", "typesPath", "environments",
        "state", "reasonCode", "sourceRefs", "generatedSourcePath", "generatedSourceDigest",
      ],
      "ENTRYPOINT_PLAN_INVALID",
      "plan",
    );
    const specifier = EXPECTED_SPECIFIERS[index];
    if (typeof specifier !== "string" || entry.specifier !== specifier) {
      fail("ENTRYPOINT_PLAN_INVALID", "plan");
    }
    const targets = expectedTargets(specifier);
    const expectedState = isImplementedSpecifier(specifier, hasAppData, hasM3, hasTesting, hasHostTauri) ? "implemented" : "unavailable";
    const expectedReason = isImplementedSpecifier(specifier, hasAppData, hasM3, hasTesting, hasHostTauri) ? null : "ENTRYPOINT_SOURCE_UNAVAILABLE";
    const expectedPath = generatedSourcePath(targets.importPath);
    if (
      entry.exportKey !== expectedExportKey(specifier) ||
      entry.importPath !== targets.importPath ||
      entry.typesPath !== targets.typesPath ||
      entry.state !== expectedState ||
      entry.reasonCode !== expectedReason ||
      entry.generatedSourcePath !== expectedPath ||
      !isDigest(entry.generatedSourceDigest)
    ) {
      fail("ENTRYPOINT_PLAN_INVALID", "plan");
    }
    const environments = closedArray(entry.environments, "ENTRYPOINT_PLAN_INVALID", "plan");
    const expectedEnvironmentSet = expectedEnvironments(specifier);
    if (
      environments.length !== expectedEnvironmentSet.length ||
      environments.some((environment, environmentIndex) => environment !== expectedEnvironmentSet[environmentIndex])
    ) {
      fail("ENTRYPOINT_PLAN_INVALID", "plan");
    }
    const rawSourceRefs = closedArray(entry.sourceRefs, "ENTRYPOINT_PLAN_INVALID", "plan");
    /** @type {SourceRef[]} */
    const sourceRefs = [];
    if (specifier === PACKAGE_NAME) {
      if (rawSourceRefs.length !== 1) fail("ENTRYPOINT_PLAN_INVALID", "plan");
      const sourceRef = closedRecord(
        rawSourceRefs[0],
        ["ownerItem", "path", "digest"],
        "ENTRYPOINT_PLAN_INVALID",
        "plan",
      );
      if (
        sourceRef.ownerItem !== "ITEM-01" ||
        sourceRef.path !== "packages/sdk/src/package-info.ts" ||
        !isDigest(sourceRef.digest)
      ) {
        fail("ENTRYPOINT_PLAN_INVALID", "plan");
      }
      sourceRefs.push({
        ownerItem: "ITEM-01",
        path: "packages/sdk/src/package-info.ts",
        digest: sourceRef.digest,
      });
    } else if (specifier === FUNCTION_SPECIFIER) {
      if (rawSourceRefs.length !== 1) fail("ENTRYPOINT_PLAN_INVALID", "plan");
      const sourceRef = closedRecord(
        rawSourceRefs[0],
        ["ownerItem", "path", "digest"],
        "ENTRYPOINT_PLAN_INVALID",
        "plan",
      );
      if (
        sourceRef.ownerItem !== "ITEM-05" ||
        sourceRef.path !== FUNCTION_P0_PATH ||
        !isDigest(sourceRef.digest)
      ) {
        fail("ENTRYPOINT_PLAN_INVALID", "plan");
      }
      sourceRefs.push({
        ownerItem: "ITEM-05",
        path: FUNCTION_P0_PATH,
        digest: sourceRef.digest,
      });
    } else if (specifier === MODEL_SPECIFIER) {
      if (rawSourceRefs.length !== 1) fail("ENTRYPOINT_PLAN_INVALID", "plan");
      const sourceRef = closedRecord(
        rawSourceRefs[0],
        ["ownerItem", "path", "digest"],
        "ENTRYPOINT_PLAN_INVALID",
        "plan",
      );
      if (
        sourceRef.ownerItem !== "ITEM-03" ||
        sourceRef.path !== MODEL_P0_PATH ||
        !isDigest(sourceRef.digest)
      ) {
        fail("ENTRYPOINT_PLAN_INVALID", "plan");
      }
      sourceRefs.push({
        ownerItem: "ITEM-03",
        path: MODEL_P0_PATH,
        digest: sourceRef.digest,
      });
    } else if (specifier === SESSION_SPECIFIER) {
      if (rawSourceRefs.length !== 1) fail("ENTRYPOINT_PLAN_INVALID", "plan");
      const sourceRef = closedRecord(
        rawSourceRefs[0],
        ["ownerItem", "path", "digest"],
        "ENTRYPOINT_PLAN_INVALID",
        "plan",
      );
      if (
        sourceRef.ownerItem !== "ITEM-04" ||
        sourceRef.path !== SESSION_P0_PATH ||
        !isDigest(sourceRef.digest)
      ) {
        fail("ENTRYPOINT_PLAN_INVALID", "plan");
      }
      sourceRefs.push({
        ownerItem: "ITEM-04",
        path: SESSION_P0_PATH,
        digest: sourceRef.digest,
      });
    } else if (specifier === AGENT_SPECIFIER && hasM3) {
      if (rawSourceRefs.length !== 1) fail("ENTRYPOINT_PLAN_INVALID", "plan");
      const sourceRef = closedRecord(
        rawSourceRefs[0],
        ["ownerItem", "path", "digest"],
        "ENTRYPOINT_PLAN_INVALID",
        "plan",
      );
      if (
        sourceRef.ownerItem !== "ITEM-08" ||
        sourceRef.path !== AGENT_P0_PATH ||
        !isDigest(sourceRef.digest)
      ) {
        fail("ENTRYPOINT_PLAN_INVALID", "plan");
      }
      sourceRefs.push({
        ownerItem: "ITEM-08",
        path: AGENT_P0_PATH,
        digest: sourceRef.digest,
      });
    } else if (specifier === TOOL_SPECIFIER && hasM3) {
      if (rawSourceRefs.length !== 1) fail("ENTRYPOINT_PLAN_INVALID", "plan");
      const sourceRef = closedRecord(
        rawSourceRefs[0],
        ["ownerItem", "path", "digest"],
        "ENTRYPOINT_PLAN_INVALID",
        "plan",
      );
      if (
        sourceRef.ownerItem !== "ITEM-14" ||
        sourceRef.path !== TOOL_P0_PATH ||
        !isDigest(sourceRef.digest)
      ) {
        fail("ENTRYPOINT_PLAN_INVALID", "plan");
      }
      sourceRefs.push({
        ownerItem: "ITEM-14",
        path: TOOL_P0_PATH,
        digest: sourceRef.digest,
      });
    } else if (specifier === PERMISSIONS_SPECIFIER && hasM3) {
      if (rawSourceRefs.length !== 1) fail("ENTRYPOINT_PLAN_INVALID", "plan");
      const sourceRef = closedRecord(
        rawSourceRefs[0],
        ["ownerItem", "path", "digest"],
        "ENTRYPOINT_PLAN_INVALID",
        "plan",
      );
      if (
        sourceRef.ownerItem !== "ITEM-12" ||
        sourceRef.path !== PERMISSIONS_P0_PATH ||
        !isDigest(sourceRef.digest)
      ) {
        fail("ENTRYPOINT_PLAN_INVALID", "plan");
      }
      sourceRefs.push({
        ownerItem: "ITEM-12",
        path: PERMISSIONS_P0_PATH,
        digest: sourceRef.digest,
      });
    } else if (specifier === APP_DATA_SPECIFIER && hasAppData) {
      if (rawSourceRefs.length !== 1) fail("ENTRYPOINT_PLAN_INVALID", "plan");
      const sourceRef = closedRecord(
        rawSourceRefs[0],
        ["ownerItem", "path", "digest"],
        "ENTRYPOINT_PLAN_INVALID",
        "plan",
      );
      if (
        sourceRef.ownerItem !== "ITEM-27" ||
        sourceRef.path !== APP_DATA_P0_PATH ||
        !isDigest(sourceRef.digest)
      ) {
        fail("ENTRYPOINT_PLAN_INVALID", "plan");
      }
      sourceRefs.push({
        ownerItem: "ITEM-27",
        path: APP_DATA_P0_PATH,
        digest: sourceRef.digest,
      });
    } else if (specifier === TESTING_SPECIFIER && hasTesting) {
      if (rawSourceRefs.length !== 1) fail("ENTRYPOINT_PLAN_INVALID", "plan");
      const sourceRef = closedRecord(
        rawSourceRefs[0],
        ["ownerItem", "path", "digest"],
        "ENTRYPOINT_PLAN_INVALID",
        "plan",
      );
      if (
        sourceRef.ownerItem !== "ITEM-01" ||
        sourceRef.path !== TESTING_P0_PATH ||
        !isDigest(sourceRef.digest)
      ) {
        fail("ENTRYPOINT_PLAN_INVALID", "plan");
      }
      sourceRefs.push({
        ownerItem: "ITEM-01",
        path: TESTING_P0_PATH,
        digest: sourceRef.digest,
      });
    } else if (specifier === HOST_TAURI_SPECIFIER && hasHostTauri) {
      if (rawSourceRefs.length !== 1) fail("ENTRYPOINT_PLAN_INVALID", "plan");
      const sourceRef = closedRecord(
        rawSourceRefs[0],
        ["ownerItem", "path", "digest"],
        "ENTRYPOINT_PLAN_INVALID",
        "plan",
      );
      if (
        sourceRef.ownerItem !== "ITEM-01" ||
        sourceRef.path !== HOST_TAURI_VALUE_PATH ||
        !isDigest(sourceRef.digest)
      ) {
        fail("ENTRYPOINT_PLAN_INVALID", "plan");
      }
      sourceRefs.push({
        ownerItem: "ITEM-01",
        path: HOST_TAURI_VALUE_PATH,
        digest: sourceRef.digest,
      });
    } else if (rawSourceRefs.length !== 0) {
      fail("ENTRYPOINT_PLAN_INVALID", "plan");
    }
    const normalizedEntry = {
      specifier,
      exportKey: expectedExportKey(specifier),
      importPath: targets.importPath,
      typesPath: targets.typesPath,
      environments: /** @type {EntrypointEnvironment[]} */ ([...expectedEnvironmentSet]),
      state: /** @type {EntrypointState} */ (expectedState),
      reasonCode: /** @type {EntrypointReasonCode} */ (expectedReason),
      sourceRefs,
      generatedSourcePath: expectedPath,
      generatedSourceDigest: entry.generatedSourceDigest,
    };
    entries.push(normalizedEntry);
    identityEntries.push({
      specifier: normalizedEntry.specifier,
      exportKey: normalizedEntry.exportKey,
      importPath: normalizedEntry.importPath,
      typesPath: normalizedEntry.typesPath,
      environments: [...normalizedEntry.environments],
      state: normalizedEntry.state,
      reasonCode: normalizedEntry.reasonCode,
      sourceRefs: normalizedEntry.sourceRefs.map((sourceRef) => ({ ...sourceRef })),
      generatedSourcePath: normalizedEntry.generatedSourcePath,
      generatedBodyKind: generatedBodyKind(specifier, hasAppData, hasM3, hasTesting, hasHostTauri),
    });
  }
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
  if (rootSourceRef === undefined || functionSourceRef === undefined || modelSourceRef === undefined || sessionSourceRef === undefined) {
    fail("ENTRYPOINT_PLAN_INVALID", "plan");
  }
  if (hasAppData && appDataSourceRef === undefined) {
    fail("ENTRYPOINT_PLAN_INVALID", "plan");
  }
  if (hasM3 && (agentSourceRef === undefined || toolSourceRef === undefined || permissionsSourceRef === undefined)) {
    fail("ENTRYPOINT_PLAN_INVALID", "plan");
  }
  if (hasTesting && testingSourceRef === undefined) {
    fail("ENTRYPOINT_PLAN_INVALID", "plan");
  }
  if (hasHostTauri && hostTauriSourceRef === undefined) {
    fail("ENTRYPOINT_PLAN_INVALID", "plan");
  }
  const expectedSourceBindingSetDigest = taggedDigest(
    "prologue-entrypoint-source-bindings-v1",
    [
      { specifier: PACKAGE_NAME, ...rootSourceRef },
      { specifier: FUNCTION_SPECIFIER, ...functionSourceRef },
      { specifier: MODEL_SPECIFIER, ...modelSourceRef },
      { specifier: SESSION_SPECIFIER, ...sessionSourceRef },
      ...(hasAppData && appDataSourceRef !== undefined
        ? [{ specifier: APP_DATA_SPECIFIER, ...appDataSourceRef }]
        : []),
      ...(hasM3 && agentSourceRef !== undefined && toolSourceRef !== undefined && permissionsSourceRef !== undefined
        ? [
          { specifier: AGENT_SPECIFIER, ...agentSourceRef },
          { specifier: TOOL_SPECIFIER, ...toolSourceRef },
          { specifier: PERMISSIONS_SPECIFIER, ...permissionsSourceRef },
        ]
        : []),
      ...(hasTesting && testingSourceRef !== undefined
        ? [{ specifier: TESTING_SPECIFIER, ...testingSourceRef }]
        : []),
      ...(hasHostTauri && hostTauriSourceRef !== undefined
        ? [{ specifier: HOST_TAURI_SPECIFIER, ...hostTauriSourceRef }]
        : []),
    ],
  );
  if (plan.sourceBindingSetDigest !== expectedSourceBindingSetDigest) {
    fail("ENTRYPOINT_PLAN_INVALID", "plan");
  }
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
    entries: identityEntries,
  };
  const expectedIdentityDigest = taggedDigest(
    "prologue-entrypoint-generation-identity-v1",
    identity,
  );
  if (plan.generationIdentityDigest !== expectedIdentityDigest) {
    fail("ENTRYPOINT_PLAN_INVALID", "plan");
  }
  const header = generationHeader(expectedIdentityDigest);
  for (const entry of entries) {
    const expectedDigest = sha256(`${header}${generatedPayload(entry.specifier, hasAppData, hasM3, hasTesting, hasHostTauri)}`);
    if (entry.generatedSourceDigest !== expectedDigest) {
      fail("ENTRYPOINT_PLAN_INVALID", "plan");
    }
  }
  const planWithoutDigest = {
    schemaVersion: /** @type {const} */ (1),
    packageName: /** @type {const} */ ("@prologue/sdk"),
    packageVersion: /** @type {const} */ ("1.0.0-rc.3"),
    exportManifestDigest: plan.exportManifestDigest,
    packageManifestDigest: plan.packageManifestDigest,
    sourceBindingSetDigest: plan.sourceBindingSetDigest,
    generationIdentityDigest: plan.generationIdentityDigest,
    entries,
  };
  const expectedPlanDigest = taggedDigest("prologue-entrypoint-plan-v1", planWithoutDigest);
  if (plan.planDigest !== expectedPlanDigest) fail("ENTRYPOINT_PLAN_INVALID", "plan");
  return deepFreeze({ ...planWithoutDigest, planDigest: expectedPlanDigest });
}

/** @param {string} parent @param {string} child @returns {boolean} */
function containsPath(parent, child) {
  const pathFromParent = relative(parent, child);
  return pathFromParent === "" || (
    pathFromParent !== ".." &&
    !pathFromParent.startsWith(`..${sep}`) &&
    !isAbsolute(pathFromParent)
  );
}

/**
 * A caller-owned scratch root is a cooperative boundary, not an openat-style
 * no-follow capability.  These snapshots deliberately record only stable,
 * observable path identity so that a detectable reparent/type swap fails
 * closed without claiming to close Node's path-resolution TOCTOU window.
 *
 * @typedef {{ readonly path: string; readonly dev: bigint; readonly ino: bigint; readonly mode: bigint }} DirectoryIdentity
 */

/**
 * @param {string} path
 * @param {EntrypointCauseRef} causeRef
 * @returns {Promise<DirectoryIdentity>}
 */
async function readDirectoryIdentity(path, causeRef) {
  let entry;
  try {
    entry = await fs.lstat(path, { bigint: true });
  } catch {
    fail("ENTRYPOINT_SCRATCH_INVALID", causeRef);
  }
  if (!entry.isDirectory() || entry.isSymbolicLink()) {
    fail("ENTRYPOINT_SCRATCH_INVALID", causeRef);
  }
  return { path, dev: entry.dev, ino: entry.ino, mode: entry.mode };
}

/**
 * @param {readonly DirectoryIdentity[]} left
 * @param {readonly DirectoryIdentity[]} right
 * @returns {boolean}
 */
function sameDirectorySnapshot(left, right) {
  return left.length === right.length && left.every((entry, index) => {
    const candidate = right[index];
    return candidate !== undefined &&
      entry.path === candidate.path &&
      entry.dev === candidate.dev &&
      entry.ino === candidate.ino &&
      entry.mode === candidate.mode;
  });
}

/**
 * @param {string} path
 * @param {EntrypointCauseRef} causeRef
 * @returns {Promise<readonly DirectoryIdentity[]>}
 */
async function captureDirectorySnapshot(path, causeRef) {
  const root = parsePath(path).root;
  let current = root;
  /** @type {DirectoryIdentity[]} */
  const entries = [];
  entries.push(await readDirectoryIdentity(current, causeRef));
  for (const component of path.slice(root.length).split(sep).filter(Boolean)) {
    current = join(current, component);
    entries.push(await readDirectoryIdentity(current, causeRef));
  }
  let canonical;
  try {
    canonical = await fs.realpath(path);
  } catch {
    fail("ENTRYPOINT_SCRATCH_INVALID", causeRef);
  }
  if (canonical !== path) {
    fail("ENTRYPOINT_SCRATCH_INVALID", causeRef);
  }
  return entries;
}

/**
 * @param {readonly DirectoryIdentity[]} snapshot
 * @param {EntrypointCauseRef} causeRef
 * @returns {Promise<void>}
 */
async function verifyDirectorySnapshot(snapshot, causeRef) {
  if (snapshot.length === 0) fail("ENTRYPOINT_SCRATCH_INVALID", causeRef);
  /** @type {DirectoryIdentity[]} */
  const observed = [];
  for (const entry of snapshot) {
    observed.push(await readDirectoryIdentity(entry.path, causeRef));
  }
  const leaf = snapshot[snapshot.length - 1];
  if (leaf === undefined || !sameDirectorySnapshot(snapshot, observed)) {
    fail("ENTRYPOINT_SCRATCH_INVALID", causeRef);
  }
  let canonical;
  try {
    canonical = await fs.realpath(leaf.path);
  } catch {
    fail("ENTRYPOINT_SCRATCH_INVALID", causeRef);
  }
  if (canonical !== leaf.path) fail("ENTRYPOINT_SCRATCH_INVALID", causeRef);
}

/**
 * @param {string} path
 * @param {EntrypointCauseRef} causeRef
 * @returns {Promise<readonly DirectoryIdentity[]>}
 */
async function exactRealDirectory(path, causeRef) {
  if (
    typeof path !== "string" ||
    path.includes("\0") ||
    path.includes("\\") ||
    !isAbsolute(path) ||
    resolve(path) !== path
  ) {
    fail("ENTRYPOINT_SCRATCH_INVALID", causeRef);
  }
  return captureDirectorySnapshot(path, causeRef);
}

/** @param {Readonly<EntrypointPlan>} plan @returns {readonly Readonly<{ path: string; digest: string; specifier: string; bytes: Uint8Array }>[] } */
function generatedFiles(plan) {
  const header = generationHeader(plan.generationIdentityDigest);
  const hasAppData = plan.entries.some((entry) => entry.specifier === APP_DATA_SPECIFIER && entry.state === "implemented");
  const hasM3 = plan.entries.some((entry) => entry.specifier === AGENT_SPECIFIER && entry.state === "implemented");
  const hasTesting = plan.entries.some((entry) => entry.specifier === TESTING_SPECIFIER && entry.state === "implemented");
  const hasHostTauri = plan.entries.some((entry) => entry.specifier === HOST_TAURI_SPECIFIER && entry.state === "implemented");
  return plan.entries
    .map((entry) => ({
      path: entry.generatedSourcePath,
      digest: entry.generatedSourceDigest,
      specifier: entry.specifier,
      bytes: encoder.encode(`${header}${generatedPayload(entry.specifier, hasAppData, hasM3, hasTesting, hasHostTauri)}`),
    }))
    .sort((left, right) => compareCodeUnits(left.path, right.path));
}

/** @param {readonly Readonly<{ path: string }>[] } files @returns {readonly string[]} */
function expectedDirectories(files) {
  const directories = new Set();
  for (const file of files) {
    let current = dirname(file.path);
    while (current !== ".") {
      directories.add(current.replaceAll("\\", "/"));
      current = dirname(current);
    }
  }
  return [...directories].sort(compareCodeUnits);
}

/**
 * @typedef {{ readonly path: string; readonly dev: bigint; readonly ino: bigint; readonly mode: bigint; readonly kind: "directory" | "file"; readonly size: bigint }} TreeIdentity
 */

/**
 * @param {string} path
 * @param {"directory" | "file"} kind
 * @returns {Promise<TreeIdentity | undefined>}
 */
async function readTreeIdentity(path, kind) {
  try {
    const entry = await fs.lstat(path, { bigint: true });
    if (
      entry.isSymbolicLink() ||
      (kind === "directory" && !entry.isDirectory()) ||
      (kind === "file" && !entry.isFile())
    ) {
      return undefined;
    }
    return {
      path,
      dev: entry.dev,
      ino: entry.ino,
      mode: entry.mode,
      kind,
      size: entry.size,
    };
  } catch {
    return undefined;
  }
}

/** @param {readonly TreeIdentity[]} identities @returns {Promise<boolean>} */
async function verifyTreeIdentities(identities) {
  for (const identity of identities) {
    const observed = await readTreeIdentity(identity.path, identity.kind);
    if (
      observed === undefined ||
      observed.dev !== identity.dev ||
      observed.ino !== identity.ino ||
      observed.mode !== identity.mode ||
      observed.kind !== identity.kind ||
      (identity.kind === "file" && observed.size !== identity.size)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * @param {readonly Readonly<{ path: string }>[] } files
 * @returns {Readonly<Record<string, readonly string[]>>}
 */
function expectedTreeChildren(files) {
  /** @type {Record<string, string[]>} */
  const children = Object.create(null);
  /** @param {string} parent @param {string} child */
  const append = (parent, child) => {
    if (children[parent] === undefined) children[parent] = [];
    children[parent].push(child);
  };
  for (const directory of expectedDirectories(files)) {
    const parent = dirname(directory);
    append(parent === "." ? "" : parent, basename(directory));
  }
  for (const file of files) {
    append(dirname(file.path), basename(file.path));
  }
  for (const names of Object.values(children)) names.sort(compareCodeUnits);
  return children;
}

/**
 * @typedef {{ readonly kind: "same" | "foreign"; readonly identityDigest: string }} GenerationTreeVerdict
 */
/**
 * @param {string} targetRoot
 * @param {Readonly<EntrypointPlan>} plan
 * @param {"initial" | "stage" | "post-commit" | "rename-loser"} phase
 * @returns {Promise<GenerationTreeVerdict>}
 */
async function inspectGenerationTree(targetRoot, plan, phase) {
  /** @returns {never} */
  const malformed = () => {
    if (phase === "stage" || phase === "post-commit") {
      fail("ENTRYPOINT_EMIT_FAILED", phase === "stage" ? "entrypoint-stage" : "entrypoint-target");
    }
    fail("ENTRYPOINT_SCRATCH_INVALID", "entrypoint-target");
  };
  try {
    const files = generatedFiles(plan);
    const directories = [...expectedDirectories(files)]
      .sort((left, right) => left.split("/").length - right.split("/").length || compareCodeUnits(left, right));
    const expectedChildren = expectedTreeChildren(files);
    /** @type {TreeIdentity[]} */
    const identities = [];
    /** @type {Record<string, Uint8Array>} */
    const bytesByPath = Object.create(null);

    /** @param {string} absolute @param {string} relativePath */
    const inspectDirectory = async (absolute, relativePath) => {
      const identity = await readTreeIdentity(absolute, "directory");
      if (identity === undefined) malformed();
      identities.push(identity);
      let names;
      try {
        names = await fs.readdir(absolute);
      } catch {
        malformed();
      }
      names.sort(compareCodeUnits);
      const expected = expectedChildren[relativePath] ?? [];
      if (
        names.length !== expected.length ||
        names.some((name, index) => name !== expected[index])
      ) {
        malformed();
      }
    };

    await inspectDirectory(targetRoot, "");
    for (const directory of directories) {
      await inspectDirectory(join(targetRoot, directory), directory);
    }

    /** @type {string | undefined} */
    let observedIdentity;
    for (const file of files) {
      const absolute = join(targetRoot, file.path);
      const identity = await readTreeIdentity(absolute, "file");
      if (identity === undefined || identity.size !== BigInt(file.bytes.byteLength)) {
        // This bound deliberately precedes readFile: malformed external
        // scratch content must never cause an unbounded target-body read.
        malformed();
      }
      identities.push(identity);
      let bytes;
      try {
        bytes = new Uint8Array(await fs.readFile(absolute));
      } catch {
        malformed();
      }
      if (bytes.byteLength !== file.bytes.byteLength) malformed();
      bytesByPath[file.path] = bytes;
      let text;
      try {
        text = fatalDecoder.decode(bytes);
      } catch {
        malformed();
      }
      const match = text.match(GENERATED_HEADER_PATTERN);
      if (!match || match.index !== 0 || match[1] === undefined) malformed();
      const identityDigest = match[1];
      if (observedIdentity === undefined) observedIdentity = identityDigest;
      else if (observedIdentity !== identityDigest) malformed();
      if (text.slice(match[0].length) !== generatedPayload(
        file.specifier,
        plan.entries.some((entry) => entry.specifier === APP_DATA_SPECIFIER && entry.state === "implemented"),
        plan.entries.some((entry) => entry.specifier === AGENT_SPECIFIER && entry.state === "implemented"),
        plan.entries.some((entry) => entry.specifier === TESTING_SPECIFIER && entry.state === "implemented"),
        plan.entries.some((entry) => entry.specifier === HOST_TAURI_SPECIFIER && entry.state === "implemented"),
      )) malformed();
    }
    if (observedIdentity === undefined || !(await verifyTreeIdentities(identities))) malformed();
    if (observedIdentity !== plan.generationIdentityDigest) {
      if (phase === "stage" || phase === "post-commit") {
        fail("ENTRYPOINT_EMIT_FAILED", phase === "stage" ? "entrypoint-stage" : "entrypoint-target");
      }
      return { kind: "foreign", identityDigest: observedIdentity };
    }
    for (const file of files) {
      const bytes = bytesByPath[file.path];
      if (bytes === undefined || sha256(bytes) !== file.digest) malformed();
    }
    return { kind: "same", identityDigest: observedIdentity };
  } catch (error) {
    if (isEntrypointGenerationError(error)) throw error;
    malformed();
  }
}

/** @param {Readonly<EntrypointPlan>} plan @param {"emitted" | "no_op"} outcome @returns {Readonly<EntrypointEmissionReceipt>} */
function createReceipt(plan, outcome) {
  const files = generatedFiles(plan).map((file) => ({ path: file.path, digest: file.digest }));
  const fileSetDigest = taggedDigest("prologue-entrypoint-file-set-v1", files);
  const withoutDigest = {
    schemaVersion: /** @type {const} */ (1),
    status: /** @type {const} */ ("passed"),
    outcome,
    generationIdentityDigest: plan.generationIdentityDigest,
    planDigest: plan.planDigest,
    entrypointRoot: /** @type {const} */ ("entrypoints"),
    files,
    fileSetDigest,
  };
  return deepFreeze({
    ...withoutDigest,
    receiptDigest: taggedDigest("prologue-entrypoint-emission-receipt-v1", withoutDigest),
  });
}

/**
 * @param {Readonly<EntrypointEmitInput>["abort"]} abort
 * @returns {void}
 */
function checkAbort(abort) {
  try {
    if (abort?.signal.aborted === true) fail(abort.code, "entrypoint-stage");
  } catch (error) {
    if (isEntrypointGenerationError(error)) throw error;
    fail("ENTRYPOINT_INPUT_INVALID", "plan");
  }
}

/** @param {unknown} value @returns {boolean} */
function isEnoent(value) {
  try {
    return typeof value === "object" && value !== null &&
      Reflect.get(value, "code") === "ENOENT";
  } catch {
    return false;
  }
}

/** @param {string} stageRoot @returns {Promise<void>} */
async function cleanupStage(stageRoot) {
  try {
    await fs.rm(stageRoot, { force: false, recursive: true });
  } catch (error) {
    if (!isEnoent(error)) {
      fail("ENTRYPOINT_CLEANUP_FAILED", "cleanup");
    }
  }
  try {
    await fs.lstat(stageRoot);
  } catch (error) {
    if (isEnoent(error)) return;
    fail("ENTRYPOINT_CLEANUP_FAILED", "cleanup");
  }
  fail("ENTRYPOINT_CLEANUP_FAILED", "cleanup");
}

/** @param {string} directory @param {Readonly<EntrypointEmitInput>["abort"]} abort @returns {Promise<void>} */
async function syncDirectory(directory, abort) {
  checkAbort(abort);
  let handle;
  try {
    handle = await fs.open(directory, "r");
    checkAbort(abort);
    await handle.sync();
    await handle.close();
    handle = undefined;
  } finally {
    if (handle !== undefined) {
      try {
        await handle.close();
      } catch {
        // The enclosing emission path normalizes the original I/O failure.
      }
    }
  }
}

/**
 * @param {Readonly<EntrypointEmitInput>} input
 * @returns {Promise<Readonly<EntrypointEmissionReceipt>>}
 */
async function emitEntrypointsUnchecked(input) {
  let hasAbort = false;
  if (!isPlainObject(input)) fail("ENTRYPOINT_INPUT_INVALID", "plan");
  try {
    hasAbort = Reflect.ownKeys(input).includes("abort");
  } catch {
    fail("ENTRYPOINT_INPUT_INVALID", "plan");
  }
  const inputRecord = closedRecord(
    input,
    hasAbort
      ? ["plan", "repositoryRoot", "scratchRoot", "abort"]
      : ["plan", "repositoryRoot", "scratchRoot"],
    "ENTRYPOINT_INPUT_INVALID",
    "plan",
  );
  const plan = validateAndCopyPlan(inputRecord.plan);
  if (typeof inputRecord.repositoryRoot !== "string" || typeof inputRecord.scratchRoot !== "string") {
    fail("ENTRYPOINT_SCRATCH_INVALID", "scratch");
  }
  /** @type {Readonly<EntrypointEmitInput>["abort"]} */
  let abort;
  if ("abort" in inputRecord) {
    const abortRecord = closedRecord(
      inputRecord.abort,
      ["signal", "code"],
      "ENTRYPOINT_INPUT_INVALID",
      "plan",
    );
    let validAbort = false;
    try {
      validAbort = abortRecord.signal instanceof AbortSignal &&
        (abortRecord.code === "ENTRYPOINT_EMIT_CANCELLED" || abortRecord.code === "ENTRYPOINT_EMIT_TIMEOUT");
    } catch {
      validAbort = false;
    }
    if (!validAbort) {
      fail("ENTRYPOINT_INPUT_INVALID", "plan");
    }
    abort = /** @type {const} */ ({
      signal: /** @type {AbortSignal} */ (abortRecord.signal),
      code: /** @type {"ENTRYPOINT_EMIT_CANCELLED" | "ENTRYPOINT_EMIT_TIMEOUT"} */ (abortRecord.code),
    });
  }

  const cwd = process.cwd();
  const repositoryRoot = inputRecord.repositoryRoot;
  const repositorySnapshot = await exactRealDirectory(repositoryRoot, "cwd");
  let cwdReal;
  try {
    cwdReal = await fs.realpath(cwd);
  } catch {
    fail("ENTRYPOINT_SCRATCH_INVALID", "cwd");
  }
  if (cwd !== cwdReal || repositoryRoot !== cwdReal) {
    fail("ENTRYPOINT_SCRATCH_INVALID", "cwd");
  }
  const scratchRoot = inputRecord.scratchRoot;
  const scratchSnapshot = await exactRealDirectory(scratchRoot, "scratch");
  if (containsPath(repositoryRoot, scratchRoot) || containsPath(scratchRoot, repositoryRoot)) {
    fail("ENTRYPOINT_SCRATCH_INVALID", "scratch");
  }
  let canonicalTemp;
  try {
    canonicalTemp = await fs.realpath(tmpdir());
  } catch {
    fail("ENTRYPOINT_SCRATCH_INVALID", "scratch");
  }
  if (
    dirname(scratchRoot) !== canonicalTemp ||
    !basename(scratchRoot).startsWith("prologue-entrypoints-") ||
    basename(scratchRoot).length <= "prologue-entrypoints-".length
  ) {
    fail("ENTRYPOINT_SCRATCH_INVALID", "scratch");
  }

  await verifyDirectorySnapshot(repositorySnapshot, "cwd");
  await verifyDirectorySnapshot(scratchSnapshot, "scratch");
  let initialEntries;
  try {
    initialEntries = await fs.readdir(scratchRoot);
  } catch {
    fail("ENTRYPOINT_SCRATCH_INVALID", "scratch");
  }
  initialEntries.sort(compareCodeUnits);
  const targetRoot = join(scratchRoot, "entrypoints");
  if (initialEntries.length === 1 && initialEntries[0] === "entrypoints") {
    await verifyDirectorySnapshot(repositorySnapshot, "cwd");
    await verifyDirectorySnapshot(scratchSnapshot, "scratch");
    const verdict = await inspectGenerationTree(targetRoot, plan, "initial");
    await verifyDirectorySnapshot(repositorySnapshot, "cwd");
    await verifyDirectorySnapshot(scratchSnapshot, "scratch");
    if (verdict.kind === "foreign") {
      fail("ENTRYPOINT_EMIT_CONFLICT", "entrypoint-target");
    }
    return createReceipt(plan, "no_op");
  }
  if (initialEntries.length !== 0) fail("ENTRYPOINT_SCRATCH_INVALID", "scratch");

  checkAbort(abort);
  await verifyDirectorySnapshot(repositorySnapshot, "cwd");
  await verifyDirectorySnapshot(scratchSnapshot, "scratch");
  /** @type {string | undefined} */
  let stageRoot;
  try {
    stageRoot = await fs.mkdtemp(join(scratchRoot, ".entrypoints-stage-"));
  } catch {
    fail("ENTRYPOINT_EMIT_FAILED", "entrypoint-stage");
  }
  let committed = false;
  try {
    const files = generatedFiles(plan);
    for (const file of files) {
      const target = join(stageRoot, file.path);
      checkAbort(abort);
      await verifyDirectorySnapshot(repositorySnapshot, "cwd");
      await verifyDirectorySnapshot(scratchSnapshot, "scratch");
      await fs.mkdir(dirname(target), { mode: 0o700, recursive: true });
      checkAbort(abort);
      await verifyDirectorySnapshot(repositorySnapshot, "cwd");
      await verifyDirectorySnapshot(scratchSnapshot, "scratch");
      let handle;
      try {
        handle = await fs.open(target, "wx", 0o600);
        checkAbort(abort);
        await handle.writeFile(file.bytes);
        checkAbort(abort);
        await handle.sync();
        await handle.close();
        handle = undefined;
      } finally {
        if (handle !== undefined) {
          try {
            await handle.close();
          } catch {
            // Stage cleanup below remains the authority after a close failure.
          }
        }
      }
      await verifyDirectorySnapshot(repositorySnapshot, "cwd");
      await verifyDirectorySnapshot(scratchSnapshot, "scratch");
    }
    await inspectGenerationTree(stageRoot, plan, "stage");
    await verifyDirectorySnapshot(repositorySnapshot, "cwd");
    await verifyDirectorySnapshot(scratchSnapshot, "scratch");
    const directories = [...expectedDirectories(files)]
      .sort((left, right) => right.split("/").length - left.split("/").length || compareCodeUnits(left, right));
    for (const directory of directories) {
      await syncDirectory(join(stageRoot, directory), abort);
      await verifyDirectorySnapshot(repositorySnapshot, "cwd");
      await verifyDirectorySnapshot(scratchSnapshot, "scratch");
    }
    await syncDirectory(stageRoot, abort);
    checkAbort(abort);
    await verifyDirectorySnapshot(repositorySnapshot, "cwd");
    await verifyDirectorySnapshot(scratchSnapshot, "scratch");
    try {
      await fs.rename(stageRoot, targetRoot);
      committed = true;
      stageRoot = undefined;
    } catch {
      if (stageRoot === undefined) fail("ENTRYPOINT_EMIT_FAILED", "entrypoint-stage");
      await cleanupStage(stageRoot);
      stageRoot = undefined;
      await verifyDirectorySnapshot(repositorySnapshot, "cwd");
      await verifyDirectorySnapshot(scratchSnapshot, "scratch");
      let targetExists = true;
      try {
        await fs.lstat(targetRoot);
      } catch {
        targetExists = false;
      }
      if (!targetExists) fail("ENTRYPOINT_EMIT_FAILED", "entrypoint-stage");
      const verdict = await inspectGenerationTree(targetRoot, plan, "rename-loser");
      await verifyDirectorySnapshot(repositorySnapshot, "cwd");
      await verifyDirectorySnapshot(scratchSnapshot, "scratch");
      if (verdict.kind === "foreign") {
        fail("ENTRYPOINT_EMIT_CONFLICT", "entrypoint-target");
      }
      return createReceipt(plan, "no_op");
    }
    await syncDirectory(scratchRoot, undefined);
    await inspectGenerationTree(targetRoot, plan, "post-commit");
    await verifyDirectorySnapshot(repositorySnapshot, "cwd");
    await verifyDirectorySnapshot(scratchSnapshot, "scratch");
    return createReceipt(plan, "emitted");
  } catch (error) {
    if (!committed && stageRoot !== undefined) {
      await cleanupStage(stageRoot);
      stageRoot = undefined;
    }
    if (isEntrypointGenerationError(error)) throw error;
    fail("ENTRYPOINT_EMIT_FAILED", committed ? "entrypoint-target" : "entrypoint-stage");
  }
}

/**
 * @param {Readonly<EntrypointEmitInput>} input
 * @returns {Promise<Readonly<EntrypointEmissionReceipt>>}
 */
export async function emitEntrypoints(input) {
  try {
    return await emitEntrypointsUnchecked(input);
  } catch (error) {
    if (isEntrypointGenerationError(error)) throw error;
    fail("ENTRYPOINT_EMIT_FAILED", "entrypoint-stage");
  }
}

/**
 * @param {readonly string[]} argv
 * @returns {{ readonly json: boolean }}
 */
function parseCliArguments(argv) {
  if (argv.length === 1 && argv[0] === "--verify-only") return { json: false };
  if (argv.length === 2 && argv[0] === "--verify-only" && argv[1] === "--json") {
    return { json: true };
  }
  fail("ENTRYPOINT_INPUT_INVALID", "argv");
}

/**
 * @param {string} root
 * @param {string} relativePath
 * @param {EntrypointGenerationErrorCode} code
 * @param {EntrypointCauseRef} causeRef
 * @returns {Promise<Readonly<{
 *   bytes: Uint8Array;
 *   directorySnapshot: readonly DirectoryIdentity[];
 *   fileIdentity: TreeIdentity;
 * }>>}
 */
async function readCliInput(root, relativePath, code, causeRef) {
  const absolute = join(root, relativePath);
  try {
    const directorySnapshot = await captureDirectorySnapshot(dirname(absolute), causeRef);
    const fileIdentity = await readTreeIdentity(absolute, "file");
    if (fileIdentity === undefined || fileIdentity.size > BigInt(MAX_INPUT_BYTES)) {
      fail(code, causeRef);
    }
    const bytes = await fs.readFile(absolute);
    if (bytes.byteLength > MAX_INPUT_BYTES) fail(code, causeRef);
    const after = await readTreeIdentity(absolute, "file");
    await verifyDirectorySnapshot(directorySnapshot, causeRef);
    if (
      after === undefined ||
      after.dev !== fileIdentity.dev ||
      after.ino !== fileIdentity.ino ||
      after.mode !== fileIdentity.mode ||
      after.size !== fileIdentity.size
    ) {
      fail(code, causeRef);
    }
    return Object.freeze({
      bytes: new Uint8Array(bytes),
      directorySnapshot,
      fileIdentity,
    });
  } catch {
    fail(code, causeRef);
  }
}

/** @param {Uint8Array} left @param {Uint8Array} right @returns {boolean} */
function equalBytes(left, right) {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

/**
 * @param {Readonly<{ bytes: Uint8Array; directorySnapshot: readonly DirectoryIdentity[]; fileIdentity: TreeIdentity }>} left
 * @param {Readonly<{ bytes: Uint8Array; directorySnapshot: readonly DirectoryIdentity[]; fileIdentity: TreeIdentity }>} right
 * @returns {boolean}
 */
function sameCliRead(left, right) {
  return equalBytes(left.bytes, right.bytes) &&
    sameDirectorySnapshot(left.directorySnapshot, right.directorySnapshot) &&
    left.fileIdentity.path === right.fileIdentity.path &&
    left.fileIdentity.dev === right.fileIdentity.dev &&
    left.fileIdentity.ino === right.fileIdentity.ino &&
    left.fileIdentity.mode === right.fileIdentity.mode &&
    left.fileIdentity.size === right.fileIdentity.size;
}

/** @returns {Promise<void>} */
async function runCli() {
  const options = parseCliArguments(process.argv.slice(2));
  const configuredRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const cwd = process.cwd();
  let configuredReal;
  let cwdReal;
  let configuredSnapshot;
  let cwdSnapshot;
  try {
    configuredReal = await fs.realpath(configuredRoot);
    cwdReal = await fs.realpath(cwd);
    configuredSnapshot = await exactRealDirectory(configuredRoot, "cwd");
    cwdSnapshot = await exactRealDirectory(cwd, "cwd");
  } catch {
    fail("ENTRYPOINT_INPUT_INVALID", "cwd");
  }
  if (configuredRoot !== configuredReal || cwd !== cwdReal || configuredReal !== cwdReal) {
    fail("ENTRYPOINT_INPUT_INVALID", "cwd");
  }
  const manifest = await readCliInput(
    configuredReal,
    "packages/sdk/test/fixtures/item-01/export-manifest.v2.json",
    "ENTRYPOINT_MANIFEST_INVALID",
    "export-manifest",
  );
  const packageManifest = await readCliInput(
    configuredReal,
    "packages/sdk/package.json",
    "ENTRYPOINT_PACKAGE_METADATA_INVALID",
    "package-manifest",
  );
  const packageInfo = await readCliInput(
    configuredReal,
    "packages/sdk/src/package-info.ts",
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "package-info",
  );
  const functionP0 = await readCliInput(
    configuredReal,
    FUNCTION_P0_PATH,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const modelP0 = await readCliInput(
    configuredReal,
    MODEL_P0_PATH,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const sessionP0 = await readCliInput(
    configuredReal,
    SESSION_P0_PATH,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const appDataP0 = await readCliInput(
    configuredReal,
    APP_DATA_P0_PATH,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const agentP0 = await readCliInput(
    configuredReal,
    AGENT_P0_PATH,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const toolP0 = await readCliInput(
    configuredReal,
    TOOL_P0_PATH,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const permissionsP0 = await readCliInput(
    configuredReal,
    PERMISSIONS_P0_PATH,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const testingP0 = await readCliInput(
    configuredReal,
    TESTING_P0_PATH,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const hostTauriP0 = await readCliInput(
    configuredReal,
    HOST_TAURI_VALUE_PATH,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const plan = createEntrypointPlan({
    exportManifestBytes: manifest.bytes,
    packageManifestBytes: packageManifest.bytes,
    sourceBindings: [
      {
        specifier: PACKAGE_NAME,
        ownerItem: "ITEM-01",
        path: "packages/sdk/src/package-info.ts",
        sourceBytes: packageInfo.bytes,
      },
      {
        specifier: FUNCTION_SPECIFIER,
        ownerItem: "ITEM-05",
        path: FUNCTION_P0_PATH,
        sourceBytes: functionP0.bytes,
      },
      {
        specifier: MODEL_SPECIFIER,
        ownerItem: "ITEM-03",
        path: MODEL_P0_PATH,
        sourceBytes: modelP0.bytes,
      },
      {
        specifier: SESSION_SPECIFIER,
        ownerItem: "ITEM-04",
        path: SESSION_P0_PATH,
        sourceBytes: sessionP0.bytes,
      },
      {
        specifier: APP_DATA_SPECIFIER,
        ownerItem: "ITEM-27",
        path: APP_DATA_P0_PATH,
        sourceBytes: appDataP0.bytes,
      },
      {
        specifier: AGENT_SPECIFIER,
        ownerItem: "ITEM-08",
        path: AGENT_P0_PATH,
        sourceBytes: agentP0.bytes,
      },
      {
        specifier: TOOL_SPECIFIER,
        ownerItem: "ITEM-14",
        path: TOOL_P0_PATH,
        sourceBytes: toolP0.bytes,
      },
      {
        specifier: PERMISSIONS_SPECIFIER,
        ownerItem: "ITEM-12",
        path: PERMISSIONS_P0_PATH,
        sourceBytes: permissionsP0.bytes,
      },
      {
        specifier: TESTING_SPECIFIER,
        ownerItem: "ITEM-01",
        path: TESTING_P0_PATH,
        sourceBytes: testingP0.bytes,
      },
      {
        specifier: HOST_TAURI_SPECIFIER,
        ownerItem: "ITEM-01",
        path: HOST_TAURI_VALUE_PATH,
        sourceBytes: hostTauriP0.bytes,
      },
    ],
  });
  const manifestAfter = await readCliInput(
    configuredReal,
    "packages/sdk/test/fixtures/item-01/export-manifest.v2.json",
    "ENTRYPOINT_MANIFEST_INVALID",
    "export-manifest",
  );
  const packageAfter = await readCliInput(
    configuredReal,
    "packages/sdk/package.json",
    "ENTRYPOINT_PACKAGE_METADATA_INVALID",
    "package-manifest",
  );
  const packageInfoAfter = await readCliInput(
    configuredReal,
    "packages/sdk/src/package-info.ts",
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "package-info",
  );
  const functionP0After = await readCliInput(
    configuredReal,
    FUNCTION_P0_PATH,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const modelP0After = await readCliInput(
    configuredReal,
    MODEL_P0_PATH,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const sessionP0After = await readCliInput(
    configuredReal,
    SESSION_P0_PATH,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const appDataP0After = await readCliInput(
    configuredReal,
    APP_DATA_P0_PATH,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const agentP0After = await readCliInput(
    configuredReal,
    AGENT_P0_PATH,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const toolP0After = await readCliInput(
    configuredReal,
    TOOL_P0_PATH,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const permissionsP0After = await readCliInput(
    configuredReal,
    PERMISSIONS_P0_PATH,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const testingP0After = await readCliInput(
    configuredReal,
    TESTING_P0_PATH,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  const hostTauriP0After = await readCliInput(
    configuredReal,
    HOST_TAURI_VALUE_PATH,
    "ENTRYPOINT_SOURCE_BINDING_INVALID",
    "source-binding",
  );
  if (!sameCliRead(manifest, manifestAfter)) fail("ENTRYPOINT_MANIFEST_INVALID", "export-manifest");
  if (!sameCliRead(packageManifest, packageAfter)) {
    fail("ENTRYPOINT_PACKAGE_METADATA_INVALID", "package-manifest");
  }
  if (!sameCliRead(packageInfo, packageInfoAfter)) {
    fail("ENTRYPOINT_SOURCE_BINDING_INVALID", "package-info");
  }
  if (!sameCliRead(functionP0, functionP0After) || !sameCliRead(modelP0, modelP0After) || !sameCliRead(sessionP0, sessionP0After) || !sameCliRead(appDataP0, appDataP0After) || !sameCliRead(agentP0, agentP0After) || !sameCliRead(toolP0, toolP0After) || !sameCliRead(permissionsP0, permissionsP0After) || !sameCliRead(testingP0, testingP0After) || !sameCliRead(hostTauriP0, hostTauriP0After)) {
    fail("ENTRYPOINT_SOURCE_BINDING_INVALID", "source-binding");
  }
  if (configuredSnapshot === undefined || cwdSnapshot === undefined) {
    fail("ENTRYPOINT_INPUT_INVALID", "cwd");
  }
  try {
    await verifyDirectorySnapshot(configuredSnapshot, "cwd");
    await verifyDirectorySnapshot(cwdSnapshot, "cwd");
  } catch {
    fail("ENTRYPOINT_INPUT_INVALID", "cwd");
  }
  process.stdout.write(options.json ? `${canonicalJson(plan)}\n` : "ENTRYPOINT_PLAN_VALID\n");
}

if (
  process.argv[1] !== undefined &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  void runCli().catch((error) => {
    const code = error instanceof EntrypointGenerationError
      ? error.code
      : "ENTRYPOINT_INPUT_INVALID";
    process.stderr.write(`${code}\n`);
    process.exitCode = 1;
  });
}
