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
  type AppDataAtomicBatchCapabilityV1,
  type AppDataAtomicBatchReceiptV1,
  type AppDataAtomicHeaderCommitPortV1,
  type AppDataBatchCommitInputV1,
} from "../../src/app-data/adapters/app-data-batch-service.js";
import {
  APP_DATA_RECORD_KIND,
  createAppDataRecordEnvelopeCodecV1,
} from "../../src/app-data/core/ports/record-store-codec.js";

type ObserveRow =
  | Readonly<{ id: string; presence: "absent" }>
  | Readonly<{
      id: string;
      presence: "present";
      state: "live" | "tombstone";
      revision: number;
    }>;

type FixtureExpected = Readonly<{
  status: "ok" | "error";
  code?: string;
  issue?: Readonly<{ path: string }>;
  mutationCount?: number;
  records?: readonly Readonly<{ state: "live" | "tombstone"; revision: number }>[];
  commitAtomicCount: number;
  storeCommitCount: number;
  observe?: readonly ObserveRow[];
}>;

type FixtureCase = Readonly<{
  id: string;
  given: "ready-def01" | "ready-def01-two-live";
  capability: AppDataAtomicBatchCapabilityV1;
  crash: "none" | "before" | "after";
  input: unknown;
  expected: FixtureExpected;
}>;

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-002";
  readonly cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "CAS-01-create-two",
  "CAS-02-update-delete",
  "NEG-01-no-capability",
  "NEG-02-over-limit",
  "NEG-03-duplicate-id",
  "NEG-04-extra-key",
  "NEG-05-one-invalid-metadata",
  "NEG-06-cas-conflict",
  "REC-01-before-commit",
  "REC-02-after-commit-unknown",
] as const;

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/atomic-batch-crash.json", "utf8"),
) as FixtureFile;

const OWNER = Object.freeze({ appId: "app.item27.fx", ownerSubjectId: "owner.item27.fx.001" });
const RUNTIME_ID = "runtime.item27.fx.001";
const CLOCK0 = 1_700_000_000_000;
const CLOCK2 = 1_700_000_002_000;
const CLOCK3 = 1_700_000_003_000;
const CLOCK_SEED = "sha256:d9e72dbe18191cb71cec7bbb6c5468091d1eb190245820554bd2a6f41879a40a" as const;
const STORE_EPOCH = "sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193" as const;
const REF1 = Object.freeze({ kind: "app-data-collection" as const, id: "notes.v1", revision: 1 });
const REC_ID_1 = "rec.note.01";
const REC_ID_2 = "rec.note.02";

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
      commits.count += 1;
      return inner.commit(input);
    },
  });
  return { store, commits };
}

