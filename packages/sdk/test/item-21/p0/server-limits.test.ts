import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  MCP_MESSAGE_BYTES_MAX,
  MCP_SCHEMA_BYTES_MAX,
  MCP_TIMEOUT_MS_MAX,
  validateMcpServerLimitsV1,
} from "../../../src/mcp/core/domain/server-limits.js";
import { classifyMcpContentTrustV1 } from "../../../src/mcp/core/domain/content-trust.js";

type Expected = Readonly<{
  status: "ok" | "error";
  messageBytes?: number;
  schemaBytes?: number;
  timeoutMs?: number;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "server-limits";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-21-015";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/server-limits.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/mcp/core/domain/server-limits.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "lower-bounds",
  "message-bytes-max",
  "message-bytes-over",
  "extra-key",
]);

describe("WO-ITEM-21-001-G validateMcpServerLimitsV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-21-015");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("server-limits");
    }
    expect(MCP_MESSAGE_BYTES_MAX).toBe(8388608);
    expect(MCP_SCHEMA_BYTES_MAX).toBe(1048576);
    expect(MCP_TIMEOUT_MS_MAX).toBe(300000);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateMcpServerLimitsV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    expect(result).toEqual({
      status: "ok",
      value: {
        messageBytes: row.expected.messageBytes,
        schemaBytes: row.expected.schemaBytes,
        timeoutMs: row.expected.timeoutMs,
      },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["messageBytes", "schemaBytes", "timeoutMs"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects remaining bounds, -0, missing fields, and forbidden keys", () => {
    expect(
      validateMcpServerLimitsV1({
        messageBytes: 1024,
        schemaBytes: 1048576,
        timeoutMs: 300000,
      }),
    ).toEqual({
      status: "ok",
      value: { messageBytes: 1024, schemaBytes: 1048576, timeoutMs: 300000 },
    });
    expect(
      validateMcpServerLimitsV1({
        messageBytes: 1024,
        schemaBytes: 1048577,
        timeoutMs: 100,
      }),
    ).toEqual({ status: "error", code: "MCP_INVALID_CONFIG" });
    expect(
      validateMcpServerLimitsV1({
        messageBytes: 1024,
        schemaBytes: 1024,
        timeoutMs: 300001,
      }),
    ).toEqual({ status: "error", code: "MCP_INVALID_CONFIG" });
    expect(
      validateMcpServerLimitsV1({
        messageBytes: -0,
        schemaBytes: 1024,
        timeoutMs: 100,
      }),
    ).toEqual({ status: "error", code: "MCP_INVALID_CONFIG" });
    expect(
      validateMcpServerLimitsV1({
        messageBytes: 1024,
        schemaBytes: 1024,
      }),
    ).toEqual({ status: "error", code: "MCP_INVALID_CONFIG" });
    expect(
      classifyMcpContentTrustV1({ trust: "untrusted-mcp-resource" }).status,
    ).toBe("ok");
  });

  it("source stays a pure domain validator", () => {
    expect(SOURCE).toContain("validateMcpServerLimitsV1");
    expect(SOURCE).toContain("1024");
    expect(SOURCE).toContain("8388608");
    expect(SOURCE).toContain("1048576");
    expect(SOURCE).toContain("300000");
    expect(SOURCE).not.toContain("MCP_LIMIT_EXCEEDED");
    expect(SOURCE).not.toContain("MCP_RESPONSE_TOO_LARGE");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("sha256");
    expect(SOURCE).not.toContain("AtomicStore");
  });
});
