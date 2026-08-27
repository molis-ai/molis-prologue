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
import { createAdminTombstone } from "../../src/admin/core/domain/tombstone.js";
import { createTombstoneAdminStoredRecord } from "../../src/admin/core/domain/stored-record.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import { computeAtomicCommitFingerprint, createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../src/testing/virtual-clock.js";
import {
  computeAppDataCollectionChangedFieldsDigest,
  createAppDataCollectionAdminBinding,
  type AppDataCollectionCallbackV1,
} from "../../src/app-data/adapters/admin-registration.js";
import {
  createAppDataCollectionRegistryService,
  type AppDataCollectionApplicationSnapshotV1,
  type AppDataCollectionInspectionV1,
  type AppDataCollectionRegisterInputV1,
  type AppDataCollectionRegistryServiceV1,
} from "../../src/app-data/adapters/collection-registry-service.js";

type FixtureExpected = Readonly<{
  status: "ok" | "error";
  state?: "registered" | "ready";
  definitionFingerprint?: string;
  schemaFingerprint?: string;
  schemaCanonicalJson?: string;
  metrics?: Readonly<{
    canonicalBytes: number;
    maxDepth: number;
    nodeCount: number;
    propertyDeclarationCount: number;
    maxRefHops: number;
  }>;
  changedFieldsDigest?: string;
  readable?: boolean;
  writable?: boolean;
  isolatedRecordCount?: number;
  adminMutationCount?: number;
  revision?: number;
  itemCount?: number;
  definitionKept?: boolean;
  liveRevision?: number;
  loserCode?: string;
  code?: string;
  message?: string;
  issue?: Readonly<{ code: string; path: string }>;
}>;

type FixtureCase = Readonly<{
  id: string;
  op:
    | "register"
    | "update"
    | "get"
    | "inspect"
    | "list"
    | "attachValidator"
    | "attachMigrator"
    | "concurrentCreate";
  given: "empty" | "registered-def01" | "ready-def01" | "tombstone-notes-tomb" | "restart-after-ready";
  input: unknown;
  expected: FixtureExpected;
}>;

type FixtureFile = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-27-008";
  cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "REG-01-def01-attach-ready",
  "REG-02-def01-no-callback",
  "GET-01-ready",
  "INS-01-registered",
  "ATT-01-reattach-ready",
  "LST-01-one-page",
  "NEG-REG-extra-key",
  "NEG-REG-compile-keyword",
  "NEG-GET-absent",
  "NEG-GET-cross-owner",
  "NEG-GET-tombstone",
  "NEG-ATT-key-drift",
  "NEG-ATT-version-drift",
  "NEG-ATT-fingerprint-drift",
  "NEG-ATT-ref-drift",
  "NEG-UPD-same-fp",
  "NEG-UPD-schema-version",
  "REC-01-attach-fail-keep",
  "REC-02-restart",
  "REC-03-same-key-replay",
  "CON-01-duplicate-create",
] as const;

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/collection-registry-v1.json", "utf8"),
) as FixtureFile;

const OWNER = Object.freeze({ appId: "app.item27.fx", ownerSubjectId: "owner.item27.fx.001" });
const OWNER_OTHER = Object.freeze({ appId: "app.item27.fx", ownerSubjectId: "owner.item27.fx.OTHER" });
const RUNTIME_ID = "runtime.item27.fx.001";
const CLOCK0 = 1_700_000_000_000;
const CLOCK_SEED = "sha256:d9e72dbe18191cb71cec7bbb6c5468091d1eb190245820554bd2a6f41879a40a" as const;
const STORE_EPOCH = "sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193" as const;
const TOMB_GUARD = "sha256:fe96a0846888552a279524745ff0baab07f6d0883c764a7ed54fc6e328beb227" as const;
const TOMB_COMMAND = "sha256:4506f86230f643a3e8abd71806014b7feb98748b25c11053ede75ee7301e649b" as const;
const DEF01_FP = "sha256:37d2242ad35dc36486b84bb9917712ac967d910d1a08d32a1ac81b86a0e7a79f";
const KIND = "app-data-collection" as const;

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

function mapCallbackToken(token: unknown): unknown {
  if (typeof token !== "object" || token === null || Array.isArray(token)) return token;
  const presence = Reflect.get(token, "presence");
  if (presence === "absent") return undefined;
  if (presence === "present") {
    const kind = Reflect.get(token, "kind");
    if (kind === "opaque") return Object.freeze({});
    if (kind === "not_object") return 0;
  }
  return token;
}

