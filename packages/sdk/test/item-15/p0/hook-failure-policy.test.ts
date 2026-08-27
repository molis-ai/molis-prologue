import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyHookFailurePolicyV1 } from "../../../src/hooks/core/domain/hook-failure-policy.js";

type Expected = Readonly<{
  status: "ok" | "error";
  failClosed?: boolean;
  independentFailedReceipt?: boolean;
  stopChain?: boolean;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "failure-policy";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-15-014";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-15/hook-failure-policy.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/hooks/core/domain/hook-failure-policy.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "pretool-timeout-fail-closed",
  "post-throw-independent",
  "unknown-event",
  "unknown-failure-kind",
  "extra-key",
]);

describe("WO-ITEM-15-001-D classifyHookFailurePolicyV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-15-014");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("failure-policy");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyHookFailurePolicyV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: {
        failClosed: row.expected.failClosed,
        independentFailedReceipt: row.expected.independentFailedReceipt,
        stopChain: row.expected.stopChain,
      },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "failClosed",
      "independentFailedReceipt",
      "stopChain",
    ]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("projects SessionStart/Stop and rejects missing field or block-as-failure", () => {
    expect(
      classifyHookFailurePolicyV1({ eventType: "SessionStart", failureKind: "throw" }),
    ).toEqual({
      status: "ok",
      value: { failClosed: true, independentFailedReceipt: false, stopChain: true },
    });
    expect(
      classifyHookFailurePolicyV1({ eventType: "Stop", failureKind: "timeout" }),
    ).toEqual({
      status: "ok",
      value: { failClosed: false, independentFailedReceipt: true, stopChain: false },
    });
    expect(classifyHookFailurePolicyV1({ eventType: "PreToolUse" })).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(
      classifyHookFailurePolicyV1({ eventType: "PreToolUse", failureKind: "block" }),
    ).toEqual({ status: "error", code: "HOOK_EVENT_UNSUPPORTED" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyHookFailurePolicyV1");
    expect(SOURCE).toContain("timeout");
    expect(SOURCE).toContain("HOOK_EVENT_UNSUPPORTED");
    expect(SOURCE).not.toContain("HOOK_FAILURE_POLICY_INVALID");
    expect(SOURCE).not.toContain("HOOK_BLOCKED");
    expect(SOURCE).not.toContain("hook-outcome");
    expect(SOURCE).not.toContain("hook-order");
    expect(SOURCE).not.toContain("hook-reentrancy");
    expect(SOURCE).not.toContain("hook-bus");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
  });
});
