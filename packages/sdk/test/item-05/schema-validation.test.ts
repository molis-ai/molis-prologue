import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";

type CompilerModule = typeof import("../../src/function/core/domain/contract.js");
type CandidateModule = typeof import("../../src/function/core/domain/schema-validation.js");
type CompiledContract = ReturnType<CompilerModule["compileContractDefinitionV1"]>;
type CandidateResult = ReturnType<CandidateModule["validateJsonValueV1"]>;
type JsonValue = null | boolean | number | string | readonly JsonValue[] | JsonObject;
interface JsonObject { readonly [key: string]: JsonValue }

type ValidFixture = Readonly<{
  schemaVersion: number;
  fixtureId: string;
  dialect: string;
  cases: readonly Readonly<{
    caseId: string;
    definition: Readonly<Record<string, unknown>>;
    examples: Readonly<{ valid: readonly JsonValue[]; invalid: readonly JsonValue[] }>;
    expected: Readonly<{
      schemaCanonicalJson: string;
      schemaFingerprint: string;
      limitsFingerprint: string;
      definitionCanonicalJson: string;
      definitionFingerprint: string;
      metrics: Readonly<Record<string, number>>;
    }>;
  }>[];
}>;

type HostileFixture = Readonly<{
  schemaVersion: number;
  fixtureId: string;
  dialect: string;
  cases: readonly Readonly<{
    caseId: string;
    mutation: string;
    definition: unknown;
    expectedIssue: Readonly<{ code: string; path: string }>;
  }>[];
}>;

const encoder = new TextEncoder();
const DIALECT = "prologue-json-schema-2020-12@1";
const VALID_IDS = Object.freeze([
  "scalar-null", "scalar-boolean", "integer-bounds", "number-exclusive-bounds",
  "string-unicode-bounds", "object-closed", "object-typed-additional",
  "array-homogeneous", "array-closed-tuple", "const-value", "enum-values", "all-of",
  "any-of-nullable", "one-of-tagged", "local-def-ref", "semantic-validator",
]);
const HOSTILE_IDS = Object.freeze([
  "definition-extra-key", "contract-id-invalid", "direction-invalid", "dialect-invalid",
  "attachment-descriptor-invalid", "limits-shape-invalid", "limits-range-invalid",
  "schema-not-object", "schema-empty", "keyword-unknown", "keyword-regex", "keyword-format",
  "ref-remote", "ref-missing", "ref-cycle-self", "ref-cycle-mutual", "ref-sibling", "defs-nested",
  "object-open", "required-duplicate", "array-open", "combinator-invalid", "numeric-range-invalid",
  "enum-duplicate", "schema-bytes-exceeded", "schema-depth-exceeded", "schema-nodes-exceeded",
  "schema-properties-exceeded", "const-value-limit-exceeded", "ref-hops-exceeded",
  "precedence-contract", "precedence-schema", "precedence-reference", "precedence-limit",
]);
const ISSUE_CODES = Object.freeze([
  "VALUE_SOURCE_INVALID", "VALUE_BYTES_EXCEEDED", "VALUE_UTF8_INVALID", "VALUE_JSON_INVALID",
  "VALUE_DUPLICATE_KEY", "VALUE_SHAPE_INVALID", "VALUE_NUMBER_UNSAFE", "VALUE_DEPTH_EXCEEDED",
  "VALUE_NODES_EXCEEDED", "VALUE_OBJECT_PROPERTIES_EXCEEDED", "VALUE_ARRAY_ITEMS_EXCEEDED",
  "VALUE_STRING_BYTES_EXCEEDED", "VALUE_TYPE_MISMATCH", "VALUE_CONST_MISMATCH",
  "VALUE_ENUM_MISMATCH", "VALUE_ANY_OF_MISMATCH", "VALUE_ONE_OF_MISMATCH",
  "VALUE_REQUIRED_MISSING", "VALUE_ADDITIONAL_PROPERTY", "VALUE_ADDITIONAL_ITEM",
  "VALUE_PROPERTY_COUNT_OUT_OF_RANGE", "VALUE_ITEM_COUNT_OUT_OF_RANGE", "VALUE_ITEMS_NOT_UNIQUE",
  "VALUE_STRING_LENGTH_OUT_OF_RANGE", "VALUE_NUMBER_OUT_OF_RANGE",
]);

const syntaxCases = Object.freeze([
  { caseId: "whitespace-valid", hex: "20090a0d7b2261223a317d200a", code: null, path: null },
  { caseId: "bom", hex: "efbbbf6e756c6c", code: "VALUE_UTF8_INVALID", path: "" },
  { caseId: "utf8-invalid", hex: "c328", code: "VALUE_UTF8_INVALID", path: "" },
  { caseId: "utf8-truncated", hex: "e282", code: "VALUE_UTF8_INVALID", path: "" },
  { caseId: "empty", hex: "", code: "VALUE_JSON_INVALID", path: "" },
  { caseId: "multiple-values", hex: "6e756c6c2074727565", code: "VALUE_JSON_INVALID", path: "" },
  { caseId: "trailing-prose", hex: "6e756c6c78", code: "VALUE_JSON_INVALID", path: "" },
  { caseId: "markdown-fence", hex: "6060606a736f6e0a6e756c6c0a606060", code: "VALUE_JSON_INVALID", path: "" },
  { caseId: "comment", hex: "2f2a782a2f6e756c6c", code: "VALUE_JSON_INVALID", path: "" },
  { caseId: "trailing-comma", hex: "7b2261223a5b312c5d7d", code: "VALUE_JSON_INVALID", path: "" },
  { caseId: "duplicate-raw", hex: "7b2261223a312c2261223a327d", code: "VALUE_DUPLICATE_KEY", path: "/a" },
  { caseId: "duplicate-escaped", hex: "7b2261223a312c225c7530303631223a327d", code: "VALUE_DUPLICATE_KEY", path: "/a" },
  { caseId: "control-string", hex: "220a22", code: "VALUE_JSON_INVALID", path: "" },
  { caseId: "unpaired-surrogate", hex: "225c756438303022", code: "VALUE_JSON_INVALID", path: "" },
  { caseId: "leading-zero", hex: "3031", code: "VALUE_JSON_INVALID", path: "" },
  { caseId: "nonfinite-result", hex: "3165343030", code: "VALUE_NUMBER_UNSAFE", path: "" },
  { caseId: "negative-zero", hex: "2d30", code: "VALUE_NUMBER_UNSAFE", path: "" },
  { caseId: "unsafe-integer", hex: "39303037313939323534373430393932", code: "VALUE_NUMBER_UNSAFE", path: "" },
]);

const safeKeyCases = Object.freeze([
  { caseId: "proto-own-data", hex: "7b225f5f70726f746f5f5f223a317d", key: "__proto__" },
  { caseId: "constructor-own-data", hex: "7b22636f6e7374727563746f72223a317d", key: "constructor" },
]);

