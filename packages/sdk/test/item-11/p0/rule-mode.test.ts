import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyContextRuleModeV1 } from "../../../src/agent/core/domain/rule-mode.js";

type Expected = Readonly<{
  status: "ok" | "error";
  mode?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "mode";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-11-009";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-11/rule-mode.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/rule-mode.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "always",
  "auto",
  "glob",
  "manual",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-11-002-A classifyContextRuleModeV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-11-009");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("mode");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyContextRuleModeV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { mode: row.expected.mode },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["mode"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden path/rootRef", () => {
    expect(classifyContextRuleModeV1({})).toEqual({
      status: "error",
      code: "RULE_SYNTAX_INVALID",
    });
    expect(classifyContextRuleModeV1({ mode: "" })).toEqual({
      status: "error",
      code: "RULE_SYNTAX_INVALID",
    });
    expect(
      classifyContextRuleModeV1({
        mode: "always",
        path: "AGENTS.md",
      }),
    ).toEqual({ status: "error", code: "RULE_SYNTAX_INVALID" });
    expect(
      classifyContextRuleModeV1({
        mode: "always",
        rootRef: "root-1",
      }),
    ).toEqual({ status: "error", code: "RULE_SYNTAX_INVALID" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyContextRuleModeV1");
    expect(SOURCE).toContain("always");
    expect(SOURCE).toContain("RULE_SYNTAX_INVALID");
    expect(SOURCE).not.toContain("RULE_MODE_INVALID");
    expect(SOURCE).not.toContain("RULE_IDENTITY_CONFLICT");
    expect(SOURCE).not.toContain("RULE_SCOPE_OUTSIDE_ROOT");
    expect(SOURCE).not.toContain("context-pack");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
