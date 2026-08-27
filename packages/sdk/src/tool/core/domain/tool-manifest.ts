import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import { validateCompiledJsonSchemaOutputV1 } from "../../../kernel/compiled-schema.js";
import type { CompiledJsonSchemaV1 } from "../../../kernel/contract-schema.js";
import { sha256Digest } from "../../../kernel/sha256.js";

export type ToolDigest = `sha256:${string}`;

export type EffectClass =
  | "safe_read"
  | "mutating_local"
  | "mutating_external"
  | "user_visible_effect"
  | "unknown";

export type CapabilityDescriptor =
  | Readonly<{ kind: "path"; operation: "read" | "list" | "search" | "create" | "write" | "delete" }>
  | Readonly<{ kind: "process"; operation: "execute" }>
  | Readonly<{ kind: "network"; operation: "connect" }>
  | Readonly<{ kind: "tool"; operation: "invoke" }>;

export interface CanonicalToolManifestV1 {
  schemaVersion: 1;
  id: string;
  semanticVersion: string;
  title: string;
  inputSchema: CompiledJsonSchemaV1;
  outputSchema: CompiledJsonSchemaV1;
  effectClass: EffectClass;
  timeoutMs: number;
  concurrency: Readonly<{ kind: "parallel" | "serial" }>;
  requiredCapabilities: readonly CapabilityDescriptor[];
  implementationKey: string;
  implementationFingerprint: ToolDigest;
}

export type ToolManifestReasonCode =
  | "invalid_shape"
  | "unknown_key"
  | "missing_field"
  | "invalid_value"
  | "list_limit_exceeded"
  | "duplicate_value"
  | "schema_invalid"
  | "canonical_encode_failed";

export type ToolManifestErrorSafeContext = Readonly<{
  reasonCode: ToolManifestReasonCode;
  field: string;
  limit?: number;
}>;

export type ToolManifestError = Readonly<{
  name: "ToolManifestError";
  code: "TOOL_INPUT_INVALID";
  category: "validation";
  retryable: false;
  recovery: "none";
  safeContext: ToolManifestErrorSafeContext;
}>;

export type ToolManifestResultV1 =
  | Readonly<{ status: "valid"; value: CanonicalToolManifestV1; manifestFingerprint: ToolDigest }>
  | Readonly<{ status: "invalid"; error: ToolManifestError }>;

const UTF8 = new TextEncoder();

const MANIFEST_DECLARED = Object.freeze([
  "schemaVersion",
  "id",
  "semanticVersion",
  "title",
  "inputSchema",
  "outputSchema",
  "effectClass",
  "timeoutMs",
  "concurrency",
  "requiredCapabilities",
  "implementationKey",
  "implementationFingerprint",
] as const);

const CONCURRENCY_DECLARED = Object.freeze(["kind"] as const);
const CAPABILITY_DECLARED = Object.freeze(["kind", "operation"] as const);

const MANIFEST_ALLOWLIST = new Set<string>(MANIFEST_DECLARED);
const CONCURRENCY_ALLOWLIST = new Set<string>(CONCURRENCY_DECLARED);
const CAPABILITY_ALLOWLIST = new Set<string>(CAPABILITY_DECLARED);

const FORBIDDEN_KEYS = Object.freeze([
  "owner",
  "callback",
  "execute",
  "executor",
  "attachment",
  "validateInput",
  "validateOutput",
  "permissionSnapshotRef",
  "latest",
  "version",
] as const);

const FORBIDDEN_SET = new Set<string>(FORBIDDEN_KEYS);

const REASON_CODES = Object.freeze([
  "invalid_shape",
  "unknown_key",
  "missing_field",
  "invalid_value",
  "list_limit_exceeded",
  "duplicate_value",
  "schema_invalid",
  "canonical_encode_failed",
] as const satisfies readonly ToolManifestReasonCode[]);

