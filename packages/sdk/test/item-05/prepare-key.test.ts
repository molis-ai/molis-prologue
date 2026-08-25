import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { digestProductFunctionPrepareKeyV1 } from "../../src/function/core/domain/prepare-key.js";

type Expected = Readonly<{
  status: "ok" | "error";
  prepareKeyDigest?: string;
  operationId?: string;
  attemptId?: string;
  inputResourceId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-key";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-021";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-key.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/prepare-key.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-key-1",
  "invalid-digest",
  "invalid-key",
  "extra-key",
]);

describe("WO-ITEM-05-007-A digestProductFunctionPrepareKeyV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-021");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("prepare-key");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = digestProductFunctionPrepareKeyV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: {
        prepareKeyDigest: row.expected.prepareKeyDigest,
        operationId: row.expected.operationId,
        attemptId: row.expected.attemptId,
        inputResourceId: row.expected.inputResourceId,
      },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "prepareKeyDigest",
      "operationId",
      "attemptId",
      "inputResourceId",
    ]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty key, uppercase digest, and forbidden fingerprint extra-key", () => {
    expect(digestProductFunctionPrepareKeyV1({})).toEqual({
      status: "error",
      code: "FUNCTION_PREPARE_INPUT_INVALID",
    });
    expect(
      digestProductFunctionPrepareKeyV1({
        ownerNamespaceDigest: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        idempotencyKey: "",
      }),
    ).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(
      digestProductFunctionPrepareKeyV1({
        ownerNamespaceDigest: "sha256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        idempotencyKey: "key-1",
      }),
    ).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(
      digestProductFunctionPrepareKeyV1({
        ownerNamespaceDigest: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        idempotencyKey: "key-1",
        fingerprint: "sha256:00",
      }),
    ).toEqual({ status: "error", code: "FUNCTION_PREPARE_INPUT_INVALID" });
  });

  it("source stays a pure domain preimage", () => {
    expect(SOURCE).toContain("digestProductFunctionPrepareKeyV1");
    expect(SOURCE).toContain("prologue-product-function-prepare-key-v1");
    expect(SOURCE).toContain("FUNCTION_PREPARE_INPUT_INVALID");
    expect(SOURCE).toContain("sha256Digest");
    expect(SOURCE).not.toContain("FUNCTION_PREPARE_KEY_INVALID");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
    expect(SOURCE).not.toContain("product-function.ts");
    expect(SOURCE).not.toContain("function-admin");
    expect(SOURCE).not.toContain("deriveOwnerNamespaceDigest");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("createHash");
  });
});
