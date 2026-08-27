import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyBoardFailurePolicyV1 } from "../../../src/taskboard/core/domain/failure-policy.js";

type Expected = Readonly<{
  status: "ok" | "error";
  failurePolicy?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "policy";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-009";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/failure-policy.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/failure-policy.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "fail-dependents",
  "cancel-dependents",
  "block-dependents",
  "missing-field",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-09-001-A classifyBoardFailurePolicyV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-009");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("policy");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyBoardFailurePolicyV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { failurePolicy: row.expected.failurePolicy },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["failurePolicy"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects forbidden nodes and empty-string policy", () => {
    expect(
      classifyBoardFailurePolicyV1({
        failurePolicy: "fail-dependents",
        nodes: [],
      }),
    ).toEqual({ status: "error", code: "FAILURE_POLICY_INVALID" });
    expect(classifyBoardFailurePolicyV1({ failurePolicy: "" })).toEqual({
      status: "error",
      code: "FAILURE_POLICY_INVALID",
    });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyBoardFailurePolicyV1");
    expect(SOURCE).toContain("fail-dependents");
    expect(SOURCE).toContain("FAILURE_POLICY_INVALID");
    expect(SOURCE).not.toContain("BOARD_CYCLE");
    expect(SOURCE).not.toContain("NODE_TRANSITION_INVALID");
    expect(SOURCE).not.toContain("BOARD_POLICY_INVALID");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
