import type {
  CanonicalJson,
  CompiledJsonSchemaV1,
  ContractSchemaMetrics,
  JsonSchema,
  JsonSchemaTypeName,
} from "../../../kernel/contract-schema.js";
import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import type { ExactRef } from "../../../kernel/identity.js";

export type {
  CanonicalJson,
  CompiledJsonSchemaV1,
  ContractSchemaMetrics,
  JsonSchema,
  JsonSchemaTypeName,
} from "../../../kernel/contract-schema.js";

export interface ContractSemanticValidatorDescriptor {
  readonly kind: "product_function_v1" | "output_only_v1";
  readonly key: string;
  readonly version: string;
  readonly fingerprint: `sha256:${string}`;
}

export interface ContractLimitsV1 {
  readonly maxSchemaBytes: number;
  readonly maxSchemaDepth: number;
  readonly maxSchemaNodes: number;
  readonly maxSchemaProperties: number;
  readonly maxValueBytes: number;
  readonly maxDepth: number;
  readonly maxNodes: number;
  readonly maxObjectProperties: number;
  readonly maxArrayItems: number;
  readonly maxStringUtf8Bytes: number;
  readonly maxIssues: number;
}

export interface ContractDefinition {
  readonly contractId: string;
  readonly direction: "input" | "output";
  readonly schemaDialect: "prologue-json-schema-2020-12@1";
  readonly schema: JsonSchema;
  readonly semanticValidator?: ContractSemanticValidatorDescriptor;
  readonly limits: Readonly<ContractLimitsV1>;
}

declare const contractType: unique symbol;

export interface ContractSnapshot<T> {
  readonly ref: ExactRef<"contract">;
  readonly definition: ContractDefinition;
  readonly schemaFingerprint: `sha256:${string}`;
  readonly limitsFingerprint: `sha256:${string}`;
  readonly definitionFingerprint: `sha256:${string}`;
  readonly state: "active";
  readonly [contractType]?: T;
}

export interface CompiledContractDefinitionV1 {
  readonly definition: ContractDefinition;
  readonly compiledSchema: CompiledJsonSchemaV1;
  readonly limitsFingerprint: `sha256:${string}`;
  readonly definitionCanonicalJson: string;
  readonly definitionFingerprint: `sha256:${string}`;
}

export type ContractSchemaIssueCode =
  | "CONTRACT_SHAPE_INVALID"
  | "CONTRACT_ID_INVALID"
  | "CONTRACT_DIRECTION_INVALID"
  | "CONTRACT_DIALECT_UNSUPPORTED"
  | "CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID"
  | "CONTRACT_LIMIT_INVALID"
  | "SCHEMA_SHAPE_INVALID"
  | "SCHEMA_UNSUPPORTED_KEYWORD"
  | "SCHEMA_KEYWORD_INVALID"
  | "SCHEMA_CONSTRAINT_INVALID"
  | "SCHEMA_REFERENCE_INVALID"
  | "SCHEMA_REFERENCE_MISSING"
  | "SCHEMA_REFERENCE_CYCLE"
  | "SCHEMA_LIMIT_EXCEEDED";

export interface ContractSchemaError extends Error {
  readonly code: "CONTRACT_INVALID";
  readonly retry: "never";
  readonly recovery: "fix_input";
  readonly issueRefs: readonly Readonly<{
    code: ContractSchemaIssueCode;
    path: string;
  }>[];
}

const DIALECT = "prologue-json-schema-2020-12@1" as const;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const ABS_MAX_SCHEMA_BYTES = 262144;
const ABS_MAX_SCHEMA_DEPTH = 64;
const ABS_MAX_SCHEMA_NODES = 4096;
const ABS_MAX_SCHEMA_PROPERTIES = 4096;
const ABS_MAX_VALUE_BYTES = 16777216;
const ABS_MAX_DEPTH = 64;
const ABS_MAX_NODES = 1_000_000;
const ABS_MAX_OBJECT_PROPERTIES = 100_000;
const ABS_MAX_ARRAY_ITEMS = 100_000;
const ABS_MAX_STRING_UTF8_BYTES = 8_388_608;
const ABS_MAX_ISSUES = 100;

const LIMIT_FIELDS = [
  "maxSchemaBytes",
  "maxSchemaDepth",
  "maxSchemaNodes",
  "maxSchemaProperties",
  "maxValueBytes",
  "maxDepth",
  "maxNodes",
  "maxObjectProperties",
  "maxArrayItems",
  "maxStringUtf8Bytes",
  "maxIssues",
] as const;

const LIMIT_RANGES: Readonly<Record<(typeof LIMIT_FIELDS)[number], readonly [number, number]>> = {
  maxSchemaBytes: [1, ABS_MAX_SCHEMA_BYTES],
  maxSchemaDepth: [1, ABS_MAX_SCHEMA_DEPTH],
  maxSchemaNodes: [1, ABS_MAX_SCHEMA_NODES],
  maxSchemaProperties: [1, ABS_MAX_SCHEMA_PROPERTIES],
  maxValueBytes: [1, ABS_MAX_VALUE_BYTES],
  maxDepth: [1, ABS_MAX_DEPTH],
  maxNodes: [1, ABS_MAX_NODES],
  maxObjectProperties: [1, ABS_MAX_OBJECT_PROPERTIES],
  maxArrayItems: [1, ABS_MAX_ARRAY_ITEMS],
  maxStringUtf8Bytes: [1, ABS_MAX_STRING_UTF8_BYTES],
  maxIssues: [1, ABS_MAX_ISSUES],
};

const SUPPORTED_KEYWORDS = [
  "$ref",
  "$defs",
  "type",
  "const",
  "enum",
  "allOf",
  "anyOf",
  "oneOf",
  "properties",
  "required",
  "additionalProperties",
  "prefixItems",
  "items",
  "minProperties",
  "maxProperties",
  "minItems",
  "maxItems",
  "uniqueItems",
  "minLength",
  "maxLength",
  "minimum",
  "exclusiveMinimum",
  "maximum",
  "exclusiveMaximum",
] as const;

const SUPPORTED_KEYWORD_SET = new Set<string>(SUPPORTED_KEYWORDS);
const TYPE_NAMES = new Set<string>(["null", "boolean", "object", "array", "number", "integer", "string"]);
const CONTRACT_ID_RE = /^[a-z][a-z0-9]*(?:[._:-][a-z0-9]+)*$/;
const DESCRIPTOR_TOKEN_RE = /^[A-Za-z0-9][A-Za-z0-9._:@-]*$/;
const DEFS_NAME_RE = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const PROPERTY_NAME_RE = /^[A-Za-z_][A-Za-z0-9_.:-]{0,127}$/;
const FINGERPRINT_RE = /^sha256:[a-f0-9]{64}$/;
const LOCAL_REF_RE = /^#\/\$defs\/([A-Za-z][A-Za-z0-9_-]{0,63})$/;

const textEncoder = new TextEncoder();

class CompileFailure extends Error {
  readonly code: ContractSchemaIssueCode;
  readonly path: string;
  constructor(code: ContractSchemaIssueCode, path: string) {
    super(code);
    this.code = code;
    this.path = path;
  }
}

function fail(code: ContractSchemaIssueCode, path: string): never {
  throw new CompileFailure(code, path);
}

