import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyRuleActionV1 } from "../../../src/policy/core/domain/rule-action.js";

type Expected = Readonly<{
  status: "ok" | "error";
  action?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "rule-action";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-12-012";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-12/rule-action.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/policy/core/domain/rule-action.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["allow", "ask", "deny", "unknown-literal", "extra-key"]);

describe("WO-ITEM-12-001-D classifyRuleActionV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-12-012");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("rule-action");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyRuleActionV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { action: row.expected.action },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["action"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden source extra-key", () => {
    expect(classifyRuleActionV1({})).toEqual({
      status: "error",
      code: "POLICY_INPUT_INVALID",
    });
    expect(classifyRuleActionV1({ action: "" })).toEqual({
      status: "error",
      code: "POLICY_INPUT_INVALID",
    });
    expect(
      classifyRuleActionV1({
        action: "deny",
        source: "managed",
      }),
    ).toEqual({ status: "error", code: "POLICY_INPUT_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyRuleActionV1");
    expect(SOURCE).toContain("allow");
    expect(SOURCE).toContain("ask");
    expect(SOURCE).toContain("deny");
    expect(SOURCE).toContain("POLICY_INPUT_INVALID");
    expect(SOURCE).not.toContain("RULE_ACTION_INVALID");
    expect(SOURCE).not.toContain("decision");
    expect(SOURCE).not.toContain("sandbox-mode");
    expect(SOURCE).not.toContain("approval-policy");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
