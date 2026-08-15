import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef } from "../../kernel/identity.js";
import {
  agentBudgetBounds,
  agentBudgetHostExceeded,
  type AgentBudget,
  type AgentBudgetDimension,
} from "../domain/budget.js";
import type { AgentExecutionMode, RefinementMode } from "../domain/execution-mode.js";
import type {
  AgentPermissionProfileRequest,
  CanonicalAgentStartCommandV1,
  MemoryRunPolicy,
  ModelResolutionRequest,
  PreparedSkillIntent,
} from "../domain/start-input.js";
import type { AgentExecutorSelectionV1, AgentPolicySourceV1 } from "./default-executor-resolver.js";

export type AgentMergeLayerNameV1 = "start" | "character" | "runtime" | "parent" | "host";

export type AgentMergeCapabilityV1 =
  | "skill"
  | "tool"
  | "mcp"
  | "artifact"
  | "context-source"
  | "collaborator"
  | "memory"
  | "model"
  | "budget"
  | "permissions"
  | "mode"
  | "refinement";

export type AgentMergeErrorCode =
  | "AGENT_INPUT_INVALID"
  | "RESOLUTION_AMBIGUOUS"
  | "POLICY_ESCALATION_DENIED";

export type AgentMergeReasonCode =
  | "unknown_key"
  | "missing_field"
  | "invalid_shape"
  | "invalid_value"
  | "duplicate_ref"
  | "ambiguous_revision"
  | "escalation_denied"
  | "intent_not_in_skill_set";

export type AgentMergeSafeContext = Readonly<{
  field: string;
  reasonCode: AgentMergeReasonCode;
  layer?: AgentMergeLayerNameV1;
  capability?: AgentMergeCapabilityV1;
  limit?: number;
  refKind?: string;
  refId?: string;
  refRevision?: number;
}>;

export type AgentMergeError = Readonly<{
  name: "AgentMergeError";
  code: AgentMergeErrorCode;
  category: "validation" | "conflict" | "policy";
  retryable: false;
  recovery: "none";
  safeContext: AgentMergeSafeContext;
}>;

export interface AgentMergeLayerV1 {
  schemaVersion: 1;
  ref?: ExactRef<"character">;
  modelResolution?: ModelResolutionRequest;
  allowedModelRefs?: readonly ExactRef<"model">[];
  allowedPurposes?: readonly string[];
  skillRefs?: readonly ExactRef<"skill">[];
  toolRefs?: readonly ExactRef<"tool">[];
  toolDenylist?: readonly ExactRef<"tool">[];
  unavailableToolRefs?: readonly ExactRef<"tool">[];
  mcpServerRefs?: readonly ExactRef<"mcp-server">[];
  artifactRefs?: readonly ExactRef<"artifact">[];
  contextSourceRefs?: readonly ExactRef<"context-source">[];
  collaboratorCharacterRefs?: readonly ExactRef<"character">[];
  memory?: MemoryRunPolicy;
  mode?: AgentExecutionMode;
  refinement?: RefinementMode;
  permissionProfile?: AgentPermissionProfileRequest;
  budget?: AgentBudget;
}

export type AgentMergedResolutionV1 =
  | Readonly<{
      status: "merged";
      executor: AgentExecutorSelectionV1;
      policySource: AgentPolicySourceV1;
      modelResolution?: ModelResolutionRequest;
      skillRefs: readonly ExactRef<"skill">[];
      skillIntents?: readonly PreparedSkillIntent[];
      toolRefs: readonly ExactRef<"tool">[];
      mcpServerRefs: readonly ExactRef<"mcp-server">[];
      artifactRefs: readonly ExactRef<"artifact">[];
      contextSourceRefs: readonly ExactRef<"context-source">[];
      collaboratorCharacterRefs: readonly ExactRef<"character">[];
      memory?: MemoryRunPolicy;
      mode: AgentExecutionMode;
      refinement?: RefinementMode;
      permissionProfile?: AgentPermissionProfileRequest;
      budget?: AgentBudget;
    }>
  | Readonly<{
      status: "rejected";
      error: AgentMergeError;
    }>;

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

type MemoryScope = NonNullable<MemoryRunPolicy["scopes"]>[number];
type MemoryWritePolicy = NonNullable<MemoryRunPolicy["writePolicy"]>;
type PermissionPosture = AgentPermissionProfileRequest["posture"];
type CommandFields = Pick<
  CanonicalAgentStartCommandV1,
  | "modelResolution"
  | "skillRefs"
  | "skillIntents"
  | "toolAllowlist"
  | "toolDenylist"
  | "mcpServerRefs"
  | "artifactRefs"
  | "contextSourceRefs"
  | "collaboratorCharacterRefs"
  | "memory"
  | "mode"
  | "refinement"
  | "permissionProfile"
  | "budget"
>;

type DecodedCommand = Readonly<CommandFields>;

type DecodedLayer = Readonly<{
  name: Exclude<AgentMergeLayerNameV1, "start">;
  pointer: string;
  present: ReadonlySet<string>;
  ref?: ExactRef<"character">;
  modelResolution?: ModelResolutionRequest;
  allowedModelRefs?: readonly ExactRef<"model">[];
  allowedPurposes?: readonly string[];
  skillRefs?: readonly ExactRef<"skill">[];
  toolRefs?: readonly ExactRef<"tool">[];
  toolDenylist?: readonly ExactRef<"tool">[];
  unavailableToolRefs?: readonly ExactRef<"tool">[];
  mcpServerRefs?: readonly ExactRef<"mcp-server">[];
  artifactRefs?: readonly ExactRef<"artifact">[];
  contextSourceRefs?: readonly ExactRef<"context-source">[];
  collaboratorCharacterRefs?: readonly ExactRef<"character">[];
  memory?: MemoryRunPolicy;
  mode?: AgentExecutionMode;
  refinement?: RefinementMode;
  permissionProfile?: AgentPermissionProfileRequest;
  budget?: AgentBudget;
}>;

type DecodedLayers = Readonly<{
  runtime: DecodedLayer;
  host: DecodedLayer;
  character?: DecodedLayer;
  parent?: DecodedLayer;
}>;

type DecodedEnvelope = Readonly<{
  command: DecodedCommand;
  commandPresent: ReadonlySet<string>;
  executor: AgentExecutorSelectionV1;
  policySource: AgentPolicySourceV1;
  layers: DecodedLayers;
}>;

type ChosenLayer = "start" | "character" | "runtime" | "default";

type ChosenList<K extends string> = Readonly<{
  layer: ChosenLayer;
  items: readonly ExactRef<K>[];
  pointer: string;
}>;

type FactoryExtras = Readonly<{
  layer?: AgentMergeLayerNameV1;
  capability?: AgentMergeCapabilityV1;
  limit?: number;
  refKind?: string;
  refId?: string;
  refRevision?: number;
}>;

const UTF8 = new TextEncoder();

const ENVELOPE_DECLARED = Object.freeze([
  "schemaVersion",
  "command",
  "executor",
  "policySource",
  "layers",
] as const);
const ENVELOPE_REQUIRED = ENVELOPE_DECLARED;
const ENVELOPE_ALLOWLIST = new Set<string>(ENVELOPE_DECLARED);

const LAYERS_DECLARED = Object.freeze(["runtime", "character", "parent", "host"] as const);
const LAYERS_REQUIRED = Object.freeze(["runtime", "host"] as const);
const LAYERS_ALLOWLIST = new Set<string>(LAYERS_DECLARED);

const LAYER_DECLARED = Object.freeze([
  "schemaVersion",
  "ref",
  "modelResolution",
  "allowedModelRefs",
  "allowedPurposes",
  "skillRefs",
  "toolRefs",
  "toolDenylist",
  "unavailableToolRefs",
  "mcpServerRefs",
  "artifactRefs",
  "contextSourceRefs",
  "collaboratorCharacterRefs",
  "memory",
  "mode",
  "refinement",
  "permissionProfile",
  "budget",
] as const);
const LAYER_CHARACTER_ALLOWLIST = new Set<string>(LAYER_DECLARED);
const LAYER_PLAIN_ALLOWLIST = new Set<string>(LAYER_DECLARED.filter((key) => key !== "ref"));