function createContractSchemaError(code: ContractSchemaIssueCode, path: string): ContractSchemaError {
  const issue = Object.freeze({ code, path });
  const issueRefs = Object.freeze([issue]);
  const error = new Error("CONTRACT_INVALID") as ContractSchemaError;
  Object.defineProperty(error, "name", { value: "Error", enumerable: false, configurable: true, writable: true });
  Object.defineProperty(error, "message", { value: "CONTRACT_INVALID", enumerable: false, configurable: true, writable: true });
  Object.defineProperty(error, "stack", { value: undefined, enumerable: false, configurable: true, writable: true });
  Object.defineProperty(error, "code", { value: "CONTRACT_INVALID", enumerable: true, configurable: false, writable: false });
  Object.defineProperty(error, "retry", { value: "never", enumerable: true, configurable: false, writable: false });
  Object.defineProperty(error, "recovery", { value: "fix_input", enumerable: true, configurable: false, writable: false });
  Object.defineProperty(error, "issueRefs", { value: issueRefs, enumerable: true, configurable: false, writable: false });
  return Object.freeze(error);
}

function safeGetPrototypeOf(value: object): object | null {
  try {
    return Object.getPrototypeOf(value);
  } catch {
    return null;
  }
}

function safeOwnKeys(value: object): string[] | null {
  try {
    return Object.keys(value);
  } catch {
    return null;
  }
}

/** All own keys including non-enumerable; used by closed-graph preflight only. */
function safeReflectOwnKeys(value: object): Array<string | symbol> | null {
  try {
    return Reflect.ownKeys(value);
  } catch {
    return null;
  }
}

function safeGetOwnPropertyDescriptor(value: object, key: PropertyKey): PropertyDescriptor | undefined | null {
  try {
    return Object.getOwnPropertyDescriptor(value, key);
  } catch {
    return null;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  return safeGetPrototypeOf(value) === Object.prototype;
}

function isPlainArray(value: unknown): value is unknown[] {
  if (!Array.isArray(value)) return false;
  return safeGetPrototypeOf(value) === Array.prototype;
}

/** Dense Array.prototype array with only enumerable data index properties; no extra/symbol/accessor. */
function assertClosedDenseArray(
  value: unknown,
  path: string,
  shapeCode: ContractSchemaIssueCode,
): asserts value is unknown[] {
  try {
    if (!isPlainArray(value)) fail(shapeCode, path);
    const ownKeys = safeReflectOwnKeys(value);
    if (ownKeys === null) fail(shapeCode, path);
    const length = value.length;
    for (const key of ownKeys) {
      if (typeof key === "symbol") fail(shapeCode, path);
      if (key === "length") continue;
      if (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= length) fail(shapeCode, path);
      const descriptor = safeGetOwnPropertyDescriptor(value, key);
      if (
        descriptor === null
        || descriptor === undefined
        || descriptor.enumerable !== true
        || !("value" in descriptor)
        || typeof descriptor.get === "function"
        || typeof descriptor.set === "function"
      ) {
        fail(shapeCode, path);
      }
    }
    for (let index = 0; index < length; index += 1) {
      if (!Object.prototype.hasOwnProperty.call(value, index)) fail(shapeCode, path);
      const descriptor = safeGetOwnPropertyDescriptor(value, index);
      if (
        descriptor === null
        || descriptor === undefined
        || descriptor.enumerable !== true
        || !("value" in descriptor)
        || typeof descriptor.get === "function"
      ) {
        fail(shapeCode, path);
      }
    }
  } catch (error) {
    if (error instanceof CompileFailure) throw error;
    fail(shapeCode, path);
  }
}

/** Ordinary plain object: Object.prototype; every string own key is enumerable data; no symbols/accessors/undefined. */
function assertClosedPlainObject(
  value: unknown,
  path: string,
  shapeCode: ContractSchemaIssueCode,
): asserts value is Record<string, unknown> {
  try {
    if (!isPlainObject(value)) fail(shapeCode, path);
    const ownKeys = safeReflectOwnKeys(value);
    if (ownKeys === null) fail(shapeCode, path);
    for (const key of ownKeys) {
      if (typeof key === "symbol") {
        fail(shapeCode, path === "" ? "" : path);
        continue;
      }
      if (hasUnpairedSurrogate(key)) fail(shapeCode, path);
      const fieldPath = path === "" ? `/${pointerSegment(key)}` : `${path}/${pointerSegment(key)}`;
      const descriptor = safeGetOwnPropertyDescriptor(value, key);
      // Non-enumerable extra/accessor must not slip past Object.keys-only scans.
      if (
        descriptor === null
        || descriptor === undefined
        || descriptor.enumerable !== true
        || !("value" in descriptor)
        || typeof descriptor.get === "function"
        || typeof descriptor.set === "function"
      ) {
        fail(shapeCode, fieldPath);
      }
      if (descriptor.value === undefined) fail(shapeCode, fieldPath);
    }
  } catch (error) {
    if (error instanceof CompileFailure) throw error;
    fail(shapeCode, path);
  }
}

function pointerSegment(segment: string): string {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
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

function utf8Bytes(value: string): number {
  return textEncoder.encode(value).byteLength;
}

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isCanonicalNumber(value: unknown): value is number {
  return typeof value === "number"
    && Number.isFinite(value)
    && !Object.is(value, -0)
    && Math.abs(value) <= MAX_SAFE;
}

function deepFreeze<T>(value: T): T {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return value;
  if (Object.isFrozen(value)) return value;
  if (Array.isArray(value)) {
    for (const entry of value) deepFreeze(entry);
    return Object.freeze(value);
  }
  for (const key of Reflect.ownKeys(value as object)) {
    const descriptor = Object.getOwnPropertyDescriptor(value as object, key);
    if (descriptor !== undefined && "value" in descriptor) deepFreeze(descriptor.value);
  }
  return Object.freeze(value);
}

type CanonicalEncodingLimits = {
  readonly maxDepth: number;
  readonly maxNodes: number;
  readonly maxObjectProperties: number;
  readonly maxArrayItems: number;
  readonly maxStringUtf8Bytes: number;
  readonly maxCanonicalBytes: number;
};

function valueEncodingLimits(limits: ContractLimitsV1): CanonicalEncodingLimits {
  return {
    maxDepth: limits.maxDepth,
    maxNodes: limits.maxNodes,
    maxObjectProperties: limits.maxObjectProperties,
    maxArrayItems: limits.maxArrayItems,
    maxStringUtf8Bytes: limits.maxStringUtf8Bytes,
    maxCanonicalBytes: limits.maxValueBytes,
  };
}

function schemaEncodingLimits(maxSchemaBytes: number): CanonicalEncodingLimits {
  return {
    maxDepth: 256,
    maxNodes: ABS_MAX_NODES,
    maxObjectProperties: ABS_MAX_OBJECT_PROPERTIES,
    maxArrayItems: ABS_MAX_ARRAY_ITEMS,
    maxStringUtf8Bytes: ABS_MAX_STRING_UTF8_BYTES,
    maxCanonicalBytes: maxSchemaBytes,
  };
}

function definitionEncodingLimits(): CanonicalEncodingLimits {
  return {
    maxDepth: 256,
    maxNodes: ABS_MAX_NODES,
    maxObjectProperties: ABS_MAX_OBJECT_PROPERTIES,
    maxArrayItems: ABS_MAX_ARRAY_ITEMS,
    maxStringUtf8Bytes: ABS_MAX_STRING_UTF8_BYTES,
    maxCanonicalBytes: ABS_MAX_VALUE_BYTES,
  };
}

function stripValuePath(kernelPath: string): string {
  if (kernelPath === "/value") return "";
  if (kernelPath.startsWith("/value/")) return kernelPath.slice("/value".length);
  return "";
}

function prefixSite(site: string, relative: string): string {
  return relative === "" ? site : `${site}${relative}`;
}

function decodeCanonicalText(bytes: Uint8Array, site: string): string {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    fail("CONTRACT_SHAPE_INVALID", site);
  }
}

function encodeConstEnumValue(
  value: unknown,
  limits: ContractLimitsV1,
  site: string,
): { readonly copied: CanonicalJson; readonly text: string } {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value,
    limits: valueEncodingLimits(limits),
  });
  if (encoded.status === "valid") {
    return { copied: encoded.value, text: decodeCanonicalText(encoded.bytes, site) };
  }
  const path = prefixSite(site, stripValuePath(encoded.issue.path));
  switch (encoded.issue.code) {
    case "CANONICAL_JSON_NUMBER_UNSAFE":
    case "CANONICAL_JSON_UNICODE_INVALID":
    case "CANONICAL_JSON_SHAPE_INVALID":
      fail("SCHEMA_KEYWORD_INVALID", path);
    case "CANONICAL_JSON_DEPTH_EXCEEDED":
    case "CANONICAL_JSON_NODES_EXCEEDED":
    case "CANONICAL_JSON_OBJECT_PROPERTIES_EXCEEDED":
    case "CANONICAL_JSON_ARRAY_ITEMS_EXCEEDED":
    case "CANONICAL_JSON_STRING_BYTES_EXCEEDED":
    case "CANONICAL_JSON_BYTES_EXCEEDED":
      fail("SCHEMA_LIMIT_EXCEEDED", path);
    default:
      fail("CONTRACT_SHAPE_INVALID", site);
  }
}

