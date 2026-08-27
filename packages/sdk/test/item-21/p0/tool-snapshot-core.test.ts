import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateMcpProcessLocalConfigV1 } from "../../../src/mcp/core/domain/process-local-config.js";
import { validateMcpToolSnapshotCoreV1 } from "../../../src/mcp/core/domain/tool-snapshot-core.js";

type Expected = Readonly<{
  status: "ok" | "error";
  toolId?: string;
  serverId?: string;
  remoteName?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-21-019";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/tool-snapshot-core.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/mcp/core/domain/tool-snapshot-core.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-schema",
  "extra-fingerprint",
  "missing-ref",
  "missing-name",
  "wrong-kind",
  "extra-root",
  "empty-id",
] as const;

const LEGAL_TOOL = Object.freeze({
  ref: Object.freeze({ kind: "tool", id: "tool.read", revision: 1 }),
  serverRef: Object.freeze({ kind: "mcp-server", id: "mcp.local", revision: 1 }),
  remoteName: "read_file",
});

const LEGAL_CONFIG = Object.freeze({
  name: "mcp.local",
  enabled: true,
  limits: Object.freeze({ messageBytes: 1024, schemaBytes: 1024, timeoutMs: 100 }),
  toolPolicy: Object.freeze({ default: "ask" }),
  transport: Object.freeze({
    kind: "process-local",
    attachmentRef: Object.freeze({
      kind: "mcp-transport-attachment",
      id: "att.local",
      revision: 1,
    }),
  }),
});

describe("FX-ITEM-21-019 MCP Tool snapshot core", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-21-019");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateMcpToolSnapshotCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.isFrozen(result.value.serverRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["ref", "serverRef", "remoteName"]);
    expect(result.value.ref).toEqual({
      kind: "tool",
      id: row.expected.toolId,
      revision: 1,
    });
    expect(result.value.serverRef).toEqual({
      kind: "mcp-server",
      id: row.expected.serverId,
      revision: 1,
    });
    expect(result.value.remoteName).toBe(row.expected.remoteName);
  });

  it("CONFIG five-key envelope is independently illegal here", () => {
    expect(validateMcpProcessLocalConfigV1(LEGAL_CONFIG).status).toBe("ok");
    expect(validateMcpToolSnapshotCoreV1(LEGAL_CONFIG)).toEqual({
      status: "error",
      code: "MCP_INVALID_CONFIG",
    });
    const result = validateMcpToolSnapshotCoreV1(LEGAL_TOOL);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.remoteName).toBe("read_file");
  });

  it("ref.revision=-0 is MCP_INVALID_CONFIG", () => {
    expect(
      validateMcpToolSnapshotCoreV1({
        ...LEGAL_TOOL,
        ref: { kind: "tool", id: "tool.read", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "MCP_INVALID_CONFIG" });
  });

  it("source does not call CONFIG or invent snapshot codes", () => {
    expect(SOURCE).not.toContain("validateMcpProcessLocalConfigV1");
    expect(SOURCE).not.toContain("validateMcpServerConfigCoreV1");
    expect(SOURCE).not.toContain("validateMcpProcessLocalTransportV1");
    expect(SOURCE).not.toContain("MCP_SNAPSHOT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("delivery/domain");
  });
});