const FACTORY_KEYS = new Set(["code", "field", "reasonCode", "limit"]);

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const IMPLEMENTATION_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]*$/;
const FINGERPRINT_PATTERN = /^sha256:[a-f0-9]{64}$/;
const SEMVER_PATTERN = /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)(?:-(?:(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*))?$/;
const FIELD_PATTERN = /^\/input(\/[^/]+)*$/;

const EFFECT_CLASSES = Object.freeze([
  "safe_read",
  "mutating_local",
  "mutating_external",
  "user_visible_effect",
  "unknown",
] as const satisfies readonly EffectClass[]);

const PATH_OPERATIONS = Object.freeze([
  "read",
  "list",
  "search",
  "create",
  "write",
  "delete",
] as const);

const FINGERPRINT_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 16,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

const FINGERPRINT_PREFIX = "prologue-tool-manifest-v1\0";
const CAPABILITY_LIMIT = 16;
const TIMEOUT_MIN = 100;
const TIMEOUT_MAX = 300000;

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

class DecodeFailure {
  readonly error: ToolManifestError;

  constructor(error: ToolManifestError) {
    this.error = error;
  }
}

function utf8ByteLength(value: string): number {
  return UTF8.encode(value).byteLength;
}

function hasUnpairedSurrogate(value: string): boolean {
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

function hasForbiddenTitleChar(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x001f || code === 0x007f) return true;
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

function isReasonCode(value: unknown): value is ToolManifestReasonCode {
  return typeof value === "string" && (REASON_CODES as readonly string[]).includes(value);
}

function fallbackFactoryError(): ToolManifestError {
  return Object.freeze({
    name: "ToolManifestError",
    code: "TOOL_INPUT_INVALID",
    category: "validation",
    retryable: false,
    recovery: "none",
    safeContext: Object.freeze({
      reasonCode: "invalid_shape",
      field: "/input",
    }),
  });
}

export function createToolManifestError(input: unknown): ToolManifestError {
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
    if (code !== "TOOL_INPUT_INVALID" || !isReasonCode(reasonCode)) {
      return fallbackFactoryError();
    }
    if (
      typeof field !== "string" ||
      hasUnpairedSurrogate(field) ||
      field.includes("\u0000") ||
      utf8ByteLength(field) < 1 ||
      utf8ByteLength(field) > 256 ||
      !FIELD_PATTERN.test(field)
    ) {
      return fallbackFactoryError();
    }

    const hasLimit = object.values.has("limit");
    const limit = object.values.get("limit");
    if (reasonCode === "list_limit_exceeded") {
      if (
        !hasLimit ||
        typeof limit !== "number" ||
        !Number.isInteger(limit) ||
        Object.is(limit, -0)
      ) {
        return fallbackFactoryError();
      }
    } else if (hasLimit) {
      return fallbackFactoryError();
    }

    const safeContext: {
      reasonCode: ToolManifestReasonCode;
      field: string;
      limit?: number;
    } = { reasonCode, field };
    if (reasonCode === "list_limit_exceeded") {
      safeContext.limit = limit as number;
    }
    return Object.freeze({
      name: "ToolManifestError",
      code: "TOOL_INPUT_INVALID",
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
  reasonCode: ToolManifestReasonCode,
  field: string,
  extras?: Readonly<{ limit?: number }>,
): never {
  const payload: {
    code: "TOOL_INPUT_INVALID";
    reasonCode: ToolManifestReasonCode;
    field: string;
    limit?: number;
  } = { code: "TOOL_INPUT_INVALID", reasonCode, field };
  if (extras && extras.limit !== undefined) payload.limit = extras.limit;
  throw new DecodeFailure(createToolManifestError(payload));
}

function requireObject(value: unknown, pointer: string): ClosedObject {
  const object = readClosedObject(value);
  if (!object) fail("invalid_shape", pointer);
  return object;
}

function requireArray(value: unknown, pointer: string): readonly unknown[] {
  const items = readClosedArray(value);
  if (!items) fail("invalid_shape", pointer);
  return items;
}

function scanKeys(keys: readonly string[], pointer: string, allowlist: ReadonlySet<string>): void {
  const forbidden = minUtf16(keys.filter((key) => FORBIDDEN_SET.has(key)));
  if (forbidden !== undefined) {
    fail("invalid_value", childPointer(pointer, forbidden));
  }
  const unknown = minUtf16(keys.filter((key) => !allowlist.has(key)));
  if (unknown !== undefined) {
    fail("unknown_key", childPointer(pointer, unknown));
  }
}

function firstMissing(values: ReadonlyMap<string, unknown>, required: readonly string[]): string | undefined {
  for (const name of required) {
    if (!values.has(name)) return name;
  }
  return undefined;
}

function decodeBoundedPatternString(
  value: unknown,
  pointer: string,
  minBytes: number,
  maxBytes: number,
  pattern: RegExp,
): string {
  if (typeof value !== "string") fail("invalid_value", pointer);
  if (hasUnpairedSurrogate(value)) fail("invalid_value", pointer);
  const bytes = utf8ByteLength(value);
  if (bytes < minBytes || bytes > maxBytes || !pattern.test(value)) {
    fail("invalid_value", pointer);
  }
  return value;
}

function decodeTitle(value: unknown, pointer: string): string {
  if (typeof value !== "string") fail("invalid_value", pointer);
  if (hasUnpairedSurrogate(value) || hasForbiddenTitleChar(value)) {
    fail("invalid_value", pointer);
  }
  const bytes = utf8ByteLength(value);
  if (bytes < 1 || bytes > 256) fail("invalid_value", pointer);
  return value;
}

function decodeSchemaVersion(value: unknown, pointer: string): 1 {
  if (typeof value !== "number" || value !== 1 || Object.is(value, -0)) {
    fail("invalid_value", pointer);
  }
  return 1;
}

function decodeTimeoutMs(value: unknown, pointer: string): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    Object.is(value, -0) ||
    value < TIMEOUT_MIN ||
    value > TIMEOUT_MAX
  ) {
    fail("invalid_value", pointer);
  }
  return value;
}

function decodeEffectClass(value: unknown, pointer: string): EffectClass {
  if (typeof value !== "string" || !(EFFECT_CLASSES as readonly string[]).includes(value)) {
    fail("invalid_value", pointer);
  }
  return value as EffectClass;
}

function decodeImplementationKey(value: unknown, pointer: string): string {
  return decodeBoundedPatternString(value, pointer, 1, 128, IMPLEMENTATION_KEY_PATTERN);
}

function decodeImplementationFingerprint(value: unknown, pointer: string): ToolDigest {
  if (typeof value !== "string" || !FINGERPRINT_PATTERN.test(value)) {
    fail("invalid_value", pointer);
  }
  return value as ToolDigest;
}

function decodeConcurrency(value: unknown, pointer: string): Readonly<{ kind: "parallel" | "serial" }> {
  const object = requireObject(value, pointer);
  scanKeys(object.keys, pointer, CONCURRENCY_ALLOWLIST);
  const missing = firstMissing(object.values, CONCURRENCY_DECLARED);
  if (missing !== undefined) fail("missing_field", childPointer(pointer, missing));
  const kind = object.values.get("kind");
  if (kind !== "parallel" && kind !== "serial") {
    fail("invalid_value", childPointer(pointer, "kind"));
  }
  return Object.freeze({ kind });
}

function isPathOperation(
  value: unknown,
): value is "read" | "list" | "search" | "create" | "write" | "delete" {
  return typeof value === "string" && (PATH_OPERATIONS as readonly string[]).includes(value);
}

function decodeCapability(value: unknown, pointer: string): CapabilityDescriptor {
  const object = requireObject(value, pointer);
  scanKeys(object.keys, pointer, CAPABILITY_ALLOWLIST);
  const missing = firstMissing(object.values, CAPABILITY_DECLARED);
  if (missing !== undefined) fail("missing_field", childPointer(pointer, missing));
  const kind = object.values.get("kind");
  const operation = object.values.get("operation");
  if (kind === "path") {
    if (!isPathOperation(operation)) fail("invalid_value", childPointer(pointer, "operation"));
    return Object.freeze({ kind, operation });
  }
  if (kind === "process") {
    if (operation !== "execute") fail("invalid_value", childPointer(pointer, "operation"));
    return Object.freeze({ kind, operation });
  }
  if (kind === "network") {
    if (operation !== "connect") fail("invalid_value", childPointer(pointer, "operation"));
    return Object.freeze({ kind, operation });
  }
  if (kind === "tool") {
    if (operation !== "invoke") fail("invalid_value", childPointer(pointer, "operation"));
    return Object.freeze({ kind, operation });
  }
  fail("invalid_value", childPointer(pointer, "kind"));
}

function capabilityKey(capability: CapabilityDescriptor): string {
  return `${capability.kind}\0${capability.operation}`;
}

function compareCapabilities(left: CapabilityDescriptor, right: CapabilityDescriptor): number {
  if (left.kind < right.kind) return -1;
  if (left.kind > right.kind) return 1;
  if (left.operation < right.operation) return -1;
  if (left.operation > right.operation) return 1;
  return 0;
}

function decodeCapabilities(value: unknown, pointer: string): readonly CapabilityDescriptor[] {
  const items = requireArray(value, pointer);
  if (items.length > CAPABILITY_LIMIT) {
    fail("list_limit_exceeded", pointer, { limit: CAPABILITY_LIMIT });
  }
  const decoded: CapabilityDescriptor[] = [];
  for (let index = 0; index < items.length; index += 1) {
    decoded.push(decodeCapability(items[index], childPointer(pointer, String(index))));
  }
  const seen = new Set<string>();
  for (let index = 0; index < decoded.length; index += 1) {
    const capability = decoded[index];
    if (capability === undefined) continue;
    const key = capabilityKey(capability);
    if (seen.has(key)) {
      fail("duplicate_value", childPointer(pointer, String(index)));
    }
    seen.add(key);
  }
  decoded.sort(compareCapabilities);
  return Object.freeze(decoded);
}

function joinSchemaField(base: string, kernelPath: string): string {
  if (kernelPath === "") return base;
  const joined = kernelPath.startsWith("/") ? `${base}${kernelPath}` : `${base}/${kernelPath}`;
  if (
    !hasUnpairedSurrogate(joined) &&
    utf8ByteLength(joined) <= 256 &&
    FIELD_PATTERN.test(joined)
  ) {
    return joined;
  }
  return base;
}

function decodeCompiledSchema(value: unknown, pointer: string): CompiledJsonSchemaV1 {
  try {
    const result = validateCompiledJsonSchemaOutputV1(value);
    if (result.status === "valid") return result.schema;
    fail("schema_invalid", joinSchemaField(pointer, result.issue.path));
  } catch (caught) {
    if (caught instanceof DecodeFailure) throw caught;
    fail("schema_invalid", pointer);
  }
}

function fingerprintManifest(value: CanonicalToolManifestV1): ToolDigest {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      id: value.id,
      semanticVersion: value.semanticVersion,
      title: value.title,
      inputSchemaFingerprint: value.inputSchema.schemaFingerprint,
      outputSchemaFingerprint: value.outputSchema.schemaFingerprint,
      effectClass: value.effectClass,
      timeoutMs: value.timeoutMs,
      concurrency: value.concurrency,
      requiredCapabilities: value.requiredCapabilities,
      implementationKey: value.implementationKey,
      implementationFingerprint: value.implementationFingerprint,
    },
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") {
    fail("canonical_encode_failed", "/input");
  }
  const prefixBytes = UTF8.encode(FINGERPRINT_PREFIX);
  const combined = new Uint8Array(prefixBytes.byteLength + encoded.bytes.byteLength);
  combined.set(prefixBytes, 0);
  combined.set(encoded.bytes, prefixBytes.byteLength);
  return sha256Digest(combined);
}

