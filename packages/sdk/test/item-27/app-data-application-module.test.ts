import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { createExecutableAttachmentRegistry } from "../../src/admin/core/application/attachment-registry.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../src/testing/virtual-clock.js";
import type { AppDataCollectionRegisterInputV1 } from "../../src/app-data/adapters/collection-registry-service.js";
import {
  createAppDataApplicationModule,
  type AppDataApplicationModuleDepsV1,
} from "../../src/app-data/adapters/app-data-application-module.js";

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-024";
  readonly cases: readonly Readonly<{
    id: string;
    given: "module" | "extra-dep" | "missing-store";
    expected: Readonly<{
      status: "ok" | "throw";
      getAfter?: "NOT_FOUND";
      code?: string;
      fromSchemaVersion?: number;
      toSchemaVersion?: number;
    }>;
  }>[];
}>;

const CASE_IDS = [
  "CAS-01-keys-and-vertical",
  "CAS-02-bump-migrate",
  "NEG-01-extra-dep",
  "NEG-02-missing-store",
] as const;
const MODULE_KEYS = [
  "collections",
  "records",
  "batches",
  "compatibility",
  "portability",
  "migration",
] as const;
const REF1 = Object.freeze({ kind: "app-data-collection" as const, id: "notes.v1", revision: 1 });
const OWNER = Object.freeze({ appId: "app.item27.fx", ownerSubjectId: "owner.item27.fx.001" });
const RUNTIME_ID = "runtime.item27.fx.001";
const CLOCK_SEED = "sha256:d9e72dbe18191cb71cec7bbb6c5468091d1eb190245820554bd2a6f41879a40a" as const;
const STORE_EPOCH = "sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193" as const;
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

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/application-module-v1.json", "utf8"),
) as FixtureFile;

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

function v2Replacement(): Record<string, unknown> {
  return {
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
    validatorCallback: Object.freeze({}),
    migratorCallbacks: [goodMigrator],
  };
}

function baseParts() {
  const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const clock = createVirtualClock({
    schemaVersion: 1,
    seed: CLOCK_SEED,
    wallTimeMs: 1_700_000_000_000,
    monotonicMs: 1_700_000_000_000,
  });
  const attachments = createExecutableAttachmentRegistry({ runtimeInstanceId: RUNTIME_ID });
  return { store, clock, attachments };
}

function validDeps(): AppDataApplicationModuleDepsV1 {
  const parts = baseParts();
  return Object.freeze({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: parts.store,
    clock: parts.clock,
    attachments: parts.attachments,
  });
}

describe("FX-ITEM-27-024 application module", () => {
  test("fixture header and closed 4-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-024");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  test("CAS-01-keys-and-vertical", async () => {
    const module = createAppDataApplicationModule(validDeps());
    expect(Object.keys(module)).toEqual([...MODULE_KEYS]);
    expect(Object.hasOwn(module, "secure")).toBe(false);
    expect(typeof module.migration.migrateRecord).toBe("function");
    const registered = await module.collections.register(def01Register());
    expect(registered.status).toBe("ok");
    const created = await module.records.create({
      collectionRef: REF1,
      recordId: "rec.01",
      metadata: { enabled: true, name: "note-01" },
      idempotencyKey: "idem.create.01",
    });
    expect(created.status).toBe("ok");
    const exported = await module.portability.exportInventory({
      collectionRef: REF1,
      limit: 50,
    });
    expect(exported.status).toBe("ok");
    if (exported.status === "ok") {
      expect(exported.value.exportedCount).toBe(1);
    }
    const headers = await module.portability.purgeHeaders({
      collectionRef: REF1,
      idempotencyKey: "idem.hdr.01",
      records: [{
        recordRef: { kind: "app-data-record", id: "rec.01", revision: 1 },
        expectedRevision: 1,
      }],
    });
    expect(headers.status).toBe("ok");
    const purged = await module.collections.purgeCollection({
      collectionRef: REF1,
      expectedRevision: 1,
      idempotencyKey: "idem.col.01",
    });
    expect(purged.status).toBe("ok");
    const after = await module.collections.get(REF1);
    expect(after.status).toBe("error");
    if (after.status === "error") {
      expect(after.error.code).toBe("APP_DATA_COLLECTION_NOT_FOUND");
    }
  });

  test("CAS-02-bump-migrate", async () => {
    const parts = baseParts();
    const module = createAppDataApplicationModule(Object.freeze({
      owner: OWNER,
      runtimeInstanceId: RUNTIME_ID,
      store: parts.store,
      clock: parts.clock,
      attachments: parts.attachments,
    }));
    expect(Object.keys(module)).toEqual([...MODULE_KEYS]);
    const registered = await module.collections.register(def01Register());
    expect(registered.status).toBe("ok");
    parts.clock.restart({ wallTimeMs: 1_700_000_002_000, monotonicMs: 1_700_000_002_000 });
    const created = await module.records.create({
      collectionRef: REF1,
      recordId: "rec.01",
      metadata: { enabled: true, name: "note-01" },
      idempotencyKey: "idem.create.01",
    });
    expect(created.status).toBe("ok");
    const bumped = await module.collections.update({
      collectionRef: REF1,
      expectedRevision: 1,
      replacement: v2Replacement(),
      idempotencyKey: "idem.upd.bump",
    });
    expect(bumped.status).toBe("ok");
    parts.clock.restart({ wallTimeMs: 1_700_000_003_000, monotonicMs: 1_700_000_003_000 });
    const migrated = await module.migration.migrateRecord({
      recordRef: { kind: "app-data-record", id: "rec.01", revision: 1 },
      expectedRevision: 1,
      idempotencyKey: "idem.migrate.01",
    });
    expect(migrated.status).toBe("ok");
    if (migrated.status !== "ok") return;
    expect(migrated.value.fromSchemaVersion).toBe(1);
    expect(migrated.value.toSchemaVersion).toBe(2);
    const visible = await module.records.get({
      kind: "app-data-record",
      id: "rec.01",
      revision: 2,
    });
    expect(visible.status).toBe("ok");
    if (visible.status === "ok" && visible.value.state === "live") {
      expect(visible.value.recordSchemaVersion).toBe(2);
    }
  });

  test("NEG-01-extra-dep", () => {
    expect(() => createAppDataApplicationModule({
      ...validDeps(),
      note: true,
    } as unknown as AppDataApplicationModuleDepsV1)).toThrowError(
      expect.objectContaining({ code: "RUNTIME_OPTIONS_INVALID" }),
    );
  });

  test("NEG-02-missing-store", () => {
    const parts = baseParts();
    expect(() => createAppDataApplicationModule({
      owner: OWNER,
      runtimeInstanceId: RUNTIME_ID,
      clock: parts.clock,
      attachments: parts.attachments,
    } as unknown as AppDataApplicationModuleDepsV1)).toThrowError(
      expect.objectContaining({ code: "RUNTIME_OPTIONS_INVALID" }),
    );
  });

  test("source stays internal", () => {
    const source = readFileSync(
      "packages/sdk/src/app-data/adapters/app-data-application-module.ts",
      "utf8",
    );
    expect(source).toContain("createAppDataMigrationService");
    expect(source).not.toContain("@prologue/sdk");
    expect(source).not.toContain("composition/app-data-module");
    expect(source).not.toContain("SecureContent");
    expect(source).not.toContain("app-data@1");
  });
});
