import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import {
  evaluateWriteOwnerCases,
  parseWriteOwnerGraph,
  scanProductionWriters,
} from "../../../../scripts/check-write-owners.mjs";

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-06-006";
  readonly graph: unknown;
  readonly cases: readonly Readonly<{ id: string }>[];
}>;

const CASE_IDS = [
  "CAS-01-owner-ok",
  "CAS-02-type-only",
  "CAS-03-delegate-ok",
  "NEG-01-compat-bypass",
  "NEG-02-tool-execute-bypass",
  "NEG-03-migration-bypass",
] as const;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const GRAPH_PATH = "packages/sdk/test/fixtures/item-06/write-owner-violations-v1.json";

const fixture = JSON.parse(readFileSync(resolve(ROOT, GRAPH_PATH), "utf8")) as FixtureFile;

describe("FX-ITEM-06-006 write-owner graph", () => {
  test("fixture header and closed 6-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "graph", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-06-006");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  test("fixture cases match the declared graph", () => {
    const results = evaluateWriteOwnerCases(fixture);
    expect(results.map((row) => row.id)).toEqual([...CASE_IDS]);
    for (const row of results) {
      expect(row.ok, row.id).toBe(true);
    }
  });

  test("current tree has no undeclared write-factory value imports", () => {
    const parsed = parseWriteOwnerGraph(fixture);
    const bypasses = scanProductionWriters(resolve(ROOT, "packages/sdk/src"), parsed.allowlist);
    expect(bypasses).toEqual([]);
  });
});

describe("WO-ITEM-06-009 source", () => {
  test("script does not rewrite imports or require the 008 matrix", () => {
    const source = readFileSync(resolve(ROOT, "scripts/check-write-owners.mjs"), "utf8");
    expect(source).toContain("WRITE_OWNER_BYPASS");
    expect(source).not.toContain("writeFile");
    expect(source).not.toContain("admin-domain-matrix.v1.json");
    expect(source).not.toContain("app-data@1");
  });
});
