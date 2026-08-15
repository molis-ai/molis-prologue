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
import type { OwnerScope } from "../../src/kernel/identity.js";
import { createExecutableAttachmentRegistry } from "../../src/kernel/admin/attachment-registry.js";
import { computeAtomicCommitFingerprint, createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../src/testing/virtual-clock.js";
import type { AppDataCollectionCallbackV1 } from "../../src/app-data/admin-registration.js";
import {
  createAppDataCollectionRegistryService,
  type AppDataCollectionRegisterInputV1,
} from "../../src/app-data/application/collection-registry-service.js";
import { createAppDataRecordService } from "../../src/app-data/application/app-data-service.js";
import { createAppDataCompatibilityService } from "../../src/app-data/application/app-data-compatibility-service.js";
import {
  createAppDataPortabilityService,
  type AppDataExportInventoryReceiptV1,
} from "../../src/app-data/application/app-data-portability-service.js";
import {
  APP_DATA_RECORD_KIND,
  createAppDataRecordEnvelopeCodecV1,
} from "../../src/app-data/application/record-store-codec.js";
import { reduceAppDataRecordV1, type AppDataRecordEnvelopeV1 } from "../../src/app-data/domain/record.js";

type FixtureExpected = Readonly<{
  status: "ok" | "error";
  exportedCount?: number;
  state?: "live" | "tombstone" | "quarantined";
  revision?: number;
  recordSchemaVersion?: number;
  recordFingerprint?: string;
  storeMutationCount?: number;
  observeListItemCount?: number;
  code?: string;
  issue?: Readonly<{ path: string }>;
}>;

type FixtureCase = Readonly<{
  id: string;
  given:
    | "empty"
    | "ready-def01"
    | "ready-def01-live1"
    | "ready-def01-tomb2"
    | "ready-def01-isolated"
    | "ready-def01-cross-owner";
  input: unknown;
  expected: FixtureExpected;
}>;

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-012";
  readonly cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "CAS-01-export-live",
  "CAS-02-export-tombstone",
  "CAS-03-export-quarantined",
  "NEG-01-extra-key",
  "NEG-02-absent-collection",
  "NEG-03-cross-owner",
] as const;

const REC_01 = "sha256:006cd60a4e45daa44fa89a85a8f0d50ac53f447de221cc66e17f53aa34254e71";
const REC_03 = "sha256:97d93ac2e5982d8232dfb2fe62bee87260b6f6d0bcb6b1fd711d04e6a5bd3362";
const ENTRY_KEYS = ["recordRef", "state", "recordFingerprint", "recordSchemaVersion"] as const;

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/export-inventory-v1.json", "utf8"),
) as FixtureFile;

const OWNER = Object.freeze({ appId: "app.item27.fx", ownerSubjectId: "owner.item27.fx.001" });
const OWNER_OTHER = Object.freeze({ appId: "app.item27.fx", ownerSubjectId: "owner.item27.fx.OTHER" });
const RUNTIME_ID = "runtime.item27.fx.001";
const CLOCK0 = 1_700_000_000_000;
const CLOCK2 = 1_700_000_002_000;
const CLOCK3 = 1_700_000_003_000;
const CLOCK_SEED = "sha256:d9e72dbe18191cb71cec7bbb6c5468091d1eb190245820554bd2a6f41879a40a" as const;
const STORE_EPOCH = "sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193" as const;
const REF1 = Object.freeze({ kind: "app-data-collection" as const, id: "notes.v1", revision: 1 });
const REC_ID = "rec.note.01";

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