const COMMAND_FIELD_ORDER = Object.freeze([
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

const BUDGET_DECLARED = Object.freeze([
  "maxIterations",
  "maxInputTokens",
  "maxOutputTokens",
  "maxCostMicrounits",
  "wallTimeMs",
] as const satisfies readonly AgentBudgetDimension[]);
const BUDGET_REQUIRED = Object.freeze([
  "maxIterations",
  "maxInputTokens",
  "maxOutputTokens",
  "wallTimeMs",
] as const satisfies readonly AgentBudgetDimension[]);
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
const POSTURE_RANK = Object.freeze({
  strict: 0,
  auto: 1,
  dangerous: 2,
} as const);

const PROFILE_DECLARED = Object.freeze(["schemaVersion", "posture", "ruleSetRefs"] as const);
const PROFILE_ALLOWLIST = new Set<string>(PROFILE_DECLARED);
const INTENT_DECLARED = Object.freeze([
  "schemaVersion",
  "kind",
  "intentRef",
  "implementationRef",
  "canonicalArgsHash",
  "expiresAt",
] as const);
const INTENT_ALLOWLIST = new Set<string>(INTENT_DECLARED);
const MODEL_EXACT_KEYS = Object.freeze(["kind", "modelRef"] as const);
const MODEL_PURPOSE_KEYS = Object.freeze(["kind", "purpose"] as const);

const EXECUTOR_DEFAULT_KEYS = new Set(["kind"]);
const EXECUTOR_CHARACTER_KEYS = new Set(["kind", "ref"]);
const POLICY_ABSENT_KEYS = new Set(["kind"]);
const POLICY_SELECTED_KEYS = new Set(["kind", "permissionProfile"]);

const MODES = new Set(["plan", "build", "ask", "debug"]);
const REFINEMENTS = new Set(["off", "on"]);
const LAYER_NAMES = Object.freeze([
  "start",
  "character",
  "runtime",
  "parent",
  "host",
] as const satisfies readonly AgentMergeLayerNameV1[]);
const CAPABILITIES = Object.freeze([
  "skill",
  "tool",
  "mcp",
  "artifact",
  "context-source",
  "collaborator",
  "memory",
  "model",
  "budget",
  "permissions",
  "mode",
  "refinement",
] as const satisfies readonly AgentMergeCapabilityV1[]);

const ERROR_CODES = Object.freeze([
  "AGENT_INPUT_INVALID",
  "RESOLUTION_AMBIGUOUS",
  "POLICY_ESCALATION_DENIED",
] as const satisfies readonly AgentMergeErrorCode[]);

const REASONS_BY_CODE: Readonly<Record<AgentMergeErrorCode, readonly AgentMergeReasonCode[]>> = Object.freeze({
  AGENT_INPUT_INVALID: Object.freeze([
    "unknown_key",
    "missing_field",
    "invalid_shape",
    "invalid_value",
    "duplicate_ref",
  ] as const),
  RESOLUTION_AMBIGUOUS: Object.freeze(["ambiguous_revision"] as const),
  POLICY_ESCALATION_DENIED: Object.freeze(["escalation_denied", "intent_not_in_skill_set"] as const),
});

const CATEGORY_BY_CODE = Object.freeze({
  AGENT_INPUT_INVALID: "validation",
  RESOLUTION_AMBIGUOUS: "conflict",
  POLICY_ESCALATION_DENIED: "policy",
} as const satisfies Record<AgentMergeErrorCode, AgentMergeError["category"]>);

const FACTORY_KEYS = new Set([
  "code",
  "field",
  "reasonCode",
  "layer",
  "capability",
  "limit",
  "refKind",
  "refId",
  "refRevision",
]);

const PURPOSE_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/;
const ARGS_HASH_PATTERN = /^sha256:[0-9a-f]{64}$/;
const EXPIRES_AT_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/;
const FIELD_PATTERN = /^\/input(\/[^/]+)*$/;
const REF_KIND_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REF_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;

const MAX_REVISION = 2_147_483_647;
const MAX_PURPOSE_BYTES = 64;
const DEFAULT_LIST_MAX = 64;
const COLLABORATOR_MAX = 8;
const SCOPE_MAX = 4;

class DecodeFailure {
  readonly error: AgentMergeError;

  constructor(error: AgentMergeError) {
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

function isErrorCode(value: unknown): value is AgentMergeErrorCode {
  return typeof value === "string" && (ERROR_CODES as readonly string[]).includes(value);
}

function isReasonCode(value: unknown): value is AgentMergeReasonCode {
  for (const reasons of Object.values(REASONS_BY_CODE)) {
    if ((reasons as readonly string[]).includes(value as string)) return true;
  }
  return false;
}

function reasonAllowsCode(code: AgentMergeErrorCode, reasonCode: AgentMergeReasonCode): boolean {
  return (REASONS_BY_CODE[code] as readonly AgentMergeReasonCode[]).includes(reasonCode);
}

function isLayerName(value: unknown): value is AgentMergeLayerNameV1 {
  return typeof value === "string" && (LAYER_NAMES as readonly string[]).includes(value);
}

function isCapability(value: unknown): value is AgentMergeCapabilityV1 {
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

function isPosture(value: unknown): value is PermissionPosture {
  return value === "strict" || value === "auto" || value === "dangerous";
}

function isMode(value: unknown): value is AgentExecutionMode {
  return typeof value === "string" && MODES.has(value);
}

function isRefinement(value: unknown): value is RefinementMode {
  return typeof value === "string" && REFINEMENTS.has(value);
}

function fallbackFactoryError(): AgentMergeError {
  return Object.freeze({
    name: "AgentMergeError",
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

export function createAgentMergeError(input: unknown): AgentMergeError {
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

    const hasLayer = object.values.has("layer");
    const hasCapability = object.values.has("capability");
    const hasLimit = object.values.has("limit");
    const hasRefKind = object.values.has("refKind");
    const hasRefId = object.values.has("refId");
    const hasRefRevision = object.values.has("refRevision");
    const layer = object.values.get("layer");
    const capability = object.values.get("capability");
    const limit = object.values.get("limit");
    const refKind = object.values.get("refKind");
    const refId = object.values.get("refId");
    const refRevision = object.values.get("refRevision");

    if (reasonCode === "escalation_denied") {
      if (!hasLayer || !hasCapability || hasLimit || hasRefKind || hasRefId || hasRefRevision) {
        return fallbackFactoryError();
      }
      if (!isLayerName(layer) || !isCapability(capability)) return fallbackFactoryError();
    } else if (reasonCode === "intent_not_in_skill_set") {
      if (!hasLayer || !hasCapability || hasLimit || !hasRefKind || !hasRefId || !hasRefRevision) {
        return fallbackFactoryError();
      }
      if (layer !== "start" || capability !== "skill") return fallbackFactoryError();
      if (!isSafeKind(refKind) || !isSafeId(refId) || !isSafeRevision(refRevision)) {
        return fallbackFactoryError();
      }
    } else if (reasonCode === "duplicate_ref" || reasonCode === "ambiguous_revision") {
      if (hasLayer || hasCapability || hasLimit || !hasRefKind || !hasRefId || !hasRefRevision) {
        return fallbackFactoryError();
      }
      if (!isSafeKind(refKind) || !isSafeId(refId) || !isSafeRevision(refRevision)) {
        return fallbackFactoryError();
      }
    } else if (reasonCode === "invalid_value") {
      if (hasLayer || hasCapability || hasRefKind || hasRefId || hasRefRevision) {
        return fallbackFactoryError();
      }
      if (hasLimit && !isFiniteInteger(limit)) return fallbackFactoryError();
    } else if (hasLayer || hasCapability || hasLimit || hasRefKind || hasRefId || hasRefRevision) {
      return fallbackFactoryError();
    }

    const safeContext: {
      field: string;
      reasonCode: AgentMergeReasonCode;
      layer?: AgentMergeLayerNameV1;
      capability?: AgentMergeCapabilityV1;
      limit?: number;
      refKind?: string;
      refId?: string;
      refRevision?: number;
    } = { field, reasonCode };
    if (reasonCode === "escalation_denied") {
      safeContext.layer = layer as AgentMergeLayerNameV1;
      safeContext.capability = capability as AgentMergeCapabilityV1;
    }
    if (reasonCode === "intent_not_in_skill_set") {
      safeContext.layer = "start";
      safeContext.capability = "skill";
      safeContext.refKind = refKind as string;
      safeContext.refId = refId as string;
      safeContext.refRevision = refRevision as number;
    }
    if (reasonCode === "duplicate_ref" || reasonCode === "ambiguous_revision") {
      safeContext.refKind = refKind as string;
      safeContext.refId = refId as string;
      safeContext.refRevision = refRevision as number;
    }
    if (reasonCode === "invalid_value" && hasLimit) {
      safeContext.limit = limit as number;
    }
    return Object.freeze({
      name: "AgentMergeError",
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
  code: AgentMergeErrorCode,
  reasonCode: AgentMergeReasonCode,
  field: string,
  extras?: FactoryExtras,
): never {
  const payload: {
    code: AgentMergeErrorCode;
    reasonCode: AgentMergeReasonCode;
    field: string;
    layer?: AgentMergeLayerNameV1;
    capability?: AgentMergeCapabilityV1;
    limit?: number;
    refKind?: string;
    refId?: string;
    refRevision?: number;
  } = { code, reasonCode, field };
  if (extras && extras.layer !== undefined) payload.layer = extras.layer;
  if (extras && extras.capability !== undefined) payload.capability = extras.capability;
  if (extras && extras.limit !== undefined) payload.limit = extras.limit;
  if (extras && extras.refKind !== undefined && extras.refId !== undefined && extras.refRevision !== undefined) {
    payload.refKind = extras.refKind;
    payload.refId = extras.refId;
    payload.refRevision = extras.refRevision;
  }
  throw new DecodeFailure(createAgentMergeError(payload));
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

function isSubset(chosen: readonly ExactRef<string>[], max: readonly ExactRef<string>[]): boolean {
  for (const item of chosen) {
    if (!containsRef(max, item)) return false;
  }
  return true;
}

function intersectRefs<K extends string>(
  chosen: readonly ExactRef<K>[],
  ceiling: readonly ExactRef<K>[],
): readonly ExactRef<K>[] {
  const kept: ExactRef<K>[] = [];
  for (const item of chosen) {
    if (containsRef(ceiling, item)) kept.push(item);
  }
  return kept;
}

function decodeExactRef<K extends string>(value: unknown, pointer: string, expectedKind: K): ExactRef<K> {
  requireObject(value, pointer);
  try {
    return copyRef(validateExactRef(value, expectedKind));
  } catch {
    failShape(pointer);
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
  const purpose = decodePurpose(object.values.get("purpose"), childPointer(pointer, "purpose"));
  return Object.freeze({ kind: "purpose", purpose });
}

function decodeScopes(value: unknown, pointer: string): readonly MemoryScope[] {
  const items = requireArray(value, pointer);
  if (items.length > SCOPE_MAX) {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer, { limit: SCOPE_MAX });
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

function decodePermissionProfile(value: unknown, pointer: string): AgentPermissionProfileRequest {
  const object = requireObject(value, pointer);
  scanForbidden(object.keys, pointer);
  const unknown = extraKey(object.keys, PROFILE_ALLOWLIST);
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer(pointer, unknown));
  }
  const missing = firstMissing(object.values, PROFILE_DECLARED);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, missing));
  }
  if (object.values.get("schemaVersion") !== 1) {
    fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "schemaVersion"));
  }
  const posture = object.values.get("posture");
  if (!isPosture(posture)) {
    fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "posture"));
  }
  const ruleSetRefs = decodeExactRefList(
    object.values.get("ruleSetRefs"),
    childPointer(pointer, "ruleSetRefs"),
    "permission-rule-set",
    DEFAULT_LIST_MAX,
  );
  return Object.freeze({ schemaVersion: 1 as const, posture, ruleSetRefs });
}

function decodeExpiresAt(value: unknown, pointer: string): string {
  if (typeof value !== "string" || !EXPIRES_AT_PATTERN.test(value)) {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer);
  }
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds) || new Date(milliseconds).toISOString() !== value) {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer);
  }
  return value;
}