function materializeRecord(input: unknown): Record<string, unknown> {
  const record = cloneData(input) as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(record, "validatorCallback")) {
    const mapped = mapCallbackToken(record.validatorCallback);
    if (mapped === undefined) delete record.validatorCallback;
    else record.validatorCallback = mapped;
  }
  if (Object.prototype.hasOwnProperty.call(record, "callback")) {
    const mapped = mapCallbackToken(record.callback);
    if (mapped === undefined) delete record.callback;
    else record.callback = mapped;
  }
  if (Object.prototype.hasOwnProperty.call(record, "migratorCallbacks") && Array.isArray(record.migratorCallbacks)) {
    record.migratorCallbacks = record.migratorCallbacks.map((item) => {
      const mapped = mapCallbackToken(item);
      return mapped === undefined ? item : mapped;
    });
  }
  if (Object.prototype.hasOwnProperty.call(record, "replacement") && typeof record.replacement === "object" && record.replacement !== null) {
    record.replacement = materializeRecord(record.replacement);
  }
  return record;
}

function def01Register(overrides: Readonly<{ collectionId?: string; idempotencyKey: string; attach?: boolean }>): Record<string, unknown> {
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
      const receipt = await inner.commit(input);
      if (input.kind === KIND) commits.count += 1;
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
  const wrapped = input.commits !== undefined && input.store !== undefined
    ? { store: rawStore, commits: input.commits }
    : wrapStore(rawStore);
  const deps = {
    owner: input.owner ?? OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: wrapped.store,
    clock,
    attachments,
  };
  return {
    owner: deps.owner,
    store: wrapped.store,
    innerStore: rawStore,
    clock,
    attachments,
    commits: wrapped.commits,
    service: createAppDataCollectionRegistryService(deps),
    binding: createAppDataCollectionAdminBinding(deps),
  };
}

async function plantTombstone(env: ReturnType<typeof createEnv>): Promise<void> {
  const registered = await env.service.register(
    def01Register({ collectionId: "notes.tomb.v1", idempotencyKey: "idem.plant.tomb.01" }) as unknown as AppDataCollectionRegisterInputV1,
  );
  expect(registered.status).toBe("ok");
  const previous = await env.binding.query.get({
    kind: KIND,
    id: "notes.tomb.v1",
    revision: 1,
  });
  const tombstone = createAdminTombstone({
    previous,
    policy: "deny_while_referenced",
    guard: Object.freeze({
      targetRef: previous.ref,
      guardRevision: previous.ref.revision,
      referenceCount: 0,
      referenceSetDigest: TOMB_GUARD,
    }),
    commandFingerprint: TOMB_COMMAND,
    mutationReceiptRef: Object.freeze({
      kind: "admin-mutation-receipt" as const,
      // ITEM-06 createAdminTombstone requires receipt id to be sha256:hex; Contract names the plant key.
      id: sha256Digest(new TextEncoder().encode("plant.tombstone.01")),
      revision: 2,
    }),
  });
  const value = createTombstoneAdminStoredRecord(tombstone);
  const core = Object.freeze({
    owner: env.owner,
    kind: KIND,
    id: "notes.tomb.v1",
    expectedRevision: 1,
    value,
    codec: env.binding.storedRecordCodec,
  });
  await env.store.commit(Object.freeze({
    ...core,
    idempotencyKey: "plant.tombstone.01",
    inputFingerprint: computeAtomicCommitFingerprint(core),
  }));
}

async function setupGiven(
  given: FixtureCase["given"],
  options: Readonly<{ crossOwner?: boolean }>,
): Promise<ReturnType<typeof createEnv>> {
  const base = createEnv({});
  if (given === "empty") return options.crossOwner === true ? createEnv({ store: base.store, owner: OWNER_OTHER }) : base;
  if (given === "registered-def01") {
    const result = await base.service.register(
      def01Register({ idempotencyKey: "idem.reg.02" }) as unknown as AppDataCollectionRegisterInputV1,
    );
    expect(result.status).toBe("ok");
    base.commits.count = 0;
    return base;
  }
  if (given === "ready-def01") {
    const result = await base.service.register(
      def01Register({ idempotencyKey: "idem.reg.01", attach: true }) as unknown as AppDataCollectionRegisterInputV1,
    );
    expect(result.status).toBe("ok");
    base.commits.count = 0;
    if (options.crossOwner === true) {
      return createEnv({ store: base.store, owner: OWNER_OTHER });
    }
    return base;
  }
  if (given === "restart-after-ready") {
    const result = await base.service.register(
      def01Register({ idempotencyKey: "idem.reg.01", attach: true }) as unknown as AppDataCollectionRegisterInputV1,
    );
    expect(result.status).toBe("ok");
    const restarted = createEnv({ store: base.store, attachments: createAttachments("runtime.item27.fx.restart") });
    restarted.commits.count = 0;
    return restarted;
  }
  await plantTombstone(base);
  base.commits.count = 0;
  return base;
}

