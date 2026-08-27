import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSkillDiscoveryBudgetV1 } from "../../../src/skill/core/domain/discovery-budget.js";
import { validateSkillDiscoveryInputV1 } from "../../../src/skill/core/domain/discovery-input.js";

type Expected = Readonly<{
  status: "ok" | "error";
  sourceId?: string;
  ignoreId?: string;
  maxEntries?: number;
  maxBytes?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-039";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/discovery-input.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/discovery-input.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-deadline",
  "extra-abort",
  "missing-source",
  "missing-budget",
  "wrong-kind",
  "extra-root",
  "empty-id",
] as const;

const LEGAL_BUDGET = Object.freeze({
  maxEntries: 1,
  maxBytes: 1,
});

const LEGAL_DISCOVER = Object.freeze({
  sourceRef: Object.freeze({ kind: "skill-source", id: "src.1", revision: 1 }),
  ignoreSnapshotRef: Object.freeze({ kind: "ignore-snapshot", id: "ign.1", revision: 1 }),
  maxEntries: 1,
  maxBytes: 1,
});

describe("FX-ITEM-20-039 Skill discovery envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-039");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillDiscoveryInputV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.sourceRef)).toBe(true);
    expect(Object.isFrozen(result.value.ignoreSnapshotRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "sourceRef",
      "ignoreSnapshotRef",
      "maxEntries",
      "maxBytes",
    ]);
    expect(result.value.sourceRef).toEqual({
      kind: "skill-source",
      id: row.expected.sourceId,
      revision: 1,
    });
    expect(result.value.ignoreSnapshotRef).toEqual({
      kind: "ignore-snapshot",
      id: row.expected.ignoreId,
      revision: 1,
    });
    expect(result.value.maxEntries).toBe(row.expected.maxEntries);
    expect(result.value.maxBytes).toBe(row.expected.maxBytes);
  });

  it("001-F rejects the four-key envelope that this Domain accepts", () => {
    expect(validateSkillDiscoveryBudgetV1(LEGAL_DISCOVER)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    const result = validateSkillDiscoveryInputV1(LEGAL_DISCOVER);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.sourceRef.id).toBe("src.1");
    expect(result.value.maxEntries).toBe(1);
  });

  it("001-F two-key budget is independently illegal here", () => {
    expect(validateSkillDiscoveryBudgetV1(LEGAL_BUDGET).status).toBe("ok");
    expect(validateSkillDiscoveryInputV1(LEGAL_BUDGET)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
  });

  it("budget overflow and sourceRef.revision=-0 pass through", () => {
    expect(
      validateSkillDiscoveryInputV1({
        ...LEGAL_DISCOVER,
        maxEntries: 10001,
      }),
    ).toEqual({ status: "error", code: "SKILL_LIMIT_EXCEEDED" });
    expect(
      validateSkillDiscoveryInputV1({
        ...LEGAL_DISCOVER,
        sourceRef: { kind: "skill-source", id: "src.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source calls 001-F and does not wrap UPDATE or invent discovery codes", () => {
    expect(SOURCE).toContain("validateSkillDiscoveryBudgetV1");
    expect(SOURCE).not.toContain("validateSkillUpdateMetaV1");
    expect(SOURCE).not.toContain("validateSkillRegisterMetaV1");
    expect(SOURCE).not.toContain("SKILL_DISCOVERY_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("mcp/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
  });
});
