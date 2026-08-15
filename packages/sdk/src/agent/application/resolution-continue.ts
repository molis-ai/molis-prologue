import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef } from "../../kernel/identity.js";
import {
  agentBudgetBounds,
  type AgentBudget,
  type AgentBudgetDimension,
} from "../domain/budget.js";
import type { AgentExecutionMode } from "../domain/execution-mode.js";
import type {
  MemoryRunPolicy,
  ModelResolutionRequest,
} from "../domain/start-input.js";

export type AgentContinueCapabilityV1 =
  | "model"
  | "mode"
  | "skill"
  | "tool"
  | "mcp"
  | "context-source"
  | "memory"
  | "budget";

export type AgentContinueErrorCode =
  | "AGENT_INPUT_INVALID"
  | "OVERRIDE_NOT_ALLOWED"
  | "MODE_TRANSITION_REQUIRED";

export type AgentContinueReasonCode =
  | "unknown_key"
  | "missing_field"
  | "invalid_shape"
  | "invalid_value"
  | "duplicate_ref"
  | "invalid_ref"
  | "override_not_allowed"
  | "mode_transition_required";

export type AgentContinueSafeContext = Readonly<{
  field: string;
  reasonCode: AgentContinueReasonCode;
  capability?: AgentContinueCapabilityV1;
  limit?: number;
  refKind?: string;
  refId?: string;
  refRevision?: number;
}>;

export type AgentContinueError = Readonly<{
  name: "AgentContinueError";
  code: AgentContinueErrorCode;
  category: "validation" | "policy";
  retryable: false;
  recovery: "none";
  safeContext: AgentContinueSafeContext;
}>;

export type AgentContinueCeilingV1 = Readonly<{
  skillRefs: readonly ExactRef<"skill">[];
  toolRefs: readonly ExactRef<"tool">[];
  mcpServerRefs: readonly ExactRef<"mcp-server">[];
  contextSourceRefs: readonly ExactRef<"context-source">[];
  mode: AgentExecutionMode;
  memory?: MemoryRunPolicy;
  allowedModelRefs?: readonly ExactRef<"model">[];
  allowedPurposes?: readonly string[];
}>;

export type AgentContinueMergedV1 = Readonly<{
  status: "merged";
  effectiveSkillRefs: readonly ExactRef<"skill">[];
  effectiveToolRefs: readonly ExactRef<"tool">[];
  effectiveMcpServerRefs: readonly ExactRef<"mcp-server">[];
  effectiveContextSourceRefs: readonly ExactRef<"context-source">[];
  effectiveMode: AgentExecutionMode;
  remainingBudgetCeiling: AgentBudget;
  effectiveMemory?: MemoryRunPolicy;
  effectiveModelResolution?: ModelResolutionRequest;
  modeTransitionReceiptRef?: ExactRef<"mode-transition-receipt">;
}>;

export type AgentContinueMergeResultV1 =
  | AgentContinueMergedV1
  | Readonly<{ status: "rejected"; error: AgentContinueError }>;

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

type MemoryScope = NonNullable<MemoryRunPolicy["scopes"]>[number];
type MemoryWritePolicy = NonNullable<MemoryRunPolicy["writePolicy"]>;

type FactoryExtras = Readonly<{
  capability?: AgentContinueCapabilityV1;
  limit?: number;
  refKind?: string;
  refId?: string;
  refRevision?: number;
}>;

type DecodedOverrides = Readonly<{
  present: ReadonlySet<string>;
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
}>;

type DecodedCeiling = Readonly<{
  skillRefs: readonly ExactRef<"skill">[];
  toolRefs: readonly ExactRef<"tool">[];
  mcpServerRefs: readonly ExactRef<"mcp-server">[];
  contextSourceRefs: readonly ExactRef<"context-source">[];
  mode: AgentExecutionMode;
  memory?: MemoryRunPolicy;
  allowedModelRefs?: readonly ExactRef<"model">[];
  allowedPurposes?: readonly string[];
}>;

class DecodeFailure extends Error {
  readonly error: AgentContinueError;
  constructor(error: AgentContinueError) {
    super("agent-continue-decode");
    this.error = error;
  }
}

const UTF8 = new TextEncoder();
const FIELD_PATTERN = /^\/input(\/[A-Za-z0-9._:~-]+)*$/;
const PURPOSE_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/;
const REF_KIND_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REF_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const MAX_PURPOSE_BYTES = 64;
const MAX_REVISION = 2_147_483_647;
const DEFAULT_LIST_MAX = 64;

const ENVELOPE_DECLARED = Object.freeze([
  "schemaVersion",
  "command",
  "ceiling",
  "remainingBudget",
] as const);
const ENVELOPE_ALLOWLIST = new Set<string>(ENVELOPE_DECLARED);

const COMMAND_ALLOWLIST = new Set<string>([
  "schemaVersion",
  "runRef",
  "sessionRef",
  "expectedRunRevision",
  "turnIdempotencyKey",
  "continuation",
  "overrides",
]);
const COMMAND_REQUIRED = Object.freeze([
  "schemaVersion",
  "runRef",
  "sessionRef",
  "expectedRunRevision",
  "turnIdempotencyKey",
  "continuation",
] as const);

const CEILING_DECLARED = Object.freeze([
  "skillRefs",
  "toolRefs",
  "mcpServerRefs",
  "contextSourceRefs",
  "mode",
  "memory",
  "allowedModelRefs",
  "allowedPurposes",
] as const);
const CEILING_REQUIRED = Object.freeze([
  "skillRefs",
  "toolRefs",
  "mcpServerRefs",
  "contextSourceRefs",
  "mode",
] as const);
const CEILING_ALLOWLIST = new Set<string>(CEILING_DECLARED);

