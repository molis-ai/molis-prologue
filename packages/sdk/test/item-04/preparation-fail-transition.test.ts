import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { OperationRecordV1 } from "../../src/session/domain/operation.js";
import { transitionOperation } from "../../src/session/domain/transitions.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "preparation-fail-transition";
  input: Record<string, unknown>;
  expected: Readonly<{ status: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-053";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-fail-transition.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/domain/transitions.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["extra-key", "unknown-error-code"]);
const FAIL_CODES = Object.freeze([
  "FUNCTION_REVISION_UNAVAILABLE",
  "FUNCTION_NOT_EXECUTABLE",
  "MODEL_RESOLUTION_FAILED",
  "FUNCTION_TIMEOUT",
  "FUNCTION_CANCELLED",
  "FUNCTION_PREPARE_UNAVAILABLE",
  "RECONCILIATION_REQUIRED",
] as const);
const DIGEST = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const RUNNING_PREPARED = Object.freeze({
  schemaVersion: 1 as const,
  ref: Object.freeze({ kind: "operation" as const, id: "op-fail-prep", revision: 2 }),
  kind: "product_function" as const,
  sessionRef: Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 }),
  state: "running" as const,
  inputFingerprint: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  attempts: Object.freeze([
    Object.freeze({
      schemaVersion: 1 as const,
      id: "attempt-1",
      revision: 1,
      ordinal: 1,
      state: "prepared" as const,
      usageReceiptRefs: Object.freeze([]),
      resultResourceRefs: Object.freeze([]),
    }),
  ]),
  createdAtMs: 100,
  updatedAtMs: 110,
}) satisfies OperationRecordV1;
const PREPARED_ZERO = Object.freeze({
  ...RUNNING_PREPARED,
  state: "prepared" as const,
  attempts: Object.freeze([]),
  ref: Object.freeze({ kind: "operation" as const, id: "op-fail-prep", revision: 1 }),
  updatedAtMs: 100,
}) satisfies OperationRecordV1;

function failCommand(errorCode: string) {
  return Object.freeze({
    kind: "fail-preparation" as const,
    operationRef: Object.freeze({ kind: "operation" as const, id: "op-fail-prep", revision: 2 }),
    attemptRef: Object.freeze({ kind: "attempt" as const, id: "attempt-1", revision: 1 }),
    terminalFingerprint: DIGEST,
    errorCode,
    nowMs: 120,
  });
}

describe("WO-ITEM-04-003-E fail-preparation", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-053");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = transitionOperation(row.input);
    expect(result).toEqual({ status: "error", code: row.expected.code });
    expect(Object.isFrozen(result)).toBe(true);
  });

  it.each(FAIL_CODES)("fails running+prepared with %s", (errorCode) => {
    const result = transitionOperation({
      record: RUNNING_PREPARED,
      command: failCommand(errorCode),
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.beforeRef).toEqual(RUNNING_PREPARED.ref);
    expect(result.value.after.state).toBe("failed");
    expect(result.value.after.ref.revision).toBe(3);
    expect(result.value.after.attempts[0]?.state).toBe("failed");
    expect(result.value.after.attempts[0]?.revision).toBe(2);
    expect(result.value.after.terminal).toEqual({
      kind: "failed",
      terminalFingerprint: DIGEST,
      errorCode,
      retryEligible: false,
    });
    expect(result.value.after.attempts[0]?.terminal).toEqual({
      kind: "failed",
      terminalFingerprint: DIGEST,
      errorCode,
      retryEligible: false,
    });
    expect(result.value.changedAttemptRef).toEqual({
      kind: "attempt",
      id: "attempt-1",
      revision: 2,
    });
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value.after)).toBe(true);
  });

  it("rejects prepared plus zero attempts as INVALID_TRANSITION", () => {
    const result = transitionOperation({
      record: PREPARED_ZERO,
      command: {
        ...failCommand("FUNCTION_NOT_EXECUTABLE"),
        operationRef: Object.freeze({ kind: "operation" as const, id: "op-fail-prep", revision: 1 }),
      },
    });
    expect(result).toEqual({ status: "error", code: "INVALID_TRANSITION" });
  });

  it("source adds fail-preparation without changing fail-validation", () => {
    expect(SOURCE).toContain("fail-preparation");
    expect(SOURCE).toContain("FUNCTION_NOT_EXECUTABLE");
    expect(SOURCE).toContain("FUNCTION_PREPARE_UNAVAILABLE");
    expect(SOURCE).toContain('record.state !== "prepared" || record.attempts.length !== 0');
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("operation-service");
    expect(SOURCE).not.toContain("callContext");
  });
});
