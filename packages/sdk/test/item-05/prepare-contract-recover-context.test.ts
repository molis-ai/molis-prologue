import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { sha256Digest } from "../../src/kernel/sha256.js";
import { createProductFunctionPrepareContractRecoverFromContext } from "../../src/function/core/application/prepare-contract-recover-context.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-contract-recover-context";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-059";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-contract-recover-context.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-contract-recover-context.ts", import.meta.url),
  "utf8",
);
const CONTEXT = sha256Digest(new TextEncoder().encode("capability-007-j"));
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
  bundleRef: Object.freeze({
    kind: "frozen-resource-bundle" as const,
    id: "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
    revision: 1,
  }),
  expectedReceiptDigest: "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
});

function makeHost() {
  const calls: unknown[] = [];
  let freezeCalls = 0;
  const host = Object.freeze({
    freeze: async () => {
      freezeCalls += 1;
      throw new Error("freeze must not run");
    },
    readBundle: async (input: unknown) => {
      calls.push(input);
      return Object.freeze({
        replayed: false,
        bundleRef: (input as { readonly bundleRef: unknown }).bundleRef,
        capabilityContextDigest: (input as { readonly capabilityContextDigest: string }).capabilityContextDigest,
      });
    },
  });
  return Object.freeze({
    host,
    calls,
    counts: () => Object.freeze({ readBundle: calls.length, freeze: freezeCalls }),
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

describe("WO-ITEM-05-007-J2 recoverContractsFromContext", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-059");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero readBundle", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareContractRecoverFromContext({
      contractFreeze: fake.host,
      capabilityContextDigest: CONTEXT,
    });
    const error = await captureError(() =>
      api.recoverContractsFromContext(FIXTURE.cases[0]?.input),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().readBundle).toBe(0);
    expect(fake.counts().freeze).toBe(0);
  });

  it("reads one contract bundle from context refs and injects the factory digest", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareContractRecoverFromContext({
      contractFreeze: fake.host,
      capabilityContextDigest: CONTEXT,
    });
    const result = await api.recoverContractsFromContext(LEGAL);
    expect(fake.counts().readBundle).toBe(1);
    expect(fake.counts().freeze).toBe(0);
    expect(fake.calls[0]).toEqual({
      sessionRef: LEGAL.sessionRef,
      operationRef: LEGAL.operationRef,
      bundleRef: LEGAL.bundleRef,
      expectedReceiptDigest: LEGAL.expectedReceiptDigest,
      capabilityContextDigest: CONTEXT,
    });
    expect(result).toMatchObject({ replayed: false });
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("rejects a capability digest on the call with zero readBundle", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareContractRecoverFromContext({
      contractFreeze: fake.host,
      capabilityContextDigest: CONTEXT,
    });
    const error = await captureError(() =>
      api.recoverContractsFromContext({
        ...LEGAL,
        capabilityContextDigest: CONTEXT,
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().readBundle).toBe(0);
    expect(fake.counts().freeze).toBe(0);
  });

  it("source does not import adapters or mention forbidden words", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareContractRecoverFromContext");
    expect(SOURCE).toContain("recoverContractsFromContext");
    expect(SOURCE).toContain("base.recoverContracts");
    expect(SOURCE).not.toContain("createAdminFreezeService");
    expect(SOURCE).not.toContain("resolveForUse");
    expect(SOURCE).not.toContain("createOperationApplicationService");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("10_000");
    expect(SOURCE).not.toContain("1_000");
  });
});
