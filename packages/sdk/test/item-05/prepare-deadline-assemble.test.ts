import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createProductFunctionPrepareDeadline } from "../../src/function/core/application/prepare-deadline-assemble.js";
import { digestProductFunctionPrepareDeadlineV1 } from "../../src/function/core/domain/prepare-deadline.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-deadline-assemble";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-043";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-deadline-assemble.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/application/prepare-deadline-assemble.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["extra-key"]);
const LEGAL = Object.freeze({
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
const CLOCK = Object.freeze({
  startedAtMonotonicMs: 2001,
  expiresAtMonotonicMs: 32001,
  clockFingerprint: "clock-operation-004-y",
});

function makeHost() {
  const calls: unknown[] = [];
  const host = Object.freeze({
    readProductFunctionPreparationDeadlineClock: async (input: unknown) => {
      calls.push(input);
      return CLOCK;
    },
  });
  return Object.freeze({
    host,
    calls,
    counts: () => Object.freeze({ clock: calls.length }),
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

describe("WO-ITEM-05-007-W assembleDeadline", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-043");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is FUNCTION_PREPARE_INPUT_INVALID with zero clock read", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareDeadline({ deadlineClock: fake.host });
    const error = await captureError(() => api.assembleDeadline(FIXTURE.cases[0]?.input as never));
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().clock).toBe(0);
  });

  it("assembles DeadlineV1 from 004-Y clock and 007-D digest", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareDeadline({ deadlineClock: fake.host });
    const digested = digestProductFunctionPrepareDeadlineV1(Object.freeze({
      operationId: LEGAL.operationRef.id,
      attemptId: LEGAL.attemptRef.id,
      startedAtMonotonicMs: CLOCK.startedAtMonotonicMs,
      expiresAtMonotonicMs: CLOCK.expiresAtMonotonicMs,
      clockFingerprint: CLOCK.clockFingerprint,
    }));
    expect(digested.status).toBe("ok");
    if (digested.status !== "ok") return;
    const result = await api.assembleDeadline(LEGAL);
    expect(fake.counts().clock).toBe(1);
    expect(fake.calls[0]).toEqual(LEGAL);
    expect(result).toEqual({
      schemaVersion: 1,
      startedAtMonotonicMs: CLOCK.startedAtMonotonicMs,
      expiresAtMonotonicMs: CLOCK.expiresAtMonotonicMs,
      clockFingerprint: CLOCK.clockFingerprint,
      deadlineDigest: digested.value.operationDeadlineDigest,
    });
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("rejects unknown total with zero clock read", async () => {
    const fake = makeHost();
    const api = createProductFunctionPrepareDeadline({ deadlineClock: fake.host });
    const error = await captureError(() =>
      api.assembleDeadline({
        ...LEGAL,
        operationTotalMs: 0,
      }),
    );
    expect(error).toMatchObject({ code: "FUNCTION_PREPARE_INPUT_INVALID" });
    expect(fake.counts().clock).toBe(0);
  });

  it("source does not import adapters or mention callContext", () => {
    expect(SOURCE).toContain("createProductFunctionPrepareDeadline");
    expect(SOURCE).toContain("assembleDeadline");
    expect(SOURCE).toContain("readProductFunctionPreparationDeadlineClock");
    expect(SOURCE).toContain("digestProductFunctionPrepareDeadlineV1");
    expect(SOURCE).not.toContain("createOperationApplicationService");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("AbortSignal");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("10_000");
    expect(SOURCE).not.toContain("1_000");
  });
});