function encodeTrustedGraph(
  value: unknown,
  limits: CanonicalEncodingLimits,
  site: string,
  bytesExceeded: "schema" | "trusted",
): { readonly text: string; readonly bytes: Uint8Array } {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value,
    limits,
  });
  if (encoded.status === "valid") {
    return { text: decodeCanonicalText(encoded.bytes, site), bytes: encoded.bytes };
  }
  if (
    encoded.issue.code === "CANONICAL_JSON_BYTES_EXCEEDED"
    || (bytesExceeded === "schema" && encoded.issue.code.endsWith("_EXCEEDED"))
  ) {
    fail("SCHEMA_LIMIT_EXCEEDED", site);
  }
  fail("CONTRACT_SHAPE_INVALID", site);
}

function concatenate(parts: readonly Uint8Array[]): Uint8Array {
  const length = parts.reduce((total, part) => total + part.byteLength, 0);
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function frame(bytes: Uint8Array): Uint8Array {
  const output = new Uint8Array(bytes.byteLength + 4);
  new DataView(output.buffer, output.byteOffset, output.byteLength).setUint32(0, bytes.byteLength, false);
  output.set(bytes, 4);
  return output;
}

function digestParts(parts: readonly Uint8Array[]): `sha256:${string}` {
  return sha256Digest(concatenate(parts));
}

type MutableSchema = {
  $ref?: string;
  $defs?: Record<string, MutableSchema>;
  type?: JsonSchemaTypeName;
  const?: CanonicalJson;
  enum?: CanonicalJson[];
  allOf?: MutableSchema[];
  anyOf?: MutableSchema[];
  oneOf?: MutableSchema[];
  properties?: Record<string, MutableSchema>;
  required?: string[];
  additionalProperties?: false | MutableSchema;
  minProperties?: number;
  maxProperties?: number;
  prefixItems?: MutableSchema[];
  items?: false | MutableSchema;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
};

type CompileContext = {
  limits: ContractLimitsV1;
  schemaPaths: string[];
  schemaDepths: number[];
  propertyPaths: string[];
  maxDepth: number;
  rootDefs: Map<string, MutableSchema>;
};

function registerSchemaVisit(ctx: CompileContext, path: string, depth: number): void {
  // Absolute hard bounds only during structural preorder; configured limits checked after refs.
  if (depth > ABS_MAX_SCHEMA_DEPTH) fail("SCHEMA_LIMIT_EXCEEDED", path);
  if (ctx.schemaPaths.length + 1 > ABS_MAX_SCHEMA_NODES) fail("SCHEMA_LIMIT_EXCEEDED", path);
  ctx.schemaPaths.push(path);
  ctx.schemaDepths.push(depth);
  ctx.maxDepth = Math.max(ctx.maxDepth, depth);
}

function registerPropertyVisit(ctx: CompileContext, path: string): void {
  if (ctx.propertyPaths.length + 1 > ABS_MAX_SCHEMA_PROPERTIES) fail("SCHEMA_LIMIT_EXCEEDED", path);
  ctx.propertyPaths.push(path);
}

function validateCountKeyword(value: unknown, path: string, maxBound: number): number {
  if (!isNonNegativeSafeInteger(value) || value > maxBound) fail("SCHEMA_KEYWORD_INVALID", path);
  return value;
}

function validateNumericBound(value: unknown, path: string): number {
  if (!isCanonicalNumber(value)) fail("SCHEMA_KEYWORD_INVALID", path);
  return value;
}

function compileSchemaNode(
  raw: unknown,
  path: string,
  depth: number,
  ctx: CompileContext,
  isRoot: boolean,
  visited: WeakSet<object>,
): MutableSchema {
  try {
    if (raw !== null && typeof raw === "object") {
      if (visited.has(raw)) fail("SCHEMA_SHAPE_INVALID", path);
      visited.add(raw);
    }
    assertClosedPlainObject(raw, path, "SCHEMA_SHAPE_INVALID");
  } catch (error) {
    if (error instanceof CompileFailure) throw error;
    fail("SCHEMA_SHAPE_INVALID", path);
  }

  registerSchemaVisit(ctx, path, depth);

  const keys = safeOwnKeys(raw) ?? [];
  if (keys.length === 0) fail("SCHEMA_SHAPE_INVALID", path);

  const unknown = keys.filter((key) => !SUPPORTED_KEYWORD_SET.has(key)).sort(compareCodeUnits);
  if (unknown.length > 0) fail("SCHEMA_UNSUPPORTED_KEYWORD", `${path}/${pointerSegment(unknown[0]!)}`);

  const hasAssertion = keys.some((key) => key !== "$defs");
  if (!hasAssertion) fail("SCHEMA_SHAPE_INVALID", path);

  if (!isRoot && Object.prototype.hasOwnProperty.call(raw, "$defs")) {
    fail("SCHEMA_KEYWORD_INVALID", `${path}/$defs`);
  }

  if (Object.prototype.hasOwnProperty.call(raw, "$ref")) {
    const siblings = keys.filter((key) => key !== "$ref" && key !== "$defs");
    if (siblings.length > 0) fail("SCHEMA_KEYWORD_INVALID", `${path}/$ref`);
  }

  const out: MutableSchema = {};

  if (Object.prototype.hasOwnProperty.call(raw, "$ref")) {
    const refValue = raw.$ref;
    if (typeof refValue !== "string" || hasUnpairedSurrogate(refValue)) fail("SCHEMA_KEYWORD_INVALID", `${path}/$ref`);
    out.$ref = refValue;
  }

  if (Object.prototype.hasOwnProperty.call(raw, "$defs")) {
    if (!isRoot) fail("SCHEMA_KEYWORD_INVALID", `${path}/$defs`);
    const defsRaw = raw.$defs;
    assertClosedPlainObject(defsRaw, `${path}/$defs`, "SCHEMA_KEYWORD_INVALID");
    const defs: Record<string, MutableSchema> = {};
    const defKeys = safeOwnKeys(defsRaw) ?? [];
    for (const name of [...defKeys].sort(compareCodeUnits)) {
      if (!DEFS_NAME_RE.test(name) || hasUnpairedSurrogate(name)) fail("SCHEMA_KEYWORD_INVALID", `${path}/$defs/${pointerSegment(name)}`);
      const childPath = `${path}/$defs/${pointerSegment(name)}`;
      const descriptor = safeGetOwnPropertyDescriptor(defsRaw, name);
      if (descriptor === null || descriptor === undefined || !("value" in descriptor) || descriptor.value === undefined) fail("SCHEMA_KEYWORD_INVALID", childPath);
      const child = compileSchemaNode(descriptor.value, childPath, depth + 1, ctx, false, visited);
      defs[name] = child;
      ctx.rootDefs.set(name, child);
    }
    const ordered: Record<string, MutableSchema> = {};
    for (const name of defKeys) ordered[name] = defs[name]!;
    out.$defs = ordered;
  }

  if (Object.prototype.hasOwnProperty.call(raw, "type")) {
    const typeValue = raw.type;
    if (typeof typeValue !== "string" || !TYPE_NAMES.has(typeValue)) fail("SCHEMA_KEYWORD_INVALID", `${path}/type`);
    out.type = typeValue as JsonSchemaTypeName;
  }

  if (Object.prototype.hasOwnProperty.call(raw, "const")) {
    if (Object.prototype.hasOwnProperty.call(raw, "enum")) fail("SCHEMA_CONSTRAINT_INVALID", `${path}/const`);
    const constDescriptor = safeGetOwnPropertyDescriptor(raw, "const");
    if (constDescriptor === null || constDescriptor === undefined || !("value" in constDescriptor)) {
      fail("SCHEMA_KEYWORD_INVALID", `${path}/const`);
    }
    out.const = encodeConstEnumValue(constDescriptor.value, ctx.limits, `${path}/const`).copied;
  }

  if (Object.prototype.hasOwnProperty.call(raw, "enum")) {
    if (Object.prototype.hasOwnProperty.call(raw, "const")) fail("SCHEMA_CONSTRAINT_INVALID", `${path}/enum`);
    const enumRaw = raw.enum;
    if (!isPlainArray(enumRaw) || enumRaw.length < 1 || enumRaw.length > 128) fail("SCHEMA_KEYWORD_INVALID", `${path}/enum`);
    assertClosedDenseArray(enumRaw, `${path}/enum`, "SCHEMA_SHAPE_INVALID");
    const values: CanonicalJson[] = [];
    const seen = new Set<string>();
    for (let index = 0; index < enumRaw.length; index += 1) {
      const itemDescriptor = safeGetOwnPropertyDescriptor(enumRaw, String(index));
      if (itemDescriptor === null || itemDescriptor === undefined || !("value" in itemDescriptor)) {
        fail("SCHEMA_KEYWORD_INVALID", `${path}/enum/${index}`);
      }
      const encoded = encodeConstEnumValue(itemDescriptor.value, ctx.limits, `${path}/enum/${index}`);
      if (seen.has(encoded.text)) fail("SCHEMA_CONSTRAINT_INVALID", `${path}/enum/${index}`);
      seen.add(encoded.text);
      values.push(encoded.copied);
    }
    out.enum = values;
  }

  const combinators = (["allOf", "anyOf", "oneOf"] as const).filter((keyword) => Object.prototype.hasOwnProperty.call(raw, keyword));
  if (combinators.length > 1) fail("SCHEMA_CONSTRAINT_INVALID", `${path}/${combinators[1]}`);
  for (const keyword of combinators) {
    const list = raw[keyword];
    if (!isPlainArray(list) || list.length < 1 || list.length > 16) fail("SCHEMA_KEYWORD_INVALID", `${path}/${keyword}`);
    assertClosedDenseArray(list, `${path}/${keyword}`, "SCHEMA_SHAPE_INVALID");
    const compiled: MutableSchema[] = [];
    for (let index = 0; index < list.length; index += 1) {
      compiled.push(compileSchemaNode(list[index], `${path}/${keyword}/${index}`, depth + 1, ctx, false, visited));
    }
    out[keyword] = compiled;
  }

  const hasObjectKeywords = ["properties", "required", "additionalProperties", "minProperties", "maxProperties"].some((k) => Object.prototype.hasOwnProperty.call(raw, k));
  const hasArrayKeywords = ["prefixItems", "items", "minItems", "maxItems", "uniqueItems"].some((k) => Object.prototype.hasOwnProperty.call(raw, k));
  const hasStringKeywords = ["minLength", "maxLength"].some((k) => Object.prototype.hasOwnProperty.call(raw, k));
  const hasNumberKeywords = ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum"].some((k) => Object.prototype.hasOwnProperty.call(raw, k));

  if (hasObjectKeywords && out.type !== "object") {
    const first = (["properties", "required", "additionalProperties", "minProperties", "maxProperties"] as const).find((k) => Object.prototype.hasOwnProperty.call(raw, k))!;
    fail("SCHEMA_KEYWORD_INVALID", `${path}/${first}`);
  }
  if (hasArrayKeywords && out.type !== "array") {
    const first = (["prefixItems", "items", "minItems", "maxItems", "uniqueItems"] as const).find((k) => Object.prototype.hasOwnProperty.call(raw, k))!;
    fail("SCHEMA_KEYWORD_INVALID", `${path}/${first}`);
  }
  if (hasStringKeywords && out.type !== "string") {
    const first = Object.prototype.hasOwnProperty.call(raw, "minLength") ? "minLength" : "maxLength";
    fail("SCHEMA_KEYWORD_INVALID", `${path}/${first}`);
  }
  if (hasNumberKeywords && out.type !== "number" && out.type !== "integer") {
    const first = (["minimum", "exclusiveMinimum", "maximum", "exclusiveMaximum"] as const).find((k) => Object.prototype.hasOwnProperty.call(raw, k))!;
    fail("SCHEMA_KEYWORD_INVALID", `${path}/${first}`);
  }

  if (out.type === "object" && !Object.prototype.hasOwnProperty.call(raw, "additionalProperties")) {
    fail("SCHEMA_KEYWORD_INVALID", `${path}/additionalProperties`);
  }
  if (out.type === "array" && !Object.prototype.hasOwnProperty.call(raw, "items")) {
    fail("SCHEMA_KEYWORD_INVALID", `${path}/items`);
  }

  if (Object.prototype.hasOwnProperty.call(raw, "properties")) {
    const propertiesRaw = raw.properties;
    assertClosedPlainObject(propertiesRaw, `${path}/properties`, "SCHEMA_KEYWORD_INVALID");
    const properties: Record<string, MutableSchema> = {};
    const propertyKeys = safeOwnKeys(propertiesRaw) ?? [];
    for (const name of [...propertyKeys].sort(compareCodeUnits)) {
      if (!PROPERTY_NAME_RE.test(name) || hasUnpairedSurrogate(name)) fail("SCHEMA_KEYWORD_INVALID", `${path}/properties/${pointerSegment(name)}`);
      const childPath = `${path}/properties/${pointerSegment(name)}`;
      registerPropertyVisit(ctx, childPath);
      const descriptor = safeGetOwnPropertyDescriptor(propertiesRaw, name);
      if (descriptor === null || descriptor === undefined || !("value" in descriptor) || descriptor.value === undefined) fail("SCHEMA_KEYWORD_INVALID", childPath);
      properties[name] = compileSchemaNode(descriptor.value, childPath, depth + 1, ctx, false, visited);
    }
    const ordered: Record<string, MutableSchema> = {};
    for (const name of propertyKeys) ordered[name] = properties[name]!;
    out.properties = ordered;
  }

  if (Object.prototype.hasOwnProperty.call(raw, "required")) {
    const requiredRaw = raw.required;
    if (!isPlainArray(requiredRaw)) fail("SCHEMA_KEYWORD_INVALID", `${path}/required`);
    assertClosedDenseArray(requiredRaw, `${path}/required`, "SCHEMA_SHAPE_INVALID");
    if (!Object.prototype.hasOwnProperty.call(raw, "properties") || out.properties === undefined) {
      fail("SCHEMA_CONSTRAINT_INVALID", `${path}/required`);
    }
    const required: string[] = [];
    const seen = new Set<string>();
    for (let index = 0; index < requiredRaw.length; index += 1) {
      const name = requiredRaw[index];
      if (typeof name !== "string" || !PROPERTY_NAME_RE.test(name) || hasUnpairedSurrogate(name)) {
        fail("SCHEMA_KEYWORD_INVALID", `${path}/required/${index}`);
      }
      if (seen.has(name)) fail("SCHEMA_CONSTRAINT_INVALID", `${path}/required/${index}`);
      if (!Object.prototype.hasOwnProperty.call(out.properties, name)) fail("SCHEMA_CONSTRAINT_INVALID", `${path}/required/${index}`);
      seen.add(name);
      required.push(name);
    }
    out.required = required;
  }

  if (Object.prototype.hasOwnProperty.call(raw, "additionalProperties")) {
    const ap = raw.additionalProperties;
    if (ap === false) out.additionalProperties = false;
    else out.additionalProperties = compileSchemaNode(ap, `${path}/additionalProperties`, depth + 1, ctx, false, visited);
  }

  if (Object.prototype.hasOwnProperty.call(raw, "prefixItems")) {
    const prefixRaw = raw.prefixItems;
    if (!isPlainArray(prefixRaw) || prefixRaw.length < 1 || prefixRaw.length > 16) fail("SCHEMA_KEYWORD_INVALID", `${path}/prefixItems`);
    assertClosedDenseArray(prefixRaw, `${path}/prefixItems`, "SCHEMA_SHAPE_INVALID");
    const prefixItems: MutableSchema[] = [];
    for (let index = 0; index < prefixRaw.length; index += 1) {
      prefixItems.push(compileSchemaNode(prefixRaw[index], `${path}/prefixItems/${index}`, depth + 1, ctx, false, visited));
    }
    out.prefixItems = prefixItems;
  }

  if (Object.prototype.hasOwnProperty.call(raw, "items")) {
    const itemsRaw = raw.items;
    if (itemsRaw === false) out.items = false;
    else out.items = compileSchemaNode(itemsRaw, `${path}/items`, depth + 1, ctx, false, visited);
  }

  if (Object.prototype.hasOwnProperty.call(raw, "minProperties")) {
    out.minProperties = validateCountKeyword(raw.minProperties, `${path}/minProperties`, ctx.limits.maxObjectProperties);
  }
  if (Object.prototype.hasOwnProperty.call(raw, "maxProperties")) {
    out.maxProperties = validateCountKeyword(raw.maxProperties, `${path}/maxProperties`, ctx.limits.maxObjectProperties);
  }
  if (out.minProperties !== undefined && out.maxProperties !== undefined && out.minProperties > out.maxProperties) {
    fail("SCHEMA_CONSTRAINT_INVALID", `${path}/maxProperties`);
  }

  if (Object.prototype.hasOwnProperty.call(raw, "minItems")) {
    out.minItems = validateCountKeyword(raw.minItems, `${path}/minItems`, ctx.limits.maxArrayItems);
  }
  if (Object.prototype.hasOwnProperty.call(raw, "maxItems")) {
    out.maxItems = validateCountKeyword(raw.maxItems, `${path}/maxItems`, ctx.limits.maxArrayItems);
  }
  if (out.minItems !== undefined && out.maxItems !== undefined && out.minItems > out.maxItems) {
    fail("SCHEMA_CONSTRAINT_INVALID", `${path}/maxItems`);
  }

  if (Object.prototype.hasOwnProperty.call(raw, "uniqueItems")) {
    if (raw.uniqueItems !== true && raw.uniqueItems !== false) fail("SCHEMA_KEYWORD_INVALID", `${path}/uniqueItems`);
    out.uniqueItems = raw.uniqueItems;
  }

  if (Object.prototype.hasOwnProperty.call(raw, "minLength")) {
    out.minLength = validateCountKeyword(raw.minLength, `${path}/minLength`, ctx.limits.maxStringUtf8Bytes);
  }
  if (Object.prototype.hasOwnProperty.call(raw, "maxLength")) {
    out.maxLength = validateCountKeyword(raw.maxLength, `${path}/maxLength`, ctx.limits.maxStringUtf8Bytes);
  }
  if (out.minLength !== undefined && out.maxLength !== undefined && out.minLength > out.maxLength) {
    fail("SCHEMA_CONSTRAINT_INVALID", `${path}/maxLength`);
  }

  if (Object.prototype.hasOwnProperty.call(raw, "minimum")) {
    out.minimum = validateNumericBound(raw.minimum, `${path}/minimum`);
  }
  if (Object.prototype.hasOwnProperty.call(raw, "exclusiveMinimum")) {
    out.exclusiveMinimum = validateNumericBound(raw.exclusiveMinimum, `${path}/exclusiveMinimum`);
  }
  if (Object.prototype.hasOwnProperty.call(raw, "maximum")) {
    out.maximum = validateNumericBound(raw.maximum, `${path}/maximum`);
  }
  if (Object.prototype.hasOwnProperty.call(raw, "exclusiveMaximum")) {
    out.exclusiveMaximum = validateNumericBound(raw.exclusiveMaximum, `${path}/exclusiveMaximum`);
  }

  if (out.minimum !== undefined && out.exclusiveMinimum !== undefined) fail("SCHEMA_CONSTRAINT_INVALID", `${path}/exclusiveMinimum`);
  if (out.maximum !== undefined && out.exclusiveMaximum !== undefined) fail("SCHEMA_CONSTRAINT_INVALID", `${path}/exclusiveMaximum`);

  if (out.minimum !== undefined && out.maximum !== undefined && out.minimum > out.maximum) {
    fail("SCHEMA_CONSTRAINT_INVALID", `${path}/maximum`);
  }
  if (out.minimum !== undefined && out.exclusiveMaximum !== undefined && out.minimum >= out.exclusiveMaximum) {
    fail("SCHEMA_CONSTRAINT_INVALID", `${path}/exclusiveMaximum`);
  }
  if (out.exclusiveMinimum !== undefined && out.maximum !== undefined && out.exclusiveMinimum >= out.maximum) {
    fail("SCHEMA_CONSTRAINT_INVALID", `${path}/maximum`);
  }
  if (out.exclusiveMinimum !== undefined && out.exclusiveMaximum !== undefined && out.exclusiveMinimum >= out.exclusiveMaximum) {
    fail("SCHEMA_CONSTRAINT_INVALID", `${path}/exclusiveMaximum`);
  }

  return out;
}

function walkSchemaChildren(
  schemaNode: MutableSchema,
  visit: (child: MutableSchema, childPath: string) => void,
  path: string,
): void {
  if (schemaNode.$defs !== undefined) {
    for (const name of Object.keys(schemaNode.$defs).sort(compareCodeUnits)) {
      visit(schemaNode.$defs[name]!, `${path}/$defs/${pointerSegment(name)}`);
    }
  }
  for (const keyword of ["allOf", "anyOf", "oneOf"] as const) {
    const list = schemaNode[keyword];
    if (list !== undefined) {
      for (let index = 0; index < list.length; index += 1) visit(list[index]!, `${path}/${keyword}/${index}`);
    }
  }
  if (schemaNode.properties !== undefined) {
    for (const name of Object.keys(schemaNode.properties).sort(compareCodeUnits)) {
      visit(schemaNode.properties[name]!, `${path}/properties/${pointerSegment(name)}`);
    }
  }
  if (schemaNode.additionalProperties !== undefined && schemaNode.additionalProperties !== false) {
    visit(schemaNode.additionalProperties, `${path}/additionalProperties`);
  }
  if (schemaNode.prefixItems !== undefined) {
    for (let index = 0; index < schemaNode.prefixItems.length; index += 1) {
      visit(schemaNode.prefixItems[index]!, `${path}/prefixItems/${index}`);
    }
  }
  if (schemaNode.items !== undefined && schemaNode.items !== false) {
    visit(schemaNode.items, `${path}/items`);
  }
}

/** Collect every local-ref target name inside a definition's full subtree (not only root $ref). */
function collectSubtreeLocalRefTargets(schemaNode: MutableSchema): string[] {
  const targets: string[] = [];
  const walk = (current: MutableSchema): void => {
    if (current.$ref !== undefined) {
      const match = LOCAL_REF_RE.exec(current.$ref);
      if (match !== null) targets.push(match[1]!);
      return;
    }
    walkSchemaChildren(current, (child) => walk(child), "");
  };
  walk(schemaNode);
  return targets;
}

function validateRefs(root: MutableSchema, rootPath: string, ctx: CompileContext): number {
  type RefSite = { ref: string; path: string; ownerName: string | null };
  const sites: RefSite[] = [];

  // ownerName propagates through an entire $defs entry subtree so nested refs participate in cycle ownership.
  const collect = (schemaNode: MutableSchema, path: string, ownerName: string | null): void => {
    if (schemaNode.$ref !== undefined) sites.push({ ref: schemaNode.$ref, path, ownerName });
    if (schemaNode.$defs !== undefined) {
      for (const name of Object.keys(schemaNode.$defs).sort(compareCodeUnits)) {
        collect(schemaNode.$defs[name]!, `${path}/$defs/${pointerSegment(name)}`, name);
      }
    }
    for (const keyword of ["allOf", "anyOf", "oneOf"] as const) {
      const list = schemaNode[keyword];
      if (list !== undefined) {
        for (let index = 0; index < list.length; index += 1) {
          collect(list[index]!, `${path}/${keyword}/${index}`, ownerName);
        }
      }
    }
    if (schemaNode.properties !== undefined) {
      for (const name of Object.keys(schemaNode.properties).sort(compareCodeUnits)) {
        collect(schemaNode.properties[name]!, `${path}/properties/${pointerSegment(name)}`, ownerName);
      }
    }
    if (schemaNode.additionalProperties !== undefined && schemaNode.additionalProperties !== false) {
      collect(schemaNode.additionalProperties, `${path}/additionalProperties`, ownerName);
    }
    if (schemaNode.prefixItems !== undefined) {
      for (let index = 0; index < schemaNode.prefixItems.length; index += 1) {
        collect(schemaNode.prefixItems[index]!, `${path}/prefixItems/${index}`, ownerName);
      }
    }
    if (schemaNode.items !== undefined && schemaNode.items !== false) {
      collect(schemaNode.items, `${path}/items`, ownerName);
    }
  };

  collect(root, rootPath, null);

  for (const site of sites) {
    if (LOCAL_REF_RE.exec(site.ref) === null) fail("SCHEMA_REFERENCE_INVALID", `${site.path}/$ref`);
  }
  for (const site of sites) {
    const name = LOCAL_REF_RE.exec(site.ref)![1]!;
    if (!ctx.rootDefs.has(name)) fail("SCHEMA_REFERENCE_MISSING", `${site.path}/$ref`);
  }

  // Adjacency: every local ref inside a definition subtree is an outgoing edge from that def name.
  const adjacency = new Map<string, string[]>();
  for (const [name, schemaNode] of ctx.rootDefs) {
    adjacency.set(name, collectSubtreeLocalRefTargets(schemaNode));
  }

  const cycleNodes = new Set<string>();
  const color = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const dfs = (name: string): void => {
    color.set(name, 1);
    stack.push(name);
    for (const next of adjacency.get(name) ?? []) {
      if (!ctx.rootDefs.has(next)) continue;
      const state = color.get(next) ?? 0;
      if (state === 1) {
        const start = stack.indexOf(next);
        for (let index = start; index < stack.length; index += 1) cycleNodes.add(stack[index]!);
      } else if (state === 0) {
        dfs(next);
      }
    }
    stack.pop();
    color.set(name, 2);
  };
  for (const name of adjacency.keys()) {
    if ((color.get(name) ?? 0) === 0) dfs(name);
  }

  const canReach = (from: string, goal: string): boolean => {
    const stack = [from];
    const seen = new Set<string>();
    while (stack.length > 0) {
      const current = stack.pop()!;
      if (current === goal) return true;
      if (seen.has(current)) continue;
      seen.add(current);
      for (const next of adjacency.get(current) ?? []) {
        if (ctx.rootDefs.has(next)) stack.push(next);
      }
    }
    return false;
  };

  if (cycleNodes.size > 0) {
    // First preorder site whose owner is on a cycle AND whose target can reach that owner
    // (skips earlier non-cycle edges like A→C before A→A).
    for (const site of sites) {
      if (site.ownerName === null || !cycleNodes.has(site.ownerName)) continue;
      const target = LOCAL_REF_RE.exec(site.ref)![1]!;
      if (canReach(target, site.ownerName)) {
        fail("SCHEMA_REFERENCE_CYCLE", `${site.path}/$ref`);
      }
    }
    for (const site of sites) {
      const target = LOCAL_REF_RE.exec(site.ref)![1]!;
      if (cycleNodes.has(target)) fail("SCHEMA_REFERENCE_CYCLE", `${site.path}/$ref`);
    }
  }

  const longestFrom = (name: string, trail: Set<string>): number => {
    if (trail.has(name)) return 0;
    trail.add(name);
    let further = 0;
    for (const next of adjacency.get(name) ?? []) {
      if (!ctx.rootDefs.has(next)) continue;
      further = Math.max(further, longestFrom(next, trail));
    }
    trail.delete(name);
    return 1 + further;
  };

  let maxRefHops = 0;
  for (const site of sites) {
    const target = LOCAL_REF_RE.exec(site.ref)![1]!;
    const hops = longestFrom(target, new Set());
    if (hops > ctx.limits.maxSchemaDepth) fail("SCHEMA_LIMIT_EXCEEDED", `${site.path}/$ref`);
    maxRefHops = Math.max(maxRefHops, hops);
  }

  return maxRefHops;
}

function enforceConfiguredSchemaMetrics(ctx: CompileContext): void {
  // Depth first among configured structure metrics (first violating site in preorder).
  for (let index = 0; index < ctx.schemaDepths.length; index += 1) {
    if (ctx.schemaDepths[index]! > ctx.limits.maxSchemaDepth) {
      fail("SCHEMA_LIMIT_EXCEEDED", ctx.schemaPaths[index]!);
    }
  }
  if (ctx.schemaPaths.length > ctx.limits.maxSchemaNodes) {
    fail("SCHEMA_LIMIT_EXCEEDED", ctx.schemaPaths[ctx.limits.maxSchemaNodes]!);
  }
  if (ctx.propertyPaths.length > ctx.limits.maxSchemaProperties) {
    fail("SCHEMA_LIMIT_EXCEEDED", ctx.propertyPaths[ctx.limits.maxSchemaProperties]!);
  }
}

function freezeSchema(schemaNode: MutableSchema): JsonSchema {
  const out: Record<string, unknown> = {};
  if (schemaNode.$ref !== undefined) out.$ref = schemaNode.$ref;
  if (schemaNode.$defs !== undefined) {
    const defs: Record<string, JsonSchema> = {};
    for (const key of Object.keys(schemaNode.$defs)) defs[key] = freezeSchema(schemaNode.$defs[key]!);
    out.$defs = deepFreeze(defs);
  }
  if (schemaNode.type !== undefined) out.type = schemaNode.type;
  if (schemaNode.const !== undefined) out.const = deepFreeze(schemaNode.const as object) as CanonicalJson;
  if (schemaNode.enum !== undefined) out.enum = deepFreeze(schemaNode.enum.slice() as CanonicalJson[]);
  if (schemaNode.allOf !== undefined) out.allOf = deepFreeze(schemaNode.allOf.map(freezeSchema));
  if (schemaNode.anyOf !== undefined) out.anyOf = deepFreeze(schemaNode.anyOf.map(freezeSchema));
  if (schemaNode.oneOf !== undefined) out.oneOf = deepFreeze(schemaNode.oneOf.map(freezeSchema));
  if (schemaNode.properties !== undefined) {
    const properties: Record<string, JsonSchema> = {};
    for (const key of Object.keys(schemaNode.properties)) properties[key] = freezeSchema(schemaNode.properties[key]!);
    out.properties = deepFreeze(properties);
  }
  if (schemaNode.required !== undefined) out.required = deepFreeze(schemaNode.required.slice());
  if (schemaNode.additionalProperties !== undefined) {
    out.additionalProperties = schemaNode.additionalProperties === false
      ? false
      : freezeSchema(schemaNode.additionalProperties);
  }
  if (schemaNode.minProperties !== undefined) out.minProperties = schemaNode.minProperties;
  if (schemaNode.maxProperties !== undefined) out.maxProperties = schemaNode.maxProperties;
  if (schemaNode.prefixItems !== undefined) out.prefixItems = deepFreeze(schemaNode.prefixItems.map(freezeSchema));
  if (schemaNode.items !== undefined) out.items = schemaNode.items === false ? false : freezeSchema(schemaNode.items);
  if (schemaNode.minItems !== undefined) out.minItems = schemaNode.minItems;
  if (schemaNode.maxItems !== undefined) out.maxItems = schemaNode.maxItems;
  if (schemaNode.uniqueItems !== undefined) out.uniqueItems = schemaNode.uniqueItems;
  if (schemaNode.minLength !== undefined) out.minLength = schemaNode.minLength;
  if (schemaNode.maxLength !== undefined) out.maxLength = schemaNode.maxLength;
  if (schemaNode.minimum !== undefined) out.minimum = schemaNode.minimum;
  if (schemaNode.maximum !== undefined) out.maximum = schemaNode.maximum;
  if (schemaNode.exclusiveMinimum !== undefined) out.exclusiveMinimum = schemaNode.exclusiveMinimum;
  if (schemaNode.exclusiveMaximum !== undefined) out.exclusiveMaximum = schemaNode.exclusiveMaximum;
  return deepFreeze(out) as JsonSchema;
}

function compileSchemaPipeline(
  schemaRaw: unknown,
  limits: ContractLimitsV1,
  schemaPath: string,
): CompiledJsonSchemaV1 {
  const ctx: CompileContext = {
    limits,
    schemaPaths: [],
    schemaDepths: [],
    propertyPaths: [],
    maxDepth: 0,
    rootDefs: new Map(),
  };

  const compiled = compileSchemaNode(schemaRaw, schemaPath, 1, ctx, true, new WeakSet());
  const maxRefHops = validateRefs(compiled, schemaPath, ctx);
  const schema = freezeSchema(compiled);
  enforceConfiguredSchemaMetrics(ctx);
  const encodedSchema = encodeTrustedGraph(
    schema,
    schemaEncodingLimits(limits.maxSchemaBytes),
    schemaPath,
    "schema",
  );
  const schemaCanonicalJson = encodedSchema.text;
  const canonicalBytes = encodedSchema.bytes.byteLength;

  const metrics: ContractSchemaMetrics = deepFreeze({
    canonicalBytes,
    maxDepth: ctx.maxDepth,
    nodeCount: ctx.schemaPaths.length,
    propertyDeclarationCount: ctx.propertyPaths.length,
    maxRefHops,
  });

  const schemaFingerprint = digestParts([
    textEncoder.encode("prologue-json-schema-2020-12-v1\0"),
    frame(textEncoder.encode(DIALECT)),
    frame(encodedSchema.bytes),
  ]);

  return deepFreeze({
    schemaDialect: DIALECT,
    schema,
    schemaCanonicalJson,
    schemaFingerprint,
    metrics,
  });
}

function parseLimits(raw: unknown, path: string): ContractLimitsV1 {
  try {
    assertClosedPlainObject(raw, path, "CONTRACT_LIMIT_INVALID");
  } catch (error) {
    if (error instanceof CompileFailure) throw error;
    fail("CONTRACT_LIMIT_INVALID", path);
  }

  const keys = safeOwnKeys(raw) ?? [];
  const expected = new Set<string>(LIMIT_FIELDS);
  for (const field of LIMIT_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(raw, field)) fail("CONTRACT_LIMIT_INVALID", `${path}/${field}`);
  }
  for (const key of keys) {
    if (!expected.has(key)) fail("CONTRACT_LIMIT_INVALID", `${path}/${pointerSegment(key)}`);
  }

  const limits = {} as Record<(typeof LIMIT_FIELDS)[number], number>;
  for (const field of LIMIT_FIELDS) {
    const value = raw[field];
    const [min, max] = LIMIT_RANGES[field];
    if (!isPositiveSafeInteger(value) || value < min || value > max) fail("CONTRACT_LIMIT_INVALID", `${path}/${field}`);
    limits[field] = value;
  }
  return limits as unknown as ContractLimitsV1;
}

