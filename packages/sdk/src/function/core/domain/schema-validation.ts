import {
  compileContractDefinitionV1,
  type CanonicalJson,
  type CompiledContractDefinitionV1,
} from "./contract.js";
import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import { sha256Digest } from "../../../kernel/sha256.js";

export type JsonValueValidationIssueCodeV1 =
  | "VALUE_SOURCE_INVALID"
  | "VALUE_BYTES_EXCEEDED"
  | "VALUE_UTF8_INVALID"
  | "VALUE_JSON_INVALID"
  | "VALUE_DUPLICATE_KEY"
  | "VALUE_SHAPE_INVALID"
  | "VALUE_NUMBER_UNSAFE"
  | "VALUE_DEPTH_EXCEEDED"
  | "VALUE_NODES_EXCEEDED"
  | "VALUE_OBJECT_PROPERTIES_EXCEEDED"
  | "VALUE_ARRAY_ITEMS_EXCEEDED"
  | "VALUE_STRING_BYTES_EXCEEDED"
  | "VALUE_TYPE_MISMATCH"
  | "VALUE_CONST_MISMATCH"
  | "VALUE_ENUM_MISMATCH"
  | "VALUE_ANY_OF_MISMATCH"
  | "VALUE_ONE_OF_MISMATCH"
  | "VALUE_REQUIRED_MISSING"
  | "VALUE_ADDITIONAL_PROPERTY"
  | "VALUE_ADDITIONAL_ITEM"
  | "VALUE_PROPERTY_COUNT_OUT_OF_RANGE"
  | "VALUE_ITEM_COUNT_OUT_OF_RANGE"
  | "VALUE_ITEMS_NOT_UNIQUE"
  | "VALUE_STRING_LENGTH_OUT_OF_RANGE"
  | "VALUE_NUMBER_OUT_OF_RANGE";

export interface JsonValueValidationIssueV1 {
  readonly code: JsonValueValidationIssueCodeV1;
  readonly path: string;
  readonly severity: "error";
}

export type JsonValueValidationReceiptV1 =
  | Readonly<{
      schemaVersion: 1;
      outcome: "valid";
      completedStage: "schema";
      definitionFingerprint: `sha256:${string}`;
      schemaFingerprint: `sha256:${string}`;
      limitsFingerprint: `sha256:${string}`;
      canonicalJsonUtf8Bytes: number;
      valueFingerprint: `sha256:${string}`;
      issues: readonly [];
      issuesTruncated: false;
      issuesDigest: `sha256:${string}`;
      receiptDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      outcome: "invalid";
      completedStage: "syntax" | "schema";
      definitionFingerprint: `sha256:${string}`;
      schemaFingerprint: `sha256:${string}`;
      limitsFingerprint: `sha256:${string}`;
      issues: readonly [JsonValueValidationIssueV1, ...JsonValueValidationIssueV1[]];
      issuesTruncated: boolean;
      issuesDigest: `sha256:${string}`;
      receiptDigest: `sha256:${string}`;
    }>;

export type JsonValueValidationResultV1 =
  | Readonly<{
      status: "valid";
      value: CanonicalJson;
      receipt: Extract<JsonValueValidationReceiptV1, { outcome: "valid" }>;
    }>
  | Readonly<{
      status: "invalid";
      receipt: Extract<JsonValueValidationReceiptV1, { outcome: "invalid" }>;
    }>;

export type JsonValueValidationContextIssueCodeV1 =
  | "VALUE_VALIDATION_CALL_INVALID"
  | "VALUE_VALIDATION_CONTEXT_INVALID"
  | "VALUE_VALIDATION_CONTEXT_MISMATCH";

export interface JsonValueValidationContextErrorV1 extends Error {
  readonly code: "CONTRACT_MISMATCH";
  readonly retry: "never";
  readonly recovery: "contract_review";
  readonly issueRefs: readonly [Readonly<{
    code: JsonValueValidationContextIssueCodeV1;
    path: string;
  }>];
}

type ContractSchema = CompiledContractDefinitionV1["compiledSchema"]["schema"];
type ContractLimits = CompiledContractDefinitionV1["definition"]["limits"];
type Fingerprint = `sha256:${string}`;
type ValidationStage = "syntax" | "schema";

const encoder = new TextEncoder();

class DataFailure extends Error {
  readonly code: JsonValueValidationIssueCodeV1;
  readonly path: string;

