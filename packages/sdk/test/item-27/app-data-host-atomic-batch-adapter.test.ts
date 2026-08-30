import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

import { createExecutableAttachmentRegistry } from "../../src/admin/core/application/attachment-registry.js";
import type { AppDataCollectionCallbackV1 } from "../../src/app-data/adapters/admin-registration.js";
import {
  createHostAppDataAtomicHeaderAdapterV1,
} from "../../src/app-data/adapters/atomic-batch-host-adapter.js";
import {
  createAppDataBatchService,
  type AppDataAtomicHeaderBatchV1,
  type AppDataAtomicHeaderCommitPortV1,
  type AppDataBatchCommitInputV1,
} from "../../src/app-data/adapters/app-data-batch-service.js";
import {
  createAppDataCollectionRegistryService,
  type AppDataCollectionRegisterInputV1,
} from "../../src/app-data/adapters/collection-registry-service.js";
import { createAppDataRecordService } from "../../src/app-data/adapters/app-data-service.js";
import {
  RECORD_FINGERPRINT_PREFIX,
  computeOwnerDigest,
  computeRefBinding,
  projectionFingerprint,
} from "../../src/app-data/core/domain/collection.js";
import {
  reduceAppDataRecordV1,
  validateAppDataRecordEnvelopeV1,
  type AppDataRecordEnvelopeV1,
  type AppDataTombstoneRecordEnvelopeV1,
} from "../../src/app-data/core/domain/record.js";
import {
  APP_DATA_RECORD_KIND,
  createAppDataRecordEnvelopeCodecV1,
} from "../../src/app-data/core/ports/record-store-codec.js";
import type { HostCapabilityManifest } from "../../src/host/contract.js";
import { computeAtomicCommitFingerprint } from "../../src/kernel/atomic-commit-fingerprint.js";
import type { OwnerScope } from "../../src/kernel/identity.js";
import {
  ATOMIC_BATCH_STORE,
  type AtomicBatchCommitInput,
  type AtomicBatchCommitResult,
  type AtomicBatchInspectInput,
  type AtomicBatchInspection,
  type AtomicBatchStorePort,
  type AtomicStorePort,
  type CanonicalStoreData,
  type StoreCommit,
  type StoreCommitReceipt,
  type StoreGet,
  type StoreList,
  type StoredEnvelope,
  type StablePage,
} from "../../src/kernel/store.js";
import { createRuntimeHostError } from "../../src/kernel/runtime-error.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import {
  createMemoryHost,
  type MemoryHost,
  type MemoryHostCapabilityId,
} from "../../src/testing/memory-host.js";
import { createVirtualClock } from "../../src/testing/virtual-clock.js";

type FixtureCase = Readonly<{
  id: string;
  group: "commit" | "factory" | "unavailable" | "input" | "commit_result" | "inspect" | "recovery" | "redaction";
  variant: string;
  expected: string;
}>;

type FixtureFile = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-27-037";
  cases: readonly FixtureCase[];
}>;

type RecordReducerFixtureFile = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-27-004";
  rows: readonly Readonly<{
    id: string;
    kind: string;
    input: unknown;
  }>[];
}>;

const fixture = JSON.parse(readFileSync(
  "packages/sdk/test/item-27/fixtures/host-atomic-batch-adapter-v1.json",
  "utf8",
)) as FixtureFile;
const recordReducerFixture = JSON.parse(readFileSync(
  "packages/sdk/test/item-27/fixtures/corrupt-records.json",
  "utf8",
)) as RecordReducerFixtureFile;

const OWNER = Object.freeze({
  appId: "app.item27.hostbatch",
  ownerSubjectId: "owner.item27.hostbatch.001",
});
const OTHER_OWNER = Object.freeze({
  appId: "app.item27.other",
  ownerSubjectId: "owner.item27.other.001",
});
const RUNTIME_ID = "runtime.item27.hostbatch.001";
const SEED = `sha256:${"9".repeat(64)}` as const;
const STORE_EPOCH = `sha256:${"8".repeat(64)}` as const;
const CLOCK_SEED = `sha256:${"7".repeat(64)}` as const;
const CLOCK_MS = 1_700_000_000_000;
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

function cases(group: FixtureCase["group"]): readonly FixtureCase[] {
  return fixture.cases.filter((row) => row.group === group);
}

function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function createClock() {
  return createVirtualClock(Object.freeze({
    schemaVersion: 1 as const,
    seed: CLOCK_SEED,
    wallTimeMs: CLOCK_MS,
    monotonicMs: CLOCK_MS,
  }));
}

function createAttachments() {
  return createExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>({
    runtimeInstanceId: RUNTIME_ID,
  });
}

function collectionRef(collectionId: string) {
  return Object.freeze({
    kind: "app-data-collection" as const,
    id: collectionId,
    revision: 1,
  });
}

function registerInput(collectionId: string): AppDataCollectionRegisterInputV1 {
  return {
    collectionId,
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
      maxBatchMutations: 100,
      maxPageSize: 50,
    },
    retention: { kind: "until_explicit_purge" },
    quarantinePolicy: "allow_healthy_records",
    idempotencyKey: `register.${collectionId}`,
    validatorCallback: Object.freeze({}),
  } as unknown as AppDataCollectionRegisterInputV1;
}

