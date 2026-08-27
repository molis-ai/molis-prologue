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
import type { ExactRef } from "../../src/kernel/identity.js";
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
import {
  createAppDataBatchService,
  createMemoryAppDataAtomicHeaderCommit,
  type AppDataAtomicBatchReceiptV1,
  type AppDataAtomicHeaderCommitPortV1,
  type AppDataBatchCommitInputV1,
} from "../../src/app-data/adapters/app-data-batch-service.js";
import {
  APP_DATA_RECORD_KIND,
  createAppDataRecordEnvelopeCodecV1,
} from "../../src/app-data/core/ports/record-store-codec.js";
import {
  validateCanonicalAppDataCollectionDefinitionV1,
  type CanonicalAppDataCollectionDefinitionV1,
} from "../../src/app-data/core/domain/collection.js";
import { reduceAppDataRecordV1, type AppDataRecordEnvelopeV1 } from "../../src/app-data/core/domain/record.js";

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
  getState?: "live" | "tombstone";
  commitAtomicCount: number;
  storeCommitCount: number;
  observe?: readonly ObserveRow[];
}>;

type FixtureCase = Readonly<{
  id: string;
  op: "commit" | "commitUnfenced" | "get";
  given:
    | "ready-def01"
    | "ready-def01-open-fenced"
    | "ready-v3-older-v1-fenced"
    | "ready-def01-newer-v4-fenced";
  input: unknown;
  expected: FixtureExpected;
}>;

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-015";
  readonly cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "CAS-01-batch-open",
  "NEG-01-batch-older",
  "NEG-02-batch-newer",
  "CAS-02-no-fence",
  "NEG-03-extra-before-fence",
  "CAS-03-get-after-older",
] as const;

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/batch-fence-v1.json", "utf8"),
) as FixtureFile;

const OWNER = Object.freeze({ appId: "app.item27.fx", ownerSubjectId: "owner.item27.fx.001" });
const RUNTIME_ID = "runtime.item27.fx.001";
const CLOCK0 = 1_700_000_000_000;
const CLOCK2 = 1_700_000_002_000;
const CLOCK3 = 1_700_000_003_000;
const CLOCK_SEED = "sha256:d9e72dbe18191cb71cec7bbb6c5468091d1eb190245820554bd2a6f41879a40a" as const;
const STORE_EPOCH = "sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193" as const;
const REF1 = Object.freeze({ kind: "app-data-collection" as const, id: "notes.v1", revision: 1 });
const REF_V3 = Object.freeze({ kind: "app-data-collection" as const, id: "notes.v3.v1", revision: 1 });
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
const MIG_2_3 = Object.freeze({
  key: "appdata.migrator.2to3",
  version: "1.0.0",
  fingerprint: "sha256:fb85d982e77330fef4f58f7c357b342768152fbaac5a780397ef5b20238bc0f5",
});
const MIG_3_4 = Object.freeze({
  key: "appdata.migrator.3to4",
  version: "1.0.0",
  fingerprint: "sha256:fb85d982e77330fef4f58f7c357b342768152fbaac5a780397ef5b20238bc0f5",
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

function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function defRegister(overrides: Readonly<{
  collectionId?: string;
  recordSchemaVersion?: number;
  migrationBaseSchemaVersion?: number;
  migrationChain?: readonly unknown[];
  idempotencyKey: string;
  attach?: boolean;
  migratorCallbacks?: readonly object[];
}>): Record<string, unknown> {
  const input: Record<string, unknown> = {
    collectionId: overrides.collectionId ?? "notes.v1",
    recordSchemaVersion: overrides.recordSchemaVersion ?? 1,
    migrationBaseSchemaVersion: overrides.migrationBaseSchemaVersion ?? 1,
    dataClass: "metadata",
    metadataSchema: cloneData(RAW_SCHEMA_OBJECT),
    secureBodySchema: { presence: "absent" },
    validator: VALIDATOR,
    migrationChain: overrides.migrationChain ?? [],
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
  if (overrides.migratorCallbacks !== undefined) {
    input.migratorCallbacks = overrides.migratorCallbacks;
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

function createEnv(input: Readonly<{ injectFence: boolean }>) {
  const clock = createClock();
  const attachments = createAttachments();
  const kernel = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const wrapped = wrapStore(kernel);
  const memory = createMemoryAppDataAtomicHeaderCommit({
    store: kernel,
    capability: "available",
    crash: "none",
  });
  const atomic = wrapAtomic(memory);
  const collections = createAppDataCollectionRegistryService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: kernel,
    clock,
    attachments,
  });
  const compatibility = createAppDataCompatibilityService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: kernel,
    clock,
    collections,
  });
  const records = createAppDataRecordService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: kernel,
    clock,
    collections,
    fence: input.injectFence ? compatibility : undefined,
  });
  const batch = createAppDataBatchService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: wrapped.store,
    clock,
    collections,
    atomicBatch: atomic.port,
    fence: input.injectFence ? compatibility : undefined,
  });
  return {
    owner: OWNER,
    kernel,
    clock,
    collections,
    records,
    compatibility,
    batch,
    serviceCommits: wrapped.commits,
    atomicCalls: atomic.calls,
  };
}

