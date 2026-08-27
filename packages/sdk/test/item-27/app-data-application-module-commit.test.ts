import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { createExecutableAttachmentRegistry } from "../../src/admin/core/application/attachment-registry.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../src/testing/virtual-clock.js";
import type { AppDataCollectionRegisterInputV1 } from "../../src/app-data/adapters/collection-registry-service.js";
import {
  createAppDataApplicationModule,
  type AppDataApplicationModuleDepsV1,
} from "../../src/app-data/adapters/app-data-application-module.js";

type FixtureCase = Readonly<{
  id: string;
  given: "no-flag" | "memory-commit" | "bad-flag" | "extra-dep";
  expected: Readonly<{
    status: "ok" | "throw";
    keyCount?: number;
    hostAdapter?: "unavailable";
    code?: string;
  }>;
}>;

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-032";
  readonly cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "CAS-01-six-keys",
  "CAS-02-commit-create",
  "NEG-01-bad-flag",
  "NEG-02-extra-dep",
] as const;
const SIX_KEYS = [
  "collections",
  "records",
  "batches",
  "compatibility",
  "portability",
  "migration",
] as const;
const SEVEN_KEYS = [...SIX_KEYS, "commit"] as const;
const OWNER = Object.freeze({ appId: "app.item27.fx", ownerSubjectId: "owner.item27.fx.001" });
const RUNTIME_ID = "runtime.item27.fx.001";
const CLOCK_SEED = "sha256:d9e72dbe18191cb71cec7bbb6c5468091d1eb190245820554bd2a6f41879a40a" as const;
const STORE_EPOCH = "sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193" as const;
const REF1 = Object.freeze({ kind: "app-data-collection" as const, id: "notes.v1", revision: 1 });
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

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/application-module-commit-v1.json", "utf8"),
) as FixtureFile;

function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function baseDeps(): AppDataApplicationModuleDepsV1 {
  return Object.freeze({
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

function throwCode(run: () => unknown): string | undefined {
  try {
    run();
    return undefined;
  } catch (error) {
    if (typeof error === "object" && error !== null) {
      const code = Reflect.get(error, "code");
      return typeof code === "string" ? code : undefined;
    }
    return undefined;
  }
}

describe("FX-ITEM-27-032 application module optional commit", () => {
  test("fixture header and closed 4-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-032");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  for (const current of fixture.cases) {
    test(current.id, async () => {
      if (current.given === "extra-dep") {
        expect(throwCode(() => createAppDataApplicationModule({
          ...baseDeps(),
          extra: true,
        } as AppDataApplicationModuleDepsV1))).toBe(current.expected.code);
        return;
      }
      if (current.given === "bad-flag") {
        expect(throwCode(() => createAppDataApplicationModule({
          ...baseDeps(),
          memoryCommit: false,
        } as AppDataApplicationModuleDepsV1))).toBe(current.expected.code);
        return;
      }
      if (current.given === "no-flag") {
        const module = createAppDataApplicationModule(baseDeps());
        expect(Object.keys(module)).toEqual([...SIX_KEYS]);
        expect(Object.hasOwn(module, "commit")).toBe(false);
        expect(Object.keys(module).length).toBe(current.expected.keyCount);
        return;
      }
      const module = createAppDataApplicationModule({
        ...baseDeps(),
        memoryCommit: true,
      });
      expect(Object.keys(module)).toEqual([...SEVEN_KEYS]);
      expect(Object.keys(module).length).toBe(current.expected.keyCount);
      expect(module.commit?.hostAdapter).toBe(current.expected.hostAdapter);
      const registered = await module.collections.register(def01Register());
      expect(registered.status).toBe("ok");
      const created = await module.commit?.commitRecord({
        kind: "create",
        collectionRef: REF1,
        recordId: "rec.01",
        metadata: { enabled: true, name: "note-01" },
        idempotencyKey: "idem.create.01",
      });
      expect(created?.status).toBe("ok");
      if (created?.status === "ok") {
        expect(created.value.envelope.state).toBe("live");
      }
    });
  }
});

describe("WO-ITEM-27-009-D source", () => {
  test("module optionally wires memory commit and stays Host-free", () => {
    const source = readFileSync(
      "packages/sdk/src/app-data/adapters/app-data-application-module.ts",
      "utf8",
    );
    expect(source).toContain("createMemoryAppDataCommitPort");
    expect(source).toContain("memoryCommit");
    expect(source).not.toContain("app-data@1");
    expect(source).not.toContain("SecureContent");
  });
});
