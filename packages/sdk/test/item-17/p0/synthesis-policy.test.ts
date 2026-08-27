import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifySynthesisPolicyV1 } from "../../../src/subagent/core/domain/synthesis-policy.js";

type Expected = Readonly<{
  status: "ok" | "error";
  policy?: string;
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
  fixtureId: "FX-ITEM-17-015";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/synthesis-policy.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/synthesis-policy.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "require_all",
  "allow_partial",
  "fail_fast",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-17-001-C classifySynthesisPolicyV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-015");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("policy");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifySynthesisPolicyV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { policy: row.expected.policy },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["policy"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden budget extra-key", () => {
    expect(classifySynthesisPolicyV1({})).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(classifySynthesisPolicyV1({ policy: "" })).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(
      classifySynthesisPolicyV1({
        policy: "fail_fast",
        budget: {},
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifySynthesisPolicyV1");
    expect(SOURCE).toContain("require_all");
    expect(SOURCE).toContain("allow_partial");
    expect(SOURCE).toContain("fail_fast");
    expect(SOURCE).toContain("SUBAGENT_ASSIGNMENT_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_SYNTHESIS_POLICY_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_BUDGET_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_NOT_FOUND");
    expect(SOURCE).not.toContain("lease-state");
    expect(SOURCE).not.toContain("wait-target-state");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
