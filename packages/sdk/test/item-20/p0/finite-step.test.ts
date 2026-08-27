import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateFiniteSkillStepV1 } from "../../../src/skill/core/domain/finite-step.js";

type Expected = Readonly<{
  status: "ok" | "error";
  onError?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-027";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/finite-step.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/finite-step.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-stop",
  "deadline-exceeded",
  "unknown-onError",
  "empty-id",
  "extra-key",
  "duplicate-depends",
  "extra-root",
  "bad-binding",
] as const;

function legalStep(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    step: {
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
    },
  };
}

describe("FX-ITEM-20-027 FiniteSkillStep envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-027");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateFiniteSkillStepV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.capabilityRef)).toBe(true);
    expect(Object.isFrozen(result.value.outputContractRef)).toBe(true);
    expect(Object.isFrozen(result.value.dependsOn)).toBe(true);
    expect(Object.isFrozen(result.value.inputBindings)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "id",
      "capabilityRef",
      "dependsOn",
      "inputBindings",
      "outputContractRef",
      "onError",
      "deadlineMs",
    ]);
    expect(result.value.onError).toBe(row.expected.onError);
    expect(result.value.dependsOn).toEqual([]);
    expect(result.value.inputBindings).toHaveLength(1);
    expect("compensationStepId" in result.value).toBe(false);
  });

  it("NUL id is SKILL_INVALID_MANIFEST", () => {
    const result = validateFiniteSkillStepV1(legalStep({ id: "step.\0x" }));
    expect(result).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("outputContractRef revision -0 is SKILL_INVALID_MANIFEST", () => {
    const result = validateFiniteSkillStepV1(
      legalStep({
        outputContractRef: { kind: "app-contract", id: "contract.output", revision: -0 },
      }),
    );
    expect(result).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("optional compensationStepId is frozen when present", () => {
    const result = validateFiniteSkillStepV1(legalStep({ compensationStepId: "step.2" }));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.keys(result.value)).toEqual([
      "id",
      "capabilityRef",
      "dependsOn",
      "inputBindings",
      "outputContractRef",
      "onError",
      "deadlineMs",
      "compensationStepId",
    ]);
    expect(result.value.compensationStepId).toBe("step.2");
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("empty inputBindings is ok; undefined compensationStepId is extra", () => {
    const emptyBindings = validateFiniteSkillStepV1(legalStep({ inputBindings: [] }));
    expect(emptyBindings.status).toBe("ok");
    if (emptyBindings.status !== "ok") throw new Error("expected ok");
    expect(emptyBindings.value.inputBindings).toEqual([]);
    const undefinedCompensation = validateFiniteSkillStepV1(
      legalStep({ compensationStepId: undefined }),
    );
    expect(undefinedCompensation).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source calls 001-D / 001-E / CAP / BIND and does not wrap EXEC", () => {
    expect(SOURCE).toContain("classifyFiniteStepOnErrorV1");
    expect(SOURCE).toContain("validateFiniteStepDeadlineV1");
    expect(SOURCE).toContain("validateFiniteStepCapabilityRefV1");
    expect(SOURCE).toContain("validateFiniteSkillBindingV1");
    expect(SOURCE).not.toContain("validateSkillExecutionV1");
    expect(SOURCE).not.toContain("SKILL_STEP_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