function decodePreparedSkillIntent(value: unknown, pointer: string): PreparedSkillIntent {
  const object = requireObject(value, pointer);
  scanForbidden(object.keys, pointer);
  const unknown = extraKey(object.keys, INTENT_ALLOWLIST);
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer(pointer, unknown));
  }
  const missing = firstMissing(object.values, INTENT_DECLARED);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, missing));
  }
  if (object.values.get("schemaVersion") !== 1) {
    fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "schemaVersion"));
  }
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
  if (typeof rawHash !== "string" || hasNulOrUnpairedSurrogate(rawHash) || !ARGS_HASH_PATTERN.test(rawHash)) {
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

function decodeSkillIntentList(value: unknown, pointer: string): readonly PreparedSkillIntent[] {
  const items = requireArray(value, pointer);
  if (items.length > DEFAULT_LIST_MAX) {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer, { limit: DEFAULT_LIST_MAX });
  }
  const decoded: PreparedSkillIntent[] = [];
  for (let index = 0; index < items.length; index += 1) {
    decoded.push(decodePreparedSkillIntent(items[index], childPointer(pointer, String(index))));
  }
  const seen = new Set<string>();
  for (let index = 0; index < decoded.length; index += 1) {
    const intent = decoded[index];
    if (intent === undefined) continue;
    const key = refTripleKey(intent.intentRef);
    if (seen.has(key)) {
      fail("AGENT_INPUT_INVALID", "duplicate_ref", childPointer(pointer, String(index)), {
        refKind: intent.intentRef.kind,
        refId: intent.intentRef.id,
        refRevision: intent.intentRef.revision,
      });
    }
    seen.add(key);
  }
  return Object.freeze(decoded.map((intent) => Object.freeze({
    schemaVersion: 1 as const,
    kind: "skill" as const,
    intentRef: copyRef(intent.intentRef),
    implementationRef: copyRef(intent.implementationRef),
    canonicalArgsHash: intent.canonicalArgsHash,
    expiresAt: intent.expiresAt,
  })));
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

function sameProfile(left: AgentPermissionProfileRequest, right: AgentPermissionProfileRequest): boolean {
  if (left.schemaVersion !== right.schemaVersion || left.posture !== right.posture) return false;
  if (left.ruleSetRefs.length !== right.ruleSetRefs.length) return false;
  for (let index = 0; index < left.ruleSetRefs.length; index += 1) {
    const leftRef = left.ruleSetRefs[index];
    const rightRef = right.ruleSetRefs[index];
    if (leftRef === undefined || rightRef === undefined || !sameRef(leftRef, rightRef)) return false;
  }
  return true;
}

function copyProfile(profile: AgentPermissionProfileRequest): AgentPermissionProfileRequest {
  return Object.freeze({
    schemaVersion: 1 as const,
    posture: profile.posture,
    ruleSetRefs: Object.freeze(profile.ruleSetRefs.map(copyRef)),
  });
}

function copyMemory(memory: MemoryRunPolicy): MemoryRunPolicy {
  const copied: {
    schemaVersion: 1;
    inject: boolean;
    scopes?: readonly MemoryScope[];
    writePolicy?: MemoryWritePolicy;
  } = { schemaVersion: 1, inject: memory.inject };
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

function copyExecutor(executor: AgentExecutorSelectionV1): AgentExecutorSelectionV1 {
  if (executor.kind === "default") return Object.freeze({ kind: "default" });
  return Object.freeze({ kind: "character", ref: copyRef(executor.ref) });
}

function copyPolicySource(policySource: AgentPolicySourceV1): AgentPolicySourceV1 {
  if (policySource.kind === "absent") return Object.freeze({ kind: "absent" });
  return Object.freeze({
    kind: "selected",
    permissionProfile: copyProfile(policySource.permissionProfile),
  });
}

function copyIntents(intents: readonly PreparedSkillIntent[]): readonly PreparedSkillIntent[] {
  const copied = intents.map((intent) => Object.freeze({
    schemaVersion: 1 as const,
    kind: "skill" as const,
    intentRef: copyRef(intent.intentRef),
    implementationRef: copyRef(intent.implementationRef),
    canonicalArgsHash: intent.canonicalArgsHash,
    expiresAt: intent.expiresAt,
  }));
  copied.sort((left, right) => compareRefs(left.intentRef, right.intentRef));
  return Object.freeze(copied);
}

function decodeCommandField(
  name: (typeof COMMAND_FIELD_ORDER)[number],
  value: unknown,
  decoded: {
    modelResolution?: ModelResolutionRequest;
    skillRefs?: readonly ExactRef<"skill">[];
    skillIntents?: readonly PreparedSkillIntent[];
    toolAllowlist?: readonly ExactRef<"tool">[];
    toolDenylist?: readonly ExactRef<"tool">[];
    mcpServerRefs?: readonly ExactRef<"mcp-server">[];
    artifactRefs?: readonly ExactRef<"artifact">[];
    contextSourceRefs?: readonly ExactRef<"context-source">[];
    collaboratorCharacterRefs?: readonly ExactRef<"character">[];
    memory?: MemoryRunPolicy;
    mode?: AgentExecutionMode;
    refinement?: RefinementMode;
    permissionProfile?: AgentPermissionProfileRequest;
    budget?: AgentBudget;
  },
): void {
  const pointer = childPointer("/input/command", name);
  if (name === "collaboratorCharacterRefs") {
    decoded.collaboratorCharacterRefs = decodeExactRefList(value, pointer, "character", COLLABORATOR_MAX);
    return;
  }
  if (name === "modelResolution") {
    decoded.modelResolution = decodeModelResolution(value, pointer);
    return;
  }
  if (name === "skillRefs") {
    decoded.skillRefs = decodeExactRefList(value, pointer, "skill", DEFAULT_LIST_MAX);
    return;
  }
  if (name === "skillIntents") {
    decoded.skillIntents = decodeSkillIntentList(value, pointer);
    return;
  }
  if (name === "toolAllowlist") {
    decoded.toolAllowlist = decodeExactRefList(value, pointer, "tool", DEFAULT_LIST_MAX);
    return;
  }
  if (name === "toolDenylist") {
    decoded.toolDenylist = decodeExactRefList(value, pointer, "tool", DEFAULT_LIST_MAX);
    return;
  }
  if (name === "mcpServerRefs") {
    decoded.mcpServerRefs = decodeExactRefList(value, pointer, "mcp-server", DEFAULT_LIST_MAX);
    return;
  }
  if (name === "memory") {
    decoded.memory = decodeMemory(value, pointer);
    return;
  }
  if (name === "artifactRefs") {
    decoded.artifactRefs = decodeExactRefList(value, pointer, "artifact", DEFAULT_LIST_MAX);
    return;
  }
  if (name === "contextSourceRefs") {
    decoded.contextSourceRefs = decodeExactRefList(value, pointer, "context-source", DEFAULT_LIST_MAX);
    return;
  }
  if (name === "mode") {
    if (!isMode(value)) fail("AGENT_INPUT_INVALID", "invalid_value", pointer);
    decoded.mode = value;
    return;
  }
  if (name === "refinement") {
    if (!isRefinement(value)) fail("AGENT_INPUT_INVALID", "invalid_value", pointer);
    decoded.refinement = value;
    return;
  }
  if (name === "permissionProfile") {
    decoded.permissionProfile = decodePermissionProfile(value, pointer);
    return;
  }
  decoded.budget = decodeBudget(value, pointer);
}

function decodeCommand(value: unknown): { command: DecodedCommand; present: ReadonlySet<string> } {
  const object = requireObject(value, "/input/command");
  scanForbidden(object.keys, "/input/command");
  const decoded: {
    modelResolution?: ModelResolutionRequest;
    skillRefs?: readonly ExactRef<"skill">[];
    skillIntents?: readonly PreparedSkillIntent[];
    toolAllowlist?: readonly ExactRef<"tool">[];
    toolDenylist?: readonly ExactRef<"tool">[];
    mcpServerRefs?: readonly ExactRef<"mcp-server">[];
    artifactRefs?: readonly ExactRef<"artifact">[];
    contextSourceRefs?: readonly ExactRef<"context-source">[];
    collaboratorCharacterRefs?: readonly ExactRef<"character">[];
    memory?: MemoryRunPolicy;
    mode?: AgentExecutionMode;
    refinement?: RefinementMode;
    permissionProfile?: AgentPermissionProfileRequest;
    budget?: AgentBudget;
  } = {};
  const present = new Set<string>();
  for (const name of COMMAND_FIELD_ORDER) {
    if (!object.values.has(name)) continue;
    present.add(name);
    decodeCommandField(name, object.values.get(name), decoded);
  }
  return { command: Object.freeze(decoded), present };
}

function decodeExecutor(value: unknown): AgentExecutorSelectionV1 {
  const object = requireObject(value, "/input/executor");
  if (!object.values.has("kind")) {
    fail("AGENT_INPUT_INVALID", "missing_field", "/input/executor/kind");
  }
  const kind = object.values.get("kind");
  if (kind !== "default" && kind !== "character") {
    fail("AGENT_INPUT_INVALID", "invalid_value", "/input/executor/kind");
  }
  const allowlist = kind === "default" ? EXECUTOR_DEFAULT_KEYS : EXECUTOR_CHARACTER_KEYS;
  const unknown = extraKey(object.keys, allowlist);
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input/executor", unknown));
  }
  if (kind === "default") {
    return Object.freeze({ kind: "default" });
  }
  if (!object.values.has("ref")) {
    fail("AGENT_INPUT_INVALID", "missing_field", "/input/executor/ref");
  }
  const ref = decodeExactRef(object.values.get("ref"), "/input/executor/ref", "character");
  return Object.freeze({ kind: "character", ref });
}

function decodePolicySource(
  value: unknown,
  command: DecodedCommand,
  commandPresent: ReadonlySet<string>,
): AgentPolicySourceV1 {
  const object = requireObject(value, "/input/policySource");
  if (!object.values.has("kind")) {
    fail("AGENT_INPUT_INVALID", "missing_field", "/input/policySource/kind");
  }
  const kind = object.values.get("kind");
  if (kind !== "absent" && kind !== "selected") {
    fail("AGENT_INPUT_INVALID", "invalid_value", "/input/policySource/kind");
  }
  const allowlist = kind === "absent" ? POLICY_ABSENT_KEYS : POLICY_SELECTED_KEYS;
  const unknown = extraKey(object.keys, allowlist);
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input/policySource", unknown));
  }
  if (kind === "absent") {
    if (commandPresent.has("permissionProfile")) failShape("/input/policySource");
    return Object.freeze({ kind: "absent" });
  }
  if (!object.values.has("permissionProfile")) {
    fail("AGENT_INPUT_INVALID", "missing_field", "/input/policySource/permissionProfile");
  }
  if (!commandPresent.has("permissionProfile") || command.permissionProfile === undefined) {
    failShape("/input/policySource");
  }
  const profile = decodePermissionProfile(
    object.values.get("permissionProfile"),
    "/input/policySource/permissionProfile",
  );
  if (!sameProfile(profile, command.permissionProfile)) failShape("/input/policySource");
  return Object.freeze({
    kind: "selected",
    permissionProfile: copyProfile(command.permissionProfile),
  });
}

