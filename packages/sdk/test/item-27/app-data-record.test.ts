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
import type { ExactRef, OwnerScope } from "../../src/kernel/identity.js";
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
  type AppDataRecordDeleteInputV1,
  type AppDataRecordListInputV1,
  type AppDataRecordMutationReceiptV1,
  type AppDataRecordServiceV1,
  type AppDataRecordUpdateInputV1,
} from "../../src/app-data/adapters/app-data-service.js";
import {
  APP_DATA_RECORD_KIND,
  createAppDataRecordEnvelopeCodecV1,
} from "../../src/app-data/core/ports/record-store-codec.js";
import { reduceAppDataRecordV1, type AppDataRecordEnvelopeV1 } from "../../src/app-data/core/domain/record.js";

type FixtureExpected = Readonly<{
  status: "ok" | "error";
  state?: "live" | "tombstone" | "quarantined";
  revision?: number;
  commandFingerprint?: string;
  recordFingerprint?: string;
  storeMutationCount?: number;
  itemCount?: number;
  liveRevision?: number;
  loserCode?: string;
  code?: string;
  message?: string;
  issue?: Readonly<{ code?: string; path: string }>;
}>;

type FixtureCase = Readonly<{
  id: string;
  op: "create" | "get" | "list" | "update" | "delete" | "concurrentCreate";
  given:
    | "empty"
    | "registered-def01"
    | "ready-def01"
    | "ready-def01-live1"
    | "ready-def01-tomb2"
    | "ready-def01-quar2";
  input: unknown;
  expected: FixtureExpected;
}>;

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-009";
  readonly cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "CAS-01-create-metadata",
  "CAS-02-get-live",
  "CAS-03-list-one-page",
  "CAS-04-update-a",
  "CAS-05-delete-tombstone",
  "CAS-06-get-tombstone",
  "CAS-07-list-tombstone",
  "NEG-01-extra-key",
  "NEG-02-metadata-invalid",
  "NEG-03-collection-registered",
  "NEG-04-collection-absent",
  "NEG-05-get-absent",
  "NEG-06-get-cross-owner",
  "NEG-07-get-quarantined",
  "NEG-08-revision-conflict",
  "NEG-09-cursor-invalid",
  "NEG-10-create-on-tombstone",
  "BND-01-limit",
  "REC-01-same-key-replay",
  "REC-02-same-key-conflict",
  "CON-01-duplicate-create",
] as const;

const CMD_01 = "sha256:d795cf19c71061428ed21e525f5f7f00f3d471840219d70f37fe279a6b507056";
const CMD_02 = "sha256:7e039d5a3518b4baa091a1d4f1e291036854166b79bea15728085545194d4d12";
const REC_01 = "sha256:006cd60a4e45daa44fa89a85a8f0d50ac53f447de221cc66e17f53aa34254e71";
const REC_02 = "sha256:78bda7ee288357b8c28a01966bc0f78727cc34e1235de9ef4ae642f2dabc5d41";
const REC_03 = "sha256:97d93ac2e5982d8232dfb2fe62bee87260b6f6d0bcb6b1fd711d04e6a5bd3362";

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/record-cas-v1.json", "utf8"),
) as FixtureFile;

const OWNER = Object.freeze({ appId: "app.item27.fx", ownerSubjectId: "owner.item27.fx.001" });
const OWNER_OTHER = Object.freeze({ appId: "app.item27.fx", ownerSubjectId: "owner.item27.fx.OTHER" });
const RUNTIME_ID = "runtime.item27.fx.001";
const CLOCK0 = 1_700_000_000_000;
const CLOCK2 = 1_700_000_002_000;
const CLOCK3 = 1_700_000_003_000;
const CLOCK_SEED = "sha256:d9e72dbe18191cb71cec7bbb6c5468091d1eb190245820554bd2a6f41879a40a" as const;
const STORE_EPOCH = "sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193" as const;
const SOURCE_VALUE_DIGEST = "sha256:f7e3cf885bde6e4c554acb0379cb710e5c14dca3b127c1e570cf42139f2c928d";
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

function create01(): AppDataRecordCreateInputV1 {
  return {
    collectionRef: REF1,
    recordId: REC_ID,
    metadata: { enabled: true, name: "note-01" },
    idempotencyKey: "idem.create.01",
  };
}

