import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import { encodeCanonicalJsonValueV1 } from "../../kernel/canonical-json.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import { sha256Digest } from "../../kernel/sha256.js";
import {
  AGENT_BUDGET_DECLARED_ORDER,
  AGENT_BUDGET_REQUIRED_ORDER,
  agentBudgetBounds,
  agentBudgetHostExceeded,
  agentBudgetViolatedLimit,
  type AgentBudget,
  type AgentBudgetDimension,
} from "./budget.js";
import {
  isAgentExecutionMode,
  isRefinementMode,
  type AgentExecutionMode,
  type RefinementMode,
} from "./execution-mode.js";

export type { AgentBudget, AgentBudgetDimension } from "./budget.js";
export type { AgentExecutionMode, RefinementMode } from "./execution-mode.js";

export type TextOrResourceInput =
  | { kind: "text"; text: string }
  | { kind: "resource"; ref: ExactRef<"result-resource"> };

export type ModelResolutionRequest =
  | { kind: "exact"; modelRef: ExactRef<"model"> }
  | { kind: "purpose"; purpose: string };

export interface AgentPermissionProfileRequest {
  schemaVersion: 1;
  posture: "strict" | "auto" | "dangerous";
  ruleSetRefs: readonly ExactRef<"permission-rule-set">[];
}

export type MemoryScope = "owner" | "app" | "character" | "session";
export type MemoryWritePolicy = "none" | "session" | "character" | "app";

export interface MemoryRunPolicy {
  schemaVersion: 1;
  inject: boolean;
  scopes?: readonly MemoryScope[];
  writePolicy?: MemoryWritePolicy;
}

export interface PreparedSkillIntent {
  schemaVersion: 1;
  kind: "skill";
  intentRef: ExactRef<"skill-intent">;
  implementationRef: ExactRef<"skill">;
  canonicalArgsHash: `sha256:${string}`;
  expiresAt: string;
}

export interface AgentStartInput {
  schemaVersion: 1;
  sessionRef: ExactRef<"session">;
  idempotencyKey: string;
  prompt: TextOrResourceInput;
  characterRef?: ExactRef<"character">;
  collaboratorCharacterRefs?: readonly ExactRef<"character">[];
  modelResolution?: ModelResolutionRequest;
  skillRefs?: readonly ExactRef<"skill">[];
  skillIntents?: readonly PreparedSkillIntent[];
  toolAllowlist?: readonly ExactRef<"tool">[];
  toolDenylist?: readonly ExactRef<"tool">[];
  mcpServerRefs?: readonly ExactRef<"mcp-server">[];
  memory?: MemoryRunPolicy;
  artifactRefs?: readonly ExactRef<"artifact">[];
  contextSourceRefs?: readonly ExactRef<"context-source">[];
  mode?: AgentExecutionMode;
  refinement?: RefinementMode;
  permissionProfile?: AgentPermissionProfileRequest;
  budget?: AgentBudget;
}

export interface AgentContinueOverrides {
  modelResolution?: ModelResolutionRequest;
  mode?: AgentExecutionMode;
  modeTransitionReceiptRef?: ExactRef<"mode-transition-receipt">;
  skillRefs?: readonly ExactRef<"skill">[];
  toolAllowlist?: readonly ExactRef<"tool">[];
  toolDenylist?: readonly ExactRef<"tool">[];
  mcpServerRefs?: readonly ExactRef<"mcp-server">[];
  memory?: MemoryRunPolicy;
  contextSourceRefs?: readonly ExactRef<"context-source">[];
  budgetCeiling?: AgentBudget;
}

export interface AgentContinueInput {
  schemaVersion: 1;
  runRef: ExactRef<"agent-run">;
  sessionRef: ExactRef<"session">;
  expectedRunRevision: number;
  turnIdempotencyKey: string;
  continuation:
    | { kind: "user-input"; prompt: TextOrResourceInput }
    | { kind: "committed-observations"; observationRefs: readonly ExactRef<"tool-observation">[] }
    | { kind: "retry-boundary"; failedTurnRef: ExactRef<"agent-turn"> };
  overrides?: AgentContinueOverrides;
}

export type CanonicalAgentStartCommandV1 = Readonly<AgentStartInput>;
export type CanonicalAgentContinueCommandV1 = Readonly<AgentContinueInput>;

export type AgentStartInputErrorCode =
  | "AGENT_INPUT_INVALID"
  | "OWNER_MISMATCH"
  | "BUDGET_INVALID"
  | "LIST_LIMIT_EXCEEDED"
  | "SESSION_REF_STALE"
  | "RUN_REF_STALE";

export type AgentStartInputReasonCode =
  | "forbidden_owner_key"
  | "forbidden_snapshot_key"
  | "unknown_key"
  | "missing_field"
  | "invalid_shape"
  | "invalid_value"
  | "invalid_ref"
  | "duplicate_ref"
  | "list_limit_exceeded"
  | "budget_out_of_range"
  | "budget_host_exceeded"
  | "expires_at_invalid"
  | "canonical_encode_failed"
  | "context_invalid"
  | "session_ref_stale"
  | "run_ref_stale";

export type AgentStartInputSafeContext = Readonly<{
  field: string;
  reasonCode: AgentStartInputReasonCode;
  limit?: number;
  refKind?: string;
  refId?: string;
  refRevision?: number;
}>;

export type AgentStartInputError = Readonly<{
  name: "AgentStartInputError";
  code: AgentStartInputErrorCode;
  category: "validation";
  retryable: false;
  recovery: "none";
  safeContext: AgentStartInputSafeContext;
}>;

export type AgentStartInputResultV1 =
  | Readonly<{
      status: "valid";
      value: CanonicalAgentStartCommandV1;
      inputFingerprint: `sha256:${string}`;
    }>
  | Readonly<{
      status: "invalid";
      error: AgentStartInputError;
    }>;

export type AgentContinueInputResultV1 =
  | Readonly<{
      status: "valid";
      value: CanonicalAgentContinueCommandV1;
      inputFingerprint: `sha256:${string}`;
    }>
  | Readonly<{
      status: "invalid";
      error: AgentStartInputError;
    }>;

const UTF8 = new TextEncoder();

const OWNER_FORBIDDEN = Object.freeze([
  "appId",
  "ownerSubjectId",
  "owner",
  "ownerScope",
  "principalId",
  "subjectId",
] as const);

const SNAPSHOT_FORBIDDEN = Object.freeze([
  "permissionSnapshotRef",
  "executionPermissionSnapshotRef",
  "currentSnapshotRef",
  "candidateSnapshotRef",
  "parentSnapshotRef",
  "compositionRef",
  "resolutionReceiptRef",
  "permissionSnapshotHash",
  "executionPermissionSnapshotHash",
  "effectivePermissionHash",
] as const);

const OWNER_FORBIDDEN_SET = new Set<string>(OWNER_FORBIDDEN);
const SNAPSHOT_FORBIDDEN_SET = new Set<string>(SNAPSHOT_FORBIDDEN);

const START_DECLARED = Object.freeze([
  "schemaVersion",
  "sessionRef",
  "idempotencyKey",
  "prompt",
  "characterRef",
  "collaboratorCharacterRefs",
  "modelResolution",
  "skillRefs",
  "skillIntents",
  "toolAllowlist",
  "toolDenylist",
  "mcpServerRefs",
  "memory",
  "artifactRefs",
  "contextSourceRefs",
  "mode",
  "refinement",
  "permissionProfile",
  "budget",
] as const);

