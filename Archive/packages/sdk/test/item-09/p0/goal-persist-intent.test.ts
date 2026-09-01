import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { prepareBoardGoalPersistIntentV1 } from "../../../src/taskboard/core/domain/goal-persist-intent.js";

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
  fixtureId: "FX-ITEM-09-029";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/goal-persist-intent.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/goal-persist-intent.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-set",
  "legal-clear",
  "extra-key",
  "unknown-command",
  "empty-outcome",
  "clear-with-goal",
] as const;
const DIGEST = /^sha256:[0-9a-f]{64}$/;

describe("FX-ITEM-09-029 Goal persist-intent Domain", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-029");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = prepareBoardGoalPersistIntentV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.persistIntent)).toBe(true);
    expect(result.value.kind).toBe("task-board-entry");
    expect(result.value.codecId).toBe("task-board-entry-v1");
    expect(result.value.persistIntent.kind).toBe("task-board-entry");
    expect(result.value.persistIntent.codecId).toBe("task-board-entry-v1");
    expect(result.value.inputFingerprint).toMatch(DIGEST);
    expect(result.value.persistIntent.inputFingerprint).toBe(result.value.inputFingerprint);
    if (row.id === "legal-set") {
      expect(result.value.command).toBe("set");
      expect(result.value.persistIntent.goal?.outcome).toBe("Ship");
    }
    if (row.id === "legal-clear") {
      expect(result.value.command).toBe("clear");
      expect(result.value.persistIntent.goal).toBeUndefined();
    }
  });

  it("same legal-set envelope yields the same fingerprint", () => {
    const input = FIXTURE.cases[0]?.input;
    if (input === undefined) throw new Error("missing legal-set");
    const first = prepareBoardGoalPersistIntentV1(input);
    const second = prepareBoardGoalPersistIntentV1(input);
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") return;
    expect(first.value.inputFingerprint).toBe(second.value.inputFingerprint);
  });

  it("source calls 011-C/D and leftover-pins kind/codec/tag without Store", () => {
    expect(SOURCE).toContain("prepareBoardSetGoalV1(");
    expect(SOURCE).toContain("prepareBoardClearGoalV1(");
    expect(SOURCE).toContain("sha256Digest");
    expect(SOURCE).toContain("encodeCanonicalJsonValueV1");
    expect(SOURCE).toContain("task-board-entry");
    expect(SOURCE).toContain("task-board-entry-v1");
    expect(SOURCE).toContain("prologue.taskboard.goal.v1");
    expect(SOURCE).not.toContain("goal-entry");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../session");
    expect(SOURCE).not.toContain("BOARD_REVISION_CONFLICT");
    expect(SOURCE).not.toContain("computeAtomicCommitFingerprint");
  });
});
