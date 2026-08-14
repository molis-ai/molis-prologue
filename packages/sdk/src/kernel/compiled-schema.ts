import type { CompiledJsonSchemaV1 } from "./contract-schema.js";
import { encodeCanonicalJsonValueV1 } from "./canonical-json.js";
import { sha256Digest } from "./sha256.js";

export type CompiledJsonSchemaOutputIssueCodeV1 =
  | "COMPILED_SCHEMA_SHAPE_INVALID"
  | "COMPILED_SCHEMA_DIALECT_UNSUPPORTED"
  | "COMPILED_SCHEMA_METRICS_INVALID"
  | "COMPILED_SCHEMA_CANONICAL_MISMATCH"
  | "COMPILED_SCHEMA_FINGERPRINT_MISMATCH";

export type CompiledJsonSchemaOutputValidationResultV1 =
  | Readonly<{ status: "valid"; schema: CompiledJsonSchemaV1 }>
  | Readonly<{
      status: "invalid";
      issue: Readonly<{
        code: CompiledJsonSchemaOutputIssueCodeV1;
        path: string;
      }>;
    }>;

const WRAPPER_KEYS = [
  "schemaDialect",
  "schema",
  "schemaCanonicalJson",
  "schemaFingerprint",
  "metrics",
] as const;

const METRICS_KEYS = [
  "canonicalBytes",
  "maxDepth",
  "nodeCount",
  "propertyDeclarationCount",
  "maxRefHops",
] as const;

const METRICS_RANGE: Readonly<Record<(typeof METRICS_KEYS)[number], readonly [number, number]>> = {
  canonicalBytes: [1, 262144],
  maxDepth: [1, 64],
  nodeCount: [1, 4096],
  propertyDeclarationCount: [0, 4096],
  maxRefHops: [0, 64],
};

const ACCEPTED_DIALECT = "prologue-json-schema-2020-12@1";
const FINGERPRINT_RE = /^sha256:[0-9a-f]{64}$/;
const MAX_CANONICAL_BYTES = 262144;

const acceptedSchemaEncodingLimits = Object.freeze({
  maxDepth: 256,
  maxNodes: 1_000_000,
  maxObjectProperties: 100_000,
  maxArrayItems: 100_000,
  maxStringUtf8Bytes: 8_388_608,
  maxCanonicalBytes: 262144,
});

const textEncoder = new TextEncoder();

class ValidationFailure {
  readonly code: CompiledJsonSchemaOutputIssueCodeV1;
  readonly path: string;

  constructor(code: CompiledJsonSchemaOutputIssueCodeV1, path: string) {
    this.code = code;
    this.path = path;
  }
}

function fail(code: CompiledJsonSchemaOutputIssueCodeV1, path: string): never {
  throw new ValidationFailure(code, boundPath(path));
}

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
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

function utf8ByteLength(value: string): number {
  let total = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x7f) total += 1;
    else if (code <= 0x7ff) total += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      total += 4;
      index += 1;
    } else {
      total += 3;
    }
  }
  return total;
}

function pointerSegment(segment: string): string {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}

function boundPath(path: string): string {
  if (!hasUnpairedSurrogate(path) && utf8ByteLength(path) <= 256) return path;
  const cut = path.lastIndexOf("/");
  if (cut <= 0) return "";
  return boundPath(path.slice(0, cut));
}

function childPath(parent: string, segment: string): string {
  if (hasUnpairedSurrogate(segment)) return parent;
  const next = `${parent}/${pointerSegment(segment)}`;
  return utf8ByteLength(next) > 256 ? parent : next;
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return descriptor.enumerable === true
    && Object.prototype.hasOwnProperty.call(descriptor, "value")
    && typeof descriptor.get !== "function"
    && typeof descriptor.set !== "function";
}

function safePrototype(value: object): object | null | undefined {
  try {
    return Object.getPrototypeOf(value);
  } catch {
    return undefined;
  }
}

function safeOwnKeys(value: object): Array<string | symbol> | undefined {
  try {
    return Reflect.ownKeys(value);
  } catch {
    return undefined;
  }
}

function safeDescriptor(value: object, key: PropertyKey): PropertyDescriptor | undefined | null {
  try {
    return Object.getOwnPropertyDescriptor(value, key);
  } catch {
    return null;
  }
}

function safeIsArray(value: object): boolean | undefined {
  try {
    return Array.isArray(value);
  } catch {
    return undefined;
  }
}

