import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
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
import { createAppDataRepairService } from "../../src/app-data/adapters/app-data-repair-service.js";
import {
  APP_DATA_RECORD_KIND,
  createAppDataRecordEnvelopeCodecV1,
} from "../../src/app-data/core/ports/record-store-codec.js";
import { reduceAppDataRecordV1 } from "../../src/app-data/core/domain/record.js";

type FixtureCase = Readonly<{
  id: string;
  op: "isolate" | "isolate-extra" | "repair";
  given:
    | "ready-def01-corrupt"
    | "ready-def01-live-bumped"
    | "ready-def01-isolated"
    | "ready-def01-isolated-bumped";
  expected: Readonly<{
    status: "ok" | "error";
    state?: "quarantined";
    revision?: number;
    code?: string;
    observeState?: "live";
    observeCode?: string;
  }>;
}>;

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-026";
  readonly cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "CAS-01-isolate-before-bump",
  "NEG-01-isolate-older-after-bump",
  "NEG-02-repair-after-bump",
  "NEG-03-isolate-extra",
  "REC-01-isolate-replay",
] as const;

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/isolate-get-live-v1.json", "utf8"),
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
  const compatibility = createAppDataCompatibilityService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store,
    clock,
    collections,
  });
  const repair = createAppDataRepairService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store,
    clock,
    collections,
  });
  return { owner: OWNER, clock, store, collections, records, compatibility, repair };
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

async function createLive(env: Env): Promise<void> {
  env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
  const created = await env.records.create({
    collectionRef: REF1,
    recordId: REC_ID,
    metadata: { enabled: true, name: "note-01" },
    idempotencyKey: "idem.create.01",
  });
  expect(created.status).toBe("ok");
}

async function plantCorrupt(env: Env): Promise<void> {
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
  const codec = createAppDataRecordEnvelopeCodecV1();
  const core = Object.freeze({
    owner: env.owner,
    kind: APP_DATA_RECORD_KIND,
    id: REC_ID,
    expectedRevision: live.value.ref.revision,
    value: reduced.value.next,
    codec,
  });
  await env.store.commit(Object.freeze({
    ...core,
    idempotencyKey: `idem.plant.corrupt.${REC_ID}`,
    inputFingerprint: computeAtomicCommitFingerprint(core),
  }));
}

async function setupGiven(given: FixtureCase["given"]): Promise<Env> {
  const env = createEnv();
  const registered = await env.collections.register(def01Register());
  expect(registered.status).toBe("ok");
  await createLive(env);
  if (given === "ready-def01-live-bumped") {
    await bumpToV2(env);
    return env;
  }
  await plantCorrupt(env);
  if (given === "ready-def01-corrupt") return env;
  const isolated = await env.compatibility.isolate({
    recordRef: { kind: "app-data-record", id: REC_ID, revision: 2 },
    expectedRevision: 2,
    idempotencyKey: "idem.isolate.01",
  });
  expect(isolated.status).toBe("ok");
  if (given === "ready-def01-isolated-bumped") {
    await bumpToV2(env);
  }
  return env;
}

describe("FX-ITEM-27-026 isolate/repair getLive", () => {
  test("fixture header and closed 5-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-026");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  for (const current of fixture.cases) {
    test(current.id, async () => {
      const env = await setupGiven(current.given);
      if (current.op === "repair") {
        const result = await env.repair.repair({
          recordRef: { kind: "app-data-record", id: REC_ID, revision: 3 },
          expectedRevision: 3,
          metadata: { enabled: true, name: "note-01", migrated: true },
          idempotencyKey: "idem.repair.after-bump",
        });
        expect(result.status, current.id).toBe("error");
        if (result.status !== "error") return;
        expect(result.error.code).toBe(current.expected.code);
        expect(result.error.code).not.toBe("APP_DATA_COLLECTION_NOT_FOUND");
        const got = await env.records.get({ kind: "app-data-record", id: REC_ID, revision: 3 });
        expect(got.status).toBe("error");
        if (got.status === "error") {
          expect(got.error.code).toBe(current.expected.observeCode);
        }
        return;
      }
      const result = await env.compatibility.isolate(
        current.op === "isolate-extra"
          ? {
            recordRef: { kind: "app-data-record", id: REC_ID, revision: 2 },
            expectedRevision: 2,
            idempotencyKey: "idem.isolate.extra",
            extra: true,
          }
          : {
            recordRef: { kind: "app-data-record", id: REC_ID, revision: current.given === "ready-def01-live-bumped" ? 1 : 2 },
            expectedRevision: current.given === "ready-def01-live-bumped" ? 1 : 2,
            idempotencyKey: current.given === "ready-def01-isolated" ? "idem.isolate.01" : "idem.isolate.01",
          },
      );
      expect(result.status, current.id).toBe(current.expected.status);
      if (current.expected.status === "error") {
        if (result.status !== "error") return;
        expect(result.error.code).toBe(current.expected.code);
        expect(result.error.code).not.toBe("APP_DATA_COLLECTION_NOT_FOUND");
        if (current.expected.observeState === "live") {
          const got = await env.records.get({ kind: "app-data-record", id: REC_ID, revision: 1 });
          expect(got.status).toBe("ok");
          if (got.status === "ok") expect(got.value.state).toBe("live");
        }
        return;
      }
      if (result.status !== "ok") return;
      expect(result.value.state).toBe("quarantined");
      if (current.expected.revision !== undefined) {
        expect(result.value.revision).toBe(current.expected.revision);
      }
    });
  }
});

describe("WO-ITEM-27-006-G source", () => {
  test("isolate and repair use getLive", () => {
    const compatibility = readFileSync(
      "packages/sdk/src/app-data/adapters/app-data-compatibility-service.ts",
      "utf8",
    );
    const repair = readFileSync(
      "packages/sdk/src/app-data/adapters/app-data-repair-service.ts",
      "utf8",
    );
    expect(compatibility).toContain("collections.getLive");
    expect(repair).toContain("collections.getLive");
    expect(compatibility).not.toMatch(/AppDataCommitPort/);
    expect(repair).not.toMatch(/app-data@1/);
  });
});
