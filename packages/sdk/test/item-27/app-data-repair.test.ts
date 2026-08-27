import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import type {
  AtomicStorePort,
  CanonicalStoreData,
  StoreCommit,
  StoreCommitReceipt,
  StoreGet,
  StoreList,
  StoredEnvelope,
  StablePage,
} from "../../src/host/contract.js";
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
  createAppDataRepairService,
  type AppDataRepairInputV1,
  type AppDataRepairServiceV1,
} from "../../src/app-data/adapters/app-data-repair-service.js";
import {
  APP_DATA_RECORD_KIND,
  createAppDataRecordEnvelopeCodecV1,
} from "../../src/app-data/core/ports/record-store-codec.js";
import { reduceAppDataRecordV1, type AppDataRecordEnvelopeV1 } from "../../src/app-data/core/domain/record.js";

type ObserveGet = Readonly<{
  recordRef: ExactRef<"app-data-record">;
  code?: string;
  state?: "live" | "tombstone" | "quarantined";
}>;

type FixtureExpected = Readonly<{
  status: "ok" | "error";
  state?: "live";
  revision?: number;
  storeMutationCount?: number;
  observeGet?: ObserveGet;
  code?: string;
  issue?: Readonly<{ path: string }>;
}>;

type FixtureCase = Readonly<{
  id: string;
  given:
    | "ready-def01"
    | "ready-def01-live1"
    | "ready-def01-isolated"
    | "ready-def01-repaired";
  input: unknown;
  expected: FixtureExpected;
}>;

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-014";
  readonly cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "CAS-01-repair-live",
  "NEG-01-repair-healthy",
  "NEG-02-invalid-metadata",
  "NEG-03-extra-key",
  "NEG-04-absent",
  "REC-01-replay",
] as const;

const DIGEST_RE = /^sha256:[0-9a-f]{64}$/;

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/record-repair-v1.json", "utf8"),
) as FixtureFile;

const OWNER = Object.freeze({ appId: "app.item27.fx", ownerSubjectId: "owner.item27.fx.001" });
const RUNTIME_ID = "runtime.item27.fx.001";
const CLOCK0 = 1_700_000_000_000;
const CLOCK2 = 1_700_000_002_000;
const CLOCK3 = 1_700_000_003_000;
const CLOCK_SEED = "sha256:d9e72dbe18191cb71cec7bbb6c5468091d1eb190245820554bd2a6f41879a40a" as const;
const STORE_EPOCH = "sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193" as const;
const REF1 = Object.freeze({ kind: "app-data-collection" as const, id: "notes.v1", revision: 1 });
const REC_ID = "rec.note.01";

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

const REPAIR_01: AppDataRepairInputV1 = Object.freeze({
  recordRef: Object.freeze({ kind: "app-data-record" as const, id: REC_ID, revision: 3 }),
  expectedRevision: 3,
  metadata: Object.freeze({ enabled: true, name: "note-01" }),
  idempotencyKey: "idem.repair.01",
});

function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function def01Register(overrides: Readonly<{ idempotencyKey: string; attach?: boolean }>): Record<string, unknown> {
  const input: Record<string, unknown> = {
    collectionId: "notes.v1",
    recordSchemaVersion: 1,
    migrationBaseSchemaVersion: 1,
    dataClass: "metadata",
    metadataSchema: cloneData(RAW_SCHEMA_OBJECT),
    secureBodySchema: { presence: "absent" },
    validator: {
      key: "appdata.validator.v1",
      version: "1.0.0",
      fingerprint: "sha256:08b9377c87d4a685f32be2467b259b5734fef3860cf1825b4ef0a56c3cc36adb",
    },
    migrationChain: [],
    limits: {
      maxMetadataBytes: 4096,
      maxSecureBodyBytes: 1024,
      maxBatchMutations: 10,
      maxPageSize: 50,
    },
    retention: { kind: "until_explicit_purge" },
    quarantinePolicy: "allow_healthy_records",
    idempotencyKey: overrides.idempotencyKey,
  };
  if (overrides.attach === true) {
    input.validatorCallback = Object.freeze({});
  }
  return input;
}

function wrapStore(inner: AtomicStorePort): {
  store: AtomicStorePort;
  commits: { count: number };
} {
  const commits = { count: 0 };
  const store: AtomicStorePort = Object.freeze({
    get<T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> {
      return inner.get(input);
    },
    list<T extends CanonicalStoreData>(input: StoreList<T>): Promise<StablePage<StoredEnvelope<T>>> {
      return inner.list(input);
    },
    async commit<T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> {
      if (input.kind !== APP_DATA_RECORD_KIND) {
        return inner.commit(input);
      }
      const before = await inner.get({
        owner: input.owner,
        kind: input.kind,
        id: input.id,
        codec: input.codec,
      });
      const receipt = await inner.commit(input);
      const after = await inner.get({
        owner: input.owner,
        kind: input.kind,
        id: input.id,
        codec: input.codec,
      });
      const beforeRevision = before?.ref.revision ?? 0;
      const afterRevision = after?.ref.revision ?? 0;
      if (afterRevision !== beforeRevision) commits.count += 1;
      return receipt;
    },
  });
  return { store, commits };
}

