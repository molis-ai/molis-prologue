import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { CredentialP0ApiV1 } from "../../src/model/public/credential-p0-api.js";
import type { ModelCallP0ApiV1 } from "../../src/model/public/model-call-p0-api.js";
import type { ModelCatalogP0ApiV1 } from "../../src/model/public/model-catalog-p0-api.js";
import type { ModelRuntimeP0PartialV1 } from "../../src/model/public/model-runtime-p0-partial.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "export-manifest" | "method-set" | "type-relation" | "exact-absent";
  expected: Readonly<Record<string, unknown>>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-069";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-03/model-runtime-p0-partial-v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/public/model-runtime-p0-partial.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze([
  "type-exports-exact",
  "partial-keys-exact",
  "assignable-from-producers",
  "absent-availability-budget",
  "absent-foreign-and-full-facade",
]);
const DENY = Object.freeze([
  "export *",
  "export default",
  "export as namespace",
  "WeakMap",
  "globalThis",
  "projectModule",
  "runtime.models",
  "createRuntime",
  "modelAvailability",
  "modelUsageBudgets",
  "process.env",
  "Date.now",
  "fetch(",
  "node:fs",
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
  for (const match of source.matchAll(/export\s+type\s*\{([^}]+)\}/g)) {
    const block = match[1];
    if (block === undefined) continue;
    for (const part of block.split(",")) {
      const name = part.trim().split(/\s+as\s+/u)[0]?.trim();
      if (name) names.add(name);
    }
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
  const block = source.match(/export\s+interface\s+ModelRuntimeP0PartialV1\s*\{([^}]+)\}/);
  if (block === null || block[1] === undefined) return [];
  return [...block[1].matchAll(/^\s*readonly\s+([A-Za-z0-9_]+)\s*:/gm)]
    .map((match) => match[1])
    .filter((name): name is string => name !== undefined);
}

type PartialFromProducers = {
  readonly credentials: CredentialP0ApiV1;
  readonly models: ModelCatalogP0ApiV1;
  readonly modelCalls: ModelCallP0ApiV1;
};
type AssignableFromProducers = PartialFromProducers extends ModelRuntimeP0PartialV1
  ? true
  : never;
const TYPE_01_ASSIGNABLE: AssignableFromProducers = true;
void TYPE_01_ASSIGNABLE;

type PublicKey = keyof ModelRuntimeP0PartialV1;
const TYPE_02_KEYS: readonly PublicKey[] = ["credentials", "models", "modelCalls"];
void TYPE_02_KEYS;
// @ts-expect-error leftover ModelRuntimeP0PartialV1 exact-absent modelAvailability
const TYPE_03_AVAIL: PublicKey = "modelAvailability";
void TYPE_03_AVAIL;
// @ts-expect-error leftover ModelRuntimeP0PartialV1 exact-absent modelUsageBudgets
const TYPE_03_BUDGET: PublicKey = "modelUsageBudgets";
void TYPE_03_BUDGET;

describe("WO-ITEM-03-019 leftover ModelRuntimeP0PartialV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-069");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "expected"]);
    }
  });

  it("source is type-only and denies wrapping seams", () => {
    expect(SOURCE).toContain("export interface ModelRuntimeP0PartialV1");
    expect(SOURCE).toContain("from \"./credential-p0-api.js\"");
    expect(SOURCE).toContain("from \"./model-catalog-p0-api.js\"");
    expect(SOURCE).toContain("from \"./model-call-p0-api.js\"");
    expect(SOURCE).not.toMatch(/^import (?!type)/m);
    expect(SOURCE).not.toContain("composition/");
    expect(SOURCE).not.toContain("create-runtime");
    expect(SOURCE).not.toContain("from \"./resolution.js\"");
    expect(SOURCE).not.toContain("export interface ModelRuntimeApi");
    for (const token of DENY) {
      expect(SOURCE).not.toContain(token);
    }
    expect(valueExportNames(SOURCE)).toEqual([]);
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
      expect(row.expected.from).toBe(
        "CredentialP0ApiV1+ModelCatalogP0ApiV1+ModelCallP0ApiV1",
      );
      expect(row.expected.to).toBe("ModelRuntimeP0PartialV1");
      expect(SOURCE).toContain("export interface ModelRuntimeP0PartialV1");
      expect(SOURCE).not.toContain("export interface ModelRuntimeApi");
      return;
    }
    const names = row.expected.names;
    expect(Array.isArray(names)).toBe(true);
    if (!Array.isArray(names)) return;
    const exported = new Set(exportedTypeNames(SOURCE));
    const keys = new Set(propertyNames(SOURCE));
    const sourceText = SOURCE;
    for (const name of names) {
      expect(typeof name).toBe("string");
      expect(exported.has(String(name))).toBe(false);
      expect(keys.has(String(name))).toBe(false);
      if (name === "runtime.models" || name === "createRuntime") {
        expect(sourceText).not.toContain(String(name));
      }
    }
  });
});