const OVERRIDE_DECLARED = Object.freeze([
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
const OVERRIDE_ALLOWLIST = new Set<string>(OVERRIDE_DECLARED);

const BUDGET_DECLARED = Object.freeze([
  "maxIterations",
  "maxInputTokens",
  "maxOutputTokens",
  "maxCostMicrounits",
  "wallTimeMs",
] as const);
const BUDGET_REQUIRED = Object.freeze([
  "maxIterations",
  "maxInputTokens",
  "maxOutputTokens",
  "wallTimeMs",
] as const);
const BUDGET_ALLOWLIST = new Set<string>(BUDGET_DECLARED);

const MEMORY_DECLARED = Object.freeze(["schemaVersion", "inject", "scopes", "writePolicy"] as const);
const MEMORY_REQUIRED = Object.freeze(["schemaVersion", "inject"] as const);
const MEMORY_ALLOWLIST = new Set<string>(MEMORY_DECLARED);
const MEMORY_SCOPES = Object.freeze(["owner", "app", "character", "session"] as const);
const WRITE_RANK = Object.freeze({
  none: 0,
  session: 1,
  character: 2,
  app: 3,
} as const);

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

const ERROR_CODES = Object.freeze([
  "AGENT_INPUT_INVALID",
  "OVERRIDE_NOT_ALLOWED",
  "MODE_TRANSITION_REQUIRED",
] as const);
const REASONS_BY_CODE = Object.freeze({
  AGENT_INPUT_INVALID: Object.freeze([
    "unknown_key",
    "missing_field",
    "invalid_shape",
    "invalid_value",
    "duplicate_ref",
    "invalid_ref",
  ] as const satisfies readonly AgentContinueReasonCode[]),
  OVERRIDE_NOT_ALLOWED: Object.freeze(["override_not_allowed"] as const satisfies readonly AgentContinueReasonCode[]),
  MODE_TRANSITION_REQUIRED: Object.freeze(["mode_transition_required"] as const satisfies readonly AgentContinueReasonCode[]),
});
const CAPABILITIES = Object.freeze([
  "model",
  "mode",
  "skill",
  "tool",
  "mcp",
  "context-source",
  "memory",
  "budget",
] as const);
const CATEGORY_BY_CODE: Readonly<Record<AgentContinueErrorCode, AgentContinueError["category"]>> = Object.freeze({
  AGENT_INPUT_INVALID: "validation",
  OVERRIDE_NOT_ALLOWED: "policy",
  MODE_TRANSITION_REQUIRED: "policy",
});
const FACTORY_KEYS = new Set([
  "code",
  "field",
  "reasonCode",
  "capability",
  "limit",
  "refKind",
  "refId",
  "refRevision",
]);
const MODES = new Set<string>(["plan", "build", "ask", "debug"]);
const LIST_EXPAND_CAPABILITIES = new Set<AgentContinueCapabilityV1>([
  "skill",
  "tool",
  "mcp",
  "context-source",
]);

function utf8ByteLength(value: string): number {
  return UTF8.encode(value).length;
}

function hasNulOrUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code === 0) return true;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (next < 0xdc00 || next > 0xdfff) return true;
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

function isErrorCode(value: unknown): value is AgentContinueErrorCode {
  return typeof value === "string" && (ERROR_CODES as readonly string[]).includes(value);
}

function isReasonCode(value: unknown): value is AgentContinueReasonCode {
  for (const reasons of Object.values(REASONS_BY_CODE)) {
    if ((reasons as readonly string[]).includes(value as string)) return true;
  }
  return false;
}

function reasonAllowsCode(code: AgentContinueErrorCode, reasonCode: AgentContinueReasonCode): boolean {
  return (REASONS_BY_CODE[code] as readonly AgentContinueReasonCode[]).includes(reasonCode);
}

function isCapability(value: unknown): value is AgentContinueCapabilityV1 {
  return typeof value === "string" && (CAPABILITIES as readonly string[]).includes(value);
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

function isMemoryScope(value: unknown): value is MemoryScope {
  return value === "owner" || value === "app" || value === "character" || value === "session";
}

function isWritePolicy(value: unknown): value is MemoryWritePolicy {
  return value === "none" || value === "session" || value === "character" || value === "app";
}

function isMode(value: unknown): value is AgentExecutionMode {
  return typeof value === "string" && MODES.has(value);
}

function fallbackFactoryError(): AgentContinueError {
  return Object.freeze({
    name: "AgentContinueError",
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

export function createAgentContinueError(input: unknown): AgentContinueError {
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

    const hasCapability = object.values.has("capability");
    const hasLimit = object.values.has("limit");
    const hasRefKind = object.values.has("refKind");
    const hasRefId = object.values.has("refId");
    const hasRefRevision = object.values.has("refRevision");
    const capability = object.values.get("capability");
    const limit = object.values.get("limit");
    const refKind = object.values.get("refKind");
    const refId = object.values.get("refId");
    const refRevision = object.values.get("refRevision");

    if (reasonCode === "override_not_allowed") {
      if (!hasCapability || hasLimit || !isCapability(capability)) return fallbackFactoryError();
      const listExpand = LIST_EXPAND_CAPABILITIES.has(capability);
      if (listExpand) {
        if (!hasRefKind || !hasRefId || !hasRefRevision) return fallbackFactoryError();
        if (!isSafeKind(refKind) || !isSafeId(refId) || !isSafeRevision(refRevision)) {
          return fallbackFactoryError();
        }
      } else if (hasRefKind || hasRefId || hasRefRevision) {
        return fallbackFactoryError();
      }
    } else if (reasonCode === "mode_transition_required") {
      if (!hasCapability || capability !== "mode" || hasLimit || hasRefKind || hasRefId || hasRefRevision) {
        return fallbackFactoryError();
      }
    } else if (reasonCode === "duplicate_ref") {
      if (hasCapability || hasLimit || !hasRefKind || !hasRefId || !hasRefRevision) {
        return fallbackFactoryError();
      }
      if (!isSafeKind(refKind) || !isSafeId(refId) || !isSafeRevision(refRevision)) {
        return fallbackFactoryError();
      }
    } else if (reasonCode === "invalid_value") {
      if (hasCapability || hasRefKind || hasRefId || hasRefRevision) return fallbackFactoryError();
      if (hasLimit && !isFiniteInteger(limit)) return fallbackFactoryError();
    } else if (hasCapability || hasLimit || hasRefKind || hasRefId || hasRefRevision) {
      return fallbackFactoryError();
    }

    const safeContext: {
      field: string;
      reasonCode: AgentContinueReasonCode;
      capability?: AgentContinueCapabilityV1;
      limit?: number;
      refKind?: string;
      refId?: string;
      refRevision?: number;
    } = { field, reasonCode };
    if (reasonCode === "override_not_allowed") {
      safeContext.capability = capability as AgentContinueCapabilityV1;
      if (LIST_EXPAND_CAPABILITIES.has(capability as AgentContinueCapabilityV1)) {
        safeContext.refKind = refKind as string;
        safeContext.refId = refId as string;
        safeContext.refRevision = refRevision as number;
      }
    }
    if (reasonCode === "mode_transition_required") {
      safeContext.capability = "mode";
    }
    if (reasonCode === "duplicate_ref") {
      safeContext.refKind = refKind as string;
      safeContext.refId = refId as string;
      safeContext.refRevision = refRevision as number;
    }
    if (reasonCode === "invalid_value" && hasLimit) {
      safeContext.limit = limit as number;
    }
    return Object.freeze({
      name: "AgentContinueError",
      code,
      category: CATEGORY_BY_CODE[code],
      retryable: false,
      recovery: "none",
      safeContext: Object.freeze(safeContext),
    });
  } catch {
    return fallbackFactoryError();
  }
}

function fail(
  code: AgentContinueErrorCode,
  reasonCode: AgentContinueReasonCode,
  field: string,
  extras?: FactoryExtras,
): never {
  const payload: {
    code: AgentContinueErrorCode;
    reasonCode: AgentContinueReasonCode;
    field: string;
    capability?: AgentContinueCapabilityV1;
    limit?: number;
    refKind?: string;
    refId?: string;
    refRevision?: number;
  } = { code, reasonCode, field };
  if (extras && extras.capability !== undefined) payload.capability = extras.capability;
  if (extras && extras.limit !== undefined) payload.limit = extras.limit;
  if (extras && extras.refKind !== undefined && extras.refId !== undefined && extras.refRevision !== undefined) {
    payload.refKind = extras.refKind;
    payload.refId = extras.refId;
    payload.refRevision = extras.refRevision;
  }
  throw new DecodeFailure(createAgentContinueError(payload));
}

function failShape(pointer: string): never {
  fail("AGENT_INPUT_INVALID", "invalid_shape", pointer);
}

function requireObject(value: unknown, pointer: string): ClosedObject {
  const object = readClosedObject(value);
  if (!object) failShape(pointer);
  return object;
}

function requireArray(value: unknown, pointer: string): readonly unknown[] {
  const items = readClosedArray(value);
  if (!items) failShape(pointer);
  return items;
}

function extraKey(keys: readonly string[], allowlist: ReadonlySet<string>): string | undefined {
  return minUtf16(keys.filter((key) => !allowlist.has(key)));
}

function firstMissing(values: ReadonlyMap<string, unknown>, required: readonly string[]): string | undefined {
  for (const name of required) {
    if (!values.has(name)) return name;
  }
  return undefined;
}

function scanForbidden(keys: readonly string[], pointer: string): void {
  const ownerHit = minUtf16(keys.filter((key) => OWNER_FORBIDDEN_SET.has(key)));
  if (ownerHit !== undefined) {
    failShape(childPointer(pointer, ownerHit));
  }
  const snapshotHit = minUtf16(keys.filter((key) => SNAPSHOT_FORBIDDEN_SET.has(key)));
  if (snapshotHit !== undefined) {
    failShape(childPointer(pointer, snapshotHit));
  }
}

function copyRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function refTripleKey(ref: ExactRef<string>): string {
  return `${ref.kind}\0${ref.id}\0${ref.revision}`;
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

function containsRef(list: readonly ExactRef<string>[], ref: ExactRef<string>): boolean {
  for (const item of list) {
    if (sameRef(item, ref)) return true;
  }
  return false;
}

const REF_DECLARED = Object.freeze(["kind", "id", "revision"] as const);
const REF_ALLOWLIST = new Set<string>(REF_DECLARED);

function decodeExactRef<K extends string>(value: unknown, pointer: string, expectedKind: K): ExactRef<K> {
  const object = requireObject(value, pointer);
  scanForbidden(object.keys, pointer);
  const unknown = extraKey(object.keys, REF_ALLOWLIST);
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer(pointer, unknown));
  }
  const missing = firstMissing(object.values, REF_DECLARED);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, missing));
  }
  try {
    return copyRef(validateExactRef(value, expectedKind));
  } catch {
    fail("AGENT_INPUT_INVALID", "invalid_ref", pointer);
  }
}

