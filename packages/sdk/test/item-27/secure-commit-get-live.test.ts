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
import { createAppDataSecureRecordCommitService } from "../../src/app-data/adapters/secure-record-commit-service.js";
import {
  createMemoryHost,
  type CreateMemoryHostOptions,
  type MemoryHostCapabilityId,
} from "../../src/testing/memory-host.js";
import type { SecureContentHostPort } from "../../src/host/contract.js";

type FixtureExpected = Readonly<{
  status: "ok" | "error";
  recordSchemaVersion?: number;
  collectionRevision?: number;
  revision?: number;
  code?: string;
  observeSchemaVersion?: number;
  stageCount: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  op: "create" | "create-bad" | "replace" | "purge";
  given: "ready-secure-bumped" | "ready-secure-live-bumped" | "ready-secure-created-after-bump";
  expected: FixtureExpected;
}>;

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-029";
  readonly cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "CAS-01-create-after-bump",
  "NEG-01-replace-older",
  "NEG-02-purge-older",
  "NEG-03-create-bad-v2-metadata",
  "REC-01-create-replay",
] as const;

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/secure-commit-get-live-v1.json", "utf8"),
) as FixtureFile;

const OWNER = Object.freeze({ appId: "com.prologue.stage", ownerSubjectId: "owner:a" });
const RUNTIME_ID = "runtime.item27.secure.001";
const CLOCK0 = 1_700_000_000_000;
const CLOCK2 = 1_700_000_002_000;
const CLOCK3 = 1_700_000_003_000;
const CLOCK_SEED = "sha256:d9e72dbe18191cb71cec7bbb6c5468091d1eb190245820554bd2a6f41879a40a" as const;
const STORE_EPOCH = "sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193" as const;
const REF1 = Object.freeze({ kind: "app-data-collection" as const, id: "vault.v1", revision: 1 });
const REC_ID = "rec.secret.01";
const TEXT = new TextEncoder();
const CAPABILITY_IDS = Object.freeze([
  "clock.monotonic@1",
  "secure-content-stage@1",
  "secure-content@1",
  "storage.atomic@1",
  "storage.journal@1",
  "storage.lease@1",
  "storage.schema-migration@1",
] as const satisfies readonly MemoryHostCapabilityId[]);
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
const RAW_SCHEMA = Object.freeze({
  type: "object",
  properties: Object.freeze({ name: Object.freeze({ type: "string", minLength: 1 }) }),
  required: Object.freeze(["name"]),
  additionalProperties: false,
});
const RAW_SCHEMA_V2 = Object.freeze({
  type: "object",
  properties: Object.freeze({
    name: Object.freeze({ type: "string", minLength: 1 }),
    migrated: Object.freeze({ type: "boolean", const: true }),
  }),
  required: Object.freeze(["name", "migrated"]),
  additionalProperties: false,
});
const BODY_SCHEMA = Object.freeze({
  type: "object",
  properties: Object.freeze({ n: Object.freeze({ type: "number" }) }),
  required: Object.freeze(["n"]),
  additionalProperties: false,
});
const LIMITS = Object.freeze({
  maxMetadataBytes: 4096,
  maxSecureBodyBytes: 32,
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

function body(n: number): Uint8Array {
  return TEXT.encode(JSON.stringify({ n }));
}

function hostOptions(): CreateMemoryHostOptions {
  return Object.freeze({
    schemaVersion: 1 as const,
    seed: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
    ownerSubjectId: OWNER.ownerSubjectId,
    platform: "linux",
    capabilities: CAPABILITY_IDS,
    secureContentMode: "opaque_test_vault",
    clock: Object.freeze({
      now() {
        return Object.freeze({
          wallTimeMs: CLOCK2,
          monotonicMs: CLOCK2,
          clockFingerprint: "secure-appdata-clock",
        });
      },
    }),
  });
}

function handshakeRequest() {
  return Object.freeze({
    clientProtocol: Object.freeze({
      min: Object.freeze({ major: 1, minor: 0 }),
      max: Object.freeze({ major: 1, minor: 0 }),
    }),
    app: Object.freeze({
      appId: OWNER.appId,
      appVersion: "1.0.0",
      dataCompatibilityVersion: 1,
    }),
    requiredCapabilities: CAPABILITY_IDS.map((id) => Object.freeze({
      id,
      minMajor: 1,
      minMinor: 0,
      required: true,
    })),
    optionalCapabilities: Object.freeze([]),
  });
}

function wrapSecure(inner: SecureContentHostPort): {
  port: SecureContentHostPort;
  stages: { count: number };
} {
  const stages = { count: 0 };
  const port: SecureContentHostPort = Object.freeze({
    provisionKeyScope: inner.provisionKeyScope.bind(inner),
    write: inner.write.bind(inner),
    authorizeUse: inner.authorizeUse.bind(inner),
    destroy: inner.destroy.bind(inner),
    async beginStage(input: Parameters<SecureContentHostPort["beginStage"]>[0]) {
      stages.count += 1;
      return inner.beginStage(input);
    },
    inspectStage: inner.inspectStage.bind(inner),
    publish: inner.publish.bind(inner),
    listUnpublished: inner.listUnpublished.bind(inner),
  });
  return { port, stages };
}

async function createEnv() {
  const clock = createVirtualClock({
    schemaVersion: 1,
    seed: CLOCK_SEED,
    wallTimeMs: CLOCK0,
    monotonicMs: CLOCK0,
  });
  const host = createMemoryHost(hostOptions());
  await host.handshake(handshakeRequest());
  const wrappedSecure = wrapSecure(host.secureContent);
  const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const attachments = createExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>({
    runtimeInstanceId: RUNTIME_ID,
  });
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
  const secure = createAppDataSecureRecordCommitService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store,
    clock,
    collections,
    secureContent: wrappedSecure.port,
  });
  return { clock, collections, records, secure, stages: wrappedSecure.stages };
}

