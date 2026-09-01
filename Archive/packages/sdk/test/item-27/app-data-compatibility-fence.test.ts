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
import {
  createAppDataRecordService,
  type AppDataRecordCreateInputV1,
  type AppDataRecordServiceV1,
} from "../../src/app-data/adapters/app-data-service.js";
import {
  APP_DATA_COMPATIBILITY_FENCE_KIND,
  createAppDataCompatibilityService,
  type AppDataApplyFenceInputV1,
  type AppDataCompatibilityFenceReceiptV1,
  type AppDataCompatibilityServiceV1,
} from "../../src/app-data/adapters/app-data-compatibility-service.js";
import {
  APP_DATA_RECORD_KIND,
  createAppDataRecordEnvelopeCodecV1,
} from "../../src/app-data/core/ports/record-store-codec.js";
import {
  validateCanonicalAppDataCollectionDefinitionV1,
  type CanonicalAppDataCollectionDefinitionV1,
} from "../../src/app-data/core/domain/collection.js";
import { reduceAppDataRecordV1, type AppDataRecordEnvelopeV1 } from "../../src/app-data/core/domain/record.js";

type FenceExpected = Readonly<{
  status: "ok" | "error";
  state?: "open" | "migration_required" | "incompatible";
  healthyCount?: number;
  isolatedCount?: number;
  corruptCount?: number;
  olderCount?: number;
  newerCount?: number;
  code?: string;
  issue?: Readonly<{ path: string }>;
}>;

type MutationExpected = Readonly<{
  status: "ok" | "error";
  state?: "live" | "tombstone" | "quarantined";
  code?: string;
}>;

type FixtureExpected = Readonly<{
  applyFence?: FenceExpected;
  create?: MutationExpected;
  get?: MutationExpected;
  storeFenceMutationCount?: number;
  storeRecordMutationCount?: number;
  observeListItemCount?: number;
  observeListCollectionRef?: ExactRef<"app-data-collection">;
}>;

type FixtureCase = Readonly<{
  id: string;
  op: "applyFence" | "create" | "createUnfenced" | "get";
  given:
    | "ready-def01"
    | "ready-def01-live1"
    | "ready-def01-live1-fenced"
    | "ready-v3-older-v1"
    | "ready-v3-older-v1-fenced"
    | "ready-def01-newer-v4"
    | "ready-def01-newer-v4-fenced";
  input: unknown;
  expected: FixtureExpected;
}>;

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-013";
  readonly cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "CAS-01-apply-open",
  "CAS-02-003-write-open",
  "NEG-01-apply-older",
  "NEG-02-003-write-older",
  "NEG-03-apply-newer",
  "NEG-04-003-write-newer",
  "CAS-03-get-still-works",
  "CAS-04-no-fence-passthrough",
  "NEG-05-extra-key",
  "REC-01-apply-replay",
] as const;

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/compatibility-fence-v1.json", "utf8"),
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
  quarantinePolicy?: "allow_healthy_records" | "fail_collection";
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
    quarantinePolicy: overrides.quarantinePolicy ?? "allow_healthy_records",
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

function wrapStore(inner: AtomicStorePort): {
  store: AtomicStorePort;
  recordCommits: { count: number };
  fenceCommits: { count: number };
} {
  const recordCommits = { count: 0 };
  const fenceCommits = { count: 0 };
  const store: AtomicStorePort = Object.freeze({
    get<T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null> {
      return inner.get(input);
    },
    list<T extends CanonicalStoreData>(input: StoreList<T>): Promise<StablePage<StoredEnvelope<T>>> {
      return inner.list(input);
    },
    async commit<T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> {
      const counted = input.kind === APP_DATA_RECORD_KIND || input.kind === APP_DATA_COMPATIBILITY_FENCE_KIND;
      if (!counted) {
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
      if (afterRevision !== beforeRevision) {
        if (input.kind === APP_DATA_RECORD_KIND) recordCommits.count += 1;
        else fenceCommits.count += 1;
      }
      return receipt;
    },
  });
  return { store, recordCommits, fenceCommits };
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
  const rawStore = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const wrapped = wrapStore(rawStore);
  const registryDeps = {
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: wrapped.store,
    clock,
    attachments,
  };
  const collections = createAppDataCollectionRegistryService(registryDeps);
  const compatibility = createAppDataCompatibilityService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: wrapped.store,
    clock,
    collections,
  });
  const records = createAppDataRecordService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: wrapped.store,
    clock,
    collections,
  });
  const recordsFenced = createAppDataRecordService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: wrapped.store,
    clock,
    collections,
    fence: compatibility,
  });
  return {
    owner: OWNER,
    store: wrapped.store,
    clock,
    attachments,
    recordCommits: wrapped.recordCommits,
    fenceCommits: wrapped.fenceCommits,
    collections,
    records,
    recordsFenced,
    compatibility,
  };
}

