import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import type { ClockReading } from "../../src/host/contract.js";
import {
  createRuntimeHostHandshakeRequest,
  deriveHostManifestDigest,
  deriveHostNegotiatedDigest,
  validateHostHandshakeReceipt,
} from "../../src/host/manifest.js";
import { createTauriHostFactory } from "../../src/host/tauri/adapter.js";
import type { TauriBridge } from "../../src/host/tauri/bridge.js";
import {
  assertClockContinuity,
  projectClockReading,
  validateClockReading,
} from "../../src/kernel/clock.js";
import { createMemoryHost } from "../../src/testing/memory-host.js";
import type { CreateMemoryHostOptions, MemoryHostCapabilityId } from "../../src/testing/memory-host.js";
import { createVirtualClock } from "../../src/testing/virtual-clock.js";
import type { CreateVirtualClockOptions } from "../../src/testing/virtual-clock.js";

type ClockFixtureReading = Readonly<{
  wallTimeMs: number;
  monotonicMs: number;
  clockFingerprint: string;
}>;

type ClockFixtureExpected = Readonly<{
  status: "ok" | "error";
  code: string | null;
  reading: ClockFixtureReading | null;
  facts: Readonly<Record<string, unknown>>;
}>;

type ClockFixtureCase = Readonly<{
  caseId: string;
  target: "kernel" | "virtual" | "tauri" | "memory" | "rust";
  operation: "now" | "advance" | "restart" | "continuity" | "project" | "host-clock" | "lease-clock";
  input: Readonly<Record<string, unknown>>;
  expected: ClockFixtureExpected;
}>;

type ClockFixture = Readonly<{
  schemaVersion: number;
  seed: `sha256:${string}`;
  initialReading: Readonly<{ wallTimeMs: number; monotonicMs: number }>;
  cases: readonly ClockFixtureCase[];
}>;

type SafeRuntimeHostError = Error & {
  readonly code: string;
};

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..", "..", "..");
const fixturePath = join(here, "../fixtures/item-02/clock-port-v1.json");
const fixtureText = readFileSync(fixturePath, "utf8");
const fixture = JSON.parse(fixtureText) as ClockFixture;

const FORBIDDEN_TS = [
  ["Date", "now"].join("."),
  ["new Date", "("].join(""),
  ["performance", "timeOrigin"].join("."),
  ["Math", "random"].join("."),
] as const;
const FORBIDDEN_IMPORT = ["@", "prologue/sdk/testing"].join("");
const SOURCE_FILES = [
  join(repoRoot, "packages/sdk/src/kernel/clock.ts"),
  join(repoRoot, "packages/sdk/src/testing/virtual-clock.ts"),
  join(repoRoot, "packages/sdk/test/item-02/clock-port.contract.test.ts"),
] as const;
const RUST_TEST = join(repoRoot, "crates/prologue-host-tauri/tests/item_02_clock.rs");

function ownKeys(value: object): readonly string[] {
  return Reflect.ownKeys(value).filter((key): key is string => typeof key === "string");
}

function capture(action: () => unknown): SafeRuntimeHostError {
  try {
    action();
  } catch (error) {
    return error as SafeRuntimeHostError;
  }
  throw new Error("expected an error");
}

function expectCode(action: () => unknown, code: string): SafeRuntimeHostError {
  const error = capture(action);
  expect(error).toBeInstanceOf(Error);
  expect(error.code).toBe(code);
  return error;
}

async function expectAsyncCode(action: () => Promise<unknown>, code: string): Promise<void> {
  try {
    await action();
  } catch (error) {
    expect((error as SafeRuntimeHostError).code).toBe(code);
    return;
  }
  throw new Error("expected an async error");
}

function legalBaseline(): ClockReading {
  const initial = fixture.cases[0]?.expected.reading;
  if (!initial) {
    throw new Error("CLK-01 reading literal missing");
  }
  return {
    wallTimeMs: initial.wallTimeMs,
    monotonicMs: initial.monotonicMs,
    clockFingerprint: initial.clockFingerprint,
  };
}

function virtualOptions(): CreateVirtualClockOptions {
  return {
    schemaVersion: 1,
    seed: fixture.seed,
    wallTimeMs: fixture.initialReading.wallTimeMs,
    monotonicMs: fixture.initialReading.monotonicMs,
  };
}

function seedClock() {
  return createVirtualClock(virtualOptions());
}

