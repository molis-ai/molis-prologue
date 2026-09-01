import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateMcpProcessLocalConfigV1 } from "../../../src/mcp/core/domain/process-local-config.js";
import { validateMcpProcessLocalTransportV1 } from "../../../src/mcp/core/domain/process-local-transport.js";
import { validateMcpServerConfigCoreV1 } from "../../../src/mcp/core/domain/server-config-core.js";

type Expected = Readonly<{
  status: "ok" | "error";
  name?: string;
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
  fixtureId: "FX-ITEM-21-018";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/process-local-config.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/mcp/core/domain/process-local-config.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-auth",
  "extra-revisions",
  "missing-transport",
  "missing-core",
  "extra-autoAllow",
  "extra-root",
  "empty-id",
] as const;

const LEGAL_CORE = Object.freeze({
  name: "mcp.local",
  enabled: true,
  limits: Object.freeze({ messageBytes: 1024, schemaBytes: 1024, timeoutMs: 100 }),
  toolPolicy: Object.freeze({ default: "ask" }),
});
const LEGAL_TRANSPORT = Object.freeze({
  kind: "process-local",
  attachmentRef: Object.freeze({
    kind: "mcp-transport-attachment",
    id: "att.local",
    revision: 1,
  }),
});
const LEGAL_CONFIG = Object.freeze({
  ...LEGAL_CORE,
  transport: LEGAL_TRANSPORT,
});

describe("FX-ITEM-21-018 MCP process-local config envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-21-018");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateMcpProcessLocalConfigV1(row.input);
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
    expect(Object.isFrozen(result.value.transport)).toBe(true);
    expect(Object.isFrozen(result.value.transport.attachmentRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "name",
      "enabled",
      "limits",
      "toolPolicy",
      "transport",
    ]);
    expect(result.value.name).toBe(row.expected.name);
    expect(result.value.enabled).toBe(true);
    expect(result.value.toolPolicy.default).toBe("ask");
    expect(result.value.transport.kind).toBe("process-local");
    expect(result.value.transport.attachmentRef).toEqual({
      kind: "mcp-transport-attachment",
      id: row.expected.attachmentId,
      revision: 1,
    });
  });

  it("http transport, toolPolicy autoAllow, and -0 revision are MCP_INVALID_CONFIG", () => {
    expect(
      validateMcpProcessLocalConfigV1({
        ...LEGAL_CORE,
        transport: {
          kind: "http",
          attachmentRef: { kind: "mcp-transport-attachment", id: "att.local", revision: 1 },
        },
      }),
    ).toEqual({ status: "error", code: "MCP_INVALID_CONFIG" });
    expect(
      validateMcpProcessLocalConfigV1({
        ...LEGAL_CORE,
        toolPolicy: { default: "ask", autoAllow: [] },
        transport: LEGAL_TRANSPORT,
      }),
    ).toEqual({ status: "error", code: "MCP_INVALID_CONFIG" });
    expect(
      validateMcpProcessLocalConfigV1({
        ...LEGAL_CORE,
        transport: {
          kind: "process-local",
          attachmentRef: { kind: "mcp-transport-attachment", id: "att.local", revision: -0 },
        },
      }),
    ).toEqual({ status: "error", code: "MCP_INVALID_CONFIG" });
  });

  it("CORE and LOCAL reject the five-key config that this envelope accepts", () => {
    expect(validateMcpServerConfigCoreV1(LEGAL_CONFIG)).toEqual({
      status: "error",
      code: "MCP_INVALID_CONFIG",
    });
    expect(validateMcpProcessLocalTransportV1(LEGAL_CONFIG)).toEqual({
      status: "error",
      code: "MCP_INVALID_CONFIG",
    });
    const result = validateMcpProcessLocalConfigV1(LEGAL_CONFIG);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.name).toBe("mcp.local");
    expect(result.value.transport.attachmentRef.id).toBe("att.local");
  });

  it("source calls CORE and LOCAL and does not wrap 001-C～G or invent config codes", () => {
    expect(SOURCE).toContain("validateMcpServerConfigCoreV1");
    expect(SOURCE).toContain("validateMcpProcessLocalTransportV1");
    expect(SOURCE).not.toContain("classifyMcpTransportKindV1");
    expect(SOURCE).not.toContain("classifyMcpToolPolicyDefaultV1");
    expect(SOURCE).not.toContain("validateMcpServerLimitsV1");
    expect(SOURCE).not.toContain("MCP_CONFIG_INVALID");
    expect(SOURCE).not.toContain("MCP_ATTACHMENT_MISSING");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("skill/domain");
  });
});
