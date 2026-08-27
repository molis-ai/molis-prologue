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
  createAppDataPortabilityService,
  type AppDataPurgeHeadersInputV1,
  type AppDataPurgeHeadersReceiptV1,
} from "../../src/app-data/adapters/app-data-portability-service.js";
import {
  APP_DATA_RECORD_KIND,
  createAppDataRecordEnvelopeCodecV1,
} from "../../src/app-data/core/ports/record-store-codec.js";

type FixtureExpected = Readonly<{
  status: "ok" | "error";
  purgedCount?: number;
  keyDestroyed?: true;
  cleanup?: "complete";
  storeMutationCount?: number;
  code?: string;
  issue?: Readonly<{ path: string }>;
}>;

type FixtureCase = Readonly<{
  id: string;
  given:
    | "ready-def01"
    | "ready-def01-live1"
    | "ready-def01-tomb2"
    | "ready-def01-purged-one"
    | "ready-def01-other-live";
  input: unknown;
  expected: FixtureExpected;
}>;

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-018";
  readonly cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "CAS-01-purge-live",
  "CAS-02-purge-tombstone",
  "CAS-03-replay",
  "NEG-01-extra-key",
  "NEG-02-absent",
  "NEG-03-revision",
  "NEG-04-cross-collection",
] as const;

const RECEIPT_KEYS = [
  "schemaVersion",
  "collectionRef",
  "keyDestroyed",
  "cleanup",
  "purgedCount",
  "records",
] as const;
const RECORD_KEYS = ["recordRef", "previousRevision"] as const;
const REC_01 = "rec.01";

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/purge-headers-v1.json", "utf8"),
) as FixtureFile;

const OWNER = Object.freeze({ appId: "app.item27.fx", ownerSubjectId: "owner.item27.fx.001" });
const RUNTIME_ID = "runtime.item27.fx.001";
const CLOCK0 = 1_700_000_000_000;
const CLOCK2 = 1_700_000_002_000;
const CLOCK3 = 1_700_000_003_000;
const CLOCK_SEED = "sha256:d9e72dbe18191cb71cec7bbb6c5468091d1eb190245820554bd2a6f41879a40a" as const;
const STORE_EPOCH = "sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193" as const;
const REF1 = Object.freeze({ kind: "app-data-collection" as const, id: "notes.v1", revision: 1 });
const OTHER_REF = Object.freeze({ kind: "app-data-collection" as const, id: "other.v1", revision: 1 });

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

function def01Register(overrides: Readonly<{
  idempotencyKey: string;
  attach?: boolean;
  collectionId?: string;
}>): Record<string, unknown> {
  const input: Record<string, unknown> = {
    collectionId: overrides.collectionId ?? "notes.v1",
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
    idempotencyKey: overrides.idempotencyKey,
  };
  if (overrides.attach === true) {
    input.validatorCallback = Object.freeze({});
  }
  return input;
}

function wrapStore(inner: AtomicStorePort): {
  store: AtomicStorePort;
  commits: { count: number };
} {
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
      commits.count += 1;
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
  const kernel = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const wrapped = wrapStore(kernel);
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
  const portability = createAppDataPortabilityService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: wrapped.store,
    collections,
  });
  return {
    owner: OWNER,
    store: wrapped.store,
    clock,
    commits: wrapped.commits,
    collections,
    records,
    portability,
  };
}

type Env = ReturnType<typeof createEnv>;

function caseById(id: (typeof CASE_IDS)[number]): FixtureCase {
  const current = fixture.cases.find((row) => row.id === id);
  if (current === undefined) {
    throw new Error(id);
  }
  return current;
}

async function registerReady(
  env: Env,
  overrides: Readonly<{ idempotencyKey: string; collectionId?: string }> = {
    idempotencyKey: "idem.reg.01",
  },
): Promise<void> {
  const result = await env.collections.register(
    def01Register({
      idempotencyKey: overrides.idempotencyKey,
      collectionId: overrides.collectionId,
      attach: true,
    }) as unknown as AppDataCollectionRegisterInputV1,
  );
  expect(result.status).toBe("ok");
}

async function createLive1(
  env: Env,
  collectionRef = REF1,
  idempotencyKey = "idem.create.01",
): Promise<void> {
  env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
  const created = await env.records.create({
    collectionRef,
    recordId: REC_01,
    metadata: { enabled: true, name: "note-01" },
    idempotencyKey,
  });
  expect(created.status).toBe("ok");
}

async function deleteToTomb2(env: Env): Promise<void> {
  env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
  const deleted = await env.records.delete({
    recordRef: { kind: "app-data-record", id: REC_01, revision: 1 },
    expectedRevision: 1,
    idempotencyKey: "idem.delete.01",
  });
  expect(deleted.status).toBe("ok");
}

