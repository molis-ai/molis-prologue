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
  type FailAttemptPreparationInput,
  type FailProductFunctionPreparationInput,
  type InspectRetryableAttemptFailureInput,
  type OperationApplicationService,
  type OperationMutationReceipt,
  type OperationTerminalProjection,
  type RetryableAttemptFailureProjection,
} from "../../src/session/core/application/operation-service.js";
import type {
  OperationRepository,
  OperationStoredEnvelope,
} from "../../src/session/core/ports/operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-127";
  contractVersion: 1;
  designRevision: 4;
  projectionVersion: 1;
  terminalProjectionVersion: 1;
  legalPairs: readonly Readonly<{ id: string; retryEligible: boolean; final: boolean }>[];
  illegalPairs: readonly Readonly<{ id: string; retryEligible: boolean; final: boolean }>[];
  productFunctionCodes: readonly string[];
  genericFinalErrorCode: string;
  genericRetryErrorCode: string;
  causeRef: string;
  causeRefDrift: string;
  replayKeyOrder: Readonly<{
    attemptBoundCauseAbsent: readonly string[];
    attemptBoundCausePresent: readonly string[];
    zeroAttemptCauseAbsent: readonly string[];
    zeroAttemptCausePresent: readonly string[];
  }>;
  hiddenFlagKeys: readonly string[];
  retryProjectionKeys: readonly string[];
  inspectInputKeys: readonly string[];
  genericInputRequiredKeys: readonly string[];
  genericInputOptionalKeys: readonly string[];
  legacyPayloadKeys: readonly string[];
  causePayloadKeys: readonly string[];
  retryPayloadKeys: readonly string[];
  closedErrors: readonly string[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-04/operation-preparation-retry.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SERVICE_SOURCE = readFileSync(
  new URL("../../src/session/core/application/operation-service.ts", import.meta.url),
  "utf8",
);
const AGGREGATE_SOURCE = readFileSync(
  new URL("../../src/session/core/domain/operation-aggregate.ts", import.meta.url),
  "utf8",
);
const REPOSITORY_SOURCE = readFileSync(
  new URL("../../src/session/core/ports/operation-repository.ts", import.meta.url),
  "utf8",
);
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session-prep-retry-127", revision: 1 });
const TEXT_ENCODER = new TextEncoder();

type Counts = Readonly<{
  repoGets: number;
  repoLists: number;
  repoMutations: number;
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
  reopen(suffix: string): Harness;
  serviceFor(repository: OperationRepository, suffix: string): OperationApplicationService;
}>;

function digest(label: string | Uint8Array): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(label).digest("hex")}`;
}

function createHarness(label = "initial"): Harness {
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner-prep-retry-127",
    runtimeInstanceId: `runtime-prep-retry-127-${label}`,
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner-prep-retry-127",
    }),
  });
  let leaseTime = 1_000;
  let operationTime = 2_000;
  let repoGets = 0;
  let repoLists = 0;
  let repoMutations = 0;
  let gets = 0;
  let lists = 0;
  let commits = 0;
  let clocks = 0;
  let leases = 0;
  let external = 0;
  let loseCommit = false;
  const leaseKernel = createLeaseStoreKernel({
    clock: Object.freeze({
      now: () => {
        leaseTime += 1;
        return Object.freeze({
          wallTimeMs: leaseTime,
          monotonicMs: leaseTime,
          clockFingerprint: "clock-lease-prep-retry-127",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("prep-retry-127-cursor"),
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
  const effects = Object.freeze({
    sampleClock: () => {
      clocks += 1;
      operationTime += 1;
      return Object.freeze({
        wallTimeMs: operationTime,
        monotonicMs: operationTime,
        clockFingerprint: "clock-operation-prep-retry-127",
      });
    },
  });
  const wrapRepository = (inner: OperationRepository): OperationRepository => Object.freeze({
    get: async (operationId: string) => {
      repoGets += 1;
      return inner.get(operationId);
    },
    list: async (input: Parameters<OperationRepository["list"]>[0]) => {
      repoLists += 1;
      return inner.list(input);
    },
    openMutation: async (operationId: string) => {
      repoMutations += 1;
      return inner.openMutation(operationId);
    },
  });
  const serviceFor = (repository: OperationRepository, suffix: string): OperationApplicationService =>
    createOperationApplicationService({
      runtimeIdentity: Object.freeze({ ...runtimeIdentity, runtimeInstanceId: `runtime-prep-retry-127-${suffix}` }),
      repository,
      effects,
    });
  const innerRepository = createOperationRepository({ runtimeIdentity, atomicStore, leaseStore });
  const repository = wrapRepository(innerRepository);
  const service = serviceFor(repository, label);
  const snapshot = (): Counts => Object.freeze({
    repoGets, repoLists, repoMutations, gets, lists, commits, clocks, leases, external,
  });
  return Object.freeze({
    service,
    repository,
    runtimeIdentity,
    counts: snapshot,
    reset: () => {
      repoGets = 0;
      repoLists = 0;
      repoMutations = 0;
      gets = 0;
      lists = 0;
      commits = 0;
      clocks = 0;
      leases = 0;
      external = 0;
    },
    loseNextCommit: () => {
      loseCommit = true;
    },
    reopen: (suffix: string) => {
      const reopenedInner = createOperationRepository({
        runtimeIdentity: Object.freeze({ ...runtimeIdentity, runtimeInstanceId: `runtime-prep-retry-127-${suffix}` }),
        atomicStore,
        leaseStore,
      });
      const reopened = wrapRepository(reopenedInner);
      return Object.freeze({
        service: serviceFor(reopened, suffix),
        repository: reopened,
        runtimeIdentity,
        counts: snapshot,
        reset: () => {
          repoGets = 0;
          repoLists = 0;
          repoMutations = 0;
          gets = 0;
          lists = 0;
          commits = 0;
          clocks = 0;
          leases = 0;
          external = 0;
        },
        loseNextCommit: () => {
          loseCommit = true;
        },
        reopen: (next: string) => createHarness(next),
        serviceFor,
      });
    },
    serviceFor,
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

function expectCode(error: unknown, code: string): void {
  expect(error).toMatchObject({ code });
}

function emptyEvidence(value: {
  usageReceiptRefs: readonly unknown[];
  usageReceiptDigests: readonly unknown[];
  resultResourceRefs: readonly unknown[];
}): void {
  expect(value.usageReceiptRefs).toEqual([]);
  expect(value.usageReceiptDigests).toEqual([]);
  expect(value.resultResourceRefs).toEqual([]);
}

function ownKeys(value: object): readonly string[] {
  return Reflect.ownKeys(value).filter((key): key is string => typeof key === "string");
}

function commandFingerprintOracle(
  namespaceDigest: `sha256:${string}`,
  binding: Readonly<{
    kind: string;
    operationId: string;
    operationRevision: number;
    targetOperationId: string | null;
    attemptId: string | null;
    attemptRevision: number | null;
    payload: object;
  }>,
): `sha256:${string}` {
  const canonicalJson = JSON.stringify({
    schemaVersion: 1,
    ownerNamespaceDigest: namespaceDigest,
    commandKind: binding.kind,
    operationId: binding.operationId,
    operationRevision: binding.operationRevision,
    targetOperationId: binding.targetOperationId,
    attemptId: binding.attemptId,
    attemptRevision: binding.attemptRevision,
    payload: binding.payload,
  });
  return digest(TEXT_ENCODER.encode(`prologue-operation-command-v1\0${canonicalJson}`));
}

function consumerSafeRetryFingerprint(projection: RetryableAttemptFailureProjection): `sha256:${string}` {
  return digest(
    `fx-item-04-127-consumer-retry-v1\0${projection.operationRef.id}\0${String(projection.operationRef.revision)}\0${projection.attemptRef.id}\0${String(projection.attemptRef.revision)}\0${projection.errorCode}\0${projection.terminalFingerprint}`,
  );
}

async function seedPrepared(
  harness: Harness,
  label: string,
  kind: "model_call" | "product_function" = "model_call",
): Promise<Readonly<{
  operation: OperationMutationReceipt;
  attempt: OperationMutationReceipt;
}>> {
  const operation = await harness.service.prepare({
    kind,
    sessionRef: SESSION_REF,
    operationId: `operation-${label}`,
    inputFingerprint: digest(`${label}:input`),
    idempotencyKey: `${label}:prepare`,
  });
  const attempt = await harness.service.prepareAttempt({
    operationRef: operation.committedOperationRef,
    attemptId: `attempt-${label}`,
    idempotencyKey: `${label}:attempt`,
  });
  if (!attempt.changedAttemptRef) throw new Error("missing prepared attempt");
  return Object.freeze({ operation, attempt });
}

function failInput(
  seeded: Awaited<ReturnType<typeof seedPrepared>>,
  label: string,
  flags: Readonly<{ retryEligible: boolean; final: boolean }>,
  extra: Readonly<{ errorCode?: string; causeRef?: string; terminalFingerprint?: `sha256:${string}`; idempotencyKey?: string }> = {},
): FailAttemptPreparationInput {
  const input: FailAttemptPreparationInput = Object.freeze({
    operationRef: seeded.attempt.committedOperationRef,
    attemptRef: seeded.attempt.changedAttemptRef as ExactRef<"attempt">,
    errorCode: extra.errorCode ?? (flags.final ? FIXTURE.genericFinalErrorCode : FIXTURE.genericRetryErrorCode),
    retryEligible: flags.retryEligible,
    final: flags.final,
    terminalFingerprint: extra.terminalFingerprint ?? digest(`${label}:terminal`),
    idempotencyKey: extra.idempotencyKey ?? `${label}:fail`,
    ...(extra.causeRef !== undefined ? { causeRef: extra.causeRef } : {}),
  });
  return input;
}

function inspectInput(operationRef: ExactRef<"operation">): InspectRetryableAttemptFailureInput {
  return Object.freeze({ schemaVersion: 1 as const, operationRef });
}

function assertDeepFrozenProjection(projection: RetryableAttemptFailureProjection): void {
  expect(Object.isFrozen(projection)).toBe(true);
  expect(Object.isFrozen(projection.operationRef)).toBe(true);
  expect(Object.isFrozen(projection.attemptRef)).toBe(true);
  expect(Object.isFrozen(projection.usageReceiptRefs)).toBe(true);
  expect(Object.isFrozen(projection.usageReceiptDigests)).toBe(true);
  expect(Object.isFrozen(projection.resultResourceRefs)).toBe(true);
}

function assertRetryProjection(
  actual: RetryableAttemptFailureProjection,
  expected: Readonly<{
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    errorCode: string;
    terminalFingerprint: `sha256:${string}`;
  }>,
): void {
  expect(ownKeys(actual)).toEqual([...FIXTURE.retryProjectionKeys]);
  expect(actual.operationRef).toEqual(expected.operationRef);
  expect(actual.attemptRef).toEqual(expected.attemptRef);
  expect(actual.errorCode).toBe(expected.errorCode);
  expect(actual.terminalFingerprint).toBe(expected.terminalFingerprint);
  expect(actual.retryEligible).toBe(true);
  expect(actual.final).toBe(false);
  emptyEvidence(actual);
  assertDeepFrozenProjection(actual);
}

function changedLastAttempt(
  operation: OperationStoredEnvelope["record"]["operation"],
  mutate: (attempt: OperationStoredEnvelope["record"]["operation"]["attempts"][number]) => object,
): object {
  const attempts = [...operation.attempts];
  const last = attempts.at(-1);
  if (!last) throw new Error("missing attempt");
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
      throw new Error("inspect must not list");
    },
    openMutation: async () => {
      mutations += 1;
      throw new Error("inspect must not mutate");
    },
  });
  return Object.freeze({ repository, counts: () => Object.freeze({ gets, lists, mutations }) });
}

describe("WO-ITEM-04-034 generic prepared-Attempt failure and retry projection", () => {
  it("fixture root, versions, closed pairs, and exact key-order oracles", () => {
    expect(ownKeys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "designRevision",
      "projectionVersion",
      "terminalProjectionVersion",
      "legalPairs",
      "illegalPairs",
      "productFunctionCodes",
      "genericFinalErrorCode",
      "genericRetryErrorCode",
      "causeRef",
      "causeRefDrift",
      "replayKeyOrder",
      "hiddenFlagKeys",
      "retryProjectionKeys",
      "inspectInputKeys",
      "genericInputRequiredKeys",
      "genericInputOptionalKeys",
      "legacyPayloadKeys",
      "causePayloadKeys",
      "retryPayloadKeys",
      "closedErrors",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-127");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.designRevision).toBe(4);
    expect(FIXTURE.projectionVersion).toBe(1);
    expect(FIXTURE.terminalProjectionVersion).toBe(1);
    expect(FIXTURE.legalPairs).toEqual([
      { id: "final", retryEligible: false, final: true },
      { id: "retry", retryEligible: true, final: false },
    ]);
    expect(FIXTURE.illegalPairs).toEqual([
      { id: "both-true", retryEligible: true, final: true },
      { id: "both-false", retryEligible: false, final: false },
    ]);
    expect(FIXTURE.productFunctionCodes).toHaveLength(7);
    expect(FIXTURE.replayKeyOrder.attemptBoundCauseAbsent).toEqual([
      "state", "operationRef", "attemptRef", "terminalFingerprint", "errorCode",
      "usageReceiptRefs", "usageReceiptDigests", "resultResourceRefs",
    ]);
    expect(FIXTURE.replayKeyOrder.zeroAttemptCauseAbsent).toEqual([
      "state", "operationRef", "terminalFingerprint", "errorCode",
      "usageReceiptRefs", "usageReceiptDigests", "resultResourceRefs",
    ]);
    expect(FIXTURE.hiddenFlagKeys).toEqual(["retryEligible", "final"]);
    expect(FIXTURE.closedErrors).toEqual([
      "OPERATION_INVALID", "OPERATION_NOT_FOUND", "ATTEMPT_NOT_FOUND", "REVISION_CONFLICT",
      "INVALID_TRANSITION", "IDEMPOTENCY_CONFLICT", "RECONCILIATION_REQUIRED", "STORAGE_CORRUPT",
    ]);
  });

  it("generic final/retry legal pairs write expected Operation/Attempt/terminal/fact state", async () => {
    const finalHarness = createHarness("final");
    const finalSeeded = await seedPrepared(finalHarness, "generic-final");
    const finalInput = failInput(finalSeeded, "generic-final", { retryEligible: false, final: true });
    finalHarness.reset();
    const finalReceipt = await finalHarness.service.failAttemptPreparation(finalInput);
    const finalStored = await finalHarness.repository.get(finalReceipt.committedOperationRef.id);
    expect(finalReceipt.disposition).toBe("applied");
    expect(finalReceipt.commandKind).toBe("fail-preparation");
    expect(finalReceipt.operation.state).toBe("failed");
    expect(finalReceipt.committedOperationRef.revision).toBe(3);
    expect(finalReceipt.changedAttemptRef).toEqual({
      kind: "attempt",
      id: finalInput.attemptRef.id,
      revision: 2,
    });
    expect(finalStored?.record.operation.state).toBe("failed");
    expect(finalStored?.record.operation.ref.revision).toBe(3);
    expect(finalStored?.record.operation.terminal).toEqual({
      kind: "failed",
      terminalFingerprint: finalInput.terminalFingerprint,
      errorCode: FIXTURE.genericFinalErrorCode,
      retryEligible: false,
    });
    expect(finalStored?.record.operation.attempts[0]?.state).toBe("failed");
    expect(finalStored?.record.operation.attempts[0]?.revision).toBe(2);
    expect(finalStored?.record.operation.attempts[0]?.terminal).toEqual({
      kind: "failed",
      terminalFingerprint: finalInput.terminalFingerprint,
      errorCode: FIXTURE.genericFinalErrorCode,
      retryEligible: false,
    });
    emptyEvidence(finalStored?.record.operation.attempts[0] as NonNullable<typeof finalStored>["record"]["operation"]["attempts"][number]);
    expect(finalStored?.record.commandFacts.map((fact) => fact.kind)).toEqual([
      "prepare-operation",
      "prepare-attempt",
      "fail-preparation",
    ]);
    const finalOracle = commandFingerprintOracle(finalHarness.runtimeIdentity.namespaceDigest, {
      kind: "fail-preparation",
      operationId: finalInput.operationRef.id,
      operationRevision: 2,
      targetOperationId: null,
      attemptId: finalInput.attemptRef.id,
      attemptRevision: 1,
      payload: Object.freeze({
        terminalFingerprint: finalInput.terminalFingerprint,
        errorCode: FIXTURE.genericFinalErrorCode,
      }),
    });
    expect(finalReceipt.commandFingerprint).toBe(finalOracle);
    expect(ownKeys({
      terminalFingerprint: finalInput.terminalFingerprint,
      errorCode: FIXTURE.genericFinalErrorCode,
    })).toEqual([...FIXTURE.legacyPayloadKeys]);
    expect(finalHarness.counts().commits).toBe(1);
    expect(finalHarness.counts().clocks).toBe(1);

    const causeHarness = createHarness("final-cause");
    const causeSeeded = await seedPrepared(causeHarness, "generic-final-cause");
    const causeInput = failInput(causeSeeded, "generic-final-cause", { retryEligible: false, final: true }, {
      causeRef: FIXTURE.causeRef,
    });
    const causeReceipt = await causeHarness.service.failAttemptPreparation(causeInput);
    const causeStored = await causeHarness.repository.get(causeReceipt.committedOperationRef.id);
    expect(causeStored?.record.operation.terminal).toEqual({
      kind: "failed",
      terminalFingerprint: causeInput.terminalFingerprint,
      errorCode: FIXTURE.genericFinalErrorCode,
      causeRef: FIXTURE.causeRef,
      retryEligible: false,
    });
    expect(causeStored?.record.operation.attempts[0]?.terminal).toEqual({
      kind: "failed",
      terminalFingerprint: causeInput.terminalFingerprint,
      errorCode: FIXTURE.genericFinalErrorCode,
      causeRef: FIXTURE.causeRef,
      retryEligible: false,
    });
    expect(causeReceipt.commandFingerprint).toBe(commandFingerprintOracle(causeHarness.runtimeIdentity.namespaceDigest, {
      kind: "fail-preparation",
      operationId: causeInput.operationRef.id,
      operationRevision: 2,
      targetOperationId: null,
      attemptId: causeInput.attemptRef.id,
      attemptRevision: 1,
      payload: Object.freeze({
        terminalFingerprint: causeInput.terminalFingerprint,
        errorCode: FIXTURE.genericFinalErrorCode,
        causeRef: FIXTURE.causeRef,
      }),
    }));
    expect(ownKeys({
      terminalFingerprint: causeInput.terminalFingerprint,
      errorCode: FIXTURE.genericFinalErrorCode,
      causeRef: FIXTURE.causeRef,
    })).toEqual([...FIXTURE.causePayloadKeys]);

    const retryHarness = createHarness("retry");
    const retrySeeded = await seedPrepared(retryHarness, "generic-retry");
    const retryInput = failInput(retrySeeded, "generic-retry", { retryEligible: true, final: false });
    retryHarness.reset();
    const retryReceipt = await retryHarness.service.failAttemptPreparation(retryInput);
    const retryStored = await retryHarness.repository.get(retryReceipt.committedOperationRef.id);
    expect(retryReceipt.disposition).toBe("applied");
    expect(retryReceipt.operation.state).toBe("running");
    expect(retryReceipt.committedOperationRef.revision).toBe(3);
    expect(retryStored?.record.operation.state).toBe("running");
    expect(retryStored?.record.operation.terminal).toBeUndefined();
    expect(Object.hasOwn(retryStored?.record.operation ?? {}, "terminal")).toBe(false);
    expect(retryStored?.record.operation.attempts[0]?.state).toBe("failed");
    expect(retryStored?.record.operation.attempts[0]?.terminal).toEqual({
      kind: "failed",
      terminalFingerprint: retryInput.terminalFingerprint,
      errorCode: FIXTURE.genericRetryErrorCode,
      retryEligible: true,
    });
    emptyEvidence(retryStored?.record.operation.attempts[0] as NonNullable<typeof retryStored>["record"]["operation"]["attempts"][number]);
    expect(retryReceipt.commandFingerprint).toBe(commandFingerprintOracle(retryHarness.runtimeIdentity.namespaceDigest, {
      kind: "fail-preparation",
      operationId: retryInput.operationRef.id,
      operationRevision: 2,
      targetOperationId: null,
      attemptId: retryInput.attemptRef.id,
      attemptRevision: 1,
      payload: Object.freeze({
        terminalFingerprint: retryInput.terminalFingerprint,
        errorCode: FIXTURE.genericRetryErrorCode,
        retryEligible: true,
        final: false,
      }),
    }));
    expect(ownKeys({
      terminalFingerprint: retryInput.terminalFingerprint,
      errorCode: FIXTURE.genericRetryErrorCode,
      retryEligible: true,
      final: false,
    })).toEqual([...FIXTURE.retryPayloadKeys]);
    expect(retryHarness.counts().commits).toBe(1);
  });

  it("rejects illegal flag pairs, retry cause, own undefined, and bad text before I/O", async () => {
    const harness = createHarness("illegal");
    const seeded = await seedPrepared(harness, "illegal");
    const base = failInput(seeded, "illegal", { retryEligible: false, final: true });
    harness.reset();
    for (const pair of FIXTURE.illegalPairs) {
      const error = await captureError(() => harness.service.failAttemptPreparation({
        ...base,
        retryEligible: pair.retryEligible,
        final: pair.final,
        idempotencyKey: `illegal:${pair.id}`,
      }));
      expectCode(error, "OPERATION_INVALID");
    }
    const retryCause = await captureError(() => harness.service.failAttemptPreparation({
      ...base,
      retryEligible: true,
      final: false,
      causeRef: FIXTURE.causeRef,
      idempotencyKey: "illegal:retry-cause",
    }));
    expectCode(retryCause, "OPERATION_INVALID");
    const ownUndefined = Object.defineProperty({ ...base, idempotencyKey: "illegal:undefined" }, "causeRef", {
      configurable: true,
      enumerable: true,
      value: undefined,
    });
    const undefinedError = await captureError(() =>
      harness.service.failAttemptPreparation(ownUndefined as FailAttemptPreparationInput),
    );
    expectCode(undefinedError, "OPERATION_INVALID");
    const emptyError = await captureError(() => harness.service.failAttemptPreparation({
      ...base,
      errorCode: "",
      idempotencyKey: "illegal:empty-error",
    }));
    expectCode(emptyError, "OPERATION_INVALID");
    const longText = "e".repeat(129);
    const longError = await captureError(() => harness.service.failAttemptPreparation({
      ...base,
      errorCode: longText,
      idempotencyKey: "illegal:long-error",
    }));
    expectCode(longError, "OPERATION_INVALID");
    const longCause = await captureError(() => harness.service.failAttemptPreparation({
      ...base,
      causeRef: "c".repeat(129),
      idempotencyKey: "illegal:long-cause",
    }));
    expectCode(longCause, "OPERATION_INVALID");
    expect(harness.counts()).toMatchObject({
      repoGets: 0,
      repoLists: 0,
      repoMutations: 0,
      commits: 0,
      clocks: 0,
      leases: 0,
    });
  });

  it("Product Function seven codes remain cause-absent legacy final and fingerprint-compatible", async () => {
    for (const errorCode of FIXTURE.productFunctionCodes) {
      const harness = createHarness(`pf-${errorCode}`);
      const seeded = await seedPrepared(harness, `pf-${errorCode}`, "product_function");
      const input: FailProductFunctionPreparationInput = Object.freeze({
        operationRef: seeded.attempt.committedOperationRef,
        attemptRef: seeded.attempt.changedAttemptRef as ExactRef<"attempt">,
        terminalFingerprint: digest(`pf-${errorCode}:terminal`),
        errorCode,
        idempotencyKey: `pf-${errorCode}:fail`,
      });
      const receipt = await harness.service.failProductFunctionPreparation(input);
      const stored = await harness.repository.get(receipt.committedOperationRef.id);
      expect(ownKeys(input)).toEqual([
        "operationRef",
        "attemptRef",
        "terminalFingerprint",
        "errorCode",
        "idempotencyKey",
      ]);
      expect(receipt.commandKind).toBe("fail-preparation");
      expect(receipt.operation.state).toBe("failed");
      expect(stored?.record.operation.terminal).toEqual({
        kind: "failed",
        terminalFingerprint: input.terminalFingerprint,
        errorCode,
        retryEligible: false,
      });
      expect(stored?.record.operation.attempts[0]?.terminal).toEqual({
        kind: "failed",
        terminalFingerprint: input.terminalFingerprint,
        errorCode,
        retryEligible: false,
      });
      expect(Object.hasOwn(stored?.record.operation.terminal ?? {}, "causeRef")).toBe(false);
      const legacy = commandFingerprintOracle(harness.runtimeIdentity.namespaceDigest, {
        kind: "fail-preparation",
        operationId: input.operationRef.id,
        operationRevision: 2,
        targetOperationId: null,
        attemptId: input.attemptRef.id,
        attemptRevision: 1,
        payload: Object.freeze({ terminalFingerprint: input.terminalFingerprint, errorCode }),
      });
      const flagged = commandFingerprintOracle(harness.runtimeIdentity.namespaceDigest, {
        kind: "fail-preparation",
        operationId: input.operationRef.id,
        operationRevision: 2,
        targetOperationId: null,
        attemptId: input.attemptRef.id,
        attemptRevision: 1,
        payload: Object.freeze({
          terminalFingerprint: input.terminalFingerprint,
          errorCode,
          retryEligible: false,
          final: true,
        }),
      });
      expect(receipt.commandFingerprint).toBe(legacy);
      expect(receipt.commandFingerprint).not.toBe(flagged);
      expect(ownKeys({ terminalFingerprint: input.terminalFingerprint, errorCode })).toEqual([...FIXTURE.legacyPayloadKeys]);
      const replayed = await harness.service.replayTerminal(receipt.committedOperationRef);
      expect(ownKeys(replayed)).toEqual([...FIXTURE.replayKeyOrder.attemptBoundCauseAbsent]);
      expect(JSON.stringify(replayed)).toBe(JSON.stringify({
        state: "failed",
        operationRef: receipt.committedOperationRef,
        attemptRef: receipt.changedAttemptRef,
        terminalFingerprint: input.terminalFingerprint,
        errorCode,
        usageReceiptRefs: [],
        usageReceiptDigests: [],
        resultResourceRefs: [],
      }));
      for (const key of FIXTURE.hiddenFlagKeys) {
        expect(Object.hasOwn(replayed, key)).toBe(false);
        expect(key in replayed).toBe(false);
      }
    }
  });

  it("retry inspect is field-equal across same service, fresh service, reopen, loss, and concurrent reads", async () => {
    const harness = createHarness("inspect");
    const seeded = await seedPrepared(harness, "inspect-retry");
    const input = failInput(seeded, "inspect-retry", { retryEligible: true, final: false });
    const failed = await harness.service.failAttemptPreparation(input);
    const inspect = inspectInput(failed.committedOperationRef);
    expect(ownKeys(inspect)).toEqual([...FIXTURE.inspectInputKeys]);
    harness.reset();
    const first = await harness.service.inspectRetryableAttemptFailure(inspect);
    assertRetryProjection(first, {
      operationRef: failed.committedOperationRef,
      attemptRef: failed.changedAttemptRef as ExactRef<"attempt">,
      errorCode: FIXTURE.genericRetryErrorCode,
      terminalFingerprint: input.terminalFingerprint,
    });
    expect(harness.counts()).toEqual({
      repoGets: 1,
      repoLists: 0,
      repoMutations: 0,
      gets: 1,
      lists: 0,
      commits: 0,
      clocks: 0,
      leases: 0,
      external: 0,
    });
    const second = await harness.service.inspectRetryableAttemptFailure(inspect);
    expect(second).toEqual(first);
    expect(second).not.toBe(first);
    expect(second.operationRef).not.toBe(first.operationRef);
    const fresh = harness.serviceFor(harness.repository, "inspect-fresh");
    const third = await fresh.inspectRetryableAttemptFailure(inspect);
    expect(third).toEqual(first);
    const reopened = harness.reopen("inspect-reopen");
    reopened.reset();
    const fourth = await reopened.service.inspectRetryableAttemptFailure(inspect);
    expect(fourth).toEqual(first);
    expect(reopened.counts()).toMatchObject({
      repoGets: 1,
      repoLists: 0,
      repoMutations: 0,
      commits: 0,
      clocks: 0,
      leases: 0,
    });
    const concurrent = await Promise.all(Array.from({ length: 8 }, () =>
      reopened.service.inspectRetryableAttemptFailure(inspect),
    ));
    expect(concurrent.every((row) => JSON.stringify(row) === JSON.stringify(first))).toBe(true);
    for (const row of [first, second, third, fourth, ...concurrent]) assertDeepFrozenProjection(row);
  });

  it("consumer-computed safeRetryFingerprint binds a unique successor and invalidates the old failure", async () => {
    const harness = createHarness("successor");
    const seeded = await seedPrepared(harness, "successor");
    const failed = await harness.service.failAttemptPreparation(
      failInput(seeded, "successor", { retryEligible: true, final: false }),
    );
    const projection = await harness.service.inspectRetryableAttemptFailure(inspectInput(failed.committedOperationRef));
    const safeRetryFingerprint = consumerSafeRetryFingerprint(projection);
    expect(safeRetryFingerprint).not.toBe(projection.terminalFingerprint);
    expect(/^sha256:[a-f0-9]{64}$/u.test(safeRetryFingerprint)).toBe(true);
    const successorCommand = Object.freeze({
      operationRef: projection.operationRef,
      attemptId: "attempt-successor-2",
      idempotencyKey: "successor:attempt-2",
      safeRetryFingerprint,
    });
    harness.loseNextCommit();
    expectCode(
      await captureError(() => harness.service.prepareAttempt(successorCommand)),
      "STORAGE_UNAVAILABLE",
    );
    const first = await harness.service.prepareAttempt(successorCommand);
    expect(first.disposition).toBe("replayed");
    expect(first.operation.state).toBe("running");
    expect(first.changedAttemptRef).toEqual({ kind: "attempt", id: "attempt-successor-2", revision: 1 });
    expect(first.committedOperationRef.revision).toBe(4);
    const stored = await harness.repository.get(first.committedOperationRef.id);
    expect(stored?.record.operation.attempts).toHaveLength(2);
    expect(stored?.record.operation.attempts[1]?.id).toBe("attempt-successor-2");
    expect(stored?.record.operation.attempts[1]?.ordinal).toBe(2);
    expect(stored?.record.operation.attempts[1]?.state).toBe("prepared");
    const replayed = await harness.service.prepareAttempt(successorCommand);
    expect(replayed.disposition).toBe("replayed");
    expect(replayed.committedOperationRef).toEqual(first.committedOperationRef);
    expect(replayed.changedAttemptRef).toEqual(first.changedAttemptRef);
    const after = await harness.repository.get(first.committedOperationRef.id);
    expect(after?.record.operation.attempts).toHaveLength(2);
    expectCode(
      await captureError(() => harness.service.inspectRetryableAttemptFailure(inspectInput(failed.committedOperationRef))),
      "REVISION_CONFLICT",
    );
    expectCode(
      await captureError(() => harness.service.inspectRetryableAttemptFailure(inspectInput(first.committedOperationRef))),
      "INVALID_TRANSITION",
    );
    expectCode(
      await captureError(() => harness.service.failAttemptPreparation({
        operationRef: first.committedOperationRef,
        attemptRef: failed.changedAttemptRef as ExactRef<"attempt">,
        errorCode: FIXTURE.genericRetryErrorCode,
        retryEligible: true,
        final: false,
        terminalFingerprint: digest("successor:old-attempt"),
        idempotencyKey: "successor:old-attempt",
      })),
      "INVALID_TRANSITION",
    );
  });

  it("same-key replay is zero-write; payload/cause/branch drift conflicts without write", async () => {
    const harness = createHarness("idempotent");
    const seeded = await seedPrepared(harness, "idempotent-final");
    const input = failInput(seeded, "idempotent-final", { retryEligible: false, final: true }, {
      causeRef: FIXTURE.causeRef,
    });
    const first = await harness.service.failAttemptPreparation(input);
    harness.reset();
    const replayed = await harness.service.failAttemptPreparation(input);
    expect(replayed.disposition).toBe("replayed");
    expect(replayed.commandFingerprint).toBe(first.commandFingerprint);
    expect(replayed.committedOperationRef).toEqual(first.committedOperationRef);
    expect(harness.counts().commits).toBe(0);
    expect(harness.counts().clocks).toBe(0);
    expectCode(
      await captureError(() => harness.service.failAttemptPreparation({ ...input, errorCode: "DRIFTED_ERROR" })),
      "IDEMPOTENCY_CONFLICT",
    );
    expectCode(
      await captureError(() => harness.service.failAttemptPreparation({
        ...input,
        terminalFingerprint: digest("idempotent-final:drift-fp"),
      })),
      "IDEMPOTENCY_CONFLICT",
    );
    expectCode(
      await captureError(() => harness.service.failAttemptPreparation({
        operationRef: input.operationRef,
        attemptRef: input.attemptRef,
        errorCode: input.errorCode,
        retryEligible: false,
        final: true,
        terminalFingerprint: input.terminalFingerprint,
        idempotencyKey: input.idempotencyKey,
      })),
      "IDEMPOTENCY_CONFLICT",
    );
    expectCode(
      await captureError(() => harness.service.failAttemptPreparation({
        ...input,
        causeRef: FIXTURE.causeRefDrift,
      })),
      "IDEMPOTENCY_CONFLICT",
    );
    expectCode(
      await captureError(() => harness.service.failAttemptPreparation({
        operationRef: input.operationRef,
        attemptRef: input.attemptRef,
        errorCode: input.errorCode,
        retryEligible: true,
        final: false,
        terminalFingerprint: input.terminalFingerprint,
        idempotencyKey: input.idempotencyKey,
      })),
      "IDEMPOTENCY_CONFLICT",
    );
    const after = await harness.repository.get(first.committedOperationRef.id);
    expect(after?.record.operation.ref.revision).toBe(3);
    expect(after?.record.commandFacts).toHaveLength(3);

    const retryHarness = createHarness("idempotent-retry");
    const retrySeeded = await seedPrepared(retryHarness, "idempotent-retry");
    const retryInput = failInput(retrySeeded, "idempotent-retry", { retryEligible: true, final: false });
    const retryFirst = await retryHarness.service.failAttemptPreparation(retryInput);
    retryHarness.reset();
    const retryReplayed = await retryHarness.service.failAttemptPreparation(retryInput);
    expect(retryReplayed.disposition).toBe("replayed");
    expect(retryReplayed.commandFingerprint).toBe(retryFirst.commandFingerprint);
    expect(retryHarness.counts().commits).toBe(0);
    expectCode(
      await captureError(() => retryHarness.service.failAttemptPreparation({
        ...retryInput,
        retryEligible: false,
        final: true,
      })),
      "IDEMPOTENCY_CONFLICT",
    );
    expect(retryHarness.counts().commits).toBe(0);
  });

  it("cross-runtime concurrency has one CAS winner and explicit reread/replay", async () => {
    const harness = createHarness("cas");
    const seeded = await seedPrepared(harness, "cas");
    const left = harness.serviceFor(harness.repository, "cas-left");
    const right = harness.serviceFor(harness.repository, "cas-right");
    const shared = failInput(seeded, "cas-shared", { retryEligible: true, final: false });
    const outcomes = await Promise.allSettled([
      left.failAttemptPreparation(shared),
      right.failAttemptPreparation(shared),
    ]);
    const fulfilled = outcomes.filter((row): row is PromiseFulfilledResult<OperationMutationReceipt> =>
      row.status === "fulfilled",
    );
    expect(fulfilled.length).toBeGreaterThanOrEqual(1);
    const applied = fulfilled.map((row) => row.value).filter((row) => row.disposition === "applied");
    const replayed = fulfilled.map((row) => row.value).filter((row) => row.disposition === "replayed");
    expect(applied.length + replayed.length).toBeGreaterThanOrEqual(1);
    const winner = applied[0] ?? replayed[0];
    if (!winner) throw new Error("missing CAS winner");
    const reread = await harness.service.failAttemptPreparation(shared);
    expect(reread.disposition).toBe("replayed");
    expect(reread.committedOperationRef).toEqual(winner.committedOperationRef);
    const stored = await harness.repository.get(winner.committedOperationRef.id);
    expect(stored?.record.commandFacts.filter((fact) => fact.kind === "fail-preparation")).toHaveLength(1);

    const raceHarness = createHarness("cas-race");
    const raceSeeded = await seedPrepared(raceHarness, "cas-race");
    const raceLeft = raceHarness.serviceFor(raceHarness.repository, "cas-race-left");
    const raceRight = raceHarness.serviceFor(raceHarness.repository, "cas-race-right");
    const leftInput = failInput(raceSeeded, "cas-race-left", { retryEligible: true, final: false });
    const rightInput = failInput(raceSeeded, "cas-race-right", { retryEligible: false, final: true });
    const raced = await Promise.allSettled([
      raceLeft.failAttemptPreparation(leftInput),
      raceRight.failAttemptPreparation(rightInput),
    ]);
    const raceWins = raced.filter((row): row is PromiseFulfilledResult<OperationMutationReceipt> =>
      row.status === "fulfilled" && row.value.disposition === "applied",
    );
    const raceLosses = raced.filter((row) => row.status === "rejected");
    expect(raceWins).toHaveLength(1);
    expect(raceLosses.length + (raced.length - raceWins.length)).toBeGreaterThanOrEqual(1);
    const raceWinner = raceWins[0]?.value;
    if (!raceWinner) throw new Error("missing race winner");
    const raceStored = await raceHarness.repository.get(raceWinner.committedOperationRef.id);
    expect(raceStored?.record.commandFacts.filter((fact) => fact.kind === "fail-preparation")).toHaveLength(1);
  });

  it("1..64 Attempts keep ordinal/revision/fact relation; the 65th writes no Attempt", async () => {
    const harness = createHarness("max64");
    const first = await seedPrepared(harness, "max64");
    let current = first.attempt;
    for (let ordinal = 1; ordinal < 64; ordinal += 1) {
      const failed = await harness.service.failAttemptPreparation({
        operationRef: current.committedOperationRef,
        attemptRef: current.changedAttemptRef as ExactRef<"attempt">,
        errorCode: FIXTURE.genericRetryErrorCode,
        retryEligible: true,
        final: false,
        terminalFingerprint: digest(`max64:${String(ordinal)}:terminal`),
        idempotencyKey: `max64:${String(ordinal)}:fail`,
      });
      const projection = await harness.service.inspectRetryableAttemptFailure(inspectInput(failed.committedOperationRef));
      current = await harness.service.prepareAttempt({
        operationRef: projection.operationRef,
        attemptId: `attempt-max64-${String(ordinal + 1)}`,
        idempotencyKey: `max64:${String(ordinal + 1)}:attempt`,
        safeRetryFingerprint: consumerSafeRetryFingerprint(projection),
      });
    }
    const stored = await harness.repository.get(current.committedOperationRef.id);
    expect(stored?.record.operation.attempts).toHaveLength(64);
    expect(stored?.record.operation.attempts[0]?.ordinal).toBe(1);
    expect(stored?.record.operation.attempts[63]?.ordinal).toBe(64);
    expect(stored?.record.operation.attempts[63]?.id).toBe("attempt-max64-64");
    expect(stored?.record.operation.attempts[63]?.state).toBe("prepared");
    const revisionSum = stored?.record.operation.attempts.reduce((sum, attempt) => sum + attempt.revision, 0) ?? 0;
    expect(stored?.record.operation.ref.revision).toBe(1 + revisionSum);
    expect(stored?.record.commandFacts).toHaveLength(stored?.record.operation.ref.revision ?? 0);
    expect(stored?.record.commandFacts[stored.record.commandFacts.length - 1]?.kind).toBe("prepare-attempt");
    harness.reset();
    const sixtyFifth = await captureError(() => harness.service.prepareAttempt({
      operationRef: current.committedOperationRef,
      attemptId: "attempt-max64-65",
      idempotencyKey: "max64:65:attempt",
      safeRetryFingerprint: digest("max64:65:safe"),
    }));
    expectCode(sixtyFifth, "OPERATION_INVALID");
    const after = await harness.repository.get(current.committedOperationRef.id);
    expect(after?.record.operation.attempts).toHaveLength(64);
    expect(after?.record.operation.attempts.some((attempt) => attempt.id === "attempt-max64-65")).toBe(false);
    expect(harness.counts().commits).toBe(0);
  });

  it("rejects prepared-outside, foreign, absent, stale, reconciliation, dispatched, downstream, evidence, and fact drift", async () => {
    const harness = createHarness("negative");
    const preparedOnly = await harness.service.prepare({
      kind: "model_call",
      sessionRef: SESSION_REF,
      operationId: "operation-negative-prepared",
      inputFingerprint: digest("negative-prepared:input"),
      idempotencyKey: "negative-prepared:prepare",
    });
    expectCode(
      await captureError(() => harness.service.failAttemptPreparation({
        operationRef: preparedOnly.committedOperationRef,
        attemptRef: Object.freeze({ kind: "attempt", id: "attempt-missing", revision: 1 }),
        errorCode: FIXTURE.genericFinalErrorCode,
        retryEligible: false,
        final: true,
        terminalFingerprint: digest("negative-prepared:terminal"),
        idempotencyKey: "negative-prepared:fail",
      })),
      "INVALID_TRANSITION",
    );
    expectCode(
      await captureError(() => harness.service.inspectRetryableAttemptFailure(inspectInput(preparedOnly.committedOperationRef))),
      "INVALID_TRANSITION",
    );
    expectCode(
      await captureError(() => harness.service.failAttemptPreparation({
        operationRef: Object.freeze({ kind: "operation", id: "operation-absent", revision: 1 }),
        attemptRef: Object.freeze({ kind: "attempt", id: "attempt-absent", revision: 1 }),
        errorCode: FIXTURE.genericFinalErrorCode,
        retryEligible: false,
        final: true,
        terminalFingerprint: digest("negative-absent:terminal"),
        idempotencyKey: "negative-absent:fail",
      })),
      "OPERATION_NOT_FOUND",
    );
    expectCode(
      await captureError(() => harness.service.inspectRetryableAttemptFailure(
        inspectInput(Object.freeze({ kind: "operation", id: "operation-absent", revision: 1 })),
      )),
      "OPERATION_NOT_FOUND",
    );

    const seeded = await seedPrepared(harness, "negative-stale");
    expectCode(
      await captureError(() => harness.service.failAttemptPreparation({
        ...failInput(seeded, "negative-stale", { retryEligible: true, final: false }),
        operationRef: Object.freeze({
          ...seeded.attempt.committedOperationRef,
          revision: seeded.attempt.committedOperationRef.revision + 1,
        }),
      })),
      "REVISION_CONFLICT",
    );
    expectCode(
      await captureError(() => harness.service.inspectRetryableAttemptFailure(inspectInput(Object.freeze({
        ...seeded.attempt.committedOperationRef,
        revision: seeded.attempt.committedOperationRef.revision + 1,
      })))),
      "REVISION_CONFLICT",
    );

    const dispatchedSeed = await seedPrepared(harness, "negative-dispatched");
    const dispatched = await harness.service.markDispatched({
      operationRef: dispatchedSeed.attempt.committedOperationRef,
      attemptRef: dispatchedSeed.attempt.changedAttemptRef as ExactRef<"attempt">,
      dispatchFingerprint: digest("negative-dispatched:dispatch"),
      idempotencyKey: "negative-dispatched:dispatch",
    });
    expectCode(
      await captureError(() => harness.service.failAttemptPreparation({
        operationRef: dispatched.committedOperationRef,
        attemptRef: dispatched.changedAttemptRef as ExactRef<"attempt">,
        errorCode: FIXTURE.genericFinalErrorCode,
        retryEligible: false,
        final: true,
        terminalFingerprint: digest("negative-dispatched:terminal"),
        idempotencyKey: "negative-dispatched:fail",
      })),
      "INVALID_TRANSITION",
    );
    expectCode(
      await captureError(() => harness.service.inspectRetryableAttemptFailure(inspectInput(dispatched.committedOperationRef))),
      "INVALID_TRANSITION",
    );

    const unknownSeed = await seedPrepared(harness, "negative-unknown");
    const unknownDispatched = await harness.service.markDispatched({
      operationRef: unknownSeed.attempt.committedOperationRef,
      attemptRef: unknownSeed.attempt.changedAttemptRef as ExactRef<"attempt">,
      dispatchFingerprint: digest("negative-unknown:dispatch"),
      idempotencyKey: "negative-unknown:dispatch",
    });
    const unknown = await harness.service.markAttemptUnknown({
      operationRef: unknownDispatched.committedOperationRef,
      attemptRef: unknownDispatched.changedAttemptRef as ExactRef<"attempt">,
      evidenceDigest: digest("negative-unknown:evidence"),
      reasonCode: "TRANSPORT_LOST",
      idempotencyKey: "negative-unknown:unknown",
    });
    expectCode(
      await captureError(() => harness.service.failAttemptPreparation({
        operationRef: unknown.committedOperationRef,
        attemptRef: unknown.changedAttemptRef as ExactRef<"attempt">,
        errorCode: FIXTURE.genericRetryErrorCode,
        retryEligible: true,
        final: false,
        terminalFingerprint: digest("negative-unknown:terminal"),
        idempotencyKey: "negative-unknown:fail",
      })),
      "RECONCILIATION_REQUIRED",
    );
    expectCode(
      await captureError(() => harness.service.inspectRetryableAttemptFailure(inspectInput(unknown.committedOperationRef))),
      "RECONCILIATION_REQUIRED",
    );

    const downstreamSeed = await seedPrepared(harness, "negative-downstream");
    const downstreamDispatched = await harness.service.markDispatched({
      operationRef: downstreamSeed.attempt.committedOperationRef,
      attemptRef: downstreamSeed.attempt.changedAttemptRef as ExactRef<"attempt">,
      dispatchFingerprint: digest("negative-downstream:dispatch"),
      idempotencyKey: "negative-downstream:dispatch",
    });
    const downstream = await harness.service.settleAttempt({
      operationRef: downstreamDispatched.committedOperationRef,
      attemptRef: downstreamDispatched.changedAttemptRef as ExactRef<"attempt">,
      outcome: Object.freeze({
        kind: "failed" as const,
        errorCode: "PROVIDER_ERROR",
        retryEligible: true,
        final: false,
      }),
      usageReceiptRefs: Object.freeze([]),
      usageReceiptDigests: Object.freeze([]),
      resultResourceRefs: Object.freeze([]),
      terminalFingerprint: digest("negative-downstream:terminal"),
      idempotencyKey: "negative-downstream:settle",
    });
    expectCode(
      await captureError(() => harness.service.failAttemptPreparation({
        operationRef: downstream.committedOperationRef,
        attemptRef: downstream.changedAttemptRef as ExactRef<"attempt">,
        errorCode: FIXTURE.genericRetryErrorCode,
        retryEligible: true,
        final: false,
        terminalFingerprint: digest("negative-downstream:fail"),
        idempotencyKey: "negative-downstream:fail",
      })),
      "INVALID_TRANSITION",
    );
    expectCode(
      await captureError(() => harness.service.inspectRetryableAttemptFailure(inspectInput(downstream.committedOperationRef))),
      "INVALID_TRANSITION",
    );

    const retrySeed = await seedPrepared(harness, "negative-forged");
    const retryFailed = await harness.service.failAttemptPreparation(
      failInput(retrySeed, "negative-forged", { retryEligible: true, final: false }),
    );
    const accepted = await harness.repository.get(retryFailed.committedOperationRef.id);
    if (!accepted) throw new Error("missing retry envelope");
    const usage = Object.freeze({ kind: "usage-receipt" as const, id: "usage-forged", revision: 1 });
    const forgedEvidence = fixedEnvelopeRepository(changedEnvelope(
      accepted,
      changedLastAttempt(accepted.record.operation, (attempt) => ({
        ...attempt,
        usageReceiptRefs: Object.freeze([usage]),
        usageReceiptDigests: Object.freeze([digest("forged-usage")]),
      })),
    ));
    expectCode(
      await captureError(() => harness.serviceFor(forgedEvidence.repository, "forged-evidence")
        .inspectRetryableAttemptFailure(inspectInput(retryFailed.committedOperationRef))),
      "STORAGE_CORRUPT",
    );
    expect(forgedEvidence.counts()).toEqual({ gets: 1, lists: 0, mutations: 0 });
    const driftedFact = {
      ...accepted,
      record: {
        ...accepted.record,
        commandFacts: accepted.record.commandFacts.map((fact, index) =>
          index === accepted.record.commandFacts.length - 1
            ? { ...fact, changedAttemptRef: Object.freeze({ kind: "attempt" as const, id: "attempt-foreign", revision: 2 }) }
            : fact
        ),
      },
    } as OperationStoredEnvelope;
    const factRepo = fixedEnvelopeRepository(driftedFact);
    expectCode(
      await captureError(() => harness.serviceFor(factRepo.repository, "fact-drift")
        .inspectRetryableAttemptFailure(inspectInput(retryFailed.committedOperationRef))),
      "STORAGE_CORRUPT",
    );
    const foreign = fixedEnvelopeRepository(changedEnvelope(accepted, {
      ...accepted.record.operation,
      ref: Object.freeze({ ...accepted.record.operation.ref, id: "operation-foreign" }),
    }));
    expectCode(
      await captureError(() => harness.serviceFor(foreign.repository, "foreign")
        .inspectRetryableAttemptFailure(inspectInput(retryFailed.committedOperationRef))),
      "STORAGE_CORRUPT",
    );
  });

  it("hostile decode rejects extra/symbol/accessor/sparse/throwing/revoked inputs before the next I/O", async () => {
    const harness = createHarness("hostile");
    const seeded = await seedPrepared(harness, "hostile");
    const legal = failInput(seeded, "hostile", { retryEligible: true, final: false });
    const inspect = inspectInput(seeded.attempt.committedOperationRef);
    harness.reset();

    const extra = await captureError(() => harness.service.failAttemptPreparation({
      ...legal,
      extra: true,
    } as FailAttemptPreparationInput));
    expectCode(extra, "OPERATION_INVALID");

    const symbolTarget = { ...legal };
    Object.defineProperty(symbolTarget, Symbol("injected"), { enumerable: true, value: true });
    expectCode(
      await captureError(() => harness.service.failAttemptPreparation(symbolTarget as FailAttemptPreparationInput)),
      "OPERATION_INVALID",
    );

    const accessor = { ...legal };
    Object.defineProperty(accessor, "errorCode", {
      configurable: true,
      enumerable: true,
      get() {
        throw new Error("raw-error-secret");
      },
    });
    expectCode(
      await captureError(() => harness.service.failAttemptPreparation(accessor as FailAttemptPreparationInput)),
      "OPERATION_INVALID",
    );

    const throwing = new Proxy({ ...legal }, {
      ownKeys() {
        throw new Error("raw-ownkeys-secret");
      },
    });
    expectCode(
      await captureError(() => harness.service.failAttemptPreparation(throwing as FailAttemptPreparationInput)),
      "OPERATION_INVALID",
    );

    const revoked = Proxy.revocable({ ...legal }, {});
    revoked.revoke();
    expectCode(
      await captureError(() => harness.service.failAttemptPreparation(revoked.proxy as FailAttemptPreparationInput)),
      "OPERATION_INVALID",
    );

    const sparseRef = { kind: "operation" as const, revision: 1 };
    Object.defineProperty(sparseRef, "id", {
      configurable: true,
      enumerable: false,
      value: "operation-hostile",
    });
    expectCode(
      await captureError(() => harness.service.failAttemptPreparation({
        ...legal,
        operationRef: sparseRef as ExactRef<"operation">,
      })),
      "OPERATION_INVALID",
    );

    expectCode(
      await captureError(() => harness.service.failAttemptPreparation({
        ...legal,
        terminalFingerprint: "sha256:not-a-digest" as `sha256:${string}`,
      })),
      "OPERATION_INVALID",
    );
    expectCode(
      await captureError(() => harness.service.failAttemptPreparation({
        ...legal,
        idempotencyKey: "",
      })),
      "OPERATION_INVALID",
    );
    expectCode(
      await captureError(() => harness.service.failAttemptPreparation({
        ...legal,
        retryEligible: "true" as unknown as boolean,
      })),
      "OPERATION_INVALID",
    );
    expectCode(
      await captureError(() => harness.service.inspectRetryableAttemptFailure({
        ...inspect,
        extra: true,
      } as InspectRetryableAttemptFailureInput)),
      "OPERATION_INVALID",
    );
    expectCode(
      await captureError(() => harness.service.inspectRetryableAttemptFailure({
        schemaVersion: 2 as 1,
        operationRef: inspect.operationRef,
      })),
      "OPERATION_INVALID",
    );
    const inspectUndefined = Object.defineProperty({ schemaVersion: 1 }, "operationRef", {
      configurable: true,
      enumerable: true,
      value: undefined,
    });
    expectCode(
      await captureError(() =>
        harness.service.inspectRetryableAttemptFailure(inspectUndefined as InspectRetryableAttemptFailureInput),
      ),
      "OPERATION_INVALID",
    );
    expect(harness.counts()).toMatchObject({
      repoGets: 0,
      repoLists: 0,
      repoMutations: 0,
      commits: 0,
      clocks: 0,
      leases: 0,
    });
  });

  it("source/export oracle keeps fail-preparation as the only failure fact and does not add replay flags", () => {
    expect(SERVICE_SOURCE).toContain("failAttemptPreparation");
    expect(SERVICE_SOURCE).toContain("inspectRetryableAttemptFailure");
    expect(SERVICE_SOURCE).toContain("failProductFunctionPreparation");
    expect(AGGREGATE_SOURCE).toContain('"fail-preparation"');
    expect(AGGREGATE_SOURCE).not.toContain("fail-preparation-retry");
    expect(REPOSITORY_SOURCE).toContain('"fail-preparation"');
    expect(REPOSITORY_SOURCE).not.toContain("fail-preparation-retry");
    const start = SERVICE_SOURCE.indexOf("const replayTerminal =");
    const end = SERVICE_SOURCE.indexOf("const inspectRetryableAttemptFailure", start);
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const replayReturns = SERVICE_SOURCE.slice(start, end);
    expect(replayReturns).toContain("state: \"failed\"");
    expect(replayReturns).not.toContain("retryEligible: terminal.retryEligible");
    expect(replayReturns).not.toContain("final:");
    expect(SERVICE_SOURCE).not.toContain("Date.now");
  });
});