  constructor(code: JsonValueValidationIssueCodeV1, path: string) {
    super(code);
    this.code = code;
    this.path = boundedPath(path);
  }
}

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function pointerSegment(value: string): string {
  return value.replace(/~/g, "~0").replace(/\//g, "~1");
}

function boundedPath(path: string): string {
  return encoder.encode(path).byteLength <= 256 ? path : "";
}

function childPath(path: string, segment: string): string {
  return boundedPath(`${path}/${pointerSegment(segment)}`);
}

function fail(code: JsonValueValidationIssueCodeV1, path: string): never {
  throw new DataFailure(code, path);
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

function u32(value: number): Uint8Array {
  const output = new Uint8Array(4);
  new DataView(output.buffer, output.byteOffset, output.byteLength).setUint32(0, value, false);
  return output;
}

function frame(value: Uint8Array): Uint8Array {
  return concatenate([u32(value.byteLength), value]);
}

function text(value: string): Uint8Array {
  return encoder.encode(value);
}

function digest(parts: readonly Uint8Array[]): Fingerprint {
  return sha256Digest(concatenate(parts));
}

function deepFreeze<T>(value: T, visited = new WeakSet<object>()): T {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return value;
  const objectValue = value as object;
  if (visited.has(objectValue)) return value;
  visited.add(objectValue);
  for (const key of Reflect.ownKeys(objectValue)) {
    const descriptor = Object.getOwnPropertyDescriptor(objectValue, key);
    if (descriptor !== undefined && "value" in descriptor) deepFreeze(descriptor.value, visited);
  }
  return Object.freeze(value);
}

function contextError(
  code: JsonValueValidationContextIssueCodeV1,
  path: string,
): JsonValueValidationContextErrorV1 {
  const issue = Object.freeze({ code, path: boundedPath(path) });
  const issueRefs = Object.freeze([issue]) as JsonValueValidationContextErrorV1["issueRefs"];
  const error = new Error("CONTRACT_MISMATCH") as JsonValueValidationContextErrorV1;
  Object.defineProperty(error, "name", { value: "Error", enumerable: false, writable: true, configurable: true });
  Object.defineProperty(error, "message", { value: "CONTRACT_MISMATCH", enumerable: false, writable: true, configurable: true });
  Object.defineProperty(error, "stack", { value: undefined, enumerable: false, writable: true, configurable: true });
  Object.defineProperty(error, "code", { value: "CONTRACT_MISMATCH", enumerable: true });
  Object.defineProperty(error, "retry", { value: "never", enumerable: true });
  Object.defineProperty(error, "recovery", { value: "contract_review", enumerable: true });
  Object.defineProperty(error, "issueRefs", { value: issueRefs, enumerable: true });
  return Object.freeze(error);
}

type ClosedRecord = Readonly<Record<string, unknown>>;

function inspectClosedRecord(value: unknown, expectedKeys: readonly string[]): ClosedRecord | null {
  try {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
    if (Object.getPrototypeOf(value) !== Object.prototype) return null;
    const ownKeys = Reflect.ownKeys(value);
    if (ownKeys.some((key) => typeof key !== "string")) return null;
    const stringKeys = ownKeys as string[];
    if (stringKeys.length !== expectedKeys.length) return null;
    if ([...stringKeys].sort(compareCodeUnits).join("\0") !== [...expectedKeys].sort(compareCodeUnits).join("\0")) {
      return null;
    }
    for (const key of stringKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (
        descriptor === undefined
        || descriptor.enumerable !== true
        || !("value" in descriptor)
        || typeof descriptor.get === "function"
        || typeof descriptor.set === "function"
      ) {
        return null;
      }
    }
    return value as ClosedRecord;
  } catch {
    return null;
  }
}

function ownDataValue(record: ClosedRecord, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(record, key);
  return descriptor !== undefined && "value" in descriptor ? descriptor.value : undefined;
}

function readCall(
  input: unknown,
  bodyKey: "source" | "value",
): Readonly<{ body: unknown; contract: unknown }> {
  try {
    if (input === null || typeof input !== "object" || Array.isArray(input)) {
      throw contextError("VALUE_VALIDATION_CALL_INVALID", "");
    }
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      throw contextError("VALUE_VALIDATION_CALL_INVALID", "");
    }
    const keys = Reflect.ownKeys(input);
    if (keys.some((key) => typeof key !== "string")) {
      throw contextError("VALUE_VALIDATION_CALL_INVALID", "");
    }
    const stringKeys = keys as string[];
    for (const required of [bodyKey, "contract"] as const) {
      if (!stringKeys.includes(required)) {
        throw contextError("VALUE_VALIDATION_CALL_INVALID", `/${required}`);
      }
    }
    const extras = stringKeys.filter((key) => key !== bodyKey && key !== "contract").sort(compareCodeUnits);
    if (extras.length > 0) {
      throw contextError("VALUE_VALIDATION_CALL_INVALID", `/${pointerSegment(extras[0]!)}`);
    }
    for (const key of stringKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined
        || descriptor.enumerable !== true
        || !("value" in descriptor)
        || typeof descriptor.get === "function"
        || typeof descriptor.set === "function"
      ) {
        throw contextError("VALUE_VALIDATION_CALL_INVALID", "");
      }
    }
    const record = input as ClosedRecord;
    const contract = ownDataValue(record, "contract");
    if (contract === undefined) {
      throw contextError("VALUE_VALIDATION_CALL_INVALID", "/contract");
    }
    return { body: ownDataValue(record, bodyKey), contract };
  } catch (error) {
    if (isContextError(error)) throw error;
    throw contextError("VALUE_VALIDATION_CALL_INVALID", "");
  }
}

function isContextError(value: unknown): value is JsonValueValidationContextErrorV1 {
  try {
    return value instanceof Error
      && (value as Partial<JsonValueValidationContextErrorV1>).code === "CONTRACT_MISMATCH";
  } catch {
    return false;
  }
}

