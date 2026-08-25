import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compileProductFunctionPrepareFreezePlanV1 } from "../../src/function/core/domain/prepare-freeze-plan.js";

type Resource = Readonly<{
  ref: Readonly<{ kind: string; id: string; revision: number }>;
  expectedFingerprint: string;
}>;

type Expected = Readonly<{
  status: "ok" | "error";
  functionResources?: readonly Resource[];
  contractResources?: readonly Resource[];
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-freeze-plan";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-06-010";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-06/prepare-freeze-plan.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/prepare-freeze-plan.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-sorted", "same-ref", "extra-key"]);

const LEGAL = Object.freeze({
  functionRef: Object.freeze({ kind: "product-function", id: "fn-1", revision: 2 }),
  functionFingerprint: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  inputContractRef: Object.freeze({ kind: "contract", id: "in-1", revision: 1 }),
  inputContractFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  outputContractRef: Object.freeze({ kind: "contract", id: "out-1", revision: 1 }),
  outputContractFingerprint: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
});

describe("WO-ITEM-06-005-A compileProductFunctionPrepareFreezePlanV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-06-010");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("prepare-freeze-plan");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = compileProductFunctionPrepareFreezePlanV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: {
        functionResources: row.expected.functionResources,
        contractResources: row.expected.contractResources,
      },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["functionResources", "contractResources"]);
    expect(result.value.functionResources).toHaveLength(1);
    expect(result.value.contractResources).toHaveLength(2);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.functionResources)).toBe(true);
    expect(Object.isFrozen(result.value.contractResources)).toBe(true);
  });

  it("rejects missing field, wrong function kind, invalid digest, and forbidden execute extra-key", () => {
    expect(compileProductFunctionPrepareFreezePlanV1({})).toEqual({
      status: "error",
      code: "ADMIN_INPUT_INVALID",
    });
    expect(
      compileProductFunctionPrepareFreezePlanV1({
        ...LEGAL,
        functionRef: { kind: "contract", id: "fn-1", revision: 2 },
      }),
    ).toEqual({ status: "error", code: "ADMIN_INPUT_INVALID" });
    expect(
      compileProductFunctionPrepareFreezePlanV1({
        ...LEGAL,
        functionFingerprint: "sha256:00",
      }),
    ).toEqual({ status: "error", code: "ADMIN_INPUT_INVALID" });
    expect(
      compileProductFunctionPrepareFreezePlanV1({
        ...LEGAL,
        execute: true,
      }),
    ).toEqual({ status: "error", code: "ADMIN_INPUT_INVALID" });
  });

  it("source stays a pure domain freeze plan", () => {
    expect(SOURCE).toContain("compileProductFunctionPrepareFreezePlanV1");
    expect(SOURCE).toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).toContain("decodeExactRefV1");
    expect(SOURCE).toContain("product-function");
    expect(SOURCE).not.toContain("freeze-service.ts");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("createHash");
  });
});
