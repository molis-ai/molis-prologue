import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  createRuntime,
  createRuntimeFactory,
} from "../../src/composition/create-runtime.js";
import * as createRuntimeSource from "../../src/composition/create-runtime.js";
import {
  getCurrentRuntimeModuleRegistrySnapshot,
  resolveRuntimePreset,
} from "../../src/composition/capability-presets.js";
import type {
  RuntimeCompositionPlan,
  RuntimeModuleId,
  RuntimeModuleRegistrySnapshot,
} from "../../src/composition/capability-presets.js";
import {
  createCurrentRuntimeCapabilityTruth,
  createRuntimeCapabilityTruth,
  validateRuntimeCompositionPlan,
} from "../../src/composition/capability-truth.js";
import {
  assertClockContinuity,
  validateClockReading,
} from "../../src/kernel/clock.js";
import { createRuntimeHostError } from "../../src/kernel/runtime-error.js";
import {
  finalizeRuntimeIdentity,
  validateAppIdentity,
} from "../../src/kernel/identity.js";
import {
  createRuntimeHostHandshakeRequest,
  deriveHostNegotiatedDigest,
  validateHostHandshakeReceipt,
} from "../../src/host/manifest.js";
import type {
  HostCapabilityManifest,
  HostCapabilityRequest,
  HostHandshakeRequest,
  PrologueHost,
} from "../../src/host/contract.js";
import {
  createRuntimeLifecycleController,
} from "../../src/composition/core/runtime-lifecycle.js";
import * as lifecycleSource from "../../src/composition/core/runtime-lifecycle.js";
import {
  createRuntimeLifecycleScheduler,
} from "../../src/kernel/lifecycle-scheduler.js";
import type {
  RuntimeLifecycleScheduler,
} from "../../src/kernel/lifecycle-scheduler.js";
import {
  createSchemaMigrationCoordinator,
  getCurrentRuntimeMigrationCatalog,
} from "../../src/storage/schema-migration.js";
import {
  validateOperationRef,
} from "../../src/session/domain/operation-ref.js";
import type {
  RuntimeAdapter,
  RuntimeAdapterAttachment,
  RuntimeOperationGate,
} from "../../src/composition/runtime-contract.js";

declare global {
  interface EventListener {
    (event: Event): void;
  }
}

type Digest = `sha256:${string}`;

type HostRequestFixture = {
  id: string;
  minMajor: number;
  minMinor: number;
  required: boolean;
};

type DescriptorFixture = {
  schemaVersion: number;
  module: string;
  availability: string;
  implementationFingerprint: string;
  dependencies: string[];
  requiredHostCapabilities: HostRequestFixture[];
  optionalHostCapabilities: HostRequestFixture[];
};

type ManifestFixture = {
  schemaVersion: number;
  protocol: { major: number; minor: number };
  hostInstanceId: string;
  platform: string;
  capabilities: Array<{
    id: string;
    major: number;
    minor: number;
    commandIds: string[];
  }>;
  attestationRef: string;
  manifestDigest: Digest;
};

type CapabilityFixture = {
  schemaVersion: 1;
  fixtureId: "FX-ITEM-01-009";
  currentRegistryOracle: {
    schemaVersion: number;
    descriptors: Array<{ availability: string }>;
    expectedSnapshotDigest: Digest;
  };
  syntheticImplementedRegistry: {
    schemaVersion: number;
    descriptors: DescriptorFixture[];
    expectedSnapshotDigest: Digest;
  };
  hostProfiles: Array<{ profileId: string; manifest: ManifestFixture }>;
};

type MigrationFixture = {
  schemaVersion: 1;
  fixtureId: "FX-ITEM-02-005";
  owners: Array<{
    ownerId: string;
    owner: { appId: string; ownerSubjectId: string };
    namespace: Digest;
  }>;
};

type Deferred<T> = Readonly<{
  promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
}>;

const CAPABILITY_FIXTURE_URL = new URL(
  "../fixtures/item-01/capability-preset-matrix-v1.json",
  import.meta.url,
);
const MIGRATION_FIXTURE_URL = new URL(
  "../fixtures/item-02/migration-matrix-v1.json",
  import.meta.url,
);
const CAPABILITY_FIXTURE = JSON.parse(
  readFileSync(CAPABILITY_FIXTURE_URL, "utf8"),
) as CapabilityFixture;
const MIGRATION_FIXTURE = JSON.parse(
  readFileSync(MIGRATION_FIXTURE_URL, "utf8"),
) as MigrationFixture;
type ModuleProjectionCase = Readonly<{
  id: string;
  module?: string;
  input?: Readonly<Record<string, unknown>>;
  afterShutdown?: boolean;
  expected: Readonly<Record<string, unknown>>;
}>;
const MODULE_PROJECTION_FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-02/runtime-module-projection.v1.json", import.meta.url), "utf8"),
) as Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-02-022";
  contractVersion: 1;
  cases: readonly ModuleProjectionCase[];
}>;

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return Object.freeze({ promise, resolve, reject });
}

function clone<T>(input: T): T {
  return structuredClone(input);
}

function syntheticRegistry(): Readonly<RuntimeModuleRegistrySnapshot> {
  const fixture = clone(CAPABILITY_FIXTURE.syntheticImplementedRegistry);
  return Object.freeze({
    schemaVersion: 1 as const,
    descriptors: Object.freeze(fixture.descriptors) as RuntimeModuleRegistrySnapshot["descriptors"],
    snapshotDigest: fixture.expectedSnapshotDigest,
  });
}

function syntheticPlan(
  registry: Readonly<RuntimeModuleRegistrySnapshot>,
): Readonly<RuntimeCompositionPlan> {
  return resolveRuntimePreset({
    request: { preset: "model_only" },
    moduleRegistry: registry,
  });
}

function completeManifest(): Readonly<HostCapabilityManifest> {
  const fixture = CAPABILITY_FIXTURE.hostProfiles.find(({ profileId }) => profileId === "complete");
  if (!fixture) {
    throw new Error("missing complete fixture Host manifest");
  }
  return clone(fixture.manifest) as HostCapabilityManifest;
}

function makeAdapter(
  module: RuntimeModuleId,
  registry: Readonly<RuntimeModuleRegistrySnapshot>,
  calls: string[],
  detachResult: () => Promise<void> = async () => undefined,
): RuntimeAdapter {
  const descriptor = registry.descriptors.find((candidate) => candidate.module === module);
  if (!descriptor || descriptor.availability !== "implemented") {
    throw new Error(`missing synthetic descriptor ${module}`);
  }
  const adapter: RuntimeAdapter = {
    module,
    adapterId: `${module}-adapter`,
    version: "1.0.0",
    fingerprint: descriptor.implementationFingerprint,
    requiredCapabilities: clone(descriptor.requiredHostCapabilities) as readonly HostCapabilityRequest[],
    async attach(): Promise<RuntimeAdapterAttachment> {
      calls.push(`attach:${this.adapterId}`);
      const attachment: RuntimeAdapterAttachment = {
        module,
        adapterId: this.adapterId,
        fingerprint: this.fingerprint,
        async detach(): Promise<void> {
          calls.push(`detach:${this.adapterId}`);
          return detachResult();
        },
      };
      return attachment;
    },
  };
  return adapter;
}

type HostHarness = Readonly<{
  host: PrologueHost;
  calls: string[];
  handshakeRequests: HostHandshakeRequest[];
  leaseInputs: unknown[];
  migrationInputs: unknown[];
}>;

function makeHandshakeReceipt(
  request: HostHandshakeRequest,
  manifest: Readonly<HostCapabilityManifest>,
  ownerSubjectId = "owner:test",
  runtimeInstanceId = "runtime:test",
) {
  const identityProof = Object.freeze({
    clientHandshakeNonce: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    ownerSubjectId,
    runtimeInstanceId,
    proofRef: "proof:test",
  });
  return Object.freeze({
    identityProof,
    manifest,
    clockBaseline: Object.freeze({
      wallTimeMs: 100,
      monotonicMs: 100,
      clockFingerprint: "clock:test",
    }),
    negotiatedDigest: deriveHostNegotiatedDigest({
      request,
      identityProof,
      hostInstanceId: manifest.hostInstanceId,
      attestationRef: manifest.attestationRef,
      manifestDigest: manifest.manifestDigest,
    }),
  });
}

