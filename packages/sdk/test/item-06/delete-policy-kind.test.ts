import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyDeletePolicyV1 } from "../../src/admin/core/domain/delete-policy-kind.js";

type Expected = Readonly<{
  status: "ok" | "error";
  policy?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "delete-policy";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-06-008";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-06/delete-policy-kind.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/admin/core/domain/delete-policy-kind.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "preserve_frozen_snapshot",
  "revoke_on_next_use",
  "deny_while_referenced",
  "unknown-literal",
  "hyphen-literal",
  "extra-key",
]);

describe("WO-ITEM-06-004-A classifyDeletePolicyV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-06-008");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("delete-policy");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyDeletePolicyV1(row.input);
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

  it("rejects missing field, empty string, preserve literal, and forbidden capability extra-key", () => {
    expect(classifyDeletePolicyV1({})).toEqual({
      status: "error",
      code: "ADMIN_INPUT_INVALID",
    });
    expect(classifyDeletePolicyV1({ policy: "" })).toEqual({
      status: "error",
      code: "ADMIN_INPUT_INVALID",
    });
    expect(classifyDeletePolicyV1({ policy: "preserve" })).toEqual({
      status: "error",
      code: "ADMIN_INPUT_INVALID",
    });
    expect(
      classifyDeletePolicyV1({
        policy: "revoke_on_next_use",
        capability: "enabled",
      }),
    ).toEqual({ status: "error", code: "ADMIN_INPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyDeletePolicyV1");
    expect(SOURCE).toContain("preserve_frozen_snapshot");
    expect(SOURCE).toContain("revoke_on_next_use");
    expect(SOURCE).toContain("deny_while_referenced");
    expect(SOURCE).toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("ADMIN_DELETE_POLICY_INVALID");
    expect(SOURCE).not.toContain("DELETE_NOT_ALLOWED");
    expect(SOURCE).not.toContain("delete-policy.ts");
    expect(SOURCE).not.toContain("delete-service");
    expect(SOURCE).not.toContain("evaluateDeletePolicy");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
