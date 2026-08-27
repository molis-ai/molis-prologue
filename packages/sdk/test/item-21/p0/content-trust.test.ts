import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyMcpContentTrustV1 } from "../../../src/mcp/core/domain/content-trust.js";

type Expected = Readonly<{
  status: "ok" | "error";
  trust?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "content-trust";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-21-014";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/content-trust.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/mcp/core/domain/content-trust.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "untrusted-mcp-resource",
  "untrusted-mcp-prompt",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-21-001-F classifyMcpContentTrustV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-21-014");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("content-trust");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyMcpContentTrustV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { trust: row.expected.trust },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["trust"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects missing field, empty string, trusted, and forbidden kind extra-key", () => {
    expect(classifyMcpContentTrustV1({})).toEqual({
      status: "error",
      code: "MCP_INVALID_CONFIG",
    });
    expect(classifyMcpContentTrustV1({ trust: "" })).toEqual({
      status: "error",
      code: "MCP_INVALID_CONFIG",
    });
    expect(classifyMcpContentTrustV1({ trust: "trusted" })).toEqual({
      status: "error",
      code: "MCP_INVALID_CONFIG",
    });
    expect(
      classifyMcpContentTrustV1({
        trust: "untrusted-mcp-prompt",
        kind: "stdio",
      }),
    ).toEqual({ status: "error", code: "MCP_INVALID_CONFIG" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyMcpContentTrustV1");
    expect(SOURCE).toContain("untrusted-mcp-resource");
    expect(SOURCE).toContain("untrusted-mcp-prompt");
    expect(SOURCE).toContain("MCP_INVALID_CONFIG");
    expect(SOURCE).not.toContain("MCP_CONTENT_TRUST_INVALID");
    expect(SOURCE).not.toContain("MCP_PROMPT_UNTRUSTED");
    expect(SOURCE).not.toContain("MCP_RESOURCE_DENIED");
    expect(SOURCE).not.toContain("connection-transition");
    expect(SOURCE).not.toContain("tool-policy-default");
    expect(SOURCE).not.toContain("transport-kind");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
