import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { encodeCanonicalJsonValueV1 } from "../../src/kernel/canonical-json.js";

type JsonObject = { readonly [key: string]: JsonValue };
type JsonValue = null | boolean | number | string | readonly JsonValue[] | JsonObject;

type Metrics = Readonly<{
  canonicalBytes: number;
  maxDepth: number;
  nodeCount: number;
  propertyDeclarationCount: number;
  maxRefHops: number;
}>;

type ValidExpected = Readonly<{
  status: "valid";
  schemaCanonicalJson: string;
  schemaFingerprint: string;
  metrics: Metrics;
}>;

type InvalidExpected = Readonly<{
  status: "invalid";
  code: string;
  path: string;
}>;

type FixtureCase = Readonly<{
  caseId: string;
  input: Readonly<Record<string, unknown>>;
  expected: ValidExpected | InvalidExpected;
}>;

type Fixture = Readonly<{
  schemaVersion: number;
  fixtureId: string;
  dialect: string;
  cases: readonly FixtureCase[];
}>;

type Fx001Case = Readonly<{
  caseId: string;
  definition: Readonly<{
    schema: unknown;
    limits: unknown;
  }>;
  expected: Readonly<{
    schemaCanonicalJson: string;
    schemaFingerprint: string;
    metrics: Metrics;
  }>;
}>;

type CandidateModule = typeof import("../../src/kernel/compiled-schema.js");
type CompilerModule = typeof import("../../src/function/core/domain/contract.js");

const ACCEPTED_SCHEMA_ENCODING_LIMITS = Object.freeze({
  maxDepth: 256,
  maxNodes: 1_000_000,
  maxObjectProperties: 100_000,
  maxArrayItems: 100_000,
  maxStringUtf8Bytes: 8_388_608,
  maxCanonicalBytes: 262144,
});

const DIALECT = "prologue-json-schema-2020-12@1";
const FROZEN_CASE_IDS = [
  "valid-scalar-null",
  "valid-object-closed-reversed",
  "invalid-wrapper-extra",
  "invalid-wrapper-missing-schema",
  "invalid-wrapper-extra-before-missing",
  "invalid-dialect",
  "invalid-empty-canonical",
  "invalid-uppercase-digest",
  "invalid-metrics-range-max-depth",
  "invalid-metrics-extra-before-missing",
  "invalid-canonical-tamper-hash-text",
  "invalid-metrics-canonical-bytes",
  "invalid-fingerprint-tamper",
] as const;
const COMPILER_CASE_IDS = ["scalar-null", "object-closed"] as const;
const METRICS_KEYS = [
  "canonicalBytes",
  "maxDepth",
  "nodeCount",
  "propertyDeclarationCount",
  "maxRefHops",
] as const;
const utf8 = new TextEncoder();
const utf8Fatal = () => new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/fixtures/item-05/compiled-schema-v1.json", "utf8"),
) as Fixture;
const fx001 = JSON.parse(
  readFileSync("packages/sdk/test/fixtures/item-05/contracts-valid-v1.json", "utf8"),
) as Readonly<{ cases: readonly Fx001Case[] }>;

let candidate: CandidateModule;
const compilerOutputs: Array<Readonly<{
  caseId: (typeof COMPILER_CASE_IDS)[number];
  compiled: ReturnType<CompilerModule["compileJsonSchemaV1"]>;
  expected: Fx001Case["expected"];
}>> = [];

function invariant(condition: unknown, label: string): asserts condition {
  if (!condition) throw new Error(`ORACLE_INVALID:${label}`);
}

function exactKeys(value: unknown, keys: readonly string[]): boolean {
  return value !== null
    && typeof value === "object"
    && !Array.isArray(value)
    && Object.keys(value).sort().join(",") === [...keys].sort().join(",");
}

function isValidExpected(expected: ValidExpected | InvalidExpected): expected is ValidExpected {
  return expected.status === "valid";
}

