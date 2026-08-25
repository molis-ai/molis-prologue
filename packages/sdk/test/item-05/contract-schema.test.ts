import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";

interface JsonObject {
  readonly [key: string]: JsonValue;
}
type JsonValue = null | boolean | number | string | readonly JsonValue[] | JsonObject;

type ExpectedIssue = Readonly<{ code: string; path: string }>;

type ValidFixture = Readonly<{
  schemaVersion: number;
  fixtureId: string;
  dialect: string;
  cases: readonly (Readonly<{
    caseId: string;
    definition: Readonly<Record<string, unknown>>;
    examples: Readonly<{ valid: readonly JsonValue[]; invalid: readonly JsonValue[] }>;
    expected: Readonly<{
      schemaCanonicalJson: string;
      schemaFingerprint: string;
      limitsFingerprint: string;
      definitionCanonicalJson: string;
      definitionFingerprint: string;
      metrics: Readonly<{
        canonicalBytes: number;
        maxDepth: number;
        nodeCount: number;
        propertyDeclarationCount: number;
        maxRefHops: number;
      }>;
    }>;
  }>)[];
}>;

type HostileFixture = Readonly<{
  schemaVersion: number;
  fixtureId: string;
  dialect: string;
  cases: readonly (Readonly<{
    caseId: string;
    mutation: string;
    definition: unknown;
    expectedIssue: ExpectedIssue;
  }>)[];
}>;

type CandidateModule = typeof import("../../src/function/core/domain/contract.js");

const DIALECT = "prologue-json-schema-2020-12@1";
const VALID_CASE_IDS = [
  "scalar-null",
  "scalar-boolean",
  "integer-bounds",
  "number-exclusive-bounds",
  "string-unicode-bounds",
  "object-closed",
  "object-typed-additional",
  "array-homogeneous",
  "array-closed-tuple",
  "const-value",
  "enum-values",
  "all-of",
  "any-of-nullable",
  "one-of-tagged",
  "local-def-ref",
  "semantic-validator",
] as const;
const HOSTILE_CASE_IDS = [
  "definition-extra-key",
  "contract-id-invalid",
  "direction-invalid",
  "dialect-invalid",
  "attachment-descriptor-invalid",
  "limits-shape-invalid",
  "limits-range-invalid",
  "schema-not-object",
  "schema-empty",
  "keyword-unknown",
  "keyword-regex",
  "keyword-format",
  "ref-remote",
  "ref-missing",
  "ref-cycle-self",
  "ref-cycle-mutual",
  "ref-sibling",
  "defs-nested",
  "object-open",
  "required-duplicate",
  "array-open",
  "combinator-invalid",
  "numeric-range-invalid",
  "enum-duplicate",
  "schema-bytes-exceeded",
  "schema-depth-exceeded",
  "schema-nodes-exceeded",
  "schema-properties-exceeded",
  "const-value-limit-exceeded",
  "ref-hops-exceeded",
  "precedence-contract",
  "precedence-schema",
  "precedence-reference",
  "precedence-limit",
] as const;
const ISSUE_CODES = [
  "CONTRACT_SHAPE_INVALID",
  "CONTRACT_ID_INVALID",
  "CONTRACT_DIRECTION_INVALID",
  "CONTRACT_DIALECT_UNSUPPORTED",
  "CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID",
  "CONTRACT_LIMIT_INVALID",
  "SCHEMA_SHAPE_INVALID",
  "SCHEMA_UNSUPPORTED_KEYWORD",
  "SCHEMA_KEYWORD_INVALID",
  "SCHEMA_CONSTRAINT_INVALID",
  "SCHEMA_REFERENCE_INVALID",
  "SCHEMA_REFERENCE_MISSING",
  "SCHEMA_REFERENCE_CYCLE",
  "SCHEMA_LIMIT_EXCEEDED",
] as const;

const validFixture = JSON.parse(
  readFileSync("packages/sdk/test/fixtures/item-05/contracts-valid-v1.json", "utf8"),
) as ValidFixture;
const hostileFixture = JSON.parse(
  readFileSync("packages/sdk/test/fixtures/item-05/contracts-hostile-v1.json", "utf8"),
) as HostileFixture;
const encoder = new TextEncoder();

let candidate: CandidateModule;

function invariant(condition: unknown, label: string): asserts condition {
  if (!condition) {
    throw new Error(`FIXTURE_ORACLE_INVALID:${label}`);
  }
}

