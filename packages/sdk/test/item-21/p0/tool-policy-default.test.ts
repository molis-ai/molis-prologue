import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyMcpToolPolicyDefaultV1 } from "../../../src/mcp/core/domain/tool-policy-default.js";

type Expected = Readonly<{
  status: "ok" | "error";
  default?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "default";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-21-012";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-21/tool-policy-default.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/mcp/core/domain/tool-policy-default.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["ask", "deny", "unknown-literal", "extra-key"]);

describe("WO-ITEM-21-001-D classifyMcpToolPolicyDefaultV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-21-012");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("default");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyMcpToolPolicyDefaultV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { default: row.expected.default },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["default"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, and forbidden autoAllow/transport", () => {
    expect(classifyMcpToolPolicyDefaultV1({})).toEqual({
      status: "error",
      code: "MCP_INVALID_CONFIG",
    });
    expect(classifyMcpToolPolicyDefaultV1({ default: "" })).toEqual({
      status: "error",
      code: "MCP_INVALID_CONFIG",
    });
    expect(
      classifyMcpToolPolicyDefaultV1({
        default: "ask",
        autoAllow: ["tool-1"],
      }),
    ).toEqual({ status: "error", code: "MCP_INVALID_CONFIG" });
    expect(
      classifyMcpToolPolicyDefaultV1({
        default: "deny",
        transport: "stdio",
      }),
    ).toEqual({ status: "error", code: "MCP_INVALID_CONFIG" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyMcpToolPolicyDefaultV1");
    expect(SOURCE).toContain("MCP_INVALID_CONFIG");
    expect(SOURCE).not.toContain("MCP_TOOL_POLICY_INVALID");
    expect(SOURCE).not.toContain("MCP_PERMISSION_DENIED");
    expect(SOURCE).not.toContain("connection-transition");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