function def01Register(overrides: Readonly<{ idempotencyKey: string; attach?: boolean }>): Record<string, unknown> {
  const input: Record<string, unknown> = {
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
      if (input.kind !== APP_DATA_RECORD_KIND) {
        return inner.commit(input);
      }
      const before = await inner.get({
        owner: input.owner,
        kind: input.kind,
        id: input.id,
        codec: input.codec,
      });
      const receipt = await inner.commit(input);
      const after = await inner.get({
        owner: input.owner,
        kind: input.kind,
        id: input.id,
        codec: input.codec,
      });
      const beforeRevision = before?.ref.revision ?? 0;
      const afterRevision = after?.ref.revision ?? 0;
      if (afterRevision !== beforeRevision) commits.count += 1;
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

function createEnv(input: Readonly<{
  owner?: OwnerScope;
  store?: AtomicStorePort;
  commits?: { count: number };
}>) {
  const clock = createClock();
  const attachments = createAttachments();
  const rawStore = input.store ?? createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const wrapped = input.store !== undefined
    ? { store: rawStore, commits: input.commits ?? { count: 0 } }
    : wrapStore(rawStore);
  const registryDeps = {
    owner: input.owner ?? OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: wrapped.store,
    clock,
    attachments,
  };
  const collections = createAppDataCollectionRegistryService(registryDeps);
  const records = createAppDataRecordService({
    owner: registryDeps.owner,
    runtimeInstanceId: RUNTIME_ID,
    store: wrapped.store,
    clock,
    collections,
  });
  const compatibility = createAppDataCompatibilityService({
    owner: registryDeps.owner,
    runtimeInstanceId: RUNTIME_ID,
    store: wrapped.store,
    clock,
    collections,
  });
  const portability = createAppDataPortabilityService({
    owner: registryDeps.owner,
    runtimeInstanceId: RUNTIME_ID,
    store: wrapped.store,
    collections,
  });
  return {
    owner: registryDeps.owner,
    store: wrapped.store,
    clock,
    attachments,
    commits: wrapped.commits,
    collections,
    records,
    compatibility,
    portability,
  };
}

type Env = ReturnType<typeof createEnv>;

async function registerReady(env: Env): Promise<void> {
  const result = await env.collections.register(
    def01Register({ idempotencyKey: "idem.reg.01", attach: true }) as unknown as AppDataCollectionRegisterInputV1,
  );
  expect(result.status).toBe("ok");
}

async function createLive1(env: Env): Promise<void> {
  env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
  const created = await env.records.create({
    collectionRef: REF1,
    recordId: REC_ID,
    metadata: { enabled: true, name: "note-01" },
    idempotencyKey: "idem.create.01",
  });
  expect(created.status).toBe("ok");
}

async function deleteToTomb2(env: Env): Promise<void> {
  env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
  const deleted = await env.records.delete({
    recordRef: { kind: "app-data-record", id: REC_ID, revision: 1 },
    expectedRevision: 1,
    idempotencyKey: "idem.delete.01",
  });
  expect(deleted.status).toBe("ok");
}

async function commitPlant(
  env: Env,
  recordId: string,
  expectedRevision: number,
  envelope: AppDataRecordEnvelopeV1,
  idempotencyKey: string,
): Promise<void> {
  const codec = createAppDataRecordEnvelopeCodecV1();
  const core = Object.freeze({
    owner: env.owner,
    kind: APP_DATA_RECORD_KIND,
    id: recordId,
    expectedRevision,
    value: envelope,
    codec,
  });
  await env.store.commit(Object.freeze({
    ...core,
    idempotencyKey,
    inputFingerprint: computeAtomicCommitFingerprint(core),
  }));
}

async function plantCorruptThenIsolate(env: Env): Promise<void> {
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
  await commitPlant(
    env,
    REC_ID,
    live.value.ref.revision,
    reduced.value.next,
    `idem.plant.corrupt.${REC_ID}`,
  );
  const isolated = await env.compatibility.isolate({
    recordRef: { kind: "app-data-record", id: REC_ID, revision: 2 },
    expectedRevision: 2,
    idempotencyKey: "idem.isolate.01",
  });
  expect(isolated.status).toBe("ok");
}

async function setupGiven(given: FixtureCase["given"]): Promise<Env> {
  const base = createEnv({});
  if (given === "empty") return base;
  await registerReady(base);
  if (given === "ready-def01") {
    base.commits.count = 0;
    return base;
  }
  if (given === "ready-def01-cross-owner") {
    base.commits.count = 0;
    return createEnv({ store: base.store, commits: base.commits, owner: OWNER_OTHER });
  }
  await createLive1(base);
  if (given === "ready-def01-live1") {
    base.commits.count = 0;
    return base;
  }
  if (given === "ready-def01-tomb2") {
    await deleteToTomb2(base);
    base.commits.count = 0;
    return base;
  }
  await plantCorruptThenIsolate(base);
  base.commits.count = 0;
  return base;
}

function assertEntryKeys(caseId: string, entry: object): void {
  expect(Object.keys(entry), `${caseId}:entryKeys`).toEqual([...ENTRY_KEYS]);
  expect(Object.hasOwn(entry, "metadata"), `${caseId}:metadata`).toBe(false);
  expect(Object.hasOwn(entry, "secureBody"), `${caseId}:secureBody`).toBe(false);
  expect(Object.hasOwn(entry, "issues"), `${caseId}:issues`).toBe(false);
  expect(Object.hasOwn(entry, "owner"), `${caseId}:owner`).toBe(false);
}

async function assertExpected(
  current: FixtureCase,
  result: Awaited<ReturnType<Env["portability"]["exportInventory"]>>,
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
    return;
  }
  expect(result.status, current.id).toBe("ok");
  if (result.status !== "ok") return;
  const receipt = result.value as AppDataExportInventoryReceiptV1;
  expect(receipt.schemaVersion, current.id).toBe(1);
  expect(Object.isFrozen(receipt), `${current.id}:frozen`).toBe(true);
  if (expected.exportedCount !== undefined) {
    expect(receipt.exportedCount, `${current.id}:exportedCount`).toBe(expected.exportedCount);
    expect(receipt.entries.length, `${current.id}:entries.length`).toBe(expected.exportedCount);
  }
  const entry = receipt.entries[0];
  if (entry !== undefined) {
    assertEntryKeys(current.id, entry);
    if (expected.state !== undefined) {
      expect(entry.state, `${current.id}:state`).toBe(expected.state);
    }
    if (expected.revision !== undefined) {
      expect(entry.recordRef.revision, `${current.id}:revision`).toBe(expected.revision);
    }
    if (expected.recordSchemaVersion !== undefined) {
      expect(entry.recordSchemaVersion, `${current.id}:recordSchemaVersion`).toBe(expected.recordSchemaVersion);
    }
    if (expected.recordFingerprint !== undefined) {
      expect(entry.recordFingerprint, `${current.id}:recordFingerprint`).toBe(expected.recordFingerprint);
    }
  }
  if (expected.storeMutationCount !== undefined) {
    expect(env.commits.count, `${current.id}:storeMutationCount`).toBe(expected.storeMutationCount);
  }
  if (expected.observeListItemCount !== undefined) {
    const listed = await env.records.list({
      filter: {
        schemaVersion: 1,
        collectionRef: REF1,
      },
      limit: 50,
    });
    expect(listed.status, `${current.id}:list`).toBe("ok");
    if (listed.status === "ok") {
      expect(listed.value.items.length, `${current.id}:list.count`).toBe(expected.observeListItemCount);
    }
  }
}

describe("FX-ITEM-27-012 export inventory", () => {
  test("fixture header and closed 6-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-012");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    const notFound = fixture.cases
      .filter((row) => row.id === "NEG-02-absent-collection" || row.id === "NEG-03-cross-owner")
      .map((row) => row.expected);
    expect(notFound).toHaveLength(2);
    expect(JSON.stringify(notFound[0])).toBe(JSON.stringify(notFound[1]));
    const fingerprints = fixture.cases.flatMap((row) => (
      row.expected.recordFingerprint === undefined ? [] : [row.expected.recordFingerprint]
    ));
    expect(fingerprints.every((value) => value === REC_01 || value === REC_03)).toBe(true);
    expect(JSON.stringify(fixture)).not.toContain("UNCOMPUTED");
  });

  for (const current of fixture.cases) {
    test(current.id, async () => {
      const env = await setupGiven(current.given);
      const result = await env.portability.exportInventory(
        current.input as Parameters<Env["portability"]["exportInventory"]>[0],
      );
      await assertExpected(current, result, env);
    });
  }
});

