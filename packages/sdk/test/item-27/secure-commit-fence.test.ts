import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import type {
  AtomicStorePort,
  CanonicalStoreData,
  SecureContentHostPort,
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
import type { AppDataCollectionCallbackV1 } from "../../src/app-data/adapters/admin-registration.js";
import {
  createAppDataCollectionRegistryService,
  type AppDataCollectionRegisterInputV1,
} from "../../src/app-data/adapters/collection-registry-service.js";
import { createAppDataRecordService } from "../../src/app-data/adapters/app-data-service.js";
import { createAppDataCompatibilityService } from "../../src/app-data/adapters/app-data-compatibility-service.js";
import {
  createAppDataSecureRecordCommitService,
  type AppDataSecureCreateInputV1,
} from "../../src/app-data/adapters/secure-record-commit-service.js";
import {
  APP_DATA_RECORD_KIND,
  createAppDataRecordEnvelopeCodecV1,
} from "../../src/app-data/core/ports/record-store-codec.js";
import {
  validateCanonicalAppDataCollectionDefinitionV1,
  type CanonicalAppDataCollectionDefinitionV1,
} from "../../src/app-data/core/domain/collection.js";
import { reduceAppDataRecordV1, type AppDataRecordEnvelopeV1 } from "../../src/app-data/core/domain/record.js";
import {
  createMemoryHost,
  type CreateMemoryHostOptions,
  type MemoryHostCapabilityId,
} from "../../src/testing/memory-host.js";

type FixtureExpected = Readonly<{
  status: "ok" | "error";
  code?: string;
  issue?: Readonly<{ path: string }>;
  state?: "live";
  revision?: number;
  secureBodyPresence?: "present";
  stageCount: number;
  storeCommitCount: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  op: "create" | "createUnfenced" | "get";
  given:
    | "ready-secure"
    | "ready-secure-open-fenced"
    | "ready-secure-v3-older-v1-fenced"
    | "ready-secure-v1-newer-v4-fenced";
  input: unknown;
  expected: FixtureExpected;
}>;

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-016";
  readonly cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "CAS-01-create-open",
  "NEG-01-create-older",
  "NEG-02-create-newer",
  "CAS-02-no-fence",
  "NEG-03-extra-before-fence",
  "CAS-03-get-after-older",
] as const;

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/secure-commit-fence-v1.json", "utf8"),
) as FixtureFile;

const OWNER = Object.freeze({ appId: "com.prologue.stage", ownerSubjectId: "owner:a" });
const RUNTIME_ID = "runtime.item27.secure.001";
const CLOCK_MS = 1_700_000_002_000;
const STORE_EPOCH = "sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193" as const;
const REF = Object.freeze({ kind: "app-data-collection" as const, id: "vault.v1", revision: 1 });
const REF_V3 = Object.freeze({ kind: "app-data-collection" as const, id: "vault.v3.v1", revision: 1 });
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
const RAW_SCHEMA = Object.freeze({
  type: "object",
  properties: Object.freeze({ name: Object.freeze({ type: "string", minLength: 1 }) }),
  required: Object.freeze(["name"]),
  additionalProperties: false,
});
const BODY_SCHEMA = Object.freeze({
  type: "object",
  properties: Object.freeze({ n: Object.freeze({ type: "number" }) }),
  required: Object.freeze(["n"]),
  additionalProperties: false,
});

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
          wallTimeMs: CLOCK_MS,
          monotonicMs: CLOCK_MS,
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

function registerSecure(overrides: Readonly<{
  collectionId?: string;
  recordSchemaVersion?: number;
  migrationChain?: readonly unknown[];
  migratorCallbacks?: readonly object[];
  idempotencyKey: string;
}>): Record<string, unknown> {
  const input: Record<string, unknown> = {
    collectionId: overrides.collectionId ?? "vault.v1",
    recordSchemaVersion: overrides.recordSchemaVersion ?? 1,
    migrationBaseSchemaVersion: 1,
    dataClass: "secure_content",
    metadataSchema: RAW_SCHEMA,
    secureBodySchema: { presence: "present", schema: BODY_SCHEMA },
    validator: VALIDATOR,
    migrationChain: overrides.migrationChain ?? [],
    limits: {
      maxMetadataBytes: 4096,
      maxSecureBodyBytes: 32,
      maxBatchMutations: 10,
      maxPageSize: 50,
    },
    retention: { kind: "until_explicit_purge" },
    quarantinePolicy: "allow_healthy_records",
    idempotencyKey: overrides.idempotencyKey,
    validatorCallback: Object.freeze({}),
  };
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
      if (input.kind === APP_DATA_RECORD_KIND) commits.count += 1;
      return inner.commit(input);
    },
  });
  return { store, commits };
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