function makeHost(input: Readonly<{
  manifest?: Readonly<HostCapabilityManifest>;
  currentVersion?: number;
  ownerSubjectId?: string;
  runtimeInstanceId?: string;
  clockReadings?: Array<Readonly<{
    wallTimeMs: number;
    monotonicMs: number;
    clockFingerprint: string;
  }>>;
}> = {}): HostHarness {
  const manifest = input.manifest ?? completeManifest();
  const clockReadings = input.clockReadings ?? [
    Object.freeze({ wallTimeMs: 110, monotonicMs: 110, clockFingerprint: "clock:test" }),
    Object.freeze({ wallTimeMs: 120, monotonicMs: 120, clockFingerprint: "clock:test" }),
    Object.freeze({ wallTimeMs: 130, monotonicMs: 130, clockFingerprint: "clock:test" }),
  ];
  const calls: string[] = [];
  const handshakeRequests: HostHandshakeRequest[] = [];
  const leaseInputs: unknown[] = [];
  const migrationInputs: unknown[] = [];
  let clockIndex = 0;
  const host = {
    async handshake(request: HostHandshakeRequest) {
      calls.push("handshake");
      handshakeRequests.push(request);
      return makeHandshakeReceipt(
        request,
        manifest,
        input.ownerSubjectId,
        input.runtimeInstanceId,
      );
    },
    clock: {
      now() {
        calls.push("clock");
        const reading = clockReadings[clockIndex];
        clockIndex += 1;
        return reading ?? clockReadings[clockReadings.length - 1]!;
      },
    },
    leaseStore: {
      async acquire(command: unknown) {
        calls.push("lease:acquire");
        leaseInputs.push(command);
        return Object.freeze({
          key: "runtime-schema",
          holder: input.runtimeInstanceId ?? "runtime:test",
          fence: 7n,
          expiresAtMs: 10_000,
          expiresAtMonotonicMs: 10_000,
          clockFingerprint: "clock:test",
        });
      },
      async release(command: unknown) {
        calls.push("lease:release");
        leaseInputs.push(command);
        return Object.freeze({
          key: "runtime-schema",
          holder: input.runtimeInstanceId ?? "runtime:test",
          fence: 7n,
          released: true as const,
        });
      },
    },
    schema: {
      async inspect(command: unknown) {
        calls.push("schema:inspect");
        migrationInputs.push(command);
        return Object.freeze({
          currentVersion: input.currentVersion ?? 0,
          integrityDigest: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
        });
      },
      async apply(command: Readonly<{ targetVersion: number; stepIds: readonly string[] }>) {
        calls.push("schema:apply");
        migrationInputs.push(command);
        return Object.freeze({
          currentVersion: command.targetVersion,
          targetVersion: command.targetVersion,
          stepReceipts: Object.freeze(command.stepIds.map((stepId) => Object.freeze({
            stepId,
            state: "verified" as const,
            digest: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          }))),
        });
      },
    },
  } as unknown as PrologueHost;
  return Object.freeze({ host, calls, handshakeRequests, leaseInputs, migrationInputs });
}

function syntheticDependencies(registry: Readonly<RuntimeModuleRegistrySnapshot>) {
  return {
    validateAppIdentity,
    createRuntimeHostHandshakeRequest,
    validateHostHandshakeReceipt,
    finalizeRuntimeIdentity,
    getCurrentRuntimeModuleRegistrySnapshot: () => registry,
    validateRuntimeCompositionPlan,
    createCurrentRuntimeCapabilityTruth: (
      input: Parameters<typeof createCurrentRuntimeCapabilityTruth>[0],
    ) => createRuntimeCapabilityTruth({
      compositionPlan: input.compositionPlan,
      moduleRegistry: registry,
      hostManifest: input.hostManifest,
    }),
    createSchemaMigrationCoordinator,
    createRuntimeLifecycleController,
    validateClockReading,
    assertClockContinuity,
    validateOperationRef,
    getCurrentRuntimeMigrationCatalog,
    lifecycleScheduler: createRuntimeLifecycleScheduler(),
  };
}

function syntheticFactory(
  registry: Readonly<RuntimeModuleRegistrySnapshot>,
  overrides: Partial<ReturnType<typeof syntheticDependencies>> = {},
) {
  return createRuntimeFactory({
    ...syntheticDependencies(registry),
    ...overrides,
  });
}

function expectCode(error: unknown, code: string): void {
  expect(error).toMatchObject({ code });
  expect((error as Error).stack).toBeUndefined();
}

async function rejectedValue(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error: unknown) {
    return error;
  }
  throw new Error("expected rejection");
}

