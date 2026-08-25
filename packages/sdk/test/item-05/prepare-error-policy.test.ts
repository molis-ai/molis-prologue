import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyProductFunctionPrepareErrorPolicyV1 } from "../../src/function/core/domain/prepare-error-policy.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-error-policy";
  input: Record<string, unknown>;
  expected: Readonly<{ status: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-033";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-error-policy.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/prepare-error-policy.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["unknown-literal", "extra-key"]);
const POLICIES = Object.freeze([
  ["FUNCTION_NOT_FOUND", "never", "refresh_ref"],
  ["FUNCTION_INPUT_INVALID", "never", "fix_input"],
  ["FUNCTION_REVISION_UNAVAILABLE", "never", "refresh_ref"],
  ["FUNCTION_NOT_EXECUTABLE", "never", "refresh_ref"],
  ["MODEL_RESOLUTION_FAILED", "new_operation", "refresh_ref"],
  ["IDEMPOTENCY_CONFLICT", "never", "fix_input"],
  ["FUNCTION_TIMEOUT", "new_operation", "retry_as_new"],
  ["FUNCTION_CANCELLED", "new_operation", "retry_as_new"],
  ["FUNCTION_PREPARE_UNAVAILABLE", "never", "reconcile"],
  ["RECONCILIATION_REQUIRED", "never", "reconcile"],
  ["CONTRACT_MISMATCH", "never", "contract_review"],
] as const);

describe("WO-ITEM-05-007-M classifyProductFunctionPrepareErrorPolicyV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-033");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyProductFunctionPrepareErrorPolicyV1(row.input);
    expect(result).toEqual({ status: "error", code: row.expected.code });
    expect(Object.isFrozen(result)).toBe(true);
  });

  it.each(POLICIES)("%s maps to %s / %s", (publicCode, retry, recovery) => {
    const result = classifyProductFunctionPrepareErrorPolicyV1({ publicCode });
    expect(result).toEqual({
      status: "ok",
      value: { retry, recovery },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["retry", "recovery"]);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field and forbidden sourceCode extra-key", () => {
    expect(classifyProductFunctionPrepareErrorPolicyV1({})).toEqual({
      status: "error",
      code: "FUNCTION_PREPARE_INPUT_INVALID",
    });
    expect(
      classifyProductFunctionPrepareErrorPolicyV1({
        publicCode: "FUNCTION_NOT_FOUND",
        sourceCode: "REF_STALE",
      }),
    ).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyProductFunctionPrepareErrorPolicyV1");
    expect(SOURCE).toContain("FUNCTION_NOT_FOUND");
    expect(SOURCE).toContain("CONTRACT_MISMATCH");
    expect(SOURCE).toContain("new_operation");
    expect(SOURCE).toContain("contract_review");
    expect(SOURCE).toContain("FUNCTION_PREPARE_INPUT_INVALID");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("REF_STALE");
    expect(SOURCE).not.toContain("adapters/");
  });
});
