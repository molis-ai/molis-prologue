import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createStrategyRegistryV1 } from "../../src/composition/strategy-registry.js";

type Expected = Readonly<{
  status: "ok" | "error";
  slot?: string;
  ownerItemId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "registry-insert";
  input: unknown;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-01-015";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-01/strategy-registry-insert.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/composition/strategy-registry.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "refinement-standard-ok",
  "hard-boundary",
  "unknown-slot",
  "extra-key",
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

const OTHER = Object.freeze({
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

describe("WO-ITEM-01-015-A createStrategyRegistryV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-015");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("registry-insert");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = createStrategyRegistryV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.descriptors).toHaveLength(1);
    expect(result.value.descriptors[0]?.slot).toBe(row.expected.slot);
    expect(result.value.descriptors[0]?.ownerItemId).toBe(row.expected.ownerItemId);
    expect(result.value.registryDigest.startsWith("sha256:")).toBe(true);
    expect(result.value.registryDigest.length).toBe(71);
  });

  it("permutation keeps digest and dual standard or self-edge fail", () => {
    const forward = createStrategyRegistryV1([STANDARD, OTHER]);
    const reverse = createStrategyRegistryV1([OTHER, STANDARD]);
    expect(forward.status).toBe("ok");
    expect(reverse.status).toBe("ok");
    if (forward.status !== "ok" || reverse.status !== "ok") return;
    expect(forward.value.registryDigest).toBe(reverse.value.registryDigest);
    expect(forward.value.descriptors.map((row) => row.ref.id)).toEqual([
      "alt-refinement",
      "std-refinement",
    ]);
    expect(
      createStrategyRegistryV1([
        STANDARD,
        {
          ...OTHER,
          presetTags: ["standard"],
          ownerItemId: "ITEM-08",
        },
      ]),
    ).toEqual({ status: "error", code: "STRATEGY_REGISTRY_INVALID" });
    expect(
      createStrategyRegistryV1([
        {
          ...STANDARD,
          fallback: {
            strategyRef: STANDARD.ref,
            triggers: ["preflight_unavailable"],
            onErrorCodes: [],
          },
        },
      ]),
    ).toEqual({ status: "error", code: "STRATEGY_PLAN_INVALID" });
  });

  it("source stays composition plus kernel", () => {
    expect(SOURCE).toContain("createStrategyRegistryV1");
    expect(SOURCE).toContain("prologue-strategy-registry-v1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("model/domain");
    expect(SOURCE).not.toContain("resolveStrategies");
    expect(SOURCE).not.toContain("STRATEGY_RESOLUTION_CONFLICT");
  });
});