function inspectOrdinaryPlainObject(
  value: unknown,
  failCode: CompiledJsonSchemaOutputIssueCodeV1,
  path: string,
): object {
  if (value === null || typeof value !== "object") fail(failCode, path);
  const objectValue = value;
  const isArray = safeIsArray(objectValue);
  if (isArray === undefined || isArray) fail(failCode, path);
  if (safePrototype(objectValue) !== Object.prototype) fail(failCode, path);
  const keys = safeOwnKeys(objectValue);
  if (keys === undefined) fail(failCode, path);
  for (const key of keys) {
    if (typeof key !== "string") fail(failCode, path);
    const fieldPath = childPath(path, key);
    const descriptor = safeDescriptor(objectValue, key);
    if (descriptor === null || descriptor === undefined || !isDataDescriptor(descriptor)) {
      fail(failCode, fieldPath === path ? path : fieldPath);
    }
  }
  return objectValue;
}

function ownStringKeys(
  value: object,
  failCode: CompiledJsonSchemaOutputIssueCodeV1,
  path: string,
): string[] {
  const keys = safeOwnKeys(value);
  if (keys === undefined) fail(failCode, path);
  const stringKeys: string[] = [];
  for (const key of keys) {
    if (typeof key !== "string") fail(failCode, path);
    stringKeys.push(key);
  }
  return stringKeys;
}

function ownDataValue(
  value: object,
  key: string,
  failCode: CompiledJsonSchemaOutputIssueCodeV1,
  path: string,
): unknown {
  const descriptor = safeDescriptor(value, key);
  if (descriptor === null || descriptor === undefined || !isDataDescriptor(descriptor)) {
    fail(failCode, path);
  }
  return descriptor.value;
}

function rejectClosedKeys(
  keys: readonly string[],
  required: readonly string[],
  extraCode: CompiledJsonSchemaOutputIssueCodeV1,
  missingCode: CompiledJsonSchemaOutputIssueCodeV1,
  parentPath: string,
): void {
  const extras = keys.filter((key) => !required.includes(key)).sort(compareCodeUnits);
  if (extras.length > 0) fail(extraCode, childPath(parentPath, extras[0]!));
  for (const field of required) {
    if (!keys.includes(field)) fail(missingCode, `${parentPath}/${field}`);
  }
}

function remapEncoderPath(path: string): string {
  if (path === "/value") return "/schema";
  if (path.startsWith("/value/")) return `/schema/${path.slice("/value/".length)}`;
  return path;
}

function frame(bytes: Uint8Array): Uint8Array {
  const output = new Uint8Array(bytes.byteLength + 4);
  new DataView(output.buffer, output.byteOffset, output.byteLength).setUint32(0, bytes.byteLength, false);
  output.set(bytes, 4);
  return output;
}

