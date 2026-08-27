import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifySkillSourceEntryKindV1 } from "../../../src/skill/core/domain/source-entry-kind.js";
import { validateSkillSourceEntryV1 } from "../../../src/skill/core/domain/source-entry.js";

type Expected = Readonly<{
  status: "ok" | "error";
  entryId?: string;
  kind?: string;
  ignored?: boolean;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-036";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/source-entry.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/source-entry.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-bytes",
  "missing-ref",
  "missing-ignored",
  "unknown-kind",
  "extra-root",
  "empty-id",
] as const;

const LEGAL_ENTRY = Object.freeze({
  entryRef: Object.freeze({
    kind: "skill-source-entry",
    id: "entry.read",
    revision: 1,
  }),
  kind: "regular-file",
  ignored: false,
});

describe("FX-ITEM-20-036 SkillSourceEntry envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-036");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillSourceEntryV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.entryRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["entryRef", "kind", "ignored"]);
    expect(result.value.kind).toBe(row.expected.kind);
    expect(result.value.ignored).toBe(row.expected.ignored);
    expect(result.value.entryRef).toEqual({
      kind: "skill-source-entry",
      id: row.expected.entryId,
      revision: 1,
    });
  });

  it("revision -0, tool-kind entryRef, and ignored=0 are SKILL_INVALID_MANIFEST", () => {
    expect(
      validateSkillSourceEntryV1({
        entryRef: { kind: "skill-source-entry", id: "entry.read", revision: -0 },
        kind: "regular-file",
        ignored: false,
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    expect(
      validateSkillSourceEntryV1({
        entryRef: { kind: "tool", id: "entry.read", revision: 1 },
        kind: "regular-file",
        ignored: false,
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    expect(
      validateSkillSourceEntryV1({
        entryRef: { kind: "skill-source-entry", id: "entry.read", revision: 1 },
        kind: "regular-file",
        ignored: 0,
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("001-I rejects the three-key entry that this envelope accepts", () => {
    expect(classifySkillSourceEntryKindV1(LEGAL_ENTRY)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    const result = validateSkillSourceEntryV1(LEGAL_ENTRY);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.kind).toBe("regular-file");
    expect(result.value.ignored).toBe(false);
    expect(result.value.entryRef.id).toBe("entry.read");
  });

  it("source calls 001-I and does not wrap HEAD or invent source-entry codes", () => {
    expect(SOURCE).toContain("classifySkillSourceEntryKindV1");
    expect(SOURCE).not.toContain("validateSkillManifestHeadV1");
    expect(SOURCE).not.toContain("validateSkillManifestBodyV1");
    expect(SOURCE).not.toContain("validateSkillManifestCoreV1");
    expect(SOURCE).not.toContain("validateSkillDiscoveryBudgetV1");
    expect(SOURCE).not.toContain("validateSkillSecretRequirementV1");
    expect(SOURCE).not.toContain("SKILL_SOURCE_ENTRY_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("mcp/domain");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
  });
});
