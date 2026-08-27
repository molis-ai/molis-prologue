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
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../src/testing/virtual-clock.js";
import type { AppDataCollectionCallbackV1 } from "../../src/app-data/adapters/admin-registration.js";
import {
  createAppDataCollectionRegistryService,
  type AppDataCollectionRegisterInputV1,
} from "../../src/app-data/adapters/collection-registry-service.js";
import { createAppDataRecordService } from "../../src/app-data/adapters/app-data-service.js";
import { createAppDataCompatibilityService } from "../../src/app-data/adapters/app-data-compatibility-service.js";

type ObserveGet = Readonly<{
  recordRef: ExactRef<"app-data-record">;
  state?: "live";
  recordSchemaVersion?: number;
}>;

type FixtureExpected = Readonly<{
  status: "ok" | "error";
  state?: "ready" | "registered";
  recordSchemaVersion?: number;
  revision?: number;
  code?: string;
  issue?: Readonly<{ path: string }>;
  adminMutationCount?: number;
  observeGet?: ObserveGet;
  observeScanOlderCount?: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  op: "update" | "update-v3" | "update-gap" | "update-down" | "update-extra";
  given: "ready-def01" | "ready-def01-live" | "ready-v2" | "ready-def01-bumped";
  expected: FixtureExpected;
}>;

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-022";
  readonly cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "CAS-01-bump-v1-to-v2",
  "CAS-02-old-record-readable",
  "CAS-03-second-plus-one",
  "NEG-01-gap-v1-to-v3",
  "NEG-02-downward",
  "NEG-03-extra-key",
] as const;

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/collection-schema-bump-v1.json", "utf8"),
) as FixtureFile;

const OWNER = Object.freeze({ appId: "app.item27.fx", ownerSubjectId: "owner.item27.fx.001" });
const RUNTIME_ID = "runtime.item27.fx.001";
const CLOCK0 = 1_700_000_000_000;
const CLOCK2 = 1_700_000_002_000;
const CLOCK_SEED = "sha256:d9e72dbe18191cb71cec7bbb6c5468091d1eb190245820554bd2a6f41879a40a" as const;
const STORE_EPOCH = "sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193" as const;
const REF1 = Object.freeze({ kind: "app-data-collection" as const, id: "notes.v1", revision: 1 });
const REF1_V2 = Object.freeze({ kind: "app-data-collection" as const, id: "notes.v1", revision: 2 });
const REF_V2 = Object.freeze({ kind: "app-data-collection" as const, id: "notes.v2.v1", revision: 1 });
const REC_ID = "rec.note.01";
const KIND = "app-data-collection" as const;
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

const LIMITS = Object.freeze({
  maxMetadataBytes: 4096,
  maxSecureBodyBytes: 1024,
  maxBatchMutations: 10,
  maxPageSize: 50,
});

function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function goodMigrator(input: Readonly<{ metadata: unknown }>): unknown {
  const metadata = input.metadata;
  if (typeof metadata !== "object" || metadata === null) return metadata;
  return { ...metadata, migrated: true };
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
      const receipt = await inner.commit(input);
      if (input.kind === KIND) commits.count += 1;
      return receipt;
    },
  });
  return { store, commits };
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
  const wrapped = wrapStore(createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }));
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
  return { clock, commits: wrapped.commits, collections, records, compatibility };
}

type Env = ReturnType<typeof createEnv>;

function def01Register(): AppDataCollectionRegisterInputV1 {
  return {
    collectionId: "notes.v1",
    recordSchemaVersion: 1,
    migrationBaseSchemaVersion: 1,
    dataClass: "metadata",
    metadataSchema: cloneData(RAW_SCHEMA_OBJECT),
    secureBodySchema: { presence: "absent" },
    validator: VALIDATOR,
    migrationChain: [],
    limits: LIMITS,
    retention: { kind: "until_explicit_purge" },
    quarantinePolicy: "allow_healthy_records",
    idempotencyKey: "idem.reg.01",
    validatorCallback: Object.freeze({}),
  } as AppDataCollectionRegisterInputV1;
}

