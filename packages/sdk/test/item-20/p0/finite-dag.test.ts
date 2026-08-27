import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateFiniteSkillDagV1 } from "../../../src/skill/core/domain/finite-dag.js";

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
  fixtureId: "FX-ITEM-20-028";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/finite-dag.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/finite-dag.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "legal-path",
  "too-many",
  "extra-key",
  "duplicate-id",
  "dangling-depends",
  "cycle",
  "bad-step",
] as const;

function legalMember(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "step.1",
    capabilityRef: { kind: "tool", id: "tool.read", revision: 1 },
    dependsOn: [],
    inputBindings: [
      {
        from: { kind: "args" },
        sourcePointer: "/args/0",
        targetPointer: "/input/query",
      },
    ],
    outputContractRef: { kind: "app-contract", id: "contract.output", revision: 1 },
    onError: "stop",
    deadlineMs: 1000,
    ...overrides,
  };
}

describe("FX-ITEM-20-028 Finite steps DAG envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-028");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    const tooMany = FIXTURE.cases.find((row) => row.id === "too-many");
    expect(Array.isArray(tooMany?.input.steps) && tooMany.input.steps).toHaveLength(65);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateFiniteSkillDagV1(row.input);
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
    expect(Object.keys(result.value)).toEqual(["steps"]);
    expect(result.value.steps).toHaveLength(row.expected.stepCount ?? 0);
  });

  it("empty steps and self-depends are SKILL_INVALID_MANIFEST", () => {
    expect(validateFiniteSkillDagV1({ steps: [] })).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(
      validateFiniteSkillDagV1({
        steps: [legalMember({ dependsOn: ["step.1"] })],
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("missing compensation target is SKILL_INVALID_MANIFEST", () => {
    expect(
      validateFiniteSkillDagV1({
        steps: [legalMember({ compensationStepId: "step.9" })],
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source calls STEP and does not wrap EXEC or Board DAG", () => {
    expect(SOURCE).toContain("validateFiniteSkillStepV1");
    expect(SOURCE).not.toContain("validateSkillExecutionV1");
    expect(SOURCE).not.toContain("reduceBoardDagV1");
    expect(SOURCE).not.toContain("validatePlanGraphDraftsV1");
    expect(SOURCE).not.toContain("SKILL_DAG_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
