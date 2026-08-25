import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createProductFunctionPrepareModelResolveFromContext } from "../../src/function/core/application/prepare-model-resolve-context.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-model-resolve-context";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-057";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-model-resolve-context.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-model-resolve-context.ts", import.meta.url),
  "utf8",
);
const SELECTION = Object.freeze({
  kind: "exact" as const,
  modelRef: Object.freeze({ kind: "model" as const, id: "mdl-1", revision: 1 }),
});
const CAPABILITIES = Object.freeze({ schemaVersion: 1 as const });
const LEGAL = Object.freeze({
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "op-1", revision: 2 }),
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
  selection: SELECTION,
  requiredCapabilities: CAPABILITIES,
  idempotencyKey: "pfp:model:007-n",
});

function makeHost() {
  const calls: unknown[] = [];
  const host = Object.freeze({
    resolve: async (input: unknown) => {
      calls.push(input);
      return Object.freeze({
        replayed: false,
        schemaVersion: (input as { readonly schemaVersion: number }).schemaVersion,
        operationRef: (input as { readonly operationRef: unknown }).operationRef,
        selection: (input as { readonly selection: unknown }).selection,
      });
    },
  });
  return Object.freeze({
    host,
    calls,
    counts: () => Object.freeze({ resolve: calls.length }),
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

describe("WO-ITEM-05-007-N2 resolveModelFromContext", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-057");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero resolve", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareModelResolveFromContext({
      modelResolve: fake.host,
    });
    const error = await captureError(() =>
      api.resolveModelFromContext(FIXTURE.cases[0]?.input),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().resolve).toBe(0);
  });

  it("resolves once and injects schemaVersion 1 from context refs", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareModelResolveFromContext({
      modelResolve: fake.host,
    });
    const result = await api.resolveModelFromContext(LEGAL);
    expect(fake.counts().resolve).toBe(1);
    expect(fake.calls[0]).toEqual({
      schemaVersion: 1,
      sessionRef: LEGAL.sessionRef,
      operationRef: LEGAL.operationRef,
      selection: SELECTION,
      requiredCapabilities: CAPABILITIES,
      idempotencyKey: LEGAL.idempotencyKey,
    });
    expect(result).toMatchObject({ replayed: false, schemaVersion: 1 });
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("rejects schemaVersion on the call with zero resolve", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareModelResolveFromContext({
      modelResolve: fake.host,
    });
    const error = await captureError(() =>
      api.resolveModelFromContext({
        ...LEGAL,
        schemaVersion: 1,
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().resolve).toBe(0);
  });

  it("source does not import adapters or mention forbidden words", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareModelResolveFromContext");
    expect(SOURCE).toContain("resolveModelFromContext");
    expect(SOURCE).toContain("base.resolveModel");
    expect(SOURCE).not.toContain("createModelResolutionService");
    expect(SOURCE).not.toContain("recover(");
    expect(SOURCE).not.toContain("createOperationApplicationService");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("10_000");
    expect(SOURCE).not.toContain("1_000");
  });
});