function expectCompiledShape(value: unknown): ClosedRecord {
  const outer = inspectClosedRecord(value, [
    "definition",
    "compiledSchema",
    "limitsFingerprint",
    "definitionCanonicalJson",
    "definitionFingerprint",
  ]);
  if (outer === null) throw contextError("VALUE_VALIDATION_CONTEXT_INVALID", "/contract");
  const compiledSchema = inspectClosedRecord(ownDataValue(outer, "compiledSchema"), [
    "schemaDialect",
    "schema",
    "schemaCanonicalJson",
    "schemaFingerprint",
    "metrics",
  ]);
  if (compiledSchema === null) {
    throw contextError("VALUE_VALIDATION_CONTEXT_INVALID", "/contract/compiledSchema");
  }
  if (inspectClosedRecord(ownDataValue(compiledSchema, "metrics"), [
    "canonicalBytes",
    "maxDepth",
    "nodeCount",
    "propertyDeclarationCount",
    "maxRefHops",
  ]) === null) {
    throw contextError("VALUE_VALIDATION_CONTEXT_INVALID", "/contract/compiledSchema/metrics");
  }
  return outer;
}

function mismatch(path: string): never {
  throw contextError("VALUE_VALIDATION_CONTEXT_MISMATCH", path);
}

function trustedContract(value: unknown): CompiledContractDefinitionV1 {
  const supplied = expectCompiledShape(value);
  const definition = ownDataValue(supplied, "definition");
  let fresh: CompiledContractDefinitionV1;
  try {
    fresh = compileContractDefinitionV1(definition);
  } catch {
    throw contextError("VALUE_VALIDATION_CONTEXT_INVALID", "/contract/definition");
  }

  const suppliedSchema = ownDataValue(supplied, "compiledSchema") as ClosedRecord;
  const suppliedSchemaValue = ownDataValue(suppliedSchema, "schema");
  let schemaFresh: CompiledContractDefinitionV1;
  try {
    const base = fresh.definition;
    const schemaDefinition = base.semanticValidator === undefined
      ? {
          contractId: base.contractId,
          direction: base.direction,
          schemaDialect: base.schemaDialect,
          schema: suppliedSchemaValue,
          limits: base.limits,
        }
      : {
          contractId: base.contractId,
          direction: base.direction,
          schemaDialect: base.schemaDialect,
          schema: suppliedSchemaValue,
          semanticValidator: base.semanticValidator,
          limits: base.limits,
        };
    schemaFresh = compileContractDefinitionV1(schemaDefinition);
  } catch {
    throw contextError("VALUE_VALIDATION_CONTEXT_INVALID", "/contract/compiledSchema/schema");
  }

  if (ownDataValue(supplied, "definitionCanonicalJson") !== fresh.definitionCanonicalJson) {
    mismatch("/contract/definitionCanonicalJson");
  }
  if (ownDataValue(supplied, "definitionFingerprint") !== fresh.definitionFingerprint) {
    mismatch("/contract/definitionFingerprint");
  }
  if (ownDataValue(suppliedSchema, "schemaDialect") !== fresh.compiledSchema.schemaDialect) {
    mismatch("/contract/compiledSchema/schemaDialect");
  }
  if (
    ownDataValue(suppliedSchema, "schemaCanonicalJson") !== fresh.compiledSchema.schemaCanonicalJson
    || schemaFresh.compiledSchema.schemaCanonicalJson !== fresh.compiledSchema.schemaCanonicalJson
  ) {
    mismatch("/contract/compiledSchema/schemaCanonicalJson");
  }
  if (
    ownDataValue(suppliedSchema, "schemaFingerprint") !== fresh.compiledSchema.schemaFingerprint
    || schemaFresh.compiledSchema.schemaFingerprint !== fresh.compiledSchema.schemaFingerprint
  ) {
    mismatch("/contract/compiledSchema/schemaFingerprint");
  }

  const suppliedMetrics = ownDataValue(suppliedSchema, "metrics") as ClosedRecord;
  const metricNames = [
    "canonicalBytes",
    "maxDepth",
    "nodeCount",
    "propertyDeclarationCount",
    "maxRefHops",
  ] as const;
  for (const name of metricNames) {
    if (ownDataValue(suppliedMetrics, name) !== fresh.compiledSchema.metrics[name]) {
      mismatch(`/contract/compiledSchema/metrics/${name}`);
    }
  }
  if (ownDataValue(supplied, "limitsFingerprint") !== fresh.limitsFingerprint) {
    mismatch("/contract/limitsFingerprint");
  }
  return fresh;
}

function canonicalNumber(value: unknown): value is number {
  return typeof value === "number"
    && Number.isFinite(value)
    && !Object.is(value, -0)
    && Math.abs(value) <= Number.MAX_SAFE_INTEGER;
}

type ValueCounters = { nodes: number };

class StrictValueParser {
  private index = 0;
  private readonly source: string;
  private readonly limits: ContractLimits;
  private readonly counters: ValueCounters = { nodes: 0 };

  constructor(source: string, limits: ContractLimits) {
    this.source = source;
    this.limits = limits;
  }

  parse(): CanonicalJson {
    this.skipWhitespace();
    if (this.index >= this.source.length) fail("VALUE_JSON_INVALID", "");
    const value = this.parseValue("", 1);
    this.skipWhitespace();
    if (this.index !== this.source.length) fail("VALUE_JSON_INVALID", "");
    return value;
  }