function createApplicationEnvironment(input: Readonly<{
  owner?: OwnerScope;
  store?: AtomicStorePort;
  atomicBatch: AppDataAtomicHeaderCommitPortV1;
  collectionId?: string;
}>) {
  const owner = input.owner ?? OWNER;
  const collectionId = input.collectionId ?? "notes.v1";
  const store = input.store ?? createAtomicStoreKernel(Object.freeze({ cursorEpoch: STORE_EPOCH }));
  const clock = createClock();
  const collections = createAppDataCollectionRegistryService({
    owner,
    runtimeInstanceId: RUNTIME_ID,
    store,
    clock,
    attachments: createAttachments(),
  });
  const records = createAppDataRecordService({
    owner,
    runtimeInstanceId: RUNTIME_ID,
    store,
    clock,
    collections,
  });
  const batch = createAppDataBatchService({
    owner,
    runtimeInstanceId: RUNTIME_ID,
    store,
    clock,
    collections,
    atomicBatch: input.atomicBatch,
  });
  return { owner, collectionId, store, clock, collections, records, batch };
}

async function registerReady(env: ReturnType<typeof createApplicationEnvironment>): Promise<void> {
  const result = await env.collections.register(registerInput(env.collectionId));
  expect(result.status).toBe("ok");
}

function createsInput(
  collectionId: string,
  idempotencyKey: string,
  labels: readonly [string, string],
): AppDataBatchCommitInputV1 {
  return Object.freeze({
    collectionRef: collectionRef(collectionId),
    idempotencyKey,
    mutations: Object.freeze([
      Object.freeze({
        kind: "create" as const,
        recordId: `record.${collectionId}.01`,
        metadata: Object.freeze({ enabled: true, name: labels[0] }),
      }),
      Object.freeze({
        kind: "create" as const,
        recordId: `record.${collectionId}.02`,
        metadata: Object.freeze({ enabled: true, name: labels[1] }),
      }),
    ]),
  });
}

function appDataReceipt(batch: AppDataAtomicHeaderBatchV1): readonly StoreCommitReceipt[] {
  const codec = createAppDataRecordEnvelopeCodecV1();
  return Object.freeze(batch.items.map((item) => Object.freeze({
    ref: Object.freeze({
      kind: APP_DATA_RECORD_KIND,
      id: item.id,
      revision: item.expectedRevision + 1,
    }),
    previousRevision: item.expectedRevision,
    revision: item.expectedRevision + 1,
    inputFingerprint: item.inputFingerprint,
    valueDigest: sha256Digest(codec.encode(item.value)),
  })));
}

async function captureBatch(input: Readonly<{
  owner?: OwnerScope;
  collectionId?: string;
  idempotencyKey: string;
  labels?: readonly [string, string];
  tombstone?: boolean;
}>): Promise<AppDataAtomicHeaderBatchV1> {
  let captured: AppDataAtomicHeaderBatchV1 | undefined;
  const capturePort: AppDataAtomicHeaderCommitPortV1 = Object.freeze({
    capability: "available",
    async commitAtomic(batch: AppDataAtomicHeaderBatchV1) {
      captured = batch;
      return Object.freeze({ status: "ok", items: appDataReceipt(batch) });
    },
  });
  const environmentInput: {
    owner?: OwnerScope;
    collectionId?: string;
    atomicBatch: AppDataAtomicHeaderCommitPortV1;
  } = { atomicBatch: capturePort };
  if (input.owner !== undefined) environmentInput.owner = input.owner;
  if (input.collectionId !== undefined) environmentInput.collectionId = input.collectionId;
  const env = createApplicationEnvironment(environmentInput);
  await registerReady(env);
  const labels = input.labels ?? ["note-01", "note-02"];
  if (input.tombstone === true) {
    const first = await env.records.create({
      collectionRef: collectionRef(env.collectionId),
      recordId: `record.${env.collectionId}.01`,
      metadata: { enabled: true, name: labels[0] },
      idempotencyKey: `seed.${env.collectionId}.01`,
    });
    const second = await env.records.create({
      collectionRef: collectionRef(env.collectionId),
      recordId: `record.${env.collectionId}.02`,
      metadata: { enabled: true, name: labels[1] },
      idempotencyKey: `seed.${env.collectionId}.02`,
    });
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") {
      throw new Error("capture seed failed");
    }
    const result = await env.batch.commit(Object.freeze({
      collectionRef: collectionRef(env.collectionId),
      idempotencyKey: input.idempotencyKey,
      mutations: Object.freeze([
        Object.freeze({
          kind: "delete" as const,
          recordRef: first.value.envelope.ref,
          expectedRevision: first.value.envelope.ref.revision,
        }),
        Object.freeze({
          kind: "delete" as const,
          recordRef: second.value.envelope.ref,
          expectedRevision: second.value.envelope.ref.revision,
        }),
      ]),
    }));
    expect(result.status).toBe("ok");
  } else {
    const result = await env.batch.commit(createsInput(
      env.collectionId,
      input.idempotencyKey,
      labels,
    ));
    expect(result.status).toBe("ok");
  }
  if (!captured) {
    throw new Error("batch was not captured");
  }
  return captured;
}

function request(capabilities: readonly MemoryHostCapabilityId[]) {
  return Object.freeze({
    clientProtocol: Object.freeze({
      min: Object.freeze({ major: 1 as const, minor: 0 as const }),
      max: Object.freeze({ major: 1 as const, minor: 0 }),
    }),
    app: Object.freeze({
      appId: OWNER.appId,
      appVersion: "1.0.0",
      dataCompatibilityVersion: 1,
    }),
    requiredCapabilities: Object.freeze(capabilities.map((id) => Object.freeze({
      id,
      minMajor: 1,
      minMinor: 0,
      required: true,
    }))),
    optionalCapabilities: Object.freeze([]),
  });
}

