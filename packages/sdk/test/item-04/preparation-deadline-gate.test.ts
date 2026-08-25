import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyProductFunctionPreparationDeadlineV1 } from "../../src/session/core/domain/operation-preparation.js";

type Expected = Readonly<{
  status: "ok" | "error";
  outcome?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "preparation-deadline-gate";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-037";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-deadline-gate.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/core/domain/operation-preparation.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["active", "expired", "inverted"]);

describe("WO-ITEM-04-004-E classifyProductFunctionPreparationDeadlineV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-037");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("preparation-deadline-gate");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyProductFunctionPreparationDeadlineV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { outcome: row.expected.outcome },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["outcome"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, negative zero, and forbidden timer extra-key", () => {
    expect(classifyProductFunctionPreparationDeadlineV1({})).toEqual({
      status: "error",
      code: "OPERATION_INVALID",
    });
    expect(
      classifyProductFunctionPreparationDeadlineV1({
        startedAtMonotonicMs: -0,
        expiresAtMonotonicMs: 31000,
        nowMonotonicMs: 2000,
      }),
    ).toEqual({ status: "error", code: "OPERATION_INVALID" });
    expect(
      classifyProductFunctionPreparationDeadlineV1({
        startedAtMonotonicMs: 1000,
        expiresAtMonotonicMs: 31000,
        nowMonotonicMs: 2000,
        timer: true,
      }),
    ).toEqual({ status: "error", code: "OPERATION_INVALID" });
  });

  it("source stays a pure domain deadline gate", () => {
    expect(SOURCE).toContain("classifyProductFunctionPreparationDeadlineV1");
    expect(SOURCE).toContain("OPERATION_INVALID");
    expect(SOURCE).toContain("canonicalSafeIntegerDecimalBytes");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("setTimeout");
    expect(SOURCE).not.toContain("createHash");
  });
});
