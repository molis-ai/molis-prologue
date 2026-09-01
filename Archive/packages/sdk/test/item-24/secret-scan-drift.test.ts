import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { issueSecretScanDecisionV1 } from "../../src/observability/core/domain/secret-scan.js";

type FixtureCase = Readonly<{
  id: string;
  op: "issue" | "reissue" | "drift";
  given: "plain" | "plain-then-changed" | "extra" | "pem";
  expected: Readonly<{
    status: "ok" | "error";
    decision?: "allow" | "block";
    sameRef?: boolean;
    code?: string;
  }>;
}>;

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-24-008";
  readonly cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "CAS-01-allow-receipt",
  "CAS-02-same-inputs-same-ref",
  "NEG-01-content-drift",
  "NEG-02-extra-key",
  "NEG-03-block-no-plaintext",
] as const;

const PEM = "-----BEGIN PRIVATE KEY-----";
const NOW = 1_700_000_000_000;
const TARGET = "notes.md";

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-24/fixtures/secret-scan-drift-v1.json", "utf8"),
) as FixtureFile;

function issue(content: string) {
  return issueSecretScanDecisionV1({
    content,
    targetId: TARGET,
    nowMs: NOW,
  });
}

describe("FX-ITEM-24-008 secret-scan receipt", () => {
  test("fixture header and closed 5-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-24-008");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  for (const current of fixture.cases) {
    test(current.id, () => {
      if (current.given === "extra") {
        const result = issueSecretScanDecisionV1({
          content: "ok",
          targetId: TARGET,
          nowMs: NOW,
          extra: true,
        });
        expect(result.status).toBe("error");
        if (result.status === "error") expect(result.code).toBe(current.expected.code);
        return;
      }
      const firstContent = current.given === "pem" ? `x ${PEM} y` : "ship the notes tomorrow";
      const first = issue(firstContent);
      expect(JSON.stringify(first)).not.toContain(PEM);
      if (current.op === "issue") {
        expect(first.status).toBe(current.expected.status);
        if (first.status !== "ok") return;
        expect(first.value.decision).toBe(current.expected.decision);
        expect(first.value.ref.kind).toBe("secret-scan-decision");
        expect(first.value.contentFingerprint.startsWith("sha256:")).toBe(true);
        expect(first.value.targetFingerprint.startsWith("sha256:")).toBe(true);
        expect(first.value.rulesetFingerprint.startsWith("sha256:")).toBe(true);
        expect(first.value.expiresAt).toBe(String(NOW + 60_000));
        return;
      }
      if (first.status !== "ok") {
        expect(first.status).toBe("ok");
        return;
      }
      const secondContent = current.op === "drift" ? "ship the notes today" : firstContent;
      const second = issue(secondContent);
      expect(second.status).toBe("ok");
      if (second.status !== "ok") return;
      const same = first.value.ref.id === second.value.ref.id
        && first.value.contentFingerprint === second.value.contentFingerprint;
      expect(same).toBe(current.expected.sameRef);
    });
  }
});

describe("WO-ITEM-24-009-B source", () => {
  test("issuer stays Memory/domain and does not call Date or ITEM-13", () => {
    const source = readFileSync(
      "packages/sdk/src/observability/core/domain/secret-scan.ts",
      "utf8",
    );
    expect(source).toContain("issueSecretScanDecisionV1");
    expect(source).toContain("sha256Digest");
    expect(source).not.toContain("SecretScannerPort");
    expect(source).not.toContain("ResultResource");
    expect(source).not.toContain("/session/");
    expect(source).not.toMatch(/\bDate\b/);
  });
});
