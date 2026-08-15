import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import { encodeCanonicalJsonValueV1 } from "../../kernel/canonical-json.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import { sha256Digest } from "../../kernel/sha256.js";
import {
  agentBudgetBounds,
  type AgentBudget,
  type AgentBudgetDimension,
} from "../domain/budget.js";
import { isAgentExecutionMode, type AgentExecutionMode } from "../domain/execution-mode.js";
import {
  computeReceiptFingerprint,
  computeReceiptRowId,
  type AgentExecutorReceiptV1,
} from "../domain/resolution-receipt.js";
import type { AgentExecutorSelectionV1 } from "./default-executor-resolver.js";
import { mergeResolutionV1 } from "./resolution-merge.js";

export type AgentExplanationErrorCode =
  | "RESOLUTION_RECEIPT_INVALID"
  | "EXPLANATION_NOT_AUTHORIZED";

export type AgentExplanationReasonCode =
  | "unknown_key"
  | "missing_field"
  | "invalid_shape"
  | "invalid_value"
  | "duplicate_ref"
  | "invalid_ref"
  | "forbidden_snapshot_key"
  | "receipt_not_committed"
  | "receipt_mismatch"
  | "receipt_fingerprint_mismatch"
  | "merge_not_committed"
  | "not_authorized";

export type AgentExplanationSafeContext = Readonly<{
  field: string;
  reasonCode: AgentExplanationReasonCode;
  limit?: number;
  refKind?: string;
  refId?: string;
  refRevision?: number;
}>;

export type AgentExplanationError = Readonly<{
  name: "AgentExplanationError";
  code: AgentExplanationErrorCode;
  category: "validation" | "conflict" | "policy";
  retryable: false;
  recovery: "none";
  safeContext: AgentExplanationSafeContext;
}>;

export type AgentExplanationRefKindV1 =
  | "character"
  | "skill"
  | "tool"
  | "mcp-server"
  | "context-source";

export type AgentExplanationSelectedReasonV1 =
  | "default_executor"
  | "selected_by_character"
  | "selected_by_start"
  | "selected_by_runtime"
  | "default_mode_build"
  | "clipped_by_host"
  | "clipped_by_parent";

export type AgentExplanationRemovedReasonV1 =
  | "start_denylist"
  | "character_denylist"
  | "runtime_denylist"
  | "parent_denylist"
  | "host_denylist"
  | "host_unavailable"
  | "clipped_by_parent"
  | "clipped_by_host"
  | "not_in_start_allowlist"
  | "not_in_character_set"
  | "not_in_runtime_set";

export type AgentExplanationEntryV1 = Readonly<{
  field: string;
  ref?: ExactRef<AgentExplanationRefKindV1>;
  reasonCode: AgentExplanationSelectedReasonV1 | AgentExplanationRemovedReasonV1;
}>;

export type AgentResolutionExplanationV1 = Readonly<{
  receiptRef: ExactRef<"agent-resolution-receipt">;
  selected: readonly AgentExplanationEntryV1[];
  removed: readonly AgentExplanationEntryV1[];
  runtimeCeilingHash: `sha256:${string}`;
  truncated: boolean;
  schemaVersion: 1;
}>;

export type AgentExplainResultV1 =
  | Readonly<{
      status: "explained";
      explanation: AgentResolutionExplanationV1;
    }>
  | Readonly<{
      status: "rejected";
      error: AgentExplanationError;
    }>;

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

type ChosenLayer = "start" | "character" | "runtime" | "default";

type DecodedReceiptRef = Readonly<{
  kind: string;
  id: string;
  revision: number;
}>;

type DecodedLayer = Readonly<{
  name: "runtime" | "character" | "parent" | "host";
  present: ReadonlySet<string>;
  values: ReadonlyMap<string, unknown>;
  ref?: ExactRef<"character">;
}>;

type DecodedLayers = Readonly<{
  runtime: DecodedLayer;
  host: DecodedLayer;
  character?: DecodedLayer;
  parent?: DecodedLayer;
}>;

type DecodedCommand = Readonly<{
  present: ReadonlySet<string>;
  values: ReadonlyMap<string, unknown>;
  sessionRef: ExactRef<"session">;
  idempotencyKey: string;
}>;

type DecodedReceipt = Readonly<{
  ref: DecodedReceiptRef;
  sessionRef: ExactRef<"session">;
  state: unknown;
  executor: AgentExecutorReceiptV1;
  skillRefs: readonly ExactRef<"skill">[];
  toolRefs: readonly ExactRef<"tool">[];
  mcpServerRefs: readonly ExactRef<"mcp-server">[];
  contextMountRefs: readonly ExactRef<"context-source">[];
  mode: AgentExecutionMode;
  inputFingerprint: `sha256:${string}`;
  receiptFingerprint: `sha256:${string}`;
  schemaVersion: unknown;
  budget?: AgentBudget;
}>;

type DecodedEnvelope = Readonly<{
  owner: OwnerScope;
  receipt: DecodedReceipt;
  command: DecodedCommand;
  commandRaw: unknown;
  executor: AgentExecutorSelectionV1;
  executorRaw: unknown;
  policySourceRaw: unknown;
  layers: DecodedLayers;
  layersRaw: unknown;
  redactionProfile: unknown;
  idempotencyKey: string;
}>;

type FactoryExtras = Readonly<{
  limit?: number;
  refKind?: string;
  refId?: string;
  refRevision?: number;
}>;

const UTF8 = new TextEncoder();

const FINGERPRINT_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

const RUNTIME_CEILING_PREFIX = "prologue-agent-runtime-ceiling-v1\0";

const ENVELOPE_DECLARED = Object.freeze([
  "schemaVersion",
  "owner",
  "receipt",
  "command",
  "executor",
  "policySource",
  "layers",
  "redaction",
  "idempotencyKey",
] as const);
const ENVELOPE_REQUIRED = ENVELOPE_DECLARED;
const ENVELOPE_ALLOWLIST = new Set<string>(ENVELOPE_DECLARED);

const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const OWNER_ALLOWLIST = new Set<string>(OWNER_KEYS);

const REDACTION_KEYS = Object.freeze(["schemaVersion", "profile"] as const);
const REDACTION_ALLOWLIST = new Set<string>(REDACTION_KEYS);

const RECEIPT_DECLARED = Object.freeze([
  "ref",
  "sessionRef",
  "state",
  "executor",
  "skillRefs",
  "toolRefs",
  "mcpServerRefs",
  "contextMountRefs",
  "mode",
  "inputFingerprint",
  "receiptFingerprint",
  "schemaVersion",
  "budget",
] as const);
const RECEIPT_REQUIRED = Object.freeze([
  "ref",
  "sessionRef",
  "state",
  "executor",
  "skillRefs",
  "toolRefs",
  "mcpServerRefs",
  "contextMountRefs",
  "mode",
  "inputFingerprint",
  "receiptFingerprint",
  "schemaVersion",
] as const);
const RECEIPT_ALLOWLIST = new Set<string>(RECEIPT_DECLARED);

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