function parseSemanticValidator(raw: unknown, path: string): ContractSemanticValidatorDescriptor {
  try {
    assertClosedPlainObject(raw, path, "CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID");
  } catch (error) {
    if (error instanceof CompileFailure) throw error;
    fail("CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID", path);
  }

  const keys = safeOwnKeys(raw) ?? [];
  const requiredFields = ["kind", "key", "version", "fingerprint"] as const;
  if ([...keys].sort().join(",") !== [...requiredFields].sort().join(",")) {
    const extra = keys.find((key) => !(requiredFields as readonly string[]).includes(key));
    if (extra !== undefined) fail("CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID", `${path}/${pointerSegment(extra)}`);
    for (const field of requiredFields) {
      if (!Object.prototype.hasOwnProperty.call(raw, field)) fail("CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID", `${path}/${field}`);
    }
  }

  const kind = raw.kind;
  if (kind !== "product_function_v1" && kind !== "output_only_v1") fail("CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID", `${path}/kind`);
  const key = raw.key;
  if (typeof key !== "string" || hasUnpairedSurrogate(key) || utf8Bytes(key) < 1 || utf8Bytes(key) > 128 || !DESCRIPTOR_TOKEN_RE.test(key)) {
    fail("CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID", `${path}/key`);
  }
  const version = raw.version;
  if (typeof version !== "string" || hasUnpairedSurrogate(version) || utf8Bytes(version) < 1 || utf8Bytes(version) > 64 || !DESCRIPTOR_TOKEN_RE.test(version)) {
    fail("CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID", `${path}/version`);
  }
  const fingerprint = raw.fingerprint;
  if (typeof fingerprint !== "string" || !FINGERPRINT_RE.test(fingerprint)) {
    fail("CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID", `${path}/fingerprint`);
  }

  return deepFreeze({
    kind,
    key,
    version,
    fingerprint: fingerprint as `sha256:${string}`,
  });
}

