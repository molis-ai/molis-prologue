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
import { deriveOwnerNamespaceDigest, type ExactRef, type RuntimeIdentity } from "../../src/kernel/identity.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import {
  createOperationApplicationService,
  type OperationApplicationService,
  type OperationMutationReceipt,
  type OperationTerminalProjection,
  type SettleAttemptOutcome,
} from "../../src/session/core/application/operation-service.js";
import type {
  OperationRepository,
  OperationStoredEnvelope,
} from "../../src/session/core/ports/operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session-terminal-replay", revision: 1 });
const RESULT_A = Object.freeze({ kind: "result-resource" as const, id: "result-a", revision: 1 });
const RESULT_B = Object.freeze({ kind: "result-resource" as const, id: "result-b", revision: 2 });
const RESULT_FOREIGN = Object.freeze({ kind: "result-resource" as const, id: "result-foreign", revision: 1 });
const USAGE_A = Object.freeze({ kind: "usage-receipt" as const, id: "usage-a", revision: 1 });
const USAGE_B = Object.freeze({ kind: "usage-receipt" as const, id: "usage-b", revision: 1 });

function digest(label: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(label).digest("hex")}`;
}

const SHARED_USAGE_DIGEST = digest("shared-usage-digest");
const SERVICE_SOURCE = readFileSync(
  new URL("../../src/session/core/application/operation-service.ts", import.meta.url),
  "utf8",
);

const FIXTURE = Object.freeze({
  schemaVersion: 1 as const,
  fixtureId: "FX-ITEM-04-126" as const,
  cases: Object.freeze([
    Object.freeze({
      id: "settle-completed-result",
      producer: "settle" as const,
      outcome: Object.freeze({ kind: "completed" as const, terminalResultRef: RESULT_A }),
      usageReceiptRefs: Object.freeze([USAGE_A, USAGE_B]),
      usageReceiptDigests: Object.freeze([SHARED_USAGE_DIGEST, SHARED_USAGE_DIGEST]),
      resultResourceRefs: Object.freeze([RESULT_B, RESULT_A]),
      expected: Object.freeze({
        state: "completed",
        operationRef: Object.freeze({ kind: "operation", id: "operation-settle-completed-result", revision: 4 }),
        attemptRef: Object.freeze({ kind: "attempt", id: "attempt-settle-completed-result", revision: 3 }),
        terminalFingerprint: digest("settle-completed-result:terminal"),
        terminalResultRef: RESULT_A,
        usageReceiptRefs: Object.freeze([USAGE_A, USAGE_B]),
        usageReceiptDigests: Object.freeze([SHARED_USAGE_DIGEST, SHARED_USAGE_DIGEST]),
        resultResourceRefs: Object.freeze([RESULT_B, RESULT_A]),
      } satisfies OperationTerminalProjection),
    }),
    Object.freeze({
      id: "settle-completed-no-result",
      producer: "settle" as const,
      outcome: Object.freeze({ kind: "completed" as const }),
      usageReceiptRefs: Object.freeze([]),
      usageReceiptDigests: Object.freeze([]),
      resultResourceRefs: Object.freeze([]),
      expected: Object.freeze({
        state: "completed",
        operationRef: Object.freeze({ kind: "operation", id: "operation-settle-completed-no-result", revision: 4 }),
        attemptRef: Object.freeze({ kind: "attempt", id: "attempt-settle-completed-no-result", revision: 3 }),
        terminalFingerprint: digest("settle-completed-no-result:terminal"),
        usageReceiptRefs: Object.freeze([]),
        usageReceiptDigests: Object.freeze([]),
        resultResourceRefs: Object.freeze([]),
      } satisfies OperationTerminalProjection),
    }),
    Object.freeze({
      id: "settle-failed",
      producer: "settle" as const,
      outcome: Object.freeze({ kind: "failed" as const, errorCode: "SETTLE_PROVIDER_ERROR", causeRef: "cause-provider", retryEligible: true, final: true }),
      usageReceiptRefs: Object.freeze([USAGE_A]),
      usageReceiptDigests: Object.freeze([digest("settle-failed-usage")]),
      resultResourceRefs: Object.freeze([RESULT_A]),
      expected: Object.freeze({
        state: "failed",
        operationRef: Object.freeze({ kind: "operation", id: "operation-settle-failed", revision: 4 }),
        attemptRef: Object.freeze({ kind: "attempt", id: "attempt-settle-failed", revision: 3 }),
        terminalFingerprint: digest("settle-failed:terminal"),
        errorCode: "SETTLE_PROVIDER_ERROR",
        causeRef: "cause-provider",
        usageReceiptRefs: Object.freeze([USAGE_A]),
        usageReceiptDigests: Object.freeze([digest("settle-failed-usage")]),
        resultResourceRefs: Object.freeze([RESULT_A]),
      } satisfies OperationTerminalProjection),
    }),
    Object.freeze({
      id: "settle-cancelled",
      producer: "settle" as const,
      outcome: Object.freeze({ kind: "cancelled" as const, reasonCode: "SETTLE_CANCELLED" }),
      usageReceiptRefs: Object.freeze([USAGE_B]),
      usageReceiptDigests: Object.freeze([digest("settle-cancelled-usage")]),
      resultResourceRefs: Object.freeze([RESULT_B]),
      expected: Object.freeze({
        state: "cancelled",
        operationRef: Object.freeze({ kind: "operation", id: "operation-settle-cancelled", revision: 4 }),
        attemptRef: Object.freeze({ kind: "attempt", id: "attempt-settle-cancelled", revision: 3 }),
        terminalFingerprint: digest("settle-cancelled:terminal"),
        reasonCode: "SETTLE_CANCELLED",
        usageReceiptRefs: Object.freeze([USAGE_B]),
        usageReceiptDigests: Object.freeze([digest("settle-cancelled-usage")]),
        resultResourceRefs: Object.freeze([RESULT_B]),
      } satisfies OperationTerminalProjection),
    }),
    Object.freeze({
      id: "fail-validation",
      producer: "fail-validation" as const,
      errorCode: "MODEL_INPUT_INVALID",
      expected: Object.freeze({
        state: "failed",
        operationRef: Object.freeze({ kind: "operation", id: "operation-fail-validation", revision: 2 }),
        terminalFingerprint: digest("fail-validation:terminal"),
        errorCode: "MODEL_INPUT_INVALID",
        usageReceiptRefs: Object.freeze([] as const),
        usageReceiptDigests: Object.freeze([] as const),
        resultResourceRefs: Object.freeze([] as const),
      } satisfies OperationTerminalProjection),
    }),
    Object.freeze({
      id: "fail-preparation",
      producer: "fail-preparation" as const,
      errorCode: "MODEL_RESOLUTION_FAILED",
      expected: Object.freeze({
        state: "failed",
        operationRef: Object.freeze({ kind: "operation", id: "operation-fail-preparation", revision: 3 }),
        attemptRef: Object.freeze({ kind: "attempt", id: "attempt-fail-preparation", revision: 2 }),
        terminalFingerprint: digest("fail-preparation:terminal"),
        errorCode: "MODEL_RESOLUTION_FAILED",
        usageReceiptRefs: Object.freeze([]),
        usageReceiptDigests: Object.freeze([]),
        resultResourceRefs: Object.freeze([]),
      } satisfies OperationTerminalProjection),
    }),
    Object.freeze({
      id: "cancel-attempt",
      producer: "cancel-attempt" as const,
      reasonCode: "USER_CANCELLED",
      expected: Object.freeze({
        state: "cancelled",
        operationRef: Object.freeze({ kind: "operation", id: "operation-cancel-attempt", revision: 3 }),
        attemptRef: Object.freeze({ kind: "attempt", id: "attempt-cancel-attempt", revision: 2 }),
        terminalFingerprint: digest("cancel-attempt:terminal"),
        reasonCode: "USER_CANCELLED",
        usageReceiptRefs: Object.freeze([]),
        usageReceiptDigests: Object.freeze([]),
        resultResourceRefs: Object.freeze([]),
      } satisfies OperationTerminalProjection),
    }),
    Object.freeze({
      id: "cancel-zero",
      producer: "cancel-zero" as const,
      expected: Object.freeze({
        state: "cancelled",
        operationRef: Object.freeze({ kind: "operation", id: "operation-cancel-zero", revision: 2 }),
        terminalFingerprint: digest("cancel-zero:terminal"),
        usageReceiptRefs: Object.freeze([] as const),
        usageReceiptDigests: Object.freeze([] as const),
        resultResourceRefs: Object.freeze([] as const),
      } satisfies OperationTerminalProjection),
    }),
    Object.freeze({
      id: "reconcile-completed",
      producer: "reconcile" as const,
      outcome: Object.freeze({ kind: "completed" as const, terminalResultRef: RESULT_A }),
      expected: Object.freeze({
        state: "completed",
        operationRef: Object.freeze({ kind: "operation", id: "operation-reconcile-completed", revision: 5 }),
        attemptRef: Object.freeze({ kind: "attempt", id: "attempt-reconcile-completed", revision: 4 }),
        terminalFingerprint: digest("reconcile-completed:terminal"),
        terminalResultRef: RESULT_A,
        usageReceiptRefs: Object.freeze([]),
        usageReceiptDigests: Object.freeze([]),
        resultResourceRefs: Object.freeze([RESULT_A]),
      } satisfies OperationTerminalProjection),
    }),
    Object.freeze({
      id: "reconcile-failed",
      producer: "reconcile" as const,
      outcome: Object.freeze({ kind: "failed" as const, errorCode: "RECONCILED_PROVIDER_ERROR", causeRef: "cause-reconciled" }),
      expected: Object.freeze({
        state: "failed",
        operationRef: Object.freeze({ kind: "operation", id: "operation-reconcile-failed", revision: 5 }),
        attemptRef: Object.freeze({ kind: "attempt", id: "attempt-reconcile-failed", revision: 4 }),
        terminalFingerprint: digest("reconcile-failed:terminal"),
        errorCode: "RECONCILED_PROVIDER_ERROR",
        causeRef: "cause-reconciled",
        usageReceiptRefs: Object.freeze([]),
        usageReceiptDigests: Object.freeze([]),
        resultResourceRefs: Object.freeze([]),
      } satisfies OperationTerminalProjection),
    }),
    Object.freeze({
      id: "reconcile-cancelled",
      producer: "reconcile" as const,
      outcome: Object.freeze({ kind: "cancelled" as const }),
      expected: Object.freeze({
        state: "cancelled",
        operationRef: Object.freeze({ kind: "operation", id: "operation-reconcile-cancelled", revision: 5 }),
        attemptRef: Object.freeze({ kind: "attempt", id: "attempt-reconcile-cancelled", revision: 4 }),
        terminalFingerprint: digest("reconcile-cancelled:terminal"),
        usageReceiptRefs: Object.freeze([]),
        usageReceiptDigests: Object.freeze([]),
        resultResourceRefs: Object.freeze([]),
      } satisfies OperationTerminalProjection),
    }),
  ]),
});

type FixtureRow = (typeof FIXTURE.cases)[number];

type Counts = Readonly<{
  gets: number;
  lists: number;
  commits: number;
  clocks: number;
  leases: number;
  external: number;
}>;

type Harness = Readonly<{
  service: OperationApplicationService;
  repository: OperationRepository;
  runtimeIdentity: RuntimeIdentity;
  counts(): Counts;
  reset(): void;
  loseNextCommit(): void;
  reopen(suffix: string): Readonly<{ service: OperationApplicationService; repository: OperationRepository }>;
  serviceFor(repository: OperationRepository, suffix: string): OperationApplicationService;
}>;

function createHarness(): Harness {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-terminal-replay",
    runtimeInstanceId: "runtime-terminal-replay",
    namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.test", ownerSubjectId: "owner-terminal-replay" }),
  });
  let leaseTime = 1_000;
  let operationTime = 2_000;
  let gets = 0;
  let lists = 0;
  let commits = 0;
  let clocks = 0;
  let leases = 0;
  let external = 0;
  let loseCommit = false;
  const leaseKernel = createLeaseStoreKernel({
    clock: Object.freeze({ now: () => {
      leaseTime += 1;
      return Object.freeze({ wallTimeMs: leaseTime, monotonicMs: leaseTime, clockFingerprint: "clock-lease-terminal-replay" });
    } }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("terminal-replay-cursor"),
    assertCurrentFence: leaseKernel.assertCurrentFence,
  });
  const atomicStore: AtomicStorePort = Object.freeze({
    get: async <T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> => {
      gets += 1;
      return atomicKernel.get(input);
    },
    list: async <T extends CanonicalStoreData>(input: StoreList<T>) => {
      lists += 1;
      return atomicKernel.list(input);
    },
    commit: async <T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> => {
      commits += 1;
      const receipt = await atomicKernel.commit(input);
      if (loseCommit) {
        loseCommit = false;
        throw Object.freeze(Object.assign(new Error("STORAGE_UNAVAILABLE"), { code: "STORAGE_UNAVAILABLE" }));
      }
      return receipt;
    },
  });
  const leaseStore: LeaseStorePort = Object.freeze({
    acquire: async (input: Parameters<LeaseStorePort["acquire"]>[0]) => {
      leases += 1;
      return leaseKernel.acquire(input);
    },
    renew: async (input: Parameters<LeaseStorePort["renew"]>[0]) => leaseKernel.renew(input),
    release: async (input: Parameters<LeaseStorePort["release"]>[0]) => {
      leases += 1;
      return leaseKernel.release(input);
    },
  });
  const effects = Object.freeze({ sampleClock: () => {
    clocks += 1;
    operationTime += 1;
    return Object.freeze({ wallTimeMs: operationTime, monotonicMs: operationTime, clockFingerprint: "clock-operation-terminal-replay" });
  } });
  const serviceFor = (repository: OperationRepository, suffix: string): OperationApplicationService =>
    createOperationApplicationService({
      runtimeIdentity: Object.freeze({ ...runtimeIdentity, runtimeInstanceId: `runtime-terminal-replay-${suffix}` }),
      repository,
      effects,
    });
  const repository = createOperationRepository({ runtimeIdentity, atomicStore, leaseStore });
  const service = serviceFor(repository, "initial");
  return Object.freeze({
    service,
    repository,
    runtimeIdentity,
    counts: () => Object.freeze({ gets, lists, commits, clocks, leases, external }),
    reset: () => { gets = 0; lists = 0; commits = 0; clocks = 0; leases = 0; external = 0; },
    loseNextCommit: () => { loseCommit = true; },
    reopen: (suffix: string) => {
      const reopened = createOperationRepository({
        runtimeIdentity: Object.freeze({ ...runtimeIdentity, runtimeInstanceId: `runtime-terminal-replay-${suffix}` }),
        atomicStore,
        leaseStore,
      });
      return Object.freeze({ repository: reopened, service: serviceFor(reopened, suffix) });
    },
    serviceFor,
  });
}

async function prepare(
  harness: Harness,
  label: string,
  kind: "model_call" | "product_function" = "model_call",
): Promise<OperationMutationReceipt> {
  return harness.service.prepare({
    kind,
    sessionRef: SESSION_REF,
    operationId: `operation-${label}`,
    inputFingerprint: digest(`${label}:input`),
    idempotencyKey: `${label}:prepare`,
  });
}

async function prepareAttempt(
  harness: Harness,
  label: string,
  operationRef: ExactRef<"operation">,
): Promise<OperationMutationReceipt> {
  return harness.service.prepareAttempt({
    operationRef,
    attemptId: `attempt-${label}`,
    idempotencyKey: `${label}:attempt`,
  });
}

async function seedDispatched(harness: Harness, label: string): Promise<OperationMutationReceipt> {
  const operation = await prepare(harness, label);
  const attempt = await prepareAttempt(harness, label, operation.committedOperationRef);
  if (!attempt.changedAttemptRef) throw new Error("missing attempt ref");
  return harness.service.markDispatched({
    operationRef: attempt.committedOperationRef,
    attemptRef: attempt.changedAttemptRef,
    dispatchFingerprint: digest(`${label}:dispatch`),
    idempotencyKey: `${label}:dispatch`,
  });
}

async function driveProducer(harness: Harness, row: FixtureRow): Promise<OperationMutationReceipt> {
  const terminalFingerprint = digest(`${row.id}:terminal`);
  if (row.producer === "settle") {
    const dispatched = await seedDispatched(harness, row.id);
    if (!dispatched.changedAttemptRef) throw new Error("missing dispatched attempt ref");
    return harness.service.settleAttempt({
      operationRef: dispatched.committedOperationRef,
      attemptRef: dispatched.changedAttemptRef,
      outcome: row.outcome,
      usageReceiptRefs: row.usageReceiptRefs,
      usageReceiptDigests: row.usageReceiptDigests,
      resultResourceRefs: row.resultResourceRefs,
      terminalFingerprint,
      idempotencyKey: `${row.id}:terminal`,
    });
  }
  if (row.producer === "fail-validation") {
    const operation = await prepare(harness, row.id);
    return harness.service.failValidation({
      operationRef: operation.committedOperationRef,
      terminalFingerprint,
      errorCode: row.errorCode,
      idempotencyKey: `${row.id}:terminal`,
    });
  }
  if (row.producer === "fail-preparation") {
    const operation = await prepare(harness, row.id, "product_function");
    const attempt = await prepareAttempt(harness, row.id, operation.committedOperationRef);
    if (!attempt.changedAttemptRef) throw new Error("missing preparation attempt ref");
    return harness.service.failProductFunctionPreparation({
      operationRef: attempt.committedOperationRef,
      attemptRef: attempt.changedAttemptRef,
      terminalFingerprint,
      errorCode: row.errorCode,
      idempotencyKey: `${row.id}:terminal`,
    });
  }
  if (row.producer === "cancel-attempt") {
    const operation = await prepare(harness, row.id);
    const attempt = await prepareAttempt(harness, row.id, operation.committedOperationRef);
    if (!attempt.changedAttemptRef) throw new Error("missing cancel attempt ref");
    return harness.service.cancel({
      operationRef: attempt.committedOperationRef,
      attemptRef: attempt.changedAttemptRef,
      terminalFingerprint,
      reasonCode: row.reasonCode,
      idempotencyKey: `${row.id}:terminal`,
    });
  }
  if (row.producer === "cancel-zero") {
    const operation = await prepare(harness, row.id);
    return harness.service.cancel({
      operationRef: operation.committedOperationRef,
      terminalFingerprint,
      idempotencyKey: `${row.id}:terminal`,
    });
  }
  const dispatched = await seedDispatched(harness, row.id);
  if (!dispatched.changedAttemptRef) throw new Error("missing unknown attempt ref");
  const evidenceDigest = digest(`${row.id}:unknown`);
  const unknown = await harness.service.markAttemptUnknown({
    operationRef: dispatched.committedOperationRef,
    attemptRef: dispatched.changedAttemptRef,
    evidenceDigest,
    reasonCode: "TRANSPORT_LOST",
    idempotencyKey: `${row.id}:unknown`,
  });
  if (!unknown.changedAttemptRef) throw new Error("missing reconciled attempt ref");
  return harness.service.reconcileAttempt({
    operationRef: unknown.committedOperationRef,
    attemptRef: unknown.changedAttemptRef,
    evidenceDigest,
    outcome: row.outcome,
    terminalFingerprint,
    idempotencyKey: `${row.id}:terminal`,
  });
}

function assertDeepFrozen(projection: OperationTerminalProjection): void {
  expect(Object.isFrozen(projection)).toBe(true);
  expect(Object.isFrozen(projection.operationRef)).toBe(true);
  expect(Object.isFrozen(projection.usageReceiptRefs)).toBe(true);
  expect(Object.isFrozen(projection.usageReceiptDigests)).toBe(true);
  expect(Object.isFrozen(projection.resultResourceRefs)).toBe(true);
  if ("attemptRef" in projection && projection.attemptRef) expect(Object.isFrozen(projection.attemptRef)).toBe(true);
  for (const ref of projection.usageReceiptRefs) expect(Object.isFrozen(ref)).toBe(true);
  for (const ref of projection.resultResourceRefs) expect(Object.isFrozen(ref)).toBe(true);
}

function assertOwnDataProperty(actual: object, expected: object, key: string): void {
  const actualDescriptor = Object.getOwnPropertyDescriptor(actual, key);
  const expectedDescriptor = Object.getOwnPropertyDescriptor(expected, key);
  expect(actualDescriptor !== undefined).toBe(expectedDescriptor !== undefined);
  expect(actualDescriptor?.value).toEqual(expectedDescriptor?.value);
}

function assertExactFixtureProjection(
  actual: OperationTerminalProjection,
  expected: OperationTerminalProjection,
): void {
  expect(actual).toEqual(expected);
  expect(actual.state).toBe(expected.state);
  expect(actual.operationRef).toEqual(expected.operationRef);
  expect(actual.operationRef).not.toBe(expected.operationRef);
  expect(actual.terminalFingerprint).toBe(expected.terminalFingerprint);
  for (const key of ["attemptRef", "errorCode", "causeRef", "reasonCode", "terminalResultRef"] as const) {
    assertOwnDataProperty(actual, expected, key);
  }
  expect(actual.usageReceiptRefs).toEqual(expected.usageReceiptRefs);
  expect(actual.usageReceiptDigests).toEqual(expected.usageReceiptDigests);
  expect(actual.resultResourceRefs).toEqual(expected.resultResourceRefs);
  expect(actual.usageReceiptRefs).not.toBe(expected.usageReceiptRefs);
  expect(actual.usageReceiptDigests).not.toBe(expected.usageReceiptDigests);
  expect(actual.resultResourceRefs).not.toBe(expected.resultResourceRefs);
}

function assertReadOnlyCounts(counts: Counts, gets: number): void {
  expect(counts).toEqual({ gets, lists: 0, commits: 0, clocks: 0, leases: 0, external: 0 });
}

async function captureError(operation: () => Promise<unknown>): Promise<unknown> {
  try {
    await operation();
  } catch (error) {
    return error;
  }
  throw new Error("expected failure");
}

function changedLastAttempt(
  operation: OperationStoredEnvelope["record"]["operation"],
  mutate: (attempt: OperationStoredEnvelope["record"]["operation"]["attempts"][number]) => object,
): object {
  const attempts = [...operation.attempts];
  const last = attempts.at(-1);
  if (!last) throw new Error("missing terminal attempt");
  attempts[attempts.length - 1] = mutate(last) as typeof last;
  return { ...operation, attempts };
}

function changedEnvelope(
  envelope: OperationStoredEnvelope,
  operation: object,
): OperationStoredEnvelope {
  return {
    ...envelope,
    record: { ...envelope.record, operation },
  } as OperationStoredEnvelope;
}

function fixedEnvelopeRepository(envelope: OperationStoredEnvelope): Readonly<{
  repository: OperationRepository;
  counts(): Readonly<{ gets: number; lists: number; mutations: number }>;
}> {
  let gets = 0;
  let lists = 0;
  let mutations = 0;
  const repository: OperationRepository = Object.freeze({
    get: async (_operationId: string) => {
      gets += 1;
      return envelope;
    },
    list: async () => {
      lists += 1;
      throw new Error("terminal replay must not list");
    },
    openMutation: async () => {
      mutations += 1;
      throw new Error("terminal replay must not mutate");
    },
  });
  return Object.freeze({ repository, counts: () => Object.freeze({ gets, lists, mutations }) });
}

describe("WO-ITEM-04-033 Operation terminal replay complete evidence", () => {
  it.each(FIXTURE.cases)("FX-ITEM-04-126 $id drives its accepted producer through the real service", async (row) => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-126");
    const harness = createHarness();
    await driveProducer(harness, row);
    harness.reset();
    const projection = await harness.service.replayTerminal(row.expected.operationRef);
    assertExactFixtureProjection(projection, row.expected);
    assertDeepFrozen(projection);
    assertReadOnlyCounts(harness.counts(), 1);
  });

  it("returns fresh byte-equivalent projections in-process, after reopen, and concurrently", async () => {
    const harness = createHarness();
    const row = FIXTURE.cases[0];
    if (!row) throw new Error("missing fixture row");
    const receipt = await driveProducer(harness, row);
    harness.reset();
    const first = await harness.service.replayTerminal(receipt.committedOperationRef);
    const second = await harness.service.replayTerminal(receipt.committedOperationRef);
    const reopened = harness.reopen("reopen");
    const third = await reopened.service.replayTerminal(receipt.committedOperationRef);
    const concurrent = await Promise.all(Array.from({ length: 8 }, () => reopened.service.replayTerminal(receipt.committedOperationRef)));
    expect(second).toEqual(first);
    expect(third).toEqual(first);
    expect(concurrent.every((projection) => JSON.stringify(projection) === JSON.stringify(first))).toBe(true);
    expect(first).not.toBe(second);
    expect(first.operationRef).not.toBe(second.operationRef);
    expect(first.usageReceiptRefs).not.toBe(second.usageReceiptRefs);
    expect(first.resultResourceRefs).not.toBe(second.resultResourceRefs);
    for (const projection of [first, second, third, ...concurrent]) assertDeepFrozen(projection);
    assertReadOnlyCounts(harness.counts(), 11);
  });

  it("recovers a committed terminal after response loss without replayTerminal mutation", async () => {
    const harness = createHarness();
    const dispatched = await seedDispatched(harness, "response-loss");
    if (!dispatched.changedAttemptRef) throw new Error("missing response-loss attempt");
    const command = Object.freeze({
      operationRef: dispatched.committedOperationRef,
      attemptRef: dispatched.changedAttemptRef,
      outcome: Object.freeze({ kind: "failed" as const, errorCode: "PROVIDER_ERROR", retryEligible: false, final: true }),
      usageReceiptRefs: Object.freeze([USAGE_A]),
      usageReceiptDigests: Object.freeze([digest("response-loss:usage")]),
      resultResourceRefs: Object.freeze([RESULT_A]),
      terminalFingerprint: digest("response-loss:terminal"),
      idempotencyKey: "response-loss:terminal",
    });
    harness.loseNextCommit();
    await expect(harness.service.settleAttempt(command)).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
    const replayedMutation = await harness.service.settleAttempt(command);
    expect(replayedMutation.disposition).toBe("replayed");
    harness.reset();
    const reopened = harness.reopen("response-loss");
    const projection = await reopened.service.replayTerminal(replayedMutation.operation.ref);
    expect(projection).toMatchObject({
      state: "failed",
      operationRef: replayedMutation.operation.ref,
      attemptRef: replayedMutation.operation.attemptRefs[0],
      terminalFingerprint: command.terminalFingerprint,
      errorCode: "PROVIDER_ERROR",
      usageReceiptRefs: command.usageReceiptRefs,
      usageReceiptDigests: command.usageReceiptDigests,
      resultResourceRefs: command.resultResourceRefs,
    });
    assertReadOnlyCounts(harness.counts(), 1);
  });

  it("keeps stable errors for absent, stale, nonterminal, and reconciliation reads", async () => {
    const harness = createHarness();
    const prepared = await prepare(harness, "errors-prepared");
    harness.reset();
    await expect(harness.service.replayTerminal(prepared.committedOperationRef)).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
    assertReadOnlyCounts(harness.counts(), 1);
    harness.reset();
    await expect(harness.service.replayTerminal(Object.freeze({ ...prepared.committedOperationRef, revision: prepared.committedOperationRef.revision + 1 }))).rejects.toMatchObject({ code: "REVISION_CONFLICT" });
    assertReadOnlyCounts(harness.counts(), 1);
    harness.reset();
    await expect(harness.service.replayTerminal(Object.freeze({ kind: "operation", id: "operation-absent", revision: 1 }))).rejects.toMatchObject({ code: "OPERATION_NOT_FOUND" });
    assertReadOnlyCounts(harness.counts(), 1);

    const dispatched = await seedDispatched(harness, "errors-unknown");
    if (!dispatched.changedAttemptRef) throw new Error("missing error attempt");
    const unknown = await harness.service.markAttemptUnknown({
      operationRef: dispatched.committedOperationRef,
      attemptRef: dispatched.changedAttemptRef,
      evidenceDigest: digest("errors-unknown:evidence"),
      reasonCode: "TRANSPORT_LOST",
      idempotencyKey: "errors-unknown:unknown",
    });
    harness.reset();
    await expect(harness.service.replayTerminal(unknown.committedOperationRef)).rejects.toMatchObject({ code: "RECONCILIATION_REQUIRED" });
    assertReadOnlyCounts(harness.counts(), 1);
  });

  it("fails closed on malformed evidence arrays and completed terminal relation drift", async () => {
    const harness = createHarness();
    const row = FIXTURE.cases[0];
    if (!row) throw new Error("missing completed row");
    const receipt = await driveProducer(harness, row);
    const accepted = await harness.repository.get(receipt.committedOperationRef.id);
    if (!accepted) throw new Error("missing accepted completed envelope");
    const sparse: ExactRef<"usage-receipt">[] = new Array(2);
    sparse[1] = USAGE_B;
    const mutations = Object.freeze([
      (operation: typeof accepted.record.operation) => changedLastAttempt(operation, (attempt) => ({ ...attempt, usageReceiptRefs: Object.freeze([{ kind: "usage-receipt", id: "bad/id", revision: 1 }]) })),
      (operation: typeof accepted.record.operation) => changedLastAttempt(operation, (attempt) => ({ ...attempt, usageReceiptRefs: Object.freeze([USAGE_A, USAGE_A]) })),
      (operation: typeof accepted.record.operation) => changedLastAttempt(operation, (attempt) => ({ ...attempt, usageReceiptRefs: sparse })),
      (operation: typeof accepted.record.operation) => changedLastAttempt(operation, (attempt) => ({ ...attempt, resultResourceRefs: Object.freeze([{ kind: "usage-receipt", id: "usage-kind-drift", revision: 1 }]) })),
      (operation: typeof accepted.record.operation) => changedLastAttempt(operation, (attempt) => ({ ...attempt, usageReceiptDigests: Object.freeze(["sha256:not-a-digest", SHARED_USAGE_DIGEST]) })),
      (operation: typeof accepted.record.operation) => changedLastAttempt(operation, (attempt) => ({ ...attempt, usageReceiptDigests: Object.freeze([SHARED_USAGE_DIGEST]) })),
      (operation: typeof accepted.record.operation) => ({ ...operation, terminal: Object.freeze({ kind: "failed", terminalFingerprint: row.id, errorCode: "PROVIDER_ERROR", retryEligible: false }) }),
      (operation: typeof accepted.record.operation) => changedLastAttempt(operation, (attempt) => ({ ...attempt, terminal: Object.freeze({ ...attempt.terminal, terminalFingerprint: digest("fingerprint-drift") }) })),
      (operation: typeof accepted.record.operation) => ({ ...operation, terminal: Object.freeze({ ...operation.terminal, terminalResultRef: RESULT_FOREIGN }) }),
      (operation: typeof accepted.record.operation) => ({ ...operation, terminal: Object.freeze({ ...operation.terminal, terminalResultRef: undefined }) }),
      (operation: typeof accepted.record.operation) => ({ ...operation, ref: Object.freeze({ ...operation.ref, id: "operation-foreign" }) }),
      (operation: typeof accepted.record.operation) => changedLastAttempt(operation, (attempt) => ({ ...attempt, state: "failed" })),
    ]);
    for (const [index, mutate] of mutations.entries()) {
      const fixed = fixedEnvelopeRepository(changedEnvelope(accepted, mutate(accepted.record.operation)));
      const service = harness.serviceFor(fixed.repository, `corrupt-completed-${index}`);
      await expect(service.replayTerminal(receipt.committedOperationRef)).rejects.toMatchObject({ code: "STORAGE_CORRUPT" });
      expect(fixed.counts()).toEqual({ gets: 1, lists: 0, mutations: 0 });
    }
  });

  it("fails closed on failed/cancelled kind, fingerprint, code, cause, retry, and reason drift", async () => {
    const failedHarness = createHarness();
    const failedRow = FIXTURE.cases.find((row) => row.id === "settle-failed");
    if (!failedRow) throw new Error("missing failed fixture row");
    const failedReceipt = await driveProducer(failedHarness, failedRow);
    const failedAccepted = await failedHarness.repository.get(failedReceipt.committedOperationRef.id);
    if (!failedAccepted) throw new Error("missing accepted failed envelope");
    const failedMutations = Object.freeze([
      (operation: typeof failedAccepted.record.operation) => changedLastAttempt(operation, (attempt) => ({ ...attempt, terminal: Object.freeze({ ...attempt.terminal, errorCode: "FOREIGN_ERROR" }) })),
      (operation: typeof failedAccepted.record.operation) => changedLastAttempt(operation, (attempt) => ({ ...attempt, terminal: Object.freeze({ ...attempt.terminal, causeRef: "foreign-cause" }) })),
      (operation: typeof failedAccepted.record.operation) => changedLastAttempt(operation, (attempt) => ({ ...attempt, terminal: Object.freeze({ ...attempt.terminal, retryEligible: false }) })),
      (operation: typeof failedAccepted.record.operation) => changedLastAttempt(operation, (attempt) => ({ ...attempt, terminal: Object.freeze({ kind: "cancelled", terminalFingerprint: failedRow.id }) })),
      (operation: typeof failedAccepted.record.operation) => ({ ...operation, terminal: Object.freeze({ ...operation.terminal, terminalFingerprint: digest("operation-fingerprint-drift") }) }),
      (operation: typeof failedAccepted.record.operation) => {
        const terminal = operation.terminal;
        if (terminal?.kind !== "failed") throw new Error("missing failed terminal");
        return { ...operation, terminal: Object.freeze({ kind: "failed", terminalFingerprint: terminal.terminalFingerprint, errorCode: terminal.errorCode, retryEligible: terminal.retryEligible }) };
      },
    ]);
    for (const [index, mutate] of failedMutations.entries()) {
      const fixed = fixedEnvelopeRepository(changedEnvelope(failedAccepted, mutate(failedAccepted.record.operation)));
      await expect(failedHarness.serviceFor(fixed.repository, `corrupt-failed-${index}`).replayTerminal(failedReceipt.committedOperationRef)).rejects.toMatchObject({ code: "STORAGE_CORRUPT" });
      expect(fixed.counts()).toEqual({ gets: 1, lists: 0, mutations: 0 });
    }

    const cancelledHarness = createHarness();
    const cancelledRow = FIXTURE.cases.find((row) => row.id === "settle-cancelled");
    if (!cancelledRow) throw new Error("missing cancelled fixture row");
    const cancelledReceipt = await driveProducer(cancelledHarness, cancelledRow);
    const cancelledAccepted = await cancelledHarness.repository.get(cancelledReceipt.committedOperationRef.id);
    if (!cancelledAccepted) throw new Error("missing accepted cancelled envelope");
    const cancelledMutation = changedLastAttempt(cancelledAccepted.record.operation, (attempt) => ({
      ...attempt,
      terminal: Object.freeze({ ...attempt.terminal, reasonCode: "FOREIGN_REASON" }),
    }));
    const fixed = fixedEnvelopeRepository(changedEnvelope(cancelledAccepted, cancelledMutation));
    await expect(cancelledHarness.serviceFor(fixed.repository, "corrupt-cancelled").replayTerminal(cancelledReceipt.committedOperationRef)).rejects.toMatchObject({ code: "STORAGE_CORRUPT" });
    expect(fixed.counts()).toEqual({ gets: 1, lists: 0, mutations: 0 });
    const terminal = cancelledAccepted.record.operation.terminal;
    if (terminal?.kind !== "cancelled") throw new Error("missing cancelled terminal");
    const missingReason = fixedEnvelopeRepository(changedEnvelope(cancelledAccepted, {
      ...cancelledAccepted.record.operation,
      terminal: Object.freeze({ kind: "cancelled", terminalFingerprint: terminal.terminalFingerprint }),
    }));
    await expect(cancelledHarness.serviceFor(missingReason.repository, "corrupt-cancelled-presence").replayTerminal(cancelledReceipt.committedOperationRef)).rejects.toMatchObject({ code: "STORAGE_CORRUPT" });
    expect(missingReason.counts()).toEqual({ gets: 1, lists: 0, mutations: 0 });
  });

  it("has compile-time mutually exclusive zero-attempt and attempt-bound arms", () => {
    type ZeroFailed = Extract<OperationTerminalProjection, { state: "failed"; attemptRef?: never }>;
    type BoundFailed = Extract<OperationTerminalProjection, { state: "failed"; attemptRef: ExactRef<"attempt"> }>;
    type ZeroCancelled = Extract<OperationTerminalProjection, { state: "cancelled"; attemptRef?: never }>;
    const operationRef = Object.freeze({ kind: "operation" as const, id: "operation-type", revision: 1 });
    const attemptRef = Object.freeze({ kind: "attempt" as const, id: "attempt-type", revision: 1 });
    const terminalFingerprint = digest("type-terminal");
    if (false) {
      // @ts-expect-error zero-attempt failed cannot carry an Attempt ref with empty evidence tuples
      const zeroWithAttempt: ZeroFailed = { state: "failed", operationRef, attemptRef, terminalFingerprint, errorCode: "FAILED", usageReceiptRefs: [], usageReceiptDigests: [], resultResourceRefs: [] };
      // @ts-expect-error zero-attempt failed cannot carry non-empty evidence
      const zeroWithEvidence: ZeroFailed = { state: "failed", operationRef, terminalFingerprint, errorCode: "FAILED", usageReceiptRefs: [USAGE_A], usageReceiptDigests: [SHARED_USAGE_DIGEST], resultResourceRefs: [] };
      // @ts-expect-error attempt-bound failed cannot omit attemptRef when evidence is non-empty
      const boundWithoutAttempt: BoundFailed = { state: "failed", operationRef, terminalFingerprint, errorCode: "FAILED", usageReceiptRefs: [USAGE_A], usageReceiptDigests: [SHARED_USAGE_DIGEST], resultResourceRefs: [] };
      // @ts-expect-error zero-attempt cancelled cannot carry non-empty ResultResource evidence
      const cancelledWithEvidence: ZeroCancelled = { state: "cancelled", operationRef, terminalFingerprint, usageReceiptRefs: [], usageReceiptDigests: [], resultResourceRefs: [RESULT_A] };
      void [zeroWithAttempt, zeroWithEvidence, boundWithoutAttempt, cancelledWithEvidence];
    }
    expect(attemptRef.kind).toBe("attempt");
  });

  it("keeps replayTerminal free of public, Store/latest, Model, I/O, and digest-owner expansion", () => {
    const start = SERVICE_SOURCE.indexOf("const replayTerminal =");
    const end = SERVICE_SOURCE.indexOf("const inspectRetryableAttemptFailure", start);
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const replaySource = SERVICE_SOURCE.slice(start, end);
    expect(replaySource).not.toContain("latest");
    expect(replaySource).not.toContain("repositoryList");
    expect(replaySource).not.toContain("AtomicStore");
    expect(replaySource).not.toContain("Model");
    expect(replaySource).not.toContain("sha256Digest");
  });

  it("locks failed replay exact own-key order and refuses hidden retryEligible/final inference", async () => {
    const attemptBoundCauseAbsent = ["state", "operationRef", "attemptRef", "terminalFingerprint", "errorCode", "usageReceiptRefs", "usageReceiptDigests", "resultResourceRefs"];
    const attemptBoundCausePresent = ["state", "operationRef", "attemptRef", "terminalFingerprint", "errorCode", "causeRef", "usageReceiptRefs", "usageReceiptDigests", "resultResourceRefs"];
    const zeroAttemptCauseAbsent = ["state", "operationRef", "terminalFingerprint", "errorCode", "usageReceiptRefs", "usageReceiptDigests", "resultResourceRefs"];
    const zeroAttemptCausePresent = ["state", "operationRef", "terminalFingerprint", "errorCode", "causeRef", "usageReceiptRefs", "usageReceiptDigests", "resultResourceRefs"];
    const hidden = ["retryEligible", "final"] as const;

    const failPrepHarness = createHarness();
    const failPrepRow = FIXTURE.cases.find((row) => row.id === "fail-preparation");
    if (!failPrepRow) throw new Error("missing fail-preparation fixture row");
    await driveProducer(failPrepHarness, failPrepRow);
    const failPrep = await failPrepHarness.service.replayTerminal(failPrepRow.expected.operationRef);
    expect(Reflect.ownKeys(failPrep)).toEqual(attemptBoundCauseAbsent);
    expect(JSON.stringify(failPrep)).toBe(JSON.stringify(failPrepRow.expected));
    for (const key of hidden) {
      expect(Object.hasOwn(failPrep, key)).toBe(false);
      expect(key in failPrep).toBe(false);
    }

    const settleFailedHarness = createHarness();
    const settleFailedRow = FIXTURE.cases.find((row) => row.id === "settle-failed");
    if (!settleFailedRow) throw new Error("missing settle-failed fixture row");
    const settleFailedReceipt = await driveProducer(settleFailedHarness, settleFailedRow);
    const settleFailed = await settleFailedHarness.service.replayTerminal(settleFailedRow.expected.operationRef);
    expect(Reflect.ownKeys(settleFailed)).toEqual(attemptBoundCausePresent);
    expect(JSON.stringify(settleFailed)).toBe(JSON.stringify(settleFailedRow.expected));
    const stored = await settleFailedHarness.repository.get(settleFailedReceipt.committedOperationRef.id);
    expect(stored?.record.operation.terminal).toMatchObject({ kind: "failed", retryEligible: true });
    expect(stored?.record.operation.attempts.at(-1)?.terminal).toMatchObject({ kind: "failed", retryEligible: true });
    const settleOutcome = settleFailedRow.outcome as Extract<SettleAttemptOutcome, { kind: "failed" }>;
    expect(settleOutcome.retryEligible).toBe(true);
    expect(settleOutcome.final).toBe(true);
    for (const key of hidden) {
      expect(Object.hasOwn(settleFailed, key)).toBe(false);
      expect(key in settleFailed).toBe(false);
    }
    const injected = Object.freeze({ ...settleFailed, retryEligible: false, final: true });
    expect(Reflect.ownKeys(settleFailed)).not.toEqual(Reflect.ownKeys(injected));
    expect(JSON.stringify(settleFailed)).not.toContain("retryEligible");
    expect(JSON.stringify(settleFailed)).not.toContain("\"final\"");

    const failValidationHarness = createHarness();
    const failValidationRow = FIXTURE.cases.find((row) => row.id === "fail-validation");
    if (!failValidationRow) throw new Error("missing fail-validation fixture row");
    const failValidationReceipt = await driveProducer(failValidationHarness, failValidationRow);
    const failValidation = await failValidationHarness.service.replayTerminal(failValidationRow.expected.operationRef);
    expect(Reflect.ownKeys(failValidation)).toEqual(zeroAttemptCauseAbsent);
    expect(JSON.stringify(failValidation)).toBe(JSON.stringify(failValidationRow.expected));
    for (const key of hidden) {
      expect(Object.hasOwn(failValidation, key)).toBe(false);
    }

    const accepted = await failValidationHarness.repository.get(failValidationReceipt.committedOperationRef.id);
    if (!accepted || accepted.record.operation.terminal?.kind !== "failed") throw new Error("missing fail-validation envelope");
    const withCause = fixedEnvelopeRepository(changedEnvelope(accepted, {
      ...accepted.record.operation,
      terminal: Object.freeze({
        kind: "failed" as const,
        terminalFingerprint: accepted.record.operation.terminal.terminalFingerprint,
        errorCode: accepted.record.operation.terminal.errorCode,
        causeRef: "cause-zero-attempt",
        retryEligible: false,
      }),
    }));
    const zeroCause = await failValidationHarness.serviceFor(withCause.repository, "zero-cause")
      .replayTerminal(failValidationReceipt.committedOperationRef);
    expect(Reflect.ownKeys(zeroCause)).toEqual(zeroAttemptCausePresent);
    expect(zeroCause).toMatchObject({ state: "failed", causeRef: "cause-zero-attempt" });
    for (const key of hidden) {
      expect(Object.hasOwn(zeroCause, key)).toBe(false);
    }
  });
});