const RUNTIME_CEILING_KEYS = Object.freeze([
  "skillRefs",
  "toolRefs",
  "toolDenylist",
  "unavailableToolRefs",
  "mcpServerRefs",
  "artifactRefs",
  "contextSourceRefs",
  "collaboratorCharacterRefs",
  "allowedModelRefs",
  "allowedPurposes",
  "memory",
  "mode",
  "refinement",
  "permissionProfile",
  "budget",
] as const);

const REF_DECLARED = Object.freeze(["kind", "id", "revision"] as const);
const REF_ALLOWLIST = new Set<string>(REF_DECLARED);

const EXECUTOR_DEFAULT_KEYS = new Set(["kind"]);
const EXECUTOR_CHARACTER_KEYS = new Set(["kind", "ref"]);
const POLICY_ABSENT_KEYS = new Set(["kind"]);
const POLICY_SELECTED_KEYS = new Set(["kind", "permissionProfile"]);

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
  "RESOLUTION_RECEIPT_INVALID",
  "EXPLANATION_NOT_AUTHORIZED",
] as const satisfies readonly AgentExplanationErrorCode[]);

const REASONS_BY_CODE: Readonly<Record<AgentExplanationErrorCode, readonly AgentExplanationReasonCode[]>> = Object.freeze({
  RESOLUTION_RECEIPT_INVALID: Object.freeze([
    "unknown_key",
    "missing_field",
    "invalid_shape",
    "invalid_value",
    "duplicate_ref",
    "invalid_ref",
    "forbidden_snapshot_key",
    "receipt_not_committed",
    "receipt_mismatch",
    "receipt_fingerprint_mismatch",
    "merge_not_committed",
  ] as const),
  EXPLANATION_NOT_AUTHORIZED: Object.freeze(["not_authorized"] as const),
});

const VALIDATION_REASONS = new Set<AgentExplanationReasonCode>([
  "unknown_key",
  "missing_field",
  "invalid_shape",
  "invalid_value",
  "duplicate_ref",
  "invalid_ref",
  "forbidden_snapshot_key",
]);

const APP_ID_PATTERN = /^[a-z0-9]+(?:[._:-][a-z0-9]+)*$/;
const OWNER_SUBJECT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const FIELD_PATTERN = /^\/input(\/[A-Za-z0-9._:~-]+)*$/;
const REF_KIND_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REF_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const FINGERPRINT_PATTERN = /^sha256:[0-9a-f]{64}$/;

const FACTORY_KEYS = new Set([
  "code",
  "field",
  "reasonCode",
  "limit",
  "refKind",
  "refId",
  "refRevision",
]);

const MAX_REVISION = 2_147_483_647;
const MAX_APP_ID_BYTES = 128;
const MAX_OWNER_SUBJECT_BYTES = 256;
const MAX_IDEMPOTENCY_BYTES = 256;
const DEFAULT_LIST_MAX = 64;
const EXPLANATION_BOUND = 128;

class DecodeFailure {
  readonly error: AgentExplanationError;

