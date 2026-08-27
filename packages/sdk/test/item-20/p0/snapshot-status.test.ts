import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifySkillStateV1 } from "../../../src/skill/core/domain/skill-state.js";
import { validateSkillSnapshotStatusV1 } from "../../../src/skill/core/domain/snapshot-status.js";

type Expected = Readonly<{
  status: "ok" | "error";
  skillId?: string;
  state?: string;
  registryRevision?: number;
  semanticVersion?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-043";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/snapshot-status.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/snapshot-status.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-manifest",
  "extra-hash",
  "missing-ref",
  "missing-state",
  "wrong-kind",
  "extra-root",
  "empty-version",
] as const;

const LEGAL_STATE = Object.freeze({ state: "active" });
const LEGAL_STATUS = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "skill", id: "skill.read", revision: 1 }),
  state: "active",
  registryRevision: 1,
  semanticVersion: "1.0.0",
});

describe("FX-ITEM-20-043 Skill snapshot status envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-043");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillSnapshotStatusV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "ref",
      "state",
      "registryRevision",
      "semanticVersion",
    ]);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.ref).toEqual({
      kind: "skill",
      id: row.expected.skillId,
      revision: 1,
    });
    expect(result.value.state).toBe(row.expected.state);
    expect(result.value.registryRevision).toBe(row.expected.registryRevision);
    expect(result.value.semanticVersion).toBe(row.expected.semanticVersion);
  });

  it("001-G one-key envelope is independently illegal here", () => {
    expect(classifySkillStateV1(LEGAL_STATE).status).toBe("ok");
    expect(validateSkillSnapshotStatusV1(LEGAL_STATE)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(classifySkillStateV1(LEGAL_STATUS)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    const result = validateSkillSnapshotStatusV1(LEGAL_STATUS);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("skill.read");
    expect(result.value.state).toBe("active");
  });

  it('registryRevision=-0 and schemaVersion="1" are SKILL_INVALID_MANIFEST', () => {
    expect(
      validateSkillSnapshotStatusV1({
        ...LEGAL_STATUS,
        registryRevision: -0,
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    expect(
      validateSkillSnapshotStatusV1({
        ...LEGAL_STATUS,
        schemaVersion: "1",
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source calls 001-G and does not call HEAD/PACK or invent snapshot codes", () => {
    expect(SOURCE).toContain("classifySkillStateV1");
    expect(SOURCE).toContain("classifySkillStateV1(Object.freeze({ state:");
    expect(SOURCE).not.toContain("validateSkillManifestHeadV1");
    expect(SOURCE).not.toContain("validateSkillRegisterPackV1");
    expect(SOURCE).not.toContain("validateSkillUpdatePackV1");
    expect(SOURCE).not.toContain("validateSkillUpdateMetaV1");
    expect(SOURCE).not.toContain("validateSkillRegisterMetaV1");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
    expect(SOURCE).not.toContain("SKILL_SNAPSHOT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("mcp/domain");
  });
});
