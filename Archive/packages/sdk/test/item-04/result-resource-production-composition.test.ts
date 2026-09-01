import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  composeItem04SessionOperationEventResourceV1,
  composeTauriItem04ResultResourceApplication,
} from "../../src/composition/item04-result-resource-application.js";
import type { PrologueHost } from "../../src/host/contract.js";
import { createRuntimeHostError, type RuntimeHostError } from "../../src/host/errors.js";
import {
  ITEM04_RESULT_RESOURCE_STORE_SOURCE,
  type Item04ResultResourceStoreSource,
} from "../../src/host/tauri/item04-result-resource.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type RuntimeIdentity } from "../../src/kernel/identity.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import { ATOMIC_BATCH_STORE } from "../../src/kernel/store.js";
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
import type { CanonicalEventId } from "../../src/session/core/domain/event.js";
import type { ResultResourceStorePort } from "../../src/session/core/ports/result-resource-store.js";
import type { ResultResourceSessionBindingPort } from "../../src/session/core/ports/result-resource-prerequisites.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createJournalStoreKernel } from "../../src/storage/journal-store.js";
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
  const journalStore = seededFactory("journal-kernel", () => createJournalStoreKernel({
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
    journalStore,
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

function unusedSecureContent(): PrologueHost["secureContent"] {
  const unused = async (): Promise<never> => {
    throw new Error("unused SecureContent method");
  };
  return Object.freeze({
    provisionKeyScope: unused,
    write: unused,
    authorizeUse: unused,
    destroy: unused,
    beginStage: unused,
    inspectStage: unused,
    publish: unused,
    listUnpublished: unused,
  });
}

function hostWithSource(
  seeded: Awaited<ReturnType<typeof seedCanonicalTruth>>,
  source: Item04ResultResourceStoreSource,
  overrides: Readonly<{
    clock?: PrologueHost["clock"];
    atomicStore?: PrologueHost["atomicStore"];
    secureContent?: PrologueHost["secureContent"];
  }> = {},
): PrologueHost {
  const host: PrologueHost = {
    async handshake(): Promise<never> { throw new Error("already ready"); },
    authorizedRoot: Object.freeze({}) as never,
    policyReceipt: Object.freeze({}) as never,
    clock: overrides.clock ?? seeded.clock,
    atomicStore: Object.prototype.hasOwnProperty.call(overrides, "atomicStore")
      ? overrides.atomicStore!
      : seeded.atomicStore,
    journalStore: seeded.journalStore,
    leaseStore: seeded.leaseStore,
    secureContent: overrides.secureContent ?? unusedSecureContent(),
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

type ReceiverSensitiveStore = Readonly<{
  store: PrologueHost["atomicStore"];
  calls: Readonly<{ get: number; list: number; commit: number }>;
  assertUnchanged(): void;
}>;

function receiverSensitiveStore(
  delegate: PrologueHost["atomicStore"],
): ReceiverSensitiveStore {
  const calls = { get: 0, list: 0, commit: 0 };
  const privateString = Object.freeze({ owner: "item-02" });
  const privateSymbol = Symbol("item-01-106-private");
  const privateSymbolValue = Object.freeze({ owner: "session-state" });
  const batchCompanion = Object.freeze({
    async commitBatch(): Promise<never> {
      throw new Error("batch companion must remain unreachable");
    },
    async inspectBatch(): Promise<never> {
      throw new Error("batch companion must remain unreachable");
    },
  });
  let store: PrologueHost["atomicStore"];
  const candidate = {
    get(this: unknown, input: unknown) {
      expect(this).toBe(store);
      calls.get += 1;
      return Reflect.apply(delegate.get, delegate, [input]);
    },
    list(this: unknown, input: unknown) {
      expect(this).toBe(store);
      calls.list += 1;
      return Reflect.apply(delegate.list, delegate, [input]);
    },
    commit(this: unknown, input: unknown) {
      expect(this).toBe(store);
      calls.commit += 1;
      return Reflect.apply(delegate.commit, delegate, [input]);
    },
    ownerPrivate: privateString,
    [privateSymbol]: privateSymbolValue,
  };
  Object.defineProperty(candidate, ATOMIC_BATCH_STORE, {
    configurable: false,
    enumerable: false,
    writable: false,
    value: batchCompanion,
  });
  store = Object.freeze(candidate) as unknown as PrologueHost["atomicStore"];
  const hiddenBefore = Object.getOwnPropertyDescriptor(store, ATOMIC_BATCH_STORE);
  const stringBefore = Object.getOwnPropertyDescriptor(store, "ownerPrivate");
  const symbolBefore = Object.getOwnPropertyDescriptor(store, privateSymbol);
  return Object.freeze({
    store,
    calls,
    assertUnchanged() {
      expect(Object.getOwnPropertyDescriptor(store, ATOMIC_BATCH_STORE)).toEqual(hiddenBefore);
      expect(Object.getOwnPropertyDescriptor(store, ATOMIC_BATCH_STORE)?.value).toBe(batchCompanion);
      expect(Object.getOwnPropertyDescriptor(store, "ownerPrivate")).toEqual(stringBefore);
      expect(Object.getOwnPropertyDescriptor(store, "ownerPrivate")?.value).toBe(privateString);
      expect(Object.getOwnPropertyDescriptor(store, privateSymbol)).toEqual(symbolBefore);
      expect(Object.getOwnPropertyDescriptor(store, privateSymbol)?.value).toBe(privateSymbolValue);
      expect(Object.getOwnPropertyDescriptor(store, ATOMIC_BATCH_STORE)).toMatchObject({
        configurable: false,
        enumerable: false,
        writable: false,
      });
    },
  });
}

type InvalidStoreCounters = {
  atomic: number;
  accessor: number;
  descriptorTrap: number;
  clock: number;
  resultSource: number;
  secureContent: number;
};

function validInvalidMatrixStore(calls: InvalidStoreCounters): Record<PropertyKey, unknown> {
  const method = () => {
    calls.atomic += 1;
    throw new Error("base store I/O must not run");
  };
  return { get: method, list: method, commit: method };
}

function invalidAtomicStoreCases(): readonly Readonly<{
  caseId: string;
  create(calls: InvalidStoreCounters): unknown;
}>[] {
  const rows: Array<Readonly<{
    caseId: string;
    create(calls: InvalidStoreCounters): unknown;
  }>> = [];
  for (const method of ["get", "list", "commit"] as const) {
    rows.push(
      Object.freeze({
        caseId: `${method}-missing`,
        create(calls: InvalidStoreCounters) {
          const store = validInvalidMatrixStore(calls);
          delete store[method];
          return store;
        },
      }),
      Object.freeze({
        caseId: `${method}-accessor`,
        create(calls: InvalidStoreCounters) {
          const store = validInvalidMatrixStore(calls);
          Object.defineProperty(store, method, {
            configurable: true,
            enumerable: true,
            get() {
              calls.accessor += 1;
              throw new Error("accessor must not run");
            },
          });
          return store;
        },
      }),
      Object.freeze({
        caseId: `${method}-non-function`,
        create(calls: InvalidStoreCounters) {
          const store = validInvalidMatrixStore(calls);
          store[method] = Object.freeze({});
          return store;
        },
      }),
      Object.freeze({
        caseId: `${method}-non-enumerable`,
        create(calls: InvalidStoreCounters) {
          const store = validInvalidMatrixStore(calls);
          Object.defineProperty(store, method, {
            configurable: true,
            enumerable: false,
            writable: true,
            value: store[method],
          });
          return store;
        },
      }),
    );
  }
  rows.push(
    Object.freeze({
      caseId: "function-shaped-root",
      create(calls: InvalidStoreCounters) {
        const store = function invalidFunctionStore(): void {
          calls.atomic += 1;
        } as unknown as Record<PropertyKey, unknown>;
        Object.assign(store, validInvalidMatrixStore(calls));
        return store;
      },
    }),
    Object.freeze({ caseId: "null-root", create: () => null }),
    Object.freeze({ caseId: "primitive-root", create: () => 42 }),
    Object.freeze({
      caseId: "descriptor-trap",
      create(calls: InvalidStoreCounters) {
        return new Proxy(validInvalidMatrixStore(calls), {
          getOwnPropertyDescriptor(): never {
            calls.descriptorTrap += 1;
            throw new Error("descriptor trap");
          },
        });
      },
    }),
    Object.freeze({
      caseId: "revoked-callable-bind",
      create(calls: InvalidStoreCounters) {
        const store = validInvalidMatrixStore(calls);
        const callable = Proxy.revocable(() => undefined, {});
        callable.revoke();
        store.get = callable.proxy;
        return store;
      },
    }),
  );
  return Object.freeze(rows);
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

  it("projects owner-private AtomicStore capabilities for both factories while preserving the raw receiver", async () => {
    const firstSeeded = await seedCanonicalTruth();
    const firstProduction = productionStoreSource();
    const firstStore = receiverSensitiveStore(firstSeeded.atomicStore);
    const driftIdentity: RuntimeIdentity = Object.freeze({
      app: IDENTITY.app,
      ownerSubjectId: "fixture-owner-projection-drift",
      runtimeInstanceId: "runtime-item01-106-projection-drift",
      namespaceDigest: deriveOwnerNamespaceDigest({
        appId: IDENTITY.app.appId,
        ownerSubjectId: "fixture-owner-projection-drift",
      }),
    });
    const firstApi = composeTauriItem04ResultResourceApplication(Object.freeze({
      host: hostWithSource(firstSeeded, firstProduction.source, { atomicStore: firstStore.store }),
      runtimeIdentity: driftIdentity,
    }));
    const firstObserved = await captured(() => firstApi.create(Object.freeze({
      resourceId: "resource-item01-106-receiver",
      sessionRef: firstSeeded.session.ref,
      kind: "binary" as const,
      mediaType: "application/octet-stream",
      chunks: Object.freeze({
        [Symbol.asyncIterator]() {
          throw new Error("body must not be acquired");
        },
      }),
      declaredBytes: 0,
      maxBytes: 1,
      expectedContentDigest: digest(new Uint8Array()),
      lineage: Object.freeze([]),
      retention: Object.freeze({ kind: "session" as const }),
      idempotencyKey: "item01-106-first-factory",
    })));
    expect(errorCode(firstObserved)).toBe("RESOURCE_NOT_FOUND");
    expect(firstStore.calls).toEqual({ get: 1, list: 0, commit: 0 });
    expect(firstProduction.calls).toEqual({ capabilities: 0, inspectWrite: 0, beginStage: 0, appendChunk: 0, finalizeIndex: 0, publish: 0, getPublished: 0, getControl: 0, listPublished: 0, readChunk: 0 });
    firstStore.assertUnchanged();

    const secondSeeded = await seedCanonicalTruth();
    const secondProduction = productionStoreSource();
    const secondStore = receiverSensitiveStore(secondSeeded.atomicStore);
    const kit = composeItem04SessionOperationEventResourceV1(Object.freeze({
      host: hostWithSource(secondSeeded, secondProduction.source, { atomicStore: secondStore.store }),
      runtimeIdentity: IDENTITY,
    }));
    const createSession = kit.sessions.create as unknown as typeof secondSeeded.sessions.create;
    const getSession = kit.sessions.get as unknown as typeof secondSeeded.sessions.get;
    const created = await createSession(Object.freeze({
      sessionId: "session-item01-106-receiver",
      persistence: "ephemeral",
      idempotencyKey: "item01-106-session-create",
    }));
    expect(await getSession(created.ref)).toMatchObject({ ref: created.ref });
    const page = await Reflect.apply(kit.recoveryDeps.list, kit.recoveryDeps, [Object.freeze({
      queryFingerprint: digest("item01-106-operation-list"),
      limit: 10,
    })]);
    expect(page).toMatchObject({ items: expect.any(Array) });
    expect(secondStore.calls.get).toBeGreaterThanOrEqual(2);
    expect(secondStore.calls.list).toBe(1);
    expect(secondStore.calls.commit).toBeGreaterThan(0);
    expect(secondProduction.calls).toEqual({ capabilities: 0, inspectWrite: 0, beginStage: 0, appendChunk: 0, finalizeIndex: 0, publish: 0, getPublished: 0, getControl: 0, listPublished: 0, readChunk: 0 });
    secondStore.assertUnchanged();
  });

  it("rejects the complete AtomicStore projection drift matrix before repository or Host I/O", async () => {
    const factories = Object.freeze([
      Object.freeze({ caseId: "result-resource", create: composeTauriItem04ResultResourceApplication }),
      Object.freeze({ caseId: "session-operation", create: composeItem04SessionOperationEventResourceV1 }),
    ]);
    for (const factory of factories) {
      for (const row of invalidAtomicStoreCases()) {
        const seeded = await seedCanonicalTruth();
        const production = productionStoreSource();
        const calls: InvalidStoreCounters = {
          atomic: 0,
          accessor: 0,
          descriptorTrap: 0,
          clock: 0,
          resultSource: 0,
          secureContent: 0,
        };
        const secureContent = new Proxy(Object.freeze({}), {
          get() {
            calls.secureContent += 1;
            throw new Error("secure content I/O must not run");
          },
        }) as unknown as PrologueHost["secureContent"];
        const guardedSource = new Proxy(production.source, {
          getOwnPropertyDescriptor(target, key) {
            calls.resultSource += 1;
            return Reflect.getOwnPropertyDescriptor(target, key);
          },
        });
        const host = hostWithSource(seeded, guardedSource, {
          atomicStore: row.create(calls) as PrologueHost["atomicStore"],
          clock: Object.freeze({
            now() {
              calls.clock += 1;
              throw new Error("clock I/O must not run");
            },
          }),
          secureContent,
        });
        const observed = await captured(async () => factory.create(Object.freeze({
          host,
          runtimeIdentity: IDENTITY,
        })));
        expect(observed, `${factory.caseId}:${row.caseId}`).toBeInstanceOf(TypeError);
        expect((observed as TypeError).message, `${factory.caseId}:${row.caseId}`).toBe("RUNTIME_OPTIONS_INVALID");
        expect(calls, `${factory.caseId}:${row.caseId}`).toEqual({
          atomic: 0,
          accessor: 0,
          descriptorTrap: row.caseId === "descriptor-trap" ? 1 : 0,
          clock: 0,
          resultSource: 0,
          secureContent: 0,
        });
        expect(production.calls, `${factory.caseId}:${row.caseId}`).toEqual({ capabilities: 0, inspectWrite: 0, beginStage: 0, appendChunk: 0, finalizeIndex: 0, publish: 0, getPublished: 0, getControl: 0, listPublished: 0, readChunk: 0 });
      }
    }
  });

  it("preserves the SecureContent receiver and Promise contract for encrypted Session creation", async () => {
    const seeded = await seedCanonicalTruth();
    const production = productionStoreSource();
    let observedReceiver: unknown;
    let provisionInput: Parameters<PrologueHost["secureContent"]["provisionKeyScope"]>[0] | undefined;
    const secureContent: PrologueHost["secureContent"] = Object.freeze({
      async provisionKeyScope(input) {
        observedReceiver = this;
        provisionInput = input;
        return Object.freeze({
          ref: Object.freeze({ kind: "secure-content" as const, id: "session-key-scope", revision: 1 }),
          digest: digest("session-key-scope"),
        });
      },
      async write(): Promise<never> { throw new Error("unused"); },
      async authorizeUse(): Promise<never> { throw new Error("unused"); },
      async destroy(input) {
        observedReceiver = this;
        return Object.freeze({
          ref: input.ref,
          keyDestroyed: true,
          cleanup: "complete" as const,
          idempotencyKey: input.idempotencyKey,
        });
      },
      async beginStage(): Promise<never> { throw new Error("unused"); },
      async inspectStage(): Promise<never> { throw new Error("unused"); },
      async publish(): Promise<never> { throw new Error("unused"); },
      async listUnpublished(): Promise<never> { throw new Error("unused"); },
    });
    const kit = composeItem04SessionOperationEventResourceV1(Object.freeze({
      host: hostWithSource(seeded, production.source, { secureContent }),
      runtimeIdentity: IDENTITY,
    }));
    const created = await kit.sessions.create(Object.freeze({
      sessionId: "session-secure-receiver",
      persistence: "encrypted",
      idempotencyKey: "session-secure-receiver-create",
    }));
    expect(created).toMatchObject({
      ref: Object.freeze({ kind: "session", id: "session-secure-receiver", revision: 1 }),
    });
    expect(observedReceiver).toBe(secureContent);
    expect(provisionInput).toMatchObject({
      owner: OWNER,
      purpose: "session",
      idempotencyKey: expect.any(String),
    });
  });

  it("keeps unavailable ResultResource get asynchronous and read synchronously stream-shaped", async () => {
    const seeded = await seedCanonicalTruth();
    const production = productionStoreSource();
    const hostWithoutResultResource: PrologueHost = Object.freeze({
      ...hostWithSource(seeded, production.source),
    });
    const kit = composeItem04SessionOperationEventResourceV1(Object.freeze({
      host: hostWithoutResultResource,
      runtimeIdentity: IDENTITY,
    }));
    const ref = Object.freeze({ kind: "result-resource" as const, id: "unavailable-resource", revision: 1 });
    const pendingGet = kit.resultResources.get(ref);
    expect(pendingGet).toBeInstanceOf(Promise);
    await expect(pendingGet).rejects.toMatchObject({ code: "RUNTIME_CAPABILITY_UNAVAILABLE" });

    const stream = kit.resultResources.read(Object.freeze({ ref }));
    expect(stream).not.toBeInstanceOf(Promise);
    expect(Reflect.ownKeys(stream)).toEqual(["next", "return", Symbol.asyncIterator]);
    expect(stream[Symbol.asyncIterator]()).toBe(stream);
    await expect(stream.next()).rejects.toMatchObject({ code: "RUNTIME_CAPABILITY_UNAVAILABLE" });
    await expect(stream.return()).rejects.toMatchObject({ code: "RUNTIME_CAPABILITY_UNAVAILABLE" });
  });

  it("routes all four repository factories through each factory's immutable closed projection", () => {
    const sourcePath = fileURLToPath(new URL(
      "../../src/composition/item04-result-resource-application.ts",
      import.meta.url,
    ));
    const program = ts.createProgram({
      rootNames: [sourcePath],
      options: {
        module: ts.ModuleKind.NodeNext,
        moduleResolution: ts.ModuleResolutionKind.NodeNext,
        noEmit: true,
        skipLibCheck: true,
        strict: true,
        target: ts.ScriptTarget.ES2024,
      },
    });
    const source = program.getSourceFile(sourcePath);
    if (!source) throw new Error("missing ITEM-04 production composition source");
    expect(program.getSyntacticDiagnostics(source)).toEqual([]);
    const checker = program.getTypeChecker();
    const resolveAlias = (symbol: ts.Symbol | undefined): ts.Symbol | undefined =>
      symbol && (symbol.flags & ts.SymbolFlags.Alias) !== 0
        ? checker.getAliasedSymbol(symbol)
        : symbol;
    const symbolAt = (identifier: ts.Identifier): ts.Symbol | undefined =>
      resolveAlias(checker.getSymbolAtLocation(identifier));
    const visit = (node: ts.Node, callback: (candidate: ts.Node) => void): void => {
      callback(node);
      node.forEachChild((child) => visit(child, callback));
    };
    const importedTarget = (name: string): ts.Symbol => {
      for (const statement of source.statements) {
        if (!ts.isImportDeclaration(statement)) continue;
        const bindings = statement.importClause?.namedBindings;
        if (!bindings || !ts.isNamedImports(bindings)) continue;
        const specifier = bindings.elements.find((item) => item.name.text === name);
        if (!specifier) continue;
        const symbol = symbolAt(specifier.name);
        if (symbol) return symbol;
      }
      throw new Error(`missing imported target ${name}`);
    };
    const topLevelFunction = (name: string): ts.FunctionDeclaration => {
      const found = source.statements.filter((statement): statement is ts.FunctionDeclaration =>
        ts.isFunctionDeclaration(statement) && statement.name?.text === name
      );
      expect(found, name).toHaveLength(1);
      const declaration = found[0];
      if (!declaration?.body) throw new Error(`missing body for ${name}`);
      return declaration;
    };
    const projectionHelper = topLevelFunction("projectBaseAtomicStore");
    const projectionHelperSymbol = symbolAt(projectionHelper.name!);
    if (!projectionHelperSymbol) throw new Error("missing projection helper symbol");
    const sessionRepositoryTarget = importedTarget("createAtomicSessionRepository");
    const operationRepositoryTarget = importedTarget("createOperationRepository");
    const containsSymbol = (node: ts.Node, expected: ts.Symbol): boolean => {
      let found = false;
      visit(node, (candidate) => {
        if (ts.isIdentifier(candidate) && symbolAt(candidate) === expected) found = true;
      });
      return found;
    };
    const assignmentWrites = (body: ts.Block, expected: ts.Symbol): ts.Node[] => {
      const writes: ts.Node[] = [];
      visit(body, (node) => {
        if (
          ts.isBinaryExpression(node) &&
          node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
          node.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
          containsSymbol(node.left, expected)
        ) {
          writes.push(node);
        }
        if (
          (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
          (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken) &&
          containsSymbol(node.operand, expected)
        ) {
          writes.push(node);
        }
        if (
          (ts.isForInStatement(node) || ts.isForOfStatement(node)) &&
          containsSymbol(node.initializer, expected)
        ) {
          writes.push(node);
        }
      });
      return writes;
    };
    const assertDirectConst = (
      declaration: ts.VariableDeclaration,
      body: ts.Block,
      label: string,
    ): void => {
      const declarationList = declaration.parent;
      if (!ts.isVariableDeclarationList(declarationList)) throw new Error(`${label} is not a variable declaration`);
      expect((declarationList.flags & ts.NodeFlags.Const) !== 0, label).toBe(true);
      const statement = declarationList.parent;
      if (!ts.isVariableStatement(statement)) throw new Error(`${label} is not a variable statement`);
      expect(statement.parent, label).toBe(body);
    };
    const assertRepositoryArgument = (
      call: ts.CallExpression,
      repositoryName: "sessionRepository" | "operationRepository",
      baseSymbol: ts.Symbol,
    ): void => {
      expect(call.arguments, repositoryName).toHaveLength(1);
      const freezeCall = call.arguments[0];
      if (!freezeCall || !ts.isCallExpression(freezeCall)) {
        throw new Error(`${repositoryName} argument is not Object.freeze`);
      }
      expect(freezeCall.questionDotToken, repositoryName).toBeUndefined();
      if (!ts.isPropertyAccessExpression(freezeCall.expression)) {
        throw new Error(`${repositoryName} freeze callee is not direct property access`);
      }
      expect(freezeCall.expression.questionDotToken, repositoryName).toBeUndefined();
      expect(freezeCall.expression.name.text, repositoryName).toBe("freeze");
      const objectIdentifier = freezeCall.expression.expression;
      if (!ts.isIdentifier(objectIdentifier) || objectIdentifier.text !== "Object") {
        throw new Error(`${repositoryName} freeze receiver is not global Object`);
      }
      const objectSymbol = checker.getSymbolAtLocation(objectIdentifier);
      expect(objectSymbol?.declarations?.length, repositoryName).toBeGreaterThan(0);
      expect(
        objectSymbol?.declarations?.every((declaration) => declaration.getSourceFile().isDeclarationFile),
        repositoryName,
      ).toBe(true);
      expect(freezeCall.arguments, repositoryName).toHaveLength(1);
      const literal = freezeCall.arguments[0];
      if (!literal || !ts.isObjectLiteralExpression(literal)) {
        throw new Error(`${repositoryName} freeze value is not an object literal`);
      }
      const expectedNames = repositoryName === "sessionRepository"
        ? ["runtimeIdentity", "atomicStore"]
        : ["runtimeIdentity", "atomicStore", "leaseStore"];
      expect(literal.properties, repositoryName).toHaveLength(expectedNames.length);
      literal.properties.forEach((property, index) => {
        const expectedName = expectedNames[index];
        if (expectedName === "atomicStore") {
          if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name)) {
            throw new Error(`${repositoryName} atomicStore is not an explicit property assignment`);
          }
          expect(property.name.text, repositoryName).toBe("atomicStore");
          if (!ts.isIdentifier(property.initializer)) {
            throw new Error(`${repositoryName} atomicStore is not a direct identifier`);
          }
          expect(property.initializer.text, repositoryName).toBe("baseAtomicStore");
          expect(symbolAt(property.initializer), repositoryName).toBe(baseSymbol);
          return;
        }
        if (!ts.isShorthandPropertyAssignment(property)) {
          throw new Error(`${repositoryName} ${expectedName} is not shorthand`);
        }
        expect(property.name.text, repositoryName).toBe(expectedName);
        expect(property.objectAssignmentInitializer, repositoryName).toBeUndefined();
      });
      const repositoryDeclaration = call.parent;
      if (!ts.isVariableDeclaration(repositoryDeclaration) || !ts.isIdentifier(repositoryDeclaration.name)) {
        throw new Error(`${repositoryName} call is not a direct declaration initializer`);
      }
      expect(repositoryDeclaration.name.text, repositoryName).toBe(repositoryName);
      assertDirectConst(repositoryDeclaration, repositoryDeclaration.parent.parent.parent as ts.Block, repositoryName);
    };

    for (const factoryName of [
      "composeTauriItem04ResultResourceApplication",
      "composeItem04SessionOperationEventResourceV1",
    ] as const) {
      const factory = topLevelFunction(factoryName);
      const body = factory.body!;
      const baseDeclarations: ts.VariableDeclaration[] = [];
      const extendedDeclarations: ts.VariableDeclaration[] = [];
      const sessionCalls: ts.CallExpression[] = [];
      const operationCalls: ts.CallExpression[] = [];
      visit(body, (node) => {
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
          if (node.name.text === "baseAtomicStore") baseDeclarations.push(node);
          if (node.name.text === "extendedAtomicStore") extendedDeclarations.push(node);
        }
        if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return;
        const resolved = symbolAt(node.expression);
        if (node.expression.text === "createAtomicSessionRepository" || resolved === sessionRepositoryTarget) {
          expect(resolved, `${factoryName}:session target`).toBe(sessionRepositoryTarget);
          expect(node.expression.text, `${factoryName}:session callee`).toBe("createAtomicSessionRepository");
          sessionCalls.push(node);
        }
        if (node.expression.text === "createOperationRepository" || resolved === operationRepositoryTarget) {
          expect(resolved, `${factoryName}:operation target`).toBe(operationRepositoryTarget);
          expect(node.expression.text, `${factoryName}:operation callee`).toBe("createOperationRepository");
          operationCalls.push(node);
        }
      });
      expect(baseDeclarations, `${factoryName}:base declaration`).toHaveLength(1);
      expect(extendedDeclarations, `${factoryName}:extended declaration`).toHaveLength(1);
      expect(sessionCalls, `${factoryName}:session calls`).toHaveLength(1);
      expect(operationCalls, `${factoryName}:operation calls`).toHaveLength(1);
      const baseDeclaration = baseDeclarations[0]!;
      const extendedDeclaration = extendedDeclarations[0]!;
      assertDirectConst(baseDeclaration, body, `${factoryName}:baseAtomicStore`);
      assertDirectConst(extendedDeclaration, body, `${factoryName}:extendedAtomicStore`);
      const baseSymbol = symbolAt(baseDeclaration.name as ts.Identifier);
      const extendedSymbol = symbolAt(extendedDeclaration.name as ts.Identifier);
      if (!baseSymbol || !extendedSymbol) throw new Error(`${factoryName} projection symbols are missing`);
      const initializer = baseDeclaration.initializer;
      if (!initializer || !ts.isCallExpression(initializer) || !ts.isIdentifier(initializer.expression)) {
        throw new Error(`${factoryName} projection initializer is not a direct call`);
      }
      expect(initializer.questionDotToken, factoryName).toBeUndefined();
      expect(initializer.expression.text, factoryName).toBe("projectBaseAtomicStore");
      expect(symbolAt(initializer.expression), factoryName).toBe(projectionHelperSymbol);
      expect(initializer.arguments, factoryName).toHaveLength(1);
      const rawArgument = initializer.arguments[0];
      if (!rawArgument || !ts.isIdentifier(rawArgument)) {
        throw new Error(`${factoryName} projection argument is not an identifier`);
      }
      expect(rawArgument.text, factoryName).toBe("extendedAtomicStore");
      expect(symbolAt(rawArgument), factoryName).toBe(extendedSymbol);
      for (const identifierName of ["baseAtomicStore", "extendedAtomicStore"] as const) {
        const expected = identifierName === "baseAtomicStore" ? baseSymbol : extendedSymbol;
        visit(body, (node) => {
          if (ts.isIdentifier(node) && node.text === identifierName) {
            expect(symbolAt(node), `${factoryName}:${identifierName}`).toBe(expected);
          }
        });
      }
      expect(assignmentWrites(body, baseSymbol), `${factoryName}:base writes`).toEqual([]);
      assertRepositoryArgument(sessionCalls[0]!, "sessionRepository", baseSymbol);
      assertRepositoryArgument(operationCalls[0]!, "operationRepository", baseSymbol);
      expect((sessionCalls[0]!.parent.parent.parent.parent), `${factoryName}:session scope`).toBe(body);
      expect((operationCalls[0]!.parent.parent.parent.parent), `${factoryName}:operation scope`).toBe(body);
    }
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

    const kit = composeItem04SessionOperationEventResourceV1(Object.freeze({ host, runtimeIdentity: IDENTITY }));
    expect(await kit.resultResources.get(first.ref)).toMatchObject({ ref: first.ref });
    const readStream = kit.resultResources.read(Object.freeze({ ref: first.ref }));
    expect(readStream[Symbol.asyncIterator]()).toBe(readStream);
    expect(await kit.recoveryDeps.getSession(seeded.session.ref.id)).toMatchObject({
      record: Object.freeze({ core: Object.freeze({ ref: seeded.session.ref }) }),
    });
    expect(await kit.recoveryDeps.list(Object.freeze({
      queryFingerprint: digest("item01-110-operation-list"),
      limit: 10,
    }))).toMatchObject({ items: expect.any(Array) });
    expect(await kit.recoveryDeps.inspect(Object.freeze({
      streamRef: Object.freeze({ kind: "event-stream", id: "item01-110-empty", revision: 1 }),
      eventId: "item01-110-event" as CanonicalEventId,
      intentFingerprint: digest("item01-110-event-intent"),
    }))).toEqual(Object.freeze({ kind: "absent" }));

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
