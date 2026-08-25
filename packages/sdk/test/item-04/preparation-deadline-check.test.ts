import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type {
  AtomicStorePort,
  CanonicalStoreData,
  LeaseStorePort,
  StoreCommit,
  StoreCommitReceipt,
  StoreGet,
  StoreList,
  StoredEnvelope,
} from "../../src/host/contract.js";
import { deriveOwnerNamespaceDigest, type RuntimeIdentity } from "../../src/kernel/identity.js";
import {
  createOperationApplicationService,
  type BeginProductFunctionPreparationInput,
  type CheckProductFunctionPreparationDeadlineInput,
  type FailProductFunctionPreparationInput,
  type FinalizeProductFunctionPreparationInput,
  type RecordProductFunctionPreparationStageInput,
} from "../../src/session/core/application/operation-service.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

type FixtureCase = Readonly<{
  id: string;
  operation:
    | "preparation-deadline-check"
    | "preparation-deadline-check-follow"
    | "preparation-deadline-total"
    | "preparation-deadline-clock";
  input: Record<string, unknown>;
  expected: Readonly<{ result: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-042";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;
type FollowFixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-057";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-deadline-check.v1.json", import.meta.url), "utf8"),
) as Fixture;
const FOLLOW = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-deadline-check-follow.v1.json", import.meta.url), "utf8"),
) as FollowFixture;
type TotalFixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-061";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;
const TOTAL = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-deadline-total.v1.json", import.meta.url), "utf8"),
) as TotalFixture;
type ClockFixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-062";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;
const CLOCK = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/preparation-deadline-clock.v1.json", import.meta.url), "utf8"),
) as ClockFixture;
const SERVICE_SOURCE = readFileSync(
  new URL("../../src/session/core/application/operation-service.ts", import.meta.url),
  "utf8",
);
const SOURCE = SERVICE_SOURCE.slice(SERVICE_SOURCE.indexOf("export interface PrepareOperationInput"));
const REQUIRED_IDS = Object.freeze(["extra-key"]);
const LEGAL_BEGIN = Object.freeze({
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 }),
  operationId: "pfop:b686d8f10401a21972b99e81339af564a8b8597c41e60129d6ad8218f989cdab",
  attemptId: "pfat:08c6084574947972835c6033d0fa4f6fa06a421393e370a16ebe17a4c66f3fcd",
  commandFingerprint: "sha256:ff28b79f00fd5627df0a8e2617e6200a8535ccaaba5cdd4d134806d2a4441628",
  inputValueFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  operationTotalMs: 30000,
  idempotencyKey: "pfp:operation:5f67b07d1fcaddd05b84395312de05ae0420c40b5a48e6be8e2e98cda2c89070",
}) satisfies BeginProductFunctionPreparationInput;
const OPERATION = Object.freeze({
  kind: "operation" as const,
  id: LEGAL_BEGIN.operationId,
  revision: 2,
});
const ATTEMPT = Object.freeze({
  kind: "attempt" as const,
  id: LEGAL_BEGIN.attemptId,
  revision: 1,
});
const STAGE = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 2 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: LEGAL_BEGIN.attemptId, revision: 1 }),
  currentStage: "operation_prepared" as const,
  nextStage: "function_frozen" as const,
  fact: Object.freeze({
    kind: "function_bundle" as const,
    ref: Object.freeze({ kind: "frozen-resource-bundle" as const, id: "frb-1", revision: 1 }),
    receiptDigest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
  }),
  stageIdempotencyKey: "pfp:stage-function:004-t",
}) satisfies RecordProductFunctionPreparationStageInput;
const CONTRACTS = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 3 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: LEGAL_BEGIN.attemptId, revision: 2 }),
  currentStage: "function_frozen" as const,
  nextStage: "contracts_frozen" as const,
  fact: Object.freeze({
    kind: "contract_bundle" as const,
    ref: Object.freeze({ kind: "frozen-resource-bundle" as const, id: "frb-2", revision: 1 }),
    receiptDigest: "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
  }),
  stageIdempotencyKey: "pfp:stage-contracts:004-t",
}) satisfies RecordProductFunctionPreparationStageInput;
const INPUT = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 4 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: LEGAL_BEGIN.attemptId, revision: 3 }),
  currentStage: "contracts_frozen" as const,
  nextStage: "input_persisted" as const,
  fact: Object.freeze({
    kind: "input_resource" as const,
    ref: Object.freeze({ kind: "result-resource" as const, id: "pfin-1", revision: 1 }),
    receiptDigest: "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
  }),
  stageIdempotencyKey: "pfp:stage-input:004-t",
}) satisfies RecordProductFunctionPreparationStageInput;
const MODEL = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 5 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: LEGAL_BEGIN.attemptId, revision: 4 }),
  currentStage: "input_persisted" as const,
  nextStage: "model_resolved" as const,
  fact: Object.freeze({
    kind: "model_resolution" as const,
    ref: Object.freeze({ kind: "model-resolution-receipt" as const, id: "mrr-1", revision: 1 }),
    receiptDigest: "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
  }),
  stageIdempotencyKey: "pfp:stage-model:004-t",
}) satisfies RecordProductFunctionPreparationStageInput;
const FINALIZE = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 6 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: LEGAL_BEGIN.attemptId, revision: 5 }),
  expectedStage: "model_resolved" as const,
  stageIdempotencyKey: "pfp:finalize:004-t",
}) satisfies FinalizeProductFunctionPreparationInput;
const LEGAL_FAIL = Object.freeze({
  operationRef: Object.freeze({ kind: "operation" as const, id: LEGAL_BEGIN.operationId, revision: 2 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: LEGAL_BEGIN.attemptId, revision: 1 }),
  terminalFingerprint: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc" as const,
  errorCode: "FUNCTION_NOT_EXECUTABLE",
  idempotencyKey: "pfp:fail:004-t",
}) satisfies FailProductFunctionPreparationInput;

