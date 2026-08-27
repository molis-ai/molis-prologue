import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { prepareSubagentSpawnV1 } from "../../../src/subagent/core/domain/spawn.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-17-023";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/spawn.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/spawn.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-key",
  "missing-key",
  "zero-turns",
  "bad-session-kind",
] as const;
const LEGAL_VALUE = Object.freeze({
  parentLink: Object.freeze({
    parentSessionRef: Object.freeze({ kind: "session", id: "s1", revision: 1 }),
    parentOperationRef: Object.freeze({ kind: "operation", id: "op.1", revision: 1 }),
    assignmentRef: Object.freeze({ kind: "task-assignment", id: "as.1", revision: 1 }),
  }),
  budget: Object.freeze({
    maxTurns: 1,
    maxModelTokens: 1,
    maxToolCalls: 1,
    maxDurationMs: 1,
  }),
  idempotencyKey: "spawn-1",
});

describe("FX-ITEM-17-023 spawn envelope Domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-023");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = prepareSubagentSpawnV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(result.value).toEqual(LEGAL_VALUE);
  });

  it("empty and NUL idempotencyKey are SUBAGENT_ASSIGNMENT_INVALID", () => {
    const base = FIXTURE.cases[0]?.input;
    expect(base).toBeDefined();
    if (base === undefined) return;
    expect(prepareSubagentSpawnV1({ ...base, idempotencyKey: "" })).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(prepareSubagentSpawnV1({ ...base, idempotencyKey: "a\0b" })).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
  });

  it("source calls LINK and BUDGET and does not invent persist tag", () => {
    expect(SOURCE).toContain("validateParentLinkV1(");
    expect(SOURCE).toContain("validateSubagentBudgetV1(");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("prologue.subagent");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
