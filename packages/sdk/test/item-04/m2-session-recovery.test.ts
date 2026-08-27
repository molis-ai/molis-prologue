import { describe, expect, it, vi } from "vitest";
import { deriveOwnerNamespaceDigest, type ExactRef, type RuntimeIdentity } from "../../src/kernel/identity.js";
import type {
  AtomicStorePort,
  CanonicalStoreData,
  StoreCommit,
  StoreGet,
  StoreList,
} from "../../src/kernel/store.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import { createTauriItem04ResultResourceStorePort } from "../../src/host/tauri/item04-result-resource.js";
import { createEventJournalStore } from "../../src/session/adapters/event-journal-store.js";
import { createM2SessionRecoveryStatusApiV1 } from "../../src/session/adapters/m2-session-recovery.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createJournalStoreKernel } from "../../src/storage/journal-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";
import {
  buildRecoveryCapabilityTruthV1,
  buildRecoveryOperationObservationV1,
  buildRecoveryResourceProjectionV1,
  computeResultResourceManifestDigest,
  createCanonicalEventJournal,
  createCanonicalEventRecoveryInspectionReaderV1,
  createOperationApplicationService,
  createRecoveryClassifier,
  encodeCanonicalEvent,
  materializeCanonicalEvent,
  type CanonicalEventId,
  type CanonicalEventIntentV1,
  type CanonicalEventRecordV1,
  type OperationCommandFactV1,
  type OperationStoredEnvelope,
  type RecoveryOperationObservationSeedV1,
  type ResultResourcePublishedManifestV1,
  type ResultResourceRetentionControlV1,
} from "../../src/session/core/index.js";

const D = (ch: string) => `sha256:${ch.repeat(64)}` as `sha256:${string}`;
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session-m2", revision: 1 });
const RUNTIME_IDENTITY: RuntimeIdentity = Object.freeze({
  app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
  ownerSubjectId: "owner-m2",
  runtimeInstanceId: "runtime-m2",
  namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.test", ownerSubjectId: "owner-m2" }),
});

function fixture(overrides: Readonly<{
  session?: unknown;
  hostTruth?: unknown;
  operationPage?: unknown;
}> = {}) {
  const calls = {
    getSession: vi.fn(async () => overrides.session ?? null),
    list: vi.fn(async () => overrides.operationPage ?? Object.freeze({ items: Object.freeze([]), snapshotDigest: D("1") })),
    inspectEvents: vi.fn(async () => { throw new Error("event reader must remain unused"); }),
    getPublished: vi.fn(async () => { throw new Error("resource reader must remain unused"); }),
    getControl: vi.fn(async () => { throw new Error("resource reader must remain unused"); }),
    inspectHost: vi.fn(async () => overrides.hostTruth ?? Object.freeze({
      schemaVersion: 1,
      manifestDigest: D("2"),
      negotiatedDigest: D("3"),
      capabilities: Object.freeze([]),
    })),
    now: vi.fn(() => Object.freeze({
      wallTimeMs: 1_700_000_000_000,
      monotonicMs: 10,
      clockFingerprint: D("4"),
    })),
  };
  const api = createM2SessionRecoveryStatusApiV1({
    runtimeIdentity: RUNTIME_IDENTITY,
    sessionRead: { getSession: calls.getSession },
    operationRead: { list: calls.list },
    eventRead: { inspectRetainedIntents: calls.inspectEvents },
    resourceRead: { getPublished: calls.getPublished, getControl: calls.getControl },
    hostCapabilityTruth: { inspect: calls.inspectHost },
    clock: { now: calls.now },
  } as never);
  return { api, calls };
}

function observationSeed(attemptCount: number, dispatch: boolean): RecoveryOperationObservationSeedV1 {
  const operationRef = Object.freeze({ kind: "operation" as const, id: "operation-retryable", revision: 2 });
  const attempts = Array.from({ length: attemptCount }, (_, index) => Object.freeze({
    schemaVersion: 1 as const,
    ref: Object.freeze({ kind: "attempt" as const, id: `attempt-${index.toString().padStart(2, "0")}`, revision: 1 }),
    operationRef,
    state: "failed" as const,
    ordinal: index + 1,
    aggregateDigest: D("5"),
    ...(dispatch && index === attemptCount - 1 ? { dispatchFenceDigest: D("6") } : {}),
    terminalBindingDigest: D("7"),
  }));
  const controlling = attempts.at(-1);
  return Object.freeze({
    schemaVersion: 1,
    context: "live",
    operation: Object.freeze({
      schemaVersion: 1,
      ref: operationRef,
      sessionRef: SESSION_REF,
      state: "running",
      updatedAtMs: 1_700_000_000_000,
      aggregateDigest: D("5"),
    }),
    attempts: Object.freeze(attempts),
    ...(controlling ? { controllingAttemptRef: controlling.ref } : {}),
    externalOutcome: dispatch
      ? Object.freeze({
          kind: "terminal-receipt" as const,
          terminal: "failed" as const,
          dispatchFenceDigest: D("6"),
          receiptDigest: D("7"),
          terminalBindingDigest: D("7"),
        })
      : Object.freeze({ kind: "not-applicable" as const }),
    event: Object.freeze({ kind: "not-required" as const }),
    resource: Object.freeze({ kind: "not-required" as const }),
    coverage: Object.freeze({
      operation: "complete" as const,
      event: "not-required" as const,
      resource: "not-required" as const,
      externalOutcome: dispatch ? "complete" as const : "not-required" as const,
    }),
    requiredCapabilities: Object.freeze([]),
  });
}

function manifest(id: string): ResultResourcePublishedManifestV1 {
  const body = Object.freeze({
    schemaVersion: 1 as const,
    ref: Object.freeze({ kind: "result-resource" as const, id, revision: 1 }),
    sessionRef: SESSION_REF,
    kind: "binary" as const,
    mediaType: "application/octet-stream",
    byteLength: 1,
    contentDigest: sha256Digest(new Uint8Array([65])),
    chunkSize: 262_144 as const,
    chunkCount: 1,
    chunkIndexRootDigest: D("8"),
    lineage: Object.freeze([]),
    retention: Object.freeze({ kind: "session" as const }),
    createdAtMs: 100,
    updatedAtMs: 100,
    sessionFenceDigest: D("9"),
  });
  return Object.freeze({ ...body, manifestDigest: computeResultResourceManifestDigest(body) });
}

function control(
  value: ResultResourcePublishedManifestV1,
  state: "available" | "purging" | "purged-pending" | "purged-complete",
): ResultResourceRetentionControlV1 {
  const base = Object.freeze({
    schemaVersion: 1 as const,
    ref: value.ref,
    sessionRef: value.sessionRef,
    manifestDigest: value.manifestDigest,
    retentionRevision: 1,
    retention: value.retention,
    updatedAtMs: 200,
  });
  if (state === "available") return Object.freeze({ ...base, state: "available" });
  if (state === "purging") return Object.freeze({
    ...base,
    state: "purging",
    purgeCommandFingerprint: D("a"),
    purgeGuardDigest: D("b"),
    preparedAtMs: 150,
    keyDestruction: "pending",
  });
  return Object.freeze({
    ...base,
    state: "purged",
    purgeCommandFingerprint: D("a"),
    purgeGuardDigest: D("b"),
    keyDestroyed: true,
    cleanup: state === "purged-pending" ? "pending" : "complete",
    purgedAtMs: 180,
  });
}

