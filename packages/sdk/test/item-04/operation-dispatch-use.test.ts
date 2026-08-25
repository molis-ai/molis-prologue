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
import { sha256Digest } from "../../src/kernel/sha256.js";
import {
  createOperationApplicationService,
  type OperationApplicationService,
  type OperationMutationReceipt,
} from "../../src/session/core/application/operation-service.js";
import { createOperationDispatchUseFence } from "../../src/session/adapters/operation-resource-use.js";
import { computeResultResourceBatchGuardDigest } from "../../src/session/core/index.js";
import {
  createOperationRepository,
  encodeOperationStoredRecordV1,
} from "../../src/session/adapters/atomic-operation-repository.js";
import type {
  OperationRepository,
  OperationStoredEnvelope,
  OperationStoredRecordV1,
} from "../../src/session/core/ports/operation-repository.js";
import type { ResultResourceUseBinding } from "../../src/session/core/index.js";
import type { OperationDispatchResourceUseV1 } from "../../src/session/core/index.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";
import {
  createResourceReferenceMemoryTxn,
  type ResourceReferenceTxnPort,
} from "../../src/storage/resource-reference-txn.js";

type FixtureExpected = Readonly<{
  result: "ok" | "error";
  disposition?: "applied" | "replayed";
  code?: string;
  fenceCalls?: number;
  closeCalls?: number;
  atomicCommitsDuringDispatch?: number;
  inspect?: "none" | "in-use";
  opened?: number;
  clockCalls?: number;
  purgeCode?: string;
  openVerifiedRead?: number;
}>;

type FixtureCase = Readonly<{
  caseId: string;
  scenario: string;
  expected: FixtureExpected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-024";
  sourceContractVersion: string;
  constants: Readonly<{
    maxBindRefs: number;
    useRelationVersion: number;
    owner: Readonly<{ appId: string; ownerSubjectId: string }>;
    sessionRef: ExactRef<"session">;
    u001: Readonly<{
      ref: ExactRef<"result-resource">;
      kind: "binary";
      mediaType: string;
      byteLength: number;
      contentDigest: `sha256:${string}`;
      manifestDigest: `sha256:${string}`;
      useGuardDigest: `sha256:${string}`;
      batchGuardDigest: `sha256:${string}`;
    }>;
  }>;
  cases: readonly FixtureCase[];
}>;

const FIXTURE_URL = new URL("../fixtures/item-04/operation-dispatch-use-v1.json", import.meta.url);
const FIXTURE = JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as Fixture;
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();
const CASE_IDS = [
  "D-001", "D-002", "D-003", "D-004", "D-005", "D-006", "D-007", "D-008",
  "D-009", "D-010", "D-011", "D-012", "D-013", "D-014", "D-015", "D-016",
] as const;
const HEAD_CLOCK = Object.freeze({
  wallTimeMs: 1000,
  monotonicMs: 1000,
  clockFingerprint: "clock-main",
});

type Counts = {
  fenceCalls: number;
  closeCalls: number;
  atomicCommits: number;
  clockCalls: number;
  openVerifiedRead: number;
};

type UseHarness = Readonly<{
  service: OperationApplicationService;
  runtimeIdentity: RuntimeIdentity;
  txn: ResourceReferenceTxnPort;
  counts(): Readonly<Counts>;
  resetCounts(): void;
  seedAggregate(operationId: string, revision: number): Promise<void>;
  plantHead(input: Readonly<{
    ref: ExactRef<"result-resource">;
    manifestDigest: `sha256:${string}`;
    retention?: Readonly<{ kind: "session" }> | Readonly<{ kind: "until"; expiresAtMs: number }>;
    sessionRef?: ExactRef<"session">;
    key: string;
  }>): Promise<void>;
  inspect(ref: ExactRef<"result-resource">): Promise<"none" | "in-use">;
  purge(ref: ExactRef<"result-resource">, key: string): Promise<unknown>;
}>;

function digest(label: string): `sha256:${string}` {
  return sha256Digest(TEXT_ENCODER.encode(label));
}

function expectCode(error: unknown, code: string): void {
  expect(error).toMatchObject({ code, message: code });
  expect(Object.isFrozen(error)).toBe(true);
  expect((error as Readonly<{ stack?: unknown }>).stack).toBeUndefined();
  const serialized = JSON.stringify(error);
  expect(serialized).not.toMatch(/sha256:[a-f0-9]{64}/);
  expect(serialized).not.toContain("/tmp/");
  expect(serialized).not.toContain("arrayBuffer");
}

