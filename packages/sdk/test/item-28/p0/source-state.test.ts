import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyDataSourceStateV1 } from "../../../src/data-source/core/domain/source-state.js";

type Expected = Readonly<{
  status: "ok" | "error";
  state?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "source-state";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-28-007";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/source-state.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/data-source/core/domain/source-state.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "registered",
  "disabled",
  "ready",
  "degraded",
  "unavailable",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-28-001-A classifyDataSourceStateV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-28-007");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("source-state");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyDataSourceStateV1(row.input);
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

  it("rejects missing field, empty string, and forbidden connection extra-key", () => {
    expect(classifyDataSourceStateV1({})).toEqual({
      status: "error",
      code: "DATA_SOURCE_INVALID",
    });
    expect(classifyDataSourceStateV1({ state: "" })).toEqual({
      status: "error",
      code: "DATA_SOURCE_INVALID",
    });
    expect(
      classifyDataSourceStateV1({
        state: "registered",
        connection: "dsn",
      }),
    ).toEqual({ status: "error", code: "DATA_SOURCE_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyDataSourceStateV1");
    expect(SOURCE).toContain("registered");
    expect(SOURCE).toContain("disabled");
    expect(SOURCE).toContain("ready");
    expect(SOURCE).toContain("degraded");
    expect(SOURCE).toContain("unavailable");
    expect(SOURCE).toContain("DATA_SOURCE_INVALID");
    expect(SOURCE).not.toContain("DATA_SOURCE_STATE_INVALID");
    expect(SOURCE).not.toContain("DATA_SOURCE_DRIVER_UNAVAILABLE");
    expect(SOURCE).not.toContain("DATA_SOURCE_HEALTH_UNAVAILABLE");
    expect(SOURCE).not.toContain("DATA_QUERY_INVALID");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
