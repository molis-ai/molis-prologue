import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createProductFunctionPrepareFinalizeBindingAssemble } from "../../src/function/core/application/prepare-finalize-binding-assemble.js";
import { assembleProductFunctionPreparationBindingDigestV1 } from "../../src/function/core/domain/prepare-binding-assemble.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-finalize-binding-assemble";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-049";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-finalize-binding-assemble.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-finalize-binding-assemble.ts", import.meta.url),
  "utf8",
);
const COMMAND = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const;
const LEGAL_CORE = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: "op-1", revision: 1 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: "att-1", revision: 1 }),
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 }),
  functionRef: Object.freeze({ kind: "product-function" as const, id: "fn-1", revision: 1 }),
  functionFingerprint: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  functionBundleRef: Object.freeze({
    kind: "frozen-resource-bundle" as const,
    id: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    revision: 1,
  }),
  functionBundleReceiptDigest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
  inputContractRef: Object.freeze({ kind: "contract" as const, id: "ctr-in", revision: 1 }),
  inputContractFingerprint: "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
  outputContractRef: Object.freeze({ kind: "contract" as const, id: "ctr-out", revision: 1 }),
  outputContractFingerprint: "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
  contractBundleRef: Object.freeze({
    kind: "frozen-resource-bundle" as const,
    id: "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
    revision: 1,
  }),
  contractBundleReceiptDigest: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
  preparedInputResourceReceiptCanonicalBytes: new Uint8Array([4, 5, 6]),
  inputValidationReceiptDigest: "sha256:2222222222222222222222222222222222222222222222222222222222222222",
  modelResolutionRef: Object.freeze({
    kind: "model-resolution-receipt" as const,
    id: "sha256:3333333333333333333333333333333333333333333333333333333333333333",
    revision: 1,
  }),
  modelResolutionReceiptDigest: "sha256:4444444444444444444444444444444444444444444444444444444444444444",
  promptBuilderDescriptorCanonicalBytes: new Uint8Array([7, 8, 9]),
  operationDeadlineDigest: "sha256:5555555555555555555555555555555555555555555555555555555555555555",
});
const LEGAL = Object.freeze({
  ...LEGAL_CORE,
  prepareCommandFingerprint: COMMAND,
  expectedStage: "model_resolved" as const,
  stageIdempotencyKey: "pfp:finalize:007-s2",
});

function makeHost() {
  const calls: unknown[] = [];
  const host = Object.freeze({
    finalizeProductFunctionPreparationBinding: async (input: unknown) => {
      calls.push(input);
      return Object.freeze({
        disposition: "applied" as const,
        commandKind: "finalize-preparation" as const,
        operationRef: (input as { readonly operationRef: unknown }).operationRef,
        attemptRef: (input as { readonly attemptRef: unknown }).attemptRef,
      });
    },
  });
  return Object.freeze({
    host,
    calls,
    counts: () => Object.freeze({ finalize: calls.length }),
  });
}

async function captureError(operation: () => Promise<unknown>): Promise<unknown> {
  try {
    await operation();
  } catch (error) {
    return error;
  }
  throw new Error("expected failure");
}

describe("WO-ITEM-05-007-S2 finalizePreparationBindingAssembled", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-049");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero finalize", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareFinalizeBindingAssemble({
      operationFinalizeBinding: fake.host,
    });
    const error = await captureError(() =>
      api.finalizePreparationBindingAssembled(FIXTURE.cases[0]?.input),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().finalize).toBe(0);
  });

  it("forwards assembled digests to the six-key finalize once", async () => {
    const assembled = assembleProductFunctionPreparationBindingDigestV1({
      ...LEGAL_CORE,
      prepareCommandFingerprint: COMMAND,
    });
    expect(assembled.status).toBe("ok");
    if (assembled.status !== "ok") return;
    const fake = makeHost();
    const api = createProductFunctionPrepareFinalizeBindingAssemble({
      operationFinalizeBinding: fake.host,
    });
    const result = await api.finalizePreparationBindingAssembled(LEGAL);
    expect(fake.counts().finalize).toBe(1);
    expect(fake.calls[0]).toEqual({
      operationRef: LEGAL.operationRef,
      attemptRef: LEGAL.attemptRef,
      expectedStage: "model_resolved",
      bindingDigest: assembled.value.bindingDigest,
      preparedFingerprint: assembled.value.preparedFingerprint,
      stageIdempotencyKey: LEGAL.stageIdempotencyKey,
    });
    expect(result).toMatchObject({ disposition: "applied", commandKind: "finalize-preparation" });
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("source does not import adapters or mention callContext", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareFinalizeBindingAssemble");
    expect(SOURCE).toContain("finalizePreparationBindingAssembled");
    expect(SOURCE).toContain("assembleProductFunctionPreparationBindingDigestV1");
    expect(SOURCE).not.toContain("createOperationApplicationService");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
  });
});
