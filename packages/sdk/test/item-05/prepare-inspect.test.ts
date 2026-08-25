import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createProductFunctionPrepareInspect } from "../../src/function/core/application/prepare-inspect.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-inspect";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-036";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-inspect.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-inspect.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["extra-key"]);
const OPERATION_REF = Object.freeze({
  kind: "operation" as const,
  id: "pfop:b686d8f10401a21972b99e81339af564a8b8597c41e60129d6ad8218f989cdab",
  revision: 3,
});
const ATTEMPT_REF = Object.freeze({
  kind: "attempt" as const,
  id: "pfat:08c6084574947972835c6033d0fa4f6fa06a421393e370a16ebe17a4c66f3fcd",
  revision: 2,
});
const FAILED = Object.freeze({
  outcome: "failed" as const,
  facts: Object.freeze([]) as readonly [],
  operationRef: OPERATION_REF,
  attemptRef: ATTEMPT_REF,
  errorCode: "FUNCTION_NOT_EXECUTABLE" as const,
});
const RESUME = Object.freeze({
  outcome: "resume" as const,
  stage: "operation_prepared" as const,
  facts: Object.freeze([]) as readonly [],
  operationRef: Object.freeze({
    kind: "operation" as const,
    id: OPERATION_REF.id,
    revision: 2,
  }),
  attemptRef: Object.freeze({
    kind: "attempt" as const,
    id: ATTEMPT_REF.id,
    revision: 1,
  }),
});

function makeHost(receipt: unknown) {
  const calls: unknown[] = [];
  const host = Object.freeze({
    inspectProductFunctionPreparation: async (input: unknown) => {
      calls.push(input);
      return receipt;
    },
  });
  return Object.freeze({
    host,
    calls,
    counts: () => Object.freeze({ inspect: calls.length }),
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

describe("WO-ITEM-05-007-P inspectPreparation", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-036");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero inspect", async () => {
    const fake = makeHost(FAILED);
    const api = createProductFunctionPrepareInspect({ operationInspect: fake.host });
    const error = await captureError(() => api.inspectPreparation(FIXTURE.cases[0]?.input as never));
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().inspect).toBe(0);
  });

  it("forwards the failed inspect receipt once", async () => {
    const fake = makeHost(FAILED);
    const api = createProductFunctionPrepareInspect({ operationInspect: fake.host });
    const result = await api.inspectPreparation({ operationRef: OPERATION_REF });
    expect(fake.counts().inspect).toBe(1);
    expect(fake.calls[0]).toEqual({ operationRef: OPERATION_REF });
    expect(result).toBe(FAILED);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("forwards the resume inspect receipt", async () => {
    const fake = makeHost(RESUME);
    const api = createProductFunctionPrepareInspect({ operationInspect: fake.host });
    const result = await api.inspectPreparation({
      operationRef: RESUME.operationRef,
    });
    expect(fake.counts().inspect).toBe(1);
    expect(result).toBe(RESUME);
    expect(result).toMatchObject({ outcome: "resume", stage: "operation_prepared" });
  });

  it("source does not import adapters or ITEM-04 values", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareInspect");
    expect(SOURCE).toContain("inspectPreparation");
    expect(SOURCE).toContain("inspectProductFunctionPreparation");
    expect(SOURCE).not.toContain("createOperationApplicationService");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
  });
});
