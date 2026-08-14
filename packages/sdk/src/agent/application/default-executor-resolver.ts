import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import type {
  AgentPermissionProfileRequest,
  CanonicalAgentStartCommandV1,
} from "../domain/start-input.js";
import type {
  AgentStartRequestedModuleId,
  CapabilityResolverPort,
} from "../ports/capability-resolver.js";
import type { CharacterResolverPort } from "../ports/character-resolver.js";
import type { PolicyResolverPort } from "../ports/policy-resolver.js";

export type AgentExecutorSelectionV1 =
  | Readonly<{ kind: "default" }>
  | Readonly<{ kind: "character"; ref: ExactRef<"character"> }>;

export type AgentPolicySourceV1 =
  | Readonly<{ kind: "absent" }>
  | Readonly<{ kind: "selected"; permissionProfile: AgentPermissionProfileRequest }>;

export type AgentResolverErrorCode =
  | "AGENT_INPUT_INVALID"
  | "CAPABILITY_UNAVAILABLE"
  | "REF_STALE"
  | "RESOLUTION_TIMEOUT";

export type AgentResolverReasonCode =
  | "unknown_key"
  | "missing_field"
  | "invalid_shape"
  | "invalid_value"
  | "capability_unavailable"
  | "ref_not_found"
  | "ref_stale"
  | "ref_disabled"
  | "timeout"
  | "cancelled";

export type AgentResolverSafeContext = Readonly<{
  field: string;
  reasonCode: AgentResolverReasonCode;
  capability?: AgentStartRequestedModuleId;
  limit?: number;
  refKind?: string;
  refId?: string;
  refRevision?: number;
}>;

export type AgentResolverError = Readonly<{
  name: "AgentResolverError";
  code: AgentResolverErrorCode;
  category: "validation" | "unavailable" | "conflict" | "timeout";
  retryable: false;
  recovery: "none";
  safeContext: AgentResolverSafeContext;
}>;

export type AgentDefaultExecutorResolutionV1 =
  | Readonly<{
      status: "resolved";
      executor: AgentExecutorSelectionV1;
      requestedModules: readonly AgentStartRequestedModuleId[];
      policySource: AgentPolicySourceV1;
    }>
  | Readonly<{
      status: "rejected";
      error: AgentResolverError;
    }>;

export interface AgentResolverPortsV1 {
  readonly capability: CapabilityResolverPort;
  readonly character: CharacterResolverPort;
  readonly policy: PolicyResolverPort;
}

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

type PortMethod = (input: unknown) => unknown;

type BoundPort = Readonly<{
  target: object;
  method: PortMethod;
}>;

type ValidatedPorts = Readonly<{
  capability: BoundPort;
  character: BoundPort;
  policy: BoundPort;
}>;

type DecodedCommand = Readonly<{
  characterRef?: ExactRef<"character">;
  permissionProfile?: AgentPermissionProfileRequest;
  requestedModules: readonly AgentStartRequestedModuleId[];
}>;

type DecodedEnvelope = Readonly<{
  owner: OwnerScope;
  command: DecodedCommand;
  signal?: AbortSignal;
}>;

const UTF8 = new TextEncoder();

const MODULE_ORDER = Object.freeze([
  "artifact",
  "character",
  "mcp",
  "memory",
  "permissions",
  "skill",
  "tool",
] as const satisfies readonly AgentStartRequestedModuleId[]);

const MODULE_SET = new Set<string>(MODULE_ORDER);

const PORT_KEYS = Object.freeze(["capability", "character", "policy"] as const);
const PORT_ALLOWLIST = new Set<string>(PORT_KEYS);
const PORT_METHOD = Object.freeze({
  capability: "resolveAssembly",
  character: "resolveSource",
  policy: "resolveSource",
} as const);

