import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyP0ExecutionModeV1 } from "../../../src/taskboard/core/domain/execution-mode.js";

type Expected = Readonly<{
  status: "ok" | "error";
  mode?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "mode";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-09-011";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-09/execution-mode.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/taskboard/core/domain/execution-mode.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["plan", "build", "ask", "missing-field", "extra-key"]);

describe("WO-ITEM-09-001-C classifyP0ExecutionModeV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-09-011");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("mode");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyP0ExecutionModeV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { mode: row.expected.mode },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["mode"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects debug, empty string, and forbidden policy receipt", () => {
    expect(classifyP0ExecutionModeV1({ mode: "debug" })).toEqual({
      status: "error",
      code: "MODE_UNAVAILABLE",
    });
    expect(classifyP0ExecutionModeV1({ mode: "" })).toEqual({
      status: "error",
      code: "MODE_UNAVAILABLE",
    });
    expect(
      classifyP0ExecutionModeV1({
        mode: "plan",
        policyReceiptRef: "policy-1",
      }),
    ).toEqual({ status: "error", code: "MODE_UNAVAILABLE" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyP0ExecutionModeV1");
    expect(SOURCE).toContain("plan");
    expect(SOURCE).toContain("MODE_UNAVAILABLE");
    expect(SOURCE).not.toContain("MODE_INVALID");
    expect(SOURCE).not.toContain("MODE_POLICY_CONFLICT");
    expect(SOURCE).not.toContain("MODE_TRANSITION_REQUIRED");
    expect(SOURCE).not.toContain("failure-policy");
    expect(SOURCE).not.toContain("query-limit");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
