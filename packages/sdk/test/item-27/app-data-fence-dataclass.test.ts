import { describe, expect, test } from "vitest";
import type { ExactRef } from "../../src/kernel/identity.js";
import { createExecutableAttachmentRegistry } from "../../src/admin/core/application/attachment-registry.js";
import { computeAtomicCommitFingerprint, createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../src/testing/virtual-clock.js";
import type { AppDataCollectionCallbackV1 } from "../../src/app-data/adapters/admin-registration.js";
import {
  createAppDataCollectionRegistryService,
  type AppDataCollectionRegisterInputV1,
} from "../../src/app-data/adapters/collection-registry-service.js";
import { createAppDataRecordService } from "../../src/app-data/adapters/app-data-service.js";
import { createAppDataCompatibilityService } from "../../src/app-data/adapters/app-data-compatibility-service.js";
import {
  APP_DATA_RECORD_KIND,
  createAppDataRecordEnvelopeCodecV1,
} from "../../src/app-data/core/ports/record-store-codec.js";
import { reduceAppDataRecordV1 } from "../../src/app-data/core/domain/record.js";

const OWNER = Object.freeze({ appId: "app.item27.fx", ownerSubjectId: "owner.item27.fx.001" });
const RUNTIME_ID = "runtime.item27.fx.001";
const CLOCK0 = 1_700_000_000_000;
const CLOCK2 = 1_700_000_002_000;
const CLOCK3 = 1_700_000_003_000;
const CLOCK_SEED = "sha256:d9e72dbe18191cb71cec7bbb6c5468091d1eb190245820554bd2a6f41879a40a" as const;
const STORE_EPOCH = "sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193" as const;
const META_REF = Object.freeze({ kind: "app-data-collection" as const, id: "notes.v1", revision: 1 });
const SECURE_REF = Object.freeze({ kind: "app-data-collection" as const, id: "vault.v1", revision: 1 });
const META_REC_ID = "rec.note.01";
const SECURE_REC_ID = "rec.secret.01";
const VALIDATOR = Object.freeze({
  key: "appdata.validator.v1",
  version: "1.0.0",
  fingerprint: "sha256:08b9377c87d4a685f32be2467b259b5734fef3860cf1825b4ef0a56c3cc36adb",
});
const RAW_SCHEMA_OBJECT = Object.freeze({
  type: "object",
  properties: Object.freeze({
    name: Object.freeze({ type: "string", minLength: 1, maxLength: 32 }),
    enabled: Object.freeze({ type: "boolean" }),
  }),
  required: Object.freeze(["name"]),
  additionalProperties: false,
  minProperties: 1,
  maxProperties: 2,
});
const RAW_SCHEMA = Object.freeze({
  type: "object",
  properties: Object.freeze({ name: Object.freeze({ type: "string", minLength: 1 }) }),
  required: Object.freeze(["name"]),
  additionalProperties: false,
});
const BODY_SCHEMA = Object.freeze({
  type: "object",
  properties: Object.freeze({ n: Object.freeze({ type: "number" }) }),
  required: Object.freeze(["n"]),
  additionalProperties: false,
});

function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function metadataRegister(): AppDataCollectionRegisterInputV1 {
  return {
    collectionId: "notes.v1",
    recordSchemaVersion: 1,
    migrationBaseSchemaVersion: 1,
    dataClass: "metadata",
    metadataSchema: cloneData(RAW_SCHEMA_OBJECT),
    secureBodySchema: { presence: "absent" },
    validator: VALIDATOR,
    migrationChain: [],
    limits: {
      maxMetadataBytes: 4096,
      maxSecureBodyBytes: 1024,
      maxBatchMutations: 10,
      maxPageSize: 50,
    },
    retention: { kind: "until_explicit_purge" },
    quarantinePolicy: "allow_healthy_records",
    idempotencyKey: "idem.reg.01",
    validatorCallback: Object.freeze({}),
  } as AppDataCollectionRegisterInputV1;
}

function secureRegister(): AppDataCollectionRegisterInputV1 {
  return {
    collectionId: "vault.v1",
    recordSchemaVersion: 1,
    migrationBaseSchemaVersion: 1,
    dataClass: "secure_content",
    metadataSchema: RAW_SCHEMA,
    secureBodySchema: { presence: "present", schema: BODY_SCHEMA },
    validator: VALIDATOR,
    migrationChain: [],
    limits: {
      maxMetadataBytes: 4096,
      maxSecureBodyBytes: 32,
      maxBatchMutations: 10,
      maxPageSize: 50,
    },
    retention: { kind: "until_explicit_purge" },
    quarantinePolicy: "allow_healthy_records",
    idempotencyKey: "idem.reg.vault.v1",
    validatorCallback: Object.freeze({}),
  } as AppDataCollectionRegisterInputV1;
}

function createEnv() {
  const clock = createVirtualClock({
    schemaVersion: 1,
    seed: CLOCK_SEED,
    wallTimeMs: CLOCK0,
    monotonicMs: CLOCK0,
  });
  const attachments = createExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>({
    runtimeInstanceId: RUNTIME_ID,
  });
  const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const collections = createAppDataCollectionRegistryService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store,
    clock,
    attachments,
  });
  const records = createAppDataRecordService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store,
    clock,
    collections,
  });
  const compatibility = createAppDataCompatibilityService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store,
    clock,
    collections,
  });
  return { owner: OWNER, store, clock, collections, records, compatibility };
}

