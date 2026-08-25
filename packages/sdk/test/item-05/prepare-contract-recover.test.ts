import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { sha256Digest } from "../../src/kernel/sha256.js";
import { createProductFunctionPrepareContractRecover } from "../../src/function/core/application/prepare-contract-recover.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-contract-recover";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-030";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-contract-recover.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-contract-recover.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["extra-key"]);
const CONTEXT = sha256Digest(new TextEncoder().encode("capability-007-j"));
const LEGAL = Object.freeze({
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "op-1", revision: 2 }),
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

describe("WO-ITEM-05-007-J recoverContractsForPreparation", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-030");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero readBundle", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareContractRecover({
      contractFreeze: fake.host,
      capabilityContextDigest: CONTEXT,
    });
    const error = await captureError(() => api.recoverContracts(FIXTURE.cases[0]?.input as never));
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().readBundle).toBe(0);
    expect(fake.counts().freeze).toBe(0);
  });

  it("reads one contract bundle and injects the factory digest", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareContractRecover({
      contractFreeze: fake.host,
      capabilityContextDigest: CONTEXT,
    });
    await api.recoverContracts(LEGAL);
    expect(fake.counts().readBundle).toBe(1);
    expect(fake.counts().freeze).toBe(0);
    const payload = fake.calls[0] as {
      readonly sessionRef: unknown;
      readonly operationRef: unknown;
      readonly bundleRef: unknown;
      readonly expectedReceiptDigest: string;
      readonly capabilityContextDigest: string;
    };
    expect(payload.sessionRef).toEqual(LEGAL.sessionRef);
    expect(payload.operationRef).toEqual(LEGAL.operationRef);
    expect(payload.bundleRef).toEqual(LEGAL.bundleRef);
    expect(payload.expectedReceiptDigest).toBe(LEGAL.expectedReceiptDigest);
    expect(payload.capabilityContextDigest).toBe(CONTEXT);
  });

  it("rejects a capability digest on the call with zero readBundle", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareContractRecover({
      contractFreeze: fake.host,
      capabilityContextDigest: CONTEXT,
    });
    const error = await captureError(() =>
      api.recoverContracts({
        ...LEGAL,
        capabilityContextDigest: CONTEXT,
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().readBundle).toBe(0);
    expect(fake.counts().freeze).toBe(0);
  });

  it("source does not import adapters or freeze-service values", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareContractRecover");
    expect(SOURCE).toContain("recoverContracts");
    expect(SOURCE).toContain("readBundle");
    expect(SOURCE).not.toContain("createAdminFreezeService");
    expect(SOURCE).not.toContain("resolveForUse");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
  });
});
