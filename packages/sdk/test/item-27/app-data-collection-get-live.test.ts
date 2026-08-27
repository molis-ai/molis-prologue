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
import { createAppDataMigrationService } from "../../src/app-data/adapters/app-data-migration-service.js";

type ObserveGet = Readonly<{
  recordRef: ExactRef<"app-data-record">;
  state?: "live";
  recordSchemaVersion?: number;
}>;

type FixtureExpected = Readonly<{
  status: "ok" | "error";
  state?: "ready";
  recordSchemaVersion?: number;
  revision?: number;
  fromSchemaVersion?: number;
  toSchemaVersion?: number;
  code?: string;
  staleGetCode?: string;
  observeGet?: ObserveGet;
  observeScanOlderCount?: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  op: "getLive" | "getLive-extra" | "migrateRecord";
  given: "empty" | "ready-def01" | "ready-def01-bumped" | "ready-def01-live-bumped" | "ready-def01-migrated";
  expected: FixtureExpected;
}>;

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-023";
  readonly cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "CAS-01-getLive-after-bump",
  "CAS-02-bump-then-migrate",
  "NEG-01-getLive-absent",
  "NEG-02-getLive-extra",
  "REC-01-migrate-replay",
] as const;

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/collection-get-live-v1.json", "utf8"),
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
  const migration = createAppDataMigrationService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: wrapped.store,
    clock,
    collections,
    attachments,
  });
  return { clock, commits: wrapped.commits, collections, records, compatibility, migration };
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

async function bumpToV2(env: Env): Promise<void> {
  const bumped = await env.collections.update({
    collectionRef: REF1,
    expectedRevision: 1,
    replacement: v2Replacement(),
    idempotencyKey: "idem.upd.bump",
  });
  expect(bumped.status).toBe("ok");
}

async function createLiveV1(env: Env): Promise<void> {
  env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
  const created = await env.records.create({
    collectionRef: REF1,
    recordId: REC_ID,
    metadata: { enabled: true, name: "note-01" },
    idempotencyKey: "idem.create.01",
  });
  expect(created.status).toBe("ok");
}

const MIGRATE_INPUT = Object.freeze({
  recordRef: { kind: "app-data-record" as const, id: REC_ID, revision: 1 },
  expectedRevision: 1,
  idempotencyKey: "idem.migrate.after-bump",
});

async function setupGiven(given: FixtureCase["given"]): Promise<Env> {
  const env = createEnv();
  if (given === "empty") return env;
  const registered = await env.collections.register(def01Register());
  expect(registered.status).toBe("ok");
  if (given === "ready-def01") return env;
  if (given === "ready-def01-bumped") {
    await bumpToV2(env);
    return env;
  }
  await createLiveV1(env);
  await bumpToV2(env);
  if (given === "ready-def01-migrated") {
    env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
    const migrated = await env.migration.migrateRecord(MIGRATE_INPUT);
    expect(migrated.status).toBe("ok");
  }
  return env;
}

describe("FX-ITEM-27-023 collection getLive", () => {
  test("fixture header and closed 5-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-023");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(JSON.stringify(fixture)).not.toContain("UNCOMPUTED");
  });

  for (const current of fixture.cases) {
    test(current.id, async () => {
      const env = await setupGiven(current.given);
      env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
      if (current.op === "getLive" || current.op === "getLive-extra") {
        const input = current.op === "getLive-extra"
          ? { ...REF1, extra: true }
          : REF1;
        const result = await env.collections.getLive(input);
        expect(result.status, current.id).toBe(current.expected.status);
        if (current.expected.status === "error") {
          if (result.status !== "error") return;
          expect(result.error.code, current.id).toBe(current.expected.code);
          expect(result.error.message, current.id).toBe(result.error.code);
          return;
        }
        if (result.status !== "ok") return;
        expect(result.value.snapshot.state).toBe(current.expected.state);
        expect(result.value.snapshot.definition.recordSchemaVersion).toBe(
          current.expected.recordSchemaVersion,
        );
        expect(result.value.snapshot.collectionRef.revision).toBe(current.expected.revision);
        if (current.expected.staleGetCode !== undefined) {
          const stale = await env.collections.get(REF1);
          expect(stale.status).toBe("error");
          if (stale.status === "error") {
            expect(stale.error.code).toBe(current.expected.staleGetCode);
          }
        }
        return;
      }
      const result = await env.migration.migrateRecord(MIGRATE_INPUT);
      expect(result.status, current.id).toBe(current.expected.status);
      if (result.status !== "ok") return;
      expect(result.value.fromSchemaVersion).toBe(current.expected.fromSchemaVersion);
      expect(result.value.toSchemaVersion).toBe(current.expected.toSchemaVersion);
      expect(result.value.revision).toBe(current.expected.revision);
      if (current.expected.observeGet !== undefined) {
        const got = await env.records.get(current.expected.observeGet.recordRef);
        expect(got.status, `${current.id}:get`).toBe("ok");
        if (got.status === "ok" && got.value.state === "live") {
          expect(got.value.recordSchemaVersion).toBe(current.expected.observeGet.recordSchemaVersion);
        }
      }
      if (current.expected.observeScanOlderCount !== undefined) {
        const live = await env.collections.getLive(REF1);
        expect(live.status).toBe("ok");
        if (live.status !== "ok") return;
        const scanned = await env.compatibility.scan({
          collectionRef: live.value.snapshot.collectionRef,
          limit: 50,
        });
        expect(scanned.status).toBe("ok");
        if (scanned.status === "ok") {
          expect(scanned.value.olderCount).toBe(current.expected.observeScanOlderCount);
        }
      }
    });
  }
});

describe("WO-ITEM-27-006-F source", () => {
  test("get stays exact-ref and migrate uses getLive", () => {
    const registry = readFileSync(
      "packages/sdk/src/app-data/adapters/collection-registry-service.ts",
      "utf8",
    );
    const migration = readFileSync(
      "packages/sdk/src/app-data/adapters/app-data-migration-service.ts",
      "utf8",
    );
    expect(registry).toContain("getLive");
    expect(registry).toContain("id: ref.value.id");
    expect(migration).toContain("collections.getLive");
    expect(migration).not.toMatch(/requireReadyMetadataCollection[\s\S]*collections\.get\(/);
    expect(registry).not.toMatch(/AppDataCommitPort/);
    expect(registry).not.toMatch(/app-data@1/);
  });
});