function decodeLayerField(
  name: (typeof LAYER_DECLARED)[number],
  value: unknown,
  pointer: string,
  decoded: {
    modelResolution?: ModelResolutionRequest;
    allowedModelRefs?: readonly ExactRef<"model">[];
    allowedPurposes?: readonly string[];
    skillRefs?: readonly ExactRef<"skill">[];
    toolRefs?: readonly ExactRef<"tool">[];
    toolDenylist?: readonly ExactRef<"tool">[];
    unavailableToolRefs?: readonly ExactRef<"tool">[];
    mcpServerRefs?: readonly ExactRef<"mcp-server">[];
    artifactRefs?: readonly ExactRef<"artifact">[];
    contextSourceRefs?: readonly ExactRef<"context-source">[];
    collaboratorCharacterRefs?: readonly ExactRef<"character">[];
    memory?: MemoryRunPolicy;
    mode?: AgentExecutionMode;
    refinement?: RefinementMode;
    permissionProfile?: AgentPermissionProfileRequest;
    budget?: AgentBudget;
  },
): void {
  if (name === "modelResolution") {
    decoded.modelResolution = decodeModelResolution(value, pointer);
    return;
  }
  if (name === "allowedModelRefs") {
    decoded.allowedModelRefs = decodeExactRefList(value, pointer, "model", DEFAULT_LIST_MAX);
    return;
  }
  if (name === "allowedPurposes") {
    decoded.allowedPurposes = decodePurposeList(value, pointer);
    return;
  }
  if (name === "skillRefs") {
    decoded.skillRefs = decodeExactRefList(value, pointer, "skill", DEFAULT_LIST_MAX);
    return;
  }
  if (name === "toolRefs") {
    decoded.toolRefs = decodeExactRefList(value, pointer, "tool", DEFAULT_LIST_MAX);
    return;
  }
  if (name === "toolDenylist") {
    decoded.toolDenylist = decodeExactRefList(value, pointer, "tool", DEFAULT_LIST_MAX);
    return;
  }
  if (name === "unavailableToolRefs") {
    decoded.unavailableToolRefs = decodeExactRefList(value, pointer, "tool", DEFAULT_LIST_MAX);
    return;
  }
  if (name === "mcpServerRefs") {
    decoded.mcpServerRefs = decodeExactRefList(value, pointer, "mcp-server", DEFAULT_LIST_MAX);
    return;
  }
  if (name === "artifactRefs") {
    decoded.artifactRefs = decodeExactRefList(value, pointer, "artifact", DEFAULT_LIST_MAX);
    return;
  }
  if (name === "contextSourceRefs") {
    decoded.contextSourceRefs = decodeExactRefList(value, pointer, "context-source", DEFAULT_LIST_MAX);
    return;
  }
  if (name === "collaboratorCharacterRefs") {
    decoded.collaboratorCharacterRefs = decodeExactRefList(value, pointer, "character", COLLABORATOR_MAX);
    return;
  }
  if (name === "memory") {
    decoded.memory = decodeMemory(value, pointer);
    return;
  }
  if (name === "mode") {
    if (!isMode(value)) fail("AGENT_INPUT_INVALID", "invalid_value", pointer);
    decoded.mode = value;
    return;
  }
  if (name === "refinement") {
    if (!isRefinement(value)) fail("AGENT_INPUT_INVALID", "invalid_value", pointer);
    decoded.refinement = value;
    return;
  }
  if (name === "permissionProfile") {
    decoded.permissionProfile = decodePermissionProfile(value, pointer);
    return;
  }
  if (name === "budget") {
    decoded.budget = decodeBudget(value, pointer);
  }
}

