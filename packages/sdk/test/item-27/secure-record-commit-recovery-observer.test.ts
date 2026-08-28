import { describe, expect, it } from "vitest";

import { createExecutableAttachmentRegistry } from "../../src/admin/core/index.js";
import type { AppDataCollectionCallbackV1 } from "../../src/app-data/adapters/admin-registration.js";
import { createAppDataCollectionRegistryService } from "../../src/app-data/adapters/collection-registry-service.js";
import {
  createAppDataSecureRecordCommitService,
  type AppDataSecureCommitLifecycleEventV1,
} from "../../src/app-data/adapters/secure-record-commit-service.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createMemoryHost, type MemoryHostCapabilityId } from "../../src/testing/memory-host.js";
import type { SecureContentHostPort } from "../../src/host/contract.js";
import { sha256Digest } from "../../src/kernel/sha256.js";

const OWNER = Object.freeze({ appId: "app.observer", ownerSubjectId: "owner:observer" });
const CAPABILITIES = Object.freeze([
  "clock.monotonic@1",
  "secure-content-stage@1",
  "secure-content@1",
  "storage.atomic@1",
  "storage.journal@1",
  "storage.lease@1",
  "storage.schema-migration@1",
] as const satisfies readonly MemoryHostCapabilityId[]);
const RUNTIME_ID = "runtime.observer.001";

