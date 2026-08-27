import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyInterventionPermissionImpactV1 } from "../../../src/subagent/core/domain/permission-impact.js";

type Expected = Readonly<{
  status: "ok" | "error";
  permissionImpact?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "permissionImpact";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-17-016";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-17/permission-impact.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/subagent/core/domain/permission-impact.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["none", "narrowing", "unknown-literal", "extra-key"]);

describe("WO-ITEM-17-001-D classifyInterventionPermissionImpactV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-17-016");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("permissionImpact");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyInterventionPermissionImpactV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { permissionImpact: row.expected.permissionImpact },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["permissionImpact"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden childRef extra-key", () => {
    expect(classifyInterventionPermissionImpactV1({})).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(classifyInterventionPermissionImpactV1({ permissionImpact: "" })).toEqual({
      status: "error",
      code: "SUBAGENT_ASSIGNMENT_INVALID",
    });
    expect(
      classifyInterventionPermissionImpactV1({
        permissionImpact: "narrowing",
        childRef: "subagent-run:1",
      }),
    ).toEqual({ status: "error", code: "SUBAGENT_ASSIGNMENT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyInterventionPermissionImpactV1");
    expect(SOURCE).toContain("none");
    expect(SOURCE).toContain("narrowing");
    expect(SOURCE).toContain("SUBAGENT_ASSIGNMENT_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_PERMISSION_IMPACT_INVALID");
    expect(SOURCE).not.toContain("SUBAGENT_CAPABILITY_ESCALATION");
    expect(SOURCE).not.toContain("SUBAGENT_NOT_FOUND");
    expect(SOURCE).not.toContain("synthesis-policy");
    expect(SOURCE).not.toContain("lease-state");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
