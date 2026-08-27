import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyMissedRunPolicyV1 } from "../../../src/headless/core/domain/missed-run-policy.js";

type Expected = Readonly<{
  status: "ok" | "error";
  missedRunPolicy?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "missed-run-policy";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-25-011";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/missed-run-policy.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/headless/core/domain/missed-run-policy.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "skip",
  "run_latest",
  "catch_up_bounded",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-25-001-A classifyMissedRunPolicyV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-25-011");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("missed-run-policy");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyMissedRunPolicyV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { missedRunPolicy: row.expected.missedRunPolicy },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["missedRunPolicy"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden maxRuns/cron", () => {
    expect(classifyMissedRunPolicyV1({})).toEqual({
      status: "error",
      code: "SCHEDULE_INVALID",
    });
    expect(classifyMissedRunPolicyV1({ missedRunPolicy: "" })).toEqual({
      status: "error",
      code: "SCHEDULE_INVALID",
    });
    expect(
      classifyMissedRunPolicyV1({
        missedRunPolicy: "catch_up_bounded",
        maxRuns: 3,
      }),
    ).toEqual({ status: "error", code: "SCHEDULE_INVALID" });
    expect(
      classifyMissedRunPolicyV1({
        missedRunPolicy: "skip",
        cron: "* * * * *",
      }),
    ).toEqual({ status: "error", code: "SCHEDULE_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyMissedRunPolicyV1");
    expect(SOURCE).toContain("catch_up_bounded");
    expect(SOURCE).toContain("SCHEDULE_INVALID");
    expect(SOURCE).not.toContain("SCHEDULE_POLICY_INVALID");
    expect(SOURCE).not.toContain("SCHEDULE_DUPLICATE_TICK");
    expect(SOURCE).not.toContain("tool/domain/schedule");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