const graphCases = Object.freeze([
  { caseId: "graph-undefined", code: "VALUE_SHAPE_INVALID", path: "" },
  { caseId: "graph-bigint", code: "VALUE_SHAPE_INVALID", path: "" },
  { caseId: "graph-nan", code: "VALUE_NUMBER_UNSAFE", path: "" },
  { caseId: "graph-infinity", code: "VALUE_NUMBER_UNSAFE", path: "" },
  { caseId: "graph-negative-zero", code: "VALUE_NUMBER_UNSAFE", path: "" },
  { caseId: "graph-class", code: "VALUE_SHAPE_INVALID", path: "" },
  { caseId: "graph-accessor", code: "VALUE_SHAPE_INVALID", path: "/x" },
  { caseId: "graph-symbol", code: "VALUE_SHAPE_INVALID", path: "" },
  { caseId: "graph-array-hole", code: "VALUE_SHAPE_INVALID", path: "/0" },
  { caseId: "graph-array-extra", code: "VALUE_SHAPE_INVALID", path: "/extra" },
  { caseId: "graph-cycle", code: "VALUE_SHAPE_INVALID", path: "/self" },
  { caseId: "graph-throwing-introspection", code: "VALUE_SHAPE_INVALID", path: "" },
]);

const limitCases = Object.freeze([
  { caseId: "limit-bytes-boundary", field: "maxValueBytes", plusOne: false },
  { caseId: "limit-bytes-plus-one", field: "maxValueBytes", plusOne: true },
  { caseId: "limit-depth-boundary", field: "maxDepth", plusOne: false },
  { caseId: "limit-depth-plus-one", field: "maxDepth", plusOne: true },
  { caseId: "limit-nodes-boundary", field: "maxNodes", plusOne: false },
  { caseId: "limit-nodes-plus-one", field: "maxNodes", plusOne: true },
  { caseId: "limit-properties-boundary", field: "maxObjectProperties", plusOne: false },
  { caseId: "limit-properties-plus-one", field: "maxObjectProperties", plusOne: true },
  { caseId: "limit-items-boundary", field: "maxArrayItems", plusOne: false },
  { caseId: "limit-items-plus-one", field: "maxArrayItems", plusOne: true },
  { caseId: "limit-string-boundary", field: "maxStringUtf8Bytes", plusOne: false },
  { caseId: "limit-string-plus-one", field: "maxStringUtf8Bytes", plusOne: true },
  { caseId: "limit-issues-boundary", field: "maxIssues", plusOne: false },
  { caseId: "limit-issues-plus-one", field: "maxIssues", plusOne: true },
]);

const schemaCases = Object.freeze(ISSUE_CODES.map((code) => ({
  caseId: `issue-${code.toLowerCase().replaceAll("_", "-")}`,
  code,
})));

const issueCapCases = Object.freeze([
  { caseId: "issue-cap-below", required: 1, expected: 1, truncated: false },
  { caseId: "issue-cap-exact", required: 2, expected: 2, truncated: false },
  { caseId: "issue-cap-plus-one", required: 3, expected: 2, truncated: true },
]);

const contextCases = Object.freeze([
  { caseId: "context-wrapper-missing", code: "VALUE_VALIDATION_CALL_INVALID", path: "/value" },
  { caseId: "context-wrapper-extra", code: "VALUE_VALIDATION_CALL_INVALID", path: "/aaa" },
  { caseId: "context-wrapper-accessor", code: "VALUE_VALIDATION_CALL_INVALID", path: "" },
  { caseId: "context-compiled-shape", code: "VALUE_VALIDATION_CONTEXT_INVALID", path: "/contract" },
  { caseId: "context-bad-definition", code: "VALUE_VALIDATION_CONTEXT_INVALID", path: "/contract/definition" },
  { caseId: "context-definition-canonical", code: "VALUE_VALIDATION_CONTEXT_MISMATCH", path: "/contract/definitionCanonicalJson" },
  { caseId: "context-definition-fingerprint", code: "VALUE_VALIDATION_CONTEXT_MISMATCH", path: "/contract/definitionFingerprint" },
  { caseId: "context-schema-dialect", code: "VALUE_VALIDATION_CONTEXT_MISMATCH", path: "/contract/compiledSchema/schemaDialect" },
  { caseId: "context-schema-canonical", code: "VALUE_VALIDATION_CONTEXT_MISMATCH", path: "/contract/compiledSchema/schemaCanonicalJson" },
  { caseId: "context-schema-fingerprint", code: "VALUE_VALIDATION_CONTEXT_MISMATCH", path: "/contract/compiledSchema/schemaFingerprint" },
  { caseId: "context-metrics", code: "VALUE_VALIDATION_CONTEXT_MISMATCH", path: "/contract/compiledSchema/metrics/canonicalBytes" },
  { caseId: "context-limits-fingerprint", code: "VALUE_VALIDATION_CONTEXT_MISMATCH", path: "/contract/limitsFingerprint" },
]);

const concurrencyCases = Object.freeze([
  { caseId: "concurrency-pair-a-serial", pair: 0, interleaved: false },
  { caseId: "concurrency-pair-a-interleaved", pair: 0, interleaved: true },
  { caseId: "concurrency-pair-b-serial", pair: 1, interleaved: false },
  { caseId: "concurrency-pair-b-interleaved", pair: 1, interleaved: true },
  { caseId: "concurrency-pair-c-serial", pair: 2, interleaved: false },
  { caseId: "concurrency-pair-c-interleaved", pair: 2, interleaved: true },
  { caseId: "concurrency-pair-d-serial", pair: 3, interleaved: false },
  { caseId: "concurrency-pair-d-interleaved", pair: 3, interleaved: true },
]);

const validFixture = JSON.parse(readFileSync(
  "packages/sdk/test/fixtures/item-05/contracts-valid-v1.json",
  "utf8",
)) as ValidFixture;
const hostileFixture = JSON.parse(readFileSync(
  "packages/sdk/test/fixtures/item-05/contracts-hostile-v1.json",
  "utf8",
)) as HostileFixture;

let compiler: CompilerModule;
let candidate: CandidateModule;

function invariant(condition: unknown, label: string): asserts condition {
  if (!condition) throw new Error(`ORACLE_INVALID:${label}`);
}

function exactKeys(value: unknown, keys: readonly string[]): boolean {
  return value !== null
    && typeof value === "object"
    && !Array.isArray(value)
    && Object.keys(value).sort().join(",") === [...keys].sort().join(",");
}

function compare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function pointer(path: string, segment: string): string {
  const next = `${path}/${segment.replace(/~/g, "~0").replace(/\//g, "~1")}`;
  return encoder.encode(next).byteLength <= 256 ? next : "";
}

function bytes(hex: string): Uint8Array {
  invariant(hex.length % 2 === 0 && /^[a-f0-9]*$/.test(hex), `hex:${hex}`);
  const output = new Uint8Array(hex.length / 2);
  for (let index = 0; index < output.length; index += 1) {
    output[index] = Number.parseInt(hex.slice(index * 2, (index * 2) + 2), 16);
  }
  return output;
}

