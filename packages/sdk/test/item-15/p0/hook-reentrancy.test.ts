import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  MAX_HOOK_REENTRANCY_DEPTH,
  checkHookReentrancyV1,
} from "../../../src/hooks/core/domain/hook-reentrancy.js";

type Expected = Readonly<{
  status: "ok" | "error";
  length?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "reentrancy";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-15-013";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-15/hook-reentrancy.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/hooks/core/domain/hook-reentrancy.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "empty-push",
  "depth-7-push",
  "depth-8-push",
  "same-pair-cycle",
  "extra-key",
]);

describe("WO-ITEM-15-001-C checkHookReentrancyV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-15-013");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("reentrancy");
    }
    expect(MAX_HOOK_REENTRANCY_DEPTH).toBe(8);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = checkHookReentrancyV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.stack).toHaveLength(row.expected.length ?? 0);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["stack"]);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.stack)).toBe(true);
    for (const frame of result.value.stack) {
      expect(Object.keys(frame)).toEqual(["hookRef", "eventRef"]);
      expect(Object.isFrozen(frame)).toBe(true);
    }
  });

  it("rejects a stack that already exceeds the hard cap", () => {
    const stack = Array.from({ length: 9 }, (_, index) => ({
      hookRef: `h${index + 1}`,
      eventRef: `e${index + 1}`,
    }));
    expect(
      checkHookReentrancyV1({
        stack,
        next: { hookRef: "hx", eventRef: "ex" },
      }),
    ).toEqual({ status: "error", code: "HOOK_OUTPUT_INVALID" });
  });

  it("source stays a pure domain checker", () => {
    expect(SOURCE).toContain("checkHookReentrancyV1");
    expect(SOURCE).toContain("8");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("hook-order");
    expect(SOURCE).not.toContain("hook-outcome");
    expect(SOURCE).not.toContain("hook-bus");
  });
});
