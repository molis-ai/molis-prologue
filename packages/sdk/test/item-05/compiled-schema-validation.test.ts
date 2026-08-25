import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";

type JsonObject = { readonly [key: string]: JsonValue };
type JsonValue = null | boolean | number | string | readonly JsonValue[] | JsonObject;

type ResultExpected = Readonly<{ status: "valid" | "invalid" }>;
type ThrowExpected = Readonly<{ code: string; path: string }>;
type FixtureCase = Readonly<{
  caseId: string;
  input: Readonly<Record<string, unknown>>;
  expected: ResultExpected | ThrowExpected;
}>;
type Fixture = Readonly<{
  schemaVersion: number;
  fixtureId: string;
  cases: readonly FixtureCase[];
}>;

type Fx001Case = Readonly<{
  caseId: string;
  definition: Readonly<{ schema: unknown; limits: Readonly<Record<string, number>> }>;
  examples: Readonly<{ valid: readonly JsonValue[]; invalid: readonly JsonValue[] }>;
}>;
type Fx017Case = Readonly<{
  caseId: string;
  input: Readonly<Record<string, unknown>>;
}>;

type CompilerModule = typeof import("../../src/function/core/domain/contract.js");
type ProvenanceModule = typeof import("../../src/kernel/compiled-schema.js");
type ValidatorModule = typeof import("../../src/function/core/domain/schema-validation.js");
type CandidateModule = typeof import("../../src/function/core/application/compiled-schema-validation.js");
type CandidateResult = ReturnType<ValidatorModule["validateJsonValueV1"]>;

const FROZEN_CASE_IDS = [
  "valid-scalar-null",
  "invalid-scalar-null-type",
  "valid-object-closed",
  "invalid-object-closed-additional",
  "throw-wrapper-extra",
  "throw-schema-wrapper-extra",
  "throw-schema-fingerprint-tamper",
  "throw-limits-invalid",
] as const;
const CONTEXT_CODES = Object.freeze([
  "VALUE_VALIDATION_CALL_INVALID",
  "VALUE_VALIDATION_CONTEXT_INVALID",
  "VALUE_VALIDATION_CONTEXT_MISMATCH",
]);
const EPHEMERAL_CONTRACT_ID = "prologue.compiled-schema.instance.v1";

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/fixtures/item-05/compiled-schema-instance-v1.json", "utf8"),
) as Fixture;
const fx001 = JSON.parse(
  readFileSync("packages/sdk/test/fixtures/item-05/contracts-valid-v1.json", "utf8"),
) as Readonly<{ cases: readonly Fx001Case[] }>;
const fx017 = JSON.parse(
  readFileSync("packages/sdk/test/fixtures/item-05/compiled-schema-v1.json", "utf8"),
) as Readonly<{ cases: readonly Fx017Case[] }>;

let compiler: CompilerModule;
let provenance: ProvenanceModule;
let validator: ValidatorModule;
let candidate: CandidateModule;
const oracles: Array<
  | Readonly<{ kind: "result"; result: CandidateResult }>
  | Readonly<{ kind: "throw"; code: string; path: string }>
> = [];

function invariant(condition: unknown, label: string): asserts condition {
  if (!condition) throw new Error(`ORACLE_INVALID:${label}`);
}

function exactKeys(value: unknown, keys: readonly string[]): boolean {
  return value !== null
    && typeof value === "object"
    && !Array.isArray(value)
    && Object.keys(value).sort().join(",") === [...keys].sort().join(",");
}

function jsonEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function isThrowExpected(expected: ResultExpected | ThrowExpected): expected is ThrowExpected {
  return exactKeys(expected, ["code", "path"]);
}

function isResultExpected(expected: ResultExpected | ThrowExpected): expected is ResultExpected {
  return exactKeys(expected, ["status"]);
}

function deeplyFrozen(value: unknown, seen = new Set<object>()): boolean {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return true;
  if (seen.has(value)) return true;
  seen.add(value);
  if (!Object.isFrozen(value)) return false;
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor !== undefined && "value" in descriptor && !deeplyFrozen(descriptor.value, seen)) {
      return false;
    }
  }
  return true;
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

function copiedSchemas(): readonly unknown[] {
  return fx017.cases.map((entry) => entry.input);
}

function copiedValues(): readonly JsonValue[] {
  return fx001.cases.flatMap((entry) => [...entry.examples.valid, ...entry.examples.invalid]);
}

