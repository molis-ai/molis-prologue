import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateFiniteSkillResumeInputV1 } from "../../../src/skill/core/domain/resume-input.js";
import { validateSkillPackFetchInputV1 } from "../../../src/skill/core/domain/pack-fetch.js";

type Expected = Readonly<{
  status: "ok" | "error";
  runId?: string;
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
  fixtureId: "FX-ITEM-20-049";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/resume-input.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/resume-input.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-abort",
  "extra-hash",
  "missing-run",
  "missing-key",
  "wrong-kind",
  "extra-root",
  "zero-revision",
] as const;

const LEGAL_RESUME = Object.freeze({
  runRef: Object.freeze({ kind: "finite-skill-run", id: "run.1", revision: 1 }),
  expectedRevision: 1,
  idempotencyKey: "resume.1",
});

const LEGAL_FETCH = Object.freeze({
  exactCommit: Object.freeze({
    packSourceRef: Object.freeze({
      kind: "skill-pack-source",
      id: "pack.src.1",
      revision: 1,
    }),
    provenance: "prov.1",
    licenseId: "lic.1",
  }),
  deadlineAt: "due.1",
  idempotencyKey: "idem.1",
});

describe("FX-ITEM-20-049 Skill finite resume input", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-049");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateFiniteSkillResumeInputV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.runRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["runRef", "expectedRevision", "idempotencyKey"]);
    expect(result.value.runRef).toEqual({
      kind: "finite-skill-run",
      id: row.expected.runId,
      revision: 1,
    });
    expect(result.value.expectedRevision).toBe(row.expected.expectedRevision);
    expect(result.value.idempotencyKey).toBe(row.expected.idempotencyKey);
    expect(Object.prototype.hasOwnProperty.call(result.value, "abortSignal")).toBe(false);
  });

  it("FETCH three-key envelope is independently illegal here", () => {
    expect(validateSkillPackFetchInputV1(LEGAL_FETCH).status).toBe("ok");
    expect(validateFiniteSkillResumeInputV1(LEGAL_FETCH)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillPackFetchInputV1(LEGAL_RESUME)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    const result = validateFiniteSkillResumeInputV1(LEGAL_RESUME);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.runRef.id).toBe("run.1");
    expect(result.value.expectedRevision).toBe(1);
    expect(result.value.idempotencyKey).toBe("resume.1");
  });

  it("expectedRevision=-0 and runRef.revision=-0 are SKILL_INVALID_MANIFEST", () => {
    expect(
      validateFiniteSkillResumeInputV1({
        ...LEGAL_RESUME,
        expectedRevision: -0,
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    expect(
      validateFiniteSkillResumeInputV1({
        ...LEGAL_RESUME,
        runRef: { kind: "finite-skill-run", id: "run.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source does not call FETCH/EXACT/RESOLVE or invent resume codes", () => {
    expect(SOURCE).not.toContain("validateSkillPackFetchInputV1");
    expect(SOURCE).not.toContain("validateSkillPackExactCommitCoreV1");
    expect(SOURCE).not.toContain("validateSkillPackResolveInputV1");
    expect(SOURCE).not.toContain("validateSkillRegisterPackV1");
    expect(SOURCE).not.toContain("SKILL_RESUME_INVALID");
    expect(SOURCE).not.toContain("SKILL_PACK_INVALID");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("artifact/domain");
    expect(SOURCE).not.toContain("delivery/domain");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("ui-control/domain");
  });
});
