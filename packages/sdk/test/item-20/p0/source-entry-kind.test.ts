import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifySkillSourceEntryKindV1 } from "../../../src/skill/core/domain/source-entry-kind.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "kind";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-20-020";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/source-entry-kind.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/source-entry-kind.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "regular-file",
  "directory",
  "symlink",
  "device",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-20-001-I classifySkillSourceEntryKindV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-020");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("kind");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifySkillSourceEntryKindV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { kind: row.expected.kind },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["kind"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden sourceRef/byteLength", () => {
    expect(classifySkillSourceEntryKindV1({})).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(classifySkillSourceEntryKindV1({ kind: "" })).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(
      classifySkillSourceEntryKindV1({
        kind: "regular-file",
        sourceRef: "source-1",
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    expect(
      classifySkillSourceEntryKindV1({
        kind: "regular-file",
        byteLength: 12,
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifySkillSourceEntryKindV1");
    expect(SOURCE).toContain("regular-file");
    expect(SOURCE).toContain("SKILL_INVALID_MANIFEST");
    expect(SOURCE).not.toContain("SKILL_SOURCE_KIND_INVALID");
    expect(SOURCE).not.toContain("SKILL_SOURCE_DENIED");
    expect(SOURCE).not.toContain("discovery-budget");
    expect(SOURCE).not.toContain("intent-state");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
