import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createStrategyCoreGateInputV1 } from "../../src/composition/strategy-core-gate-input.js";
import { createStrategyCoreGateProjectionV1 } from "../../src/composition/strategy-core-gate.js";
import { createStrategyRegistryV1 } from "../../src/composition/strategy-registry.js";
import { resolveStrategiesV1 } from "../../src/composition/strategy-resolution.js";
import { encodeCanonicalJsonValueV1 } from "../../src/kernel/canonical-json.js";
import { sha256Digest } from "../../src/kernel/sha256.js";

type Expected = Readonly<{
  status: "ok" | "error";
  effectiveSlots?: readonly string[];
  unavailableCount?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "strategy-core-gate-input";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-01-018";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-01/strategy-core-gate-input.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/composition/strategy-core-gate-input.ts", import.meta.url),
  "utf8",
);
const PROJECTION_SOURCE = readFileSync(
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

const ENCODE_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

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

function expectedInputDigest(value: {
  gateProfile: "runtime-1.0-core";
  coreProfileDigest: string;
  strategyResolutionFingerprint: string;
  effectiveSlots: readonly string[];
  unavailableSlots: readonly string[];
}): string {
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1,
    value: Object.freeze({
      schemaVersion: 1,
      gateProfile: value.gateProfile,
      coreProfileDigest: value.coreProfileDigest,
      strategyResolutionFingerprint: value.strategyResolutionFingerprint,
      effectiveSlots: value.effectiveSlots.slice(),
      unavailableSlots: value.unavailableSlots.slice(),
    }),
    limits: ENCODE_LIMITS,
  }));
  if (encoded.status !== "valid") throw new Error("canonical encode failed");
  const prefix = new TextEncoder().encode("prologue-strategy-core-gate-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return sha256Digest(combined);
}

describe("WO-ITEM-01-015-D createStrategyCoreGateInputV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-018");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("strategy-core-gate-input");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = createStrategyCoreGateInputV1(hydrate(row.input));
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
    expect(result.value.effectiveSlots).toEqual(row.expected.effectiveSlots);
    expect(result.value.unavailableSlots).toHaveLength(row.expected.unavailableCount ?? 0);
    expect(result.value.inputDigest).toBe(expectedInputDigest(result.value));
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "gateProfile",
      "coreProfileDigest",
      "strategyResolutionFingerprint",
      "effectiveSlots",
      "unavailableSlots",
      "inputDigest",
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
    expect(createStrategyCoreGateInputV1({
      receipt,
      coreProfile: { ...CORE_PROFILE, profileId: "runtime-1.0-full" },
      coreProfileDigest: CORE_DIGEST,
    })).toEqual({
      status: "error",
      code: "STRATEGY_PROFILE_SCOPE_MISMATCH",
    });
    expect(createStrategyCoreGateInputV1({
      receipt: {
        ...(receipt as Record<string, unknown>),
        fingerprint: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
      },
      coreProfile: CORE_PROFILE,
      coreProfileDigest: CORE_DIGEST,
    })).toEqual({
      status: "error",
      code: "STRATEGY_REGISTRY_INVALID",
    });
    const projected = createStrategyCoreGateProjectionV1({
      receipt,
      coreProfile: CORE_PROFILE,
      coreProfileDigest: CORE_DIGEST,
    });
    expect(projected.status).toBe("ok");
    if (projected.status !== "ok") return;
    expect(Object.keys(projected.value)).not.toContain("inputDigest");
    const gated = createStrategyCoreGateInputV1({
      receipt,
      coreProfile: CORE_PROFILE,
      coreProfileDigest: CORE_DIGEST,
    });
    expect(gated.status).toBe("ok");
    if (gated.status !== "ok") return;
    expect(gated.value.effectiveSlots).toEqual(projected.value.effectiveSlots);
    expect(gated.value.unavailableSlots).toEqual(projected.value.unavailableSlots);
    expect(gated.value.inputDigest).toBe(expectedInputDigest(gated.value));
  });

  it("source stays composition plus kernel and 015-C", () => {
    expect(SOURCE).toContain("createStrategyCoreGateInputV1");
    expect(SOURCE).toContain("createStrategyCoreGateProjectionV1");
    expect(SOURCE).toContain("prologue-strategy-core-gate-v1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("STRATEGY_RESOLUTION_CONFLICT");
    expect(PROJECTION_SOURCE).not.toContain("inputDigest");
  });
});
