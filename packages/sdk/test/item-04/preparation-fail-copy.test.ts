import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { copyAttemptRecordForDomain } from "../../src/session/core/index.js";
import { copyOperationRecordForDomain, type OperationRecordV1 } from "../../src/session/core/index.js";
import { transitionOperation } from "../../src/session/core/index.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "preparation-fail-copy";
  input: Record<string, unknown>;
  expected: Readonly<{ copyable: boolean }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-055";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-fail-copy.v1.json", import.meta.url), "utf8"),
) as Fixture;
const ATTEMPT_SOURCE = readFileSync(
  new URL("../../src/session/core/domain/operation-aggregate.ts", import.meta.url),
  "utf8",
);
const TRANSITION_SOURCE = readFileSync(
  new URL("../../src/session/core/domain/operation-aggregate.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["extra-key"]);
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

function failAfter(): OperationRecordV1 {
  const result = transitionOperation({
    record: RUNNING_PREPARED,
    command: Object.freeze({
      kind: "fail-preparation" as const,
      operationRef: RUNNING_PREPARED.ref,
      attemptRef: Object.freeze({ kind: "attempt" as const, id: "attempt-1", revision: 1 }),
      terminalFingerprint: DIGEST,
      errorCode: "FUNCTION_NOT_EXECUTABLE",
      nowMs: 120,
    }),
  });
  if (result.status !== "ok") {
    throw new Error("expected fail-preparation after-record");
  }
  return result.value.after;
}

describe("WO-ITEM-04-003-F fail-preparation after-record copy", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-055");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const copied = copyOperationRecordForDomain(row.input);
    expect(copied === undefined).toBe(!row.expected.copyable);
    expect(copied).toBeUndefined();
  });

  it("copies the 003-E after-record without dispatchFingerprint", () => {
    const after = failAfter();
    expect(after.attempts[0]?.dispatchFingerprint).toBeUndefined();
    expect(copyOperationRecordForDomain(after)).toEqual(after);
    expect(copyAttemptRecordForDomain(after.attempts[0])).toEqual(after.attempts[0]);
  });

  it("still rejects failed without a failed terminal", () => {
    const after = failAfter();
    const attempt = after.attempts[0];
    if (!attempt) throw new Error("attempt");
    const { terminal, ...rest } = attempt;
    expect(terminal?.kind).toBe("failed");
    expect(copyAttemptRecordForDomain(rest)).toBeUndefined();
  });

  it("source does not change transitions or invent dispatch", () => {
    expect(ATTEMPT_SOURCE).toContain("state === \"failed\"");
    expect(ATTEMPT_SOURCE).not.toContain("Date.now");
    expect(TRANSITION_SOURCE).toContain("fail-preparation");
    expect(TRANSITION_SOURCE).toContain('record.state !== "prepared" || record.attempts.length !== 0');
  });
});
