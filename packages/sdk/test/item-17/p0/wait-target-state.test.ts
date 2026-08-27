import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyWaitTargetStateV1 } from "../../../src/subagent/core/domain/wait-target-state.js";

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
  fixtureId: "FX-ITEM-17-014";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/wait-target-state.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/wait-target-state.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "running",
  "waiting",
  "terminal",
  "unavailable",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-17-001-B classifyWaitTargetStateV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-014");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("state");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyWaitTargetStateV1(row.input);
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

  it("rejects missing field, empty string, and forbidden sessionRef extra-key", () => {
    expect(classifyWaitTargetStateV1({})).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(classifyWaitTargetStateV1({ state: "" })).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(
      classifyWaitTargetStateV1({
        state: "terminal",
        sessionRef: "session:1",
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyWaitTargetStateV1");
    expect(SOURCE).toContain("running");
    expect(SOURCE).toContain("waiting");
    expect(SOURCE).toContain("terminal");
    expect(SOURCE).toContain("unavailable");
    expect(SOURCE).toContain("SUBAGENT_ASSIGNMENT_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_WAIT_STATE_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_OUTCOME_UNKNOWN");
    expect(SOURCE).not.toContain("SUBAGENT_NOT_FOUND");
    expect(SOURCE).not.toContain("lease-state");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