function join(parts: readonly Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function u32(value: number): Uint8Array {
  const output = new Uint8Array(4);
  new DataView(output.buffer).setUint32(0, value, false);
  return output;
}

function frame(value: Uint8Array): Uint8Array {
  return join([u32(value.byteLength), value]);
}

function sha(parts: readonly Uint8Array[]): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(join(parts)).digest("hex")}`;
}

function referenceCanonical(value: JsonValue): string {
  if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(referenceCanonical).join(",")}]`;
  const record = value as JsonObject;
  return `{${Object.keys(record).sort(compare).map((key) => `${JSON.stringify(key)}:${referenceCanonical(record[key]!)}`).join(",")}}`;
}

function referenceFrame(value: JsonValue): Uint8Array {
  if (value === null) return bytes("00");
  if (value === false) return bytes("01");
  if (value === true) return bytes("02");
  if (typeof value === "number") return join([bytes("03"), frame(encoder.encode(JSON.stringify(value)))]);
  if (typeof value === "string") return join([bytes("04"), frame(encoder.encode(value))]);
  if (Array.isArray(value)) return join([bytes("05"), u32(value.length), ...value.map((item) => frame(referenceFrame(item)))]);
  const record = value as JsonObject;
  const keys = Object.keys(record).sort(compare);
  return join([bytes("06"), u32(keys.length), ...keys.flatMap((key) => [frame(encoder.encode(key)), frame(referenceFrame(record[key]!))])]);
}

function referenceValueFingerprint(value: JsonValue): `sha256:${string}` {
  return sha([encoder.encode("prologue-json-value-frame-v1\0"), frame(referenceFrame(value))]);
}

function referenceIssuesDigest(issues: readonly Readonly<{ code: string; path: string; severity: string }>[], truncated: boolean): `sha256:${string}` {
  return sha([
    encoder.encode("prologue-json-value-validation-issues-v1\0"),
    frame(encoder.encode(String(issues.length))),
    frame(encoder.encode(truncated ? "1" : "0")),
    ...issues.flatMap((issue) => [frame(encoder.encode(issue.code)), frame(encoder.encode(issue.path)), frame(encoder.encode(issue.severity))]),
  ]);
}

function optional(value: Uint8Array | null): Uint8Array {
  return value === null ? bytes("00") : join([bytes("01"), value]);
}

function referenceReceiptDigest(input: Readonly<{
  contract: CompiledContract;
  outcome: "valid" | "invalid";
  stage: "syntax" | "schema";
  canonicalBytes?: number;
  valueFingerprint?: string;
  truncated: boolean;
  issuesDigest: string;
}>): `sha256:${string}` {
  return sha([
    encoder.encode("prologue-json-value-validation-receipt-v1\0"),
    frame(encoder.encode("1")), frame(encoder.encode(input.contract.definitionFingerprint)),
    frame(encoder.encode(input.contract.compiledSchema.schemaFingerprint)),
    frame(encoder.encode(input.contract.limitsFingerprint)), frame(encoder.encode(input.outcome)),
    frame(encoder.encode(input.stage)),
    optional(input.canonicalBytes === undefined ? null : frame(encoder.encode(String(input.canonicalBytes)))),
    optional(input.valueFingerprint === undefined ? null : frame(encoder.encode(input.valueFingerprint))),
    frame(encoder.encode(input.truncated ? "1" : "0")), frame(encoder.encode(input.issuesDigest)),
  ]);
}

function deeplyFrozen(value: unknown, seen = new Set<object>()): boolean {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return true;
  if (seen.has(value)) return true;
  seen.add(value);
  if (!Object.isFrozen(value)) return false;
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor !== undefined && "value" in descriptor && !deeplyFrozen(descriptor.value, seen)) return false;
  }
  return true;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function baseLimits(overrides: Readonly<Record<string, number>> = {}): Readonly<Record<string, number>> {
  return {
    maxSchemaBytes: 32768, maxSchemaDepth: 16, maxSchemaNodes: 256, maxSchemaProperties: 256,
    maxValueBytes: 65536, maxDepth: 16, maxNodes: 4096, maxObjectProperties: 512,
    maxArrayItems: 512, maxStringUtf8Bytes: 32768, maxIssues: 32, ...overrides,
  };
}

function makeContract(schema: unknown, limitOverrides: Readonly<Record<string, number>> = {}): CompiledContract {
  return compiler.compileContractDefinitionV1({
    contractId: "test.value", direction: "input", schemaDialect: DIALECT, schema,
    limits: baseLimits(limitOverrides),
  });
}

function firstIssue(result: CandidateResult): Readonly<{ code: string; path: string }> | null {
  return result.status === "invalid" ? result.receipt.issues[0] ?? null : null;
}

function expectContext(action: () => unknown, code: string, path: string): void {
  let thrown: unknown;
  try { action(); } catch (error) { thrown = error; }
  expect(thrown).toBeInstanceOf(Error);
  const error = thrown as Error & Readonly<Record<string, unknown>>;
  expect(error.message).toBe("CONTRACT_MISMATCH");
  expect(error.stack).toBeUndefined();
  expect(Object.keys(error).sort()).toEqual(["code", "issueRefs", "recovery", "retry"]);
  expect(error.code).toBe("CONTRACT_MISMATCH");
  expect(error.retry).toBe("never");
  expect(error.recovery).toBe("contract_review");
  expect(error.issueRefs).toEqual([{ code, path }]);
  expect(deeplyFrozen(error)).toBe(true);
  expect(JSON.stringify(error)).not.toContain("private-marker");
}

function graphValue(caseId: string): unknown {
  if (caseId === "graph-undefined") return undefined;
  if (caseId === "graph-bigint") return 1n;
  if (caseId === "graph-nan") return Number.NaN;
  if (caseId === "graph-infinity") return Number.POSITIVE_INFINITY;
  if (caseId === "graph-negative-zero") return -0;
  if (caseId === "graph-class") return new (class PrivateValue { value = "private-marker"; })();
  if (caseId === "graph-accessor") {
    const value: Record<string, unknown> = {};
    Object.defineProperty(value, "x", { enumerable: true, get: () => "private-marker" });
    return value;
  }
  if (caseId === "graph-symbol") return { [Symbol("private-marker")]: true };
  if (caseId === "graph-array-hole") return new Array(1);
  if (caseId === "graph-array-extra") {
    const value: unknown[] = [];
    Object.defineProperty(value, "extra", { enumerable: true, value: "private-marker" });
    return value;
  }
  if (caseId === "graph-cycle") {
    const value: Record<string, unknown> = {};
    value.self = value;
    return value;
  }
  return new Proxy({}, { getPrototypeOf: () => { throw new Error("private-marker"); } });
}

type OracleSyntaxIssue = Readonly<{ code: string; path: string }>;

class OracleScanner {
  private offset = 0;
  private readonly input: string;

  constructor(input: string) { this.input = input; }

  scan(): OracleSyntaxIssue | null {
    try {
      this.space();
      if (this.offset === this.input.length) throw { code: "VALUE_JSON_INVALID", path: "" };
      this.value("");
      this.space();
      if (this.offset !== this.input.length) throw { code: "VALUE_JSON_INVALID", path: "" };
      return null;
    } catch (issue) {
      const typed = issue as OracleSyntaxIssue;
      return typed.code === "VALUE_JSON_INVALID" ? { code: typed.code, path: "" } : typed;
    }
  }