  constructor(error: AgentExplanationError) {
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

function isErrorCode(value: unknown): value is AgentExplanationErrorCode {
  return typeof value === "string" && (ERROR_CODES as readonly string[]).includes(value);
}

function isReasonCode(value: unknown): value is AgentExplanationReasonCode {
  for (const reasons of Object.values(REASONS_BY_CODE)) {
    if ((reasons as readonly string[]).includes(value as string)) return true;
  }
  return false;
}

function reasonAllowsCode(code: AgentExplanationErrorCode, reasonCode: AgentExplanationReasonCode): boolean {
  return (REASONS_BY_CODE[code] as readonly AgentExplanationReasonCode[]).includes(reasonCode);
}

function categoryFor(code: AgentExplanationErrorCode, reasonCode: AgentExplanationReasonCode): AgentExplanationError["category"] {
  if (code === "EXPLANATION_NOT_AUTHORIZED") return "policy";
  return VALIDATION_REASONS.has(reasonCode) ? "validation" : "conflict";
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

function fallbackFactoryError(): AgentExplanationError {
  return Object.freeze({
    name: "AgentExplanationError",
    code: "RESOLUTION_RECEIPT_INVALID",
    category: "validation",
    retryable: false,
    recovery: "none",
    safeContext: Object.freeze({
      field: "/input",
      reasonCode: "invalid_shape",
    }),
  });
}

export function createAgentExplanationError(input: unknown): AgentExplanationError {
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

    if (reasonCode === "duplicate_ref" || reasonCode === "invalid_ref") {
      if (hasLimit) return fallbackFactoryError();
      if (hasRefKind || hasRefId || hasRefRevision) {
        if (!hasRefKind || !hasRefId || !hasRefRevision) return fallbackFactoryError();
        if (!isSafeKind(refKind) || !isSafeId(refId) || !isSafeRevision(refRevision)) {
          return fallbackFactoryError();
        }
      }
    } else if (reasonCode === "invalid_value") {
      if (hasRefKind || hasRefId || hasRefRevision) return fallbackFactoryError();
      if (hasLimit && !isFiniteInteger(limit)) return fallbackFactoryError();
    } else if (hasLimit || hasRefKind || hasRefId || hasRefRevision) {
      return fallbackFactoryError();
    }

    const safeContext: {
      field: string;
      reasonCode: AgentExplanationReasonCode;
      limit?: number;
      refKind?: string;
      refId?: string;
      refRevision?: number;
    } = { field, reasonCode };
    if (reasonCode === "invalid_value" && hasLimit) {
      safeContext.limit = limit as number;
    }
    if (
      (reasonCode === "duplicate_ref" || reasonCode === "invalid_ref") &&
      hasRefKind &&
      hasRefId &&
      hasRefRevision
    ) {
      safeContext.refKind = refKind as string;
      safeContext.refId = refId as string;
      safeContext.refRevision = refRevision as number;
    }
    return Object.freeze({
      name: "AgentExplanationError",
      code,
      category: categoryFor(code, reasonCode),
      retryable: false,
      recovery: "none",
      safeContext: Object.freeze(safeContext),
    });
  } catch {
    return fallbackFactoryError();
  }
}

function fail(
  code: AgentExplanationErrorCode,
  reasonCode: AgentExplanationReasonCode,
  field: string,
  extras?: FactoryExtras,
): never {
  const payload: {
    code: AgentExplanationErrorCode;
    reasonCode: AgentExplanationReasonCode;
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
  throw new DecodeFailure(createAgentExplanationError(payload));
}

function failShape(pointer: string): never {
  fail("RESOLUTION_RECEIPT_INVALID", "invalid_shape", pointer);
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
    fail("RESOLUTION_RECEIPT_INVALID", "forbidden_snapshot_key", childPointer(pointer, snapshotHit));
  }
}

function scanEnvelopeForbidden(keys: readonly string[]): void {
  const snapshotHit = minUtf16(keys.filter((key) => SNAPSHOT_FORBIDDEN_SET.has(key)));
  if (snapshotHit !== undefined) {
    fail("RESOLUTION_RECEIPT_INVALID", "forbidden_snapshot_key", childPointer("/input", snapshotHit));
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

function sameRefList(left: readonly ExactRef<string>[], right: readonly ExactRef<string>[]): boolean {
  if (left.length !== right.length) return false;
  const sortedLeft = sortRefs(left);
  const sortedRight = sortRefs(right);
  for (let index = 0; index < sortedLeft.length; index += 1) {
    const leftRef = sortedLeft[index];
    const rightRef = sortedRight[index];
    if (leftRef === undefined || rightRef === undefined || !sameRef(leftRef, rightRef)) return false;
  }
  return true;
}

function decodeExactRef<K extends string>(
  value: unknown,
  pointer: string,
  expectedKind: K,
  reason: "invalid_shape" | "invalid_ref",
): ExactRef<K> {
  const object = requireObject(value, pointer);
  scanForbidden(object.keys, pointer);
  const unknown = extraKey(object.keys, REF_ALLOWLIST);
  if (unknown !== undefined) {
    fail("RESOLUTION_RECEIPT_INVALID", "unknown_key", childPointer(pointer, unknown));
  }
  const missing = firstMissing(object.values, REF_DECLARED);
  if (missing !== undefined) {
    fail("RESOLUTION_RECEIPT_INVALID", "missing_field", childPointer(pointer, missing));
  }
  try {
    return copyRef(validateExactRef(value, expectedKind));
  } catch {
    fail("RESOLUTION_RECEIPT_INVALID", reason, pointer);
  }
}

function decodeExactRefList<K extends string>(
  value: unknown,
  pointer: string,
  expectedKind: K,
  reason: "invalid_shape" | "invalid_ref",
): readonly ExactRef<K>[] {
  const items = requireArray(value, pointer);
  if (items.length > DEFAULT_LIST_MAX) {
    fail("RESOLUTION_RECEIPT_INVALID", "invalid_value", pointer, { limit: DEFAULT_LIST_MAX });
  }
  const decoded: ExactRef<K>[] = [];
  for (let index = 0; index < items.length; index += 1) {
    decoded.push(decodeExactRef(items[index], childPointer(pointer, String(index)), expectedKind, reason));
  }
  const seen = new Set<string>();
  for (let index = 0; index < decoded.length; index += 1) {
    const ref = decoded[index];
    if (ref === undefined) continue;
    const key = refTripleKey(ref);
    if (seen.has(key)) {
      fail("RESOLUTION_RECEIPT_INVALID", "duplicate_ref", childPointer(pointer, String(index)), {
        refKind: ref.kind,
        refId: ref.id,
        refRevision: ref.revision,
      });
    }
    seen.add(key);
  }
  return Object.freeze(decoded.map(copyRef));
}

function decodeBoundedString(
  value: unknown,
  pointer: string,
  minBytes: number,
  maxBytes: number,
  pattern: RegExp,
): string {
  if (typeof value !== "string") {
    fail("RESOLUTION_RECEIPT_INVALID", "invalid_value", pointer);
  }
  if (hasNulOrUnpairedSurrogate(value)) {
    fail("RESOLUTION_RECEIPT_INVALID", "invalid_value", pointer);
  }
  const bytes = utf8ByteLength(value);
  if (bytes < minBytes) {
    fail("RESOLUTION_RECEIPT_INVALID", "invalid_value", pointer, { limit: minBytes });
  }
  if (bytes > maxBytes) {
    fail("RESOLUTION_RECEIPT_INVALID", "invalid_value", pointer, { limit: maxBytes });
  }
  if (!pattern.test(value)) {
    fail("RESOLUTION_RECEIPT_INVALID", "invalid_value", pointer);
  }
  return value;
}

function decodeOwner(value: unknown): OwnerScope {
  const object = requireObject(value, "/input/owner");
  const unknown = extraKey(object.keys, OWNER_ALLOWLIST);
  if (unknown !== undefined) {
    fail("RESOLUTION_RECEIPT_INVALID", "unknown_key", childPointer("/input/owner", unknown));
  }
  const missing = firstMissing(object.values, OWNER_KEYS);
  if (missing !== undefined) {
    fail("RESOLUTION_RECEIPT_INVALID", "missing_field", childPointer("/input/owner", missing));
  }
  const appId = decodeBoundedString(
    object.values.get("appId"),
    "/input/owner/appId",
    1,
    MAX_APP_ID_BYTES,
    APP_ID_PATTERN,
  );
  const ownerSubjectId = decodeBoundedString(
    object.values.get("ownerSubjectId"),
    "/input/owner/ownerSubjectId",
    1,
    MAX_OWNER_SUBJECT_BYTES,
    OWNER_SUBJECT_PATTERN,
  );
  return Object.freeze({ appId, ownerSubjectId });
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
    fail("RESOLUTION_RECEIPT_INVALID", "invalid_value", pointer, { limit: bounds.min });
  }
  if (value > bounds.max) {
    fail("RESOLUTION_RECEIPT_INVALID", "invalid_value", pointer, { limit: bounds.max });
  }
  return value;
}

function decodeBudget(value: unknown, pointer: string): AgentBudget {
  const object = requireObject(value, pointer);
  scanForbidden(object.keys, pointer);
  const unknown = extraKey(object.keys, BUDGET_ALLOWLIST);
  if (unknown !== undefined) {
    fail("RESOLUTION_RECEIPT_INVALID", "unknown_key", childPointer(pointer, unknown));
  }
  for (const dimension of BUDGET_REQUIRED) {
    if (!object.values.has(dimension)) {
      fail("RESOLUTION_RECEIPT_INVALID", "invalid_value", childPointer(pointer, dimension), {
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

function budgetHas(budget: AgentBudget, dimension: AgentBudgetDimension): boolean {
  if (dimension === "maxCostMicrounits") {
    return Object.prototype.hasOwnProperty.call(budget, "maxCostMicrounits") && budget.maxCostMicrounits !== undefined;
  }
  return true;
}

function budgetValue(budget: AgentBudget, dimension: AgentBudgetDimension): number | undefined {
  if (dimension === "maxCostMicrounits") return budget.maxCostMicrounits;
  return budget[dimension];
}

function sameBudget(left: AgentBudget | undefined, right: AgentBudget | undefined): boolean {
  if (left === undefined && right === undefined) return true;
  if (left === undefined || right === undefined) return false;
  for (const dimension of BUDGET_REQUIRED) {
    if (left[dimension] !== right[dimension]) return false;
  }
  const leftCost = budgetHas(left, "maxCostMicrounits");
  const rightCost = budgetHas(right, "maxCostMicrounits");
  if (leftCost !== rightCost) return false;
  if (leftCost && left.maxCostMicrounits !== right.maxCostMicrounits) return false;
  return true;
}

function budgetMinChanged(base: AgentBudget, ceiling: AgentBudget): boolean {
  for (const dimension of BUDGET_DECLARED) {
    if (!budgetHas(base, dimension) || !budgetHas(ceiling, dimension)) continue;
    const baseValue = budgetValue(base, dimension);
    const ceilingValue = budgetValue(ceiling, dimension);
    if (baseValue === undefined || ceilingValue === undefined) continue;
    if (ceilingValue < baseValue) return true;
  }
  return false;
}

function decodeExecutor(value: unknown, pointer: string): AgentExecutorSelectionV1 {
  const object = requireObject(value, pointer);
  if (!object.values.has("kind")) {
    fail("RESOLUTION_RECEIPT_INVALID", "missing_field", childPointer(pointer, "kind"));
  }
  const kind = object.values.get("kind");
  if (kind !== "default" && kind !== "character") {
    fail("RESOLUTION_RECEIPT_INVALID", "invalid_value", childPointer(pointer, "kind"));
  }
  const allowlist = kind === "default" ? EXECUTOR_DEFAULT_KEYS : EXECUTOR_CHARACTER_KEYS;
  const unknown = extraKey(object.keys, allowlist);
  if (unknown !== undefined) {
    fail("RESOLUTION_RECEIPT_INVALID", "unknown_key", childPointer(pointer, unknown));
  }
  if (kind === "default") {
    return Object.freeze({ kind: "default" });
  }
  if (!object.values.has("ref")) {
    fail("RESOLUTION_RECEIPT_INVALID", "missing_field", childPointer(pointer, "ref"));
  }
  const reason = pointer.startsWith("/input/receipt") ? "invalid_ref" : "invalid_shape";
  const ref = decodeExactRef(object.values.get("ref"), childPointer(pointer, "ref"), "character", reason);
  return Object.freeze({ kind: "character", ref });
}

function sameExecutor(left: AgentExecutorReceiptV1, right: AgentExecutorReceiptV1): boolean {
  if (left.kind !== right.kind) return false;
  if (left.kind === "default" || right.kind === "default") return left.kind === "default" && right.kind === "default";
  return sameRef(left.ref, right.ref);
}

function decodeReceiptRef(value: unknown): DecodedReceiptRef {
  const pointer = "/input/receipt/ref";
  const object = requireObject(value, pointer);
  scanForbidden(object.keys, pointer);
  const unknown = extraKey(object.keys, REF_ALLOWLIST);
  if (unknown !== undefined) {
    fail("RESOLUTION_RECEIPT_INVALID", "unknown_key", childPointer(pointer, unknown));
  }
  const missing = firstMissing(object.values, REF_DECLARED);
  if (missing !== undefined) {
    fail("RESOLUTION_RECEIPT_INVALID", "missing_field", childPointer(pointer, missing));
  }
  const kind = object.values.get("kind");
  const id = object.values.get("id");
  const revision = object.values.get("revision");
  if (typeof kind !== "string" || typeof id !== "string" || typeof revision !== "number") {
    fail("RESOLUTION_RECEIPT_INVALID", "invalid_ref", pointer);
  }
  if (!Number.isInteger(revision) || Object.is(revision, -0)) {
    fail("RESOLUTION_RECEIPT_INVALID", "invalid_ref", pointer);
  }
  return Object.freeze({ kind, id, revision });
}

function decodeFingerprint(value: unknown, pointer: string): `sha256:${string}` {
  if (typeof value !== "string" || hasNulOrUnpairedSurrogate(value) || !FINGERPRINT_PATTERN.test(value)) {
    fail("RESOLUTION_RECEIPT_INVALID", "invalid_value", pointer);
  }
  return value as `sha256:${string}`;
}

function decodeReceipt(value: unknown): DecodedReceipt {
  const object = requireObject(value, "/input/receipt");
  scanForbidden(object.keys, "/input/receipt");
  const unknown = extraKey(object.keys, RECEIPT_ALLOWLIST);
  if (unknown !== undefined) {
    fail("RESOLUTION_RECEIPT_INVALID", "unknown_key", childPointer("/input/receipt", unknown));
  }
  const missing = firstMissing(object.values, RECEIPT_REQUIRED);
  if (missing !== undefined) {
    fail("RESOLUTION_RECEIPT_INVALID", "missing_field", childPointer("/input/receipt", missing));
  }
  const ref = decodeReceiptRef(object.values.get("ref"));
  const sessionRef = decodeExactRef(object.values.get("sessionRef"), "/input/receipt/sessionRef", "session", "invalid_ref");
  const executor = decodeExecutor(object.values.get("executor"), "/input/receipt/executor");
  const skillRefs = decodeExactRefList(object.values.get("skillRefs"), "/input/receipt/skillRefs", "skill", "invalid_ref");
  const toolRefs = decodeExactRefList(object.values.get("toolRefs"), "/input/receipt/toolRefs", "tool", "invalid_ref");
  const mcpServerRefs = decodeExactRefList(
    object.values.get("mcpServerRefs"),
    "/input/receipt/mcpServerRefs",
    "mcp-server",
    "invalid_ref",
  );
  const contextMountRefs = decodeExactRefList(
    object.values.get("contextMountRefs"),
    "/input/receipt/contextMountRefs",
    "context-source",
    "invalid_ref",
  );
  const mode = object.values.get("mode");
  if (!isAgentExecutionMode(mode)) {
    fail("RESOLUTION_RECEIPT_INVALID", "invalid_value", "/input/receipt/mode");
  }
  const inputFingerprint = decodeFingerprint(object.values.get("inputFingerprint"), "/input/receipt/inputFingerprint");
  const receiptFingerprint = decodeFingerprint(
    object.values.get("receiptFingerprint"),
    "/input/receipt/receiptFingerprint",
  );
  const decoded: {
    ref: DecodedReceiptRef;
    sessionRef: ExactRef<"session">;
    state: unknown;
    executor: AgentExecutorReceiptV1;
    skillRefs: readonly ExactRef<"skill">[];
    toolRefs: readonly ExactRef<"tool">[];
    mcpServerRefs: readonly ExactRef<"mcp-server">[];
    contextMountRefs: readonly ExactRef<"context-source">[];
    mode: AgentExecutionMode;
    inputFingerprint: `sha256:${string}`;
    receiptFingerprint: `sha256:${string}`;
    schemaVersion: unknown;
    budget?: AgentBudget;
  } = {
    ref,
    sessionRef,
    state: object.values.get("state"),
    executor,
    skillRefs,
    toolRefs,
    mcpServerRefs,
    contextMountRefs,
    mode,
    inputFingerprint,
    receiptFingerprint,
    schemaVersion: object.values.get("schemaVersion"),
  };
  if (object.values.has("budget")) {
    decoded.budget = decodeBudget(object.values.get("budget"), "/input/receipt/budget");
  }
  return Object.freeze(decoded);
}

function decodeCommand(value: unknown): DecodedCommand {
  const object = requireObject(value, "/input/command");
  scanForbidden(object.keys, "/input/command");
  if (!object.values.has("sessionRef")) {
    fail("RESOLUTION_RECEIPT_INVALID", "missing_field", "/input/command/sessionRef");
  }
  if (!object.values.has("idempotencyKey")) {
    fail("RESOLUTION_RECEIPT_INVALID", "missing_field", "/input/command/idempotencyKey");
  }
  const sessionRef = decodeExactRef(
    object.values.get("sessionRef"),
    "/input/command/sessionRef",
    "session",
    "invalid_shape",
  );
  const idempotencyKey = decodeBoundedString(
    object.values.get("idempotencyKey"),
    "/input/command/idempotencyKey",
    1,
    MAX_IDEMPOTENCY_BYTES,
    IDEMPOTENCY_PATTERN,
  );
  return Object.freeze({
    present: new Set(object.keys),
    values: object.values,
    sessionRef,
    idempotencyKey,
  });
}

function decodePolicySource(value: unknown): void {
  const object = requireObject(value, "/input/policySource");
  if (!object.values.has("kind")) {
    fail("RESOLUTION_RECEIPT_INVALID", "missing_field", "/input/policySource/kind");
  }
  const kind = object.values.get("kind");
  if (kind !== "absent" && kind !== "selected") {
    fail("RESOLUTION_RECEIPT_INVALID", "invalid_value", "/input/policySource/kind");
  }
  const allowlist = kind === "absent" ? POLICY_ABSENT_KEYS : POLICY_SELECTED_KEYS;
  const unknown = extraKey(object.keys, allowlist);
  if (unknown !== undefined) {
    fail("RESOLUTION_RECEIPT_INVALID", "unknown_key", childPointer("/input/policySource", unknown));
  }
  if (kind === "selected" && !object.values.has("permissionProfile")) {
    fail("RESOLUTION_RECEIPT_INVALID", "missing_field", "/input/policySource/permissionProfile");
  }
}

function decodeLayer(
  value: unknown,
  name: DecodedLayer["name"],
  executor: AgentExecutorSelectionV1,
): DecodedLayer {
  const pointer = childPointer("/input/layers", name);
  const object = requireObject(value, pointer);
  scanForbidden(object.keys, pointer);
  const allowlist = name === "character" ? LAYER_CHARACTER_ALLOWLIST : LAYER_PLAIN_ALLOWLIST;
  const unknown = extraKey(object.keys, allowlist);
  if (unknown !== undefined) {
    fail("RESOLUTION_RECEIPT_INVALID", "unknown_key", childPointer(pointer, unknown));
  }
  if (!object.values.has("schemaVersion")) {
    fail("RESOLUTION_RECEIPT_INVALID", "missing_field", childPointer(pointer, "schemaVersion"));
  }
  if (object.values.get("schemaVersion") !== 1) {
    fail("RESOLUTION_RECEIPT_INVALID", "invalid_value", childPointer(pointer, "schemaVersion"));
  }
  const decoded: {
    name: DecodedLayer["name"];
    present: ReadonlySet<string>;
    values: ReadonlyMap<string, unknown>;
    ref?: ExactRef<"character">;
  } = {
    name,
    present: new Set(object.keys),
    values: object.values,
  };
  if (name === "character") {
    if (!object.values.has("ref")) {
      fail("RESOLUTION_RECEIPT_INVALID", "missing_field", childPointer(pointer, "ref"));
    }
    const ref = decodeExactRef(object.values.get("ref"), childPointer(pointer, "ref"), "character", "invalid_shape");
    if (executor.kind !== "character" || !sameRef(ref, executor.ref)) {
      failShape(childPointer(pointer, "ref"));
    }
    decoded.ref = ref;
  }
  return Object.freeze(decoded);
}

function decodeLayers(value: unknown, executor: AgentExecutorSelectionV1): DecodedLayers {
  const object = requireObject(value, "/input/layers");
  const unknown = extraKey(object.keys, LAYERS_ALLOWLIST);
  if (unknown !== undefined) {
    fail("RESOLUTION_RECEIPT_INVALID", "unknown_key", childPointer("/input/layers", unknown));
  }
  const missing = firstMissing(object.values, LAYERS_REQUIRED);
  if (missing !== undefined) {
    fail("RESOLUTION_RECEIPT_INVALID", "missing_field", childPointer("/input/layers", missing));
  }
  if (executor.kind === "default" && object.values.has("character")) {
    fail("RESOLUTION_RECEIPT_INVALID", "unknown_key", "/input/layers/character");
  }
  if (executor.kind === "character" && !object.values.has("character")) {
    fail("RESOLUTION_RECEIPT_INVALID", "missing_field", "/input/layers/character");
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

function decodeRedaction(value: unknown): unknown {
  const object = requireObject(value, "/input/redaction");
  scanForbidden(object.keys, "/input/redaction");
  const unknown = extraKey(object.keys, REDACTION_ALLOWLIST);
  if (unknown !== undefined) {
    fail("RESOLUTION_RECEIPT_INVALID", "unknown_key", childPointer("/input/redaction", unknown));
  }
  if (!object.values.has("schemaVersion")) {
    fail("RESOLUTION_RECEIPT_INVALID", "missing_field", "/input/redaction/schemaVersion");
  }
  if (!object.values.has("profile")) {
    fail("RESOLUTION_RECEIPT_INVALID", "missing_field", "/input/redaction/profile");
  }
  if (object.values.get("schemaVersion") !== 1) {
    fail("RESOLUTION_RECEIPT_INVALID", "invalid_value", "/input/redaction/schemaVersion");
  }
  return object.values.get("profile");
}

function decodeEnvelope(value: unknown): DecodedEnvelope {
  const object = requireObject(value, "/input");
  scanEnvelopeForbidden(object.keys);
  const unknown = extraKey(object.keys, ENVELOPE_ALLOWLIST);
  if (unknown !== undefined) {
    fail("RESOLUTION_RECEIPT_INVALID", "unknown_key", childPointer("/input", unknown));
  }
  const missing = firstMissing(object.values, ENVELOPE_REQUIRED);
  if (missing !== undefined) {
    fail("RESOLUTION_RECEIPT_INVALID", "missing_field", childPointer("/input", missing));
  }
  if (object.values.get("schemaVersion") !== 1) {
    fail("RESOLUTION_RECEIPT_INVALID", "invalid_value", "/input/schemaVersion");
  }
  const owner = decodeOwner(object.values.get("owner"));
  const receipt = decodeReceipt(object.values.get("receipt"));
  const command = decodeCommand(object.values.get("command"));
  const executor = decodeExecutor(object.values.get("executor"), "/input/executor");
  decodePolicySource(object.values.get("policySource"));
  const layers = decodeLayers(object.values.get("layers"), executor);
  const redactionProfile = decodeRedaction(object.values.get("redaction"));
  const idempotencyKey = decodeBoundedString(
    object.values.get("idempotencyKey"),
    "/input/idempotencyKey",
    1,
    MAX_IDEMPOTENCY_BYTES,
    IDEMPOTENCY_PATTERN,
  );
  return Object.freeze({
    owner,
    receipt,
    command,
    commandRaw: object.values.get("command"),
    executor,
    executorRaw: object.values.get("executor"),
    policySourceRaw: object.values.get("policySource"),
    layers,
    layersRaw: object.values.get("layers"),
    redactionProfile,
    idempotencyKey,
  });
}

function chosenListLayer(
  startPresent: boolean,
  characterPresent: boolean,
  runtimePresent: boolean,
): ChosenLayer {
  if (startPresent) return "start";
  if (characterPresent) return "character";
  if (runtimePresent) return "runtime";
  return "default";
}

function selectedReasonForLayer(layer: ChosenLayer): AgentExplanationSelectedReasonV1 | undefined {
  if (layer === "start") return "selected_by_start";
  if (layer === "character") return "selected_by_character";
  if (layer === "runtime") return "selected_by_runtime";
  return undefined;
}

function readRefList<K extends string>(
  value: unknown,
  pointer: string,
  expectedKind: K,
): readonly ExactRef<K>[] {
  return decodeExactRefList(value, pointer, expectedKind, "invalid_shape");
}

function optionalRefList<K extends string>(
  present: ReadonlySet<string>,
  values: ReadonlyMap<string, unknown>,
  key: string,
  pointer: string,
  expectedKind: K,
): readonly ExactRef<K>[] {
  if (!present.has(key)) return Object.freeze([]);
  return readRefList(values.get(key), pointer, expectedKind);
}

function layerList<K extends string>(
  layer: DecodedLayer | undefined,
  key: string,
  expectedKind: K,
): readonly ExactRef<K>[] {
  if (layer === undefined || !layer.present.has(key)) return Object.freeze([]);
  return readRefList(
    layer.values.get(key),
    childPointer(childPointer("/input/layers", layer.name), key),
    expectedKind,
  );
}

function layerHas(layer: DecodedLayer | undefined, key: string): boolean {
  return layer !== undefined && layer.present.has(key);
}

function optionalBudget(layer: DecodedLayer | undefined): AgentBudget | undefined {
  if (layer === undefined || !layer.present.has("budget")) return undefined;
  return decodeBudget(layer.values.get("budget"), childPointer(childPointer("/input/layers", layer.name), "budget"));
}

function addUniverse<K extends string>(
  seen: Map<string, ExactRef<K>>,
  items: readonly ExactRef<K>[],
): void {
  for (const item of items) {
    const key = refTripleKey(item);
    if (!seen.has(key)) seen.set(key, item);
  }
}

function universeMinusReceipt<K extends string>(
  seen: Map<string, ExactRef<K>>,
  receiptList: readonly ExactRef<K>[],
): ExactRef<K>[] {
  const removed: ExactRef<K>[] = [];
  for (const item of seen.values()) {
    if (!containsRef(receiptList, item)) removed.push(item);
  }
  removed.sort(compareRefs);
  return removed;
}

function firstRemovedReason(
  ref: ExactRef<string>,
  kind: "skill" | "tool" | "mcp-server" | "context-source",
  command: DecodedCommand,
  layers: DecodedLayers,
  startList: readonly ExactRef<string>[],
  characterList: readonly ExactRef<string>[],
  runtimeList: readonly ExactRef<string>[],
  parentList: readonly ExactRef<string>[],
  hostList: readonly ExactRef<string>[],
  startKey: string,
  layerKey: string,
): AgentExplanationRemovedReasonV1 | undefined {
  if (kind === "tool") {
    const startDeny = optionalRefList(command.present, command.values, "toolDenylist", "/input/command/toolDenylist", "tool");
    if (containsRef(startDeny, ref)) return "start_denylist";
    const characterDeny = layerList(layers.character, "toolDenylist", "tool");
    if (layerHas(layers.character, "toolDenylist") && containsRef(characterDeny, ref)) return "character_denylist";
    const runtimeDeny = layerList(layers.runtime, "toolDenylist", "tool");
    if (layerHas(layers.runtime, "toolDenylist") && containsRef(runtimeDeny, ref)) return "runtime_denylist";
    const parentDeny = layerList(layers.parent, "toolDenylist", "tool");
    if (layerHas(layers.parent, "toolDenylist") && containsRef(parentDeny, ref)) return "parent_denylist";
    const hostDeny = layerList(layers.host, "toolDenylist", "tool");
    if (layerHas(layers.host, "toolDenylist") && containsRef(hostDeny, ref)) return "host_denylist";
    const unavailableLayers = [layers.runtime, layers.character, layers.parent, layers.host];
    for (const layer of unavailableLayers) {
      if (!layerHas(layer, "unavailableToolRefs")) continue;
      if (containsRef(layerList(layer, "unavailableToolRefs", "tool"), ref)) return "host_unavailable";
    }
  }
  if (layerHas(layers.parent, layerKey) && !containsRef(parentList, ref)) return "clipped_by_parent";
  if (layerHas(layers.host, layerKey) && !containsRef(hostList, ref)) return "clipped_by_host";
  if (command.present.has(startKey) && !containsRef(startList, ref)) return "not_in_start_allowlist";
  if (layerHas(layers.character, layerKey) && !containsRef(characterList, ref)) return "not_in_character_set";
  if (layerHas(layers.runtime, layerKey) && !containsRef(runtimeList, ref)) return "not_in_runtime_set";
  return undefined;
}

function selectedListEntries<K extends AgentExplanationRefKindV1>(
  fieldPrefix: string,
  items: readonly ExactRef<K>[],
  layer: ChosenLayer,
): AgentExplanationEntryV1[] {
  const reason = selectedReasonForLayer(layer);
  if (reason === undefined || items.length === 0) return [];
  return items.map((item, index) => Object.freeze({
    field: `${fieldPrefix}/${index}`,
    ref: copyRef(item),
    reasonCode: reason,
  }));
}

function removedEntries<K extends AgentExplanationRefKindV1>(
  field: string,
  items: readonly ExactRef<K>[],
  reasonOf: (ref: ExactRef<K>) => AgentExplanationRemovedReasonV1 | undefined,
): AgentExplanationEntryV1[] {
  const entries: AgentExplanationEntryV1[] = [];
  for (const item of items) {
    const reason = reasonOf(item);
    if (reason === undefined) continue;
    entries.push(Object.freeze({
      field,
      ref: copyRef(item),
      reasonCode: reason,
    }));
  }
  return entries;
}

function computeRuntimeCeilingHash(runtime: DecodedLayer): `sha256:${string}` {
  const value: Record<string, unknown> = {};
  for (const key of RUNTIME_CEILING_KEYS) {
    if (runtime.present.has(key)) {
      value[key] = runtime.values.get(key);
    }
  }
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value,
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") {
    failShape("/input/layers/runtime");
  }
  const prefix = UTF8.encode(RUNTIME_CEILING_PREFIX);
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return sha256Digest(combined);
}

function projectExplanation(
  envelope: DecodedEnvelope,
  receipt: DecodedReceipt,
): AgentResolutionExplanationV1 {
  const { command, layers, executor } = envelope;
  const selected: AgentExplanationEntryV1[] = [];

  if (executor.kind === "default") {
    selected.push(Object.freeze({
      field: "/executor",
      reasonCode: "default_executor",
    }));
  } else {
    selected.push(Object.freeze({
      field: "/executor",
      ref: copyRef(executor.ref),
      reasonCode: "selected_by_character",
    }));
  }

  const startSkills = optionalRefList(command.present, command.values, "skillRefs", "/input/command/skillRefs", "skill");
  const characterSkills = layerList(layers.character, "skillRefs", "skill");
  const runtimeSkills = layerList(layers.runtime, "skillRefs", "skill");
  const parentSkills = layerList(layers.parent, "skillRefs", "skill");
  const hostSkills = layerList(layers.host, "skillRefs", "skill");
  const skillLayer = chosenListLayer(
    command.present.has("skillRefs"),
    layerHas(layers.character, "skillRefs"),
    layerHas(layers.runtime, "skillRefs"),
  );
  selected.push(...selectedListEntries("/skillRefs", receipt.skillRefs, skillLayer));

  const startTools = optionalRefList(
    command.present,
    command.values,
    "toolAllowlist",
    "/input/command/toolAllowlist",
    "tool",
  );
  const characterTools = layerList(layers.character, "toolRefs", "tool");
  const runtimeTools = layerList(layers.runtime, "toolRefs", "tool");
  const parentTools = layerList(layers.parent, "toolRefs", "tool");
  const hostTools = layerList(layers.host, "toolRefs", "tool");
  const toolLayer = chosenListLayer(
    command.present.has("toolAllowlist"),
    layerHas(layers.character, "toolRefs"),
    layerHas(layers.runtime, "toolRefs"),
  );
  selected.push(...selectedListEntries("/toolRefs", receipt.toolRefs, toolLayer));

  const startMcp = optionalRefList(
    command.present,
    command.values,
    "mcpServerRefs",
    "/input/command/mcpServerRefs",
    "mcp-server",
  );
  const characterMcp = layerList(layers.character, "mcpServerRefs", "mcp-server");
  const runtimeMcp = layerList(layers.runtime, "mcpServerRefs", "mcp-server");
  const parentMcp = layerList(layers.parent, "mcpServerRefs", "mcp-server");
  const hostMcp = layerList(layers.host, "mcpServerRefs", "mcp-server");
  const mcpLayer = chosenListLayer(
    command.present.has("mcpServerRefs"),
    layerHas(layers.character, "mcpServerRefs"),
    layerHas(layers.runtime, "mcpServerRefs"),
  );
  selected.push(...selectedListEntries("/mcpServerRefs", receipt.mcpServerRefs, mcpLayer));

  const startContext = optionalRefList(
    command.present,
    command.values,
    "contextSourceRefs",
    "/input/command/contextSourceRefs",
    "context-source",
  );
  const characterContext = layerList(layers.character, "contextSourceRefs", "context-source");
  const runtimeContext = layerList(layers.runtime, "contextSourceRefs", "context-source");
  const parentContext = layerList(layers.parent, "contextSourceRefs", "context-source");
  const hostContext = layerList(layers.host, "contextSourceRefs", "context-source");
  const contextLayer = chosenListLayer(
    command.present.has("contextSourceRefs"),
    layerHas(layers.character, "contextSourceRefs"),
    layerHas(layers.runtime, "contextSourceRefs"),
  );
  selected.push(...selectedListEntries("/contextMountRefs", receipt.contextMountRefs, contextLayer));

  const modeLayer = chosenListLayer(
    command.present.has("mode"),
    layerHas(layers.character, "mode"),
    layerHas(layers.runtime, "mode"),
  );
  selected.push(Object.freeze({
    field: "/mode",
    reasonCode: modeLayer === "default"
      ? "default_mode_build"
      : modeLayer === "start"
        ? "selected_by_start"
        : modeLayer === "character"
          ? "selected_by_character"
          : "selected_by_runtime",
  }));

  if (receipt.budget !== undefined) {
    const startBudget = command.present.has("budget")
      ? decodeBudget(command.values.get("budget"), "/input/command/budget")
      : undefined;
    const characterBudget = optionalBudget(layers.character);
    const runtimeBudget = optionalBudget(layers.runtime);
    const parentBudget = optionalBudget(layers.parent);
    const hostBudget = optionalBudget(layers.host);
    const budgetLayer = chosenListLayer(
      command.present.has("budget"),
      layerHas(layers.character, "budget"),
      layerHas(layers.runtime, "budget"),
    );
    let budgetReason: AgentExplanationSelectedReasonV1 =
      budgetLayer === "start"
        ? "selected_by_start"
        : budgetLayer === "character"
          ? "selected_by_character"
          : "selected_by_runtime";
    const chosenBudget = budgetLayer === "start"
      ? startBudget
      : budgetLayer === "character"
        ? characterBudget
        : runtimeBudget;
    if (chosenBudget !== undefined && hostBudget !== undefined && budgetMinChanged(chosenBudget, hostBudget)) {
      budgetReason = "clipped_by_host";
    } else if (chosenBudget !== undefined && parentBudget !== undefined && budgetMinChanged(chosenBudget, parentBudget)) {
      budgetReason = "clipped_by_parent";
    } else if (chosenBudget === undefined && hostBudget !== undefined) {
      budgetReason = "clipped_by_host";
    } else if (chosenBudget === undefined && parentBudget !== undefined) {
      budgetReason = "clipped_by_parent";
    }
    selected.push(Object.freeze({
      field: "/budget",
      reasonCode: budgetReason,
    }));
  }

  const skillSeen = new Map<string, ExactRef<"skill">>();
  addUniverse(skillSeen, startSkills);
  addUniverse(skillSeen, characterSkills);
  addUniverse(skillSeen, runtimeSkills);
  addUniverse(skillSeen, parentSkills);
  addUniverse(skillSeen, hostSkills);
  const removedSkills = universeMinusReceipt(skillSeen, receipt.skillRefs);

  const toolSeen = new Map<string, ExactRef<"tool">>();
  addUniverse(toolSeen, startTools);
  addUniverse(
    toolSeen,
    optionalRefList(command.present, command.values, "toolDenylist", "/input/command/toolDenylist", "tool"),
  );
  addUniverse(toolSeen, characterTools);
  addUniverse(toolSeen, runtimeTools);
  addUniverse(toolSeen, parentTools);
  addUniverse(toolSeen, hostTools);
  addUniverse(toolSeen, layerList(layers.character, "toolDenylist", "tool"));
  addUniverse(toolSeen, layerList(layers.runtime, "toolDenylist", "tool"));
  addUniverse(toolSeen, layerList(layers.parent, "toolDenylist", "tool"));
  addUniverse(toolSeen, layerList(layers.host, "toolDenylist", "tool"));
  addUniverse(toolSeen, layerList(layers.runtime, "unavailableToolRefs", "tool"));
  addUniverse(toolSeen, layerList(layers.character, "unavailableToolRefs", "tool"));
  addUniverse(toolSeen, layerList(layers.parent, "unavailableToolRefs", "tool"));
  addUniverse(toolSeen, layerList(layers.host, "unavailableToolRefs", "tool"));
  const removedTools = universeMinusReceipt(toolSeen, receipt.toolRefs);

  const mcpSeen = new Map<string, ExactRef<"mcp-server">>();
  addUniverse(mcpSeen, startMcp);
  addUniverse(mcpSeen, characterMcp);
  addUniverse(mcpSeen, runtimeMcp);
  addUniverse(mcpSeen, parentMcp);
  addUniverse(mcpSeen, hostMcp);
  const removedMcp = universeMinusReceipt(mcpSeen, receipt.mcpServerRefs);

  const contextSeen = new Map<string, ExactRef<"context-source">>();
  addUniverse(contextSeen, startContext);
  addUniverse(contextSeen, characterContext);
  addUniverse(contextSeen, runtimeContext);
  addUniverse(contextSeen, parentContext);
  addUniverse(contextSeen, hostContext);
  const removedContext = universeMinusReceipt(contextSeen, receipt.contextMountRefs);

  const removed: AgentExplanationEntryV1[] = [
    ...removedEntries("/skillRefs", removedSkills, (ref) => firstRemovedReason(
      ref,
      "skill",
      command,
      layers,
      startSkills,
      characterSkills,
      runtimeSkills,
      parentSkills,
      hostSkills,
      "skillRefs",
      "skillRefs",
    )),
    ...removedEntries("/toolRefs", removedTools, (ref) => firstRemovedReason(
      ref,
      "tool",
      command,
      layers,
      startTools,
      characterTools,
      runtimeTools,
      parentTools,
      hostTools,
      "toolAllowlist",
      "toolRefs",
    )),
    ...removedEntries("/mcpServerRefs", removedMcp, (ref) => firstRemovedReason(
      ref,
      "mcp-server",
      command,
      layers,
      startMcp,
      characterMcp,
      runtimeMcp,
      parentMcp,
      hostMcp,
      "mcpServerRefs",
      "mcpServerRefs",
    )),
    ...removedEntries("/contextMountRefs", removedContext, (ref) => firstRemovedReason(
      ref,
      "context-source",
      command,
      layers,
      startContext,
      characterContext,
      runtimeContext,
      parentContext,
      hostContext,
      "contextSourceRefs",
      "contextSourceRefs",
    )),
  ];

  let truncated = false;
  let keptSelected = selected;
  let keptRemoved = removed;
  if (keptSelected.length > EXPLANATION_BOUND) {
    keptSelected = keptSelected.slice(0, EXPLANATION_BOUND);
    keptRemoved = [];
    truncated = true;
  } else if (keptSelected.length + keptRemoved.length > EXPLANATION_BOUND) {
    keptRemoved = keptRemoved.slice(0, EXPLANATION_BOUND - keptSelected.length);
    truncated = true;
  }

  return Object.freeze({
    receiptRef: Object.freeze({
      kind: "agent-resolution-receipt" as const,
      id: receipt.ref.id,
      revision: 1 as const,
    }),
    selected: Object.freeze(keptSelected.slice()),
    removed: Object.freeze(keptRemoved.slice()),
    runtimeCeilingHash: computeRuntimeCeilingHash(layers.runtime),
    truncated,
    schemaVersion: 1 as const,
  });
}

function verifyFingerprint(receipt: DecodedReceipt): void {
  const fingerprintInput: {
    sessionRef: ExactRef<"session">;
    executor: AgentExecutorReceiptV1;
    skillRefs: readonly ExactRef<"skill">[];
    toolRefs: readonly ExactRef<"tool">[];
    mcpServerRefs: readonly ExactRef<"mcp-server">[];
    contextMountRefs: readonly ExactRef<"context-source">[];
    mode: AgentExecutionMode;
    inputFingerprint: `sha256:${string}`;
    budget?: AgentBudget;
  } = {
    sessionRef: receipt.sessionRef,
    executor: receipt.executor,
    skillRefs: receipt.skillRefs,
    toolRefs: receipt.toolRefs,
    mcpServerRefs: receipt.mcpServerRefs,
    contextMountRefs: receipt.contextMountRefs,
    mode: receipt.mode,
    inputFingerprint: receipt.inputFingerprint,
  };
  if (receipt.budget !== undefined) fingerprintInput.budget = copyBudget(receipt.budget);
  let expected: `sha256:${string}`;
  try {
    expected = computeReceiptFingerprint(fingerprintInput);
  } catch {
    failShape("/input/receipt");
  }
  if (receipt.receiptFingerprint !== expected) {
    fail("RESOLUTION_RECEIPT_INVALID", "receipt_fingerprint_mismatch", "/input/receipt/receiptFingerprint");
  }
}

function verifyAuthorization(envelope: DecodedEnvelope): void {
  let rowId: string;
  try {
    rowId = computeReceiptRowId({
      owner: envelope.owner,
      sessionRef: envelope.receipt.sessionRef,
      idempotencyKey: envelope.idempotencyKey,
    });
  } catch {
    failShape("/input/owner");
  }
  if (envelope.receipt.ref.id !== rowId) {
    fail("EXPLANATION_NOT_AUTHORIZED", "not_authorized", "/input/owner");
  }
}

function alignMerge(
  receipt: DecodedReceipt,
  merged: Extract<ReturnType<typeof mergeResolutionV1>, { status: "merged" }>,
): void {
  if (!sameExecutor(receipt.executor, merged.executor)) {
    fail("RESOLUTION_RECEIPT_INVALID", "receipt_mismatch", "/input/receipt/executor");
  }
  if (!sameRefList(receipt.skillRefs, merged.skillRefs)) {
    fail("RESOLUTION_RECEIPT_INVALID", "receipt_mismatch", "/input/receipt/skillRefs");
  }
  if (!sameRefList(receipt.toolRefs, merged.toolRefs)) {
    fail("RESOLUTION_RECEIPT_INVALID", "receipt_mismatch", "/input/receipt/toolRefs");
  }
  if (!sameRefList(receipt.mcpServerRefs, merged.mcpServerRefs)) {
    fail("RESOLUTION_RECEIPT_INVALID", "receipt_mismatch", "/input/receipt/mcpServerRefs");
  }
  if (!sameRefList(receipt.contextMountRefs, merged.contextSourceRefs)) {
    fail("RESOLUTION_RECEIPT_INVALID", "receipt_mismatch", "/input/receipt/contextMountRefs");
  }
  if (receipt.mode !== merged.mode) {
    fail("RESOLUTION_RECEIPT_INVALID", "receipt_mismatch", "/input/receipt/mode");
  }
  if (!sameBudget(receipt.budget, merged.budget)) {
    fail("RESOLUTION_RECEIPT_INVALID", "receipt_mismatch", "/input/receipt/budget");
  }
}

function projectInner(input: unknown): AgentExplainResultV1 {
  const envelope = decodeEnvelope(input);
  if (envelope.redactionProfile !== "standard") {
    fail("RESOLUTION_RECEIPT_INVALID", "invalid_value", "/input/redaction/profile");
  }
  const receipt = envelope.receipt;
  if (
    receipt.state !== "committed" ||
    receipt.schemaVersion !== 1 ||
    receipt.ref.kind !== "agent-resolution-receipt" ||
    receipt.ref.revision !== 1
  ) {
    fail("RESOLUTION_RECEIPT_INVALID", "receipt_not_committed", "/input/receipt");
  }
  if (!sameRef(envelope.command.sessionRef, receipt.sessionRef)) {
    fail("RESOLUTION_RECEIPT_INVALID", "receipt_mismatch", "/input/receipt/sessionRef");
  }
  if (envelope.command.idempotencyKey !== envelope.idempotencyKey) {
    fail("RESOLUTION_RECEIPT_INVALID", "receipt_mismatch", "/input/idempotencyKey");
  }
  verifyAuthorization(envelope);
  verifyFingerprint(receipt);
  const merged = mergeResolutionV1({
    schemaVersion: 1,
    command: envelope.commandRaw,
    executor: envelope.executorRaw,
    policySource: envelope.policySourceRaw,
    layers: envelope.layersRaw,
  });
  if (merged.status !== "merged") {
    fail("RESOLUTION_RECEIPT_INVALID", "merge_not_committed", "/input");
  }
  alignMerge(receipt, merged);
  const explanation = projectExplanation(envelope, receipt);
  return Object.freeze({
    status: "explained" as const,
    explanation,
  });
}

function rejectedResult(error: AgentExplanationError): AgentExplainResultV1 {
  return Object.freeze({
    status: "rejected" as const,
    error,
  });
}

export function projectResolutionExplanationV1(input: unknown): AgentExplainResultV1 {
  try {
    return projectInner(input);
  } catch (caught) {
    if (caught instanceof DecodeFailure) return rejectedResult(caught.error);
    return rejectedResult(fallbackFactoryError());
  }
}
