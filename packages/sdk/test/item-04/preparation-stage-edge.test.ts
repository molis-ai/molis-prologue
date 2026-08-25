import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyProductFunctionPreparationStageEdgeV1 } from "../../src/session/core/domain/operation-preparation.js";

type Expected = Readonly<{
  status: "ok" | "error";
  currentStage?: string;
  nextStage?: string;
  factKind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "preparation-stage-edge";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-032";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-stage-edge.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/core/domain/operation-preparation.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "function-frozen",
  "contracts-frozen",
  "input-persisted",
  "model-resolved",
  "skip-edge",
  "wrong-fact",
  "extra-key",
]);

describe("WO-ITEM-04-003-D classifyProductFunctionPreparationStageEdgeV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-032");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("preparation-stage-edge");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyProductFunctionPreparationStageEdgeV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: {
        currentStage: row.expected.currentStage,
        nextStage: row.expected.nextStage,
        factKind: row.expected.factKind,
      },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["currentStage", "nextStage", "factKind"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, ready nextStage, unknown stage, and forbidden execute extra-key", () => {
    expect(classifyProductFunctionPreparationStageEdgeV1({})).toEqual({
      status: "error",
      code: "OPERATION_INVALID",
    });
    expect(
      classifyProductFunctionPreparationStageEdgeV1({
        currentStage: "model_resolved",
        nextStage: "ready",
        factKind: "model_resolution",
      }),
    ).toEqual({ status: "error", code: "OPERATION_INVALID" });
    expect(
      classifyProductFunctionPreparationStageEdgeV1({
        currentStage: "initializing",
        nextStage: "function_frozen",
        factKind: "function_bundle",
      }),
    ).toEqual({ status: "error", code: "OPERATION_INVALID" });
    expect(
      classifyProductFunctionPreparationStageEdgeV1({
        currentStage: "operation_prepared",
        nextStage: "function_frozen",
        factKind: "function_bundle",
        execute: true,
      }),
    ).toEqual({ status: "error", code: "OPERATION_INVALID" });
  });

  it("source stays a pure domain edge table", () => {
    expect(SOURCE).toContain("classifyProductFunctionPreparationStageEdgeV1");
    expect(SOURCE).toContain("OPERATION_INVALID");
    expect(SOURCE).toContain("operation_prepared");
    expect(SOURCE).toContain("function_bundle");
    expect(SOURCE).not.toContain("RECONCILIATION_REQUIRED");
    expect(SOURCE).not.toContain("PREPARATION_STAGE_INVALID");
    expect(SOURCE).not.toContain("transitions.ts");
    expect(SOURCE).not.toContain("operation.ts");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("createHash");
  });
});
