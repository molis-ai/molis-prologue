import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createProductFunctionPrepareInputRecoverFromContext } from "../../src/function/core/application/prepare-input-recover-context.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-input-recover-context";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-060";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-input-recover-context.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-input-recover-context.ts", import.meta.url),
  "utf8",
);
const LEGAL = Object.freeze({
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "op-1", revision: 2 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: "att-1", revision: 1 }),
  deadline: Object.freeze({
    schemaVersion: 1 as const,
    startedAtMonotonicMs: 2001,
    expiresAtMonotonicMs: 32001,
    clockFingerprint: "clock-operation-004-y",
    deadlineDigest: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const,
  }),
  signal: true,
  resourceRef: Object.freeze({ kind: "result-resource" as const, id: "pfin-1", revision: 1 }),
  expectedContentDigest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc" as const,
});

function makeHost() {
  const calls: unknown[] = [];
  const host = Object.freeze({
    recoverPreparedInput: async (input: unknown) => {
      calls.push(input);
      return Object.freeze({
        role: "preparation_input" as const,
        mediaType: "application/json" as const,
        resourceRef: (input as { readonly resourceRef: unknown }).resourceRef,
        sessionRef: (input as { readonly sessionRef: unknown }).sessionRef,
        operationRef: (input as { readonly operationRef: unknown }).operationRef,
        attemptRef: (input as { readonly attemptRef: unknown }).attemptRef,
        canonicalJsonUtf8Bytes: 2,
        contentDigest: (input as { readonly expectedContentDigest: string }).expectedContentDigest,
      });
    },
  });
  return Object.freeze({
    host,
    calls,
    counts: () => Object.freeze({ recover: calls.length }),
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

describe("WO-ITEM-05-007-U2 recoverPreparedInputFromContext", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-060");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero recover", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareInputRecoverFromContext({
      inputResourceRecover: fake.host,
    });
    const error = await captureError(() =>
      api.recoverPreparedInputFromContext(FIXTURE.cases[0]?.input),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().recover).toBe(0);
  });

  it("forwards the 007-U five keys from context refs", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareInputRecoverFromContext({
      inputResourceRecover: fake.host,
    });
    const result = await api.recoverPreparedInputFromContext(LEGAL);
    expect(fake.counts().recover).toBe(1);
    expect(fake.calls[0]).toEqual({
      sessionRef: LEGAL.sessionRef,
      operationRef: LEGAL.operationRef,
      attemptRef: LEGAL.attemptRef,
      resourceRef: LEGAL.resourceRef,
      expectedContentDigest: LEGAL.expectedContentDigest,
    });
    expect(result).toMatchObject({ role: "preparation_input" });
    expect(result).not.toHaveProperty("valueFingerprint");
    expect(result).not.toHaveProperty("receiptDigest");
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("rejects illegal digest with zero recover", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareInputRecoverFromContext({
      inputResourceRecover: fake.host,
    });
    const error = await captureError(() =>
      api.recoverPreparedInputFromContext({
        ...LEGAL,
        expectedContentDigest: "not-a-digest",
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().recover).toBe(0);
  });

  it("source does not import adapters or mention forbidden words", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareInputRecoverFromContext");
    expect(SOURCE).toContain("recoverPreparedInputFromContext");
    expect(SOURCE).toContain("recoverPreparedInput");
    expect(SOURCE).not.toContain("createPreparedInputResourceWriter");
    expect(SOURCE).not.toContain("createOperationApplicationService");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("digestProductFunctionPreparedInputResourceReceiptV1");
    expect(SOURCE).not.toContain("readPreparedInput");
    expect(SOURCE).not.toContain("10_000");
    expect(SOURCE).not.toContain("1_000");
  });
});
