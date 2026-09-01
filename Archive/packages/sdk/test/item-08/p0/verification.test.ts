import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { transitionVerificationV1 } from "../../../src/agent/core/domain/verification.js";

type Expected = Readonly<{
  status: "ok" | "error";
  mode?: string;
  state?: string;
  revision?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "verification";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-08-013";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/verification.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/verification.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "off-skipped",
  "on-verifying",
  "verifying-passed",
  "fail-reservable-repair",
  "fail-no-budget",
  "exhaust-budget",
  "terminal-pass-illegal",
  "extra-key",
]);

describe("WO-ITEM-08-010-A transitionVerificationV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-013");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("verification");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = transitionVerificationV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.record.mode).toBe(row.expected.mode);
    expect(result.value.record.state).toBe(row.expected.state);
    expect(result.value.record.revision).toBe(row.expected.revision);
    expect(result.value.record.schemaVersion).toBe(1);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["record"]);
    expect(Object.keys(result.value.record)).toEqual(["schemaVersion", "mode", "state", "revision"]);
    expect(Object.isFrozen(result.value.record)).toBe(true);
  });

  it("existing record cannot begin-verify and skipped is not passed", () => {
    expect(transitionVerificationV1({
      record: { schemaVersion: 1, mode: "on", state: "verifying", revision: 1 },
      command: { kind: "begin-verify", mode: "on" },
      facts: {},
    })).toEqual({ status: "error", code: "VERIFICATION_INVALID_TRANSITION" });
    const skipped = transitionVerificationV1({
      record: null,
      command: { kind: "begin-verify", mode: "off" },
      facts: {},
    });
    expect(skipped.status).toBe("ok");
    if (skipped.status !== "ok") return;
    expect(skipped.value.record.state).toBe("skipped");
    expect(skipped.value.record.state).not.toBe("passed");
  });

  it("source stays a pure domain reducer", () => {
    expect(SOURCE).toContain("transitionVerificationV1");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("lifecycle.ts");
    expect(SOURCE).not.toContain("agent-loop");
    expect(SOURCE).not.toContain("detached");
  });
});
