import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyModelReasoningEffortV1 } from "../../src/model/core/domain/reasoning-effort.js";

type Expected = Readonly<{
  status: "ok" | "error";
  effort?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "effort";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-025";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-03/reasoning-effort.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/core/domain/reasoning-effort.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-03-010-B classifyModelReasoningEffortV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-025");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("effort");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyModelReasoningEffortV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { effort: row.expected.effort },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["effort"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden temperature extra-key", () => {
    expect(classifyModelReasoningEffortV1({})).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(classifyModelReasoningEffortV1({ effort: "" })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(
      classifyModelReasoningEffortV1({
        effort: "medium",
        temperature: 0.2,
      }),
    ).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyModelReasoningEffortV1");
    expect(SOURCE).toContain("minimal");
    expect(SOURCE).toContain("low");
    expect(SOURCE).toContain("medium");
    expect(SOURCE).toContain("high");
    expect(SOURCE).toContain("xhigh");
    expect(SOURCE).toContain("MODEL_INPUT_INVALID");
    expect(SOURCE).not.toContain("MODEL_EFFORT_INVALID");
    expect(SOURCE).not.toContain("MODEL_OPTION_UNSUPPORTED");
    expect(SOURCE).not.toContain("model-call");
    expect(SOURCE).not.toContain("availability");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
