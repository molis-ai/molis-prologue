import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createStandardPresetDescriptorsV1 } from "../../src/composition/standard-preset.js";
import { createStrategyRegistryV1 } from "../../src/composition/strategy-registry.js";
import { resolveStrategiesV1 } from "../../src/composition/strategy-resolution.js";

type ExpectedRow = Readonly<{
  slot: string;
  ownerItemId: string;
  refId: string;
  unavailableReasonCode: string;
}>;

type Expected = Readonly<{
  status: "ok" | "error";
  rows?: readonly ExpectedRow[];
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "standard-preset";
  input: unknown;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-01-020";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-01/standard-preset-v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/composition/standard-preset.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "empty-ok",
  "extra-key",
  "not-object",
]);

const DESCRIPTOR_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "slot",
  "ownerItemId",
  "sourceContractRef",
  "version",
  "availability",
  "unavailableReasonCode",
  "requiredModules",
  "presetTags",
]);

const EXPECTED_ROWS = Object.freeze([
  Object.freeze({
    slot: "agent-loop-driver",
    ownerItemId: "ITEM-08",
    requiredModule: "agent",
    refId: "std-agent-loop-driver",
  }),
  Object.freeze({
    slot: "background-scheduler",
    ownerItemId: "ITEM-25",
    requiredModule: "session",
    refId: "std-background-scheduler",
  }),
  Object.freeze({
    slot: "compaction",
    ownerItemId: "ITEM-11",
    requiredModule: "agent",
    refId: "std-compaction",
  }),
  Object.freeze({
    slot: "context-pack-assembler",
    ownerItemId: "ITEM-11",
    requiredModule: "agent",
    refId: "std-context-pack-assembler",
  }),
  Object.freeze({
    slot: "model-resolution",
    ownerItemId: "ITEM-03",
    requiredModule: "model",
    refId: "std-model-resolution",
  }),
  Object.freeze({
    slot: "refinement",
    ownerItemId: "ITEM-08",
    requiredModule: "agent",
    refId: "std-refinement",
  }),
  Object.freeze({
    slot: "taskboard-plan-ingestion",
    ownerItemId: "ITEM-09",
    requiredModule: "agent",
    refId: "std-taskboard-plan-ingestion",
  }),
  Object.freeze({
    slot: "tool-scheduler",
    ownerItemId: "ITEM-14",
    requiredModule: "tool",
    refId: "std-tool-scheduler",
  }),
  Object.freeze({
    slot: "ui-control",
    ownerItemId: "ITEM-31",
    requiredModule: "ui-control",
    refId: "std-ui-control",
  }),
]);

const TRUTH_READY = Object.freeze({
  schemaVersion: 1,
  compositionPlanDigest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
  moduleRegistryDigest: "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
  hostManifestDigest: "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
  ready: true,
  effectiveModules: [
    { module: "agent", state: "ready", implementationFingerprint: "fp-agent" },
    { module: "model", state: "ready", implementationFingerprint: "fp-model" },
    { module: "session", state: "ready", implementationFingerprint: "fp-session" },
    { module: "tool", state: "ready", implementationFingerprint: "fp-tool" },
    { module: "ui-control", state: "ready", implementationFingerprint: "fp-ui-control" },
  ],
  missingRequiredHostCapabilityIds: [],
  missingOptionalHostCapabilityIds: [],
  receiptDigest: "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
});

function summaryOf(value: readonly {
  slot: string;
  ownerItemId: string;
  ref: { id: string };
  unavailableReasonCode?: string;
}[]): ExpectedRow[] {
  return value.map((row) => ({
    slot: row.slot,
    ownerItemId: row.ownerItemId,
    refId: row.ref.id,
    unavailableReasonCode: row.unavailableReasonCode ?? "",
  }));
}

