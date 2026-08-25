import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { mapProductFunctionPrepareSourceErrorV1 } from "../../src/function/core/domain/prepare-source-error.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-source-error";
  input: Record<string, unknown>;
  expected: Readonly<{ status: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-073";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-source-error.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/prepare-source-error.ts", import.meta.url),
  "utf8",
);

describe("WO-ITEM-05-007-ORCH mapProductFunctionPrepareSourceErrorV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-073");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID", () => {
    const result = mapProductFunctionPrepareSourceErrorV1(FIXTURE.cases[0]?.input);
    expect(result).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
  });

  it("maps freeze REF_STALE through 007-M policy", () => {
    const result = mapProductFunctionPrepareSourceErrorV1(Object.freeze({ sourceCode: "REF_STALE" }));
    expect(result).toEqual({
      status: "ok",
      value: Object.freeze({
        code: "FUNCTION_REVISION_UNAVAILABLE",
        retry: "never",
        recovery: "refresh_ref",
      }),
    });
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("maps an unknown source code to RECONCILIATION_REQUIRED", () => {
    const result = mapProductFunctionPrepareSourceErrorV1(Object.freeze({ sourceCode: "NOT_A_PORT_CODE" }));
    expect(result).toEqual({
      status: "ok",
      value: Object.freeze({
        code: "RECONCILIATION_REQUIRED",
        retry: "never",
        recovery: "reconcile",
      }),
    });
  });

  it("source does not invent digest or import adapters", () => {
    expect(SOURCE).toContain("mapProductFunctionPrepareSourceErrorV1");
    expect(SOURCE).toContain("classifyProductFunctionPrepareErrorPolicyV1");
    expect(SOURCE).toContain("REF_STALE");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("1_000");
  });
});
