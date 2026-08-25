import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createProductFunctionPrepareFinalizeBindingFromContext } from "../../src/function/core/application/prepare-finalize-binding-context.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-finalize-binding-context";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-053";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-finalize-binding-context.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-finalize-binding-context.ts", import.meta.url),
  "utf8",
);
const LEGAL = Object.freeze({
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 }),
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
  deadline: Object.freeze({
    schemaVersion: 1 as const,
    startedAtMonotonicMs: 2001,
    expiresAtMonotonicMs: 32001,
    clockFingerprint: "clock-operation-004-y",
    deadlineDigest: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const,
  }),
  signal: true,
  expectedStage: "model_resolved",
  bindingDigest: "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const,
  preparedFingerprint: "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const,
  stageIdempotencyKey: "pfp:finalize:007-s",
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

describe("WO-ITEM-05-007-S3 finalizePreparationBindingFromContext", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-053");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero finalize", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareFinalizeBindingFromContext({
      operationFinalizeBinding: fake.host,
    });
    const error = await captureError(() =>
      api.finalizePreparationBindingFromContext(FIXTURE.cases[0]?.input),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().finalize).toBe(0);
  });

  it("forwards the 007-S six keys from context refs", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareFinalizeBindingFromContext({
      operationFinalizeBinding: fake.host,
    });
    const result = await api.finalizePreparationBindingFromContext(LEGAL);
    expect(fake.counts().finalize).toBe(1);
    expect(fake.calls[0]).toEqual({
      operationRef: LEGAL.operationRef,
      attemptRef: LEGAL.attemptRef,
      expectedStage: LEGAL.expectedStage,
      bindingDigest: LEGAL.bindingDigest,
      preparedFingerprint: LEGAL.preparedFingerprint,
      stageIdempotencyKey: LEGAL.stageIdempotencyKey,
    });
    expect(result).toMatchObject({ disposition: "applied", commandKind: "finalize-preparation" });
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("rejects illegal expectedStage with zero finalize", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareFinalizeBindingFromContext({
      operationFinalizeBinding: fake.host,
    });
    const error = await captureError(() =>
      api.finalizePreparationBindingFromContext({
        ...LEGAL,
        expectedStage: "ready",
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().finalize).toBe(0);
  });

  it("source does not import adapters or mention forbidden words", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareFinalizeBindingFromContext");
    expect(SOURCE).toContain("finalizePreparationBindingFromContext");
    expect(SOURCE).toContain("base.finalizePreparationBinding");
    expect(SOURCE).not.toContain("createOperationApplicationService");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("10_000");
    expect(SOURCE).not.toContain("1_000");
  });
});
