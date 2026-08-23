import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type {
  AtomicStorePort,
  CanonicalStoreData,
  LeaseSnapshot,
  LeaseStorePort,
  StoreCommit,
  StoreCommitReceipt,
  StoreGet,
  StoreList,
  StoredEnvelope,
} from "../../src/host/contract.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type RuntimeIdentity } from "../../src/kernel/identity.js";
import {
  createOperationApplicationService,
  type OperationApplicationService,
  type OperationMutationReceipt,
  type SettleAttemptOutcome,
} from "../../src/session/application/operation-service.js";
import {
  createOperationRepository,
  type OperationRepository,
  type OperationStoredRecordV1,
  type OperationStoredEnvelope,
} from "../../src/session/ports/operation-repository.js";
import { transitionOperation } from "../../src/session/domain/transitions.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { computeAtomicCommitFingerprint } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

const DOMAIN_CALLS = vi.hoisted(() => ({ create: 0, retry: 0, transition: 0 }));

vi.mock("../../src/session/domain/operation.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/session/domain/operation.js")>();
  return {
    ...actual,
    createOperation: (input: unknown) => {
      DOMAIN_CALLS.create += 1;
      return actual.createOperation(input);
    },
    retryOperationAsNew: (input: unknown) => {
      DOMAIN_CALLS.retry += 1;
      return actual.retryOperationAsNew(input);
    },
  };
});

vi.mock("../../src/session/domain/transitions.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/session/domain/transitions.js")>();
  return {
    ...actual,
    transitionOperation: (input: unknown) => {
      DOMAIN_CALLS.transition += 1;
      return actual.transitionOperation(input);
    },
  };
});

type FixtureCase = Readonly<{
  id: string;
  category: "command" | "concurrency" | "idempotency" | "query" | "recovery" | "security";
  initial: unknown;
  command: unknown;
  schedule: readonly string[];
  expected: Readonly<Record<string, unknown>>;
}>;

type Fixture = Readonly<{
  schemaVersion: number;
  contractVersion: string;
  aggregate: Readonly<{
    kind: string;
    codecId: string;
    codecVersion: number;
    leaseTtlMs: number;
    maxEncodedBytes: number;
    maxCommandFacts: number;
  }>;
  cases: readonly FixtureCase[];
}>;

type Counts = {
  atomicCalls: number;
  clockCalls: number;
  leaseCalls: number;
};

type HarnessOptions = Readonly<{
  mutateGet?: (value: unknown) => unknown;
  mutateCommitReceipt?: (value: StoreCommitReceipt) => StoreCommitReceipt;
  precommitFailureOnce?: boolean;
  responseLossOnce?: boolean;
  releaseFailureOnce?: boolean;
}>;

type Harness = Readonly<{
  service: OperationApplicationService;
  repository: OperationRepository;
  runtimeIdentity: RuntimeIdentity;
  atomicStore: AtomicStorePort;
  leaseStore: LeaseStorePort;
  counts(): Readonly<Counts>;
  domainCalls(): number;
  commitCalls(): number;
  outOfScopeCalls(): Readonly<{ externalCalls: number; journalCalls: number }>;
  outOfScopeSpies: Readonly<{
    externalExecute(): void;
    journalAppend(): void;
  }>;
  advanceLease(ms: number): void;
  lastAtomicCommit(): StoreCommit<CanonicalStoreData> | undefined;
  lastLease(): LeaseSnapshot | undefined;
  forkRuntime(runtimeInstanceId: string): Readonly<{
    service: OperationApplicationService;
    repository: OperationRepository;
  }>;
  resetCounts(): void;
}>;

const FIXTURE_URL = new URL("../fixtures/item-04/operation-service-v1.json", import.meta.url);
const FIXTURE = JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as Fixture;
const DESCRIPTOR_CASES = [
  "missing",
  "extra",
  "symbol",
  "inherited",
  "accessor-getter-zero",
  "throwing-proxy",
  "caller-mutation-negative-zero-bigint",
  "deep-freeze",
] as const;
const TEXT_ENCODER = new TextEncoder();
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session-004", revision: 1 });
const RESULT_REF = Object.freeze({ kind: "result-resource" as const, id: "result-004", revision: 1 });
const USAGE_REF = Object.freeze({ kind: "usage-receipt" as const, id: "usage-004", revision: 1 });
const CMD_01_ORACLE = Object.freeze({
  commandId: "sha256:58c4a1ea31d9ad5ff092da7ec8f0b5d10ff5ba45af535bcfe3626b6c8a962ff3",
  commandFingerprint: "sha256:683255235dc307c52d6ed63cbf92e5fedfd1896eebcab8b805eec7946524e0e5",
  valueDigest: "sha256:3eb39d97fae16f649cfcfface156e239af24f828d5fbe90b754a72adb319e0a0",
  operationRef: Object.freeze({ kind: "operation" as const, id: "operation-cmd-01-prepare", revision: 1 }),
  aggregateRef: Object.freeze({ kind: "operation.aggregate" as const, id: "operation-cmd-01-prepare", revision: 1 }),
});
const EVENT_KIND_BY_COMMAND = Object.freeze({
  "mark-receiving": "operation.mark_receiving",
  "settle-attempt": "operation.settle_attempt",
  "mark-unknown": "operation.mark_unknown",
  "reconcile-attempt": "operation.reconcile_attempt",
  "cancel-operation": "operation.cancel",
  "fail-validation": "operation.fail_validation",
} as const);

function assertEventIntentRelations(stored: OperationStoredEnvelope): void {
  for (const fact of stored.record.commandFacts) {
    const expectedKind = EVENT_KIND_BY_COMMAND[
      fact.kind as keyof typeof EVENT_KIND_BY_COMMAND
    ];
    if (!expectedKind) {
      expect(fact.eventIntent).toBeUndefined();
      continue;
    }
    const intent = fact.eventIntent;
    expect(intent).toEqual({
      schemaVersion: 1,
      eventId: `evt_${fact.commandId.slice("sha256:".length)}`,
      streamRef: {
        kind: "event-stream",
        id: stored.record.operation.sessionRef.id,
        revision: 1,
      },
      occurredAtMs: fact.acceptedClock.wallTimeMs,
      kind: expectedKind,
      operationRef: fact.committedOperationRef,
      ...(fact.changedAttemptRef ? { attemptRef: fact.changedAttemptRef } : {}),
      safePayload: {
        commandKind: fact.kind,
        commandPayloadDigest: expect.stringMatching(/^sha256:[a-f0-9]{64}$/),
        operationKind: stored.record.operation.kind,
        operationRevision: fact.committedOperationRef.revision,
        operationState: fact.kind === "mark-receiving"
          ? "running"
          : fact.kind === "mark-unknown"
            ? "reconciliation_required"
            : stored.record.operation.state,
        ...(fact.changedAttemptRef ? { attemptRevision: fact.changedAttemptRef.revision } : {}),
      },
      payloadSchemaVersion: 1,
      source: {
        kind: "operation-command-fact",
        ref: fact.committedOperationRef,
        commandId: fact.commandId,
        commandFingerprint: fact.commandFingerprint,
      },
    });
    expect(Object.isFrozen(intent)).toBe(true);
    expect(Object.isFrozen(intent?.safePayload)).toBe(true);
    expect(Object.isFrozen(intent?.source)).toBe(true);
  }
}
function observeFinal(row: FixtureCase, stored: OperationStoredEnvelope | null): void {
  if (!stored) throw new Error(`missing final aggregate ${row.id}`);
  expect({
    operationRef: stored.record.operation.ref,
    aggregateRef: stored.ref,
    valueDigest: stored.valueDigest,
    finalAggregate: Object.freeze({
      state: stored.record.operation.state,
      revision: stored.record.operation.ref.revision,
      factCount: stored.record.commandFacts.length,
    }),
  }).toEqual({
    operationRef: row.expected.operationRef,
    aggregateRef: row.expected.aggregateRef,
    valueDigest: row.expected.valueDigest,
    finalAggregate: row.expected.finalAggregate,
  });
}