async function runCase(
  env: ReturnType<typeof createEnv>,
  current: FixtureCase,
): Promise<unknown> {
  if (current.op === "register") {
    return env.service.register(materializeRecord(current.input) as unknown as AppDataCollectionRegisterInputV1);
  }
  if (current.op === "update") {
    return env.service.update(materializeRecord(current.input) as unknown as Parameters<AppDataCollectionRegistryServiceV1["update"]>[0]);
  }
  if (current.op === "get") {
    return env.service.get(current.input as ExactRef<"app-data-collection">);
  }
  if (current.op === "inspect") {
    return env.service.inspect(current.input as ExactRef<"app-data-collection">);
  }
  if (current.op === "list") {
    return env.service.list(current.input as Parameters<AppDataCollectionRegistryServiceV1["list"]>[0]);
  }
  if (current.op === "attachValidator") {
    return env.service.attachValidator(
      materializeRecord(current.input) as unknown as Parameters<AppDataCollectionRegistryServiceV1["attachValidator"]>[0],
    );
  }
  if (current.op === "attachMigrator") {
    return env.service.attachMigrator(
      materializeRecord(current.input) as unknown as Parameters<AppDataCollectionRegistryServiceV1["attachMigrator"]>[0],
    );
  }
  const input = current.input as { first: unknown; second: unknown };
  return Promise.all([
    env.service.register(materializeRecord(input.first) as unknown as AppDataCollectionRegisterInputV1),
    env.service.register(materializeRecord(input.second) as unknown as AppDataCollectionRegisterInputV1),
  ]);
}

function asSnapshot(value: unknown): AppDataCollectionApplicationSnapshotV1 | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  if (!("snapshot" in value) || !("attachment" in value)) return undefined;
  return value as AppDataCollectionApplicationSnapshotV1;
}

function asInspect(value: unknown): AppDataCollectionInspectionV1 | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  if (!("isolatedRecordCount" in value) || !("readable" in value)) return undefined;
  return value as AppDataCollectionInspectionV1;
}

