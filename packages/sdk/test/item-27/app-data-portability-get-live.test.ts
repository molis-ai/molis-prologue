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
import {
  createAppDataBatchService,
  createMemoryAppDataAtomicHeaderCommit,
} from "../../src/app-data/adapters/app-data-batch-service.js";
import { createAppDataPortabilityService } from "../../src/app-data/adapters/app-data-portability-service.js";

type FixtureCase = Readonly<{
  id: string;
  op: "exportInventory" | "purgeHeaders" | "importMetadata" | "export-extra";
  given: "ready-def01-live-bumped" | "ready-def01-bumped";
  expected: Readonly<{
    status: "ok" | "error";
    exportedCount?: number;
    purgedCount?: number;
    code?: string;
    notCode?: string;
  }>;
}>;

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-027";
  readonly cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "CAS-01-export-after-bump",
  "CAS-02-purge-after-bump",
  "NEG-01-import-v1-metadata",
  "NEG-02-extra-key",
] as const;

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/portability-get-live-v1.json", "utf8"),
) as FixtureFile;

const OWNER = Object.freeze({ appId: "app.item27.fx", ownerSubjectId: "owner.item27.fx.001" });
const RUNTIME_ID = "runtime.item27.fx.001";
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
    wallTimeMs: 1_700_000_000_000,
    monotonicMs: 1_700_000_000_000,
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
  const batches = createAppDataBatchService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store,
    clock,
    collections,
    atomicBatch: createMemoryAppDataAtomicHeaderCommit({ store, capability: "available" }),
  });
  const portability = createAppDataPortabilityService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store,
    collections,
    batches,
  });
  return { clock, collections, records, portability };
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

async function setupGiven(given: FixtureCase["given"]): Promise<Env> {
  const env = createEnv();
  const registered = await env.collections.register(def01Register());
  expect(registered.status).toBe("ok");
  if (given === "ready-def01-live-bumped") {
    env.clock.restart({ wallTimeMs: 1_700_000_002_000, monotonicMs: 1_700_000_002_000 });
    const created = await env.records.create({
      collectionRef: REF1,
      recordId: REC_ID,
      metadata: { enabled: true, name: "note-01" },
      idempotencyKey: "idem.create.01",
    });
    expect(created.status).toBe("ok");
  }
  const bumped = await env.collections.update({
    collectionRef: REF1,
    expectedRevision: 1,
    replacement: {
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
    },
    idempotencyKey: "idem.upd.bump",
  });
  expect(bumped.status).toBe("ok");
  return env;
}

describe("FX-ITEM-27-027 portability getLive", () => {
  test("fixture header and closed 4-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-027");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  for (const current of fixture.cases) {
    test(current.id, async () => {
      const env = await setupGiven(current.given);
      if (current.op === "exportInventory" || current.op === "export-extra") {
        const result = await env.portability.exportInventory(
          current.op === "export-extra"
            ? { collectionRef: REF1, limit: 50, extra: true }
            : { collectionRef: REF1, limit: 50 },
        );
        expect(result.status, current.id).toBe(current.expected.status);
        if (result.status === "ok") {
          expect(result.value.exportedCount).toBe(current.expected.exportedCount);
        } else {
          expect(result.error.code).toBe(current.expected.code);
        }
        return;
      }
      if (current.op === "purgeHeaders") {
        const result = await env.portability.purgeHeaders({
          collectionRef: REF1,
          idempotencyKey: "idem.purge.after-bump",
          records: [{
            recordRef: { kind: "app-data-record", id: REC_ID, revision: 1 },
            expectedRevision: 1,
          }],
        });
        expect(result.status, current.id).toBe("ok");
        if (result.status === "ok") {
          expect(result.value.purgedCount).toBe(current.expected.purgedCount);
        }
        return;
      }
      const result = await env.portability.importMetadata({
        collectionRef: REF1,
        idempotencyKey: "idem.import.v1",
        entries: [{ recordId: "rec.import.01", metadata: { enabled: true, name: "note-02" } }],
      });
      expect(result.status, current.id).toBe("error");
      if (result.status !== "error") return;
      expect(result.error.code).not.toBe(current.expected.notCode);
    });
  }
});

describe("WO-ITEM-27-007-D source", () => {
  test("portability uses getLive", () => {
    const source = readFileSync(
      "packages/sdk/src/app-data/adapters/app-data-portability-service.ts",
      "utf8",
    );
    expect(source).toContain("collections.getLive");
    expect(source).not.toMatch(/AppDataCommitPort/);
    expect(source).not.toContain("app-data@1");
  });
});
