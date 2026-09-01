import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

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
  operation: "strategy-resolve";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-01-016";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-01/strategy-resolution.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/composition/strategy-resolution.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "standard-ready",
  "extra-key",
  "override-conflict",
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

const ALT = Object.freeze({
  schemaVersion: 1,
  ref: { kind: "strategy", id: "alt-refinement", revision: 1 },
  slot: "refinement",
  ownerItemId: "ITEM-17",
  sourceContractRef: { kind: "contract", id: "ctr-alt", revision: 1 },
  version: "1.0.1",
  availability: "available",
  fingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  requiredModules: ["agent"],
  presetTags: [],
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

const TRUTH_EMPTY = Object.freeze({
  ...TRUTH_READY,
  effectiveModules: [],
});

function hydrate(input: Record<string, unknown>): unknown {
  const built = createStrategyRegistryV1(input.descriptors);
  if (built.status !== "ok") {
    return {
      runtimeInstanceId: input.runtimeInstanceId,
      runRef: input.runRef,
      request: input.request,
      registry: { schemaVersion: 1, descriptors: input.descriptors, registryDigest: "sha256:00" },
      capabilityTruth: input.capabilityTruth,
      ...(input.latest !== undefined ? { latest: input.latest } : {}),
    };
  }
  const envelope: Record<string, unknown> = {
    runtimeInstanceId: input.runtimeInstanceId,
    runRef: input.runRef,
    request: input.request,
    registry: built.value,
    capabilityTruth: input.capabilityTruth,
  };
  if (input.latest !== undefined) envelope.latest = input.latest;
  return envelope;
}

describe("WO-ITEM-01-015-B resolveStrategiesV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-016");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("strategy-resolve");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = resolveStrategiesV1(hydrate(row.input));
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.requested).toHaveLength(9);
    expect(result.value.effective.map((row) => row.slot)).toEqual(row.expected.effectiveSlots);
    expect(result.value.unavailable).toHaveLength(row.expected.unavailableCount ?? 0);
    expect(result.value.effective.length + result.value.unavailable.length).toBe(9);
    expect(result.value.ref.kind).toBe("strategy-resolution");
    expect(result.value.ref.id.startsWith("sr_")).toBe(true);
    expect(result.value.ref.id.length).toBe(67);
    expect(result.value.fingerprint.startsWith("sha256:")).toBe(true);
  });

  it("unready modules stay unavailable and explicit covers standard", () => {
    const unready = resolveStrategiesV1(hydrate({
      runtimeInstanceId: "rt-1",
      runRef: { kind: "agent-run", id: "run-1", revision: 1 },
      request: { preset: "standard" },
      descriptors: [STANDARD],
      capabilityTruth: TRUTH_EMPTY,
    }));
    expect(unready.status).toBe("ok");
    if (unready.status !== "ok") return;
    expect(unready.value.effective).toEqual([]);
    expect(unready.value.unavailable).toHaveLength(9);
    const registry = createStrategyRegistryV1([STANDARD, ALT]);
    expect(registry.status).toBe("ok");
    if (registry.status !== "ok") return;
    const covered = resolveStrategiesV1({
      runtimeInstanceId: "rt-1",
      runRef: { kind: "agent-run", id: "run-1", revision: 1 },
      request: {
        preset: "standard",
        explicitOverrides: [{ slot: "refinement", strategyRef: ALT.ref }],
      },
      registry: registry.value,
      capabilityTruth: TRUTH_READY,
    });
    expect(covered.status).toBe("ok");
    if (covered.status !== "ok") return;
    expect(covered.value.effective).toHaveLength(1);
    expect(covered.value.effective[0]?.strategyRef.id).toBe("alt-refinement");
    expect(covered.value.effective[0]?.source).toBe("explicit");
    expect(covered.value.requested.find((row) => row.slot === "refinement")?.source).toBe("explicit");
  });

  it("source stays composition plus kernel and 015-A", () => {
    expect(SOURCE).toContain("resolveStrategiesV1");
    expect(SOURCE).toContain("createStrategyRegistryV1");
    expect(SOURCE).toContain("prologue-strategy-resolution-v1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("createStrategyCoreGateInput");
    expect(SOURCE).not.toContain("STRATEGY_FALLBACK_UNDECLARED");
  });
});
