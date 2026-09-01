import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { reduceContextPackV1 } from "../../../src/agent/core/domain/context-pack.js";

type Expected = Readonly<{
  status: "ok" | "error";
  packedRefs?: readonly string[];
  omitted?: readonly Readonly<{
    tier: number;
    reasonCode: "budget";
    count: number;
    tokens: number;
  }>[];
  totalTokens?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "reduce";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-11-008";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-11/context-pack-reduce.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/context-pack.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "mixed-tiers-order",
  "intra-tier-priority-desc",
  "provenance-kind-rank",
  "required-single-overflow",
  "required-sum-overflow",
  "optional-omit-budget",
  "budget-invalid",
  "extra-key",
]);

describe("WO-ITEM-11-001-A reduceContextPackV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-11-008");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("reduce");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = reduceContextPackV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.packed.map((entry) => entry.ref)).toEqual([...row.expected.packedRefs ?? []]);
    expect(result.value.omitted).toEqual(row.expected.omitted);
    expect(result.value.totalTokens).toBe(row.expected.totalTokens);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["packed", "omitted", "totalTokens"]);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.packed)).toBe(true);
    expect(Object.isFrozen(result.value.omitted)).toBe(true);
    for (const entry of result.value.packed) {
      expect(Object.keys(entry)).toEqual([
        "tier",
        "required",
        "tokens",
        "priority",
        "provenanceKind",
        "ref",
      ]);
      expect(Object.isFrozen(entry)).toBe(true);
    }
  });

  it("does not drop required facts and first-fits later smaller optional", () => {
    const overflow = reduceContextPackV1({
      entries: [
        {
          tier: 1,
          required: true,
          tokens: 40,
          priority: 0,
          provenanceKind: "explicit-resource",
          ref: "safety",
        },
        {
          tier: 3,
          required: true,
          tokens: 60,
          priority: 0,
          provenanceKind: "explicit-resource",
          ref: "turn",
        },
      ],
      budget: { maxTokens: 90, reservedOutputTokens: 0 },
    });
    expect(overflow).toEqual({ status: "error", code: "CONTEXT_REQUIRED_ENTRY_TOO_LARGE" });
    const laterSmall = reduceContextPackV1({
      entries: [
        {
          tier: 4,
          required: false,
          tokens: 80,
          priority: 0,
          provenanceKind: "rule",
          ref: "large",
        },
        {
          tier: 7,
          required: false,
          tokens: 10,
          priority: 0,
          provenanceKind: "transcript",
          ref: "small",
        },
      ],
      budget: { maxTokens: 50, reservedOutputTokens: 0 },
    });
    expect(laterSmall.status).toBe("ok");
    if (laterSmall.status !== "ok") return;
    expect(laterSmall.value.packed.map((entry) => entry.ref)).toEqual(["small"]);
    expect(laterSmall.value.omitted).toEqual([
      { tier: 4, reasonCode: "budget", count: 1, tokens: 80 },
    ]);
    expect(laterSmall.value.totalTokens).toBe(10);
    const requiredAfterOptional = reduceContextPackV1({
      entries: [
        {
          tier: 4,
          required: false,
          tokens: 50,
          priority: 0,
          provenanceKind: "rule",
          ref: "optional-early",
        },
        {
          tier: 6,
          required: true,
          tokens: 20,
          priority: 0,
          provenanceKind: "memory",
          ref: "required-late",
        },
      ],
      budget: { maxTokens: 60, reservedOutputTokens: 0 },
    });
    expect(requiredAfterOptional.status).toBe("ok");
    if (requiredAfterOptional.status !== "ok") return;
    expect(requiredAfterOptional.value.packed.map((entry) => entry.ref)).toEqual([
      "required-late",
    ]);
    expect(requiredAfterOptional.value.omitted).toEqual([
      { tier: 4, reasonCode: "budget", count: 1, tokens: 50 },
    ]);
    expect(requiredAfterOptional.value.totalTokens).toBe(20);
  });

  it("rejects duplicate refs and tier 1-3 marked optional", () => {
    expect(
      reduceContextPackV1({
        entries: [
          {
            tier: 4,
            required: false,
            tokens: 1,
            priority: 0,
            provenanceKind: "rule",
            ref: "dup",
          },
          {
            tier: 5,
            required: false,
            tokens: 1,
            priority: 0,
            provenanceKind: "rule",
            ref: "dup",
          },
        ],
        budget: { maxTokens: 10, reservedOutputTokens: 0 },
      }),
    ).toEqual({ status: "error", code: "CONTEXT_PACK_INPUT_INVALID" });
    expect(
      reduceContextPackV1({
        entries: [
          {
            tier: 1,
            required: false,
            tokens: 1,
            priority: 0,
            provenanceKind: "explicit-resource",
            ref: "safety",
          },
        ],
        budget: { maxTokens: 10, reservedOutputTokens: 0 },
      }),
    ).toEqual({ status: "error", code: "CONTEXT_PACK_INPUT_INVALID" });
  });

  it("source stays a pure domain reducer", () => {
    expect(SOURCE).toContain("reduceContextPackV1");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("tokenizer");
    expect(SOURCE).not.toContain("context-pack-builder");
    expect(SOURCE).not.toContain("absolutePath");
  });
});
