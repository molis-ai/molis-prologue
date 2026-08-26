import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compileSessionPurgePreviewDigestV1 } from "../../src/session/extensions/directory/domain/purge-preview.js";

type Expected = Readonly<{
  status: "ok" | "error";
  impactDigest?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "purge-preview-digest";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-080";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-purge-preview-digest.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/extensions/directory/domain/purge-preview.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-empty",
  "legal-key-destroy",
  "bool-mismatch",
  "unknown-state",
  "extra-key",
  "schema-version",
]);

function independentDigest(input: Record<string, unknown>): string {
  const fields = [
    "prologue-session-purge-preview-v1",
    String(input.ownerNamespaceDigest),
    String(input.sessionId),
    String(input.sessionRevision),
    String(input.sessionState),
    String(input.persistence),
    String(input.operationCount),
    String(input.resourceCount),
    String(input.encryptedContentCount),
    input.keyDestructionRequired === true ? "1" : "0",
    String(input.operationImpactDigest),
    String(input.resourceImpactDigest),
    String(input.referenceGenerationDigest),
    String(input.expiresAtMs),
  ];
  return `sha256:${createHash("sha256").update(fields.join("\0"), "utf8").digest("hex")}`;
}

describe("WO-ITEM-04-012-C compileSessionPurgePreviewDigestV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-080");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("purge-preview-digest");
    }
    expect(SOURCE).toContain("sha256Digest");
    expect(SOURCE).toContain("classifySessionStateV1");
    expect(SOURCE).toContain("classifySessionPersistenceV1");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("fn send");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = compileSessionPurgePreviewDigestV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    const oracle = independentDigest(row.input);
    expect(row.expected.impactDigest).toBe(oracle);
    expect(result).toEqual({
      status: "ok",
      value: { schemaVersion: 1, impactDigest: oracle },
    });
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual(["schemaVersion", "impactDigest"]);
    expect(Object.isFrozen(result.value)).toBe(true);
  });
});