function memoryHost(capabilities: readonly MemoryHostCapabilityId[]): MemoryHost {
  return createMemoryHost(Object.freeze({
    schemaVersion: 1 as const,
    seed: SEED,
    ownerSubjectId: OWNER.ownerSubjectId,
    platform: "linux" as const,
    capabilities: Object.freeze([...capabilities]),
    secureContentMode: "disabled" as const,
    clock: Object.freeze({
      now() {
        return Object.freeze({
          wallTimeMs: CLOCK_MS,
          monotonicMs: CLOCK_MS,
          clockFingerprint: "clock:item27-host-batch",
        });
      },
    }),
  }));
}

async function readyMemoryHost(capabilities: readonly MemoryHostCapabilityId[]) {
  const host = memoryHost(capabilities);
  const receipt = await host.handshake(request(capabilities));
  return Object.freeze({ host, manifest: receipt.manifest });
}

type HostController = Readonly<{
  store: AtomicStorePort;
  calls: { commit: number; inspect: number };
}>;

function unsupportedStoreMethods() {
  return {
    get<T extends CanonicalStoreData>(_input: StoreGet<T>): Promise<StoredEnvelope<T> | null> {
      return Promise.reject(createRuntimeHostError("STORAGE_UNAVAILABLE"));
    },
    list<T extends CanonicalStoreData>(_input: StoreList<T>): Promise<StablePage<StoredEnvelope<T>>> {
      return Promise.reject(createRuntimeHostError("STORAGE_UNAVAILABLE"));
    },
    commit<T extends CanonicalStoreData>(_input: StoreCommit<T>): Promise<StoreCommitReceipt> {
      return Promise.reject(createRuntimeHostError("STORAGE_UNAVAILABLE"));
    },
  };
}

function controlledStore(input: Readonly<{
  commit?: (batch: AtomicBatchCommitInput<CanonicalStoreData>) => Promise<AtomicBatchCommitResult>;
  inspect?: (batch: AtomicBatchInspectInput) => Promise<AtomicBatchInspection>;
  descriptor?: "valid" | "missing" | "accessor";
  extraCompanionKey?: boolean;
}> = {}): HostController {
  const calls = { commit: 0, inspect: 0 };
  const companionShape: {
    commitBatch<T extends CanonicalStoreData>(batch: AtomicBatchCommitInput<T>): Promise<AtomicBatchCommitResult>;
    inspectBatch(batch: AtomicBatchInspectInput): Promise<AtomicBatchInspection>;
    extra?: () => void;
  } = {
    commitBatch<T extends CanonicalStoreData>(batch: AtomicBatchCommitInput<T>) {
      calls.commit += 1;
      return input.commit
        ? input.commit(batch as AtomicBatchCommitInput<CanonicalStoreData>)
        : Promise.resolve(committedResult(batch));
    },
    inspectBatch(batch: AtomicBatchInspectInput) {
      calls.inspect += 1;
      return input.inspect
        ? input.inspect(batch)
        : Promise.resolve(absentInspection(batch));
    },
  };
  if (input.extraCompanionKey === true) {
    companionShape.extra = () => undefined;
  }
  const companion = Object.freeze(companionShape) as AtomicBatchStorePort;
  const store = unsupportedStoreMethods() as AtomicStorePort;
  if (input.descriptor !== "missing") {
    if (input.descriptor === "accessor") {
      Object.defineProperty(store, ATOMIC_BATCH_STORE, {
        configurable: false,
        enumerable: false,
        get() {
          return companion;
        },
      });
    } else {
      Object.defineProperty(store, ATOMIC_BATCH_STORE, {
        configurable: false,
        enumerable: false,
        value: companion,
        writable: false,
      });
    }
  }
  return Object.freeze({ store: Object.freeze(store), calls });
}

function committedResult<T extends CanonicalStoreData>(
  input: AtomicBatchCommitInput<T>,
): AtomicBatchCommitResult {
  return Object.freeze({
    kind: "committed" as const,
    receipt: Object.freeze({
      schemaVersion: 1 as const,
      inputFingerprint: input.inputFingerprint,
      items: Object.freeze(input.items.map((item) => Object.freeze({
        ref: Object.freeze({
          kind: input.kind,
          id: item.id,
          revision: item.expectedRevision + 1,
        }),
        previousRevision: item.expectedRevision,
        revision: item.expectedRevision + 1,
        inputFingerprint: item.inputFingerprint,
        valueDigest: sha256Digest(input.codec.encode(item.value)),
      }))),
    }),
  });
}

function absentInspection(input: AtomicBatchInspectInput): AtomicBatchInspection {
  return Object.freeze({
    kind: "absent" as const,
    current: Object.freeze(input.items.map((item) => Object.freeze({
      id: item.id,
      fact: item.expectedRevision === 0
        ? Object.freeze({ kind: "absent" as const })
        : Object.freeze({
          kind: "live" as const,
          revision: item.expectedRevision,
          codecId: input.codecId,
          codecVersion: input.codecVersion,
          valueDigest: `sha256:${"a".repeat(64)}` as const,
        }),
    }))),
  });
}

function rawBatch(batch: AppDataAtomicHeaderBatchV1): {
  owner: { appId: string; ownerSubjectId: string };
  items: Array<{
    id: string;
    expectedRevision: number;
    value: AppDataRecordEnvelopeV1;
    inputFingerprint: string;
    idempotencyKey: string;
  }>;
} {
  return {
    owner: { appId: batch.owner.appId, ownerSubjectId: batch.owner.ownerSubjectId },
    items: batch.items.map((item) => ({
      id: item.id,
      expectedRevision: item.expectedRevision,
      value: item.value,
      inputFingerprint: item.inputFingerprint,
      idempotencyKey: item.idempotencyKey,
    })),
  };
}