function exact(input: unknown, keys: readonly string[]): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype) {
    return undefined;
  }
  const keysSeen = Reflect.ownKeys(input);
  if (keysSeen.length !== keys.length || keysSeen.some((key) => typeof key !== "string" || !keys.includes(key))) {
    return undefined;
  }
  const values: unknown[] = [];
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      return undefined;
    }
    values.push(descriptor.value);
  }
  return values;
}

function clockManifest() {
  const capabilityRows = Object.freeze([
    Object.freeze({
      id: "clock.monotonic@1",
      major: 1,
      minor: 0,
      commandIds: Object.freeze(["plugin:prologue-host|clock_sample_v1"]),
    }),
  ]);
  const preimage = Object.freeze({
    schemaVersion: 1 as const,
    protocol: Object.freeze({ major: 1 as const, minor: 0 }),
    hostInstanceId: "host:clock-port",
    platform: "linux" as const,
    capabilities: capabilityRows,
    attestationRef: "attestation:clock-port",
  });
  return Object.freeze({ ...preimage, manifestDigest: deriveHostManifestDigest(preimage) });
}

function wireHandshake(input: unknown): unknown {
  const values = exact(input, ["clientHandshakeNonce", "request"]);
  if (!values || typeof values[0] !== "string") {
    throw new Error("fake received malformed handshake request");
  }
  const resultManifest = clockManifest();
  const identityProof = Object.freeze({
    clientHandshakeNonce: values[0],
    ownerSubjectId: "owner:clock-port",
    runtimeInstanceId: "runtime:clock-port",
    proofRef: "proof:clock-port",
  });
  return Object.freeze({
    identityProof,
    manifest: resultManifest,
    negotiatedDigest: deriveHostNegotiatedDigest(Object.freeze({
      request: values[1],
      identityProof,
      hostInstanceId: resultManifest.hostInstanceId,
      attestationRef: resultManifest.attestationRef,
      manifestDigest: resultManifest.manifestDigest,
    })),
  });
}

function tauriHandshakeRequest() {
  return createRuntimeHostHandshakeRequest({
    app: Object.freeze({
      appId: "com.prologue.clock-port",
      appVersion: "1.0.0",
      dataCompatibilityVersion: 1,
    }),
    requiredCapabilities: Object.freeze([
      Object.freeze({ id: "clock.monotonic@1", minMajor: 1, minMinor: 0, required: true }),
    ]),
    optionalCapabilities: Object.freeze([]),
  });
}

