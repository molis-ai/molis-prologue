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
import {
  createMemoryHost,
  type CreateMemoryHostOptions,
  type MemoryHostCapabilityId,
} from "../../src/testing/memory-host.js";

type FixtureCase = Readonly<{
  id: string;
  given: "no-port" | "with-port-bumped" | "extra-dep" | "bad-port";
  expected: Readonly<{
    status: "ok" | "throw";
    keyCount?: number;
    recordSchemaVersion?: number;
    code?: string;
  }>;
}>;

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-27-030";
  readonly cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "CAS-01-six-keys",
  "CAS-02-secure-after-bump",
  "NEG-01-extra-dep",
  "NEG-02-bad-port",
] as const;
const SIX_KEYS = [
  "collections",
  "records",
  "batches",
  "compatibility",
  "portability",
  "migration",
] as const;
const SEVEN_KEYS = [...SIX_KEYS, "secure"] as const;
const OWNER = Object.freeze({ appId: "com.prologue.stage", ownerSubjectId: "owner:a" });
const RUNTIME_ID = "runtime.item27.secure.001";
const CLOCK0 = 1_700_000_000_000;
const CLOCK2 = 1_700_000_002_000;
const CLOCK3 = 1_700_000_003_000;
const CLOCK_SEED = "sha256:d9e72dbe18191cb71cec7bbb6c5468091d1eb190245820554bd2a6f41879a40a" as const;
const STORE_EPOCH = "sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193" as const;
const REF1 = Object.freeze({ kind: "app-data-collection" as const, id: "vault.v1", revision: 1 });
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
const RAW_SCHEMA = Object.freeze({
  type: "object",
  properties: Object.freeze({ name: Object.freeze({ type: "string", minLength: 1 }) }),
  required: Object.freeze(["name"]),
  additionalProperties: false,
});
const RAW_SCHEMA_V2 = Object.freeze({
  type: "object",
  properties: Object.freeze({
    name: Object.freeze({ type: "string", minLength: 1 }),
    migrated: Object.freeze({ type: "boolean", const: true }),
  }),
  required: Object.freeze(["name", "migrated"]),
  additionalProperties: false,
});
const BODY_SCHEMA = Object.freeze({
  type: "object",
  properties: Object.freeze({ n: Object.freeze({ type: "number" }) }),
  required: Object.freeze(["n"]),
  additionalProperties: false,
});

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/application-module-secure-v1.json", "utf8"),
) as FixtureFile;

function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function goodMigrator(input: Readonly<{ metadata: unknown }>): unknown {
  const metadata = input.metadata;
  if (typeof metadata !== "object" || metadata === null) return metadata;
  return { ...metadata, migrated: true };
}

function body(n: number): Uint8Array {
  return TEXT.encode(JSON.stringify({ n }));
}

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
          wallTimeMs: CLOCK2,
          monotonicMs: CLOCK2,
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

function baseDeps(): AppDataApplicationModuleDepsV1 {
  const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const clock = createVirtualClock({
    schemaVersion: 1,
    seed: CLOCK_SEED,
    wallTimeMs: CLOCK0,
    monotonicMs: CLOCK0,
  });
  const attachments = createExecutableAttachmentRegistry({ runtimeInstanceId: RUNTIME_ID });
  return Object.freeze({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store,
    clock,
    attachments,
  });
}

function def01Register(): AppDataCollectionRegisterInputV1 {
  return {
    collectionId: "vault.v1",
    recordSchemaVersion: 1,
    migrationBaseSchemaVersion: 1,
    dataClass: "secure_content",
    metadataSchema: cloneData(RAW_SCHEMA),
    secureBodySchema: { presence: "present", schema: cloneData(BODY_SCHEMA) },
    validator: VALIDATOR,
    migrationChain: [],
    limits: {
      maxMetadataBytes: 4096,
      maxSecureBodyBytes: 32,
      maxBatchMutations: 10,
      maxPageSize: 50,
    },
    retention: { kind: "until_explicit_purge" },
    quarantinePolicy: "allow_healthy_records",
    idempotencyKey: "idem.reg.vault",
    validatorCallback: Object.freeze({}),
  } as AppDataCollectionRegisterInputV1;
}

function v2Replacement(): Record<string, unknown> {
  return {
    recordSchemaVersion: 2,
    migrationBaseSchemaVersion: 1,
    dataClass: "secure_content",
    metadataSchema: cloneData(RAW_SCHEMA_V2),
    secureBodySchema: { presence: "present", schema: cloneData(BODY_SCHEMA) },
    validator: VALIDATOR,
    migrationChain: [{ fromSchemaVersion: 1, toSchemaVersion: 2, migrator: MIG_1_2 }],
    limits: {
      maxMetadataBytes: 4096,
      maxSecureBodyBytes: 32,
      maxBatchMutations: 10,
      maxPageSize: 50,
    },
    retention: { kind: "until_explicit_purge" },
    quarantinePolicy: "allow_healthy_records",
    validatorCallback: Object.freeze({}),
    migratorCallbacks: [goodMigrator],
  };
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

describe("FX-ITEM-27-030 application module optional secure", () => {
  test("fixture header and closed 4-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-27-030");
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
      if (current.given === "bad-port") {
        expect(throwCode(() => createAppDataApplicationModule({
          ...baseDeps(),
          secureContent: Object.freeze({}),
        } as AppDataApplicationModuleDepsV1))).toBe(current.expected.code);
        return;
      }
      if (current.given === "no-port") {
        const module = createAppDataApplicationModule(baseDeps());
        expect(Object.keys(module)).toEqual([...SIX_KEYS]);
        expect(Object.hasOwn(module, "secure")).toBe(false);
        expect(Object.keys(module).length).toBe(current.expected.keyCount);
        return;
      }
      const host = createMemoryHost(hostOptions());
      await host.handshake(handshakeRequest());
      const deps = baseDeps();
      const module = createAppDataApplicationModule({
        ...deps,
        secureContent: host.secureContent,
      });
      expect(Object.keys(module)).toEqual([...SEVEN_KEYS]);
      expect(Object.keys(module).length).toBe(current.expected.keyCount);
      expect(module.secure).toBeDefined();
      const registered = await module.collections.register(def01Register());
      expect(registered.status).toBe("ok");
      const bumped = await module.collections.update({
        collectionRef: REF1,
        expectedRevision: 1,
        replacement: v2Replacement(),
        idempotencyKey: "idem.upd.bump",
      });
      expect(bumped.status).toBe("ok");
      deps.clock.restart({ wallTimeMs: CLOCK3, monotonicMs: CLOCK3 });
      const created = await module.secure?.create({
        collectionRef: REF1,
        recordId: "rec.secret.01",
        metadata: { name: "one", migrated: true },
        secureBody: { plaintext: body(1) },
        idempotencyKey: "idem.create.after-bump",
      });
      expect(created?.status).toBe("ok");
      if (created?.status !== "ok" || created.value.envelope.state !== "live") return;
      expect(created.value.envelope.recordSchemaVersion).toBe(current.expected.recordSchemaVersion);
      expect(created.value.envelope.collectionRef.revision).toBe(2);
    });
  }
});

describe("WO-ITEM-27-009-C source", () => {
  test("module optionally wires secure and does not call write()", () => {
    const source = readFileSync(
      "packages/sdk/src/app-data/adapters/app-data-application-module.ts",
      "utf8",
    );
    expect(source).toContain("createAppDataSecureRecordCommitService");
    expect(source).toContain("secureContent");
    expect(source).not.toMatch(/secureContent\.write\(/);
    expect(source).not.toContain("app-data@1");
  });
});
