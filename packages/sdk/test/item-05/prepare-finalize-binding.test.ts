import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createProductFunctionPrepareFinalizeBinding } from "../../src/function/core/application/prepare-finalize-binding.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-finalize-binding";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-039";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-finalize-binding.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-finalize-binding.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["extra-key"]);
const LEGAL = Object.freeze({
  operationRef: Object.freeze({
    kind: "operation" as const,
    id: "pfop:b686d8f10401a21972b99e81339af564a8b8597c41e60129d6ad8218f989cdab",
    revision: 6,
  }),
  attemptRef: Object.freeze({
    kind: "attempt" as const,
    id: "pfat:08c6084574947972835c6033d0fa4f6fa06a421393e370a16ebe17a4c66f3fcd",
    revision: 5,
  }),
  expectedStage: "model_resolved",
  bindingDigest: "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const,
  preparedFingerprint: "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const,
  stageIdempotencyKey: "pfp:finalize:007-s",
});

function makeHost() {
  const calls: unknown[] = [];
  let commitCalls = 0;
  const receipts = new Map<string, Readonly<{ readonly disposition: "applied" | "replayed" }>>();
  const host = Object.freeze({
    finalizeProductFunctionPreparationBinding: async (input: unknown) => {
      calls.push(input);
      const key = (input as { readonly stageIdempotencyKey: string }).stageIdempotencyKey;
      const prior = receipts.get(key);
      if (prior) return prior;
      commitCalls += 1;
      const receipt = Object.freeze({
        disposition: "applied" as const,
        commandKind: "finalize-preparation" as const,
        operationRef: (input as { readonly operationRef: unknown }).operationRef,
        attemptRef: (input as { readonly attemptRef: unknown }).attemptRef,
      });
      receipts.set(key, receipt);
      return receipt;
    },
  });
  return Object.freeze({
    host,
    calls,
    counts: () => Object.freeze({ finalize: calls.length, commit: commitCalls }),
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

describe("WO-ITEM-05-007-S finalizePreparationBinding", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-039");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero finalize", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareFinalizeBinding({ operationFinalizeBinding: fake.host });
    const error = await captureError(() =>
      api.finalizePreparationBinding(FIXTURE.cases[0]?.input as never),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().finalize).toBe(0);
    expect(fake.counts().commit).toBe(0);
  });

  it("forwards the closed six keys once", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareFinalizeBinding({ operationFinalizeBinding: fake.host });
    const result = await api.finalizePreparationBinding(LEGAL);
    expect(fake.counts().finalize).toBe(1);
    expect(fake.counts().commit).toBe(1);
    expect(result).toMatchObject({ disposition: "applied", commandKind: "finalize-preparation" });
    expect(fake.calls[0]).toEqual(LEGAL);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("rejects illegal expectedStage with zero finalize", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareFinalizeBinding({ operationFinalizeBinding: fake.host });
    const error = await captureError(() =>
      api.finalizePreparationBinding({
        ...LEGAL,
        expectedStage: "ready",
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().finalize).toBe(0);
  });

  it("source does not import adapters or ITEM-04 values", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareFinalizeBinding");
    expect(SOURCE).toContain("finalizePreparationBinding");
    expect(SOURCE).toContain("finalizeProductFunctionPreparationBinding");
    expect(SOURCE).not.toContain("createOperationApplicationService");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("digestProductFunctionPreparationBindingV1");
    expect(SOURCE).not.toContain("digestProductFunctionPreparedCoreV1");
  });
});
