import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyCharacterBindingAvailabilityV1 } from "../../../src/character/core/domain/binding-availability.js";

type Expected = Readonly<{
  status: "ok" | "error";
  availability?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "availability";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-18-011";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-18/binding-availability.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/character/core/domain/binding-availability.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "available",
  "missing",
  "disabled",
  "stale",
  "denied",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-18-001-C classifyCharacterBindingAvailabilityV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-18-011");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("availability");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyCharacterBindingAvailabilityV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { availability: row.expected.availability },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["availability"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden draft/bindings", () => {
    expect(classifyCharacterBindingAvailabilityV1({})).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    expect(classifyCharacterBindingAvailabilityV1({ availability: "" })).toEqual({
      status: "error",
      code: "CHARACTER_INPUT_INVALID",
    });
    expect(
      classifyCharacterBindingAvailabilityV1({
        availability: "available",
        draft: {},
      }),
    ).toEqual({ status: "error", code: "CHARACTER_INPUT_INVALID" });
    expect(
      classifyCharacterBindingAvailabilityV1({
        availability: "denied",
        bindings: [],
      }),
    ).toEqual({ status: "error", code: "CHARACTER_INPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyCharacterBindingAvailabilityV1");
    expect(SOURCE).toContain("available");
    expect(SOURCE).toContain("missing");
    expect(SOURCE).toContain("disabled");
    expect(SOURCE).toContain("stale");
    expect(SOURCE).toContain("denied");
    expect(SOURCE).toContain("CHARACTER_INPUT_INVALID");
    expect(SOURCE).not.toContain("CHARACTER_AVAILABILITY_INVALID");
    expect(SOURCE).not.toContain("CHARACTER_BINDING_NOT_FOUND");
    expect(SOURCE).not.toContain("CHARACTER_BINDING_DENIED");
    expect(SOURCE).not.toContain("CHARACTER_BINDING_STALE");
    expect(SOURCE).not.toContain("CHARACTER_DISABLED");
    expect(SOURCE).not.toContain("list-limit");
    expect(SOURCE).not.toContain("character-state");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
