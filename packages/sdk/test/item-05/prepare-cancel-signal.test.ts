import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createProductFunctionPrepareCancelledSignal } from "../../src/function/core/application/prepare-cancel-signal.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-cancel-signal";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-045";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-cancel-signal.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-cancel-signal.ts", import.meta.url),
  "utf8",
);
const LEGAL = Object.freeze({
  outcome: "cancelled" as const,
  facts: Object.freeze([]) as readonly [],
  operationRef: Object.freeze({
    kind: "operation" as const,
    id: "pfop:b686d8f10401a21972b99e81339af564a8b8597c41e60129d6ad8218f989cdab",
    revision: 3,
  }),
  attemptRef: Object.freeze({
    kind: "attempt" as const,
    id: "pfat:08c6084574947972835c6033d0fa4f6fa06a421393e370a16ebe17a4c66f3fcd",
    revision: 2,
  }),
  errorCode: "FUNCTION_CANCELLED" as const,
});

function makeHost(receipt: unknown) {
  const calls: unknown[] = [];
  const host = Object.freeze({
    projectProductFunctionPreparationCancelledSignal: (input: unknown) => {
      calls.push(input);
      return receipt;
    },
  });
  return Object.freeze({
    host,
    calls,
    counts: () => Object.freeze({ project: calls.length }),
  });
}

function captureError(operation: () => unknown): unknown {
  try {
    operation();
  } catch (error) {
    return error;
  }
  throw new Error("expected failure");
}

describe("WO-ITEM-05-007-Y projectCancelledSignal", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-045");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero project", () => {
    const signal = new AbortController().signal;
    const fake = makeHost(Object.freeze({ signal }));
    const api = createProductFunctionPrepareCancelledSignal({ cancelledSignal: fake.host });
    const error = captureError(() => api.projectCancelledSignal(FIXTURE.cases[0]?.input));
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().project).toBe(0);
  });

  it("forwards the closed five keys once", () => {
    const controller = new AbortController();
    controller.abort();
    const receipt = Object.freeze({ signal: controller.signal });
    const fake = makeHost(receipt);
    const api = createProductFunctionPrepareCancelledSignal({ cancelledSignal: fake.host });
    const result = api.projectCancelledSignal(LEGAL);
    expect(fake.counts().project).toBe(1);
    expect(fake.calls[0]).toEqual(LEGAL);
    expect(result).toBe(receipt);
    expect(result.signal.aborted).toBe(true);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("forwards OPERATION_INVALID from the host", () => {
    const hostError = Object.freeze({
      code: "OPERATION_INVALID" as const,
      retry: "never" as const,
      recovery: "fix_input" as const,
    });
    const fake = makeHost(undefined);
    const host = Object.freeze({
      projectProductFunctionPreparationCancelledSignal: (input: unknown) => {
        fake.calls.push(input);
        throw hostError;
      },
    });
    const api = createProductFunctionPrepareCancelledSignal({ cancelledSignal: host });
    const error = captureError(() => api.projectCancelledSignal(LEGAL));
    expect(error).toBe(hostError);
    expect(fake.calls).toHaveLength(1);
  });

  it("source does not import adapters or ITEM-04 values", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareCancelledSignal");
    expect(SOURCE).toContain("projectCancelledSignal");
    expect(SOURCE).toContain("projectProductFunctionPreparationCancelledSignal");
    expect(SOURCE).not.toContain("createOperationApplicationService");
    expect(SOURCE).not.toContain("projectProductFunctionPreparationCancelledSignal(");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
  });
});