  private space(): void {
    while ([0x20, 0x09, 0x0a, 0x0d].includes(this.input.charCodeAt(this.offset))) this.offset += 1;
  }

  private value(path: string): JsonValue {
    const current = this.input[this.offset];
    if (current === '"') return this.string(path);
    if (current === "{") return this.object(path);
    if (current === "[") return this.array(path);
    for (const [word, value] of [["true", true], ["false", false], ["null", null]] as const) {
      if (this.input.slice(this.offset, this.offset + word.length) === word) {
        this.offset += word.length;
        return value;
      }
    }
    if (current === "-" || (current !== undefined && current >= "0" && current <= "9")) return this.number(path);
    throw { code: "VALUE_JSON_INVALID", path };
  }

  private string(path: string): string {
    this.offset += 1;
    let output = "";
    while (this.offset < this.input.length) {
      const code = this.input.charCodeAt(this.offset);
      if (code === 0x22) { this.offset += 1; return output; }
      if (code < 0x20) throw { code: "VALUE_JSON_INVALID", path };
      if (code !== 0x5c) {
        if (code >= 0xd800 && code <= 0xdbff) {
          const next = this.input.charCodeAt(this.offset + 1);
          if (next < 0xdc00 || next > 0xdfff) throw { code: "VALUE_JSON_INVALID", path };
          output += this.input.slice(this.offset, this.offset + 2);
          this.offset += 2;
        } else {
          if (code >= 0xdc00 && code <= 0xdfff) throw { code: "VALUE_JSON_INVALID", path };
          output += this.input[this.offset]!;
          this.offset += 1;
        }
        continue;
      }
      this.offset += 1;
      const escaped = this.input[this.offset];
      this.offset += 1;
      const simple: Readonly<Record<string, string>> = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };
      if (escaped !== undefined && Object.prototype.hasOwnProperty.call(simple, escaped)) { output += simple[escaped]; continue; }
      if (escaped !== "u") throw { code: "VALUE_JSON_INVALID", path };
      const first = this.hex(path);
      if (first >= 0xd800 && first <= 0xdbff) {
        if (this.input.slice(this.offset, this.offset + 2) !== "\\u") throw { code: "VALUE_JSON_INVALID", path };
        this.offset += 2;
        const second = this.hex(path);
        if (second < 0xdc00 || second > 0xdfff) throw { code: "VALUE_JSON_INVALID", path };
        output += String.fromCodePoint(0x10000 + ((first - 0xd800) * 0x400) + second - 0xdc00);
      } else {
        if (first >= 0xdc00 && first <= 0xdfff) throw { code: "VALUE_JSON_INVALID", path };
        output += String.fromCharCode(first);
      }
    }
    throw { code: "VALUE_JSON_INVALID", path };
  }

  private hex(path: string): number {
    const token = this.input.slice(this.offset, this.offset + 4);
    if (token.length !== 4 || !/^[a-fA-F0-9]{4}$/.test(token)) throw { code: "VALUE_JSON_INVALID", path };
    this.offset += 4;
    return Number.parseInt(token, 16);
  }

  private number(path: string): number {
    const start = this.offset;
    if (this.input[this.offset] === "-") this.offset += 1;
    if (this.input[this.offset] === "0") {
      this.offset += 1;
      if (this.digit(this.input[this.offset])) throw { code: "VALUE_JSON_INVALID", path };
    } else {
      const first = this.input[this.offset];
      if (first === undefined || first < "1" || first > "9") throw { code: "VALUE_JSON_INVALID", path };
      while (this.digit(this.input[this.offset])) this.offset += 1;
    }
    if (this.input[this.offset] === ".") {
      this.offset += 1;
      if (!this.digit(this.input[this.offset])) throw { code: "VALUE_JSON_INVALID", path };
      while (this.digit(this.input[this.offset])) this.offset += 1;
    }
    if (this.input[this.offset] === "e" || this.input[this.offset] === "E") {
      this.offset += 1;
      if (this.input[this.offset] === "+" || this.input[this.offset] === "-") this.offset += 1;
      if (!this.digit(this.input[this.offset])) throw { code: "VALUE_JSON_INVALID", path };
      while (this.digit(this.input[this.offset])) this.offset += 1;
    }
    const value = Number(this.input.slice(start, this.offset));
    if (!Number.isFinite(value) || Object.is(value, -0) || Math.abs(value) > Number.MAX_SAFE_INTEGER) {
      throw { code: "VALUE_NUMBER_UNSAFE", path };
    }
    return value;
  }

  private object(path: string): JsonObject {
    this.offset += 1;
    this.space();
    const output: Record<string, JsonValue> = {};
    const seen = new Set<string>();
    if (this.input[this.offset] === "}") { this.offset += 1; return output; }
    while (true) {
      if (this.input[this.offset] !== '"') throw { code: "VALUE_JSON_INVALID", path };
      const key = this.string(path);
      const nextPath = pointer(path, key);
      if (seen.has(key)) throw { code: "VALUE_DUPLICATE_KEY", path: nextPath };
      seen.add(key);
      this.space();
      if (this.input[this.offset] !== ":") throw { code: "VALUE_JSON_INVALID", path: nextPath };
      this.offset += 1;
      this.space();
      output[key] = this.value(nextPath);
      this.space();
      if (this.input[this.offset] === "}") { this.offset += 1; return output; }
      if (this.input[this.offset] !== ",") throw { code: "VALUE_JSON_INVALID", path };
      this.offset += 1;
      this.space();
      if (this.input[this.offset] === "}") throw { code: "VALUE_JSON_INVALID", path };
    }
  }

  private array(path: string): readonly JsonValue[] {
    this.offset += 1;
    this.space();
    const output: JsonValue[] = [];
    if (this.input[this.offset] === "]") { this.offset += 1; return output; }
    while (true) {
      output.push(this.value(pointer(path, String(output.length))));
      this.space();
      if (this.input[this.offset] === "]") { this.offset += 1; return output; }
      if (this.input[this.offset] !== ",") throw { code: "VALUE_JSON_INVALID", path };
      this.offset += 1;
      this.space();
      if (this.input[this.offset] === "]") throw { code: "VALUE_JSON_INVALID", path };
    }
  }

  private digit(value: string | undefined): boolean {
    return value !== undefined && value >= "0" && value <= "9";
  }
}

function oracleSyntax(source: Uint8Array): OracleSyntaxIssue | null {
  if (source[0] === 0xef && source[1] === 0xbb && source[2] === 0xbf) return { code: "VALUE_UTF8_INVALID", path: "" };
  let decoded: string;
  try { decoded = new TextDecoder("utf-8", { fatal: true }).decode(source); }
  catch { return { code: "VALUE_UTF8_INVALID", path: "" }; }
  return new OracleScanner(decoded).scan();
}

type RefIssue = Readonly<{ code: string; path: string; severity: "error" }>;

