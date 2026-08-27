import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  FINITE_SKILL_CAPABILITY_CALLS_MAX,
  FINITE_SKILL_MODEL_CALLS_MAX,
  FINITE_SKILL_TOTAL_STEPS_MAX,
  validateFiniteSkillLimitsV1,
} from "../../../src/skill/core/domain/finite-limits.js";

type Expected = Readonly<{
  status: "ok" | "error";
  totalSteps?: number;
  modelCalls?: number;
  capabilityCalls?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "limits";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-012";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/finite-limits.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/finite-limits.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "lower-bounds",
  "total-steps-64",
  "total-steps-65",
  "extra-key",
]);

describe("WO-ITEM-20-001-A validateFiniteSkillLimitsV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-012");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("limits");
    }
    expect(FINITE_SKILL_TOTAL_STEPS_MAX).toBe(64);
    expect(FINITE_SKILL_MODEL_CALLS_MAX).toBe(16);
    expect(FINITE_SKILL_CAPABILITY_CALLS_MAX).toBe(64);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateFiniteSkillLimitsV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: {
        totalSteps: row.expected.totalSteps,
        modelCalls: row.expected.modelCalls,
        capabilityCalls: row.expected.capabilityCalls,
      },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["totalSteps", "modelCalls", "capabilityCalls"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects -0 as decode failure, not range overflow", () => {
    expect(
      validateFiniteSkillLimitsV1({
        totalSteps: -0,
        modelCalls: 0,
        capabilityCalls: 0,
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    expect(Object.is(-0, -0)).toBe(true);
  });

  it("rejects remaining upper bounds, missing fields, and forbidden deadline", () => {
    expect(
      validateFiniteSkillLimitsV1({ totalSteps: 1, modelCalls: 16, capabilityCalls: 64 }),
    ).toEqual({
      status: "ok",
      value: { totalSteps: 1, modelCalls: 16, capabilityCalls: 64 },
    });
    expect(
      validateFiniteSkillLimitsV1({ totalSteps: 1, modelCalls: 17, capabilityCalls: 0 }),
    ).toEqual({ status: "error", code: "SKILL_LIMIT_EXCEEDED" });
    expect(
      validateFiniteSkillLimitsV1({ totalSteps: 1, modelCalls: 0, capabilityCalls: 65 }),
    ).toEqual({ status: "error", code: "SKILL_LIMIT_EXCEEDED" });
    expect(validateFiniteSkillLimitsV1({ totalSteps: 1, modelCalls: 0 })).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(
      validateFiniteSkillLimitsV1({
        totalSteps: 1,
        modelCalls: 0,
        capabilityCalls: 0,
        deadline: 1000,
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source stays a pure domain validator", () => {
    expect(SOURCE).toContain("validateFiniteSkillLimitsV1");
    expect(SOURCE).toContain("64");
    expect(SOURCE).toContain("16");
    expect(SOURCE).toContain("SKILL_LIMIT_EXCEEDED");
    expect(SOURCE).not.toContain("SKILL_LIMITS_INVALID");
    expect(SOURCE).not.toContain("SKILL_DAG_CYCLE");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