function resourceProjection(
  values: readonly Readonly<{
    manifest: ResultResourcePublishedManifestV1;
    published: "found" | "absent" | "unavailable";
    control: ResultResourceRetentionControlV1 | "absent" | "unavailable";
  }>[],
) {
  return buildRecoveryResourceProjectionV1({
    sessionRef: SESSION_REF,
    expectedRefs: values.map((value) => value.manifest.ref),
    reads: values.map((value) => Object.freeze({
      ref: value.manifest.ref,
      published: value.published === "found"
        ? Object.freeze({ kind: "found" as const, value: value.manifest })
        : Object.freeze({ kind: value.published }),
      control: typeof value.control === "string"
        ? Object.freeze({ kind: value.control })
        : Object.freeze({ kind: "found" as const, value: value.control }),
    })),
  });
}

function terminalIntent(
  operationRef: ExactRef<"operation">,
  attemptRef: ExactRef<"attempt">,
  label: string,
): CanonicalEventIntentV1 {
  return Object.freeze({
    schemaVersion: 1,
    eventId: `evt_${sha256Digest(new TextEncoder().encode(label)).slice(7)}` as CanonicalEventId,
    streamRef: Object.freeze({ kind: "event-stream", id: SESSION_REF.id, revision: 1 }),
    occurredAtMs: 1_700_000_000_000,
    kind: "operation.settle_attempt",
    operationRef,
    attemptRef,
    safePayload: Object.freeze({ commandKind: "settle-attempt", terminalKind: "completed" }),
    payloadSchemaVersion: 1,
    source: Object.freeze({
      kind: "operation-command-fact",
      ref: operationRef,
      commandId: D("1"),
      commandFingerprint: D("2"),
    }),
  });
}

function operationFact(
  operationRef: ExactRef<"operation">,
  ordinal: 0 | 1,
  input: Readonly<{
    kind: OperationCommandFactV1["kind"];
    changedAttemptRef?: ExactRef<"attempt">;
    eventIntent?: CanonicalEventIntentV1;
  }>,
): OperationCommandFactV1 {
  return Object.freeze({
    schemaVersion: 1,
    commandId: D(ordinal === 0 ? "1" : "2"),
    commandFingerprint: D(ordinal === 0 ? "3" : "4"),
    kind: input.kind,
    acceptedClock: Object.freeze({
      wallTimeMs: 100 + ordinal,
      monotonicMs: 100 + ordinal,
      clockFingerprint: D(ordinal === 0 ? "5" : "6"),
    }),
    committedOperationRef: operationRef,
    ...(input.changedAttemptRef === undefined ? {} : { changedAttemptRef: input.changedAttemptRef }),
    ...(input.eventIntent === undefined ? {} : { eventIntent: input.eventIntent }),
  });
}

function terminalEnvelope(input: Readonly<{
  id: string;
  updatedAtMs: number;
  resource: ResultResourcePublishedManifestV1;
  additionalResources?: readonly ResultResourcePublishedManifestV1[];
  terminalFingerprint?: `sha256:${string}`;
}>): Readonly<{
  envelope: OperationStoredEnvelope;
  intent: CanonicalEventIntentV1;
  event: CanonicalEventRecordV1;
}> {
  const operationRef = Object.freeze({ kind: "operation" as const, id: input.id, revision: 2 });
  const attemptRef = Object.freeze({ kind: "attempt" as const, id: `${input.id}-attempt`, revision: 1 });
  const terminalFingerprint = input.terminalFingerprint ?? D("3");
  const intent = terminalIntent(operationRef, attemptRef, `${input.id}-terminal`);
  const materialized = materializeCanonicalEvent({ intent, sequence: 1n, prevDigest: null });
  if (!materialized.ok) throw new Error("invalid terminal Event fixture");
  const attempt = Object.freeze({
    schemaVersion: 1 as const,
    id: attemptRef.id,
    revision: attemptRef.revision,
    ordinal: 1,
    state: "committed" as const,
    dispatchFingerprint: D("4"),
    usageReceiptRefs: Object.freeze([]),
    usageReceiptDigests: Object.freeze([]),
    resultResourceRefs: Object.freeze([
      input.resource.ref,
      ...(input.additionalResources ?? []).map((resource) => resource.ref),
    ]),
    terminal: Object.freeze({ kind: "committed" as const, terminalFingerprint }),
  });
  const operation = Object.freeze({
    schemaVersion: 1 as const,
    ref: operationRef,
    kind: "model_call" as const,
    sessionRef: SESSION_REF,
    state: "completed" as const,
    inputFingerprint: D("5"),
    attempts: Object.freeze([attempt]),
    terminal: Object.freeze({
      kind: "completed" as const,
      terminalFingerprint,
      terminalResultRef: input.resource.ref,
    }),
    createdAtMs: input.updatedAtMs - 100,
    updatedAtMs: input.updatedAtMs,
  });
  const envelope: OperationStoredEnvelope = Object.freeze({
    ref: Object.freeze({ kind: "operation.aggregate", id: operationRef.id, revision: operationRef.revision }),
    ownerDigest: RUNTIME_IDENTITY.namespaceDigest,
    valueDigest: D("6"),
    record: Object.freeze({
      schemaVersion: 1,
      operation,
      lastAcceptedClock: Object.freeze({
        wallTimeMs: input.updatedAtMs,
        monotonicMs: input.updatedAtMs,
        clockFingerprint: D("7"),
      }),
      commandFacts: Object.freeze([
        operationFact(operationRef, 0, { kind: "prepare-operation" }),
        operationFact(operationRef, 1, {
          kind: "settle-attempt",
          changedAttemptRef: attemptRef,
          eventIntent: intent,
        }),
      ]),
    }),
  });
  return Object.freeze({ envelope, intent, event: materialized.value });
}

function openEnvelope(id: string, updatedAtMs: number, retryableFailed = false): OperationStoredEnvelope {
  const operationRef = Object.freeze({ kind: "operation" as const, id, revision: 2 });
  const attemptRef = Object.freeze({ kind: "attempt" as const, id: `${id}-attempt`, revision: 1 });
  const attempt = retryableFailed
    ? Object.freeze({
        schemaVersion: 1 as const,
        id: attemptRef.id,
        revision: 1,
        ordinal: 1,
        state: "failed" as const,
        usageReceiptRefs: Object.freeze([]),
        usageReceiptDigests: Object.freeze([]),
        resultResourceRefs: Object.freeze([]),
        terminal: Object.freeze({
          kind: "failed" as const,
          terminalFingerprint: D("8"),
          errorCode: "retryable",
          retryEligible: true,
        }),
      })
    : Object.freeze({
        schemaVersion: 1 as const,
        id: attemptRef.id,
        revision: 1,
        ordinal: 1,
        state: "prepared" as const,
        usageReceiptRefs: Object.freeze([]),
        usageReceiptDigests: Object.freeze([]),
        resultResourceRefs: Object.freeze([]),
      });
  return Object.freeze({
    ref: Object.freeze({ kind: "operation.aggregate", id, revision: operationRef.revision }),
    ownerDigest: RUNTIME_IDENTITY.namespaceDigest,
    valueDigest: D("9"),
    record: Object.freeze({
      schemaVersion: 1,
      operation: Object.freeze({
        schemaVersion: 1,
        ref: operationRef,
        kind: "model_call",
        sessionRef: SESSION_REF,
        state: "running",
        inputFingerprint: D("a"),
        attempts: Object.freeze([attempt]),
        createdAtMs: updatedAtMs - 100,
        updatedAtMs,
      }),
      lastAcceptedClock: Object.freeze({
        wallTimeMs: updatedAtMs,
        monotonicMs: updatedAtMs,
        clockFingerprint: D("b"),
      }),
      commandFacts: Object.freeze([
        operationFact(operationRef, 0, { kind: "prepare-operation" }),
        operationFact(operationRef, 1, {
          kind: retryableFailed ? "settle-attempt" : "prepare-attempt",
          changedAttemptRef: attemptRef,
        }),
      ]),
    }),
  });
}

