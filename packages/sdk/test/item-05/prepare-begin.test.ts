import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createProductFunctionPrepareBegin } from "../../src/function/core/application/prepare-begin.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-begin";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-037";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-begin.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-begin.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["extra-key"]);
const LEGAL = Object.freeze({
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 }),
  operationId: "pfop:b686d8f10401a21972b99e81339af564a8b8597c41e60129d6ad8218f989cdab",
  attemptId: "pfat:08c6084574947972835c6033d0fa4f6fa06a421393e370a16ebe17a4c66f3fcd",
  commandFingerprint: "sha256:ff28b79f00fd5627df0a8e2617e6200a8535ccaaba5cdd4d134806d2a4441628" as const,
  inputValueFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const,
  operationTotalMs: 30000,
  idempotencyKey: "pfp:operation:5f67b07d1fcaddd05b84395312de05ae0420c40b5a48e6be8e2e98cda2c89070",
});

function makeHost() {
  const calls: unknown[] = [];
  let commitCalls = 0;
  const receipts = new Map<string, Readonly<{ readonly disposition: "applied" | "replayed" }>>();
  const host = Object.freeze({
    beginProductFunctionPreparation: async (input: unknown) => {
      calls.push(input);
      const key = (input as { readonly idempotencyKey: string }).idempotencyKey;
      const prior = receipts.get(key);
      if (prior) return prior;
      commitCalls += 1;
      const receipt = Object.freeze({
        disposition: "applied" as const,
        commandKind: "prepare-attempt" as const,
        sessionRef: (input as { readonly sessionRef: unknown }).sessionRef,
        operationId: (input as { readonly operationId: string }).operationId,
        attemptId: (input as { readonly attemptId: string }).attemptId,
      });
      receipts.set(key, receipt);
      return receipt;
    },
  });
  return Object.freeze({
    host,
    calls,
    counts: () => Object.freeze({ begin: calls.length, commit: commitCalls }),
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

describe("WO-ITEM-05-007-Q beginPreparation", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-037");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero begin", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareBegin({ operationBegin: fake.host });
    const error = await captureError(() => api.beginPreparation(FIXTURE.cases[0]?.input as never));
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().begin).toBe(0);
    expect(fake.counts().commit).toBe(0);
  });

  it("forwards the closed seven keys once", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareBegin({ operationBegin: fake.host });
    const result = await api.beginPreparation(LEGAL);
    expect(fake.counts().begin).toBe(1);
    expect(fake.counts().commit).toBe(1);
    expect(result).toMatchObject({ disposition: "applied", commandKind: "prepare-attempt" });
    expect(fake.calls[0]).toEqual(LEGAL);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("rejects unknown total with zero begin", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareBegin({ operationBegin: fake.host });
    const error = await captureError(() =>
      api.beginPreparation({
        ...LEGAL,
        operationTotalMs: 0,
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().begin).toBe(0);
  });

  it("source does not import adapters or ITEM-04 values", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareBegin");
    expect(SOURCE).toContain("beginPreparation");
    expect(SOURCE).toContain("beginProductFunctionPreparation");
    expect(SOURCE).toContain("canonicalSafeIntegerDecimalBytes");
    expect(SOURCE).not.toContain("createOperationApplicationService");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("digestProductFunctionPrepareKeyV1");
  });
});