function decodeExactRefList<K extends string>(
  value: unknown,
  pointer: string,
  expectedKind: K,
  typeMax: number,
): readonly ExactRef<K>[] {
  const items = requireArray(value, pointer);
  if (items.length > typeMax) {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer, { limit: typeMax });
  }
  const decoded: ExactRef<K>[] = [];
  for (let index = 0; index < items.length; index += 1) {
    decoded.push(decodeExactRef(items[index], childPointer(pointer, String(index)), expectedKind));
  }
  const seen = new Set<string>();
  for (let index = 0; index < decoded.length; index += 1) {
    const ref = decoded[index];
    if (ref === undefined) continue;
    const key = refTripleKey(ref);
    if (seen.has(key)) {
      fail("AGENT_INPUT_INVALID", "duplicate_ref", childPointer(pointer, String(index)), {
        refKind: ref.kind,
        refId: ref.id,
        refRevision: ref.revision,
      });
    }
    seen.add(key);
  }
  return Object.freeze(decoded.map(copyRef));
}

function decodePurpose(value: unknown, pointer: string): string {
  if (typeof value !== "string") {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer);
  }
  if (hasNulOrUnpairedSurrogate(value)) {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer);
  }
  const bytes = utf8ByteLength(value);
  if (bytes < 1) {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer, { limit: 1 });
  }
  if (bytes > MAX_PURPOSE_BYTES) {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer, { limit: MAX_PURPOSE_BYTES });
  }
  if (!PURPOSE_PATTERN.test(value)) {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer);
  }
  return value;
}

