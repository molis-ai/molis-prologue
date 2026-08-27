import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  SKILL_DISCOVERY_MAX_BYTES_MAX,
  SKILL_DISCOVERY_MAX_ENTRIES_MAX,
  validateSkillDiscoveryBudgetV1,
} from "../../../src/skill/core/domain/discovery-budget.js";

type Expected = Readonly<{
  status: "ok" | "error";
  maxEntries?: number;
  maxBytes?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "budget";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-017";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/discovery-budget.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/discovery-budget.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "lower-bounds",
  "max-entries-10000",
  "max-entries-10001",
  "extra-key",
]);

describe("WO-ITEM-20-001-F validateSkillDiscoveryBudgetV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-017");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("budget");
    }
    expect(SKILL_DISCOVERY_MAX_ENTRIES_MAX).toBe(10000);
    expect(SKILL_DISCOVERY_MAX_BYTES_MAX).toBe(67108864);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillDiscoveryBudgetV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { maxEntries: row.expected.maxEntries, maxBytes: row.expected.maxBytes },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["maxEntries", "maxBytes"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects -0 as decode failure, and remaining overflow / forbidden source", () => {
    expect(validateSkillDiscoveryBudgetV1({ maxEntries: -0, maxBytes: 1 })).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillDiscoveryBudgetV1({ maxEntries: 1, maxBytes: 67108865 })).toEqual({
      status: "error",
      code: "SKILL_LIMIT_EXCEEDED",
    });
    expect(validateSkillDiscoveryBudgetV1({ maxEntries: 1 })).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(
      validateSkillDiscoveryBudgetV1({
        maxEntries: 1,
        maxBytes: 1,
        sourceRef: "source-1",
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source stays a pure domain validator", () => {
    expect(SOURCE).toContain("validateSkillDiscoveryBudgetV1");
    expect(SOURCE).toContain("10000");
    expect(SOURCE).toContain("67108864");
    expect(SOURCE).toContain("SKILL_LIMIT_EXCEEDED");
    expect(SOURCE).not.toContain("SKILL_SOURCE_DENIED");
    expect(SOURCE).not.toContain("SKILL_DAG_CYCLE");
    expect(SOURCE).not.toContain("finite-limits");
    expect(SOURCE).not.toContain("step-deadline");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
