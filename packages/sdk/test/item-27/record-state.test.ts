import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyAppDataRecordStateV1 } from "../../src/app-data/core/domain/record-state.js";

type Expected = Readonly<{
  status: "ok" | "error";
  state?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "record-state";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-27-035";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("./fixtures/record-state.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/app-data/core/domain/record-state.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "live",
  "tombstone",
  "quarantined",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-27-001-C classifyAppDataRecordStateV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-27-035");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("record-state");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyAppDataRecordStateV1(row.input);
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

  it("rejects missing field, empty string, active literal, and forbidden schema extra-key", () => {
    expect(classifyAppDataRecordStateV1({})).toEqual({
      status: "error",
      code: "APP_DATA_RECORD_INVALID",
    });
    expect(classifyAppDataRecordStateV1({ state: "" })).toEqual({
      status: "error",
      code: "APP_DATA_RECORD_INVALID",
    });
    expect(classifyAppDataRecordStateV1({ state: "active" })).toEqual({
      status: "error",
      code: "APP_DATA_RECORD_INVALID",
    });
    expect(
      classifyAppDataRecordStateV1({
        state: "tombstone",
        schema: {},
      }),
    ).toEqual({ status: "error", code: "APP_DATA_RECORD_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyAppDataRecordStateV1");
    expect(SOURCE).toContain("live");
    expect(SOURCE).toContain("tombstone");
    expect(SOURCE).toContain("quarantined");
    expect(SOURCE).toContain("APP_DATA_RECORD_INVALID");
    expect(SOURCE).not.toContain("APP_DATA_RECORD_STATE_INVALID");
    expect(SOURCE).not.toContain("data-class");
    expect(SOURCE).not.toContain("quarantine-policy");
    expect(SOURCE).not.toContain("record.ts");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
