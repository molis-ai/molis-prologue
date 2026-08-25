import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createProductFunctionPrepareRecordStage } from "../../src/function/core/application/prepare-record-stage.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-record-stage";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-038";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-record-stage.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-record-stage.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["extra-key"]);
const LEGAL = Object.freeze({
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
  currentStage: "operation_prepared",
  nextStage: "function_frozen",
  fact: Object.freeze({
    kind: "function_bundle",
    ref: Object.freeze({ kind: "frozen-resource-bundle" as const, id: "frb-1", revision: 1 }),
    receiptDigest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc" as const,
  }),
  stageIdempotencyKey: "pfp:stage-function:007-r",
});

function makeHost() {
  const calls: unknown[] = [];
  let commitCalls = 0;
  const receipts = new Map<string, Readonly<{ readonly disposition: "applied" | "replayed" }>>();
  const host = Object.freeze({
    recordProductFunctionPreparationStage: async (input: unknown) => {
      calls.push(input);
      const key = (input as { readonly stageIdempotencyKey: string }).stageIdempotencyKey;
      const prior = receipts.get(key);
      if (prior) return prior;
      commitCalls += 1;
      const receipt = Object.freeze({
        disposition: "applied" as const,
        commandKind: "record-preparation-stage" as const,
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
    counts: () => Object.freeze({ record: calls.length, commit: commitCalls }),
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

describe("WO-ITEM-05-007-R recordStage", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-038");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero record", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareRecordStage({ operationRecordStage: fake.host });
    const error = await captureError(() => api.recordStage(FIXTURE.cases[0]?.input as never));
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().record).toBe(0);
    expect(fake.counts().commit).toBe(0);
  });

  it("forwards the closed six keys once", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareRecordStage({ operationRecordStage: fake.host });
    const result = await api.recordStage(LEGAL);
    expect(fake.counts().record).toBe(1);
    expect(fake.counts().commit).toBe(1);
    expect(result).toMatchObject({ disposition: "applied", commandKind: "record-preparation-stage" });
    expect(fake.calls[0]).toEqual(LEGAL);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("rejects illegal nextStage with zero record", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareRecordStage({ operationRecordStage: fake.host });
    const error = await captureError(() =>
      api.recordStage({
        ...LEGAL,
        nextStage: "ready",
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().record).toBe(0);
  });

  it("source does not import adapters or ITEM-04 values", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareRecordStage");
    expect(SOURCE).toContain("recordStage");
    expect(SOURCE).toContain("recordProductFunctionPreparationStage");
    expect(SOURCE).not.toContain("createOperationApplicationService");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("classifyProductFunctionPreparationStageEdgeV1");
  });
});
