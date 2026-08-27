import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { classifySecretScanV1 } from "../../src/observability/core/domain/secret-scan.js";

type FixtureCase = Readonly<{
  id: string;
  given: "plain" | "pem" | "akia" | "sk" | "extra" | "oversize";
  expected: Readonly<{
    status: "ok" | "error";
    decision?: "allow" | "block" | "unavailable";
    findingCount?: number;
    findingClass?: "credential" | "private_key" | "token";
    code?: string;
  }>;
}>;

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-24-007";
  readonly cases: readonly FixtureCase[];
}>;

const CASE_IDS = [
  "CAS-01-allow-plain",
  "CAS-02-block-pem",
  "CAS-03-block-akia",
  "CAS-04-block-sk",
  "NEG-01-extra-key",
  "NEG-02-oversize",
] as const;

const PEM = "-----BEGIN PRIVATE KEY-----";
const AKIA = "AKIAIOSFODNN7EXAMPLE";
const SK = "sk-abcdefghijklmnopqrst";

const fixture = JSON.parse(
  readFileSync("packages/sdk/test/item-24/fixtures/secret-scan-v1.json", "utf8"),
) as FixtureFile;

function contentFor(given: FixtureCase["given"]): unknown {
  if (given === "plain") return { content: "ship the notes tomorrow" };
  if (given === "pem") return { content: `header ${PEM} trailer` };
  if (given === "akia") return { content: `id=${AKIA};` };
  if (given === "sk") return { content: `token ${SK} end` };
  if (given === "extra") return { content: "ok", extra: true };
  return { content: "a".repeat(65537) };
}

describe("FX-ITEM-24-007 secret-scan classify", () => {
  test("fixture header and closed 6-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-24-007");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  for (const current of fixture.cases) {
    test(current.id, () => {
      const result = classifySecretScanV1(contentFor(current.given));
      expect(result.status, current.id).toBe(current.expected.status);
      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain(PEM);
      expect(serialized).not.toContain(AKIA);
      expect(serialized).not.toContain(SK);
      if (result.status === "error") {
        expect(result.code).toBe(current.expected.code);
        return;
      }
      expect(result.value.decision).toBe(current.expected.decision);
      expect(result.value.rulesetId).toBe("secret-scan-ruleset.v1");
      if (current.expected.findingCount !== undefined) {
        expect(result.value.findings.length).toBe(current.expected.findingCount);
      }
      if (current.expected.findingClass !== undefined) {
        expect(result.value.findings[0]?.class).toBe(current.expected.findingClass);
        expect(result.value.findings[0]?.pathClass).toBe("body");
      }
    });
  }
});

describe("WO-ITEM-24-009-A source", () => {
  test("classify is domain-only and does not grow a Port or ITEM-13 gate", () => {
    const source = readFileSync(
      "packages/sdk/src/observability/core/domain/secret-scan.ts",
      "utf8",
    );
    expect(source).toContain("classifySecretScanV1");
    expect(source).not.toContain("SecretScannerPort");
    expect(source).not.toContain("ResultResource");
    expect(source).not.toContain("/session/");
    expect(source).not.toContain("item-13");
    expect(source).not.toMatch(/\bDate\b/);
  });
});