async function setupGiven(given: FixtureCase["given"]): Promise<Env> {
  const env = createEnv();
  await registerReady(env);
  if (given === "ready-def01-live1") {
    await createLive1(env);
  }
  if (given === "ready-def01-tomb2") {
    await createLive1(env);
    await deleteToTomb2(env);
  }
  if (given === "ready-def01-purged-one") {
    await createLive1(env);
    const seeded = await env.portability.purgeHeaders(
      caseById("CAS-01-purge-live").input as AppDataPurgeHeadersInputV1,
    );
    expect(seeded.status).toBe("ok");
  }
  if (given === "ready-def01-other-live") {
    await registerReady(env, { idempotencyKey: "idem.reg.other.01", collectionId: "other.v1" });
    await createLive1(env, OTHER_REF, "idem.create.other.01");
  }
  env.commits.count = 0;
  return env;
}

async function loadRecord(env: Env, recordId: string) {
  return env.store.get({
    owner: env.owner,
    kind: APP_DATA_RECORD_KIND,
    id: recordId,
    codec: createAppDataRecordEnvelopeCodecV1(),
  });
}

function assertClosedReceipt(caseId: string, receipt: AppDataPurgeHeadersReceiptV1): void {
  expect(Object.keys(receipt), `${caseId}:receiptKeys`).toEqual([...RECEIPT_KEYS]);
  expect(Object.hasOwn(receipt, "metadata"), `${caseId}:metadata`).toBe(false);
  expect(Object.hasOwn(receipt, "secureBody"), `${caseId}:secureBody`).toBe(false);
  expect(Object.hasOwn(receipt, "issues"), `${caseId}:issues`).toBe(false);
  expect(Object.hasOwn(receipt, "owner"), `${caseId}:owner`).toBe(false);
  for (const [index, record] of receipt.records.entries()) {
    expect(Object.keys(record), `${caseId}:record[${index}].keys`).toEqual([...RECORD_KEYS]);
    expect(Object.hasOwn(record, "metadata"), `${caseId}:record[${index}].metadata`).toBe(false);
    expect(Object.hasOwn(record, "secureBody"), `${caseId}:record[${index}].secureBody`).toBe(false);
    expect(Object.hasOwn(record, "issues"), `${caseId}:record[${index}].issues`).toBe(false);
    expect(Object.hasOwn(record, "owner"), `${caseId}:record[${index}].owner`).toBe(false);
  }
}

async function assertExpected(
  current: FixtureCase,
  result: Awaited<ReturnType<Env["portability"]["purgeHeaders"]>>,
  env: Env,
): Promise<void> {
  const expected = current.expected;
  expect(result.status, current.id).toBe(expected.status);
  if (expected.status === "error") {
    expect(result.status, current.id).toBe("error");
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
    if (current.id === "NEG-03-revision" || current.id === "NEG-04-cross-collection") {
      const stored = await loadRecord(env, REC_01);
      expect(stored, `${current.id}:rowKept`).not.toBeNull();
    }
    return;
  }
  expect(result.status, current.id).toBe("ok");
  if (result.status !== "ok") return;
  const receipt = result.value;
  expect(receipt.schemaVersion, current.id).toBe(1);
  expect(Object.isFrozen(receipt), `${current.id}:frozen`).toBe(true);
  assertClosedReceipt(current.id, receipt);
  expect(receipt.keyDestroyed, `${current.id}:keyDestroyed`).toBe(true);
  expect(receipt.cleanup, `${current.id}:cleanup`).toBe("complete");
  if (expected.purgedCount !== undefined) {
    expect(receipt.purgedCount, `${current.id}:purgedCount`).toBe(expected.purgedCount);
    expect(receipt.records.length, `${current.id}:records.length`).toBe(expected.purgedCount);
  }
  const stored = await loadRecord(env, REC_01);
  expect(stored, `${current.id}:store.get`).toBeNull();
  if (current.id === "CAS-02-purge-tombstone") {
    const inventory = await env.portability.exportInventory({
      collectionRef: REF1,
      limit: 50,
    });
    expect(inventory.status, `${current.id}:export`).toBe("ok");
    if (inventory.status === "ok") {
      expect(inventory.value.exportedCount, `${current.id}:exportedCount`).toBe(0);
      expect(
        inventory.value.entries.some((entry) => entry.recordRef.id === REC_01),
        `${current.id}:exportHasRec`,
      ).toBe(false);
    }
  }
}

describe("FX-ITEM-27-018 purge headers", () => {
  test("fixture header and closed 7-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-018");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(JSON.stringify(fixture)).not.toContain("UNCOMPUTED");
    expect(JSON.stringify(fixture.cases.map((row) => row.expected))).not.toMatch(/sha256:[0-9a-f]{64}/);
  });

  for (const current of fixture.cases) {
    test(current.id, async () => {
      const env = await setupGiven(current.given);
      const result = await env.portability.purgeHeaders(
        current.input as AppDataPurgeHeadersInputV1,
      );
      await assertExpected(current, result, env);
    });
  }
});