function exactKeys(value: unknown, keys: readonly string[]): boolean {
  return value !== null
    && typeof value === "object"
    && !Array.isArray(value)
    && Object.keys(value).sort().join(",") === [...keys].sort().join(",");
}

function encode(value: string): Uint8Array {
  return encoder.encode(value);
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

function referenceDigest(parts: readonly Uint8Array[]): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(concatenate(parts)).digest("hex")}`;
}

function referenceCanonicalJson(value: JsonValue): string {
  if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(referenceCanonicalJson).join(",")}]`;
  }
  const record = value as JsonObject;
  const entries = Object.keys(record)
    .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))
    .map((key) => `${JSON.stringify(key)}:${referenceCanonicalJson(record[key]!)}`);
  return `{${entries.join(",")}}`;
}

function schemaChildren(node: Readonly<Record<string, unknown>>): readonly Readonly<Record<string, unknown>>[] {
  const output: Readonly<Record<string, unknown>>[] = [];
  const defs = node.$defs;
  if (defs !== null && typeof defs === "object" && !Array.isArray(defs)) {
    for (const key of Object.keys(defs).sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))) {
      output.push((defs as Readonly<Record<string, Readonly<Record<string, unknown>>>>)[key] as Readonly<Record<string, unknown>>);
    }
  }
  for (const keyword of ["allOf", "anyOf", "oneOf"] as const) {
    const values = node[keyword];
    if (Array.isArray(values)) {
      output.push(...values as readonly Readonly<Record<string, unknown>>[]);
    }
  }
  const properties = node.properties;
  if (properties !== null && typeof properties === "object" && !Array.isArray(properties)) {
    for (const key of Object.keys(properties).sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))) {
      output.push((properties as Readonly<Record<string, Readonly<Record<string, unknown>>>>)[key] as Readonly<Record<string, unknown>>);
    }
  }
  if (node.additionalProperties !== null && typeof node.additionalProperties === "object" && !Array.isArray(node.additionalProperties)) {
    output.push(node.additionalProperties as Readonly<Record<string, unknown>>);
  }
  if (Array.isArray(node.prefixItems)) {
    output.push(...node.prefixItems as readonly Readonly<Record<string, unknown>>[]);
  }
  if (node.items !== null && typeof node.items === "object" && !Array.isArray(node.items)) {
    output.push(node.items as Readonly<Record<string, unknown>>);
  }
  return output;
}

function referenceMetrics(schema: Readonly<Record<string, unknown>>): Readonly<{
  canonicalBytes: number;
  maxDepth: number;
  nodeCount: number;
  propertyDeclarationCount: number;
  maxRefHops: number;
}> {
  let maxDepth = 0;
  let nodeCount = 0;
  let propertyDeclarationCount = 0;
  const visit = (node: Readonly<Record<string, unknown>>, depth: number): void => {
    nodeCount += 1;
    maxDepth = Math.max(maxDepth, depth);
    const properties = node.properties;
    if (properties !== null && typeof properties === "object" && !Array.isArray(properties)) {
      propertyDeclarationCount += Object.keys(properties).length;
    }
    for (const child of schemaChildren(node)) {
      visit(child, depth + 1);
    }
  };
  visit(schema, 1);
  const definitions = (schema.$defs ?? {}) as Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  const hopCount = (node: Readonly<Record<string, unknown>>, visited: ReadonlySet<string> = new Set()): number => {
    const reference = node.$ref;
    if (typeof reference !== "string") return 0;
    const name = reference.slice("#/$defs/".length);
    if (visited.has(name)) return 0;
    const target = definitions[name];
    return target === undefined ? 0 : 1 + hopCount(target, new Set([...visited, name]));
  };
  let maxRefHops = 0;
  const scanRefs = (node: Readonly<Record<string, unknown>>): void => {
    maxRefHops = Math.max(maxRefHops, hopCount(node));
    for (const child of schemaChildren(node)) scanRefs(child);
  };
  scanRefs(schema);
  return {
    canonicalBytes: encode(referenceCanonicalJson(schema as JsonValue)).byteLength,
    maxDepth,
    nodeCount,
    propertyDeclarationCount,
    maxRefHops,
  };
}