describe("WO-ITEM-27-007 source and safety", () => {
  test("service stays closed and does not call store.commit", () => {
    const service = readFileSync(
      "packages/sdk/src/app-data/application/app-data-portability-service.ts",
      "utf8",
    );
    expect(service).toContain("createAppDataPortabilityService");
    expect(service).toContain("exportInventory");
    expect(service).toContain("computeAppDataRecordQueryFingerprintV1");
    expect(service).not.toMatch(/store\.commit/);
    expect(service).not.toMatch(/ResultResource/);
    expect(service).not.toMatch(/\bpurge\b/);
    expect(service).not.toMatch(/Operation/);
    expect(service).not.toMatch(/\bany\b/);
    expect(service).not.toMatch(/\bclass\b/);
    expect(service).not.toMatch(/export default/);
    expect(service).not.toMatch(/Date\.now/);
    expect(service).not.toMatch(/app-data@1/);
    expect(service).not.toMatch(/inspectAppDataRecordVisibilityV1/);
    const surface = createAppDataPortabilityService({
      owner: OWNER,
      runtimeInstanceId: RUNTIME_ID,
      store: createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }),
      collections: createAppDataCollectionRegistryService({
        owner: OWNER,
        runtimeInstanceId: RUNTIME_ID,
        store: createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }),
        clock: createClock(),
        attachments: createAttachments(),
      }),
    });
    expect(Object.keys(surface)).toEqual(["exportInventory", "importMetadata"]);
  });
});