type RawBatch = ReturnType<typeof rawBatch>;
type RawBatchItem = RawBatch["items"][number];

const MUTATION_SENSITIVE_VARIANTS = new Set([
  "owner_binding",
  "id_binding",
  "revision_binding",
  "quarantined",
  "live_secure",
  "tombstone_last_live",
]);

function acceptedOrdinaryFingerprint(owner: OwnerScope, item: Readonly<{
  id: string;
  expectedRevision: number;
  value: AppDataRecordEnvelopeV1;
}>): `sha256:${string}` {
  return computeAtomicCommitFingerprint(Object.freeze({
    owner,
    kind: APP_DATA_RECORD_KIND,
    id: item.id,
    expectedRevision: item.expectedRevision,
    value: item.value,
    codec: createAppDataRecordEnvelopeCodecV1(),
  }));
}

function withAcceptedOrdinaryFingerprint(owner: OwnerScope, item: RawBatchItem): RawBatchItem {
  return {
    ...item,
    inputFingerprint: acceptedOrdinaryFingerprint(owner, item),
  };
}

function acceptedReducedEnvelope(rowId: string): AppDataRecordEnvelopeV1 {
  const row = recordReducerFixture.rows.find((candidate) => candidate.id === rowId);
  if (!row) throw new Error(`missing record reducer fixture: ${rowId}`);
  const result = reduceAppDataRecordV1(row.input);
  if (result.status !== "ok") throw new Error(`record reducer fixture rejected: ${rowId}`);
  return result.value.next;
}

function singleEnvelopeBatch(
  envelope: AppDataRecordEnvelopeV1,
  expectedRevision: number,
  idempotencyKey: string,
): RawBatch {
  const owner = {
    appId: envelope.owner.appId,
    ownerSubjectId: envelope.owner.ownerSubjectId,
  };
  const item: RawBatchItem = {
    id: envelope.ref.id,
    expectedRevision,
    value: envelope,
    inputFingerprint: `sha256:${"0".repeat(64)}`,
    idempotencyKey,
  };
  return {
    owner,
    items: [withAcceptedOrdinaryFingerprint(owner, item)],
  };
}

function tombstoneRecordFingerprint(envelope: AppDataTombstoneRecordEnvelopeV1): `sha256:${string}` {
  return projectionFingerprint(RECORD_FINGERPRINT_PREFIX, {
    collectionRefBinding: computeRefBinding(
      envelope.collectionRef,
      "app-data-collection",
      "APP_DATA_RECORD_INVALID",
      "/collectionRef",
    ),
    createdAtMs: envelope.createdAtMs,
    definitionFingerprint: envelope.definitionFingerprint,
    envelopeSchemaVersion: 1,
    lastLiveFingerprint: envelope.lastLiveFingerprint,
    lastLiveRefBinding: computeRefBinding(
      envelope.lastLiveRef,
      "app-data-record",
      "APP_DATA_RECORD_INVALID",
      "/lastLiveRef",
    ),
    ownerDigest: computeOwnerDigest(envelope.owner, "APP_DATA_RECORD_INVALID", "/owner"),
    recordRefBinding: computeRefBinding(
      envelope.ref,
      "app-data-record",
      "APP_DATA_RECORD_INVALID",
      "/ref",
    ),
    recordSchemaVersion: envelope.recordSchemaVersion,
    state: "tombstone",
    updatedAtMs: envelope.updatedAtMs,
  }, "APP_DATA_RECORD_INVALID");
}

function tombstoneWithLastLiveRevisionDrift(
  envelope: AppDataTombstoneRecordEnvelopeV1,
): AppDataTombstoneRecordEnvelopeV1 {
  const draft = Object.freeze({
    ...envelope,
    lastLiveRef: Object.freeze({
      ...envelope.lastLiveRef,
      revision: envelope.lastLiveRef.revision + 1,
    }),
  });
  return Object.freeze({
    ...draft,
    recordFingerprint: tombstoneRecordFingerprint(draft),
  });
}

function expectOnlyAdapterGuardViolation(batch: RawBatch, variant: string): void {
  expect(batch.items.length).toBeGreaterThan(0);
  expect(new Set(batch.items.map((item) => item.id)).size).toBe(batch.items.length);
  expect(new Set(batch.items.map((item) => item.idempotencyKey)).size).toBe(1);

  const firstCollection = batch.items[0]!.value.collectionRef;
  for (const item of batch.items) {
    const validated = validateAppDataRecordEnvelopeV1(item.value);
    expect(validated.status, `${variant}: canonical envelope`).toBe("ok");
    expect(item.inputFingerprint, `${variant}: accepted ordinary fingerprint`).toBe(
      acceptedOrdinaryFingerprint(batch.owner, item),
    );
    expect(item.value.collectionRef, `${variant}: one collection`).toEqual(firstCollection);

    const ownerMatches = item.value.owner.appId === batch.owner.appId
      && item.value.owner.ownerSubjectId === batch.owner.ownerSubjectId;
    if (variant !== "owner_binding") expect(ownerMatches, `${variant}: owner relation`).toBe(true);
    if (variant !== "id_binding") expect(item.value.ref.id, `${variant}: id relation`).toBe(item.id);
    if (variant !== "revision_binding") {
      expect(item.value.ref.revision, `${variant}: next revision relation`).toBe(item.expectedRevision + 1);
    }
    if (variant !== "quarantined") {
      expect(["live", "tombstone"], `${variant}: metadata-only state`).toContain(item.value.state);
    }
    if (item.value.state === "live" && variant !== "live_secure") {
      expect(item.value.secureBody, `${variant}: metadata-only live`).toEqual({ presence: "absent" });
    }
    if (item.value.state === "tombstone") {
      expect(item.value.lastLiveRef.id, `${variant}: tombstone id relation`).toBe(item.id);
      if (variant !== "tombstone_last_live") {
        expect(item.value.lastLiveRef.revision, `${variant}: tombstone revision relation`)
          .toBe(item.expectedRevision);
      }
    }
  }

  const first = batch.items[0]!;
  if (variant === "owner_binding") {
    expect(first.value.owner).not.toEqual(batch.owner);
  } else if (variant === "id_binding") {
    expect(first.value.ref.id).not.toBe(first.id);
  } else if (variant === "revision_binding") {
    expect(first.value.ref.revision).not.toBe(first.expectedRevision + 1);
  } else if (variant === "quarantined") {
    expect(first.value.state).toBe("quarantined");
  } else if (variant === "live_secure") {
    expect(first.value.state === "live" ? first.value.secureBody.presence : undefined).toBe("present");
  } else if (variant === "tombstone_last_live") {
    expect(first.value.state === "tombstone" ? first.value.lastLiveRef.revision : undefined)
      .not.toBe(first.expectedRevision);
  }
}