function frame(bytes: Uint8Array): Uint8Array {
  const output = new Uint8Array(bytes.byteLength + 4);
  new DataView(output.buffer, output.byteOffset, output.byteLength).setUint32(0, bytes.byteLength, false);
  output.set(bytes, 4);
  return output;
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

function fingerprintFromEncoderBytes(canonicalBytes: Uint8Array): string {
  return `sha256:${createHash("sha256").update(concatenate([
    utf8.encode("prologue-json-schema-2020-12-v1\0"),
    frame(utf8.encode(DIALECT)),
    frame(canonicalBytes),
  ])).digest("hex")}`;
}

function encodeSchema(schema: unknown): ReturnType<typeof encodeCanonicalJsonValueV1> {
  return encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: schema,
    limits: ACCEPTED_SCHEMA_ENCODING_LIMITS,
  });
}

function deeplyFrozen(value: unknown, visited = new Set<object>()): boolean {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return true;
  if (visited.has(value)) return true;
  visited.add(value);
  if (!Object.isFrozen(value)) return false;
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor !== undefined && "value" in descriptor && !deeplyFrozen(descriptor.value, visited)) {
      return false;
    }
  }
  return true;
}

function freezeTree(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) freezeTree(record[key]);
  return Object.freeze(record);
}

function verifyFixtureOracle(): void {
  invariant(exactKeys(fixture, ["schemaVersion", "fixtureId", "dialect", "cases"]), "fixture-root");
  invariant(fixture.schemaVersion === 1, "schemaVersion");
  invariant(fixture.fixtureId === "FX-ITEM-05-017", "fixtureId");
  invariant(fixture.dialect === DIALECT, "dialect");
  invariant(Array.isArray(fixture.cases) && fixture.cases.length === FROZEN_CASE_IDS.length, "cases");
  invariant(fixture.cases.map((entry) => entry.caseId).join(",") === FROZEN_CASE_IDS.join(","), "case-order");

  const seen = new Set<string>();
  for (const entry of fixture.cases) {
    invariant(exactKeys(entry, ["caseId", "input", "expected"]), `case:${entry.caseId}`);
    invariant(typeof entry.caseId === "string" && entry.caseId.length > 0, `caseId:${entry.caseId}`);
    invariant(!seen.has(entry.caseId), `dup:${entry.caseId}`);
    seen.add(entry.caseId);
    invariant(entry.input !== null && typeof entry.input === "object" && !Array.isArray(entry.input), `input:${entry.caseId}`);

    const schema = Object.prototype.hasOwnProperty.call(entry.input, "schema")
      ? entry.input.schema
      : undefined;
    const encoded = schema === undefined ? undefined : encodeSchema(schema);

    if (isValidExpected(entry.expected)) {
      invariant(
        exactKeys(entry.expected, ["status", "schemaCanonicalJson", "schemaFingerprint", "metrics"]),
        `valid-expected:${entry.caseId}`,
      );
      invariant(exactKeys(entry.expected.metrics, METRICS_KEYS), `metrics:${entry.caseId}`);
      invariant(encoded !== undefined, `valid-schema:${entry.caseId}`);
      invariant(encoded.status === "valid", `encoder-valid:${entry.caseId}`);
      if (encoded.status !== "valid") continue;
      const decoded = utf8Fatal().decode(encoded.bytes);
      invariant(decoded === entry.expected.schemaCanonicalJson, `encoder-text:${entry.caseId}`);
      invariant(
        fingerprintFromEncoderBytes(encoded.bytes) === entry.expected.schemaFingerprint,
        `encoder-digest:${entry.caseId}`,
      );
    } else {
      invariant(exactKeys(entry.expected, ["status", "code", "path"]), `invalid-expected:${entry.caseId}`);
      invariant(entry.expected.code.startsWith("COMPILED_SCHEMA_"), `code:${entry.caseId}`);
      if (
        entry.expected.code === "COMPILED_SCHEMA_CANONICAL_MISMATCH"
        && entry.expected.path === "/schemaCanonicalJson"
      ) {
        invariant(encoded !== undefined && encoded.status === "valid", `tamper-encode:${entry.caseId}`);
        if (encoded === undefined || encoded.status !== "valid") continue;
        const claimedText = entry.input.schemaCanonicalJson;
        invariant(typeof claimedText === "string", `tamper-claimed-text:${entry.caseId}`);
        invariant(utf8Fatal().decode(encoded.bytes) !== claimedText, `tamper-text:${entry.caseId}`);
        invariant(
          fingerprintFromEncoderBytes(utf8.encode(claimedText)) === entry.input.schemaFingerprint,
          `tamper-hash-text:${entry.caseId}`,
        );
      }
    }
  }
}

