import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { resolveExecutionProfileRegistryV1 } from "../../src/agent/core/application/resolve-execution-profile-registry.js";
import { createAgentRunV1 } from "../../src/agent/core/domain/run.js";
import { createStrategyCoreGateInputV1 } from "../../src/composition/strategy-core-gate-input.js";
import { validateStrategyCoreGateInputV1 } from "../../src/composition/strategy-core-gate-conformance.js";
import { createStrategyCoreGateProjectionV1 } from "../../src/composition/strategy-core-gate.js";
import { createStrategyRegistryV1 } from "../../src/composition/strategy-registry.js";
import { resolveStrategiesV1 } from "../../src/composition/strategy-resolution.js";
import { createStrategyResolutionPortV1 } from "../../src/composition/strategy-resolution-port.js";
import { createStandardPresetDescriptorsV1 } from "../../src/composition/standard-preset.js";

type ExactRef = Readonly<{ kind: string; id: string; revision: number }>;
type DescriptorInput = Readonly<Record<string, unknown> & {
  ref: ExactRef;
  slot: string;
}>;
type OverrideInput = Readonly<{ slot: string; strategyRef: ExactRef }>;
type CapabilityModuleInput = Readonly<{
  module: string;
  state: string;
  implementationFingerprint: string;
}>;
type CapabilityTruthInput = Readonly<Record<string, unknown> & {
  effectiveModules: readonly CapabilityModuleInput[];
  receiptDigest: string;
}>;
type CoreProfileInput = Readonly<Record<string, unknown> & {
  profileId: string;
  profileRevision: number;
  status: string;
}>;
type BaselineInput = Readonly<{
  runtimeInstanceId: string;
  runId: string;
  request: Readonly<{
    preset: "standard";
    explicitOverrides: readonly OverrideInput[];
    runtimeDefaults: readonly OverrideInput[];
  }>;
  customDescriptors: readonly DescriptorInput[];
  capabilityTruth: CapabilityTruthInput;
  coreProfile: CoreProfileInput;
  coreProfileDigest: string;
}>;
type BaselineExpected = Readonly<{
  status: "ok";
  runRef: ExactRef;
  registryDigest: string;
  hardBoundaryDigest: string;
  resolutionFingerprint: string;
  resolutionRef: ExactRef;
  inputDigest: string;
  requested: readonly unknown[];
  effective: readonly Readonly<{ slot: string }>[];
  unavailable: readonly Readonly<{ slot: string }>[];
  fallbacks: readonly unknown[];
  locator: Readonly<{ ref: ExactRef; refinementAvailable: boolean }>;
}>;
type FixtureCase = Readonly<{
  id: string;
  operation: string;
  input: Record<string, unknown>;
  expected: Record<string, unknown>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-01-013";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-01/composable-core-v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;

const REQUIRED_IDS = Object.freeze([
  "canonical-agent-run-baseline",
  "legacy-run-resolver",
  "legacy-run-gate",
  "legacy-run-item-07",
  "capability-unavailable",
  "wrong-core-profile",
  "mutated-core-gate",
]);
const SLOT_ORDER = Object.freeze([
  "agent-loop-driver",
  "background-scheduler",
  "compaction",
  "context-pack-assembler",
  "model-resolution",
  "refinement",
  "taskboard-plan-ingestion",
  "tool-scheduler",
  "ui-control",
]);
const HARD_BOUNDARIES = Object.freeze([
  "effect-pipeline",
  "frozen-resolution",
  "host-enforcement",
  "operation-attempt-state",
  "pending-state",
  "policy-evaluator",
  "resource-single-writer",
  "system-tooling",
]);
const STANDARD_ROWS = Object.freeze([
  Object.freeze({ slot: "agent-loop-driver", ownerItemId: "ITEM-08", module: "agent" }),
  Object.freeze({ slot: "background-scheduler", ownerItemId: "ITEM-25", module: "session" }),
  Object.freeze({ slot: "compaction", ownerItemId: "ITEM-11", module: "agent" }),
  Object.freeze({ slot: "context-pack-assembler", ownerItemId: "ITEM-11", module: "agent" }),
  Object.freeze({ slot: "model-resolution", ownerItemId: "ITEM-03", module: "model" }),
  Object.freeze({ slot: "refinement", ownerItemId: "ITEM-08", module: "agent" }),
  Object.freeze({ slot: "taskboard-plan-ingestion", ownerItemId: "ITEM-09", module: "agent" }),
  Object.freeze({ slot: "tool-scheduler", ownerItemId: "ITEM-14", module: "tool" }),
  Object.freeze({ slot: "ui-control", ownerItemId: "ITEM-31", module: "ui-control" }),
]);

const BASELINE_CASE = FIXTURE.cases[0]!;
const BASELINE_INPUT = BASELINE_CASE.input as unknown as BaselineInput;
const BASELINE_EXPECTED = BASELINE_CASE.expected as unknown as BaselineExpected;

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function canonicalCopy(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((row) => canonicalCopy(row));
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    result[key] = canonicalCopy((value as Record<string, unknown>)[key]);
  }
  return result;
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalCopy(value));
}