describe("FX-ITEM-27-037 fixture", () => {
  test("has a closed literal catalog with every required behavior group", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-037");
    expect(new Set(fixture.cases.map((row) => row.id)).size).toBe(fixture.cases.length);
    expect(new Set(fixture.cases.map((row) => row.group))).toEqual(new Set([
      "commit",
      "factory",
      "unavailable",
      "input",
      "commit_result",
      "inspect",
      "recovery",
      "redaction",
    ]));
    expect(JSON.stringify(fixture)).not.toContain("UNCOMPUTED");
  });
});

describe("host manifest and hidden companion capture", () => {
  for (const row of cases("factory")) {
    test(row.id, async () => {
      const { manifest } = await readyMemoryHost([
        "clock.monotonic@1",
        "storage.atomic-batch@1",
      ]);
      let rawManifest: unknown = manifest;
      let controller = controlledStore();
      if (row.variant === "manifest_invalid") {
        rawManifest = { ...manifest, extra: true };
      } else if (row.variant === "protocol_incompatible") {
        rawManifest = { ...manifest, protocol: { major: 2, minor: 0 } };
      } else if (row.variant === "command_missing") {
        rawManifest = {
          ...manifest,
          capabilities: manifest.capabilities.map((capability) => (
            capability.id === "storage.atomic-batch@1"
              ? { ...capability, commandIds: [] }
              : capability
          )),
        };
      } else if (row.variant === "descriptor_missing") {
        controller = controlledStore({ descriptor: "missing" });
      } else if (row.variant === "companion_extra") {
        controller = controlledStore({ extraCompanionKey: true });
      } else if (row.variant === "descriptor_accessor") {
        controller = controlledStore({ descriptor: "accessor" });
      }
      expect(() => createHostAppDataAtomicHeaderAdapterV1({
        store: controller.store,
        hostManifest: rawManifest as HostCapabilityManifest,
      }), row.id).toThrowError(expect.objectContaining({
        code: row.expected,
        message: row.expected,
        stack: undefined,
      }));
      expect(controller.calls).toEqual({ commit: 0, inspect: 0 });
    });
  }

  test("captures and binds the exact companion once", async () => {
    const { manifest } = await readyMemoryHost(["clock.monotonic@1", "storage.atomic-batch@1"]);
    const controller = controlledStore();
    const adapter = createHostAppDataAtomicHeaderAdapterV1({
      store: controller.store,
      hostManifest: manifest,
    });
    expect(Object.isFrozen(adapter)).toBe(true);
    expect(Object.keys(adapter)).toEqual(["commitPort", "inspectAtomic"]);
    expect(Object.isFrozen(adapter.commitPort)).toBe(true);
    expect(adapter.commitPort.capability).toBe("available");
  });
});

describe("unavailable capability is manifest-only and never probes input or symbol", () => {
  for (const row of cases("unavailable")) {
    test(row.id, async () => {
      const { manifest } = await readyMemoryHost(["clock.monotonic@1"]);
      const controller = controlledStore();
      let symbolReads = 0;
      const store = new Proxy(controller.store, {
        getOwnPropertyDescriptor(target, property) {
          if (property === ATOMIC_BATCH_STORE) {
            symbolReads += 1;
            throw new Error("hidden-symbol-secret");
          }
          return Reflect.getOwnPropertyDescriptor(target, property);
        },
      });
      const adapter = createHostAppDataAtomicHeaderAdapterV1({ store, hostManifest: manifest });
      expect(adapter.commitPort.capability).toBe("unavailable");
      let inputReads = 0;
      const unreadable = Object.defineProperty({}, "owner", {
        enumerable: true,
        get() {
          inputReads += 1;
          throw new Error("owner-secret");
        },
      }) as AppDataAtomicHeaderBatchV1;
      if (row.variant === "direct_commit") {
        const first = adapter.commitPort.commitAtomic(unreadable).catch((error: unknown) => error);
        const second = adapter.commitPort.commitAtomic(unreadable).catch((error: unknown) => error);
        const [firstError, secondError] = await Promise.all([first, second]);
        expect(firstError).toMatchObject({ code: row.expected, message: row.expected, stack: undefined });
        expect(secondError).toMatchObject({ code: row.expected, message: row.expected, stack: undefined });
        expect(firstError).not.toBe(secondError);
      } else if (row.variant === "direct_inspect") {
        const first = await adapter.inspectAtomic(unreadable);
        const second = await adapter.inspectAtomic(unreadable);
        expect(first).toEqual({ status: row.expected });
        expect(second).toEqual({ status: row.expected });
        expect(first).not.toBe(second);
      } else {
        const env = createApplicationEnvironment({ atomicBatch: adapter.commitPort });
        await registerReady(env);
        const result = await env.batch.commit(createsInput(
          env.collectionId,
          "idem.unavailable.service",
          ["note-01", "note-02"],
        ));
        expect(result.status).toBe("error");
        expect(result.status === "error" ? result.error.code : undefined).toBe(row.expected);
      }
      expect(inputReads).toBe(0);
      expect(symbolReads).toBe(0);
      expect(controller.calls).toEqual({ commit: 0, inspect: 0 });
    });
  }
});

