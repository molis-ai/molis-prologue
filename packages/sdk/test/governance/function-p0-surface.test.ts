import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { ProductFunctionP0PartialV1 as ProducerPartial } from "../../src/function/public/product-function-p0-partial.js";
import type { ProductFunctionP0PartialV1 as PublicPartial } from "../../src/function-p0.js";
import { inspectAssembledModuleV1 } from "../../src/package-info.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "export-manifest" | "method-set" | "type-relation" | "exact-absent";
  expected: Readonly<Record<string, unknown>>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-01-023";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-01/function-p0-surface-v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function-p0.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze([
  "type-exports-exact",
  "partial-keys-exact",
  "assignable-from-producers",
  "absent-typed-t-command",
]);
const DENY = Object.freeze([
  "export *",
  "export default",
  "projectModule",
  "createRuntime",
  "runtime.functions",
  "inspectAssembledModuleV1",
  "createProductFunctionRun",
  "requiredCapabilities",
  "from \"./",
  "from \"../",
]);

function exportedTypeNames(source: string): string[] {
  const names = new Set<string>();
  for (const match of source.matchAll(/export\s+interface\s+([A-Za-z0-9_]+)/g)) {
    const name = match[1];
    if (name !== undefined) names.add(name);
  }
  for (const match of source.matchAll(/export\s+type\s+([A-Za-z0-9_]+)\b/g)) {
    const name = match[1];
    if (name !== undefined) names.add(name);
  }
  return [...names].sort();
}

function valueExportNames(source: string): string[] {
  const names: string[] = [];
  for (const match of source.matchAll(
    /export\s+(?:const|function|class|enum)\s+([A-Za-z0-9_]+)/g,
  )) {
    const name = match[1];
    if (name !== undefined) names.push(name);
  }
  return names.sort();
}

function propertyNames(source: string): string[] {
  const block = source.match(/export\s+interface\s+ProductFunctionP0PartialV1\s*\{([^}]+)\}/);
  if (block === null || block[1] === undefined) return [];
  return [...block[1].matchAll(/^\s*readonly\s+([A-Za-z0-9_]+)\s*:/gm)]
    .map((match) => match[1])
    .filter((name): name is string => name !== undefined);
}

type AssignableFromProducers = ProducerPartial extends PublicPartial ? true : never;
const TYPE_01_ASSIGNABLE: AssignableFromProducers = true;
void TYPE_01_ASSIGNABLE;

type PublicKey = keyof PublicPartial;
const TYPE_02_KEYS: readonly PublicKey[] = ["prepare", "run"];
void TYPE_02_KEYS;
// @ts-expect-error public ProductFunctionP0PartialV1 exact-absent replay
const TYPE_03_REPLAY: PublicKey = "replay";
void TYPE_03_REPLAY;
// @ts-expect-error public ProductFunctionP0PartialV1 exact-absent retry
const TYPE_03_RETRY: PublicKey = "retry";
void TYPE_03_RETRY;

describe("WO-ITEM-01-002 leftover @prologue/sdk/function type-only source-binding", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-023");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "expected"]);
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation === "export-manifest") {
      expect(exportedTypeNames(SOURCE)).toEqual(row.expected.typeNames);
      expect(valueExportNames(SOURCE)).toEqual(row.expected.valueNames);
      return;
    }
    if (row.operation === "method-set") {
      expect(propertyNames(SOURCE)).toEqual(row.expected.methods);
      return;
    }
    if (row.operation === "type-relation") {
      expect(row.expected.assignable).toBe(true);
      expect(TYPE_01_ASSIGNABLE).toBe(true);
      return;
    }
    expect(row.expected.names).toEqual([
      "replay",
      "retry",
      "commands",
      "ProductFunctionResult",
      "OperationHandle",
    ]);
  });

  it("source stays type-only with zero imports", () => {
    expect(SOURCE).toContain("export interface ProductFunctionP0PartialV1");
    expect(SOURCE).not.toMatch(/^import /m);
    expect(valueExportNames(SOURCE)).toEqual([]);
    for (const token of DENY) {
      expect(SOURCE).not.toContain(token);
    }
  });

  it("registry inspect stays unavailable after type source-binding", () => {
    const result = inspectAssembledModuleV1({ schemaVersion: 1, module: "function" });
    expect(result).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        module: "function",
        status: "unavailable",
        code: "CAPABILITY_UNAVAILABLE",
      },
    });
  });
});