function decodePurposeList(value: unknown, pointer: string): readonly string[] {
  const items = requireArray(value, pointer);
  if (items.length > DEFAULT_LIST_MAX) {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer, { limit: DEFAULT_LIST_MAX });
  }
  const decoded: string[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < items.length; index += 1) {
    const purpose = decodePurpose(items[index], childPointer(pointer, String(index)));
    if (seen.has(purpose)) {
      fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, String(index)));
    }
    seen.add(purpose);
    decoded.push(purpose);
  }
  return Object.freeze(decoded);
}

function decodeModelResolution(value: unknown, pointer: string): ModelResolutionRequest {
  const object = requireObject(value, pointer);
  scanForbidden(object.keys, pointer);
  if (!object.values.has("kind")) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, "kind"));
  }
  const kind = object.values.get("kind");
  if (kind !== "exact" && kind !== "purpose") {
    fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "kind"));
  }
  if (kind === "exact") {
    const unknown = extraKey(object.keys, new Set(["kind", "modelRef"]));
    if (unknown !== undefined) {
      fail("AGENT_INPUT_INVALID", "unknown_key", childPointer(pointer, unknown));
    }
    if (!object.values.has("modelRef")) {
      fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, "modelRef"));
    }
    return Object.freeze({
      kind: "exact",
      modelRef: decodeExactRef(object.values.get("modelRef"), childPointer(pointer, "modelRef"), "model"),
    });
  }
  const unknown = extraKey(object.keys, new Set(["kind", "purpose"]));
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer(pointer, unknown));
  }
  if (!object.values.has("purpose")) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, "purpose"));
  }
  return Object.freeze({
    kind: "purpose",
    purpose: decodePurpose(object.values.get("purpose"), childPointer(pointer, "purpose")),
  });
}

function decodeScopes(value: unknown, pointer: string): readonly MemoryScope[] {
  const items = requireArray(value, pointer);
  if (items.length > 4) {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer, { limit: 4 });
  }
  if (items.length < 1) {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer, { limit: 1 });
  }
  const decoded: MemoryScope[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (!isMemoryScope(item)) {
      fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, String(index)));
    }
    if (seen.has(item)) {
      fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, String(index)));
    }
    seen.add(item);
    decoded.push(item);
  }
  return Object.freeze(MEMORY_SCOPES.filter((scope) => seen.has(scope)));
}

function decodeMemory(value: unknown, pointer: string): MemoryRunPolicy {
  const object = requireObject(value, pointer);
  scanForbidden(object.keys, pointer);
  const unknown = extraKey(object.keys, MEMORY_ALLOWLIST);
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer(pointer, unknown));
  }
  const missing = firstMissing(object.values, MEMORY_REQUIRED);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, missing));
  }
  if (object.values.get("schemaVersion") !== 1) {
    fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "schemaVersion"));
  }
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
    result.scopes = decodeScopes(object.values.get("scopes"), childPointer(pointer, "scopes"));
  }
  if (object.values.has("writePolicy")) {
    const writePolicy = object.values.get("writePolicy");
    if (!isWritePolicy(writePolicy)) {
      fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "writePolicy"));
    }
    result.writePolicy = writePolicy;
  }
  return Object.freeze(result);
}

function decodeBudgetDimension(value: unknown, pointer: string, dimension: AgentBudgetDimension): number {
  const bounds = agentBudgetBounds(dimension);
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    Object.is(value, -0) ||
    !Number.isInteger(value) ||
    value < bounds.min
  ) {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer, { limit: bounds.min });
  }
  if (value > bounds.max) {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer, { limit: bounds.max });
  }
  return value;
}

