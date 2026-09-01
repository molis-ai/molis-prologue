import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyApprovalPolicyV1 } from "../../../src/policy/core/domain/approval-policy.js";

type Expected = Readonly<{
  status: "ok" | "error";
  approvalPolicy?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "approval-policy";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-12-010";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-12/approval-policy.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/policy/core/domain/approval-policy.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "untrusted",
  "on_request",
  "never",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-12-001-B classifyApprovalPolicyV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-12-010");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("approval-policy");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyApprovalPolicyV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { approvalPolicy: row.expected.approvalPolicy },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["approvalPolicy"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden grant extra-key", () => {
    expect(classifyApprovalPolicyV1({})).toEqual({
      status: "error",
      code: "POLICY_INPUT_INVALID",
    });
    expect(classifyApprovalPolicyV1({ approvalPolicy: "" })).toEqual({
      status: "error",
      code: "POLICY_INPUT_INVALID",
    });
    expect(
      classifyApprovalPolicyV1({
        approvalPolicy: "on_request",
        grant: "x",
      }),
    ).toEqual({ status: "error", code: "POLICY_INPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyApprovalPolicyV1");
    expect(SOURCE).toContain("untrusted");
    expect(SOURCE).toContain("on_request");
    expect(SOURCE).toContain("never");
    expect(SOURCE).toContain("POLICY_INPUT_INVALID");
    expect(SOURCE).not.toContain("APPROVAL_POLICY_INVALID");
    expect(SOURCE).not.toContain("sandbox-mode");
    expect(SOURCE).not.toContain("profile");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