function referenceExpected(definition: Readonly<Record<string, unknown>>): ValidFixture["cases"][number]["expected"] {
  const schema = definition.schema as Readonly<Record<string, unknown>>;
  const limits = definition.limits as JsonValue;
  const schemaCanonicalJson = referenceCanonicalJson(schema as JsonValue);
  const limitsCanonicalJson = referenceCanonicalJson(limits);
  const definitionCanonicalJson = referenceCanonicalJson({
    contractId: definition.contractId as string,
    direction: definition.direction as string,
    limits,
    schema: schema as JsonValue,
    schemaDialect: definition.schemaDialect as string,
    semanticValidator: (definition.semanticValidator ?? null) as JsonValue,
  });
  return {
    schemaCanonicalJson,
    schemaFingerprint: referenceDigest([
      encode("prologue-json-schema-2020-12-v1\0"),
      frame(encode(DIALECT)),
      frame(encode(schemaCanonicalJson)),
    ]),
    limitsFingerprint: referenceDigest([encode("prologue-contract-limits-v1\0"), frame(encode(limitsCanonicalJson))]),
    definitionCanonicalJson,
    definitionFingerprint: referenceDigest([encode("prologue-contract-definition-v1\0"), frame(encode(definitionCanonicalJson))]),
    metrics: referenceMetrics(schema),
  };
}

function deeplyFrozen(value: unknown, visited = new Set<object>()): boolean {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return true;
  if (visited.has(value)) return true;
  visited.add(value);
  if (!Object.isFrozen(value)) return false;
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor !== undefined && "value" in descriptor && !deeplyFrozen(descriptor.value, visited)) return false;
  }
  return true;
}

function reverseObjectOrder(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(reverseObjectOrder);
  if (value !== null && typeof value === "object") {
    const record = value as JsonObject;
    const clone: Record<string, JsonValue> = {};
    for (const key of Object.keys(record).reverse()) clone[key] = reverseObjectOrder(record[key]!);
    return clone;
  }
  return value;
}

