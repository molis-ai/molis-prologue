import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  projectAttemptSnapshot,
  validateAttemptRef,
} from "../../src/session/domain/attempt.js";
import {
  createOperation,
  projectOperationSnapshot,
  retryOperationAsNew,
  type OperationRecordV1,
} from "../../src/session/domain/operation.js";
import {
  transitionOperation,
  type OperationDomainResult,
  type OperationMutationProposalV1,
} from "../../src/session/domain/transitions.js";

type FixtureCase = Readonly<{
  id: string;
  action: "create" | "transition" | "retry-as-new" | "project";
  input: unknown;
  expected: unknown;
}>;

type Fixture = Readonly<{
  schemaVersion: number;
  contractVersion: string;
  cases: readonly FixtureCase[];
}>;

const FIXTURE_URL = new URL(
  "../fixtures/item-04/operation-attempt-transitions-v1.json",
  import.meta.url,
);
const FIXTURE = JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as Fixture;
const CASE_IDS = [
  "create-prepared-operation",
  "prepare-first-attempt",
  "mark-attempt-dispatched",
  "mark-attempt-receiving",
  "settle-dispatched-completed",
  "settle-receiving-completed",
  "settle-failed-final",
  "settle-failed-non-final",
  "settle-cancelled",
  "mark-response-unknown",
  "cancel-prepared-zero-attempt",
  "fail-validation-zero-attempt",
  "cancel-running-prepared-attempt",
  "project-operation-and-attempt",
  "safe-retry-within-operation",
  "public-retry-failed-eligible",
  "public-rerun-cancelled-with-override",
  "reconcile-unknown-completed",
  "reconcile-unknown-failed",
  "reconcile-unknown-cancelled",
  "terminal-identical-replay",
  "terminal-different-binding",
  "stale-operation-revision",
  "stale-attempt-revision",
  "missing-attempt",
  "invalid-transition-receive-before-dispatch",
  "invalid-operation-ref",
  "invalid-fingerprint",
  "invalid-time-regression",
  "invalid-aggregate-revision-invariant",
] as const;

function exactKeys(input: object): readonly PropertyKey[] {
  return Reflect.ownKeys(input);
}

function assertFixtureShape(fixture: Fixture): void {
  if (
    JSON.stringify(exactKeys(fixture)) !== JSON.stringify(["schemaVersion", "contractVersion", "cases"]) ||
    fixture.schemaVersion !== 1 ||
    fixture.contractVersion !== "1.0.0-rc.9" ||
    fixture.cases.length !== 30 ||
    JSON.stringify(fixture.cases.map((row) => row.id)) !== JSON.stringify(CASE_IDS)
  ) {
    throw new Error("invalid FX-ITEM-04-002 root or case inventory");
  }
  for (const row of fixture.cases) {
    if (
      JSON.stringify(exactKeys(row)) !== JSON.stringify(["id", "action", "input", "expected"]) ||
      !CASE_IDS.includes(row.id as (typeof CASE_IDS)[number]) ||
      !["create", "transition", "retry-as-new", "project"].includes(row.action)
    ) {
      throw new Error("invalid FX-ITEM-04-002 case shape");
    }
  }
}

assertFixtureShape(FIXTURE);

function summarizeRecord(record: Readonly<OperationRecordV1>): unknown {
  return {
    ref: record.ref,
    kind: record.kind,
    sessionRef: record.sessionRef,
    state: record.state,
    inputFingerprint: record.inputFingerprint,
    ...(record.retryOf ? { retryOf: record.retryOf } : {}),
    attemptRefs: record.attempts.map((attempt) => ({
      kind: "attempt",
      id: attempt.id,
      revision: attempt.revision,
    })),
    attemptStates: record.attempts.map((attempt) => attempt.state),
    ...(record.terminal ? { terminal: record.terminal } : {}),
    ...(record.reconciliationEvidenceDigest
      ? { reconciliationEvidenceDigest: record.reconciliationEvidenceDigest }
      : {}),
    createdAtMs: record.createdAtMs,
    updatedAtMs: record.updatedAtMs,
  };
}