type Env = ReturnType<typeof createEnv>;

async function registerReady(
  env: Env,
  input: Record<string, unknown>,
): Promise<void> {
  const result = await env.collections.register(input as unknown as AppDataCollectionRegisterInputV1);
  expect(result.status).toBe("ok");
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
  await env.kernel.commit(Object.freeze({
    ...core,
    idempotencyKey,
    inputFingerprint: computeAtomicCommitFingerprint(core),
  }));
}

function definitionInputFrom(
  definition: CanonicalAppDataCollectionDefinitionV1,
  overrides: Readonly<{
    collectionId?: string;
    recordSchemaVersion: number;
    migrationChain: readonly unknown[];
  }>,
): unknown {
  return {
    collectionId: overrides.collectionId ?? definition.collectionId,
    recordSchemaVersion: overrides.recordSchemaVersion,
    migrationBaseSchemaVersion: 1,
    dataClass: definition.dataClass,
    metadataSchema: definition.metadataSchema,
    secureBodySchema: definition.secureBodySchema,
    validator: definition.validator,
    migrationChain: overrides.migrationChain,
    limits: definition.limits,
    retention: definition.retention,
    quarantinePolicy: definition.quarantinePolicy,
  };
}

async function plantNewerV4(env: Env): Promise<void> {
  const collection = await env.collections.get(REF1);
  expect(collection.status).toBe("ok");
  if (collection.status !== "ok") return;
  const synthesized = validateCanonicalAppDataCollectionDefinitionV1(definitionInputFrom(
    collection.value.snapshot.definition,
    {
      collectionId: "notes.v1",
      recordSchemaVersion: 4,
      migrationChain: [
        { fromSchemaVersion: 1, toSchemaVersion: 2, migrator: MIG_1_2 },
        { fromSchemaVersion: 2, toSchemaVersion: 3, migrator: MIG_2_3 },
        { fromSchemaVersion: 3, toSchemaVersion: 4, migrator: MIG_3_4 },
      ],
    },
  ));
  expect(synthesized.status).toBe("ok");
  if (synthesized.status !== "ok") return;
  env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
  const reduced = reduceAppDataRecordV1({
    current: { presence: "absent" },
    command: {
      commandSchemaVersion: 1,
      kind: "create",
      collectionRef: collection.value.snapshot.collectionRef,
      owner: env.owner,
      definitionFingerprint: synthesized.value.definitionFingerprint,
      recordSchemaVersion: 4,
      idempotencyKey: "idem.plant.newer",
      recordId: REC_ID,
      expectedRevision: 0,
      metadata: { enabled: true, name: "note-01" },
      secureBody: { presence: "absent" },
    },
    definition: synthesized.value,
    collectionState: "ready",
    clockMs: CLOCK2,
  });
  expect(reduced.status).toBe("ok");
  if (reduced.status !== "ok") return;
  await commitPlant(env, REC_ID, 0, reduced.value.next, "idem.plant.newer");
}