type Env = ReturnType<typeof createEnv>;

async function registerReady(
  env: Env,
  input: Record<string, unknown>,
): Promise<ExactRef<"app-data-collection">> {
  const result = await env.collections.register(input as unknown as AppDataCollectionRegisterInputV1);
  expect(result.status).toBe("ok");
  if (result.status !== "ok") {
    throw new Error("APP_DATA_COLLECTION_INVALID");
  }
  return result.value.snapshot.collectionRef;
}

async function createLive(
  env: Env,
  collectionRef: ExactRef<"app-data-collection">,
  recordId: string,
  name: string,
  idempotencyKey: string,
): Promise<void> {
  env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
  const created = await env.records.create({
    collectionRef,
    recordId,
    metadata: { enabled: true, name },
    idempotencyKey,
  });
  expect(created.status).toBe("ok");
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

async function applyOpenFence(env: Env): Promise<void> {
  env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
  const applied = await env.compatibility.applyFence({
    collectionRef: REF1,
    limit: 50,
    idempotencyKey: "idem.fence.01",
  });
  expect(applied.status).toBe("ok");
}

async function applyOlderFence(env: Env): Promise<void> {
  env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
  const applied = await env.compatibility.applyFence({
    collectionRef: REF_V3,
    limit: 50,
    idempotencyKey: "idem.fence.older",
  });
  expect(applied.status).toBe("ok");
}

async function applyNewerFence(env: Env): Promise<void> {
  env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
  const applied = await env.compatibility.applyFence({
    collectionRef: REF1,
    limit: 50,
    idempotencyKey: "idem.fence.newer",
  });
  expect(applied.status).toBe("ok");
}

async function setupGiven(given: FixtureCase["given"]): Promise<Env> {
  const env = createEnv();
  if (given === "ready-v3-older-v1" || given === "ready-v3-older-v1-fenced") {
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
    if (given === "ready-v3-older-v1-fenced") {
      await applyOlderFence(env);
    }
    env.recordCommits.count = 0;
    env.fenceCommits.count = 0;
    return env;
  }
  await registerReady(env, defRegister({
    idempotencyKey: "idem.reg.01",
    attach: true,
  }));
  if (given === "ready-def01") {
    env.recordCommits.count = 0;
    env.fenceCommits.count = 0;
    return env;
  }
  if (given === "ready-def01-newer-v4" || given === "ready-def01-newer-v4-fenced") {
    await plantNewerV4(env);
    if (given === "ready-def01-newer-v4-fenced") {
      await applyNewerFence(env);
    }
    env.recordCommits.count = 0;
    env.fenceCommits.count = 0;
    return env;
  }
  await createLive(env, REF1, REC_ID, "note-01", "idem.create.01");
  if (given === "ready-def01-live1-fenced") {
    await applyOpenFence(env);
  }
  env.recordCommits.count = 0;
  env.fenceCommits.count = 0;
  return env;
}

async function runCase(
  env: Env,
  current: FixtureCase,
): Promise<Readonly<{
  applyFence?: Awaited<ReturnType<AppDataCompatibilityServiceV1["applyFence"]>>;
  create?: Awaited<ReturnType<AppDataRecordServiceV1["create"]>>;
  get?: Awaited<ReturnType<AppDataRecordServiceV1["get"]>>;
}>> {
  if (current.op === "createUnfenced") {
    env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
    return { create: await env.records.create(current.input as AppDataRecordCreateInputV1) };
  }
  env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
  if (current.op === "applyFence") {
    return {
      applyFence: await env.compatibility.applyFence(current.input as AppDataApplyFenceInputV1),
    };
  }
  if (current.op === "create") {
    return { create: await env.recordsFenced.create(current.input as AppDataRecordCreateInputV1) };
  }
  return { get: await env.recordsFenced.get(current.input as ExactRef<"app-data-record">) };
}

function assertError(
  caseId: string,
  result: { status: string; error?: { code: string; message: string; stack?: string; issue?: { path: string } } },
  expected: Readonly<{ code?: string; issue?: Readonly<{ path: string }> }>,
): void {
  expect(result.status, caseId).toBe("error");
  expect(result.error?.code, caseId).toBe(expected.code);
  expect(result.error?.message, caseId).toBe(result.error?.code);
  expect(result.error?.stack, caseId).toBeUndefined();
  if (expected.issue?.path !== undefined) {
    expect(result.error?.issue?.path, caseId).toBe(expected.issue.path);
  }
}

function assertFence(
  caseId: string,
  result: Awaited<ReturnType<AppDataCompatibilityServiceV1["applyFence"]>> | undefined,
  expected: FenceExpected,
): void {
  expect(result, caseId).toBeDefined();
  if (result === undefined) return;
  if (expected.status === "error") {
    assertError(caseId, result, expected);
    return;
  }
  expect(result.status, caseId).toBe("ok");
  if (result.status !== "ok") return;
  const receipt = result.value as AppDataCompatibilityFenceReceiptV1;
  expect(receipt.schemaVersion, caseId).toBe(1);
  if (expected.state !== undefined) {
    expect(receipt.state, `${caseId}:state`).toBe(expected.state);
  }
  if (expected.healthyCount !== undefined) {
    expect(receipt.healthyCount, `${caseId}:healthyCount`).toBe(expected.healthyCount);
  }
  if (expected.isolatedCount !== undefined) {
    expect(receipt.isolatedCount, `${caseId}:isolatedCount`).toBe(expected.isolatedCount);
  }
  if (expected.corruptCount !== undefined) {
    expect(receipt.corruptCount, `${caseId}:corruptCount`).toBe(expected.corruptCount);
  }
  if (expected.olderCount !== undefined) {
    expect(receipt.olderCount, `${caseId}:olderCount`).toBe(expected.olderCount);
  }
  if (expected.newerCount !== undefined) {
    expect(receipt.newerCount, `${caseId}:newerCount`).toBe(expected.newerCount);
  }
}

function assertMutation(
  caseId: string,
  result: Awaited<ReturnType<AppDataRecordServiceV1["create"]>> | Awaited<ReturnType<AppDataRecordServiceV1["get"]>> | undefined,
  expected: MutationExpected,
): void {
  expect(result, caseId).toBeDefined();
  if (result === undefined) return;
  if (expected.status === "error") {
    assertError(caseId, result, expected);
    return;
  }
  expect(result.status, caseId).toBe("ok");
  if (result.status !== "ok") return;
  const state = "envelope" in result.value
    ? result.value.envelope.state
    : result.value.state;
  if (expected.state !== undefined) {
    expect(state, `${caseId}:state`).toBe(expected.state);
  }
}

async function assertExpected(
  current: FixtureCase,
  result: Awaited<ReturnType<typeof runCase>>,
  env: Env,
): Promise<void> {
  const expected = current.expected;
  if (expected.applyFence !== undefined) {
    assertFence(current.id, result.applyFence, expected.applyFence);
  }
  if (expected.create !== undefined) {
    assertMutation(current.id, result.create, expected.create);
  }
  if (expected.get !== undefined) {
    assertMutation(current.id, result.get, expected.get);
  }
  if (expected.storeFenceMutationCount !== undefined) {
    expect(env.fenceCommits.count, `${current.id}:storeFenceMutationCount`).toBe(
      expected.storeFenceMutationCount,
    );
  }
  if (expected.storeRecordMutationCount !== undefined) {
    expect(env.recordCommits.count, `${current.id}:storeRecordMutationCount`).toBe(
      expected.storeRecordMutationCount,
    );
  }
  if (expected.observeListItemCount !== undefined) {
    const listed = await env.records.list({
      filter: {
        schemaVersion: 1,
        collectionRef: expected.observeListCollectionRef ?? REF1,
      },
      limit: 50,
    });
    expect(listed.status, `${current.id}:list`).toBe("ok");
    if (listed.status === "ok") {
      expect(listed.value.items.length, `${current.id}:list.count`).toBe(expected.observeListItemCount);
    }
  }
}

describe("FX-ITEM-27-013 compatibility fence", () => {
  test("fixture header and closed 10-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-013");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(JSON.stringify(fixture)).not.toContain("UNCOMPUTED");
    expect(JSON.stringify(fixture)).not.toMatch(/sha256:[0-9a-f]{64}/);
  });

  for (const current of fixture.cases) {
    test(current.id, async () => {
      const env = await setupGiven(current.given);
      const result = await runCase(env, current);
      await assertExpected(current, result, env);
    });
  }
});