function thrownValue(operation: () => unknown): unknown {
  try {
    operation();
  } catch (error: unknown) {
    return error;
  }
  throw new Error("expected throw");
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function controlledStartupScheduler(
  cut: Deferred<void>,
  status: "deadline" | "cancelled" = "deadline",
): RuntimeLifecycleScheduler {
  return Object.freeze({
    async race<T>(input: Readonly<{
      phase: "startup" | "shutdown";
      deadlineMs: number;
      signal?: AbortSignal;
      operation: () => Promise<T>;
    }>) {
      const operationPromise = input.operation();
      void operationPromise.catch(() => undefined);
      await cut.promise;
      return Object.freeze({ status });
    },
  });
}

function deadlineOnShutdownScheduler(
  shutdownCutReached?: Promise<void>,
): RuntimeLifecycleScheduler {
  return Object.freeze({
    async race<T>(input: Readonly<{
      phase: "startup" | "shutdown";
      deadlineMs: number;
      signal?: AbortSignal;
      operation: () => Promise<T>;
    }>) {
      if (input.phase === "startup") {
        try {
          return Object.freeze({ status: "completed" as const, value: await input.operation() });
        } catch (reason: unknown) {
          return Object.freeze({ status: "failed" as const, reason });
        }
      }
      const operationPromise = input.operation();
      void operationPromise.catch(() => undefined);
      if (shutdownCutReached) {
        await shutdownCutReached;
      }
      return Object.freeze({ status: "deadline" as const });
    },
  });
}

describe("ITEM-02 runtime lifecycle", () => {
  it("CASE-01 current default honestly rejects unavailable adapters before Host work", async () => {
    const current = getCurrentRuntimeModuleRegistrySnapshot();
    const plan = resolveRuntimePreset({
      request: { preset: "model_only" },
      moduleRegistry: current,
    });
    const handshake = vi.fn();
    await expect(createRuntime({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: { handshake } as unknown as PrologueHost,
      compositionPlan: plan,
      adapters: ["model", "session"].map((module) => ({
        module: module as RuntimeModuleId,
        adapterId: `${module}-adapter`,
        version: "1.0.0",
        fingerprint: `claimed:${module}:v1`,
        requiredCapabilities: [],
        async attach() {
          throw new Error("unavailable adapter must never attach");
        },
      })),
      startup: { deadlineMs: 1_000 },
    })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    expect(CAPABILITY_FIXTURE.currentRegistryOracle.descriptors).toHaveLength(15);
    expect(CAPABILITY_FIXTURE.currentRegistryOracle.descriptors.every(
      ({ availability }) => availability === "unavailable",
    )).toBe(true);
    expect(handshake).not.toHaveBeenCalled();
  });

  it("CASE-01 rejects closed-shape, plan, order, identity, SemVer, and metadata drift pre-Host", async () => {
    const registry = syntheticRegistry();
    const plan = syntheticPlan(registry);
    const harness = makeHost();
    const schedulerRace = vi.fn();
    const factory = syntheticFactory(registry, {
      lifecycleScheduler: { race: schedulerRace } as unknown as RuntimeLifecycleScheduler,
    });
    const cleanAdapters = () => [
      makeAdapter("model", registry, []),
      makeAdapter("session", registry, []),
    ];
    const clean = () => ({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: harness.host,
      compositionPlan: plan,
      adapters: cleanAdapters(),
      startup: { deadlineMs: 1_000 },
    });
    const wrongOrder = clean();
    wrongOrder.adapters.reverse();
    const unsafeId = clean();
    unsafeId.adapters[0] = { ...unsafeId.adapters[0]!, adapterId: "bad/id" };
    const badVersion = clean();
    badVersion.adapters[0] = { ...badVersion.adapters[0]!, version: "v1.0.0" };
    const badFingerprint = clean();
    badFingerprint.adapters[0] = { ...badFingerprint.adapters[0]!, fingerprint: "wrong:v1" };
    const badCapabilities = clean();
    badCapabilities.adapters[0] = { ...badCapabilities.adapters[0]!, requiredCapabilities: [] };
    const duplicateAdapterId = clean();
    duplicateAdapterId.adapters[1] = {
      ...duplicateAdapterId.adapters[1]!,
      adapterId: duplicateAdapterId.adapters[0]!.adapterId,
    };
    const sparseAdapters = clean();
    sparseAdapters.adapters = new Array<RuntimeAdapter>(2);
    const extraAdapter = clean();
    extraAdapter.adapters[0] = {
      ...extraAdapter.adapters[0]!,
      extra: true,
    } as unknown as RuntimeAdapter;
    const accessorAdapter = clean();
    const accessor = { ...accessorAdapter.adapters[0]! };
    Object.defineProperty(accessor, "attach", {
      enumerable: true,
      get: () => accessorAdapter.adapters[0]!.attach,
    });
    accessorAdapter.adapters[0] = accessor;
    const planDrift = clean();
    planDrift.compositionPlan = {
      ...clone(plan),
      planDigest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
    } as RuntimeCompositionPlan;
    const badStartup = clean();
    badStartup.startup = { deadlineMs: 1_000, extra: true } as unknown as { deadlineMs: number };
    const extraOuter = { ...clean(), ownerSubjectId: "caller:forbidden" };

    for (const candidate of [
      wrongOrder,
      unsafeId,
      badVersion,
      badFingerprint,
      badCapabilities,
      duplicateAdapterId,
      sparseAdapters,
      extraAdapter,
      accessorAdapter,
      planDrift,
      badStartup,
      extraOuter,
    ]) {
      expectCode(await rejectedValue(factory(candidate as never)), "RUNTIME_OPTIONS_INVALID");
    }
    expect(schedulerRace).not.toHaveBeenCalled();
    expect(harness.calls).toEqual([]);
  });

  it("CASE-02 builds the accepted [1.0,1.0] request once from the validated plan", async () => {
    const registry = syntheticRegistry();
    const plan = syntheticPlan(registry);
    const harness = makeHost({ currentVersion: 1 });
    await syntheticFactory(registry)({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: harness.host,
      compositionPlan: plan,
      adapters: [makeAdapter("model", registry, []), makeAdapter("session", registry, [])],
      startup: { deadlineMs: 1_000 },
    });
    expect(harness.handshakeRequests).toHaveLength(1);
    const request = harness.handshakeRequests[0]!;
    expect(request.clientProtocol).toEqual({
      min: { major: 1, minor: 0 },
      max: { major: 1, minor: 0 },
    });
    expect(request.requiredCapabilities).toEqual(plan.requiredHostCapabilities);
    expect(request.optionalCapabilities).toEqual(plan.optionalHostCapabilities);
    expect(Object.isFrozen(request)).toBe(true);
  });

  it("CASE-03 normalizes raw, malformed, and identity-invalid handshake outcomes without later work", async () => {
    const registry = syntheticRegistry();
    const plan = syntheticPlan(registry);
    const adapters = () => [makeAdapter("model", registry, []), makeAdapter("session", registry, [])];

    const raw = makeHost();
    (raw.host as unknown as { handshake: PrologueHost["handshake"] }).handshake = async () => {
      raw.calls.push("handshake:raw");
      throw new Error("secret raw transport detail");
    };
    const rawError = await rejectedValue(syntheticFactory(registry)({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: raw.host,
      compositionPlan: plan,
      adapters: adapters(),
      startup: { deadlineMs: 1_000 },
    }));
    expectCode(rawError, "HOST_TRANSPORT_UNAVAILABLE");
    expect((rawError as Error).message).toBe("HOST_TRANSPORT_UNAVAILABLE");
    expect(raw.calls).toEqual(["handshake:raw"]);

    const known = makeHost();
    const knownHostError = createRuntimeHostError("HOST_CAPABILITY_MISSING", {
      safeRef: "host:capability",
    });
    const knownAttachCalls: string[] = [];
    (known.host as unknown as { handshake: PrologueHost["handshake"] }).handshake = async () => {
      known.calls.push("handshake:known");
      throw knownHostError;
    };
    const reconstructedKnownError = await rejectedValue(syntheticFactory(registry)({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: known.host,
      compositionPlan: plan,
      adapters: [
        makeAdapter("model", registry, knownAttachCalls),
        makeAdapter("session", registry, knownAttachCalls),
      ],
      startup: { deadlineMs: 1_000 },
    }));
    expectCode(reconstructedKnownError, "HOST_CAPABILITY_MISSING");
    expect(reconstructedKnownError).not.toBe(knownHostError);
    expect(reconstructedKnownError).toMatchObject({ safeRef: "host:capability" });
    expect(known.calls).toEqual(["handshake:known"]);
    expect(knownAttachCalls).toEqual([]);

    const malformed = makeHost();
    (malformed.host as unknown as { handshake: PrologueHost["handshake"] }).handshake =
      async () => ({}) as never;
    expectCode(await rejectedValue(syntheticFactory(registry)({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: malformed.host,
      compositionPlan: plan,
      adapters: adapters(),
      startup: { deadlineMs: 1_000 },
    })), "HOST_RESPONSE_INVALID");
    expect(malformed.calls.filter((call) => call.startsWith("lease"))).toEqual([]);

    const invalidIdentity = makeHost();
    const validHandshake = invalidIdentity.host.handshake.bind(invalidIdentity.host);
    (invalidIdentity.host as unknown as { handshake: PrologueHost["handshake"] }).handshake =
      async (request) => {
        const receipt = await validHandshake(request);
        return Object.freeze({
          ...receipt,
          negotiatedDigest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
        });
      };
    expectCode(await rejectedValue(syntheticFactory(registry)({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: invalidIdentity.host,
      compositionPlan: plan,
      adapters: adapters(),
      startup: { deadlineMs: 1_000 },
    })), "RUNTIME_IDENTITY_REJECTED");
    expect(invalidIdentity.calls.filter((call) => call.startsWith("lease"))).toEqual([]);
  });

  it("CASE-04 refuses a truth binding mismatch before lease, migration, or attach", async () => {
    const registry = syntheticRegistry();
    const plan = syntheticPlan(registry);
    const harness = makeHost();
    const attachCalls: string[] = [];
    const factory = syntheticFactory(registry, {
      createCurrentRuntimeCapabilityTruth: (input) => {
        const receipt = createRuntimeCapabilityTruth({
          compositionPlan: input.compositionPlan,
          moduleRegistry: registry,
          hostManifest: input.hostManifest,
        });
        return {
          ...receipt,
          moduleRegistryDigest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
        };
      },
    });
    expectCode(await rejectedValue(factory({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: harness.host,
      compositionPlan: plan,
      adapters: [
        makeAdapter("model", registry, attachCalls),
        makeAdapter("session", registry, attachCalls),
      ],
      startup: { deadlineMs: 1_000 },
    })), "RUNTIME_CAPABILITY_UNAVAILABLE");
    expect(harness.calls).toEqual(["handshake"]);
    expect(attachCalls).toEqual([]);
  });

  it("CASE-05 releases an already-compatible namespace before ordered attach without apply", async () => {
    const registry = syntheticRegistry();
    const harness = makeHost({ currentVersion: 1 });
    const adapterCalls: string[] = [];
    await syntheticFactory(registry)({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: harness.host,
      compositionPlan: syntheticPlan(registry),
      adapters: [
        makeAdapter("model", registry, adapterCalls),
        makeAdapter("session", registry, adapterCalls),
      ],
      startup: { deadlineMs: 777 },
    });
    expect(harness.calls).toEqual([
      "handshake",
      "lease:acquire",
      "schema:inspect",
      "lease:release",
      "clock",
    ]);
    expect(adapterCalls).toEqual(["attach:model-adapter", "attach:session-adapter"]);
  });

  it("CASE-06 forwards exact owner, namespace, target, holder, TTL, fence, and stable key", async () => {
    const registry = syntheticRegistry();
    const harness = makeHost({ ownerSubjectId: "owner:migration-a", runtimeInstanceId: "runtime:migration-a" });
    const runtime = await syntheticFactory(registry)({
      app: { appId: "prologue.fixture", appVersion: "2.0.0", dataCompatibilityVersion: 1 },
      host: harness.host,
      compositionPlan: syntheticPlan(registry),
      adapters: [makeAdapter("model", registry, []), makeAdapter("session", registry, [])],
      startup: { deadlineMs: 42_000 },
    });
    const acquire = harness.leaseInputs[0] as Readonly<{
      owner: { appId: string; ownerSubjectId: string };
      key: string;
      holder: string;
      ttlMs: number;
    }>;
    const migration = harness.migrationInputs[1] as Readonly<{
      owner: { appId: string; ownerSubjectId: string };
      namespace: string;
      targetVersion: number;
      leaseFence: bigint;
      idempotencyKey: string;
    }>;
    expect(acquire).toEqual({
      owner: { appId: "prologue.fixture", ownerSubjectId: "owner:migration-a" },
      key: "runtime-schema",
      holder: "runtime:migration-a",
      ttlMs: 42_000,
    });
    expect(migration.owner).toEqual(acquire.owner);
    expect(migration.namespace).toBe(runtime.identity.namespaceDigest);
    expect(runtime.identity.namespaceDigest).toBe(
      MIGRATION_FIXTURE.owners.find(({ ownerId }) => ownerId === "owner-a")?.namespace,
    );
    expect(migration.targetVersion).toBe(1);
    expect(migration.leaseFence).toBe(7n);
    expect(migration.idempotencyKey).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(harness.leaseInputs).toHaveLength(2);
  });

  it("CASE-07 never reacquires, replays, or attaches after migration response loss or release failure", async () => {
    const registry = syntheticRegistry();
    const plan = syntheticPlan(registry);
    for (const mode of ["response-loss", "known-step", "release"] as const) {
      const harness = makeHost();
      const attached: string[] = [];
      if (mode === "response-loss" || mode === "known-step") {
        (harness.host.schema as unknown as { apply: PrologueHost["schema"]["apply"] }).apply =
          async () => {
            harness.calls.push("schema:apply:failed");
            throw mode === "known-step"
              ? createRuntimeHostError("MIGRATION_STEP_FAILED")
              : new Error("unknown durable outcome");
          };
      } else {
        (harness.host.leaseStore as unknown as { release: PrologueHost["leaseStore"]["release"] }).release =
          async () => {
            harness.calls.push("lease:release:failed");
            throw createRuntimeHostError("LEASE_LOST");
          };
      }
      const error = await rejectedValue(syntheticFactory(registry)({
        app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
        host: harness.host,
        compositionPlan: plan,
        adapters: [
          makeAdapter("model", registry, attached),
          makeAdapter("session", registry, attached),
        ],
        startup: { deadlineMs: 1_000 },
      }));
      expectCode(error, mode === "known-step"
        ? "MIGRATION_STEP_FAILED"
        : mode === "release"
          ? "LEASE_LOST"
          : "HOST_TRANSPORT_UNAVAILABLE");
      await flushMicrotasks();
      expect(harness.calls.filter((call) => call === "lease:acquire")).toHaveLength(1);
      expect(harness.calls.filter((call) => call.startsWith("schema:apply"))).toHaveLength(1);
      expect(harness.calls.filter((call) => call.startsWith("lease:release"))).toHaveLength(1);
      expect(attached).toEqual([]);
    }

    const noPath = makeHost({ currentVersion: 0 });
    const noPathAttached: string[] = [];
    expectCode(await rejectedValue(syntheticFactory(registry)({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 2 },
      host: noPath.host,
      compositionPlan: plan,
      adapters: [
        makeAdapter("model", registry, noPathAttached),
        makeAdapter("session", registry, noPathAttached),
      ],
      startup: { deadlineMs: 1_000 },
    })), "SCHEMA_PATH_UNAVAILABLE");
    await flushMicrotasks();
    expect(noPath.calls.filter((call) => call === "lease:release")).toHaveLength(1);
    expect(noPath.calls.filter((call) => call === "schema:apply")).toEqual([]);
    expect(noPathAttached).toEqual([]);
  });

  it("CASE-08 reverse-cleans confirmed adapters once when a later adapter rejects", async () => {
    const registry = syntheticRegistry();
    const calls: string[] = [];
    const first = makeAdapter("model", registry, calls);
    const secondBase = makeAdapter("session", registry, calls);
    const second: RuntimeAdapter = {
      ...secondBase,
      async attach() {
        calls.push("attach:session-adapter");
        throw new Error("adapter raw detail");
      },
    };
    const error = await rejectedValue(syntheticFactory(registry)({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: makeHost({ currentVersion: 1 }).host,
      compositionPlan: syntheticPlan(registry),
      adapters: [first, second],
      startup: { deadlineMs: 1_000 },
    }));
    expectCode(error, "RUNTIME_FAILED");
    await flushMicrotasks();
    expect(calls).toEqual([
      "attach:model-adapter",
      "attach:session-adapter",
      "detach:model-adapter",
    ]);

    const widePlan = resolveRuntimePreset({
      request: { preset: "finite_ai_workflow" },
      moduleRegistry: registry,
    });
    const cleanupCalls: string[] = [];
    const sessionBase = makeAdapter("session", registry, cleanupCalls);
    const rejectingSession: RuntimeAdapter = {
      ...sessionBase,
      async attach() {
        cleanupCalls.push("attach:session-adapter");
        throw new Error("late adapter rejected");
      },
    };
    expectCode(await rejectedValue(syntheticFactory(registry)({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: makeHost({ currentVersion: 1 }).host,
      compositionPlan: widePlan,
      adapters: [
        makeAdapter("app-data", registry, cleanupCalls),
        makeAdapter("function", registry, cleanupCalls, async () => {
          throw new Error("cleanup rejected");
        }),
        makeAdapter("model", registry, cleanupCalls, () => new Promise<void>(() => undefined)),
        rejectingSession,
      ],
      startup: { deadlineMs: 1_000 },
    })), "RUNTIME_FAILED");
    await flushMicrotasks();
    expect(cleanupCalls.filter((call) => call.startsWith("detach"))).toEqual([
      "detach:model-adapter",
      "detach:function-adapter",
      "detach:app-data-adapter",
    ]);

    const maliciousDetach = vi.fn(async () => undefined);
    const malformedSession: RuntimeAdapter = {
      ...sessionBase,
      async attach() {
        return {
          module: "session",
          adapterId: "session-adapter",
          fingerprint: this.fingerprint,
          detach: maliciousDetach,
          extra: true,
        } as unknown as RuntimeAdapterAttachment;
      },
    };
    expectCode(await rejectedValue(syntheticFactory(registry)({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: makeHost({ currentVersion: 1 }).host,
      compositionPlan: syntheticPlan(registry),
      adapters: [makeAdapter("model", registry, []), malformedSession],
      startup: { deadlineMs: 1_000 },
    })), "RUNTIME_FAILED");
    expect(maliciousDetach).not.toHaveBeenCalled();
  });

  it("CASE-09 settles abort/deadline finitely and performs only stage-owned late cleanup", async () => {
    const registry = syntheticRegistry();
    const plan = syntheticPlan(registry);
    const options = (host: PrologueHost, adapters?: readonly RuntimeAdapter[]) => ({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host,
      compositionPlan: plan,
      adapters: adapters ?? [makeAdapter("model", registry, []), makeAdapter("session", registry, [])],
      startup: { deadlineMs: 1_000 },
    });

    const alreadyAborted = new AbortController();
    alreadyAborted.abort();
    const noHost = makeHost();
    expectCode(await rejectedValue(syntheticFactory(registry)({
      ...options(noHost.host),
      startup: { deadlineMs: 1_000, signal: alreadyAborted.signal },
    })), "RUNTIME_CANCELLED");
    expect(noHost.calls).toEqual([]);

    const handshakeHost = makeHost();
    const handshakePending = deferred<ReturnType<typeof makeHandshakeReceipt>>();
    const handshakeReached = deferred<void>();
    let lateRequest: HostHandshakeRequest | undefined;
    (handshakeHost.host as unknown as { handshake: PrologueHost["handshake"] }).handshake =
      async (request) => {
        handshakeHost.calls.push("handshake:pending");
        lateRequest = request;
        handshakeReached.resolve(undefined);
        return handshakePending.promise;
      };
    const laterAbort = new AbortController();
    const cancelled = syntheticFactory(registry)({
      ...options(handshakeHost.host),
      startup: { deadlineMs: 1_000, signal: laterAbort.signal },
    });
    await handshakeReached.promise;
    laterAbort.abort();
    expectCode(await rejectedValue(cancelled), "RUNTIME_CANCELLED");
    handshakePending.resolve(makeHandshakeReceipt(lateRequest!, completeManifest()));
    await flushMicrotasks();
    expect(handshakeHost.calls).toEqual(["handshake:pending"]);

    const leaseHost = makeHost();
    const leasePending = deferred<Readonly<{
      key: string;
      holder: string;
      fence: bigint;
      expiresAtMs: number;
      expiresAtMonotonicMs: number;
      clockFingerprint: string;
    }>>();
    const leaseReached = deferred<void>();
    (leaseHost.host.leaseStore as unknown as { acquire: PrologueHost["leaseStore"]["acquire"] }).acquire =
      async () => {
        leaseHost.calls.push("lease:acquire:pending");
        leaseReached.resolve(undefined);
        return leasePending.promise;
    };
    const leaseCut = deferred<void>();
    let lateLeaseCatalogCalls = 0;
    let lateLeaseCoordinatorCalls = 0;
    const leaseRuntime = syntheticFactory(registry, {
      lifecycleScheduler: controlledStartupScheduler(leaseCut),
      getCurrentRuntimeMigrationCatalog() {
        lateLeaseCatalogCalls += 1;
        return getCurrentRuntimeMigrationCatalog();
      },
      createSchemaMigrationCoordinator(input) {
        lateLeaseCoordinatorCalls += 1;
        return createSchemaMigrationCoordinator(input);
      },
    })(options(leaseHost.host));
    await leaseReached.promise;
    leaseCut.resolve(undefined);
    expectCode(await rejectedValue(leaseRuntime), "RUNTIME_STARTUP_TIMEOUT");
    leasePending.resolve(Object.freeze({
      key: "runtime-schema",
      holder: "runtime:test",
      fence: 7n,
      expiresAtMs: 10_000,
      expiresAtMonotonicMs: 10_000,
      clockFingerprint: "clock:test",
    }));
    await flushMicrotasks();
    expect(leaseHost.calls.filter((call) => call === "lease:release")).toHaveLength(1);
    expect(leaseHost.calls.filter((call) => call.startsWith("schema"))).toEqual([]);
    expect(lateLeaseCatalogCalls).toBe(0);
    expect(lateLeaseCoordinatorCalls).toBe(0);

    const migrationHost = makeHost();
    const inspectPending = deferred<Readonly<{ currentVersion: number; integrityDigest: string }>>();
    const inspectReached = deferred<void>();
    (migrationHost.host.schema as unknown as { inspect: PrologueHost["schema"]["inspect"] }).inspect =
      async () => {
        migrationHost.calls.push("schema:inspect:pending");
        inspectReached.resolve(undefined);
        return inspectPending.promise;
      };
    const migrationCut = deferred<void>();
    const migrationRuntime = syntheticFactory(registry, {
      lifecycleScheduler: controlledStartupScheduler(migrationCut),
    })(options(migrationHost.host));
    await inspectReached.promise;
    migrationCut.resolve(undefined);
    expectCode(await rejectedValue(migrationRuntime), "RUNTIME_STARTUP_TIMEOUT");
    inspectPending.resolve(Object.freeze({
      currentVersion: 1,
      integrityDigest: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
    }));
    await flushMicrotasks();
    expect(migrationHost.calls.filter((call) => call === "lease:release")).toHaveLength(1);
    expect(migrationHost.calls.filter((call) => call.startsWith("attach"))).toEqual([]);

    const releaseHost = makeHost({ currentVersion: 1 });
    const releasePending = deferred<Readonly<{
      key: string;
      holder: string;
      fence: bigint;
      released: true;
    }>>();
    const releaseReached = deferred<void>();
    (releaseHost.host.leaseStore as unknown as { release: PrologueHost["leaseStore"]["release"] }).release =
      async () => {
        releaseHost.calls.push("lease:release:pending");
        releaseReached.resolve(undefined);
        return releasePending.promise;
      };
    const releaseCut = deferred<void>();
    const releaseRuntime = syntheticFactory(registry, {
      lifecycleScheduler: controlledStartupScheduler(releaseCut),
    })(options(releaseHost.host));
    await releaseReached.promise;
    releaseCut.resolve(undefined);
    expectCode(await rejectedValue(releaseRuntime), "RUNTIME_STARTUP_TIMEOUT");
    releasePending.resolve(Object.freeze({
      key: "runtime-schema",
      holder: "runtime:test",
      fence: 7n,
      released: true,
    }));
    await flushMicrotasks();
    expect(releaseHost.calls.filter((call) => call === "lease:release:pending")).toHaveLength(1);

    const attachHost = makeHost({ currentVersion: 1 });
    const attachPending = deferred<RuntimeAdapterAttachment>();
    const attachReached = deferred<void>();
    const lateDetach = vi.fn(async () => undefined);
    const modelBase = makeAdapter("model", registry, []);
    const model: RuntimeAdapter = {
      ...modelBase,
      async attach() {
        attachReached.resolve(undefined);
        return attachPending.promise;
      },
    };
    const attachCut = deferred<void>();
    const attachRuntime = syntheticFactory(registry, {
      lifecycleScheduler: controlledStartupScheduler(attachCut),
    })(options(attachHost.host, [model, makeAdapter("session", registry, [])]));
    await attachReached.promise;
    attachCut.resolve(undefined);
    expectCode(await rejectedValue(attachRuntime), "RUNTIME_STARTUP_TIMEOUT");
    attachPending.resolve({
      module: "model",
      adapterId: "model-adapter",
      fingerprint: model.fingerprint,
      detach: lateDetach,
    });
    await flushMicrotasks();
    expect(lateDetach).toHaveBeenCalledTimes(1);
  });

  it("CASE-10 synthetic accepted registry reaches one ordered ready Runtime", async () => {
    const registry = syntheticRegistry();
    const plan = syntheticPlan(registry);
    const harness = makeHost();
    const adapterCalls: string[] = [];
    const runtime = await syntheticFactory(registry)({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: harness.host,
      compositionPlan: plan,
      adapters: [
        makeAdapter("model", registry, adapterCalls),
        makeAdapter("session", registry, adapterCalls),
      ],
      startup: { deadlineMs: 1_000 },
    });

    expect(runtime.state).toBe("ready");
    expect(Object.isFrozen(runtime)).toBe(true);
    expect(Object.isFrozen(runtime.identity)).toBe(true);
    expect(Object.isFrozen(runtime.capabilityTruth)).toBe(true);
    const hostCallsAfterReady = harness.calls.length;
    expect(runtime.projectModule({ schemaVersion: 1, module: "model" })).toEqual({
      schemaVersion: 1,
      module: "model",
      status: "ready",
      facadeBound: false,
    });
    expect(runtime.projectModule({ schemaVersion: 1, module: "agent" })).toEqual({
      schemaVersion: 1,
      module: "agent",
      status: "disabled",
    });
    expectCode((() => {
      try {
        runtime.projectModule({
          schemaVersion: 1,
          module: "model",
          origin: "https://example.invalid",
        } as never);
      } catch (error: unknown) {
        return error;
      }
      throw new Error("expected rejection");
    })(), "RUNTIME_OPTIONS_INVALID");
    expectCode((() => {
      try {
        runtime.projectModule({ schemaVersion: 1, module: "not-a-module" } as never);
      } catch (error: unknown) {
        return error;
      }
      throw new Error("expected rejection");
    })(), "RUNTIME_OPTIONS_INVALID");
    expect(harness.calls).toHaveLength(hostCallsAfterReady);
    expect(adapterCalls).toEqual(["attach:model-adapter", "attach:session-adapter"]);
    expect(harness.calls).toEqual([
      "handshake",
      "lease:acquire",
      "schema:inspect",
      "schema:apply",
      "lease:release",
      "clock",
    ]);
    const migrationCommand = harness.migrationInputs[1] as Readonly<{
      namespace: string;
      targetVersion: number;
      idempotencyKey: string;
    }>;
    const domain = Buffer.from("prologue-runtime-schema-migration-v1", "utf8");
    const body = Buffer.from(
      `{"namespace":${JSON.stringify(migrationCommand.namespace)},"targetVersion":1}`,
      "utf8",
    );
    const expectedKey = `sha256:${createHash("sha256").update(
      Buffer.concat([domain, Buffer.from([0]), body]),
    ).digest("hex")}`;
    expect(migrationCommand.idempotencyKey).toBe(expectedKey);
    expect((harness.leaseInputs[0] as { ttlMs: number }).ttlMs).toBe(1_000);
  });

  it("CASE-10 counts all 14 injected authority refs separately from returned methods", async () => {
    const registry = syntheticRegistry();
    const base = syntheticDependencies(registry);
    const log: string[] = [];
    const scheduler: RuntimeLifecycleScheduler = Object.freeze({
      async race<T>(input: Readonly<{
        phase: "startup" | "shutdown";
        deadlineMs: number;
        signal?: AbortSignal;
        operation: () => Promise<T>;
      }>) {
        log.push(`scheduler.${input.phase}`);
        return base.lifecycleScheduler.race(input);
      },
    });
    const factory = createRuntimeFactory({
      validateAppIdentity(input) {
        log.push("validateAppIdentity");
        return base.validateAppIdentity(input);
      },
      createRuntimeHostHandshakeRequest(input) {
        log.push("createRuntimeHostHandshakeRequest");
        return base.createRuntimeHostHandshakeRequest(input);
      },
      validateHostHandshakeReceipt(input) {
        log.push("validateHostHandshakeReceipt");
        return base.validateHostHandshakeReceipt(input);
      },
      finalizeRuntimeIdentity(input) {
        log.push("finalizeRuntimeIdentity");
        return base.finalizeRuntimeIdentity(input);
      },
      getCurrentRuntimeModuleRegistrySnapshot() {
        log.push("getCurrentRuntimeModuleRegistrySnapshot");
        return base.getCurrentRuntimeModuleRegistrySnapshot();
      },
      validateRuntimeCompositionPlan(input) {
        log.push("validateRuntimeCompositionPlan");
        return base.validateRuntimeCompositionPlan(input);
      },
      createCurrentRuntimeCapabilityTruth(input) {
        log.push("createCurrentRuntimeCapabilityTruth");
        return base.createCurrentRuntimeCapabilityTruth(input);
      },
      createSchemaMigrationCoordinator(input) {
        log.push("createSchemaMigrationCoordinator.factory");
        const coordinator = base.createSchemaMigrationCoordinator(input);
        return Object.freeze({
          inspectAndMigrate(command: Parameters<typeof coordinator.inspectAndMigrate>[0]) {
            log.push("createSchemaMigrationCoordinator.inspectAndMigrate");
            return coordinator.inspectAndMigrate(command);
          },
        });
      },
      createRuntimeLifecycleController(input) {
        log.push("createRuntimeLifecycleController.factory");
        const controller = base.createRuntimeLifecycleController(input);
        return Object.freeze({
          get state() {
            return controller.state;
          },
          operations: controller.operations,
          attachAdapter(command: Parameters<typeof controller.attachAdapter>[0]) {
            log.push("createRuntimeLifecycleController.attachAdapter");
            return controller.attachAdapter(command);
          },
          failStartup() {
            log.push("createRuntimeLifecycleController.failStartup");
            controller.failStartup();
          },
          publishReady(command: Parameters<typeof controller.publishReady>[0]) {
            log.push("createRuntimeLifecycleController.publishReady");
            return controller.publishReady(command);
          },
        });
      },
      validateClockReading(input) {
        log.push("validateClockReading");
        return base.validateClockReading(input);
      },
      assertClockContinuity(input) {
        log.push("assertClockContinuity");
        return base.assertClockContinuity(input);
      },
      validateOperationRef(input) {
        log.push("validateOperationRef");
        return base.validateOperationRef(input);
      },
      getCurrentRuntimeMigrationCatalog() {
        log.push("getCurrentRuntimeMigrationCatalog");
        return base.getCurrentRuntimeMigrationCatalog();
      },
      lifecycleScheduler: scheduler,
    });
    const harness = makeHost();
    await factory({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: harness.host,
      compositionPlan: syntheticPlan(registry),
      adapters: [makeAdapter("model", registry, []), makeAdapter("session", registry, [])],
      startup: { deadlineMs: 1_000 },
    });
    const count = (entry: string) => log.filter((candidate) => candidate === entry).length;
    for (const dependency of [
      "validateAppIdentity",
      "createRuntimeHostHandshakeRequest",
      "validateHostHandshakeReceipt",
      "finalizeRuntimeIdentity",
      "getCurrentRuntimeModuleRegistrySnapshot",
      "validateRuntimeCompositionPlan",
      "createCurrentRuntimeCapabilityTruth",
      "createSchemaMigrationCoordinator.factory",
      "createRuntimeLifecycleController.factory",
      "validateClockReading",
      "assertClockContinuity",
      "getCurrentRuntimeMigrationCatalog",
      "scheduler.startup",
    ]) {
      expect(count(dependency), dependency).toBe(1);
    }
    expect(count("validateOperationRef")).toBe(0);
    expect(count("createSchemaMigrationCoordinator.inspectAndMigrate")).toBe(1);
    expect(count("createRuntimeLifecycleController.attachAdapter")).toBe(2);
    expect(count("createRuntimeLifecycleController.publishReady")).toBe(1);
    expect(count("createRuntimeLifecycleController.failStartup")).toBe(0);
  });

  it("CASE-11 owns one tuple gate with validator, duplicate, revision, and exact-once semantics", async () => {
    const registry = syntheticRegistry();
    let gate: RuntimeOperationGate | undefined;
    const modelBase = makeAdapter("model", registry, []);
    const model: RuntimeAdapter = {
      ...modelBase,
      async attach(input) {
        gate = input.operations;
        return modelBase.attach.call(this, input);
      },
    };
    const runtime = await syntheticFactory(registry)({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: makeHost({ currentVersion: 1 }).host,
      compositionPlan: syntheticPlan(registry),
      adapters: [model, makeAdapter("session", registry, [])],
      startup: { deadlineMs: 1_000 },
    });
    expect(gate).toBeDefined();
    expectCode(thrownValue(() => gate!.begin({ kind: "operation", id: "bad/id", revision: 1 })),
      "RUNTIME_OPTIONS_INVALID");
    const revisionOne = gate!.begin({ kind: "operation", id: "shared", revision: 1 });
    const revisionTwo = gate!.begin({ kind: "operation", id: "shared", revision: 2 });
    expect(Object.isFrozen(revisionOne)).toBe(true);
    expectCode(thrownValue(() => gate!.begin({ kind: "operation", id: "shared", revision: 1 })),
      "IDEMPOTENCY_CONFLICT");
    revisionOne.complete();
    expectCode(thrownValue(() => revisionOne.complete()), "RUNTIME_FAILED");
    const reused = gate!.begin({ kind: "operation", id: "shared", revision: 1 });
    reused.complete();
    revisionTwo.complete();
    const stopped = await runtime.shutdown({ deadlineMs: 1_000 });
    expect(stopped.state).toBe("stopped");
    expectCode(thrownValue(() => gate!.begin({ kind: "operation", id: "later", revision: 1 })),
      "RUNTIME_NOT_READY");
  });

  it("CASE-12 closes the gate first, drains accepted work, then detaches in reverse order", async () => {
    const registry = syntheticRegistry();
    const calls: string[] = [];
    let gate: RuntimeOperationGate | undefined;
    const modelBase = makeAdapter("model", registry, calls);
    const model: RuntimeAdapter = {
      ...modelBase,
      async attach(input) {
        gate = input.operations;
        return modelBase.attach.call(this, input);
      },
    };
    const runtime = await syntheticFactory(registry)({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: makeHost({ currentVersion: 1 }).host,
      compositionPlan: syntheticPlan(registry),
      adapters: [model, makeAdapter("session", registry, calls)],
      startup: { deadlineMs: 1_000 },
    });
    const permit = gate!.begin({ kind: "operation", id: "pending", revision: 1 });
    const shutdown = runtime.shutdown({ deadlineMs: 1_000 });
    expect(runtime.state).toBe("stopping");
    expect(calls.filter((call) => call.startsWith("detach"))).toEqual([]);
    expectCode(thrownValue(() => gate!.begin({ kind: "operation", id: "closed", revision: 1 })),
      "RUNTIME_NOT_READY");
    permit.complete();
    const receipt = await shutdown;
    expect(receipt).toEqual({
      schemaVersion: 1,
      storageFlushed: true,
      unfinishedOperationRefs: [],
      incompleteAdapterIds: [],
      completedAt: { wallTimeMs: 130, monotonicMs: 130, clockFingerprint: "clock:test" },
      state: "stopped",
    });
    expect(runtime.state).toBe("stopped");
    expect(calls.filter((call) => call.startsWith("detach"))).toEqual([
      "detach:session-adapter",
      "detach:model-adapter",
    ]);
    expect(Object.isFrozen(receipt)).toBe(true);
    expect(Object.isFrozen(receipt.unfinishedOperationRefs)).toBe(true);
  });

  it("CASE-13 reports a sorted active snapshot and storage=false on a drain deadline", async () => {
    const registry = syntheticRegistry();
    let gate: RuntimeOperationGate | undefined;
    const calls: string[] = [];
    const modelBase = makeAdapter("model", registry, calls);
    const model: RuntimeAdapter = {
      ...modelBase,
      async attach(input) {
        gate = input.operations;
        return modelBase.attach.call(this, input);
      },
    };
    const runtime = await syntheticFactory(registry, {
      lifecycleScheduler: deadlineOnShutdownScheduler(),
    })({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: makeHost({ currentVersion: 1 }).host,
      compositionPlan: syntheticPlan(registry),
      adapters: [model, makeAdapter("session", registry, calls)],
      startup: { deadlineMs: 1_000 },
    });
    const permits = [
      gate!.begin({ kind: "operation", id: "z", revision: 2 }),
      gate!.begin({ kind: "operation", id: "a", revision: 2 }),
      gate!.begin({ kind: "operation", id: "a", revision: 1 }),
    ];
    const receipt = await runtime.shutdown({ deadlineMs: 1_000 });
    expect(receipt).toEqual({
      schemaVersion: 1,
      storageFlushed: false,
      unfinishedOperationRefs: [
        { kind: "operation", id: "a", revision: 1 },
        { kind: "operation", id: "a", revision: 2 },
        { kind: "operation", id: "z", revision: 2 },
      ],
      incompleteAdapterIds: ["model-adapter", "session-adapter"],
      completedAt: { wallTimeMs: 120, monotonicMs: 120, clockFingerprint: "clock:test" },
      state: "failed",
      errorCode: "SHUTDOWN_TIMEOUT",
    });
    expect(calls.filter((call) => call.startsWith("detach"))).toEqual([]);
    for (const permit of permits) {
      permit.complete();
    }
    await flushMicrotasks();
  });

  it("CASE-14 preserves detach rejects, non-undefined fulfillment, pending, and unstarted IDs", async () => {
    const registry = syntheticRegistry();
    const finiteCalls: string[] = [];
    const finiteRuntime = await syntheticFactory(registry)({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: makeHost({ currentVersion: 1 }).host,
      compositionPlan: syntheticPlan(registry),
      adapters: [
        makeAdapter("model", registry, finiteCalls, async () => "unexpected" as never),
        makeAdapter("session", registry, finiteCalls, async () => {
          throw new Error("detach detail");
        }),
      ],
      startup: { deadlineMs: 1_000 },
    });
    const finiteReceipt = await finiteRuntime.shutdown({ deadlineMs: 1_000 });
    expect(finiteReceipt).toMatchObject({
      state: "failed",
      errorCode: "SHUTDOWN_INCOMPLETE",
      storageFlushed: true,
      unfinishedOperationRefs: [],
      incompleteAdapterIds: ["model-adapter", "session-adapter"],
    });
    expect(finiteCalls.filter((call) => call.startsWith("detach"))).toEqual([
      "detach:session-adapter",
      "detach:model-adapter",
    ]);

    const detachReached = deferred<void>();
    const neverDetach = new Promise<void>(() => undefined);
    const pendingCalls: string[] = [];
    const pendingRuntime = await syntheticFactory(registry, {
      lifecycleScheduler: deadlineOnShutdownScheduler(detachReached.promise),
    })({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: makeHost({ currentVersion: 1 }).host,
      compositionPlan: syntheticPlan(registry),
      adapters: [
        makeAdapter("model", registry, pendingCalls),
        makeAdapter("session", registry, pendingCalls, () => {
          detachReached.resolve(undefined);
          return neverDetach;
        }),
      ],
      startup: { deadlineMs: 1_000 },
    });
    const pendingReceipt = await pendingRuntime.shutdown({ deadlineMs: 1_000 });
    expect(pendingReceipt).toMatchObject({
      state: "failed",
      errorCode: "SHUTDOWN_INCOMPLETE",
      storageFlushed: true,
      unfinishedOperationRefs: [],
      incompleteAdapterIds: ["model-adapter", "session-adapter"],
    });
    expect(pendingCalls.filter((call) => call.startsWith("detach"))).toEqual([
      "detach:session-adapter",
    ]);
  });

  it("CASE-15 keeps the last continuous Host clock across invalid start and final samples", async () => {
    const registry = syntheticRegistry();
    const unsafeReadyHost = makeHost({
      currentVersion: 1,
      clockReadings: [
        { wallTimeMs: 90, monotonicMs: 90, clockFingerprint: "clock:test" },
      ],
    });
    expectCode(await rejectedValue(syntheticFactory(registry)({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: unsafeReadyHost.host,
      compositionPlan: syntheticPlan(registry),
      adapters: [makeAdapter("model", registry, []), makeAdapter("session", registry, [])],
      startup: { deadlineMs: 1_000 },
    })), "CLOCK_UNSAFE");

    const invalidStartHost = makeHost({
      currentVersion: 1,
      clockReadings: [
        { wallTimeMs: 110, monotonicMs: 110, clockFingerprint: "clock:test" },
        { wallTimeMs: 120, monotonicMs: 120, clockFingerprint: "bad clock" },
        { wallTimeMs: 130, monotonicMs: 130, clockFingerprint: "clock:test" },
      ],
    });
    const invalidStartRuntime = await syntheticFactory(registry)({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: invalidStartHost.host,
      compositionPlan: syntheticPlan(registry),
      adapters: [makeAdapter("model", registry, []), makeAdapter("session", registry, [])],
      startup: { deadlineMs: 1_000 },
    });
    const invalidStartReceipt = await invalidStartRuntime.shutdown({ deadlineMs: 1_000 });
    expect(invalidStartReceipt).toMatchObject({
      state: "failed",
      errorCode: "SHUTDOWN_INCOMPLETE",
      storageFlushed: true,
      incompleteAdapterIds: [],
      completedAt: { wallTimeMs: 130, monotonicMs: 130, clockFingerprint: "clock:test" },
    });

    const regressingFinalHost = makeHost({
      currentVersion: 1,
      clockReadings: [
        { wallTimeMs: 110, monotonicMs: 110, clockFingerprint: "clock:test" },
        { wallTimeMs: 120, monotonicMs: 120, clockFingerprint: "clock:test" },
        { wallTimeMs: 115, monotonicMs: 115, clockFingerprint: "clock:test" },
      ],
    });
    const regressingRuntime = await syntheticFactory(registry)({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: regressingFinalHost.host,
      compositionPlan: syntheticPlan(registry),
      adapters: [makeAdapter("model", registry, []), makeAdapter("session", registry, [])],
      startup: { deadlineMs: 1_000 },
    });
    const regressingReceipt = await regressingRuntime.shutdown({ deadlineMs: 1_000 });
    expect(regressingReceipt).toMatchObject({
      state: "failed",
      errorCode: "SHUTDOWN_INCOMPLETE",
      completedAt: { wallTimeMs: 120, monotonicMs: 120, clockFingerprint: "clock:test" },
    });
  });

  it("CASE-16 shares same-deadline Promise/receipt identity and rejects conflicting replay", async () => {
    const registry = syntheticRegistry();
    const baseScheduler = createRuntimeLifecycleScheduler();
    let schedulerCalls = 0;
    const scheduler: RuntimeLifecycleScheduler = Object.freeze({
      async race<T>(input: Readonly<{
        phase: "startup" | "shutdown";
        deadlineMs: number;
        signal?: AbortSignal;
        operation: () => Promise<T>;
      }>) {
        schedulerCalls += 1;
        return baseScheduler.race(input);
      },
    });
    let gate: RuntimeOperationGate | undefined;
    const modelBase = makeAdapter("model", registry, []);
    const model: RuntimeAdapter = {
      ...modelBase,
      async attach(input) {
        gate = input.operations;
        return modelBase.attach.call(this, input);
      },
    };
    const hostHarness = makeHost({ currentVersion: 1 });
    const baseClockNow = hostHarness.host.clock.now.bind(hostHarness.host.clock);
    let clockCalls = 0;
    let runtimeRef: Awaited<ReturnType<ReturnType<typeof syntheticFactory>>> | undefined;
    let reentrantShutdown: Promise<unknown> | undefined;
    (hostHarness.host.clock as { now: PrologueHost["clock"]["now"] }).now = () => {
      const reading = baseClockNow();
      clockCalls += 1;
      if (clockCalls === 2) {
        reentrantShutdown = runtimeRef!.shutdown({ deadlineMs: 1_000 });
      }
      return reading;
    };
    const runtime = await syntheticFactory(registry, { lifecycleScheduler: scheduler })({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: hostHarness.host,
      compositionPlan: syntheticPlan(registry),
      adapters: [model, makeAdapter("session", registry, [])],
      startup: { deadlineMs: 1_000 },
    });
    runtimeRef = runtime;
    expectCode(await rejectedValue(runtime.shutdown({ deadlineMs: 0 })),
      "RUNTIME_OPTIONS_INVALID");
    expectCode(await rejectedValue(runtime.shutdown({
      deadlineMs: 1_000,
      signal: new AbortController().signal,
    } as never)), "RUNTIME_OPTIONS_INVALID");
    expect(runtime.state).toBe("ready");
    expect(schedulerCalls).toBe(1);
    const permit = gate!.begin({ kind: "operation", id: "hold", revision: 1 });
    const first = runtime.shutdown({ deadlineMs: 1_000 });
    const same = runtime.shutdown({ deadlineMs: 1_000 });
    expect(reentrantShutdown).toBe(first);
    expect(same).toBe(first);
    expectCode(await rejectedValue(runtime.shutdown({ deadlineMs: 2_000 })),
      "IDEMPOTENCY_CONFLICT");
    expect(schedulerCalls).toBe(2);
    permit.complete();
    const firstReceipt = await first;
    const sameReceipt = await same;
    expect(sameReceipt).toBe(firstReceipt);
    expect(schedulerCalls).toBe(2);
  });

  it("CASE-17 isolates equal local IDs by Host-derived owner and namespace", async () => {
    const registry = syntheticRegistry();
    const firstHost = makeHost({
      currentVersion: 1,
      ownerSubjectId: "owner:a",
      runtimeInstanceId: "runtime:a",
    });
    const secondHost = makeHost({
      currentVersion: 1,
      ownerSubjectId: "owner:b",
      runtimeInstanceId: "runtime:b",
    });
    const start = (host: PrologueHost) => syntheticFactory(registry)({
      app: { appId: "prologue.same", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host,
      compositionPlan: syntheticPlan(registry),
      adapters: [makeAdapter("model", registry, []), makeAdapter("session", registry, [])],
      startup: { deadlineMs: 1_000 },
    });
    const [first, second] = await Promise.all([start(firstHost.host), start(secondHost.host)]);
    expect(first.identity.ownerSubjectId).toBe("owner:a");
    expect(second.identity.ownerSubjectId).toBe("owner:b");
    expect(first.identity.namespaceDigest).not.toBe(second.identity.namespaceDigest);
    expect((firstHost.leaseInputs[0] as { owner: unknown }).owner).toEqual({
      appId: "prologue.same",
      ownerSubjectId: "owner:a",
    });
    expect((secondHost.leaseInputs[0] as { owner: unknown }).owner).toEqual({
      appId: "prologue.same",
      ownerSubjectId: "owner:b",
    });
    expect((firstHost.migrationInputs[0] as { namespace: string }).namespace)
      .toBe(first.identity.namespaceDigest);
    expect((secondHost.migrationInputs[0] as { namespace: string }).namespace)
      .toBe(second.identity.namespaceDigest);
  });

  it("CASE-18 treats MemoryHost/Tauri-shaped doubles as PrologueHost without upgrading current authority", async () => {
    const registry = syntheticRegistry();
    const tauriShaped = makeHost({ currentVersion: 1 });
    Object.assign(tauriShaped.host as object, {
      hostKind: "tauri",
      __TAURI_INTERNALS__: Object.freeze({ marker: true }),
    });
    const runtime = await syntheticFactory(registry)({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: tauriShaped.host,
      compositionPlan: syntheticPlan(registry),
      adapters: [makeAdapter("model", registry, []), makeAdapter("session", registry, [])],
      startup: { deadlineMs: 1_000 },
    });
    expect(runtime.state).toBe("ready");

    const current = getCurrentRuntimeModuleRegistrySnapshot();
    const currentPlan = resolveRuntimePreset({
      request: { preset: "model_only" },
      moduleRegistry: current,
    });
    const untouched = makeHost();
    Object.assign(untouched.host as object, { hostKind: "tauri", extraCapabilities: true });
    expectCode(await rejectedValue(createRuntime({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: untouched.host,
      compositionPlan: currentPlan,
      adapters: [],
      startup: { deadlineMs: 1_000 },
    })), "RUNTIME_OPTIONS_INVALID");
    expect(untouched.calls).toEqual([]);
  });

  it("CASE-19 snapshots metadata/results and binds attach/detach receivers against caller mutation", async () => {
    const registry = syntheticRegistry();
    const mutablePlan = clone(syntheticPlan(registry)) as RuntimeCompositionPlan;
    const mutableApp = {
      appId: "prologue.original",
      appVersion: "1.0.0",
      dataCompatibilityVersion: 1,
    };
    const mutableManifest = clone(completeManifest()) as HostCapabilityManifest;
    const harness = makeHost({ manifest: mutableManifest, currentVersion: 1 });
    const handshakePending = deferred<ReturnType<typeof makeHandshakeReceipt>>();
    const handshakeReached = deferred<void>();
    let request: HostHandshakeRequest | undefined;
    (harness.host as unknown as { handshake: PrologueHost["handshake"] }).handshake =
      async (input) => {
        request = input;
        handshakeReached.resolve(undefined);
        return handshakePending.promise;
      };

    const modelDescriptor = registry.descriptors.find(({ module }) => module === "model");
    if (!modelDescriptor || modelDescriptor.availability !== "implemented") {
      throw new Error("missing model descriptor");
    }
    const modelCapabilities = clone(modelDescriptor.requiredHostCapabilities) as HostCapabilityRequest[];
    let attachReceiverMatches = false;
    let detachReceiverMatches = false;
    let attachment: RuntimeAdapterAttachment | undefined;
    const originalDetach = async function (this: RuntimeAdapterAttachment): Promise<void> {
      detachReceiverMatches = this === attachment;
    };
    const model: RuntimeAdapter = {
      module: "model",
      adapterId: "model-adapter",
      version: "1.0.0",
      fingerprint: modelDescriptor.implementationFingerprint,
      requiredCapabilities: modelCapabilities,
      async attach() {
        attachReceiverMatches = this === model;
        attachment = {
          module: "model",
          adapterId: "model-adapter",
          fingerprint: modelDescriptor.implementationFingerprint,
          detach: originalDetach,
        };
        return attachment;
      },
    };
    const session = makeAdapter("session", registry, []);
    const runtimePromise = syntheticFactory(registry)({
      app: mutableApp,
      host: harness.host,
      compositionPlan: mutablePlan,
      adapters: [model, session],
      startup: { deadlineMs: 1_000 },
    });
    await handshakeReached.promise;
    mutableApp.appId = "prologue.mutated";
    (mutablePlan.requestedModules as RuntimeModuleId[]).reverse();
    modelCapabilities.length = 0;
    Object.assign(model as unknown as {
      module: string;
      adapterId: string;
      version: string;
      fingerprint: string;
      attach: RuntimeAdapter["attach"];
    }, {
      module: "session",
      adapterId: "mutated-adapter",
      version: "9.9.9",
      fingerprint: "mutated:fingerprint",
      attach: async () => {
        throw new Error("mutated callable must not run");
      },
    });
    handshakePending.resolve(makeHandshakeReceipt(request!, mutableManifest));
    const runtime = await runtimePromise;
    expect(runtime.identity.app.appId).toBe("prologue.original");
    expect(attachReceiverMatches).toBe(true);
    expect(runtime.capabilityTruth.effectiveModules.find(({ module }) => module === "model"))
      .toMatchObject({ implementationFingerprint: "fixture-module:model:v1" });
    expect(attachment).toBeDefined();
    Object.assign(attachment as unknown as {
      adapterId: string;
      fingerprint: string;
      detach: RuntimeAdapterAttachment["detach"];
    }, {
      adapterId: "mutated-attachment",
      fingerprint: "mutated:attachment",
      detach: async () => {
        throw new Error("mutated detach must not run");
      },
    });
    (mutableManifest.capabilities as HostCapabilityManifest["capabilities"][number][]).length = 0;
    expect(runtime.hostCapabilities.capabilities).not.toHaveLength(0);
    const receipt = await runtime.shutdown({ deadlineMs: 1_000 });
    expect(receipt.state).toBe("stopped");
    expectCode((() => {
      try {
        runtime.projectModule({ schemaVersion: 1, module: "model" });
      } catch (error: unknown) {
        return error;
      }
      throw new Error("expected rejection");
    })(), "RUNTIME_NOT_READY");
    expect(detachReceiverMatches).toBe(true);
    expect(Object.isFrozen(runtime.hostCapabilities.capabilities)).toBe(true);
    expect(Object.isFrozen(receipt.completedAt)).toBe(true);
  });

  it("CASE-21 leftover projectModule is closed, Host-zero, and fail-closed after shutdown", async () => {
    expect(MODULE_PROJECTION_FIXTURE.fixtureId).toBe("FX-ITEM-02-022");
    const registry = syntheticRegistry();
    const harness = makeHost();
    const runtime = await syntheticFactory(registry)({
      app: { appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
      host: harness.host,
      compositionPlan: syntheticPlan(registry),
      adapters: [
        makeAdapter("model", registry, []),
        makeAdapter("session", registry, []),
      ],
      startup: { deadlineMs: 1_000 },
    });
    const hostCallsAfterReady = harness.calls.length;
    for (const row of MODULE_PROJECTION_FIXTURE.cases) {
      if (row.afterShutdown) {
        const receipt = await runtime.shutdown({ deadlineMs: 1_000 });
        expect(receipt.state).toBe("stopped");
      }
      const input = row.input ?? {
        schemaVersion: 1,
        module: row.module,
      };
      if (typeof row.expected.code === "string") {
        expectCode((() => {
          try {
            runtime.projectModule(input as never);
          } catch (error: unknown) {
            return error;
          }
          throw new Error(`expected ${row.id} to fail`);
        })(), row.expected.code);
        continue;
      }
      expect(runtime.projectModule(input as never)).toEqual(row.expected);
    }
    expect(harness.calls.length).toBeGreaterThanOrEqual(hostCallsAfterReady);
    expect(harness.calls.slice(hostCallsAfterReady).every((call) => call === "clock")).toBe(true);
  });

  it("CASE-20 keeps exact source exports and avoids duplicate owners, system clocks, parallel attach, and discovery", () => {
    const createSource = readFileSync(
      new URL("../../src/composition/create-runtime.ts", import.meta.url),
      "utf8",
    );
    const lifecycle = readFileSync(
      new URL("../../src/composition/core/runtime-lifecycle.ts", import.meta.url),
      "utf8",
    );
    expect(Object.keys(createRuntimeSource).sort()).toEqual(["createRuntime", "createRuntimeFactory"]);
    expect(Object.keys(lifecycleSource)).toEqual(["createRuntimeLifecycleController"]);
    expect(`${createSource}\n${lifecycle}`).not.toMatch(
      /Date\.now|new Date|performance\.|process\.|Promise\.all|readFile|readdir|fixture/i,
    );
    expect(lifecycle).not.toMatch(
      /function\s+(?:validateClockReading|assertClockContinuity|validateOperationRef)\s*\(/,
    );
    expect(createSource).toContain("getCurrentRuntimeModuleRegistrySnapshot");
    expect(createSource).toContain("getCurrentRuntimeMigrationCatalog");
    expect(createSource).not.toMatch(/atomicStore|journalStore|secureContent|authorizedRoot|policyReceipt/);
    const firstCatalog = getCurrentRuntimeMigrationCatalog();
    const secondCatalog = getCurrentRuntimeMigrationCatalog();
    expect(firstCatalog).toEqual([{
      stepId: "runtime-schema.compat-epoch:0-1",
      fromVersion: 0,
      toVersion: 1,
    }]);
    expect(Object.isFrozen(firstCatalog)).toBe(true);
    expect(Object.isFrozen(firstCatalog[0])).toBe(true);
    expect(secondCatalog).not.toBe(firstCatalog);
  });
});
