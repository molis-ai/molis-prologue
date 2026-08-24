import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyAttemptStateV1 } from "../../src/session/core/index.js";

type Expected = Readonly<{
  status: "ok" | "error";
  state?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "attempt-state";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-031";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/attempt-state.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/core/domain/operation-classification.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "prepared",
  "dispatched",
  "receiving",
  "committed",
  "failed",
  "cancelled",
  "unknown",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-04-003-C classifyAttemptStateV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-031");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("attempt-state");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyAttemptStateV1(row.input);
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

  it("accepts unknown and rejects missing field, empty string, lost/running, and forbidden fingerprint extra-key", () => {
    expect(classifyAttemptStateV1({ state: "unknown" })).toEqual({
      status: "ok",
      value: { state: "unknown" },
    });
    expect(classifyAttemptStateV1({})).toEqual({
      status: "error",
      code: "OPERATION_INVALID",
    });
    expect(classifyAttemptStateV1({ state: "" })).toEqual({
      status: "error",
      code: "OPERATION_INVALID",
    });
    expect(classifyAttemptStateV1({ state: "lost" })).toEqual({
      status: "error",
      code: "OPERATION_INVALID",
    });
    expect(classifyAttemptStateV1({ state: "running" })).toEqual({
      status: "error",
      code: "OPERATION_INVALID",
    });
    expect(
      classifyAttemptStateV1({
        state: "prepared",
        fingerprint: "sha256:00",
      }),
    ).toEqual({ status: "error", code: "OPERATION_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyAttemptStateV1");
    expect(SOURCE).toContain("prepared");
    expect(SOURCE).toContain("unknown");
    expect(SOURCE).toContain("OPERATION_INVALID");
    expect(SOURCE).not.toContain("ATTEMPT_INVALID");
    expect(SOURCE).not.toContain("ATTEMPT_STATE_INVALID");
    expect(SOURCE).not.toContain("attempt.ts");
    expect(SOURCE).not.toContain("operation.ts");
    expect(SOURCE).not.toContain("operation-kind");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
