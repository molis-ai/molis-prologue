import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSkillManifestHeadV1 } from "../../../src/skill/core/domain/manifest-head.js";
import { validateSkillSnapshotEnvelopeV1 } from "../../../src/skill/core/domain/snapshot-envelope.js";
import { validateSkillSnapshotStatusV1 } from "../../../src/skill/core/domain/snapshot-status.js";

type Expected = Readonly<{
  status: "ok" | "error";
  skillId?: string;
  state?: string;
  registryRevision?: number;
  semanticVersion?: string;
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
  fixtureId: "FX-ITEM-20-044";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/snapshot-envelope.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/snapshot-envelope.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-source",
  "missing-manifest",
  "missing-ref",
  "extra-nested",
  "extra-root",
  "empty-version",
] as const;

const LEGAL_STATUS = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "skill", id: "skill.read", revision: 1 }),
  state: "active",
  registryRevision: 1,
  semanticVersion: "1.0.0",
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

const LEGAL_SNAP = Object.freeze({
  ...LEGAL_STATUS,
  manifest: LEGAL_HEAD,
});

describe("FX-ITEM-20-044 Skill snapshot envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-044");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillSnapshotEnvelopeV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.isFrozen(result.value.manifest)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "ref",
      "state",
      "registryRevision",
      "semanticVersion",
      "manifest",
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

  it("STATUS and HEAD envelopes are independently illegal here", () => {
    expect(validateSkillSnapshotStatusV1(LEGAL_STATUS).status).toBe("ok");
    expect(validateSkillManifestHeadV1(LEGAL_HEAD).status).toBe("ok");
    expect(validateSkillSnapshotEnvelopeV1(LEGAL_STATUS)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillSnapshotEnvelopeV1(LEGAL_HEAD)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillSnapshotStatusV1(LEGAL_SNAP)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    const result = validateSkillSnapshotEnvelopeV1(LEGAL_SNAP);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("skill.read");
    expect(result.value.manifest.id).toBe("skill.read");
    expect(result.value.manifest.schemaVersion).toBe("1");
  });

  it('registryRevision=-0 and schemaVersion="1" are SKILL_INVALID_MANIFEST', () => {
    expect(
      validateSkillSnapshotEnvelopeV1({
        ...LEGAL_SNAP,
        registryRevision: -0,
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    expect(
      validateSkillSnapshotEnvelopeV1({
        ...LEGAL_SNAP,
        schemaVersion: "1",
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source calls STATUS and HEAD and does not call PACK/001-G or invent snapshot codes", () => {
    expect(SOURCE).toContain("validateSkillSnapshotStatusV1");
    expect(SOURCE).toContain("validateSkillManifestHeadV1");
    expect(SOURCE).not.toContain("classifySkillStateV1");
    expect(SOURCE).not.toContain("validateSkillRegisterPackV1");
    expect(SOURCE).not.toContain("validateSkillUpdatePackV1");
    expect(SOURCE).not.toContain("validateSkillRegisterMetaV1");
    expect(SOURCE).not.toContain("validateSkillUpdateMetaV1");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
    expect(SOURCE).not.toContain("SKILL_SNAPSHOT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("mcp/domain");
  });
});