function productionFixture(input: Readonly<{
  pages: readonly Readonly<{
    items: readonly OperationStoredEnvelope[];
    snapshotDigest: `sha256:${string}`;
    nextCursor?: string;
  }>[];
  events?: ReadonlyMap<string, CanonicalEventRecordV1>;
  resources?: ReadonlyMap<string, ResultResourcePublishedManifestV1>;
  controls?: ReadonlyMap<string, ResultResourceRetentionControlV1>;
  getPublished?: (ref: ExactRef<"result-resource">) => Promise<ResultResourcePublishedManifestV1 | null>;
  getControl?: (ref: ExactRef<"result-resource">) => Promise<ResultResourceRetentionControlV1 | null>;
}>) {
  const events = input.events ?? new Map<string, CanonicalEventRecordV1>();
  const resources = input.resources ?? new Map<string, ResultResourcePublishedManifestV1>();
  const controls = input.controls ?? new Map<string, ResultResourceRetentionControlV1>();
  const calls = {
    getSession: vi.fn(async () => null),
    list: vi.fn(async (request: Readonly<{ cursor?: string }>) => {
      const index = request.cursor === undefined ? 0 : Number(request.cursor.slice("page-".length));
      const page = input.pages[index];
      if (!page) throw new Error("unexpected page cursor");
      return page;
    }),
    eventInspect: vi.fn(async (request: Readonly<{ eventId: string }>) => {
      const event = events.get(request.eventId);
      return event
        ? Object.freeze({
            kind: "committed" as const,
            event,
            encodedEventDigest: sha256Digest(encodeCanonicalEvent(event)),
          })
        : Object.freeze({ kind: "absent" as const });
    }),
    getPublished: vi.fn(input.getPublished ?? (async (ref: ExactRef<"result-resource">) =>
      resources.get(`${ref.id}\0${ref.revision}`) ?? null)),
    getControl: vi.fn(input.getControl ?? (async (ref: ExactRef<"result-resource">) =>
      controls.get(`${ref.id}\0${ref.revision}`) ?? null)),
    inspectHost: vi.fn(async () => Object.freeze({
      schemaVersion: 1,
      manifestDigest: D("c"),
      negotiatedDigest: D("d"),
      capabilities: Object.freeze([]),
    })),
    now: vi.fn(() => Object.freeze({
      wallTimeMs: 1_700_000_000_500,
      monotonicMs: 500,
      clockFingerprint: D("e"),
    })),
  };
  const eventRead = createCanonicalEventRecoveryInspectionReaderV1({
    store: { inspect: calls.eventInspect },
  } as never);
  const api = createM2SessionRecoveryStatusApiV1({
    runtimeIdentity: RUNTIME_IDENTITY,
    sessionRead: { getSession: calls.getSession },
    operationRead: { list: calls.list },
    eventRead,
    resourceRead: { getPublished: calls.getPublished, getControl: calls.getControl },
    hostCapabilityTruth: { inspect: calls.inspectHost },
    clock: { now: calls.now },
  } as never);
  const mutations = Object.freeze({
    commit: vi.fn(),
    append: vi.fn(),
    publish: vi.fn(),
    stage: vi.fn(),
    remove: vi.fn(),
    lease: vi.fn(),
    effect: vi.fn(),
    execute: vi.fn(),
    retry: vi.fn(),
    createAttempt: vi.fn(),
  });
  return Object.freeze({ api, calls, mutations });
}

function productionStage<T>(label: string, run: () => T): T {
  try {
    return run();
  } catch (error) {
    const code = typeof error === "object" && error !== null
      ? Object.getOwnPropertyDescriptor(error, "code")?.value
      : undefined;
    throw new Error(`${label}:${String(code)}`);
  }
}

async function productionStageAsync<T>(label: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const code = typeof error === "object" && error !== null
      ? Object.getOwnPropertyDescriptor(error, "code")?.value
      : undefined;
    throw new Error(`${label}:${String(code)}`);
  }
}

