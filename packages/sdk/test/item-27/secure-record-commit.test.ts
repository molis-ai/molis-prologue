import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { createExecutableAttachmentRegistry } from "../../src/admin/core/application/attachment-registry.js";
import { createRuntimeHostError } from "../../src/kernel/runtime-error.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import {
  createAppDataCollectionRegistryService,
  type AppDataCollectionRegisterInputV1,
} from "../../src/app-data/adapters/collection-registry-service.js";
import { createAppDataRecordService } from "../../src/app-data/adapters/app-data-service.js";
import { createAppDataSecureRecordCommitService } from "../../src/app-data/adapters/secure-record-commit-service.js";
import { APP_DATA_RECORD_KIND } from "../../src/app-data/core/ports/record-store-codec.js";
import type { AppDataCollectionCallbackV1 } from "../../src/app-data/adapters/admin-registration.js";
import {
  createMemoryHost,
  type CreateMemoryHostOptions,
  type MemoryHostCapabilityId,
} from "../../src/testing/memory-host.js";
import type {
  AtomicStorePort,
  CanonicalStoreData,
  SecureContentHostPort,
  StoreCommit,
  StoreCommitReceipt,
} from "../../src/host/contract.js";

const CASE_IDS = [
  "CAS-01-create-ref",
  "CAS-02-replace-ref",
  "CAS-03-purge-absent",
  "NEG-01-metadata-collection",
  "NEG-02-body-oversize",
  "NEG-03-no-secure",
  "NEG-04-extra-key",
  "REC-01-stage-then-header-crash",
  "REC-02-header-unknown",
  "CON-01-one-header",
] as const;
const OWNER = Object.freeze({ appId: "com.prologue.stage", ownerSubjectId: "owner:a" });
const RUNTIME_ID = "runtime.item27.secure.001";
const REF = Object.freeze({ kind: "app-data-collection" as const, id: "vault.v1", revision: 1 });
const META_REF = Object.freeze({ kind: "app-data-collection" as const, id: "notes.v1", revision: 1 });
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

function fixtureIds(): readonly string[] {
  const raw = JSON.parse(
    readFileSync("packages/sdk/test/item-27/fixtures/secure-record-commit-v1.json", "utf8"),
  ) as { schemaVersion: number; fixtureId: string; cases: readonly { id: string }[] };
  expect(raw).toMatchObject({ schemaVersion: 1, fixtureId: "FX-ITEM-27-010" });
  return raw.cases.map((row) => row.id);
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
          wallTimeMs: 1_700_000_002_000,
          monotonicMs: 1_700_000_002_000,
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

function registerInput(
  collectionId: string,
  dataClass: "secure_content" | "metadata",
): AppDataCollectionRegisterInputV1 {
  return {
    collectionId,
    recordSchemaVersion: 1,
    migrationBaseSchemaVersion: 1,
    dataClass,
    metadataSchema: RAW_SCHEMA,
    secureBodySchema: dataClass === "metadata"
      ? { presence: "absent" }
      : { presence: "present", schema: BODY_SCHEMA },
    validator: {
      key: "appdata.validator.v1",
      version: "1.0.0",
      fingerprint: "sha256:08b9377c87d4a685f32be2467b259b5734fef3860cf1825b4ef0a56c3cc36adb",
    },
    migrationChain: [],
    limits: {
      maxMetadataBytes: 4096,
      maxSecureBodyBytes: 32,
      maxBatchMutations: 10,
      maxPageSize: 50,
    },
    retention: { kind: "until_explicit_purge" },
    quarantinePolicy: "allow_healthy_records",
    idempotencyKey: `idem.reg.${collectionId}`,
    validatorCallback: Object.freeze({}),
  } as AppDataCollectionRegisterInputV1;
}

async function boot(secureContent?: SecureContentHostPort) {
  const host = createMemoryHost(hostOptions());
  await host.handshake(handshakeRequest());
  const store = createAtomicStoreKernel({
    cursorEpoch: "sha256:387d76373e29437fc158a720885a2025935bc3d8b80db06e8f961ed02c9e0193",
  });
  const attachments = createExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>({
    runtimeInstanceId: RUNTIME_ID,
  });
  const collections = createAppDataCollectionRegistryService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store,
    clock: host.clock,
    attachments,
  });
  const records = createAppDataRecordService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store,
    clock: host.clock,
    collections,
  });
  const secure = createAppDataSecureRecordCommitService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store,
    clock: host.clock,
    collections,
    secureContent: secureContent ?? host.secureContent,
  });
  return { host, store, collections, records, secure };
}

