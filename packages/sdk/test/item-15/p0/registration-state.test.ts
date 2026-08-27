import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyHookRegistrationStateV1 } from "../../../src/hooks/core/domain/registration-state.js";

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
  fixtureId: "FX-ITEM-15-016";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-15/registration-state.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/hooks/core/domain/registration-state.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["active", "disabled", "tombstoned", "unknown-literal", "extra-key"]);

describe("WO-ITEM-15-001-F classifyHookRegistrationStateV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-15-016");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("state");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyHookRegistrationStateV1(row.input);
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

  it("rejects missing field, empty string, and forbidden filter extra-key", () => {
    expect(classifyHookRegistrationStateV1({})).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(classifyHookRegistrationStateV1({ state: "" })).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(
      classifyHookRegistrationStateV1({
        state: "active",
        filter: {},
      }),
    ).toEqual({ status: "error", code: "HOOK_OUTPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyHookRegistrationStateV1");
    expect(SOURCE).toContain("active");
    expect(SOURCE).toContain("disabled");
    expect(SOURCE).toContain("tombstoned");
    expect(SOURCE).toContain("HOOK_OUTPUT_INVALID");
    expect(SOURCE).not.toContain("HOOK_REGISTRATION_STATE_INVALID");
    expect(SOURCE).not.toContain("HOOK_NOT_FOUND");
    expect(SOURCE).not.toContain("HOOK_BLOCKED");
    expect(SOURCE).not.toContain("hook-outcome");
    expect(SOURCE).not.toContain("hook-failure-policy");
    expect(SOURCE).not.toContain("retry-safety");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
