import { sha256Digest } from "../../kernel/sha256.js";
import { createRuntimeHostError } from "../../host/errors.js";
import type {
  AtomicStorePort,
  CanonicalStoreData,
  ClockPort,
  LeaseStorePort,
  StoreCommit,
  StoreGet,
  StoreList,
} from "../../host/contract.js";
import type { ExactRef, OwnerScope, RuntimeIdentity } from "../../kernel/identity.js";
import type { SessionEffectsPort } from "../../session/core/ports/session-effects.js";
import type { SessionRepository } from "../../session/core/ports/session-repository.js";
import { createAtomicSessionRepository } from "../../session/adapters/atomic-session-repository.js";
import {
  createOperationRepository,
  encodeOperationStoredRecordV1,
  type OperationRepository,
  type OperationStoredRecordV1,
} from "../../session/ports/operation-repository.js";
import type { ResultResourceSessionBindingPort, ResultResourceAttemptBindingPort } from "../../session/ports/resource-prerequisites.js";
import {
  createResourceReferenceMemoryTxn,
  type ResourceReferenceTxnPort,
  type ResourceReferenceTxnResult,
} from "../../storage/resource-reference-txn.js";
import { createAtomicStoreKernel } from "../../storage/atomic-store.js";
import { createLeaseStoreKernel, type LeaseStoreKernel } from "../../storage/lease-store.js";
import {
  ITEM04_MEMORY_MAX_OPERATION_AGGREGATES,
  ITEM04_MEMORY_MAX_SESSION_RECORDS,
  type MemoryCoordinator,
} from "./coordinator.js";

const ENCODER = new TextEncoder();
const AGGREGATE_KIND = "operation.aggregate";
const CODEC_ID = "prologue.operation.aggregate";

export interface MemorySessionOperationPorts {
  readonly atomicStore: AtomicStorePort;
  readonly innerAtomic: AtomicStorePort;
  readonly leaseStore: LeaseStorePort;
  readonly leaseKernel: LeaseStoreKernel;
  readonly sessionRepository: SessionRepository;
  readonly sessionEffects: SessionEffectsPort;
  readonly operationRepository: OperationRepository;
  readonly resourceReferenceTxn: ResourceReferenceTxnPort;
  readonly innerTxn: ResourceReferenceTxnPort;
  readonly txnRevisions: Map<string, number>;
  readonly sessionBindings: ResultResourceSessionBindingPort;
  readonly attemptBindings: ResultResourceAttemptBindingPort;
  readonly operationEffects: Readonly<{ sampleClock(): unknown }>;
}

export interface CreateMemorySessionOperationInput {
  readonly coordinator: MemoryCoordinator;
  readonly identity: RuntimeIdentity;
  readonly clock: ClockPort;
  readonly seed: `sha256:${string}`;
  readonly reuse?: {
    readonly atomicStore: AtomicStorePort;
    readonly innerAtomic: AtomicStorePort;
    readonly leaseStore: LeaseStorePort;
    readonly leaseKernel: LeaseStoreKernel;
    readonly resourceReferenceTxn: ResourceReferenceTxnPort;
    readonly innerTxn: ResourceReferenceTxnPort;
    readonly txnRevisions: Map<string, number>;
  } | undefined;
}

function digestUtf8(value: string): `sha256:${string}` {
  return sha256Digest(ENCODER.encode(value));
}

function keyId(aad: string, idempotencyKey: string): string {
  return `k${sha256Digest(ENCODER.encode(`${aad}\0${idempotencyKey}`)).slice(7, 39)}`;
}