function copiedLimitValues(): readonly number[] {
  return fx001.cases.flatMap((entry) => Object.values(entry.definition.limits));
}

function copiedLimitKeys(): readonly string[] {
  return Object.keys(fx001.cases[0]!.definition.limits);
}

function extraWrapperEntries(input: Readonly<Record<string, unknown>>): ReadonlyArray<readonly [string, unknown]> {
  return Object.entries(input).filter(([key]) => key !== "value" && key !== "schema" && key !== "limits");
}

function extraCopiedFromFx017(key: string, value: unknown): boolean {
  return fx017.cases.some((entry) => (
    Object.prototype.hasOwnProperty.call(entry.input, key) && jsonEqual(entry.input[key], value)
  ));
}

function verifyCopiedFields(entry: FixtureCase): void {
  invariant(entry.input.schema !== undefined, `schema-present:${entry.caseId}`);
  invariant(
    copiedSchemas().some((schema) => jsonEqual(schema, entry.input.schema)),
    `schema-copied:${entry.caseId}`,
  );
  invariant(
    copiedValues().some((value) => jsonEqual(value, entry.input.value)),
    `value-copied:${entry.caseId}`,
  );
  invariant(
    entry.input.limits !== null && typeof entry.input.limits === "object" && !Array.isArray(entry.input.limits),
    `limits-object:${entry.caseId}`,
  );
  const limits = entry.input.limits as Readonly<Record<string, unknown>>;
  const keys = Object.keys(limits);
  invariant(keys.length > 0, `limits-keys:${entry.caseId}`);
  for (const key of keys) {
    invariant(copiedLimitKeys().includes(key), `limits-key:${entry.caseId}:${key}`);
    invariant(
      typeof limits[key] === "number" && copiedLimitValues().includes(limits[key]),
      `limits-value:${entry.caseId}:${key}`,
    );
  }
  for (const [key, value] of extraWrapperEntries(entry.input)) {
    invariant(extraCopiedFromFx017(key, value), `extra-copied:${entry.caseId}:${key}`);
  }
}

function verifyFixtureOracle(): void {
  invariant(exactKeys(fixture, ["schemaVersion", "fixtureId", "cases"]), "fixture-root");
  invariant(fixture.schemaVersion === 1, "schemaVersion");
  invariant(fixture.fixtureId === "FX-ITEM-05-018", "fixtureId");
  invariant(Array.isArray(fixture.cases) && fixture.cases.length === FROZEN_CASE_IDS.length, "cases");
  invariant(fixture.cases.map((entry) => entry.caseId).join(",") === FROZEN_CASE_IDS.join(","), "case-order");
  const seen = new Set<string>();
  for (const entry of fixture.cases) {
    invariant(exactKeys(entry, ["caseId", "input", "expected"]), `case:${entry.caseId}`);
    invariant(typeof entry.caseId === "string" && entry.caseId.length > 0, `caseId:${entry.caseId}`);
    invariant(!seen.has(entry.caseId), `dup:${entry.caseId}`);
    seen.add(entry.caseId);
    invariant(
      entry.input !== null && typeof entry.input === "object" && !Array.isArray(entry.input),
      `input:${entry.caseId}`,
    );
    if (isThrowExpected(entry.expected)) {
      invariant(CONTEXT_CODES.includes(entry.expected.code), `throw-code:${entry.caseId}`);
      invariant(typeof entry.expected.path === "string", `throw-path:${entry.caseId}`);
    } else {
      invariant(isResultExpected(entry.expected), `result-expected:${entry.caseId}`);
      invariant(entry.expected.status === "valid" || entry.expected.status === "invalid", `status:${entry.caseId}`);
    }
    verifyCopiedFields(entry);
  }
}

function computeResultOracle(input: Readonly<Record<string, unknown>>): CandidateResult {
  const provenanced = provenance.validateCompiledJsonSchemaOutputV1(input.schema);
  invariant(provenanced.status === "valid", "oracle-provenance");
  const compiled = compiler.compileContractDefinitionV1({
    contractId: EPHEMERAL_CONTRACT_ID,
    direction: "input",
    schemaDialect: provenanced.schema.schemaDialect,
    schema: provenanced.schema.schema,
    limits: input.limits,
  });
  invariant(
    compiled.compiledSchema.schemaFingerprint === provenanced.schema.schemaFingerprint,
    "oracle-fingerprint",
  );
  return validator.validateJsonValueV1({
    value: input.value,
    contract: compiled,
  });
}