describe("closed AppData snapshot and metadata bindings", () => {
  for (const row of cases("input")) {
    test(row.id, async () => {
      const [live, tombstone, otherCollection] = await Promise.all([
        captureBatch({ idempotencyKey: "idem.input.live" }),
        captureBatch({ idempotencyKey: "idem.input.tomb", tombstone: true }),
        captureBatch({
          collectionId: "tasks.v1",
          idempotencyKey: "idem.input.live",
        }),
      ]);
      const raw = rawBatch(row.variant === "tombstone_last_live" ? tombstone : live);
      let candidate: unknown = raw;
      if (row.variant === "empty") {
        candidate = { ...raw, items: [] };
      } else if (row.variant === "sparse") {
        const sparse = new Array<unknown>(2);
        sparse[0] = raw.items[0];
        candidate = { ...raw, items: sparse };
      } else if (row.variant === "over_limit") {
        candidate = { ...raw, items: Array.from({ length: 101 }, () => ({ ...raw.items[0] })) };
      } else if (row.variant === "duplicate_id") {
        raw.items[1] = { ...raw.items[1]!, id: raw.items[0]!.id };
      } else if (row.variant === "different_keys") {
        raw.items[1] = { ...raw.items[1]!, idempotencyKey: "idem.input.other" };
      } else if (row.variant === "fingerprint") {
        raw.items[0] = { ...raw.items[0]!, inputFingerprint: `sha256:${"0".repeat(64)}` };
      } else if (row.variant === "owner_binding") {
        const owner = { ...OTHER_OWNER };
        candidate = {
          owner,
          items: raw.items.map((item) => withAcceptedOrdinaryFingerprint(owner, item)),
        };
      } else if (row.variant === "id_binding") {
        raw.items[0] = withAcceptedOrdinaryFingerprint(raw.owner, {
          ...raw.items[0]!,
          id: "record.other.01",
        });
      } else if (row.variant === "revision_binding") {
        raw.items[0] = withAcceptedOrdinaryFingerprint(raw.owner, {
          ...raw.items[0]!,
          expectedRevision: raw.items[0]!.expectedRevision + 1,
        });
      } else if (row.variant === "collection_binding") {
        raw.items[1] = { ...rawBatch(otherCollection).items[0]!, idempotencyKey: raw.items[0]!.idempotencyKey };
      } else if (row.variant === "quarantined") {
        candidate = singleEnvelopeBatch(
          acceptedReducedEnvelope("REC-04-quarantine-rev2"),
          1,
          "idem.input.quarantined",
        );
      } else if (row.variant === "live_secure") {
        candidate = singleEnvelopeBatch(
          acceptedReducedEnvelope("REC-06-create-secure-rev1"),
          0,
          "idem.input.live-secure",
        );
      } else if (row.variant === "tombstone_last_live") {
        const envelope = raw.items[0]!.value;
        if (envelope.state !== "tombstone") throw new Error("expected tombstone envelope");
        raw.items[0] = withAcceptedOrdinaryFingerprint(raw.owner, {
          ...raw.items[0]!,
          value: tombstoneWithLastLiveRevisionDrift(envelope),
        });
      }
      if (MUTATION_SENSITIVE_VARIANTS.has(row.variant)) {
        expectOnlyAdapterGuardViolation(candidate as RawBatch, row.variant);
      }
      const { manifest } = await readyMemoryHost(["clock.monotonic@1", "storage.atomic-batch@1"]);
      const controller = controlledStore();
      const adapter = createHostAppDataAtomicHeaderAdapterV1({
        store: controller.store,
        hostManifest: manifest,
      });
      await expect(adapter.commitPort.commitAtomic(candidate as AppDataAtomicHeaderBatchV1), row.id)
        .rejects.toMatchObject({ code: row.expected, message: row.expected, stack: undefined });
      expect(controller.calls).toEqual({ commit: 0, inspect: 0 });
    });
  }
});