function decodeBudget(value: unknown, pointer: string): AgentBudget {
  const object = requireObject(value, pointer);
  scanForbidden(object.keys, pointer);
  const unknown = extraKey(object.keys, BUDGET_ALLOWLIST);
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer(pointer, unknown));
  }
  for (const dimension of BUDGET_REQUIRED) {
    if (!object.values.has(dimension)) {
      fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, dimension), {
        limit: agentBudgetBounds(dimension).min,
      });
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
  for (const dimension of BUDGET_DECLARED) {
    if (!object.values.has(dimension)) continue;
    const fieldValue = decodeBudgetDimension(
      object.values.get(dimension),
      childPointer(pointer, dimension),
      dimension,
    );
    if (dimension === "maxCostMicrounits") decoded.maxCostMicrounits = fieldValue;
    else decoded[dimension] = fieldValue;
  }
  return Object.freeze(decoded);
}

function copyBudget(budget: AgentBudget): AgentBudget {
  const copied: {
    maxIterations: number;
    maxInputTokens: number;
    maxOutputTokens: number;
    maxCostMicrounits?: number;
    wallTimeMs: number;
  } = {
    maxIterations: budget.maxIterations,
    maxInputTokens: budget.maxInputTokens,
    maxOutputTokens: budget.maxOutputTokens,
    wallTimeMs: budget.wallTimeMs,
  };
  if (Object.prototype.hasOwnProperty.call(budget, "maxCostMicrounits") && budget.maxCostMicrounits !== undefined) {
    copied.maxCostMicrounits = budget.maxCostMicrounits;
  }
  return Object.freeze(copied);
}

function copyMemory(memory: MemoryRunPolicy): MemoryRunPolicy {
  const copied: {
    schemaVersion: 1;
    inject: boolean;
    scopes?: readonly MemoryScope[];
    writePolicy?: MemoryWritePolicy;
  } = {
    schemaVersion: 1,
    inject: memory.inject,
  };
  if (memory.scopes !== undefined) copied.scopes = Object.freeze([...memory.scopes]);
  if (memory.writePolicy !== undefined) copied.writePolicy = memory.writePolicy;
  return Object.freeze(copied);
}

function copyModel(model: ModelResolutionRequest): ModelResolutionRequest {
  if (model.kind === "exact") {
    return Object.freeze({ kind: "exact", modelRef: copyRef(model.modelRef) });
  }
  return Object.freeze({ kind: "purpose", purpose: model.purpose });
}

function decodeCeiling(value: unknown): DecodedCeiling {
  const pointer = "/input/ceiling";
  const object = requireObject(value, pointer);
  scanForbidden(object.keys, pointer);
  const unknown = extraKey(object.keys, CEILING_ALLOWLIST);
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer(pointer, unknown));
  }
  const missing = firstMissing(object.values, CEILING_REQUIRED);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, missing));
  }
  const mode = object.values.get("mode");
  if (!isMode(mode)) {
    fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "mode"));
  }
  const decoded: {
    skillRefs: readonly ExactRef<"skill">[];
    toolRefs: readonly ExactRef<"tool">[];
    mcpServerRefs: readonly ExactRef<"mcp-server">[];
    contextSourceRefs: readonly ExactRef<"context-source">[];
    mode: AgentExecutionMode;
    memory?: MemoryRunPolicy;
    allowedModelRefs?: readonly ExactRef<"model">[];
    allowedPurposes?: readonly string[];
  } = {
    skillRefs: decodeExactRefList(object.values.get("skillRefs"), childPointer(pointer, "skillRefs"), "skill", DEFAULT_LIST_MAX),
    toolRefs: decodeExactRefList(object.values.get("toolRefs"), childPointer(pointer, "toolRefs"), "tool", DEFAULT_LIST_MAX),
    mcpServerRefs: decodeExactRefList(
      object.values.get("mcpServerRefs"),
      childPointer(pointer, "mcpServerRefs"),
      "mcp-server",
      DEFAULT_LIST_MAX,
    ),
    contextSourceRefs: decodeExactRefList(
      object.values.get("contextSourceRefs"),
      childPointer(pointer, "contextSourceRefs"),
      "context-source",
      DEFAULT_LIST_MAX,
    ),
    mode,
  };
  if (object.values.has("memory")) {
    decoded.memory = decodeMemory(object.values.get("memory"), childPointer(pointer, "memory"));
  }
  if (object.values.has("allowedModelRefs")) {
    decoded.allowedModelRefs = decodeExactRefList(
      object.values.get("allowedModelRefs"),
      childPointer(pointer, "allowedModelRefs"),
      "model",
      DEFAULT_LIST_MAX,
    );
  }
  if (object.values.has("allowedPurposes")) {
    decoded.allowedPurposes = decodePurposeList(
      object.values.get("allowedPurposes"),
      childPointer(pointer, "allowedPurposes"),
    );
  }
  return Object.freeze(decoded);
}