describe("WO-ITEM-27-006-B concurrency and source", () => {
  test("two concurrent applyFence on the same collection leave one fence row", async () => {
    const env = await setupGiven("ready-def01-live1");
    env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
    const input = {
      collectionRef: REF1,
      limit: 50,
    };
    const [first, second] = await Promise.all([
      env.compatibility.applyFence({ ...input, idempotencyKey: "idem.fence.con.a" }),
      env.compatibility.applyFence({ ...input, idempotencyKey: "idem.fence.con.b" }),
    ]);
    const rows = [first, second];
    const oks = rows.filter((row) => row.status === "ok");
    const errors = rows.filter((row) => row.status === "error");
    expect(oks).toHaveLength(1);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.status === "error" ? errors[0].error.code : undefined).toBe("APP_DATA_REVISION_CONFLICT");
    if (oks[0]?.status === "ok") {
      expect(oks[0].value.state).toBe("open");
    }
    const current = await env.compatibility.readFence(REF1);
    expect(current.status).toBe("ok");
    if (current.status === "ok") {
      expect(current.value?.state).toBe("open");
    }
  });

  test("service stays on generic fence kind and 003 optional assertWritable", () => {
    const service = readFileSync(
      "packages/sdk/src/app-data/adapters/app-data-compatibility-service.ts",
      "utf8",
    );
    const records = readFileSync(
      "packages/sdk/src/app-data/adapters/app-data-service.ts",
      "utf8",
    );
    expect(service).toContain("applyFence");
    expect(service).toContain("readFence");
    expect(service).toContain("assertWritable");
    expect(service).toContain('kind: APP_DATA_COMPATIBILITY_FENCE_KIND');
    expect(service).toContain("await scan(");
    expect(service).not.toMatch(/commitAtomic/);
    expect(service).not.toMatch(/AppDataCommitPort/);
    expect(service).not.toMatch(/app-data@1/);
    expect(service).not.toMatch(/value:\s*null/);
    expect(service).not.toMatch(/\bany\b/);
    expect(service).not.toMatch(/\bclass\b/);
    expect(service).not.toMatch(/export default/);
    expect(service).not.toMatch(/createAppDataBatchService/);
    expect(service).not.toMatch(/migratorCallbacks/);
    expect(service).not.toMatch(/reduceAppDataCollectionStateV1/);
    expect(records).toContain("readonly fence?");
    expect(records).toContain("fence.assertWritable");
    expect(records).not.toMatch(/value:\s*null/);
    expect(records).not.toMatch(/\bany\b/);
    expect(records).not.toMatch(/export default/);
  });
});