function concatenate(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function schemaFingerprintFromEncoderBytes(schemaCanonicalBytes: Uint8Array): `sha256:${string}` {
  return sha256Digest(concatenate([
    textEncoder.encode("prologue-json-schema-2020-12-v1\0"),
    frame(textEncoder.encode(ACCEPTED_DIALECT)),
    frame(schemaCanonicalBytes),
  ]));
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
}

function invalidResult(
  code: CompiledJsonSchemaOutputIssueCodeV1,
  path: string,
): CompiledJsonSchemaOutputValidationResultV1 {
  return Object.freeze({
    status: "invalid" as const,
    issue: Object.freeze({ code, path: boundPath(path) }),
  });
}

function validResult(schema: CompiledJsonSchemaV1): CompiledJsonSchemaOutputValidationResultV1 {
  return Object.freeze({
    status: "valid" as const,
    schema,
  });
}

function validateClosedCompiledObject(input: unknown): CompiledJsonSchemaV1 {
  const wrapper = inspectOrdinaryPlainObject(input, "COMPILED_SCHEMA_SHAPE_INVALID", "");
  const keys = ownStringKeys(wrapper, "COMPILED_SCHEMA_SHAPE_INVALID", "");
  rejectClosedKeys(
    keys,
    WRAPPER_KEYS,
    "COMPILED_SCHEMA_SHAPE_INVALID",
    "COMPILED_SCHEMA_SHAPE_INVALID",
    "",
  );

  const schemaDialect = ownDataValue(wrapper, "schemaDialect", "COMPILED_SCHEMA_SHAPE_INVALID", "/schemaDialect");
  if (typeof schemaDialect !== "string") fail("COMPILED_SCHEMA_SHAPE_INVALID", "/schemaDialect");
  if (schemaDialect !== ACCEPTED_DIALECT) fail("COMPILED_SCHEMA_DIALECT_UNSUPPORTED", "/schemaDialect");

  const schemaCanonicalJson = ownDataValue(
    wrapper,
    "schemaCanonicalJson",
    "COMPILED_SCHEMA_SHAPE_INVALID",
    "/schemaCanonicalJson",
  );
  if (
    typeof schemaCanonicalJson !== "string"
    || hasUnpairedSurrogate(schemaCanonicalJson)
  ) {
    fail("COMPILED_SCHEMA_SHAPE_INVALID", "/schemaCanonicalJson");
  }
  const canonicalUtf8Bytes = textEncoder.encode(schemaCanonicalJson).byteLength;
  if (canonicalUtf8Bytes < 1 || canonicalUtf8Bytes > MAX_CANONICAL_BYTES) {
    fail("COMPILED_SCHEMA_SHAPE_INVALID", "/schemaCanonicalJson");
  }

  const schemaFingerprint = ownDataValue(
    wrapper,
    "schemaFingerprint",
    "COMPILED_SCHEMA_SHAPE_INVALID",
    "/schemaFingerprint",
  );
  if (typeof schemaFingerprint !== "string" || !FINGERPRINT_RE.test(schemaFingerprint)) {
    fail("COMPILED_SCHEMA_SHAPE_INVALID", "/schemaFingerprint");
  }

  const metricsRaw = ownDataValue(wrapper, "metrics", "COMPILED_SCHEMA_SHAPE_INVALID", "/metrics");
  const metricsObject = inspectOrdinaryPlainObject(
    metricsRaw,
    "COMPILED_SCHEMA_METRICS_INVALID",
    "/metrics",
  );
  const metricKeys = ownStringKeys(metricsObject, "COMPILED_SCHEMA_METRICS_INVALID", "/metrics");
  rejectClosedKeys(
    metricKeys,
    METRICS_KEYS,
    "COMPILED_SCHEMA_METRICS_INVALID",
    "COMPILED_SCHEMA_METRICS_INVALID",
    "/metrics",
  );

  const metrics = {
    canonicalBytes: 0,
    maxDepth: 0,
    nodeCount: 0,
    propertyDeclarationCount: 0,
    maxRefHops: 0,
  };
  for (const field of METRICS_KEYS) {
    const fieldPath = `/metrics/${field}`;
    const fieldValue = ownDataValue(
      metricsObject,
      field,
      "COMPILED_SCHEMA_METRICS_INVALID",
      fieldPath,
    );
    const range = METRICS_RANGE[field];
    if (
      typeof fieldValue !== "number"
      || !Number.isSafeInteger(fieldValue)
      || fieldValue < range[0]
      || fieldValue > range[1]
    ) {
      fail("COMPILED_SCHEMA_METRICS_INVALID", fieldPath);
    }
    metrics[field] = fieldValue;
  }

  const schema = ownDataValue(wrapper, "schema", "COMPILED_SCHEMA_SHAPE_INVALID", "/schema");
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: schema,
    limits: acceptedSchemaEncodingLimits,
  });
  if (encoded.status !== "valid") {
    fail("COMPILED_SCHEMA_SHAPE_INVALID", remapEncoderPath(encoded.issue.path));
  }
  if (
    encoded.value === null
    || typeof encoded.value !== "object"
    || Array.isArray(encoded.value)
  ) {
    fail("COMPILED_SCHEMA_SHAPE_INVALID", "/schema");
  }

  let decoded: string;
  try {
    decoded = decodeUtf8(encoded.bytes);
  } catch {
    fail("COMPILED_SCHEMA_SHAPE_INVALID", "/schemaCanonicalJson");
  }
  if (decoded !== schemaCanonicalJson) {
    fail("COMPILED_SCHEMA_CANONICAL_MISMATCH", "/schemaCanonicalJson");
  }
  if (metrics.canonicalBytes !== encoded.bytes.byteLength) {
    fail("COMPILED_SCHEMA_CANONICAL_MISMATCH", "/metrics/canonicalBytes");
  }

  const recomputed = schemaFingerprintFromEncoderBytes(encoded.bytes);
  if (recomputed !== schemaFingerprint) {
    fail("COMPILED_SCHEMA_FINGERPRINT_MISMATCH", "/schemaFingerprint");
  }

  return Object.freeze({
    schemaDialect: ACCEPTED_DIALECT,
    schema: encoded.value as CompiledJsonSchemaV1["schema"],
    schemaCanonicalJson: decoded,
    schemaFingerprint: recomputed,
    metrics: Object.freeze({
      canonicalBytes: metrics.canonicalBytes,
      maxDepth: metrics.maxDepth,
      nodeCount: metrics.nodeCount,
      propertyDeclarationCount: metrics.propertyDeclarationCount,
      maxRefHops: metrics.maxRefHops,
    }),
  });
}

export function validateCompiledJsonSchemaOutputV1(
  input: unknown,
): CompiledJsonSchemaOutputValidationResultV1 {
  try {
    return validResult(validateClosedCompiledObject(input));
  } catch (error) {
    if (error instanceof ValidationFailure) return invalidResult(error.code, error.path);
    return invalidResult("COMPILED_SCHEMA_SHAPE_INVALID", "");
  }
}
