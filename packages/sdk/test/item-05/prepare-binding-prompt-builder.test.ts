import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { digestProductFunctionPreparedInputResourceReceiptV1 } from "../../src/function/core/domain/prepare-input-receipt.js";
import { verifyProductFunctionPreparationBindingPromptBuilderV1 } from "../../src/function/core/domain/prepare-binding-prompt-builder.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-binding-prompt-builder";
  input: Record<string, unknown>;
  expected: Readonly<{ status: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-063";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-binding-prompt-builder.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/prepare-binding-prompt-builder.ts", import.meta.url),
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
  });
}

describe("WO-ITEM-05-007-AC verifyProductFunctionPreparationBindingPromptBuilderV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-063");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is CONTRACT_MISMATCH", () => {
    const result = verifyProductFunctionPreparationBindingPromptBuilderV1(FIXTURE.cases[0]?.input);
    expect(result).toEqual({ status: "error", code: "CONTRACT_MISMATCH" });
  });

  it("accepts a compiled four-key promptBuilder", () => {
    const input = legalInput();
    const result = verifyProductFunctionPreparationBindingPromptBuilderV1(input);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.inputResource).toEqual(input.inputResource);
    expect(result.value.inputValidationReceipt.canonicalJsonUtf8Bytes).toBe(
      input.inputResource.canonicalJsonUtf8Bytes,
    );
    expect(result.value.promptBuilder).toEqual(LEGAL_BUILDER);
    expect(Object.keys(result.value.promptBuilder)).toEqual(["kind", "key", "version", "fingerprint"]);
    expect(result.value.promptBuilder.kind).toBe("prompt_builder_v1");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value.promptBuilder)).toBe(true);
  });

  it("rejects an illegal promptBuilder kind as CONTRACT_MISMATCH", () => {
    const input = legalInput();
    const result = verifyProductFunctionPreparationBindingPromptBuilderV1({
      ...input,
      promptBuilder: {
        ...LEGAL_BUILDER,
        kind: "not_prompt_builder",
      },
    });
    expect(result).toEqual({ status: "error", code: "CONTRACT_MISMATCH" });
  });

  it("source does not import adapters or copy binding fingerprint", () => {
    expect(SOURCE).toContain("verifyProductFunctionPreparationBindingPromptBuilderV1");
    expect(SOURCE).toContain("verifyProductFunctionPreparationBindingInputValidationV1");
    expect(SOURCE).toContain("compilePromptBuilderDescriptorV1");
    expect(SOURCE).toContain("CONTRACT_MISMATCH");
    expect(SOURCE).toContain("PROMPT_BUILDER_DESCRIPTOR_INVALID");
    expect(SOURCE).not.toContain("promptBuilderBindingFingerprintV1");
    expect(SOURCE).not.toContain("compileProductFunctionPreparationBindingV1");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("10_000");
    expect(SOURCE).not.toContain("1_000");
  });
});
