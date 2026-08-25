import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createProductFunctionPrepareFail } from "../../src/function/core/application/prepare-fail.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-fail";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-035";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-fail.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-fail.ts", import.meta.url),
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
  errorCode: "FUNCTION_NOT_EXECUTABLE",
  idempotencyKey: "pfp:fail:007-o",
});

function makeHost() {
  const calls: unknown[] = [];
  let commitCalls = 0;
  const receipts = new Map<string, Readonly<{ readonly disposition: "applied" | "replayed" }>>();
  const host = Object.freeze({
    failProductFunctionPreparation: async (input: unknown) => {
      calls.push(input);
      const key = (input as { readonly idempotencyKey: string }).idempotencyKey;
      const prior = receipts.get(key);
      if (prior) return prior;
      commitCalls += 1;
      const receipt = Object.freeze({
        disposition: "applied" as const,
        commandKind: "fail-preparation" as const,
        operationRef: (input as { readonly operationRef: unknown }).operationRef,
        attemptRef: (input as { readonly attemptRef: unknown }).attemptRef,
        errorCode: (input as { readonly errorCode: string }).errorCode,
        terminalFingerprint: (input as { readonly terminalFingerprint: string }).terminalFingerprint,
      });
      receipts.set(key, receipt);
      return receipt;
    },
  });
  return Object.freeze({
    host,
    calls,
    counts: () => Object.freeze({ fail: calls.length, commit: commitCalls }),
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

describe("WO-ITEM-05-007-O failPreparation", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-035");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero fail", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareFail({ operationFail: fake.host });
    const error = await captureError(() => api.failPreparation(FIXTURE.cases[0]?.input as never));
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().fail).toBe(0);
    expect(fake.counts().commit).toBe(0);
  });

  it("forwards the closed five keys once", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareFail({ operationFail: fake.host });
    const result = await api.failPreparation(LEGAL);
    expect(fake.counts().fail).toBe(1);
    expect(fake.counts().commit).toBe(1);
    expect(result).toMatchObject({ disposition: "applied", commandKind: "fail-preparation" });
    expect(fake.calls[0]).toEqual(LEGAL);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("same key does not commit twice", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareFail({ operationFail: fake.host });
    await api.failPreparation(LEGAL);
    await api.failPreparation(LEGAL);
    expect(fake.counts().fail).toBe(2);
    expect(fake.counts().commit).toBe(1);
  });

  it("rejects unknown errorCode with zero fail", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareFail({ operationFail: fake.host });
    const error = await captureError(() =>
      api.failPreparation({
        ...LEGAL,
        errorCode: "NOT_A_PREPARE_FAIL_CODE",
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().fail).toBe(0);
  });

  it("source does not import adapters or ITEM-04 values", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareFail");
    expect(SOURCE).toContain("failPreparation");
    expect(SOURCE).toContain("failProductFunctionPreparation");
    expect(SOURCE).not.toContain("createOperationApplicationService");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("digestProductFunctionPrepareFailureV1");
  });
});