async function plantOlderV1(env: Env): Promise<void> {
  const collection = await env.collections.get(REF_V3);
  expect(collection.status).toBe("ok");
  if (collection.status !== "ok") return;
  const synthesized = validateCanonicalAppDataCollectionDefinitionV1(definitionInputFrom(
    collection.value.snapshot.definition,
    {
      collectionId: "notes.v3.v1",
      recordSchemaVersion: 1,
      migrationChain: [],
    },
  ));
  expect(synthesized.status).toBe("ok");
  if (synthesized.status !== "ok") return;
  env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
  const reduced = reduceAppDataRecordV1({
    current: { presence: "absent" },
    command: {
      commandSchemaVersion: 1,
      kind: "create",
      collectionRef: collection.value.snapshot.collectionRef,
      owner: env.owner,
      definitionFingerprint: synthesized.value.definitionFingerprint,
      recordSchemaVersion: 1,
      idempotencyKey: "idem.plant.older",
      recordId: REC_ID,
      expectedRevision: 0,
      metadata: { enabled: true, name: "note-01" },
      secureBody: { presence: "absent" },
    },
    definition: synthesized.value,
    collectionState: "ready",
    clockMs: CLOCK2,
  });
  expect(reduced.status).toBe("ok");
  if (reduced.status !== "ok") return;
  await commitPlant(env, REC_ID, 0, reduced.value.next, "idem.plant.older");
}

async function applyFence(
  env: Env,
  collectionRef: ExactRef<"app-data-collection">,
  idempotencyKey: string,
): Promise<void> {
  env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
  const applied = await env.compatibility.applyFence({
    collectionRef,
    limit: 50,
    idempotencyKey,
  });
  expect(applied.status).toBe("ok");
}

async function setupGiven(current: FixtureCase): Promise<Env> {
  const env = createEnv({ injectFence: current.op !== "commitUnfenced" });
  if (current.given === "ready-v3-older-v1-fenced") {
    await registerReady(env, defRegister({
      collectionId: "notes.v3.v1",
      recordSchemaVersion: 3,
      migrationBaseSchemaVersion: 1,
      migrationChain: [
        { fromSchemaVersion: 1, toSchemaVersion: 2, migrator: MIG_1_2 },
        { fromSchemaVersion: 2, toSchemaVersion: 3, migrator: MIG_2_3 },
      ],
      idempotencyKey: "idem.reg.v3.01",
      attach: true,
      migratorCallbacks: [Object.freeze({}), Object.freeze({})],
    }));
    await plantOlderV1(env);
    await applyFence(env, REF_V3, "idem.fence.older");
    env.serviceCommits.count = 0;
    env.atomicCalls.count = 0;
    return env;
  }
  await registerReady(env, defRegister({
    idempotencyKey: "idem.reg.01",
    attach: true,
  }));
  if (current.given === "ready-def01-newer-v4-fenced") {
    await plantNewerV4(env);
    await applyFence(env, REF1, "idem.fence.newer");
  } else if (current.given === "ready-def01-open-fenced") {
    await applyFence(env, REF1, "idem.fence.01");
  }
  env.serviceCommits.count = 0;
  env.atomicCalls.count = 0;
  return env;
}

function prepareClock(env: Env, given: FixtureCase["given"]): void {
  if (given === "ready-def01") {
    env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
    return;
  }
  env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
}

async function observeStore(
  env: Env,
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
  env: Env,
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
  if (expected.getState !== undefined) {
    const envelope = row.value as { state?: string } | undefined;
    expect(envelope?.state, `${current.id}:getState`).toBe(expected.getState);
  }
  const receipt = asReceipt(row.value);
  if (expected.mutationCount !== undefined) {
    expect(receipt?.schemaVersion, current.id).toBe(1);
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

describe("FX-ITEM-27-015 batch fence", () => {
  test("fixture header and closed 6-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-015");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(JSON.stringify(fixture)).not.toContain("UNCOMPUTED");
    expect(JSON.stringify(fixture)).not.toMatch(/sha256:[0-9a-f]{64}/);
  });

  for (const current of fixture.cases) {
    test(current.id, async () => {
      const env = await setupGiven(current);
      prepareClock(env, current.given);
      if (current.op === "get") {
        const result = await env.records.get(current.input as ExactRef<"app-data-record">);
        await assertExpected(current, result, env);
        return;
      }
      const result = await env.batch.commit(current.input as AppDataBatchCommitInputV1);
      await assertExpected(current, result, env);
    });
  }
});
