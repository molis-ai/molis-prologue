import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyMcpConnectionTransitionV1 } from "../../../src/mcp/core/domain/connection-transition.js";

type Expected = Readonly<{
  status: "ok" | "error";
  from?: string;
  to?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "transition";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-21-011";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-21/connection-transition.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/mcp/core/domain/connection-transition.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "configured-connecting",
  "ready-degraded",
  "degraded-ready",
  "closed-ready",
  "same-state",
  "extra-key",
]);

const LEGAL_EDGES = Object.freeze([
  ["configured", "connecting"],
  ["connecting", "ready"],
  ["connecting", "degraded"],
  ["connecting", "closed"],
  ["ready", "degraded"],
  ["degraded", "ready"],
  ["configured", "closed"],
  ["ready", "closed"],
  ["degraded", "closed"],
] as const);

describe("WO-ITEM-21-001-C classifyMcpConnectionTransitionV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-21-011");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("transition");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyMcpConnectionTransitionV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: { from: row.expected.from, to: row.expected.to },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["from", "to"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it.each(LEGAL_EDGES)("legal edge %s → %s", (from, to) => {
    const result = classifyMcpConnectionTransitionV1({ from, to });
    expect(result).toEqual({ status: "ok", value: { from, to } });
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("rejects closed terminal, skip-ahead, and reverse connecting", () => {
    expect(classifyMcpConnectionTransitionV1({ from: "closed", to: "connecting" })).toEqual({
      status: "error",
      code: "MCP_INVALID_CONFIG",
    });
    expect(classifyMcpConnectionTransitionV1({ from: "configured", to: "ready" })).toEqual({
      status: "error",
      code: "MCP_INVALID_CONFIG",
    });
    expect(classifyMcpConnectionTransitionV1({ from: "configured", to: "degraded" })).toEqual({
      status: "error",
      code: "MCP_INVALID_CONFIG",
    });
    expect(classifyMcpConnectionTransitionV1({ from: "ready", to: "connecting" })).toEqual({
      status: "error",
      code: "MCP_INVALID_CONFIG",
    });
    expect(classifyMcpConnectionTransitionV1({ from: "degraded", to: "connecting" })).toEqual({
      status: "error",
      code: "MCP_INVALID_CONFIG",
    });
  });

  it("rejects missing fields, unknown states, and forbidden latest", () => {
    expect(classifyMcpConnectionTransitionV1({ from: "configured" })).toEqual({
      status: "error",
      code: "MCP_INVALID_CONFIG",
    });
    expect(classifyMcpConnectionTransitionV1({ from: "configured", to: "online" })).toEqual({
      status: "error",
      code: "MCP_INVALID_CONFIG",
    });
    expect(
      classifyMcpConnectionTransitionV1({ from: "configured", to: "connecting", latest: true }),
    ).toEqual({ status: "error", code: "MCP_INVALID_CONFIG" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyMcpConnectionTransitionV1");
    expect(SOURCE).toContain("MCP_INVALID_CONFIG");
    expect(SOURCE).not.toContain("MCP_INVALID_TRANSITION");
    expect(SOURCE).not.toContain("MCP_TRANSPORT_CLOSED");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
