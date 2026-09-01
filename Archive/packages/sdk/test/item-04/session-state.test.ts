import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifySessionStateV1 } from "../../src/session/core/index.js";

type Expected = Readonly<{
  status: "ok" | "error";
  state?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "session-state";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-027";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/session-state.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/core/domain/session-classification.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "active",
  "archived",
  "purging",
  "purged",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-04-001-D classifySessionStateV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-027");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("session-state");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifySessionStateV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { state: row.expected.state },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["state"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, deleted literal, and forbidden keyRef extra-key", () => {
    expect(classifySessionStateV1({})).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(classifySessionStateV1({ state: "" })).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(classifySessionStateV1({ state: "deleted" })).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(classifySessionStateV1({ state: "live" })).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(
      classifySessionStateV1({
        state: "archived",
        keyRef: "key-1",
      }),
    ).toEqual({ status: "error", code: "SESSION_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifySessionStateV1");
    expect(SOURCE).toContain("active");
    expect(SOURCE).toContain("archived");
    expect(SOURCE).toContain("purging");
    expect(SOURCE).toContain("purged");
    expect(SOURCE).toContain("SESSION_INVALID");
    expect(SOURCE).not.toContain("SESSION_STATE_INVALID");
    expect(SOURCE).not.toContain("session.ts");
    expect(SOURCE).not.toContain("session-persistence");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
