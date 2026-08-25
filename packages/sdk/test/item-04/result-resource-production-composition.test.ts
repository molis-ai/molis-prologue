import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { composeTauriItem04ResultResourceApplication } from "../../src/composition/item04-result-resource-application.js";
import type { PrologueHost } from "../../src/host/contract.js";
import { createRuntimeHostError, type RuntimeHostError } from "../../src/host/errors.js";
import {
  ITEM04_RESULT_RESOURCE_STORE_SOURCE,
  type Item04ResultResourceStoreSource,
} from "../../src/host/tauri/item04-result-resource.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type RuntimeIdentity } from "../../src/kernel/identity.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import {
  canonicalizeSessionStoredRecordV1,
  createAtomicSessionRepository,
} from "../../src/session/adapters/atomic-session-repository.js";
import { createOperationRepository } from "../../src/session/adapters/atomic-operation-repository.js";
import { createResultResourceProductionBindings } from "../../src/session/adapters/result-resource-bindings.js";
import { createOperationApplicationService } from "../../src/session/core/application/operation-service.js";
import { createResultResourceApplicationService } from "../../src/session/core/application/result-resource-service.js";
import { createSessionApplicationService } from "../../src/session/core/application/session-service.js";
import {
  computeResultResourceManifestDigest,
  type ResultResourcePublishedManifestV1,
  type Sha256Digest,
} from "../../src/session/core/domain/result-resource.js";
import type { ResultResourceStorePort } from "../../src/session/core/ports/result-resource-store.js";
import type { ResultResourceSessionBindingPort } from "../../src/session/core/ports/result-resource-prerequisites.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createLeaseStoreKernel } from "../../src/storage/lease-store.js";

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-124";
  sourceContractVersion: "CTR-ITEM-04-121/r2";
  sessionFence: Readonly<{
    ownerNamespaceDigest: `sha256:${string}`;
    sessionId: string;
    revision: number;
    state: "active";
    valueDigest: `sha256:${string}`;
    expectedResourceFenceDigest: `sha256:${string}`;
  }>;
  classificationRows: readonly Readonly<{
    caseId: string;
    family: "session" | "attempt" | "host" | "corrupt";
    given: string;
    expectedCode: string;
    store: 0;
    clock: 0;
    body: 0;
  }>[];
  producerRows: readonly Readonly<{
    caseId: string;
    sameAttemptRef: true;
    sameFence: boolean;
    expectedCode: string | null;
    getPublished?: 1;
    otherStore?: 0;
    clock?: 0;
    body?: 0;
    expectedRevision?: 2;
  }>[];
  stateRelationRows: readonly Readonly<{ caseId: string; expectedCode: string | null }>[];
  recoveryRows: readonly Readonly<{
    caseId: string;
    expectedRevision?: 1;
    bodyAcquires?: 1;
    expectedCode?: "IDEMPOTENCY_CONFLICT";
    inspectWrite?: 1;
    beginStage?: 0;
    publish?: 0;
    body?: 0;
  }>[];
  securityRows: readonly Readonly<{ caseId: string; expectedCode: string }>[];
}>;