function decodeManifest(input: unknown): CanonicalToolManifestV1 {
  const pointer = "/input";
  const object = requireObject(input, pointer);
  scanKeys(object.keys, pointer, MANIFEST_ALLOWLIST);
  const missing = firstMissing(object.values, MANIFEST_DECLARED);
  if (missing !== undefined) fail("missing_field", childPointer(pointer, missing));
  decodeSchemaVersion(object.values.get("schemaVersion"), childPointer(pointer, "schemaVersion"));
  const id = decodeBoundedPatternString(object.values.get("id"), childPointer(pointer, "id"), 1, 256, ID_PATTERN);
  const semanticVersion = decodeBoundedPatternString(
    object.values.get("semanticVersion"),
    childPointer(pointer, "semanticVersion"),
    1,
    64,
    SEMVER_PATTERN,
  );
  const title = decodeTitle(object.values.get("title"), childPointer(pointer, "title"));
  const inputSchema = decodeCompiledSchema(
    object.values.get("inputSchema"),
    childPointer(pointer, "inputSchema"),
  );
  const outputSchema = decodeCompiledSchema(
    object.values.get("outputSchema"),
    childPointer(pointer, "outputSchema"),
  );
  const effectClass = decodeEffectClass(
    object.values.get("effectClass"),
    childPointer(pointer, "effectClass"),
  );
  const timeoutMs = decodeTimeoutMs(object.values.get("timeoutMs"), childPointer(pointer, "timeoutMs"));
  const concurrency = decodeConcurrency(
    object.values.get("concurrency"),
    childPointer(pointer, "concurrency"),
  );
  const requiredCapabilities = decodeCapabilities(
    object.values.get("requiredCapabilities"),
    childPointer(pointer, "requiredCapabilities"),
  );
  const implementationKey = decodeImplementationKey(
    object.values.get("implementationKey"),
    childPointer(pointer, "implementationKey"),
  );
  const implementationFingerprint = decodeImplementationFingerprint(
    object.values.get("implementationFingerprint"),
    childPointer(pointer, "implementationFingerprint"),
  );
  return Object.freeze({
    schemaVersion: 1 as const,
    id,
    semanticVersion,
    title,
    inputSchema,
    outputSchema,
    effectClass,
    timeoutMs,
    concurrency,
    requiredCapabilities,
    implementationKey,
    implementationFingerprint,
  });
}

function invalidResult(caught: unknown): ToolManifestResultV1 {
  if (caught instanceof DecodeFailure) {
    return Object.freeze({ status: "invalid", error: caught.error });
  }
  return Object.freeze({
    status: "invalid",
    error: createToolManifestError({
      code: "TOOL_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    }),
  });
}

export function canonicalizeToolManifest(input: unknown): ToolManifestResultV1 {
  try {
    const value = decodeManifest(input);
    const manifestFingerprint = fingerprintManifest(value);
    return Object.freeze({ status: "valid", value, manifestFingerprint });
  } catch (caught) {
    return invalidResult(caught);
  }
}