function decodeLayer(
  value: unknown,
  name: Exclude<AgentMergeLayerNameV1, "start">,
  executor: AgentExecutorSelectionV1,
): DecodedLayer {
  const pointer = childPointer("/input/layers", name);
  const object = requireObject(value, pointer);
  scanForbidden(object.keys, pointer);
  const allowlist = name === "character" ? LAYER_CHARACTER_ALLOWLIST : LAYER_PLAIN_ALLOWLIST;
  const unknown = extraKey(object.keys, allowlist);
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer(pointer, unknown));
  }
  if (!object.values.has("schemaVersion")) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, "schemaVersion"));
  }
  if (object.values.get("schemaVersion") !== 1) {
    fail("AGENT_INPUT_INVALID", "invalid_value", childPointer(pointer, "schemaVersion"));
  }
  const decoded: {
    ref?: ExactRef<"character">;
    modelResolution?: ModelResolutionRequest;
    allowedModelRefs?: readonly ExactRef<"model">[];
    allowedPurposes?: readonly string[];
    skillRefs?: readonly ExactRef<"skill">[];
    toolRefs?: readonly ExactRef<"tool">[];
    toolDenylist?: readonly ExactRef<"tool">[];
    unavailableToolRefs?: readonly ExactRef<"tool">[];
    mcpServerRefs?: readonly ExactRef<"mcp-server">[];
    artifactRefs?: readonly ExactRef<"artifact">[];
    contextSourceRefs?: readonly ExactRef<"context-source">[];
    collaboratorCharacterRefs?: readonly ExactRef<"character">[];
    memory?: MemoryRunPolicy;
    mode?: AgentExecutionMode;
    refinement?: RefinementMode;
    permissionProfile?: AgentPermissionProfileRequest;
    budget?: AgentBudget;
  } = {};
  const present = new Set<string>(["schemaVersion"]);
  if (name === "character") {
    if (!object.values.has("ref")) {
      fail("AGENT_INPUT_INVALID", "missing_field", childPointer(pointer, "ref"));
    }
    const ref = decodeExactRef(object.values.get("ref"), childPointer(pointer, "ref"), "character");
    if (executor.kind !== "character" || !sameRef(ref, executor.ref)) {
      failShape(childPointer(pointer, "ref"));
    }
    decoded.ref = ref;
    present.add("ref");
  }
  for (const field of LAYER_DECLARED) {
    if (field === "schemaVersion" || field === "ref") continue;
    if (!object.values.has(field)) continue;
    present.add(field);
    decodeLayerField(field, object.values.get(field), childPointer(pointer, field), decoded);
  }
  return Object.freeze({
    name,
    pointer,
    present,
    ...decoded,
  });
}

function decodeLayers(value: unknown, executor: AgentExecutorSelectionV1): DecodedLayers {
  const object = requireObject(value, "/input/layers");
  const unknown = extraKey(object.keys, LAYERS_ALLOWLIST);
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input/layers", unknown));
  }
  const missing = firstMissing(object.values, LAYERS_REQUIRED);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input/layers", missing));
  }
  if (executor.kind === "default" && object.values.has("character")) {
    fail("AGENT_INPUT_INVALID", "unknown_key", "/input/layers/character");
  }
  if (executor.kind === "character" && !object.values.has("character")) {
    fail("AGENT_INPUT_INVALID", "missing_field", "/input/layers/character");
  }
  const runtime = decodeLayer(object.values.get("runtime"), "runtime", executor);
  let character: DecodedLayer | undefined;
  if (object.values.has("character")) {
    character = decodeLayer(object.values.get("character"), "character", executor);
  }
  let parent: DecodedLayer | undefined;
  if (object.values.has("parent")) {
    parent = decodeLayer(object.values.get("parent"), "parent", executor);
  }
  const host = decodeLayer(object.values.get("host"), "host", executor);
  const decoded: {
    runtime: DecodedLayer;
    host: DecodedLayer;
    character?: DecodedLayer;
    parent?: DecodedLayer;
  } = { runtime, host };
  if (character !== undefined) decoded.character = character;
  if (parent !== undefined) decoded.parent = parent;
  return Object.freeze(decoded);
}

function decodeEnvelope(value: unknown): DecodedEnvelope {
  const object = requireObject(value, "/input");
  const unknown = extraKey(object.keys, ENVELOPE_ALLOWLIST);
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input", unknown));
  }
  const missing = firstMissing(object.values, ENVELOPE_REQUIRED);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input", missing));
  }
  if (object.values.get("schemaVersion") !== 1) {
    fail("AGENT_INPUT_INVALID", "invalid_value", "/input/schemaVersion");
  }
  const { command, present } = decodeCommand(object.values.get("command"));
  const executor = decodeExecutor(object.values.get("executor"));
  const policySource = decodePolicySource(object.values.get("policySource"), command, present);
  const layers = decodeLayers(object.values.get("layers"), executor);
  return Object.freeze({
    command,
    commandPresent: present,
    executor,
    policySource,
    layers,
  });
}

function firstAmbiguous<K extends string>(
  items: readonly ExactRef<K>[],
): Readonly<{ index: number; ref: ExactRef<K> }> | undefined {
  const byId = new Map<string, ExactRef<K>>();
  for (let index = 0; index < items.length; index += 1) {
    const ref = items[index];
    if (ref === undefined) continue;
    const previous = byId.get(ref.id);
    if (previous !== undefined && previous.revision !== ref.revision) {
      return { index, ref };
    }
    if (previous === undefined) byId.set(ref.id, ref);
  }
  return undefined;
}

function rejectAmbiguous<K extends string>(items: readonly ExactRef<K>[], pointer: string): void {
  const hit = firstAmbiguous(items);
  if (hit === undefined) return;
  fail("RESOLUTION_AMBIGUOUS", "ambiguous_revision", childPointer(pointer, String(hit.index)), {
    refKind: hit.ref.kind,
    refId: hit.ref.id,
    refRevision: hit.ref.revision,
  });
}

function denyEscalate(field: string, layer: AgentMergeLayerNameV1, capability: AgentMergeCapabilityV1): never {
  fail("POLICY_ESCALATION_DENIED", "escalation_denied", field, { layer, capability });
}

function isExplicit(layer: ChosenLayer): layer is "start" | "character" {
  return layer === "start" || layer === "character";
}

function chosenFieldPointer(
  layer: ChosenLayer,
  startPointer: string,
  characterPointer: string,
): string {
  if (layer === "character") return characterPointer;
  return startPointer;
}

function pickReplaceList<K extends string>(
  startPresent: boolean,
  startItems: readonly ExactRef<K>[] | undefined,
  startPointer: string,
  characterPresent: boolean,
  characterItems: readonly ExactRef<K>[] | undefined,
  characterPointer: string,
  runtimePresent: boolean,
  runtimeItems: readonly ExactRef<K>[] | undefined,
  runtimePointer: string,
): ChosenList<K> {
  if (startPresent) {
    return { layer: "start", items: startItems ?? [], pointer: startPointer };
  }
  if (characterPresent) {
    return { layer: "character", items: characterItems ?? [], pointer: characterPointer };
  }
  if (runtimePresent) {
    return { layer: "runtime", items: runtimeItems ?? [], pointer: runtimePointer };
  }
  return { layer: "default", items: [], pointer: startPointer };
}

function applyListCeilings<K extends string>(
  chosen: ChosenList<K>,
  capability: AgentMergeCapabilityV1,
  options: Readonly<{
    runtimeMax?: Readonly<{ present: boolean; items: readonly ExactRef<K>[] }>;
    parentPresent: boolean;
    parentItems: readonly ExactRef<K>[] | undefined;
    hostPresent: boolean;
    hostItems: readonly ExactRef<K>[] | undefined;
    startPointer: string;
    characterPointer: string;
  }>,
): readonly ExactRef<K>[] {
  rejectAmbiguous(chosen.items, chosen.pointer);
  let items = chosen.items;
  if (options.runtimeMax !== undefined) {
    const max = options.runtimeMax.present ? options.runtimeMax.items : [];
    if (isExplicit(chosen.layer) && !isSubset(items, max)) {
      denyEscalate(
        chosenFieldPointer(chosen.layer, options.startPointer, options.characterPointer),
        chosen.layer,
        capability,
      );
    }
    if (!isExplicit(chosen.layer) && options.runtimeMax.present) {
      items = intersectRefs(items, max);
    }
  }
  if (options.parentPresent && options.parentItems !== undefined) {
    if (isExplicit(chosen.layer) && !isSubset(items, options.parentItems)) {
      denyEscalate(
        chosenFieldPointer(chosen.layer, options.startPointer, options.characterPointer),
        chosen.layer,
        capability,
      );
    }
    if (!isExplicit(chosen.layer)) {
      items = intersectRefs(items, options.parentItems);
    }
  }
  if (options.hostPresent && options.hostItems !== undefined) {
    if (isExplicit(chosen.layer) && !isSubset(items, options.hostItems)) {
      denyEscalate(
        chosenFieldPointer(chosen.layer, options.startPointer, options.characterPointer),
        chosen.layer,
        capability,
      );
    }
    if (!isExplicit(chosen.layer)) {
      items = intersectRefs(items, options.hostItems);
    }
  }
  return sortRefs(items);
}

