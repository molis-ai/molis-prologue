import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateGoalClosedTypesV1 } from "../../../src/taskboard/core/domain/goal-closed-types.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-026";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/goal-closed-types.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/goal-closed-types.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-key",
  "empty-summary",
  "unknown-algorithm",
  "budget-zero-iterations",
  "too-many-constraints",
] as const;

describe("FX-ITEM-09-026 Goal closed types Domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-026");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateGoalClosedTypesV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.constraints)).toBe(true);
    expect(result.value.constraints).toEqual([]);
    expect(result.value.verification).toEqual({ algorithm: "goal-v1" });
    expect(result.value.budgetCeiling).toBeUndefined();
  });

  it("NUL summary is GOAL_CONSTRAINT_INVALID", () => {
    const result = validateGoalClosedTypesV1({
      constraints: [{ summary: "Keep\0small" }],
      verification: { algorithm: "goal-v1" },
    });
    expect(result).toEqual({ status: "error", code: "GOAL_CONSTRAINT_INVALID" });
  });

  it("legal budgetCeiling round-trips", () => {
    const result = validateGoalClosedTypesV1({
      constraints: [{ summary: "Keep diffs small" }],
      verification: { algorithm: "goal-v1" },
      budgetCeiling: {
        maxIterations: 1,
        maxInputTokens: 1,
        maxOutputTokens: 1,
        maxCostMicrounits: 0,
        wallTimeMs: 1000,
      },
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.isFrozen(result.value.budgetCeiling)).toBe(true);
    expect(result.value.constraints).toEqual([{ summary: "Keep diffs small" }]);
    expect(result.value.budgetCeiling).toEqual({
      maxIterations: 1,
      maxInputTokens: 1,
      maxOutputTokens: 1,
      maxCostMicrounits: 0,
      wallTimeMs: 1000,
    });
  });

  it("source does not persist or call 011-A / agent", () => {
    expect(SOURCE).not.toContain("validateGoalOutcomeV1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("from \"../../agent");
    expect(SOURCE).not.toContain("GOAL_VERIFICATION_FAILED");
    expect(SOURCE).not.toContain("GOAL_BUDGET_EXHAUSTED");
    expect(SOURCE).not.toContain("DEPENDENCY_INVALID");
  });
});
