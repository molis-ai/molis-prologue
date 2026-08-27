import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSkillDiscoveryDeadlineV1 } from "../../../src/skill/core/domain/discovery-deadline.js";
import { validateSkillDiscoveryInputV1 } from "../../../src/skill/core/domain/discovery-input.js";

type Expected = Readonly<{
  status: "ok" | "error";
  sourceId?: string;
  ignoreId?: string;
  maxEntries?: number;
  maxBytes?: number;
  deadlineAt?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-045";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/discovery-deadline.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/discovery-deadline.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-abort",
  "extra-persist",
  "missing-deadline",
  "missing-source",
  "wrong-kind",
  "extra-root",
  "empty-deadline",
] as const;

const LEGAL_DISCOVER = Object.freeze({
  sourceRef: Object.freeze({ kind: "skill-source", id: "src.1", revision: 1 }),
  ignoreSnapshotRef: Object.freeze({ kind: "ignore-snapshot", id: "ign.1", revision: 1 }),
  maxEntries: 1,
  maxBytes: 1,
});

const LEGAL_DEADLINE = Object.freeze({
  ...LEGAL_DISCOVER,
  deadlineAt: "due.1",
});

describe("FX-ITEM-20-045 Skill discovery deadlineAt", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-045");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillDiscoveryDeadlineV1(row.input);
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
      "deadlineAt",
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
    expect(result.value.deadlineAt).toBe(row.expected.deadlineAt);
  });

  it("DISCOVER four-key envelope is independently illegal here", () => {
    expect(validateSkillDiscoveryInputV1(LEGAL_DISCOVER).status).toBe("ok");
    expect(validateSkillDiscoveryDeadlineV1(LEGAL_DISCOVER)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillDiscoveryInputV1(LEGAL_DEADLINE)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    const result = validateSkillDiscoveryDeadlineV1(LEGAL_DEADLINE);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.deadlineAt).toBe("due.1");
  });

  it("deadlineAt with NUL is SKILL_INVALID_MANIFEST", () => {
    expect(
      validateSkillDiscoveryDeadlineV1({
        ...LEGAL_DEADLINE,
        deadlineAt: "due\0.1",
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source calls DISCOVER and does not call 001-F or invent discovery codes", () => {
    expect(SOURCE).toContain("validateSkillDiscoveryInputV1");
    expect(SOURCE).not.toContain("validateSkillDiscoveryBudgetV1");
    expect(SOURCE).not.toContain("validateSkillUpdateMetaV1");
    expect(SOURCE).not.toContain("SKILL_DISCOVERY_INVALID");
    expect(SOURCE).not.toContain("SKILL_DEADLINE_INVALID");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("mcp/domain");
    expect(SOURCE).not.toContain("delivery/domain");
  });
});
