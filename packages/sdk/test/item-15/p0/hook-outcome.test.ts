import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyHookOutcomeV1 } from "../../../src/hooks/core/domain/hook-outcome.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kind?: "continue" | "block" | "rewrite";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "outcome";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-15-011";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-15/hook-outcome.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/hooks/core/domain/hook-outcome.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "pretool-rewrite",
  "post-rewrite-illegal",
  "session-start-block",
  "p1-event-unsupported",
  "extra-key",
  "reason-code-empty",
]);

describe("WO-ITEM-15-001-A classifyHookOutcomeV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-15-011");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("outcome");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyHookOutcomeV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.outcome.kind).toBe(row.expected.kind);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["outcome"]);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.outcome)).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(result.value.outcome, "annotations")).toBe(false);
  });

  it("keeps present empty annotations and rejects post block", () => {
    const continued = classifyHookOutcomeV1({
      eventType: "PostToolUse",
      outcome: { kind: "continue", annotations: [] },
    });
    expect(continued.status).toBe("ok");
    if (continued.status !== "ok") return;
    expect(continued.value.outcome).toEqual({ kind: "continue", annotations: [] });
    expect(Object.prototype.hasOwnProperty.call(continued.value.outcome, "annotations")).toBe(true);
    expect(
      classifyHookOutcomeV1({
        eventType: "PostToolUseFailure",
        outcome: { kind: "block", reasonCode: "no" },
      }),
    ).toEqual({ status: "error", code: "HOOK_OUTPUT_INVALID" });
    expect(
      classifyHookOutcomeV1({
        eventType: "SessionStart",
        outcome: { kind: "rewrite", canonicalInput: { x: 1 } },
      }),
    ).toEqual({ status: "error", code: "HOOK_OUTPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyHookOutcomeV1");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("pending.ts");
    expect(SOURCE).not.toContain("hook-bus");
    expect(SOURCE).not.toContain("deliveryKey");
  });
});