/**
 * Closed own-data preflight shared by both compiler surfaces.
 * Any throwing Proxy/revoked introspection maps to CompileFailure — never raw Error.
 */
function preflightClosedRootObject(
  input: unknown,
  allowedKeys: ReadonlySet<string>,
  requiredKeys: readonly string[],
): Record<string, unknown> {
  try {
    assertClosedPlainObject(input, "", "CONTRACT_SHAPE_INVALID");
    const keys = safeOwnKeys(input) ?? [];
    for (const key of keys) {
      if (!allowedKeys.has(key)) fail("CONTRACT_SHAPE_INVALID", `/${pointerSegment(key)}`);
    }
    for (const required of requiredKeys) {
      if (!Object.prototype.hasOwnProperty.call(input, required)) fail("CONTRACT_SHAPE_INVALID", `/${required}`);
    }
    return input;
  } catch (error) {
    if (error instanceof CompileFailure) throw error;
    fail("CONTRACT_SHAPE_INVALID", "");
  }
}

function parseDefinition(input: unknown): {
  definition: ContractDefinition;
  compiledSchema: CompiledJsonSchemaV1;
  limitsFingerprint: `sha256:${string}`;
  definitionCanonicalJson: string;
  definitionFingerprint: `sha256:${string}`;
} {
  const root = preflightClosedRootObject(
    input,
    new Set(["contractId", "direction", "schemaDialect", "schema", "semanticValidator", "limits"]),
    ["contractId", "direction", "schemaDialect", "schema", "limits"],
  );

  const contractId = root.contractId;
  if (typeof contractId !== "string" || hasUnpairedSurrogate(contractId) || utf8Bytes(contractId) < 1 || utf8Bytes(contractId) > 128 || !CONTRACT_ID_RE.test(contractId)) {
    fail("CONTRACT_ID_INVALID", "/contractId");
  }

  const direction = root.direction;
  if (direction !== "input" && direction !== "output") fail("CONTRACT_DIRECTION_INVALID", "/direction");

  const schemaDialect = root.schemaDialect;
  if (schemaDialect !== DIALECT) fail("CONTRACT_DIALECT_UNSUPPORTED", "/schemaDialect");

  let semanticValidator: ContractSemanticValidatorDescriptor | undefined;
  if (Object.prototype.hasOwnProperty.call(root, "semanticValidator")) {
    semanticValidator = parseSemanticValidator(root.semanticValidator, "/semanticValidator");
  }

  const limits = parseLimits(root.limits, "/limits");
  const compiledSchema = compileSchemaPipeline(root.schema, limits, "/schema");

  const encodedLimits = encodeTrustedGraph(limits, definitionEncodingLimits(), "/limits", "trusted");
  const limitsFingerprint = digestParts([
    textEncoder.encode("prologue-contract-limits-v1\0"),
    frame(encodedLimits.bytes),
  ]);

  const encodedDefinition = encodeTrustedGraph({
    contractId,
    direction,
    limits,
    schema: compiledSchema.schema,
    schemaDialect,
    semanticValidator: semanticValidator ?? null,
  }, definitionEncodingLimits(), "", "trusted");
  const definitionCanonicalJson = encodedDefinition.text;

  const definitionFingerprint = digestParts([
    textEncoder.encode("prologue-contract-definition-v1\0"),
    frame(encodedDefinition.bytes),
  ]);

  const definition = deepFreeze(
    semanticValidator === undefined
      ? { contractId, direction, schemaDialect, schema: compiledSchema.schema, limits }
      : { contractId, direction, schemaDialect, schema: compiledSchema.schema, semanticValidator, limits },
  ) as ContractDefinition;

  return {
    definition,
    compiledSchema,
    limitsFingerprint,
    definitionCanonicalJson,
    definitionFingerprint,
  };
}