const START_REQUIRED = Object.freeze([
  "schemaVersion",
  "sessionRef",
  "idempotencyKey",
  "prompt",
] as const);

const CONTINUE_DECLARED = Object.freeze([
  "schemaVersion",
  "runRef",
  "sessionRef",
  "expectedRunRevision",
  "turnIdempotencyKey",
  "continuation",
  "overrides",
] as const);

const CONTINUE_REQUIRED = Object.freeze([
  "schemaVersion",
  "runRef",
  "sessionRef",
  "expectedRunRevision",
  "turnIdempotencyKey",
  "continuation",
] as const);

const OVERRIDES_DECLARED = Object.freeze([
  "modelResolution",
  "mode",
  "modeTransitionReceiptRef",
  "skillRefs",
  "toolAllowlist",
  "toolDenylist",
  "mcpServerRefs",
  "memory",
  "contextSourceRefs",
  "budgetCeiling",
] as const);

const MEMORY_DECLARED = Object.freeze(["schemaVersion", "inject", "scopes", "writePolicy"] as const);
const MEMORY_REQUIRED = Object.freeze(["schemaVersion", "inject"] as const);
const PROFILE_DECLARED = Object.freeze(["schemaVersion", "posture", "ruleSetRefs"] as const);
const INTENT_DECLARED = Object.freeze([
  "schemaVersion",
  "kind",
  "intentRef",
  "implementationRef",
  "canonicalArgsHash",
  "expiresAt",
] as const);
const REF_DECLARED = Object.freeze(["kind", "id", "revision"] as const);
const CONTEXT_KEYS = Object.freeze(["schemaVersion", "owner", "hostLimits"] as const);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const HOST_LIMIT_KEYS = Object.freeze(["schemaVersion", "maxListLength", "budget"] as const);

const START_ALLOWLIST = new Set<string>(START_DECLARED);
const CONTINUE_ALLOWLIST = new Set<string>(CONTINUE_DECLARED);
const OVERRIDES_ALLOWLIST = new Set<string>(OVERRIDES_DECLARED);
const MEMORY_ALLOWLIST = new Set<string>(MEMORY_DECLARED);
const PROFILE_ALLOWLIST = new Set<string>(PROFILE_DECLARED);
const INTENT_ALLOWLIST = new Set<string>(INTENT_DECLARED);
const REF_ALLOWLIST = new Set<string>(REF_DECLARED);
const BUDGET_ALLOWLIST = new Set<string>(AGENT_BUDGET_DECLARED_ORDER);
const CONTEXT_ALLOWLIST = new Set<string>(CONTEXT_KEYS);
const OWNER_ALLOWLIST = new Set<string>(OWNER_KEYS);
const HOST_LIMIT_ALLOWLIST = new Set<string>(HOST_LIMIT_KEYS);

const PROMPT_TEXT_KEYS = Object.freeze(["kind", "text"] as const);
const PROMPT_RESOURCE_KEYS = Object.freeze(["kind", "ref"] as const);
const MODEL_EXACT_KEYS = Object.freeze(["kind", "modelRef"] as const);
const MODEL_PURPOSE_KEYS = Object.freeze(["kind", "purpose"] as const);
const CONTINUATION_USER_KEYS = Object.freeze(["kind", "prompt"] as const);
const CONTINUATION_OBS_KEYS = Object.freeze(["kind", "observationRefs"] as const);
const CONTINUATION_RETRY_KEYS = Object.freeze(["kind", "failedTurnRef"] as const);

const APP_ID_PATTERN = /^[a-z0-9]+(?:[._:-][a-z0-9]+)*$/;
const OWNER_SUBJECT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const PURPOSE_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/;
const ARGS_HASH_PATTERN = /^sha256:[0-9a-f]{64}$/;
const EXPIRES_AT_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/;
const FIELD_PATTERN = /^\/(input|context)(\/[^/]+)*$/;
const REF_KIND_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REF_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;

const ERROR_CODES = Object.freeze([
  "AGENT_INPUT_INVALID",
  "OWNER_MISMATCH",
  "BUDGET_INVALID",
  "LIST_LIMIT_EXCEEDED",
  "SESSION_REF_STALE",
  "RUN_REF_STALE",
] as const satisfies readonly AgentStartInputErrorCode[]);

const REASONS_BY_CODE: Readonly<Record<AgentStartInputErrorCode, readonly AgentStartInputReasonCode[]>> = Object.freeze({
  OWNER_MISMATCH: Object.freeze(["forbidden_owner_key"] as const),
  LIST_LIMIT_EXCEEDED: Object.freeze(["list_limit_exceeded"] as const),
  BUDGET_INVALID: Object.freeze(["budget_out_of_range", "budget_host_exceeded"] as const),
  SESSION_REF_STALE: Object.freeze(["session_ref_stale"] as const),
  RUN_REF_STALE: Object.freeze(["run_ref_stale"] as const),
  AGENT_INPUT_INVALID: Object.freeze([
    "forbidden_snapshot_key",
    "unknown_key",
    "missing_field",
    "invalid_shape",
    "invalid_value",
    "invalid_ref",
    "duplicate_ref",
    "expires_at_invalid",
    "canonical_encode_failed",
    "context_invalid",
  ] as const),
});

const FACTORY_KEYS = new Set(["code", "field", "reasonCode", "limit", "refKind", "refId", "refRevision"]);
const LIMIT_REASONS = new Set<AgentStartInputReasonCode>([
  "list_limit_exceeded",
  "budget_out_of_range",
  "budget_host_exceeded",
]);
const OPTIONAL_LIMIT_REASONS = new Set<AgentStartInputReasonCode>(["invalid_value", "context_invalid"]);
const MEMORY_SCOPES = Object.freeze(["owner", "app", "character", "session"] as const);

const FINGERPRINT_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

const START_FINGERPRINT_PREFIX = "prologue-agent-start-input-v1\0";
const CONTINUE_FINGERPRINT_PREFIX = "prologue-agent-continue-input-v1\0";
const DEFAULT_LIST_CEILING = 64;
const MAX_REVISION = 2_147_483_647;
const MAX_TEXT_BYTES = 65536;
const MAX_PURPOSE_BYTES = 64;
const MAX_IDEMPOTENCY_BYTES = 256;
const MAX_APP_ID_BYTES = 128;

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

type DecodedHostBudget = Readonly<{
  maxIterations: number;
  maxInputTokens: number;
  maxOutputTokens: number;
  maxCostMicrounits?: number;
  wallTimeMs: number;
}>;

type DecodedContext = Readonly<{
  owner: OwnerScope;
  maxListLength: number;
  hostBudget: DecodedHostBudget | undefined;
}>;

type Tree = "input" | "context";

class DecodeFailure {
  readonly error: AgentStartInputError;

  constructor(error: AgentStartInputError) {
    this.error = error;
  }
}

function utf8ByteLength(value: string): number {
  return UTF8.encode(value).byteLength;
}