function wrapAtomic(
  inner: AppDataAtomicHeaderCommitPortV1,
): { port: AppDataAtomicHeaderCommitPortV1; calls: { count: number } } {
  const calls = { count: 0 };
  const port: AppDataAtomicHeaderCommitPortV1 = Object.freeze({
    capability: inner.capability,
    commitAtomic(input) {
      calls.count += 1;
      return inner.commitAtomic(input);
    },
  });
  return { port, calls };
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

function twoCreates(idempotencyKey: string): AppDataBatchCommitInputV1 {
  return {
    collectionRef: REF1,
    idempotencyKey,
    mutations: [
      { kind: "create", recordId: REC_ID_1, metadata: { enabled: true, name: "note-01" } },
      { kind: "create", recordId: REC_ID_2, metadata: { enabled: true, name: "note-02" } },
    ],
  };
}

function createEnv(input: Readonly<{
  owner?: OwnerScope;
  capability: AppDataAtomicBatchCapabilityV1;
  crash: "none" | "before" | "after";
}>) {
  const clock = createClock();
  const attachments = createAttachments();
  const kernel = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const wrapped = wrapStore(kernel);
  const memory = createMemoryAppDataAtomicHeaderCommit({
    store: kernel,
    capability: input.capability,
    crash: input.crash,
  });
  const atomic = wrapAtomic(memory);
  const owner = input.owner ?? OWNER;
  const collections = createAppDataCollectionRegistryService({
    owner,
    runtimeInstanceId: RUNTIME_ID,
    store: kernel,
    clock,
    attachments,
  });
  const records = createAppDataRecordService({
    owner,
    runtimeInstanceId: RUNTIME_ID,
    store: kernel,
    clock,
    collections,
  });
  const batch = createAppDataBatchService({
    owner,
    runtimeInstanceId: RUNTIME_ID,
    store: wrapped.store,
    clock,
    collections,
    atomicBatch: atomic.port,
  });
  return {
    owner,
    kernel,
    clock,
    collections,
    records,
    batch,
    serviceCommits: wrapped.commits,
    atomicCalls: atomic.calls,
  };
}

async function registerReady(env: ReturnType<typeof createEnv>): Promise<void> {
  const result = await env.collections.register(
    def01Register({ idempotencyKey: "idem.reg.01", attach: true }) as unknown as AppDataCollectionRegisterInputV1,
  );
  expect(result.status).toBe("ok");
}

async function seedTwoLive(env: ReturnType<typeof createEnv>): Promise<void> {
  env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
  const first = await env.records.create({
    collectionRef: REF1,
    recordId: REC_ID_1,
    metadata: { enabled: true, name: "note-01" },
    idempotencyKey: "idem.seed.01",
  });
  const second = await env.records.create({
    collectionRef: REF1,
    recordId: REC_ID_2,
    metadata: { enabled: true, name: "note-02" },
    idempotencyKey: "idem.seed.02",
  });
  expect(first.status).toBe("ok");
  expect(second.status).toBe("ok");
}

async function setupGiven(current: FixtureCase): Promise<ReturnType<typeof createEnv>> {
  const env = createEnv({
    capability: current.capability,
    crash: current.crash,
  });
  await registerReady(env);
  if (current.given === "ready-def01-two-live") {
    await seedTwoLive(env);
  }
  env.serviceCommits.count = 0;
  env.atomicCalls.count = 0;
  return env;
}

function prepareClock(env: ReturnType<typeof createEnv>, given: FixtureCase["given"]): void {
  if (given === "ready-def01-two-live") {
    env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
    return;
  }
  env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
}

async function observeStore(
  env: ReturnType<typeof createEnv>,
  rows: readonly ObserveRow[],
  caseId: string,
): Promise<void> {
  const codec = createAppDataRecordEnvelopeCodecV1();
  for (const row of rows) {
    const stored = await env.kernel.get({
      owner: env.owner,
      kind: APP_DATA_RECORD_KIND,
      id: row.id,
      codec,
    });
    if (row.presence === "absent") {
      expect(stored, `${caseId}:${row.id}:absent`).toBeNull();
      continue;
    }
    expect(stored, `${caseId}:${row.id}:present`).not.toBeNull();
    if (stored === null) continue;
    expect(stored.value.state, `${caseId}:${row.id}:state`).toBe(row.state);
    expect(stored.ref.revision, `${caseId}:${row.id}:revision`).toBe(row.revision);
  }
}

function asReceipt(value: unknown): AppDataAtomicBatchReceiptV1 | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  if (!("schemaVersion" in value) || !("records" in value)) return undefined;
  return value as AppDataAtomicBatchReceiptV1;
}

