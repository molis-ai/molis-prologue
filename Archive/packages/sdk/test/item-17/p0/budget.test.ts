import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSubagentBudgetV1 } from "../../../src/subagent/core/domain/budget.js";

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
  fixtureId: "FX-ITEM-17-022";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/budget.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/budget.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-key",
  "zero-turns",
  "missing-duration",
  "float-tokens",
] as const;

describe("FX-ITEM-17-022 SubagentBudget Domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-022");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSubagentBudgetV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(result.value).toEqual({
      maxTurns: 1,
      maxModelTokens: 1,
      maxToolCalls: 1,
      maxDurationMs: 1,
    });
  });

  it("negative zero maxTurns is SUBAGENT_BUDGET_INVALID", () => {
    const result = validateSubagentBudgetV1({
      maxTurns: -0,
      maxModelTokens: 1,
      maxToolCalls: 1,
      maxDurationMs: 1,
    });
    expect(result).toEqual({ status: "error", code: "SUBAGENT_BUDGET_INVALID" });
  });

  it("source does not persist or invent digest", () => {
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../model");
  });
});
