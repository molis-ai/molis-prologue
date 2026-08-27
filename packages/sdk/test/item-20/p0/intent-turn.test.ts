import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSkillIntentRunV1 } from "../../../src/skill/core/domain/intent-run.js";
import { validateSkillIntentTurnV1 } from "../../../src/skill/core/domain/intent-turn.js";

type Expected = Readonly<{
  status: "ok" | "error";
  intentId?: string;
  skillId?: string;
  expiresAt?: string;
  runId?: string;
  turnId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-052";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/intent-turn.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/intent-turn.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-owner",
  "missing-turn",
  "missing-run",
  "wrong-kind",
  "extra-root",
  "extra-state",
] as const;

const LEGAL_RUN = Object.freeze({
  ref: Object.freeze({ kind: "skill-intent", id: "intent.1", revision: 1 }),
  skillRef: Object.freeze({ kind: "skill", id: "skill.1", revision: 1 }),
  expiresAt: "exp.1",
  runRef: Object.freeze({ kind: "agent-run", id: "run.1", revision: 1 }),
});

const LEGAL_TURN = Object.freeze({
  ...LEGAL_RUN,
  turnRef: Object.freeze({ kind: "turn", id: "turn.1", revision: 1 }),
});

describe("FX-ITEM-20-052 Skill intent turnRef envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-052");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillIntentTurnV1(row.input);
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
    expect(Object.isFrozen(result.value.turnRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "ref",
      "skillRef",
      "expiresAt",
      "runRef",
      "turnRef",
    ]);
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
    expect(result.value.turnRef).toEqual({
      kind: "turn",
      id: row.expected.turnId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "argsHash")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "state")).toBe(false);
  });

  it("RUN four-key envelope is independently illegal here", () => {
    expect(validateSkillIntentRunV1(LEGAL_RUN).status).toBe("ok");
    expect(validateSkillIntentTurnV1(LEGAL_RUN)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillIntentRunV1(LEGAL_TURN)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    const result = validateSkillIntentTurnV1(LEGAL_TURN);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.turnRef.id).toBe("turn.1");
    expect(result.value.runRef.id).toBe("run.1");
    expect(result.value.expiresAt).toBe("exp.1");
  });

  it("turnRef.revision=-0 is SKILL_INVALID_MANIFEST", () => {
    expect(
      validateSkillIntentTurnV1({
        ...LEGAL_TURN,
        turnRef: { kind: "turn", id: "turn.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source calls RUN and does not call INTENT/RESUME/001-H or invent turn codes", () => {
    expect(SOURCE).toContain("validateSkillIntentRunV1");
    expect(SOURCE).not.toContain("validateSkillIntentCoreV1");
    expect(SOURCE).not.toContain("validateFiniteSkillResumeInputV1");
    expect(SOURCE).not.toContain("classifySkillIntentStateV1");
    expect(SOURCE).not.toContain("validateSkillPackFetchInputV1");
    expect(SOURCE).not.toContain("SKILL_INTENT_INVALID");
    expect(SOURCE).not.toContain("SKILL_TURN_INVALID");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("checkpoint/domain");
    expect(SOURCE).not.toContain("subagent/domain");
  });
});
