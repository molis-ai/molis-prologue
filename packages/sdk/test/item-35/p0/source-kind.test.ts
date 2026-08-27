import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyScenarioPackSourceKindV1 } from "../../../src/scenario-pack/core/domain/source-kind.js";

type Expected = Readonly<{
  status: "ok" | "error";
  sourceKind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "source-kind";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-35-001";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/source-kind.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/scenario-pack/core/domain/source-kind.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "local",
  "fixed-git",
  "catalog-draft",
  "app-embedded",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-35-001-A classifyScenarioPackSourceKindV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-35-001");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("source-kind");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyScenarioPackSourceKindV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { sourceKind: row.expected.sourceKind },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["sourceKind"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden signatureRef", () => {
    expect(classifyScenarioPackSourceKindV1({})).toEqual({
      status: "error",
      code: "SCENARIO_PACK_INVALID_MANIFEST",
    });
    expect(classifyScenarioPackSourceKindV1({ sourceKind: "" })).toEqual({
      status: "error",
      code: "SCENARIO_PACK_INVALID_MANIFEST",
    });
    expect(
      classifyScenarioPackSourceKindV1({
        sourceKind: "local",
        signatureRef: "attestation:1",
      }),
    ).toEqual({ status: "error", code: "SCENARIO_PACK_INVALID_MANIFEST" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyScenarioPackSourceKindV1");
    expect(SOURCE).toContain("local");
    expect(SOURCE).toContain("fixed-git");
    expect(SOURCE).toContain("catalog-draft");
    expect(SOURCE).toContain("app-embedded");
    expect(SOURCE).toContain("SCENARIO_PACK_INVALID_MANIFEST");
    expect(SOURCE).not.toContain("SCENARIO_PACK_SOURCE_KIND_INVALID");
    expect(SOURCE).not.toContain("SCENARIO_PACK_HARD_BOUNDARY_VIOLATION");
    expect(SOURCE).not.toContain("sha256");
    expect(SOURCE).not.toContain("plugin");
    expect(SOURCE).not.toContain("context-source");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
  });
});