function decodeOverrides(value: unknown): DecodedOverrides {
  const pointer = "/input/command/overrides";
  const object = requireObject(value, pointer);
  scanForbidden(object.keys, pointer);
  const unknown = extraKey(object.keys, OVERRIDE_ALLOWLIST);
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer(pointer, unknown));
  }
  const present = new Set<string>(object.keys);
  const decoded: {
    present: ReadonlySet<string>;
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
  } = { present };
  if (present.has("modelResolution")) {
    decoded.modelResolution = decodeModelResolution(
      object.values.get("modelResolution"),
      childPointer(pointer, "modelResolution"),
    );
  }
  if (present.has("mode")) {
    const mode = object.values.get("mode");
    if (!isMode(mode)) {
      fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "mode"));
    }
    decoded.mode = mode;
  }
  if (present.has("modeTransitionReceiptRef")) {
    decoded.modeTransitionReceiptRef = decodeExactRef(
      object.values.get("modeTransitionReceiptRef"),
      childPointer(pointer, "modeTransitionReceiptRef"),
      "mode-transition-receipt",
    );
  }
  if (present.has("skillRefs")) {
    decoded.skillRefs = decodeExactRefList(
      object.values.get("skillRefs"),
      childPointer(pointer, "skillRefs"),
      "skill",
      DEFAULT_LIST_MAX,
    );
  }
  if (present.has("toolAllowlist")) {
    decoded.toolAllowlist = decodeExactRefList(
      object.values.get("toolAllowlist"),
      childPointer(pointer, "toolAllowlist"),
      "tool",
      DEFAULT_LIST_MAX,
    );
  }
  if (present.has("toolDenylist")) {
    decoded.toolDenylist = decodeExactRefList(
      object.values.get("toolDenylist"),
      childPointer(pointer, "toolDenylist"),
      "tool",
      DEFAULT_LIST_MAX,
    );
  }
  if (present.has("mcpServerRefs")) {
    decoded.mcpServerRefs = decodeExactRefList(
      object.values.get("mcpServerRefs"),
      childPointer(pointer, "mcpServerRefs"),
      "mcp-server",
      DEFAULT_LIST_MAX,
    );
  }
  if (present.has("memory")) {
    decoded.memory = decodeMemory(object.values.get("memory"), childPointer(pointer, "memory"));
  }
  if (present.has("contextSourceRefs")) {
    decoded.contextSourceRefs = decodeExactRefList(
      object.values.get("contextSourceRefs"),
      childPointer(pointer, "contextSourceRefs"),
      "context-source",
      DEFAULT_LIST_MAX,
    );
  }
  if (present.has("budgetCeiling")) {
    decoded.budgetCeiling = decodeBudget(object.values.get("budgetCeiling"), childPointer(pointer, "budgetCeiling"));
  }
  return Object.freeze(decoded);
}

function firstExtraRef(
  chosen: readonly ExactRef<string>[],
  allowed: readonly ExactRef<string>[],
): { index: number; ref: ExactRef<string> } | undefined {
  for (let index = 0; index < chosen.length; index += 1) {
    const ref = chosen[index];
    if (ref !== undefined && !containsRef(allowed, ref)) {
      return { index, ref };
    }
  }
  return undefined;
}

function denyList(
  pointer: string,
  capability: AgentContinueCapabilityV1,
  chosen: readonly ExactRef<string>[],
  allowed: readonly ExactRef<string>[],
): void {
  const extra = firstExtraRef(chosen, allowed);
  if (extra === undefined) return;
  fail("OVERRIDE_NOT_ALLOWED", "override_not_allowed", childPointer(pointer, String(extra.index)), {
    capability,
    refKind: extra.ref.kind,
    refId: extra.ref.id,
    refRevision: extra.ref.revision,
  });
}

function subtractTools(
  base: readonly ExactRef<"tool">[],
  deny: readonly ExactRef<"tool">[] | undefined,
): readonly ExactRef<"tool">[] {
  if (deny === undefined || deny.length === 0) return sortRefs(base);
  const kept: ExactRef<"tool">[] = [];
  for (const item of base) {
    if (!containsRef(deny, item)) kept.push(item);
  }
  return sortRefs(kept);
}

function mergeMemory(override: MemoryRunPolicy, ceiling: MemoryRunPolicy): MemoryRunPolicy {
  if (override.inject === true && ceiling.inject === false) {
    fail("OVERRIDE_NOT_ALLOWED", "override_not_allowed", "/input/command/overrides/memory/inject", {
      capability: "memory",
    });
  }
  if (
    override.writePolicy !== undefined &&
    ceiling.writePolicy !== undefined &&
    WRITE_RANK[override.writePolicy] > WRITE_RANK[ceiling.writePolicy]
  ) {
    fail("OVERRIDE_NOT_ALLOWED", "override_not_allowed", "/input/command/overrides/memory/writePolicy", {
      capability: "memory",
    });
  }
  if (ceiling.scopes !== undefined && override.scopes !== undefined) {
    const ceilingSet = new Set<string>(ceiling.scopes);
    if (override.scopes.some((scope) => !ceilingSet.has(scope))) {
      fail("OVERRIDE_NOT_ALLOWED", "override_not_allowed", "/input/command/overrides/memory/scopes", {
        capability: "memory",
      });
    }
  }
  return copyMemory(override);
}

