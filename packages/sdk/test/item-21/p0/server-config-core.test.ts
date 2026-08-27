import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateMcpServerConfigCoreV1 } from "../../../src/mcp/core/domain/server-config-core.js";

type Expected = Readonly<{
  status: "ok" | "error";
  default?: string;
  enabled?: boolean;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-21-016";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/server-config-core.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/mcp/core/domain/server-config-core.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-ask",
  "legal-deny",
  "extra-transport",
  "extra-autoAllow",
  "empty-name",
  "unknown-default",
  "limits-over",
  "enabled-one",
] as const;

describe("FX-ITEM-21-016 MCP server-config core envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-21-016");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateMcpServerConfigCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.limits)).toBe(true);
    expect(Object.isFrozen(result.value.toolPolicy)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["name", "enabled", "limits", "toolPolicy"]);
    expect(result.value.toolPolicy.default).toBe(row.expected.default);
    expect(result.value.enabled).toBe(row.expected.enabled);
  });

  it("NUL name is MCP_INVALID_CONFIG", () => {
    const result = validateMcpServerConfigCoreV1({
      name: "mcp.\0local",
      enabled: true,
      limits: { messageBytes: 1024, schemaBytes: 1024, timeoutMs: 100 },
      toolPolicy: { default: "ask" },
    });
    expect(result).toEqual({ status: "error", code: "MCP_INVALID_CONFIG" });
  });

  it("source calls 001-D / 001-G and does not wrap transport", () => {
    expect(SOURCE).toContain("classifyMcpToolPolicyDefaultV1");
    expect(SOURCE).toContain("validateMcpServerLimitsV1");
    expect(SOURCE).not.toContain("classifyMcpTransportKindV1");
    expect(SOURCE).not.toContain("MCP_NAME_INVALID");
    expect(SOURCE).not.toContain("MCP_CORE_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
  });
});