async function boot(
  observer?: { observe(event: AppDataSecureCommitLifecycleEventV1): Promise<void> },
  wrapSecureContent?: (port: SecureContentHostPort) => SecureContentHostPort,
) {
  const clock = Object.freeze({ now: () => Object.freeze({ wallTimeMs: 10_000, monotonicMs: 5_000, clockFingerprint: "observer-clock" }) });
  const host = createMemoryHost(Object.freeze({
    schemaVersion: 1 as const,
    seed: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
    ownerSubjectId: OWNER.ownerSubjectId,
    platform: "linux" as const,
    capabilities: CAPABILITIES,
    secureContentMode: "opaque_test_vault" as const,
    clock,
  }));
  await host.handshake(Object.freeze({
    clientProtocol: Object.freeze({ min: Object.freeze({ major: 1, minor: 0 }), max: Object.freeze({ major: 1, minor: 0 }) }),
    app: Object.freeze({ appId: OWNER.appId, appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    requiredCapabilities: CAPABILITIES.map((id) => Object.freeze({ id, minMajor: 1, minMinor: 0, required: true })),
    optionalCapabilities: Object.freeze([]),
  }));
  const store = createAtomicStoreKernel({ cursorEpoch: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" });
  const collections = createAppDataCollectionRegistryService({
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store,
    clock,
    attachments: createExecutableAttachmentRegistry<"app-data-collection", AppDataCollectionCallbackV1>({ runtimeInstanceId: RUNTIME_ID }),
  });
  const registered = await collections.register({
    collectionId: "vault.v1",
    recordSchemaVersion: 1,
    migrationBaseSchemaVersion: 1,
    dataClass: "secure_content",
    metadataSchema: Object.freeze({
      type: "object",
      properties: Object.freeze({ name: Object.freeze({ type: "string" }) }),
      required: Object.freeze(["name"]),
      additionalProperties: false,
    }),
    secureBodySchema: Object.freeze({
      presence: "present",
      schema: Object.freeze({
        type: "object",
        properties: Object.freeze({ n: Object.freeze({ type: "number" }) }),
        required: Object.freeze(["n"]),
        additionalProperties: false,
      }),
    }),
    validator: Object.freeze({
      key: "appdata.validator.v1",
      version: "1.0.0",
      fingerprint: "sha256:08b9377c87d4a685f32be2467b259b5734fef3860cf1825b4ef0a56c3cc36adb",
    }),
    migrationChain: Object.freeze([]),
    limits: Object.freeze({ maxMetadataBytes: 4096, maxSecureBodyBytes: 1024, maxBatchMutations: 10, maxPageSize: 50 }),
    retention: Object.freeze({ kind: "until_explicit_purge" }),
    quarantinePolicy: "allow_healthy_records",
    idempotencyKey: "idem.register.observer",
    validatorCallback: Object.freeze({}),
  });
  expect(registered.status).toBe("ok");
  const deps = {
    owner: OWNER,
    runtimeInstanceId: RUNTIME_ID,
    store,
    clock,
    collections,
    secureContent: wrapSecureContent?.(host.secureContent) ?? host.secureContent,
  };
  const service = createAppDataSecureRecordCommitService(observer === undefined ? deps : { ...deps, recoveryObserver: observer });
  return { service };
}

describe("WO-ITEM-27-013 secure lifecycle observer", () => {
  it("keeps the accepted default path callback-free", async () => {
    const { service } = await boot();
    await expect(service.create({
      collectionRef: { kind: "app-data-collection", id: "vault.v1", revision: 1 },
      recordId: "secret.default",
      metadata: { name: "default" },
      secureBody: { plaintext: new TextEncoder().encode("{\"n\":1}") },
      idempotencyKey: "idem.observer.default",
    })).resolves.toMatchObject({ status: "ok" });
  });

  it("awaits the four frozen body-free events in exact order", async () => {
    const events: AppDataSecureCommitLifecycleEventV1[] = [];
    const { service } = await boot({
      async observe(event) {
        expect(Object.isFrozen(event)).toBe(true);
        expect(JSON.stringify(event)).not.toContain("\"n\":2");
        events.push(event);
      },
    });
    const result = await service.create({
      collectionRef: { kind: "app-data-collection", id: "vault.v1", revision: 1 },
      recordId: "secret.observed",
      metadata: { name: "observed" },
      secureBody: { plaintext: new TextEncoder().encode("{\"n\":2}") },
      idempotencyKey: "idem.observer.four",
    });
    expect(result.status).toBe("ok");
    expect(events.map((event) => event.boundary)).toEqual([
      "before_stage",
      "after_stage_before_header",
      "after_header_before_publish",
      "after_publish",
    ]);
    expect(Object.keys(events[0] ?? {})).toEqual(["schemaVersion", "boundary", "recovery"]);
    expect(Object.keys(events[1] ?? {})).toEqual(["schemaVersion", "boundary", "recovery", "stageReceipt"]);
    expect(Object.keys(events[2] ?? {})).toEqual(["schemaVersion", "boundary", "recovery", "stageReceipt", "atomicReceipt"]);
    expect(Object.keys(events[3] ?? {})).toEqual(["schemaVersion", "boundary", "recovery", "stageReceipt", "atomicReceipt", "publishReceipt"]);
  });

  it("does not invoke the observer for purge", async () => {
    let calls = 0;
    const { service } = await boot({ async observe() { calls += 1; } });
    const created = await service.create({
      collectionRef: { kind: "app-data-collection", id: "vault.v1", revision: 1 },
      recordId: "secret.purge",
      metadata: { name: "purge" },
      secureBody: { plaintext: new TextEncoder().encode("{\"n\":3}") },
      idempotencyKey: "idem.observer.create-purge",
    });
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    calls = 0;
    expect((await service.purge({
      recordRef: created.value.envelope.ref,
      expectedRevision: created.value.envelope.ref.revision,
      metadata: { name: "purge" },
      idempotencyKey: "idem.observer.purge",
    })).status).toBe("ok");
    expect(calls).toBe(0);
  });

  it("copies plaintext once before the first effect and binds the digest and Host call to that owned snapshot", async () => {
    const callerBytes = new TextEncoder().encode("{\"n\":4}");
    const expectedBytes = new Uint8Array(callerBytes);
    let recoveryDigest: string | undefined;
    let hostBytes: Uint8Array | undefined;
    const { service } = await boot({
      async observe(event) {
        if (event.boundary !== "before_stage") return;
        recoveryDigest = event.recovery.secureStage.contentDigest;
        callerBytes.fill(0x78);
      },
    }, (port) => Object.freeze({
      ...port,
      async beginStage(input: Parameters<SecureContentHostPort["beginStage"]>[0]) {
        hostBytes = new Uint8Array(input.secret.plaintext);
        return port.beginStage(input);
      },
    }));
    const result = await service.create({
      collectionRef: { kind: "app-data-collection", id: "vault.v1", revision: 1 },
      recordId: "secret.owned-copy",
      metadata: { name: "owned" },
      secureBody: { plaintext: callerBytes },
      idempotencyKey: "idem.observer.owned-copy",
    });
    expect(result.status).toBe("ok");
    expect(hostBytes).toEqual(expectedBytes);
    expect(recoveryDigest).toBe(sha256Digest(expectedBytes));
    expect(callerBytes).toEqual(new Uint8Array(expectedBytes.byteLength).fill(0x78));
  });
});
