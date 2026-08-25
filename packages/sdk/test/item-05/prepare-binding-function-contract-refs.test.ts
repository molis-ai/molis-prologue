import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { digestProductFunctionPreparedInputResourceReceiptV1 } from "../../src/function/core/domain/prepare-input-receipt.js";
import { verifyProductFunctionPreparationBindingFunctionContractRefsV1 } from "../../src/function/core/domain/prepare-binding-function-contract-refs.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-binding-function-contract-refs";
  input: Record<string, unknown>;
  expected: Readonly<{ status: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-064";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-binding-function-contract-refs.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/prepare-binding-function-contract-refs.ts", import.meta.url),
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
const LEGAL_BUILDER = Object.freeze({
  kind: "prompt_builder_v1" as const,
  key: "invoice-v1",
  version: "1",
  fingerprint: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const,
});
const FUNCTION_REF = Object.freeze({ kind: "product-function" as const, id: "fn-1", revision: 1 });
const INPUT_CONTRACT_REF = Object.freeze({ kind: "contract" as const, id: "in-1", revision: 1 });
const OUTPUT_CONTRACT_REF = Object.freeze({ kind: "contract" as const, id: "out-1", revision: 1 });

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
    promptBuilder: LEGAL_BUILDER,
    functionRef: FUNCTION_REF,
    inputContractRef: INPUT_CONTRACT_REF,
    outputContractRef: OUTPUT_CONTRACT_REF,
  });
}

describe("WO-ITEM-05-007-AD verifyProductFunctionPreparationBindingFunctionContractRefsV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-064");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is CONTRACT_MISMATCH", () => {
    const result = verifyProductFunctionPreparationBindingFunctionContractRefsV1(FIXTURE.cases[0]?.input);
    expect(result).toEqual({ status: "error", code: "CONTRACT_MISMATCH" });
  });

  it("accepts distinct function and contract refs", () => {
    const input = legalInput();
    const result = verifyProductFunctionPreparationBindingFunctionContractRefsV1(input);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.promptBuilder).toEqual(LEGAL_BUILDER);
    expect(result.value.functionRef).toEqual(FUNCTION_REF);
    expect(result.value.inputContractRef).toEqual(INPUT_CONTRACT_REF);
    expect(result.value.outputContractRef).toEqual(OUTPUT_CONTRACT_REF);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value.functionRef)).toBe(true);
    expect(Object.isFrozen(result.value.inputContractRef)).toBe(true);
    expect(Object.isFrozen(result.value.outputContractRef)).toBe(true);
  });

  it("rejects the same input and output contract ref", () => {
    const input = legalInput();
    const result = verifyProductFunctionPreparationBindingFunctionContractRefsV1({
      ...input,
      outputContractRef: INPUT_CONTRACT_REF,
    });
    expect(result).toEqual({ status: "error", code: "CONTRACT_MISMATCH" });
  });

  it("source does not import adapters or copy validator compiler", () => {
    expect(SOURCE).toContain("verifyProductFunctionPreparationBindingFunctionContractRefsV1");
    expect(SOURCE).toContain("verifyProductFunctionPreparationBindingPromptBuilderV1");
    expect(SOURCE).toContain("decodeExactRefV1");
    expect(SOURCE).toContain("CONTRACT_MISMATCH");
    expect(SOURCE).not.toContain("parseSemanticValidator");
    expect(SOURCE).not.toContain("compileProductFunctionPreparationBindingV1");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("10_000");
    expect(SOURCE).not.toContain("1_000");
  });
});