function taggedDigest(tag: string, value: unknown): string {
  return `sha256:${createHash("sha256").update(tag, "utf8").update(canonicalJson(value), "utf8").digest("hex")}`;
}

function handAuthoredStandardDescriptors(): readonly DescriptorInput[] {
  return STANDARD_ROWS.map((row) => Object.freeze({
    schemaVersion: 1,
    ref: Object.freeze({ kind: "strategy", id: `std-${row.slot}`, revision: 1 }),
    slot: row.slot,
    ownerItemId: row.ownerItemId,
    sourceContractRef: Object.freeze({
      kind: "contract",
      id: "CTR-ITEM-01-026",
      revision: 1,
    }),
    version: "1.0.0",
    availability: "unavailable",
    unavailableReasonCode: "STANDARD_STRATEGY_NOT_ASSEMBLED",
    requiredModules: Object.freeze([row.module]),
    presetTags: Object.freeze(["standard"]),
  }));
}

function sortedDescriptors(rows: readonly DescriptorInput[]): readonly DescriptorInput[] {
  return cloneJson(rows).sort((left, right) => {
    if (left.slot < right.slot) return -1;
    if (left.slot > right.slot) return 1;
    if (left.ref.id < right.ref.id) return -1;
    if (left.ref.id > right.ref.id) return 1;
    return left.ref.revision - right.ref.revision;
  });
}

function independentExpectedDigests(): Readonly<{
  registryDigest: string;
  hardBoundaryDigest: string;
  resolutionFingerprint: string;
  resolutionRef: ExactRef;
  inputDigest: string;
}> {
  const descriptors = sortedDescriptors([
    ...handAuthoredStandardDescriptors(),
    ...BASELINE_INPUT.customDescriptors,
  ]);
  const registryDigest = taggedDigest("prologue-strategy-registry-v1\0", {
    schemaVersion: 1,
    descriptors,
  });
  const hardBoundaryDigest = taggedDigest(
    "prologue-strategy-hard-boundaries-v1\0",
    HARD_BOUNDARIES,
  );
  const resolutionFingerprint = taggedDigest("prologue-strategy-resolution-v1\0", {
    schemaVersion: 1,
    runtimeInstanceId: BASELINE_INPUT.runtimeInstanceId,
    runRef: BASELINE_EXPECTED.runRef,
    preset: "standard",
    registryDigest,
    capabilityTruthDigest: BASELINE_INPUT.capabilityTruth.receiptDigest,
    requested: BASELINE_EXPECTED.requested,
    effective: BASELINE_EXPECTED.effective,
    unavailable: BASELINE_EXPECTED.unavailable,
    fallbacks: BASELINE_EXPECTED.fallbacks,
    hardBoundaryDigest,
  });
  const resolutionRef = Object.freeze({
    kind: "strategy-resolution",
    id: `sr_${resolutionFingerprint.slice("sha256:".length)}`,
    revision: 1,
  });
  const inputDigest = taggedDigest("prologue-strategy-core-gate-v1\0", {
    schemaVersion: 1,
    gateProfile: "runtime-1.0-core",
    coreProfileDigest: BASELINE_INPUT.coreProfileDigest,
    strategyResolutionFingerprint: resolutionFingerprint,
    effectiveSlots: BASELINE_EXPECTED.effective.map((row) => row.slot),
    unavailableSlots: BASELINE_EXPECTED.unavailable.map((row) => row.slot),
  });
  return Object.freeze({
    registryDigest,
    hardBoundaryDigest,
    resolutionFingerprint,
    resolutionRef,
    inputDigest,
  });
}