function body(n: number): Uint8Array {
  return TEXT.encode(JSON.stringify({ n }));
}

describe("WO-ITEM-27-004 secure record commit", () => {
  it("fixture lists the frozen ten cases", () => {
    expect(fixtureIds()).toEqual([...CASE_IDS]);
  });

  it("CAS-01/02/03 create replace purge without leaking plaintext", async () => {
    const env = await boot();
    expect((await env.collections.register(registerInput("vault.v1", "secure_content"))).status).toBe("ok");
    const created = await env.secure.create({
      collectionRef: REF,
      recordId: REC_ID,
      metadata: { name: "one" },
      secureBody: { plaintext: body(1) },
      idempotencyKey: "idem.create.secure",
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    expect(created.value.envelope.state).toBe("live");
    expect(created.value.envelope.ref.revision).toBe(1);
    if (created.value.envelope.state !== "live") return;
    expect(created.value.envelope.secureBody.presence).toBe("present");
    expect(JSON.stringify(created.value)).not.toContain("\"n\":1");
    const got = await env.records.get(created.value.envelope.ref);
    expect(got.status).toBe("ok");
    if (got.status === "ok") {
      expect(JSON.stringify(got.value)).not.toContain("\"n\":1");
    }
    const firstRef = created.value.envelope.state === "live"
      && created.value.envelope.secureBody.presence === "present"
      ? created.value.envelope.secureBody.ref
      : undefined;
    const replaced = await env.secure.replace({
      recordRef: created.value.envelope.ref,
      expectedRevision: 1,
      metadata: { name: "two" },
      secureBody: { plaintext: body(2) },
      idempotencyKey: "idem.replace.secure",
    });
    expect(replaced.status).toBe("ok");
    if (replaced.status !== "ok" || replaced.value.envelope.state !== "live") return;
    expect(replaced.value.envelope.ref.revision).toBe(2);
    expect(replaced.value.envelope.secureBody.presence).toBe("present");
    if (replaced.value.envelope.secureBody.presence === "present" && firstRef) {
      expect(replaced.value.envelope.secureBody.ref.id).not.toBe(firstRef.id);
    }
    const purged = await env.secure.purge({
      recordRef: replaced.value.envelope.ref,
      expectedRevision: 2,
      metadata: { name: "two" },
      idempotencyKey: "idem.purge.secure",
    });
    expect(purged.status).toBe("ok");
    if (purged.status !== "ok" || purged.value.envelope.state !== "live") return;
    expect(purged.value.envelope.secureBody).toEqual({ presence: "absent" });
  });

  it("NEG-01 metadata collection does not stage", async () => {
    const env = await boot();
    expect((await env.collections.register(registerInput("notes.v1", "metadata"))).status).toBe("ok");
    const result = await env.secure.create({
      collectionRef: META_REF,
      recordId: REC_ID,
      metadata: { name: "nope" },
      secureBody: { plaintext: body(1) },
      idempotencyKey: "idem.meta",
    });
    expect(result).toMatchObject({
      status: "error",
      error: { code: "APP_DATA_RECORD_INVALID", message: "APP_DATA_RECORD_INVALID" },
    });
    const listed = await env.host.secureContent.listUnpublished({ owner: OWNER, limit: 10 });
    expect(listed.refs).toEqual([]);
  });

  it("NEG-02 oversize body stages nothing", async () => {
    const env = await boot();
    expect((await env.collections.register(registerInput("vault.v1", "secure_content"))).status).toBe("ok");
    const result = await env.secure.create({
      collectionRef: REF,
      recordId: REC_ID,
      metadata: { name: "big" },
      secureBody: { plaintext: new Uint8Array(33) },
      idempotencyKey: "idem.big",
    });
    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.error.code).toBe("APP_DATA_RECORD_INVALID");
      expect(result.error.issue?.path).toBe("/secureBody");
    }
    expect((await env.host.secureContent.listUnpublished({ owner: OWNER, limit: 10 })).refs).toEqual([]);
  });

  it("NEG-03 missing SecureContent maps unavailable", async () => {
    const missing: SecureContentHostPort = {
      async provisionKeyScope() { throw createRuntimeHostError("HOST_COMMAND_MISSING"); },
      async write() { throw createRuntimeHostError("HOST_COMMAND_MISSING"); },
      async authorizeUse() { throw createRuntimeHostError("HOST_COMMAND_MISSING"); },
      async destroy() { throw createRuntimeHostError("HOST_COMMAND_MISSING"); },
      async beginStage() { throw createRuntimeHostError("HOST_COMMAND_MISSING"); },
      async inspectStage() { throw createRuntimeHostError("HOST_COMMAND_MISSING"); },
      async publish() { throw createRuntimeHostError("HOST_COMMAND_MISSING"); },
      async listUnpublished() { throw createRuntimeHostError("HOST_COMMAND_MISSING"); },
    };
    const env = await boot(missing);
    expect((await env.collections.register(registerInput("vault.v1", "secure_content"))).status).toBe("ok");
    const result = await env.secure.create({
      collectionRef: REF,
      recordId: REC_ID,
      metadata: { name: "x" },
      secureBody: { plaintext: body(1) },
      idempotencyKey: "idem.missing",
    });
    expect(result).toMatchObject({
      status: "error",
      error: { code: "APP_DATA_SECURE_CONTENT_UNAVAILABLE", message: "APP_DATA_SECURE_CONTENT_UNAVAILABLE" },
    });
    const got = await env.records.get({ kind: "app-data-record", id: REC_ID, revision: 1 });
    expect(got.status).toBe("error");
  });

  it("NEG-04 extra key is rejected before stage", async () => {
    const env = await boot();
    expect((await env.collections.register(registerInput("vault.v1", "secure_content"))).status).toBe("ok");
    const result = await env.secure.create({
      collectionRef: REF,
      recordId: REC_ID,
      metadata: { name: "x" },
      secureBody: { plaintext: body(1) },
      idempotencyKey: "idem.extra",
      note: true,
    } as never);
    expect(result.status).toBe("error");
    if (result.status === "error") expect(result.error.code).toBe("APP_DATA_RECORD_INVALID");
    expect((await env.host.secureContent.listUnpublished({ owner: OWNER, limit: 10 })).refs).toEqual([]);
  });

  it("REC-01 stage then header crash leaves orphan and old header", async () => {
    const env = await boot();
    expect((await env.collections.register(registerInput("vault.v1", "secure_content"))).status).toBe("ok");
    const inner = env.store;
    const broken: AtomicStorePort = Object.freeze({
      get: inner.get.bind(inner),
      list: inner.list.bind(inner),
      commit<T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> {
        if (input.kind === APP_DATA_RECORD_KIND) {
          throw createRuntimeHostError("STORAGE_CORRUPT");
        }
        return inner.commit(input);
      },
    });
    const attachments = createExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>({
      runtimeInstanceId: RUNTIME_ID,
    });
    const collections = createAppDataCollectionRegistryService({
      owner: OWNER,
      runtimeInstanceId: RUNTIME_ID,
      store: env.store,
      clock: env.host.clock,
      attachments,
    });
    const secure = createAppDataSecureRecordCommitService({
      owner: OWNER,
      runtimeInstanceId: RUNTIME_ID,
      store: broken,
      clock: env.host.clock,
      collections: env.collections,
      secureContent: env.host.secureContent,
    });
    void collections;
    const result = await secure.create({
      collectionRef: REF,
      recordId: REC_ID,
      metadata: { name: "crash" },
      secureBody: { plaintext: body(1) },
      idempotencyKey: "idem.crash",
    });
    expect(result).toMatchObject({
      status: "error",
      error: { code: "APP_DATA_RECONCILIATION_REQUIRED" },
    });
    const orphans = await env.host.secureContent.listUnpublished({ owner: OWNER, limit: 10 });
    expect(orphans.refs.length).toBe(1);
    const header = await env.records.get({ kind: "app-data-record", id: REC_ID, revision: 1 });
    expect(header.status).toBe("error");
  });

  it("REC-02 / CON-01 unknown header and single winner", async () => {
    const env = await boot();
    expect((await env.collections.register(registerInput("vault.v1", "secure_content"))).status).toBe("ok");
    const created = await env.secure.create({
      collectionRef: REF,
      recordId: REC_ID,
      metadata: { name: "base" },
      secureBody: { plaintext: body(1) },
      idempotencyKey: "idem.base",
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    let commits = 0;
    const inner = env.store;
    const counted: AtomicStorePort = Object.freeze({
      get: inner.get.bind(inner),
      list: inner.list.bind(inner),
      async commit<T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> {
        const receipt = await inner.commit(input);
        if (input.kind === APP_DATA_RECORD_KIND) commits += 1;
        return receipt;
      },
    });
    const first = createAppDataSecureRecordCommitService({
      owner: OWNER,
      runtimeInstanceId: RUNTIME_ID,
      store: counted,
      clock: env.host.clock,
      collections: env.collections,
      secureContent: env.host.secureContent,
    });
    const [left, right] = await Promise.all([
      first.replace({
        recordRef: created.value.envelope.ref,
        expectedRevision: 1,
        metadata: { name: "L" },
        secureBody: { plaintext: body(3) },
        idempotencyKey: "idem.L",
      }),
      first.replace({
        recordRef: created.value.envelope.ref,
        expectedRevision: 1,
        metadata: { name: "R" },
        secureBody: { plaintext: body(4) },
        idempotencyKey: "idem.R",
      }),
    ]);
    const statuses = [left.status, right.status];
    expect(statuses.filter((status) => status === "ok")).toHaveLength(1);
    expect(statuses.filter((status) => status === "error")).toHaveLength(1);
    const loser = left.status === "error" ? left : right;
    if (loser.status === "error") {
      expect(loser.error.code).toBe("APP_DATA_REVISION_CONFLICT");
    }
    expect(commits).toBeGreaterThanOrEqual(1);

    const exploding: AtomicStorePort = Object.freeze({
      get: inner.get.bind(inner),
      list: inner.list.bind(inner),
      async commit<T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt> {
        if (input.kind === APP_DATA_RECORD_KIND) {
          await inner.commit(input);
          throw createRuntimeHostError("STORAGE_CORRUPT");
        }
        return inner.commit(input);
      },
    });
    const recon = createAppDataSecureRecordCommitService({
      owner: OWNER,
      runtimeInstanceId: RUNTIME_ID,
      store: exploding,
      clock: env.host.clock,
      collections: env.collections,
      secureContent: env.host.secureContent,
    });
    const current = await env.records.get({ kind: "app-data-record", id: REC_ID, revision: 2 });
    expect(current.status).toBe("ok");
    if (current.status !== "ok") return;
    const unknown = await recon.replace({
      recordRef: current.value.ref,
      expectedRevision: current.value.ref.revision,
      metadata: { name: "u" },
      secureBody: { plaintext: body(9) },
      idempotencyKey: "idem.unknown",
    });
    expect(unknown).toMatchObject({
      status: "error",
      error: { code: "APP_DATA_RECONCILIATION_REQUIRED" },
    });
  });
});
