import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createProductFunctionPrepareCancel } from "../../src/function/core/application/prepare-cancel.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-cancel";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-044";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-cancel.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-cancel.ts", import.meta.url),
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
  terminalFingerprint: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc" as const,
  idempotencyKey: "pfp:cancel:007-x",
});

function makeHost() {
  const calls: unknown[] = [];
  let commitCalls = 0;
  const receipts = new Map<string, Readonly<{ readonly disposition: "applied" | "replayed" }>>();
  const host = Object.freeze({
    cancel: async (input: unknown) => {
      calls.push(input);
      const key = (input as { readonly idempotencyKey: string }).idempotencyKey;
      const prior = receipts.get(key);
      if (prior) return prior;
      commitCalls += 1;
      const receipt = Object.freeze({
        disposition: "applied" as const,
        commandKind: "cancel-operation" as const,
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
    counts: () => Object.freeze({ cancel: calls.length, commit: commitCalls }),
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

describe("WO-ITEM-05-007-X cancelPreparation", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-044");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero cancel", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareCancel({ operationCancel: fake.host });
    const error = await captureError(() => api.cancelPreparation(FIXTURE.cases[0]?.input as never));
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().cancel).toBe(0);
    expect(fake.counts().commit).toBe(0);
  });

  it("forwards the closed four keys once", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareCancel({ operationCancel: fake.host });
    const result = await api.cancelPreparation(LEGAL);
    expect(fake.counts().cancel).toBe(1);
    expect(fake.counts().commit).toBe(1);
    expect(result).toMatchObject({ disposition: "applied", commandKind: "cancel-operation" });
    expect(fake.calls[0]).toEqual(LEGAL);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("rejects illegal digest with zero cancel", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareCancel({ operationCancel: fake.host });
    const error = await captureError(() =>
      api.cancelPreparation({
        ...LEGAL,
        terminalFingerprint: "sha256:not-a-digest",
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().cancel).toBe(0);
  });

  it("rejects reasonCode extra-key with zero cancel", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareCancel({ operationCancel: fake.host });
    const error = await captureError(() =>
      api.cancelPreparation({
        ...LEGAL,
        reasonCode: "user_cancel",
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().cancel).toBe(0);
  });

  it("source does not import adapters or mention callContext", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareCancel");
    expect(SOURCE).toContain("cancelPreparation");
    expect(SOURCE).not.toContain("createOperationApplicationService");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("AbortSignal");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
  });
});
