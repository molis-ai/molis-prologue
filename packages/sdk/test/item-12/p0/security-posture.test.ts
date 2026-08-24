import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifySecurityPostureV1 } from "../../../src/policy/core/domain/security-posture.js";

type Expected = Readonly<{
  status: "ok" | "error";
  posture?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "security-posture";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-12-011";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-12/security-posture.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/policy/core/domain/security-posture.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "strict",
  "auto",
  "dangerous",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-12-001-C classifySecurityPostureV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-12-011");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("security-posture");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifySecurityPostureV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { posture: row.expected.posture },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["posture"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden approvalPolicy extra-key", () => {
    expect(classifySecurityPostureV1({})).toEqual({
      status: "error",
      code: "POLICY_INPUT_INVALID",
    });
    expect(classifySecurityPostureV1({ posture: "" })).toEqual({
      status: "error",
      code: "POLICY_INPUT_INVALID",
    });
    expect(
      classifySecurityPostureV1({
        posture: "auto",
        approvalPolicy: "never",
      }),
    ).toEqual({ status: "error", code: "POLICY_INPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifySecurityPostureV1");
    expect(SOURCE).toContain("strict");
    expect(SOURCE).toContain("auto");
    expect(SOURCE).toContain("dangerous");
    expect(SOURCE).toContain("POLICY_INPUT_INVALID");
    expect(SOURCE).not.toContain("SECURITY_POSTURE_INVALID");
    expect(SOURCE).not.toContain("sandbox-mode");
    expect(SOURCE).not.toContain("approval-policy");
    expect(SOURCE).not.toContain("profile");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
