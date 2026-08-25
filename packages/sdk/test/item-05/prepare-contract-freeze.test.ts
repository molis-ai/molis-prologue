import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { sha256Digest } from "../../src/kernel/sha256.js";
import { createProductFunctionPrepareContractFreeze } from "../../src/function/core/application/prepare-contract-freeze.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-contract-freeze";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-028";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-contract-freeze.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-contract-freeze.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["extra-key"]);
const CONTEXT = sha256Digest(new TextEncoder().encode("capability-007-h"));
const INPUT_FP = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const OUTPUT_FP = "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";
const INPUT_REF = Object.freeze({ kind: "contract" as const, id: "ctr-in", revision: 1 });
const OUTPUT_REF = Object.freeze({ kind: "contract" as const, id: "ctr-out", revision: 1 });
const LEGAL = Object.freeze({
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "op-1", revision: 2 }),
  inputContractRef: INPUT_REF,
  inputContractFingerprint: INPUT_FP,
  outputContractRef: OUTPUT_REF,
  outputContractFingerprint: OUTPUT_FP,
  idempotencyKey: "pfp:contracts:007-h",
});

function makeHost() {
  const calls: unknown[] = [];
  let commitCalls = 0;
  const receipts = new Map<string, Readonly<{ readonly replayed: boolean }>>();
  const host = Object.freeze({
    freeze: async (input: unknown) => {
      calls.push(input);
      const key = (input as { readonly idempotencyKey: string }).idempotencyKey;
      const prior = receipts.get(key);
      if (prior) return prior;
      commitCalls += 1;
      const receipt = Object.freeze({
        replayed: false,
        resources: (input as { readonly resources: readonly unknown[] }).resources,
        capabilityContextDigest: (input as { readonly capabilityContextDigest: string }).capabilityContextDigest,
      });
      receipts.set(key, receipt);
      return receipt;
    },
  });
  return Object.freeze({
    host,
    calls,
    counts: () => Object.freeze({ freeze: calls.length, commit: commitCalls }),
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

describe("WO-ITEM-05-007-H freezeContractsForPreparation", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-028");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero freeze", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareContractFreeze({
      contractFreeze: fake.host,
      capabilityContextDigest: CONTEXT,
    });
    const error = await captureError(() => api.freezeContracts(FIXTURE.cases[0]?.input as never));
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().freeze).toBe(0);
    expect(fake.counts().commit).toBe(0);
  });

  it("freezes two distinct contracts and injects the factory digest", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareContractFreeze({
      contractFreeze: fake.host,
      capabilityContextDigest: CONTEXT,
    });
    await api.freezeContracts(LEGAL);
    expect(fake.counts().freeze).toBe(1);
    expect(fake.counts().commit).toBe(1);
    const payload = fake.calls[0] as {
      readonly resources: readonly Readonly<{ readonly ref: unknown; readonly expectedFingerprint: string }>[];
      readonly capabilityContextDigest: string;
      readonly sessionRef: unknown;
      readonly operationRef: unknown;
    };
    expect(payload.resources).toHaveLength(2);
    expect(payload.resources[0]?.ref).toEqual(INPUT_REF);
    expect(payload.resources[0]?.expectedFingerprint).toBe(INPUT_FP);
    expect(payload.resources[1]?.ref).toEqual(OUTPUT_REF);
    expect(payload.resources[1]?.expectedFingerprint).toBe(OUTPUT_FP);
    expect(payload.capabilityContextDigest).toBe(CONTEXT);
    expect(payload.sessionRef).toEqual(LEGAL.sessionRef);
    expect(payload.operationRef).toEqual(LEGAL.operationRef);
  });

  it("sorts reverse input order by id then revision", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareContractFreeze({
      contractFreeze: fake.host,
      capabilityContextDigest: CONTEXT,
    });
    await api.freezeContracts({
      ...LEGAL,
      inputContractRef: OUTPUT_REF,
      inputContractFingerprint: OUTPUT_FP,
      outputContractRef: INPUT_REF,
      outputContractFingerprint: INPUT_FP,
    });
    const payload = fake.calls[0] as {
      readonly resources: readonly Readonly<{ readonly ref: unknown; readonly expectedFingerprint: string }>[];
    };
    expect(payload.resources).toHaveLength(2);
    expect(payload.resources[0]?.ref).toEqual(INPUT_REF);
    expect(payload.resources[0]?.expectedFingerprint).toBe(INPUT_FP);
    expect(payload.resources[1]?.ref).toEqual(OUTPUT_REF);
    expect(payload.resources[1]?.expectedFingerprint).toBe(OUTPUT_FP);
    expect(fake.counts().freeze).toBe(1);
  });

  it("same key does not commit twice", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareContractFreeze({
      contractFreeze: fake.host,
      capabilityContextDigest: CONTEXT,
    });
    await api.freezeContracts(LEGAL);
    await api.freezeContracts(LEGAL);
    expect(fake.counts().freeze).toBe(2);
    expect(fake.counts().commit).toBe(1);
  });

  it("rejects the same contract ref with zero freeze", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareContractFreeze({
      contractFreeze: fake.host,
      capabilityContextDigest: CONTEXT,
    });
    const error = await captureError(() =>
      api.freezeContracts({
        ...LEGAL,
        outputContractRef: INPUT_REF,
        outputContractFingerprint: OUTPUT_FP,
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().freeze).toBe(0);
  });

  it("rejects a capability digest on the call with zero freeze", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareContractFreeze({
      contractFreeze: fake.host,
      capabilityContextDigest: CONTEXT,
    });
    const error = await captureError(() =>
      api.freezeContracts({
        ...LEGAL,
        capabilityContextDigest: CONTEXT,
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().freeze).toBe(0);
  });

  it("source does not import adapters or freeze-service values", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareContractFreeze");
    expect(SOURCE).toContain("freezeContracts");
    expect(SOURCE).not.toContain("createAdminFreezeService");
    expect(SOURCE).not.toContain("compileProductFunctionPrepareFreezePlanV1");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
  });
});
