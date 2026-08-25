import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createProductFunctionPrepareModelResolve } from "../../src/function/core/application/prepare-model-resolve.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-model-resolve";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-034";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-model-resolve.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-model-resolve.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["extra-key"]);
const SELECTION = Object.freeze({
  kind: "exact" as const,
  modelRef: Object.freeze({ kind: "model" as const, id: "mdl-1", revision: 1 }),
});
const CAPABILITIES = Object.freeze({ schemaVersion: 1 as const });
const LEGAL = Object.freeze({
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "op-1", revision: 2 }),
  selection: SELECTION,
  requiredCapabilities: CAPABILITIES,
  idempotencyKey: "pfp:model:007-n",
});

function makeHost() {
  const calls: unknown[] = [];
  let commitCalls = 0;
  const receipts = new Map<string, Readonly<{ readonly replayed: boolean }>>();
  const host = Object.freeze({
    resolve: async (input: unknown) => {
      calls.push(input);
      const key = (input as { readonly idempotencyKey: string }).idempotencyKey;
      const prior = receipts.get(key);
      if (prior) return prior;
      commitCalls += 1;
      const receipt = Object.freeze({
        replayed: false,
        schemaVersion: (input as { readonly schemaVersion: number }).schemaVersion,
        operationRef: (input as { readonly operationRef: unknown }).operationRef,
        selection: (input as { readonly selection: unknown }).selection,
      });
      receipts.set(key, receipt);
      return receipt;
    },
  });
  return Object.freeze({
    host,
    calls,
    counts: () => Object.freeze({ resolve: calls.length, commit: commitCalls }),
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

describe("WO-ITEM-05-007-N resolveModelForPreparation", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-034");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero resolve", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareModelResolve({ modelResolve: fake.host });
    const error = await captureError(() => api.resolveModel(FIXTURE.cases[0]?.input as never));
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().resolve).toBe(0);
    expect(fake.counts().commit).toBe(0);
  });

  it("resolves once and injects schemaVersion 1 with operationRef", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareModelResolve({ modelResolve: fake.host });
    await api.resolveModel(LEGAL);
    expect(fake.counts().resolve).toBe(1);
    expect(fake.counts().commit).toBe(1);
    const payload = fake.calls[0] as {
      readonly schemaVersion: number;
      readonly sessionRef: unknown;
      readonly operationRef: unknown;
      readonly selection: unknown;
      readonly requiredCapabilities: unknown;
      readonly idempotencyKey: string;
    };
    expect(payload.schemaVersion).toBe(1);
    expect(payload.sessionRef).toEqual(LEGAL.sessionRef);
    expect(payload.operationRef).toEqual(LEGAL.operationRef);
    expect(payload.selection).toEqual(SELECTION);
    expect(payload.requiredCapabilities).toEqual(CAPABILITIES);
    expect(payload.idempotencyKey).toBe(LEGAL.idempotencyKey);
  });

  it("same key does not commit twice", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareModelResolve({ modelResolve: fake.host });
    await api.resolveModel(LEGAL);
    await api.resolveModel(LEGAL);
    expect(fake.counts().resolve).toBe(2);
    expect(fake.counts().commit).toBe(1);
  });

  it("rejects schemaVersion on the call with zero resolve", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareModelResolve({ modelResolve: fake.host });
    const error = await captureError(() =>
      api.resolveModel({
        ...LEGAL,
        schemaVersion: 1,
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().resolve).toBe(0);
  });

  it("source does not import adapters or ITEM-03 values", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareModelResolve");
    expect(SOURCE).toContain("resolveModel");
    expect(SOURCE).toContain("schemaVersion: 1");
    expect(SOURCE).not.toContain("createModelResolutionService");
    expect(SOURCE).not.toContain("recover(");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
  });
});
