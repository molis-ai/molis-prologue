import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { createMemorySecretScanner } from "../../src/observability/core/ports/secret-scanner.js";
import { issueSecretScanDecisionV1 } from "../../src/observability/core/domain/secret-scan.js";

const PEM = "-----BEGIN PRIVATE KEY-----";
const NOW = 1_700_000_000_000;

describe("WO-ITEM-24-002-C SecretScanner Port", () => {
  test("scan matches the 009-B issuer for allow", async () => {
    const input = { content: "ship the notes tomorrow", targetId: "notes.md", nowMs: NOW };
    const port = createMemorySecretScanner();
    const viaPort = await port.scan(input);
    const viaIssue = issueSecretScanDecisionV1(input);
    expect(viaPort).toEqual(viaIssue);
    expect(viaPort.status).toBe("ok");
    if (viaPort.status === "ok") {
      expect(viaPort.value.decision).toBe("allow");
    }
  });

  test("scan rejects extra keys and does not leak PEM text", async () => {
    const port = createMemorySecretScanner();
    const extra = await port.scan({
      content: `x ${PEM} y`,
      targetId: "notes.md",
      nowMs: NOW,
      extra: true,
    });
    expect(extra.status).toBe("error");
    const blocked = await port.scan({
      content: `x ${PEM} y`,
      targetId: "notes.md",
      nowMs: NOW,
    });
    expect(JSON.stringify(blocked)).not.toContain(PEM);
    expect(blocked.status).toBe("ok");
    if (blocked.status === "ok") {
      expect(blocked.value.decision).toBe("block");
    }
  });

  test("port source does not grow Host or ITEM-13", () => {
    const source = readFileSync(
      "packages/sdk/src/observability/core/ports/secret-scanner.ts",
      "utf8",
    );
    expect(source).toContain("createMemorySecretScanner");
    expect(source).not.toContain("ResultResource");
    expect(source).not.toContain("/session/");
    expect(source).not.toContain("/host/");
    expect(source).not.toContain("EvalReplay");
    expect(source).not.toContain("CompletionEvidence");
  });
});
