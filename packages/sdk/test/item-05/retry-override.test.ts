import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyFunctionRetryOverrideV1 } from "../../src/function/domain/retry-override.js";

type Expected = Readonly<{
  status: "ok" | "error";
  override?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "retry-override";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-020";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/retry-override.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/domain/retry-override.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "timeouts",
  "budget",
  "model_selection",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-05-006-D classifyFunctionRetryOverrideV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-020");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("retry-override");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyFunctionRetryOverrideV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { override: row.expected.override },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["override"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, timeout/retry/hyphen literals, and forbidden fingerprint extra-key", () => {
    expect(classifyFunctionRetryOverrideV1({})).toEqual({
      status: "error",
      code: "FUNCTION_RETRY_OVERRIDE_INVALID",
    });
    expect(classifyFunctionRetryOverrideV1({ override: "" })).toEqual({
      status: "error",
      code: "FUNCTION_RETRY_OVERRIDE_INVALID",
    });
    expect(classifyFunctionRetryOverrideV1({ override: "timeout" })).toEqual({
      status: "error",
      code: "FUNCTION_RETRY_OVERRIDE_INVALID",
    });
    expect(classifyFunctionRetryOverrideV1({ override: "retry" })).toEqual({
      status: "error",
      code: "FUNCTION_RETRY_OVERRIDE_INVALID",
    });
    expect(classifyFunctionRetryOverrideV1({ override: "model-selection" })).toEqual({
      status: "error",
      code: "FUNCTION_RETRY_OVERRIDE_INVALID",
    });
    expect(
      classifyFunctionRetryOverrideV1({
        override: "budget",
        fingerprint: "sha256:00",
      }),
    ).toEqual({ status: "error", code: "FUNCTION_RETRY_OVERRIDE_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyFunctionRetryOverrideV1");
    expect(SOURCE).toContain("timeouts");
    expect(SOURCE).toContain("model_selection");
    expect(SOURCE).toContain("FUNCTION_RETRY_OVERRIDE_INVALID");
    expect(SOURCE).not.toContain("FUNCTION_RETRY_OVERRIDES_INVALID");
    expect(SOURCE).not.toContain("product-function.ts");
    expect(SOURCE).not.toContain("function-admin");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
