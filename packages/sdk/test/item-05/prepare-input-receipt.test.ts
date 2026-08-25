import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { digestProductFunctionPreparedInputResourceReceiptV1 } from "../../src/function/core/domain/prepare-input-receipt.js";

type Expected = Readonly<{
  status: "ok" | "error";
  preparedInputResourceReceiptDigest?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-input-receipt";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-025";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-input-receipt.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/prepare-input-receipt.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-receipt", "invalid-ref-kind", "extra-key"]);

const LEGAL = Object.freeze({
  resourceRef: Object.freeze({ kind: "result-resource", id: "res-1", revision: 1 }),
  sessionRef: Object.freeze({ kind: "session", id: "sess-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation", id: "op-1", revision: 1 }),
  attemptRef: Object.freeze({ kind: "attempt", id: "att-1", revision: 1 }),
  canonicalJsonUtf8Bytes: 12,
  valueFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  contentDigest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
});

describe("WO-ITEM-05-007-E digestProductFunctionPreparedInputResourceReceiptV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-025");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("prepare-input-receipt");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = digestProductFunctionPreparedInputResourceReceiptV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: {
        preparedInputResourceReceiptDigest: row.expected.preparedInputResourceReceiptDigest,
      },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["preparedInputResourceReceiptDigest"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, invalid digest, negative bytes, and forbidden execute extra-key", () => {
    expect(digestProductFunctionPreparedInputResourceReceiptV1({})).toEqual({
      status: "error",
      code: "FUNCTION_PREPARE_INPUT_INVALID",
    });
    expect(
      digestProductFunctionPreparedInputResourceReceiptV1({
        ...LEGAL,
        valueFingerprint: "sha256:00",
      }),
    ).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(
      digestProductFunctionPreparedInputResourceReceiptV1({
        ...LEGAL,
        canonicalJsonUtf8Bytes: -1,
      }),
    ).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(
      digestProductFunctionPreparedInputResourceReceiptV1({
        ...LEGAL,
        execute: true,
      }),
    ).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
  });

  it("source stays a pure domain preimage", () => {
    expect(SOURCE).toContain("digestProductFunctionPreparedInputResourceReceiptV1");
    expect(SOURCE).toContain("prologue-product-function-prepared-input-resource-v1");
    expect(SOURCE).toContain("prologue-product-function-prepared-input-resource-receipt-v1");
    expect(SOURCE).toContain("preparation_input");
    expect(SOURCE).toContain("application/json");
    expect(SOURCE).toContain("FUNCTION_PREPARE_INPUT_INVALID");
    expect(SOURCE).toContain("encodeCanonicalExactRefV1");
    expect(SOURCE).toContain("canonicalSafeIntegerDecimalBytes");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
    expect(SOURCE).not.toContain("prepare-deadline.ts");
    expect(SOURCE).not.toContain("prepared-function.ts");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("createHash");
  });
});
