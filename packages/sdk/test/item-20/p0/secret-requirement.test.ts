import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSkillSecretRequirementV1 } from "../../../src/skill/core/domain/secret-requirement.js";

type Expected = Readonly<{
  status: "ok" | "error";
  id?: string;
  kind?: string;
  injectionName?: string;
  required?: boolean;
  setupHintCode?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-033";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/secret-requirement.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/secret-requirement.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-env",
  "legal-file",
  "extra-value",
  "extra-path",
  "empty-id",
  "required-one",
  "unknown-kind",
  "extra-root",
] as const;

describe("FX-ITEM-20-033 SkillSecretRequirement envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-033");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillSecretRequirementV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "id",
      "kind",
      "injectionName",
      "required",
      "setupHintCode",
    ]);
    expect(result.value.id).toBe(row.expected.id);
    expect(result.value.kind).toBe(row.expected.kind);
    expect(result.value.injectionName).toBe(row.expected.injectionName);
    expect(result.value.required).toBe(row.expected.required);
    expect(result.value.setupHintCode).toBe(row.expected.setupHintCode);
  });

  it("NUL id is SKILL_INVALID_MANIFEST", () => {
    expect(
      validateSkillSecretRequirementV1({
        id: "openai\0key",
        kind: "environment",
        injectionName: "OPENAI_API_KEY",
        required: true,
        setupHintCode: "setup.openai",
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source does not wrap CORE/plugin or persist", () => {
    expect(SOURCE).not.toContain("classifySkillSecretKindV1");
    expect(SOURCE).not.toContain("classifyPluginSecretKindV1");
    expect(SOURCE).not.toContain("validatePluginSecretRequirementV1");
    expect(SOURCE).not.toContain("SKILL_SECRET_KIND_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
  });
});