function keys(input: object): readonly PropertyKey[] {
  return Reflect.ownKeys(input);
}

function digest(label: string): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(label).digest("hex")}`;
}

function operationId(label: string): string {
  return `operation-${label.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}`;
}

function expectedNumber(row: FixtureCase, key: string): number {
  const value = row.expected[key];
  if (typeof value !== "number") throw new Error(`${row.id}:${key}`);
  return value;
}

function expectedString(row: FixtureCase, key: string): string {
  const value = row.expected[key];
  if (typeof value !== "string") throw new Error(`${row.id}:${key}`);
  return value;
}

function expectCode(error: unknown, code: string): void {
  expect(error).toMatchObject({ code, message: code });
  expect(Object.isFrozen(error)).toBe(true);
  expect((error as Readonly<{ stack?: unknown }>).stack).toBeUndefined();
}

async function captureError(operation: () => Promise<unknown>): Promise<unknown> {
  try {
    await operation();
  } catch (error) {
    return error;
  }
  throw new Error("expected failure");
}

function makeHarness(options: HarnessOptions = {}): Harness {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-004",
    runtimeInstanceId: "runtime-004",
    namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.test", ownerSubjectId: "owner-004" }),
  });
  let leaseTime = 1_000;
  let operationTime = 2_000;
  let atomicCalls = 0;
  let atomicCommitCalls = 0;
  let clockCalls = 0;
  let leaseCalls = 0;
  let externalCalls = 0;
  let journalCalls = 0;
  let domainBaseline = DOMAIN_CALLS.create + DOMAIN_CALLS.retry + DOMAIN_CALLS.transition;
  let precommitFailurePending = options.precommitFailureOnce === true;
  let responseLossPending = options.responseLossOnce === true;
  let releaseFailurePending = options.releaseFailureOnce === true;
  let lastAtomicCommit: StoreCommit<CanonicalStoreData> | undefined;
  let lastLease: LeaseSnapshot | undefined;

  const leaseKernel = createLeaseStoreKernel({ clock: Object.freeze({ now: () => {
    leaseTime += 1;
    return Object.freeze({ wallTimeMs: leaseTime, monotonicMs: leaseTime, clockFingerprint: "clock-lease-004" });
  } }) });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-004"),
    assertCurrentFence: leaseKernel.assertCurrentFence,
  });
  const atomicStore: AtomicStorePort = Object.freeze({
    get: async <T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> => {
      atomicCalls += 1;
      const value = await atomicKernel.get(input);
      return (options.mutateGet ? options.mutateGet(value) : value) as StoredEnvelope<T> | null;
    },
    list: async <T extends CanonicalStoreData>(input: StoreList<T>) => {
      atomicCalls += 1;
      return atomicKernel.list(input);
    },
    commit: async <T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> => {
      atomicCalls += 1;
      atomicCommitCalls += 1;
      lastAtomicCommit = input;
      if (precommitFailurePending) {
        precommitFailurePending = false;
        throw Object.freeze(Object.assign(new Error("STORAGE_UNAVAILABLE"), { code: "STORAGE_UNAVAILABLE" }));
      }
      const result = await atomicKernel.commit(input);
      if (responseLossPending) {
        responseLossPending = false;
        throw Object.freeze(Object.assign(new Error("STORAGE_UNAVAILABLE"), { code: "STORAGE_UNAVAILABLE" }));
      }
      return options.mutateCommitReceipt ? options.mutateCommitReceipt(result) : result;
    },
  });
  const leaseStore: LeaseStorePort = Object.freeze({
    acquire: async (input: Parameters<LeaseStorePort["acquire"]>[0]) => {
      leaseCalls += 1;
      lastLease = await leaseKernel.acquire(input);
      return lastLease;
    },
    renew: async (input: Parameters<LeaseStorePort["renew"]>[0]) => leaseKernel.renew(input),
    release: async (input: Parameters<LeaseStorePort["release"]>[0]) => {
      leaseCalls += 1;
      const result = await leaseKernel.release(input);
      if (releaseFailurePending) {
        releaseFailurePending = false;
        throw Object.freeze(Object.assign(new Error("STORAGE_UNAVAILABLE"), { code: "STORAGE_UNAVAILABLE" }));
      }
      return result;
    },
  });
  const repository = createOperationRepository({ runtimeIdentity, atomicStore, leaseStore });
  const effects = Object.freeze({
    sampleClock: () => {
      clockCalls += 1;
      operationTime += 1;
      return Object.freeze({ wallTimeMs: operationTime, monotonicMs: operationTime, clockFingerprint: "clock-operation-004" });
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
    runtimeIdentity,
    atomicStore,
    leaseStore,
    counts: () => Object.freeze({ atomicCalls, clockCalls, leaseCalls }),
    domainCalls: () => DOMAIN_CALLS.create + DOMAIN_CALLS.retry + DOMAIN_CALLS.transition - domainBaseline,
    commitCalls: () => atomicCommitCalls,
    outOfScopeCalls: () => Object.freeze({ externalCalls, journalCalls }),
    outOfScopeSpies: Object.freeze({
      externalExecute: () => { externalCalls += 1; },
      journalAppend: () => { journalCalls += 1; },
    }),
    advanceLease: (ms: number) => { leaseTime += ms; },
    lastAtomicCommit: () => lastAtomicCommit,
    lastLease: () => lastLease,
    forkRuntime: (runtimeInstanceId: string) => {
      const forkedIdentity: RuntimeIdentity = Object.freeze({ ...runtimeIdentity, runtimeInstanceId });
      const forkedRepository = createOperationRepository({
        runtimeIdentity: forkedIdentity,
        atomicStore,
        leaseStore,
      });
      return Object.freeze({
        repository: forkedRepository,
        service: createOperationApplicationService({
          runtimeIdentity: forkedIdentity,
          repository: forkedRepository,
          effects,
        }),
      });
    },
    resetCounts: () => {
      atomicCalls = 0;
      atomicCommitCalls = 0;
      clockCalls = 0;
      leaseCalls = 0;
      externalCalls = 0;
      journalCalls = 0;
      domainBaseline = DOMAIN_CALLS.create + DOMAIN_CALLS.retry + DOMAIN_CALLS.transition;
    },
  });
}

async function prepare(harness: Harness, label: string): Promise<OperationMutationReceipt> {
  return harness.service.prepare({
    kind: "model_call",
    sessionRef: SESSION_REF,
    operationId: operationId(label),
    inputFingerprint: digest(`${label}:input`),
    idempotencyKey: `${label}:prepare`,
  });
}

async function prepareAttempt(harness: Harness, operationRef: ExactRef<"operation">, label: string, safe = false): Promise<OperationMutationReceipt> {
  return harness.service.prepareAttempt({
    operationRef,
    attemptId: `attempt-${label.toLowerCase()}`,
    ...(safe ? { safeRetryFingerprint: digest(`${label}:safe`) } : {}),
    idempotencyKey: `${label}:attempt`,
  });
}

async function dispatch(harness: Harness, operationRef: ExactRef<"operation">, attemptRef: ExactRef<"attempt">, label: string): Promise<OperationMutationReceipt> {
  return harness.service.markDispatched({
    operationRef,
    attemptRef,
    dispatchFingerprint: digest(`${label}:dispatch`),
    resolutionReceiptRef: `resolution-${label.toLowerCase()}`,
    idempotencyKey: `${label}:dispatch`,
  });
}

function completedOutcome(): SettleAttemptOutcome {
  return Object.freeze({ kind: "completed", terminalResultRef: RESULT_REF });
}

async function settle(
  harness: Harness,
  operationRef: ExactRef<"operation">,
  attemptRef: ExactRef<"attempt">,
  label: string,
  outcome: SettleAttemptOutcome = completedOutcome(),
  idempotencyKey = `${label}:settle`,
): Promise<OperationMutationReceipt> {
  return harness.service.settleAttempt({
    operationRef,
    attemptRef,
    outcome,
    usageReceiptRefs: [USAGE_REF],
    usageReceiptDigests: [digest(`${label}:usage`)],
    resultResourceRefs: [RESULT_REF],
    terminalFingerprint: digest(`${label}:terminal`),
    idempotencyKey,
  });
}

async function seedDispatched(harness: Harness, label: string) {
  const prepared = await prepare(harness, label);
  const attempted = await prepareAttempt(harness, prepared.committedOperationRef, label);
  const dispatched = await dispatch(
    harness,
    attempted.committedOperationRef,
    attempted.changedAttemptRef as ExactRef<"attempt">,
    label,
  );
  return Object.freeze({ prepared, attempted, dispatched });
}

async function assertAppliedRow(
  row: FixtureCase,
  harness: Harness,
  result: OperationMutationReceipt,
  aggregateId = result.committedOperationRef.id,
): Promise<void> {
  const observed = harness.counts();
  expect(result.disposition).toBe(expectedString(row, "disposition"));
  expect(result.operation.state).toBe(expectedString(row, "state"));
  expect(result.operation.ref.revision).toBe(expectedNumber(row, "revision"));
  expect(observed).toEqual({
    atomicCalls: expectedNumber(row, "atomicCalls"),
    clockCalls: expectedNumber(row, "clockCalls"),
    leaseCalls: expectedNumber(row, "leaseCalls"),
  });
  expect(harness.domainCalls()).toBe(expectedNumber(row, "domainCalls"));
  expect(expectedNumber(row, "journalCalls")).toBe(0);
  expect(expectedNumber(row, "externalCalls")).toBe(0);
  const stored = await harness.repository.get(aggregateId);
  observeFinal(row, stored);
  expect(stored?.record.commandFacts).toHaveLength(expectedNumber(row, "factCount"));
  expect(stored?.record.operation.ref).toEqual(result.operation.ref);
  expect(stored?.ref).toEqual({
    kind: "operation.aggregate",
    id: result.operation.ref.id,
    revision: result.operation.ref.revision,
  });
  expect(stored?.ownerDigest).toBe(harness.runtimeIdentity.namespaceDigest);
  expect(stored?.valueDigest).toBe(digest(JSON.stringify(stored?.record)));
  expect(stored?.record.commandFacts).toHaveLength(stored?.record.operation.ref.revision ?? -1);
  if (stored) assertEventIntentRelations(stored);
  const lastFact = stored?.record.commandFacts.at(-1);
  expect(lastFact?.committedOperationRef).toEqual(stored?.record.operation.ref);
  expect(stored?.record.lastAcceptedClock).toEqual(lastFact?.acceptedClock);
  expect(harness.outOfScopeCalls()).toEqual({ externalCalls: 0, journalCalls: 0 });
}

async function observeFinalById(row: FixtureCase, harness: Harness, aggregateId: string): Promise<void> {
  observeFinal(row, await harness.repository.get(aggregateId));
}

async function runFixtureCase(row: FixtureCase): Promise<void> {
  const label = row.id;
  if (label === "CMD-01-PREPARE") {
    const h = makeHarness();
    const result = await prepare(h, label);
    await assertAppliedRow(row, h, result);
    const stored = await h.repository.get(result.committedOperationRef.id);
    const canonicalCommand = JSON.stringify({
      schemaVersion: 1,
      ownerNamespaceDigest: h.runtimeIdentity.namespaceDigest,
      commandKind: "prepare-operation",
      operationId: CMD_01_ORACLE.operationRef.id,
      operationRevision: 0,
      targetOperationId: null,
      attemptId: null,
      attemptRevision: null,
      payload: {
        inputFingerprint: digest(`${label}:input`),
        kind: "model_call",
        sessionRef: SESSION_REF,
      },
    });
    expect(digest(`prologue-operation-command-id-v1\0${h.runtimeIdentity.namespaceDigest}\0${label}:prepare`)).toBe(CMD_01_ORACLE.commandId);
    expect(digest(`prologue-operation-command-v1\0${canonicalCommand}`)).toBe(CMD_01_ORACLE.commandFingerprint);
    expect(stored?.record.commandFacts[0]).toMatchObject({
      commandId: CMD_01_ORACLE.commandId,
      commandFingerprint: CMD_01_ORACLE.commandFingerprint,
      committedOperationRef: CMD_01_ORACLE.operationRef,
    });
    expect(stored?.ref).toEqual(CMD_01_ORACLE.aggregateRef);
    expect(stored?.valueDigest).toBe(CMD_01_ORACLE.valueDigest);
    return;
  }
  if (label === "CMD-02-PREPARE-ATTEMPT") {
    const h = makeHarness();
    const first = await prepare(h, label);
    h.resetCounts();
    await assertAppliedRow(row, h, await prepareAttempt(h, first.committedOperationRef, label));
    return;
  }
  if (label === "CMD-03-MARK-DISPATCHED") {
    const h = makeHarness();
    const first = await prepare(h, label);
    const attempted = await prepareAttempt(h, first.committedOperationRef, label);
    h.resetCounts();
    await assertAppliedRow(row, h, await dispatch(h, attempted.committedOperationRef, attempted.changedAttemptRef as ExactRef<"attempt">, label));
    return;
  }
  if (label === "CMD-04-MARK-RECEIVING") {
    const h = makeHarness();
    const seeded = await seedDispatched(h, label);
    h.resetCounts();
    const result = await h.service.markReceiving({
      operationRef: seeded.dispatched.committedOperationRef,
      attemptRef: seeded.dispatched.changedAttemptRef as ExactRef<"attempt">,
      acceptedEventDigest: digest(`${label}:event`),
      idempotencyKey: `${label}:receiving`,
    });
    await assertAppliedRow(row, h, result);
    return;
  }
  if (label === "CMD-05-SETTLE-COMPLETED") {
    const h = makeHarness();
    const seeded = await seedDispatched(h, label);
    h.resetCounts();
    await assertAppliedRow(row, h, await settle(h, seeded.dispatched.committedOperationRef, seeded.dispatched.changedAttemptRef as ExactRef<"attempt">, label));
    return;
  }
  if (label === "CMD-06-SETTLE-FAILED-RETRY") {
    const h = makeHarness();
    const seeded = await seedDispatched(h, label);
    h.resetCounts();
    const failed = await settle(h, seeded.dispatched.committedOperationRef, seeded.dispatched.changedAttemptRef as ExactRef<"attempt">, label, {
      kind: "failed", errorCode: "MODEL_TRANSIENT", retryEligible: true, final: false,
    });
    const result = await prepareAttempt(h, failed.committedOperationRef, `${label}-retry`, true);
    await assertAppliedRow(row, h, result);
    return;
  }
  if (label === "CMD-07-UNKNOWN-RECONCILE") {
    const h = makeHarness();
    const seeded = await seedDispatched(h, label);
    h.resetCounts();
    const evidenceDigest = digest(`${label}:evidence`);
    const unknown = await h.service.markAttemptUnknown({
      operationRef: seeded.dispatched.committedOperationRef,
      attemptRef: seeded.dispatched.changedAttemptRef as ExactRef<"attempt">,
      evidenceDigest,
      reasonCode: "TRANSPORT_LOST",
      idempotencyKey: `${label}:unknown`,
    });
    const result = await h.service.reconcileAttempt({
      operationRef: unknown.committedOperationRef,
      attemptRef: unknown.changedAttemptRef as ExactRef<"attempt">,
      evidenceDigest,
      outcome: completedOutcome(),
      terminalFingerprint: digest(`${label}:terminal`),
      idempotencyKey: `${label}:reconcile`,
    });
    await assertAppliedRow(row, h, result);
    return;
  }
  if (label === "CMD-08-RETRY-AS-NEW") {
    const h = makeHarness();
    const source = await prepare(h, label);
    const failed = await h.service.failValidation({
      operationRef: source.committedOperationRef,
      terminalFingerprint: digest(`${label}:failed`),
      errorCode: "INPUT_REJECTED",
      idempotencyKey: `${label}:failed`,
    });
    h.resetCounts();
    const targetId = operationId(`${label}-target`);
    const result = await h.service.retryAsNewOperation({
      sourceRef: failed.committedOperationRef,
      newOperationId: targetId,
      inputFingerprint: digest(`${label}:input`),
      allowedOverrideFingerprint: digest(`${label}:override`),
      idempotencyKey: `${label}:retry`,
    });
    await assertAppliedRow(row, h, result, targetId);
    return;
  }
  if (label === "CON-01-SAME-COMMAND") {
    const h = makeHarness();
    const command = {
      kind: "model_call" as const, sessionRef: SESSION_REF, operationId: operationId(label),
      inputFingerprint: digest(`${label}:input`), idempotencyKey: `${label}:prepare`,
    };
    const fork = h.forkRuntime("runtime-004-contender");
    const held = await h.repository.openMutation(command.operationId);
    const heldError = await captureError(() => fork.service.prepare(command));
    expectCode(heldError, "LEASE_HELD");
    await held.close();
    const applied = await fork.service.prepare(command);
    expect(applied.disposition).toBe("applied");
    const replayed = await h.service.prepare(command);
    await assertAppliedRow(row, h, replayed);
    return;
  }
  if (label === "CON-02-DIFFERENT-COMMAND") {
    const h = makeHarness();
    const first = await prepare(h, label);
    h.resetCounts();
    const [left, right] = await Promise.allSettled([
      prepareAttempt(h, first.committedOperationRef, `${label}-left`),
      prepareAttempt(h, first.committedOperationRef, `${label}-right`),
    ]);
    expect(left.status).toBe("fulfilled");
    expect(right.status).toBe("rejected");
    if (right.status === "rejected") expectCode(right.reason, expectedString(row, "code"));
    expect(h.counts()).toEqual({
      atomicCalls: expectedNumber(row, "atomicCalls"),
      clockCalls: expectedNumber(row, "clockCalls"),
      leaseCalls: expectedNumber(row, "leaseCalls"),
    });
    await observeFinalById(row, h, first.committedOperationRef.id);

    const fenceHarness = makeHarness();
    const fenceSeed = await prepare(fenceHarness, `${label}-fence`);
    const oldGuard = await fenceHarness.repository.openMutation(fenceSeed.committedOperationRef.id);
    const oldLease = fenceHarness.lastLease();
    if (!oldLease) throw new Error("missing old lease");
    fenceHarness.advanceLease(30_001);
    const fenceWinner = fenceHarness.forkRuntime("runtime-004-fence-winner");
    await fenceWinner.service.prepareAttempt({
      operationRef: fenceSeed.committedOperationRef,
      attemptId: `attempt-${label.toLowerCase()}-fence`,
      idempotencyKey: `${label}:fence-winner`,
    });
    const winnerCommit = fenceHarness.lastAtomicCommit();
    if (!winnerCommit || winnerCommit.value === null || !winnerCommit.leaseKey) throw new Error("missing winner commit");
    const lateCore = Object.freeze({
      owner: winnerCommit.owner,
      kind: winnerCommit.kind,
      id: winnerCommit.id,
      expectedRevision: winnerCommit.expectedRevision,
      value: winnerCommit.value,
      codec: winnerCommit.codec,
      leaseKey: winnerCommit.leaseKey,
      leaseFence: oldLease.fence,
    });
    const lateWriteError = await captureError(() => fenceHarness.atomicStore.commit({
      ...lateCore,
      idempotencyKey: `${label}:late-old-fence`,
      inputFingerprint: computeAtomicCommitFingerprint(lateCore),
    }));
    expectCode(lateWriteError, "LEASE_LOST");
    const lateReleaseError = await captureError(() => oldGuard.close());
    expectCode(lateReleaseError, "LEASE_LOST");
    return;
  }
  if (label === "CON-03-DIFFERENT-OPERATIONS") {
    const h = makeHarness();
    const results = await Promise.all([prepare(h, `${label}-left`), prepare(h, `${label}-right`)]);
    expect(results.every((value) => value.disposition === "applied")).toBe(true);
    expect(h.counts()).toEqual({
      atomicCalls: expectedNumber(row, "atomicCalls"), clockCalls: expectedNumber(row, "clockCalls"), leaseCalls: expectedNumber(row, "leaseCalls"),
    });
    await observeFinalById(row, h, results[0]?.committedOperationRef.id ?? "missing");
    return;
  }
  if (label === "IDM-01-REPLAY-LATER") {
    const h = makeHarness();
    const command = {
      kind: "model_call" as const, sessionRef: SESSION_REF, operationId: operationId(label),
      inputFingerprint: digest(`${label}:input`), idempotencyKey: `${label}:prepare`,
    };
    const first = await h.service.prepare(command);
    await prepareAttempt(h, first.committedOperationRef, label);
    h.resetCounts();
    await assertAppliedRow(row, h, await h.service.prepare(command));
    return;
  }
  if (label === "IDM-02-CHANGED-CONFLICT" || label === "IDM-04-NO-IMPLICIT-JOIN") {
    const h = makeHarness();
    await prepare(h, label);
    h.resetCounts();
    const error = await captureError(() => h.service.prepare({
      kind: "model_call", sessionRef: SESSION_REF, operationId: operationId(label),
      inputFingerprint: label === "IDM-02-CHANGED-CONFLICT" ? digest(`${label}:changed`) : digest(`${label}:input`),
      idempotencyKey: label === "IDM-02-CHANGED-CONFLICT" ? `${label}:prepare` : `${label}:second-key`,
    }));
    expectCode(error, expectedString(row, "code"));
    expect(h.counts()).toEqual({
      atomicCalls: expectedNumber(row, "atomicCalls"), clockCalls: expectedNumber(row, "clockCalls"), leaseCalls: expectedNumber(row, "leaseCalls"),
    });
    await observeFinalById(row, h, operationId(label));
    return;
  }
  if (label === "IDM-03-TERMINAL-NO-CHANGE") {
    const h = makeHarness();
    const seeded = await seedDispatched(h, label);
    const terminal = await settle(h, seeded.dispatched.committedOperationRef, seeded.dispatched.changedAttemptRef as ExactRef<"attempt">, label);
    h.resetCounts();
    const result = await settle(h, terminal.committedOperationRef, terminal.changedAttemptRef as ExactRef<"attempt">, label, completedOutcome(), `${label}:new-key`);
    await assertAppliedRow(row, h, result);
    return;
  }
  if (label === "QRY-01-GET") {
    const h = makeHarness();
    const first = await prepare(h, label);
    h.resetCounts();
    const result = await h.service.get(first.committedOperationRef);
    expect(result.ref).toEqual(first.committedOperationRef);
    expect(h.counts()).toEqual({ atomicCalls: 1, clockCalls: 0, leaseCalls: 0 });
    expect(h.commitCalls()).toBe(0);
    await observeFinalById(row, h, first.committedOperationRef.id);
    h.resetCounts();
    const staleError = await captureError(() => h.service.get(Object.freeze({
      ...first.committedOperationRef,
      revision: first.committedOperationRef.revision + 1,
    })));
    expectCode(staleError, "REVISION_CONFLICT");
    expect(h.counts()).toEqual({ atomicCalls: 1, clockCalls: 0, leaseCalls: 0 });
    expect(h.commitCalls()).toBe(0);
    h.resetCounts();
    const missingError = await captureError(() => h.service.get(Object.freeze({
      kind: "operation",
      id: operationId(`${label}-missing`),
      revision: 1,
    })));
    expectCode(missingError, "OPERATION_NOT_FOUND");
    expect(h.counts()).toEqual({ atomicCalls: 1, clockCalls: 0, leaseCalls: 0 });
    expect(h.commitCalls()).toBe(0);
    return;
  }
  if (label === "QRY-02-LIST") {
    const h = makeHarness();
    await h.service.prepare({
      kind: "app_data",
      sessionRef: SESSION_REF,
      operationId: operationId(`${label}-a-sparse`),
      inputFingerprint: digest(`${label}:sparse-input`),
      idempotencyKey: `${label}:sparse-prepare`,
    });
    await h.service.prepare({
      kind: "model_call",
      sessionRef: SESSION_REF,
      operationId: operationId(`${label}-z-match`),
      inputFingerprint: digest(`${label}:match-input`),
      idempotencyKey: `${label}:match-prepare`,
    });
    h.resetCounts();
    const sparse = await h.service.list({ sessionRef: SESSION_REF, kinds: ["model_call"], states: ["prepared"], limit: 1 });
    expect(sparse.items).toHaveLength(0);
    expect(sparse.nextCursor).toMatch(/^atomic-cursor:[a-f0-9]{64}$/);
    if (!sparse.nextCursor) throw new Error("missing sparse cursor");
    const result = await h.service.list({
      sessionRef: SESSION_REF,
      kinds: ["model_call"],
      states: ["prepared"],
      limit: 1,
      cursor: sparse.nextCursor,
    });
    expect(result.items).toHaveLength(expectedNumber(row, "itemCount"));
    expect(result.items[0]?.ref.id).toBe(operationId(`${label}-z-match`));
    expect(result.snapshotDigest).toBe(sparse.snapshotDigest);
    expect(result.snapshotDigest).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(h.counts()).toEqual({
      atomicCalls: expectedNumber(row, "atomicCalls"),
      clockCalls: expectedNumber(row, "clockCalls"),
      leaseCalls: expectedNumber(row, "leaseCalls"),
    });
    expect(h.commitCalls()).toBe(0);
    await observeFinalById(row, h, operationId(`${label}-z-match`));
    return;
  }
  if (label === "QRY-03-TERMINAL") {
    const h = makeHarness();
    const seeded = await seedDispatched(h, label);
    const terminal = await settle(h, seeded.dispatched.committedOperationRef, seeded.dispatched.changedAttemptRef as ExactRef<"attempt">, label);
    h.resetCounts();
    const result = await h.service.replayTerminal(terminal.committedOperationRef);
    expect(result).toMatchObject({ state: "completed", terminalResultRef: RESULT_REF });
    expect(h.counts()).toEqual({ atomicCalls: 1, clockCalls: 0, leaseCalls: 0 });
    expect(h.commitCalls()).toBe(0);
    observeFinal(row, await h.repository.get(terminal.committedOperationRef.id));

    const preparedOnly = await prepare(h, `${label}-prepared`);
    h.resetCounts();
    const preparedError = await captureError(() => h.service.replayTerminal(preparedOnly.committedOperationRef));
    expectCode(preparedError, "INVALID_TRANSITION");
    expect(h.counts()).toEqual({ atomicCalls: 1, clockCalls: 0, leaseCalls: 0 });
    expect(h.commitCalls()).toBe(0);

    const running = await prepareAttempt(h, preparedOnly.committedOperationRef, `${label}-running`);
    h.resetCounts();
    const runningError = await captureError(() => h.service.replayTerminal(running.committedOperationRef));
    expectCode(runningError, "INVALID_TRANSITION");
    expect(h.counts()).toEqual({ atomicCalls: 1, clockCalls: 0, leaseCalls: 0 });
    expect(h.commitCalls()).toBe(0);

    const reconciliationSeed = await seedDispatched(h, `${label}-reconciliation`);
    const unknown = await h.service.markAttemptUnknown({
      operationRef: reconciliationSeed.dispatched.committedOperationRef,
      attemptRef: reconciliationSeed.dispatched.changedAttemptRef as ExactRef<"attempt">,
      evidenceDigest: digest(`${label}:reconciliation-evidence`),
      reasonCode: "TRANSPORT_LOST",
      idempotencyKey: `${label}:reconciliation-unknown`,
    });
    h.resetCounts();
    const reconciliationError = await captureError(() => h.service.replayTerminal(unknown.committedOperationRef));
    expectCode(reconciliationError, "RECONCILIATION_REQUIRED");
    expect(h.counts()).toEqual({ atomicCalls: 1, clockCalls: 0, leaseCalls: 0 });
    expect(h.commitCalls()).toBe(0);
    return;
  }
  if (label === "RCV-01-RESPONSE-LOSS") {
    const h = makeHarness({ responseLossOnce: true });
    await captureError(() => prepare(h, label));
    const result = await prepare(h, label);
    await assertAppliedRow(row, h, result);
    return;
  }
  if (label === "RCV-02-PRECOMMIT-CRASH") {
    const h = makeHarness({ precommitFailureOnce: true });
    await captureError(() => prepare(h, label));
    const result = await prepare(h, label);
    expect(result.disposition).toBe("applied");
    expect(h.counts()).toEqual({
      atomicCalls: expectedNumber(row, "atomicCalls"),
      clockCalls: expectedNumber(row, "clockCalls"),
      leaseCalls: expectedNumber(row, "leaseCalls"),
    });
    await observeFinalById(row, h, operationId(label));
    return;
  }
  if (label === "RCV-03-RELEASE-FAILURE") {
    const h = makeHarness({ releaseFailureOnce: true });
    await assertAppliedRow(row, h, await prepare(h, label));
    return;
  }
  if (label === "RCV-04-DISPATCH-LOSS") {
    const base = makeHarness();
    const first = await prepare(base, label);
    const attempted = await prepareAttempt(base, first.committedOperationRef, label);
    const wrapper = makeSharedHarness(base, { responseLossOnce: true });
    await captureError(() => dispatch(wrapper, attempted.committedOperationRef, attempted.changedAttemptRef as ExactRef<"attempt">, label));
    const result = await dispatch(wrapper, attempted.committedOperationRef, attempted.changedAttemptRef as ExactRef<"attempt">, label);
    await assertAppliedRow(row, wrapper, result);
    return;
  }
  if (label === "SEC-01-OWNER-ENVELOPE") {
    await runRelationMutants(row);
    return;
  }
  if (label === "SEC-02-LIMIT-REDACTION") {
    const h = makeHarness();
    let current = await prepare(h, label);
    let limitError: unknown;
    for (let ordinal = 1; ordinal <= 64 && limitError === undefined; ordinal += 1) {
      const attempted = await prepareAttempt(h, current.committedOperationRef, `${label}-${ordinal}`, ordinal > 1);
      const dispatched = await dispatch(h, attempted.committedOperationRef, attempted.changedAttemptRef as ExactRef<"attempt">, `${label}-${ordinal}`);
      const usageReceiptRefs = Object.freeze(Array.from({ length: 64 }, (_, index) => Object.freeze({
        kind: "usage-receipt" as const,
        id: `usage-${ordinal}-${index}-${"u".repeat(220)}`,
        revision: 1,
      })));
      const usageReceiptDigests = Object.freeze(Array.from({ length: 64 }, (_, index) => digest(`${label}:${ordinal}:${index}:usage`)));
      const resultResourceRefs = Object.freeze(Array.from({ length: 64 }, (_, index) => Object.freeze({
        kind: "result-resource" as const,
        id: `result-${ordinal}-${index}-${"r".repeat(218)}`,
        revision: 1,
      })));
      h.resetCounts();
      try {
        current = await h.service.settleAttempt({
          operationRef: dispatched.committedOperationRef,
          attemptRef: dispatched.changedAttemptRef as ExactRef<"attempt">,
          outcome: Object.freeze({ kind: "failed", errorCode: "TRANSIENT", retryEligible: true, final: false }),
          usageReceiptRefs,
          usageReceiptDigests,
          resultResourceRefs,
          terminalFingerprint: digest(`${label}:${ordinal}:terminal`),
          idempotencyKey: `${label}:${ordinal}:settle`,
        });
      } catch (error) {
        limitError = error;
      }
    }
    expect(limitError).toBeDefined();
    expectCode(limitError, expectedString(row, "code"));
    expect(h.counts()).toEqual({
      atomicCalls: expectedNumber(row, "atomicCalls"),
      clockCalls: expectedNumber(row, "clockCalls"),
      leaseCalls: expectedNumber(row, "leaseCalls"),
    });
    expect(JSON.stringify(limitError)).not.toContain("usage-");
    await observeFinalById(row, h, current.committedOperationRef.id);
    return;
  }
  throw new Error(`unhandled fixture row ${label}`);
}

function makeSharedHarness(base: Harness, options: HarnessOptions): Harness {
  let atomicCalls = 0;
  let atomicCommitCalls = 0;
  let clockCalls = 0;
  let leaseCalls = 0;
  let externalCalls = 0;
  let journalCalls = 0;
  let domainBaseline = DOMAIN_CALLS.create + DOMAIN_CALLS.retry + DOMAIN_CALLS.transition;
  let responseLossPending = options.responseLossOnce === true;
  const atomicStore: AtomicStorePort = Object.freeze({
    get: async <T extends CanonicalStoreData>(input: StoreGet<T>) => { atomicCalls += 1; return base.atomicStore.get(input); },
    list: async <T extends CanonicalStoreData>(input: StoreList<T>) => { atomicCalls += 1; return base.atomicStore.list(input); },
    commit: async <T extends CanonicalStoreData>(input: StoreCommit<T>) => {
      atomicCalls += 1;
      atomicCommitCalls += 1;
      const result = await base.atomicStore.commit(input);
      if (responseLossPending) {
        responseLossPending = false;
        throw Object.freeze(Object.assign(new Error("STORAGE_UNAVAILABLE"), { code: "STORAGE_UNAVAILABLE" }));
      }
      return result;
    },
  });
  const leaseStore: LeaseStorePort = Object.freeze({
    acquire: async (input: Parameters<LeaseStorePort["acquire"]>[0]) => { leaseCalls += 1; return base.leaseStore.acquire(input); },
    renew: (input: Parameters<LeaseStorePort["renew"]>[0]) => base.leaseStore.renew(input),
    release: async (input: Parameters<LeaseStorePort["release"]>[0]) => { leaseCalls += 1; return base.leaseStore.release(input); },
  });
  const repository = createOperationRepository({ runtimeIdentity: base.runtimeIdentity, atomicStore, leaseStore });
  const service = createOperationApplicationService({
    runtimeIdentity: base.runtimeIdentity,
    repository,
    effects: Object.freeze({ sampleClock: () => {
      clockCalls += 1;
      const now = 5_000 + clockCalls;
      return Object.freeze({ wallTimeMs: now, monotonicMs: now, clockFingerprint: "clock-operation-004" });
    } }),
  });
  return Object.freeze({ service, repository, runtimeIdentity: base.runtimeIdentity, atomicStore, leaseStore,
    counts: () => Object.freeze({ atomicCalls, clockCalls, leaseCalls }),
    domainCalls: () => DOMAIN_CALLS.create + DOMAIN_CALLS.retry + DOMAIN_CALLS.transition - domainBaseline,
    commitCalls: () => atomicCommitCalls,
    outOfScopeCalls: () => Object.freeze({ externalCalls, journalCalls }),
    outOfScopeSpies: Object.freeze({
      externalExecute: () => { externalCalls += 1; },
      journalAppend: () => { journalCalls += 1; },
    }),
    advanceLease: (ms: number) => base.advanceLease(ms),
    lastAtomicCommit: () => base.lastAtomicCommit(),
    lastLease: () => base.lastLease(),
    forkRuntime: (runtimeInstanceId: string) => base.forkRuntime(runtimeInstanceId),
    resetCounts: () => {
      atomicCalls = 0;
      atomicCommitCalls = 0;
      clockCalls = 0;
      leaseCalls = 0;
      externalCalls = 0;
      journalCalls = 0;
      domainBaseline = DOMAIN_CALLS.create + DOMAIN_CALLS.retry + DOMAIN_CALLS.transition;
    },
  });
}

function mutateEnvelope(input: unknown, kind: number): unknown {
  if (typeof input !== "object" || input === null) return input;
  const envelope = input as Readonly<{ ref: ExactRef<string>; ownerDigest: string; codecVersion: number; value: Readonly<Record<string, unknown>>; valueDigest: string }>;
  const value = envelope.value;
  const facts = value.commandFacts as readonly Readonly<Record<string, unknown>>[];
  if (kind === 0) return Object.freeze({ ...envelope, ref: Object.freeze({ ...envelope.ref, revision: envelope.ref.revision + 1 }) });
  if (kind === 1) {
    const changed = Object.freeze({ ...value, commandFacts: Object.freeze(facts.slice(0, -1)) });
    return Object.freeze({ ...envelope, value: changed, valueDigest: digest(JSON.stringify(changed)) });
  }
  if (kind === 2) {
    const last = facts[facts.length - 1] as Readonly<{ committedOperationRef: ExactRef<"operation"> }>;
    const changed = Object.freeze({ ...value, commandFacts: Object.freeze([...facts.slice(0, -1), Object.freeze({ ...last, committedOperationRef: Object.freeze({ ...last.committedOperationRef, revision: last.committedOperationRef.revision + 1 }) })]) });
    return Object.freeze({ ...envelope, value: changed, valueDigest: digest(JSON.stringify(changed)) });
  }
  if (kind === 3) {
    return envelope;
  }
  if (kind === 4) {
    const changed = Object.freeze({ ...value, lastAcceptedClock: Object.freeze({ ...(value.lastAcceptedClock as object), wallTimeMs: 0 }) });
    return Object.freeze({ ...envelope, value: changed, valueDigest: digest(JSON.stringify(changed)) });
  }
  if (kind === 5) return Object.freeze({ ...envelope, ownerDigest: digest("wrong-owner") });
  return Object.freeze({ ...envelope, codecVersion: 2 });
}

async function runRelationMutants(row: FixtureCase): Promise<void> {
  const base = makeHarness();
  const first = await prepare(base, row.id);
  await prepareAttempt(base, first.committedOperationRef, row.id);
  await observeFinalById(row, base, first.committedOperationRef.id);
  for (let index = 0; index < 7; index += 1) {
    if (index === 3) {
      const control = makeHarness();
      const controlPrepared = await prepare(control, `${row.id}-retained-control`);
      const controlAttempted = await prepareAttempt(control, controlPrepared.committedOperationRef, `${row.id}-retained-control`);
      const controlGuard = await control.repository.openMutation(controlPrepared.committedOperationRef.id);
      const controlCurrent = controlGuard.current;
      if (!controlCurrent || !controlAttempted.changedAttemptRef) throw new Error("missing retained control aggregate");

      const guard = await base.repository.openMutation(first.committedOperationRef.id);
      const current = guard.current;
      if (!current) throw new Error("missing retained-fact aggregate");
      const facts = current.record.commandFacts;
      const oldFact = facts[0];
      if (!oldFact) throw new Error("missing retained old fact");
      const acceptedClock = Object.freeze({
        wallTimeMs: current.record.lastAcceptedClock.wallTimeMs + 1,
        monotonicMs: current.record.lastAcceptedClock.monotonicMs + 1,
        clockFingerprint: current.record.lastAcceptedClock.clockFingerprint,
      });
      const currentAttempt = current.record.operation.attempts.at(-1);
      if (!currentAttempt) throw new Error("missing retained attempt");
      const transition = transitionOperation({
        record: current.record.operation,
        command: Object.freeze({
          kind: "mark-dispatched",
          operationRef: current.record.operation.ref,
          attemptRef: Object.freeze({ kind: "attempt", id: currentAttempt.id, revision: currentAttempt.revision }),
          dispatchFingerprint: digest(`${row.id}:retained-dispatch`),
          nowMs: acceptedClock.wallTimeMs,
        }),
      });
      if (transition.status !== "ok") throw new Error("invalid retained transition postimage");
      if (!transition.value.changedAttemptRef) throw new Error("missing retained changed attempt");
      const afterRef = transition.value.after.ref;
      const newFact = Object.freeze({
        schemaVersion: 1 as const,
        commandId: digest(`${row.id}:retained-new-command`),
        commandFingerprint: digest(`${row.id}:retained-new-fingerprint`),
        kind: "mark-dispatched" as const,
        acceptedClock,
        committedOperationRef: afterRef,
        changedAttemptRef: transition.value.changedAttemptRef,
      });
      const validPostimage = Object.freeze({
        schemaVersion: 1 as const,
        operation: transition.value.after,
        lastAcceptedClock: acceptedClock,
        commandFacts: Object.freeze([...facts, newFact]),
      });
      const controlAttempt = controlCurrent.record.operation.attempts.at(-1);
      if (!controlAttempt) throw new Error("missing control attempt");
      const controlClock = Object.freeze({
        wallTimeMs: controlCurrent.record.lastAcceptedClock.wallTimeMs + 1,
        monotonicMs: controlCurrent.record.lastAcceptedClock.monotonicMs + 1,
        clockFingerprint: controlCurrent.record.lastAcceptedClock.clockFingerprint,
      });
      const controlTransition = transitionOperation({
        record: controlCurrent.record.operation,
        command: Object.freeze({
          kind: "mark-dispatched",
          operationRef: controlCurrent.record.operation.ref,
          attemptRef: controlAttempted.changedAttemptRef,
          dispatchFingerprint: digest(`${row.id}:retained-control-dispatch`),
          nowMs: controlClock.wallTimeMs,
        }),
      });
      if (controlTransition.status !== "ok") throw new Error("invalid retained control transition");
      if (!controlTransition.value.changedAttemptRef) throw new Error("missing control changed attempt");
      const controlFact = Object.freeze({
        schemaVersion: 1 as const,
        commandId: digest(`${row.id}:retained-control-command`),
        commandFingerprint: digest(`${row.id}:retained-control-fingerprint`),
        kind: "mark-dispatched" as const,
        acceptedClock: controlClock,
        committedOperationRef: controlTransition.value.after.ref,
        changedAttemptRef: controlTransition.value.changedAttemptRef,
      });
      const controlCommitted = await controlGuard.commit(Object.freeze({
        schemaVersion: 1 as const,
        operation: controlTransition.value.after,
        lastAcceptedClock: controlClock,
        commandFacts: Object.freeze([...controlCurrent.record.commandFacts, controlFact]),
      }));
      expect(controlCommitted.record.operation.ref.revision).toBe(3);
      await controlGuard.close();

      const changedRecord = Object.freeze({
        ...validPostimage,
        commandFacts: Object.freeze([
          Object.freeze({ ...oldFact, commandFingerprint: digest(`${row.id}:rewritten-old-fact`) }),
          ...facts.slice(1),
          newFact,
        ]),
      });
      const error = await captureError(() => guard.commit(changedRecord));
      expectCode(error, "STORAGE_CORRUPT");
      await guard.close();
      continue;
    }
    const candidate = makeSharedHarness(base, {});
    const mutantRepository = createOperationRepository({
      runtimeIdentity: base.runtimeIdentity,
      atomicStore: Object.freeze({
        get: async <T extends CanonicalStoreData>(input: StoreGet<T>) => mutateEnvelope(await base.atomicStore.get(input), index) as StoredEnvelope<T> | null,
        list: <T extends CanonicalStoreData>(input: StoreList<T>) => base.atomicStore.list(input),
        commit: <T extends CanonicalStoreData>(input: StoreCommit<T>) => base.atomicStore.commit(input),
      }),
      leaseStore: candidate.leaseStore,
    });
    const error = await captureError(() => mutantRepository.get(operationId(row.id)));
    expectCode(error, expectedString(row, "code"));
  }
  const receiptHarness = makeHarness({ mutateCommitReceipt: (value) => Object.freeze({ ...value, revision: value.revision + 1 }) });
  const receiptError = await captureError(() => prepare(receiptHarness, `${row.id}-receipt`));
  expectCode(receiptError, expectedString(row, "code"));
  expect(expectedNumber(row, "mutantsKilled")).toBe(8);

  const revoked = Proxy.revocable(Object.freeze([]), {});
  revoked.revoke();
  const proxyRepository = createOperationRepository({
    runtimeIdentity: base.runtimeIdentity,
    atomicStore: Object.freeze({
      get: async <T extends CanonicalStoreData>(input: StoreGet<T>) => {
        const envelope = await base.atomicStore.get(input);
        if (!envelope) return null;
        return Object.freeze({
          ...envelope,
          value: Object.freeze({ ...(envelope.value as object), commandFacts: revoked.proxy }),
        }) as StoredEnvelope<T>;
      },
      list: <T extends CanonicalStoreData>(input: StoreList<T>) => base.atomicStore.list(input),
      commit: <T extends CanonicalStoreData>(input: StoreCommit<T>) => base.atomicStore.commit(input),
    }),
    leaseStore: base.leaseStore,
  });
  const proxyError = await captureError(() => proxyRepository.get(operationId(row.id)));
  expectCode(proxyError, "STORAGE_CORRUPT");

  const eventHarness = makeHarness();
  const eventSeed = await seedDispatched(eventHarness, `${row.id}-event-relation`);
  await settle(
    eventHarness,
    eventSeed.dispatched.committedOperationRef,
    eventSeed.dispatched.changedAttemptRef as ExactRef<"attempt">,
    `${row.id}-event-relation`,
  );
  const payloadMutants: readonly Readonly<{ key: string; value: unknown }>[] = Object.freeze([
    Object.freeze({ key: "commandKind", value: "mark-unknown" }),
    Object.freeze({ key: "commandPayloadDigest", value: digest("mutated-command-payload") }),
    Object.freeze({ key: "operationKind", value: "effect" }),
    Object.freeze({ key: "operationRevision", value: 3 }),
    Object.freeze({ key: "operationState", value: "running" }),
    Object.freeze({ key: "attemptRevision", value: 2 }),
  ]);
  for (const mutant of payloadMutants) {
    const mutantRepository = createOperationRepository({
      runtimeIdentity: eventHarness.runtimeIdentity,
      atomicStore: Object.freeze({
        get: async <T extends CanonicalStoreData>(input: StoreGet<T>) => {
          const envelope = await eventHarness.atomicStore.get(input);
          if (!envelope) return null;
          const typed = envelope as unknown as StoredEnvelope<OperationStoredRecordV1>;
          const facts = typed.value.commandFacts;
          const lastFact = facts.at(-1);
          const intent = lastFact?.eventIntent;
          if (!lastFact || !intent || typeof intent.safePayload !== "object" || intent.safePayload === null) {
            throw new Error("missing event relation postimage");
          }
          const changedPayload = Object.freeze({
            ...(intent.safePayload as Readonly<Record<string, unknown>>),
            [mutant.key]: mutant.value,
          });
          const changedFact = Object.freeze({
            ...lastFact,
            eventIntent: Object.freeze({ ...intent, safePayload: changedPayload }),
          });
          const changedRecord = Object.freeze({
            ...typed.value,
            commandFacts: Object.freeze([...facts.slice(0, -1), changedFact]),
          });
          return Object.freeze({
            ...typed,
            value: changedRecord,
            valueDigest: digest(JSON.stringify(changedRecord)),
          }) as unknown as StoredEnvelope<T>;
        },
        list: <T extends CanonicalStoreData>(input: StoreList<T>) => eventHarness.atomicStore.list(input),
        commit: <T extends CanonicalStoreData>(input: StoreCommit<T>) => eventHarness.atomicStore.commit(input),
      }),
      leaseStore: eventHarness.leaseStore,
    });
    const error = await captureError(() => mutantRepository.get(eventSeed.dispatched.committedOperationRef.id));
    expectCode(error, "STORAGE_CORRUPT");
  }
}

function assertFixture(): void {
  expect(keys(FIXTURE)).toEqual(["schemaVersion", "contractVersion", "aggregate", "cases"]);
  expect(FIXTURE.schemaVersion).toBe(1);
  expect(FIXTURE.contractVersion).toBe("1.0.0-rc.10");
  expect(keys(FIXTURE.aggregate)).toEqual(["kind", "codecId", "codecVersion", "leaseTtlMs", "maxEncodedBytes", "maxCommandFacts"]);
  expect(FIXTURE.aggregate).toEqual({
    kind: "operation.aggregate", codecId: "prologue.operation.aggregate", codecVersion: 1,
    leaseTtlMs: 30_000, maxEncodedBytes: 1_048_576, maxCommandFacts: 258,
  });
  expect(FIXTURE.cases).toHaveLength(24);
  const ids = FIXTURE.cases.map((row) => row.id);
  expect(new Set(ids).size).toBe(24);
  expect(ids).toEqual([...ids].sort());
  const categories = new Set(["command", "concurrency", "idempotency", "query", "recovery", "security"]);
  const scheduleSteps = new Set(["open", "read", "clock", "domain", "commit", "response_lost", "release", "restart", "query", "return"]);
  for (const row of FIXTURE.cases) {
    expect(keys(row)).toEqual(["id", "category", "initial", "command", "schedule", "expected"]);
    expect(categories.has(row.category)).toBe(true);
    expect(typeof row.initial).toBe("object");
    expect(typeof row.command).toBe("object");
    expect(typeof row.expected).toBe("object");
    expect(row.schedule.length).toBeGreaterThan(0);
    expect(row.schedule.every((step) => scheduleSteps.has(step))).toBe(true);
    expect(expectedNumber(row, "clockCalls")).toBeGreaterThanOrEqual(0);
    expect(expectedNumber(row, "domainCalls")).toBeGreaterThanOrEqual(0);
    expect(expectedNumber(row, "atomicCalls")).toBeGreaterThanOrEqual(0);
    expect(expectedNumber(row, "journalCalls")).toBe(0);
    expect(expectedNumber(row, "externalCalls")).toBe(0);
    const expectedOperationRef = row.expected.operationRef;
    const expectedAggregateRef = row.expected.aggregateRef;
    const expectedValueDigest = row.expected.valueDigest;
    const expectedFinalAggregate = row.expected.finalAggregate;
    expect(keys(expectedOperationRef as object)).toEqual(["kind", "id", "revision"]);
    expect(keys(expectedAggregateRef as object)).toEqual(["kind", "id", "revision"]);
    expect(expectedValueDigest).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(keys(expectedFinalAggregate as object)).toEqual(["state", "revision", "factCount"]);
  }
}

assertFixture();

describe("CTR-ITEM-04-002 operation application service", () => {
  for (const [index, row] of FIXTURE.cases.entries()) {
    it(
      `[CASE-${String(index + 1).padStart(2, "0")}] ${row.id}`,
      async () => runFixtureCase(row),
      row.id === "SEC-02-LIMIT-REDACTION" ? 45_000 : 5_000,
    );
  }

  for (const [index, descriptorCase] of DESCRIPTOR_CASES.entries()) {
    it(`[CASE-${String(index + 25).padStart(2, "0")}] ${descriptorCase}`, async () => {
      const harness = makeHarness();
      const base = {
        kind: "model_call" as const,
        sessionRef: SESSION_REF,
        operationId: operationId(descriptorCase),
        inputFingerprint: digest(`${descriptorCase}:input`),
        idempotencyKey: `${descriptorCase}:prepare`,
      };
      if (descriptorCase === "deep-freeze") {
        const result = await harness.service.prepare(base);
        expect(Object.isFrozen(result)).toBe(true);
        expect(Object.isFrozen(result.operation)).toBe(true);
        expect(Object.isFrozen(result.operation.ref)).toBe(true);
        expect(Object.isFrozen(result.operation.attemptRefs)).toBe(true);
        return;
      }
      if (descriptorCase === "caller-mutation-negative-zero-bigint") {
        const mutable: {
          kind: "model_call";
          sessionRef: { kind: "session"; id: string; revision: number };
          operationId: string;
          inputFingerprint: `sha256:${string}`;
          idempotencyKey: string;
        } = { ...base, sessionRef: { ...SESSION_REF } };
        const pending = harness.service.prepare(mutable);
        mutable.sessionRef.id = "caller-mutated";
        const result = await pending;
        expect(result.operation.sessionRef).toEqual(SESSION_REF);
        const negativeZero = await captureError(() => harness.service.get({ kind: "operation", id: base.operationId, revision: -0 }));
        expectCode(negativeZero, "OPERATION_INVALID");
        const uncheckedGet = harness.service.get as (input: unknown) => Promise<unknown>;
        const bigint = await captureError(() => uncheckedGet({ kind: "operation", id: base.operationId, revision: 1n }));
        expectCode(bigint, "OPERATION_INVALID");
        return;
      }
      let getterCalls = 0;
      let candidate: unknown;
      if (descriptorCase === "missing") candidate = { ...base, idempotencyKey: undefined };
      if (descriptorCase === "extra") candidate = { ...base, extra: true };
      if (descriptorCase === "symbol") candidate = { ...base, [Symbol("hostile")]: true };
      if (descriptorCase === "inherited") candidate = Object.assign(Object.create({ inherited: true }), base);
      if (descriptorCase === "accessor-getter-zero") {
        candidate = { ...base };
        Object.defineProperty(candidate, "idempotencyKey", { enumerable: true, get: () => { getterCalls += 1; return base.idempotencyKey; } });
      }
      if (descriptorCase === "throwing-proxy") candidate = new Proxy(base, { getPrototypeOf: () => { throw new Error("proxy trap"); } });
      const error = await captureError(() => harness.service.prepare(candidate as Parameters<OperationApplicationService["prepare"]>[0]));
      expectCode(error, "OPERATION_INVALID");
      expect(harness.counts()).toEqual({ atomicCalls: 0, clockCalls: 0, leaseCalls: 0 });
      if (descriptorCase === "accessor-getter-zero") expect(getterCalls).toBe(0);
      if (descriptorCase === "throwing-proxy") {
        const revoked = Proxy.revocable(["model_call"], {});
        revoked.revoke();
        const uncheckedList = harness.service.list as (input: unknown) => Promise<unknown>;
        const listError = await captureError(() => uncheckedList({ limit: 1, kinds: revoked.proxy }));
        expectCode(listError, "OPERATION_INVALID");
        expect(harness.counts()).toEqual({ atomicCalls: 0, clockCalls: 0, leaseCalls: 0 });
        expect(harness.commitCalls()).toBe(0);
      }
    });
  }
});