function delete01(): AppDataRecordDeleteInputV1 {
  return {
    recordRef: { kind: "app-data-record", id: REC_ID, revision: 1 },
    expectedRevision: 1,
    idempotencyKey: "idem.delete.01",
  };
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

function createAttachments(runtimeInstanceId = RUNTIME_ID) {
  return createExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>({
    runtimeInstanceId,
  });
}

function createEnv(input: Readonly<{
  owner?: OwnerScope;
  store?: AtomicStorePort;
  attachments?: ReturnType<typeof createAttachments>;
  commits?: { count: number };
}>) {
  const clock = createClock();
  const attachments = input.attachments ?? createAttachments();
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
  const service = createAppDataRecordService({
    owner: registryDeps.owner,
    runtimeInstanceId: RUNTIME_ID,
    store: wrapped.store,
    clock,
    collections,
  });
  return {
    owner: registryDeps.owner,
    store: wrapped.store,
    clock,
    attachments,
    commits: wrapped.commits,
    collections,
    service,
  };
}

async function registerReady(env: ReturnType<typeof createEnv>): Promise<void> {
  const result = await env.collections.register(
    def01Register({ idempotencyKey: "idem.reg.01", attach: true }) as unknown as AppDataCollectionRegisterInputV1,
  );
  expect(result.status).toBe("ok");
}

async function registerRegistered(env: ReturnType<typeof createEnv>): Promise<void> {
  const result = await env.collections.register(
    def01Register({ idempotencyKey: "idem.reg.02" }) as unknown as AppDataCollectionRegisterInputV1,
  );
  expect(result.status).toBe("ok");
}

async function createLive1(env: ReturnType<typeof createEnv>): Promise<void> {
  env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
  const created = await env.service.create(create01());
  expect(created.status).toBe("ok");
}

async function deleteToTomb2(env: ReturnType<typeof createEnv>): Promise<void> {
  env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
  const deleted = await env.service.delete(delete01());
  expect(deleted.status).toBe("ok");
}

async function plantQuarantine(env: ReturnType<typeof createEnv>): Promise<void> {
  env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
  const collection = await env.collections.get(REF1);
  expect(collection.status).toBe("ok");
  if (collection.status !== "ok") return;
  const live = await env.service.get({ kind: "app-data-record", id: REC_ID, revision: 1 });
  expect(live.status).toBe("ok");
  if (live.status !== "ok") return;
  const reduced = reduceAppDataRecordV1({
    current: { presence: "present", envelope: live.value },
    command: {
      commandSchemaVersion: 1,
      kind: "quarantine",
      collectionRef: REF1,
      owner: env.owner,
      definitionFingerprint: collection.value.snapshot.definition.definitionFingerprint,
      recordSchemaVersion: 1,
      idempotencyKey: "idem.quarantine.01",
      recordRef: { kind: "app-data-record", id: REC_ID, revision: 1 },
      expectedRevision: 1,
      sourceValueDigest: SOURCE_VALUE_DIGEST,
      issues: [{ code: "METADATA_INVALID", path: "/name" }],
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
    expectedRevision: 1,
    value: reduced.value.next,
    codec,
  });
  await env.store.commit(Object.freeze({
    ...core,
    idempotencyKey: "idem.quarantine.01",
    inputFingerprint: computeAtomicCommitFingerprint(core),
  }));
}

async function setupGiven(
  given: FixtureCase["given"],
  options: Readonly<{ crossOwner?: boolean }>,
): Promise<ReturnType<typeof createEnv>> {
  const base = createEnv({});
  if (given === "empty") {
    return options.crossOwner === true
      ? createEnv({ store: base.store, commits: base.commits, owner: OWNER_OTHER })
      : base;
  }
  if (given === "registered-def01") {
    await registerRegistered(base);
    base.commits.count = 0;
    return base;
  }
  await registerReady(base);
  if (given === "ready-def01") {
    base.commits.count = 0;
    return base;
  }
  await createLive1(base);
  if (given === "ready-def01-live1") {
    base.commits.count = 0;
    if (options.crossOwner === true) {
      return createEnv({ store: base.store, commits: base.commits, owner: OWNER_OTHER });
    }
    return base;
  }
  if (given === "ready-def01-tomb2") {
    await deleteToTomb2(base);
    base.commits.count = 0;
    return base;
  }
  await plantQuarantine(base);
  base.commits.count = 0;
  return base;
}

function prepareClock(env: ReturnType<typeof createEnv>, current: FixtureCase): void {
  if (current.op === "create" && current.given === "ready-def01" && current.id.startsWith("CAS-")) {
    env.clock.restart({ wallTimeMs: CLOCK2, monotonicMs: CLOCK2 });
  }
  if ((current.op === "update" || current.op === "delete") && current.given === "ready-def01-live1") {
    env.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
  }
}

async function runCase(
  env: ReturnType<typeof createEnv>,
  current: FixtureCase,
): Promise<unknown> {
  prepareClock(env, current);
  if (current.op === "create") {
    return env.service.create(current.input as AppDataRecordCreateInputV1);
  }
  if (current.op === "update") {
    return env.service.update(current.input as AppDataRecordUpdateInputV1);
  }
  if (current.op === "delete") {
    return env.service.delete(current.input as AppDataRecordDeleteInputV1);
  }
  if (current.op === "get") {
    return env.service.get(current.input as ExactRef<"app-data-record">);
  }
  if (current.op === "list") {
    return env.service.list(current.input as AppDataRecordListInputV1);
  }
  const input = current.input as { first: AppDataRecordCreateInputV1; second: AppDataRecordCreateInputV1 };
  return Promise.all([
    env.service.create(input.first),
    env.service.create(input.second),
  ]);
}

function asReceipt(value: unknown): AppDataRecordMutationReceiptV1 | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  if (!("envelope" in value) || !("commandFingerprint" in value)) return undefined;
  return value as AppDataRecordMutationReceiptV1;
}

function asEnvelope(value: unknown): AppDataRecordEnvelopeV1 | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  if (!("recordFingerprint" in value) || !("state" in value)) return undefined;
  return value as AppDataRecordEnvelopeV1;
}

