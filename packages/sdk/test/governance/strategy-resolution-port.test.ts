import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createStrategyResolutionPortV1 } from "../../src/composition/strategy-resolution-port.js";
import { createStrategyRegistryV1 } from "../../src/composition/strategy-registry.js";
import { resolveStrategiesV1 } from "../../src/composition/strategy-resolution.js";
import { resolveExecutionProfileRegistryV1 } from "../../src/agent/core/application/resolve-execution-profile-registry.js";

const SOURCE = readFileSync(
  new URL("../../src/composition/strategy-resolution-port.ts", import.meta.url),
  "utf8",
);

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

const TRUTH_EMPTY = Object.freeze({
  ...TRUTH_READY,
  effectiveModules: [],
});

describe("WO-ITEM-07-009-H createStrategyResolutionPortV1", () => {
  it("projects an 015-B receipt into a 07 locator", () => {
    const registry = createStrategyRegistryV1([STANDARD]);
    expect(registry.status).toBe("ok");
    if (registry.status !== "ok") return;
    const built = createStrategyResolutionPortV1({
      registry: registry.value,
      capabilityTruth: TRUTH_READY,
    });
    expect(built.status).toBe("ok");
    if (built.status !== "ok") return;
    const located = built.value.resolve({
      runtimeInstanceId: "rt-1",
      runRef: { kind: "agent-run", id: "run-1", revision: 1 },
      request: { preset: "standard" },
    });
    expect(located.status).toBe("ok");
    if (located.status !== "ok") return;
    const resolved = resolveStrategiesV1({
      runtimeInstanceId: "rt-1",
      runRef: { kind: "agent-run", id: "run-1", revision: 1 },
      request: { preset: "standard" },
      registry: registry.value,
      capabilityTruth: TRUTH_READY,
    });
    expect(resolved.status).toBe("ok");
    if (resolved.status !== "ok") return;
    expect(located.value.ref).toEqual(resolved.value.ref);
    expect(located.value.refinementAvailable).toBe(true);
    const bound = resolveExecutionProfileRegistryV1({
      runtime: {
        preset: "default",
        effort: "medium",
        sandboxMode: "read_only",
        refinement: "on",
      },
      chosenLayer: "default",
      runtimeInstanceId: "rt-1",
      runRef: { kind: "agent-run", id: "run-1", revision: 1 },
      resolveStrategies: built.value.resolve,
    });
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    expect(bound.value.strategyResolutionRef).toEqual(resolved.value.ref);
  });

  it("marks refinement unavailable when modules are not ready", () => {
    const registry = createStrategyRegistryV1([STANDARD]);
    expect(registry.status).toBe("ok");
    if (registry.status !== "ok") return;
    const built = createStrategyResolutionPortV1({
      registry: registry.value,
      capabilityTruth: TRUTH_EMPTY,
    });
    expect(built.status).toBe("ok");
    if (built.status !== "ok") return;
    const located = built.value.resolve({
      runtimeInstanceId: "rt-1",
      runRef: { kind: "agent-run", id: "run-1", revision: 1 },
    });
    expect(located.status).toBe("ok");
    if (located.status !== "ok") return;
    expect(located.value.refinementAvailable).toBe(false);
  });

  it("source stays composition plus 015-B and the 07 Port type", () => {
    expect(SOURCE).toContain("createStrategyResolutionPortV1");
    expect(SOURCE).toContain("resolveStrategiesV1");
    expect(SOURCE).toContain("agent/core/ports/strategy-resolution");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("createRuntime");
  });
});
