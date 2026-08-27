import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSkillDiscoveryDeadlineV1 } from "../../../src/skill/core/domain/discovery-deadline.js";
import { validateSkillPackResolveInputV1 } from "../../../src/skill/core/domain/pack-resolve.js";

type Expected = Readonly<{
  status: "ok" | "error";
  packSourceId?: string;
  requestedRef?: string;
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
  fixtureId: "FX-ITEM-20-046";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/pack-resolve.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/pack-resolve.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-digest",
  "extra-persist",
  "missing-deadline",
  "missing-ref",
  "wrong-kind",
  "extra-root",
  "empty-deadline",
] as const;

const LEGAL_DEADLINE = Object.freeze({
  sourceRef: Object.freeze({ kind: "skill-source", id: "src.1", revision: 1 }),
  ignoreSnapshotRef: Object.freeze({ kind: "ignore-snapshot", id: "ign.1", revision: 1 }),
  maxEntries: 1,
  maxBytes: 1,
  deadlineAt: "due.1",
});

const LEGAL_RESOLVE = Object.freeze({
  packSourceRef: Object.freeze({
    kind: "skill-pack-source",
    id: "pack.src.1",
    revision: 1,
  }),
  requestedRef: "skill.1",
  deadlineAt: "due.1",
});

describe("FX-ITEM-20-046 Skill pack resolve input", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-046");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillPackResolveInputV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.packSourceRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["packSourceRef", "requestedRef", "deadlineAt"]);
    expect(result.value.packSourceRef).toEqual({
      kind: "skill-pack-source",
      id: row.expected.packSourceId,
      revision: 1,
    });
    expect(result.value.requestedRef).toBe(row.expected.requestedRef);
    expect(result.value.deadlineAt).toBe(row.expected.deadlineAt);
  });

  it("DEADLINE five-key envelope is independently illegal here", () => {
    expect(validateSkillDiscoveryDeadlineV1(LEGAL_DEADLINE).status).toBe("ok");
    expect(validateSkillPackResolveInputV1(LEGAL_DEADLINE)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillDiscoveryDeadlineV1(LEGAL_RESOLVE)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    const result = validateSkillPackResolveInputV1(LEGAL_RESOLVE);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.packSourceRef.id).toBe("pack.src.1");
    expect(result.value.requestedRef).toBe("skill.1");
    expect(result.value.deadlineAt).toBe("due.1");
  });

  it("packSourceRef.revision=-0 is SKILL_INVALID_MANIFEST", () => {
    expect(
      validateSkillPackResolveInputV1({
        ...LEGAL_RESOLVE,
        packSourceRef: { kind: "skill-pack-source", id: "pack.src.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source does not call DEADLINE/DISCOVER/PACK or invent pack codes", () => {
    expect(SOURCE).not.toContain("validateSkillDiscoveryDeadlineV1");
    expect(SOURCE).not.toContain("validateSkillDiscoveryInputV1");
    expect(SOURCE).not.toContain("validateSkillRegisterPackV1");
    expect(SOURCE).not.toContain("validateSkillDiscoveryBudgetV1");
    expect(SOURCE).not.toContain("SKILL_PACK_INVALID");
    expect(SOURCE).not.toContain("SKILL_RESOLVE_INVALID");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("mcp/domain");
    expect(SOURCE).not.toContain("delivery/domain");
  });
});