  private skipWhitespace(): void {
    while (this.index < this.source.length) {
      const code = this.source.charCodeAt(this.index);
      if (code !== 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) return;
      this.index += 1;
    }
  }

  private enter(path: string, depth: number): void {
    if (depth > this.limits.maxDepth) fail("VALUE_DEPTH_EXCEEDED", path);
    if (this.counters.nodes >= this.limits.maxNodes) fail("VALUE_NODES_EXCEEDED", path);
    this.counters.nodes += 1;
  }

  private parseValue(path: string, depth: number): CanonicalJson {
    this.enter(path, depth);
    const current = this.source[this.index];
    if (current === '"') return this.parseString(path);
    if (current === "{") return this.parseObject(path, depth);
    if (current === "[") return this.parseArray(path, depth);
    if (current === "t" && this.takeLiteral("true")) return true;
    if (current === "f" && this.takeLiteral("false")) return false;
    if (current === "n" && this.takeLiteral("null")) return null;
    if (current === "-" || isDigit(current)) return this.parseNumber(path);
    fail("VALUE_JSON_INVALID", "");
  }

  private takeLiteral(literal: string): boolean {
    if (this.source.slice(this.index, this.index + literal.length) !== literal) return false;
    this.index += literal.length;
    return true;
  }

  private parseString(path: string): string {
    this.index += 1;
    let output = "";
    let byteCount = 0;
    const append = (value: string): void => {
      const next = encoder.encode(value).byteLength;
      if (byteCount + next > this.limits.maxStringUtf8Bytes) {
        fail("VALUE_STRING_BYTES_EXCEEDED", path);
      }
      byteCount += next;
      output += value;
    };
    while (this.index < this.source.length) {
      const code = this.source.charCodeAt(this.index);
      if (code === 0x22) {
        this.index += 1;
        return output;
      }
      if (code < 0x20) fail("VALUE_JSON_INVALID", "");
      if (code === 0x5c) {
        this.index += 1;
        const escaped = this.source[this.index];
        if (escaped === undefined) fail("VALUE_JSON_INVALID", "");
        this.index += 1;
        if (escaped === '"' || escaped === "\\" || escaped === "/") append(escaped);
        else if (escaped === "b") append("\b");
        else if (escaped === "f") append("\f");
        else if (escaped === "n") append("\n");
        else if (escaped === "r") append("\r");
        else if (escaped === "t") append("\t");
        else if (escaped === "u") {
          const first = this.readHexQuad(path);
          if (first >= 0xd800 && first <= 0xdbff) {
            if (this.source[this.index] !== "\\" || this.source[this.index + 1] !== "u") {
              fail("VALUE_JSON_INVALID", "");
            }
            this.index += 2;
            const second = this.readHexQuad(path);
            if (second < 0xdc00 || second > 0xdfff) fail("VALUE_JSON_INVALID", "");
            append(String.fromCodePoint(0x10000 + ((first - 0xd800) * 0x400) + second - 0xdc00));
          } else if (first >= 0xdc00 && first <= 0xdfff) {
            fail("VALUE_JSON_INVALID", "");
          } else {
            append(String.fromCharCode(first));
          }
        } else {
          fail("VALUE_JSON_INVALID", "");
        }
        continue;
      }
      if (code >= 0xd800 && code <= 0xdbff) {
        const second = this.source.charCodeAt(this.index + 1);
        if (second < 0xdc00 || second > 0xdfff) fail("VALUE_JSON_INVALID", "");
        append(this.source.slice(this.index, this.index + 2));
        this.index += 2;
        continue;
      }
      if (code >= 0xdc00 && code <= 0xdfff) fail("VALUE_JSON_INVALID", "");
      append(this.source[this.index]!);
      this.index += 1;
    }
    fail("VALUE_JSON_INVALID", "");
  }

  private readHexQuad(path: string): number {
    if (this.index + 4 > this.source.length) fail("VALUE_JSON_INVALID", "");
    let value = 0;
    for (let offset = 0; offset < 4; offset += 1) {
      const digit = hexDigit(this.source.charCodeAt(this.index + offset));
      if (digit < 0) fail("VALUE_JSON_INVALID", "");
      value = (value * 16) + digit;
    }
    this.index += 4;
    return value;
  }

  private parseObject(path: string, depth: number): CanonicalJson {
    this.index += 1;
    this.skipWhitespace();
    const output: Record<string, CanonicalJson> = {};
    const seen = new Set<string>();
    let count = 0;
    if (this.source[this.index] === "}") {
      this.index += 1;
      return output;
    }
    while (this.index < this.source.length) {
      if (this.source[this.index] !== '"') fail("VALUE_JSON_INVALID", "");
      const key = this.parseString(path);
      const keyPath = childPath(path, key);
      if (seen.has(key)) fail("VALUE_DUPLICATE_KEY", keyPath);
      if (count >= this.limits.maxObjectProperties) {
        fail("VALUE_OBJECT_PROPERTIES_EXCEEDED", keyPath);
      }
      seen.add(key);
      count += 1;
      this.skipWhitespace();
      if (this.source[this.index] !== ":") fail("VALUE_JSON_INVALID", "");
      this.index += 1;
      this.skipWhitespace();
      const value = this.parseValue(keyPath, depth + 1);
      Object.defineProperty(output, key, {
        value,
        enumerable: true,
        configurable: true,
        writable: true,
      });
      this.skipWhitespace();
      if (this.source[this.index] === "}") {
        this.index += 1;
        return output;
      }
      if (this.source[this.index] !== ",") fail("VALUE_JSON_INVALID", "");
      this.index += 1;
      this.skipWhitespace();
      if (this.source[this.index] === "}") fail("VALUE_JSON_INVALID", "");
    }
    fail("VALUE_JSON_INVALID", "");
  }