async function createEnv(input: Readonly<{ injectFence: boolean }>) {
  const host = createMemoryHost(hostOptions());
  await host.handshake(handshakeRequest());
  const kernel = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const wrappedStore = wrapStore(kernel);
  const wrappedSecure = wrapSecure(host.secureContent);
  const attachments = createExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>({
    runtimeInstanceId: RUNTIME_ID,
  });
  const collections = createAppDataCollectionRegistryService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: kernel,
    clock: host.clock,
    attachments,
  });
  const compatibility = createAppDataCompatibilityService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: kernel,
    clock: host.clock,
    collections,
  });
  const records = createAppDataRecordService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: kernel,
    clock: host.clock,
    collections,
  });
  const secure = createAppDataSecureRecordCommitService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: wrappedStore.store,
    clock: host.clock,
    collections,
    secureContent: wrappedSecure.port,
    fence: input.injectFence ? compatibility : undefined,
  });
  return {
    owner: OWNER,
    host,
    kernel,
    clock: host.clock,
    collections,
    records,
    compatibility,
    secure,
    stages: wrappedSecure.stages,
    commits: wrappedStore.commits,
  };
}

type Env = Awaited<ReturnType<typeof createEnv>>;

function body(n: number): Uint8Array {
  return TEXT.encode(JSON.stringify({ n }));
}

function resetCounts(env: Env): void {
  env.stages.count = 0;
  env.commits.count = 0;
}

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
  const collection = await env.collections.get(REF);
  expect(collection.status).toBe("ok");
  if (collection.status !== "ok") return;
  const synthesized = validateCanonicalAppDataCollectionDefinitionV1(definitionInputFrom(
    collection.value.snapshot.definition,
    {
      collectionId: "vault.v1",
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
      metadata: { name: "one" },
      secureBody: { presence: "absent" },
    },
    definition: synthesized.value,
    collectionState: "ready",
    clockMs: CLOCK_MS,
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
      collectionId: "vault.v3.v1",
      recordSchemaVersion: 1,
      migrationChain: [],
    },
  ));
  expect(synthesized.status).toBe("ok");
  if (synthesized.status !== "ok") return;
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
      metadata: { name: "one" },
      secureBody: { presence: "absent" },
    },
    definition: synthesized.value,
    collectionState: "ready",
    clockMs: CLOCK_MS,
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
  const applied = await env.compatibility.applyFence({
    collectionRef,
    limit: 50,
    idempotencyKey,
  });
  expect(applied.status).toBe("ok");
}

async function setupGiven(current: FixtureCase): Promise<Env> {
  const env = await createEnv({ injectFence: current.op !== "createUnfenced" });
  if (current.given === "ready-secure-v3-older-v1-fenced") {
    await registerReady(env, registerSecure({
      collectionId: "vault.v3.v1",
      recordSchemaVersion: 3,
      migrationChain: [
        { fromSchemaVersion: 1, toSchemaVersion: 2, migrator: MIG_1_2 },
        { fromSchemaVersion: 2, toSchemaVersion: 3, migrator: MIG_2_3 },
      ],
      migratorCallbacks: [Object.freeze({}), Object.freeze({})],
      idempotencyKey: "idem.reg.vault.v3.v1",
    }));
    await plantOlderV1(env);
    await applyFence(env, REF_V3, "idem.fence.older");
    resetCounts(env);
    return env;
  }
  await registerReady(env, registerSecure({
    idempotencyKey: "idem.reg.vault.v1",
  }));
  if (current.given === "ready-secure-v1-newer-v4-fenced") {
    await plantNewerV4(env);
    await applyFence(env, REF, "idem.fence.newer");
  } else if (current.given === "ready-secure-open-fenced") {
    await applyFence(env, REF, "idem.fence.01");
  }
  resetCounts(env);
  return env;
}

