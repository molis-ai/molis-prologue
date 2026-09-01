import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifySkillIntentStateV1 } from "../../../src/skill/core/domain/intent-state.js";

type Expected = Readonly<{
  status: "ok" | "error";
  state?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "state";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-019";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/intent-state.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/intent-state.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "prepared",
  "accepted",
  "rejected",
  "expired",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-20-001-H classifySkillIntentStateV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-019");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("state");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifySkillIntentStateV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { state: row.expected.state },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["state"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden expiresAt", () => {
    expect(classifySkillIntentStateV1({})).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(classifySkillIntentStateV1({ state: "" })).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(
      classifySkillIntentStateV1({
        state: "prepared",
        expiresAt: "2026-08-16T00:00:00Z",
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifySkillIntentStateV1");
    expect(SOURCE).toContain("prepared");
    expect(SOURCE).toContain("SKILL_INVALID_MANIFEST");
    expect(SOURCE).not.toContain("SKILL_INTENT_STATE_INVALID");
    expect(SOURCE).not.toContain("SKILL_REVISION_CONFLICT");
    expect(SOURCE).not.toContain("SKILL_NOT_FOUND");
    expect(SOURCE).not.toContain("skill-state");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
