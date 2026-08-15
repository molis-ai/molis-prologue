import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { createExecutableAttachmentRegistry } from "../../src/kernel/admin/attachment-registry.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../src/testing/virtual-clock.js";
import type { AppDataCollectionRegisterInputV1 } from "../../src/app-data/application/collection-registry-service.js";
import {
  createAppDataApplicationModule,
  type AppDataApplicationModuleDepsV1,
} from "../../src/app-data/application/app-data-application-module.js";

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-020";
  readonly cases: readonly Readonly<{
    id: string;
    given: "module" | "extra-dep" | "missing-store";
    expected: Readonly<{ status: "ok" | "throw"; getAfter?: "NOT_FOUND"; code?: string }>;
  }>[];
}>;

const CASE_IDS = ["CAS-01-vertical", "NEG-01-extra-dep", "NEG-02-missing-store"] as const;
const MODULE_KEYS = ["collections", "records", "batches", "compatibility", "portability"] as const;
const REF1 = Object.freeze({ kind: "app-data-collection" as const, id: "notes.v1", revision: 1 });
const OWNER = Object.freeze({ appId: "app.item27.fx", ownerSubjectId: "owner.item27.fx.001" });
const RUNTIME_ID = "runtime.item27.fx.001";
const CLOCK_SEED = "sha256:d9e72dbe18191cb71cec7bbb6c5468091d1eb190245820554bd2a6f41879a40a" as const;
const STORE_EPOCH = "sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193" as const;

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

function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function def01Register(): AppDataCollectionRegisterInputV1 {
  return {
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
    idempotencyKey: "idem.reg.01",
    validatorCallback: Object.freeze({}),
  } as AppDataCollectionRegisterInputV1;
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

describe("FX-ITEM-27-020 application module", () => {
  test("fixture header and closed 3-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-020");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  test("CAS-01-vertical", async () => {
    const module = createAppDataApplicationModule(validDeps());
    expect(Object.keys(module)).toEqual([...MODULE_KEYS]);
    expect(Object.hasOwn(module, "secure")).toBe(false);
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
      "packages/sdk/src/app-data/application/app-data-application-module.ts",
      "utf8",
    );
    expect(source).not.toContain("@prologue/sdk");
    expect(source).not.toContain("composition/app-data-module");
    expect(source).not.toContain("SecureContent");
    expect(source).not.toContain("app-data@1");
  });
});