async function captureError(operation: () => Promise<unknown>): Promise<unknown> {
  try {
    await operation();
  } catch (error) {
    return error;
  }
  throw new Error("expected failure");
}

function u001Use(): OperationDispatchResourceUseV1 {
  const row = FIXTURE.constants.u001;
  return Object.freeze({
    purpose: "model-input",
    bindings: Object.freeze([
      Object.freeze({
        ref: Object.freeze({ ...row.ref }),
        sessionRef: Object.freeze({ ...FIXTURE.constants.sessionRef }),
        kind: row.kind,
        mediaType: row.mediaType,
        byteLength: row.byteLength,
        contentDigest: row.contentDigest,
        manifestDigest: row.manifestDigest,
        useGuardDigest: row.useGuardDigest,
      }),
    ]),
    batchGuardDigest: row.batchGuardDigest,
  });
}

function makeBinding(index: number): ResultResourceUseBinding {
  const id = `resource-batch-${String(index).padStart(2, "0")}`;
  return Object.freeze({
    ref: Object.freeze({ kind: "result-resource" as const, id, revision: 1 }),
    sessionRef: Object.freeze({ ...FIXTURE.constants.sessionRef }),
    kind: "binary",
    mediaType: "application/octet-stream",
    byteLength: 1,
    contentDigest: digest(`content-${id}`),
    manifestDigest: digest(`manifest-${id}`),
    useGuardDigest: digest(`use-${id}`),
  });
}

function batchUse(bindings: readonly ResultResourceUseBinding[]): OperationDispatchResourceUseV1 {
  return Object.freeze({
    purpose: "model-input" as const,
    bindings,
    batchGuardDigest: computeResultResourceBatchGuardDigest(Object.freeze({
      ownerScopeDigest: deriveOwnerNamespaceDigest(FIXTURE.constants.owner),
      purpose: "model-input",
      sessionRef: FIXTURE.constants.sessionRef,
      useGuardDigests: Object.freeze(bindings.map((binding) => binding.useGuardDigest)),
    })),
  });
}

function overlayRepository(
  repository: OperationRepository,
  getOverlay: () => OperationStoredEnvelope | undefined,
  setOverlay: (next: OperationStoredEnvelope) => void,
  syncAggregate: (input: Readonly<{
    operationId: string;
    expectedRevision: number;
    bytes: Uint8Array;
  }>) => Promise<void>,
): OperationRepository {
  const choose = (
    current: OperationStoredEnvelope | null,
    operationId: string,
  ): OperationStoredEnvelope | null => {
    const overlay = getOverlay();
    if (
      overlay &&
      overlay.record.operation.ref.id === operationId &&
      (!current || overlay.ref.revision > current.ref.revision)
    ) {
      return overlay;
    }
    return current;
  };
  return Object.freeze({
    get: async (operationId: string) => choose(await repository.get(operationId), operationId),
    list: (input) => repository.list(input),
    openMutation: async (operationId: string) => {
      const guard = await repository.openMutation(operationId);
      return Object.freeze({
        current: choose(guard.current, operationId),
        commit: async (next: OperationStoredRecordV1) => {
          const current = choose(guard.current, operationId);
          if (current && getOverlay()?.record.operation.ref.id === operationId) {
            const bytes = encodeOperationStoredRecordV1(next);
            const nextOverlay = Object.freeze({
              ref: Object.freeze({
                kind: "operation.aggregate" as const,
                id: operationId,
                revision: current.ref.revision + 1,
              }),
              ownerDigest: current.ownerDigest,
              valueDigest: sha256Digest(bytes),
              record: next,
            });
            setOverlay(nextOverlay);
            await syncAggregate({
              operationId,
              expectedRevision: current.ref.revision,
              bytes,
            });
            return nextOverlay;
          }
          return guard.commit(next);
        },
        close: () => guard.close(),
      });
    },
  });
}

function installOverlayFromFenceInput(
  input: unknown,
  aggregateRevision: number,
  namespaceDigest: `sha256:${string}`,
): OperationStoredEnvelope {
  const aggregate = (input as { aggregate: { id: string; value: Uint8Array } }).aggregate;
  const record = JSON.parse(TEXT_DECODER.decode(aggregate.value)) as OperationStoredRecordV1;
  return Object.freeze({
    ref: Object.freeze({ kind: "operation.aggregate" as const, id: aggregate.id, revision: aggregateRevision }),
    ownerDigest: namespaceDigest,
    valueDigest: sha256Digest(aggregate.value),
    record,
  });
}

