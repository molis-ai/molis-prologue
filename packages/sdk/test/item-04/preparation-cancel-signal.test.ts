import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { projectProductFunctionPreparationCancelledSignal } from "../../src/session/core/application/operation-service.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "preparation-cancel-signal";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-064";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-cancel-signal.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/core/application/operation-service.ts", import.meta.url),
  "utf8",
);

function functionBody(source: string, functionName: string): string {
  const declaration = source.indexOf(`function ${functionName}`);
  const opening = source.indexOf("{", declaration);
  let depth = 0;
  for (let index = opening; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(opening, index + 1);
  }
  throw new Error(`missing function body: ${functionName}`);
}
const LEGAL_CANCELLED = Object.freeze({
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
const LEGAL_FAILED = Object.freeze({
  outcome: "failed" as const,
  facts: Object.freeze([]) as readonly [],
  operationRef: LEGAL_CANCELLED.operationRef,
  attemptRef: LEGAL_CANCELLED.attemptRef,
  errorCode: "FUNCTION_NOT_EXECUTABLE" as const,
});
const LEGAL_FAILED_CANCELLED = Object.freeze({
  ...LEGAL_FAILED,
  errorCode: "FUNCTION_CANCELLED" as const,
});
const LEGAL_RESUME = Object.freeze({
  outcome: "resume" as const,
  stage: "operation_prepared" as const,
  facts: Object.freeze([]) as readonly [],
  operationRef: Object.freeze({
    kind: "operation" as const,
    id: LEGAL_CANCELLED.operationRef.id,
    revision: 2,
  }),
  attemptRef: Object.freeze({
    kind: "attempt" as const,
    id: LEGAL_CANCELLED.attemptRef.id,
    revision: 1,
  }),
});

function captureError(operation: () => unknown): unknown {
  try {
    operation();
  } catch (error) {
    return error;
  }
  throw new Error("expected failure");
}

describe("WO-ITEM-04-004-AA cancelled inspect receipt to aborted signal", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-064");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is OPERATION_INVALID", () => {
    const error = captureError(() =>
      projectProductFunctionPreparationCancelledSignal(FIXTURE.cases[0]?.input),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
  });

  it("projects an already-aborted signal from the cancelled receipt", () => {
    const result = projectProductFunctionPreparationCancelledSignal(LEGAL_CANCELLED);
    expect(result.signal).toBeInstanceOf(AbortSignal);
    expect(result.signal.aborted).toBe(true);
    expect(result.signal.reason).not.toBe("FUNCTION_CANCELLED");
    expect(result).not.toHaveProperty("reasonCode");
    expect(result).not.toHaveProperty("errorCode");
    expect(Object.keys(result)).toEqual(["signal"]);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("rejects fail and resume receipts", () => {
    expect(captureError(() => projectProductFunctionPreparationCancelledSignal(LEGAL_FAILED)))
      .toMatchObject({ code: "OPERATION_INVALID" });
    expect(captureError(() => projectProductFunctionPreparationCancelledSignal(LEGAL_FAILED_CANCELLED)))
      .toMatchObject({ code: "OPERATION_INVALID" });
    expect(captureError(() => projectProductFunctionPreparationCancelledSignal(LEGAL_RESUME)))
      .toMatchObject({ code: "OPERATION_INVALID" });
  });

  it("source projects without a controller registry or foreign imports", () => {
    const body = functionBody(SOURCE, "projectProductFunctionPreparationCancelledSignal");
    expect(body).toContain("new AbortController");
    expect(body).toContain("controller.abort()");
    expect(body).not.toContain("new Map");
    expect(body).not.toContain("callContext");
    expect(body).not.toContain("Date.now");
    expect(body).not.toContain("adapters/");
  });
});
