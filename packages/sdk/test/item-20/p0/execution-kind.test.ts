import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifySkillExecutionKindV1 } from "../../../src/skill/core/domain/execution-kind.js";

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
  fixtureId: "FX-ITEM-20-013";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/execution-kind.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/execution-kind.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["finite", "INLINE", "FORK", "unknown-literal", "extra-key"]);

describe("WO-ITEM-20-001-B classifySkillExecutionKindV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-013");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("kind");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifySkillExecutionKindV1(row.input);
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

  it("rejects missing field, empty string, and forbidden contentRef/steps", () => {
    expect(classifySkillExecutionKindV1({})).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(classifySkillExecutionKindV1({ kind: "" })).toEqual({
      status: "error",
      code: "SKILL_INVALID_MANIFEST",
    });
    expect(
      classifySkillExecutionKindV1({
        kind: "INLINE",
        contentRef: "content-1",
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    expect(
      classifySkillExecutionKindV1({
        kind: "finite",
        steps: [],
      }),
    ).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifySkillExecutionKindV1");
    expect(SOURCE).toContain("INLINE");
    expect(SOURCE).toContain("SKILL_INVALID_MANIFEST");
    expect(SOURCE).not.toContain("SKILL_EXECUTION_KIND_INVALID");
    expect(SOURCE).not.toContain("SKILL_LIMIT_EXCEEDED");
    expect(SOURCE).not.toContain("SKILL_DAG_CYCLE");
    expect(SOURCE).not.toContain("finite-limits");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
