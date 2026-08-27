import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifySkillOriginV1 } from "../../../src/skill/core/domain/origin.js";
import { validateSkillRegisterMetaV1 } from "../../../src/skill/core/domain/register-meta.js";

type Expected = Readonly<{
  status: "ok" | "error";
  origin?: string;
  provenance?: string;
  licenseId?: string;
  idempotencyKey?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-037";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/register-meta.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/register-meta.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-manifest",
  "extra-content",
  "missing-origin",
  "missing-key",
  "unknown-origin",
  "extra-root",
  "empty-id",
] as const;

const LEGAL_META = Object.freeze({
  origin: "app",
  provenance: "local-pack",
  licenseId: "MIT",
  idempotencyKey: "reg.1",
});

describe("FX-ITEM-20-037 Skill register meta envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-037");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillRegisterMetaV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "origin",
      "provenance",
      "licenseId",
      "idempotencyKey",
    ]);
    expect(result.value.origin).toBe(row.expected.origin);
    expect(result.value.provenance).toBe(row.expected.provenance);
    expect(result.value.licenseId).toBe(row.expected.licenseId);
    expect(result.value.idempotencyKey).toBe(row.expected.idempotencyKey);
  });

  it("NUL provenance and origin=git are SKILL_INVALID_MANIFEST", () => {
    expect(
      validateSkillRegisterMetaV1({
        origin: "app",
        provenance: "local\0pack",
        licenseId: "MIT",
        idempotencyKey: "reg.1",
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    expect(
      validateSkillRegisterMetaV1({
        origin: "git",
        provenance: "local-pack",
        licenseId: "MIT",
        idempotencyKey: "reg.1",
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("001-K rejects the four-key meta that this envelope accepts", () => {
    expect(classifySkillOriginV1(LEGAL_META)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    const result = validateSkillRegisterMetaV1(LEGAL_META);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.origin).toBe("app");
    expect(result.value.idempotencyKey).toBe("reg.1");
  });

  it("source calls 001-K and does not wrap HEAD or invent register codes", () => {
    expect(SOURCE).toContain("classifySkillOriginV1");
    expect(SOURCE).not.toContain("validateSkillManifestHeadV1");
    expect(SOURCE).not.toContain("validateSkillManifestBodyV1");
    expect(SOURCE).not.toContain("validateSkillManifestIdentityV1");
    expect(SOURCE).not.toContain("validateSkillSourceEntryV1");
    expect(SOURCE).not.toContain("validateSkillSecretRequirementV1");
    expect(SOURCE).not.toContain("SKILL_REGISTER_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("mcp/domain");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
  });
});