const ENVELOPE_DECLARED = Object.freeze(["schemaVersion", "command", "owner", "signal"] as const);
const ENVELOPE_REQUIRED = Object.freeze(["schemaVersion", "command", "owner"] as const);
const ENVELOPE_ALLOWLIST = new Set<string>(ENVELOPE_DECLARED);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const OWNER_ALLOWLIST = new Set<string>(OWNER_KEYS);
const PROFILE_REQUIRED = Object.freeze(["schemaVersion", "posture", "ruleSetRefs"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);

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

const APP_ID_PATTERN = /^[a-z0-9]+(?:[._:-][a-z0-9]+)*$/;
const OWNER_SUBJECT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const FIELD_PATTERN = /^\/(input|ports)(\/[^/]+)*$/;
const REF_KIND_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REF_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;

const ERROR_CODES = Object.freeze([
  "AGENT_INPUT_INVALID",
  "CAPABILITY_UNAVAILABLE",
  "REF_STALE",
  "RESOLUTION_TIMEOUT",
] as const satisfies readonly AgentResolverErrorCode[]);

const REASONS_BY_CODE: Readonly<Record<AgentResolverErrorCode, readonly AgentResolverReasonCode[]>> = Object.freeze({
  AGENT_INPUT_INVALID: Object.freeze([
    "unknown_key",
    "missing_field",
    "invalid_shape",
    "invalid_value",
  ] as const),
  CAPABILITY_UNAVAILABLE: Object.freeze(["capability_unavailable"] as const),
  REF_STALE: Object.freeze(["ref_not_found", "ref_stale", "ref_disabled"] as const),
  RESOLUTION_TIMEOUT: Object.freeze(["timeout", "cancelled"] as const),
});

const CATEGORY_BY_CODE = Object.freeze({
  AGENT_INPUT_INVALID: "validation",
  CAPABILITY_UNAVAILABLE: "unavailable",
  REF_STALE: "conflict",
  RESOLUTION_TIMEOUT: "timeout",
} as const satisfies Record<AgentResolverErrorCode, AgentResolverError["category"]>);

const STALE_REASONS = new Set<AgentResolverReasonCode>(["ref_not_found", "ref_stale", "ref_disabled"]);
const POSTURES = new Set(["strict", "auto", "dangerous"]);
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

const MAX_REVISION = 2_147_483_647;
const MAX_APP_ID_BYTES = 128;
const MAX_OWNER_SUBJECT_BYTES = 256;

type CommandCharacterRef = NonNullable<CanonicalAgentStartCommandV1["characterRef"]>;
type CommandPermissionProfile = NonNullable<CanonicalAgentStartCommandV1["permissionProfile"]>;

class DecodeFailure {
  readonly error: AgentResolverError;

  constructor(error: AgentResolverError) {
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

function isErrorCode(value: unknown): value is AgentResolverErrorCode {
  return typeof value === "string" && (ERROR_CODES as readonly string[]).includes(value);
}

function isReasonCode(value: unknown): value is AgentResolverReasonCode {
  for (const reasons of Object.values(REASONS_BY_CODE)) {
    if ((reasons as readonly string[]).includes(value as string)) return true;
  }
  return false;
}

function reasonAllowsCode(code: AgentResolverErrorCode, reasonCode: AgentResolverReasonCode): boolean {
  return (REASONS_BY_CODE[code] as readonly AgentResolverReasonCode[]).includes(reasonCode);
}

function isModuleId(value: unknown): value is AgentStartRequestedModuleId {
  return typeof value === "string" && MODULE_SET.has(value);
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

function fallbackFactoryError(): AgentResolverError {
  return Object.freeze({
    name: "AgentResolverError",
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

export function createAgentResolverError(input: unknown): AgentResolverError {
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

    if (reasonCode === "capability_unavailable") {
      if (!hasCapability || hasLimit || hasRefKind || hasRefId || hasRefRevision) {
        return fallbackFactoryError();
      }
      if (!isModuleId(capability)) return fallbackFactoryError();
    } else if (STALE_REASONS.has(reasonCode)) {
      if (hasCapability || hasLimit || !hasRefKind || !hasRefId || !hasRefRevision) {
        return fallbackFactoryError();
      }
      if (!isSafeKind(refKind) || !isSafeId(refId) || !isSafeRevision(refRevision)) {
        return fallbackFactoryError();
      }
    } else if (hasCapability || hasRefKind || hasRefId || hasRefRevision) {
      return fallbackFactoryError();
    }

    if (reasonCode === "invalid_value") {
      if (hasLimit && !isFiniteInteger(limit)) return fallbackFactoryError();
    } else if (hasLimit) {
      return fallbackFactoryError();
    }

    const safeContext: {
      field: string;
      reasonCode: AgentResolverReasonCode;
      capability?: AgentStartRequestedModuleId;
      limit?: number;
      refKind?: string;
      refId?: string;
      refRevision?: number;
    } = { field, reasonCode };
    if (reasonCode === "capability_unavailable") {
      safeContext.capability = capability as AgentStartRequestedModuleId;
    }
    if (reasonCode === "invalid_value" && hasLimit) {
      safeContext.limit = limit as number;
    }
    if (STALE_REASONS.has(reasonCode)) {
      safeContext.refKind = refKind as string;
      safeContext.refId = refId as string;
      safeContext.refRevision = refRevision as number;
    }
    return Object.freeze({
      name: "AgentResolverError",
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
  code: AgentResolverErrorCode,
  reasonCode: AgentResolverReasonCode,
  field: string,
  extras?: Readonly<{
    capability?: AgentStartRequestedModuleId;
    limit?: number;
    refKind?: string;
    refId?: string;
    refRevision?: number;
  }>,
): never {
  const payload: {
    code: AgentResolverErrorCode;
    reasonCode: AgentResolverReasonCode;
    field: string;
    capability?: AgentStartRequestedModuleId;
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
  throw new DecodeFailure(createAgentResolverError(payload));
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

function copyRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function decodeExactRef<K extends string>(
  value: unknown,
  pointer: string,
  expectedKind: K,
): ExactRef<K> {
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
): readonly ExactRef<K>[] {
  const items = requireArray(value, pointer);
  const decoded: ExactRef<K>[] = [];
  for (let index = 0; index < items.length; index += 1) {
    decoded.push(decodeExactRef(items[index], childPointer(pointer, String(index)), expectedKind));
  }
  return Object.freeze(decoded);
}

function decodeOwnerString(
  value: unknown,
  pointer: string,
  minBytes: number,
  maxBytes: number,
  pattern: RegExp,
): string {
  if (typeof value !== "string") {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer);
  }
  if (hasNulOrUnpairedSurrogate(value)) {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer);
  }
  const bytes = utf8ByteLength(value);
  if (bytes < minBytes) {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer, { limit: minBytes });
  }
  if (bytes > maxBytes) {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer, { limit: maxBytes });
  }
  if (!pattern.test(value)) {
    fail("AGENT_INPUT_INVALID", "invalid_value", pointer);
  }
  return value;
}

function decodeOwner(value: unknown): OwnerScope {
  const object = requireObject(value, "/input/owner");
  const unknown = extraKey(object.keys, OWNER_ALLOWLIST);
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/input/owner", unknown));
  }
  const missing = firstMissing(object.values, OWNER_KEYS);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/input/owner", missing));
  }
  const appId = decodeOwnerString(
    object.values.get("appId"),
    "/input/owner/appId",
    1,
    MAX_APP_ID_BYTES,
    APP_ID_PATTERN,
  );
  const ownerSubjectId = decodeOwnerString(
    object.values.get("ownerSubjectId"),
    "/input/owner/ownerSubjectId",
    1,
    MAX_OWNER_SUBJECT_BYTES,
    OWNER_SUBJECT_PATTERN,
  );
  return Object.freeze({ appId, ownerSubjectId });
}

function decodePermissionProfile(value: unknown, pointer: string): CommandPermissionProfile {
  const object = requireObject(value, pointer);
  const missing = firstMissing(object.values, PROFILE_REQUIRED);
  if (missing !== undefined) {
    failShape(childPointer(pointer, missing));
  }
  if (object.values.get("schemaVersion") !== 1) {
    failShape(childPointer(pointer, "schemaVersion"));
  }
  const posture = object.values.get("posture");
  if (typeof posture !== "string" || !POSTURES.has(posture)) {
    failShape(childPointer(pointer, "posture"));
  }
  const ruleSetRefs = decodeExactRefList(
    object.values.get("ruleSetRefs"),
    childPointer(pointer, "ruleSetRefs"),
    "permission-rule-set",
  );
  return Object.freeze({
    schemaVersion: 1,
    posture: posture as CommandPermissionProfile["posture"],
    ruleSetRefs,
  });
}

function sameProfile(
  left: AgentPermissionProfileRequest,
  right: AgentPermissionProfileRequest,
): boolean {
  if (left.schemaVersion !== right.schemaVersion || left.posture !== right.posture) return false;
  if (left.ruleSetRefs.length !== right.ruleSetRefs.length) return false;
  for (let index = 0; index < left.ruleSetRefs.length; index += 1) {
    const leftRef = left.ruleSetRefs[index];
    const rightRef = right.ruleSetRefs[index];
    if (leftRef === undefined || rightRef === undefined || !sameRef(leftRef, rightRef)) return false;
  }
  return true;
}

function scanCommandForbidden(keys: readonly string[]): void {
  const ownerHit = minUtf16(keys.filter((key) => OWNER_FORBIDDEN_SET.has(key)));
  if (ownerHit !== undefined) {
    failShape(childPointer("/input/command", ownerHit));
  }
  const snapshotHit = minUtf16(keys.filter((key) => SNAPSHOT_FORBIDDEN_SET.has(key)));
  if (snapshotHit !== undefined) {
    failShape(childPointer("/input/command", snapshotHit));
  }
}

function decodeCommand(value: unknown): DecodedCommand {
  const object = requireObject(value, "/input/command");
  scanCommandForbidden(object.keys);
  const requested = new Set<AgentStartRequestedModuleId>();
  let characterRef: CommandCharacterRef | undefined;
  let permissionProfile: CommandPermissionProfile | undefined;

  if (object.values.has("characterRef")) {
    characterRef = decodeExactRef(object.values.get("characterRef"), "/input/command/characterRef", "character");
    requested.add("character");
  }
  if (object.values.has("collaboratorCharacterRefs")) {
    const collaborators = decodeExactRefList(
      object.values.get("collaboratorCharacterRefs"),
      "/input/command/collaboratorCharacterRefs",
      "character",
    );
    if (collaborators.length > 0) requested.add("character");
  }
  if (object.values.has("skillRefs")) {
    const skillRefs = decodeExactRefList(object.values.get("skillRefs"), "/input/command/skillRefs", "skill");
    if (skillRefs.length > 0) requested.add("skill");
  }
  if (object.values.has("skillIntents")) {
    const intents = requireArray(object.values.get("skillIntents"), "/input/command/skillIntents");
    if (intents.length > 0) requested.add("skill");
  }
  if (object.values.has("toolAllowlist")) {
    const allow = decodeExactRefList(object.values.get("toolAllowlist"), "/input/command/toolAllowlist", "tool");
    if (allow.length > 0) requested.add("tool");
  }
  if (object.values.has("toolDenylist")) {
    const deny = decodeExactRefList(object.values.get("toolDenylist"), "/input/command/toolDenylist", "tool");
    if (deny.length > 0) requested.add("tool");
  }
  if (object.values.has("mcpServerRefs")) {
    const mcp = decodeExactRefList(object.values.get("mcpServerRefs"), "/input/command/mcpServerRefs", "mcp-server");
    if (mcp.length > 0) requested.add("mcp");
  }
  if (object.values.has("memory")) {
    requireObject(object.values.get("memory"), "/input/command/memory");
    requested.add("memory");
  }
  if (object.values.has("artifactRefs")) {
    const artifacts = decodeExactRefList(object.values.get("artifactRefs"), "/input/command/artifactRefs", "artifact");
    if (artifacts.length > 0) requested.add("artifact");
  }
  if (object.values.has("permissionProfile")) {
    permissionProfile = decodePermissionProfile(
      object.values.get("permissionProfile"),
      "/input/command/permissionProfile",
    );
    requested.add("permissions");
  }

  const requestedModules = Object.freeze(MODULE_ORDER.filter((module) => requested.has(module)));
  const decoded: {
    characterRef?: CommandCharacterRef;
    permissionProfile?: CommandPermissionProfile;
    requestedModules: readonly AgentStartRequestedModuleId[];
  } = { requestedModules };
  if (characterRef !== undefined) decoded.characterRef = characterRef;
  if (permissionProfile !== undefined) decoded.permissionProfile = permissionProfile;
  return Object.freeze(decoded);
}

function readPortMethod(value: unknown, methodName: string): BoundPort | undefined {
  try {
    if (typeof value !== "object" || value === null) return undefined;
    const descriptor = Reflect.getOwnPropertyDescriptor(value, methodName);
    if (descriptor === undefined || !isDataDescriptor(descriptor) || typeof descriptor.value !== "function") {
      return undefined;
    }
    return { target: value, method: descriptor.value as PortMethod };
  } catch {
    return undefined;
  }
}

function decodePorts(value: unknown): ValidatedPorts {
  const object = requireObject(value, "/ports");
  const unknown = extraKey(object.keys, PORT_ALLOWLIST);
  if (unknown !== undefined) {
    fail("AGENT_INPUT_INVALID", "unknown_key", childPointer("/ports", unknown));
  }
  const missing = firstMissing(object.values, PORT_KEYS);
  if (missing !== undefined) {
    fail("AGENT_INPUT_INVALID", "missing_field", childPointer("/ports", missing));
  }
  const bound: {
    capability?: BoundPort;
    character?: BoundPort;
    policy?: BoundPort;
  } = {};
  for (const name of PORT_KEYS) {
    const method = readPortMethod(object.values.get(name), PORT_METHOD[name]);
    if (method === undefined) failShape(childPointer("/ports", name));
    bound[name] = method;
  }
  return Object.freeze({
    capability: bound.capability as BoundPort,
    character: bound.character as BoundPort,
    policy: bound.policy as BoundPort,
  });
}

function decodeSignal(value: unknown): AbortSignal {
  try {
    if (value instanceof AbortSignal) return value;
  } catch {
    failShape("/input/signal");
  }
  failShape("/input/signal");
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
  const command = decodeCommand(object.values.get("command"));
  const owner = decodeOwner(object.values.get("owner"));
  const decoded: {
    owner: OwnerScope;
    command: DecodedCommand;
    signal?: AbortSignal;
  } = { owner, command };
  if (object.values.has("signal")) {
    const signal = decodeSignal(object.values.get("signal"));
    if (signal.aborted === true) {
      const reason = signal.reason === "timeout" ? "timeout" : "cancelled";
      fail("RESOLUTION_TIMEOUT", reason, "/input/signal");
    }
    decoded.signal = signal;
  }
  return Object.freeze(decoded);
}

function withOptionalSignal<T extends object>(base: T, signal: AbortSignal | undefined): T {
  if (signal === undefined) return base;
  return Object.freeze({ ...base, signal });
}

async function callPort(port: BoundPort, input: unknown, pointer: string): Promise<unknown> {
  try {
    return await port.method.call(port.target, input);
  } catch {
    failShape(pointer);
  }
}

function requirePortObject(value: unknown, pointer: string): ClosedObject {
  return requireObject(value, pointer);
}

function sameModuleSet(
  left: readonly AgentStartRequestedModuleId[],
  right: readonly AgentStartRequestedModuleId[],
): boolean {
  if (left.length !== right.length) return false;
  const sortedLeft = [...left].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const sortedRight = [...right].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (let index = 0; index < sortedLeft.length; index += 1) {
    if (sortedLeft[index] !== sortedRight[index]) return false;
  }
  return true;
}

async function resolveCapability(
  port: BoundPort,
  owner: OwnerScope,
  requested: readonly AgentStartRequestedModuleId[],
  signal: AbortSignal | undefined,
): Promise<void> {
  const input = withOptionalSignal(
    Object.freeze({
      schemaVersion: 1 as const,
      owner,
      requested,
    }),
    signal,
  );
  const raw = await callPort(port, input, "/ports/capability");
  const object = requirePortObject(raw, "/ports/capability");
  const status = object.values.get("status");
  if (status === "timeout" || status === "cancelled") {
    fail("RESOLUTION_TIMEOUT", status, "/ports/capability");
  }
  if (status !== "ready") failShape("/ports/capability");
  const rows = requireArray(object.values.get("availability"), "/ports/capability");
  const seen = new Set<AgentStartRequestedModuleId>();
  const stateByModule = new Map<AgentStartRequestedModuleId, "assembled" | "unavailable">();
  for (let index = 0; index < rows.length; index += 1) {
    const rowPointer = childPointer("/ports/capability", String(index));
    const row = requireObject(rows[index], rowPointer);
    if (row.keys.length !== 2 || extraKey(row.keys, new Set(["module", "state"])) !== undefined) {
      failShape("/ports/capability");
    }
    if (!row.values.has("module") || !row.values.has("state")) failShape("/ports/capability");
    const module = row.values.get("module");
    const state = row.values.get("state");
    if (!isModuleId(module) || (state !== "assembled" && state !== "unavailable")) {
      failShape("/ports/capability");
    }
    if (seen.has(module)) failShape("/ports/capability");
    seen.add(module);
    stateByModule.set(module, state);
  }
  if (!sameModuleSet([...seen], requested)) failShape("/ports/capability");
  for (const module of MODULE_ORDER) {
    if (stateByModule.get(module) === "unavailable") {
      fail("CAPABILITY_UNAVAILABLE", "capability_unavailable", `/ports/capability/availability/${module}`, {
        capability: module,
      });
    }
  }
}

function readStaleReason(value: unknown): "ref_not_found" | "ref_stale" | "ref_disabled" | undefined {
  if (value === "ref_not_found" || value === "ref_stale" || value === "ref_disabled") return value;
  return undefined;
}

function readSelectedRef(value: unknown): ExactRef<"character"> | undefined {
  try {
    const object = readClosedObject(value);
    if (!object) return undefined;
    if (extraKey(object.keys, new Set(REF_KEYS)) !== undefined) return undefined;
    if (firstMissing(object.values, REF_KEYS) !== undefined) return undefined;
    return validateExactRef(value, "character");
  } catch {
    return undefined;
  }
}

async function resolveCharacter(
  port: BoundPort,
  owner: OwnerScope,
  characterRef: ExactRef<"character">,
  signal: AbortSignal | undefined,
): Promise<void> {
  const input = withOptionalSignal(
    Object.freeze({
      schemaVersion: 1 as const,
      owner,
      characterRef: copyRef(characterRef),
    }),
    signal,
  );
  const raw = await callPort(port, input, "/ports/character");
  const object = requirePortObject(raw, "/ports/character");
  const status = object.values.get("status");
  if (status === "timeout" || status === "cancelled") {
    fail("RESOLUTION_TIMEOUT", status, "/ports/character");
  }
  if (status === "stale") {
    const reasonCode = readStaleReason(object.values.get("reasonCode"));
    if (reasonCode === undefined) failShape("/ports/character");
    fail("REF_STALE", reasonCode, "/ports/character", {
      refKind: characterRef.kind,
      refId: characterRef.id,
      refRevision: characterRef.revision,
    });
  }
  if (status !== "selected") failShape("/ports/character");
  const selected = readSelectedRef(object.values.get("ref"));
  if (selected === undefined || !sameRef(selected, characterRef)) failShape("/ports/character");
}

function readSelectedProfile(value: unknown): AgentPermissionProfileRequest | undefined {
  try {
    const object = readClosedObject(value);
    if (!object) return undefined;
    if (firstMissing(object.values, PROFILE_REQUIRED) !== undefined) return undefined;
    if (object.values.get("schemaVersion") !== 1) return undefined;
    const posture = object.values.get("posture");
    if (typeof posture !== "string" || !POSTURES.has(posture)) return undefined;
    const refs = readClosedArray(object.values.get("ruleSetRefs"));
    if (refs === undefined) return undefined;
    const ruleSetRefs: ExactRef<"permission-rule-set">[] = [];
    for (const item of refs) {
      ruleSetRefs.push(validateExactRef(item, "permission-rule-set"));
    }
    return Object.freeze({
      schemaVersion: 1 as const,
      posture: posture as AgentPermissionProfileRequest["posture"],
      ruleSetRefs: Object.freeze(ruleSetRefs),
    });
  } catch {
    return undefined;
  }
}

async function resolvePolicy(
  port: BoundPort,
  owner: OwnerScope,
  permissionProfile: AgentPermissionProfileRequest,
  signal: AbortSignal | undefined,
): Promise<void> {
  const input = withOptionalSignal(
    Object.freeze({
      schemaVersion: 1 as const,
      owner,
      permissionProfile,
    }),
    signal,
  );
  const raw = await callPort(port, input, "/ports/policy");
  const object = requirePortObject(raw, "/ports/policy");
  const status = object.values.get("status");
  if (status === "timeout" || status === "cancelled") {
    fail("RESOLUTION_TIMEOUT", status, "/ports/policy");
  }
  if (status !== "selected") failShape("/ports/policy");
  const selected = readSelectedProfile(object.values.get("permissionProfile"));
  if (selected === undefined || !sameProfile(selected, permissionProfile)) failShape("/ports/policy");
}

function resolvedResult(
  executor: AgentExecutorSelectionV1,
  requestedModules: readonly AgentStartRequestedModuleId[],
  policySource: AgentPolicySourceV1,
): AgentDefaultExecutorResolutionV1 {
  return Object.freeze({
    status: "resolved",
    executor,
    requestedModules,
    policySource,
  });
}

function rejectedResult(error: AgentResolverError): AgentDefaultExecutorResolutionV1 {
  return Object.freeze({
    status: "rejected",
    error,
  });
}

async function resolveInner(
  input: unknown,
  ports: unknown,
): Promise<AgentDefaultExecutorResolutionV1> {
  const validatedPorts = decodePorts(ports);
  const envelope = decodeEnvelope(input);
  const { owner, command, signal } = envelope;
  await resolveCapability(validatedPorts.capability, owner, command.requestedModules, signal);
  if (command.characterRef !== undefined) {
    await resolveCharacter(validatedPorts.character, owner, command.characterRef, signal);
  }
  if (command.permissionProfile !== undefined) {
    await resolvePolicy(validatedPorts.policy, owner, command.permissionProfile, signal);
  }
  const executor: AgentExecutorSelectionV1 = command.characterRef !== undefined
    ? Object.freeze({ kind: "character", ref: copyRef(command.characterRef) })
    : Object.freeze({ kind: "default" });
  const policySource: AgentPolicySourceV1 = command.permissionProfile !== undefined
    ? Object.freeze({
        kind: "selected",
        permissionProfile: Object.freeze({
          schemaVersion: command.permissionProfile.schemaVersion,
          posture: command.permissionProfile.posture,
          ruleSetRefs: Object.freeze(command.permissionProfile.ruleSetRefs.map(copyRef)),
        }),
      })
    : Object.freeze({ kind: "absent" });
  return resolvedResult(executor, command.requestedModules, policySource);
}

export async function resolveDefaultExecutorV1(
  input: unknown,
  ports: unknown,
): Promise<AgentDefaultExecutorResolutionV1> {
  try {
    return await resolveInner(input, ports);
  } catch (caught) {
    if (caught instanceof DecodeFailure) return rejectedResult(caught.error);
    return rejectedResult(fallbackFactoryError());
  }
}
