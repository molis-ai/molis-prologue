import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createProductFunctionPrepareInputWrite } from "../../src/function/core/application/prepare-input-write.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-input-write";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-040";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-input-write.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-input-write.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["extra-key"]);
const LEGAL = Object.freeze({
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "op-1", revision: 2 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: "att-1", revision: 1 }),
  resourceId: "pfin:c4edcfa52c3cf6ecaf695409a6c5e45c1140d21a83b97e0c149e3fc2b4b3b2b0",
  sourceHex: "7b7d",
  canonicalJsonUtf8Bytes: 2,
  valueFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const,
  idempotencyKey: "pfp:input:007-t",
});

function makeHost() {
  const calls: unknown[] = [];
  let commitCalls = 0;
  const receipts = new Map<string, Readonly<{ readonly role: "preparation_input" }>>();
  const host = Object.freeze({
    writePreparedInput: async (input: unknown) => {
      calls.push(input);
      const key = (input as { readonly idempotencyKey: string }).idempotencyKey;
      const prior = receipts.get(key);
      if (prior) return prior;
      commitCalls += 1;
      const receipt = Object.freeze({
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
      receipts.set(key, receipt);
      return receipt;
    },
  });
  return Object.freeze({
    host,
    calls,
    counts: () => Object.freeze({ write: calls.length, commit: commitCalls }),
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

describe("WO-ITEM-05-007-T writePreparedInputForPreparation", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-040");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero write", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareInputWrite({ inputResourceWrite: fake.host });
    const error = await captureError(() =>
      api.writePreparedInputForPreparation(FIXTURE.cases[0]?.input as never),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().write).toBe(0);
    expect(fake.counts().commit).toBe(0);
  });

  it("forwards the closed eight keys once", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareInputWrite({ inputResourceWrite: fake.host });
    const result = await api.writePreparedInputForPreparation(LEGAL);
    expect(fake.counts().write).toBe(1);
    expect(fake.counts().commit).toBe(1);
    expect(result).toMatchObject({ role: "preparation_input" });
    expect(fake.calls[0]).toEqual(LEGAL);
    expect(result).not.toHaveProperty("receiptDigest");
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("rejects out-of-range bytes with zero write", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareInputWrite({ inputResourceWrite: fake.host });
    const error = await captureError(() =>
      api.writePreparedInputForPreparation({
        ...LEGAL,
        canonicalJsonUtf8Bytes: 0,
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().write).toBe(0);
  });

  it("source does not import adapters or ITEM-04 values", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareInputWrite");
    expect(SOURCE).toContain("writePreparedInputForPreparation");
    expect(SOURCE).toContain("writePreparedInput");
    expect(SOURCE).not.toContain("createPreparedInputResourceWriter");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("digestProductFunctionPreparedInputResourceReceiptV1");
    expect(SOURCE).not.toContain("recoverPreparedInput");
    expect(SOURCE).not.toContain("readPreparedInput");
  });
});
