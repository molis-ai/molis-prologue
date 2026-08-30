import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createStrategyCoreGateProjectionV1 } from "../../src/composition/strategy-core-gate.js";
import { createStrategyRegistryV1 } from "../../src/composition/strategy-registry.js";
import { resolveStrategiesV1 } from "../../src/composition/strategy-resolution.js";

type Expected = Readonly<{
  status: "ok" | "error";
  effectiveSlots?: readonly string[];
  unavailableCount?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "strategy-core-gate";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-01-017";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-01/strategy-core-gate.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/composition/strategy-core-gate.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "frozen-core-ok",
  "extra-key",
  "design-draft",
]);

const STANDARD = Object.freeze({
  schemaVersion: 1,
  ref: { kind: "strategy", id: "std-refinement", revision: 1 },
  slot: "refinement",
  ownerItemId: "ITEM-08",
  sourceContractRef: { kind: "contract", id: "ctr-refinement", revision: 1 },
  version: "1.0.0",
  availability: "available",
  fingerprint: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  requiredModules: ["agent"],
  presetTags: ["standard"],
});

const TRUTH_READY = Object.freeze({
  schemaVersion: 1,
  compositionPlanDigest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
  moduleRegistryDigest: "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
  hostManifestDigest: "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
  ready: true,
  effectiveModules: [
    { module: "agent", state: "ready", implementationFingerprint: "fp-agent" },
  ],
  missingRequiredHostCapabilityIds: [],
  missingOptionalHostCapabilityIds: [],
  receiptDigest: "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
});

const CORE_PROFILE = Object.freeze({
  schemaVersion: "1.0.0",
  profileId: "runtime-1.0-core",
  profileRevision: 1,
  status: "frozen",
  requirementsVersion: "1.0.0",
  requirementIds: [],
  blockingDecisionRefs: [],
});

const CORE_DIGEST = "sha256:1111111111111111111111111111111111111111111111111111111111111111";

const UNAVAILABLE_SLOTS = Object.freeze([
  "agent-loop-driver",
  "background-scheduler",
  "compaction",
  "context-pack-assembler",
  "model-resolution",
  "taskboard-plan-ingestion",
  "tool-scheduler",
  "ui-control",
]);

function resolveReceipt(input: Record<string, unknown>): unknown {
  const built = createStrategyRegistryV1(input.descriptors);
  if (built.status !== "ok") return {};
  const resolved = resolveStrategiesV1({
    runtimeInstanceId: input.runtimeInstanceId,
    runRef: input.runRef,
    request: input.request,
    registry: built.value,
    capabilityTruth: input.capabilityTruth,
  });
  return resolved.status === "ok" ? resolved.value : {};
}

function hydrate(input: Record<string, unknown>): unknown {
  const envelope: Record<string, unknown> = {
    receipt: resolveReceipt(input),
    coreProfile: input.coreProfile,
    coreProfileDigest: input.coreProfileDigest,
  };
  if (input.latest !== undefined) envelope.latest = input.latest;
  return envelope;
}

describe("WO-ITEM-01-015-C createStrategyCoreGateProjectionV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-017");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("strategy-core-gate");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = createStrategyCoreGateProjectionV1(hydrate(row.input));
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.gateProfile).toBe("runtime-1.0-core");
    expect(result.value.coreProfileDigest).toBe(row.input.coreProfileDigest);
    expect(result.value.strategyResolutionFingerprint.startsWith("sha256:")).toBe(true);
    expect(result.value.effectiveSlots).toEqual(row.expected.effectiveSlots);
    expect(result.value.unavailableSlots).toHaveLength(row.expected.unavailableCount ?? 0);
    expect(result.value.effectiveSlots.length + result.value.unavailableSlots.length).toBe(9);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "gateProfile",
      "coreProfileDigest",
      "strategyResolutionFingerprint",
      "effectiveSlots",
      "unavailableSlots",
    ]);
  });

  it("wrong profileId and tampered fingerprint stay fail-closed", () => {
    const receipt = resolveReceipt({
      runtimeInstanceId: "rt-1",
      runRef: { kind: "agent-run", id: "run-1", revision: 1 },
      request: { preset: "standard" },
      descriptors: [STANDARD],
      capabilityTruth: TRUTH_READY,
    });
    const wrongId = createStrategyCoreGateProjectionV1({
      receipt,
      coreProfile: { ...CORE_PROFILE, profileId: "runtime-1.0-full" },
      coreProfileDigest: CORE_DIGEST,
    });
    expect(wrongId).toEqual({
      status: "error",
      code: "STRATEGY_PROFILE_SCOPE_MISMATCH",
    });
    const tampered = createStrategyCoreGateProjectionV1({
      receipt: {
        ...(receipt as Record<string, unknown>),
        fingerprint: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
      },
      coreProfile: CORE_PROFILE,
      coreProfileDigest: CORE_DIGEST,
    });
    expect(tampered).toEqual({
      status: "error",
      code: "STRATEGY_REGISTRY_INVALID",
    });
    const ok = createStrategyCoreGateProjectionV1({
      receipt,
      coreProfile: CORE_PROFILE,
      coreProfileDigest: CORE_DIGEST,
    });
    expect(ok.status).toBe("ok");
    if (ok.status !== "ok") return;
    expect(ok.value.effectiveSlots).toEqual(["refinement"]);
    expect(ok.value.unavailableSlots).toEqual(UNAVAILABLE_SLOTS);
    expect(ok.value.strategyResolutionFingerprint).toBe(
      (receipt as { fingerprint: string }).fingerprint,
    );
  });

  it("source stays composition plus kernel and 015-B", () => {
    expect(SOURCE).toContain("createStrategyCoreGateProjectionV1");
    expect(SOURCE).toContain("prologue-strategy-resolution-v1");
    expect(SOURCE).not.toContain("inputDigest");
    expect(SOURCE).not.toContain("createStrategyCoreGateInput");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("STRATEGY_RESOLUTION_CONFLICT");
    expect(SOURCE).not.toContain("STRATEGY_FALLBACK_UNDECLARED");
    expect(SOURCE).not.toContain("selectionBasis");
  });
});
