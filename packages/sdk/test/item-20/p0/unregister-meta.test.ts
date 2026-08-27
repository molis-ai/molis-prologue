import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSkillUnregisterMetaV1 } from "../../../src/skill/core/domain/unregister-meta.js";
import { validateSkillUpdateMetaV1 } from "../../../src/skill/core/domain/update-meta.js";

type Expected = Readonly<{
  status: "ok" | "error";
  skillId?: string;
  expectedRevision?: number;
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
  fixtureId: "FX-ITEM-20-040";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/unregister-meta.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/unregister-meta.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-provenance",
  "extra-origin",
  "missing-ref",
  "missing-key",
  "wrong-kind",
  "extra-root",
  "empty-id",
] as const;

const LEGAL_UNREGISTER = Object.freeze({
  skillRef: Object.freeze({
    kind: "skill",
    id: "skill.read",
    revision: 1,
  }),
  expectedRevision: 1,
  idempotencyKey: "unreg.1",
});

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

describe("FX-ITEM-20-040 Skill unregister meta envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-040");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillUnregisterMetaV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.skillRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["skillRef", "expectedRevision", "idempotencyKey"]);
    expect(result.value.skillRef).toEqual({
      kind: "skill",
      id: row.expected.skillId,
      revision: 1,
    });
    expect(result.value.expectedRevision).toBe(row.expected.expectedRevision);
    expect(result.value.idempotencyKey).toBe(row.expected.idempotencyKey);
  });

  it("expectedRevision=-0 and skillRef.revision=-0 are SKILL_INVALID_MANIFEST", () => {
    expect(
      validateSkillUnregisterMetaV1({
        ...LEGAL_UNREGISTER,
        expectedRevision: -0,
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    expect(
      validateSkillUnregisterMetaV1({
        ...LEGAL_UNREGISTER,
        skillRef: { kind: "skill", id: "skill.read", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("UPDATE five-key envelope is illegal here and legal for update meta", () => {
    expect(validateSkillUnregisterMetaV1(LEGAL_UPDATE)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    const result = validateSkillUpdateMetaV1(LEGAL_UPDATE);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.provenance).toBe("local-pack");
    expect(result.value.idempotencyKey).toBe("upd.1");
    expect(validateSkillUpdateMetaV1(LEGAL_UNREGISTER)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
  });

  it("source does not call UPDATE or invent unregister codes", () => {
    expect(SOURCE).not.toContain("validateSkillUpdateMetaV1");
    expect(SOURCE).not.toContain("validateSkillRegisterMetaV1");
    expect(SOURCE).not.toContain("validateSkillManifestHeadV1");
    expect(SOURCE).not.toContain("SKILL_UNREGISTER_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("mcp/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
  });
});
