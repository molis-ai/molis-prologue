import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { ModelCallV1 } from "../../src/model/application/call-model.js";
import type {
  ModelCallP0ApiV1,
  ModelCallStartResultV1,
} from "../../src/model/public/model-call-p0-api.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "export-manifest" | "method-set" | "type-relation" | "exact-absent";
  expected: Readonly<Record<string, unknown>>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-067";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-03/model-call-p0-api-v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/public/model-call-p0-api.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze([
  "type-exports-exact",
  "call-methods-exact",
  "assignable-from-application",
  "absent-generic-and-handle",
  "absent-foreign-and-service",
]);
const DENY = Object.freeze([
  "export *",
  "export default",
  "export as namespace",
  "WeakMap",
  "globalThis",
  "projectModule",
  "runtime.models",
  "OperationHandle",
  "ModelCallStartInput",
  "failoverPolicyRef",
  "createModelCallV1",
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

function methodNames(source: string): string[] {
  const block = source.match(/export\s+interface\s+ModelCallP0ApiV1\s*\{([^}]+)\}/);
  if (block === null || block[1] === undefined) return [];
  return [...block[1].matchAll(/^\s*([A-Za-z0-9_]+)\s*\(/gm)]
    .map((match) => match[1])
    .filter((name): name is string => name !== undefined);
}

type AssignableFromApplication = ModelCallV1 extends ModelCallP0ApiV1 ? true : never;
const TYPE_01_ASSIGNABLE: AssignableFromApplication = true;
void TYPE_01_ASSIGNABLE;

type PublicMethod = keyof ModelCallP0ApiV1;
const TYPE_02_METHODS: readonly PublicMethod[] = ["start"];
void TYPE_02_METHODS;

type StartInput = Parameters<ModelCallP0ApiV1["start"]>[0];
type StartOutput = Awaited<ReturnType<ModelCallP0ApiV1["start"]>>;
type OutputAssign = StartOutput extends ModelCallStartResultV1 ? true : never;
const TYPE_04_OUTPUT: OutputAssign = true;
void TYPE_04_OUTPUT;
const TYPE_04_INPUT: StartInput = Object.freeze({ schemaVersion: 1 });
void TYPE_04_INPUT;

describe("WO-ITEM-03-019 leftover ModelCallP0ApiV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-067");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "expected"]);
    }
  });

  it("source is type-only and denies wrapping seams", () => {
    expect(SOURCE).toContain("export interface ModelCallP0ApiV1");
    expect(SOURCE).toContain("from \"../application/call-model.js\"");
    expect(SOURCE).toContain("ModelCallV1[\"start\"]");
    expect(SOURCE).not.toMatch(/^import (?!type)/m);
    expect(SOURCE).not.toContain("kernel/identity");
    expect(SOURCE).not.toContain("from \"./resolution.js\"");
    expect(SOURCE).not.toContain("from \"./credential-p0-api.js\"");
    expect(SOURCE).not.toContain("composition/");
    expect(SOURCE).not.toContain("create-runtime");
    expect(SOURCE).not.toContain("export type { ModelCallV1");
    expect(SOURCE).not.toContain("export interface ModelCallV1");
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
      expect(methodNames(SOURCE)).toEqual(row.expected.methods);
      return;
    }
    if (row.operation === "type-relation") {
      expect(row.expected.from).toBe("ModelCallV1");
      expect(row.expected.to).toBe("ModelCallP0ApiV1");
      expect(SOURCE).toContain("export interface ModelCallP0ApiV1");
      expect(SOURCE).not.toContain("export type { ModelCallV1");
      expect(SOURCE).not.toContain("export interface ModelCallV1");
      return;
    }
    const names = row.expected.names;
    expect(Array.isArray(names)).toBe(true);
    if (!Array.isArray(names)) return;
    const exported = new Set(exportedTypeNames(SOURCE));
    const methods = new Set(methodNames(SOURCE));
    const sourceText = SOURCE;
    for (const name of names) {
      expect(typeof name).toBe("string");
      expect(exported.has(String(name))).toBe(false);
      expect(methods.has(String(name))).toBe(false);
      if (name === "failoverPolicyRef") {
        expect(sourceText).not.toContain(String(name));
      }
    }
  });
});
