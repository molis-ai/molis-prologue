import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { digestProductFunctionPreparedInputResourceReceiptV1 } from "../../src/function/core/domain/prepare-input-receipt.js";
import { verifyProductFunctionPreparationBindingClaimedDigestsV1 } from "../../src/function/core/domain/prepare-binding-claimed-digests.js";
import { computeResolutionReceiptDigest } from "../../src/model/core/index.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-binding-claimed-digests";
  input: Record<string, unknown>;
  expected: Readonly<{ status: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-071";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-binding-claimed-digests.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/prepare-binding-claimed-digests.ts", import.meta.url),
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
const DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const;
const COMMAND_FINGERPRINT = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc" as const;
const PREPARED_FINGERPRINT = "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd" as const;
const BINDING_DIGEST = "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" as const;

function legalReceipt() {
  const base = Object.freeze({
    schemaVersion: 1 as const,
    sessionRef: CORE.sessionRef,
    operationRef: CORE.operationRef,
    source: "exact" as const,
    modelRef: Object.freeze({ kind: "model" as const, id: "model:invoice", revision: 1 }),
    modelFingerprint: DIGEST,
    providerId: "openai",
    credentialRef: Object.freeze({ kind: "credential" as const, id: "cred-1", revision: 1 }),
    adapterRef: Object.freeze({ kind: "provider-adapter" as const, id: "adapter-1", revision: 1 }),
    adapterDescriptorDigest: DIGEST,
    providerModelName: "gpt-4",
    capabilityRequirementDigest: DIGEST,
    capabilityFingerprint: DIGEST,
    frozenBundleRef: Object.freeze({ kind: "frozen-resource-bundle" as const, id: "model-bundle-1", revision: 1 }),
    frozenBundleReceiptDigest: DIGEST,
  });
  return Object.freeze({
    ...base,
    receiptDigest: computeResolutionReceiptDigest(base),
  });
}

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
      fingerprint: DIGEST,
    }),
    functionRef: Object.freeze({ kind: "product-function" as const, id: "fn-1", revision: 1 }),
    inputContractRef: Object.freeze({ kind: "contract" as const, id: "in-1", revision: 1 }),
    outputContractRef: Object.freeze({ kind: "contract" as const, id: "out-1", revision: 1 }),
    functionFingerprint: "sha256:6666666666666666666666666666666666666666666666666666666666666666" as const,
    inputContractFingerprint: "sha256:7777777777777777777777777777777777777777777777777777777777777777" as const,
    outputContractFingerprint: "sha256:8888888888888888888888888888888888888888888888888888888888888888" as const,
    operationDeadlineDigest: "sha256:9999999999999999999999999999999999999999999999999999999999999999" as const,
    functionBundleRef: Object.freeze({ kind: "frozen-resource-bundle" as const, id: "fn-bundle-1", revision: 1 }),
    functionBundleReceiptDigest: DIGEST,
    contractBundleRef: Object.freeze({ kind: "frozen-resource-bundle" as const, id: "ct-bundle-1", revision: 1 }),
    contractBundleReceiptDigest: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const,
    modelResolution: legalReceipt(),
    schemaVersion: 1 as const,
    bindingKind: "product_function_v1" as const,
    commandFingerprint: COMMAND_FINGERPRINT,
    preparedFingerprint: PREPARED_FINGERPRINT,
    bindingDigest: BINDING_DIGEST,
  });
}

describe("WO-ITEM-05-007-AJ verifyProductFunctionPreparationBindingClaimedDigestsV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-071");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is CONTRACT_MISMATCH", () => {
    const result = verifyProductFunctionPreparationBindingClaimedDigestsV1(FIXTURE.cases[0]?.input);
    expect(result).toEqual({ status: "error", code: "CONTRACT_MISMATCH" });
  });

  it("accepts three well-formed claimed digests", () => {
    const input = legalInput();
    const result = verifyProductFunctionPreparationBindingClaimedDigestsV1(input);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.commandFingerprint).toBe(COMMAND_FINGERPRINT);
    expect(result.value.preparedFingerprint).toBe(PREPARED_FINGERPRINT);
    expect(result.value.bindingDigest).toBe(BINDING_DIGEST);
    expect(result.value.bindingKind).toBe("product_function_v1");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects an illegal digest", () => {
    const input = legalInput();
    const result = verifyProductFunctionPreparationBindingClaimedDigestsV1({
      ...input,
      bindingDigest: "sha256:GGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGG",
    });
    expect(result).toEqual({ status: "error", code: "CONTRACT_MISMATCH" });
  });

  it("source does not recompute 007-B/K/L", () => {
    expect(SOURCE).toContain("verifyProductFunctionPreparationBindingClaimedDigestsV1");
    expect(SOURCE).toContain("verifyProductFunctionPreparationBindingSchemaKindV1");
    expect(SOURCE).toContain("CONTRACT_MISMATCH");
    expect(SOURCE).not.toContain("digestProductFunctionPrepareCommandV1");
    expect(SOURCE).not.toContain("digestProductFunctionPreparedCoreV1");
    expect(SOURCE).not.toContain("digestProductFunctionPreparationBindingV1");
    expect(SOURCE).not.toContain("compileProductFunctionPreparationBindingV1");
    expect(SOURCE).not.toContain("model-resolution-receipt");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("10_000");
    expect(SOURCE).not.toContain("1_000");
  });
});