function hasNulOrUnpairedSurrogate(value: string): boolean {
  if (value.includes("\u0000")) return true;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function minUtf16(keys: readonly string[]): string | undefined {
  let best: string | undefined;
  for (const key of keys) {
    if (best === undefined || key < best) best = key;
  }
  return best;
}

function escapePointerToken(token: string): string {
  return token.replace(/~/g, "~0").replace(/\//g, "~1");
}

function childPointer(parent: string, token: string): string {
  return `${parent}/${escapePointerToken(token)}`;
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedObject(value: unknown): ClosedObject | undefined {
  try {
    if (typeof value !== "object" || value === null) return undefined;
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const ownKeys = Reflect.ownKeys(value);
    const keys: string[] = [];
    const values = new Map<string, unknown>();
    for (const key of ownKeys) {
      if (typeof key !== "string") return undefined;
      const descriptor = Reflect.getOwnPropertyDescriptor(value, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      keys.push(key);
      values.set(key, descriptor.value);
    }
    return { keys, values };
  } catch {
    return undefined;
  }
}

function readClosedArray(value: unknown): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return undefined;
    const lengthDescriptor = Reflect.getOwnPropertyDescriptor(value, "length");
    if (
      lengthDescriptor === undefined ||
      !isDataDescriptor(lengthDescriptor) ||
      typeof lengthDescriptor.value !== "number" ||
      !Number.isSafeInteger(lengthDescriptor.value) ||
      lengthDescriptor.value < 0
    ) {
      return undefined;
    }
    const length = lengthDescriptor.value;
    const ownKeys = Reflect.ownKeys(value);
    if (ownKeys.length !== length + 1) return undefined;
    const expected = new Set<string>(["length"]);
    for (let index = 0; index < length; index += 1) {
      expected.add(String(index));
    }
    for (const key of ownKeys) {
      if (typeof key !== "string" || !expected.has(key)) return undefined;
    }
    const items: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Reflect.getOwnPropertyDescriptor(value, String(index));
      if (descriptor === undefined || !isDataDescriptor(descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      items.push(descriptor.value);
    }
    return items;
  } catch {
    return undefined;
  }
}

function isErrorCode(value: unknown): value is AgentStartInputErrorCode {
  return typeof value === "string" && (ERROR_CODES as readonly string[]).includes(value);
}

function isReasonCode(value: unknown): value is AgentStartInputReasonCode {
  for (const reasons of Object.values(REASONS_BY_CODE)) {
    if ((reasons as readonly string[]).includes(value as string)) return true;
  }
  return false;
}

function isSafeKind(value: unknown): value is string {
  return typeof value === "string" && utf8ByteLength(value) >= 1 && utf8ByteLength(value) <= 64 &&
    REF_KIND_PATTERN.test(value);
}

function isSafeId(value: unknown): value is string {
  return typeof value === "string" && utf8ByteLength(value) >= 1 && utf8ByteLength(value) <= 256 &&
    REF_ID_PATTERN.test(value);
}

function isSafeRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && !Object.is(value, -0) &&
    value >= 1 && value <= MAX_REVISION;
}

function isFiniteInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value) && !Object.is(value, -0);
}

function fallbackFactoryError(): AgentStartInputError {
  return Object.freeze({
    name: "AgentStartInputError",
    code: "AGENT_INPUT_INVALID",
    category: "validation",
    retryable: false,
    recovery: "none",
    safeContext: Object.freeze({
      field: "/input",
      reasonCode: "invalid_shape",
    }),
  });
}

function reasonAllowsCode(code: AgentStartInputErrorCode, reasonCode: AgentStartInputReasonCode): boolean {
  return (REASONS_BY_CODE[code] as readonly AgentStartInputReasonCode[]).includes(reasonCode);
}

export function createAgentStartInputError(input: unknown): AgentStartInputError {
  try {
    const object = readClosedObject(input);
    if (!object) return fallbackFactoryError();
    for (const key of object.keys) {
      if (!FACTORY_KEYS.has(key)) return fallbackFactoryError();
    }
    if (!object.values.has("code") || !object.values.has("field") || !object.values.has("reasonCode")) {
      return fallbackFactoryError();
    }
    const code = object.values.get("code");
    const field = object.values.get("field");
    const reasonCode = object.values.get("reasonCode");
    if (!isErrorCode(code) || !isReasonCode(reasonCode) || !reasonAllowsCode(code, reasonCode)) {
      return fallbackFactoryError();
    }
    if (
      typeof field !== "string" ||
      hasNulOrUnpairedSurrogate(field) ||
      utf8ByteLength(field) < 1 ||
      utf8ByteLength(field) > 256 ||
      !FIELD_PATTERN.test(field)
    ) {
      return fallbackFactoryError();
    }

    const hasLimit = object.values.has("limit");
    const hasRefKind = object.values.has("refKind");
    const hasRefId = object.values.has("refId");
    const hasRefRevision = object.values.has("refRevision");
    const limit = object.values.get("limit");
    const refKind = object.values.get("refKind");
    const refId = object.values.get("refId");
    const refRevision = object.values.get("refRevision");

    if (reasonCode === "duplicate_ref") {
      if (hasLimit || !hasRefKind || !hasRefId || !hasRefRevision) return fallbackFactoryError();
      if (!isSafeKind(refKind) || !isSafeId(refId) || !isSafeRevision(refRevision)) {
        return fallbackFactoryError();
      }
    } else if (hasRefKind || hasRefId || hasRefRevision) {
      return fallbackFactoryError();
    }

    if (reasonCode === "list_limit_exceeded") {
      if (!hasLimit || !Number.isSafeInteger(limit) || Object.is(limit, -0) || (limit as number) < 1) {
        return fallbackFactoryError();
      }
    } else if (reasonCode === "budget_out_of_range" || reasonCode === "budget_host_exceeded") {
      if (!hasLimit || !isFiniteInteger(limit)) return fallbackFactoryError();
    } else if (OPTIONAL_LIMIT_REASONS.has(reasonCode)) {
      if (hasLimit && !isFiniteInteger(limit)) return fallbackFactoryError();
    } else if (hasLimit) {
      return fallbackFactoryError();
    }

    const safeContext: {
      field: string;
      reasonCode: AgentStartInputReasonCode;
      limit?: number;
      refKind?: string;
      refId?: string;
      refRevision?: number;
    } = { field, reasonCode };
    if (hasLimit && (LIMIT_REASONS.has(reasonCode) || OPTIONAL_LIMIT_REASONS.has(reasonCode))) {
      safeContext.limit = limit as number;
    }
    if (reasonCode === "duplicate_ref") {
      safeContext.refKind = refKind as string;
      safeContext.refId = refId as string;
      safeContext.refRevision = refRevision as number;
    }
    return Object.freeze({
      name: "AgentStartInputError",
      code,
      category: "validation",
      retryable: false,
      recovery: "none",
      safeContext: Object.freeze(safeContext),
    });
  } catch {
    return fallbackFactoryError();
  }
}

function fail(
  code: AgentStartInputErrorCode,
  reasonCode: AgentStartInputReasonCode,
  field: string,
  extras?: Readonly<{
    limit?: number;
    refKind?: string;
    refId?: string;
    refRevision?: number;
  }>,
): never {
  const payload: {
    code: AgentStartInputErrorCode;
    reasonCode: AgentStartInputReasonCode;
    field: string;
    limit?: number;
    refKind?: string;
    refId?: string;
    refRevision?: number;
  } = { code, reasonCode, field };
  if (extras && extras.limit !== undefined) payload.limit = extras.limit;
  if (extras && extras.refKind !== undefined && extras.refId !== undefined && extras.refRevision !== undefined) {
    payload.refKind = extras.refKind;
    payload.refId = extras.refId;
    payload.refRevision = extras.refRevision;
  }
  throw new DecodeFailure(createAgentStartInputError(payload));
}