function summarizeRecordResult(
  result: OperationDomainResult<OperationRecordV1>,
): unknown {
  if (result.status === "error") {
    return result;
  }
  return { status: result.status, value: summarizeRecord(result.value) };
}

function summarizeTransitionResult(
  result: OperationDomainResult<OperationMutationProposalV1>,
): unknown {
  if (result.status === "error") {
    return result;
  }
  return {
    status: result.status,
    write: result.status === "ok",
    beforeRef: result.value.beforeRef,
    after: summarizeRecord(result.value.after),
    ...(result.value.changedAttemptRef
      ? { changedAttemptRef: result.value.changedAttemptRef }
      : {}),
  };
}

function runFixtureCase(row: FixtureCase): unknown {
  if (row.action === "create") {
    return summarizeRecordResult(createOperation(row.input));
  }
  if (row.action === "retry-as-new") {
    return summarizeRecordResult(retryOperationAsNew(row.input));
  }
  if (row.action === "transition") {
    return summarizeTransitionResult(transitionOperation(row.input));
  }
  if (typeof row.input !== "object" || row.input === null) {
    return { operation: projectOperationSnapshot(row.input), attempt: projectAttemptSnapshot(row.input) };
  }
  const projectInput = row.input as Readonly<{ record: unknown; attemptRef: unknown }>;
  return {
    operation: projectOperationSnapshot(projectInput.record),
    attempt: projectAttemptSnapshot({
      record: projectInput.record,
      attemptRef: projectInput.attemptRef,
    }),
  };
}

function expectRecursivelyFrozen(input: unknown, seen = new Set<object>()): void {
  if (typeof input !== "object" || input === null || seen.has(input)) {
    return;
  }
  seen.add(input);
  expect(Object.isFrozen(input)).toBe(true);
  for (const ownKey of Reflect.ownKeys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, ownKey);
    expect(descriptor).toBeDefined();
    expect("value" in (descriptor ?? {})).toBe(true);
    if (descriptor && "value" in descriptor) {
      expectRecursivelyFrozen(descriptor.value, seen);
    }
  }
}

const DIGEST_A = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const DIGEST_B = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

