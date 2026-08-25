import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { sha256Digest } from "../../src/kernel/sha256.js";
import { createProductFunctionPrepareContractFreezeFromContext } from "../../src/function/core/application/prepare-contract-freeze-context.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-contract-freeze-context";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-055";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-contract-freeze-context.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-contract-freeze-context.ts", import.meta.url),
  "utf8",
);
const CONTEXT = sha256Digest(new TextEncoder().encode("capability-007-h"));
const INPUT_FP = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const OUTPUT_FP = "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";
const INPUT_REF = Object.freeze({ kind: "contract" as const, id: "ctr-in", revision: 1 });
const OUTPUT_REF = Object.freeze({ kind: "contract" as const, id: "ctr-out", revision: 1 });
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
  inputContractRef: INPUT_REF,
  inputContractFingerprint: INPUT_FP,
  outputContractRef: OUTPUT_REF,
  outputContractFingerprint: OUTPUT_FP,
  idempotencyKey: "pfp:contracts:007-h",
});

function makeHost() {
  const calls: unknown[] = [];
  const host = Object.freeze({
    freeze: async (input: unknown) => {
      calls.push(input);
      return Object.freeze({
        replayed: false,
        resources: (input as { readonly resources: readonly unknown[] }).resources,
        capabilityContextDigest: (input as { readonly capabilityContextDigest: string }).capabilityContextDigest,
      });
    },
  });
  return Object.freeze({
    host,
    calls,
    counts: () => Object.freeze({ freeze: calls.length }),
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

describe("WO-ITEM-05-007-H2 freezeContractsFromContext", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-055");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero freeze", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareContractFreezeFromContext({
      contractFreeze: fake.host,
      capabilityContextDigest: CONTEXT,
    });
    const error = await captureError(() =>
      api.freezeContractsFromContext(FIXTURE.cases[0]?.input),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().freeze).toBe(0);
  });

  it("forwards the 007-H freeze payload from context refs", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareContractFreezeFromContext({
      contractFreeze: fake.host,
      capabilityContextDigest: CONTEXT,
    });
    const result = await api.freezeContractsFromContext(LEGAL);
    expect(fake.counts().freeze).toBe(1);
    const payload = fake.calls[0] as {
      readonly resources: readonly Readonly<{ readonly ref: unknown; readonly expectedFingerprint: string }>[];
      readonly capabilityContextDigest: string;
      readonly sessionRef: unknown;
      readonly operationRef: unknown;
      readonly idempotencyKey: string;
    };
    expect(payload.sessionRef).toEqual(LEGAL.sessionRef);
    expect(payload.operationRef).toEqual(LEGAL.operationRef);
    expect(payload.resources).toHaveLength(2);
    expect(payload.resources[0]?.ref).toEqual(INPUT_REF);
    expect(payload.resources[0]?.expectedFingerprint).toBe(INPUT_FP);
    expect(payload.resources[1]?.ref).toEqual(OUTPUT_REF);
    expect(payload.resources[1]?.expectedFingerprint).toBe(OUTPUT_FP);
    expect(payload.capabilityContextDigest).toBe(CONTEXT);
    expect(payload.idempotencyKey).toBe(LEGAL.idempotencyKey);
    expect(result).toMatchObject({ replayed: false });
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("rejects the same contract ref with zero freeze", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareContractFreezeFromContext({
      contractFreeze: fake.host,
      capabilityContextDigest: CONTEXT,
    });
    const error = await captureError(() =>
      api.freezeContractsFromContext({
        ...LEGAL,
        outputContractRef: INPUT_REF,
        outputContractFingerprint: OUTPUT_FP,
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().freeze).toBe(0);
  });

  it("source does not import adapters or mention forbidden words", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareContractFreezeFromContext");
    expect(SOURCE).toContain("freezeContractsFromContext");
    expect(SOURCE).not.toContain("createAdminFreezeService");
    expect(SOURCE).not.toContain("compileProductFunctionPrepareFreezePlanV1");
    expect(SOURCE).not.toContain("createOperationApplicationService");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("10_000");
    expect(SOURCE).not.toContain("1_000");
  });
});