function digest(label: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(label).digest("hex")}`;
}

function makeHarness() {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-004-g",
    runtimeInstanceId: "runtime-004-g",
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner-004-g",
    }),
  });
  let leaseTime = 1000;
  let operationTime = 2000;
  let clockCalls = 0;
  let commitCalls = 0;
  const leaseKernel = createLeaseStoreKernel({
    clock: Object.freeze({
      now: () => {
        leaseTime += 1;
        return Object.freeze({
          wallTimeMs: leaseTime,
          monotonicMs: leaseTime,
          clockFingerprint: "clock-lease-004-g",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-004-g"),
    assertCurrentFence: leaseKernel.assertCurrentFence,
  });
  const atomicStore: AtomicStorePort = Object.freeze({
    get: async <T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> => {
      return atomicKernel.get(input);
    },
    list: async <T extends CanonicalStoreData>(input: StoreList<T>) => atomicKernel.list(input),
    commit: async <T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> => {
      commitCalls += 1;
      return atomicKernel.commit(input);
    },
  });
  const leaseStore: LeaseStorePort = Object.freeze({
    acquire: async (input: Parameters<LeaseStorePort["acquire"]>[0]) => leaseKernel.acquire(input),
    renew: async (input: Parameters<LeaseStorePort["renew"]>[0]) => leaseKernel.renew(input),
    release: async (input: Parameters<LeaseStorePort["release"]>[0]) => leaseKernel.release(input),
  });
  const repository = createOperationRepository({ runtimeIdentity, atomicStore, leaseStore });
  const effects = Object.freeze({
    sampleClock: () => {
      clockCalls += 1;
      operationTime += 1;
      return Object.freeze({
        wallTimeMs: operationTime,
        monotonicMs: operationTime,
        clockFingerprint: "clock-operation-004-g",
      });
    },
  });
  const service = createOperationApplicationService({
    runtimeIdentity,
    repository,
    effects,
  });
  return Object.freeze({
    service,
    repository,
    counts: () => Object.freeze({ clockCalls, commitCalls }),
    resetCounts: () => {
      clockCalls = 0;
      commitCalls = 0;
    },
    advanceOperationTime: (next: number) => {
      operationTime = next;
    },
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

async function begin(harness: ReturnType<typeof makeHarness>) {
  return harness.service.beginProductFunctionPreparation(LEGAL_BEGIN);
}

describe("WO-ITEM-04-004-G checkProductFunctionPreparationDeadline", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-042");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is OPERATION_INVALID with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.checkProductFunctionPreparationDeadline(
        FIXTURE.cases[0]?.input as unknown as CheckProductFunctionPreparationDeadlineInput,
      ),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("returns active after 004-F begin when now is before expires", async () => {
    const harness = makeHarness();
    await begin(harness);
    harness.resetCounts();
    const result = await harness.service.checkProductFunctionPreparationDeadline({
      operationRef: OPERATION,
      attemptRef: ATTEMPT,
      operationTotalMs: LEGAL_BEGIN.operationTotalMs,
    });
    expect(result).toEqual({ outcome: "active" });
    expect(Object.isFrozen(result)).toBe(true);
    expect(harness.counts().clockCalls).toBe(1);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("returns expired after the same begin when now reaches expires", async () => {
    const harness = makeHarness();
    await begin(harness);
    const stored = await harness.repository.get(LEGAL_BEGIN.operationId);
    const started = stored?.record.lastAcceptedClock.monotonicMs ?? 0;
    harness.advanceOperationTime(started + LEGAL_BEGIN.operationTotalMs - 1);
    harness.resetCounts();
    const result = await harness.service.checkProductFunctionPreparationDeadline({
      operationRef: OPERATION,
      attemptRef: ATTEMPT,
      operationTotalMs: LEGAL_BEGIN.operationTotalMs,
    });
    expect(result).toEqual({ outcome: "expired" });
    expect(harness.counts().clockCalls).toBe(1);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("absent operation is OPERATION_NOT_FOUND with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.checkProductFunctionPreparationDeadline({
        operationRef: OPERATION,
        attemptRef: ATTEMPT,
        operationTotalMs: LEGAL_BEGIN.operationTotalMs,
      }),
    );
    expect(error).toMatchObject({ code: "OPERATION_NOT_FOUND" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("source uses 004-E after get and does not import function domain", () => {
    expect(SOURCE).toContain("checkProductFunctionPreparationDeadline");
    expect(SOURCE).toContain("classifyProductFunctionPreparationDeadlineV1");
    expect(SOURCE).toContain("canonicalSafeIntegerDecimalBytes");
    expect(SOURCE).not.toContain("function/domain");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("adapters/");
  });
});

describe("WO-ITEM-04-004-T checkDeadline follow-on stage prefix", () => {
  it("follow fixture root and closed case order", () => {
    expect(Object.keys(FOLLOW)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FOLLOW.schemaVersion).toBe(1);
    expect(FOLLOW.fixtureId).toBe("FX-ITEM-04-057");
    expect(FOLLOW.contractVersion).toBe(1);
    expect(FOLLOW.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("follow extra-key is OPERATION_INVALID with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.checkProductFunctionPreparationDeadline(
        FOLLOW.cases[0]?.input as unknown as CheckProductFunctionPreparationDeadlineInput,
      ),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("returns active after one recordStage and keeps begin Clock as started", async () => {
    const harness = makeHarness();
    await begin(harness);
    const storedBefore = await harness.repository.get(LEGAL_BEGIN.operationId);
    const beginStarted = storedBefore?.record.commandFacts[0]?.acceptedClock.monotonicMs ?? 0;
    const staged = await harness.service.recordProductFunctionPreparationStage(STAGE);
    const storedAfter = await harness.repository.get(LEGAL_BEGIN.operationId);
    const lastAccepted = storedAfter?.record.lastAcceptedClock.monotonicMs ?? 0;
    expect(lastAccepted).toBeGreaterThan(beginStarted);
    harness.resetCounts();
    const active = await harness.service.checkProductFunctionPreparationDeadline({
      operationRef: staged.committedOperationRef,
      attemptRef: staged.changedAttemptRef,
      operationTotalMs: LEGAL_BEGIN.operationTotalMs,
    });
    expect(active).toEqual({ outcome: "active" });
    expect(harness.counts().clockCalls).toBe(1);
    expect(harness.counts().commitCalls).toBe(0);
    harness.advanceOperationTime(beginStarted + LEGAL_BEGIN.operationTotalMs - 1);
    harness.resetCounts();
    const expired = await harness.service.checkProductFunctionPreparationDeadline({
      operationRef: staged.committedOperationRef,
      attemptRef: staged.changedAttemptRef,
      operationTotalMs: LEGAL_BEGIN.operationTotalMs,
    });
    expect(expired).toEqual({ outcome: "expired" });
    expect(harness.counts().clockCalls).toBe(1);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("returns active after four recordStage facts", async () => {
    const harness = makeHarness();
    await begin(harness);
    await harness.service.recordProductFunctionPreparationStage(STAGE);
    await harness.service.recordProductFunctionPreparationStage(CONTRACTS);
    await harness.service.recordProductFunctionPreparationStage(INPUT);
    const last = await harness.service.recordProductFunctionPreparationStage(MODEL);
    harness.resetCounts();
    const result = await harness.service.checkProductFunctionPreparationDeadline({
      operationRef: last.committedOperationRef,
      attemptRef: last.changedAttemptRef,
      operationTotalMs: LEGAL_BEGIN.operationTotalMs,
    });
    expect(result).toEqual({ outcome: "active" });
    expect(last.committedOperationRef.revision).toBe(6);
    expect(last.changedAttemptRef.revision).toBe(5);
    expect(harness.counts().clockCalls).toBe(1);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("finalize is RECONCILIATION_REQUIRED with zero Clock and commit", async () => {
    const harness = makeHarness();
    await begin(harness);
    await harness.service.recordProductFunctionPreparationStage(STAGE);
    await harness.service.recordProductFunctionPreparationStage(CONTRACTS);
    await harness.service.recordProductFunctionPreparationStage(INPUT);
    await harness.service.recordProductFunctionPreparationStage(MODEL);
    const finalized = await harness.service.finalizeProductFunctionPreparation(FINALIZE);
    harness.resetCounts();
    const error = await captureError(() =>
      harness.service.checkProductFunctionPreparationDeadline({
        operationRef: finalized.committedOperationRef,
        attemptRef: finalized.changedAttemptRef,
        operationTotalMs: LEGAL_BEGIN.operationTotalMs,
      }),
    );
    expect(error).toMatchObject({ code: "RECONCILIATION_REQUIRED" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("fail-preparation is RECONCILIATION_REQUIRED with zero Clock and commit", async () => {
    const harness = makeHarness();
    await begin(harness);
    const failed = await harness.service.failProductFunctionPreparation(LEGAL_FAIL);
    harness.resetCounts();
    const error = await captureError(() =>
      harness.service.checkProductFunctionPreparationDeadline({
        operationRef: failed.committedOperationRef,
        attemptRef: failed.changedAttemptRef,
        operationTotalMs: LEGAL_BEGIN.operationTotalMs,
      }),
    );
    expect(error).toMatchObject({ code: "RECONCILIATION_REQUIRED" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("source starts from begin fact Clock and does not persist total", () => {
    expect(SOURCE).toContain("beginFact.acceptedClock.monotonicMs");
    expect(SOURCE).toContain("stageFacts > 4");
    expect(SOURCE).not.toContain("startedAtMonotonicMs = current.record.lastAcceptedClock.monotonicMs");
    expect(SOURCE).not.toContain("function/domain");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("adapters/");
  });
});

describe("WO-ITEM-04-004-X checkDeadline stored total", () => {
  it("total fixture root and closed case order", () => {
    expect(Object.keys(TOTAL)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(TOTAL.schemaVersion).toBe(1);
    expect(TOTAL.fixtureId).toBe("FX-ITEM-04-061");
    expect(TOTAL.contractVersion).toBe(1);
    expect(TOTAL.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("total extra-key is OPERATION_INVALID with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.checkProductFunctionPreparationDeadline(
        TOTAL.cases[0]?.input as unknown as CheckProductFunctionPreparationDeadlineInput,
      ),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("returns active when caller total matches the stored begin payload", async () => {
    const harness = makeHarness();
    await begin(harness);
    harness.resetCounts();
    const result = await harness.service.checkProductFunctionPreparationDeadline({
      operationRef: OPERATION,
      attemptRef: ATTEMPT,
      operationTotalMs: LEGAL_BEGIN.operationTotalMs,
    });
    expect(result).toEqual({ outcome: "active" });
    expect(harness.counts().clockCalls).toBe(1);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("mismatched caller total is RECONCILIATION_REQUIRED with zero Clock", async () => {
    const harness = makeHarness();
    await begin(harness);
    harness.resetCounts();
    const error = await captureError(() =>
      harness.service.checkProductFunctionPreparationDeadline({
        operationRef: OPERATION,
        attemptRef: ATTEMPT,
        operationTotalMs: 29999,
      }),
    );
    expect(error).toMatchObject({ code: "RECONCILIATION_REQUIRED" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("source reconciles stored total before Clock sample", () => {
    expect(SOURCE).toContain("beginPayload.operationTotalMs !== totalMs");
    expect(SOURCE).toContain("startedAtMonotonicMs + beginPayload.operationTotalMs");
    expect(SOURCE).not.toContain("function/domain");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("10_000");
    expect(SOURCE).not.toContain("1_000");
  });
});

describe("WO-ITEM-04-004-Y read durable deadline clock", () => {
  it("clock fixture root and closed case order", () => {
    expect(Object.keys(CLOCK)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(CLOCK.schemaVersion).toBe(1);
    expect(CLOCK.fixtureId).toBe("FX-ITEM-04-062");
    expect(CLOCK.contractVersion).toBe(1);
    expect(CLOCK.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("clock extra-key is OPERATION_INVALID with zero Clock and commit", async () => {
    const harness = makeHarness();
    const error = await captureError(() =>
      harness.service.readProductFunctionPreparationDeadlineClock(
        CLOCK.cases[0]?.input as unknown as CheckProductFunctionPreparationDeadlineInput,
      ),
    );
    expect(error).toMatchObject({ code: "OPERATION_INVALID" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("reads begin Clock plus stored total without sampling Clock", async () => {
    const harness = makeHarness();
    await begin(harness);
    const stored = await harness.repository.get(LEGAL_BEGIN.operationId);
    const beginClock = stored?.record.commandFacts[0]?.acceptedClock;
    harness.resetCounts();
    const result = await harness.service.readProductFunctionPreparationDeadlineClock({
      operationRef: OPERATION,
      attemptRef: ATTEMPT,
      operationTotalMs: LEGAL_BEGIN.operationTotalMs,
    });
    expect(beginClock).toBeDefined();
    expect(result).toEqual({
      startedAtMonotonicMs: beginClock?.monotonicMs,
      expiresAtMonotonicMs: (beginClock?.monotonicMs ?? 0) + LEGAL_BEGIN.operationTotalMs,
      clockFingerprint: beginClock?.clockFingerprint,
    });
    expect(Object.isFrozen(result)).toBe(true);
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("mismatched caller total is RECONCILIATION_REQUIRED with zero Clock", async () => {
    const harness = makeHarness();
    await begin(harness);
    harness.resetCounts();
    const error = await captureError(() =>
      harness.service.readProductFunctionPreparationDeadlineClock({
        operationRef: OPERATION,
        attemptRef: ATTEMPT,
        operationTotalMs: 29999,
      }),
    );
    expect(error).toMatchObject({ code: "RECONCILIATION_REQUIRED" });
    expect(harness.counts().clockCalls).toBe(0);
    expect(harness.counts().commitCalls).toBe(0);
  });

  it("source does not assemble DeadlineV1 or call 007-D", () => {
    expect(SOURCE).toContain("readProductFunctionPreparationDeadlineClock");
    expect(SOURCE).toContain("resolvePreparationDeadlineClock");
    expect(SOURCE).not.toContain("digestProductFunctionPrepareDeadlineV1");
    expect(SOURCE).not.toContain("deadlineDigest");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("AbortSignal");
    expect(SOURCE).not.toContain("function/domain");
    expect(SOURCE).not.toContain("Date.now");
  });
});