describe("CTR-ITEM-04-002 Operation / Attempt pure aggregate", () => {
  for (const [index, row] of FIXTURE.cases.entries()) {
    it(`[CASE-${String(index + 1).padStart(2, "0")}] ${row.id}`, () => {
      expect(runFixtureCase(row)).toEqual(row.expected);
    });
  }

  it("[CASE-31] rejects an outer getter without reading it", () => {
    let reads = 0;
    const input: Record<string, unknown> = {
      kind: "model_call",
      sessionRef: { kind: "session", id: "session-1", revision: 1 },
      inputFingerprint: DIGEST_A,
      createdAtMs: 1,
    };
    Object.defineProperty(input, "operationId", {
      enumerable: true,
      get() {
        reads += 1;
        throw new Error("raw-operation-secret");
      },
    });
    expect(createOperation(input)).toEqual({ status: "error", code: "OPERATION_INVALID" });
    expect(reads).toBe(0);
  });

  it("[CASE-32] settles throwing Proxy traps as closed errors", () => {
    const throwing = new Proxy({}, {
      ownKeys() {
        throw new Error("raw-proxy-secret");
      },
    });
    expect(() => createOperation(throwing)).not.toThrow();
    expect(() => retryOperationAsNew(throwing)).not.toThrow();
    expect(() => transitionOperation(throwing)).not.toThrow();
    expect(() => projectOperationSnapshot(throwing)).not.toThrow();
    expect(() => projectAttemptSnapshot(throwing)).not.toThrow();
    expect(validateAttemptRef(throwing)).toEqual({ status: "invalid" });
    expect(JSON.stringify(transitionOperation(throwing))).not.toContain("raw-proxy-secret");
  });

  it("[CASE-33] settles revoked Proxy inputs without throwing", () => {
    const revocable = Proxy.revocable({}, {});
    revocable.revoke();
    expect(() => validateAttemptRef(revocable.proxy)).not.toThrow();
    expect(validateAttemptRef(revocable.proxy)).toEqual({ status: "invalid" });
    expect(createOperation(revocable.proxy)).toEqual({ status: "error", code: "OPERATION_INVALID" });
    expect(retryOperationAsNew(revocable.proxy)).toEqual({ status: "error", code: "OPERATION_INVALID" });
    expect(transitionOperation(revocable.proxy)).toEqual({ status: "error", code: "OPERATION_INVALID" });
    expect(projectOperationSnapshot(revocable.proxy)).toEqual({ status: "error", code: "OPERATION_INVALID" });
    expect(projectAttemptSnapshot(revocable.proxy)).toEqual({ status: "error", code: "OPERATION_INVALID" });
  });

  it("[CASE-34] rejects nested accessors without invoking them", () => {
    let reads = 0;
    const sessionRef: Record<string, unknown> = { kind: "session", revision: 1 };
    Object.defineProperty(sessionRef, "id", {
      enumerable: true,
      get() {
        reads += 1;
        return "session-secret";
      },
    });
    const result = createOperation({
      operationId: "op-accessor",
      kind: "model_call",
      sessionRef,
      inputFingerprint: DIGEST_A,
      createdAtMs: 1,
    });
    expect(result).toEqual({ status: "error", code: "OPERATION_INVALID" });
    expect(reads).toBe(0);
  });

  it("[CASE-35] detaches create output from later caller mutation", () => {
    const sessionRef = { kind: "session", id: "session-before", revision: 1 };
    const input = {
      operationId: "op-detached",
      kind: "model_call",
      sessionRef,
      inputFingerprint: DIGEST_A,
      createdAtMs: 1,
    };
    const result = createOperation(input);
    expect(result.status).toBe("ok");
    sessionRef.id = "session-after";
    input.operationId = "op-after";
    if (result.status !== "ok") {
      throw new Error("expected create success");
    }
    expect(result.value.ref.id).toBe("op-detached");
    expect(result.value.sessionRef.id).toBe("session-before");
    expect(result.value.sessionRef).not.toBe(sessionRef);
  });

  it("[CASE-36] returns recursively frozen transition values with no caller aliases", () => {
    const usageReceiptRefs = [{ kind: "usage-receipt", id: "usage-1", revision: 1 }];
    const resultResourceRefs = [{ kind: "result-resource", id: "result-1", revision: 1 }];
    const record = {
      schemaVersion: 1,
      ref: { kind: "operation", id: "op-freeze", revision: 3 },
      kind: "model_call",
      sessionRef: { kind: "session", id: "session-1", revision: 1 },
      state: "running",
      inputFingerprint: DIGEST_A,
      attempts: [{
        schemaVersion: 1,
        id: "attempt-1",
        revision: 2,
        ordinal: 1,
        state: "dispatched",
        dispatchFingerprint: DIGEST_B,
        usageReceiptRefs: [],
        resultResourceRefs: [],
      }],
      createdAtMs: 1,
      updatedAtMs: 3,
    };
    const result = transitionOperation({
      record,
      command: {
        kind: "settle-attempt",
        operationRef: { kind: "operation", id: "op-freeze", revision: 3 },
        attemptRef: { kind: "attempt", id: "attempt-1", revision: 2 },
        outcome: {
          kind: "completed",
          terminalResultRef: { kind: "result-resource", id: "result-1", revision: 1 },
        },
        usageReceiptRefs,
        resultResourceRefs,
        terminalFingerprint: "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
        nowMs: 4,
      },
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") {
      throw new Error("expected transition success");
    }
    expectRecursivelyFrozen(result);
    const attempt = result.value.after.attempts[0];
    expect(attempt).toBeDefined();
    expect(attempt).not.toBe(record.attempts[0]);
    expect(attempt?.usageReceiptRefs).not.toBe(usageReceiptRefs);
    expect(attempt?.resultResourceRefs).not.toBe(resultResourceRefs);
    usageReceiptRefs[0]!.id = "mutated-usage";
    resultResourceRefs[0]!.id = "mutated-result";
    expect(attempt?.usageReceiptRefs[0]?.id).toBe("usage-1");
    expect(attempt?.resultResourceRefs[0]?.id).toBe("result-1");
  });
});