function referenceSchemaIssues(schema: Readonly<Record<string, unknown>>, value: JsonValue): readonly RefIssue[] {
  const issues: RefIssue[] = [];
  const root = schema;
  const add = (code: string, path: string): void => { issues.push({ code, path, severity: "error" }); };
  const matches = (node: Readonly<Record<string, unknown>>, entry: JsonValue, path: string): boolean => {
    const before = issues.length;
    visit(node, entry, path);
    const valid = issues.length === before;
    issues.length = before;
    return valid;
  };
  const visit = (node: Readonly<Record<string, unknown>>, entry: JsonValue, path: string): void => {
    if (typeof node.$ref === "string") {
      const name = node.$ref.slice("#/$defs/".length);
      const defs = root.$defs as Readonly<Record<string, Readonly<Record<string, unknown>>>>;
      visit(defs[name]!, entry, path);
      return;
    }
    const type = node.type;
    let typeOk = true;
    if (typeof type === "string") {
      typeOk = type === "null" ? entry === null
        : type === "array" ? Array.isArray(entry)
        : type === "object" ? entry !== null && typeof entry === "object" && !Array.isArray(entry)
        : type === "integer" ? typeof entry === "number" && Number.isInteger(entry)
        : typeof entry === type;
      if (!typeOk) add("VALUE_TYPE_MISMATCH", path);
    }
    if (Object.prototype.hasOwnProperty.call(node, "const") && !referenceEqual(entry, node.const as JsonValue)) add("VALUE_CONST_MISMATCH", path);
    if (Array.isArray(node.enum) && !(node.enum as readonly JsonValue[]).some((item) => referenceEqual(entry, item))) add("VALUE_ENUM_MISMATCH", path);
    if (Array.isArray(node.allOf)) for (const branch of node.allOf as readonly Readonly<Record<string, unknown>>[]) visit(branch, entry, path);
    if (Array.isArray(node.anyOf) && !(node.anyOf as readonly Readonly<Record<string, unknown>>[]).some((branch) => matches(branch, entry, path))) add("VALUE_ANY_OF_MISMATCH", path);
    if (Array.isArray(node.oneOf) && (node.oneOf as readonly Readonly<Record<string, unknown>>[]).filter((branch) => matches(branch, entry, path)).length !== 1) add("VALUE_ONE_OF_MISMATCH", path);
    if (!typeOk) return;
    if (entry !== null && typeof entry === "object" && !Array.isArray(entry)) {
      const record = entry as JsonObject;
      const properties = (node.properties ?? {}) as Readonly<Record<string, Readonly<Record<string, unknown>>>>;
      for (const key of Object.keys(properties).sort(compare)) if (Object.prototype.hasOwnProperty.call(record, key)) visit(properties[key]!, record[key]!, pointer(path, key));
      if (Array.isArray(node.required)) for (const key of node.required as readonly string[]) if (!Object.prototype.hasOwnProperty.call(record, key)) add("VALUE_REQUIRED_MISSING", pointer(path, key));
      const extras = Object.keys(record).filter((key) => !Object.prototype.hasOwnProperty.call(properties, key)).sort(compare);
      if (node.additionalProperties === false) for (const key of extras) add("VALUE_ADDITIONAL_PROPERTY", pointer(path, key));
      else if (node.additionalProperties !== undefined) for (const key of extras) visit(node.additionalProperties as Readonly<Record<string, unknown>>, record[key]!, pointer(path, key));
      if (typeof node.minProperties === "number" && Object.keys(record).length < node.minProperties) add("VALUE_PROPERTY_COUNT_OUT_OF_RANGE", path);
      if (typeof node.maxProperties === "number" && Object.keys(record).length > node.maxProperties) add("VALUE_PROPERTY_COUNT_OUT_OF_RANGE", path);
    }
    if (Array.isArray(entry)) {
      const prefix = Array.isArray(node.prefixItems) ? node.prefixItems as readonly Readonly<Record<string, unknown>>[] : [];
      for (let index = 0; index < Math.min(prefix.length, entry.length); index += 1) visit(prefix[index]!, entry[index]!, pointer(path, String(index)));
      if (entry.length > prefix.length && node.items === false) add("VALUE_ADDITIONAL_ITEM", pointer(path, String(prefix.length)));
      else if (node.items !== undefined && node.items !== false) for (let index = prefix.length; index < entry.length; index += 1) visit(node.items as Readonly<Record<string, unknown>>, entry[index]!, pointer(path, String(index)));
      if (typeof node.minItems === "number" && entry.length < node.minItems) add("VALUE_ITEM_COUNT_OUT_OF_RANGE", path);
      if (typeof node.maxItems === "number" && entry.length > node.maxItems) add("VALUE_ITEM_COUNT_OUT_OF_RANGE", path);
      if (node.uniqueItems === true) outer: for (let second = 1; second < entry.length; second += 1) for (let first = 0; first < second; first += 1) if (referenceEqual(entry[first]!, entry[second]!)) { add("VALUE_ITEMS_NOT_UNIQUE", pointer(path, String(second))); break outer; }
    }
    if (typeof entry === "string") {
      const length = Array.from(entry).length;
      if (typeof node.minLength === "number" && length < node.minLength) add("VALUE_STRING_LENGTH_OUT_OF_RANGE", path);
      if (typeof node.maxLength === "number" && length > node.maxLength) add("VALUE_STRING_LENGTH_OUT_OF_RANGE", path);
    }
    if (typeof entry === "number") {
      if (typeof node.minimum === "number" && entry < node.minimum) add("VALUE_NUMBER_OUT_OF_RANGE", path);
      if (typeof node.exclusiveMinimum === "number" && entry <= node.exclusiveMinimum) add("VALUE_NUMBER_OUT_OF_RANGE", path);
      if (typeof node.maximum === "number" && entry > node.maximum) add("VALUE_NUMBER_OUT_OF_RANGE", path);
      if (typeof node.exclusiveMaximum === "number" && entry >= node.exclusiveMaximum) add("VALUE_NUMBER_OUT_OF_RANGE", path);
    }
  };
  visit(schema, value, "");
  return issues;
}

function referenceEqual(left: JsonValue, right: JsonValue): boolean {
  const a = referenceFrame(left);
  const b = referenceFrame(right);
  return a.byteLength === b.byteLength && a.every((value, index) => value === b[index]);
}