function canonicalRunRef(): ExactRef {
  const created = createAgentRunV1({
    runId: BASELINE_INPUT.runId,
    sessionRef: { kind: "session", id: "session-composable-1", revision: 1 },
    operationRef: { kind: "operation", id: "operation-composable-1", revision: 1 },
    resolutionReceiptRef: {
      kind: "agent-resolution-receipt",
      id: "agent-resolution-composable-1",
      revision: 1,
    },
    mode: "build",
    nowMs: 1,
    resolutionCommitted: true,
    turnId: "turn-composable-1",
  });
  if (created.status !== "ok") throw new Error("canonical Agent Run factory rejected baseline");
  return created.value.ref;
}

function productStandardDescriptors(): readonly unknown[] {
  const standard = createStandardPresetDescriptorsV1();
  if (standard.status !== "ok") throw new Error("standard descriptor table unavailable");
  expect(standard.value).toEqual(handAuthoredStandardDescriptors());
  return standard.value;
}

function createBaselineRegistry(
  descriptors: readonly unknown[] = [
    ...productStandardDescriptors(),
    ...BASELINE_INPUT.customDescriptors,
  ],
) {
  const registry = createStrategyRegistryV1(descriptors);
  if (registry.status !== "ok") throw new Error(`baseline registry failed: ${registry.code}`);
  return registry.value;
}

function resolveBaseline(input?: Readonly<{
  descriptors?: readonly unknown[];
  request?: unknown;
  capabilityTruth?: unknown;
  runRef?: unknown;
}>) {
  const registry = createBaselineRegistry(input?.descriptors);
  const receipt = resolveStrategiesV1({
    runtimeInstanceId: BASELINE_INPUT.runtimeInstanceId,
    runRef: input?.runRef ?? canonicalRunRef(),
    request: input?.request ?? BASELINE_INPUT.request,
    registry,
    capabilityTruth: input?.capabilityTruth ?? BASELINE_INPUT.capabilityTruth,
  });
  return { registry, receipt };
}

function createBaselinePipeline() {
  const runRef = canonicalRunRef();
  const { registry, receipt } = resolveBaseline({ runRef });
  if (receipt.status !== "ok") throw new Error(`baseline resolution failed: ${receipt.code}`);
  const gate = createStrategyCoreGateInputV1({
    receipt: receipt.value,
    coreProfile: BASELINE_INPUT.coreProfile,
    coreProfileDigest: BASELINE_INPUT.coreProfileDigest,
  });
  if (gate.status !== "ok") throw new Error(`baseline gate failed: ${gate.code}`);
  const conformance = validateStrategyCoreGateInputV1({
    gateInput: gate.value,
    receipt: receipt.value,
    coreProfile: BASELINE_INPUT.coreProfile,
    coreProfileDigest: BASELINE_INPUT.coreProfileDigest,
  });
  if (conformance.status !== "ok") throw new Error("baseline conformance failed");
  const port = createStrategyResolutionPortV1({
    registry,
    capabilityTruth: BASELINE_INPUT.capabilityTruth,
  });
  if (port.status !== "ok") throw new Error("baseline Port factory failed");
  const locator = port.value.resolve({
    runtimeInstanceId: BASELINE_INPUT.runtimeInstanceId,
    runRef,
    request: BASELINE_INPUT.request,
  });
  if (locator.status !== "ok") throw new Error("baseline Port lookup failed");
  let bridgeCalls = 0;
  const bound = resolveExecutionProfileRegistryV1({
    runtime: {
      preset: "default",
      effort: "medium",
      sandboxMode: "read_only",
      refinement: "on",
    },
    chosenLayer: "default",
    runtimeInstanceId: BASELINE_INPUT.runtimeInstanceId,
    runRef,
    resolveStrategies: (raw: unknown) => {
      bridgeCalls += 1;
      const row = raw as Readonly<{ runtimeInstanceId: unknown; runRef: unknown }>;
      return port.value.resolve({
        runtimeInstanceId: row.runtimeInstanceId,
        runRef: row.runRef,
        request: BASELINE_INPUT.request,
      });
    },
  });
  return Object.freeze({
    runRef,
    registry,
    receipt: receipt.value,
    gate: gate.value,
    conformance: conformance.value,
    locator: locator.value,
    bound,
    bridgeCalls,
  });
}

