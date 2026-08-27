import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { createExecutableAttachmentRegistry } from "../../src/admin/core/application/attachment-registry.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../src/testing/virtual-clock.js";
import type { AppDataCollectionRegisterInputV1 } from "../../src/app-data/adapters/collection-registry-service.js";
import { createAppDataApplicationModule } from "../../src/app-data/adapters/app-data-application-module.js";
import { createMemoryAppDataCommitPort } from "../../src/app-data/adapters/memory-app-data-commit-port.js";

type FixtureCase = Readonly<{
  id: string;
  op: "commitRecord" | "commitBatch" | "scan" | "quarantine" | "commit-record-extra";
  given: "ready-def01" | "ready-def01-live";
  expected: Readonly<{
    status: "ok" | "error";
    state?: "live";
    hostAdapter?: "unavailable";
    mutationCount?: number;
    healthyCount?: number;
    code?: string;
    observeState?: "live";
  }>;
}>;

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-031";
  readonly cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "CAS-01-commit-record-create",
  "CAS-02-commit-batch",
  "CAS-03-scan-healthy",
  "NEG-01-quarantine-healthy",
  "NEG-02-extra-commit-record",
] as const;

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/memory-commit-port-v1.json", "utf8"),
) as FixtureFile;

const OWNER = Object.freeze({ appId: "app.item27.fx", ownerSubjectId: "owner.item27.fx.001" });
const RUNTIME_ID = "runtime.item27.fx.001";
const CLOCK_SEED = "sha256:d9e72dbe18191cb71cec7bbb6c5468091d1eb190245820554bd2a6f41879a40a" as const;
const STORE_EPOCH = "sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193" as const;
const REF1 = Object.freeze({ kind: "app-data-collection" as const, id: "notes.v1", revision: 1 });
const REC_ID = "rec.note.01";
const VALIDATOR = Object.freeze({
  key: "appdata.validator.v1",
  version: "1.0.0",
  fingerprint: "sha256:08b9377c87d4a685f32be2467b259b5734fef3860cf1825b4ef0a56c3cc36adb",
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

function def01Register(): AppDataCollectionRegisterInputV1 {
  return {
    collectionId: "notes.v1",
    recordSchemaVersion: 1,
    migrationBaseSchemaVersion: 1,
    dataClass: "metadata",
    metadataSchema: cloneData(RAW_SCHEMA_OBJECT),
    secureBodySchema: { presence: "absent" },
    validator: VALIDATOR,
    migrationChain: [],
    limits: {
      maxMetadataBytes: 4096,
      maxSecureBodyBytes: 1024,
      maxBatchMutations: 10,
      maxPageSize: 50,
    },
    retention: { kind: "until_explicit_purge" },
    quarantinePolicy: "allow_healthy_records",
    idempotencyKey: "idem.reg.01",
    validatorCallback: Object.freeze({}),
  } as AppDataCollectionRegisterInputV1;
}

function createEnv() {
  const module = createAppDataApplicationModule({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store: createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH }),
    clock: createVirtualClock({
      schemaVersion: 1,
      seed: CLOCK_SEED,
      wallTimeMs: 1_700_000_000_000,
      monotonicMs: 1_700_000_000_000,
    }),
    attachments: createExecutableAttachmentRegistry({ runtimeInstanceId: RUNTIME_ID }),
  });
  const port = createMemoryAppDataCommitPort({
    records: module.records,
    batches: module.batches,
    compatibility: module.compatibility,
  });
  return { module, port };
}

type Env = ReturnType<typeof createEnv>;

async function setupGiven(given: FixtureCase["given"]): Promise<Env> {
  const env = createEnv();
  const registered = await env.module.collections.register(def01Register());
  expect(registered.status).toBe("ok");
  if (given === "ready-def01-live") {
    const created = await env.port.commitRecord({
      kind: "create",
      collectionRef: REF1,
      recordId: REC_ID,
      metadata: { enabled: true, name: "note-01" },
      idempotencyKey: "idem.create.01",
    });
    expect(created.status).toBe("ok");
  }
  return env;
}

describe("FX-ITEM-27-031 memory commit port", () => {
  test("fixture header and closed 5-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-031");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  for (const current of fixture.cases) {
    test(current.id, async () => {
      const env = await setupGiven(current.given);
      expect(env.port.hostAdapter).toBe("unavailable");
      if (current.op === "commitRecord" || current.op === "commit-record-extra") {
        const result = await env.port.commitRecord(
          current.op === "commit-record-extra"
            ? {
              kind: "create",
              collectionRef: REF1,
              recordId: REC_ID,
              metadata: { enabled: true, name: "note-01" },
              idempotencyKey: "idem.create.extra",
              extra: true,
            } as never
            : {
              kind: "create",
              collectionRef: REF1,
              recordId: REC_ID,
              metadata: { enabled: true, name: "note-01" },
              idempotencyKey: "idem.create.01",
            },
        );
        expect(result.status, current.id).toBe(current.expected.status);
        if (result.status === "ok") {
          expect(result.value.envelope.state).toBe(current.expected.state);
          expect(env.port.hostAdapter).toBe(current.expected.hostAdapter);
        } else {
          expect(result.error.code).toBe(current.expected.code);
        }
        return;
      }
      if (current.op === "commitBatch") {
        const result = await env.port.commitBatch({
          collectionRef: REF1,
          idempotencyKey: "idem.batch.01",
          mutations: [{
            kind: "create",
            recordId: "rec.batch.01",
            metadata: { enabled: true, name: "note-02" },
          }],
        });
        expect(result.status, current.id).toBe("ok");
        if (result.status === "ok") {
          expect(result.value.mutationCount).toBe(current.expected.mutationCount);
        }
        return;
      }
      if (current.op === "scan") {
        const result = await env.port.scan({ collectionRef: REF1, limit: 50 });
        expect(result.status, current.id).toBe("ok");
        if (result.status === "ok") {
          expect(result.value.healthyCount).toBe(current.expected.healthyCount);
        }
        return;
      }
      const result = await env.port.quarantine({
        recordRef: { kind: "app-data-record", id: REC_ID, revision: 1 },
        expectedRevision: 1,
        idempotencyKey: "idem.iso.healthy",
      });
      expect(result.status, current.id).toBe("error");
      if (result.status !== "error") return;
      expect(result.error.code).toBe(current.expected.code);
      const got = await env.module.records.get({
        kind: "app-data-record",
        id: REC_ID,
        revision: 1,
      });
      expect(got.status).toBe("ok");
      if (got.status === "ok") {
        expect(got.value.state).toBe(current.expected.observeState);
      }
    });
  }
});

describe("WO-ITEM-27-008-A source", () => {
  test("memory port is a facade and does not invent Host", () => {
    const portSource = readFileSync(
      "packages/sdk/src/app-data/adapters/app-data-commit-port.ts",
      "utf8",
    );
    const adapterSource = readFileSync(
      "packages/sdk/src/app-data/adapters/memory-app-data-commit-port.ts",
      "utf8",
    );
    expect(adapterSource).toContain('hostAdapter: "unavailable"');
    expect(adapterSource).toContain("deps.compatibility.isolate");
    expect(adapterSource).not.toContain("app-data@1");
    expect(adapterSource).not.toContain("crates/");
    expect(portSource).not.toContain("AsyncIterable");
    expect(portSource).not.toContain("app-data@1");
  });
});
