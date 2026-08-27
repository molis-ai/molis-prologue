import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { prepareBoardSetGoalV1 } from "../../../src/taskboard/core/domain/set-goal.js";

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
  fixtureId: "FX-ITEM-09-027";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/set-goal.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/set-goal.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-key",
  "empty-outcome",
  "unknown-algorithm",
  "budget-zero-iterations",
  "empty-summary",
] as const;

describe("FX-ITEM-09-027 setGoal envelope Domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-027");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = prepareBoardSetGoalV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.goal)).toBe(true);
    expect(result.value.boardRef).toEqual({ kind: "task-board", id: "b1", revision: 1 });
    expect(result.value.expectedRevision).toBe(1);
    expect(result.value.idempotencyKey).toBe("set-goal-1");
    expect(result.value.goal.outcome).toBe("Ship");
    expect(result.value.goal.constraints).toEqual([]);
    expect(result.value.goal.verification).toEqual({ algorithm: "goal-v1" });
  });

  it("zero expectedRevision is GOAL_INVALID", () => {
    const result = prepareBoardSetGoalV1({
      boardRef: { kind: "task-board", id: "b1", revision: 1 },
      expectedRevision: 0,
      idempotencyKey: "set-goal-1",
      goal: {
        outcome: "Ship",
        constraints: [],
        verification: { algorithm: "goal-v1" },
      },
    });
    expect(result).toEqual({ status: "error", code: "GOAL_INVALID" });
  });

  it("source must call 011-A and 011-B and must not persist", () => {
    expect(SOURCE).toContain("import { validateGoalOutcomeV1 }");
    expect(SOURCE).toContain("validateGoalOutcomeV1(");
    expect(SOURCE).toContain("validateGoalClosedTypesV1(");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("BOARD_REVISION_CONFLICT");
    expect(SOURCE).not.toContain("IDEMPOTENCY_CONFLICT");
    expect(SOURCE).not.toContain("DEPENDENCY_INVALID");
  });
});
