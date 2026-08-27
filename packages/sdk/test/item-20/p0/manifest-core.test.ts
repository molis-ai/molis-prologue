import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateSkillManifestCoreV1 } from "../../../src/skill/core/domain/manifest-core.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kind?: "INLINE" | "FORK" | "finite";
  idempotency?: "none" | "caller_key" | "pure";
  stepCount?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-030";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/manifest-core.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/manifest-core.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-inline",
  "legal-finite",
  "extra-timeout",
  "extra-secrets",
  "dummy-member",
  "unknown-idempotency",
  "cycle",
  "too-many",
] as const;

describe("FX-ITEM-20-030 SkillManifest core envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-030");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateSkillManifestCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.execution)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["execution", "idempotency"]);
    expect(result.value.idempotency).toBe(row.expected.idempotency);
    expect(result.value.execution.kind).toBe(row.expected.kind);
    if (result.value.execution.kind === "finite") {
      expect("stepCount" in result.value.execution).toBe(false);
      expect(Object.isFrozen(result.value.execution.steps)).toBe(true);
      expect(result.value.execution.steps).toHaveLength(row.expected.stepCount ?? 0);
      return;
    }
    expect(result.value.execution.contentRef).toEqual({
      kind: "result-resource",
      id: "res.skill.1",
      revision: 1,
    });
  });

  it("source calls 001-C / EXEC / FINITE and does not wrap INLINE or persist", () => {
    expect(SOURCE).toContain("classifySkillIdempotencyV1");
    expect(SOURCE).toContain("validateSkillExecutionV1");
    expect(SOURCE).toContain("validateFiniteSkillExecutionV1");
    expect(SOURCE).not.toContain("validateSkillInlineForkContentV1");
    expect(SOURCE).not.toContain("validateFiniteSkillStepV1");
    expect(SOURCE).not.toContain("SKILL_MANIFEST_INVALID");
    expect(SOURCE).not.toContain("SKILL_IDEMPOTENCY_INVALID");
    expect(SOURCE).not.toContain("SKILL_TIMEOUT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("prologue.skill.input.v1");
  });
});