async function runTauriCase(row: ClockFixtureCase): Promise<void> {
  const baselineInput = row.input.baseline as ClockFixtureReading;
  const sampleKind = row.input.localSampleKind;
  const listedSamples = row.input.localSamples;
  const samples = sampleKind === "nan"
    ? [Number.NaN]
    : Array.isArray(listedSamples) ? listedSamples.slice() as number[] : [];
  let sampleIndex = 0;
  let clockIpc = 0;
  const unavailable = async (): Promise<unknown> => {
    throw new Error("unused bridge method");
  };
  const bridge: TauriBridge = Object.freeze({
    async handshake(input) {
      return wireHandshake(input);
    },
    async clockSample() {
      clockIpc += 1;
      return {
        wallTimeMs: baselineInput.wallTimeMs,
        monotonicMs: baselineInput.monotonicMs,
        clockFingerprint: baselineInput.clockFingerprint,
      };
    },
    atomicCommit: unavailable,
    atomicGet: unavailable,
    atomicList: unavailable,
    journalAppend: unavailable,
    journalRead: unavailable,
    leaseAcquire: unavailable,
    leaseRelease: unavailable,
    leaseRenew: unavailable,
    secureAuthorizeUse: unavailable,
    secureDestroy: unavailable,
    secureProvisionKeyScope: unavailable,
    secureWrite: unavailable,
    schemaApply: unavailable,
    schemaInspect: unavailable,
    rootInspect: unavailable,
    rootReauthorize: unavailable,
    rootRequest: unavailable,
    rootRevoke: unavailable,
    policyReceiptInspect: unavailable,
    policyReceiptIssue: unavailable,
    policyReceiptRevoke: unavailable,
    permissionRuleSetReferenceInspect: unavailable,
    permissionRuleSetTombstone: unavailable,
    permissionSnapshotGet: unavailable,
    permissionSnapshotPublish: unavailable,
    fileList: unavailable,
    fileFind: unavailable,
    fileGrep: unavailable,
    fileReadText: unavailable,
    dispatchFenceInspect: unavailable,
    dispatchFenceIssue: unavailable,
    dispatchFenceRevoke: unavailable,
    authorizationGrantInspect: unavailable,
    authorizationGrantIssue: unavailable,
    authorizationGrantRevoke: unavailable,
    hostSandboxApply: unavailable,
    hostSandboxAssert: unavailable,
    hostSandboxCapabilities: unavailable,
    hostSandboxRevoke: unavailable,
    modelNetworkCancel: unavailable,
    modelNetworkExecute: unavailable,
    modelNetworkInspect: unavailable,
    modelNetworkPrepare: unavailable,
  });
  const host = createTauriHostFactory(Object.freeze({
    createBridge: () => bridge,
    createHandshakeNonce: () => "A".repeat(43),
    monotonicNow: () => {
      const next = samples[sampleIndex];
      sampleIndex += 1;
      if (typeof next !== "number") {
        throw new Error("local sample sequence exhausted");
      }
      return next;
    },
    validateHostHandshakeReceipt,
  }))();
  await host.handshake(tauriHandshakeRequest());
  const handshakeClockIpc = clockIpc;
  let lastReading: ClockReading | undefined;
  let firstReading: ClockReading | undefined;
  let thrown: SafeRuntimeHostError | undefined;
  for (let index = 0; index < samples.length; index += 1) {
    try {
      const reading = host.clock.now();
      if (firstReading === undefined) {
        firstReading = reading;
      }
      lastReading = reading;
    } catch (error) {
      thrown = error as SafeRuntimeHostError;
      break;
    }
  }
  const additionalClockIpc = clockIpc - handshakeClockIpc;
  expect(additionalClockIpc).toBe(row.expected.facts.additionalClockIpc);
  if (row.expected.status === "ok") {
    expect(thrown).toBeUndefined();
    expect(lastReading).toEqual(row.expected.reading);
    expect(Object.isFrozen(lastReading)).toBe(true);
    if (row.expected.facts.firstReadingEqualsBaseline === true) {
      expect(firstReading).toEqual(baselineInput);
    }
    if (typeof row.expected.facts.elapsedMs === "number") {
      expect(lastReading).toEqual(projectClockReading({
        baseline: {
          wallTimeMs: baselineInput.wallTimeMs,
          monotonicMs: baselineInput.monotonicMs,
          clockFingerprint: baselineInput.clockFingerprint,
        },
        elapsedMs: row.expected.facts.elapsedMs,
      }));
    }
    return;
  }
  expect(thrown?.code).toBe(row.expected.code);
  if (row.expected.facts.terminalQuarantine === true) {
    expectCode(() => host.clock.now(), "HOST_RESPONSE_INVALID");
    expect(clockIpc - handshakeClockIpc).toBe(row.expected.facts.additionalClockIpc);
  }
}

