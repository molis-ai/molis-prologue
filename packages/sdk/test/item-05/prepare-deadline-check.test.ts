import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createProductFunctionPrepareDeadlineCheck } from "../../src/function/core/application/prepare-deadline-check.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-deadline-check";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-042";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-deadline-check.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-deadline-check.ts", import.meta.url), "utf8",
);
const REQUIRED_IDS = Object.freeze(["extra-key"]);
const LEGAL = Object.freeze({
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
  operationTotalMs: 30000,
});

function makeHost() {
  const calls: unknown[] = [];
  const host = Object.freeze({
    checkProductFunctionPreparationDeadline: async (input: unknown) => {
      calls.push(input);
      return Object.freeze({ outcome: "active" as const });
    },
  });
  return Object.freeze({
    host,
    calls,
    counts: () => Object.freeze({ check: calls.length }),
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

describe("WO-ITEM-05-007-V checkDeadline", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-042");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero check", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareDeadlineCheck({ operationDeadline: fake.host });
    const error = await captureError(() => api.checkDeadline(FIXTURE.cases[0]?.input as never));
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().check).toBe(0);
  });

  it("forwards the closed three keys once", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareDeadlineCheck({ operationDeadline: fake.host });
    const result = await api.checkDeadline(LEGAL);
    expect(fake.counts().check).toBe(1);
    expect(result).toEqual({ outcome: "active" });
    expect(fake.calls[0]).toEqual(LEGAL);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("rejects unknown total with zero check", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareDeadlineCheck({ operationDeadline: fake.host });
    const error = await captureError(() =>
      api.checkDeadline({
        ...LEGAL,
        operationTotalMs: 0,
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().check).toBe(0);
  });

  it("source does not import adapters or ITEM-04 values", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareDeadlineCheck");
    expect(SOURCE).toContain("checkDeadline");
    expect(SOURCE).toContain("checkProductFunctionPreparationDeadline");
    expect(SOURCE).toContain("canonicalSafeIntegerDecimalBytes");
    expect(SOURCE).not.toContain("createOperationApplicationService");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("digestProductFunctionPrepareDeadlineV1");
    expect(SOURCE).not.toContain("10_000");
    expect(SOURCE).not.toContain("1_000");
  });
});
