import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { prepareSubagentSpawnV1 } from "../../../src/subagent/core/domain/spawn.js";
import { validateSubagentSpawnCharacterV1 } from "../../../src/subagent/core/domain/spawn-character.js";

type Expected = Readonly<{
  status: "ok" | "error";
  characterId?: string;
  sessionId?: string;
  idempotencyKey?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-17-024";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/spawn-character.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/spawn-character.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-model",
  "missing-character",
  "missing-budget",
  "wrong-kind",
  "extra-root",
  "extra-skills",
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

const LEGAL_CHAR = Object.freeze({
  ...LEGAL_SPAWN,
  characterRef: Object.freeze({ kind: "character", id: "ch.1", revision: 1 }),
});

describe("FX-ITEM-17-024 spawn characterRef envelope Domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-024");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSubagentSpawnCharacterV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.parentLink)).toBe(true);
    expect(Object.isFrozen(result.value.characterRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "parentLink",
      "budget",
      "idempotencyKey",
      "characterRef",
    ]);
    expect(result.value.parentLink.parentSessionRef).toEqual({
      kind: "session",
      id: row.expected.sessionId,
      revision: 1,
    });
    expect(result.value.idempotencyKey).toBe(row.expected.idempotencyKey);
    expect(result.value.characterRef).toEqual({
      kind: "character",
      id: row.expected.characterId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "modelResolution")).toBe(false);
  });

  it("SPAWN five-key envelope is independently illegal here", () => {
    expect(prepareSubagentSpawnV1(LEGAL_SPAWN).status).toBe("ok");
    expect(validateSubagentSpawnCharacterV1(LEGAL_SPAWN)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(prepareSubagentSpawnV1(LEGAL_CHAR)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    const result = validateSubagentSpawnCharacterV1(LEGAL_CHAR);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.characterRef.id).toBe("ch.1");
    expect(result.value.idempotencyKey).toBe("spawn-1");
  });

  it("characterRef.revision=-0 is SUBAGENT_ASSIGNMENT_INVALID", () => {
    expect(
      validateSubagentSpawnCharacterV1({
        ...LEGAL_CHAR,
        characterRef: { kind: "character", id: "ch.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("source calls SPAWN and does not call LINK/BUDGET or invent character codes", () => {
    expect(SOURCE).toContain("prepareSubagentSpawnV1");
    expect(SOURCE).not.toContain("validateParentLinkV1");
    expect(SOURCE).not.toContain("validateSubagentBudgetV1");
    expect(SOURCE).not.toContain("validateSpawnFanoutV1");
    expect(SOURCE).not.toContain("SUBAGENT_CHARACTER_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("checkpoint/domain");
  });
});