  private parseArray(path: string, depth: number): CanonicalJson {
    this.index += 1;
    this.skipWhitespace();
    const output: CanonicalJson[] = [];
    if (this.source[this.index] === "]") {
      this.index += 1;
      return output;
    }
    while (this.index < this.source.length) {
      const itemPath = childPath(path, String(output.length));
      if (output.length >= this.limits.maxArrayItems) fail("VALUE_ARRAY_ITEMS_EXCEEDED", itemPath);
      output.push(this.parseValue(itemPath, depth + 1));
      this.skipWhitespace();
      if (this.source[this.index] === "]") {
        this.index += 1;
        return output;
      }
      if (this.source[this.index] !== ",") fail("VALUE_JSON_INVALID", "");
      this.index += 1;
      this.skipWhitespace();
      if (this.source[this.index] === "]") fail("VALUE_JSON_INVALID", "");
    }
    fail("VALUE_JSON_INVALID", "");
  }

  private parseNumber(path: string): number {
    const start = this.index;
    if (this.source[this.index] === "-") this.index += 1;
    if (this.source[this.index] === "0") {
      this.index += 1;
      if (isDigit(this.source[this.index])) fail("VALUE_JSON_INVALID", "");
    } else {
      if (!isDigitOneToNine(this.source[this.index])) fail("VALUE_JSON_INVALID", "");
      while (isDigit(this.source[this.index])) this.index += 1;
    }
    if (this.source[this.index] === ".") {
      this.index += 1;
      if (!isDigit(this.source[this.index])) fail("VALUE_JSON_INVALID", "");
      while (isDigit(this.source[this.index])) this.index += 1;
    }
    const exponent = this.source[this.index];
    if (exponent === "e" || exponent === "E") {
      this.index += 1;
      if (this.source[this.index] === "+" || this.source[this.index] === "-") this.index += 1;
      if (!isDigit(this.source[this.index])) fail("VALUE_JSON_INVALID", "");
      while (isDigit(this.source[this.index])) this.index += 1;
    }
    const value = Number(this.source.slice(start, this.index));
    if (!canonicalNumber(value)) fail("VALUE_NUMBER_UNSAFE", path);
    return value;
  }
}

function isDigit(value: string | undefined): boolean {
  return value !== undefined && value >= "0" && value <= "9";
}

function isDigitOneToNine(value: string | undefined): boolean {
  return value !== undefined && value >= "1" && value <= "9";
}

function hexDigit(code: number): number {
  if (code >= 0x30 && code <= 0x39) return code - 0x30;
  if (code >= 0x41 && code <= 0x46) return code - 0x41 + 10;
  if (code >= 0x61 && code <= 0x66) return code - 0x61 + 10;
  return -1;
}

function copySource(source: unknown, limits: ContractLimits): Uint8Array {
  try {
    if (!(source instanceof Uint8Array)) fail("VALUE_SOURCE_INVALID", "");
    if (Object.getPrototypeOf(source) !== Uint8Array.prototype) fail("VALUE_SOURCE_INVALID", "");
    if (!ArrayBuffer.isView(source)) fail("VALUE_SOURCE_INVALID", "");
    const buffer = source.buffer;
    if (!(buffer instanceof ArrayBuffer) || Object.getPrototypeOf(buffer) !== ArrayBuffer.prototype) {
      fail("VALUE_SOURCE_INVALID", "");
    }
    const length = source.byteLength;
    if (length > limits.maxValueBytes) fail("VALUE_BYTES_EXCEEDED", "");
    const output = new Uint8Array(length);
    output.set(source);
    return output;
  } catch (error) {
    if (error instanceof DataFailure) throw error;
    fail("VALUE_SOURCE_INVALID", "");
  }
}

function parseBytes(source: unknown, limits: ContractLimits): CanonicalJson {
  const bytes = copySource(source, limits);
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    fail("VALUE_UTF8_INVALID", "");
  }
  let decoded: string;
  try {
    decoded = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    fail("VALUE_UTF8_INVALID", "");
  }
  return new StrictValueParser(decoded, limits).parse();
}

function stripValuePath(kernelPath: string): string {
  if (kernelPath === "/value") return "";
  if (kernelPath.startsWith("/value/")) return kernelPath.slice("/value".length);
  return "";
}

