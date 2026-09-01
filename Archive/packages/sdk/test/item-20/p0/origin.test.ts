import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifySkillOriginV1 } from "../../../src/skill/core/domain/origin.js";

type Expected = Readonly<{
  status: "ok" | "error";
  origin?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "origin";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-022";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/origin.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/origin.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["app", "directory", "git-pack", "unknown-literal", "extra-key"]);

describe("WO-ITEM-20-001-K classifySkillOriginV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-022");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("origin");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifySkillOriginV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { origin: row.expected.origin },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["origin"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden sourceRef/path", () => {
    expect(classifySkillOriginV1({})).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(classifySkillOriginV1({ origin: "" })).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(
      classifySkillOriginV1({
        origin: "directory",
        sourceRef: "source-1",
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    expect(
      classifySkillOriginV1({
        origin: "git-pack",
        path: "/tmp/pack",
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifySkillOriginV1");
    expect(SOURCE).toContain("git-pack");
    expect(SOURCE).toContain("SKILL_INVALID_MANIFEST");
    expect(SOURCE).not.toContain("SKILL_ORIGIN_INVALID");
    expect(SOURCE).not.toContain("SKILL_MODE_UNAVAILABLE");
    expect(SOURCE).not.toContain("SKILL_SOURCE_DENIED");
    expect(SOURCE).not.toContain("binding-from");
    expect(SOURCE).not.toContain("source-entry-kind");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
