import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createProductFunctionPrepareInputWriteFromContext } from "../../src/function/core/application/prepare-input-write-context.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-input-write-context";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-056";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-input-write-context.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-input-write-context.ts", import.meta.url),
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
  resourceId: "pfin:c4edcfa52c3cf6ecaf695409a6c5e45c1140d21a83b97e0c149e3fc2b4b3b2b0",
  sourceHex: "7b7d",
  canonicalJsonUtf8Bytes: 2,
  valueFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const,
  idempotencyKey: "pfp:input:007-t",
});

function makeHost() {
  const calls: unknown[] = [];
  const host = Object.freeze({
    writePreparedInput: async (input: unknown) => {
      calls.push(input);
      return Object.freeze({
        role: "preparation_input" as const,
        mediaType: "application/json" as const,
        resourceRef: Object.freeze({ kind: "result-resource" as const, id: "pfin-1", revision: 1 }),
        sessionRef: (input as { readonly sessionRef: unknown }).sessionRef,
        operationRef: (input as { readonly operationRef: unknown }).operationRef,
        attemptRef: (input as { readonly attemptRef: unknown }).attemptRef,
        canonicalJsonUtf8Bytes: (input as { readonly canonicalJsonUtf8Bytes: number }).canonicalJsonUtf8Bytes,
        valueFingerprint: (input as { readonly valueFingerprint: string }).valueFingerprint,
        contentDigest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      });
    },
  });
  return Object.freeze({
    host,
    calls,
    counts: () => Object.freeze({ write: calls.length }),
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

describe("WO-ITEM-05-007-T2 writePreparedInputFromContext", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-056");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero write", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareInputWriteFromContext({
      inputResourceWrite: fake.host,
    });
    const error = await captureError(() =>
      api.writePreparedInputFromContext(FIXTURE.cases[0]?.input),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().write).toBe(0);
  });

  it("forwards the 007-T eight keys from context refs", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareInputWriteFromContext({
      inputResourceWrite: fake.host,
    });
    const result = await api.writePreparedInputFromContext(LEGAL);
    expect(fake.counts().write).toBe(1);
    expect(fake.calls[0]).toEqual({
      sessionRef: LEGAL.sessionRef,
      operationRef: LEGAL.operationRef,
      attemptRef: LEGAL.attemptRef,
      resourceId: LEGAL.resourceId,
      sourceHex: LEGAL.sourceHex,
      canonicalJsonUtf8Bytes: LEGAL.canonicalJsonUtf8Bytes,
      valueFingerprint: LEGAL.valueFingerprint,
      idempotencyKey: LEGAL.idempotencyKey,
    });
    expect(result).toMatchObject({ role: "preparation_input" });
    expect(result).not.toHaveProperty("receiptDigest");
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("rejects out-of-range bytes with zero write", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareInputWriteFromContext({
      inputResourceWrite: fake.host,
    });
    const error = await captureError(() =>
      api.writePreparedInputFromContext({
        ...LEGAL,
        canonicalJsonUtf8Bytes: 0,
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().write).toBe(0);
  });

  it("source does not import adapters or mention forbidden words", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareInputWriteFromContext");
    expect(SOURCE).toContain("writePreparedInputFromContext");
    expect(SOURCE).toContain("writePreparedInput");
    expect(SOURCE).not.toContain("createPreparedInputResourceWriter");
    expect(SOURCE).not.toContain("createOperationApplicationService");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("digestProductFunctionPreparedInputResourceReceiptV1");
    expect(SOURCE).not.toContain("10_000");
    expect(SOURCE).not.toContain("1_000");
    expect(SOURCE).not.toContain("16_777_216");
  });
});