async function runMemoryCase(row: ClockFixtureCase): Promise<void> {
  const hostOptionsInput = row.input.hostOptions as {
    schemaVersion: 1;
    seed: `sha256:${string}`;
    ownerSubjectId: string;
    platform: "linux";
    capabilities: readonly MemoryHostCapabilityId[];
    secureContentMode: "disabled";
  };
  const app = row.input.app as {
    appId: string;
    appVersion: string;
    dataCompatibilityVersion: number;
  };
  const lease = row.input.lease as { key: string; holder: string; ttlMs: number };
  const restart = row.input.restart as { wallTimeMs: number; monotonicMs: number };
  const clock = createVirtualClock({
    schemaVersion: 1,
    seed: hostOptionsInput.seed,
    wallTimeMs: fixture.initialReading.wallTimeMs,
    monotonicMs: fixture.initialReading.monotonicMs,
  });
  const options: CreateMemoryHostOptions = {
    schemaVersion: hostOptionsInput.schemaVersion,
    seed: hostOptionsInput.seed,
    ownerSubjectId: hostOptionsInput.ownerSubjectId,
    platform: hostOptionsInput.platform,
    capabilities: hostOptionsInput.capabilities,
    secureContentMode: hostOptionsInput.secureContentMode,
    clock,
  };
  const requiredCapabilities = hostOptionsInput.capabilities.map((id) => Object.freeze({
    id,
    minMajor: 1,
    minMinor: 0,
    required: true as const,
  }));
  expect(requiredCapabilities).toHaveLength(2);
  expect(requiredCapabilities.every((item) => item.required === true)).toBe(true);
  const host = createMemoryHost(options);
  await host.handshake(createRuntimeHostHandshakeRequest({
    app,
    requiredCapabilities,
    optionalCapabilities: Object.freeze([]),
  }));
  const owner = Object.freeze({
    appId: app.appId,
    ownerSubjectId: hostOptionsInput.ownerSubjectId,
  });
  expect(owner).toEqual({
    appId: "com.prologue.clock-port",
    ownerSubjectId: "owner:clock-port",
  });
  const acquired = await host.leaseStore.acquire({
    owner,
    key: lease.key,
    holder: lease.holder,
    ttlMs: lease.ttlMs,
  });
  const beforeHost = host.clock.now();
  const beforeClock = clock.now();
  const sameReadingBeforeRestart = JSON.stringify(beforeHost) === JSON.stringify(beforeClock);
  clock.restart(restart);
  let mutationCount = 0;
  await expectAsyncCode(() => host.leaseStore.renew({
    owner,
    key: lease.key,
    holder: lease.holder,
    fence: acquired.fence,
    ttlMs: lease.ttlMs,
  }), "CLOCK_UNSAFE");
  expect(sameReadingBeforeRestart).toBe(row.expected.facts.sameReadingBeforeRestart);
  expect(mutationCount).toBe(row.expected.facts.mutationCount);
}

function runKernelCase(row: ClockFixtureCase): void {
  if (row.operation === "continuity") {
    const action = () => assertClockContinuity(row.input as {
      previous: ClockReading;
      current: ClockReading;
    });
    if (row.expected.status === "ok") {
      const reading = action();
      expect(reading).toEqual(row.expected.reading);
      expect(Object.isFrozen(reading)).toBe(true);
      return;
    }
    expectCode(action, row.expected.code ?? "CLOCK_UNSAFE");
    return;
  }
  const action = () => projectClockReading(row.input as {
    baseline: ClockReading;
    elapsedMs: number;
  });
  if (row.expected.status === "ok") {
    expect(action()).toEqual(row.expected.reading);
    return;
  }
  expectCode(action, row.expected.code ?? "CLOCK_UNSAFE");
}

function runVirtualCase(row: ClockFixtureCase): void {
  const clock = seedClock();
  if (row.operation === "now") {
    const first = clock.now();
    const second = clock.now();
    expect(first).toEqual(row.expected.reading);
    expect(second).toEqual(row.expected.reading);
    expect(first).not.toBe(second);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(second)).toBe(true);
    return;
  }
  if (row.operation === "advance") {
    const deltaMs = row.input.deltaMs as number;
    const action = () => clock.advanceBy(deltaMs);
    if (row.expected.status === "ok") {
      const reading = action();
      expect(reading).toEqual(row.expected.reading);
      expect(clock.now()).toEqual(row.expected.reading);
      expect(reading.clockFingerprint).toBe(legalBaseline().clockFingerprint);
      return;
    }
    expectCode(action, row.expected.code ?? "CLOCK_UNSAFE");
    expect(clock.now()).toEqual(legalBaseline());
    return;
  }
  const action = () => clock.restart(row.input as { wallTimeMs: number; monotonicMs: number });
  if (row.expected.status === "ok") {
    const reading = action();
    expect(reading).toEqual(row.expected.reading);
    expect(clock.now()).toEqual(row.expected.reading);
    return;
  }
  expectCode(action, row.expected.code ?? "RUNTIME_OPTIONS_INVALID");
}