function assertExpected(
  current: FixtureCase,
  result: unknown,
  env: ReturnType<typeof createEnv>,
): void {
  const expected = current.expected;
  if (current.op === "concurrentCreate") {
    expect(Array.isArray(result), current.id).toBe(true);
    const rows = result as readonly { status: string; value?: AppDataCollectionApplicationSnapshotV1; error?: { code: string } }[];
    const oks = rows.filter((row) => row.status === "ok");
    const errors = rows.filter((row) => row.status === "error");
    expect(oks, current.id).toHaveLength(1);
    expect(errors, current.id).toHaveLength(1);
    expect(oks[0]?.value?.snapshot.collectionRef.revision, current.id).toBe(expected.liveRevision);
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
    if (expected.issue !== undefined) {
      expect(row.error?.issue, current.id).toEqual(expected.issue);
    }
    if (expected.adminMutationCount !== undefined) {
      expect(env.commits.count, `${current.id}:adminMutationCount`).toBe(expected.adminMutationCount);
    }
    return;
  }
  if (current.op === "list") {
    const page = row.value as StablePage<{ definitionFingerprint: string }>;
    expect(page.items.length, current.id).toBe(expected.itemCount);
    expect(page.items[0]?.definitionFingerprint, current.id).toBe(expected.definitionFingerprint);
    return;
  }
  const snapshot = asSnapshot(row.value);
  const inspection = asInspect(row.value);
  const state = snapshot?.snapshot.state ?? inspection?.state;
  const definition = snapshot?.snapshot.definition ?? undefined;
  if (expected.state !== undefined) {
    expect(state, `${current.id}:state`).toBe(expected.state);
  }
  if (expected.definitionFingerprint !== undefined) {
    const fingerprint = definition?.definitionFingerprint ?? inspection?.definitionFingerprint;
    expect(fingerprint, `${current.id}:definitionFingerprint`).toBe(expected.definitionFingerprint);
  }
  if (expected.schemaFingerprint !== undefined) {
    expect(definition?.metadataSchema.schemaFingerprint, `${current.id}:schemaFingerprint`).toBe(expected.schemaFingerprint);
  }
  if (expected.schemaCanonicalJson !== undefined) {
    expect(definition?.metadataSchema.schemaCanonicalJson, `${current.id}:schemaCanonicalJson`).toBe(expected.schemaCanonicalJson);
  }
  if (expected.metrics !== undefined) {
    expect(definition?.metadataSchema.metrics, `${current.id}:metrics`).toEqual(expected.metrics);
  }
  if (expected.changedFieldsDigest !== undefined && definition !== undefined) {
    expect(
      computeAppDataCollectionChangedFieldsDigest(definition),
      `${current.id}:changedFieldsDigest`,
    ).toBe(expected.changedFieldsDigest);
  }
  if (expected.readable !== undefined) {
    const readable = inspection?.readable ?? state === "ready";
    expect(readable, `${current.id}:readable`).toBe(expected.readable);
  }
  if (expected.writable !== undefined) {
    const writable = inspection?.writable ?? state === "ready";
    expect(writable, `${current.id}:writable`).toBe(expected.writable);
  }
  if (expected.isolatedRecordCount !== undefined) {
    expect(inspection?.isolatedRecordCount, `${current.id}:isolatedRecordCount`).toBe(expected.isolatedRecordCount);
  }
  if (expected.revision !== undefined) {
    expect(snapshot?.snapshot.collectionRef.revision, `${current.id}:revision`).toBe(expected.revision);
  }
  if (expected.adminMutationCount !== undefined) {
    expect(env.commits.count, `${current.id}:adminMutationCount`).toBe(expected.adminMutationCount);
  }
  if (expected.definitionKept === true) {
    expect(definition?.definitionFingerprint, `${current.id}:definitionKept`).toBe(DEF01_FP);
    expect(snapshot?.snapshot.state, `${current.id}:kept-state`).toBe("registered");
  }
  if (snapshot !== undefined) {
    expect(Object.isFrozen(snapshot), `${current.id}:frozen`).toBe(true);
    expect(Object.isFrozen(snapshot.snapshot), `${current.id}:frozen-snapshot`).toBe(true);
  }
}

describe("FX-ITEM-27-008 collection registry", () => {
  test("fixture header and closed 21-row order", () => {
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-008");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    const notFound = fixture.cases.filter((row) => row.id.startsWith("NEG-GET-")).map((row) => row.expected);
    expect(notFound).toHaveLength(3);
    expect(JSON.stringify(notFound[0])).toBe(JSON.stringify(notFound[1]));
    expect(JSON.stringify(notFound[1])).toBe(JSON.stringify(notFound[2]));
  });

  for (const current of fixture.cases) {
    test(current.id, async () => {
      const env = await setupGiven(current.given, { crossOwner: current.id === "NEG-GET-cross-owner" });
      const result = await runCase(env, current);
      assertExpected(current, result, env);
    });
  }
});

describe("WO-ITEM-27-002 source and safety", () => {
  test("allowlist source does not invent Host authority or delete", () => {
    const admin = readFileSync("packages/sdk/src/app-data/adapters/admin-registration.ts", "utf8");
    const service = readFileSync("packages/sdk/src/app-data/adapters/collection-registry-service.ts", "utf8");
    const errors = readFileSync("packages/sdk/src/app-data/core/application/errors.ts", "utf8");
    const joined = `${admin}\n${service}\n${errors}`;
    expect(joined).not.toMatch(/Date\.now/);
    expect(joined).not.toMatch(/createAdminDeleteService/);
    expect(joined).not.toMatch(/createNoActiveReferenceTruthAdapter/);
    expect(joined).not.toMatch(/AppDataCommitPort/);
    expect(joined).not.toMatch(/app-data@1/);
    expect(joined).not.toMatch(/conformanceFactory/);
    expect(admin).not.toMatch(/createAdminDeleteService/);
    expect(service).toContain("compileJsonSchemaV1");
  });
});