function v2Register(): AppDataCollectionRegisterInputV1 {
  return {
    collectionId: "notes.v2.v1",
    recordSchemaVersion: 2,
    migrationBaseSchemaVersion: 1,
    dataClass: "metadata",
    metadataSchema: cloneData(RAW_SCHEMA_V2),
    secureBodySchema: { presence: "absent" },
    validator: VALIDATOR,
    migrationChain: [{ fromSchemaVersion: 1, toSchemaVersion: 2, migrator: MIG_1_2 }],
    limits: LIMITS,
    retention: { kind: "until_explicit_purge" },
    quarantinePolicy: "allow_healthy_records",
    idempotencyKey: "idem.reg.v2.01",
    validatorCallback: Object.freeze({}),
    migratorCallbacks: [goodMigrator],
  } as AppDataCollectionRegisterInputV1;
}

function v2Replacement(): Record<string, unknown> {
  return {
    recordSchemaVersion: 2,
    migrationBaseSchemaVersion: 1,
    dataClass: "metadata",
    metadataSchema: cloneData(RAW_SCHEMA_V2),
    secureBodySchema: { presence: "absent" },
    validator: VALIDATOR,
    migrationChain: [{ fromSchemaVersion: 1, toSchemaVersion: 2, migrator: MIG_1_2 }],
    limits: LIMITS,
    retention: { kind: "until_explicit_purge" },
    quarantinePolicy: "allow_healthy_records",
    validatorCallback: Object.freeze({}),
    migratorCallbacks: [goodMigrator],
  };
}

function v3Replacement(): Record<string, unknown> {
  return {
    ...v2Replacement(),
    recordSchemaVersion: 3,
    migrationChain: [
      { fromSchemaVersion: 1, toSchemaVersion: 2, migrator: MIG_1_2 },
      { fromSchemaVersion: 2, toSchemaVersion: 3, migrator: MIG_2_3 },
    ],
    migratorCallbacks: [goodMigrator, goodMigrator],
  };
}

async function registerReady(env: Env, input: AppDataCollectionRegisterInputV1): Promise<void> {
  const result = await env.collections.register(input);
  expect(result.status).toBe("ok");
}

async function setupGiven(given: FixtureCase["given"]): Promise<Env> {
  const env = createEnv();
  if (given === "ready-v2") {
    await registerReady(env, v2Register());
    env.commits.count = 0;
    return env;
  }
  await registerReady(env, def01Register());
  if (given === "ready-def01-live") {
    env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
    const created = await env.records.create({
      collectionRef: REF1,
      recordId: REC_ID,
      metadata: { enabled: true, name: "note-01" },
      idempotencyKey: "idem.create.01",
    });
    expect(created.status).toBe("ok");
  }
  if (given === "ready-def01-bumped") {
    const bumped = await env.collections.update({
      collectionRef: REF1,
      expectedRevision: 1,
      replacement: v2Replacement(),
      idempotencyKey: "idem.upd.bump",
    });
    expect(bumped.status).toBe("ok");
  }
  env.commits.count = 0;
  return env;
}

async function runCase(env: Env, current: FixtureCase) {
  if (current.op === "update-v3") {
    return env.collections.update({
      collectionRef: REF1_V2,
      expectedRevision: 2,
      replacement: v3Replacement(),
      idempotencyKey: "idem.upd.v3",
    });
  }
  if (current.op === "update-gap") {
    return env.collections.update({
      collectionRef: REF1,
      expectedRevision: 1,
      replacement: v3Replacement(),
      idempotencyKey: "idem.upd.gap",
    });
  }
  if (current.op === "update-down") {
    return env.collections.update({
      collectionRef: REF_V2,
      expectedRevision: 1,
      replacement: {
        recordSchemaVersion: 1,
        migrationBaseSchemaVersion: 1,
        dataClass: "metadata",
        metadataSchema: cloneData(RAW_SCHEMA_OBJECT),
        secureBodySchema: { presence: "absent" },
        validator: VALIDATOR,
        migrationChain: [],
        limits: LIMITS,
        retention: { kind: "until_explicit_purge" },
        quarantinePolicy: "allow_healthy_records",
        validatorCallback: Object.freeze({}),
      },
      idempotencyKey: "idem.upd.down",
    });
  }
  if (current.op === "update-extra") {
    return env.collections.update({
      collectionRef: REF1,
      expectedRevision: 1,
      replacement: v2Replacement(),
      idempotencyKey: "idem.upd.extra",
      extra: true,
    });
  }
  return env.collections.update({
    collectionRef: REF1,
    expectedRevision: 1,
    replacement: v2Replacement(),
    idempotencyKey: "idem.upd.bump",
  });
}