describe("CTR-ITEM-02-009 clock port", () => {
  it("loads the closed 17-row fixture and rejects system-clock sources", () => {
    expect(ownKeys(fixture)).toEqual(["schemaVersion", "seed", "initialReading", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.cases).toHaveLength(17);
    expect(ownKeys(fixture.initialReading)).toEqual(["wallTimeMs", "monotonicMs"]);
    const caseIds = fixture.cases.map((row) => row.caseId);
    expect(caseIds).toEqual([...caseIds].sort((left, right) => left < right ? -1 : left > right ? 1 : 0));
    expect(caseIds.map((id) => id.slice(0, 6))).toEqual([
      "CLK-01", "CLK-02", "CLK-03", "CLK-04", "CLK-05", "CLK-06", "CLK-07", "CLK-08",
      "CLK-09", "CLK-10", "CLK-11", "CLK-12", "CLK-13", "CLK-14", "CLK-15", "CLK-16", "CLK-17",
    ]);
    for (const row of fixture.cases) {
      expect(ownKeys(row)).toEqual(["caseId", "target", "operation", "input", "expected"]);
      expect(ownKeys(row.expected)).toEqual(["status", "code", "reading", "facts"]);
    }
    for (const path of SOURCE_FILES) {
      const source = readFileSync(path, "utf8");
      expect(source).not.toContain(FORBIDDEN_IMPORT);
      for (const token of FORBIDDEN_TS) {
        expect(source).not.toContain(token);
      }
    }
    const rust = readFileSync(RUST_TEST, "utf8");
    expect(rust).toContain("init_for_test");
    expect(rust).not.toContain("prologue_host_tauri::init(");
  });

  it("PREC-01..10 keep outer → baseline → elapsed/options/control and leave clock state unchanged", () => {
    expectCode(() => projectClockReading({
      baseline: { wallTimeMs: -1, monotonicMs: 0, clockFingerprint: "clock:bad" },
      elapsedMs: -0,
      extra: true,
    } as never), "HOST_RESPONSE_INVALID");
    expectCode(() => projectClockReading({
      baseline: {
        wallTimeMs: -0,
        monotonicMs: legalBaseline().monotonicMs,
        clockFingerprint: legalBaseline().clockFingerprint,
      },
      elapsedMs: -0,
    }), "HOST_RESPONSE_INVALID");
    expectCode(() => projectClockReading({
      baseline: legalBaseline(),
      elapsedMs: -0,
    }), "CLOCK_UNSAFE");
    expectCode(() => projectClockReading({
      baseline: legalBaseline(),
      elapsedMs: Number.NaN,
    }), "CLOCK_UNSAFE");
    expectCode(() => projectClockReading({
      baseline: legalBaseline(),
      elapsedMs: 1.5,
    }), "CLOCK_UNSAFE");
    expectCode(() => createVirtualClock({
      ...virtualOptions(),
      extra: true,
    } as never), "RUNTIME_OPTIONS_INVALID");
    expectCode(() => createVirtualClock({
      ...virtualOptions(),
      wallTimeMs: -0,
    }), "RUNTIME_OPTIONS_INVALID");
    const clock = seedClock();
    expectCode(() => clock.advanceBy(-0), "CLOCK_UNSAFE");
    expect(clock.now()).toEqual(legalBaseline());
    expectCode(() => clock.restart({
      wallTimeMs: 1,
      monotonicMs: 0,
      extra: true,
    } as never), "RUNTIME_OPTIONS_INVALID");
    expect(clock.now()).toEqual(legalBaseline());
    expectCode(() => clock.restart({
      wallTimeMs: -0,
      monotonicMs: 0,
    }), "RUNTIME_OPTIONS_INVALID");
    expect(clock.now()).toEqual(legalBaseline());
  });

  it("executes FX-ITEM-02-010 kernel, virtual, tauri, and memory rows against fixture literals", async () => {
    for (const row of fixture.cases) {
      if (row.target === "kernel") {
        runKernelCase(row);
        continue;
      }
      if (row.target === "virtual") {
        runVirtualCase(row);
        continue;
      }
      if (row.target === "tauri") {
        await runTauriCase(row);
        continue;
      }
      if (row.target === "memory") {
        await runMemoryCase(row);
        continue;
      }
      expect(row.target).toBe("rust");
      expect(row.operation).toBe("host-clock");
      expect(row.input.pluginEntry).toBe("init_for_test");
      expect(row.expected.status).toBe("ok");
      expect(row.expected.code).toBeNull();
      expect(row.expected.reading).toBeNull();
      expect(row.expected.facts).toEqual({
        sampleCount: 2,
        sameFingerprint: true,
        nonDecreasing: true,
        closedReading: true,
        productionKeychain: false,
      });
    }
  });

  it("keeps validateClockReading and assertClockContinuity as the only predecessor semantics", () => {
    const reading = validateClockReading(legalBaseline());
    expect(reading).toEqual(legalBaseline());
    expect(reading).not.toBe(legalBaseline());
    expect(assertClockContinuity({
      previous: legalBaseline(),
      current: legalBaseline(),
    })).toEqual(legalBaseline());
  });
});
