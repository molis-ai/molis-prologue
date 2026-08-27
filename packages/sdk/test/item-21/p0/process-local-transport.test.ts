import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyMcpTransportKindV1 } from "../../../src/mcp/core/domain/transport-kind.js";
import { validateMcpProcessLocalTransportV1 } from "../../../src/mcp/core/domain/process-local-transport.js";

type Expected = Readonly<{
  status: "ok" | "error";
  attachmentId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-21-017";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/process-local-transport.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/mcp/core/domain/process-local-transport.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-fingerprint",
  "extra-argv",
  "missing-transport",
  "missing-ref",
  "http-kind",
  "extra-root",
  "empty-id",
] as const;

const LEGAL_TRANSPORT = Object.freeze({
  kind: "process-local",
  attachmentRef: Object.freeze({
    kind: "mcp-transport-attachment",
    id: "att.local",
    revision: 1,
  }),
});

describe("FX-ITEM-21-017 MCP process-local transport envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-21-017");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateMcpProcessLocalTransportV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.attachmentRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["kind", "attachmentRef"]);
    expect(result.value.kind).toBe("process-local");
    expect(result.value.attachmentRef).toEqual({
      kind: "mcp-transport-attachment",
      id: row.expected.attachmentId,
      revision: 1,
    });
  });

  it("revision -0 and tool-kind attachmentRef are MCP_INVALID_CONFIG", () => {
    expect(
      validateMcpProcessLocalTransportV1({
        transport: {
          kind: "process-local",
          attachmentRef: { kind: "mcp-transport-attachment", id: "att.local", revision: -0 },
        },
      }),
    ).toEqual({ status: "error", code: "MCP_INVALID_CONFIG" });
    expect(
      validateMcpProcessLocalTransportV1({
        transport: {
          kind: "process-local",
          attachmentRef: { kind: "tool", id: "att.local", revision: 1 },
        },
      }),
    ).toEqual({ status: "error", code: "MCP_INVALID_CONFIG" });
  });

  it("001-E rejects the two-key transport that this envelope accepts", () => {
    expect(classifyMcpTransportKindV1(LEGAL_TRANSPORT)).toEqual({
      status: "error",
      code: "MCP_INVALID_CONFIG",
    });
    const result = validateMcpProcessLocalTransportV1({ transport: LEGAL_TRANSPORT });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.kind).toBe("process-local");
    expect(result.value.attachmentRef.id).toBe("att.local");
  });

  it("source calls 001-E and does not wrap CORE or invent attachment codes", () => {
    expect(SOURCE).toContain("classifyMcpTransportKindV1");
    expect(SOURCE).not.toContain("validateMcpServerConfigCoreV1");
    expect(SOURCE).not.toContain("classifyMcpToolPolicyDefaultV1");
    expect(SOURCE).not.toContain("validateMcpServerLimitsV1");
    expect(SOURCE).not.toContain("MCP_ATTACHMENT_MISSING");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
  });
});
