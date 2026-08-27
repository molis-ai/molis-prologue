import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyFiniteStepOnErrorV1 } from "../../../src/skill/core/domain/on-error.js";

type Expected = Readonly<{
  status: "ok" | "error";
  onError?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "on-error";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-015";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/on-error.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/on-error.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "stop",
  "continue_with_error",
  "compensate",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-20-001-D classifyFiniteStepOnErrorV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-015");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("on-error");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyFiniteStepOnErrorV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { onError: row.expected.onError },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["onError"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden compensationStepId", () => {
    expect(classifyFiniteStepOnErrorV1({})).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(classifyFiniteStepOnErrorV1({ onError: "" })).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(
      classifyFiniteStepOnErrorV1({
        onError: "compensate",
        compensationStepId: "step-2",
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyFiniteStepOnErrorV1");
    expect(SOURCE).toContain("continue_with_error");
    expect(SOURCE).toContain("SKILL_INVALID_MANIFEST");
    expect(SOURCE).not.toContain("SKILL_ON_ERROR_INVALID");
    expect(SOURCE).not.toContain("SKILL_LIMIT_EXCEEDED");
    expect(SOURCE).not.toContain("SKILL_DAG_CYCLE");
    expect(SOURCE).not.toContain("finite-limits");
    expect(SOURCE).not.toContain("execution-kind");
    expect(SOURCE).not.toContain("idempotency");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
