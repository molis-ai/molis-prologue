import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateMcpToolSnapshotCapabilityV1 } from "../../../src/mcp/core/domain/tool-snapshot-capability.js";
import { validateMcpToolSnapshotCoreV1 } from "../../../src/mcp/core/domain/tool-snapshot-core.js";

type Expected = Readonly<{
  status: "ok" | "error";
  toolId?: string;
  serverId?: string;
  remoteName?: string;
  capabilityId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-21-020";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/tool-snapshot-capability.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/mcp/core/domain/tool-snapshot-capability.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-schema",
  "extra-fingerprint",
  "missing-cap",
  "wrong-kind",
  "missing-name",
  "extra-root",
  "empty-id",
] as const;

const LEGAL_TOOL = Object.freeze({
  ref: Object.freeze({ kind: "tool", id: "tool.read", revision: 1 }),
  serverRef: Object.freeze({ kind: "mcp-server", id: "mcp.local", revision: 1 }),
  remoteName: "read_file",
});

const LEGAL_CAP = Object.freeze({
  ...LEGAL_TOOL,
  capabilityReceiptRef: Object.freeze({
    kind: "mcp-capability-receipt",
    id: "cap.read",
    revision: 1,
  }),
});

describe("FX-ITEM-21-020 MCP Tool snapshot capabilityReceiptRef", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-21-020");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateMcpToolSnapshotCapabilityV1(row.input);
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
    expect(Object.isFrozen(result.value.capabilityReceiptRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "ref",
      "serverRef",
      "remoteName",
      "capabilityReceiptRef",
    ]);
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
    expect(result.value.capabilityReceiptRef).toEqual({
      kind: "mcp-capability-receipt",
      id: row.expected.capabilityId,
      revision: 1,
    });
  });

  it("TOOL three-key envelope is independently illegal here", () => {
    expect(validateMcpToolSnapshotCoreV1(LEGAL_TOOL).status).toBe("ok");
    expect(validateMcpToolSnapshotCapabilityV1(LEGAL_TOOL)).toEqual({
      status: "error",
      code: "MCP_INVALID_CONFIG",
    });
    expect(validateMcpToolSnapshotCoreV1(LEGAL_CAP)).toEqual({
      status: "error",
      code: "MCP_INVALID_CONFIG",
    });
    const result = validateMcpToolSnapshotCapabilityV1(LEGAL_CAP);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.capabilityReceiptRef.id).toBe("cap.read");
  });

  it("capabilityReceiptRef.revision=-0 is MCP_INVALID_CONFIG", () => {
    expect(
      validateMcpToolSnapshotCapabilityV1({
        ...LEGAL_CAP,
        capabilityReceiptRef: {
          kind: "mcp-capability-receipt",
          id: "cap.read",
          revision: -0,
        },
      }),
    ).toEqual({ status: "error", code: "MCP_INVALID_CONFIG" });
  });

  it("source calls TOOL and does not call CONFIG or invent snapshot codes", () => {
    expect(SOURCE).toContain("validateMcpToolSnapshotCoreV1");
    expect(SOURCE).not.toContain("validateMcpProcessLocalConfigV1");
    expect(SOURCE).not.toContain("validateMcpServerConfigCoreV1");
    expect(SOURCE).not.toContain("validateMcpProcessLocalTransportV1");
    expect(SOURCE).not.toContain("MCP_SNAPSHOT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
    expect(SOURCE).not.toContain("artifact/domain");
  });
});
