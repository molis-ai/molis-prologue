import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyExecutionProfilePresetV1 } from "../../../src/character/core/domain/execution-profile-preset.js";

type Expected = Readonly<{
  status: "ok" | "error";
  preset?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "preset";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-18-013";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-18/execution-profile-preset.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/domain/execution-profile-preset.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["default", "worker", "explorer", "unknown-literal", "extra-key"]);

describe("WO-ITEM-18-001-E classifyExecutionProfilePresetV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-013");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("preset");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyExecutionProfilePresetV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { preset: row.expected.preset },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["preset"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, kind extra-key, and sandbox extra-key", () => {
    expect(classifyExecutionProfilePresetV1({})).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    expect(classifyExecutionProfilePresetV1({ preset: "" })).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    expect(
      classifyExecutionProfilePresetV1({
        preset: "worker",
        kind: "default",
      }),
    ).toEqual({ status: "error", code: "CHARACTER_INPUT_INVALID" });
    expect(
      classifyExecutionProfilePresetV1({
        preset: "explorer",
        sandbox: "read-only",
      }),
    ).toEqual({ status: "error", code: "CHARACTER_INPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyExecutionProfilePresetV1");
    expect(SOURCE).toContain("default");
    expect(SOURCE).toContain("worker");
    expect(SOURCE).toContain("explorer");
    expect(SOURCE).toContain("CHARACTER_INPUT_INVALID");
    expect(SOURCE).not.toContain("CHARACTER_PRESET_INVALID");
    expect(SOURCE).not.toContain("DEFAULT_EXECUTOR_DISABLED");
    expect(SOURCE).not.toContain("CHARACTER_SNAPSHOT_UNAVAILABLE");
    expect(SOURCE).not.toContain("executor-kind");
    expect(SOURCE).not.toContain("list-limit");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