async function assertExpected(
  current: FixtureCase,
  result: unknown,
  env: ReturnType<typeof createEnv>,
): Promise<void> {
  const expected = current.expected;
  const row = result as {
    status: "ok" | "error";
    value?: unknown;
    error?: { code: string; message: string; stack?: string; issue?: { path: string } };
  };
  expect(row.status, current.id).toBe(expected.status);
  expect(env.atomicCalls.count, `${current.id}:commitAtomic`).toBe(expected.commitAtomicCount);
  expect(env.serviceCommits.count, `${current.id}:store.commit`).toBe(expected.storeCommitCount);
  if (expected.status === "error") {
    expect(row.error?.code, current.id).toBe(expected.code);
    expect(row.error?.message, current.id).toBe(row.error?.code);
    expect(row.error?.stack, current.id).toBeUndefined();
    if (expected.issue?.path !== undefined) {
      expect(row.error?.issue?.path, current.id).toBe(expected.issue.path);
    }
    if (expected.observe !== undefined) {
      await observeStore(env, expected.observe, current.id);
    }
    return;
  }
  const receipt = asReceipt(row.value);
  expect(receipt?.schemaVersion, current.id).toBe(1);
  if (expected.mutationCount !== undefined) {
    expect(receipt?.mutationCount, `${current.id}:mutationCount`).toBe(expected.mutationCount);
  }
  if (expected.records !== undefined) {
    expect(receipt?.records.length, `${current.id}:records`).toBe(expected.records.length);
    expected.records.forEach((record, index) => {
      expect(receipt?.records[index]?.state, `${current.id}:record[${index}].state`).toBe(record.state);
      expect(receipt?.records[index]?.revision, `${current.id}:record[${index}].revision`).toBe(record.revision);
      expect(receipt?.records[index]?.recordRef.revision, `${current.id}:record[${index}].ref`).toBe(record.revision);
    });
  }
  if (expected.observe !== undefined) {
    await observeStore(env, expected.observe, current.id);
  }
}

describe("FX-ITEM-27-002 atomic batch", () => {
  test("fixture header and closed 10-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-002");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(JSON.stringify(fixture)).not.toContain("UNCOMPUTED");
    expect(JSON.stringify(fixture)).not.toMatch(/sha256:[0-9a-f]{64}/);
  });

  for (const current of fixture.cases) {
    test(current.id, async () => {
      const env = await setupGiven(current);
      prepareClock(env, current.given);
      const result = await env.batch.commit(current.input as AppDataBatchCommitInputV1);
      await assertExpected(current, result, env);
    });
  }
});

describe("WO-ITEM-27-005 concurrency and header path", () => {
  test("two concurrent commit of the same two creates leave exactly one live rev1 set", async () => {
    const env = createEnv({ capability: "available", crash: "none" });
    await registerReady(env);
    env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
    const [first, second] = await Promise.all([
      env.batch.commit(twoCreates("idem.con.a")),
      env.batch.commit(twoCreates("idem.con.b")),
    ]);
    const rows = [first, second];
    const oks = rows.filter((row) => row.status === "ok");
    const errors = rows.filter((row) => row.status === "error");
    expect(oks).toHaveLength(1);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.status === "error" ? errors[0].error.code : undefined).toBe("APP_DATA_REVISION_CONFLICT");
    if (oks[0]?.status === "ok") {
      expect(oks[0].value.records).toHaveLength(2);
      expect(oks[0].value.records.every((record) => (
        record.state === "live" && record.revision === 1
      ))).toBe(true);
    }
    await observeStore(env, [
      { id: REC_ID_1, presence: "present", state: "live", revision: 1 },
      { id: REC_ID_2, presence: "present", state: "live", revision: 1 },
    ], "CON-two-create");
    expect(env.serviceCommits.count).toBe(0);
  });

  test("batch service never calls store.commit for header writes", () => {
    const service = readFileSync("packages/sdk/src/app-data/adapters/app-data-batch-service.ts", "utf8");
    const errors = readFileSync("packages/sdk/src/app-data/core/application/errors.ts", "utf8");
    const serviceStart = service.indexOf("export function createAppDataBatchService");
    const memoryStart = service.indexOf("export function createMemoryAppDataAtomicHeaderCommit");
    expect(serviceStart).toBeGreaterThan(-1);
    expect(memoryStart).toBeGreaterThan(serviceStart);
    const serviceBody = service.slice(serviceStart, memoryStart);
    const memoryBody = service.slice(memoryStart);
    expect(serviceBody).not.toContain("store.commit");
    expect(serviceBody).toContain("commitAtomic");
    expect(memoryBody).toContain("store.commit");
    expect(service).not.toMatch(/AppDataCommitPort/);
    expect(service).not.toMatch(/app-data@1/);
    expect(service).not.toMatch(/createAppDataRecordService/);
    expect(service).not.toMatch(/value:\s*null/);
    expect(service).not.toMatch(/\bany\b/);
    expect(service).not.toMatch(/\bclass\b/);
    expect(service).not.toMatch(/export default/);
    expect(errors).toContain("APP_DATA_BATCH_UNSUPPORTED");
  });
});
