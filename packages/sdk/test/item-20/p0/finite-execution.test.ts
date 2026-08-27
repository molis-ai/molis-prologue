import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateFiniteSkillExecutionV1 } from "../../../src/skill/core/domain/finite-execution.js";

type Expected = Readonly<{
  status: "ok" | "error";
  stepCount?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-029";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/finite-execution.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/finite-execution.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "legal-path",
  "dummy-member",
  "inline-kind",
  "extra-key",
  "count-mismatch",
  "cycle",
  "too-many",
] as const;

describe("FX-ITEM-20-029 finite execution + DAG envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-029");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateFiniteSkillExecutionV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.steps)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["kind", "limits", "steps"]);
    expect(result.value.kind).toBe("finite");
    expect("stepCount" in result.value).toBe(false);
    expect(result.value.steps).toHaveLength(row.expected.stepCount ?? 0);
    expect(result.value.limits.totalSteps).toBe(row.expected.stepCount ?? 0);
  });

  it("source calls EXEC and DAG and does not wrap INLINE or STEP", () => {
    expect(SOURCE).toContain("validateSkillExecutionV1");
    expect(SOURCE).toContain("validateFiniteSkillDagV1");
    expect(SOURCE).not.toContain("validateSkillInlineForkContentV1");
    expect(SOURCE).not.toContain("validateFiniteSkillStepV1");
    expect(SOURCE).not.toContain("reduceBoardDagV1");
    expect(SOURCE).not.toContain("SKILL_FINITE_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
  });
});
