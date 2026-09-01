import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { transitionCheckpointV1 } from "../../../src/checkpoint/core/domain/checkpoint.js";

type Expected = Readonly<{
  status: "ok" | "error";
  state?: string;
  revision?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "checkpoint-state";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-16-008";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/checkpoint-state.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/domain/checkpoint.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "begin-capture-null",
  "capturing-ready",
  "capturing-failed",
  "ready-finish-illegal",
  "null-finish-illegal",
  "extra-key",
]);

describe("WO-ITEM-16-001-B transitionCheckpointV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-008");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("checkpoint-state");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = transitionCheckpointV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.record.state).toBe(row.expected.state);
    expect(result.value.record.revision).toBe(row.expected.revision);
    expect(result.value.record.schemaVersion).toBe(1);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["record"]);
    expect(Object.keys(result.value.record)).toEqual(["schemaVersion", "state", "revision"]);
    expect(Object.isFrozen(result.value.record)).toBe(true);
  });

  it("existing record cannot begin-capture and failed cannot fail again", () => {
    expect(transitionCheckpointV1({
      record: { schemaVersion: 1, state: "capturing", revision: 1 },
      command: { kind: "begin-capture" },
    })).toEqual({ status: "error", code: "CHECKPOINT_INVALID_TRANSITION" });
    expect(transitionCheckpointV1({
      record: { schemaVersion: 1, state: "failed", revision: 2 },
      command: { kind: "fail-capture" },
    })).toEqual({ status: "error", code: "CHECKPOINT_INVALID_TRANSITION" });
  });

  it("source stays a pure domain reducer", () => {
    expect(SOURCE).toContain("transitionCheckpointV1");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("path:");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("rewind");
    expect(SOURCE).not.toContain("ITEM-13");
    expect(SOURCE).not.toContain("classifyCheckpointFileSupportV1");
  });
});
