import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyMcpTransportKindV1 } from "../../../src/mcp/core/domain/transport-kind.js";

type Expected = Readonly<{
  status: "ok" | "error";
  kind?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "transport-kind";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-21-013";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/transport-kind.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/mcp/core/domain/transport-kind.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "stdio",
  "http",
  "process-local",
  "unknown-literal",
  "extra-key",
]);

describe("WO-ITEM-21-001-E classifyMcpTransportKindV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-21-013");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("transport-kind");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = classifyMcpTransportKindV1(row.input);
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

  it("rejects missing field, empty string, and forbidden fingerprint", () => {
    expect(classifyMcpTransportKindV1({})).toEqual({
      status: "error",
      code: "MCP_INVALID_CONFIG",
    });
    expect(classifyMcpTransportKindV1({ kind: "" })).toEqual({
      status: "error",
      code: "MCP_INVALID_CONFIG",
    });
    expect(
      classifyMcpTransportKindV1({
        kind: "http",
        fingerprint: "opaque",
      }),
    ).toEqual({ status: "error", code: "MCP_INVALID_CONFIG" });
  });

  it("source stays a pure domain classifier", () => {
    expect(SOURCE).toContain("classifyMcpTransportKindV1");
    expect(SOURCE).toContain("stdio");
    expect(SOURCE).toContain("http");
    expect(SOURCE).toContain("process-local");
    expect(SOURCE).toContain("MCP_INVALID_CONFIG");
    expect(SOURCE).not.toContain("MCP_TRANSPORT_KIND_INVALID");
    expect(SOURCE).not.toContain("MCP_TRANSPORT_TIMEOUT");
    expect(SOURCE).not.toContain("MCP_ATTACHMENT_MISSING");
    expect(SOURCE).not.toContain("tool-policy-default");
    expect(SOURCE).not.toContain("connection-transition");
    expect(SOURCE).not.toContain("Date");
    expect(SOURCE).not.toContain("AtomicStore");
    expect(SOURCE).not.toContain("sha256");
  });
});
