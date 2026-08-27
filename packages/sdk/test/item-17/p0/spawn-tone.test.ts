import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { prepareSubagentSpawnV1 } from "../../../src/subagent/core/domain/spawn.js";
import { validateSubagentSpawnCharacterV1 } from "../../../src/subagent/core/domain/spawn-character.js";
import { validateSubagentSpawnToneV1 } from "../../../src/subagent/core/domain/spawn-tone.js";

type Expected = Readonly<{
  status: "ok" | "error";
  sessionId?: string;
  idempotencyKey?: string;
  refinement?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-17-028";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/spawn-tone.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/spawn-tone.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-character",
  "extra-model",
  "missing-refinement",
  "missing-budget",
  "unknown-tone",
  "extra-root",
  "extra-hash",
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

const LEGAL_TONE = Object.freeze({
  ...LEGAL_SPAWN,
  refinement: "off",
});

describe("FX-ITEM-17-028 spawn refinement envelope Domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-028");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSubagentSpawnToneV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.parentLink)).toBe(true);
    expect(Object.isFrozen(result.value.budget)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "parentLink",
      "budget",
      "idempotencyKey",
      "refinement",
    ]);
    expect(result.value.parentLink.parentSessionRef).toEqual({
      kind: "session",
      id: row.expected.sessionId,
      revision: 1,
    });
    expect(result.value.idempotencyKey).toBe(row.expected.idempotencyKey);
    expect(result.value.refinement).toBe(row.expected.refinement);
    expect(Object.prototype.hasOwnProperty.call(result.value, "characterRef")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "modelResolution")).toBe(false);
  });

  it("SPAWN five-key and CHAR six-key envelopes are independently illegal here", () => {
    expect(prepareSubagentSpawnV1(LEGAL_SPAWN).status).toBe("ok");
    expect(validateSubagentSpawnCharacterV1(LEGAL_CHAR).status).toBe("ok");
    expect(validateSubagentSpawnToneV1(LEGAL_SPAWN)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSubagentSpawnToneV1(LEGAL_CHAR)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(prepareSubagentSpawnV1(LEGAL_TONE)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(validateSubagentSpawnCharacterV1(LEGAL_TONE)).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    const result = validateSubagentSpawnToneV1(LEGAL_TONE);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.refinement).toBe("off");
    expect(result.value.idempotencyKey).toBe("spawn-1");
  });

  it("refinement=on is ok", () => {
    const result = validateSubagentSpawnToneV1({
      ...LEGAL_TONE,
      refinement: "on",
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.refinement).toBe("on");
  });

  it("source calls SPAWN and does not call CHAR/LINK/BUDGET or invent tone codes", () => {
    expect(SOURCE).toContain("prepareSubagentSpawnV1");
    expect(SOURCE).not.toContain("validateSubagentSpawnCharacterV1");
    expect(SOURCE).not.toContain("validateParentLinkV1");
    expect(SOURCE).not.toContain("validateSubagentBudgetV1");
    expect(SOURCE).not.toContain("validateSpawnFanoutV1");
    expect(SOURCE).not.toContain("validateSubagentHandleCoreV1");
    expect(SOURCE).not.toContain("SUBAGENT_TONE_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_REFINEMENT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("checkpoint/domain");
  });
});
