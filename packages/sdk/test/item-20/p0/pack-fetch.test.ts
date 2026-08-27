import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSkillPackExactCommitCoreV1 } from "../../../src/skill/core/domain/pack-exact.js";
import { validateSkillPackFetchInputV1 } from "../../../src/skill/core/domain/pack-fetch.js";

type Expected = Readonly<{
  status: "ok" | "error";
  packSourceId?: string;
  provenance?: string;
  licenseId?: string;
  deadlineAt?: string;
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
  fixtureId: "FX-ITEM-20-048";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/pack-fetch.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/pack-fetch.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-digest",
  "extra-persist",
  "missing-deadline",
  "missing-commit",
  "wrong-kind",
  "extra-root",
  "empty-deadline",
] as const;

const LEGAL_EXACT = Object.freeze({
  packSourceRef: Object.freeze({
    kind: "skill-pack-source",
    id: "pack.src.1",
    revision: 1,
  }),
  provenance: "prov.1",
  licenseId: "lic.1",
});

const LEGAL_FETCH = Object.freeze({
  exactCommit: LEGAL_EXACT,
  deadlineAt: "due.1",
  idempotencyKey: "idem.1",
});

describe("FX-ITEM-20-048 Skill pack fetch input", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-048");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillPackFetchInputV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.exactCommit)).toBe(true);
    expect(Object.isFrozen(result.value.exactCommit.packSourceRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["exactCommit", "deadlineAt", "idempotencyKey"]);
    expect(Object.keys(result.value.exactCommit)).toEqual(["packSourceRef", "provenance", "licenseId"]);
    expect(result.value.exactCommit.packSourceRef).toEqual({
      kind: "skill-pack-source",
      id: row.expected.packSourceId,
      revision: 1,
    });
    expect(result.value.exactCommit.provenance).toBe(row.expected.provenance);
    expect(result.value.exactCommit.licenseId).toBe(row.expected.licenseId);
    expect(result.value.deadlineAt).toBe(row.expected.deadlineAt);
    expect(result.value.idempotencyKey).toBe(row.expected.idempotencyKey);
    expect(Object.prototype.hasOwnProperty.call(result.value, "expectedDigest")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "commitHash")).toBe(false);
  });

  it("EXACT three-key envelope is independently illegal here", () => {
    expect(validateSkillPackExactCommitCoreV1(LEGAL_EXACT).status).toBe("ok");
    expect(validateSkillPackFetchInputV1(LEGAL_EXACT)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(validateSkillPackExactCommitCoreV1(LEGAL_FETCH)).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    const result = validateSkillPackFetchInputV1(LEGAL_FETCH);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.exactCommit.packSourceRef.id).toBe("pack.src.1");
    expect(result.value.deadlineAt).toBe("due.1");
    expect(result.value.idempotencyKey).toBe("idem.1");
  });

  it("deadlineAt with NUL is SKILL_INVALID_MANIFEST", () => {
    expect(
      validateSkillPackFetchInputV1({
        ...LEGAL_FETCH,
        deadlineAt: "due\0.1",
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source calls EXACT and does not call RESOLVE/PACK/META/DEADLINE", () => {
    expect(SOURCE).toContain("validateSkillPackExactCommitCoreV1");
    expect(SOURCE).not.toContain("validateSkillPackResolveInputV1");
    expect(SOURCE).not.toContain("validateSkillRegisterPackV1");
    expect(SOURCE).not.toContain("validateSkillRegisterMetaV1");
    expect(SOURCE).not.toContain("validateSkillDiscoveryDeadlineV1");
    expect(SOURCE).not.toContain("SKILL_PACK_INVALID");
    expect(SOURCE).not.toContain("SKILL_FETCH_INVALID");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("plugin/domain");
    expect(SOURCE).not.toContain("mcp/domain");
    expect(SOURCE).not.toContain("delivery/domain");
  });
});
