import { describe, expect, it } from "vitest";
import {
  runItem02ContractSuite,
} from "../../src/testing/item-02-contract-suite.js";
import type {
  Item02ContractHarnessClock,
} from "../../src/testing/item-02-contract-suite.js";
import {
  createMemoryHost,
} from "../../src/testing/memory-host.js";
import type {
  CreateMemoryHostOptions,
  MemoryHostCapabilityId,
} from "../../src/testing/memory-host.js";

const CAPABILITY_IDS = Object.freeze([
  "clock.monotonic@1",
  "secure-content@1",
  "storage.atomic-batch@1",
  "storage.atomic@1",
  "storage.journal@1",
  "storage.lease@1",
  "storage.schema-migration@1",
] as const satisfies readonly MemoryHostCapabilityId[]);
const COMMAND_IDS = Object.freeze({
  "clock.monotonic@1": Object.freeze(["plugin:prologue-host|clock_sample_v1"]),
  "secure-content@1": Object.freeze([
    "plugin:prologue-host|secure_authorize_use_v1",
    "plugin:prologue-host|secure_destroy_v1",
    "plugin:prologue-host|secure_provision_key_scope_v1",
    "plugin:prologue-host|secure_write_v1",
  ]),
  "storage.atomic-batch@1": Object.freeze([
    "plugin:prologue-host|atomic_batch_v1",
  ]),
  "storage.atomic@1": Object.freeze([
    "plugin:prologue-host|atomic_commit_v1",
    "plugin:prologue-host|atomic_get_v1",
    "plugin:prologue-host|atomic_list_v1",
  ]),
  "storage.journal@1": Object.freeze([
    "plugin:prologue-host|journal_append_v1",
    "plugin:prologue-host|journal_read_v1",
  ]),
  "storage.lease@1": Object.freeze([
    "plugin:prologue-host|lease_acquire_v1",
    "plugin:prologue-host|lease_release_v1",
    "plugin:prologue-host|lease_renew_v1",
  ]),
  "storage.schema-migration@1": Object.freeze([
    "plugin:prologue-host|schema_apply_v1",
    "plugin:prologue-host|schema_inspect_v1",
  ]),
} as const);
const ASSERTION_IDS = Object.freeze(
  Array.from({ length: 13 }, (_, index) => "ASSERT-" + String(index + 1).padStart(2, "0")),
);
const SEED = "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const;

function createClock(seed: string): Item02ContractHarnessClock {
  let wallTimeMs = 10_000;
  let monotonicMs = 5_000;
  let epoch = 0;
  const reading = () => Object.freeze({
    wallTimeMs,
    monotonicMs,
    clockFingerprint: "memory-clock:" + seed.slice(7, 23) + ":" + String(epoch),
  });
  return Object.freeze({
    now: reading,
    advanceBy(deltaMs: number) {
      wallTimeMs += deltaMs;
      monotonicMs += deltaMs;
      return reading();
    },
    restart(input: Readonly<{ wallTimeMs: number; monotonicMs: number }>) {
      wallTimeMs = input.wallTimeMs;
      monotonicMs = input.monotonicMs;
      epoch += 1;
      return reading();
    },
  });
}

function suiteInput() {
  return Object.freeze({
    createHost: createMemoryHost,
    createClock,
    options: Object.freeze({
      schemaVersion: 1 as const,
      seed: SEED,
      ownerSubjectId: "owner:memory-honesty",
      platform: "linux" as const,
      capabilities: Object.freeze([...CAPABILITY_IDS]),
      secureContentMode: "opaque_test_vault" as const,
    }),
  });
}

function hostOptions(capabilities: readonly MemoryHostCapabilityId[]): CreateMemoryHostOptions {
  const clock = createClock(SEED);
  return Object.freeze({
    schemaVersion: 1 as const,
    seed: SEED,
    ownerSubjectId: "owner:memory-honesty",
    platform: "linux" as const,
    capabilities: Object.freeze([...capabilities]),
    secureContentMode: capabilities.includes("secure-content@1") ? "opaque_test_vault" : "disabled",
    clock: Object.freeze({ now: clock.now.bind(clock) }),
  });
}

function hostOptionsWithNow(now: () => unknown): CreateMemoryHostOptions {
  return Object.freeze({
    schemaVersion: 1 as const,
    seed: SEED,
    ownerSubjectId: "owner:memory-honesty",
    platform: "linux" as const,
    capabilities: Object.freeze([...CAPABILITY_IDS]),
    secureContentMode: "opaque_test_vault" as const,
    clock: Object.freeze({
      now: now as CreateMemoryHostOptions["clock"]["now"],
    }),
  });
}

