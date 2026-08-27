import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifySkillIntentStateV1 } from "../../../src/skill/core/domain/intent-state.js";
import { validateSkillIntentCoreV1 } from "../../../src/skill/core/domain/intent-core.js";
import { validateFiniteSkillResumeInputV1 } from "../../../src/skill/core/domain/resume-input.js";

type Expected = Readonly<{
  status: "ok" | "error";
  intentId?: string;
  skillId?: string;
  expiresAt?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-050";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/intent-core.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/intent-core.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-run",
  "missing-ref",
  "missing-expiry",
  "wrong-kind",
  "extra-root",
  "empty-expiry",
] as const;

const LEGAL_INTENT = Object.freeze({
  ref: Object.freeze({ kind: "skill-intent", id: "intent.1", revision: 1 }),
  skillRef: Object.freeze({ kind: "skill", id: "skill.1", revision: 1 }),
  expiresAt: "exp.1",
});

const LEGAL_RESUME = Object.freeze({
  runRef: Object.freeze({ kind: "finite-skill-run", id: "run.1", revision: 1 }),
  expectedRevision: 1,
  idempotencyKey: "resume.1",
});

const LEGAL_STATE = Object.freeze({ state: "prepared" });

describe("FX-ITEM-20-050 Skill intent core", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-050");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillIntentCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.isFrozen(result.value.skillRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["ref", "skillRef", "expiresAt"]);
    expect(result.value.ref).toEqual({
      kind: "skill-intent",
      id: row.expected.intentId,
      revision: 1,
    });
    expect(result.value.skillRef).toEqual({
      kind: "skill",
      id: row.expected.skillId,
      revision: 1,
    });
    expect(result.value.expiresAt).toBe(row.expected.expiresAt);
    expect(Object.prototype.hasOwnProperty.call(result.value, "argsHash")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "runRef")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "state")).toBe(false);
  });

  it("RESUME three-key envelope is independently illegal here", () => {
    expect(validateFiniteSkillResumeInputV1(LEGAL_RESUME).status).toBe("ok");
    expect(validateSkillIntentCoreV1(LEGAL_RESUME)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateFiniteSkillResumeInputV1(LEGAL_INTENT)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    const result = validateSkillIntentCoreV1(LEGAL_INTENT);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("intent.1");
    expect(result.value.skillRef.id).toBe("skill.1");
    expect(result.value.expiresAt).toBe("exp.1");
  });

  it("001-H one-key envelope is independently illegal here", () => {
    expect(classifySkillIntentStateV1(LEGAL_STATE).status).toBe("ok");
    expect(validateSkillIntentCoreV1(LEGAL_STATE)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(classifySkillIntentStateV1(LEGAL_INTENT)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
  });

  it("ref.revision=-0 and skillRef.revision=-0 are SKILL_INVALID_MANIFEST", () => {
    expect(
      validateSkillIntentCoreV1({
        ...LEGAL_INTENT,
        ref: { kind: "skill-intent", id: "intent.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    expect(
      validateSkillIntentCoreV1({
        ...LEGAL_INTENT,
        skillRef: { kind: "skill", id: "skill.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source does not call RESUME/001-H or invent intent codes", () => {
    expect(SOURCE).not.toContain("validateFiniteSkillResumeInputV1");
    expect(SOURCE).not.toContain("classifySkillIntentStateV1");
    expect(SOURCE).not.toContain("validateSkillPackFetchInputV1");
    expect(SOURCE).not.toContain("SKILL_INTENT_INVALID");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("checkpoint/domain");
  });
});