function mergeModelResolution(envelope: DecodedEnvelope): ModelResolutionRequest | undefined {
  const { command, commandPresent, layers } = envelope;
  let chosenLayer: ChosenLayer = "default";
  let chosen: ModelResolutionRequest | undefined;
  let pointer = "/input/command/modelResolution";
  if (commandPresent.has("modelResolution") && command.modelResolution !== undefined) {
    chosenLayer = "start";
    chosen = command.modelResolution;
    pointer = "/input/command/modelResolution";
  } else if (layers.character?.present.has("modelResolution") && layers.character.modelResolution !== undefined) {
    chosenLayer = "character";
    chosen = layers.character.modelResolution;
    pointer = "/input/layers/character/modelResolution";
  } else if (layers.runtime.present.has("modelResolution") && layers.runtime.modelResolution !== undefined) {
    chosenLayer = "runtime";
    chosen = layers.runtime.modelResolution;
    pointer = "/input/layers/runtime/modelResolution";
  }
  if (chosen === undefined) return undefined;

  const ceilings = [layers.runtime, layers.character, layers.parent, layers.host];
  for (const layer of ceilings) {
    if (layer === undefined) continue;
    const hasRefs = layer.present.has("allowedModelRefs");
    const hasPurposes = layer.present.has("allowedPurposes");
    if (!hasRefs && !hasPurposes) continue;
    let allowed = true;
    if (chosen.kind === "exact") {
      if (hasRefs && layer.allowedModelRefs !== undefined) {
        allowed = containsRef(layer.allowedModelRefs, chosen.modelRef);
      } else {
        denyEscalate(pointer, chosenLayer === "default" ? "runtime" : chosenLayer, "model");
      }
    } else if (hasPurposes && layer.allowedPurposes !== undefined) {
      allowed = layer.allowedPurposes.includes(chosen.purpose);
    } else {
      denyEscalate(pointer, chosenLayer === "default" ? "runtime" : chosenLayer, "model");
    }
    if (!allowed) {
      if (isExplicit(chosenLayer)) denyEscalate(pointer, chosenLayer, "model");
      return undefined;
    }
  }
  return copyModel(chosen);
}

function mergeSkillRefs(envelope: DecodedEnvelope): readonly ExactRef<"skill">[] {
  const { command, commandPresent, layers } = envelope;
  const chosen = pickReplaceList(
    commandPresent.has("skillRefs"),
    command.skillRefs,
    "/input/command/skillRefs",
    layers.character?.present.has("skillRefs") === true,
    layers.character?.skillRefs,
    "/input/layers/character/skillRefs",
    layers.runtime.present.has("skillRefs"),
    layers.runtime.skillRefs,
    "/input/layers/runtime/skillRefs",
  );
  return applyListCeilings(chosen, "skill", {
    runtimeMax: {
      present: layers.runtime.present.has("skillRefs"),
      items: layers.runtime.skillRefs ?? [],
    },
    parentPresent: layers.parent?.present.has("skillRefs") === true,
    parentItems: layers.parent?.skillRefs,
    hostPresent: layers.host.present.has("skillRefs"),
    hostItems: layers.host.skillRefs,
    startPointer: "/input/command/skillRefs",
    characterPointer: "/input/layers/character/skillRefs",
  });
}

function mergeSkillIntents(
  envelope: DecodedEnvelope,
  skillRefs: readonly ExactRef<"skill">[],
): readonly PreparedSkillIntent[] | undefined {
  if (!envelope.commandPresent.has("skillIntents") || envelope.command.skillIntents === undefined) {
    return undefined;
  }
  const intents = envelope.command.skillIntents;
  for (let index = 0; index < intents.length; index += 1) {
    const intent = intents[index];
    if (intent === undefined) continue;
    if (!containsRef(skillRefs, intent.implementationRef)) {
      fail(
        "POLICY_ESCALATION_DENIED",
        "intent_not_in_skill_set",
        `/input/command/skillIntents/${index}/implementationRef`,
        {
          layer: "start",
          capability: "skill",
          refKind: intent.implementationRef.kind,
          refId: intent.implementationRef.id,
          refRevision: intent.implementationRef.revision,
        },
      );
    }
  }
  return copyIntents(intents);
}

function collectExcludeUnion(envelope: DecodedEnvelope): ReadonlySet<string> {
  type ExcludeEntry = Readonly<{ pointer: string; items: readonly ExactRef<"tool">[] }>;
  const entries: ExcludeEntry[] = [];
  if (envelope.commandPresent.has("toolDenylist") && envelope.command.toolDenylist !== undefined) {
    entries.push({ pointer: "/input/command/toolDenylist", items: envelope.command.toolDenylist });
  }
  const layerOrder = [envelope.layers.runtime, envelope.layers.character, envelope.layers.parent, envelope.layers.host];
  for (const layer of layerOrder) {
    if (layer?.present.has("toolDenylist") === true && layer.toolDenylist !== undefined) {
      entries.push({ pointer: `${layer.pointer}/toolDenylist`, items: layer.toolDenylist });
    }
  }
  for (const layer of layerOrder) {
    if (layer?.present.has("unavailableToolRefs") === true && layer.unavailableToolRefs !== undefined) {
      entries.push({ pointer: `${layer.pointer}/unavailableToolRefs`, items: layer.unavailableToolRefs });
    }
  }
  const seenById = new Map<string, ExactRef<"tool">>();
  const excluded = new Set<string>();
  for (const entry of entries) {
    for (let index = 0; index < entry.items.length; index += 1) {
      const ref = entry.items[index];
      if (ref === undefined) continue;
      const previous = seenById.get(ref.id);
      if (previous !== undefined && previous.revision !== ref.revision) {
        fail("RESOLUTION_AMBIGUOUS", "ambiguous_revision", childPointer(entry.pointer, String(index)), {
          refKind: ref.kind,
          refId: ref.id,
          refRevision: ref.revision,
        });
      }
      if (previous === undefined) seenById.set(ref.id, ref);
      excluded.add(refTripleKey(ref));
    }
  }
  return excluded;
}

function mergeToolRefs(envelope: DecodedEnvelope): readonly ExactRef<"tool">[] {
  const { command, commandPresent, layers } = envelope;
  const startPresent = commandPresent.has("toolAllowlist");
  const characterPresent = layers.character?.present.has("toolRefs") === true;
  const runtimePresent = layers.runtime.present.has("toolRefs");
  const chosen = pickReplaceList(
    startPresent,
    command.toolAllowlist,
    "/input/command/toolAllowlist",
    characterPresent,
    layers.character?.toolRefs,
    "/input/layers/character/toolRefs",
    runtimePresent,
    layers.runtime.toolRefs,
    "/input/layers/runtime/toolRefs",
  );
  rejectAmbiguous(chosen.items, chosen.pointer);
  const base = characterPresent
    ? (layers.character?.toolRefs ?? [])
    : runtimePresent
      ? (layers.runtime.toolRefs ?? [])
      : [];
  if (chosen.layer === "start" && !isSubset(chosen.items, base)) {
    denyEscalate("/input/command/toolAllowlist", "start", "tool");
  }
  const afterCeiling = applyListCeilings(
    { ...chosen, items: chosen.items },
    "tool",
    {
      parentPresent: layers.parent?.present.has("toolRefs") === true,
      parentItems: layers.parent?.toolRefs,
      hostPresent: layers.host.present.has("toolRefs"),
      hostItems: layers.host.toolRefs,
      startPointer: "/input/command/toolAllowlist",
      characterPointer: "/input/layers/character/toolRefs",
    },
  );
  const excluded = collectExcludeUnion(envelope);
  const kept: ExactRef<"tool">[] = [];
  for (const item of afterCeiling) {
    if (!excluded.has(refTripleKey(item))) kept.push(item);
  }
  return sortRefs(kept);
}

function mergeMcpServerRefs(envelope: DecodedEnvelope): readonly ExactRef<"mcp-server">[] {
  const { command, commandPresent, layers } = envelope;
  const chosen = pickReplaceList(
    commandPresent.has("mcpServerRefs"),
    command.mcpServerRefs,
    "/input/command/mcpServerRefs",
    layers.character?.present.has("mcpServerRefs") === true,
    layers.character?.mcpServerRefs,
    "/input/layers/character/mcpServerRefs",
    layers.runtime.present.has("mcpServerRefs"),
    layers.runtime.mcpServerRefs,
    "/input/layers/runtime/mcpServerRefs",
  );
  return applyListCeilings(chosen, "mcp", {
    runtimeMax: {
      present: layers.runtime.present.has("mcpServerRefs"),
      items: layers.runtime.mcpServerRefs ?? [],
    },
    parentPresent: layers.parent?.present.has("mcpServerRefs") === true,
    parentItems: layers.parent?.mcpServerRefs,
    hostPresent: layers.host.present.has("mcpServerRefs"),
    hostItems: layers.host.mcpServerRefs,
    startPointer: "/input/command/mcpServerRefs",
    characterPointer: "/input/layers/character/mcpServerRefs",
  });
}

