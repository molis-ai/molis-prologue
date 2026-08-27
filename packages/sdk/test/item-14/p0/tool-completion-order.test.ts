import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyToolCompletionOrderV1 } from "../../../src/tool/core/domain/completion-order.js";

type Expected = Readonly<{
  status: "ok" | "error";
  commitRefs?: readonly string[];
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "completion-order";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-14-015";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-14/tool-completion-order.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/tool/core/domain/completion-order.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "logical-increasing-occurred",
  "occurred-reverse-still-logical",
  "same-occurred-still-logical",
  "empty-completions",
  "extra-key",
  "negative-zero-occurred",
  "duplicate-index",
]);

const FORBIDDEN_KEYS = Object.freeze([
  "path",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "clock",
  "dispatch",
  "waves",
  "siblingFailurePolicy",
]);

describe("WO-ITEM-14-004-C classifyToolCompletionOrderV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-14-015");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("completion-order");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyToolCompletionOrderV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { commitRefs: row.expected.commitRefs },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["commitRefs"]);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.commitRefs)).toBe(true);
  });

  it("rejects missing field, empty ref, duplicate ref, and Clock extras", () => {
    expect(classifyToolCompletionOrderV1({ completions: [{ ref: "a", logicalIndex: 1 }] })).toEqual({
      status: "error",
      code: "TOOL_SCHEDULE_INPUT_INVALID",
    });
    expect(
      classifyToolCompletionOrderV1({
        completions: [{ ref: "", logicalIndex: 1, occurredAtMs: 1 }],
      }),
    ).toEqual({ status: "error", code: "TOOL_SCHEDULE_INPUT_INVALID" });
    expect(
      classifyToolCompletionOrderV1({
        completions: [{ ref: "a\0b", logicalIndex: 1, occurredAtMs: 1 }],
      }),
    ).toEqual({ status: "error", code: "TOOL_SCHEDULE_INPUT_INVALID" });
    expect(
      classifyToolCompletionOrderV1({
        completions: [
          { ref: "a", logicalIndex: 1, occurredAtMs: 1 },
          { ref: "a", logicalIndex: 2, occurredAtMs: 2 },
        ],
      }),
    ).toEqual({ status: "error", code: "TOOL_SCHEDULE_INPUT_INVALID" });
    expect(
      classifyToolCompletionOrderV1({
        completions: [{ ref: "a", logicalIndex: -0, occurredAtMs: 1 }],
      }),
    ).toEqual({ status: "error", code: "TOOL_SCHEDULE_INPUT_INVALID" });
    expect(
      classifyToolCompletionOrderV1({
        completions: [
          {
            ref: "a",
            logicalIndex: 1,
            occurredAtMs: 1,
            monotonicMs: 1,
          },
        ],
      }),
    ).toEqual({ status: "error", code: "TOOL_SCHEDULE_INPUT_INVALID" });
    for (const key of FORBIDDEN_KEYS) {
      expect(
        classifyToolCompletionOrderV1({
          completions: [],
          [key]: true,
        }),
      ).toEqual({ status: "error", code: "TOOL_SCHEDULE_INPUT_INVALID" });
    }
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyToolCompletionOrderV1");
    expect(SOURCE).toContain("commitRefs");
    expect(SOURCE).toContain("TOOL_SCHEDULE_INPUT_INVALID");
    expect(SOURCE).toContain("left.logicalIndex - right.logicalIndex");
    expect(SOURCE).not.toContain("TOOL_COMPLETION_INVALID");
    expect(SOURCE).not.toContain("HOST_RESPONSE_INVALID");
    expect(SOURCE).not.toContain("CLOCK_UNSAFE");
    expect(SOURCE).not.toContain("TOOL_RESOURCE_LOCK_CONFLICT");
    expect(SOURCE).not.toContain("ClockPort");
    expect(SOURCE).not.toContain("kernel/clock");
    expect(SOURCE).not.toContain("validateClockReading");
    expect(SOURCE).not.toContain("assertClockContinuity");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("schedule.js");
    expect(SOURCE).not.toContain("sibling-cancel");
    expect(SOURCE).not.toContain("tool-scheduler");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toMatch(/\d_\d/);
  });
});