beforeAll(async () => {
  verifyFixtureOracle();
  const compiler = await import("../../src/function/core/domain/contract.js");
  for (const caseId of COMPILER_CASE_IDS) {
    const entry = fx001.cases.find((item) => item.caseId === caseId);
    invariant(entry !== undefined, `fx001:${caseId}`);
    compilerOutputs.push({
      caseId,
      compiled: compiler.compileJsonSchemaV1({
        schemaDialect: DIALECT,
        schema: entry.definition.schema as never,
        limits: entry.definition.limits as never,
      }),
      expected: entry.expected,
    });
  }
  candidate = await import("../../src/kernel/compiled-schema.js");
});

describe("ITEM-05 compiled schema output provenance kernel", () => {
  test("matches the independent encoder-bytes fixture oracle", () => {
    for (const entry of fixture.cases) {
      const result = candidate.validateCompiledJsonSchemaOutputV1(entry.input);
      if (isValidExpected(entry.expected)) {
        expect(result.status, entry.caseId).toBe("valid");
        if (result.status !== "valid") continue;
        expect(result.schema.schemaCanonicalJson, entry.caseId).toBe(entry.expected.schemaCanonicalJson);
        expect(result.schema.schemaFingerprint, entry.caseId).toBe(entry.expected.schemaFingerprint);
        expect(result.schema.metrics, entry.caseId).toEqual(entry.expected.metrics);
        expect("issue" in result, entry.caseId).toBe(false);
        expect(Object.isFrozen(result), entry.caseId).toBe(true);
        expect(deeplyFrozen(result.schema), entry.caseId).toBe(true);
        expect(result.schema, entry.caseId).not.toBe(entry.input);
        expect(result.schema.metrics, entry.caseId).not.toBe(entry.input.metrics);
        expect(result.schema.schema, entry.caseId).not.toBe(entry.input.schema);
      } else {
        expect(result.status, entry.caseId).toBe("invalid");
        if (result.status !== "invalid") continue;
        expect(result.issue, entry.caseId).toEqual({
          code: entry.expected.code,
          path: entry.expected.path,
        });
        expect("schema" in result, entry.caseId).toBe(false);
        expect(Object.isFrozen(result), entry.caseId).toBe(true);
        expect(Object.isFrozen(result.issue), entry.caseId).toBe(true);
      }
    }
  });

  test("accepts a frozen enumerable data-descriptor compiled wrapper", () => {
    const source = fixture.cases[0];
    invariant(source !== undefined && isValidExpected(source.expected), "frozen-source");
    const frozen = freezeTree(JSON.parse(JSON.stringify(source.input)));
    const result = candidate.validateCompiledJsonSchemaOutputV1(frozen);
    expect(result.status).toBe("valid");
    if (result.status === "valid") {
      expect(result.schema.schemaFingerprint).toBe(source.expected.schemaFingerprint);
    }
  });

  test("does not invoke getters and does not throw for hostile descriptors", () => {
    let wrapperReads = 0;
    const accessorWrapper: Record<string, unknown> = {
      schemaDialect: DIALECT,
      schemaCanonicalJson: "{\"type\":\"null\"}",
      schemaFingerprint: "sha256:d33065313215bf54aa37c36d7fc9ad239af26289fa7576da7958ca6d89ae6ac9",
      metrics: {
        canonicalBytes: 15,
        maxDepth: 1,
        nodeCount: 1,
        propertyDeclarationCount: 0,
        maxRefHops: 0,
      },
    };
    Object.defineProperty(accessorWrapper, "schema", {
      enumerable: true,
      get: () => {
        wrapperReads += 1;
        return { type: "null" };
      },
    });
    const accessorResult = candidate.validateCompiledJsonSchemaOutputV1(accessorWrapper);
    expect(wrapperReads).toBe(0);
    expect(accessorResult.status).toBe("invalid");
    if (accessorResult.status === "invalid") {
      expect(accessorResult.issue).toEqual({
        code: "COMPILED_SCHEMA_SHAPE_INVALID",
        path: "/schema",
      });
    }

    let metricsReads = 0;
    const metricsAccessor = {
      schemaDialect: DIALECT,
      schema: { type: "null" },
      schemaCanonicalJson: "{\"type\":\"null\"}",
      schemaFingerprint: "sha256:d33065313215bf54aa37c36d7fc9ad239af26289fa7576da7958ca6d89ae6ac9",
      metrics: {},
    };
    Object.defineProperty(metricsAccessor.metrics, "canonicalBytes", {
      enumerable: true,
      get: () => {
        metricsReads += 1;
        return 15;
      },
    });
    const metricsResult = candidate.validateCompiledJsonSchemaOutputV1(metricsAccessor);
    expect(metricsReads).toBe(0);
    expect(metricsResult.status).toBe("invalid");
    if (metricsResult.status === "invalid") {
      expect(metricsResult.issue.code).toBe("COMPILED_SCHEMA_METRICS_INVALID");
    }

    const throwing = new Proxy({}, {
      getPrototypeOf: () => {
        throw new Error("private-marker-trap");
      },
    });
    expect(() => candidate.validateCompiledJsonSchemaOutputV1(throwing)).not.toThrow();
    const thrown = candidate.validateCompiledJsonSchemaOutputV1(throwing);
    expect(thrown.status).toBe("invalid");
    if (thrown.status === "invalid") {
      expect(thrown.issue).toEqual({ code: "COMPILED_SCHEMA_SHAPE_INVALID", path: "" });
    }
    expect(JSON.stringify(thrown)).not.toContain("private-marker");

    const revocable = Proxy.revocable({
      schemaDialect: DIALECT,
      schema: { type: "null" },
      schemaCanonicalJson: "{\"type\":\"null\"}",
      schemaFingerprint: "sha256:d33065313215bf54aa37c36d7fc9ad239af26289fa7576da7958ca6d89ae6ac9",
      metrics: {
        canonicalBytes: 15,
        maxDepth: 1,
        nodeCount: 1,
        propertyDeclarationCount: 0,
        maxRefHops: 0,
      },
    }, {});
    revocable.revoke();
    expect(() => candidate.validateCompiledJsonSchemaOutputV1(revocable.proxy)).not.toThrow();
    const revoked = candidate.validateCompiledJsonSchemaOutputV1(revocable.proxy);
    expect(revoked.status).toBe("invalid");
    if (revoked.status === "invalid") {
      expect(revoked.issue.code).toBe("COMPILED_SCHEMA_SHAPE_INVALID");
    }
  });

  test("rejects non-object schema, symbols, and other closed-shape failures", () => {
    const base = {
      schemaDialect: DIALECT,
      schemaCanonicalJson: "{\"type\":\"null\"}",
      schemaFingerprint: "sha256:d33065313215bf54aa37c36d7fc9ad239af26289fa7576da7958ca6d89ae6ac9",
      metrics: {
        canonicalBytes: 15,
        maxDepth: 1,
        nodeCount: 1,
        propertyDeclarationCount: 0,
        maxRefHops: 0,
      },
    };
    const locals: readonly [string, unknown, string, string][] = [
      ["null-schema", { ...base, schema: null }, "COMPILED_SCHEMA_SHAPE_INVALID", "/schema"],
      ["array-schema", { ...base, schema: [] }, "COMPILED_SCHEMA_SHAPE_INVALID", "/schema"],
      ["string-schema", { ...base, schema: "x" }, "COMPILED_SCHEMA_SHAPE_INVALID", "/schema"],
      ["symbol-key", { ...base, schema: { type: "null" }, [Symbol("private-marker")]: true }, "COMPILED_SCHEMA_SHAPE_INVALID", ""],
      ["null-prototype", Object.assign(Object.create(null), { ...base, schema: { type: "null" } }), "COMPILED_SCHEMA_SHAPE_INVALID", ""],
      ["metrics-array", { ...base, schema: { type: "null" }, metrics: [1] }, "COMPILED_SCHEMA_METRICS_INVALID", "/metrics"],
      ["dialect-number", { ...base, schema: { type: "null" }, schemaDialect: 1 }, "COMPILED_SCHEMA_SHAPE_INVALID", "/schemaDialect"],
      ["surrogate-schema", { ...base, schema: { type: "\uD800" } }, "COMPILED_SCHEMA_SHAPE_INVALID", "/schema/type"],
    ];
    for (const [label, input, code, path] of locals) {
      expect(() => candidate.validateCompiledJsonSchemaOutputV1(input), label).not.toThrow();
      const result = candidate.validateCompiledJsonSchemaOutputV1(input);
      expect(result.status, label).toBe("invalid");
      if (result.status === "invalid") expect(result.issue, label).toEqual({ code, path });
      expect("schema" in result, label).toBe(false);
      expect(JSON.stringify(result), label).not.toContain("private-marker");
    }
  });

  test("accepts compileJsonSchemaV1 representative outputs without changing fingerprints", () => {
    expect(compilerOutputs).toHaveLength(COMPILER_CASE_IDS.length);
    for (const entry of compilerOutputs) {
      expect(entry.compiled.schemaCanonicalJson, entry.caseId).toBe(entry.expected.schemaCanonicalJson);
      expect(entry.compiled.schemaFingerprint, entry.caseId).toBe(entry.expected.schemaFingerprint);
      const result = candidate.validateCompiledJsonSchemaOutputV1(entry.compiled);
      expect(result.status, entry.caseId).toBe("valid");
      if (result.status !== "valid") continue;
      expect(result.schema.schemaCanonicalJson, entry.caseId).toBe(entry.expected.schemaCanonicalJson);
      expect(result.schema.schemaFingerprint, entry.caseId).toBe(entry.expected.schemaFingerprint);
      expect(result.schema.metrics.canonicalBytes, entry.caseId).toBe(entry.compiled.metrics.canonicalBytes);
      expect(result.schema.metrics, entry.caseId).toEqual(entry.compiled.metrics);
      expect(result.schema, entry.caseId).not.toBe(entry.compiled);
      expect(result.schema.schema, entry.caseId).not.toBe(entry.compiled.schema);
      expect(result.schema.metrics, entry.caseId).not.toBe(entry.compiled.metrics);
      expect(deeplyFrozen(result.schema), entry.caseId).toBe(true);
    }
  });

  test("isolates caller mutation and repeats the same input byte-identically", () => {
    const source = fixture.cases[0];
    invariant(source !== undefined && isValidExpected(source.expected), "repeat-source");
    const firstInput = JSON.parse(JSON.stringify(source.input)) as Record<string, unknown>;
    const first = candidate.validateCompiledJsonSchemaOutputV1(firstInput);
    const second = candidate.validateCompiledJsonSchemaOutputV1(firstInput);
    expect(first.status).toBe("valid");
    expect(second.status).toBe("valid");
    if (first.status !== "valid" || second.status !== "valid") return;
    expect(first.schema.schemaCanonicalJson).toBe(second.schema.schemaCanonicalJson);
    expect(first.schema.schemaFingerprint).toBe(second.schema.schemaFingerprint);
    expect(first.schema).not.toBe(second.schema);
    firstInput.schemaCanonicalJson = "{\"type\":\"boolean\"}";
    expect(first.schema.schemaCanonicalJson).toBe(source.expected.schemaCanonicalJson);
    expect(() => {
      (first.schema as { schemaCanonicalJson: string }).schemaCanonicalJson = "mutated";
    }).toThrow();
  });

  test("keeps the kernel source on the closed encoder and digest boundary", () => {
    const source = readFileSync("packages/sdk/src/kernel/compiled-schema.ts", "utf8");
    const imports = [...source.matchAll(/from\s+"([^"]+)"/g)].map((match) => match[1]).sort();
    expect(imports).toEqual(["./canonical-json.js", "./contract-schema.js", "./sha256.js"]);
    expect(source).toContain("export function validateCompiledJsonSchemaOutputV1");
    expect(source).toContain("encodeCanonicalJsonValueV1");
    expect(source).toContain("sha256Digest");
    expect(source).toContain("prologue-json-schema-2020-12-v1");
    expect(source).not.toMatch(/compileJsonSchemaV1|function\/domain|parseCompiledJsonSchema/);
    for (const forbidden of [
      "node:",
      "localeCompare",
      "JSON.parse(",
      "JSON.stringify",
      "crypto.subtle",
      "fetch(",
      "readFile",
      "writeFile",
      "process.env",
      "Date.now",
      "Math.random",
      "eval(",
      "new Function",
    ]) expect(source).not.toContain(forbidden);
  });
});