function mergeReplaceSubsetList<K extends string>(
  envelope: DecodedEnvelope,
  field: "artifactRefs" | "contextSourceRefs" | "collaboratorCharacterRefs",
  capability: AgentMergeCapabilityV1,
  startItems: readonly ExactRef<K>[] | undefined,
): readonly ExactRef<K>[] {
  const { commandPresent, layers } = envelope;
  const startPointer = childPointer("/input/command", field);
  const characterPointer = `/input/layers/character/${field}`;
  const runtimePointer = `/input/layers/runtime/${field}`;
  const chosen = pickReplaceList(
    commandPresent.has(field),
    startItems,
    startPointer,
    layers.character?.present.has(field) === true,
    layers.character?.[field] as readonly ExactRef<K>[] | undefined,
    characterPointer,
    layers.runtime.present.has(field),
    layers.runtime[field] as readonly ExactRef<K>[] | undefined,
    runtimePointer,
  );
  return applyListCeilings(chosen, capability, {
    parentPresent: layers.parent?.present.has(field) === true,
    parentItems: layers.parent?.[field] as readonly ExactRef<K>[] | undefined,
    hostPresent: layers.host.present.has(field),
    hostItems: layers.host[field] as readonly ExactRef<K>[] | undefined,
    startPointer,
    characterPointer,
  });
}

function mergeMemory(envelope: DecodedEnvelope): MemoryRunPolicy | undefined {
  const { command, commandPresent, layers } = envelope;
  let chosenLayer: ChosenLayer = "default";
  let memory: MemoryRunPolicy | undefined;
  let pointer = "/input/command/memory";
  if (commandPresent.has("memory") && command.memory !== undefined) {
    chosenLayer = "start";
    memory = command.memory;
    pointer = "/input/command/memory";
  } else if (layers.character?.present.has("memory") === true && layers.character.memory !== undefined) {
    chosenLayer = "character";
    memory = layers.character.memory;
    pointer = "/input/layers/character/memory";
  } else if (layers.runtime.present.has("memory") && layers.runtime.memory !== undefined) {
    chosenLayer = "runtime";
    memory = layers.runtime.memory;
    pointer = "/input/layers/runtime/memory";
  }
  if (memory === undefined) return undefined;

  const result: {
    schemaVersion: 1;
    inject: boolean;
    scopes?: readonly MemoryScope[];
    writePolicy?: MemoryWritePolicy;
  } = {
    schemaVersion: 1,
    inject: memory.inject,
  };
  if (memory.scopes !== undefined) result.scopes = memory.scopes;
  if (memory.writePolicy !== undefined) result.writePolicy = memory.writePolicy;

  const ceilings = [layers.runtime, layers.parent, layers.host];
  for (const layer of ceilings) {
    if (layer === undefined || !layer.present.has("memory") || layer.memory === undefined) continue;
    const ceiling = layer.memory;
    if (result.inject === true && ceiling.inject === false) {
      if (isExplicit(chosenLayer)) denyEscalate(childPointer(pointer, "inject"), chosenLayer, "memory");
      result.inject = false;
    }
    if (result.writePolicy !== undefined && ceiling.writePolicy !== undefined) {
      if (WRITE_RANK[result.writePolicy] > WRITE_RANK[ceiling.writePolicy]) {
        if (isExplicit(chosenLayer)) denyEscalate(childPointer(pointer, "writePolicy"), chosenLayer, "memory");
        result.writePolicy = ceiling.writePolicy;
      }
    }
    if (ceiling.scopes !== undefined) {
      const ceilingSet = new Set<string>(ceiling.scopes);
      if (result.scopes !== undefined) {
        const extra = result.scopes.some((scope) => !ceilingSet.has(scope));
        if (extra && isExplicit(chosenLayer)) {
          denyEscalate(childPointer(pointer, "scopes"), chosenLayer, "memory");
        }
        const clipped = MEMORY_SCOPES.filter((scope) => result.scopes?.includes(scope) === true && ceilingSet.has(scope));
        if (clipped.length === 0) delete result.scopes;
        else result.scopes = Object.freeze(clipped);
      }
    }
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    inject: result.inject,
    ...(result.scopes !== undefined ? { scopes: Object.freeze([...result.scopes]) } : {}),
    ...(result.writePolicy !== undefined ? { writePolicy: result.writePolicy } : {}),
  });
}

function mergeMode(envelope: DecodedEnvelope): AgentExecutionMode {
  const { command, commandPresent, layers } = envelope;
  let chosenLayer: ChosenLayer = "default";
  let mode: AgentExecutionMode = "build";
  let pointer = "/input/command/mode";
  if (commandPresent.has("mode") && command.mode !== undefined) {
    chosenLayer = "start";
    mode = command.mode;
    pointer = "/input/command/mode";
  } else if (layers.character?.present.has("mode") === true && layers.character.mode !== undefined) {
    chosenLayer = "character";
    mode = layers.character.mode;
    pointer = "/input/layers/character/mode";
  } else if (layers.runtime.present.has("mode") && layers.runtime.mode !== undefined) {
    chosenLayer = "runtime";
    mode = layers.runtime.mode;
    pointer = "/input/layers/runtime/mode";
  }
  const ceilings = [layers.parent, layers.host];
  for (const layer of ceilings) {
    if (layer === undefined || !layer.present.has("mode") || layer.mode === undefined) continue;
    if (mode !== layer.mode) {
      if (isExplicit(chosenLayer)) denyEscalate(pointer, chosenLayer, "mode");
      mode = layer.mode;
    }
  }
  return mode;
}

function mergeRefinement(envelope: DecodedEnvelope): RefinementMode | undefined {
  const { command, commandPresent, layers } = envelope;
  let chosenLayer: ChosenLayer = "default";
  let refinement: RefinementMode | undefined;
  let pointer = "/input/command/refinement";
  if (commandPresent.has("refinement") && command.refinement !== undefined) {
    chosenLayer = "start";
    refinement = command.refinement;
    pointer = "/input/command/refinement";
  } else if (layers.character?.present.has("refinement") === true && layers.character.refinement !== undefined) {
    chosenLayer = "character";
    refinement = layers.character.refinement;
    pointer = "/input/layers/character/refinement";
  } else if (layers.runtime.present.has("refinement") && layers.runtime.refinement !== undefined) {
    chosenLayer = "runtime";
    refinement = layers.runtime.refinement;
    pointer = "/input/layers/runtime/refinement";
  }
  if (refinement === undefined) return undefined;
  const ceilings = [layers.runtime, layers.parent, layers.host];
  for (const layer of ceilings) {
    if (layer === undefined || !layer.present.has("refinement") || layer.refinement === undefined) continue;
    if (refinement === "on" && layer.refinement === "off") {
      if (isExplicit(chosenLayer)) denyEscalate(pointer, chosenLayer, "refinement");
      refinement = "off";
    }
  }
  return refinement;
}

function mergePermissionProfile(envelope: DecodedEnvelope): AgentPermissionProfileRequest | undefined {
  if (envelope.policySource.kind !== "selected") return undefined;
  const profile = envelope.command.permissionProfile;
  if (profile === undefined) failShape("/input/policySource");
  const ceilings = [
    envelope.layers.character,
    envelope.layers.runtime,
    envelope.layers.parent,
    envelope.layers.host,
  ];
  for (const layer of ceilings) {
    if (layer === undefined || !layer.present.has("permissionProfile") || layer.permissionProfile === undefined) {
      continue;
    }
    const ceiling = layer.permissionProfile;
    if (POSTURE_RANK[profile.posture] > POSTURE_RANK[ceiling.posture]) {
      denyEscalate("/input/command/permissionProfile/posture", "start", "permissions");
    }
    if (!isSubset(profile.ruleSetRefs, ceiling.ruleSetRefs)) {
      denyEscalate("/input/command/permissionProfile/ruleSetRefs", "start", "permissions");
    }
  }
  return copyProfile(profile);
}

function budgetHas(
  budget: AgentBudget,
  dimension: AgentBudgetDimension,
): boolean {
  if (dimension === "maxCostMicrounits") {
    return Object.prototype.hasOwnProperty.call(budget, "maxCostMicrounits") && budget.maxCostMicrounits !== undefined;
  }
  return true;
}

function budgetValue(budget: AgentBudget, dimension: AgentBudgetDimension): number | undefined {
  if (dimension === "maxCostMicrounits") return budget.maxCostMicrounits;
  return budget[dimension];
}