function failShape(pointer: string, tree: Tree): never {
  if (tree === "context") fail("AGENT_INPUT_INVALID", "context_invalid", pointer);
  fail("AGENT_INPUT_INVALID", "invalid_shape", pointer);
}

function requireObject(value: unknown, pointer: string, tree: Tree): ClosedObject {
  const object = readClosedObject(value);
  if (!object) failShape(pointer, tree);
  return object;
}

function requireArray(value: unknown, pointer: string, tree: Tree): readonly unknown[] {
  const items = readClosedArray(value);
  if (!items) failShape(pointer, tree);
  return items;
}

function scanInputKeys(keys: readonly string[], pointer: string, allowlist: ReadonlySet<string>): void {
  const ownerHit = minUtf16(keys.filter((key) => OWNER_FORBIDDEN_SET.has(key)));
  if (ownerHit !== undefined) {
    fail("OWNER_MISMATCH", "forbidden_owner_key", childPointer(pointer, ownerHit));
  }
  const snapshotHit = minUtf16(keys.filter((key) => SNAPSHOT_FORBIDDEN_SET.has(key)));
  if (snapshotHit !== undefined) {
    fail("AGENT_INPUT_INVALID", "forbidden_snapshot_key", childPointer(pointer, snapshotHit));
  }
  const unknown = minUtf16(keys.filter((key) => !allowlist.has(key)));
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer(pointer, unknown));
  }
}

function scanInputForbiddenOnly(keys: readonly string[], pointer: string): void {
  const ownerHit = minUtf16(keys.filter((key) => OWNER_FORBIDDEN_SET.has(key)));
  if (ownerHit !== undefined) {
    fail("OWNER_MISMATCH", "forbidden_owner_key", childPointer(pointer, ownerHit));
  }
  const snapshotHit = minUtf16(keys.filter((key) => SNAPSHOT_FORBIDDEN_SET.has(key)));
  if (snapshotHit !== undefined) {
    fail("AGENT_INPUT_INVALID", "forbidden_snapshot_key", childPointer(pointer, snapshotHit));
  }
}

function firstMissing(keys: ReadonlyMap<string, unknown>, required: readonly string[]): string | undefined {
  for (const name of required) {
    if (!keys.has(name)) return name;
  }
  return undefined;
}

function extraKey(keys: readonly string[], allowlist: ReadonlySet<string>): string | undefined {
  return minUtf16(keys.filter((key) => !allowlist.has(key)));
}

function decodeBoundedString(
  value: unknown,
  pointer: string,
  minBytes: number,
  maxBytes: number,
  pattern: RegExp | undefined,
  onFailure: "invalid_value" | "context_invalid",
): string {
  if (typeof value !== "string") {
    fail("AGENT_INPUT_INVALID", onFailure, pointer);
  }
  if (hasNulOrUnpairedSurrogate(value)) {
    fail("AGENT_INPUT_INVALID", onFailure, pointer);
  }
  const bytes = utf8ByteLength(value);
  if (bytes < minBytes) {
    fail("AGENT_INPUT_INVALID", onFailure, pointer, { limit: minBytes });
  }
  if (bytes > maxBytes) {
    fail("AGENT_INPUT_INVALID", onFailure, pointer, { limit: maxBytes });
  }
  if (pattern !== undefined && !pattern.test(value)) {
    fail("AGENT_INPUT_INVALID", onFailure, pointer);
  }
  return value;
}

function decodeSchemaVersion(value: unknown, pointer: string, tree: Tree): 1 {
  if (value !== 1) {
    if (tree === "context") fail("AGENT_INPUT_INVALID", "context_invalid", pointer);
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer);
  }
  return 1;
}

function decodeIntegerRange(
  value: unknown,
  pointer: string,
  min: number,
  max: number,
  onFailure: "invalid_value" | "context_invalid",
): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    Object.is(value, -0) ||
    !Number.isInteger(value) ||
    value < min
  ) {
    fail("AGENT_INPUT_INVALID", onFailure, pointer, { limit: min });
  }
  if (value > max) {
    fail("AGENT_INPUT_INVALID", onFailure, pointer, { limit: max });
  }
  return value;
}

function decodeExpiresAt(value: unknown, pointer: string): string {
  if (typeof value !== "string" || !EXPIRES_AT_PATTERN.test(value)) {
    fail("AGENT_INPUT_INVALID", "expires_at_invalid", pointer);
  }
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds) || new Date(milliseconds).toISOString() !== value) {
    fail("AGENT_INPUT_INVALID", "expires_at_invalid", pointer);
  }
  return value;
}

function copyRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function compareRefs(left: ExactRef<string>, right: ExactRef<string>): number {
  if (left.kind < right.kind) return -1;
  if (left.kind > right.kind) return 1;
  if (left.id < right.id) return -1;
  if (left.id > right.id) return 1;
  if (left.revision < right.revision) return -1;
  if (left.revision > right.revision) return 1;
  return 0;
}

function sortRefs<K extends string>(items: readonly ExactRef<K>[]): readonly ExactRef<K>[] {
  const copy = items.map(copyRef);
  copy.sort(compareRefs);
  return Object.freeze(copy);
}

function decodeExactRef<K extends string>(
  value: unknown,
  pointer: string,
  expectedKind: K,
): ExactRef<K> {
  const object = requireObject(value, pointer, "input");
  scanInputKeys(object.keys, pointer, REF_ALLOWLIST);
  const missing = firstMissing(object.values, REF_DECLARED);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, missing));
  }
  try {
    const validated = validateExactRef(value, expectedKind);
    return copyRef(validated);
  } catch {
    fail("AGENT_INPUT_INVALID", "invalid_ref", pointer);
  }
}

function effectiveCeiling(typeMax: number, maxListLength: number): number {
  return typeMax < maxListLength ? typeMax : maxListLength;
}

function decodeRefList<K extends string>(
  value: unknown,
  pointer: string,
  expectedKind: K,
  typeMax: number,
  minItems: number,
  maxListLength: number,
): readonly ExactRef<K>[] {
  const items = requireArray(value, pointer, "input");
  const ceiling = effectiveCeiling(typeMax, maxListLength);
  if (items.length > ceiling) {
    fail("LIST_LIMIT_EXCEEDED", "list_limit_exceeded", pointer, { limit: ceiling });
  }
  if (items.length < minItems) {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer, { limit: minItems });
  }
  const decoded: ExactRef<K>[] = [];
  for (let index = 0; index < items.length; index += 1) {
    decoded.push(decodeExactRef(items[index], childPointer(pointer, String(index)), expectedKind));
  }
  const seen = new Map<string, number>();
  for (let index = 0; index < decoded.length; index += 1) {
    const ref = decoded[index];
    if (ref === undefined) continue;
    const key = `${ref.kind}\0${ref.id}\0${ref.revision}`;
    const first = seen.get(key);
    if (first !== undefined) {
      fail("AGENT_INPUT_INVALID", "duplicate_ref", childPointer(pointer, String(index)), {
        refKind: ref.kind,
        refId: ref.id,
        refRevision: ref.revision,
      });
    }
    seen.set(key, index);
  }
  return sortRefs(decoded);
}

function isMemoryScope(value: unknown): value is MemoryScope {
  return value === "owner" || value === "app" || value === "character" || value === "session";
}