function expectIssue(action: () => unknown, expected: ExpectedIssue): void {
  let thrown: unknown;
  try {
    action();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(Error);
  const error = thrown as Error & Readonly<Record<string, unknown>>;
  expect(error.message).toBe("CONTRACT_INVALID");
  expect(error.stack).toBeUndefined();
  expect(Object.keys(error).sort()).toEqual(["code", "issueRefs", "recovery", "retry"]);
  expect(error.code).toBe("CONTRACT_INVALID");
  expect(error.retry).toBe("never");
  expect(error.recovery).toBe("fix_input");
  expect(error.issueRefs).toEqual([expected]);
  expect(Object.isFrozen(error)).toBe(true);
  expect(deeplyFrozen(error.issueRefs)).toBe(true);
  expect(JSON.stringify(error)).not.toContain("private-marker");
}

function verifyFixtureClosure(): void {
  const fixtures: readonly [unknown, string, readonly string[]][] = [
    [validFixture, "FX-ITEM-05-001", VALID_CASE_IDS],
    [hostileFixture, "FX-ITEM-05-002", HOSTILE_CASE_IDS],
  ];
  for (const [fixture, fixtureId, caseIds] of fixtures) {
    invariant(exactKeys(fixture, ["schemaVersion", "fixtureId", "dialect", "cases"]), fixtureId);
    const parsed = fixture as Readonly<{ schemaVersion: unknown; fixtureId: unknown; dialect: unknown; cases: unknown }>;
    invariant(parsed.schemaVersion === 1 && parsed.fixtureId === fixtureId && parsed.dialect === DIALECT && Array.isArray(parsed.cases), fixtureId);
    invariant(parsed.cases.map((entry) => (entry as { caseId?: unknown }).caseId).join(",") === caseIds.join(","), `${fixtureId}:order`);
  }
  for (const entry of validFixture.cases) {
    invariant(exactKeys(entry, ["caseId", "definition", "examples", "expected"]), `valid:${entry.caseId}`);
    invariant(exactKeys(entry.examples, ["valid", "invalid"]) && entry.examples.valid.length > 0 && entry.examples.invalid.length > 0, `examples:${entry.caseId}`);
    invariant(exactKeys(entry.expected, ["schemaCanonicalJson", "schemaFingerprint", "limitsFingerprint", "definitionCanonicalJson", "definitionFingerprint", "metrics"]), `expected:${entry.caseId}`);
    invariant(exactKeys(entry.expected.metrics, ["canonicalBytes", "maxDepth", "nodeCount", "propertyDeclarationCount", "maxRefHops"]), `metrics:${entry.caseId}`);
    invariant(/^sha256:[a-f0-9]{64}$/.test(entry.expected.schemaFingerprint), `schema-digest:${entry.caseId}`);
    invariant(/^sha256:[a-f0-9]{64}$/.test(entry.expected.limitsFingerprint), `limits-digest:${entry.caseId}`);
    invariant(/^sha256:[a-f0-9]{64}$/.test(entry.expected.definitionFingerprint), `definition-digest:${entry.caseId}`);
    invariant(JSON.stringify(entry.expected) === JSON.stringify(referenceExpected(entry.definition)), `literal-oracle:${entry.caseId}`);
  }
  for (const entry of hostileFixture.cases) {
    invariant(exactKeys(entry, ["caseId", "mutation", "definition", "expectedIssue"]), `hostile:${entry.caseId}`);
    invariant(entry.mutation === entry.caseId && exactKeys(entry.expectedIssue, ["code", "path"]), `hostile-shape:${entry.caseId}`);
  }
  invariant(!/bearer|authorization|secret|tokenValue|prompt|responseBody|endpoint|\\\\Users\\\\/i.test(JSON.stringify([validFixture, hostileFixture])), "sensitive-markers");
}

beforeAll(async () => {
  verifyFixtureClosure();
  candidate = await import("../../src/function/core/domain/contract.js");
});

describe("ITEM-05 contract schema compiler", () => {
  test("matches the independent literal canonical and SHA-256 oracle", () => {
    for (const entry of validFixture.cases) {
      const compiled = candidate.compileContractDefinitionV1(entry.definition);
      expect(compiled.compiledSchema.schemaCanonicalJson).toBe(entry.expected.schemaCanonicalJson);
      expect(compiled.compiledSchema.schemaFingerprint).toBe(entry.expected.schemaFingerprint);
      expect(compiled.limitsFingerprint).toBe(entry.expected.limitsFingerprint);
      expect(compiled.definitionCanonicalJson).toBe(entry.expected.definitionCanonicalJson);
      expect(compiled.definitionFingerprint).toBe(entry.expected.definitionFingerprint);
      expect(compiled.compiledSchema.metrics).toEqual(entry.expected.metrics);
      expect(compiled.definition).toEqual(entry.definition);
      expect(compiled.compiledSchema.schema).toEqual(entry.definition.schema);
      expect(deeplyFrozen(compiled)).toBe(true);
      const standalone = candidate.compileJsonSchemaV1({
        schemaDialect: DIALECT,
        schema: entry.definition.schema as never,
        limits: entry.definition.limits as never,
      });
      expect(standalone).toEqual(compiled.compiledSchema);
    }
  });

  test("rejects every hostile fixture with exactly one stable issue", () => {
    const observed = new Set<string>();
    for (const entry of hostileFixture.cases) {
      expectIssue(() => candidate.compileContractDefinitionV1(entry.definition), entry.expectedIssue);
      observed.add(entry.expectedIssue.code);
    }
    expect([...observed].sort()).toEqual([...ISSUE_CODES].sort());
  });

  test("is deterministic across insertion order, repeats, concurrent calls, and caller mutation", async () => {
    const fixture = validFixture.cases.find((entry) => entry.caseId === "one-of-tagged");
    invariant(fixture !== undefined, "missing-one-of-tagged");
    const reversed = reverseObjectOrder(fixture.definition as JsonValue);
    const first = candidate.compileContractDefinitionV1(fixture.definition);
    const reordered = candidate.compileContractDefinitionV1(reversed);
    expect(reordered).toEqual(first);
    const repeated = Array.from({ length: 100 }, () => candidate.compileContractDefinitionV1(fixture.definition));
    expect(repeated).toEqual(Array.from({ length: 100 }, () => first));
    const concurrent = await Promise.all(validFixture.cases.map(async (entry) => candidate.compileContractDefinitionV1(entry.definition)));
    expect(concurrent.map((entry) => entry.definitionFingerprint)).toEqual(validFixture.cases.map((entry) => entry.expected.definitionFingerprint));

    const mutable = JSON.parse(JSON.stringify(fixture.definition)) as Record<string, unknown>;
    const frozen = candidate.compileContractDefinitionV1(mutable);
    (mutable.schema as Record<string, unknown>).oneOf = [{ type: "string" }];
    const recompiled = candidate.compileContractDefinitionV1(mutable);
    expect(frozen.definitionFingerprint).not.toBe(recompiled.definitionFingerprint);
    expect(frozen.definition.schema).toEqual(fixture.definition.schema);
    expect(() => {
      (frozen.definition.schema as { type?: string }).type = "string";
    }).toThrow();
  });

  test("separates schema, limits, and descriptor identities", () => {
    const base = validFixture.cases.find((entry) => entry.caseId === "semantic-validator");
    invariant(base !== undefined, "missing-semantic-validator");
    const schemaChange = JSON.parse(JSON.stringify(base.definition)) as Record<string, unknown>;
    (schemaChange.schema as Record<string, unknown>).maxLength = 15;
    const limitChange = JSON.parse(JSON.stringify(base.definition)) as Record<string, unknown>;
    (limitChange.limits as Record<string, unknown>).maxIssues = 31;
    const descriptorChange = JSON.parse(JSON.stringify(base.definition)) as Record<string, unknown>;
    (descriptorChange.semanticValidator as Record<string, unknown>).version = "1.0.1";
    const original = candidate.compileContractDefinitionV1(base.definition);
    const schemaCompiled = candidate.compileContractDefinitionV1(schemaChange);
    const limitCompiled = candidate.compileContractDefinitionV1(limitChange);
    const descriptorCompiled = candidate.compileContractDefinitionV1(descriptorChange);
    expect(schemaCompiled.compiledSchema.schemaFingerprint).not.toBe(original.compiledSchema.schemaFingerprint);
    expect(limitCompiled.compiledSchema.schemaFingerprint).toBe(original.compiledSchema.schemaFingerprint);
    expect(limitCompiled.limitsFingerprint).not.toBe(original.limitsFingerprint);
    expect(descriptorCompiled.compiledSchema.schemaFingerprint).toBe(original.compiledSchema.schemaFingerprint);
    expect(descriptorCompiled.limitsFingerprint).toBe(original.limitsFingerprint);
    expect(descriptorCompiled.definitionFingerprint).not.toBe(original.definitionFingerprint);
  });

  test("fails closed for non-JSON graphs without leaking caller data", () => {
    const base = validFixture.cases[0];
    invariant(base !== undefined, "missing-scalar-null");
    const limits = base.definition.limits as Readonly<Record<string, number>>;
    const explicitUndefined = { ...base.definition, semanticValidator: undefined };
    expectIssue(() => candidate.compileContractDefinitionV1(explicitUndefined), { code: "CONTRACT_SHAPE_INVALID", path: "/semanticValidator" });
    const accessor: Record<string, unknown> = { ...base.definition };
    Object.defineProperty(accessor, "contractId", { enumerable: true, get: () => "private-marker" });
    expectIssue(() => candidate.compileContractDefinitionV1(accessor), { code: "CONTRACT_SHAPE_INVALID", path: "/contractId" });
    const symbolKey = { ...base.definition, [Symbol("private-marker")]: true };
    expectIssue(() => candidate.compileContractDefinitionV1(symbolKey), { code: "CONTRACT_SHAPE_INVALID", path: "" });
    class DefinitionClass {}
    expectIssue(() => candidate.compileContractDefinitionV1(Object.assign(new DefinitionClass(), base.definition)), { code: "CONTRACT_SHAPE_INVALID", path: "" });
    const sparse = JSON.parse(JSON.stringify(base.definition)) as Record<string, unknown>;
    (sparse.schema as Record<string, unknown>).enum = ["x", , "y"];
    expectIssue(() => candidate.compileContractDefinitionV1(sparse), { code: "SCHEMA_SHAPE_INVALID", path: "/schema/enum" });

    // Proxy getPrototypeOf trap / revoked Proxy: frozen CONTRACT_INVALID, no marker leak (both surfaces).
    const throwingProxy = new Proxy({}, {
      getPrototypeOf: () => {
        throw new Error("private-marker-getPrototypeOf");
      },
    });
    expectIssue(() => candidate.compileContractDefinitionV1(throwingProxy), { code: "CONTRACT_SHAPE_INVALID", path: "" });
    expectIssue(
      () => candidate.compileJsonSchemaV1(throwingProxy as never),
      { code: "CONTRACT_SHAPE_INVALID", path: "" },
    );
    const revokedTarget = { ...base.definition };
    const revocable = Proxy.revocable(revokedTarget, {});
    revocable.revoke();
    expectIssue(() => candidate.compileContractDefinitionV1(revocable.proxy), { code: "CONTRACT_SHAPE_INVALID", path: "" });
    expectIssue(
      () => candidate.compileJsonSchemaV1(revocable.proxy as never),
      { code: "CONTRACT_SHAPE_INVALID", path: "" },
    );

    // Object cycle in schema graph.
    const cyclicSchema: Record<string, unknown> = {
      type: "object",
      properties: { a: { type: "string" } },
      additionalProperties: false,
    };
    (cyclicSchema.properties as Record<string, unknown>).a = cyclicSchema;
    expectIssue(
      () => candidate.compileContractDefinitionV1({
        contractId: "hostile.cycle",
        direction: "input",
        schemaDialect: DIALECT,
        schema: cyclicSchema,
        limits,
      }),
      { code: "SCHEMA_SHAPE_INVALID", path: "/schema/properties/a" },
    );

    // Array extra own key + accessor index.
    const arrayExtra = JSON.parse(JSON.stringify(base.definition)) as Record<string, unknown>;
    const enumWithExtra: unknown[] = ["x"];
    Object.defineProperty(enumWithExtra, "extra", { value: "private-marker", enumerable: true });
    (arrayExtra.schema as Record<string, unknown>).enum = enumWithExtra;
    expectIssue(() => candidate.compileContractDefinitionV1(arrayExtra), { code: "SCHEMA_SHAPE_INVALID", path: "/schema/enum" });
    const arrayAccessor = JSON.parse(JSON.stringify(base.definition)) as Record<string, unknown>;
    const enumAccessor: unknown[] = ["x", "y"];
    Object.defineProperty(enumAccessor, 0, { enumerable: true, get: () => "private-marker" });
    (arrayAccessor.schema as Record<string, unknown>).enum = enumAccessor;
    expectIssue(() => candidate.compileContractDefinitionV1(arrayAccessor), { code: "SCHEMA_SHAPE_INVALID", path: "/schema/enum" });

    // Indirect nested ref cycle: $defs.A = { anyOf: [{ $ref: A }] } must not be accepted.
    expectIssue(
      () => candidate.compileContractDefinitionV1({
        contractId: "hostile.indirect-ref-cycle",
        direction: "output",
        schemaDialect: DIALECT,
        schema: {
          $ref: "#/$defs/A",
          $defs: { A: { anyOf: [{ $ref: "#/$defs/A" }] } },
        },
        limits,
      }),
      { code: "SCHEMA_REFERENCE_CYCLE", path: "/schema/$defs/A/anyOf/0/$ref" },
    );

    // Cycle path precision: earlier non-cycle A→C must not be reported; first cycle edge A→A wins.
    expectIssue(
      () => candidate.compileContractDefinitionV1({
        contractId: "hostile.cycle-path-precision",
        direction: "output",
        schemaDialect: DIALECT,
        schema: {
          $ref: "#/$defs/A",
          $defs: {
            A: {
              anyOf: [
                { $ref: "#/$defs/C" },
                { $ref: "#/$defs/A" },
              ],
            },
            C: { type: "string" },
          },
        },
        limits,
      }),
      { code: "SCHEMA_REFERENCE_CYCLE", path: "/schema/$defs/A/anyOf/1/$ref" },
    );

    // Non-enumerable extra / accessor on closed root (Object.keys would miss these).
    const nonEnumExtra = { ...base.definition };
    Object.defineProperty(nonEnumExtra, "extra", { enumerable: false, value: true });
    expectIssue(() => candidate.compileContractDefinitionV1(nonEnumExtra), { code: "CONTRACT_SHAPE_INVALID", path: "/extra" });
    const nonEnumAccessor = { ...base.definition };
    Object.defineProperty(nonEnumAccessor, "hidden", {
      enumerable: false,
      get: () => "private-marker",
    });
    expectIssue(() => candidate.compileContractDefinitionV1(nonEnumAccessor), { code: "CONTRACT_SHAPE_INVALID", path: "/hidden" });
    expectIssue(
      () => {
        const standalone = {
          schemaDialect: DIALECT,
          schema: base.definition.schema,
          limits,
        };
        Object.defineProperty(standalone, "extra", { enumerable: false, value: true });
        return candidate.compileJsonSchemaV1(standalone as never);
      },
      { code: "CONTRACT_SHAPE_INVALID", path: "/extra" },
    );

    // Nested-ref hop length: A anyOf→B counts 2 hops (must not report 1). Hop boundary: maxSchemaDepth=1 fails first.
    const nestedHopSchema = {
      $ref: "#/$defs/A",
      $defs: {
        A: { anyOf: [{ $ref: "#/$defs/B" }] },
        B: { type: "string" },
      },
    };
    const nestedHopOk = candidate.compileContractDefinitionV1({
      contractId: "contract.nested-hop",
      direction: "input",
      schemaDialect: DIALECT,
      schema: nestedHopSchema,
      limits,
    });
    expect(nestedHopOk.compiledSchema.metrics.maxRefHops).toBe(2);
    // Adjacent direct-ref hop boundary (structural depth stays 2): length==maxSchemaDepth ok, +1 fails (fixture covers +1).
    const directHopBoundary = candidate.compileContractDefinitionV1({
      contractId: "contract.direct-hop-boundary",
      direction: "input",
      schemaDialect: DIALECT,
      schema: {
        $ref: "#/$defs/A",
        $defs: {
          A: { $ref: "#/$defs/B" },
          B: { type: "string" },
        },
      },
      limits: { ...limits, maxSchemaDepth: 2 },
    });
    expect(directHopBoundary.compiledSchema.metrics.maxRefHops).toBe(2);
    expectIssue(
      () => candidate.compileContractDefinitionV1({
        contractId: "hostile.nested-hop",
        direction: "input",
        schemaDialect: DIALECT,
        schema: nestedHopSchema,
        limits: { ...limits, maxSchemaDepth: 1 },
      }),
      { code: "SCHEMA_LIMIT_EXCEEDED", path: "/schema/$ref" },
    );

    // compileJsonSchemaV1 rejects open standalone input the same way.
    expectIssue(
      () => candidate.compileJsonSchemaV1({
        schemaDialect: DIALECT,
        schema: base.definition.schema as never,
        limits: limits as never,
        extra: true,
      } as never),
      { code: "CONTRACT_SHAPE_INVALID", path: "/extra" },
    );
  });

  test("keeps the production source on its single browser-safe SHA boundary", () => {
    const source = readFileSync("packages/sdk/src/function/core/domain/contract.ts", "utf8");
    const kernelSource = readFileSync("packages/sdk/src/kernel/contract-schema.ts", "utf8");
    const imports = source.split("\n").filter((line) => line.trimStart().startsWith("import "));
    expect(imports).toHaveLength(4);
    expect(imports[0]).toBe("import type {");
    expect(source).toContain('} from "../../../kernel/contract-schema.js";');
    expect(imports[1]).toContain("encodeCanonicalJsonValueV1");
    expect(imports[1]).toContain('from "../../../kernel/canonical-json.js"');
    expect(imports[2]).toContain("{ sha256Digest }");
    expect(imports[2]).toContain('from "../../../kernel/sha256.js"');
    expect(imports[3]).toContain('from "../../../kernel/identity.js"');
    expect(source).not.toMatch(/function canonicalJson\s*\(/);
    expect(source).not.toMatch(/function copyCanonicalValue\s*\(/);
    expect(source).not.toMatch(/function assertValueGraphWithinLimits\s*\(/);
    for (const name of [
      "CanonicalJson",
      "JsonSchemaTypeName",
      "JsonSchema",
      "ContractSchemaMetrics",
      "CompiledJsonSchemaV1",
    ]) {
      expect((kernelSource.match(new RegExp(`export (?:type|interface) ${name}\\b`, "g")) ?? [])).toHaveLength(1);
      expect(source).not.toMatch(new RegExp(`export (?:type|interface) ${name}\\b`));
    }
    expect(source).toContain("export type {");
    expect(kernelSource).not.toMatch(/^(?:export\s+)?(?:const|function|class|enum)\b|^import\s/m);
    for (const forbidden of ["node:", "crypto.subtle", "fetch(", "XMLHttpRequest", "WebSocket", "readFile", "writeFile", "process.env", "Date.now", "Math.random", "eval(", "new Function", "import("]) {
      expect(source).not.toContain(forbidden);
    }
  });
});
