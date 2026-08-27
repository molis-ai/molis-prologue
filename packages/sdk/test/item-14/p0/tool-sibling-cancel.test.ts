import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyToolSiblingCancelV1 } from "../../../src/tool/core/domain/sibling-cancel.js";

type Expected = Readonly<{
  status: "ok" | "error";
  cancelRefs?: readonly string[];
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "sibling-cancel";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-14-013";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-14/tool-sibling-cancel.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/tool/core/domain/sibling-cancel.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "continue-empty-cancel",
  "cancel-undispatched",
  "skip-dispatched",
  "unknown-policy",
  "extra-key",
]);

describe("WO-ITEM-14-004-B classifyToolSiblingCancelV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-14-013");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("sibling-cancel");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyToolSiblingCancelV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { cancelRefs: row.expected.cancelRefs },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["cancelRefs"]);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.cancelRefs)).toBe(true);
  });

  it("rejects missing field, numeric dispatched, duplicate ref, and occurredAt", () => {
    expect(classifyToolSiblingCancelV1({ siblingFailurePolicy: "continue" })).toEqual({
      status: "error",
      code: "TOOL_SCHEDULE_INPUT_INVALID",
    });
    expect(
      classifyToolSiblingCancelV1({
        siblingFailurePolicy: "cancel-siblings",
        siblings: [{ ref: "a", dispatched: 0 }],
      }),
    ).toEqual({ status: "error", code: "TOOL_SCHEDULE_INPUT_INVALID" });
    expect(
      classifyToolSiblingCancelV1({
        siblingFailurePolicy: "cancel-siblings",
        siblings: [
          { ref: "a", dispatched: false },
          { ref: "a", dispatched: false },
        ],
      }),
    ).toEqual({ status: "error", code: "TOOL_SCHEDULE_INPUT_INVALID" });
    expect(
      classifyToolSiblingCancelV1({
        siblingFailurePolicy: "continue",
        siblings: [],
        occurredAt: 1,
      }),
    ).toEqual({ status: "error", code: "TOOL_SCHEDULE_INPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyToolSiblingCancelV1");
    expect(SOURCE).toContain("cancel-siblings");
    expect(SOURCE).toContain("TOOL_SCHEDULE_INPUT_INVALID");
    expect(SOURCE).not.toContain("TOOL_SIBLING_POLICY_INVALID");
    expect(SOURCE).not.toContain("TOOL_RESOURCE_LOCK_CONFLICT");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
    expect(SOURCE).not.toContain("tool-scheduler");
    expect(SOURCE).not.toContain("schedule.js");
  });
});