function assertExpected(
  current: FixtureCase,
  result: unknown,
  env: ReturnType<typeof createEnv>,
): void {
  const expected = current.expected;
  if (current.op === "concurrentCreate") {
    expect(Array.isArray(result), current.id).toBe(true);
    const rows = result as readonly {
      status: string;
      value?: AppDataRecordMutationReceiptV1;
      error?: { code: string };
    }[];
    const oks = rows.filter((row) => row.status === "ok");
    const errors = rows.filter((row) => row.status === "error");
    expect(oks, current.id).toHaveLength(1);
    expect(errors, current.id).toHaveLength(1);
    expect(oks[0]?.value?.envelope.ref.revision, current.id).toBe(expected.liveRevision);
    expect(errors[0]?.error?.code, current.id).toBe(expected.loserCode);
    return;
  }
  const row = result as {
    status: "ok" | "error";
    value?: unknown;
    error?: { code: string; message: string; stack?: string; issue?: { code: string; path: string } };
  };
  expect(row.status, current.id).toBe(expected.status);
  if (expected.status === "error") {
    expect(row.error?.code, current.id).toBe(expected.code);
    expect(row.error?.message, current.id).toBe(row.error?.code);
    expect(row.error?.stack, current.id).toBeUndefined();
    if (expected.message !== undefined) {
      expect(row.error?.message, current.id).toBe(expected.message);
    }
    if (expected.issue?.path !== undefined) {
      expect(row.error?.issue?.path, current.id).toBe(expected.issue.path);
    }
    if (expected.issue?.code !== undefined) {
      expect(row.error?.issue?.code, current.id).toBe(expected.issue.code);
    }
    if (expected.storeMutationCount !== undefined) {
      expect(env.commits.count, `${current.id}:storeMutationCount`).toBe(expected.storeMutationCount);
    }
    return;
  }
  if (current.op === "list") {
    const page = row.value as StablePage<AppDataRecordEnvelopeV1>;
    expect(page.items.length, current.id).toBe(expected.itemCount);
    expect(page.items[0]?.state, current.id).toBe(expected.state);
    expect(page.items[0]?.recordFingerprint, current.id).toBe(expected.recordFingerprint);
    return;
  }
  const receipt = asReceipt(row.value);
  const envelope = receipt?.envelope ?? asEnvelope(row.value);
  if (expected.state !== undefined) {
    expect(envelope?.state, `${current.id}:state`).toBe(expected.state);
  }
  if (expected.revision !== undefined) {
    expect(envelope?.ref.revision, `${current.id}:revision`).toBe(expected.revision);
  }
  if (expected.commandFingerprint !== undefined) {
    expect(receipt?.commandFingerprint, `${current.id}:commandFingerprint`).toBe(expected.commandFingerprint);
  }
  if (expected.recordFingerprint !== undefined) {
    expect(envelope?.recordFingerprint, `${current.id}:recordFingerprint`).toBe(expected.recordFingerprint);
  }
  if (expected.storeMutationCount !== undefined) {
    expect(env.commits.count, `${current.id}:storeMutationCount`).toBe(expected.storeMutationCount);
  }
  if (envelope !== undefined) {
    expect(Object.isFrozen(envelope), `${current.id}:frozen`).toBe(true);
  }
}

