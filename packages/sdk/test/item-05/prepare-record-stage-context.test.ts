import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createProductFunctionPrepareRecordStageFromContext } from "../../src/function/application/prepare-record-stage-context.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-record-stage-context";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-052";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-record-stage-context.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/application/prepare-record-stage-context.ts", import.meta.url),
  "utf8",
);
const LEGAL = Object.freeze({
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 }),
  operationRef: Object.freeze({
    kind: "operation" as const,
    id: "pfop:b686d8f10401a21972b99e81339af564a8b8597c41e60129d6ad8218f989cdab",
    revision: 2,
  }),
  attemptRef: Object.freeze({
    kind: "attempt" as const,
    id: "pfat:08c6084574947972835c6033d0fa4f6fa06a421393e370a16ebe17a4c66f3fcd",
    revision: 1,
  }),
  deadline: Object.freeze({
    schemaVersion: 1 as const,
    startedAtMonotonicMs: 2001,
    expiresAtMonotonicMs: 32001,
    clockFingerprint: "clock-operation-004-y",
    deadlineDigest: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const,
  }),
  signal: true,
  currentStage: "operation_prepared",
  nextStage: "function_frozen",
  fact: Object.freeze({
    kind: "function_bundle",
    ref: Object.freeze({ kind: "frozen-resource-bundle" as const, id: "frb-1", revision: 1 }),
    receiptDigest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc" as const,
  }),
  stageIdempotencyKey: "pfp:stage-function:007-r2",
});

function makeHost() {
  const calls: unknown[] = [];
  const host = Object.freeze({
    recordProductFunctionPreparationStage: async (input: unknown) => {
      calls.push(input);
      return Object.freeze({
        disposition: "applied" as const,
        commandKind: "record-preparation-stage" as const,
        operationRef: (input as { readonly operationRef: unknown }).operationRef,
        attemptRef: (input as { readonly attemptRef: unknown }).attemptRef,
      });
    },
  });
  return Object.freeze({
    host,
    calls,
    counts: () => Object.freeze({ record: calls.length }),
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

describe("WO-ITEM-05-007-R2 recordStageFromContext", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-052");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero record", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareRecordStageFromContext({
      operationRecordStage: fake.host,
    });
    const error = await captureError(() =>
      api.recordStageFromContext(FIXTURE.cases[0]?.input),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().record).toBe(0);
  });

  it("forwards the 007-R six keys from context refs", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareRecordStageFromContext({
      operationRecordStage: fake.host,
    });
    const result = await api.recordStageFromContext(LEGAL);
    expect(fake.counts().record).toBe(1);
    expect(fake.calls[0]).toEqual({
      operationRef: LEGAL.operationRef,
      attemptRef: LEGAL.attemptRef,
      currentStage: LEGAL.currentStage,
      nextStage: LEGAL.nextStage,
      fact: LEGAL.fact,
      stageIdempotencyKey: LEGAL.stageIdempotencyKey,
    });
    expect(result).toMatchObject({ disposition: "applied", commandKind: "record-preparation-stage" });
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("rejects illegal nextStage with zero record", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareRecordStageFromContext({
      operationRecordStage: fake.host,
    });
    const error = await captureError(() =>
      api.recordStageFromContext({
        ...LEGAL,
        nextStage: "ready",
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().record).toBe(0);
  });

  it("source does not import adapters or mention forbidden words", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareRecordStageFromContext");
    expect(SOURCE).toContain("recordStageFromContext");
    expect(SOURCE).toContain("recordProductFunctionPreparationStage");
    expect(SOURCE).not.toContain("createOperationApplicationService");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("10_000");
    expect(SOURCE).not.toContain("1_000");
  });
});
