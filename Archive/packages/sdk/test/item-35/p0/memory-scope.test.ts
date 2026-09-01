import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyScenarioPackMemoryScopeV1 } from "../../../src/scenario-pack/core/domain/memory-scope.js";

type Expected = Readonly<{
  status: "ok" | "error";
  scope?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "memory-scope";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-35-003";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/memory-scope.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/scenario-pack/core/domain/memory-scope.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "session",
  "character",
  "app",
  "owner",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-35-001-C classifyScenarioPackMemoryScopeV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-35-003");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("memory-scope");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyScenarioPackMemoryScopeV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { scope: row.expected.scope },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["scope"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden scopes array", () => {
    expect(classifyScenarioPackMemoryScopeV1({})).toEqual({
      status: "error",
      code: "SCENARIO_PACK_INVALID_MANIFEST",
    });
    expect(classifyScenarioPackMemoryScopeV1({ scope: "" })).toEqual({
      status: "error",
      code: "SCENARIO_PACK_INVALID_MANIFEST",
    });
    expect(
      classifyScenarioPackMemoryScopeV1({
        scope: "session",
        scopes: ["session"],
      }),
    ).toEqual({ status: "error", code: "SCENARIO_PACK_INVALID_MANIFEST" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyScenarioPackMemoryScopeV1");
    expect(SOURCE).toContain("session");
    expect(SOURCE).toContain("character");
    expect(SOURCE).toContain("app");
    expect(SOURCE).toContain("owner");
    expect(SOURCE).toContain("SCENARIO_PACK_INVALID_MANIFEST");
    expect(SOURCE).not.toContain("SCENARIO_PACK_SCOPE_INVALID");
    expect(SOURCE).not.toContain("SCENARIO_PACK_HARD_BOUNDARY_VIOLATION");
    expect(SOURCE).not.toContain("source-kind");
    expect(SOURCE).not.toContain("memory-write-policy");
    expect(SOURCE).not.toContain("sha256");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
  });
});
