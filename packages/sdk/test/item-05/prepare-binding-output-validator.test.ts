import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { digestProductFunctionPreparedInputResourceReceiptV1 } from "../../src/function/core/domain/prepare-input-receipt.js";
import { verifyProductFunctionPreparationBindingOutputValidatorV1 } from "../../src/function/core/domain/prepare-binding-output-validator.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-binding-output-validator";
  input: Record<string, unknown>;
  expected: Readonly<{ status: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-067";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-binding-output-validator.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/prepare-binding-output-validator.ts", import.meta.url),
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
const LEGAL_VALIDATOR = Object.freeze({
  kind: "output_only_v1" as const,
  key: "invoice-v1",
  version: "1",
  fingerprint: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const,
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
    functionRef: Object.freeze({ kind: "product-function" as const, id: "fn-1", revision: 1 }),
    inputContractRef: Object.freeze({ kind: "contract" as const, id: "in-1", revision: 1 }),
    outputContractRef: Object.freeze({ kind: "contract" as const, id: "out-1", revision: 1 }),
    functionFingerprint: "sha256:6666666666666666666666666666666666666666666666666666666666666666" as const,
    inputContractFingerprint: "sha256:7777777777777777777777777777777777777777777777777777777777777777" as const,
    outputContractFingerprint: "sha256:8888888888888888888888888888888888888888888888888888888888888888" as const,
    operationDeadlineDigest: "sha256:9999999999999999999999999999999999999999999999999999999999999999" as const,
  });
}

describe("WO-ITEM-05-007-AF verifyProductFunctionPreparationBindingOutputValidatorV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-067");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is CONTRACT_MISMATCH", () => {
    const result = verifyProductFunctionPreparationBindingOutputValidatorV1(FIXTURE.cases[0]?.input);
    expect(result).toEqual({ status: "error", code: "CONTRACT_MISMATCH" });
  });

  it("accepts a missing outputSemanticValidator without that own key", () => {
    const input = legalInput();
    const result = verifyProductFunctionPreparationBindingOutputValidatorV1(input);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.prototype.hasOwnProperty.call(result.value, "outputSemanticValidator")).toBe(false);
    expect(result.value.functionFingerprint).toBe(input.functionFingerprint);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("accepts a compiled four-key outputSemanticValidator", () => {
    const input = legalInput();
    const result = verifyProductFunctionPreparationBindingOutputValidatorV1({
      ...input,
      outputSemanticValidator: LEGAL_VALIDATOR,
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.outputSemanticValidator).toEqual(LEGAL_VALIDATOR);
    expect(Object.keys(result.value.outputSemanticValidator ?? {})).toEqual([
      "kind",
      "key",
      "version",
      "fingerprint",
    ]);
    expect(Object.isFrozen(result.value.outputSemanticValidator)).toBe(true);
  });

  it("rejects an illegal validator kind as CONTRACT_MISMATCH", () => {
    const input = legalInput();
    const result = verifyProductFunctionPreparationBindingOutputValidatorV1({
      ...input,
      outputSemanticValidator: {
        ...LEGAL_VALIDATOR,
        kind: "prompt_builder_v1",
      },
    });
    expect(result).toEqual({ status: "error", code: "CONTRACT_MISMATCH" });
  });

  it("source does not copy the 001 parser", () => {
    expect(SOURCE).toContain("verifyProductFunctionPreparationBindingOutputValidatorV1");
    expect(SOURCE).toContain("verifyProductFunctionPreparationBindingFingerprintsV1");
    expect(SOURCE).toContain("compileContractSemanticValidatorDescriptorV1");
    expect(SOURCE).toContain("CONTRACT_MISMATCH");
    expect(SOURCE).toContain("CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID");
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
