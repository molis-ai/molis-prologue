import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyCheckpointReasonV1 } from "../../../src/checkpoint/core/domain/reason.js";

type Expected = Readonly<{
  status: "ok" | "error";
  reason?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "reason";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-16-010";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/reason.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/domain/reason.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "before_mutation",
  "after_batch",
  "manual",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-16-001-D classifyCheckpointReasonV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-010");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("reason");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyCheckpointReasonV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { reason: row.expected.reason },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["reason"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden sessionRef", () => {
    expect(classifyCheckpointReasonV1({})).toEqual({
      status: "error",
      code: "CHECKPOINT_INPUT_INVALID",
    });
    expect(classifyCheckpointReasonV1({ reason: "" })).toEqual({
      status: "error",
      code: "CHECKPOINT_INPUT_INVALID",
    });
    expect(
      classifyCheckpointReasonV1({
        reason: "manual",
        sessionRef: "session:1",
      }),
    ).toEqual({ status: "error", code: "CHECKPOINT_INPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyCheckpointReasonV1");
    expect(SOURCE).toContain("before_mutation");
    expect(SOURCE).toContain("after_batch");
    expect(SOURCE).toContain("manual");
    expect(SOURCE).toContain("CHECKPOINT_INPUT_INVALID");
    expect(SOURCE).not.toContain("CHECKPOINT_REASON_INVALID");
    expect(SOURCE).not.toContain("CHECKPOINT_CAPTURE_FAILED");
    expect(SOURCE).not.toContain("CHECKPOINT_NOT_FOUND");
    expect(SOURCE).not.toContain("file-support");
    expect(SOURCE).not.toContain("rewind");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
