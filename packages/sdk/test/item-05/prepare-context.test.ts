import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createProductFunctionPrepareContext } from "../../src/function/core/application/prepare-context.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-context";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-050";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-context.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-context.ts", import.meta.url),
  "utf8",
);
const LEGAL = Object.freeze({
  sessionRef: Object.freeze({
    kind: "session" as const,
    id: "sess-1",
    revision: 1,
  }),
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
  operationTotalMs: 30000,
});
const DEADLINE = Object.freeze({
  schemaVersion: 1 as const,
  startedAtMonotonicMs: 2001,
  expiresAtMonotonicMs: 32001,
  clockFingerprint: "clock-operation-004-y",
  deadlineDigest: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const,
});

function makeHosts() {
  const deadlineCalls: unknown[] = [];
  const signalCalls: unknown[] = [];
  const controller = new AbortController();
  const deadlineAssemble = Object.freeze({
    assembleDeadline: async (input: unknown) => {
      deadlineCalls.push(input);
      return DEADLINE;
    },
  });
  const liveSignal = Object.freeze({
    readProductFunctionPreparationLiveSignal: async (input: unknown) => {
      signalCalls.push(input);
      return Object.freeze({ signal: controller.signal });
    },
  });
  return Object.freeze({
    deadlineAssemble,
    liveSignal,
    signal: controller.signal,
    counts: () => Object.freeze({
      deadline: deadlineCalls.length,
      signal: signalCalls.length,
    }),
    deadlineCalls,
    signalCalls,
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

describe("WO-ITEM-05-007-Z mintPreparationContext", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-050");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero host calls", async () => {
    const fake = makeHosts();
    const api = createProductFunctionPrepareContext({
      deadlineAssemble: fake.deadlineAssemble,
      liveSignal: fake.liveSignal,
    });
    const error = await captureError(() =>
      api.mintPreparationContext(FIXTURE.cases[0]?.input),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().deadline).toBe(0);
    expect(fake.counts().signal).toBe(0);
  });

  it("assembles deadline then live signal once", async () => {
    const fake = makeHosts();
    const api = createProductFunctionPrepareContext({
      deadlineAssemble: fake.deadlineAssemble,
      liveSignal: fake.liveSignal,
    });
    const result = await api.mintPreparationContext(LEGAL);
    expect(fake.counts().deadline).toBe(1);
    expect(fake.counts().signal).toBe(1);
    expect(fake.deadlineCalls[0]).toEqual({
      operationRef: LEGAL.operationRef,
      attemptRef: LEGAL.attemptRef,
      operationTotalMs: LEGAL.operationTotalMs,
    });
    expect(fake.signalCalls[0]).toEqual({ operationRef: LEGAL.operationRef });
    expect(result.sessionRef).toEqual(LEGAL.sessionRef);
    expect(result.operationRef).toEqual(LEGAL.operationRef);
    expect(result.attemptRef).toEqual(LEGAL.attemptRef);
    expect(result.deadline).toBe(DEADLINE);
    expect(result.signal).toBe(fake.signal);
    expect(result.signal.aborted).toBe(false);
    expect(Object.keys(result)).toEqual([
      "sessionRef",
      "operationRef",
      "attemptRef",
      "deadline",
      "signal",
    ]);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("rejects illegal total with zero host calls", async () => {
    const fake = makeHosts();
    const api = createProductFunctionPrepareContext({
      deadlineAssemble: fake.deadlineAssemble,
      liveSignal: fake.liveSignal,
    });
    const error = await captureError(() =>
      api.mintPreparationContext({
        ...LEGAL,
        operationTotalMs: 0,
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().deadline).toBe(0);
    expect(fake.counts().signal).toBe(0);
  });

  it("forwards host errors after a legal decode", async () => {
    const hostError = Object.freeze({
      code: "RECONCILIATION_REQUIRED" as const,
      retry: "never" as const,
      recovery: "retry_with_current_state" as const,
    });
    const deadlineCalls: unknown[] = [];
    const deadlineAssemble = Object.freeze({
      assembleDeadline: async (input: unknown) => {
        deadlineCalls.push(input);
        throw hostError;
      },
    });
    const liveSignal = Object.freeze({
      readProductFunctionPreparationLiveSignal: async () => {
        throw new Error("signal should not run");
      },
    });
    const api = createProductFunctionPrepareContext({ deadlineAssemble, liveSignal });
    const error = await captureError(() => api.mintPreparationContext(LEGAL));
    expect(error).toBe(hostError);
    expect(deadlineCalls).toHaveLength(1);
  });

  it("source does not import adapters or mention forbidden words", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareContext");
    expect(SOURCE).toContain("mintPreparationContext");
    expect(SOURCE).toContain("assembleDeadline");
    expect(SOURCE).toContain("readProductFunctionPreparationLiveSignal");
    expect(SOURCE).not.toContain("createOperationApplicationService");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("10_000");
    expect(SOURCE).not.toContain("1_000");
  });
});