describe("FX-ITEM-27-009 record CAS", () => {
  test("fixture header and closed 21-row order", () => {
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-009");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    const notFound = fixture.cases
      .filter((row) => row.id === "NEG-05-get-absent" || row.id === "NEG-06-get-cross-owner")
      .map((row) => row.expected);
    expect(notFound).toHaveLength(2);
    expect(JSON.stringify(notFound[0])).toBe(JSON.stringify(notFound[1]));
    const fingerprints = fixture.cases.flatMap((row) => {
      const values: string[] = [];
      if (row.expected.commandFingerprint !== undefined) values.push(row.expected.commandFingerprint);
      if (row.expected.recordFingerprint !== undefined) values.push(row.expected.recordFingerprint);
      return values;
    });
    expect(fingerprints.every((value) => (
      value === CMD_01 || value === CMD_02 || value === REC_01 || value === REC_02 || value === REC_03
    ))).toBe(true);
    expect(JSON.stringify(fixture)).not.toContain("UNCOMPUTED");
    expect(JSON.stringify(fixture)).not.toContain("queryFingerprint");
    expect(JSON.stringify(fixture)).not.toContain("valueDigest");
    expect(JSON.stringify(fixture)).not.toContain("3482f5aeb1ca2e081675f74dfbb9aa1f834ea10470bfd54a06b35676e62eff79");
  });

  for (const current of fixture.cases) {
    test(current.id, async () => {
      const env = await setupGiven(current.given, { crossOwner: current.id === "NEG-06-get-cross-owner" });
      const result = await runCase(env, current);
      assertExpected(current, result, env);
    });
  }
});

describe("WO-ITEM-27-003 source and safety", () => {
  test("allowlist source stays on generic AtomicStore and ITEM-05 instance seam", () => {
    const service = readFileSync("packages/sdk/src/app-data/adapters/app-data-service.ts", "utf8");
    const codec = readFileSync("packages/sdk/src/app-data/core/ports/record-store-codec.ts", "utf8");
    const errors = readFileSync("packages/sdk/src/app-data/core/application/errors.ts", "utf8");
    const joined = `${service}\n${codec}\n${errors}`;
    expect(joined).not.toMatch(/Date\.now/);
    expect(joined).not.toMatch(/AppDataCommitPort/);
    expect(joined).not.toMatch(/app-data@1/);
    expect(joined).not.toMatch(/createNoActiveReferenceTruthAdapter/);
    expect(joined).not.toMatch(/compileContractDefinitionV1/);
    expect(joined).not.toMatch(/\bvalidateJsonValueV1\b/);
    expect(service).not.toMatch(/value:\s*null/);
    expect(service).toContain("validateJsonValueAgainstCompiledSchemaV1");
    expect(service).toContain("kind: APP_DATA_RECORD_KIND");
    expect(codec).toContain("app-data-record-envelope-v1");
    expect(errors).toContain("APP_DATA_RECORD_NOT_FOUND");
    expect(errors).toContain("APP_DATA_CURSOR_INVALID");
  });
});