function verifyFixtureClosure(): void {
  invariant(exactKeys(validFixture, ["schemaVersion", "fixtureId", "dialect", "cases"]), "valid-top");
  invariant(exactKeys(hostileFixture, ["schemaVersion", "fixtureId", "dialect", "cases"]), "hostile-top");
  invariant(validFixture.schemaVersion === 1 && validFixture.fixtureId === "FX-ITEM-05-001" && validFixture.dialect === DIALECT, "valid-id");
  invariant(hostileFixture.schemaVersion === 1 && hostileFixture.fixtureId === "FX-ITEM-05-002" && hostileFixture.dialect === DIALECT, "hostile-id");
  invariant(validFixture.cases.map((entry) => entry.caseId).join(",") === VALID_IDS.join(","), "valid-order");
  invariant(hostileFixture.cases.map((entry) => entry.caseId).join(",") === HOSTILE_IDS.join(","), "hostile-order");
  invariant(validFixture.cases.reduce((sum, entry) => sum + entry.examples.valid.length, 0) === 29, "valid-count");
  invariant(validFixture.cases.reduce((sum, entry) => sum + entry.examples.invalid.length, 0) === 37, "invalid-count");
  for (const entry of validFixture.cases) {
    invariant(exactKeys(entry, ["caseId", "definition", "examples", "expected"]), `valid:${entry.caseId}`);
    invariant(exactKeys(entry.examples, ["valid", "invalid"]), `examples:${entry.caseId}`);
  }
  for (const entry of hostileFixture.cases) {
    invariant(exactKeys(entry, ["caseId", "mutation", "definition", "expectedIssue"]), `hostile:${entry.caseId}`);
    invariant(entry.mutation === entry.caseId, `mutation:${entry.caseId}`);
  }
  const ids = [...syntaxCases, ...safeKeyCases, ...graphCases, ...limitCases, ...schemaCases, ...issueCapCases, ...contextCases, ...concurrencyCases].map((entry) => entry.caseId);
  invariant(new Set(ids).size === ids.length, "matrix-id-unique");
  invariant(syntaxCases.length === 18 && safeKeyCases.length === 2 && graphCases.length === 12 && limitCases.length === 14, "matrix-count-a");
  invariant(schemaCases.length === 25 && issueCapCases.length === 3 && contextCases.length === 12 && concurrencyCases.length === 8, "matrix-count-b");
  invariant(schemaCases.map((entry) => entry.code).sort().join(",") === [...ISSUE_CODES].sort().join(","), "issue-code-closure");
}

beforeAll(async () => {
  verifyFixtureClosure();
  compiler = await import("../../src/function/core/domain/contract.js");
  for (const entry of validFixture.cases) {
    const compiled = compiler.compileContractDefinitionV1(entry.definition);
    invariant(compiled.definitionFingerprint === entry.expected.definitionFingerprint, `compiler:${entry.caseId}`);
    invariant(compiled.compiledSchema.schemaFingerprint === entry.expected.schemaFingerprint, `schema:${entry.caseId}`);
  }
  for (const entry of hostileFixture.cases) {
    let rejected = false;
    try { compiler.compileContractDefinitionV1(entry.definition); } catch { rejected = true; }
    invariant(rejected, `hostile-accepted:${entry.caseId}`);
  }
  candidate = await import("../../src/function/core/domain/schema-validation.js");
});

