import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { prepareSubagentSpawnV1 } from "../../../src/subagent/core/domain/spawn.js";
import { validateSubagentSpawnCharacterV1 } from "../../../src/subagent/core/domain/spawn-character.js";
import { validateSubagentSpawnJoinV1 } from "../../../src/subagent/core/domain/spawn-join.js";
import { validateSubagentSpawnToneV1 } from "../../../src/subagent/core/domain/spawn-tone.js";

type Expected = Readonly<{
  status: "ok" | "error";
  sessionId?: string;
  idempotencyKey?: string;
  refinement?: string;
  characterId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-17-051";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/spawn-join.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/spawn-join.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-model",
  "extra-hash",
  "missing-character",
  "missing-refinement",
  "wrong-kind",
  "extra-root",
  "extra-allowlist",
] as const;

const LEGAL_SPAWN = Object.freeze({
  parentSessionRef: Object.freeze({ kind: "session", id: "s1", revision: 1 }),
  parentOperationRef: Object.freeze({ kind: "operation", id: "op.1", revision: 1 }),
  assignmentRef: Object.freeze({ kind: "task-assignment", id: "as.1", revision: 1 }),
  budget: Object.freeze({
    maxTurns: 1,
    maxModelTokens: 1,
    maxToolCalls: 1,
    maxDurationMs: 1,
  }),
  idempotencyKey: "spawn-1",
});

const LEGAL_CHARACTER_REF = Object.freeze({
  kind: "character" as const,
  id: "ch.1",
  revision: 1,
});

const LEGAL_CHAR = Object.freeze({
  ...LEGAL_SPAWN,
  characterRef: LEGAL_CHARACTER_REF,
});

const LEGAL_TONE = Object.freeze({
  ...LEGAL_SPAWN,
  refinement: "off",
});

const LEGAL_JOIN = Object.freeze({
  ...LEGAL_TONE,
  characterRef: LEGAL_CHARACTER_REF,
});

describe("FX-ITEM-17-051 spawn TONE+characterRef envelope Domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-051");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSubagentSpawnJoinV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("SUBAGENT_JOIN_INVALID");
      expect(result.status === "error" && result.code).not.toBe("SUBAGENT_CHARACTER_INVALID");
      expect(result.status === "error" && result.code).not.toBe("SUBAGENT_TONE_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.parentLink)).toBe(true);
    expect(Object.isFrozen(result.value.budget)).toBe(true);
    expect(Object.isFrozen(result.value.characterRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "parentLink",
      "budget",
      "idempotencyKey",
      "refinement",
      "characterRef",
    ]);
    expect(result.value.parentLink.parentSessionRef).toEqual({
      kind: "session",
      id: row.expected.sessionId,
      revision: 1,
    });
    expect(result.value.idempotencyKey).toBe(row.expected.idempotencyKey);
    expect(result.value.refinement).toBe(row.expected.refinement);
    expect(result.value.characterRef).toEqual({
      kind: "character",
      id: row.expected.characterId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "modelResolution")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "toolAllowlist")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "fingerprint")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "persist")).toBe(false);
  });

  it("TONE six-key, CHAR six-key and SPAWN five-key envelopes are independently illegal here", () => {
    expect(validateSubagentSpawnToneV1(LEGAL_TONE).status).toBe("ok");
    expect(validateSubagentSpawnCharacterV1(LEGAL_CHAR).status).toBe("ok");
    expect(prepareSubagentSpawnV1(LEGAL_SPAWN).status).toBe("ok");
    expect(validateSubagentSpawnJoinV1(LEGAL_TONE)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSubagentSpawnJoinV1(LEGAL_CHAR)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSubagentSpawnJoinV1(LEGAL_SPAWN)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSubagentSpawnToneV1(LEGAL_JOIN)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    const result = validateSubagentSpawnJoinV1(LEGAL_JOIN);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.characterRef).toEqual(LEGAL_CHARACTER_REF);
    expect(result.value.refinement).toBe("off");
    expect(result.value.idempotencyKey).toBe("spawn-1");
  });

  it("characterRef.revision=-0 is SUBAGENT_ASSIGNMENT_INVALID", () => {
    expect(
      validateSubagentSpawnJoinV1({
        ...LEGAL_JOIN,
        characterRef: { kind: "character", id: "ch.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("source extracts TONE and does not invent join codes", () => {
    expect(SOURCE).toContain("validateSubagentSpawnToneV1");
    expect(SOURCE).not.toContain("validateSubagentSpawnCharacterV1");
    expect(SOURCE).not.toContain("prepareSubagentSpawnV1");
    expect(SOURCE).not.toContain("validateParentLinkV1");
    expect(SOURCE).not.toContain("validateSubagentBudgetV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("SUBAGENT_JOIN_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_CHARACTER_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_TONE_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("hooks/domain");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
  });
});
