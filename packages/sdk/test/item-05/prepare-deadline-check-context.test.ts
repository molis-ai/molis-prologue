import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createProductFunctionPrepareDeadlineCheckFromContext } from "../../src/function/application/prepare-deadline-check-context.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-deadline-check-context";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-051";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-deadline-check-context.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/application/prepare-deadline-check-context.ts", import.meta.url),
  "utf8",
);
const LEGAL = Object.freeze({
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 }),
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
  deadline: Object.freeze({
    schemaVersion: 1 as const,
    startedAtMonotonicMs: 2001,
    expiresAtMonotonicMs: 32001,
    clockFingerprint: "clock-operation-004-y",
    deadlineDigest: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const,
  }),
  signal: true,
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

describe("WO-ITEM-05-007-V2 checkDeadlineFromContext", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-051");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero check", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareDeadlineCheckFromContext({
      operationDeadline: fake.host,
    });
    const error = await captureError(() =>
      api.checkDeadlineFromContext(FIXTURE.cases[0]?.input),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().check).toBe(0);
  });

  it("forwards three keys with total from expires minus started", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareDeadlineCheckFromContext({
      operationDeadline: fake.host,
    });
    const result = await api.checkDeadlineFromContext(LEGAL);
    expect(fake.counts().check).toBe(1);
    expect(fake.calls[0]).toEqual({
      operationRef: LEGAL.operationRef,
      attemptRef: LEGAL.attemptRef,
      operationTotalMs: 30000,
    });
    expect(result).toEqual({ outcome: "active" });
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("rejects a zero derived total with zero check", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareDeadlineCheckFromContext({
      operationDeadline: fake.host,
    });
    const error = await captureError(() =>
      api.checkDeadlineFromContext({
        ...LEGAL,
        deadline: Object.freeze({
          ...LEGAL.deadline,
          expiresAtMonotonicMs: LEGAL.deadline.startedAtMonotonicMs,
        }),
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().check).toBe(0);
  });

  it("source does not import adapters or mention forbidden words", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareDeadlineCheckFromContext");
    expect(SOURCE).toContain("checkDeadlineFromContext");
    expect(SOURCE).toContain("checkProductFunctionPreparationDeadline");
    expect(SOURCE).not.toContain("createOperationApplicationService");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("10_000");
    expect(SOURCE).not.toContain("1_000");
  });
});