function asCreateCommand(input: unknown): AppDataSecureCreateInputV1 {
  if (typeof input !== "object" || input === null) {
    throw new Error("APP_DATA_RECORD_INVALID");
  }
  const record = input as Readonly<{
    collectionRef: ExactRef<"app-data-collection">;
    recordId: string;
    metadata: unknown;
    idempotencyKey: string;
    note?: unknown;
  }>;
  const command: Record<string, unknown> = {
    collectionRef: record.collectionRef,
    recordId: record.recordId,
    metadata: record.metadata,
    secureBody: { plaintext: body(1) },
    idempotencyKey: record.idempotencyKey,
  };
  if (Object.prototype.hasOwnProperty.call(record, "note")) {
    command.note = record.note;
  }
  return command as unknown as AppDataSecureCreateInputV1;
}

async function assertExpected(
  current: FixtureCase,
  result: unknown,
  env: Env,
): Promise<void> {
  const expected = current.expected;
  const row = result as {
    status: "ok" | "error";
    value?: {
      envelope?: AppDataRecordEnvelopeV1;
      state?: string;
      ref?: { revision?: number };
      secureBody?: { presence?: string };
    };
    error?: { code: string; message: string; stack?: string; issue?: { path: string } };
  };
  expect(row.status, current.id).toBe(expected.status);
  expect(env.stages.count, `${current.id}:stage`).toBe(expected.stageCount);
  expect(env.commits.count, `${current.id}:store.commit`).toBe(expected.storeCommitCount);
  if (expected.stageCount === 0) {
    const unpublished = await env.host.secureContent.listUnpublished({ owner: OWNER, limit: 10 });
    expect(unpublished.refs, `${current.id}:unpublished`).toEqual([]);
  }
  if (expected.status === "error") {
    expect(row.error?.code, current.id).toBe(expected.code);
    expect(row.error?.message, current.id).toBe(row.error?.code);
    expect(row.error?.stack, current.id).toBeUndefined();
    if (expected.issue?.path !== undefined) {
      expect(row.error?.issue?.path, current.id).toBe(expected.issue.path);
    }
    return;
  }
  const envelope = row.value !== undefined && "envelope" in row.value
    ? row.value.envelope
    : row.value;
  if (expected.state !== undefined) {
    expect(envelope?.state, `${current.id}:state`).toBe(expected.state);
  }
  if (expected.revision !== undefined) {
    expect(envelope?.ref?.revision, `${current.id}:revision`).toBe(expected.revision);
  }
  if (expected.secureBodyPresence !== undefined) {
    expect(envelope?.secureBody?.presence, `${current.id}:secureBody`).toBe(
      expected.secureBodyPresence,
    );
    expect(JSON.stringify(row.value), `${current.id}:plaintext`).not.toContain("\"n\":1");
    if (envelope?.ref !== undefined) {
      const got = await env.records.get(envelope.ref);
      expect(got.status, `${current.id}:get`).toBe("ok");
      if (got.status === "ok") {
        expect(JSON.stringify(got.value), `${current.id}:get-plaintext`).not.toContain("\"n\":1");
      }
    }
  }
}

describe("FX-ITEM-27-016 secure commit fence", () => {
  test("fixture header and closed 6-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-016");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(JSON.stringify(fixture)).not.toContain("UNCOMPUTED");
    expect(JSON.stringify(fixture)).not.toMatch(/sha256:[0-9a-f]{64}/);
  });

  for (const current of fixture.cases) {
    test(current.id, async () => {
      const env = await setupGiven(current);
      if (current.op === "get") {
        const result = await env.records.get(current.input as ExactRef<"app-data-record">);
        await assertExpected(current, result, env);
        return;
      }
      const result = await env.secure.create(asCreateCommand(current.input));
      await assertExpected(current, result, env);
    });
  }
});
