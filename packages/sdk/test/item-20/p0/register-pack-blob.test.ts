import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSkillManifestHeadV1 } from "../../../src/skill/core/domain/manifest-head.js";
import { validateSkillRegisterPackBlobV1 } from "../../../src/skill/core/domain/register-pack-blob.js";
import { validateSkillRegisterPackV1 } from "../../../src/skill/core/domain/register-pack.js";

type Expected = Readonly<{
  status: "ok" | "error";
  origin?: string;
  provenance?: string;
  licenseId?: string;
  idempotencyKey?: string;
  manifestId?: string;
  contentId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-053";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/register-pack-blob.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/register-pack-blob.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-content",
  "extra-timeout",
  "missing-ref",
  "missing-manifest",
  "wrong-kind",
  "extra-root",
  "extra-hash",
] as const;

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
  origin: "app",
  provenance: "local-pack",
  licenseId: "MIT",
  idempotencyKey: "reg.1",
  manifest: LEGAL_HEAD,
});

const LEGAL_BLOB_REF = Object.freeze({
  kind: "result-resource" as const,
  id: "res.1",
  revision: 1,
});

const LEGAL_BLOB = Object.freeze({
  ...LEGAL_PACK,
  contentRef: LEGAL_BLOB_REF,
});

describe("FX-ITEM-20-053 Skill register pack blob envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-053");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillRegisterPackBlobV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("SKILL_BLOB_INVALID");
      expect(result.status === "error" && result.code).not.toBe("SKILL_REGISTER_INVALID");
      expect(result.status === "error" && result.code).not.toBe("SKILL_PACK_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.contentRef)).toBe(true);
    expect(Object.isFrozen(result.value.manifest)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "origin",
      "provenance",
      "licenseId",
      "idempotencyKey",
      "manifest",
      "contentRef",
    ]);
    expect(result.value.origin).toBe(row.expected.origin);
    expect(result.value.provenance).toBe(row.expected.provenance);
    expect(result.value.licenseId).toBe(row.expected.licenseId);
    expect(result.value.idempotencyKey).toBe(row.expected.idempotencyKey);
    expect(result.value.manifest.id).toBe(row.expected.manifestId);
    expect(result.value.contentRef).toEqual({
      kind: "result-resource",
      id: row.expected.contentId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "content")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "timeoutMs")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "requiredSecrets")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "contentHash")).toBe(false);
  });

  it("PACK five-key and HEAD seven-key envelopes are independently illegal here", () => {
    expect(validateSkillRegisterPackV1(LEGAL_PACK).status).toBe("ok");
    expect(validateSkillManifestHeadV1(LEGAL_HEAD).status).toBe("ok");
    expect(validateSkillRegisterPackBlobV1(LEGAL_PACK)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillRegisterPackBlobV1(LEGAL_HEAD)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillRegisterPackV1(LEGAL_BLOB)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    const result = validateSkillRegisterPackBlobV1(LEGAL_BLOB);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.contentRef).toEqual(LEGAL_BLOB_REF);
  });

  it("contentRef.revision=-0 is SKILL_INVALID_MANIFEST", () => {
    expect(
      validateSkillRegisterPackBlobV1({
        ...LEGAL_BLOB,
        contentRef: { kind: "result-resource", id: "res.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source extracts PACK and does not invent blob codes", () => {
    expect(SOURCE).toContain("validateSkillRegisterPackV1");
    expect(SOURCE).not.toContain("validateSkillInlineForkContentV1");
    expect(SOURCE).not.toContain("validateSkillRegisterMetaV1");
    expect(SOURCE).not.toContain("validateSkillManifestHeadV1");
    expect(SOURCE).not.toContain("validateSkillUpdatePackV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("SKILL_BLOB_INVALID");
    expect(SOURCE).not.toContain("SKILL_REGISTER_INVALID");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("mcp/domain");
  });
});