function decodeScopes(
  value: unknown,
  pointer: string,
  maxListLength: number,
): readonly MemoryScope[] {
  const items = requireArray(value, pointer, "input");
  const ceiling = effectiveCeiling(4, maxListLength);
  if (items.length > ceiling) {
    fail("LIST_LIMIT_EXCEEDED", "list_limit_exceeded", pointer, { limit: ceiling });
  }
  if (items.length < 1) {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer, { limit: 1 });
  }
  const decoded: MemoryScope[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (!isMemoryScope(item)) {
      fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, String(index)));
    }
    decoded.push(item);
  }
  const seen = new Set<string>();
  for (let index = 0; index < decoded.length; index += 1) {
    const scope = decoded[index];
    if (scope === undefined) continue;
    if (seen.has(scope)) {
      fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, String(index)));
    }
    seen.add(scope);
  }
  const ordered = MEMORY_SCOPES.filter((scope) => seen.has(scope));
  return Object.freeze(ordered);
}

function decodeBudgetDimension(
  value: unknown,
  pointer: string,
  dimension: AgentBudgetDimension,
  tree: Tree,
): number {
  const limit = agentBudgetViolatedLimit(dimension, value);
  if (limit !== undefined) {
    if (tree === "context") {
      fail("AGENT_INPUT_INVALID", "context_invalid", pointer, { limit });
    }
    fail("BUDGET_INVALID", "budget_out_of_range", pointer, { limit });
  }
  return value as number;
}

function decodeBudgetObject(
  value: unknown,
  pointer: string,
  tree: Tree,
  hostBudget: DecodedHostBudget | undefined,
): AgentBudget {
  const object = requireObject(value, pointer, tree);
  if (tree === "input") {
    scanInputKeys(object.keys, pointer, BUDGET_ALLOWLIST);
  } else {
    const extra = extraKey(object.keys, BUDGET_ALLOWLIST);
    if (extra !== undefined) {
      fail("AGENT_INPUT_INVALID", "context_invalid", childPointer(pointer, extra));
    }
  }
  for (const dimension of AGENT_BUDGET_REQUIRED_ORDER) {
    if (!object.values.has(dimension)) {
      const field = childPointer(pointer, dimension);
      const limit = agentBudgetBounds(dimension).min;
      if (tree === "context") {
        fail("AGENT_INPUT_INVALID", "context_invalid", field, { limit });
      }
      fail("BUDGET_INVALID", "budget_out_of_range", field, { limit });
    }
  }
  const decoded: {
    maxIterations: number;
    maxInputTokens: number;
    maxOutputTokens: number;
    maxCostMicrounits?: number;
    wallTimeMs: number;
  } = {
    maxIterations: 0,
    maxInputTokens: 0,
    maxOutputTokens: 0,
    wallTimeMs: 0,
  };
  for (const dimension of AGENT_BUDGET_DECLARED_ORDER) {
    if (!object.values.has(dimension)) continue;
    const fieldValue = decodeBudgetDimension(
      object.values.get(dimension),
      childPointer(pointer, dimension),
      dimension,
      tree,
    );
    if (dimension === "maxCostMicrounits") decoded.maxCostMicrounits = fieldValue;
    else decoded[dimension] = fieldValue;
  }
  if (tree === "input" && hostBudget !== undefined) {
    for (const dimension of AGENT_BUDGET_DECLARED_ORDER) {
      if (!object.values.has(dimension) || !Object.prototype.hasOwnProperty.call(hostBudget, dimension)) {
        continue;
      }
      const inputValue = dimension === "maxCostMicrounits" ? decoded.maxCostMicrounits : decoded[dimension];
      const hostValue = hostBudget[dimension];
      if (
        inputValue !== undefined &&
        hostValue !== undefined &&
        agentBudgetHostExceeded(inputValue, hostValue)
      ) {
        fail("BUDGET_INVALID", "budget_host_exceeded", childPointer(pointer, dimension), {
          limit: hostValue,
        });
      }
    }
  }
  return Object.freeze(decoded);
}

function decodeTextOrResource(value: unknown, pointer: string): TextOrResourceInput {
  const object = requireObject(value, pointer, "input");
  scanInputForbiddenOnly(object.keys, pointer);
  if (!object.values.has("kind")) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, "kind"));
  }
  const kind = object.values.get("kind");
  if (kind !== "text" && kind !== "resource") {
    fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "kind"));
  }
  const allowlist = kind === "text" ? PROMPT_TEXT_KEYS : PROMPT_RESOURCE_KEYS;
  const unknown = extraKey(object.keys, new Set<string>(allowlist));
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer(pointer, unknown));
  }
  if (kind === "text") {
    if (!object.values.has("text")) {
      fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, "text"));
    }
    const text = decodeBoundedString(
      object.values.get("text"),
      childPointer(pointer, "text"),
      1,
      MAX_TEXT_BYTES,
      undefined,
      "invalid_value",
    );
    return Object.freeze({ kind: "text", text });
  }
  if (!object.values.has("ref")) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, "ref"));
  }
  const ref = decodeExactRef(object.values.get("ref"), childPointer(pointer, "ref"), "result-resource");
  return Object.freeze({ kind: "resource", ref });
}

function decodeModelResolution(value: unknown, pointer: string): ModelResolutionRequest {
  const object = requireObject(value, pointer, "input");
  scanInputForbiddenOnly(object.keys, pointer);
  if (!object.values.has("kind")) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, "kind"));
  }
  const kind = object.values.get("kind");
  if (kind !== "exact" && kind !== "purpose") {
    fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "kind"));
  }
  const allowlist = kind === "exact" ? MODEL_EXACT_KEYS : MODEL_PURPOSE_KEYS;
  const unknown = extraKey(object.keys, new Set<string>(allowlist));
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer(pointer, unknown));
  }
  if (kind === "exact") {
    if (!object.values.has("modelRef")) {
      fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, "modelRef"));
    }
    const modelRef = decodeExactRef(object.values.get("modelRef"), childPointer(pointer, "modelRef"), "model");
    return Object.freeze({ kind: "exact", modelRef });
  }
  if (!object.values.has("purpose")) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, "purpose"));
  }
  const purpose = decodeBoundedString(
    object.values.get("purpose"),
    childPointer(pointer, "purpose"),
    1,
    MAX_PURPOSE_BYTES,
    PURPOSE_PATTERN,
    "invalid_value",
  );
  return Object.freeze({ kind: "purpose", purpose });
}

function decodeMemory(value: unknown, pointer: string, maxListLength: number): MemoryRunPolicy {
  const object = requireObject(value, pointer, "input");
  scanInputKeys(object.keys, pointer, MEMORY_ALLOWLIST);
  const missing = firstMissing(object.values, MEMORY_REQUIRED);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, missing));
  }
  decodeSchemaVersion(object.values.get("schemaVersion"), childPointer(pointer, "schemaVersion"), "input");
  const inject = object.values.get("inject");
  if (inject !== true && inject !== false) {
    fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "inject"));
  }
  const result: {
    schemaVersion: 1;
    inject: boolean;
    scopes?: readonly MemoryScope[];
    writePolicy?: MemoryWritePolicy;
  } = { schemaVersion: 1, inject };
  if (object.values.has("scopes")) {
    result.scopes = decodeScopes(object.values.get("scopes"), childPointer(pointer, "scopes"), maxListLength);
  }
  if (object.values.has("writePolicy")) {
    const writePolicy = object.values.get("writePolicy");
    if (
      writePolicy !== "none" &&
      writePolicy !== "session" &&
      writePolicy !== "character" &&
      writePolicy !== "app"
    ) {
      fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "writePolicy"));
    }
    result.writePolicy = writePolicy;
  }
  return Object.freeze(result);
}