function encodeValidatedValue(
  value: unknown,
  limits: ContractLimits,
): Readonly<{ value: CanonicalJson; canonicalBytes: number }> {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value,
    limits: {
      maxDepth: limits.maxDepth,
      maxNodes: limits.maxNodes,
      maxObjectProperties: limits.maxObjectProperties,
      maxArrayItems: limits.maxArrayItems,
      maxStringUtf8Bytes: limits.maxStringUtf8Bytes,
      maxCanonicalBytes: limits.maxValueBytes,
    },
  });
  if (encoded.status === "valid") {
    return { value: encoded.value, canonicalBytes: encoded.canonicalJsonUtf8Bytes };
  }
  const path = stripValuePath(encoded.issue.path);
  switch (encoded.issue.code) {
    case "CANONICAL_JSON_NUMBER_UNSAFE":
      fail("VALUE_NUMBER_UNSAFE", path);
    case "CANONICAL_JSON_DEPTH_EXCEEDED":
      fail("VALUE_DEPTH_EXCEEDED", path);
    case "CANONICAL_JSON_NODES_EXCEEDED":
      fail("VALUE_NODES_EXCEEDED", path);
    case "CANONICAL_JSON_OBJECT_PROPERTIES_EXCEEDED":
      fail("VALUE_OBJECT_PROPERTIES_EXCEEDED", path);
    case "CANONICAL_JSON_ARRAY_ITEMS_EXCEEDED":
      fail("VALUE_ARRAY_ITEMS_EXCEEDED", path);
    case "CANONICAL_JSON_STRING_BYTES_EXCEEDED":
      fail("VALUE_STRING_BYTES_EXCEEDED", path);
    case "CANONICAL_JSON_BYTES_EXCEEDED":
      fail("VALUE_BYTES_EXCEEDED", path);
    default:
      fail("VALUE_SHAPE_INVALID", path);
  }
}