function createClock() {
  return createVirtualClock({
    schemaVersion: 1,
    seed: CLOCK_SEED,
    wallTimeMs: CLOCK0,
    monotonicMs: CLOCK0,
  });
}

function createAttachments() {
  return createExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>({
    runtimeInstanceId: RUNTIME_ID,
  });
}

function createEnv() {
  const clock = createClock();
  const attachments = createAttachments();
  const rawStore = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const wrapped = wrapStore(rawStore);
  const collections = createAppDataCollectionRegistryService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: wrapped.store,
    clock,
    attachments,
  });
  const records = createAppDataRecordService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: wrapped.store,
    clock,
    collections,
  });
  const compatibility = createAppDataCompatibilityService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: wrapped.store,
    clock,
    collections,
  });
  const repair = createAppDataRepairService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: wrapped.store,
    clock,
    collections,
  });
  return {
    owner: OWNER,
    store: wrapped.store,
    clock,
    attachments,
    commits: wrapped.commits,
    collections,
    records,
    compatibility,
    repair,
  };
}

type Env = ReturnType<typeof createEnv>;

async function registerReady(env: Env): Promise<void> {
  const result = await env.collections.register(
    def01Register({ idempotencyKey: "idem.reg.01", attach: true }) as unknown as AppDataCollectionRegisterInputV1,
  );
  expect(result.status).toBe("ok");
}

async function createLive1(env: Env): Promise<void> {
  env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
  const created = await env.records.create({
    collectionRef: REF1,
    recordId: REC_ID,
    metadata: { enabled: true, name: "note-01" },
    idempotencyKey: "idem.create.01",
  });
  expect(created.status).toBe("ok");
}

async function commitPlant(
  env: Env,
  recordId: string,
  expectedRevision: number,
  envelope: AppDataRecordEnvelopeV1,
  idempotencyKey: string,
): Promise<void> {
  const codec = createAppDataRecordEnvelopeCodecV1();
  const core = Object.freeze({
    owner: env.owner,
    kind: APP_DATA_RECORD_KIND,
    id: recordId,
    expectedRevision,
    value: envelope,
    codec,
  });
  await env.store.commit(Object.freeze({
    ...core,
    idempotencyKey,
    inputFingerprint: computeAtomicCommitFingerprint(core),
  }));
}

async function plantCorruptThenIsolate(env: Env): Promise<void> {
  const collection = await env.collections.get(REF1);
  expect(collection.status).toBe("ok");
  if (collection.status !== "ok") return;
  const live = await env.records.get({ kind: "app-data-record", id: REC_ID, revision: 1 });
  expect(live.status).toBe("ok");
  if (live.status !== "ok") return;
  env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
  const reduced = reduceAppDataRecordV1({
    current: { presence: "present", envelope: live.value },
    command: {
      commandSchemaVersion: 1,
      kind: "update",
      collectionRef: live.value.collectionRef,
      owner: env.owner,
      definitionFingerprint: collection.value.snapshot.definition.definitionFingerprint,
      recordSchemaVersion: collection.value.snapshot.definition.recordSchemaVersion,
      idempotencyKey: `idem.plant.corrupt.${REC_ID}`,
      recordRef: live.value.ref,
      expectedRevision: live.value.ref.revision,
      metadata: { enabled: true, name: "" },
      secureAction: { kind: "preserve" },
    },
    definition: collection.value.snapshot.definition,
    collectionState: "ready",
    clockMs: CLOCK3,
  });
  expect(reduced.status).toBe("ok");
  if (reduced.status !== "ok") return;
  await commitPlant(
    env,
    REC_ID,
    live.value.ref.revision,
    reduced.value.next,
    `idem.plant.corrupt.${REC_ID}`,
  );
  const isolated = await env.compatibility.isolate({
    recordRef: { kind: "app-data-record", id: REC_ID, revision: 2 },
    expectedRevision: 2,
    idempotencyKey: "idem.isolate.01",
  });
  expect(isolated.status).toBe("ok");
}

async function repairIsolated(env: Env): Promise<void> {
  env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
  const repaired = await env.repair.repair(REPAIR_01);
  expect(repaired.status).toBe("ok");
}

async function setupGiven(given: FixtureCase["given"]): Promise<Env> {
  const env = createEnv();
  await registerReady(env);
  if (given === "ready-def01") {
    env.commits.count = 0;
    return env;
  }
  await createLive1(env);
  if (given === "ready-def01-live1") {
    env.commits.count = 0;
    return env;
  }
  await plantCorruptThenIsolate(env);
  if (given === "ready-def01-isolated") {
    env.commits.count = 0;
    return env;
  }
  await repairIsolated(env);
  env.commits.count = 0;
  return env;
}