function decodePermissionProfile(
  value: unknown,
  pointer: string,
  maxListLength: number,
): AgentPermissionProfileRequest {
  const object = requireObject(value, pointer, "input");
  scanInputKeys(object.keys, pointer, PROFILE_ALLOWLIST);
  const missing = firstMissing(object.values, PROFILE_DECLARED);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, missing));
  }
  decodeSchemaVersion(object.values.get("schemaVersion"), childPointer(pointer, "schemaVersion"), "input");
  const posture = object.values.get("posture");
  if (posture !== "strict" && posture !== "auto" && posture !== "dangerous") {
    fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "posture"));
  }
  const ruleSetRefs = decodeRefList(
    object.values.get("ruleSetRefs"),
    childPointer(pointer, "ruleSetRefs"),
    "permission-rule-set",
    64,
    0,
    maxListLength,
  );
  return Object.freeze({ schemaVersion: 1 as const, posture, ruleSetRefs });
}

function decodePreparedSkillIntent(value: unknown, pointer: string): PreparedSkillIntent {
  const object = requireObject(value, pointer, "input");
  scanInputKeys(object.keys, pointer, INTENT_ALLOWLIST);
  const missing = firstMissing(object.values, INTENT_DECLARED);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, missing));
  }
  decodeSchemaVersion(object.values.get("schemaVersion"), childPointer(pointer, "schemaVersion"), "input");
  if (object.values.get("kind") !== "skill") {
    fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "kind"));
  }
  const intentRef = decodeExactRef(object.values.get("intentRef"), childPointer(pointer, "intentRef"), "skill-intent");
  const implementationRef = decodeExactRef(
    object.values.get("implementationRef"),
    childPointer(pointer, "implementationRef"),
    "skill",
  );
  const rawHash = object.values.get("canonicalArgsHash");
  if (typeof rawHash !== "string") {
    fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "canonicalArgsHash"));
  }
  if (hasNulOrUnpairedSurrogate(rawHash)) {
    fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "canonicalArgsHash"));
  }
  if (!ARGS_HASH_PATTERN.test(rawHash)) {
    fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "canonicalArgsHash"));
  }
  const expiresAt = decodeExpiresAt(object.values.get("expiresAt"), childPointer(pointer, "expiresAt"));
  return Object.freeze({
    schemaVersion: 1 as const,
    kind: "skill" as const,
    intentRef,
    implementationRef,
    canonicalArgsHash: rawHash as `sha256:${string}`,
    expiresAt,
  });
}

function decodeSkillIntentList(
  value: unknown,
  pointer: string,
  maxListLength: number,
): readonly PreparedSkillIntent[] {
  const items = requireArray(value, pointer, "input");
  const ceiling = effectiveCeiling(64, maxListLength);
  if (items.length > ceiling) {
    fail("LIST_LIMIT_EXCEEDED", "list_limit_exceeded", pointer, { limit: ceiling });
  }
  const decoded: PreparedSkillIntent[] = [];
  for (let index = 0; index < items.length; index += 1) {
    decoded.push(decodePreparedSkillIntent(items[index], childPointer(pointer, String(index))));
  }
  const seen = new Map<string, number>();
  for (let index = 0; index < decoded.length; index += 1) {
    const intent = decoded[index];
    if (intent === undefined) continue;
    const key = `${intent.intentRef.kind}\0${intent.intentRef.id}\0${intent.intentRef.revision}`;
    if (seen.has(key)) {
      fail("AGENT_INPUT_INVALID", "duplicate_ref", childPointer(pointer, String(index)), {
        refKind: intent.intentRef.kind,
        refId: intent.intentRef.id,
        refRevision: intent.intentRef.revision,
      });
    }
    seen.set(key, index);
  }
  decoded.sort((left, right) => compareRefs(left.intentRef, right.intentRef));
  return Object.freeze(decoded);
}

function decodeContinuation(
  value: unknown,
  pointer: string,
  maxListLength: number,
): AgentContinueInput["continuation"] {
  const object = requireObject(value, pointer, "input");
  scanInputForbiddenOnly(object.keys, pointer);
  if (!object.values.has("kind")) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, "kind"));
  }
  const kind = object.values.get("kind");
  if (kind !== "user-input" && kind !== "committed-observations" && kind !== "retry-boundary") {
    fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "kind"));
  }
  const allowlist = kind === "user-input"
    ? CONTINUATION_USER_KEYS
    : kind === "committed-observations"
      ? CONTINUATION_OBS_KEYS
      : CONTINUATION_RETRY_KEYS;
  const unknown = extraKey(object.keys, new Set<string>(allowlist));
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer(pointer, unknown));
  }
  if (kind === "user-input") {
    if (!object.values.has("prompt")) {
      fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, "prompt"));
    }
    const prompt = decodeTextOrResource(object.values.get("prompt"), childPointer(pointer, "prompt"));
    return Object.freeze({ kind: "user-input", prompt });
  }
  if (kind === "committed-observations") {
    if (!object.values.has("observationRefs")) {
      fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, "observationRefs"));
    }
    const observationRefs = decodeRefList(
      object.values.get("observationRefs"),
      childPointer(pointer, "observationRefs"),
      "tool-observation",
      64,
      1,
      maxListLength,
    );
    return Object.freeze({ kind: "committed-observations", observationRefs });
  }
  if (!object.values.has("failedTurnRef")) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, "failedTurnRef"));
  }
  const failedTurnRef = decodeExactRef(
    object.values.get("failedTurnRef"),
    childPointer(pointer, "failedTurnRef"),
    "agent-turn",
  );
  return Object.freeze({ kind: "retry-boundary", failedTurnRef });
}