function canonicalValueFrame(value: CanonicalJson): Uint8Array {
  if (value === null) return new Uint8Array([0x00]);
  if (value === false) return new Uint8Array([0x01]);
  if (value === true) return new Uint8Array([0x02]);
  if (typeof value === "number") {
    return concatenate([new Uint8Array([0x03]), frame(text(JSON.stringify(value)))]);
  }
  if (typeof value === "string") {
    return concatenate([new Uint8Array([0x04]), frame(text(value))]);
  }
  if (Array.isArray(value)) {
    const parts: Uint8Array[] = [new Uint8Array([0x05]), u32(value.length)];
    for (const item of value) parts.push(frame(canonicalValueFrame(item)));
    return concatenate(parts);
  }
  const record = value as Readonly<Record<string, CanonicalJson>>;
  const keys = Object.keys(record).sort(compareCodeUnits);
  const parts: Uint8Array[] = [new Uint8Array([0x06]), u32(keys.length)];
  for (const key of keys) {
    parts.push(frame(text(key)), frame(canonicalValueFrame(record[key]!)));
  }
  return concatenate(parts);
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

class IssueCollector {
  readonly issues: JsonValueValidationIssueV1[] = [];
  readonly limit: number;
  truncated = false;
  stopped = false;

  constructor(limit: number) {
    this.limit = limit;
  }

  add(code: JsonValueValidationIssueCodeV1, path: string): void {
    if (this.stopped) return;
    if (this.issues.length >= this.limit) {
      this.truncated = true;
      this.stopped = true;
      return;
    }
    this.issues.push({ code, path: boundedPath(path), severity: "error" });
  }
}

function valueTypeMatches(value: CanonicalJson, expected: string): boolean {
  if (expected === "null") return value === null;
  if (expected === "boolean") return typeof value === "boolean";
  if (expected === "string") return typeof value === "string";
  if (expected === "number") return typeof value === "number";
  if (expected === "integer") return typeof value === "number" && Number.isInteger(value);
  if (expected === "array") return Array.isArray(value);
  if (expected === "object") return value !== null && typeof value === "object" && !Array.isArray(value);
  return false;
}

function validateSchema(
  schema: ContractSchema,
  value: CanonicalJson,
  path: string,
  root: ContractSchema,
  collector: IssueCollector,
): void {
  if (collector.stopped) return;
  if (schema.$ref !== undefined) {
    const name = schema.$ref.slice("#/$defs/".length);
    const target = root.$defs?.[name];
    if (target !== undefined) validateSchema(target, value, path, root, collector);
    return;
  }

  let typeMatches = true;
  if (schema.type !== undefined && !valueTypeMatches(value, schema.type)) {
    collector.add("VALUE_TYPE_MISMATCH", path);
    typeMatches = false;
  }
  if (collector.stopped) return;
  if (schema.const !== undefined && !equalBytes(canonicalValueFrame(value), canonicalValueFrame(schema.const))) {
    collector.add("VALUE_CONST_MISMATCH", path);
  }
  if (collector.stopped) return;
  if (schema.enum !== undefined) {
    const framed = canonicalValueFrame(value);
    if (!schema.enum.some((candidate) => equalBytes(framed, canonicalValueFrame(candidate)))) {
      collector.add("VALUE_ENUM_MISMATCH", path);
    }
  }
  if (collector.stopped) return;
  if (schema.allOf !== undefined) {
    for (const branch of schema.allOf) {
      validateSchema(branch, value, path, root, collector);
      if (collector.stopped) return;
    }
  }
  if (schema.anyOf !== undefined) {
    const matched = schema.anyOf.some((branch) => schemaMatches(branch, value, path, root));
    if (!matched) collector.add("VALUE_ANY_OF_MISMATCH", path);
  }
  if (collector.stopped) return;
  if (schema.oneOf !== undefined) {
    let matches = 0;
    for (const branch of schema.oneOf) {
      if (schemaMatches(branch, value, path, root)) matches += 1;
    }
    if (matches !== 1) collector.add("VALUE_ONE_OF_MISMATCH", path);
  }
  if (collector.stopped || !typeMatches) return;

  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Readonly<Record<string, CanonicalJson>>;
    const keys = Object.keys(record);
    if (schema.properties !== undefined) {
      for (const key of Object.keys(schema.properties).sort(compareCodeUnits)) {
        if (Object.prototype.hasOwnProperty.call(record, key)) {
          validateSchema(schema.properties[key]!, record[key]!, childPath(path, key), root, collector);
          if (collector.stopped) return;
        }
      }
    }
    if (schema.required !== undefined) {
      for (const key of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(record, key)) collector.add("VALUE_REQUIRED_MISSING", childPath(path, key));
        if (collector.stopped) return;
      }
    }
    const declared = schema.properties ?? {};
    const extras = keys.filter((key) => !Object.prototype.hasOwnProperty.call(declared, key)).sort(compareCodeUnits);
    if (schema.additionalProperties === false) {
      for (const key of extras) {
        collector.add("VALUE_ADDITIONAL_PROPERTY", childPath(path, key));
        if (collector.stopped) return;
      }
    } else if (schema.additionalProperties !== undefined) {
      for (const key of extras) {
        validateSchema(schema.additionalProperties, record[key]!, childPath(path, key), root, collector);
        if (collector.stopped) return;
      }
    }
    if (schema.minProperties !== undefined && keys.length < schema.minProperties) {
      collector.add("VALUE_PROPERTY_COUNT_OUT_OF_RANGE", path);
    }
    if (schema.maxProperties !== undefined && keys.length > schema.maxProperties) {
      collector.add("VALUE_PROPERTY_COUNT_OUT_OF_RANGE", path);
    }
  }

  if (Array.isArray(value)) {
    if (schema.prefixItems !== undefined) {
      for (let index = 0; index < Math.min(schema.prefixItems.length, value.length); index += 1) {
        validateSchema(schema.prefixItems[index]!, value[index]!, childPath(path, String(index)), root, collector);
        if (collector.stopped) return;
      }
    }
    const prefixLength = schema.prefixItems?.length ?? 0;
    if (value.length > prefixLength) {
      if (schema.items === false) {
        collector.add("VALUE_ADDITIONAL_ITEM", childPath(path, String(prefixLength)));
      } else if (schema.items !== undefined) {
        for (let index = prefixLength; index < value.length; index += 1) {
          validateSchema(schema.items, value[index]!, childPath(path, String(index)), root, collector);
          if (collector.stopped) return;
        }
      }
    }
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      collector.add("VALUE_ITEM_COUNT_OUT_OF_RANGE", path);
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      collector.add("VALUE_ITEM_COUNT_OUT_OF_RANGE", path);
    }
    if (schema.uniqueItems === true) {
      const frames = value.map(canonicalValueFrame);
      outer: for (let second = 1; second < frames.length; second += 1) {
        for (let first = 0; first < second; first += 1) {
          if (equalBytes(frames[first]!, frames[second]!)) {
            collector.add("VALUE_ITEMS_NOT_UNIQUE", childPath(path, String(second)));
            break outer;
          }
        }
      }
    }
  }

  if (typeof value === "string") {
    const length = Array.from(value).length;
    if (schema.minLength !== undefined && length < schema.minLength) {
      collector.add("VALUE_STRING_LENGTH_OUT_OF_RANGE", path);
    }
    if (schema.maxLength !== undefined && length > schema.maxLength) {
      collector.add("VALUE_STRING_LENGTH_OUT_OF_RANGE", path);
    }
  }

  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) {
      collector.add("VALUE_NUMBER_OUT_OF_RANGE", path);
    }
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) {
      collector.add("VALUE_NUMBER_OUT_OF_RANGE", path);
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      collector.add("VALUE_NUMBER_OUT_OF_RANGE", path);
    }
    if (schema.exclusiveMaximum !== undefined && value >= schema.exclusiveMaximum) {
      collector.add("VALUE_NUMBER_OUT_OF_RANGE", path);
    }
  }
}

function schemaMatches(schema: ContractSchema, value: CanonicalJson, path: string, root: ContractSchema): boolean {
  const probe = new IssueCollector(1);
  validateSchema(schema, value, path, root, probe);
  return probe.issues.length === 0;
}

function issueDigest(issues: readonly JsonValueValidationIssueV1[], truncated: boolean): Fingerprint {
  const parts: Uint8Array[] = [
    text("prologue-json-value-validation-issues-v1\0"),
    frame(text(String(issues.length))),
    frame(text(truncated ? "1" : "0")),
  ];
  for (const issue of issues) {
    parts.push(frame(text(issue.code)), frame(text(issue.path)), frame(text(issue.severity)));
  }
  return digest(parts);
}

function optional(value: Uint8Array | null): Uint8Array {
  return value === null ? new Uint8Array([0x00]) : concatenate([new Uint8Array([0x01]), value]);
}