async function realProductionHarness() {
  let operationTime = 10_000;
  const operationClock = Object.freeze({
    now: () => {
      operationTime += 1;
      return Object.freeze({
        wallTimeMs: operationTime,
        monotonicMs: operationTime,
        clockFingerprint: D("0"),
      });
    },
  });
  const leaseKernel = productionStage("lease-kernel", () => createLeaseStoreKernel({ clock: operationClock }));
  const leaseCalls = Object.freeze({
    acquire: vi.fn(leaseKernel.acquire.bind(leaseKernel)),
    renew: vi.fn(leaseKernel.renew.bind(leaseKernel)),
    release: vi.fn(leaseKernel.release.bind(leaseKernel)),
  });
  const leaseStore = Object.freeze({
    acquire: leaseCalls.acquire,
    renew: leaseCalls.renew,
    release: leaseCalls.release,
  });
  const atomicKernel = productionStage("atomic-kernel", () => createAtomicStoreKernel({
    cursorEpoch: D("1"),
    assertCurrentFence: leaseKernel.assertCurrentFence,
  }));
  const atomicCalls = Object.freeze({
    get: vi.fn((_input: unknown): void => {}),
    list: vi.fn((_input: unknown): void => {}),
    commit: vi.fn((_input: unknown): void => {}),
  });
  const atomicStore: AtomicStorePort = Object.freeze({
    get<T extends CanonicalStoreData>(input: StoreGet<T>) {
      atomicCalls.get(input);
      return atomicKernel.get(input);
    },
    list<T extends CanonicalStoreData>(input: StoreList<T>) {
      atomicCalls.list(input);
      return atomicKernel.list(input);
    },
    commit<T extends CanonicalStoreData>(input: StoreCommit<T>) {
      atomicCalls.commit(input);
      return atomicKernel.commit(input);
    },
  });
  const operationRepository = productionStage("operation-repository", () => createOperationRepository({
    runtimeIdentity: RUNTIME_IDENTITY,
    atomicStore,
    leaseStore,
  }));
  const operations = productionStage("operation-service", () => createOperationApplicationService({
    runtimeIdentity: RUNTIME_IDENTITY,
    repository: operationRepository,
    effects: Object.freeze({ sampleClock: operationClock.now }),
  }));
  const resource = manifest("resource-real-production");
  const prepared = await productionStageAsync("operation-prepare", () => operations.prepare({
    kind: "model_call",
    sessionRef: SESSION_REF,
    operationId: "operation-real-production",
    inputFingerprint: D("2"),
    idempotencyKey: "real-production-prepare",
  }));
  const attempted = await productionStageAsync("attempt-prepare", () => operations.prepareAttempt({
    operationRef: prepared.committedOperationRef,
    attemptId: "attempt-real-production",
    idempotencyKey: "real-production-attempt",
  }));
  const dispatched = await productionStageAsync("attempt-dispatch", () => operations.markDispatched({
    operationRef: attempted.committedOperationRef,
    attemptRef: attempted.changedAttemptRef!,
    dispatchFingerprint: D("3"),
    resolutionReceiptRef: "resolution-real-production",
    idempotencyKey: "real-production-dispatch",
  }));
  const settled = await productionStageAsync("attempt-settle", () => operations.settleAttempt({
    operationRef: dispatched.committedOperationRef,
    attemptRef: dispatched.changedAttemptRef!,
    outcome: Object.freeze({ kind: "completed", terminalResultRef: resource.ref }),
    usageReceiptRefs: Object.freeze([]),
    usageReceiptDigests: Object.freeze([]),
    resultResourceRefs: Object.freeze([resource.ref]),
    terminalFingerprint: D("4"),
    idempotencyKey: "real-production-settle",
  }));
  const envelope = await productionStageAsync("operation-get", () => operationRepository.get(settled.committedOperationRef.id));
  const intent = envelope?.record.commandFacts.at(-1)?.eventIntent;
  if (!envelope || !intent) throw new Error("real production Operation did not retain its terminal Event intent");

  const journalKernel = productionStage("journal-kernel", () => createJournalStoreKernel({ assertCurrentFence: leaseKernel.assertCurrentFence }));
  const journalCalls = Object.freeze({
    append: vi.fn(journalKernel.append.bind(journalKernel)),
    read: vi.fn(journalKernel.read.bind(journalKernel)),
    inspectAppend: vi.fn(journalKernel.inspectAppend.bind(journalKernel)),
  });
  const eventStore = productionStage("event-store", () => createEventJournalStore({
    identity: RUNTIME_IDENTITY,
    journal: Object.freeze({
      append: journalCalls.append,
      read: journalCalls.read,
      inspectAppend: journalCalls.inspectAppend,
    }),
    leases: leaseStore,
  }));
  const journal = productionStage("event-journal", () => createCanonicalEventJournal({
    identity: RUNTIME_IDENTITY,
    store: eventStore,
    payloadRegistry: Object.freeze({
      get: (input: Readonly<{ kind: string; schemaVersion: number }>) =>
        input.kind === intent.kind && input.schemaVersion === intent.payloadSchemaVersion
          ? Object.freeze({
              kind: intent.kind,
              schemaVersion: intent.payloadSchemaVersion,
              maxEncodedBytes: 4_096,
              validate: (value: unknown) => Object.freeze({ ok: true as const, value }),
            })
          : null,
    }),
  } as never));
  const eventReceipt = await productionStageAsync("event-append", () => journal.append({ intent }));
  const eventRead = createCanonicalEventRecoveryInspectionReaderV1({
    store: Object.freeze({ inspect: eventStore.inspect }),
  });

  const resourceControl = control(resource, "available");
  const resourceBridge = Object.freeze({
    item04ResultResourceCapabilities: vi.fn(async () => { throw new Error("recovery mutation surface"); }),
    item04ResultResourceInspectWrite: vi.fn(async () => { throw new Error("recovery mutation surface"); }),
    item04ResultResourceBeginStage: vi.fn(async () => { throw new Error("recovery mutation surface"); }),
    item04ResultResourceAppendChunk: vi.fn(async () => { throw new Error("recovery mutation surface"); }),
    item04ResultResourceFinalizeIndex: vi.fn(async () => { throw new Error("recovery mutation surface"); }),
    item04ResultResourcePublish: vi.fn(async () => { throw new Error("recovery mutation surface"); }),
    item04ResultResourceGetPublished: vi.fn(async () => resource),
    item04ResultResourceGetControl: vi.fn(async () => resourceControl),
    item04ResultResourceListPublished: vi.fn(async () => { throw new Error("recovery mutation surface"); }),
    item04ResultResourceReadChunk: vi.fn(async () => { throw new Error("recovery mutation surface"); }),
  });
  const resourceSource = Object.freeze({
    getOwner: () => Object.freeze({
      appId: RUNTIME_IDENTITY.app.appId,
      ownerSubjectId: RUNTIME_IDENTITY.ownerSubjectId,
    }),
    getBridge: () => resourceBridge,
    requireCommand: vi.fn(),
    quarantine: (error: unknown): never => { throw error; },
  });
  const resourceStore = productionStage("resource-store", () => createTauriItem04ResultResourceStorePort(resourceSource as never));
  const recoveryCalls = Object.freeze({
    list: vi.fn(operationRepository.list.bind(operationRepository)),
    inspectHost: vi.fn(async () => Object.freeze({
      schemaVersion: 1 as const,
      manifestDigest: D("5"),
      negotiatedDigest: D("6"),
      capabilities: Object.freeze([]),
    })),
    now: vi.fn(() => Object.freeze({
      wallTimeMs: 20_000,
      monotonicMs: 20_000,
      clockFingerprint: D("7"),
    })),
  });
  const createRecovery = () => productionStage("recovery-factory", () => createM2SessionRecoveryStatusApiV1({
    runtimeIdentity: RUNTIME_IDENTITY,
    sessionRead: Object.freeze({ getSession: async () => null }),
    operationRead: Object.freeze({ list: recoveryCalls.list }),
    eventRead,
    resourceRead: Object.freeze({
      getPublished: resourceStore.getPublished,
      getControl: resourceStore.getControl,
    }),
    hostCapabilityTruth: Object.freeze({ inspect: recoveryCalls.inspectHost }),
    clock: Object.freeze({ now: recoveryCalls.now }),
  }));
  return Object.freeze({
    api: createRecovery(),
    createRecovery,
    envelope,
    intent,
    eventReceipt,
    resource,
    resourceControl,
    atomicCalls,
    leaseCalls,
    journalCalls,
    resourceBridge,
    recoveryCalls,
    mutationBaselines: Object.freeze({
      atomicCommit: atomicCalls.commit.mock.calls.length,
      leaseAcquire: leaseCalls.acquire.mock.calls.length,
      leaseRelease: leaseCalls.release.mock.calls.length,
      journalAppend: journalCalls.append.mock.calls.length,
      journalInspect: journalCalls.inspectAppend.mock.calls.length,
    }),
  });
}