describe("commit projection and error isolation", () => {
  for (const row of [...cases("commit"), ...cases("commit_result")]) {
    test(row.id, async () => {
      const batch = await captureBatch({
        idempotencyKey: `idem.${row.id}`,
        tombstone: row.variant === "committed_tombstone",
      });
      let getterReads = 0;
      const controller = controlledStore({
        async commit(input) {
          if (row.variant === "conflict") {
            return Object.freeze({
              kind: "revision_conflict",
              id: input.items[0]!.id,
              currentRevision: input.items[0]!.expectedRevision + 1,
            });
          }
          if (row.variant === "transport") {
            throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE", { causeRef: "host.raw.secret" });
          }
          if (row.variant === "matching_conflict") {
            return Object.freeze({
              kind: "revision_conflict",
              id: input.items[0]!.id,
              currentRevision: input.items[0]!.expectedRevision,
            });
          }
          if (row.variant === "tainted_idempotency") {
            throw Object.freeze({
              code: "IDEMPOTENCY_CONFLICT",
              owner: OWNER,
              metadata: "private-body",
              path: "/Users/private/database.sqlite",
              sql: "select secret from private",
              cause: new Error("host-raw-cause"),
            });
          }
          if (row.variant === "getter_code") {
            const error = {};
            Object.defineProperty(error, "code", {
              enumerable: true,
              get() {
                getterReads += 1;
                return "IDEMPOTENCY_CONFLICT";
              },
            });
            throw error;
          }
          const committed = committedResult(input);
          if (row.variant === "malformed_receipt" && committed.kind === "committed") {
            return {
              kind: "committed",
              receipt: { ...committed.receipt, rawSql: "secret" },
            } as unknown as AtomicBatchCommitResult;
          }
          return committed;
        },
        async inspect(_input) {
          throw new Error("commit must not inspect");
        },
      });
      const { manifest } = await readyMemoryHost(["clock.monotonic@1", "storage.atomic-batch@1"]);
      const adapter = createHostAppDataAtomicHeaderAdapterV1({
        store: controller.store,
        hostManifest: manifest,
      });
      if (row.expected === "IDEMPOTENCY_CONFLICT") {
        let thrown: unknown;
        try {
          await adapter.commitPort.commitAtomic(batch);
        } catch (error) {
          thrown = error;
        }
        expect(thrown).toMatchObject({
          code: row.expected,
          message: row.expected,
          retry: "never",
          recovery: "fix_input",
          stack: undefined,
        });
        expect(Object.keys(thrown as object)).toEqual(["code", "retry", "recovery"]);
        expect(JSON.stringify(thrown)).not.toMatch(/private|database|sql|cause|owner|metadata/i);
      } else {
        const result = await adapter.commitPort.commitAtomic(batch);
        expect(result.status).toBe(row.expected);
        expect(Object.isFrozen(result)).toBe(true);
        if (result.status === "ok") {
          expect(result.items).toHaveLength(2);
          expect(Object.isFrozen(result.items)).toBe(true);
          expect(result.items.every((receipt) => (
            Object.isFrozen(receipt) && Object.isFrozen(receipt.ref)
          ))).toBe(true);
        }
      }
      expect(controller.calls).toEqual({ commit: 1, inspect: 0 });
      expect(getterReads).toBe(0);
    });
  }
});

describe("explicit read-only inspection", () => {
  for (const row of cases("inspect")) {
    test(row.id, async () => {
      const batch = await captureBatch({
        idempotencyKey: `idem.${row.id}`,
        tombstone: row.variant === "prestate_live" || row.variant === "tombstone",
      });
      const controller = controlledStore({
        async inspect(input) {
          if (row.variant === "reject") {
            throw createRuntimeHostError("STORAGE_CORRUPT", { causeRef: "host.raw.secret" });
          }
          if (row.variant === "committed" || row.variant === "bad_receipt") {
            const committed = committedResult({
              owner: input.owner,
              kind: input.kind,
              codec: Object.freeze({
                codecId: input.codecId,
                codecVersion: input.codecVersion,
                encode(_value: Readonly<CanonicalStoreData>) {
                  return new Uint8Array();
                },
                decode(_bytes: Uint8Array): Readonly<CanonicalStoreData> {
                  return Object.freeze({});
                },
              }),
              items: input.items.map((item) => Object.freeze({
                id: item.id,
                expectedRevision: item.expectedRevision,
                value: Object.freeze({}),
                inputFingerprint: item.inputFingerprint,
              })),
              idempotencyKey: input.idempotencyKey,
              inputFingerprint: input.inputFingerprint,
            });
            if (committed.kind !== "committed") throw new Error("expected committed");
            const receipt = {
              ...committed.receipt,
              items: committed.receipt.items.map((item, index) => ({
                ...item,
                valueDigest: input.items[index]!.valueDigest,
              })),
            };
            if (row.variant === "bad_receipt") {
              receipt.items[0] = { ...receipt.items[0]!, revision: receipt.items[0]!.revision + 1 };
            }
            return { kind: "committed", receipt } as AtomicBatchInspection;
          }
          if (row.variant === "conflict") {
            return Object.freeze({ kind: "conflict" });
          }
          const absent = absentInspection(input);
          if (absent.kind !== "absent") throw new Error("expected absent");
          const current = absent.current.map((entry) => ({ id: entry.id, fact: entry.fact }));
          if (row.variant === "wrong_count") {
            current.pop();
          } else if (row.variant === "wrong_order") {
            current.reverse();
          } else if (row.variant === "wrong_id") {
            current[0] = { ...current[0]!, id: "record.wrong.01" };
          } else if (row.variant === "wrong_prestate") {
            current[0] = {
              ...current[0]!,
              fact: {
                kind: "live",
                revision: 1,
                codecId: input.codecId,
                codecVersion: input.codecVersion,
                valueDigest: `sha256:${"a".repeat(64)}`,
              },
            };
          } else if (row.variant === "tombstone") {
            current[0] = {
              ...current[0]!,
              fact: {
                kind: "tombstone",
                revision: input.items[0]!.expectedRevision,
                codecId: input.codecId,
                codecVersion: input.codecVersion,
              },
            };
          }
          return { kind: "absent", current } as AtomicBatchInspection;
        },
      });
      const { manifest } = await readyMemoryHost(["clock.monotonic@1", "storage.atomic-batch@1"]);
      const adapter = createHostAppDataAtomicHeaderAdapterV1({
        store: controller.store,
        hostManifest: manifest,
      });
      const result = await adapter.inspectAtomic(batch);
      expect(result.status).toBe(row.expected);
      expect(Object.isFrozen(result)).toBe(true);
      if (result.status === "committed") {
        expect(Object.isFrozen(result.items)).toBe(true);
      }
      expect(controller.calls).toEqual({ commit: 0, inspect: 1 });
    });
  }
});