function expectDeepFrozen(value: unknown): void {
  if (value === null || typeof value !== "object") return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && Object.hasOwn(descriptor, "value")) {
      expectDeepFrozen(descriptor.value);
    }
  }
}

function fixtureCase(id: string): FixtureCase {
  const row = FIXTURE.cases.find((candidate) => candidate.id === id);
  if (!row) throw new Error(`missing fixture case ${id}`);
  return row;
}

describe("WO-ITEM-01-015-F canonical Agent Run and Composable Core", () => {
  it("freezes the seven parent case IDs and literal independent canonical-oracle digests", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE).toMatchObject({
      schemaVersion: 1,
      fixtureId: "FX-ITEM-01-013",
      contractVersion: 1,
    });
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
    }
    const oracle = independentExpectedDigests();
    expect({
      registryDigest: BASELINE_EXPECTED.registryDigest,
      hardBoundaryDigest: BASELINE_EXPECTED.hardBoundaryDigest,
      resolutionFingerprint: BASELINE_EXPECTED.resolutionFingerprint,
      resolutionRef: BASELINE_EXPECTED.resolutionRef,
      inputDigest: BASELINE_EXPECTED.inputDigest,
      locatorRef: BASELINE_EXPECTED.locator.ref,
    }).toEqual({
      registryDigest: oracle.registryDigest,
      hardBoundaryDigest: oracle.hardBoundaryDigest,
      resolutionFingerprint: oracle.resolutionFingerprint,
      resolutionRef: oracle.resolutionRef,
      inputDigest: oracle.inputDigest,
      locatorRef: oracle.resolutionRef,
    });
  });

  it("composes the owner-signed Agent Run through registry, resolver, gate, Port, and ITEM-07", () => {
    const pipeline = createBaselinePipeline();
    expect(BASELINE_EXPECTED.status).toBe("ok");
    expect(pipeline.runRef).toEqual(BASELINE_EXPECTED.runRef);
    expect(pipeline.registry.registryDigest).toBe(BASELINE_EXPECTED.registryDigest);
    expect(pipeline.receipt.runRef).toEqual(BASELINE_EXPECTED.runRef);
    expect(pipeline.receipt.requested).toEqual(BASELINE_EXPECTED.requested);
    expect(pipeline.receipt.effective).toEqual(BASELINE_EXPECTED.effective);
    expect(pipeline.receipt.unavailable).toEqual(BASELINE_EXPECTED.unavailable);
    expect(pipeline.receipt.fallbacks).toEqual(BASELINE_EXPECTED.fallbacks);
    expect(pipeline.receipt.hardBoundaryDigest).toBe(BASELINE_EXPECTED.hardBoundaryDigest);
    expect(pipeline.receipt.fingerprint).toBe(BASELINE_EXPECTED.resolutionFingerprint);
    expect(pipeline.receipt.ref).toEqual(BASELINE_EXPECTED.resolutionRef);
    expect(pipeline.gate.inputDigest).toBe(BASELINE_EXPECTED.inputDigest);
    expect(pipeline.conformance).toEqual(pipeline.gate);
    expect(pipeline.locator).toEqual(BASELINE_EXPECTED.locator);
    expect(pipeline.bridgeCalls).toBe(1);
    expect(pipeline.bound.status).toBe("ok");
    if (pipeline.bound.status !== "ok") return;
    expect(pipeline.bound.value.strategyResolutionRef).toEqual(BASELINE_EXPECTED.resolutionRef);
    expect(pipeline.receipt.fallbacks).toHaveLength(1);
    expect(pipeline.receipt.fallbacks[0]?.slot).toBe("refinement");
    expect(pipeline.receipt.requested.find((row) => row.slot === "compaction")?.strategyRef?.id)
      .toBe("custom-compaction-primary");
    expect(pipeline.receipt.effective.find((row) => row.slot === "compaction")).toMatchObject({
      source: "declared_fallback",
      strategyRef: { id: "custom-compaction-fallback" },
    });
    expectDeepFrozen(pipeline.registry);
    expectDeepFrozen(pipeline.receipt);
    expectDeepFrozen(pipeline.gate);
    expectDeepFrozen(pipeline.locator);
    expectDeepFrozen(pipeline.bound);
  });

  it("rejects legacy run at resolver and Core gate boundaries", () => {
    const pipeline = createBaselinePipeline();
    const resolverCase = fixtureCase("legacy-run-resolver");
    expect(resolveStrategiesV1({
      runtimeInstanceId: BASELINE_INPUT.runtimeInstanceId,
      runRef: resolverCase.input.runRef,
      request: BASELINE_INPUT.request,
      registry: pipeline.registry,
      capabilityTruth: BASELINE_INPUT.capabilityTruth,
    })).toEqual(resolverCase.expected);
    const gateCase = fixtureCase("legacy-run-gate");
    const legacyPreimage = {
      schemaVersion: pipeline.receipt.schemaVersion,
      runtimeInstanceId: pipeline.receipt.runtimeInstanceId,
      runRef: gateCase.input.runRef,
      preset: pipeline.receipt.preset,
      registryDigest: pipeline.receipt.registryDigest,
      capabilityTruthDigest: pipeline.receipt.capabilityTruthDigest,
      requested: pipeline.receipt.requested,
      effective: pipeline.receipt.effective,
      unavailable: pipeline.receipt.unavailable,
      fallbacks: pipeline.receipt.fallbacks,
      hardBoundaryDigest: pipeline.receipt.hardBoundaryDigest,
    };
    const legacyFingerprint = taggedDigest(
      "prologue-strategy-resolution-v1\0",
      legacyPreimage,
    );
    expect(createStrategyCoreGateProjectionV1({
      receipt: {
        ...pipeline.receipt,
        ref: {
          kind: "strategy-resolution",
          id: `sr_${legacyFingerprint.slice("sha256:".length)}`,
          revision: 1,
        },
        runRef: gateCase.input.runRef,
        fingerprint: legacyFingerprint,
      },
      coreProfile: BASELINE_INPUT.coreProfile,
      coreProfileDigest: BASELINE_INPUT.coreProfileDigest,
    })).toEqual(gateCase.expected);
  });

  it("rejects legacy run in ITEM-07 before calling the injected Port", () => {
    const row = fixtureCase("legacy-run-item-07");
    let calls = 0;
    const result = resolveExecutionProfileRegistryV1({
      runtime: {
        preset: "default",
        effort: "medium",
        sandboxMode: "read_only",
        refinement: "on",
      },
      chosenLayer: "default",
      runtimeInstanceId: BASELINE_INPUT.runtimeInstanceId,
      runRef: row.input.runRef,
      resolveStrategies: () => {
        calls += 1;
        return { status: "ok", value: BASELINE_EXPECTED.locator };
      },
    });
    expect(result).toEqual({ status: row.expected.status, code: row.expected.code });
    expect(calls).toBe(row.expected.portCallCount);
  });

  it("keeps capability-unavailable refinement out of the effective partition and Port", () => {
    const row = fixtureCase("capability-unavailable");
    const readyModules = row.input.readyModules as readonly string[];
    const capabilityTruth = cloneJson(BASELINE_INPUT.capabilityTruth) as {
      effectiveModules: CapabilityModuleInput[];
    } & Record<string, unknown>;
    capabilityTruth.effectiveModules = capabilityTruth.effectiveModules.filter((entry) =>
      readyModules.includes(entry.module)
    );
    const runRef = canonicalRunRef();
    const { registry, receipt } = resolveBaseline({ capabilityTruth, runRef });
    expect(receipt.status).toBe("ok");
    if (receipt.status !== "ok") return;
    expect(receipt.value.effective.map((entry) => entry.slot)).toEqual(row.expected.effectiveSlots);
    expect(receipt.value.unavailable.map((entry) => entry.slot)).toEqual(row.expected.unavailableSlots);
    expect(receipt.value.unavailable.some((entry) => entry.slot === "refinement")).toBe(true);
    const port = createStrategyResolutionPortV1({ registry, capabilityTruth });
    expect(port.status).toBe("ok");
    if (port.status !== "ok") return;
    const located = port.value.resolve({
      runtimeInstanceId: BASELINE_INPUT.runtimeInstanceId,
      runRef,
      request: BASELINE_INPUT.request,
    });
    expect(located.status).toBe("ok");
    if (located.status !== "ok") return;
    expect(located.value.refinementAvailable).toBe(row.expected.refinementAvailable);
  });

  it("uses current profile revision 3 while keeping profile scope and revision-shape errors distinct", () => {
    const pipeline = createBaselinePipeline();
    const row = fixtureCase("wrong-core-profile");
    expect(BASELINE_INPUT.coreProfile.profileRevision).toBe(3);
    expect(row.input.profileRevision).toBe(3);
    expect(createStrategyCoreGateProjectionV1({
      receipt: pipeline.receipt,
      coreProfile: {
        ...BASELINE_INPUT.coreProfile,
        profileId: row.input.profileId,
        profileRevision: row.input.profileRevision,
      },
      coreProfileDigest: BASELINE_INPUT.coreProfileDigest,
    })).toEqual(row.expected);
    expect(createStrategyCoreGateProjectionV1({
      receipt: pipeline.receipt,
      coreProfile: { ...BASELINE_INPUT.coreProfile, profileRevision: 0 },
      coreProfileDigest: BASELINE_INPUT.coreProfileDigest,
    })).toEqual({ status: "error", code: "CORE_RELEASE_PROFILE_INVALID" });
  });

  it("rejects a protected Core gate field changed after signing", () => {
    const pipeline = createBaselinePipeline();
    const row = fixtureCase("mutated-core-gate");
    expect(row.input.protectedField).toBe("effectiveSlots");
    const mutated = cloneJson(pipeline.gate) as { effectiveSlots: string[] } & Record<string, unknown>;
    mutated.effectiveSlots = mutated.effectiveSlots.slice(1);
    expect(validateStrategyCoreGateInputV1({
      gateInput: mutated,
      receipt: pipeline.receipt,
      coreProfile: BASELINE_INPUT.coreProfile,
      coreProfileDigest: BASELINE_INPUT.coreProfileDigest,
    })).toEqual(row.expected);
  });

  it("covers hard-boundary, unknown-slot, duplicate-selection, and no-fallback declaration", () => {
    const first = cloneJson(BASELINE_INPUT.customDescriptors[0]!) as Record<string, unknown>;
    expect(createStrategyRegistryV1([{ ...first, slot: "system-tooling" }])).toEqual({
      status: "error",
      code: "STRATEGY_HARD_BOUNDARY_FORBIDDEN",
    });
    expect(createStrategyRegistryV1([{ ...first, slot: "unknown-slot" }])).toEqual({
      status: "error",
      code: "STRATEGY_SLOT_UNKNOWN",
    });
    const pipeline = createBaselinePipeline();
    expect(resolveStrategiesV1({
      runtimeInstanceId: BASELINE_INPUT.runtimeInstanceId,
      runRef: pipeline.runRef,
      request: {
        ...BASELINE_INPUT.request,
        explicitOverrides: [
          ...BASELINE_INPUT.request.explicitOverrides,
          BASELINE_INPUT.request.explicitOverrides[0],
        ],
      },
      registry: pipeline.registry,
      capabilityTruth: BASELINE_INPUT.capabilityTruth,
    })).toEqual({ status: "error", code: "STRATEGY_RESOLUTION_CONFLICT" });
    const model = BASELINE_INPUT.customDescriptors.find((entry) => entry.slot === "model-resolution");
    expect(model).toBeDefined();
    const registry = createBaselineRegistry([
      ...productStandardDescriptors(),
      model!,
    ]);
    const noFallback = resolveStrategiesV1({
      runtimeInstanceId: BASELINE_INPUT.runtimeInstanceId,
      runRef: pipeline.runRef,
      request: {
        preset: "standard",
        runtimeDefaults: BASELINE_INPUT.request.runtimeDefaults.filter((entry) =>
          entry.slot === "model-resolution"
        ),
      },
      registry,
      capabilityTruth: BASELINE_INPUT.capabilityTruth,
    });
    expect(noFallback.status).toBe("ok");
    if (noFallback.status !== "ok") return;
    expect(noFallback.value.fallbacks).toEqual([]);
  });

  it("is stable under descriptor/request permutation and caller mutation with no aliases", () => {
    const baseline = createBaselinePipeline();
    const reversedDescriptors = [
      ...BASELINE_INPUT.customDescriptors.slice().reverse(),
      ...productStandardDescriptors().slice().reverse(),
    ];
    const permuted = resolveBaseline({
      descriptors: reversedDescriptors,
      runRef: baseline.runRef,
      request: {
        preset: "standard",
        explicitOverrides: BASELINE_INPUT.request.explicitOverrides.slice().reverse(),
        runtimeDefaults: BASELINE_INPUT.request.runtimeDefaults.slice().reverse(),
      },
    });
    expect(permuted.registry.registryDigest).toBe(baseline.registry.registryDigest);
    expect(permuted.receipt).toEqual({ status: "ok", value: baseline.receipt });

    const descriptors = cloneJson([
      ...handAuthoredStandardDescriptors(),
      ...BASELINE_INPUT.customDescriptors,
    ]) as Array<Record<string, unknown>>;
    const request = cloneJson(BASELINE_INPUT.request) as {
      explicitOverrides: Array<{ strategyRef: { id: string } }>;
      runtimeDefaults: Array<{ strategyRef: { id: string } }>;
    } & Record<string, unknown>;
    const truth = cloneJson(BASELINE_INPUT.capabilityTruth) as {
      effectiveModules: CapabilityModuleInput[];
    } & Record<string, unknown>;
    const runRef = cloneJson(BASELINE_EXPECTED.runRef) as { kind: string; id: string; revision: number };
    const registry = createStrategyRegistryV1(descriptors);
    expect(registry.status).toBe("ok");
    if (registry.status !== "ok") return;
    const resolved = resolveStrategiesV1({
      runtimeInstanceId: BASELINE_INPUT.runtimeInstanceId,
      runRef,
      request,
      registry: registry.value,
      capabilityTruth: truth,
    });
    expect(resolved.status).toBe("ok");
    if (resolved.status !== "ok") return;
    const before = JSON.stringify(resolved.value);
    descriptors.reverse();
    ((descriptors[0]?.ref as { id?: string } | undefined) ?? {}).id = "mutated-descriptor";
    request.explicitOverrides[0]!.strategyRef.id = "mutated-request";
    request.runtimeDefaults.reverse();
    truth.effectiveModules.pop();
    runRef.kind = "run";
    expect(JSON.stringify(resolved.value)).toBe(before);
    expect(resolved.value.runRef).not.toBe(runRef);
    expect(registry.value.descriptors).not.toBe(descriptors);
    expectDeepFrozen(registry.value);
    expectDeepFrozen(resolved.value);
  });

  it("freezes the execution-fallback allowlist and rejects a second-level fallback chain", () => {
    const pipeline = createBaselinePipeline();
    expect(pipeline.receipt.fallbacks).toEqual(BASELINE_EXPECTED.fallbacks);
    expect(Object.keys(pipeline.receipt.fallbacks[0]!)).toEqual([
      "slot",
      "primaryRef",
      "fallbackRef",
      "triggers",
      "onErrorCodes",
    ]);
    expect(Object.keys(pipeline.receipt)).not.toContain("attemptRef");
    expect(Object.keys(pipeline.receipt)).not.toContain("executed");
    const descriptors = cloneJson(BASELINE_INPUT.customDescriptors) as Array<Record<string, unknown>>;
    const fallback = descriptors.find((entry) =>
      (entry.ref as { id?: string } | undefined)?.id === "custom-refinement-fallback"
    );
    expect(fallback).toBeDefined();
    fallback!.fallback = {
      strategyRef: { kind: "strategy", id: "custom-refinement-primary", revision: 1 },
      triggers: ["preflight_unavailable"],
      onErrorCodes: [],
    };
    expect(createStrategyRegistryV1([
      ...productStandardDescriptors(),
      ...descriptors,
    ])).toEqual({ status: "error", code: "STRATEGY_PLAN_INVALID" });
  });

  it("keeps the frozen partitions exhaustive and disjoint", () => {
    const pipeline = createBaselinePipeline();
    const effective = pipeline.receipt.effective.map((row) => row.slot);
    const unavailable = pipeline.receipt.unavailable.map((row) => row.slot);
    expect([...effective, ...unavailable].slice().sort()).toEqual(SLOT_ORDER.slice().sort());
    expect(effective.filter((slot) => unavailable.includes(slot))).toEqual([]);
    expect(pipeline.receipt.requested).toHaveLength(9);
  });
});
