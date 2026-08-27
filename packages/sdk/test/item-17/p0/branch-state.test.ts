import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyBranchStateV1 } from "../../../src/subagent/core/domain/branch-state.js";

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
  fixtureId: "FX-ITEM-17-017";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/branch-state.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/branch-state.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["active", "promoted", "archived", "unknown-literal", "extra-key"]);

describe("WO-ITEM-17-001-E classifyBranchStateV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-017");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("state");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyBranchStateV1(row.input);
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

  it("rejects missing field, empty string, and forbidden parentSessionRef extra-key", () => {
    expect(classifyBranchStateV1({})).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(classifyBranchStateV1({ state: "" })).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(
      classifyBranchStateV1({
        state: "promoted",
        parentSessionRef: "session:1",
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyBranchStateV1");
    expect(SOURCE).toContain("active");
    expect(SOURCE).toContain("promoted");
    expect(SOURCE).toContain("archived");
    expect(SOURCE).toContain("SUBAGENT_ASSIGNMENT_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_BRANCH_STATE_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_STATE_CONFLICT");
    expect(SOURCE).not.toContain("SUBAGENT_NOT_FOUND");
    expect(SOURCE).not.toContain("permission-impact");
    expect(SOURCE).not.toContain("lease-state");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