beforeAll(async () => {
  verifyFixtureOracle();
  compiler = await import("../../src/function/core/domain/contract.js");
  provenance = await import("../../src/kernel/compiled-schema.js");
  validator = await import("../../src/function/core/domain/schema-validation.js");
  for (const entry of fixture.cases) {
    if (isThrowExpected(entry.expected)) {
      oracles.push({ kind: "throw", code: entry.expected.code, path: entry.expected.path });
      continue;
    }
    const result = computeResultOracle(entry.input);
    invariant(result.status === entry.expected.status, `oracle-status:${entry.caseId}`);
    oracles.push({ kind: "result", result });
  }
  candidate = await import("../../src/function/core/application/compiled-schema-validation.js");
});

describe("ITEM-05 compiled schema instance validator", () => {
  test("matches the independent provenance-compile-validate oracle and throw context rows", () => {
    expect(oracles).toHaveLength(fixture.cases.length);
    for (const [index, entry] of fixture.cases.entries()) {
      const oracle = oracles[index]!;
      if (oracle.kind === "throw") {
        expectContext(
          () => candidate.validateJsonValueAgainstCompiledSchemaV1(entry.input),
          oracle.code,
          oracle.path,
        );
        continue;
      }
      const result = candidate.validateJsonValueAgainstCompiledSchemaV1(entry.input);
      expect(result, entry.caseId).toEqual(oracle.result);
      expect(deeplyFrozen(result), entry.caseId).toBe(true);
      if (oracle.result.status === "valid") {
        expect(result.status, entry.caseId).toBe("valid");
        if (result.status === "valid") {
          expect(result.value, entry.caseId).toEqual(entry.input.value);
          expect("issue" in result, entry.caseId).toBe(false);
        }
      } else {
        expect(result.status, entry.caseId).toBe("invalid");
        expect("value" in result, entry.caseId).toBe(false);
      }
    }
  });

  test("does not walk the value graph while rejecting a closed-wrapper extra key", () => {
    let reads = 0;
    const value = new Proxy({}, {
      getPrototypeOf: () => {
        reads += 1;
        return Object.prototype;
      },
    });
    const source = fixture.cases.find((entry) => isThrowExpected(entry.expected)
      && entry.expected.code === "VALUE_VALIDATION_CALL_INVALID");
    invariant(source !== undefined, "wrapper-extra-source");
    const call = {
      value,
      schema: source.input.schema,
      limits: source.input.limits,
      note: true,
    };
    expectContext(
      () => candidate.validateJsonValueAgainstCompiledSchemaV1(call),
      "VALUE_VALIDATION_CALL_INVALID",
      "/note",
    );
    expect(reads).toBe(0);
  });

  test("keeps production on the accepted provenance, compiler, and value-validator boundary", () => {
    const source = readFileSync("packages/sdk/src/function/core/application/compiled-schema-validation.ts", "utf8");
    const imports = [...source.matchAll(/from\s+"([^"]+)"/g)].map((match) => match[1]).sort();
    expect(imports).toEqual([
      "../../../kernel/compiled-schema.js",
      "../domain/contract.js",
      "../domain/schema-validation.js",
    ]);
    expect(source).toContain("export function validateJsonValueAgainstCompiledSchemaV1");
    expect(source).toContain("validateCompiledJsonSchemaOutputV1");
    expect(source).toContain("compileContractDefinitionV1");
    expect(source).toContain("validateJsonValueV1");
    expect(source).toContain(EPHEMERAL_CONTRACT_ID);
    expect(source).toContain("direction");
    expect(source).toContain("\"input\"");
    expect(source).not.toContain("compileJsonSchemaV1");
    expect(source).not.toContain("parseAndValidateJsonValueV1");
    expect(source).not.toContain("semanticValidator");
    expect(source).not.toContain("VALUE_TYPE_MISMATCH");
    expect(source).not.toContain("additionalProperties");
    for (const forbidden of [
      "node:",
      "JSON.parse(",
      "JSON.stringify",
      "localeCompare",
      "crypto.subtle",
      "fetch(",
      "readFile",
      "writeFile",
      "process.env",
      "Date.now",
      "Math.random",
      "eval(",
      "new Function",
      "ajv",
      "zod",
    ]) expect(source).not.toContain(forbidden);
  });
});