async function observeGet(
  env: Env,
  caseId: string,
  observe: ObserveGet,
): Promise<void> {
  const result = await env.records.get(observe.recordRef);
  if (observe.code !== undefined) {
    expect(result.status, `${caseId}:observeGet`).toBe("error");
    if (result.status === "error") {
      expect(result.error.code, `${caseId}:observeGet.code`).toBe(observe.code);
      expect(result.error.message, `${caseId}:observeGet.message`).toBe(result.error.code);
    }
    return;
  }
  expect(result.status, `${caseId}:observeGet`).toBe("ok");
  if (result.status !== "ok") return;
  if (observe.state !== undefined) {
    expect(result.value.state, `${caseId}:observeGet.state`).toBe(observe.state);
  }
}

async function assertExpected(
  current: FixtureCase,
  result: Awaited<ReturnType<AppDataRepairServiceV1["repair"]>>,
  env: Env,
): Promise<void> {
  const expected = current.expected;
  expect(result.status, current.id).toBe(expected.status);
  if (expected.status === "error") {
    expect(result.status, current.id).toBe("error");
    if (result.status !== "error") return;
    expect(result.error.code, current.id).toBe(expected.code);
    expect(result.error.message, current.id).toBe(result.error.code);
    expect(result.error.stack, current.id).toBeUndefined();
    if (expected.issue?.path !== undefined) {
      expect(result.error.issue?.path, current.id).toBe(expected.issue.path);
    }
    if (expected.storeMutationCount !== undefined) {
      expect(env.commits.count, `${current.id}:storeMutationCount`).toBe(expected.storeMutationCount);
    }
    if (expected.observeGet !== undefined) {
      await observeGet(env, current.id, expected.observeGet);
    }
    return;
  }
  expect(result.status, current.id).toBe("ok");
  if (result.status !== "ok") return;
  const receipt = result.value;
  expect(Object.isFrozen(receipt), `${current.id}:frozen`).toBe(true);
  expect(Object.isFrozen(receipt.envelope), `${current.id}:envelope.frozen`).toBe(true);
  expect(receipt.commandFingerprint, `${current.id}:commandFingerprint`).toMatch(DIGEST_RE);
  if (expected.state !== undefined) {
    expect(receipt.envelope.state, `${current.id}:state`).toBe(expected.state);
  }
  if (expected.revision !== undefined) {
    expect(receipt.envelope.ref.revision, `${current.id}:revision`).toBe(expected.revision);
  }
  if (receipt.envelope.state === "live") {
    expect(receipt.envelope.secureBody.presence, `${current.id}:secureBody`).toBe("absent");
    expect(receipt.envelope.recordSchemaVersion, `${current.id}:recordSchemaVersion`).toBe(1);
  }
  if (expected.storeMutationCount !== undefined) {
    expect(env.commits.count, `${current.id}:storeMutationCount`).toBe(expected.storeMutationCount);
  }
  if (expected.observeGet !== undefined) {
    await observeGet(env, current.id, expected.observeGet);
  }
}

describe("FX-ITEM-27-014 record repair", () => {
  test("fixture header and closed 6-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-014");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(JSON.stringify(fixture)).not.toContain("UNCOMPUTED");
    expect(JSON.stringify(fixture)).not.toMatch(/sha256:[0-9a-f]{64}/);
  });

  for (const current of fixture.cases) {
    test(current.id, async () => {
      const env = await setupGiven(current.given);
      env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
      const result = await env.repair.repair(current.input as AppDataRepairInputV1);
      await assertExpected(current, result, env);
    });
  }
});

describe("WO-ITEM-27-006-C source and safety", () => {
  test("service stays on Domain repair and 003 persist commit", () => {
    const service = readFileSync(
      "packages/sdk/src/app-data/adapters/app-data-repair-service.ts",
      "utf8",
    );
    expect(service).toContain("createAppDataRepairService");
    expect(service).toContain("kind: \"repair\"");
    expect(service).toContain("presence: \"absent\"");
    expect(service).toContain("validateJsonValueAgainstCompiledSchemaV1");
    expect(service).toContain("\"/<redacted>\"");
    expect(service).toContain("computeAtomicCommitFingerprint");
    expect(service).not.toMatch(/commitAtomic/);
    expect(service).not.toMatch(/AppDataCommitPort/);
    expect(service).not.toMatch(/app-data@1/);
    expect(service).not.toMatch(/value:\s*null/);
    expect(service).not.toMatch(/Operation/);
    expect(service).not.toMatch(/migratorCallbacks/);
    expect(service).not.toMatch(/\bany\b/);
    expect(service).not.toMatch(/\bclass\b/);
    expect(service).not.toMatch(/export default/);
    expect(service).not.toMatch(/Date\.now/);
    const surface = createAppDataRepairService({
      owner: OWNER,
      runtimeInstanceId: RUNTIME_ID,
      store: createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }),
      clock: createClock(),
      collections: createAppDataCollectionRegistryService({
        owner: OWNER,
        runtimeInstanceId: RUNTIME_ID,
        store: createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }),
        clock: createClock(),
        attachments: createAttachments(),
      }),
    });
    expect(Object.keys(surface)).toEqual(["repair"]);
  });
});
