import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSkillTriggerV1 } from "../../../src/skill/core/domain/trigger.js";

type Expected = Readonly<{
  status: "ok" | "error";
  userInvocable?: boolean;
  autoInvocable?: boolean;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-032";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/trigger.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(new URL("../../../src/skill/core/domain/trigger.ts", import.meta.url), "utf8");
const CASE_IDS = [
  "legal-both-true",
  "legal-user-only",
  "extra-timeout",
  "extra-execution",
  "extra-secrets",
  "enabled-one",
  "extra-trigger",
  "extra-root",
] as const;

describe("FX-ITEM-20-032 SkillManifest trigger envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-032");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillTriggerV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.trigger)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["trigger"]);
    expect(Object.keys(result.value.trigger)).toEqual(["userInvocable", "autoInvocable"]);
    expect(result.value.trigger.userInvocable).toBe(row.expected.userInvocable);
    expect(result.value.trigger.autoInvocable).toBe(row.expected.autoInvocable);
  });

  it("string autoInvocable and missing autoInvocable are SKILL_INVALID_MANIFEST", () => {
    expect(
      validateSkillTriggerV1({
        trigger: { userInvocable: true, autoInvocable: "true" },
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    expect(
      validateSkillTriggerV1({
        trigger: { userInvocable: true },
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source does not wrap CORE/ID/EXEC or persist", () => {
    expect(SOURCE).not.toContain("validateSkillManifestCoreV1");
    expect(SOURCE).not.toContain("validateSkillManifestIdentityV1");
    expect(SOURCE).not.toContain("validateSkillExecutionV1");
    expect(SOURCE).not.toContain("classifySkillIdempotencyV1");
    expect(SOURCE).not.toContain("SKILL_TRIGGER_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
  });
});
