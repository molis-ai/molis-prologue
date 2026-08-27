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
  createAppDataMigrationService,
  type AppDataMigrationServiceV1,
} from "../../src/app-data/adapters/app-data-migration-service.js";
import {
  APP_DATA_RECORD_KIND,
  createAppDataRecordEnvelopeCodecV1,
} from "../../src/app-data/core/ports/record-store-codec.js";
import {
  validateCanonicalAppDataCollectionDefinitionV1,
  type CanonicalAppDataCollectionDefinitionV1,
} from "../../src/app-data/core/domain/collection.js";
import { reduceAppDataRecordV1, type AppDataRecordEnvelopeV1 } from "../../src/app-data/core/domain/record.js";

type ObserveGet = Readonly<{
  recordRef: ExactRef<"app-data-record">;
  code?: string;
  state?: "live" | "tombstone" | "quarantined";
  recordSchemaVersion?: number;
}>;

type FixtureExpected = Readonly<{
  status: "ok" | "error";
  state?: "live";
  previousRevision?: number;
  revision?: number;
  fromSchemaVersion?: number;
  toSchemaVersion?: number;
  code?: string;
  issue?: Readonly<{ path: string }>;
  storeMutationCount?: number;
  observeGet?: ObserveGet;
  observeScanOlderCount?: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  op: "migrateRecord";
  given:
    | "ready-v2-older-v1"
    | "ready-v2-older-v1-fenced"
    | "ready-v2-older-v1-opaque"
    | "ready-v2-older-v1-bad-migrator"
    | "ready-v2-current-v2"
    | "ready-v2-migrated"
    | "ready-v3-older-v1";
  input: unknown;
  expected: FixtureExpected;
}>;

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-021";
  readonly cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "CAS-01-migrate-v1-to-v2",
  "CAS-02-migrate-under-fence",
  "NEG-01-gap-v1-on-v3",
  "NEG-02-non-function",
  "NEG-03-bad-output",
  "NEG-04-extra-key",
  "NEG-05-already-current",
  "REC-01-replay",
] as const;

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/record-migration-v1.json", "utf8"),
) as FixtureFile;

