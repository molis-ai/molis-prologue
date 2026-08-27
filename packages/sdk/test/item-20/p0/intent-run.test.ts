import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSkillIntentCoreV1 } from "../../../src/skill/core/domain/intent-core.js";
import { validateSkillIntentRunV1 } from "../../../src/skill/core/domain/intent-run.js";

type Expected = Readonly<{
  status: "ok" | "error";
  intentId?: string;
  skillId?: string;
  expiresAt?: string;
  runId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-051";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/intent-run.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/intent-run.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-turn",
  "missing-run",
  "missing-expiry",
  "wrong-kind",
  "extra-root",
  "extra-state",
] as const;

const LEGAL_INTENT = Object.freeze({
  ref: Object.freeze({ kind: "skill-intent", id: "intent.1", revision: 1 }),
  skillRef: Object.freeze({ kind: "skill", id: "skill.1", revision: 1 }),
  expiresAt: "exp.1",
});

const LEGAL_RUN = Object.freeze({
  ...LEGAL_INTENT,
  runRef: Object.freeze({ kind: "agent-run", id: "run.1", revision: 1 }),
});

describe("FX-ITEM-20-051 Skill intent runRef envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-051");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillIntentRunV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.isFrozen(result.value.runRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["ref", "skillRef", "expiresAt", "runRef"]);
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
    expect(result.value.runRef).toEqual({
      kind: "agent-run",
      id: row.expected.runId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "argsHash")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "turnRef")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "state")).toBe(false);
  });

  it("INTENT three-key envelope is independently illegal here", () => {
    expect(validateSkillIntentCoreV1(LEGAL_INTENT).status).toBe("ok");
    expect(validateSkillIntentRunV1(LEGAL_INTENT)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillIntentCoreV1(LEGAL_RUN)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    const result = validateSkillIntentRunV1(LEGAL_RUN);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.runRef.id).toBe("run.1");
    expect(result.value.expiresAt).toBe("exp.1");
  });

  it("runRef.revision=-0 is SKILL_INVALID_MANIFEST", () => {
    expect(
      validateSkillIntentRunV1({
        ...LEGAL_RUN,
        runRef: { kind: "agent-run", id: "run.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source calls INTENT and does not call RESUME/001-H or invent intent codes", () => {
    expect(SOURCE).toContain("validateSkillIntentCoreV1");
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