function receiptDigest(input: Readonly<{
  contract: CompiledContractDefinitionV1;
  outcome: "valid" | "invalid";
  stage: ValidationStage;
  canonicalBytes: number | null;
  valueFingerprint: Fingerprint | null;
  truncated: boolean;
  issuesDigest: Fingerprint;
}>): Fingerprint {
  return digest([
    text("prologue-json-value-validation-receipt-v1\0"),
    frame(text("1")),
    frame(text(input.contract.definitionFingerprint)),
    frame(text(input.contract.compiledSchema.schemaFingerprint)),
    frame(text(input.contract.limitsFingerprint)),
    frame(text(input.outcome)),
    frame(text(input.stage)),
    optional(input.canonicalBytes === null ? null : frame(text(String(input.canonicalBytes)))),
    optional(input.valueFingerprint === null ? null : frame(text(input.valueFingerprint))),
    frame(text(input.truncated ? "1" : "0")),
    frame(text(input.issuesDigest)),
  ]);
}

function invalidResult(
  contract: CompiledContractDefinitionV1,
  stage: ValidationStage,
  issues: readonly JsonValueValidationIssueV1[],
  truncated: boolean,
): JsonValueValidationResultV1 {
  const frozenIssues = deepFreeze(issues.map((issue) => ({ ...issue }))) as unknown as readonly [
    JsonValueValidationIssueV1,
    ...JsonValueValidationIssueV1[],
  ];
  const issuesFingerprint = issueDigest(frozenIssues, truncated);
  const receipt = deepFreeze({
    schemaVersion: 1 as const,
    outcome: "invalid" as const,
    completedStage: stage,
    definitionFingerprint: contract.definitionFingerprint,
    schemaFingerprint: contract.compiledSchema.schemaFingerprint,
    limitsFingerprint: contract.limitsFingerprint,
    issues: frozenIssues,
    issuesTruncated: truncated,
    issuesDigest: issuesFingerprint,
    receiptDigest: receiptDigest({
      contract,
      outcome: "invalid",
      stage,
      canonicalBytes: null,
      valueFingerprint: null,
      truncated,
      issuesDigest: issuesFingerprint,
    }),
  });
  return deepFreeze({ status: "invalid" as const, receipt });
}

function syntaxFailureResult(
  contract: CompiledContractDefinitionV1,
  error: DataFailure,
): JsonValueValidationResultV1 {
  return invalidResult(contract, "syntax", [{ code: error.code, path: error.path, severity: "error" }], false);
}

function finishValue(contract: CompiledContractDefinitionV1, value: unknown): JsonValueValidationResultV1 {
  let encoded: Readonly<{ value: CanonicalJson; canonicalBytes: number }>;
  try {
    encoded = encodeValidatedValue(value, contract.definition.limits);
  } catch (error) {
    if (error instanceof DataFailure) return syntaxFailureResult(contract, error);
    throw error;
  }
  const collector = new IssueCollector(contract.definition.limits.maxIssues);
  validateSchema(contract.compiledSchema.schema, encoded.value, "", contract.compiledSchema.schema, collector);
  if (collector.issues.length > 0 || collector.truncated) {
    return invalidResult(contract, "schema", collector.issues, collector.truncated);
  }
  const valueFrame = canonicalValueFrame(encoded.value);
  const valueFingerprint = digest([text("prologue-json-value-frame-v1\0"), frame(valueFrame)]);
  const issues: readonly [] = Object.freeze([]);
  const issuesFingerprint = issueDigest(issues, false);
  const receipt = deepFreeze({
    schemaVersion: 1 as const,
    outcome: "valid" as const,
    completedStage: "schema" as const,
    definitionFingerprint: contract.definitionFingerprint,
    schemaFingerprint: contract.compiledSchema.schemaFingerprint,
    limitsFingerprint: contract.limitsFingerprint,
    canonicalJsonUtf8Bytes: encoded.canonicalBytes,
    valueFingerprint,
    issues,
    issuesTruncated: false as const,
    issuesDigest: issuesFingerprint,
    receiptDigest: receiptDigest({
      contract,
      outcome: "valid",
      stage: "schema",
      canonicalBytes: encoded.canonicalBytes,
      valueFingerprint,
      truncated: false,
      issuesDigest: issuesFingerprint,
    }),
  });
  return deepFreeze({ status: "valid" as const, value: deepFreeze(encoded.value), receipt });
}

export function parseAndValidateJsonValueV1(input: Readonly<{
  source: Readonly<Uint8Array>;
  contract: CompiledContractDefinitionV1;
}>): JsonValueValidationResultV1 {
  const call = readCall(input, "source");
  const contract = trustedContract(call.contract);
  try {
    return finishValue(contract, parseBytes(call.body, contract.definition.limits));
  } catch (error) {
    if (error instanceof DataFailure) return syntaxFailureResult(contract, error);
    throw error;
  }
}

export function validateJsonValueV1(input: Readonly<{
  value: unknown;
  contract: CompiledContractDefinitionV1;
}>): JsonValueValidationResultV1 {
  const call = readCall(input, "value");
  const contract = trustedContract(call.contract);
  try {
    return finishValue(contract, call.body);
  } catch (error) {
    if (error instanceof DataFailure) return syntaxFailureResult(contract, error);
    throw error;
  }
}