async function registerReady(
  env: ReturnType<typeof createEnv>,
  input: AppDataCollectionRegisterInputV1,
): Promise<ExactRef<"app-data-collection">> {
  const result = await env.collections.register(input);
  expect(result.status).toBe("ok");
  if (result.status !== "ok") {
    throw new Error("APP_DATA_COLLECTION_INVALID");
  }
  expect(result.value.snapshot.state).toBe("ready");
  return result.value.snapshot.collectionRef;
}

async function plantSecureLive(env: ReturnType<typeof createEnv>): Promise<void> {
  const collection = await env.collections.get(SECURE_REF);
  expect(collection.status).toBe("ok");
  if (collection.status !== "ok") return;
  env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
  const reduced = reduceAppDataRecordV1({
    current: { presence: "absent" },
    command: {
      commandSchemaVersion: 1,
      kind: "create",
      collectionRef: collection.value.snapshot.collectionRef,
      owner: env.owner,
      definitionFingerprint: collection.value.snapshot.definition.definitionFingerprint,
      recordSchemaVersion: collection.value.snapshot.definition.recordSchemaVersion,
      idempotencyKey: "idem.plant.secure",
      recordId: SECURE_REC_ID,
      expectedRevision: 0,
      metadata: { name: "one" },
      secureBody: { presence: "absent" },
    },
    definition: collection.value.snapshot.definition,
    collectionState: "ready",
    clockMs: CLOCK2,
  });
  expect(reduced.status).toBe("ok");
  if (reduced.status !== "ok") return;
  const codec = createAppDataRecordEnvelopeCodecV1();
  const core = Object.freeze({
    owner: env.owner,
    kind: APP_DATA_RECORD_KIND,
    id: SECURE_REC_ID,
    expectedRevision: 0,
    value: reduced.value.next,
    codec,
  });
  await env.store.commit(Object.freeze({
    ...core,
    idempotencyKey: "idem.plant.secure",
    inputFingerprint: computeAtomicCommitFingerprint(core),
  }));
}

describe("WO-ITEM-27-006-D fence dataClass", () => {
  test("secure_content ready collection applyFence is open", async () => {
    const env = createEnv();
    await registerReady(env, secureRegister());
    env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
    const applied = await env.compatibility.applyFence({
      collectionRef: SECURE_REF,
      limit: 50,
      idempotencyKey: "idem.fence.secure",
    });
    expect(applied.status).toBe("ok");
    if (applied.status !== "ok") return;
    expect(applied.value.state).toBe("open");
    expect(applied.value.collectionRef).toEqual(SECURE_REF);
  });

  test("same secure_content collection isolate stays APP_DATA_RECORD_INVALID", async () => {
    const env = createEnv();
    await registerReady(env, secureRegister());
    await plantSecureLive(env);
    env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
    const isolated = await env.compatibility.isolate({
      recordRef: { kind: "app-data-record", id: SECURE_REC_ID, revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "idem.isolate.secure",
    });
    expect(isolated.status).toBe("error");
    if (isolated.status !== "error") return;
    expect(isolated.error.code).toBe("APP_DATA_RECORD_INVALID");
    expect(isolated.error.message).toBe("APP_DATA_RECORD_INVALID");
    expect(isolated.error.stack).toBeUndefined();
    expect(isolated.error.issue?.path).toBe("/collectionRef");
  });

  test("metadata ready collection applyFence still open like CAS-01", async () => {
    const env = createEnv();
    await registerReady(env, metadataRegister());
    env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
    const created = await env.records.create({
      collectionRef: META_REF,
      recordId: META_REC_ID,
      metadata: { enabled: true, name: "note-01" },
      idempotencyKey: "idem.create.01",
    });
    expect(created.status).toBe("ok");
    env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
    const applied = await env.compatibility.applyFence({
      collectionRef: META_REF,
      limit: 50,
      idempotencyKey: "idem.fence.01",
    });
    expect(applied.status).toBe("ok");
    if (applied.status !== "ok") return;
    expect(applied.value.state).toBe("open");
    expect(applied.value.healthyCount).toBe(1);
    expect(applied.value.isolatedCount).toBe(0);
    expect(applied.value.corruptCount).toBe(0);
    expect(applied.value.olderCount).toBe(0);
    expect(applied.value.newerCount).toBe(0);
  });
});
