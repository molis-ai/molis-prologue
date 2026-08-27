import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifySynthesisResultStateV1 } from "../../../src/subagent/core/domain/synthesis-result-state.js";

type Expected = Readonly<{
  status: "ok" | "error";
  state?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "state";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-17-019";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/synthesis-result-state.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/synthesis-result-state.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "completed",
  "failed",
  "reconciliation_required",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-17-001-G classifySynthesisResultStateV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-019");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("state");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifySynthesisResultStateV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { state: row.expected.state },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["state"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden outputRef extra-key", () => {
    expect(classifySynthesisResultStateV1({})).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(classifySynthesisResultStateV1({ state: "" })).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(
      classifySynthesisResultStateV1({
        state: "failed",
        outputRef: "result-resource:1",
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifySynthesisResultStateV1");
    expect(SOURCE).toContain("completed");
    expect(SOURCE).toContain("failed");
    expect(SOURCE).toContain("reconciliation_required");
    expect(SOURCE).toContain("SUBAGENT_ASSIGNMENT_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_SYNTHESIS_STATE_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_OUTCOME_UNKNOWN");
    expect(SOURCE).not.toContain("SUBAGENT_BUDGET_INVALID");
    expect(SOURCE).not.toContain("result-outcome");
    expect(SOURCE).not.toContain("synthesis-policy");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
