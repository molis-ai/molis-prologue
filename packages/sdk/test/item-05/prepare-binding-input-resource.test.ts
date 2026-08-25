import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { digestProductFunctionPreparedInputResourceReceiptV1 } from "../../src/function/core/domain/prepare-input-receipt.js";
import { verifyProductFunctionPreparationBindingInputResourceV1 } from "../../src/function/core/domain/prepare-binding-input-resource.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-binding-input-resource";
  input: Record<string, unknown>;
  expected: Readonly<{ status: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-061";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-binding-input-resource.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/prepare-binding-input-resource.ts", import.meta.url),
  "utf8",
);
const CORE = Object.freeze({
  resourceRef: Object.freeze({ kind: "result-resource" as const, id: "res-1", revision: 1 }),
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "op-1", revision: 1 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: "att-1", revision: 1 }),
  canonicalJsonUtf8Bytes: 12,
  valueFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const,
  contentDigest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc" as const,
});

function legalInput() {
  const digested = digestProductFunctionPreparedInputResourceReceiptV1(CORE);
  if (digested.status !== "ok") throw new Error("007-E legal digest");
  return Object.freeze({
    sessionRef: CORE.sessionRef,
    operationRef: CORE.operationRef,
    attemptRef: CORE.attemptRef,
    inputResource: Object.freeze({
      schemaVersion: 1 as const,
      resourceRef: CORE.resourceRef,
      sessionRef: CORE.sessionRef,
      operationRef: CORE.operationRef,
      attemptRef: CORE.attemptRef,
      role: "preparation_input" as const,
      mediaType: "application/json" as const,
      canonicalJsonUtf8Bytes: CORE.canonicalJsonUtf8Bytes,
      valueFingerprint: CORE.valueFingerprint,
      contentDigest: CORE.contentDigest,
      receiptDigest: digested.value.preparedInputResourceReceiptDigest,
    }),
  });
}

describe("WO-ITEM-05-007-AA verifyProductFunctionPreparationBindingInputResourceV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-061");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is CONTRACT_MISMATCH", () => {
    const result = verifyProductFunctionPreparationBindingInputResourceV1(FIXTURE.cases[0]?.input);
    expect(result).toEqual({ status: "error", code: "CONTRACT_MISMATCH" });
  });

  it("accepts a closed receipt whose digest matches 007-E", () => {
    const input = legalInput();
    const result = verifyProductFunctionPreparationBindingInputResourceV1(input);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.inputResource).toEqual(input.inputResource);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value.inputResource)).toBe(true);
  });

  it("rejects a nested sessionRef that does not match the outer ref", () => {
    const input = legalInput();
    const result = verifyProductFunctionPreparationBindingInputResourceV1({
      ...input,
      inputResource: {
        ...input.inputResource,
        sessionRef: Object.freeze({ kind: "session" as const, id: "sess-other", revision: 1 }),
      },
    });
    expect(result).toEqual({ status: "error", code: "CONTRACT_MISMATCH" });
  });

  it("rejects a claimed receiptDigest that does not match 007-E", () => {
    const input = legalInput();
    const result = verifyProductFunctionPreparationBindingInputResourceV1({
      ...input,
      inputResource: {
        ...input.inputResource,
        receiptDigest: "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
      },
    });
    expect(result).toEqual({ status: "error", code: "CONTRACT_MISMATCH" });
  });

  it("source does not import adapters or mention forbidden words", () => {
    expect(SOURCE).toContain("verifyProductFunctionPreparationBindingInputResourceV1");
    expect(SOURCE).toContain("digestProductFunctionPreparedInputResourceReceiptV1");
    expect(SOURCE).toContain("CONTRACT_MISMATCH");
    expect(SOURCE).not.toContain("compileProductFunctionPreparationBindingV1");
    expect(SOURCE).not.toContain("createOperationApplicationService");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("10_000");
    expect(SOURCE).not.toContain("1_000");
  });
});
