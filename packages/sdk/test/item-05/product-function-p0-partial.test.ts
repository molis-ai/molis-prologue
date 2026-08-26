import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { ProductFunctionPreparePort } from "../../src/function/core/application/prepare-product-function.js";
import type { ProductFunctionRunPort } from "../../src/function/core/ports/run-function.js";
import type {
  ProductFunctionP0PartialV1,
  ProductFunctionPrepareP0ApiV1,
  ProductFunctionRunP0ApiV1,
} from "../../src/function/public/product-function-p0-partial.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "export-manifest" | "method-set" | "type-relation" | "exact-absent";
  expected: Readonly<Record<string, unknown>>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-172";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-05/product-function-p0-partial-v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/public/product-function-p0-partial.ts", import.meta.url),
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
  "export as namespace",
  "WeakMap",
  "globalThis",
  "projectModule",
  "runtime.functions",
  "createProductFunctionRun",
  "requiredCapabilities",
  "modelOverride",
  "ProductFunctionResult",
  "OperationHandle",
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

type AssignablePrepare = ProductFunctionPreparePort extends ProductFunctionPrepareP0ApiV1
  ? true
  : never;
const TYPE_01_PREPARE: AssignablePrepare = true;
void TYPE_01_PREPARE;
type AssignableRun = ProductFunctionRunPort extends ProductFunctionRunP0ApiV1 ? true : never;
const TYPE_01_RUN: AssignableRun = true;
void TYPE_01_RUN;

type PublicKey = keyof ProductFunctionP0PartialV1;
const TYPE_02_KEYS: readonly PublicKey[] = ["prepare", "run"];
void TYPE_02_KEYS;
// @ts-expect-error leftover ProductFunctionP0PartialV1 exact-absent replay
const TYPE_03_REPLAY: PublicKey = "replay";
void TYPE_03_REPLAY;
// @ts-expect-error leftover ProductFunctionP0PartialV1 exact-absent retry
const TYPE_03_RETRY: PublicKey = "retry";
void TYPE_03_RETRY;
// @ts-expect-error leftover ProductFunctionP0PartialV1 exact-absent commands
const TYPE_03_COMMANDS: PublicKey = "commands";
void TYPE_03_COMMANDS;

describe("WO-ITEM-05-012 leftover ProductFunctionP0PartialV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-172");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "expected"]);
    }
  });

  it("source is type-only and denies wrapping seams", () => {
    expect(SOURCE).toContain("export interface ProductFunctionP0PartialV1");
    expect(SOURCE).toContain("from \"../core/application/prepare-product-function.js\"");
    expect(SOURCE).not.toContain("from \"../ports/");
    expect(SOURCE).not.toContain("from \"../domain/");
    expect(SOURCE).not.toMatch(/^import (?!type)/m);
    expect(SOURCE).not.toContain("composition/");
    expect(SOURCE).not.toContain("create-runtime");
    expect(SOURCE).not.toContain("product-function-commands");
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
      expect(row.expected.from).toBe("ProductFunctionPreparePort+ProductFunctionRunPort");
      expect(row.expected.to).toBe("ProductFunctionP0PartialV1");
      expect(TYPE_01_PREPARE).toBe(true);
      expect(TYPE_01_RUN).toBe(true);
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
});
