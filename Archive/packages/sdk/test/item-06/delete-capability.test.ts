import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyAdminDeleteCapabilityV1 } from "../../src/admin/core/domain/delete-capability.js";

type Expected = Readonly<{
  status: "ok" | "error";
  capability?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "delete-capability";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-06-009";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-06/delete-capability.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/admin/core/domain/delete-capability.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["enabled", "disabled", "unknown-literal", "extra-key"]);

describe("WO-ITEM-06-004-B classifyAdminDeleteCapabilityV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-06-009");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("delete-capability");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyAdminDeleteCapabilityV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { capability: row.expected.capability },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["capability"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, hyphen literal, and forbidden guard extra-key", () => {
    expect(classifyAdminDeleteCapabilityV1({})).toEqual({
      status: "error",
      code: "ADMIN_INPUT_INVALID",
    });
    expect(classifyAdminDeleteCapabilityV1({ capability: "" })).toEqual({
      status: "error",
      code: "ADMIN_INPUT_INVALID",
    });
    expect(classifyAdminDeleteCapabilityV1({ capability: "enabled-disabled" })).toEqual({
      status: "error",
      code: "ADMIN_INPUT_INVALID",
    });
    expect(
      classifyAdminDeleteCapabilityV1({
        capability: "disabled",
        guard: {},
      }),
    ).toEqual({ status: "error", code: "ADMIN_INPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyAdminDeleteCapabilityV1");
    expect(SOURCE).toContain("enabled");
    expect(SOURCE).toContain("disabled");
    expect(SOURCE).toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("ADMIN_CAPABILITY_INVALID");
    expect(SOURCE).not.toContain("DELETE_NOT_ALLOWED");
    expect(SOURCE).not.toContain("delete-policy-kind");
    expect(SOURCE).not.toContain("delete-service");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
