import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifySubagentResultOutcomeV1 } from "../../../src/subagent/core/domain/result-outcome.js";

type Expected = Readonly<{
  status: "ok" | "error";
  outcome?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "outcome";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-17-018";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/result-outcome.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/result-outcome.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "completed",
  "failed",
  "cancelled",
  "reconciliation_required",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-17-001-F classifySubagentResultOutcomeV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-018");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("outcome");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifySubagentResultOutcomeV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { outcome: row.expected.outcome },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["outcome"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden childRef extra-key", () => {
    expect(classifySubagentResultOutcomeV1({})).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(classifySubagentResultOutcomeV1({ outcome: "" })).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(
      classifySubagentResultOutcomeV1({
        outcome: "failed",
        childRef: "subagent-run:1",
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifySubagentResultOutcomeV1");
    expect(SOURCE).toContain("completed");
    expect(SOURCE).toContain("failed");
    expect(SOURCE).toContain("cancelled");
    expect(SOURCE).toContain("reconciliation_required");
    expect(SOURCE).toContain("SUBAGENT_ASSIGNMENT_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_OUTCOME_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_OUTCOME_UNKNOWN");
    expect(SOURCE).not.toContain("SUBAGENT_NOT_FOUND");
    expect(SOURCE).not.toContain("branch-state");
    expect(SOURCE).not.toContain("permission-impact");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
