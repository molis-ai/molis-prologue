import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSkillManifestHeadV1 } from "../../../src/skill/core/domain/manifest-head.js";
import { validateSkillRegisterMetaV1 } from "../../../src/skill/core/domain/register-meta.js";
import { validateSkillRegisterPackV1 } from "../../../src/skill/core/domain/register-pack.js";

type Expected = Readonly<{
  status: "ok" | "error";
  origin?: string;
  provenance?: string;
  licenseId?: string;
  idempotencyKey?: string;
  manifestId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-041";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/register-pack.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/register-pack.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-content",
  "extra-timeout",
  "missing-manifest",
  "missing-key",
  "wrong-origin",
  "extra-root",
  "empty-id",
] as const;

const LEGAL_META = Object.freeze({
  origin: "app",
  provenance: "local-pack",
  licenseId: "MIT",
  idempotencyKey: "reg.1",
});

const LEGAL_HEAD = Object.freeze({
  schemaVersion: "1",
  id: "skill.read",
  version: "1.0.0",
  description: "Read files",
  execution: Object.freeze({
    kind: "INLINE",
    contentRef: Object.freeze({ kind: "result-resource", id: "res.skill.1", revision: 1 }),
  }),
  idempotency: "none",
  trigger: Object.freeze({ userInvocable: true, autoInvocable: false }),
});

const LEGAL_PACK = Object.freeze({
  ...LEGAL_META,
  manifest: LEGAL_HEAD,
});

describe("FX-ITEM-20-041 Skill register pack envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-041");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillRegisterPackV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.manifest)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "origin",
      "provenance",
      "licenseId",
      "idempotencyKey",
      "manifest",
    ]);
    expect(result.value.origin).toBe(row.expected.origin);
    expect(result.value.provenance).toBe(row.expected.provenance);
    expect(result.value.licenseId).toBe(row.expected.licenseId);
    expect(result.value.idempotencyKey).toBe(row.expected.idempotencyKey);
    expect(result.value.manifest.id).toBe(row.expected.manifestId);
    expect(Object.keys(result.value.manifest)).toEqual([
      "schemaVersion",
      "id",
      "version",
      "description",
      "execution",
      "idempotency",
      "trigger",
    ]);
  });

  it("META and HEAD envelopes are independently illegal here", () => {
    expect(validateSkillRegisterMetaV1(LEGAL_META).status).toBe("ok");
    expect(validateSkillManifestHeadV1(LEGAL_HEAD).status).toBe("ok");
    expect(validateSkillRegisterPackV1(LEGAL_META)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillRegisterPackV1(LEGAL_HEAD)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillRegisterMetaV1(LEGAL_PACK)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    const result = validateSkillRegisterPackV1(LEGAL_PACK);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.manifest.id).toBe("skill.read");
  });

  it("source calls META and HEAD and does not persist or invent register codes", () => {
    expect(SOURCE).toContain("validateSkillRegisterMetaV1");
    expect(SOURCE).toContain("validateSkillManifestHeadV1");
    expect(SOURCE).not.toContain("validateSkillUpdateMetaV1");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
    expect(SOURCE).not.toContain("SKILL_REGISTER_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("mcp/domain");
  });
});
