import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { createExecutableAttachmentRegistry } from "../../src/admin/core/application/attachment-registry.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../src/testing/virtual-clock.js";
import type { AppDataCollectionCallbackV1 } from "../../src/app-data/adapters/admin-registration.js";
import {
  createAppDataCollectionRegistryService,
  type AppDataCollectionRegisterInputV1,
} from "../../src/app-data/adapters/collection-registry-service.js";
import { createAppDataRecordService } from "../../src/app-data/adapters/app-data-service.js";

type FixtureExpected = Readonly<{
  status: "ok" | "error";
  recordSchemaVersion?: number;
  collectionRevision?: number;
  revision?: number;
  listCount?: number;
  code?: string;
  observeSchemaVersion?: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  op: "create" | "create-bad" | "list" | "update" | "delete";
  given: "ready-def01-bumped" | "ready-def01-live-bumped" | "ready-def01-created-after-bump";
  expected: FixtureExpected;
}>;

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-025";
  readonly cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "CAS-01-create-after-bump",
  "CAS-02-list-stale-ref",
  "NEG-01-update-older",
  "NEG-02-delete-older",
  "NEG-03-create-bad-v2-metadata",
  "REC-01-create-replay",
] as const;

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/record-get-live-v1.json", "utf8"),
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
  return { clock, collections, records };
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

const CREATE_V2 = Object.freeze({
  collectionRef: REF1,
  recordId: REC_ID,
  metadata: { enabled: true, name: "note-01", migrated: true },
  idempotencyKey: "idem.create.after-bump",
});

async function bumpToV2(env: Env): Promise<void> {
  const bumped = await env.collections.update({
    collectionRef: REF1,
    expectedRevision: 1,
    replacement: v2Replacement(),
    idempotencyKey: "idem.upd.bump",
  });
  expect(bumped.status).toBe("ok");
}

async function setupGiven(given: FixtureCase["given"]): Promise<Env> {
  const env = createEnv();
  const registered = await env.collections.register(def01Register());
  expect(registered.status).toBe("ok");
  if (given === "ready-def01-live-bumped") {
    env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
    const created = await env.records.create({
      collectionRef: REF1,
      recordId: REC_ID,
      metadata: { enabled: true, name: "note-01" },
      idempotencyKey: "idem.create.01",
    });
    expect(created.status).toBe("ok");
    await bumpToV2(env);
    return env;
  }
  await bumpToV2(env);
  if (given === "ready-def01-created-after-bump") {
    env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
    const created = await env.records.create(CREATE_V2);
    expect(created.status).toBe("ok");
  }
  return env;
}

describe("FX-ITEM-27-025 record write-path getLive", () => {
  test("fixture header and closed 6-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-025");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(JSON.stringify(fixture)).not.toContain("UNCOMPUTED");
  });

  for (const current of fixture.cases) {
    test(current.id, async () => {
      const env = await setupGiven(current.given);
      env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
      if (current.op === "create" || current.op === "create-bad") {
        const result = await env.records.create(
          current.op === "create-bad"
            ? {
              collectionRef: REF1,
              recordId: "rec.bad.01",
              metadata: { enabled: true, name: "note-01" },
              idempotencyKey: "idem.create.bad",
            }
            : CREATE_V2,
        );
        expect(result.status, current.id).toBe(current.expected.status);
        if (current.expected.status === "error") {
          if (result.status !== "error") return;
          expect(result.error.code).toBe(current.expected.code);
          return;
        }
        if (result.status !== "ok" || result.value.envelope.state !== "live") return;
        expect(result.value.envelope.recordSchemaVersion).toBe(current.expected.recordSchemaVersion);
        expect(result.value.envelope.collectionRef.revision).toBe(current.expected.collectionRevision);
        if (current.expected.revision !== undefined) {
          expect(result.value.envelope.ref.revision).toBe(current.expected.revision);
        }
        return;
      }
      if (current.op === "list") {
        const listed = await env.records.list({
          filter: { schemaVersion: 1, collectionRef: REF1 },
          limit: 50,
        });
        expect(listed.status, current.id).toBe("ok");
        if (listed.status !== "ok") return;
        expect(listed.value.items.length).toBe(current.expected.listCount);
        const first = listed.value.items[0];
        if (first !== undefined && first.state === "live") {
          expect(first.recordSchemaVersion).toBe(current.expected.recordSchemaVersion);
        }
        return;
      }
      const result = current.op === "update"
        ? await env.records.update({
          recordRef: { kind: "app-data-record", id: REC_ID, revision: 1 },
          expectedRevision: 1,
          metadata: { enabled: true, name: "note-01", migrated: true },
          idempotencyKey: "idem.upd.older",
        })
        : await env.records.delete({
          recordRef: { kind: "app-data-record", id: REC_ID, revision: 1 },
          expectedRevision: 1,
          idempotencyKey: "idem.del.older",
        });
      expect(result.status, current.id).toBe("error");
      if (result.status !== "error") return;
      expect(result.error.code).toBe(current.expected.code);
      const got = await env.records.get({ kind: "app-data-record", id: REC_ID, revision: 1 });
      expect(got.status).toBe("ok");
      if (got.status === "ok" && got.value.state === "live") {
        expect(got.value.recordSchemaVersion).toBe(current.expected.observeSchemaVersion);
      }
    });
  }
});

describe("WO-ITEM-27-003-A source", () => {
  test("write path uses getLive and does not change record get", () => {
    const source = readFileSync(
      "packages/sdk/src/app-data/adapters/app-data-service.ts",
      "utf8",
    );
    expect(source).toContain("collections.getLive");
    expect(source).toContain("APP_DATA_MIGRATION_REQUIRED");
    expect(source).not.toMatch(/AppDataCommitPort/);
    expect(source).not.toMatch(/app-data@1/);
  });
});
