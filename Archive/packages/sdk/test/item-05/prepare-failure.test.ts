import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { digestProductFunctionPrepareFailureV1 } from "../../src/function/core/domain/prepare-failure.js";

type Expected = Readonly<{
  status: "ok" | "error";
  failureFingerprint?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-failure";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-026";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-failure.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/prepare-failure.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-failure", "unknown-stage", "extra-key"]);

const LEGAL = Object.freeze({
  operationRef: Object.freeze({ kind: "operation", id: "op-1", revision: 1 }),
  attemptRef: Object.freeze({ kind: "attempt", id: "att-1", revision: 1 }),
  currentStage: "operation_prepared",
  publicTerminalCode: "FUNCTION_NOT_EXECUTABLE",
});

describe("WO-ITEM-05-007-F digestProductFunctionPrepareFailureV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-026");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("prepare-failure");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = digestProductFunctionPrepareFailureV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { failureFingerprint: row.expected.failureFingerprint },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["failureFingerprint"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, unknown code, invalid cause digest, and forbidden execute extra-key", () => {
    expect(digestProductFunctionPrepareFailureV1({})).toEqual({
      status: "error",
      code: "FUNCTION_PREPARE_INPUT_INVALID",
    });
    expect(
      digestProductFunctionPrepareFailureV1({
        ...LEGAL,
        publicTerminalCode: "FUNCTION_INPUT_INVALID",
      }),
    ).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(
      digestProductFunctionPrepareFailureV1({
        ...LEGAL,
        safeCauseDigest: "sha256:00",
      }),
    ).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(
      digestProductFunctionPrepareFailureV1({
        ...LEGAL,
        execute: true,
      }),
    ).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
  });

  it("source stays a pure domain preimage", () => {
    expect(SOURCE).toContain("digestProductFunctionPrepareFailureV1");
    expect(SOURCE).toContain("prologue-product-function-prepare-failure-v1");
    expect(SOURCE).toContain("FUNCTION_PREPARE_INPUT_INVALID");
    expect(SOURCE).toContain("encodeCanonicalExactRefV1");
    expect(SOURCE).toContain("operation_prepared");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
    expect(SOURCE).not.toContain("prepare-input-receipt.ts");
    expect(SOURCE).not.toContain("prepared-function.ts");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("createHash");
  });
});
