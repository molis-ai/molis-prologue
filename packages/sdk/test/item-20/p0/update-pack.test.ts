import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSkillManifestHeadV1 } from "../../../src/skill/core/domain/manifest-head.js";
import { validateSkillRegisterPackV1 } from "../../../src/skill/core/domain/register-pack.js";
import { validateSkillUpdateMetaV1 } from "../../../src/skill/core/domain/update-meta.js";
import { validateSkillUpdatePackV1 } from "../../../src/skill/core/domain/update-pack.js";

type Expected = Readonly<{
  status: "ok" | "error";
  skillId?: string;
  expectedRevision?: number;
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
  fixtureId: "FX-ITEM-20-042";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/update-pack.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/update-pack.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-content",
  "extra-origin",
  "missing-manifest",
  "missing-key",
  "wrong-kind",
  "extra-root",
  "empty-id",
] as const;

const LEGAL_UPDATE = Object.freeze({
  skillRef: Object.freeze({
    kind: "skill",
    id: "skill.read",
    revision: 1,
  }),
  expectedRevision: 1,
  provenance: "local-pack",
  licenseId: "MIT",
  idempotencyKey: "upd.1",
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

const LEGAL_REWRITE = Object.freeze({
  ...LEGAL_UPDATE,
  manifest: LEGAL_HEAD,
});

const LEGAL_PACK = Object.freeze({
  origin: "app",
  provenance: "local-pack",
  licenseId: "MIT",
  idempotencyKey: "reg.1",
  manifest: LEGAL_HEAD,
});

describe("FX-ITEM-20-042 Skill update pack envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-042");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillUpdatePackV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.skillRef)).toBe(true);
    expect(Object.isFrozen(result.value.manifest)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "skillRef",
      "expectedRevision",
      "provenance",
      "licenseId",
      "idempotencyKey",
      "manifest",
    ]);
    expect(result.value.skillRef).toEqual({
      kind: "skill",
      id: row.expected.skillId,
      revision: 1,
    });
    expect(result.value.expectedRevision).toBe(row.expected.expectedRevision);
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

  it("UPDATE, PACK and HEAD envelopes are independently illegal here", () => {
    expect(validateSkillUpdateMetaV1(LEGAL_UPDATE).status).toBe("ok");
    expect(validateSkillRegisterPackV1(LEGAL_PACK).status).toBe("ok");
    expect(validateSkillManifestHeadV1(LEGAL_HEAD).status).toBe("ok");
    expect(validateSkillUpdatePackV1(LEGAL_UPDATE)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillUpdatePackV1(LEGAL_PACK)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillUpdatePackV1(LEGAL_HEAD)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillUpdateMetaV1(LEGAL_REWRITE)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    const result = validateSkillUpdatePackV1(LEGAL_REWRITE);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.manifest.id).toBe("skill.read");
    expect(result.value.skillRef.id).toBe("skill.read");
  });

  it("expectedRevision=-0 and skillRef.revision=-0 are SKILL_INVALID_MANIFEST", () => {
    expect(
      validateSkillUpdatePackV1({
        ...LEGAL_REWRITE,
        expectedRevision: -0,
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    expect(
      validateSkillUpdatePackV1({
        ...LEGAL_REWRITE,
        skillRef: { kind: "skill", id: "skill.read", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source calls UPDATE and HEAD and does not call PACK/META or invent rewrite codes", () => {
    expect(SOURCE).toContain("validateSkillUpdateMetaV1");
    expect(SOURCE).toContain("validateSkillManifestHeadV1");
    expect(SOURCE).not.toContain("validateSkillRegisterMetaV1");
    expect(SOURCE).not.toContain("validateSkillRegisterPackV1");
    expect(SOURCE).not.toContain("validateSkillUnregisterMetaV1");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
    expect(SOURCE).not.toContain("SKILL_REWRITE_INVALID");
    expect(SOURCE).not.toContain("SKILL_UPDATE_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("mcp/domain");
  });
});