function decodeOverrides(
  value: unknown,
  pointer: string,
  context: DecodedContext,
): AgentContinueOverrides {
  const object = requireObject(value, pointer, "input");
  scanInputKeys(object.keys, pointer, OVERRIDES_ALLOWLIST);
  const result: {
    modelResolution?: ModelResolutionRequest;
    mode?: AgentExecutionMode;
    modeTransitionReceiptRef?: ExactRef<"mode-transition-receipt">;
    skillRefs?: readonly ExactRef<"skill">[];
    toolAllowlist?: readonly ExactRef<"tool">[];
    toolDenylist?: readonly ExactRef<"tool">[];
    mcpServerRefs?: readonly ExactRef<"mcp-server">[];
    memory?: MemoryRunPolicy;
    contextSourceRefs?: readonly ExactRef<"context-source">[];
    budgetCeiling?: AgentBudget;
  } = {};
  if (object.values.has("modelResolution")) {
    result.modelResolution = decodeModelResolution(
      object.values.get("modelResolution"),
      childPointer(pointer, "modelResolution"),
    );
  }
  if (object.values.has("mode")) {
    const mode = object.values.get("mode");
    if (!isAgentExecutionMode(mode)) {
      fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "mode"));
    }
    result.mode = mode;
  }
  if (object.values.has("modeTransitionReceiptRef")) {
    result.modeTransitionReceiptRef = decodeExactRef(
      object.values.get("modeTransitionReceiptRef"),
      childPointer(pointer, "modeTransitionReceiptRef"),
      "mode-transition-receipt",
    );
  }
  if (object.values.has("skillRefs")) {
    result.skillRefs = decodeRefList(
      object.values.get("skillRefs"),
      childPointer(pointer, "skillRefs"),
      "skill",
      64,
      0,
      context.maxListLength,
    );
  }
  if (object.values.has("toolAllowlist")) {
    result.toolAllowlist = decodeRefList(
      object.values.get("toolAllowlist"),
      childPointer(pointer, "toolAllowlist"),
      "tool",
      64,
      0,
      context.maxListLength,
    );
  }
  if (object.values.has("toolDenylist")) {
    result.toolDenylist = decodeRefList(
      object.values.get("toolDenylist"),
      childPointer(pointer, "toolDenylist"),
      "tool",
      64,
      0,
      context.maxListLength,
    );
  }
  if (object.values.has("mcpServerRefs")) {
    result.mcpServerRefs = decodeRefList(
      object.values.get("mcpServerRefs"),
      childPointer(pointer, "mcpServerRefs"),
      "mcp-server",
      64,
      0,
      context.maxListLength,
    );
  }
  if (object.values.has("memory")) {
    result.memory = decodeMemory(object.values.get("memory"), childPointer(pointer, "memory"), context.maxListLength);
  }
  if (object.values.has("contextSourceRefs")) {
    result.contextSourceRefs = decodeRefList(
      object.values.get("contextSourceRefs"),
      childPointer(pointer, "contextSourceRefs"),
      "context-source",
      64,
      0,
      context.maxListLength,
    );
  }
  if (object.values.has("budgetCeiling")) {
    result.budgetCeiling = decodeBudgetObject(
      object.values.get("budgetCeiling"),
      childPointer(pointer, "budgetCeiling"),
      "input",
      context.hostBudget,
    );
  }
  return Object.freeze(result);
}

function decodeContextOwner(value: unknown): OwnerScope {
  const pointer = "/context/owner";
  const object = requireObject(value, pointer, "context");
  const extra = extraKey(object.keys, OWNER_ALLOWLIST);
  if (extra !== undefined) {
    fail("AGENT_INPUT_INVALID", "context_invalid", childPointer(pointer, extra));
  }
  if (!object.values.has("appId")) {
    fail("AGENT_INPUT_INVALID", "context_invalid", childPointer(pointer, "appId"));
  }
  if (!object.values.has("ownerSubjectId")) {
    fail("AGENT_INPUT_INVALID", "context_invalid", childPointer(pointer, "ownerSubjectId"));
  }
  const appId = decodeBoundedString(
    object.values.get("appId"),
    childPointer(pointer, "appId"),
    1,
    MAX_APP_ID_BYTES,
    APP_ID_PATTERN,
    "context_invalid",
  );
  const ownerSubjectId = decodeBoundedString(
    object.values.get("ownerSubjectId"),
    childPointer(pointer, "ownerSubjectId"),
    1,
    MAX_IDEMPOTENCY_BYTES,
    OWNER_SUBJECT_PATTERN,
    "context_invalid",
  );
  return Object.freeze({ appId, ownerSubjectId });
}

function decodeHostLimits(value: unknown): Readonly<{ maxListLength: number; hostBudget: DecodedHostBudget | undefined }> {
  const pointer = "/context/hostLimits";
  const object = requireObject(value, pointer, "context");
  const extra = extraKey(object.keys, HOST_LIMIT_ALLOWLIST);
  if (extra !== undefined) {
    fail("AGENT_INPUT_INVALID", "context_invalid", childPointer(pointer, extra));
  }
  if (!object.values.has("schemaVersion")) {
    fail("AGENT_INPUT_INVALID", "context_invalid", childPointer(pointer, "schemaVersion"));
  }
  decodeSchemaVersion(object.values.get("schemaVersion"), childPointer(pointer, "schemaVersion"), "context");
  let maxListLength = DEFAULT_LIST_CEILING;
  if (object.values.has("maxListLength")) {
    maxListLength = decodeIntegerRange(
      object.values.get("maxListLength"),
      childPointer(pointer, "maxListLength"),
      1,
      64,
      "context_invalid",
    );
  }
  if (!object.values.has("budget")) {
    return { maxListLength, hostBudget: undefined };
  }
  const hostBudget = decodeBudgetObject(
    object.values.get("budget"),
    childPointer(pointer, "budget"),
    "context",
    undefined,
  );
  return { maxListLength, hostBudget };
}

function decodeContext(value: unknown): DecodedContext {
  const object = requireObject(value, "/context", "context");
  const extra = extraKey(object.keys, CONTEXT_ALLOWLIST);
  if (extra !== undefined) {
    fail("AGENT_INPUT_INVALID", "context_invalid", childPointer("/context", extra));
  }
  if (!object.values.has("schemaVersion")) {
    fail("AGENT_INPUT_INVALID", "context_invalid", "/context/schemaVersion");
  }
  if (!object.values.has("owner")) {
    fail("AGENT_INPUT_INVALID", "context_invalid", "/context/owner");
  }
  decodeSchemaVersion(object.values.get("schemaVersion"), "/context/schemaVersion", "context");
  const owner = decodeContextOwner(object.values.get("owner"));
  if (!object.values.has("hostLimits")) {
    return Object.freeze({ owner, maxListLength: DEFAULT_LIST_CEILING, hostBudget: undefined });
  }
  const host = decodeHostLimits(object.values.get("hostLimits"));
  return Object.freeze({ owner, maxListLength: host.maxListLength, hostBudget: host.hostBudget });
}