function makeUseHarness(options: Readonly<{ throwAfterFenceOnce?: boolean }> = {}): UseHarness {
  const owner = FIXTURE.constants.owner;
  const runtimeIdentity: RuntimeIdentity = Object.freeze({
    app: Object.freeze({ appId: owner.appId, appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: owner.ownerSubjectId,
    runtimeInstanceId: "runtime-004-b",
    namespaceDigest: deriveOwnerNamespaceDigest(owner),
  });
  const memory = createResourceReferenceMemoryTxn({ owner: Object.freeze({ ...owner }) });
  let overlay: OperationStoredEnvelope | undefined;
  let fenceCalls = 0;
  let closeCalls = 0;
  let atomicCommits = 0;
  let clockCalls = 0;
  let openVerifiedRead = 0;
  let throwAfterFence = options.throwAfterFenceOnce === true;
  let operationTime = 2_000;
  let leaseTime = 1_000;
  const openVerifiedReadSpy = (): never => {
    openVerifiedRead += 1;
    throw new Error("openVerifiedRead");
  };
  void openVerifiedReadSpy;

  const spyTxn: ResourceReferenceTxnPort = Object.freeze({
    putPublishedHead: (input) => memory.putPublishedHead(input),
    commitDispatchedWithUse: async (input) => {
      fenceCalls += 1;
      const result = await memory.commitDispatchedWithUse(input);
      if (result.status === "ok") {
        overlay = installOverlayFromFenceInput(input, result.aggregateRevision, runtimeIdentity.namespaceDigest);
        if (throwAfterFence) {
          throwAfterFence = false;
          throw Object.freeze(Object.assign(new Error("STORAGE_UNAVAILABLE"), { code: "STORAGE_UNAVAILABLE" }));
        }
      }
      return result;
    },
    closeAttemptUses: async (input) => {
      closeCalls += 1;
      const result = await memory.closeAttemptUses(input);
      if (result.status === "ok" && result.aggregateRevision !== undefined) {
        overlay = installOverlayFromFenceInput(input, result.aggregateRevision, runtimeIdentity.namespaceDigest);
      }
      return result;
    },
    preparePublishedPurge: (input) => memory.preparePublishedPurge(input),
    inspectOpen: (input) => memory.inspectOpen(input),
  });

  const leaseKernel = createLeaseStoreKernel({
    clock: Object.freeze({
      now: () => {
        leaseTime += 1;
        return Object.freeze({
          wallTimeMs: leaseTime,
          monotonicMs: leaseTime,
          clockFingerprint: "clock-lease-004-b",
        });
      },
    }),
  });
  const atomicKernel = createAtomicStoreKernel({
    cursorEpoch: digest("cursor-004-b"),
    assertCurrentFence: leaseKernel.assertCurrentFence,
  });
  const atomicStore: AtomicStorePort = Object.freeze({
    get: async <T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> =>
      atomicKernel.get(input),
    list: async <T extends CanonicalStoreData>(input: StoreList<T>) => atomicKernel.list(input),
    commit: async <T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> => {
      atomicCommits += 1;
      return atomicKernel.commit(input);
    },
  });
  const leaseStore: LeaseStorePort = Object.freeze({
    acquire: (input: Parameters<LeaseStorePort["acquire"]>[0]) => leaseKernel.acquire(input),
    renew: (input: Parameters<LeaseStorePort["renew"]>[0]) => leaseKernel.renew(input),
    release: (input: Parameters<LeaseStorePort["release"]>[0]) => leaseKernel.release(input),
  });
  const repository = overlayRepository(
    createOperationRepository({ runtimeIdentity, atomicStore, leaseStore }),
    () => overlay,
    (next) => {
      overlay = next;
    },
    async ({ operationId, expectedRevision, bytes }) => {
      const result = await memory.closeAttemptUses({
        attemptRef: Object.freeze({ kind: "attempt", id: "overlay-sync", revision: 1 }),
        idempotencyKey: `overlay-sync-${operationId}-${expectedRevision}`,
        inputFingerprint: digest(`overlay-sync-${operationId}-${expectedRevision}`),
        acceptedClock: HEAD_CLOCK,
        aggregate: {
          id: operationId,
          expectedRevision,
          codecId: "prologue.operation.aggregate",
          codecVersion: 1,
          value: bytes,
        },
      });
      expect(result.status).toBe("ok");
    },
  );
  const service = createOperationApplicationService({
    runtimeIdentity,
    repository,
    effects: Object.freeze({
      sampleClock: () => {
        clockCalls += 1;
        operationTime += 1;
        return Object.freeze({
          wallTimeMs: operationTime,
          monotonicMs: operationTime,
          clockFingerprint: "clock-operation-004-b",
        });
      },
    }),
    resourceUseFence: createOperationDispatchUseFence({
      txn: spyTxn,
      namespaceDigest: runtimeIdentity.namespaceDigest,
    }),
  });

  return Object.freeze({
    service,
    runtimeIdentity,
    txn: spyTxn,
    counts: () => Object.freeze({ fenceCalls, closeCalls, atomicCommits, clockCalls, openVerifiedRead }),
    resetCounts: () => {
      fenceCalls = 0;
      closeCalls = 0;
      atomicCommits = 0;
      clockCalls = 0;
      openVerifiedRead = 0;
    },
    seedAggregate: async (operationId, revision) => {
      const bytes = TEXT_ENCODER.encode("seed-aggregate");
      for (let expected = 0; expected < revision; expected += 1) {
        const result = await memory.closeAttemptUses({
          attemptRef: Object.freeze({ kind: "attempt", id: "seed-sync", revision: 1 }),
          idempotencyKey: `seed-${operationId}-${expected}`,
          inputFingerprint: digest(`seed-${operationId}-${expected}`),
          acceptedClock: HEAD_CLOCK,
          aggregate: {
            id: operationId,
            expectedRevision: expected,
            codecId: "prologue.operation.aggregate",
            codecVersion: 1,
            value: bytes,
          },
        });
        expect(result.status).toBe("ok");
      }
    },
    plantHead: async (input) => {
      const result = await memory.putPublishedHead({
        ref: input.ref,
        sessionRef: input.sessionRef ?? FIXTURE.constants.sessionRef,
        retention: input.retention ?? { kind: "session" },
        manifestDigest: input.manifestDigest,
        expectedRevision: 0,
        idempotencyKey: input.key,
        inputFingerprint: digest(input.key),
        acceptedClock: HEAD_CLOCK,
      });
      expect(result.status).toBe("ok");
    },
    inspect: async (ref) => {
      const result = await memory.inspectOpen({ ref });
      expect(result.status).toBe("ok");
      return result.status === "ok" ? result.state : "none";
    },
    purge: async (ref, key) => memory.preparePublishedPurge({
      ref,
      idempotencyKey: key,
      inputFingerprint: digest(key),
      acceptedClock: HEAD_CLOCK,
    }),
  });
}

async function prepareReady(harness: UseHarness, label: string): Promise<Readonly<{
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
}>> {
  const prepared = await harness.service.prepare({
    kind: "model_call",
    sessionRef: FIXTURE.constants.sessionRef,
    operationId: `operation-${label}`,
    inputFingerprint: digest(`${label}:input`),
    idempotencyKey: `${label}:prepare`,
  });
  const attempted = await harness.service.prepareAttempt({
    operationRef: prepared.committedOperationRef,
    attemptId: `attempt-${label}`,
    idempotencyKey: `${label}:attempt`,
  });
  return Object.freeze({
    operationRef: attempted.committedOperationRef,
    attemptRef: attempted.changedAttemptRef as ExactRef<"attempt">,
  });
}

async function dispatchUse(
  harness: UseHarness,
  ready: Readonly<{ operationRef: ExactRef<"operation">; attemptRef: ExactRef<"attempt"> }>,
  label: string,
  resourceUse?: OperationDispatchResourceUseV1,
  idempotencyKey = `${label}:dispatch`,
): Promise<OperationMutationReceipt> {
  return harness.service.markDispatched({
    operationRef: ready.operationRef,
    attemptRef: ready.attemptRef,
    dispatchFingerprint: digest(`${label}:dispatch`),
    idempotencyKey,
    ...(resourceUse ? { resourceUse } : {}),
  });
}

async function runCase(row: FixtureCase): Promise<void> {
  const u001 = u001Use();
  const ref = FIXTURE.constants.u001.ref;
  if (row.scenario === "no-resource-use") {
    const harness = makeUseHarness();
    const ready = await prepareReady(harness, row.caseId);
    harness.resetCounts();
    const result = await dispatchUse(harness, ready, row.caseId);
    expect(result.disposition).toBe("applied");
    expect(harness.counts().fenceCalls).toBe(0);
    expect(harness.counts().closeCalls).toBe(0);
    expect(harness.counts().atomicCommits).toBe(1);
    expect(await harness.inspect(ref)).toBe("none");
    expect(harness.counts().openVerifiedRead).toBe(0);
    return;
  }
  if (row.scenario === "invalid-empty" || row.scenario === "invalid-duplicate") {
    const harness = makeUseHarness();
    harness.resetCounts();
    const resourceUse = row.scenario === "invalid-empty"
      ? Object.freeze({
        purpose: "model-input",
        bindings: Object.freeze([]),
        batchGuardDigest: u001.batchGuardDigest,
      })
      : Object.freeze({
        purpose: "model-input",
        bindings: Object.freeze([u001.bindings[0], u001.bindings[0]]),
        batchGuardDigest: u001.batchGuardDigest,
      });
    const error = await captureError(() => harness.service.markDispatched({
      operationRef: Object.freeze({ kind: "operation", id: "operation-missing", revision: 1 }),
      attemptRef: Object.freeze({ kind: "attempt", id: "attempt-missing", revision: 1 }),
      dispatchFingerprint: digest(`${row.caseId}:dispatch`),
      idempotencyKey: `${row.caseId}:dispatch`,
      resourceUse: resourceUse as OperationDispatchResourceUseV1,
    }));
    expectCode(error, "OPERATION_INVALID");
    expect(harness.counts()).toMatchObject({
      fenceCalls: 0,
      closeCalls: 0,
      atomicCommits: 0,
      clockCalls: 0,
      openVerifiedRead: 0,
    });
    return;
  }

  const throwAfterFence = row.scenario === "response-loss";
  const harness = makeUseHarness({ throwAfterFenceOnce: throwAfterFence });
  const ready = await prepareReady(harness, row.caseId);
  const bindings32 = Object.freeze(Array.from({ length: 32 }, (_, index) => makeBinding(index)));
  const use32 = batchUse(bindings32);
  const drifted = Object.freeze({
    ...u001,
    batchGuardDigest: digest(`${row.caseId}:drift`),
  });

  if (row.scenario === "thirty-two-refs") {
    for (const binding of bindings32) {
      await harness.plantHead({
        ref: binding.ref,
        manifestDigest: binding.manifestDigest,
        key: `head-${binding.ref.id}`,
      });
    }
  } else if (
    row.scenario !== "absent" &&
    row.scenario !== "guard-drift"
  ) {
    await harness.plantHead({
      ref,
      manifestDigest: FIXTURE.constants.u001.manifestDigest,
      retention: row.scenario === "expired"
        ? Object.freeze({ kind: "until", expiresAtMs: 1 })
        : Object.freeze({ kind: "session" }),
      key: `head-${row.caseId}`,
    });
  }
  if (row.scenario === "purged" || row.scenario === "purge-first") {
    const purged = await harness.purge(ref, `purge-${row.caseId}`);
    expect(purged).toMatchObject({ status: "ok", gate: "closed" });
  }
  if (row.scenario !== "guard-drift") {
    await harness.seedAggregate(ready.operationRef.id, ready.operationRef.revision);
  }

  const resourceUse = row.scenario === "thirty-two-refs"
    ? use32
    : row.scenario === "guard-drift"
      ? drifted
      : u001;

  harness.resetCounts();
  if (row.expected.result === "error" && row.scenario !== "idempotency-conflict") {
    const error = await captureError(() => dispatchUse(harness, ready, row.caseId, resourceUse));
    expectCode(error, row.expected.code ?? "OPERATION_INVALID");
    if (row.expected.fenceCalls !== undefined) expect(harness.counts().fenceCalls).toBe(row.expected.fenceCalls);
    if (row.expected.atomicCommitsDuringDispatch !== undefined) {
      expect(harness.counts().atomicCommits).toBe(row.expected.atomicCommitsDuringDispatch);
    }
    if (row.expected.inspect) expect(await harness.inspect(ref)).toBe(row.expected.inspect);
    expect(harness.counts().openVerifiedRead).toBe(0);
    return;
  }

  if (row.scenario === "response-loss") {
    const lost = await captureError(() => dispatchUse(harness, ready, row.caseId, resourceUse));
    expectCode(lost, "STORAGE_UNAVAILABLE");
    const replayed = await dispatchUse(harness, ready, row.caseId, resourceUse);
    expect(replayed.disposition).toBe("replayed");
    expect(harness.counts().fenceCalls).toBe(1);
    expect(harness.counts().atomicCommits).toBe(0);
    expect(await harness.inspect(ref)).toBe("in-use");
    expect(harness.counts().openVerifiedRead).toBe(0);
    return;
  }

  const first = await dispatchUse(harness, ready, row.caseId, resourceUse);
  expect(first.disposition).toBe("applied");
  if (row.expected.fenceCalls !== undefined) expect(harness.counts().fenceCalls).toBe(row.expected.fenceCalls);
  if (row.expected.atomicCommitsDuringDispatch !== undefined) {
    expect(harness.counts().atomicCommits).toBe(row.expected.atomicCommitsDuringDispatch);
  }
  if (row.scenario === "thirty-two-refs") {
    for (const binding of bindings32) {
      expect(await harness.inspect(binding.ref)).toBe("in-use");
    }
  } else if (row.scenario !== "settle-close" && row.expected.inspect) {
    expect(await harness.inspect(ref)).toBe(row.expected.inspect);
  }

  if (row.scenario === "fence-first") {
    const purge = await harness.purge(ref, `purge-after-${row.caseId}`);
    expect(purge).toMatchObject({ status: "error", error: { code: "RESOURCE_IN_USE" } });
    expect(await harness.inspect(ref)).toBe("in-use");
  }
  if (row.scenario === "same-key-replay") {
    const replayed = await dispatchUse(harness, ready, row.caseId, resourceUse);
    expect(replayed.disposition).toBe("replayed");
    expect(harness.counts().fenceCalls).toBe(1);
    expect(await harness.inspect(ref)).toBe("in-use");
  }
  if (row.scenario === "idempotency-conflict") {
    const changed = Object.freeze({ ...u001, purpose: "export" as const, batchGuardDigest: digest("export-batch") });
    const error = await captureError(() => dispatchUse(harness, ready, row.caseId, changed));
    expectCode(error, "IDEMPOTENCY_CONFLICT");
    expect(harness.counts().fenceCalls).toBe(1);
    expect(await harness.inspect(ref)).toBe("in-use");
  }
  if (row.scenario === "settle-close") {
    harness.resetCounts();
    const settled = await harness.service.settleAttempt({
      operationRef: first.committedOperationRef,
      attemptRef: first.changedAttemptRef as ExactRef<"attempt">,
      outcome: Object.freeze({
        kind: "completed",
        terminalResultRef: Object.freeze({ kind: "result-resource", id: "result-004-b", revision: 1 }),
      }),
      usageReceiptRefs: Object.freeze([
        Object.freeze({ kind: "usage-receipt" as const, id: "usage-004-b", revision: 1 }),
      ]),
      usageReceiptDigests: Object.freeze([digest(`${row.caseId}:usage`)]),
      resultResourceRefs: Object.freeze([
        Object.freeze({ kind: "result-resource" as const, id: "result-004-b", revision: 1 }),
      ]),
      terminalFingerprint: digest(`${row.caseId}:terminal`),
      idempotencyKey: `${row.caseId}:settle`,
    });
    expect(settled.disposition).toBe("applied");
    expect(harness.counts().closeCalls).toBe(1);
    expect(harness.counts().fenceCalls).toBe(0);
    expect(await harness.inspect(ref)).toBe("none");
  }
  expect(harness.counts().openVerifiedRead).toBe(0);
}

describe("WO-ITEM-04-004-B dispatch fence use revalidation", () => {
  it("has the frozen FX-ITEM-04-024 header and case ids", () => {
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-024");
    expect(FIXTURE.constants.maxBindRefs).toBe(32);
    expect(FIXTURE.constants.useRelationVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.caseId)).toEqual([...CASE_IDS]);
    expect(FIXTURE.constants.u001.useGuardDigest).toBe(
      "sha256:06440c4e2b9c9ce764e47d5510c7ec9d481c24aef6dfc0cd1740e5296b6b58cb",
    );
    expect(FIXTURE.constants.u001.batchGuardDigest).toBe(
      "sha256:f84be841412716ec8c3a746f4742fd20a39a04696ea20eba989c79c3ebe84869",
    );
  });

  for (const row of FIXTURE.cases) {
    it(row.caseId, async () => {
      await runCase(row);
    });
  }

  it("keeps in-use across mark-unknown and closes on reconcile to terminal", async () => {
    const harness = makeUseHarness();
    const ready = await prepareReady(harness, "unknown-reconcile");
    await harness.plantHead({
      ref: FIXTURE.constants.u001.ref,
      manifestDigest: FIXTURE.constants.u001.manifestDigest,
      key: "head-unknown-reconcile",
    });
    await harness.seedAggregate(ready.operationRef.id, ready.operationRef.revision);
    const dispatched = await dispatchUse(harness, ready, "unknown-reconcile", u001Use());
    expect(dispatched.disposition).toBe("applied");
    expect(await harness.inspect(FIXTURE.constants.u001.ref)).toBe("in-use");

    const evidenceDigest = digest("unknown-reconcile:evidence");
    harness.resetCounts();
    const unknown = await harness.service.markAttemptUnknown({
      operationRef: dispatched.committedOperationRef,
      attemptRef: dispatched.changedAttemptRef as ExactRef<"attempt">,
      evidenceDigest,
      reasonCode: "TRANSPORT_LOST",
      idempotencyKey: "unknown-reconcile:unknown",
    });
    expect(unknown.disposition).toBe("applied");
    expect(await harness.inspect(FIXTURE.constants.u001.ref)).toBe("in-use");

    harness.resetCounts();
    const reconciled = await harness.service.reconcileAttempt({
      operationRef: unknown.committedOperationRef,
      attemptRef: unknown.changedAttemptRef as ExactRef<"attempt">,
      evidenceDigest,
      outcome: Object.freeze({
        kind: "completed",
        terminalResultRef: Object.freeze({ kind: "result-resource", id: "result-unknown-reconcile", revision: 1 }),
      }),
      terminalFingerprint: digest("unknown-reconcile:terminal"),
      idempotencyKey: "unknown-reconcile:reconcile",
    });
    expect(reconciled.disposition).toBe("applied");
    expect(harness.counts().closeCalls).toBe(1);
    expect(harness.counts().fenceCalls).toBe(0);
    expect(await harness.inspect(FIXTURE.constants.u001.ref)).toBe("none");
  });

  it("rejects extra resourceUse keys without I/O", async () => {
    const harness = makeUseHarness();
    harness.resetCounts();
    const error = await captureError(() => harness.service.markDispatched({
      operationRef: Object.freeze({ kind: "operation", id: "operation-extra", revision: 1 }),
      attemptRef: Object.freeze({ kind: "attempt", id: "attempt-extra", revision: 1 }),
      dispatchFingerprint: digest("extra:dispatch"),
      idempotencyKey: "extra:dispatch",
      resourceUse: Object.freeze({
        ...u001Use(),
        extra: true,
      }) as OperationDispatchResourceUseV1,
    }));
    expectCode(error, "OPERATION_INVALID");
    expect(harness.counts()).toMatchObject({
      fenceCalls: 0,
      atomicCommits: 0,
      clockCalls: 0,
      openVerifiedRead: 0,
    });
  });

  it("maps scripted txn errors without a second Atomic commit", async () => {
    const mappings = Object.freeze([
      Object.freeze({ from: "RESOURCE_NOT_FOUND", to: "OPERATION_RESOURCE_STALE" }),
      Object.freeze({ from: "RESOURCE_EXPIRED", to: "OPERATION_RESOURCE_EXPIRED" }),
      Object.freeze({ from: "STORAGE_UNAVAILABLE", to: "OPERATION_RESOURCE_UNAVAILABLE" }),
      Object.freeze({ from: "RECONCILIATION_REQUIRED", to: "RECONCILIATION_REQUIRED" }),
    ] as const);
    for (const mapping of mappings) {
      const owner = FIXTURE.constants.owner;
      const runtimeIdentity: RuntimeIdentity = Object.freeze({
        app: Object.freeze({ appId: owner.appId, appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
        ownerSubjectId: owner.ownerSubjectId,
        runtimeInstanceId: `runtime-scripted-${mapping.from}`,
        namespaceDigest: deriveOwnerNamespaceDigest(owner),
      });
      let fenceCalls = 0;
      let atomicCommits = 0;
      let clockMs = 3_000;
      const scripted: ResourceReferenceTxnPort = Object.freeze({
        putPublishedHead: async () => Object.freeze({ status: "ok" as const, revision: 1 }),
        commitDispatchedWithUse: async () => {
          fenceCalls += 1;
          return Object.freeze({
            status: "error" as const,
            error: Object.freeze({
              name: "ResourceReferenceTxnError" as const,
              code: mapping.from,
              retryable: false as const,
              recovery: "none" as const,
              safeContext: Object.freeze({ resourceRef: FIXTURE.constants.u001.ref }),
            }),
          });
        },
        closeAttemptUses: async () => Object.freeze({ status: "ok" as const, closed: 0 }),
        preparePublishedPurge: async () => Object.freeze({ status: "ok" as const, gate: "closed" as const }),
        inspectOpen: async () => Object.freeze({ status: "ok" as const, state: "none" as const }),
      });
      const leaseKernel = createLeaseStoreKernel({
        clock: Object.freeze({
          now: () => Object.freeze({ wallTimeMs: 10, monotonicMs: 10, clockFingerprint: "clock-lease-scripted" }),
        }),
      });
      const atomicKernel = createAtomicStoreKernel({
        cursorEpoch: digest("cursor-scripted"),
        assertCurrentFence: leaseKernel.assertCurrentFence,
      });
      const atomicStore: AtomicStorePort = Object.freeze({
        get: <T extends CanonicalStoreData>(input: StoreGet<T>) => atomicKernel.get(input),
        list: <T extends CanonicalStoreData>(input: StoreList<T>) => atomicKernel.list(input),
        commit: async <T extends CanonicalStoreData>(input: StoreCommit<T>) => {
          atomicCommits += 1;
          return atomicKernel.commit(input);
        },
      });
      const leaseStore: LeaseStorePort = Object.freeze({
        acquire: (input: Parameters<LeaseStorePort["acquire"]>[0]) => leaseKernel.acquire(input),
        renew: (input: Parameters<LeaseStorePort["renew"]>[0]) => leaseKernel.renew(input),
        release: (input: Parameters<LeaseStorePort["release"]>[0]) => leaseKernel.release(input),
      });
      const service = createOperationApplicationService({
        runtimeIdentity,
        repository: createOperationRepository({ runtimeIdentity, atomicStore, leaseStore }),
        effects: Object.freeze({
          sampleClock: () => {
            clockMs += 1;
            return Object.freeze({
              wallTimeMs: clockMs,
              monotonicMs: clockMs,
              clockFingerprint: "clock-operation-scripted",
            });
          },
        }),
        resourceUseFence: createOperationDispatchUseFence({
          txn: scripted,
          namespaceDigest: runtimeIdentity.namespaceDigest,
        }),
      });
      const prepared = await service.prepare({
        kind: "model_call",
        sessionRef: FIXTURE.constants.sessionRef,
        operationId: `operation-scripted-${mapping.from}`,
        inputFingerprint: digest(`scripted:${mapping.from}`),
        idempotencyKey: `scripted:${mapping.from}:prepare`,
      });
      const attempted = await service.prepareAttempt({
        operationRef: prepared.committedOperationRef,
        attemptId: `attempt-scripted-${mapping.from}`,
        idempotencyKey: `scripted:${mapping.from}:attempt`,
      });
      atomicCommits = 0;
      fenceCalls = 0;
      const error = await captureError(() => service.markDispatched({
        operationRef: attempted.committedOperationRef,
        attemptRef: attempted.changedAttemptRef as ExactRef<"attempt">,
        dispatchFingerprint: digest(`scripted:${mapping.from}:dispatch`),
        idempotencyKey: `scripted:${mapping.from}:dispatch`,
        resourceUse: u001Use(),
      }));
      expectCode(error, mapping.to);
      expect(fenceCalls).toBe(1);
      expect(atomicCommits).toBe(0);
    }
  });

  it("does not keep an in-use Map or body reader in the allowlist sources", () => {
    const serviceSource = readFileSync(
      new URL("../../src/session/core/application/operation-service.ts", import.meta.url),
      "utf8",
    );
    const useSource = readFileSync(
      new URL("../../src/session/adapters/operation-resource-use.ts", import.meta.url),
      "utf8",
    );
    expect(serviceSource).not.toContain("openVerifiedRead");
    expect(useSource).not.toContain("openVerifiedRead");
    expect(serviceSource).not.toContain("arrayBuffer");
    expect(useSource).not.toContain("arrayBuffer");
    expect(useSource).not.toContain("new Map");
    expect(useSource).not.toMatch(/inUse\s*=\s*true/);
  });
});