function mergeBudget(envelope: DecodedEnvelope): AgentBudget | undefined {
  type Source = Readonly<{
    layer: AgentMergeLayerNameV1;
    pointer: string;
    budget: AgentBudget;
  }>;
  const sources: Source[] = [];
  if (envelope.commandPresent.has("budget") && envelope.command.budget !== undefined) {
    sources.push({
      layer: "start",
      pointer: "/input/command/budget",
      budget: envelope.command.budget,
    });
  }
  if (envelope.layers.character?.present.has("budget") === true && envelope.layers.character.budget !== undefined) {
    sources.push({
      layer: "character",
      pointer: "/input/layers/character/budget",
      budget: envelope.layers.character.budget,
    });
  }
  if (envelope.layers.runtime.present.has("budget") && envelope.layers.runtime.budget !== undefined) {
    sources.push({
      layer: "runtime",
      pointer: "/input/layers/runtime/budget",
      budget: envelope.layers.runtime.budget,
    });
  }
  if (envelope.layers.parent?.present.has("budget") === true && envelope.layers.parent.budget !== undefined) {
    sources.push({
      layer: "parent",
      pointer: "/input/layers/parent/budget",
      budget: envelope.layers.parent.budget,
    });
  }
  if (envelope.layers.host.present.has("budget") && envelope.layers.host.budget !== undefined) {
    sources.push({
      layer: "host",
      pointer: "/input/layers/host/budget",
      budget: envelope.layers.host.budget,
    });
  }
  if (sources.length === 0) return undefined;

  const explicit = sources[0];
  if (explicit !== undefined && (explicit.layer === "start" || explicit.layer === "character")) {
    for (const dimension of BUDGET_DECLARED) {
      if (!budgetHas(explicit.budget, dimension)) continue;
      const explicitValue = budgetValue(explicit.budget, dimension);
      if (explicitValue === undefined) continue;
      for (const source of sources) {
        if (source.layer === explicit.layer) continue;
        if (!budgetHas(source.budget, dimension)) continue;
        const ceilingValue = budgetValue(source.budget, dimension);
        if (ceilingValue === undefined) continue;
        if (agentBudgetHostExceeded(explicitValue, ceilingValue)) {
          denyEscalate(childPointer(explicit.pointer, dimension), explicit.layer, "budget");
        }
      }
    }
  }

  const result: {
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
  for (const dimension of BUDGET_REQUIRED) {
    let minimum: number | undefined;
    let missingPointer: string | undefined;
    for (const source of sources) {
      if (missingPointer === undefined) missingPointer = childPointer(source.pointer, dimension);
      const value = budgetValue(source.budget, dimension);
      if (value === undefined) continue;
      minimum = minimum === undefined || value < minimum ? value : minimum;
    }
    if (minimum === undefined) {
      fail("AGENT_INPUT_INVALID", "invalid_value", missingPointer ?? "/input/command/budget", {
        limit: agentBudgetBounds(dimension).min,
      });
    }
    result[dimension] = minimum;
  }
  let cost: number | undefined;
  for (const source of sources) {
    if (!budgetHas(source.budget, "maxCostMicrounits")) continue;
    const value = source.budget.maxCostMicrounits;
    if (value === undefined) continue;
    cost = cost === undefined || value < cost ? value : cost;
  }
  if (cost !== undefined) result.maxCostMicrounits = cost;
  return Object.freeze(result);
}

function mergedResult(
  envelope: DecodedEnvelope,
  parts: Readonly<{
    modelResolution?: ModelResolutionRequest;
    skillRefs: readonly ExactRef<"skill">[];
    skillIntents?: readonly PreparedSkillIntent[];
    toolRefs: readonly ExactRef<"tool">[];
    mcpServerRefs: readonly ExactRef<"mcp-server">[];
    artifactRefs: readonly ExactRef<"artifact">[];
    contextSourceRefs: readonly ExactRef<"context-source">[];
    collaboratorCharacterRefs: readonly ExactRef<"character">[];
    memory?: MemoryRunPolicy;
    mode: AgentExecutionMode;
    refinement?: RefinementMode;
    permissionProfile?: AgentPermissionProfileRequest;
    budget?: AgentBudget;
  }>,
): AgentMergedResolutionV1 {
  const result: {
    status: "merged";
    executor: AgentExecutorSelectionV1;
    policySource: AgentPolicySourceV1;
    modelResolution?: ModelResolutionRequest;
    skillRefs: readonly ExactRef<"skill">[];
    skillIntents?: readonly PreparedSkillIntent[];
    toolRefs: readonly ExactRef<"tool">[];
    mcpServerRefs: readonly ExactRef<"mcp-server">[];
    artifactRefs: readonly ExactRef<"artifact">[];
    contextSourceRefs: readonly ExactRef<"context-source">[];
    collaboratorCharacterRefs: readonly ExactRef<"character">[];
    memory?: MemoryRunPolicy;
    mode: AgentExecutionMode;
    refinement?: RefinementMode;
    permissionProfile?: AgentPermissionProfileRequest;
    budget?: AgentBudget;
  } = {
    status: "merged",
    executor: copyExecutor(envelope.executor),
    policySource: copyPolicySource(envelope.policySource),
    skillRefs: parts.skillRefs,
    toolRefs: parts.toolRefs,
    mcpServerRefs: parts.mcpServerRefs,
    artifactRefs: parts.artifactRefs,
    contextSourceRefs: parts.contextSourceRefs,
    collaboratorCharacterRefs: parts.collaboratorCharacterRefs,
    mode: parts.mode,
  };
  if (parts.modelResolution !== undefined) result.modelResolution = parts.modelResolution;
  if (parts.skillIntents !== undefined) result.skillIntents = parts.skillIntents;
  if (parts.memory !== undefined) result.memory = parts.memory;
  if (parts.refinement !== undefined) result.refinement = parts.refinement;
  if (parts.permissionProfile !== undefined) result.permissionProfile = parts.permissionProfile;
  if (parts.budget !== undefined) result.budget = parts.budget;
  return Object.freeze(result);
}

function rejectedResult(error: AgentMergeError): AgentMergedResolutionV1 {
  return Object.freeze({
    status: "rejected",
    error,
  });
}

function mergeInner(input: unknown): AgentMergedResolutionV1 {
  const envelope = decodeEnvelope(input);
  const modelResolution = mergeModelResolution(envelope);
  const skillRefs = mergeSkillRefs(envelope);
  const skillIntents = mergeSkillIntents(envelope, skillRefs);
  const toolRefs = mergeToolRefs(envelope);
  const mcpServerRefs = mergeMcpServerRefs(envelope);
  const artifactRefs = mergeReplaceSubsetList(
    envelope,
    "artifactRefs",
    "artifact",
    envelope.command.artifactRefs,
  );
  const contextSourceRefs = mergeReplaceSubsetList(
    envelope,
    "contextSourceRefs",
    "context-source",
    envelope.command.contextSourceRefs,
  );
  const collaboratorCharacterRefs = mergeReplaceSubsetList(
    envelope,
    "collaboratorCharacterRefs",
    "collaborator",
    envelope.command.collaboratorCharacterRefs,
  );
  const memory = mergeMemory(envelope);
  const mode = mergeMode(envelope);
  const refinement = mergeRefinement(envelope);
  const permissionProfile = mergePermissionProfile(envelope);
  const budget = mergeBudget(envelope);
  const parts: {
    modelResolution?: ModelResolutionRequest;
    skillRefs: readonly ExactRef<"skill">[];
    skillIntents?: readonly PreparedSkillIntent[];
    toolRefs: readonly ExactRef<"tool">[];
    mcpServerRefs: readonly ExactRef<"mcp-server">[];
    artifactRefs: readonly ExactRef<"artifact">[];
    contextSourceRefs: readonly ExactRef<"context-source">[];
    collaboratorCharacterRefs: readonly ExactRef<"character">[];
    memory?: MemoryRunPolicy;
    mode: AgentExecutionMode;
    refinement?: RefinementMode;
    permissionProfile?: AgentPermissionProfileRequest;
    budget?: AgentBudget;
  } = {
    skillRefs,
    toolRefs,
    mcpServerRefs,
    artifactRefs,
    contextSourceRefs,
    collaboratorCharacterRefs,
    mode,
  };
  if (modelResolution !== undefined) parts.modelResolution = modelResolution;
  if (skillIntents !== undefined) parts.skillIntents = skillIntents;
  if (memory !== undefined) parts.memory = memory;
  if (refinement !== undefined) parts.refinement = refinement;
  if (permissionProfile !== undefined) parts.permissionProfile = permissionProfile;
  if (budget !== undefined) parts.budget = budget;
  return mergedResult(envelope, parts);
}

export function mergeResolutionV1(input: unknown): AgentMergedResolutionV1 {
  try {
    return mergeInner(input);
  } catch (caught) {
    if (caught instanceof DecodeFailure) return rejectedResult(caught.error);
    return rejectedResult(fallbackFactoryError());
  }
}
