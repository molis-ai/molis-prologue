import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSkillManifestIdentityV1 } from "../../../src/skill/core/domain/manifest-identity.js";

type Expected = Readonly<{
  status: "ok" | "error";
  id?: string;
  version?: string;
  description?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-031";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/manifest-identity.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/manifest-identity.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "space-description",
  "extra-timeout",
  "extra-secrets",
  "extra-execution",
  "bad-schema",
  "empty-id",
  "schema-one",
] as const;

describe("FX-ITEM-20-031 SkillManifest identity envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-031");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillManifestIdentityV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["schemaVersion", "id", "version", "description"]);
    expect(result.value.schemaVersion).toBe("1");
    expect(result.value.id).toBe(row.expected.id);
    expect(result.value.version).toBe(row.expected.version);
    expect(result.value.description).toBe(row.expected.description);
  });

  it("NUL id is SKILL_INVALID_MANIFEST", () => {
    expect(
      validateSkillManifestIdentityV1({
        schemaVersion: "1",
        id: "skill\0read",
        version: "1.0.0",
        description: "Read files",
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source does not wrap CORE or persist", () => {
    expect(SOURCE).not.toContain("validateSkillManifestCoreV1");
    expect(SOURCE).not.toContain("validateSkillExecutionV1");
    expect(SOURCE).not.toContain("classifySkillIdempotencyV1");
    expect(SOURCE).not.toContain("SKILL_ID_INVALID");
    expect(SOURCE).not.toContain("SKILL_NAME_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
  });
});