function mergeBudget(remaining: AgentBudget, override: AgentBudget): AgentBudget {
  const dims = ["maxIterations", "maxInputTokens", "maxOutputTokens", "wallTimeMs"] as const;
  for (const dim of dims) {
    if (override[dim] > remaining[dim]) {
      fail("OVERRIDE_NOT_ALLOWED", "override_not_allowed", `/input/command/overrides/budgetCeiling/${dim}`, {
        capability: "budget",
      });
    }
  }
  const remainingHasCost = Object.prototype.hasOwnProperty.call(remaining, "maxCostMicrounits") &&
    remaining.maxCostMicrounits !== undefined;
  const overrideHasCost = Object.prototype.hasOwnProperty.call(override, "maxCostMicrounits") &&
    override.maxCostMicrounits !== undefined;
  if (remainingHasCost && overrideHasCost && override.maxCostMicrounits! > remaining.maxCostMicrounits!) {
    fail("OVERRIDE_NOT_ALLOWED", "override_not_allowed", "/input/command/overrides/budgetCeiling/maxCostMicrounits", {
      capability: "budget",
    });
  }
  const merged: {
    maxIterations: number;
    maxInputTokens: number;
    maxOutputTokens: number;
    maxCostMicrounits?: number;
    wallTimeMs: number;
  } = {
    maxIterations: Math.min(remaining.maxIterations, override.maxIterations),
    maxInputTokens: Math.min(remaining.maxInputTokens, override.maxInputTokens),
    maxOutputTokens: Math.min(remaining.maxOutputTokens, override.maxOutputTokens),
    wallTimeMs: Math.min(remaining.wallTimeMs, override.wallTimeMs),
  };
  const remainingCost = remaining.maxCostMicrounits;
  const overrideCost = override.maxCostMicrounits;
  if (remainingHasCost && overrideHasCost && remainingCost !== undefined && overrideCost !== undefined) {
    merged.maxCostMicrounits = Math.min(remainingCost, overrideCost);
  } else if (remainingHasCost && remainingCost !== undefined) {
    merged.maxCostMicrounits = remainingCost;
  } else if (overrideHasCost && overrideCost !== undefined) {
    merged.maxCostMicrounits = overrideCost;
  }
  return Object.freeze(merged);
}

function applyModel(
  overrides: DecodedOverrides,
  ceiling: DecodedCeiling,
): ModelResolutionRequest | undefined {
  if (!overrides.present.has("modelResolution") || overrides.modelResolution === undefined) {
    return undefined;
  }
  const model = overrides.modelResolution;
  if (model.kind === "exact") {
    if (!Object.prototype.hasOwnProperty.call(ceiling, "allowedModelRefs") || ceiling.allowedModelRefs === undefined) {
      fail("OVERRIDE_NOT_ALLOWED", "override_not_allowed", "/input/command/overrides/modelResolution", {
        capability: "model",
      });
    }
    if (!containsRef(ceiling.allowedModelRefs, model.modelRef)) {
      fail("OVERRIDE_NOT_ALLOWED", "override_not_allowed", "/input/command/overrides/modelResolution", {
        capability: "model",
      });
    }
    return copyModel(model);
  }
  if (!Object.prototype.hasOwnProperty.call(ceiling, "allowedPurposes") || ceiling.allowedPurposes === undefined) {
    fail("OVERRIDE_NOT_ALLOWED", "override_not_allowed", "/input/command/overrides/modelResolution", {
      capability: "model",
    });
  }
  if (!ceiling.allowedPurposes.includes(model.purpose)) {
    fail("OVERRIDE_NOT_ALLOWED", "override_not_allowed", "/input/command/overrides/modelResolution", {
      capability: "model",
    });
  }
  return copyModel(model);
}

function applyMode(
  overrides: DecodedOverrides,
  ceiling: DecodedCeiling,
): Readonly<{
  mode: AgentExecutionMode;
  modeTransitionReceiptRef?: ExactRef<"mode-transition-receipt">;
}> {
  const target = overrides.present.has("mode") && overrides.mode !== undefined ? overrides.mode : ceiling.mode;
  if (target === ceiling.mode) {
    return Object.freeze({ mode: ceiling.mode });
  }
  if (ceiling.mode === "plan" && target === "build") {
    if (!overrides.present.has("modeTransitionReceiptRef") || overrides.modeTransitionReceiptRef === undefined) {
      fail(
        "MODE_TRANSITION_REQUIRED",
        "mode_transition_required",
        "/input/command/overrides/modeTransitionReceiptRef",
        { capability: "mode" },
      );
    }
    return Object.freeze({
      mode: "build" as const,
      modeTransitionReceiptRef: copyRef(overrides.modeTransitionReceiptRef),
    });
  }
  fail("OVERRIDE_NOT_ALLOWED", "override_not_allowed", "/input/command/overrides/mode", {
    capability: "mode",
  });
}

function applySubset<K extends "skill" | "mcp-server" | "context-source">(
  present: boolean,
  override: readonly ExactRef<K>[] | undefined,
  ceiling: readonly ExactRef<K>[],
  pointer: string,
  capability: AgentContinueCapabilityV1,
): readonly ExactRef<K>[] {
  if (!present || override === undefined) return sortRefs(ceiling);
  denyList(pointer, capability, override, ceiling);
  return sortRefs(override);
}

function applyTools(overrides: DecodedOverrides, ceiling: DecodedCeiling): readonly ExactRef<"tool">[] {
  const base = ceiling.toolRefs;
  let current: readonly ExactRef<"tool">[] = base;
  if (overrides.present.has("toolAllowlist") && overrides.toolAllowlist !== undefined) {
    denyList("/input/command/overrides/toolAllowlist", "tool", overrides.toolAllowlist, base);
    current = overrides.toolAllowlist;
  }
  return subtractTools(current, overrides.toolDenylist);
}