type Env = Awaited<ReturnType<typeof createEnv>>;

function def01Register(): AppDataCollectionRegisterInputV1 {
  return {
    collectionId: "vault.v1",
    recordSchemaVersion: 1,
    migrationBaseSchemaVersion: 1,
    dataClass: "secure_content",
    metadataSchema: cloneData(RAW_SCHEMA),
    secureBodySchema: { presence: "present", schema: cloneData(BODY_SCHEMA) },
    validator: VALIDATOR,
    migrationChain: [],
    limits: LIMITS,
    retention: { kind: "until_explicit_purge" },
    quarantinePolicy: "allow_healthy_records",
    idempotencyKey: "idem.reg.vault",
    validatorCallback: Object.freeze({}),
  } as AppDataCollectionRegisterInputV1;
}

function v2Replacement(): Record<string, unknown> {
  return {
    recordSchemaVersion: 2,
    migrationBaseSchemaVersion: 1,
    dataClass: "secure_content",
    metadataSchema: cloneData(RAW_SCHEMA_V2),
    secureBodySchema: { presence: "present", schema: cloneData(BODY_SCHEMA) },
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
  metadata: { name: "one", migrated: true },
  secureBody: { plaintext: body(1) },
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
  const env = await createEnv();
  const registered = await env.collections.register(def01Register());
  expect(registered.status).toBe("ok");
  if (given === "ready-secure-live-bumped") {
    env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
    const created = await env.secure.create({
      collectionRef: REF1,
      recordId: REC_ID,
      metadata: { name: "one" },
      secureBody: { plaintext: body(1) },
      idempotencyKey: "idem.create.01",
    });
    expect(created.status).toBe("ok");
    await bumpToV2(env);
    env.stages.count = 0;
    return env;
  }
  await bumpToV2(env);
  if (given === "ready-secure-created-after-bump") {
    env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
    const created = await env.secure.create(CREATE_V2);
    expect(created.status).toBe("ok");
    env.stages.count = 0;
  }
  return env;
}

describe("FX-ITEM-27-029 secure commit getLive", () => {
  test("fixture header and closed 5-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-029");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(JSON.stringify(fixture)).not.toContain("UNCOMPUTED");
  });

  for (const current of fixture.cases) {
    test(current.id, async () => {
      const env = await setupGiven(current.given);
      env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
      if (current.op === "create" || current.op === "create-bad") {
        const result = await env.secure.create(
          current.op === "create-bad"
            ? {
              collectionRef: REF1,
              recordId: "rec.bad.01",
              metadata: { name: "one" },
              secureBody: { plaintext: body(1) },
              idempotencyKey: "idem.create.bad",
            }
            : CREATE_V2,
        );
        expect(result.status, current.id).toBe(current.expected.status);
        expect(env.stages.count).toBe(current.expected.stageCount);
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
      const result = current.op === "replace"
        ? await env.secure.replace({
          recordRef: { kind: "app-data-record", id: REC_ID, revision: 1 },
          expectedRevision: 1,
          metadata: { name: "one", migrated: true },
          secureBody: { plaintext: body(2) },
          idempotencyKey: "idem.replace.older",
        })
        : await env.secure.purge({
          recordRef: { kind: "app-data-record", id: REC_ID, revision: 1 },
          expectedRevision: 1,
          metadata: { name: "one", migrated: true },
          idempotencyKey: "idem.purge.older",
        });
      expect(result.status, current.id).toBe("error");
      expect(env.stages.count).toBe(current.expected.stageCount);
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

describe("WO-ITEM-27-004-B source", () => {
  test("secure commit uses getLive and does not call write()", () => {
    const source = readFileSync(
      "packages/sdk/src/app-data/adapters/secure-record-commit-service.ts",
      "utf8",
    );
    expect(source).toContain("collections.getLive");
    expect(source).toContain("APP_DATA_MIGRATION_REQUIRED");
    expect(source).not.toMatch(/secureContent\.write\(/);
    expect(source).not.toContain("app-data@1");
  });
});
