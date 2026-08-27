import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyHookRetrySafetyV1 } from "../../../src/hooks/core/domain/retry-safety.js";

type Expected = Readonly<{
  status: "ok" | "error";
  retrySafety?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "retrySafety";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-15-015";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-15/retry-safety.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/hooks/core/domain/retry-safety.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "pure",
  "idempotent_by_delivery_key",
  "non_idempotent",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-15-001-E classifyHookRetrySafetyV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-15-015");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("retrySafety");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyHookRetrySafetyV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { retrySafety: row.expected.retrySafety },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["retrySafety"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden filter extra-key", () => {
    expect(classifyHookRetrySafetyV1({})).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(classifyHookRetrySafetyV1({ retrySafety: "" })).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(
      classifyHookRetrySafetyV1({
        retrySafety: "pure",
        filter: {},
      }),
    ).toEqual({ status: "error", code: "HOOK_OUTPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyHookRetrySafetyV1");
    expect(SOURCE).toContain("pure");
    expect(SOURCE).toContain("idempotent_by_delivery_key");
    expect(SOURCE).toContain("non_idempotent");
    expect(SOURCE).toContain("HOOK_OUTPUT_INVALID");
    expect(SOURCE).not.toContain("HOOK_RETRY_SAFETY_INVALID");
    expect(SOURCE).not.toContain("HOOK_CALLBACK_RETRY_UNSAFE");
    expect(SOURCE).not.toContain("HOOK_BLOCKED");
    expect(SOURCE).not.toContain("hook-outcome");
    expect(SOURCE).not.toContain("hook-failure-policy");
    expect(SOURCE).not.toContain("hook-order");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