describe("FX-ITEM-27-022 collection schema bump", () => {
  test("fixture header and closed 6-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-022");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(JSON.stringify(fixture)).not.toContain("UNCOMPUTED");
  });

  for (const current of fixture.cases) {
    test(current.id, async () => {
      const env = await setupGiven(current.given);
      const result = await runCase(env, current);
      const expected = current.expected;
      expect(result.status, current.id).toBe(expected.status);
      if (expected.status === "error") {
        if (result.status !== "error") return;
        expect(result.error.code, current.id).toBe(expected.code);
        expect(result.error.message, current.id).toBe(result.error.code);
        if (expected.issue?.path !== undefined) {
          expect(result.error.issue?.path, current.id).toBe(expected.issue.path);
        }
        if (expected.adminMutationCount !== undefined) {
          expect(env.commits.count, `${current.id}:admin`).toBe(expected.adminMutationCount);
        }
        if (expected.recordSchemaVersion !== undefined) {
          const seen = await env.collections.get(current.given === "ready-v2" ? REF_V2 : REF1);
          expect(seen.status).toBe("ok");
          if (seen.status === "ok") {
            expect(seen.value.snapshot.definition.recordSchemaVersion).toBe(expected.recordSchemaVersion);
          }
        }
        return;
      }
      if (result.status !== "ok") return;
      expect(result.value.snapshot.state, `${current.id}:state`).toBe(expected.state);
      if (expected.recordSchemaVersion !== undefined) {
        expect(result.value.snapshot.definition.recordSchemaVersion, `${current.id}:schema`).toBe(
          expected.recordSchemaVersion,
        );
      }
      if (expected.revision !== undefined) {
        expect(result.value.snapshot.collectionRef.revision, `${current.id}:rev`).toBe(expected.revision);
      }
      if (expected.observeGet !== undefined) {
        const got = await env.records.get(expected.observeGet.recordRef);
        expect(got.status, `${current.id}:get`).toBe("ok");
        if (got.status === "ok") {
          expect(got.value.state, `${current.id}:get.state`).toBe(expected.observeGet.state);
          if (got.value.state === "live" && expected.observeGet.recordSchemaVersion !== undefined) {
            expect(got.value.recordSchemaVersion, `${current.id}:get.schema`).toBe(
              expected.observeGet.recordSchemaVersion,
            );
          }
        }
      }
      if (expected.observeScanOlderCount !== undefined) {
        const scanned = await env.compatibility.scan({
          collectionRef: result.value.snapshot.collectionRef,
          limit: 50,
        });
        expect(scanned.status, `${current.id}:scan`).toBe("ok");
        if (scanned.status === "ok") {
          expect(scanned.value.olderCount, `${current.id}:older`).toBe(expected.observeScanOlderCount);
        }
      }
    });
  }
});

describe("WO-ITEM-27-002-C source", () => {
  test("update only opens exact +1 and does not persist Domain migration state", () => {
    const source = readFileSync(
      "packages/sdk/src/app-data/adapters/collection-registry-service.ts",
      "utf8",
    );
    expect(source).toContain("currentVersion + 1");
    expect(source).toContain("APP_DATA_MIGRATION_REQUIRED");
    expect(source).not.toMatch(/intent:\s*"migration_required"/);
    expect(source).not.toMatch(/AppDataCommitPort/);
    expect(source).not.toMatch(/app-data@1/);
  });
});
