import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateFiniteSkillBindingV1 } from "../../../src/skill/core/domain/binding.js";

type Expected = Readonly<{
  status: "ok" | "error";
  fromKind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-026";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/binding.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/binding.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-args",
  "legal-step",
  "unknown-from",
  "extra-depends",
  "empty-source",
  "extra-root",
] as const;

describe("FX-ITEM-20-026 FiniteSkillBinding envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-026");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateFiniteSkillBindingV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.from)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["from", "sourcePointer", "targetPointer"]);
    expect(result.value.from.kind).toBe(row.expected.fromKind);
  });

  it("NUL targetPointer is SKILL_INVALID_MANIFEST", () => {
    const result = validateFiniteSkillBindingV1({
      binding: {
        from: { kind: "args" },
        sourcePointer: "/args/0",
        targetPointer: "/input/\0query",
      },
    });
    expect(result).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source calls 001-J and does not parse JSON Pointer or wrap CAP", () => {
    expect(SOURCE).toContain("classifyFiniteStepBindingFromV1");
    expect(SOURCE).not.toContain("validateFiniteStepCapabilityRefV1");
    expect(SOURCE).not.toContain("validateSkillExecutionV1");
    expect(SOURCE).not.toContain("SKILL_BINDING_INVALID");
    expect(SOURCE).not.toContain("SKILL_POINTER_INVALID");
    expect(SOURCE).not.toContain("JSON Pointer");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