export function mergeContinueResolutionV1(input: unknown): AgentContinueMergeResultV1 {
  try {
    const envelope = requireObject(input, "/input");
    scanForbidden(envelope.keys, "/input");
    const unknown = extraKey(envelope.keys, ENVELOPE_ALLOWLIST);
    if (unknown !== undefined) {
      fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input", unknown));
    }
    const missing = firstMissing(envelope.values, ENVELOPE_DECLARED);
    if (missing !== undefined) {
      fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input", missing));
    }
    if (envelope.values.get("schemaVersion") !== 1) {
      fail("AGENT_INPUT_INVALID", "invalid_value", "/input/schemaVersion");
    }

    const ceiling = decodeCeiling(envelope.values.get("ceiling"));
    const remainingBudget = decodeBudget(envelope.values.get("remainingBudget"), "/input/remainingBudget");

    const command = requireObject(envelope.values.get("command"), "/input/command");
    scanForbidden(command.keys, "/input/command");
    const commandUnknown = extraKey(command.keys, COMMAND_ALLOWLIST);
    if (commandUnknown !== undefined) {
      fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input/command", commandUnknown));
    }
    const commandMissing = firstMissing(command.values, COMMAND_REQUIRED);
    if (commandMissing !== undefined) {
      fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input/command", commandMissing));
    }

    const hasOverridesKey = command.values.has("overrides");
    const overridesValue = command.values.get("overrides");
    const overrides = hasOverridesKey ? decodeOverrides(overridesValue) : Object.freeze({
      present: new Set<string>(),
    } as DecodedOverrides);
    const emptyOverrides = !hasOverridesKey || overrides.present.size === 0;

    if (emptyOverrides) {
      const merged: {
        status: "merged";
        effectiveSkillRefs: readonly ExactRef<"skill">[];
        effectiveToolRefs: readonly ExactRef<"tool">[];
        effectiveMcpServerRefs: readonly ExactRef<"mcp-server">[];
        effectiveContextSourceRefs: readonly ExactRef<"context-source">[];
        effectiveMode: AgentExecutionMode;
        remainingBudgetCeiling: AgentBudget;
        effectiveMemory?: MemoryRunPolicy;
      } = {
        status: "merged",
        effectiveSkillRefs: sortRefs(ceiling.skillRefs),
        effectiveToolRefs: sortRefs(ceiling.toolRefs),
        effectiveMcpServerRefs: sortRefs(ceiling.mcpServerRefs),
        effectiveContextSourceRefs: sortRefs(ceiling.contextSourceRefs),
        effectiveMode: ceiling.mode,
        remainingBudgetCeiling: copyBudget(remainingBudget),
      };
      if (ceiling.memory !== undefined) merged.effectiveMemory = copyMemory(ceiling.memory);
      return Object.freeze(merged);
    }

    const effectiveModelResolution = applyModel(overrides, ceiling);
    const modeResult = applyMode(overrides, ceiling);
    const effectiveSkillRefs = applySubset(
      overrides.present.has("skillRefs"),
      overrides.skillRefs,
      ceiling.skillRefs,
      "/input/command/overrides/skillRefs",
      "skill",
    );
    const effectiveToolRefs = applyTools(overrides, ceiling);
    const effectiveMcpServerRefs = applySubset(
      overrides.present.has("mcpServerRefs"),
      overrides.mcpServerRefs,
      ceiling.mcpServerRefs,
      "/input/command/overrides/mcpServerRefs",
      "mcp",
    );

    let effectiveMemory: MemoryRunPolicy | undefined;
    if (overrides.present.has("memory") && overrides.memory !== undefined) {
      if (ceiling.memory === undefined) {
        fail("OVERRIDE_NOT_ALLOWED", "override_not_allowed", "/input/command/overrides/memory", {
          capability: "memory",
        });
      }
      effectiveMemory = mergeMemory(overrides.memory, ceiling.memory);
    } else if (ceiling.memory !== undefined) {
      effectiveMemory = copyMemory(ceiling.memory);
    }

    const effectiveContextSourceRefs = applySubset(
      overrides.present.has("contextSourceRefs"),
      overrides.contextSourceRefs,
      ceiling.contextSourceRefs,
      "/input/command/overrides/contextSourceRefs",
      "context-source",
    );

    const remainingBudgetCeiling = overrides.present.has("budgetCeiling") && overrides.budgetCeiling !== undefined
      ? mergeBudget(remainingBudget, overrides.budgetCeiling)
      : copyBudget(remainingBudget);

    const merged: {
      status: "merged";
      effectiveSkillRefs: readonly ExactRef<"skill">[];
      effectiveToolRefs: readonly ExactRef<"tool">[];
      effectiveMcpServerRefs: readonly ExactRef<"mcp-server">[];
      effectiveContextSourceRefs: readonly ExactRef<"context-source">[];
      effectiveMode: AgentExecutionMode;
      remainingBudgetCeiling: AgentBudget;
      effectiveMemory?: MemoryRunPolicy;
      effectiveModelResolution?: ModelResolutionRequest;
      modeTransitionReceiptRef?: ExactRef<"mode-transition-receipt">;
    } = {
      status: "merged",
      effectiveSkillRefs,
      effectiveToolRefs,
      effectiveMcpServerRefs,
      effectiveContextSourceRefs,
      effectiveMode: modeResult.mode,
      remainingBudgetCeiling,
    };
    if (effectiveMemory !== undefined) merged.effectiveMemory = effectiveMemory;
    if (effectiveModelResolution !== undefined) merged.effectiveModelResolution = effectiveModelResolution;
    if (modeResult.modeTransitionReceiptRef !== undefined) {
      merged.modeTransitionReceiptRef = modeResult.modeTransitionReceiptRef;
    }
    return Object.freeze(merged);
  } catch (error) {
    if (error instanceof DecodeFailure) {
      return Object.freeze({ status: "rejected", error: error.error });
    }
    return Object.freeze({ status: "rejected", error: fallbackFactoryError() });
  }
}