const FIXTURE = JSON.parse(readFileSync(
  new URL("../fixtures/item-04/result-resource-production-composition-v1.json", import.meta.url),
  "utf8",
)) as Fixture;
const ENCODER = new TextEncoder();
const IDENTITY: RuntimeIdentity = Object.freeze({
  app: Object.freeze({ appId: "prologue.fixture", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
  ownerSubjectId: "fixture-owner",
  runtimeInstanceId: "runtime-item04-025",
  namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.fixture", ownerSubjectId: "fixture-owner" }),
});
const OWNER = Object.freeze({ appId: IDENTITY.app.appId, ownerSubjectId: IDENTITY.ownerSubjectId });
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session-main", revision: 1 });

function digest(value: string | Uint8Array): Sha256Digest {
  return sha256Digest(typeof value === "string" ? ENCODER.encode(value) : value);
}

function errorCode(error: unknown): unknown {
  return typeof error === "object" && error !== null
    ? Object.getOwnPropertyDescriptor(error, "code")?.value
    : undefined;
}

async function captured(run: () => Promise<unknown>): Promise<unknown> {
  try {
    return await run();
  } catch (error) {
    return error;
  }
}

async function seededStep<T>(label: string, promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (error) {
    throw new Error(`${label}:${String(errorCode(error))}`);
  }
}

function seededFactory<T>(label: string, create: () => T): T {
  try {
    return create();
  } catch (error) {
    throw new Error(`${label}:${String(errorCode(error))}`);
  }
}

function resourceChunkDigest(index: number, bytes: Uint8Array): Sha256Digest {
  const prefix = ENCODER.encode("prologue.resource.chunk.v1\0");
  const ordinal = new Uint8Array(8);
  new DataView(ordinal.buffer).setBigUint64(0, BigInt(index), false);
  const input = new Uint8Array(prefix.byteLength + ordinal.byteLength + bytes.byteLength);
  input.set(prefix);
  input.set(ordinal, prefix.byteLength);
  input.set(bytes, prefix.byteLength + ordinal.byteLength);
  return sha256Digest(input);
}

async function seedCanonicalTruth() {
  let time = 100;
  const clock = Object.freeze({
    now() {
      time += 1;
      return Object.freeze({ wallTimeMs: time, monotonicMs: time, clockFingerprint: "clock-item04-025" });
    },
  });
  const leaseKernel = seededFactory("lease-kernel", () => createLeaseStoreKernel({ clock }));
  const atomicKernel = seededFactory("atomic-kernel", () => createAtomicStoreKernel({
    cursorEpoch: digest("item04-025-atomic"),
    assertCurrentFence: (fence) => leaseKernel.assertCurrentFence(fence),
  }));
  const atomicStore = Object.freeze({
    get: atomicKernel.get.bind(atomicKernel),
    list: atomicKernel.list.bind(atomicKernel),
    commit: atomicKernel.commit.bind(atomicKernel),
  });
  const leaseStore = Object.freeze({
    acquire: leaseKernel.acquire.bind(leaseKernel),
    renew: leaseKernel.renew.bind(leaseKernel),
    release: leaseKernel.release.bind(leaseKernel),
  });
  const sessionRepository = seededFactory("session-repository", () => createAtomicSessionRepository({ runtimeIdentity: IDENTITY, atomicStore }));
  const sessions = seededFactory("session-service", () => createSessionApplicationService({
    runtimeIdentity: IDENTITY,
    repository: sessionRepository,
    effects: Object.freeze({
      sampleClock: () => clock.now(),
      async provisionSessionKeyScope(): Promise<never> { throw new Error("unused"); },
      async destroySessionKeyScope(): Promise<never> { throw new Error("unused"); },
    }),
  }));
  const session = await seededStep("session-create", sessions.create({
    sessionId: SESSION_REF.id,
    persistence: "ephemeral",
    idempotencyKey: "create-session-main",
  }));
  const operationRepository = seededFactory("operation-repository", () => createOperationRepository({
    runtimeIdentity: IDENTITY,
    atomicStore,
    leaseStore,
  }));
  const operations = seededFactory("operation-service", () => createOperationApplicationService({
    runtimeIdentity: IDENTITY,
    repository: operationRepository,
    effects: Object.freeze({ sampleClock: () => clock.now() }),
  }));

  async function dispatch(operationId: string, attemptId: string, key: string) {
    const prepared = await seededStep(`${key}-prepare`, operations.prepare({
      kind: "model_call",
      sessionRef: session.ref,
      operationId,
      inputFingerprint: digest(`${key}:input`),
      idempotencyKey: `${key}:prepare`,
    }));
    const attempted = await seededStep(`${key}-attempt`, operations.prepareAttempt({
      operationRef: prepared.committedOperationRef,
      attemptId,
      idempotencyKey: `${key}:attempt`,
    }));
    return seededStep(`${key}-dispatch`, operations.markDispatched({
      operationRef: attempted.committedOperationRef,
      attemptRef: attempted.changedAttemptRef!,
      dispatchFingerprint: digest(`${key}:provider-dispatch`),
      idempotencyKey: `${key}:dispatch`,
    }));
  }

  const dispatchedA = await dispatch("operation-a", "shared-attempt", "a");
  const terminalResultRef = Object.freeze({ kind: "result-resource" as const, id: "resource-production", revision: 1 });
  const settledA = await seededStep("a-settle", operations.settleAttempt({
    operationRef: dispatchedA.committedOperationRef,
    attemptRef: dispatchedA.changedAttemptRef!,
    outcome: Object.freeze({ kind: "completed" as const, terminalResultRef }),
    usageReceiptRefs: Object.freeze([
      Object.freeze({ kind: "usage-receipt" as const, id: "usage-operation-a", revision: 1 }),
    ]),
    usageReceiptDigests: Object.freeze([digest("a:usage")]),
    resultResourceRefs: Object.freeze([terminalResultRef]),
    terminalFingerprint: digest("a:terminal"),
    idempotencyKey: "a:settle",
  }));
  const dispatchedR = await dispatch("operation-receiving", "receiving-attempt", "receiving");
  const receivingR = await seededStep("receiving-transition", operations.markReceiving({
    operationRef: dispatchedR.committedOperationRef,
    attemptRef: dispatchedR.changedAttemptRef!,
    acceptedEventDigest: digest("receiving:event"),
    idempotencyKey: "receiving:transition",
  }));
  const dispatchedB = await dispatch("operation-b", "shared-attempt", "b");
  return Object.freeze({
    clock,
    atomicStore,
    leaseStore,
    sessionRepository,
    operationRepository,
    sessions,
    session,
    dispatchedA,
    settledA,
    dispatchedR,
    receivingR,
    dispatchedB,
  });
}

function productionStoreSource(options: Readonly<{
  beginResponseLossOnce?: boolean;
  publishResponseLossOnce?: boolean;
}> = {}) {
  const stages = new Map<string, Readonly<{ commandFingerprint: Sha256Digest; acceptedClock: Readonly<{ wallTimeMs: number; monotonicMs: number; clockFingerprint: string }>; chunks: Uint8Array[] }>>();
  const manifests = new Map<string, ResultResourcePublishedManifestV1>();
  const commands = new Map<string, Readonly<{ commandFingerprint: Sha256Digest; manifest: ResultResourcePublishedManifestV1 }>>();
  const stagingCommands = new Map<string, Readonly<{
    commandFingerprint: Sha256Digest;
    stageRef: string;
    nextChunkIndex: number;
    durableBytes: number;
    acceptedClock: Readonly<{ wallTimeMs: number; monotonicMs: number; clockFingerprint: string }>;
  }>>();
  let beginResponseLossPending = options.beginResponseLossOnce === true;
  let publishResponseLossPending = options.publishResponseLossOnce === true;
  let bodyCalls = 0;
  const calls = { capabilities: 0, inspectWrite: 0, beginStage: 0, appendChunk: 0, finalizeIndex: 0, publish: 0, getPublished: 0, getControl: 0, listPublished: 0, readChunk: 0 };
  const bridge = Object.freeze({
    async item04ResultResourceCapabilities() {
      calls.capabilities += 1;
      return Object.freeze({ schemaVersion: 1, maxResourceBytes: 1_048_576, maxOpenStages: 8 });
    },
    async item04ResultResourceInspectWrite(input: unknown) {
      calls.inspectWrite += 1;
      const key = Object.getOwnPropertyDescriptor(input as object, "idempotencyKey")?.value as string;
      const command = commands.get(key);
      if (command) return Object.freeze({ kind: "published", commandFingerprint: command.commandFingerprint, manifest: command.manifest, replayed: true });
      const staging = stagingCommands.get(key);
      return staging ? Object.freeze({ kind: "staging", ...staging }) : Object.freeze({ kind: "absent" });
    },
    async item04ResultResourceBeginStage(input: unknown) {
      calls.beginStage += 1;
      const commandFingerprint = Object.getOwnPropertyDescriptor(input as object, "commandFingerprint")?.value as Sha256Digest;
      const idempotencyKey = Object.getOwnPropertyDescriptor(input as object, "idempotencyKey")?.value as string;
      const acceptedClock = Object.getOwnPropertyDescriptor(input as object, "clockReading")?.value as Readonly<{ wallTimeMs: number; monotonicMs: number; clockFingerprint: string }>;
      const stageRef = `stage-${stages.size + 1}`;
      stages.set(stageRef, { commandFingerprint, acceptedClock, chunks: [] });
      stagingCommands.set(idempotencyKey, Object.freeze({ commandFingerprint, stageRef, nextChunkIndex: 0, durableBytes: 0, acceptedClock }));
      if (beginResponseLossPending) {
        beginResponseLossPending = false;
        throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
      }
      return Object.freeze({ stageRef, nextChunkIndex: 0, acceptedClock, replayed: false });
    },
    async item04ResultResourceAppendChunk(input: unknown) {
      calls.appendChunk += 1;
      bodyCalls += 1;
      const stageRef = Object.getOwnPropertyDescriptor(input as object, "stageRef")?.value as string;
      const chunkIndex = Object.getOwnPropertyDescriptor(input as object, "chunkIndex")?.value as number;
      const bytes = Uint8Array.from(Buffer.from(Object.getOwnPropertyDescriptor(input as object, "bytesBase64")?.value as string, "base64"));
      const stage = stages.get(stageRef)!;
      stage.chunks.push(bytes);
      const durableBytes = stage.chunks.reduce((total, item) => total + item.byteLength, 0);
      for (const [key, staging] of stagingCommands) {
        if (staging.stageRef === stageRef) stagingCommands.set(key, Object.freeze({ ...staging, nextChunkIndex: chunkIndex + 1, durableBytes }));
      }
      return Object.freeze({ chunkIndex, chunkDigest: resourceChunkDigest(chunkIndex, bytes), durableBytes, replayed: false });
    },
    async item04ResultResourceFinalizeIndex(input: unknown) {
      calls.finalizeIndex += 1;
      const stageRef = Object.getOwnPropertyDescriptor(input as object, "stageRef")?.value as string;
      const stage = stages.get(stageRef)!;
      const bytes = Uint8Array.from(stage.chunks.flatMap((item) => [...item]));
      return Object.freeze({ chunkIndexRootDigest: digest(`index:${stageRef}`), contentDigest: digest(bytes), indexPageCount: 1, replayed: false });
    },
    async item04ResultResourcePublish(input: unknown) {
      calls.publish += 1;
      const idempotencyKey = Object.getOwnPropertyDescriptor(input as object, "idempotencyKey")?.value as string;
      const commandFingerprint = Object.getOwnPropertyDescriptor(input as object, "commandFingerprint")?.value as Sha256Digest;
      const body = Object.getOwnPropertyDescriptor(input as object, "manifest")?.value as Omit<ResultResourcePublishedManifestV1, "manifestDigest">;
      const manifest = Object.freeze({ ...body, manifestDigest: computeResultResourceManifestDigest(body) });
      manifests.set(`${manifest.ref.id}\0${manifest.ref.revision}`, manifest);
      commands.set(idempotencyKey, { commandFingerprint, manifest });
      stagingCommands.delete(idempotencyKey);
      if (publishResponseLossPending) {
        publishResponseLossPending = false;
        throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
      }
      return Object.freeze({ manifest, replayed: false });
    },
    async item04ResultResourceGetPublished(input: unknown) {
      calls.getPublished += 1;
      const ref = Object.getOwnPropertyDescriptor(input as object, "ref")?.value as ExactRef<"result-resource">;
      return manifests.get(`${ref.id}\0${ref.revision}`) ?? null;
    },
    async item04ResultResourceGetControl(input: unknown) {
      calls.getControl += 1;
      const ref = Object.getOwnPropertyDescriptor(input as object, "ref")?.value as ExactRef<"result-resource">;
      const manifest = manifests.get(`${ref.id}\0${ref.revision}`);
      return manifest ? Object.freeze({ schemaVersion: 1, ref: manifest.ref, sessionRef: manifest.sessionRef, manifestDigest: manifest.manifestDigest, retentionRevision: 1, retention: manifest.retention, updatedAtMs: manifest.updatedAtMs, state: "available" }) : null;
    },
    async item04ResultResourceListPublished() { calls.listPublished += 1; return Object.freeze({ manifests: Object.freeze([]) }); },
    async item04ResultResourceReadChunk(): Promise<never> { calls.readChunk += 1; throw new Error("unused"); },
  });
  const source: Item04ResultResourceStoreSource = Object.freeze({
    getOwner: () => OWNER,
    getBridge: () => bridge,
    requireCommand: () => undefined,
    quarantine(error: RuntimeHostError): never { throw error; },
  });
  return Object.freeze({ source, manifests, commands, calls, bodyCalls: () => bodyCalls });
}

function hostWithSource(
  seeded: Awaited<ReturnType<typeof seedCanonicalTruth>>,
  source: Item04ResultResourceStoreSource,
  overrides: Readonly<{
    clock?: PrologueHost["clock"];
    atomicStore?: PrologueHost["atomicStore"];
  }> = {},
): PrologueHost {
  const host: PrologueHost = {
    async handshake(): Promise<never> { throw new Error("already ready"); },
    authorizedRoot: Object.freeze({}) as never,
    policyReceipt: Object.freeze({}) as never,
    clock: overrides.clock ?? seeded.clock,
    atomicStore: overrides.atomicStore ?? seeded.atomicStore,
    journalStore: Object.freeze({}) as never,
    leaseStore: seeded.leaseStore,
    secureContent: Object.freeze({}) as never,
    schema: Object.freeze({}) as never,
  };
  Object.defineProperty(host, ITEM04_RESULT_RESOURCE_STORE_SOURCE, {
    configurable: false,
    enumerable: false,
    writable: false,
    value: source,
  });
  return Object.freeze(host);
}

function unavailableStore(calls: { store: number }): ResultResourceStorePort {
  const hit = (): never => { calls.store += 1; throw new Error("unexpected-store"); };
  return Object.freeze({
    capabilities: async () => hit(),
    inspectWrite: async () => hit(),
    beginStage: async () => hit(),
    appendChunk: async () => hit(),
    finalizeIndex: async () => hit(),
    publish: async () => hit(),
    getPublished: async () => hit(),
    getControl: async () => hit(),
    listPublished: async () => hit(),
    openVerifiedRead: () => hit(),
  });
}

describe("ITEM-04 production ResultResource binding and composition", () => {
  it("loads the literal FX-ITEM-04-124 error and producer matrix", () => {
    expect(FIXTURE).toMatchObject({ schemaVersion: 1, fixtureId: "FX-ITEM-04-124", sourceContractVersion: "CTR-ITEM-04-121/r2" });
    expect(FIXTURE.classificationRows).toHaveLength(15);
    expect(FIXTURE.producerRows).toHaveLength(2);
    expect(FIXTURE.stateRelationRows).toHaveLength(8);
    expect(FIXTURE.recoveryRows).toHaveLength(4);
    expect(FIXTURE.securityRows).toHaveLength(4);
    expect(FIXTURE.classificationRows.every((row) => row.store === 0 && row.clock === 0 && row.body === 0)).toBe(true);
  });

  it("uses direct Operation get, keeps caller refs, and recovers dispatch/receiving facts after later aggregate revisions", async () => {
    const seeded = await seedCanonicalTruth();
    let sessionGets = 0;
    let operationGets = 0;
    let operationLists = 0;
    const bindings = createResultResourceProductionBindings({
      runtimeIdentity: IDENTITY,
      sessionRepository: Object.freeze({
        ...seeded.sessionRepository,
        async getSession(id: string) { sessionGets += 1; return seeded.sessionRepository.getSession(id); },
      }),
      operationRepository: Object.freeze({
        ...seeded.operationRepository,
        async get(id: string) { operationGets += 1; return seeded.operationRepository.get(id); },
        async list(input: Parameters<typeof seeded.operationRepository.list>[0]) { operationLists += 1; return seeded.operationRepository.list(input); },
      }),
    });
    const session = await seededStep("bind-session", bindings.sessionBindings.bindForResource({ sessionRef: seeded.session.ref, mode: "attempt-output" }));
    const retainedSession = await seeded.sessionRepository.getSession(seeded.session.ref.id);
    expect(IDENTITY.namespaceDigest).toBe(FIXTURE.sessionFence.ownerNamespaceDigest);
    expect(retainedSession?.valueDigest).toBe(FIXTURE.sessionFence.valueDigest);
    if (!retainedSession) throw new Error("missing retained Session");
    const rawRecord = structuredClone(retainedSession.record);
    const canonicalized = canonicalizeSessionStoredRecordV1(rawRecord);
    const secondCanonicalized = canonicalizeSessionStoredRecordV1(rawRecord);
    expect(sha256Digest(canonicalized.bytes)).toBe(retainedSession.valueDigest);
    expect(canonicalized.record).not.toBe(rawRecord);
    expect(canonicalized.record.core).not.toBe(rawRecord.core);
    expect(canonicalized.bytes).not.toBe(secondCanonicalized.bytes);
    expect(canonicalized.bytes).toEqual(secondCanonicalized.bytes);
    expect(Object.isFrozen(canonicalized)).toBe(true);
    expect(Object.isFrozen(canonicalized.record)).toBe(true);
    expect(Object.isFrozen(canonicalized.record.core)).toBe(true);
    (rawRecord as unknown as { core: { state: "purging" } }).core.state = "purging";
    expect(canonicalized.record.core.state).toBe("active");
    expect(session.resourceFenceDigest).toBe(FIXTURE.sessionFence.expectedResourceFenceDigest);
    const retained = await seeded.operationRepository.get(seeded.dispatchedA.committedOperationRef.id);
    expect(retained).not.toBeNull();
    expect(Object.keys(retained!.record.operation).sort()).toEqual([
      "attempts", "createdAtMs", "inputFingerprint", "kind", "ref", "schemaVersion", "sessionRef", "state", "terminal", "updatedAtMs",
    ]);
    expect(retained!.record.operation.ref).toEqual(seeded.settledA.committedOperationRef);
    expect(retained!.record.operation.state).toBe("completed");
    const dispatch = await seededStep("bind-dispatch", bindings.attemptBindings.bindDispatchedAttempt({
      operationRef: seeded.dispatchedA.committedOperationRef,
      attemptRef: seeded.dispatchedA.changedAttemptRef!,
      sessionRef: seeded.session.ref,
      purpose: "resource-create",
    }));
    const receivingDispatch = await seededStep("bind-receiving-dispatch", bindings.attemptBindings.bindDispatchedAttempt({
      operationRef: seeded.dispatchedR.committedOperationRef,
      attemptRef: seeded.dispatchedR.changedAttemptRef!,
      sessionRef: seeded.session.ref,
      purpose: "resource-create",
    }));
    const receiving = await seededStep("bind-receiving", bindings.attemptBindings.bindDispatchedAttempt({
      operationRef: seeded.receivingR.committedOperationRef,
      attemptRef: seeded.receivingR.changedAttemptRef!,
      sessionRef: seeded.session.ref,
      purpose: "resource-regenerate",
      sourceRef: Object.freeze({ kind: "result-resource", id: "source", revision: 1 }),
    }));
    expect(receiving.operationRef).toEqual(seeded.receivingR.committedOperationRef);
    expect(receiving.dispatchFenceDigest).toBe(receivingDispatch.dispatchFenceDigest);
    expect(operationGets).toBe(3);
    expect(operationLists).toBe(0);
    expect(sessionGets).toBe(1);

    const second = await bindings.attemptBindings.bindDispatchedAttempt({
      operationRef: seeded.dispatchedB.committedOperationRef,
      attemptRef: seeded.dispatchedB.changedAttemptRef!,
      sessionRef: seeded.session.ref,
      purpose: "resource-create",
    });
    expect(second.attemptRef.id).toBe(dispatch.attemptRef.id);
    expect(second.dispatchFenceDigest).not.toBe(dispatch.dispatchFenceDigest);
    expect(operationGets).toBe(4);
    expect(operationLists).toBe(0);
  });

  it("accepts current archived Session truth and rejects current purging truth", async () => {
    const archivedTruth = await seedCanonicalTruth();
    const archived = await archivedTruth.sessions.setArchiveState({
      ref: archivedTruth.session.ref,
      expectedRevision: archivedTruth.session.ref.revision,
      targetState: "archived",
      idempotencyKey: "archive-session-main",
    });
    const archivedBindings = createResultResourceProductionBindings({
      runtimeIdentity: IDENTITY,
      sessionRepository: archivedTruth.sessionRepository,
      operationRepository: archivedTruth.operationRepository,
    });
    const archivedBinding = await archivedBindings.sessionBindings.bindForResource({
      sessionRef: archived.ref,
      mode: "attempt-output",
    });
    expect(archivedBinding).toMatchObject({ sessionRef: archived.ref, stateAtFence: "archived" });

    const purgingTruth = await seedCanonicalTruth();
    const purging = await purgingTruth.sessions.beginPurge({
      ref: purgingTruth.session.ref,
      expectedRevision: purgingTruth.session.ref.revision,
      idempotencyKey: "purge-session-main",
    });
    const purgingBindings = createResultResourceProductionBindings({
      runtimeIdentity: IDENTITY,
      sessionRepository: purgingTruth.sessionRepository,
      operationRepository: purgingTruth.operationRepository,
    });
    const observed = await captured(() => purgingBindings.sessionBindings.bindForResource({
      sessionRef: purging.ref,
      mode: "attempt-output",
    }));
    expect(errorCode(observed)).toBe("RESOURCE_NOT_FOUND");
  });

  it("classifies the FX-ITEM-04-124 families through production repository bindings", async () => {
    const seeded = await seedCanonicalTruth();
    const sessionEnvelope = await seeded.sessionRepository.getSession(seeded.session.ref.id);
    const operationEnvelope = await seeded.operationRepository.get(seeded.dispatchedA.committedOperationRef.id);
    if (!sessionEnvelope || !operationEnvelope) throw new Error("missing canonical truth");
    const foreignIdentity: RuntimeIdentity = Object.freeze({
      app: IDENTITY.app,
      ownerSubjectId: "foreign-owner",
      runtimeInstanceId: "runtime-item04-025-foreign",
      namespaceDigest: deriveOwnerNamespaceDigest({
        appId: IDENTITY.app.appId,
        ownerSubjectId: "foreign-owner",
      }),
    });
    const foreignRepository = seededFactory("foreign-session-repository", () => createAtomicSessionRepository({
      runtimeIdentity: foreignIdentity,
      atomicStore: seeded.atomicStore,
    }));
    const foreignSessions = seededFactory("foreign-session-service", () => createSessionApplicationService({
      runtimeIdentity: foreignIdentity,
      repository: foreignRepository,
      effects: Object.freeze({
        sampleClock: () => seeded.clock.now(),
        async provisionSessionKeyScope(): Promise<never> { throw new Error("unused"); },
        async destroySessionKeyScope(): Promise<never> { throw new Error("unused"); },
      }),
    }));
    await seededStep("foreign-session-create", foreignSessions.create({
      sessionId: SESSION_REF.id,
      persistence: "ephemeral",
      idempotencyKey: "create-foreign-session-main",
    }));
    const foreignSessionEnvelope = await foreignRepository.getSession(SESSION_REF.id);
    if (!foreignSessionEnvelope) throw new Error("missing canonical foreign truth");
    for (const row of FIXTURE.classificationRows) {
      let sessionGets = 0;
      let operationGets = 0;
      const repositoryError = row.family === "host" || row.caseId === "STORAGE-CORRUPT" || row.caseId === "HOST-RESPONSE"
        ? createRuntimeHostError(row.given as Parameters<typeof createRuntimeHostError>[0])
        : undefined;
      const sessionRepository = Object.freeze({
        async getSession() {
          sessionGets += 1;
          if (repositoryError) throw repositoryError;
          if (row.caseId === "SESSION-MISSING") return null;
          if (row.caseId === "SESSION-CORRUPT") return Object.freeze({});
          if (row.caseId === "SESSION-VALUE-DIGEST-TAMPER") return Object.freeze({ ...sessionEnvelope, valueDigest: digest("tampered-session-envelope") });
          if (row.caseId === "SESSION-OWNER-TUPLE-TAMPER") return Object.freeze({
            ...sessionEnvelope,
            record: Object.freeze({ ...sessionEnvelope.record, core: Object.freeze({
              ...sessionEnvelope.record.core,
              owner: Object.freeze({ ...sessionEnvelope.record.core.owner, ownerSubjectId: "tampered-owner" }),
            }) }),
          });
          if (row.caseId === "SESSION-FOREIGN") return foreignSessionEnvelope;
          return sessionEnvelope;
        },
      }) as unknown as typeof seeded.sessionRepository;
      const operationRepository = Object.freeze({
        async get() {
          operationGets += 1;
          if (row.caseId === "ATTEMPT-MISSING") return null;
          if (row.caseId === "OPERATION-CORRUPT") return Object.freeze({});
          if (row.caseId === "ATTEMPT-FOREIGN") return Object.freeze({ ...operationEnvelope, ownerDigest: digest("foreign-operation-owner") });
          return operationEnvelope;
        },
      }) as unknown as typeof seeded.operationRepository;
      const bindings = createResultResourceProductionBindings({ runtimeIdentity: IDENTITY, sessionRepository, operationRepository });
      const calls = { store: 0, clock: 0, body: 0 };
      const api = createResultResourceApplicationService({
        store: unavailableStore(calls),
        sessionBindings: bindings.sessionBindings,
        attemptBindings: bindings.attemptBindings,
        clock: Object.freeze({ sampleClock() { calls.clock += 1; return Object.freeze({ wallTimeMs: 1, monotonicMs: 1, clockFingerprint: "clock" }); } }),
        ownerScope: OWNER,
      });
      const body = Object.freeze({ [Symbol.asyncIterator]() {
        calls.body += 1;
        return Object.freeze({ async next() { return Object.freeze({ done: true as const, value: undefined }); } });
      } });
      const observed = await captured(() => api.create({
        resourceId: `resource-binding-${row.caseId.toLowerCase()}`,
        sessionRef: row.caseId === "SESSION-STALE" ? Object.freeze({ ...seeded.session.ref, revision: 2 }) : seeded.session.ref,
        kind: "binary",
        mediaType: "application/octet-stream",
        chunks: body,
        declaredBytes: 0,
        maxBytes: 1,
        expectedContentDigest: digest(new Uint8Array()),
        lineage: Object.freeze([]),
        producedByOperationRef: row.caseId === "ATTEMPT-STALE"
          ? Object.freeze({ ...seeded.dispatchedA.committedOperationRef, revision: 2 })
          : seeded.dispatchedA.committedOperationRef,
        producedByAttemptRef: seeded.dispatchedA.changedAttemptRef!,
        retention: Object.freeze({ kind: "session" }),
        idempotencyKey: `binding-${row.caseId.toLowerCase()}`,
      }));
      expect(errorCode(observed), row.caseId).toBe(row.expectedCode);
      expect(calls, row.caseId).toEqual({ store: row.store, clock: row.clock, body: row.body });
      const attemptPath = row.family === "attempt" || row.caseId === "OPERATION-CORRUPT";
      expect(sessionGets, row.caseId).toBe(1);
      expect(operationGets, row.caseId).toBe(attemptPath ? 1 : 0);
    }
    const wrongSession = await captured(() => createResultResourceProductionBindings({
      runtimeIdentity: IDENTITY,
      sessionRepository: seeded.sessionRepository,
      operationRepository: seeded.operationRepository,
    }).attemptBindings.bindDispatchedAttempt({
      operationRef: seeded.dispatchedA.committedOperationRef,
      attemptRef: seeded.dispatchedA.changedAttemptRef!,
      sessionRef: Object.freeze({ kind: "session", id: "other-session", revision: 1 }),
      purpose: "resource-create",
    }));
    expect(errorCode(wrongSession)).toBe(FIXTURE.stateRelationRows.find((row) => row.caseId === "WRONG-SESSION")?.expectedCode);
  });

  it("rejects extra, accessor, and Proxy composition inputs before capturing Host dependencies", async () => {
    const seeded = await seedCanonicalTruth();
    const production = productionStoreSource();
    const host = hostWithSource(seeded, production.source);
    const extra = await captured(async () => composeTauriItem04ResultResourceApplication({ host, runtimeIdentity: IDENTITY, extra: true } as never));
    const accessor = Object.defineProperty({ runtimeIdentity: IDENTITY }, "host", {
      enumerable: true,
      get(): PrologueHost { throw new Error("host accessor must not run"); },
    });
    const accessorObserved = await captured(async () => composeTauriItem04ResultResourceApplication(accessor as never));
    const proxy = new Proxy({}, { ownKeys(): never { throw new Error("proxy trap"); } });
    const proxyObserved = await captured(async () => composeTauriItem04ResultResourceApplication(proxy as never));
    for (const [caseId, observed] of [["FACTORY-EXTRA", extra], ["FACTORY-ACCESSOR", accessorObserved], ["FACTORY-PROXY", proxyObserved]] as const) {
      expect(observed).toBeInstanceOf(TypeError);
      expect((observed as TypeError).message).toBe(FIXTURE.securityRows.find((row) => row.caseId === caseId)?.expectedCode);
    }
    expect(production.calls).toEqual({ capabilities: 0, inspectWrite: 0, beginStage: 0, appendChunk: 0, finalizeIndex: 0, publish: 0, getPublished: 0, getControl: 0, listPublished: 0, readChunk: 0 });
  });

  it("executes OWNER-DRIFT through production composition before Store, Clock, or body", async () => {
    const seeded = await seedCanonicalTruth();
    const production = productionStoreSource();
    const driftIdentity: RuntimeIdentity = Object.freeze({
      app: IDENTITY.app,
      ownerSubjectId: "fixture-owner-drift",
      runtimeInstanceId: "runtime-item04-025-owner-drift",
      namespaceDigest: deriveOwnerNamespaceDigest({
        appId: IDENTITY.app.appId,
        ownerSubjectId: "fixture-owner-drift",
      }),
    });
    let sessionStoreGets = 0;
    let clockCalls = 0;
    let bodyCalls = 0;
    const originalGet = seeded.atomicStore.get.bind(seeded.atomicStore);
    const trackedAtomicStore = Object.freeze({
      ...seeded.atomicStore,
      async get(input: Parameters<typeof originalGet>[0]) {
        sessionStoreGets += 1;
        return originalGet(input);
      },
    }) as unknown as PrologueHost["atomicStore"];
    const host = hostWithSource(seeded, production.source, {
      atomicStore: trackedAtomicStore,
      clock: Object.freeze({
        now() {
          clockCalls += 1;
          return seeded.clock.now();
        },
      }),
    });
    const api = composeTauriItem04ResultResourceApplication(Object.freeze({
      host,
      runtimeIdentity: driftIdentity,
    }));
    const chunks = Object.freeze({
      [Symbol.asyncIterator]() {
        bodyCalls += 1;
        return Object.freeze({ async next() { return Object.freeze({ done: true as const, value: undefined }); } });
      },
    });
    const observed = await captured(() => api.create({
      resourceId: "resource-owner-drift",
      sessionRef: seeded.session.ref,
      kind: "binary",
      mediaType: "application/octet-stream",
      chunks,
      declaredBytes: 0,
      maxBytes: 1,
      expectedContentDigest: digest(new Uint8Array()),
      lineage: Object.freeze([]),
      retention: Object.freeze({ kind: "session" }),
      idempotencyKey: "resource-owner-drift",
    }));
    expect(errorCode(observed)).toBe(
      FIXTURE.securityRows.find((row) => row.caseId === "OWNER-DRIFT")?.expectedCode,
    );
    expect(sessionStoreGets).toBe(1);
    expect(production.calls).toEqual({ capabilities: 0, inspectWrite: 0, beginStage: 0, appendChunk: 0, finalizeIndex: 0, publish: 0, getPublished: 0, getControl: 0, listPublished: 0, readChunk: 0 });
    expect(clockCalls).toBe(0);
    expect(bodyCalls).toBe(0);
  });

  it("maps all four failure families before ResultResource Store, Clock, or body", async () => {
    for (const row of FIXTURE.classificationRows) {
      const calls = { store: 0, clock: 0, body: 0 };
      const sessionFailure = row.caseId.startsWith("SESSION-");
      const portError = row.family === "host" || row.caseId === "STORAGE-CORRUPT" || row.caseId === "HOST-RESPONSE"
        ? createRuntimeHostError(row.given as Parameters<typeof createRuntimeHostError>[0])
        : Object.freeze({ code: row.expectedCode });
      const api = createResultResourceApplicationService({
        store: unavailableStore(calls),
        sessionBindings: Object.freeze({
          async bindForResource(input: Parameters<ResultResourceSessionBindingPort["bindForResource"]>[0]) {
            if (sessionFailure || row.family === "host" || row.caseId === "STORAGE-CORRUPT" || row.caseId === "HOST-RESPONSE") throw portError;
            return Object.freeze({ sessionRef: input.sessionRef, stateAtFence: "active" as const, resourceFenceDigest: digest("session-fence") });
          },
        }),
        attemptBindings: Object.freeze({ async bindDispatchedAttempt(): Promise<never> { throw portError; } }),
        clock: Object.freeze({ sampleClock() { calls.clock += 1; return Object.freeze({ wallTimeMs: 1, monotonicMs: 1, clockFingerprint: "clock" }); } }),
        ownerScope: OWNER,
      });
      const body = Object.freeze({
        [Symbol.asyncIterator]() {
          calls.body += 1;
          return Object.freeze({ async next() { return Object.freeze({ done: true as const, value: undefined }); } });
        },
      });
      const result = await captured(() => api.create({
        resourceId: `resource-${row.caseId.toLowerCase()}`,
        sessionRef: SESSION_REF,
        kind: "binary",
        mediaType: "application/octet-stream",
        chunks: body,
        declaredBytes: 0,
        maxBytes: 1,
        expectedContentDigest: digest(new Uint8Array()),
        lineage: Object.freeze([]),
        producedByOperationRef: Object.freeze({ kind: "operation", id: "operation-a", revision: 3 }),
        producedByAttemptRef: Object.freeze({ kind: "attempt", id: "shared-attempt", revision: 2 }),
        retention: Object.freeze({ kind: "session" }),
        idempotencyKey: `key-${row.caseId.toLowerCase()}`,
      }));
      expect(errorCode(result), row.caseId).toBe(row.expectedCode);
      expect(calls, row.caseId).toEqual({ store: row.store, clock: row.clock, body: row.body });
    }
  });

  it("composes Atomic/Lease/Clock and the 04-024 Store from one Host, then replays from historical dispatch truth", async () => {
    const seeded = await seedCanonicalTruth();
    const production = productionStoreSource();
    const host = hostWithSource(seeded, production.source);
    const api = composeTauriItem04ResultResourceApplication(Object.freeze({ host, runtimeIdentity: IDENTITY }));
    const bytes = Uint8Array.from([1, 2, 3, 4]);
    let bodyAcquires = 0;
    const input = Object.freeze({
      resourceId: "resource-production",
      sessionRef: seeded.session.ref,
      kind: "binary" as const,
      mediaType: "application/octet-stream",
      chunks: Object.freeze({
        [Symbol.asyncIterator]() {
          bodyAcquires += 1;
          let sent = false;
          return Object.freeze({
            async next() {
              if (sent) return Object.freeze({ done: true as const, value: undefined });
              sent = true;
              return Object.freeze({ done: false as const, value: bytes });
            },
          });
        },
      }),
      declaredBytes: bytes.byteLength,
      maxBytes: bytes.byteLength,
      expectedContentDigest: digest(bytes),
      lineage: Object.freeze([]),
      producedByOperationRef: seeded.dispatchedA.committedOperationRef,
      producedByAttemptRef: seeded.dispatchedA.changedAttemptRef!,
      retention: Object.freeze({ kind: "session" as const }),
      idempotencyKey: "resource-production-command",
    });
    const first = await api.create(input);
    expect(first.ref).toEqual({ kind: "result-resource", id: "resource-production", revision: 1 });
    expect(bodyAcquires).toBe(1);
    expect(production.bodyCalls()).toBe(1);
    const manifest = production.manifests.get(`resource-production\0${1}`)!;
    expect(manifest.producedByAttemptRef).toEqual(seeded.dispatchedA.changedAttemptRef);
    expect(Object.prototype.hasOwnProperty.call(manifest, "producedByOperationRef")).toBe(false);

    const restarted = composeTauriItem04ResultResourceApplication(Object.freeze({ host, runtimeIdentity: Object.freeze({ ...IDENTITY, runtimeInstanceId: "runtime-item04-025-restart" }) }));
    const replay = await restarted.create(input);
    expect(replay.ref).toEqual(first.ref);
    expect(bodyAcquires).toBe(1);
    expect(production.bodyCalls()).toBe(1);

    let regenerationBodyAcquires = 0;
    const regenerationChunks = Object.freeze({
      [Symbol.asyncIterator]() {
        regenerationBodyAcquires += 1;
        let sent = false;
        return Object.freeze({
          async next() {
            if (sent) return Object.freeze({ done: true as const, value: undefined });
            sent = true;
            return Object.freeze({ done: false as const, value: bytes });
          },
        });
      },
    });
    const beforeSameProducer = Object.freeze({ ...production.calls });
    const sameProducer = await captured(() => restarted.regenerate({
      sourceRef: first.ref,
      expectedRevision: 1,
      regenerationOperationRef: seeded.dispatchedA.committedOperationRef,
      regenerationAttemptRef: seeded.dispatchedA.changedAttemptRef!,
      sessionRef: seeded.session.ref,
      kind: "binary",
      mediaType: "application/octet-stream",
      chunks: regenerationChunks,
      declaredBytes: bytes.byteLength,
      maxBytes: bytes.byteLength,
      expectedContentDigest: digest(bytes),
      retention: Object.freeze({ kind: "session" as const }),
      idempotencyKey: "resource-production-same-producer",
    }));
    expect(errorCode(sameProducer)).toBe(FIXTURE.producerRows[0]?.expectedCode);
    expect(production.calls.getPublished - beforeSameProducer.getPublished).toBe(1);
    for (const method of ["capabilities", "inspectWrite", "beginStage", "appendChunk", "finalizeIndex", "publish", "getControl", "listPublished", "readChunk"] as const) {
      expect(production.calls[method] - beforeSameProducer[method], method).toBe(0);
    }
    expect(regenerationBodyAcquires).toBe(0);

    const regenerated = await restarted.regenerate({
      sourceRef: first.ref,
      expectedRevision: 1,
      regenerationOperationRef: seeded.dispatchedB.committedOperationRef,
      regenerationAttemptRef: seeded.dispatchedB.changedAttemptRef!,
      sessionRef: seeded.session.ref,
      kind: "binary",
      mediaType: "application/octet-stream",
      chunks: regenerationChunks,
      declaredBytes: bytes.byteLength,
      maxBytes: bytes.byteLength,
      expectedContentDigest: digest(bytes),
      retention: Object.freeze({ kind: "session" as const }),
      idempotencyKey: "resource-production-different-producer",
    });
    expect(regenerated.ref.revision).toBe(FIXTURE.producerRows[1]?.expectedRevision);
    expect(regenerationBodyAcquires).toBe(1);
    const regeneratedManifest = production.manifests.get(`resource-production\0${2}`)!;
    expect(regeneratedManifest.producedByAttemptRef).toEqual(seeded.dispatchedB.changedAttemptRef);
    expect(Object.prototype.hasOwnProperty.call(regeneratedManifest, "producedByOperationRef")).toBe(false);
  });

  it("recovers begin and publish response loss from 04-024 durable inspection without reacquiring body", async () => {
    for (const lossPoint of ["begin", "publish"] as const) {
      const seeded = await seedCanonicalTruth();
      const production = productionStoreSource(lossPoint === "begin"
        ? { beginResponseLossOnce: true }
        : { publishResponseLossOnce: true });
      const host = hostWithSource(seeded, production.source);
      const api = composeTauriItem04ResultResourceApplication(Object.freeze({ host, runtimeIdentity: IDENTITY }));
      const bytes = Uint8Array.from([9, 8, 7]);
      let bodyAcquires = 0;
      const input = Object.freeze({
        resourceId: `resource-${lossPoint}-loss`,
        sessionRef: seeded.session.ref,
        kind: "binary" as const,
        mediaType: "application/octet-stream",
        chunks: Object.freeze({
          [Symbol.asyncIterator]() {
            bodyAcquires += 1;
            let sent = false;
            return Object.freeze({ async next() {
              if (sent) return Object.freeze({ done: true as const, value: undefined });
              sent = true;
              return Object.freeze({ done: false as const, value: bytes });
            } });
          },
        }),
        declaredBytes: bytes.byteLength,
        maxBytes: bytes.byteLength,
        expectedContentDigest: digest(bytes),
        lineage: Object.freeze([]),
        producedByOperationRef: seeded.dispatchedA.committedOperationRef,
        producedByAttemptRef: seeded.dispatchedA.changedAttemptRef!,
        retention: Object.freeze({ kind: "session" as const }),
        idempotencyKey: `resource-${lossPoint}-loss-command`,
      });
      const recovered = await api.create(input);
      expect(recovered.ref).toEqual({ kind: "result-resource", id: `resource-${lossPoint}-loss`, revision: 1 });
      expect(bodyAcquires).toBe(1);
      expect(production.calls.beginStage).toBe(1);
      expect(production.calls.publish).toBe(1);
      expect(production.calls.inspectWrite).toBeGreaterThanOrEqual(2);

      const restarted = composeTauriItem04ResultResourceApplication(Object.freeze({
        host,
        runtimeIdentity: Object.freeze({ ...IDENTITY, runtimeInstanceId: `runtime-${lossPoint}-restart` }),
      }));
      expect((await restarted.create(input)).ref).toEqual(recovered.ref);
      expect(bodyAcquires).toBe(1);
      expect(production.calls.beginStage).toBe(1);
      expect(production.calls.publish).toBe(1);

      const conflictRow = FIXTURE.recoveryRows.find((row) => row.caseId === "SAME-KEY-DIFFERENT-COMMAND");
      if (!conflictRow) throw new Error("missing different-command recovery row");
      const beforeConflict = Object.freeze({ ...production.calls });
      const beforeConflictBody = bodyAcquires;
      const conflict = await captured(() => restarted.create(Object.freeze({
        ...input,
        mediaType: "application/vnd.prologue.different",
      })));
      expect(errorCode(conflict)).toBe(conflictRow.expectedCode);
      expect(production.calls.inspectWrite - beforeConflict.inspectWrite).toBe(conflictRow.inspectWrite);
      expect(production.calls.beginStage - beforeConflict.beginStage).toBe(conflictRow.beginStage);
      expect(production.calls.publish - beforeConflict.publish).toBe(conflictRow.publish);
      expect(bodyAcquires - beforeConflictBody).toBe(conflictRow.body);
    }
  });
});