export function createMemorySessionOperationPorts(
  input: CreateMemorySessionOperationInput,
): MemorySessionOperationPorts {
  const coordinator = input.coordinator;
  const identity = input.identity;
  const owner: OwnerScope = Object.freeze({
    appId: identity.app.appId,
    ownerSubjectId: identity.ownerSubjectId,
  });
  const leaseKernel = input.reuse?.leaseKernel ?? createLeaseStoreKernel({
    clock: Object.freeze({
      now: () => input.clock.now(),
    }),
  });
  const leaseStore = input.reuse?.leaseStore ?? leaseKernel;
  const innerAtomic = input.reuse?.innerAtomic ?? createAtomicStoreKernel({
    cursorEpoch: digestUtf8(`item04-memory-atomic:${input.seed}`),
    assertCurrentFence: (fence) => {
      leaseKernel.assertCurrentFence(fence);
    },
  });
  const innerTxn = input.reuse?.innerTxn ?? createResourceReferenceMemoryTxn({ owner });
  const txnRevisions = input.reuse?.txnRevisions ?? new Map<string, number>();
  const provisioned = new Map<string, { ref: ExactRef<"secure-content">; digest: `sha256:${string}` }>();
  let syncing = false;

  function isOperationStoredRecord(value: unknown): value is OperationStoredRecordV1 {
    if (typeof value !== "object" || value === null) return false;
    const record = value as { schemaVersion?: unknown; operation?: unknown; lastAcceptedClock?: unknown; commandFacts?: unknown };
    return record.schemaVersion === 1 &&
      typeof record.operation === "object" && record.operation !== null &&
      typeof record.lastAcceptedClock === "object" && record.lastAcceptedClock !== null &&
      Array.isArray(record.commandFacts);
  }

  const aggregateCodec = Object.freeze({
    codecId: CODEC_ID,
    codecVersion: 1 as const,
    encode(value: Readonly<CanonicalStoreData>): Uint8Array {
      if (!isOperationStoredRecord(value)) {
        throw createRuntimeHostError("STORAGE_CORRUPT");
      }
      return encodeOperationStoredRecordV1(value);
    },
    decode(bytes: Uint8Array): Readonly<CanonicalStoreData> {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      return JSON.parse(text) as CanonicalStoreData;
    },
  });

  async function syncTxnFromAtomic(commit: StoreCommit<CanonicalStoreData>): Promise<void> {
    if (commit.kind !== AGGREGATE_KIND || commit.value === null || !isOperationStoredRecord(commit.value)) return;
    const bytes = encodeOperationStoredRecordV1(commit.value);
    const expected = txnRevisions.get(commit.id) ?? 0;
    if (expected === commit.expectedRevision + 1) return;
    const clock = input.clock.now();
    const result = await innerTxn.closeAttemptUses(Object.freeze({
      attemptRef: Object.freeze({ kind: "attempt" as const, id: "item04-memory-sync", revision: 1 }),
      idempotencyKey: `item04-atomic-sync:${commit.id}:${commit.expectedRevision + 1}`,
      inputFingerprint: sha256Digest(bytes),
      acceptedClock: Object.freeze({
        wallTimeMs: clock.wallTimeMs,
        monotonicMs: clock.monotonicMs,
        clockFingerprint: clock.clockFingerprint,
      }),
      aggregate: Object.freeze({
        id: commit.id,
        expectedRevision: expected,
        codecId: CODEC_ID,
        codecVersion: 1 as const,
        value: bytes,
      }),
    }));
    if (result.status === "ok") {
      txnRevisions.set(commit.id, expected + 1);
    }
  }

  async function syncAtomicFromTxn(aggregate: Readonly<{
    id: string;
    expectedRevision: number;
    value: Uint8Array;
  }>): Promise<void> {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(aggregate.value);
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || !isOperationStoredRecord(parsed)) {
      throw createRuntimeHostError("STORAGE_CORRUPT");
    }
    const record = parsed;
    syncing = true;
    try {
      await innerAtomic.commit({
        owner,
        kind: AGGREGATE_KIND,
        id: aggregate.id,
        expectedRevision: aggregate.expectedRevision,
        value: record,
        codec: aggregateCodec,
        idempotencyKey: `item04-txn-sync:${aggregate.id}:${aggregate.expectedRevision + 1}`,
        inputFingerprint: sha256Digest(aggregate.value),
      });
      txnRevisions.set(aggregate.id, aggregate.expectedRevision + 1);
      coordinator.recordOperation({
        id: aggregate.id,
        revision: aggregate.expectedRevision + 1,
        record,
        valueDigest: sha256Digest(aggregate.value),
      });
      coordinator.incrementGeneration();
    } finally {
      syncing = false;
    }
  }

  function sessionStateOf(value: CanonicalStoreData): string {
    if (typeof value !== "object" || value === null) return "active";
    const coreDesc = Object.getOwnPropertyDescriptor(value, "core");
    const core = coreDesc && "value" in coreDesc ? coreDesc.value : undefined;
    if (typeof core !== "object" || core === null) return "active";
    const stateDesc = Object.getOwnPropertyDescriptor(core, "state");
    const state = stateDesc && "value" in stateDesc ? stateDesc.value : undefined;
    return typeof state === "string" ? state : "active";
  }

  function sessionPersistenceOf(value: CanonicalStoreData): string {
    if (typeof value !== "object" || value === null) return "ephemeral";
    const coreDesc = Object.getOwnPropertyDescriptor(value, "core");
    const core = coreDesc && "value" in coreDesc ? coreDesc.value : undefined;
    if (typeof core !== "object" || core === null) return "ephemeral";
    const persistenceDesc = Object.getOwnPropertyDescriptor(core, "persistence");
    const persistence = persistenceDesc && "value" in persistenceDesc ? persistenceDesc.value : undefined;
    return typeof persistence === "string" ? persistence : "ephemeral";
  }

  const wrappedAtomic: AtomicStorePort = Object.freeze({
    get<T extends CanonicalStoreData>(request: StoreGet<T>) {
      return innerAtomic.get(request);
    },
    list<T extends CanonicalStoreData>(request: StoreList<T>) {
      return innerAtomic.list(request);
    },
    async commit<T extends CanonicalStoreData>(request: StoreCommit<T>) {
      const point = request.kind === AGGREGATE_KIND
        ? "operation.repository.commit" as const
        : request.kind.startsWith("session.")
          ? "session.repository.commit" as const
          : null;
      const run = async () => {
        if (request.kind === "session.core" && request.expectedRevision === 0) {
          const existing = coordinator.inspect().sessionCount;
          if (existing >= ITEM04_MEMORY_MAX_SESSION_RECORDS) {
            throw createRuntimeHostError("STORAGE_UNAVAILABLE");
          }
        }
        if (request.kind === AGGREGATE_KIND && request.expectedRevision === 0) {
          const existing = coordinator.inspect().operationCount;
          if (existing >= ITEM04_MEMORY_MAX_OPERATION_AGGREGATES) {
            throw createRuntimeHostError("STORAGE_UNAVAILABLE");
          }
        }
        const receipt = await innerAtomic.commit(request);
        if (request.kind === "session.core" && request.value !== null) {
          const sessionId = request.id;
          const revision = receipt.revision;
          coordinator.recordSession({
            id: sessionId,
            revision,
            state: sessionStateOf(request.value),
            valueDigest: receipt.valueDigest ?? digestUtf8(`session:${sessionId}:${revision}`),
            persistence: sessionPersistenceOf(request.value),
          });
        }
        if (request.kind === AGGREGATE_KIND && request.value !== null && isOperationStoredRecord(request.value)) {
          const record = request.value;
          coordinator.recordOperation({
            id: request.id,
            revision: receipt.revision,
            record,
            valueDigest: receipt.valueDigest ?? sha256Digest(encodeOperationStoredRecordV1(record)),
          });
          if (!syncing) {
            await syncTxnFromAtomic(request);
          }
        }
        if (point !== null) {
          coordinator.incrementGeneration();
        }
        return receipt;
      };
      return coordinator.withBarrier(async () => {
        if (point === null) return run();
        return coordinator.runPoint(point, "before_call", async () =>
          coordinator.runPoint(point, "after_commit_before_receipt", run),
        );
      });
    },
  });

  const wrappedLease: LeaseStorePort = Object.freeze({
    async acquire(request: Parameters<LeaseStorePort["acquire"]>[0]) {
      return coordinator.withBarrier(async () =>
        coordinator.runPoint("operation.lease.acquire", "before_call", async () =>
          coordinator.runPoint("operation.lease.acquire", "after_commit_before_receipt", async () =>
            leaseStore.acquire(request),
          ),
        ),
      );
    },
    renew: (request: Parameters<LeaseStorePort["renew"]>[0]) => leaseStore.renew(request),
    release: (request: Parameters<LeaseStorePort["release"]>[0]) => leaseStore.release(request),
  });

  function wrapTxnResult<T>(
    method: "putPublishedHead" | "commitDispatchedWithUse" | "closeAttemptUses" | "preparePublishedPurge",
    task: () => Promise<ResourceReferenceTxnResult<T>>,
  ): Promise<ResourceReferenceTxnResult<T>> {
    return coordinator.withBarrier(async () => {
      const isAggregateWrite = method === "commitDispatchedWithUse" || method === "closeAttemptUses";
      const run = async () => {
        const result = await task();
        return result;
      };
      if (!isAggregateWrite) {
        return run();
      }
      return coordinator.runPoint("operation.repository.commit", "before_call", async () =>
        coordinator.runPoint("operation.repository.commit", "after_commit_before_receipt", run),
      );
    });
  }

  const wrappedTxn: ResourceReferenceTxnPort = Object.freeze({
    putPublishedHead(raw: unknown) {
      return wrapTxnResult("putPublishedHead", () => innerTxn.putPublishedHead(raw));
    },
    async commitDispatchedWithUse(raw: unknown) {
      return wrapTxnResult("commitDispatchedWithUse", async () => {
        const result = await innerTxn.commitDispatchedWithUse(raw);
        if (result.status === "ok") {
          const aggregate = extractAggregate(raw);
          if (aggregate) {
            await syncAtomicFromTxn(aggregate);
          }
        }
        return result;
      });
    },
    async closeAttemptUses(raw: unknown) {
      return wrapTxnResult("closeAttemptUses", async () => {
        const result = await innerTxn.closeAttemptUses(raw);
        if (result.status === "ok" && result.aggregateRevision !== undefined) {
          const aggregate = extractAggregate(raw);
          if (aggregate) {
            await syncAtomicFromTxn(aggregate);
          }
        }
        return result;
      });
    },
    preparePublishedPurge(raw: unknown) {
      return wrapTxnResult("preparePublishedPurge", () => innerTxn.preparePublishedPurge(raw));
    },
    inspectOpen(raw: unknown) {
      return innerTxn.inspectOpen(raw);
    },
  });

  const sessionEffects: SessionEffectsPort = Object.freeze({
    sampleClock() {
      return input.clock.now();
    },
    async provisionSessionKeyScope(request: Parameters<SessionEffectsPort["provisionSessionKeyScope"]>[0]) {
      return coordinator.withBarrier(async () =>
        coordinator.runPoint("session.effects.provision", "before_call", async () =>
          coordinator.runPoint("session.effects.provision", "after_commit_before_receipt", async () => {
            const existing = provisioned.get(request.idempotencyKey);
            if (existing) {
              return Object.freeze({ ref: existing.ref, digest: existing.digest });
            }
            const ref = Object.freeze({
              kind: "secure-content" as const,
              id: keyId(request.aad, request.idempotencyKey),
              revision: 1,
            });
            const digest = digestUtf8(`item04-opaque-key-fact:${request.aad}:${request.idempotencyKey}`);
            provisioned.set(request.idempotencyKey, { ref, digest });
            return Object.freeze({ ref, digest });
          }),
        ),
      );
    },
    async destroySessionKeyScope(request: Parameters<SessionEffectsPort["destroySessionKeyScope"]>[0]) {
      return coordinator.withBarrier(async () =>
        coordinator.runPoint("session.effects.destroy", "before_call", async () =>
          coordinator.runPoint("session.effects.destroy", "after_commit_before_receipt", async () =>
            Object.freeze({
              ref: Object.freeze({
                kind: "secure-content" as const,
                id: request.ref.id,
                revision: request.expectedRevision + 1,
              }),
              keyDestroyed: true as const,
              cleanup: "complete" as const,
              idempotencyKey: request.idempotencyKey,
            }),
          ),
        ),
      );
    },
  });

  const sessionRepository = createAtomicSessionRepository({
    runtimeIdentity: identity,
    atomicStore: wrappedAtomic,
  });
  const operationRepository = createOperationRepository({
    runtimeIdentity: identity,
    atomicStore: wrappedAtomic,
    leaseStore: wrappedLease,
  });

  const sessionBindings: ResultResourceSessionBindingPort = Object.freeze({
    async bindForResource(request: Parameters<ResultResourceSessionBindingPort["bindForResource"]>[0]) {
      const current = await sessionRepository.getSession(request.sessionRef.id);
      if (!current || current.record.core.state === "purged" || current.record.core.state === "purging") {
        throw Object.freeze({ code: "SESSION_NOT_FOUND" });
      }
      if (current.ref.id !== request.sessionRef.id || current.ref.revision !== request.sessionRef.revision) {
        throw Object.freeze({ code: "SESSION_NOT_FOUND" });
      }
      const state = current.record.core.state;
      if (state !== "active" && state !== "archived") {
        throw Object.freeze({ code: "SESSION_NOT_FOUND" });
      }
      return Object.freeze({
        sessionRef: Object.freeze({
          kind: "session" as const,
          id: current.ref.id,
          revision: current.ref.revision,
        }),
        stateAtFence: state,
        resourceFenceDigest: digestUtf8(
          `prologue.session.resource-fence.v1:${current.ref.id}:${current.ref.revision}:${current.valueDigest}`,
        ),
      });
    },
  });

  const attemptBindings: ResultResourceAttemptBindingPort = Object.freeze({
    async bindDispatchedAttempt(request: Parameters<ResultResourceAttemptBindingPort["bindDispatchedAttempt"]>[0]) {
      const listed = coordinator.snapshotOperations();
      for (const row of listed) {
        const attempt = row.record.operation.attempts.find((item) => item.id === request.attemptRef.id);
        if (!attempt) continue;
        if (row.record.operation.sessionRef.id !== request.sessionRef.id) {
          throw Object.freeze({ code: "ATTEMPT_NOT_FOUND" });
        }
        if (attempt.state !== "dispatched" && attempt.state !== "receiving") {
          throw Object.freeze({ code: "ATTEMPT_NOT_FOUND" });
        }
        const fence = attempt.dispatchFingerprint ?? row.valueDigest;
        return Object.freeze({
          attemptRef: Object.freeze({
            kind: "attempt" as const,
            id: attempt.id,
            revision: attempt.revision,
          }),
          operationRef: Object.freeze({
            kind: "operation" as const,
            id: row.record.operation.ref.id,
            revision: row.record.operation.ref.revision,
          }),
          sessionRef: Object.freeze({
            kind: "session" as const,
            id: request.sessionRef.id,
            revision: request.sessionRef.revision,
          }),
          dispatchFenceDigest: fence,
          purpose: request.purpose,
        });
      }
      throw Object.freeze({ code: "ATTEMPT_NOT_FOUND" });
    },
  });

  return Object.freeze({
    atomicStore: wrappedAtomic,
    innerAtomic,
    leaseStore: wrappedLease,
    leaseKernel,
    sessionRepository,
    sessionEffects,
    operationRepository,
    resourceReferenceTxn: wrappedTxn,
    innerTxn,
    txnRevisions,
    sessionBindings,
    attemptBindings,
    operationEffects: Object.freeze({
      sampleClock() {
        return input.clock.now();
      },
    }),
  });
}

function extractAggregate(raw: unknown): Readonly<{
  id: string;
  expectedRevision: number;
  value: Uint8Array;
}> | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(raw, "aggregate");
  if (!descriptor || !("value" in descriptor) || typeof descriptor.value !== "object" || descriptor.value === null) {
    return undefined;
  }
  const aggregate = descriptor.value as {
    id?: unknown;
    expectedRevision?: unknown;
    value?: unknown;
  };
  if (
    typeof aggregate.id !== "string" ||
    typeof aggregate.expectedRevision !== "number" ||
    !(aggregate.value instanceof Uint8Array)
  ) {
    return undefined;
  }
  return Object.freeze({
    id: aggregate.id,
    expectedRevision: aggregate.expectedRevision,
    value: aggregate.value,
  });
}