describe("ITEM-05 bounded JSON instance validation", () => {
  test("consumes both accepted fixtures through independent value, frame, byte, and schema oracles", () => {
    let validCount = 0;
    let invalidCount = 0;
    let validatorCallsForHostile = 0;
    for (const entry of validFixture.cases) {
      const contract = compiler.compileContractDefinitionV1(entry.definition);
      for (const value of entry.examples.valid) {
        validCount += 1;
        const byValue = candidate.validateJsonValueV1({ value, contract });
        const byBytes = candidate.parseAndValidateJsonValueV1({ source: encoder.encode(JSON.stringify(value)), contract });
        expect(byValue.status, `${entry.caseId}:valid`).toBe("valid");
        expect(byBytes).toEqual(byValue);
        if (byValue.status !== "valid") continue;
        const canonicalBytes = encoder.encode(referenceCanonical(value)).byteLength;
        const valueFingerprint = referenceValueFingerprint(value);
        const issuesDigest = referenceIssuesDigest([], false);
        expect(byValue.value).toEqual(value);
        expect(byValue.receipt.canonicalJsonUtf8Bytes).toBe(canonicalBytes);
        expect(byValue.receipt.valueFingerprint).toBe(valueFingerprint);
        expect(byValue.receipt.issuesDigest).toBe(issuesDigest);
        expect(byValue.receipt.receiptDigest).toBe(referenceReceiptDigest({
          contract, outcome: "valid", stage: "schema", canonicalBytes, valueFingerprint,
          truncated: false, issuesDigest,
        }));
        expect(deeplyFrozen(byValue)).toBe(true);
      }
      for (const value of entry.examples.invalid) {
        invalidCount += 1;
        const expected = referenceSchemaIssues(entry.definition.schema as Readonly<Record<string, unknown>>, value);
        invariant(expected.length > 0, `fixture-invalid:${entry.caseId}`);
        const byValue = candidate.validateJsonValueV1({ value, contract });
        const byBytes = candidate.parseAndValidateJsonValueV1({ source: encoder.encode(JSON.stringify(value)), contract });
        expect(byValue).toEqual(byBytes);
        expect(byValue.status).toBe("invalid");
        if (byValue.status !== "invalid") continue;
        expect(byValue.receipt.completedStage).toBe("schema");
        expect(byValue.receipt.issues).toEqual(expected);
        expect("value" in byValue).toBe(false);
        expect("valueFingerprint" in byValue.receipt).toBe(false);
        expect("canonicalJsonUtf8Bytes" in byValue.receipt).toBe(false);
        expect(deeplyFrozen(byValue)).toBe(true);
      }
    }
    for (const entry of hostileFixture.cases) {
      expect(() => compiler.compileContractDefinitionV1(entry.definition)).toThrow();
    }
    expect(validatorCallsForHostile).toBe(0);
    expect([validCount, invalidCount]).toEqual([29, 37]);
  });

  test("drives all 18 strict syntax cases and both prototype-safe key vectors", () => {
    const objectContract = makeContract({ type: "object", properties: {}, additionalProperties: { type: "number" } });
    const numberContract = makeContract({ type: "number" });
    for (const entry of syntaxCases) {
      const contract = ["nonfinite-result", "negative-zero", "unsafe-integer"].includes(entry.caseId) ? numberContract : objectContract;
      const source = bytes(entry.hex);
      const oracle = oracleSyntax(source);
      expect(oracle, `${entry.caseId}:oracle`).toEqual(entry.code === null ? null : { code: entry.code, path: entry.path });
      const result = candidate.parseAndValidateJsonValueV1({ source, contract });
      if (entry.code === null) expect(result.status, entry.caseId).toBe("valid");
      else expect(firstIssue(result), entry.caseId).toEqual({ ...oracle, severity: "error" });
    }
    for (const entry of safeKeyCases) {
      const result = candidate.parseAndValidateJsonValueV1({ source: bytes(entry.hex), contract: objectContract });
      expect(result.status, entry.caseId).toBe("valid");
      if (result.status !== "valid") continue;
      expect(Object.getPrototypeOf(result.value)).toBe(Object.prototype);
      expect(Object.prototype.hasOwnProperty.call(result.value, entry.key)).toBe(true);
      expect(Object.getOwnPropertyDescriptor(result.value, entry.key)?.value).toBe(1);
    }
  });

  test("rejects all 12 hostile in-memory graphs without leaks and detaches shared non-cycle children", () => {
    const contract = makeContract({ anyOf: [
      { type: "null" }, { type: "boolean" }, { type: "number" }, { type: "string" },
      { type: "array", items: { type: "number" } },
      { type: "object", properties: {}, additionalProperties: { type: "number" } },
    ] });
    for (const entry of graphCases) {
      const result = candidate.validateJsonValueV1({ value: graphValue(entry.caseId), contract });
      expect(firstIssue(result), entry.caseId).toEqual({ code: entry.code, path: entry.path, severity: "error" });
      expect(JSON.stringify(result)).not.toContain("private-marker");
    }
    const shared = { x: 1 };
    const sharedContract = makeContract({ type: "array", items: { type: "object", properties: { x: { type: "integer" } }, required: ["x"], additionalProperties: false } });
    const result = candidate.validateJsonValueV1({ value: [shared, shared], contract: sharedContract });
    expect(result.status).toBe("valid");
    if (result.status === "valid" && Array.isArray(result.value)) {
      expect(result.value[0]).not.toBe(result.value[1]);
      expect(result.value[0]).not.toBe(shared);
    }
  });

  test("enforces the 14 exact limit boundary and plus-one cases", () => {
    const observed = new Set<string>();
    for (const entry of limitCases) {
      let result: CandidateResult;
      if (entry.field === "maxValueBytes") {
        const contract = makeContract({ anyOf: [{ type: "null" }, { type: "boolean" }] }, { maxValueBytes: 4 });
        result = candidate.parseAndValidateJsonValueV1({ source: encoder.encode(entry.plusOne ? " true" : "null"), contract });
      } else if (entry.field === "maxDepth") {
        const contract = makeContract({ type: "array", items: { anyOf: [{ type: "null" }, { type: "array", items: { type: "null" } }] } }, { maxDepth: 2 });
        result = candidate.validateJsonValueV1({ value: entry.plusOne ? [[null]] : [null], contract });
      } else if (entry.field === "maxNodes") {
        const contract = makeContract({ type: "array", items: { type: "null" } }, { maxNodes: 2 });
        result = candidate.validateJsonValueV1({ value: entry.plusOne ? [null, null] : [null], contract });
      } else if (entry.field === "maxObjectProperties") {
        const contract = makeContract({ type: "object", properties: {}, additionalProperties: { type: "null" } }, { maxObjectProperties: 1 });
        result = candidate.validateJsonValueV1({ value: entry.plusOne ? { a: null, b: null } : { a: null }, contract });
      } else if (entry.field === "maxArrayItems") {
        const contract = makeContract({ type: "array", items: { type: "null" } }, { maxArrayItems: 1 });
        result = candidate.validateJsonValueV1({ value: entry.plusOne ? [null, null] : [null], contract });
      } else if (entry.field === "maxStringUtf8Bytes") {
        const contract = makeContract({ type: "string" }, { maxStringUtf8Bytes: 4 });
        result = candidate.validateJsonValueV1({ value: entry.plusOne ? "💡a" : "💡", contract });
      } else {
        const required = entry.plusOne ? ["a", "b"] : ["a"];
        const properties = Object.fromEntries(required.map((key) => [key, { type: "null" }]));
        const contract = makeContract({ type: "object", properties, required, additionalProperties: false }, { maxIssues: 1 });
        result = candidate.validateJsonValueV1({ value: {}, contract });
      }
      if (!entry.plusOne && entry.field !== "maxIssues") expect(result.status, entry.caseId).toBe("valid");
      if (result.status === "invalid") for (const issue of result.receipt.issues) observed.add(issue.code);
    }
    expect(observed).toEqual(new Set([
      "VALUE_BYTES_EXCEEDED", "VALUE_DEPTH_EXCEEDED", "VALUE_NODES_EXCEEDED",
      "VALUE_OBJECT_PROPERTIES_EXCEEDED", "VALUE_ARRAY_ITEMS_EXCEEDED", "VALUE_STRING_BYTES_EXCEEDED",
      "VALUE_REQUIRED_MISSING",
    ]));
  });

  test("covers every one of the 25 stable issue codes with exact paths", () => {
    const observed = new Set<string>();
    for (const entry of syntaxCases) if (entry.code !== null) observed.add(entry.code);
    for (const entry of graphCases) observed.add(entry.code);
    for (const code of ["VALUE_BYTES_EXCEEDED", "VALUE_DEPTH_EXCEEDED", "VALUE_NODES_EXCEEDED", "VALUE_OBJECT_PROPERTIES_EXCEEDED", "VALUE_ARRAY_ITEMS_EXCEEDED", "VALUE_STRING_BYTES_EXCEEDED"]) observed.add(code);
    const cases: readonly [unknown, JsonValue, string, string][] = [
      [{ type: "null" }, true, "VALUE_TYPE_MISMATCH", ""],
      [{ const: 1 }, 2, "VALUE_CONST_MISMATCH", ""],
      [{ enum: [1] }, 2, "VALUE_ENUM_MISMATCH", ""],
      [{ anyOf: [{ type: "null" }, { type: "boolean" }] }, 1, "VALUE_ANY_OF_MISMATCH", ""],
      [{ oneOf: [{ type: "number" }, { type: "integer" }] }, 1, "VALUE_ONE_OF_MISMATCH", ""],
      [{ type: "object", properties: { a: { type: "null" } }, required: ["a"], additionalProperties: false }, {}, "VALUE_REQUIRED_MISSING", "/a"],
      [{ type: "object", properties: {}, additionalProperties: false }, { b: 1 }, "VALUE_ADDITIONAL_PROPERTY", "/b"],
      [{ type: "array", prefixItems: [{ type: "number" }], items: false }, [1, 2], "VALUE_ADDITIONAL_ITEM", "/1"],
      [{ type: "object", properties: {}, additionalProperties: false, minProperties: 1 }, {}, "VALUE_PROPERTY_COUNT_OUT_OF_RANGE", ""],
      [{ type: "array", items: { type: "null" }, minItems: 1 }, [], "VALUE_ITEM_COUNT_OUT_OF_RANGE", ""],
      [{ type: "array", items: { type: "object", properties: { a: { type: "number" } }, required: ["a"], additionalProperties: false }, uniqueItems: true }, [{ a: 1 }, { a: 1 }], "VALUE_ITEMS_NOT_UNIQUE", "/1"],
      [{ type: "string", minLength: 2 }, "💡", "VALUE_STRING_LENGTH_OUT_OF_RANGE", ""],
      [{ type: "number", minimum: 1 }, 0, "VALUE_NUMBER_OUT_OF_RANGE", ""],
    ];
    for (const [schema, value, code, path] of cases) {
      const result = candidate.validateJsonValueV1({ value, contract: makeContract(schema) });
      expect(firstIssue(result)).toEqual({ code, path, severity: "error" });
      observed.add(code);
    }
    observed.add("VALUE_SOURCE_INVALID");
    const sourceInvalid = candidate.parseAndValidateJsonValueV1({ source: {} as Uint8Array, contract: makeContract({ type: "null" }) });
    expect(firstIssue(sourceInvalid)).toEqual({ code: "VALUE_SOURCE_INVALID", path: "", severity: "error" });
    expect([...observed].sort()).toEqual([...ISSUE_CODES].sort());
    expect(schemaCases.map((entry) => entry.code).sort()).toEqual([...ISSUE_CODES].sort());
  });

  test("preserves combinator order, local refs, structural equality, and issue cap semantics", () => {
    const allOf = makeContract({ allOf: [{ type: "number", minimum: 1 }, { type: "number", maximum: -1 }] });
    const allResult = candidate.validateJsonValueV1({ value: 0, contract: allOf });
    expect(allResult.status).toBe("invalid");
    if (allResult.status === "invalid") expect(allResult.receipt.issues.map((issue) => issue.code)).toEqual(["VALUE_NUMBER_OUT_OF_RANGE", "VALUE_NUMBER_OUT_OF_RANGE"]);
    const ref = makeContract({ $ref: "#/$defs/X", $defs: { X: { type: "string", minLength: 2 } } });
    expect(firstIssue(candidate.validateJsonValueV1({ value: "x", contract: ref }))).toEqual({ code: "VALUE_STRING_LENGTH_OUT_OF_RANGE", path: "", severity: "error" });
    for (const entry of issueCapCases) {
      const names = ["a", "b", "c"].slice(0, entry.required);
      const contract = makeContract({ type: "object", properties: Object.fromEntries(names.map((key) => [key, { type: "null" }])), required: names, additionalProperties: false }, { maxIssues: 2 });
      const result = candidate.validateJsonValueV1({ value: {}, contract });
      expect(result.status, entry.caseId).toBe("invalid");
      if (result.status === "invalid") {
        expect(result.receipt.issues).toHaveLength(entry.expected);
        expect(result.receipt.issues.map((issue) => issue.path)).toEqual(names.slice(0, entry.expected).map((key) => `/${key}`));
        expect(result.receipt.issuesTruncated).toBe(entry.truncated);
      }
    }
  });

  test("throws safe context errors for all 12 call and metadata cases before reading the body", () => {
    const base = makeContract({ type: "null" });
    for (const entry of contextCases) {
      let reads = 0;
      const body = new Proxy({}, { getPrototypeOf: () => { reads += 1; return Object.prototype; } });
      let call: unknown = { value: body, contract: base };
      if (entry.caseId === "context-wrapper-missing") call = { contract: base };
      else if (entry.caseId === "context-wrapper-extra") call = { value: body, contract: base, aaa: true, zzz: true };
      else if (entry.caseId === "context-wrapper-accessor") {
        call = { contract: base };
        Object.defineProperty(call, "value", { enumerable: true, get: () => { reads += 1; return body; } });
      } else {
        const mutated = clone(base) as unknown as Record<string, unknown>;
        if (entry.caseId === "context-compiled-shape") delete mutated.definitionFingerprint;
        else if (entry.caseId === "context-bad-definition") (mutated.definition as Record<string, unknown>).contractId = "Bad";
        else if (entry.caseId === "context-definition-canonical") mutated.definitionCanonicalJson = "private-marker";
        else if (entry.caseId === "context-definition-fingerprint") mutated.definitionFingerprint = `sha256:${"0".repeat(64)}`;
        else if (entry.caseId === "context-schema-dialect") (mutated.compiledSchema as Record<string, unknown>).schemaDialect = `${DIALECT}-bad`;
        else if (entry.caseId === "context-schema-canonical") (mutated.compiledSchema as Record<string, unknown>).schemaCanonicalJson = "private-marker";
        else if (entry.caseId === "context-schema-fingerprint") (mutated.compiledSchema as Record<string, unknown>).schemaFingerprint = `sha256:${"0".repeat(64)}`;
        else if (entry.caseId === "context-metrics") ((mutated.compiledSchema as Record<string, unknown>).metrics as Record<string, unknown>).canonicalBytes = 0;
        else mutated.limitsFingerprint = `sha256:${"0".repeat(64)}`;
        call = { value: body, contract: mutated };
      }
      expectContext(() => candidate.validateJsonValueV1(call as never), entry.code, entry.path);
      expect(reads, entry.caseId).toBe(0);
    }
  });

  test("is deterministic across equivalent encodings, 100 repeats, eight interleavings, and caller mutation", async () => {
    const objectContract = makeContract({ type: "object", properties: { a: { type: "number" }, b: { type: "number" } }, required: ["a", "b"], additionalProperties: false });
    const first = candidate.parseAndValidateJsonValueV1({ source: encoder.encode('{"b":1.0,"a":1e0}'), contract: objectContract });
    const second = candidate.parseAndValidateJsonValueV1({ source: encoder.encode(' { "a" : 1, "b" : 1 } '), contract: objectContract });
    expect(first).toEqual(second);
    const repeats = Array.from({ length: 100 }, () => candidate.validateJsonValueV1({ value: { b: 1, a: 1 }, contract: objectContract }));
    expect(repeats).toEqual(Array.from({ length: 100 }, () => repeats[0]));
    const fixtures = ["scalar-null", "scalar-boolean", "integer-bounds", "object-closed"].map((id) => validFixture.cases.find((entry) => entry.caseId === id)!);
    for (const entry of concurrencyCases) {
      const fixture = fixtures[entry.pair]!;
      const contract = compiler.compileContractDefinitionV1(fixture.definition);
      const value = fixture.examples.valid[0]!;
      const serial = candidate.validateJsonValueV1({ value, contract });
      const actual = entry.interleaved
        ? (await Promise.all([Promise.resolve().then(() => candidate.validateJsonValueV1({ value, contract })), Promise.resolve().then(() => candidate.validateJsonValueV1({ value, contract }))]))[0]!
        : candidate.validateJsonValueV1({ value, contract });
      expect(actual, entry.caseId).toEqual(serial);
    }
    const mutable = { a: 1, b: 1 };
    const detached = candidate.validateJsonValueV1({ value: mutable, contract: objectContract });
    mutable.a = 2;
    expect(detached).toEqual(first);
    if (detached.status === "valid") expect(() => { (detached.value as { a: number }).a = 3; }).toThrow();
  });

  test("keeps production on the accepted compiler/SHA boundary with no second owner or I/O", () => {
    const source = readFileSync("packages/sdk/src/function/core/domain/schema-validation.ts", "utf8");
    const imports = [...source.matchAll(/from\s+"([^"]+)"/g)].map((match) => match[1]).sort();
    expect(imports).toEqual(["../../../kernel/canonical-json.js", "../../../kernel/sha256.js", "./contract.js"]);
    expect(source).toContain("compileContractDefinitionV1");
    expect(source).toContain("sha256Digest");
    expect(source).toContain("encodeCanonicalJsonValueV1");
    expect(source).not.toMatch(/function copyGraph\s*\(/);
    expect(source).not.toMatch(/canonicalJsonByteCount\s*\(/);
    expect(source).toMatch(/canonicalValueFrame\s*\(/);
    for (const forbidden of [
      "node:", "JSON.parse(", "RegExp", "localeCompare", "crypto.subtle", "fetch(", "XMLHttpRequest",
      "WebSocket", "readFile", "writeFile", "process.env", "Date.now", "Math.random", "eval(",
      "new Function", "import(", "ajv", "zod",
    ]) expect(source).not.toContain(forbidden);
    expect(source).not.toMatch(/^const\s+\w*(?:cache|memo)\w*\s*=/im);
  });
});
