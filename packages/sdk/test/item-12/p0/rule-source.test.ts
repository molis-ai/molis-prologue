import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyRuleSourceV1 } from "../../../src/policy/core/domain/rule-source.js";

type Expected = Readonly<{
  status: "ok" | "error";
  source?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "rule-source";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-12-013";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-12/rule-source.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/policy/core/domain/rule-source.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "managed",
  "runtime",
  "project",
  "user",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-12-001-E classifyRuleSourceV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-12-013");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("rule-source");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyRuleSourceV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { source: row.expected.source },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["source"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden hard extra-key", () => {
    expect(classifyRuleSourceV1({})).toEqual({
      status: "error",
      code: "POLICY_INPUT_INVALID",
    });
    expect(classifyRuleSourceV1({ source: "" })).toEqual({
      status: "error",
      code: "POLICY_INPUT_INVALID",
    });
    expect(
      classifyRuleSourceV1({
        source: "user",
        hard: true,
      }),
    ).toEqual({ status: "error", code: "POLICY_INPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyRuleSourceV1");
    expect(SOURCE).toContain("managed");
    expect(SOURCE).toContain("runtime");
    expect(SOURCE).toContain("project");
    expect(SOURCE).toContain("user");
    expect(SOURCE).toContain("POLICY_INPUT_INVALID");
    expect(SOURCE).not.toContain("RULE_SOURCE_INVALID");
    expect(SOURCE).not.toContain("rule-action");
    expect(SOURCE).not.toContain("decision");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