function decodeStartCommand(value: unknown, context: DecodedContext): CanonicalAgentStartCommandV1 {
  const pointer = "/input";
  const object = requireObject(value, pointer, "input");
  scanInputKeys(object.keys, pointer, START_ALLOWLIST);
  const missing = firstMissing(object.values, START_REQUIRED);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, missing));
  }
  decodeSchemaVersion(object.values.get("schemaVersion"), childPointer(pointer, "schemaVersion"), "input");
  const sessionRef = decodeExactRef(object.values.get("sessionRef"), childPointer(pointer, "sessionRef"), "session");
  const idempotencyKey = decodeBoundedString(
    object.values.get("idempotencyKey"),
    childPointer(pointer, "idempotencyKey"),
    1,
    MAX_IDEMPOTENCY_BYTES,
    IDEMPOTENCY_PATTERN,
    "invalid_value",
  );
  const prompt = decodeTextOrResource(object.values.get("prompt"), childPointer(pointer, "prompt"));
  const command: {
    schemaVersion: 1;
    sessionRef: ExactRef<"session">;
    idempotencyKey: string;
    prompt: TextOrResourceInput;
    characterRef?: ExactRef<"character">;
    collaboratorCharacterRefs?: readonly ExactRef<"character">[];
    modelResolution?: ModelResolutionRequest;
    skillRefs?: readonly ExactRef<"skill">[];
    skillIntents?: readonly PreparedSkillIntent[];
    toolAllowlist?: readonly ExactRef<"tool">[];
    toolDenylist?: readonly ExactRef<"tool">[];
    mcpServerRefs?: readonly ExactRef<"mcp-server">[];
    memory?: MemoryRunPolicy;
    artifactRefs?: readonly ExactRef<"artifact">[];
    contextSourceRefs?: readonly ExactRef<"context-source">[];
    mode?: AgentExecutionMode;
    refinement?: RefinementMode;
    permissionProfile?: AgentPermissionProfileRequest;
    budget?: AgentBudget;
  } = { schemaVersion: 1, sessionRef, idempotencyKey, prompt };
  if (object.values.has("characterRef")) {
    command.characterRef = decodeExactRef(
      object.values.get("characterRef"),
      childPointer(pointer, "characterRef"),
      "character",
    );
  }
  if (object.values.has("collaboratorCharacterRefs")) {
    command.collaboratorCharacterRefs = decodeRefList(
      object.values.get("collaboratorCharacterRefs"),
      childPointer(pointer, "collaboratorCharacterRefs"),
      "character",
      8,
      0,
      context.maxListLength,
    );
  }
  if (object.values.has("modelResolution")) {
    command.modelResolution = decodeModelResolution(
      object.values.get("modelResolution"),
      childPointer(pointer, "modelResolution"),
    );
  }
  if (object.values.has("skillRefs")) {
    command.skillRefs = decodeRefList(
      object.values.get("skillRefs"),
      childPointer(pointer, "skillRefs"),
      "skill",
      64,
      0,
      context.maxListLength,
    );
  }
  if (object.values.has("skillIntents")) {
    command.skillIntents = decodeSkillIntentList(
      object.values.get("skillIntents"),
      childPointer(pointer, "skillIntents"),
      context.maxListLength,
    );
  }
  if (object.values.has("toolAllowlist")) {
    command.toolAllowlist = decodeRefList(
      object.values.get("toolAllowlist"),
      childPointer(pointer, "toolAllowlist"),
      "tool",
      64,
      0,
      context.maxListLength,
    );
  }
  if (object.values.has("toolDenylist")) {
    command.toolDenylist = decodeRefList(
      object.values.get("toolDenylist"),
      childPointer(pointer, "toolDenylist"),
      "tool",
      64,
      0,
      context.maxListLength,
    );
  }
  if (object.values.has("mcpServerRefs")) {
    command.mcpServerRefs = decodeRefList(
      object.values.get("mcpServerRefs"),
      childPointer(pointer, "mcpServerRefs"),
      "mcp-server",
      64,
      0,
      context.maxListLength,
    );
  }
  if (object.values.has("memory")) {
    command.memory = decodeMemory(object.values.get("memory"), childPointer(pointer, "memory"), context.maxListLength);
  }
  if (object.values.has("artifactRefs")) {
    command.artifactRefs = decodeRefList(
      object.values.get("artifactRefs"),
      childPointer(pointer, "artifactRefs"),
      "artifact",
      64,
      0,
      context.maxListLength,
    );
  }
  if (object.values.has("contextSourceRefs")) {
    command.contextSourceRefs = decodeRefList(
      object.values.get("contextSourceRefs"),
      childPointer(pointer, "contextSourceRefs"),
      "context-source",
      64,
      0,
      context.maxListLength,
    );
  }
  if (object.values.has("mode")) {
    const mode = object.values.get("mode");
    if (!isAgentExecutionMode(mode)) {
      fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "mode"));
    }
    command.mode = mode;
  }
  if (object.values.has("refinement")) {
    const refinement = object.values.get("refinement");
    if (!isRefinementMode(refinement)) {
      fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "refinement"));
    }
    command.refinement = refinement;
  }
  if (object.values.has("permissionProfile")) {
    command.permissionProfile = decodePermissionProfile(
      object.values.get("permissionProfile"),
      childPointer(pointer, "permissionProfile"),
      context.maxListLength,
    );
  }
  if (object.values.has("budget")) {
    command.budget = decodeBudgetObject(
      object.values.get("budget"),
      childPointer(pointer, "budget"),
      "input",
      context.hostBudget,
    );
  }
  return Object.freeze(command);
}

function decodeContinueCommand(value: unknown, context: DecodedContext): CanonicalAgentContinueCommandV1 {
  const pointer = "/input";
  const object = requireObject(value, pointer, "input");
  scanInputKeys(object.keys, pointer, CONTINUE_ALLOWLIST);
  const missing = firstMissing(object.values, CONTINUE_REQUIRED);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, missing));
  }
  decodeSchemaVersion(object.values.get("schemaVersion"), childPointer(pointer, "schemaVersion"), "input");
  const runRef = decodeExactRef(object.values.get("runRef"), childPointer(pointer, "runRef"), "agent-run");
  const sessionRef = decodeExactRef(object.values.get("sessionRef"), childPointer(pointer, "sessionRef"), "session");
  const expectedRunRevision = decodeIntegerRange(
    object.values.get("expectedRunRevision"),
    childPointer(pointer, "expectedRunRevision"),
    1,
    MAX_REVISION,
    "invalid_value",
  );
  const turnIdempotencyKey = decodeBoundedString(
    object.values.get("turnIdempotencyKey"),
    childPointer(pointer, "turnIdempotencyKey"),
    1,
    MAX_IDEMPOTENCY_BYTES,
    IDEMPOTENCY_PATTERN,
    "invalid_value",
  );
  const continuation = decodeContinuation(
    object.values.get("continuation"),
    childPointer(pointer, "continuation"),
    context.maxListLength,
  );
  const command: {
    schemaVersion: 1;
    runRef: ExactRef<"agent-run">;
    sessionRef: ExactRef<"session">;
    expectedRunRevision: number;
    turnIdempotencyKey: string;
    continuation: AgentContinueInput["continuation"];
    overrides?: AgentContinueOverrides;
  } = {
    schemaVersion: 1,
    runRef,
    sessionRef,
    expectedRunRevision,
    turnIdempotencyKey,
    continuation,
  };
  if (object.values.has("overrides")) {
    command.overrides = decodeOverrides(object.values.get("overrides"), childPointer(pointer, "overrides"), context);
  }
  return Object.freeze(command);
}

function fingerprintCommand(prefix: string, command: object): `sha256:${string}` {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: command,
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") {
    fail("AGENT_INPUT_INVALID", "canonical_encode_failed", "/input");
  }
  const prefixBytes = UTF8.encode(prefix);
  const combined = new Uint8Array(prefixBytes.byteLength + encoded.bytes.byteLength);
  combined.set(prefixBytes, 0);
  combined.set(encoded.bytes, prefixBytes.byteLength);
  return sha256Digest(combined);
}

function invalidResult(caught: unknown): AgentStartInputResultV1 & AgentContinueInputResultV1 {
  if (caught instanceof DecodeFailure) {
    return Object.freeze({ status: "invalid", error: caught.error });
  }
  return Object.freeze({
    status: "invalid",
    error: createAgentStartInputError({
      code: "AGENT_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    }),
  });
}

export function canonicalizeAgentStartInput(input: unknown, context: unknown): AgentStartInputResultV1 {
  try {
    const decodedContext = decodeContext(context);
    const value = decodeStartCommand(input, decodedContext);
    const inputFingerprint = fingerprintCommand(START_FINGERPRINT_PREFIX, value);
    return Object.freeze({ status: "valid", value, inputFingerprint });
  } catch (caught) {
    return invalidResult(caught);
  }
}

export function canonicalizeAgentContinueInput(input: unknown, context: unknown): AgentContinueInputResultV1 {
  try {
    const decodedContext = decodeContext(context);
    const value = decodeContinueCommand(input, decodedContext);
    const inputFingerprint = fingerprintCommand(CONTINUE_FINGERPRINT_PREFIX, value);
    return Object.freeze({ status: "valid", value, inputFingerprint });
  } catch (caught) {
    return invalidResult(caught);
  }
}