function request(capabilities: readonly MemoryHostCapabilityId[]) {
  return Object.freeze({
    clientProtocol: Object.freeze({
      min: Object.freeze({ major: 1 as const, minor: 0 as const }),
      max: Object.freeze({ major: 1 as const, minor: 0 }),
    }),
    app: Object.freeze({
      appId: "com.prologue.memory-honesty",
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

describe("ITEM-02 MemoryHost contract", () => {
  it("runs the fixed shared suite and returns a deterministic closed receipt", async () => {
    const first = await runItem02ContractSuite(suiteInput());
    const second = await runItem02ContractSuite(suiteInput());

    expect(first).toEqual(second);
    expect(Reflect.ownKeys(first)).toEqual([
      "schemaVersion",
      "hostKind",
      "securityEvidence",
      "assertionIds",
      "capabilityIds",
      "stateDigest",
    ]);
    expect(first).toEqual({
      schemaVersion: 1,
      hostKind: "memory",
      securityEvidence: "none",
      assertionIds: ASSERTION_IDS,
      capabilityIds: CAPABILITY_IDS,
      stateDigest: expect.stringMatching(/^sha256:[a-f0-9]{64}$/),
    });
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.assertionIds)).toBe(true);
    expect(Object.isFrozen(first.capabilityIds)).toBe(true);
  });

  it("keeps topology stubs fail-closed without advertising their capabilities", async () => {
    const capabilities = Object.freeze(CAPABILITY_IDS.filter((id) => id !== "secure-content@1"));
    const host = createMemoryHost(hostOptions(capabilities));
    const validInspect = Object.freeze({
      schemaVersion: 1 as const,
      rootRef: Object.freeze({ kind: "authorized-root" as const, id: "root:contract", revision: 1 }),
    });

    await expect(host.authorizedRoot.inspect(validInspect)).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
    await expect(host.authorizedRoot.inspect({} as never)).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    const receipt = await host.handshake(request(capabilities));
    await expect(host.authorizedRoot.inspect(validInspect)).rejects.toMatchObject({ code: "HOST_CAPABILITY_MISSING" });
    await expect(host.secureContent.write({
      owner: Object.freeze({ appId: "com.prologue.memory-honesty", ownerSubjectId: "owner:memory-honesty" }),
      aad: "contract:a",
      secret: Object.defineProperty({}, "plaintext", {
        enumerable: true,
        get() { throw new Error("disabled ingress must not be read"); },
      }) as { readonly plaintext: Uint8Array },
      idempotencyKey: "disabled-contract",
    })).rejects.toMatchObject({ code: "SECURE_CONTENT_UNAVAILABLE" });

    expect(receipt.manifest.capabilities).toEqual(capabilities.map((id) => ({
      id,
      major: 1,
      minor: 0,
      commandIds: COMMAND_IDS[id],
    })));
    expect(Reflect.ownKeys(host)).not.toContain("permissionSnapshotRelation");
    expect(Reflect.ownKeys(host)).not.toContain("relation");
  });

  it("routes malformed handshake clocks through the accepted validator and remains retryable", async () => {
    const validReading = () => ({
      wallTimeMs: 10_000,
      monotonicMs: 5_000,
      clockFingerprint: "memory-clock:accepted",
    });
    const accessorReading = () => {
      const reading = {
        monotonicMs: 5_000,
        clockFingerprint: "memory-clock:accessor",
      } as Record<string, unknown>;
      Object.defineProperty(reading, "wallTimeMs", {
        enumerable: true,
        get: () => 10_000,
      });
      return reading;
    };
    const proxyReading = () => new Proxy(validReading(), {
      ownKeys() { throw new Error("clock proxy must fail closed"); },
    });
    const malformedFactories = [
      () => ({ ...validReading(), wallTimeMs: -1 }),
      () => ({ ...validReading(), wallTimeMs: -0 }),
      () => ({ ...validReading(), wallTimeMs: Number.MAX_SAFE_INTEGER + 1 }),
      accessorReading,
      proxyReading,
    ] as const;

    for (const malformed of malformedFactories) {
      let sampleCount = 0;
      const host = createMemoryHost(hostOptionsWithNow(() => {
        sampleCount += 1;
        return sampleCount === 1 ? malformed() : validReading();
      }));

      await expect(host.handshake(request(CAPABILITY_IDS))).rejects.toMatchObject({
        code: "HOST_RESPONSE_INVALID",
        retry: "after_restart",
        recovery: "reopen_runtime",
      });
      const retry = await host.handshake(request(CAPABILITY_IDS));
      expect(retry.clockBaseline).toEqual(validReading());
      expect(Object.isFrozen(retry.clockBaseline)).toBe(true);
    }

    const callerReading = validReading();
    const copiedHost = createMemoryHost(hostOptionsWithNow(() => callerReading));
    const copiedReceipt = await copiedHost.handshake(request(CAPABILITY_IDS));
    callerReading.wallTimeMs = 99_999;
    expect(copiedReceipt.clockBaseline.wallTimeMs).toBe(10_000);
  });

  it("keeps provisioned key-scope facts non-authorizable and destroyable", async () => {
    const host = createMemoryHost(hostOptions(CAPABILITY_IDS));
    await host.handshake(request(CAPABILITY_IDS));
    const owner = Object.freeze({
      appId: "com.prologue.memory-honesty",
      ownerSubjectId: "owner:memory-honesty",
    });
    const provisioned = await host.secureContent.provisionKeyScope({
      owner,
      aad: "provider:scope",
      purpose: "session",
      idempotencyKey: "provision-key-scope",
    });

    const authorize = () => host.secureContent.authorizeUse({
      owner,
      ref: provisioned.ref,
      purpose: "provider_auth",
      requestDigest: SEED,
    });
    await expect(authorize()).rejects.toMatchObject({ code: "KEY_NOT_FOUND" });
    await expect(authorize()).rejects.toMatchObject({ code: "KEY_NOT_FOUND" });
    await expect(host.secureContent.destroy({
      owner,
      ref: provisioned.ref,
      expectedRevision: 1,
      idempotencyKey: "destroy-key-scope",
    })).resolves.toMatchObject({ keyDestroyed: true, cleanup: "complete" });
  });

  it("isolates secure refs by operation and idempotency identity across destroy", async () => {
    const host = createMemoryHost(hostOptions(CAPABILITY_IDS));
    await host.handshake(request(CAPABILITY_IDS));
    const owner = Object.freeze({
      appId: "com.prologue.memory-honesty",
      ownerSubjectId: "owner:memory-honesty",
    });
    const write = (idempotencyKey: string, plaintext = "same-content") => host.secureContent.write({
      owner,
      aad: "provider:credential",
      secret: { plaintext: new TextEncoder().encode(plaintext) },
      idempotencyKey,
    });
    const authorize = (ref: Awaited<ReturnType<typeof write>>["ref"], requestDigest = SEED) =>
      host.secureContent.authorizeUse({ owner, ref, purpose: "provider_auth", requestDigest });

    const first = await write("write-first");
    const replay = await write("write-first");
    await expect(write("write-first", "changed-content")).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    const second = await write("write-second");
    expect(replay).toEqual(first);
    expect(second.ref).not.toEqual(first.ref);

    await host.secureContent.destroy({
      owner,
      ref: first.ref,
      expectedRevision: 1,
      idempotencyKey: "destroy-write-first",
    });
    await expect(authorize(first.ref)).rejects.toMatchObject({ code: "KEY_NOT_FOUND" });
    await expect(authorize(second.ref)).resolves.toMatchObject({
      useTokenRef: expect.stringMatching(/^memory-test:[a-f0-9]{64}$/),
    });

    const afterDestroy = await write("write-after-destroy");
    expect(afterDestroy.ref).not.toEqual(first.ref);
    expect(afterDestroy.ref).not.toEqual(second.ref);
    await expect(authorize(first.ref)).rejects.toMatchObject({ code: "KEY_NOT_FOUND" });
    await expect(authorize(afterDestroy.ref)).resolves.toBeDefined();

    const sharedProvision = await host.secureContent.provisionKeyScope({
      owner,
      aad: "provider:shared-operation",
      purpose: "session",
      idempotencyKey: "shared-operation-key",
    });
    const sharedWrite = await host.secureContent.write({
      owner,
      aad: "provider:shared-operation",
      secret: { plaintext: new TextEncoder().encode("same-content") },
      idempotencyKey: "shared-operation-key",
    });
    expect(sharedProvision.ref).not.toEqual(sharedWrite.ref);

    const secondProvision = await host.secureContent.provisionKeyScope({
      owner,
      aad: "provider:shared-operation",
      purpose: "session",
      idempotencyKey: "provision-second",
    });
    expect(secondProvision.ref).not.toEqual(sharedProvision.ref);
    await host.secureContent.destroy({
      owner,
      ref: sharedProvision.ref,
      expectedRevision: 1,
      idempotencyKey: "destroy-provision-first",
    });
    const oldReplay = await host.secureContent.provisionKeyScope({
      owner,
      aad: "provider:shared-operation",
      purpose: "session",
      idempotencyKey: "shared-operation-key",
    });
    expect(oldReplay.ref).toEqual(sharedProvision.ref);
    expect(secondProvision.ref).not.toEqual(oldReplay.ref);
    await expect(host.secureContent.destroy({
      owner,
      ref: secondProvision.ref,
      expectedRevision: 1,
      idempotencyKey: "destroy-provision-second",
    })).resolves.toMatchObject({ keyDestroyed: true });

    for (const ref of [first.ref, second.ref, afterDestroy.ref, sharedProvision.ref, sharedWrite.ref, secondProvision.ref]) {
      expect(ref).toEqual({
        kind: "secure-content",
        id: expect.stringMatching(/^memory-test:[a-f0-9]{64}$/),
        revision: 1,
      });
      expect(Object.isFrozen(ref)).toBe(true);
    }
  });
});
