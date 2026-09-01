import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { transitionRewindV1 } from "../../../src/checkpoint/core/domain/rewind.js";

type Expected = Readonly<{
  status: "ok" | "error";
  state?: string;
  revision?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "rewind-state";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-16-009";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-16/rewind-state.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/checkpoint/core/domain/rewind.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "prepare-rewind-null",
  "prepared-awaiting-approval",
  "awaiting-dispatching",
  "dispatching-completed",
  "dispatching-reconciliation",
  "terminal-settle-illegal",
  "extra-key",
]);

describe("WO-ITEM-16-001-C transitionRewindV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-16-009");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("rewind-state");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = transitionRewindV1(row.input);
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

  it("existing record cannot prepare and dispatching can fail", () => {
    expect(transitionRewindV1({
      record: { schemaVersion: 1, state: "prepared", revision: 1 },
      command: { kind: "prepare-rewind" },
    })).toEqual({ status: "error", code: "REWIND_INVALID_TRANSITION" });
    const failed = transitionRewindV1({
      record: { schemaVersion: 1, state: "dispatching", revision: 3 },
      command: { kind: "settle-rewind", outcome: "failed" },
    });
    expect(failed.status).toBe("ok");
    if (failed.status !== "ok") return;
    expect(failed.value.record.state).toBe("failed");
    expect(failed.value.record.revision).toBe(4);
  });

  it("source stays a pure domain reducer", () => {
    expect(SOURCE).toContain("transitionRewindV1");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("path:");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("ITEM-13");
    expect(SOURCE).not.toContain("transitionCheckpointV1");
    expect(SOURCE).not.toContain("planned");
  });
});
