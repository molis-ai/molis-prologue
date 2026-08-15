import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { createExecutableAttachmentRegistry } from "../../src/kernel/admin/attachment-registry.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../src/testing/virtual-clock.js";
import type { AppDataCollectionRegisterInputV1 } from "../../src/app-data/application/collection-registry-service.js";
import { createAppDataCollectionRegistryService } from "../../src/app-data/application/collection-registry-service.js";
import { createAppDataRecordService } from "../../src/app-data/application/app-data-service.js";
import {
  createAppDataPortabilityService,
  type AppDataPurgeHeadersInputV1,
} from "../../src/app-data/application/app-data-portability-service.js";

type FixtureExpected = Readonly<{
  status: "ok" | "error";
  previousRevision?: number;
  getAfter?: "ok" | "NOT_FOUND";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  given: "empty" | "ready-def01" | "ready-def01-live1" | "ready-def01-headers-purged" | "ready-def01-purged";
  input: unknown;
  expected: FixtureExpected;
}>;

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-019";
  readonly cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "CAS-01-empty",
  "CAS-02-deny-live",
  "CAS-03-after-headers",
  "CAS-04-replay",
  "NEG-01-extra-key",
  "NEG-02-absent",
  "NEG-03-revision",
] as const;

const RECEIPT_KEYS = ["schemaVersion", "collectionRef", "previousRevision"] as const;
const REF1 = Object.freeze({ kind: "app-data-collection" as const, id: "notes.v1", revision: 1 });
const OWNER = Object.freeze({ appId: "app.item27.fx", ownerSubjectId: "owner.item27.fx.001" });
const RUNTIME_ID = "runtime.item27.fx.001";
const CLOCK0 = 1_700_000_000_000;
const CLOCK_SEED = "sha256:d9e72dbe18191cb71cec7bbb6c5468091d1eb190245820554bd2a6f41879a40a" as const;
const STORE_EPOCH = "sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193" as const;

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/collection-purge-v1.json", "utf8"),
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

function def01Register(idempotencyKey: string): AppDataCollectionRegisterInputV1 {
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
    idempotencyKey,
    validatorCallback: Object.freeze({}),
  } as AppDataCollectionRegisterInputV1;
}

function createEnv() {
  const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const clock = createVirtualClock({
    schemaVersion: 1,
    seed: CLOCK_SEED,
    wallTimeMs: CLOCK0,
    monotonicMs: CLOCK0,
  });
  const attachments = createExecutableAttachmentRegistry({ runtimeInstanceId: RUNTIME_ID });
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
  const portability = createAppDataPortabilityService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store,
    collections,
  });
  return { collections, records, portability };
}

function caseById(id: (typeof CASE_IDS)[number]): FixtureCase {
  const current = fixture.cases.find((row) => row.id === id);
  if (current === undefined) throw new Error(id);
  return current;
}

async function setupGiven(given: FixtureCase["given"]) {
  const env = createEnv();
  if (given === "empty") return env;
  const registered = await env.collections.register(def01Register("idem.reg.01"));
  expect(registered.status).toBe("ok");
  if (given === "ready-def01") return env;
  if (given === "ready-def01-live1" || given === "ready-def01-headers-purged") {
    const created = await env.records.create({
      collectionRef: REF1,
      recordId: "rec.01",
      metadata: { enabled: true, name: "note-01" },
      idempotencyKey: "idem.create.01",
    });
    expect(created.status).toBe("ok");
  }
  if (given === "ready-def01-headers-purged") {
    const purged = await env.portability.purgeHeaders({
      collectionRef: REF1,
      idempotencyKey: "idem.hdr.01",
      records: [{ recordRef: { kind: "app-data-record", id: "rec.01", revision: 1 }, expectedRevision: 1 }],
    } as AppDataPurgeHeadersInputV1);
    expect(purged.status).toBe("ok");
  }
  if (given === "ready-def01-purged") {
    const first = await env.collections.purgeCollection(
      caseById("CAS-01-empty").input as Parameters<typeof env.collections.purgeCollection>[0],
    );
    expect(first.status).toBe("ok");
  }
  return env;
}

describe("FX-ITEM-27-019 collection Admin purge", () => {
  test("fixture header and closed 7-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-019");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(JSON.stringify(fixture)).not.toContain("UNCOMPUTED");
  });

  for (const current of fixture.cases) {
    test(current.id, async () => {
      const env = await setupGiven(current.given);
      const result = await env.collections.purgeCollection(
        current.input as Parameters<typeof env.collections.purgeCollection>[0],
      );
      expect(result.status, current.id).toBe(current.expected.status);
      if (current.expected.status === "error") {
        expect(result.status).toBe("error");
        if (result.status !== "error") return;
        expect(result.error.code, current.id).toBe(current.expected.code);
        expect(result.error.message, current.id).toBe(result.error.code);
      } else {
        expect(result.status).toBe("ok");
        if (result.status !== "ok") return;
        expect(Object.keys(result.value), current.id).toEqual([...RECEIPT_KEYS]);
        expect(result.value.schemaVersion).toBe(1);
        expect(result.value.previousRevision).toBe(current.expected.previousRevision);
        expect(Object.hasOwn(result.value, "owner")).toBe(false);
      }
      if (current.expected.getAfter === "NOT_FOUND") {
        const after = await env.collections.get(REF1);
        expect(after.status, `${current.id}:getAfter`).toBe("error");
        if (after.status === "error") {
          expect(after.error.code).toBe("APP_DATA_COLLECTION_NOT_FOUND");
        }
      }
      if (current.expected.getAfter === "ok") {
        const after = await env.collections.get(REF1);
        expect(after.status, `${current.id}:getAfter`).toBe("ok");
      }
    });
  }

  test("does not use no-active factory", () => {
    const source = readFileSync(
      "packages/sdk/src/app-data/application/memory-collection-reference-truth.ts",
      "utf8",
    );
    expect(source).not.toContain("createNoActiveReferenceTruthAdapter");
    expect(source).toContain("createMemoryAppDataCollectionReferenceTruth");
  });
});