describe("M2 Session recovery source", () => {
  it("scans an empty runtime snapshot and still inspects safe Host truth once", async () => {
    const { api, calls } = fixture();
    const snapshot = await api.inspect({ scope: { kind: "runtime" }, itemLimit: 16 });

    expect(snapshot).toMatchObject({
      scope: { kind: "runtime" },
      status: "idle",
      runningOperationCount: 0,
      items: [],
      truncated: false,
      checkedAtMs: 1_700_000_000_000,
    });
    expect(snapshot.sourceSnapshotDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(calls.list).toHaveBeenCalledWith({
      queryFingerprint: sha256Digest(new TextEncoder().encode(
        `prologue-m2-session-recovery-operation-scan-v1\0${RUNTIME_IDENTITY.namespaceDigest}`,
      )),
      limit: 200,
    });
    expect(calls.inspectHost).toHaveBeenCalledOnce();
    expect(calls.now).toHaveBeenCalledOnce();
    expect(calls.getSession).not.toHaveBeenCalled();
    expect(calls.inspectEvents).not.toHaveBeenCalled();
    expect(calls.getPublished).not.toHaveBeenCalled();
    expect(calls.getControl).not.toHaveBeenCalled();
  });

  it("fails closed on same-session revision drift before scan, capability and clock", async () => {
    const { api, calls } = fixture({
      session: Object.freeze({
        ref: Object.freeze({ ...SESSION_REF, revision: 2 }),
        record: Object.freeze({ core: Object.freeze({ ownerNamespaceDigest: RUNTIME_IDENTITY.namespaceDigest }) }),
      }),
    });
    await expect(api.inspect({ scope: { kind: "session", sessionRef: SESSION_REF }, itemLimit: 16 }))
      .rejects.toMatchObject({ code: "RECOVERY_EVIDENCE_CORRUPT" });
    expect(calls.getSession).toHaveBeenCalledWith(SESSION_REF.id);
    expect(calls.list).not.toHaveBeenCalled();
    expect(calls.inspectHost).not.toHaveBeenCalled();
    expect(calls.now).not.toHaveBeenCalled();
  });

  it("rejects malformed Host truth as evidence corruption and never samples the clock", async () => {
    const { api, calls } = fixture({
      hostTruth: Object.freeze({
        schemaVersion: 1,
        manifestDigest: D("2"),
        negotiatedDigest: D("3"),
        capabilities: Object.freeze([
          Object.freeze({ id: "z-capability", major: 1, minor: 0 }),
          Object.freeze({ id: "a-capability", major: 1, minor: 0 }),
        ]),
      }),
    });
    await expect(api.inspect({ scope: { kind: "runtime" }, itemLimit: 16 }))
      .rejects.toMatchObject({ code: "RECOVERY_EVIDENCE_CORRUPT" });
    expect(calls.inspectHost).toHaveBeenCalledOnce();
    expect(calls.now).not.toHaveBeenCalled();
  });

  it("rejects malformed closed dependencies with the stable factory code", () => {
    expect(() => createM2SessionRecoveryStatusApiV1({ runtimeIdentity: RUNTIME_IDENTITY } as never))
      .toThrowError(expect.objectContaining({ code: "RUNTIME_OPTIONS_INVALID" }));
  });

  it("keeps 32/33/64 Attempt bounds and rejects the 65th without truncation", () => {
    for (const count of [32, 33, 64]) {
      const observation = buildRecoveryOperationObservationV1(observationSeed(count, true));
      expect(observation.attempts).toHaveLength(count);
      expect(observation.controllingAttemptRef).toEqual(observation.attempts.at(-1)?.ref);
    }
    expect(() => buildRecoveryOperationObservationV1(observationSeed(65, true)))
      .toThrowError(expect.objectContaining({ code: "RECOVERY_EVIDENCE_CORRUPT" }));
  });

  it("classifies retryable failed evidence as resumable with and without dispatch and degrades first", () => {
    const classifier = createRecoveryClassifier();
    const truth = buildRecoveryCapabilityTruthV1({
      schemaVersion: 1,
      manifestDigest: D("c"),
      negotiatedDigest: D("d"),
      verdicts: [],
    });
    for (const dispatch of [false, true]) {
      const observation = buildRecoveryOperationObservationV1(observationSeed(1, dispatch));
      expect(classifier.classify({ observation, capabilities: truth })).toMatchObject({
        decision: "resumable",
        health: "complete",
      });
      const degradedSeed = observationSeed(1, dispatch);
      const degraded = buildRecoveryOperationObservationV1({
        ...degradedSeed,
        event: Object.freeze({
          kind: "gap",
          streamRef: Object.freeze({ kind: "event-stream", id: "stream-retryable", revision: 1 }),
          reliablePrefixDigest: D("8"),
          gapDigest: D("9"),
        }),
        coverage: Object.freeze({
          ...degradedSeed.coverage,
          event: "unavailable",
        }),
      });
      expect(classifier.classify({ observation: degraded, capabilities: truth })).toMatchObject({
        decision: "reconciliation_required",
        health: "degraded",
      });
    }
  });

  it("rejects running plus retry-ineligible failed durable state before event, capability and clock", async () => {
    const operationRef = Object.freeze({ kind: "operation" as const, id: "operation-invalid-retry", revision: 2 });
    const attempt = Object.freeze({
      schemaVersion: 1,
      id: "attempt-invalid-retry",
      revision: 1,
      ordinal: 1,
      state: "failed",
      usageReceiptRefs: Object.freeze([]),
      usageReceiptDigests: Object.freeze([]),
      resultResourceRefs: Object.freeze([]),
      terminal: Object.freeze({
        kind: "failed",
        terminalFingerprint: D("e"),
        errorCode: "provider_failed",
        retryEligible: false,
      }),
    });
    const operation = Object.freeze({
      schemaVersion: 1,
      ref: operationRef,
      kind: "model",
      sessionRef: SESSION_REF,
      state: "running",
      inputFingerprint: D("f"),
      attempts: Object.freeze([attempt]),
      createdAtMs: 100,
      updatedAtMs: 200,
    });
    const envelope = Object.freeze({
      ref: Object.freeze({ kind: "operation.aggregate", id: operationRef.id, revision: operationRef.revision }),
      ownerDigest: RUNTIME_IDENTITY.namespaceDigest,
      valueDigest: D("1"),
      record: Object.freeze({
        schemaVersion: 1,
        operation,
        lastAcceptedClock: Object.freeze({ wallTimeMs: 200, monotonicMs: 20, clockFingerprint: D("2") }),
        commandFacts: Object.freeze([Object.freeze({}), Object.freeze({})]),
      }),
    });
    const { api, calls } = fixture({ operationPage: Object.freeze({ items: Object.freeze([envelope]), snapshotDigest: D("3") }) });
    await expect(api.inspect({ scope: { kind: "runtime" }, itemLimit: 16 }))
      .rejects.toMatchObject({ code: "RECOVERY_EVIDENCE_CORRUPT" });
    expect(calls.inspectEvents).not.toHaveBeenCalled();
    expect(calls.inspectHost).not.toHaveBeenCalled();
    expect(calls.now).not.toHaveBeenCalled();
  });

  it("runs the non-empty production read path across pagination, total counts and terminal Event binding", async () => {
    const resource = manifest("resource-production");
    const terminal = terminalEnvelope({ id: "operation-terminal", updatedAtMs: 3_000, resource });
    const running = openEnvelope("operation-running", 2_000);
    const retryable = openEnvelope("operation-retryable-page", 1_000, true);
    const snapshotDigest = D("f");
    const harness = productionFixture({
      pages: Object.freeze([
        Object.freeze({
          items: Object.freeze([running, terminal.envelope]),
          snapshotDigest,
          nextCursor: "page-1",
        }),
        Object.freeze({ items: Object.freeze([retryable]), snapshotDigest }),
      ]),
      events: new Map([[terminal.intent.eventId, terminal.event]]),
      resources: new Map([[`${resource.ref.id}\0${resource.ref.revision}`, resource]]),
      controls: new Map([[`${resource.ref.id}\0${resource.ref.revision}`, control(resource, "purging")]]),
    });

    const snapshot = await harness.api.inspect({ scope: { kind: "runtime" }, itemLimit: 1 });
    expect(snapshot).toMatchObject({
      status: "running",
      runningOperationCount: 2,
      terminalLocalPendingCount: 1,
      reconciliationRequiredCount: 0,
      degradedOperationCount: 0,
      cleanupPendingCount: 1,
      resourceReconciliationRequiredCount: 0,
      truncated: true,
      items: [{ operationRef: terminal.envelope.record.operation.ref, decision: "terminal_local" }],
    });
    expect(harness.calls.list).toHaveBeenCalledTimes(2);
    expect(harness.calls.list.mock.calls[0]![0]).not.toHaveProperty("cursor");
    expect(harness.calls.list.mock.calls[1]![0]).toMatchObject({ cursor: "page-1", limit: 200 });
    expect(harness.calls.eventInspect).toHaveBeenCalledOnce();
    expect(harness.calls.getPublished).toHaveBeenCalledOnce();
    expect(harness.calls.getControl).toHaveBeenCalledOnce();
    expect(harness.calls.inspectHost).toHaveBeenCalledOnce();
    expect(harness.calls.now).toHaveBeenCalledOnce();

    const resourceFact = resourceProjection([
      { manifest: resource, published: "found", control: control(resource, "purging") },
    ]);
    const operation = terminal.envelope.record.operation;
    const attempt = operation.attempts[0]!;
    const expectedSeed: RecoveryOperationObservationSeedV1 = Object.freeze({
      schemaVersion: 1,
      context: "live",
      operation: Object.freeze({
        schemaVersion: 1,
        ref: operation.ref,
        sessionRef: operation.sessionRef,
        state: operation.state,
        updatedAtMs: operation.updatedAtMs,
        aggregateDigest: terminal.envelope.valueDigest,
        terminalBindingDigest: operation.terminal!.terminalFingerprint,
      }),
      attempts: Object.freeze([Object.freeze({
        schemaVersion: 1,
        ref: Object.freeze({ kind: "attempt", id: attempt.id, revision: attempt.revision }),
        operationRef: operation.ref,
        state: attempt.state,
        ordinal: attempt.ordinal,
        aggregateDigest: terminal.envelope.valueDigest,
        dispatchFenceDigest: attempt.dispatchFingerprint!,
        terminalBindingDigest: attempt.terminal!.terminalFingerprint,
      })]),
      controllingAttemptRef: Object.freeze({ kind: "attempt", id: attempt.id, revision: attempt.revision }),
      externalOutcome: Object.freeze({
        kind: "terminal-receipt",
        terminal: "completed",
        dispatchFenceDigest: attempt.dispatchFingerprint!,
        receiptDigest: attempt.terminal!.terminalFingerprint,
        terminalBindingDigest: attempt.terminal!.terminalFingerprint,
      }),
      event: Object.freeze({
        kind: "complete",
        streamRef: terminal.intent.streamRef,
        lastSequence: terminal.event.sequence,
        tailDigest: terminal.event.digest,
        terminalEventBindingDigest: operation.terminal!.terminalFingerprint,
      }),
      resource: resourceFact.resource,
      coverage: Object.freeze({
        operation: "complete",
        event: "complete",
        resource: "complete",
        externalOutcome: "complete",
      }),
      requiredCapabilities: Object.freeze([]),
    });
    const truth = buildRecoveryCapabilityTruthV1({
      schemaVersion: 1,
      manifestDigest: D("c"),
      negotiatedDigest: D("d"),
      verdicts: Object.freeze([]),
    });
    const expected = createRecoveryClassifier().classify({
      observation: buildRecoveryOperationObservationV1(expectedSeed),
      capabilities: truth,
    });
    const withoutBinding = createRecoveryClassifier().classify({
      observation: buildRecoveryOperationObservationV1({
        ...expectedSeed,
        event: Object.freeze({
          kind: "complete",
          streamRef: terminal.intent.streamRef,
          lastSequence: terminal.event.sequence,
          tailDigest: terminal.event.digest,
        }),
      }),
      capabilities: truth,
    });
    expect(snapshot.items[0]?.classificationDigest).toBe(expected.classificationDigest);
    expect(snapshot.items[0]?.classificationDigest).not.toBe(withoutBinding.classificationDigest);
    for (const spy of Object.values(harness.mutations)) expect(spy).not.toHaveBeenCalled();
  });

  it("uses the real Atomic, Journal and Tauri Resource adapters without recovery mutation across restart and concurrency", async () => {
    const harness = await realProductionHarness();
    const restartedApi = harness.createRecovery();
    let snapshots: Awaited<ReturnType<typeof harness.api.inspect>>[];
    try {
      snapshots = await Promise.all([
        harness.api.inspect({ scope: { kind: "runtime" }, itemLimit: 16 }),
        harness.api.inspect({ scope: { kind: "runtime" }, itemLimit: 16 }),
        restartedApi.inspect({ scope: { kind: "runtime" }, itemLimit: 16 }),
      ]);
    } catch (error) {
      const code = typeof error === "object" && error !== null
        ? Object.getOwnPropertyDescriptor(error, "code")?.value
        : undefined;
      throw new Error(`real recovery inspect failed:${String(code)}:list=${harness.recoveryCalls.list.mock.calls.length}:event=${harness.journalCalls.inspectAppend.mock.calls.length}:published=${harness.resourceBridge.item04ResultResourceGetPublished.mock.calls.length}:host=${harness.recoveryCalls.inspectHost.mock.calls.length}`);
    }
    const left = snapshots[0]!;
    const concurrent = snapshots[1]!;
    const restarted = snapshots[2]!;
    expect(left.items).toEqual(concurrent.items);
    expect(left.items).toEqual(restarted.items);
    expect(left.runningOperationCount).toBe(concurrent.runningOperationCount);
    expect(left.runningOperationCount).toBe(restarted.runningOperationCount);
    expect(left).not.toBe(concurrent);
    expect(left.items).not.toBe(concurrent.items);
    expect(left).toMatchObject({
      status: "idle",
      runningOperationCount: 0,
      terminalLocalPendingCount: 0,
      reconciliationRequiredCount: 0,
      degradedOperationCount: 0,
      cleanupPendingCount: 0,
      resourceReconciliationRequiredCount: 0,
      truncated: false,
    });

    const operation = harness.envelope.record.operation;
    const attempt = operation.attempts[0]!;
    const resourceFact = resourceProjection([{
      manifest: harness.resource,
      published: "found",
      control: harness.resourceControl,
    }]);
    const expectedSeed: RecoveryOperationObservationSeedV1 = Object.freeze({
      schemaVersion: 1,
      context: "live",
      operation: Object.freeze({
        schemaVersion: 1,
        ref: operation.ref,
        sessionRef: operation.sessionRef,
        state: operation.state,
        updatedAtMs: operation.updatedAtMs,
        aggregateDigest: harness.envelope.valueDigest,
        terminalBindingDigest: operation.terminal!.terminalFingerprint,
      }),
      attempts: Object.freeze([Object.freeze({
        schemaVersion: 1,
        ref: Object.freeze({ kind: "attempt", id: attempt.id, revision: attempt.revision }),
        operationRef: operation.ref,
        state: attempt.state,
        ordinal: attempt.ordinal,
        aggregateDigest: harness.envelope.valueDigest,
        dispatchFenceDigest: attempt.dispatchFingerprint!,
        terminalBindingDigest: attempt.terminal!.terminalFingerprint,
      })]),
      controllingAttemptRef: Object.freeze({ kind: "attempt", id: attempt.id, revision: attempt.revision }),
      externalOutcome: Object.freeze({
        kind: "terminal-receipt",
        terminal: "completed",
        dispatchFenceDigest: attempt.dispatchFingerprint!,
        receiptDigest: attempt.terminal!.terminalFingerprint,
        terminalBindingDigest: attempt.terminal!.terminalFingerprint,
      }),
      event: Object.freeze({
        kind: "complete",
        streamRef: harness.intent.streamRef,
        lastSequence: harness.eventReceipt.sequence,
        tailDigest: harness.eventReceipt.digest,
        terminalEventBindingDigest: operation.terminal!.terminalFingerprint,
      }),
      resource: resourceFact.resource,
      coverage: Object.freeze({
        operation: "complete",
        event: "complete",
        resource: "complete",
        externalOutcome: "complete",
      }),
      requiredCapabilities: Object.freeze([]),
    });
    const truth = buildRecoveryCapabilityTruthV1({
      schemaVersion: 1,
      manifestDigest: D("5"),
      negotiatedDigest: D("6"),
      verdicts: Object.freeze([]),
    });
    const expected = createRecoveryClassifier().classify({
      observation: buildRecoveryOperationObservationV1(expectedSeed),
      capabilities: truth,
    });
    const withoutBinding = createRecoveryClassifier().classify({
      observation: buildRecoveryOperationObservationV1({
        ...expectedSeed,
        event: Object.freeze({
          kind: "complete",
          streamRef: harness.intent.streamRef,
          lastSequence: harness.eventReceipt.sequence,
          tailDigest: harness.eventReceipt.digest,
        }),
      }),
      capabilities: truth,
    });
    expect(left.items[0]?.classificationDigest).toBe(expected.classificationDigest);
    expect(left.items[0]?.classificationDigest).not.toBe(withoutBinding.classificationDigest);

    expect(harness.recoveryCalls.list).toHaveBeenCalledTimes(3);
    expect(harness.resourceBridge.item04ResultResourceGetPublished).toHaveBeenCalledTimes(3);
    expect(harness.resourceBridge.item04ResultResourceGetControl).toHaveBeenCalledTimes(3);
    expect(harness.journalCalls.inspectAppend).toHaveBeenCalledTimes(harness.mutationBaselines.journalInspect + 3);
    expect(harness.recoveryCalls.inspectHost).toHaveBeenCalledTimes(3);
    expect(harness.recoveryCalls.now).toHaveBeenCalledTimes(3);
    expect(harness.atomicCalls.commit).toHaveBeenCalledTimes(harness.mutationBaselines.atomicCommit);
    expect(harness.leaseCalls.acquire).toHaveBeenCalledTimes(harness.mutationBaselines.leaseAcquire);
    expect(harness.leaseCalls.release).toHaveBeenCalledTimes(harness.mutationBaselines.leaseRelease);
    expect(harness.journalCalls.append).toHaveBeenCalledTimes(harness.mutationBaselines.journalAppend);
    for (const spy of [
      harness.resourceBridge.item04ResultResourceCapabilities,
      harness.resourceBridge.item04ResultResourceInspectWrite,
      harness.resourceBridge.item04ResultResourceBeginStage,
      harness.resourceBridge.item04ResultResourceAppendChunk,
      harness.resourceBridge.item04ResultResourceFinalizeIndex,
      harness.resourceBridge.item04ResultResourcePublish,
      harness.resourceBridge.item04ResultResourceListPublished,
      harness.resourceBridge.item04ResultResourceReadChunk,
    ]) expect(spy).not.toHaveBeenCalled();
  });

  it("fences abort returned during getPublished before getControl", async () => {
    const resource = manifest("resource-abort-published");
    const terminal = terminalEnvelope({ id: "operation-abort-published", updatedAtMs: 4_000, resource });
    const controller = new AbortController();
    const harness = productionFixture({
      pages: [Object.freeze({ items: [terminal.envelope], snapshotDigest: D("1") })],
      events: new Map([[terminal.intent.eventId, terminal.event]]),
      resources: new Map([[`${resource.ref.id}\0${resource.ref.revision}`, resource]]),
      controls: new Map([[`${resource.ref.id}\0${resource.ref.revision}`, control(resource, "available")]]),
      getPublished: async () => {
        controller.abort();
        return resource;
      },
    });
    await expect(harness.api.inspect({ scope: { kind: "runtime" }, itemLimit: 16, signal: controller.signal }))
      .rejects.toMatchObject({ code: "RECOVERY_STATUS_CANCELLED" });
    expect(harness.calls.getPublished).toHaveBeenCalledOnce();
    expect(harness.calls.getControl).not.toHaveBeenCalled();
    expect(harness.calls.inspectHost).not.toHaveBeenCalled();
    expect(harness.calls.now).not.toHaveBeenCalled();
    for (const spy of Object.values(harness.mutations)) expect(spy).not.toHaveBeenCalled();
  });

  it("fences abort returned during getControl before the next resource I/O", async () => {
    const first = manifest("resource-abort-control-a");
    const second = manifest("resource-abort-control-b");
    const terminal = terminalEnvelope({
      id: "operation-abort-control",
      updatedAtMs: 4_100,
      resource: first,
      additionalResources: [second],
    });
    const controller = new AbortController();
    const controls = new Map([
      [`${first.ref.id}\0${first.ref.revision}`, control(first, "available")],
      [`${second.ref.id}\0${second.ref.revision}`, control(second, "available")],
    ]);
    const harness = productionFixture({
      pages: [Object.freeze({ items: [terminal.envelope], snapshotDigest: D("2") })],
      events: new Map([[terminal.intent.eventId, terminal.event]]),
      resources: new Map([
        [`${first.ref.id}\0${first.ref.revision}`, first],
        [`${second.ref.id}\0${second.ref.revision}`, second],
      ]),
      controls,
      getControl: async (ref) => {
        const value = controls.get(`${ref.id}\0${ref.revision}`) ?? null;
        controller.abort();
        return value;
      },
    });
    await expect(harness.api.inspect({ scope: { kind: "runtime" }, itemLimit: 16, signal: controller.signal }))
      .rejects.toMatchObject({ code: "RECOVERY_STATUS_CANCELLED" });
    expect(harness.calls.getPublished).toHaveBeenCalledOnce();
    expect(harness.calls.getControl).toHaveBeenCalledOnce();
    expect(harness.calls.inspectHost).not.toHaveBeenCalled();
    expect(harness.calls.now).not.toHaveBeenCalled();
  });

  it("keeps restart and concurrent production inspections deterministic without shared snapshots", async () => {
    const resource = manifest("resource-restart");
    const terminal = terminalEnvelope({ id: "operation-restart", updatedAtMs: 5_000, resource });
    const input = Object.freeze({
      pages: Object.freeze([Object.freeze({ items: Object.freeze([terminal.envelope]), snapshotDigest: D("3") })]),
      events: new Map([[terminal.intent.eventId, terminal.event]]),
      resources: new Map([[`${resource.ref.id}\0${resource.ref.revision}`, resource]]),
      controls: new Map([[`${resource.ref.id}\0${resource.ref.revision}`, control(resource, "available")]]),
    });
    const current = productionFixture(input);
    const [left, right] = await Promise.all([
      current.api.inspect({ scope: { kind: "runtime" }, itemLimit: 16 }),
      current.api.inspect({ scope: { kind: "runtime" }, itemLimit: 16 }),
    ]);
    const restarted = productionFixture(input);
    const afterRestart = await restarted.api.inspect({ scope: { kind: "runtime" }, itemLimit: 16 });
    expect(left).toEqual(right);
    expect(left).toEqual(afterRestart);
    expect(left).not.toBe(right);
    expect(left.items).not.toBe(right.items);
    expect(left.stateDigest).toBe(afterRestart.stateDigest);
    for (const spy of [...Object.values(current.mutations), ...Object.values(restarted.mutations)]) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it("preserves only the four recognized recovery codes from source and capability ports", async () => {
    const recognized = [
      "SESSION_NOT_FOUND",
      "RECOVERY_CAPABILITY_MISSING",
      "RECOVERY_STATUS_CANCELLED",
      "RECOVERY_EVIDENCE_CORRUPT",
    ] as const;
    const unrecognized = [
      "REVISION_CONFLICT",
      "HOST_RESPONSE_INVALID",
      "STORAGE_CORRUPT",
      "UNKNOWN_FAILURE",
    ] as const;
    for (const phase of ["source", "capability"] as const) {
      for (const code of [...recognized, ...unrecognized]) {
        const calls = {
          list: vi.fn(async () => {
            if (phase === "source") throw Object.freeze({ code });
            return Object.freeze({ items: Object.freeze([]), snapshotDigest: D("4") });
          }),
          host: vi.fn(async () => {
            if (phase === "capability") throw Object.freeze({ code });
            return Object.freeze({
              schemaVersion: 1,
              manifestDigest: D("5"),
              negotiatedDigest: D("6"),
              capabilities: Object.freeze([]),
            });
          }),
          now: vi.fn(() => Object.freeze({ wallTimeMs: 100, monotonicMs: 10, clockFingerprint: D("7") })),
        };
        const api = createM2SessionRecoveryStatusApiV1({
          runtimeIdentity: RUNTIME_IDENTITY,
          sessionRead: { getSession: async () => null },
          operationRead: { list: calls.list },
          eventRead: { inspectRetainedIntents: async () => { throw new Error("unused"); } },
          resourceRead: {
            getPublished: async () => { throw new Error("unused"); },
            getControl: async () => { throw new Error("unused"); },
          },
          hostCapabilityTruth: { inspect: calls.host },
          clock: { now: calls.now },
        } as never);
        await expect(api.inspect({ scope: { kind: "runtime" }, itemLimit: 1 })).rejects.toMatchObject({
          code: recognized.includes(code as typeof recognized[number]) ? code : "RECOVERY_EVIDENCE_CORRUPT",
        });
        if (phase === "source") expect(calls.host).not.toHaveBeenCalled();
        expect(calls.now).not.toHaveBeenCalled();
      }
      const rawCalls = {
        list: vi.fn(async () => {
          if (phase === "source") throw new Error("raw-source");
          return Object.freeze({ items: Object.freeze([]), snapshotDigest: D("8") });
        }),
        host: vi.fn(async () => {
          if (phase === "capability") throw new Error("raw-capability");
          return Object.freeze({ schemaVersion: 1, manifestDigest: D("9"), negotiatedDigest: D("a"), capabilities: [] });
        }),
      };
      const rawApi = createM2SessionRecoveryStatusApiV1({
        runtimeIdentity: RUNTIME_IDENTITY,
        sessionRead: { getSession: async () => null },
        operationRead: { list: rawCalls.list },
        eventRead: { inspectRetainedIntents: async () => { throw new Error("unused"); } },
        resourceRead: {
          getPublished: async () => { throw new Error("unused"); },
          getControl: async () => { throw new Error("unused"); },
        },
        hostCapabilityTruth: { inspect: rawCalls.host },
        clock: { now: () => Object.freeze({ wallTimeMs: 100, monotonicMs: 10, clockFingerprint: D("b") }) },
      } as never);
      await expect(rawApi.inspect({ scope: { kind: "runtime" }, itemLimit: 1 }))
        .rejects.toMatchObject({ code: "RECOVERY_EVIDENCE_CORRUPT" });
    }
  });

  it("folds the exact resource closure across available, cleanup and unknown precedence", () => {
    expect(resourceProjection([])).toEqual({ resource: { kind: "not-required" }, coverage: "not-required" });
    const available = manifest("resource-a");
    const purging = manifest("resource-b");
    const purged = manifest("resource-c");
    const complete = resourceProjection([{ manifest: available, published: "found", control: control(available, "available") }]);
    const cleanup = resourceProjection([{ manifest: purging, published: "found", control: control(purging, "purging") }]);
    expect(complete).toMatchObject({ resource: { kind: "complete", publishedCount: 1, staging: "none" }, coverage: "complete" });
    expect(cleanup).toMatchObject({ resource: { kind: "cleanup-pending" }, coverage: "complete" });
    expect(resourceProjection([{ manifest: purged, published: "found", control: control(purged, "purged-pending") }]))
      .toMatchObject({ resource: { kind: "cleanup-pending" }, coverage: "complete" });
    expect(resourceProjection([{ manifest: available, published: "absent", control: control(available, "available") }]))
      .toMatchObject({ resource: { kind: "outcome-unknown" }, coverage: "unavailable" });
    expect(resourceProjection([{ manifest: available, published: "unavailable", control: "unavailable" }]))
      .toMatchObject({ resource: { kind: "outcome-unknown" }, coverage: "unavailable" });
    const mixedUnknown = resourceProjection([
      { manifest: purging, published: "found", control: control(purging, "purging") },
      { manifest: purged, published: "found", control: control(purged, "purged-complete") },
    ]);
    expect(mixedUnknown).toMatchObject({ resource: { kind: "outcome-unknown" }, coverage: "unavailable" });
    expect([
      complete.resource.kind === "complete" ? complete.resource.bindingSetDigest : "",
      cleanup.resource.kind === "cleanup-pending" ? cleanup.resource.bindingSetDigest : "",
      mixedUnknown.resource.kind === "outcome-unknown" ? mixedUnknown.resource.stageBindingDigest : "",
      mixedUnknown.resource.kind === "outcome-unknown" ? mixedUnknown.resource.unknownFactDigest : "",
    ]).toEqual([
      "sha256:dd176a38b5e59b89119017f6537dce0e488751ea36fc69b6dbbe5b5aa0cc8794",
      "sha256:f9200b3d212b8e6753f5e62ea86c9f82106ab2bc9901375f11ade2d8ce6983bc",
      "sha256:ebd72b0b38997547e5975f2806d67367b320422563cb07ba0cce51b3e5381b8d",
      "sha256:39c1825951f45b49306882cca023f2fed3767ab26e96b6d9813054cf11ea28b3",
    ]);
  });

  it("accepts 1024/1025/4096 resource refs and rejects 4097 without truncation", () => {
    for (const count of [1_024, 1_025, 4_096]) {
      const values = Array.from({ length: count }, (_, index) => ({
        manifest: Object.freeze({ ref: Object.freeze({
          kind: "result-resource" as const,
          id: `resource-${index.toString().padStart(4, "0")}`,
          revision: 1,
        }) }),
      }));
      const result = buildRecoveryResourceProjectionV1({
        sessionRef: SESSION_REF,
        expectedRefs: values.map((value) => value.manifest.ref),
        reads: values.map((value) => Object.freeze({
          ref: value.manifest.ref,
          published: Object.freeze({ kind: "absent" as const }),
          control: Object.freeze({ kind: "absent" as const }),
        })),
      });
      expect(result.resource.kind).toBe("outcome-unknown");
    }
    const tooMany = Array.from({ length: 4_097 }, (_, index) => Object.freeze({
      kind: "result-resource" as const,
      id: `resource-${index.toString().padStart(4, "0")}`,
      revision: 1,
    }));
    expect(() => buildRecoveryResourceProjectionV1({ sessionRef: SESSION_REF, expectedRefs: tooMany, reads: [] }))
      .toThrowError(expect.objectContaining({ code: "RECOVERY_EVIDENCE_CORRUPT" }));
  });
});
