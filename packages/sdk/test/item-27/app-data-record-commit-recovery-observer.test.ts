import { describe, expect, it } from "vitest";

import { createExecutableAttachmentRegistry } from "../../src/admin/core/index.js";
import type { AppDataCollectionCallbackV1 } from "../../src/app-data/adapters/admin-registration.js";
import {
  createAppDataCollectionRegistryService,
  type AppDataCollectionRegisterInputV1,
} from "../../src/app-data/adapters/collection-registry-service.js";
import {
  createAppDataRecordService,
  type AppDataRecordCommitLifecycleObserverV1,
  type M2AppDataInlineRecoveryV1,
} from "../../src/app-data/adapters/app-data-service.js";
import { APP_DATA_RECORD_KIND } from "../../src/app-data/core/ports/record-store-codec.js";
import type {
  AtomicStorePort,
  CanonicalStoreData,
  StoreCommit,
  StoreCommitReceipt,
  StoreGet,
  StoreList,
  StoredEnvelope,
  StablePage,
} from "../../src/kernel/store.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";

const OWNER = Object.freeze({ appId: "app.record.observer", ownerSubjectId: "owner:record-observer" });
const RUNTIME_ID = "runtime.record.observer";
const COLLECTION_REF = Object.freeze({ kind: "app-data-collection" as const, id: "notes.v1", revision: 1 });
const STORE_EPOCH = "sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193" as const;

function registerInput(): AppDataCollectionRegisterInputV1 {
  return {
    collectionId: COLLECTION_REF.id,
    recordSchemaVersion: 1,
    migrationBaseSchemaVersion: 1,
    dataClass: "metadata",
    metadataSchema: {
      type: "object",
      properties: { name: { type: "string" } },
      required: ["name"],
      additionalProperties: false,
    },
    secureBodySchema: { presence: "absent" },
    validator: {
      key: "appdata.validator.v1",
      version: "1.0.0",
      fingerprint: "sha256:08b9377c87d4a685f32be2467b259b5734fef3860cf1825b4ef0a56c3cc36adb",
    },
    migrationChain: [],
    limits: { maxMetadataBytes: 4096, maxSecureBodyBytes: 1024, maxBatchMutations: 10, maxPageSize: 50 },
    retention: { kind: "until_explicit_purge" },
    quarantinePolicy: "allow_healthy_records",
    idempotencyKey: "idem.register.observer",
    validatorCallback: Object.freeze({}),
  } as AppDataCollectionRegisterInputV1;
}

function instrumentStore(): Readonly<{
  store: AtomicStorePort;
  recordCommits: readonly StoreCommit<CanonicalStoreData>[];
}> {
  const raw = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const recordCommits: StoreCommit<CanonicalStoreData>[] = [];
  const store: AtomicStorePort = Object.freeze({
    get<T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> {
      return raw.get(input);
    },
    list<T extends CanonicalStoreData>(input: StoreList<T>): Promise<StablePage<StoredEnvelope<T>>> {
      return raw.list(input);
    },
    commit<T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> {
      if (input.kind === APP_DATA_RECORD_KIND) {
        recordCommits.push(input as StoreCommit<CanonicalStoreData>);
      }
      return raw.commit(input);
    },
  });
  return { store, recordCommits };
}

async function environment() {
  const instrumented = instrumentStore();
  let wallTimeMs = 1_000;
  const clock = Object.freeze({
    now() {
      wallTimeMs += 1;
      return Object.freeze({ wallTimeMs, monotonicMs: wallTimeMs, clockFingerprint: "clock.record.observer" });
    },
  });
  const attachments = createExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>({
    runtimeInstanceId: RUNTIME_ID,
  });
  const collections = createAppDataCollectionRegistryService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: instrumented.store,
    clock,
    attachments,
  });
  expect((await collections.register(registerInput())).status).toBe("ok");
  const service = createAppDataRecordService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: instrumented.store,
    clock,
    collections,
  });
  return { ...instrumented, service };
}

function assertEventBinding(
  event: M2AppDataInlineRecoveryV1,
  commit: StoreCommit<CanonicalStoreData>,
): void {
  expect(Object.keys(event)).toEqual([
    "schemaVersion",
    "operation",
    "definitionFingerprint",
    "expectedEnvelope",
    "commandFingerprint",
    "atomic",
  ]);
  expect(Object.isFrozen(event)).toBe(true);
  expect(Object.isFrozen(event.atomic)).toBe(true);
  expect(event.expectedEnvelope).toBe(commit.value);
  expect(event.atomic).toMatchObject({
    owner: commit.owner,
    kind: commit.kind,
    id: commit.id,
    expectedRevision: commit.expectedRevision,
    codecId: commit.codec.codecId,
    codecVersion: commit.codec.codecVersion,
    idempotencyKey: commit.idempotencyKey,
    inputFingerprint: commit.inputFingerprint,
  });
}

describe("WO-ITEM-27-013 metadata record commit lifecycle observer", () => {
  it("keeps absent behavior and emits one exact pre-commit event for create/update/delete", async () => {
    const env = await environment();
    expect((await env.service.create({
      collectionRef: COLLECTION_REF,
      recordId: "record.no-observer",
      metadata: { name: "no observer" },
      idempotencyKey: "idem.no-observer",
    })).status).toBe("ok");

    const events: M2AppDataInlineRecoveryV1[] = [];
    const observer: AppDataRecordCommitLifecycleObserverV1 = Object.freeze({
      async observe(event: M2AppDataInlineRecoveryV1) {
        expect(env.recordCommits).toHaveLength(events.length + 1);
        events.push(event);
      },
    });
    const created = await env.service.create({
      collectionRef: COLLECTION_REF,
      recordId: "record.observed",
      metadata: { name: "created" },
      idempotencyKey: "idem.observed.create",
    }, observer);
    expect(created.status).toBe("ok");
    const updated = await env.service.update({
      recordRef: { kind: "app-data-record", id: "record.observed", revision: 1 },
      expectedRevision: 1,
      metadata: { name: "updated" },
      idempotencyKey: "idem.observed.update",
    }, observer);
    expect(updated.status).toBe("ok");
    const deleted = await env.service.delete({
      recordRef: { kind: "app-data-record", id: "record.observed", revision: 2 },
      expectedRevision: 2,
      idempotencyKey: "idem.observed.delete",
    }, observer);
    expect(deleted.status).toBe("ok");

    expect(events.map((event) => event.operation)).toEqual([
      "metadata_create",
      "metadata_replace",
      "delete",
    ]);
    expect(env.recordCommits).toHaveLength(4);
    for (let index = 0; index < events.length; index += 1) {
      assertEventBinding(events[index]!, env.recordCommits[index + 1]!);
    }
  });

  it("awaits observer acknowledgement and performs zero record commits when it rejects", async () => {
    const env = await environment();
    let observed: M2AppDataInlineRecoveryV1 | undefined;
    const observer: AppDataRecordCommitLifecycleObserverV1 = Object.freeze({
      async observe(event: M2AppDataInlineRecoveryV1) {
        observed = event;
        expect(env.recordCommits).toHaveLength(0);
        throw new Error("observer-private-cause");
      },
    });
    await expect(env.service.create({
      collectionRef: COLLECTION_REF,
      recordId: "record.rejected",
      metadata: { name: "rejected" },
      idempotencyKey: "idem.observer.reject",
    }, observer)).rejects.toThrow("observer-private-cause");
    expect(observed?.operation).toBe("metadata_create");
    expect(env.recordCommits).toHaveLength(0);
  });
});
