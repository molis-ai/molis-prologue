import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { digestProductFunctionPreparedInputResourceReceiptV1 } from "../../src/function/core/domain/prepare-input-receipt.js";
import { verifyProductFunctionPreparationBindingBundleRefsV1 } from "../../src/function/core/domain/prepare-binding-bundle-refs.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-binding-bundle-refs";
  input: Record<string, unknown>;
  expected: Readonly<{ status: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-068";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-binding-bundle-refs.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/prepare-binding-bundle-refs.ts", import.meta.url),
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
const FUNCTION_BUNDLE_REF = Object.freeze({
  kind: "frozen-resource-bundle" as const,
  id: "fn-bundle-1",
  revision: 1,
});
const CONTRACT_BUNDLE_REF = Object.freeze({
  kind: "frozen-resource-bundle" as const,
  id: "ct-bundle-1",
  revision: 1,
});
const FUNCTION_BUNDLE_DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const;
const CONTRACT_BUNDLE_DIGEST = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const;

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
    inputValidationReceipt: Object.freeze({
      schemaVersion: 1 as const,
      outcome: "valid" as const,
      completedStage: "schema" as const,
      definitionFingerprint: "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const,
      schemaFingerprint: "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const,
      limitsFingerprint: "sha256:3333333333333333333333333333333333333333333333333333333333333333" as const,
      canonicalJsonUtf8Bytes: CORE.canonicalJsonUtf8Bytes,
      valueFingerprint: CORE.valueFingerprint,
      issues: Object.freeze([]),
      issuesTruncated: false as const,
      issuesDigest: "sha256:4444444444444444444444444444444444444444444444444444444444444444" as const,
      receiptDigest: "sha256:5555555555555555555555555555555555555555555555555555555555555555" as const,
    }),
    promptBuilder: Object.freeze({
      kind: "prompt_builder_v1" as const,
      key: "invoice-v1",
      version: "1",
      fingerprint: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const,
    }),
    functionRef: Object.freeze({ kind: "product-function" as const, id: "fn-1", revision: 1 }),
    inputContractRef: Object.freeze({ kind: "contract" as const, id: "in-1", revision: 1 }),
    outputContractRef: Object.freeze({ kind: "contract" as const, id: "out-1", revision: 1 }),
    functionFingerprint: "sha256:6666666666666666666666666666666666666666666666666666666666666666" as const,
    inputContractFingerprint: "sha256:7777777777777777777777777777777777777777777777777777777777777777" as const,
    outputContractFingerprint: "sha256:8888888888888888888888888888888888888888888888888888888888888888" as const,
    operationDeadlineDigest: "sha256:9999999999999999999999999999999999999999999999999999999999999999" as const,
    functionBundleRef: FUNCTION_BUNDLE_REF,
    functionBundleReceiptDigest: FUNCTION_BUNDLE_DIGEST,
    contractBundleRef: CONTRACT_BUNDLE_REF,
    contractBundleReceiptDigest: CONTRACT_BUNDLE_DIGEST,
  });
}

describe("WO-ITEM-05-007-AG verifyProductFunctionPreparationBindingBundleRefsV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-068");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is CONTRACT_MISMATCH", () => {
    const result = verifyProductFunctionPreparationBindingBundleRefsV1(FIXTURE.cases[0]?.input);
    expect(result).toEqual({ status: "error", code: "CONTRACT_MISMATCH" });
  });

  it("accepts distinct function and contract bundle refs", () => {
    const input = legalInput();
    const result = verifyProductFunctionPreparationBindingBundleRefsV1(input);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.functionBundleRef).toEqual(FUNCTION_BUNDLE_REF);
    expect(result.value.contractBundleRef).toEqual(CONTRACT_BUNDLE_REF);
    expect(result.value.functionBundleReceiptDigest).toBe(FUNCTION_BUNDLE_DIGEST);
    expect(result.value.contractBundleReceiptDigest).toBe(CONTRACT_BUNDLE_DIGEST);
    expect(Object.prototype.hasOwnProperty.call(result.value, "outputSemanticValidator")).toBe(false);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value.functionBundleRef)).toBe(true);
    expect(Object.isFrozen(result.value.contractBundleRef)).toBe(true);
  });

  it("rejects the same function and contract bundle ref", () => {
    const input = legalInput();
    const result = verifyProductFunctionPreparationBindingBundleRefsV1({
      ...input,
      contractBundleRef: FUNCTION_BUNDLE_REF,
    });
    expect(result).toEqual({ status: "error", code: "CONTRACT_MISMATCH" });
  });

  it("source does not open freeze-service or copy receipt bytes", () => {
    expect(SOURCE).toContain("verifyProductFunctionPreparationBindingBundleRefsV1");
    expect(SOURCE).toContain("verifyProductFunctionPreparationBindingOutputValidatorV1");
    expect(SOURCE).toContain("decodeExactRefV1");
    expect(SOURCE).toContain("CONTRACT_MISMATCH");
    expect(SOURCE).not.toContain("freeze-service");
    expect(SOURCE).not.toContain("FrozenResourceReceipt");
    expect(SOURCE).not.toContain("compileProductFunctionPreparationBindingV1");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("10_000");
    expect(SOURCE).not.toContain("1_000");
  });
});