const OWNER = Object.freeze({ appId: "app.item27.fx", ownerSubjectId: "owner.item27.fx.001" });
const RUNTIME_ID = "runtime.item27.fx.001";
const CLOCK0 = 1_700_000_000_000;
const CLOCK2 = 1_700_000_002_000;
const CLOCK3 = 1_700_000_003_000;
const CLOCK_SEED = "sha256:d9e72dbe18191cb71cec7bbb6c5468091d1eb190245820554bd2a6f41879a40a" as const;
const STORE_EPOCH = "sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193" as const;
const REF_V2 = Object.freeze({ kind: "app-data-collection" as const, id: "notes.v2.v1", revision: 1 });
const REF_V3 = Object.freeze({ kind: "app-data-collection" as const, id: "notes.v3.v1", revision: 1 });
const REC_ID = "rec.note.01";
const VALIDATOR = Object.freeze({
  key: "appdata.validator.v1",
  version: "1.0.0",
  fingerprint: "sha256:08b9377c87d4a685f32be2467b259b5734fef3860cf1825b4ef0a56c3cc36adb",
});
const MIG_1_2 = Object.freeze({
  key: "appdata.migrator.1to2",
  version: "1.0.0",
  fingerprint: "sha256:1143a76bb16b8cae59ce334eeb62c1e416fea7acb303fc9e3ca0eb779d695a03",
});
const MIG_2_3 = Object.freeze({
  key: "appdata.migrator.2to3",
  version: "1.0.0",
  fingerprint: "sha256:fb85d982e77330fef4f58f7c357b342768152fbaac5a780397ef5b20238bc0f5",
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

const RAW_SCHEMA_V2 = Object.freeze({
  type: "object",
  properties: Object.freeze({
    name: Object.freeze({ type: "string", minLength: 1, maxLength: 32 }),
    enabled: Object.freeze({ type: "boolean" }),
    migrated: Object.freeze({ type: "boolean", const: true }),
  }),
  required: Object.freeze(["name", "migrated"]),
  additionalProperties: false,
  minProperties: 2,
  maxProperties: 3,
});

function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function goodMigrator(input: Readonly<{ metadata: unknown }>): unknown {
  const metadata = input.metadata;
  if (typeof metadata !== "object" || metadata === null) return metadata;
  return { ...metadata, migrated: true };
}

function identityMigrator(input: Readonly<{ metadata: unknown }>): unknown {
  return input.metadata;
}

function wrapStore(inner: AtomicStorePort): { store: AtomicStorePort; commits: { count: number } } {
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
  const migration = createAppDataMigrationService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: wrapped.store,
    clock,
    collections,
    attachments,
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
    migration,
  };
}

type Env = ReturnType<typeof createEnv>;

function v2Register(migrator: AppDataCollectionCallbackV1): Record<string, unknown> {
  return {
    collectionId: "notes.v2.v1",
    recordSchemaVersion: 2,
    migrationBaseSchemaVersion: 1,
    dataClass: "metadata",
    metadataSchema: cloneData(RAW_SCHEMA_V2),
    secureBodySchema: { presence: "absent" },
    validator: VALIDATOR,
    migrationChain: [{ fromSchemaVersion: 1, toSchemaVersion: 2, migrator: MIG_1_2 }],
    limits: {
      maxMetadataBytes: 4096,
      maxSecureBodyBytes: 1024,
      maxBatchMutations: 10,
      maxPageSize: 50,
    },
    retention: { kind: "until_explicit_purge" },
    quarantinePolicy: "allow_healthy_records",
    idempotencyKey: "idem.reg.v2.01",
    validatorCallback: Object.freeze({}),
    migratorCallbacks: [migrator],
  };
}

function v3Register(): Record<string, unknown> {
  return {
    collectionId: "notes.v3.v1",
    recordSchemaVersion: 3,
    migrationBaseSchemaVersion: 1,
    dataClass: "metadata",
    metadataSchema: cloneData(RAW_SCHEMA_OBJECT),
    secureBodySchema: { presence: "absent" },
    validator: VALIDATOR,
    migrationChain: [
      { fromSchemaVersion: 1, toSchemaVersion: 2, migrator: MIG_1_2 },
      { fromSchemaVersion: 2, toSchemaVersion: 3, migrator: MIG_2_3 },
    ],
    limits: {
      maxMetadataBytes: 4096,
      maxSecureBodyBytes: 1024,
      maxBatchMutations: 10,
      maxPageSize: 50,
    },
    retention: { kind: "until_explicit_purge" },
    quarantinePolicy: "allow_healthy_records",
    idempotencyKey: "idem.reg.v3.01",
    validatorCallback: Object.freeze({}),
    migratorCallbacks: [goodMigrator, goodMigrator],
  };
}

async function registerReady(
  env: Env,
  input: Record<string, unknown>,
): Promise<ExactRef<"app-data-collection">> {
  const result = await env.collections.register(input as unknown as AppDataCollectionRegisterInputV1);
  expect(result.status).toBe("ok");
  if (result.status !== "ok") {
    throw new Error("APP_DATA_COLLECTION_INVALID");
  }
  return result.value.snapshot.collectionRef;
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

function definitionInputFrom(
  definition: CanonicalAppDataCollectionDefinitionV1,
  overrides: Readonly<{
    collectionId?: string;
    recordSchemaVersion: number;
    migrationChain: readonly unknown[];
  }>,
): unknown {
  return {
    collectionId: overrides.collectionId ?? definition.collectionId,
    recordSchemaVersion: overrides.recordSchemaVersion,
    migrationBaseSchemaVersion: 1,
    dataClass: definition.dataClass,
    metadataSchema: definition.metadataSchema,
    secureBodySchema: definition.secureBodySchema,
    validator: definition.validator,
    migrationChain: overrides.migrationChain,
    limits: definition.limits,
    retention: definition.retention,
    quarantinePolicy: definition.quarantinePolicy,
  };
}

async function plantOlderV1(
  env: Env,
  collectionRef: ExactRef<"app-data-collection">,
): Promise<void> {
  const collection = await env.collections.get(collectionRef);
  expect(collection.status).toBe("ok");
  if (collection.status !== "ok") return;
  const synthesized = validateCanonicalAppDataCollectionDefinitionV1(definitionInputFrom(
    collection.value.snapshot.definition,
    {
      collectionId: collectionRef.id,
      recordSchemaVersion: 1,
      migrationChain: [],
    },
  ));
  expect(synthesized.status).toBe("ok");
  if (synthesized.status !== "ok") return;
  env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
  const reduced = reduceAppDataRecordV1({
    current: { presence: "absent" },
    command: {
      commandSchemaVersion: 1,
      kind: "create",
      collectionRef: collection.value.snapshot.collectionRef,
      owner: env.owner,
      definitionFingerprint: synthesized.value.definitionFingerprint,
      recordSchemaVersion: 1,
      idempotencyKey: "idem.plant.older",
      recordId: REC_ID,
      expectedRevision: 0,
      metadata: { enabled: true, name: "note-01" },
      secureBody: { presence: "absent" },
    },
    definition: synthesized.value,
    collectionState: "ready",
    clockMs: CLOCK2,
  });
  expect(reduced.status).toBe("ok");
  if (reduced.status !== "ok") return;
  await commitPlant(env, REC_ID, 0, reduced.value.next, "idem.plant.older");
}

async function setupGiven(given: FixtureCase["given"]): Promise<Env> {
  const env = createEnv();
  if (given === "ready-v3-older-v1") {
    await registerReady(env, v3Register());
    await plantOlderV1(env, REF_V3);
    env.commits.count = 0;
    return env;
  }
  if (given === "ready-v2-current-v2") {
    await registerReady(env, v2Register(goodMigrator));
    env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
    const created = await env.records.create({
      collectionRef: REF_V2,
      recordId: REC_ID,
      metadata: { enabled: true, name: "note-01", migrated: true },
      idempotencyKey: "idem.create.v2",
    });
    expect(created.status).toBe("ok");
    env.commits.count = 0;
    return env;
  }
  const migrator = given === "ready-v2-older-v1-opaque"
    ? Object.freeze({})
    : given === "ready-v2-older-v1-bad-migrator"
      ? identityMigrator
      : goodMigrator;
  await registerReady(env, v2Register(migrator));
  await plantOlderV1(env, REF_V2);
  if (given === "ready-v2-older-v1-fenced") {
    const fenced = await env.compatibility.applyFence({
      collectionRef: REF_V2,
      limit: 50,
      idempotencyKey: "idem.fence.v2",
    });
    expect(fenced.status).toBe("ok");
    if (fenced.status === "ok") {
      expect(fenced.value.state).toBe("migration_required");
    }
  }
  if (given === "ready-v2-migrated") {
    env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
    const migrated = await env.migration.migrateRecord({
      recordRef: { kind: "app-data-record", id: REC_ID, revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "idem.migrate.01",
    });
    expect(migrated.status).toBe("ok");
  }
  env.commits.count = 0;
  return env;
}

async function observeGet(env: Env, caseId: string, observe: ObserveGet): Promise<void> {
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
  if (observe.recordSchemaVersion !== undefined && result.value.state === "live") {
    expect(result.value.recordSchemaVersion, `${caseId}:observeGet.schema`).toBe(
      observe.recordSchemaVersion,
    );
  }
}

async function assertExpected(
  current: FixtureCase,
  result: Awaited<ReturnType<AppDataMigrationServiceV1["migrateRecord"]>>,
  env: Env,
): Promise<void> {
  const expected = current.expected;
  expect(result.status, current.id).toBe(expected.status);
  if (expected.status === "error") {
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
  expect(receipt.state, `${current.id}:state`).toBe("live");
  if (expected.previousRevision !== undefined) {
    expect(receipt.previousRevision, `${current.id}:previousRevision`).toBe(expected.previousRevision);
  }
  if (expected.revision !== undefined) {
    expect(receipt.revision, `${current.id}:revision`).toBe(expected.revision);
    expect(receipt.recordRef.revision, `${current.id}:recordRef.revision`).toBe(expected.revision);
  }
  if (expected.fromSchemaVersion !== undefined) {
    expect(receipt.fromSchemaVersion, `${current.id}:from`).toBe(expected.fromSchemaVersion);
  }
  if (expected.toSchemaVersion !== undefined) {
    expect(receipt.toSchemaVersion, `${current.id}:to`).toBe(expected.toSchemaVersion);
  }
  if (expected.storeMutationCount !== undefined) {
    expect(env.commits.count, `${current.id}:storeMutationCount`).toBe(expected.storeMutationCount);
  }
  if (expected.observeGet !== undefined) {
    await observeGet(env, current.id, expected.observeGet);
  }
  if (expected.observeScanOlderCount !== undefined) {
    const scanned = await env.compatibility.scan({
      collectionRef: REF_V2,
      limit: 50,
    });
    expect(scanned.status, `${current.id}:scan`).toBe("ok");
    if (scanned.status === "ok") {
      expect(scanned.value.olderCount, `${current.id}:olderCount`).toBe(expected.observeScanOlderCount);
    }
  }
}

describe("FX-ITEM-27-021 record migration", () => {
  test("fixture header and closed 8-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-021");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(JSON.stringify(fixture)).not.toContain("UNCOMPUTED");
    expect(JSON.stringify(fixture.cases.map((row) => row.expected))).not.toMatch(/sha256:[0-9a-f]{64}/);
  });

  for (const current of fixture.cases) {
    test(current.id, async () => {
      const env = await setupGiven(current.given);
      env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
      const result = await env.migration.migrateRecord(current.input);
      await assertExpected(current, result, env);
    });
  }
});

describe("WO-ITEM-27-006-E concurrency and source", () => {
  test("two concurrent migrate of the same older row leave exactly one v2", async () => {
    const env = await setupGiven("ready-v2-older-v1");
    env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
    const recordRef = { kind: "app-data-record" as const, id: REC_ID, revision: 1 };
    const [first, second] = await Promise.all([
      env.migration.migrateRecord({
        recordRef,
        expectedRevision: 1,
        idempotencyKey: "idem.con.a",
      }),
      env.migration.migrateRecord({
        recordRef,
        expectedRevision: 1,
        idempotencyKey: "idem.con.b",
      }),
    ]);
    const rows = [first, second];
    const oks = rows.filter((row) => row.status === "ok");
    const errors = rows.filter((row) => row.status === "error");
    expect(oks).toHaveLength(1);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.status === "error" ? errors[0].error.code : undefined).toBe(
      "APP_DATA_REVISION_CONFLICT",
    );
    if (oks[0]?.status === "ok") {
      expect(oks[0].value.revision).toBe(2);
      expect(oks[0].value.toSchemaVersion).toBe(2);
    }
    const visible = await env.records.get({ kind: "app-data-record", id: REC_ID, revision: 2 });
    expect(visible.status).toBe("ok");
    if (visible.status === "ok" && visible.value.state === "live") {
      expect(visible.value.recordSchemaVersion).toBe(2);
    }
  });

  test("service stays on generic AtomicStore one-step migrate", () => {
    const service = readFileSync(
      "packages/sdk/src/app-data/adapters/app-data-migration-service.ts",
      "utf8",
    );
    const domain = readFileSync("packages/sdk/src/app-data/core/domain/record.ts", "utf8");
    expect(service).toContain("createAppDataMigrationService");
    expect(service).toContain("projectMigratedLiveRecordV1");
    expect(service).toContain("resolveUseLease");
    expect(service).toContain("validateJsonValueAgainstCompiledSchemaV1");
    expect(service).toContain("\"/<redacted>\"");
    expect(domain).toContain("export function projectMigratedLiveRecordV1");
    expect(domain).not.toMatch(/kind:\s*"migrate"/);
    expect(service).not.toMatch(/assertWritable/);
    expect(service).not.toMatch(/commitAtomic/);
    expect(service).not.toMatch(/AppDataCommitPort/);
    expect(service).not.toMatch(/app-data@1/);
    expect(service).not.toMatch(/value:\s*null/);
    expect(service).not.toMatch(/Operation/);
    expect(service).not.toMatch(/\bany\b/);
    expect(service).not.toMatch(/\bclass\b/);
    expect(service).not.toMatch(/export default/);
    expect(service).not.toMatch(/Date\.now/);
    expect(service).not.toMatch(/migratorCallbacks/);
  });
});