describe("WO-ITEM-01-015-E createStandardPresetDescriptorsV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-020");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("standard-preset");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = createStandardPresetDescriptorsV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value).toHaveLength(9);
    expect(summaryOf(result.value)).toEqual(row.expected.rows);
  });

  it("no-arg and empty object match, freeze, and do not alias", () => {
    const fromNone = createStandardPresetDescriptorsV1();
    const fromUndef = createStandardPresetDescriptorsV1(undefined);
    const fromEmpty = createStandardPresetDescriptorsV1({});
    expect(fromNone.status).toBe("ok");
    expect(fromUndef.status).toBe("ok");
    expect(fromEmpty.status).toBe("ok");
    if (fromNone.status !== "ok" || fromUndef.status !== "ok" || fromEmpty.status !== "ok") return;
    expect(fromNone).toEqual(fromEmpty);
    expect(fromUndef).toEqual(fromEmpty);
    expect(fromNone.value).not.toBe(fromEmpty.value);
    expect(fromNone.value[0]).not.toBe(fromEmpty.value[0]);
    expect(fromNone.value[0]?.ref).not.toBe(fromEmpty.value[0]?.ref);
    expect(fromNone.value[0]?.sourceContractRef).not.toBe(fromEmpty.value[0]?.sourceContractRef);
    expect(fromNone.value[0]?.requiredModules).not.toBe(fromEmpty.value[0]?.requiredModules);
    expect(fromNone.value[0]?.presetTags).not.toBe(fromEmpty.value[0]?.presetTags);
    expect(Object.isFrozen(fromNone)).toBe(true);
    expect(Object.isFrozen(fromNone.value)).toBe(true);
    expect(fromNone.value.map((row) => row.slot)).toEqual(EXPECTED_ROWS.map((row) => row.slot));
    const seenSlots = new Set<string>();
    const seenIds = new Set<string>();
    for (const [index, row] of fromNone.value.entries()) {
      const expected = EXPECTED_ROWS[index];
      expect(Object.prototype.hasOwnProperty.call(fromNone.value, index)).toBe(true);
      expect(Object.isFrozen(row)).toBe(true);
      expect(Object.isFrozen(row.ref)).toBe(true);
      expect(Object.isFrozen(row.sourceContractRef)).toBe(true);
      expect(Object.isFrozen(row.requiredModules)).toBe(true);
      expect(Object.isFrozen(row.presetTags)).toBe(true);
      expect(Object.keys(row)).toEqual([...DESCRIPTOR_KEYS]);
      expect(Object.hasOwn(row, "fingerprint")).toBe(false);
      expect(Object.hasOwn(row, "fallback")).toBe(false);
      expect(row.schemaVersion).toBe(1);
      expect(row.ref).toEqual({ kind: "strategy", id: expected?.refId, revision: 1 });
      expect(Object.is(row.ref.revision, -0)).toBe(false);
      expect(Object.is(row.sourceContractRef.revision, -0)).toBe(false);
      expect(row.slot).toBe(expected?.slot);
      expect(row.ownerItemId).toBe(expected?.ownerItemId);
      expect(row.sourceContractRef).toEqual({
        kind: "contract",
        id: "CTR-ITEM-01-026",
        revision: 1,
      });
      expect(row.version).toBe("1.0.0");
      expect(row.availability).toBe("unavailable");
      expect(row.unavailableReasonCode).toBe("STANDARD_STRATEGY_NOT_ASSEMBLED");
      expect(row.requiredModules).toEqual([expected?.requiredModule]);
      expect(row.presetTags).toEqual(["standard"]);
      expect(seenSlots.has(row.slot)).toBe(false);
      expect(seenIds.has(row.ref.id)).toBe(false);
      seenSlots.add(row.slot);
      seenIds.add(row.ref.id);
    }
    expect(seenSlots.size).toBe(9);
    expect(seenIds.size).toBe(9);
  });

  it("015-A inserts the table and 015-B standard request stays unavailable", () => {
    const created = createStandardPresetDescriptorsV1();
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    const registry = createStrategyRegistryV1(created.value);
    expect(registry.status).toBe("ok");
    if (registry.status !== "ok") return;
    expect(registry.value.descriptors).toHaveLength(9);
    expect(registry.value.descriptors.map((row) => row.slot)).toEqual(
      EXPECTED_ROWS.map((row) => row.slot),
    );
    const resolved = resolveStrategiesV1({
      runtimeInstanceId: "rt-1",
      runRef: { kind: "agent-run", id: "run-1", revision: 1 },
      request: { preset: "standard" },
      registry: registry.value,
      capabilityTruth: TRUTH_READY,
    });
    expect(resolved.status).toBe("ok");
    if (resolved.status !== "ok") return;
    expect(resolved.value.requested).toHaveLength(9);
    expect(resolved.value.requested.map((row) => row.source)).toEqual(
      EXPECTED_ROWS.map(() => "standard"),
    );
    expect(resolved.value.requested.map((row) => row.strategyRef?.id)).toEqual(
      EXPECTED_ROWS.map((row) => row.refId),
    );
    expect(resolved.value.effective).toEqual([]);
    expect(resolved.value.unavailable).toHaveLength(9);
    expect(resolved.value.unavailable.map((row) => row.reasonCode)).toEqual(
      EXPECTED_ROWS.map(() => "STRATEGY_UNAVAILABLE"),
    );
    expect(resolved.value.fallbacks).toEqual([]);
  });

  it("accessor, -0, array, and extra-key insert fail closed", () => {
    const accessor = {};
    Object.defineProperty(accessor, "latest", {
      configurable: true,
      enumerable: true,
      get() {
        return true;
      },
    });
    expect(createStandardPresetDescriptorsV1(accessor)).toEqual({
      status: "error",
      code: "STRATEGY_DESCRIPTOR_INVALID",
    });
    expect(createStandardPresetDescriptorsV1(-0)).toEqual({
      status: "error",
      code: "STRATEGY_DESCRIPTOR_INVALID",
    });
    expect(createStandardPresetDescriptorsV1([])).toEqual({
      status: "error",
      code: "STRATEGY_DESCRIPTOR_INVALID",
    });
    expect(createStandardPresetDescriptorsV1("standard")).toEqual({
      status: "error",
      code: "STRATEGY_DESCRIPTOR_INVALID",
    });
    expect(createStandardPresetDescriptorsV1(null)).toEqual({
      status: "error",
      code: "STRATEGY_DESCRIPTOR_INVALID",
    });
    const created = createStandardPresetDescriptorsV1();
    expect(created.status).toBe("ok");
    if (created.status !== "ok") return;
    const first = created.value[0];
    expect(first).toBeDefined();
    if (first === undefined) return;
    expect(
      createStrategyRegistryV1([
        {
          schemaVersion: first.schemaVersion,
          ref: { kind: first.ref.kind, id: first.ref.id, revision: first.ref.revision },
          slot: first.slot,
          ownerItemId: first.ownerItemId,
          sourceContractRef: {
            kind: first.sourceContractRef.kind,
            id: first.sourceContractRef.id,
            revision: first.sourceContractRef.revision,
          },
          version: first.version,
          availability: first.availability,
          unavailableReasonCode: first.unavailableReasonCode,
          requiredModules: [...first.requiredModules],
          presetTags: [...first.presetTags],
          extra: true,
        },
      ]),
    ).toEqual({ status: "error", code: "STRATEGY_DESCRIPTOR_INVALID" });
  });

  it("source stays composition plus type-only registry", () => {
    expect(SOURCE).toContain("createStandardPresetDescriptorsV1");
    expect(SOURCE).toContain("STANDARD_STRATEGY_NOT_ASSEMBLED");
    expect(SOURCE).not.toContain("getCurrentStrategyRegistrySnapshot");
    expect(SOURCE).not.toContain("createRuntime");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain('from "../host');
    expect(SOURCE).not.toContain('from "../model');
    expect(SOURCE).not.toContain('from "../session');
    expect(SOURCE).not.toContain('from "../policy');
  });
});