function mapCompileError(error: unknown): never {
  if (error instanceof CompileFailure) throw createContractSchemaError(error.code, error.path);
  // Hostile introspection that escaped a local boundary still must not leak trap text.
  throw createContractSchemaError("CONTRACT_SHAPE_INVALID", "");
}

export function compileJsonSchemaV1(input: Readonly<{
  schemaDialect: "prologue-json-schema-2020-12@1";
  schema: JsonSchema;
  limits: Readonly<ContractLimitsV1>;
}>): CompiledJsonSchemaV1 {
  try {
    const root = preflightClosedRootObject(
      input,
      new Set(["schemaDialect", "schema", "limits"]),
      ["schemaDialect", "schema", "limits"],
    );
    if (root.schemaDialect !== DIALECT) fail("CONTRACT_DIALECT_UNSUPPORTED", "/schemaDialect");
    const limits = parseLimits(root.limits, "/limits");
    return compileSchemaPipeline(root.schema, limits, "/schema");
  } catch (error) {
    mapCompileError(error);
  }
}

export function compileContractDefinitionV1(input: unknown): CompiledContractDefinitionV1 {
  try {
    const parsed = parseDefinition(input);
    return deepFreeze({
      definition: parsed.definition,
      compiledSchema: parsed.compiledSchema,
      limitsFingerprint: parsed.limitsFingerprint,
      definitionCanonicalJson: parsed.definitionCanonicalJson,
      definitionFingerprint: parsed.definitionFingerprint,
    });
  } catch (error) {
    mapCompileError(error);
  }
}

/**
 * Detached four-key compiler for BindingV1 `outputSemanticValidator`.
 * It reuses the definition parser and does not change definition fingerprints.
 */
export function compileContractSemanticValidatorDescriptorV1(
  input: unknown,
): ContractSemanticValidatorDescriptor {
  try {
    return parseSemanticValidator(input, "");
  } catch (error) {
    mapCompileError(error);
  }
}
