import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { transitionToolCallExecuteV1 } from "../../../src/tool/core/domain/tool-call-execute.js";

type Expected = Readonly<{
  status: "ok" | "error";
  state?: string;
  revision?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "execute";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-14-012";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-14/tool-call-execute.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/tool/core/domain/tool-call-execute.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "authorized-dispatching",
  "dispatching-observing",
  "observing-succeeded",
  "dispatching-not-dispatched-cancelled",
  "mark-unknown",
  "terminal-illegal",
  "extra-key",
]);

describe("WO-ITEM-14-003-B transitionToolCallExecuteV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-14-012");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("execute");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = transitionToolCallExecuteV1(row.input);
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

  it("rejects settle succeeded before observe and null record", () => {
    expect(
      transitionToolCallExecuteV1({
        record: { schemaVersion: 1, state: "dispatching", revision: 2 },
        command: { kind: "settle", outcome: "succeeded" },
        facts: { externalOutcome: "not-dispatched" },
      }),
    ).toEqual({ status: "error", code: "TOOL_CALL_INVALID_TRANSITION" });
    expect(
      transitionToolCallExecuteV1({
        record: null,
        command: { kind: "begin-dispatch" },
        facts: { externalOutcome: "none" },
      }),
    ).toEqual({ status: "error", code: "TOOL_CALL_INPUT_INVALID" });
    expect(
      transitionToolCallExecuteV1({
        record: { schemaVersion: 1, state: "dispatching", revision: 2 },
        command: { kind: "settle", outcome: "failed" },
        facts: { externalOutcome: "not-dispatched" },
      }),
    ).toEqual({
      status: "ok",
      value: { record: { schemaVersion: 1, state: "failed", revision: 3 } },
    });
  });

  it("source stays a pure domain reducer and does not import 003-A", () => {
    expect(SOURCE).toContain("transitionToolCallExecuteV1");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("tool-call.js");
    expect(SOURCE).not.toContain("tool-broker");
    expect(SOURCE).not.toContain("attachment.execute");
  });
});
