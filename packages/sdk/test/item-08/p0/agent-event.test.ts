import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { projectAgentEventV1 } from "../../../src/agent/core/domain/event.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kind?: string;
  state?: string;
  size?: number;
  accounting?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "project-event";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-08-011";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/agent-event.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/event.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "run-state",
  "text-delta",
  "budget-accounting",
  "pending-rejected",
  "forbidden-text",
  "extra-key",
  "missing-runRef",
]);

describe("WO-ITEM-08-007-A projectAgentEventV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-011");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("project-event");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = projectAgentEventV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: "EVENT_INPUT_INVALID" });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.kind).toBe(row.expected.kind);
    expect(result.value.runRef).toEqual({ kind: "agent-run", id: "run.1", revision: 2 });
    if (row.expected.state !== undefined && result.value.kind === "run-state") {
      expect(result.value.state).toBe(row.expected.state);
    }
    if (row.expected.size !== undefined && result.value.kind === "text-delta") {
      expect(result.value.size).toBe(row.expected.size);
      expect("text" in result.value).toBe(false);
      expect("delta" in result.value).toBe(false);
    }
    if (row.expected.accounting !== undefined && result.value.kind === "budget") {
      expect(result.value.accounting).toBe(row.expected.accounting);
    }
    expect("sequence" in result.value).toBe(false);
    expect("cursor" in result.value).toBe(false);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("source stays a pure domain projector", () => {
    expect(SOURCE).toContain("projectAgentEventV1");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("subscribe");
    expect(SOURCE).not.toContain("public/");
    expect(SOURCE).not.toContain("sequence:");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("continueAgentRunV1");
  });
});
