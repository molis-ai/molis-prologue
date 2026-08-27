import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  FINITE_STEP_DEADLINE_MS_MAX,
  FINITE_STEP_DEADLINE_MS_MIN,
  validateFiniteStepDeadlineV1,
} from "../../../src/skill/core/domain/step-deadline.js";

type Expected = Readonly<{
  status: "ok" | "error";
  deadlineMs?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "deadline";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-016";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/step-deadline.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/step-deadline.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["deadline-1", "deadline-300000", "deadline-300001", "extra-key"]);

describe("WO-ITEM-20-001-E validateFiniteStepDeadlineV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-016");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("deadline");
    }
    expect(FINITE_STEP_DEADLINE_MS_MIN).toBe(1);
    expect(FINITE_STEP_DEADLINE_MS_MAX).toBe(300000);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateFiniteStepDeadlineV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { deadlineMs: row.expected.deadlineMs },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["deadlineMs"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects -0 as decode failure, and zero as overflow", () => {
    expect(validateFiniteStepDeadlineV1({ deadlineMs: -0 })).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateFiniteStepDeadlineV1({ deadlineMs: 0 })).toEqual({
      status: "error",
      code: "SKILL_LIMIT_EXCEEDED",
    });
    expect(validateFiniteStepDeadlineV1({})).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(
      validateFiniteStepDeadlineV1({
        deadlineMs: 1,
        onError: "stop",
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source stays a pure domain validator", () => {
    expect(SOURCE).toContain("validateFiniteStepDeadlineV1");
    expect(SOURCE).toContain("300000");
    expect(SOURCE).toContain("SKILL_LIMIT_EXCEEDED");
    expect(SOURCE).not.toContain("SKILL_DEADLINE_INVALID");
    expect(SOURCE).not.toContain("SKILL_DAG_CYCLE");
    expect(SOURCE).not.toContain("finite-limits");
    expect(SOURCE).not.toContain("on-error");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