describe("real MemoryHost replay, recovery and concurrency", () => {
  for (const row of cases("recovery")) {
    test(row.id, async () => {
      const firstBatch = await captureBatch({
        idempotencyKey: row.variant === "different_key_concurrency" ? "idem.concurrent.a" : "idem.recovery.same",
        labels: ["alpha", "beta"],
      });
      const secondBatch = row.variant === "same_key_different_input"
        ? await captureBatch({
          idempotencyKey: "idem.recovery.same",
          labels: ["changed-alpha", "changed-beta"],
        })
        : {
          ...rawBatch(firstBatch),
          items: rawBatch(firstBatch).items.map((item) => ({
            ...item,
            idempotencyKey: "idem.concurrent.b",
          })),
        } as AppDataAtomicHeaderBatchV1;
      const { host, manifest } = await readyMemoryHost([
        "clock.monotonic@1",
        "storage.atomic-batch@1",
        "storage.atomic@1",
      ]);
      const firstAdapter = createHostAppDataAtomicHeaderAdapterV1({
        store: host.atomicStore,
        hostManifest: manifest,
      });
      if (row.variant === "same_key_replay") {
        const committed = await firstAdapter.commitPort.commitAtomic(firstBatch);
        const replay = await firstAdapter.commitPort.commitAtomic(firstBatch);
        expect(committed).toEqual(replay);
        expect(committed.status).toBe(row.expected);
        expect((await firstAdapter.inspectAtomic(firstBatch)).status).toBe("committed");
      } else if (row.variant === "same_key_different_input") {
        expect((await firstAdapter.commitPort.commitAtomic(firstBatch)).status).toBe("ok");
        await expect(firstAdapter.commitPort.commitAtomic(secondBatch))
          .rejects.toMatchObject({ code: row.expected, stack: undefined });
        expect((await firstAdapter.inspectAtomic(secondBatch)).status).toBe("conflict");
      } else if (row.variant === "new_adapter_replay") {
        const committed = await firstAdapter.commitPort.commitAtomic(firstBatch);
        const restarted = createHostAppDataAtomicHeaderAdapterV1({
          store: host.atomicStore,
          hostManifest: manifest,
        });
        const replay = await restarted.commitPort.commitAtomic(firstBatch);
        expect(replay).toEqual(committed);
        expect(replay.status).toBe(row.expected);
      } else {
        const results = await Promise.all([
          firstAdapter.commitPort.commitAtomic(firstBatch),
          firstAdapter.commitPort.commitAtomic(secondBatch),
        ]);
        expect(results.map((result) => result.status).sort()).toEqual(["conflict", "ok"]);
        const codec = createAppDataRecordEnvelopeCodecV1();
        for (const item of firstBatch.items) {
          const stored = await host.atomicStore.get({
            owner: OWNER,
            kind: APP_DATA_RECORD_KIND,
            id: item.id,
            codec,
          });
          expect(stored?.ref.revision).toBe(1);
        }
      }
    });
  }
});

describe("real application consumer and redaction", () => {
  test("createAppDataBatchService consumes adapter.commitPort against MemoryHost", async () => {
    const { host, manifest } = await readyMemoryHost([
      "clock.monotonic@1",
      "storage.atomic-batch@1",
      "storage.atomic@1",
    ]);
    const adapter = createHostAppDataAtomicHeaderAdapterV1({
      store: host.atomicStore,
      hostManifest: manifest,
    });
    const collections = createAppDataCollectionRegistryService({
      owner: OWNER,
      runtimeInstanceId: RUNTIME_ID,
      store: host.atomicStore,
      clock: host.clock,
      attachments: createAttachments(),
    });
    expect((await collections.register(registerInput("notes.v1"))).status).toBe("ok");
    const service = createAppDataBatchService({
      owner: OWNER,
      runtimeInstanceId: RUNTIME_ID,
      store: host.atomicStore,
      clock: host.clock,
      collections,
      atomicBatch: adapter.commitPort,
    });
    const result = await service.commit(createsInput(
      "notes.v1",
      "idem.real-service.01",
      ["real-note-01", "real-note-02"],
    ));
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.value.records.map((record) => record.revision)).toEqual([1, 1]);
    }
  });

  for (const row of cases("redaction")) {
    test(row.id, async () => {
      const batch = await captureBatch({ idempotencyKey: "idem.redaction.01" });
      const rawError = Object.freeze({
        code: "STORAGE_UNAVAILABLE",
        owner: OWNER,
        metadata: "private body",
        path: "/Users/private/app.db",
        sql: "select secret from records",
        cause: "HOST RAW CAUSE",
      });
      const controller = controlledStore({
        async commit(_input) {
          throw rawError;
        },
      });
      const { manifest } = await readyMemoryHost(["clock.monotonic@1", "storage.atomic-batch@1"]);
      const adapter = createHostAppDataAtomicHeaderAdapterV1({
        store: controller.store,
        hostManifest: manifest,
      });
      const result = await adapter.commitPort.commitAtomic(batch);
      expect(result).toEqual({ status: row.expected });
      expect(JSON.stringify(result)).not.toMatch(/owner|metadata|private|path|sql|cause|raw/i);
      expect(controller.calls).toEqual({ commit: 1, inspect: 0 });
    });
  }
});
